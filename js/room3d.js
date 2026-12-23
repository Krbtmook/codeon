/*
 * room3d.js — 실사풍 교실 (three.js)
 * ------------------------------------------------------------
 * 교실과 가구의 형태, 재질, 빛은 js/room-data.js 에 들어 있습니다. 빛과 그림자는 미리 계산해 표면에 입혀 두었기 때문에
 * 브라우저는 그림을 붙이기만 하면 되고, 그래서 실사풍인데도 가볍습니다.
 * 여기서 하는 일: 자료 풀기, 재질 만들기(바닥·책상의 은은한 반사 포함), 벽 숨기기, 화면·칠판 글씨, 사람 모형.
 * 자리 배정, 클릭, 동선 같은 기능은 map3d.js 가 그대로 맡습니다.
 */
(function (root) {
  'use strict';
  function bytes(b64) { var s = atob(b64), n = s.length, a = new Uint8Array(n); for (var i = 0; i < n; i++) a[i] = s.charCodeAt(i); return a; }

  // 이 교실을 만들 때의 책상 배치와 data.js 의 배치가 같은가
  function match(DATA) {
    if (/[?&]look=simple/.test(root.location.search)) return false;            // 주소 끝에 ?look=simple 을 붙이면 기본 지도로 본다
    if (DATA.look !== 'real' || !root.CODEON_ROOM || !root.CODEON_PEOPLE) return false;
    // 책상 번호는 나중에 바꿔도 되므로 위치와 의자, 노트북만 비교한다
    function shape(list) { return JSON.stringify(list.map(function (d) { return d.join(); }).sort()); }
    // 교실 크기와 비품(교탁, 태블릿 보관함, 청소도구함 …)의 자리도 같아야 한다
    var L = root.CODEON_ROOM.lay, P = DATA.props || [];
    function near(a, b) { return Math.abs(a - b) < 0.0006; }
    var same = !!L && near(L.room[0], DATA.room.w) && near(L.room[1], DATA.room.d) && P.length === L.props.length && P.every(function (q, i) { var r = L.props[i]; return r[0] === q.id && near(r[1], q.x) && near(r[2], q.z); });
    if (same && shape(DATA.desks.map(function (d) { return [d.x, d.z, d.chair, d.laptop ? 1 : 0, d.turn ? 1 : 0]; })) === shape(JSON.parse(root.CODEON_ROOM.sig).map(function (d) { return d.slice(1); }))) return true;
    if (root.console) console.warn('교실 크기나 책상·비품 배치가 실사풍 교실과 달라서 기본 지도로 보여 줍니다.');
    return false;
  }

  function canvasTex(THREE, w, h, draw) {
    var c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
    var t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  }

  function round(g, x, y, ww, hh, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + ww, y, x + ww, y + hh, r); g.arcTo(x + ww, y + hh, x, y + hh, r); g.arcTo(x, y + hh, x, y, r); g.arcTo(x, y, x + ww, y, r); g.closePath(); }
  // 미리보기 속 교실과 사람 둘 (초점이 살짝 나간 것처럼)
  function sampleView(g, x, y, ww, hh, r, pose, soft) {
    g.save(); round(g, x, y, ww, hh, r); g.clip(); var k = ww / 640; g.translate(x, y); g.scale(k, k); var H = hh / k, bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#EDEAE2'); bg.addColorStop(0.72, '#DAD6CC'); bg.addColorStop(0.721, '#B9B4A9'); bg.addColorStop(1, '#A7A196'); g.fillStyle = bg; g.fillRect(0, 0, 640, H);
    g.fillStyle = '#BFCBC3'; g.fillRect(60, H * 0.14, 520, H * 0.34); g.filter = 'blur(' + soft + 'px)';
    [[214, '#C98B63', '#2B211D', '#3F5D86', -1], [432, '#D9A078', '#3A2A22', '#A8434A', 1]].forEach(function (q, i) {
      var cx = q[0] + (pose === 1 ? q[4] * -14 : 0), cy = H * 0.52 + (i ? 14 : 0) - (pose === 2 ? 12 : 0);
      g.fillStyle = q[3]; round(g, cx - 98, cy + 92, 196, H, 72); g.fill(); g.fillStyle = q[1]; g.fillRect(cx - 26, cy + 58, 52, 52);
      g.beginPath(); g.ellipse(cx, cy, 64, 80, 0, 0, 7); g.fill(); g.fillStyle = q[2]; g.beginPath(); g.ellipse(cx, cy - 34, 72, 62, 0, Math.PI, 0); g.fill(); if (i) { g.fillRect(cx - 72, cy - 36, 20, 120); g.fillRect(cx + 52, cy - 36, 20, 120); }
      g.fillStyle = '#241813'; [-24, 24].forEach(function (e) { g.beginPath(); g.ellipse(cx + e, cy + 4, 7, 8, 0, 0, 7); g.fill(); }); g.strokeStyle = '#7A3A30'; g.lineWidth = 7; g.lineCap = 'round'; g.beginPath(); g.arc(cx, cy + 22, 24, 0.25, Math.PI - 0.25); g.stroke();
      if (pose !== 1) { var hx = cx + q[4] * 122; g.strokeStyle = q[1]; g.lineWidth = 27; g.beginPath(); g.moveTo(hx, cy + 200); g.lineTo(hx + q[4] * 6, cy + 74); g.stroke(); g.lineWidth = 13; g.beginPath(); g.moveTo(hx, cy + 66); g.lineTo(hx - 14, cy + 18); g.moveTo(hx + 8, cy + 66); g.lineTo(hx + 24, cy + 20); g.stroke(); g.strokeStyle = q[3]; g.lineWidth = 50; g.lineJoin = 'round'; g.beginPath(); g.moveTo(cx + q[4] * 62, cy + 134); g.lineTo(cx + q[4] * 118, cy + 212); g.lineTo(hx, cy + 176); g.stroke(); }
      g.strokeStyle = i ? '#7A4A2B' : '#B5312A'; g.lineWidth = 9; g.beginPath(); g.arc(cx, cy - 26, 73, Math.PI * 1.08, Math.PI * 1.92); g.stroke();
      if (i) { [-1, 1].forEach(function (e) { g.beginPath(); g.moveTo(cx + e * 34, cy - 92); g.lineTo(cx + e * 56, cy - 146); g.moveTo(cx + e * 46, cy - 120); g.lineTo(cx + e * 74, cy - 130); g.stroke(); }); }
      else { g.fillStyle = '#C4312B'; g.beginPath(); g.moveTo(cx - 40, cy - 88); g.quadraticCurveTo(cx + 6, cy - 190, cx + 62, cy - 146); g.lineTo(cx + 40, cy - 88); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(cx + 66, cy - 142, 13, 0, 7); g.fill(); round(g, cx - 50, cy - 100, 100, 22, 11); g.fill(); } });
    g.filter = 'none'; g.restore();
  }

  // 화면 색 보정: 밝은 곳만 부드럽게 눌러 주고 색은 살린다 (Khronos PBR Neutral 방식)
  function useNeutralTone(THREE, renderer, exposure) {
    THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(/vec3 CustomToneMapping\(\s*vec3 color\s*\)\s*\{\s*return color;\s*\}/, [
      'vec3 CustomToneMapping( vec3 color ) {',
      '  color *= toneMappingExposure; float x = min(color.r, min(color.g, color.b)); float off = x < 0.08 ? x - 6.25 * x * x : 0.04; color -= off;',
      '  float peak = max(color.r, max(color.g, color.b)); if (peak < 0.72) return color;',
      '  float d = 1. - 0.72; float np = 1. - d * d / (peak + d - 0.72); color *= np / peak; float g = 1. - 1. / (0.15 * (peak - np) + 1.); return mix(color, vec3(np), g); }'].join('\n'));
    renderer.toneMapping = THREE.CustomToneMapping; renderer.toneMappingExposure = exposure;
  }

  /* ---------- 교실 ---------- */
  function build(o) {
    var THREE = o.THREE, scene = o.scene, DATA = o.DATA, ROOM = o.ROOM, K = root.CODEON_ROOM, bin = bytes(K.bin).buffer;
    var loader = new THREE.TextureLoader(), tex = {}, light = {};
    function load(url, wrap) {
      var t = loader.load(url); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
      if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
      return t;
    }
    Object.keys(K.tex).forEach(function (k) { tex[k] = load(K.tex[k], /^(floor|desk|pine|teak|felt)$/.test(k)); });
    Object.keys(K.light).forEach(function (k) { light[k] = load(K.light[k]); light[k].channel = 1; });

    // 반사: [정면 반사율, 비스듬히 볼 때 늘어나는 정도, 흐림]
    var GLOSS = { floor: [0.035, 0.75, 0.10], desk: [0.03, 0.5, 0.16], teak: [0.03, 0.4, 0.2], pine: [0.02, 0.3, 0.3], steel: [0.22, 0.5, 0.25], alu: [0.2, 0.5, 0.25], lap: [0.2, 0.5, 0.2],
      black: [0.05, 0.8, 0.05], plastic: [0.03, 0.4, 0.3], edge: [0.04, 0.4, 0.3], board: [0.01, 0.25, 0.5], dark: [0.03, 0.4, 0.3], white: [0.03, 0.3, 0.3],
      cab_white: [0.04, 0.4, 0.3], cab_dark: [0.05, 0.5, 0.25], teal: [0.04, 0.4, 0.3], teal2: [0.04, 0.4, 0.3], blue: [0.04, 0.4, 0.3], blue2: [0.04, 0.4, 0.3],
      tabedge: [0.2, 0.5, 0.25], tabside: [0.05, 0.6, 0.12], pad: [0.04, 0.5, 0.2], bred: [0.03, 0.3, 0.3], bgrn: [0.03, 0.3, 0.3],
      bronze: [0.16, 0.5, 0.25], perf: [0.04, 0.45, 0.22], perfb: [0.04, 0.45, 0.22], collar: [0.03, 0.4, 0.3], felt: [0.012, 0.35, 0.35], sheets: [0.01, 0.25, 0.4], trim: [0.03, 0.4, 0.3], rail: [0.2, 0.5, 0.2], inner2: [0.03, 0.3, 0.3], redsw: [0.06, 0.5, 0.1], vent: [0.04, 0.4, 0.3] };
    var HW = (ROOM.x1 - ROOM.x0) / 2, HD = (ROOM.z1 - ROOM.z0) / 2, WINZ = [-0.345, -0.115, 0.115, 0.345].map(function (k) { return k * HD * 2; });   // 창문 네 개의 가운데
    function f3(n) { return n.toFixed(3); }
    // 천장 조명과 창문이 표면에 비치는 모습을 식으로 계산한다 (거울처럼 장면을 다시 그리지 않아서 가볍다)
    var ENV = [
      'uniform vec3 uGloss; varying vec3 vWP; varying vec3 vWN;',
      'float bx(vec2 q, vec2 h, float b){ vec2 d = smoothstep(vec2(b), vec2(-b), abs(q) - h); return d.x * d.y; }',
      'vec3 roomLight(vec3 P, vec3 R){',
      '  vec3 c = mix(vec3(.20,.19,.18), vec3(.46,.46,.44), clamp(R.y*.5+.5, 0., 1.));',
      '  if (R.y > .02) { float t = (3.06 - P.y) / R.y; vec2 q = P.xz + R.xz * t; float b = .05 + uGloss.z * t;',
      '    float inside = bx(q, vec2(' + f3(HW) + ', ' + f3(HD) + '), .3); vec2 g = vec2(mod(q.x - .07 + 1.675, 3.35) - 1.675, mod(q.y + 1.55, 3.1) - 1.55);',
      '    c += inside * bx(g, vec2(.16, .65), b) * 5.0 * vec3(1., .95, .87) * min(1., .5 / b); }',
      '  if (R.x < -.02) { float t = (-5.86 - P.x) / R.x; vec3 q = P + R * t; float b = .04 + uGloss.z * t * .6; vec2 y = vec2(q.y - 1.41, 0.);',
      '    float w = ' + WINZ.map(function (c) { return 'bx(vec2(q.z - (' + f3(c) + '), y.x), vec2(.98, .45), b)'; }).join(' + ') + '; c += w * 3.2 * vec3(.84, .92, 1.); }',
      '  return c; }'].join('\n');
    var mats = {};
    function material(name, layer) {
      var key = layer + ':' + name;
      if (mats[key]) return mats[key];
      var def = K.mats[name], g = GLOSS[name] || [0, 0, 0.5];
      var m = new THREE.MeshBasicMaterial({ color: typeof def === 'string' ? def : 0xffffff, map: typeof def === 'string' ? null : tex[def.tex], lightMap: light[layer], lightMapIntensity: Math.PI * K.scale });
      m.onBeforeCompile = function (sh) {
        sh.uniforms.uGloss = { value: new THREE.Vector3(g[0], g[1], g[2]) };
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN;')
          .replace('#include <project_vertex>', '#include <project_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.)).xyz; vWN = mat3(modelMatrix) * normal;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + ENV)
          .replace('#include <opaque_fragment>', [
            'vec3 rN = normalize(vWN), rI = normalize(vWP - cameraPosition); float rC = clamp(dot(-rI, rN), 0., 1.);',
            'float rF = uGloss.x + uGloss.y * pow(1. - rC, 5.);',
            'if (rF > .001) outgoingLight += rF * roomLight(vWP, reflect(rI, rN));',
            '#include <opaque_fragment>'].join('\n'));
      };
      m.customProgramCacheKey = function () { return 'codeon-room'; };
      mats[key] = m;
      return m;
    }

    var groups = {}, capMat = new THREE.MeshStandardMaterial({ color: 0xE9E4DA, roughness: 0.9 });   // 벽의 윗면과 바깥면
    // 뒷벽에 붙은 장(청소도구함 등)의 뒷면: 뒷벽을 숨기고 뒤에서 볼 때만 보인다. 미리 계산한 빛이 없어서 장면의 빛을 받는다
    var backMats = {};
    function backMat(name) {
      if (backMats[name]) return backMats[name];
      var def = K.mats[name], m = new THREE.MeshStandardMaterial({ color: typeof def === 'string' ? def : 0xffffff, map: typeof def === 'string' ? null : tex[def.tex], roughness: 0.9 });
      m.color.multiplyScalar(0.8); if (name === 'lamp' || name === 'lgreen') { m.emissive = m.color.clone(); m.emissiveIntensity = 0.8; } if (/^(cord|brick|sock|strip)/.test(name)) m.roughness = 0.5; return (backMats[name] = m);
    }
    K.parts.forEach(function (p) {
      var g = new THREE.BufferGeometry(), src = new Uint16Array(bin, p.p, p.n * 4), pos = new Float32Array(p.n * 3), i;
      for (i = 0; i < p.n; i++) for (var k = 0; k < 3; k++) pos[i * 3 + k] = p.mn[k] + src[i * 4 + k] / 65535 * p.sp[k];
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      var nr = new THREE.InterleavedBuffer(new Int8Array(bin, p.nr, p.n * 4), 4);
      g.setAttribute('normal', new THREE.InterleavedBufferAttribute(nr, 3, 0, true));
      g.setAttribute('uv1', new THREE.BufferAttribute(new Uint16Array(bin, p.u, p.n * 2), 2, true));
      if (p.t !== undefined) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(bin, p.t, p.n * 2), 2));
      g.setIndex(new THREE.BufferAttribute(p.b ? new Uint32Array(bin, p.x, p.i) : new Uint16Array(bin, p.x, p.i), 1));
      if (!groups[p.g]) groups[p.g] = new THREE.Group();
      groups[p.g].add(new THREE.Mesh(g, p.c === 2 ? backMat(p.m) : p.c ? capMat : material(p.m, p.l)));
    });

    function flat(opts) { var m = new THREE.MeshBasicMaterial(opts); m.toneMapped = false; return m; }
    var walls = {
      front: { g: groups['wall-front'], out: function (c) { return c.z < ROOM.z0 + 0.1; } },
      back: { g: groups['wall-back'], out: function (c) { return c.z > ROOM.z1 - 0.1; } },
      left: { g: groups['wall-left'], out: function (c) { return c.x < ROOM.x0 + 0.1; } },
      right: { g: groups['wall-right'], out: function (c) { return c.x > ROOM.x1 - 0.1; } }
    };
    walls.front.g.add(groups.tv);
    scene.add(groups.floor); scene.add(groups.teacher);
    ['charge1', 'charge2', 'cleaning', 'recycle', 'trash', 'cables'].forEach(function (k) { if (groups[k]) scene.add(groups[k]); });

    // 카메라 쪽 벽은 숨긴다 (진열장을 들여다보듯이)
    var W = ROOM.x1 - ROOM.x0, D = ROOM.z1 - ROOM.z0;
    Object.keys(walls).forEach(function (k) { scene.add(walls[k].g); });

    // 창밖 풍경과 복도 쪽 유리창
    WINZ.forEach(function (z, i) {
      var t = tex.view.clone(); t.repeat.set(0.5, 0.8); t.offset.set([0, 0.166, 0.333, 0.5][i], 0.06); t.needsUpdate = true;
      loader.load(K.tex.view, function (full) { t.image = full.image; t.needsUpdate = true; });
      var v = new THREE.Mesh(new THREE.PlaneGeometry(2.05, 1.6), flat({ map: t })); v.position.set(ROOM.x0 - 0.135, 1.75, z); v.rotation.y = Math.PI / 2; walls.left.g.add(v);
    });
    var pane = flat({ color: 0xE4ECEC, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide });
    [[0, 2.31, 1.73, 1.36]].forEach(function (q) { var m = new THREE.Mesh(new THREE.PlaneGeometry(q[1], q[3]), pane); m.position.set(ROOM.x1 + 0.07, q[2], q[0]); m.rotation.y = -Math.PI / 2; walls.right.g.add(m); });
    [-(HD - 1.25), HD - 1.25].forEach(function (z) { var m = new THREE.Mesh(new THREE.PlaneGeometry(1.64, 0.62), pane); m.position.set(ROOM.x1 + 0.07, 2.47, z); m.rotation.y = -Math.PI / 2; walls.right.g.add(m); });

    // 태블릿 보관함의 유리문: 방 안의 빛이 비치고, 비스듬한 빛줄기가 옅게 보인다. 안에 꽂힌 태블릿이 그대로 들여다보인다
    var glassMat = flat({ transparent: true, depthWrite: false, map: canvasTex(THREE, 256, 672, function (g, w, h) {
      g.translate(w / 2, h / 2); g.rotate(-0.42);
      [[-330, 90, 0.10], [-190, 46, 0.07], [-70, 150, 0.15], [110, 34, 0.08], [230, 110, 0.09]].forEach(function (q) {
        var lg = g.createLinearGradient(q[0], 0, q[0] + q[1], 0); lg.addColorStop(0, 'rgba(255,255,255,0)'); lg.addColorStop(0.25, 'rgba(255,255,255,' + q[2] + ')'); lg.addColorStop(0.75, 'rgba(255,255,255,' + q[2] + ')'); lg.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = lg; g.fillRect(q[0], -h, q[1], h * 2); });
    }) });
    glassMat.onBeforeCompile = function (sh) {
      sh.uniforms.uGloss = { value: new THREE.Vector3(0.05, 0.8, 0.03) };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.)).xyz; vWN = mat3(modelMatrix) * normal;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + ENV)
        .replace('#include <opaque_fragment>', [
          'vec3 gN = normalize(vWN), gI = normalize(vWP - cameraPosition); float gF = uGloss.x + uGloss.y * pow(1. - clamp(dot(-gI, gN), 0., 1.), 5.), gS = diffuseColor.a;',
          'diffuseColor.a = clamp(gS + gF, 0., 1.); outgoingLight = (vec3(gS) + gF * roomLight(vWP, reflect(gI, gN))) / max(diffuseColor.a, .001);',
          '#include <opaque_fragment>'].join('\n'));
    };
    glassMat.customProgramCacheKey = function () { return 'codeon-glass'; };
    var doors = {};
    (DATA.props || []).forEach(function (q) {
      if (q.face !== 'right' || !groups[q.id]) return;
      // 문은 경첩을 축으로 돌아가도록 따로 묶는다 (치수는 모형을 만들 때 적어 둔 K.cart 를 쓴다)
      var C = K.cart, w = C.win, hx = q.x - C.hinge[1], hz = q.z - C.hinge[0], pivot = new THREE.Group(), leaf = groups[q.id + '-door'];
      var gl = new THREE.Mesh(new THREE.PlaneGeometry(w[1] - w[0] + 0.012, w[3] - w[2] + 0.012), glassMat); gl.position.set(q.x - C.yg, (w[2] + w[3]) / 2, q.z - (w[0] + w[1]) / 2); gl.rotation.y = Math.PI / 2; gl.renderOrder = 3; leaf.add(gl);
      pivot.position.set(hx, 0, hz); leaf.position.set(-hx, 0, -hz); pivot.add(leaf); scene.add(pivot);
      doors[q.id] = { id: q.id, pivot: pivot, open: 0, goal: 0, x: hx, y: (C.door[2] + C.door[3]) / 2, z: hz + C.hinge[0] - C.door[0], w: C.door[1] - C.door[0], h: C.door[3] - C.door[2], zc: q.z };
    });

    // 문밖 복도: 1인칭으로 볼 때만 보인다. 바닥 돌무늬와 형광등, 맞은편의 흰색·파란색 사물함
    var hall = new THREE.Group(), HX = ROOM.x1 + 0.15, HW2 = 2.7, HZ = HD + 1.6; hall.visible = false; scene.add(hall);
    (function () {
      function plane(w, h, m, x, y, z, rx, ry) { var q = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); q.position.set(x, y, z); q.rotation.set(rx || 0, ry || 0, 0, 'YXZ'); hall.add(q); return q; }
      function shade(w, h, draw) { return flat({ map: canvasTex(THREE, w, h, draw) }); }
      var len = HZ * 2, ft = tex.floor.clone(); ft.repeat.set(HW2 / 1.8, len / 1.8); ft.needsUpdate = true; loader.load(K.tex.floor, function (t) { ft.image = t.image; ft.needsUpdate = true; });
      plane(HW2, len, flat({ map: ft, color: 0xDAD8D2 }), HX + HW2 / 2, -0.004, 0, -Math.PI / 2);
      // 바닥에 비친 형광등과 벽 쪽 그늘
      var gl = shade(128, 1024, function (g, w, h) { var a = g.createLinearGradient(0, 0, w, 0); a.addColorStop(0, 'rgba(40,38,36,.34)'); a.addColorStop(0.2, 'rgba(40,38,36,0)'); a.addColorStop(0.72, 'rgba(40,38,36,0)'); a.addColorStop(1, 'rgba(40,38,36,.42)'); g.fillStyle = a; g.fillRect(0, 0, w, h); g.filter = 'blur(12px)'; g.fillStyle = 'rgba(255,255,252,.62)'; for (var i = 0; i < 5; i++) g.fillRect(w * 0.34, h * (0.08 + i * 0.2), w * 0.24, h * 0.07); });
      gl.transparent = true; gl.depthWrite = false; plane(HW2, len, gl, HX + HW2 / 2, 0.001, 0, -Math.PI / 2);
      plane(HW2, len, shade(256, 1024, function (g, w, h) { g.fillStyle = '#DEDCD6'; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(90,88,84,.35)'; for (var i = 0; i < 9000; i++) g.fillRect(Math.random() * w, Math.random() * h, 1.6, 1.6); g.strokeStyle = 'rgba(120,116,110,.5)'; g.lineWidth = 1.5; for (i = 0; i <= 24; i++) { g.beginPath(); g.moveTo(0, i * h / 24); g.lineTo(w, i * h / 24); g.stroke(); } for (i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * w / 4, 0); g.lineTo(i * w / 4, h); g.stroke(); } g.fillStyle = '#fff'; for (i = 0; i < 5; i++) g.fillRect(w * 0.36, h * (0.08 + i * 0.2), w * 0.26, h * 0.07); }), HX + HW2 / 2, 2.72, 0, Math.PI / 2);
      plane(len, 2.72, shade(1024, 256, function (g, w, h) { var a = g.createLinearGradient(0, 0, 0, h); a.addColorStop(0, '#E9E7E1'); a.addColorStop(0.7, '#DEDBD4'); a.addColorStop(1, '#C6C2BA'); g.fillStyle = a; g.fillRect(0, 0, w, h); g.fillStyle = '#74767A'; g.fillRect(0, h - 11, w, 11); }), HX + HW2, 1.36, 0, 0, -Math.PI / 2);
      [-1, 1].forEach(function (s) { plane(HW2, 2.72, flat({ color: 0xC9C6BF }), HX + HW2 / 2, 1.36, s * HZ, 0, s > 0 ? Math.PI : 0); });
      // 사물함: 위는 흰색, 아래는 파란색, 칸마다 둥근 노란 자물쇠
      var lk = canvasTex(THREE, 1024, 768, function (g, w, h) {
        for (var i = 0; i < 6; i++) for (var j = 0; j < 2; j++) {
          var x = i * w / 6, y = j * h / 2, a = g.createLinearGradient(x, y, x + w / 6, y + h / 2); a.addColorStop(0, j ? '#7D99D8' : '#F1F1EF'); a.addColorStop(1, j ? '#6684C8' : '#DEDEDB'); g.fillStyle = a; g.fillRect(x, y, w / 6, h / 2);
          g.strokeStyle = 'rgba(60,64,72,.55)'; g.lineWidth = 3; g.strokeRect(x + 1.5, y + 1.5, w / 6 - 3, h / 2 - 3); g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 2; g.beginPath(); g.moveTo(x + 6, y + h / 2 - 8); g.lineTo(x + 6, y + 6); g.lineTo(x + w / 6 - 8, y + 6); g.stroke();
          var cx = x + w / 6 * 0.82, cy = y + h / 2 * (j ? 0.17 : 0.80); g.fillStyle = '#D9C64A'; g.beginPath(); g.ellipse(cx, cy, 15, 22, 0, 0, 7); g.fill(); g.fillStyle = '#2B2D31'; g.beginPath(); g.arc(cx, cy, 9, 0, 7); g.fill(); g.fillStyle = '#E9E9E6'; g.beginPath(); g.arc(cx, cy, 3.5, 0, 7); g.fill();
        } });
      lk.wrapS = THREE.RepeatWrapping; lk.repeat.set(4, 1); var LD = 0.48, LH = 1.72, LL = 8.4, front = flat({ map: lk, color: 0xEDECE8 }), side = flat({ color: 0xD9D8D3 }), topm = flat({ color: 0xEFEEEA }), bx = HX + HW2 - LD / 2 - 0.02;
      var box = new THREE.Mesh(new THREE.BoxGeometry(LD, LH, LL), [side, front, topm, side, side, side]); box.position.set(bx, 0.06 + LH / 2, 0.6); hall.add(box);
      plane(LL, 0.07, flat({ color: 0x4A4C50 }), bx - LD / 2 + 0.02, 0.035, 0.6, 0, -Math.PI / 2);
      var sh2 = shade(64, 64, function (g, w, h) { var a = g.createLinearGradient(0, 0, w, 0); a.addColorStop(0, 'rgba(30,28,26,0)'); a.addColorStop(1, 'rgba(30,28,26,.5)'); g.fillStyle = a; g.fillRect(0, 0, w, h); }); sh2.transparent = true; sh2.depthWrite = false; plane(0.5, LL, sh2, bx - LD / 2 - 0.25, 0.003, 0.6, -Math.PI / 2);
    })();

    // 받침대와 그 아래 그림자
    var base = new THREE.Group(), xmas = DATA.theme === 'christmas';
    var bm = new THREE.Mesh(new THREE.BoxGeometry(W + 0.95, 0.34, D + 0.95), new THREE.MeshStandardMaterial({ color: 0x8A6A4C, roughness: 0.6 })); bm.position.y = -0.2; base.add(bm);
    var rim = new THREE.Mesh(new THREE.BoxGeometry(W + 0.85, 0.05, D + 0.85), new THREE.MeshStandardMaterial({ color: xmas ? 0xF6F8FB : 0xD8D2C6, roughness: 0.95 })); rim.position.y = -0.032; base.add(rim);
    var sh = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.7, D * 1.7), flat({ transparent: true, depthWrite: false, map: canvasTex(THREE, 256, 256, function (g, w, h) {
      g.filter = 'blur(14px)'; g.fillStyle = 'rgba(74,52,36,0.55)'; g.fillRect(w * 0.2, h * 0.2, w * 0.6, h * 0.6); }) }));
    sh.rotation.x = -Math.PI / 2; sh.position.y = -0.42; base.add(sh); scene.add(base);

    // 칠판 글씨 (분필 느낌) 와 TV 화면. 칠판에 전시물이 붙으면 글씨는 빼고 행사 이름을 TV 에 띄운다
    var SHOW = (DATA.zones || []).some(function (z) { return z.kind === 'wall' && z.side === 'front'; });
    var chalk = SHOW ? null : canvasTex(THREE, 1536, 360, function (g, w, h) {
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = 'rgba(250,248,238,0.93)'; g.font = '400 118px Jua, Pretendard, "Malgun Gothic", sans-serif'; g.fillText(DATA.event.title, w / 2, 135);
      g.fillStyle = 'rgba(255,214,150,0.92)'; g.font = '400 76px Jua, Pretendard, "Malgun Gothic", sans-serif'; g.fillText(DATA.event.clubEn + ' 부스 안내', w / 2, 258);
      g.globalCompositeOperation = 'destination-out';
      for (var i = 0; i < 5200; i++) { g.fillStyle = 'rgba(0,0,0,' + (Math.random() * 0.4).toFixed(2) + ')'; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 1.6); }
    });
    if (chalk) { var ch = new THREE.Mesh(new THREE.PlaneGeometry(4.0, 4.0 * 360 / 1536), flat({ map: chalk, transparent: true, depthWrite: false })); ch.position.set(0, 1.645, ROOM.z0 + 0.056); walls.front.g.add(ch); }
    var logoImg = new Image(), tvTex = canvasTex(THREE, 1024, 576, drawTv);
    function drawTv(g, w, h) {
      var bg = g.createLinearGradient(0, 0, w, h); bg.addColorStop(0, '#16213A'); bg.addColorStop(1, '#2C3E63'); g.fillStyle = bg; g.fillRect(0, 0, w, h);
      g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillStyle = '#FFFFFF'; g.font = '400 92px Jua, Pretendard, sans-serif'; g.fillText(DATA.event.clubEn, 452, 240);
      g.fillStyle = '#FFC98A'; g.font = '600 40px Pretendard, "Malgun Gothic", sans-serif'; g.fillText('부스에 오신 걸 환영해요', 456, 330);
      if (SHOW) { g.fillStyle = '#A9BCE0'; g.font = '600 34px Pretendard, "Malgun Gothic", sans-serif'; g.fillText(DATA.event.title, 456, 396); }
      if (logoImg.complete && logoImg.naturalWidth) g.drawImage(logoImg, 90, 128, 320, 320);
    }
    if (root.CODEON_LOGO) { logoImg.onload = function () { var c = tvTex.image; drawTv(c.getContext('2d'), c.width, c.height); tvTex.needsUpdate = true; }; logoImg.src = root.CODEON_LOGO; }
    var PROP = {}; (DATA.props || []).forEach(function (q) { PROP[q.id] = q; });
    var tv = new THREE.Mesh(new THREE.PlaneGeometry(1.63, 0.915), flat({ map: tvTex })), a = PROP.tv.angle * Math.PI / 180;
    tv.position.set(PROP.tv.x + Math.sin(a) * 0.037, PROP.tv.y, PROP.tv.z + Math.cos(a) * 0.037); tv.rotation.y = a; walls.front.g.add(tv);

    // 노트북 화면: 구역 색으로 강조한 프로그램 화면
    var screenTex = {};
    function screenFor(css) {
      if (screenTex[css]) return screenTex[css];
      return (screenTex[css] = flat({ map: canvasTex(THREE, 512, 320, function (g, w, h) {
        g.fillStyle = '#F5F7FA'; g.fillRect(0, 0, w, h); g.fillStyle = css; g.fillRect(0, 0, w, 40); g.fillStyle = '#fff'; [18, 40, 62].forEach(function (x) { g.beginPath(); g.arc(x, 20, 7, 0, 7); g.fill(); });
        g.fillStyle = '#20283A'; g.fillRect(0, 40, 300, h - 40);
        var cs = ['#8FC7FF', '#FFC98A', '#B7E3A8', '#E7B0E8', '#C9D2E3'], s = 7;
        for (var y = 60; y < h - 14; y += 19) { var x = 16 + ((s = (s * 31 + 7) % 97) % 4) * 18; for (var j = 0; j < 3 && x < 270; j++) { s = (s * 31 + 7) % 97; var l = 22 + s; g.fillStyle = cs[s % 5]; g.fillRect(x, y, Math.min(l, 280 - x), 8); x += l + 9; } }
        g.fillStyle = css; g.globalAlpha = 0.85; [70, 120, 92, 150].forEach(function (v, i) { g.fillRect(322 + i * 44, 210 - v * 0.8, 30, v * 0.8); }); g.globalAlpha = 1; g.fillStyle = '#C3CBD8'; for (y = 232; y < 300; y += 18) g.fillRect(322, y, 168 - (y % 5) * 14, 7);
      }) }));
    }
    function addScreen(group, x, y, z, yaw, css) {
      var h = new THREE.Group(); h.position.set(x, y, z); h.rotation.y = yaw; group.add(h);
      var m = new THREE.Mesh(new THREE.PlaneGeometry(0.325, 0.205), screenFor(css)); m.position.set(0, 0.1275, -0.1265); m.rotation.x = -16 * Math.PI / 180; h.add(m);
    }
    addScreen(groups.teacher, PROP.teacher.x, 0.86, PROP.teacher.z - 0.02, Math.PI, '#3F7FCB');
