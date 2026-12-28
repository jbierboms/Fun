// Gradiente: berechnet Fahrbahnhoehen fuer das ganze Netz auf einmal.
//
// Minimiert   Summe ds * [ w (y - Gelaende)^2 + l^4 (y'')^2 ]   (Glaettungs-Spline)
// ueber Way-Grenzen hinweg, d.h. ohne Knicke an den Stellen, an denen OSM die
// Strasse zerteilt. Bruecken/Tunnel folgen nicht dem Gelaende, sondern spannen
// sich zwischen ihren Enden. Ueberlappende Fahrbahnen (Auf-/Abfahrten) werden auf
// gleiche Hoehe gekoppelt, Kreuzungen bekommen lichte Hoehe.
// Geloest per CG, vorkonditioniert mit einer Band-Cholesky entlang der Strassenketten.
import { lerp } from './util.js';

const SMOOTH = { motorway: 95, trunk: 75, link: 45, raceway: 55, street: 55 }; // Glaettungslaenge l (m)
const TENSION = 150; // Bruecken/Tunnel: Abklinglaenge zur Geraden (m)
const W_COUPLE = 12;
const CLEARANCE = 6.5;
const PLATEAU = 3000, NEIGHBOUR = 5000; // Stadt: Kreuzungen eben, dicht benachbarte Strassen gleich hoch

const levelOf = (r) => (r.bridge ? Math.max(1, r.layer) : r.tunnel ? Math.min(-1, r.layer) : 0);
const isStruct = (r) => r.bridge || r.tunnel;

// Mittlere Richtung am Wayende, vom Knoten weg zeigend
function endDir(r, atEnd) {
  return atEnd ? [-r.tx[r.n - 1], -r.tz[r.n - 1]] : [r.tx[0], r.tz[0]];
}

