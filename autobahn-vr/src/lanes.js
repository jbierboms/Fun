// Spurzahlwechsel und Anschluesse: Fahrbahnen bekommen eine veraenderliche Breite, Rampen loesen sich vom rechten
// Fahrstreifen (in OSM beginnen sie auf der Mittellinie), ueberlappende Flaechen werden zugeschnitten.
//
// Profil an einer Stelle: l, r = linker/rechter Fahrbahnrand als Versatz zur OSM-Linie, L = Spuren (auch gebrochen).
import { clamp, lerp } from './util.js';

const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const isMain = (r) => r.kind === 'motorway' || r.kind === 'trunk';
const isFast = (r) => isMain(r) || r.kind === 'link';
const TAPER = 90, PEEL = 140, AUX_MAX = 1200;

export const hwAt = (r, i, t = 0) => (r.hwA ? lerp(r.hwA[i], r.hwA[Math.min(i + 1, r.n - 1)], t) : r.hw);
// Querlage der Spurmitte; lane 0 = ganz rechts. Links angeschlagen, damit eine auslaufende rechte Spur niemanden verschiebt
export const laneLat = (r, i, t, lane) => r.lm + (r.lanes - 1 - lane + 0.5) * r.laneW - hwAt(r, i, t);

// Fortsetzung derselben Fahrbahn am Ende (fwd) bzw. Anfang. Rampen nur, wenn sich dort nichts verzweigt.
function follow(net, r, fwd) {
  const id = fwd ? r.nodes[r.nodes.length - 1] : r.nodes[0], a = fwd ? r.n - 1 : 0;
  let best = null, bd = 0.8, links = 0;
  for (const { road: o, k } of net.nodeOcc.get(id) || []) {
    if (o === r || !o.oneway || !isFast(o)) continue;
    if (o.kind === 'link') links++;
    if (isMain(o) !== isMain(r) || k !== (fwd ? 0 : o.nodes.length - 1)) continue;
    const b = fwd ? 0 : o.n - 1, d = r.tx[a] * o.tx[b] + r.tz[a] * o.tz[b];
    if (d > bd) { bd = d; best = o; }
  }
  return r.kind === 'link' && links > 1 ? null : best;
}
const next = (net, r) => { const o = follow(net, r, true); return o && follow(net, o, false) === r ? o : null; };
const prev = (net, r) => { const o = follow(net, r, false); return o && follow(net, o, true) === r ? o : null; };
const ramps = (net, id, exit) => (net.nodeOcc.get(id) || []).filter((o) => o.road.kind === 'link' && o.road.oneway && o.k === (exit ? 0 : o.road.nodes.length - 1));

