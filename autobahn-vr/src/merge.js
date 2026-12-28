// Fasst starre Meshes je Material zusammen (weniger Draw Calls, wichtig fuer VR).
// Gruppen in `moving` bleiben eigenstaendig beweglich und werden in sich zusammengefasst.
import * as THREE from 'three';

export function mergeStatic(root, moving = []) {
  const stop = new Set(moving);
  for (const m of moving) mergeStatic(m, moving.filter((o) => o !== m));
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), buckets = new Map(), old = [];
  const visit = (o) => {
    for (const c of o.children) {
      if (stop.has(c)) continue;
      if (c.isMesh && !c.isInstancedMesh && !c.material.transparent) {
        let b = buckets.get(c.material);
        if (!b) buckets.set(c.material, (b = []));
        b.push(c); old.push(c);
      }
      visit(c);
    }
  };
  visit(root);
  for (const [mat, list] of buckets) {
    const uv = !!(mat.map || mat.emissiveMap), pos = [], nor = [], uvs = [];
    for (const m of list) {
      const src = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      src.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
      pos.push(src.attributes.position.array); nor.push(src.attributes.normal.array); if (uv) uvs.push(src.attributes.uv.array);
    }
    const join = (l) => { const a = new Float32Array(l.reduce((s, x) => s + x.length, 0)); let o = 0; for (const x of l) { a.set(x, o); o += x.length; } return a; };
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(join(pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(join(nor), 3));
    if (uv) g.setAttribute('uv', new THREE.BufferAttribute(join(uvs), 2));
    root.add(new THREE.Mesh(g, mat));
  }
  for (const m of old) m.removeFromParent();
}
