// OSM-Autobahndaten ueber die Overpass-API (mit Cache im Browser).
import { buildMockCity, buildMockElements } from './mock.js';

const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];
const CACHE = 'autobahn-vr-osm-v1';
const HW = 'motorway|motorway_link|trunk|trunk_link';

export const TILE = 0.1; // Grad
export const CITY_TILE = 0.02; // Stadt: kleine Kacheln, weil Gebaeude viele Daten sind

export function tileKey(lat, lon, T = TILE) {
  return `${Math.floor(lat / T)}_${Math.floor(lon / T)}`;
}
export function tileBBox(key, T = TILE) {
  const [a, b] = key.split('_').map(Number);
  return { s: a * T, w: b * T, n: (a + 1) * T, e: (b + 1) * T };
}

const r4 = (v) => v.toFixed(4);

// Stadt: Strassen, Gebaeude, Gruen, Wasser und Baeume
const cityQuery = (b) => {
  const parts = [
    'way["highway"~"^(motorway|trunk|primary|secondary|tertiary|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link|unclassified|residential|living_street)$"]["area"!="yes"]',
    'way["building"]["building"!~"^(roof|no)$"]["location"!="underground"]', 'relation["building"]["type"="multipolygon"]',
    'way["leisure"~"^(park|garden|pitch)$"]', 'relation["leisure"="park"]["type"="multipolygon"]',
    'way["landuse"~"^(grass|forest|cemetery|meadow|recreation_ground|village_green)$"]',
    'way["natural"~"^(water|wood)$"]', 'relation["natural"="water"]["type"="multipolygon"]', 'node["natural"="tree"]',
  ];
  return `[out:json][timeout:60];(${parts.map((p) => `${p}(${b});`).join('')});out geom;`;
};

export async function fetchWays(bb, { mock = false, city = false, onStatus } = {}) {
  if (mock && city) return buildMockCity();
  if (mock) return mock.elements ? mock.elements() : buildMockElements(bb);
  const box = [bb.s, bb.w, bb.n, bb.e].map(r4).join();
  const only = (l) => (city ? l : l.filter((e) => e.type === 'way'));
  const q = city ? cityQuery(box) : `[out:json][timeout:90];way["highway"~"^(${HW})$"](${box});out body geom;`;
  const qs = '?data=' + encodeURIComponent(q);

  let cache = null;
  try { cache = await caches.open(CACHE); } catch { /* kein Cache (z.B. http) */ }
  if (cache) {
    const hit = await cache.match(ENDPOINTS[0] + qs);
    if (hit) return only((await hit.json()).elements);
  }

  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    for (const ep of ENDPOINTS) {
      try {
        onStatus?.(`Lade ${city ? 'Stadt' : 'Autobahnen'} (${new URL(ep).host}) …`);
        const res = await fetch(ep + qs);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const text = await res.text();
        const json = JSON.parse(text);
        if (cache && !json.remark) {
          cache.put(ENDPOINTS[0] + qs, new Response(text, { headers: { 'content-type': 'application/json' } }))
            .catch(() => {});
        }
        if (/runtime error/.test(json.remark || '') && !json.elements.length) throw new Error(json.remark);
        return only(json.elements);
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
