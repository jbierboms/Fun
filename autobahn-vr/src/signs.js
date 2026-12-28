// Schilder: Strassennamen an Kreuzungen, Tempolimit, Stopp, Vorfahrt, Einbahn.
// Alle sichtbaren Schilder teilen sich eine Textur und zwei Zeichenaufrufe (Tafeln, Pfosten).
import * as THREE from 'three';
import { segProject } from './util.js';
import { roundRect } from './dash.js';

const CELL = 120, MAX = 128;
const AW = 2048, AH = 1024, SW = 512, SH = 128; // Textur und Feld; quadratische Schilder belegen ein Viertel
const FONT = '"DIN Alternate", "Arial Narrow", system-ui, sans-serif';

function paint(x, key) {
  const [kind, text = ''] = key.split('|'), disc = (r, c) => { x.fillStyle = c; x.beginPath(); x.arc(64, 64, r, 0, 7); x.fill(); };
  const poly = (n, r, a0, c) => { x.fillStyle = c; x.beginPath(); for (let i = 0; i < n; i++) x.lineTo(64 + Math.cos(a0 + (i / n) * 6.28319) * r, 64 + Math.sin(a0 + (i / n) * 6.28319) * r); x.fill(); };
  const write = (t, X, Y, size, c, max) => { x.fillStyle = c; x.textAlign = 'center'; x.textBaseline = 'middle'; do x.font = `700 ${size}px ${FONT}`; while (x.measureText(t).width > max && (size -= 3) > 26); x.fillText(t, X, Y, max); };
  x.clearRect(0, 0, SW, SH);
  if (kind === 'name') { x.fillStyle = '#ffffff'; x.fillRect(0, 0, SW, SH); x.fillStyle = '#17408f'; roundRect(x, 8, 8, SW - 16, SH - 16, 12); x.fill(); write(text, SW / 2, SH / 2 + 4, 78, '#ffffff', SW - 48); }
  else if (kind === 'oneway') { x.fillStyle = '#ffffff'; x.fillRect(0, 0, SW, SH); x.fillStyle = '#17408f'; x.fillRect(6, 6, SW - 12, SH - 12); x.fillStyle = '#ffffff'; x.beginPath(); [[24, 40], [390, 40], [390, 14], [490, 64], [390, 114], [390, 88], [24, 88]].forEach((p) => x.lineTo(...p)); x.fill(); write('Einbahnstraße', 208, 66, 40, '#17408f', 340); }
  else if (kind === 'limit') { disc(62, '#ffffff'); disc(60, '#c4161c'); disc(45, '#ffffff'); write(text, 64, 68, text.length > 2 ? 50 : 62, '#111111', 78); }
  else if (kind === 'frei') { disc(62, '#77797c'); disc(58, '#ffffff'); x.save(); x.beginPath(); x.arc(64, 64, 58, 0, 7); x.clip(); x.strokeStyle = '#444444'; x.lineWidth = 5; for (let i = -2; i <= 2; i++) { x.beginPath(); x.moveTo(8 + i * 9, 120 + i * 9); x.lineTo(120 + i * 9, 8 + i * 9); x.stroke(); } x.restore(); }
  else if (kind === 'stop') { poly(8, 63, Math.PI / 8, '#ffffff'); poly(8, 58, Math.PI / 8, '#c4161c'); write('STOP', 64, 67, 44, '#ffffff', 98); }
  else if (kind === 'yield') { x.translate(0, -14); poly(3, 72, Math.PI / 2, '#c4161c'); poly(3, 40, Math.PI / 2, '#ffffff'); x.translate(0, 14); }
  else if (kind === 'noentry') { disc(62, '#ffffff'); disc(59, '#c4161c'); x.fillStyle = '#ffffff'; x.fillRect(22, 51, 84, 26); }
}

