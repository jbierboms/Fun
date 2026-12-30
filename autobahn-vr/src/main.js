// Autobahn VR – Hauptprogramm
import * as THREE from 'three';
import { Projection, clamp, damp } from './util.js';
import { Elevation } from './elevation.js';
import { LAND_TILE, fetchWays, tileKey, tileBBox, TILE as TILE_HWY, CITY_TILE, searchPlace } from './osm.js';
import { RoadNetwork, makeRoadMaterial } from './roads.js';
import { Terrain } from './terrain.js';
import { Sky, PALETTES } from './sky.js';
import { Bike } from './bike.js';
import { buildBikeModel, LIVERIES } from './bikemodels.js';
import { SPECS } from './specs.js';
import { Input } from './input.js';
import { SpeedFx } from './speedfx.js';
import { EngineAudio } from './audio.js';
import { Hud } from './hud.js';
import { Scenery } from './scenery.js';
import { Traffic } from './traffic.js';
import { Race, LapTimer, buildRoute, bestLap, bestTime } from './race.js';
import { circuitMap, circuitSource, buildDecor, lapPoints } from './circuits.js';
import { City } from './city.js';
import { Navi } from './nav.js';
import { Land } from './land.js';
import { Signs } from './signs.js';
import { VrMenu, LoadScene } from './vrmenu.js';
import { PLACES, CITIES, TRACKS, CIRCUIT_LIST, LAPS, lapId } from './tracks.js';
import { Spring, formatTime } from './util.js';
import { Perf, quality } from './quality.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);

// ---------- Einstellungen ----------
const SETTINGS_KEY = 'avr-settings';
const defaults = { circuit: 'c-stadion', laps: 3, vrSteer: 'koerper', xrRes: 1, engineBrake: 1, mode: 'free', place: 'fra', track: 'avus', palette: 'abend', traffic: true, vignette: 0.6, cam: 'horizont', camSoft: 'mittel', gearbox: 'auto', city: 'berlin', customCity: null, parked: 'wenig', gfx: 'mittel', sens: 1, livery: 'rot', bike: 'sport', custom: null };
let settings = { ...defaults };
try { Object.assign(settings, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')); } catch { /* egal */ }
if (settings.tilt) settings.cam = 'leicht'; // alte Einstellung
delete settings.tilt;
// Rennstrecken haben einen eigenen Modus
if (/^c-/.test(settings.track)) { if (settings.mode === 'race') Object.assign(settings, { mode: 'circuit', circuit: settings.track, laps: 3 }); settings.track = defaults.track; }
if (/^c-/.test(settings.place)) { if (settings.mode === 'free') Object.assign(settings, { mode: 'circuit', circuit: settings.place, laps: 0 }); settings.place = defaults.place; }
const mapped = (m) => m === 'free' || m === 'city'; // Modi mit frei waehlbarem Ort
const save = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));

const pickPlace = (S, r) => { const c = S.mode === 'city'; S[c ? 'customCity' : 'custom'] = { name: r.name, lat: r.lat, lon: r.lon, street: r.street }; S[c ? 'city' : 'place'] = 'custom'; };

// Suchergebnisse als Knoepfe (Startseite und Navi)
async function showResults(out, q, near, pick) {
  out.textContent = 'Suche …';
  try {
    const res = await searchPlace(q, near);
    out.textContent = res.length ? '' : 'Nichts gefunden. Schreibweise prüfen oder Ort ergänzen.';
    for (const r of res) {
      const b = document.createElement('button'), i = document.createElement('small');
      b.type = 'button'; b.textContent = r.name; i.textContent = r.sub; b.append(document.createElement('br'), i);
      b.onclick = () => { out.textContent = ''; pick(r); };
      out.appendChild(b);
    }
  } catch (err) { out.textContent = 'Suche fehlgeschlagen: ' + err.message; }
}

// ---------- Menue ----------
function setupMenu() {
  const placeSel = $('place');
  const cityMode = () => settings.mode === 'city';
  const fillPlaces = () => {
    placeSel.innerHTML = '';
    for (const p of cityMode() ? CITIES : PLACES) placeSel.add(new Option(p.name, p.id));
    const cu = cityMode() ? settings.customCity : settings.custom;
    if (cu) placeSel.add(new Option('Eigener Ort: ' + cu.name, 'custom'));
    placeSel.value = cityMode() ? settings.city : settings.place;
    if (!placeSel.value) placeSel.selectedIndex = 0;
    $('results').innerHTML = '';
  };
  const keepPlace = () => { if (!mapped(settings.mode)) return; settings[cityMode() ? 'city' : 'place'] = placeSel.value; };
  placeSel.onchange = keepPlace;
  const currentPlace = () => (placeSel.value === 'custom' ? (cityMode() ? settings.customCity : settings.custom) : (cityMode() ? CITIES : PLACES).find((p) => p.id === placeSel.value));

  const list = $('tracks');
  const renderTracks = () => {
    list.innerHTML = '';
    for (const t of TRACKS) {
      const b = bestTime(t.id);
      const el = document.createElement('label');
      el.className = 'track' + (settings.track === t.id ? ' sel' : '');
      el.innerHTML = `<input type="radio" name="track" value="${t.id}" ${settings.track === t.id ? 'checked' : ''}>
        <b>${t.name}</b><span>${t.desc}</span><em>${b ? 'Bestzeit ' + formatTime(b) : 'noch keine Zeit'}</em>`;
      el.querySelector('input').onchange = () => { settings.track = t.id; renderTracks(); };
      list.appendChild(el);
    }
  };
  renderTracks();

  const circ = $('circuits'), lapSel = $('laps');
  for (const [v, l] of LAPS) lapSel.add(new Option(l, v));
  const renderCircuits = () => {
    circ.innerHTML = ''; lapSel.value = String(settings.laps);
    for (const t of CIRCUIT_LIST) {
      const b = settings.laps ? bestTime(lapId(t.id, settings.laps)) : bestLap(t.id), el = document.createElement('label');
      el.className = 'track circuit' + (settings.circuit === t.id ? ' sel' : '');
      el.innerHTML = `<input type="radio" name="circuit" value="${t.id}" ${settings.circuit === t.id ? 'checked' : ''}>${circuitMap(t.circuit)}
        <div><b>${t.name}</b><span>${t.desc}</span><em>${b ? (settings.laps ? 'Bestzeit ' : 'schnellste Runde ') + formatTime(b) : 'noch keine Zeit'}</em></div>`;
      el.querySelector('input').onchange = () => { settings.circuit = t.id; renderCircuits(); };
      circ.appendChild(el);
    }
  };
  lapSel.onchange = () => { settings.laps = +lapSel.value; renderCircuits(); };
  renderCircuits();

  const setMode = (m) => {
    settings.mode = m;
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.dataset.mode === m));
    $('panel-free').hidden = !mapped(m);
    $('panel-circuit').hidden = m !== 'circuit';
    $('street').hidden = m !== 'city';
    if (mapped(m)) fillPlaces();
    $('panel-race').hidden = m !== 'race';
  };
  document.querySelectorAll('.tab').forEach((t) => (t.onclick = () => setMode(t.dataset.mode)));
  setMode(settings.mode);

  const pal = $('palette');
  for (const [k, p] of Object.entries(PALETTES)) pal.add(new Option(p.label, k));
  pal.value = settings.palette;
  const liv = $('livery');
  for (const [k, l] of Object.entries(LIVERIES)) liv.add(new Option(l.label, k));
  liv.value = settings.livery;
  const bk = $('bike');
  for (const [k, b] of Object.entries(SPECS)) bk.add(new Option(b.label, k));
  bk.value = SPECS[settings.bike] ? settings.bike : 'sport';
  const bkOut = () => { $('bikedesc').textContent = SPECS[bk.value].desc; };
  bk.onchange = bkOut; bkOut();
  $('traffic').checked = settings.traffic;
  $('cam').value = settings.cam;
  $('gearbox').value = settings.gearbox;
  $('enginebrake').value = settings.engineBrake;
  $('parked').value = settings.parked;
  $('gfx').value = settings.gfx;
  $('xrres').value = settings.xrRes;
  $('vignette').value = String(settings.vignette);
  $('vrsteer').value = settings.vrSteer;
  $('sens').value = String(settings.sens);
  const sensOut = () => { $('sensv').textContent = Math.round(parseFloat($('sens').value) * 100) + ' %'; };
  $('sens').oninput = sensOut; sensOut();

  $('search').onsubmit = (e) => {
    e.preventDefault();
    const st = $('street').value.trim(), town = $('q').value.trim(), cur = currentPlace(), known = cur && placeSel.value !== 'custom' && !cur.mock ? cur.name.split(' – ')[0] : '';
    // Strasse ohne Ort: in der gerade ausgewaehlten Stadt suchen
    const q = [cityMode() ? st : '', town || (cityMode() && st ? known : '')].filter(Boolean).join(', ');
    if (q) showResults($('results'), q, !town && cur ? cur : null, (r) => { pickPlace(settings, r); fillPlaces(); });
  };
  $('geo').onclick = () => {
    navigator.geolocation?.getCurrentPosition((p) => {
      $('q').value = `${p.coords.latitude.toFixed(5)}, ${p.coords.longitude.toFixed(5)}`;
      $('search').requestSubmit();
    }, () => alert('Standort nicht verfügbar.'));
  };

  const go = () => {
    keepPlace();
    settings.palette = pal.value;
    settings.livery = $('livery').value;
    settings.bike = $('bike').value;
    settings.traffic = $('traffic').checked;
    settings.cam = $('cam').value;
    settings.gearbox = $('gearbox').value;
    settings.engineBrake = +$('enginebrake').value;
    settings.parked = $('parked').value;
    settings.gfx = $('gfx').value;
    settings.xrRes = +$('xrres').value;
    settings.vignette = parseFloat($('vignette').value);
    settings.vrSteer = $('vrsteer').value;
    settings.sens = parseFloat($('sens').value);
    save();
  };
  $('start').onclick = () => { go(); launch(); };
  $('startvr').onclick = async () => {
    go();
    await launch(); // erst fertig laden, dann VR: im Headset gibt es sonst waehrenddessen kaum neue Bilder
    if (!G) return;
    G.paused = true; $('vrgo').hidden = false; $('vrgo-ok').focus();
  };
  const ready = () => { $('vrgo').hidden = true; if (G) G.paused = false; };
  $('vrgo-no').onclick = ready;
  $('vrgo-ok').onclick = async () => { try { await enterVr(); ready(); } catch (e) { ready(); G?.hud.message('VR ließ sich nicht starten', e.message, 6, '#ff9060'); } };
  vrSupport().then((ok) => { $('startvr').hidden = !ok; $('novr').hidden = ok; });
  padMenu();
  if (params.get('autostart')) $('start').click();
}

