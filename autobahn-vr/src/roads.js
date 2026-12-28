// Strassennetz: OSM-Ways -> geglaettete, befahrbare Fahrbahnen mit Hoehen, Leitplanken, Bruecken, Tunneln.
import * as THREE from 'three';
import { clamp, segProject, lerp, frozen } from './util.js';
import { solveHeights } from './grade.js';
import { alignRoads, trimRoads, hwAt, laneLat } from './lanes.js';

const STEP = 6, STEP_CITY = 5; // Meter zwischen Stuetzpunkten
const CELL = 32;
// Stadtstrassen: [Rang, Spurbreite, Fahrstreifen, Tempo km/h]
const STREET = { trunk: [5, 3.4, 4, 60], primary: [4, 3.3, 2, 50], secondary: [3, 3.2, 2, 50], tertiary: [2, 3.1, 2, 50], unclassified: [1, 2.8, 2, 30], residential: [1, 2.8, 2, 30], living_street: [0, 2.6, 2, 15] };
const WALK = 3.6; // Gehweg samt Parkstreifen
const WALK_Y = -0.08; // Gehwege liegen knapp unter der Fahrbahn, damit querende Strassen sie verdecken
const LANE = 3.5;
const RAIL = [[0.44, 0.0], [0.5, 0.075], [0.58, 0.075], [0.63, 0.015], [0.68, 0.075], [0.76, 0.075], [0.82, 0.0]]; // [Hoehe, Tiefe]

export function makeRoadMaterial(lite = false) {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  if (lite) mat.defines = { LITE: 1 };
  mat.userData.uniforms = { uGlow: { value: 0 } };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uGlow = mat.userData.uniforms.uGlow;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aUV;\nattribute vec4 aRoad;\nvarying vec2 vRUV;\nvarying vec4 vRoad;\nvarying vec2 vRW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRUV = aUV; vRoad = aRoad; vRW = position.xz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vRUV;
varying vec4 vRoad;
varying vec2 vRW;
uniform float uGlow;
float rhash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
float rnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(rhash(i), rhash(i+vec2(1,0)), f.x), mix(rhash(i+vec2(0,1)), rhash(i+vec2(1,1)), f.x), f.y); }
// Asphalt in drei Groessen: gibt dem Auge auch in der Mitte der Fahrbahn Halt (Tempogefuehl)
float roadGrain(float u, float v){ float w = fwidth(v);
#ifdef LITE
  return 0.45 + 0.75 * (mix(rnoise(vec2(u * 2.4, v * 1.1)), 0.5, smoothstep(0.25, 0.9, w)) - 0.5);
#else
  return 0.45 * rnoise(vec2(u * 0.9, v * 0.12))
    + 0.75 * mix(rnoise(vec2(u * 2.4, v * 1.1)), 0.5, smoothstep(0.25, 0.9, w))
    + 0.5 * mix(rnoise(vec2(u * 11.0, v * 7.0)), 0.5, smoothstep(0.03, 0.12, w)) - 0.35;
#endif
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float lineMask = 0.0, lampPool = 0.0;
{
  float kind = vRoad.w;
  float u = vRUV.x, v = vRUV.y;
  if (kind < 1.5) {
    float lanes = vRoad.x, lm = vRoad.y, side = abs(vRoad.z); // lanes gebrochen: Spur laeuft gerade aus; side 1/3: rechte/linke Randlinie offen
    float aa = fwidth(u) * 0.8 + 0.002;
    float av = fwidth(v) * 0.8 + 0.002;
    float rEdge = lm + lanes * ${LANE.toFixed(1)};
    float block = smoothstep(-av, av, 6.0 - mod(v, 12.0)) * smoothstep(-av, av, mod(v, 12.0)); // Blockmarkierung an Ein- und Ausfahrten
    lineMask = max(lineMask, (side > 2.5 ? block : 1.0) * (1.0 - smoothstep(0.15 - aa, 0.15 + aa, abs(u - (lm - 0.15)))));
    lineMask = max(lineMask, (side < 1.5 ? block : 1.0) * (1.0 - smoothstep(0.15 - aa, 0.15 + aa, abs(u - (rEdge + 0.15)))));
    float dash = smoothstep(-av, av, 6.0 - mod(v, 18.0)) * smoothstep(-av, av, mod(v, 18.0));
    for (int k = 1; k < 8; k++) {
      if (float(k) > lanes - 0.4) break;
      float uc = lm + float(k) * ${LANE.toFixed(1)};
      float d = abs(u - uc);
      bool center = kind > 0.5 && abs(float(k) - lanes * 0.5) < 0.1;
      float w = center ? 0.12 : 0.075;
      float m = 1.0 - smoothstep(w - aa, w + aa, d);
      lineMask = max(lineMask, center ? m : m * dash);
    }
    float laneF = fract((u - lm) / ${LANE.toFixed(1)});
    float track = smoothstep(0.08, 0.0, abs(laneF - 0.27)) + smoothstep(0.08, 0.0, abs(laneF - 0.73));
    float n = roadGrain(u, v);
    vec3 asph = vec3(0.185, 0.19, 0.21) * (0.84 + 0.26 * n) * (1.0 - 0.12 * track);
    if (u < lm - 0.3 || u > rEdge + 0.3) asph *= 1.12;
    // Quernaehte und ausgebesserte Stellen
    float cell = floor(v / 24.0), jv = abs(mod(v, 24.0) - 4.0 - 14.0 * rhash(vec2(cell, 3.0)));
    asph *= 1.0 - 0.38 * (1.0 - smoothstep(0.035, 0.035 + av, jv)) * min(1.0, 0.12 / av);
    vec2 pc = vec2(floor((u - lm) / ${LANE.toFixed(1)}), floor(v / 37.0)); float ph = rhash(pc + 11.0);
    if (ph > 0.84) { float pl = mod(v, 37.0) - 6.0, pe = min(min(pl, 5.0 + 22.0 * fract(ph * 91.0) - pl), min(laneF, 1.0 - laneF) * ${LANE.toFixed(1)} - 0.35);
      asph *= 1.0 - 0.17 * smoothstep(-av, av, pe); }
    diffuseColor.rgb = mix(asph, vec3(0.93, 0.93, 0.9), lineMask);
  } else if (kind > 4.7) {
    // Gehweg: Bordstein, Platten
    float au = fwidth(u) + 0.002;
    vec2 g = abs(fract(vRW / 0.9) - 0.5); float aw = fwidth(vRW.x) + fwidth(vRW.y);
    float joint = smoothstep(0.5 - 0.03 - aw, 0.5 - 0.02, max(g.x, g.y)) * (1.0 - smoothstep(0.08, 0.35, aw));
    diffuseColor.rgb = vec3(0.40, 0.385, 0.36) * (0.9 + 0.2 * rnoise(vRW * 0.7)) * (1.0 - 0.22 * joint);
    diffuseColor.rgb = mix(vec3(0.56, 0.55, 0.53), diffuseColor.rgb, smoothstep(0.16 - au, 0.16 + au, u));
    lampPool = 1.0;
  } else if (kind > 3.7) {
    // Stadtstrasse: Koernung in Weltkoordinaten, damit sich Kreuzungen nahtlos ueberdecken
    float W = abs(vRoad.z), L = abs(vRoad.x), lw = (W - 2.0 * vRoad.y) / L;
    float aa = fwidth(u) * 0.8 + 0.002, av = fwidth(v) * 0.8 + 0.002;
    vec3 asph = vec3(0.165, 0.168, 0.182) * (0.84 + 0.26 * roadGrain(vRW.x, vRW.y));
    float on = smoothstep(4.2, 4.3, kind);
    float dash = smoothstep(-av, av, 3.0 - mod(v, 9.0)) * smoothstep(-av, av, mod(v, 9.0));
    for (int k = 1; k < 8; k++) {
      if (float(k) > L - 0.5) break;
      bool mid = vRoad.x > 0.0 && abs(float(k) - L * 0.5) < 0.1 && L > 3.5;
      float m = 1.0 - smoothstep(0.06 - aa, 0.06 + aa, abs(abs(u - vRoad.y - float(k) * lw) - (mid ? 0.13 : 0.0)));
      lineMask = max(lineMask, mid ? m : m * dash);
    }
    lineMask *= on;
    diffuseColor.rgb = mix(asph, vec3(0.9, 0.9, 0.87), lineMask);
    lampPool = 1.0;
  } else if (kind > 2.5) {
    // Rennstrecke: x/z = Curb links/rechts, durchgezogene Randlinien, Gummiabrieb
    float W = vRoad.y * 2.0 + 3.0 * ${LANE.toFixed(1)}, e = min(u, W - u), k = u < W * 0.5 ? vRoad.x : vRoad.z;
    float aa = fwidth(u) * 0.8 + 0.002, av = fwidth(v) * 0.8 + 0.002;
    float n = roadGrain(u, v);
    float c = (u - W * 0.5) / (W * 0.5);
    vec3 asph = vec3(0.17, 0.17, 0.18) * (0.86 + 0.22 * n) * (1.0 - 0.22 * exp(-c * c * 5.0));
    lineMask = 1.0 - smoothstep(0.09 - aa, 0.09 + aa, abs(e - vRoad.y));
    vec3 col = mix(asph, vec3(0.93, 0.93, 0.9), lineMask);
    float m = mod(v, 3.0), st = smoothstep(-av, av, m) * (1.0 - smoothstep(1.5 - av, 1.5 + av, m));
    vec3 kc = mix(vec3(0.9), vec3(0.78, 0.05, 0.06), st);
    float on = step(0.5, k) * (1.0 - smoothstep(vRoad.y - 0.12 - aa, vRoad.y - 0.12 + aa, e));
    diffuseColor.rgb = mix(col, kc, on); lineMask *= 1.0 - on;
  } else {
    float n = rhash(floor(vec2(u * 2.0, v * 0.5)));
    diffuseColor.rgb = vec3(0.50, 0.485, 0.46) * (0.9 + 0.1 * n);
  }
}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += vec3(0.9, 0.92, 1.0) * lineMask * uGlow;
if (lampPool > 0.5) { // Strassenlaternen alle 32 m (Lichtkegel ohne echte Lichter)
  float d = (mod(vRUV.y, 32.0) - 16.0) / 13.0;
  totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.72, 0.42) * smoothstep(0.3, 0.8, uGlow) * (0.05 + 0.42 * exp(-d * d * 3.0));
}
if ((vRoad.w < 1.5 || (vRoad.w > 3.7 && vRoad.w < 4.7)) && vRoad.z < 0.0) { // Tunnel: warme Lichtinseln unter den Leuchten
  float pool = 0.65 + 0.35 * cos(vRUV.y * 0.5236);
  totalEmissiveRadiance += diffuseColor.rgb * vec3(0.95, 0.66, 0.38) * pool;
}
#if defined(USE_FOG) && !defined(LITE)
if (vRoad.w < 1.5 || vRoad.w > 2.5) { // streifendes Licht auf dem Asphalt
  vec3 V = normalize(vFogW); float fr = pow(1.0 - clamp(-V.y, 0.0, 1.0), 6.0);
  totalEmissiveRadiance += hazeColor(vec3(V.x, 0.02, V.z)) * fr * 0.16;
}
#endif`);
  };
  return mat;
}

