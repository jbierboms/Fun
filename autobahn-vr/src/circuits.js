// Rennstrecken (fiktiv, offline eingebaut): Layout aus Geraden und Kreisboegen, dazu Kulisse.
import * as THREE from 'three';
import { mergeStatic } from './merge.js';
import { Projection, lerp, rng } from './util.js';

const ORIGIN = { lat: 50.36, lon: 6.95 };

// Zahl = Gerade (m) · ['R'|'L', Radius, Winkel in Grad] = Kurve.
// Zwei Geraden (free) werden so angepasst, dass sich die Runde schliesst.
export const CIRCUITS = {
  eifel: {
    name: 'Eifelring', free: [0, 8],
    segs: [917, ['R', 70, 92], 166, ['L', 108, 68], 280, ['R', 176, 83], 506, ['R', 54, 150], 189, ['L', 94, 116], 220, ['R', 122, 75], 395, ['L', 165, 56], 71, ['R', 30, 123], 219, ['L', 93, 83], 84, ['R', 84, 160]],
    hills: [[17, 1150, 1900, 0.6], [9, -900, 760, 2.1]], // [Hoehe, Wellenlaenge x, z, Phase]
  },
  stadion: {
    name: 'Stadionkurs', free: [0, 6],
    segs: [1111, ['R', 101, 118], 235, ['L', 61, 44], 30, ['R', 68, 61], 388, ['R', 33, 142], 456, ['L', 117, 98], 186, ['R', 64, 120], 119, ['R', 105, 61]],
    hills: [[3, 1500, 1300, 0]],
  },
  alpen: {
    name: 'Alpenring', free: [0, 10],
    segs: [577, ['R', 47, 83.34], 209, ['L', 103, 34.47], 175, ['R', 106, 39.82], 152, ['R', 31, 65.7], 167, ['R', 37, 80.99], 40, ['L', 95, 90.66], 81, ['L', 28, 50.64], 217, ['R', 31, 130.65], 151, ['L', 59, 52.67], 294, ['R', 85, 67.92], 138, ['R', 67, 71.3], 200, ['R', 34, 75.46], 303, ['L', 36, 124.48], 197, ['L', 51, 31.5], 218, ['R', 41, 170.34], 179, ['L', 41, 41.1]],
    hills: [[22, 2200, 2600, 0.4], [6, -800, 1100, 1.2]],
  },
  kueste: {
    name: 'Küstenkurs', free: [0, 8],
    segs: [895, ['L', 137, 79.76], 118, ['R', 210, 49.57], 226, ['L', 132, 37.69], 153, ['L', 124, 50.16], 311, ['R', 272, 51.1], 235, ['L', 147, 53.31], 117, ['L', 184, 93.15], 376, ['L', 221, 38.58], 376, ['R', 186, 77.7], 117, ['L', 122, 27.32], 199, ['L', 195, 46.25], 314, ['L', 169, 79.14], 130, ['L', 273, 33.01]],
    hills: [[5, 1900, 1500, 0.9]],
  },
  wald: {
    name: 'Waldschleife', free: [0, 16],
    segs: [884, ['L', 191, 78.39], 63, ['L', 96, 41.41], 209, ['L', 125, 42.93], 160, ['R', 176, 63.14], 130, ['R', 109, 85], 414, ['L', 156, 83.35], 187, ['R', 96, 80.17], 46, ['R', 73, 84.47], 235, ['R', 81, 44.87], 407, ['L', 93, 93.97], 207, ['R', 66, 41.27], 171, ['R', 89, 45.74], 193, ['L', 144, 73.94], 118, ['R', 64, 122.51], 158, ['R', 71, 32.88], 150, ['R', 152, 76], 176, ['L', 117, 78.34], 197, ['L', 117, 77.83], 330, ['L', 78, 82.87], 55, ['R', 95, 37.3], 242, ['R', 48, 154.14], 304, ['R', 190, 42.58], 186, ['L', 119, 109.52], 352, ['R', 118, 68.47], 310, ['R', 107, 68.92], 57, ['R', 50, 36.2], 357, ['R', 99, 38.89]],
    hills: [[15, 1700, 2100, 1.7], [6, -760, 900, 0.2]],
  },
  kurven: {
    name: 'Kurvenlabor', free: [0, 6],
    segs: [412, ['L', 36, 89.42], 41, ['R', 28, 39.85], 51, ['L', 24, 148.31], 88, ['R', 22, 170.2], 118, ['L', 34, 150.71], 91, ['L', 46, 81.15], 68, ['R', 22, 130.17], 84, ['L', 54, 53.68], 133, ['L', 43, 94.1], 146, ['L', 55, 82.85]],
    hills: [[2, 700, 900, 0]],
  },
};

