// Zeitrennen: Route, Checkpoints, Zeitnahme, Bestzeiten und Ghost.
import * as THREE from 'three';
import { buildBikeModel } from './bikemodels.js';
import { circuitRoute } from './circuits.js';
import { clamp, formatTime, lerp, wrapAngle } from './util.js';

// best2: neue Fahrleistungen, alte Bestzeiten waeren nicht mehr erreichbar
const KEY = (id) => 'avr-best2-' + id;

export function buildRoute(world, track) {
  const net = world.network, proj = world.proj;
  if (track.circuit) return circuitRoute(net, track.laps);
  const s = proj.toLocal(track.start[0], track.start[1]);
  const e = proj.toLocal(track.end[0], track.end[1]);
  const side = (r) => r.kind === 'street' && r.tags.highway !== 'trunk'; // Landstrassen an den Auffahrten: keine Abkuerzung
  const main = (r) => r.kind !== 'link' && !side(r);
  const sIds = net.nodesNear(s.x, s.z, 1500, main).slice(0, 16).map((n) => n.id);
  const eIds = net.nodesNear(e.x, e.z, 1500, main).slice(0, 16).map((n) => n.id);
  if (!sIds.length || !eIds.length) return null;
  const res = net.route(sIds, eIds, side);
  if (!res || !res.edges.length) return null;
  const pts = [];
  for (const ed of res.edges) {
    const r = ed.road;
    const da = r.origDense[ed.ka], db = r.origDense[ed.kb];
    const dir = db >= da ? 1 : -1;
    for (let i = da; dir > 0 ? i <= db : i >= db; i += dir) {
      const x = r.x[i], z = r.z[i];
      const last = pts[pts.length - 1];
      if (last && Math.hypot(last.x - x, last.z - z) < 2) continue;
      pts.push({ x, y: r.y[i], z, tx: r.tx[i] * dir, tz: r.tz[i] * dir, road: r, i, off: r.oneway ? 0 : -dir * r.hw * 0.5, hw: r.hw });
    }
  }
  if (pts.length < 10) return null;
  const cum = new Float32Array(pts.length);
  for (let i = 1; i < pts.length; i++) cum[i] = cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
  // Offset auf Punkt anwenden (Zweirichtungsstrassen)
  for (const p of pts) { p.gx = p.x + -p.tz * p.off; p.gz = p.z + p.tx * p.off; }
  return { pts, cum, length: cum[cum.length - 1] };
}

function guideMesh(route) {
  const pos = [], uv = [], idx = [];
  const W = 0.45;
  route.pts.forEach((p, k) => {
    const rx = -p.tz, rz = p.tx;
    pos.push(p.gx - rx * W, p.y + 0.06, p.gz - rz * W, p.gx + rx * W, p.y + 0.06, p.gz + rz * W);
    uv.push(0, route.cum[k], 1, route.cum[k]);
    if (k > 0) { const b = k * 2; idx.push(b - 2, b - 1, b, b - 1, b + 1, b); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true, blending: THREE.AdditiveBlending,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uFrom: { value: 0 } }]),
    vertexShader: `varying vec2 vUv;
#include <fog_pars_vertex>
void main(){ vUv = uv; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;
#include <fog_vertex>
}`,
    fragmentShader: `uniform float uTime, uFrom; varying vec2 vUv;
#include <fog_pars_fragment>
void main(){
  float c = fract((vUv.y - abs(vUv.x - 0.5) * 2.5) / 6.0 - uTime * 0.6);
  float a = smoothstep(0.0, 0.1, c) * smoothstep(0.55, 0.4, c);
  float ahead = smoothstep(uFrom - 5.0, uFrom + 10.0, vUv.y) * (1.0 - smoothstep(uFrom + 700.0, uFrom + 900.0, vUv.y));
  gl_FragColor = vec4(vec3(0.2, 0.95, 1.0) * a * ahead * 0.9, 1.0);
  #include <fog_fragment>
}`,
  });
  return new THREE.Mesh(g, mat);
}

