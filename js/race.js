/* Rennen: Fahrphysik, Runden, Platzierung, Computerfahrer.
 * Kein DOM – läuft auch ohne Browser (zum Testen mit Node). */
var Race = (function () {
  var COUNTDOWN = 3.2;       // Sekunden bis „Los!“
  var FINISH_WAIT = 25;      // so lange haben die anderen nach dem Sieger noch Zeit
  var BOT_SKILL = [0.8, 0.84, 0.88, 0.92];   // Computerfahrer: Anteil der möglichen Kurvengeschwindigkeit

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function angDiff(a) {
    while (a > Math.PI) a -= 2 * Math.PI;
    while (a < -Math.PI) a += 2 * Math.PI;
    return a;
  }

  /* entrants: [{ id, name, avatar, color, car (id), bot (bool) }] – Reihenfolge = Startplatz */
  function create(track, laps, entrants) {
    var geo = TrackGeo.build(track);
    var race = {
      track: track, geo: geo, laps: laps,
      phase: 'countdown', countdown: COUNTDOWN, t: 0,
      firstFinishT: null, freeze: 0, finishWait: FINISH_WAIT,
      cars: [], events: [], leaderLap: 0
    };
    entrants.forEach(function (e, k) {
      var slot = TrackGeo.gridSlot(geo, k);
      var def = getCar(e.car);
      race.cars.push({
        id: e.id, name: e.name, avatar: e.avatar, color: e.color, bot: e.bot ? {
          skill: BOT_SKILL[k % BOT_SKILL.length], lane: 0, laneT: 0
        } : null,
        def: def, phys: def.phys,
        x: slot.x, y: slot.y, a: slot.a, vx: 0, vy: 0,
        steer: 0, seg: slot.i, u: 0, lap: 0, maxLap: 0, prog: 0,
        lapStart: 0, lastLap: null, bestLap: null,
        finished: false, finishT: null, place: 0, pos: k + 1,
        input: { s: 0, g: 0, b: 0 }, active: true,
        onRoad: true, slip: 0, speed: 0, braking: false, bumpT: 0,
        z: 0, vz: 0, air: false, boostT: 0, flame: false, reversing: false, gas: 0, sens: e.sens
      });
    });
    updateRanking(race);
    return race;
  }

  /* ---------------------------------------------------------------- Takt */
  function step(race, dt) {
    if (race.phase === 'countdown') {
      var before = Math.ceil(race.countdown);
      race.countdown -= dt;
      var now = Math.ceil(race.countdown);
      if (now !== before && now > 0) race.events.push({ type: 'count', n: now });
      if (race.countdown <= 0) {
        race.phase = 'race';
        race.events.push({ type: 'go' });
      }
      return;
    }
    if (race.phase === 'done') {
      // nach dem Rennen rollen alle mit Autopilot weiter
      race.cars.forEach(function (c) { stepCar(race, c, dt, botInput(race, c, 0.45)); });
      return;
    }
    if (race.freeze > 0) { race.freeze -= dt; return; }

    race.t += dt;
    var cars = race.cars;
    for (var i = 0; i < cars.length; i++) {
      var c = cars[i];
      var inp = c.finished ? botInput(race, c, 0.5) : c.bot ? botInput(race, c, c.bot.skill) : c.input;
      stepCar(race, c, dt, inp);
    }
    collide(race);
    updateRanking(race);
    checkEnd(race);
  }

  // Lenkgeschwindigkeit je nach Einstellung am Handy (0 = sanft, 1 = normal, 2 = direkt)
  var STEER_RATE = [2.3, 3.6, 6.0];
  var GRAVITY = 1000;
  var BOOST_TIME = 1.3;

  function stepCar(race, c, dt, inp) {
    var P = c.phys, geo = race.geo, track = race.track;
    var gas = clamp(+inp.g || 0, 0, 1), brake = clamp(+inp.b || 0, 0, 1);
    var target = clamp(+inp.s || 0, -1, 1);
    // Lenkung weich nachführen; zurück zur Mitte geht schneller als einlenken
    var rate = (c.bot ? 7 : STEER_RATE[c.sens == null ? 0 : c.sens]) * dt;
    if (Math.abs(target) < Math.abs(c.steer) || target * c.steer < 0) rate *= 1.8;
    c.steer += clamp(target - c.steer, -rate, rate);

    var fx = Math.cos(c.a), fy = Math.sin(c.a), rx = -fy, ry = fx;
    var vf = c.vx * fx + c.vy * fy, vl = c.vx * rx + c.vy * ry;
    c.boostT = Math.max(0, (c.boostT || 0) - dt);
    var boost = c.boostT > 0;

    if (c.air) {
      // in der Luft: kein Gas, keine Lenkung, keine Haftung – nur fliegen
      c.vz -= GRAVITY * dt;
      c.z += c.vz * dt;
      if (c.z <= 0) {
        c.z = 0; c.air = false;
        if (c.vz < -150) race.events.push({ type: 'land', car: c, s: -c.vz });
        c.vz = 0;
        vl *= 0.5;
      }
      c.vx = fx * vf + rx * vl;
      c.vy = fy * vf + ry * vl;
      c.flame = boost;
      c.braking = false;
      c.reversing = false;
    } else {
      var surf = c.onRoad ? 1 : P.offroad;
      var top = P.top * surf * (boost ? 1.35 : 1);
      // Teilgas: weniger Gas = niedrigeres Wunschtempo und sanfteres Anziehen
      var want = top * (0.25 + 0.75 * gas);
      var acc = P.accel * (0.45 + 0.55 * gas) * (boost ? 2.2 : 1);
      if (brake > 0 && vf > 8) {
        vf = Math.max(0, vf - P.brake * brake * dt);
      } else if (brake > 0 && !gas) {
        vf = Math.max(-115, vf - P.accel * 0.55 * brake * dt);     // Bremse im Stand = rückwärts
      } else if (gas > 0) {
        if (vf < 0) vf = Math.min(0, vf + P.brake * dt);
        else if (vf < want) vf = Math.min(want, vf + acc * (1 - 0.6 * vf / top) * dt);
        else if (vf > want) vf = Math.max(want, vf - 90 * dt);        // vom Gas gehen: langsam ausrollen
      }
      if (vf > top) vf -= (vf - top) * 2.6 * dt;                     // ins Gras: abbremsen
      if (!gas && !(brake > 0)) {                                      // ausrollen
        var roll = (55 + (c.onRoad ? 0 : 180)) * dt;
        vf = Math.abs(vf) <= roll ? 0 : vf - Math.sign(vf) * roll;
      }
      // Seitenhaftung: Rest-Seitengeschwindigkeit = Rutschen/Driften
      var grip = P.grip * (track.grip || 1) * (c.onRoad ? 1 : 0.85);
      vl *= Math.exp(-grip * dt);
      // Drehen – nur bei Fahrt, rückwärts umgekehrt, bei hohem Tempo deutlich ruhiger
      var sp = Math.abs(vf);
      var turn = P.turn * clamp(sp / 70, 0, 1) * (1 - 0.4 * clamp(vf / P.top, 0, 1)) * (vf < 0 ? -1 : 1);
      c.vx = fx * vf + rx * vl;
      c.vy = fy * vf + ry * vl;
      c.a = angDiff(c.a + c.steer * turn * dt);
      c.braking = brake > 0 && vf > 8;
      c.reversing = vf < -5;
      c.flame = (gas >= 0.95 && vf > 20 && !c.reversing) || boost;
    }
    c.slip = Math.abs(vl);
    c.gas = gas;
    c.x += c.vx * dt;
    c.y += c.vy * dt;
    c.speed = Math.hypot(c.vx, c.vy);

    // Wo auf der Strecke?
    var prevSeg = c.seg;
    var loc = TrackGeo.locate(geo, c.x, c.y, c.seg, 22);
    c.seg = loc.i;
    c.u = loc.u;
    c.onRoad = loc.dist < geo.half + 3;
    c.bumpT = Math.max(0, c.bumpT - dt);
    if (!c.air) features(race, c, loc);

    // Begrenzung am Ende der Auslaufzone
    var maxD = geo.half + geo.runoff - c.def.wid / 2;
    if (loc.dist > maxD) {
      var nx = (c.x - loc.px) / loc.dist, ny = (c.y - loc.py) / loc.dist;
      c.x = loc.px + nx * maxD;
      c.y = loc.py + ny * maxD;
      var vn = c.vx * nx + c.vy * ny;
      if (vn > 0) {
        c.vx -= vn * nx * 1.35;
        c.vy -= vn * ny * 1.35;
        c.vx *= 0.9; c.vy *= 0.9;
        if (vn > 70) bump(race, c, vn);
      }
    }

    // Runden zählen: über die Linie bei Stützpunkt 0
    var N = geo.N;
    if (prevSeg > N * 0.75 && c.seg < N * 0.25) lineCrossed(race, c, 1);
    else if (prevSeg < N * 0.25 && c.seg > N * 0.75) lineCrossed(race, c, -1);
    c.prog = c.lap * N + c.seg + c.u;
  }

  // Turbofeld oder Rampe unter dem Auto?
  function features(race, c, loc) {
    var geo = race.geo, N = geo.N, list = geo.features || [];
    for (var k = 0; k < list.length; k++) {
      var f = list[k];
      var di = (c.seg - f.i + N) % N;
      if (di > f.len || Math.abs(loc.d - f.off) > f.hw + 3) continue;
      var vf = c.vx * Math.cos(c.a) + c.vy * Math.sin(c.a);
      if (f.type === 'boost') {
        if (c.boostT < BOOST_TIME - 0.3) {
          if (c.boostT <= 0) race.events.push({ type: 'boost', car: c });
          c.boostT = BOOST_TIME;
          var kick = Math.max(0, Math.min(140, c.phys.top * 1.25 - vf));      // kräftiger Schub nach vorn
          c.vx += Math.cos(c.a) * kick; c.vy += Math.sin(c.a) * kick;
        }
      } else if (f.type === 'ramp' && vf > 90) {
        c.air = true;
        c.vz = vf * 0.72;
        c.z = 0.1;
        race.events.push({ type: 'jump', car: c });
      }
    }
  }

  function lineCrossed(race, c, dir) {
    c.lap += dir;
    if (dir < 0 || c.lap <= c.maxLap || race.phase !== 'race' || c.finished) return;
    c.maxLap = c.lap;
    if (c.lap >= 2) {
      c.lastLap = race.t - c.lapStart;
      if (c.bestLap == null || c.lastLap < c.bestLap) c.bestLap = c.lastLap;
      c.lapStart = race.t;
    }
    if (c.lap > race.laps) {
      c.finished = true;
      c.finishT = race.t;
      if (race.firstFinishT == null) race.firstFinishT = race.t;
      race.events.push({ type: 'finish', car: c });
    } else {
      if (c.lap > race.leaderLap) {
        race.leaderLap = c.lap;
        if (c.lap === race.laps && race.laps > 1) race.events.push({ type: 'final' });
      }
      if (c.lap >= 2) race.events.push({ type: 'lap', car: c });
    }
  }

  function bump(race, c, strength) {
    if (c.bumpT > 0) return;
    c.bumpT = 0.4;
    race.events.push({ type: 'bump', car: c, s: strength });
  }

  /* ---------------------------------------------------------------- Zusammenstöße */
  function circles(c) {
    var off = (c.def.len - c.def.wid) / 2, fx = Math.cos(c.a), fy = Math.sin(c.a);
    return [[c.x + fx * off, c.y + fy * off], [c.x - fx * off, c.y - fy * off]];
  }

  function collide(race) {
    var cars = race.cars;
    for (var i = 0; i < cars.length; i++) {
      var a = cars[i];
      if (a.finished || a.air) continue;
      for (var j = i + 1; j < cars.length; j++) {
        var b = cars[j];
        if (b.finished || b.air) continue;
        if (Math.abs(a.x - b.x) > 40 || Math.abs(a.y - b.y) > 40) continue;
        var ca = circles(a), cb = circles(b), ra = a.def.wid / 2 + 1, rb = b.def.wid / 2 + 1;
        var best = null;
        for (var p = 0; p < 2; p++) for (var q = 0; q < 2; q++) {
          var dx = cb[q][0] - ca[p][0], dy = cb[q][1] - ca[p][1], d = Math.hypot(dx, dy);
          var pen = ra + rb - d;
          if (pen > 0 && (!best || pen > best.pen)) best = { pen: pen, nx: d ? dx / d : 1, ny: d ? dy / d : 0 };
        }
        if (!best) continue;
        var ma = a.phys.mass, mb = b.phys.mass, tot = ma + mb;
        a.x -= best.nx * best.pen * mb / tot; a.y -= best.ny * best.pen * mb / tot;
        b.x += best.nx * best.pen * ma / tot; b.y += best.ny * best.pen * ma / tot;
        var vrel = (b.vx - a.vx) * best.nx + (b.vy - a.vy) * best.ny;
        if (vrel < 0) {
          var jimp = -(1 + 0.35) * vrel / (1 / ma + 1 / mb);
          a.vx -= jimp / ma * best.nx; a.vy -= jimp / ma * best.ny;
          b.vx += jimp / mb * best.nx; b.vy += jimp / mb * best.ny;
          if (-vrel > 70) { bump(race, a, -vrel); bump(race, b, -vrel); }
        }
      }
    }
  }

  /* ---------------------------------------------------------------- Platzierung & Ende */
  function updateRanking(race) {
    var sorted = race.cars.slice().sort(function (a, b) {
      if (a.finished && b.finished) return a.finishT - b.finishT;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.prog - a.prog;
    });
    sorted.forEach(function (c, i) { c.pos = i + 1; });
    race.order = sorted;
  }

  function checkEnd(race) {
    var open = race.cars.filter(function (c) { return !c.finished; });
    var waiting = open.filter(function (c) { return c.bot || c.active; });
    var humansLeft = open.some(function (c) { return !c.bot && c.active; });
    var humansInRace = race.cars.some(function (c) { return !c.bot; });
    var timeUp = race.firstFinishT != null && race.t - race.firstFinishT >= race.finishWait;
    // Wenn alle Menschen im Ziel sind, warten wir nicht ewig auf Computerfahrer
    var botsOnly = humansInRace && !humansLeft && race.firstFinishT != null && race.t - race.firstFinishT >= 6;
    if (!waiting.length || timeUp || botsOnly) {
      race.phase = 'done';
      race.cars.forEach(function (c) { c.place = c.pos; });
      race.events.push({ type: 'end' });
    }
  }

  /* ---------------------------------------------------------------- Computerfahrer */
  function botInput(race, c, skill) {
    var geo = race.geo, N = geo.N, s = geo.s;
    var sp = c.speed;
    if (c.bot) {                 // Spur ab und zu wechseln, damit nicht alle hintereinander kleben
      c.bot.laneT -= 1 / 60;
      if (c.bot.laneT <= 0) { c.bot.lane = (Math.random() * 2 - 1) * 0.5; c.bot.laneT = 2 + Math.random() * 3; }
    }
    var look = 5 + Math.round(sp / 30);
    var t = s[(c.seg + look) % N];
    var off = (c.bot ? c.bot.lane : 0) * geo.half;
    var tx = t.x - Math.sin(t.a) * off, ty = t.y + Math.cos(t.a) * off;
    var want = Math.atan2(ty - c.y, tx - c.x);
    var diff = angDiff(want - c.a);
    var steer = clamp(diff * 2.6, -1, 1);
    // Kurve voraus: nötige Geschwindigkeit abschätzen
    var maxK = 0, ahead = 8 + Math.round(sp / 9);
    for (var k = 2; k < ahead; k += 2) maxK = Math.max(maxK, Math.abs(s[(c.seg + k) % N].k));
    // höchste Kurvengeschwindigkeit: Lenkrate reicht für Radius R, Haftung bremst zusätzlich
    var R = 1 / Math.max(maxK, 1e-4), P = c.phys, g = P.grip * (race.track.grip || 1);
    var cap = P.turn * R / (1 + 0.4 * P.turn * R / P.top);
    var safe = cap * Math.min(1, 0.7 + 0.04 * g) * skill;
    var limit = c.phys.top * skill;
    var gas = sp < Math.min(safe, limit) ? 1 : 0;
    var brake = sp > safe * 1.15 ? 1 : 0;
    // festgefahren? rückwärts frei
    if (Math.abs(diff) > 1.9 && sp < 60) { steer = -steer; gas = 0; brake = 1; }
    return { s: steer, g: gas, b: brake };
  }

  return { create: create, step: step, botInput: botInput, COUNTDOWN: COUNTDOWN };
})();
