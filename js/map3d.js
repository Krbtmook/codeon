/*
 * map3d.js — 3D 교실 지도 (three.js)
 * ------------------------------------------------------------
 * 좌표: x = 왼쪽(-) ~ 오른쪽(+), z = 칠판 쪽(-) ~ 뒷벽 쪽(+), y = 높이.  단위는 대략 미터.
 * 배치도(2-7 교실)와 같은 방향입니다: 칠판이 위쪽, 입구가 오른쪽 앞, 출구가 오른쪽 뒤.
 * 책상 위치와 교실 크기는 data.js 의 desks, room 에서 읽습니다.
 *
 * 밖에서 쓰는 기능 (app.js 가 호출)
 *   setPart(n)        1부/2부 배치로 바꾸기
 *   focus(ids)        그 구역으로 카메라를 옮기고 강조
 *   highlight(ids)    카메라는 그대로 두고 강조만
 *   overview()        전체 보기 / topView() 위에서 보기 / entranceView() 입구에서 보기
 *   showRoute(on)     관람 동선 표시
 */
(function (root) {
  'use strict';
  var THREE = root.THREE;

  var COLORS = {
    info:   { top: 0xF6C9C4, accent: 0xE0605A, css: '#E0605A' },
    exp:    { top: 0xD3E9CC, accent: 0x4FA04A, css: '#3F8F3A' },
    career: { top: 0xFFE9A6, accent: 0xE0A800, css: '#B88600' },
    check:  { top: 0xDAD0EA, accent: 0x7E5BB5, css: '#7E5BB5' },
    photo:  { top: 0xFDD9BC, accent: 0xF2811D, css: '#E26F0A' },
    wall:   { top: 0xC8DCF3, accent: 0x3F7FCB, css: '#3F7FCB' },
    none:   { top: 0xF1F3F6, accent: 0x9AA3AF, css: '#9AA3AF' }
  };

  var DESK = { w: 0.96, d: 0.57, h: 0.74 };
  var CHAIR_GAP = 0.25;                                        // 책상 끝에서 의자 가운데까지
  var DIR = { front: [0, -1], back: [0, 1], left: [-1, 0], right: [1, 0] };   // 의자가 있는 쪽

  /*
   * 추천 동선이 지나는 길. 가구 사이의 빈 통로 위치만 적는다.
   *   up·right 체험 ㅁ자와 진로 전시 사이의 넓은 통로 (올라가는 줄, 진로 전시를 따라 내려가는 줄) / wall 창가 통로
   *   show 칠판 전시 앞 / front 교탁과 체험 ㅁ자 사이 / back 도장 확인 책상 앞 / rear 체험 ㅁ자와 포토부스 사이
   */
  var WAY = { wall: -5.15, up: 0.85, right: 2.3, show: -4.05, front: -3.22, back: 2.1, rear: 2.75 };

  function roundedRect(w, d, r) {
    var s = new THREE.Shape(), x = -w / 2, y = -d / 2;
    s.moveTo(x + r, y);
    s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
    s.lineTo(x + w, y + d - r); s.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
    s.lineTo(x + r, y + d); s.quadraticCurveTo(x, y + d, x, y + d - r);
    s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
    return s;
  }

  function canvasTexture(w, h, draw) {
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    var t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }

  function create(container, DATA, handlers) {
    handlers = handlers || {};
    var A = DATA.assignment;
    var teamById = {};
    DATA.teams.forEach(function (t) { teamById[t.id] = t; });
    var careerById = {};
    DATA.career.forEach(function (c) { careerById[c.id] = c; });
    var part = 1;
    var ROOM = { x0: -DATA.room.w / 2, x1: DATA.room.w / 2, z0: -DATA.room.d / 2, z1: DATA.room.d / 2, h: DATA.room.h };
    var DOOR_Z = { in: ROOM.z0 + 0.8, out: ROOM.z1 - 0.8 };
    // 전시물이 붙는 벽: side 가 'front' 면 칠판, 아니면 뒷벽. f 는 벽에서 교실 안쪽으로 향하는 방향
    function wallOf(def) { return def.side === 'front' ? { z: ROOM.z0 + 0.085, f: 1, y: 1.645 } : { z: ROOM.z1 - 0.1, f: -1, y: 1.55 }; }
    var SHOW_FRONT = DATA.zones.some(function (q) { return q.kind === 'wall' && q.side === 'front'; });   // 칠판에 전시물이 붙으면 칠판 글씨는 뺀다
    var PROP = {}; (DATA.props || []).forEach(function (q) { PROP[q.id] = q; });
    var TEACHER = PROP.teacher || { x: 0.58, z: ROOM.z0 + 1.34 }, TV = PROP.tv || { x: -4.78, z: ROOM.z0 + 0.63, y: 2.26 }, TABLET = PROP.tablet || { x: -4.0, z: 2.33 };
    var PLAN = root.CODEON_CROWD.classroom(DATA, { sit: true });   // 부원이 앉는 안쪽 의자(hosts), 포토부스 담당이 서는 자리(staff), 사람이 다니는 길

    // 실사풍 교실(room3d.js)을 쓸 수 있으면 겉모습만 바꿔 끼운다. 아래의 기능 코드는 두 모습이 함께 쓴다.
    var REAL = !!(root.CODEON_REAL && root.CODEON_REAL.match(DATA)), room = null, folk = null;
    var junk = new THREE.Group();                              // 실사풍일 때 쓰지 않는 기본 모형을 담아 두는 곳 (화면에 넣지 않음)

    // ---------- 기본 장면 ----------
    var renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(root.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);
    renderer.domElement.setAttribute('aria-label', '교실 3D 지도');

    var scene = new THREE.Scene();
    // near/far 범위를 좁혀야 깊이 계산이 정밀해져서, 가까이 붙은 면이 깜빡이지 않는다
    var camera = new THREE.PerspectiveCamera(32, 1, 0.6, 120);

    scene.add(new THREE.HemisphereLight(0xffffff, 0xF1DFC8, 2.0));
    var sun = new THREE.DirectionalLight(0xFFE9C9, 1.7);
    sun.position.set(-7, 15, 6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -11; sun.shadow.camera.right = 11;
    sun.shadow.camera.top = 11; sun.shadow.camera.bottom = -11;
    sun.shadow.camera.near = 1; sun.shadow.camera.far = 40;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 5;
    scene.add(sun);
    if (REAL) {
      root.CODEON_REAL.useNeutralTone(THREE, renderer, 1.28);
      scene.children[0].intensity = 1.9; scene.children[0].groundColor.set(0xC9BBA8);
      sun.position.set(-5, 14, -2.5); sun.intensity = 1.9; sun.color.set(0xFFF1DE);
      room = root.CODEON_REAL.build({ THREE: THREE, scene: scene, DATA: DATA, ROOM: ROOM });
      folk = root.CODEON_REAL.people({ THREE: THREE });
      // 바닥의 가구 그림자는 이미 입혀져 있으므로, 움직이는 사람의 그림자만 따로 받는다
      var catcher = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.x1 - ROOM.x0, ROOM.z1 - ROOM.z0), new THREE.ShadowMaterial({ opacity: 0.3 }));
      catcher.rotation.x = -Math.PI / 2; catcher.position.y = 0.01; catcher.receiveShadow = true; scene.add(catcher);
    }
    function put(name, parent) { if (room && room.groups[name]) parent.add(room.groups[name]); }

    function mat(color, opts) {
      var o = { color: color, roughness: 0.85, metalness: 0 };
      if (opts) for (var k in opts) o[k] = opts[k];
      return new THREE.MeshStandardMaterial(o);
    }
    // 다른 면 위에 딱 붙여 그리는 얇은 면(바닥 표시, 화면, 포스터)에 쓰는 설정
    function decal(material) {
      material.polygonOffset = true; material.polygonOffsetFactor = -4; material.polygonOffsetUnits = -4;
      return material;
    }
    function box(w, h, d, material, x, y, z, parent, shadow) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
      m.position.set(x, y, z);
      if (shadow !== false) { m.castShadow = true; m.receiveShadow = true; }
      (parent || scene).add(m);
      return m;
    }

    // ---------- 바닥과 벽 ----------
    var stage = scene; if (REAL) scene = junk;
    var roomW = ROOM.x1 - ROOM.x0, roomD = ROOM.z1 - ROOM.z0, cx = (ROOM.x0 + ROOM.x1) / 2, cz = (ROOM.z0 + ROOM.z1) / 2;
    var floorTex = canvasTexture(1024, 1024, function (g, w, h) {   // 밝은 나무 마루
      var tones = ['#F0DFC5', '#EDDABD', '#F3E4CD', '#EBD7B9', '#F1E0C8'], rowH = h / 16, k = 0;
      for (var r = 0; r < 16; r++) {
        var x = -((r * 137) % 256);
        while (x < w) {
          var len = 256 + ((r * 53 + k * 71) % 3) * 64;
          g.fillStyle = tones[(r * 3 + k++) % tones.length]; g.fillRect(x, r * rowH, len, rowH);
          g.fillStyle = 'rgba(150,112,70,0.20)'; g.fillRect(x + len - 1, r * rowH, 1.5, rowH);
          x += len;
        }
        g.fillStyle = 'rgba(150,112,70,0.16)'; g.fillRect(0, r * rowH, w, 1.5);
      }
    });
    floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
    floorTex.repeat.set(roomW / 4.8, roomD / 4.8);
    var floor = new THREE.Mesh(new THREE.PlaneGeometry(roomW, roomD), mat(0xffffff, { map: floorTex, roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(cx, 0, cz); floor.receiveShadow = true;
    scene.add(floor);
    // 바닥 두께 (옆에서 봤을 때 판처럼 보이게)
    box(roomW + 0.3, 0.3, roomD + 0.3, mat(0xE3D2B6), cx, -0.18, cz, scene, false);   // 윗면이 바닥(y=0)과 겹치지 않게 살짝 내림

    // 벽: 안쪽 면만 그려서, 카메라가 벽 뒤에 있으면 벽이 투명해 보인다 (인형의 집 방식)
    var wallTex = canvasTexture(16, 512, function (g, w, h) {         // 위는 크림색, 아래는 은은한 초록
      g.fillStyle = '#FFF8EC'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#D6E3D3'; g.fillRect(0, h * 0.68, w, h * 0.32);
      g.fillStyle = '#FFFFFF'; g.fillRect(0, h * 0.665, w, h * 0.018);
    });
    var wallMat = mat(0xFFFFFF, { map: wallTex, side: THREE.FrontSide, roughness: 1, emissive: 0xFFF6EA, emissiveMap: wallTex, emissiveIntensity: 0.26 });
    function wall(w, x, z, ry) {
      var m = new THREE.Mesh(new THREE.PlaneGeometry(w, ROOM.h), wallMat);
      m.position.set(x, ROOM.h / 2, z); m.rotation.y = ry; m.receiveShadow = true;
      scene.add(m);
    }
    wall(roomW, cx, ROOM.z0, 0);              // 앞벽 (칠판)
    wall(roomW, cx, ROOM.z1, Math.PI);        // 뒷벽
    wall(roomD, ROOM.x0, cz, Math.PI / 2);    // 왼쪽 벽
    wall(roomD, ROOM.x1, cz, -Math.PI / 2);   // 오른쪽 벽
    // 걸레받이: 벽이 투명해져도 방의 테두리가 보이도록
    var skirt = mat(0xD9C6A8);
    // 벽면과 같은 평면에 놓이면 두 면이 번갈아 보이며 깜빡이므로, 벽 바깥으로 2cm 띄운다
    var GAP = 0.02;
    box(roomW + 0.34, 0.22, 0.15, skirt, cx, 0.11, ROOM.z0 - 0.075 - GAP, scene, false);
    box(roomW + 0.34, 0.22, 0.15, skirt, cx, 0.11, ROOM.z1 + 0.075 + GAP, scene, false);
    box(0.15, 0.22, roomD, skirt, ROOM.x0 - 0.075 - GAP, 0.11, cz, scene, false);
    box(0.15, 0.22, roomD, skirt, ROOM.x1 + 0.075 + GAP, 0.11, cz, scene, false);

    // ---------- 문 ----------
    function door(x, z, ry, color, label, arrowDir) {
      var g = new THREE.Group();
      g.position.set(x, 0, z); g.rotation.y = ry;
      var frame = mat(color);
      box(0.12, 2.15, 0.14, frame, -0.62, 1.075, 0, g);
      box(0.12, 2.15, 0.14, frame, 0.62, 1.075, 0, g);
      box(1.36, 0.12, 0.14, frame, 0, 2.2, 0, g);
      var leaf = box(1.12, 2.1, 0.05, mat(0xF7E9D3), 0.5, 1.05, 0.52, g);
      leaf.rotation.y = Math.PI / 2.4;
      // 바닥 화살표 매트 (걸어가는 방향)
      var tex = canvasTexture(256, 256, function (c, w, h) {
        c.fillStyle = '#' + new THREE.Color(color).getHexString(); c.globalAlpha = 0.92;
        c.beginPath(); c.roundRect(10, 10, w - 20, h - 20, 40); c.fill();
        c.globalAlpha = 1; c.fillStyle = '#fff';
        c.translate(w / 2, h / 2);
        c.beginPath(); c.moveTo(-22, 78); c.lineTo(-22, -10); c.lineTo(-62, -10); c.lineTo(0, -82); c.lineTo(62, -10); c.lineTo(22, -10); c.lineTo(22, 78); c.closePath(); c.fill();
      });
      var matPlane = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 1.25), decal(new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })));
      matPlane.rotation.set(-Math.PI / 2, 0, arrowDir);
      matPlane.position.set(x - 1.0, 0.03, z);
      stage.add(matPlane);
      scene.add(g);
      return g;
    }
    // 오른쪽 벽의 문은 방 안쪽(-x)을 향하도록 돌린다
    door(ROOM.x1 - 0.08, DOOR_Z.in, -Math.PI / 2, 0x2FA36B, '입구', Math.PI / 2);    // 방 안쪽(-x)으로
    door(ROOM.x1 - 0.08, DOOR_Z.out, -Math.PI / 2, 0xD9534F, '출구', -Math.PI / 2);  // 방 바깥(+x)으로
    // ---------- 칠판과 교사 자리 ----------
    (function () {
      var boardTex = canvasTexture(1200, 330, function (g, w, h) {
        g.fillStyle = '#24543F'; g.fillRect(0, 0, w, h);
        g.fillStyle = 'rgba(255,255,255,0.04)';
        for (var i = 0; i < 60; i++) g.fillRect(Math.random() * w, Math.random() * h, 60 + Math.random() * 160, 2);
        if (SHOW_FRONT) return;
        g.textAlign = 'left'; g.textBaseline = 'middle';
        g.fillStyle = '#F5F2E6';
        g.font = '400 80px Jua, Pretendard, "Malgun Gothic", sans-serif';
        g.fillText(DATA.event.title, 350, 125);
        g.fillStyle = '#FFC98A';
        g.font = '400 58px Jua, Pretendard, "Malgun Gothic", sans-serif';
        g.fillText(DATA.event.clubEn + ' 부스 안내', 350, 225);
      });
      var board = box(4.42, 1.25, 0.08, mat(0xffffff, { map: boardTex }), 0, 1.645, ROOM.z0 + 0.06, scene, false);
      board.receiveShadow = true;
      box(4.56, 0.1, 0.14, mat(0x8A6B4A), 0, 0.98, ROOM.z0 + 0.1, scene, false);
      if (root.CODEON_LOGO && !REAL && !SHOW_FRONT) {
        new THREE.TextureLoader().load(root.CODEON_LOGO, function (tex) {
          tex.colorSpace = THREE.SRGBColorSpace;
          var logo = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 1.25), decal(new THREE.MeshBasicMaterial({ map: tex, transparent: true })));
          logo.scale.setScalar(0.82); logo.position.set(-1.6, 1.645, ROOM.z0 + 0.12);
          scene.add(logo);
        });
      }
      // 교탁과 TV 송출 노트북
      var wood = mat(0xD9C3A5), tx = TEACHER.x, tz = TEACHER.z;
      box(1.44, 0.06, 0.57, wood, tx, 0.82, tz);
      box(1.36, 0.78, 0.05, wood, tx, 0.4, tz + 0.24);
      box(0.05, 0.78, 0.5, wood, tx - 0.67, 0.4, tz); box(0.05, 0.78, 0.5, wood, tx + 0.67, 0.4, tz);
      box(0.36, 0.02, 0.25, mat(0x2A3140), tx, 0.86, tz);
      box(0.36, 0.24, 0.02, mat(0x2A3140), tx, 0.98, tz + 0.12);
      // 천장에 달린 75인치 TV (왼쪽 앞 구석)
      var tv = new THREE.Group(), tvY = TV.y || 2.3; tv.position.set(TV.x, 0, TV.z); tv.rotation.y = (TV.angle || 35) * Math.PI / 180;
      box(1.66, 0.94, 0.1, mat(0x151A20), 0, tvY, 0, tv);
      var face = new THREE.Mesh(new THREE.PlaneGeometry(1.56, 0.84), decal(new THREE.MeshBasicMaterial({ color: 0x2F4A6B })));
      face.position.set(0, tvY, 0.056); tv.add(face);
      scene.add(tv);
      // 태블릿 보관함, 청소도구함, 분리수거함, 휴지통 (기본 지도에서는 단색 상자, 보관함은 앞에 검은 유리문)
      var PC = { charge1: 0xEFEDE8, charge2: 0xEFEDE8, cleaning: 0xC9A576, recycle: 0x2A8589, trash: 0x3A6FAE };
      (DATA.props || []).forEach(function (q) {
        if (PC[q.id]) box(q.w, q.h, q.d, mat(PC[q.id]), q.x, q.h / 2, q.z);
        if (q.face === 'right') box(0.02, q.h * 0.86, q.d * 0.84, mat(0x23282F, { roughness: 0.3 }), q.x + q.w / 2 + 0.005, q.h * 0.52, q.z);
      });
    })();

    scene = stage;

    // ---------- 구역 만들기 ----------
    var zones = {};        // id → { def, kind, color, group, pad, center, hit[], screens[], desks[] }
    var hitMeshes = [];
    var deskZone = {};     // 책상 번호 → 구역
    DATA.zones.forEach(function (z) {
      if (z.seats) z.seats.forEach(function (s) { deskZone[s] = z; });
    });

    var legMat = mat(0xAEB8C6), chairMat = mat(0x56627A), darkMat = mat(0x252B38, { roughness: 0.5 });
    var keyMat = mat(0xE6EAF0);
    var hitMat = new THREE.MeshBasicMaterial({ visible: false });

    function ensureZone(def) {
      if (zones[def.id]) return zones[def.id];
      var z = { def: def, kind: def.kind, color: COLORS[def.kind], group: new THREE.Group(), desks: [], screens: [], tops: [], bounds: null, lift: 0 };
      scene.add(z.group);
      zones[def.id] = z;
      return z;
    }
    function grow(z, x0, x1, z0, z1) {
      var b = z.bounds;
      if (!b) z.bounds = { x0: x0, x1: x1, z0: z0, z1: z1 };
      else { b.x0 = Math.min(b.x0, x0); b.x1 = Math.max(b.x1, x1); b.z0 = Math.min(b.z0, z0); b.z1 = Math.max(b.z1, z1); }
    }

    // 책상 (data.js 의 desks 순서대로)
    var freeDesks = new THREE.Group(); scene.add(freeDesks);
    function chairAt(x, zz, ry, parent) {
      var g = new THREE.Group(); g.position.set(x, 0, zz); g.rotation.y = ry;
      box(0.42, 0.05, 0.4, chairMat, 0, 0.45, 0, g);
      box(0.42, 0.36, 0.05, chairMat, 0, 0.7, 0.19, g);
      box(0.05, 0.43, 0.05, legMat, 0, 0.215, 0, g);
      parent.add(g);
    }
    DATA.desks.forEach(function (dk) {
      var def = deskZone[dk.n], z = def ? ensureZone(def) : null;
      var color = z ? z.color : COLORS.none, parent = z ? z.group : freeDesks;
      var side = !!dk.turn || dk.chair === 'left' || dk.chair === 'right', dir = DIR[dk.chair] || (side ? DIR.right : DIR.back), ry = Math.atan2(dir[0], dir[1]);
      var vis = REAL ? junk : parent;
      var made = REAL ? room.madeAs(dk.x, dk.z) : 0;
      put('desk-' + made, parent);
      if (REAL && dk.laptop) room.addScreen(parent, dk.x, 0.74, dk.z, ry + 0.02 * Math.sin(made * 7), color.css);
      var g = new THREE.Group(); g.position.set(dk.x, 0, dk.z); g.rotation.y = ry; vis.add(g);   // 책상 안에서는 의자 쪽이 +z

      var top = new THREE.Mesh(new THREE.ExtrudeGeometry(roundedRect(DESK.w, DESK.d, 0.04), { depth: 0.05, bevelEnabled: false }), mat(color.top, { roughness: 0.7 }));
      top.rotation.x = -Math.PI / 2; top.position.y = DESK.h - 0.05;
      top.castShadow = true; top.receiveShadow = true; g.add(top);
      if (z) z.tops.push(top);
      [-1, 1].forEach(function (i) { [-1, 1].forEach(function (j) { box(0.04, DESK.h - 0.06, 0.04, legMat, i * (DESK.w / 2 - 0.06), (DESK.h - 0.06) / 2, j * (DESK.d / 2 - 0.06), g); }); });

      if (dk.laptop) {
        box(0.36, 0.02, 0.25, darkMat, 0, DESK.h + 0.012, 0, g);
        box(0.28, 0.006, 0.11, keyMat, 0, DESK.h + 0.026, 0.03, g, false);
        box(0.36, 0.25, 0.02, darkMat, 0, DESK.h + 0.145, -0.125, g);
        var screen = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.21), decal(new THREE.MeshBasicMaterial({ color: z ? color.accent : 0x3A4252 })));
        screen.position.set(0, DESK.h + 0.145, -0.113); g.add(screen);
        if (z) z.screens.push(screen);
      }
      if (dk.chair !== 'none') chairAt(dk.x + dir[0] * (DESK.d / 2 + CHAIR_GAP), dk.z + dir[1] * (DESK.d / 2 + CHAIR_GAP), ry, vis);

      // 책상 번호: 책상이 돌아가 있어도 글자는 항상 바로 보이게 둔다
      var numTex = canvasTexture(128, 96, function (c, w, h) {
        c.clearRect(0, 0, w, h);
        c.fillStyle = 'rgba(31,42,68,0.7)';
        c.font = '700 74px Pretendard, "Malgun Gothic", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText(String(dk.n), w / 2, h / 2 + 4);
      });
      var num = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.195), decal(new THREE.MeshBasicMaterial({ map: numTex, transparent: true, depthWrite: false })));
      num.rotation.x = -Math.PI / 2;
      num.position.set(dk.x + (side ? 0 : -0.33), DESK.h + 0.008, dk.z + (side ? 0.35 : 0.12));
      parent.add(num);

      if (z) {
        var hw = (side ? DESK.d : DESK.w) / 2, hd = (side ? DESK.w : DESK.d) / 2, c = dk.chair === 'none' ? 0 : 0.48;
        var b = { x0: dk.x - hw + Math.min(0, dir[0] * c), x1: dk.x + hw + Math.max(0, dir[0] * c), z0: dk.z - hd + Math.min(0, dir[1] * c), z1: dk.z + hd + Math.max(0, dir[1] * c) };
        grow(z, b.x0, b.x1, b.z0, b.z1);
        z.desks.push({ n: dk.n, x: dk.x, z: dk.z, cx: dk.x + dir[0] * (DESK.d / 2 + CHAIR_GAP), cz: dk.z + dir[1] * (DESK.d / 2 + CHAIR_GAP) });
        var hit = box(b.x1 - b.x0, 1.2, b.z1 - b.z0, hitMat, (b.x0 + b.x1) / 2, 0.6, (b.z0 + b.z1) / 2, scene, false);
        hit.userData.zoneId = def.id; hitMeshes.push(hit);
      }
    });
    // 안내 책상과 도장 확인 책상은 두 개를 붙여 놓고 뒤에 의자 하나만 둔다
    ['info', 'check'].forEach(function (id) {
      var z = zones[id]; if (!z) return;
      z.seat = { x: (z.desks[0].x + z.desks[1].x) / 2, z: z.desks[0].z + DESK.d / 2 + CHAIR_GAP };
      chairAt(z.seat.x, z.seat.z, 0, REAL ? junk : z.group); put(id + '-seat', z.group);
      grow(z, z.seat.x - 0.2, z.seat.x + 0.2, z.seat.z, z.seat.z + 0.22);
    });
    // 체험 ㅁ자의 안쪽 의자 (부원 자리)
    Object.keys(PLAN.hosts).forEach(function (id) {
      var z = zones[id], h = PLAN.hosts[id]; if (!z) return;
      chairAt(h.x, h.z, h.yaw + Math.PI, REAL ? junk : z.group); put('host-' + id, z.group);
    });

    // 전시 4칸: 양면 게시판 (칠판이나 뒷벽에 붙인다)
    function posterTexture(n, team, color) {
      return canvasTexture(384, 512, function (g, w, h) {
        g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
        g.fillStyle = color.css; g.fillRect(0, 0, w, 120);
        g.fillStyle = '#fff'; g.font = '400 72px Jua, Pretendard, "Malgun Gothic", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('전시 ' + n, w / 2, 64);
        g.fillStyle = '#1F2A44'; g.font = '700 46px Pretendard, "Malgun Gothic", sans-serif';
        var name = team ? team.name : '';
        var lines = name.length > 7 ? [name.slice(0, Math.ceil(name.length / 2)), name.slice(Math.ceil(name.length / 2))] : [name];
        lines.forEach(function (ln, i) { g.fillText(ln, w / 2, 200 + i * 56); });
        g.fillStyle = 'rgba(31,42,68,0.12)';
        for (var i = 0; i < 5; i++) g.fillRect(48, 320 + i * 34, w - 96 - (i % 2) * 70, 14);
      });
    }
    DATA.zones.filter(function (q) { return q.kind === 'wall'; }).forEach(function (def) {
      var z = ensureZone(def), x = def.x, W = wallOf(def), zz = W.z, f = W.f, y = W.y;
      var team = teamById[A.exhibit[def.wall]];
      var tex = posterTexture(def.wall, team, z.color);
      var frame = box(0.84, 1.14, 0.05, mat(z.color.accent), x, y, zz, z.group);
      var faceGeo = new THREE.PlaneGeometry(0.77, 1.04);
      var f1 = new THREE.Mesh(faceGeo, decal(new THREE.MeshBasicMaterial({ map: tex }))); f1.position.set(x, y, zz + f * 0.035); f1.rotation.y = f > 0 ? 0 : Math.PI; z.group.add(f1);
      var f2 = new THREE.Mesh(faceGeo, decal(new THREE.MeshBasicMaterial({ map: tex }))); f2.position.set(x, y, zz - f * 0.035); f2.rotation.y = f > 0 ? Math.PI : 0; z.group.add(f2);
      z.posterFaces = [f1, f2];
      z.tops.push(frame);
      grow(z, x - 0.3, x + 0.3, zz + Math.min(f * 0.02, f * 0.62), zz + Math.max(f * 0.02, f * 0.62));
      z.desks.push({ x: x, z: zz + f * 0.3 });
      z.isWall = true; z.wall = W;
      var hit = box(0.9, 1.16, 0.2, hitMat, x, y, zz, scene, false);   // 포스터 크기만큼만 눌리게 (가까운 책상을 가리지 않게)
      hit.userData.zoneId = def.id; hitMeshes.push(hit);
    });

    // 포토부스: 촬영 태블릿 거치대(뒷벽 쪽을 향함), 뒷벽 쪽 책상 위의 인화기와 노트북, 왼쪽 벽의 머리띠 테이블. 태블릿과 뒷벽 사이가 찍는 자리다
    (function () {
      var z = zones.photo; if (!z) return;
      var d = z.desks[0], hb = z.desks[2], tx = TABLET.x, tz = TABLET.z, vis = REAL ? junk : z.group;
      ['photo-stand', 'photo-printer', 'photo-bands'].forEach(function (k) { put(k, z.group); });
      box(0.18, 0.06, 0.13, mat(0xF2F1ED), d.x, DESK.h + 0.03, d.z, vis);
      box(0.13, 0.02, 0.1, mat(0xC9CCD0), d.x, DESK.h + 0.012, d.z + 0.1, vis);
      if (hb) [-0.28, 0, 0.28].forEach(function (k, i) {      // 머리띠
        var band = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.008, 6, 16, Math.PI), mat([0xC9453F, 0x3C8A5A, 0x7A5A35][i])); band.position.set(hb.x, DESK.h + 0.03, hb.z + k); band.rotation.y = Math.PI / 2; vis.add(band); });
      [[0.16, 0.02, 0.01], [0.014, 1.36, 0.68]].forEach(function (q) { var rod = new THREE.Mesh(new THREE.CylinderGeometry(q[0], q[0], q[1], 24), legMat); rod.position.set(tx, q[2], tz); rod.castShadow = true; vis.add(rod); });
      box(0.222, 0.308, 0.012, darkMat, tx, 1.38, tz + 0.05, vis);
      var face = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.284), decal(new THREE.MeshBasicMaterial({ color: 0xF2811D })));
      face.position.set(tx, 1.38, tz + 0.058); vis.add(face);
      var touch = box(0.34, 0.46, 0.16, hitMat, tx, 1.38, tz + 0.05, scene, false); touch.userData.booth = true; hitMeshes.push(touch);   // 태블릿을 누르면 촬영이 열린다
      grow(z, tx - 0.75, tx + 0.75, tz - 0.25, tz + 2.25);
      var hit = box(1.5, 1.6, 2.4, hitMat, tx, 0.8, tz + 1.0, scene, false);
      hit.userData.zoneId = 'photo'; hitMeshes.push(hit);
    })();

    // 구역 바닥 패드와 표식
    var beaconGeo = new THREE.ConeGeometry(0.2, 0.42, 4);
    Object.keys(zones).forEach(function (id) {
      var z = zones[id], b = z.bounds, pad = 0.14;
      var w = b.x1 - b.x0 + pad * 2, d = b.z1 - b.z0 + pad * 2;
      z.center = new THREE.Vector3((b.x0 + b.x1) / 2, 0, (b.z0 + b.z1) / 2);
      var padMat = decal(new THREE.MeshBasicMaterial({ color: z.color.accent, transparent: true, opacity: 0.13, depthWrite: false }));
      var padMesh = new THREE.Mesh(new THREE.ShapeGeometry(roundedRect(w, d, 0.22)), padMat);
      padMesh.renderOrder = 1; padMesh.rotation.x = -Math.PI / 2; padMesh.position.set(z.center.x, 0.015, z.center.z);
      scene.add(padMesh);
      z.pad = padMesh;
      // 강조용 테두리
      var ringShape = roundedRect(w + 0.16, d + 0.16, 0.3);
      ringShape.holes.push(roundedRect(w - 0.02, d - 0.02, 0.2));
      var ring = new THREE.Mesh(new THREE.ShapeGeometry(ringShape), decal(new THREE.MeshBasicMaterial({ color: z.color.accent, transparent: true, opacity: 0, depthWrite: false })));
      ring.renderOrder = 2; ring.rotation.x = -Math.PI / 2; ring.position.set(z.center.x, 0.026, z.center.z);
      scene.add(ring);
      z.ring = ring;
      // 위에서 통통 튀는 표식
      var beacon = new THREE.Mesh(beaconGeo, new THREE.MeshBasicMaterial({ color: z.color.accent }));
      beacon.rotation.x = Math.PI; beacon.visible = false;
      scene.add(beacon);
      z.beacon = beacon;
      z.labelY = z.isWall ? (z.wall.f > 0 ? (z.def.wall % 2 ? 2.42 : 0.86) : z.def.wall % 2 ? 0.55 : 2.4) : (z.kind === 'check' ? 1.9 : 1.55);   // 전시 이름표는 포스터 위, 아래로 번갈아
      z.active = 0; z.target = 0;
    });

    // ---------- 운영자 인형 ----------
    var people = [];
    var skin = mat(0xF8D9BC);
    var hairGeo = new THREE.SphereGeometry(0.15, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.46), hairMat = mat(0x5A4238);
    // 기본 지도 사람의 두 눈 (머리 중심이 원점)
    var eyesGeo = (function () {
      var a = new THREE.SphereGeometry(0.017, 8, 6), P = [], N = [], I = [], p = a.attributes.position, n = a.attributes.normal;
      [-0.045, 0.045].forEach(function (x, k) { for (var i = 0; i < p.count; i++) { P.push(p.getX(i) + x, p.getY(i) - 0.005, p.getZ(i) * 0.5 + 0.131); N.push(n.getX(i), n.getY(i), n.getZ(i)); } for (i = 0; i < a.index.count; i++) I.push(a.index.getX(i) + k * p.count); });
      var g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setIndex(I); return g;
    })(), eyesMat = mat(0x2E2622);
    function person(x, zz, color, parent, standing, yaw) {
      if (REAL) {
        var f = folk.figure(color, standing ? 'stand' : 'sit');
        f.position.set(x, 0, zz); f.rotation.y = yaw || 0; (parent || scene).add(f);
        return f;
      }
      var g = new THREE.Group();
      var body = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.3, 4, 10), mat(color));
      body.position.y = standing ? 0.95 : 0.78; body.castShadow = true; g.add(body);
      var head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 12), skin);
      head.position.y = standing ? 1.4 : 1.22; head.castShadow = true; g.add(head);
      g.position.set(x, 0, zz);
      (parent || scene).add(g);
      // 머리카락
      var hair = new THREE.Mesh(hairGeo, hairMat); hair.position.y = head.position.y + 0.012; hair.rotation.x = standing ? 0 : 0; g.add(hair);
      var look = new THREE.Mesh(eyesGeo, eyesMat); look.position.y = head.position.y; g.add(look); g.rotation.y = yaw || 0;
      g.userData.headTop = head.position.y + 0.085;
      people.push({ g: g, phase: Math.random() * 6.28 });
      return g;
    }
    Object.keys(zones).forEach(function (id) {
      var z = zones[id];
      if (z.isWall) return;
      if (z.kind === 'exp') {
        var hd = PLAN.hosts[id];           // ㅁ자 안쪽 의자에 앉아 바깥을 본다
        z.host = person(hd.x, hd.z, z.color.accent, z.group, false, hd.yaw);
      } else if (z.kind === 'photo') {
        var ps = PLAN.staff.photo; z.staff = person(ps.x, ps.z, z.color.accent, z.group, !ps.sit, ps.yaw);
      } else if (z.seat) {
        z.staff = person(z.seat.x, z.seat.z, z.color.accent, z.group, false, Math.PI);
      } else if (!REAL) {            // 실사풍에서는 진로 전시 자리에 방문자가 와서 앉았다가 일어난다 (crowd.js)
        person(z.desks[0].cx, z.desks[0].cz, z.color.accent, z.group, false, Math.atan2(z.desks[0].x - z.desks[0].cx, z.desks[0].z - z.desks[0].cz));
      }
    });

    // ---------- 크리스마스 분위기 ----------
    // 바닥에 놓는 물건은 없다. 벽과 천장선, 모자뿐이라 배치도와 헷갈리지 않는다. (data.js 의 theme 으로 끈다)
    var XMAS = DATA.theme === 'christmas', strands = [], bulbNext = 0;
    function santaHat(scale) {
      var g = new THREE.Group(), red = mat(0xD9544F), white = mat(0xFFFDF8, { roughness: 1 });
      var rim = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.036, 8, 20), white); rim.rotation.x = Math.PI / 2; g.add(rim);
      var cone = new THREE.Mesh(new THREE.ConeGeometry(0.125, 0.24, 16), red); cone.position.y = 0.12; cone.castShadow = true; g.add(cone);
      var pom = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), white); pom.position.y = 0.25; g.add(pom);
      g.rotation.z = -0.16; g.scale.setScalar(scale || 1);
      return g;
    }
    if (XMAS) (function () {
      // 창문 (왼쪽 벽): 눈 내린 언덕 풍경 (실사풍 교실에는 창문이 이미 있음)
      var view = canvasTexture(768, 512, function (g, w, h) {
        var sky = g.createLinearGradient(0, 0, 0, h);
        sky.addColorStop(0, '#A9C4E4'); sky.addColorStop(0.55, '#DCE6F2'); sky.addColorStop(0.8, '#FBE6D8');
        g.fillStyle = sky; g.fillRect(0, 0, w, h);
        function hill(y, a, p, c) { g.fillStyle = c; g.beginPath(); g.moveTo(0, h); for (var x = 0; x <= w; x += 8) g.lineTo(x, y + Math.sin(x / w * 5 + p) * a + Math.sin(x / w * 11 + p * 2) * a * 0.25); g.lineTo(w, h); g.fill(); }
        function pine(x, y, s, c) { g.fillStyle = c; for (var i = 0; i < 3; i++) { g.beginPath(); g.moveTo(x, y - s * (1.5 - i * 0.36)); g.quadraticCurveTo(x + s * 0.1, y - s * (0.95 - i * 0.36), x + s * (0.24 + i * 0.1), y - s * (0.78 - i * 0.34)); g.quadraticCurveTo(x, y - s * (0.7 - i * 0.34), x - s * (0.24 + i * 0.1), y - s * (0.78 - i * 0.34)); g.quadraticCurveTo(x - s * 0.1, y - s * (0.95 - i * 0.36), x, y - s * (1.5 - i * 0.36)); g.fill(); } }
        hill(h * 0.66, 34, 0.4, '#D5E1EE');
        [[90, 366, 46], [160, 372, 60], [610, 352, 54], [676, 360, 42]].forEach(function (t) { pine(t[0], t[1], t[2], '#9DB9AE'); });
        hill(h * 0.78, 24, 2.1, '#F4F8FC');
        [[250, 424, 84], [330, 428, 62], [520, 420, 74]].forEach(function (t) { pine(t[0], t[1], t[2], '#7FA294'); });
        hill(h * 0.88, 14, 4.0, '#FFFFFF');
        for (var i = 0; i < 90; i++) { g.fillStyle = 'rgba(255,255,255,' + (0.5 + Math.random() * 0.5) + ')'; g.beginPath(); g.arc(Math.random() * w, Math.random() * h, 1.5 + Math.random() * 3, 0, 7); g.fill(); }
      });
      if (!REAL) [-0.345, -0.115, 0.115, 0.345].forEach(function (k) {
        var wz = k * (ROOM.z1 - ROOM.z0);
        var g = new THREE.Group(); g.position.set(ROOM.x0, 1.78, wz); g.rotation.y = Math.PI / 2; scene.add(g);
        var pane = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.3), decal(new THREE.MeshBasicMaterial({ map: view }))); pane.position.z = 0.02; g.add(pane);
        var f = mat(0xFFFDF8);
        box(2.06, 0.08, 0.08, f, 0, 0.69, 0.04, g, false); box(2.16, 0.09, 0.16, f, 0, -0.69, 0.08, g, false);
        [-0.99, 0, 0.99].forEach(function (x) { box(x ? 0.08 : 0.05, 1.38, 0.07, f, x, 0, 0.04, g, false); });
      });
      // 전구 줄: 칠판 위와 양옆 벽
      var wire = new THREE.LineBasicMaterial({ color: 0x8FA08C }), bulbGeo = new THREE.SphereGeometry(0.062, 10, 8), o = new THREE.Object3D();
      var colors = [0xFFD27A, 0xF08A80, 0xFFD27A, 0x8CC8A0].map(function (c) { return new THREE.Color(c); });
      // behind(p): 카메라가 그 벽 가까이나 바깥에 있으면 벽처럼 전구 줄도 숨긴다 (눈앞을 가리지 않게)
      function strand(a, b, n, sag, behind) {
        var pts = [], line = [], step = 8, g = new THREE.Group();
        for (var i = 0; i <= n * step; i++) {
          var u = i / (n * step), local = (i % (step * 5)) / (step * 5);
          var p = new THREE.Vector3(a[0] + (b[0] - a[0]) * u, a[1] - Math.sin(local * Math.PI) * sag, a[2] + (b[2] - a[2]) * u);
          line.push(p); if (i % step === 0) pts.push(p);
        }
        g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(line), wire));
        var bulbs = new THREE.InstancedMesh(bulbGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), pts.length);
        bulbs.frustumCulled = false;
        pts.forEach(function (p, i) { o.position.set(p.x, p.y - 0.06, p.z); o.updateMatrix(); bulbs.setMatrixAt(i, o.matrix); bulbs.setColorAt(i, colors[i % 4]); });
        g.add(bulbs);
        if (REAL) {   // 전구 둘레의 은은한 빛번짐
          var glow = canvasTexture(64, 64, function (c, w, h) { var r = c.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,214,150,0.75)'); r.addColorStop(0.35, 'rgba(255,196,120,0.25)'); r.addColorStop(1, 'rgba(255,190,110,0)'); c.fillStyle = r; c.fillRect(0, 0, w, h); });
          g.add(new THREE.Points(new THREE.BufferGeometry().setFromPoints(pts.map(function (p) { return new THREE.Vector3(p.x, p.y - 0.06, p.z); })), new THREE.PointsMaterial({ map: glow, size: 0.42, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })));
        }
        scene.add(g);
        strands.push({ group: g, bulbs: bulbs, colors: colors, behind: behind });
      }
      var top = ROOM.h - 0.12, m = 0.1;
      strand([ROOM.x0 + m, top, ROOM.z0 + m], [ROOM.x1 - m, top, ROOM.z0 + m], 30, 0.2, function (p) { return p.z < ROOM.z0 + 1.2; });
      strand([ROOM.x0 + m, top, ROOM.z0 + m], [ROOM.x0 + m, top, ROOM.z1 - m], 30, 0.2, function (p) { return p.x < ROOM.x0 + 1.2; });
      strand([ROOM.x1 - m, top, ROOM.z0 + m], [ROOM.x1 - m, top, ROOM.z1 - m], 30, 0.2, function (p) { return p.x > ROOM.x1 - 1.2; });
      // 안내 담당과 도장 담당, 포토부스 담당은 산타 모자를 쓴다
      ['info', 'check', 'photo'].forEach(function (id) { if (zones[id] && zones[id].staff) { if (zones[id].staff.userData.wearHat) { zones[id].staff.userData.wearHat().material.side = THREE.DoubleSide; return; } var h = santaHat(1); h.position.y = zones[id].staff.userData.headTop; zones[id].staff.add(h); } });
    })();

    // ---------- 여우 마스코트 ----------
    // 교탁 뒤에서 노트북으로 코딩하는 여우. 형태와 움직임은 fox.js 가 맡는다
    var FOX_AT = { x: TEACHER.x, z: TEACHER.z - 0.51, yaw: 0 }, foxy = root.CODEON_FOX.create(THREE, { hat: XMAS }), fox = foxy.group;
    fox.position.set(FOX_AT.x, 0, FOX_AT.z); scene.add(fox);
    var foxHit = box(0.95, 1.75, 0.8, hitMat, fox.position.x, 0.88, fox.position.z, scene, false);
    foxHit.userData.fox = true; hitMeshes.push(foxHit);

    // ---------- 관람 동선 ----------
    // 들를 곳 목록(stops)을 받으면, 통로와 복도를 따라가는 길을 만들어 점으로 표시한다. (만드는 함수는 아래 방문자 모형 부분)
    var routeCurve = null, routeLabels = [], routeLine = null, routeIds = {};
    var ROUTE_N = 150;
    var routeDots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.09, 10, 8), new THREE.MeshBasicMaterial({ color: 0xF2811D }), ROUTE_N);
    routeDots.visible = false; routeDots.frustumCulled = false;
    scene.add(routeDots);
    // 동선을 따라 걷는 아바타: 다른 모형보다 크고, 머리 위 화살표와 발밑 원으로 눈에 띄게 한다
    // 몸은 방문자 모형과 같은 방법으로 그리고, walker 에는 화살표와 원만 담는다.
    var walker = new THREE.Group(); walker.visible = false; scene.add(walker);
    var WALK = REAL ? { size: 1.3, top: 2.05 } : { size: 1.9, top: 1.95 };
    var walkerMan = { x: 0, z: 0, yaw: 0, phase: 0, amp: 1, v: 1.3, L: 1, size: WALK.size, out: true, r0: 0.36, s: 0, dx: 0, dz: 1 };
    walker.scale.setScalar(WALK.size);
    var walkerArrow = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.34, 4), new THREE.MeshBasicMaterial({ color: 0xFFD21F }));
    walkerArrow.rotation.x = Math.PI; walkerArrow.position.y = WALK.top; walker.add(walkerArrow);
    var walkerRing = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.42, 28), new THREE.MeshBasicMaterial({ color: 0x2563EB, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }));
    walkerRing.rotation.x = -Math.PI / 2; walkerRing.position.y = 0.03; walker.add(walkerRing);
    var routeOn = false, routeT = 0, routeLen = 1;
    var dummy = new THREE.Object3D();

    // ---------- 방문자 모형 ----------
    // 입구로 들어와 도장판을 받고, 부스 몇 곳을 들렀다가, 출구로 나간다.
    // 한 번에 그리는 방식(InstancedMesh)이라 수십 명이어도 가볍다.
    var CROWD_MAX = 80;
    var SHIRTS = [0x5B8DEF, 0xEF6F6C, 0x59C3A6, 0xF4B942, 0x9B7EDE, 0x4FB0C6, 0xF28C6A, 0x7A8BA6, 0x6CCF7F, 0xE884B6];
    // 기본 지도의 사람: 캡슐 몸, 둥근 머리, 짧은 두 다리
    function simpleFolk(max, parent, color) {
      var HAIR = [0x5A4238, 0x3F322E, 0x7A5A45, 0x4A3A3A], PANTS = [0x4A5672, 0x5B6B86, 0x6B5B4E, 0x3F4A60], leg = new THREE.CapsuleGeometry(0.06, 0.2, 3, 8); leg.translate(0, -0.13, 0.012);
      var list = [[new THREE.CapsuleGeometry(0.15, 0.36, 4, 12), 1], [new THREE.SphereGeometry(0.14, 14, 12), 0xF8D9BC], [hairGeo, HAIR], [leg, PANTS], [leg, PANTS], [eyesGeo, 0x2E2622]].map(function (g, k) {
        var mt = new THREE.MeshStandardMaterial({ color: typeof g[1] === 'number' && g[1] !== 1 ? g[1] : 0xffffff, roughness: 0.85, transparent: true }), im = new THREE.InstancedMesh(g[0], mt, max);
        im.frustumCulled = false; im.castShadow = k !== 2 && k !== 5; im.count = 0; parent.add(im);
        if (g[1] === 1 || Array.isArray(g[1])) for (var i = 0; i < max; i++) im.setColorAt(i, new THREE.Color(k ? g[1][(i * 7) % g[1].length] : color || SHIRTS[i % SHIRTS.length]));
        return im;
      });
      var B = new THREE.Object3D(), U = new THREE.Object3D(), P = new THREE.Object3D(), o = {}, Mx = new THREE.Matrix4(); B.rotation.order = U.rotation.order = 'YXZ';
      function put(im, i, x, y, z, rx) { P.position.set(x, y, z); P.rotation.set(rx || 0, 0, 0); P.updateMatrix(); im.setMatrixAt(i, Mx.multiplyMatrices(im === list[3] || im === list[4] ? B.matrix : U.matrix, P.matrix)); }
      return {
        count: function (n) { list.forEach(function (im) { im.count = n; }); },
        set: function (i, a, time) {
          root.CODEON_CROWD.pose(a, time, o);
          var s = a.out ? 0.0001 : a.size * (a.show === undefined ? 1 : Math.max(0.001, a.show)), c = Math.cos(a.phase * Math.PI * 2) * (a.amp || 0), up = Math.abs(c);
          B.position.set(a.x, 0, a.z); B.rotation.y = a.yaw; B.scale.setScalar(s); B.updateMatrix();
          U.position.set(a.x, 0, a.z); U.rotation.set(o.lean * 1.4, a.yaw + o.twist * 1.6 + (a.thin || 0) * 0.8, -o.sway * 2.2); U.scale.setScalar(s); U.updateMatrix();
          put(list[0], i, 0, 0.6 - up * 0.022, 0); put(list[1], i, 0, 1.12 - up * 0.022, 0.01); put(list[2], i, 0, 1.132 - up * 0.022, 0.01); put(list[5], i, 0, 1.12 - up * 0.022, 0.01);
          put(list[3], i, -0.075, 0.32 + Math.max(0, -Math.sin(a.phase * Math.PI * 2)) * 0.05 * (a.amp || 0), 0, -0.62 * c); put(list[4], i, 0.075, 0.32 + Math.max(0, Math.sin(a.phase * Math.PI * 2)) * 0.05 * (a.amp || 0), 0, 0.62 * c);
        },
        flush: function (op) { var solid = op > 0.97; list.forEach(function (im, k) { var mt = im.material; im.instanceMatrix.needsUpdate = true; mt.opacity = op; mt.depthWrite = op > 0.5; im.castShadow = k !== 2 && k !== 5 && op > 0.6; if (mt.transparent === solid) { mt.transparent = !solid; mt.needsUpdate = true; } }); }
      };
    }
    function makeFolk(max, color) { return REAL ? folk.crowd(max, scene, color) : simpleFolk(max, scene, color); }
    var crowdDraw = makeFolk(CROWD_MAX), walkerDraw = makeFolk(1, 0x2563EB);
    walkerDraw.count(1); walkerDraw.set(0, walkerMan, 0);
    // 발밑 그늘: 바닥에 붙어 서 있는 느낌을 준다
    var blob = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.78, 0.62), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, map: canvasTexture(64, 64, function (g, w) {
      var r = g.createRadialGradient(w / 2, w / 2, 2, w / 2, w / 2, w / 2); r.addColorStop(0, 'rgba(38,30,24,0.62)'); r.addColorStop(0.45, 'rgba(38,30,24,0.28)'); r.addColorStop(1, 'rgba(38,30,24,0)'); g.fillStyle = r; g.fillRect(0, 0, w, w); }) }), CROWD_MAX);
    blob.frustumCulled = false; blob.count = 0; blob.renderOrder = 1; scene.add(blob);
    // 누가 어디로 어떻게 걷는지는 crowd.js 가 정한다
    var sim = root.CODEON_CROWD.create(DATA, null, { sit: REAL }), crowdCount = 0, crowdOpacity = 1, lastPoke = -1e9;
    var DOOR_IN = { x: ROOM.x1 - 0.2, z: DOOR_Z.in }, DOOR_OUT = { x: ROOM.x1 - 0.2, z: DOOR_Z.out, exit: true };

    // 동선 표시용: 흔들림 없이 항상 같은 자리. 가장 가까운 길에서 그 자리로 들어간다
    function fixedSpot(stop) {
      if (stop.id === undefined) return { x: stop.x, z: stop.z, qx: stop.x, qz: stop.z, direct: stop.direct };   // 경유 지점
      var z = zones[stop.id];
      if (!z) return null;
      if (stop.id === 'info') return { x: z.center.x, z: z.desks[0].z - 0.72, qx: z.center.x, qz: -4.7 };
      if (stop.id === 'check') return { x: z.center.x, z: z.desks[0].z - 0.7, qx: z.center.x, qz: WAY.back };
      if (stop.id === 'photo') return { x: TABLET.x + 0.45, z: TABLET.z + 1.5, qx: -3.05, qz: 3.45 };
      if (z.isWall) return { x: z.def.x, z: z.wall.z + z.wall.f * 0.95, qx: z.def.x, qz: z.wall.f > 0 ? WAY.show : ROOM.z1 - 0.8 };
      if (z.kind === 'career') return { x: 2.42, z: z.center.z, qx: WAY.right, qz: z.center.z };
      var h = PLAN.hosts[stop.id], c = { x: (z.desks[0].x + z.desks[1].x) / 2, z: (z.desks[0].z + z.desks[1].z) / 2 };   // 체험: ㅁ자 바깥쪽, 의자 뒤
      return { x: c.x + Math.sin(h.yaw) * 1.16, z: c.z + Math.cos(h.yaw) * 1.16 };
    }
    function routePoints(stops) {
      var pts = [[DOOR_IN.x, DOOR_IN.z]], cur = DOOR_IN, marks = [];
      stops.forEach(function (st) {
        var to = fixedSpot(st);
        if (!to) return;
        (to.direct ? [[to.x, to.z]] : pathBetween(cur, to)).forEach(function (p) { pts.push(p); });
        if (st.id !== undefined) marks.push({ x: to.x, z: to.z });
        cur = to;
      });
      pathBetween(cur, DOOR_OUT).forEach(function (p) { pts.push(p); });
      return { pts: pts, marks: marks };
    }
    function buildRoute(stops) {
      var made = routePoints(stops), pts = made.pts, marks = made.marks;
      // 같은 점이 연달아 나오면 곡선 계산이 깨지므로 걸러 낸다
      var clean = [], len = 0;
      pts.forEach(function (p) {
        var last = clean[clean.length - 1];
        if (last) { var d = Math.hypot(p[0] - last.x, p[1] - last.z); if (d < 0.05) return; len += d; }
        clean.push(new THREE.Vector3(p[0], 0.08, p[1]));
      });
      routeLen = Math.max(1, len);
      routeCurve = new THREE.CatmullRomCurve3(clean, false, 'catmullrom', 0.06);
      // 길 전체를 이어 주는 선 (점만 있으면 어디가 길인지 알아보기 어려워서)
      if (routeLine) { scene.remove(routeLine); routeLine.geometry.dispose(); }
      routeLine = new THREE.Mesh(
        new THREE.TubeGeometry(routeCurve, Math.max(60, Math.ceil(routeLen * 5)), 0.045, 6, false),
        new THREE.MeshBasicMaterial({ color: 0xF2811D, transparent: true, opacity: 0.42, depthWrite: false, toneMapped: false }));
      scene.add(routeLine);
      // 들르는 순서 번호표
      routeLabels.forEach(function (l) { l.el.remove(); labels.splice(labels.indexOf(l), 1); });
      routeLabels = marks.map(function (m, i) {
        var l = addLabel(new THREE.Vector3(m.x, 0.5, m.z), 'step');
        l.el.textContent = String(i + 1);
        return l;
      });
    }

    // 길 지도: 교차점과 그 사이를 잇는 선. 가구가 없는 곳만 이어 놓았으므로, 이 선만 따라가면 책상을 뚫고 지나가지 않는다.
    var NODES = [], EDGES = [];
    (function () {
      function node(x, z) {
        for (var i = 0; i < NODES.length; i++) if (NODES[i][0] === x && NODES[i][1] === z) return i;
        return NODES.push([x, z]) - 1;
      }
      function line(points) { for (var i = 1; i < points.length; i++) EDGES.push([node(points[i - 1][0], points[i - 1][1]), node(points[i][0], points[i][1])]); }
      var W = WAY;
      line([[DOOR_IN.x, DOOR_IN.z], [4.6, -4.7], [2.5, -4.6], [2.05, W.show], [W.right, W.front]]);
      line([[2.05, W.show], [-1.75, W.show], [-1.9, W.front]]);                                             // 칠판 전시 앞
      line([[W.right, W.front], [W.up, W.front], [-1.9, W.front], [-4.2, W.front], [-4.75, -2.55], [W.wall, -1.9], [W.wall, 0.9], [-4.9, 1.25], [-3.85, 1.6], [-3.35, 2.2], [-2.9, W.rear]]);   // 체험 ㅁ자를 도는 길
      line([[W.right, W.back], [W.up, W.back], [-0.1, 2.3], [-0.75, W.rear], [-2.9, W.rear], [-3.05, 3.45]]);
      line([[W.up, W.front], [W.up, -0.3], [W.up, W.back]]);
      line([[W.right, W.front], [W.right, W.back], [W.right, 4.2], [4.6, 4.45], [DOOR_OUT.x, DOOR_OUT.z]]);
    })();
    // 점에서 가장 가까운 선과, 그 선 위의 점
    function snap(x, z) {
      var best = null;
      EDGES.forEach(function (e) {
        var a = NODES[e[0]], b = NODES[e[1]], dx = b[0] - a[0], dz = b[1] - a[1];
        var u = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
        var px = a[0] + dx * u, pz = a[1] + dz * u, d = Math.hypot(px - x, pz - z);
        if (!best || d < best.d - 1e-6) best = { d: d, p: [px, pz], e: e };
      });
      return best;
    }
    // 두 자리 사이에서 가장 짧은 길 (다익스트라)
    function pathBetween(from, to) {
      var s = snap(from.qx !== undefined ? from.qx : from.x, from.qz !== undefined ? from.qz : from.z);
      var t = snap(to.qx !== undefined ? to.qx : to.x, to.qz !== undefined ? to.qz : to.z);
      function gap(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }
      var mid = [];
      if (s.e !== t.e) {
        var dist = NODES.map(function () { return Infinity; }), prev = [], done = [];
        s.e.forEach(function (n) { dist[n] = gap(s.p, NODES[n]); });
        for (;;) {
          var u = -1;
          dist.forEach(function (d, i) { if (!done[i] && d < Infinity && (u < 0 || d < dist[u])) u = i; });
          if (u < 0) break;
          done[u] = true;
          EDGES.forEach(function (e) {
            if (e[0] !== u && e[1] !== u) return;
            var n = e[0] === u ? e[1] : e[0], nd = dist[u] + gap(NODES[u], NODES[n]);
            if (nd < dist[n]) { dist[n] = nd; prev[n] = u; }
          });
        }
        var end = dist[t.e[0]] + gap(t.p, NODES[t.e[0]]) <= dist[t.e[1]] + gap(t.p, NODES[t.e[1]]) ? t.e[0] : t.e[1];
        for (var k = end; k !== undefined; k = prev[k]) mid.unshift(NODES[k]);
      }
      return [s.p].concat(mid, [t.p, [to.x, to.z]]).map(function (p) { return [p[0], p[1]]; });
    }
    // 자리에 있는 부원 모형 보이기/숨기기
    function showStaff(on) { on = !!on; (REAL ? folk.figures : people).forEach(function (p) { p.g.visible = on; }); }
    function setCrowd(count, weights, mode) {
      crowdCount = Math.max(0, Math.min(CROWD_MAX, Math.round(count || 0)));
      sim.setCount(crowdCount, weights, mode);
      crowdDraw.count(crowdCount); blob.count = crowdCount;
    }
    function updateCrowd(dt, t) {
      // 사용자가 지도를 만지는 동안에는 흐리게 해서 가리지 않게 한다 (1인칭으로 걸을 때는 그대로)
      var target = !me.on && performance.now() - lastPoke < 3500 ? 0.14 : 1;
      crowdOpacity += (target - crowdOpacity) * Math.min(1, dt * 6);
      sim.step(dt, me.on ? me : walker.visible ? walkerMan : null);
      for (var i = 0; i < crowdCount; i++) {
        var a = sim.agents[i]; crowdDraw.set(i, a, t);
        dummy.position.set(a.x, 0.018, a.z); dummy.rotation.set(-Math.PI / 2, a.yaw, 0, 'YXZ'); dummy.scale.setScalar(a.out ? 0.0001 : a.show); dummy.updateMatrix(); blob.setMatrixAt(i, dummy.matrix);
      }
      crowdDraw.flush(crowdOpacity); blob.instanceMatrix.needsUpdate = true; blob.material.opacity = crowdOpacity;
    }

    // ---------- 이름표 (HTML) ----------
    var labelLayer = document.createElement('div');
    labelLayer.className = 'map-labels';
    container.appendChild(labelLayer);
    var labels = [];
    function addLabel(pos, cls, zoneId) {
      var el = document.createElement(zoneId ? 'button' : 'div');
      el.className = 'map-label ' + cls;
      if (zoneId) {
        el.type = 'button';
        el.addEventListener('click', function (e) { e.stopPropagation(); if (handlers.onSelect) handlers.onSelect(zoneId); });
      }
      labelLayer.appendChild(el);
      var l = { el: el, pos: pos, zoneId: zoneId, dy: 0, dyGoal: 0, w: 60, h: 24 };
      labels.push(l);
      return l;
    }
    Object.keys(zones).forEach(function (id) {
      var z = zones[id];
      var lz = z.isWall ? (z.wall.f > 0 ? z.wall.z : z.wall.z - (z.def.wall % 2 ? 0 : 0.6)) : z.center.z - (z.kind === 'check' ? 0.75 : 0.3), h = PLAN.hosts[id];
      if (h) lz = z.desks[0].z / 2 + z.desks[1].z / 2;                      // 체험: 자기 책상 바로 위 (ㅁ자 안에서 이름이 섞이지 않게)
      z.label = addLabel(new THREE.Vector3(h ? z.desks[0].x / 2 + z.desks[1].x / 2 : z.kind === 'photo' ? TABLET.x + 0.6 : z.center.x, z.labelY, lz), 'zone kind-' + z.kind, id);
    });
    var fixed = [
      [REAL ? new THREE.Vector3(-2.35, 2.42, ROOM.z0 + 0.1) : new THREE.Vector3(0, 2.75, ROOM.z0 + 0.1), '칠판'],
      [new THREE.Vector3(TEACHER.x, 0.42, TEACHER.z + 0.3), '교탁'],
      [new THREE.Vector3(TV.x, 2.95, TV.z), 'TV'],
      [new THREE.Vector3(ROOM.x1 - 0.2, 2.55, DOOR_Z.in), '입구'],
      [new THREE.Vector3(ROOM.x1 - 0.2, 2.55, DOOR_Z.out), '출구']
    ];
    fixed.forEach(function (f, i) { var l = addLabel(f[0], 'place'); l.el.textContent = f[1]; l.inside = i < 3; });

    function zoneTitle(id) {
      var z = zones[id], def = z.def;
      if (z.kind === 'exp') { var t = teamById[A['part' + part][id]]; return t ? t.name : def.name; }
      if (z.kind === 'wall') { var w = teamById[A.exhibit[def.wall]]; return w ? w.name : def.name; }
      if (z.kind === 'career') { var c = careerById[def.field]; return 'PC ' + c.pc + ' ' + c.name; }
      return def.name;
    }
    var marks = {}, MARK = { busy: '대기', stop: '중단' };
    function refreshLabels() {
      Object.keys(zones).forEach(function (id) {
        var z = zones[id];
        z.label.el.classList.remove('mini'); z.label.el.setAttribute('aria-label', zoneTitle(id));
        z.label.el.innerHTML = '<i style="background:' + z.color.css + '"></i><span></span>' + (marks[id] ? '<em class="' + marks[id] + '">' + MARK[marks[id]] + '</em>' : '');
        z.label.el.querySelector('span').textContent = zoneTitle(id);
      });
    }
    refreshLabels();

    // 자리 배정이 바뀌었을 때: 이름표와 전시 게시판 그림을 새로 그린다
    function refresh() {
      refreshLabels();
      Object.keys(zones).forEach(function (id) {
        var z = zones[id];
        if (!z.posterFaces) return;
        var tex = posterTexture(z.def.wall, teamById[A.exhibit[z.def.wall]], z.color);
        var old = z.posterFaces[0].material.map;
        z.posterFaces.forEach(function (f) { f.material.map = tex; f.material.needsUpdate = true; });
        if (old) old.dispose();
        z.lift = 1;
      });
      ['A', 'B', 'C', 'D'].forEach(function (id, i) { if (zones[id]) zones[id].lift = 1 + i * 0.1; });
    }

    // ---------- 카메라 조작 ----------
    var cam = { target: new THREE.Vector3(0, 0.6, 0.2), theta: 0, phi: 0.82, radius: 30 };
    var goal = { target: cam.target.clone(), theta: 0, phi: 0.82, radius: 30 };
    var autoRotate = false, userTouchedAt = 0;

    function fitRadius() {
      // 화면이 세로로 길수록 더 멀리서 봐야 방 전체가 들어온다
      var aspect = camera.aspect || 1.6;
      return aspect > 1.5 ? 24 : (aspect > 1.05 ? 27.5 : 35);
    }
    function setGoal(g) {
      if (g.target) goal.target.copy(g.target);
      if (g.theta !== undefined) {
        var d = g.theta - cam.theta;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        goal.theta = cam.theta + d;
      }
      if (g.phi !== undefined) goal.phi = g.phi;
      if (g.radius !== undefined) goal.radius = g.radius;
    }
    function clampGoal() {
      goal.phi = Math.max(0.06, Math.min(1.5, goal.phi));
      goal.radius = Math.max(4.5, Math.min(48, goal.radius));
      goal.target.x = Math.max(ROOM.x0, Math.min(ROOM.x1, goal.target.x));
      goal.target.z = Math.max(ROOM.z0, Math.min(ROOM.z1, goal.target.z));
    }
    function applyCamera() {
      var s = Math.sin(cam.phi), c = Math.cos(cam.phi);
      camera.position.set(cam.target.x + cam.radius * s * Math.sin(cam.theta), cam.target.y + cam.radius * c, cam.target.z + cam.radius * s * Math.cos(cam.theta));
      camera.lookAt(cam.target);
    }

    // ---------- 1인칭으로 걷기 ----------
    // me.k 는 위에서 보기(0)와 1인칭(1) 사이의 이동 정도. yaw 0 은 뒷벽을 보는 방향이다.
    var me = { on: false, k: 0, x: 0, z: 0, vx: 0, vz: 0, yaw: 0, pitch: 0, r: 0.2, bob: 0, keys: {}, stick: { x: 0, y: 0 }, near: null, look: 0, guide: null, locked: false, noLock: false, seat: null, sit: null, seatAt: null, sitK: 0, from: null };
    var EYE = 1.52, eyeP = new THREE.Vector3(), eyeQ = new THREE.Quaternion(), eyeE = new THREE.Euler(0, 0, 0, 'YXZ'), CALM = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // 천장: 교실 안에 서 있을 때만 보인다 (위에서 볼 때는 방 안을 가리므로 숨긴다)
    var ceiling = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.x1 - ROOM.x0, ROOM.z1 - ROOM.z0), new THREE.MeshBasicMaterial({ toneMapped: false, map: canvasTexture(1160, Math.round((ROOM.z1 - ROOM.z0) * 100), function (g, w, h) {
      g.fillStyle = REAL ? '#E4E1DA' : '#FBF4E8'; g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(90,80,66,0.05)'; for (var i = 0; i < 5000; i++) g.fillRect(Math.random() * w, Math.random() * h, 2, 2);
      g.strokeStyle = 'rgba(110,100,86,0.35)'; g.lineWidth = 2; for (var x = 0; x <= w; x += 60) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); } for (var y = 0; y <= h; y += 60) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
      [-3.28, 0.07, 3.42].forEach(function (lx) { [-3.1, 0, 3.1].forEach(function (lz) {   // 형광등
        var px = (lx - ROOM.x0) * 100, py = (lz - ROOM.z0) * 100; g.fillStyle = 'rgba(255,253,246,0.5)'; g.fillRect(px - 30, py - 79, 60, 158); g.fillStyle = '#FFFFFF'; g.fillRect(px - 16, py - 65, 32, 130); }); });
    }) }));
    ceiling.rotation.x = Math.PI / 2; ceiling.scale.y = -1; ceiling.material.side = THREE.DoubleSide; ceiling.position.y = ROOM.h; ceiling.visible = false; scene.add(ceiling);
    var seats = [], SIT_EYE = 1.17;
    // 방문자 모형과 같은 의자를 쓴다. 누가 앉아 있거나 앉으러 오는 의자에는 앉을 수 없고, 내가 앉은 의자에는 방문자가 오지 않는다.
    Object.keys(sim.room.slots).forEach(function (id) { sim.room.slots[id].forEach(function (s) { if (s.seat) seats.push({ x: s.seat.x, z: s.seat.z, yaw: s.seat.yaw, zone: id, slot: s }); }); });
    if (!seats.length) Object.keys(zones).forEach(function (id) { var z = zones[id]; if (!z.isWall && (z.kind === 'exp' || z.kind === 'career') && z.desks.length > 1) { var d = z.desks[1]; seats.push({ x: d.cx, z: d.cz, yaw: Math.atan2(d.x - d.cx, d.z - d.cz), zone: id }); } });
    function nearSeat() {
      var best = null, bd = 1.2, fx = Math.sin(me.yaw), fz = Math.cos(me.yaw);
      seats.forEach(function (s) { if (s.slot && s.slot.by) return; var dx = s.x - me.x, dz = s.z - me.z, d = Math.hypot(dx, dz); if (d < bd && (dx * fx + dz * fz) / (d || 1) > 0.15) { bd = d; best = s; } });
      return best;
    }
    // 앉기와 일어서기: 앉으면 눈높이가 내려가고 책상 쪽을 본다. 걷는 키를 누르면 일어선다.
    function sitToggle() {
      if (!me.on) return;
      if (me.sit) { if (me.sit.slot && me.sit.slot.by === me) me.sit.slot.by = null; me.sit = null; }
      else if (me.seat && me.sitK <= 0 && !(me.seat.slot && me.seat.slot.by)) { me.sit = me.seatAt = me.seat; if (me.seat.slot) me.seat.slot.by = me; me.from = { x: me.x, z: me.z }; me.vx = me.vz = 0; }
      if (handlers.onSeat) handlers.onSeat(me.sit ? 'sit' : me.seat ? 'can' : null);
    }
    var viewer = { x: 0, z: 0, on: false };      // 1인칭으로 걷는 사람의 위치 (자리에 있는 부원이 쳐다보는 데 쓴다)
    var guideLine = null, foxDisc = [{ x: FOX_AT.x, z: FOX_AT.z, r: 0.34 }];
    function typing() { var a = document.activeElement; return !!a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable); }
    var KEYS = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', KeyD: 'r', ArrowLeft: 'tl', ArrowRight: 'tr', ShiftLeft: 'run', ShiftRight: 'run' };   // e.code 라서 한글 입력 상태에서도 된다
    root.addEventListener('keydown', function (e) {
      if (typing() || e.ctrlKey || e.altKey || e.metaKey) return;
      if (!me.on) {      // 위에서 볼 때도 WASD 와 화살표로 지도를 옮긴다
        if (boothAt || !KEYS[e.code] || KEYS[e.code] === 'run' || (handlers.canPan && !handlers.canPan())) return;
        panKeys[KEYS[e.code]] = 1; e.preventDefault(); touched(); return;
      }
      if (KEYS[e.code]) { me.keys[KEYS[e.code]] = 1; e.preventDefault(); }
      else if (e.code === 'KeyE') { e.preventDefault(); if (!e.repeat) act(); }
      else if (e.code === 'KeyF' || e.code === 'KeyC') { e.preventDefault(); if (!e.repeat) sitToggle(); }
    });
    root.addEventListener('keyup', function (e) { if (KEYS[e.code]) { delete me.keys[KEYS[e.code]]; delete panKeys[KEYS[e.code]]; } });
    root.addEventListener('blur', function () { me.keys = {}; panKeys = {}; });
    var panKeys = {}, panV = { x: 0, z: 0 };
    function panTick(dt) {
      var K = panKeys, x = (K.r || K.tr ? 1 : 0) - (K.l || K.tl ? 1 : 0), y = (K.b ? 1 : 0) - (K.f ? 1 : 0), n = Math.hypot(x, y) || 1, sp = 1.6 + goal.radius * 0.34, a = 1 - Math.exp(-dt * 9), c = Math.cos(cam.theta), s = Math.sin(cam.theta);
      panV.x += ((x * c + y * s) / n * sp - panV.x) * a; panV.z += ((-x * s + y * c) / n * sp - panV.z) * a;
      if (Math.abs(panV.x) + Math.abs(panV.z) < 0.01) return;
      if (me.on || boothAt) { panV.x = panV.z = 0; return; }
      goal.target.x += panV.x * dt; goal.target.z += panV.z * dt; clampGoal(); lastPoke = performance.now();
    }

    /* ---------- 조준점으로 고르기 ----------
     * 1인칭에서는 화면 가운데의 조준점이 닿은 것 하나만 고르고, E 로 쓴다. 상자(가운데 x,y,z 와 반너비 hx,hy,hz)에 눈에서 쏜 선이 닿는지 본다. */
    var targets = [], aimed = null, eyeAt = new THREE.Vector3(), eyeTo = new THREE.Vector3();
    function addTarget(q) { q.reach = q.reach || 2.3; targets.push(q); return q; }
    function dropTarget(id) { targets = targets.filter(function (q) { return q.id !== id; }); }
    Object.keys(zones).forEach(function (id) {
      var z = zones[id];
      if (z.isWall) { addTarget({ id: 'z-' + id, kind: 'zone', zone: id, x: z.def.x, y: z.wall.y, z: z.wall.z, hx: 0.46, hy: 0.60, hz: 0.09, reach: 3.0 }); return; }
      z.desks.forEach(function (d) { var turn = (DATA.desks.filter(function (q) { return q.n === d.n; })[0] || {}).turn; addTarget({ id: 'd-' + d.n, kind: 'zone', zone: id, x: d.x, y: 0.84, z: d.z, hx: turn ? 0.30 : 0.49, hy: 0.15, hz: turn ? 0.49 : 0.30 }); });
      var s = z.kind === 'exp' ? PLAN.hosts[id] : z.kind === 'photo' ? PLAN.staff.photo : z.seat;
      if (s) addTarget({ id: 's-' + id, kind: 'zone', zone: id, x: s.x, y: 0.92, z: s.z, hx: 0.30, hy: 0.45, hz: 0.30, reach: 2.7 });
    });
    addTarget({ id: 'tablet', kind: 'booth', x: TABLET.x, y: 1.38, z: TABLET.z + 0.05, hx: 0.15, hy: 0.20, hz: 0.06, reach: 2.4 });
    addTarget({ id: 'fox', kind: 'fox', x: FOX_AT.x, y: 0.95, z: FOX_AT.z, hx: 0.34, hy: 0.55, hz: 0.30, reach: 2.8 });
    var doors = (room && room.doors) || {};
    Object.keys(doors).forEach(function (id) { var d = doors[id]; d.max = Math.min(1.92, Math.acos(Math.max(-1, Math.min(1, (ROOM.z0 + 0.09 - d.pivot.position.z) / d.w)))); addTarget({ id: id, kind: 'door', door: d, x: d.x, y: d.y, z: d.zc, hx: 0.05, hy: d.h / 2, hz: d.w / 2, reach: 2.4 }); d.leaf = addTarget({ id: id, kind: 'door', door: d, off: true, x: d.pivot.position.x + d.w * 0.47, y: d.y, z: d.pivot.position.z - d.w * 0.17, hx: d.w * 0.47, hy: d.h / 2, hz: d.w * 0.18, reach: 2.4 }); var hit = box(0.12, d.h, d.w, hitMat, d.x, d.y, d.zc, scene, false); hit.userData.door = id; hitMeshes.push(hit); });
    function toggleDoor(id) { var d = doors[id]; if (!d) return; d.goal = d.goal ? 0 : 1; aimed = null; me.look = 0; if (handlers.onDoor) handlers.onDoor(d.goal); }
    // 문은 앞(교실 쪽)으로 열린다. 문이 지나갈 자리에 서 있으면 한 걸음 물러나게 하고, 그동안 문은 기다린다
    function doorTick(dt) {
      Object.keys(doors).forEach(function (id) {
        var d = doors[id]; if (d.open === d.goal) return;
        var dir = d.goal > d.open ? 1 : -1, at = d.pivot.rotation.y, rx = me.x - d.pivot.position.x, rz = me.z - d.pivot.position.z, r = Math.hypot(rx, rz) || 1, ahead = (Math.atan2(rx, rz) - at) * dir, wide = Math.asin(Math.min(1, 0.24 / r));
        if (me.on && !me.sit && r < d.w + 0.24 && ahead > -wide && (dir > 0 ? at + ahead < d.max + wide : ahead < at + wide)) {
          var step = Math.min(d.w + 0.25 - r, dt * 2.6); me.x += rx / r * step; me.z += rz / r * step;
          if (ahead < wide + 0.12 && (d.wait = (d.wait || 0) + dt) < 0.8) return;
        }
        d.open += dir * Math.min(Math.abs(d.goal - d.open), dt / 0.9); if (d.open === d.goal) d.wait = 0;
        d.pivot.rotation.y = d.max * d.open * d.open * (3 - 2 * d.open); d.leaf.off = d.open < 0.5;
      });
    }
    function aimAt() {
      var best = null, bt = 99, dir = eyeTo.set(Math.sin(me.yaw) * Math.cos(me.pitch), Math.sin(me.pitch), Math.cos(me.yaw) * Math.cos(me.pitch)), o = eyeAt.set(me.x, EYE + (SIT_EYE - EYE) * me.sitK, me.z);
      targets.forEach(function (q) {
        if (q.off) return;
        var t0 = 0, t1 = 9, ok = true;
        [['x', q.hx], ['y', q.hy], ['z', q.hz]].forEach(function (k) {
          var v = dir[k[0]], c = q[k[0]] - o[k[0]], h = k[1] + 0.03; if (Math.abs(v) < 1e-6) { if (Math.abs(c) > h) ok = false; return; }
          var a = (c - h) / v, b = (c + h) / v; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
        });
        if (!ok || t0 > t1 || t0 > q.reach) return;
        var rank = t0 - (q.kind === 'prize' ? 0.5 : q.kind === 'booth' ? 0.2 : 0);                  // 책상 위의 물건이 책상보다 먼저
        if (rank < bt) { bt = rank; best = q; }
      });
      if (!best && me.sit) best = targets.filter(function (q) { return q.zone === me.sit.zone; })[0] || null;   // 앉아서 딴 데를 볼 때는 앉은 자리의 부스
      return best;
    }
    function act() { if (aimed && me.on && !me.frozen && handlers.onAct) handlers.onAct(aimed); }
    function lockMouse() {
      if (me.noLock || !renderer.domElement.requestPointerLock || (root.matchMedia && root.matchMedia('(pointer: coarse)').matches)) { me.noLock = true; return; }
      try { var p = renderer.domElement.requestPointerLock(); if (p && p.catch) p.catch(function () { me.noLock = true; }); } catch (e) { me.noLock = true; }
    }
    document.addEventListener('pointerlockerror', function () { me.noLock = true; });
    document.addEventListener('pointerlockchange', function () { me.locked = document.pointerLockElement === renderer.domElement; if (handlers.onWalk) handlers.onWalk(me.on, me.locked); });
    function look(dx, dy, k) { me.yaw -= dx * k; me.pitch = Math.max(-1.15, Math.min(1.0, me.pitch - dy * k)); }
    function walkMode(on) {
      on = !!on; if (on === me.on) return;
      if (me.sit && me.sit.slot && me.sit.slot.by === me) me.sit.slot.by = null;
      me.on = on; me.keys = {}; me.stick.x = me.stick.y = 0; me.vx = me.vz = 0; me.near = null; me.seat = me.sit = null; me.sitK = 0; clearGuide(); if (handlers.onSeat) handlers.onSeat(null);
      if (on) {
        me.x = 2.6; me.z = ROOM.z0 + 0.62; me.yaw = -0.55; me.pitch = -0.06;   // 앞문으로 들어와 교실이 한눈에 보이는 자리
        sim.block(me, foxDisc); selected.length && setActive([]); lockMouse();
      } else { if (document.pointerLockElement === renderer.domElement) document.exitPointerLock(); if (!routeOn) overview(); }
      aimed = null; panKeys = {}; if (handlers.onAim) handlers.onAim(null);
      if (handlers.onWalk) handlers.onWalk(on, me.locked);
    }
    function clearGuide() { if (guideLine) { scene.remove(guideLine); guideLine.geometry.dispose(); guideLine.material.dispose(); guideLine = null; } if (me.guide) { me.guide = null; setActive([]); } }
    // 챗봇이 부스를 알려 주면, 내 발밑에서 그 부스까지 바닥에 선을 그린다
    function drawGuide() {
      var s = me.guide.slot, pts = sim.room.ways.between(me, s), P = [];
      pts.forEach(function (p) { var l = P[P.length - 1]; if (!l || Math.hypot(l.x - p[0], l.z - p[1]) > 0.12) P.push(new THREE.Vector3(p[0], 0.035, p[1])); });
      if (guideLine) { scene.remove(guideLine); guideLine.geometry.dispose(); }
      if (P.length < 2) { guideLine = null; return; }
      var len = 0; for (var i = 1; i < P.length; i++) len += P[i].distanceTo(P[i - 1]);
      guideLine = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(P, false, 'catmullrom', 0.08), Math.max(12, Math.ceil(len * 7)), 0.05, 6, false), guideLine ? guideLine.material : new THREE.MeshBasicMaterial({ color: 0xF2811D, transparent: true, opacity: 0.85, toneMapped: false }));
      guideLine.scale.y = 0.35; scene.add(guideLine); me.guide.x = me.x; me.guide.z = me.z;
    }
    function guideTo(id) {
      var list = sim.room.slots[id]; if (!list || !list.length) return;
      clearGuide(); me.guide = { id: id, slot: list[0], x: 0, z: 0 }; setActive([id]); drawGuide();
    }
    // 부스가 아닌 자리까지 바닥에 선 긋기 (1분 미션)
    function guideAt(p) { clearGuide(); me.guide = { id: '', slot: p, x: 0, z: 0 }; drawGuide(); }
    function nearZone() {
      var best = null, bs = 9, fx = Math.sin(me.yaw), fz = Math.cos(me.yaw);
      Object.keys(zones).forEach(function (id) {
        var z = zones[id], b = z.bounds, px, pz;
        if (z.isWall) { px = z.def.x; pz = z.wall.z; } else { px = Math.max(b.x0, Math.min(b.x1, me.x)); pz = Math.max(b.z0, Math.min(b.z1, me.z)); }
        var d = Math.hypot(px - me.x, pz - me.z), cx = (z.isWall ? px : (px + z.center.x) / 2) - me.x, cz = (z.isWall ? pz : (pz + z.center.z) / 2) - me.z, face = (cx * fx + cz * fz) / (Math.hypot(cx, cz) || 1);
        if (d > (z.isWall ? 1.7 : 1.5) || face < 0.4) return;
        if (d - face * 0.6 < bs) { bs = d - face * 0.6; best = id; }
      });
      return best;
    }
    function updateMe(dt, t) {
      me.k = Math.max(0, Math.min(1, me.k + (me.on ? dt : -dt) / 0.9));
      if (me.on) {
        var K = me.keys, run = (K.run ? 2.7 : 1.65) * (me.boost || 1), f = me.frozen ? 0 : (K.f ? 1 : 0) - (K.b ? 1 : 0) - me.stick.y, s = me.frozen ? 0 : (K.r ? 1 : 0) - (K.l ? 1 : 0) + me.stick.x, n = Math.hypot(f, s); if (n > 1) { f /= n; s /= n; }
        me.yaw += ((K.tl ? 1 : 0) - (K.tr ? 1 : 0)) * 2.1 * dt;
        var fx = Math.sin(me.yaw), fz = Math.cos(me.yaw), wx = (fx * f - fz * s) * run, wz = (fz * f + fx * s) * run, a = 1 - Math.exp(-dt * 10);
        me.vx += (wx - me.vx) * a; me.vz += (wz - me.vz) * a;
        if (me.sit && n > 0.3) sitToggle();                                  // 걸으려 하면 일어선다
        me.sitK = Math.max(0, Math.min(1, me.sitK + (me.sit ? dt : -dt) / 0.6));
        if (me.sitK > 0) {
          var se = me.sitK * me.sitK * (3 - 2 * me.sitK), st = me.seatAt; me.vx = me.vz = 0;
          me.x = me.from.x + (st.x - me.from.x) * se; me.z = me.from.z + (st.z - me.from.z) * se;
          if (me.sit && me.sitK < 1) { var dy = Math.atan2(Math.sin(st.yaw - me.yaw), Math.cos(st.yaw - me.yaw)); me.yaw += dy * Math.min(1, dt * 6); me.pitch += (-0.16 - me.pitch) * Math.min(1, dt * 4); }
        } else {
          var ox = me.x, oz = me.z; me.x += me.vx * dt; me.z += me.vz * dt; sim.block(me, foxDisc);
          me.bob += Math.hypot(me.x - ox, me.z - oz);
        }
        if (t - me.look > 0.07 || t < me.look) {
          me.look = t; var tg = aimAt(), near = tg && tg.zone || null; me.near = near;
          if (tg !== aimed) aimed = tg;
          if (handlers.onAim) handlers.onAim(aimed);
          if (me.card && zones[me.card]) { var cb = zones[me.card].bounds, cdx = Math.max(cb.x0 - me.x, 0, me.x - cb.x1), cdz = Math.max(cb.z0 - me.z, 0, me.z - cb.z1); if (Math.hypot(cdx, cdz) > 2.6 && handlers.onLeave) handlers.onLeave(me.card); }
          var seat = me.sit || me.sitK > 0 ? me.seat : nearSeat();
          if (seat !== me.seat) { me.seat = seat; if (handlers.onSeat) handlers.onSeat(me.sit ? 'sit' : seat ? 'can' : null); }
          if (me.guide) { if (near === me.guide.id || Math.hypot(me.x - me.guide.slot.x, me.z - me.guide.slot.z) < 0.7) clearGuide(); else if (Math.hypot(me.x - me.guide.x, me.z - me.guide.z) > 0.35) drawGuide(); }
        }
      }
      ceiling.visible = me.k > 0.05;
      // 촬영 태블릿이나 프린터에 바짝 다가갔을 때는 가까운 것도 잘리지 않게 한다
      if (me.k <= 0) { var nr = cam.radius < 2.4 ? 0.05 : 0.6; if (camera.fov !== 32 || camera.near !== nr) { camera.fov = 32; camera.near = nr; camera.far = 120; camera.updateProjectionMatrix(); } return; }
      var e = me.k * me.k * (3 - 2 * me.k), speed = Math.min(1, Math.hypot(me.vx, me.vz) / 1.2);
      var sk = me.sitK * me.sitK * (3 - 2 * me.sitK);
      eyeP.set(me.x, EYE + (SIT_EYE - EYE) * sk + (CALM ? 0 : Math.sin(me.bob * 9.2) * 0.014 * speed + Math.sin(t * 1.5) * 0.0025), me.z);
      eyeE.set(me.pitch, me.yaw + Math.PI, 0); eyeQ.setFromEuler(eyeE);
      camera.position.lerp(eyeP, e); camera.quaternion.slerp(eyeQ, e);
      camera.fov = 32 + ((camera.aspect < 1 ? 74 : 60) - 32) * e; camera.near = 0.6 + (0.06 - 0.6) * e; camera.far = 120 - 80 * e; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    }

    var dom = renderer.domElement, pointers = {}, dragMoved = 0, lastPinch = 0, downAt = null;
    dom.style.touchAction = 'none';
    function touched() { userTouchedAt = performance.now(); lastPoke = userTouchedAt; if (handlers.onUserMove) handlers.onUserMove(); }
    dom.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    dom.addEventListener('pointerdown', function (e) {
      dom.setPointerCapture(e.pointerId);
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY, button: e.button, shift: e.shiftKey };
      dragMoved = 0; downAt = { x: e.clientX, y: e.clientY }; lastPoke = performance.now();
      lastPinch = 0;
    });
    dom.addEventListener('pointermove', function (e) {
      var p = pointers[e.pointerId];
      if (me.on && me.locked) { look(Math.max(-90, Math.min(90, e.movementX || 0)), Math.max(-90, Math.min(90, e.movementY || 0)), 0.0024); return; }
      if (!p) { hover(e); return; }
      var dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      dragMoved += Math.abs(dx) + Math.abs(dy);
      if (me.on) { look(-dx, -dy, 0.0042); return; }   // 끌면 화면을 잡아당기듯 돌아간다
      var ids = Object.keys(pointers);
      if (ids.length >= 2) {
        var a = pointers[ids[0]], b = pointers[ids[1]];
        var dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (lastPinch) goal.radius *= lastPinch / dist;
        lastPinch = dist;
        pan(dx * 0.5, dy * 0.5);
      } else if (p.button === 2 || p.button === 1 || p.shift) {
        pan(dx, dy);
      } else {
        goal.theta -= dx * 0.006;
        goal.phi -= dy * 0.005;
      }
      if (dragMoved > 4) touched();
      clampGoal();
    });
    function pan(dx, dy) {
      var k = cam.radius * 0.0012;
      var cosT = Math.cos(cam.theta), sinT = Math.sin(cam.theta);
      goal.target.x += (-dx * cosT - dy * sinT) * k;
      goal.target.z += (dx * sinT - dy * cosT) * k;
    }
    function up(e) {
      var p = pointers[e.pointerId];
      delete pointers[e.pointerId];
      if (p && dragMoved < 6 && downAt) click(e);
    }
    dom.addEventListener('pointerup', up);
    dom.addEventListener('pointercancel', function (e) { delete pointers[e.pointerId]; });
    dom.addEventListener('pointerleave', function () { setHover(null); });
    dom.addEventListener('wheel', function (e) {
      e.preventDefault(); if (me.on) return;
      goal.radius *= Math.exp(e.deltaY * 0.0011);
      clampGoal(); touched();
    }, { passive: false });

    var raycaster = new THREE.Raycaster(), ndc = new THREE.Vector2();
    function pick(e) {
      var r = dom.getBoundingClientRect();
      if (me.on && me.locked) ndc.set(0, 0); else ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      var hits = raycaster.intersectObjects(hitMeshes, false);
      if (!hits.length) return null;
      var tab = hits.filter(function (h) { return h.object.userData.booth; })[0], first = hits[0].object.userData;
      return tab && (first.booth || first.zoneId === 'photo') ? tab.object.userData : first;
    }
    var hovered = null;
    function setHover(id) {
      if (hovered === id) return;
      hovered = id;
      dom.style.cursor = id ? 'pointer' : 'grab';
      if (handlers.onHover) handlers.onHover(zones[id] ? id : null);
    }
    function hover(e) {
      var u = pick(e);
      setHover(u ? (u.fox ? 'fox' : u.booth ? 'booth' : u.door || u.zoneId) : null);
      if (handlers.onPointer) handlers.onPointer(e.clientX, e.clientY);
    }
    function click(e) {
      if (me.on) { if (!me.locked && !me.noLock && e.pointerType === 'mouse') lockMouse(); return; }   // 걷는 중에는 조준점과 E 로만 고른다. 화면을 누르면 다시 마우스로 둘러본다
      var u = pick(e);
      if (!u) { if (handlers.onSelect) handlers.onSelect(null); return; }
      if (u.fox) { foxy.hello(); if (handlers.onFox) handlers.onFox(); return; }
      if (u.door) { toggleDoor(u.door); return; }
      if (u.booth) { if (handlers.onBooth) handlers.onBooth(); return; }
      if (handlers.onSelect) handlers.onSelect(u.zoneId);
    }
    var rageBack = null;                             // 여우의 숨은 기능이 끝나면 돌아갈 화면

    // ---------- 강조 ----------
    var selected = [];
    function setActive(ids, strong) {
      selected = ids || [];
      Object.keys(zones).forEach(function (id) {
        var on = selected.indexOf(id) !== -1;
        zones[id].target = on ? 1 : 0;
        zones[id].beacon.visible = on;
        zones[id].label.el.classList.toggle('on', on);
        zones[id].label.el.classList.toggle('dim', selected.length > 0 && !on);
      });
    }
    function centerOf(ids) {
      var c = new THREE.Vector3(), n = 0, minX = 99, maxX = -99, minZ = 99, maxZ = -99, wallCount = 0;
      ids.forEach(function (id) {
        var z = zones[id]; if (!z) return;
        c.add(z.center); n++;
        minX = Math.min(minX, z.bounds.x0); maxX = Math.max(maxX, z.bounds.x1);
        minZ = Math.min(minZ, z.bounds.z0); maxZ = Math.max(maxZ, z.bounds.z1);
        if (z.isWall) wallCount++;
      });
      if (!n) return null;
      c.multiplyScalar(1 / n);
      return { c: c, span: Math.max(maxX - minX, maxZ - minZ), allWall: wallCount === n };
    }
    function focus(ids) {
      ids = (ids || []).filter(function (id) { return zones[id]; });
      if (!ids.length) return;
      if (me.on) { if (ids.length === 1) guideTo(ids[0]); else { clearGuide(); setActive(ids); } return; }
      setActive(ids);
      var info = centerOf(ids);
      if (info.allWall) {
        // 칠판 전시는 뒤에서 칠판을 보는 방향, 뒷벽 전시는 칠판 쪽에서 뒤를 돌아보는 방향으로
        var fr = zones[ids[0]].wall.f;
        setGoal({ target: new THREE.Vector3(info.c.x, fr > 0 ? 1.45 : 1.2, info.c.z + fr * 0.4), theta: fr > 0 ? 0 : Math.PI, phi: 1.2, radius: (fr > 0 ? 6.4 : 7.5) + info.span * 1.1 });
      } else {
        setGoal({ target: new THREE.Vector3(info.c.x, 0.7, info.c.z), theta: -info.c.x * 0.07, phi: 0.9, radius: 12.5 + info.span * 1.3 });
      }
      clampGoal();
    }
    function highlight(ids) {
      ids = (ids || []).filter(function (id) { return zones[id]; });
      if (me.on) clearGuide();
      setActive(ids);
      if (ids.length) {
        var info = centerOf(ids);
        setGoal({ target: new THREE.Vector3(info.c.x * 0.5, 0.6, info.c.z * 0.5 + 0.1), theta: 0, phi: 0.82, radius: fitRadius() * 0.9 });
      }
    }
    function overview() { setActive([]); setGoal({ target: new THREE.Vector3(0, 0.6, 0.2), theta: 0, phi: 0.82, radius: fitRadius() }); }
    function topView() { setGoal({ target: new THREE.Vector3(0, 0, 0.35), theta: 0, phi: 0.06, radius: fitRadius() * 1.14 }); }
    function entranceView() { setGoal({ target: new THREE.Vector3(0.5, 1.0, 0.6), theta: 2.35, phi: 1.3, radius: 9.2 }); }

    function setPart(n) {
      if (n === part) return;
      part = n;
      refreshLabels();
      ['A', 'B', 'C', 'D'].forEach(function (id, i) { if (zones[id]) zones[id].lift = 1 + i * 0.12; });
    }

    function showRoute(on, stops) {
      routeOn = !!on;
      stops = stops || [{ id: 'info' }, { id: 'A' }, { id: 'B' }, { id: 'C' }, { id: 'D' }, { id: 'check' }];
      routeIds = {}; stops.forEach(function (q) { routeIds[q.id] = 1; });
      if (routeOn) buildRoute(stops);
      routeDots.visible = routeOn; walker.visible = routeOn; walkerMan.out = !routeOn; walkerDraw.set(0, walkerMan, 0); walkerDraw.flush(1);
      if (routeLine) routeLine.visible = routeOn;
      routeLabels.forEach(function (l) { l.el.hidden = !routeOn; });
      if (routeOn) { routeT = 0; walkerMan.s = 0; walkerMan.waited = 0; setActive([]); }
    }
    // 동선 안내 창이 가리지 않는 자리(위 top px, 아래 bottom px 를 뺀 곳)에 칠판 전시부터 뒷벽까지 다 들어오게 맞춘다
    function frameRoute(top, bottom) {
      var w = container.clientWidth, h = container.clientHeight, PHI = 0.3, TY = 0.4, k = Math.tan(16 * Math.PI / 180), sn = Math.sin(PHI), cs = Math.cos(PHI);
      if (!w || !h || !routeOn) return;
      var n1 = 1 - 2 * (top + 10) / h, n2 = 1 - 2 * Math.max(0.55 * h, h - bottom - 6) / h;            // 화면 위아래 위치 (-1 ~ 1)
      // 위쪽 끝(칠판에 붙인 전시의 이름표)과 아래쪽 끝(뒷벽 바닥)이 그 높이에 오는 거리 r 과 바라보는 곳 tz 를 구한다
      function row(y, z, n) { n *= k; return [cs - n * sn, -n, -(y - TY) * sn + z * cs - n * ((y - TY) * cs + z * sn)]; }
      var A = row(2.7, ROOM.z0, n1), B = row(0, ROOM.z1 + 0.15, n2), det = A[0] * B[1] - A[1] * B[0], tz = (A[2] * B[1] - A[1] * B[2]) / det, r = (A[0] * B[2] - A[2] * B[0]) / det;
      var wide = (ROOM.x1 + 0.35) / (k * w / h * 0.97) + 5.6 * sn;                                    // 폭이 좁으면 더 멀리서 보고, 위쪽 끝에 맞춘다
      if (!(r > wide)) { r = wide; tz = (A[2] - A[1] * r) / A[0]; }
      setGoal({ target: new THREE.Vector3(0, TY, tz), theta: 0, phi: PHI, radius: r });
    }

    // ---------- 촬영 태블릿과 프린터 (화면은 booth.js) ----------
    var hooks = [], resume = null, boothAt = null, boothBack = null, printing = null, paperSet = null;
    var SCREEN = REAL ? { x: TABLET.x, y: 1.3807, z: TABLET.z + 0.0671, tilt: 8, w: 0.2075, h: 0.2935 } : { x: TABLET.x, y: 1.38, z: TABLET.z + 0.058, tilt: 0, w: 0.2, h: 0.284 };
    var PRN = zones.photo && zones.photo.desks[0] ? { x: zones.photo.desks[0].x, z: zones.photo.desks[0].z - (REAL ? 0.04 : 0), turn: REAL ? 0.08 : 0 } : null;
    function aimBooth() {
      var a = camera.aspect || 1.6, k = Math.tan(16 * Math.PI / 180) * 2;
      if (boothAt === 'tablet') setGoal({ target: new THREE.Vector3(SCREEN.x, SCREEN.y, SCREEN.z), theta: 0, phi: (90 - SCREEN.tilt) * Math.PI / 180, radius: Math.max(0.345 / k, 0.25 / (k * a)) });
      else if (boothAt === 'printer') setGoal({ target: new THREE.Vector3(PRN.x + 0.01, DESK.h + 0.01, PRN.z + 0.075), theta: 0.24, phi: 0.74, radius: Math.max(0.42 / k, 0.40 / (k * a)) });
    }
    function boothEnter() {
      resume = me.on ? { x: me.x, z: me.z, yaw: me.yaw, pitch: me.pitch } : boothAt ? resume : null; if (me.on) walkMode(false);
      if (!boothAt) boothBack = { target: goal.target.clone(), theta: goal.theta, phi: goal.phi, radius: goal.radius };
      setActive([]); setHover(null); boothAt = 'tablet'; labelLayer.style.opacity = '0'; aimBooth();
    }
    function boothExit() {
      if (!boothAt) return;
      boothAt = null; printing = null; if (paperSet) { paperSet.visible = false; clearPaper(); } labelLayer.style.opacity = '';
      if (boothBack && boothBack.radius > 3) setGoal(boothBack); else overview();
      boothBack = null; if (resume) { var r = resume; resume = null; walkMode(true); me.x = r.x; me.z = r.z; me.yaw = r.yaw; me.pitch = r.pitch; }
    }
    function clearPaper() { var m = paperSet.paper.material; if (m.map) { m.map = null; m.needsUpdate = true; } (paperSet.tex || []).forEach(function (t) { t.dispose(); }); paperSet.tex = null; }   // 찍은 사진을 남기지 않는다
    // 태블릿 화면이 지도 위의 어디에 보이는지 (px). near 는 카메라가 거의 다 다가왔는지
    function boothRect() {
      var t = -SCREEN.tilt * Math.PI / 180, w = container.clientWidth, h = container.clientHeight, x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, p = new THREE.Vector3();
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (s) {
        p.set(SCREEN.x + s[0] * SCREEN.w / 2, SCREEN.y + s[1] * SCREEN.h / 2 * Math.cos(t), SCREEN.z + s[1] * SCREEN.h / 2 * Math.sin(t)).project(camera);
        var x = (p.x * 0.5 + 0.5) * w, y = (0.5 - p.y * 0.5) * h; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      });
      return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, near: boothAt === 'tablet' && Math.abs(cam.radius - goal.radius) < goal.radius * 0.12 && cam.target.distanceTo(goal.target) < 0.03 };
    }
    /* 염료승화 프린터처럼 인화지가 네 번 드나들며 노랑, 자홍, 청록, 코팅이 차례로 입혀진다.
     * photo 는 완성된 네 컷 그림(canvas). onStep(0~3) 은 색이 바뀔 때, onDone 은 다 나왔을 때 부른다 */
    function boothPrint(photo, onStep, onDone) {
      if (!PRN) { onDone(); return; }
      var W = 480, H = 720, stages = [0, 1, 2].map(function (n) {
        var c = document.createElement('canvas'); c.width = W; c.height = H; var g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(photo, 0, 0, W, H);
        if (n < 2) { var d = g.getImageData(0, 0, W, H), q = d.data; for (var i = 0; i < q.length; i += 4) { q[i] = 255; if (!n) q[i + 1] = 252; } g.putImageData(d, 0, 0); }
        var t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
      });
      if (!paperSet) {
        paperSet = new THREE.Group(); paperSet.position.set(PRN.x, DESK.h, PRN.z); paperSet.rotation.y = PRN.turn; scene.add(paperSet);
        var mk = function (w, h, m) { var q = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); q.rotation.x = -Math.PI / 2; paperSet.add(q); return q; };
        paperSet.shade = mk(0.1015, 0.1505, new THREE.MeshBasicMaterial({ color: 0x2A241C, transparent: true, opacity: 0.22, depthWrite: false }));
        paperSet.paper = mk(0.0985, 0.1478, new THREE.MeshBasicMaterial({ color: 0xF4F2EE, toneMapped: false }));
        var slot = new THREE.Mesh(new THREE.BoxGeometry(0.108, 0.007, 0.003), new THREE.MeshBasicMaterial({ color: 0x1A1C20 })); slot.position.set(0, 0.0285, 0.0662); paperSet.add(slot);
        // 프린터 위의 작은 화면: 인화 중인 사진과 진행 막대
        var c = document.createElement('canvas'); c.width = 280; c.height = 190; paperSet.lcd = new THREE.CanvasTexture(c); paperSet.lcd.colorSpace = THREE.SRGBColorSpace;
        var l = mk(0.056, 0.038, new THREE.MeshBasicMaterial({ map: paperSet.lcd, toneMapped: false })); l.position.set(-0.04, 0.0603, -0.012);
      }
      var mat = paperSet.paper.material; clearPaper(); paperSet.tex = stages; mat.color.set(0xF4F2EE);
      paperSet.visible = true; boothAt = 'printer'; aimBooth();
      function lcd(k) {
        var c = paperSet.lcd.image, g = c.getContext('2d'); g.fillStyle = '#12161D'; g.fillRect(0, 0, 280, 190); g.drawImage(photo, 16, 16, 105, 158);
        g.fillStyle = '#fff'; g.font = '700 30px Pretendard, sans-serif'; g.textBaseline = 'middle'; g.fillText(k < 1 ? '인화 중' : '완료', 142, 62);
        g.fillStyle = '#39414E'; g.fillRect(142, 104, 118, 16); g.fillStyle = '#F2811D'; g.fillRect(142, 104, 118 * k, 16); paperSet.lcd.needsUpdate = true;
      }
      function ease(u) { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); }
      var LEAD = 1.3, IN = 0.85, OUT = 1.25, REST = 0.22, ROUND = IN + OUT + REST, t0 = performance.now(), step = -1, lastLcd = -1;
      printing = function () {
        var t = (performance.now() - t0) / 1000, out;
        // 흰 종이가 먼저 나와 있다가, 한 번 들어갔다 나올 때마다 색이 한 겹씩 더해진다
        if (t < LEAD) out = 0.8 * ease((t - 0.5) / 0.8);
        else {
          var n = Math.min(3, Math.floor((t - LEAD) / ROUND)), u = t - LEAD - n * ROUND, full = n === 3 ? 1 : 0.8;
          out = u < IN ? 0.8 * (1 - ease(u / IN)) : full * ease((u - IN) / OUT);
          if (n !== step && u >= IN * 0.92) { step = n; mat.map = stages[Math.min(2, n)]; mat.color.set(0xFFFFFF); mat.needsUpdate = true; if (onStep) onStep(n); }
        }
        var z = 0.0672 - 0.0739 + 0.1478 * out; paperSet.paper.position.set(0, 0.0262 - (out > 0.97 ? 0.0012 : 0), z); paperSet.shade.position.set(0.002, 0.0246, z + 0.002); paperSet.shade.visible = out > 0.05;
        var k = Math.max(0, Math.min(1, (t - LEAD) / (4 * ROUND - REST))); if (k - lastLcd > 0.02 || (k === 1 && lastLcd < 1)) { lastLcd = k; lcd(k); }
        if (t > LEAD + 4 * ROUND + 0.7) { printing = null; onDone(); }
      };
      lcd(0);
    }

    // ---------- 그리기 ----------
    var bulbColor = new THREE.Color(), clock = new THREE.Clock(), v = new THREE.Vector3(), frames = 0, slowFrames = 0, lowQuality = false;
    function resize() {
      var w = container.clientWidth, h = container.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      dom.style.width = w + 'px'; dom.style.height = h + 'px';
      camera.aspect = w / h; camera.updateProjectionMatrix();
    }
    var firstFit = true;
    function frame() {
      requestAnimationFrame(frame);
      var dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;

      // 느린 기기에서는 그림자를 끄고 해상도를 낮춘다
      frames++;
      if (!lowQuality && frames > 30 && frames < 240) {
        if (dt > 0.03) slowFrames++;
        if (slowFrames > 45) { lowQuality = true; renderer.shadowMap.enabled = false; sun.castShadow = false; renderer.setPixelRatio(1); resize(); }
      }

      if (autoRotate && !Object.keys(pointers).length) goal.theta += dt * 0.05;
      var k = 1 - Math.exp(-dt * 4.2);
      cam.target.lerp(goal.target, k);
      cam.theta += (goal.theta - cam.theta) * k;
      cam.phi += (goal.phi - cam.phi) * k;
      cam.radius += (goal.radius - cam.radius) * k;
      panTick(dt); doorTick(dt); applyCamera(); updateMe(dt, t);

      Object.keys(zones).forEach(function (id) {
        var z = zones[id];
        z.active += (z.target - z.active) * Math.min(1, dt * 8);
        var hov = hovered === id ? 1 : 0;
        z.pad.material.opacity = 0.13 + 0.2 * z.active + 0.1 * hov;
        z.ring.material.opacity = z.active * (0.65 + 0.35 * Math.sin(t * 4));
        if (z.beacon.visible) {
          z.beacon.position.set(z.center.x, (z.isWall ? 2.05 : z.labelY) + 0.75 + Math.sin(t * 3.2) * 0.12, z.label.pos.z);
          z.beacon.rotation.y = t * 1.5;
        }
        // 부가 바뀔 때 책상이 살짝 들썩인다
        if (z.lift > 0) {
          z.lift = Math.max(0, z.lift - dt * 1.6);
          var ph = Math.min(1, z.lift);
          z.group.position.y = Math.sin(ph * Math.PI) * 0.28;
        } else if (!z.isWall) {
          z.group.position.y = (z.active * 0.05 + hov * 0.03);
        }
      });
      if (crowdCount) updateCrowd(dt, t);
      // 전구가 천천히 번갈아 밝아진다 (빠르게 번쩍이지 않게 한다)
      if (strands.length && t > bulbNext) {
        bulbNext = t + 0.08;
        strands.forEach(function (st) {
          st.group.visible = me.k > 0.6 || !st.behind(camera.position);
          if (!st.group.visible) return;
          for (var b = 0; b < st.bulbs.count; b++) st.bulbs.setColorAt(b, bulbColor.copy(st.colors[b % 4]).multiplyScalar(0.8 + 0.28 * Math.sin(t * 1.3 + b * 1.7)));
          st.bulbs.instanceColor.needsUpdate = true;
        });
      }
      people.forEach(function (p) { p.g.position.y = Math.abs(Math.sin(t * 1.4 + p.phase)) * 0.025; });
      foxy.update(dt, t, camera.position, FOX_AT, lowQuality ? 0 : Math.max(0, Math.min(1, (10.5 - camera.position.distanceTo(fox.position)) / 3)));

      if (routeOn && routeCurve) {
        routeT += dt;
        for (var i = 0; i < ROUTE_N; i++) {
          var u = ((i / ROUTE_N) + routeT * 1.1 / routeLen) % 1;
          routeCurve.getPointAt(u, v);
          dummy.position.copy(v);
          var s = 0.7 + 0.5 * Math.sin((u * routeLen * 0.9 - routeT * 3));
          dummy.scale.setScalar(Math.max(0.6, s));
          dummy.updateMatrix();
          routeDots.setMatrixAt(i, dummy.matrix);
        }
        routeDots.instanceMatrix.needsUpdate = true;
        var wm = walkerMan, slow = crowdCount ? sim.pace(wm, wm.dx, wm.dz, dt) : 1; wm.s += dt * 1.3 * slow;
        var wu = (wm.s / routeLen) % 1;
        routeCurve.getPointAt(wu, v);
        wm.vx = (v.x - wm.x) / Math.max(dt, 0.001); wm.vz = (v.z - wm.z) / Math.max(dt, 0.001); if (Math.hypot(wm.vx, wm.vz) > 4) wm.vx = wm.vz = 0;
        wm.x = v.x; wm.z = v.z; wm.out = false;
        walker.position.set(v.x, 0, v.z);
        walkerArrow.position.y = WALK.top + Math.sin(routeT * 4) * 0.08; walkerArrow.rotation.y = routeT * 2;
        routeCurve.getTangentAt(wu, v); wm.dx = v.x; wm.dz = v.z;
        var wt = Math.atan2(v.x, v.z) - wm.yaw; wm.yaw += Math.atan2(Math.sin(wt), Math.cos(wt)) * Math.min(1, dt * 6);
        wm.v = 1.05 * slow; root.CODEON_CROWD.gaitStep(wm, 1.3 * slow * dt, 0, dt);
        walkerDraw.set(0, wm, t); walkerDraw.flush(1);
        walkerRing.scale.setScalar(1 + 0.25 * Math.sin(routeT * 4));
      }

      if (room) { room.tick(camera.position); if (room.hall) room.hall.visible = me.k > 0.4; }
      if (folk) { viewer.on = me.k > 0.5; viewer.x = me.x; viewer.z = me.z; folk.tick(t, viewer); }
      hooks.forEach(function (f) { f(dt, t); });
      renderer.render(scene, camera);

      if (printing) printing();

      // 이름표 위치
      var w = container.clientWidth, h = container.clientHeight;
      for (var j = 0; j < labels.length; j++) {
        var l = labels[j];
        v.copy(l.pos); if (l.zoneId && me.k > 0.5) v.y = zones[l.zoneId].isWall ? 2.32 : 1.98;   // 서서 볼 때는 눈높이보다 조금 위에
        v.project(camera);
        l.off = v.z > 1 || v.z < -1 || (l.inside && me.k > 0.5);   // 칠판, 교탁, TV 는 교실 안에서는 보면 아는 것이라 이름표를 뺀다
        if (l.off) { l.el.style.display = 'none'; continue; }
        l.el.style.display = '';
        l.sx = (v.x * 0.5 + 0.5) * w; l.sy = (-v.y * 0.5 + 0.5) * h;
        l.dy += (l.dyGoal - l.dy) * 0.18;
        l.el.style.transform = 'translate(-50%,-50%) translate(' + l.sx.toFixed(1) + 'px,' + (l.sy + l.dy).toFixed(1) + 'px)';
      }
      if (t - lastTidy > 0.2 || t < lastTidy) { lastTidy = t; tidyLabels(); }
    }
    /*
     * 이름표 겹침 정리. 중요한 것부터 자리를 잡고, 이미 놓인 이름표와 겹치면 위나 아래로 조금 비킨다.
     * 비킬 곳도 없으면 색 점만 남긴다(점도 누를 수 있다). 카메라를 가까이 가져가면 다시 글자가 나온다.
     */
    var lastTidy = 0, RANK = { exp: 1, info: 2, career: 3, check: 2, photo: 2, wall: 4 };
    function tidyLabels() {
      var list = labels.filter(function (l) { return !l.off && l.el.className.indexOf('step') === -1; });
      list.forEach(function (l) {
        var mini = l.el.classList.contains('mini');
        if (!mini) { l.w = l.el.offsetWidth; l.h = l.el.offsetHeight; }
        l.rank = !l.zoneId ? 5 : selected.indexOf(l.zoneId) !== -1 ? 0 : RANK[zones[l.zoneId].kind] || 4;
      });
      list.sort(function (p, q) { return p.rank - q.rank || p.sy - q.sy; });
      var placed = [];
      function free(l, dy, gap) {
        var x0 = l.sx - l.w / 2 - gap, x1 = l.sx + l.w / 2 + gap, y0 = l.sy + dy - l.h / 2 - gap, y1 = l.sy + dy + l.h / 2 + gap;
        return !placed.some(function (r) { return x0 < r[2] && x1 > r[0] && y0 < r[3] && y1 > r[1]; });
      }
      // 관람 동선을 볼 때는 번호가 먼저다. 들르는 곳의 이름표만 번호를 피해 놓고, 나머지와 휴대폰처럼 좁은 화면에서는 점만 남긴다 (이름은 안내 창 목록에 번호와 함께 있다)
      var dots = routeOn && container.clientWidth < 560;
      if (routeOn) routeLabels.forEach(function (l) { if (!l.off) placed.push([l.sx - 13, l.sy - 13, l.sx + 13, l.sy + 13]); });
      list.forEach(function (l) {
        if (dots || (routeOn && l.zoneId && !routeIds[l.zoneId])) { l.dyGoal = 0; l.el.classList.add('mini'); return; }
        var was = l.el.classList.contains('mini'), step = l.h * 0.62, spot = null;
        // 지금 자리를 먼저 살펴서, 이름표가 이리저리 튀지 않게 한다
        [l.dyGoal, 0, -step, step, -step * 1.9, step * 1.9].concat(routeOn ? [-step * 2.6, step * 2.6] : []).some(function (dy) { if (free(l, dy, was ? 5 : 1)) { spot = dy; return true; } return false; });
        if (spot !== null && l.dyGoal !== 0 && free(l, 0, 5)) spot = 0;
        l.dyGoal = spot === null ? 0 : spot;
        l.el.classList.toggle('mini', spot === null);
        if (spot !== null) placed.push([l.sx - l.w / 2, l.sy + spot - l.h / 2, l.sx + l.w / 2, l.sy + spot + l.h / 2]);
      });
    }

    // 표시용 그림(구역 표시, 동선, 포스터)은 화면 색을 그대로 쓴다. 교실의 빛 보정은 교실에만 적용한다.
    if (REAL) scene.traverse(function (m) { if (m.material && m.material.isMeshBasicMaterial && !m.material.lightMap) m.material.toneMapped = false; });

    resize();
    goal.radius = cam.radius = fitRadius() * 1.5;   // 처음에 멀리서 다가오는 연출
    goal.radius = fitRadius();
    cam.theta = -0.9; cam.phi = 0.5;
    applyCamera();
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(function () { resize(); if (boothAt) aimBooth(); else if (!selected.length && !routeOn) goal.radius = fitRadius(); }).observe(container);
    else root.addEventListener('resize', resize);
    frame();

    return {
      setPart: setPart, focus: focus, highlight: highlight, overview: overview, topView: topView, entranceView: entranceView,
      refresh: refresh, setCrowd: setCrowd, showStaff: showStaff, poke: function () { lastPoke = performance.now(); },
      setStatus: function (m) { marks = m || {}; refreshLabels(); },
      // 숨은 기능: 교탁 밑에 숨었다가 커다랗게 솟아올라 노려보고, 하품을 하고 돌아간다. 장면이 바뀔 때마다 onBeat(번호)를 부른다
      foxRage: function (seconds, onBeat) {
        function look(y, z, phi, r) { if (!me.on) setGoal({ target: new THREE.Vector3(FOX_AT.x + 0.08, y, FOX_AT.z + z), theta: 0.22, phi: phi, radius: r * Math.max(1, 1.05 / (camera.aspect || 1.6)) }); }
        if (!foxy.rage(seconds, function (n) {
          if (n === 2) look(2.0, 0.35, 1.40, 6.2);
          if (n === 3) look(2.22, 0.5, 1.42, 5.7);
          if (n === 6) look(1.22, 0.2, 1.30, 4.3);
          if (n === 7) { labelLayer.style.opacity = ''; if (rageBack) { if (!me.on) setGoal(rageBack); rageBack = null; } }
          if (onBeat) onBeat(n);
        })) return;
        // 지금 화면을 기억해 두고, 교탁 앞으로 다가간다
        rageBack = { target: goal.target.clone(), theta: goal.theta, phi: goal.phi, radius: goal.radius };
        setActive([]); labelLayer.style.opacity = '0'; look(1.15, 0.25, 1.33, 4.2);
      },
      crowdInfo: function () { return { count: crowdCount, opacity: crowdOpacity }; },
      spotOf: function (id) { return fixedSpot({ id: id }); }, buildPath: function (stops) { return routePoints(stops).pts; },
      booth: { enter: boothEnter, exit: boothExit, rect: boothRect, print: boothPrint, isOn: function () { return !!boothAt; } },
      isReal: REAL, sit: sitToggle, seats: seats, showRoute: showRoute, frameRoute: frameRoute, isRouteOn: function () { return routeOn; },
      clear: function () { if (me.on) clearGuide(); setActive([]); },
      guideAt: guideAt, clearGuide: clearGuide, lock: function () { if (me.on && !me.locked) lockMouse(); }, walk: walkMode, isWalking: function () { return me.on; }, me: me, sim: sim,
      stick: function (x, y) { me.stick.x = x; me.stick.y = y; },
      pokeFox: function () { foxy.hello(); if (handlers.onFox) handlers.onFox(); },
      act: act, aimed: function () { return aimed; }, addTarget: addTarget, dropTarget: dropTarget, toggleDoor: toggleDoor, doors: doors, onFrame: function (f) { hooks.push(f); }, setCard: function (id) { me.card = id; },
      // 자리에 앉은 부원이 손을 내민다 / 그 손이 있는 곳 / 구역 책상 윗면의 가운데
      reach: function (id, ms) { var s = zones[id].staff || zones[id].host; if (s && s.userData.give) s.userData.give(ms); },
      handOf: function (id) { var s = zones[id].staff || zones[id].host, v = new THREE.Vector3(-0.15, 0.95, 0.60); if (!s) return zones[id].center.clone().setY(1); s.updateWorldMatrix(true, false); return s.localToWorld(v); },
      deskOf: function (id) { var z = zones[id], n = z.desks.length, x = 0, q = 0; z.desks.forEach(function (d) { x += d.x / n; q += d.z / n; }); return { x: x, y: DESK.h + 0.002, z: q }; },
      setAutoRotate: function (on) { autoRotate = !!on; },
      setLabels: function (on) { labelLayer.style.display = on ? '' : 'none'; },
      zoneTitle: zoneTitle, zoneIds: function () { return Object.keys(zones); },
      colorOf: function (id) { return zones[id] ? zones[id].color.css : '#999'; },
      resize: resize,
      debug: { renderer: renderer, scene: scene, camera: camera, folk: folk, fox: foxy, room: room, isLowQuality: function () { return lowQuality; } }
    };
  }

  root.CODEON_MAP = { create: create, COLORS: COLORS, WAY: WAY };
})(typeof self !== 'undefined' ? self : this);
