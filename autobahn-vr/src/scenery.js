// Atmosphaere: Wolken und Bergsilhouetten am Horizont.
import * as THREE from 'three';
import { fbm, rng } from './util.js';
import { aoShade, colored, mergeColored } from './style.js';

function cloudGeometry(detail) {
  const r = rng(7), parts = [];
  for (let i = 0; i < 9; i++) {
    const u = (i / 8) * 2 - 1, s = (1 - 0.65 * u * u) * (0.85 + r() * 0.4);
    const g = new THREE.IcosahedronGeometry(s, detail), p = g.attributes.position;
    g.translate(u * 2.4, s * 0.45 + (r() - 0.5) * 0.2, (r() - 0.5) * 1.3);
    for (let k = 0; k < p.count; k++) if (p.getY(k) < 0) p.setY(k, p.getY(k) * 0.18); // flache Unterseite
    parts.push(colored(g, aoShade(-0.2, 1.3, 0.72, 1.05)));
  }
  return mergeColored(parts);
}

export class Scenery {
  constructor(scene, base, lite = false) {
    this.scene = scene;
    // Wolken
    const N = 36;
    this.clouds = [];
    const r = rng(42);
    for (let i = 0; i < N; i++) {
      this.clouds.push({ x: (r() - 0.5) * 10000, z: (r() - 0.5) * 10000, y: 900 + r() * 500, s: 60 + r() * 90, yaw: r() * 6 });
    }
    this.cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, flatShading: true, fog: false, emissive: 0x000000 });
    this.cloudMesh = new THREE.InstancedMesh(cloudGeometry(lite ? 1 : 2), this.cloudMat, N);
    this.cloudMesh.frustumCulled = false;
    scene.add(this.cloudMesh);

    // Berge am Horizont (zwei Lagen)
    const alpine = base > 500;
    this.ranges = [];
    for (const [radius, amp, seed, layer] of [[4300, alpine ? 1300 : 260, 3, 0], [5200, alpine ? 1900 : 380, 9, 1]]) {
      const SEG = 160;
      const pos = [], col = [], idx = [];
      for (let k = 0; k <= SEG; k++) {
        const a = (k / SEG) * Math.PI * 2;
        const ca = Math.cos(a), sa = Math.sin(a);
        let h = fbm(ca * 2.2 + seed, sa * 2.2 - seed, 5);
        h = Math.max(0, h - 0.35) / 0.65;
        h = amp * (0.15 + h * h * (alpine ? 1.2 : 1.0));
        // grobe Kanten
        h *= 0.85 + 0.3 * fbm(ca * 14 + seed, sa * 14, 2);
        pos.push(ca * radius, -300, sa * radius, ca * radius, h, sa * radius);
        col.push(0, 0, 0, 1, 1, 1);
        if (k < SEG) { const b = k * 2; idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('t', new THREE.Float32BufferAttribute(col.filter((_, i) => i % 3 === 0), 1));
      g.setIndex(idx);
      const mat = new THREE.ShaderMaterial({
        fog: false, depthWrite: false, side: THREE.DoubleSide,
        uniforms: { uF: { value: 0 }, uHigh: { value: new THREE.Color() } },
        vertexShader: 'attribute float t; varying float vT; varying vec3 vD; void main(){ vT = t; vD = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); p.z = p.w * 0.9998; gl_Position = p; }',
        fragmentShader: 'uniform vec3 uHigh; uniform float uF; varying float vT; varying vec3 vD;\n#include <haze>\nvoid main(){ vec3 hz = hazeColor(vD); gl_FragColor = vec4(mix(hz, uHigh, smoothstep(0.3, 1.0, vT) * uF), 1.0);\n#include <colorspace_fragment>\n}',
      });
      const m = new THREE.Mesh(g, mat);
      m.frustumCulled = false;
      m.renderOrder = -9 + layer * -0.5;
      m.userData.layer = layer;
      scene.add(m);
      this.ranges.push(m);
    }
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._e = new THREE.Euler(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3();
  }

  apply(p) {
    for (const m of this.ranges) {
      const far = m.userData.layer;
      m.material.uniforms.uHigh.value.set(p.mid).lerp(new THREE.Color(p.zenith), 0.45);
      m.material.uniforms.uF.value = far ? 0.32 : 0.6; // naeher = kraeftiger
    }
    this.cloudMat.color.set(p.cloud ?? 0xffffff);
    this.cloudMat.emissive.set(p.cloudGlow ?? 0x000000);
    this.cloudMesh.visible = p.clouds !== 0;
  }

  update(dt, pos) {
    for (const m of this.ranges) m.position.set(pos.x, pos.y - 40, pos.z);
    // Wolken ziehen als Ganzes; einzeln neu verteilt wird nur jede Sekunde
    const drift = this.cloudMesh.position; drift.x += dt * 6; drift.y = pos.y;
    if ((this.t = (this.t ?? 0) - dt) > 0) return;
    this.t = 1;
    const W = 10000, H = W / 2, dx0 = drift.x; drift.x = 0;
    this.clouds.forEach((c, i) => {
      c.x += dx0;
      let dx = c.x - pos.x, dz = c.z - pos.z;
      if (dx > H) c.x -= W; else if (dx < -H) c.x += W;
      if (dz > H) c.z -= W; else if (dz < -H) c.z += W;
      this._q.setFromEuler(this._e.set(0, c.yaw, 0));
      this._m.compose(this._p.set(c.x, c.y, c.z), this._q, this._s.set(c.s, c.s, c.s));
      this.cloudMesh.setMatrixAt(i, this._m);
    });
    this.cloudMesh.instanceMatrix.needsUpdate = true;
  }
}