function trace(segs) {
  let x = 0, z = 0, a = 0; // a = Fahrtrichtung, 0 = Norden (-z), rechts positiv
  const pts = [{ x, z }];
  for (const s of segs) {
    if (typeof s === 'number') {
      const n = Math.max(1, Math.round(s / 10));
      for (let i = 1; i <= n; i++) pts.push({ x: x + (Math.sin(a) * s * i) / n, z: z - (Math.cos(a) * s * i) / n });
      x += Math.sin(a) * s; z -= Math.cos(a) * s;
    } else {
      const [d, r, deg] = s, sg = d === 'R' ? 1 : -1, tot = (deg * Math.PI) / 180;
      const cx = x + Math.cos(a) * r * sg, cz = z + Math.sin(a) * r * sg;
      const n = Math.max(3, Math.ceil((tot * r) / 8));
      for (let i = 1; i <= n; i++) {
        const b = a + (sg * tot * i) / n;
        pts.push({ x: cx - Math.cos(b) * r * sg, z: cz - Math.sin(b) * r * sg });
      }
      a += sg * tot;
      x = cx - Math.cos(a) * r * sg; z = cz - Math.sin(a) * r * sg;
    }
  }
  return { pts, x, z, a };
}

// Schliesst die Runde ueber zwei Geraden; null, wenn das nicht aufgeht.
export function closeLoop(segs, free) {
  const s = segs.slice(), end = trace(s);
  const dir = (k) => { let a = 0; for (let i = 0; i < k; i++) if (typeof s[i] !== 'number') a += ((s[i][0] === 'R' ? 1 : -1) * s[i][2] * Math.PI) / 180; return [Math.sin(a), -Math.cos(a)]; };
  const [u, v] = free.map(dir), det = u[0] * v[1] - u[1] * v[0];
  if (Math.abs(det) < 0.2) return null;
  s[free[0]] += (-end.x * v[1] + end.z * v[0]) / det;
  s[free[1]] += (-u[0] * end.z + u[1] * end.x) / det;
  return s[free[0]] > 40 && s[free[1]] > 40 ? s : null;
}

export function circuitPoints(def) {
  const segs = closeLoop(def.segs, def.free);
  const p = trace(segs).pts; p.pop();
  // gleichmaessig abtasten und Kurveneingaenge weich machen (Klothoiden-Ersatz)
  const cum = [0]; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; cum.push(cum[i] + Math.hypot(q.x - p[i].x, q.z - p[i].z)); }
  const L = cum[p.length], n = Math.round(L / 8); let out = [], j = 0;
  for (let k = 0; k < n; k++) {
    const s = (L * k) / n; while (cum[j + 1] < s) j++;
    const t = (s - cum[j]) / (cum[j + 1] - cum[j] || 1), a = p[j], b = p[(j + 1) % p.length];
    out.push({ x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t) });
  }
  for (let it = 0; it < 6; it++) out = out.map((q, i) => { const a = out[(i + n - 1) % n], b = out[(i + 1) % n]; return { x: (a.x + 2 * q.x + b.x) / 4, z: (a.z + 2 * q.z + b.z) / 4 }; });
  // Start-/Ziellinie in die Mitte der ersten Geraden
  const k0 = Math.round((segs[0] * 0.55) / 8);
  out = out.slice(k0).concat(out.slice(0, k0));
  const o = out[0];
  return { pts: out.map((q) => ({ x: q.x - o.x, z: q.z - o.z })), length: L };
}

