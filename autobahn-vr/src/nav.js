// Navi: Kompass, Karte in Fahrtrichtung und Zielfuehrung. Eine Zeichenflaeche fuer Geraet am Lenker und Bildschirm.
import * as THREE from 'three';
import { clamp, segProject } from './util.js';
import { roundRect } from './dash.js';
import { mergeStatic } from './merge.js';

const S = 512, MAP = 580, // MAP: halbe Kante des Kartenbilds in Punkten der Anzeige
   FONT = 'system-ui, "Segoe UI", sans-serif';
// OSRM-Server mit OSM-Daten; ohne Antwort rechnet das Spiel auf den schon geladenen Strassen selbst
const ROUTERS = ['https://routing.openstreetmap.de/routed-car', 'https://router.project-osrm.org'];
const TURN = { uturn: [180, 'Wenden'], 'sharp left': [-135, 'Scharf links'], left: [-90, 'Links abbiegen'], 'slight left': [-45, 'Halb links'], straight: [0, 'Geradeaus'], 'slight right': [45, 'Halb rechts'], right: [90, 'Rechts abbiegen'], 'sharp right': [135, 'Scharf rechts'] };
const nice = (m) => (m >= 1000 ? (m / 1000).toFixed(m < 9950 ? 1 : 0).replace('.', ',') + ' km' : (m > 95 ? Math.round(m / 50) * 50 : Math.round(m / 10) * 10) + ' m');

