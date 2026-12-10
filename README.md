# Couch Racer 🏎️

Rennspiel für den Fernseher: Der **TV zeigt die Strecke**, die **Handys sind die Lenkräder**.
Läuft komplett im Browser, ohne eigenen Server und ohne App-Installation (gleicher Aufbau wie Quiznight).

## Spielen

1. Auf dem **Fernseher** (Fire TV/Silk, Chromecast mit Google TV, Laptop per HDMI …)
   `https://ggynpwrg47-collab.github.io/racer/tv.html` öffnen.
2. Mit den **Handys** den QR-Code scannen (oder `…/play.html` öffnen und den Raum-Code eingeben). Bis zu 8 Fahrer.
3. Jeder wählt am Handy sein **Auto**. Wer zuerst beitritt, ist die **Spielleitung 👑**: wählt **Strecke**,
   **Runden** (2/3/5) und auf Wunsch **Computer-Gegner** (0–4) und startet das Rennen.
4. Nach dem Rennen: **Nochmal fahren** oder **andere Strecke**. Die Punkte laufen als Gesamtwertung weiter
   (10, 8, 6, 5, 4, 3, 2, 1). Wer in der Gesamtwertung vorne liegt, startet beim nächsten Rennen weiter hinten.

**Ansicht am Fernseher** (wählt die Spielleitung in der Lobby oder im Pausenmenü, am TV mit `V`):
- 🎥 **3D-Übersicht** (Standard): schwebende Kamera schräg über der Strecke, alle auf einem Bild
- 🏎️ **3D-Verfolger**: jeder Fahrer bekommt seine eigene Kamera hinter dem Auto – geteilter Bildschirm für
  2 Fahrer (oben/unten) oder 3–4 Fahrer (Viertel, bei 3 zeigt das freie Viertel die Übersicht).
  Bei mehr als 4 Fahrern wird automatisch die Übersicht gezeigt.
- 🗺️ **2D von oben**: klassisch, läuft auch auf schwachen Fernsehern. Kann der TV-Browser kein WebGL 2,
  gibt es automatisch nur diese Ansicht.

Das Rennen endet, wenn alle im Ziel sind, spätestens **25 Sekunden nach dem Sieger**.

**Steuerung am Handy** (am besten quer halten):
- **Tasten:** links ◀ ▶ lenken, rechts Bremse und Gas.
- **Stufenlos Gas geben:** Daumen oben auf dem Gas-Feld = Vollgas (🔥), weiter unten = weniger Gas.
  Bei Vollgas kommen Flammen aus dem Auspuff.
- **Rückwärts:** Bremse gedrückt halten. Erst bremst das Auto, im Stand fährt es dann rückwärts.
- **Lenkung Sanft / Normal / Direkt:** über 🎚 oben im Controller oder in der Lobby. Voreingestellt ist *Sanft*.
- **Neigen:** Handy wie ein Lenkrad drehen (falls die Richtung nicht stimmt: „↔ Richtung umkehren“).
- **Auto-Gas:** Das Auto gibt selbst Gas, man lenkt und bremst nur. Gut für Kinder.
- ⏸ pausiert das Rennen für alle, ⛶ schaltet auf Vollbild. Bei Zusammenstößen vibriert das Handy.

**Am TV/Laptop:** `Enter` = Start/Nochmal · `V` = Ansicht wechseln · `P` = Pause · `Esc` = Rennen beenden · `F` = Vollbild · `M` = Ton an/aus

## Autos

| Auto | Stärken | Schwächen |
|---|---|---|
| 🏎️ **Blitz** (Sportwagen) | höchste Endgeschwindigkeit | rutscht in Kurven, im Gras sehr langsam |
| 🚗 **Flitzer** (Kleinwagen) | beste Beschleunigung, klebt in Kurven | niedrige Endgeschwindigkeit, leicht |
| 🚙 **Brummer** (Geländewagen) | Gras und Sand bremsen kaum, schwer (schubst andere weg) | träge Beschleunigung |

Die Werte sind so abgestimmt, dass alle drei auf den Strecken ähnlich schnelle Runden schaffen. Welches vorne liegt,
hängt von Strecke und Fahrstil ab.

## Strecken

Auf jeder Strecke liegen **Turbo-Felder** (orange Pfeile: kurzer Schub über die Höchstgeschwindigkeit hinaus)
und kleine **Rampen** (Holzkeile: mit Tempo drüberfahren und springen, in der Luft lenkt man nicht).
Liegt man neben der Strecke, zeigt das Handy den echten Untergrund an (Gras, Sand, Gehweg, Tiefschnee).

| Strecke | |
|---|---|
| 🌳 **Sonnenring** ★ | breite, schnelle Kurven zum Warmfahren |
| 🌵 **Wüstenschlange** ★★ | lange Gerade, dann Schlangenlinien durch die Dünen |
| 🌃 **Stadtkurs bei Nacht** ★★ | enge 90-Grad-Ecken zwischen Hochhäusern |
| ❄️ **Gletscherpass** ★★★ | Eis und Schnee, alle Autos rutschen deutlich mehr |
| 🏝️ **Küstenkurven** ★★★ | Haarnadeln auf einer Insel |

Neben der Straße liegt eine Auslaufzone (Gras, Sand, Gehweg, Eis), die stark bremst; dahinter ist eine Begrenzung.

### Eigene Strecken

Strecken stehen in [`js/data.js`](js/data.js) als Liste von Kontrollpunkten in einer 1920×1080-Welt
(links bis x≈420 bleibt frei für die Rangliste). Der erste Punkt ist die Start-/Ziellinie, gefahren wird Richtung
zweiter Punkt. Daraus wird automatisch eine glatte Kurve. Teile der Strecke sollten mindestens ~170 Einheiten
auseinanderliegen, sonst überlappen die Auslaufzonen. Themen: `grass`, `desert`, `city`, `snow`, `beach`.

## Technik

- Reines HTML/CSS/JavaScript, kein Build-Schritt
- **TV (`tv.html`)**: Fahrphysik (Antrieb, Seitenhaftung/Driften, Zusammenstöße) mit 60 Takten pro Sekunde,
  Zeichnen auf einem Canvas, Rundenzählung und Platzierung ([`js/race.js`](js/race.js), [`js/draw.js`](js/draw.js))
- **3D** ([`js/view3d.js`](js/view3d.js)) mit [Three.js](https://threejs.org) (r187, `vendor/three.min.js`, MIT-Lizenz):
  Die Physik bleibt in 2D, die 3D-Ansicht stellt sie nur dar. Der Boden ist die 2D-Strecke als Textur,
  darauf stehen Autos, Bäume, Häuser, Mauern und der Startbogen als einfache 3D-Modelle.
- **Handy (`play.html`)**: schickt nur Lenkung/Gas/Bremse (bei Änderung, sonst 4× pro Sekunde) und bekommt
  Platz und Runde zurück
- Verbindung TV ↔ Handys per **WebRTC** ([PeerJS](https://peerjs.com)), QR-Code mit
  [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator), alle Bibliotheken in `vendor/` (MIT-Lizenz)
- Töne werden im Browser erzeugt, keine Audiodateien

### Lokal testen (ohne Internet, mehrere Tabs)

```bash
python3 -m http.server 8000
```

Dann `http://localhost:8000/tv.html?local` öffnen und in weiteren Tabs desselben Browsers
die Adresse unter dem QR-Code. Mit `?local` laufen TV und „Handys“ über die Tabs des Browsers.
