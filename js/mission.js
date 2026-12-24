/*
 * mission.js — 1분 미션
 * ------------------------------------------------------------
 * 60초 안에 교실을 한 바퀴 돌면서 이 앱의 기능을 하나씩 써 보게 하는 게임이다.
 * 도장판 받기 → 작품 설명 보기 → 여우 → 보관함 문 → 체험 부스 도장 → 챗봇에게 길 묻기 → 포토부스 태블릿에 골인.
 * 기능 자체는 map3d.js(걷기·조준), quest.js(도장판), chatbot.js(답) 것을 그대로 쓰고, 여기서는 할 일을 알려 주고 시간과 점수를 잰다.
 * 제한 시간은 data.js 의 mission.seconds. 기록은 그날 것만, 이 브라우저에만 남는다. 이름은 받지 않는다.
 */
(function (root) {
  'use strict';
  var KEY = 'codeon-mission', EXPS = ['A', 'B', 'D', 'C'], EXHIBITS = ['ex3', 'ex2', 'ex4', 'ex1'];
  function create(o) {
    var THREE = root.THREE, map = o.map, me = map.me, quest = o.quest, LIMIT = (o.DATA.mission && o.DATA.mission.seconds) || 60, scene = map.debug.scene;
    var run = null, phase = 'off', prev = 0, audio = null, timers = [], memory = null;      // phase: off → intro → count → play → end

    // ---------- 기록 ----------
    function today() { var d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
    function records() {
      var r = memory; try { r = JSON.parse(root.localStorage.getItem(KEY)) || r; } catch (e) { /* 저장을 막아 둔 브라우저에서는 켜져 있는 동안만 기억한다 */ }
      return r && r.day === today() && Array.isArray(r.list) ? r : { day: today(), list: [] };
    }
    function keep(score) {
      var r = records(); r.list.push(score); memory = r; try { root.localStorage.setItem(KEY, JSON.stringify(r)); } catch (e) { /* 위와 같음 */ }
      return { place: r.list.filter(function (s) { return s > score; }).length + 1, count: r.list.length };
    }
    function best() { var l = records().list; return { count: l.length, score: l.length ? Math.max.apply(null, l) : 0 }; }

    // ---------- 할 일 ----------
    // at: 가서 설 자리(바닥 안내선이 이어진다), look: 바라볼 곳(위에 화살표가 뜬다), test: 다 했는지, tip: 하고 나서 알려 줄 것
    function plan() {
      var n = records().list.length, ex = o.zone(EXHIBITS[n % EXHIBITS.length]), exp = EXPS.filter(o.isOpen), id = exp.length ? exp[n % exp.length] : null, list = [];
      list.push({ id: 'card', title: '입구에서 도장판 받기', how: '앞에 앉은 부원에게 조준점을 대고 {E}', at: { x: 3.84, z: -4.0 }, look: { x: 3.84, y: 1.45, z: -2.72 }, test: function () { return quest.state().card; }, tip: '조준점이 주황색이 되면 E 로 쓸 수 있어요' });
      list.push({ id: 'show', title: '작품 "' + o.title(ex.id) + '" 구경하기', how: '칠판에 붙은 포스터를 보고 {E}', at: { x: ex.x, z: -4.1 }, look: { x: ex.x, y: 1.95, z: -5.25 }, tip: '전시 작품은 칠판에 4개 있어요' });
      list.push({ id: 'fox', title: '코딩하는 여우 쓰다듬기', how: '교탁 뒤 여우를 보고 {E}', at: { x: -2.75, z: -3.12 }, look: { x: -3.05, y: 1.75, z: -4.46 }, tip: '코드온 마스코트예요' });
      list.push({ id: 'door', title: '태블릿 보관함 열기', how: '창가의 검은 유리문을 보고 {E}', at: { x: -3.95, z: -3.45 }, look: { x: -5.05, y: 1.5, z: -3.45 }, tip: '한 번 더 누르면 닫혀요' });
      if (id) { var d = map.deskOf(id), cx = -2.43, cz = -0.3, dx = d.x - cx, dz = d.z - cz, l = Math.hypot(dx, dz) || 1; list.push({ id: 'stamp', zone: id, title: o.title(id) + ' 체험하고 도장 받기', how: '부스 책상을 보고 {E}', at: { x: d.x + dx / l * 1.05, z: d.z + dz / l * 1.05 }, look: { x: d.x, y: 1.35, z: d.z }, test: function () { return quest.state().stamps.length > 0; }, tip: '도장 4개를 모으면 티켓이나 간식을 골라요' }); }
      list.push({ id: 'ask', title: '챗봇에게 포토부스 길 묻기', how: '{Q} 를 누르면 챗봇이 바닥에 길을 그려 줘요', tip: '걷다가 언제든 물어보면 길이 생겨요' });
      list.push({ id: 'photo', title: '포토부스 태블릿에 골인!', how: '주황 선을 따라가 태블릿을 보고 {E}', at: { x: -4.0, z: 3.3 }, look: { x: -4.0, y: 1.62, z: 2.39 } });
      return list;
    }
    function current() { return run ? run.list.filter(function (s) { return !s.done; })[0] : null; }

    // ---------- 소리 ----------
    function tone(list, gain, type) {
      try {
        audio = audio || new (root.AudioContext || root.webkitAudioContext)(); audio.resume(); var t = audio.currentTime;
        list.forEach(function (q) { var w = audio.createOscillator(), g = audio.createGain(); w.type = type || 'sine'; w.frequency.value = q[0]; g.gain.setValueAtTime(0, t + q[1]); g.gain.linearRampToValueAtTime(gain, t + q[1] + 0.012); g.gain.exponentialRampToValueAtTime(0.0008, t + q[1] + q[2]); w.connect(g); g.connect(audio.destination); w.start(t + q[1]); w.stop(t + q[1] + q[2] + 0.02); });
      } catch (e) { /* 소리가 안 나와도 된다 */ }
    }

    // ---------- 화면 ----------
    var ui = document.createElement('div'); ui.className = 'mission'; ui.hidden = true;
    ui.innerHTML = '<div class="ms-hud" hidden><div class="ms-clock"><svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="28"/><circle class="on" cx="32" cy="32" r="28" pathLength="100"/></svg><b></b></div>' +
      '<div class="ms-goal" role="status"><small></small><strong></strong><p></p><div class="ms-steps" aria-hidden="true"></div></div><div class="ms-score"><small>점수</small><b>0</b></div></div>' +
      '<div class="ms-turn left" hidden><i></i></div><div class="ms-turn right" hidden><i></i></div><div class="ms-pops" aria-hidden="true"></div><p class="ms-tip" hidden></p><button class="ms-ask" type="button" hidden><kbd>Q</kbd><span>포토부스 어디야?</span></button><div class="ms-count" hidden></div>' +
      '<div class="ms-back" hidden><section class="ms-card" role="dialog" aria-modal="true" aria-label="1분 미션"></section></div>';
    o.stage.appendChild(ui);
    function q(s) { return ui.querySelector(s); }
    var hud = q('.ms-hud'), clock = q('.ms-clock'), goal = q('.ms-goal'), tip = q('.ms-tip'), ask = q('.ms-ask'), count = q('.ms-count'), back = q('.ms-back'), card = q('.ms-card'), turnL = q('.ms-turn.left'), turnR = q('.ms-turn.right'), pops = q('.ms-pops');
    function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
    var TOUCH = root.matchMedia && root.matchMedia('(pointer: coarse)').matches;
    function keys(s) { return esc(s).replace(/\{(\w)\}/g, TOUCH ? '아래 단추' : '<kbd>$1</kbd>'); }
    function later(f, ms) { timers.push(setTimeout(f, ms)); }
    function drawGoal() {
      var s = current(), i = run.list.indexOf(s); if (!s) return;
      goal.querySelector('small').textContent = '미션 ' + (i + 1) + ' / ' + run.list.length; goal.querySelector('strong').textContent = s.title; goal.querySelector('p').innerHTML = keys(s.how);
      goal.querySelector('.ms-steps').innerHTML = run.list.map(function (k) { return '<i class="' + (k.done ? 'done' : k === s ? 'now' : '') + '"></i>'; }).join('');
      goal.classList.remove('in'); void goal.offsetWidth; goal.classList.add('in'); ask.hidden = s.id !== 'ask'; o.stage.classList.toggle('asking', s.id === 'ask');
    }
    function pop(text, sub) { var p = document.createElement('p'); p.innerHTML = '<b>' + esc(text) + '</b>' + (sub ? '<span>' + esc(sub) + '</span>' : ''); pops.appendChild(p); setTimeout(function () { p.remove(); }, 1500); }
    function party() { for (var i = 0, h = '', C = ['#F2811D', '#3F8F3A', '#C9453F', '#3F7FCB', '#F2C14E']; i < 46; i++) h += '<i style="left:' + (Math.random() * 100).toFixed(1) + '%;background:' + C[i % 5] + ';animation-delay:' + (Math.random() * 0.5).toFixed(2) + 's;animation-duration:' + (1.8 + Math.random() * 1.4).toFixed(2) + 's"></i>'; var d = document.createElement('div'); d.className = 'ms-party'; d.innerHTML = h; ui.appendChild(d); setTimeout(function () { d.remove(); }, 3800); }

    // 목표 위에 떠 있는 화살표. 가구에 가려도 보인다
    var pin = new THREE.Group(), pinMat = new THREE.MeshBasicMaterial({ color: 0xF2811D, toneMapped: false, depthTest: false, transparent: true }), pinRim = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, depthTest: false, transparent: true });
    pinRim.side = THREE.BackSide;
    [[0.135, 0.30, pinRim, 940], [0.105, 0.23, pinMat, 941]].forEach(function (g) { var m = new THREE.Mesh(new THREE.ConeGeometry(g[0], g[1], 28), g[2]); m.rotation.x = Math.PI; m.renderOrder = g[3]; pin.add(m); }); pin.visible = false; scene.add(pin);

    // ---------- 진행 ----------
    function open() {
      stop(); phase = 'intro'; ui.hidden = false; back.hidden = false; var b = best();
      card.innerHTML = '<h2>1분 미션</h2><p class="ms-lead">' + LIMIT + '초 안에 미션 ' + plan().length + '개를 하고<br>포토부스에 골인하세요!</p><ul>' +
        (TOUCH ? '<li><b>왼쪽 원</b> 걷기</li><li><b>화면 끌기</b> 둘러보기</li><li><b>아래 단추</b> 쓰기</li>' : '<li><span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></span>걷기</li><li><span><kbd>마우스</kbd></span>둘러보기</li><li><span><kbd>E</kbd></span>조준한 것 쓰기</li>') + '</ul>' +
        '<p class="ms-best">' + (b.count ? '오늘 최고 기록 <b>' + b.score.toLocaleString() + '점</b> · 도전 ' + b.count + '번' : '오늘의 첫 도전이에요') + '</p><div class="ms-acts"><button class="btn primary big" data-ms="go" type="button">출발!</button><button class="btn" data-ms="close" type="button">다음에</button></div>';
      card.querySelector('[data-ms=go]').focus({ preventScroll: true });
    }
    function start() {
      timers.forEach(clearTimeout); timers = []; o.prepare(); quest.reset(); quest.game(true);
      ui.hidden = false; back.hidden = true; hud.hidden = false; o.stage.classList.remove('asking'); o.stage.classList.add('gaming'); map.setLabels(false); if (document.activeElement) document.activeElement.blur();
      Object.keys(map.doors).forEach(function (k) { if (map.doors[k].goal) map.toggleDoor(k); });
      if (!me.on) map.walk(true); else map.lock();
      Object.assign(me, { x: 3.84, z: -4.15, yaw: 0, pitch: -0.10, vx: 0, vz: 0, frozen: true, boost: 1.4 }); map.clearGuide(); map.sim.clear(3.84, -4.0, 1.9); hold(true);
      run = { list: plan(), left: LIMIT, score: 0, combo: 0, last: 0, sec: LIMIT, path: 0, dir: null }; phase = 'count'; pops.innerHTML = ''; tip.hidden = true; drawGoal(); drawClock(); drawScore();
      ['3', '2', '1', '출발!'].forEach(function (t, i) { later(function () { count.hidden = false; count.innerHTML = '<b>' + t + '</b>'; tone(i < 3 ? [[520, 0, 0.16]] : [[780, 0, 0.12], [1040, 0.09, 0.3]], 0.12); if (i === 3) later(function () { count.hidden = true; }, 550); if (i === 3) run.ready = true; }, 350 + i * 620); });
    }
    // 도장판을 받을 때까지 입구 앞자리를 비워 둔다
    function hold(on) { (map.sim.room.slots.info || []).forEach(function (s) { if (on ? !s.by : s.by === me) s.by = on ? me : null; }); }
    function drawClock() { var s = Math.max(0, Math.ceil(run.left)); clock.querySelector('b').textContent = s; clock.querySelector('.on').style.strokeDashoffset = 100 * (1 - run.left / LIMIT); clock.classList.toggle('hot', run.left <= 10); }
    function drawScore() { q('.ms-score b').textContent = run.score.toLocaleString(); }
    function complete(s) {
      if (!run || phase !== 'play' || s.done) return; s.done = true; if (s.id === 'card') hold(false);
      var used = LIMIT - run.left; run.combo = run.last && used - run.last < 9 ? run.combo + 1 : 1; run.last = used;
      var extra = Math.min(5, run.combo - 1) * 20; run.score += 100 + extra; pop('+' + (100 + extra), extra ? run.combo + '연속!' : ''); drawScore();
      tone([[660 + run.combo * 40, 0, 0.16], [990 + run.combo * 60, 0.09, 0.28]], 0.11); map.clearGuide(); run.path = 0; o.stage.classList.remove('asking');
      if (!current()) { finish(true); return; }
      if (s.tip) { tip.textContent = s.tip; tip.hidden = false; clearTimeout(tip.t); tip.t = setTimeout(function () { tip.hidden = true; }, 2600); } drawGoal();
    }
    function finish(goalIn) {
      phase = 'end'; me.frozen = true; me.keys = {}; pin.visible = false; turnL.hidden = turnR.hidden = ask.hidden = tip.hidden = true; map.clearGuide(); hold(false); o.stage.classList.add('asking');
      var bonus = goalIn ? Math.round(run.left) * 10 : 0, n = run.list.filter(function (s) { return s.done; }).length; run.score += bonus; drawScore();
      var r = run.score ? keep(run.score) : null; if (goalIn) party(); tone(goalIn ? [[523, 0, 0.2], [659, 0.12, 0.2], [784, 0.24, 0.2], [1047, 0.36, 0.6]] : [[440, 0, 0.25], [330, 0.2, 0.45]], 0.13);
      later(function () {
        if (document.pointerLockElement) document.exitPointerLock(); hud.hidden = true; back.hidden = false; o.fold();
        card.innerHTML = '<h2>' + (goalIn ? '골인!' : '시간 끝!') + '</h2><p class="ms-total">' + run.score.toLocaleString() + '<small>점</small></p><p class="ms-best">' + (!r ? '주황 화살표와 바닥의 선을 따라가 보세요' : r.count > 1 ? '오늘 ' + r.count + '번의 도전 중 <b>' + r.place + '등</b>' : '오늘의 첫 기록이에요') + (goalIn ? '<br>' + (LIMIT - run.left).toFixed(1) + '초 만에 골인 · 남은 시간 보너스 +' + bonus : r ? ' · 미션 ' + n + ' / ' + run.list.length : '') + '</p>' +
          '<ol>' + run.list.map(function (s) { return '<li class="' + (s.done ? 'done' : '') + '">' + esc(s.title.replace('!', '')) + '</li>'; }).join('') + '</ol>' +
          '<div class="ms-acts">' + (goalIn ? '<button class="btn primary big" data-ms="photo" type="button">기념사진 찍기</button><button class="btn" data-ms="go" type="button">다시 도전</button>' : '<button class="btn primary big" data-ms="go" type="button">다시 도전</button><button class="btn" data-ms="photo" type="button">기념사진 찍기</button>') + '<button class="btn" data-ms="walk" type="button">자유롭게 걷기</button><button class="btn" data-ms="home" type="button">처음으로</button></div>';
      }, goalIn ? 1100 : 700);
    }
    // 게임을 끝내고 보통 걷기로 돌아간다
    function stop() {
      timers.forEach(clearTimeout); timers = []; clearTimeout(tip.t); var was = phase !== 'off' && phase !== 'intro'; phase = 'off'; run = null; ui.hidden = hud.hidden = back.hidden = count.hidden = tip.hidden = ask.hidden = turnL.hidden = turnR.hidden = true; pops.innerHTML = '';
      hold(false); pin.visible = false; me.frozen = false; me.boost = 1; o.stage.classList.remove('gaming', 'asking'); if (was) { map.setLabels(true); map.clearGuide(); quest.game(false); }
    }
    card.addEventListener('click', function (e) {
      var b = e.target.closest('[data-ms]'); if (!b) return; var k = b.dataset.ms;
      if (k === 'go') start(); else if (k === 'close') { stop(); if (me.on) map.lock(); } else if (k === 'home') { stop(); o.home(); }
      else if (k === 'photo') { stop(); o.booth(); } else if (k === 'walk') { stop(); map.lock(); quest.say('', '이제 마음껏 둘러보세요. 도장을 4개 모으면 보상을 고르고, 빈 의자 앞에서는 F 로 앉을 수 있어요.', 7); }
    });
    function askBot() { var s = current(); if (phase !== 'play' || !s || s.id !== 'ask' || s.sent) return; s.sent = true; ask.hidden = true; o.ask('포토부스 어디야?'); later(function () { complete(s); }, 1000); later(function () { if (phase === 'play') o.fold(); }, 5200); }
    ask.addEventListener('click', askBot);
    root.addEventListener('keydown', function (e) { if (e.code === 'KeyQ' && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey && phase === 'play' && !/^(INPUT|TEXTAREA)$/.test((document.activeElement || {}).tagName || '')) { e.preventDefault(); askBot(); } });

    function by(id) { return run.list.filter(function (s) { return s.id === id; })[0]; }
    // E 를 눌렀을 때 먼저 불린다. 참을 돌려주면 원래 하던 일(사진 촬영 열기)을 하지 않는다
    function act(t) {
      if (phase === 'off' || phase === 'intro') return false; if (phase !== 'play') return true;
      if (t.kind === 'booth') { var s = current(); if (s.id === 'photo') complete(s); else { tip.textContent = '골인은 마지막에! 먼저 할 일: ' + s.title; tip.hidden = false; clearTimeout(tip.t); tip.t = setTimeout(function () { tip.hidden = true; }, 2600); tone([[300, 0, 0.18]], 0.1); } return true; }
      if (quest.isBusy()) return false;
      if (t.kind === 'fox') complete(by('fox')); else if (t.kind === 'door' && !t.door.goal) complete(by('door')); else if (t.kind === 'zone' && o.zone(t.zone).kind === 'wall') complete(by('show'));
      return false;
    }
    var v = new THREE.Vector3();
    function frame(dt, t) {
      if (phase !== 'play' && phase !== 'count') return; if (!me.on) return;
      var now = performance.now(), s = current(); if (!s) return;
      // 느린 컴퓨터에서도 눈높이로 다 내려온 뒤에 시간이 가기 시작한다
      if (phase === 'count' && run.ready && me.k >= 1) { phase = 'play'; me.frozen = false; prev = now; }
      if (phase === 'play') {
        run.left -= Math.min(0.5, (now - prev) / 1000); prev = now;
        run.list.forEach(function (k) { if (!k.done && k.test && k.test()) complete(k); }); if (phase !== 'play') return; s = current();
        var sec = Math.ceil(run.left); if (sec !== run.sec) { run.sec = sec; drawClock(); if (sec <= 10 && sec > 0) tone([[sec <= 3 ? 990 : 740, 0, 0.09]], 0.09, 'triangle'); }
        if (run.left <= 0) { run.left = 0; drawClock(); finish(false); return; }
      }
      pin.visible = !!s.look; if (s.look) { pin.position.set(s.look.x, s.look.y + 0.34 + Math.sin(t * 5) * 0.06, s.look.z); pin.rotation.y = t * 1.6; }
      // 바닥 안내선: 두 걸음 넘게 떨어져 있을 때만 그린다. 돌아야 할 쪽은 길의 조금 앞을 보고 정한다
      if (s.at && now - run.path > 260) {
        run.path = now; var far = Math.hypot(s.at.x - me.x, s.at.z - me.z); run.dir = s.look;
        if (far > 1.7) { if (!me.guide) map.guideAt(s.at); var P = map.sim.room.ways.between(me, s.at), i = 1, gone = 0; while (i < P.length - 1 && (gone += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])) < 1.4) i++; if (far > 2.6) run.dir = { x: P[i][0], z: P[i][1] }; } else if (me.guide) map.clearGuide();
      }
      var d = s.at && run.dir ? Math.atan2(run.dir.x - me.x, run.dir.z - me.z) - me.yaw : 0; d = Math.atan2(Math.sin(d), Math.cos(d)); var lost = Math.abs(d) > 0.62;
      if (turnL.hidden !== !(lost && d > 0)) turnL.hidden = !(lost && d > 0); if (turnR.hidden !== !(lost && d < 0)) turnR.hidden = !(lost && d < 0);
    }
    map.onFrame(frame);
    return { open: open, start: start, stop: stop, act: act, best: best, isOn: function () { return phase !== 'off'; }, state: function () { return { phase: phase, run: run }; }, plan: plan };
  }
  root.CODEON_MISSION = { create: create };
})(typeof self !== 'undefined' ? self : this);
