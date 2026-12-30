// Motorrad: Modell + Arcade-Fahrphysik.
import * as THREE from 'three';
import { clamp, damp, lerp, wrapAngle, segProject } from './util.js';
import { hwAt } from './lanes.js';
import { barSteer, gripLat, lateral, leanFor, nextSteerMode, riderControl, stepLean, WB } from './dynamics.js';
import { SPECS } from './specs.js';
import { coast, Gearbox } from './gearbox.js';

const G = 9.81;
const REVERSE = 1.7; // m/s rueckwaerts, gut 6 km/h
const ROLL = 0.35; // Rollwiderstand (m/s^2)
const SUSP = 9; // Eigenfrequenz der Federung (rad/s)

export class Bike {
  constructor(world, model, { manual = false } = {}) {
    this.world = world;
    this.model = model;
    this.spec = SPECS[model.userData.type] || SPECS.sport;
    this.hold = 0; // s, wie lange im Stand schon gebremst wird
    this.box = new Gearbox(this.spec, manual);
    this.pos = new THREE.Vector3();
    this.yaw = 0;
    this.speed = 0;
    this.lean = 0;
    this.pitch = 0;
    this.vy = 0;
    this.grade = 0;
    this.air = false;
    this.surf = null;
    this.offroad = false;
    this.steerVis = 0;
    this.yawRate = 0;
    this.events = [];
    this.shake = 0;
    this.frozen = false;
    this.ls = { lean: 0, rate: 0, delta: 0, yawRate: 0 };
    this.steerAngle = 0;
    this.thr = 0;
    this.cs = 0; // VR-Lenker: 0 = wie Fahrrad, 1 = Gegenlenken
    this.leanCmd = 0;
    this.autoGear = 0; // Gang der Automatik (audio.js), 0 = aus dem Tempo schaetzen
    this.aLat = 0;
  }

  get forward() { return new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }
  get kmh() { return Math.abs(this.speed) * 3.6; }
  get reverse() { return this.speed < -0.05; }

  placeAt(x, y, z, yaw) {
    this.pos.set(x, y, z);
    this.yaw = yaw;
    this.speed = 0; this.lean = 0; this.vy = 0; this.air = false; this.grade = 0; this.pitch = 0;
    this.ls = { lean: 0, rate: 0, delta: 0, yawRate: 0 };
    this.thr = 0; this.cs = 0; this.leanCmd = 0; this.box.gear = 1;
    this.surf = this.world.network.surface(x, z, y + 0.5);
  }

  _ground(x, z, y) {
    if (this.world.streets) {
      const c = this.world.network.blend(x, z, y, null, this.surf?.road);
      if (c && c.out <= 0.15) return { h: c.h, surf: c };
      const g = this.world.terrain.ground(x, z).h;
      // neben dem Gehweg sanft aufs Gelaende auslaufen statt ueber eine Kante
      if (c && c.out < 3) { const t = (c.out - 0.15) / 2.85; return { h: lerp(c.h, g, t * t * (3 - 2 * t)), surf: null }; }
      return { h: g, surf: null };
    }
    const s = this.world.network.surface(x, z, y, 0.15, this.surf?.road);
    if (s) return { h: s.h, surf: s };
    return { h: this.world.terrain.ground(x, z).h, surf: null };
  }

  shift(d) {
    const r = this.box.shift(d, this.speed);
    if (r) this.events.push(r);
  }

  crash(strength = 1) {
    this.speed *= 0.35;
    this.shake = 0.6 * strength;
    this.events.push('crash');
  }

