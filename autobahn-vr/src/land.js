// Bodenflaechen aus OSM: Wiese, Acker, Wald, Wasser, Pflaster. Je Gelaendekachel in eine kleine Karte gemalt.
import * as THREE from 'three';

export const bboxOf = (R) => {
  let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
  for (const [x, z] of R) { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, z); d = Math.max(d, z); }
  return { minX: a, maxX: b, minZ: c, maxZ: d };
};
export function inRing(R, x, z) {
  let c = false;
  for (let i = 0, j = R.length - 1; i < R.length; j = i++) {
    const a = R[i], b = R[j];
    if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
export const area2 = (R) => { let s = 0; for (let i = 0, j = R.length - 1; i < R.length; j = i++) s += R[j][0] * R[i][1] - R[i][0] * R[j][1]; return s / 2; };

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

// OSM-Element -> [{R, holes}] in Metern
export function ringsOf(el, proj) {
  const pt = (g) => { const p = proj.toLocal(g.lat, g.lon); return [p.x, p.z]; };
  if (el.type === 'way') return el.geometry?.length > 3 ? [{ R: el.geometry.filter(Boolean).map(pt), holes: [] }] : [];
  const get = (inner) => assemble((el.members || []).filter((m) => m.type === 'way' && (m.role === 'inner') === inner && m.geometry).map((m) => m.geometry.filter(Boolean).map(pt)));
  const outer = get(false).map((R) => ({ R, holes: [] }));
  for (const h of get(true)) (outer.find((o) => inRing(o.R, h[0][0], h[0][1])) || { holes: [] }).holes.push(h);
  return outer;
}

function kindOf(t) {
  if (t.natural === 'water' || t.waterway === 'riverbank') return 'water';
  if (t.natural === 'wood' || t.landuse === 'forest') return 'wood';
  if (t.landuse === 'farmland') return 'acker';
  if (/^(grass|meadow|village_green|greenfield|vineyard)$/.test(t.landuse) || t.leisure === 'pitch' || /^(grassland|heath|scrub)$/.test(t.natural)) return 'wiese';
  if (/^(park|garden|golf_course)$/.test(t.leisure) || /^(cemetery|recreation_ground|allotments|orchard)$/.test(t.landuse)) return 'park';
  if (t.landuse === 'residential') return 'wohnen';
  if (/^(industrial|commercial|retail|railway|garages|farmyard)$/.test(t.landuse) || t.place === 'square' || t.amenity === 'parking' || t.highway === 'pedestrian') return 'pflaster';
  return null;
}

const N = 256;
// Rot: Wasser 255, Pflaster 128, Wohngebiet 40 - Gruen: Park 255, Wiese 205, Wald 128 - Blau: Acker 180..255 = Richtung der Reihen
const PAINT = { water: '#ff0000', pflaster: '#800000', wohnen: '#280000', park: '#00ff00', wiese: '#00cd00', wood: '#008000' };

export class Land {
  constructor(world) {
    this.world = world; this.areas = []; this.seen = new Set(); this.tiles = null; // tiles: geladene Kacheln (Autobahn), null = alles bekannt
    this.none = new THREE.DataTexture(new Uint8Array(4), 1, 1); this.none.needsUpdate = true;
  }

  add(el) {
    const t = el.tags || {}, kind = kindOf(t), id = el.type + el.id;
    if (!kind || this.seen.has(id)) return null;
    this.seen.add(id);
    const rings = ringsOf(el, this.world.proj);
    if (!rings.length) return null;
    const a = { kind, water: kind === 'water', rings: rings.map((o) => o.R), holes: rings.flatMap((o) => o.holes), bbox: bboxOf(rings.flatMap((o) => o.R)), A: rings.reduce((s, o) => s + Math.abs(area2(o.R)), 0) };
    if (kind === 'acker') { // Saatreihen laufen entlang der laengsten Kante
      let L = 0, w = 0;
      for (const R of a.rings) for (let i = 1; i < R.length; i++) { const dx = R[i][0] - R[i - 1][0], dz = R[i][1] - R[i - 1][1], l = Math.hypot(dx, dz); if (l > L) { L = l; w = (Math.atan2(dz, dx) + Math.PI) % Math.PI; } }
      a.paint = `rgb(0,0,${180 + Math.floor((w / Math.PI) * 74.9)})`;
    } else a.paint = PAINT[kind];
    this.areas.push(a);
    return a.bbox;
  }

  * addSteps(elements) { let n = 0; for (const el of elements) { this.add(el); if (++n % 40 === 0) yield; } }

  // Karte der Kachel: {data, tex, at(x, z)} oder null
  map(x0, z0, size) {
    const list = this.areas.filter((a) => a.bbox.maxX > x0 && a.bbox.minX < x0 + size && a.bbox.maxZ > z0 && a.bbox.minZ < z0 + size);
    if (!list.length) return null;
    // Grosses zuerst, Kleines darueber, Wasser zuletzt
    list.sort((a, b) => a.water - b.water || b.A - a.A);
    if (!this.ctx) { const c = document.createElement('canvas'); c.width = c.height = N; this.ctx = c.getContext('2d', { willReadFrequently: true }); }
    const x = this.ctx, k = N / size;
    x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = '#000'; x.fillRect(0, 0, N, N); x.setTransform(k, 0, 0, k, -x0 * k, -z0 * k);
    for (const a of list) {
      x.fillStyle = a.paint; x.beginPath();
      for (const R of [...a.rings, ...a.holes]) { R.forEach((p, i) => (i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1]))); x.closePath(); }
      x.fill('evenodd');
    }
    const data = new Uint8Array(x.getImageData(0, 0, N, N).data.buffer), tex = new THREE.DataTexture(data, N, N);
    Object.assign(tex, { minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: 4, needsUpdate: true });
    const at = (px, pz) => {
      const i = Math.max(0, Math.min(N - 1, ((px - x0) * k) | 0)), j = Math.max(0, Math.min(N - 1, ((pz - z0) * k) | 0)), o = (j * N + i) * 4, r = data[o], g = data[o + 1];
      return data[o + 2] > 150 ? 'acker' : r > 190 ? 'water' : r > 90 ? 'pflaster' : g > 230 ? 'park' : g > 165 ? 'wiese' : Math.abs(g - 128) < 5 ? 'wood' : Math.abs(r - 40) < 4 && g < 5 ? 'wohnen' : g + r + data[o + 2] > 8 ? 'rand' : null; // Zwischenwerte: weichgezeichneter Rand
    };
    return { data, tex, at };
  }
}
