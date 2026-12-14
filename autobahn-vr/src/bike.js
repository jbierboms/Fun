// Motorrad: Modell + Arcade-Fahrphysik.
import * as THREE from 'three';
import { clamp, damp, lerp, wrapAngle, segProject } from './util.js';

const G = 9.81;
export const VMAX = 83; // m/s ~ 300 km/h
export const EYE = new THREE.Vector3(0, 1.36, 0.28);

const lam = (c, o = {}) => new THREE.MeshLambertMaterial({ color: c, flatShading: true, ...o });

export function buildBikeModel(accent = 0xd4202c) {
  const g = new THREE.Group();
  const black = lam(0x1a1a1e), dark = lam(0x33343a), chrome = lam(0xb9bcc4), paint = lam(accent);
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent = g) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    parent.add(m);
    return m;
  };
  // Raeder
  const wheel = new THREE.CylinderGeometry(0.33, 0.33, 0.19, 18).rotateZ(Math.PI / 2);
  const rim = new THREE.CylinderGeometry(0.22, 0.22, 0.2, 10).rotateZ(Math.PI / 2);
  add(wheel, black, 0, 0.33, 0.72); add(rim, chrome, 0, 0.33, 0.72);
  const front = new THREE.Group();
  front.position.set(0, 0, 0);
  g.add(front);
  // Rahmen / Motor
  add(new THREE.BoxGeometry(0.34, 0.36, 0.62), dark, 0, 0.52, 0.02);
  add(new THREE.CylinderGeometry(0.06, 0.07, 0.8, 8).rotateX(Math.PI / 2 - 0.25), chrome, 0.17, 0.42, 0.55);
  // Tank
  const tank = add(new THREE.BoxGeometry(0.42, 0.26, 0.62), paint, 0, 0.92, -0.12, 0.12);
  tank.scale.set(1, 1, 1);
  // Sitz + Heck
  add(new THREE.BoxGeometry(0.3, 0.1, 0.55), black, 0, 0.86, 0.38, -0.05);
  add(new THREE.BoxGeometry(0.26, 0.16, 0.5), paint, 0, 0.88, 0.78, -0.3);
  add(new THREE.BoxGeometry(0.16, 0.05, 0.04), lam(0xff2020, { emissive: 0x900000 }), 0, 0.95, 1.03);
  // Verkleidung vorne
  const fair = add(new THREE.ConeGeometry(0.26, 0.5, 6).rotateX(-Math.PI / 2), paint, 0, 0.9, -0.78, 0.25);
  fair.scale.set(1, 0.8, 1);
  // Lenkkopf (dreht mit)
  const bars = new THREE.Group();
  bars.position.set(0, 1.0, -0.5);
  g.add(bars);
  add(new THREE.CylinderGeometry(0.018, 0.018, 0.68, 8).rotateZ(Math.PI / 2), chrome, 0, 0.04, 0.12, 0, 0, 0, bars);
  add(new THREE.CylinderGeometry(0.022, 0.022, 0.13, 8).rotateZ(Math.PI / 2), black, -0.3, 0.04, 0.12, 0, 0, 0, bars);
  add(new THREE.CylinderGeometry(0.022, 0.022, 0.13, 8).rotateZ(Math.PI / 2), black, 0.3, 0.04, 0.12, 0, 0, 0, bars);
  // Gabel + Vorderrad an den Lenker gebunden
  const fork = new THREE.Group();
  bars.add(fork);
  for (const sx of [-0.1, 0.1]) add(new THREE.CylinderGeometry(0.025, 0.025, 0.85, 8), chrome, sx, -0.36, -0.12, 0.42, 0, 0, fork);
  add(wheel, black, 0, -0.67, -0.25, 0, 0, 0, fork);
  add(rim, chrome, 0, -0.67, -0.25, 0, 0, 0, fork);
  // Scheinwerfer
  add(new THREE.CircleGeometry(0.08, 12), lam(0xffffff, { emissive: 0xfff4d0 }), 0, 0.9, -1.04);
  // Spiegel
  for (const sx of [-0.28, 0.28]) {
    add(new THREE.CylinderGeometry(0.008, 0.008, 0.16, 5), dark, sx, 0.13, 0.08, 0.4, 0, 0, bars);
    add(new THREE.BoxGeometry(0.1, 0.06, 0.02), dark, sx * 1.05, 0.2, 0.02, 0, 0, 0, bars);
  }
  // Windschild
  add(new THREE.PlaneGeometry(0.36, 0.22), new THREE.MeshBasicMaterial({ color: 0x9fc0ff, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }), 0, 1.24, -0.6, -0.75);

  // Fahrer (nur in Verfolgerkamera sichtbar)
  const rider = new THREE.Group();
  const suit = lam(0x202228), helm = lam(accent);
  add(new THREE.BoxGeometry(0.4, 0.55, 0.3), suit, 0, 1.25, 0.2, -0.8, 0, 0, rider);
  add(new THREE.SphereGeometry(0.15, 10, 8), helm, 0, 1.45, -0.08, 0, 0, 0, rider);
  for (const sx of [-0.18, 0.18]) {
    add(new THREE.BoxGeometry(0.1, 0.1, 0.5), suit, sx, 1.2, -0.2, 0.5, 0, 0, rider);
    add(new THREE.BoxGeometry(0.13, 0.45, 0.13), suit, sx, 0.8, 0.25, 0.9, 0, 0, rider);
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
    this.lean = damp(this.lean, targetLean, this.air ? 1 : 5.5, dt);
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