export function alignRoads(net, fresh) {
  const isNew = new Set(fresh), list = fresh.filter((r) => isFast(r) && r.oneway);
  // --- Ausgangsprofil; kurze Zusatzspuren (Ein-/Ausfaedelstreifen) liegen rechts neben den durchgehenden ---
  for (const r of list) r.nom = { l: -r.hw, r: r.hw, L: r.lanes };
  const seen = new Set();
  for (const r0 of list) {
    if (seen.has(r0)) continue;
    const run = [r0]; let len = r0.length, p, q;
    while ((p = prev(net, run[0])) && isNew.has(p) && p.lanes === r0.lanes && !run.includes(p) && len < 5000) { run.unshift(p); len += p.length; }
    while ((q = next(net, run[run.length - 1])) && isNew.has(q) && q.lanes === r0.lanes && !run.includes(q) && len < 5000) { run.push(q); len += q.length; }
    const base = p && q ? Math.max(p.lanes, q.lanes) : r0.lanes;
    const c = base < r0.lanes && len < AUX_MAX ? ((r0.lanes - base) * r0.laneW) / 2 : 0;
    for (const r of run) { seen.add(r); r.nom.l += c; r.nom.r += c; }
  }
  for (const r of list) { r.ps = { ...r.nom }; r.pe = { ...r.nom }; }

  // --- Uebergaenge an den Nahtstellen ---
  const join = (A, B) => {
    const na = isNew.has(A), nb = isNew.has(B);
    if (!A.pe || !B.ps) return;
    if (A.lanes === B.lanes) { if (!na) B.ps = { ...A.pe }; else if (!nb) A.pe = { ...B.ps }; else { const m = { l: (A.nom.l + B.nom.l) / 2, r: (A.nom.r + B.nom.r) / 2, L: A.lanes }; A.pe = m; B.ps = { ...m }; } return; }
    const id = B.nodes[0], less = B.lanes < A.lanes, M = less ? A : B, F = less ? B : A, l = isMain(A) && ramps(net, id, less)[0];
    const pM = less ? 'pe' : 'ps', pF = less ? 'ps' : 'pe';
    if (l) { // die Spur geht in die Rampe ueber bzw. kommt aus ihr: keine Verjuengung, nur der Standstreifen laeuft an
      const left = isNew.has(M) ? (isNew.has(F) ? M.nom.l : F[pF].l) : M[pM].l;
      if (isNew.has(M)) M[pM] = { l: left, r: left + M.lm + (M.lanes - 0.5) * M.laneW + l.road.hw, L: M.lanes };
      if (isNew.has(F)) F[pF] = { l: left, r: left + F.hw * 2, L: F.lanes };
    } else if (isNew.has(M)) M[pM] = { ...F[pF], r: F[pF].r + (M.lm - F.lm), L: F.lanes };
    else F[pF] = { ...M[pM], L: M.lanes };
  };
  const done = new Set(), pairs = [];
  for (const r of list) for (const [A, B] of [[prev(net, r), r], [r, next(net, r)]]) {
    if (!A || !B || done.has(A.id + '>' + B.id)) continue;
    done.add(A.id + '>' + B.id); join(A, B); pairs.push([A, B]);
  }

  // an der Naht dieselbe Querrichtung, sonst klaffen die Raender (kurze Bruecken, Knicke in OSM)
  const weld = () => {
    for (const [A, B] of pairs) {
      const e = A.n - 1, nb = isNew.has(B), na = isNew.has(A), x = (na && nb) || !na ? A.tx[e] + (nb && na ? B.tx[0] : 0) : B.tx[0], z = (na && nb) || !na ? A.tz[e] + (nb && na ? B.tz[0] : 0) : B.tz[0], l = Math.hypot(x, z) || 1;
      if (na) { A.tx[e] = x / l; A.tz[e] = z / l; }
      if (nb) { B.tx[0] = x / l; B.tz[0] = z / l; }
    }
  };
  weld();

  // --- Rampen vom rechten (selten linken) Fahrstreifen abloesen ---
  for (const r of list) r.shift = new Float32Array(r.n);
  const ways = (r, fwd) => (net.nodeOcc.get(fwd ? r.nodes[r.nodes.length - 1] : r.nodes[0]) || []).filter((o) => o.road !== r && o.road.kind === 'link' && o.road.oneway && o.k === (fwd ? 0 : o.road.nodes.length - 1)).map((o) => o.road);
  // Laenge bis zum Ende der Rampe, hoechstens bis dorthin, wo eine zweite einmuendet (die bliebe sonst stehen)
  const total = (r, fwd, depth = 0) => {
    const w = ways(r, fwd), id = fwd ? r.nodes[r.nodes.length - 1] : r.nodes[0];
    const side = (net.nodeOcc.get(id) || []).some((o) => o.road !== r && o.road.kind === 'link' && o.k === (fwd ? o.road.nodes.length - 1 : 0));
    return r.length + (!w.length || side || depth > 8 || r.length > 1000 ? 0 : Math.min(...w.map((o) => total(o, fwd, depth + 1))));
  };
  const peel = (r, fwd, s0, off, Lb, visited) => {
    if (visited.has(r)) return; visited.add(r);
    if (r.shift && isNew.has(r)) for (let i = 0; i < r.n; i++) r.shift[i] += off * (1 - smooth(0, Lb, s0 + (fwd ? r.s[i] : r.length - r.s[i])));
    if (s0 + r.length < Lb) for (const o of ways(r, fwd)) peel(o, fwd, s0 + r.length, off, Lb, visited);
  };
  for (const r of list) if (r.kind === 'link') for (const fwd of [true, false]) {
    const id = fwd ? r.nodes[0] : r.nodes[r.nodes.length - 1], e = fwd ? 0 : r.n - 1;
    let m = null, P = null, best = -1;
    for (const { road: o, k } of net.nodeOcc.get(id) || []) {
      if (!isMain(o) || !o.oneway || !o.pe) continue;
      const p = k === 0 ? o.ps : k === o.nodes.length - 1 ? o.pe : o.nom, i = o.origDense[k];
      if (o.tx[i] * r.tx[e] + o.tz[i] * r.tz[e] < 0.7) continue;
      if (p.L > best) { best = p.L; m = o; P = { p, i }; }
    }
    if (!m) continue;
    let far = r, d = 0, i = e; // Seite: wo liegt die Rampe nach etwa 60 m?
    for (let n = 0; n < 6; n++) { i = fwd ? 0 : far.n - 1; while ((fwd ? i < far.n - 1 : i > 0) && d + (fwd ? far.s[i] : far.length - far.s[i]) < 60) i += fwd ? 1 : -1; d += far.length; const w = ways(far, fwd)[0]; if (d >= 60 || !w) break; far = w; }
    const dx = far.x[i] - r.x[e], dz = far.z[i] - r.z[e], right = -dx * m.tz[P.i] + dz * m.tx[P.i] >= 0, { l, L } = P.p;
    const off = right ? l + m.lm + (Math.round(L) - r.lanes / 2) * m.laneW : l + m.lm + (r.lanes / 2) * m.laneW;
    r.tx[e] = m.tx[P.i]; r.tz[e] = m.tz[P.i];
    peel(r, fwd, 0, off, Math.min(PEEL, 0.45 * total(r, fwd)), new Set());
  }

  // --- in die Geometrie uebernehmen ---
  for (const r of list) {
    const n = r.n, T = Math.min(TAPER, r.length * 0.45), N = r.nom, hw = new Float32Array(n), ln = new Float32Array(n), nx = new Float32Array(n), nz = new Float32Array(n);
    let moved = false;
    for (let i = 0; i < n; i++) {
      const a = r.length > 1 ? 1 - smooth(0, T, r.s[i]) : 0, b = r.length > 1 ? 1 - smooth(0, T, r.length - r.s[i]) : 0;
      const at = (k) => N[k] + (r.ps[k] - N[k]) * a + (r.pe[k] - N[k]) * b, l = at('l'), R = at('r');
      const c = (l + R) / 2 + r.shift[i];
      hw[i] = (R - l) / 2; ln[i] = at('L');
      if (Math.abs(c) > 0.01) moved = true;
      nx[i] = r.x[i] - r.tz[i] * c; nz[i] = r.z[i] + r.tx[i] * c;
    }
    r.shift = null;
    r.hwA = hw; r.laneA = ln; r.hw = Math.max(...hw); r.ew = r.hw + r.walk; r.width = 2 * r.hw;
    if (!moved) continue;
    r.x = nx; r.z = nz;
    measure(r);
    const B = r.bbox; for (let i = 0; i < n; i++) { B.minX = Math.min(B.minX, nx[i]); B.maxX = Math.max(B.maxX, nx[i]); B.minZ = Math.min(B.minZ, nz[i]); B.maxZ = Math.max(B.maxZ, nz[i]); }
  }
  // --- Knicke an Way-Grenzen von Rampen ausrunden (jeder Way wird fuer sich geglaettet, die Naht bisher nicht) ---
  const soft = pairs.filter(([A, B]) => A.kind === 'link' && isNew.has(A) && isNew.has(B) && (net.nodeOcc.get(B.nodes[0]) || []).length === 2), dirty = new Set();
  for (let it = 0; it < 24; it++) for (const [A, B] of soft) {
    const P = [], R = 32;
    for (let i = Math.max(1, A.n - 8); i < A.n; i++) if (A.length - A.s[i] < R) P.push([A, i]);
    for (let i = 1; i < Math.min(8, B.n - 1); i++) if (B.s[i] < R) P.push([B, i]);
    const at = (q) => { const k = q[1]; return [q[0].x[k], q[0].z[k]]; }, C = P.map(at);
    const first = P.length && at([P[0][0], P[0][1] - (P[0][0] === A ? 1 : 0)]), l = P[P.length - 1], last = l && (l[0] === B ? at([B, l[1] + 1]) : at([B, Math.min(1, B.n - 1)]));
    P.forEach(([o, i], k) => {
      const a = C[k - 1] || first, b = C[k + 1] || last;
      o.x[i] += (a[0] + b[0] - 2 * C[k][0]) * 0.25; o.z[i] += (a[1] + b[1] - 2 * C[k][1]) * 0.25;
    });
    const e = A.n - 1; B.x[0] = A.x[e]; B.z[0] = A.z[e]; dirty.add(A).add(B);
  }
  for (const r of dirty) measure(r);
  weld();
}

