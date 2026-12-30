// Technische Daten der Motorraeder: Fahrleistung, Sitzposition, Getriebe, Motorklang.
// acc = Haftungsgrenze beim Anfahren (m/s^2), power = Leistung je Masse (W/kg), vmax folgt aus dem Luftwiderstand.
// tyre = Hinterreifen: Breite (m) und Haftbeiwert; eb = Staerke der Motorbremse.
// gears = Geschwindigkeit (m/s) bei Nenndrehzahl im jeweiligen Gang.
// sound.fire = Zuendzeitpunkte als Anteil des 720-Grad-Zyklus -> bestimmt den Charakter.
export const SPECS = {
  sport: {
    label: 'Superbike', desc: 'Vierzylinder mit Crossplane-Kurbelwelle · 300 km/h · TFT-Display',
    vmax: 83.5, acc: 7, power: 230, brake: 11.5, lean: 1.12, eye: [0, 1.46, 0.3], grip: [0.33, 0.98, -0.37],
    tyre: { width: 0.19, mu: 1.52 }, eb: 1.0,
    idle: 1300, redline: 13500, gears: [0, 28, 39, 50, 61, 72, 85], dash: 'tft',
    sound: { fire: [0, 270 / 720, 450 / 720, 540 / 720], pipe: 5.6, header: 1.7, body: 165, formant: 980, intake: 420, bright: 1.0, drive: 2.4, noise: 0.3, pops: 0.5, whine: 0.5, gain: 1.0 },
  },
  naked: {
    label: 'Streetfighter', desc: 'Dreizylinder · 250 km/h · analoger Drehzahlmesser + LCD',
    vmax: 70, acc: 6.6, power: 190, brake: 11, lean: 1.05, eye: [0, 1.5, 0.3], grip: [0.36, 1.075, -0.365],
    tyre: { width: 0.18, mu: 1.36 }, eb: 1.1,
    idle: 1200, redline: 11000, gears: [0, 25, 35, 45, 54, 62, 72], dash: 'hybrid',
    sound: { fire: [0, 240 / 720, 480 / 720], pipe: 6.8, header: 2.0, body: 140, formant: 780, intake: 340, bright: 0.85, drive: 2.2, noise: 0.26, pops: 0.6, whine: 0.7, gain: 1.0 },
  },
  classic: {
    label: 'Café Racer', desc: 'Paralleltwin, 270° Hubzapfen · 200 km/h · zwei analoge Rundinstrumente',
    vmax: 56, acc: 5.4, power: 115, brake: 9.5, lean: 0.91, eye: [0, 1.48, 0.34], grip: [0.33, 1.025, -0.345],
    tyre: { width: 0.15, mu: 1.12 }, eb: 1.15,
    idle: 1050, redline: 7800, gears: [0, 20, 29, 38, 47, 57], dash: 'twin',
    sound: { fire: [0, 270 / 720], pipe: 8.4, header: 2.6, body: 105, formant: 560, intake: 240, bright: 0.62, drive: 2.0, noise: 0.22, pops: 0.8, whine: 0.15, gain: 1.1 },
  },
  cruiser: {
    label: 'Cruiser', desc: 'V2 mit 45° · 180 km/h · großer analoger Tacho',
    vmax: 50, acc: 4.8, power: 88, brake: 8.5, lean: 0.75, eye: [0, 1.42, 0.42], grip: [0.385, 1.095, -0.175],
    tyre: { width: 0.2, mu: 1.02 }, eb: 1.25,
    idle: 820, redline: 5600, gears: [0, 17, 25, 33, 42, 52], dash: 'single',
    sound: { fire: [0, 315 / 720], pipe: 10.5, header: 3.1, body: 78, formant: 400, intake: 180, bright: 0.48, drive: 2.3, noise: 0.2, pops: 0.7, whine: 0.05, gain: 1.2 },
  },
};
