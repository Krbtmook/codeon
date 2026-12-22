/*
 * lab.js — "작동 원리 크게 보기" 화면
 * ------------------------------------------------------------
 * 질문 하나가 답이 되기까지를 5단계로 천천히 보여 줍니다.
 * 신경망 그림의 점 밝기와 선 굵기는 장식이 아니라, 그 질문을 실제로 계산한 값입니다.
 *   점: 뉴런이 반응한 세기 / 선: 앞 뉴런의 값 × 가중치 (주황 = 올리는 신호, 파랑 = 낮추는 신호)
 */
(function (root) {
  'use strict';
  function create(o) {
    var NLP = o.NLP, bot = o.bot, LABEL = o.labels, esc = o.esc, el = o.el, model = bot.model;
    var EXAMPLES = ['치동에프시 어디야?', '창가 쪽에 뭐 있어?', '게임 하고 싶어', '시간이 5분밖에 없어', '나랑 사귈래?', '택배 언제 와?'];
    var STEPS = [
      { t: '중요한 말 찾기', d: '팀 이름, 분야, 주제, 자리 번호를 찾아 기호로 바꿔요. 그러면 신경망은 "무엇을 묻는지"만 배우면 돼요. 이름을 조금 틀리게 써도 글자의 자음·모음을 비교해서 찾아내요.' },
      { t: '조각으로 쪼개기', d: '문장을 글자 1~3개짜리 조각으로 쪼개 숫자로 바꿔요. 진한 조각일수록 이번 판단에 큰 영향을 줬어요. 조각을 하나씩 빼고 다시 계산해서 잰 값이에요.' },
      { t: '신경망 계산', d: '조각들의 신호가 은닉층 두 개를 지나가요. 밝은 점은 강하게 반응한 뉴런, 주황 선은 확률을 올리는 신호, 파란 선은 낮추는 신호예요. 모두 이 질문을 실제로 계산한 값이에요.' },
      { t: '확률 비교', d: '질문의 뜻(의도) ' + model.K + '가지의 확률이 나와요. 찾아 둔 이름과 맞는 의도는 올리고, 안 맞는 의도는 낮춰요.' },
      { t: '답 고르기', d: '' }
    ];
    var step = 0, timer = null, D = null, net = null, raf = 0, t0 = 0, shown = 0;
    el.innerHTML =
      '<form class="lab-ask" autocomplete="off"><label class="sr-only" for="labQ">작동 원리를 볼 질문</label><input id="labQ" type="text" maxlength="80" placeholder="질문을 바꿔 보세요"><button class="btn primary" type="submit">살펴보기</button></form>' +
      '<div class="lab-ex">' + EXAMPLES.map(function (q) { return '<button type="button" data-ex>' + q + '</button>'; }).join('') + '</div>' +
      '<ol class="lab-steps">' + STEPS.map(function (s, i) { return '<li><button type="button" data-step="' + i + '"><b>' + (i + 1) + '</b>' + s.t + '</button></li>'; }).join('') + '</ol>' +
      '<p class="lab-say" aria-live="polite"></p>' +
      '<div class="lab-grid"><section class="lab-in"><h4>질문</h4><div class="sentence"></div><h4>글자 조각</h4><div class="grams"></div></section>' +
      '<section class="lab-net"><canvas></canvas><div class="cap"><span>글자 조각</span><span>은닉층 1<br>뉴런 ' + model.H1 + '개</span><span>은닉층 2<br>뉴런 ' + model.H2 + '개</span><span>뜻(의도)</span></div></section>' +
      '<section class="lab-out"><h4>확률이 높은 뜻 5개</h4><div class="bars"></div><h4>결정</h4><div class="verdict"></div></section></div>' +
      '<div class="lab-foot"><div class="lab-nav"><button type="button" class="btn small" data-go="-1">이전</button><button type="button" class="btn small" data-go="1">다음</button><button type="button" class="btn small" data-replay>처음부터 다시</button></div><span class="facts"></span></div>';
    var $ = function (s) { return el.querySelector(s); }, cv = $('canvas'), g = cv.getContext('2d');
    var m = model.meta || {};
    $('.facts').textContent = '직접 학습시킨 문장 ' + (m.samples || 0).toLocaleString() + '개 · 글자 조각 ' + model.V.toLocaleString() + '개 · 처음 보는 시험 질문 ' + (m.freshCount || m.testCount || '-') + '개 중 ' + (m.freshAccuracy || m.testAccuracy || '-') + '% 정답';

    function pretty(x) { return x.replace(/\^/g, '⟨').replace(/\$/g, '⟩').replace(/Ⓣ/g, '[팀]').replace(/Ⓕ/g, '[분야]').replace(/Ⓖ/g, '[주제]').replace(/Ⓢ/g, '[자리]'); }

    // 이 질문에서 실제로 세게 흐른 신호만 골라 둔다
    function buildNet(d) {
      var H1 = model.H1, H2 = model.H2, K = model.K, f = d.feat, inf = NLP.influence(model, f, d.classIndex);
      var ins = f.idx.map(function (j) { return { j: j, g: model.vocab[j], w: inf[model.vocab[j]] || 0 }; }).sort(function (a, b) { return Math.abs(b.w) - Math.abs(a.w); });
      var max = ins.length ? Math.max(1e-6, Math.abs(ins[0].w)) : 1;
      var top = ins.slice(0, 11), outs = d.ranked.slice(0, 5).map(function (r) { return { k: model.intents.indexOf(r.intent), p: r.p, name: LABEL[r.intent] || r.intent }; });
      var h1 = d.hidden1, h2 = d.hidden2, A = [], B = [], C = [], i, j, k;
      top.forEach(function (n, a) { for (j = 0; j < H1; j++) if (h1[j] > 0) A.push({ a: a, b: j, v: model.W1[n.j * H1 + j] * f.val }); });
      for (j = 0; j < H1; j++) if (h1[j] > 0) for (k = 0; k < H2; k++) if (h2[k] > 0) B.push({ a: j, b: k, v: h1[j] * model.W2[j * H2 + k] });
      for (k = 0; k < H2; k++) if (h2[k] > 0) outs.forEach(function (o2, c) { C.push({ a: k, b: c, v: h2[k] * model.W3[k * K + o2.k] }); });
      function strong(list, n) { list.sort(function (x, y) { return Math.abs(y.v) - Math.abs(x.v); }); list = list.slice(0, n); var mx = list.length ? Math.abs(list[0].v) : 1; list.forEach(function (l) { l.s = Math.abs(l.v) / mx; }); return list; }
      function norm(v) { var mx = Math.max.apply(null, v.concat(1e-6)); return v.map(function (x) { return x / mx; }); }
      return { ins: top, max: max, inf: inf, outs: outs, h1: norm(h1), h2: norm(h2), L: [strong(A, 80), strong(B, 90), strong(C, 45)] };
    }

    function layout(w, h) {
      var top = 14, H = h - 28, xs = [w * 0.15, w * 0.40, w * 0.66, w * 0.80];
      function grid(n, cols, x, gap) { var rows = Math.ceil(n / cols), out = []; for (var i = 0; i < n; i++) out.push([x + (i % cols - (cols - 1) / 2) * gap, top + (Math.floor(i / cols) + 0.5) / rows * H]); return out; }
      var gap = Math.min(16, w * 0.026);
      return [net.ins.map(function (n, i) { return [xs[0], top + (i + 0.5) / net.ins.length * H]; }), grid(model.H1, 4, xs[1], gap), grid(model.H2, 2, xs[2], gap * 1.25), net.outs.map(function (n, i) { return [xs[3], top + (i + 0.5) / net.outs.length * H]; })];
    }
    function draw(now) {
      raf = 0;
      if (el.closest('[hidden]') || !net) return;
      var dpr = Math.min(2, root.devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight;
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
      g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
      var P = layout(w, h), ph = step < 1 ? 0 : step === 1 ? 0.0001 : step === 2 ? Math.min(3.2, (now - t0) / 850) : 3.2;   // 0 → 3: 신호가 어디까지 갔는지
      net.L.forEach(function (list, li) {
        var u = Math.max(0, Math.min(1, ph - li)); if (!u) return;
        list.forEach(function (l) {
          var a = P[li][l.a], b = P[li + 1][l.b], col = l.v > 0 ? '242,129,29' : '74,125,196', x = a[0] + (b[0] - a[0]) * u, y = a[1] + (b[1] - a[1]) * u;
          g.strokeStyle = 'rgba(' + col + ',' + (0.05 + 0.5 * l.s * l.s).toFixed(3) + ')'; g.lineWidth = 0.4 + 2.2 * l.s; g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(x, y); g.stroke();
          var flow = u < 1 ? null : ((now / 1500 + l.a * 0.13 + l.b * 0.07) % 1);
          if (step === 2 && l.s > 0.35) { var q = flow === null ? 1 : flow; g.fillStyle = 'rgba(' + col + ',0.9)'; g.beginPath(); g.arc(a[0] + (x - a[0]) * q, a[1] + (y - a[1]) * q, 1.6 + 1.2 * l.s, 0, 7); g.fill(); }
        });
      });
      function dot(p, r, v, on) { g.beginPath(); g.arc(p[0], p[1], r, 0, 7); g.fillStyle = on ? 'rgba(' + Math.round(31 + 211 * v) + ',' + Math.round(42 + 87 * v) + ',' + Math.round(68 - 39 * v) + ',' + (0.16 + 0.84 * v).toFixed(2) + ')' : 'rgba(31,42,68,0.10)'; g.fill(); }
      var r = Math.min(6, w * 0.0095);
      P[1].forEach(function (p, i) { dot(p, r, net.h1[i], ph >= 1); });
      P[2].forEach(function (p, i) { dot(p, r * 1.2, net.h2[i], ph >= 2); });
      var fs = Math.max(11, Math.min(14, w * 0.024)); g.textBaseline = 'middle';
      net.ins.forEach(function (n, i) { var p = P[0][i], v = Math.abs(n.w) / net.max; if (step < 1) return; dot(p, r, v, true); g.fillStyle = '#1F2A44'; g.textAlign = 'right'; g.font = (v > 0.5 ? '700 ' : '500 ') + fs + 'px Pretendard, "Malgun Gothic", sans-serif'; g.fillText(pretty(n.g), p[0] - r - 6, p[1]); });
      net.outs.forEach(function (n, i) { var p = P[3][i], on = ph >= 3; dot(p, 4 + 7 * (on ? Math.sqrt(n.p) : 0), on ? Math.min(1, 0.25 + n.p) : 0, on); g.fillStyle = on ? '#1F2A44' : 'rgba(31,42,68,0.35)'; g.textAlign = 'left'; g.font = (i === 0 && on ? '700 ' : '500 ') + fs + 'px Pretendard, "Malgun Gothic", sans-serif'; g.fillText(n.name, p[0] + 15, p[1]); });
      if (step === 2) raf = requestAnimationFrame(draw);
    }
    function redraw() { if (!raf) raf = requestAnimationFrame(draw); }

    function render() {
      var d = D, ents = d.entities.slice(), sent = '';
      Array.prototype.forEach.call(d.masked, function (ch) {
        var ty = ch === NLP.PH.T ? 'T' : ch === NLP.PH.F ? 'F' : ch === NLP.PH.G ? 'G' : ch === NLP.PH.S ? 'S' : null;
        if (ty) { var e = ents.shift(); sent += '<span class="ent ' + ty + '">' + esc(e ? e.name : '') + (e && e.fuzzy ? '<small>"' + esc(e.text) + '" 고쳐 읽음</small>' : '') + '</span>'; } else sent += esc(ch);
      });
      $('.sentence').innerHTML = sent || '(읽을 수 있는 글자가 없어요)';
      var seen = {}; $('.lab-in .grams').innerHTML = d.feat.grams.filter(function (x) { if (seen[x]) return false; seen[x] = 1; return true; }).map(function (x) { return { g: x, w: net.inf[x] }; }).sort(function (a, b) { return Math.abs(b.w || 0) - Math.abs(a.w || 0); }).slice(0, 34).map(function (x) {
        if (x.w === undefined) return '<span class="unk" title="학습할 때 본 적 없는 조각">' + esc(pretty(x.g)) + '</span>';
        var v = Math.min(1, Math.abs(x.w) / net.max), c = x.w >= 0 ? '242,129,29' : '74,125,196';
        return '<span style="background:rgba(' + c + ',' + (0.06 + 0.7 * v).toFixed(2) + ')">' + esc(pretty(x.g)) + '</span>'; }).join('');
      var raw = {}; d.raw.forEach(function (r) { raw[r.intent] = r.p; });
      $('.bars').innerHTML = d.ranked.slice(0, 5).map(function (r, i) { return '<div class="bar' + (i ? '' : ' win') + '"><span class="name">' + esc(LABEL[r.intent] || r.intent) + '</span><span class="track"><span class="fill" data-w="' + (r.p * 100).toFixed(1) + '"></span></span><span class="pct">' + (r.p * 100).toFixed(1) + '%</span></div>'; }).join('') + '<span class="limit">' + Math.round(d.minConfidence * 100) + '%를 넘어야 답해요</span>';
      var pct = Math.round(d.confidence * 100), why = d.reason === 'dnn' && d.chosen === 'oos' ? '"범위 밖 질문"일 확률이 ' + pct + '%예요. 그래서 아는 척하지 않고 모른다고 답해요.' : d.reason === 'dnn' ? '확신도 ' + pct + '%로 기준 ' + Math.round(d.minConfidence * 100) + '%를 넘었어요.' : d.reason === 'entity-only' ? '이름이나 자리만 적어서, 그곳을 소개해요.' : d.reason === 'low-confidence+entity' ? '확신도는 ' + pct + '%로 낮지만, 찾아 둔 이름으로 답해요.' : d.reason === 'manners' ? '거친 말이나 위험한 말은 신경망에 맡기지 않고 정해 둔 규칙으로 먼저 걸러요.' : d.reason === 'rule' ? '계산이나 놀이처럼 답이 정해진 것은 간단한 규칙으로 답해요.' : d.reason === 'playful' ? '확신도는 ' + pct + '%로 낮지만 부스 질문일 가능성도 낮아서, 장난으로 보고 답해요.' : d.reason === 'booth-word' ? '장난처럼 보여도 부스에서 쓰는 말이 있어서, 부스 질문으로 답해요.' : d.reason === 'ask-back' ? '확신도 ' + pct + '%로 기준보다 낮아요. 그래서 짐작한 뜻을 되물어요.' : '확신도 ' + pct + '%라 아는 척하지 않고 모른다고 답해요.';
      $('.verdict').innerHTML = '<b>' + esc(LABEL[d.chosen] || d.chosen) + '</b><p>' + why + '</p><div class="ans">' + D.answer + '</div>';
      STEPS[4].d = why + (d.chosen === 'oos' || d.chosen === 'ask_back' ? '' : ' 답의 내용은 행사 자료에서 꺼내 쓰기 때문에, 없는 말을 지어내지 않아요.');
    }
    function show(i) {
      step = Math.max(0, Math.min(4, i)); t0 = performance.now();
      el.dataset.step = step;
      Array.prototype.forEach.call(el.querySelectorAll('[data-step]'), function (b) { var k = Number(b.dataset.step); b.setAttribute('aria-current', String(k === step)); b.classList.toggle('done', k < step); });
      $('.lab-say').textContent = STEPS[step].d;
      Array.prototype.forEach.call(el.querySelectorAll('.fill'), function (f) { f.style.width = step >= 3 ? f.dataset.w + '%' : '0'; });
      redraw();
    }
    function stop() { clearTimeout(timer); timer = null; }
    function play() { stop(); show(0); (function next() { timer = setTimeout(function () { if (step >= 4) return; show(step + 1); next(); }, step === 2 ? 4600 : 2900); })(); }
    function ask(text) {
      text = String(text || '').trim() || EXAMPLES[0];
      $('#labQ').value = text;
      var r = bot.ask(text); D = r.debug; D.answer = r.html.replace(/<button[^>]*>/g, '<b>').replace(/<\/button>/g, '</b>');
      net = buildNet(D); render(); play();
    }
    el.addEventListener('submit', function (e) { e.preventDefault(); ask($('#labQ').value); });
    el.addEventListener('click', function (e) {
      var b = e.target.closest('button'); if (!b) return;
      if (b.hasAttribute('data-ex')) ask(b.textContent);
      else if (b.dataset.step) { stop(); show(Number(b.dataset.step)); }
      else if (b.dataset.go) { stop(); show(step + Number(b.dataset.go)); }
      else if (b.hasAttribute('data-replay')) play();
    });
    root.addEventListener('resize', function () { if (net) redraw(); });
    return { ask: ask, stop: stop, show: function (i) { stop(); show(i); }, info: function () { return { step: step, lines: net ? net.L.map(function (l) { return l.length; }) : [] }; } };
  }
  root.CODEON_LAB = { create: create };
})(typeof self !== 'undefined' ? self : this);
