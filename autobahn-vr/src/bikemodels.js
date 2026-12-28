// Motorrad-Modelle: Superbike, Naked, Cafe Racer, Cruiser (alles prozedural).
import * as THREE from 'three';
import { SPECS } from './specs.js';
import { mergeStatic } from './merge.js';
import { contactMaterial, creased } from './style.js';

const std = (c, metal, rough, o = {}) => new THREE.MeshStandardMaterial({ color: c, metalness: metal, roughness: rough, ...o });
let simple = false; // Grafik niedrig: Lack ohne Klarlackschicht
const lacquer = (c) => simple ? std(c, 0.35, 0.28) : new THREE.MeshPhysicalMaterial({ color: c, metalness: 0.45, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.06 });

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
  return creased(g);
}

// Breite entlang der Laenge veraendern (spitze Nase, schmales Heck)
function taper(geo, fn) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * fn(p.getZ(i), p.getY(i)));
  p.needsUpdate = true;
  return creased(geo);
}
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const noseTaper = (z, y) => (0.42 + 0.58 * ss(-1.13, -0.62, z)) * (1 - 0.18 * ss(0.9, 1.15, y));
const tailTaper = (z) => 1 - 0.45 * ss(0.4, 1.12, z);


const V = (x, y, z) => new THREE.Vector3(x, y, z);
const rodGeo = (a, b, r0, r1 = r0, seg = 12) => {
  const d = new THREE.Vector3().subVectors(b, a);
  const g = new THREE.CylinderGeometry(r1, r0, d.length(), seg);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.clone().normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
};
// Koerper aus Ellipsen-Querschnitten: [z, y, halbe Breite, halbe Hoehe]
function loft(sec, seg = 24, pow = 1) {
  const path = (k) => new THREE.CatmullRomCurve3(sec.map((s) => V(s[0], s[k], 0)));
  const cy = path(1), cw = path(2), ch = path(3), N = sec.length * 6;
  const pos = [], idx = [];
  const sp = (v) => Math.sign(v) * Math.abs(v) ** pow;
  for (let i = 0; i <= N; i++) {
    const t = i / N, a = cy.getPoint(t), w = Math.max(0.001, cw.getPoint(t).y), h = Math.max(0.001, ch.getPoint(t).y);
    for (let j = 0; j <= seg; j++) {
      const f = (j / seg) * Math.PI * 2;
      pos.push(sp(Math.cos(f)) * w, a.y + sp(Math.sin(f)) * h, a.x);
    }
  }
  const S = seg + 1;
  for (let i = 0; i < N; i++) for (let j = 0; j < seg; j++) {
    const a = i * S + j, b = a + 1, c = a + S, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const tubeGeo = (pts, r, seg = 40) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => V(...p)), false, 'centripetal'), seg, r, 12);

