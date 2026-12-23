/*
 * fox.js — 여우 마스코트 (three.js)
 * ------------------------------------------------------------
 * 동아리 로고의 여우를 입체로 만든 것입니다. 형태는 js/fox-data.js 에 있고, 색과 털은 여기의 셰이더가 그립니다.
 * 평소: 교탁의 노트북으로 코딩한다. 가끔 고개를 들어 웃고, 귀를 쫑긋하고, 꼬리를 흔든다.
 * 한 번 누르면: 폴짝 뛰며 손을 흔든다 (hello).
 * 숨은 기능 (rage): 멈칫 → 교탁 밑으로 쏙 숨는다 → 커다랗게 솟아올라 교탁을 쾅 짚고 노려본다 → 하품이 터진다 → 피곤한 눈으로 다시 일하러 간다.
 */
(function (root) {
  'use strict';
  function bytes(b64) { var s = atob(b64), n = s.length, a = new Uint8Array(n); for (var i = 0; i < n; i++) a[i] = s.charCodeAt(i); return a; }
  var SHELLS = 11, BASE = 1.12;          // 털 겹 수, 기본 크기
  var PART = { head: 0, jaw: 1, body: 2, tail: 3, earL: 4, earR: 4, armL: 5, armR: 5 };

  var COMMON = [
    'uniform float uT, uPuff, uFur, uHat; uniform int uPart; varying vec3 vP; varying vec3 vRN; varying vec3 vA; varying float vL;'].join('\n') + '\n';
  var NOISE = [
    'uniform vec3 uOrange, uDeep, uCream, uBrown, uInner, uWhite, uRed;',
    'float h3(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }',
    'float vn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);',
    '  return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y), mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }',
    // 부위마다 어디가 크림색이고 어디가 갈색인지 (털 결을 따라 경계가 삐죽삐죽하다)
    'vec3 foxColor(vec3 p, vec3 a) {',
    '  if (uPart == 6) return uWhite; if (uPart == 7) return uRed * (.86 + .28 * vn(p * 420.)) * (.90 + .20 * vn(p * vec3(30., 9., 30.)));',
    '  float n = vn(p * vec3(120., 60., 120.)) - .5, back = smoothstep(.04, -.12, p.z); vec3 c = mix(uOrange, uDeep, .55 * back + .25 * vn(p * 14.));',
    '  if (uPart == 0) { vec3 q = p - vec3(0., 1.06, 0.); float x = abs(q.x);',
    '    float yb = x < .03 ? mix(-.046, -.030, x / .03) : x < .105 ? mix(-.030, -.016, (x - .03) / .075) : mix(-.016, -.082, (x - .105) / .165); yb -= .07 * smoothstep(.05, -.07, q.z);',
    '    c = mix(c, uCream, smoothstep(-.004, .004, yb + n * .026 - q.y) * mix(1., smoothstep(-.015, .015, q.z + n * .05), smoothstep(-.085, -.105, q.y))); }',
    '  else if (uPart == 1) c = uCream;',
    '  else if (uPart == 2) { float e = pow(p.x / .118, 2.) + pow((p.y - .60) / .30, 2.); c = mix(c, uCream, smoothstep(1.06, .94, e + n * .5) * smoothstep(-.01, .03, p.z)); c = mix(c, uBrown, smoothstep(.125, .095, p.y + n * .05)); }',
    '  else if (uPart == 3) c = mix(c, uCream, smoothstep(.605, .625, a.y + (vn(p * vec3(60., 16., 60.)) - .5) * .115 + n * .03));',
    '  else if (uPart == 4) { c = mix(c, uInner, a.y); c = mix(c, uBrown, smoothstep(.60, .68, (p.y - 1.195) / .267 + n * .16) * (1. - .85 * a.y)); }',
    '  else c = mix(c, uBrown, smoothstep(.255, .285, p.z + n * .06));',
    '  return c; }'].join('\n') + '\n';

  function create(THREE, opt) {
    opt = opt || {};
    var D = root.CODEON_FOX_DATA, U = { uT: { value: 0 }, uPuff: { value: 0 }, uFur: { value: 0.88 }, uHat: { value: opt.hat ? 1 : 0 }, uWhite: { value: new THREE.Color(0xFFFFFF) }, uRed: { value: new THREE.Color(0xC4312B) } };
    ['uOrange:EA7424', 'uDeep:C9551A', 'uCream:FFF0DA', 'uBrown:573019', 'uInner:F3CDB6'].forEach(function (s) { var k = s.split(':'); U[k[0]] = { value: new THREE.Color('#' + k[1]) }; });
    U.uCream.value.multiplyScalar(1.14); var shells = [];

    function geometry(d) {
      var q = new Int16Array(bytes(d.p).buffer), nb = new Int8Array(bytes(d.n).buffer), p = new Float32Array(q.length), n = new Float32Array(q.length);
      for (var i = 0; i < q.length; i++) { p[i] = q[i] / 10000; n[i] = nb[i] / 127; }
      var g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
      g.setAttribute('aFox', new THREE.BufferAttribute(bytes(d.a), 3, true)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(bytes(d.i).buffer), 1)); return g;
    }
    function furMaterial(part, shell) {
      var m = new THREE.MeshStandardMaterial({ roughness: 0.94, metalness: 0 }), my = { uPart: { value: part } };
      if (shell) m.alphaToCoverage = true;
      m.onBeforeCompile = function (sh) {
        Object.keys(U).forEach(function (k) { sh.uniforms[k] = U[k]; }); sh.uniforms.uPart = my.uPart;
        sh.vertexShader = 'attribute vec3 aFox;' + (shell ? 'attribute float aLayer;' : '') + COMMON + sh.vertexShader.replace('#include <begin_vertex>', ['#include <begin_vertex>',
          'vP = position; vRN = normal; vA = aFox; vL = ' + (shell ? 'aLayer' : '0.') + '; float len = aFox.z * .06;',
          'if (uPart == 0 && uHat > .5) { float cut = smoothstep(.145, .115, length(position.xz - vec2(.0, .0))) * step(1.19, position.y); transformed.y = mix(transformed.y, min(transformed.y, 1.222), cut); len *= 1. - cut; }',
          // 꼬리는 끝으로 갈수록 늦게 따라온다
          'if (uPart == 3) { float k = aFox.y * aFox.y; transformed.x += k * .055 * sin(uT * 2.1 - aFox.y * 2.6); transformed.z += k * .040 * sin(uT * 1.7 - aFox.y * 2.2 + 1.); }',
          'transformed += normal * len * uPuff * (uPart == 3 ? 1.5 : .35);',
          shell ? 'vec3 comb = uPart == 3 ? vec3(-.25, .75, .1) : uPart == 0 ? vec3(sign(position.x) * smoothstep(.03, .15, abs(position.x)) * .7, -.35, -.75) : vec3(0., -.95, -.1); comb -= normal * dot(comb, normal) * .8; transformed += (normal + comb * aLayer * .95) * len * aLayer * uFur * (1. + .5 * uPuff);' : ''].join('\n'));
        sh.fragmentShader = COMMON + NOISE + sh.fragmentShader.replace('#include <color_fragment>', ['#include <color_fragment>',
          'vec3 fc = foxColor(vP, vA) * mix(.48, 1., vA.x);',
          shell ? ['vec3 q = mat3(.7071, .5, .5, -.7071, .5, .5, 0., -.7071, .7071) * vP / .0031, id = floor(q), f = fract(q) - .5, rn = mat3(.7071, .5, .5, -.7071, .5, .5, 0., -.7071, .7071) * normalize(vRN); float r = h3(id + 7.); f -= rn * dot(f, rn);',
            'float hgt = (.30 + .70 * r) * (.62 + .62 * vn(vP * 34.)), a = (1. - vL / hgt) * .60 - length(f); if (a <= 0.) discard;',
            'diffuseColor.a = clamp(a / max(fwidth(a), .02), 0., 1.); fc *= mix(.78, 1.14, vL) * (.92 + .16 * r);'].join('\n')
            : 'fc *= .84 + .30 * vn(vP * vec3(230., 90., 230.));',
          'diffuseColor.rgb = fc;'].join('\n'))
          .replace('#include <opaque_fragment>', 'outgoingLight += diffuseColor.rgb * .55 * pow(1. - clamp(abs(dot(normalize(vViewPosition), normal)), 0., 1.), 2.4);\n#include <opaque_fragment>');
      };
      m.customProgramCacheKey = function () { return 'codeon-fox-' + (shell ? 'fur' : 'skin'); };
      return m;
    }
    var layer = new THREE.InstancedBufferAttribute(new Float32Array(SHELLS), 1); for (var i = 0; i < SHELLS; i++) layer.setX(i, (i + 1) / SHELLS);
    // 부위 하나: 관절(pivot)을 원점으로 하는 묶음에 살과 털을 넣는다
    function part(name, parent, px, py, pz) {
      var g = geometry(D[name]), h = new THREE.Group(), k = PART[name]; h.position.set(px, py, pz); parent.add(h);
      var m = new THREE.Mesh(g, furMaterial(k, false)); m.position.set(-px, -py, -pz); m.castShadow = true; m.receiveShadow = false; h.add(m);
      var ig = new THREE.InstancedBufferGeometry(); ig.index = g.index; ['position', 'normal', 'aFox'].forEach(function (a) { ig.setAttribute(a, g.attributes[a]); }); ig.setAttribute('aLayer', layer); ig.instanceCount = SHELLS;
      var f = new THREE.Mesh(ig, furMaterial(k, true)); f.position.copy(m.position); f.frustumCulled = false; h.add(f); shells.push(f);
      return h;
    }
    function joint(parent, x, y, z, px, py, pz) { var h = new THREE.Group(), i = new THREE.Group(); h.position.set(x, y, z); i.position.set(-px, -py, -pz); h.add(i); parent.add(h); h.inner = i; return h; }
    function std(c, r) { return new THREE.MeshStandardMaterial({ color: c, roughness: r === undefined ? 0.6 : r }); }
    function blob(parent, m, x, y, z, sx, sy, sz) { var o = new THREE.Mesh(sphere, m); o.position.set(x, y, z); o.scale.set(sx, sy, sz); parent.add(o); return o; }
    var sphere = new THREE.SphereGeometry(1, 28, 20);

    var group = new THREE.Group(), hip = joint(group, 0, 0.3, 0, 0, 0.3, 0), torso = hip.inner;
    part('body', torso, 0, 0.3, 0);
    var tail = part('tail', torso, 0, 0.3, -0.12), armL = part('armL', torso, -0.15, 0.785, 0.02), armR = part('armR', torso, 0.15, 0.785, 0.02);
    armL.rotation.order = armR.rotation.order = 'ZYX';      // 먼저 위아래로 들고, 그다음 옆으로 벌린다
    var neck = joint(torso, 0, 0.88, -0.02, 0, 0.88, -0.02), H = neck.inner;
    part('head', H, 0, 1.06, 0);
    var earL = part('earL', H, -0.12, 1.2, -0.01), earR = part('earR', H, 0.12, 1.2, -0.01), jaw = part('jaw', H, 0, 0.972, 0.04);

    // 코, 입 안, 혀, 이빨, 눈썹
    var dark = std(0x2B1710, 0.32), red = std(0x5E1B1C, 0.8), pink = std(0xE98A86, 0.55), ivory = std(0xFFF8EA, 0.35);
    blob(H, dark, 0, 1.047, 0.262, 0.030, 0.021, 0.021);
    var throat = blob(H, red, 0, 0.960, 0.120, 0.048, 0.022, 0.080), tongue = new THREE.Group(); tongue.position.set(0, 0, 0); jaw.add(tongue);
    blob(tongue, pink, 0, 0.0005, 0.112, 0.0255, 0.0095, 0.062); blob(jaw, red, 0, -0.0105, 0.100, 0.037, 0.0135, 0.066);
    var fangs = [], tooth = new THREE.ConeGeometry(1, 1, 10); tooth.translate(0, -0.5, 0);
    function fang(parent, x, y, z, r, h, up) { var o = new THREE.Mesh(tooth, ivory); o.position.set(x, y, z); if (up) o.rotation.x = Math.PI; o.userData.s = [r, h]; parent.add(o); fangs.push(o); }
    [-1, 1].forEach(function (s) { fang(H, s * 0.040, 0.985, 0.215, 0.0088, 0.040); fang(H, s * 0.024, 0.984, 0.238, 0.0055, 0.017); fang(H, s * 0.009, 0.984, 0.246, 0.0055, 0.015); fang(H, s * 0.049, 0.984, 0.185, 0.0058, 0.018); fang(jaw, s * 0.031, 0.000, 0.165, 0.0070, 0.028, true); fang(jaw, s * 0.012, 0.000, 0.182, 0.0048, 0.014, true); });
    var brow = [-1, 1].map(function (s) { var b = blob(H, std(0x6B3517, 0.95), s * 0.090, 1.152, 0.147, 0.028, 0.0085, 0.008); b.userData.s = s; return b; });

    // 눈: 공 하나에 눈동자와 눈꺼풀을 함께 그린다. 눈꺼풀 선의 높이와 기울기를 바꾸면 웃는 눈, 노려보는 눈, 졸린 눈이 된다.
    var E = { uUp: { value: 0 }, uLo: { value: 0 }, uSlant: { value: 0 }, uArch: { value: 1 }, uSlit: { value: 0 }, uGlow: { value: 0 }, uBag: { value: 0 }, uLook: { value: new THREE.Vector2() } };
    var eyes = [-1, 1].map(function (s) {
      var m = std(0xffffff, 0.18), wink = { value: 0 };
      m.onBeforeCompile = function (sh) {
        Object.keys(E).forEach(function (k) { sh.uniforms[k] = E[k]; }); sh.uniforms.uWink = wink; sh.uniforms.uSide = { value: s }; sh.uniforms.uSkin = U.uOrange;
        sh.vertexShader = 'varying vec3 vD;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvD = position;');
        sh.fragmentShader = 'varying vec3 vD; uniform float uUp, uLo, uSlant, uArch, uSlit, uGlow, uBag, uWink, uSide; uniform vec2 uLook; uniform vec3 uSkin; float lidk = 0.; vec3 glow = vec3(0.);\n' + sh.fragmentShader
          .replace('#include <color_fragment>', ['#include <color_fragment>',
            'vec3 d = normalize(vD); float u = d.x * uSide, v = d.y, open = 1. - uWink;',
            'float c = uArch * (.34 - .78 * u * u) - .08, yu = mix(c, 1.02 - .42 * u * u, uUp * open) + uSlant * (u * .62 - .10) * step(.01, uUp), yl = mix(c, -1.0 + .40 * u * u, uLo * open);',
            'vec2 e = vec2(d.x, d.y) - uLook; float r = length(e * vec2(1., .92)), aa = max(fwidth(r), .004);',
            'vec3 sclera = mix(vec3(.93, .88, .80), vec3(.95, .72, .42), uSlit * .55), amber = mix(vec3(.23, .085, .025), vec3(.95, .42, .03), uSlit); float R = mix(.70, .60, uSlit);',
            'float fib = .82 + .30 * fract(sin(floor(atan(e.y, e.x) * 26.) * 12.99) * 43758.5); vec3 iris = amber * mix(1.25, .62, smoothstep(.15, R, r)) * mix(1., fib, uSlit);',
            'float pr = length(e / mix(vec2(.40), vec2(.085, .50), uSlit)); vec3 col = mix(sclera, iris, smoothstep(R + aa, R - aa, r)); col = mix(col, vec3(.02, .008, .006), smoothstep(R - .10, R, r) * smoothstep(R + aa, R - aa, r) * .75);',
            'col = mix(vec3(.012, .006, .006), col, smoothstep(1. - aa * 3., 1. + aa * 3., pr)); glow = amber * uGlow * smoothstep(R + aa, R - .2, r) * smoothstep(.95, 1.15, pr);',
            'col += vec3(1.) * smoothstep(.17, .13, length(vec2(d.x, d.y) - vec2(-.24, .34))) * (1. - .5 * uSlit) + vec3(.5) * smoothstep(.09, .06, length(vec2(d.x, d.y) - vec2(.22, -.26))) * (1. - uSlit);',
            'col *= mix(.55, 1., smoothstep(0., .30, yu - v)); float w = .062 + .075 * (1. - smoothstep(0., .3, uUp * open)) * (1. - .45 * u * u), a2 = max(fwidth(v), .006);',
            'float lid = max(smoothstep(-a2, a2, v - yu), smoothstep(-a2, a2, yl - v)); vec3 skin = uSkin * mix(.95, .62, uBag * step(v, yl) + .35 * uBag * step(yu, v)); skin = mix(skin, vec3(.30, .16, .20), uBag * .62 * step(v, yl));',
            'col = mix(col, skin * (.86 + .28 * fract(sin(dot(floor(vD * vec3(40., 14., 40.)), vec3(12.9, 78.2, 37.7))) * 43758.5)), lid); float ln = min(abs(v - yu), abs(v - yl)); if (uUp * open < .16 && (ln > w * 1.05 || abs(u) > .90)) discard; float side = smoothstep(.93, .80, abs(u)); col = mix(col, vec3(.045, .018, .010), smoothstep(w + a2, w - a2, ln) * side); lidk = lid; glow *= 1. - lid; diffuseColor.rgb = col;'].join('\n'))
          .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, .95, lidk);')
          .replace('#include <opaque_fragment>', 'outgoingLight += glow;\n#include <opaque_fragment>');
      };
      m.customProgramCacheKey = function () { return 'codeon-fox-eye'; };
      var o = blob(H, m, s * 0.089, 1.079, 0.143, 0.050, 0.054, 0.031); o.rotation.y = s * 0.30; o.userData.wink = wink; return o;
    });
    // 산타 모자: 끝이 옆으로 접힌 천 모자. 테두리와 방울에는 하얀 털을 입힌다
    function furry(g, k, fur, parent) {
      var n = g.attributes.position.count, a = new Float32Array(n * 3); for (var i = 0; i < n; i++) { a[i * 3] = 1; a[i * 3 + 2] = fur; } g.setAttribute('aFox', new THREE.BufferAttribute(a, 3));
      var m = new THREE.Mesh(g, furMaterial(k, false)); m.castShadow = true; parent.add(m); if (!fur) return m;
      var ig = new THREE.InstancedBufferGeometry(); ig.index = g.index; ['position', 'normal', 'aFox'].forEach(function (q) { ig.setAttribute(q, g.attributes[q]); }); ig.setAttribute('aLayer', layer); ig.instanceCount = SHELLS;
      var f = new THREE.Mesh(ig, furMaterial(k, true)); f.frustumCulled = false; parent.add(f); shells.push(f); return m;
    }
    var hat = null, tip = null;
    if (opt.hat) {
      hat = new THREE.Group(); hat.position.set(0.004, 1.214, 0.004); hat.rotation.set(-0.05, 0.25, -0.10); H.add(hat);
      var rim = new THREE.TorusGeometry(0.126, 0.026, 12, 40); rim.rotateX(Math.PI / 2); rim.scale(1, 0.95, 1); rim.translate(0, 0.012, 0); furry(rim, 6, 0.26, hat);
      var way = new THREE.CatmullRomCurve3([[0, 0, 0], [0.004, 0.075, -0.004], [0.024, 0.145, -0.012], [0.072, 0.188, -0.018], [0.130, 0.176, -0.016], [0.166, 0.122, -0.008]].map(function (q) { return new THREE.Vector3(q[0], q[1], q[2]); }));
      var cloth = new THREE.TubeGeometry(way, 40, 1, 28, false), cp = cloth.attributes.position, o = new THREE.Vector3(), q = new THREE.Vector3();
      for (var j = 0; j < cp.count; j++) { var u = Math.floor(j / 29) / 40, ang = (j % 29) / 28 * Math.PI * 2; way.getPointAt(u, o); q.fromBufferAttribute(cp, j).sub(o).multiplyScalar((0.123 * Math.pow(1 - u, 0.86) + 0.018) * (1 + 0.05 * Math.sin(ang * 5 + u * 9) * u * (1.4 - u))).add(o); cp.setXYZ(j, q.x, q.y, q.z); }
      cloth.computeVertexNormals(); furry(cloth, 7, 0, hat);
      var pom = new THREE.SphereGeometry(0.026, 20, 14); pom.translate(0.170, 0.108, -0.007); furry(pom, 6, 0.34, hat);
    }

    // ---------- 움직임 ----------
    // 값마다 용수철을 달아 목표로 튕기듯 따라가게 한다
    var S = {}, REST = { y: 0, z: 0, size: 1, tall: 1, lean: 0, yaw: 0, hx: 0.16, hy: 0, hz: 0, jaw: 0.10, ear: 0, spread: 0, up: 0, lo: 0, slant: 0, arch: 1, slit: 0, glow: 0, bag: 0, fang: 0, brow: 0, frown: 0,
      ax: 0, az: 0, bx: 0, bz: 0, ty: 0, tx: 0, puff: 0 };
    Object.keys(REST).forEach(function (k) { S[k] = { v: REST[k], d: 0 }; });
    var SOFT = { up: 1, lo: 1, slant: 1, arch: 1, slit: 1, glow: 1, bag: 1, fang: 1, puff: 1 };         // 넘치면 안 되는 값
    function step(T, dt, stiff) {
      Object.keys(REST).forEach(function (k) {
        var s = S[k], goal = T[k] === undefined ? REST[k] : T[k];
        if (SOFT[k]) { s.v += (goal - s.v) * Math.min(1, dt * 11); return; }
        for (var n = 0; n < 2; n++) { s.d += ((goal - s.v) * stiff - s.d * 2 * 0.62 * Math.sqrt(stiff)) * dt / 2; s.v += s.d * dt / 2; }
      });
    }
    var rage = -1, rageK = 1, onBeat = null, beat = 0, tired = 0, hello = 0, blinkAt = 2, blink = 0, peek = 4, peekFor = 0, twitch = 3, twL = 0, twR = 0, cx = 0;
    var LEN = 6.6;
    // 숨은 기능의 장면들: [시작 시각, 목표 자세]. t 는 그 장면이 시작된 뒤의 시간
    var SCENES = [
      [0.00, function () { return { up: 1, lo: 1, arch: 0, hx: -0.10, jaw: 0.02, ear: -0.25, brow: 0.018, ax: -0.42, bx: -0.42, az: -0.1, bz: 0.1, puff: 0.6, tall: 1.04 }; }],
      [0.50, function () { return { up: 1, lo: 1, arch: 0, y: -0.50, hx: 0.12, ear: 0.15, jaw: 0, ax: 0.3, bx: 0.3, tall: 0.94, puff: 0.6 }; }],
      [1.10, function () { return { up: 0.95, lo: 0.9, slant: 1, slit: 1, glow: 0.7, arch: 0, size: 2.18, z: -0.30, tall: 1.10, lean: -0.02, hx: -0.22, jaw: 0.55, fang: 1, ear: 0.2, ax: -1.30, bx: -1.30, az: -0.62, bz: 0.62, ty: -0.5, tx: -0.35, puff: 1, brow: -0.012, frown: 0.45 }; }],
      [1.62, function (t, T) { var k = Math.min(1, t / 0.4); return { up: 0.60, lo: 0.72, slant: 0.95, slit: 1, glow: 1, arch: 0, size: 2.24, z: -0.24, tall: 1 - 0.10 * Math.exp(-t * 9), lean: 0.34, hx: -0.02 + 0.03 * Math.sin(T * 2.3), hy: 0.10 * Math.sin(T * 1.3), hz: 0.17 * Math.sin((t - 0.2) * 1.9) * k,
        jaw: 0.24 + 0.035 * Math.sin(T * 17), fang: 1, ear: 1.05, spread: 0.25, ax: 0.92, bx: 0.92, az: 0.22, bz: -0.22, ty: -0.75 + 0.4 * Math.sin(T * 5.2), tx: -0.5, puff: 1, brow: -0.024, frown: 0.55 }; }],
      [3.62, function (t, T) { return { up: 0.55 + 0.1 * Math.sin(T * 40), lo: 0.7, arch: 0, slant: 0.2, slit: 0.4, glow: 0, bag: 0.6, size: 2.24, z: -0.24, lean: 0.27, hx: 0.05, hz: 0.10, jaw: 0.12, fang: 0.4, ear: 0.5, ax: 0.92, bx: 0.92, az: 0.22, bz: -0.22, ty: -0.2, tx: -0.2, puff: 0.3 }; }],
      [3.98, function () { return { up: 0, lo: 0, arch: -0.75, bag: 1, size: 2.16, z: -0.26, lean: 0.12, tall: 1.03, hx: -0.42, hz: -0.07, jaw: 1.02, fang: 0.75, ear: 0.85, spread: 0.75, ax: 0.86, bx: -1.45, az: 0.22, bz: 0.60, brow: 0.026, frown: -0.35, ty: 0.1 }; }],
      [5.02, function () { return { up: 0.42, lo: 0.75, arch: 0, bag: 1, hx: 0.30, jaw: 0.03, ear: 0.55, spread: 0.55, brow: 0.006, frown: -0.3 }; }]];

    function update(dt, t, cam, base, detail) {
      U.uT.value = t; var T, stiff = 120, i;
      // 카메라 쪽 방향 (몸을 돌리거나 고개로 바라볼 때 쓴다)
      var dx = cam.x - group.position.x, dz = cam.z - group.position.z, to = Math.atan2(dx, dz), toward = Math.atan2(Math.sin(to - base.yaw), Math.cos(to - base.yaw));
      if (rage >= 0) {
        rage += dt * rageK; for (i = SCENES.length - 1; i > 0 && rage < SCENES[i][0]; i--);
        T = SCENES[i][1](rage - SCENES[i][0], t); T.yaw = i >= 1 && i < 6 ? toward : 0; T.y = T.y || 0; stiff = i === 2 ? 150 : i === 1 ? 110 : i === 6 ? 70 : 120;
        while (beat < i) { beat++; if (onBeat) onBeat(beat); }
        if (i === 0) { T.hy = Math.max(-1, Math.min(1, toward)); }
        if (rage >= LEN) { rage = -1; tired = 9; if (onBeat) onBeat(7); }
      } else {
        T = {}; tired = Math.max(0, tired - dt); hello = Math.max(0, hello - dt);
        // 가끔 고개를 들어 보는 사람 쪽으로 웃는다
        peek -= dt; if (peek < 0 && !tired) { peek = 6 + 5 * Math.random(); peekFor = 2.2; } peekFor = Math.max(0, peekFor - dt);
        var type = hello > 0 || peekFor > 0.2 ? 0 : tired ? 0.45 : 1, w = tired ? 7 : 12.5;
        T.ax = 0.02 + type * 0.075 * Math.max(0, Math.sin(t * w) + 0.35 * Math.sin(t * w * 1.7)); T.bx = 0.02 + type * 0.075 * Math.max(0, Math.sin(t * w + 2.4) + 0.35 * Math.sin(t * w * 1.9 + 1)); stiff = 260;
        T.hx = 0.17 + 0.025 * Math.sin(t * 1.3); T.hy = 0.05 * Math.sin(t * 0.7); T.hz = 0.045 * Math.sin(t * 0.9); T.ty = 0.16 * Math.sin(t * 1.6); T.tall = 1 + 0.006 * Math.sin(t * 2);
        if (peekFor > 0) { T.hx = -0.02; T.hy = Math.max(-0.9, Math.min(0.9, toward)); T.hz = 0.12; T.jaw = 0.22; T.brow = 0.008; T.ty = 0.3 * Math.sin(t * 7); }
        if (tired) {                                              // 꾸벅꾸벅 졸다가 번쩍 깬다
          var nod = (9 - tired) % 3; T.up = nod > 2.55 ? 0.9 : 0.42 - 0.40 * Math.min(1, nod / 2.2); T.lo = 0.75; T.arch = 0; T.bag = 1; T.jaw = 0.02; T.hx = nod > 2.55 ? -0.02 : 0.12 + 0.20 * nod / 2.5; T.ear = 0.45; T.spread = 0.5; T.frown = -0.3;
        }
        if (hello > 0) {                                          // 폴짝 뛰고 손 흔들기
          var h = 1.9 - hello; T.up = 1; T.lo = 0.9; T.arch = 0; T.jaw = 0.42; T.brow = 0.014; T.hx = -0.06; T.hy = Math.max(-0.9, Math.min(0.9, toward)); T.hz = 0.10 * Math.sin(h * 9); T.ear = -0.15; T.bx = -1.38; T.bz = 0.55 + 0.34 * Math.sin(h * 13); T.ty = 0.4 * Math.sin(t * 9);
          T.y = h < 0.55 ? 0.42 * Math.sin(Math.min(1, h / 0.5) * Math.PI) : 0; T.tall = h < 0.1 ? 0.9 : h < 0.4 ? 1.07 : 1; T.up = h > 1.3 ? 0 : 1; T.lo = h > 1.3 ? 0 : 0.9; T.arch = h > 1.3 ? 1 : 0; stiff = 190;
        }
      }
      step(T, dt, stiff);
      // 깜빡임과 귀 쫑긋
      blinkAt -= dt; if (blinkAt < 0) { blinkAt = 1.8 + 3 * Math.random(); blink = 0.15; } blink = Math.max(0, blink - dt);
      twitch -= dt; if (twitch < 0) { twitch = 1.6 + 3.4 * Math.random(); if (Math.random() < 0.5) twL = 1; else twR = 1; } twL *= Math.exp(-dt * 7); twR *= Math.exp(-dt * 7);
      var v = {}; Object.keys(S).forEach(function (k) { v[k] = S[k].v; });
      var k = BASE * v.size, wide = 1 / Math.sqrt(Math.max(0.5, v.tall));
      group.position.set(base.x, v.y, base.z + v.z); group.rotation.y = base.yaw + v.yaw; group.scale.set(k * wide, k * v.tall, k * wide);
      hip.rotation.x = v.lean; neck.rotation.set(v.hx, v.hy, v.hz, 'YXZ'); jaw.rotation.x = v.jaw; throat.scale.y = 0.022 + 0.045 * Math.max(0, v.jaw); throat.position.y = 0.960 - 0.028 * Math.max(0, v.jaw); tongue.rotation.x = -0.25 * Math.max(0, v.jaw - 0.3);
      earL.rotation.set(-v.ear * 0.85 + 0.35 * twL, 0, 0.55 * v.spread + 0.30 * v.ear + 0.25 * twL); earR.rotation.set(-v.ear * 0.85 + 0.35 * twR, 0, -0.55 * v.spread - 0.30 * v.ear - 0.25 * twR);
      armL.rotation.set(v.ax, 0, -v.az); armR.rotation.set(v.bx, 0, -v.bz); tail.rotation.set(v.tx, v.ty, 0); 
      fangs.forEach(function (o) { var f = Math.max(0.001, v.fang); o.visible = v.fang > 0.03; o.scale.set(o.userData.s[0] * Math.min(1, f * 2), o.userData.s[1] * f, o.userData.s[0] * Math.min(1, f * 2)); });
      brow.forEach(function (b) { b.position.y = 1.152 + v.brow; b.rotation.z = b.userData.s * (v.frown - 0.18); });
      E.uUp.value = v.up; E.uLo.value = v.lo; E.uSlant.value = v.slant; E.uArch.value = v.arch; E.uSlit.value = v.slit; E.uGlow.value = v.glow * (0.55 + 0.25 * Math.sin(t * 9)); E.uBag.value = v.bag; U.uPuff.value = v.puff;
      cx += ((v.up > 0.3 && rage < 0 && hello <= 0 && !peekFor ? 0 : 1) - cx) * Math.min(1, dt * 8); E.uLook.value.set(0, 0.04 - 0.10 * (1 - cx));
      eyes.forEach(function (o) { o.userData.wink.value = blink > 0 && v.up > 0.3 && v.slit < 0.5 ? 1 : 0; });
      U.uFur.value = 0.88 * detail; shells.forEach(function (f) { f.visible = detail > 0.02; });      // detail: 멀리서는 0 (털을 그리지 않음), 가까이서는 1
    }
    return {
      group: group, update: update,
      hello: function () { if (rage < 0) { hello = 1.9; tired = 0; } },
      rage: function (seconds, beats) { if (rage >= 0) return false; rage = 0; beat = 0; hello = 0; rageK = LEN / (seconds || LEN); onBeat = beats || null; return true; },
      isRaging: function () { return rage >= 0; }, state: S,
      debug: { set: function (s) { rage = s; beat = 9; }, scenes: SCENES }
    };
  }
  root.CODEON_FOX = { create: create, SECONDS: 6.6 };
})(typeof self !== 'undefined' ? self : this);