// Curbs: innen in der Kurve, aussen am Kurvenausgang
function kerbs(r) {
  const n = r.n, L = new Float32Array(n), R = new Float32Array(n), k = new Float32Array(n);
  for (let i = 1; i < n - 1; i++) k[i] = (r.tx[i - 1] * r.tz[i + 1] - r.tz[i - 1] * r.tx[i + 1]) / (r.s[i + 1] - r.s[i - 1]);
  k[0] = k[1]; k[n - 1] = k[n - 2];
  for (let i = 0; i < n; i++) if (Math.abs(k[i]) > 1 / 210) {
    const inn = k[i] > 0 ? R : L, out = k[i] > 0 ? L : R;
    inn[i] = 1;
    if (i + 1 < n && Math.abs(k[i + 1]) <= 1 / 210) for (let j = Math.max(0, i - 2); j < Math.min(n, i + 7); j++) out[j] = 1;
  }
  return [L, R];
}

function chaikin(pts, iters, cut = 60) {
  let p = pts;
  for (let it = 0; it < iters; it++) {
    if (p.length < 3) return p;
    const out = [p[0]];
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i], b = p[i + 1];
      const segL = Math.hypot(b.x - a.x, b.z - a.z);
      // lange Geraden nicht zu stark anschneiden (max 60 m)
      const f = Math.min(0.25, cut / Math.max(segL, 1));
      if (i > 0) out.push({ x: lerp(a.x, b.x, f), z: lerp(a.z, b.z, f) });
      if (i < p.length - 2) out.push({ x: lerp(a.x, b.x, 1 - f), z: lerp(a.z, b.z, 1 - f) });
    }
    out.push(p[p.length - 1]);
    p = out;
  }
  return p;
}

function resample(pts, step) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  const L = cum[cum.length - 1];
  const n = Math.max(2, Math.ceil(L / step) + 1);
  const out = [];
  let j = 0;
  for (let k = 0; k < n; k++) {
    const s = (L * k) / (n - 1);
    while (j < pts.length - 2 && cum[j + 1] < s) j++;
    const seg = cum[j + 1] - cum[j] || 1;
    const t = Math.min(1, Math.max(0, (s - cum[j]) / seg));
    out.push({ x: lerp(pts[j].x, pts[j + 1].x, t), z: lerp(pts[j].z, pts[j + 1].z, t), s });
  }
  return { out, L };
}

const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const BLEND = 7; // m neben der Fahrbahn, auf denen Strassenhoehen ineinander uebergehen

// Autobahnrampen, die an eine normale Strasse stossen: das letzte Stueck wird selbst Strasse (el.mouth) und nimmt
// damit an der Kreuzungslogik teil (gemeinsame Oberflaeche, runde Ecken, keine Leitplanke in der Einmuendung).
const isStreet = (t, city) => { const c = String(t?.highway).replace('_link', ''); return c in STREET && (c !== 'trunk' || city || !/^(yes|1|-1)$/.test(t.oneway || '')); };
export function rampMouths(elements, net, city) {
  const on = new Set(), out = [];
  for (const el of elements) if (el.nodes && isStreet(el.tags, city)) for (const id of el.nodes) on.add(id);
  // Umfeld der Auffahrt (zwei Strassenstuecke weit) ist Landstrasse ohne Gehweg, sofern OSM keinen kennt
  let at = new Set();
  for (const el of elements) if (el.nodes && /^motorway_link$/.test(el.tags?.highway)) for (const id of el.nodes) at.add(id);
  const rural = new Set();
  if (city) for (let h = 0; h < 2; h++) {
    const next = new Set();
    for (const el of elements) if (el.nodes && !rural.has(el) && /^(trunk|primary|secondary|tertiary|unclassified)/.test(el.tags?.highway) && !/yes|both|left|right/.test(el.tags.sidewalk || '') && el.nodes.some((id) => at.has(id))) { rural.add(el); for (const id of el.nodes) next.add(id); }
    at = next;
  }
  elements = elements.map((el) => (rural.has(el) ? { ...el, rural: true } : el));
  const hit = (id) => on.has(id) || (net.nodeOcc.get(id) || []).some((o) => o.road.kind === 'street' && !o.road.mouth);
  for (const el of elements) {
    const hw = el.tags?.highway, N = el.nodes?.length;
    if (!/^(motorway|trunk)_link$/.test(hw) || (hw === 'trunk_link' && city) || !el.geometry || el.geometry.some((g) => !g) || net.byId.has(el.id)) { out.push(el); continue; }
    const g = el.geometry, k = Math.cos(g[0].lat * 0.0174533) * 111320, cum = [0];
    for (let i = 1; i < N; i++) cum.push(cum[i - 1] + Math.hypot((g[i].lon - g[i - 1].lon) * k, (g[i].lat - g[i - 1].lat) * 111320));
    const L = cum[N - 1], a = hit(el.nodes[0]), b = hit(el.nodes[N - 1]), KEEP = 38;
    if (!a && !b && !el.nodes.some(hit)) { out.push(el); continue; }
    const cuts = []; // Trennstellen als Laenge
    if (L > 90 && !el.nodes.slice(1, -1).some(hit)) { if (a) cuts.push(KEEP); if (b) cuts.push(L - KEEP); }
    if (!cuts.length) { out.push({ ...el, mouth: true }); continue; }
    let nodes = [el.nodes[0]], geo = [g[0]], part = 0, c = 0;
    const flush = (mouth) => { out.push({ ...el, id: part ? el.id + part * 0.25 : el.id, nodes, geometry: geo, mouth }); part++; };
    for (let i = 1; i < N; i++) {
      while (c < cuts.length && cuts[c] < cum[i]) {
        const t = (cuts[c] - cum[i - 1]) / (cum[i] - cum[i - 1]), id = `r${el.id}_${c}`, p = { lat: lerp(g[i - 1].lat, g[i].lat, t), lon: lerp(g[i - 1].lon, g[i].lon, t) };
        nodes.push(id); geo.push(p); flush(a ? c === 0 : false); nodes = [id]; geo = [p]; c++;
      }
      nodes.push(el.nodes[i]); geo.push(g[i]);
    }
    flush(b);
  }
  return out;
}