function makeKit(g, L) {
  const M = {
    paint: lacquer(L.main), paint2: lacquer(L.second),
    black: std(0x141518, 0.2, 0.6), carbon: std(0x202226, 0.6, 0.35), alu: std(0xaab0b8, 0.9, 0.3),
    chrome: std(0xe6e9ee, 1.0, 0.12), tire: std(0x0e0e10, 0, 0.92), rimMat: std(L.rim, 0.6, 0.35),
    gold: std(0xd8a838, 1.0, 0.25), caliper: std(0xd02020, 0.5, 0.35), ti: std(0x8a8f99, 1.0, 0.28),
    engine: std(0x35383e, 0.7, 0.45), leather: std(0x6b3a1e, 0, 0.7),
    lampMat: std(0xffffff, 0, 0.1, { emissive: 0xfff3d6, emissiveIntensity: 2.2 }),
    tail: std(0xff1a1a, 0, 0.4, { emissive: 0xff0000, emissiveIntensity: 1.5 }),
  };
  const wheels = [];
  const add = (geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, parent = g) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    parent.add(m);
    return m;
  };
  // style: 'cast' (5 Speichen) | 'wire' (Drahtspeichen)
  const wheel = (parent, x, y, z, { rear = false, style = 'cast', R = 0.33, tr = rear ? 0.09 : 0.075, rim = M.rimMat } = {}) => {
    const hub = new THREE.Group(); hub.position.set(x, y, z); parent.add(hub);
    const w = new THREE.Group(); hub.add(w); wheels.push({ w, R });
    const ri = R - tr * 1.27;
    add(new THREE.TorusGeometry(R - tr, tr, 12, 40).rotateY(Math.PI / 2), M.tire, 0, 0, 0, 0, 0, 0, w);
    add(new THREE.TorusGeometry(ri, 0.018, 6, 40).rotateY(Math.PI / 2), rim, 0, 0, 0, 0, 0, 0, w);
    add(new THREE.CylinderGeometry(0.05, 0.05, 0.12, 14).rotateZ(Math.PI / 2), M.alu, 0, 0, 0, 0, 0, 0, w);
    if (style === 'cast') {
      const spoke = new THREE.BoxGeometry(0.02, ri - 0.045, 0.035).translate(0, 0.0175 + ri / 2, 0);
      for (let k = 0; k < 5; k++) add(spoke, rim, 0, 0, 0, (k * Math.PI * 2) / 5, 0, 0, w);
    } else {
      const n = 32, im = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.0022, 0.0022, 1, 5), M.chrome, n);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
      for (let k = 0; k < n; k++) {
        const f = (k / n) * Math.PI * 2, sx = k % 2 ? 0.045 : -0.045, tw = (k % 4 < 2 ? 1 : -1) * 0.5;
        const a = V(sx, Math.cos(f + tw) * 0.045, Math.sin(f + tw) * 0.045), b = V(0, Math.cos(f) * ri, Math.sin(f) * ri);
        const d = b.clone().sub(a);
        m4.compose(a.clone().add(b).multiplyScalar(0.5), q.setFromUnitVectors(V(0, 1, 0), d.clone().normalize()), V(1, d.length(), 1));
        im.setMatrixAt(k, m4);
      }
      w.add(im);
    }
    const discMat = std(0xc8ccd2, 0.9, 0.3, { side: THREE.DoubleSide });
    for (const sx of rear || style === 'wire' ? [-0.07] : [-0.065, 0.065]) {
      add(new THREE.RingGeometry(0.1, 0.155, 32).rotateY(Math.PI / 2), discMat, sx, 0, 0, 0, 0, 0, w);
      add(new THREE.BoxGeometry(0.035, 0.09, 0.07), M.caliper, sx * 1.25, 0.1, rear ? 0.1 : 0.11, 0.5, 0, 0, hub);
    }
    return hub;
  };
  // Lenkerenden mit Griff, Hebel, Schalterblock, Behaelter. p = Griffmitte, dir = Richtung nach aussen
  const grip = (bars, sx, p, dir, gripMat = M.black) => {
    const d = V(dir[0] * sx, dir[1], dir[2]).normalize(), c = V(p[0] * sx, p[1], p[2]);
    const at = (t) => c.clone().addScaledVector(d, t);
    add(rodGeo(at(-0.065), at(0.06), 0.0185), gripMat, 0, 0, 0, 0, 0, 0, bars);
    for (let k = 0; k < 6; k++) add(rodGeo(at(-0.05 + k * 0.018), at(-0.044 + k * 0.018), 0.0202), gripMat, 0, 0, 0, 0, 0, 0, bars);
    add(rodGeo(at(0.06), at(0.085), 0.02), M.alu, 0, 0, 0, 0, 0, 0, bars);
    // Hebel
    const l0 = at(-0.09).add(V(0, 0.004, -0.03)), l1 = at(-0.02).add(V(0, -0.002, -0.06)), l2 = at(0.075).add(V(0, -0.006, -0.05));
    add(tubeGeo([l0.toArray(), l1.toArray(), l2.toArray()], 0.0055, 14), M.alu, 0, 0, 0, 0, 0, 0, bars);
    // Schalterblock
    const b = add(new THREE.BoxGeometry(0.042, 0.04, 0.045), M.black, 0, 0, 0, 0, 0, 0, bars); b.position.copy(at(-0.092));
    const kn = add(new THREE.BoxGeometry(0.014, 0.012, 0.006), sx > 0 ? std(0xd01818, 0, 0.5) : std(0x9aa0a8, 0, 0.5), 0, 0, 0, 0, 0, 0, bars); kn.position.copy(at(-0.092)).add(V(0, 0.008, 0.024));
    const kn2 = add(new THREE.BoxGeometry(0.018, 0.007, 0.006), sx > 0 ? std(0x9aa0a8, 0, 0.5) : std(0xe0a010, 0, 0.5), 0, 0, 0, 0, 0, 0, bars); kn2.position.copy(at(-0.092)).add(V(0, -0.008, 0.024));
    // Bremsfluessigkeits-/Kupplungsbehaelter
    const r = add(new THREE.CylinderGeometry(0.017, 0.015, 0.03, 14), std(0xd8d2b8, 0, 0.35), 0, 0, 0, 0, 0, 0, bars); r.position.copy(at(-0.115)).add(V(0, 0.032, -0.03));
    const cap = add(new THREE.CylinderGeometry(0.0185, 0.0185, 0.008, 14), M.black, 0, 0, 0, 0, 0, 0, bars); cap.position.copy(r.position).add(V(0, 0.018, 0));
    return c;
  };
  const mirror = (parent, sx, foot, head, round) => {
    add(tubeGeo([foot, [(foot[0] + head[0]) / 2, head[1] - 0.02, foot[2]], head].map((p) => [p[0] * sx, p[1], p[2]]), 0.0055, 14), round ? M.chrome : M.black, 0, 0, 0, 0, 0, 0, parent);
    const glass = std(0x51606e, 0.9, 0.08);
    const [x, y, z] = head;
    if (round) {
      add(new THREE.CylinderGeometry(0.05, 0.042, 0.018, 24).rotateX(Math.PI / 2), M.chrome, x * sx, y, z, -0.05, 0, 0, parent);
      add(new THREE.CircleGeometry(0.045, 24), glass, x * sx, y, z + 0.0105, -0.05, 0, 0, parent);
    } else {
      add(new THREE.BoxGeometry(0.12, 0.05, 0.02), M.black, x * sx, y, z, -0.05, 0, sx * 0.12, parent);
      add(new THREE.PlaneGeometry(0.11, 0.042), glass, x * sx, y, z + 0.0105, -0.05, 0, sx * 0.12, parent);
    }
  };
  // Zylinder mit Kuehlrippen, entlang +y ab (x,y,z), nach vorne geneigt um rx
  const finned = (x, y, z, rx, w, d, h, n, cap = M.alu) => {
    const c = new THREE.Group(); c.position.set(x, y, z); c.rotation.x = rx; g.add(c);
    add(new THREE.BoxGeometry(w * 0.8, h, d * 0.8), M.engine, 0, h / 2, 0, 0, 0, 0, c);
    for (let k = 0; k < n; k++) add(new THREE.BoxGeometry(w, 0.008, d), M.engine, 0, (h * (k + 0.5)) / n, 0, 0, 0, 0, c);
    add(new THREE.BoxGeometry(w * 0.92, 0.05, d * 0.85), cap, 0, h + 0.022, 0, 0, 0, 0, c);
    return c;
  };
  const roundLamp = (parent, x, y, z, r, shell) => {
    add(new THREE.SphereGeometry(r, 24, 14, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), shell, x, y, z, 0, 0, 0, parent);
    add(new THREE.TorusGeometry(r, 0.008, 8, 32), M.chrome, x, y, z, 0, 0, 0, parent);
    add(new THREE.CircleGeometry(r * 0.95, 28).rotateY(Math.PI), M.lampMat, x, y, z - 0.004, 0, 0, 0, parent);
  };
  return { g, M, add, wheel, wheels, grip, mirror, finned, roundLamp, rod: (a, b, r, mat, parent = g, r1) => add(rodGeo(V(...a), V(...b), r, r1), mat, 0, 0, 0, 0, 0, 0, parent), tube: (pts, r, mat, parent = g) => add(tubeGeo(pts, r), mat, 0, 0, 0, 0, 0, 0, parent), mesh: (geo, mat, parent = g) => { const m = new THREE.Mesh(geo, mat); parent.add(m); return m; } };
}

