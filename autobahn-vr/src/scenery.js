// Atmosphaere: Wolken und Bergsilhouetten am Horizont.
import * as THREE from 'three';
import { fbm, rng } from './util.js';

function cloudGeometry() {
  const parts = [];
  const r = rng(7);
  for (let i = 0; i < 7; i++) {
    const g = new THREE.IcosahedronGeometry(1, 1);
    const s = 0.6 + r() * 0.6;
    g.scale(s * 1.4, s * 0.6, s * 1.2);
    g.translate((r() - 0.5) * 3.2, (r() - 0.3) * 0.5, (r() - 0.5) * 1.6);
    parts.push(g.toNonIndexed());
  }
  let n = 0;
  for (const g of parts) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3);
  let o = 0;
  for (const g of parts) { pos.set(g.attributes.position.array, o); o += g.attributes.position.array.length; }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.computeVertexNormals();
  return out;
}

export class Scenery {
  constructor(scene, base) {
    this.scene = scene;
    // Wolken
    const N = 36;
    this.clouds = [];
    const r = rng(42);
    for (let i = 0; i < N; i++) {
      this.clouds.push({ x: (r() - 0.5) * 10000, z: (r() - 0.5) * 10000, y: 900 + r() * 500, s: 60 + r() * 90, yaw: r() * 6 });
    }
    this.cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true, fog: false, emissive: 0x000000 });
    this.cloudMesh = new THREE.InstancedMesh(cloudGeometry(), this.cloudMat, N);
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
        uniforms: { uLow: { value: new THREE.Color() }, uHigh: { value: new THREE.Color() } },
        vertexShader: 'attribute float t; varying float vT; void main(){ vT = t; vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); p.z = p.w * 0.9998; gl_Position = p; }',
        fragmentShader: 'uniform vec3 uLow, uHigh; varying float vT; void main(){ gl_FragColor = vec4(mix(uLow, uHigh, vT), 1.0);\n#include <colorspace_fragment>\n}',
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
    const hz = new THREE.Color(p.horizon), zn = new THREE.Color(p.zenith);
    for (const m of this.ranges) {
      const f = m.userData.layer ? 0.18 : 0.32;
      // naeher = dunkler, Spitzen leicht heller (Dunst)
      m.material.uniforms.uLow.value.copy(hz);
      m.material.uniforms.uHigh.value.copy(hz).lerp(zn, f).multiplyScalar(m.userData.layer ? 0.92 : 0.8);
    }
    this.cloudMat.color.set(p.cloud ?? 0xffffff);
    this.cloudMat.emissive.set(p.cloudGlow ?? 0x000000);
    this.cloudMesh.visible = p.clouds !== 0;
  }

  update(dt, pos) {
    for (const m of this.ranges) m.position.set(pos.x, pos.y - 40, pos.z);
    const W = 10000, H = W / 2;
    this.clouds.forEach((c, i) => {
      c.x += dt * 6;
      let dx = c.x - pos.x, dz = c.z - pos.z;
      if (dx > H) c.x -= W; else if (dx < -H) c.x += W;
      if (dz > H) c.z -= W; else if (dz < -H) c.z += W;
      this._q.setFromEuler(this._e.set(0, c.yaw, 0));
      this._m.compose(this._p.set(c.x, pos.y + c.y, c.z), this._q, this._s.set(c.s, c.s, c.s));
      this.cloudMesh.setMatrixAt(i, this._m);
    });
    this.cloudMesh.instanceMatrix.needsUpdate = true;
  }
}
