// Menue im Raum: Tafel vor dem Fahrer, bedienbar mit Laserzeiger + Trigger oder Stick + A.
import * as THREE from 'three';
import { roundRect } from './dash.js';

const W = 1024, ROW = 88, HEAD = 150, FOOT = 74, M = 1.15 / W; // Pixel, Meter je Pixel
const FONT = 'system-ui, sans-serif';

export class VrMenu {
  constructor(input) {
    this.input = input;
    this.isOpen = false;
    this.pages = {}; // name -> () => [{label, value?, step?(dir), run?()}], Titel in titles
    this.titles = {};
    this.note = '';
    this.c = document.createElement('canvas');
    this.group = new THREE.Group();
    this.lasers = input.ctrls.map((c) => {
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]), new THREE.LineBasicMaterial({ color: 0x7fd8ff, transparent: true, opacity: 0.8, depthTest: false, fog: false }));
      l.renderOrder = 1003; l.visible = false; c.add(l); return l;
    });
    this.dot = new THREE.Mesh(new THREE.CircleGeometry(0.009, 16), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true, fog: false, toneMapped: false }));
    this.dot.renderOrder = 1002; this.group.add(this.dot);
    this.ray = new THREE.Raycaster();
  }

  // parent: Raum der XR-Kamera (offset), camera: Kamera darin
  open(parent, camera, page) {
    this.page = page; this.sel = 0; this.isOpen = true; this.parent = parent;
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion); f.y = 0; f.normalize();
    this.group.position.copy(camera.position).addScaledVector(f, this.flat ? 1.5 : 1.35); this.group.position.y -= 0.08;
    this.group.rotation.set(0, Math.atan2(-f.x, -f.z), 0);
    parent.add(this.group);
    this.input.menuEdges(); // gehaltene Tasten nicht sofort auswerten
    this.draw();
  }
  close() { this.isOpen = false; this.group.removeFromParent(); for (const l of this.lasers) l.visible = false; }
  go(page) { this.page = page; this.sel = 0; this.draw(); }

  draw() {
    const items = (this.items = this.pages[this.page]()), H = HEAD + items.length * ROW + FOOT, c = this.c;
    if (!this.mesh || this.H !== H) {
      if (this.mesh) { this.mesh.geometry.dispose(); this.mesh.material.map.dispose(); this.mesh.material.dispose(); this.mesh.removeFromParent(); }
      c.width = W; c.height = this.H = H;
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
      this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(W * M, H * M), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false }));
      this.mesh.renderOrder = 1001; this.mesh.frustumCulled = false; this.group.add(this.mesh);
    }
    this.sel = Math.min(this.sel, items.length - 1);
    this.col = this.col || 0;
    const x = c.getContext('2d'); x.clearRect(0, 0, W, H);
    x.fillStyle = 'rgba(16,13,34,0.94)'; roundRect(x, 4, 4, W - 8, H - 8, 40); x.fill();
    x.strokeStyle = 'rgba(255,255,255,0.18)'; x.lineWidth = 3; x.stroke();
    x.textBaseline = 'middle'; x.textAlign = 'left'; x.fillStyle = '#ffffff'; x.font = `800 60px ${FONT}`; x.fillText(this.titles[this.page] || '', 56, 78);
    const fit = (t, w) => { while (t.length > 3 && x.measureText(t).width > w) t = t.slice(0, -2) + '…'; return t; };
    items.forEach((it, i) => {
      const y = HEAD + i * ROW, on = i === this.sel;
      if (it.keys) {
        const w = (W - 64) / it.keys.length, col = Math.min(this.col, it.keys.length - 1);
        x.textAlign = 'center'; x.font = `700 40px ${FONT}`;
        it.keys.forEach(([t], q) => { x.fillStyle = on && q === col ? '#ff7a3c' : 'rgba(255,255,255,0.1)'; roundRect(x, 32 + q * w + 4, y + 5, w - 8, ROW - 10, 14); x.fill(); x.fillStyle = '#f2f0ff'; x.fillText(t, 32 + (q + 0.5) * w, y + ROW / 2); });
        return;
      }
      if (it.field) { x.fillStyle = 'rgba(0,0,0,0.45)'; roundRect(x, 32, y + 4, W - 64, ROW - 8, 14); x.fill(); x.textAlign = 'left'; x.font = `600 42px ${FONT}`; x.fillStyle = it.value() ? '#ffffff' : '#8d88b4'; x.fillText(fit(it.value() ? it.value() + '|' : it.field, W - 130), 56, y + ROW / 2); return; }
      if (on) { x.fillStyle = it.go ? '#ff7a3c' : 'rgba(110,190,255,0.28)'; roundRect(x, 32, y + 4, W - 64, ROW - 8, 20); x.fill(); }
      x.font = `${it.go ? 800 : 600} 40px ${FONT}`; x.fillStyle = '#f2f0ff'; x.textAlign = 'left';
      x.fillText(fit(it.label, it.step ? 380 : W - 130), 60, y + ROW / 2 - (it.sub ? 15 : 0));
      if (it.sub) { x.font = `500 26px ${FONT}`; x.fillStyle = '#b9b3dc'; x.fillText(fit(it.sub, W - 130), 60, y + ROW / 2 + 23); }
      if (it.step) {
        x.fillStyle = on ? '#ffffff' : '#a9a4cc'; x.font = `700 44px ${FONT}`; x.textAlign = 'center';
        x.fillText('‹', 478, y + ROW / 2); x.fillText('›', W - 66, y + ROW / 2);
        x.font = `600 36px ${FONT}`; x.fillStyle = '#ffd9b0'; x.fillText(fit(String(it.value()), W - 66 - 478 - 50), (478 + W - 66) / 2, y + ROW / 2);
      }
    });
    x.textAlign = 'center'; x.fillStyle = this.note ? '#ff9a70' : '#8d88b4'; x.font = `500 28px ${FONT}`;
    x.fillText(fit(this.note || this.flat ? 'Stick oder Pfeile  ·  A oder Enter = wählen  ·  B = zurück' : 'Zeigen + Trigger  ·  oder Stick + A', W - 100), W / 2, H - FOOT / 2);
    this.mesh.material.map.needsUpdate = true;
  }

  _act(dir) {
    const it = this.items[this.sel];
    if (!it) return;
    this.note = '';
    if (it.field) return;
    if (it.keys) {
      if (dir) { this.col = (Math.min(this.col, it.keys.length - 1) + dir + it.keys.length) % it.keys.length; this.draw(); return; }
      it.keys[Math.min(this.col, it.keys.length - 1)][1]();
    } else if (it.step) it.step(dir || 1); else if (!dir) it.run(); else return;
    this.input.pulse('both', 0.25, 20);
    if (this.isOpen) this.draw();
  }

  update() {
    if (!this.isOpen) return;
    const e = this.input.menuEdges();
    let hover = null;
    this.input.ctrls.forEach((c, i) => {
      const l = this.lasers[i], src = this.input.grips[i].userData.source;
      l.visible = !!src;
      if (!src) return;
      c.updateWorldMatrix(true, false); this.mesh.updateWorldMatrix(true, false);
      this.ray.ray.origin.setFromMatrixPosition(c.matrixWorld);
      this.ray.ray.direction.set(0, 0, -1).transformDirection(c.matrixWorld);
      const h = this.ray.intersectObject(this.mesh)[0];
      l.scale.z = h ? h.distance : 1.5;
      if (h && (!hover || e.trig[src.handedness])) hover = { h, hand: src.handedness };
    });
    this.dot.visible = !!hover;
    if (hover) {
      this.dot.position.set((hover.h.uv.x - 0.5) * W * M, (hover.h.uv.y - 0.5) * this.H * M, 0.004);
      const i = Math.floor(((1 - hover.h.uv.y) * this.H - HEAD) / ROW), K = this.items[i]?.keys, q = K ? Math.max(0, Math.min(K.length - 1, Math.floor(((hover.h.uv.x * W - 32) / (W - 64)) * K.length))) : -1, key = i + hover.hand + q;
      if (i >= 0 && i < this.items.length) {
        // nur bei Bewegung uebernehmen, damit der Stick nicht gegen den Zeiger kaempft
        if (key !== this.lastHover) { this.lastHover = key; if (i !== this.sel || (K && q !== this.col)) { this.sel = i; if (K) this.col = q; this.draw(); } }
        if (e.trig[hover.hand]) { this.sel = i; if (K) this.col = q; this._act(this.items[i].step ? (hover.h.uv.x * W < (478 + W - 66) / 2 ? -1 : 1) : 0); return; }
      }
    }
    if (e.back) { const b = this.items.find((i) => i.label === 'Zurück' || i.label === 'Weiterfahren' || i.label === 'Andere Suche'); if (b) { b.run(); return; } }
    if (e.y) { this.sel = (this.sel + e.y + this.items.length) % this.items.length; this.draw(); }
    if (e.x) this._act(e.x);
    else if (e.ok) this._act(0);
  }
}

