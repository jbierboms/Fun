// OSM-Autobahndaten ueber die Overpass-API (mit Cache im Browser).
import { buildMockElements } from './mock.js';

const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];
const CACHE = 'autobahn-vr-osm-v1';
const HW = 'motorway|motorway_link|trunk|trunk_link';

export const TILE = 0.1; // Grad

export function tileKey(lat, lon) {
  return `${Math.floor(lat / TILE)}_${Math.floor(lon / TILE)}`;
}
export function tileBBox(key) {
  const [a, b] = key.split('_').map(Number);
  return { s: a * TILE, w: b * TILE, n: (a + 1) * TILE, e: (b + 1) * TILE };
}

const r4 = (v) => v.toFixed(4);

export async function fetchWays(bb, { mock = false, onStatus } = {}) {
  if (mock) return mock.elements ? mock.elements() : buildMockElements(bb);
  const q = `[out:json][timeout:90];way["highway"~"^(${HW})$"](${r4(bb.s)},${r4(bb.w)},${r4(bb.n)},${r4(bb.e)});out body geom;`;
  const qs = '?data=' + encodeURIComponent(q);

  let cache = null;
  try { cache = await caches.open(CACHE); } catch { /* kein Cache (z.B. http) */ }
  if (cache) {
    const hit = await cache.match(ENDPOINTS[0] + qs);
    if (hit) return (await hit.json()).elements.filter((e) => e.type === 'way');
  }

  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    for (const ep of ENDPOINTS) {
      try {
        onStatus?.(`Lade Autobahnen (${new URL(ep).host}) …`);
        const res = await fetch(ep + qs);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const text = await res.text();
        const json = JSON.parse(text);
        if (cache) {
          cache.put(ENDPOINTS[0] + qs, new Response(text, { headers: { 'content-type': 'application/json' } }))
            .catch(() => {});
        }
        return json.elements.filter((e) => e.type === 'way');
      } catch (e) {
        lastErr = e;
        console.warn('Overpass fehlgeschlagen', ep, e);
      }
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw lastErr;
}

// Ortssuche ueber Nominatim
export async function searchPlace(text) {
  const url = 'https://nominatim.openstreetmap.org/search?format=json&limit=5&q=' + encodeURIComponent(text);
  const res = await fetch(url, { headers: { 'Accept-Language': 'de' } });
  if (!res.ok) throw new Error('Suche fehlgeschlagen');
  return (await res.json()).map((r) => ({ name: r.display_name, lat: +r.lat, lon: +r.lon }));
}
