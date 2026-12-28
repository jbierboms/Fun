// OSM-Autobahndaten ueber die Overpass-API (mit Cache im Browser).
import { parseOsm } from './background.js';
import { buildMockCity, buildMockElements, buildMockLand } from './mock.js';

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
    'way["building:part"]["building:part"!~"^(roof|no)$"]', 'relation["building:part"]["type"="multipolygon"]',
    'way["man_made"~"^(tower|chimney|water_tower|obelisk)$"]', 'node["man_made"~"^(tower|chimney|water_tower|obelisk)$"]',
    'node["highway"~"^(stop|give_way)$"]', 'way["highway"="pedestrian"]["area"="yes"]', 'way["place"="square"]', 'way["amenity"="parking"]', 'relation["landuse"~"^(farmland|forest|meadow|grass)$"]["type"="multipolygon"]',
    'way["leisure"~"^(park|garden|pitch|golf_course)$"]', 'relation["leisure"="park"]["type"="multipolygon"]',
    'way["landuse"~"^(grass|forest|farmland|farmyard|cemetery|meadow|recreation_ground|village_green|greenfield|allotments|orchard|vineyard|residential|industrial|commercial|retail|railway)$"]',
    'way["natural"~"^(water|wood|grassland|heath|scrub)$"]', 'relation["natural"="water"]["type"="multipolygon"]', 'node["natural"="tree"]',
  ];
  // Rampen und die Strassen daran immer zusammen, auch wenn die Kachelgrenze durch die Anschlussstelle laeuft
  const big = '"highway"~"^(motorway_link|trunk|primary|secondary|tertiary|unclassified|primary_link|secondary_link|tertiary_link)$"';
  return `[out:json][timeout:60];way[${big}](${b})->.x;node(w.x)->.n;(${parts.map((p) => `${p}(${b});`).join('')}way(bn.n)[${big}];);out geom;`;
};

// Autobahn: Wiesen, Aecker, Wald, Wasser und Ortschaften rundum
export const LAND_TILE = 0.05;
const landQuery = (b) => `[out:json][timeout:60];(way["landuse"~"^(farmland|meadow|grass|forest|residential|industrial|commercial|orchard|vineyard|farmyard)$"](${b});relation["landuse"~"^(farmland|meadow|forest|residential)$"]["type"="multipolygon"](${b});way["natural"~"^(water|wood|grassland|heath|scrub)$"](${b});relation["natural"~"^(water|wood)$"]["type"="multipolygon"](${b}););out geom;`;

// Autobahnen, dazu die Strassen an den Auffahrten: was eine Rampe beruehrt und drei Strassenstuecke weiter
const CONNECT = 'primary|secondary|tertiary|unclassified|primary_link|secondary_link|tertiary_link', HOPS = 3;
const roadQuery = (b) => `[out:json][timeout:90];way["highway"~"^(${HW})$"](${b})->.a;way.a["highway"~"_link$"]->.s;${`node(w.s)->.n;way(bn.n)["highway"~"^(${CONNECT})$"]->.s;(.a;.s;)->.a;`.repeat(HOPS)}.a out body geom;`;

