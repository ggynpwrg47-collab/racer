/* Autos und Strecken – wird vom TV und von den Handys geladen. */

/* Fahrphysik (Welt-Einheiten: 1 Einheit ≈ 1 Pixel auf einem Full-HD-TV)
 *   top     Höchstgeschwindigkeit
 *   accel   Beschleunigung
 *   brake   Bremskraft
 *   turn    Lenkgeschwindigkeit (rad/s)
 *   grip    Seitenhaftung – klein = rutscht/driftet mehr
 *   offroad Anteil der Höchstgeschwindigkeit neben der Straße
 *   mass    Gewicht beim Zusammenstoß */
var CARS = [
  {
    id: 'blitz', name: 'Blitz', type: 'Sportwagen', emoji: '🏎️',
    desc: 'Rasend schnell auf langen Geraden, rutscht aber in engen Kurven.',
    stats: { Tempo: 5, Beschleunigung: 3, Kurven: 2, Gelände: 1, Gewicht: 2 },
    phys: { top: 490, accel: 320, brake: 560, turn: 2.95, grip: 5.6, offroad: 0.40, mass: 1.0 },
    len: 32, wid: 15
  },
  {
    id: 'flitzer', name: 'Flitzer', type: 'Kleinwagen', emoji: '🚗',
    desc: 'Wendig und spritzig: zieht blitzschnell los und klebt in den Kurven.',
    stats: { Tempo: 2, Beschleunigung: 5, Kurven: 5, Gelände: 2, Gewicht: 1 },
    phys: { top: 340, accel: 370, brake: 620, turn: 2.95, grip: 7.6, offroad: 0.48, mass: 0.8 },
    len: 26, wid: 15
  },
  {
    id: 'brummer', name: 'Brummer', type: 'Geländewagen', emoji: '🚙',
    desc: 'Schwer und robust: Gras und Sand bremsen ihn kaum, und er schubst andere weg.',
    stats: { Tempo: 3, Beschleunigung: 2, Kurven: 3, Gelände: 5, Gewicht: 5 },
    phys: { top: 420, accel: 290, brake: 500, turn: 2.8, grip: 6.3, offroad: 0.80, mass: 1.7 },
    len: 31, wid: 18
  }
];

/* Strecken: Kontrollpunkte einer geschlossenen Kurve in einer 1920×1080-Welt.
 * Links bleibt ein Streifen (x < 420) frei für die Rangliste.
 * Der erste Punkt ist die Start-/Ziellinie, gefahren wird Richtung zweiter Punkt. */
var TRACKS = [
  {
    id: 'sonnenring', name: 'Sonnenring', icon: '🌳', diff: 1, theme: 'grass', grip: 1,
    desc: 'Breite, schnelle Kurven – ideal zum Warmfahren.',
    pts: [[1000, 920], [1450, 920], [1710, 860], [1790, 650], [1730, 360], [1540, 180], [1300, 190],
      [1160, 340], [1000, 400], [840, 300], [670, 190], [530, 330], [520, 650], [620, 870], [780, 915]]
  },
  {
    id: 'wueste', name: 'Wüstenschlange', icon: '🌵', diff: 2, theme: 'desert', grip: 0.95,
    desc: 'Lange Gerade, dann schlängelt sich die Piste durch die Dünen.',
    pts: [[1050, 930], [1500, 930], [1740, 860], [1770, 690], [1620, 600], [1450, 540], [1480, 400],
      [1680, 345], [1740, 225], [1580, 140], [1250, 150], [1080, 250], [1170, 400], [1120, 560],
      [900, 600], [780, 470], [830, 300], [700, 160], [540, 250], [530, 560], [600, 800], [760, 910]]
  },
  {
    id: 'stadt', name: 'Stadtkurs bei Nacht', icon: '🌃', diff: 2, theme: 'city', grip: 1,
    desc: 'Enge 90-Grad-Ecken zwischen Hochhäusern. Bremsen nicht vergessen!',
    pts: [[1050, 930], [1400, 930], [1660, 930], [1760, 880], [1780, 760], [1770, 600], [1700, 530],
      [1560, 520], [1420, 500], [1350, 430], [1340, 300], [1320, 190], [1230, 150], [1000, 150],
      [800, 150], [720, 200], [720, 330], [700, 440], [600, 480], [530, 560], [530, 760], [560, 880],
      [660, 930], [850, 930]]
  },
  {
    id: 'gletscher', name: 'Gletscherpass', icon: '❄️', diff: 3, theme: 'snow', grip: 0.62,
    desc: 'Eis und Schnee: Hier rutscht alles. Früh vom Gas gehen!',
    pts: [[1000, 930], [1420, 925], [1700, 850], [1790, 650], [1700, 500], [1520, 500], [1330, 590],
      [1150, 650], [960, 590], [900, 440], [1050, 320], [1300, 320], [1480, 300], [1590, 205],
      [1480, 105], [1200, 100], [900, 120], [640, 170], [530, 380], [560, 640], [660, 850], [800, 920]]
  },
  {
    id: 'kueste', name: 'Küstenkurven', icon: '🏝️', diff: 3, theme: 'beach', grip: 0.9,
    desc: 'Haarnadeln am Meer – wer zu spät bremst, landet im Sand.',
    pts: [[1100, 930], [1500, 930], [1740, 880], [1780, 720], [1640, 680], [1420, 690], [1250, 590],
      [1400, 470], [1660, 455], [1780, 380], [1720, 200], [1500, 140], [1300, 200], [1150, 330],
      [1000, 360], [900, 240], [760, 140], [580, 180], [530, 360], [640, 480], [820, 540], [840, 680],
      [640, 720], [540, 830], [640, 920], [850, 930]]
  }
];

