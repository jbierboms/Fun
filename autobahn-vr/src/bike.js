// Motorrad: Modell + Arcade-Fahrphysik.
import * as THREE from 'three';
import { clamp, damp, lerp, wrapAngle, segProject } from './util.js';
import { stepLean, riderControl, MAX_LEAN, WB } from './dynamics.js';

const G = 9.81;
export const VMAX = 83; // m/s ~ 300 km/h
export const EYE = new THREE.Vector3(0, 1.46, 0.3);

const lam = (c, o = {}) => new THREE.MeshLambertMaterial({ color: c, flatShading: true, ...o });
const std = (c, metal, rough, o = {}) => new THREE.MeshStandardMaterial({ color: c, metalness: metal, roughness: rough, ...o });
const lacquer = (c) => new THREE.MeshPhysicalMaterial({ color: c, metalness: 0.45, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.06 });

export const LIVERIES = {
  rot: { label: 'Rot / Weiß', main: 0xc8101e, second: 0xf2f2f4, rim: 0x1a1a1e },
  blau: { label: 'Blau / Weiß', main: 0x1240b8, second: 0xf2f2f4, rim: 0xd0a020 },
  gelb: { label: 'Gelb / Schwarz', main: 0xf2b705, second: 0x141418, rim: 0x141418 },
  gruen: { label: 'Grün / Schwarz', main: 0x3fb52a, second: 0x141418, rim: 0x141418 },
  schwarz: { label: 'Schwarz / Gold', main: 0x17171b, second: 0xc8a040, rim: 0xc8a040 },
  orange: { label: 'Orange / Grau', main: 0xff6a10, second: 0x3a3d44, rim: 0xff6a10 },
};

// Seitenprofil (z = Laenge, negativ = vorne; y = Hoehe) -> abgerundeter Koerper der Breite w
function profile(pts, w, bevel, smooth = true) {
  let p2;
  if (smooth) {
    const c = new THREE.CatmullRomCurve3(pts.map(([z, y]) => new THREE.Vector3(-z, y, 0)), true, 'centripetal', 0.5);
    p2 = c.getPoints(pts.length * 8).map((v) => new THREE.Vector2(v.x, v.y));
    p2.pop();
  } else p2 = pts.map(([z, y]) => new THREE.Vector2(-z, y));
  const sh = new THREE.Shape(p2);
  const depth = Math.max(0.002, w - 2 * bevel);
  const g = new THREE.ExtrudeGeometry(sh, {
    depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.7, bevelSegments: 6, curveSegments: 6,
  });
  g.translate(0, 0, -depth / 2);
  g.rotateY(Math.PI / 2);
  g.computeVertexNormals();
  return g;
}

// Breite entlang der Laenge veraendern (spitze Nase, schmales Heck)
function taper(geo, fn) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * fn(p.getZ(i), p.getY(i)));
  p.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const noseTaper = (z, y) => (0.42 + 0.58 * ss(-1.13, -0.62, z)) * (1 - 0.18 * ss(0.9, 1.15, y));
const tailTaper = (z) => 1 - 0.45 * ss(0.4, 1.12, z);

