// Hoehendaten aus den freien Terrarium-Kacheln (AWS Open Data / Mapzen).
import { D2R, fbm } from './util.js';

const Z = 12;
const N = 1 << Z;
const URL = (x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${x}/${y}.png`;

function lonToTX(lon) { return ((lon + 180) / 360) * N; }
function latToTY(lat) {
  const r = lat * D2R;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * N;
}

export class Elevation {
  constructor({ mock = false } = {}) {
    this.mock = mock;
    this.tiles = new Map(); // key -> Float32Array | null (fehlgeschlagen)
    this.pending = new Map(); // key -> Promise
  }

  _key(x, y) { return x + '/' + y; }

  async _load(x, y) {
    const key = this._key(x, y);
    if (this.tiles.has(key)) return;
    if (this.pending.has(key)) return this.pending.get(key);
    const p = (async () => {
      try {
        const res = await fetch(URL(x, y), { mode: 'cors' });
        if (!res.ok) throw new Error(res.status);
        const bmp = await createImageBitmap(await res.blob());
        const c = typeof OffscreenCanvas !== 'undefined'
          ? new OffscreenCanvas(256, 256)
          : Object.assign(document.createElement('canvas'), { width: 256, height: 256 });
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(bmp, 0, 0);
        const d = ctx.getImageData(0, 0, 256, 256).data;
        const h = new Float32Array(256 * 256);
        for (let i = 0; i < h.length; i++) {
          h[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
        }
        this.tiles.set(key, h);
      } catch (e) {
        console.warn('Hoehenkachel fehlgeschlagen', key, e);
        this.tiles.set(key, null);
      } finally {
        this.pending.delete(key);
      }
    })();
    this.pending.set(key, p);
    return p;
  }

  // Stellt sicher, dass alle Kacheln fuer die BBox geladen sind.
  async ensure(s, w, n, e) {
    if (this.mock) return;
    const x0 = Math.floor(lonToTX(w)), x1 = Math.floor(lonToTX(e));
    const y0 = Math.floor(latToTY(n)), y1 = Math.floor(latToTY(s));
    const jobs = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) jobs.push(this._load(x, y));
    await Promise.all(jobs);
  }

  has(s, w, n, e) {
    if (this.mock) return true;
    const x0 = Math.floor(lonToTX(w)), x1 = Math.floor(lonToTX(e));
    const y0 = Math.floor(latToTY(n)), y1 = Math.floor(latToTY(s));
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      if (!this.tiles.has(this._key(x, y))) return false;
    }
    return true;
  }

  _px(tx, ty, px, py) {
    // px,py koennen ueber den Kachelrand laufen
    if (px < 0) { tx--; px += 256; } else if (px > 255) { tx++; px -= 256; }
    if (py < 0) { ty--; py += 256; } else if (py > 255) { ty++; py -= 256; }
    const t = this.tiles.get(this._key(tx, ty));
    if (!t) return null;
    return t[py * 256 + px];
  }

  // Hoehe in Metern ueber NN (bilinear).
  at(lat, lon) {
    if (this.mock) return this.mock.height ? this.mock.height(lat, lon) : mockHeight(lat, lon);
    const fx = lonToTX(lon) * 256 - 0.5, fy = latToTY(lat) * 256 - 0.5;
    const ix = Math.floor(fx), iy = Math.floor(fy);
    const ax = fx - ix, ay = fy - iy;
    const tx = Math.floor(ix / 256), ty = Math.floor(iy / 256);
    const px = ix - tx * 256, py = iy - ty * 256;
    const h00 = this._px(tx, ty, px, py);
    const h10 = this._px(tx, ty, px + 1, py);
    const h01 = this._px(tx, ty, px, py + 1);
    const h11 = this._px(tx, ty, px + 1, py + 1);
    if (h00 == null || h10 == null || h01 == null || h11 == null) {
      return h00 ?? h10 ?? h01 ?? h11 ?? 0;
    }
    return (h00 * (1 - ax) + h10 * ax) * (1 - ay) + (h01 * (1 - ax) + h11 * ax) * ay;
  }
}

function mockHeight(lat, lon) {
  const x = lon * 60, y = lat * 90;
  return 300 + 70 * (fbm(x, y, 4) - 0.5) * 2 + 15 * Math.sin(lat * 400);
}
