// Gelaende in Kacheln: Low-Poly, Felder-Flickenteppich, Waelder, Windraeder.
import * as THREE from 'three';
import { fbm, hash2, rng } from './util.js';

export const CHUNK = 512;
const RES = 32;
const STEP = CHUNK / RES;
const RADIUS = 5;
const TREE_RADIUS = 3;

const C = (hex) => new THREE.Color(hex);
const FIELDS = [C(0x6f9a3e), C(0x5e8a35), C(0x87a845), C(0x7d9b3a), C(0xa59a5a), C(0x8a6a45), C(0xc8b64c), C(0x94a24e)];
const FOREST = C(0x3e5c2a), EMBANK = C(0x7fa44c), ROCK = C(0x7c766a), SNOW = C(0xedf1f4), MEADOW = C(0x76a043);

function makeTreeGeometry() {
  const parts = [];
  const add = (g, col) => {
    g = g.toNonIndexed();
    const c = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < c.length; i += 3) { c[i] = col.r; c[i + 1] = col.g; c[i + 2] = col.b; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    g.deleteAttribute('uv');
    parts.push(g);
  };
  add(new THREE.CylinderGeometry(0.25, 0.35, 3, 5).translate(0, 1.5, 0), C(0x5a4030));
  add(new THREE.ConeGeometry(3.2, 6, 6).translate(0, 5.5, 0), C(0xffffff));
  add(new THREE.ConeGeometry(2.4, 5, 6).translate(0, 8.5, 0), C(0xeeeeee));
  return mergeGeoms(parts);
}

function colorize(g, col) {
  g = g.index ? g.toNonIndexed() : g;
  const c = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < c.length; i += 3) { c[i] = col.r; c[i + 1] = col.g; c[i + 2] = col.b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  if (g.attributes.uv) g.deleteAttribute('uv');
  return g;
}

function makeLeafGeometry() {
  return mergeGeoms([
    colorize(new THREE.CylinderGeometry(0.3, 0.45, 4, 5).translate(0, 2, 0), C(0x5a4030)),
    colorize(new THREE.IcosahedronGeometry(3.6, 0).translate(0, 6.5, 0), C(0xffffff)),
    colorize(new THREE.IcosahedronGeometry(2.6, 0).translate(1.6, 7.8, 0.8), C(0xe8e8e8)),
    colorize(new THREE.IcosahedronGeometry(2.4, 0).translate(-1.4, 7.4, -1.0), C(0xf2f2f2)),
  ]);
}

const WALLS = [0xf2ede2, 0xe9e2cf, 0xf5f0e8, 0xe8d9b8, 0xdcd6cc, 0xf0e4c8, 0xd9c9a8].map((h) => C(h));
const ROOFS = [0xa13d2d, 0x8f3326, 0xb4523a, 0x5a4a44, 0x3c3f46, 0x7a2f25].map((h) => C(h));

function makeHouseGeometry() {
  // Einheitshaus: Wuerfel 1x1x1 (Boden bei y=0) + Satteldach bis y=1.55
  const walls = colorize(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), C(0xffffff));
  const r = new THREE.BufferGeometry();
  const v = [
    -0.56, 1, -0.53, 0.56, 1, -0.53, 0, 1.55, -0.53,
    0.56, 1, 0.53, -0.56, 1, 0.53, 0, 1.55, 0.53,
    -0.56, 1, 0.53, -0.56, 1, -0.53, 0, 1.55, -0.53, -0.56, 1, 0.53, 0, 1.55, -0.53, 0, 1.55, 0.53,
    0.56, 1, -0.53, 0.56, 1, 0.53, 0, 1.55, 0.53, 0.56, 1, -0.53, 0, 1.55, 0.53, 0, 1.55, -0.53,
  ];
  r.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  r.computeVertexNormals();
  const roof = colorize(r, C(0xffffff));
  roof.computeVertexNormals();
  const tower = new THREE.BoxGeometry(5, 26, 5).translate(0, 13, 0);
  const spire = new THREE.ConeGeometry(3.8, 12, 4).rotateY(Math.PI / 4).translate(0, 32, 0);
  return { walls, roof, tower, spire };
}

