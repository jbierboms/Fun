// Startorte fuer freie Fahrt und Strecken fuers Zeitrennen.
// Koordinaten sind Naeherungen – das Spiel rastet auf die naechste Autobahn ein.
import { MOCK_ORIGIN } from './mock.js';
import { Projection } from './util.js';

export const PLACES = [
  { id: 'fra', name: 'Frankfurter Kreuz (A 3 / A 5)', lat: 50.0535, lon: 8.6305 },
  { id: 'avus', name: 'Berlin – AVUS (A 115)', lat: 52.4690, lon: 13.2400 },
  { id: 'hh', name: 'Hamburg – Elbtunnel (A 7)', lat: 53.5520, lon: 9.9320 },
  { id: 'koeln', name: 'Kölner Ring (A 3)', lat: 50.9520, lon: 7.0450 },
  { id: 'ruhr', name: 'Ruhrschnellweg (A 40)', lat: 51.4560, lon: 7.0600 },
  { id: 'a7', name: 'Kasseler Berge (A 7)', lat: 51.2650, lon: 9.5700 },
  { id: 'a8', name: 'Albaufstieg (A 8)', lat: 48.5900, lon: 9.6100 },
  { id: 'a9', name: 'Altmühltal (A 9)', lat: 49.0450, lon: 11.3700 },
  { id: 'brenner', name: 'Brennerautobahn (A 13, Tirol)', lat: 47.2117, lon: 11.3989 },
  { id: 'gotthard', name: 'Leventina (A 2, Schweiz)', lat: 46.4790, lon: 8.7950 },
  { id: 'mock', name: 'Testgelände (offline, ohne Karte)', lat: MOCK_ORIGIN.lat, lon: MOCK_ORIGIN.lon, mock: true },
];

export const CITIES = [
  { id: 'berlin', name: 'Berlin – Siegessäule', lat: 52.5145, lon: 13.3501 },
  { id: 'hamburg', name: 'Hamburg – Speicherstadt', lat: 53.5445, lon: 9.9950 },
  { id: 'muenchen', name: 'München – Ludwigstraße', lat: 48.1480, lon: 11.5790 },
  { id: 'koeln', name: 'Köln – Innenstadt', lat: 50.9380, lon: 6.9500 },
  { id: 'frankfurt', name: 'Frankfurt – Bankenviertel', lat: 50.1120, lon: 8.6700 },
  { id: 'wien', name: 'Wien – Ringstraße', lat: 48.2060, lon: 16.3640 },
  { id: 'zuerich', name: 'Zürich – Bahnhofquai', lat: 47.3760, lon: 8.5430 },
  { id: 'paris', name: 'Paris – Champs-Élysées', lat: 48.8725, lon: 2.2985 },
  { id: 'rom', name: 'Rom – Kolosseum', lat: 41.8915, lon: 12.4920 },
  { id: 'barcelona', name: 'Barcelona – Eixample', lat: 41.3925, lon: 2.1650 },
  { id: 'newyork', name: 'New York – Midtown', lat: 40.7560, lon: -73.9840 },
  { id: 'sf', name: 'San Francisco – Russian Hill', lat: 37.8020, lon: -122.4190 },
  { id: 'mock', name: 'Teststadt (offline, ohne Karte)', lat: MOCK_ORIGIN.lat, lon: MOCK_ORIGIN.lon, mock: true },
];

const mp = new Projection(MOCK_ORIGIN.lat, MOCK_ORIGIN.lon);
const mockAt = (s) => {
  const x = 600 * Math.sin(s / 2500) + 250 * Math.sin(s / 900) + 9;
  return mp.toLatLon(x, 10000 - s);
};

// Modus Rennstrecke (Verlauf in circuits.js)
export const CIRCUIT_LIST = [
  { id: 'c-stadion', name: 'Stadionkurs', desc: '3,0 km · flach, lange Geraden, eine Haarnadel', circuit: 'stadion' },
  { id: 'c-kurven', name: 'Kurvenlabor', desc: '1,9 km · eng und technisch, zum Üben', circuit: 'kurven' },
  { id: 'c-eifel', name: 'Eifelring', desc: '5,0 km · hügelig und kurvig', circuit: 'eifel' },
  { id: 'c-alpen', name: 'Alpenring', desc: '4,7 km · bergauf, bergab, Spitzkehren', circuit: 'alpen' },
  { id: 'c-kueste', name: 'Küstenkurs', desc: '5,4 km · schnelle, weite Bögen', circuit: 'kueste' },
  { id: 'c-wald', name: 'Waldschleife', desc: '9,9 km · lang, 30 Kurven, viel Auf und Ab', circuit: 'wald' },
];
export const LAPS = [[0, 'freies Training'], [1, '1 Runde'], [3, '3 Runden'], [5, '5 Runden'], [10, '10 Runden']];
// Bestzeiten je Rundenzahl getrennt; 3 Runden ohne Zusatz (so hiessen sie bisher)
export const lapId = (id, laps) => (laps === 3 ? id : `${id}-${laps}`);

export const TRACKS = [
  { id: 'avus', name: 'AVUS', desc: 'Berlin, A 115 – die alte Rennstrecke, schnurgerade', start: [52.4985, 13.2780], end: [52.4330, 13.1990] },
  { id: 'a8', name: 'Albaufstieg', desc: 'A 8 Aichelberg → Hohenstadt, kurvig bergauf', start: [48.6310, 9.5700], end: [48.5430, 9.6700] },
  { id: 'a9', name: 'Altmühl-Sprint', desc: 'A 9 Allersberg → Greding, lang und schnell', start: [49.2300, 11.2550], end: [49.0480, 11.3700] },
  { id: 'brenner', name: 'Europabrücke', desc: 'A 13 Innsbruck-Süd → Steinach, über die Europabrücke', start: [47.2370, 11.3960], end: [47.0950, 11.4700] },
  { id: 'gotthard', name: 'Leventina', desc: 'A 2 Airolo → Faido, Alpental', start: [46.5250, 8.6150], end: [46.4800, 8.7950] },
  { id: 'ruhr', name: 'Ruhrpott-Runde', desc: 'A 40 Essen → Bochum, Stadtautobahn', start: [51.4500, 7.0250], end: [51.4740, 7.1800] },
  { id: 'mock', name: 'Teststrecke', desc: 'Offline-Testgelände mit Brücke und Tunnel', start: (() => { const p = mockAt(500); return [p.lat, p.lon]; })(), end: (() => { const p = mockAt(19500); return [p.lat, p.lon]; })(), mock: true },
];