export class Signs {
  constructor(world) {
    this.world = world;
    this.cells = new Map(); this.done = new Set(); this.count = 0; this.t = 0;
    this.view = (world.city ? 120 : 420) * world.q.signs;
    this.tex = new THREE.DataTexture(new Uint8Array(AW * AH * 4), AW, AH);
    Object.assign(this.tex, { colorSpace: THREE.SRGBColorSpace, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, anisotropy: 8, needsUpdate: true });
    this.c = document.createElement('canvas'); this.c.width = SW; this.c.height = SH; this.ctx = this.c.getContext('2d', { willReadFrequently: true });
    this.src = new THREE.CanvasTexture(this.c); this.src.flipY = false; this.src.generateMipmaps = false; this.src.minFilter = THREE.LinearFilter; this.src.colorSpace = THREE.SRGBColorSpace;
    // Felder: 24 breite, 32 quadratische
    this.free = { wide: [], sq: [] }; this.slots = new Map();
    for (let r = 0; r < 8; r++) for (let c = 0; c < 4; c++) if (r < 6) this.free.wide.push([c * SW, r * SH, SW, SH]); else for (let q = 0; q < 4; q++) this.free.sq.push([c * SW + q * SH, r * SH, SH, SH]);
    const geo = new THREE.PlaneGeometry(1, 1), glow = world.pal.stars > 0 ? 0.3 : world.pal.headlight > 0 ? 0.15 : 0;
    this.uv = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); this.two = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1);
    geo.setAttribute('aUV', this.uv); geo.setAttribute('aTwo', this.two);
    const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uSigns = { value: this.tex }; sh.uniforms.uGlow = { value: glow };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aUV; attribute float aTwo; varying vec2 vS; flat varying vec4 vR; flat varying float vTwo;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvS = uv; vR = aUV; vTwo = aTwo;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uSigns; uniform float uGlow; varying vec2 vS; flat varying vec4 vR; flat varying float vTwo;')
        .replace('#include <color_fragment>', `vec2 sq = vec2(gl_FrontFacing ? vS.x : 1.0 - vS.x, 1.0 - vS.y);
vec4 st = texture2D(uSigns, vR.xy + clamp(sq, 0.004, 0.996) * vR.zw); if (st.a < 0.5) discard;
diffuseColor.rgb = gl_FrontFacing || vTwo > 0.5 ? st.rgb : vec3(0.32);`)
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * uGlow;');
    };
    this.plates = new THREE.InstancedMesh(geo, mat, MAX);
    this.poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.035, 1, 6).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ color: 0x8b9095 }), MAX);
    for (const m of [this.plates, this.poles]) { m.frustumCulled = false; m.count = 0; world.scene.add(m); }
    this.poles.castShadow = true;
    mat.addEventListener('dispose', () => { this.tex.dispose(); this.src.dispose(); });
  }

  _free(x, z, pad = 0.35) {
    const net = this.world.network; let ok = true;
    net.forEachSeg(x, z, 14, (r, i) => { if (ok && !r.tunnel && segProject(x, z, r.x[i], r.z[i], r.x[i + 1], r.z[i + 1]).d2 < (r.hw + pad) ** 2) ok = false; });
    return ok && !this.world.city?.inBuilding(x, z);
  }

  // plates: [{key, w, h, y (Mitte), yaw, two, dx, dz}]
  _put(x, y, z, H, plates) {
    const k = Math.floor(x / CELL) + ',' + Math.floor(z / CELL);
    if (!this.cells.has(k)) this.cells.set(k, []);
    this.cells.get(k).push({ x, y, z, H, plates }); this.count++;
  }

  // Verkehrszeichen rechts (side 1) neben der Strasse; dir: 1 = in Wegrichtung, -1 = dagegen
  _traffic(r, s, dir, key, side = 1) {
    if (s < 1 || s > r.length - 1 || r.tunnel) return false;
    let i = 0; while (i < r.n - 2 && r.s[i + 1] < s) i++;
    const city = r.kind === 'street', t = (s - r.s[i]) / (r.s[i + 1] - r.s[i] || 1), p = this.world.network.pointAt(r, i, t, dir * side * (r.hw + (city ? 0.65 : 1.5)));
    if (!this._free(p.x, p.z)) return false;
    const wide = key === 'oneway', S = city ? 0.75 : 1.25, H = city ? 2.45 : 2.7;
    this._put(p.x, p.y, p.z, H + S / 2, [{ key, w: wide ? 1.2 : S, h: wide ? 0.3 : S, y: H, yaw: Math.atan2(-p.tx * dir, -p.tz * dir), two: 0 }]);
    return true;
  }

  // Generator, laeuft in kleinen Schritten nach dem Strassenbau
  * addSteps(roads, elements) {
    const net = this.world.network, city = !!this.world.city; let n = 0;
    const others = (r, k) => (net.nodeOcc.get(r.nodes[k]) || []).filter((o) => o.road !== r && o.road.y);
    const limit = (r) => r.maxspeed || (city ? r.limit : null), show = (r) => 'limit|' + parseInt(r.tags.maxspeed, 10);
    for (const r of roads) {
      if (++n % 8 === 0) yield;
      if (!r.y || r.kind === 'raceway') continue;
      const K = r.nodes.length - 1, dirs = r.oneway ? [1] : [1, -1];
      // Tempolimit, wo es sich aendert
      if (r.length > 35) for (const d of dirs) {
        let o = others(r, d > 0 ? 0 : K);
        if (!city) o = o.filter((q) => q.k === q.road.nodes.length - 1); // Fahrbahn davor
        if (!o.length || o.some((q) => limit(q.road) === limit(r))) continue;
        const key = r.maxspeed ? show(r) : r.tags.maxspeed === 'none' && r.kind !== 'link' ? 'frei' : null;
        if (key) for (const side of city ? [1] : [1, -1]) this._traffic(r, d > 0 ? Math.min(18, r.length / 2) : r.length - Math.min(18, r.length / 2), d, key, side);
      }
      if (!city) continue;
      // Einbahnstrasse: Pfeil am Anfang, Einfahrt verboten am Ende
      const link = /_link/.test(r.tags.highway), round = /roundabout|circular/.test(r.tags.junction || '');
      if (r.oneway && !link && !round && r.rank < 4 && r.length > 30) {
        const same = (k) => others(r, k).some((q) => q.road.oneway && (q.road.name === r.name || /roundabout/.test(q.road.tags.junction || '')));
        if (others(r, 0).length && !same(0)) this._traffic(r, 9, 1, 'oneway');
        if (others(r, K).length && !same(K)) for (const s of [1, -1]) this._traffic(r, r.length - 9, -1, 'noentry', s);
      }
      // Strassennamen
      for (let k = 0; k <= K; k++) if (r.name && !this.done.has(r.nodes[k]) && others(r, k).some((q) => q.road.name && q.road.name !== r.name)) this._corner(r.nodes[k]);
    }
    for (const el of elements) {
      const t = el.tags || {};
      if (el.type !== 'node' || !/^(stop|give_way)$/.test(t.highway) || this.done.has('v' + el.id)) continue;
      if (++n % 8 === 0) yield;
      const o = (net.nodeOcc.get(el.id) || []).find((q) => q.road.y && q.k > 0 && q.k < q.road.nodes.length - 1) || (net.nodeOcc.get(el.id) || [])[0];
      if (!o?.road.y) continue;
      this.done.add('v' + el.id);
      const r = o.road, s = r.s[r.origDense[o.k]], d = r.oneway ? 1 : t.direction === 'forward' ? 1 : t.direction === 'backward' ? -1 : s > r.length / 2 ? 1 : -1;
      // liegt der Punkt auf der Kreuzung selbst, bis zum Rand zurueckgehen
      for (const back of [0, 4, 8, 12, 16]) if (this._traffic(r, Math.min(r.length - 1.5, Math.max(1.5, s - d * back)), d, t.highway === 'stop' ? 'stop' : 'yield')) break;
    }
  }

  // Pfosten mit beiden Strassennamen an einer Gehwegecke der Kreuzung
  _corner(id) {
    this.done.add(id);
    const net = this.world.network, arms = [];
    for (const { road: r, k } of net.nodeOcc.get(id) || []) {
      if (!r.y || r.tunnel || r.kind !== 'street') continue;
      const i = r.origDense[k];
      for (const s of [-1, 1]) { const j = i + s * 2; if (j >= 0 && j < r.n) { const dx = r.x[j] - r.x[i], dz = r.z[j] - r.z[i], l = Math.hypot(dx, dz) || 1; arms.push({ r, dx: dx / l, dz: dz / l, a: Math.atan2(dz, dx), x: r.x[i], z: r.z[i] }); } }
    }
    arms.sort((a, b) => a.a - b.a);
    let placed = 0; const big = arms.some((a) => a.r.rank >= 3);
    for (let i = 0; i < arms.length && placed < (big ? 2 : 1); i++) {
      const a = arms[i], b = arms[(i + 1) % arms.length], gap = (b.a - a.a + 6.28319) % 6.28319, sin = Math.abs(a.dx * b.dz - a.dz * b.dx);
      if (!a.r.name || !b.r.name || a.r.name === b.r.name || gap > 2.7 || sin < 0.35) continue;
      for (const out of [1.9, 2.8]) {
        const u = (b.r.hw + out) / sin, v = (a.r.hw + out) / sin, x = a.x + a.dx * u + b.dx * v, z = a.z + a.dz * u + b.dz * v;
        if (!this._free(x, z, 0.5)) continue;
        const y = net.blend(x, z)?.h ?? a.r.y[a.r.origDense[0]];
        this._put(x, y, z, 3.05, [[a, 2.82], [b, 2.46]].map(([q, h]) => ({ key: 'name|' + q.r.name, w: 1.32, h: 0.33, y: h, yaw: Math.atan2(-q.dz, q.dx), two: 1, dx: q.dx * 0.7, dz: q.dz * 0.7 })));
        placed++; break;
      }
    }
  }

  // Feld in der Textur; null = kommt gleich
  _slot(key, renderer) {
    let s = this.slots.get(key);
    if (s) { s.used = this.tick; return s.r; }
    if (this.budget <= 0) return null;
    const pool = /^(name|oneway)/.test(key) ? 'wide' : 'sq';
    let r = this.free[pool].pop();
    if (!r) { // am laengsten nicht gebrauchtes Feld wiederverwenden
      let old = null; for (const [k, v] of this.slots) if (v.pool === pool && v.used < this.tick && (!old || v.used < old[1].used)) old = [k, v];
      if (!old) return null;
      this.slots.delete(old[0]); r = old[1].r;
    }
    this.budget--;
    paint(this.ctx, key); this.src.needsUpdate = true;
    renderer.copyTextureToTexture(this.src, this.tex, new THREE.Box2(new THREE.Vector2(0, 0), new THREE.Vector2(r[2], r[3])), new THREE.Vector2(r[0], r[1]));
    this.slots.set(key, { r, pool, used: this.tick });
    return r;
  }

  update(dt, px, pz, renderer) {
    this.t -= dt;
    if (this.t > 0 || !this.count) return;
    this.t = 0.2; this.tick = (this.tick || 0) + 1; this.budget = 1;
    const near = [], V = this.view, m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3();
    for (let i = Math.floor((px - V) / CELL); i <= Math.floor((px + V) / CELL); i++) for (let j = Math.floor((pz - V) / CELL); j <= Math.floor((pz + V) / CELL); j++) for (const o of this.cells.get(i + ',' + j) || []) { const d = Math.hypot(o.x - px, o.z - pz); if (d < V) near.push([d, o]); }
    near.sort((a, b) => a[0] - b[0]);
    let n = 0, k = 0;
    for (const [, o] of near) {
      if (n + o.plates.length > MAX || k >= MAX) break;
      this.poles.setMatrixAt(k++, m.compose(p.set(o.x, o.y - 1.2, o.z), q.identity(), s.set(1, o.H + 1.2, 1)));
      for (const t of o.plates) {
        const r = this._slot(t.key, renderer);
        if (!r) continue;
        const f = t.two ? 0 : 0.045; // Zeichen sitzt vor dem Pfosten
        this.plates.setMatrixAt(n, m.compose(p.set(o.x + (t.dx || 0) + Math.sin(t.yaw) * f, o.y + t.y, o.z + (t.dz || 0) + Math.cos(t.yaw) * f), q.setFromAxisAngle(up, t.yaw), s.set(t.w, t.h, 1)));
        this.uv.setXYZW(n, r[0] / AW, r[1] / AH, r[2] / AW, r[3] / AH); this.two.setX(n++, t.two);
      }
    }
    this.plates.count = n; this.poles.count = k; this.plates.visible = n > 0; this.poles.visible = k > 0;
    for (const a of [this.uv, this.two, this.plates.instanceMatrix, this.poles.instanceMatrix]) a.needsUpdate = true;
  }
}
