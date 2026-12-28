// Gelaende in Kacheln: Low-Poly, Felder-Flickenteppich, Waelder, Windraeder.
import * as THREE from 'three';
import { fbm, frozen, hash2, lerp, rng } from './util.js';
import { aoShade, colored, mergeColored } from './style.js';

export const CHUNK = 512;
const RES = 32;
const STEP = CHUNK / RES;

const C = (hex) => new THREE.Color(hex);
const glsl = (hex) => { const c = C(hex); return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`; };
const PAVE = C(0x9a9285), YARD = C(0x7c8c55);
const FOREST = C(0x43592c), EMBANK = C(0x7d9c4a), ROCK = C(0x857c70), SNOW = C(0xedf1f4);

// Unregelmaessige Laubkugel
function blob(r, detail, x, y, z, seed) {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = r * (0.86 + 0.3 * hash2(Math.round(p.getX(i) * 50) + seed, Math.round(p.getY(i) * 50) * 7 + Math.round(p.getZ(i) * 50) * 13));
    p.setXYZ(i, p.getX(i) * k + x, p.getY(i) * k * 0.88 + y, p.getZ(i) * k + z);
  }
  return g;
}
const TRUNK = C(0x5b4636);
function firGeometry(hi) {
  const parts = [colored(new THREE.CylinderGeometry(0.22, 0.36, 2.6, hi ? 7 : 4).translate(0, 1.3, 0), TRUNK)];
  const tiers = hi ? [[3.2, 4.4, 3.8], [2.7, 4.0, 6.0], [2.1, 3.6, 8.1], [1.4, 3.2, 10.0]] : [[3.1, 6, 4.6], [2.2, 6, 8.4]];
  tiers.forEach(([r, h, y], k) => {
    const g = new THREE.ConeGeometry(r, h, hi ? 9 : 6, 1).rotateY(k * 0.6), p = g.attributes.position;
    if (hi) for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) { const f = 0.84 + 0.3 * hash2(Math.round(p.getX(i) * 9) + k * 31, Math.round(p.getZ(i) * 9)); p.setX(i, p.getX(i) * f); p.setZ(i, p.getZ(i) * f); p.setY(i, p.getY(i) - (f - 0.95) * 1.6); }
    parts.push(colored(g.translate(0, y, 0), aoShade(y - h / 2, y + h * 0.35, 0.55, 1.05 + k * 0.05)));
  });
  return mergeColored(parts);
}
function leafGeometry(hi) {
  const d = hi ? 1 : 0, sh = aoShade(3.4, 9.6, 0.5, 1.15);
  const parts = [colored(new THREE.CylinderGeometry(0.24, 0.45, 4.6, hi ? 7 : 4).translate(0, 2.3, 0), TRUNK), colored(blob(3.3, d, 0, 6.6, 0, 1), sh), colored(blob(2.3, d, 1.7, 7.9, 0.9, 5), sh)];
  if (hi) parts.push(colored(blob(2.0, 1, -1.9, 7.2, -0.7, 9), sh));
  return mergeColored(parts);
}
function bushGeometry() {
  const sh = aoShade(-0.2, 1.4, 0.55, 1.2);
  return mergeColored([colored(blob(1.2, 1, 0, 0.7, 0, 3), sh), colored(blob(0.85, 0, 1.1, 0.5, 0.3, 4), sh), colored(blob(0.75, 0, -0.8, 0.45, 0.6, 8), sh)]);
}
function tuftGeometry() {
  // Grasbueschel: flache Halme, unten dunkel
  const pos = [];
  for (let k = 0; k < 9; k++) {
    const a = k * 2.4, r = 0.1 + (k % 3) * 0.13, h = 0.42 + ((k * 7) % 5) * 0.09, x = Math.cos(a) * r, z = Math.sin(a) * r, w = 0.05;
    pos.push(x - Math.sin(a) * w, 0, z + Math.cos(a) * w, x + Math.sin(a) * w, 0, z - Math.cos(a) * w, x * 2.1, h, z * 2.1);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  colored(g, aoShade(0, 0.6, 0.6, 1.25));
  const n = g.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0); // Licht wie der Boden
  return g;
}

const WALLS = [0xf3ead8, 0xe9ddc3, 0xf6f1e6, 0xe7cfa6, 0xd9d2c6, 0xecd9b4, 0xd8bfa0].map((h) => C(h));
const ROOFS = [0xa9492f, 0x97402b, 0xb85c3c, 0x5f4f49, 0x474b55, 0x86382a].map((h) => C(h));

function houseGeometry() {
  // Einheitshaus: Wuerfel 1x1x1 (Boden bei y=0) + Satteldach mit Ueberstand bis y=1.6
  const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  const gable = new THREE.BufferGeometry();
  gable.setAttribute('position', new THREE.Float32BufferAttribute([0.5, 1, -0.5, -0.5, 1, -0.5, 0, 1.52, -0.5, -0.5, 1, 0.5, 0.5, 1, 0.5, 0, 1.52, 0.5], 3));
  const walls = mergeColored([
    colored(box(1, 1, 1, 0, 0.5, 0), aoShade(0, 0.8, 0.72, 1)), colored(gable, C(0xffffff)),
    colored(box(1.02, 0.09, 1.02, 0, 0.1, 0), C(0x8a8078)), // Sockel
    colored(box(0.14, 0.34, 0.02, 0.22, 0.27, 0.505), C(0x6b4630)), // Tuer
  ]);
  const roofs = [];
  for (const s of [-1, 1]) roofs.push(colored(new THREE.BoxGeometry(0.8, 0.055, 1.14).rotateZ(-s * 0.806).translate(s * 0.27, 1.27, 0), aoShade(0.95, 1.5, 0.82, 1.05)));
  roofs.push(colored(box(0.1, 0.42, 0.09, 0.24, 1.5, -0.22), C(0xc9b8ac)));
  const win = [], sill = [];
  for (const y of [0.33, 0.73]) for (const u of [-0.28, 0.02, 0.32]) for (const s of [-1, 1]) {
    win.push(colored(box(0.015, 0.17, 0.11, s * 0.503, y, u), C(0xffffff))); sill.push(colored(box(0.012, 0.2, 0.135, s * 0.5, y, u), C(0xffffff)));
    if (!(y < 0.5 && s > 0 && u > 0)) { win.push(colored(box(0.11, 0.17, 0.015, u, y, s * 0.503), C(0xffffff))); sill.push(colored(box(0.135, 0.2, 0.012, u, y, s * 0.5), C(0xffffff))); }
  }
  walls.sill = null;
  return {
    walls: mergeColored([walls, ...sill.map((g) => g)]), roof: mergeColored(roofs), win: mergeColored(win),
    low: mergeColored([colored(box(1, 1, 1, 0, 0.5, 0), aoShade(0, 0.8, 0.68, 0.96)), colored(gable, C(0xf4f4f4))]), // Fernstufe ohne Fensterrahmen
    tower: colored(new THREE.BoxGeometry(5, 26, 5).translate(0, 13, 0), aoShade(0, 14, 0.75, 1)),
    spire: colored(new THREE.ConeGeometry(3.9, 14, 4).rotateY(Math.PI / 4).translate(0, 33, 0), C(0xffffff)),
  };
}

export class Terrain {
  constructor(world) {
    this.world = world;
    this.chunks = new Map();
    this.group = frozen(new THREE.Group());
    world.scene.add(this.group);
    const Q = (this.q = world.q);
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.mat.defines = Q.lite ? { LITE: 1 } : {};
    // Felder im Shader: saubere Kanten, Saatreihen, Feldraine. aField = Anteil Feld am Boden.
    this.mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aField; varying vec3 vWP; varying float vField;\n#ifdef TUBE\nattribute vec4 aTube; varying vec4 vTube;\n#endif')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vField = aField;\n#ifdef TUBE\nvTube = aTube;\n#endif');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vWP; varying float vField;
#ifdef TUBE
varying vec4 vTube;
#endif
uniform sampler2D uLand; uniform vec2 uOrg; uniform float uKnown; float water = 0.0;
float th(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float tn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(th(i), th(i+vec2(1,0)), f.x), mix(th(i+vec2(0,1)), th(i+vec2(1,1)), f.x), f.y); }
vec3 fieldCol(vec2 p){
  vec2 reg = floor(p / 1800.0);
  float a = th(reg + 7.3) * 3.14159, ca = cos(a), sa = sin(a);
  vec2 q = vec2(p.x*ca - p.y*sa, p.x*sa + p.y*ca), sz = vec2(210.0, 90.0 + 50.0 * th(reg + 3.1));
  vec2 c = floor(q / sz), l = (fract(q / sz)) * sz;
  float h = th(c + reg * 17.0);
  vec3 col = h < 0.30 ? ${glsl(0x7f9e48)} : h < 0.48 ? ${glsl(0x92aa50)} : h < 0.64 ? ${glsl(0x8f6d4b)} : h < 0.76 ? ${glsl(0x7d5d3f)} : h < 0.86 ? ${glsl(0x6c9040)} : h < 0.94 ? ${glsl(0x97775a)} : ${glsl(0xa58660)};
  if (h > 0.48 && (h < 0.76 || h > 0.86)) { // Saatreihen und Fahrgassen
    float w = fwidth(l.y);
    float row = 0.5 + 0.5 * sin(l.y * 5.2), tram = 1.0 - smoothstep(0.25, 0.45, min(abs(mod(l.y, 18.0) - 8.0), abs(mod(l.y, 18.0) - 10.0)));
    col *= 1.0 - 0.13 * row * (1.0 - smoothstep(0.15, 0.6, w)) - 0.2 * tram * (1.0 - smoothstep(0.4, 1.6, w));
  }
  float e = min(min(l.x, sz.x - l.x), min(l.y, sz.y - l.y));
  return mix(${glsl(0x6d8a40)}, col, smoothstep(1.2, 2.6, e));
}
// Acker aus OSM: v = Kartenwert, darin steckt die Richtung der Reihen
vec3 soil(vec2 p, float v){
  float id = floor(v * 255.0 + 0.5), a = (id - 180.0) / 75.0 * 3.14159, y = -p.x * sin(a) + p.y * cos(a), h = th(vec2(id, 3.7)), w = fwidth(p.x) + fwidth(p.y);
  vec3 col = h < 0.3 ? ${glsl(0x8a6544)} : h < 0.6 ? ${glsl(0x755438)} : h < 0.85 ? ${glsl(0x97775a)} : ${glsl(0xa3825a)};
#ifdef LITE
  return col * (0.9 - 0.2 * (0.5 + 0.5 * sin(y * 5.2) - 0.5) * (1.0 - smoothstep(0.15, 0.6, w)));
#endif
  float row = 0.5 + 0.5 * sin(y * 5.2), tram = 1.0 - smoothstep(0.25, 0.45, min(abs(mod(y, 18.0) - 8.0), abs(mod(y, 18.0) - 10.0)));
  return col * (1.0 - 0.2 * row * (1.0 - smoothstep(0.15, 0.6, w)) - 0.18 * tram * (1.0 - smoothstep(0.4, 1.6, w)));
}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
#ifdef TUBE
if ((abs(vTube.x) < 1.0 && vTube.y > -1.0 && vTube.y < 7.6) || (abs(vTube.z) < 1.0 && vTube.w > -1.0 && vTube.w < 7.6)) discard; // Tunnelroehre
#endif
{ float fm = smoothstep(0.35, 0.65, vField);
  if (uKnown < 0.5) diffuseColor.rgb = mix(diffuseColor.rgb, fieldCol(vWP.xz), fm);
  else {
    vec3 L = texture2D(uLand, (vWP.xz - uOrg) / ${CHUNK}.0).rgb;
    water = smoothstep(0.66, 0.84, L.r) * fm;
    float wood = 1.0 - smoothstep(0.1, 0.2, abs(L.g - 0.5));
    diffuseColor.rgb = mix(diffuseColor.rgb, ${glsl(0x8f8b83)}, smoothstep(0.3, 0.42, L.r) * fm);
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(L.g > 0.9 ? ${glsl(0x7d9c4a)} : ${glsl(0x6f9a3e)}, ${glsl(0x43592c)}, wood), smoothstep(0.2, 0.35, L.g) * fm);
    diffuseColor.rgb = mix(diffuseColor.rgb, soil(vWP.xz, L.b), smoothstep(0.35, 0.6, L.b) * fm);
  }
#ifdef LITE
  float n = 0.27 + tn(vWP.xz / 11.0) * 0.46;
#else
  float n = tn(vWP.xz / 38.0) * 0.55 + tn(vWP.xz / 8.0) * 0.3 + tn(vWP.xz / 1.3) * 0.15;
#endif
  diffuseColor.rgb *= mix(vec3(0.84, 0.88, 0.9), vec3(1.14, 1.1, 1.0), n);
  diffuseColor.rgb = mix(diffuseColor.rgb, ${glsl(0x2f5a68)}, water); }`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
#if defined(USE_FOG) && defined(LITE)
totalEmissiveRadiance += fogColor * water * 0.3;
#elif defined(USE_FOG)
if (water > 0.0) { vec3 V = normalize(vFogW); float fr = 0.12 + 0.88 * pow(1.0 - clamp(-V.y, 0.0, 1.0), 4.0);
  totalEmissiveRadiance += hazeColor(vec3(V.x, abs(V.y) * 0.5 + 0.1 * (tn(vWP.xz * vec2(0.5, 1.3)) - 0.5), V.z)) * fr * water * 0.75; }
#endif`);
    };
    const flat = { vertexColors: true, flatShading: true };
    this.treeMat = new THREE.MeshLambertMaterial(flat);
    this.grassMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    // Normale zeigt auf beiden Seiten nach oben
    this.grassMat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'); };
    this.hi = Q.hi;
    this.firGeo = [firGeometry(false), firGeometry(this.hi)];
    this.leafGeo = [leafGeometry(false), leafGeometry(this.hi)];
    this.bushGeo = bushGeometry(); this.tuftGeo = tuftGeometry();
    this.houseGeo = houseGeometry();
    this.houseMat = new THREE.MeshLambertMaterial(flat);
    const night = this.world.pal.stars > 0, dusk = this.world.pal.headlight > 0;
    this.winMat = new THREE.MeshLambertMaterial({ vertexColors: true, color: dusk ? 0xffffff : 0x3b4a5a, emissive: dusk ? 0xffb050 : 0x000000, emissiveIntensity: night ? 1.0 : 0.55 });
    this.roofMat = new THREE.MeshLambertMaterial({ ...flat, color: 0xa9492f });
    this.spireMat = new THREE.MeshLambertMaterial({ ...flat, color: 0x4d7d6c });
    this.whiteMat = new THREE.MeshLambertMaterial({ ...flat, color: 0xf0ebe0 });
    this.turbMat = new THREE.MeshLambertMaterial({ color: 0xeef1f3 });
    this.rotors = [];
    this.requested = new Set();
    this.turbineGeo = {
      tower: new THREE.CylinderGeometry(1.2, 2.6, 100, 14).translate(0, 50, 0),
      nacelle: new THREE.BoxGeometry(3, 3, 9),
      blade: (() => { const g = new THREE.BoxGeometry(2.6, 46, 0.6, 1, 4).translate(0, 23, 0), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const f = p.getY(i) / 46; p.setX(i, (p.getX(i) + 0.5) * (1 - 0.8 * f)); p.setZ(i, p.getZ(i) * (1 - 0.6 * f)); } g.computeVertexNormals(); return g; })(),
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

  // Bodenfarbe je Eckpunkt; Rueckgabe = Feldanteil
  _colorAt(x, z, h, ny, w, out, known) {
    if (this.world.city) { // zwischen den Haeusern: Pflaster und Hinterhofgruen, sonst Wiese
      if (!this.world.city.builtUp(x, z)) { out.copy(EMBANK); return 1; }
      const g = fbm(x / 45 + 7, z / 45 - 3, 2);
      out.copy(PAVE).lerp(YARD, Math.min(1, Math.max(0, (g - 0.42) * 6)));
      return 1;
    }
    const alt = h + this.world.base, sm = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
    const forest = known ? 0 : Math.max(sm(0.535, 0.57, fbm(x / 900 + 31.7, z / 900 - 12.1, 4)), sm(1350, 1550, alt));
    const line = 1900 + fbm(x / 300, z / 300, 3) * 400;
    const rock = Math.max(sm(0.8, 0.68, ny), sm(line - 60, line + 60, alt)), snow = sm(line + 400, line + 600, alt), bank = sm(0.05, 0.5, w);
    out.copy(EMBANK).lerp(FOREST, forest * (1 - bank)).lerp(ROCK, rock * (1 - bank * 0.6)).lerp(SNOW, snow);
    return (1 - forest) * (1 - rock) * (1 - bank);
  }

  // Generator: eine Kachel in Schritten von gut einer Millisekunde
  * _build(cx, cz) {
    const x0 = cx * CHUNK, z0 = cz * CHUNK;
    const N = RES + 1, land = this.world.land, known = land.known?.(x0 + CHUNK / 2, z0 + CHUNK / 2) || false, map = known ? land.map(x0, z0, CHUNK) : null;
    yield;
    const H = new Float32Array(N * N), W = new Float32Array(N * N);
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) { const g = this.ground(x0 + i * STEP, z0 + j * STEP); H[j * N + i] = g.h; W[j * N + i] = g.w; }
      if (j % 4 === 3) yield;
    }
    const pos = new Float32Array(RES * RES * 6 * 3), col = new Float32Array(RES * RES * 6 * 3), fld = new Float32Array(RES * RES * 6);
    const VC = new Float32Array(N * N * 3), VF = new Float32Array(N * N), tmp = new THREE.Color();
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      if (!i && j % 8 === 7) yield;
      const k = j * N + i, i0 = Math.max(0, i - 1), i1 = Math.min(RES, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(RES, j + 1);
      const gx = (H[j * N + i1] - H[j * N + i0]) / ((i1 - i0) * STEP), gz = (H[j1 * N + i] - H[j0 * N + i]) / ((j1 - j0) * STEP);
      VF[k] = this._colorAt(x0 + i * STEP, z0 + j * STEP, H[k], 1 / Math.hypot(1, gx, gz), W[k], tmp, known);
      VC[k * 3] = tmp.r; VC[k * 3 + 1] = tmp.g; VC[k * 3 + 2] = tmp.b;
    }
    let o = 0;
    const vert = (i, j) => {
      const k = j * N + i;
      pos[o * 3] = x0 + i * STEP; pos[o * 3 + 1] = H[k]; pos[o * 3 + 2] = z0 + j * STEP;
      col[o * 3] = VC[k * 3]; col[o * 3 + 1] = VC[k * 3 + 1]; col[o * 3 + 2] = VC[k * 3 + 2];
      fld[o++] = VF[k];
    };
    // Tunnel, die diese Kachel schneiden: je Dreieck bis zu zwei Roehren [Querlage/Breite, Hoehe ueber Fahrbahn]
    const net = this.world.network, tubes = net.roads.filter((r) => r.tunnel && r.y && r.bbox.maxX > x0 - 30 && r.bbox.minX < x0 + CHUNK + 30 && r.bbox.maxZ > z0 - 30 && r.bbox.minZ < z0 + CHUNK + 30);
    const tube = tubes.length ? new Float32Array(RES * RES * 6 * 4).fill(9) : null;
    const cut = (o0) => {
      const mx = (pos[o0 * 3] + pos[o0 * 3 + 3] + pos[o0 * 3 + 6]) / 3, mz = (pos[o0 * 3 + 2] + pos[o0 * 3 + 5] + pos[o0 * 3 + 8]) / 3, best = new Map();
      net.forEachSeg(mx, mz, 32, (r, i) => {
        if (!r.tunnel || !r.y) return;
        const d = net._proj(r, i, mx, mz).d2, b = best.get(r);
        if (d < (r.hw + 14) ** 2 && (!b || d < b[1])) best.set(r, [i, d]);
      });
      [...best].sort((a, b) => a[1][1] - b[1][1]).slice(0, 2).forEach(([r, [i]], q) => {
        for (let k = o0; k < o0 + 3; k++) {
          const p = net._proj(r, i, pos[k * 3], pos[k * 3 + 2]);
          tube[k * 4 + q * 2] = p.lat / (r.hw + 0.65); tube[k * 4 + q * 2 + 1] = pos[k * 3 + 1] - lerp(r.y[i], r.y[i + 1], p.t);
        }
      });
    };
    const tri = (ia, ja, ib, jb, ic, jc) => { vert(ia, ja); vert(ib, jb); vert(ic, jc); if (tubes.length) cut(o - 3); };
    for (let j = 0; j < RES; j++) for (let i = 0; i < RES; i++) {
      if (!i && j % (tube ? 2 : 16) === 1) yield;
      if ((i + j) & 1) {
        tri(i, j, i, j + 1, i + 1, j); tri(i + 1, j, i, j + 1, i + 1, j + 1);
      } else {
        tri(i, j, i, j + 1, i + 1, j + 1); tri(i, j, i + 1, j + 1, i + 1, j);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    if (tube) g.setAttribute('aTube', new THREE.BufferAttribute(tube, 4));
    g.setAttribute('aField', new THREE.BufferAttribute(fld, 1));
    if (this.q.shadow) g.computeVertexNormals(); // der Boden ist flach schattiert, nur die Schatten brauchen Normalen
    g.computeBoundingSphere();
    yield;
    const mat = this.mat.clone(), org = new THREE.Vector2(x0, z0), tex = map?.tex || land.none;
    mat.onBeforeCompile = (sh) => { this.mat.onBeforeCompile(sh); sh.uniforms.uLand = { value: tex }; sh.uniforms.uOrg = { value: org }; sh.uniforms.uKnown = { value: known ? 1 : 0 }; };
    mat.defines = { ...this.mat.defines, ...(tube ? { TUBE: 1 } : {}) };
    if (map) mat.addEventListener('dispose', () => tex.dispose());
    const mesh = new THREE.Mesh(g, mat), city = this.world.city;
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = true;
    const grp = new THREE.Group();
    grp.add(mesh);

    // Baeume (Nadel + Laub) und Doerfer
    const rand = rng(Math.floor(hash2(cx, cz) * 1e9));
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), p = new THREE.Vector3();
    const firs = [], leafs = [];
    const TS = 22;
    // Kein Bewuchs, wo die Tunnelroehre dicht unter oder ueber dem Boden liegt
    const inTube = (x, z, h) => {
      let hit = false;
      if (tubes.length) net.forEachSeg(x, z, 24, (r, i) => {
        if (hit || !r.tunnel || !r.y) return;
        const p = net._proj(r, i, x, z);
        hit = p.d2 < (r.hw + 4) ** 2 && h - lerp(r.y[i], r.y[i + 1], p.t) < 9;
      });
      return hit;
    };
    const addTree = (x, z, list, s, col, maxW = 0.02) => {
      const gr = this.ground(x, z);
      if (gr.w > maxW || inTube(x, z, gr.h)) return;
      if (gr.h + this.world.base > (list === firs ? 2050 : 1500)) return;
      q.setFromEuler(e.set(0, rand() * 6.28, 0));
      m4.compose(p.set(x, gr.h - 0.3, z), q, sc.set(s, s * (0.8 + rand() * 0.5), s));
      list.push([m4.clone(), col]);
    };
    if (city) { // Parkbaeume und einzeln kartierte Strassenbaeume
      const leaf = () => new THREE.Color().setHSL(0.2 + rand() * 0.09, 0.44, 0.29 + rand() * 0.09);
      const clear = (x, z, pad) => { let ok = !city.inBuilding(x, z); if (ok) net.forEachSeg(x, z, 14, (r, i) => { if (ok && !r.tunnel && net._proj(r, i, x, z).d2 < (r.hw + pad) ** 2) ok = false; }); return ok; };
      if (map) for (let tz = 0; tz < CHUNK; tz += 15) for (let tx = 0; tx < CHUNK; tx += 15) {
        if (!tx && tz % 60 === 0) yield;
        const x = x0 + tx + rand() * 15, z = z0 + tz + rand() * 15, r = rand(), a = map.at(x, z);
        if (r < (a === 'wood' ? 0.85 : a === 'park' ? 0.33 : 0) && clear(x, z, 4)) addTree(x, z, leafs, 0.8 + rand() * 0.7, leaf(), 2);
      }
      for (let i = Math.floor(x0 / 64); i < (x0 + CHUNK) / 64; i++) for (let j = Math.floor(z0 / 64); j < (z0 + CHUNK) / 64; j++)
        for (const [x, z] of city.trees.get(i + ',' + j) || []) if (clear(x, z, 0.8)) addTree(x, z, leafs, 0.65 + rand() * 0.35, leaf(), 2);
    }
    yield;
    if (!city) for (let tz = 0; tz < CHUNK; tz += TS) for (let tx = 0; tx < CHUNK; tx += TS) {
      if (!tx && tz % (TS * 4) === 0) yield;
      const x = x0 + tx + rand() * TS, z = z0 + tz + rand() * TS;
      const a = map?.at(x, z), forest = known ? (a === 'wood' ? 0.6 : 0) : fbm(x / 900 + 31.7, z / 900 - 12.1, 4);
      const pr = known ? { wood: 0.85, park: 0.25, wohnen: 0.12, wiese: 0.012 }[a] ?? (a ? 0 : 0.03) : forest > 0.56 ? 0.85 : forest > 0.5 ? 0.25 : 0.03;
      if (rand() > pr) continue;
      const mix = fbm(x / 400 - 7.3, z / 400 + 3.1, 2);
      const leafy = forest < 0.56 ? rand() < 0.85 : rand() < mix - 0.15;
      if (leafy) addTree(x, z, leafs, 0.7 + rand() * 0.7, new THREE.Color().setHSL(0.18 + rand() * 0.1, 0.46, 0.3 + rand() * 0.1));
      else addTree(x, z, firs, 0.7 + rand() * 0.9, new THREE.Color().setHSL(0.29 + rand() * 0.08, 0.32, 0.2 + rand() * 0.07));
    }

    // Buesche an der Boeschung, Grasbueschel im Nahbereich (Hoehe aus dem Raster, daher billig)
    const bushes = [], tufts = [];
    const cell = (x, z) => {
      const u = (x - x0) / STEP, v = (z - z0) / STEP, i = Math.min(RES - 1, u | 0), j = Math.min(RES - 1, v | 0), a = u - i, b = v - j, k = j * N + i;
      const f = (A) => lerp(lerp(A[k], A[k + 1], a), lerp(A[k + N], A[k + N + 1], a), b);
      return [f(H), f(W)];
    };
    yield;
    if (!city) for (let k = 0; k < 7000; k++) {
      if (!this.hi && k % 40) continue; // Gras nur ab Stufe mittel
      if (k % 1000 === 0) yield;
      const x = x0 + rand() * CHUNK, z = z0 + rand() * CHUNK, [h, w] = cell(x, z);
      if (w < 0.03 || w > 0.93 || h + this.world.base > 1900) continue;
      const bush = k % 40 === 0;
      if ((bush ? w > 0.45 : w < 0.2) || inTube(x, z, h)) continue;
      const s = bush ? 0.6 + rand() * 0.9 : 0.55 + rand() * 0.7;
      m4.compose(p.set(x, h - 0.05, z), q.setFromEuler(e.set(0, rand() * 6.28, 0)), sc.set(s, s, s));
      (bush ? bushes : tufts).push([m4.clone(), new THREE.Color().setHSL(0.18 + rand() * 0.09, bush ? 0.5 : 0.46, bush ? 0.31 + rand() * 0.08 : 0.25 + rand() * 0.07)]);
    }

    const houses = [], homes = [];
    let church = null;
    // Haeuser nur in Wohngebieten der Karte, zwei Etagen
    if (!city && map) for (let k = 0; k < 500 && houses.length < this.q.houses; k++) {
      if (k % 100 === 99) yield;
      const x = x0 + rand() * CHUNK, z = z0 + rand() * CHUNK;
      if (map.at(x, z) !== 'wohnen' || houses.some((h) => (h.x - x) ** 2 + (h.z - z) ** 2 < 19 * 19)) continue;
      let ok = true; net.forEachSeg(x, z, 45, (r, i) => { if (ok && net._proj(r, i, x, z).d2 < (r.hw + 22) ** 2) ok = false; });
      if (ok) houses.push({ x, z, y: this.ground(x, z).h - 0.5, w: 7 + rand() * 4, d: 9 + rand() * 4, h: 6.2, yaw: hash2(Math.floor(x / 130), Math.floor(z / 130)) * 3.14 + (rand() < 0.4 ? Math.PI / 2 : 0) });
    }
    if (!city && !known && hash2(cx * 7 + 3, cz * 11 + 5) < 0.16) {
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

    const inst = (geo, mat, list, colorFn, cast = true) => {
      if (!list.length) return null;
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((it, k) => { im.setMatrixAt(k, it[0]); im.setColorAt(k, colorFn ? colorFn(k) : it[1]); });
      im.computeBoundingSphere();
      im.castShadow = cast; im.receiveShadow = true;
      grp.add(im);
      return im;
    };
    yield;
    const trees = [];
    for (const [geo, list] of [[this.firGeo, firs], [this.leafGeo, leafs]]) {
      const im = inst(geo[0], this.treeMat, list); yield;
      if (im) { im.userData.lod = geo; trees.push(im); }
    }
    const near = [this.hi && inst(this.tuftGeo, this.grassMat, tufts, null, false), inst(this.bushGeo, this.treeMat, bushes)].filter(Boolean);
    if (houses.length) {
      const hm = houses.map((h) => {
        q.setFromEuler(e.set(0, h.yaw, 0));
        return [new THREE.Matrix4().compose(p.set(h.x, h.y, h.z), q, sc.set(h.w, h.h, h.d))];
      });
      const w = inst(this.houseGeo.low, this.houseMat, hm, () => WALLS[Math.floor(rand() * WALLS.length)]); w.userData.lod = [this.houseGeo.low, this.houseGeo.walls]; homes.push(w);
      inst(this.houseGeo.roof, this.houseMat, hm, () => ROOFS[Math.floor(rand() * ROOFS.length)]);
      const f = inst(this.houseGeo.win, this.winMat, hm, () => tmp.setScalar(rand() < 0.75 ? 1 : 0.35), false); f.userData.far = this.q.lite ? 1 : 2; homes.push(f);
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
      t.traverse((m) => { m.castShadow = m.receiveShadow = true; });
      grp.add(t);
    }

    // Windrad
    const rotors = [];
    if (!city && hash2(cx * 3 + 1, cz * 5 + 2) < 0.12) {
      const x = x0 + 100 + rand() * 300, z = z0 + 100 + rand() * 300;
      const gr = this.ground(x, z);
      let nearRoad = false;
      this.world.network.forEachSeg(x, z, 150, () => { nearRoad = true; });
      const forest = known ? (/wood|wohnen|water|pflaster/.test(map?.at(x, z)) ? 1 : 0) : fbm(x / 900 + 31.7, z / 900 - 12.1, 4);
      if (!nearRoad && forest < 0.5 && gr.h + this.world.base < 1300) {
        const t = new THREE.Group();
        t.position.set(x, gr.h - 1, z);
        t.rotation.y = 0.6;
        t.add(new THREE.Mesh(this.turbineGeo.tower, this.turbMat));
        const nac = new THREE.Mesh(this.turbineGeo.nacelle, this.turbMat);
        nac.position.set(0, 100, 0);
        t.add(nac);
        const rotor = new THREE.Group();
        rotor.position.set(0, 100, -5);
        for (let k = 0; k < 3; k++) {
          const b = new THREE.Mesh(this.turbineGeo.blade, this.turbMat);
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
    return { grp, trees, near, homes, rotors, mesh };
  }

  _remove(k) {
    const c = this.chunks.get(k);
    if (!c) return;
    this.group.remove(c.grp);
    c.mesh.geometry.dispose(); c.mesh.material.dispose();
    c.grp.traverse((m) => { if (m.isInstancedMesh) m.dispose(); });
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
    this.want = null;
    const j = this.job?.w;
    if (j && !(j.cx * CHUNK > bb.maxX || (j.cx + 1) * CHUNK < bb.minX || j.cz * CHUNK > bb.maxZ || (j.cz + 1) * CHUNK < bb.minZ)) j.again = true;
  }

  // ms = Zeitbudget; Rueckgabe: noch offene Kacheln
  update(px, pz, ms = 2) {
    const t0 = performance.now(), ccx = Math.floor(px / CHUNK), ccz = Math.floor(pz / CHUNK), R = this.q.radius;
    this.px = px; this.pz = pz;
    if (ccx !== this.ccx || ccz !== this.ccz) { this.ccx = ccx; this.ccz = ccz; this.look = 0; this.want = null; }
    do {
      if (!this.job) {
        if (!this.want) {
          this.want = [];
          for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
            const d = Math.hypot(dx, dz), cx = ccx + dx, cz = ccz + dz, k = this.key(cx, cz), c = this.chunks.get(k);
            if (d <= R + 0.5 && (!c || c.dirty)) this.want.push({ cx, cz, k, d: d + (c ? 0.6 : 0) });
          }
          this.want.sort((a, b) => a.d - b.d); this.retry = t0 + 300;
        }
        const i = this.want.findIndex((w) => this._elevReady(w.cx, w.cz));
        if (i < 0) { if (this.want.length && t0 > this.retry) this.want = null; break; }
        const w = this.want.splice(i, 1)[0], old = this.chunks.get(w.k);
        if (old) old.dirty = false; // wird es waehrend des Baus erneut ungueltig, folgt ein weiterer Bau
        this.job = { w, run: this._build(w.cx, w.cz) };
      }
      const n = this.job.run.next();
      if (n.done) {
        const { w } = this.job, res = n.value;
        this.job = null; this._remove(w.k);
        res.cx = w.cx; res.cz = w.cz; res.dirty = w.again;
        this.chunks.set(w.k, res); this.group.add(res.grp); this.rotors.push(...res.rotors);
        this.look = 0; if (w.again) this.want = null;
      }
    } while (performance.now() - t0 < ms);
    if (!((this.look = (this.look || 0) - 1) > 0)) { this.look = 15; this._lod(px, pz, ccx, ccz); }
    return (this.want?.length || 0) + (this.job ? 1 : 0);
  }

  // weit entfernte Kacheln entfernen, Baeume nur nah anzeigen, Detailstufen
  _lod(px, pz, ccx, ccz) {
    const { radius, trees } = this.q, T = Math.max(1, trees * (this.world.near ?? 1)) + 0.5;
    for (const [k, c] of this.chunks) {
      const d = Math.hypot(c.cx - ccx, c.cz - ccz);
      if (d > radius + 2) { this._remove(k); continue; }
      c.grp.visible = d <= radius + 0.5;
      const e = Math.max(Math.abs(c.cx + 0.5 - px / CHUNK), Math.abs(c.cz + 0.5 - pz / CHUNK)), close = e < 1.1;
      for (const t of c.trees) { t.visible = d <= T; t.geometry = t.userData.lod[close ? 1 : 0]; t.castShadow = close; }
      for (const t of c.near) t.visible = close;
      for (const t of c.homes) if (t.userData.lod) t.geometry = t.userData.lod[e < 0.8 ? 1 : 0]; else t.visible = e < t.userData.far + 0.1;
    }
  }

  animate(dt) {
    for (const r of this.rotors) { r.rotation.z += dt * r.userData.speed; if (Math.hypot(r.matrixWorld.elements[12] - this.px, r.matrixWorld.elements[14] - this.pz) < 2000) THREE.Object3D.prototype.updateMatrixWorld.call(r, true); }
  }
}
