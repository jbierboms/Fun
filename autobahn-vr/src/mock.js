// Synthetisches Autobahnnetz zum Testen ohne Netz (?mock=1).
import { Projection } from './util.js';

export const MOCK_ORIGIN = { lat: 50.0, lon: 8.0 };
let cached = null;

export function buildMockElements() {
  if (cached) return cached;
  const proj = new Projection(MOCK_ORIGIN.lat, MOCK_ORIGIN.lon);
  let nid = 1000, wid = 1;
  const els = [];
  const geo = (p) => proj.toLatLon(p.x, p.z);

  function addWay(nodes, pts, tags) {
    els.push({
      type: 'way', id: wid++, nodes,
      geometry: pts.map((p) => { const g = geo(p); return { lat: g.lat, lon: g.lon }; }),
      tags,
    });
  }

  // Hauptstrecke A 5 Nord-Sued
  const center = (s) => ({ x: 600 * Math.sin(s / 2500) + 250 * Math.sin(s / 900), z: 10000 - s });
  const STEP = 50, LEN = 20000;
  const splits = [0, 2000, 4000, 5000, 5400, 7000, 8000, 9000, 11000, 12000, 13000, 15000, 17000, 20000];
  const seg = (a) => (a === 9000 ? { maxspeed: '120' } : a === 11000 ? { maxspeed: 'none' } : a === 5000 ? { bridge: 'yes', layer: '1' } : a === 12000 ? { tunnel: 'yes', layer: '-1' } : {});

  function carriage(off, reverse) {
    const ids = [], pts = [];
    for (let s = 0; s <= LEN; s += STEP) {
      const c = center(s), c2 = center(s + 1);
      const tx = c2.x - c.x, tz = c2.z - c.z, l = Math.hypot(tx, tz);
      // rechts von Fahrtrichtung Nord (=-z) ist +x
      ids.push(nid++);
      pts.push({ x: c.x + (-tz / l) * off, z: c.z + (tx / l) * off });
    }
    for (let i = 0; i < splits.length - 1; i++) {
      const a = splits[i] / STEP, b = splits[i + 1] / STEP;
      let n = ids.slice(a, b + 1), p = pts.slice(a, b + 1);
      if (reverse) { n = n.slice().reverse(); p = p.slice().reverse(); }
      addWay(n, p, { highway: 'motorway', oneway: 'yes', lanes: '3', ref: 'A 5', ...seg(splits[i]) });
    }
    return { ids, pts };
  }
  const nb = carriage(9, false); // Richtung Norden, Ostseite
  carriage(-9, true); // Richtung Sueden, Westseite

  // Ausfahrt von Richtung Norden bei s=8000 nach Osten
  {
    const k = 8000 / STEP;
    const start = nb.pts[k];
    const ids = [nb.ids[k]], pts = [start];
    for (let i = 1; i <= 16; i++) {
      const t = i / 16;
      pts.push({ x: start.x + 30 * t + 400 * t * t, z: start.z - 450 * t });
      ids.push(nid++);
    }
    addWay(ids, pts, { highway: 'motorway_link', oneway: 'yes', destination: 'Wiesbaden' });
  }

  // Querende A 66 auf Bruecke bei s=16000
  {
    const zc = center(16000).z;
    for (const [off, rev] of [[-9, false], [9, true]]) {
      const ids = [], pts = [];
      for (let x = -4000; x <= 4000; x += 100) { ids.push(nid++); pts.push({ x, z: zc + off }); }
      const parts = [[0, 37], [37, 44], [44, 80]];
      for (const [a, b] of parts) {
        let n = ids.slice(a, b + 1), p = pts.slice(a, b + 1);
        if (rev) { n = n.slice().reverse(); p = p.slice().reverse(); }
        addWay(n, p, { highway: 'motorway', oneway: 'yes', lanes: '2', ref: 'A 66', ...(a === 37 ? { bridge: 'yes', layer: '1' } : {}) });
      }
    }
  }
  cached = els;
  return els;
}