let checkerTex = null;
function gate(p, finish, color) {
  const g = new THREE.Group();
  const w = p.hw + 1.2;
  const postMat = new THREE.MeshLambertMaterial({ color: 0x2a2d34 });
  for (const sx of [-w, w]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.4, 5.6, 0.4), postMat);
    post.position.set(sx, 2.8, 0);
    g.add(post);
  }
  let mat;
  if (finish) {
    if (!checkerTex) {
      const c = document.createElement('canvas'); c.width = 256; c.height = 32;
      const x = c.getContext('2d');
      for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) { x.fillStyle = (i + j) % 2 ? '#111' : '#fff'; x.fillRect(i * 16, j * 16, 16, 16); }
      checkerTex = new THREE.CanvasTexture(c); checkerTex.colorSpace = THREE.SRGBColorSpace;
      checkerTex.magFilter = THREE.NearestFilter;
    }
    mat = new THREE.MeshBasicMaterial({ map: checkerTex, fog: true });
  } else {
    mat = new THREE.MeshBasicMaterial({ color, fog: true, transparent: true, opacity: 0.9 });
  }
  const banner = new THREE.Mesh(new THREE.BoxGeometry(2 * w + 0.4, 0.9, 0.25), mat);
  banner.position.set(0, 5.6, 0);
  g.add(banner);
  // leuchtende Kanten
  const glow = new THREE.Mesh(new THREE.BoxGeometry(2 * w + 0.6, 0.12, 0.3), new THREE.MeshBasicMaterial({ color: finish ? 0xffd040 : color }));
  glow.position.set(0, 5.1, 0);
  g.add(glow);
  g.position.set(p.gx, p.y, p.gz);
  g.rotation.y = Math.atan2(-p.tx, -p.tz);
  return g;
}

