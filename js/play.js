/* Couch Racer – Handy als Controller. */
(function () {
  var AVATARS = ['😎', '🦊', '🐻', '🐼', '🐯', '🦁', '🐸', '🐙', '🦄', '🐧', '🦉', '🐢', '🦖', '🐝', '🦩', '🐳', '🐹', '🤠'];

  var app = document.getElementById('app');
  var overlay = document.getElementById('overlay');
  var params = new URLSearchParams(location.search);

  // Im Testmodus (?local) hat jeder Tab seinen eigenen Speicher = eigener Spieler
  var storage = Net.isLocal() ? window.sessionStorage : window.localStorage;
  var store = {
    get: function (k) { try { return storage.getItem('cr-' + k); } catch (e) { return null; } },
    set: function (k, v) { try { storage.setItem('cr-' + k, v); } catch (e) {} }
  };
  var pid = store.get('pid');
  if (!pid) { pid = 'p' + Math.random().toString(36).slice(2, 12); store.set('pid', pid); }

  var me = {
    name: store.get('name') || '',
    avatar: store.get('avatar') || AVATARS[Math.floor(Math.random() * AVATARS.length)],
    car: store.get('car') || 'flitzer',
    code: (params.get('room') || store.get('room') || '').toUpperCase()
  };
  var opts = {
    steer: store.get('steer') || 'buttons',     // buttons | tilt
    autoGas: store.get('autogas') === '1',
    invert: store.get('invert') === '1',
    sens: Math.max(0, Math.min(2, parseInt(store.get('sens') || '0', 10) || 0))   // 0 sanft · 1 normal · 2 direkt
  };
  var SENS_LABEL = ['Sanft', 'Normal', 'Direkt'];
  var SURFACE = { grass: 'Gras!', desert: 'Sand!', city: 'Gehweg!', snow: 'Tiefschnee!', beach: 'Sand!' };
  var link = null;
  var state = null;      // letzter 'state' vom TV
  var rs = null;         // letzter Rennstatus
  var joined = false;
  var connectAttempt = 0;
  var editing = false;
  var screen = '';       // aktuell aufgebauter Bildschirm
  var keys = {};         // gedrückte Controller-Tasten L R G B
  var tilt = 0;          // Neigung → Lenkung (-1..1)
  var gasLevel = 1;      // Gas-Stärke aus der Daumenposition (0.3..1)
  var tiltSeen = false;
  var lastSent = { s: 9, g: 9, b: 9 }, lastSentAt = 0;
  var thumbs = {};

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function buzz(ms) { if (navigator.vibrate) try { navigator.vibrate(ms); } catch (e) {} }
  function send(msg) { if (link) link.send(msg); }
  function $(id) { return document.getElementById(id); }
  function fmtTime(t) {
    if (t == null) return '–';
    var m = Math.floor(t / 60), s = t - m * 60;
    return (m ? m + ':' + (s < 10 ? '0' : '') : '') + s.toFixed(1) + (m ? '' : ' s');
  }

  /* ------------------------------------------------------------ Bildschirm anlassen */
  var wakeLock = null;
  function keepAwake() {
    if (!('wakeLock' in navigator) || wakeLock) return;
    navigator.wakeLock.request('screen').then(function (w) {
      wakeLock = w;
      w.addEventListener('release', function () { wakeLock = null; });
    }).catch(function () {});
  }

  /* ------------------------------------------------------------ Beitreten */
  function profileForm(o) {
    return (o.withCode
        ? '<div class="field"><label>Raum-Code</label><input id="code" class="code-in" maxlength="4" autocomplete="off" autocapitalize="characters" value="' + esc(me.code) + '"></div>'
        : '') +
      '<div class="field"><label>Dein Name</label><input id="name" maxlength="12" autocomplete="off" value="' + esc(me.name) + '" placeholder="z. B. Speedy"></div>' +
      '<div class="field"><label>Dein Avatar</label><div class="avatars">' +
      AVATARS.map(function (a) { return '<button data-a="' + a + '"' + (a === me.avatar ? ' class="sel"' : '') + '>' + a + '</button>'; }).join('') +
      '</div></div>' +
      '<div class="error" id="err">' + esc(o.error || '') + '</div>';
  }

  function bindAvatars() {
    var av = app.querySelectorAll('.avatars button');
    for (var i = 0; i < av.length; i++) {
      av[i].onclick = function () {
        me.avatar = this.getAttribute('data-a');
        for (var j = 0; j < av.length; j++) av[j].classList.toggle('sel', av[j] === this);
      };
    }
  }

  function takeName() {
    var n = $('name').value.trim();
    if (!n) { showErr('Bitte gib einen Namen ein.'); return false; }
    me.name = n;
    store.set('name', me.name);
    store.set('avatar', me.avatar);
    return true;
  }
  function showErr(t) { $('err').textContent = t; }

  function renderJoin(error) {
    joined = false;
    editing = false;
    screen = 'join';
    app.innerHTML =
      '<div class="center top">' +
      '<h1 class="logo">Couch Racer</h1>' +
      '<div class="muted">' + (me.code ? 'Wie heißt du heute?' : 'Gib den Code vom Fernseher ein') + '</div>' +
      profileForm({ withCode: true, error: error }) +
      '<button class="btn" id="go">Los geht\'s! 🏁</button>' +
      '</div>';
    bindAvatars();
    $('go').onclick = function () {
      me.code = $('code').value.trim().toUpperCase();
      if (!/^[A-Z]{4}$/.test(me.code)) return showErr('Der Code hat 4 Buchstaben.');
      if (!takeName()) return;
      store.set('room', me.code);
      keepAwake();
      connect();
    };
  }

  function renderEdit() {
    editing = true;
    screen = 'edit';
    app.innerHTML =
      '<div class="center top">' +
      '<h1>Profil ändern</h1>' +
      profileForm({ withCode: false }) +
      '<button class="btn" id="save">Speichern</button>' +
      '<button class="btn ghost" id="cancel">Abbrechen</button>' +
      '</div>';
    bindAvatars();
    var oldAvatar = state.me.avatar;
    $('save').onclick = function () {
      if (!takeName()) return;
      editing = false;
      send({ t: 'join', pid: pid, name: me.name, avatar: me.avatar, car: me.car });
      state.me.name = me.name;
      state.me.avatar = me.avatar;
      render(true);
    };
    $('cancel').onclick = function () {
      editing = false;
      me.avatar = oldAvatar;
      render(true);
    };
  }

  var CONNECT_TIMEOUT_MS = 12000;

  function browserInfo() {
    var ua = navigator.userAgent;
    var name = /SamsungBrowser\/(\d+)/.test(ua) ? 'Samsung Internet ' + RegExp.$1
      : /; wv\)/.test(ua) ? 'Android-WebView (In-App-Browser)'
      : /Firefox\/(\d+)/.test(ua) ? 'Firefox ' + RegExp.$1
      : /CriOS\/(\d+)/.test(ua) ? 'Chrome iOS ' + RegExp.$1
      : /Chrome\/(\d+)/.test(ua) ? 'Chrome ' + RegExp.$1
      : /Version\/(\d+).*Safari/.test(ua) ? 'Safari ' + RegExp.$1 : 'unbekannter Browser';
    var os = /Android (\d+)/.test(ua) ? 'Android ' + RegExp.$1 : /iPhone OS (\d+)/.test(ua) ? 'iOS ' + RegExp.$1 : '';
    return name + (os ? ', ' + os : '');
  }

  function connect(retry) {
    retry = retry === true;
    if (link) link.close();
    var attempt = ++connectAttempt;
    var stage = 'start';
    var opened = false;
    state = null;

    function progress() {
      var text = stage === 'start' ? 'Suche Vermittlungsdienst …' : 'Verbinde mit dem Fernseher …';
      showOverlay('<div class="big-emoji">📡</div><h2>Raum ' + esc(me.code) + '</h2>' +
        '<div class="muted">' + text + (retry ? '<br>(zweiter Versuch)' : '') + '</div>' +
        '<button class="btn ghost" id="abort">Abbrechen</button>');
      $('abort').onclick = function () {
        connectAttempt++;
        if (link) { link.close(); link = null; }
        hideOverlay();
        renderJoin();
      };
    }
    function current() { return attempt === connectAttempt; }
    function giveUp(reason, detail) {
      if (!current()) return;
      connectAttempt++;
      if (link) { link.close(); link = null; }
      if (!retry && (reason === 'timeout' || reason === 'error')) return connect(true);
      var generic = reason === 'timeout' || reason === 'error' || reason === 'closed';
      showConnectHelp(generic ? stage : reason, detail || (reason !== 'timeout' ? reason : ''));
    }

    progress();
    setTimeout(function () { if (current() && !state) giveUp('timeout'); }, CONNECT_TIMEOUT_MS);

    link = Net.join(me.code, {
      onStage: function (st) {
        if (!current()) return;
        stage = st;
        if (st === 'server') progress();
      },
      onOpen: function () {
        if (!current()) return;
        opened = true;
        send({ t: 'join', pid: pid, name: me.name, avatar: me.avatar, car: me.car });
        send({ t: 'opt', sens: opts.sens });
      },
      onData: function (msg) { if (current()) onMessage(msg); },
      onClose: function (reason, detail) {
        if (!current()) return;
        link = null;
        keys = {};
        if (reason === 'not-found') { connectAttempt++; hideOverlay(); renderJoin('Raum ' + me.code + ' nicht gefunden. Läuft Couch Racer auf dem TV? Code richtig?'); return; }
        if (!opened && !joined) return giveUp(reason, detail);
        showOverlay('<div class="big-emoji">🔌</div><h2>Verbindung getrennt</h2>' +
          '<button class="btn" id="re">Neu verbinden</button>' +
          '<button class="btn ghost" id="leave">Anderer Raum</button>');
        $('re').onclick = function () { connect(); };
        $('leave').onclick = function () { hideOverlay(); renderJoin(); };
      }
    });
  }

  var HELP = {
    start: ['Kein Kontakt zum Vermittlungsdienst',
      ['Ist das Handy online? Eine andere Webseite öffnen und prüfen.',
       'VPN, Werbeblocker oder „Privates DNS“ (Android-Einstellungen → Netzwerk) kurz ausschalten.',
       'Datensparmodus ausschalten.']],
    server: ['Das Handy erreicht den Fernseher nicht',
      ['Mit dem WLAN verbinden, und zwar mit demselben wie der Fernseher, nicht mit mobilen Daten.',
       'Kein Gast-WLAN: Dort können sich Geräte oft nicht gegenseitig sehen.',
       'Seite in Chrome öffnen statt im Browser der QR-Scanner-App (Adresse kopieren und in Chrome einfügen).',
       'VPN ausschalten.']],
    tv: ['Der Fernseher antwortet nicht',
      ['Stimmt der Raum-Code?', 'Die Seite auf dem Fernseher neu laden und den neuen Code eingeben.']],
    lib: ['Dieser Browser ist zu alt', ['Die Seite in einem aktuellen Chrome öffnen oder den Browser aktualisieren.']],
    webrtc: ['Dieser Browser unterstützt keine Direktverbindungen',
      ['Die Seite in Chrome öffnen statt im Browser der QR-Scanner-App.', 'Browser aktualisieren.']],
    error: ['Verbindung fehlgeschlagen', ['Nochmal versuchen.', 'Mit demselben WLAN wie der Fernseher verbinden.']]
  };

  function showConnectHelp(key, detail) {
    var h = HELP[key] || HELP.error;
    var tips = h[1].slice();
    if (/; wv\)/.test(navigator.userAgent)) {
      tips.unshift('<b>Du bist im Browser einer App</b> (z. B. QR-Scanner). Bitte die Adresse in Chrome öffnen.');
    }
    showOverlay('<div class="big-emoji">😕</div><h2>' + h[0] + '</h2>' +
      '<ul class="tips">' + tips.map(function (t) { return '<li>' + t + '</li>'; }).join('') + '</ul>' +
      '<button class="btn" id="re">Nochmal versuchen</button>' +
      '<button class="btn ghost" id="leave">Zurück</button>' +
      '<div class="muted tiny">Technische Info: ' + esc(browserInfo()) + ' · ' + esc(key) +
      (detail ? ' · ' + esc(detail) : '') + '</div>');
    $('re').onclick = function () { connect(); };
    $('leave').onclick = function () { hideOverlay(); renderJoin(); };
  }

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState !== 'visible') { keys = {}; return; }
    keepAwake();
    if (joined && !link) connect();
  });

  function showOverlay(html) { overlay.innerHTML = html; overlay.classList.remove('hidden'); }
  function hideOverlay() { overlay.classList.add('hidden'); }

  /* ------------------------------------------------------------ Nachrichten vom TV */
  function onMessage(msg) {
    if (!msg) return;
    if (msg.t === 'full') {
      if (link) link.close();
      link = null;
      hideOverlay();
      renderJoin('Der Raum ist voll (max. 8 Fahrer).');
      return;
    }
    if (msg.t === 'bump') { buzz(Math.min(120, 30 + (msg.s || 0) / 4)); return; }
    if (msg.t === 'rs') { onStatus(msg); return; }
    if (msg.t !== 'state') return;
    var prev = state;
    state = msg;
    joined = true;
    if (msg.me && msg.me.car) me.car = msg.me.car;
    if (msg.paused) {
      if (!prev || !prev.paused) renderPause();
    } else {
      hideOverlay();
    }
    if (editing && msg.phase === 'race' && msg.inRace) editing = false;
    if (prev && prev.phase !== 'race' && msg.phase === 'race') { rs = null; buzz(60); }
    if (prev && prev.phase !== 'results' && msg.phase === 'results') buzz([80, 60, 80]);
    render();
  }

  function surfaceText() {
    var t = state && state.settings ? getTrack(state.settings.track) : null;
    return (t && SURFACE[t.theme]) || 'Abseits!';
  }

  function onStatus(m) {
    var prev = rs;
    rs = m;
    if (!screen || screen !== 'ctrl') return;
    var el = $('status');
    if (!el) return;
    if (m.ph === 'countdown') {
      el.innerHTML = '<span class="cd">' + m.cd + '</span>';
      if (!prev || prev.cd !== m.cd) buzz(30);
    } else if (m.fin) {
      el.innerHTML = '<span class="pos">🏁 Platz ' + m.pos + '</span><span class="lp">' + (m.best ? 'Beste Runde ' + fmtTime(m.best) : '') + '</span>';
      if (prev && !prev.fin) buzz([100, 50, 100, 50, 200]);
    } else {
      el.innerHTML = '<span class="pos">P' + m.pos + '<small>/' + m.n + '</small></span>' +
        '<span class="lp">Runde ' + m.lap + '/' + m.laps + (m.last ? ' · ⏱ ' + fmtTime(m.last) : '') + '</span>' +
        (m.boost ? '<span class="fx boost">🚀 Turbo!</span>'
          : m.air ? '<span class="fx air">Sprung!</span>'
          : m.rev ? '<span class="fx rev">↩ Rückwärts</span>'
          : m.onRoad ? '' : '<span class="grass">' + surfaceText() + '</span>');
      if (prev && prev.ph === 'countdown' && m.ph === 'race') buzz(200);
    }
    var c = $('ctrl');
    if (c) c.classList.toggle('finished', !!m.fin);
  }

  function renderPause() {
    var html = '<div class="big-emoji">⏸</div><h1>Pause</h1>' +
      '<button class="btn" id="resume">▶ Weiter fahren</button>';
    if (state.vip && state.views && state.views.length > 1) {
      html += '<div class="seg pview">' + state.views.map(function (v) {
        return '<button data-pview="' + v + '"' + (state.settings.view === v ? ' class="sel"' : '') + '>' + VIEW_LABEL[v] + '</button>';
      }).join('') + '</div>';
    }
    if (state.vip) {
      html += '<button class="btn ghost" id="menu">🏠 Rennen beenden</button>' +
        '<div class="muted small">Zurück zur Streckenwahl, alle Fahrer bleiben im Raum.</div>';
    } else {
      html += '<div class="muted">Nur die Spielleitung kann das Rennen beenden.</div>';
    }
    showOverlay(html);
    $('resume').onclick = function () { send({ t: 'resume' }); };
    var pv = overlay.querySelectorAll('[data-pview]');
    for (var i = 0; i < pv.length; i++) pv[i].onclick = function () {
      send({ t: 'view', view: this.getAttribute('data-pview') });
      for (var j = 0; j < pv.length; j++) pv[j].classList.toggle('sel', pv[j] === this);
    };
    var m = $('menu');
    if (m) m.onclick = function () {
      if (m.getAttribute('data-sure')) { send({ t: 'menu' }); return; }
      m.setAttribute('data-sure', '1');
      m.textContent = 'Wirklich beenden? Nochmal tippen';
    };
  }

  /* ------------------------------------------------------------ Bildschirme */
  function head() {
    var m = state.me;
    return '<div class="head"><span class="av">' + esc(m.avatar) + '</span><span class="nm" style="color:' + m.color + '">' + esc(m.name) + '</span>' +
      (state.vip ? '<span title="Spielleitung">👑</span>' : '') +
      '<span class="sc">🏆 ' + m.points + '</span>' +
      '<button class="pause" data-edit title="Name/Avatar ändern">✏️</button></div>';
  }

  function render(force) {
    if (editing || !state) return;
    var s = state;
    var key = s.phase === 'race' && s.inRace ? 'ctrl' : s.phase + (s.inRace ? '' : '-out');
    if (key === 'ctrl' && screen === 'ctrl' && !force) return;   // Controller nicht neu aufbauen (Finger liegen drauf!)
    var keepScroll = screen === key ? window.scrollY : 0;
    screen = key;
    if (key === 'ctrl') return renderController();
    document.body.classList.remove('racing');
    if (s.phase === 'lobby') renderLobby();
    else if (s.phase === 'race') renderWaiting();
    else if (s.phase === 'results') renderResults();
    var e = app.querySelector('[data-edit]');
    if (e) e.onclick = renderEdit;
    if (keepScroll) window.scrollTo(0, keepScroll);
  }

  function carPicker() {
    return '<div class="sect">Dein Auto</div><div class="cars">' + CARS.map(function (c) {
      var bars = Object.keys(c.stats).map(function (k) {
        return '<div class="stat"><span>' + k + '</span><i>' + [1, 2, 3, 4, 5].map(function (n) {
          return '<b class="' + (n <= c.stats[k] ? 'on' : '') + '"></b>';
        }).join('') + '</i></div>';
      }).join('');
      return '<button class="carcard' + (c.id === me.car ? ' sel' : '') + '" data-car="' + c.id + '">' +
        '<canvas width="240" height="110" data-draw="' + c.id + '"></canvas>' +
        '<div class="cname">' + esc(c.name) + ' <small>' + esc(c.type) + '</small></div>' +
        '<div class="cdesc">' + esc(c.desc) + '</div>' + bars + '</button>';
    }).join('') + '</div>';
  }

  function bindCarPicker() {
    var cv = app.querySelectorAll('canvas[data-draw]');
    for (var i = 0; i < cv.length; i++) {
      var x = cv[i].getContext('2d');
      Draw.drawCar(x, getCar(cv[i].getAttribute('data-draw')), state.me.color, 120, 55, -0.35, { scale: 3.6 });
    }
    var b = app.querySelectorAll('[data-car]');
    for (var j = 0; j < b.length; j++) {
      b[j].onclick = function () {
        me.car = this.getAttribute('data-car');
        store.set('car', me.car);
        state.me.car = me.car;
        for (var k = 0; k < b.length; k++) b[k].classList.toggle('sel', b[k] === this);
        buzz(15);
        send({ t: 'car', car: me.car });
      };
    }
  }

  function thumb(t) {
    if (thumbs[t.id]) return thumbs[t.id];
    var c = document.createElement('canvas');
    c.width = 192; c.height = 108;
    var x = c.getContext('2d');
    x.scale(0.1, 0.1);
    Draw.drawTrack(x, t, { noDeco: true });
    thumbs[t.id] = c.toDataURL('image/jpeg', 0.8);
    return thumbs[t.id];
  }

  function controlsBox() {
    return '<div class="sect">Steuerung</div><div class="opts">' +
      '<div class="seg" id="steerSeg"><button data-steer="buttons"' + (opts.steer === 'buttons' ? ' class="sel"' : '') + '>◀ ▶ Tasten</button>' +
      '<button data-steer="tilt"' + (opts.steer === 'tilt' ? ' class="sel"' : '') + '>📱 Neigen</button></div>' +
      '<label class="tog"><input type="checkbox" id="autogas"' + (opts.autoGas ? ' checked' : '') + '> Auto-Gas (nur lenken und bremsen)</label>' +
      '<div class="muted small" id="tiltInfo"></div>' +
      '<div class="sens-row">Lenkung: <div class="seg" id="sensSeg">' + SENS_LABEL.map(function (l, i) {
        return '<button data-sens="' + i + '"' + (opts.sens === i ? ' class="sel"' : '') + '>' + l + '</button>';
      }).join('') + '</div></div></div>';
  }

  function bindControls() {
    var b = app.querySelectorAll('[data-steer]');
    for (var i = 0; i < b.length; i++) {
      b[i].onclick = function () {
        var v = this.getAttribute('data-steer');
        if (v === 'tilt') enableTilt();
        opts.steer = v;
        store.set('steer', v);
        for (var k = 0; k < b.length; k++) b[k].classList.toggle('sel', b[k] === this);
        tiltInfo();
      };
    }
    var sb = app.querySelectorAll('[data-sens]');
    for (var j = 0; j < sb.length; j++) {
      sb[j].onclick = function () {
        setSens(parseInt(this.getAttribute('data-sens'), 10));
        for (var k = 0; k < sb.length; k++) sb[k].classList.toggle('sel', sb[k] === this);
      };
    }
    $('autogas').onchange = function () { opts.autoGas = this.checked; store.set('autogas', opts.autoGas ? '1' : '0'); };
    tiltInfo();
  }
  function setSens(v) {
    opts.sens = v;
    store.set('sens', String(v));
    send({ t: 'opt', sens: v });
  }
  function tiltInfo() {
    var el = $('tiltInfo');
    if (el) el.textContent = opts.steer === 'tilt' ? 'Handy quer halten und wie ein Lenkrad drehen.' : '';
  }

  function renderLobby() {
    var s = state;
    var t = getTrack(s.settings.track);
    var vipBox;
    if (s.vip) {
      vipBox = '<div class="sect">Strecke <small>👑 du entscheidest</small></div><div class="tracks">' + TRACKS.map(function (tr) {
        return '<button class="trk' + (tr.id === t.id ? ' sel' : '') + '" data-track="' + tr.id + '"><img src="' + thumb(tr) + '" alt="">' +
          '<span><b>' + tr.icon + ' ' + esc(tr.name) + '</b><small>' + '★★★'.slice(0, tr.diff) + '<i>' + '★★★'.slice(tr.diff) + '</i></small></span></button>';
      }).join('') + '</div>' +
        '<div class="sect">Runden</div><div class="seg">' + [2, 3, 5].map(function (n) {
          return '<button data-laps="' + n + '"' + (s.settings.laps === n ? ' class="sel"' : '') + '>' + n + '</button>';
        }).join('') + '</div>' +
        '<div class="sect">Computer-Gegner</div><div class="seg">' + [0, 1, 2, 3, 4].map(function (n) {
          return '<button data-bots="' + n + '"' + (s.settings.bots === n ? ' class="sel"' : '') + '>' + (n || 'keine') + '</button>';
        }).join('') + '</div>' +
        viewSeg(s) +
        '<button class="btn start" id="start">🏁 Rennen starten (' + s.players.length + ' ' + (s.players.length === 1 ? 'Fahrer' : 'Fahrer') + ')</button>';
    } else {
      var vip = s.players.filter(function (p) { return p.vip; })[0];
      vipBox = '<div class="waitbox"><div class="tsmall"><img src="' + thumb(t) + '" alt=""><div><b>' + t.icon + ' ' + esc(t.name) + '</b><br>' +
        s.settings.laps + ' Runden' + (s.settings.bots ? ' · ' + s.settings.bots + ' Computer' : '') + '</div></div>' +
        '<div class="muted">Warte auf ' + esc(vip ? vip.name : 'die Spielleitung') + ' 👑 – sie wählt die Strecke und startet.</div></div>';
    }
    app.innerHTML = '<div class="page">' + head() + vipBox + carPicker() + controlsBox() +
      '<div class="muted small center-t">Mitfahrer: ' + s.players.map(function (p) { return esc(p.avatar) + ' ' + esc(p.name); }).join(' · ') + '</div></div>';
    bindCarPicker();
    bindControls();
    var tb = app.querySelectorAll('[data-track]');
    for (var i = 0; i < tb.length; i++) tb[i].onclick = function () { buzz(15); send({ t: 'set', track: this.getAttribute('data-track') }); };
    var lb = app.querySelectorAll('[data-laps]');
    for (var j = 0; j < lb.length; j++) lb[j].onclick = function () { send({ t: 'set', laps: +this.getAttribute('data-laps') }); };
    var bb = app.querySelectorAll('[data-bots]');
    for (var k = 0; k < bb.length; k++) bb[k].onclick = function () { send({ t: 'set', bots: +this.getAttribute('data-bots') }); };
    var vb = app.querySelectorAll('[data-view]');
    for (var v = 0; v < vb.length; v++) vb[v].onclick = function () { send({ t: 'set', view: this.getAttribute('data-view') }); };
    var st = $('start');
    if (st) st.onclick = function () {
      buzz(40);
      if (opts.steer === 'tilt') enableTilt();
      goFullscreen();
      send({ t: 'start' });
    };
  }

  var VIEW_LABEL = { '3d': '🎥 3D', chase: '🏎️ Verfolger', '2d': '🗺️ 2D' };
  var VIEW_HINT = {
    '3d': 'Schwebende Kamera über dem Feld – alle auf einem Bild.',
    chase: 'Jeder Fahrer bekommt seine eigene Kamera hinter dem Auto (geteilter Bildschirm, bis 4 Fahrer).',
    '2d': 'Klassisch von oben, läuft auch auf schwachen Fernsehern.'
  };
  function viewSeg(s) {
    if (!s.views || s.views.length < 2) return '';
    return '<div class="sect">Ansicht am Fernseher</div><div class="seg">' + s.views.map(function (v) {
      return '<button data-view="' + v + '"' + (s.settings.view === v ? ' class="sel"' : '') + '>' + VIEW_LABEL[v] + '</button>';
    }).join('') + '</div><div class="muted small" style="margin:6px 4px 0">' + VIEW_HINT[s.settings.view] + '</div>';
  }

  function renderWaiting() {
    app.innerHTML = '<div class="page">' + head() +
      '<div class="waitbox"><div class="big-emoji">🏎️💨</div><h2>Rennen läuft</h2>' +
      '<div class="muted">Schau auf den Fernseher – beim nächsten Rennen bist du dabei!</div></div>' +
      carPicker() + controlsBox() + '</div>';
    bindCarPicker();
    bindControls();
  }

  function renderResults() {
    var r = state.res || {};
    var m = r.mine;
    var top = (r.top || []).map(function (x) {
      return '<div class="rrow' + (x.me ? ' me' : '') + '"><span>' + x.place + '.</span><span class="dot" style="background:' + x.color + '"></span>' +
        '<span class="rn">' + esc(x.avatar) + ' ' + esc(x.name) + '</span><span>' + (x.time != null ? fmtTime(x.time) : '–') + '</span></div>';
    }).join('');
    var medal = m ? (['🥇', '🥈', '🥉'][m.place - 1] || '🏁') : '🏁';
    var ctrl = state.vip
      ? '<button class="btn" id="again">🔁 Nochmal fahren</button><button class="btn ghost" id="lobby">🗺️ Andere Strecke</button>'
      : '<div class="muted">Die Spielleitung 👑 entscheidet, wie es weitergeht.</div>';
    app.innerHTML = '<div class="page">' + head() +
      '<div class="resbox"><div class="big-emoji">' + medal + '</div>' +
      (m ? '<h1>Platz ' + m.place + '</h1><div class="muted">' + (m.time != null ? 'Zeit ' + fmtTime(m.time) : 'Nicht ins Ziel gekommen') +
        (m.best ? ' · Beste Runde ' + fmtTime(m.best) : '') + '</div><div class="gain">+' + m.gain + ' Punkte</div>'
        : '<h1>Ergebnis</h1><div class="muted">Diesmal hast du zugeschaut.</div>') +
      '</div><div class="rlist">' + top + '</div>' + ctrl + carPicker() + '</div>';
    bindCarPicker();
    var a = $('again');
    if (a) a.onclick = function () { buzz(30); if (opts.steer === 'tilt') enableTilt(); send({ t: 'again' }); };
    var l = $('lobby');
    if (l) l.onclick = function () { send({ t: 'menu' }); };
  }

  /* ------------------------------------------------------------ Controller */
  function renderController() {
    document.body.classList.add('racing');
    keys = {};
    var tiltMode = opts.steer === 'tilt';
    var left = tiltMode
      ? '<div class="wheel-area" data-k="none"><div class="wheel" id="wheel">🛞</div><div class="muted small">Neigen zum Lenken' +
        (tiltSeen ? '' : '<br><span id="noTilt">Kein Neigungssensor? Dann ⚙️ → Tasten</span>') +
        '</div><button class="mini" id="inv">↔ Richtung umkehren</button></div>'
      : '<button class="pad steer" data-k="L">◀</button><button class="pad steer" data-k="R">▶</button>';
    var right = opts.autoGas
      ? '<button class="pad brake big" data-k="B">Bremse<small>halten = ↩ rückwärts</small></button>'
      : '<button class="pad brake" data-k="B">Bremse<small>↩ rückwärts</small></button>' +
        '<button class="pad gas" data-k="G"><span class="glevel" id="glevel"></span><span class="glab">Gas<small>↑ mehr · ↓ weniger</small></span></button>';
    app.innerHTML =
      '<div id="ctrl" class="ctrl' + (tiltMode ? ' tilt' : '') + '" style="--me:' + state.me.color + '">' +
      '<div class="cbar"><span class="cme">' + esc(state.me.avatar) + ' ' + esc(state.me.name) + '</span>' +
      '<span id="status" class="status">Gleich geht\'s los …</span>' +
      '<span><button class="cbtn" id="sens" title="Lenk-Empfindlichkeit">🎚 ' + SENS_LABEL[opts.sens] + '</button><button class="cbtn" id="fs">⛶</button><button class="cbtn" id="opt">⚙️</button><button class="cbtn" id="pz">⏸</button></span></div>' +
      '<div class="cpads"><div class="cleft">' + left + '</div><div class="cright">' + right + '</div></div>' +
      '<div class="rotate-hint">↻ Handy quer halten</div>' +
      '</div>';
    if (rs) onStatus(rs);
    var c = $('ctrl');
    ['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(function (ev) {
      c.addEventListener(ev, onTouch, { passive: false });
    });
    c.addEventListener('mousedown', onMouse);
    c.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    c.oncontextmenu = function () { return false; };
    $('pz').onclick = function () { buzz(20); send({ t: 'pause' }); };
    $('fs').onclick = goFullscreen;
    $('opt').onclick = function () {
      opts.steer = opts.steer === 'tilt' ? 'buttons' : 'tilt';
      if (opts.steer === 'tilt') enableTilt();
      store.set('steer', opts.steer);
      renderController();
    };
    $('sens').onclick = function () {
      setSens((opts.sens + 1) % 3);
      this.textContent = '🎚 ' + SENS_LABEL[opts.sens];
      buzz(15);
    };
    showGas();
    var inv = $('inv');
    if (inv) inv.onclick = function () { opts.invert = !opts.invert; store.set('invert', opts.invert ? '1' : '0'); buzz(20); };
  }

  function onTouch(e) {
    // Knöpfe unter allen aktiven Fingern bestimmen – so kann man auch von ◀ nach ▶ rutschen
    var t = e.target;
    if (t && t.closest && t.closest('.cbar, .mini')) return;   // normale Knöpfe oben
    e.preventDefault();
    var k = {};
    for (var i = 0; i < e.touches.length; i++) {
      var el = document.elementFromPoint(e.touches[i].clientX, e.touches[i].clientY);
      var b = el && el.closest ? el.closest('[data-k]') : null;
      if (b) {
        k[b.getAttribute('data-k')] = true;
        if (b.getAttribute('data-k') === 'G') gasFrom(b, e.touches[i].clientY);
      }
    }
    setKeys(k);
    pushInput(false);
  }
  // Daumen oben auf dem Gas-Feld = Vollgas, weiter unten = weniger
  function gasFrom(el, y) {
    var r = el.getBoundingClientRect();
    var f = (y - r.top) / Math.max(1, r.height);              // 0 oben … 1 unten
    var v = f <= 0.25 ? 1 : 1 - (f - 0.25) / 0.75 * 0.7;      // 1 … 0.3
    v = Math.round(Math.max(0.3, Math.min(1, v)) * 20) / 20;
    if (v !== gasLevel) { gasLevel = v; showGas(); }
  }
  function showGas() {
    var l = $('glevel'), g = app.querySelector('.pad.gas');
    if (l) l.style.height = Math.round(gasLevel * 100) + '%';
    if (g) g.classList.toggle('full', gasLevel >= 0.95);
  }
  var mouseKey = null;
  function onMouse(e) {
    var b = e.target.closest && e.target.closest('[data-k]');
    if (!b) return;
    mouseKey = b.getAttribute('data-k');
    if (mouseKey === 'G') gasFrom(b, e.clientY);
    var k = {}; k[mouseKey] = true;
    setKeys(k);
  }
  function onMouseMove(e) {
    if (mouseKey !== 'G') return;
    var b = app.querySelector('.pad.gas');
    if (b) gasFrom(b, e.clientY);
  }
  function onMouseUp() { if (mouseKey) { mouseKey = null; setKeys({}); } }

  function setKeys(k) {
    var changed = false;
    ['L', 'R', 'G', 'B'].forEach(function (x) { if (!!k[x] !== !!keys[x]) changed = true; });
    if (!changed) return;
    if ((k.G && !keys.G) || (k.B && !keys.B) || (k.L && !keys.L) || (k.R && !keys.R)) buzz(8);
    keys = k;
    var pads = app.querySelectorAll('[data-k]');
    for (var i = 0; i < pads.length; i++) pads[i].classList.toggle('on', !!keys[pads[i].getAttribute('data-k')]);
    pushInput(true);
  }

  function currentInput() {
    var s = opts.steer === 'tilt' ? tilt : (keys.R ? 1 : 0) - (keys.L ? 1 : 0);
    var b = keys.B ? 1 : 0;
    var g = opts.autoGas ? (b ? 0 : 1) : (keys.G ? gasLevel : 0);
    return { s: Math.round(s * 100) / 100, g: Math.round(g * 100) / 100, b: b };
  }

  function pushInput(force) {
    if (screen !== 'ctrl' || !link) return;
    var i = currentInput(), now = Date.now();
    var same = i.s === lastSent.s && i.g === lastSent.g && i.b === lastSent.b;
    if (same && !force && now - lastSentAt < 250) return;
    if (same && force) return;
    lastSent = i;
    lastSentAt = now;
    send({ t: 'in', s: i.s, g: i.g, b: i.b });
  }
  setInterval(function () { pushInput(false); }, 33);

  /* ------------------------------------------------------------ Neigungssteuerung */
  var tiltOn = false;
  function enableTilt() {
    if (tiltOn) return;
    var D = window.DeviceOrientationEvent;
    if (D && typeof D.requestPermission === 'function') {        // iPhone: muss erlaubt werden
      D.requestPermission().then(function (r) { if (r === 'granted') listenTilt(); }).catch(function () {});
    } else {
      listenTilt();
    }
  }
  function listenTilt() {
    if (tiltOn) return;
    tiltOn = true;
    window.addEventListener('deviceorientation', onOrient);
  }
  function screenAngle() {
    if (window.screen && window.screen.orientation && typeof window.screen.orientation.angle === 'number') return window.screen.orientation.angle;
    return typeof window.orientation === 'number' ? (window.orientation + 360) % 360 : 0;
  }
  function onOrient(e) {
    if (e.beta == null || e.gamma == null) return;
    if (!tiltSeen) { tiltSeen = true; var n = $('noTilt'); if (n) n.style.display = 'none'; }
    var b = e.beta * Math.PI / 180, g = e.gamma * Math.PI / 180;
    // Schwerkraft in Gerätekoordinaten (x nach rechts, y nach oben im Hochformat)
    var gx = Math.cos(b) * Math.sin(g), gy = -Math.sin(b);
    var ang = screenAngle(), th;
    if (ang === 90) th = Math.atan2(-gy, -gx);
    else if (ang === 270) th = Math.atan2(gy, gx);
    else if (ang === 180) th = Math.atan2(-gx, gy);
    else th = Math.atan2(gx, -gy);
    if (Math.hypot(gx, gy) < 0.25) th = 0;                    // flach hingelegt: geradeaus
    var deg = th * 180 / Math.PI;
    if (opts.invert) deg = -deg;
    // Sanft: mehr Drehen nötig und feinere Mitte, Direkt: wie vorher
    var dead = 3, full = [40, 32, 25][opts.sens], curve = [1.6, 1.3, 1.0][opts.sens];
    var v = Math.abs(deg) < dead ? 0 : (Math.abs(deg) - dead) / (full - dead);
    v = Math.pow(Math.min(1, v), curve) * Math.sign(deg);
    tilt = Math.max(-1, Math.min(1, v));
    var w = $('wheel');
    if (w) w.style.transform = 'rotate(' + Math.round(tilt * 90) + 'deg)';
  }

  function goFullscreen() {
    var d = document.documentElement;
    try {
      var p = d.requestFullscreen ? d.requestFullscreen() : d.webkitRequestFullscreen ? d.webkitRequestFullscreen() : null;
      if (p && p.then) p.then(function () {
        if (window.screen.orientation && window.screen.orientation.lock) window.screen.orientation.lock('landscape').catch(function () {});
      }).catch(function () {});
    } catch (e) {}
  }

  if (opts.steer === 'tilt' && !(window.DeviceOrientationEvent && typeof window.DeviceOrientationEvent.requestPermission === 'function')) listenTilt();

  /* ------------------------------------------------------------ Start */
  renderJoin();
})();
