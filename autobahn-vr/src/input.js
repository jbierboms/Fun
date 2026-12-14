// Eingabe: Tastatur, Gamepad und VR-Controller (Lenker-Modus oder Stick-Modus).
import * as THREE from 'three';
import { clamp, damp } from './util.js';

const DZ = (v, d = 0.12) => (Math.abs(v) < d ? 0 : (v - Math.sign(v) * d) / (1 - d));

export class Input {
  constructor(renderer, xrParent) {
    this.renderer = renderer;
    this.keys = new Set();
    this.edges = new Set();
    this.out = { throttle: 0, brake: 0, steer: 0, handlebar: false, source: 'keyboard' };
    this.kbSteer = 0;
    this.hands = { left: null, right: null };
    this.prevButtons = {};
    this.twistRef = null;
    this.twist = 0;
    this.barRef = null;
    this.barAngle = 0;
    this.steerSmooth = 0;
    this.sensitivity = 1;

    addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      if (!this.keys.has(e.code)) this.edges.add(e.code);
      this.keys.add(e.code);
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());

    // VR-Controller
    this.grips = [];
    for (let i = 0; i < 2; i++) {
      const grip = renderer.xr.getControllerGrip(i);
      xrParent.add(grip);
      const ctrl = renderer.xr.getController(i);
      xrParent.add(ctrl);
      const glove = makeGlove();
      grip.add(glove);
      grip.userData.glove = glove;
      grip.addEventListener('connected', (e) => {
        const src = e.data;
        grip.userData.source = src;
        glove.scale.x = src.handedness === 'left' ? -1 : 1;
        this.hands[src.handedness] = grip;
      });
      grip.addEventListener('disconnected', () => {
        for (const h of ['left', 'right']) if (this.hands[h] === grip) this.hands[h] = null;
      });
      this.grips.push(grip);
    }
    this.xrParent = xrParent;
  }

  _btn(hand, idx) {
    const g = this.hands[hand]?.userData.source?.gamepad;
    if (!g || !g.buttons[idx]) return 0;
    return g.buttons[idx].value || (g.buttons[idx].pressed ? 1 : 0);
  }
  _axes(hand) {
    const g = this.hands[hand]?.userData.source?.gamepad;
    if (!g) return [0, 0];
    const a = g.axes;
    return a.length >= 4 ? [a[2], a[3]] : [a[0] || 0, a[1] || 0];
  }
  _edge(name, pressed) {
    const was = this.prevButtons[name];
    this.prevButtons[name] = pressed;
    return pressed && !was;
  }

  pulse(hand, intensity, ms) {
    const hands = hand === 'both' ? ['left', 'right'] : [hand];
    for (const h of hands) {
      const act = this.hands[h]?.userData.source?.gamepad?.hapticActuators?.[0];
      try { act?.pulse?.(intensity, ms); } catch { /* egal */ }
    }
  }

  update(dt) {
    const o = this.out;
    const k = this.keys;
    const xr = this.renderer.xr.isPresenting;
    const ev = { respawn: false, recenter: false, camera: false, pause: false, menu: false, mute: false, help: false };

    // --- Tastatur ---
    const up = k.has('KeyW') || k.has('ArrowUp');
    const down = k.has('KeyS') || k.has('ArrowDown') || k.has('Space');
    const left = k.has('KeyA') || k.has('ArrowLeft');
    const right = k.has('KeyD') || k.has('ArrowRight');
    const kTarget = (right ? 1 : 0) - (left ? 1 : 0);
    this.kbSteer = damp(this.kbSteer, kTarget, kTarget === 0 ? 7 : 3.2, dt);
    let throttle = up ? 1 : 0, brake = down ? 1 : 0, steer = this.kbSteer;
    let source = up || down || left || right ? 'keyboard' : null;
    if (this.edges.has('KeyR')) ev.respawn = true;
    if (this.edges.has('KeyC')) ev.camera = true;
    if (this.edges.has('KeyP')) ev.pause = true;
    if (this.edges.has('Escape')) ev.menu = true;
    if (this.edges.has('KeyM')) ev.mute = true;
    if (this.edges.has('KeyH')) ev.help = true;
    this.edges.clear();

    // --- Gamepad (Desktop) ---
    if (!xr) {
      for (const gp of navigator.getGamepads ? navigator.getGamepads() : []) {
        if (!gp || gp.mapping !== 'standard') continue;
        const gx = DZ(gp.axes[0] || 0, 0.1);
        const rt = gp.buttons[7]?.value || 0, lt = gp.buttons[6]?.value || 0;
        if (Math.abs(gx) > 0 || rt > 0.02 || lt > 0.02) {
          source = 'gamepad';
          steer = Math.sign(gx) * gx * gx;
          throttle = Math.max(throttle, rt, gp.buttons[0]?.pressed ? 1 : 0);
          brake = Math.max(brake, lt, gp.buttons[1]?.pressed ? 1 : 0);
        }
        if (this._edge('gp3', !!gp.buttons[3]?.pressed)) ev.camera = true;
        if (this._edge('gp2', !!gp.buttons[2]?.pressed)) ev.respawn = true;
        if (this._edge('gp9', !!gp.buttons[9]?.pressed)) ev.pause = true;
        break;
      }
    }

    // --- VR ---
    o.handlebar = false;
    if (xr) {
      const L = this.hands.left, R = this.hands.right;
      const gripL = this._btn('left', 1), gripR = this._btn('right', 1);
      const trigL = this._btn('left', 0), trigR = this._btn('right', 0);
      if (L && R && gripL > 0.5 && gripR > 0.5) {
        o.handlebar = true;
        source = 'lenker';
        // Lenkerstange zwischen den Haenden (im Raum des Rigs)
        const d = new THREE.Vector3().subVectors(R.position, L.position).applyQuaternion(this.xrParent.quaternion);
        const yaw = Math.atan2(d.z, d.x); // rechte Hand nach hinten -> rechts
        const roll = Math.atan2(-d.y, Math.hypot(d.x, d.z)); // rechte Hand tiefer -> rechts
        // Neutralstellung = Handhaltung beim Zugreifen (so ist "gerade" immer gerade)
        if (!this.barRef) {
          this.barRef = { yaw, roll };
          this.twistRef = R.quaternion.clone();
          this.steerSmooth = 0;
        }
        const dy = yaw - this.barRef.yaw, dr = roll - this.barRef.roll;
        this.barAngle = dy;
        const sens = this.sensitivity;
        // Lenkimpuls (Countersteering): Drehen des Lenkers (±30° = voll), Kippen/Druecken schwaecher
        let raw = (dy / 0.5 + 0.3 * (dr / 0.6)) * sens;
        raw = DZ(clamp(raw, -1, 1), 0.04);
        raw = Math.sign(raw) * Math.abs(raw) ** 1.5; // feinfuehlig um die Mitte
        this.steerSmooth = damp(this.steerSmooth, raw, 14, dt);
        steer = this.steerSmooth;
        // Sehr langsames Nachfuehren der Mitte, wenn kaum gelenkt wird (gegen Drift)
        if (Math.abs(raw) < 0.02) {
          this.barRef.yaw += (yaw - this.barRef.yaw) * Math.min(1, dt * 0.05);
          this.barRef.roll += (roll - this.barRef.roll) * Math.min(1, dt * 0.05);
        }
        // Gasgriff: Drehung der rechten Hand um die Lenkerachse
        const qr = this.twistRef.clone().invert().multiply(R.quaternion);
        const tw = 2 * Math.atan2(qr.x, qr.w);
        this.twist = clamp(DZ(tw / 0.6, 0.08), 0, 1);
        throttle = Math.max(this.twist, trigR);
        brake = trigL;
      } else {
        this.barRef = null;
        this.barAngle = 0;
        const [lx] = this._axes('left');
        const [, ry] = this._axes('right');
        const sx = DZ(lx, 0.1);
        if (L || R) {
          if (Math.abs(sx) > 0 || trigR > 0.02 || trigL > 0.02 || Math.abs(ry) > 0.2) source = 'controller';
          steer = Math.sign(sx) * Math.abs(sx) ** 1.8 * Math.min(1, this.sensitivity);
          throttle = Math.max(trigR, ry < -0.2 ? DZ(-ry, 0.2) : 0);
          brake = Math.max(trigL, ry > 0.2 ? DZ(ry, 0.2) : 0);
        }
      }
      if (this._edge('rA', this._btn('right', 4) > 0.5 && !o.handlebar)) ev.recenter = true;
      if (this._edge('rB', this._btn('right', 5) > 0.5)) ev.respawn = true;
      if (this._edge('lY', this._btn('left', 5) > 0.5)) ev.pause = true;
      if (this._edge('lX', this._btn('left', 4) > 0.5)) ev.recenter = true;
      if (this._edge('lStick', this._btn('left', 3) > 0.5)) ev.recenter = true;
    }

    o.throttle = clamp(throttle, 0, 1);
    o.brake = clamp(brake, 0, 1);
    o.steer = clamp(steer, -1, 1);
    if (source) o.source = source;
    o.ev = ev;
    return o;
  }
}

function makeGlove() {
  const g = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ color: 0x23242a, flatShading: true });
  const acc = new THREE.MeshLambertMaterial({ color: 0xd4202c, flatShading: true });
  const palm = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.1, 0.11), mat);
  palm.position.set(0.0, -0.01, 0.03);
  g.add(palm);
  const fingers = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.04, 0.08), mat);
  fingers.position.set(-0.035, -0.03, -0.01);
  fingers.rotation.y = 0.3;
  g.add(fingers);
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.08, 8).rotateX(Math.PI / 2), acc);
  cuff.position.set(0, -0.01, 0.12);
  g.add(cuff);
  return g;
}
