// Einfacher KI-Verkehr auf den Richtungsfahrbahnen.
import * as THREE from 'three';
import { clamp, damp } from './util.js';
import { colored, contactMaterial, mergeColored } from './style.js';

export const CAR_COLORS = [0xeceae4, 0x24262c, 0x9aa0a8, 0x2f5a94, 0xb23a30, 0x4a7358, 0xcfc4aa, 0x55626e, 0xdba23a, 0x79a9c4];

const box = (w, h, l, x, y, z, col) => colored(new THREE.BoxGeometry(w, h, l).translate(x, y, z), col);
const DARK = 0x14161a, GLASS = 0x1c2631;

// Seitenprofil [z, y] auf Breite w; fn(y) verjuengt nach oben
function prof(pts, w, bevel, col, fn = null) {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(-z, y))), { depth: w - 2 * bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1 });
  g.translate(0, 0, -(w - 2 * bevel) / 2).rotateY(Math.PI / 2);
  if (fn) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * fn(p.getY(i), p.getZ(i))); }
  return colored(g, col);
}
const wheel = (r, w, x, z) => [colored(new THREE.CylinderGeometry(r, r, w, 14).rotateZ(Math.PI / 2).translate(x, r, z), DARK), colored(new THREE.CylinderGeometry(r * 0.6, r * 0.6, w + 0.03, 10).rotateZ(Math.PI / 2).translate(x, r, z), 0x9aa0a8)];

