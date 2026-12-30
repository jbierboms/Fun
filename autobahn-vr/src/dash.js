// Instrumente am Lenker: TFT, analoge Rundinstrumente (echte 3D-Zeiger), Kontrollleuchten.
import * as THREE from 'three';
import { clamp, damp, formatTime } from './util.js';
import { mergeStatic } from './merge.js';

const FONT = '"Segoe UI", Roboto, system-ui, sans-serif';
const TAU = Math.PI * 2, _c = new THREE.Color();

function canvasTex(cw, ch) {
  const c = document.createElement('canvas'); c.width = cw; c.height = ch;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return { c, ctx: c.getContext('2d'), tex };
}
const unlit = (o) => new THREE.MeshBasicMaterial({ fog: false, toneMapped: false, ...o });
const std = (c, m, r, o = {}) => new THREE.MeshStandardMaterial({ color: c, metalness: m, roughness: r, ...o });

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function text(ctx, t, x, y, size, color, align = 'left', weight = 600) {
  ctx.font = `${weight} ${size}px ${FONT}`; ctx.fillStyle = color; ctx.textAlign = align; ctx.fillText(t, x, y);
}
// Strassenname als Autobahnschild (blau) / Bundesstrasse (gelb)
function shield(ctx, label, x, y, h, align = 'left', maxW = 400) {
  const m = label.match(/^([AB]) ?(\d+)/);
  ctx.font = `700 ${h * 0.68}px ${FONT}`;
  if (!m) { let t = label; while (t.length > 3 && ctx.measureText(t).width > maxW) t = t.slice(0, -2); text(ctx, t === label ? t : t + '…', x, y + h * 0.74, h * 0.68, '#d8e4f0', align); return; }
  const t = m[1] === 'A' ? m[2] : 'B ' + m[2], w = ctx.measureText(t).width + h * 0.8, x0 = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
  ctx.fillStyle = m[1] === 'A' ? '#1b57c4' : '#f2c200'; roundRect(ctx, x0, y, w, h, h * 0.22); ctx.fill();
  ctx.strokeStyle = m[1] === 'A' ? '#fff' : '#111'; ctx.lineWidth = h * 0.06; roundRect(ctx, x0 + h * 0.07, y + h * 0.07, w - h * 0.14, h * 0.86, h * 0.17); ctx.stroke();
  text(ctx, t, x0 + w / 2, y + h * 0.75, h * 0.68, m[1] === 'A' ? '#fff' : '#111', 'center', 700);
  const rest = label.slice(m[0].length).trim();
  if (rest && align === 'left') { let s = rest; ctx.font = `600 ${h * 0.6}px ${FONT}`; while (s.length > 3 && ctx.measureText(s).width > maxW - w) s = s.slice(0, -1); text(ctx, s, x0 + w + h * 0.3, y + h * 0.74, h * 0.6, '#d8e4f0'); }
}