export class Road {
  // shared: Knoten, an denen weitere Strassen haengen (Stadt) -> bekommen einen eigenen Stuetzpunkt
  // city: Kreuzungslogik an; town: Stadtmodus (Gehwege, breite Hauptstrassen)
  constructor(el, proj, city = false, shared = null, town = city) {
    const t = el.tags || {};
    this.id = el.id;
    this.tags = t;
    const hw = t.highway;
    this.kind = hw === 'motorway' || hw === 'trunk' || hw === 'raceway' ? hw : 'link';
    const cls = String(hw).replace('_link', ''), st = el.mouth ? [5, LANE, 1, 60] : city && cls !== 'motorway' && (town || isStreet(t, false)) ? STREET[cls] || STREET.residential : null;
    this.mouth = !!el.mouth;
    const rural = !town || el.rural || parseInt(t.maxspeed, 10) > 60; // Landstrasse: kein Gehweg, zwei Spuren, wenn nichts anderes eingetragen ist
    if (st) { this.kind = 'street'; this.rank = st[0]; }
    this.laneW = st ? st[1] : LANE;
    let oneway = t.oneway === 'yes' || (st && t.junction === 'roundabout') || t.oneway === '1' || t.oneway === '-1' ||
      ((hw === 'motorway' || hw === 'motorway_link') && t.oneway !== 'no');
    let geom = el.geometry.map((g) => proj.toLocal(g.lat, g.lon));
    let nodes = el.nodes.slice();
    if (t.oneway === '-1') { geom.reverse(); nodes.reverse(); }
    this.oneway = oneway;
    this.nodes = nodes;
    this.bridge = !!t.bridge && t.bridge !== 'no';
    this.tunnel = !!t.tunnel && t.tunnel !== 'no' && t.tunnel !== 'building_passage';
    this.layer = parseInt(t.layer || '0', 10) || 0;
    let lanes = parseInt(t.lanes || '', 10);
    if (!lanes || lanes < 1) lanes = this.kind === 'link' || (st && (/_link/.test(hw) || (oneway && st[0] < 3))) ? 1 : oneway || !st || rural ? 2 : st[2];
    if (!oneway && lanes < 2) lanes = 2;
    this.lanes = Math.min(lanes, 7);
    this.lm = this.kind === 'link' ? 0.6 : 0.9;
    this.rm = this.kind === 'motorway' && oneway ? 2.8 : 0.8;
    if (this.kind === 'raceway') this.lm = this.rm = 1.15; // Platz fuer Curbs
    if (st) { this.lm = this.rm = 0.45; if (this.lanes === 1) this.laneW = el.mouth ? 4.0 : 3.8; }
    this.width = this.lm + this.lanes * this.laneW + this.rm;
    this.hw = this.width / 2;
    this.ref = t.ref || '';
    this.name = t.name || '';
    this.walk = st && !rural && !this.tunnel && st[0] < 5 ? (this.bridge ? 1.8 : WALK) : 0;
    this.ew = this.hw + this.walk; // befahrbarer Rand samt Gehweg
    this.maxspeed = (parseInt(t.maxspeed || '', 10) || 0) * (/mph/.test(t.maxspeed) ? 1.609 : 1) || null;
    this.limit = this.maxspeed || (st ? st[3] : 100); // km/h

    // Geometrie glaetten und gleichmaessig abtasten
    const origCum = [0];
    for (let i = 1; i < geom.length; i++) origCum.push(origCum[i - 1] + Math.hypot(geom[i].x - geom[i - 1].x, geom[i].z - geom[i - 1].z));
    const Lo = origCum[origCum.length - 1] || 1;
    const sm = st ? chaikin(geom, 2, 5) : chaikin(geom, this.kind === 'link' ? 2 : 3);
    const { out, L } = resample(sm, city ? STEP_CITY : STEP);
    const n = (this.n = out.length);
    if (city) this._snapNodes(nodes, geom, sm, out, shared);
    this.length = L;
    this.x = new Float32Array(n);
    this.z = new Float32Array(n);
    this.y = null;
    this.s = new Float32Array(n);
    this.tx = new Float32Array(n);
    this.tz = new Float32Array(n);
    for (let i = 0; i < n; i++) { this.x[i] = out[i].x; this.z[i] = out[i].z; this.s[i] = out[i].s; }
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      let dx = this.x[b] - this.x[a], dz = this.z[b] - this.z[a];
      const l = Math.hypot(dx, dz) || 1;
      this.tx[i] = dx / l; this.tz[i] = dz / l;
    }
    this.origDense = new Int32Array(nodes.length);
    for (let k = 0; k < nodes.length; k++) {
      this.origDense[k] = this.snap?.get(k) ?? Math.min(n - 1, Math.max(0, Math.round(((origCum[k] / Lo) * L) / (L / (n - 1)))));
    }
    this.origGeom = geom;
    this.guardL = new Uint8Array(n);
    this.guardR = new Uint8Array(n);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < n; i++) {
      minX = Math.min(minX, this.x[i]); maxX = Math.max(maxX, this.x[i]);
      minZ = Math.min(minZ, this.z[i]); maxZ = Math.max(maxZ, this.z[i]);
    }
    this.bbox = { minX, maxX, minZ, maxZ };
  }

  // Stuetzpunkte genau auf Kreuzungsknoten schieben, damit beide Strassen dort dieselbe Hoehe haben
  _snapNodes(nodes, geom, line, out, shared) {
    this.snap = new Map([[0, 0], [nodes.length - 1, out.length - 1]]);
    const cum = [0];
    for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + Math.hypot(line[i].x - line[i - 1].x, line[i].z - line[i - 1].z));
    let from = 0, last = 0;
    for (let k = 1; k < nodes.length - 1; k++) {
      if (!shared?.has(nodes[k])) continue;
      let bd = Infinity, bs = 0, bi = from, bp = null;
      for (let i = from; i < line.length - 1; i++) {
        const p = segProject(geom[k].x, geom[k].z, line[i].x, line[i].z, line[i + 1].x, line[i + 1].z);
        if (p.d2 < bd) { bd = p.d2; bs = lerp(cum[i], cum[i + 1], p.t); bi = i; bp = { x: lerp(line[i].x, line[i + 1].x, p.t), z: lerp(line[i].z, line[i + 1].z, p.t), s: bs }; }
        else if (bd < 9 && p.d2 > 900) break;
      }
      let j = 1;
      while (j < out.length - 2 && Math.abs(out[j + 1].s - bs) < Math.abs(out[j].s - bs)) j++;
      if (j <= last) j = last + 1;
      if (j > out.length - 2 || bs - out[j - 1].s < 0.8 || out[j + 1].s - bs < 0.8) continue;
      out[j] = bp; last = j; from = bi; this.snap.set(k, j);
    }
  }

  // Lateraler Versatz (rechts +) einer Fahrspur-Mitte. lane 0 = ganz rechts.
  laneOffset(lane, i = 0, t = 0) {
    return laneLat(this, i, t, lane);
  }
  get displayRef() { return (this.kind === 'street' ? this.name || this.ref : this.ref || this.name) || ''; }
  get lanesPerDir() { return this.oneway ? this.lanes : Math.max(1, this.lanes >> 1); }
}

export class RoadNetwork {
  constructor(world) {
    this.world = world; // {proj, rawHeight(x,z), scene, mats}
    this.roads = [];
    this.byId = new Map();
    this.grid = new Map();
    this.nodePos = new Map();
    this.nodeOcc = new Map(); // nodeId -> [{road,k}]
    this.adj = new Map(); // nodeId -> [{to,w,road,ka,kb}]
    this.group = frozen(new THREE.Group());
    this.parts = []; // [{m, x, z, r, view}] fuer die Sichtweite
    world.scene.add(this.group);
  }

  _cellKey(cx, cz) { return cx * 73856093 ^ cz * 19349663; }

