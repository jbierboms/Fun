// Synthetischer Motorsound + Fahrtwind (WebAudio, keine Dateien).
import { clamp } from './util.js';

const GEARS = [0, 22, 36, 49, 61, 72, 84]; // Endgeschwindigkeit je Gang (m/s)
const IDLE = 1300, REDLINE = 12500;

export class EngineAudio {
  constructor() {
    this.ctx = null;
    this.gear = 1;
    this.rpm = IDLE;
    this.muted = false;
  }

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
    const master = (this.master = ctx.createGain());
    master.gain.value = 0.5;
    master.connect(ctx.destination);

    // Motor: zwei Saegezaehne + Unterton durch Waveshaper und Tiefpass
    this.o1 = ctx.createOscillator(); this.o1.type = 'sawtooth';
    this.o2 = ctx.createOscillator(); this.o2.type = 'square';
    this.o3 = ctx.createOscillator(); this.o3.type = 'sawtooth';
    const g1 = ctx.createGain(); g1.gain.value = 0.35;
    const g2 = ctx.createGain(); g2.gain.value = 0.18;
    const g3 = ctx.createGain(); g3.gain.value = 0.2;
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = (i / 1023) * 2 - 1; curve[i] = Math.tanh(x * 2.5); }
    shaper.curve = curve;
    this.lp = ctx.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.Q.value = 4;
    this.engineGain = ctx.createGain(); this.engineGain.gain.value = 0.3;
    this.o1.connect(g1); this.o2.connect(g2); this.o3.connect(g3);
    g1.connect(shaper); g2.connect(shaper); g3.connect(shaper);
    shaper.connect(this.lp); this.lp.connect(this.engineGain); this.engineGain.connect(master);
    // Leichte Unregelmaessigkeit (Zuendung)
    this.lfo = ctx.createOscillator(); this.lfo.type = 'square';
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.08;
    this.lfo.connect(lfoG); lfoG.connect(this.engineGain.gain);

    // Wind: Rauschen durch Bandpass
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) { last = last * 0.97 + (Math.random() * 2 - 1) * 0.03; d[i] = last * 6; }
    this.noise = ctx.createBufferSource(); this.noise.buffer = buf; this.noise.loop = true;
    this.bp = ctx.createBiquadFilter(); this.bp.type = 'bandpass'; this.bp.Q.value = 0.6; this.bp.frequency.value = 600;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
    this.noise.connect(this.bp); this.bp.connect(this.windGain); this.windGain.connect(master);

    // Reifen / Kratzen
    const white = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const w = white.getChannelData(0);
    for (let i = 0; i < w.length; i++) w[i] = Math.random() * 2 - 1;
    this.white = white;

    for (const o of [this.o1, this.o2, this.o3, this.lfo, this.noise]) o.start();
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.5, this.ctx.currentTime, 0.05);
  }

  burst(type) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = this.white;
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    const t = ctx.currentTime;
    if (type === 'crash') { f.type = 'lowpass'; f.frequency.value = 900; g.gain.setValueAtTime(0.9, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.8); }
    else if (type === 'bump' || type === 'land') { f.type = 'lowpass'; f.frequency.value = 300; g.gain.setValueAtTime(0.7, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25); }
    else if (type === 'checkpoint') {
      const o = ctx.createOscillator(); o.type = 'triangle';
      o.frequency.setValueAtTime(880, t); o.frequency.setValueAtTime(1320, t + 0.09);
      const og = ctx.createGain(); og.gain.setValueAtTime(0.25, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      o.connect(og); og.connect(this.master); o.start(t); o.stop(t + 0.4);
      return;
    } else if (type === 'beep' || type === 'go') {
      const o = ctx.createOscillator(); o.type = 'square';
      o.frequency.value = type === 'go' ? 1046 : 523;
      const og = ctx.createGain(); og.gain.setValueAtTime(0.15, t); og.gain.exponentialRampToValueAtTime(0.001, t + (type === 'go' ? 0.6 : 0.25));
      o.connect(og); og.connect(this.master); o.start(t); o.stop(t + 0.7);
      return;
    } else { f.type = 'highpass'; f.frequency.value = 2500; g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3); }
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + 1);
  }

  update(dt, speed, throttle, air) {
    // Automatikgetriebe
    while (this.gear < 6 && speed > GEARS[this.gear] * 0.93) this.gear++;
    while (this.gear > 1 && speed < GEARS[this.gear - 1] * 0.62) this.gear--;
    const lo = this.gear === 1 ? 0 : GEARS[this.gear - 1] * 0.5;
    const frac = clamp((speed - lo) / (GEARS[this.gear] - lo), 0, 1);
    let target = IDLE + frac * (REDLINE - IDLE) * 0.92;
    if (speed < 2) target = IDLE + throttle * 6000;
    if (air) target += throttle * 2500;
    this.rpm += (target - this.rpm) * Math.min(1, dt * 9);
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const f = this.rpm / 60; // Hz Kurbelwelle
    this.o1.frequency.setTargetAtTime(f * 2, t, 0.03);
    this.o2.frequency.setTargetAtTime(f, t, 0.03);
    this.o3.frequency.setTargetAtTime(f * 4.01, t, 0.03);
    this.lfo.frequency.setTargetAtTime(f / 2, t, 0.03);
    this.lp.frequency.setTargetAtTime(400 + throttle * 2600 + this.rpm * 0.12, t, 0.05);
    this.engineGain.gain.setTargetAtTime(0.18 + throttle * 0.22, t, 0.05);
    const wv = clamp(speed / 80, 0, 1);
    this.windGain.gain.setTargetAtTime(wv * wv * 0.7, t, 0.1);
    this.bp.frequency.setTargetAtTime(300 + wv * 1400, t, 0.1);
  }
}
