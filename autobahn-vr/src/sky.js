// Himmel, Licht, Nebel und Tageszeit-Paletten.
import * as THREE from 'three';
import { installStyle } from './style.js';

// sun: Richtung · hazeSun: Dunstfarbe zur Sonne hin · haze: Sichtweite-Skala (m) · hemiSky = Schattenfarbe
export const PALETTES = {
  tag: {
    label: 'Tag', zenith: 0x2f74c8, mid: 0x7fb4de, horizon: 0xc3dbe6, hazeSun: 0xf4e6cc, haze: 1500, sun: [0.62, 0.62, -0.5], sunColor: 0xffe9c4, sunI: 3.6,
    hemiSky: 0xb2c9ea, hemiGround: 0x757250, hemiI: 1.35, glow: 0, stars: 0, headlight: 0, sunSize: 0.9994, cloud: 0xffffff, cloudGlow: 0x7f90ac, exposure: 1.0, env: 0.8,
  },
  abend: {
    label: 'Abendrot', zenith: 0x2c3f78, mid: 0x9b86a8, horizon: 0xe2b09a, hazeSun: 0xffc67c, haze: 1150, sun: [-0.72, 0.25, -0.62], sunColor: 0xffa85e, sunI: 4.2,
    hemiSky: 0x7c90cc, hemiGround: 0x6a4a48, hemiI: 1.35, glow: 0.1, stars: 0, headlight: 6, sunSize: 0.9988, cloud: 0xffd2b8, cloudGlow: 0x7a5578, exposure: 1.1, env: 0.85,
  },
  nacht: {
    label: 'Nacht', zenith: 0x050a1c, mid: 0x0f1a3a, horizon: 0x1d2c50, hazeSun: 0x3a4d78, haze: 950, sun: [0.45, 0.5, -0.6], sunColor: 0x9db8f0, sunI: 1.1,
    hemiSky: 0x3a5090, hemiGround: 0x10121c, hemiI: 0.75, glow: 0.8, stars: 1, headlight: 70, sunSize: 0.9996, cloud: 0x2c3658, cloudGlow: 0x101830, exposure: 1.25, env: 0.7,
  },
};

export class Sky {
  constructor(scene) {
    this.scene = scene;
    this.uniforms = {
      uZenith: { value: new THREE.Color() },
      uMid: { value: new THREE.Color() },
      uSunDir: { value: new THREE.Vector3() },
      uSunColor: { value: new THREE.Color() },
      uStars: { value: 0 },
      uSunSize: { value: 0.999 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `varying vec3 vDir;
void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w * 0.9999; }`,
      fragmentShader: `uniform vec3 uZenith, uSunDir, uSunColor; uniform float uStars, uSunSize; uniform vec3 uMid; varying vec3 vDir;
#include <haze>
float h3(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719))) * 43758.5453); }
void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 hz = hazeColor(d);
  float up = clamp(h, 0.0, 1.0);
  vec3 col = mix(hz, uMid, smoothstep(0.0, 0.26, up));
  col = mix(col, uZenith, smoothstep(0.12, 0.85, up));
  float sd = dot(d, normalize(uSunDir));
  col += uSunColor * (pow(max(sd, 0.0), 10.0) * 0.16 + pow(max(sd, 0.0), 90.0) * 0.4);
  col = mix(col, uSunColor * 1.6 + vec3(0.3), smoothstep(uSunSize, uSunSize + 0.0004, sd));
  if (uStars > 0.0 && h > 0.0) {
    vec3 g = floor(d * 420.0);
    float s = step(0.9975, h3(g)) * smoothstep(0.0, 0.25, h);
    col += vec3(s) * uStars * 0.9;
  }
  if (h < 0.0) col = mix(hz, hz * 0.6, clamp(-h * 5.0, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(5000, 32, 16), mat);
    this.mesh.renderOrder = -10;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);

    this.hemi = new THREE.HemisphereLight();
    this.sunLight = new THREE.DirectionalLight();
    scene.add(this.hemi, this.sunLight, this.sunLight.target);
    scene.fog = new THREE.Fog(0xffffff, 200, 2500);
  }

  apply(name, q, extra = {}) {
    const p = PALETTES[name] || PALETTES.abend;
    this.palette = p;
    installStyle(p, q);
    const u = this.uniforms;
    u.uZenith.value.set(p.zenith);
    u.uMid.value.set(p.mid);
    u.uSunDir.value.set(...p.sun).normalize();
    u.uSunColor.value.set(p.sunColor);
    u.uStars.value = p.stars;
    u.uSunSize.value = p.sunSize;
    this.hemi.color.set(p.hemiSky);
    this.hemi.groundColor.set(p.hemiGround);
    this.hemi.intensity = p.hemiI;
    this.sunLight.color.set(p.sunColor);
    this.sunLight.intensity = p.sunI;
    this.scene.fog.color.set(p.horizon);
    this.scene.background = new THREE.Color(p.horizon);
    if (extra.roadMat) extra.roadMat.userData.uniforms.uGlow.value = p.glow;
    return p;
  }

  // size: Kantenlaenge der Schattenkarte, 0 = aus
  enableShadows(size) {
    const l = this.sunLight, d = this.uniforms.uSunDir.value;
    l.castShadow = size > 0;
    if (!size) return;
    const R = (this.R = 78), H = (this.H = R * d.y + 26); // flach stehende Sonne -> flacher Ausschnitt
    l.shadow.mapSize.set(size, size);
    Object.assign(l.shadow.camera, { left: -R, right: R, top: H, bottom: -H, near: 1, far: 900 });
    l.shadow.bias = -0.0004; l.shadow.normalBias = 0.05; l.shadow.radius = 1.6;
    l.shadow.camera.updateProjectionMatrix();
    this.right = new THREE.Vector3(0, 1, 0).cross(d).normalize();
    this.up = d.clone().cross(this.right).normalize();
    this.texel = [(2 * R) / size, (2 * H) / size];
  }

  // fwd: Blickrichtung; der Schattenbereich liegt groesstenteils vor dem Fahrer
  follow(pos, fwd = null) {
    this.mesh.position.copy(pos);
    const d = this.uniforms.uSunDir.value, t = this.sunLight.target.position.copy(pos);
    if (this.right) {
      if (fwd) t.addScaledVector(fwd, 46);
      // auf Texel einrasten, sonst flimmern die Schattenkanten
      const a = t.dot(this.right), b = t.dot(this.up);
      t.addScaledVector(this.right, Math.round(a / this.texel[0]) * this.texel[0] - a);
      t.addScaledVector(this.up, Math.round(b / this.texel[1]) * this.texel[1] - b);
    }
    this.sunLight.position.copy(t).addScaledVector(d, 450);
  }
}
