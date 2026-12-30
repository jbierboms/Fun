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
- Spiel starten und auf **„In VR fahren“** klicken, laden lassen, dann **„In VR starten“**. **„Ohne VR fahren“** startet am Bildschirm, mit Controller oder Tastatur.
- Ruckelt es: **Grafik niedrig**. Die Zeile „Leistung“ im Menü „Motorrad und Grafik“ zeigt Bildrate und Auflösung. **VR-Auflösung** (Startseite) auf 70 % entlastet den Grafikchip weiter. Nach einer VR-Sitzung steht unter „Motorrad & Grafik“ ein kurzes Protokoll.
- Nach Änderungen `VERSION` in `index.html` erhöhen, damit der Browser keine alten Module behält.
- Mit `?mock=1` lädt ein Offline-Testgelände ohne Kartendaten.

## Modi
- **Freie Fahrt:** Startort wählen (Liste, Suche oder Koordinaten). Die Karte lädt während der Fahrt in 0,1°-Kacheln nach. An Anschlussstellen kommen die Straßen dazu, auf die die Rampen führen (drei Straßenstücke weit).
- **Stadt:** Freies Fahren durch echte Städte (Liste oder Suche). Straßen, Gebäudeumrisse, Höhen, Parks und Wasser kommen aus OpenStreetMap, nachgeladen in 0,02°-Kacheln. Häuser stehen nur dort, wo OSM welche verzeichnet, in der dort eingetragenen Höhe oder Etagenzahl (ohne Angabe: zwei Etagen); Kirchen, Moscheen, Rathäuser, Türme und Schornsteine haben eigene Formen. Mit Verkehr, geparkten Autos (keine/wenige/viele), Laternen und festen Hauswänden. Keine Ampeln, überall Rechtsverkehr. „Teststadt“ läuft offline.
- **Zeitrennen:** Feste Strecken mit Checkpoints, Countdown, Zwischenzeiten, Bestzeit und Ghost. Die Daten liegen in `localStorage`.

## Rennstrecken
Eigener Modus mit sechs eingebauten, fiktiven Rundkursen (`src/circuits.js`, funktionieren ohne Kartendaten): **Stadionkurs** (3,0 km), **Kurvenlabor** (1,9 km, eng), **Eifelring** (5,0 km, hügelig), **Alpenring** (4,7 km, Spitzkehren am Berg), **Küstenkurs** (5,4 km, schnell) und **Waldschleife** (9,9 km). Als freies Training mit Rundenstoppuhr oder als Rennen über 1, 3, 5 oder 10 Runden mit Bestzeit und Ghost. Bestzeiten zählen je Rundenzahl getrennt.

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
| Desktop | W/↑ Gas, S/↓ Bremse, A/D Lenken, C Kamera, R zurück auf die Straße, E/Q hoch-/runterschalten, P Pause, M Ton |
| Controller (ohne VR) | Linker Stick lenken, RT oder A Gas, LT oder B Bremse (im Stand rückwärts), rechter Stick umsehen, RB/LB schalten, Y Kamera, X zurück auf die Straße, Start Menü. Auch die Startseite lässt sich damit bedienen |
| VR-Körper (Standard) | Oberkörper zur Seite neigen = Schräglage in diese Richtung, ca. 26 cm = volle Schräglage (Empfindlichkeit einstellbar). Rechter Trigger Gas, linker Bremse. Kopf drehen lenkt nicht. Mitte: Ansicht zentrieren, im Stand zusätzlich automatisch |
| VR-Lenker (im Menü wählbar) | Beide Griff-Tasten halten. Unter ca. 25 km/h wie Fahrrad: Lenker nach rechts drehen → Rechtskurve. Schneller mit Gegenlenken: rechten Griff nach vorne drücken → Schräglage rechts → Rechtskurve, Druck halten hält die Schräglage. Gewechselt wird bei geradem Lenker. Rechte Hand nach hinten drehen = Gas (oder rechter Trigger), linker Trigger = Bremse |
| VR-Stick | Linker Stick lenken, rechter Trigger Gas, linker Trigger Bremse |
| VR-Menü | Y oder einen Stick drücken: Ort, Strecke, Motorrad, Kamera, Schaltung usw. wechseln, ohne VR zu verlassen. Bedienung mit Zeigen + Trigger oder Stick + A |
| VR-Tasten | B zurück/Neustart, A/X Ansicht zentrieren. Bei Handschaltung: A hoch, X runter, am Lenker auch Stick hoch/runter |

**Kamera folgt (VR-Menü):** direkt, mittel oder weich. Kippt die Sicht mit dem Motorrad, folgt der Blick der Schräglage gedämpft, der Sitzpunkt bleibt eng am Motorrad.

**Rückwärts:** Im Stand weiter bremsen, dann rollt das Motorrad langsam zurück (gut 6 km/h).

**Motorrad und Grafik wechseln:** Im VR-Menü „Motorrad und Grafik …“, am Bildschirm der gleichnamige Knopf. Danach geht es an derselben Stelle weiter; ein Rennen beginnt von vorn.

