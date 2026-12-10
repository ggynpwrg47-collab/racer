/* Soundeffekte, direkt im Browser erzeugt (keine Audiodateien nötig). */
var Sound = (function () {
  var ctx = null;
  var muted = false;
  var engine = null;

  function ac() {
    if (!ctx) {
      var C = window.AudioContext || window.webkitAudioContext;
      if (!C) return null;
      ctx = new C();
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function tone(freq, start, dur, type, vol) {
    var c = ac();
    if (!c || muted) return;
    var t = c.currentTime + (start || 0);
    var o = c.createOscillator();
    var g = c.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol || 0.2, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(c.destination);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  function noise(dur, vol, freq) {
    var c = ac();
    if (!c || muted) return;
    var len = Math.floor(c.sampleRate * dur), buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    var src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = buf;
    f.type = 'lowpass'; f.frequency.value = freq || 600;
    g.gain.value = vol || 0.3;
    src.connect(f); f.connect(g); g.connect(c.destination);
    src.start();
  }

  // Motorgeräusch: ein tiefes Brummen, das mit dem Tempo der Autos steigt
  function engineStart() {
    var c = ac();
    if (!c || engine) return;
    var o1 = c.createOscillator(), o2 = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
    o1.type = 'sawtooth'; o2.type = 'square';
    o1.frequency.value = 45; o2.frequency.value = 45.7;
    f.type = 'lowpass'; f.frequency.value = 380;
    g.gain.value = 0.0001;
    o1.connect(f); o2.connect(f); f.connect(g); g.connect(c.destination);
    o1.start(); o2.start();
    engine = { o1: o1, o2: o2, g: g, f: f };
  }
  function engineSet(level) {    // 0..1
    if (!engine || !ctx) return;
    var t = ctx.currentTime;
    var fr = 42 + level * 95;
    engine.o1.frequency.setTargetAtTime(fr, t, 0.08);
    engine.o2.frequency.setTargetAtTime(fr * 1.505, t, 0.08);
    engine.f.frequency.setTargetAtTime(260 + level * 700, t, 0.1);
    engine.g.gain.setTargetAtTime(muted ? 0.0001 : 0.025 + level * 0.035, t, 0.1);
  }
  function engineStop() {
    if (!engine) return;
    var e = engine;
    engine = null;
    try {
      e.g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.1);
      e.o1.stop(ctx.currentTime + 0.5);
      e.o2.stop(ctx.currentTime + 0.5);
    } catch (err) {}
  }

  // Bei der ersten Interaktion freischalten (Browser blockieren Audio sonst)
  ['pointerdown', 'keydown', 'touchstart'].forEach(function (ev) {
    window.addEventListener(ev, function () { ac(); }, { once: true, passive: true });
  });

  return {
    toggle: function () { muted = !muted; if (engine) engineSet(0); return !muted; },
    isOn: function () { return !muted; },
    join: function () { tone(660, 0, 0.12, 'triangle'); tone(990, 0.1, 0.18, 'triangle'); },
    count: function () { tone(440, 0, 0.35, 'square', 0.12); },
    go: function () { tone(880, 0, 0.7, 'square', 0.14); },
    lap: function () { tone(784, 0, 0.12, 'triangle', 0.12); tone(1047, 0.1, 0.2, 'triangle', 0.12); },
    finalLap: function () { [659, 784, 988, 1319].forEach(function (f, i) { tone(f, i * 0.1, 0.25, 'triangle', 0.13); }); },
    finish: function () { [523, 659, 784, 1047].forEach(function (f, i) { tone(f, i * 0.08, 0.3, 'square', 0.08); }); },
    boost: function () {
      var c = ac();
      if (!c || muted) return;
      var o = c.createOscillator(), g = c.createGain(), t = c.currentTime;
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(220, t);
      o.frequency.exponentialRampToValueAtTime(880, t + 0.35);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.1, t + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
      o.connect(g); g.connect(c.destination);
      o.start(t); o.stop(t + 0.55);
    },
    jump: function () { tone(330, 0, 0.12, 'triangle', 0.12); tone(523, 0.08, 0.2, 'triangle', 0.12); },
    land: function (s) { noise(0.22, Math.min(0.5, 0.15 + (s || 200) / 900), 300); },
    bump: function (s) { noise(0.18, Math.min(0.45, 0.12 + (s || 100) / 600), 500); },
    fanfare: function () {
      [523, 523, 523, 659, 784, 659, 784, 1047].forEach(function (f, i) {
        tone(f, i * 0.14, i === 7 ? 0.8 : 0.16, 'sawtooth', 0.08);
      });
    },
    engineStart: engineStart, engineSet: engineSet, engineStop: engineStop
  };
})();
