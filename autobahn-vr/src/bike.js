// Motorrad: Modell + Arcade-Fahrphysik.
import * as THREE from 'three';
import { clamp, damp, lerp, wrapAngle, segProject } from './util.js';

const G = 9.81;
export const VMAX = 83; // m/s ~ 300 km/h
export const EYE = new THREE.Vector3(0, 1.36, 0.28);

const lam = (c, o = {}) => new THREE.MeshLambertMaterial({ color: c, flatShading: true, ...o });
const std = (c, metal, rough, o = {}) => new THREE.MeshStandardMaterial({ color: c, metalness: metal, roughness: rough, ...o });

export function buildBikeModel(accent = 0xd4202c, { ghost = false } = {}) {
  const g = new THREE.Group();
  const black = std(0x16171b, 0.1, 0.75), dark = std(0x2e3036, 0.5, 0.45), chrome = std(0xdfe3ea, 1.0, 0.18);
  const paint = std(accent, 0.35, 0.28), white = std(0xf4f4f6, 0.2, 0.3), tire = std(0x101012, 0, 0.9);
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent = g) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    parent.add(m);
    return m;
  };
  // Raeder: Reifen (Torus) + Felge + Bremsscheibe
  const tireGeo = new THREE.TorusGeometry(0.27, 0.075, 10, 28).rotateY(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.06, 20).rotateZ(Math.PI / 2);
  const discGeo = new THREE.CylinderGeometry(0.15, 0.15, 0.012, 20).rotateZ(Math.PI / 2);
  const wheel = (parent, x, y, z) => {
    add(tireGeo, tire, x, y, z, 0, 0, 0, parent);
    add(rimGeo, dark, x, y, z, 0, 0, 0, parent);
    add(discGeo, chrome, x + 0.07, y, z, 0, 0, 0, parent);
  };
  wheel(g, 0, 0.33, 0.72);
  // Schwinge, Motor, Auspuff
  add(new THREE.BoxGeometry(0.06, 0.06, 0.62), dark, 0.1, 0.38, 0.45, 0.25);
  add(new THREE.BoxGeometry(0.06, 0.06, 0.62), dark, -0.1, 0.38, 0.45, 0.25);
  add(new THREE.BoxGeometry(0.3, 0.34, 0.5), dark, 0, 0.5, -0.02);
  for (let k = 0; k < 4; k++) add(new THREE.CylinderGeometry(0.022, 0.022, 0.32, 8), chrome, -0.09 + k * 0.06, 0.48, -0.3, 0.5);
  add(new THREE.CylinderGeometry(0.065, 0.05, 0.5, 12).rotateX(Math.PI / 2 - 0.3), chrome, 0.16, 0.5, 0.62);
  add(new THREE.CylinderGeometry(0.068, 0.068, 0.02, 12).rotateX(Math.PI / 2 - 0.3), black, 0.16, 0.57, 0.87);
  // Rahmen-Seitenverkleidung
  for (const sx of [-1, 1]) {
    const side = add(new THREE.BoxGeometry(0.03, 0.32, 0.7), paint, sx * 0.19, 0.72, -0.3, 0, sx * 0.12, 0);
    side.rotation.x = -0.25;
    add(new THREE.BoxGeometry(0.032, 0.05, 0.6), white, sx * 0.195, 0.79, -0.32, -0.25, sx * 0.12, 0);
  }
  // Tank (rund) mit Streifen
  const tank = add(new THREE.SphereGeometry(1, 20, 14), paint, 0, 0.93, -0.12);
  tank.scale.set(0.22, 0.14, 0.34);
  add(new THREE.CylinderGeometry(0.035, 0.035, 0.015, 12), chrome, 0, 1.065, -0.05);
  // Sitz + Heck
  add(new THREE.BoxGeometry(0.28, 0.08, 0.5), black, 0, 0.88, 0.36, -0.06);
  const tail = add(new THREE.ConeGeometry(0.15, 0.6, 4).rotateX(Math.PI / 2).rotateZ(Math.PI / 4), paint, 0, 0.92, 0.8, -0.18);
  tail.scale.set(1.2, 0.8, 1);
  add(new THREE.BoxGeometry(0.15, 0.04, 0.03), std(0xff2020, 0, 0.5, { emissive: 0xc00000 }), 0, 0.95, 1.1);
  // Front: Verkleidung mit Doppelscheinwerfer
  const nose = add(new THREE.SphereGeometry(1, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), paint, 0, 0.9, -0.72, -Math.PI / 2 - 0.35);
  nose.scale.set(0.25, 0.38, 0.22);
  for (const sx of [-0.08, 0.08]) add(new THREE.CircleGeometry(0.05, 14), std(0xffffff, 0, 0.2, { emissive: 0xfff2cc, emissiveIntensity: 1.5 }), sx, 0.9, -1.09, 0, 0, 0);
  // Lenkkopf (dreht mit)
  const bars = new THREE.Group();
  bars.position.set(0, 1.0, -0.5);
  g.add(bars);
  add(new THREE.CylinderGeometry(0.017, 0.017, 0.62, 10).rotateZ(Math.PI / 2), chrome, 0, 0.04, 0.12, 0, 0, 0, bars);
  for (const sx of [-1, 1]) {
    add(new THREE.CylinderGeometry(0.024, 0.024, 0.13, 10).rotateZ(Math.PI / 2), black, sx * 0.3, 0.04, 0.12, 0, 0, 0, bars);
    // Handprotektor
    const guard = add(new THREE.BoxGeometry(0.04, 0.07, 0.16), paint, sx * 0.34, 0.06, 0.04, 0, sx * 0.3, 0, bars);
    guard.scale.set(1, 1, 1);
    // Hebel
    add(new THREE.BoxGeometry(0.16, 0.012, 0.02), dark, sx * 0.25, 0.05, 0.03, 0, -sx * 0.15, 0, bars);
  }
  const fork = new THREE.Group();
  bars.add(fork);
  for (const sx of [-0.1, 0.1]) {
    add(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 10), std(0xc9a23a, 0.9, 0.25), sx, -0.16, -0.04, 0.42, 0, 0, fork);
    add(new THREE.CylinderGeometry(0.024, 0.024, 0.45, 10), chrome, sx, -0.53, -0.21, 0.42, 0, 0, fork);
  }
  wheel(fork, 0, -0.67, -0.25);
  const fender = add(new THREE.TorusGeometry(0.33, 0.05, 6, 14, Math.PI * 0.55).rotateY(Math.PI / 2), paint, 0, -0.67, -0.25, Math.PI * 0.2, 0, 0, fork);
  fender.scale.set(1.4, 1, 1);
  // Spiegel
  for (const sx of [-0.27, 0.27]) {
    add(new THREE.CylinderGeometry(0.008, 0.008, 0.15, 6), dark, sx, 0.13, 0.04, 0.4, 0, 0, bars);
    const mir = add(new THREE.SphereGeometry(1, 10, 6), black, sx * 1.08, 0.2, -0.0, 0, 0, 0, bars);
    mir.scale.set(0.06, 0.035, 0.02);
  }
  // Windschild
  add(new THREE.PlaneGeometry(0.34, 0.24), new THREE.MeshBasicMaterial({ color: 0x9fc0ff, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }), 0, 1.27, -0.62, -0.7);
  // Instrumententraeger
  add(new THREE.BoxGeometry(0.3, 0.17, 0.05), black, 0, 1.14, -0.54, -0.55);

  // Schatten (Blob)
  if (!ghost) {
    const sh = new THREE.Mesh(new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.38, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    sh.scale.set(0.45, 1, 1.15);
    sh.position.y = 0.03;
    sh.renderOrder = 1;
    g.add(sh);
  }

  // Fahrer (nur in Verfolgerkamera sichtbar)
  const rider = new THREE.Group();
  const suit = std(0x23252c, 0.1, 0.7), helm = std(accent, 0.3, 0.2), visor = std(0x101018, 0.6, 0.1);
  add(new THREE.BoxGeometry(0.38, 0.5, 0.28), suit, 0, 1.22, 0.18, -0.85, 0, 0, rider);
  const h = add(new THREE.SphereGeometry(0.15, 16, 12), helm, 0, 1.45, -0.08, 0, 0, 0, rider);
  h.scale.set(1, 1, 1.1);
  add(new THREE.SphereGeometry(0.152, 16, 8, -0.9, 1.8, 1.1, 0.6), visor, 0, 1.45, -0.08, 0, Math.PI, 0, rider);
  add(new THREE.BoxGeometry(0.42, 0.08, 0.22), white, 0, 1.36, 0.08, -0.85, 0, 0, rider);
  for (const sx of [-0.18, 0.18]) {
    add(new THREE.BoxGeometry(0.09, 0.09, 0.48), suit, sx, 1.2, -0.2, 0.55, 0, 0, rider);
    add(new THREE.BoxGeometry(0.13, 0.42, 0.13), suit, sx * 1.1, 0.78, 0.22, 0.95, 0, 0, rider);
    add(new THREE.BoxGeometry(0.1, 0.35, 0.1), suit, sx * 1.15, 0.6, 0.45, -0.4, 0, 0, rider);
  }
  g.add(rider);

  // Cockpit-Display-Halter
  const dashAnchor = new THREE.Group();
  dashAnchor.position.set(0, 1.17, -0.5);
  dashAnchor.rotation.x = -0.55;
  g.add(dashAnchor);

  g.userData = { bars, rider, dashAnchor };
  return g;
}

