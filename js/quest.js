/*
 * quest.js — 1인칭 도장판 체험
 * ------------------------------------------------------------
 * 실제 관람 순서를 그대로 해 본다: 입구에서 도장판 받기 → 체험 부스 네 곳에서 도장 → 출구에서 확인받고 포토부스 티켓이나 간식 고르기 → 포토부스.
 * 도장판이 없어도 설명 보기와 사진 찍어 보기는 그대로 된다. 무엇에 조준점을 대고 있는지는 map3d.js 가 알려 주고, 여기서는 E 를 눌렀을 때 할 일을 정한다.
 * 도장판 그림은 js/quest-data.js, 도장 칸 수는 data.js 의 stamp.slots 에 있다.
 */
(function (root) {
  'use strict';
  function create(o) {
    var THREE = root.THREE, map = o.map, DATA = o.DATA, CARD = root.CODEON_CARD, SLOTS = DATA.stamp.slots, scene = map.debug.scene, cam = map.debug.camera;
    var st, game = false, busy = false, held = null, anims = [], sayTimer = 0, audio = null, img = new Image(), ready = false;
    function fresh() { return { card: false, stamps: [], done: false, reward: '' }; }
    st = fresh();
    img.onload = function () { ready = true; if (st.card) drawCard(); }; img.src = CARD.img;

    // ---------- 자막과 소리 ----------
    var sub = document.createElement('div'); sub.className = 'walk-say'; sub.hidden = true; sub.setAttribute('role', 'status'); o.ui.appendChild(sub);
    function esc(s) { return String(s).replace(/[&<>]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; }); }
    function say(who, text, sec, bar) {
      if (game) return;                                   // 1분 미션 중에는 미션 안내만 보여 준다
      sub.innerHTML = (who ? '<b>' + esc(who) + '</b>' : '') + '<span>' + esc(text) + '</span>' + (bar ? '<i style="animation-duration:' + bar + 's"></i>' : ''); sub.hidden = false;
      clearTimeout(sayTimer); sayTimer = setTimeout(function () { sub.hidden = true; }, (sec || 4.5) * 1000);
    }
    function sound(kind) {
      try {
        audio = audio || new (root.AudioContext || root.webkitAudioContext)(); audio.resume();
        var t = audio.currentTime, g = audio.createGain(), n, b, d, i; g.connect(audio.destination);
        if (kind === 'stamp' || kind === 'paper') {
          n = Math.floor(audio.sampleRate * (kind === 'stamp' ? 0.09 : 0.16)); b = audio.createBuffer(1, n, audio.sampleRate); d = b.getChannelData(0);
          for (i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, kind === 'stamp' ? 7 : 2) * (kind === 'stamp' ? 1 : 0.4 + 0.6 * Math.sin(i / 90));
          var s = audio.createBufferSource(), f = audio.createBiquadFilter(); s.buffer = b; f.type = kind === 'stamp' ? 'lowpass' : 'highpass'; f.frequency.value = kind === 'stamp' ? 420 : 2600; g.gain.value = kind === 'stamp' ? 1.1 : 0.10; s.connect(f); f.connect(g); s.start(t);
        } else [0, 0.11, 0.22].forEach(function (at, k) { var w = audio.createOscillator(), h = audio.createGain(); w.frequency.value = [660, 880, 1175][k]; h.gain.setValueAtTime(0, t + at); h.gain.linearRampToValueAtTime(0.10, t + at + 0.015); h.gain.exponentialRampToValueAtTime(0.001, t + at + 0.32); w.connect(h); h.connect(g); w.start(t + at); w.stop(t + at + 0.34); });
      } catch (e) { /* 소리가 안 나와도 체험은 계속한다 */ }
    }

    // ---------- 도장판, 티켓, 간식 그림 ----------
    function canvasTex(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; var t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
    var cardTex = canvasTex(CARD.w, CARD.h), ticketTex = canvasTex(520, 760), snackTex = canvasTex(320, 420);
    function seal(g, x, y, r, color, a, b, seed) {        // 손으로 찍은 도장: 살짝 기울고 잉크가 군데군데 비어 있다
      var c = document.createElement('canvas'), q = c.getContext('2d'), R = Math.ceil(r * 1.1), s = seed; c.width = c.height = R * 2; q.translate(R, R); q.rotate(((seed * 37) % 24 - 12) * Math.PI / 180);
      q.strokeStyle = q.fillStyle = color; q.lineWidth = r * 0.07; q.beginPath(); q.arc(0, 0, r * 0.94, 0, 7); q.stroke(); q.lineWidth = r * 0.025; q.beginPath(); q.arc(0, 0, r * 0.82, 0, 7); q.stroke();
      q.textAlign = 'center'; q.textBaseline = 'middle'; var size = Math.min(r * 0.42, r * 1.42 / Math.max(3, a.length) * 1.12); q.font = '400 ' + size + 'px Jua, Pretendard, sans-serif'; q.fillText(a, 0, -r * 0.10); q.font = '700 ' + r * 0.2 + 'px Pretendard, sans-serif'; q.fillText(b, 0, r * 0.36);
      q.globalCompositeOperation = 'destination-out'; for (var i = 0; i < 260; i++) { s = (s * 16807 + 11) % 2147483647; var u = (s % 1000) / 500 - 1; s = (s * 16807 + 11) % 2147483647; var v = (s % 1000) / 500 - 1; q.globalAlpha = 0.25 + (s % 7) / 12; q.beginPath(); q.arc(u * R, v * R, r * (0.008 + (s % 5) * 0.006), 0, 7); q.fill(); }
      g.save(); g.globalCompositeOperation = 'multiply'; g.globalAlpha = 0.9; g.drawImage(c, x - R, y - R); g.restore();
    }
    function drawCard(skipLast) {
      var c = cardTex.image, g = c.getContext('2d'), w = c.width, h = c.height; g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); if (ready) g.drawImage(img, 0, 0, w, h);
      st.stamps.forEach(function (s, i) { if (i < CARD.spots.length - 1 && !(skipLast && i === st.stamps.length - 1)) seal(g, CARD.spots[i][0] * w, CARD.spots[i][1] * h, CARD.r * w * 0.93, '#C3271E', s.name, '체험 완료', i * 7 + 3); });
      if (st.done && skipLast !== 'done') { var p = CARD.spots[CARD.spots.length - 1]; seal(g, p[0] * w, p[1] * h, CARD.r * w * 0.8, '#1F4E9E', '코드온', '미션 완료', 5); }
      cardTex.needsUpdate = true;
    }
    (function () {
      var g = ticketTex.image.getContext('2d'), s = 9; g.fillStyle = '#fff'; g.fillRect(0, 0, 520, 760); g.fillStyle = '#E8EFFC'; g.fillRect(0, 0, 520, 150); g.fillStyle = '#1B2230'; g.textAlign = 'center'; g.font = '700 44px Pretendard, sans-serif'; g.fillText('CODEON', 260, 68); g.font = '600 30px Pretendard, sans-serif'; g.fillText('코드온 포토부스', 260, 116);
      for (var y = 0; y < 21; y++) for (var x = 0; x < 21; x++) { s = (s * 16807) % 2147483647; if (s % 100 < 47) g.fillRect(155 + x * 10, 225 + y * 10, 10, 10); }      // 읽히지 않는 장식용 무늬
      g.fillStyle = '#5B6474'; g.font = '600 26px Pretendard, sans-serif'; g.fillText('촬영 코드', 260, 505); g.fillStyle = '#1B2230'; g.font = '700 46px Pretendard, sans-serif'; g.fillText('체험용', 260, 565); g.fillStyle = '#5B6474'; g.font = '600 24px Pretendard, sans-serif'; g.fillText('2026.12.24 동아리 발표회', 260, 705); g.strokeStyle = '#1B2230'; g.lineWidth = 6; g.strokeRect(3, 3, 514, 754);
      g = snackTex.image.getContext('2d'); g.fillStyle = '#E8843A'; g.fillRect(0, 0, 320, 420); g.fillStyle = '#C96A22'; for (y = 0; y < 2; y++) for (x = 0; x < 32; x += 2) g.fillRect(x * 10, y ? 392 : 0, 10, 28); g.fillStyle = '#FFF6E6'; g.beginPath(); g.ellipse(160, 190, 124, 92, -0.12, 0, 7); g.fill(); g.fillStyle = '#A8431A'; g.textAlign = 'center'; g.font = '400 78px Jua, sans-serif'; g.fillText('간식', 160, 216); g.fillStyle = '#fff'; g.font = '700 28px Pretendard, sans-serif'; g.fillText('교실 밖에서 냠냠', 160, 340);
    })();

    // ---------- 손에 든 것 ----------
    // 장면의 빛을 받되, 책상에 파묻히지 않게 늘 맨 앞에 그린다
    function fore(color, rough) { return new THREE.MeshStandardMaterial({ color: color, roughness: rough || 0.75, depthTest: false, transparent: true }); }
    var SKIN = fore(0xE9BC9A), NAIL = fore(0xF6D9CB, 0.4), SLEEVE = fore(0x33415F, 0.95);
    function face(tex, w, h) { var g = new THREE.Group(), m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, depthTest: false, transparent: true })); m.renderOrder = 902; g.add(m); g.w = w; g.h = h; return g; }
    // 오른쪽 아래 모서리를 쥔 손: 카드 뒤에 손바닥과 손목, 앞에 엄지
    function hand(g) {
      var X = g.w / 2, Y = -g.h / 2;
      function part(geo, mt, x, y, z, rz, order, sx, sy, sz) { var m = new THREE.Mesh(geo, mt); m.position.set(X + x, Y + y, z); m.rotation.z = rz; if (sx) m.scale.set(sx, sy, sz); m.renderOrder = order; g.add(m); }
      part(new THREE.CapsuleGeometry(0.036, 0.10, 6, 20), SLEEVE, 0.060, -0.118, -0.016, 0.42, 898);
      part(new THREE.CapsuleGeometry(0.0225, 0.06, 6, 18), SKIN, 0.030, -0.058, -0.014, 0.42, 899);
      part(new THREE.SphereGeometry(1, 24, 16), SKIN, 0.010, -0.020, -0.012, 0.35, 900, 0.030, 0.037, 0.017);
      part(new THREE.CapsuleGeometry(0.0125, 0.026, 6, 18), SKIN, 0.010, -0.004, 0.003, 0.62, 903);
      part(new THREE.CapsuleGeometry(0.0102, 0.020, 6, 18), SKIN, -0.008, 0.017, 0.006, 0.80, 904);
      part(new THREE.SphereGeometry(1, 16, 10), NAIL, -0.0155, 0.0235, 0.0135, 0.80, 904.5, 0.0058, 0.0078, 0.0028);
      return g;
    }
    var things = { card: hand(face(cardTex, 0.158, 0.158 * CARD.h / CARD.w)), ticket: hand(face(ticketTex, 0.078, 0.114)), snack: hand(face(snackTex, 0.085, 0.112)) };
    Object.keys(things).forEach(function (k) { things[k].visible = false; scene.add(things[k]); });
    // 도장: 나무 손잡이와 고무판
    var stamper = new THREE.Group(); [[0.0195, 0.0195, 0.010, 0.005, 0x2A2A2E], [0.021, 0.021, 0.012, 0.016, 0x8A5A34], [0.0085, 0.013, 0.040, 0.042, 0x9C683E]].forEach(function (q) { var m = new THREE.Mesh(new THREE.CylinderGeometry(q[0], q[1], q[2], 26), new THREE.MeshStandardMaterial({ color: q[4], roughness: 0.5, depthTest: false, transparent: true })); m.position.y = q[3]; m.renderOrder = 905; stamper.add(m); });
    var knob = new THREE.Mesh(new THREE.SphereGeometry(0.0155, 20, 14), new THREE.MeshStandardMaterial({ color: 0xA9744A, roughness: 0.45, depthTest: false, transparent: true })); knob.position.y = 0.070; knob.renderOrder = 906; stamper.add(knob); stamper.visible = false; scene.add(stamper);

    var F = new THREE.Vector3(), R = new THREE.Vector3(), U = new THREE.Vector3(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), E = new THREE.Euler(), raise = 0, raiseGoal = 0, shake = 0, enter = 0, sway = 0;
    function smooth(u) { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); }
    // 화면 오른쪽 아래에 들고 있다가, 도장을 찍을 때는 가운데로 들어 올린다
    function hold(g, up) {
      var a = Math.tan(cam.fov * Math.PI / 360), narrow = Math.min(1, cam.aspect / 1.25), k = smooth(up), D = 0.36 - 0.05 * k, w = g.w * (narrow < 0.8 ? 0.82 : 1), x = Math.min(0.24, a * cam.aspect * D - w / 2 - 0.030) * (1 - k), y0 = -a * D + g.h * 0.5 + 0.034 - 0.14 * (1 - smooth(enter)), y = y0 + (-0.01 - y0) * k;
      y += Math.sin(map.me.bob * 9.2) * 0.0022 * (1 - k) - shake * 0.010;
      F.set(0, 0, -1).applyQuaternion(cam.quaternion); R.set(1, 0, 0).applyQuaternion(cam.quaternion); U.set(0, 1, 0).applyQuaternion(cam.quaternion);
      g.position.copy(cam.position).addScaledVector(F, D).addScaledVector(R, x).addScaledVector(U, y); Q.setFromEuler(E.set(-0.30 * (1 - k), -0.20 * (1 - k), 0.05 * (1 - k) + shake * 0.03)); g.quaternion.copy(cam.quaternion).multiply(Q); g.scale.setScalar(narrow < 0.8 ? 0.82 : 1);
    }
    function take(name) { if (held && held !== name) things[held].visible = false; held = name; enter = 0; }
    // 건네받기: 상대의 손에서 내 손까지 날아온다
    function fly(name, from, done) {
      var g = things[name], t0 = performance.now(), A = from.clone(); held = name; enter = 1; raise = raiseGoal = 0; busy = true; sound('paper');
      anims.push(function () {
        var u = (performance.now() - t0) / 750; hold(g, 0); if (u >= 1) { busy = false; if (done) done(); return true; }
        P.copy(g.position); var k = smooth(u); g.position.lerpVectors(A, P, k).y += Math.sin(Math.PI * k) * 0.12; g.scale.multiplyScalar(0.7 + 0.3 * k); g.rotateZ((1 - k) * 0.7); return false;
      }); return true;
    }
    // 도장 찍기: 도장판을 들어 올리고, 쾅 찍고, 내린다
    function press(spot, before, after, done) {
      var t0 = performance.now(), hit = false, g = things.card; busy = true; raiseGoal = 1; before();
      anims.push(function () {
        var t = (performance.now() - t0) / 1000, p = CARD.spots[spot], d = t < 0.75 ? 1 - smooth((t - 0.45) / 0.3) : smooth((t - 1.05) / 0.4);
        stamper.visible = t > 0.25 && t < 1.5; P.set((p[0] - 0.5) * g.w, (0.5 - p[1]) * g.h, 0.001 + d * 0.085); g.localToWorld(P); stamper.position.copy(P); stamper.quaternion.copy(g.quaternion); stamper.rotateX(Math.PI / 2 + d * 0.35); stamper.scale.setScalar(g.scale.x);
        if (!hit && t >= 0.75) { hit = true; shake = 1; sound('stamp'); after(); }
        if (t > 2.0) { raiseGoal = 0; stamper.visible = false; busy = false; if (done) done(); return true; } return false;
      });
    }

    // ---------- 출구 책상 위의 보상 ----------
    var prize = {}, desk = map.deskOf('check');
    [['ticket', ticketTex, 0.092, 0.134, -0.30], ['snack', snackTex, 0.105, 0.138, 0.12]].forEach(function (q) {
      var g = new THREE.Group(), m;
      if (q[0] === 'ticket') { m = new THREE.Mesh(new THREE.PlaneGeometry(q[2], q[3]), new THREE.MeshBasicMaterial({ map: q[1], toneMapped: false, color: 0xEDEAE4 })); m.rotation.x = -Math.PI / 2; m.position.y = 0.004; }
      else { var bag = new THREE.SphereGeometry(0.5, 28, 18), bp = bag.attributes.position, uv = bag.attributes.uv; for (var i = 0; i < bp.count; i++) { var bx = bp.getX(i) * 2, by = bp.getY(i) * 2, bz = bp.getZ(i) * 2, e = Math.max(Math.abs(bx), Math.abs(by)) || 1, k = Math.hypot(bx, by) / e || 1; bx = Math.max(-1, Math.min(1, bx * Math.min(k, 1.28))); by = Math.max(-1, Math.min(1, by * Math.min(k, 1.28))); bp.setXYZ(i, bx * q[2] / 2, by * q[3] / 2, bz * 0.021); uv.setXY(i, bx / 2 + 0.5, by / 2 + 0.5); } bag.computeVertexNormals(); m = new THREE.Mesh(bag, new THREE.MeshStandardMaterial({ map: q[1], roughness: 0.42 })); m.rotation.x = -Math.PI / 2; m.position.y = 0.021; }
      g.add(m); g.position.set(desk.x + q[4], desk.y, desk.z - 0.13); g.rotation.y = Math.PI + (q[0] === 'ticket' ? 0.12 : -0.16); g.visible = false; scene.add(g); prize[q[0]] = g;
    });
    function showPrize(on) {
      Object.keys(prize).forEach(function (k) { prize[k].visible = on; map.dropTarget('prize-' + k); if (on) map.addTarget({ id: 'prize-' + k, kind: 'prize', prize: k, x: prize[k].position.x, y: desk.y + 0.03, z: prize[k].position.z, hx: 0.085, hy: 0.05, hz: 0.095, reach: 2.2 }); });
    }

    // ---------- 무엇을 할 수 있는지, E 를 누르면 ----------
    function has(team) { return st.stamps.some(function (s) { return s.id === team.id; }); }
    function left() { return SLOTS - st.stamps.length; }
    function todo() { return DATA.zones.filter(function (z) { var t = z.kind === 'exp' && o.teamOf(z.id); return t && !has(t); }).map(function (z) { return o.teamOf(z.id).name; }); }
    function label(t) {
      if (t.kind === 'door') return t.door.goal ? '보관함 문 닫기' : '보관함 문 열기';
      if (t.kind === 'fox') return '여우 쓰다듬기';
      if (t.kind === 'booth') return st.reward === 'ticket' ? '티켓 내고 사진 찍기' : '사진 찍어 보기';
      if (t.kind === 'prize') return t.prize === 'ticket' ? '포토부스 티켓 고르기' : '간식 고르기';
      var z = o.zone(t.zone), team = z.kind === 'exp' ? o.teamOf(z.id) : null, name = o.title(z.id);
      if (z.kind === 'info' && !st.card) return '도장판 받기';
      if (team && st.card && !st.done && left() > 0 && !has(team)) return name + ' 체험하고 도장 받기';
      if (z.kind === 'check' && st.card && !st.done && !left()) return '도장 확인받기';
      if (z.kind === 'check' && st.done && !st.reward) return '보상은 책상 위에서 골라 주세요';
      return name + ' 설명 보기';
    }
    function hint() {
      o.chip(!st.card || game ? '' : st.done ? (st.reward ? '미션 완료' : '보상을 골라 주세요') : left() ? '도장 ' + st.stamps.length + ' / ' + SLOTS : '도장을 다 모았어요. 출구로 가세요');
    }
    function act(t) {
      if (busy) return true;
      if (t.kind === 'door') { map.toggleDoor(t.id); return true; }
      if (t.kind === 'prize') {
        var from = prize[t.prize].position.clone(); from.y += 0.05; st.reward = t.prize; showPrize(false); things.card.visible = false; fly(t.prize, from, function () { hint(); });
        say('출구 담당', t.prize === 'ticket' ? '포토부스는 뒷벽 왼쪽이에요. 촬영 태블릿 앞에서 E 를 누르면 찍을 수 있어요.' : DATA.stamp.snackNote, 6); sound('good'); hint(); return true;
      }
      if (t.kind === 'booth') { var tk = st.reward === 'ticket'; o.booth(); if (tk) { st.reward = 'used'; things.ticket.visible = false; held = st.card ? 'card' : null; } return true; }
      if (t.kind !== 'zone') return false;
      var z = o.zone(t.zone), team = z.kind === 'exp' ? o.teamOf(z.id) : null;
      if (z.kind === 'info' && !st.card) {
        st.card = true; drawCard(); map.reach('info', 1500);
        fly('card', map.handOf('info'), hint); say('입구 담당', '도장판이에요. 체험 부스 ' + SLOTS + '곳에서 도장을 모아 출구로 오세요!', 6); return true;
      }
      if (team && st.card && !st.done && left() > 0 && !has(team)) {
        busy = true; o.detail(z.id); say(team.name, '체험하는 중이에요', 2.4, 2.2); map.reach(z.id, game ? 2200 : 3600);
        setTimeout(function () {
          busy = false; if (!st.card || !map.isWalking()) return;
          st.stamps.push({ id: team.id, name: team.name }); var i = st.stamps.length - 1;
          press(i, function () { drawCard(true); }, function () { drawCard(); }, function () { hint(); say(team.name, left() ? '도장 찍어 드렸어요. ' + left() + '칸 남았어요. 다음은 ' + todo().slice(0, 2).join(', ') + ' 어때요?' : '마지막 도장이에요! 교실 뒤쪽 가운데 출구에서 확인받으세요.', 5.5); if (!left()) sound('good'); });
        }, game ? 900 : 2250); return true;
      }
      if (z.kind === 'check' && st.card && !st.done) {
        if (left()) { o.detail(z.id); say('출구 담당', '도장이 ' + left() + '칸 남았어요. 아직 안 간 곳은 ' + todo().join(', ') + '이에요.', 6); return true; }
        st.done = true; map.reach('check', 2200);
        press(CARD.spots.length - 1, function () { drawCard('done'); }, function () { drawCard(); }, function () { showPrize(true); sound('good'); hint(); say('출구 담당', '미션 완료! 책상 위의 포토부스 티켓과 간식 중 하나를 골라 주세요.', 7); }); return true;
      }
      return false;       // 나머지는 부스 설명 보기
    }

    var last = performance.now(), on = false, greeted = false;
    function frame() {
      var now = performance.now(), dt = Math.min(0.05, (now - last) / 1000); last = now; on = map.isWalking() && map.me.k > 0.6;
      raise += (raiseGoal - raise) * Math.min(1, dt * 7); enter = Math.min(1, enter + dt * 2.6); shake *= Math.exp(-dt * 13);
      Object.keys(things).forEach(function (k) { things[k].visible = on && held === k; });
      if (held && on) hold(things[held], raise);
      if (on) anims = anims.filter(function (f) { return !f(); }); else if (anims.length) { anims = []; busy = false; raiseGoal = raise = 0; stamper.visible = false; }
    }
    map.onFrame(frame);
    return {
      label: label, act: act, state: function () { return st; }, isBusy: function () { return busy; }, say: say, game: function (on) { game = !!on; sub.hidden = true; hint(); },
      walk: function (w) { if (!w) { sub.hidden = true; return; } hint(); if (!greeted && !st.card) { greeted = true; say('', '입구 안내 부원에게 조준점을 대고 E 를 누르면 도장판을 받을 수 있어요.', 8); } },
      reset: function () { st = fresh(); held = null; busy = false; anims = []; greeted = false; raise = raiseGoal = 0; stamper.visible = false; showPrize(false); sub.hidden = true; hint(); }
    };
  }
  root.CODEON_QUEST = { create: create };
})(typeof self !== 'undefined' ? self : this);