// ---------- Superbike ----------
function buildSport(K) {
  const { g, add } = K;
  const { paint, paint2, black, carbon, alu, chrome, gold, ti } = K.M;
  K.wheel(g, 0, 0.33, 0.74, { rear: true });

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
    new THREE[simple ? 'MeshStandardMaterial' : 'MeshPhysicalMaterial']({ color: 0x8fa8c0, metalness: 0, roughness: 0.04, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }),
    0, 1.2, -0.6, 0.78);
  scr.scale.set(1, 1, 0.8);
  // Spiegel an der Verkleidung
  for (const sx of [-1, 1]) {
    add(new THREE.BoxGeometry(0.1, 0.015, 0.02), black, sx * 0.25, 1.09, -0.68, 0, 0, sx * 0.3);
    const mir = add(new THREE.SphereGeometry(1, 14, 8), paint, sx * 0.31, 1.12, -0.68);
    mir.scale.set(0.075, 0.04, 0.035);
    add(new THREE.BoxGeometry(0.1, 0.05, 0.005), std(0x3a4652, 0.4, 0.15), sx * 0.31, 1.12, -0.645);
  }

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
  K.wheel(fork, 0, -0.67, -0.25);
  const fender = add(new THREE.TorusGeometry(0.33, 0.05, 6, 16, Math.PI * 0.5).rotateY(Math.PI / 2), paint, 0, -0.67, -0.25, Math.PI * 0.22, 0, 0, fork);
  fender.scale.set(1.5, 1, 1);

  return { bars, dash: { parent: g, pos: [0, 1.165, -0.53], rot: -0.5 } };
}

