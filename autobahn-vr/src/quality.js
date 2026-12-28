// Grafikstufen und Leistungsregelung.
import { clamp } from './util.js';

// xr: Aufloesung im Headset (1 = Vorgabe des Headsets) · radius/trees: Gelaende bzw. Baeume in Kacheln zu 512 m
// fog: [Dunst-Faktor, ab hier, bis hier voll] · work: ms je Bild fuers Nachladen in VR · tex: Aufloesung Navi, Instrumente
export const QUALITY = {
  niedrig: { lite: true, hi: false, xr: 0.7, foveation: 1, shadow: 0, ratio: 1, hz: 72, radius: 4, trees: 2, fog: [0.72, 1450, 1950], city: 1150, detail: 130, fine: 25, cars: 14, trucks: 4, houses: 18, small: 420, signs: 0.7, work: 1.6, nav: [320, 0.4], dash: [512, 0.12] },
  mittel: { lite: false, hi: true, xr: 0.85, foveation: 0.7, shadow: 2048, ratio: 1.5, hz: 72, radius: 5, trees: 3, fog: [1, 2150, 2700], city: 1700, detail: 200, fine: 40, cars: 26, trucks: 8, houses: 35, small: 800, signs: 1, work: 2.5, nav: [384, 0.25], dash: [640, 0.09] },
  hoch: { lite: false, hi: true, xr: 1, foveation: 0.2, shadow: 4096, ratio: 2, hz: 90, radius: 5, trees: 3, fog: [1, 2150, 2700], city: 1700, detail: 230, fine: 45, cars: 40, trucks: 10, houses: 45, small: 1200, signs: 1, work: 3, nav: [512, 0.16], dash: [1024, 0.066] },
};
export const quality = (name) => QUALITY[name] || QUALITY.mittel;

// Misst die Bildrate und nimmt bei Bedarf Aufloesung (Grafikchip zu langsam) oder Sichtweite (Prozessor zu langsam) zurueck.
export class Perf {
  constructor() { this.res = 1; this.dist = 1; this.hold = false; this.canRes = true; this.base = 1; this.reset(); this.wait = 12; }
  reset() { this.n = 0; this.sum = 0; this.js = 0; this.late = 0; this.good = 0; this.skip = 45; this.text = this.text || 'wird gemessen'; }

  // ms: Abstand zum letzten Bild, js: eigene Rechenzeit, hz: Bildrate des Headsets (0 = unbekannt)
  frame(ms, js, hz) {
    if (this.skip > 0) { this.skip--; return false; }
    const goal = 1000 / (hz || 60);
    this.n++; this.sum += ms; this.js += js; if (ms > goal * 1.5) this.late++;
    if (this.sum < 1500) return false;
    const avg = this.sum / this.n, mj = this.js / this.n, late = this.late / this.n;
    this.text = `${Math.round(1000 / avg)} von ${Math.round(1000 / goal)} Bildern/s · Rechenzeit ${mj.toFixed(1).replace('.', ',')} ms · Auflösung ${Math.round(this.base * this.res * 100)} % · Sicht ${Math.round(this.dist * 100)} %`;
    this.n = this.sum = this.js = this.late = 0;
    if (this.hold) return false;
    const r0 = this.res, d0 = this.dist, slow = avg > goal * 1.12 || late > 0.1;
    if (slow) {
      if (this.up) { this.wait = Math.min(240, this.wait * 2); this.up = false; } // Anheben war zu viel: laenger warten
      this.good = 0;
      if (mj > goal * 0.55 && this.dist > 0.5) this.dist = Math.max(0.5, this.dist - 0.15);
      else if (this.res > 0.6 && this.canRes) this.res = Math.max(0.6, this.res - 0.1);
      else this.dist = Math.max(0.5, this.dist - 0.15);
    } else if ((this.good += 1.5) > this.wait) {
      this.good = 0;
      if (this.dist < 1) this.dist = Math.min(1, this.dist + 0.15); else this.res = Math.min(1, this.res + 0.1);
      this.up = this.dist !== d0 || this.res !== r0;
    } else if (this.good > 6) this.up = false;
    return this.res !== r0 || this.dist !== d0;
  }

  // Aufloesung im Headset fuer das naechste Bild anfordern (Browser ohne die Funktion ignorieren es)
  apply(renderer) {
    const f = renderer.xr.getFrame(), space = renderer.xr.getReferenceSpace();
    if (!f || !space) return;
    const s = clamp(this.res * (this.ratio || 1), 0.3, 1);
    for (const v of f.getViewerPose(space)?.views || []) if (v.requestViewportScale) v.requestViewportScale(s); else { this.canRes = false; this.res = 1; }
  }
}