export class Navi {
  constructor(world, model, { night = false } = {}) {
    this.world = world;
    this.dest = null; this.route = null; this.t = 0; this.off = 0; this.last = 0; this.token = 0;
    this.c = document.createElement('canvas'); this.c.width = this.c.height = world.q.nav[0]; this.f = this.c.width / S;
    this.ctx = this.c.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.c); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = 4;
    // Kartenbild (Norden oben), wird nur gelegentlich und in kleinen Schritten neu gemalt
    const mk = () => { const c = document.createElement('canvas'); c.width = c.height = Math.round(2 * MAP * this.f); return { c, x: c.getContext('2d') }; };
    this.map = null; this.spare = [mk(), mk()];
    // Geraet links neben den Instrumenten
    const g = (this.device = new THREE.Group()), std = new THREE.MeshStandardMaterial({ color: 0x15161a, metalness: 0.4, roughness: 0.45 });
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.136, 0.136, 0.016), std); box.position.z = -0.0095;
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.09, 8), std); arm.position.set(0.03, -0.075, -0.03); arm.rotation.x = 0.6;
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.124, 0.124), new THREE.MeshBasicMaterial({ map: this.tex, fog: false, toneMapped: false }));
    scr.material.color.setScalar(night ? 0.65 : 1);
    g.add(box, arm, scr); mergeStatic(g, [], true);
    g.position.set(-0.205, 0.035, 0.012); g.rotation.y = 0.3;
    model.userData.dashAnchor.add(g);
    this.onMessage = () => {};
  }

  clear() { this.dest = this.route = null; this.token++; }

  // dest = {name, lat, lon}
  async setDest(dest, bike) {
    const p = this.world.proj.toLocal(dest.lat, dest.lon);
    this.dest = { ...dest, x: p.x, z: p.z }; this.route = null;
    return this._calc(bike);
  }

  async _calc(bike) {
    const token = ++this.token, { proj } = this.world, d = this.dest;
    this.last = performance.now(); this.off = 0; this.busy = true;
    let r = null;
    if (!this.world.mock) {
      const a = proj.toLatLon(bike.pos.x, bike.pos.z), deg = ((Math.round((-bike.yaw * 180) / Math.PI) % 360) + 360) % 360;
      const url = (b, bearing) => `${b}/route/v1/driving/${a.lon.toFixed(6)},${a.lat.toFixed(6)};${d.lon.toFixed(6)},${d.lat.toFixed(6)}?overview=full&geometries=geojson&steps=true${bearing ? `&bearings=${deg},75;` : ''}`;
      for (const [b, bearing] of [[ROUTERS[0], true], [ROUTERS[0], false], [ROUTERS[1], false]]) {
        try {
          const res = await fetch(url(b, bearing), { signal: AbortSignal.timeout(7000) }), j = await res.json();
          if (j.code === 'Ok') { r = this._fromOsrm(j.routes[0]); break; }
        } catch (e) { console.warn('Routing fehlgeschlagen', b, e.message); }
        if (token !== this.token) return false;
      }
    }
    if (token !== this.token) return false;
    r = r || this._local(bike);
    this.busy = false; this.route = r;
    return !!r;
  }

  _finish(pts, turns, time) {
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    return { pts, cum, turns, L: cum[cum.length - 1], time, i: 0, s: 0 };
  }

  _fromOsrm(rt) {
    const { proj } = this.world, loc = ([lon, lat]) => { const p = proj.toLocal(lat, lon); return [p.x, p.z]; };
    const pts = rt.geometry.coordinates.map(loc), turns = [];
    if (pts.length < 2) return null;
    const r = this._finish(pts, turns, rt.duration);
    let s = 0;
    for (const leg of rt.legs) for (const st of leg.steps) {
      const m = st.maneuver, at = (s / (rt.distance || 1)) * r.L;
      s += st.distance;
      if (/depart|arrive|notification/.test(m.type) || ((m.type === 'new name' || m.type === 'continue') && /straight|slight/.test(m.modifier || 'straight'))) continue;
      const round = /roundabout|rotary/.test(m.type), [ang, text] = TURN[m.modifier] || TURN.straight;
      if (/^exit/.test(m.type) && round) continue;
      turns.push({ s: at, ang, text: round ? `Kreisverkehr${m.exit ? ', ' + m.exit + '. Ausfahrt' : ''}` : text, name: st.name || st.ref || '', round });
    }
    return r;
  }

  // eigene Route ueber die geladenen Strassen
  _local(bike) {
    const net = this.world.network, d = this.dest, a = net.nearest(bike.pos.x, bike.pos.z, 200, null, bike.pos.y), b = net.nearest(d.x, d.z, 250);
    if (!a || !b) return null;
    const next = (n, fwd) => { const o = n.road.origDense; if (fwd) { for (let k = 0; k < o.length; k++) if (o[k] > n.i) return n.road.nodes[k]; } else for (let k = o.length - 1; k >= 0; k--) if (o[k] <= n.i) return n.road.nodes[k]; return n.road.nodes[fwd ? o.length - 1 : 0]; };
    const f = bike.forward, along = f.x * a.road.tx[a.i] + f.z * a.road.tz[a.i] >= 0, ends = b.road.oneway ? [next(b, false)] : [next(b, false), next(b, true)];
    let r = net.route([next(a, a.road.oneway || along)], ends) || (a.road.oneway ? null : net.route([next(a, !along)], ends));
    const pts = [[bike.pos.x, bike.pos.z]], turns = [], mark = [];
    if (r) r.edges.forEach((e, q) => {
      const s = e.kb > e.ka ? 1 : -1, o = e.road, i0 = o.origDense[e.ka], i1 = o.origDense[e.kb];
      {
        const arms = (net.nodeOcc.get(o.nodes[e.ka]) || []).reduce((n, c) => n + (c.k === 0 || c.k === c.road.nodes.length - 1 ? 1 : 2), 0);
        if (arms > 2) mark.push([pts.length, o.displayRef]);
      }
      for (let i = i0; i !== i1; i += s) pts.push([o.x[i], o.z[i]]);
      if (q === r.edges.length - 1) pts.push([o.x[i1], o.z[i1]]);
    });
    else if (Math.hypot(a.road.x[a.i] - d.x, a.road.z[a.i] - d.z) > 120) return null;
    pts.push([b.road.x[b.i], b.road.z[b.i]]);
    const out = this._finish(pts, turns, 0); out.time = out.L / 9;
    // Abbiegen = Richtungsaenderung vor und hinter der Kreuzung
    const at = (d) => { let i = 0; while (i < pts.length - 2 && out.cum[i + 1] < d) i++; const t = clamp((d - out.cum[i]) / (out.cum[i + 1] - out.cum[i] || 1), 0, 1); return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t]; };
    for (const [i, name] of mark) {
      const s = out.cum[i], last = turns[turns.length - 1];
      const bend = (u, v) => { const [a0, a1, b0, b1] = [s - v, s - u, s + u, s + v].map(at), ux = a1[0] - a0[0], uz = a1[1] - a0[1], vx = b1[0] - b0[0], vz = b1[1] - b0[1]; return Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz) * 57.3; };
      // enge Ecke, sonst weit ausgerundete Abbiegung (mehrere Knoten hintereinander)
      let h = bend(9, 18);
      if (Math.abs(h) < 32) { h = bend(20, 32); if (Math.abs(h) < 50) continue; }
      if (last && s - last.s < 40 && Math.sign(last.ang) === Math.sign(h)) continue;
      const key = Math.abs(h) > 165 ? 'uturn' : (Math.abs(h) > 120 ? 'sharp ' : Math.abs(h) < 55 ? 'slight ' : '') + (h > 0 ? 'right' : 'left');
      turns.push({ s, ang: TURN[key][0], text: TURN[key][1], name });
    }
    return out;
  }

  update(dt, bike, road) {
    const r = this.route, d = this.dest;
    if (d) {
      d.d = Math.hypot(d.x - bike.pos.x, d.z - bike.pos.z);
      if (r) {
        let bd = Infinity, bi = r.i, bt = 0;
        const look = (a, b) => { for (let i = Math.max(0, a); i < Math.min(r.pts.length - 1, b); i++) { const p = segProject(bike.pos.x, bike.pos.z, ...r.pts[i], ...r.pts[i + 1]); if (p.d2 < bd) { bd = p.d2; bi = i; bt = p.t; } } };
        look(r.i - 3, r.i + 40);
        if (bd > 1600) look(0, r.pts.length);
        r.i = bi; r.s = r.cum[bi] + (r.cum[bi + 1] - r.cum[bi]) * bt;
        this.off = bd > 45 * 45 ? this.off + dt : 0;
      }
      if (d.d < 28 || (r && r.L - r.s < 15 && d.d < 120)) { this.onMessage('Ziel erreicht', d.name, 4, '#7dffa8'); this.clear(); }
      else if (!this.busy && performance.now() - this.last > 9000 && (this.off > 2.5 || (!r && performance.now() - this.last > 20000))) this._calc(bike);
    }
    this._map(bike);
    this.t -= dt;
    if (this.t > 0) return;
    this.t = this.world.q.nav[1];
    this.draw(bike, road);
  }

  // naechstes Manoever: {d, ...turn}
  next() { const r = this.route, t = r?.turns.find((q) => q.s > r.s - 4); return t ? { ...t, d: Math.max(0, t.s - r.s) } : null; }

  _scale(bike) { const city = !!this.world.city; return (city ? 1.05 : 0.42) / (1 + bike.speed / (city ? 28 : 60)); }

  // Kartenbild erneuern, sobald man an den Rand kommt, der Massstab nicht mehr passt oder Neues geladen ist
  _map(bike) {
    if (!this.job) {
      const m = this.map, k = this._scale(bike), w = this.world, n = w.network.roads.length * 1e5 + w.land.areas.length, now = performance.now();
      if (m && k > m.k * 0.82 && k < m.k * 1.35 && Math.hypot(bike.pos.x - m.px, bike.pos.z - m.pz) < 70 / m.k && !(n !== m.n && now - m.at > 2500)) return;
      const next = this.spare.find((c) => c !== m);
      this.job = this._paint(Object.assign(next, { px: bike.pos.x + bike.forward.x * 60 / k, pz: bike.pos.z + bike.forward.z * 60 / k, k: k * 0.95, n, at: now }));
    }
    if (!this.map) for (const _ of this.job); else if (!this.job.next().done) return;
    this.job = null;
  }

  * _paint(m) {
    const { x, k, px, pz } = m, w = this.world, light = !(w.pal.stars > 0), R = MAP / k, f = this.f;
    let t0 = performance.now();
    const pause = () => performance.now() - t0 > 0.6;
    x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = light ? '#e8e4d8' : '#1a1d2b'; x.fillRect(0, 0, m.c.width, m.c.height);
    x.setTransform(k * f, 0, 0, k * f, (R - px) * k * f, (R - pz) * k * f);
    for (const a of w.land.areas) {
      const b = a.bbox;
      if (a.kind === 'pflaster' || a.kind === 'wohnen' || b.minX > px + R || b.maxX < px - R || b.minZ > pz + R || b.maxZ < pz - R) continue;
      x.fillStyle = a.water ? (light ? '#9cc6e8' : '#1d3b5c') : a.kind === 'acker' ? (light ? '#dcc9a8' : '#33291f') : a.kind === 'wood' ? (light ? '#a5c794' : '#1a3022') : light ? '#c3dcae' : '#20382c'; x.beginPath();
      for (const ring of [...a.rings, ...a.holes]) { ring.forEach((p, i) => (i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1]))); x.closePath(); }
      x.fill('evenodd');
      if (pause()) { yield; t0 = performance.now(); }
    }
    x.lineCap = x.lineJoin = 'round';
    const near = w.network.roads.filter((r) => r.y && !(r.bbox.minX > px + R || r.bbox.maxX < px - R || r.bbox.minZ > pz + R || r.bbox.maxZ < pz - R));
    const line = (r) => { x.beginPath(); x.moveTo(r.x[0], r.z[0]); const st = r.n > 12 ? 2 : 1; for (let i = st; i < r.n - 1; i += st) x.lineTo(r.x[i], r.z[i]); x.lineTo(r.x[r.n - 1], r.z[r.n - 1]); x.stroke(); };
    const big = (r) => r.kind === 'motorway' || r.kind === 'trunk' || r.rank >= 3;
    for (const pass of [0, 1]) for (const r of near) {
      const W = Math.max(r.width, (big(r) ? 9 : 5.5) / k);
      x.lineWidth = W + (pass ? 0 : 3 / k); x.strokeStyle = pass ? (big(r) ? (light ? '#ffd27a' : '#8a6b2c') : light ? '#ffffff' : '#4a5068') : light ? '#b9b2a2' : '#0e101a';
      line(r);
      if (pause()) { yield; t0 = performance.now(); }
    }
    this.map = m;
  }

  draw(bike, roadName) {
    if (!this.map) this._map(bike);
    const x = this.ctx, w = this.world, k = this._scale(bike), cx = S / 2, cy = 318, R = 420 / k, px = bike.pos.x, pz = bike.pos.z, m = this.map, f = this.f, M = MAP / m.k;
    x.setTransform(f, 0, 0, f, 0, 0); x.fillStyle = w.pal.stars > 0 ? '#1a1d2b' : '#e8e4d8'; x.fillRect(0, 0, S, S);
    // Karte dreht sich mit: Fahrtrichtung ist oben
    x.save(); x.translate(cx, cy); x.rotate(bike.yaw); x.scale(k, k); x.translate(-px, -pz);
    x.drawImage(m.c, m.px - M, m.pz - M, 2 * M, 2 * M);
    x.lineCap = x.lineJoin = 'round';
    const r = this.route;
    if (r) {
      x.strokeStyle = '#1f7bff'; x.lineWidth = 11 / k; x.beginPath(); x.moveTo(px, pz);
      for (let i = r.i + 1, n = 0; i < r.pts.length && n < 3000; i++, n++) { x.lineTo(...r.pts[i]); if (r.cum[i] - r.s > R * 2) break; }
      x.stroke();
    }
    if (this.dest) { x.fillStyle = '#ff3b30'; x.beginPath(); x.arc(this.dest.x, this.dest.z, 11 / k, 0, 7); x.fill(); x.strokeStyle = '#fff'; x.lineWidth = 4 / k; x.stroke(); }
    x.restore();
    // eigene Position
    x.fillStyle = '#ff6a2b'; x.strokeStyle = '#fff'; x.lineWidth = 5; x.beginPath(); x.moveTo(cx, cy - 24); x.lineTo(cx + 17, cy + 17); x.lineTo(cx, cy + 8); x.lineTo(cx - 17, cy + 17); x.closePath(); x.stroke(); x.fill();
    const text = (t, X, Y, size, col, al = 'center', wt = 700, max = S) => { x.font = `${wt} ${size}px ${FONT}`; x.fillStyle = col; x.textAlign = al; while (t.length > 3 && x.measureText(t).width > max) t = t.slice(0, -2) + '…'; x.fillText(t, X, Y); };
    // Kompassband
    x.fillStyle = 'rgba(12,14,26,0.92)'; x.fillRect(0, 0, S, 62);
    const head = ((-bike.yaw * 180) / Math.PI + 720) % 360, rel = (a) => ((a - head + 540) % 360) - 180, X = (a) => cx + rel(a) * 2.9;
    x.textBaseline = 'middle';
    for (let a = 0; a < 360; a += 15) {
      const q = rel(a); if (Math.abs(q) > 88) continue;
      const n = a % 45 === 0 ? ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'][a / 45] : null;
      if (n) text(n, X(a), 30, n.length < 2 ? 38 : 25, n === 'N' ? '#ff5a4a' : '#e9edf8'); else { x.fillStyle = '#6d7593'; x.fillRect(X(a) - 1.5, 22, 3, 16); }
    }
    if (this.dest) { const q = clamp(rel((Math.atan2(this.dest.x - px, pz - this.dest.z) * 180) / Math.PI), -84, 84); x.fillStyle = '#1f9bff'; x.beginPath(); x.arc(cx + q * 2.9, 54, 7, 0, 7); x.fill(); }
    x.fillStyle = '#ff6a2b'; x.beginPath(); x.moveTo(cx - 10, 62); x.lineTo(cx + 10, 62); x.lineTo(cx, 50); x.fill();
    // Zielfuehrung
    const y0 = 392;
    x.fillStyle = 'rgba(12,14,26,0.94)'; x.fillRect(0, y0, S, S - y0);
    const n = this.next();
    if (this.dest && r) {
      const end = !n, dist = n ? n.d : r.L - r.s;
      x.save(); x.translate(56, y0 + 48);
      if (end) { x.fillStyle = '#ff3b30'; x.beginPath(); x.arc(0, 0, 22, 0, 7); x.fill(); x.fillStyle = '#fff'; x.beginPath(); x.arc(0, 0, 9, 0, 7); x.fill(); }
      else {
        const a = (n.ang * Math.PI) / 180; x.strokeStyle = '#fff'; x.fillStyle = '#fff'; x.lineWidth = 11; x.lineCap = 'butt'; x.lineJoin = 'round';
        const ex = Math.sin(a) * 25, ey = -6 - Math.cos(a) * 25; x.beginPath(); x.moveTo(0, 36); x.lineTo(0, -6); x.lineTo(ex, ey); x.stroke();
        x.translate(ex, ey); x.rotate(a); x.beginPath(); x.moveTo(-15, 4); x.lineTo(15, 4); x.lineTo(0, -17); x.fill();
      }
      x.restore();
      text(nice(dist), 112, y0 + 28, 46, dist < 80 ? '#ffd23a' : '#ffffff', 'left', 800);
      text(end ? 'Ziel' : n.round ? n.text : n.name || n.text, 112, y0 + 68, 27, '#c9d2ea', 'left', 600, S - 124);
      const min = Math.max(1, Math.round((r.time * (1 - r.s / r.L)) / 60));
      text(`${nice(r.L - r.s)} · ${min > 59 ? Math.floor(min / 60) + ' h ' + (min % 60) : min} min`, S - 14, y0 + 28, 25, '#8fe0a8', 'right', 600);
      text(this.dest.name, cx, y0 + 102, 21, '#8f97b8', 'center', 500, S - 30);
    } else if (this.dest) {
      text(this.busy ? 'Route wird berechnet …' : `Luftlinie ${nice(this.dest.d || 0)}`, cx, y0 + 38, 32, '#ffffff'); text(this.dest.name, cx, y0 + 80, 25, '#c9d2ea', 'center', 500, S - 30);
    } else { text(roadName || '–', cx, y0 + 42, 34, '#ffffff', 'center', 700, S - 30); text(`${Math.round(head) % 360}°`, cx, y0 + 86, 26, '#8f97b8', 'center', 500); }
    x.textBaseline = 'alphabetic';
    this.tex.needsUpdate = true;
  }
}
