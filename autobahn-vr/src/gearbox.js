// Handschaltung: Schub je Gang aus einer einfachen Leistungskurve, Begrenzer und Motorbremse.
// f = Drehzahl relativ zur Nenndrehzahl; spec.gears = Tempo (m/s) bei f = 1.
import { clamp } from './util.js';

// Anteil der Motorbremse bei wenig Gas: schon leichtes Gas hebt sie auf
export const coast = (thr) => clamp(1 - thr / 0.15, 0, 1);

export class Gearbox {
  constructor(spec, manual) { this.spec = spec; this.manual = manual; this.gear = 1; this.cut = 0; this.eb = 1; }
  get top() { return this.spec.gears.length - 1; }

  // Rueckgabe: 'shift' | 'deny' | null
  shift(d, v) {
    if (!this.manual) return null;
    const g = this.gear + d;
    if (g < 1 || g > this.top) return null;
    if (d < 0 && v / this.spec.gears[g] > 1.08) return 'deny'; // wuerde ueberdrehen
    this.gear = g; this.cut = d > 0 ? 0.11 : 0.16;
    return 'shift';
  }

  // Motorbremse (m/s^2): waechst mit der Drehzahl und der Untersetzung. eb = Einstellung (0 aus, 1 normal).
  // Unter Leerlaufdrehzahl trennt die Kupplung.
  drag(v, gear = this.gear) {
    const { gears, eb } = this.spec, f = Math.min(1.1, v / gears[gear]);
    return this.eb * eb * (0.8 + 2.6 * f) * (gears[1] / gears[gear]) ** 0.8 * clamp((f - 0.06) / 0.1, 0, 1);
  }

  // Beschleunigung durch den Motor (m/s^2), thr 0..1
  thrust(v, thr, dt) {
    this.cut = Math.max(0, this.cut - dt);
    const { acc, power, gears } = this.spec, f = v / gears[this.gear];
    if (this.cut > 0) return 0;
    // Leistung: unten wenig, Maximum kurz vor dem Begrenzer; untertourig zusaetzlich zaeh
    const lug = this.gear === 1 ? 1 : 0.35 + 0.65 * clamp(f / 0.3, 0, 1);
    const pull = Math.min(acc, (power * (1.9 - 0.9 * f) * lug) / gears[this.gear]);
    const limiter = clamp((1.02 - f) / 0.03, 0, 1);
    return thr * pull * limiter - coast(thr * limiter) * this.drag(v);
  }
}
