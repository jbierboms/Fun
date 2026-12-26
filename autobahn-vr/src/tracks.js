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
  { id: 'c-eifel', name: '🏁 Rennstrecke: Eifelring (freies Fahren)', circuit: 'eifel' },
  { id: 'c-stadion', name: '🏁 Rennstrecke: Stadionkurs (freies Fahren)', circuit: 'stadion' },
  { id: 'mock', name: 'Testgelände (offline, ohne Karte)', lat: MOCK_ORIGIN.lat, lon: MOCK_ORIGIN.lon, mock: true },
];

const mp = new Projection(MOCK_ORIGIN.lat, MOCK_ORIGIN.lon);
const mockAt = (s) => {
  const x = 600 * Math.sin(s / 2500) + 250 * Math.sin(s / 900) + 9;
  return mp.toLatLon(x, 10000 - s);
};

export const TRACKS = [
  { id: 'c-eifel', name: '🏁 Eifelring', desc: 'Rennstrecke, 5,0 km, hügelig und kurvig – 3 Runden', circuit: 'eifel', laps: 3 },
  { id: 'c-stadion', name: '🏁 Stadionkurs', desc: 'Rennstrecke, 3,0 km, lange Geraden, Haarnadel – 3 Runden', circuit: 'stadion', laps: 3 },
  { id: 'avus', name: 'AVUS', desc: 'Berlin, A 115 – die alte Rennstrecke, schnurgerade', start: [52.4985, 13.2780], end: [52.4330, 13.1990] },
  { id: 'a8', name: 'Albaufstieg', desc: 'A 8 Aichelberg → Hohenstadt, kurvig bergauf', start: [48.6310, 9.5700], end: [48.5430, 9.6700] },
  { id: 'a9', name: 'Altmühl-Sprint', desc: 'A 9 Allersberg → Greding, lang und schnell', start: [49.2300, 11.2550], end: [49.0480, 11.3700] },
  { id: 'brenner', name: 'Europabrücke', desc: 'A 13 Innsbruck-Süd → Steinach, über die Europabrücke', start: [47.2370, 11.3960], end: [47.0950, 11.4700] },
  { id: 'gotthard', name: 'Leventina', desc: 'A 2 Airolo → Faido, Alpental', start: [46.5250, 8.6150], end: [46.4800, 8.7950] },
  { id: 'ruhr', name: 'Ruhrpott-Runde', desc: 'A 40 Essen → Bochum, Stadtautobahn', start: [51.4500, 7.0250], end: [51.4740, 7.1800] },
  { id: 'mock', name: 'Teststrecke', desc: 'Offline-Testgelände mit Brücke und Tunnel', start: (() => { const p = mockAt(500); return [p.lat, p.lon]; })(), end: (() => { const p = mockAt(19500); return [p.lat, p.lon]; })(), mock: true },
];