const vrSupport = () => (navigator.xr?.isSessionSupported('immersive-vr') || Promise.resolve(false)).catch(() => false);

async function enterVr() {
  const { renderer } = R;
  R.xrScale = clamp(+settings.xrRes || 1, 0.5, 1);
  renderer.xr.setFramebufferScaleFactor(R.xrScale);
  const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] });
  await renderer.xr.setSession(session);
}
// Startseite mit dem Controller bedienen: Stick/Kreuz waehlt, A drueckt, links/rechts aendert, Start faehrt los
function padMenu() {
  const pad = Input.prototype.pad, prev = {}, held = { k: '', at: 0 };
  const poll = () => {
    if ($('menu').hidden) return;
    requestAnimationFrame(poll);
    const p = $('start').disabled ? null : pad(), once = (k, on) => { const e = on && !prev[k]; prev[k] = on; return e; };
    if (!p) return;
    $('padinfo').hidden = false;
    const x = p.dx || p.x, y = p.dy || p.y, now = performance.now(), k = Math.abs(y) > 0.6 ? 'y' + Math.sign(y) : Math.abs(x) > 0.6 ? 'x' + Math.sign(x) : '';
    const list = [...document.querySelectorAll('#menu button, #menu select, #menu input')].filter((e) => !e.disabled && e.offsetParent), cur = document.activeElement, i = list.indexOf(cur);
    if (k && (k !== held.k || now > held.at)) {
      held.at = now + (k === held.k ? 150 : 400); const d = +k.slice(1);
      if (k[0] === 'x' && cur?.tagName === 'SELECT') { cur.selectedIndex = clamp(cur.selectedIndex + d, 0, cur.options.length - 1); cur.dispatchEvent(new Event('change')); }
      else if (k[0] === 'x' && cur?.type === 'range') { cur.value = parseFloat(cur.value) + d * 0.1; cur.dispatchEvent(new Event('input')); }
      else { const n = i < 0 ? $('start') : list[(i + d + list.length) % list.length]; n.focus({ focusVisible: true }); n.scrollIntoView({ block: 'nearest' }); }
    }
    held.k = k;
    if (once('a', p.a) && i >= 0) cur.click();
    if (once('s', p.start)) $('start').click();
  };
  prev.a = prev.s = true; // beim Laden gehaltene Tasten nicht werten
  poll();
}

function status(t, err = false) {
  const s = $('status');
  s.textContent = t;
  s.classList.toggle('err', err);
  R?.load.text(t);
}

// ---------- Spiel ----------
let G = null;
let R = null; // bleibt ueber Streckenwechsel hinweg bestehen: Renderer, Eingabe, VR-Menue