export function * solveHeights(net, fresh) {
  const raw = net.world.rawHeight;
  const isFresh = new Set(fresh);

  // --- Enden je Knoten ---
  const ends = new Map(); // nodeId -> [{road, atEnd}]
  const addEnd = (id, road, atEnd) => {
    let l = ends.get(id);
    if (!l) ends.set(id, (l = []));
    if (!l.some((e) => e.road === road && e.atEnd === atEnd)) l.push({ road, atEnd });
  };
  for (const r of fresh) for (const id of [r.nodes[0], r.nodes[r.nodes.length - 1]]) {
    if (ends.has(id)) continue;
    for (const { road } of net.nodeOcc.get(id) || []) {
      if (!isFresh.has(road) && !road.y) continue;
      if (road.nodes[0] === id) addEnd(id, road, false);
      if (road.nodes[road.nodes.length - 1] === id) addEnd(id, road, true);
    }
  }

  // --- Ketten bilden: Folge-Ways hintereinander nummerieren (haelt die Bandbreite klein) ---
  const order = [], seen = new Set();
  const cont = (r, forward) => {
    const id = forward ? r.nodes[r.nodes.length - 1] : r.nodes[0];
    const d = endDir(r, forward);
    let best = null, bs = -0.7;
    for (const e of ends.get(id)) {
      if (e.road === r || !isFresh.has(e.road) || seen.has(e.road) || e.atEnd === forward) continue;
      const q = endDir(e.road, e.atEnd);
      const s = d[0] * q[0] + d[1] * q[1] + (e.road.kind === r.kind ? 0 : 0.2);
      if (s < bs) { bs = s; best = e.road; }
    }
    return best;
  };
  for (const r0 of fresh) {
    if (seen.has(r0)) continue;
    const chain = [r0]; seen.add(r0);
    for (let p; (p = cont(chain[0], false));) { chain.unshift(p); seen.add(p); }
    for (let p; (p = cont(chain[chain.length - 1], true));) { chain.push(p); seen.add(p); }
    order.push(...chain);
  }

  // --- Variablen; Knoten an Wayenden teilen sich eine. Index < 0 = fester Wert ---
  let nv = 0;
  const fixed = []; // Werte
  const fix = (v) => { fixed.push(v); return -fixed.length; };
  const endVar = new Map();
  for (const [id, l] of ends) {
    const old = l.find((e) => !isFresh.has(e.road));
    if (old) endVar.set(id, fix(old.road.y[old.atEnd ? old.road.n - 1 : 0]));
  }
  const vars = new Map(); // road -> Int32Array
  for (const r of order) {
    const v = new Int32Array(r.n);
    for (let i = 0; i < r.n; i++) {
      const id = i === 0 ? r.nodes[0] : i === r.n - 1 ? r.nodes[r.nodes.length - 1] : null;
      if (id != null && endVar.has(id)) v[i] = endVar.get(id);
      else { v[i] = nv++; if (id != null) endVar.set(id, v[i]); }
    }
    vars.set(r, v);
  }
  // Stadt: Kreuzungen im Verlauf teilen sich ebenfalls eine Variable = exakt gleiche Hoehe
  const loose = [];
  const nodeVar = (id) => {
    if (endVar.has(id)) return endVar.get(id);
    const old = (net.nodeOcc.get(id) || []).find((o) => !isFresh.has(o.road) && o.road.y);
    const v = old ? fix(old.road.y[old.road.origDense[old.k]]) : null;
    if (v != null) endVar.set(id, v);
    return v;
  };
  for (const r of fresh) if (r.kind === 'street') r.nodes.forEach((id, k) => {
    if ((net.nodeOcc.get(id) || []).length < 2 || k === 0 || k === r.nodes.length - 1) return;
    if (!r.snap?.has(k)) { loose.push([r, k, id]); return; }
    const v = vars.get(r), i = r.origDense[k], w = nodeVar(id);
    if (w == null) endVar.set(id, v[i]); else v[i] = w;
  });
  yield;
  const varOf = (r, i) => (vars.has(r) ? vars.get(r)[i] : fix(r.y[i]));

  let tick = 0;
  // --- Startwerte: Gelaende, bei Bruecken/Tunneln gerade zwischen den Enden ---
  const x = new Float64Array(nv);
  const val = (v) => (v < 0 ? fixed[-v - 1] : x[v]);
  for (const r of fresh) {
    if (++tick % 12 === 0) yield;
    if (isStruct(r)) continue;
    const v = vars.get(r);
    for (let i = 0; i < r.n; i++) if (v[i] >= 0) x[v[i]] = raw(r.x[i], r.z[i]);
  }
  // Knoten, an denen nur Bruecken/Tunnel haengen (Hoehe dort: nicht das Tal darunter!)
  const free = new Map(); // nodeId -> [[otherId, 1/L]]
  const structs = fresh.filter(isStruct);
  for (const r of structs) {
    if (++tick % 12 === 0) yield;
    const a = r.nodes[0], b = r.nodes[r.nodes.length - 1];
    for (const [p, q] of [[a, b], [b, a]]) {
      if (endVar.get(p) < 0 || ends.get(p).some((e) => !isStruct(e.road))) continue;
      let l = free.get(p);
      if (!l) free.set(p, (l = []));
      l.push([q, 1 / Math.max(1, r.length)]);
    }
  }
  for (const id of free.keys()) { const p = net.nodePos.get(id); x[endVar.get(id)] = raw(p.x, p.z); }
  if (free.size) {
    for (let it = 0; it < 400; it++) {
      let ch = 0;
      for (const [id, l] of free) {
        let s = 0, w = 0;
        for (const [q, c] of l) { s += val(endVar.get(q)) * c; w += c; }
        const k = endVar.get(id), h = s / w;
        ch = Math.max(ch, Math.abs(h - x[k])); x[k] = h;
      }
      if (ch < 0.01) break;
    }
  }
  for (const r of structs) {
    if (++tick % 12 === 0) yield;
    const v = vars.get(r), a = val(v[0]), b = val(v[r.n - 1]);
    for (let i = 1; i < r.n - 1; i++) x[v[i]] = lerp(a, b, r.s[i] / r.length);
  }

  // --- Terme  w * (c0*y0 + c1*y1 + c2*y2 - b)^2 ---
  const I = [], C = [], W = [], B = [];
  const term = (w, b, i0, c0, i1 = 0, c1 = 0, i2 = 0, c2 = 0) => {
    const ii = [i0, i1, i2], cc = [c0, c1, c2];
    let any = false;
    for (let k = 0; k < 3; k++) {
      if (cc[k] && ii[k] < 0) { b -= cc[k] * fixed[-ii[k] - 1]; cc[k] = 0; }
      if (!cc[k]) ii[k] = 0; else any = true;
    }
    if (!any) return;
    I.push(ii[0], ii[1], ii[2]); C.push(cc[0], cc[1], cc[2]); W.push(w); B.push(b);
  };
  const bend = (l, ha, hb, a, m, b) => {
    const ds = (ha + hb) / 2;
    term(ds * l ** 4, 0, a, 1 / (ha * ds), m, -(1 / ha + 1 / hb) / ds, b, 1 / (hb * ds));
  };
  for (const r of fresh) {
    if (++tick % 12 === 0) yield;
    const v = vars.get(r), l = SMOOTH[r.kind], st = isStruct(r), gap = (i) => Math.max(1.5, r.s[i + 1] - r.s[i]);
    const slope = st ? (val(v[r.n - 1]) - val(v[0])) / r.length : 0;
    for (let i = 0; i < r.n; i++) {
      const h = gap(Math.max(0, i - 1));
      if (!st) term(h, raw(r.x[i], r.z[i]), v[i], 1);
      else {
        term(h * 1e-4, val(v[i]), v[i], 1);
        if (i) term((h * l ** 4) / TENSION ** 2, slope, v[i], 1 / h, v[i - 1], -1 / h);
      }
      if (i && i < r.n - 1) bend(l, h, gap(i), v[i - 1], v[i], v[i + 1]);
    }
  }
  // Kruemmung ueber Way-Grenzen
  for (const [id, l] of ends) {
    for (let a = 0; a < l.length; a++) for (let b = a + 1; b < l.length; b++) {
      const p = l[a], q = l[b];
      if (!isFresh.has(p.road) && !isFresh.has(q.road)) continue;
      const dp = endDir(p.road, p.atEnd), dq = endDir(q.road, q.atEnd);
      if (dp[0] * dq[0] + dp[1] * dq[1] > -0.8) continue;
      bend(Math.min(SMOOTH[p.road.kind], SMOOTH[q.road.kind]),
        Math.max(1.5, p.road.length / (p.road.n - 1)), Math.max(1.5, q.road.length / (q.road.n - 1)),
        varOf(p.road, p.atEnd ? p.road.n - 2 : 1), endVar.get(id), varOf(q.road, q.atEnd ? q.road.n - 2 : 1));
    }
  }
  // Knoten, die keinen eigenen Stuetzpunkt bekommen haben: weich koppeln
  for (const [r, k, id] of loose) for (const o of net.nodeOcc.get(id) || []) {
    if (o.road === r || (!vars.has(o.road) && !o.road.y)) continue;
    const a = varOf(r, r.origDense[k]), b = varOf(o.road, o.road.origDense[o.k]);
    if (a !== b) term(W_COUPLE * 12, 0, a, 1, b, -1);
  }
  // Kreuzungen sind in echt weitgehend eben: Stuetzpunkte rund um den Knoten an dessen Hoehe ziehen
  for (const r of fresh) if (r.kind === 'street' && !isStruct(r)) {
    if (++tick % 12 === 0) yield;
    const v = vars.get(r);
    r.nodes.forEach((id, k) => {
      const occ = net.nodeOcc.get(id) || [];
      if (occ.length < 2 || (k > 0 && k < r.nodes.length - 1 && !r.snap?.has(k))) return;
      let w = 0, arms = 0;
      for (const o of occ) { w = Math.max(w, o.road === r ? 0 : o.road.hw); arms += o.k === 0 || o.k === o.road.nodes.length - 1 ? 1 : 2; }
      if (arms < 3) return;
      const c = r.origDense[k], R = w + 5;
      for (const d of [-1, 1]) for (let i = c + d; i >= 0 && i < r.n && Math.abs(r.s[i] - r.s[c]) < R; i += d) term(PLATEAU * (1 - Math.abs(r.s[i] - r.s[c]) / R), 0, v[i], 1, v[c], -1);
    });
  }
  // Kopplung ueberlappender Fahrbahnen, Kandidaten fuer lichte Hoehe
  const cross = [];
  for (const r of fresh) {
    if (++tick % 12 === 0) yield;
    const v = vars.get(r), lr = levelOf(r), h = r.length / (r.n - 1);
    const e0 = r.nodes[0], e1 = r.nodes[r.nodes.length - 1];
    for (let i = 0; i < r.n; i++) {
      net.forEachSeg(r.x[i], r.z[i], 18, (o, j) => {
        if (o === r || (!vars.has(o) && !o.y)) return;
        const p = net._proj(o, j, r.x[i], r.z[i]);
        if (p.d2 - p.lat * p.lat > 0.01) return; // nur echte Lotfusspunkte
        const dot = Math.abs(r.tx[i] * o.tx[j] + r.tz[i] * o.tz[j]);
        const lo = levelOf(o);
        if (lo === lr) {
          const D = r.hw + o.hw + 4, d = Math.abs(p.lat);
          if (r.kind === 'street' && o.kind === 'street') { // dicht beieinander: keine Hoehenstufe
            if (d < D && !isStruct(r) && !isStruct(o)) term(NEIGHBOUR * h * (1 - d / D), 0, v[i], 1, varOf(o, j), p.t - 1, varOf(o, j + 1), -p.t);
          } else if (dot > 0.8 && Math.abs(p.lat) < r.hw + o.hw) {
            term(W_COUPLE * h, 0, v[i], 1, varOf(o, j), p.t - 1, varOf(o, j + 1), -p.t);
          }
        } else if (dot < 0.95 && Math.abs(p.lat) < o.hw + 1) {
          const f0 = o.nodes[0], f1 = o.nodes[o.nodes.length - 1];
          if (f0 === e0 || f0 === e1 || f1 === e0 || f1 === e1) return;
          const sg = Math.sign(lr - lo);
          cross.push({ on: false, sg, gap: CLEARANCE * Math.min(3, Math.abs(lr - lo)), a: v[i], b: varOf(o, j), c: varOf(o, j + 1), t: p.t, w: W_COUPLE * h });
        }
      });
    }
  }

  // --- Loesen; verletzte lichte Hoehen als Bedingung zuschalten ---
  for (let round = 0; round < 4; round++) {
    yield;
    yield * pcg(nv, I, C, W, B, x);
    let added = false;
    for (const c of cross) {
      if (c.on) continue;
      const d = c.sg * (val(c.a) - lerp(val(c.b), val(c.c), c.t));
      if (d > c.gap - 0.3) continue;
      c.on = added = true;
      term(c.w, c.sg * c.gap, c.a, 1, c.b, c.t - 1, c.c, -c.t);
    }
    if (!added) break;
  }

  for (const r of fresh) {
    const v = vars.get(r);
    r.y = new Float32Array(r.n);
    for (let i = 0; i < r.n; i++) r.y[i] = val(v[i]);
  }
}

