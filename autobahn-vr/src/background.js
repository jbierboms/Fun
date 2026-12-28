// Anbindung an worker.js. Ohne Worker (oder wenn er ausfaellt) wird im Hauptthread gerechnet.
let W, seq = 0;
const open = new Map();
function worker() {
  if (W !== undefined) return W;
  try {
    W = new Worker(new URL('./worker.js', import.meta.url));
    W.onmessage = ({ data }) => open.get(data.id)?.ok(data);
    W.onerror = (e) => { console.warn('Nebenrechner ausgefallen', e.message); W = null; for (const j of open.values()) j.fail(new Error('Nebenrechner ausgefallen')); open.clear(); };
  } catch { W = null; }
  return W;
}
const ask = (id, msg, move) => new Promise((ok, fail) => { open.set(id, { ok: (d) => { open.delete(id); d.err ? fail(new Error(d.err)) : ok(d); }, fail }); W.postMessage({ id, ...msg }, move || []); });

// Overpass-Antwort -> {elements, remark, buf}; Elemente kommen in kleinen Portionen herueber
export async function parseOsm(buf) {
  if (!worker()) { const j = JSON.parse(new TextDecoder().decode(buf)); return { elements: j.elements, remark: j.remark || '', buf }; }
  const id = ++seq, head = await ask(id, { buf }, [buf]), elements = [];
  for (let done = !head.count; !done;) {
    const p = await ask(id, { more: true });
    for (const e of p.part) elements.push(e);
    done = p.done;
    if (!done) await new Promise((r) => setTimeout(r, 4)); // hoechstens etwa eine Portion je Bild
  }
  return { elements, remark: head.remark, buf: head.buf };
}

export async function decodeHeights(blob) {
  if (worker() && typeof OffscreenCanvas !== 'undefined') return (await ask(++seq, { blob })).h;
  const bmp = await createImageBitmap(blob), c = Object.assign(document.createElement('canvas'), { width: 256, height: 256 }), x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(bmp, 0, 0);
  const d = x.getImageData(0, 0, 256, 256).data, h = new Float32Array(65536);
  for (let i = 0; i < h.length; i++) h[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
  return h;
}