function setupRenderer() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local');
  renderer.xr.setFoveation(0.5);
  $('app').appendChild(renderer.domElement);
  const input = new Input(renderer), menu = new VrMenu(input), load = new LoadScene();
  R = { renderer, input, menu, load, perf: new Perf(), xrScale: 1 };
  addEventListener('resize', () => {
    if (renderer.xr.isPresenting) return;
    if (G) { G.camera.aspect = innerWidth / innerHeight; G.camera.updateProjectionMatrix(); }
    renderer.setSize(innerWidth, innerHeight);
  });
  const vrBtn = $('vr');
  vrSupport().then((ok) => {
    if (!ok) return;
    vrBtn.hidden = false;
    vrBtn.onclick = async () => {
      if (renderer.xr.isPresenting) { renderer.xr.getSession().end(); return; }
      if (menu.isOpen) R.resume();
      try { await enterVr(); } catch (e) { G?.hud.message('VR ließ sich nicht starten', e.message, 4, '#ff9060'); }
    };
  });
  renderer.xr.addEventListener('sessionstart', () => {
    vrReport(renderer.xr.getSession());
    vrBtn.textContent = 'VR beenden'; menu.flat = false; R.perf.reset(); R.perf.res = 1;
    if (!G) return;
    G.recenter = 3; G.audio.start();
    G.hud.message('Los geht’s', 'Menü: Y oder Stick drücken', 4);
  });
  renderer.xr.addEventListener('sessionend', () => {
    $('vrlog').hidden = false;
    $('vrlog').textContent = `Letzte VR-Sitzung: ${V.n} Bilder in ${((performance.now() - V.at) / 1000).toFixed(0)} s, davon ohne Kopfpose ${V.blind} · ${V.info} · Grafikfehler ${V.gln}${V.gl ? ' (' + V.gl + ')' : ''}${V.err ? ' · ' + V.err : ''}`;
    vrBtn.textContent = 'In VR fahren'; R.perf.reset(); R.perf.res = 1;
    if (menu.isOpen) menu.close();
    if (!G) { location.reload(); return; } // Laden im Headset abgebrochen
    G.paused = false; G.offset.position.set(0, 0, 0); G.offset.rotation.set(0, 0, 0);
    G.camera.aspect = innerWidth / innerHeight; renderer.setSize(innerWidth, innerHeight);
  });
  setupVrMenu();
  // Genau eine Bildschleife fuer alles, gestartet vor jeder VR-Sitzung: setAnimationLoop() waehrend einer Sitzung
  // liesse zusaetzlich die Schleife des Fensters laufen, die ausserhalb des VR-Takts in den Headset-Puffer zeichnet.
  let bad = 0;
  R.loop = null;
  renderer.setAnimationLoop(() => {
    if (!R.loop) return;
    if (renderer.xr.isPresenting) { if (!renderer.xr.getFrame()) return; vrLog(); }
    try { R.loop(); bad = 0; } catch (e) { V.err = e.message; // im Headset lesbar statt schwarz
      if (!bad) console.error(e);
      if (++bad === 20) { status('Fehler: ' + e.message, true); input.attach(load.offset); load.placed = false; R.loop = loadLoop; if (!renderer.xr.isPresenting) { $('menu').hidden = false; $('start').disabled = false; } }
    }
  });
}
// Kurzprotokoll der VR-Sitzung (Fenster "Motorrad & Grafik"), falls im Headset etwas nicht stimmt
const V = {};
function vrLog() {
  const x = R.renderer.xr, gl = R.renderer.getContext();
  V.n++; if (!x.getFrame().getViewerPose(x.getReferenceSpace())) V.blind++;
  if (V.n < 5 || V.n % 200 === 0) { const e = gl.getError(); if (e) { V.gl = e; V.gln++; } }
}
function vrReport(session) {
  const l = R.renderer.xr.getBaseLayer?.(), w = l?.framebufferWidth || l?.textureWidth, h = l?.framebufferHeight || l?.textureHeight;
  Object.assign(V, { n: 0, blind: 0, gln: 0, gl: 0, err: '', at: performance.now(), info: `${w}×${h}, ${l?.textureWidth ? 'Ebene' : 'Puffer'}, ${session?.environmentBlendMode || '?'}` });
}
function loadLoop() { // Ladeanzeige im Headset
  if (!R.renderer.xr.isPresenting) return;
  R.input.update(0.016); R.menu.update(); R.load.render(R.renderer);
}

const CAMS = [['horizont', 'Horizont bleibt gerade'], ['leicht', 'neigt sich leicht mit'], ['starr', 'starr mit dem Motorrad']];
const SOFT = { direkt: 14, mittel: 6.5, weich: 4 }; // wie traege der Blick der Schraeglage folgt
const GEARS = [['auto', 'Automatik'], ['manuell', 'von Hand']];