// Kleine Teststadt: Raster mit Haeuserbloecken, Park, Fluss mit Bruecken, Ringstrasse, Unterfuehrung
let cityCache = null;
export function buildMockCity() {
  if (cityCache) return cityCache;
  const proj = new Projection(MOCK_ORIGIN.lat, MOCK_ORIGIN.lon), els = [];
  let id = 5e6;
  const g = ([x, z]) => { const p = proj.toLatLon(x, z); return { lat: p.lat, lon: p.lon }; };
  const way = (nodes, pts, tags) => els.push({ type: 'way', id: id++, nodes, geometry: pts.map(g), tags });
  const poly = (pts, tags) => { const n = pts.map(() => id++); way([...n, n[0]], [...pts, pts[0]], tags); };
  const N = 9, S = 110, at = (i) => (i - N) * S + (i % 3 === 0 ? 12 : 0), nid = (i, j) => 9e6 + i * 100 + j, M = 2 * N;
  const px = (i, j) => [at(i) + 14 * Math.sin(j * 0.7), at(j) + 10 * Math.sin(i * 0.6)];
  const riverZ = at(13) + S / 2;
  const cls = (k) => (k === N ? 'primary' : k % 4 === 1 ? 'secondary' : k % 2 ? 'tertiary' : 'residential');
  for (let k = 0; k <= M; k++) {
    // Nord-Sued, am Fluss als Bruecke (nur jede zweite), West-Ost durchgehend
    for (const [a, b, br] of [[0, 13, 0], [13, 14, 1], [14, M, 0]]) {
      if (br && k % 2 === 0) continue;
      const J = []; for (let j = a; j <= b; j++) J.push(j);
      way(J.map((j) => nid(k, j)), J.map((j) => px(k, j)), { highway: cls(k), name: `${k + 1}. Straße`, ...(k === N ? { lanes: '4' } : {}), ...(k % 8 === 2 ? { oneway: 'yes' } : {}), ...(br ? { bridge: 'yes', layer: '1' } : {}) });
    }
    const I = []; for (let i = 0; i <= M; i++) I.push(i);
    way(I.map((i) => nid(i, k)), I.map((i) => px(i, k)), { highway: cls(k), name: `Querallee ${k + 1}`, maxspeed: k % 2 ? '50' : '30' });
  }
  const hs = (i, j, k) => { const v = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5; return v - Math.floor(v); };
  for (let i = 0; i < M; i++) for (let j = 0; j < M; j++) {
    const [x0, z0] = px(i, j), [x1, z1] = px(i + 1, j + 1);
    if (j === 13) continue;
    if (i >= 4 && i < 7 && j >= 4 && j < 7) { for (let k = 0; k < 5; k++) els.push({ type: 'node', id: id++, tags: { natural: 'tree' }, ...g([x0 + 20 + hs(i, j, k) * 70, z0 + 20 + hs(j, i, k) * 70]) }); continue; }
    const a = Math.max(x0, px(i, j + 1)[0]) + 9, b = Math.min(x1, px(i + 1, j)[0]) - 9, c = Math.max(z0, px(i + 1, j)[1]) + 9, d = Math.min(z1, px(i, j + 1)[1]) - 9;
    if (Math.hypot(i - N, j - 8) > 9.5) { poly([[a, c], [b, c], [b, d], [a, d]], { landuse: (i + j) % 3 ? 'farmland' : 'meadow' }); continue; }
    if (Math.hypot(i - N, j - 8) > 7) { // Vorstadt: Einzelhaeuser
      for (let u = 0; u < 3; u++) for (const v of [0, 1]) { const x = a + 6 + u * 28, z = v ? d - 14 : c + 4; poly([[x, z], [x + 13, z], [x + 13, z + 9 + hs(i, j, u) * 2], [x, z + 9 + hs(i, j, u) * 2]], { building: 'house', 'building:levels': '2' }); }
      continue;
    }
    const D = 12, w = (b - a) / 4; // Blockrandbebauung
    for (let u = 0; u < 4; u++) for (const v of [0, 1]) { const x = a + u * w, z = v ? d - D : c; poly([[x, z], [x + w, z], [x + w, z + D], [x, z + D]], { building: 'apartments', 'building:levels': String(4 + Math.floor(hs(i * 4 + u, j, v) * 3)) }); }
    for (const x of [a, b - D]) poly([[x, c + D], [x + D, c + D], [x + D, d - D], [x, d - D]], { building: 'yes' });
    const special = { '9,6': { building: 'church', name: 'Stadtkirche' }, '8,8': { building: 'public', amenity: 'townhall', 'building:levels': '4' }, '10,9': { building: 'mosque' }, '7,9': { building: 'cathedral' } }[i + ',' + j];
    if (special) { const big = special.building === 'cathedral' ? 10 : 0; poly([[a + 24 - big, c + 30 - big], [b - 24 + big, c + 30 - big], [b - 24 + big, d - 30 + big], [a + 24 - big, d - 30 + big]], special); continue; }
    if (i === 11 && j === 8) els.push({ type: 'node', id: id++, tags: { man_made: 'chimney', height: '55' }, ...g([a + 40, c + 40]) });
    if (hs(i, j, 9) > 0.86) poly([[a + 32, c + 26], [b - 32, c + 26], [b - 32, d - 26], [a + 32, d - 26]], { building: 'office', height: String(50 + Math.floor(hs(i, j, 5) * 70)) });
  }
  { const [a, c] = px(4, 4), [b, d] = px(7, 7); poly([[a + 6, c + 6], [b - 6, c + 6], [b - 6, d - 6], [a + 6, d - 6]], { leisure: 'park' }); }
  for (const [i, j, k] of [[9, 9, 'stop'], [8, 9, 'give_way'], [9, 7, 'stop']]) els.push({ type: 'node', id: nid(i, j), tags: { highway: k }, ...g(px(i, j)) });
  // Fluss als Relation aus zwei Teilstuecken
  const top = [], bot = []; for (let x = -1300; x <= 1300; x += 50) { top.push([x, riverZ - 24 + 8 * Math.sin(x / 170)]); bot.push([x, riverZ + 24 + 8 * Math.sin(x / 170)]); }
  els.push({ type: 'relation', id: id++, tags: { natural: 'water', type: 'multipolygon' }, members: [{ type: 'way', role: 'outer', geometry: [...top, bot[bot.length - 1]].map(g) }, { type: 'way', role: 'outer', geometry: [top[0], ...bot].map(g) }] });
  return (cityCache = els);
}

// Testgelaende: Aecker, Wiesen, Wald, See und ein Dorf neben der Strecke
export function buildMockLand() {
  const proj = new Projection(MOCK_ORIGIN.lat, MOCK_ORIGIN.lon), els = [];
  const kinds = [{ landuse: 'farmland' }, { landuse: 'meadow' }, { landuse: 'farmland' }, { landuse: 'forest' }, { landuse: 'farmland' }, { landuse: 'residential' }, { landuse: 'meadow' }, { natural: 'water' }];
  let id = 7e6;
  for (let i = -14; i < 14; i++) for (let j = -14; j < 14; j++) {
    const x = i * 260 + 60 * Math.sin(j), z = j * 190, w = 236, h = 176, s = 40 * Math.sin(i * 1.7), R = [[x, z], [x + w, z + s], [x + w, z + h + s], [x, z + h], [x, z]];
    els.push({ type: 'way', id: id++, geometry: R.map(([a, b]) => proj.toLatLon(a, b)), tags: kinds[Math.abs(i * 5 + j * 3 + ((i * j) % 7)) % 8] });
  }
  return els;
}
