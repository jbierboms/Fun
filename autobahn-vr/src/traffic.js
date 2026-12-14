// Einfacher KI-Verkehr auf den Richtungsfahrbahnen.
import * as THREE from 'three';
import { clamp } from './util.js';

const CAR_COLORS = [0xe8e8ea, 0x1c1d22, 0x8a8f99, 0x2b4a8a, 0xa31f24, 0x3c6e47, 0xc9c2b0, 0x4e5a66, 0xe0a020, 0x6aa8d8];

function box(w, h, l, x, y, z, col) {
  const g = new THREE.BoxGeometry(w, h, l).translate(x, y, z).toNonIndexed();
  const c = new THREE.Color(col);
  const arr = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < arr.length; i += 3) { arr[i] = c.r; arr[i + 1] = c.g; arr[i + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  g.deleteAttribute('uv');
  return g;
}
function merge(list) {
  let n = 0;
  for (const g of list) n += g.attributes.position.count;
  const out = new THREE.BufferGeometry();
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), Cc = new Float32Array(n * 3);
  let o = 0;
  for (const g of list) {
    P.set(g.attributes.position.array, o); N.set(g.attributes.normal.array, o); Cc.set(g.attributes.color.array, o);
    o += g.attributes.position.array.length;
  }
  out.setAttribute('position', new THREE.BufferAttribute(P, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  out.setAttribute('color', new THREE.BufferAttribute(Cc, 3));
  return out;
}

function carGeo() {
  return merge([
    box(2.1, 0.02, 4.9, 0, 0.04, 0, 0x000000),
    box(1.82, 0.62, 4.4, 0, 0.6, 0, 0xffffff),
    box(1.6, 0.5, 2.2, 0, 1.15, 0.25, 0x9aa0a8),
    box(1.62, 0.42, 2.0, 0, 1.13, 0.25, 0x30343c),
    box(0.25, 0.6, 0.6, -0.82, 0.32, -1.35, 0x111111), box(0.25, 0.6, 0.6, 0.82, 0.32, -1.35, 0x111111),
    box(0.25, 0.6, 0.6, -0.82, 0.32, 1.35, 0x111111), box(0.25, 0.6, 0.6, 0.82, 0.32, 1.35, 0x111111),
  ]);
}
function carLights() {
  return merge([
    box(0.45, 0.14, 0.05, -0.62, 0.75, 2.21, 0xff1a10), box(0.45, 0.14, 0.05, 0.62, 0.75, 2.21, 0xff1a10),
    box(0.4, 0.12, 0.05, -0.6, 0.7, -2.21, 0xfff2c0), box(0.4, 0.12, 0.05, 0.6, 0.7, -2.21, 0xfff2c0),
  ]);
}
function truckGeo() {
  return merge([
    box(2.8, 0.02, 15.4, 0, 0.04, 0, 0x000000),
    box(2.5, 2.9, 2.3, 0, 1.95, -6.4, 0xd0d4da),
    box(2.3, 0.8, 1.2, 0, 2.6, -7.3, 0x2a3038),
    box(2.55, 3.4, 12.2, 0, 2.5, 1.1, 0xffffff),
    box(2.4, 0.4, 14.6, 0, 0.75, 0, 0x2a2a2a),
    ...[-6.6, -2.5, 4.5, 5.8].flatMap((z) => [box(0.3, 1, 1, -1.15, 0.5, z, 0x111111), box(0.3, 1, 1, 1.15, 0.5, z, 0x111111)]),
  ]);
}
function truckLights() {
  return merge([
    box(0.3, 0.2, 0.05, -1.0, 1.1, 7.25, 0xff1a10), box(0.3, 0.2, 0.05, 1.0, 1.1, 7.25, 0xff1a10),
    box(0.4, 0.2, 0.05, -0.9, 1.0, -7.56, 0xfff2c0), box(0.4, 0.2, 0.05, 0.9, 1.0, -7.56, 0xfff2c0),
  ]);
}

export class Traffic {
  constructor(world, { enabled = true } = {}) {
    this.world = world;
    this.enabled = enabled;
    this.cars = [];
    this.maxCars = 30;
    this.maxTrucks = 10;
    const body = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const light = new THREE.MeshBasicMaterial({ vertexColors: true });
    this.carMesh = new THREE.InstancedMesh(carGeo(), body, this.maxCars);
    this.carLight = new THREE.InstancedMesh(carLights(), light, this.maxCars);
    this.truckMesh = new THREE.InstancedMesh(truckGeo(), body, this.maxTrucks);
    this.truckLight = new THREE.InstancedMesh(truckLights(), light, this.maxTrucks);
    for (const m of [this.carMesh, this.carLight, this.truckMesh, this.truckLight]) {
      m.frustumCulled = false;
      m.count = 0;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      world.scene.add(m);
    }
    const c = new THREE.Color();
    for (let i = 0; i < this.maxCars; i++) this.carMesh.setColorAt(i, c.set(CAR_COLORS[i % CAR_COLORS.length]));
    for (let i = 0; i < this.maxTrucks; i++) this.truckMesh.setColorAt(i, c.set([0xffffff, 0xdfe6ee, 0xe9dcc0, 0x9ab0c8][i % 4]));
    this.spawnTimer = 0;
    this.hitCooldown = 0;
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(1, 1, 1);
  }

  clear() { this.cars.length = 0; }

  _spawn(bike) {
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
      const nr = net.nearest(x, z, 150, (r) => r.oneway && r.kind !== 'link');
      if (!nr) continue;
      const road = nr.road;
      const s = road.s[nr.i];
      const dx = road.x[nr.i] - bike.pos.x, dz = road.z[nr.i] - bike.pos.z;
      if (dx * dx + dz * dz < 200 * 200) continue;
      const lane = truck ? 0 : Math.floor(Math.random() * road.lanes);
      if (this.cars.some((c) => c.road === road && c.lane === lane && Math.abs(c.s - s) < 60)) continue;
      const desired = truck ? 22 + Math.random() * 3 : 27 + lane * 4 + Math.random() * 10;
      const col = new THREE.Color(truck ? [0xffffff, 0xdfe6ee, 0xe9dcc0, 0x9ab0c8][Math.floor(Math.random() * 4)] : CAR_COLORS[Math.floor(Math.random() * CAR_COLORS.length)]);
      this.cars.push({ col, road, s, i: nr.i, lane, speed: desired, desired, truck, half: truck ? 7.4 : 2.3, hw: truck ? 1.3 : 0.95, x: 0, y: 0, z: 0, yaw: 0 });
      return;
    }
  }

  _next(car) {
    const r = car.road;
    const end = r.nodes[r.nodes.length - 1];
    const occ = this.world.network.nodeOcc.get(end) || [];
    const opts = occ.filter((o) => o.road !== r && o.road.oneway && o.road.y && o.k < o.road.nodes.length - 1);
    if (!opts.length) return false;
    let pick = opts.find((o) => o.road.kind === r.kind && o.road.ref === r.ref) || opts.find((o) => o.road.kind !== 'link') || opts[0];
    car.s = pick.road.s[pick.road.origDense[pick.k]] + (car.s - r.length);
    car.road = pick.road;
    car.i = pick.road.origDense[pick.k];
    car.lane = Math.min(car.lane, pick.road.lanes - 1);
    return true;
  }

  update(dt, bike) {
    if (!this.enabled) { this.carMesh.count = this.truckMesh.count = this.carLight.count = this.truckLight.count = 0; return null; }
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) { this.spawnTimer = 0.4; if (this.cars.length < this.maxCars + this.maxTrucks) this._spawn(bike); }
    this.hitCooldown = Math.max(0, this.hitCooldown - dt);
    const net = this.world.network;
    let hit = null;
    const bf = bike.forward;
    for (let k = this.cars.length - 1; k >= 0; k--) {
      const c = this.cars[k];
      // Folgeverhalten
      let limit = c.desired;
      for (const o of this.cars) {
        if (o === c || o.road !== c.road || o.lane !== c.lane) continue;
        const gap = o.s - c.s - o.half - c.half;
        if (gap > 0 && gap < 45) limit = Math.min(limit, o.speed * clamp(gap / 30, 0.3, 1));
      }
      // Spieler vor dem Auto?
      if (bike.surf && bike.surf.road === c.road) {
        const ps = c.road.s[bike.surf.i];
        const laneOff = c.road.laneOffset(c.lane);
        const gap = ps - c.s - c.half - 1.2;
        if (Math.abs(bike.surf.lat - laneOff) < 2.2 && gap > 0 && gap < 50) limit = Math.min(limit, bike.speed * clamp(gap / 30, 0.2, 1));
      }
      c.speed += clamp(limit - c.speed, -6 * dt, 2.5 * dt);
      c.s += c.speed * dt;
      let ok = true;
      while (c.s > c.road.length) { if (!this._next(c)) { ok = false; break; } }
      const r = c.road;
      while (c.i < r.n - 2 && r.s[c.i + 1] < c.s) c.i++;
      while (c.i > 0 && r.s[c.i] > c.s) c.i--;
      const t = clamp((c.s - r.s[c.i]) / (r.s[c.i + 1] - r.s[c.i] || 1), 0, 1);
      const p = net.pointAt(r, c.i, t, r.laneOffset(c.lane));
      c.x = p.x; c.y = p.y; c.z = p.z; c.yaw = Math.atan2(-p.tx, -p.tz);
      const dx = c.x - bike.pos.x, dz = c.z - bike.pos.z;
      if (!ok || dx * dx + dz * dz > 2400 * 2400) { this.cars.splice(k, 1); continue; }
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
    let ci = 0, ti = 0;
    for (const c of this.cars) {
      this._q.setFromEuler(this._e.set(0, c.yaw, 0));
      this._m.compose(this._p.set(c.x, c.y, c.z), this._q, this._s);
      if (c.truck) { this.truckMesh.setMatrixAt(ti, this._m); this.truckMesh.setColorAt(ti, c.col); this.truckLight.setMatrixAt(ti, this._m); ti++; }
      else { this.carMesh.setMatrixAt(ci, this._m); this.carMesh.setColorAt(ci, c.col); this.carLight.setMatrixAt(ci, this._m); ci++; }
    }
    this.carMesh.count = this.carLight.count = ci;
    this.truckMesh.count = this.truckLight.count = ti;
    for (const m of [this.carMesh, this.carLight, this.truckMesh, this.truckLight]) m.instanceMatrix.needsUpdate = true;
    this.carMesh.instanceColor.needsUpdate = true; this.truckMesh.instanceColor.needsUpdate = true;
    return hit;
  }
}