function setupVrMenu() {
  const { menu, input } = R;
  let S = settings; // Entwurf fuer "Neue Fahrt"
  const cyc = (get, set, list) => ({ // list: () => [[id, Name]]
    value: () => (list().find(([id]) => id === get()) || ['', '–'])[1],
    step: (d) => { const l = list(), i = l.findIndex(([id]) => id === get()); set(l[(i + d + l.length) % l.length][0]); },
  });
  const live = (key, list, after) => cyc(() => settings[key], (v) => { settings[key] = v; save(); after?.(); }, () => list);
  const resume = () => { menu.close(); input.barRef = null; if (G) { G.paused = false; if (G.muted !== undefined) G.audio.setMuted(G.muted); } };
  R.resume = resume;
  // Adresseingabe mit Tastatur im Raum; find.done(r) bekommt den gewaehlten Treffer
  const find = { text: '', back: 'main', done: null, hits: [] };
  const openFind = (back, done) => { Object.assign(find, { text: '', back, done, hits: [] }); menu.go('find'); menu.sel = 2; menu.col = 0; menu.draw(); };
  const type = (c) => () => { find.text += /(^|[\s-])$/.test(find.text) ? c : c.toLowerCase(); };
  const near = () => { if (G) return G.world.proj.toLatLon(G.bike.pos.x, G.bike.pos.z); const l = S.mode === 'city' ? CITIES : PLACES; return l.find((p) => p.id === (S.mode === 'city' ? S.city : S.place) && !p.mock) || null; };
  const search = async () => {
    if (!find.text.trim()) return;
    menu.note = 'Suche …'; menu.draw();
    try { find.hits = await searchPlace(find.text.trim(), near()); } catch (e) { find.hits = []; menu.note = 'Suche fehlgeschlagen: ' + e.message; }
    if (!menu.isOpen || menu.page !== 'find') return;
    if (find.hits.length) { menu.note = ''; menu.go('hits'); } else { if (menu.note === 'Suche …') menu.note = 'Nichts gefunden'; menu.draw(); }
  };
  menu.pages.find = () => [
    { field: 'Straße Hausnummer, Ort', value: () => find.text },
    ...['1234567890ß', 'QWERTZUIOPÜ', 'ASDFGHJKLÖÄ', 'YXCVBNM,.-'].map((row) => ({ keys: [...row].map((c) => [c, type(c)]) })),
    { keys: [['⌫', () => { find.text = find.text.slice(0, -1); }], ['Leer', () => { find.text += ' '; }], ['Suchen', search], ['Zurück', () => menu.go(find.back)]] },
  ];
  menu.pages.hits = () => [...find.hits.map((r) => ({ label: r.name, sub: r.sub, run: () => find.done(r) })), { label: 'Andere Suche', run: () => menu.go('find') }];
  menu.titles = { main: 'Pause', trip: 'Neue Fahrt', find: 'Adresse eingeben', hits: 'Treffer', garage: 'Motorrad und Grafik' };
  menu.pages.main = () => [
    { label: 'Weiterfahren', go: true, run: resume },
    { label: 'Motorrad und Grafik …', run: () => { S = { ...settings }; menu.go('garage'); } },
    { label: 'Neue Fahrt: Ort, Strecke …', run: () => { S = { ...settings }; menu.go('trip'); } },
    G?.navi.dest ? { label: 'Navi beenden', sub: 'Ziel: ' + G.navi.dest.name, run: () => { G.navi.clear(); resume(); } }
      : { label: 'Navi: Ziel eingeben …', run: () => openFind('main', (r) => { setDest(r); resume(); }) },
    { label: G?.race ? 'Rennen neu starten' : 'Zurück auf die Straße', run: () => { if (G.race) { G.race.reset(); G.traffic.clear(); } else respawnFree(G.world, G.bike); resume(); } },
    { label: 'Ansicht zentrieren', run: () => { G.recenter = 1; resume(); } },
    { label: 'Kamera', ...live('cam', CAMS) },
    { label: 'Kamera folgt', ...live('camSoft', [['direkt', 'direkt'], ['mittel', 'mittel'], ['weich', 'weich']]) }, // wirkt nur, wenn die Kamera mitkippt
    { label: 'Schaltung', ...live('gearbox', GEARS, applyGearbox) },
    { label: 'Motorbremse', ...live('engineBrake', [[0, 'aus'], [0.6, 'schwach'], [1, 'normal'], [1.5, 'stark']], () => { if (G) G.bike.box.eb = settings.engineBrake; }) },
    { label: 'VR-Lenkung', ...live('vrSteer', [['koerper', 'Körper neigen'], ['lenker', 'Lenker greifen']], () => { input.body = settings.vrSteer !== 'lenker'; input.bodyRef = null; }) },
    { label: 'Lenk-Empfindlichkeit', value: () => Math.round(settings.sens * 100) + ' %', step: (d) => { settings.sens = clamp(Math.round((settings.sens + d * 0.1) * 100) / 100, 0.4, 1.6); input.sensitivity = settings.sens; save(); } },
    { label: 'Vignette', ...live('vignette', [[0, 'aus'], [0.35, 'schwach'], [0.6, 'mittel'], [1, 'stark']]) },
    { label: 'Ton', ...cyc(() => !G.muted, (v) => { G.muted = !v; G.audio.setMuted(!v); }, () => [[true, 'an'], [false, 'aus']]) },
    R.renderer.xr.isPresenting ? { label: 'VR beenden', run: () => R.renderer.xr.getSession()?.end() } : { label: 'Zur Startseite', run: () => location.reload() },
  ];
  const draft = (key, list) => cyc(() => S[key], (v) => { S[key] = v; }, list);
  const names = (l) => l.map((p) => [p.id, p.name]);
  const looks = () => [
    { label: 'Motorrad', ...draft('bike', () => Object.entries(SPECS).map(([k, b]) => [k, b.label])) },
    { label: 'Lackierung', ...draft('livery', () => Object.entries(LIVERIES).map(([k, l]) => [k, l.label])) },
    { label: 'Tageszeit', ...draft('palette', () => Object.entries(PALETTES).map(([k, p]) => [k, p.label])) },
    { label: 'Grafik', ...draft('gfx', () => [['niedrig', 'niedrig'], ['mittel', 'mittel'], ['hoch', 'hoch']]) },
  ];
  // waehrend der Fahrt umbauen, es geht an derselben Stelle weiter
  menu.pages.garage = () => [...looks(),
    { label: 'VR-Auflösung', sub: 'gilt ab dem nächsten VR-Start', ...live('xrRes', [[1, 'voll'], [0.85, '85 %'], [0.7, '70 %']]) },
    { label: 'Leistung', sub: R.perf.text, run: () => {} },
    { label: 'Übernehmen', sub: G?.race ? 'Rennen beginnt von vorn' : 'Weiter an derselben Stelle', go: true, run: () => { menu.close(); rebuild(S); } },
    { label: 'Zurück', run: () => menu.go('main') },
  ];
  menu.pages.trip = () => {
    const where = S.mode === 'race' ? ['Strecke', 'track', () => names(TRACKS)] : S.mode === 'circuit' ? ['Rennstrecke', 'circuit', () => names(CIRCUIT_LIST)]
      : S.mode === 'city' ? ['Stadt', 'city', () => [...names(CITIES), ...(S.customCity ? [['custom', S.customCity.name]] : [])]]
        : ['Ort', 'place', () => [...names(PLACES), ...(S.custom ? [['custom', S.custom.name]] : [])]];
    return [
      { label: 'Modus', ...draft('mode', () => [['free', 'Autobahn frei'], ['city', 'Stadt frei'], ['race', 'Zeitrennen'], ['circuit', 'Rennstrecke']]) },
      { label: where[0], ...draft(where[1], where[2]) },
      ...(S.mode === 'circuit' ? [{ label: 'Runden', ...draft('laps', () => LAPS) }] : []),
      ...(!mapped(S.mode) ? [] : [{ label: 'Adresse suchen …', run: () => openFind('trip', (r) => { pickPlace(S, r); menu.go('trip'); }) }]),
      ...looks(),
      ...(S.mode === 'city' ? [{ label: 'Parkende Autos', ...draft('parked', () => [['keine', 'keine'], ['wenig', 'wenige'], ['viele', 'viele']]) }] : []),
      { label: 'Verkehr', ...draft('traffic', () => [[true, 'an'], [false, 'aus']]) },
      { label: 'Losfahren', go: true, run: () => { Object.assign(settings, S); save(); menu.close(); launch(); } },
      ...(G ? [{ label: 'Zurück', run: () => menu.go('main') }] : []),
    ];
  };
}

async function setDest(r) {
  const g = G;
  g.hud.message('Route wird berechnet', r.name, 6);
  const ok = await g.navi.setDest(r, g.bike);
  if (G !== g || g.navi.dest?.lat !== r.lat) return;
  g.hud.message(ok ? 'Route steht' : 'Keine Route gefunden', ok ? r.name : 'Der blaue Punkt im Kompass zeigt zum Ziel', 3, ok ? '#ffffff' : '#ffb060');
}

function applyGearbox() {
  const man = settings.gearbox === 'manuell';
  R.input.manual = man;
  if (!G) return;
  if (man && !G.bike.box.manual) G.bike.box.gear = clamp(G.audio.gear, 1, G.bike.box.top);
  G.bike.box.manual = man;
}

// Fahrt starten; bei Fehlern im Headset zurueck ins Menue statt in eine Sackgasse
function launch(at = null) {
  return start(at).catch((e) => {
    console.error(e); status('Fehler: ' + e.message, true); $('start').disabled = false;
    if (!R?.renderer.xr.isPresenting) { $('menu').hidden = false; $('ingame').hidden = true; padMenu(); }
    if (R?.renderer.xr.isPresenting) { R.menu.note = 'Fehler: ' + e.message; R.menu.open(R.load.offset, R.load.camera, 'trip'); }
  });
}

// Motorrad, Lack, Tageszeit oder Grafik wechseln und an derselben Stelle weiterfahren
function rebuild(next) {
  const keys = ['bike', 'livery', 'palette', 'gfx'];
  if (keys.every((k) => next[k] === settings[k])) { R.resume(); return null; }
  for (const k of keys) settings[k] = next[k];
  save();
  const { bike, world, navi, muted, race } = G, p = world.proj.toLatLon(bike.pos.x, bike.pos.z);
  return launch(race ? { muted } : { lat: p.lat, lon: p.lon, alt: bike.pos.y + world.base, yaw: bike.yaw, dest: navi.dest, muted });
}

function teardown() {
  const g = G; G = null; window.G = null;
  g.dead = true; g.abort.abort(); g.audio.stop();
  R.load.placed = false; R.input.attach(R.load.offset);
  g.scene.traverse((o) => {
    if (o.isLight) o.dispose?.();
    if (o.isInstancedMesh) o.dispose();
    o.geometry?.dispose();
    for (const m of [o.material].flat()) if (m) { m.map?.dispose(); m.dispose(); }
  });
  g.scene.environment?.dispose();
  R.renderer.renderLists.dispose();
}