export async function fetchWays(bb, { mock = false, city = false, land = false, onStatus } = {}) {
  if (land && mock) return mock === true ? buildMockLand() : [];
  if (mock && city) return buildMockCity();
  if (mock) return mock.elements ? mock.elements() : buildMockElements(bb);
  const box = [bb.s, bb.w, bb.n, bb.e].map(r4).join();
  const only = (l) => (city || land ? l : l.filter((e) => e.type === 'way'));
  const plain = `[out:json][timeout:90];way["highway"~"^(${HW})$"](${box});out body geom;`, q = land ? landQuery(box) : city ? cityQuery(box) : roadQuery(box);
  const qs = '?data=' + encodeURIComponent(q);

  let cache = null;
  try { cache = await caches.open(CACHE); } catch { /* kein Cache (z.B. http) */ }
  if (cache) {
    const hit = await cache.match(ENDPOINTS[0] + qs);
    if (hit) return only((await parseOsm(await hit.arrayBuffer())).elements);
  }

  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    // zweiter Durchgang: nur die Autobahnen, das schaffen auch ueberlastete Server
    const qs = '?data=' + encodeURIComponent(!attempt || land || city ? q : plain);
    for (const ep of ENDPOINTS) {
      try {
        onStatus?.(`Lade ${city ? 'Stadt' : 'Autobahnen'} (${new URL(ep).host}) …`);
        const res = await fetch(ep + qs, { signal: AbortSignal.timeout(attempt ? 90000 : 30000) });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const json = await parseOsm(await res.arrayBuffer());
        if (cache && !json.remark) {
          cache.put(ENDPOINTS[0] + qs, new Response(json.buf, { headers: { 'content-type': 'application/json' } }))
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

// Adresssuche: "Strasse Hausnummer, Ort", Ort oder "Breite, Laenge".
// near = {lat, lon}: Treffer in der Naehe bevorzugen. Rueckgabe [{name, sub, lat, lon, street, exact}]
export async function searchPlace(text, near = null) {
  const m = text.match(/^\s*(-?\d+(?:\.\d+)?)\s*[,; ]\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (m && Math.abs(m[1]) <= 90 && Math.abs(m[2]) <= 180) return [{ name: `${m[1]}, ${m[2]}`, sub: 'Koordinaten', lat: +m[1], lon: +m[2], street: '', exact: true }];
  const wantNr = /\p{L}[^,]*\s\d+\s*[a-z]?\s*(,|$)/iu.test(text);
  const make = (a, lat, lon, full) => {
    const street = a.road || a.pedestrian || '', nr = a.house_number || '', town = a.city || a.town || a.village || a.municipality || a.county || '';
    const parts = (full || '').split(',').map((v) => v.trim());
    const head = street ? `${street}${nr ? ' ' + nr : ''}` : parts[0], sub = [[a.postcode, town].filter(Boolean).join(' '), a.suburb && a.suburb !== town ? a.suburb : '', a.country].filter(Boolean).join(', ');
    return { name: town && town !== head ? `${head}, ${town}` : head, sub: (parts[0] && parts[0] !== nr && parts[0] !== street && parts[0] !== head ? parts[0] + ' · ' : '') + sub, lat: +lat, lon: +lon, street, exact: !wantNr || !!nr };
  };
  const nominatim = async () => {
    const box = near ? `&viewbox=${near.lon - 0.25},${near.lat + 0.17},${near.lon + 0.25},${near.lat - 0.17}` : '';
    const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=6${box}&q=${encodeURIComponent(text)}`, { headers: { 'Accept-Language': 'de' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return (await res.json()).map((r) => make(r.address || {}, r.lat, r.lon, r.display_name));
  };
  const photon = async () => {
    const res = await fetch(`https://photon.komoot.io/api/?limit=6&lang=de${near ? `&lat=${near.lat}&lon=${near.lon}` : ''}&q=${encodeURIComponent(text)}`);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return (await res.json()).features.map(({ properties: p, geometry: g }) => make({ road: p.street || (p.type === 'street' ? p.name : ''), house_number: p.housenumber, city: p.city || (p.type === 'city' ? p.name : ''), postcode: p.postcode, country: p.country }, g.coordinates[1], g.coordinates[0], p.name || ''));
  };
  let list = [], err = null;
  // Kennt der erste Dienst die Hausnummer nicht, darf der zweite es versuchen
  for (const f of [nominatim, photon]) {
    try { list = [...list, ...(await f())]; } catch (e) { err = e; console.warn('Adresssuche', e.message); }
    if (list.some((r) => r.exact)) break;
  }
  if (!list.length && err) throw err;
  const seen = new Set();
  return list.sort((a, b) => b.exact - a.exact).filter((r) => { const k = r.name + r.lat.toFixed(3) + r.lon.toFixed(3); return !seen.has(k) && seen.add(k); }).slice(0, 7)
    .map((r) => (r.exact ? r : { ...r, sub: 'Hausnummer nicht gefunden · ' + r.sub }));
}
