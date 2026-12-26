// Autobahn VR – Hauptprogramm
import * as THREE from 'three';
import { Projection, clamp, damp } from './util.js';
import { Elevation } from './elevation.js';
import { fetchWays, tileKey, tileBBox, TILE, searchPlace } from './osm.js';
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
import { Race, buildRoute, bestTime } from './race.js';
import { circuitSource, buildDecor } from './circuits.js';
import { PLACES, TRACKS } from './tracks.js';
import { formatTime } from './util.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);

// ---------- Einstellungen ----------
const SETTINGS_KEY = 'avr-settings';
const defaults = { mode: 'free', place: 'fra', track: 'avus', palette: 'abend', traffic: true, vignette: 0.6, tilt: false, gfx: 'mittel', sens: 1, livery: 'rot', bike: 'sport', custom: null };
let settings = { ...defaults };
try { Object.assign(settings, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')); } catch { /* egal */ }
const save = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));

// ---------- Menue ----------
function setupMenu() {
  const placeSel = $('place');
  for (const p of PLACES) placeSel.add(new Option(p.name, p.id));
  if (settings.custom) placeSel.add(new Option('Eigener Ort: ' + settings.custom.name, 'custom'));
  placeSel.value = settings.place;
  if (!placeSel.value) placeSel.value = 'fra';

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

  const setMode = (m) => {
    settings.mode = m;
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('on', t.dataset.mode === m));
    $('panel-free').hidden = m !== 'free';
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
  $('tilt').checked = settings.tilt;
  $('gfx').value = settings.gfx;
  $('vignette').value = String(settings.vignette);
  $('sens').value = String(settings.sens);
  const sensOut = () => { $('sensv').textContent = Math.round(parseFloat($('sens').value) * 100) + ' %'; };
  $('sens').oninput = sensOut; sensOut();

  $('search').onsubmit = async (e) => {
    e.preventDefault();
    const q = $('q').value.trim();
    if (!q) return;
    const out = $('results');
    out.textContent = 'Suche …';
    try {
      const m = q.match(/^\s*(-?\d+(?:\.\d+)?)\s*[,; ]\s*(-?\d+(?:\.\d+)?)\s*$/);
      const res = m ? [{ name: `${m[1]}, ${m[2]}`, lat: +m[1], lon: +m[2] }] : await searchPlace(q);
      out.innerHTML = '';
      if (!res.length) out.textContent = 'Nichts gefunden.';
      for (const r of res) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = r.name;
        b.onclick = () => {
          settings.custom = { name: r.name.split(',').slice(0, 2).join(','), lat: r.lat, lon: r.lon };
          let opt = [...placeSel.options].find((o) => o.value === 'custom');
          if (!opt) { opt = new Option('', 'custom'); placeSel.add(opt); }
          opt.text = 'Eigener Ort: ' + settings.custom.name;
          placeSel.value = 'custom';
          out.innerHTML = '';
        };
        out.appendChild(b);
      }
    } catch (err) { out.textContent = 'Suche fehlgeschlagen: ' + err.message; }
  };
  $('geo').onclick = () => {
    navigator.geolocation?.getCurrentPosition((p) => {
      $('q').value = `${p.coords.latitude.toFixed(5)}, ${p.coords.longitude.toFixed(5)}`;
      $('search').requestSubmit();
    }, () => alert('Standort nicht verfügbar.'));
  };

  $('start').onclick = () => {
    settings.place = placeSel.value;
    settings.palette = pal.value;
    settings.livery = $('livery').value;
    settings.bike = $('bike').value;
    settings.traffic = $('traffic').checked;
    settings.tilt = $('tilt').checked;
    settings.gfx = $('gfx').value;
    settings.vignette = parseFloat($('vignette').value);
    settings.sens = parseFloat($('sens').value);
    save();
    start().catch((e) => { console.error(e); status('Fehler: ' + e.message, true); $('start').disabled = false; });
  };
  if (params.get('autostart')) $('start').click();
}

function status(t, err = false) {
  const s = $('status');
  s.textContent = t;
  s.classList.toggle('err', err);
}

// ---------- Spiel ----------
let G = null;