// 촬영 태블릿의 화면: 네 컷 사진을 찍는 중 (미리보기, 카운트다운, 찍은 컷, 셔터)
    var tab = new THREE.Mesh(new THREE.PlaneGeometry(0.2075, 0.2935), flat({ map: canvasTex(THREE, 724, 1024, function (g, w, h) {
      function rr(x, y, ww, hh, r) { round(g, x, y, ww, hh, r); }
      function view(x, y, ww, hh, r, pose, soft) { sampleView(g, x, y, ww, hh, r, pose, soft); }
      g.fillStyle = '#14171C'; g.fillRect(0, 0, w, h); g.textBaseline = 'middle'; g.fillStyle = '#C9CED6'; g.font = '600 20px Pretendard, sans-serif'; g.textAlign = 'left'; g.fillText('10:42', 34, 30); g.textAlign = 'right'; g.fillText('87%', w - 34, 30);
      g.textAlign = 'center'; g.fillStyle = '#fff'; g.font = '400 42px Jua, Pretendard, sans-serif'; g.fillText('네 컷 사진', w / 2, 78);
      view(32, 122, w - 64, 566, 26, 0, 1.6);
      g.strokeStyle = 'rgba(255,255,255,.38)'; g.lineWidth = 1.5; [1, 2].forEach(function (i) { g.beginPath(); g.moveTo(32 + i * (w - 64) / 3, 122); g.lineTo(32 + i * (w - 64) / 3, 688); g.moveTo(32, 122 + i * 566 / 3); g.lineTo(w - 32, 122 + i * 566 / 3); g.stroke(); });
      g.fillStyle = 'rgba(16,18,24,.52)'; g.beginPath(); g.arc(w / 2, 186, 42, 0, 7); g.fill(); g.strokeStyle = '#F2811D'; g.lineWidth = 7; g.beginPath(); g.arc(w / 2, 186, 42, -Math.PI / 2, Math.PI * 0.75); g.stroke(); g.fillStyle = '#fff'; g.font = '400 50px Jua, Pretendard, sans-serif'; g.fillText('3', w / 2, 190);
      [0, 1, 2, 3].forEach(function (i) { var x = 32 + i * 167.5; if (i < 2) view(x, 712, 157, 112, 12, i + 1, 2.4); else { rr(x, 712, 157, 112, 12); g.fillStyle = '#242931'; g.fill(); g.fillStyle = i === 2 ? '#F2811D' : '#5A626E'; g.font = '400 40px Jua, Pretendard, sans-serif'; g.fillText(String(i + 1), x + 78, 770); } if (i === 2) { rr(x, 712, 157, 112, 12); g.strokeStyle = '#F2811D'; g.lineWidth = 5; g.stroke(); } });
      g.strokeStyle = '#fff'; g.lineWidth = 7; g.beginPath(); g.arc(w / 2, 920, 58, 0, 7); g.stroke(); g.fillStyle = '#F2811D'; g.beginPath(); g.arc(w / 2, 920, 46, 0, 7); g.fill();
      g.fillStyle = '#C9CED6'; g.font = '600 24px Pretendard, sans-serif'; g.fillText('3번째 컷', w / 2 - 210, 920); g.fillText('다시 찍기', w / 2 + 210, 920); }) }));
    tab.position.set(PROP.tablet.x, 1.38 + 0.0052 * 0.139, PROP.tablet.z + 0.062 + 0.0052 * 0.990); tab.rotation.x = -8 * Math.PI / 180; groups['photo-stand'].add(tab);

    return {
      // 그 위치의 책상이 교실을 만들 때 몇 번이었는지 (모형의 이름과 노트북 각도가 이 번호로 되어 있다)
      madeAs: function (x, z) { var f = JSON.parse(K.sig).filter(function (d) { return d[1] === x && d[2] === z; })[0]; return f ? f[0] : 0; },
      groups: groups, addScreen: addScreen, doors: doors, hall: hall,
      tick: function (cam) { Object.keys(walls).forEach(function (k) { var w = walls[k], out = w.out(cam); w.g.visible = !out; }); }
    };
  }

  /* ---------- 사람 모형 ---------- */
  function people(o) {
    var THREE = o.THREE, geo = {};
    ['stand', 'sit'].forEach(function (pose) {
      geo[pose] = {};
      Object.keys(root.CODEON_PEOPLE[pose]).forEach(function (k) {
        var d = root.CODEON_PEOPLE[pose][k], q = new Int16Array(bytes(d.p).buffer), n = q.length / 3, p = new Float32Array(q.length), c = new Float32Array(q.length), ao = bytes(d.a), nr = new Float32Array(q.length), nb = new Int8Array(bytes(d.n).buffer);
        for (var i = 0; i < q.length; i++) { p[i] = q[i] / 10000; nr[i] = nb[i] / 127; }
        for (i = 0; i < n; i++) c[i * 3] = c[i * 3 + 1] = c[i * 3 + 2] = ao[i] / 255;
        var g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nr, 3)); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(bytes(d.i).buffer), 1));
        geo[pose][k] = g;
      });
    });
    // 얼굴: 눈, 눈썹, 옅은 미소. 1인칭으로 가까이 갔을 때 마네킹처럼 보이지 않게 한다.
    function faceGeometry(dy, lean) {
      var P = [], N = [], C = [], I = [], c = new THREE.Color();
      function put(g, color, x, y, z, rx) {
        g.rotateX(rx || 0); g.translate(x, y + dy, z + lean); var n = P.length / 3, p = g.attributes.position, m = g.attributes.normal, i; c.set(color);
        for (i = 0; i < p.count; i++) { P.push(p.getX(i), p.getY(i), p.getZ(i)); N.push(m.getX(i), m.getY(i), m.getZ(i)); C.push(c.r, c.g, c.b); }
        for (i = 0; i < g.index.count; i++) I.push(g.index.getX(i) + n);
      }
      [-1, 1].forEach(function (s) {
        var w = new THREE.SphereGeometry(1, 10, 8); w.scale(0.0125, 0.0088, 0.004); put(w, 0xF6F1EC, s * 0.031, 1.581, 0.0915);
        var e = new THREE.SphereGeometry(1, 10, 8); e.scale(0.0078, 0.0086, 0.0042); put(e, 0x241A16, s * 0.0305, 1.581, 0.0938);
        var b = new THREE.BoxGeometry(0.026, 0.0042, 0.005); b.rotateZ(s * -0.05); put(b, 0x2A201C, s * 0.032, 1.6035, 0.0882, -0.15);
      });
      var t = new THREE.TorusGeometry(0.024, 0.0026, 5, 12, Math.PI * 0.5), tp = t.attributes.position; t.rotateZ(Math.PI * 1.25);
      for (var i = 0; i < tp.count; i++) tp.setZ(i, tp.getZ(i) - tp.getX(i) * tp.getX(i) * 9);   // 입꼬리가 얼굴 곡면을 따라가게
      put(t, 0xA35B50, 0, 1.5475, 0.1055, 0.1);
      var g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I);
      return g;
    }
    // 산타 모자: 머리 둘레에 맞춘 털 챙, 옆으로 접혀 늘어지는 천, 끝의 방울. 고개와 함께 돌도록 머리와 같은 좌표에 만든다.
    function hatGeometry(dy, lean) {
      var P = [], C = [], I = [], red = new THREE.Color(0xB3221F), dark = new THREE.Color(0x7E1416), white = new THREE.Color(0xF3EFE8), shade = new THREE.Color(0xC9C2B8), c = new THREE.Color();
      function noise(a, b) { var s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); }
      function grid(rows, cols, at) {     // 고리를 이어 붙인 면. at(i, j) 는 [x, y, z, 색 섞기 0~1, 털인지]
        var b = P.length / 3, i, j;
        for (i = 0; i <= rows; i++) for (j = 0; j <= cols; j++) { var q = at(i / rows, (j % cols) / cols); P.push(q[0], q[1] + dy, q[2] + lean); c.copy(q[4] ? shade : dark).lerp(q[4] ? white : red, q[3]); C.push(c.r, c.g, c.b); }
        for (i = 0; i < rows; i++) for (j = 0; j < cols; j++) { var k = b + i * (cols + 1) + j; I.push(k, k + cols + 1, k + 1, k + 1, k + cols + 1, k + cols + 2); }
      }
      // 챙이 놓이는 기울어진 타원: 이마 쪽이 조금 높고 뒤통수 쪽이 낮다
      function brim(a, out, up) { var x = Math.sin(a) * (0.096 + out), z = Math.cos(a) * (0.109 + out) - 0.008; return [x, 1.645 + 0.16 * (z + 0.008) + up, z]; }
      grid(12, 64, function (u, v) {
        var a = v * Math.PI * 2, t = u * Math.PI * 2, n = noise(Math.round(v * 64), Math.round((u % 1) * 12)), r = 0.0205 + 0.0042 * (n - 0.5) + 0.0016 * Math.sin(a * 9);
        var p = brim(a, Math.cos(t) * r * 0.82, Math.sin(t) * r * 1.12); return [p[0], p[1], p[2], 0.45 + 0.55 * Math.max(0, 0.45 + 0.55 * Math.sin(t)) + (n - 0.5) * 0.18, 1];
      });
      // 천: 머리 위로 올라갔다가 오른쪽 뒤로 접혀 내려온다
      var line = new THREE.CatmullRomCurve3([[0, 1.655, -0.008], [0.004, 1.705, -0.010], [0.018, 1.744, -0.020], [0.052, 1.770, -0.036], [0.096, 1.758, -0.050], [0.126, 1.718, -0.058], [0.136, 1.672, -0.060]].map(function (q) { return new THREE.Vector3(q[0], q[1], q[2]); }));
      var T = new THREE.Vector3(), O = new THREE.Vector3(), A = new THREE.Vector3(), B = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1);
      grid(30, 32, function (u, v) {
        var a = v * Math.PI * 2; line.getPoint(u, O); line.getTangent(u, T);
        A.crossVectors(T, Z).normalize(); B.crossVectors(A, T).normalize();                     // A 는 옆, B 는 앞쪽
        var body = Math.pow(1 - u, 0.72), rx = 0.013 + 0.083 * body + 0.010 * Math.max(0, 1 - u * 2.6), rz = 0.013 + 0.096 * body + 0.010 * Math.max(0, 1 - u * 2.6), fold = 1 + 0.045 * Math.sin(u * 21 + Math.cos(a) * 1.4) * Math.min(1, u * 5) * (1 - u * 0.5) + 0.03 * Math.sin(a * 3 + u * 9) * (1 - u);
        var x = O.x + (A.x * Math.sin(a) * rx + B.x * Math.cos(a) * rz) * fold, y = O.y + (A.y * Math.sin(a) * rx + B.y * Math.cos(a) * rz) * fold, z = O.z + (A.z * Math.sin(a) * rx + B.z * Math.cos(a) * rz) * fold;
        return [x, y, z, 0.72 + 0.28 * Math.sin(u * 21 + Math.cos(a) * 1.4), 0];
      });
      grid(12, 20, function (u, v) { var a = v * Math.PI * 2, t = u * Math.PI, n = noise(Math.round(v * 20), Math.round(u * 12) + 40), r = 0.026 + 0.003 * (n - 0.5); return [0.138 + Math.sin(t) * Math.sin(a) * r, 1.652 + Math.cos(t) * r, -0.061 + Math.sin(t) * Math.cos(a) * r, 0.55 + 0.45 * Math.cos(t) + (n - 0.5) * 0.18, 1]; });
      var g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I); g.computeVertexNormals();
      return g;
    }
    geo.stand.hat = hatGeometry(0, 0); geo.sit.hat = hatGeometry(-0.375, 0.042);
    geo.stand.face = faceGeometry(0, 0); geo.sit.face = faceGeometry(-0.375, 0.042);
    var SKIN = [0xE7B793, 0xDDAA86, 0xEFC3A2, 0xD39F7C], HAIR = [0x231C1A, 0x2E2420, 0x3A2C25, 0x1B1818], PANTS = [0x23262E, 0x2B3040, 0x3B3E44, 0x54504A, 0x1F2126], SHOE = [0xD9D7D2, 0x2A2B2E, 0xB9B4AA],
      TOP = [0x2B3852, 0x35383E, 0x8D9298, 0xD6D2C8, 0x7C3A40, 0x45614F, 0xB49C78, 0x6B8AA8, 0x24262B, 0x9C6B4E];
    function std(color) { return new THREE.MeshStandardMaterial({ color: color, vertexColors: true, roughness: 0.86, transparent: true }); }
    function pick(a, i) { return a[Math.abs(i * 7 + (i >> 2)) % a.length]; }

    /* 자리에 있는 부원은 걷지 않지만 살아 있는 것처럼 움직인다: 숨을 쉬고, 고개를 돌리고, 앉은 사람은 자판을 친다.
     * 형태는 그대로 두고, 그리는 순간에 점의 위치만 옮긴다. aHead = (고개 좌우, 고개 숙임, 사람마다 다른 수, 자판 치는 정도) */
    var TIME = { value: 0 }, STAND = { value: new THREE.Vector3(0, 0, 0) }, SIT = { value: new THREE.Vector3(0, -0.375, 0.042) }, figures = [];
    var LIVE = ['uniform vec4 aHead; uniform vec3 uFace; uniform float uT; uniform float uGive;',
      'vec3 turnHead(vec3 q, vec3 at, float k) { float w = smoothstep(1.425, 1.5, at.y - uFace.y); vec3 P = vec3(0., 1.47 + uFace.y, uFace.z - .012) * k; q -= P;',
      '  float a = aHead.x * w, c = cos(a), s = sin(a); q = vec3(q.x * c + q.z * s, q.y, q.z * c - q.x * s); a = aHead.y * w; c = cos(a); s = sin(a); return vec3(q.x, q.y * c - q.z * s, q.y * s + q.z * c) + P; }',
      'vec3 alive(vec3 q, vec3 at) { float y = at.y - uFace.y; q.z += .0038 * sin(uT * 1.55 + aHead.z * 40.) * smoothstep(1.02, 1.24, y) * (1. - smoothstep(1.3, 1.42, y)) * step(abs(at.x), .16);',
      '  q.y += aHead.w * .0065 * sin(uT * (8.5 + aHead.z * 3.) + at.x * 55. + aHead.z * 30.) * smoothstep(.30, .43, at.z);',
      '  float g = uGive * smoothstep(.13, .43, at.z) * smoothstep(-.05, -.12, at.x); q += vec3(.03, .14, .17) * g; return q; }'].join('\n') + '\n';
    // kind: top 숨쉬기와 소매 / skin 고개와 손 / head 머리카락과 얼굴
    function lively(mt, kind, o) {
      var turn = kind !== 'top', live = kind !== 'head';
      mt.onBeforeCompile = function (sh) {
        sh.uniforms.uT = TIME; sh.uniforms.uFace = o.face; sh.uniforms.aHead = o.head; sh.uniforms.uGive = o.give;
        sh.vertexShader = LIVE + sh.vertexShader.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + (turn ? 'objectNormal = turnHead(objectNormal, position, 0.);' : ''))
          .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (live ? 'transformed = alive(transformed, position);' : '') + (turn ? 'transformed = turnHead(transformed, position, 1.);' : ''));
      };
      mt.customProgramCacheKey = function () { return 'codeon-live-' + kind; };
      return mt;
    }
    // 매 장면: 고개를 천천히 움직이고, 화면을 내려다볼 때만 자판을 친다. 1인칭으로 걷는 사람이 가까이 오면 그쪽을 본다.
    var gp = new THREE.Vector3();
    function tick(t, viewer) {
      TIME.value = t;
      figures.forEach(function (f) {
        if (f.o.until) { var gv = performance.now() < f.o.until ? 1 : 0; f.o.give.value += (gv - f.o.give.value) * 0.12; if (!gv && f.o.give.value < 0.005) { f.o.give.value = 0; f.o.until = 0; } }
        var yaw = 0.3 * Math.sin(t * 0.29 + f.seed) * Math.sin(t * 0.11 + f.seed * 2), pitch = f.sit ? 0.2 + 0.1 * Math.sin(t * 0.21 + f.seed * 3) : 0.03 * Math.sin(t * 0.3 + f.seed);
        if (viewer && viewer.on) {
          f.g.getWorldPosition(gp); var dx = viewer.x - gp.x, dz = viewer.z - gp.z, d = Math.hypot(dx, dz);
          if (d < 2.6) { f.g.getWorldDirection(gp); var rel = Math.atan2(dx, dz) - Math.atan2(gp.x, gp.z); rel = Math.atan2(Math.sin(rel), Math.cos(rel)); var k = Math.min(1, (2.6 - d) / 0.8) * (Math.abs(rel) < 2 ? 1 : 0); yaw += (Math.max(-1.2, Math.min(1.2, rel)) - yaw) * k; pitch += (-0.04 - pitch) * k; }
        }
        f.head.x += (yaw - f.head.x) * 0.08; f.head.y += (pitch - f.head.y) * 0.08; if (f.sit) f.head.w += ((f.head.y > 0.12 ? 1 : 0) - f.head.w) * 0.1;
      });
    }

    // 자리에 있는 부원 한 명
    var seed = 3;
    function figure(color, pose) {
      var g = new THREE.Group(), i = seed++, G = geo[pose], top = new THREE.Color(color).lerp(new THREE.Color(0x5F6268), 0.36), long = i % 5 < 2;
      var o = { face: pose === 'sit' ? SIT : STAND, head: { value: new THREE.Vector4(0, 0, (i * 0.61803) % 1, pose === 'sit' ? 1 : 0) }, give: { value: 0 } };
      function add(k, c, x, y) { var kind = k === 'top' || k === 'skin' ? k : k === 'face' || k === 'hat' || /^hair/.test(k) ? 'head' : null, mt = std(c); if (kind) lively(mt, kind, o); var m = new THREE.Mesh(G[k], mt); m.material.transparent = false; m.castShadow = true; if (x) m.position.set(x, y, 0); g.add(m); return m; }
      add('top', top); add('skin', pick(SKIN, i)); add('face', 0xffffff).castShadow = false; add(long ? 'hairB' : 'hairA', pick(HAIR, i));
      var hip = pose === 'stand', legs = g.userData.legs = [];
      ['L', 'R'].forEach(function (s) { var x = hip ? (s === 'L' ? -0.082 : 0.082) : 0, y = hip ? 0.9 : 0; legs.push(add('leg' + s, pick(PANTS, i), x, y), add('shoe' + s, pick(SHOE, i), x, y)); });
      g.userData.headTop = pose === 'stand' ? 1.665 : 1.295; g.userData.wearHat = function () { return add('hat', 0xffffff); };
      g.userData.give = function (ms) { o.until = performance.now() + (ms || 1500); };                  // 앞으로 손 내밀기
      figures.push({ o: o, g: g, head: o.head.value, sit: pose === 'sit', seed: i * 2.399 });
      return g;
    }

    // 다리: 무릎에서 매끈하게 굽도록 고리를 촘촘히 쌓아 만든다. 원점은 엉덩이 관절이고, 발목은 y = -0.83 이다.
    function legGeometry(s) {
      // [높이, 반지름, 옆 반지름]. 맨 위는 윗옷 안에 들어가도록 옆을 좁힌다.
      var ring = [[0.06, 0.058, 0.048], [0, 0.064, 0.054], [-0.035, 0.069, 0.06], [-0.065, 0.078, 0.071], [-0.12, 0.085, 0.082], [-0.19, 0.081], [-0.27, 0.074], [-0.34, 0.068], [-0.385, 0.065], [-0.42, 0.0635], [-0.455, 0.062], [-0.5, 0.061], [-0.58, 0.0605], [-0.67, 0.057], [-0.76, 0.053], [-0.838, 0.054]], n = 14, p = [], c = [], ix = [];
      ring.forEach(function (r) {
        for (var i = 0; i < n; i++) {
          var a = i / n * Math.PI * 2, dn = -r[0] / 0.84, inner = Math.max(0, -Math.cos(a) * s);
          p.push(s * 0.016 * dn + Math.cos(a) * (r[2] || r[1]), r[0], (dn < 0.5 ? 0.024 * dn : 0.012 - 0.048 * (dn - 0.5)) + Math.sin(a) * r[1]);
          var o = 1 - 0.4 * Math.max(0, 1 + r[0] / 0.2) - 0.28 * inner * Math.max(0, 1 + r[0] / 0.6); c.push(o, o, o);
        }
      });
      for (var j = 0; j < ring.length - 1; j++) for (var i = 0; i < n; i++) { var q = j * n + i, w = j * n + (i + 1) % n; ix.push(q, w, q + n, w, w + n, q + n); }
      var g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setIndex(ix); g.computeVertexNormals();
      return g;
    }
    // 관절을 굽히는 셰이더. 각도는 사람마다 다르므로 인스턴스 속성으로 넘긴다. (계산은 crowd.js 의 pose)
    var TURN = 'vec3 rx(vec3 p, vec3 o, float a) { float c = cos(a), s = sin(a); p -= o; return vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c) + o; }\n';
    var BEND = {
      // aBend = (엉덩이, 무릎, 발목)
      leg: 'attribute vec3 aBend;\n' + TURN + 'vec3 bend(vec3 q, vec3 at, float k) { q = rx(q, vec3(0., -.42, .012) * k, aBend.y * smoothstep(-.345, -.495, at.y)); return rx(q, vec3(0.), aBend.x); }\n',
      shoe: 'attribute vec3 aBend;\n' + TURN + 'vec3 bend(vec3 q, vec3 at, float k) { q = rx(q, vec3(0., -.83, -.012) * k, aBend.z); q = rx(q, vec3(0., -.42, .012) * k, aBend.y); return rx(q, vec3(0.), aBend.x); }\n',
      // aBend = (왼 어깨, 오른 어깨, 왼 팔꿈치, 오른 팔꿈치). 팔의 중심선에서 떨어진 정도로 팔과 몸통을 가른다.
      arm: 'attribute vec4 aBend;\n' + TURN + ['vec3 bend(vec3 q, vec3 at, float k) {',
        '  float x = abs(at.x), ax = at.y > 1.1 ? mix(.245, .188, clamp((at.y - 1.1) / .25, 0., 1.)) : mix(.268, .245, clamp((at.y - .875) / .225, 0., 1.));',
        '  float w = smoothstep(ax - .06, ax - .032, x) * (1. - smoothstep(1.34, 1.43, at.y)); vec2 g = at.x < 0. ? aBend.xz : aBend.yw;',
        '  q = rx(q, vec3(0., 1.1, -.025) * k, g.y * w * smoothstep(1.15, 1.05, at.y)); return rx(q, vec3(0., 1.35, 0.) * k, g.x * w); }\n'].join('\n')
    };
    function jointed(mt, kind) {
      mt.onBeforeCompile = function (sh) {
        sh.vertexShader = BEND[kind] + sh.vertexShader.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal = bend(objectNormal, position, 0.);').replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = bend(transformed, position, 1.);');
      };
      mt.customProgramCacheKey = function () { return 'codeon-' + kind; };
      return mt;
    }

    // 걸어 다니는 방문자들: 부위별로 한 번에 그려서 80명이어도 가볍다. topColor 를 주면 모두 그 색 옷을 입는다.
    function crowd(max, scene, topColor) {
      var parts = ['top', 'skin', 'face', 'hairA', 'hairB', 'legL', 'legR', 'shoeL', 'shoeR'], meshes = {}, mats = [], bends = {}, col = new THREE.Color();
      var B = new THREE.Matrix4(), U = new THREE.Matrix4(), M = new THREE.Matrix4(), T = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), zero = new THREE.Matrix4().makeScale(0.00001, 0.00001, 0.00001), o = {};
      parts.forEach(function (k) {
        var kind = /^leg/.test(k) ? 'leg' : /^shoe/.test(k) ? 'shoe' : /^(hair|face)/.test(k) ? null : 'arm';
        var g = kind === 'leg' ? legGeometry(k === 'legL' ? -1 : 1) : geo.stand[k].clone(), mt = std(0xffffff); mats.push(mt);
        if (kind) { bends[k] = new THREE.InstancedBufferAttribute(new Float32Array(max * (kind === 'arm' ? 4 : 3)), kind === 'arm' ? 4 : 3); bends[k].setUsage(THREE.DynamicDrawUsage); g.setAttribute('aBend', bends[k]); jointed(mt, kind); }
        var m = meshes[k] = new THREE.InstancedMesh(g, mt, max); m.frustumCulled = false; m.castShadow = true; m.count = 0; scene.add(m);
        if (kind) m.customDepthMaterial = jointed(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), kind);   // 그림자도 같은 자세로
        for (var i = 0; i < max; i++) m.setColorAt(i, col.set(k === 'face' ? 0xffffff : k === 'top' ? topColor || TOP[(i * 3 + (i >> 1)) % TOP.length] : k === 'skin' ? pick(SKIN, i) : /^hair/.test(k) ? pick(HAIR, i) : /^leg/.test(k) ? pick(PANTS, i) : pick(SHOE, i)));
      });
      // 입구에서 받은 도장판을 왼손에 들고 다닌다
      var cg = new THREE.BoxGeometry(0.150, 0.0016, 0.098), ct = canvasTex(THREE, 192, 124, function (g, w, h) { g.fillStyle = '#EEF0F2'; g.fillRect(0, 0, w, h); g.strokeStyle = '#23262C'; g.lineWidth = 3; g.strokeRect(2, 2, w - 4, h - 4); g.fillStyle = '#23262C'; g.fillRect(28, 9, 130, 8); g.fillRect(2, 34, w - 4, 2); g.lineWidth = 2; g.setLineDash([3, 3]); [[38, 62], [98, 62], [38, 100], [98, 100]].forEach(function (p) { g.beginPath(); g.arc(p[0], p[1], 16, 0, 7); g.stroke(); }); g.fillStyle = '#E07A2C'; g.beginPath(); g.arc(158, 66, 17, 0, 7); g.fill(); });
      var card = meshes.card = new THREE.InstancedMesh(cg, new THREE.MeshStandardMaterial({ map: ct, roughness: 0.8, transparent: true }), max); card.frustumCulled = false; card.count = 0; card.castShadow = true; scene.add(card); parts.push('card'); mats.push(card.material);
      var H = new THREE.Matrix4(), hp = new THREE.Vector3(), hq = new THREE.Quaternion(), he = new THREE.Euler();
      function around(p, y, z, a) { var c = Math.cos(a), s = Math.sin(a), Y = p.y - y, Z = p.z - z; p.y = y + Y * c - Z * s; p.z = z + Y * s + Z * c; }
      return {
        count: function (n) { parts.forEach(function (k) { meshes[k].count = n; }); },
        // a: crowd.js 의 사람 한 명 (x, z, yaw, phase, amp, v, L, size, show, thin, out)
        set: function (i, a, time) {
          if (a.out) { parts.forEach(function (k) { meshes[k].setMatrixAt(i, zero); }); return; }
          root.CODEON_CROWD.pose(a, time, o);
          var k = a.size * (a.show === undefined ? 1 : Math.max(0.001, a.show)), long = i % 5 < 2;
          B.compose(v.set(a.x, 0, a.z), q.setFromEuler(e.set(0, a.yaw, 0)), s.setScalar(k));
          // 윗몸은 엉덩이를 축으로 살짝 비틀고 기울인다. 좁은 틈을 지날 때는 어깨를 옆으로 돌린다.
          T.makeTranslation(0, -0.9, 0); U.compose(v.set(o.sway, 0.9 + o.y, 0), q.setFromEuler(e.set(o.lean, o.twist + (a.thin || 0) * 0.85, o.roll, 'YXZ')), one).multiply(T).premultiply(B); e.order = 'XYZ';
          meshes.top.setMatrixAt(i, U); meshes.skin.setMatrixAt(i, U); meshes.face.setMatrixAt(i, U); meshes.hairA.setMatrixAt(i, long ? zero : U); meshes.hairB.setMatrixAt(i, long ? U : zero);
          if (a.card && !(a.sitK > 0.02)) {
            hp.set(-0.262, 0.79, 0.075); around(hp, 1.1, -0.025, o.elbL); around(hp, 1.35, 0, o.armL); hp.x -= 0.006; hp.y -= 0.052; hp.z += 0.018;
            card.setMatrixAt(i, H.compose(hp, hq.setFromEuler(he.set(-0.30 + o.armL + o.elbL * 0.5, 0, Math.PI / 2 - 0.10, 'XYZ')), one).premultiply(U));
          } else card.setMatrixAt(i, zero);
          bends.top.setXYZW(i, o.armL, o.armR, o.elbL, o.elbR); bends.skin.setXYZW(i, o.armL, o.armR, o.elbL, o.elbR);
          ['L', 'R'].forEach(function (d) {
            M.makeTranslation((d === 'L' ? -0.082 : 0.082) + o.sway * 0.7, 0.9 + o.y, 0).premultiply(B);
            ['leg' + d, 'shoe' + d].forEach(function (n) { meshes[n].setMatrixAt(i, M); bends[n].setXYZ(i, o['hip' + d], o['knee' + d], o['foot' + d]); });
          });
        },
        flush: function (opacity) {
          var solid = opacity > 0.97;
          parts.forEach(function (k, j) { var m = meshes[k], mt = mats[j]; m.instanceMatrix.needsUpdate = true; if (bends[k]) bends[k].needsUpdate = true; mt.opacity = opacity; mt.depthWrite = opacity > 0.5; m.castShadow = k !== 'face' && opacity > 0.6; if (mt.transparent === solid) { mt.transparent = !solid; mt.needsUpdate = true; } });
        }
      };
    }
    return { figure: figure, crowd: crowd, tick: tick, figures: figures };
  }

  root.CODEON_REAL = { useNeutralTone: useNeutralTone, match: match, build: build, people: people, sampleView: sampleView };
})(typeof self !== 'undefined' ? self : this);