const KINDS = {
  limousine: { k: 1, glass: [[-1.05, 0.9], [-0.3, 1.36], [0.75, 1.4], [1.6, 0.95]], roof: [[-0.32, 1.33], [0.78, 1.37], [0.72, 1.45], [-0.2, 1.42]], tail: 0.96 },
  kombi: { k: 1.02, glass: [[-1.05, 0.9], [-0.3, 1.38], [1.7, 1.42], [2.1, 0.95]], roof: [[-0.32, 1.35], [1.78, 1.38], [1.74, 1.47], [-0.2, 1.44]], tail: 0.98 },
  suv: { k: 1.16, glass: [[-0.95, 0.92], [-0.4, 1.36], [1.65, 1.4], [2.05, 0.95]], roof: [[-0.42, 1.33], [1.75, 1.36], [1.7, 1.46], [-0.3, 1.43]], tail: 1.0 },
};
function carGeo({ k, glass, roof, tail }) {
  const nar = (y, z) => (y > 0.92 ? 1 - 0.24 * Math.min(1, (y - 0.92) / 0.5) : 1) * (1 - 0.1 * Math.max(0, Math.abs(z) - 1.7) / 0.55);
  const g = mergeColored([
    prof([[-2.2, 0.28], [-2.28, 0.55], [-2.12, 0.76], [-1.0, 0.93], [1.55, 0.97], [2.15, tail], [2.26, 0.7], [2.2, 0.3]], 1.84, 0.07, 0xffffff, nar),
    prof(glass, 1.72, 0.03, GLASS, nar), prof(roof, 1.74, 0.03, 0xffffff, nar),
    prof([[-2.0, 0.2], [-2.05, 0.34], [2.1, 0.34], [2.05, 0.2]], 1.78, 0, DARK),
    box(0.9, 0.16, 0.06, 0, 0.5, -2.25, DARK), box(0.52, 0.12, 0.03, 0, 0.58, 2.26, 0xe8e8e8), box(0.52, 0.11, 0.03, 0, 0.42, -2.28, 0xe8e8e8),
    ...[-1, 1].flatMap((s) => [box(0.16, 0.12, 0.1, s * 1.0, 0.98, -0.72, 0xffffff), ...[-1.38, 1.36].flatMap((z) => [colored(new THREE.CylinderGeometry(0.4, 0.4, 0.03, 16).rotateZ(Math.PI / 2).translate(s * 0.915, 0.36, z), DARK), ...wheel(0.335, 0.24, s * 0.82, z)])]),
  ]);
  if (k !== 1) { const p = g.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) > 0.7) p.setY(i, 0.7 + (p.getY(i) - 0.7) * k + (k - 1)); }
  return g;
}
// Einfaches Auto fuer geparkte Fahrzeuge; low = Fernstufe mit rund 50 Dreiecken
export function parkedGeo(low = false) {
  const nar = (y) => (y > 0.92 ? 1 - 0.24 * Math.min(1, (y - 0.92) / 0.5) : 1);
  return mergeColored([
    prof([[-2.15, 0.3], [-2.25, 0.62], [-1.0, 0.93], [1.55, 0.97], [2.2, 0.92], [2.2, 0.3]], 1.8, 0, 0xffffff), prof([[-1.05, 0.9], [-0.3, 1.38], [1.3, 1.42], [1.95, 0.95]], 1.7, 0, GLASS, nar), prof([[-0.32, 1.36], [1.32, 1.4], [1.25, 1.46], [-0.2, 1.43]], 1.72, 0, 0xffffff, nar),
    ...(low ? [] : [-1, 1]).flatMap((s) => [box(0.4, 0.11, 0.05, s * 0.62, 0.76, 2.2, 0x9a1d14), ...[-1.38, 1.36].map((z) => colored(new THREE.CylinderGeometry(0.33, 0.33, 0.24, 8).rotateZ(Math.PI / 2).translate(s * 0.82, 0.33, z), DARK))]),
  ]);
}
function carLights() {
  return mergeColored([-1, 1].flatMap((s) => [box(0.46, 0.11, 0.06, s * 0.6, 0.78, 2.22, 0xff2414), box(0.4, 0.1, 0.08, s * 0.62, 0.66, -2.2, 0xfff2cc)]));
}
function truckGeo() {
  return mergeColored([
    prof([[-7.5, 0.55], [-7.55, 1.9], [-7.25, 3.0], [-6.7, 3.35], [-5.3, 3.75], [-5.3, 0.55]], 2.46, 0.08, 0xd8dce2),
    prof([[-7.57, 1.75], [-7.32, 2.75], [-7.1, 2.75], [-7.3, 1.75]], 2.2, 0, GLASS), box(2.5, 0.75, 0.9, 0, 2.15, -6.55, GLASS), box(2.1, 0.7, 0.08, 0, 1.0, -7.56, DARK),
    prof([[-5.0, 1.1], [-5.0, 3.95], [7.2, 3.95], [7.2, 1.1]], 2.55, 0.05, 0xffffff), box(2.2, 0.35, 12.0, 0, 0.92, 1.1, 0x33363c),
    ...[-1, 1].flatMap((s) => [box(0.05, 0.6, 4.6, s * 1.2, 0.75, -0.2, 0xb8bdc4), box(0.12, 0.7, 0.3, s * 1.42, 2.3, -7.3, DARK), ...[-6.5, -3.4, 3.6, 4.8, 6.0].flatMap((z) => wheel(0.5, 0.34, s * 1.05, z))]),
    box(2.4, 0.18, 0.1, 0, 0.62, 7.15, 0xc8ccd0),
  ]);
}
function truckLights() {
  return mergeColored([-1, 1].flatMap((s) => [box(0.4, 0.16, 0.05, s * 0.9, 0.86, 7.22, 0xff2414), box(0.1, 0.1, 0.05, s * 1.15, 3.8, 7.24, 0xff2414), box(0.42, 0.18, 0.08, s * 0.9, 0.78, -7.56, 0xfff2cc)]));
}
export class Traffic {
  constructor(world, { enabled = true } = {}) {
    this.world = world;
    this.enabled = enabled;
    this.cars = [];
    const Q = world.q;
    this.maxCars = world.city ? Q.cars : Math.min(30, Q.cars);
    this.maxTrucks = world.city ? Math.min(4, Q.trucks) : Q.trucks;
    const body = Q.lite ? new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }) : new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: 0.15, roughness: 0.38 });
    const light = new THREE.MeshBasicMaterial({ vertexColors: true });
    this.sets = [
      ...Object.values(KINDS).map((k) => [new THREE.InstancedMesh(carGeo(k), body, this.maxCars), new THREE.InstancedMesh(carLights(), light, this.maxCars)]),
      [new THREE.InstancedMesh(truckGeo(), body, this.maxTrucks), new THREE.InstancedMesh(truckLights(), light, this.maxTrucks)],
    ];
    this.contact = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0.04, 0), contactMaterial(), this.maxCars + this.maxTrucks);
    const c = new THREE.Color(0xffffff);
    for (const [m] of this.sets) { m.setColorAt(0, c); m.castShadow = m.receiveShadow = true; }
    this.meshes = [...this.sets.flat(), this.contact];
    for (const m of this.meshes) { m.frustumCulled = false; m.count = 0; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); world.scene.add(m); }
    this.spawnTimer = 0;
    this.hitCooldown = 0;
    this.passes = [];
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(0, 0, 0, 'YXZ'); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(1, 1, 1);
  }

  // Autos, an denen man gerade vorbeifaehrt: [{ rel }]
  clear() { this.cars.length = 0; }

  // --- Stadt: beide Richtungen, Abbiegen an Kreuzungen ---
  _spawnCity(bike) {
    if (this.cars.length >= this.maxCars) return;
    const net = this.world.network, fwd = bike.forward, truck = Math.random() < 0.08 && this.cars.filter((c) => c.truck).length < this.maxTrucks;
    for (let a = 0; a < 5; a++) {
      const w = Math.random() * 6.28, d = 130 + Math.random() * 330, x = bike.pos.x + Math.cos(w) * d + fwd.x * 90, z = bike.pos.z + Math.sin(w) * d + fwd.z * 90;
      const nr = net.nearest(x, z, 60, (r) => r.length > 25 && r.kind !== 'link' && (!truck || r.rank >= 2));
      if (!nr) continue;
      const r = nr.road, dir = r.oneway || Math.random() < 0.5 ? 1 : -1, s = dir > 0 ? r.s[nr.i] : r.length - r.s[nr.i], px = r.x[nr.i], pz = r.z[nr.i];
      if (Math.hypot(px - bike.pos.x, pz - bike.pos.z) < 110 || this.cars.some((c) => Math.hypot(c.x - px, c.z - pz) < 18)) continue;
      const c = { col: new THREE.Color(truck ? 0xe9e4d8 : CAR_COLORS[Math.floor(Math.random() * CAR_COLORS.length)]), road: r, s, i: nr.i, dir, lane: Math.floor(Math.random() * r.lanesPerDir), f: 0.85 + Math.random() * 0.25, speed: 6, desired: 10, truck, kind: Math.floor(Math.random() * 3), half: truck ? 7.4 : 2.3, hw: truck ? 1.3 : 0.95, x: px, y: 0, z: pz, yaw: 0, wait: 0, bx: 0, bz: 0, byaw: 0 };
      this._plan(c); this.cars.push(c);
      return;
    }
  }

  // naechste Strasse am Ende vorab waehlen: meist geradeaus, sonst abbiegen
  _plan(c) {
    const r = c.road, end = c.dir > 0 ? r.nodes.length - 1 : 0, e = c.dir > 0 ? r.n - 1 : 0, dx = r.tx[e] * c.dir, dz = r.tz[e] * c.dir, opts = [];
    for (const o of this.world.network.nodeOcc.get(r.nodes[end]) || []) {
      if (!o.road.y || o.road.length < 8) continue;
      const i = o.road.origDense[o.k];
      for (const dir of o.road.oneway ? [1] : [1, -1]) {
        if (dir > 0 ? o.k >= o.road.nodes.length - 1 : o.k === 0) continue;
        const dot = (o.road.tx[i] * dx + o.road.tz[i] * dz) * dir;
        if (dot < -0.75) continue; // nicht wenden
        opts.push({ road: o.road, dir, i, dot, w: (dot > 0.8 ? 3 : 1) * (1 + (o.road.rank ?? 5)) });
      }
    }
    let k = Math.random() * opts.reduce((s, o) => s + o.w, 0);
    c.next = opts.find((o) => (k -= o.w) <= 0) || opts[0] || null;
  }

  _advanceCity(c) {
    const n = c.next, over = c.s - c.road.length;
    if (!n) return false;
    const ox = c.x, oz = c.z, oy = c.yaw;
    c.road = n.road; c.dir = n.dir; c.i = Math.min(n.i, n.road.n - 2); c.lane = Math.min(c.lane, n.road.lanesPerDir - 1);
    c.s = over + (n.dir > 0 ? n.road.s[n.i] : n.road.length - n.road.s[n.i]);
    const p = this.world.network.pointAt(c.road, c.i, 0, c.dir * c.road.laneOffset(c.lane)), y = Math.atan2(-p.tx * c.dir, -p.tz * c.dir);
    // Versatz merken und weich abbauen, dadurch faehrt das Auto einen Bogen statt zu springen
    c.bx = ox - p.x; c.bz = oz - p.z; c.byaw = Math.atan2(Math.sin(oy - y), Math.cos(oy - y));
    this._plan(c);
    return true;
  }

  // Tempo in der Stadt: Limit, Abbiegen, Hindernis voraus
  _cityLimit(c, bike, dt) {
    let lim = (c.road.limit / 3.6) * c.f;
    const left = c.road.length - c.s;
    if (left < 26 && (!c.next || c.next.dot < 0.85)) lim = Math.min(lim, 4.5 + Math.max(0, left - 6) * 0.35);
    const fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw), reach = c.half + 5 + c.speed * 1.1;
    c.wait = c.speed < 0.6 ? c.wait + dt : Math.max(0, c.wait - dt * 0.5);
    const see = (x, y, z, half, v, yaw) => {
      const dx = x - c.x, dz = z - c.z, al = dx * fx + dz * fz;
      if (al < 0.5 || al > reach + half || Math.abs(dx * -fz + dz * fx) > 1.7 || Math.abs(y - c.y) > 3) return;
      const co = Math.cos(yaw - c.yaw);
      if (co < -0.5 || (co < 0.7 && c.wait > 2.5)) return; // Gegenverkehr; Patt an Kreuzungen nach kurzer Zeit aufloesen
      lim = Math.min(lim, Math.max(0, v * Math.max(0, co)) + Math.max(0, al - c.half - half - 2) * 0.5);
    };
    for (const o of this.cars) if (o !== c && Math.abs(o.x - c.x) < 40 && Math.abs(o.z - c.z) < 40) see(o.x, o.y, o.z, o.half, o.speed, o.yaw);
    see(bike.pos.x, bike.pos.y, bike.pos.z, 1.1, bike.speed, bike.yaw);
    return lim;
  }

  _spawn(bike) {
    if (this.world.city) return this._spawnCity(bike);
    const net = this.world.network;
    const truck = this.cars.filter((c) => c.truck).length < this.maxTrucks && Math.random() < 0.3;
    if (!truck && this.cars.filter((c) => !c.truck).length >= this.maxCars) return;
    for (let attempt = 0; attempt < 6; attempt++) {
      const ang = Math.random() * Math.PI * 2;
      // bevorzugt vor dem Spieler
      const fwd = bike.forward;
      const dist = 250 + Math.random() * 1100;
      let x = bike.pos.x + Math.cos(ang) * dist * 0.5 + fwd.x * dist * 0.6;
      let z = bike.pos.z + Math.sin(ang) * dist * 0.5 + fwd.z * dist * 0.6;
      const nr = net.nearest(x, z, 150, (r) => r.oneway && r.kind !== 'link' && r.kind !== 'street');
      if (!nr) continue;
      const road = nr.road;
      const s = road.s[nr.i];
      const dx = road.x[nr.i] - bike.pos.x, dz = road.z[nr.i] - bike.pos.z;
      if (dx * dx + dz * dz < 200 * 200) continue;
      const lane = truck ? 0 : Math.floor(Math.random() * road.lanes);
      if (this.cars.some((c) => c.road === road && c.lane === lane && Math.abs(c.s - s) < 60)) continue;
      const desired = truck ? 22.2 + Math.random() * 2 : 24.5 + Math.min(lane, 2) * 4.2 + Math.random() * 4.8; // LKW 80-87, PKW rechts 88-105, links bis 136 km/h
      const col = new THREE.Color(truck ? [0xffffff, 0xdfe6ee, 0xe9dcc0, 0x9ab0c8][Math.floor(Math.random() * 4)] : CAR_COLORS[Math.floor(Math.random() * CAR_COLORS.length)]);
      this.cars.push({ col, road, s, i: nr.i, lane, speed: desired, desired, truck, kind: Math.floor(Math.random() * 3), half: truck ? 7.4 : 2.3, hw: truck ? 1.3 : 0.95, x: 0, y: 0, z: 0, yaw: 0 });
      return;
    }
  }

  // Folgestrasse auf der Autobahn; je Auto und Strasse nur einmal gesucht
  _ahead(car) {
    const r = car.road;
    if (car.from === r) return car.to;
    car.from = r;
    const end = r.nodes[r.nodes.length - 1];
    const occ = this.world.network.nodeOcc.get(end) || [];
    const opts = occ.filter((o) => o.road !== r && o.road.oneway && o.road.kind !== 'street' && o.road.y && o.k < o.road.nodes.length - 1);
    if (!opts.length) return (car.to = null);
    return (car.to = opts.find((o) => o.road.kind === r.kind && o.road.ref === r.ref) || opts.find((o) => o.road.kind !== 'link') || opts[0]);
  }

  _next(car) {
    const r = car.road, pick = this._ahead(car);
    if (!pick) return false;
    car.s = pick.road.s[pick.road.origDense[pick.k]] + (car.s - r.length);
    car.road = pick.road;
    car.i = pick.road.origDense[pick.k];
    car.lane = clamp(pick.road.lanes - r.lanes + car.lane, 0, pick.road.lanes - 1); // Spuren von links gezaehlt: rechts kommen und gehen sie
    car.keep = true;
    return true;
  }

  // Rechte Spur endet: rechtzeitig nach links, sobald dort Platz ist
  _merge(c) {
    const left = c.road.length - c.s, n = left < 420 && this._ahead(c);
    if (!n || c.road.lanes - 1 - c.lane < n.road.lanes || c.road.kind === 'link') return;
    if (left > 110 && this.cars.some((o) => o !== c && o.road === c.road && o.lane === c.lane + 1 && Math.abs(o.s - c.s) < o.half + c.half + 9)) return;
    c.lane++; c.keep = true;
  }

  update(dt, bike) {
    if (!this.enabled) return null;
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) { this.spawnTimer = 0.4; if (this.cars.length < (this.maxCars + this.maxTrucks) * (this.world.near ?? 1)) this._spawn(bike); }
    this.hitCooldown = Math.max(0, this.hitCooldown - dt);
    const net = this.world.network;
    let hit = null;
    this.passes.length = 0;
    const bf = bike.forward;
    for (let k = this.cars.length - 1; k >= 0; k--) {
      const c = this.cars[k];
      // Folgeverhalten
      const city = !!this.world.city;
      let limit = city ? this._cityLimit(c, bike, dt) : c.desired;
      if (!city) for (const o of this.cars) {
        if (o === c) continue;
        const nx = o.road !== c.road && c.to && o.road === c.to.road; // auch ueber die Naht zum naechsten Abschnitt hinweg
        if (nx ? o.road.lanes - o.lane !== c.road.lanes - c.lane : o.road !== c.road || o.lane !== c.lane) continue;
        const gap = o.s - c.s - o.half - c.half + (nx ? c.road.length : 0);
        if (gap > 0 && gap < 45) limit = Math.min(limit, o.speed * clamp(gap / 30, 0.3, 1));
      }
      // Spieler vor dem Auto?
      if (!city && bike.surf && bike.surf.road === c.road) {
        const ps = c.road.s[bike.surf.i];
        const laneOff = c.road.laneOffset(c.lane, bike.surf.i, bike.surf.t);
        const gap = ps - c.s - c.half - 1.2;
        if (Math.abs(bike.surf.lat - laneOff) < 2.2 && gap > 0 && gap < 50) limit = Math.min(limit, bike.speed * clamp(gap / 30, 0.2, 1));
      }
      c.speed += clamp(limit - c.speed, -6 * dt, 2.5 * dt);
      c.s += c.speed * dt;
      if (!city) this._merge(c);
      let ok = true;
      while (c.s > c.road.length) { if (!(city ? this._advanceCity(c) : this._next(c))) { ok = false; break; } }
      const r = c.road, d = c.dir < 0 ? -1 : 1, along0 = d > 0 ? c.s : r.length - c.s;
      while (c.i < r.n - 2 && r.s[c.i + 1] < along0) c.i++;
      while (c.i > 0 && r.s[c.i] > along0) c.i--;
      const t = clamp((along0 - r.s[c.i]) / (r.s[c.i + 1] - r.s[c.i] || 1), 0, 1);
      const p = net.pointAt(r, c.i, t, d * r.laneOffset(c.lane, c.i, t));
      const ox = c.x, oz = c.z, oy = c.yaw;
      c.x = p.x; c.y = p.y; c.z = p.z; c.yaw = Math.atan2(-p.tx * d, -p.tz * d); c.grade = damp(c.grade ?? d * net.gradeAt(r, c.i, t), d * net.gradeAt(r, c.i, t), 12, dt);
      if (city) {
        const k = Math.exp(-dt * (0.6 + c.speed * 0.28)); c.bx *= k; c.bz *= k; c.byaw *= k;
        c.x += c.bx; c.z += c.bz; c.yaw += c.byaw;
      }
      else { // Spurwechsel und Nahtstellen: seitlicher Versatz wird mit hoechstens 1,3 m/s abgebaut
        const rx = Math.cos(c.yaw), rz = -Math.sin(c.yaw);
        if (c.keep && c.seen) { c.off = (ox - c.x) * rx + (oz - c.z) * rz; if (Math.abs(c.off) > 9) c.off = 0; }
        c.keep = false; c.seen = true;
        const o = c.off || 0, v = clamp(o * 0.9, -1.3, 1.3), w = (c.vl = damp(c.vl || 0, v, 3, dt));
        c.off = Math.abs(o) < 0.01 && Math.abs(w) < 0.01 ? 0 : o - w * dt;
        c.x += rx * c.off; c.z += rz * c.off; c.yaw += Math.atan2(w, Math.max(8, c.speed));
      }
      const dx = c.x - bike.pos.x, dz = c.z - bike.pos.z;
      if (!ok || dx * dx + dz * dz > (city ? 620 : 2400) ** 2) { this.cars.splice(k, 1); continue; }
      if (dx * dx + dz * dz < 400) {
        const al = dx * bf.x + dz * bf.z, rel = Math.abs(bike.speed - c.speed * Math.cos(c.yaw - bike.yaw));
        if (c.al > 0 !== al > 0 && c.al !== undefined && rel > 6 && Math.abs(c.y - bike.pos.y) < 3) this.passes.push({ rel, truck: c.truck });
        c.al = al;
      } else c.al = undefined;
      // Kollision
      if (this.hitCooldown <= 0 && Math.abs(c.y - bike.pos.y) < 2.5) {
        const fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw);
        const ex = bike.pos.x - c.x, ez = bike.pos.z - c.z;
        const along = ex * fx + ez * fz, lat = ex * -fz + ez * fx;
        if (Math.abs(along) < c.half + 1.0 && Math.abs(lat) < c.hw + 0.4) {
          const rel = Math.abs(bike.speed * (bf.x * fx + bf.z * fz) - c.speed) + Math.abs(bike.speed * (bf.x * -fz + bf.z * fx));
          hit = { car: c, rel };
          this.hitCooldown = 2;
          c.speed *= 0.6;
        }
      }
    }
    // Instanzen schreiben
    for (const m of this.meshes) m.count = 0;
    for (const c of this.cars) {
      this._q.setFromEuler(this._e.set(Math.atan(c.grade || 0), c.yaw, 0));
      this._m.compose(this._p.set(c.x, c.y, c.z), this._q, this._s.set(1, 1, 1));
      const [m, l] = this.sets[c.truck ? 3 : c.kind];
      m.setColorAt(m.count, c.col); m.setMatrixAt(m.count++, this._m); l.setMatrixAt(l.count++, this._m);
      this._m.compose(this._p, this._q, this._s.set(c.truck ? 3.6 : 2.7, 1, c.truck ? 16.8 : 5.6)); this.contact.setMatrixAt(this.contact.count++, this._m);
    }
    for (const m of this.meshes) { m.visible = m.count > 0; if (!m.visible) continue; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    return hit;
  }
}