export function buildBikeModel(livery = 'rot', { ghost = false } = {}) {
  const L = typeof livery === 'number' ? { main: livery, second: 0xf2f2f4, rim: 0x1a1a1e } : LIVERIES[livery] || LIVERIES.rot;
  const g = new THREE.Group();
  const paint = lacquer(L.main), paint2 = lacquer(L.second);
  const black = std(0x141518, 0.2, 0.6), carbon = std(0x202226, 0.6, 0.35), alu = std(0xaab0b8, 0.9, 0.3);
  const chrome = std(0xe6e9ee, 1.0, 0.12), tire = std(0x0e0e10, 0, 0.92), rimMat = std(L.rim, 0.6, 0.35);
  const gold = std(0xd8a838, 1.0, 0.25), caliper = std(0xd02020, 0.5, 0.35), ti = std(0x8a8f99, 1.0, 0.28);
  const add = (geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, parent = g) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    parent.add(m);
    return m;
  };

  // --- Raeder ---
  const wheel = (parent, x, y, z, rear) => {
    const w = new THREE.Group();
    w.position.set(x, y, z);
    parent.add(w);
    const tr = rear ? 0.09 : 0.075;
    add(new THREE.TorusGeometry(0.33 - tr, tr, 12, 36).rotateY(Math.PI / 2), tire, 0, 0, 0, 0, 0, 0, w);
    add(new THREE.TorusGeometry(0.235, 0.018, 6, 36).rotateY(Math.PI / 2), rimMat, 0, 0, 0, 0, 0, 0, w);
    add(new THREE.CylinderGeometry(0.05, 0.05, 0.12, 14).rotateZ(Math.PI / 2), alu, 0, 0, 0, 0, 0, 0, w);
    const spoke = new THREE.BoxGeometry(0.02, 0.19, 0.035).translate(0, 0.135, 0);
    for (let k = 0; k < 5; k++) add(spoke, rimMat, 0, 0, 0, (k * Math.PI * 2) / 5, 0, 0, w);
    const disc = new THREE.RingGeometry(0.1, 0.155, 32).rotateY(Math.PI / 2);
    const discMat = std(0xc8ccd2, 0.9, 0.3, { side: THREE.DoubleSide });
    for (const sx of rear ? [-0.07] : [-0.065, 0.065]) {
      add(disc, discMat, sx, 0, 0, 0, 0, 0, w);
      add(new THREE.BoxGeometry(0.035, 0.09, 0.07), caliper, sx * 1.25, 0.1, rear ? 0.1 : 0.11, 0.5, 0, 0, w);
    }
    return w;
  };
  wheel(g, 0, 0.33, 0.74, true);

  // --- Schwinge, Motor, Auspuff ---
  for (const sx of [-0.13, 0.13]) {
    const sw = new THREE.Mesh(profile([[0.02, 0.5], [0.76, 0.37], [0.76, 0.3], [0.02, 0.4]], 0.045, 0.012, false), alu);
    sw.position.x = sx;
    g.add(sw);
  }
  add(new THREE.BoxGeometry(0.28, 0.3, 0.42), carbon, 0, 0.44, -0.04);
  add(new THREE.CylinderGeometry(0.11, 0.11, 0.3, 16).rotateZ(Math.PI / 2), alu, 0, 0.4, 0.12);
  // Rahmen (Alu-Brueckenrahmen sichtbar unter dem Tank)
  for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.035, 0.09, 0.62), alu, sx * 0.175, 0.78, -0.18, 0.42);
  // Auspuff unter dem Heck (seitlich, kurz)
  add(new THREE.CylinderGeometry(0.07, 0.08, 0.42, 16).rotateX(Math.PI / 2), ti, 0.17, 0.5, 0.52, -0.32);
  add(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 16).rotateX(Math.PI / 2), carbon, 0.17, 0.57, 0.73, -0.32);
  add(new THREE.TorusGeometry(0.03, 0.012, 6, 12), carbon, 0.17, 0.585, 0.755, -0.32);
  // Fussrasten
  for (const sx of [-1, 1]) add(new THREE.CylinderGeometry(0.012, 0.012, 0.12, 8).rotateZ(Math.PI / 2), alu, sx * 0.2, 0.42, 0.28);

  // --- Verkleidung (Hauptfarbe), schlank und spitz ---
  g.add(new THREE.Mesh(taper(profile([
    [-1.13, 0.86], [-1.02, 0.975], [-0.86, 1.07], [-0.68, 1.12], [-0.50, 1.04], [-0.36, 0.96], [-0.22, 0.80],
    [-0.10, 0.62], [-0.18, 0.52], [-0.36, 0.58], [-0.46, 0.74], [-0.66, 0.82], [-0.90, 0.82], [-1.07, 0.80],
  ], 0.34, 0.06), noseTaper), paint));
  // Dekor-Streifen in Zweitfarbe (liegt minimal auf der Flanke)
  g.add(new THREE.Mesh(taper(profile([
    [-0.98, 0.925], [-0.66, 0.985], [-0.40, 0.885], [-0.19, 0.70], [-0.24, 0.655], [-0.44, 0.82], [-0.68, 0.925], [-0.98, 0.885],
  ], 0.392, 0, true), noseTaper), paint2));
  // Bauchschale (Carbon), Motor sichtbar dazwischen
  g.add(new THREE.Mesh(profile([[-0.30, 0.50], [-0.12, 0.30], [0.12, 0.27], [0.18, 0.36], [0.05, 0.48], [-0.15, 0.56]], 0.3, 0.04), carbon));
  // Lufteinlass + Doppelscheinwerfer
  add(new THREE.BoxGeometry(0.06, 0.05, 0.05), black, 0, 0.84, -1.11);
  const lampMat = std(0xffffff, 0, 0.1, { emissive: 0xfff3d6, emissiveIntensity: 2.2 });
  for (const sx of [-1, 1]) {
    const l = add(new THREE.BoxGeometry(0.085, 0.03, 0.05), lampMat, sx * 0.065, 0.925, -1.06, 0, sx * 0.55, sx * -0.25);
    l.scale.set(1, 1, 1);
    // LED-Tagfahrlicht
    add(new THREE.BoxGeometry(0.07, 0.008, 0.02), lampMat, sx * 0.09, 0.962, -1.02, 0, sx * 0.6, sx * -0.3);
  }

  // --- Tank ---
  g.add(new THREE.Mesh(profile([[-0.48, 0.98], [-0.30, 1.06], [-0.05, 1.075], [0.15, 0.99], [0.22, 0.9], [0.05, 0.84], [-0.40, 0.92]], 0.36, 0.08), paint));
  // Mittelstreifen auf dem Tank
  g.add(new THREE.Mesh(profile([[-0.44, 1.02], [-0.30, 1.1], [-0.05, 1.112], [0.13, 1.02], [0.12, 0.96], [-0.42, 0.96]], 0.07, 0.0), paint2));
  add(new THREE.CylinderGeometry(0.04, 0.04, 0.012, 16), alu, 0, 1.115, -0.18);
  // Tankpad
  add(new THREE.BoxGeometry(0.16, 0.01, 0.12), carbon, 0, 1.03, 0.16, -0.5);

  // --- Sitz + Heck ---
  g.add(new THREE.Mesh(profile([[0.15, 0.97], [0.55, 0.99], [0.62, 0.94], [0.20, 0.88]], 0.28, 0.04), black));
  g.add(new THREE.Mesh(taper(profile([[0.12, 0.88], [0.55, 0.95], [1.05, 1.10], [1.12, 1.05], [0.95, 0.95], [0.50, 0.80], [0.20, 0.70]], 0.22, 0.045), tailTaper), paint));
  g.add(new THREE.Mesh(taper(profile([[0.62, 0.97], [1.05, 1.11], [1.08, 1.085], [0.62, 0.945]], 0.226, 0, false), tailTaper), paint2));
  add(new THREE.BoxGeometry(0.14, 0.03, 0.04), std(0xff1a1a, 0, 0.4, { emissive: 0xff0000, emissiveIntensity: 1.5 }), 0, 1.06, 1.125, -0.5);
  // Kennzeichenhalter
  add(new THREE.BoxGeometry(0.03, 0.03, 0.25), black, 0, 0.9, 1.05, 0.6);
  add(new THREE.BoxGeometry(0.2, 0.11, 0.01), std(0xf0f0f0, 0, 0.6), 0, 0.82, 1.15, 0.25);

  // --- Windschild (getoent, gewoelbt) ---
  const scr = add(new THREE.CylinderGeometry(0.15, 0.17, 0.26, 24, 1, true, Math.PI - 1.1, 2.2),
    new THREE.MeshPhysicalMaterial({ color: 0x8fa8c0, metalness: 0, roughness: 0.04, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }),
    0, 1.2, -0.6, 0.78);
  scr.scale.set(1, 1, 0.8);
  // Spiegel an der Verkleidung
  for (const sx of [-1, 1]) {
    add(new THREE.BoxGeometry(0.1, 0.015, 0.02), black, sx * 0.25, 1.09, -0.68, 0, 0, sx * 0.3);
    const mir = add(new THREE.SphereGeometry(1, 14, 8), paint, sx * 0.31, 1.12, -0.68);
    mir.scale.set(0.075, 0.04, 0.035);
    add(new THREE.BoxGeometry(0.1, 0.05, 0.005), std(0x3a4652, 0.4, 0.15), sx * 0.31, 1.12, -0.645);
  }
  // Instrumententraeger (Carbon)
  add(new THREE.BoxGeometry(0.29, 0.16, 0.04), carbon, 0, 1.15, -0.535, -0.55);

  // --- Lenkkopf: Gabel, Vorderrad, Stummellenker (dreht mit) ---
  const bars = new THREE.Group();
  bars.position.set(0, 1.0, -0.5);
  g.add(bars);
  add(new THREE.BoxGeometry(0.3, 0.025, 0.12), alu, 0, 0.01, 0.06, 0, 0, 0, bars); // obere Gabelbruecke
  for (const sx of [-1, 1]) {
    // Stummel nach aussen, leicht nach unten/hinten
    add(new THREE.CylinderGeometry(0.016, 0.016, 0.22, 10).rotateZ(Math.PI / 2), alu, sx * 0.22, -0.02, 0.1, 0, sx * -0.2, sx * 0.12, bars);
    add(new THREE.CylinderGeometry(0.023, 0.025, 0.12, 12).rotateZ(Math.PI / 2), black, sx * 0.33, -0.035, 0.13, 0, sx * -0.2, sx * 0.12, bars);
    add(new THREE.CylinderGeometry(0.026, 0.026, 0.02, 12).rotateZ(Math.PI / 2), alu, sx * 0.395, -0.042, 0.145, 0, sx * -0.2, sx * 0.12, bars);
    add(new THREE.BoxGeometry(0.17, 0.012, 0.022), alu, sx * 0.29, -0.01, 0.04, 0, sx * 0.3, 0, bars); // Hebel
    add(new THREE.BoxGeometry(0.05, 0.04, 0.04), black, sx * 0.17, -0.01, 0.08, 0, 0, 0, bars); // Armatur
  }
  const fork = new THREE.Group();
  bars.add(fork);
  for (const sx of [-0.1, 0.1]) {
    add(new THREE.CylinderGeometry(0.032, 0.032, 0.48, 14), gold, sx, -0.17, -0.04, 0.42, 0, 0, fork);
    add(new THREE.CylinderGeometry(0.026, 0.026, 0.46, 14), chrome, sx, -0.53, -0.21, 0.42, 0, 0, fork);
  }
  wheel(fork, 0, -0.67, -0.25, false);
  const fender = add(new THREE.TorusGeometry(0.33, 0.05, 6, 16, Math.PI * 0.5).rotateY(Math.PI / 2), paint, 0, -0.67, -0.25, Math.PI * 0.22, 0, 0, fork);
  fender.scale.set(1.5, 1, 1);

  // Schatten (Blob)
  if (!ghost) {
    const sh = new THREE.Mesh(new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    sh.scale.set(0.42, 1, 1.15);
    sh.position.y = 0.03;
    sh.renderOrder = 1;
    g.add(sh);
  }

  // Fahrer (nur in Verfolgerkamera sichtbar) – Gliedmassen zwischen Gelenkpunkten
  const rider = new THREE.Group();
  const suit = std(0x1e2026, 0.1, 0.65), leather2 = std(L.main, 0.2, 0.5), helm = lacquer(L.main), visor = std(0x0c0c12, 0.8, 0.08);
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const limb = (a, b, r, mat) => {
    const d = new THREE.Vector3().subVectors(b, a);
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.01, d.length() - r), 4, 10), mat);
    m.position.copy(a).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize());
    rider.add(m);
    return m;
  };
  const hip = V(0, 1.0, 0.32), chest = V(0, 1.36, -0.02);
  const t = limb(hip, chest, 0.16, suit); t.scale.set(1.15, 1, 0.85);
  limb(V(0, 1.12, 0.36), V(0, 1.38, 0.12), 0.06, leather2); // Rueckenprotektor
  const h = add(new THREE.SphereGeometry(0.15, 20, 14), helm, 0, 1.5, -0.14, 0, 0, 0, rider);
  h.scale.set(1, 0.95, 1.12);
  add(new THREE.SphereGeometry(0.153, 20, 10, Math.PI - 0.9, 1.8, 1.2, 0.55), visor, 0, 1.5, -0.14, 0, 0, 0, rider);
  for (const sx of [-1, 1]) {
    const sh = V(sx * 0.19, 1.34, -0.02), elb = V(sx * 0.27, 1.12, -0.2), grip = V(sx * 0.33, 0.98, -0.37);
    limb(sh, elb, 0.055, suit); limb(elb, grip, 0.048, suit);
    add(new THREE.SphereGeometry(0.045, 10, 8), black, grip.x, grip.y + 0.01, grip.z, 0, 0, 0, rider);
    const hp = V(sx * 0.14, 1.0, 0.3), knee = V(sx * 0.23, 0.8, -0.06), foot = V(sx * 0.21, 0.45, 0.26);
    limb(hp, knee, 0.075, suit); limb(knee, foot, 0.06, leather2);
    add(new THREE.BoxGeometry(0.08, 0.07, 0.2), black, foot.x, foot.y, foot.z - 0.02, 0, 0, 0, rider);
  }
  g.add(rider);

  // Cockpit-Display-Halter
  const dashAnchor = new THREE.Group();
  dashAnchor.position.set(0, 1.17, -0.52);
  dashAnchor.rotation.x = -0.55;
  g.add(dashAnchor);

  g.userData = { bars, rider, dashAnchor };
  return g;
}