function mergeGeoms(list) {
  let n = 0;
  for (const g of list) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  let o = 0;
  for (const g of list) {
    g.computeVertexNormals();
    pos.set(g.attributes.position.array, o * 3);
    col.set(g.attributes.color.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}

export class Terrain {
  constructor(world) {
    this.world = world;
    this.chunks = new Map();
    this.group = new THREE.Group();
    world.scene.add(this.group);
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    // feine Farbvariation im Gelaende (gegen flaechige Optik)
    this.mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vWP;
float tn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  float a = fract(sin(dot(i, vec2(127.1,311.7)))*43758.5), b = fract(sin(dot(i+vec2(1,0), vec2(127.1,311.7)))*43758.5);
  float c = fract(sin(dot(i+vec2(0,1), vec2(127.1,311.7)))*43758.5), d = fract(sin(dot(i+vec2(1,1), vec2(127.1,311.7)))*43758.5);
  return mix(mix(a,b,f.x), mix(c,d,f.x), f.y); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
{ float n = tn(vWP.xz / 35.0) * 0.6 + tn(vWP.xz / 9.0) * 0.4;
  diffuseColor.rgb *= 0.86 + 0.26 * n; }`);
    };
    this.treeMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.treeGeo = makeTreeGeometry();
    this.leafGeo = makeLeafGeometry();
    this.houseGeo = makeHouseGeometry();
    this.houseMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
    this.roofMat = new THREE.MeshLambertMaterial({ color: 0x9a3b2c, flatShading: true, side: THREE.DoubleSide });
    this.spireMat = new THREE.MeshLambertMaterial({ color: 0x3d6b5c, flatShading: true });
    this.whiteMat = new THREE.MeshLambertMaterial({ color: 0xe8ecef, flatShading: true });
    this.rotors = [];
    this.requested = new Set();
    this.turbineGeo = {
      tower: new THREE.CylinderGeometry(1.4, 2.6, 100, 8).translate(0, 50, 0),
      nacelle: new THREE.BoxGeometry(3, 3, 9),
      blade: new THREE.BoxGeometry(1.6, 44, 0.5).translate(0, 22, 0),
    };
  }

  key(cx, cz) { return cx + ',' + cz; }

  ground(x, z) {
    const raw = this.world.rawHeight(x, z);
    return this.world.network.carve(x, z, raw);
  }

  _elevReady(cx, cz) {
    const { proj, elev } = this.world;
    const a = proj.toLatLon(cx * CHUNK, cz * CHUNK), b = proj.toLatLon((cx + 1) * CHUNK, (cz + 1) * CHUNK);
    const s = Math.min(a.lat, b.lat) - 0.002, n = Math.max(a.lat, b.lat) + 0.002;
    const w = Math.min(a.lon, b.lon) - 0.002, e = Math.max(a.lon, b.lon) + 0.002;
    if (elev.has(s, w, n, e)) return true;
    const k = this.key(cx, cz);
    if (!this.requested.has(k)) { this.requested.add(k); elev.ensure(s, w, n, e); }
    return false;
  }

  _colorAt(x, z, h, ny, w) {
    const alt = h + this.world.base;
    const rockLine = 1900 + fbm(x / 300, z / 300, 3) * 400;
    if (alt > rockLine + 500) return SNOW;
    if (ny < 0.72 || alt > rockLine) return ROCK;
    if (w > 0.35) return EMBANK;
    const forest = fbm(x / 900 + 31.7, z / 900 - 12.1, 4);
    if (forest > 0.56 || alt > 1500) return FOREST;
    // Felder in gedrehtem Raster
    const rx = Math.floor(x / 2000), rz = Math.floor(z / 2000);
    const ang = hash2(rx, rz) * Math.PI;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const u = x * ca - z * sa, v = x * sa + z * ca;
    const fx = Math.floor(u / 160), fz = Math.floor(v / 95);
    const hsh = hash2(fx * 7 + rx, fz * 13 + rz);
    if (hsh < 0.25) return MEADOW;
    return FIELDS[Math.floor(hsh * 997) % FIELDS.length];
  }

  _build(cx, cz) {
    const x0 = cx * CHUNK, z0 = cz * CHUNK;
    const N = RES + 1;
    const H = new Float32Array(N * N), W = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const g = this.ground(x0 + i * STEP, z0 + j * STEP);
      H[j * N + i] = g.h; W[j * N + i] = g.w;
    }
    const pos = new Float32Array(RES * RES * 6 * 3);
    const col = new Float32Array(RES * RES * 6 * 3);
    let o = 0;
    const tmp = new THREE.Color();
    const tri = (ia, ja, ib, jb, ic, jc) => {
      const a = ja * N + ia, b = jb * N + ib, c = jc * N + ic;
      const ax = x0 + ia * STEP, az = z0 + ja * STEP, bx = x0 + ib * STEP, bz = z0 + jb * STEP, qx = x0 + ic * STEP, qz = z0 + jc * STEP;
      // Normale fuer Steigung
      const ux = bx - ax, uy = H[b] - H[a], uz = bz - az, vx = qx - ax, vy = H[c] - H[a], vz = qz - az;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const nl = Math.hypot(nx, ny, nz) || 1;
      const mx = (ax + bx + qx) / 3, mz = (az + bz + qz) / 3, mh = (H[a] + H[b] + H[c]) / 3;
      const base = this._colorAt(mx, mz, mh, Math.abs(ny / nl), (W[a] + W[b] + W[c]) / 3);
      const jit = 0.93 + hash2(Math.floor(mx), Math.floor(mz)) * 0.12;
      tmp.copy(base).multiplyScalar(jit);
      for (const [x, h, z] of [[ax, H[a], az], [bx, H[b], bz], [qx, H[c], qz]]) {
        pos[o] = x; pos[o + 1] = h; pos[o + 2] = z;
        col[o] = tmp.r; col[o + 1] = tmp.g; col[o + 2] = tmp.b;
        o += 3;
      }
    };
    for (let j = 0; j < RES; j++) for (let i = 0; i < RES; i++) {
      if ((i + j) & 1) {
        tri(i, j, i, j + 1, i + 1, j); tri(i + 1, j, i, j + 1, i + 1, j + 1);
      } else {
        tri(i, j, i, j + 1, i + 1, j + 1); tri(i, j, i + 1, j + 1, i + 1, j);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, this.mat);
    mesh.matrixAutoUpdate = false;
    const grp = new THREE.Group();
    grp.add(mesh);

    // Baeume (Nadel + Laub) und Doerfer
    const rand = rng(Math.floor(hash2(cx, cz) * 1e9));
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), p = new THREE.Vector3();
    const firs = [], leafs = [];
    const TS = 22;
    const addTree = (x, z, list, s, col) => {
      const gr = this.ground(x, z);
      if (gr.w > 0.02) return;
      if (gr.h + this.world.base > (list === firs ? 2050 : 1500)) return;
      q.setFromEuler(e.set(0, rand() * 6.28, 0));
      m4.compose(p.set(x, gr.h - 0.3, z), q, sc.set(s, s * (0.8 + rand() * 0.5), s));
      list.push([m4.clone(), col]);
    };
    for (let tz = 0; tz < CHUNK; tz += TS) for (let tx = 0; tx < CHUNK; tx += TS) {
      const x = x0 + tx + rand() * TS, z = z0 + tz + rand() * TS;
      const forest = fbm(x / 900 + 31.7, z / 900 - 12.1, 4);
      const pr = forest > 0.56 ? 0.85 : forest > 0.5 ? 0.25 : 0.03;
      if (rand() > pr) continue;
      const mix = fbm(x / 400 - 7.3, z / 400 + 3.1, 2);
      const leafy = forest < 0.56 ? rand() < 0.85 : rand() < mix - 0.15;
      if (leafy) addTree(x, z, leafs, 0.7 + rand() * 0.7, new THREE.Color().setHSL(0.2 + rand() * 0.1, 0.5, 0.26 + rand() * 0.14));
      else addTree(x, z, firs, 0.7 + rand() * 0.9, new THREE.Color().setHSL(0.27 + rand() * 0.07, 0.42, 0.17 + rand() * 0.1));
    }

    const houses = [];
    let church = null;
    if (hash2(cx * 7 + 3, cz * 11 + 5) < 0.16) {
      const vx = x0 + 120 + rand() * 270, vz = z0 + 120 + rand() * 270;
      let nearRoad = false;
      this.world.network.forEachSeg(vx, vz, 130, () => { nearRoad = true; });
      const forest = fbm(vx / 900 + 31.7, vz / 900 - 12.1, 4);
      const g0 = this.ground(vx, vz);
      if (!nearRoad && forest < 0.56 && g0.h + this.world.base < 1700) {
        const ang = rand() * Math.PI;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const n = 8 + Math.floor(rand() * 16);
        for (let k = 0; k < n * 2 && houses.length < n; k++) {
          // entlang zweier "Strassen" angeordnet
          const along = (rand() - 0.5) * 220, side = (rand() < 0.5 ? -1 : 1) * (10 + rand() * 8);
          const cross = rand() < 0.4;
          const lx = cross ? side : along, lz = cross ? along * 0.6 : side;
          const x = vx + lx * ca - lz * sa, z = vz + lx * sa + lz * ca;
          if (houses.some((h) => (h.x - x) ** 2 + (h.z - z) ** 2 < 15 * 15)) continue;
          const gr = this.ground(x, z);
          if (gr.w > 0.01) continue;
          houses.push({ x, z, y: gr.h - 0.5, w: 7 + rand() * 5, d: 9 + rand() * 5, h: 5 + rand() * 3, yaw: ang + (cross ? Math.PI / 2 : 0) + (rand() - 0.5) * 0.15 });
          if (rand() < 0.6) addTree(x + (rand() - 0.5) * 16, z + (rand() - 0.5) * 16, leafs, 0.6 + rand() * 0.4, new THREE.Color().setHSL(0.22 + rand() * 0.08, 0.5, 0.3));
        }
        if (houses.length > 12) church = { x: vx, z: vz, y: g0.h - 0.5, yaw: ang };
      }
    }

    const inst = (geo, mat, list, colorFn) => {
      if (!list.length) return null;
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((it, k) => { im.setMatrixAt(k, it[0]); im.setColorAt(k, colorFn ? colorFn(k) : it[1]); });
      im.computeBoundingSphere();
      grp.add(im);
      return im;
    };
    const trees = [inst(this.treeGeo, this.treeMat, firs), inst(this.leafGeo, this.treeMat, leafs)].filter(Boolean);
    if (houses.length) {
      const hm = houses.map((h) => {
        q.setFromEuler(e.set(0, h.yaw, 0));
        return [new THREE.Matrix4().compose(p.set(h.x, h.y, h.z), q, sc.set(h.w, h.h, h.d))];
      });
      inst(this.houseGeo.walls, this.houseMat, hm, () => WALLS[Math.floor(rand() * WALLS.length)]);
      inst(this.houseGeo.roof, this.houseMat, hm, () => ROOFS[Math.floor(rand() * ROOFS.length)]);
    }
    if (church) {
      const t = new THREE.Group();
      t.position.set(church.x, church.y, church.z);
      t.rotation.y = church.yaw;
      const tower = new THREE.Mesh(this.houseGeo.tower, this.whiteMat);
      const spire = new THREE.Mesh(this.houseGeo.spire, this.spireMat);
      const nave = new THREE.Mesh(this.houseGeo.walls, this.whiteMat);
      nave.scale.set(10, 9, 22); nave.position.z = 13;
      const naveRoof = new THREE.Mesh(this.houseGeo.roof, this.roofMat);
      naveRoof.scale.copy(nave.scale); naveRoof.position.copy(nave.position);
      t.add(tower, spire, nave, naveRoof);
      grp.add(t);
    }

    // Windrad
    const rotors = [];
    if (hash2(cx * 3 + 1, cz * 5 + 2) < 0.12) {
      const x = x0 + 100 + rand() * 300, z = z0 + 100 + rand() * 300;
      const gr = this.ground(x, z);
      let nearRoad = false;
      this.world.network.forEachSeg(x, z, 150, () => { nearRoad = true; });
      const forest = fbm(x / 900 + 31.7, z / 900 - 12.1, 4);
      if (!nearRoad && forest < 0.5 && gr.h + this.world.base < 1300) {
        const t = new THREE.Group();
        t.position.set(x, gr.h - 1, z);
        t.rotation.y = 0.6;
        t.add(new THREE.Mesh(this.turbineGeo.tower, this.whiteMat));
        const nac = new THREE.Mesh(this.turbineGeo.nacelle, this.whiteMat);
        nac.position.set(0, 100, 0);
        t.add(nac);
        const rotor = new THREE.Group();
        rotor.position.set(0, 100, -5);
        for (let k = 0; k < 3; k++) {
          const b = new THREE.Mesh(this.turbineGeo.blade, this.whiteMat);
          b.rotation.z = (k * Math.PI * 2) / 3;
          rotor.add(b);
        }
        rotor.rotation.z = rand() * 6;
        rotor.userData.speed = 0.9 + rand() * 0.5;
        t.add(rotor);
        rotors.push(rotor);
        grp.add(t);
      }
    }
    return { grp, trees, rotors, mesh };
  }

  _remove(k) {
    const c = this.chunks.get(k);
    if (!c) return;
    this.group.remove(c.grp);
    c.mesh.geometry.dispose();
    for (const t of c.trees || []) t.dispose();
    this.chunks.delete(k);
    this.rotors = this.rotors.filter((r) => !c.rotors.includes(r));
  }

  invalidate(bb) {
    if (!bb) return;
    for (const [k, c] of this.chunks) {
      const cx = c.cx * CHUNK, cz = c.cz * CHUNK;
      if (cx > bb.maxX || cx + CHUNK < bb.minX || cz > bb.maxZ || cz + CHUNK < bb.minZ) continue;
      c.dirty = true;
    }
  }

  // budget = Anzahl Kacheln, die in diesem Aufruf gebaut werden duerfen
  update(px, pz, budget = 2) {
    const ccx = Math.floor(px / CHUNK), ccz = Math.floor(pz / CHUNK);
    const want = [];
    for (let dz = -RADIUS; dz <= RADIUS; dz++) for (let dx = -RADIUS; dx <= RADIUS; dx++) {
      const d = Math.hypot(dx, dz);
      if (d > RADIUS + 0.5) continue;
      const cx = ccx + dx, cz = ccz + dz;
      const k = this.key(cx, cz);
      const c = this.chunks.get(k);
      if (!c || c.dirty) want.push({ cx, cz, k, d: d + (c ? 0.6 : 0) });
    }
    want.sort((a, b) => a.d - b.d);
    let built = 0;
    for (const w of want) {
      if (built >= budget) break;
      if (!this._elevReady(w.cx, w.cz)) continue;
      const res = this._build(w.cx, w.cz);
      this._remove(w.k);
      res.cx = w.cx; res.cz = w.cz;
      this.chunks.set(w.k, res);
      this.group.add(res.grp);
      this.rotors.push(...res.rotors);
      built++;
    }
    // weit entfernte entfernen, Baeume nur nah anzeigen
    for (const [k, c] of this.chunks) {
      const d = Math.hypot(c.cx - ccx, c.cz - ccz);
      if (d > RADIUS + 2) this._remove(k);
      else for (const t of c.trees) t.visible = d <= TREE_RADIUS + 0.5;
    }
    return want.length - built;
  }

  animate(dt) {
    for (const r of this.rotors) r.rotation.z += dt * r.userData.speed;
  }
}