async function start() {
  $('start').disabled = true;
  let origin, track = null, mock = params.has('mock');
  if (settings.mode === 'race') {
    track = TRACKS.find((t) => t.id === settings.track) || TRACKS[0];
    if (track.circuit) { mock = circuitSource(track.circuit); origin = mock.origin; }
    else { origin = { lat: track.start[0], lon: track.start[1] }; mock = mock || !!track.mock; }
  } else {
    const p = settings.place === 'custom' && settings.custom ? settings.custom : PLACES.find((x) => x.id === settings.place) || PLACES[0];
    if (p.circuit) { mock = circuitSource(p.circuit); origin = mock.origin; }
    else { origin = { lat: p.lat, lon: p.lon }; mock = mock || !!p.mock; }
  }

  // Renderer / Szene
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local');
  renderer.xr.setFoveation(0.5);
  $('app').appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.05, 6000);
  const rig = new THREE.Group();
  const offset = new THREE.Group();
  rig.add(offset); offset.add(camera); scene.add(rig);
  addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

  const sky = new Sky(scene);
  const roadMat = makeRoadMaterial();
  const mats = {
    road: roadMat,
    tunnel: new THREE.MeshLambertMaterial({ color: 0x8a8c90, emissive: 0x4a3420, side: THREE.DoubleSide }),
    tunnelLight: new THREE.MeshBasicMaterial({ color: 0xffe2a0 }),
    rail: new THREE.MeshStandardMaterial({ color: 0xb9bfc4, metalness: 0.55, roughness: 0.5, side: THREE.DoubleSide }),
    post: new THREE.MeshLambertMaterial({ color: 0x6d7075, side: THREE.DoubleSide }),
    concrete: new THREE.MeshLambertMaterial({ color: 0x9a9890, flatShading: true }),
    postWhite: new THREE.MeshLambertMaterial({ vertexColors: true }),
    reflector: new THREE.MeshBasicMaterial({ color: 0xffffff }),
  };
  const pal = sky.apply(settings.palette, { roadMat });
  renderer.toneMappingExposure = pal.exposure ?? 1;
  const shadowSize = { niedrig: 0, mittel: 2048, hoch: 4096 }[settings.gfx] ?? 2048;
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
    proj, elev, base, scene, mats, pal, gfx: settings.gfx,
    rawHeight: (x, z) => { const g = proj.toLatLon(x, z); return elev.at(g.lat, g.lon) - base; },
  };
  world.network = new RoadNetwork(world);
  world.terrain = new Terrain(world);
  const scenery = new Scenery(scene, base);
  scenery.apply(pal);

  // Kachel-Lader fuer OSM
  const tiles = new Map();
  const queue = [];
  let loading = false;
  const loadTile = async (key) => {
    if (tiles.has(key)) return tiles.get(key).promise;
    const entry = { state: 'loading' };
    entry.promise = (async () => {
      try {
        const bb = tileBBox(key);
        const ways = await fetchWays(bb, { mock, onStatus: (t) => G ? null : status(t) });
        let s = 90, w = 180, n = -90, e = -180;
        for (const way of ways) for (const g of way.geometry || []) {
          if (!g) continue;
          s = Math.min(s, g.lat); n = Math.max(n, g.lat); w = Math.min(w, g.lon); e = Math.max(e, g.lon);
        }
        if (ways.length) await elev.ensure(s - 0.003, w - 0.003, n + 0.003, e + 0.003);
        const bbox = world.network.addWays(ways);
        world.terrain.invalidate(bbox);
        entry.state = 'done';
      } catch (err) {
        console.warn('Kachel fehlgeschlagen', key, err);
        entry.state = 'failed';
        if (G) G.hud.message('Kartendaten fehlen', 'Overpass nicht erreichbar', 3, '#ff9060');
        setTimeout(() => tiles.delete(key), 15000);
        throw err;
      }
    })();
    tiles.set(key, entry);
    return entry.promise;
  };
  const pump = async () => {
    if (loading || !queue.length) return;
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

  // Motorrad
  const model = buildBikeModel(settings.livery, { type: settings.bike });
  const spec = SPECS[model.userData.type];
  const EYE = new THREE.Vector3(...spec.eye);
  scene.add(model);
  const bike = new Bike(world, model);
  const head = new THREE.SpotLight(0xfff1d6, pal.headlight, 160, 0.45, 0.5, 1.2);
  head.position.set(0, 0.9, -1.1);
  head.target.position.set(0, -2, -40);
  head.visible = pal.headlight > 0;
  model.add(head, head.target);

  const input = new Input(renderer, offset);
  input.sensitivity = settings.sens;
  const audio = new EngineAudio(spec);
  const hud = new Hud(model, rig, camera, spec, { night: settings.palette === 'nacht' });
  const traffic = new Traffic(world, { enabled: settings.traffic && !mock.elements });

  const speedFx = new SpeedFx(scene, pal);

  let race = null;
  if (track?.circuit) {
    await loadTile(tileKey(origin.lat, origin.lon));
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
    status('Lade Autobahnen …');
    await loadTile(tileKey(origin.lat, origin.lon));
    const sp = spawnNear(world, 0, 0, bike);
    if (!sp) {
      // naechste Nachbarkacheln probieren
      want(origin.lat, origin.lon, 1);
      bike.placeAt(0, world.terrain.ground(0, 0).h, 0, 0);
    }
  }

  if (mock.elements) buildDecor(world, mock);

  // Gelaende vorbauen
  status('Baue Landschaft …');
  for (let k = 0; k < 400; k++) {
    const left = world.terrain.update(bike.pos.x, bike.pos.z, 12);
    if (left <= 0) break;
    await new Promise((r) => setTimeout(r, k < 2 ? 0 : 30));
    status(`Baue Landschaft … (${left})`);
  }
  if (!track) bike.placeAt(bike.pos.x, bike.surf ? bike.pos.y : world.terrain.ground(bike.pos.x, bike.pos.z).h, bike.pos.z, bike.yaw);

  // ---------- Spielzustand ----------
  G = { renderer, scene, camera, rig, offset, world, bike, input, audio, hud, traffic, race, sky };
  window.G = G;
  $('menu').hidden = true;
  $('ingame').hidden = false;
  document.body.classList.add('playing');
  audio.start();
  hud.message(race ? race.track.name : 'Freie Fahrt', race ? 'Mach dich bereit' : 'W/↑ Gas · A/D lenken · S Bremse', 3);

  // VR-Knopf
  const vrBtn = $('vr');
  if (navigator.xr && await navigator.xr.isSessionSupported('immersive-vr').catch(() => false)) {
    vrBtn.hidden = false;
    vrBtn.onclick = async () => {
      if (renderer.xr.isPresenting) { renderer.xr.getSession().end(); return; }
      const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] });
      await renderer.xr.setSession(session);
    };
  }
  let needRecenter = false;
  renderer.xr.addEventListener('sessionstart', () => { needRecenter = 3; vrBtn.textContent = 'VR beenden'; audio.start(); });
  renderer.xr.addEventListener('sessionend', () => { vrBtn.textContent = 'In VR fahren'; offset.position.set(0, 0, 0); offset.rotation.set(0, 0, 0); });

  $('btn-menu').onclick = () => location.reload();
  $('btn-help').onclick = () => { $('help').hidden = !$('help').hidden; };
  $('help').onclick = () => { $('help').hidden = true; };

  // Maus-Umschauen (Desktop)
  let look = { yaw: 0, pitch: -0.06, drag: false };
  renderer.domElement.addEventListener('pointerdown', (e) => { look.drag = true; renderer.domElement.setPointerCapture(e.pointerId); });
  renderer.domElement.addEventListener('pointerup', () => { look.drag = false; });
  renderer.domElement.addEventListener('pointermove', (e) => {
    if (!look.drag) return;
    look.yaw = clamp(look.yaw - e.movementX * 0.004, -2.2, 2.2);
    look.pitch = clamp(look.pitch - e.movementY * 0.004, -1.0, 0.8);
  });
  renderer.domElement.addEventListener('dblclick', () => { look.yaw = 0; look.pitch = -0.06; });

  let camMode = 'cockpit';
  let paused = false;
  let muted = false;
  let tileCheck = 0;
  let lastSpeed = 0;
  let accel = 0, trip = 0, rumble = 0;
  const clock = new THREE.Clock();
  const tmpV = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler();

  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.05);
    const xr = renderer.xr.isPresenting;
    const inp = input.update(dt);
    const ev = inp.ev;

    if (ev.menu) location.reload();
    if (ev.pause) { paused = !paused; hud.message(paused ? 'Pause' : 'Weiter', '', paused ? 9999 : 0.8); }
    if (ev.mute) { muted = !muted; audio.setMuted(muted); }
    if (ev.camera && !xr) camMode = camMode === 'cockpit' ? 'chase' : 'cockpit';
    if (ev.help) $('help').hidden = !$('help').hidden;
    if (ev.respawn) {
      if (race && race.state === 'finished') { race.reset(); traffic.clear(); }
      else if (race) race.respawn();
      else respawnFree(world, bike);
    }
    if (ev.recenter) { needRecenter = 1; input.barRef = null; }

    if (!paused) {
      bike.update(dt, inp);
      if (inp.handlebar) model.userData.bars.rotation.y = -clamp(input.barAngle, -0.7, 0.7);
      for (const e of bike.events) {
        audio.burst(e);
        if (e === 'crash') { input.pulse('both', 1, 400); hud.message('Crash!', '', 1.2, '#ff6060'); }
        else input.pulse('both', e === 'scrape' ? 0.3 : 0.7, e === 'scrape' ? 60 : 150);
      }
      bike.events.length = 0;
      const hit = traffic.update(dt, bike);
      if (hit && hit.rel > 3) bike.crash(clamp(hit.rel / 20, 0.4, 1.5));
      for (const p of traffic.passes) audio.whoosh(p.rel, p.truck);
      speedFx.update(bike);
      if (race) race.update(dt, ev);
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
    const tilt = xr ? (settings.tilt ? 0.6 : 0) : camMode === 'cockpit' ? 0.55 : 0.25;
    rig.rotation.set(bike.pitch, bike.yaw, -bike.lean * tilt, 'YXZ');
    model.userData.showRider(camMode === 'chase' && !xr);
    if (xr) {
      if (needRecenter) {
        // Ein paar Frames warten, bis eine Kopfpose existiert
        if (typeof needRecenter === 'number' && needRecenter > 1) needRecenter--;
        else {
          const hp = camera.position.clone();
          tmpE.setFromQuaternion(camera.quaternion, 'YXZ');
          const headYaw = tmpE.y;
          offset.rotation.set(0, -headYaw, 0);
          tmpV.copy(hp).applyAxisAngle(new THREE.Vector3(0, 1, 0), -headYaw);
          offset.position.copy(EYE).sub(tmpV);
          needRecenter = false;
        }
      }
    } else {
      offset.position.set(0, 0, 0); offset.rotation.set(0, 0, 0);
      if (G.debugCam) {
        // Showroom-Kamera (nur fuer Screenshots/Debug)
        camera.position.copy(G.debugCam);
        camera.lookAt(bike.pos.x, bike.pos.y + 0.75, bike.pos.z);
        camera.fov = 40;
        model.userData.showRider(!!G.debugRider);
      } else if (camMode === 'cockpit') {
        camera.position.copy(EYE);
        camera.rotation.set(look.pitch, look.yaw, 0, 'YXZ');
        camera.fov = 70 + clamp(bike.speed / 65, 0, 1) * 18;
      } else {
        camera.position.set(0, 2.4, 6.2);
        camera.rotation.set(-0.16 + look.pitch * 0.5, look.yaw, 0, 'YXZ');
        camera.fov = 66 + clamp(bike.speed / 65, 0, 1) * 16;
      }
      if (bike.shake > 0) { camera.position.x += (Math.random() - 0.5) * bike.shake * 0.2; camera.position.y += (Math.random() - 0.5) * bike.shake * 0.2; }
      camera.updateProjectionMatrix();
    }
    sky.follow(bike.pos, bike.forward);

    // Nachladen
    tileCheck -= dt;
    if (tileCheck <= 0) {
      tileCheck = 1.5;
      const ll = world.proj.toLatLon(bike.pos.x, bike.pos.z);
      want(ll.lat, ll.lon, 1);
    }
    world.terrain.update(bike.pos.x, bike.pos.z, xr ? 1 : 2);

    audio.update(dt, bike.speed, paused ? 0 : inp.throttle, bike.air, !!bike.surf?.road.tunnel);
    const road = bike.surf?.road;
    hud.update(dt, {
      kmh: bike.kmh, gear: bike.speed < 0.5 && inp.throttle < 0.05 ? 'N' : String(audio.gear), rpm: audio.rpm,
      road: road ? (road.displayRef + (road.kind === 'link' && road.tags.destination ? ' → ' + road.tags.destination.split(';')[0] : '')).trim() : '',
      headlight: pal.headlight > 0, trip, offroad: bike.offroad, lean: bike.lean, yawRate: bike.yawRate, accel, xr, vignette: settings.vignette,
      ...(race ? race.status() : { raceTime: null }),
    });
    renderer.render(scene, camera);
  });
}

function spawnNear(world, x, z, bike) {
  const nr = world.network.nearest(x, z, 6000, (r) => r.kind === 'motorway' || r.kind === 'raceway') || world.network.nearest(x, z, 6000);
  if (!nr) return false;
  const r = nr.road;
  const i = Math.min(nr.i, r.n - 2);
  const lane = r.oneway ? 0 : 0;
  const p = world.network.pointAt(r, i, nr.t, r.oneway ? r.laneOffset(lane) : r.hw * 0.4);
  bike.placeAt(p.x, p.y, p.z, Math.atan2(-p.tx, -p.tz));
  return true;
}

function respawnFree(world, bike) {
  const nr = world.network.nearest(bike.pos.x, bike.pos.z, 3000, null, bike.pos.y);
  if (!nr) return;
  const r = nr.road;
  const p = world.network.pointAt(r, Math.min(nr.i, r.n - 2), nr.t, r.oneway ? r.laneOffset(0) : r.hw * 0.4);
  // Fahrtrichtung beibehalten, wenn Zweirichtungsstrasse
  let yaw = Math.atan2(-p.tx, -p.tz);
  bike.placeAt(p.x, p.y, p.z, yaw);
}

setupMenu();