export class Bike {
  constructor(world, model) {
    this.world = world;
    this.model = model;
    this.pos = new THREE.Vector3();
    this.yaw = 0;
    this.speed = 0;
    this.lean = 0;
    this.pitch = 0;
    this.vy = 0;
    this.air = false;
    this.surf = null;
    this.offroad = false;
    this.steerVis = 0;
    this.yawRate = 0;
    this.events = [];
    this.shake = 0;
    this.frozen = false;
    this.ls = { lean: 0, rate: 0, delta: 0, yawRate: 0 };
    this.steerAngle = 0;
  }

  get forward() { return new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }
  get kmh() { return this.speed * 3.6; }

  placeAt(x, y, z, yaw) {
    this.pos.set(x, y, z);
    this.yaw = yaw;
    this.speed = 0; this.lean = 0; this.vy = 0; this.air = false;
    this.ls = { lean: 0, rate: 0, delta: 0, yawRate: 0 };
    this.surf = this.world.network.surface(x, z, y + 0.5);
  }

  _ground(x, z, y) {
    const s = this.world.network.surface(x, z, y);
    if (s) return { h: s.h, surf: s };
    return { h: this.world.terrain.ground(x, z).h, surf: null };
  }

  crash(strength = 1) {
    this.speed *= 0.35;
    this.shake = 0.6 * strength;
    this.events.push('crash');
  }

