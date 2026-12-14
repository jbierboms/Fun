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
  const seg = (a) => (a === 5000 ? { bridge: 'yes', layer: '1' } : a === 12000 ? { tunnel: 'yes', layer: '-1' } : {});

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
