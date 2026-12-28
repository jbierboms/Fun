// Motorsound (AudioWorklet, siehe engine-dsp.js), Fahrtwind, Reifen, Effekte. Keine Audiodateien.
import { clamp, lerp } from './util.js';
import { EngineDSP } from './engine-dsp.js';
import { SPECS } from './specs.js';

export class EngineAudio {
  constructor(spec = SPECS.sport) {
    this.spec = spec;
    this.ctx = null;
    this.gear = 1;
    this.rpm = spec.idle;
    this.shiftT = 0; // Restzeit Schaltvorgang
    this.cut = 0;
    this.p = { rpm: spec.idle, load: 0, cut: 0 };
    this.muted = false;
  }

  async _engine(ctx) {
    const cfg = { ...this.spec.sound, idle: this.spec.idle, redline: this.spec.redline };
    try {
      await ctx.audioWorklet.addModule(new URL('./engine-dsp.js', import.meta.url));
      this.node = new AudioWorkletNode(ctx, 'engine-dsp', { numberOfInputs: 0, outputChannelCount: [1], processorOptions: cfg });
    } catch (e) {
      console.warn('AudioWorklet nicht verfuegbar, nutze ScriptProcessor', e);
      const dsp = new EngineDSP(ctx.sampleRate, cfg);
      this.node = ctx.createScriptProcessor(1024, 0, 1);
      this.node.onaudioprocess = (ev) => dsp.process(ev.outputBuffer.getChannelData(0), this.p);
    }
    this.node.connect(this.engineGain);
  }

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
    const master = (this.master = ctx.createGain());
    master.gain.value = this.muted ? 0 : 0.6;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 3; comp.attack.value = 0.004; comp.release.value = 0.12;
    master.connect(comp); comp.connect(ctx.destination);

    this.engineGain = ctx.createGain(); this.engineGain.gain.value = 0.5;
    this.engineGain.connect(master);
    this._engine(ctx);

    // Hall: im Tunnel kraeftig, sonst nur ein Hauch
    const len = Math.floor(ctx.sampleRate * 1.6), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch); let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / ctx.sampleRate;
        lp += (Math.random() * 2 - 1 - lp) * (0.55 - 0.25 * Math.min(1, t));
        d[i] = lp * Math.exp(-t * 3.6) * (t < 0.012 ? 0 : 1);
      }
    }
    const conv = ctx.createConvolver(); conv.buffer = ir;
    this.wet = ctx.createGain(); this.wet.gain.value = 0.02;
    this.engineGain.connect(conv); conv.connect(this.wet); this.wet.connect(master);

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

    this.noise.start();
  }

  stop() { this.ctx?.close().catch(() => {}); this.ctx = null; }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.6, this.ctx.currentTime, 0.05);
  }

  burst(type) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = this.white;
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    const t = ctx.currentTime;
    if (type === 'crash') { f.type = 'lowpass'; f.frequency.value = 900; g.gain.setValueAtTime(0.9, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.8); }
    else if (type === 'bump' || type === 'land' || type === 'deny') { f.type = 'lowpass'; f.frequency.value = 300; g.gain.setValueAtTime(0.7, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25); }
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

  // Windstoss beim Vorbeifahren
  whoosh(rel, truck) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t = ctx.currentTime, k = clamp(rel / 35, 0.2, 1) * (truck ? 1.3 : 1), len = truck ? 0.55 : 0.32;
    const src = ctx.createBufferSource(); src.buffer = this.white;
    const f = ctx.createBiquadFilter(), g = ctx.createGain();
    f.type = 'bandpass'; f.Q.value = 0.7;
    f.frequency.setValueAtTime(500 + 900 * k, t); f.frequency.exponentialRampToValueAtTime(220, t + len);
    g.gain.setValueAtTime(0.001, t); g.gain.exponentialRampToValueAtTime(0.4 * k, t + 0.07); g.gain.exponentialRampToValueAtTime(0.001, t + len);
    src.connect(f); f.connect(g); g.connect(this.master); src.start(t); src.stop(t + len + 0.05);
  }

  // box: Handschaltung (gearbox.js) oder null fuer Automatik
  update(dt, speed, throttle, air, tunnel = false, box = null) {
    const { gears, idle, redline } = this.spec, top = gears.length - 1;
    const frac = (g) => speed / gears[g];
    this.shiftT = Math.max(0, this.shiftT - dt);
    this.cut = Math.max(0, this.cut - dt);
    this.hold = Math.max(0, (this.hold || 0) - dt);
    // Automatik: bei Vollgas ausdrehen, beim Gleiten frueh hochschalten
    if (box) {
      if (box.gear !== this.gear) { if (box.gear > this.gear) this.cut = 0.075; else this.blip = 0.15; this.shiftT = 0.14; this.gear = box.gear; }
    } else if (!this.hold && !air) {
      const up = lerp(0.52, 0.965, throttle), down = lerp(0.27, 0.5, throttle);
      if (this.gear < top && frac(this.gear) > up) { this.gear++; this.cut = 0.075; this.shiftT = 0.12; this.hold = 0.45; }
      else if (this.gear > 1 && frac(this.gear) < down && frac(this.gear - 1) < 0.93) { this.gear--; this.shiftT = 0.16; this.blip = 0.13; this.hold = 0.3; }
    }
    if (speed < 0.5 && !box) this.gear = 1;
    // Im 1. Gang rutscht beim Anfahren die Kupplung
    const slip = this.gear === 1 ? idle + throttle * (redline * 0.42 - idle) * clamp(1.4 - frac(1) * 2, 0, 1) : idle;
    let target = Math.max(slip, frac(this.gear) * redline);
    if (air) target += throttle * 0.2 * redline;
    target = Math.min(target, redline * 1.01);
    this.rpm += (target - this.rpm) * (1 - Math.exp(-dt * (this.shiftT > 0 ? 26 : 16)));
    this.blip = Math.max(0, (this.blip || 0) - dt);

    this.p = { rpm: this.rpm * (1 + (Math.random() - 0.5) * 0.004), load: this.blip > 0 ? 0.7 : throttle, cut: this.cut > 0 ? 1 : 0 };
    if (!this.ctx) return;
    if ((this.send = (this.send || 0) + dt) < 0.02) return; // 50 Hz genuegen, der Klangkern glaettet selbst
    dt = this.send; this.send = 0;
    this.node?.port?.postMessage?.(this.p);
    const t = this.ctx.currentTime;
    this.engineGain.gain.setTargetAtTime(0.42 + throttle * 0.28, t, 0.05);
    this.wet.gain.setTargetAtTime(tunnel ? 0.42 : 0.02, t, 0.12);
    // Fahrtwind: schon ab Landstrassentempo deutlich, mit Boeen am Helm
    const wv = clamp(speed / 70, 0, 1);
    this.gust = (this.gust || 0) + (Math.random() * 2 - 1 - (this.gust || 0)) * Math.min(1, dt * 7);
    this.windGain.gain.setTargetAtTime(wv ** 1.5 * (tunnel ? 0.55 : 0.8) * (1 + 0.5 * this.gust), t, 0.08);
    this.bp.frequency.setTargetAtTime(300 + wv * 1400, t, 0.1);
  }
}