  update(dt, inp) {
    const net = this.world.network;
    let v = this.speed;
    const off = this.offroad && !this.air;
    const vmax = off ? 24 : VMAX;
    const thr = this.frozen ? 0 : inp.throttle;
    let a = thr * 9.5 * Math.max(0, 1 - (v / vmax) ** 2);
    a -= inp.brake * 11;
    if (thr < 0.05) a -= 0.9 + v * 0.012;
    if (off) a -= 1.5 + 0.004 * v * v;
    if (this.frozen) a = -12;
    if (this.air) a = -0.002 * v * v;
    v = Math.max(0, v + a * dt);
    this.speed = v;

    // Lenken / Schräglage – Einspurmodell mit Countersteering (siehe dynamics.js)
    const maxLean = MAX_LEAN * clamp(v / 12, 0.2, 1);
    const steer = inp.steer;
    let targetLean = steer * maxLean * 0.9;

    // Lenkhilfe: haelt die Spur in langen Kurven (nur Tastatur/Stick)
    if (inp.assist && this.surf && !this.air && Math.abs(steer) < 0.12 && v > 5) {
      const r = this.surf.road, i = this.surf.i;
      const ry = Math.atan2(-r.tx[i], -r.tz[i]);
      let diff = wrapAngle(ry - this.yaw);
      let dir = 1;
      if (Math.abs(diff) > Math.PI / 2) { dir = -1; diff = wrapAngle(diff + Math.PI); }
      if (Math.abs(diff) < 0.45 && (dir > 0 || !r.oneway)) {
        // Kruemmung der Strasse (positiv = Linkskurve in Indexrichtung)
        const j = Math.min(r.n - 1, i + 3), k = Math.max(0, i - 3);
        const ang = wrapAngle(Math.atan2(-r.tx[j], -r.tz[j]) - Math.atan2(-r.tx[k], -r.tz[k]));
        const ds = r.s[j] - r.s[k] || 1;
        const curv = ang / ds;
        const wantRight = -curv * v * dir - diff * 0.8;
        targetLean = clamp(Math.atan((wantRight * v) / G), -maxLean, maxLean);
      }
    }

    // VR-Lenker: Eingabe = Lenkimpuls (Lenker rechts -> Bike kippt links -> Linkskurve).
    // Tastatur/Stick: ein "virtueller Fahrer" erzeugt den passenden Gegenlenk-Impuls.
    const u = inp.handlebar ? steer : riderControl(this.ls, targetLean);
    let yawPhys = 0;
    if (!this.air) {
      const hit = stepLean(this.ls, v, u, dt);
      yawPhys = this.ls.yawRate;
      if (hit && v > 8) {
        this._scrapeT = (this._scrapeT || 0) - dt;
        if (this._scrapeT <= 0) { this.events.push('scrape'); this._scrapeT = 0.25; }
      }
    } else {
      this.ls.rate *= 0.98;
    }
    // Schritttempo: direkt lenken (kein Gegenlenken), Bike bleibt aufrecht
    const s = clamp((v - 2) / 6, 0, 1);
    const yawLow = (v * Math.tan(steer * 0.55)) / WB;
    if (s < 1) { this.ls.lean *= 1 - (1 - s) * Math.min(1, dt * 6); }
    this.lean = this.ls.lean;
    this.steerAngle = lerp(steer * 0.55, this.ls.delta || 0, s);
    let yawRate = lerp(yawLow, yawPhys, s);
    if (this.air) yawRate = 0;
    // yawRate > 0 = Rechtskurve = Gier nimmt ab
    this.yaw = wrapAngle(this.yaw - yawRate * dt);
    this.yawRate = yawRate;
    // sichtbarer Lenkeinschlag (bei Tempo leicht uebertrieben, damit man ihn sieht)
    this.steerVis = damp(this.steerVis, clamp(this.steerAngle * lerp(1, 6, s), -0.6, 0.6), 12, dt);

    // Bewegen
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const px = this.pos.x, pz = this.pos.z, py = this.pos.y;
    let nx = px + fx * v * dt, nz = pz + fz * v * dt;

    // Leitplanken
    const prev = this.surf;
    let g = this._ground(nx, nz, py + 0.3);
    if (prev && !g.surf && !this.air) {
      const r = prev.road;
      let best = null;
      for (let i = Math.max(0, prev.i - 4); i < Math.min(r.n - 1, prev.i + 5); i++) {
        const p = segProject(nx, nz, r.x[i], r.z[i], r.x[i + 1], r.z[i + 1]);
        if (!best || p.d2 < best.d2) best = { ...p, i };
      }
      if (best && Math.abs(best.lat) > r.hw - 0.2) {
        const side = best.lat > 0 ? r.guardR : r.guardL;
        const gi = best.t > 0.5 ? best.i + 1 : best.i;
        if (side[gi]) {
          const pt = net.pointAt(r, best.i, best.t, Math.sign(best.lat) * (r.hw - 0.4));
          nx = pt.x; nz = pt.z;
          let ry = Math.atan2(-pt.tx, -pt.tz);
          if (Math.abs(wrapAngle(ry - this.yaw)) > Math.PI / 2) ry = wrapAngle(ry + Math.PI);
          const hit = Math.abs(Math.sin(wrapAngle(ry - this.yaw)));
          this.yaw = wrapAngle(lerp(this.yaw, this.yaw + wrapAngle(ry - this.yaw), 0.8));
          this.speed *= 1 - clamp(hit * 1.5, 0.03, 0.5);
          this.ls.lean *= 0.5; this.ls.rate = 0; this.lean = this.ls.lean;
          this.events.push(hit > 0.15 ? 'bump' : 'scrape');
          g = this._ground(nx, nz, py + 0.3);
        }
      }
    }

    this.pos.x = nx; this.pos.z = nz;
    this.surf = g.surf;
    this.offroad = !g.surf;
    const gh = g.h;
    if (!this.air) {
      if (gh < py - 0.8 && v > 8) {
        this.air = true;
        this.vy = this._lastVy || 0;
      } else {
        this.pos.y = gh;
        this._lastVy = clamp((gh - py) / Math.max(dt, 1e-3), -30, 30);
      }
    }
    if (this.air) {
      this.vy -= G * dt;
      this.pos.y += this.vy * dt;
      if (this.pos.y <= gh) {
        this.pos.y = gh;
        if (this.vy < -7) this.events.push('land');
        this.air = false;
        this.vy = 0;
      }
    }

    // Nickwinkel aus Gelaende
    const hf = this._ground(this.pos.x + fx * 1.5, this.pos.z + fz * 1.5, this.pos.y + 0.5).h;
    const hb = this._ground(this.pos.x - fx * 1.5, this.pos.z - fz * 1.5, this.pos.y + 0.5).h;
    const tp = this.air ? this.pitch : clamp(Math.atan2(hf - hb, 3), -0.35, 0.35);
    this.pitch = damp(this.pitch, tp, 8, dt);
    this.shake = Math.max(0, this.shake - dt);

    // Modell
    const m = this.model;
    m.position.copy(this.pos);
    m.rotation.set(this.pitch, this.yaw, -this.lean, 'YXZ');
    m.userData.bars.rotation.y = -this.steerVis;
  }
}