async function start(at = null) {
  $('start').disabled = true;
  if (!R?.renderer.xr.isPresenting) $('menu').hidden = false; // Ladeanzeige
  if (!R) setupRenderer();
  if (G) teardown();
  const { renderer, input } = R;
  R.loop = loadLoop;
  input.attach(R.load.offset);
  const live = { dead: false }, abort = new AbortController(), on = { signal: abort.signal };
  const cityMode = settings.mode === 'city', TILE = cityMode ? CITY_TILE : TILE_HWY;
  let origin, track = null, mock = params.has('mock');
  let training = null;
  if (settings.mode === 'circuit') {
    const c = CIRCUIT_LIST.find((t) => t.id === settings.circuit) || CIRCUIT_LIST[0];
    mock = circuitSource(c.circuit); origin = mock.origin;
    if (settings.laps) track = { ...c, id: lapId(c.id, settings.laps), laps: settings.laps }; else training = c;
  } else if (settings.mode === 'race') {
    track = TRACKS.find((t) => t.id === settings.track) || TRACKS[0];
    origin = { lat: track.start[0], lon: track.start[1] }; mock = mock || !!track.mock;
  } else {
    const [id, own, list] = cityMode ? [settings.city, settings.customCity, CITIES] : [settings.place, settings.custom, PLACES];
    const p = id === 'custom' && own ? own : list.find((x) => x.id === id) || list[0];
    origin = { lat: p.lat, lon: p.lon, street: p.street }; mock = mock || !!p.mock;
  }

  if (at?.lat && !mock) origin = { lat: at.lat, lon: at.lon };
  const q = quality(settings.gfx), perf = R.perf, ratio = () => renderer.setPixelRatio(Math.min(devicePixelRatio, q.ratio) * perf.res);
  perf.res = perf.dist = 1; perf.reset(); perf.wait = 12;
  if (!renderer.xr.isPresenting) ratio();
  renderer.xr.setFoveation(q.foveation);

  // Renderer / Szene
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, cityMode ? 0.08 : 0.05, 6000);
  const rig = new THREE.Group();
  const offset = new THREE.Group();
  rig.add(offset); offset.add(camera); scene.add(rig);

  const sky = new Sky(scene);
  const roadMat = makeRoadMaterial(q.lite);
  const mats = {
    road: roadMat,
    tunnel: new THREE.MeshLambertMaterial({ color: 0x8a8c90, emissive: 0x4a3420, side: THREE.DoubleSide }),
    tunnelLight: new THREE.MeshBasicMaterial({ color: 0xffe2a0 }),
    rail: q.lite ? new THREE.MeshLambertMaterial({ color: 0xa4abb1, side: THREE.DoubleSide }) : new THREE.MeshStandardMaterial({ color: 0xb9bfc4, metalness: 0.55, roughness: 0.5, side: THREE.DoubleSide }),
    post: new THREE.MeshLambertMaterial({ color: 0x6d7075, side: THREE.DoubleSide }),
    concrete: new THREE.MeshLambertMaterial({ color: 0x9a9890, flatShading: true }),
    postWhite: new THREE.MeshLambertMaterial({ vertexColors: true }),
    reflector: new THREE.MeshBasicMaterial({ color: 0xffffff }),
  };
  const pal = sky.apply(settings.palette, q, { roadMat });
  renderer.toneMappingExposure = pal.exposure ?? 1;
  const shadowSize = q.shadow;
  renderer.shadowMap.enabled = shadowSize > 0;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  sky.enableShadows(shadowSize);
  // Umgebungs-Licht fuer glaenzende Materialien (aus dem Himmel)
  {
    const pm = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    envScene.add(sky.mesh.clone());
    const groundMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(pal.hemiGround).multiplyScalar(0.8), side: THREE.BackSide });
    const groundM = new THREE.Mesh(new THREE.SphereGeometry(4000, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), groundMat);
    envScene.add(groundM);
    scene.environment = pm.fromScene(envScene, 0, 1, 6000).texture;
    scene.environmentIntensity = pal.env;
    pm.dispose();
  }

  // Welt
  status('Lade Höhendaten …');
  const proj = new Projection(origin.lat, origin.lon);
  const elev = new Elevation({ mock });
  await elev.ensure(origin.lat - 0.01, origin.lon - 0.01, origin.lat + 0.01, origin.lon + 0.01);
  const base = elev.at(origin.lat, origin.lon);
  const world = {
    proj, elev, base, scene, mats, pal, q, near: 1, mock: !!mock, parked: settings.parked,
    rawHeight: (x, z) => { const g = proj.toLatLon(x, z); return elev.at(g.lat, g.lon) - base; },
  };
  world.land = new Land(world);
  if (cityMode) world.city = new City(world);
  world.streets = cityMode || !mock.elements; // gemeinsame Oberflaeche an Kreuzungen; Rennstrecken brauchen sie nicht
  world.signs = new Signs(world);
  world.network = new RoadNetwork(world);
  world.terrain = new Terrain(world);
  const scenery = new Scenery(scene, base, q.lite);
  scenery.apply(pal);

  // Kachel-Lader fuer OSM
  const work = [];
  const sliced = (gen) => new Promise((res, rej) => work.push({ gen, res, rej }));
  live.drive = (ms) => {
    const t0 = performance.now();
    while (work.length && performance.now() - t0 < ms) {
      const w = work[0];
      try { const q = w.gen.next(); if (q.done) { work.shift(); w.res(q.value); } } catch (e) { work.shift(); w.rej(e); }
    }
  };
  const tick = () => { if (live.dead || G === live) return; live.drive(30); setTimeout(tick, 0); };
  tick();
  const tiles = new Map();
  const queue = [];
  let loading = false;
  const loadTile = async (key) => {
    if (tiles.has(key)) return tiles.get(key).promise;
    const entry = { state: 'loading' };
    entry.promise = (async () => {
      try {
        const bb = tileBBox(key, TILE);
        const ways = await fetchWays(bb, { mock, city: cityMode, onStatus: (t) => (G || live.dead ? null : status(t)) });
        if (live.dead) return;
        let s = 90, w = 180, n = -90, e = -180;
        for (const way of ways) for (const g of (way.tags?.highway && way.geometry) || []) {
          if (!g) continue;
          s = Math.min(s, g.lat); n = Math.max(n, g.lat); w = Math.min(w, g.lon); e = Math.max(e, g.lon);
        }
        if (s <= n) await elev.ensure(s - 0.003, w - 0.003, n + 0.003, e + 0.003);
        if (live.dead) return;
        const known = world.network.roads.length;
        const bbox = await sliced(world.network.addWaysSteps(cityMode ? ways.filter((e) => e.type === 'way' && e.tags?.highway && e.tags.area !== 'yes') : ways));
        if (world.city) await sliced(world.city.addSteps(ways, world.network.roads.slice(known)));
        if (!mock.elements) await sliced(world.signs.addSteps(world.network.roads.slice(known), ways));
        if (live.dead) return;
        world.terrain.invalidate(bbox);
        entry.state = 'done';
      } catch (err) {
        console.warn('Kachel fehlgeschlagen', key, err);
        entry.state = 'failed';
        if (live.dead) return;
        if (G) G.hud.message('Kartendaten fehlen', 'Overpass nicht erreichbar', 3, '#ff9060');
        setTimeout(() => tiles.delete(key), 15000);
        throw err;
      }
    })();
    tiles.set(key, entry);
    return entry.promise;
  };
  const pump = async () => {
    if (loading || live.dead || !queue.length) return;
    loading = true;
    const k = queue.shift();
    try { await loadTile(k); } catch { /* weiter */ }
    loading = false;
    pump();
  };
  const want = (lat, lon, r = 1) => {
    const a = Math.floor(lat / TILE), b = Math.floor(lon / TILE);
    const keys = [];
    for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) keys.push(`${a + i}_${b + j}`);
    keys.sort((p, q) => {
      const [pa, pb] = p.split('_').map(Number), [qa, qb] = q.split('_').map(Number);
      return Math.hypot(pa - a, pb - b) - Math.hypot(qa - a, qb - b);
    });
    for (const k of keys) if (!tiles.has(k) && !queue.includes(k)) queue.push(k);
    pump();
  };

  // Autobahn: Bodenflaechen in eigenen Kacheln nachladen; bis dahin (oder ohne Netz) gilt die erfundene Landschaft
  if (!cityMode && !mock.elements) world.land.tiles = new Map();
  let landBusy = false;
  const landKey = (x, z) => { const g = proj.toLatLon(x, z); return tileKey(g.lat, g.lon, LAND_TILE); };
  world.land.known = (x, z) => !world.land.tiles ? cityMode : world.land.tiles.get(mock ? 'mock' : landKey(x, z)) === true;
  const wantLand = async (x, z) => {
    if (!world.land.tiles || landBusy || live.dead) return;
    const R = 2700, keys = mock ? ['mock'] : [...new Set([0, -R, R].flatMap((a) => [0, -R, R].map((b) => landKey(x + a, z + b))))], k = keys.find((q) => !world.land.tiles.has(q));
    if (!k) return;
    landBusy = true; world.land.tiles.set(k, 'laedt');
    try {
      const bb = mock ? null : tileBBox(k, LAND_TILE);
      const els = await fetchWays(bb || {}, { mock, land: true });
      if (live.dead) return;
      await sliced(world.land.addSteps(els));
      world.land.tiles.set(k, true);
      const a = bb ? proj.toLocal(bb.n, bb.w) : { x: -1e5, z: -1e5 }, b = bb ? proj.toLocal(bb.s, bb.e) : { x: 1e5, z: 1e5 };
      world.terrain.invalidate({ minX: a.x, maxX: b.x, minZ: a.z, maxZ: b.z });
    } catch (e) { console.warn('Bodenflaechen fehlen', k, e.message); setTimeout(() => world.land.tiles.delete(k), 60000); }
    landBusy = false;
  };

  // Motorrad
  const model = buildBikeModel(settings.livery, { type: settings.bike, lite: q.lite });
  const spec = SPECS[model.userData.type];
  const EYE = new THREE.Vector3(...spec.eye);
  scene.add(model);
  const bike = new Bike(world, model, { manual: settings.gearbox === 'manuell' });
  bike.box.eb = settings.engineBrake;
  const head = new THREE.SpotLight(0xfff1d6, pal.headlight, 160, 0.45, 0.5, 1.2);
  head.position.set(0, 0.9, -1.1);
  head.target.position.set(0, -2, -40);
  head.visible = pal.headlight > 0;
  model.add(head, head.target);

  input.sensitivity = settings.sens; input.body = settings.vrSteer !== 'lenker';
  const audio = new EngineAudio(spec);
  const hud = new Hud(model, rig, camera, spec, { night: settings.palette === 'nacht', size: q.dash, lite: q.lite });
  const navi = new Navi(world, model, { night: settings.palette === 'nacht' });
  navi.onMessage = (...a) => hud.message(...a);
  $('navi').replaceChildren(navi.c);
  const traffic = new Traffic(world, { enabled: settings.traffic && !mock.elements });

  const speedFx = new SpeedFx(scene, pal);

  let race = null;
  if (track?.circuit) {
    await loadTile(tileKey(origin.lat, origin.lon, TILE));
    race = new Race(world, track, buildRoute(world, track), { hud, audio, bike });
  } else if (track) {
    const lat0 = Math.min(track.start[0], track.end[0]) - 0.03, lat1 = Math.max(track.start[0], track.end[0]) + 0.03;
    const lon0 = Math.min(track.start[1], track.end[1]) - 0.03, lon1 = Math.max(track.start[1], track.end[1]) + 0.03;
    const keys = [];
    for (let a = Math.floor(lat0 / TILE); a <= Math.floor(lat1 / TILE); a++)
      for (let b = Math.floor(lon0 / TILE); b <= Math.floor(lon1 / TILE); b++) keys.push(`${a}_${b}`);
    let i = 0;
    for (const k of keys) { status(`Lade Strecke … (${++i}/${keys.length})`); await loadTile(k); }
    status('Berechne Route …');
    const route = buildRoute(world, track);
    if (!route) throw new Error('Keine Route gefunden – Kartendaten unvollständig?');
    race = new Race(world, track, route, { hud, audio, bike });
  } else {
    status(cityMode ? 'Lade Stadt …' : 'Lade Autobahnen …');
    await loadTile(tileKey(origin.lat, origin.lon, TILE));
    const sp = spawnNear(world, 0, 0, bike, origin.street);
    if (!sp) {
      // naechste Nachbarkacheln probieren
      want(origin.lat, origin.lon, 1);
      bike.placeAt(0, world.terrain.ground(0, 0).h, 0, 0);
    }
  }

  if (at?.lat && !race) {
    const p = proj.toLocal(at.lat, at.lon);
    bike.placeAt(p.x, at.alt - base, p.z, at.yaw);
    respawnFree(world, bike);
  }

  if (mock.elements) buildDecor(world, mock);
  const timer = training && new LapTimer(training.id, lapPoints(world.network), { hud, audio, bike });

  // Gelaende vorbauen
  status('Baue Landschaft …');
  let last = 0;
  for (let k = 0; k < 400; k++) {
    const left = world.terrain.update(bike.pos.x, bike.pos.z, 40);
    if (left <= 0) break;
    await new Promise((r) => setTimeout(r, performance.now() - last < 15 ? 30 : 0)); last = performance.now();
    status(`Baue Landschaft … (${left})`);
  }
  if (world.city) {
    // Haeuser rundum fertigstellen, der Rest folgt waehrend der Fahrt
    const near = () => world.city.jobs.filter((j) => Math.hypot(j.x - bike.pos.x, j.z - bike.pos.z) < 900).length;
    for (let n; (n = near()) > 0 || world.city.cur;) { world.city.update(bike.pos.x, bike.pos.z, 30); status(`Baue Häuser … (${n})`); await new Promise((r) => setTimeout(r, 0)); }
  }
  if (!track) bike.placeAt(bike.pos.x, bike.surf ? bike.pos.y : world.terrain.ground(bike.pos.x, bike.pos.z).h, bike.pos.z, bike.yaw);

  // Shader vorab uebersetzen, sonst hakt es beim ersten Auto, Schild oder Haus
  status('Bereite Grafik vor …');
  await Promise.race([renderer.compileAsync(scene, camera).catch(() => {}), new Promise((r) => setTimeout(r, 8000))]);

  // ---------- Spielzustand ----------
  G = Object.assign(live, { renderer, scene, camera, rig, offset, world, bike, input, audio, hud, navi, traffic, race, timer, sky, abort, menu: R.menu, recenter: renderer.xr.isPresenting ? 3 : 0, paused: false, muted: false });
  input.attach(offset);
  applyGearbox();
  window.G = G;
  $('menu').hidden = true;
  $('ingame').hidden = false;
  document.body.classList.add('playing');
  audio.start();
  if (at?.muted) { G.muted = true; audio.setMuted(true); }
  if (at?.dest) setDest(at.dest);
  else hud.message(race ? race.track.name : training?.name || 'Freie Fahrt', race ? 'Mach dich bereit' : input.pad() ? 'RT Gas · LT Bremse · Stick lenken · Start = Menü' : 'W/↑ Gas · A/D lenken · S Bremse', 4);

  $('btn-menu').onclick = () => location.reload();
  $('btn-help').onclick = () => { $('help').hidden = !$('help').hidden; };
  $('help').onclick = () => { $('help').hidden = true; };
  const destBox = (open) => { $('dest').hidden = !open; $('dest-stop').hidden = !navi.dest; if (open) { $('dest-q').value = ''; $('dest-results').textContent = ''; $('dest-q').focus(); } else $('dest-q').blur(); };
  $('btn-navi').onclick = () => destBox($('dest').hidden);
  const setBox = (open) => {
    $('setup').hidden = !open;
    if (open) for (const k of ['bike', 'livery', 'palette', 'gfx']) { $('set-' + k).innerHTML = $(k).innerHTML; $('set-' + k).value = settings[k]; }
  };
  $('btn-setup').onclick = () => setBox($('setup').hidden);
  $('set-close').onclick = () => setBox(false);
  $('setup').onsubmit = (e) => { e.preventDefault(); setBox(false); rebuild(Object.fromEntries(['bike', 'livery', 'palette', 'gfx'].map((k) => [k, $('set-' + k).value]))); };
  $('dest-close').onclick = () => destBox(false);
  $('dest-stop').onclick = () => { navi.clear(); destBox(false); };
  $('dest-q').onkeydown = (e) => { if (e.key === 'Escape') destBox(false); };
  $('dest').onsubmit = (e) => {
    e.preventDefault();
    const q = $('dest-q').value.trim();
    if (q) showResults($('dest-results'), q, world.proj.toLatLon(bike.pos.x, bike.pos.z), (r) => { destBox(false); setDest(r); });
  };

  // Maus-Umschauen (Desktop)
  let look = { yaw: 0, pitch: -0.06, drag: false };
  renderer.domElement.addEventListener('pointerdown', (e) => { look.drag = true; renderer.domElement.setPointerCapture(e.pointerId); }, on);
  renderer.domElement.addEventListener('pointerup', () => { look.drag = false; }, on);
  renderer.domElement.addEventListener('pointermove', (e) => {
    if (!look.drag) return;
    look.yaw = clamp(look.yaw - e.movementX * 0.004, -2.2, 2.2);
    look.pitch = clamp(look.pitch - e.movementY * 0.004, -1.0, 0.8);
  }, on);
  renderer.domElement.addEventListener('dblclick', () => { look.yaw = 0; look.pitch = -0.06; }, on);

  let camMode = 'cockpit', frame = 0;
  world.network.cull(bike.pos.x, bike.pos.z);
  const seatRoll = new Spring(), viewRoll = new Spring(), seatPitch = new Spring(bike.pitch), viewPitch = new Spring(bike.pitch), seatE = new THREE.Euler(), seatP = new THREE.Vector3();
  let tileCheck = 0, padX = 0, padY = 0;
  let lastSpeed = 0;
  let accel = 0, trip = 0, rumble = 0;
  const clock = new THREE.Clock();
  const tmpV = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler();

  R.loop = () => {
    const real = clock.getDelta(), dt = Math.min(real, 0.05), t0 = performance.now();
    const xr = renderer.xr.isPresenting;
    if (xr && !G.recenter) { // Halsansatz statt Augen: Umschauen und Kopfneigen lenken nicht
      tmpV.set(0, -0.12, 0.1).applyQuaternion(camera.quaternion).add(camera.position).applyQuaternion(offset.quaternion).add(offset.position);
      if (Number.isFinite(tmpV.x)) input.head = tmpV.x;
    }
    const inp = input.update(dt, bike.speed);
    const ev = inp.ev;

    if (ev.menu && !xr) ev.vrMenu = true;
    if (ev.vrMenu && (xr || !$('help').hidden)) $('help').hidden = true;
    if (ev.vrMenu) {
      if (R.menu.isOpen) R.resume();
      else { R.menu.flat = !xr; if (!xr) camMode = 'cockpit'; G.paused = true; audio.setMuted(true); R.menu.open(offset, camera, 'main'); }
    }
    if (R.menu.isOpen) { R.menu.update(); if (G !== live) return; ev.respawn = ev.recenter = ev.camera = ev.navi = ev.pause = false; ev.shift = 0; }
    if (ev.pause) { G.paused = !G.paused; hud.message(G.paused ? 'Pause' : 'Weiter', '', G.paused ? 9999 : 0.8); }
    if (ev.mute) { G.muted = !G.muted; audio.setMuted(G.muted); }
    const paused = G.paused;
    if (ev.shift && !paused) bike.shift(ev.shift);
    if (ev.camera && !xr) camMode = camMode === 'cockpit' ? 'chase' : 'cockpit';
    if (ev.navi) destBox(true);
    if (ev.help) $('help').hidden = !$('help').hidden;
    if (ev.respawn) {
      if (race && race.state === 'finished') { race.reset(); traffic.clear(); }
      else if (race) race.respawn();
      else respawnFree(world, bike);
    }
    if (ev.recenter) { G.recenter = 1; input.barRef = null; }

    if (!paused) {
      bike.autoGear = audio.gear;
      bike.update(dt, inp);
      if (inp.handlebar) model.userData.bars.rotation.y = -clamp(input.barAngle, -0.7, 0.7);
      for (const e of bike.events) {
        if (e !== 'shift') audio.burst(e);
        if (e === 'crash') { input.pulse('both', 1, 400); hud.message('Crash!', '', 1.2, '#ff6060'); }
        else if (e === 'shift') input.pulse('left', 0.4, 35);
        else input.pulse('both', e === 'scrape' ? 0.3 : 0.7, e === 'scrape' ? 60 : 150);
      }
      bike.events.length = 0;
      const hit = traffic.update(dt, bike);
      if (hit && hit.rel > 3) bike.crash(clamp(hit.rel / 20, 0.4, 1.5));
      for (const p of traffic.passes) audio.whoosh(p.rel, p.truck);
      speedFx.update(bike);
      if (race) race.update(dt, ev); else timer?.update(dt);
      world.terrain.animate(dt);
      scenery.update(dt, bike.pos);
      accel = damp(accel, (bike.speed - lastSpeed) / Math.max(dt, 1e-3), 4, dt);
      lastSpeed = bike.speed;
      trip += (bike.speed * dt) / 1000;
      // leichte Motor-Vibration im Griff
      if (xr && inp.throttle > 0.6 && Math.random() < 0.05) input.pulse('right', 0.08 + inp.throttle * 0.08, 30);
      // Fahrbahn und Wind im Lenker, nimmt mit dem Tempo zu
      rumble -= dt;
      if (xr && rumble <= 0 && bike.speed > 20 && !bike.air) { rumble = 0.11; input.pulse('both', 0.12 * clamp((bike.speed - 20) / 45, 0, 1) * (0.5 + Math.random()), 25); }
    }

    // Kamera-Rig folgt dem Motorrad
    rig.position.copy(bike.pos);
    const tilt = camMode === 'chase' && !xr ? 0.25 : settings.cam === 'starr' ? 1 : xr ? (settings.cam === 'leicht' ? 0.6 : 0) : 0.55;
    // Der Sitzpunkt folgt dem Motorrad eng, der Blick neigt sich gedaempft hinterher (Zittern der Haende bleibt draussen)
    const soft = SOFT[settings.camSoft] ?? SOFT.mittel, fixed = settings.cam === 'starr', roll = -bike.lean * tilt;
    const sr = seatRoll.to(roll, 20, dt), vr = viewRoll.to(roll, soft, dt), sp = seatPitch.to(bike.pitch, 30, dt), vp = viewPitch.to(bike.pitch, soft, dt);
    rig.rotation.set(fixed ? vp : bike.pitch, bike.yaw, vr, 'YXZ');
    if (xr || camMode === 'cockpit') {
      seatP.copy(EYE).applyEuler(seatE.set(fixed ? sp : bike.pitch, bike.yaw, sr, 'YXZ'));
      rig.position.add(seatP).sub(seatP.copy(EYE).applyEuler(rig.rotation));
    }
    model.userData.showRider(camMode === 'chase' && !xr);
    if (xr) {
      if (G.recenter) {
        // Ein paar Frames warten, bis eine Kopfpose existiert
        if (G.recenter > 1) G.recenter--;
        else {
          const hp = camera.position.clone();
          tmpE.setFromQuaternion(camera.quaternion, 'YXZ');
          const headYaw = tmpE.y;
          offset.rotation.set(0, -headYaw, 0);
          tmpV.copy(hp).applyAxisAngle(new THREE.Vector3(0, 1, 0), -headYaw);
          offset.position.copy(EYE).sub(tmpV);
          G.recenter = 0; input.head = input.bodyRef = null;
        }
      }
    } else {
      offset.position.set(0, 0, 0); offset.rotation.set(0, 0, 0);
      padX = damp(padX, -input.lookX * 1.9, 9, dt); padY = damp(padY, -input.lookY * 0.6, 9, dt); // rechter Stick: umschauen
      if (G.debugCam) {
        // Showroom-Kamera (nur fuer Screenshots/Debug)
        camera.position.copy(G.debugCam);
        camera.lookAt(bike.pos.x, bike.pos.y + 0.75, bike.pos.z);
        camera.fov = 40;
        model.userData.showRider(!!G.debugRider);
      } else if (camMode === 'cockpit') {
        camera.position.copy(EYE);
        camera.rotation.set(R.menu.isOpen ? 0 : look.pitch + padY, R.menu.isOpen ? 0 : look.yaw + padX, 0, 'YXZ');
        camera.fov = 70 + clamp(bike.speed / 65, 0, 1) * 18;
      } else {
        camera.position.set(0, 2.4, 6.2);
        camera.rotation.set(-0.16 + (look.pitch + padY) * 0.5, look.yaw + padX, 0, 'YXZ');
        camera.fov = 66 + clamp(bike.speed / 65, 0, 1) * 16;
      }
      if (bike.shake > 0) { camera.position.x += (Math.random() - 0.5) * bike.shake * 0.2; camera.position.y += (Math.random() - 0.5) * bike.shake * 0.2; }
      camera.updateProjectionMatrix();
    }
    sky.follow(bike.pos, bike.forward);

    // gemeinsames Zeitbudget fuers Nachladen; wer viel braucht, laesst den anderen ein Minimum
    const w0 = performance.now(), budget = q.work * (xr ? 1 : 2), left = () => Math.max(0.3, budget - (performance.now() - w0));
    live.drive(budget * 0.6);
    world.signs.update(dt, bike.pos.x, bike.pos.z, renderer);
    world.city?.update(bike.pos.x, bike.pos.z, left());

    // Nachladen
    tileCheck -= dt;
    if (tileCheck <= 0) {
      tileCheck = 1.5;
      const ll = world.proj.toLatLon(bike.pos.x, bike.pos.z);
      want(ll.lat, ll.lon, 1);
      wantLand(bike.pos.x, bike.pos.z);
    }
    world.terrain.update(bike.pos.x, bike.pos.z, left());
    if (++frame % 20 === 0) world.network.cull(bike.pos.x, bike.pos.z);

    audio.update(dt, Math.abs(bike.speed), paused ? 0 : inp.throttle, bike.air, !!bike.surf?.road.tunnel, bike.box.manual ? bike.box : null);
    const road = bike.surf?.road;
    navi.update(paused ? 0 : dt, bike, road?.displayRef);
    hud.update(dt, {
      kmh: bike.kmh, gear: bike.reverse ? 'R' : bike.speed < 0.5 && inp.throttle < 0.05 && !bike.box.manual ? 'N' : String(audio.gear), rpm: audio.rpm,
      road: road ? (road.displayRef + ((road.kind === 'link' || road.mouth) && road.tags.destination ? ' → ' + road.tags.destination.split(';')[0] : '')).trim() : '',
      headlight: pal.headlight > 0, trip, offroad: bike.offroad, lean: bike.lean, yawRate: bike.yawRate, accel, xr, vignette: settings.vignette,
      ...(race || timer ? (race || timer).status() : { raceTime: null }),
    });
    renderer.render(scene, camera);
    if (R.menu.isOpen || paused || document.hidden) { perf.skip = 45; return; }
    perf.base = xr ? R.xrScale : 1; perf.canRes = !xr;
    if (perf.frame(real * 1000, performance.now() - t0, xr ? renderer.xr.getSession().frameRate || 72 : 0)) { world.near = perf.dist; if (!xr) ratio(); }
  };
}

