// Physikalisch angelehnte Motorsynthese, laeuft im AudioWorklet (Sample-genau).
//
// Jeder Zylinder stoesst beim Oeffnen des Auslasses einen Druckimpuls in seinen Kruemmer.
// Kruemmer und Endrohr sind Laufzeitleitungen mit Reflexion - daraus entstehen Resonanzen
// und der typische Klang, der sich mit der Zuendfolge (Hubzapfenversatz) aendert.
// Dazu: Ansauggeraeusch, Verbrennungsrauschen, Schubknallen, Mechanik.

class Delay {
  constructor(n) { this.b = new Float32Array(Math.max(2, Math.round(n))); this.i = 0; }
  read() { return this.b[this.i]; }
  write(v) { this.b[this.i] = v; if (++this.i >= this.b.length) this.i = 0; }
}
class BP {
  constructor(sr, f, q) { const w = (2 * Math.PI * f) / sr, a = Math.sin(w) / (2 * q); this.b0 = a / (1 + a); this.a1 = (-2 * Math.cos(w)) / (1 + a); this.a2 = (1 - a) / (1 + a); this.x1 = this.x2 = this.y1 = this.y2 = 0; }
  run(x) { const y = this.b0 * (x - this.x2) - this.a1 * this.y1 - this.a2 * this.y2; this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y; return y; }
}

export class EngineDSP {
  constructor(sr, cfg) {
    this.sr = sr; this.c = cfg;
    const n = cfg.fire.length;
    this.cyc = 0; this.th = new Float64Array(n); this.amp = new Float64Array(n).fill(0.3);
    this.head = cfg.fire.map((_, k) => new Delay((cfg.header * (1 + 0.09 * k) * sr) / 1000));
    this.hlp = new Float64Array(n);
    this.pipe = new Delay((cfg.pipe * sr) / 1000); this.plp = 0;
    this.body = new BP(sr, cfg.body, 1.1); this.form = new BP(sr, cfg.formant, 1.3); this.form2 = new BP(sr, cfg.formant * 2.7, 1.6);
    this.int = new BP(sr, cfg.intake, 1.4); this.int2 = new BP(sr, cfg.intake * 2.6, 2);
    this.lp1 = this.lp2 = 0; this.dcx = this.dcy = 0; this.pop = 0; this.popLp = 0; this.n1 = 0;
    this.rpm = cfg.idle; this.load = 0; this.cut = 0; this.w = 0; this.seed = 1234567;
  }
  rnd() { this.seed = (this.seed * 1664525 + 1013904223) | 0; return this.seed / 2147483648; } // -1..1
  // p: {rpm, load 0..1, cut 0/1}
  process(out, p) {
    const c = this.c, sr = this.sr, n = c.fire.length, red = c.redline;
    const kr = 1 - Math.exp(-1 / (0.012 * sr)), kl = 1 - Math.exp(-1 / (0.03 * sr)), popDec = Math.exp(-1 / (0.011 * sr));
    const W = 0.15 + 0.03 * (4 - n), norm = 1 / Math.sqrt(n);
    for (let i = 0; i < out.length; i++) {
      this.rpm += (p.rpm - this.rpm) * kr; this.load += (p.load - this.load) * kl; this.cut += (p.cut - this.cut) * kr * 3;
      const rpm = this.rpm, load = this.load, rf = rpm / red, on = 1 - this.cut;
      this.cyc += rpm / 120 / sr; if (this.cyc >= 1) this.cyc -= 1;
      const nz = this.rnd(); this.n1 += (nz - this.n1) * 0.35;
      let ex = 0, inl = 0;
      for (let k = 0; k < n; k++) {
        let t = this.cyc - c.fire[k]; if (t < 0) t += 1;
        if (t < this.th[k]) { // neue Zuendung: jede faellt etwas anders aus
          const rough = 0.06 + 0.2 * Math.max(0, 1 - rf * 5);
          this.amp[k] = (0.26 + 0.74 * load) * on * (1 + rough * this.rnd());
          if (load < 0.06 && rf > 0.32 && this.rnd() > 1 - c.pops * 0.13 * (0.5 + rf)) this.pop = 0.6 + 0.6 * Math.abs(this.rnd());
        }
        this.th[k] = t;
        let q = 0;
        if (t < W) { const x = t / W; q = x < 0.1 ? x * 10 : (1 - (x - 0.1) / 0.9) ** 2.4; q *= this.amp[k] * (1 + c.noise * this.n1 * 2.2); }
        else if (t < W * 2.4) q = -0.16 * Math.sin((Math.PI * (t - W)) / (W * 1.4)) * this.amp[k]; // Unterdruckwelle
        const d = this.head[k]; this.hlp[k] += (d.read() - this.hlp[k]) * 0.55;
        const y = q - 0.52 * this.hlp[k]; d.write(y); ex += y;
        let ti = t - 0.5; if (ti < 0) ti += 1; // Einlasstakt
        if (ti < 0.24) inl += Math.sin((Math.PI * ti) / 0.24) * (0.6 + 0.8 * nz);
      }
      ex *= norm;
      if (this.pop > 0.001) { this.popLp += (nz - this.popLp) * 0.3; ex += this.popLp * this.pop * 3.2; this.pop *= popDec; }
      // Endrohr
      this.plp += (this.pipe.read() - this.plp) * (0.3 + 0.25 * load);
      const m = ex - 0.46 * this.plp; this.pipe.write(m);
      // DC weg, Saettigung (mehr Gas = rauer)
      const dc = m - this.dcx + 0.9965 * this.dcy; this.dcx = m; this.dcy = dc;
      const dr = c.drive * (0.55 + 0.75 * load), s = Math.tanh(dc * dr + 0.12) - 0.1194;
      const fc = Math.min(0.45 * sr, (550 + load * 4200 + rf * 3000) * c.bright), a = 1 - Math.exp((-2 * Math.PI * fc) / sr);
      this.lp1 += (s - this.lp1) * a; this.lp2 += (this.lp1 - this.lp2) * a;
      let y = this.lp2 * 0.5 + this.body.run(s) * 0.75 + this.form.run(s) * (0.35 + 0.4 * load) + this.form2.run(s) * (0.1 + 0.3 * load * rf);
      // Ansaugschnorcheln: kommt erst mit Last
      y += (this.int.run(inl) * 0.55 + this.int2.run(inl) * 0.2) * load * load * (0.3 + 0.7 * rf) * norm * on;
      // Steuertrieb/Getriebe
      this.w += (rpm / 60) * 11.3 / sr; if (this.w > 1) this.w -= 1;
      y += Math.sin(6.28318 * this.w) * 0.02 * c.whine * rf * (0.4 + load);
      out[i] = Math.tanh(y * c.gain * (0.62 + 0.3 * rf) * (1 + 1.5 * (1 - load) ** 2)) * 0.8;
    }
  }
}

if (typeof AudioWorkletProcessor !== 'undefined') {
  registerProcessor('engine-dsp', class extends AudioWorkletProcessor {
    constructor(o) {
      super();
      this.e = new EngineDSP(sampleRate, o.processorOptions);
      this.p = { rpm: o.processorOptions.idle, load: 0, cut: 0 };
      this.port.onmessage = (m) => { this.p = m.data; };
    }
    process(_, outs) { this.e.process(outs[0][0], this.p); return true; }
  });
}