  _index(road) {
    for (let i = 0; i < road.n - 1; i++) {
      const x0 = Math.min(road.x[i], road.x[i + 1]), x1 = Math.max(road.x[i], road.x[i + 1]);
      const z0 = Math.min(road.z[i], road.z[i + 1]), z1 = Math.max(road.z[i], road.z[i + 1]);
      for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
        for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
          const k = this._cellKey(cx, cz);
          let arr = this.grid.get(k);
          if (!arr) this.grid.set(k, (arr = []));
          arr.push(road, i);
        }
      }
    }
  }

  // Ruft fn(road, i) fuer alle Segmente in der Naehe auf.
  forEachSeg(x, z, r, fn) {
    const cx0 = Math.floor((x - r) / CELL), cx1 = Math.floor((x + r) / CELL);
    const cz0 = Math.floor((z - r) / CELL), cz1 = Math.floor((z + r) / CELL);
    for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) {
      const arr = this.grid.get(this._cellKey(cx, cz));
      if (!arr) continue;
      for (let j = 0; j < arr.length; j += 2) fn(arr[j], arr[j + 1]);
    }
  }

  _proj(road, i, x, z) {
    const p = segProject(x, z, road.x[i], road.z[i], road.x[i + 1], road.z[i + 1]);
    return p;
  }

  // Fahrbahnoberflaeche unter (x,z). y = aktuelle Hoehe (zur Wahl bei Bruecken).
  // prefer = Strasse, auf der man schon faehrt (verhindert Hin- und Herspringen).
  surface(x, z, y = null, margin = 0.15, prefer = null) {
    if (this.world.streets) { const c = this.blend(x, z, y, null, prefer); return c && c.out <= margin ? c : null; }
    // Je Strasse genau ein Segment: das, auf dem man in Laengsrichtung wirklich steht.
    // (Nachbarsegmente klemmen auf ihren Endpunkt und wuerden am Hang Treppenstufen liefern.)
    const cand = [];
    this.forEachSeg(x, z, 14, (road, i) => {
      if (!road.y) return;
      const p = this._proj(road, i, x, z);
      if (p.d2 > (hwAt(road, i, p.t) + road.walk + margin) ** 2) return;
      const over = Math.max(0, p.d2 - p.lat * p.lat); // Ueberstand ueber das Segmentende
      let c = null;
      for (const q of cand) if (q.road === road) { c = q; break; }
      if (!c) cand.push((c = { road, i: 0, t: 0, lat: 0, h: 0, over: Infinity, d2: Infinity }));
      if (over > c.over + 1e-4 || (over > c.over - 1e-4 && p.d2 >= c.d2)) return;
      c.i = i; c.t = p.t; c.lat = p.lat; c.over = over; c.d2 = p.d2;
      c.h = lerp(road.y[i], road.y[i + 1], p.t);
    });
    let best = null, bestScore = Infinity;
    for (const c of cand) {
      let score;
      if (y == null) score = -c.h;
      else {
        const dh = c.h - y;
        score = dh > 1.6 ? 1000 + dh : Math.abs(dh);
        if (c.over > 0.01) score += 0.5 + Math.sqrt(c.over); // steht schon hinter dem Strassenende
        else if (c.road === prefer) score -= 0.3;
      }
      if (score < bestScore) { bestScore = score; best = c; }
    }
    return best;
  }

  // Strassen im Umkreis, je Strasse mit ihren Segmenten: Map(road -> [i, ...])
  _around(x, z, rad) {
    const m = new Map();
    this.forEachSeg(x, z, rad, (r, i) => { if (r.y) { const l = m.get(r); if (l) l.push(i); else m.set(r, [i]); } });
    return m;
  }

  // Stadt: eine gemeinsame, stetige Oberflaeche fuer alle Strassen. Jede Strasse gibt ihre Hoehe mit einem Gewicht
  // dazu, das neben der Fahrbahn auslaeuft; an Kreuzungen gehen die Hoehen dadurch ohne Stufe ineinander ueber.
  // Mesh und Physik benutzen dieselbe Funktion. y = eigene Hoehe (trennt Bruecke und Strasse darunter).
  // Rueckgabe {h, road, i, t, lat, out}; out = Abstand (m) ausserhalb von Fahrbahn und Gehweg.
  blend(x, z, y = null, around = null, prefer = null) {
    const cand = [];
    const visit = (road, i) => {
      if (!road.y) return;
      const p = segProject(x, z, road.x[i], road.z[i], road.x[i + 1], road.z[i + 1]);
      if (p.d2 > (road.hw + BLEND) ** 2) return;
      let c = null;
      for (const q of cand) if (q.road === road) { c = q; break; }
      if (!c) cand.push((c = { road, i: 0, t: 0, lat: 0, d2: Infinity }));
      if (p.d2 < c.d2) { c.d2 = p.d2; c.i = i; c.t = p.t; c.lat = p.lat; }
    };
    if (around) for (const [r, l] of around) for (const i of l) visit(r, i); else this.forEachSeg(x, z, 18, visit);
    if (!cand.length) return null;
    let top = -Infinity;
    for (const c of cand) {
      const r = c.road, { i, t } = c, n = r.n;
      c.d = Math.sqrt(c.d2); c.w = hwAt(r, i, t);
      c.h = lerp(r.y[i], r.y[i + 1], t);
      // hinter dem Ende mit der Steigung weiterrechnen, sonst gaebe es an jeder Way-Grenze eine Delle
      if (i === 0 && t <= 0) c.h += this.gradeAt(r, 0, 0) * ((x - r.x[0]) * r.tx[0] + (z - r.z[0]) * r.tz[0]);
      else if (i === n - 2 && t >= 1) c.h += this.gradeAt(r, i, 1) * ((x - r.x[n - 1]) * r.tx[n - 1] + (z - r.z[n - 1]) * r.tz[n - 1]);
      if (c.d < c.w + r.walk) top = Math.max(top, c.h);
    }
    if (y == null) y = top > -Infinity ? top : cand[0].h;
    let best = null, bs = Infinity, out = Infinity, any = false;
    for (const c of cand) {
      const r = c.road;
      c.k = 1 - smooth(2, 3.5, Math.abs(c.h - y));
      if (c.k > 0) any = true;
    }
    if (!any) { // im Fall ueber einer Strasse: die naechste darunter
      let b = null;
      for (const c of cand) if (c.h < y + 1.6 && c.d <= c.road.ew && (!b || c.h > b.h)) b = c;
      if (!b) return null;
      for (const c of cand) c.k = Math.abs(c.h - b.h) < 2 ? 1 : 0;
    }
    // Autobahn und Rampen werden nicht verschmolzen, sie liegen nebeneinander auf eigener Hoehe: es zaehlt die Fahrbahn,
    // auf der man ist. Erst im Einfluss einer normalen Strasse gehen alle gemeinsam ein.
    let mix = 0, own = null, os = Infinity;
    for (const c of cand) if (c.k > 0) {
      const r = c.road;
      if (r.kind === 'street') { mix = Math.max(mix, c.k * (1 - c.d2 / (r.hw + BLEND) ** 2)); continue; }
      const end = (c.i === 0 && c.t <= 0) || (c.i === r.n - 2 && c.t >= 1), sc = c.d / c.w - (r === prefer && !end ? 0.35 : 0);
      if (sc < os) { os = sc; own = c; }
    }
    mix = smooth(0, 0.5, mix);
    for (const c of cand) c.g = c.k * (c === own || c.road.kind === 'street' ? 1 : mix);
    // zuletzt geladene Kacheln zuerst, aeltere ueberschreiben sie auf ihrer Flaeche (deren Meshes stehen schon)
    let h = null, batch = Infinity;
    for (;;) {
      let b = -1;
      for (const c of cand) if (c.g > 0 && c.road.batch < batch && c.road.batch > b) b = c.road.batch;
      if (b < 0) break;
      batch = b;
      let sw = 0, sh = 0, s = 0;
      for (const c of cand) if (c.g > 0 && c.road.batch === b) {
        const u = c.d2 / (c.road.hw + BLEND) ** 2, w = (1 - u) * (1 - u) * c.g + 1e-9;
        sw += w; sh += w * c.h;
        s = Math.max(s, c.g * (1 - smooth(c.road.ew, c.road.hw + BLEND, c.d)));
      }
      h = h == null ? sh / sw : lerp(h, sh / sw, s);
    }
    for (const c of cand) if (c.k > 0) {
      const r = c.road, sc = c.d / c.w - (r === prefer ? 0.35 : 0);
      out = Math.min(out, c.d - c.w - r.walk);
      if (sc < bs) { bs = sc; best = c; }
    }
    return { road: best.road, i: best.i, t: best.t, lat: best.lat, d: best.d, h, out };
  }

  // Laengsneigung dy/ds (stetig ueber die Stuetzpunkte).
  gradeAt(road, i, t) {
    const g = (k) => {
      const a = Math.max(0, k - 1), b = Math.min(road.n - 1, k + 1);
      return (road.y[b] - road.y[a]) / Math.max(0.01, road.s[b] - road.s[a]);
    };
    return lerp(g(i), g(i + 1), t);
  }

  nearest(x, z, maxDist = 200, filter = null, y = null) {
    let best = null, bestD = maxDist * maxDist;
    const visit = (road, i) => {
      if (!road.y || (filter && !filter(road))) return;
      const p = this._proj(road, i, x, z);
      let d2 = p.d2;
      if (y != null) d2 += (lerp(road.y[i], road.y[i + 1], p.t) - y) ** 2 * 4;
      if (d2 < bestD) { bestD = d2; best = { road, i, t: p.t, lat: p.lat, d: Math.sqrt(p.d2) }; }
    };
    if (maxDist <= 400) this.forEachSeg(x, z, maxDist, visit);
    else {
      for (const road of this.roads) {
        const b = road.bbox;
        const dx = Math.max(b.minX - x, 0, x - b.maxX), dz = Math.max(b.minZ - z, 0, z - b.maxZ);
        if (dx * dx + dz * dz > bestD) continue;
        for (let i = 0; i < road.n - 1; i++) visit(road, i);
      }
    }
    return best;
  }

  // Terrain an Strassen anpassen. Gibt {h, w} zurueck.
  carve(x, z, h) {
    let bd = Infinity, bt = h, bin = 0, cap = Infinity;
    const near = []; // je Strasse: naechster Punkt [road, d, y]
    this.forEachSeg(x, z, 44, (road, i) => {
      if (!road.y || road.tunnel) return;
      const p = this._proj(road, i, x, z), d = Math.sqrt(p.d2);
      const y = lerp(road.y[i], road.y[i + 1], p.t);
      if (d < road.ew + 22 && p.d2 - p.lat * p.lat < 1) {
        let c = null;
        for (const q of near) if (q[0] === road) { c = q; break; }
        if (!c) near.push([road, d, y]); else if (d < c[1]) { c[1] = d; c[2] = y; }
      }
      const inner = road.ew + 2;
      if (road.bridge || d >= inner + 30 || d - inner >= bd) return;
      bd = d - inner; bt = y - 0.3; bin = 1;
    });
    // Gelaende-Dreiecke (16 m Raster) duerfen nie ueber eine Fahrbahn oder durch eine Bruecke ragen
    for (const [road, d, y] of near) if (!road.bridge || d < road.ew + 12) cap = Math.min(cap, y - (road.bridge ? 0.9 : 0.35));
    let bw = bin && (bd <= 0 ? 1 : 1 - bd / 30);
    bw = bw * bw * (3 - 2 * bw);
    return { h: Math.min(lerp(h, bt, bw), cap), w: bw };
  }

  _computeGuards(road) {
    const n = road.n;
    if (road.kind === 'raceway') { road.guardL.fill(0); road.guardR.fill(0); return; }
    if (road.kind === 'street' && !road.bridge) return;
    for (const side of [-1, 1]) {
      const g = side < 0 ? road.guardL : road.guardR;
      for (let i = 0; i < n; i++) {
        const rx = -road.tz[i], rz = road.tx[i];
        const off = hwAt(road, i) + road.walk + 0.45;
        const qx = road.x[i] + rx * off * side, qz = road.z[i] + rz * off * side;
        let gap = false;
        this.forEachSeg(qx, qz, 14, (o, j) => {
          if (gap || o === road || !o.y) return;
          const p = this._proj(o, j, qx, qz);
          if (p.d2 > (hwAt(o, j, p.t) + (o.hwA && road.hwA ? 2 : 1.2)) ** 2) return;
          const h = lerp(o.y[j], o.y[j + 1], p.t);
          if (Math.abs(h - road.y[i]) < 3.5) gap = true;
        });
        g[i] = gap ? 0 : 1;
      }
      // kurze Stuecke entfernen, Luecken leicht erweitern
      const copy = g.slice();
      for (let i = 0; i < n; i++) if (!copy[i]) for (let k = -2; k <= 2; k++) if (i + k >= 0 && i + k < n) g[i + k] = 0;
      let i = 0;
      while (i < n) {
        if (!g[i]) { i++; continue; }
        let j = i;
        while (j < n && g[j]) j++;
        if (j - i < 4) for (let k = i; k < j; k++) g[k] = 0;
        i = j;
      }
    }
  }

  addWays(elements) {
    const g = this.addWaysSteps(elements);
    for (;;) { const r = g.next(); if (r.done) return r.value; }
  }

  // Generator, damit das Nachladen waehrend der Fahrt ueber viele Bilder verteilt werden kann
  * addWaysSteps(elements) {
    const proj = this.world.proj, city = !!this.world.streets, town = !!this.world.city;
    if (city) elements = rampMouths(elements, this, town);
    const fresh = [], batch = (this.batch = (this.batch ?? -1) + 1);
    let shared = null;
    if (city) {
      shared = new Set(); const once = new Set();
      for (const el of elements) if (!this.byId.has(el.id)) for (const id of el.nodes) { if (once.has(id) || this.nodeOcc.has(id)) shared.add(id); once.add(id); }
    }
    let count = 0;
    for (const el of elements) {
      if (this.byId.has(el.id) || !el.geometry || el.geometry.length < 2) continue;
      if (el.geometry.some((g) => !g)) continue;
      if (city && ++count % 25 === 0) yield;
      const road = new Road(el, proj, city, shared, town);
      if (road.length < (city ? 0.5 : 3)) continue;
      road.batch = batch;
      this.byId.set(el.id, road);
      this.roads.push(road);
      fresh.push(road);
      road.nodes.forEach((id, k) => {
        if (!this.nodePos.has(id)) this.nodePos.set(id, road.origGeom[k]);
        let occ = this.nodeOcc.get(id);
        if (!occ) this.nodeOcc.set(id, (occ = []));
        occ.push({ road, k });
      });
      // Routing-Graph
      for (let k = 0; k < road.nodes.length - 1; k++) {
        const a = road.nodes[k], b = road.nodes[k + 1];
        const pa = road.origGeom[k], pb = road.origGeom[k + 1];
        const w = Math.hypot(pb.x - pa.x, pb.z - pa.z);
        this._edge(a, { to: b, w, road, ka: k, kb: k + 1 });
        if (!road.oneway) this._edge(b, { to: a, w, road, ka: k + 1, kb: k });
      }
    }
    if (!fresh.length) return null;
    alignRoads(this, fresh);
    for (const r of fresh) this._index(r);
    yield;
    yield * solveHeights(this, fresh);
    yield;
    yield * trimRoads(this, fresh);
    yield;
    for (const r of fresh) { if (r.bridge) yield; this._computeGuards(r); }
    if (batch) { yield; this._openRails(fresh); }
    { // kleine Gruppen: kurze Bauschritte, und was hinter einem liegt, wird nicht gezeichnet
      const groups = new Map(), G = town ? 260 : 700;
      for (const r of fresh) { const m = r.n >> 1, k = Math.floor(r.x[m] / G) + ',' + Math.floor(r.z[m] / G); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
      for (const l of groups.values()) { yield; yield * this._buildMeshes(l); }
    }

    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const r of fresh) {
      minX = Math.min(minX, r.bbox.minX); maxX = Math.max(maxX, r.bbox.maxX);
      minZ = Math.min(minZ, r.bbox.minZ); maxZ = Math.max(maxZ, r.bbox.maxZ);
    }
    return { minX: minX - 60, maxX: maxX + 60, minZ: minZ - 60, maxZ: maxZ + 60 };
  }

  _edge(a, e) {
    let l = this.adj.get(a);
    if (!l) this.adj.set(a, (l = []));
    l.push(e);
  }

  * _buildMeshes(roads) {
    const mats = this.world.mats;
    // --- Fahrbahnen ---
    const pos = [], uv = [], info = [], idx = [];
    const tunnelPos = [], tunnelIdx = [], lightPos = [], lightIdx = [];
    const railPos = [], railIdx = [], postPos = [], postIdx = [];
    const pillars = [];
    const posts = [];
    const signs = [];
    const v3 = (arr, x, y, z) => arr.push(x, y, z);

    for (const r of roads) {
      const n = r.n, hw = r.hw;
      const race = r.kind === 'raceway', street = r.kind === 'street', kindSurf = race ? 3 : street ? 4 : r.oneway ? 0 : 1;
      yield;
      if (street) { this._streetMesh(r, pos, uv, info, idx); this._junctions(r, pos, uv, info, idx); }
      const top = (x, z, y) => (this.world.streets ? this.blend(x, z, y)?.h ?? y : y);
      const kerb = race ? kerbs(r) : null;
      const D = r.bridge ? 1.5 : 2.6, so = r.bridge ? 0.25 : 2.5;
      const base = pos.length / 3;
      const per = r.bridge ? 8 : 6;
      if (!street) for (let i = 0; i < n; i++) {
        const hw = hwAt(r, i), cl = r.cut ? r.cut[0][i] : -hw, cr = r.cut ? r.cut[1][i] : hw; // sichtbarer Rand
        const x = r.x[i], z = r.z[i], y = r.y[i], s = r.s[i];
        const rx = -r.tz[i], rz = r.tx[i];
        const lx = x + rx * cl, lz = z + rz * cl, Rx = x + rx * cr, Rz = z + rz * cr, dl = cl > -hw ? 0.03 : 0, dr = cr < hw ? 0.03 : 0;
        // 0,1: Oberflaeche
        const i0 = race ? kerb[0][i] : r.laneA ? r.laneA[i] : r.lanes, i2 = race ? kerb[1][i] : (r.tunnel ? -1 : 1) * (r.line ? 2 + r.line[1][i] - r.line[0][i] : 2);
        v3(pos, lx, top(lx, lz, y) - dl, lz); uv.push(cl + hw, s); info.push(i0, r.lm, i2, kindSurf);
        v3(pos, Rx, top(Rx, Rz, y) - dr, Rz); uv.push(cr + hw, s); info.push(i0, r.lm, i2, kindSurf);
        // 2,3: linke Seite (unten aussen, oben)
        v3(pos, x - rx * (hw + so), y - D, z - rz * (hw + so)); uv.push(0, s); info.push(0, 0, 0, 2);
        v3(pos, lx, y - dl, lz); uv.push(D, s); info.push(0, 0, 0, 2);
        // 4,5: rechte Seite (oben, unten aussen)
        v3(pos, Rx, y - dr, Rz); uv.push(0, s); info.push(0, 0, 0, 2);
        v3(pos, x + rx * (hw + so), y - D, z + rz * (hw + so)); uv.push(D, s); info.push(0, 0, 0, 2);
        if (r.bridge) {
          // 6,7: Unterseite (rechts unten, links unten)
          v3(pos, x + rx * (hw + so), y - D, z + rz * (hw + so)); uv.push(0, s); info.push(0, 0, 0, 2);
          v3(pos, x - rx * (hw + so), y - D, z - rz * (hw + so)); uv.push(1, s); info.push(0, 0, 0, 2);
        }
      }
      const strip = (A, B) => {
        for (let i = 0; i < n - 1; i++) {
          const a0 = base + i * per + A, b0 = base + i * per + B;
          const a1 = a0 + per, b1 = b0 + per;
          idx.push(a0, b0, a1, b0, b1, a1);
        }
      };
      if (!street) { strip(0, 1); strip(2, 3); strip(4, 5); if (r.bridge) strip(6, 7); }

      // --- Tunnel ---
      if (r.tunnel) {
        const prof = [[-hw - 0.6, -0.2], [-hw - 0.6, 4.8], [-hw * 0.55, 6.9], [hw * 0.55, 6.9], [hw + 0.6, 4.8], [hw + 0.6, -0.2]];
        const tb = tunnelPos.length / 3;
        for (let i = 0; i < n; i++) {
          const rx = -r.tz[i], rz = r.tx[i];
          for (const [o, h] of prof) v3(tunnelPos, r.x[i] + rx * o, r.y[i] + h, r.z[i] + rz * o);
        }
        const P = prof.length;
        // Portale aus Beton, nur wo der Tunnel wirklich endet (nicht zwischen zwei Tunnel-Ways)
        for (const e of [0, n - 1]) {
          const id = r.nodes[e ? r.nodes.length - 1 : 0];
          if ((this.nodeOcc.get(id) || []).some((o) => o.road !== r && o.road.tunnel)) continue;
          const sh = new THREE.Shape([[-hw - 2.2, -1.5], [hw + 2.2, -1.5], [hw + 2.2, 7.4], [hw * 0.7, 8.9], [-hw * 0.7, 8.9], [-hw - 2.2, 7.4]].map(([a, b]) => new THREE.Vector2(a, b)));
          sh.holes.push(new THREE.Path(prof.map(([a, b]) => new THREE.Vector2(a, b))));
          const m = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 1.6, bevelEnabled: false }).translate(0, 0, -0.8), mats.concrete);
          m.position.set(r.x[e], r.y[e], r.z[e]); m.rotation.y = Math.atan2(-r.tx[e], -r.tz[e]); m.castShadow = m.receiveShadow = true;
          this.group.add(m);
        }
        for (let i = 0; i < n - 1; i++) for (let k = 0; k < P - 1; k++) {
          const a0 = tb + i * P + k, b0 = a0 + 1, a1 = a0 + P, b1 = b0 + P;
          tunnelIdx.push(b0, a0, a1, b0, a1, b1);
        }
        for (let i = 0; i < n - 1; i += 2) {
          const lb = lightPos.length / 3;
          for (const j of [i, i + 1]) {
            const rx = -r.tz[j], rz = r.tx[j];
            for (const o of [-0.25, 0.25]) v3(lightPos, r.x[j] + rx * o, r.y[j] + 6.8, r.z[j] + rz * o);
          }
          lightIdx.push(lb, lb + 2, lb + 1, lb + 1, lb + 2, lb + 3);
        }
      }

      // --- Leitplanken ---
      for (const side of [-1, 1]) {
        const g = side < 0 ? r.guardL : r.guardR;
        let prev = -1;
        for (let i = 0; i < n; i++) {
          if (!g[i]) { prev = -1; continue; }
          const rx = -r.tz[i], rz = r.tx[i];
          const off = (hwAt(r, i) + r.walk + (street ? 0.05 : 0.45)) * side;
          // freie Enden laufen in den Boden (Absenkung), auf Bruecken nicht
          const open = (q) => q >= 0 && q < n && !g[q], y = r.y[i] - (r.bridge ? 0 : open(i - 1) || open(i + 1) ? 0.85 : open(i - 2) || open(i + 2) ? 0.3 : 0);
          const px = r.x[i] + rx * off, pz = r.z[i] + rz * off;
          const b = railPos.length / 3;
          if (r.hwA) (r.rails ||= []).push(side, i, b, postPos.length / 3);
          // W-Profil
          for (const [h, d] of RAIL) v3(railPos, px - rx * side * d, y + h, pz - rz * side * d);
          if (prev >= 0) for (let q = 0; q < RAIL.length - 1; q++) railIdx.push(prev + q, b + q, prev + q + 1, b + q, b + q + 1, prev + q + 1);
          prev = b;
          if (i % 1 === 0) {
            const pb = postPos.length / 3;
            const ox = r.tx[i] * 0.08, oz = r.tz[i] * 0.08;
            v3(postPos, px - ox, y - 0.3, pz - oz); v3(postPos, px + ox, y - 0.3, pz + oz);
            v3(postPos, px - ox, y + 0.62, pz - oz); v3(postPos, px + ox, y + 0.62, pz + oz);
            postIdx.push(pb, pb + 1, pb + 2, pb + 1, pb + 3, pb + 2);
          }
        }
      }

      // --- Leitpfosten alle 50 m ---
      if (!r.tunnel && !r.bridge && !race && !street) {
        let lastK = -1;
        for (let i = 0; i < n; i++) {
          const k = Math.floor(r.s[i] / 50);
          if (k === lastK) continue;
          lastK = k;
          const rx = -r.tz[i], rz = r.tx[i];
          for (const side of [1, -1]) {
            const off = (hwAt(r, i) + 1.15) * side;
            if (r.hwA && this._covered(r, r.x[i] + rx * off, r.z[i] + rz * off, r.y[i], 0.5)) continue;
            posts.push({ x: r.x[i] + rx * off, y: r.y[i], z: r.z[i] + rz * off, yaw: Math.atan2(r.tx[i], r.tz[i]), right: side > 0 });
          }
        }
      }

      // --- Ausfahrtsschild vor Abzweigungen ---
      if (r.kind === 'link' && r.oneway) this._planSign(r, signs);

      if (r.bridge) {
        for (let i = 3; i < n - 3; i += 6) {
          const g = this.world.rawHeight(r.x[i], r.z[i]);
          const top = r.y[i] - 1.5;
          if (top - g < 2.5) continue;
          // nicht auf eine darunterliegende Fahrbahn stellen
          let blocked = false;
          this.forEachSeg(r.x[i], r.z[i], 14, (o, j) => {
            if (blocked || o === r || o.bridge || !o.y) return;
            const pr = this._proj(o, j, r.x[i], r.z[i]);
            if (pr.d2 < (o.hw + 2.5) ** 2) blocked = true;
          });
          if (blocked) continue;
          pillars.push({ x: r.x[i], z: r.z[i], y0: g - 3, y1: top, yaw: Math.atan2(-r.tx[i], -r.tz[i]), w: hw * 1.1 });
        }
      }
    }

    const mk = (p, ix, mat, extra) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      if (extra) for (const [k, v, s] of extra) g.setAttribute(k, new THREE.Float32BufferAttribute(v, s));
      g.setIndex(ix);
      g.computeVertexNormals();
      g.computeBoundingSphere();
      const parts = [g];
      if (g.boundingSphere.radius > 650) { // lange Strassen in Abschnitte teilen (gemeinsame Eckpunkte)
        const cells = new Map();
        for (let i = 0; i < ix.length; i += 3) { const a = ix[i] * 3, k = Math.floor(p[a] / 700) * 4096 + Math.floor(p[a + 2] / 700); let l = cells.get(k); if (!l) cells.set(k, (l = [])); l.push(ix[i], ix[i + 1], ix[i + 2]); }
        parts.length = 0;
        for (const l of cells.values()) {
          const q = new THREE.BufferGeometry(), b = new THREE.Box3(), v = new THREE.Vector3();
          for (const k in g.attributes) q.setAttribute(k, g.attributes[k]);
          q.setIndex(l); for (const i of l) b.expandByPoint(v.fromArray(p, i * 3));
          q.boundingSphere = b.getBoundingSphere(new THREE.Sphere()); parts.push(q);
        }
      }
      for (const q of parts) {
        const m = new THREE.Mesh(q, mat);
        m.receiveShadow = mat !== mats.tunnelLight; m.castShadow = m.receiveShadow;
        this._part(m, mat === mats.rail || mat === mats.post);
      }
      return g.attributes.position;
    };
    yield;
    if (idx.length) mk(pos, idx, mats.road, [['aUV', uv, 2], ['aRoad', info, 4]]);
    yield;
    if (tunnelIdx.length) mk(tunnelPos, tunnelIdx, mats.tunnel);
    if (lightIdx.length) mk(lightPos, lightIdx, mats.tunnelLight);
    const rg = railIdx.length && mk(railPos, railIdx, mats.rail), pg = postIdx.length && mk(postPos, postIdx, mats.post);
    for (const r of roads) if (r.rails) r.railGeo = [rg, pg];
    if (posts.length) {
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), pp = new THREE.Vector3();
      const pm = new THREE.InstancedMesh(postGeometry(), mats.postWhite, posts.length);
      const rm = new THREE.InstancedMesh(reflectorGeometry(), mats.reflector, posts.length);
      const orange = new THREE.Color(0xff9a20), white = new THREE.Color(0xffffff);
      posts.forEach((p, k) => {
        q.setFromEuler(e.set(0, p.yaw, 0));
        m4.compose(pp.set(p.x, p.y, p.z), q, one);
        pm.setMatrixAt(k, m4); rm.setMatrixAt(k, m4);
        rm.setColorAt(k, p.right ? orange : white);
      });
      pm.castShadow = true;
      pm.computeBoundingSphere(); rm.computeBoundingSphere();
      this._part(pm, true); this._part(rm, true);
    }
    for (const sg of signs) this.group.add(makeSign(sg, mats));
    if (pillars.length) {
      const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mats.concrete, pillars.length);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
      pillars.forEach((p, k) => {
        q.setFromEuler(e.set(0, p.yaw, 0));
        m4.compose(new THREE.Vector3(p.x, (p.y0 + p.y1) / 2, p.z), q, new THREE.Vector3(p.w, p.y1 - p.y0, 1.6));
        im.setMatrixAt(k, m4);
      });
      im.computeBoundingSphere(); im.castShadow = im.receiveShadow = true;
      this.group.add(im);
    }
  }

  // liegt (x,z) auf einer anderen Fahrbahn gleicher Hoehe?
  _covered(r, x, z, y, pad) {
    let hit = false;
    this.forEachSeg(x, z, 14, (o, j) => {
      if (hit || o === r || !o.y) return;
      const p = this._proj(o, j, x, z);
      hit = p.d2 < (hwAt(o, j, p.t) + pad) ** 2 && Math.abs(lerp(o.y[j], o.y[j + 1], p.t) - y) < 3.5;
    });
    return hit;
  }

  // Nachgeladene Strassen: Leitplanken aelterer Kacheln, die jetzt im Weg stehen, im Boden versenken
  _openRails(fresh) {
    const old = new Set();
    for (const r of fresh) for (let i = 0; i < r.n; i += 2) this.forEachSeg(r.x[i], r.z[i], 16, (o) => { if (o.railGeo && o.batch !== r.batch) old.add(o); });
    for (const o of old) {
      const [rg, pg] = o.railGeo, L = [o.guardL.slice(), o.guardR.slice()]; this._computeGuards(o);
      for (let k = 0; k < o.rails.length; k += 4) {
        const [side, i, b, p] = o.rails.slice(k, k + 4), a = side < 0 ? 0 : 1, now = side < 0 ? o.guardL : o.guardR;
        if (!L[a][i] || now[i]) continue;
        for (let q = 0; q < RAIL.length; q++) rg.setY(b + q, rg.getY(b + q) - 3);
        for (let q = 0; q < 4; q++) pg.setY(p + q, pg.getY(p + q) - 3);
        rg.needsUpdate = pg.needsUpdate = true;
      }
      for (let i = 0; i < o.n; i++) { o.guardL[i] &= L[0][i]; o.guardR[i] &= L[1][i]; }
    }
  }

  _part(m, small) {
    const s = m.boundingSphere || m.geometry.boundingSphere, q = this.world.q;
    this.group.add(m); this.parts.push({ m, x: s.center.x, z: s.center.z, r: s.radius, view: small ? q.small : q.fog[2] });
  }

  // was im Dunst liegt oder zu klein ist, nicht zeichnen
  cull(px, pz) { for (const o of this.parts) o.m.visible = Math.hypot(o.x - px, o.z - pz) - o.r < o.view; }

  // Stadtstrasse: Fahrbahn, beidseits Gehweg mit Bordstein, Schuerze nach unten.
  _streetMesh(r, pos, uv, info, idx) {
    const n = r.n, base = pos.length / 3, D = r.bridge ? 1.3 : 1.6, w = r.walk, hw = r.hw;
    // Markierung endet vor Kreuzungen
    const mark = new Float32Array(n).fill(r.rank >= 2 && r.lanes > 1 ? 1 : 0);
    r.nodes.forEach((id, k) => {
      const occ = this.nodeOcc.get(id) || [], ends = occ.filter((o) => o.k === 0 || o.k === o.road.nodes.length - 1).length;
      if (occ.length < 2 || (occ.length === 2 && ends === 2)) return; // nur Fortsetzung desselben Strassenzugs
      const s0 = r.s[r.origDense[k]];
      for (let i = 0; i < n; i++) if (Math.abs(r.s[i] - s0) < 13) mark[i] = 0;
    });
    // [Querlage, Hoehe, Art, u]
    const prof = [-1, -0.5, 0, 0.5, 1].map((f) => [f * hw, 0, 4, hw + f * hw]);
    const lift = 0.004 * (r.rank * 3 + (Math.abs(r.id) % 3));
    for (const s of [-1, 1]) prof.push([s * (hw - 0.3), WALK_Y, 5, -0.3], [s * (hw + w), WALK_Y, 5, w], [s * (hw + w), WALK_Y, 2, 0], [s * (hw + w + 0.2), -D, 2, D]);
    if (r.bridge) prof.push([hw + w + 0.2, -D, 2, 0], [-hw - w - 0.2, -D, 2, 1]);
    const P = prof.length;
    // Querschnitte; dicht vor Kreuzungen doppelt so viele, weil sich die Flaeche dort verwindet
    let rows = 0;
    const row = (i, t) => {
      const j = Math.min(i + 1, n - 1), x = lerp(r.x[i], r.x[j], t), z = lerp(r.z[i], r.z[j], t), y = lerp(r.y[i], r.y[j], t);
      let tx = lerp(r.tx[i], r.tx[j], t), tz = lerp(r.tz[i], r.tz[j], t); const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      const s = lerp(r.s[i], r.s[j], t), m = lerp(mark[i], mark[j], t), near = this._around(x, z, hw + w + 14);
      let alone = true;
      for (const [o, l2] of near) if (o !== r && l2.some((q) => segProject(x, z, o.x[q], o.z[q], o.x[q + 1], o.z[q + 1]).d2 < (hw + w + o.hw + BLEND) ** 2)) { alone = false; break; }
      rows++;
      for (const [o, h, kind, u] of prof) {
        const px = x - tz * o, pz = z + tx * o, H = alone ? y : this.blend(px, pz, y, near)?.h ?? y;
        pos.push(px, H + h + lift, pz); uv.push(u, s);
        info.push(r.oneway ? -r.lanes : r.lanes, r.lm, r.tunnel ? -r.width : r.width, kind === 4 ? 4 + m * 0.4 : kind);
      }
      return alone;
    };
    let prev = row(0, 0);
    for (let i = 1; i < n; i++) {
      const at = rows, a = row(i, 0);
      if (a && prev) { prev = a; continue; }
      // Zwischenreihe vor die eben erzeugte setzen
      const cutP = pos.splice(base * 3 + at * P * 3), cutU = uv.splice(base * 2 + at * P * 2), cutI = info.splice(base * 4 + at * P * 4);
      rows--; row(i - 1, 0.5);
      for (const v of cutP) pos.push(v); for (const v of cutU) uv.push(v); for (const v of cutI) info.push(v);
      rows++; prev = a;
    }
    const strip = (A, B) => { for (let i = 0; i < rows - 1; i++) { const a = base + i * P + A, b = base + i * P + B; idx.push(a, b, a + P, b, b + P, a + P); } };
    for (let k = 0; k < 4; k++) strip(k, k + 1);
    if (w) { strip(6, 5); strip(9, 10); }
    strip(8, 7); strip(11, 12);
    if (r.bridge) strip(13, 14);
  }

  // Ecken ausrunden und Luecken an Strassenenden fuellen. Zustaendig ist die erste neue Strasse am Knoten.
  _junctions(r, pos, uv, info, idx) {
    if (r.tunnel || r.bridge) return;
    r.nodes.forEach((id, k) => {
      const occ = (this.nodeOcc.get(id) || []).filter((o) => o.road.y && o.road.kind === 'street' && !o.road.tunnel);
      const own = occ.find((o) => o.road.batch === r.batch && !o.road.bridge);
      if (!own || own.road !== r || own.k !== k) return;
      const isEnd = (o) => o.k === 0 || o.k === o.road.nodes.length - 1;
      if (occ.length === 1 && !isEnd(own)) return;
      const c = r.origDense[k], cx = r.x[c], cz = r.z[c], cy = r.y[c], arms = [], near = this._around(cx, cz, 34);
      for (const o of occ) for (const d of [-1, 1]) {
        if (d < 0 ? o.k === 0 : o.k === o.road.nodes.length - 1) continue;
        const q = o.road, i = q.origDense[o.k], j = clamp(i + 2 * d, 0, q.n - 1), dx = q.x[j] - q.x[i], dz = q.z[j] - q.z[i], l = Math.hypot(dx, dz);
        if (l > 0.3) arms.push({ x: dx / l, z: dz / l, hw: q.hw, ew: q.ew, len: d < 0 ? q.s[i] : q.length - q.s[i], a: Math.atan2(dz, dx) });
      }
      if (!arms.length) return;
      const v = (x, z, dy, kind, u) => { pos.push(x, (this.blend(x, z, cy, near)?.h ?? cy) + dy, z); uv.push(u, 0); info.push(1, 0.45, 8, kind); return pos.length / 3 - 1; };
      // Scheibe, wo Strassen nur enden (Knick zwischen zwei Ways, Sackgasse)
      if (occ.every(isEnd)) {
        let straight = null;
        for (const p of arms) for (const q of arms) if (p !== q && p.x * q.x + p.z * q.z < -0.985) straight = Math.max(straight ?? 0, Math.min(p.hw, q.hw));
        if (straight == null || arms.length > 2) {
          const R = straight ?? Math.max(...arms.map((p) => p.hw)), E = straight ?? Math.max(...arms.map((p) => p.ew));
          for (const [rad, dy, kind] of [[R, -0.02, 4], [E, WALK_Y - 0.01, 5]]) {
            if (kind === 5 && straight != null) continue;
            const S = 18, m = v(cx, cz, dy, kind, 1); let p1 = 0;
            for (const f of [0.5, 1]) {
              const b = pos.length / 3;
              for (let q = 0; q < S; q++) v(cx + Math.cos((q / S) * 6.2832) * rad * f, cz + Math.sin((q / S) * 6.2832) * rad * f, dy, kind, 1);
              for (let q = 0; q < S; q++) { const e = (q + 1) % S; if (f < 1) idx.push(m, b + e, b + q); else idx.push(p1 + q, p1 + e, b + q, p1 + e, b + e, b + q); }
              p1 = b;
            }
          }
        }
      }
      if (arms.length < 3) return;
      arms.sort((p, q) => p.a - q.a);
      arms.forEach((p, i) => { // b liegt rechts von a: rechte Kante von a trifft linke Kante von b
        const q = arms[(i + 1) % arms.length], th = (q.a - p.a + 6.28319) % 6.28319;
        if (th < 0.5 || th > 2.7) return;
        const ax = -p.z * p.hw, az = p.x * p.hw, bx = q.z * q.hw, bz = -q.x * q.hw, det = p.x * q.z - p.z * q.x;
        const u = ((bx - ax) * q.z - (bz - az) * q.x) / det;
        const L = Math.min(9, 5.5 / Math.tan(th / 2), p.len - u, q.len * 0.9);
        if (!(L > 1) || Math.abs(u) > 30) return;
        const X = cx + ax + p.x * u, Z = cz + az + p.z * u, il = Math.hypot(X - cx, Z - cz) || 1, ix = ((X - cx) / il) * 0.5, iz = ((Z - cz) / il) * 0.5;
        const m = v(X - ix, Z - iz, 0.012, 4, 1), S = 6; let e0 = -1;
        for (let s = 0; s <= S; s++) {
          const t = s / S, wa = (1 - t) ** 2 * L, wb = t * t * L, x = X + p.x * wa + q.x * wb, z = Z + p.z * wa + q.z * wb;
          let nx = p.x * (1 - t) + q.x * t, nz = p.z * (1 - t) + q.z * t; const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
          const e = v(x, z, 0.012, 4, 1); v(x, z, 0.014, 5, 0.02); v(x + nx * 0.17, z + nz * 0.17, 0.014, 5, 0.1); v(x + nx * 0.17, z + nz * 0.17, WALK_Y - 0.05, 5, 0.1);
          if (e0 >= 0) { idx.push(m, e, e0); idx.push(e0 + 1, e + 1, e0 + 2, e + 1, e + 2, e0 + 2); idx.push(e0 + 2, e + 2, e0 + 3, e + 2, e + 3, e0 + 3); }
          e0 = e;
        }
      });
    });
  }

  _planSign(link, signs) {
    this.signCount = this.signCount || 0;
    if (this.signCount > 400) return;
    const n0 = link.nodes[0];
    const occ = (this.nodeOcc.get(n0) || []).find((o) => o.road !== link && o.road.kind !== 'link' && o.road.oneway && o.road.y && o.k < o.road.nodes.length - 1);
    if (!occ) return;
    let m = occ.road;
    let i = m.origDense[occ.k] - 45;
    if (i < 0) {
      // auf der vorherigen Fahrbahn zurueckgehen
      const prev = (this.nodeOcc.get(m.nodes[0]) || []).find((o) => o.road !== m && o.road.oneway && o.road.kind !== 'link' && o.road.y && o.k === o.road.nodes.length - 1);
      if (prev && prev.road.n + i > 0) { m = prev.road; i = prev.road.n - 1 + i; }
      else if (m.origDense[occ.k] > 15) i = 0;
      else return;
    }
    const t = link.tags;
    const dest = (t.destination || t['destination:street'] || '').split(';').map((x) => x.trim()).filter(Boolean).slice(0, 3);
    const ref = (t['destination:ref'] || '').split(';')[0];
    const rx = -m.tz[i], rz = m.tx[i];
    const off = hwAt(m, i) + 3;
    signs.push({ x: m.x[i] + rx * off, y: m.y[i], z: m.z[i] + rz * off, yaw: Math.atan2(-m.tx[i], -m.tz[i]), lines: dest.length ? dest : ['Ausfahrt'], ref });
    this.signCount++;
  }

  // Punkt auf Strasse an (road, i, t) mit lateralem Versatz
  pointAt(road, i, t, lat = 0) {
    const j = Math.min(i + 1, road.n - 1);
    const x = lerp(road.x[i], road.x[j], t), z = lerp(road.z[i], road.z[j], t);
    let y = lerp(road.y[i], road.y[j], t);
    const tx = lerp(road.tx[i], road.tx[j], t), tz = lerp(road.tz[i], road.tz[j], t);
    const l = Math.hypot(tx, tz) || 1, px = x + (-tz / l) * lat, pz = z + (tx / l) * lat;
    if (this.world.streets) y = this.blend(px, pz, y)?.h ?? y;
    return { x: px, y, z: pz, tx: tx / l, tz: tz / l };
  }

  // Dijkstra ueber OSM-Knoten. Gibt Liste von Kanten zurueck.
  route(startIds, endIds, skip = null) {
    const ends = new Set(endIds);
    const dist = new Map(), prev = new Map();
    const heap = [];
    const push = (d, id) => {
      heap.push([d, id]);
      let i = heap.length - 1;
      while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
    };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1, r = l + 1;
          let m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === i) break;
          [heap[m], heap[i]] = [heap[i], heap[m]]; i = m;
        }
      }
      return top;
    };
    for (const s of startIds) { dist.set(s, 0); push(0, s); }
    let found = null;
    while (heap.length) {
      const [d, u] = pop();
      if (d > (dist.get(u) ?? Infinity)) continue;
      if (ends.has(u) && d > 0) { found = u; break; }
      for (const e of this.adj.get(u) || []) {
        if (skip?.(e.road)) continue;
        const nd = d + e.w;
        if (nd < (dist.get(e.to) ?? Infinity)) { dist.set(e.to, nd); prev.set(e.to, e); push(nd, e.to); }
      }
    }
    if (found == null) return null;
    const edges = [];
    let cur = found;
    while (prev.has(cur)) {
      const e = prev.get(cur);
      edges.push(e);
      const from = e.road.nodes[e.ka];
      if (startIds.includes(from) && !prev.has(from)) break;
      cur = from;
      if (edges.length > 200000) return null;
    }
    edges.reverse();
    return { edges, length: dist.get(found) };
  }

  nodesNear(x, z, r, filter) {
    const out = [];
    for (const [id, p] of this.nodePos) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < r) {
        const occ = this.nodeOcc.get(id);
        if (filter && !occ.some((o) => filter(o.road))) continue;
        out.push({ id, d });
      }
    }
    out.sort((a, b) => a.d - b.d);
    return out;
  }
}

