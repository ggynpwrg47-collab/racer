/* Verbindung zwischen TV (Host) und Handys (Controller).
 * Standard: WebRTC über PeerJS (der öffentliche PeerJS-Dienst vermittelt nur den
 * ersten Kontakt, danach laufen die Daten direkt zwischen den Geräten).
 * Mit ?local in der Adresse: BroadcastChannel – zum Testen in mehreren Tabs
 * desselben Browsers, ganz ohne Internet. */
var Net = (function () {
  var PREFIX = 'couchracer-v1-';
  var LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

  function isLocal() {
    return /[?&]local\b/.test(location.search);
  }

  function makeCode() {
    var s = '';
    for (var i = 0; i < 4; i++) s += LETTERS[Math.floor(Math.random() * LETTERS.length)];
    return s;
  }

  function randomId() {
    return 'c' + Math.random().toString(36).slice(2, 10);
  }

  /* ---------- Host (TV) ---------- */
  function host(code, h) {
    if (isLocal()) {
      var ch = new BroadcastChannel('cr-' + code);
      ch.onmessage = function (e) {
        var m = e.data;
        if (m.to !== 'host') return;
        if (m.type === 'hello') h.onConnect(m.from);
        else if (m.type === 'bye') h.onClose(m.from);
        else h.onData(m.from, m.data);
      };
      setTimeout(h.onOpen, 0);
      return {
        send: function (cid, data) { ch.postMessage({ to: cid, data: data }); },
        close: function () { ch.close(); }
      };
    }

    var peer;
    try {
      peer = new Peer(PREFIX + code, { debug: 0 });
    } catch (e) {
      setTimeout(function () { h.onError({ type: 'init', message: String(e && e.message || e) }); }, 0);
      return { send: function () {}, close: function () {} };
    }
    var conns = {};
    var destroyed = false;
    peer.on('open', function () { h.onOpen(); });
    peer.on('error', function (err) { h.onError(err); });
    peer.on('disconnected', function () {
      // Verbindung zum Vermittlungsdienst weg – bestehende Spieler bleiben verbunden
      if (!destroyed) setTimeout(function () { if (!destroyed) peer.reconnect(); }, 1500);
    });
    peer.on('connection', function (conn) {
      conn.on('open', function () {
        conns[conn.peer] = conn;
        h.onConnect(conn.peer);
      });
      conn.on('data', function (d) { h.onData(conn.peer, d); });
      conn.on('close', function () {
        if (conns[conn.peer] === conn) delete conns[conn.peer];
        h.onClose(conn.peer);
      });
      conn.on('error', function () {});
    });
    return {
      send: function (cid, data) {
        var c = conns[cid];
        if (c && c.open) c.send(data);
      },
      close: function () { destroyed = true; peer.destroy(); }
    };
  }

  /* ---------- Controller (Handy) ---------- */
  function join(code, h) {
    if (isLocal()) {
      var id = randomId();
      var ch = new BroadcastChannel('cr-' + code);
      ch.onmessage = function (e) { if (e.data.to === id) h.onData(e.data.data); };
      ch.postMessage({ to: 'host', from: id, type: 'hello' });
      window.addEventListener('pagehide', function () {
        ch.postMessage({ to: 'host', from: id, type: 'bye' });
      });
      setTimeout(function () { if (h.onStage) h.onStage('tv'); h.onOpen(); }, 0);
      return {
        send: function (data) { ch.postMessage({ to: 'host', from: id, data: data }); },
        close: function () { ch.postMessage({ to: 'host', from: id, type: 'bye' }); ch.close(); }
      };
    }

    var conn = null;
    var closed = false;
    var peer;
    function fail(reason, detail) {
      if (closed) return;
      closed = true;
      h.onClose(reason, detail);
      try { peer.destroy(); } catch (e) {}
    }
    if (typeof Peer === 'undefined') {
      setTimeout(function () { fail('lib'); }, 0);
      return { send: function () {}, close: function () { closed = true; } };
    }
    if (!window.RTCPeerConnection && !window.webkitRTCPeerConnection) {
      setTimeout(function () { fail('webrtc'); }, 0);
      return { send: function () {}, close: function () { closed = true; } };
    }
    try {
      peer = new Peer({ debug: 0 });
    } catch (e) {
      setTimeout(function () { fail('lib', String(e && e.message || e)); }, 0);
      return { send: function () {}, close: function () { closed = true; } };
    }
    // Schritt 1: Vermittlungsdienst erreicht
    peer.on('open', function () {
      if (h.onStage) h.onStage('server');
      conn = peer.connect(PREFIX + code, { reliable: true });
      // Schritt 2: Direktverbindung zum TV steht
      conn.on('open', function () { if (h.onStage) h.onStage('tv'); h.onOpen(); });
      conn.on('data', function (d) { h.onData(d); });
      conn.on('close', function () { fail('closed'); });
      conn.on('error', function (e) { fail('error', e && (e.type || e.message)); });
    });
    peer.on('error', function (err) {
      var type = err && err.type;
      fail(type === 'peer-unavailable' ? 'not-found' : (type === 'browser-incompatible' ? 'webrtc' : 'error'), type);
    });
    return {
      send: function (data) { if (conn && conn.open) conn.send(data); },
      close: function () { closed = true; try { peer.destroy(); } catch (e) {} }
    };
  }

  return { isLocal: isLocal, makeCode: makeCode, host: host, join: join };
})();