// ---------- Naked / Streetfighter ----------
function buildNaked(K) {
  const { add, rod, tube, mesh, M } = K;
  const { paint, paint2, black, carbon, alu, gold, ti, engine } = M;
  K.wheel(K.g, 0, 0.33, 0.74, { rear: true, tr: 0.095 });
  for (const sx of [-0.13, 0.13]) mesh(profile([[0.02, 0.5], [0.76, 0.38], [0.76, 0.29], [0.02, 0.4]], 0.05, 0.012, false), black).position.x = sx;
  // Motorblock (Reihendreizylinder)
  add(new THREE.BoxGeometry(0.34, 0.2, 0.4), engine, 0, 0.42, -0.02);
  K.finned(0, 0.5, -0.12, -0.35, 0.36, 0.2, 0.2, 6, alu);
  for (const sx of [-1, 1]) add(new THREE.CylinderGeometry(0.085, 0.09, 0.05, 24).rotateZ(Math.PI / 2), alu, sx * 0.185, 0.41, 0.06);
  // Gitterrohrrahmen in Zweitfarbe
  for (const sx of [-1, 1]) {
    const T = [[0.07, 0.95, -0.42], [0.17, 0.87, -0.2], [0.19, 0.8, 0.02], [0.17, 0.7, 0.18]];
    const B = [[0.07, 0.82, -0.44], [0.18, 0.7, -0.2], [0.2, 0.62, -0.02], [0.17, 0.5, 0.16]];
    const m = (p) => [p[0] * sx, p[1], p[2]];
    for (let k = 0; k < 3; k++) { rod(m(T[k]), m(T[k + 1]), 0.013, paint2); rod(m(B[k]), m(B[k + 1]), 0.013, paint2); rod(m(B[k]), m(T[k + 1]), 0.01, paint2); }
    rod(m(T[3]), m(B[3]), 0.013, paint2);
    add(new THREE.CylinderGeometry(0.012, 0.012, 0.12, 8).rotateZ(Math.PI / 2), alu, sx * 0.2, 0.42, 0.28);
  }
  // Kuehler, Bugspoiler
  add(new THREE.BoxGeometry(0.32, 0.24, 0.03), black, 0, 0.66, -0.4, 0.25);
  mesh(profile([[-0.36, 0.46], [-0.16, 0.28], [0.14, 0.26], [0.16, 0.34], [-0.12, 0.4]], 0.3, 0.03), paint);
  // Kruemmer + kurzer Unterflurtopf
  for (const x of [-0.1, 0, 0.1]) tube([[x, 0.62, -0.28], [x, 0.5, -0.42], [x * 0.8, 0.32, -0.3], [x * 0.4 + 0.06, 0.25, 0]], 0.017, ti);
  add(new THREE.CylinderGeometry(0.06, 0.07, 0.36, 18).rotateX(Math.PI / 2), ti, 0.17, 0.36, 0.42, -0.3);
  add(new THREE.CylinderGeometry(0.035, 0.05, 0.03, 16).rotateX(Math.PI / 2), black, 0.17, 0.418, 0.605, -0.3);
  // Muskuloeser Tank mit Schultern
  mesh(loft([[-0.5, 0.95, 0.05, 0.03], [-0.42, 0.97, 0.2, 0.07], [-0.24, 0.99, 0.215, 0.1], [-0.02, 0.98, 0.17, 0.1], [0.14, 0.93, 0.125, 0.07], [0.22, 0.89, 0.08, 0.03]], 28, 0.72), paint);
  mesh(loft([[-0.42, 1.005, 0.03, 0.04], [-0.24, 1.04, 0.035, 0.055], [-0.02, 1.03, 0.03, 0.055], [0.12, 0.96, 0.02, 0.04]], 12), paint2);
  add(new THREE.CylinderGeometry(0.038, 0.038, 0.012, 20), alu, 0, 1.095, -0.2);
  // Kuehlerblenden
  for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.02, 0.1, 0.2), black, sx * 0.19, 0.86, -0.36, 0.5, sx * 0.25);
  // Sitz + kurzes, hohes Heck
  mesh(profile([[0.14, 0.93], [0.45, 0.92], [0.74, 1.02], [0.76, 0.98], [0.46, 0.86], [0.18, 0.86]], 0.26, 0.04), black);
  mesh(taper(profile([[0.16, 0.86], [0.5, 0.88], [0.92, 1.03], [0.95, 0.99], [0.55, 0.78], [0.22, 0.72]], 0.22, 0.04), tailTaper), paint);
  add(new THREE.BoxGeometry(0.12, 0.02, 0.03), M.tail, 0, 0.995, 0.95);
  add(new THREE.BoxGeometry(0.2, 0.11, 0.01), std(0xf0f0f0, 0, 0.6), 0, 0.72, 1.12, 0.25);
  rod([0, 0.85, 0.8], [0, 0.76, 1.1], 0.012, black);

  // Lenkung
  const bars = new THREE.Group(); bars.position.set(0, 1.0, -0.5); K.g.add(bars);
  add(new THREE.BoxGeometry(0.26, 0.028, 0.11), alu, 0, -0.005, 0.03, 0, 0, 0, bars);
  tube([[-0.31, 0.075, 0.12], [-0.17, 0.075, 0.075], [-0.06, 0.055, 0.03], [0.06, 0.055, 0.03], [0.17, 0.075, 0.075], [0.31, 0.075, 0.12]], 0.013, black, bars);
  for (const sx of [-1, 1]) {
    rod([sx * 0.045, 0, 0.03], [sx * 0.045, 0.06, 0.03], 0.016, alu, bars);
    K.grip(bars, sx, [0.36, 0.075, 0.135], [1, 0, 0.3]);
    K.mirror(bars, sx, [0.23, 0.08, 0.08], [0.34, 0.2, 0.02], false);
    rod([sx * 0.1, 0.02, 0.04], [sx * 0.1, -0.3, -0.1], 0.031, gold, bars);
    rod([sx * 0.1, -0.3, -0.1], [sx * 0.1, -0.67, -0.25], 0.025, M.chrome, bars);
  }
  K.wheel(bars, 0, -0.67, -0.25);
  mesh(new THREE.TorusGeometry(0.34, 0.05, 6, 18, 1.5).rotateY(Math.PI / 2).rotateX(0.6), paint, bars).position.set(0, -0.67, -0.25);
  // Maske mit LED-Augen
  mesh(taper(profile([[-0.27, -0.16], [-0.24, 0.0], [-0.12, 0.09], [-0.06, 0.04], [-0.1, -0.17]], 0.24, 0.04), (z) => 0.7 + 0.3 * ss(-0.28, -0.1, z)), paint, bars);
  for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.08, 0.022, 0.03), M.lampMat, sx * 0.055, -0.04, -0.292, 0, sx * 0.35, sx * -0.35, bars);
  add(new THREE.BoxGeometry(0.1, 0.03, 0.03), M.lampMat, 0, -0.115, -0.3, 0, 0, 0, bars);
  return { bars, dash: { parent: bars, pos: [0, 0.135, -0.055], rot: -0.5 }, seat: [0.32, 0.97] };
}