// Einfache Ladeszene, solange im Headset eine neue Strecke geladen wird
export class LoadScene {
  constructor() {
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color(0x141028);
    this.offset = new THREE.Group(); this.scene.add(this.offset);
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.05, 100); this.offset.add(this.camera);
    this.c = document.createElement('canvas'); this.c.width = 1024; this.c.height = 200;
    this.tex = new THREE.CanvasTexture(this.c); this.tex.colorSpace = THREE.SRGBColorSpace;
    this.board = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.3125), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, toneMapped: false }));
    this.scene.add(this.board, new THREE.HemisphereLight(0xffffff, 0x404060, 2));
    const grid = new THREE.GridHelper(40, 40, 0x4a3f80, 0x2a2450); grid.position.y = -1.4; this.scene.add(grid);
    this.placed = false;
  }
  text(t) {
    const x = this.c.getContext('2d'); x.clearRect(0, 0, 1024, 200);
    x.fillStyle = '#ffffff'; x.textAlign = 'center'; x.font = `600 46px ${FONT}`; x.fillText(t.length > 42 ? t.slice(0, 41) + '…' : t, 512, 110);
    this.tex.needsUpdate = true;
  }
  render(renderer) {
    if (!this.placed && this.camera.position.lengthSq() > 0) {
      const f = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion); f.y = 0; f.normalize();
      this.board.position.copy(this.camera.position).addScaledVector(f, 2.2); this.board.rotation.y = Math.atan2(-f.x, -f.z); this.placed = true;
    } else if (!this.placed) this.board.position.set(0, 0, -2.2);
    renderer.render(this.scene, this.camera);
  }
}
