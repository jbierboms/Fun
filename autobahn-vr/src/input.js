// Eingabe: Tastatur, Gamepad und VR-Controller (Lenker-Modus oder Stick-Modus).
import * as THREE from 'three';
import { clamp, damp } from './util.js';

const DZ = (v, d = 0.12) => (Math.abs(v) < d ? 0 : (v - Math.sign(v) * d) / (1 - d));

export class Input {
  constructor(renderer) {
    this.renderer = renderer;
    this.keys = new Set();
    this.edges = new Set();
    this.out = { throttle: 0, brake: 0, steer: 0, handlebar: false, body: false, bar: 0, barRoll: 0, source: 'keyboard' };
    this.kbSteer = 0;
    this.hands = { left: null, right: null };
    this.prevButtons = {};
    this.twistRef = null;
    this.twist = 0;
    this.barRef = null;
    this.barAngle = 0;
    this.sensitivity = 1;
    this.body = true; // VR: mit dem Koerper lenken statt am Lenker
    this.head = null; this.bodyRef = null; this.bodyLean = 0; // Kopf quer zum Motorrad (m), setzt main.js
    this.manual = false; // Handschaltung: A/X bzw. Stick schalten
    this.menuPrev = {};
    this.lookX = this.lookY = 0; // rechter Stick
    this.padSeen = false;

    addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      if (!this.keys.has(e.code)) this.edges.add(e.code);
      this.keys.add(e.code);
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());

    // VR-Controller
    this.grips = []; this.ctrls = [];
    for (let i = 0; i < 2; i++) {
      const grip = renderer.xr.getControllerGrip(i);
      const ctrl = renderer.xr.getController(i);
      this.ctrls.push(ctrl);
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
    this.xrParent = new THREE.Group();
  }

  // Haende in die Szene der aktuellen Fahrt haengen
  attach(parent) {
    this.xrParent = parent;
    parent.add(...this.grips, ...this.ctrls);
    this.barRef = this.bodyRef = null;
  }