// Datenquelle im Format, das sonst Overpass/Hoehenkacheln liefern
export function circuitSource(id) {
  const def = CIRCUITS[id], proj = new Projection(ORIGIN.lat, ORIGIN.lon), { pts, length } = circuitPoints(def);
  const h = (x, z) => { let y = 320; for (const [A, wx, wz, ph] of def.hills) y += A * Math.sin((x / wx + z / wz) * Math.PI * 2 + ph); return y; };
  const ids = pts.map((_, i) => i + 1), els = [], per = Math.ceil(pts.length / 6);
  for (let a = 0, w = 1; a < pts.length; a += per, w++) {
    const nodes = [], geometry = [];
    for (let i = a; i <= Math.min(a + per, pts.length); i++) { const k = i % pts.length, g = proj.toLatLon(pts[k].x, pts[k].z); nodes.push(ids[k]); geometry.push({ lat: g.lat, lon: g.lon }); }
    els.push({ type: 'way', id: w, nodes, geometry, tags: { highway: 'raceway', oneway: 'yes', lanes: '3', name: def.name } });
  }
  return { id, def, origin: ORIGIN, length, elements: () => els, height: (lat, lon) => { const p = proj.toLocal(lat, lon); return h(p.x, p.z); } };
}

// Kleine Karte der Strecke fuer die Auswahl
export function circuitMap(id, size = 64) {
  const { pts } = circuitPoints(CIRCUITS[id]), X = pts.map((p) => p.x), Z = pts.map((p) => p.z), x0 = Math.min(...X), z0 = Math.min(...Z), w = Math.max(...X) - x0, h = Math.max(...Z) - z0, k = (size - 8) / Math.max(w, h);
  const P = (p) => [((p.x - x0 - w / 2) * k + size / 2).toFixed(1), ((p.z - z0 - h / 2) * k + size / 2).toFixed(1)], s = P(pts[0]);
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" d="M${pts.filter((_, i) => i % 3 === 0).map((p) => P(p).join(' ')).join('L')}Z"/><circle cx="${s[0]}" cy="${s[1]}" r="3.4" fill="#ff8f5a"/></svg>`;
}

// Alle Stuetzpunkte einer Runde in Fahrtrichtung (ab Start/Ziel)
export function lapPoints(net) {
  const out = [];
  for (const r of net.roads) if (r.kind === 'raceway') for (let i = 0; i < r.n - 1; i++) out.push({ x: r.x[i], y: r.y[i], z: r.z[i], tx: r.tx[i], tz: r.tz[i], road: r, i, off: 0, hw: r.hw, gx: r.x[i], gz: r.z[i] });
  return out;
}

export function circuitRoute(net, laps) {
  const lap = lapPoints(net), n = lap.length;
  const pre = 3, pts = lap.slice(n - pre);
  for (let l = 0; l < laps; l++) pts.push(...lap);
  pts.push(...lap.slice(0, 30));
  const cum = new Float32Array(pts.length);
  for (let i = 1; i < pts.length; i++) cum[i] = cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
  const per = Math.min(8, Math.max(3, Math.round((n * 6) / 700))), cps = [];
  for (let l = 0; l < laps; l++) for (let k = 1; k <= per; k++) cps.push({ idx: pre + l * n + Math.round((n * k) / per), lap: l + 1, lapEnd: k === per, finish: k === per && l === laps - 1 });
  return { pts, cum, length: cum[pre + laps * n], cps, laps };
}

// ---------- Kulisse ----------
const lam = (c, o = {}) => new THREE.MeshLambertMaterial({ color: c, ...o });

function banner(txt, bg, fg, w, h) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = Math.round((1024 * h) / w);
  const x = c.getContext('2d'); x.fillStyle = bg; x.fillRect(0, 0, c.width, c.height);
  let f = c.height * 0.72; x.font = `italic 800 ${f}px system-ui, sans-serif`;
  const mw = x.measureText(txt).width; if (mw > 960) { f *= 960 / mw; x.font = `italic 800 ${f}px system-ui, sans-serif`; }
  x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(txt, 512, c.height * 0.54);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), lam(0xffffff, { map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.25 }));
}