// ---------- Cafe Racer ----------
function buildClassic(K) {
  const { add, rod, tube, mesh, M } = K;
  const { paint, paint2, black, alu, chrome, engine, leather } = M;
  K.wheel(K.g, 0, 0.33, 0.72, { rear: true, style: 'wire', tr: 0.062, rim: chrome });
  for (const sx of [-1, 1]) {
    rod([sx * 0.11, 0.42, 0.12], [sx * 0.11, 0.33, 0.74], 0.018, black);
    // Doppelschocks mit Federn
    rod([sx * 0.125, 0.35, 0.68], [sx * 0.125, 0.76, 0.5], 0.012, chrome);
    for (let k = 0; k < 9; k++) { const t = 0.3 + k * 0.065; add(new THREE.TorusGeometry(0.023, 0.0045, 6, 16).rotateX(Math.PI / 2), black, sx * 0.125, lerpN(0.35, 0.76, t), lerpN(0.68, 0.5, t), -0.41); }
    // Rahmenrohre
    tube([[sx * 0.05, 0.9, -0.46], [sx * 0.1, 0.45, -0.32], [sx * 0.11, 0.26, -0.1], [sx * 0.11, 0.27, 0.2], [sx * 0.1, 0.8, 0.3]], 0.015, black);
    rod([sx * 0.09, 0.78, 0.2], [sx * 0.1, 0.8, 0.8], 0.013, black);
    // Kruemmer und Megaphone
    tube([[sx * 0.09, 0.64, -0.22], [sx * 0.11, 0.6, -0.36], [sx * 0.13, 0.36, -0.36], [sx * 0.15, 0.27, -0.16], [sx * 0.16, 0.27, 0.18]], 0.02, chrome);
    rod([sx * 0.16, 0.27, 0.18], [sx * 0.17, 0.35, 0.78], 0.024, chrome, K.g, 0.05);
    rod([sx * 0.17, 0.35, 0.78], [sx * 0.17, 0.352, 0.8], 0.04, black);
    add(new THREE.CylinderGeometry(0.012, 0.012, 0.11, 8).rotateZ(Math.PI / 2), black, sx * 0.2, 0.4, 0.3);
    // Seitendeckel
    add(new THREE.CylinderGeometry(0.075, 0.075, 0.03, 24).rotateZ(Math.PI / 2), paint, sx * 0.13, 0.65, 0.25);
  }
  // Paralleltwin
  add(new THREE.BoxGeometry(0.26, 0.2, 0.42), alu, 0, 0.38, 0.0);
  for (const sx of [-1, 1]) {
    add(new THREE.CylinderGeometry(0.08, 0.085, 0.04, 28).rotateZ(Math.PI / 2), chrome, sx * 0.145, 0.38, -0.1);
    add(new THREE.CylinderGeometry(0.06, 0.065, 0.04, 28).rotateZ(Math.PI / 2), chrome, sx * 0.145, 0.38, 0.12);
    K.finned(sx * 0.075, 0.48, -0.1, -0.08, 0.14, 0.2, 0.2, 8, chrome);
    add(new THREE.CylinderGeometry(0.028, 0.034, 0.09, 14).rotateX(Math.PI / 2), black, sx * 0.075, 0.66, 0.08);
  }
  // Tank mit Zierlinie und Kniekissen
  mesh(loft([[-0.47, 0.93, 0.03, 0.03], [-0.42, 0.94, 0.12, 0.075], [-0.25, 0.945, 0.145, 0.1], [-0.02, 0.93, 0.125, 0.09], [0.14, 0.9, 0.09, 0.055], [0.19, 0.88, 0.04, 0.02]], 32, 0.85), paint);
  mesh(loft([[-0.4, 0.955, 0.03, 0.068], [-0.25, 0.968, 0.034, 0.081], [-0.02, 0.95, 0.03, 0.074], [0.13, 0.912, 0.018, 0.05]], 12), paint2);
  for (const sx of [-1, 1]) add(new THREE.SphereGeometry(1, 16, 10), black, sx * 0.118, 0.905, 0.0, -0.1, sx * -0.12).scale.set(0.02, 0.05, 0.11);
  add(new THREE.CylinderGeometry(0.034, 0.036, 0.02, 24), chrome, 0, 1.058, -0.24);
  // Sitzbank mit Hoecker und Steppnaehten
  mesh(profile([[0.16, 0.91], [0.55, 0.9], [0.68, 0.94], [0.7, 0.85], [0.2, 0.84]], 0.24, 0.035), leather);
  for (let k = 0; k < 8; k++) add(new THREE.BoxGeometry(0.2, 0.006, 0.006), std(0x3a1e0e, 0, 0.8), 0, 0.925 - Math.abs(k - 3) * 0.001, 0.22 + k * 0.05);
  mesh(loft([[0.62, 0.91, 0.1, 0.06], [0.72, 0.93, 0.115, 0.08], [0.88, 0.92, 0.09, 0.065], [0.96, 0.9, 0.03, 0.02]], 20), paint);
  add(new THREE.CylinderGeometry(0.032, 0.036, 0.04, 18).rotateX(Math.PI / 2), M.tail, 0, 0.9, 0.97);
  mesh(new THREE.TorusGeometry(0.35, 0.035, 6, 24, 1.9).rotateY(Math.PI / 2).rotateX(0.75), chrome).position.set(0, 0.33, 0.72);
  add(new THREE.BoxGeometry(0.18, 0.12, 0.008), std(0xf0f0f0, 0, 0.6), 0, 0.66, 1.035, 0.25);
  rod([0, 0.82, 0.85], [0, 0.68, 1.025], 0.01, black);

  const bars = new THREE.Group(); bars.position.set(0, 1.0, -0.5); K.g.add(bars);
  add(new THREE.BoxGeometry(0.24, 0.022, 0.1), alu, 0, 0, 0.03, 0, 0, 0, bars);
  add(new THREE.CylinderGeometry(0.018, 0.018, 0.02, 6), chrome, 0, 0.018, 0.03, 0, 0, 0, bars);
  tube([[-0.29, 0.03, 0.13], [-0.18, 0.045, 0.06], [-0.05, 0.04, 0.02], [0.05, 0.04, 0.02], [0.18, 0.045, 0.06], [0.29, 0.03, 0.13]], 0.0115, chrome, bars);
  for (const sx of [-1, 1]) {
    K.grip(bars, sx, [0.33, 0.025, 0.155], [1, -0.05, 0.4], leather);
    K.mirror(bars, sx, [0.24, 0.045, 0.09], [0.35, 0.17, 0.03], true);
    rod([sx * 0.09, 0.03, 0.03], [sx * 0.09, -0.36, -0.12], 0.021, chrome, bars);
    rod([sx * 0.09, -0.34, -0.113], [sx * 0.09, -0.67, -0.25], 0.029, alu, bars);
    rod([sx * 0.09, -0.2, -0.06], [sx * 0.09, -0.34, -0.113], 0.032, black, bars); // Faltenbalg
    tube([[sx * 0.05, 0.0, -0.06], [sx * 0.14, -0.1, -0.12], [sx * 0.06, -0.3, -0.1]], 0.004, black, bars);
  }
  K.wheel(bars, 0, -0.67, -0.25, { style: 'wire', tr: 0.055, rim: chrome });
  mesh(new THREE.TorusGeometry(0.35, 0.03, 6, 20, 1.7).rotateY(Math.PI / 2).rotateX(0.75), chrome, bars).position.set(0, -0.67, -0.25);
  K.roundLamp(bars, 0, -0.05, -0.2, 0.09, paint);
  return { bars, dash: { parent: bars, pos: [0, 0.095, -0.06], rot: -0.5 }, seat: [0.36, 0.95] };
}
const lerpN = (a, b, t) => a + (b - a) * t;