// Bogenlaenge und Richtung nach dem Verschieben neu bestimmen
function measure(r) {
  const { x, z, s, n } = r;
  for (let i = 1; i < n; i++) s[i] = s[i - 1] + Math.max(0.05, Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]));
  r.length = s[n - 1];
  for (let i = 0; i < n; i++) { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), dx = x[b] - x[a], dz = z[b] - z[a], l = Math.hypot(dx, dz) || 1; r.tx[i] = dx / l; r.tz[i] = dz / l; }
}

// Nachbarn, die an Stuetzpunkt i neben oder unter r liegen und in dieselbe Richtung laufen: fn(o, d, y, dot), d = Lage von r rechts von o
function beside(net, r, i, fn) {
  const m = new Map(), x = r.x[i], z = r.z[i], first = r.nodes[0], last = r.nodes[r.nodes.length - 1];
  net.forEachSeg(x, z, 24, (o, j) => {
    if (o === r || !o.y || !isFast(o) || !o.oneway || o.nodes[0] === last || o.nodes[o.nodes.length - 1] === first) return;
    const p = net._proj(o, j, x, z), over = p.d2 - p.lat * p.lat;
    if (over > 0.05) return;
    const dot = r.tx[i] * o.tx[j] + r.tz[i] * o.tz[j];
    if (Math.abs(dot) < 0.85) return;
    const c = m.get(o); if (!c || Math.abs(p.lat) < Math.abs(c.lat)) m.set(o, { lat: p.lat, j, t: p.t, dot });
  });
  for (const [o, c] of m) fn(o, c.lat, lerp(o.y[c.j], o.y[c.j + 1], c.t), c.dot, hwAt(o, c.j, c.t));
}
const above = (o, r) => (isMain(o) !== isMain(r) ? isMain(o) : o.batch !== r.batch ? o.batch < r.batch : o.id < r.id);

