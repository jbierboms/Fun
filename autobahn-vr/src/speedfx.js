// Feine Staubfaeden, die am Fahrer vorbeiziehen: ein Drawcall, komplett im Vertex-Shader.
// Gibt dem Auge nahe Bezugspunkte, vor allem auf breiter Fahrbahn ohne Verkehr.
import * as THREE from 'three';
import { clamp } from './util.js';

const N = 170, BOX = new THREE.Vector3(26, 6, 56);

export class SpeedFx {
  constructor(scene, pal) {
    const pos = new Float32Array(N * 6), end = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) {
      const p = [Math.random() * BOX.x, Math.random() * BOX.y, Math.random() * BOX.z];
      pos.set([...p, ...p], i * 6); end[i * 2 + 1] = 1;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    this.u = { uPos: { value: new THREE.Vector3() }, uOff: { value: new THREE.Vector3() }, uVel: { value: new THREE.Vector3() }, uBox: { value: BOX }, uA: { value: 0 }, uCol: { value: new THREE.Color(pal.stars ? 0x8fa4d8 : 0xfff6e6) } };
    this.mesh = new THREE.LineSegments(g, new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false,
      vertexShader: `attribute float aEnd; uniform vec3 uPos, uOff, uVel, uBox; varying float vA;
void main(){ vec3 r = mod(position - uOff, uBox) - vec3(uBox.x * 0.5, 0.0, uBox.z * 0.5);
  float d = length(r.xz); // nicht direkt vor dem Gesicht, zum Rand hin ausblenden
  vA = smoothstep(1.6, 4.0, d) * (1.0 - smoothstep(16.0, 26.0, d)) * (1.0 - aEnd) * smoothstep(0.0, 0.4, r.y) * (1.0 - smoothstep(4.5, 6.0, r.y));
  gl_Position = projectionMatrix * viewMatrix * vec4(uPos + r + uVel * 0.02 * aEnd, 1.0); }`,
      fragmentShader: `uniform float uA; uniform vec3 uCol; varying float vA; void main(){ gl_FragColor = vec4(uCol, vA * uA);
#include <colorspace_fragment>
}`,
    }));
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  update(bike) {
    const p = bike.pos, m = (v, b) => ((v % b) + b) % b;
    this.u.uPos.value.copy(p);
    this.u.uOff.value.set(m(p.x, BOX.x), m(p.y, BOX.y), m(p.z, BOX.z));
    this.u.uVel.value.copy(bike.forward).multiplyScalar(bike.speed);
    this.u.uA.value = 0.5 * clamp((bike.speed - 14) / 40, 0, 1);
    this.mesh.visible = this.u.uA.value > 0 && !bike.surf?.road.tunnel;
  }
}