function spawnNear(world, x, z, bike, street = '') {
  // Adresse: die genannte Strasse bevorzugen, auch wenn eine andere etwas naeher liegt
  const nr = (street && world.network.nearest(x, z, 150, (r) => r.name === street && !r.tunnel)) || world.network.nearest(x, z, 6000, (r) => r.kind === 'motorway' || r.kind === 'raceway' || (world.city && r.kind === 'street' && r.length > 40 && !r.tunnel)) || world.network.nearest(x, z, 6000);
  if (!nr) return false;
  const r = nr.road;
  const i = Math.min(nr.i, r.n - 2);
  const lane = r.oneway ? 0 : 0;
  const p = world.network.pointAt(r, i, nr.t, r.oneway ? r.laneOffset(lane, i, nr.t) : r.hw * 0.4);
  bike.placeAt(p.x, p.y, p.z, Math.atan2(-p.tx, -p.tz));
  return true;
}

function respawnFree(world, bike) {
  const nr = world.network.nearest(bike.pos.x, bike.pos.z, 3000, null, bike.pos.y);
  if (!nr) return;
  const r = nr.road;
  // Fahrtrichtung beibehalten, wenn Zweirichtungsstrasse
  const i = Math.min(nr.i, r.n - 2), f = bike.forward, back = !r.oneway && f.x * r.tx[i] + f.z * r.tz[i] < 0;
  const p = world.network.pointAt(r, i, nr.t, r.oneway ? r.laneOffset(0, i, nr.t) : r.hw * (back ? -0.4 : 0.4));
  const yaw = Math.atan2(-p.tx, -p.tz) + (back ? Math.PI : 0);
  bike.placeAt(p.x, p.y, p.z, yaw);
}

setupMenu();