  // Flanken fuer das Menue: Stick (mit Wiederholung), Trigger je Hand, A/X
  menuEdges() {
    const p = this.menuPrev, now = performance.now(), out = { x: 0, y: 0, ok: false, trig: {} };
    let ax = 0, ay = 0;
    const once = (k, on) => { const e = on && !p[k]; p[k] = on; return e; }, pad = this.renderer.xr.isPresenting ? null : this.pad();
    out.back = false;
    if (pad) {
      ax = pad.x || pad.dx; ay = pad.y || pad.dy;
      if (once('pA', pad.a)) out.ok = true;
      if (once('pB', pad.b)) out.back = true;
    }
    if (!this.renderer.xr.isPresenting) {
      const k = (...l) => l.some((c) => this.keys.has(c)) ? 1 : 0;
      ax = ax || k('ArrowRight', 'KeyD') - k('ArrowLeft', 'KeyA'); ay = ay || k('ArrowDown', 'KeyS') - k('ArrowUp', 'KeyW');
      if (once('kE', !!k('Enter', 'Space'))) out.ok = true;
    }
    for (const h of ['left', 'right']) {
      const [x, y] = this._axes(h), t = this._btn(h, 0) > 0.6, a = this._btn(h, 4) > 0.5;
      if (Math.abs(x) > Math.abs(ax)) ax = x; if (Math.abs(y) > Math.abs(ay)) ay = y;
      out.trig[h] = t && !p['t' + h]; p['t' + h] = t;
      if (a && !p['a' + h]) out.ok = true; p['a' + h] = a;
    }
    const dir = Math.abs(ay) > 0.6 && Math.abs(ay) >= Math.abs(ax) ? ['y', Math.sign(ay)] : Math.abs(ax) > 0.6 ? ['x', Math.sign(ax)] : null, k = dir ? dir.join() : '';
    if (k && (k !== p.k || now > p.at)) { out[dir[0]] = dir[1]; p.at = now + (k !== p.k ? 420 : 160); }
    p.k = k;
    return out;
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

  // Controller ausserhalb von VR, auf einen Nenner gebracht. null = keiner angeschlossen.
  // Normale Gamepads, unbekannte Belegungen (gleiche Reihenfolge angenommen) und getrennte VR-Controller.
  pad() {
    const all = [...(navigator.getGamepads?.() || [])].filter((g) => g && g.connected !== false && (g.buttons.length > 3 || g.axes.length > 1));
    if (!all.length) return null;
    const b = (g, i) => { const v = g?.buttons[i]; return v ? Math.max(v.value || 0, v.pressed ? 1 : 0) : 0; }, ax = (g, i) => DZ(g?.axes[i] || 0, 0.1);
    const one = (g, hand) => { const o = g.axes.length >= 4 ? 2 : 0; return hand === 'left'
      ? { x: ax(g, o), y: ax(g, o + 1), lt: b(g, 0), rt: 0, rx: 0, ry: 0, x_: b(g, 4), y_: b(g, 5), start: b(g, 3) }
      : { x: 0, y: 0, lt: 0, rt: b(g, 0), rx: ax(g, o), ry: ax(g, o + 1), a: b(g, 4), b: b(g, 5), rb: b(g, 3) }; };
    const list = all.map((g) => {
      const hand = g.hand || (g.mapping === 'xr-standard' ? (/left/i.test(g.id) ? 'left' : 'right') : '');
      if (hand) return one(g, hand);
      return { x: ax(g, 0), y: ax(g, 1), rx: ax(g, 2), ry: ax(g, 3), lt: b(g, 6), rt: b(g, 7), a: b(g, 0), b: b(g, 1), x_: b(g, 2), y_: b(g, 3), lb: b(g, 4), rb: b(g, 5), sel: b(g, 8), start: b(g, 9), dx: b(g, 15) - b(g, 14), dy: b(g, 13) - b(g, 12) };
    });
    const m = { gp: all.find((g) => g.vibrationActuator) || all[0] }, big = (k) => list.reduce((v, o) => (Math.abs(o[k] || 0) > Math.abs(v) ? o[k] : v), 0);
    for (const k of ['x', 'y', 'rx', 'ry', 'lt', 'rt', 'dx', 'dy']) m[k] = big(k);
    for (const k of ['a', 'b', 'x_', 'y_', 'lb', 'rb', 'sel', 'start']) m[k] = big(k) > 0.5;
    return m;
  }

  pulse(hand, intensity, ms) {
    if (!this.renderer.xr.isPresenting) {
      if (this.out.source === 'gamepad') try { this.pad()?.gp.vibrationActuator?.playEffect('dual-rumble', { duration: ms, strongMagnitude: Math.min(1, intensity), weakMagnitude: Math.min(1, intensity * 0.6) })?.catch?.(() => {}); } catch { /* egal */ }
      return;
    }
    const hands = hand === 'both' ? ['left', 'right'] : [hand];
    for (const h of hands) {
      const act = this.hands[h]?.userData.source?.gamepad?.hapticActuators?.[0];
      try { act?.pulse?.(intensity, ms); } catch { /* egal */ }
    }
  }

  update(dt, speed = 0) {
    const o = this.out;
    const k = this.keys;
    const xr = this.renderer.xr.isPresenting;
    const ev = { respawn: false, recenter: false, camera: false, pause: false, menu: false, mute: false, help: false, vrMenu: false, navi: false, shift: 0 };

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
    if (this.edges.has('KeyN')) ev.navi = true;
    if (this.edges.has('KeyE')) ev.shift = 1;
    if (this.edges.has('KeyQ')) ev.shift = -1;
    this.edges.clear();

    // --- Controller ohne VR ---
    const p = xr ? null : this.pad();
    this.lookX = p?.rx || 0; this.lookY = p?.ry || 0;
    if (p) {
      const x = p.x || p.dx, gas = Math.max(p.rt, p.a ? 1 : 0), stop = Math.max(p.lt, p.b ? 1 : 0);
      if (x || gas > 0.02 || stop > 0.02) {
        source = 'gamepad'; this.padSeen = true;
        if (x) steer = Math.sign(x) * Math.abs(x) ** 1.7;
        throttle = Math.max(throttle, gas); brake = Math.max(brake, stop);
      }
      if (this._edge('gpY', p.y_)) ev.camera = true;
      if (this._edge('gpX', p.x_)) ev.respawn = true;
      if (this._edge('gpRB', p.rb)) ev.shift = 1;
      if (this._edge('gpLB', p.lb)) ev.shift = -1;
      if (this._edge('gpS', p.start || p.sel)) ev.vrMenu = true;
    }

    // --- VR ---
    o.handlebar = o.body = false;
    let held = false;
    if (xr) {
      const L = this.hands.left, R = this.hands.right;
      const gripL = this._btn('left', 1), gripR = this._btn('right', 1);
      const trigL = this._btn('left', 0), trigR = this._btn('right', 0);
      if (L && R && gripL > 0.5 && gripR > 0.5) {
        held = true; o.handlebar = !this.body;
        source = 'lenker';
        // Lenkerstange zwischen den Haenden (im Raum des Rigs)
        const d = new THREE.Vector3().subVectors(R.position, L.position).applyQuaternion(this.xrParent.quaternion);
        const yaw = Math.atan2(d.z, d.x); // rechte Hand nach hinten -> rechts
        const roll = Math.atan2(-d.y, Math.hypot(d.x, d.z)); // rechte Hand tiefer -> rechts
        // Neutralstellung = Handhaltung beim Zugreifen (so ist "gerade" immer gerade)
        if (!this.barRef) {
          this.barRef = { yaw, roll };
          this.twistRef = R.quaternion.clone();
          o.bar = o.barRoll = 0;
        }
        const dy = yaw - this.barRef.yaw, dr = roll - this.barRef.roll;
        this.barAngle = dy;
        // Rohe Winkel; was sie bewirken (Fahrrad oder Gegenlenken), entscheidet dynamics.js je nach Tempo
        const raw = DZ(dy, 0.012);
        o.bar = damp(o.bar, clamp(raw * this.sensitivity, -0.9, 0.9), 22, dt);
        o.barRoll = damp(o.barRoll, clamp(DZ(dr, 0.03) * this.sensitivity, -0.9, 0.9), 10, dt);
        // Sehr langsames Nachfuehren der Mitte, wenn kaum gelenkt wird (gegen Drift)
        if (Math.abs(dy) < 0.02) {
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
      if (this.body && this.head != null) {
        // Sitzmitte: beim Zentrieren gemerkt, im Stand langsam nachgefuehrt
        if (this.bodyRef == null) { this.bodyRef = this.head; this.bodyLean = 0; }
        if (Math.abs(speed) < 0.3 && throttle < 0.05) this.bodyRef = damp(this.bodyRef, this.head, 0.8, dt);
        this.bodyLean = damp(this.bodyLean, bodySteer(this.head - this.bodyRef, this.sensitivity), 12, dt);
        const [lx] = this._axes('left');
        if (Math.abs(lx) < 0.25 || held) { steer = this.bodyLean; o.body = true; } // Stick geht weiterhin vor
      }
      const rA = this._edge('rA', this._btn('right', 4) > 0.5), lX = this._edge('lX', this._btn('left', 4) > 0.5);
      if (this.manual) {
        if (rA) ev.shift = 1;
        if (lX) ev.shift = -1;
        // Am Lenker geht auch der Stick: hoch / runter
        const sy = held ? [this._axes('left')[1], this._axes('right')[1]].reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a)) : 0;
        if (this._edge('sUp', sy < -0.6)) ev.shift = 1;
        if (this._edge('sDn', sy > 0.6)) ev.shift = -1;
      } else if ((rA && !held) || lX) ev.recenter = true;
      if (this._edge('rB', this._btn('right', 5) > 0.5)) ev.respawn = true;
      // Menue: Y, Stick-Klick oder eine zusaetzliche Taste (Controller belegen das unterschiedlich)
      const extra = (h) => { const b = this.hands[h]?.userData.source?.gamepad?.buttons; if (!b) return false; for (let i = 6; i < b.length; i++) if (b[i].pressed) return true; return false; };
      if (this._edge('menu', this._btn('left', 5) > 0.5 || this._btn('left', 3) > 0.5 || this._btn('right', 3) > 0.5 || extra('left') || extra('right'))) ev.vrMenu = true;
    }

    o.throttle = clamp(throttle, 0, 1);
    o.brake = clamp(brake, 0, 1);
    o.steer = clamp(steer, -1, 1);
    if (source) o.source = source;
    o.ev = ev;
    return o;
  }
}

// Oberkoerper zur Seite (m, rechts +) -> Lenkung -1..1. Kleine Bewegungen zaehlen nicht, 26 cm sind volle Schraeglage.
export function bodySteer(x, sens = 1) {
  const u = clamp((Math.abs(x) - 0.02) / (0.24 / sens), 0, 1);
  return Math.sign(x) * u ** 1.4;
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
