/*
 * booth.js — 태블릿으로 네 컷 사진 찍어 보기
 * ------------------------------------------------------------
 * 3D 교실의 촬영 태블릿을 누르면 열립니다. 흐름: 틀 고르기 → 네 컷 촬영 → 대기번호 → 프린터에서 사진이 나옴 → 저장.
 * 실제 포토부스를 보여 주기 위한 체험판입니다. 종이로 인화하지 않고, 찍은 사진은 어디에도 보내거나 저장하지 않으며 창을 닫으면 사라집니다.
 * 태블릿에 다가가는 움직임과 프린터 장면은 map3d.js 의 booth 가, 숫자(카운트다운 등)는 data.js 의 photoBooth 가 맡습니다.
 */
(function (root) {
  'use strict';
  function create(o) {
    var DATA = o.DATA, map = o.map, stage = o.stage, SET = DATA.photoBooth, FRAMES = DATA.photoFrames || [], run = 0, count = 0;
    var open = false, stream = null, shots = [], sheet = null, frame = FRAMES[0] ? FRAMES[0].id : '', number = '', sample = false, follow = 0, audio = null, giveUp = 0;
    var el = document.createElement('section'); el.className = 'booth'; el.hidden = true; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', '네 컷 사진 찍어 보기');
    el.innerHTML = '<div class="booth-pad"></div><p class="booth-say" role="status" hidden></p>'; stage.appendChild(el);
    var pad = el.firstChild, say = el.lastChild;
    function $(q) { return el.querySelector(q); }
    function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
    function wait(ms, me) { return new Promise(function (ok, no) { setTimeout(function () { if (me === run) ok(); else no('closed'); }, ms); }); }
    function frameDef() { return FRAMES.filter(function (f) { return f.id === frame; })[0] || { id: '', name: '' }; }
    function top(name) { return '<header><b>' + name + '</b><button type="button" class="booth-x" data-do="close">닫기</button></header>'; }

    // 사진 틀 그림. 파일을 두 번 눌러 연 화면에서도 합성할 수 있게 글자로 바꿔 둔 것을 쓴다 (처음 열 때 한 번만 읽는다)
    var packed = null;
    function pack() {
      if (!packed) packed = new Promise(function (ok) {
        if (root.CODEON_FRAMES) { ok(); return; }
        var s = document.createElement('script'); s.src = 'js/frame-data.js'; s.onload = s.onerror = function () { ok(); }; document.head.appendChild(s);
      });
      return packed;
    }
    function picture(src) { return new Promise(function (ok) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = function () { ok(null); }; i.src = src; }); }

    // ---------- 화면 ----------
    function showStart() {
      var f = frameDef();
      pad.innerHTML = top('네 컷 사진') + '<div class="booth-main"><img class="booth-frame" src="' + esc(f.file) + '" alt="' + esc(f.name) + '"></div>' +
        '<p class="booth-name">' + esc(f.name) + '</p><div class="booth-strip" role="group" aria-label="사진 틀 고르기">' + FRAMES.map(function (q) {
          return '<button type="button" data-frame="' + q.id + '" aria-pressed="' + (q.id === frame) + '" aria-label="' + esc(q.name) + '"><img src="' + esc(q.file) + '" alt=""></button>';
        }).join('') + '</div><button type="button" class="booth-go" data-do="shoot">사진 찍기</button><p class="booth-note">종이로는 나오지 않는 체험용이에요.<br>찍은 사진은 창을 닫으면 사라져요.</p>';
    }
    function showProblem(text) {
      pad.innerHTML = top('카메라를 켜지 못했어요') + '<div class="booth-main booth-problem"><p>' + text + '</p></div><button type="button" class="booth-go" data-do="shoot">다시 해 보기</button><button type="button" class="booth-sub" data-do="sample">예시 사진으로 보기</button>';
      pad.querySelector('.booth-go').focus();
    }
    function showShoot() {
      pad.innerHTML = top('<span data-n>1</span> / ' + SET.slots.length) + '<div class="booth-main"><div class="booth-view"><video playsinline muted></video><canvas width="500" height="660" hidden></canvas><i class="booth-flash"></i><b class="booth-num" aria-live="assertive"></b></div></div>' +
        '<div class="booth-cuts">' + SET.slots.map(function (_, i) { return '<span>' + (i + 1) + '</span>'; }).join('') + '</div><p class="booth-note">' + (sample ? '예시 사진으로 보여 드리는 중이에요' : '카메라를 보고 포즈를 바꿔 보세요') + '</p>';
    }
    function showNumber() {
      pad.innerHTML = top('촬영 끝') + '<div class="booth-main"><div class="booth-ticket"><span>대기번호</span><strong>' + number + '</strong><em>인화를 준비하고 있어요</em></div></div><p class="booth-note">곧 프린터에서 사진이 나와요</p>';
    }
    function showResult() {
      el.classList.remove('printing'); el.classList.add('result'); say.hidden = true;
      pad.style.cssText = '';
      pad.innerHTML = '<img src="' + sheet.toDataURL('image/jpeg', 0.92) + '" alt="방금 찍은 네 컷 사진"><div class="booth-end"><span>' + number + '번</span><h3>인화가 끝났어요</h3><p>실제 포토부스에서는 이 번호가 뜨면 사진을 받아요.</p>' +
        '<button type="button" class="btn primary" data-do="save">사진 저장하기</button><button type="button" class="btn" data-do="again">다시 찍기</button><button type="button" class="btn" data-do="close">닫기</button></div>';
      pad.querySelector('[data-do=save]').focus({ preventScroll: true });
    }

    // ---------- 카메라 ----------
    function stopCamera() { if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); stream = null; }
    function why(e) {
      var n = e && e.name;
      if (n === 'NotAllowedError' || n === 'SecurityError') return '카메라 사용이 막혀 있어요.<br>주소창 옆의 카메라 표시를 눌러 허용한 뒤 다시 해 보세요.';
      if (n === 'NotFoundError' || n === 'OverconstrainedError') return '연결된 카메라를 찾지 못했어요.<br>카메라가 꽂혀 있는지 확인해 주세요.';
      if (n === 'NotReadableError' || n === 'AbortError') return '다른 프로그램이 카메라를 쓰고 있어요.<br>그 프로그램을 끄고 다시 해 보세요.';
      return '이 브라우저에서는 카메라를 쓸 수 없어요.<br>크롬이나 엣지로 열어 주세요.';
    }
    function click() {
      try {
        audio = audio || new (root.AudioContext || root.webkitAudioContext)(); audio.resume();
        [0, 0.07].forEach(function (at, k) {
          var n = Math.floor(audio.sampleRate * 0.035), b = audio.createBuffer(1, n, audio.sampleRate), d = b.getChannelData(0), s = audio.createBufferSource(), g = audio.createGain();
          for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 5);
          s.buffer = b; g.gain.value = k ? 0.22 : 0.32; s.connect(g); g.connect(audio.destination); s.start(audio.currentTime + at);
        });
      } catch (e) { /* 소리가 안 나와도 촬영은 계속한다 */ }
    }

    // ---------- 촬영 → 합성 → 대기번호 → 인화 ----------
    function shoot(useSample) {
      var me = ++run, video, view, w = SET.slots[0][2], h = SET.slots[0][3];
      stopCamera(); shots = []; sample = !!useSample; el.classList.remove('result', 'printing'); o.busy();
      if (!sample) pad.querySelectorAll('.booth-go').forEach(function (b) { b.disabled = true; b.textContent = '카메라를 켜는 중'; });
      var ready = sample ? Promise.resolve(null) : root.navigator.mediaDevices && root.navigator.mediaDevices.getUserMedia ?
        root.navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 960 } } }) : Promise.reject(null);
      ready.then(function (s) {
        if (me !== run) { if (s) s.getTracks().forEach(function (t) { t.stop(); }); throw 'closed'; }
        stream = s; showShoot(); video = $('video'); view = $('canvas');
        if (s) { video.srcObject = s; return video.play().then(function () { return wait(500, me); }); }
        video.hidden = true; view.hidden = false; pose(view, 0); return wait(300, me);
      }).then(function () {
        var chain = Promise.resolve();
        SET.slots.forEach(function (_, i) { chain = chain.then(function () { return one(i); }); });
        return chain;
      }).then(function () { return Promise.all([compose(), wait(300, me)]); }).then(function () {
        if (me !== run) throw 'closed';
        stopCamera(); shots = []; count++; number = '체험 ' + (count < 10 ? '0' : '') + count; showNumber(); o.busy();
        return wait(SET.numberSeconds * 1000, me);
      }).then(function () {
        o.busy(); pad.innerHTML = ''; pad.style.cssText = ''; el.classList.add('printing'); say.hidden = false; tell(-1);
        map.booth.print(sheet, function (n) { if (me === run) tell(n); }, function () { if (me === run) { o.busy(); showResult(); } });
      }).catch(function (e) { if (e === 'closed' || me !== run) return; stopCamera(); showProblem(why(e)); });

      function pose(c, i) { var g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height); root.CODEON_REAL.sampleView(g, 0, 0, c.width, c.height, 1, i % 3, 0.6); }
      function one(i) {
        var num = $('.booth-num'), chain = Promise.resolve();
        $('[data-n]').textContent = i + 1; el.querySelectorAll('.booth-cuts span')[i].classList.add('on'); if (sample) pose(view, i);
        for (var k = SET.countdown; k >= 1; k--) (function (k) { chain = chain.then(function () { num.textContent = k; num.style.animation = 'none'; void num.offsetWidth; num.style.animation = ''; return wait(1000, me); }); })(k);
        return chain.then(function () {
          num.textContent = '';
          var c = document.createElement('canvas'), g; c.width = w; c.height = h; g = c.getContext('2d');
          if (sample) g.drawImage(view, 0, 0, w, h);
          else {      // 거울처럼 보이던 그대로, 칸의 비율에 맞춰 가운데를 자른다
            var vw = video.videoWidth, vh = video.videoHeight, s = Math.max(w / vw, h / vh);
            g.translate(w, 0); g.scale(-1, 1); g.drawImage(video, (w - vw * s) / 2, (h - vh * s) / 2, vw * s, vh * s);
          }
          shots.push(c); click();
          var f = $('.booth-flash'), cut = el.querySelectorAll('.booth-cuts span')[i], t = document.createElement('canvas');
          f.classList.remove('go'); void f.offsetWidth; f.classList.add('go');
          t.width = w / 4; t.height = h / 4; t.getContext('2d').drawImage(c, 0, 0, t.width, t.height); cut.textContent = ''; cut.appendChild(t); cut.classList.remove('on');
          return wait(SET.gapSeconds * 1000, me);
        });
      }
    }
    function compose() {
      var f = frameDef();
      return pack().then(function () { return picture((root.CODEON_FRAMES || {})[f.id] || f.file); }).then(function (img) {
        sheet = document.createElement('canvas'); sheet.width = SET.size[0]; sheet.height = SET.size[1]; var g = sheet.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0, 0, sheet.width, sheet.height); if (img) g.drawImage(img, 0, 0, sheet.width, sheet.height);
        SET.slots.forEach(function (s, i) { g.drawImage(shots[i], s[0], s[1], s[2], s[3]); });
      });
    }
    function tell(n) {
      say.innerHTML = '<b>' + number + '번</b> <span>인화 중</span>' + ['노랑', '자홍', '청록', '코팅'].map(function (c, i) { return '<i class="' + (i < n ? 'done' : i === n ? 'on' : '') + '">' + c + '</i>'; }).join('');
    }
    function save() {
      sheet.toBlob(function (b) {
        var a = document.createElement('a'), u = URL.createObjectURL(b); a.href = u; a.download = '코드온_네컷_' + number.replace(' ', '') + '.jpg'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 5000);
      }, 'image/jpeg', 0.94);
    }

    // ---------- 열고 닫기 ----------
    // 태블릿 화면이 보이는 자리에 단추와 글자를 겹친다. 좁은 화면에서는 전체를 쓴다
    function place() {
      if (!open) return;
      follow = requestAnimationFrame(place);
      if (el.classList.contains('printing') || el.classList.contains('result')) return;
      var W = el.clientWidth, H = el.clientHeight, small = root.matchMedia('(max-width: 900px)').matches, r = small ? null : map.booth.rect();
      el.classList.toggle('full', small);
      if (small) { var w = Math.min(W, H * 0.62); pad.style.cssText = 'left:' + (W - w) / 2 + 'px;top:0;width:' + w + 'px;height:' + H + 'px;font-size:' + Math.min(w / 25, H / 42) + 'px'; }
      else pad.style.cssText = 'left:' + r.x.toFixed(1) + 'px;top:' + r.y.toFixed(1) + 'px;width:' + r.w.toFixed(1) + 'px;height:' + r.h.toFixed(1) + 'px;font-size:' + (r.w / 30).toFixed(2) + 'px';
      if (!el.classList.contains('ready') && (small || r.near || performance.now() > giveUp)) { el.classList.add('ready'); var b = $('.booth-go'); if (b) b.focus({ preventScroll: true }); }
    }
    function start() {
      if (open || !FRAMES.length) return;
      open = true; run++; el.className = 'booth'; el.hidden = false; stage.classList.add('boothing'); giveUp = performance.now() + 3500;
      map.booth.enter(); showStart(); say.hidden = true; pack(); cancelAnimationFrame(follow); place(); o.busy();
    }
    function close() {
      if (!open) return;
      open = false; run++; stopCamera(); shots = []; sheet = null; pad.innerHTML = ''; el.hidden = true; el.className = 'booth'; stage.classList.remove('boothing'); cancelAnimationFrame(follow); map.booth.exit();
      if (o.closed) o.closed();
    }
    el.addEventListener('click', function (e) {
      var f = e.target.closest('[data-frame]'), b = e.target.closest('[data-do]');
      if (f) {
        frame = f.dataset.frame; var d = frameDef(); $('.booth-frame').src = d.file; $('.booth-frame').alt = d.name; $('.booth-name').textContent = d.name;
        el.querySelectorAll('[data-frame]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === f)); });
      } else if (b) {
        var k = b.dataset.do;
        if (k === 'close') close(); else if (k === 'shoot') shoot(false); else if (k === 'sample') shoot(true); else if (k === 'save') save();
        else if (k === 'again') { run++; sheet = null; el.className = 'booth'; giveUp = performance.now() + 3500; map.booth.enter(); showStart(); }
      }
    });
    document.addEventListener('keydown', function (e) { if (open && e.key === 'Escape') { e.preventDefault(); close(); } });
    return { open: start, close: close, isOpen: function () { return open; } };
  }
  root.CODEON_BOOTH = { create: create };
})(typeof self !== 'undefined' ? self : this);