function * pcg(n, I, C, W, B, x) {
  const m = W.length;
  if (!n) return;
  // Band (Breite 2) der Normalgleichungen
  const d0 = new Float64Array(n), d1 = new Float64Array(n), d2 = new Float64Array(n);
  for (let k = 0; k < m; k++) for (let a = 0; a < 3; a++) {
    const ca = C[3 * k + a]; if (!ca) continue;
    const ia = I[3 * k + a];
    for (let b = 0; b < 3; b++) {
      const cb = C[3 * k + b]; if (!cb) continue;
      const e = ia - I[3 * k + b], w = W[k] * ca * cb;
      if (e === 0) d0[ia] += w; else if (e === 1) d1[ia] += w; else if (e === 2) d2[ia] += w;
    }
  }
  // LDL^T
  const D = new Float64Array(n), L1 = new Float64Array(n), L2 = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    if (i > 1) L2[i] = d2[i] / D[i - 2];
    if (i > 0) L1[i] = (d1[i] - (i > 1 ? L2[i] * D[i - 2] * L1[i - 1] : 0)) / D[i - 1];
    D[i] = d0[i] - (i > 0 ? L1[i] ** 2 * D[i - 1] : 0) - (i > 1 ? L2[i] ** 2 * D[i - 2] : 0);
    D[i] = Math.max(D[i], d0[i] * 1e-9, 1e-9);
  }
  const r = new Float64Array(n), z = new Float64Array(n), p = new Float64Array(n), q = new Float64Array(n);
  const mul = (u, out, sub) => { // out = A u  bzw. out = A^T W (b - C u)
    out.fill(0);
    for (let k = 0, j = 0; k < m; k++, j += 3) {
      const s = C[j] * u[I[j]] + C[j + 1] * u[I[j + 1]] + C[j + 2] * u[I[j + 2]];
      const g = W[k] * (sub ? B[k] - s : s);
      out[I[j]] += C[j] * g; out[I[j + 1]] += C[j + 1] * g; out[I[j + 2]] += C[j + 2] * g;
    }
  };
  const pre = () => {
    for (let i = 0; i < n; i++) z[i] = r[i] - (i > 0 ? L1[i] * z[i - 1] : 0) - (i > 1 ? L2[i] * z[i - 2] : 0);
    for (let i = 0; i < n; i++) z[i] /= D[i];
    for (let i = n - 1; i >= 0; i--) z[i] -= (i < n - 1 ? L1[i + 1] * z[i + 1] : 0) + (i < n - 2 ? L2[i + 2] * z[i + 2] : 0);
  };
  mul(x, r, true); pre(); p.set(z);
  let rz = 0; for (let i = 0; i < n; i++) rz += r[i] * z[i];
  let it = 0;
  for (; it < 300 && rz > 0; it++) {
    if (it % 4 === 3) yield;
    mul(p, q, false);
    let pq = 0; for (let i = 0; i < n; i++) pq += p[i] * q[i];
    if (!(pq > 0)) break;
    const al = rz / pq;
    let mx = 0;
    for (let i = 0; i < n; i++) { const dx = al * p[i]; x[i] += dx; r[i] -= al * q[i]; mx = Math.max(mx, Math.abs(dx)); }
    if (mx < 2e-4) break;
    pre();
    let rn = 0; for (let i = 0; i < n; i++) rn += r[i] * z[i];
    const be = rn / rz; rz = rn;
    for (let i = 0; i < n; i++) p[i] = z[i] + be * p[i];
  }
  solveHeights.iterations = it;
}
