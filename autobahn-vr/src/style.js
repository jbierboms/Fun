// Gemeinsamer Look: Dunst, Schatten-Ausblendung und kleine Geometrie-Helfer.
//
// Der Dunst wird in Himmel, Bergen und Nebel mit derselben Funktion berechnet. Dadurch geht die
// Landschaft nahtlos in den Himmel ueber und glueht zur Sonne hin (ohne Post-Processing, VR-tauglich).
import * as THREE from 'three';

const v3 = (hex) => { const c = new THREE.Color(hex); return `vec3(${c.r.toFixed(5)}, ${c.g.toFixed(5)}, ${c.b.toFixed(5)})`; };

// Muss vor dem ersten Rendern laufen (Farben werden als Konstanten in die Shader geschrieben).
// q: Grafikstufe; bei lite wird der Dunst je Eckpunkt statt je Bildpunkt gerechnet
export function installStyle(p, q) {
  const [fk, f0, f1] = q.fog, F = `f = 1.0 - exp(-pow(fd / ${(p.haze * fk).toFixed(1)}, 1.35) * mix(1.35, 0.85, smoothstep(-60.0, 120.0, FW.y)));
   f = max(f, smoothstep(${f0.toFixed(1)}, ${f1.toFixed(1)}, fd));`;
  // Beim Streckenwechsel ohne Neuladen duerfen keine Shader mit alten Farben wiederverwendet werden
  THREE.Material.prototype.customProgramCacheKey = function () { return this.onBeforeCompile.toString() + p.label + q.fog + q.lite; };
  const C = THREE.ShaderChunk, s = new THREE.Vector3(...p.sun).normalize();
  C.haze = `
#ifndef HAZE_GLSL
#define HAZE_GLSL
const vec3 SUN_DIR = vec3(${s.x.toFixed(5)}, ${s.y.toFixed(5)}, ${s.z.toFixed(5)});
vec3 hazeColor(vec3 d) {
  float a = max(dot(normalize(vec2(d.x, d.z) + 1e-5), normalize(SUN_DIR.xz)), 0.0);
  float low = 1.0 - smoothstep(0.0, 0.55, abs(d.y - SUN_DIR.y * 0.5));
  return mix(${v3(p.horizon)}, ${v3(p.hazeSun)}, (a * a * 0.45 + pow(a, 10.0) * 0.55) * low);
}
#endif`;
  if (q.lite) {
    C.fog_pars_vertex = '#ifdef USE_FOG\n varying vec4 vFogC;\n #include <haze>\n#endif';
    C.fog_vertex = `#ifdef USE_FOG
 { vec3 FW = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz; float fd = length(FW), ${F}
   vec3 hc = hazeColor(FW); vFogC = vec4(mix(hc * 12.92, 1.055 * pow(hc, vec3(0.41666)) - 0.055, step(0.0031308, hc)), f); }
#endif`;
    C.fog_pars_fragment = '#ifdef USE_FOG\n varying vec4 vFogC; uniform vec3 fogColor; uniform float fogNear, fogFar;\n#endif';
    C.fog_fragment = '#ifdef USE_FOG\n gl_FragColor.rgb = mix(gl_FragColor.rgb, vFogC.rgb, vFogC.a);\n#endif';
  } else {
    C.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vFogW;\n#endif';
    C.fog_vertex = '#ifdef USE_FOG\n vFogW = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz;\n#endif';
    C.fog_pars_fragment = `#ifdef USE_FOG
 varying vec3 vFogW; uniform vec3 fogColor; uniform float fogNear, fogFar;
 #include <haze>
#endif`;
    C.fog_fragment = `#ifdef USE_FOG
 { vec3 FW = vFogW; float fd = length(FW), ${F}
   gl_FragColor.rgb = mix(gl_FragColor.rgb, linearToOutputTexel(vec4(hazeColor(FW), 1.0)).rgb, f); }
#endif`;
  }
  // Schatten am Rand der Schattenkarte weich ausblenden
  if (!C.shadowmap_pars_fragment.includes('sEdge')) {
    C.shadowmap_pars_fragment = C.shadowmap_pars_fragment.replace('return mix( 1.0, shadow, shadowIntensity );',
      'vec2 sEdge = abs(shadowCoord.xy * 2.0 - 1.0); return mix( 1.0, shadow, shadowIntensity * (1.0 - smoothstep(0.75, 0.98, max(sEdge.x, sEdge.y))) );');
  }
}

