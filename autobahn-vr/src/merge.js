// Fasst starre Meshes je Material zusammen (weniger Draw Calls, wichtig fuer VR).
// Gruppen in `moving` bleiben eigenstaendig beweglich und werden in sich zusammengefasst.
import * as THREE from 'three';

// Einfarbige Metall-/Lackteile teilen sich ein Material; Farbe und Glanz stehen im Eckpunkt.
const plain = (m) => m.type === 'MeshStandardMaterial' && !m.map && !m.emissiveMap && !m.vertexColors && !m.flatShading && m.emissive.getHex() === 0;
function combined(side) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aMR; varying vec2 vMR;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvMR = aMR;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vMR;').replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vMR.y;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vMR.x;');
  };
  return mat;
}

// plainOnly: nur solche Teile anfassen, alles andere bleibt unveraendert
export function mergeStatic(root, moving = [], plainOnly = false) {
  const stop = new Set(moving);
  if (!plainOnly) for (const m of moving) mergeStatic(m, moving.filter((o) => o !== m));
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), buckets = new Map(), old = [];
  const visit = (o) => {
    for (const c of o.children) {
      if (stop.has(c)) continue;
      if (c.isMesh && !c.isInstancedMesh && !c.material.transparent) {
        const p = plain(c.material), key = p ? c.material.side : c.material;
        if (p || !plainOnly) { let b = buckets.get(key); if (!b) buckets.set(key, (b = [])); b.push(c); old.push(c); }
      }
      visit(c);
    }
  };
  visit(root);
  for (const [key, list] of buckets) {
    const one = typeof key === 'number', mat = one ? combined(key) : key, col = [], mr = [];
    const uv = !!(mat.map || mat.emissiveMap), pos = [], nor = [], uvs = [];
    for (const m of list) {
      const src = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      src.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
      pos.push(src.attributes.position.array); nor.push(src.attributes.normal.array); if (uv) uvs.push(src.attributes.uv.array);
      if (one) { const n = src.attributes.position.count, c = new Float32Array(n * 3), q = new Float32Array(n * 2), o = m.material; for (let i = 0; i < n; i++) { o.color.toArray(c, i * 3); q[i * 2] = o.metalness; q[i * 2 + 1] = o.roughness; } col.push(c); mr.push(q); }
    }
    const join = (l) => { const a = new Float32Array(l.reduce((s, x) => s + x.length, 0)); let o = 0; for (const x of l) { a.set(x, o); o += x.length; } return a; };
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(join(pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(join(nor), 3));
    if (uv) g.setAttribute('uv', new THREE.BufferAttribute(join(uvs), 2));
    if (one) { g.setAttribute('color', new THREE.BufferAttribute(join(col), 3)); g.setAttribute('aMR', new THREE.BufferAttribute(join(mr), 2)); }
    root.add(new THREE.Mesh(g, mat));
  }
  for (const m of old) m.removeFromParent();
}