export class Race {
  constructor(world, track, route, { hud, audio, bike }) {
    this.world = world; this.track = track; this.route = route;
    this.hud = hud; this.audio = audio; this.bike = bike;
    this.group = new THREE.Group();
    world.scene.add(this.group);
    this.guide = guideMesh(route);
    this.group.add(this.guide);
    const L = route.length;
    const n = clamp(Math.round(L / 1500), 3, 16);
    this.cps = [];
    if (route.cps) for (const c of route.cps) {
      const p = route.pts[c.idx], m = c.lapEnd ? new THREE.Group() : gate(p, false, 0x34e1ff); // Start/Ziel hat eine eigene Anlage
      this.group.add(m);
      this.cps.push({ ...c, p, mesh: m, prev: null });
    } else for (let k = 1; k <= n; k++) {
      const d = (L * k) / n - (k === n ? 25 : 0);
      let i = 0;
      while (i < route.pts.length - 1 && route.cum[i] < d) i++;
      const p = route.pts[i];
      const m = gate(p, k === n, 0x34e1ff);
      this.group.add(m);
      this.cps.push({ idx: i, p, mesh: m, finish: k === n, prev: null });
    }
    try { this.best = JSON.parse(localStorage.getItem(KEY(track.id)) || 'null'); } catch { this.best = null; }
    this.ghostModel = null;
    if (this.best?.ghost?.length) {
      this.ghostModel = buildBikeModel(0x40c8ff, { ghost: true, type: this.best.bike });
      this.ghostModel.traverse((o) => {
        if (o.isMesh) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.35; o.material.depthWrite = false; }
      });
      this.ghostModel.userData.rider.visible = true;
      world.scene.add(this.ghostModel);
    }
    this.reset();
  }

  get length() { return this.route.length; }

  reset() {
    this.state = 'countdown';
    this.count = 3.999;
    this.lastBeep = 4;
    this.time = 0;
    this.next = 0;
    this.splits = [];
    this.ghost = [];
    this.ghostTimer = 0;
    this.progress = 0;
    this.offTimer = 0;
    this.cps.forEach((c) => { c.mesh.visible = true; c.prev = null; });
    this.lapStart = 0; this.laps = [];
    this.respawn(0);
  }

  respawn(atIdx = null) {
    const r = this.route;
    let i = atIdx ?? (this.next > 0 ? this.cps[this.next - 1].idx : 0);
    i = Math.min(i, r.pts.length - 2);
    const p = r.pts[i];
    this.bike.placeAt(p.gx, p.y, p.gz, Math.atan2(-p.tx, -p.tz));
    this.progress = i;
  }

  status() {
    if (this.route.laps) {
      const lap = Math.min(this.route.laps, this.laps.length + 1);
      const run = this.state === 'running';
      return { raceTime: run ? this.time - this.lapStart : this.state === 'finished' ? this.time : 0, cp: this.state === 'finished' ? 'Gesamt' : `Runde ${lap}/${this.route.laps}` };
    }
    if (this.state === 'countdown') return { raceTime: 0, cp: `CP 0/${this.cps.length}` };
    return { raceTime: this.time, cp: `CP ${this.next}/${this.cps.length}` };
  }

  update(dt, ev) {
    const bike = this.bike, r = this.route;
    this.guide.material.uniforms.uTime.value += dt;
    this.guide.material.uniforms.uFrom.value = r.cum[this.progress] || 0;

    if (this.state === 'countdown') {
      bike.frozen = true;
      this.count -= dt;
      const c = Math.ceil(this.count);
      if (c < this.lastBeep && c > 0) { this.lastBeep = c; this.hud.message(String(c), this.track.name, 0.9, '#ffd040'); this.audio.burst('beep'); }
      if (this.count <= 0) {
        this.state = 'running'; bike.frozen = false;
        this.hud.message('LOS!', '', 1.2, '#6dff8a'); this.audio.burst('go');
      }
      return;
    }
    if (this.state === 'running') this.time += dt;

    // Fortschritt auf der Route
    let best = this.progress, bd = Infinity;
    const a = Math.max(0, this.progress - 30), b = Math.min(r.pts.length - 1, this.progress + 80);
    for (let i = a; i <= b; i++) {
      const p = r.pts[i];
      const d = (p.gx - bike.pos.x) ** 2 + (p.gz - bike.pos.z) ** 2 + (p.y - bike.pos.y) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    this.progress = best;
    const off = Math.sqrt(bd);
    if (this.state === 'running') {
      if (off > 45) {
        this.offTimer += dt;
        if (this.offTimer > 1.5 && !this._offShown) { this._offShown = true; this.hud.message('Falscher Weg!', 'B / R = zurück zum Checkpoint', 3, '#ff6060'); }
      } else { this.offTimer = 0; this._offShown = false; }
      // Geisterfahrer-Warnung
      const p = r.pts[this.progress];
      const fwd = bike.forward;
      if (bike.speed > 8 && fwd.x * p.tx + fwd.z * p.tz < -0.5 && off < 30) {
        if (!this._wrongShown) { this._wrongShown = true; this.hud.message('Falsche Richtung!', '', 2, '#ff6060'); }
      } else this._wrongShown = false;
    }

    // Checkpoints
    if (this.state === 'running' && this.next < this.cps.length) {
      const cp = this.cps[this.next];
      const p = cp.p;
      const ex = bike.pos.x - p.gx, ez = bike.pos.z - p.gz;
      const along = ex * p.tx + ez * p.tz, lat = ex * -p.tz + ez * p.tx;
      const crossed = cp.prev != null && cp.prev < 0 && cp.prev > -30 && along >= 0 && Math.abs(lat) < p.hw + 8 && Math.abs(bike.pos.y - p.y) < 10;
      cp.prev = along;
      if (crossed || (this.progress > cp.idx + 2 && off < 30)) this._pass(cp);
    }
    this.cps.forEach((c, k) => { c.mesh.visible = k >= this.next && k <= this.next + 1; });

    // Ghost aufnehmen / abspielen
    if (this.state === 'running') {
      this.ghostTimer += dt;
      if (this.ghostTimer >= 0.1) {
        this.ghostTimer -= 0.1;
        this.ghost.push([+bike.pos.x.toFixed(2), +bike.pos.y.toFixed(2), +bike.pos.z.toFixed(2), +bike.yaw.toFixed(3), +bike.lean.toFixed(3)]);
      }
    }
    if (this.ghostModel) {
      const g = this.best.ghost;
      const t = (this.state === 'finished' ? this.best.time : this.time) / 0.1;
      const i = Math.min(g.length - 2, Math.floor(t)), f = clamp(t - i, 0, 1);
      if (i >= 0) {
        const A = g[i], B = g[i + 1];
        this.ghostModel.position.set(lerp(A[0], B[0], f), lerp(A[1], B[1], f), lerp(A[2], B[2], f));
        const yaw = A[3] + wrapAngle(B[3] - A[3]) * f;
        this.ghostModel.rotation.set(0, yaw, -lerp(A[4], B[4], f), 'YXZ');
        this.ghostModel.visible = true;
      }
    }
  }

  _pass(cp) {
    this.splits.push(this.time);
    const k = this.next;
    this.next++;
    const bs = this.best?.splits?.[k];
    const delta = bs != null ? this.time - bs : null;
    const dtxt = delta == null ? '' : (delta <= 0 ? '−' : '+') + Math.abs(delta).toFixed(2) + ' s';
    const dcol = delta == null ? '#ffffff' : delta <= 0 ? '#6dff8a' : '#ff8080';
    this.audio.burst('checkpoint');
    let lapTxt = null;
    if (cp.lapEnd) {
      const t = this.time - this.lapStart, prevBest = Math.min(this.best?.bestLap ?? Infinity, ...this.laps);
      this.laps.push(t); this.lapStart = this.time;
      lapTxt = `Runde ${this.laps.length}: ${formatTime(t)}` + (t < prevBest && prevBest < Infinity ? ' ★ schnellste Runde' : '');
    }
    if (cp.finish) {
      this.state = 'finished';
      const isBest = !this.best || this.time < this.best.time;
      if (isBest) {
        this.best = { time: this.time, splits: this.splits, bestLap: this.laps.length ? Math.min(...this.laps, this.best?.bestLap ?? Infinity) : undefined, ghost: this.ghost, bike: this.bike.model.userData.type, date: Date.now() };
        try { localStorage.setItem(KEY(this.track.id), JSON.stringify(this.best)); }
        catch { try { localStorage.setItem(KEY(this.track.id), JSON.stringify({ ...this.best, ghost: [] })); } catch { /* voll */ } }
      }
      this.hud.message(isBest ? 'Neue Bestzeit!' : 'Ziel!', `${formatTime(this.time)} ${dtxt}  ·  R/B = nochmal`, 8, isBest ? '#ffd040' : '#ffffff');
    } else if (lapTxt) {
      this.hud.message(lapTxt, `Gesamt ${formatTime(this.time)}  ${dtxt}`, 3.5, dcol);
    } else {
      this.hud.message(formatTime(this.time), `Checkpoint ${this.next}/${this.cps.length}  ${dtxt}`, 2.2, dcol);
    }
  }

  dispose() {
    this.world.scene.remove(this.group);
    if (this.ghostModel) this.world.scene.remove(this.ghostModel);
  }
}

