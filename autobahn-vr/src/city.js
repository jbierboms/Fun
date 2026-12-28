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
const SKIP = /^(construction|proposed|planned|ruins|collapsed|demolished|roof|no|entrance|underpass_entrance)$/;
const STONE = [0xd9ceb4, 0xc9bda3, 0xe6dfcf, 0xb79c80, 0xa9563f, 0xd8d3c8].map(C);
const COPPER = C(0x6f9f8c), SLATE = C(0x4c5059), DARK = C(0x23262b), CLOCK = C(0xf2ecd8), LAWN = C(0x4f7d33);
const MATERIAL = { brick: 0xa3563f, sandstone: 0xd8c49a, stone: 0xbdb5a5, limestone: 0xdcd3bd, granite: 0x9c9690, concrete: 0xb2b0aa, glass: 0x8fa3b2, wood: 0x9a7250, metal: 0x9aa3aa, copper: 0x6f9f8c, slate: 0x4c5059, roof_tiles: 0xa4502f };
const tagColor = (c, m) => {
  const n = String(c || '').toLowerCase().replace(/[ _-]/g, '');
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(n) || n in THREE.Color.NAMES) return new THREE.Color(n).lerp(C(0x8a8680), 0.12).multiplyScalar(0.92);
  return m in MATERIAL ? C(MATERIAL[m]) : null;
};
// OSM-Hoehen: "12", "12.5 m", "40'"
const meters = (v) => { const n = parseFloat(String(v ?? '').replace(',', '.')); return n > 0 ? (/'|ft/.test(v) ? n * 0.3048 : n) : 0; };
// kleinstes umschliessendes Rechteck: Mitte, Laengsachse (a), halbe Laenge/Breite
function obb(R) {
  let best = null;
  for (let i = 0; i < R.length; i++) {
    const p = R[i], q = R[(i + 1) % R.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (L < 1) continue;
    const ax = (q[0] - p[0]) / L, az = (q[1] - p[1]) / L;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const [x, z] of R) { const a = x * ax + z * az, b = -x * az + z * ax; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
    const A = (a1 - a0) * (b1 - b0);
    if (best && best.A <= A) continue;
    const a = (a0 + a1) / 2, b = (b0 + b1) / 2, long = a1 - a0 >= b1 - b0;
    best = { A, x: a * ax - b * az, z: a * az + b * ax, ax: long ? ax : -az, az: long ? az : ax, l: Math.max(a1 - a0, b1 - b0) / 2, w: Math.min(a1 - a0, b1 - b0) / 2 };
  }
  return best;
}
// Halbebene {s * lat >= 0} eines Polygons bezogen auf die Achse
function half(R, lat, s) {
  const out = [];
  R.forEach((p, i) => {
    const q = R[(i + 1) % R.length], a = lat(p) * s, b = lat(q) * s;
    if (a >= 0) out.push(p);
    if (a * b < 0) { const t = a / (a - b); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
  });
  return out;
}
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

const inB = (b, x, z) => inRing(b.R, x, z) && !b.holes.some((h) => inRing(h, x, z));
const ngon = (x, z, r, n = 12) => Array.from({ length: n }, (_, i) => [x + Math.cos((i / n) * 6.28319) * r, z + Math.sin((i / n) * 6.28319) * r]);

export class City {
  constructor(world) {
    this.world = world;
    this.seen = new Set();
    this.parked = { keine: 0, wenig: 0.22, viele: 1 }[world.parked] ?? 0.22;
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
  float church = step(8.0, vSeed); office *= 1.0 - church;
  float shop = (1.0 - church) * step(vWall.y, fh) * step(0.55, fract(vSeed * 37.0)) * step(2.5, n);
  float hw = office > 0.5 ? 0.42 : 0.5 * min(0.52, 1.25 / bw); hw = mix(hw, 0.44, shop);
  float lo = mix(office > 0.5 ? 0.14 : 0.3, 0.1, shop), hi = mix(office > 0.5 ? 0.9 : 0.8, 0.84, shop);
  float ok = step(1.6, vWall.z) * step(0.0, vWall.y) * step(vWall.y, vWall.w);
  winMask = slab(f.x, 0.5 - hw, 0.5 + hw, w.x) * slab(f.y, lo, hi, w.y) * ok;
  float frame = slab(f.x, 0.5 - hw - 0.05, 0.5 + hw + 0.05, w.x) * slab(f.y, lo - 0.05, hi + 0.04, w.y) * ok * (1.0 - office);
  if (church > 0.5) { // hohe Spitzbogenfenster in einer Reihe
    float cb = max(1.0, floor(vWall.z / 5.0)), cw = vWall.z / cb; c = vec2(floor(vWall.x / cw), 1.0);
    float dx = abs(fract(vWall.x / cw) - 0.5) * cw, wx = fwidth(vWall.x) * 0.7 + 0.01, hi2 = vWall.w * 0.8, ww = min(0.95, cw * 0.24);
    float arch = hi2 - 1.5 * dx * dx / ww, okc = step(3.2, vWall.z) * step(4.0, vWall.w) * step(vWall.y, vWall.w), wy = fwidth(vWall.y) * 0.7 + 0.01;
    winMask = (1.0 - smoothstep(ww - wx, ww + wx, dx)) * smoothstep(-wy, wy, vWall.y - vWall.w * 0.26) * (1.0 - smoothstep(-wy, wy, vWall.y - arch)) * okc;
    frame = (1.0 - smoothstep(ww + 0.3 - wx, ww + 0.3 + wx, dx)) * smoothstep(-wy, wy, vWall.y - vWall.w * 0.26 + 0.35) * (1.0 - smoothstep(-wy, wy, vWall.y - arch - 0.4)) * okc;
    winMask *= 1.0 - 0.6 * (1.0 - smoothstep(0.03, 0.03 + wx, dx)); w = vec2(0.0);
  }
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

  // -> [{R, holes}]
  _rings(el) {
    const pt = (g) => { const p = this.world.proj.toLocal(g.lat, g.lon); return [p.x, p.z]; };
    if (el.type === 'way') return el.geometry?.length > 3 ? [{ R: el.geometry.filter(Boolean).map(pt), holes: [] }] : [];
    const get = (inner) => assemble((el.members || []).filter((m) => m.type === 'way' && (m.role === 'inner') === inner && m.geometry).map((m) => m.geometry.filter(Boolean).map(pt)));
    const outer = get(false).map((R) => ({ R, holes: [] }));
    for (const h of get(true)) (outer.find((o) => inRing(o.R, h[0][0], h[0][1])) || { holes: [] }).holes.push(h);
    return outer;
  }

  // doppelte und fast kollineare Punkte weg, einheitlicher Umlaufsinn (sign)
  _clean(R, sign) {
    R = R.filter((p, i) => i === 0 || Math.hypot(p[0] - R[i - 1][0], p[1] - R[i - 1][1]) > 0.15);
    if (R.length > 1 && Math.hypot(R[0][0] - R[R.length - 1][0], R[0][1] - R[R.length - 1][1]) < 0.15) R.pop();
    R = R.filter((p, i) => { const a = R[(i + R.length - 1) % R.length], b = R[(i + 1) % R.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / L > 0.08; });
    if (R.length < 3) return null;
    if (area2(R) * sign < 0) R.reverse();
    return R;
  }

  // elements: OSM-Rohdaten einer Kachel; roads: neu hinzugekommene Strassen
  // Generator: wird waehrend der Fahrt in kleinen Schritten abgearbeitet
  * addSteps(elements, roads) {
    const cells = new Map(), outlines = [], parts = [];
    let n = 0;
    for (const el of elements) {
      const t = el.tags || {};
      if (t.highway && !t.building) continue;
      const id = el.type + el.id;
      if (this.seen.has(id)) continue;
      this.seen.add(id);
      if (++n % 40 === 0) yield;
      if (el.type === 'node') {
        const p = this.world.proj.toLocal(el.lat, el.lon);
        if (t.man_made) { outlines.push({ mast: true, R: ngon(p.x, p.z, 1), holes: [], A: 0, t, h: hash2(el.id % 1e9, 7), bbox: bboxOf([[p.x, p.z]]), open: true }); continue; }
        const k = Math.floor(p.x / 64) + ',' + Math.floor(p.z / 64);
        if (!this.trees.has(k)) this.trees.set(k, []);
        this.trees.get(k).push([p.x, p.z]);
        continue;
      }
      const type = t.building || t['building:part'], rings = this._rings(el);
      if (!rings.length) continue;
      if (!type && !t.man_made) {
        this.areas.push({ rings: rings.map((o) => o.R), holes: rings.flatMap((o) => o.holes), bbox: bboxOf(rings.flatMap((o) => o.R)), water: t.natural === 'water', wood: t.natural === 'wood' || t.landuse === 'forest', pitch: t.leisure === 'pitch' || t.landuse === 'grass' || t.landuse === 'meadow' });
        continue;
      }
      // nur was wirklich als Gebaeude ueber der Erde steht
      if (SKIP.test(type) || t.location === 'underground' || parseInt(t.layer, 10) < 0 || t['building:levels'] === '0' || t.demolished || t.abandoned === 'yes') continue;
      for (const o of rings) {
        const R = this._clean(o.R, 1), A = R && area2(R);
        if (!R || A < (t.building ? 9 : 1)) continue;
        const base = meters(t.min_height) || (parseFloat(t['building:min_level']) || 0) * FLOOR;
        const b = { R, holes: o.holes.map((h) => this._clean(h, -1)).filter(Boolean), A, t, base, h: hash2(el.id % 1e9, 7), bbox: bboxOf(R), open: base > 2.5, mast: !type };
        (t.building || b.mast ? outlines : parts).push(b);
      }
    }
    // Gebaeudeteile (3D-Modellierung in OSM) ersetzen den einfachen Klotz, wenn sie ihn abdecken
    for (const b of outlines) if (!b.mast) this._collide(b);
    for (const p of parts) {
      const cx = p.R.reduce((s, q) => s + q[0], 0) / p.R.length, cz = p.R.reduce((s, q) => s + q[1], 0) / p.R.length;
      const o = this._at(cx, cz).find((b) => b.R && !b.part && inB(b, cx, cz)) || this._at(p.R[0][0], p.R[0][1]).find((b) => b.R && !b.part && inB(b, ...p.R[0]));
      p.part = true;
      if (o) {
        if (!p.base) o.covered = (o.covered || 0) + p.A;
        for (const k of ['building', 'amenity', 'religion', 'building:colour', 'building:material', 'roof:colour', 'roof:material']) if (o.t[k] && !p.t[k]) p.t = { ...p.t, [k]: o.t[k] };
      } else this._collide(p);
    }
    yield;
    for (const b of [...outlines, ...parts]) {
      if (b.covered > b.A * 0.45) continue;
      const k = Math.floor(b.R[0][0] / CELL) + ',' + Math.floor(b.R[0][1] / CELL);
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k).push(b);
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

  _collide(b) { for (let i = Math.floor(b.bbox.minX / GRID); i <= Math.floor(b.bbox.maxX / GRID); i++) for (let j = Math.floor(b.bbox.minZ / GRID); j <= Math.floor(b.bbox.maxZ / GRID); j++) this._put(i, j, b); }
  _put(i, j, o) { const k = i + ',' + j; let l = this.grid.get(k); if (!l) this.grid.set(k, (l = [])); l.push(o); }
  _at(x, z) { return this.grid.get(Math.floor(x / GRID) + ',' + Math.floor(z / GRID)) || []; }
  inBuilding(x, z) {
    for (const b of this._at(x, z)) if (b.R && x > b.bbox.minX && x < b.bbox.maxX && z > b.bbox.minZ && z < b.bbox.maxZ && inB(b, x, z)) return true;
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
      if (b.open || x < b.bbox.minX || x > b.bbox.maxX || z < b.bbox.minZ || z > b.bbox.maxZ || !inB(b, x, z)) continue;
      let best = null, bd = Infinity;
      for (const E of [b.R, ...b.holes]) for (let i = 0; i < E.length; i++) {
        const p = E[i], q = E[(i + 1) % E.length], dx = q[0] - p[0], dz = q[1] - p[1], L = Math.hypot(dx, dz) || 1, tx = dx / L, tz = dz / L;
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
      for (const R of a.rings) if (inRing(R, x, z) && !a.holes.some((h) => inRing(h, x, z))) { if (a.water) return a; hit = a; break; }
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
    const v = (p, y) => [p[0], y, p[1]];
    // Ring in Stufen zur Mitte hin verkleinern: Pyramide, Kuppel, Zwiebel, Turm ... prof = [[Faktor, Hoehe], ...]
    const lathe = (R, prof, k, sd, c = null) => {
      c = c || [R.reduce((s, p) => s + p[0], 0) / R.length, R.reduce((s, p) => s + p[1], 0) / R.length];
      const at = (p, f) => [c[0] + (p[0] - c[0]) * f, c[1] + (p[1] - c[1]) * f];
      for (let q = 0; q < prof.length - 1; q++) for (let i = 0; i < R.length; i++) {
        const a = R[i], b = R[(i + 1) % R.length], [f0, y0] = prof[q], [f1, y1] = prof[q + 1];
        if (f0 > 0) { const m = v(at(a, f1), y1); tri(v(at(a, f0), y0), m, v(at(b, f0), y0), k, null, sd); }
        if (f1 > 0) tri(v(at(b, f0), y0), v(at(a, f1), y1), v(at(b, f1), y1), k, null, sd);
      }
    };
    const DOME = (y, h) => [0, 0.2, 0.42, 0.62, 0.8, 0.93, 1].map((a) => [Math.cos(a * 1.5708), y + Math.sin(a * 1.5708) * h]);
    const ONION = (y, h) => [[1, 0], [1.18, 0.16], [1.12, 0.34], [0.72, 0.52], [0.3, 0.68], [0.1, 0.84], [0, 1]].map(([f, q]) => [f, y + q * h]);
    const square = (x, z, ax, az, r) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [x + (ax * a - az * b) * r, z + (az * a + ax * b) * r]);
    // Turm mit Schalloeffnungen und Uhr; spire: Hoehe der Spitze
    const tower = (x, z, ax, az, r, y0, y1, spire, k, rc, clock, onion = false) => {
      const S = square(x, z, ax, az, r);
      lathe(S, [[1, y0], [1, y1]], k, 0); lathe(S, [[1.1, y1 - 0.5], [1.1, y1]], k, 0);
      lathe(S, onion ? ONION(y1, spire) : [[1.1, y1], [0, y1 + spire]], rc, 0);
      for (let i = 0; i < 4; i++) {
        const nx = (S[i][0] + S[(i + 1) % 4][0]) / 2 - x, nz = (S[i][1] + S[(i + 1) % 4][1]) / 2 - z, o = 1 + 0.05 / r, tx = -nz / r, tz = nx / r;
        const quad = (h0, h1, w, c) => { const X = x + nx * o, Z = z + nz * o, a = [X - tx * w, h0, Z - tz * w], b = [X - tx * w, h1, Z - tz * w], d = [X + tx * w, h1, Z + tz * w], e = [X + tx * w, h0, Z + tz * w]; tri(a, b, d, c, null, 0); tri(a, d, e, c, null, 0); };
        quad(y1 - r * 1.9 - 0.8, y1 - 1, r * 0.32, DARK);
        if (clock) quad(y1 - r * 3.4 - 0.8, y1 - r * 2.2 - 0.8, r * 0.6, CLOCK);
      }
    };
    for (const b of list) {
      if (++n % 6 === 0) yield;
      const { R, holes, t, A, h } = b, m = R.length, type = t.building || t['building:part'] || '';
      const cx = (b.bbox.minX + b.bbox.maxX) / 2, cz = (b.bbox.minZ + b.bbox.maxZ) / 2, rad = Math.max(b.bbox.maxX - b.bbox.minX, b.bbox.maxZ - b.bbox.minZ) / 2;
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < m; i += Math.max(1, Math.floor(m / 6))) { const g = this.world.terrain.ground(R[i][0], R[i][1]).h; lo = Math.min(lo, g); hi = Math.max(hi, g); }
      const wallTag = tagColor(t['building:colour'], t['building:material']), roofTag = tagColor(t['roof:colour'], t['roof:material']);
      // --- Schornstein, Turm, Wasserturm, Obelisk ---
      if (b.mast) {
        const kind = t.man_made, H = Math.min(400, meters(t.height) || { chimney: 40, water_tower: 30, obelisk: 20 }[kind] || 45), r = Math.min(12, meters(t.diameter) / 2 || (A ? Math.sqrt(A / Math.PI) : { chimney: 1.6, water_tower: 2.4, obelisk: 1.2 }[kind] || 2.2));
        const g = ngon(cx, cz, r, kind === 'obelisk' ? 4 : 12), y = lo - 1, Y = hi + H, k = wallTag || (kind === 'chimney' ? C(0xa5614a) : C(0xc4c2bb));
        if (kind === 'water_tower') lathe(g, [[0.8, y], [0.7, Y - H * 0.32], [1.9, Y - H * 0.2], [1.9, Y - H * 0.06], [0, Y]], k, 0);
        else if (kind === 'chimney') { lathe(g, [[1, y], [0.68, Y], [0.45, Y], [0.45, Y - 2]], k, 0); lathe(g, [[0.75, Y - 6], [0.73, Y - 4]], CLOCK, 0); }
        else if (kind === 'obelisk') lathe(g, [[1, y], [0.6, Y - r * 1.5], [0, Y]], k, 0);
        else lathe(g, /communication/.test(t['tower:type'] || '') ? [[1, y], [0.5, hi + H * 0.62], [1.9, hi + H * 0.64], [1.9, hi + H * 0.7], [0.4, hi + H * 0.72], [0.12, Y]] : [[1, y], [0.9, Y - r * 1.6], [1.15, Y - r * 1.6], [1.15, Y - r], [0, Y]], k, 0);
        continue;
      }
      // Strasse fuehrt hindurch (Torbogen, Ueberbauung): nicht als Hindernis werten
      net.forEachSeg(cx, cz, Math.min(rad, 120), (r, i) => { if (!b.open && !r.tunnel && inB(b, (r.x[i] + r.x[i + 1]) / 2, (r.z[i] + r.z[i + 1]) / 2)) b.open = true; });
      const small = /^(garage|garages|shed|hut|carport|kiosk|greenhouse|glasshouse|service|toilets)$/.test(type) || (A < 35 && !b.part);
      const house = /^(house|detached|semidetached_house|terrace|bungalow|villa|farm)$/.test(type) || (type === 'yes' && A < 130);
      const worship = /^(church|cathedral|chapel|basilica|mosque|synagogue|temple|shrine|minster)$/.test(type) || t.amenity === 'place_of_worship';
      const domed = worship && (/^(mosque|synagogue|temple)$/.test(type) || /^(muslim|jewish|hindu|sikh)$/.test(t.religion || ''));
      const box = worship || /^(townhall|stadium)$/.test(t.amenity || type) || type === 'stadium' ? obb(R) : null;
      const chapel = type === 'chapel' || A < 160, church = worship && !b.part && !!box, civic = !b.part && box && t.amenity === 'townhall';
      // --- Hoehe ---
      const lv = parseFloat(t['building:levels']), tagH = meters(t.height), rlv = parseFloat(t['roof:levels']) || 0;
      let H = tagH || (lv ? lv * FLOOR + 0.8 : small ? 2.8 : house ? 6.4 : /^(industrial|warehouse|retail|supermarket|hangar)$/.test(type) ? 7 + h * 3 : 11 + Math.floor(h * 4) * FLOOR);
      if (church) { const w = box.w * 2; H = chapel ? Math.max(4, Math.min(7, w * 0.6)) : Math.max(8, Math.min(20, tagH && tagH < 25 ? tagH * 0.75 : w * 0.62)); }
      H = Math.max(b.base ? b.base + 0.3 : 2.4, Math.min(H, 830));
      const y0 = hi, bot = b.base ? y0 + b.base : lo - 2.5, foot = y0 + (b.base || 0);
      const office = !worship && ((H > 34 && !b.part) || /^(office|commercial|retail|industrial|hospital|government|train_station|supermarket)$/.test(type) || t['building:material'] === 'glass');
      const pal = worship ? STONE : office ? OFFICE : WALLS, k = wallTag || pal[Math.floor(h * 977) % pal.length].clone().multiplyScalar(0.92 + 0.16 * hash2(h * 1e6, 3));
      const sd = worship ? 9 + h * 0.9 : ((Math.floor(h * 31) + (office ? 0.55 : 0.05) + 0.4 * hash2(h * 1e6, 9)) / 8) % 4;
      // --- Dachform ---
      let shape = t['roof:shape'] || '';
      if (!shape) shape = m === 4 && !office && H < 26 && !small && !b.part ? 'gabled' : 'flat';
      if (church) shape = domed ? 'flat' : holes.length ? 'flat' : 'gabled';
      if (type === 'stadium') shape = 'bowl';
      if (/half-|side_hipped|gambrel|saltbox|round|double_saltbox|crosspitched/.test(shape)) shape = 'gabled';
      if (shape === 'mansard' || (shape === 'hipped' && m !== 4)) shape = 'mansard';
      if (shape === 'cone') shape = 'pyramidal';
      if (holes.length && shape !== 'flat' && shape !== 'bowl') shape = 'flat';
      if (!/^(gabled|hipped|mansard|pyramidal|dome|onion|bowl)$/.test(shape)) shape = 'flat';
      const o = shape === 'gabled' || shape === 'hipped' ? box || obb(R) : null;
      if (!o && (shape === 'gabled' || shape === 'hipped')) shape = 'flat';
      const width = o ? o.w * 2 : Math.sqrt(A);
      let rh = shape === 'flat' || shape === 'bowl' ? 0 : meters(t['roof:height']) || (rlv ? rlv * 2.8 : { gabled: Math.min(church ? 11 : 5, (church ? 0.55 : 0.42) * width), hipped: Math.min(5, 0.4 * width), mansard: Math.min(3.4, 0.2 * width), pyramidal: width * 0.5, dome: width * 0.5, onion: width * 1.1 }[shape]);
      const taken = tagH && !church ? rh : lv || church ? 0 : rh * 0.4; // Gesamthoehe aus OSM schliesst das Dach ein
      const top = y0 + H, eave = Math.max(foot + 0.05, top - taken);
      if (tagH && !church) rh = Math.max(0, top - eave);
      const rc = roofTag || (worship ? (h > 0.6 ? COPPER : h > 0.3 ? SLATE : TILE_ROOF[Math.floor(h * 7919) % 3]) : shape === 'dome' || shape === 'onion' ? COPPER : shape === 'flat' ? FLAT_ROOF[Math.floor(h * 7919) % FLAT_ROOF.length] : TILE_ROOF[Math.floor(h * 7919) % TILE_ROOF.length]);
      const lat = o ? (p) => -(p[0] - o.x) * o.az + (p[1] - o.z) * o.ax : null;
      const quadHip = shape === 'hipped';
      const ridge = shape === 'gabled' ? (p) => eave + rh * Math.max(0, 1 - Math.abs(lat(p)) / o.w) : () => eave;
      // --- Waende ---
      const wh = eave - foot, zf = small ? -1 : 1;
      const walls = (E) => {
        for (let i = 0; i < E.length; i++) {
          let p = E[i]; const e = E[(i + 1) % E.length], L = Math.hypot(e[0] - p[0], e[1] - p[1]);
          const seg = [p];
          if (shape === 'gabled') { const u = lat(p), w = lat(e); if (u * w < 0) { const f = u / (u - w); seg.push([p[0] + (e[0] - p[0]) * f, p[1] + (e[1] - p[1]) * f]); } }
          seg.push(e);
          let s0 = 0;
          for (let j = 1; j < seg.length; j++) {
            const q = seg[j], s1 = s0 + Math.hypot(q[0] - p[0], q[1] - p[1]), yp = ridge(p), yq = ridge(q), z = L * zf;
            const a = v(p, bot), c = v(p, yp), d = v(q, yq), f = v(q, bot), wa = [s0, bot - foot, z, wh], wc = [s0, yp - foot, z, wh], wd = [s1, yq - foot, z, wh], wf = [s1, bot - foot, z, wh];
            tri(a, c, d, k, [wa, wc, wd], sd); tri(a, d, f, k, [wa, wd, wf], sd);
            p = q; s0 = s1;
          }
        }
      };
      walls(R); for (const E of holes) walls(E);
      const flat = (E, H2, y, c, up = true) => { const all = [...E, ...H2.flat()]; for (const [i, j, l] of THREE.ShapeUtils.triangulateShape(E.map((p) => new THREE.Vector2(p[0], p[1])), H2.map((q) => q.map((p) => new THREE.Vector2(p[0], p[1]))))) { const P = [i, up ? l : j, up ? j : l].map((q) => v(all[q], typeof y === 'function' ? y(all[q]) : y)); tri(P[0], P[1], P[2], c, null, sd); } };
      if (b.base) flat(R, holes, foot, k, false);
      // --- Dach ---
      if (shape === 'gabled') for (const s of [-1, 1]) { const P = half(R, lat, s); if (P.length > 2) flat(P, [], ridge, rc); }
      else if (quadHip) {
        const e = (i) => Math.hypot(R[(i + 1) % 4][0] - R[i][0], R[(i + 1) % 4][1] - R[i][1]), q = e(0) + e(2) >= e(1) + e(3) ? 0 : 1, P = [0, 1, 2, 3].map((i) => R[(i + q) % 4]);
        const f = Math.min(0.5, (e((q + 1) % 4) / 2) / (e(q) || 1)), M = (a, c) => [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2], a = M(P[3], P[0]), c = M(P[1], P[2]);
        const r0 = v([a[0] + (c[0] - a[0]) * f, a[1] + (c[1] - a[1]) * f], eave + rh), r1 = v([c[0] + (a[0] - c[0]) * f, c[1] + (a[1] - c[1]) * f], eave + rh);
        tri(v(P[0], eave), r0, r1, rc, null, sd); tri(v(P[0], eave), r1, v(P[1], eave), rc, null, sd); tri(v(P[1], eave), r1, v(P[2], eave), rc, null, sd);
        tri(v(P[2], eave), r1, r0, rc, null, sd); tri(v(P[2], eave), r0, v(P[3], eave), rc, null, sd); tri(v(P[3], eave), r0, v(P[0], eave), rc, null, sd);
      } else if (shape === 'pyramidal') lathe(R, [[1, eave], [0, eave + rh]], rc, sd);
      else if (shape === 'dome') lathe(R, DOME(eave, rh), rc, sd);
      else if (shape === 'onion') lathe(R, ONION(eave, rh), rc, sd);
      else if (shape === 'mansard') { const f = Math.max(0.5, 1 - (2.2 * rh) / width), c = [R.reduce((s, p) => s + p[0], 0) / m, R.reduce((s, p) => s + p[1], 0) / m]; lathe(R, [[1, eave], [f, eave + rh]], rc, sd, c); flat(R.map((p) => [c[0] + (p[0] - c[0]) * f, c[1] + (p[1] - c[1]) * f]), [], eave + rh, rc); }
      else if (shape === 'bowl') { lathe(R, [[1, eave], [0.94, eave], [0.62, foot + 1.5]], C(0x9aa4b4), sd); const c = [R.reduce((s, p) => s + p[0], 0) / m, R.reduce((s, p) => s + p[1], 0) / m]; flat(R.map((p) => [c[0] + (p[0] - c[0]) * 0.63, c[1] + (p[1] - c[1]) * 0.63]), [], foot + 1.5, LAWN); }
      else flat(R, holes, top, rc);
      // --- Besonderes ---
      if (church && domed) {
        const r = Math.min(box.w, box.l) * 0.55, g = ngon(box.x, box.z, r, 16);
        lathe(g, [[1, top - 0.5], [1, top + r * 0.45]], k, 0); lathe(g, DOME(top + r * 0.45, r), roofTag || COPPER, 0);
        if (type === 'mosque' || t.religion === 'muslim') { const q = ngon(box.x + box.ax * box.l * 0.9 - box.az * box.w * 0.9, box.z + box.az * box.l * 0.9 + box.ax * box.w * 0.9, 1.3, 10), T = Math.max(tagH, H * 2.2); lathe(q, [[1, bot], [0.85, y0 + T * 0.72], [1.35, y0 + T * 0.74], [1.35, y0 + T * 0.77], [0.7, y0 + T * 0.78], [0.7, y0 + T * 0.88], [0, y0 + T]], k, 0); }
      } else if (church && !chapel) {
        // Kirchturm meist im Westen
        const s = Math.abs(box.ax) > 0.25 ? -Math.sign(box.ax) : h > 0.5 ? 1 : -1, big = type === 'cathedral' || type === 'basilica' || A > 1900, r = Math.max(2, Math.min(big ? 5 : 4.2, box.w * (big ? 0.3 : 0.36)));
        const T = Math.max(tagH > 25 ? tagH - r * 4 : 0, (eave + rh - y0) * (big ? 1.45 : 1.3));
        for (const q of big ? [-1, 1] : [0]) {
          const d = (box.l - r) * s, e = q * Math.min(box.w - r, r * 1.6);
          tower(box.x + box.ax * d - box.az * e, box.z + box.az * d + box.ax * e, box.ax, box.az, r, bot, y0 + T, r * (h > 0.75 ? 2.4 : 4), k, rc, true, h > 0.75);
        }
      } else if (church) tower(box.x - box.ax * box.l * 0.6, box.z - box.az * box.l * 0.6, box.ax, box.az, 0.8, eave, eave + rh + 2, 2.4, k, rc, false);
      else if (civic) { const r = Math.max(2.4, Math.min(5, Math.sqrt(A) * 0.09)); if (holes.every((q) => !inRing(q, box.x, box.z)) && inRing(R, box.x, box.z)) tower(box.x, box.z, box.ax, box.az, r, top - 1, top + H * 0.75 + 6, r * 2.6, k, roofTag || COPPER, true); }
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
      if (this.parked && !r.bridge && r.rank <= 3 && r.rank > 0) for (const side of [-1, 1]) for (let s = 13; s < r.length - 12; s += 6) {
        if (hash2(Math.round(r.x[0] * 10) + s * 7, Math.round(r.z[0] * 10) + side * 13) > (r.rank === 1 ? 0.55 : 0.3) * this.parked) continue;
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