**Navi und Kompass:** Gerät links am Lenker, am Bildschirm zusätzlich unten rechts. Ziel mit `N` / „Navi“ oder im VR-Menü per Tastatur eingeben. Start- und Zielkoordinaten gehen dafür an einen OSRM-Server (routing.openstreetmap.de, ersatzweise router.project-osrm.org); ohne Antwort rechnet das Spiel auf den schon geladenen Straßen. Adressen suchen Nominatim und, falls die Hausnummer fehlt, Photon.

**Schaltung:** Automatik oder von Hand (`src/gearbox.js`) mit Schub je Gang, Begrenzer und Motorbremse. Die **Motorbremse** wirkt mit beiden Schaltungen, wächst mit Drehzahl und kleinem Gang und ist in vier Stufen einstellbar. Zurückschalten, das den Motor überdrehen würde, wird verweigert.

**Kamera:** Horizont gerade, leicht geneigt oder starr mit dem Motorrad (volle Schräglage; in VR kann das Übelkeit auslösen).

## Technik
- three.js (über CDN-Importmap), WebXR, kein Build.
- **Straßen:** Overpass-API (`motorway`, `trunk` und deren `_link`s), Antworten im Browser-Cache. Die Höhen berechnet `src/grade.js` für das ganze Netz auf einmal als Glättungsspline über Way-Grenzen hinweg; Brücken und Tunnel spannen sich zwischen ihren Enden, Kreuzungen bekommen lichte Höhe.
- **Motorsound:** Synthese im AudioWorklet (`src/engine-dsp.js`): Zündimpulse je Zylinder laufen durch Krümmer- und Endrohr-Laufzeitleitungen, dazu Ansauggeräusch, Schubknallen, Schaltunterbrechung und Tunnelhall.
- **Kreuzungen:** `RoadNetwork.blend()` ist eine durchgehende Höhenfunktion über alle Straßen, die Bild und Physik gemeinsam nutzen.
- **Boden:** `src/land.js` malt Wiesen, Äcker, Wald, Wasser und Pflaster aus OSM je Geländekachel in eine kleine Karte. Auf der Autobahn stehen erfundene Häuser nur in Wohngebieten der Karte. Ohne Kartendaten gilt die erfundene Landschaft.
- **Auffahrten:** `rampMouths()` in `src/roads.js` macht das letzte Stück einer Rampe zur Straße, damit es an der Kreuzungslogik teilnimmt. Rund um Auffahrten gibt es keine Gehwege, solange OSM keine kennt.
- **Leistung:** `src/quality.js` enthält die Grafikstufen und nimmt bei Einbrüchen die Sichtweite zurück (am Bildschirm auch die Auflösung). Kartendaten und Höhenkacheln werden in einem Worker gelesen (`src/worker.js`), alles Übrige entsteht in kleinen Portionen je Bild.
- **Schilder:** `src/signs.js` (Straßennamen, Tempolimit, Stopp, Vorfahrt, Einbahn), alle in einer gemeinsamen Textur.
- **Navi:** `src/nav.js` (Karte, Kompass, Route).
- **Stadt:** `src/city.js` baut Häuser aus OSM-Umrissen in kleinen Schritten während der Fahrt; Fenster entstehen im Shader.
- **Gelände:** Terrarium-Höhenkacheln (AWS Open Data). Low-Poly-Kacheln, entlang der Straßen eingeschnitten bzw. aufgeschüttet. Dazu prozedurale Felder, Wälder und Windräder.
- **Physik:** Einspurmodell (`src/dynamics.js`): Schräglage als inverses Pendel, Querbeschleunigung aus Lenkwinkel und Tempo, Selbstlenkung des Vorderrads (richtet sich auf), Countersteering, max. Schräglage je Motorrad 64° (Superbike), 60° (Streetfighter), 52° (Café Racer), 43° (Cruiser), Leitplanken mit Lücken an Auffahrten, Offroad-Bremse. Der Kurvenradius folgt aus Schräglage, Tempo und Reifen: R = v²/(g·tan φ), wobei φ um den seitlich wandernden Aufstandspunkt des runden Reifens korrigiert ist. Bremsen und Beschleunigen verbrauchen Haftung, das Motorrad richtet sich dann auf. Reifenbreite und Haftung stehen je Motorrad in `src/specs.js`.
- **Look:** `src/style.js` berechnet den Dunst für Himmel, Berge und Nebel mit derselben Funktion (glüht zur Sonne hin). Echte Schatten im Bereich um den Fahrer, eingebackene Verdeckung in den Modellen, Felder mit Saatreihen im Shader. Kein Post-Processing. Tageszeit-Farben in `src/sky.js`. Die Option **Grafik** regelt Schatten und Detailgrad.
- **Tempogefühl:** Asphaltstruktur mit Quernähten, Staubfäden im Fahrtwind (`src/speedfx.js`), Windstöße beim Überholen, leichtes Vibrieren in den Controllern.
- **Komfort:** horizontstabile Kamera (Standard), optionale Tunnel-Vignette bei Drehungen, Recenter.

Kartendaten © OpenStreetMap-Mitwirkende (ODbL).