// Nach der Hoehenberechnung: Rampen liegen neben der Autobahn auf deren Hoehe, ihre Flaeche beginnt an deren Rand.
// r.cut = [links, rechts] sichtbarer Rand je Stuetzpunkt (Versatz zur Mitte), r.line = [links, rechts] 1 Randlinie, 0 Leitlinie
export function * trimRoads(net, fresh) {
  const list = fresh.filter((r) => r.hwA);
  let k = 0;
  for (const pass of [0, 1]) { if (pass) for (const r of list) { r.y = r.yNew; r.yNew = null; } for (const r of list) {
    if (++k % 10 === 0) yield;
    if (!pass) { // Hoehe angleichen
      const y = r.y.slice();
      for (let i = 0; i < r.n; i++) beside(net, r, i, (o, d, yo, dot, ho) => {
        if (dot < 0 || !above(o, r) || Math.abs(yo - r.y[i]) > 1.5) return;
        y[i] = lerp(y[i], yo, 1 - smooth(0, 5, Math.abs(d) - ho - r.hwA[i]));
      });
      r.yNew = y; continue;
    }
    const cl = new Float32Array(r.n), cr = new Float32Array(r.n), ll = new Float32Array(r.n).fill(1), lr = new Float32Array(r.n).fill(1);
    for (let i = 0; i < r.n; i++) {
      const h = r.hwA[i]; cl[i] = -h; cr[i] = h;
      const xl = r.lm - 0.15 - h, xr = r.lm + r.laneA[i] * r.laneW + 0.15 - h;
      beside(net, r, i, (o, d, yo, dot, ho) => {
        if (Math.abs(yo - r.y[i]) > 1.5) return;
        if (dot < 0) { // Gegenfahrbahn zu nah (breite Fahrbahn, schmaler Mittelstreifen): in der Mitte teilen
          const e = (h + ho - Math.abs(d)) / 2, right = -d < 0; // d zaehlt nach der Richtung von o
          if (e > 0 && Math.abs(d) > 2) { if (right) cr[i] = Math.min(cr[i], h - e); else cl[i] = Math.max(cl[i], e - h); }
          return;
        }
        if (Math.abs(d + xl) < ho - 0.3) ll[i] = 0;
        if (Math.abs(d + xr) < ho - 0.3) lr[i] = 0;
        if (!above(o, r) || Math.abs(d) > ho + h) return;
        if (d >= 0) cl[i] = Math.min(h, Math.max(cl[i], ho - d - 0.25)); else cr[i] = Math.max(-h, Math.min(cr[i], -ho - d + 0.25));
      });
      if (cl[i] > cr[i]) cl[i] = cr[i];
    }
    r.cut = [cl, cr]; r.line = [ll, lr];
  } }
}