export class Bike {
  constructor(world, model) {
    this.world = world;
    this.model = model;
    this.pos = new THREE.Vector3();
    this.yaw = 0;
    this.speed = 0;
    this.lean = 0;
    this.pitch = 0;
    this.vy = 0;
    this.air = false;
    this.surf = null;
    this.offroad = false;
    this.steerVis = 0;
    this.yawRate = 0;
    this.events = [];
    this.shake = 0;
    this.frozen = false;
  }

  get forward() { return new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }
  get kmh() { return this.speed * 3.6; }

  placeAt(x, y, z, yaw) {
    this.pos.set(x, y, z);
    this.yaw = yaw;
    this.speed = 0; this.lean = 0; this.vy = 0; this.air = false;
    this.surf = this.world.network.surface(x, z, y + 0.5);
  }

  _ground(x, z, y) {
    const s = this.world.network.surface(x, z, y);
    if (s) return { h: s.h, surf: s };
    return { h: this.world.terrain.ground(x, z).h, surf: null };
  }

  crash(strength = 1) {
    this.speed *= 0.35;
    this.shake = 0.6 * strength;
    this.events.push('crash');
  }

  update(dt, inp) {
    const net = this.world.network;
    let v = this.speed;
    const off = this.offroad && !this.air;
    const vmax = off ? 24 : VMAX;
    const thr = this.frozen ? 0 : inp.throttle;
    let a = thr * 9.5 * Math.max(0, 1 - (v / vmax) ** 2);
    a -= inp.brake * 11;
    if (thr < 0.05) a -= 0.9 + v * 0.012;
    if (off) a -= 1.5 + 0.004 * v * v;
    if (this.frozen) a = -12;
    if (this.air) a = -0.002 * v * v;
    v = Math.max(0, v + a * dt);
    this.speed = v;

    // Lenken / Schräglage
    const maxLean = 0.85 * clamp(v / 12, 0.15, 1);
    let steer = inp.steer;
    let targetLean = steer * maxLean;
    let yawRate;
    const slow = clamp(v / 7, 0, 1);

    // Lenkhilfe: haelt die Spur in langen Kurven
    if (inp.assist && this.surf && !this.air && Math.abs(steer) < 0.12 && v > 5) {
      const r = this.surf.road, i = this.surf.i;
      const ry = Math.atan2(-r.tx[i], -r.tz[i]);
      let diff = wrapAngle(ry - this.yaw);
      let dir = 1;
      if (Math.abs(diff) > Math.PI / 2) { dir = -1; diff = wrapAngle(diff + Math.PI); }
      if (Math.abs(diff) < 0.45 && (dir > 0 || !r.oneway)) {
        // Kruemmung der Strasse (positiv = Linkskurve in Indexrichtung)
        const j = Math.min(r.n - 1, i + 3), k = Math.max(0, i - 3);
        const ang = wrapAngle(Math.atan2(-r.tx[j], -r.tz[j]) - Math.atan2(-r.tx[k], -r.tz[k]));
        const ds = r.s[j] - r.s[k] || 1;
        const curv = ang / ds;
        const wantRight = -curv * v * dir - diff * 0.8;
        targetLean = clamp(Math.atan((wantRight * v) / G), -maxLean, maxLean);
      }
    }
    this.lean = damp(this.lean, targetLean, this.air ? 1 : inp.handlebar ? 3.2 : 5.5, dt);
    yawRate = lerp(steer * v / 2.2, (G * Math.tan(this.lean)) / Math.max(v, 1), slow);
    if (this.air) yawRate *= 0.2;
    // yawRate > 0 = Rechtskurve = Gier nimmt ab
    this.yaw = wrapAngle(this.yaw - yawRate * dt);
    this.yawRate = yawRate;
    this.steerVis = damp(this.steerVis, v < 6 ? steer * 0.5 : steer * 0.08 - this.lean * 0.05, 8, dt);

    // Bewegen
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const px = this.pos.x, pz = this.pos.z, py = this.pos.y;
    let nx = px + fx * v * dt, nz = pz + fz * v * dt;

    // Leitplanken
    const prev = this.surf;
    let g = this._ground(nx, nz, py + 0.3);
    if (prev && !g.surf && !this.air) {
      const r = prev.road;
      let best = null;
      for (let i = Math.max(0, prev.i - 4); i < Math.min(r.n - 1, prev.i + 5); i++) {
        const p = segProject(nx, nz, r.x[i], r.z[i], r.x[i + 1], r.z[i + 1]);
        if (!best || p.d2 < best.d2) best = { ...p, i };
      }
      if (best && Math.abs(best.lat) > r.hw - 0.2) {
        const side = best.lat > 0 ? r.guardR : r.guardL;
        const gi = best.t > 0.5 ? best.i + 1 : best.i;
        if (side[gi]) {
          const pt = net.pointAt(r, best.i, best.t, Math.sign(best.lat) * (r.hw - 0.4));
          nx = pt.x; nz = pt.z;
          let ry = Math.atan2(-pt.tx, -pt.tz);
          if (Math.abs(wrapAngle(ry - this.yaw)) > Math.PI / 2) ry = wrapAngle(ry + Math.PI);
          const hit = Math.abs(Math.sin(wrapAngle(ry - this.yaw)));
          this.yaw = wrapAngle(lerp(this.yaw, this.yaw + wrapAngle(ry - this.yaw), 0.8));
          this.speed *= 1 - clamp(hit * 1.5, 0.03, 0.5);
          this.lean *= 0.5;
          this.events.push(hit > 0.15 ? 'bump' : 'scrape');
          g = this._ground(nx, nz, py + 0.3);
        }
      }
    }

    this.pos.x = nx; this.pos.z = nz;
    this.surf = g.surf;
    this.offroad = !g.surf;
    const gh = g.h;
    if (!this.air) {
      if (gh < py - 0.8 && v > 8) {
        this.air = true;
        this.vy = this._lastVy || 0;
      } else {
        this.pos.y = gh;
        this._lastVy = clamp((gh - py) / Math.max(dt, 1e-3), -30, 30);
      }
    }
    if (this.air) {
      this.vy -= G * dt;
      this.pos.y += this.vy * dt;
      if (this.pos.y <= gh) {
        this.pos.y = gh;
        if (this.vy < -7) this.events.push('land');
        this.air = false;
        this.vy = 0;
      }
    }

    // Nickwinkel aus Gelaende
    const hf = this._ground(this.pos.x + fx * 1.5, this.pos.z + fz * 1.5, this.pos.y + 0.5).h;
    const hb = this._ground(this.pos.x - fx * 1.5, this.pos.z - fz * 1.5, this.pos.y + 0.5).h;
    const tp = this.air ? this.pitch : clamp(Math.atan2(hf - hb, 3), -0.35, 0.35);
    this.pitch = damp(this.pitch, tp, 8, dt);
    this.shake = Math.max(0, this.shake - dt);

    // Modell
    const m = this.model;
    m.position.copy(this.pos);
    m.rotation.set(this.pitch, this.yaw, -this.lean, 'YXZ');
    m.userData.bars.rotation.y = -this.steerVis;
  }
}
