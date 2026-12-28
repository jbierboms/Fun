// Kleine Helfer: Projektion, Rauschen, Mathe.

export const D2R = Math.PI / 180;
const EARTH_R = 6378137;

// Lokale equirektangulaere Projektion um einen Ursprung (Meter).
// x = Osten, z = Sueden (three.js: -z ist "vorne"/Norden).
export class Projection {
  constructor(lat0, lon0) {
    this.lat0 = lat0;
    this.lon0 = lon0;
    this.kx = Math.cos(lat0 * D2R) * EARTH_R * D2R;
    this.kz = EARTH_R * D2R;
  }
  toLocal(lat, lon) {
    return { x: (lon - this.lon0) * this.kx, z: -(lat - this.lat0) * this.kz };
  }
  toLatLon(x, z) {
    return { lat: this.lat0 - z / this.kz, lon: this.lon0 + x / this.kx };
  }
}

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const damp = (cur, target, rate, dt) => lerp(cur, target, 1 - Math.exp(-rate * dt));
export const wrapAngle = (a) => {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
};

// Kritisch gedaempfte Feder: folgt ohne Ueberschwingen und ohne Knick im Tempo. w = Eigenfrequenz (rad/s)
export class Spring {
  constructor(x = 0) { this.x = x; this.v = 0; }
  to(target, w, dt) {
    const e = this.x - target, c = this.v + w * e, k = Math.exp(-w * dt);
    this.x = target + (e + c * dt) * k; this.v = (this.v - w * c * dt) * k;
    return this.x;
  }
}

// Deterministischer Hash -> [0,1)
export function hash2(x, y) {
  let h = (x | 0) * 374761393 + (y | 0) * 668265263;
  h = (h ^ (h >>> 13)) * 1274126177;
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

export function valueNoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi);
  const c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}

export function fbm(x, y, oct = 4) {
  let s = 0, a = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) {
    s += a * valueNoise(x * f, y * f);
    n += a;
    a *= 0.5;
    f *= 2.03;
  }
  return s / n;
}

// Seeded RNG (mulberry32)
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Distanz Punkt-Segment in xz. Gibt t (0..1), Abstand^2 und lateralen Abstand (rechts positiv).
export function segProject(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const L2 = dx * dx + dz * dz || 1e-9;
  let t = ((px - ax) * dx + (pz - az) * dz) / L2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const cx = ax + dx * t, cz = az + dz * t;
  const ex = px - cx, ez = pz - cz;
  const L = Math.sqrt(L2);
  // rechts = (-tz, tx)
  const lat = (ex * -dz + ez * dx) / L;
  return { t, d2: ex * ex + ez * ez, lat };
}

export function formatTime(sec) {
  if (sec == null || !isFinite(sec)) return '--:--.--';
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`;
}

// Gruppe mit unbeweglichem Inhalt: Matrizen einmal rechnen statt in jedem Bild durch hunderte Objekte zu laufen
export function frozen(group) {
  const add = group.add.bind(group);
  group.add = (...l) => { add(...l); for (const o of l) { o.updateMatrixWorld(true); o.updateMatrixWorld = () => {}; } return group; };
  group.updateMatrixWorld = () => {};
  return group;
}