  update(dt, inp) {
    const net = this.world.network;
    let v = this.speed;
    const off = this.offroad && !this.air;
    const { acc, power, vmax } = this.spec;
    // Gasannahme mit etwas Verzoegerung, Gaswegnahme schneller
    const want = this.frozen ? 0 : inp.throttle;
    const thr = (this.thr = damp(this.thr, want, want > this.thr ? 4.5 : 10, dt));
    // Unten begrenzt die Haftung, oben die Leistung; Luftwiderstand passend zur Hoechstgeschwindigkeit
    const man = this.box.manual;
    const pull = man ? this.box.thrust(v, thr, dt) : thr * Math.min(acc, power / Math.max(v, 1));
    let a = off ? Math.min(pull, thr * acc) * Math.max(0, 1 - (v / 24) ** 2) : pull - ((power / vmax - ROLL) / vmax ** 2) * v * v;
    a -= inp.brake * this.spec.brake;
    // Rollwiderstand, Kurvenwiderstand der Reifen, Motorbremse (bei Handschaltung in thrust() enthalten)
    a -= ROLL + 0.04 * Math.abs(this.aLat);
    if (!man && !off) {
      let g = this.autoGear; if (!g) for (g = 1; g < this.box.top && v > this.spec.gears[g] * 0.55;) g++;
      a -= coast(thr) * this.box.drag(v, g);
    }
    if (off) a -= 1.5 + 0.004 * v * v;
    if (this.frozen) a = -12;
    if (this.air) a = -0.002 * v * v;
    // Im Stand weiter bremsen = langsam rueckwaerts rollen (negatives Tempo)
    this.hold = v < 0.05 && inp.brake > 0.25 && inp.throttle < 0.05 && !this.frozen && !this.air ? this.hold + dt : 0;
    if (v < 0 || this.hold > 0.45) {
      if (this.hold > 0.45) v = Math.max(-REVERSE * clamp(inp.brake * 1.2, 0.4, 1), v - 1.3 * dt);
      else v = Math.min(0, v + (inp.throttle > 0.05 ? 5 : 2.5) * dt);
    } else v = Math.max(0, v + a * dt);
    this.speed = v;

    // Lenken / Schräglage – Einspurmodell mit Countersteering (siehe dynamics.js)
    // Mehr Schraeglage, als die Reifen gerade halten, laesst der Fahrer nicht zu: Bremsen richtet das Motorrad auf
    const tyre = this.spec.tyre, grip = gripLat(tyre, Math.max(inp.brake, a > 0 ? a / (tyre.mu * G) : 0), off);
    const maxLean = Math.min(this.spec.lean * clamp(v / 12, 0.2, 1), leanFor(grip, tyre));
    const steer = inp.steer;
    let yawLow = 0;
    // Ganz langsam begrenzt der Lenkeinschlag die Kurve, die Schraeglage folgt daraus
    const vs = Math.abs(v), low = leanFor((vs * vs * Math.tan(Math.abs(steer) * 0.55)) / WB, tyre);
    let targetLean = Math.sign(steer) * Math.min(Math.abs(steer) * maxLean, low);
    if (inp.handlebar) {
      this.cs = nextSteerMode(this.cs, v, inp.bar, dt);
      const b = barSteer(inp.bar, inp.barRoll, v, this.cs, maxLean, tyre);
      // Je schneller, desto traeger rollt das Bike (Kreiselwirkung der Raeder)
      const roll = lerp(2.0, 0.9, clamp(v / 65, 0, 1)) * dt;
      this.leanCmd += clamp(b.lean - this.leanCmd, -roll, roll);
      targetLean = this.leanCmd; yawLow = b.yaw;
    } else {
      if (inp.body) { // Koerper: das Bike folgt je nach Tempo etwas traeger, wie am Lenker
        const roll = lerp(2.4, 1.1, clamp(v / 65, 0, 1)) * dt;
        targetLean = this.bodyCmd = (this.bodyCmd ?? this.ls.lean) + clamp(targetLean - (this.bodyCmd ?? this.ls.lean), -roll, roll);
      } else this.bodyCmd = null;
      yawLow = v < 1 ? (v * Math.tan(steer * 0.55)) / WB : lateral(targetLean, tyre) / v;
      this.cs = v > 7 ? 1 : 0; this.leanCmd = this.ls.lean;
    }
    // Der "virtuelle Fahrer" erzeugt den Gegenlenk-Impuls, der zur Ziel-Schraeglage fuehrt.
    const u = riderControl(this.ls, targetLean);
    let yawPhys = 0;
    if (!this.air) {
      const hit = stepLean(this.ls, v, u, dt, this.spec.lean + 0.02);
      // Kurve aus Schraeglage, Tempo und Reifen: R = v^2 / a
      this.aLat = clamp(lateral(this.ls.lean, tyre), -grip, grip);
      yawPhys = this.aLat / Math.max(v, 2);
      if (hit && v > 8) {
        this._scrapeT = (this._scrapeT || 0) - dt;
        if (this._scrapeT <= 0) { this.events.push('scrape'); this._scrapeT = 0.25; }
      }
    } else {
      this.ls.rate *= 0.98;
    }
    // Schritttempo: direkt lenken (kein Gegenlenken), Bike bleibt aufrecht
    const s = inp.handlebar ? this.cs : clamp((v - 2) / 6, 0, 1);
    this.lean = this.ls.lean;
    this.steerAngle = lerp(steer * 0.55, this.ls.delta || 0, s);
    let yawRate = lerp(yawLow, yawPhys, s);
    if (this.air) yawRate = this.aLat = 0;
    // yawRate > 0 = Rechtskurve = Gier nimmt ab
    this.yaw = wrapAngle(this.yaw - yawRate * dt);
    this.yawRate = yawRate;
    // sichtbarer Lenkeinschlag (bei Tempo leicht uebertrieben, damit man ihn sieht)
    this.steerVis = damp(this.steerVis, clamp(this.steerAngle * lerp(1, 6, s), -0.6, 0.6), 12, dt);

    // Bewegen
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const px = this.pos.x, pz = this.pos.z, py = this.pos.y;
    let nx = px + fx * v * dt, nz = pz + fz * v * dt;

    // Leitplanken
    const prev = this.surf;
    // Hauswaende und geparkte Autos (Stadt)
    const wall = this.world.city && !this.air && !(prev && Math.abs(prev.lat) < prev.road.hw - 0.5) ? this.world.city.blocked(nx, nz) : null;
    if (wall) {
      let wy = Math.atan2(-wall.tx, -wall.tz);
      if (Math.abs(wrapAngle(wy - this.yaw)) > Math.PI / 2) wy += Math.PI;
      const dy = wrapAngle(wy - this.yaw), hard = Math.abs(Math.sin(dy)), sp = this.speed;
      this.yaw = wrapAngle(this.yaw + dy * 0.7);
      this.speed *= 1 - clamp(hard * 1.4, 0.05, 0.95);
      this.ls.lean *= 0.5; this.ls.rate = 0; this.lean = this.ls.lean;
      nx = px + wall.nx * 0.12; nz = pz + wall.nz * 0.12; // zurueck, leicht von der Wand weg
      if (sp > 1.5) this.events.push(hard * sp > 7 ? 'crash' : hard > 0.15 ? 'bump' : 'scrape');
    }
    let g = this._ground(nx, nz, py + 0.3);
    if (prev && !g.surf && !this.air) {
      const r = prev.road;
      let best = null;
      for (let i = Math.max(0, prev.i - 4); i < Math.min(r.n - 1, prev.i + 5); i++) {
        const p = segProject(nx, nz, r.x[i], r.z[i], r.x[i + 1], r.z[i + 1]);
        if (!best || p.d2 < best.d2) best = { ...p, i };
      }
      if (best && Math.abs(best.lat) > hwAt(r, best.i, best.t) - 0.2) {
        const side = best.lat > 0 ? r.guardR : r.guardL;
        const gi = best.t > 0.5 ? best.i + 1 : best.i;
        if (side[gi]) {
          const pt = net.pointAt(r, best.i, best.t, Math.sign(best.lat) * (hwAt(r, best.i, best.t) - 0.4));
          nx = pt.x; nz = pt.z;
          let ry = Math.atan2(-pt.tx, -pt.tz);
          if (Math.abs(wrapAngle(ry - this.yaw)) > Math.PI / 2) ry = wrapAngle(ry + Math.PI);
          const hit = Math.abs(Math.sin(wrapAngle(ry - this.yaw)));
          this.yaw = wrapAngle(lerp(this.yaw, this.yaw + wrapAngle(ry - this.yaw), 0.8));
          this.speed *= 1 - clamp(hit * 1.5, 0.03, 0.5);
          this.ls.lean *= 0.5; this.ls.rate = 0; this.lean = this.ls.lean;
          this.events.push(hit > 0.15 ? 'bump' : 'scrape');
          g = this._ground(nx, nz, py + 0.3);
        }
      }
    }

    this.pos.x = nx; this.pos.z = nz;
    this.surf = g.surf;
    this.offroad = !g.surf;
    const gh = g.h;

    // Steigung in Fahrtrichtung
    let grade;
    if (this.world.streets) {
      const e = 1.2, f = this._ground(nx + fx * e, nz + fz * e, py + 0.3).h, b = this._ground(nx - fx * e, nz - fz * e, py + 0.3).h;
      grade = clamp((f - b) / (2 * e), -0.5, 0.5);
    } else if (g.surf) {
      const r = g.surf.road, i = g.surf.i;
      grade = net.gradeAt(r, i, g.surf.t) * (fx * r.tx[i] + fz * r.tz[i]);
    } else {
      const f = this._ground(nx + fx * 4, nz + fz * 4, py + 0.5).h;
      const b = this._ground(nx - fx * 4, nz - fz * 4, py + 0.5).h;
      grade = clamp((f - b) / 8, -0.5, 0.5);
    }
    this.grade = damp(this.grade, grade, g.surf ? 14 : 6, dt);

    // Federung: kritisch gedaempft, mit der Steigung vorgesteuert (kein Nachhinken am Hang)
    if (!this.air && gh < py - 1.2 && v > 8) this.air = true;
    if (!this.air) {
      const w = SUSP, vg = v * this.grade;
      const e = py + vg * dt - gh, ev = this.vy - vg;
      const k = Math.exp(-w * dt), c = ev + w * e;
      const e1 = clamp((e + c * dt) * k, -0.3, 1.2);
      this.pos.y = gh + e1;
      this.vy = vg + (ev - w * c * dt) * k;
    } else {
      this.vy -= G * dt;
      this.pos.y += this.vy * dt;
      if (this.pos.y <= gh) {
        this.pos.y = gh;
        if (this.vy < -7) this.events.push('land');
        this.air = false;
        this.vy *= 0.2;
      }
    }

    // Nickwinkel
    if (!this.air) this.pitch = damp(this.pitch, clamp(Math.atan(this.grade), -0.35, 0.35), 6, dt);
    this.shake = Math.max(0, this.shake - dt);

    // Modell
    const m = this.model;
    m.position.copy(this.pos);
    m.rotation.set(this.pitch, this.yaw, -this.lean, 'YXZ');
    m.userData.bars.rotation.y = -this.steerVis;
    for (const { w, R } of m.userData.wheels) w.rotation.x = (w.rotation.x - (v / R) * dt) % (Math.PI * 2);
  }
}