// ---------- Cruiser ----------
function buildCruiser(K) {
  const { add, rod, tube, mesh, M } = K;
  const { paint, paint2, black, alu, chrome, engine } = M;
  K.wheel(K.g, 0, 0.33, 0.82, { rear: true, tr: 0.105, rim: chrome });
  mesh(new THREE.TorusGeometry(0.36, 0.075, 8, 30, 2.45).rotateY(Math.PI / 2).rotateX(0.35), paint).position.set(0, 0.33, 0.82);
  add(new THREE.CylinderGeometry(0.035, 0.04, 0.05, 18).rotateX(Math.PI / 2), M.tail, 0, 0.64, 1.14);
  add(new THREE.BoxGeometry(0.2, 0.12, 0.008), std(0xf0f0f0, 0, 0.6), 0, 0.47, 1.245, 0.2);
  // V-Twin 45 Grad
  add(new THREE.BoxGeometry(0.22, 0.2, 0.44), engine, 0, 0.32, 0.03);
  add(new THREE.CylinderGeometry(0.11, 0.115, 0.05, 28).rotateZ(Math.PI / 2), chrome, 0.13, 0.33, -0.04);
  add(new THREE.CylinderGeometry(0.09, 0.095, 0.05, 28).rotateZ(Math.PI / 2), chrome, -0.13, 0.33, 0.12);
  K.finned(0, 0.4, -0.08, -0.4, 0.17, 0.17, 0.28, 11, chrome);
  K.finned(0, 0.4, 0.06, 0.4, 0.17, 0.17, 0.28, 11, chrome);
  add(new THREE.CylinderGeometry(0.075, 0.075, 0.05, 28).rotateZ(Math.PI / 2), chrome, 0.15, 0.62, -0.01); // Luftfilter
  add(new THREE.CylinderGeometry(0.045, 0.045, 0.055, 24).rotateZ(Math.PI / 2), black, 0.152, 0.62, -0.01);
  // Zwei lange Auspuffrohre rechts
  tube([[0.09, 0.6, -0.22], [0.15, 0.52, -0.3], [0.17, 0.33, -0.2], [0.18, 0.27, 0.1], [0.18, 0.27, 0.5]], 0.024, chrome);
  tube([[0.09, 0.6, 0.2], [0.17, 0.5, 0.24], [0.19, 0.37, 0.32], [0.19, 0.35, 0.5]], 0.024, chrome);
  rod([0.18, 0.27, 0.45], [0.18, 0.27, 1.05], 0.043, chrome); rod([0.19, 0.355, 0.45], [0.19, 0.375, 1.02], 0.043, chrome);
  for (const [y, z] of [[0.27, 1.055], [0.375, 1.025]]) add(new THREE.CylinderGeometry(0.034, 0.034, 0.01, 18).rotateX(Math.PI / 2), black, 0.185, y, z);
  for (const sx of [-1, 1]) {
    tube([[sx * 0.05, 0.84, -0.42], [sx * 0.12, 0.45, -0.36], [sx * 0.12, 0.2, -0.15], [sx * 0.12, 0.2, 0.3], [sx * 0.12, 0.55, 0.42], [sx * 0.11, 0.62, 0.62]], 0.019, black);
    rod([sx * 0.13, 0.35, 0.3], [sx * 0.13, 0.33, 0.84], 0.024, black);
    add(new THREE.BoxGeometry(0.1, 0.018, 0.24), black, sx * 0.24, 0.32, -0.36, 0.12); // Trittbretter
  }
  // Tropfentank + Konsole
  mesh(loft([[-0.46, 0.9, 0.05, 0.04], [-0.38, 0.905, 0.135, 0.085], [-0.22, 0.9, 0.165, 0.105], [0.0, 0.86, 0.125, 0.085], [0.16, 0.81, 0.06, 0.045], [0.22, 0.79, 0.02, 0.015]], 32, 0.9), paint);
  for (const sx of [-1, 1]) mesh(loft([[-0.33, 0.895, 0.004, 0.03], [-0.2, 0.89, 0.006, 0.04], [0.02, 0.855, 0.004, 0.02]], 12), paint2).position.x = sx * 0.155;
  mesh(loft([[-0.36, 0.985, 0.03, 0.012], [-0.22, 0.995, 0.045, 0.022], [0.02, 0.935, 0.03, 0.02], [0.14, 0.86, 0.012, 0.01]], 16), chrome);
  add(new THREE.CylinderGeometry(0.033, 0.033, 0.02, 24), chrome, 0, 1.02, -0.2, 0.05);
  // Tiefer Sattel
  mesh(loft([[0.1, 0.8, 0.07, 0.035], [0.22, 0.745, 0.13, 0.05], [0.42, 0.735, 0.17, 0.055], [0.54, 0.78, 0.15, 0.06], [0.6, 0.81, 0.07, 0.03]], 24, 0.8), black);

  const bars = new THREE.Group(); bars.position.set(0, 0.98, -0.5); K.g.add(bars);
  add(new THREE.BoxGeometry(0.26, 0.03, 0.12), chrome, 0, -0.02, 0.02, 0, 0, 0, bars);
  tube([[-0.36, 0.13, 0.27], [-0.31, 0.15, 0.17], [-0.2, 0.15, 0.07], [-0.07, 0.05, 0.03], [0.07, 0.05, 0.03], [0.2, 0.15, 0.07], [0.31, 0.15, 0.17], [0.36, 0.13, 0.27]], 0.0135, chrome, bars);
  for (const sx of [-1, 1]) {
    rod([sx * 0.05, -0.01, 0.03], [sx * 0.05, 0.055, 0.03], 0.017, chrome, bars);
    K.grip(bars, sx, [0.385, 0.115, 0.325], [0.45, -0.25, 1]);
    K.mirror(bars, sx, [0.28, 0.155, 0.13], [0.36, 0.28, 0.08], true);
    rod([sx * 0.1, 0.01, 0.0], [sx * 0.1, -0.3, -0.21], 0.032, chrome, bars);
    rod([sx * 0.1, -0.28, -0.195], [sx * 0.1, -0.65, -0.44], 0.037, black, bars);
  }
  K.wheel(bars, 0, -0.65, -0.44, { style: 'wire', tr: 0.075, rim: chrome });
  mesh(new THREE.TorusGeometry(0.355, 0.055, 8, 22, 1.9).rotateY(Math.PI / 2).rotateX(0.7), paint, bars).position.set(0, -0.65, -0.44);
  K.roundLamp(bars, 0, -0.08, -0.22, 0.1, chrome);
  for (const sx of [-1, 1]) K.roundLamp(bars, sx * 0.2, -0.12, -0.18, 0.055, chrome);
  return { bars, dash: { parent: bars, pos: [0, 0.135, -0.04], rot: -0.5 }, seat: [0.42, 0.84], feet: [0.24, 0.38, -0.34] };
}

