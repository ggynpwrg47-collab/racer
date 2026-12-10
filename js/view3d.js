/* 3D-Ansicht mit Three.js. Die Fahrphysik bleibt in 2D (race.js);
 * hier wird nur dargestellt: Welt-(x, y) → 3D-(x, 0, y), Y zeigt nach oben.
 *
 * Kameras:
 *   'overview' – schwebende TV-Kamera, die das Feld im Blick behält
 *   'chase'    – Verfolgerkamera hinter jedem Fahrer (geteilter Bildschirm, bis 4 Fahrer) */
var View3D = (function () {
  var T = window.THREE;
  var renderer = null, canvas = null;
  var scene = null, sceneTrack = null, env = null;
  var cam = null, ccam = null;
  var cars = {};           // id → { group, wheels, front, brakeMat, label, labelText }
  var dust = null;
  var size = { w: 1, h: 1, dpr: 1 };
  var ov = { cx: 960, cz: 540, d: 2000, init: false };
  var chase = {};          // id → { yaw, x, z }
  var overlays = null;
  var lastT = 0;

  var SKY = {
    grass: { sky: '#9fd3ff', hemiSky: '#e6f4ff', hemiGround: '#4a8a3c', hemi: 1.5, sun: 2.4, sunCol: '#fff4dd' },
    desert: { sky: '#f6d9a2', hemiSky: '#fff1d6', hemiGround: '#b98544', hemi: 1.5, sun: 2.6, sunCol: '#ffe2b0' },
    city: { sky: '#0a0f1f', hemiSky: '#5a6c9c', hemiGround: '#141824', hemi: 0.9, sun: 0.7, sunCol: '#a8b8ff' },
    snow: { sky: '#cfe3f4', hemiSky: '#ffffff', hemiGround: '#9fb8cc', hemi: 1.6, sun: 2.0, sunCol: '#ffffff' },
    beach: { sky: '#8fd6ff', hemiSky: '#effaff', hemiGround: '#d9c48c', hemi: 1.5, sun: 2.5, sunCol: '#fff6e0' }
  };

  function supported() {
    if (!T) return false;
    try {
      var c = document.createElement('canvas');
      return !!(window.WebGL2RenderingContext && c.getContext('webgl2'));
    } catch (e) { return false; }
  }

  function init(cv, ovEl) {
    if (renderer) return true;
    if (!supported()) return false;
    canvas = cv;
    overlays = ovEl;
    try {
      renderer = new T.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' });
    } catch (e) { renderer = null; return false; }
    renderer.outputColorSpace = T.SRGBColorSpace;
    renderer.setScissorTest(false);
    cam = new T.PerspectiveCamera(36, 16 / 9, 10, 9000);
    ccam = new T.PerspectiveCamera(62, 16 / 9, 1, 6000);
    return true;
  }

  /* ------------------------------------------------------------ Hilfen */
  function col(c) { return new T.Color(c); }
  function lambert(c, extra) {
    var o = { color: col(c) };
    if (extra) for (var k in extra) o[k] = extra[k];
    return new T.MeshLambertMaterial(o);
  }
  function canvasTex(c) {
    var t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    return t;
  }
  function radialTex(inner, outer) {
    var c = document.createElement('canvas');
    c.width = c.height = 64;
    var x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, inner);
    g.addColorStop(1, outer);
    x.fillStyle = g;
    x.fillRect(0, 0, 64, 64);
    return canvasTex(c);
  }
  var shadowTex = null, glowTex = null;

  /* ------------------------------------------------------------ Strecke aufbauen */
  function build(track) {
    if (sceneTrack === track.id && scene) return;
    disposeScene();
    sceneTrack = track.id;
    cars = {};
    chase = {};
    ov.init = false;
    ov.key = null;
    var geo = TrackGeo.build(track);
    var th = Draw.THEMES[track.theme] || Draw.THEMES.grass;
    env = SKY[track.theme] || SKY.grass;
    if (!shadowTex) shadowTex = radialTex('rgba(0,0,0,0.55)', 'rgba(0,0,0,0)');
    if (!glowTex) glowTex = radialTex('rgba(255,220,150,0.9)', 'rgba(255,220,150,0)');

    scene = new T.Scene();
    scene.background = col(env.sky);
    scene.fog = new T.Fog(col(env.sky), 5000, 9000);
    scene.add(new T.HemisphereLight(col(env.hemiSky), col(env.hemiGround), env.hemi));
    var sun = new T.DirectionalLight(col(env.sunCol), env.sun);
    sun.position.set(-600, 1200, -300);
    scene.add(sun);

    // Boden: die 2D-Strecke als Textur
    var maxTex = renderer.capabilities.maxTextureSize;
    var tw = maxTex >= 4096 ? 4096 : 2048, thh = Math.round(tw * Draw.H / Draw.W);
    var c = document.createElement('canvas');
    c.width = tw; c.height = thh;
    var cx = c.getContext('2d');
    cx.scale(tw / Draw.W, thh / Draw.H);
    Draw.drawTrack(cx, track, { noDeco: true });
    var tex = canvasTex(c);
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    var ground = new T.Mesh(new T.PlaneGeometry(Draw.W, Draw.H), new T.MeshLambertMaterial({ map: tex }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(Draw.W / 2, 0, Draw.H / 2);
    scene.add(ground);
    var outer = new T.Mesh(new T.PlaneGeometry(16000, 16000), lambert(th.bg));
    outer.rotation.x = -Math.PI / 2;
    outer.position.set(Draw.W / 2, -0.6, Draw.H / 2);
    scene.add(outer);

    buildWalls(geo, track, th);
    buildStart(geo);
    buildFeatures(geo);
    buildDeco(track, geo, th);

    // Staub
    var N = 240, pos = new Float32Array(N * 3);
    for (var i = 0; i < N; i++) pos[i * 3 + 1] = -100;
    var dg = new T.BufferGeometry();
    dg.setAttribute('position', new T.BufferAttribute(pos, 3));
    dust = new T.Points(dg, new T.PointsMaterial({ color: col(th.runoff), size: 12, transparent: true, opacity: 0.55, depthWrite: false, map: radialTex('rgba(255,255,255,1)', 'rgba(255,255,255,0)') }));
    dust.frustumCulled = false;
    dust.userData = { list: [], N: N };
    scene.add(dust);
  }

  function disposeScene() {
    if (!scene) return;
    scene.traverse(function (o) {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) {
          if (m.map && m.map !== shadowTex && m.map !== glowTex) m.map.dispose();
          m.dispose();
        });
      }
    });
    scene = null;
  }

  // Begrenzungsmauer am Rand der Auslaufzone (nur wo sie nicht in einem anderen Streckenteil steht)
  function buildWalls(geo, track, th) {
    if (track.theme === 'beach') return;
    var BAND = geo.half + geo.runoff, s = geo.s, N = geo.N, HGT = 9;
    var cA = col(th.barrier), cB = col(th.barrier2);
    var verts = [], cols = [];
    [-1, 1].forEach(function (side) {
      var pts = [];
      for (var i = 0; i <= N; i += 2) {
        var p = s[i % N], off = (BAND + 4) * side;
        var x = p.x - Math.sin(p.a) * off, y = p.y + Math.cos(p.a) * off;
        pts.push({ x: x, y: y, ok: Draw.distToTrack(geo, x, y) >= BAND + 1 });
      }
      for (var k = 0; k < pts.length - 1; k++) {
        var a = pts[k], b = pts[k + 1];
        if (!a.ok || !b.ok) continue;
        var cc = (k >> 1) % 2 ? cA : cB;
        verts.push(a.x, 0, a.y, b.x, 0, b.y, b.x, HGT, b.y, a.x, 0, a.y, b.x, HGT, b.y, a.x, HGT, a.y);
        for (var q = 0; q < 6; q++) cols.push(cc.r, cc.g, cc.b);
      }
    });
    var g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(verts, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(cols, 3));
    g.computeVertexNormals();
    scene.add(new T.Mesh(g, new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })));
  }

  // Rampen als Holzkeile, Turbofelder mit wandernden Leuchtpfeilen
  var boostTex = null, boostMats = [];
  function buildFeatures(geo) {
    boostMats = [];
    (geo.features || []).forEach(function (f) {
      var r = Draw.featureRect(geo, f);
      if (f.type === 'ramp') {
        var H = 9, sh = new T.Shape();
        sh.moveTo(-r.l / 2, 0); sh.lineTo(r.l / 2, H); sh.lineTo(r.l / 2, 0); sh.closePath();
        var g = new T.ExtrudeGeometry(sh, { depth: r.w, bevelEnabled: false });
        g.translate(0, 0, -r.w / 2);
        var m = new T.Mesh(g, [lambert('#c98b4f'), lambert('#8a5a2b')]);
        m.position.set(r.x, 0, r.y);
        m.rotation.y = -r.a;
        scene.add(m);
        // gelb-schwarze Kante
        var edge = new T.Mesh(new T.BoxGeometry(1.2, H, r.w), lambert('#ffd23f'));
        edge.position.set(r.l / 2 - 0.6, H / 2, 0);
        m.add(edge);
      } else {
        if (!boostTex) {
          var c = document.createElement('canvas');
          c.width = 64; c.height = 32;
          var x = c.getContext('2d');
          x.fillStyle = 'rgba(255,255,255,0)';
          x.clearRect(0, 0, 64, 32);
          x.fillStyle = 'rgba(255,250,210,0.95)';
          x.beginPath(); x.moveTo(8, 4); x.lineTo(30, 16); x.lineTo(8, 28); x.lineTo(18, 28); x.lineTo(40, 16); x.lineTo(18, 4); x.closePath(); x.fill();
          boostTex = canvasTex(c);
          boostTex.wrapS = T.RepeatWrapping;
        }
        var t = boostTex.clone();
        t.needsUpdate = true;
        t.wrapS = T.RepeatWrapping;
        t.repeat.set(3, 1);
        var mat = new T.MeshBasicMaterial({ map: t, transparent: true, blending: T.AdditiveBlending, depthWrite: false });
        boostMats.push(mat);
        var pl = new T.Mesh(new T.PlaneGeometry(r.l, r.w), mat);
        pl.rotation.x = -Math.PI / 2;
        pl.rotation.z = -r.a;
        pl.position.set(r.x, 0.5, r.y);
        scene.add(pl);
      }
    });
  }

  // Startbogen mit Zielflagge
  function buildStart(geo) {
    var p = geo.s[0], half = geo.half + 16;
    var nx = -Math.sin(p.a), nz = Math.cos(p.a);
    var g = new T.Group();
    var postMat = lambert('#d9dde6');
    [-1, 1].forEach(function (sd) {
      var post = new T.Mesh(new T.BoxGeometry(5, 46, 5), postMat);
      post.position.set(p.x + nx * half * sd, 23, p.y + nz * half * sd);
      g.add(post);
    });
    var c = document.createElement('canvas');
    c.width = 256; c.height = 32;
    var x = c.getContext('2d');
    for (var i = 0; i < 32; i++) for (var j = 0; j < 4; j++) {
      x.fillStyle = (i + j) % 2 ? '#111' : '#fff';
      x.fillRect(i * 8, j * 8, 8, 8);
    }
    // Box-Seiten ±x zeigen in Fahrtrichtung → dort die Zielflagge
    var flag = new T.MeshLambertMaterial({ map: canvasTex(c) });
    var beam = new T.Mesh(new T.BoxGeometry(4, 9, half * 2 + 5), [flag, flag, postMat, postMat, postMat, postMat]);
    beam.position.set(p.x, 46, p.y);
    beam.rotation.y = -p.a;
    g.add(beam);
    scene.add(g);
  }

  /* ------------------------------------------------------------ Deko */
  function placeDeco(track, geo, th) {
    var rand = Draw.rng(Draw.hash(track.id + '3d'));
    var BAND = geo.half + geo.runoff, placed = [];
    var want = th.deco === 'palm' ? 60 : 110, tries = 0;
    while (placed.length < want && tries < 5000) {
      tries++;
      var x = 330 + rand() * (Draw.W - 330), y = -40 + rand() * (Draw.H + 60);
      var r = th.deco === 'cactus' ? 8 + rand() * 8 : 12 + rand() * 13;
      var d = Draw.distToTrack(geo, x, y);
      if (d < BAND + r + 6) continue;
      if (th.deco === 'palm' && d > BAND + 85) continue;
      var ok = true;
      for (var i = 0; i < placed.length && ok; i++) if (Math.hypot(placed[i].x - x, placed[i].y - y) < placed[i].r + r) ok = false;
      if (!ok) continue;
      placed.push({ x: x, y: y, r: r, k: rand(), rot: rand() * 6.28 });
    }
    return placed;
  }

  function instanced(geom, mat, list, fn) {
    if (!list.length) return;
    var m = new T.InstancedMesh(geom, mat, list.length);
    var o = new T.Object3D();
    list.forEach(function (it, i) {
      o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1);
      fn(o, it);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    });
    scene.add(m);
    return m;
  }

  function buildDeco(track, geo, th) {
    if (th.deco === 'building') return buildCity(track, geo);
    var items = placeDeco(track, geo, th);
    if (th.deco === 'tree') {
      instanced(new T.CylinderGeometry(1.6, 2.2, 1, 6), lambert('#7a5230'), items, function (o, it) {
        o.position.set(it.x, it.r * 0.5, it.y); o.scale.set(it.r / 8, it.r, it.r / 8);
      });
      var leaf = instanced(new T.IcosahedronGeometry(1, 0), lambert('#3a8f3a', { flatShading: true }), items, function (o, it) {
        o.position.set(it.x, it.r * 1.45, it.y); o.scale.set(it.r, it.r * 1.1, it.r); o.rotation.y = it.rot;
      });
      tint(leaf, items, ['#2f7d32', '#3c8c3a', '#26692b', '#4a9a40']);
    } else if (th.deco === 'pine') {
      instanced(new T.CylinderGeometry(1.5, 2, 1, 6), lambert('#6b4a2e'), items, function (o, it) {
        o.position.set(it.x, it.r * 0.3, it.y); o.scale.set(it.r / 8, it.r * 0.6, it.r / 8);
      });
      instanced(new T.ConeGeometry(1, 1, 7), lambert('#245a42', { flatShading: true }), items, function (o, it) {
        o.position.set(it.x, it.r * 1.3, it.y); o.scale.set(it.r, it.r * 1.8, it.r);
      });
      instanced(new T.ConeGeometry(1, 1, 7), lambert('#f4f8fb', { flatShading: true }), items, function (o, it) {
        o.position.set(it.x, it.r * 2.35, it.y); o.scale.set(it.r * 0.5, it.r * 0.7, it.r * 0.5);
      });
    } else if (th.deco === 'cactus') {
      var cac = items.filter(function (it) { return it.k >= 0.35; }), rocks = items.filter(function (it) { return it.k < 0.35; });
      var cm = lambert('#3f8a4a', { flatShading: true });
      instanced(new T.CylinderGeometry(1, 1, 1, 7), cm, cac, function (o, it) {
        o.position.set(it.x, it.r * 1.2, it.y); o.scale.set(it.r * 0.3, it.r * 2.4, it.r * 0.3);
      });
      [-1, 1].forEach(function (sd) {
        instanced(new T.CylinderGeometry(1, 1, 1, 6), cm, cac, function (o, it) {
          o.rotation.y = it.rot;
          var ox = Math.cos(it.rot) * it.r * 0.45 * sd, oz = -Math.sin(it.rot) * it.r * 0.45 * sd;
          o.position.set(it.x + ox, it.r * (1.3 + 0.3 * sd), it.y + oz);
          o.scale.set(it.r * 0.2, it.r * 0.9, it.r * 0.2);
        });
      });
      instanced(new T.DodecahedronGeometry(1, 0), lambert('#a77d55', { flatShading: true }), rocks, function (o, it) {
        o.position.set(it.x, it.r * 0.25, it.y); o.scale.set(it.r, it.r * 0.6, it.r * 0.85); o.rotation.y = it.rot;
      });
    } else if (th.deco === 'palm') {
      var trunk = lambert('#8a6239');
      instanced(new T.CylinderGeometry(1, 1.6, 1, 6), trunk, items, function (o, it) {
        o.position.set(it.x, it.r * 1.1, it.y); o.scale.set(it.r / 9, it.r * 2.2, it.r / 9);
        o.rotation.z = 0.12;
      });
      var lm = lambert('#2f9e44', { side: T.DoubleSide, flatShading: true });
      for (var l = 0; l < 6; l++) {
        (function (l) {
          instanced(new T.BoxGeometry(1, 0.15, 0.35), lm, items, function (o, it) {
            var a = it.rot + l / 6 * Math.PI * 2;
            o.position.set(it.x + 0.12 * it.r * 2.2 * 0.5 + Math.cos(a) * it.r * 0.55, it.r * 2.15, it.y - Math.sin(a) * it.r * 0.55);
            o.rotation.set(0, a, -0.45);
            o.scale.set(it.r * 1.2, it.r, it.r);
          });
        })(l);
      }
    }
  }

  function tint(mesh, items, palette) {
    if (!mesh) return;
    items.forEach(function (it, i) { mesh.setColorAt(i, col(palette[Math.floor(it.k * palette.length) % palette.length])); });
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  function buildCity(track, geo) {
    var rand = Draw.rng(Draw.hash(track.id + 'city'));
    var BAND = geo.half + geo.runoff, list = [];
    for (var gx = 340; gx < Draw.W + 60; gx += 70) {
      for (var gy = -60; gy < Draw.H + 60; gy += 70) {
        var w = 46 + rand() * 18, h = 46 + rand() * 18;
        var x = gx + (70 - w) / 2, y = gy + (70 - h) / 2, ok = true;
        for (var cx = 0; cx <= 1 && ok; cx += 0.5)
          for (var cy = 0; cy <= 1 && ok; cy += 0.5)
            if (Draw.distToTrack(geo, x + w * cx, y + h * cy) < BAND + 14) ok = false;
        if (!ok || rand() < 0.1) continue;
        var dd = Draw.distToTrack(geo, x + w / 2, y + h / 2) - BAND;
        var hgt = Math.min(40 + rand() * rand() * 170, 26 + dd * 0.9);
        list.push({ x: x + w / 2, y: y + h / 2, w: w, h: h, hgt: hgt, k: rand() });
      }
    }
    // Fenster-Textur
    var c = document.createElement('canvas');
    c.width = 64; c.height = 128;
    var x2 = c.getContext('2d');
    x2.fillStyle = '#1c2233';
    x2.fillRect(0, 0, 64, 128);
    for (var wy = 4; wy < 128; wy += 10) for (var wx = 4; wx < 64; wx += 10) {
      var r = Math.random();
      x2.fillStyle = r < 0.35 ? '#ffd66b' : r < 0.45 ? '#7cc8ff' : '#2a3247';
      x2.fillRect(wx, wy, 5, 6);
    }
    var wt = canvasTex(c);
    wt.wrapS = wt.wrapT = T.RepeatWrapping;
    var side = new T.MeshLambertMaterial({ map: wt, emissive: col('#ffffff'), emissiveMap: wt, emissiveIntensity: 0.85 });
    var roof = lambert('#252b3b');
    var m = instanced(new T.BoxGeometry(1, 1, 1), [side, side, roof, roof, side, side], list, function (o, b) {
      o.position.set(b.x, b.hgt / 2, b.y); o.scale.set(b.w, b.hgt, b.h);
    });
    tint(m, list, ['#c9d3ea', '#b9c2dc', '#d8d0f0', '#c2d8e8']);

    // Laternen mit Lichtkegeln
    var s = geo.s, lamps = [];
    for (var i = 0; i < geo.N; i += 22) {
      for (var sd = -1; sd <= 1; sd += 2) {
        var off = (geo.half + geo.runoff - 8) * sd;
        var lx = s[i].x - Math.sin(s[i].a) * off, ly = s[i].y + Math.cos(s[i].a) * off;
        if (Draw.distToTrack(geo, lx, ly) < geo.half + 12) continue;
        lamps.push({ x: lx, y: ly });
      }
    }
    instanced(new T.CylinderGeometry(0.8, 1, 34, 5), lambert('#8b93a8'), lamps, function (o, l) { o.position.set(l.x, 17, l.y); });
    instanced(new T.SphereGeometry(2.6, 8, 6), new T.MeshBasicMaterial({ color: col('#fff1c4') }), lamps, function (o, l) { o.position.set(l.x, 35, l.y); });
    instanced(new T.PlaneGeometry(90, 90), new T.MeshBasicMaterial({ map: glowTex, transparent: true, opacity: 0.4, blending: T.AdditiveBlending, depthWrite: false }), lamps, function (o, l) {
      o.position.set(l.x, 0.4, l.y); o.rotation.x = -Math.PI / 2;
    });
    var pg = new T.BufferGeometry();
    pg.setAttribute('position', new T.Float32BufferAttribute([].concat.apply([], lamps.map(function (l) { return [l.x, 35, l.y]; })), 3));
    scene.add(new T.Points(pg, new T.PointsMaterial({ map: glowTex, size: 40, transparent: true, blending: T.AdditiveBlending, depthWrite: false })));
  }

  /* ------------------------------------------------------------ Autos */
  function shapeFromPts(pts) {
    var sh = new T.Shape();
    sh.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i++) sh.lineTo(pts[i][0], pts[i][1]);
    sh.closePath();
    return sh;
  }
  function roundedRect(l, w, r) {
    var sh = new T.Shape(), x = -l / 2, y = -w / 2;
    sh.moveTo(x + r, y);
    sh.lineTo(x + l - r, y); sh.quadraticCurveTo(x + l, y, x + l, y + r);
    sh.lineTo(x + l, y + w - r); sh.quadraticCurveTo(x + l, y + w, x + l - r, y + w);
    sh.lineTo(x + r, y + w); sh.quadraticCurveTo(x, y + w, x, y + w - r);
    sh.lineTo(x, y + r); sh.quadraticCurveTo(x, y, x + r, y);
    return sh;
  }
  // Grundriss (2D, x vorne, y rechts) → Körper mit Höhe h ab Bodenabstand y0
  function extrude(shape, h, y0) {
    var g = new T.ExtrudeGeometry(shape, { depth: h, bevelEnabled: true, bevelThickness: 0.8, bevelSize: 0.8, bevelSegments: 1, curveSegments: 6 });
    g.rotateX(Math.PI / 2);
    g.translate(0, y0 + h, 0);
    return g;
  }
  function box(w, h, d, mat, x, y, z) {
    var m = new T.Mesh(new T.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    return m;
  }

  function makeCar(c) {
    var def = c.def, color = c.color;
    var g = new T.Group(), body = new T.Group();
    g.add(body);
    var paint = new T.MeshLambertMaterial({ color: col(color) });
    var dark = new T.MeshLambertMaterial({ color: col(color).multiplyScalar(0.55) });
    var glass = new T.MeshLambertMaterial({ color: col('#1b2433') });
    var black = new T.MeshLambertMaterial({ color: col('#151515') });
    var white = lambert('#f4f4f4');
    var brakeMat = new T.MeshLambertMaterial({ color: col('#7a0d0d'), emissive: col('#ff2020'), emissiveIntensity: 0 });
    var headMat = new T.MeshBasicMaterial({ color: col('#fff6c0') });
    var wheels = [], fronts = [];
    function wheel(x, z, r, w) {
      var wg = new T.Group();
      var m = new T.Mesh(new T.CylinderGeometry(r, r, w, 12), black);
      m.rotation.x = Math.PI / 2;
      var hub = new T.Mesh(new T.CylinderGeometry(r * 0.45, r * 0.45, w + 0.2, 8), lambert('#bfc5cf'));
      hub.rotation.x = Math.PI / 2;
      var spin = new T.Group();
      spin.add(m); spin.add(hub);
      wg.add(spin);
      wg.position.set(x, r, z);
      g.add(wg);
      wheels.push({ spin: spin, r: r });
      if (x > 0) fronts.push(wg);
    }
    var L = def.len, W = def.wid;
    if (def.id === 'blitz') {
      body.add(new T.Mesh(extrude(shapeFromPts([[-15, -6.5], [4, -7], [13, -4.5], [15.5, -2], [15.5, 2], [13, 4.5], [4, 7], [-15, 6.5]]), 3.6, 2.2), paint));
      body.add(box(28, 0.4, 3, white, 0, 7.05, 0));
      var cock = new T.Mesh(new T.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), glass);
      cock.scale.set(6.5, 4, 4.2);
      cock.position.set(1, 6.6, 0);
      body.add(cock);
      body.add(box(3.5, 0.9, 17, dark, -15.5, 11, 0));
      body.add(box(1.2, 4, 1.2, dark, -15, 8.5, -5));
      body.add(box(1.2, 4, 1.2, dark, -15, 8.5, 5));
      wheel(9, -7.3, 3.5, 3.4); wheel(9, 7.3, 3.5, 3.4); wheel(-10, -7.6, 3.9, 4); wheel(-10, 7.6, 3.9, 4);
    } else if (def.id === 'flitzer') {
      body.add(new T.Mesh(extrude(roundedRect(25, 14, 5), 5.5, 2.2), paint));
      body.add(box(12, 5, 12.4, glass, -1, 11.5, 0));
      body.add(box(11, 1.4, 12.8, new T.MeshLambertMaterial({ color: col(color).lerp(col('#ffffff'), 0.35) }), -1.5, 14.6, 0));
      wheel(7.5, -6.8, 3.2, 3); wheel(7.5, 6.8, 3.2, 3); wheel(-7.5, -6.8, 3.2, 3); wheel(-7.5, 6.8, 3.2, 3);
    } else {
      body.add(box(31, 7.5, 17, paint, 0, 8.2, 0));
      body.add(box(16, 7, 15.6, glass, -1.5, 15.6, 0));
      body.add(box(16.5, 1.2, 16, dark, -1.5, 19.6, 0));
      for (var k = -7; k <= 4; k += 3.6) body.add(box(0.8, 1, 15, lambert('#c8ccd4'), k, 20.6, 0));
      var spare = new T.Mesh(new T.CylinderGeometry(4, 4, 2.4, 12), black);
      spare.rotation.z = Math.PI / 2;
      spare.position.set(-16.6, 9, 0);
      body.add(spare);
      body.add(box(2, 2, 17.5, lambert('#2b2b2b'), 15.6, 5.2, 0));
      wheel(10, -8.6, 4.6, 4.6); wheel(10, 8.6, 4.6, 4.6); wheel(-10, -8.6, 4.6, 4.6); wheel(-10, 8.6, 4.6, 4.6);
    }
    var fy = def.id === 'brummer' ? 9 : 4.6, rearX = -L / 2 - 0.4, frontX = L / 2 - 0.2;
    body.add(box(1, 1.6, 3, brakeMat, rearX, fy, -W / 2 + 2.6));
    body.add(box(1, 1.6, 3, brakeMat, rearX, fy, W / 2 - 2.6));
    body.add(box(1, 1.4, 2.6, headMat, frontX, fy, -W / 2 + 2.6));
    body.add(box(1, 1.4, 2.6, headMat, frontX, fy, W / 2 - 2.6));
    // Schatten
    var sh = new T.Mesh(new T.PlaneGeometry(L + 10, W + 10), new T.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
    sh.rotation.x = -Math.PI / 2;
    sh.position.set(-1, 0.35, 1);
    g.add(sh);
    // Auspuffflammen
    var flames = new T.Group();
    var fo = new T.MeshBasicMaterial({ color: col('#ff7a1a'), transparent: true, opacity: 0.9, blending: T.AdditiveBlending, depthWrite: false });
    var fi = new T.MeshBasicMaterial({ color: col('#fff3a0'), transparent: true, opacity: 0.95, blending: T.AdditiveBlending, depthWrite: false });
    var ey = def.id === 'brummer' ? 5.5 : 4;
    [-W / 4, W / 4].forEach(function (zz) {
      var outer = new T.Mesh(new T.ConeGeometry(1.8, 10, 8), fo);
      outer.rotation.z = Math.PI / 2;           // Spitze nach hinten
      outer.position.set(-L / 2 - 5, ey, zz);
      var inner = new T.Mesh(new T.ConeGeometry(0.9, 6, 6), fi);
      inner.rotation.z = Math.PI / 2;
      inner.position.set(-L / 2 - 3, ey, zz);
      flames.add(outer); flames.add(inner);
    });
    flames.visible = false;
    body.add(flames);
    // Namensschild
    var label = makeLabel(c.name, color);
    label.position.set(0, def.id === 'brummer' ? 26 : 20, 0);
    g.add(label);
    scene.add(g);
    return { group: g, body: body, wheels: wheels, fronts: fronts, brakeMat: brakeMat, label: label, roll: 0, shadow: sh, flames: flames, pitch: 0 };
  }

  function makeLabel(text, color) {
    var c = document.createElement('canvas');
    var x = c.getContext('2d');
    x.font = '900 40px "Nunito", "Segoe UI", system-ui, sans-serif';
    var w = Math.ceil(x.measureText(text).width) + 36;
    c.width = w; c.height = 60;
    x.font = '900 40px "Nunito", "Segoe UI", system-ui, sans-serif';
    x.fillStyle = color;
    Draw.rrect(x, 2, 2, w - 4, 56, 28);
    x.fill();
    x.fillStyle = '#10131f';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText(text, w / 2, 32);
    var sp = new T.Sprite(new T.SpriteMaterial({ map: canvasTex(c), depthTest: false, sizeAttenuation: false, transparent: true }));
    sp.center.set(0.5, 0);
    sp.userData.aspect = w / 60;
    sp.renderOrder = 10;
    return sp;
  }

  /* ------------------------------------------------------------ Pro Bild */
  function sync(race, dt) {
    var seen = {};
    race.cars.forEach(function (c) {
      var o = cars[c.id];
      if (!o) o = cars[c.id] = makeCar(c);
      seen[c.id] = true;
      o.group.position.set(c.x, c.z || 0, c.y);
      o.shadow.position.y = 0.35 - (c.z || 0);          // Schatten bleibt am Boden
      o.shadow.material.opacity = Math.max(0.25, 1 - (c.z || 0) / 80);
      // im Sprung: Nase hebt sich beim Steigen und senkt sich beim Fallen
      var tp = c.air ? Math.max(-0.35, Math.min(0.35, (c.vz || 0) / Math.max(150, c.speed) * 0.8)) : 0;
      o.pitch += (tp - o.pitch) * Math.min(1, dt * 10);
      o.body.rotation.z = o.pitch;
      o.flames.visible = !!c.flame;
      if (c.flame) {
        var fs = (c.boostT > 0 ? 1.7 : 1) * (0.7 + Math.random() * 0.6);
        o.flames.scale.set(fs, 1, 1);
        o.flames.position.x = -(fs - 1) * c.def.len * 0.12;
      }
      o.group.rotation.y = -c.a;
      // Räder drehen, Vorderräder lenken, Karosserie neigt sich in Kurven
      var vf = c.vx * Math.cos(c.a) + c.vy * Math.sin(c.a);
      o.wheels.forEach(function (w) { w.spin.rotation.z -= vf * dt / w.r; });
      o.fronts.forEach(function (f) { f.rotation.y = -c.steer * 0.45; });
      var targetRoll = Math.max(-0.09, Math.min(0.09, c.steer * Math.min(1, c.speed / 300) * 0.09));
      o.roll += (targetRoll - o.roll) * Math.min(1, dt * 8);
      o.body.rotation.x = o.roll;
      o.brakeMat.emissiveIntensity = c.braking ? 1.4 : 0;
      o.label.material.opacity = c.finished ? 0.55 : 1;
    });
    Object.keys(cars).forEach(function (id) {
      if (!seen[id]) { scene.remove(cars[id].group); delete cars[id]; }
    });
    // Turbopfeile laufen
    var now = performance.now() / 1000;
    boostMats.forEach(function (m) { m.map.offset.x = -(now * 2.2 % 1); m.opacity = 0.65 + Math.sin(now * 8) * 0.25; });
    // Staub neben der Straße
    var d = dust.userData, list = d.list;
    race.cars.forEach(function (c) {
      if (c.onRoad || c.speed < 70 || list.length >= d.N || Math.random() > 0.7) return;
      var fx = Math.cos(c.a), fy = Math.sin(c.a);
      list.push({ x: c.x - fx * 12 + (Math.random() - 0.5) * 8, y: 2, z: c.y - fy * 12 + (Math.random() - 0.5) * 8,
        vx: -fx * 25 + (Math.random() - 0.5) * 30, vy: 12 + Math.random() * 10, vz: -fy * 25 + (Math.random() - 0.5) * 30, life: 0.7 });
    });
    var pos = dust.geometry.attributes.position.array;
    for (var i = list.length - 1; i >= 0; i--) {
      var p = list[i];
      p.life -= dt;
      if (p.life <= 0) { list.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    }
    for (var k = 0; k < d.N; k++) {
      var q = list[k];
      pos[k * 3] = q ? q.x : 0; pos[k * 3 + 1] = q ? q.y : -100; pos[k * 3 + 2] = q ? q.z : 0;
    }
    dust.geometry.attributes.position.needsUpdate = true;
  }

  // Schilder sollen auf dem Bildschirm etwa gleich groß bleiben: frac = Anteil der Bildhöhe
  function labelScale(camera, frac) {
    var hgt = frac * 2 * Math.tan(camera.fov * Math.PI / 360);
    Object.keys(cars).forEach(function (id) {
      var l = cars[id].label;
      l.scale.set(hgt * l.userData.aspect, hgt, 1);
    });
  }

  /* Kamera so weit weg, dass das Rechteck (cx±hx, cz±hz) in den Bereich passt */
  var PITCH = 58 * Math.PI / 180;
  var tmpV = null;
  function placeOverview(cx, cz, d) {
    cam.position.set(cx, Math.sin(PITCH) * d, cz + Math.cos(PITCH) * d);
    cam.lookAt(cx, 0, cz);
    cam.updateMatrixWorld();
  }
  function fits(cx, cz, hx, hz, d, region) {
    placeOverview(cx, cz, d);
    var xs = [cx - hx, cx + hx], zs = [cz - hz, cz + hz];
    for (var i = 0; i < 2; i++) for (var j = 0; j < 2; j++) {
      tmpV.set(xs[i], 0, zs[j]).project(cam);
      if (tmpV.x < region[0] || tmpV.x > region[1] || tmpV.y < region[2] || tmpV.y > region[3]) return false;
    }
    return true;
  }
  function fitDistance(cx, cz, hx, hz, region) {
    var lo = 200, hi = 8000;
    for (var k = 0; k < 18; k++) {
      var mid = (lo + hi) / 2;
      if (fits(cx, cz, hx, hz, mid, region)) hi = mid; else lo = mid;
    }
    return hi;
  }

  function overview(race, dt, x, y, w, h, hudFrac) {
    if (!tmpV) tmpV = new T.Vector3();
    cam.aspect = w / h;
    // links liegt die Rangliste – Bild etwas nach rechts schieben
    var shift = hudFrac ? hudFrac * w * 0.5 : 0;
    if (shift) cam.setViewOffset(w, h, -shift, 0, w, h); else cam.clearViewOffset();
    cam.updateProjectionMatrix();
    var region = [-1 + hudFrac * 2 + 0.03, 0.96, -0.92, 0.84];
    // ganze Strecke im Bild, die Kamera schwebt leicht in Richtung des Feldes
    var full = race.geo.bbox || (race.geo.bbox = trackBox(race.geo));
    var key = w + 'x' + h + ':' + hudFrac;
    if (ov.key !== key) { ov.key = key; ov.dFull = fitDistance(full.cx, full.cz, full.hx, full.hz, region); ov.init = false; }
    var act = race.cars.filter(function (c) { return !c.finished; });
    if (!act.length) act = race.cars;
    var mx = 0, mz = 0;
    act.forEach(function (c) { mx += c.x; mz += c.y; });
    mx /= act.length; mz /= act.length;
    var cx = full.cx + (mx - full.cx) * 0.12, cz = full.cz + (mz - full.cz) * 0.12;
    var dT = ov.dFull * (race.phase === 'countdown' ? 0.86 : 0.93);
    var k = ov.init ? 1 - Math.exp(-dt * 0.8) : 1;
    ov.init = true;
    ov.cx += (cx - ov.cx) * k; ov.cz += (cz - ov.cz) * k; ov.d += (dT - ov.d) * k;
    placeOverview(ov.cx, ov.cz, ov.d);
    scene.fog.near = 6000; scene.fog.far = 9000;
    labelScale(cam, 0.026);
    renderer.setViewport(x, y, w, h);
    renderer.setScissor(x, y, w, h);
    renderer.render(scene, cam);
  }

  function trackBox(geo) {
    var b = geo.half + geo.runoff, minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
    geo.s.forEach(function (p) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minZ = Math.min(minZ, p.y); maxZ = Math.max(maxZ, p.y); });
    return { cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2, hx: (maxX - minX) / 2 + b, hz: (maxZ - minZ) / 2 + b };
  }

  function chaseView(race, c, dt, x, y, w, h) {
    var st = chase[c.id];
    var vel = Math.hypot(c.vx, c.vy);
    var aim = c.a;
    if (!st) st = chase[c.id] = { yaw: aim };
    var diff = aim - st.yaw;
    while (diff > Math.PI) diff -= 2 * Math.PI;
    while (diff < -Math.PI) diff += 2 * Math.PI;
    st.yaw += diff * Math.min(1, dt * 4.5);
    var back = 68 + vel * 0.04, up = 30;
    ccam.position.set(c.x - Math.cos(st.yaw) * back, up, c.y - Math.sin(st.yaw) * back);
    ccam.lookAt(c.x + Math.cos(st.yaw) * 40, 6, c.y + Math.sin(st.yaw) * 40);
    ccam.fov = 60 + Math.min(12, vel / 40);
    ccam.aspect = w / h;
    ccam.updateProjectionMatrix();
    scene.fog.near = 900; scene.fog.far = 2600;
    var own = cars[c.id];
    if (own) own.label.visible = false;
    labelScale(ccam, 0.03);
    renderer.setViewport(x, y, w, h);
    renderer.setScissor(x, y, w, h);
    renderer.render(scene, ccam);
    if (own) own.label.visible = true;
  }

  function resize(w, h, dpr) {
    if (!renderer) return;
    size = { w: w, h: h, dpr: dpr };
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
  }

  /* mode: 'overview' | 'chase'; followIds: Fahrer mit eigener Kamera (max. 4) */
  function render(race, mode, followIds, hudFrac) {
    if (!renderer || !scene) return;
    var now = performance.now();
    var dt = Math.min(0.05, lastT ? (now - lastT) / 1000 : 0.016);
    lastT = now;
    sync(race, dt);
    var W = size.w, H = size.h;
    renderer.setScissorTest(true);
    var follow = mode === 'chase' ? race.cars.filter(function (c) { return followIds.indexOf(c.id) >= 0; }).slice(0, 4) : [];
    var html = '';
    if (!follow.length) {
      overview(race, dt, 0, 0, W, H, hudFrac);
    } else {
      var vps = layout(follow.length, W, H);
      follow.forEach(function (c, i) {
        var v = vps[i];
        chaseView(race, c, dt, v.x, v.y, v.w, v.h);
        html += vpLabel(c, race, v, H);
      });
      if (follow.length === 3) {           // freies Viertel: Übersicht
        var v4 = vps[3];
        overview(race, dt, v4.x, v4.y, v4.w, v4.h, 0);
      }
    }
    renderer.setScissorTest(false);
    if (overlays && overlays.__html !== html) { overlays.innerHTML = html; overlays.__html = html; }
  }

  function layout(n, W, H) {
    if (n === 1) return [{ x: 0, y: 0, w: W, h: H }];
    if (n === 2) return [{ x: 0, y: H / 2, w: W, h: H / 2 }, { x: 0, y: 0, w: W, h: H / 2 }];
    var hw = W / 2, hh = H / 2;
    return [{ x: 0, y: hh, w: hw, h: hh }, { x: hw, y: hh, w: hw, h: hh }, { x: 0, y: 0, w: hw, h: hh }, { x: hw, y: 0, w: hw, h: hh }];
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }
  function vpLabel(c, race, v, H) {
    // WebGL zählt y von unten, CSS von oben
    var top = (H - v.y - v.h), lap = Math.max(1, Math.min(c.lap, race.laps));
    return '<div class="vp" style="left:' + v.x + 'px;top:' + top + 'px;width:' + v.w + 'px;height:' + v.h + 'px;--c:' + c.color + '">' +
      '<div class="vpbox"><span class="vpn">' + esc(c.avatar) + ' ' + esc(c.name) + '</span>' +
      '<span class="vpp">' + (c.finished ? '🏁 ' : 'P') + c.pos + '<small>/' + race.cars.length + '</small></span>' +
      (c.finished ? '' : '<span class="vpl">Runde ' + lap + '/' + race.laps + '</span>') + '</div></div>';
  }

  return { supported: supported, init: init, build: build, render: render, resize: resize };
})();
