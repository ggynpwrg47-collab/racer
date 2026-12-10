/* Zeichnen von Strecken und Autos (Canvas, Welt-Koordinaten 1920×1080). */
var Draw = (function () {
  var W = 1920, H = 1080;

  var THEMES = {
    grass: { bg: '#3d8b37', bg2: '#4a9a40', runoff: '#7cc05c', barrier: '#f4f4f4', barrier2: '#e63946',
      road: '#55585f', edge: '#f2f2f2', curb: ['#e63946', '#ffffff'], deco: 'tree' },
    desert: { bg: '#d6a456', bg2: '#cf9a4b', runoff: '#ecc98a', barrier: '#8a5a2b', barrier2: '#6b4420',
      road: '#6b625a', edge: '#f3e8d2', curb: ['#c0392b', '#f5f5f5'], deco: 'cactus' },
    city: { bg: '#161b27', bg2: '#1b2130', runoff: '#596072', barrier: '#a7b0c2', barrier2: '#f4d35e',
      road: '#2c3039', edge: '#e8e8e8', curb: ['#f4d35e', '#2a2a2a'], deco: 'building' },
    snow: { bg: '#e6eef5', bg2: '#dde8f1', runoff: '#c4ddef', barrier: '#5b87ad', barrier2: '#e63946',
      road: '#7c8693', edge: '#ffffff', curb: ['#e63946', '#ffffff'], deco: 'pine' },
    beach: { bg: '#2b93d1', bg2: '#3aa3dd', runoff: '#f1d99b', barrier: '#f1d99b', barrier2: '#f1d99b',
      road: '#5d6068', edge: '#f7f7f7', curb: ['#ff6b35', '#ffffff'], deco: 'palm', sand: '#f6e2ad' }
  };

  /* --------------------------------------------------- Hilfen */
  function rng(seed) {
    var s = seed >>> 0 || 1;
    return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  }
  function hash(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function shade(hex, f) {
    var n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    if (f < 0) { r *= 1 + f; g *= 1 + f; b *= 1 + f; } else { r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f; }
    return 'rgb(' + (r | 0) + ',' + (g | 0) + ',' + (b | 0) + ')';
  }
  function rrect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function trackPath(geo) {
    var p = new Path2D(), s = geo.s;
    p.moveTo(s[0].x, s[0].y);
    for (var i = 1; i < geo.N; i++) p.lineTo(s[i].x, s[i].y);
    p.closePath();
    return p;
  }
  // Abstand eines Punktes zur Mittellinie (grob, über alle Stützpunkte)
  function distToTrack(geo, x, y) {
    var best = 1e18, s = geo.s;
    for (var i = 0; i < geo.N; i += 2) {
      var dx = x - s[i].x, dy = y - s[i].y, d = dx * dx + dy * dy;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  }

  /* --------------------------------------------------- Strecke */
  function drawTrack(ctx, track, opts) {
    opts = opts || {};
    var geo = TrackGeo.build(track);
    var th = THEMES[track.theme] || THEMES.grass;
    var HALF = geo.half, BAND = geo.half + geo.runoff;
    var path = trackPath(geo);
    var rand = rng(hash(track.id));

    // Untergrund
    ctx.fillStyle = th.bg;
    ctx.fillRect(0, 0, W, H);
    if (track.theme === 'grass') {             // gemähte Streifen
      ctx.fillStyle = th.bg2;
      for (var x = 0; x < W; x += 120) ctx.fillRect(x, 0, 60, H);
    } else if (track.theme === 'desert') {     // Dünen-Wellen
      ctx.strokeStyle = 'rgba(120,70,20,0.12)';
      ctx.lineWidth = 3;
      for (var dy = 30; dy < H; dy += 46) {
        ctx.beginPath();
        for (var dx = 0; dx <= W; dx += 40) ctx.lineTo(dx, dy + Math.sin(dx / 90 + dy) * 9);
        ctx.stroke();
      }
    } else if (track.theme === 'snow') {
      for (var k = 0; k < 260; k++) {
        ctx.fillStyle = 'rgba(150,180,210,' + (0.08 + rand() * 0.1) + ')';
        ctx.beginPath(); ctx.arc(rand() * W, rand() * H, 4 + rand() * 18, 0, 7); ctx.fill();
      }
    } else if (track.theme === 'beach') {      // Wellen im Meer, dann Strand um die Strecke
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.lineWidth = 3;
      for (var w = 0; w < 140; w++) {
        var wx = rand() * W, wy = rand() * H;
        ctx.beginPath(); ctx.arc(wx, wy, 14, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
      }
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = BAND * 2 + 200;
      ctx.stroke(path);
      ctx.strokeStyle = th.sand;
      ctx.lineWidth = BAND * 2 + 180;
      ctx.stroke(path);
    }

    // Deko unter der Strecke? Nein – erst Bänder, dann Deko außerhalb
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    // Begrenzung (Mauer / Reifenstapel)
    ctx.strokeStyle = th.barrier2;
    ctx.lineWidth = BAND * 2 + 10;
    ctx.stroke(path);
    ctx.strokeStyle = th.barrier;
    ctx.setLineDash([22, 22]);
    ctx.stroke(path);
    ctx.setLineDash([]);
    // Auslaufzone
    ctx.strokeStyle = th.runoff;
    ctx.lineWidth = BAND * 2;
    ctx.stroke(path);

    // Randsteine in den Kurven
    var s = geo.s, N = geo.N;
    ctx.lineCap = 'butt';
    ctx.lineWidth = HALF * 2 + 12;
    for (var i = 0; i < N; i++) {
      if (Math.abs(s[i].k) < 0.0045) continue;
      var j = i;
      while (j < N && Math.abs(s[j].k) >= 0.0045) j++;
      var a = Math.max(0, i - 4), b = Math.min(N - 1, j + 4);
      ctx.beginPath();
      ctx.moveTo(s[a].x, s[a].y);
      for (var q = a + 1; q <= b; q++) ctx.lineTo(s[q].x, s[q].y);
      ctx.strokeStyle = th.curb[1];
      ctx.setLineDash([]);
      ctx.stroke();
      ctx.strokeStyle = th.curb[0];
      ctx.setLineDash([12, 12]);
      ctx.stroke();
      ctx.setLineDash([]);
      i = j;
    }
    ctx.lineCap = 'round';
    // Straße mit weißer Randlinie
    ctx.strokeStyle = th.edge;
    ctx.lineWidth = HALF * 2;
    ctx.stroke(path);
    ctx.strokeStyle = th.road;
    ctx.lineWidth = HALF * 2 - 7;
    ctx.stroke(path);
    // leichte Fahrspur-Textur
    ctx.strokeStyle = 'rgba(0,0,0,0.08)';
    ctx.lineWidth = HALF;
    ctx.stroke(path);

    if (track.theme === 'city') {              // gestrichelte Mittellinie
      ctx.strokeStyle = 'rgba(255,255,255,0.25)';
      ctx.lineWidth = 2;
      ctx.setLineDash([18, 22]);
      ctx.stroke(path);
      ctx.setLineDash([]);
    }

    drawStart(ctx, geo);
    drawFeatures(ctx, geo);
    if (!opts.noDeco) drawDeco(ctx, track, geo, th, rand);
  }

  // Turbofelder (Pfeile) und Sprungrampen
  function featureRect(geo, f) {
    var s = geo.s, N = geo.N, mid = s[(f.i + (f.len >> 1)) % N];
    var x = mid.x - Math.sin(mid.a) * f.off, y = mid.y + Math.cos(mid.a) * f.off;
    return { x: x, y: y, a: mid.a, l: f.len * geo.step, w: f.hw * 2 };
  }
  function drawFeatures(ctx, geo) {
    (geo.features || []).forEach(function (f) {
      var r = featureRect(geo, f);
      ctx.save();
      ctx.translate(r.x, r.y);
      ctx.rotate(r.a);
      if (f.type === 'boost') {
        ctx.fillStyle = '#ff9f1c';
        rrect(ctx, -r.l / 2, -r.w / 2, r.l, r.w, 5); ctx.fill();
        ctx.strokeStyle = '#fff3b0'; ctx.lineWidth = 2;
        rrect(ctx, -r.l / 2, -r.w / 2, r.l, r.w, 5); ctx.stroke();
        ctx.fillStyle = '#fff6d0';
        for (var k = 0; k < 3; k++) {                 // Pfeile in Fahrtrichtung
          var x0 = -r.l / 2 + 7 + k * 13;
          ctx.beginPath();
          ctx.moveTo(x0, -r.w / 2 + 4); ctx.lineTo(x0 + 9, 0); ctx.lineTo(x0, r.w / 2 - 4);
          ctx.lineTo(x0 + 4, r.w / 2 - 4); ctx.lineTo(x0 + 13, 0); ctx.lineTo(x0 + 4, -r.w / 2 + 4);
          ctx.closePath(); ctx.fill();
        }
      } else {
        var g = ctx.createLinearGradient(-r.l / 2, 0, r.l / 2, 0);
        g.addColorStop(0, '#6b4a2b'); g.addColorStop(1, '#d9a066');
        ctx.fillStyle = g;
        ctx.fillRect(-r.l / 2, -r.w / 2, r.l, r.w);
        ctx.fillStyle = '#111';
        ctx.fillRect(r.l / 2 - 4, -r.w / 2, 4, r.w);
        ctx.fillStyle = '#ffd23f';
        for (var q = -r.w / 2; q < r.w / 2; q += 8) ctx.fillRect(r.l / 2 - 4, q, 4, 4);
        ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1.5;
        for (var t = -r.l / 2 + 8; t < r.l / 2 - 4; t += 8) { ctx.beginPath(); ctx.moveTo(t, -r.w / 2); ctx.lineTo(t, r.w / 2); ctx.stroke(); }
      }
      ctx.restore();
    });
  }

  function drawStart(ctx, geo) {
    var s0 = geo.s[0], HALF = geo.half;
    ctx.save();
    ctx.translate(s0.x, s0.y);
    ctx.rotate(s0.a);
    var sq = (HALF * 2 - 6) / 8;
    for (var r = 0; r < 2; r++) {
      for (var c = 0; c < 8; c++) {
        ctx.fillStyle = (r + c) % 2 ? '#111' : '#fff';
        ctx.fillRect(-sq + r * sq, -HALF + 3 + c * sq, sq, sq);
      }
    }
    ctx.restore();
    // Startaufstellung
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 2;
    for (var k = 0; k < 8; k++) {
      var g = TrackGeo.gridSlot(geo, k);
      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.rotate(g.a);
      ctx.beginPath();
      ctx.moveTo(19, -10); ctx.lineTo(19, 10);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawDeco(ctx, track, geo, th, rand) {
    var BAND = geo.half + geo.runoff;
    var placed = [];
    function free(x, y, r) {
      for (var i = 0; i < placed.length; i++) {
        var p = placed[i];
        if (Math.hypot(p[0] - x, p[1] - y) < p[2] + r) return false;
      }
      return true;
    }
    if (th.deco === 'building') {
      drawCity(ctx, geo, rand, BAND);
      return;
    }
    var tries = 0, count = 0, want = th.deco === 'palm' ? 55 : 95;
    while (count < want && tries < 4000) {
      tries++;
      var x = 430 + rand() * (W - 450), y = 15 + rand() * (H - 30);
      var r = th.deco === 'cactus' ? 9 + rand() * 8 : 12 + rand() * 12;
      var d = distToTrack(geo, x, y);
      if (d < BAND + r + 8) continue;
      if (th.deco === 'palm' && d > BAND + 85) continue;
      if (!free(x, y, r)) continue;
      placed.push([x, y, r]);
      count++;
    }
    placed.sort(function (a, b) { return a[1] - b[1]; });
    placed.forEach(function (p) {
      if (th.deco === 'tree') tree(ctx, p[0], p[1], p[2], rand);
      else if (th.deco === 'pine') pine(ctx, p[0], p[1], p[2]);
      else if (th.deco === 'cactus') { if (rand() < 0.35) rock(ctx, p[0], p[1], p[2], rand); else cactus(ctx, p[0], p[1], p[2]); }
      else if (th.deco === 'palm') palm(ctx, p[0], p[1], p[2], rand);
    });
    if (th.deco === 'palm') {                  // ein paar Boote draußen
      for (var b = 0, bt = 0; b < 7 && bt < 400; bt++) {
        var bx = 450 + rand() * (W - 480), by = 20 + rand() * (H - 40);
        if (distToTrack(geo, bx, by) < BAND + 150) continue;
        boat(ctx, bx, by, rand() * 6.28, rand);
        b++;
      }
    }
  }

  function tree(ctx, x, y, r, rand) {
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.beginPath(); ctx.arc(x + 4, y + 5, r, 0, 7); ctx.fill();
    var g = ['#2f7d32', '#357f2c', '#26692b', '#3c8c3a'][(rand() * 4) | 0];
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath(); ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.55, 0, 7); ctx.fill();
  }
  function pine(ctx, x, y, r) {
    ctx.fillStyle = 'rgba(40,70,100,0.18)';
    ctx.beginPath(); ctx.arc(x + 4, y + 5, r, 0, 7); ctx.fill();
    for (var i = 0; i < 3; i++) {
      var rr = r * (1 - i * 0.28);
      ctx.fillStyle = i % 2 ? '#2e6b4f' : '#245a42';
      ctx.beginPath();
      for (var k = 0; k < 8; k++) {
        var a = k / 8 * Math.PI * 2, rad = k % 2 ? rr * 0.7 : rr;
        ctx.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
      }
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(x - r * 0.15, y - r * 0.15, r * 0.3, 0, 7); ctx.fill();
  }
  function cactus(ctx, x, y, r) {
    ctx.fillStyle = 'rgba(90,50,10,0.22)';
    ctx.beginPath(); ctx.ellipse(x + 4, y + 5, r, r * 0.8, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#3f8a4a';
    ctx.beginPath(); ctx.arc(x, y, r * 0.6, 0, 7); ctx.fill();
    ctx.fillRect(x - r, y - r * 0.18, r * 2, r * 0.36);
    ctx.fillRect(x - r * 0.18, y - r, r * 0.36, r * 2);
    ctx.fillStyle = '#5aa865';
    ctx.beginPath(); ctx.arc(x - r * 0.15, y - r * 0.15, r * 0.25, 0, 7); ctx.fill();
  }
  function rock(ctx, x, y, r, rand) {
    ctx.fillStyle = 'rgba(90,50,10,0.25)';
    ctx.beginPath(); ctx.arc(x + 3, y + 4, r, 0, 7); ctx.fill();
    ctx.fillStyle = '#a77d55';
    ctx.beginPath();
    for (var k = 0; k < 7; k++) {
      var a = k / 7 * Math.PI * 2, rad = r * (0.75 + rand() * 0.3);
      ctx.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
    }
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.beginPath(); ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.4, 0, 7); ctx.fill();
  }
  function palm(ctx, x, y, r, rand) {
    ctx.fillStyle = 'rgba(120,90,30,0.25)';
    ctx.beginPath(); ctx.arc(x + 5, y + 6, r * 0.8, 0, 7); ctx.fill();
    var rot = rand() * 6.28;
    ctx.strokeStyle = '#2f9e44';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    for (var k = 0; k < 6; k++) {
      var a = rot + k / 6 * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + Math.cos(a + 0.3) * r * 0.7, y + Math.sin(a + 0.3) * r * 0.7, x + Math.cos(a) * r * 1.2, y + Math.sin(a) * r * 1.2);
      ctx.stroke();
    }
    ctx.fillStyle = '#7a5230';
    ctx.beginPath(); ctx.arc(x, y, 3.5, 0, 7); ctx.fill();
  }
  function boat(ctx, x, y, a, rand) {
    ctx.save();
    ctx.translate(x, y); ctx.rotate(a);
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-34, -6); ctx.lineTo(-16, 0); ctx.lineTo(-34, 6); ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.moveTo(-16, -7); ctx.lineTo(10, -7); ctx.lineTo(20, 0); ctx.lineTo(10, 7); ctx.lineTo(-16, 7); ctx.closePath(); ctx.fill();
    ctx.fillStyle = ['#e63946', '#1d7cf2', '#f4a300'][(rand() * 3) | 0];
    ctx.fillRect(-8, -4, 10, 8);
    ctx.restore();
  }

  function drawCity(ctx, geo, rand, BAND) {
    // Häuserblöcke im Raster, nur wo Platz ist
    var cols = ['#2b3346', '#323b52', '#283041', '#3a3550', '#2d3a4a'];
    for (var gx = 430; gx < W; gx += 70) {
      for (var gy = 10; gy < H; gy += 70) {
        var w = 46 + rand() * 18, h = 46 + rand() * 18;
        var x = gx + (70 - w) / 2, y = gy + (70 - h) / 2;
        if (x + w > W - 4 || y + h > H - 4) continue;
        var ok = true;
        for (var cx = 0; cx <= 1 && ok; cx += 0.5) {
          for (var cy = 0; cy <= 1 && ok; cy += 0.5) {
            if (distToTrack(geo, x + w * cx, y + h * cy) < BAND + 14) ok = false;
          }
        }
        if (!ok || rand() < 0.12) continue;
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fillRect(x + 5, y + 6, w, h);
        ctx.fillStyle = cols[(rand() * cols.length) | 0];
        ctx.fillRect(x, y, w, h);
        ctx.strokeStyle = 'rgba(255,255,255,0.08)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x + 4, y + 4, w - 8, h - 8);
        // erleuchtete Fenster / Dachlichter
        for (var wx = x + 8; wx < x + w - 6; wx += 8) {
          for (var wy = y + 8; wy < y + h - 6; wy += 8) {
            if (rand() < 0.3) {
              ctx.fillStyle = rand() < 0.7 ? 'rgba(255,214,102,0.85)' : 'rgba(120,200,255,0.8)';
              ctx.fillRect(wx, wy, 3, 3);
            }
          }
        }
      }
    }
    // Straßenlaternen am Rand
    var s = geo.s;
    for (var i = 0; i < geo.N; i += 22) {
      for (var side = -1; side <= 1; side += 2) {
        var off = (geo.half + geo.runoff - 8) * side;
        var lx = s[i].x - Math.sin(s[i].a) * off, ly = s[i].y + Math.cos(s[i].a) * off;
        var g = ctx.createRadialGradient(lx, ly, 0, lx, ly, 34);
        g.addColorStop(0, 'rgba(255,220,140,0.35)');
        g.addColorStop(1, 'rgba(255,220,140,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(lx, ly, 34, 0, 7); ctx.fill();
        ctx.fillStyle = '#fff3c4';
        ctx.beginPath(); ctx.arc(lx, ly, 2.5, 0, 7); ctx.fill();
      }
    }
  }

  /* --------------------------------------------------- Autos */
  function wheel(ctx, x, y, w, h) {
    ctx.fillStyle = '#111';
    rrect(ctx, x - w / 2, y - h / 2, w, h, 1.5);
    ctx.fill();
  }

  // Auto zeigt in +x-Richtung
  function drawCar(ctx, car, color, x, y, ang, opts) {
    opts = opts || {};
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    if (opts.scale) ctx.scale(opts.scale, opts.scale);
    if (opts.alpha != null) ctx.globalAlpha = opts.alpha;
    var L = car.len, Wd = car.wid;
    // Schatten
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    rrect(ctx, -L / 2 + 2, -Wd / 2 + 3, L, Wd, 4);
    ctx.fill();
    var dark = shade(color, -0.35), light = shade(color, 0.35);

    if (car.id === 'blitz') {
      wheel(ctx, 9, -7, 8, 4); wheel(ctx, 9, 7, 8, 4);
      wheel(ctx, -10, -7.5, 9, 4.5); wheel(ctx, -10, 7.5, 9, 4.5);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(-15, -6.5); ctx.lineTo(4, -7); ctx.lineTo(13, -4.5); ctx.quadraticCurveTo(17, 0, 13, 4.5);
      ctx.lineTo(4, 7); ctx.lineTo(-15, 6.5); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff';                     // Rennstreifen
      ctx.fillRect(-14, -1.6, 28, 3.2);
      ctx.fillStyle = '#1b2433';                  // Cockpit
      rrect(ctx, -5, -4.5, 11, 9, 3.5); ctx.fill();
      ctx.fillStyle = 'rgba(160,210,255,0.55)';
      rrect(ctx, 1, -3.5, 4, 7, 2); ctx.fill();
      ctx.fillStyle = dark;                       // Heckflügel
      ctx.fillRect(-17, -8, 3.5, 16);
    } else if (car.id === 'flitzer') {
      wheel(ctx, 7.5, -7, 7, 4); wheel(ctx, 7.5, 7, 7, 4);
      wheel(ctx, -7.5, -7, 7, 4); wheel(ctx, -7.5, 7, 7, 4);
      ctx.fillStyle = color;
      rrect(ctx, -13, -7, 26, 14, 6); ctx.fill();
      ctx.fillStyle = light;                      // Dach
      rrect(ctx, -6, -5.5, 10, 11, 3); ctx.fill();
      ctx.fillStyle = '#1b2433';                  // Scheiben
      rrect(ctx, 3.5, -5, 4, 10, 1.5); ctx.fill();
      rrect(ctx, -9, -4.5, 3, 9, 1.5); ctx.fill();
      ctx.fillStyle = '#fff6b0';                  // Scheinwerfer
      ctx.fillRect(11, -5.5, 2, 3); ctx.fillRect(11, 2.5, 2, 3);
    } else {
      wheel(ctx, 10, -8.5, 9, 5); wheel(ctx, 10, 8.5, 9, 5);
      wheel(ctx, -10, -8.5, 9, 5); wheel(ctx, -10, 8.5, 9, 5);
      ctx.fillStyle = color;
      rrect(ctx, -15.5, -8.5, 31, 17, 3); ctx.fill();
      ctx.fillStyle = dark;                       // Dach mit Dachträger
      rrect(ctx, -9, -6.5, 15, 13, 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 1;
      for (var k = -6; k <= 4; k += 3.3) { ctx.beginPath(); ctx.moveTo(k, -5.5); ctx.lineTo(k, 5.5); ctx.stroke(); }
      ctx.fillStyle = '#1b2433';
      rrect(ctx, 6, -6.5, 3.5, 13, 1); ctx.fill();
      ctx.fillStyle = '#222';                     // Reserverad
      ctx.beginPath(); ctx.arc(-16, 0, 4, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff6b0';
      ctx.fillRect(14, -7, 2, 3.5); ctx.fillRect(14, 3.5, 2, 3.5);
    }
    if (opts.flame) {                             // Auspuffflammen bei Vollgas
      var fl = opts.flame * (0.75 + Math.random() * 0.5);
      [-Wd / 4, Wd / 4].forEach(function (yy) {
        ctx.fillStyle = 'rgba(255,120,20,0.9)';
        ctx.beginPath(); ctx.moveTo(-L / 2, yy - 2.6); ctx.lineTo(-L / 2 - 12 * fl, yy); ctx.lineTo(-L / 2, yy + 2.6); ctx.fill();
        ctx.fillStyle = 'rgba(255,240,140,0.95)';
        ctx.beginPath(); ctx.moveTo(-L / 2, yy - 1.3); ctx.lineTo(-L / 2 - 6 * fl, yy); ctx.lineTo(-L / 2, yy + 1.3); ctx.fill();
      });
    }
    if (opts.brake) {                             // Bremslichter
      ctx.fillStyle = '#ff2a2a';
      ctx.fillRect(-L / 2 - 1, -Wd / 2 + 1.5, 2.5, 3);
      ctx.fillRect(-L / 2 - 1, Wd / 2 - 4.5, 2.5, 3);
    }
    ctx.restore();
  }

  return { W: W, H: H, THEMES: THEMES, drawTrack: drawTrack, featureRect: featureRect, distToTrack: distToTrack, rng: rng, hash: hash, drawCar: drawCar, shade: shade, rrect: rrect };
})();
