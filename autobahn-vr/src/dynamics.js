// Vereinfachte Zweirad-Dynamik mit Countersteering.
//
// Schraeglage phi (rechts +) folgt einem inversen Pendel:
//   phi'' = (g sin(phi) - a_lat cos(phi)) / H - C phi'
// Querbeschleunigung aus dem Lenkwinkel (Einspurmodell):
//   a_lat = v^2 tan(delta) / WB
// Das regelt nur, wie das Motorrad in die Schraeglage kommt. Wie eng die Kurve wird, folgt aus der Schraeglage
// selbst, siehe lateral().
// Lenkwinkel = Selbstlenkung (Vorderrad lenkt in die Schraeglage, Nachlauf/Kreisel)
//            + Fahrereingabe (Lenkimpuls). Lenker nach rechts -> Bike kippt nach links.

export const G = 9.81;
export const WB = 1.42; // Radstand
export const H = 0.62; // Schwerpunkthoehe
export const MAX_LEAN = 0.95; // ~54 Grad
const DAMP = 2.6; // Rolldaempfung
const SELF = 0.18; // Ueberschuss der Selbstlenkung -> richtet sich ohne Eingabe langsam auf
const RIDER = 5.5; // max. Querbeschleunigung durch Lenkimpuls (m/s^2)

// --- Kurve aus Schraeglage, Tempo und Reifen ---
// Die Reifen sind rund: In Schraeglage wandert der Aufstandspunkt zur Seite, wirksam ist nur der Winkel zwischen
// Aufstandspunkt und Schwerpunkt. Breite Reifen brauchen deshalb fuer dieselbe Kurve mehr Schraeglage.
// Querbeschleunigung a = g tan(wirksam), Kurvenradius R = v^2 / a.
const HC = 0.66; // Schwerpunkt mit Fahrer (m)
export function lateral(lean, tyre) {
  const r = tyre.width * 0.5, s = Math.sin(lean), c = Math.cos(lean);
  return (G * (HC - r) * s) / (r + (HC - r) * c);
}
export function leanFor(a, tyre) { // Umkehrung von lateral()
  const r = tyre.width * 0.5, phi = Math.atan(a / G);
  return phi + Math.asin((r / (HC - r)) * Math.sin(phi));
}
// Haftung quer; Bremsen und Beschleunigen verbrauchen einen Teil davon (Reibungsellipse). used = Anteil laengs 0..1
export const gripLat = (tyre, used, off) => tyre.mu * (off ? 0.5 : 1) * G * Math.sqrt(1 - (0.8 * Math.min(1, used)) ** 2);

const V_MIN = 4; // darunter "unsichtbare Balance"

export function stepLean(st, v, u, dt, maxLean = MAX_LEAN) {
  // st: {lean, rate}; u: Lenkereingabe -1..1 (rechts +)
  const ve = Math.max(v, V_MIN);
  const n = Math.max(1, Math.ceil(dt / (1 / 240)));
  const h = dt / n;
  let delta = 0, hit = false;
  for (let k = 0; k < n; k++) {
    const dEq = Math.atan((G * WB * Math.tan(st.lean)) / (ve * ve));
    const dRider = (u * RIDER * WB) / (ve * ve);
    delta = dEq * (1 + SELF) + dRider;
    const aLat = (ve * ve * Math.tan(delta)) / WB;
    const acc = (G * Math.sin(st.lean) - aLat * Math.cos(st.lean)) / H - DAMP * st.rate;
    st.rate += acc * h;
    st.lean += st.rate * h;
    if (Math.abs(st.lean) > maxLean) {
      st.lean = Math.sign(st.lean) * maxLean;
      if (st.lean * st.rate > 0) st.rate = 0;
      hit = true;
    }
  }
  st.delta = delta;
  return hit;
}

// VR-Lenker. bar = Lenkerdrehung (rad, rechts +), roll = rechte Hand tiefer (rad), cs = 0 Fahrrad .. 1 Gegenlenken.
// Langsam zeigt der Lenker dorthin, wo es hingeht. Schnell kippt ein Druck am rechten Griff (Lenker nach links)
// das Bike nach rechts. Beides hat umgekehrtes Vorzeichen und darf sich nicht mischen: Gewechselt wird, wenn der
// Lenker etwa gerade steht. Nur weit ausserhalb des Uebergangs wird der Wechsel erzwungen.
const CS_LOW = 6.5, CS_HIGH = 8; // m/s, dazwischen bleibt die letzte Art
const LOW_LEAN = 0.5;
export function nextSteerMode(cs, v, bar, dt) {
  const to = v < CS_LOW ? 0 : v > CS_HIGH ? 1 : cs > 0.5 ? 1 : 0;
  if (cs === to) return cs;
  const straight = Math.abs(bar) < 0.06, forced = to ? v > 12 : v < 4;
  if (!straight && !forced && (cs === 0 || cs === 1)) return cs;
  const step = dt * (straight ? 5 : 1.5);
  return to ? Math.min(1, cs + step) : Math.max(0, cs - step);
}
const soft = (x) => { const c = Math.max(-1, Math.min(1, x)); return c * (0.5 + 0.5 * Math.abs(c)); };
export function barSteer(bar, roll, v, cs, maxLean, tyre) {
  // Fahrrad: Lenker 1:1, die Schraeglage folgt aus der Kurve
  const ve = Math.max(v, 0.1), k = 1 - 0.45 * Math.max(0, Math.min(1, (v - 3) / 5));
  const lim = lateral(LOW_LEAN, tyre) / ve;
  const yaw = Math.max(-lim, Math.min(lim, (v * Math.tan(Math.max(-0.65, Math.min(0.65, bar)) * k)) / WB));
  const leanLow = leanFor(yaw * v, tyre);
  // Gegenlenken: Druck bestimmt die Schraeglage; Gewicht nach innen (Hand tiefer) hilft mit
  const leanHigh = Math.max(-0.95, Math.min(0.95, -soft(bar / 0.42) + 0.3 * soft(roll / 0.6))) * maxLean;
  return { yaw, lean: leanLow + (leanHigh - leanLow) * cs };
}

// Automatischer "Fahrer" fuer Tastatur/Stick: gibt den passenden Lenkimpuls fuer eine Ziel-Schraeglage.
export function riderControl(st, target) {
  const ff = (-SELF * G * Math.tan(target)) / RIDER; // Haltekraft fuer stationaere Kurve
  const u = ff - (3.6 * (target - st.lean) - 1.1 * st.rate);
  return Math.max(-1, Math.min(1, u));
}
