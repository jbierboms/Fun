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

## Steuerung
| | |
|---|---|
| Desktop | W/↑ Gas, S/↓ Bremse, A/D Lenken, C Kamera, R zurück auf die Straße, P Pause, M Ton |
| Gamepad | RT Gas, LT Bremse, linker Stick lenken |
| VR-Lenker | Beide Griff-Tasten halten. Die Hände sind dann der Lenker, mit Countersteering wie beim echten Motorrad: rechten Griff nach vorne drücken → Schräglage rechts → Rechtskurve. Rechte Hand nach hinten drehen = Gas (oder rechter Trigger), linker Trigger = Bremse |
| VR-Stick | Linker Stick lenken, rechter Trigger Gas, linker Trigger Bremse |
| VR-Tasten | A/X Ansicht zentrieren, B zurück/Neustart, Y Pause |

## Technik
- three.js (über CDN-Importmap), WebXR, kein Build.
- **Straßen:** Overpass-API (`motorway`, `trunk` und deren `_link`s), Antworten im Browser-Cache. Die Ways werden geglättet, abgetastet und in der Höhe ans Gelände angepasst. Brücken und Tunnel sind linear interpoliert. Brücken über anderen Autobahnen werden angehoben.
- **Gelände:** Terrarium-Höhenkacheln (AWS Open Data). Low-Poly-Kacheln, entlang der Straßen eingeschnitten bzw. aufgeschüttet. Dazu prozedurale Felder, Wälder und Windräder.
- **Physik:** Einspurmodell (`src/dynamics.js`): Schräglage als inverses Pendel, Querbeschleunigung aus Lenkwinkel und Tempo, Selbstlenkung des Vorderrads (richtet sich auf), Countersteering, max. ~54° Schräglage, Leitplanken mit Lücken an Auffahrten, Offroad-Bremse.
- **Komfort:** horizontstabile Kamera, optionale Tunnel-Vignette bei Drehungen, Recenter.

Kartendaten © OpenStreetMap-Mitwirkende (ODbL).