export function buildDecor(world, src) {
  const net = world.network, lap = lapPoints(net), n = lap.length, R = rng(77), grp = new THREE.Group();
  world.scene.add(grp);
  // Seitlicher Punkt neben Stuetzpunkt i (lat > 0 = rechts)
  const at = (i, lat) => { const p = lap[((i % n) + n) % n]; return { x: p.x - p.tz * lat, z: p.z + p.tx * lat, y: p.y, yaw: Math.atan2(-p.tx, -p.tz), p }; };
  const clear = (x, z) => { let d = Infinity; net.forEachSeg(x, z, 60, (r, i) => { d = Math.min(d, net._proj(r, i, x, z).d2); }); return Math.sqrt(d) - lap[0].hw; };
  const put = (o, q, dy = 0) => { o.position.set(q.x, q.y + dy, q.z); o.rotation.y = q.yaw; grp.add(o); return o; };
  const box = (parent, w, h, d, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); parent.add(m); return m; };
  const instanced = (geo, mat, list) => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(geo, mat, list.length), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1), c = new THREE.Color();
    list.forEach((o, k) => { m4.compose(new THREE.Vector3(o.x, o.y, o.z), q.setFromEuler(e.set(0, o.yaw, 0)), one); im.setMatrixAt(k, m4); im.setColorAt(k, c.setHex(o.c)); });
    im.computeBoundingSphere(); grp.add(im);
  };
  const turn = (i) => { const a = lap[((i - 2) % n + n) % n], b = lap[(i + 2) % n]; return Math.asin(Math.max(-1, Math.min(1, a.tx * b.tz - a.tz * b.tx))) / 24; }; // rechts +
  const curv = lap.map((_, i) => turn(i));

  // Boxengasse/Tribuene: Seite mit mehr Platz bekommt die Boxen
  const room = (s) => { let m = 1e9; for (let i = -12; i <= 12; i++) m = Math.min(m, clear(at(i, s * 45).x, at(i, s * 45).z)); return m; };
  const pit = room(1) >= room(-1) ? 1 : -1;
  const white = lam(0xe9ecef), dark = lam(0x24272d), glass = lam(0x2b3f52), red = lam(0xc41e2a), grey = lam(0x8d9298);

  // Start/Ziel: Karomuster, Startplaetze, Lichtanlage
  {
    const c = document.createElement('canvas'); c.width = 256; c.height = 32; const x = c.getContext('2d');
    for (let i = 0; i < 32; i++) for (let j = 0; j < 4; j++) { x.fillStyle = (i + j) % 2 ? '#111' : '#f4f4f4'; x.fillRect(i * 8, j * 8, 8, 8); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter;
    const decal = (o) => lam(0xffffff, { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, ...o });
    const pitch = Math.atan2(lap[1].y - lap[n - 1].y, 12);
    const flat = (w, d, mat, q) => { const g = new THREE.Group(); const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), mat); m.rotation.x = pitch; g.add(m); put(g, q, 0.025); };
    flat(lap[0].hw * 2 - 2, 1.5, decal({ map: t }), at(0, 0));
    const w = decal(); for (let k = 0; k < 9; k++) { const q = at(-2 - k * 1, (k % 3 - 1) * 3.2); flat(1.6, 0.16, w, q); }
    const g = new THREE.Group(), W = lap[0].hw + 2.2;
    for (const s of [-1, 1]) box(g, 0.6, 9, 0.6, dark, s * W, 3.5, 0);
    box(g, 2 * W + 0.6, 1.7, 0.7, dark, 0, 7.4, 0);
    for (const s of [1, -1]) { const b = banner(src.def.name.toUpperCase(), '#c41e2a', '#ffffff', 11, 1.3); b.position.set(0, 7.4, s * 0.36); if (s < 0) b.rotation.y = Math.PI; g.add(b); }
    put(g, at(1, 0));
  }
  // Boxengebaeude
  for (let k = -9; k <= 7; k += 4) {
    const q = at(k, pit * (lap[0].hw + 17)), g = new THREE.Group();
    box(g, 11, 11, 24.6, white, 0, 2.2, 0); box(g, 12.5, 0.5, 24.8, dark, 0, 7.9, 0); box(g, 11.3, 1.7, 23.4, glass, 0, 5.7, 0);
    for (let d = -9; d <= 9; d += 6) box(g, 0.2, 3.2, 4.6, k % 8 ? grey : red, -pit * 5.55, 1.9, d);
    put(g, q);
  }
  // Tribuenen mit Publikum
  const crowd = [], cols = [0xd8433a, 0x2f6fd0, 0xf0c030, 0xf2f2f2, 0x30343c, 0x46a858, 0xe88030];
  const stand = (i, s, len) => {
    for (let k = 0; k < len; k++) {
      const q = at(i + k * 3, s * (lap[0].hw + 16)); if (clear(q.x, q.z) < 13) continue;
      const g = new THREE.Group();
      for (let r = 0; r < 8; r++) {
        box(g, 1.3, 4 + r * 0.65, 18.4, r % 2 ? grey : white, s * (r * 1.3 - 4.5), (4 + r * 0.65) / 2 - 3, 0);
        for (let p = -8.4; p <= 8.4; p += 1.05) if (R() < 0.72) {
          const lx = s * (r * 1.3 - 4.5), c = Math.cos(q.yaw), sn = Math.sin(q.yaw), z0 = p + R() * 0.3;
          crowd.push({ x: q.x + c * lx + sn * z0, y: q.y + 1.35 + r * 0.65, z: q.z - sn * lx + c * z0, yaw: q.yaw, c: cols[(R() * cols.length) | 0] });
        }
      }
      box(g, 11.5, 0.25, 18.4, red, s * 0.6, 8.6, 0).rotation.z = s * 0.1; box(g, 0.4, 11, 0.4, dark, s * 5.4, 3, 0);
      put(g, q);
    }
  };
  stand(-14, -pit, 8);

  // Kurven: Bremstafeln, Reifenstapel, Zusatztribuene an der engsten Kurve
  const tyres = [], corners = [];
  for (let i = 0; i < n; i++) {
    if (Math.abs(curv[i]) < 1 / 130) continue;
    let j = i; while (j < n && Math.abs(curv[j]) >= 1 / 130 && curv[j] * curv[i] > 0) j++;
    if (j - i > 5) { let mx = 0; for (let k = i; k < j; k++) mx = Math.max(mx, Math.abs(curv[k])); corners.push({ a: i, b: j, s: Math.sign(curv[i]), k: mx }); }
    i = j;
  }
  corners.forEach((c, ci) => {
    const out = -c.s, prev = corners[(ci + corners.length - 1) % corners.length], gap = ((c.a - prev.b + n) % n) * 6;
    for (const d of [150, 100, 50]) {
      if (gap < d + 40) continue;
      const q = at(c.a - Math.round(d / 6), out * (lap[0].hw + 3)), g = new THREE.Group();
      box(g, 0.12, 1.6, 0.12, dark, 0, 0.5, 0); const b = banner(String(d), '#ffffff', '#111111', 1.5, 0.9); b.position.set(0, 1.6, 0.05); g.add(b); box(g, 1.55, 0.95, 0.06, dark, 0, 1.6, 0);
      put(g, q);
    }
    for (let k = c.a; k <= c.b + 6; k++) for (const f of [0, 0.34, 0.67]) {
      const A = at(k, out * (lap[0].hw + 13)), B = at(k + 1, out * (lap[0].hw + 13)), x = lerp(A.x, B.x, f), z = lerp(A.z, B.z, f);
      if (clear(x, z) < 11.5) continue;
      tyres.push({ x, y: lerp(A.y, B.y, f) + 0.2, z, yaw: A.yaw, c: (k + (f > 0.5)) % 2 ? 0xf2f2f2 : 0xd02430 });
    }
  });
  const tight = corners.slice().sort((a, b) => b.k - a.k)[0];
  if (tight) stand(tight.b + 4, -tight.s, 4);
  instanced(new THREE.BoxGeometry(0.5, 0.75, 0.32), lam(0xffffff), crowd);
  instanced(new THREE.BoxGeometry(0.9, 1.3, 2.35), lam(0xffffff), tyres);

  // Werbebanden
  const ads = [['SCHRÄGLAGE', '#1440a8', '#fff'], ['OKTAN 102', '#f2b705', '#111'], ['GRIP & SÖHNE', '#111', '#ff6a10'], ['KURVENÖL 10W-60', '#0f7a3c', '#fff'], ['KNIESCHLEIFER e.V.', '#c41e2a', '#fff']];
  for (let i = 45, a = 0; i < n - 20; i += 37) {
    const s = R() < 0.5 ? 1 : -1; let bad = false;
    for (let k = -2; k <= 2; k++) if (Math.abs(curv[(i + k + n) % n]) > 1 / 400) bad = true;
    const q = at(i, s * (lap[0].hw + 7)); if (bad || clear(q.x, q.z) < 6) continue;
    const g = new THREE.Group(), [t, bg, fg] = ads[a++ % ads.length], b = banner(t, bg, fg, 12, 1.3);
    b.rotation.y = -s * Math.PI / 2; b.position.set(-s * 0.12, 0.75, 0); g.add(b); box(g, 0.2, 2.2, 12.1, dark, 0, 0.35, 0); put(g, q);
  }
  mergeStatic(grp);
  grp.traverse((m) => { if (m.isMesh) { m.castShadow = !m.material.polygonOffset; m.receiveShadow = true; } });
  return grp;
}