let _postGeo = null, _reflGeo = null;
function postGeometry() {
  if (_postGeo) return _postGeo;
  const white = new THREE.BoxGeometry(0.12, 0.85, 0.12).translate(0, 0.42, 0).toNonIndexed();
  const black = new THREE.BoxGeometry(0.125, 0.25, 0.125).translate(0, 0.98, 0).toNonIndexed();
  const parts = [[white, 0xf4f4f0], [black, 0x15161a]];
  let n = 0;
  for (const [g] of parts) n += g.attributes.position.count;
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), Cc = new Float32Array(n * 3);
  let o = 0;
  for (const [g, hex] of parts) {
    const c = new THREE.Color(hex);
    P.set(g.attributes.position.array, o); N.set(g.attributes.normal.array, o);
    for (let i = 0; i < g.attributes.position.count; i++) { Cc[o + i * 3] = c.r; Cc[o + i * 3 + 1] = c.g; Cc[o + i * 3 + 2] = c.b; }
    o += g.attributes.position.array.length;
  }
  _postGeo = new THREE.BufferGeometry();
  _postGeo.setAttribute('position', new THREE.BufferAttribute(P, 3));
  _postGeo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  _postGeo.setAttribute('color', new THREE.BufferAttribute(Cc, 3));
  return _postGeo;
}
function reflectorGeometry() {
  if (_reflGeo) return _reflGeo;
  // zeigt in beide Richtungen entlang der Strasse
  _reflGeo = new THREE.BoxGeometry(0.06, 0.12, 0.13).translate(0, 0.98, 0);
  return _reflGeo;
}