// ---------- Analoges Rundinstrument ----------
const A0 = (225 * Math.PI) / 180, SWEEP = (270 * Math.PI) / 180;
class Gauge {
  constructor(parent, { x = 0, y = 0, r = 0.05, max, major, minor, red = null, label, unit, face = 'black', bezel = 0xe6e9ee, lcd = null, scale = 1, dim = 1 }) {
    this.max = max; this.v = 0; this.vel = 0;
    const g = (this.group = new THREE.Group()); g.position.set(x, y, 0); parent.add(g);
    const cream = face === 'cream', S = 512, R = S / 2;
    const { ctx, tex } = canvasTex(S, S);
    const fg = cream ? '#1a1612' : '#f4f4ef';
    const bg = ctx.createRadialGradient(R, R * 0.8, 20, R, R, R);
    if (cream) { bg.addColorStop(0, '#f7eed6'); bg.addColorStop(1, '#d9caa4'); } else { bg.addColorStop(0, '#23262c'); bg.addColorStop(1, '#0a0b0d'); }
    ctx.fillStyle = bg; ctx.fillRect(0, 0, S, S);
    ctx.translate(R, R);
    const at = (v, rr) => { const a = A0 - (v / max) * SWEEP; return [Math.cos(a) * rr, -Math.sin(a) * rr]; };
    if (red != null) {
      ctx.strokeStyle = '#e02424'; ctx.lineWidth = 20; ctx.beginPath();
      ctx.arc(0, 0, 222, -(A0 - (red / max) * SWEEP), -(A0 - SWEEP)); ctx.stroke();
    }
    ctx.lineCap = 'butt';
    for (let v = 0; v <= max + 1e-6; v += minor) {
      const big = Math.abs(v / major - Math.round(v / major)) < 1e-6;
      const [x0, y0] = at(v, 234), [x1, y1] = at(v, big ? 200 : 216);
      ctx.strokeStyle = red != null && v >= red ? '#ff5a4a' : fg; ctx.lineWidth = big ? 8 : 3.5;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      if (big) { const [tx, ty] = at(v, 160); const fs = max >= 100 ? 40 : 50; text(ctx, String(Math.round(v / scale)), tx, ty + fs * 0.35, fs, fg, 'center', 700); }
    }
    text(ctx, label, 0, -66, 26, cream ? '#7a2a1a' : '#b9c0c8', 'center', 700);
    if (unit) text(ctx, unit, 0, lcd ? 84 : 92, 26, fg, 'center', 600);
    tex.needsUpdate = true;
    const faceM = new THREE.Mesh(new THREE.CircleGeometry(r, 48), unlit({ map: tex }));
    faceM.material.color.setScalar(dim); g.add(faceM);
    // Gehaeuse + Zierring
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.05, r * 0.82, r * 0.9, 40).rotateX(Math.PI / 2), std(bezel === 0x17181b ? 0x141518 : bezel, 0.9, 0.25));
    cup.position.z = -r * 0.46; g.add(cup);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 1.02, r * 0.075, 12, 56), std(bezel, 1, 0.12)); ring.position.z = r * 0.06; g.add(ring);
    // LCD im Zifferblatt
    if (lcd) {
      this.lcd = canvasTex(256, 96); this.lcdDraw = lcd;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 0.62, r * 0.2325), unlit({ map: this.lcd.tex })); m.position.set(0, -r * 0.6, r * 0.012); m.material.color.setScalar(dim); g.add(m);
    }
    // Zeiger (3D)
    const n = (this.needle = new THREE.Group()); n.position.z = r * 0.075; g.add(n);
    const sh = new THREE.Shape(); sh.moveTo(-r * 0.2, r * 0.032); sh.lineTo(r * 0.86, r * 0.01); sh.lineTo(r * 0.86, -r * 0.01); sh.lineTo(-r * 0.2, -r * 0.032); sh.closePath();
    n.add(new THREE.Mesh(new THREE.ShapeGeometry(sh), unlit({ color: 0xff4a1c, side: THREE.DoubleSide })));
    const shadow = new THREE.Mesh(new THREE.ShapeGeometry(sh), unlit({ color: 0, transparent: true, opacity: 0.35, side: THREE.DoubleSide })); shadow.position.set(0, 0, -r * 0.055); this.shadow = shadow; n.add(shadow);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.09, r * 0.11, r * 0.06, 24).rotateX(Math.PI / 2), std(cream ? 0xe6e9ee : 0x202226, 0.8, 0.25)); cap.position.z = r * 0.09; g.add(cap);
    // Glas
    const glass = new THREE.Mesh(new THREE.CircleGeometry(r, 40), new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.07, roughness: 0.02, metalness: 0, clearcoat: 1, depthWrite: false }));
    glass.position.z = r * 0.13; glass.renderOrder = 3; g.add(glass); this.glass = glass;
    this.set(0);
  }
  set(v) { this.needle.rotation.z = A0 - clamp(v / this.max, 0, 1.02) * SWEEP; }
  update(dt, target) {
    // leicht unterdaempfte Nadel
    const n = Math.max(1, Math.ceil(dt * 240)), h = dt / n;
    for (let k = 0; k < n; k++) { this.vel += ((target - this.v) * 620 - this.vel * 38) * h; this.v += this.vel * h; }
    this.set(Math.max(0, this.v));
  }
  drawLcd(s) {
    if (!this.lcd) return;
    const { ctx, c, tex } = this.lcd;
    ctx.fillStyle = '#1b2620'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#a9c4a2'; roundRect(ctx, 5, 5, c.width - 10, c.height - 10, 12); ctx.fill();
    this.lcdDraw(ctx, s, c.width, c.height); tex.needsUpdate = true;
  }
}

