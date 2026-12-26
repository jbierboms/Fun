// Stadt: Gebaeude aus OSM-Grundrissen, Laternen, geparkte Autos, Parks und Wasser.
// Alles wird in kleinen Haeppchen gebaut (Generatoren), damit in VR nichts stockt.
import * as THREE from 'three';
import { hash2 } from './util.js';
import { colored, mergeColored } from './style.js';
import { parkedGeo, CAR_COLORS } from './traffic.js';

const CELL = 320; // m, ein Mesh je Zelle
const GRID = 24; // m, Kollisionsraster
const BLOCK = 110; // m, Zelle fuer Laternen und geparkte Autos
const VIEW = 1700, DETAIL = 230, FINE = 45; // Sichtweite Gebaeude bzw. Laternen/Autos
const FLOOR = 3.2;
const C = (h) => new THREE.Color(h);
const WALLS = [0xe9dcc2, 0xf0e7d6, 0xdcc9a6, 0xd8b98e, 0xc9b9a4, 0xe4d2c0, 0xcfd0c8, 0xb88a6c, 0xd9a988, 0xbfc4c4, 0xa86f55, 0xe8d8a8].map(C);
const OFFICE = [0x9aa6b0, 0xb4bac0, 0x7f8c98, 0xc7c4ba].map(C);
const TILE_ROOF = [0xa4502f, 0x8f4630, 0xb0603f, 0x5b4a45, 0x4a4d56].map(C);
const FLAT_ROOF = [0x8b8781, 0x77756f, 0x9c968c, 0x6b7258].map(C);