// Freies Training auf der Rennstrecke: Runden stoppen, ohne Countdown und Ziel
const LAP = (id) => 'avr-lap-' + id;
export const bestLap = (id) => { try { return +localStorage.getItem(LAP(id)) || null; } catch { return null; } };
export class LapTimer {
  constructor(id, pts, { hud, audio, bike }) {
    Object.assign(this, { id, pts, hud, audio, bike, time: 0, lap: 0, best: bestLap(id) });
    this.idx = this._find(0, pts.length); this.stage = -1; // -1 = noch nicht ueber die Linie gefahren
  }
  _find(a, len) {
    const n = this.pts.length, { x, z } = this.bike.pos; let b = 0, bd = Infinity;
    for (let k = 0; k < len; k++) { const i = (a + k + n) % n, d = (this.pts[i].x - x) ** 2 + (this.pts[i].z - z) ** 2; if (d < bd) { bd = d; b = i; } }
    this.d2 = bd;
    return b;
  }
  update(dt) {
    this.time += dt;
    const n = this.pts.length, was = this.idx;
    this.idx = this._find(was - 15, 45);
    if (this.d2 > 60 ** 2) this.idx = this._find(0, n); // zurueckgesetzt oder quer durchs Gelaende
    const f = this.idx / n, q = Math.floor(f * 4);
    if (this.stage >= 0 && this.stage < 3 && q === this.stage + 1) this.stage = q; // alle Viertel der Reihe nach, sonst zaehlt die Runde nicht
    if (was / n > 0.9 && f < 0.1) {
      if (this.stage === 3) {
        const t = this.time, rec = !this.best || t < this.best;
        if (rec) { this.best = t; try { localStorage.setItem(LAP(this.id), t.toFixed(3)); } catch { /* voll */ } }
        this.hud.message(`Runde ${this.lap}: ${formatTime(t)}`, rec ? '★ schnellste Runde' : `Bestzeit ${formatTime(this.best)}`, 4, rec ? '#ffd040' : '#ffffff');
        this.audio.burst('checkpoint');
      }
      this.lap++; this.stage = 0; this.time = 0;
    }
  }
  status() { return { raceTime: this.stage < 0 ? 0 : this.time, cp: this.lap ? `Runde ${this.lap}` : 'Training' }; }
}

export function bestTime(id) {
  try { return JSON.parse(localStorage.getItem(KEY(id)) || 'null')?.time ?? null; } catch { return null; }
}