const BUILD = { sport: buildSport, naked: buildNaked, classic: buildClassic, cruiser: buildCruiser };

export function buildBikeModel(livery = 'rot', { ghost = false, type = 'sport', lite = false } = {}) {
  const simpleModel = (simple = lite);
  const L = typeof livery === 'number' ? { main: livery, second: 0xf2f2f4, rim: 0x1a1a1e } : LIVERIES[livery] || LIVERIES.rot;
  if (!BUILD[type]) type = 'sport';
  const g = new THREE.Group();
  const K = makeKit(g, L);
  const { bars, dash, seat = [0.32, 1.0], feet = [0.21, 0.45, 0.26] } = BUILD[type](K);

  // Schatten (Blob)
  if (!ghost) {
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 2.6).rotateX(-Math.PI / 2), contactMaterial());
    sh.position.y = 0.03;
    sh.renderOrder = 1;
    g.add(sh);
  }

  // Fahrer (nur in Verfolgerkamera sichtbar) - Gliedmassen zwischen Gelenkpunkten
  const rider = new THREE.Group();
  const suit = std(0x1e2026, 0.1, 0.65), leather2 = std(L.main, 0.2, 0.5), helm = lacquer(L.main), visor = std(0x0c0c12, 0.8, 0.08);
  const limb = (a, b, r, mat) => {
    const d = new THREE.Vector3().subVectors(b, a);
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.01, d.length() - r), 4, 10), mat);
    m.position.copy(a).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize());
    rider.add(m);
    return m;
  };
  const eye = SPECS[type].eye;
  const up = type === 'sport' ? 0 : type === 'cruiser' ? 1 : 0.55; // aufrechte Haltung
  const [hz, hy] = seat;
  const hip = V(0, hy, hz), chest = V(0, lerpN(1.36, hy + 0.48, up), lerpN(-0.02, hz - 0.02, up));
  limb(hip, chest, 0.16, suit).scale.set(1.15, 1, 0.85);
  limb(V(0, hy + 0.12, hz + 0.06), V(0, chest.y + 0.02, chest.z + 0.12), 0.06, leather2);
  const hd = V(0, chest.y + lerpN(0.14, 0.24, up), chest.z - lerpN(0.12, 0.04, up));
  K.add(new THREE.SphereGeometry(0.15, 20, 14), helm, hd.x, hd.y, hd.z, 0, 0, 0, rider).scale.set(1, 0.95, 1.12);
  K.add(new THREE.SphereGeometry(0.153, 20, 10, Math.PI - 0.9, 1.8, 1.2, 0.55), visor, hd.x, hd.y, hd.z, 0, 0, 0, rider);
  const gp = SPECS[type].grip;
  for (const sx of [-1, 1]) {
    const sh = V(sx * 0.19, chest.y - 0.02, chest.z), grip = V(sx * gp[0], gp[1], gp[2]);
    const elb = sh.clone().lerp(grip, 0.5).add(V(sx * 0.05, -0.05, 0));
    limb(sh, elb, 0.055, suit); limb(elb, grip, 0.048, suit);
    K.add(new THREE.SphereGeometry(0.045, 10, 8), K.M.black, grip.x, grip.y + 0.01, grip.z, 0, 0, 0, rider);
    const foot = V(sx * feet[0], feet[1], feet[2]), hp = V(sx * 0.14, hy, hz - 0.02);
    const knee = V(sx * 0.24, lerpN(hp.y, foot.y, 0.35) + (type === 'cruiser' ? 0.12 : 0), Math.min(hz - 0.38, 0));
    limb(hp, knee, 0.075, suit); limb(knee, foot, 0.06, leather2);
    K.add(new THREE.BoxGeometry(0.08, 0.07, 0.2), K.M.black, foot.x, foot.y, foot.z - 0.02, 0, 0, 0, rider);
  }
  g.add(rider);

  for (const m of rider.children) m.material = m.material === K.M.black ? suit : m.material;
  mergeStatic(g, [bars, rider, ...K.wheels.map((w) => w.w)]);

  const dashAnchor = new THREE.Group();
  dashAnchor.position.set(...dash.pos);
  dashAnchor.rotation.x = dash.rot;
  dash.parent.add(dashAnchor);

  g.traverse((m) => { if (m.isMesh) m.castShadow = !m.material.transparent; });
  // In der Cockpitsicht ist der Fahrer unsichtbar, wirft aber weiter Schatten
  const showRider = (on) => { rider.visible = on || !simpleModel; for (const m of rider.children) { m.material.colorWrite = on; m.material.depthWrite = on; } };
  g.userData = { bars, rider, showRider, dashAnchor, wheels: K.wheels, type, materials: K.M };
  return g;
}