export function inRing(R, x, z) {
  let c = false;
  for (let i = 0, j = R.length - 1; i < R.length; j = i++) {
    const a = R[i], b = R[j];
    if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
const bboxOf = (R) => {
  let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
  for (const [x, z] of R) { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, z); d = Math.max(d, z); }
  return { minX: a, maxX: b, minZ: c, maxZ: d };
};
const area2 = (R) => { let s = 0; for (let i = 0, j = R.length - 1; i < R.length; j = i++) s += R[j][0] * R[i][1] - R[i][0] * R[j][1]; return s / 2; };

// Teilstuecke einer Relation zu geschlossenen Ringen verbinden
function assemble(parts) {
  const rings = [], open = parts.filter((p) => p.length > 1).map((p) => p.slice()), same = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.05;
  while (open.length) {
    const r = open.pop();
    for (let grow = true; grow && !same(r[0], r[r.length - 1]);) {
      grow = false;
      for (let i = 0; i < open.length; i++) {
        const p = open[i], e = r[r.length - 1];
        if (same(p[0], e)) r.push(...p.slice(1)); else if (same(p[p.length - 1], e)) r.push(...p.reverse().slice(1)); else continue;
        open.splice(i, 1); grow = true; break;
      }
    }
    if (r.length > 3) rings.push(r); // nicht schliessende Ringe (Kartenrand) werden gerade geschlossen
  }
  return rings;
}

export class City {
  constructor(world) {
    this.world = world;
    this.seen = new Set();
    this.grid = new Map(); // Kollision
    this.areas = []; // {rings, bbox, water}
    this.trees = new Map(); // 'cx,cz' (64 m) -> [[x, z]]
    this.jobs = [];
    this.meshes = []; // {m, x, z, near}
    this.group = new THREE.Group();
    world.scene.add(this.group);
    const night = world.pal.stars > 0 ? 1 : world.pal.headlight > 0 ? 0.4 : 0;
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.mat.onBeforeCompile = (sh) => {
      sh.uniforms.uNight = { value: night };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aWall; attribute float aSeed; varying vec4 vWall; flat varying float vSeed;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWall = aWall; vSeed = aSeed;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec4 vWall; flat varying float vSeed; uniform float uNight; vec3 winGlow = vec3(0.0); float winMask = 0.0;
float bh(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float slab(float x, float a, float b, float w){ return smoothstep(a - w, a + w, x) - smoothstep(b - w, b + w, x); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
if (vWall.z > 0.0) { // Wand: x = laengs, y = Hoehe, z = Laenge, w = Traufhoehe
  float office = step(0.5, fract(vSeed * 8.0)), n = max(1.0, floor(vWall.w / ${FLOOR.toFixed(1)} + 0.2)), fh = vWall.w / n;
  float b = max(1.0, floor(vWall.z / (office > 0.5 ? 1.9 : 2.7))), bw = vWall.z / b;
  vec2 q = vec2(vWall.x / bw, vWall.y / fh), c = floor(q), f = fract(q);
  vec2 w = vec2(fwidth(vWall.x) / bw, fwidth(vWall.y) / fh) * 0.7;
  float shop = step(vWall.y, fh) * step(0.55, fract(vSeed * 37.0)) * step(2.5, n);
  float hw = office > 0.5 ? 0.42 : 0.5 * min(0.52, 1.25 / bw); hw = mix(hw, 0.44, shop);
  float lo = mix(office > 0.5 ? 0.14 : 0.3, 0.1, shop), hi = mix(office > 0.5 ? 0.9 : 0.8, 0.84, shop);
  float ok = step(1.6, vWall.z) * step(0.0, vWall.y) * step(vWall.y, vWall.w);
  winMask = slab(f.x, 0.5 - hw, 0.5 + hw, w.x) * slab(f.y, lo, hi, w.y) * ok;
  float frame = slab(f.x, 0.5 - hw - 0.05, 0.5 + hw + 0.05, w.x) * slab(f.y, lo - 0.05, hi + 0.04, w.y) * ok * (1.0 - office);
  float far = smoothstep(0.35, 1.0, max(w.x, w.y)); // weit weg: Mittelwert statt Flimmern
  winMask = mix(winMask, 2.0 * hw * (hi - lo) * ok, far); frame = mix(frame, winMask, far);
  vec3 wall = diffuseColor.rgb * (0.78 + 0.22 * smoothstep(0.0, 5.0, vWall.y)) * (1.0 - 0.1 * slab(f.y, 0.0, 0.035, w.y) * (1.0 - far));
  float r = bh(vec3(c, floor(vSeed * 255.0)));
  wall = mix(wall, min(wall * 1.25, vec3(0.9)), frame * 0.7);
  diffuseColor.rgb = mix(wall, mix(vec3(0.055, 0.075, 0.1), vec3(0.16, 0.2, 0.25), r), winMask);
  float lit = mix(step(1.0 - 0.3 * uNight - shop * 0.35 * uNight, r), 0.24 * uNight, far);
  winGlow = mix(vec3(1.0, 0.66, 0.32), vec3(0.95, 0.88, 0.72), fract(r * 17.0)) * lit * winMask * min(1.0, uNight * 1.6) * (0.2 + 0.32 * fract(r * 41.0));
}`).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
#ifdef USE_FOG
{ vec3 V = normalize(vFogW), N = inverseTransformDirection(normal, viewMatrix), R = reflect(V, N);
  float fr = 0.06 + 0.9 * pow(1.0 - max(dot(-V, N), 0.0), 4.0); // Himmel spiegelt sich im Glas
  totalEmissiveRadiance += hazeColor(vec3(R.x, abs(R.y) * 0.4, R.z)) * fr * winMask * 0.6; }
#endif
totalEmissiveRadiance += winGlow;`);
    };
    const pole = mergeColored([colored(new THREE.CylinderGeometry(0.06, 0.1, 7.2, 5).translate(0, 3.6, 0), 0x4d5359), colored(new THREE.BoxGeometry(1.9, 0.07, 0.07).translate(-0.85, 7.15, 0), 0x4d5359), colored(new THREE.BoxGeometry(0.7, 0.1, 0.24).translate(-1.6, 7.08, 0), 0x5b6167)]);
    this.lampGeo = pole; this.lampMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.bulbGeo = new THREE.BoxGeometry(0.6, 0.05, 0.2).translate(-1.6, 7.01, 0);
    this.bulbMat = new THREE.MeshBasicMaterial({ color: night ? 0xffd9a0 : 0xd8dcdc });
    this.carGeo = [parkedGeo(true), parkedGeo()]; this.carMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: 0.15, roughness: 0.4 });
  }

  _rings(el) {
    const pt = (g) => { const p = this.world.proj.toLocal(g.lat, g.lon); return [p.x, p.z]; };
    if (el.type === 'way') return el.geometry?.length > 3 ? [el.geometry.filter(Boolean).map(pt)] : [];
    return assemble((el.members || []).filter((m) => m.type === 'way' && m.role !== 'inner' && m.geometry).map((m) => m.geometry.filter(Boolean).map(pt)));
  }

  // elements: OSM-Rohdaten einer Kachel; roads: neu hinzugekommene Strassen
  add(elements, roads) {
    const cells = new Map();
    for (const el of elements) {
      const t = el.tags || {};
      if (t.highway) continue;
      const id = el.type + el.id;
      if (this.seen.has(id)) continue;
      this.seen.add(id);
      if (el.type === 'node') {
        const p = this.world.proj.toLocal(el.lat, el.lon), k = Math.floor(p.x / 64) + ',' + Math.floor(p.z / 64);
        if (!this.trees.has(k)) this.trees.set(k, []);
        this.trees.get(k).push([p.x, p.z]);
        continue;
      }
      const rings = this._rings(el);
      if (!rings.length) continue;
      if (!t.building) {
        this.areas.push({ rings, bbox: bboxOf(rings.flat()), water: t.natural === 'water', wood: t.natural === 'wood' || t.landuse === 'forest', pitch: t.leisure === 'pitch' || t.landuse === 'grass' || t.landuse === 'meadow' });
        continue;
      }
      for (let R of rings) {
        // doppelte und fast kollineare Punkte weg
        R = R.filter((p, i) => i === 0 || Math.hypot(p[0] - R[i - 1][0], p[1] - R[i - 1][1]) > 0.15);
        if (R.length > 1 && Math.hypot(R[0][0] - R[R.length - 1][0], R[0][1] - R[R.length - 1][1]) < 0.15) R.pop();
        R = R.filter((p, i) => { const a = R[(i + R.length - 1) % R.length], b = R[(i + 1) % R.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / L > 0.08; });
        if (R.length < 3) continue;
        const A = area2(R);
        if (Math.abs(A) < 9) continue;
        if (A < 0) R.reverse();
        const b = { R, A: Math.abs(A), t, h: hash2(el.id % 1e9, 7), bbox: bboxOf(R), open: false };
        for (let i = Math.floor(b.bbox.minX / GRID); i <= Math.floor(b.bbox.maxX / GRID); i++) for (let j = Math.floor(b.bbox.minZ / GRID); j <= Math.floor(b.bbox.maxZ / GRID); j++) this._put(i, j, b);
        const k = Math.floor(R[0][0] / CELL) + ',' + Math.floor(R[0][1] / CELL);
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push(b);
      }
    }
    for (const [k, list] of cells) {
      const [x, z] = k.split(',').map((v) => (+v + 0.5) * CELL);
      this.jobs.push({ x, z, run: this._cell(list, x, z) });
    }
    const st = new Map();
    for (const r of roads) if (r.kind === 'street' && !r.tunnel) {
      const m = r.n >> 1, k = Math.floor(r.x[m] / 200) + ',' + Math.floor(r.z[m] / 200);
      if (!st.has(k)) st.set(k, []);
      st.get(k).push(r);
    }
    for (const [k, list] of st) { const [x, z] = k.split(',').map((v) => (+v + 0.5) * 200); this.jobs.push({ x, z, late: 400, run: this._street(list) }); }
  }

  _put(i, j, o) { const k = i + ',' + j; let l = this.grid.get(k); if (!l) this.grid.set(k, (l = [])); l.push(o); }
  _at(x, z) { return this.grid.get(Math.floor(x / GRID) + ',' + Math.floor(z / GRID)) || []; }
  inBuilding(x, z) {
    for (const b of this._at(x, z)) if (b.R && x > b.bbox.minX && x < b.bbox.maxX && z > b.bbox.minZ && z < b.bbox.maxZ && inRing(b.R, x, z)) return true;
    return false;
  }

  // Hindernis an (x, z)? -> {tx, tz (Wandrichtung), nx, nz (nach aussen)}
  blocked(x, z) {
    for (const b of this._at(x, z)) {
      if (!b.R) { // geparktes Auto
        const dx = x - b.x, dz = z - b.z, al = dx * b.tx + dz * b.tz, la = -dx * b.tz + dz * b.tx;
        if (Math.abs(al) < 2.6 && Math.abs(la) < 1.25) { const s = Math.sign(la) || 1; return { tx: b.tx, tz: b.tz, nx: -b.tz * s, nz: b.tx * s }; }
        continue;
      }
      if (b.open || x < b.bbox.minX || x > b.bbox.maxX || z < b.bbox.minZ || z > b.bbox.maxZ || !inRing(b.R, x, z)) continue;
      let best = null, bd = Infinity;
      for (let i = 0; i < b.R.length; i++) {
        const p = b.R[i], q = b.R[(i + 1) % b.R.length], dx = q[0] - p[0], dz = q[1] - p[1], L = Math.hypot(dx, dz) || 1, tx = dx / L, tz = dz / L;
        const u = Math.max(0, Math.min(L, (x - p[0]) * tx + (z - p[1]) * tz)), d = Math.hypot(p[0] + tx * u - x, p[1] + tz * u - z);
        if (d < bd) { bd = d; best = { tx, tz, nx: tz, nz: -tx }; }
      }
      return best;
    }
    return null;
  }

  // Flaechenart an (x, z); list = vorab gefilterte Flaechen
  areasIn(x0, z0, x1, z1) { return this.areas.filter((a) => a.bbox.maxX > x0 && a.bbox.minX < x1 && a.bbox.maxZ > z0 && a.bbox.minZ < z1); }
  areaAt(list, x, z) {
    let hit = null;
    for (const a of list) {
      const b = a.bbox;
      if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
      for (const R of a.rings) if (inRing(R, x, z)) { if (a.water) return a; hit = a; break; }
    }
    return hit;
  }

  * _cell(list, X, Z) {
    const pos = [], nor = [], col = [], wall = [], seed = [], net = this.world.network;
    const tri = (a, b, c, k, w, sd) => {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z) || 1;
      [a, b, c].forEach((p, i) => { pos.push(p[0] - X, p[1], p[2] - Z); nor.push(x / l, y / l, z / l); col.push(k.r, k.g, k.b); wall.push(...(w ? w[i] : [0, 0, -1, 0])); seed.push(sd); });
    };
    let n = 0;
    for (const b of list) {
      if (++n % 6 === 0) yield;
      const { R, t, A, h } = b, m = R.length;
      // Strasse fuehrt hindurch (Torbogen, Ueberbauung): nicht als Hindernis werten
      const cx = (b.bbox.minX + b.bbox.maxX) / 2, cz = (b.bbox.minZ + b.bbox.maxZ) / 2, rad = Math.max(b.bbox.maxX - b.bbox.minX, b.bbox.maxZ - b.bbox.minZ) / 2;
      net.forEachSeg(cx, cz, Math.min(rad, 120), (r, i) => { if (!b.open && !r.tunnel && inRing(R, (r.x[i] + r.x[i + 1]) / 2, (r.z[i] + r.z[i + 1]) / 2)) b.open = true; });
      // Hoehe
      const type = t.building, small = /^(garage|garages|shed|hut|carport|kiosk|greenhouse|service)$/.test(type) || A < 35;
      const house = /^(house|detached|semidetached_house|terrace|bungalow|villa)$/.test(type) || (type === 'yes' && A < 130);
      const lv = parseFloat(t['building:levels']);
      let H = parseFloat(t.height) || (lv ? lv * FLOOR + 0.8 : small ? 2.8 : house ? 6.4 : /^(industrial|warehouse|retail|supermarket|hangar)$/.test(type) ? 7 + h * 3 : 11 + Math.floor(h * 4) * FLOOR);
      H = Math.max(2.4, Math.min(H, 450));
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < m; i += Math.max(1, Math.floor(m / 6))) { const g = this.world.terrain.ground(R[i][0], R[i][1]).h; lo = Math.min(lo, g); hi = Math.max(hi, g); }
      const y0 = hi, top = y0 + H, bot = lo - 2.5;
      const office = H > 34 || /^(office|commercial|retail|industrial|hospital|government)$/.test(type);
      const pal = office ? OFFICE : WALLS, k = pal[Math.floor(h * 977) % pal.length].clone().multiplyScalar(0.92 + 0.16 * hash2(h * 1e6, 3));
      const sd = (Math.floor(h * 31) + (office ? 0.55 : 0.05) + 0.4 * hash2(h * 1e6, 9)) / 8 % 4;
      const pitched = m === 4 && !office && H < 26 && !small && !/^(flat)$/.test(t['roof:shape'] || '');
      const e = (i) => Math.hypot(R[(i + 1) % 4][0] - R[i][0], R[(i + 1) % 4][1] - R[i][1]);
      let eave = top, o = 0, rh = 0;
      if (pitched) { o = e(0) + e(2) >= e(1) + e(3) ? 0 : 1; rh = Math.min(5, 0.42 * Math.min(e(o + 1), e((o + 3) % 4))); eave = lv ? top : top - rh * 0.4; }
      const wh = eave - y0;
      for (let i = 0; i < m; i++) {
        const p = R[i], q = R[(i + 1) % m], L = Math.hypot(q[0] - p[0], q[1] - p[1]);
        const a = [p[0], bot, p[1]], c = [p[0], eave, p[1]], d = [q[0], eave, q[1]], f = [q[0], bot, q[1]], z = small ? -1 : L;
        const wa = [0, bot - y0, z, wh], wc = [0, wh, z, wh], wd = [L, wh, z, wh], wf = [L, bot - y0, z, wh];
        tri(a, c, d, k, [wa, wc, wd], sd); tri(a, d, f, k, [wa, wd, wf], sd);
      }
      if (pitched) {
        const rc = TILE_ROOF[Math.floor(h * 7919) % TILE_ROOF.length], P = [0, 1, 2, 3].map((i) => R[(i + o) % 4]), v = (p, y) => [p[0], y, p[1]], mid = (p, q) => [(p[0] + q[0]) / 2, eave + rh, (p[1] + q[1]) / 2];
        const r1 = mid(P[1], P[2]), r0 = mid(P[3], P[0]);
        tri(v(P[0], eave), r0, r1, rc, null, sd); tri(v(P[0], eave), r1, v(P[1], eave), rc, null, sd);
        tri(v(P[2], eave), r1, r0, rc, null, sd); tri(v(P[2], eave), r0, v(P[3], eave), rc, null, sd);
        tri(v(P[1], eave), r1, v(P[2], eave), k, null, sd); tri(v(P[3], eave), r0, v(P[0], eave), k, null, sd);
      } else {
        const rc = FLAT_ROOF[Math.floor(h * 7919) % FLAT_ROOF.length];
        for (const [i, j, l] of THREE.ShapeUtils.triangulateShape(R.map((p) => new THREE.Vector2(p[0], p[1])), [])) tri([R[i][0], top, R[i][1]], [R[l][0], top, R[l][1]], [R[j][0], top, R[j][1]], rc, null, sd);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('aWall', new THREE.Float32BufferAttribute(wall, 4)); g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 1));
    g.computeBoundingSphere();
    this._mesh(new THREE.Mesh(g, this.mat), X, Z, VIEW, true).position.set(X, 0, Z);
  }

  _mesh(m, x, z, view, cast) {
    m.castShadow = cast; m.receiveShadow = true;
    this.meshes.push({ m, x, z, view });
    this.group.add(m);
    return m;
  }

  // Laternen und geparkte Autos
  * _street(roads) {
    const lamps = [], cars = [], net = this.world.network, q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
    const free = (r, x, z, pad) => {
      let ok = true;
      net.forEachSeg(x, z, 12, (o, i) => { if (ok && o !== r && !o.tunnel) { const p = net._proj(o, i, x, z); if (p.d2 < (o.hw + pad) ** 2) ok = false; } });
      return ok && !this.inBuilding(x, z);
    };
    for (const r of roads) {
      const place = (s, lat) => { let i = Math.min(r.n - 2, Math.floor((s / r.length) * (r.n - 1))); return net.pointAt(r, i, Math.min(1, Math.max(0, (s - r.s[i]) / (r.s[i + 1] - r.s[i]))), lat); };
      const add = (list, p, yaw, dy) => list.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y + dy, p.z), q.setFromAxisAngle(up, yaw), one));
      for (let s = 16; s < r.length - 4; s += 32) {
        const side = r.rank >= 4 && Math.floor(s / 32) % 2 ? -1 : 1, p = place(s, side * (r.hw + (r.bridge ? 1.4 : 2.7)));
        if (r.walk && free(r, p.x, p.z, 0.5)) add(lamps, p, Math.atan2(-p.tx, -p.tz) + (side < 0 ? Math.PI : 0), -0.1);
        yield;
      }
      if (!r.bridge && r.rank <= 3 && r.rank > 0) for (const side of [-1, 1]) for (let s = 13; s < r.length - 12; s += 6) {
        if (hash2(Math.round(r.x[0] * 10) + s * 7, Math.round(r.z[0] * 10) + side * 13) > (r.rank === 1 ? 0.55 : 0.3)) continue;
        if (Math.abs((s % 32) - 16) < 3.2 && side > 0) continue; // Platz fuer die Laterne
        const p = place(s, side * (r.hw + 1.05));
        if (!free(r, p.x, p.z, 4) || !free(r, p.x + p.tx * 2.4, p.z + p.tz * 2.4, 2) || !free(r, p.x - p.tx * 2.4, p.z - p.tz * 2.4, 2)) continue;
        add(cars, p, Math.atan2(-p.tx, -p.tz) + (side < 0 && !r.oneway ? Math.PI : 0), -0.05);
        const o = { x: p.x, z: p.z, tx: p.tx, tz: p.tz };
        for (const i of new Set([-2.6, 0, 2.6].flatMap((a) => [-1.3, 1.3].map((c) => Math.floor((p.x + p.tx * a - p.tz * c) / GRID) + ',' + Math.floor((p.z + p.tz * a + p.tx * c) / GRID))))) this._put(...i.split(','), o);
        yield;
      }
    }
    const sets = [];
    for (const [all, ...rest] of [[lamps, this.lampGeo, this.lampMat, true], [lamps, this.bulbGeo, this.bulbMat, false], [cars, this.carGeo[0], this.carMat, true]]) {
      const cells = new Map();
      for (const m of all) { const k = Math.floor(m.elements[12] / BLOCK) + ',' + Math.floor(m.elements[14] / BLOCK); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(m); }
      for (const l of cells.values()) sets.push([l, ...rest, all === cars]);
    }
    for (const [list, geo, mat, cast, isCar] of sets) {
      const im = new THREE.InstancedMesh(geo, mat, list.length), c = new THREE.Color();
      list.forEach((m, i) => { im.setMatrixAt(i, m); if (isCar) im.setColorAt(i, c.set(CAR_COLORS[Math.floor(hash2(i, Math.round(m.elements[12])) * CAR_COLORS.length)])); });
      im.computeBoundingSphere();
      const s = im.boundingSphere;
      this._mesh(im, s.center.x, s.center.z, DETAIL + s.radius, cast);
      if (isCar) this.meshes[this.meshes.length - 1].lod = FINE + s.radius;
    }
  }

  // ms = Zeitbudget; Rueckgabe: offene Auftraege
  update(px, pz, ms = 2) {
    const t0 = performance.now();
    while (this.jobs.length) {
      if (!this.cur) {
        let b = 0, bd = Infinity;
        this.jobs.forEach((j, i) => { const d = Math.hypot(j.x - px, j.z - pz) + (j.late || 0); if (d < bd) { bd = d; b = i; } });
        this.cur = this.jobs.splice(b, 1)[0];
      }
      let done = false;
      while (!(done = this.cur.run.next().done) && performance.now() - t0 < ms);
      if (done) this.cur = null;
      if (performance.now() - t0 >= ms) break;
    }
    for (const o of this.meshes) {
      const d = Math.hypot(o.x - px, o.z - pz);
      o.m.visible = d < o.view;
      if (o.lod) { const fine = d < o.lod; o.m.geometry = this.carGeo[fine ? 1 : 0]; o.m.castShadow = fine; }
    }
    return this.jobs.length + (this.cur ? 1 : 0);
  }
}