function makeSign(sg, mats) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#1d4f9e'; x.fillRect(0, 0, 512, 256);
  x.strokeStyle = '#ffffff'; x.lineWidth = 10; x.strokeRect(12, 12, 488, 232);
  x.fillStyle = '#ffffff'; x.textBaseline = 'middle';
  const lines = sg.lines;
  const fs = lines.length > 2 ? 46 : 56;
  x.font = `600 ${fs}px "DIN Alternate", "Arial Narrow", system-ui, sans-serif`;
  let y = 128 - ((lines.length - 1) * (fs + 8)) / 2 - (sg.ref ? 0 : 0);
  for (const l of lines) {
    let t = l;
    while (x.measureText(t).width > 360 && t.length > 4) t = t.slice(0, -2);
    if (t !== l) t += '.';
    x.fillText(t, 40, y);
    y += fs + 8;
  }
  // Pfeil schraeg rechts
  x.save(); x.translate(450, 190); x.rotate(-Math.PI / 4);
  x.beginPath(); x.moveTo(0, -34); x.lineTo(22, -6); x.lineTo(8, -6); x.lineTo(8, 30); x.lineTo(-8, 30); x.lineTo(-8, -6); x.lineTo(-22, -6); x.closePath(); x.fill();
  x.restore();
  if (sg.ref) {
    x.fillStyle = '#ffffff'; x.fillRect(400, 30, 90, 60);
    x.fillStyle = '#1d4f9e'; x.font = 'bold 40px system-ui, sans-serif'; x.textAlign = 'center';
    x.fillText(sg.ref.replace(/^A\s*/, 'A'), 445, 62);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const g = new THREE.Group();
  const board = new THREE.Mesh(new THREE.PlaneGeometry(5, 2.5), new THREE.MeshLambertMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.25 }));
  board.position.y = 4.3;
  const back = new THREE.Mesh(new THREE.BoxGeometry(5.1, 2.6, 0.1), mats.post);
  back.position.set(0, 4.3, -0.07);
  g.add(board, back);
  for (const sx of [-1.8, 1.8]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 5.6, 0.16), mats.post);
    post.position.set(sx, 2.3, -0.12);
    g.add(post);
  }
  g.traverse((m) => { m.castShadow = true; });
  g.position.set(sg.x, sg.y - 0.5, sg.z);
  g.rotation.y = sg.yaw;
  return g;
}