// Geometrie einfaerben: col = Farbe oder fn(x, y, z) -> Farbe je Eckpunkt
export function colored(g, col) {
  g = g.index ? g.toNonIndexed() : g;
  const p = g.attributes.position, c = new Float32Array(p.count * 3), fixed = typeof col === 'function' ? null : new THREE.Color(col);
  for (let i = 0; i < p.count; i++) {
    const k = fixed || col(p.getX(i), p.getY(i), p.getZ(i));
    c[i * 3] = k.r; c[i * 3 + 1] = k.g; c[i * 3 + 2] = k.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  if (g.attributes.uv) g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g;
}

export function mergeColored(list) {
  let n = 0; for (const g of list) n += g.attributes.position.count;
  const out = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'color']) {
    const a = new Float32Array(n * 3); let o = 0;
    for (const g of list) { a.set(g.attributes[k].array, o); o += g.attributes[k].array.length; }
    out.setAttribute(k, new THREE.BufferAttribute(a, 3));
  }
  return out;
}

// Weiches Gruen-Grau von unten (dunkel) nach oben (hell): eingebackene Umgebungsverdeckung
export function aoShade(y0, y1, lo = 0.5, hi = 1.1) {
  const c = new THREE.Color();
  return (x, y) => { const t = Math.min(1, Math.max(0, (y - y0) / (y1 - y0))); return c.setScalar(lo + (hi - lo) * t * (2 - t)); };
}

// Glatte Normalen mit Kantenwinkel: Rundungen weich, echte Kanten bleiben scharf
export function creased(g, deg = 38) {
  g = g.index ? g.toNonIndexed() : g;
  const p = g.attributes.position, n = p.count, F = new Float32Array(n * 3), map = new Map(), lim = Math.cos((deg * Math.PI) / 180);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < n; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a); b.cross(c); // Laenge = Flaechengewicht
    for (let k = 0; k < 3; k++) {
      F.set([b.x, b.y, b.z], (i + k) * 3);
      const key = `${Math.round(p.getX(i + k) * 5e3)},${Math.round(p.getY(i + k) * 5e3)},${Math.round(p.getZ(i + k) * 5e3)}`;
      let l = map.get(key); if (!l) map.set(key, (l = [])); l.push(i + k);
    }
  }
  const N = new Float32Array(n * 3), len = (i) => Math.hypot(F[i * 3], F[i * 3 + 1], F[i * 3 + 2]) || 1e-9;
  for (const l of map.values()) for (const i of l) {
    let x = 0, y = 0, z = 0; const li = len(i);
    for (const j of l) if (F[i * 3] * F[j * 3] + F[i * 3 + 1] * F[j * 3 + 1] + F[i * 3 + 2] * F[j * 3 + 2] >= lim * li * len(j)) { x += F[j * 3]; y += F[j * 3 + 1]; z += F[j * 3 + 2]; }
    const L = Math.hypot(x, y, z) || 1; N[i * 3] = x / L; N[i * 3 + 1] = y / L; N[i * 3 + 2] = z / L;
  }
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  return g;
}

let _contact = null;
// Weiche Kontaktverdunklung unter Fahrzeugen (Einheitsquadrat am Boden)
export function contactMaterial() {
  if (_contact) return _contact;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 4, 32, 32, 32);
  g.addColorStop(0, 'rgba(0,0,0,0.75)'); g.addColorStop(0.5, 'rgba(0,0,0,0.45)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return (_contact = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), color: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
}
