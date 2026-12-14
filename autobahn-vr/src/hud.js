// Cockpit-Display, Meldungstafel und Komfort-Vignette.
import * as THREE from 'three';
import { formatTime } from './util.js';

function canvasPlane(w, h, cw, ch, opts = {}) {
  const c = document.createElement('canvas');
  c.width = cw; c.height = ch;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, fog: false, toneMapped: false, ...opts });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  return { c, ctx: c.getContext('2d'), tex, mesh };
}

export class Hud {
  constructor(bikeModel, rig, camera) {
    // Tacho
    this.dash = canvasPlane(0.25, 0.125, 512, 256);
    this.dash.mesh.position.set(0, 0.0, 0);
    bikeModel.userData.dashAnchor.add(this.dash.mesh);
    this.lastDash = 0;
    // Meldungen (horizontstabil vor dem Fahrer)
    this.board = canvasPlane(3.2, 0.8, 1024, 256, { depthTest: false, depthWrite: false });
    this.board.mesh.position.set(0, 1.75, -7);
    this.board.mesh.renderOrder = 999;
    this.board.mesh.visible = false;
    rig.add(this.board.mesh);
    this.msgUntil = 0;
    // Vignette
    const vmat = new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, fog: false,
      uniforms: { uS: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform float uS; varying vec2 vUv;
void main(){ float r = length(vUv - 0.5) * 2.0; float inner = mix(1.3, 0.45, uS); float a = smoothstep(inner, inner + 0.35, r) * min(1.0, uS * 1.6); gl_FragColor = vec4(0.0, 0.0, 0.0, a); }`,
    });
    this.vignette = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.7), vmat);
    this.vignette.position.set(0, 0, -0.16);
    this.vignette.renderOrder = 1000;
    this.vignette.frustumCulled = false;
    camera.add(this.vignette);
    this.vig = 0;
    this.el = document.getElementById('hud');
  }

  message(text, sub = '', secs = 2.5, color = '#ffffff') {
    const { ctx, c, tex, mesh } = this.board;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = 'rgba(10,10,20,0.55)';
    roundRect(ctx, 40, 20, c.width - 80, c.height - 40, 40); ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = color;
    ctx.font = `bold ${sub ? 92 : 110}px system-ui, sans-serif`;
    ctx.fillText(text, c.width / 2, sub ? 130 : 165);
    if (sub) { ctx.font = '52px system-ui, sans-serif'; ctx.fillStyle = '#ffd9b0'; ctx.fillText(sub, c.width / 2, 205); }
    tex.needsUpdate = true;
    mesh.visible = true;
    this.msgUntil = performance.now() + secs * 1000;
    const m = document.getElementById('msg');
    if (m) { m.innerHTML = `<b style="color:${color}">${text}</b>${sub ? '<br><span>' + sub + '</span>' : ''}`; m.style.opacity = 1; }
  }

  update(dt, s) {
    const now = performance.now();
    if (this.board.mesh.visible && now > this.msgUntil) {
      this.board.mesh.visible = false;
      const m = document.getElementById('msg'); if (m) m.style.opacity = 0;
    }
    // Vignette
    const target = s.vignette * Math.min(1, Math.abs(s.yawRate) * 2.2 + Math.max(0, s.accel) * 0.02);
    this.vig += (target - this.vig) * Math.min(1, dt * 6);
    this.vignette.material.uniforms.uS.value = this.vig;
    this.vignette.visible = s.xr && this.vig > 0.01;

    if (now - this.lastDash < 90) return;
    this.lastDash = now;
    const { ctx, c, tex } = this.dash;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = 'rgba(8,10,16,0.92)';
    roundRect(ctx, 4, 4, c.width - 8, c.height - 8, 36); ctx.fill();
    // Drehzahlband
    const f = Math.min(1, s.rpm / 13000);
    const grd = ctx.createLinearGradient(30, 0, 482, 0);
    grd.addColorStop(0, '#3fd0ff'); grd.addColorStop(0.7, '#ffcc33'); grd.addColorStop(1, '#ff3344');
    ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(30, 24, 452, 22);
    ctx.fillStyle = grd; ctx.fillRect(30, 24, 452 * f, 22);
    ctx.textAlign = 'right'; ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 120px system-ui, sans-serif';
    ctx.fillText(Math.round(s.kmh), 330, 160);
    ctx.textAlign = 'left'; ctx.font = '30px system-ui, sans-serif'; ctx.fillStyle = '#9fb3c8';
    ctx.fillText('km/h', 340, 160);
    ctx.font = 'bold 64px system-ui, sans-serif'; ctx.fillStyle = '#ffcc33';
    ctx.fillText(s.gear, 430, 120);
    ctx.font = '30px system-ui, sans-serif'; ctx.fillStyle = '#d8e4f0';
    ctx.textAlign = 'left';
    if (s.road) ctx.fillText(s.road, 34, 222);
    if (s.lean != null) {
      const ld = Math.round(Math.abs(s.lean) * 57.3);
      ctx.font = 'bold 30px system-ui, sans-serif';
      ctx.fillStyle = ld > 48 ? '#ff6060' : ld > 35 ? '#ffcc33' : '#9fe0ff';
      ctx.fillText((s.lean < -0.01 ? '◀ ' : s.lean > 0.01 ? '▶ ' : '') + ld + '°', 34, 100);
    }
    ctx.textAlign = 'right';
    if (s.raceTime != null) {
      ctx.fillStyle = '#ffffff'; ctx.font = 'bold 34px system-ui, sans-serif';
      ctx.fillText(formatTime(s.raceTime), 480, 222);
      if (s.cp) { ctx.font = '24px system-ui, sans-serif'; ctx.fillStyle = '#9fb3c8'; ctx.fillText(s.cp, 480, 186); }
    } else if (s.offroad) {
      ctx.fillStyle = '#ffb060'; ctx.fillText('Gelände', 480, 222);
    }
    tex.needsUpdate = true;

    if (this.el) {
      this.el.innerHTML = `<div class="spd">${Math.round(s.kmh)}<small> km/h</small></div>` +
        `<div class="sub">Schräglage ${Math.round(Math.abs(s.lean || 0) * 57.3)}° · Gang ${s.gear}${s.road ? ' · ' + s.road : ''}${s.offroad ? ' · Gelände' : ''}</div>` +
        (s.raceTime != null ? `<div class="race">${formatTime(s.raceTime)} <small>${s.cp || ''}</small></div>` : '');
    }
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
