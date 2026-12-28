// Nebenrechner: zerlegt Kartendaten und Hoehenkacheln, damit das Bild dabei nicht stockt.
const jobs = new Map();
const next = (id) => {
  const j = jobs.get(id), out = [];
  for (let pts = 0; j.i < j.list.length && pts < 1200;) { const e = j.list[j.i++]; pts += 4 + (e.geometry?.length || 0); for (const m of e.members || []) pts += m.geometry?.length || 0; out.push(e); }
  const done = j.i >= j.list.length;
  if (done) jobs.delete(id);
  postMessage({ id, part: out, done });
};
onmessage = async ({ data: m }) => {
  try {
    if (m.more) return next(m.id);
    if (m.buf) {
      const json = JSON.parse(new TextDecoder().decode(m.buf));
      jobs.set(m.id, { list: json.elements, i: 0 });
      return postMessage({ id: m.id, head: true, remark: json.remark || '', count: json.elements.length, buf: m.buf }, [m.buf]);
    }
    const bmp = await createImageBitmap(m.blob), c = new OffscreenCanvas(256, 256), x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(bmp, 0, 0);
    const d = x.getImageData(0, 0, 256, 256).data, h = new Float32Array(65536);
    for (let i = 0; i < h.length; i++) h[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
    postMessage({ id: m.id, h }, [h.buffer]);
  } catch (e) { jobs.delete(m.id); postMessage({ id: m.id, err: String(e.message || e) }); }
};
