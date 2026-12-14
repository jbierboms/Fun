// Himmel, Licht, Nebel und Tageszeit-Paletten.
import * as THREE from 'three';

export const PALETTES = {
  tag: {
    label: 'Tag', zenith: 0x2f6fc4, horizon: 0xcde2ee, sun: [0.45, 0.62, -0.55], sunColor: 0xfff1dc, sunI: 2.4,
    hemiSky: 0xcfe2ff, hemiGround: 0x5d6e3c, hemiI: 1.3, fogNear: 250, fogFar: 2700, glow: 0, stars: 0, headlight: 0, sunSize: 0.9994, cloud: 0xffffff, cloudGlow: 0x9aa6b8, exposure: 1.0,
  },
  abend: {
    label: 'Abendrot', zenith: 0x231c4a, horizon: 0xff8f5a, sun: [-0.78, 0.09, -0.62], sunColor: 0xffa36a, sunI: 2.2,
    hemiSky: 0x9787c9, hemiGround: 0x4a3328, hemiI: 1.0, fogNear: 200, fogFar: 2500, glow: 0.25, stars: 0, headlight: 20, sunSize: 0.9990, cloud: 0xffc4b0, cloudGlow: 0x8a4858, exposure: 1.1,
  },
  nacht: {
    label: 'Nacht', zenith: 0x02030a, horizon: 0x141c38, sun: [0.35, 0.45, 0.5], sunColor: 0x8ea4d8, sunI: 0.5,
    hemiSky: 0x34467a, hemiGround: 0x0c0c14, hemiI: 0.5, fogNear: 100, fogFar: 1900, glow: 1.0, stars: 1, headlight: 70, sunSize: 0.9996, cloud: 0x2a3150, cloudGlow: 0x151a2c, exposure: 1.2,
  },
};

export class Sky {
  constructor(scene) {
    this.scene = scene;
    this.uniforms = {
      uZenith: { value: new THREE.Color() },
      uHorizon: { value: new THREE.Color() },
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
      fragmentShader: `uniform vec3 uZenith, uHorizon, uSunDir, uSunColor; uniform float uStars, uSunSize; varying vec3 vDir;
float h3(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719))) * 43758.5453); }
void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.45));
  // Streifen-Wolken (stilisiert)
  float band = smoothstep(0.02, 0.0, abs(h - 0.06 - 0.02 * sin(atan(d.x, d.z) * 5.0))) * 0.25;
  band += smoothstep(0.015, 0.0, abs(h - 0.13 - 0.03 * sin(atan(d.x, d.z) * 3.0 + 1.0))) * 0.15;
  col = mix(col, uHorizon * 1.15 + uSunColor * 0.1, band);
  float sd = dot(d, normalize(uSunDir));
  col += uSunColor * (pow(max(sd, 0.0), 8.0) * 0.35 + pow(max(sd, 0.0), 64.0) * 0.4);
  col = mix(col, uSunColor * 1.6 + vec3(0.3), smoothstep(uSunSize, uSunSize + 0.0004, sd));
  if (uStars > 0.0 && h > 0.0) {
    vec3 g = floor(d * 420.0);
    float s = step(0.9975, h3(g)) * smoothstep(0.0, 0.25, h);
    col += vec3(s) * uStars * 0.9;
  }
  if (h < 0.0) col = mix(uHorizon, uHorizon * 0.55, clamp(-h * 6.0, 0.0, 1.0));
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

  apply(name, extra = {}) {
    const p = PALETTES[name] || PALETTES.abend;
    this.palette = p;
    const u = this.uniforms;
    u.uZenith.value.set(p.zenith);
    u.uHorizon.value.set(p.horizon);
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
    this.scene.fog.near = p.fogNear;
    this.scene.fog.far = p.fogFar;
    this.scene.background = new THREE.Color(p.horizon);
    if (extra.roadMat) extra.roadMat.userData.uniforms.uGlow.value = p.glow;
    return p;
  }

  follow(pos) {
    this.mesh.position.copy(pos);
    const d = this.uniforms.uSunDir.value;
    this.sunLight.position.set(pos.x + d.x * 500, pos.y + d.y * 500, pos.z + d.z * 500);
    this.sunLight.target.position.copy(pos);
  }
}
