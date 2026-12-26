# Autobahn VR

Motorrad-Spiel für den Browser (WebXR/VR und Desktop) auf echten Autobahnen. Die Strecken kommen live aus OpenStreetMap.

## Starten

Das Spiel ist eine statische Seite ohne Build-Schritt. Es braucht nur einen Webserver:

```bash
cd autobahn-vr
npx http-server -p 8080   # oder: python3 -m http.server 8080
```

Dann <http://localhost:8080> öffnen. Für VR muss die Seite über **HTTPS** oder `localhost` laufen.

### Steam Frame / SteamVR
- Am PC Chrome oder Edge öffnen, SteamVR als OpenXR-Runtime einstellen und die Frame verbinden.
- Spiel starten und oben rechts auf **„In VR fahren“** klicken.
- Mit `?mock=1` lädt ein Offline-Testgelände ohne Kartendaten.

## Modi
- **Freie Fahrt:** Startort wählen (Liste, Suche oder Koordinaten). Die Karte lädt während der Fahrt in 0,1°-Kacheln nach.
- **Zeitrennen:** Feste Strecken mit Checkpoints, Countdown, Zwischenzeiten, Bestzeit und Ghost. Die Daten liegen in `localStorage`.

## Rennstrecken
Zwei eingebaute, fiktive Rundkurse (`src/circuits.js`, funktionieren ohne Kartendaten): **Eifelring** (5,0 km, hügelig) und **Stadionkurs** (3,0 km, schnell mit Haarnadel). Im Zeitrennen über 3 Runden mit Rundenzeiten und Ghost, oder über „Freie Fahrt“ zum Üben.

## Motorräder
| Modell | Motor | Instrumente |
|---|---|---|
| Superbike | Vierzylinder, Crossplane | TFT mit Schaltblitz |
| Streetfighter | Dreizylinder | analoger Drehzahlmesser + LCD |
| Café Racer | Paralleltwin 270° | zwei analoge Rundinstrumente |
| Cruiser | V2 45° | großer analoger Tacho, kleiner Drehzahlmesser |

Fahrleistung, Schräglagengrenze, Getriebe und Klang stehen in `src/specs.js`.

## Steuerung
| | |
|---|---|
| Desktop | W/↑ Gas, S/↓ Bremse, A/D Lenken, C Kamera, R zurück auf die Straße, P Pause, M Ton |
| Gamepad | RT Gas, LT Bremse, linker Stick lenken |
| VR-Lenker | Beide Griff-Tasten halten. Unter ca. 25 km/h wie Fahrrad: Lenker nach rechts drehen → Rechtskurve. Schneller mit Gegenlenken: rechten Griff nach vorne drücken → Schräglage rechts → Rechtskurve, Druck halten hält die Schräglage. Gewechselt wird bei geradem Lenker. Rechte Hand nach hinten drehen = Gas (oder rechter Trigger), linker Trigger = Bremse |
| VR-Stick | Linker Stick lenken, rechter Trigger Gas, linker Trigger Bremse |
| VR-Tasten | A/X Ansicht zentrieren, B zurück/Neustart, Y Pause |

## Technik
- three.js (über CDN-Importmap), WebXR, kein Build.
- **Straßen:** Overpass-API (`motorway`, `trunk` und deren `_link`s), Antworten im Browser-Cache. Die Höhen berechnet `src/grade.js` für das ganze Netz auf einmal als Glättungsspline über Way-Grenzen hinweg; Brücken und Tunnel spannen sich zwischen ihren Enden, Kreuzungen bekommen lichte Höhe.
- **Motorsound:** Synthese im AudioWorklet (`src/engine-dsp.js`): Zündimpulse je Zylinder laufen durch Krümmer- und Endrohr-Laufzeitleitungen, dazu Ansauggeräusch, Schubknallen, Schaltunterbrechung und Tunnelhall.
- **Gelände:** Terrarium-Höhenkacheln (AWS Open Data). Low-Poly-Kacheln, entlang der Straßen eingeschnitten bzw. aufgeschüttet. Dazu prozedurale Felder, Wälder und Windräder.
- **Physik:** Einspurmodell (`src/dynamics.js`): Schräglage als inverses Pendel, Querbeschleunigung aus Lenkwinkel und Tempo, Selbstlenkung des Vorderrads (richtet sich auf), Countersteering, max. ~54° Schräglage, Leitplanken mit Lücken an Auffahrten, Offroad-Bremse.
- **Look:** `src/style.js` berechnet den Dunst für Himmel, Berge und Nebel mit derselben Funktion (glüht zur Sonne hin). Echte Schatten im Bereich um den Fahrer, eingebackene Verdeckung in den Modellen, Felder mit Saatreihen im Shader. Kein Post-Processing. Tageszeit-Farben in `src/sky.js`. Die Option **Grafik** regelt Schatten und Detailgrad.
- **Tempogefühl:** Asphaltstruktur mit Quernähten, Staubfäden im Fahrtwind (`src/speedfx.js`), Windstöße beim Überholen, leichtes Vibrieren in den Controllern.
- **Komfort:** horizontstabile Kamera, optionale Tunnel-Vignette bei Drehungen, Recenter.

Kartendaten © OpenStreetMap-Mitwirkende (ODbL).