// Kontrollleuchten: [Farbe, fn(s)]
function lamps(parent, list, x0, y, dx, z = 0.002, r = 0.0042) {
  return list.map(([color, on], k) => {
    const back = new THREE.Mesh(new THREE.CircleGeometry(r * 1.35, 16), std(0x0a0a0c, 0.4, 0.5)); back.position.set(x0 + dx * k, y, z); parent.add(back);
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8, 0, TAU, 0, Math.PI / 2).rotateX(Math.PI / 2), unlit({ color })); m.scale.z = 0.5; m.position.set(x0 + dx * k, y, z + 0.0004); parent.add(m);
    return { m, on, c: new THREE.Color(color) };
  });
}
const LAMPS = [[0x30ff60, (s) => s.gear === 'N'], [0x3070ff, (s) => s.headlight], [0xffb020, (s) => s.offroad], [0xff3020, (s) => s.rpm > s.redline * 0.95]];
const DARK = 0.13;

function plate(parent, w, h, d, r, mat, z) {
  const sh = new THREE.Shape(); const x = -w / 2, y = -h / 2;
  sh.moveTo(x + r, y); sh.lineTo(x + w - r, y); sh.quadraticCurveTo(x + w, y, x + w, y + r); sh.lineTo(x + w, y + h - r); sh.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  sh.lineTo(x + r, y + h); sh.quadraticCurveTo(x, y + h, x, y + h - r); sh.lineTo(x, y + r); sh.quadraticCurveTo(x, y, x + r, y);
  const m = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 3 }), mat);
  m.position.z = z - d - 0.003; parent.add(m); return m;
}