/* ---------- Streckengeometrie (gemeinsam für TV und Handy) ---------- */
var TrackGeo = (function () {
  var HALF = 38;      // halbe Straßenbreite
  var RUNOFF = 40;    // Auslaufzone neben der Straße (dahinter ist Schluss)
  var STEP = 6;       // Abstand der Stützpunkte

  // geschlossene Catmull-Rom-Kurve (zentripetal) → gleichmäßige Stützpunkte
  function build(track) {
    if (track.geo) return track.geo;
    var P = track.pts, n = P.length, dense = [];
    for (var i = 0; i < n; i++) {
      var p0 = P[(i - 1 + n) % n], p1 = P[i], p2 = P[(i + 1) % n], p3 = P[(i + 2) % n];
      var t0 = 0;
      var t1 = t0 + Math.pow(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), 0.5);
      var t2 = t1 + Math.pow(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]), 0.5);
      var t3 = t2 + Math.pow(Math.hypot(p3[0] - p2[0], p3[1] - p2[1]), 0.5);
      for (var k = 0; k < 40; k++) {
        var t = t1 + (t2 - t1) * k / 40;
        dense.push(cr(p0, p1, p2, p3, t0, t1, t2, t3, t));
      }
    }
    // auf gleiche Abstände bringen
    var pts = [dense[0]], acc = 0;
    for (var j = 1; j <= dense.length; j++) {
      var a = dense[j - 1], b = dense[j % dense.length];
      var d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      while (acc + d >= STEP) {
        var f = (STEP - acc) / d;
        a = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
        pts.push(a);
        d = Math.hypot(b[0] - a[0], b[1] - a[1]);
        acc = 0;
      }
      acc += d;
    }
    if (Math.hypot(pts[pts.length - 1][0] - pts[0][0], pts[pts.length - 1][1] - pts[0][1]) < STEP * 0.5) pts.pop();
    var N = pts.length, s = [];
    for (var q = 0; q < N; q++) {
      var nx = pts[(q + 1) % N], pv = pts[(q - 1 + N) % N];
      var ang = Math.atan2(nx[1] - pv[1], nx[0] - pv[0]);
      s.push({ x: pts[q][0], y: pts[q][1], a: ang });
    }
    // Krümmung (für Randsteine und Computerfahrer)
    for (var r = 0; r < N; r++) {
      var da = s[(r + 3) % N].a - s[(r - 3 + N) % N].a;
      while (da > Math.PI) da -= 2 * Math.PI;
      while (da < -Math.PI) da += 2 * Math.PI;
      s[r].k = da / (6 * STEP);
    }
    track.geo = { s: s, N: N, len: N * STEP, step: STEP, half: HALF, runoff: RUNOFF };
    track.geo.features = makeFeatures(track, track.geo);
    return track.geo;
  }

  function cr(p0, p1, p2, p3, t0, t1, t2, t3, t) {
    function lerp(a, b, ta, tb) {
      var u = tb - ta < 1e-6 ? 0 : (t - ta) / (tb - ta);
      return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
    }
    var a1 = lerp(p0, p1, t0, t1), a2 = lerp(p1, p2, t1, t2), a3 = lerp(p2, p3, t2, t3);
    var b1 = lerp(a1, a2, t0, t2), b2 = lerp(a2, a3, t1, t3);
    return lerp(b1, b2, t1, t2);
  }

  /* Turbofelder und Sprungrampen: automatisch auf geraden Stücken verteilt
   * (eigene Positionen gehen über track.features: [{ type: 'boost'|'ramp', at: 0..1, side: -1|1 }]).
   * Jedes Feld liegt auf einer Straßenhälfte – man kann es mitnehmen oder auslassen. */
  var FEAT = { boost: { len: 8, hw: 15 }, ramp: { len: 7, hw: 15 } };
  function makeFeatures(track, geo) {
    var s = geo.s, N = geo.N, out = [];
    function mk(type, i, side) {
      return { type: type, i: ((i % N) + N) % N, len: FEAT[type].len, hw: FEAT[type].hw, off: side * 17 };
    }
    if (track.features) {
      track.features.forEach(function (f) { out.push(mk(f.type, Math.round(f.at * N), f.side || 1)); });
      return out;
    }
    function straight(i, back, ahead, lim) {
      for (var k = -back; k <= ahead; k++) if (Math.abs(s[((i + k) % N + N) % N].k) > lim) return false;
      return true;
    }
    function cdist(a, b) { var d = Math.abs(a - b) % N; return Math.min(d, N - d); }
    function free(i, min) {
      if (i > N - 70 || i < 45) return false;               // nicht an Start und Startaufstellung
      for (var u = 0; u < out.length; u++) if (cdist(out[u].i, i) < min) return false;
      return true;
    }
    function pick(type, frac, test, side) {
      var best = -1, bd = 1e9;
      for (var i = 0; i < N; i += 2) {
        if (!test(i) || !free(i, 70)) continue;
        var d = cdist(i, Math.round(frac * N));
        if (d < bd) { bd = d; best = i; }
      }
      if (best >= 0 && bd < N * 0.3) out.push(mk(type, best, side));
    }
    var rampOk = function (i) { return straight(i, 5, 42, 0.0032); };
    var boostOk = function (i) { return straight(i, 4, 22, 0.003); };
    pick('ramp', 0.35, rampOk, -1);
    if (N > 700) pick('ramp', 0.8, rampOk, 1);
    pick('boost', 0.15, boostOk, 1);
    pick('boost', 0.55, boostOk, -1);
    pick('boost', 0.9, boostOk, 1);
    return out;
  }

  /* Nächster Punkt auf der Mittellinie, nur in der Nähe von hint gesucht
   * (so kann niemand „springen“, wenn sich die Strecke nahe kommt).
   * Ergebnis: { i, d (Abstand, + = rechts), u (0..1 zwischen i und i+1), px, py } */
  function locate(geo, x, y, hint, range) {
    var N = geo.N, s = geo.s, best = 1e18, bi = 0;
    var from = hint == null ? 0 : hint - range, to = hint == null ? N - 1 : hint + range;
    for (var k = from; k <= to; k++) {
      var i = ((k % N) + N) % N;
      var dx = x - s[i].x, dy = y - s[i].y, dd = dx * dx + dy * dy;
      if (dd < best) { best = dd; bi = i; }
    }
    // genauer: auf das Segment davor oder danach projizieren
    var res = proj(s[bi], s[(bi + 1) % N], x, y, bi);
    var res2 = proj(s[(bi - 1 + N) % N], s[bi], x, y, (bi - 1 + N) % N);
    if (res2.dist < res.dist) res = res2;
    return res;
  }

  function proj(a, b, x, y, i) {
    var vx = b.x - a.x, vy = b.y - a.y, l2 = vx * vx + vy * vy || 1;
    var u = Math.max(0, Math.min(1, ((x - a.x) * vx + (y - a.y) * vy) / l2));
    var px = a.x + vx * u, py = a.y + vy * u;
    var dist = Math.hypot(x - px, y - py);
    var side = (vx * (y - a.y) - vy * (x - a.x)) >= 0 ? 1 : -1;
    return { i: i, u: u, dist: dist, d: dist * side, px: px, py: py };
  }

  // Startplatz k (0 = Pole): versetzt in zwei Reihen hinter der Linie
  function gridSlot(geo, k) {
    var back = 34 + k * 26;
    var idx = Math.round(-back / geo.step);
    var i = ((idx % geo.N) + geo.N) % geo.N;
    var p = geo.s[i];
    var off = (k % 2 ? 1 : -1) * 16;
    return { x: p.x - Math.sin(p.a) * off, y: p.y + Math.cos(p.a) * off, a: p.a, i: i };
  }

  return { build: build, locate: locate, gridSlot: gridSlot, HALF: HALF, RUNOFF: RUNOFF };
})();

function getCar(id) {
  for (var i = 0; i < CARS.length; i++) if (CARS[i].id === id) return CARS[i];
  return CARS[0];
}
function getTrack(id) {
  for (var i = 0; i < TRACKS.length; i++) if (TRACKS[i].id === id) return TRACKS[i];
  return TRACKS[0];
}
