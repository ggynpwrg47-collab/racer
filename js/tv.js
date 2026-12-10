/* Couch Racer – TV. Hier läuft das komplette Rennen, die Handys schicken nur
 * Lenk-/Gas-/Brems-Eingaben und bekommen ihren aktuellen Zustand. */
(function () {
  var MAX_PLAYERS = 8;
  var COLORS = ['#ff4d6d', '#ffd23f', '#3ddc97', '#4cc9f0', '#b17cff', '#ff8c42', '#f15bb5', '#a0e426'];
  var BOTS = [['🤖', 'Robo-Rita'], ['🦾', 'Kolben-Karl'], ['👾', 'Turbo-Tina'], ['🛸', 'Blech-Bernd']];
  var POINTS = [10, 8, 6, 5, 4, 3, 2, 1];
  var LAP_CHOICES = [2, 3, 5];
  var DT = 1 / 60;

  var app = document.getElementById('app');
  var stage = document.getElementById('stage');
  var cv = document.getElementById('cv');
  var ctx = cv.getContext('2d');
  var hud = document.getElementById('hud');
  var banner = document.getElementById('banner');

  var code = null;
  var net = null;
  var players = [];          // Reihenfolge = Beitrittsreihenfolge
  var connToPid = {};
  var vipId = null;
  var phase = 'connecting';  // connecting | lobby | race | results | error
  var can3d = typeof View3D !== 'undefined' && View3D.supported();
  var VIEWS = can3d ? ['3d', 'chase', '2d'] : ['2d'];
  var VIEW_NAMES = { '2d': '2D von oben', '3d': '3D-Übersicht', chase: '3D-Verfolger' };
  var settings = { track: TRACKS[0].id, laps: 3, bots: 0, view: VIEWS[0] };
  var use3d = false;
  var gl = document.getElementById('gl');
  var vpov = document.getElementById('vpov');
  var race = null;
  var paused = false;
  var botPoints = {};        // Gesamtpunkte der Computerfahrer
  var results = null;
  var resultsTimer = null;
  var view = { s: 1, ox: 0, oy: 0, dpr: 1 };
  var bg = null, skid = null, skidCtx = null;
  var particles = [];
  var acc = 0, lastTs = 0, lastHud = 0, lastStatus = 0, lastBumpSound = 0;
  var previews = {};

  /* ------------------------------------------------------------ Hilfen */
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function getPlayer(pid) {
    for (var i = 0; i < players.length; i++) if (players[i].id === pid) return players[i];
    return null;
  }
  function connected() {
    return players.filter(function (p) { return p.connId; });
  }
  function carOf(pid) {
    if (!race) return null;
    for (var i = 0; i < race.cars.length; i++) if (race.cars[i].id === pid) return race.cars[i];
    return null;
  }
  function fmtTime(t) {
    if (t == null) return '–';
    var m = Math.floor(t / 60), s = t - m * 60;
    return (m ? m + ':' + (s < 10 ? '0' : '') : '') + s.toFixed(1) + (m ? '' : ' s');
  }
  function freeColor() {
    for (var i = 0; i < COLORS.length; i++) {
      if (!players.some(function (p) { return p.color === COLORS[i]; })) return COLORS[i];
    }
    return COLORS[players.length % COLORS.length];
  }
  function stars(n) {
    return '<span class="stars">' + '★★★'.slice(0, n) + '<i>' + '★★★'.slice(n) + '</i></span>';
  }

  function joinUrl() {
    var base = location.href.split('#')[0].split('?')[0].replace(/[^\/]*$/, '');
    return base + 'play.html?room=' + code + (Net.isLocal() ? '&local' : '');
  }

  /* ------------------------------------------------------------ Raum */
  var CONNECT_TIMEOUT_MS = 15000;

  function openRoom() {
    phase = 'connecting';
    render();
    if (!Net.isLocal()) {
      if (typeof Peer === 'undefined') return fail('lib');
      if (!window.RTCPeerConnection && !window.webkitRTCPeerConnection) return fail('webrtc');
    }
    setTimeout(function () { if (phase === 'connecting') fail('timeout'); }, CONNECT_TIMEOUT_MS);
    code = Net.makeCode();
    net = Net.host(code, {
      onOpen: function () {
        if (phase === 'connecting') { phase = 'lobby'; render(); }
      },
      onError: function (err) {
        var type = err && err.type;
        if (type === 'unavailable-id') {          // Code zufällig vergeben → neuen nehmen
          net.close();
          openRoom();
        } else if (phase === 'connecting') {
          fail(type === 'browser-incompatible' ? 'webrtc' : (type === 'init' ? 'lib' : 'server'), type + (err && err.message ? ': ' + err.message : ''));
        }
      },
      onConnect: function () {},
      onData: handleMessage,
      onClose: function (cid) {
        var pid = connToPid[cid];
        delete connToPid[cid];
        var p = pid && getPlayer(pid);
        if (!p || p.connId !== cid) return;
        p.connId = null;
        p.input = { s: 0, g: 0, b: 0 };
        var c = carOf(p.id);
        if (c) { c.input = p.input; c.active = false; }
        if (phase === 'lobby') players = players.filter(function (x) { return x !== p; });
        pickVip();
        broadcast();
        if (phase === 'lobby') render();
      }
    });
  }

  function fail(reason, detail) {
    if (net) { try { net.close(); } catch (e) {} net = null; }
    phase = 'error';
    render({ reason: reason, detail: detail });
  }

  function browserInfo() {
    var m = navigator.userAgent.match(/(Chrome|Chromium|Firefox|Version)\/(\d+)/);
    var tv = /Tizen/.test(navigator.userAgent) ? 'Samsung Tizen' : /Web0S|webOS/.test(navigator.userAgent) ? 'LG webOS' : /AFT|Silk/.test(navigator.userAgent) ? 'Fire TV' : '';
    return (tv ? tv + ', ' : '') + (m ? m[1] + ' ' + m[2] : 'unbekannter Browser');
  }

  function pickVip() {
    var v = getPlayer(vipId);
    if (v && v.connId) return;
    var c = connected();
    vipId = c.length ? c[0].id : null;
  }

  /* ------------------------------------------------------------ Nachrichten */
  function handleMessage(cid, msg) {
    if (!msg || typeof msg !== 'object') return;

    if (msg.t === 'join') {
      var pid = String(msg.pid || '').slice(0, 40);
      if (!pid) return;
      var p = getPlayer(pid);
      if (!p) {
        if (players.length >= MAX_PLAYERS) {
          net.send(cid, { t: 'full' });
          return;
        }
        p = { id: pid, points: 0, wins: 0, color: freeColor(), car: 'flitzer', sens: 0, input: { s: 0, g: 0, b: 0 }, fresh: true };
        players.push(p);
        Sound.join();
      }
      if (p.connId && p.connId !== cid) delete connToPid[p.connId];
      p.name = String(msg.name || '').trim().slice(0, 12) || 'Fahrer';
      p.avatar = String(msg.avatar || '🙂').slice(0, 8);
      if (msg.car && phase !== 'race') p.car = getCar(msg.car).id;
      p.connId = cid;
      connToPid[cid] = pid;
      var c = carOf(pid);
      if (c) { c.active = true; c.input = p.input; }
      pickVip();
      broadcast();
      if (phase === 'lobby') render();
      return;
    }

    var player = getPlayer(connToPid[cid]);
    if (!player) return;
    var isVip = player.id === vipId;
    var t = msg.t;

    if (t === 'in') {
      var inp = player.input;
      inp.s = Math.max(-1, Math.min(1, +msg.s || 0));
      inp.g = Math.max(0, Math.min(1, +msg.g || 0));     // Teilgas 0..1
      inp.b = msg.b ? 1 : 0;
      return;
    }
    if (t === 'opt') {
      player.sens = [0, 1, 2].indexOf(msg.sens) >= 0 ? msg.sens : 0;
      var oc = carOf(player.id);
      if (oc) oc.sens = player.sens;
      return;
    }
    if (t === 'car') {
      if (!(phase === 'race' && carOf(player.id))) player.car = getCar(msg.car).id;
      broadcast();
      if (phase === 'lobby') render();
    } else if (t === 'set' && isVip && phase === 'lobby') {
      if (msg.track) settings.track = getTrack(msg.track).id;
      if (LAP_CHOICES.indexOf(msg.laps) >= 0) settings.laps = msg.laps;
      if (msg.bots >= 0 && msg.bots <= 4) settings.bots = msg.bots | 0;
      if (VIEWS.indexOf(msg.view) >= 0) settings.view = msg.view;
      broadcast();
      render();
    } else if (t === 'view' && isVip && VIEWS.indexOf(msg.view) >= 0) {
      setView(msg.view);
    } else if (t === 'start' && isVip && phase === 'lobby') {
      startRace();
    } else if (t === 'pause' && phase === 'race') {
      pause();
    } else if (t === 'resume') {
      resume();
    } else if (t === 'menu' && isVip && (phase === 'race' || phase === 'results')) {
      toLobby();
    } else if (t === 'again' && isVip && phase === 'results') {
      startRace();
    }
  }

  function sendState(p) {
    if (!p.connId) return;
    var s = {
      t: 'state', phase: phase, paused: paused, vip: p.id === vipId,
      me: { name: p.name, avatar: p.avatar, color: p.color, car: p.car, points: p.points },
      settings: settings, inRace: !!carOf(p.id), views: VIEWS,
      players: connected().map(function (x) {
        return { name: x.name, avatar: x.avatar, color: x.color, car: x.car, vip: x.id === vipId };
      })
    };
    if (phase === 'results' && results) {
      var mine = null;
      results.rows.forEach(function (r) { if (r.id === p.id) mine = r; });
      s.res = {
        track: results.track, mine: mine,
        top: results.rows.slice(0, 8).map(function (r) {
          return { place: r.place, name: r.name, avatar: r.avatar, color: r.color, time: r.time, me: r.id === p.id };
        })
      };
    }
    net.send(p.connId, s);
  }
  function broadcast() { if (net) players.forEach(sendState); }

  // Kurzer Status während des Rennens (Platz, Runde) – 5× pro Sekunde
  function sendStatus() {
    if (!race || !net) return;
    race.cars.forEach(function (c) {
      if (c.bot) return;
      var p = getPlayer(c.id);
      if (!p || !p.connId) return;
      net.send(p.connId, {
        t: 'rs', ph: race.phase, cd: Math.ceil(race.countdown), pos: c.pos, n: race.cars.length,
        lap: Math.max(1, Math.min(c.lap, race.laps)), laps: race.laps, fin: c.finished,
        last: c.lastLap, best: c.bestLap, onRoad: c.onRoad, paused: paused,
        air: c.air, boost: c.boostT > 0, rev: c.reversing
      });
    });
  }

  /* ------------------------------------------------------------ Ablauf */
  function startRace() {
    var humans = connected();
    if (!humans.length && !settings.bots) return;
    clearTimeout(resultsTimer);
    // Wer in der Gesamtwertung vorne liegt, startet weiter hinten
    humans.sort(function (a, b) { return a.points - b.points; });
    var entrants = humans.map(function (p) {
      p.input = { s: 0, g: 0, b: 0 };
      return { id: p.id, name: p.name, avatar: p.avatar, color: p.color, car: p.car, sens: p.sens, bot: false };
    });
    var nb = Math.min(settings.bots, MAX_PLAYERS - entrants.length);
    var used = entrants.map(function (e) { return e.color; });
    for (var i = 0; i < nb; i++) {
      var col = COLORS.filter(function (c) { return used.indexOf(c) < 0; })[0] || COLORS[i];
      used.push(col);
      entrants.push({ id: 'bot' + i, name: BOTS[i][1], avatar: BOTS[i][0], color: col, car: CARS[i % CARS.length].id, bot: true });
    }
    race = Race.create(getTrack(settings.track), settings.laps, entrants);
    race.cars.forEach(function (c) {
      var p = getPlayer(c.id);
      if (p) { c.input = p.input; c.active = !!p.connId; }
    });
    phase = 'race';
    paused = false;
    results = null;
    particles = [];
    acc = 0;
    app.innerHTML = '';
    stage.classList.remove('hidden');
    prepare3d();
    resize();
    Sound.engineStart();
    broadcast();
    hideBanner();
  }

  function showResults() {
    if (!race) return;
    var rows = race.order.map(function (c, i) {
      var place = i + 1;
      var gain = POINTS[i] || 0;
      if (!c.finished) gain = Math.min(gain, 1);   // nicht ins Ziel gekommen
      var total;
      if (c.bot) {
        botPoints[c.name] = (botPoints[c.name] || 0) + gain;
        total = botPoints[c.name];
      } else {
        var p = getPlayer(c.id);
        if (p) { p.points += gain; if (place === 1) p.wins++; total = p.points; }
      }
      return { id: c.id, place: place, name: c.name, avatar: c.avatar, color: c.color, car: c.def.id,
        time: c.finished ? c.finishT : null, best: c.bestLap, gain: gain, total: total || gain, bot: !!c.bot };
    });
    results = { track: race.track.name, icon: race.track.icon, rows: rows };
    phase = 'results';
    hud.innerHTML = '';
    Sound.engineStop();
    Sound.fanfare();
    hideBanner();
    render();
    broadcast();
  }

  function toLobby() {
    clearTimeout(resultsTimer);
    race = null;
    paused = false;
    Sound.engineStop();
    stage.classList.add('hidden');
    vpov.innerHTML = ''; vpov.__html = '';
    phase = 'lobby';
    players = players.filter(function (p) { return p.connId; });
    pickVip();
    render();
    broadcast();
  }

  function pause() {
    if (paused || phase !== 'race') return;
    paused = true;
    Sound.engineSet(0);
    render();
    broadcast();
    sendStatus();
  }

  function resume() {
    if (!paused) return;
    paused = false;
    if (race && race.phase === 'race') {
      race.freeze = 1.5;
      showBanner('Weiter!', 1400, 'go');
    }
    render();
    broadcast();
    sendStatus();
  }

  /* ------------------------------------------------------------ Spielschleife */
  function frame(ts) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.05, lastTs ? (ts - lastTs) / 1000 : 0);
    lastTs = ts;
    if (!race || (phase !== 'race' && phase !== 'results')) return;
    if (!paused) {
      acc += dt;
      var n = 0;
      while (acc >= DT && n < 5) {
        Race.step(race, DT);
        handleEvents();
        updateEffects();
        acc -= DT;
        n++;
      }
      if (n === 5) acc = 0;
    }
    draw();
    if (ts - lastHud > 200) {
      lastHud = ts;
      if (phase === 'race') renderHud();
      sendStatus();
      var avg = 0;
      race.cars.forEach(function (c) { avg += c.speed / c.phys.top; });
      Sound.engineSet(paused || phase !== 'race' ? 0 : Math.min(1, avg / race.cars.length));
    }
  }

  function handleEvents() {
    var ev = race.events;
    for (var i = 0; i < ev.length; i++) {
      var e = ev[i];
      if (e.type === 'count') {
        Sound.count();
        showBanner(String(e.n), 900, 'count c' + e.n);
      } else if (e.type === 'go') {
        Sound.go();
        showBanner('LOS!', 1000, 'go');
      } else if (e.type === 'final') {
        Sound.finalLap();
        showBanner('Letzte Runde!', 1800, 'final');
      } else if (e.type === 'lap') {
        if (!e.car.bot) Sound.lap();
      } else if (e.type === 'finish') {
        Sound.finish();
        if (e.car.pos === 1 || race.cars.filter(function (c) { return c.finished; }).length === 1) {
          showBanner('🏁 ' + esc(e.car.name) + ' gewinnt!', 2600, 'win');
        }
      } else if (e.type === 'boost') {
        Sound.boost();
        buzzPhone(e.car, 60);
      } else if (e.type === 'jump') {
        Sound.jump();
      } else if (e.type === 'land') {
        Sound.land(e.s);
        buzzPhone(e.car, Math.min(140, 40 + e.s / 4));
      } else if (e.type === 'bump') {
        var now = performance.now();
        if (now - lastBumpSound > 120) { lastBumpSound = now; Sound.bump(e.s); }
        var p = getPlayer(e.car.id);
        if (p && p.connId) net.send(p.connId, { t: 'bump', s: Math.round(e.s) });
      } else if (e.type === 'end') {
        renderHud();
        resultsTimer = setTimeout(showResults, 2800);
      }
    }
    ev.length = 0;
  }

  /* ------------------------------------------------------------ Ansicht (2D / 3D) */
  function prepare3d() {
    use3d = false;
    if (settings.view !== '2d' && race && View3D.init(gl, vpov)) {
      try {
        View3D.build(race.track);
        use3d = true;
      } catch (e) {
        window.__crErrors.push('3D: ' + (e && e.message));
      }
    }
    gl.classList.toggle('hidden', !use3d);
    hud.classList.toggle('hud3d', use3d);
    cv.classList.toggle('hidden', use3d);
    vpov.innerHTML = '';
    vpov.__html = '';
  }

  function setView(v) {
    settings.view = v;
    if (race) { prepare3d(); resize(); }
    if (phase === 'race') showBanner(VIEW_NAMES[v], 1200, 'final');
    if (phase === 'lobby') render();
    broadcast();
  }

  // Wer bekommt in der Verfolger-Ansicht eine eigene Kamera? (nur bis 4 Fahrer)
  function chaseIds() {
    var ids = race.cars.filter(function (c) { return !c.bot; }).map(function (c) { return c.id; });
    return ids.length <= 4 ? ids : [];
  }

  function buzzPhone(c, s) {
    var p = !c.bot && getPlayer(c.id);
    if (p && p.connId) net.send(p.connId, { t: 'bump', s: s * 4 });
  }

  /* ------------------------------------------------------------ Zeichnen */
  function resize() {
    if (!race) return;
    var w = window.innerWidth, h = window.innerHeight;
    var dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    if (w * dpr > 2560) dpr = 2560 / w;
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    cv.style.width = w + 'px';
    cv.style.height = h + 'px';
    var s = Math.min(cv.width / Draw.W, cv.height / Draw.H);
    view = { s: s, ox: (cv.width - Draw.W * s) / 2, oy: (cv.height - Draw.H * s) / 2, dpr: dpr };
    if (use3d) View3D.resize(w, h, dpr);
    bg = document.createElement('canvas');
    bg.width = cv.width; bg.height = cv.height;
    var b = bg.getContext('2d');
    b.fillStyle = '#0b0d14';
    b.fillRect(0, 0, bg.width, bg.height);
    b.setTransform(s, 0, 0, s, view.ox, view.oy);
    Draw.drawTrack(b, race.track);
    // Streifen für die Rangliste
    var g = b.createLinearGradient(0, 0, 440, 0);
    g.addColorStop(0, 'rgba(8,10,20,0.82)');
    g.addColorStop(0.85, 'rgba(8,10,20,0.6)');
    g.addColorStop(1, 'rgba(8,10,20,0)');
    b.fillStyle = g;
    b.fillRect(0, 0, 440, Draw.H);
    skid = document.createElement('canvas');
    skid.width = cv.width; skid.height = cv.height;
    skidCtx = skid.getContext('2d');
    skidCtx.setTransform(s, 0, 0, s, view.ox, view.oy);
    skidCtx.lineCap = 'round';
    var css = function (v) { return (v / dpr) + 'px'; };
    hud.style.left = css(view.ox);
    hud.style.top = css(view.oy);
    hud.style.width = css(400 * s);
    hud.style.height = css(Draw.H * s);
    hud.style.fontSize = css(21 * s);
    banner.style.fontSize = css(120 * s);
    renderHud();
  }
  window.addEventListener('resize', function () { resize(); });

  function updateEffects() {
    var th = Draw.THEMES[race.track.theme];
    race.cars.forEach(function (c) {
      var fx = Math.cos(c.a), fy = Math.sin(c.a), back = c.def.len / 2 - 5, side = c.def.wid / 2 - 2;
      var rx = c.x - fx * back, ry = c.y - fy * back;
      var lx = rx + fy * side, ly = ry - fx * side, qx = rx - fy * side, qy = ry + fx * side;
      var skidding = c.onRoad && c.speed > 80 && (c.slip > 55 || (c.braking && c.speed > 200));
      if (skidding && c.sk) {
        skidCtx.strokeStyle = race.track.theme === 'snow' ? 'rgba(60,80,110,0.25)' : 'rgba(0,0,0,0.28)';
        skidCtx.lineWidth = 3.5;
        skidCtx.beginPath();
        skidCtx.moveTo(c.sk[0], c.sk[1]); skidCtx.lineTo(lx, ly);
        skidCtx.moveTo(c.sk[2], c.sk[3]); skidCtx.lineTo(qx, qy);
        skidCtx.stroke();
      }
      c.sk = skidding ? [lx, ly, qx, qy] : null;
      if (!c.onRoad && c.speed > 70 && particles.length < 260 && Math.random() < 0.6) {
        particles.push({ x: rx + (Math.random() - 0.5) * 8, y: ry + (Math.random() - 0.5) * 8,
          vx: -fx * 30 + (Math.random() - 0.5) * 40, vy: -fy * 30 + (Math.random() - 0.5) * 40,
          life: 0.7, max: 0.7, r: 4 + Math.random() * 4, col: th.runoff });
      }
      if (skidding && particles.length < 260 && Math.random() < 0.25) {
        particles.push({ x: rx, y: ry, vx: (Math.random() - 0.5) * 30, vy: (Math.random() - 0.5) * 30,
          life: 0.5, max: 0.5, r: 5, col: 'rgba(230,230,230,1)' });
      }
    });
    for (var i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.life -= DT;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      p.x += p.vx * DT; p.y += p.vy * DT;
      p.r += 10 * DT;
    }
  }

  function draw() {
    if (use3d) {
      var follow = settings.view === 'chase' ? chaseIds() : [];
      hud.classList.toggle('hidden', follow.length > 0 && phase === 'race');
      var hudFrac = (400 * view.s / view.dpr + view.ox / view.dpr) / window.innerWidth;
      View3D.render(race, follow.length ? 'chase' : 'overview', follow, phase === 'race' ? hudFrac : 0);
      return;
    }
    hud.classList.remove('hidden');
    var s = view.s;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(bg, 0, 0);
    ctx.drawImage(skid, 0, 0);
    ctx.setTransform(s, 0, 0, s, view.ox, view.oy);
    // Staub & Rauch
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      ctx.globalAlpha = 0.55 * p.life / p.max;
      ctx.fillStyle = p.col;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill();
    }
    ctx.globalAlpha = 1;
    var cars = race.cars.slice().sort(function (a, b) { return (b.finished ? 1 : 0) - (a.finished ? 1 : 0) || b.pos - a.pos; });
    cars.forEach(function (c) {
      var al = c.finished && phase === 'race' ? 0.5 : 1;
      if (c.z > 0) {                      // im Sprung: Schatten am Boden, Auto größer
        ctx.globalAlpha = 0.25 * al;
        ctx.fillStyle = '#000';
        ctx.beginPath(); ctx.ellipse(c.x + c.z * 0.25, c.y + c.z * 0.35, c.def.len / 2, c.def.wid / 2, c.a, 0, 7); ctx.fill();
        ctx.globalAlpha = 1;
      }
      if (c.boostT > 0) {                 // Turbo-Schimmer
        ctx.globalAlpha = Math.min(1, c.boostT) * 0.45 * al;
        ctx.fillStyle = '#ffb300';
        ctx.beginPath(); ctx.ellipse(c.x, c.y, c.def.len * 0.8, c.def.wid * 0.9, c.a, 0, 7); ctx.fill();
        ctx.globalAlpha = 1;
      }
      Draw.drawCar(ctx, c.def, c.color, c.x, c.y, c.a, { brake: c.braking, alpha: al, flame: c.flame ? (c.boostT > 0 ? 1.6 : 1) : 0, scale: 1 + c.z / 70 });
    });
    // Namensschilder
    ctx.font = '800 12px "Nunito", "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    cars.forEach(function (c) {
      var label = c.name;
      var w = ctx.measureText(label).width + 10, x = c.x, y = c.y - 24 - c.z * 0.4;
      ctx.globalAlpha = c.finished && phase === 'race' ? 0.5 : 0.92;
      ctx.fillStyle = c.color;
      Draw.rrect(ctx, x - w / 2, y - 8, w, 16, 8);
      ctx.fill();
      ctx.fillStyle = '#10131f';
      ctx.fillText(label, x, y + 1);
      if (!c.bot && !c.active) { ctx.fillText('📵', x + w / 2 + 10, y); }
    });
    ctx.globalAlpha = 1;
  }

  function renderHud() {
    if (!race) return;
    var t = race.track;
    var leader = race.order[0];
    var lap = Math.max(1, Math.min(leader ? leader.lap : 1, race.laps));
    var rows = race.order.map(function (c) {
      var st;
      if (c.finished) st = '🏁 ' + fmtTime(c.finishT);
      else st = 'R ' + Math.max(1, Math.min(c.lap, race.laps));
      return '<div class="hrow' + (c.finished ? ' fin' : '') + (!c.bot && !c.active ? ' off' : '') + '">' +
        '<span class="hp">' + c.pos + '</span><span class="hc" style="background:' + c.color + '"></span>' +
        '<span class="ha">' + esc(c.avatar) + '</span><span class="hn">' + esc(c.name) + '</span>' +
        '<span class="hs">' + st + '</span></div>';
    }).join('');
    var wait = '';
    if (race.firstFinishT != null && race.phase === 'race') {
      var left = Math.max(0, Math.ceil(race.finishWait - (race.t - race.firstFinishT)));
      wait = '<div class="hwait">⏱ Noch ' + left + ' s bis Rennende</div>';
    }
    hud.innerHTML =
      '<div class="hlogo logo">Couch Racer</div>' +
      '<div class="htrack">' + t.icon + ' ' + esc(t.name) + '</div>' +
      '<div class="hbig"><span>Runde <b>' + lap + '</b>/' + race.laps + '</span><span class="htime">' + fmtTime(race.t) + '</span></div>' +
      wait +
      '<div class="hlist">' + rows + '</div>' +
      '<div class="hfoot">Raum <b>' + code + '</b> · P = Pause' + (VIEWS.length > 1 ? ' · V = Ansicht' : '') + '</div>';
  }

  var bannerTimer = null;
  function showBanner(html, ms, cls) {
    clearTimeout(bannerTimer);
    banner.className = '';
    void banner.offsetWidth;            // Animation neu starten
    banner.innerHTML = '<span>' + html + '</span>';
    banner.className = 'show ' + (cls || '');
    bannerTimer = setTimeout(hideBanner, ms);
  }
  function hideBanner() { banner.className = ''; }

  /* ------------------------------------------------------------ Darstellung (HTML) */
  function topbar(right) {
    return '<div class="topbar"><span class="logo">Couch Racer</span><span>' + (right || '') +
      ' <button class="icon-btn" id="mute" title="Ton an/aus (M)">' + (Sound.isOn() ? '🔊' : '🔇') + '</button></span></div>';
  }

  function render(extra) {
    if (phase === 'connecting') {
      app.innerHTML = topbar() + '<div class="msg">Raum wird geöffnet …</div>';
    } else if (phase === 'error') {
      renderError(extra || {});
    } else if (phase === 'lobby') {
      renderLobby();
    } else if (phase === 'race') {
      app.innerHTML = paused ? pauseHtml() : '';
    } else if (phase === 'results') {
      renderResults();
    }
    var m = document.getElementById('mute');
    if (m) m.onclick = toggleMute;
    var rb = document.getElementById('resumeBtn');
    if (rb) rb.onclick = resume;
    var mb = document.getElementById('menuBtn');
    if (mb) mb.onclick = toLobby;
  }

  function toggleMute() {
    var on = Sound.toggle();
    var m = document.getElementById('mute');
    if (m) m.textContent = on ? '🔊' : '🔇';
  }

  var ERRORS = {
    lib: ['Dieser Browser ist zu alt für Couch Racer 😕', 'Die Verbindungs-Bibliothek konnte nicht geladen werden.'],
    webrtc: ['Dieser TV-Browser kann keine Direktverbindungen (WebRTC) 😕', 'Die Handys können sich mit diesem Browser leider nicht verbinden.'],
    timeout: ['Der Raum konnte nicht geöffnet werden ⏳', 'Der Vermittlungsdienst hat nicht geantwortet. Ist das Gerät mit dem Internet verbunden?'],
    server: ['Keine Verbindung zum Vermittlungsdienst 😕', 'Ist das Gerät mit dem Internet verbunden? Manchmal hilft es, es in ein paar Minuten nochmal zu versuchen.']
  };

  function renderError(e) {
    var msg = ERRORS[e.reason] || ERRORS.server;
    var tips = e.reason === 'server' || e.reason === 'timeout'
      ? '<li>Seite neu laden</li><li>Router/WLAN prüfen</li><li>Alternativ: Laptop per HDMI oder einen Chrome-Tab auf den Fernseher streamen</li>'
      : '<li>Laptop per HDMI an den Fernseher anschließen und die Seite dort öffnen</li>' +
        '<li>Oder in Chrome am Laptop/Handy „Streamen“ (Chromecast / Google TV)</li>' +
        '<li>Oder einen Fire TV Stick mit Silk-Browser nutzen</li>';
    app.innerHTML = topbar() + '<div class="msg">' + msg[0] +
      '<div class="sub">' + msg[1] + '</div>' +
      '<ul class="sub" style="text-align:left;margin-top:1em">' + tips + '</ul>' +
      '<div class="sub"><button class="icon-btn" onclick="location.reload()">🔄 Nochmal versuchen</button></div>' +
      '<div class="sub tiny">Technische Info: ' + esc(browserInfo()) + ' · ' + esc(e.reason || '') +
      (e.detail ? ' · ' + esc(e.detail) : '') + (window.__crErrors && window.__crErrors.length ? ' · ' + esc(window.__crErrors.join(' | ')) : '') + '</div></div>';
  }

  function pauseHtml() {
    var vip = getPlayer(vipId);
    return '<div class="pause-ov"><div class="big">⏸</div><h2>Pause</h2>' +
      '<div class="pause-btns"><button class="icon-btn" id="resumeBtn">▶ Weiter</button>' +
      '<button class="icon-btn" id="menuBtn">🏠 Zur Streckenwahl</button></div>' +
      '<div class="hint">' + (vip ? esc(vip.name) + ' 👑 kann am Handy fortsetzen oder das Rennen beenden.' : '') +
      '<br>Tastatur: <b>P</b> = Weiter · <b>Esc</b> = Rennen beenden</div></div>';
  }

  function trackPreview(track) {
    if (previews[track.id]) return previews[track.id];
    var c = document.createElement('canvas');
    c.width = 640; c.height = 360;
    var x = c.getContext('2d');
    x.scale(640 / Draw.W, 360 / Draw.H);
    Draw.drawTrack(x, track);
    previews[track.id] = c.toDataURL('image/jpeg', 0.85);
    return previews[track.id];
  }

  function standings() {
    var list = connected().map(function (p) { return { name: p.name, avatar: p.avatar, color: p.color, pts: p.points, wins: p.wins }; });
    Object.keys(botPoints).forEach(function (n) {
      var b = BOTS.filter(function (x) { return x[1] === n; })[0];
      list.push({ name: n, avatar: b ? b[0] : '🤖', color: '#888', pts: botPoints[n], wins: 0 });
    });
    return list.filter(function (x) { return x.pts > 0; }).sort(function (a, b) { return b.pts - a.pts; });
  }

  function renderLobby() {
    var url = joinUrl();
    var qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    var slots = '';
    for (var i = 0; i < MAX_PLAYERS; i++) {
      var p = players[i];
      if (p) {
        var car = getCar(p.car);
        slots += '<div class="pslot' + (p.fresh ? ' pop' : '') + '" style="border-color:' + p.color + '">' +
          '<div class="av">' + esc(p.avatar) + '</div><div class="nm">' + esc(p.name) + '</div>' +
          '<div class="cr" style="color:' + p.color + '">' + car.emoji + ' ' + car.name + '</div>' +
          (p.id === vipId ? '<div class="crown">👑</div>' : '') + '</div>';
        p.fresh = false;
      } else {
        slots += '<div class="pslot empty"><div class="av">＋</div></div>';
      }
    }
    var t = getTrack(settings.track);
    var vip = getPlayer(vipId);
    var hint = players.length
      ? '<b>' + esc(vip ? vip.name : '') + '</b> 👑 wählt am Handy Strecke und Runden und startet das Rennen. Jeder wählt sein Auto.'
      : 'Scannt den QR-Code mit dem Handy, um mitzufahren.';
    var st = standings();
    var cup = st.length ? '<div class="cup"><b>🏆 Gesamtwertung</b> ' + st.map(function (x, k) {
      return '<span>' + (k + 1) + '. ' + esc(x.avatar) + ' ' + esc(x.name) + ' <b>' + x.pts + '</b></span>';
    }).join('') + '</div>' : '';
    app.innerHTML = topbar('Raum ' + code) +
      '<div class="lobby">' +
      '<div class="join-box"><div class="qr">' + qr.createSvgTag({ cellSize: 6, margin: 1, scalable: true }) + '</div>' +
      '<div class="url">' + esc(url.replace(/^https?:\/\//, '')) + '</div>' +
      '<div class="code-label">Raum-Code</div><div class="code">' + code + '</div></div>' +
      '<div class="lobby-right">' +
      '<div class="track-card"><img src="' + trackPreview(t) + '" alt="">' +
      '<div class="tinfo"><div class="tname">' + t.icon + ' ' + esc(t.name) + '</div>' +
      '<div class="tdesc">' + esc(t.desc) + '</div>' +
      '<div class="tmeta"><span>Schwierigkeit ' + stars(t.diff) + '</span><span>🔁 ' + settings.laps + ' Runden</span>' +
      '<span>🤖 ' + (settings.bots ? settings.bots + ' Computer-Gegner' : 'keine Computer-Gegner') + '</span>' +
      '<span>🎥 ' + VIEW_NAMES[settings.view] + (VIEWS.length > 1 ? ' <small class="muted">(V)</small>' : '') + '</span></div></div></div>' +
      '<div class="player-grid">' + slots + '</div>' +
      '<div class="hint">' + hint + '</div>' + cup +
      '</div></div>';
  }

  function renderResults() {
    var r = results;
    var pod = [1, 0, 2].map(function (k) {
      var x = r.rows[k];
      if (!x) return '<div class="pod empty"></div>';
      return '<div class="pod p' + (k + 1) + '"><div class="pav">' + esc(x.avatar) + '</div>' +
        '<div class="pnm" style="color:' + x.color + '">' + esc(x.name) + '</div>' +
        '<div class="ptm">' + (x.time != null ? fmtTime(x.time) : 'nicht im Ziel') + '</div>' +
        '<div class="pblock">' + (k + 1) + '</div></div>';
    }).join('');
    var rows = r.rows.map(function (x) {
      return '<tr><td class="pl">' + x.place + '.</td><td><span class="dot" style="background:' + x.color + '"></span>' +
        esc(x.avatar) + ' ' + esc(x.name) + '</td><td>' + getCar(x.car).emoji + ' ' + getCar(x.car).name + '</td>' +
        '<td>' + (x.time != null ? fmtTime(x.time) : '–') + '</td><td>' + fmtTime(x.best) + '</td>' +
        '<td class="gain">+' + x.gain + '</td><td class="tot">' + x.total + '</td></tr>';
    }).join('');
    var vip = getPlayer(vipId);
    app.innerHTML = '<div class="results">' + topbar(r.icon + ' ' + esc(r.track)) +
      '<div class="res-grid"><div class="podium">' + pod + '</div>' +
      '<table class="rtable"><tr><th></th><th>Fahrer</th><th>Auto</th><th>Zeit</th><th>Beste Runde</th><th>Punkte</th><th>Gesamt</th></tr>' + rows + '</table></div>' +
      '<div class="hint">' + (vip ? '<b>' + esc(vip.name) + '</b> 👑 wählt am Handy: <b>Nochmal</b> oder <b>andere Strecke</b>.' : '') +
      ' Tastatur: <b>Enter</b> = Nochmal · <b>Esc</b> = Streckenwahl</div></div>';
  }

  /* ------------------------------------------------------------ Tastatur */
  document.addEventListener('keydown', function (e) {
    var k = e.key;
    if (k === 'f' || k === 'F') {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen();
      else if (document.exitFullscreen) document.exitFullscreen();
    } else if (k === 'm' || k === 'M') {
      toggleMute();
    } else if (k === 'v' || k === 'V') {
      if (phase === 'lobby' || phase === 'race') setView(VIEWS[(VIEWS.indexOf(settings.view) + 1) % VIEWS.length]);
    } else if (k === 'p' || k === 'P') {
      if (paused) resume(); else pause();
    } else if (k === 'Escape') {
      if (phase === 'race' && !paused) pause();
      else if (phase === 'race' || phase === 'results') toLobby();
    } else if (k === 'Enter') {
      if (phase === 'lobby') startRace();
      else if (phase === 'results') startRace();
      else if (paused) resume();
    }
  });

  requestAnimationFrame(frame);
  openRoom();
})();