export class Instruments {
  constructor(model, spec, { night = false, size = [1024, 0.066], lite = false } = {}) {
    const a = model.userData.dashAnchor, dim = night ? 0.6 : 1;
    this.spec = spec; this.gauges = []; this.t = 1; this.rate = size[1]; this.lite = lite; this.rpm = 0;
    const kRed = spec.redline / 1000;
    const black = std(0x15161a, 0.4, 0.45);
    const gearLcd = (ctx, s, w, h) => { text(ctx, s.gear, 26, h - 22, 66, '#142018', 'left', 800); text(ctx, s.raceTime != null ? formatTime(s.raceTime) : s.road || '– –', w - 20, h - 32, s.raceTime != null ? 38 : 34, '#142018', 'right', 700); };
    const tripLcd = (ctx, s, w, h) => { text(ctx, (s.trip || 0).toFixed(1), w - 20, h - 26, 52, '#142018', 'right', 700); text(ctx, 'km', 20, h - 28, 30, '#142018'); };

    if (spec.dash === 'twin') {
      const r = 0.054;
      plate(a, 0.22, 0.05, 0.006, 0.02, std(0xaab0b8, 0.95, 0.25), -0.02);
      this.speedo = new Gauge(a, { x: -0.062, r, max: 220, major: 20, minor: 10, label: 'CAFÉ', unit: 'km/h', lcd: tripLcd, dim });
      this.tacho = new Gauge(a, { x: 0.062, r, max: 9, major: 1, minor: 0.25, red: kRed, label: 'x1000', unit: 'U/min', lcd: gearLcd, dim });
      this.lamps = lamps(a, LAMPS, 0, 0.022, 0, 0.003);
      this.lamps.forEach((l, k) => { l.m.position.y = 0.024 - k * 0.0145; });
      a.children.filter((o) => o.geometry?.type === 'CircleGeometry').forEach((o, k) => { o.position.y = 0.024 - k * 0.0145; });
      plate(a, 0.018, 0.066, 0.01, 0.006, black, 0.002);
    } else if (spec.dash === 'single') {
      this.speedo = new Gauge(a, { r: 0.072, max: 200, major: 20, minor: 5, label: 'V-TWIN', unit: 'km/h', face: 'cream', lcd: gearLcd, dim });
      this.tacho = new Gauge(a, { x: 0.105, y: -0.022, r: 0.034, max: 7, major: 1, minor: 0.5, red: kRed, label: 'x1000', face: 'cream', dim });
      plate(a, 0.075, 0.02, 0.006, 0.008, black, 0.0).position.y = -0.087;
      this.lamps = lamps(a, LAMPS, -0.024, -0.087, 0.016, 0.004);
    } else if (spec.dash === 'hybrid') {
      plate(a, 0.225, 0.135, 0.02, 0.03, black, -0.004);
      this.tacho = new Gauge(a, { x: -0.045, r: 0.058, max: 13, major: 1, minor: 0.25, red: kRed, label: 'x1000', unit: 'U/min', bezel: 0x17181b, dim });
      this.scr = canvasTex(384, 512);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.081, 0.108), unlit({ map: this.scr.tex })); m.position.set(0.062, 0, 0.0012); m.material.color.setScalar(dim); a.add(m);
      this.draw = this.drawHybrid;
      this.lamps = lamps(a, LAMPS, -0.09, -0.0605, 0.0135, 0.0012, 0.0035);
      this.leds(a, 7, 0.0635, 0.013, -0.045);
    } else {
      const W = 0.25, H = 0.14;
      plate(a, W + 0.022, H + 0.026, 0.018, 0.016, black, -0.002).position.y = 0.004;
      this.scr = canvasTex(size[0], Math.round((size[0] * 574) / 1024)); this.scr.ctx.scale(size[0] / 1024, size[0] / 1024);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(W, H), unlit({ map: this.scr.tex })); m.position.z = 0.0015; m.material.color.setScalar(dim); a.add(m);
      this.draw = this.drawTft;
      this.leds(a, 11, H / 2 + 0.0085, 0.019, 0);
    }
    if (this.speedo) this.gauges.push(this.speedo); if (this.tacho) this.gauges.push(this.tacho);
    // feste Teile zusammenfassen, Zeiger bleiben beweglich
    mergeStatic(a, this.gauges.map((g) => g.needle), true);
    if (lite) for (const g of this.gauges) g.glass.visible = false;
  }

  // Schaltblitz-Leiste
  leds(parent, n, y, dx, x0) {
    this.led = [];
    const m = (this.ledMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(dx * 0.62, 0.0052, 0.003), unlit({ color: 0xffffff }), n)), m4 = new THREE.Matrix4(); m.frustumCulled = false; parent.add(m);
    for (let k = 0; k < n; k++) {
      const f = k / (n - 1), color = new THREE.Color(f < 0.45 ? 0x30ff50 : f < 0.8 ? 0xffb020 : 0xff2818);
      m.setMatrixAt(k, m4.makeTranslation(x0 + (k - (n - 1) / 2) * dx, y, 0.003)); m.setColorAt(k, _c.set(0));
      this.led.push({ color, at: 0.7 + 0.25 * f });
    }
  }

  update(dt, s) {
    this.rpm = damp(this.rpm, s.rpm, 25, dt);
    s = { ...s, redline: this.spec.redline };
    if (this.speedo) this.speedo.update(dt, s.kmh);
    if (this.tacho) this.tacho.update(dt, s.rpm / 1000);
    if (this.lamps) for (const l of this.lamps) l.m.material.color.copy(l.c).multiplyScalar(l.on(s) ? 1 : DARK);
    if (this.led) {
      const f = this.rpm / this.spec.redline, blink = f > 0.955 && performance.now() % 120 < 55;
      let on = 0;
      if (!blink) for (const l of this.led) if (f > l.at) on++;
      if (on !== this.ledOn) { this.ledOn = on; this.led.forEach((l, k) => this.ledMesh.setColorAt(k, _c.copy(l.color).multiplyScalar(k < on ? 1 : 0.09))); this.ledMesh.instanceColor.needsUpdate = true; }
    }
    this.t += dt;
    if (this.t < this.rate) return;
    this.t = 0;
    for (const g of this.gauges) g.drawLcd(s);
    if (this.draw) { this.draw(this.scr.ctx, s); this.scr.tex.needsUpdate = true; }
  }

  leanArc(ctx, cx, cy, r, lean, size) {
    const deg = lean * 57.3, a = (d) => -Math.PI / 2 + (d * Math.PI) / 180;
    ctx.lineCap = 'round'; ctx.lineWidth = size * 0.28; ctx.strokeStyle = '#27313d';
    ctx.beginPath(); ctx.arc(cx, cy, r, a(-60), a(60)); ctx.stroke();
    const col = Math.abs(deg) > 56 ? '#ff5548' : Math.abs(deg) > 42 ? '#ffc23a' : '#36d0ff';
    if (Math.abs(deg) > 1) { ctx.strokeStyle = col; ctx.beginPath(); ctx.arc(cx, cy, r, a(Math.min(0, deg)), a(Math.max(0, deg))); ctx.stroke(); }
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(lean); ctx.fillStyle = '#e8eef5'; // Bike-Silhouette von hinten
    roundRect(ctx, -size * 0.16, -size * 0.1, size * 0.32, size * 0.75, size * 0.14); ctx.fill();
    ctx.fillRect(-size * 0.62, -size * 0.42, size * 1.24, size * 0.13); roundRect(ctx, -size * 0.27, -size * 0.55, size * 0.54, size * 0.6, size * 0.16); ctx.fill(); ctx.restore();
    text(ctx, Math.round(Math.abs(deg)) + '°', cx, cy + size * 1.55, size * 0.75, col, 'center', 700);
    ctx.lineCap = 'butt';
  }

  drawTft(ctx, s) {
    const W = 1024, H = 574;
    const bg = ctx.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#0b1018'); bg.addColorStop(1, '#05070b'); ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    // Drehzahl: ansteigendes Band
    const max = Math.ceil(s.redline / 1000) + 1, x0 = 40, x1 = 984;
    const X = (k) => x0 + ((x1 - x0) * k) / max, top = (x) => 118 - 78 * Math.min(1, (x - x0) / 420) ** 0.8, base = 150;
    const band = (from, to, col) => { ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(from, base); for (let x = from; x <= to; x += 12) ctx.lineTo(x, top(x)); ctx.lineTo(to, top(to)); ctx.lineTo(to, base); ctx.closePath(); ctx.fill(); };
    band(x0, x1, '#18202b'); band(X(s.redline / 1000), x1, '#4a1216');
    const rx = X(clamp(this.rpm / 1000, 0, max)), hot = this.rpm > s.redline * 0.94;
    const gr = ctx.createLinearGradient(x0, 0, x1, 0); gr.addColorStop(0, '#1583c9'); gr.addColorStop(0.6, '#38e0ff'); gr.addColorStop(0.82, '#ffc23a'); gr.addColorStop(0.95, '#ff3c30');
    if (rx > x0 + 2) band(x0, rx, hot ? '#ff3c30' : gr);
    ctx.fillStyle = '#fff'; ctx.fillRect(rx - 3, top(rx) - 6, 6, base - top(rx) + 12);
    for (let k = 0; k <= max; k++) { ctx.fillStyle = '#0b1018'; ctx.fillRect(X(k) - 2, top(X(k)), 4, base - top(X(k))); text(ctx, String(k), X(k), 188, 32, k >= s.redline / 1000 - 0.5 ? '#ff6a5e' : '#9fb3c8', 'center', 700); }
    // Gang
    ctx.fillStyle = hot ? '#ff3c30' : '#131a24'; roundRect(ctx, 40, 218, 200, 226, 26); ctx.fill();
    text(ctx, s.gear, 140, 398, 200, hot ? '#fff' : s.gear === 'N' ? '#4dff80' : '#ffffff', 'center', 800);
    // Tempo
    text(ctx, String(Math.round(s.kmh)), 672, 410, 232, '#ffffff', 'right', 800);
    text(ctx, 'km/h', 688, 408, 44, '#8ea3b8', 'left', 600);
    this.leanArc(ctx, 890, 318, 92, s.lean || 0, 52);
    // Fusszeile
    ctx.fillStyle = '#1c2632'; ctx.fillRect(40, 470, W - 80, 3);
    if (s.road) shield(ctx, s.road, 40, 492, 58, 'left', s.raceTime != null ? 420 : 640);
    if (s.raceTime != null) { text(ctx, formatTime(s.raceTime), 984, 544, 60, '#ffffff', 'right', 700); if (s.cp) text(ctx, s.cp, 700, 540, 34, '#ffc23a', 'right', 700); }
    else text(ctx, s.offroad ? 'GELÄNDE' : `Trip ${(s.trip || 0).toFixed(1)} km`, 984, 540, 40, s.offroad ? '#ffb060' : '#8ea3b8', 'right');
  }

  drawHybrid(ctx, s) {
    const W = 384, H = 512;
    ctx.fillStyle = '#0a0f14'; ctx.fillRect(0, 0, W, H);
    text(ctx, String(Math.round(s.kmh)), W - 20, 158, 168, '#eaf6ff', 'right', 800);
    text(ctx, 'km/h', W - 22, 200, 34, '#8ea3b8', 'right');
    ctx.fillStyle = '#ff7a1c'; roundRect(ctx, 18, 222, 116, 142, 18); ctx.fill();
    text(ctx, s.gear, 76, 338, 126, '#0a0f14', 'center', 800);
    this.leanArc(ctx, 256, 300, 74, s.lean || 0, 40);
    ctx.fillStyle = '#24303c'; ctx.fillRect(18, 386, W - 36, 3);
    if (s.raceTime != null) { text(ctx, formatTime(s.raceTime), W - 18, 448, 56, '#fff', 'right', 700); if (s.cp) text(ctx, s.cp, W - 18, 494, 32, '#ffc23a', 'right', 700); }
    else { if (s.road) shield(ctx, s.road, 18, 400, 48, 'left', W - 36); text(ctx, `${(s.trip || 0).toFixed(1)} km`, W - 18, 494, 34, '#8ea3b8', 'right'); }
  }
}
