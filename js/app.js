/*
 * app.js — 화면 전체를 이어 주는 부분
 * ------------------------------------------------------------
 * 챗봇(chatbot.js)의 답을 채팅창에 그리고, 답에 딸린 지시(actions)를 3D 지도(map3d.js)에 전달합니다.
 * 행사 안내 창, 구역 상세 카드, 작동 원리 화면, 부스 상태, 피드백, 자동 초기화도 여기서 다룹니다. 관리자 패널의 화면은 admin.js 에 있습니다.
 */
(function () {
  'use strict';
  var DATA = window.CODEON_DATA, NLP = window.CODEON_NLP, MODEL = window.CODEON_MODEL, STORE = window.CODEON_STORE;

  // ---------- 설정 ----------
  var IDLE_RESET_SEC = 120;     // 이 시간(초) 동안 아무도 안 만지면 첫 화면으로 돌아감. 관리자 > 설정에서 바꿀 수 있음 (0 이면 끔)
  var ADMIN_IDLE_SEC = 300;     // 관리자 패널이 열려 있을 때는 최소 이만큼 기다림
  var TOUR_STEP_MS = 4300;      // 투어에서 한 곳에 머무는 시간
  var MAX_VISITORS = 80;        // 방문자 모형 최대 수
  var KEY = {
    settings: 'codeon.settings',     // 관리자 설정 (자리 배정, 방문 인원, 부스 상태, 비밀번호 해시)
    feedback: 'codeon.feedback',     // 답변 피드백
    unanswered: 'codeon.unanswered', // 못 알아들은 질문
    hideAdmin: 'codeon.hideAdminButton',
    session: 'codeon.admin'          // 로그인 상태 (탭을 닫으면 사라짐)
  };

  var $ = function (id) { return document.getElementById(id); };
  var esc = window.CODEON_CHATBOT.esc;
  var state = { part: 1, tour: null, explain: false, lastDebug: null, idleTimer: null, loginFails: 0, loginLockUntil: 0 };   // part 는 지금 화면에 보이는 부

  // ---------- 관리자 설정 읽기 ----------
  // 우선순위: data.js 기본값 → data.js 의 saved(붙여넣은 설정 코드) → 이 브라우저에 저장된 값
  var BLOCKS = ['A', 'B', 'C', 'D'], WALLS = ['1', '2', '3', '4'];
  var DEFAULT_ASSIGN = JSON.parse(JSON.stringify(DATA.assignment));
  var expIds = DATA.teams.filter(function (t) { return t.type === 'exp'; }).map(function (t) { return t.id; });
  var exhIds = DATA.teams.filter(function (t) { return t.type === 'exh'; }).map(function (t) { return t.id; });
  // 부스 상태: { 팀 id 또는 구역 id: 'busy' | 'stop' }. 적혀 있지 않으면 바로 갈 수 있는 곳이다.
  var STATUS_LABEL = { ok: '바로 가능', busy: '대기 있음', stop: '잠시 중단' };
  var STATUS_KEYS = expIds.concat(DATA.zones.filter(function (z) { return z.kind === 'career' || z.kind === 'photo'; }).map(function (z) { return z.id; }));
  /*
   * settings: 관리자가 바꾸는 값
   *   livePart 지금 실제로 운영하는 부 (방문자가 화면에서 고른 부 state.part 와 다를 수 있다)
   *   status / statusAt 부스 상태와 표시한 시각 · notice 공지 한 줄 · texts 고친 팀 설명 · idle 첫 화면으로 돌아가는 시간(초) · people 사람 모형 보이기(all/staff/none)
   */
  function freshSettings() { return { visitors: DATA.settings.visitors, livePart: 1, status: {}, statusAt: {}, notice: '', texts: {}, idle: IDLE_RESET_SEC, people: 'all', passHash: DATA.settings.adminPasswordHash }; }
  var settings = freshSettings();
  // 팀 설명의 원래 글 (고친 글을 지우면 여기로 돌아간다)
  var TEXT_KEYS = ['topic', 'desc', 'how'], ORIGINAL = {};
  DATA.teams.forEach(function (t) { ORIGINAL[t.id] = { topic: t.topic, desc: t.desc, how: t.how }; });
  // settings.texts 를 팀 자료에 반영한다. 원래 글과 같아진 것은 "고침" 목록에서 뺀다.
  function applyTexts() {
    DATA.teams.forEach(function (t) {
      var o = ORIGINAL[t.id], mine = settings.texts[t.id];
      TEXT_KEYS.forEach(function (k) {
        if (mine && mine[k] === o[k]) delete mine[k];
        t[k] = mine && mine[k] ? mine[k] : o[k];
      });
      if (mine && !Object.keys(mine).length) delete settings.texts[t.id];
    });
  }
  STORE.remove('codeon.stats');   // 예전 버전의 검색 횟수 기록은 더 이상 쓰지 않는다

  // 배정이 올바른지 검사: 체험형 8팀이 8자리에 한 번씩, 전시형 4팀이 4자리에 한 번씩
  function checkAssignment(a) {
    if (!a || !a.part1 || !a.part2 || !a.exhibit) return '1부, 2부, 전시 배정이 모두 있어야 해요.';
    var exp = [], exh = [];
    BLOCKS.forEach(function (b) { exp.push(a.part1[b], a.part2[b]); });
    WALLS.forEach(function (w) { exh.push(a.exhibit[w]); });
    function same(list, ids) { return list.slice().sort().join() === ids.slice().sort().join(); }
    if (!same(exp, expIds)) return '체험형 8팀이 A~D 자리(1부, 2부)에 한 번씩 들어가야 해요.';
    if (!same(exh, exhIds)) return '전시형 4팀이 전시 1~4에 한 번씩 들어가야 해요.';
    return '';
  }
  // DATA.assignment 를 통째로 바꾸지 않고 내용만 바꾼다 (지도와 챗봇이 같은 것을 보고 있으므로)
  function applyAssignment(a) {
    var A = DATA.assignment;
    A.confirmed = !!a.confirmed;
    BLOCKS.forEach(function (b) { A.part1[b] = a.part1[b]; A.part2[b] = a.part2[b]; });
    WALLS.forEach(function (w) { A.exhibit[w] = a.exhibit[w]; });
  }
  function clampVisitors(n) { n = Math.round(Number(n)); return isFinite(n) ? Math.max(0, Math.min(MAX_VISITORS, n)) : 0; }
  // 설정 묶음 하나를 적용한다. 잘못된 부분은 건너뛰고, 문제를 글로 돌려준다.
  function applySaved(obj) {
    if (!obj || typeof obj !== 'object') return '설정 코드를 읽을 수 없어요.';
    var problem = '';
    // 옛 배치(컴퓨터실)에서 저장한 자리 배정은 새 배치에 맞지 않으므로 쓰지 않는다
    if (obj.assignment && obj.layout === DATA.layoutId) { problem = checkAssignment(obj.assignment); if (!problem) applyAssignment(obj.assignment); }
    if (obj.visitors !== undefined) settings.visitors = clampVisitors(obj.visitors);
    if (obj.status && typeof obj.status === 'object') {
      settings.status = {};
      settings.statusAt = {};
      STATUS_KEYS.forEach(function (k) {
        if (obj.status[k] !== 'busy' && obj.status[k] !== 'stop') return;
        settings.status[k] = obj.status[k];
        settings.statusAt[k] = Number(obj.statusAt && obj.statusAt[k]) || Date.now();
      });
    }
    if (obj.livePart === 1 || obj.livePart === 2) settings.livePart = obj.livePart;
    if (typeof obj.notice === 'string') settings.notice = obj.notice.slice(0, 60);
    if (typeof obj.idle === 'number' && obj.idle >= 0) settings.idle = obj.idle;
    if (/^(all|staff|none)$/.test(obj.people)) settings.people = obj.people;
    if (obj.texts && typeof obj.texts === 'object') {
      settings.texts = {};
      DATA.teams.forEach(function (t) {
        var x = obj.texts[t.id];
        if (!x || typeof x !== 'object') return;
        TEXT_KEYS.forEach(function (k) { if (typeof x[k] === 'string' && x[k].trim()) (settings.texts[t.id] = settings.texts[t.id] || {})[k] = x[k].slice(0, 200); });
      });
      applyTexts();
    }
    if (typeof obj.passHash === 'string' && /^[0-9a-f]{64}$/.test(obj.passHash)) settings.passHash = obj.passHash;
    return problem;
  }
  function settingsBundle() {
    return { layout: DATA.layoutId, assignment: DATA.assignment, livePart: settings.livePart, visitors: settings.visitors, status: settings.status, statusAt: settings.statusAt, notice: settings.notice, texts: settings.texts, idle: settings.idle, people: settings.people, passHash: settings.passHash };
  }
  function saveSettings() { return STORE.set(KEY.settings, settingsBundle()); }
  applySaved(DATA.saved || {});
  applySaved(STORE.get(KEY.settings, {}) || {});

  function statusOf(key) { return settings.status[key] || 'ok'; }
  // 구역의 상태. 체험 자리는 지금 부에 앉은 팀의 상태를 따른다.
  function zoneStatus(zid) { var t = BLOCKS.indexOf(zid) !== -1 ? bot.teamAt(zid, state.part) : null; return statusOf(t ? t.id : zid); }

  // ---------- 혼잡도와 동선 ----------
  // 서버나 센서가 없으므로, 혼잡도는 관리자가 정한 "방문 인원수"로 판단한다.
  var LEVEL_LABEL = { quiet: '여유', normal: '보통', busy: '혼잡' };
  var ROUTE_KIND = { quiet: 'full', normal: 'basic', busy: 'fast' };
  var ROUTE_NAME = { full: '골고루 즐기는 동선', basic: '기본 동선', fast: '빠른 동선', stamp: '도장 완성 동선' };
  function levelOf(n) { var c = DATA.congestion; return n >= c.busyFrom ? 'busy' : (n < c.quietBelow ? 'quiet' : 'normal'); }
  function congestion() {
    var n = settings.visitors, level = levelOf(n);
    return { level: level, label: LEVEL_LABEL[level], visitors: n };
  }
  var WAY = window.CODEON_MAP.WAY;    // 통로와 복도의 위치 (map3d.js 에서 정함)
  var turn = 0;                       // 추천할 때마다 1씩 늘려서, 다음 사람에게는 다른 팀을 추천한다
  /*
   * 동선 만들기. 들르는 곳은 입구와 도장 확인을 포함해 4~9곳이다. (도장 완성 동선에 포토부스를 넣으면 7곳)
   *   fast  (4곳): 입구 → 체험 1팀 → 진로 1분야 → 도장 확인                         (붐빌 때)
   *   basic (6곳): 입구 → 체험 2팀 → 진로 1분야 → 도장 확인 → 전시 1팀               (보통일 때)
   *   full  (9곳): 입구 → 체험 3팀 → 진로 2분야 → 도장 확인 → 전시 2팀               (여유로울 때, 골고루)
   *   stamp (6곳): 입구 → 체험 4팀 → 도장 확인                                      (도장 4개를 모두 모으는 길. 진로 전시에는 도장이 없다)
   * 팀은 차례대로 돌아가며 추천한다. 관리자가 "대기 있음"으로 표시한 곳은 뒤로 미루고, "잠시 중단"은 뺀다.
   * 포토부스 티켓은 도장을 다 모아야 받을 수 있으므로, 포토부스는 도장 완성 동선 뒤에만 붙인다.
   * want 로 조건을 줄 수 있다 (챗봇 질문에서 뽑아 냄):
   *   teams 꼭 넣을 팀 / fields 꼭 넣을 진로 분야 / tag 주제 / photo, wall, career 넣기 / size 들르는 곳 수 / minutes 남은 시간 / kind
   *
   * 걷는 길 (한 방향으로 한 바퀴):
   *   입구 → 칠판 전시를 오른쪽에서 왼쪽으로 → 체험 ㅁ자를 칠판 쪽, 창가 쪽, 뒷벽 쪽, 복도 쪽 차례로 한 바퀴
   *        → 오른쪽 통로의 진로 전시를 앞에서 뒤로 → 뒤쪽 가운데 도장 확인
   *        → (고른 경우) 포토부스 → 오른쪽 뒷문
   *   오른쪽 통로는 넓어서(약 3m) 올라가는 줄(WAY.up)과 내려오는 줄(WAY.right)을 나눠 쓴다.
   */
  var ROUTE_SIZE = { fast: 4, basic: 6, full: 9, stamp: 6 }, MIN_STOPS = 4, MAX_STOPS = 9;
  var PCS = ['pc1', 'pc2', 'pc3', 'pc4'];   // 오른쪽 통로를 내려가며 만나는 순서
  var LOOP = ['A', 'B', 'D', 'C'];          // 체험 ㅁ자를 한 방향으로 도는 순서 (칠판 쪽 → 창가 쪽 → 뒷벽 쪽 → 복도 쪽)
  // 받침이 있으면 을, 없으면 를
  function eul(word) { var c = word.charCodeAt(word.length - 1); return word + (c >= 0xAC00 && c <= 0xD7A3 && (c - 0xAC00) % 28 ? '을' : '를'); }
  function routePlan(kind, variant, want) {
    want = want || {};
    var c = congestion(), v = variant === undefined ? turn : variant;
    var base = kind || want.kind || ROUTE_KIND[c.level];
    if (want.photo) base = 'stamp';
    var custom = !!((want.teams && want.teams.length) || (want.fields && want.fields.length) || want.tag || want.photo || want.wall || want.career || want.size || want.kind || want.minutes);
    var size = want.size ? Math.max(MIN_STOPS, Math.min(MAX_STOPS, want.size)) : ROUTE_SIZE[base];
    var picks = [], notes = [], applied = [];
    function cap() { return size - 2; }
    function has(zid) { return picks.indexOf(zid) !== -1; }
    // 꼭 넣어야 하는 곳: 자리가 모자라면 최대 개수까지 늘린다
    function must(zid) {
      if (!zid) return false;
      if (has(zid)) return true;
      if (picks.length >= cap() && size < MAX_STOPS) size++;
      if (picks.length >= cap()) return false;
      picks.push(zid); return true;
    }
    function fill(zid) { if (zid && !has(zid) && picks.length < cap()) picks.push(zid); }
    function zoneNow(teamId) {   // 그 팀이 지금 지도에 있으면 구역 id, 없으면 이유
      var t = bot.teamById[teamId], pl = t && bot.placeOf(t);
      if (!pl) return { why: '자리가 정해지지 않았어요' };
      if (pl.part && pl.part !== state.part) return { why: DATA.parts[pl.part - 1].label + '에 운영해요' };
      return { id: pl.zone.id };
    }
    function pcOf(fieldId) { var z = DATA.zones.filter(function (q) { return q.field === fieldId; })[0]; return z ? z.id : null; }
    var stopped = [];
    function open(zid) { if (zoneStatus(zid) !== 'stop') return true; stopped.push(zid); return false; }
    var expZones = BLOCKS.filter(function (id) { return bot.teamAt(id, state.part) && open(id); });
    function inOrder(a, b) { return LOOP.indexOf(a) - LOOP.indexOf(b); }
    // 차례를 돌린 뒤, 대기가 있는 곳을 뒤로 보낸다
    function rotate(list, n) { if (!list.length) return []; n = n % list.length; return list.slice(n).concat(list.slice(0, n)); }
    function freeFirst(list) { return list.filter(function (z) { return zoneStatus(z) !== 'busy'; }).concat(list.filter(function (z) { return zoneStatus(z) === 'busy'; })); }
    var exps = freeFirst(rotate(expZones, v));
    var walls = rotate(WALLS.map(function (w) { return 'ex' + w; }), v);
    var pcs = freeFirst(rotate(PCS.filter(open), v));

    // 1) 질문에서 콕 집은 팀과 진로 분야
    (want.teams || []).forEach(function (id) {
      var t = bot.teamById[id], z = zoneNow(id);
      if (!z.id) { notes.push(t.name + ' 팀은 ' + z.why + '. 그래서 지금 동선에는 넣지 못했어요.'); return; }
      if (must(z.id)) applied.push(t.name + ' 팀'); else notes.push('들르는 곳은 최대 ' + MAX_STOPS + '곳이라 ' + t.name + ' 팀은 넣지 못했어요.');
    });
    (want.fields || []).forEach(function (id) { if (must(pcOf(id))) applied.push('진로 전시 ' + bot.careerById[id].name); });
    // 2) 주제 (게임, 로봇 …)
    if (want.tag) {
      var label = want.tag === 'ai' ? 'AI' : want.tag;
      var tagged = DATA.teams.filter(function (t) { return (t.tags || []).indexOf(want.tag) !== -1; })
        .map(function (t) { return zoneNow(t.id).id; }).filter(function (z) { return z && open(z); });
      if (!tagged.length) notes.push(label + ' 관련 팀은 지금 운영하지 않아요.');
      else { tagged.forEach(function (zid) { must(zid); }); applied.push(label + ' 관련 팀'); }
    }
    // 3) 포토부스, 전시, 진로 전시
    if (want.wall && !picks.some(function (p) { return /^ex/.test(p); }) && must(walls[0])) applied.push('전시');
    if (want.career && !picks.some(function (p) { return /^pc/.test(p); }) && must(pcs[0])) applied.push('진로 전시');
    // 4) 남은 자리 채우기
    var order;
    if (base === 'fast') order = [exps[0], pcs[0], exps[1]];
    else if (base === 'basic') order = [exps[0], exps[1], pcs[0], walls[0], exps[2], exps[3]];
    else if (base === 'stamp') order = exps.concat(want.size ? pcs.concat(walls) : []);      // 도장은 체험 부스에서만 찍는다. 곳 수를 더 달라고 했을 때만 다른 전시로 채운다
    else order = [exps[0], exps[1], exps[2], pcs[0], pcs[1], walls[0], walls[1], exps[3]];
    // 기본 동선에서 진로 전시나 전시를 이미 골랐으면, 같은 종류를 하나 더 채우지 않는다
    if (base === 'basic') {
      var hasPc = picks.some(function (p) { return /^pc/.test(p); }), hasEx = picks.some(function (p) { return /^ex/.test(p); });
      order = order.filter(function (z) { return !(hasPc && /^pc/.test(z || '')) && !(hasEx && /^ex/.test(z || '')); });
    }
    if (!(base === 'fast' && custom && picks.length >= 2)) order.forEach(fill);   // 빠른 맞춤 동선은 말한 곳만 들름
    if (picks.length < MIN_STOPS - 2) [exps[0], pcs[0], exps[1]].forEach(function (z) { if (picks.length < MIN_STOPS - 2 && z && !has(z)) picks.push(z); });

    // 걷는 순서 정하기
    var exp = picks.filter(function (p) { return BLOCKS.indexOf(p) !== -1; }).sort(inOrder);
    var car = PCS.filter(has);                                             // 앞에서 뒤로
    var show = ['ex4', 'ex3', 'ex2', 'ex1'].filter(has);                   // 칠판을 입구에 가까운 오른쪽부터
    var photo = !!want.photo && zoneStatus('photo') !== 'stop';
    var stops = [{ id: 'info' }];
    show.forEach(function (id) { stops.push({ id: id }); });              // 전시는 입구 바로 옆 칠판에 있어서 먼저 본다
    exp.forEach(function (id) { stops.push({ id: id }); });
    if (car.length && exp.length) {
      // 진로 전시로 건너가기: 넓은 통로의 올라가는 줄로 가서, 처음 들를 PC 앞에서 건너간다
      var topZ = map ? Math.min(map.spotOf(car[0]).z, WAY.back) : 0;       // 마지막 줄(PC 4) 옆은 도장 확인 책상이 막고 있어서, 그 앞에서 건너간다
      stops.push({ x: WAY.up, z: topZ }, { x: WAY.right, z: topZ, direct: true });
    }
    car.forEach(function (id) { stops.push({ id: id }); });
    stops.push({ id: 'check' });
    if (photo) stops.push({ id: 'photo' });                                // 티켓은 도장을 확인받은 뒤에 받는다

    var m = DATA.congestion.minutes, minutes = m.inOut, steps = [], short = [];
    stops.forEach(function (st) {
      if (st.id === undefined) return;
      var z = bot.zoneById[st.id], t = teamOfZone(st.id);
      if (z.kind === 'exp') { steps.push('체험 · ' + t.name); short.push(t.name); minutes += m.exp; }
      else if (z.kind === 'wall') { steps.push('전시 · ' + t.name); short.push(t.name); minutes += m.wall; }
      else if (z.kind === 'career') { var cr = bot.careerById[z.field]; steps.push('진로 전시 · ' + cr.name); short.push(cr.name); minutes += m.career; }
      else if (z.kind === 'photo') { steps.push('포토부스 · 티켓 내고 네 컷 사진'); short.push('포토부스'); minutes += m.photo; }
      else if (z.kind === 'info') { steps.push('입구 · 도장판 받기'); short.push('입구'); }
      else { steps.push('도장 확인 · 보상 고르기'); short.push('도장 확인'); }
    });
    if (photo) { applied.unshift('포토부스'); notes.push('포토부스 티켓은 도장 ' + DATA.stamp.slots + '개를 다 모아야 고를 수 있어서, 도장을 먼저 모으고 마지막에 들러요.'); }
    else if (want.photo) notes.push('포토부스는 지금 잠시 멈췄어요.');
    if (want.minutes && minutes > want.minutes) notes.push('그래도 약 ' + Math.round(minutes) + '분이 걸려요. 급하면 앞에서부터 갈 수 있는 만큼만 가 보세요.');
    var names = stopped.filter(function (z, i, a) { return a.indexOf(z) === i; }).map(function (z) { var t = teamOfZone(z); return t ? t.name : bot.careerById[bot.zoneById[z].field].name; });
    if (names.length) notes.push('잠시 멈춘 곳은 뺐어요: ' + names.join(', ') + '.');
    if (base === 'stamp' && exp.length < DATA.stamp.slots) notes.push('멈춘 부스가 있어서 지금은 도장 ' + DATA.stamp.slots + '개를 다 모으기 어려워요. 다시 열리면 이어서 받으세요.');
    var reason;
    if (want.minutes) reason = (minutes > want.minutes ? '시간이 짧아서 가장 빠른 길로 짰어요.' : want.minutes + '분 안에 돌 수 있게 짰어요.') + (applied.length ? ' ' + eul(applied.join(', ')) + ' 넣었어요.' : '');
    else if (custom) reason = applied.length ? eul(applied.join(', ')) + ' 넣어서 짰어요.' : (base === 'fast' ? '빨리 돌 수 있게 짧게 짰어요.' : base === 'stamp' ? '도장 ' + DATA.stamp.slots + '개를 모두 모을 수 있게 짰어요.' : '요청에 맞춰 짰어요.');
    else if (base === 'full') reason = '사람이 적어서 ' + DATA.showPlace + ' 전시, 체험, 진로 전시를 골고루 즐길 수 있어요.';
    else if (base === 'basic') reason = '체험 2팀과 진로 전시, ' + DATA.showPlace + ' 전시를 하나씩 들러요.';
    else if (base === 'stamp') reason = '체험 4팀을 돌아 도장 ' + DATA.stamp.slots + '개를 모두 모아요. 진로 전시는 도장이 없으니 시간이 남으면 들러 보세요.';
    else reason = '붐빌 때는 체험 팀과 진로 전시를 하나씩만 들르고 나가요.';
    return { kind: custom ? 'custom' : base, base: base, custom: custom, variant: v, title: custom ? '맞춤 동선' : ROUTE_NAME[base],
      level: c.level, levelLabel: c.label, visitors: c.visitors, recommended: ROUTE_KIND[c.level],
      reason: reason, notes: notes, stops: stops, steps: steps, short: short, minutes: Math.round(minutes) };
  }
  // 챗봇 질문에서 동선 조건을 뽑아 낸다
  function routeWant(req) {
    var text = req.text || '', want = { teams: req.teams || [], fields: req.fields || [], tag: req.tag || null };
    var min = text.match(/(\d+)\s*분/);
    if (min) { want.minutes = Number(min[1]); want.kind = want.minutes < 10 ? 'fast' : want.minutes < 18 ? 'basic' : 'full'; }
    if (/포토|사진|네\s*컷|네컷/.test(text)) want.photo = true;
    if (/진로/.test(text)) want.career = true;
    else if (/전시/.test(text)) want.wall = true;
    if (/도장|스탬프/.test(text)) want.kind = 'stamp';
    else if (want.minutes) { /* 남은 시간으로 이미 정함 */ }
    else if (/빨리|빠르|금방|짧|급해|시간.{0,6}없|시간.{0,4}얼마|곧\s*가야|종\s*치기|후딱/.test(text)) want.kind = 'fast';
    else if (/전부|모두|다\s*(돌|보|즐)|많이|골고루|여유|천천히/.test(text)) want.kind = 'full';
    text = text.replace(/(도장|스탬프)\s*(을|를)?\s*[1-9]\s*(개|칸)/g, '$1');              // "도장 4개 모으는 동선"의 4개는 들르는 곳 수가 아니다
    var num = text.match(/([4-9])\s*(곳|군데|개|번)/), word = text.match(/(네|다섯|여섯|일곱|여덟|아홉)\s*(곳|군데)/);
    if (num) want.size = Number(num[1]);
    else if (word) want.size = { '네': 4, '다섯': 5, '여섯': 6, '일곱': 7, '여덟': 8, '아홉': 9 }[word[1]];
    return want;
  }
  var pendingPlan = null;   // 챗봇이 방금 추천한 동선 (지도에 같은 것을 그리기 위해 잠깐 보관)

  var bot = window.CODEON_CHATBOT.create(DATA, MODEL, NLP, {
    getPart: function () { return state.part; },
    getStatus: statusOf,
    getCongestion: congestion,
    getRoutePlan: function (req) {
      pendingPlan = routePlan(null, undefined, routeWant(req || {}));
      if (!pendingPlan.custom) turn++;   // 다음 사람에게는 다른 팀을 추천해서 손님이 고르게 나뉘게
      return pendingPlan;
    }
  });
  var map = null;
  var foxClicks = [];

  // 부스 상태를 지도에 반영: 대기가 있는 곳에는 방문자 모형이 더 모이고, 멈춘 곳에는 가지 않는다
  function applyCrowd() {
    if (!map) return;
    var weights = {}, marks = {};
    DATA.zones.forEach(function (z) {
      var s = zoneStatus(z.id);
      weights[z.id] = s === 'busy' ? 2.4 : s === 'stop' ? 0 : 1;
      if (s !== 'ok') marks[z.id] = s;
    });
    // 혼잡할수록 모형들이 적게 들르고 빨리 나가며, 여유로울수록 많이 들르고 오래 머문다
    var level = congestion().level;
    var mode = level === 'busy' ? { visits: [2, 3], wait: [3, 7], spread: true }
      : level === 'quiet' ? { visits: [4, 6], wait: [8, 18], spread: false }
      : { visits: [2, 4], wait: [5, 14], spread: false };
    // 사람 모형 숨기기 (관리자 → 운영 → 붐비는 정도): 'staff' 는 걸어 다니는 방문자만, 'none' 은 자리의 부원까지 숨긴다
    map.setCrowd(settings.people && settings.people !== 'all' ? 0 : settings.visitors, weights, mode); map.showStaff(settings.people !== 'none');
    map.setStatus(marks);
    var flag = $('crowdFlag');
    flag.className = 'crowd-flag ' + level;
    flag.innerHTML = '<i></i>혼잡도 ' + LEVEL_LABEL[level];
    if (map.isRouteOn() && !(state.routePlan && state.routePlan.custom)) setRoute(true, routePlan(undefined, state.routePlan ? state.routePlan.variant : undefined));   // 혼잡도나 상태가 바뀌면 동선도 다시
  }

  var INTENT_LABEL = {
    greet: '인사', thanks: '감사 인사', bye: '작별 인사', bot_who: '챗봇 정체', bot_how: '작동 원리', help: '도움말', controls: '조작 방법',
    event_when: '행사 시간', event_where: '행사 장소', event_what: '행사 소개', parts: '1부·2부 안내', now_part: '지금 운영 팀',
    list_experience: '체험 부스 목록', list_exhibit: '전시 목록', list_all: '전체 팀 목록',
    team_info: '팀 소개', team_where: '팀 위치', team_when: '팀 운영 시간', topic_search: '주제로 찾기', recommend: '추천', place_search: '자리로 찾기', start_guide: '처음 온 사람 안내', beginner: '초보자 안내', together: '함께 체험', who_can: '참여 대상', stamp_lost: '도장판 분실', help_desk: '도움 요청', touch_ok: '만져도 되는지',
    stamp_how: '도장 받는 법', reward: '보상', photo: '포토부스', career: '진로 전시', field_info: '진로 분야 설명',
    where_entrance: '입구', where_exit: '출구', route: '관람 동선', tour: '부스 투어', map_show: '지도 보기', wait: '대기 시간',
    club_about: '동아리 소개', club_join: '가입 문의', outside: '교실 밖', chitchat: '맞장구', tease: '놀리기', praise: '칭찬', love: '고백', joke: '농담 요청', play: '놀이', bored: '심심함', hungry: '배고픔', tired: '피곤함', study: '공부 얘기', about_me: '챗봇 신상', feelings: '챗봇 기분', compare_ai: 'AI 비교', ai_world: 'AI와 세상', hack: '해킹 장난', cheat: '꼼수', worst_booth: '부스 순위', rank_people: '사람 순위', private_info: '개인정보', slang: '유행어', fortune: '운세', perform: '노래·춤', obey: '시키기', fox_talk: '여우 이야기', vs_talk: '엉뚱한 논쟁', politics: '정치', complaint: '불만', gibberish: '아무 글자', math: '계산', clock: '시각', manners: '거친 말·위험한 말', ask_back: '되묻기', oos: '범위 밖 질문'
  };
  var KIND_LABEL = { info: '입구 안내', exp: '체험형', career: '진로 전시', wall: '전시형', photo: '포토부스', check: '출구 확인' };
  var START_CHIPS = ['체험 부스 뭐 있어?', '로봇 축구 어디야?', '도장 어떻게 받아?', '게임 있어?', '투어 해줘', '어떻게 만들었어?'];

  // ---------- 채팅 ----------
  var messages = $('messages');
  function scrollDown() { messages.scrollTop = messages.scrollHeight; }
  function addUser(text) {
    var el = document.createElement('div');
    el.className = 'msg user';
    el.innerHTML = '<div class="bubble"></div>';
    el.firstChild.textContent = window.CODEON_MANNERS.mask(text);   // 화면은 여러 사람이 함께 보므로 거친 말은 ○ 로 가린다
    messages.appendChild(el);
    scrollDown();
  }
  // meta 가 있으면(실제 질문에 대한 답이면) 답 아래에 피드백 버튼을 붙인다
  function addBot(html, chips, meta) {
    if ($('app').classList.contains('chat-closed')) $('chatTab').classList.add('has-new');
    var el = document.createElement('div');
    el.className = 'msg bot';
    el.innerHTML = '<div class="avatar" aria-hidden="true"></div><div class="bubble">' + html + '</div>';
    messages.appendChild(el);
    if (meta) {
      var fb = document.createElement('div');
      fb.className = 'fb';
      fb.dataset.q = meta.q; fb.dataset.intent = meta.intent; fb.dataset.conf = String(meta.conf); fb.dataset.alts = (meta.alts || []).join(',');
      fb.innerHTML = '<span>이 답이</span><button type="button" data-fb="up">도움 됐어요</button><button type="button" data-fb="down">틀렸어요</button>';
      messages.appendChild(fb);
    }
    if (chips && chips.length) {
      var row = document.createElement('div');
      row.className = 'chips';
      chips.forEach(function (c) {
        var b = document.createElement('button');
        b.type = 'button'; b.textContent = c;
        row.appendChild(b);
      });
      messages.appendChild(row);
    }
    scrollDown();
    return el;
  }
  function greet() {
    messages.innerHTML = '';
    bot.reset();
    addBot('안녕하세요! 코드온 부스를 안내하는 챗봇이에요. 궁금한 걸 적거나 아래 버튼을 눌러 보세요.', (DATA.mission && DATA.mission.on ? ['1분 미션 하기'] : []).concat(START_CHIPS));
  }

  var busy = false;
  function send(text) {
    text = String(text || '').trim();
    if (!text || busy) return;
    if (text === '1분 미션 하기' && mission) { stopTour(); setRoute(false); closeHowto(); hideDetail(); mission.open(); return; }
    if (text === '작동 원리 보기') { openLab(state.lastDebug ? state.lastDebug.input : ''); return; }
    stopTour(); closeHowto();
    addUser(text);
    busy = true;
    var typing = addBot('<span class="typing"><i></i><i></i><i></i></span>');
    setTimeout(function () {
      // 방문자가 다른 부의 배치를 보고 있어도, 챗봇은 지금 운영하는 부를 기준으로 답한다
      var seen = state.part;
      state.part = settings.livePart;
      var res = bot.ask(text);
      state.part = seen;
      typing.remove();
      // 규칙으로 답한 것(거친 말, 계산, 놀이)에는 "틀렸어요"를 붙이지 않는다
      var byRule = /^(manners|rule)$/.test(res.debug.reason);
      addBot(res.html, res.chips, byRule ? null : { q: window.CODEON_MANNERS.mask(text), intent: res.intent, conf: res.debug.confidence, alts: res.debug.ranked.map(function (r) { return r.intent; }).filter(function (k) { return k !== res.intent && bot.isBooth(k); }).slice(0, 4) });
      busy = false;
      state.lastDebug = res.debug;
      if (state.explain) renderExplain();
      // 거친 말과 힘들다는 말은 기록하지 않는다. 누가 썼는지 짐작하게 될 수 있기 때문이다.
      if (res.fallback && !res.manners) logUnanswered(window.CODEON_MANNERS.mask(text));
      runActions(res.actions || []);
    }, 260);
  }

  function runActions(actions) {
    var keepRoute = actions.some(function (a) { return a.type === 'route'; });
    if (!keepRoute && map.isRouteOn() && actions.length) setRoute(false);
    // 지도를 움직이는 답인데 부를 따로 정하지 않았으면, 지금 운영하는 부를 보여 준다
    if (actions.some(function (a) { return a.type !== 'frames' && a.type !== 'guide' && a.type !== 'booth'; }) && !actions.some(function (a) { return a.type === 'part'; })) setPart(settings.livePart);
    actions.forEach(function (a) {
      if (a.type === 'part') setPart(a.part);
      else if (a.type === 'focus') { map.focus(a.ids); if (a.ids.length === 1) showDetail(a.ids[0]); else hideDetail(); }
      else if (a.type === 'highlight') { hideDetail(); map.highlight(a.ids); }
      else if (a.type === 'overview') { hideDetail(); map.overview(); }
      else if (a.type === 'route') { hideDetail(); setRoute(true, pendingPlan); pendingPlan = null; }
      else if (a.type === 'tour') startTour();
      else if (a.type === 'frames') { if (a.id) openFrame(a.id); else openSheet('photo'); }
      else if (a.type === 'guide') openHowto();
      else if (a.type === 'booth') setTimeout(openBooth, 700);
    });
  }

  messages.addEventListener('click', function (e) {
    var t = e.target;
    if (t.closest('.chips') && t.tagName === 'BUTTON') { send(t.textContent); return; }
    var pic = t.closest('[data-pic]');
    if (pic) { if (pic.dataset.pic === 'all') openSheet('photo'); else if (pic.dataset.pic === 'stamp') openPicture('assets/stamp-card.jpg', '도장판'); else openFrame(pic.dataset.pic); return; }
    var link = t.closest('.inline-link');
    if (link) {
      if (link.dataset.team) send(bot.teamById[link.dataset.team].name + ' 어디야?');
      else if (link.dataset.field) send(bot.careerById[link.dataset.field].name + ' 뭐야?');
      return;
    }
    var fbBtn = t.closest('[data-fb]');
    if (fbBtn) handleFeedback(fbBtn);
  });
  $('composer').addEventListener('submit', function (e) {
    e.preventDefault();
    var q = $('q');
    send(q.value);
    q.value = '';
  });
  $('q').addEventListener('input', function () { if (map) map.poke(); });

  // ---------- 답변 피드백 ----------
  function saveFeedback(entry) {
    var list = STORE.get(KEY.feedback, []);
    if (!Array.isArray(list)) list = [];
    entry.at = new Date().toISOString();
    list.push(entry);
    return STORE.set(KEY.feedback, list.slice(-500));
  }
  function handleFeedback(btn) {
    var box = btn.closest('.fb'), kind = btn.dataset.fb;
    var base = { q: box.dataset.q, intent: box.dataset.intent, conf: Number(box.dataset.conf) };
    if (kind === 'up') {
      base.vote = 'up';
      saveFeedback(base);
      box.innerHTML = '<span>알려 줘서 고마워요.</span>';
    } else if (kind === 'down') {
      // 무엇을 원했는지 고르거나 적을 수 있는 칸을 연다 (둘 다 비워도 됨). 고를 것은 챗봇이 2~5위로 생각한 뜻이다.
      var alts = (box.dataset.alts || '').split(',').filter(function (k) { return INTENT_LABEL[k]; });
      box.innerHTML = '<div class="fb-form"><p>어떤 답을 원했나요?</p>' + (alts.length ? '<div class="alts">' + alts.map(function (k) { return '<button type="button" data-fb="want" data-want="' + k + '" aria-pressed="false">' + INTENT_LABEL[k] + '</button>'; }).join('') + '</div>' : '') +
        '<input type="text" data-comment maxlength="120" placeholder="직접 적기 (안 적어도 돼요)" aria-label="원했던 답 직접 적기">' +
        '<div class="row"><button type="button" class="send" data-fb="send">보내기</button><button type="button" data-fb="cancel">취소</button></div></div>';
      scrollDown();
    } else if (kind === 'send') {
      base.vote = 'down';
      var chosen = box.querySelector('[data-want][aria-pressed="true"]');
      base.want = chosen ? chosen.dataset.want : '';
      base.comment = box.querySelector('[data-comment]').value.trim();
      var ok = saveFeedback(base);
      box.innerHTML = '<span>' + (ok ? '의견을 저장했어요. 챗봇을 고치는 데 쓸게요.' : '이 브라우저에서는 의견을 저장할 수 없어요.') + '</span>';
    } else if (kind === 'want') {
      Array.prototype.forEach.call(box.querySelectorAll('[data-want]'), function (x) { x.setAttribute('aria-pressed', String(x === btn && btn.getAttribute('aria-pressed') !== 'true')); });
    } else if (kind === 'cancel') {
      box.innerHTML = '<span>이 답이</span><button type="button" data-fb="up">도움 됐어요</button><button type="button" data-fb="down">틀렸어요</button>';
    }
  }

  // ---------- 못 알아들은 질문 기록 ----------
  function readLog() { var l = STORE.get(KEY.unanswered, []); return Array.isArray(l) ? l : []; }
  function logUnanswered(text) {
    var list = readLog();
    list.push({ q: text, at: new Date().toISOString() });
    STORE.set(KEY.unanswered, list.slice(-300));
  }

  // ---------- 1부 / 2부 ----------
  function buildPartSeg() {
    $('partSeg').addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (b) { setPart(Number(b.dataset.part)); hideDetail(); map.clear(); }
    });
    drawPartSeg();
  }
  // 단추에는 지금 운영하는 부를 "지금"으로 적는다. 방문자는 다른 부의 배치도 눌러서 볼 수 있다.
  function drawPartSeg() {
    $('partSeg').innerHTML = DATA.parts.map(function (p) {
      var live = p.id === settings.livePart;
      return '<button type="button" data-part="' + p.id + '" aria-pressed="' + (p.id === state.part) + '" title="' + p.label + ' ' + p.time + '">' + p.label + (live ? '<small class="live">지금</small>' : '<small>' + p.time + '</small>') + '</button>';
    }).join('');
  }
  function setLive(n) { settings.livePart = n; drawPartSeg(); setPart(n); }
  function setPart(n) {
    var changed = state.part !== n;
    state.part = n;
    Array.prototype.forEach.call($('partSeg').children, function (b) {
      b.setAttribute('aria-pressed', String(Number(b.dataset.part) === n));
    });
    if (map) { map.setPart(n); if (changed) applyCrowd(); }
  }
  // 행사 당일에 교대 시각이 지나면 자동으로 2부로 바꾼다 (data.js 의 partSwitchTime)
  function autoPart() {
    var sw = DATA.event.partSwitchTime;
    if (!sw) return;
    var now = new Date(), pad = function (x) { return (x < 10 ? '0' : '') + x; };
    var today = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
    if (today !== DATA.event.date) return;
    var want = pad(now.getHours()) + ':' + pad(now.getMinutes()) >= sw ? 2 : 1;
    if (want !== state.autoApplied) { state.autoApplied = want; setLive(want); saveSettings(); admin.render(); }
  }

  // ---------- 구역 상세 카드 ----------
  var detail = $('detail');
  function zoneDef(id) { return bot.zoneById[id]; }
  function teamOfZone(id) {
    var z = zoneDef(id);
    if (!z) return null;
    if (z.kind === 'exp') return bot.teamAt(id, state.part);
    if (z.kind === 'wall') return bot.teamById[DATA.assignment.exhibit[z.wall]];
    return null;
  }
  function showDetail(id, quiet) {
    var z = zoneDef(id);
    if (!z) { hideDetail(); return; }
    state.detailId = id;
    var color = map.colorOf(id), html = '', A = DATA.assignment;
    var seats = z.seats ? z.seats.join(' · ') + '번' : z.name + ' (' + DATA.showPlace + ')';
    if (z.kind === 'exp' || z.kind === 'wall') {
      var team = teamOfZone(id);
      if (!team) { hideDetail(); return; }
      var other = z.kind === 'exp' ? bot.teamAt(id, state.part === 1 ? 2 : 1) : null;
      html = '<div class="kind">' + (z.kind === 'exp' ? '체험형 · ' + bot.partLabel(state.part) : '전시형 · 1부, 2부 계속') + '</div>' +
        '<h3>' + esc(team.name) + '</h3><div class="topic">' + esc(team.topic) + '</div>' +
        '<p>' + esc(team.desc) + '</p>' +
        '<dl><dt>' + (z.kind === 'exp' ? '체험 방법' : '관람 방법') + '</dt><dd>' + esc(team.how) + '</dd>' +
        '<dt>자리</dt><dd>' + seats + (A.confirmed ? '' : ' (임시 배정)') + '</dd>' +
        '<dt>도장</dt><dd>' + (z.kind === 'exp' ? '체험 후 담당자가 찍어 줘요' : '전시형은 도장이 없어요') + '</dd>' +
        (other ? '<dt>' + DATA.parts[state.part === 1 ? 1 : 0].label + '에는</dt><dd>' + esc(other.name) + ' 팀</dd>' : '') + '</dl>';
    } else if (z.kind === 'career') {
      var c = bot.careerById[z.field];
      html = '<div class="kind">진로 전시 · PC ' + c.pc + '</div><h3>' + esc(c.name) + '</h3>' +
        '<p>' + esc(c.goal) + '</p><dl><dt>체험 방법</dt><dd>' + esc(c.how) + '</dd><dt>자리</dt><dd>' + seats + (A.confirmed ? '' : ' (임시 배정)') + '</dd>' +
        '<dt>도장</dt><dd>진로 전시는 도장이 없어요</dd></dl>';
    } else {
      html = '<div class="kind">' + KIND_LABEL[z.kind] + '</div><h3>' + esc(z.name) + '</h3><p>' + esc(z.desc) + '</p><dl><dt>자리</dt><dd>' + seats + '</dd></dl>' +
        (z.kind === 'photo' && (DATA.photoFrames || []).length ? '<div class="row"><button type="button" class="btn small primary" data-open-booth>사진 찍어 보기</button><button type="button" class="btn small" data-open-frames>사진 틀 ' + DATA.photoFrames.length + '종 보기</button></div>' : '');
    }
    detail.style.setProperty('--accent', color);
    var stz = zoneStatus(id);
    if (stz !== 'ok') html += '<p class="st-line ' + stz + '">' + (stz === 'busy' ? '지금은 기다리는 사람이 있어요. 다른 곳을 먼저 보고 오면 빨라요.' : '지금은 잠시 멈췄어요. 조금 뒤에 다시 와 주세요.') + '</p>';
    detail.innerHTML = '<button class="close" type="button" aria-label="상세 닫기">닫기</button>' + html;
    detail.hidden = false;
    // 같은 카드가 다시 열릴 때도 나타나는 움직임이 보이도록
    if (!quiet) { detail.style.animation = 'none'; void detail.offsetWidth; detail.style.animation = ''; }
  }
  function hideDetail() { detail.hidden = true; }
  detail.addEventListener('click', function (e) {
    if (e.target.closest('.close')) { hideDetail(); map.clear(); }
    else if (e.target.closest('[data-open-frames]')) openSheet('photo');
    else if (e.target.closest('[data-open-booth]')) openBooth();
  });
  // 촬영 태블릿 열기 (booth.js)
  var booth = null, quest = null, mission = null;
  function openBooth() {
    if (!booth || booth.isOpen() || !splash.classList.contains('gone')) return;
    stopTour(); setRoute(false); closeSheet(); closeHowto(); hideDetail(); $('lightbox').hidden = true; $('hint').hidden = true; if ($('app').scrollIntoView) window.scrollTo(0, 0);
    booth.open();
  }

  // ---------- 지도 보기 버튼 ----------
  // 동선 켜기/끄기. plan 을 주지 않으면 지금 혼잡도에 맞는 동선을 고른다.
  function setRoute(on, plan) {
    var bar = $('routeBar');
    document.querySelector('[data-view="route"]').setAttribute('aria-pressed', String(!!on));
    if (!on) { map.showRoute(false); bar.hidden = true; return; }
    plan = plan || routePlan();
    state.routePlan = plan;
    map.showRoute(true, plan.stops);
    // 세 가지 동선을 나란히 보여 주고 고르게 한다. 지금 혼잡도에 맞는 것에 "추천" 표시가 붙는다.
    var WHEN = { fast: '붐빌 때 · 체험 1 + 진로 1', basic: '보통일 때 · 체험 2 + 진로 1 + 전시 1', full: '여유로울 때 · 체험 3 + 진로 2 + 전시 2', stamp: '도장 ' + DATA.stamp.slots + '개 · 체험 4' };
    var cards = ['fast', 'basic', 'full', 'stamp'].map(function (k) {
      var p = k === plan.kind ? plan : routePlan(k, plan.variant);
      return '<button type="button" class="route-card" data-route="' + k + '" aria-pressed="' + (k === plan.kind) + '">' +
        '<span class="name">' + ROUTE_NAME[k] + (k === plan.recommended ? '<em>지금 추천</em>' : '') + '</span>' +
        '<span class="when">' + WHEN[k] + '</span><span class="nums">' + p.steps.length + '곳 · 약 ' + p.minutes + '분</span></button>';
    }).join('');
    bar.innerHTML = '<div class="head"><span class="level ' + plan.level + '">혼잡도 ' + plan.levelLabel + '</span><h3>' + (plan.custom ? '맞춤 동선' : '관람 동선 고르기') + '</h3>' +
      '<span class="acts">' + (/^(fast|basic|full)$/.test(plan.kind) ? '<button type="button" class="btn small" data-route="other">다른 팀으로</button>' : '') +
      '<button type="button" class="btn small" data-route="off">닫기</button></span></div>' +
      '<div class="route-cards">' + cards + '</div>' +
      '<p class="why"><span>' + esc(plan.reason) + (plan.notes.length ? ' ' + esc(plan.notes.join(' ')) : '') + '</span></p>' +
      '<ol class="route-steps">' + plan.short.map(function (n) { return '<li>' + esc(n) + '</li>'; }).join('') + '</ol>';
    bar.hidden = false; frameRoute();
  }
  // 동선 안내 창은 넓은 화면에서는 위, 휴대폰에서는 아래에 뜬다. 남는 자리에 교실이 다 보이도록 지도를 맞춘다
  function frameRoute() {
    var bar = $('routeBar'), H = $('stage').clientHeight, up = document.querySelector('.topbar'), dock = document.querySelector('.dock');
    if (bar.hidden || !H) return;
    if (bar.offsetTop > H * 0.4) map.frameRoute(up.offsetTop + up.offsetHeight, H - bar.offsetTop);
    else map.frameRoute(bar.offsetTop + bar.offsetHeight, H - dock.offsetTop);
  }
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(frameRoute).observe($('stage'));
  $('routeBar').addEventListener('click', function (e) {
    var b = e.target.closest('[data-route]');
    if (!b) return;
    var k = b.dataset.route;
    if (k === 'off') { setRoute(false); map.overview(); }
    else if (k === 'other') setRoute(true, routePlan(state.routePlan.kind, state.routePlan.variant + 1));
    else setRoute(true, routePlan(k, state.routePlan ? state.routePlan.variant : undefined));
  });
  document.querySelector('.views').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-view]');
    if (!b) return;
    var v = b.dataset.view;
    map.poke(); closeHowto();
    if (v !== 'tour') stopTour();
    if (v === 'mission') { b.blur(); if (mission) { hideDetail(); closeSheet(); setRoute(false); mission.open(); } return; }
    if (v === 'walk') { hideDetail(); closeSheet(); b.blur(); map.walk(true); return; }
    if (v === 'overview') { hideDetail(); setRoute(false); map.overview(); }
    else if (v === 'top') { map.topView(); }
    else if (v === 'entrance') { hideDetail(); map.clear(); map.entranceView(); }
    else if (v === 'route') { hideDetail(); if (!map.isRouteOn()) { turn++; setPart(settings.livePart); } setRoute(!map.isRouteOn()); if (!map.isRouteOn()) map.overview(); }
    else if (v === 'tour') { if (state.tour) stopTour(); else { setPart(settings.livePart); startTour(); } }
  });

  // ---------- 1인칭으로 걷기 (움직임은 map3d.js) ----------
  $('walkExit').addEventListener('click', function () { map.walk(false); hideDetail(); });
  $('walkNear').addEventListener('click', function () { map.act(); });
  $('walkSit').addEventListener('click', function () { map.sit(); });
  // 터치 화면용 조이스틱
  (function () {
    var el = $('stick'), knob = el.firstElementChild, id = null;
    function move(e) {
      var r = el.getBoundingClientRect(), m = r.width / 2, x = (e.clientX - r.left - m) / m, y = (e.clientY - r.top - m) / m, n = Math.hypot(x, y);
      if (n > 1) { x /= n; y /= n; }
      knob.style.transform = 'translate(' + (x * m * 0.62).toFixed(1) + 'px,' + (y * m * 0.62).toFixed(1) + 'px)';
      map.stick(Math.abs(x) < 0.12 ? 0 : x, Math.abs(y) < 0.12 ? 0 : y);
    }
    function stop(e) { if (e.pointerId !== id) return; id = null; knob.style.transform = ''; map.stick(0, 0); }
    el.addEventListener('pointerdown', function (e) { id = e.pointerId; el.setPointerCapture(id); move(e); e.preventDefault(); });
    el.addEventListener('pointermove', function (e) { if (e.pointerId === id) move(e); });
    el.addEventListener('pointerup', stop); el.addEventListener('pointercancel', stop);
  })();

  function buildLegend() {
    var kinds = ['info', 'exp', 'career', 'wall', 'photo', 'check'];
    var legend = $('legend');
    legend.innerHTML = kinds.map(function (k) {
      return '<li><button type="button" data-kind="' + k + '"><i style="background:' + window.CODEON_MAP.COLORS[k].css + '"></i>' + KIND_LABEL[k] + '</button></li>';
    }).join('');
    legend.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      closeHowto();
      stopTour(); hideDetail(); setRoute(false); map.poke();
      var ids = DATA.zones.filter(function (z) { return z.kind === b.dataset.kind; }).map(function (z) { return z.id; });
      if (ids.length === 1) { map.focus(ids); showDetail(ids[0]); } else if (b.dataset.kind === 'wall') map.focus(ids); else map.highlight(ids);
    });
  }

  // ---------- 부스 투어 ----------
  function tourSteps() {
    var steps = [{ ids: ['info'], text: '입구 안내 · 여기서 도장판을 받아요' }];
    steps.push({ ids: ['ex1', 'ex2', 'ex3', 'ex4'], text: DATA.showPlace + ' 전시 · 전시형 4팀' });
    LOOP.forEach(function (id) {
      var t = bot.teamAt(id, state.part);
      if (t) steps.push({ ids: [id], text: t.name + ' · ' + t.topic });
    });
    steps.push({ ids: ['pc1', 'pc2', 'pc3', 'pc4'], text: '진로 전시 · 4가지 분야를 자유롭게 체험' });
    steps.push({ ids: ['check'], text: '출구 확인 · 도장을 확인받고 보상을 골라요' });
    steps.push({ ids: ['photo'], text: '포토부스 · 티켓이 있으면 네 컷 사진' });
    return steps;
  }
  function startTour() {
    stopTour(); setRoute(false); map.walk(false);
    var steps = tourSteps(), i = -1;
    function next() {
      i++;
      if (i >= steps.length) { stopTour(); hideDetail(); map.overview(); return; }
      var s = steps[i];
      map.focus(s.ids);
      if (s.ids.length === 1) showDetail(s.ids[0]); else hideDetail();
      $('tourText').textContent = '투어 ' + (i + 1) + '/' + steps.length + ' · ' + s.text;
    }
    $('tourBar').hidden = false;
    state.tour = setInterval(next, TOUR_STEP_MS);
    next();
  }
  function stopTour() {
    if (!state.tour) return;
    clearInterval(state.tour); state.tour = null;
    $('tourBar').hidden = true;
  }
  $('tourStop').addEventListener('click', function () { stopTour(); });

  // ---------- 행사 안내 창 ----------
  var TABS = [
    { id: 'event', label: '행사 소개' }, { id: 'exp', label: '체험 부스' }, { id: 'exh', label: '작품 전시' },
    { id: 'career', label: '진로 전시' }, { id: 'stamp', label: '스탬프 투어' }, { id: 'photo', label: '포토부스' }
  ];
  function teamCards(type) {
    var A = DATA.assignment;
    return '<div class="team-grid">' + DATA.teams.filter(function (t) { return t.type === type; }).map(function (t) {
      var pl = bot.placeOf(t), where = '';
      if (pl) where = (type === 'exp' ? DATA.parts[pl.part - 1].label + ' · ' : '계속 운영 · ') + (pl.zone.seats ? pl.zone.seats.join('·') + '번 자리' : DATA.showPlace + ' ' + pl.zone.name) + (A.confirmed ? '' : ' (임시)');
      return '<button type="button" class="team-card" data-team="' + t.id + '" style="--accent:' + window.CODEON_MAP.COLORS[type === 'exp' ? 'exp' : 'wall'].css + '">' +
        '<span class="name">' + esc(t.name) + '</span><span class="topic">' + esc(t.topic) + '</span><span class="desc">' + esc(t.desc) + '</span><span class="where">' + where + '</span></button>';
    }).join('') + '</div>';
  }
  function tabContent(id) {
    var e = DATA.event, s = DATA.stamp;
    if (id === 'event') {
      return '<h3>' + esc(e.title) + ' · ' + esc(e.club) + ' 부스</h3>' +
        '<dl class="facts"><dt>일시</dt><dd>' + e.dateText + ' ' + e.timeText + '</dd><dt>장소</dt><dd>' + e.place + '</dd><dt>대상</dt><dd>' + e.target + '</dd>' +
        '<dt>운영</dt><dd>1부 ' + DATA.parts[0].time + ' · 2부 ' + DATA.parts[1].time + ' (2교시 쉬는 시간에 체험 팀 교대)</dd></dl>' +
        '<h3>이렇게 둘러보세요</h3><ol class="flow"><li>입구에서 도장판 받기</li><li>' + DATA.showPlace + ' 전시 구경</li><li>체험형 부스 4곳 체험</li><li>진로 전시 자유롭게 체험</li><li>출구에서 보상 고르기</li></ol>' +
        '<h3>' + esc(e.club) + ' 동아리</h3><p>' + esc(e.club) + '(' + esc(e.clubEn) + ')은 코딩 동아리예요. 부원 ' + e.members + '명이 팀을 나눠 직접 만든 프로젝트 12개를 이번 발표회에 가지고 나왔어요. 체험형 8팀은 직접 해 볼 수 있고, 전시형 4팀은 ' + DATA.showPlace + '에서 볼 수 있어요.</p>';
    }
    if (id === 'exp') return '<p>직접 해 볼 수 있는 8팀이에요. 1부와 2부에 4팀씩 운영하고, 체험하면 담당자가 도장을 찍어 줘요. 카드를 누르면 지도에서 자리를 보여 줘요.</p>' + teamCards('exp');
    if (id === 'exh') return '<p>' + DATA.showPlace + '에 계속 전시하는 4팀이에요. 전시형은 도장이 없어요. 카드를 누르면 지도에서 자리를 보여 줘요.</p>' + teamCards('exh');
    if (id === 'career') {
      return '<p>컴퓨터와 소프트웨어 분야 진로 4가지를 직접 체험하는 전시예요. 도장은 없으니 관심 있는 분야를 자유롭게 골라 보세요.</p><div class="team-grid">' +
        DATA.career.map(function (c) {
          return '<button type="button" class="team-card" data-field="' + c.id + '" style="--accent:' + window.CODEON_MAP.COLORS.career.css + '"><span class="name">PC ' + c.pc + ' · ' + esc(c.name) + '</span><span class="topic">' + esc(c.goal) + '</span><span class="desc">' + esc(c.how) + '</span></button>';
        }).join('') + '</div>';
    }
    if (id === 'stamp') {
      return '<p>도장판의 칸 ' + s.slots + '개를 모두 채워 출구로 오세요.</p><img class="stamp-card" src="assets/stamp-card.jpg" alt="도장판: 도장 칸 ' + s.slots + '개와 코드온 여우 그림">' +
        '<h3>도장 받는 법</h3><ul class="rule-list">' + s.rules.map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') + '</ul>' +
        '<h3>다 모으면</h3><p>' + esc(s.reward) + ' ' + esc(s.snackNote) + '</p>';
    }
    if (id === 'photo') {
      var z = bot.zoneById.photo;
      return '<p>' + esc(z.desc) + '</p><h3>이용 순서</h3><ol class="flow"><li>도장 ' + DATA.stamp.slots + '개 모으기</li><li>출구에서 포토부스 티켓 고르기</li><li>' + z.seats.join('·') + '번 책상 옆 포토부스에서 촬영</li><li>인화가 끝나면 티켓 번호로 사진 받기</li></ol>' +
        '<p>포토부스에서는 도장을 찍지 않아요.</p><p><button type="button" class="btn" data-zone="photo">지도에서 포토부스 보기</button> <button type="button" class="btn primary" data-open-booth>사진 찍어 보기</button></p>' +
        ((DATA.photoFrames || []).length ? '<h3>사진 틀 ' + DATA.photoFrames.length + '가지</h3><p class="frame-sum">' + frameGroups().map(function (g) { return '<b>' + esc(g.name) + ' ' + g.n + '가지</b>'; }).join('') + '</p><p>이 중 하나를 골라 네 컷 사진을 담아요. 누르면 크게 볼 수 있어요.</p><div class="frame-grid">' +
          DATA.photoFrames.map(function (f, i, all) {
            var head = f.group && (!i || all[i - 1].group !== f.group) ? '<h4 class="frame-group">' + esc(f.group) + ' <span>' + all.filter(function (q) { return q.group === f.group; }).length + '가지</span></h4>' : '';
            return head + '<button type="button" class="frame" data-frame="' + f.id + '"><img src="' + esc(f.file) + '" alt="' + esc(f.name) + ' 사진 틀" loading="lazy"><span>' + esc(f.name) + '</span></button>';
          }).join('') + '</div>' : '');
    }
    return '';
  }
  function frameGroups() { var out = []; (DATA.photoFrames || []).forEach(function (f) { var g = out.filter(function (q) { return q.name === f.group; })[0]; if (g) g.n++; else out.push({ name: f.group, n: 1 }); }); return out; }
  function openSheet(tab) {
    closeHowto();
    $('tabs').innerHTML = TABS.map(function (t) {
      return '<button type="button" role="tab" data-tab="' + t.id + '" aria-selected="' + (t.id === tab) + '">' + t.label + '</button>';
    }).join('');
    $('sheetContent').innerHTML = tabContent(tab);
    $('sheetContent').scrollTop = 0;
    $('sheet').hidden = false;
  }
  function closeSheet() { $('sheet').hidden = true; }
  $('guideBtn').addEventListener('click', function () { stopTour(); openSheet('event'); });
  $('sheet').addEventListener('click', function (e) {
    var t = e.target;
    if (t.closest('[data-close]')) { closeSheet(); return; }
    var tab = t.closest('[data-tab]');
    if (tab) { openSheet(tab.dataset.tab); return; }
    var card = t.closest('[data-team]');
    if (card) {
      var team = bot.teamById[card.dataset.team], pl = bot.placeOf(team);
      closeSheet(); setRoute(false);
      if (pl) { if (pl.part) setPart(pl.part); map.focus([pl.zone.id]); showDetail(pl.zone.id); }
      return;
    }
    var f = t.closest('[data-field]');
    if (f) {
      var z = DATA.zones.filter(function (q) { return q.field === f.dataset.field; })[0];
      closeSheet(); setRoute(false);
      if (z) { map.focus([z.id]); showDetail(z.id); }
      return;
    }
    var fr = t.closest('[data-frame]');
    if (fr) { openFrame(fr.dataset.frame); return; }
    if (t.closest('[data-open-booth]')) { openBooth(); return; }
    var zb = t.closest('[data-zone]');
    if (zb) { closeSheet(); setRoute(false); map.focus([zb.dataset.zone]); showDetail(zb.dataset.zone); }
  });

  // ---------- 숨은 기능: 여우가 교탁 밑에 숨었다가 커다랗게 솟아올라 노려보고, 하품을 하고 일하러 돌아간다 ----------
  var SCARE_MS = window.CODEON_FOX.SECONDS * 1000, scaring = false;
  function foxScare() {
    if (scaring) return;
    scaring = true;
    var composer = $('composer'), q = $('q'), button = composer.querySelector('button');
    var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // 채팅 잠그기
    var oldHint = q.placeholder;
    busy = true; q.disabled = true; button.disabled = true; q.blur();
    q.placeholder = '여우가 지켜보고 있어요...';
    composer.classList.add('locked');
    stopTour(); hideDetail(); setRoute(false);
    // 장면 번호: 1 숨기, 2 솟아오르기, 3 교탁을 쾅 짚고 노려보기, 4 풀리기, 5 하품, 6 돌아가기, 7 끝
    map.foxRage(SCARE_MS / 1000, function (n) {
      if (n === 1) $('stage').classList.add('gloom');
      if (n === 4) $('stage').classList.remove('gloom');
      if (n === 3 && !calm) { $('app').classList.add('shaking'); setTimeout(function () { $('app').classList.remove('shaking'); }, 600); }
    });
    setTimeout(function () {
      scaring = false; $('stage').classList.remove('gloom');
      busy = false; q.disabled = false; button.disabled = false; q.placeholder = oldHint;
      composer.classList.remove('locked');
    }, SCARE_MS);
  }

  // ---------- 사진 틀 크게 보기 ----------
  function openFrame(id) {
    var frames = DATA.photoFrames || [], i = 0;
    frames.forEach(function (f, k) { if (f.id === id) i = k; });
    var f = frames[i];
    if (!f) return;
    $('lightboxImg').src = f.file; $('lightboxImg').alt = f.name + ' 사진 틀';
    $('lightboxName').textContent = f.name + ' (' + (i + 1) + '/' + frames.length + ')';
    $('lightbox').dataset.index = String(i); $('lightbox').classList.remove('single');
    $('lightbox').hidden = false;
  }
  // 그림 한 장 크게 보기 (도장판)
  function openPicture(src, name) { $('lightboxImg').src = src; $('lightboxImg').alt = name; $('lightboxName').textContent = name; $('lightbox').classList.add('single'); $('lightbox').hidden = false; }
  $('lightbox').addEventListener('click', function (e) {
    var step = e.target.closest('[data-step]');
    if (step) {
      var frames = DATA.photoFrames, n = frames.length;
      openFrame(frames[(Number($('lightbox').dataset.index) + Number(step.dataset.step) + n) % n].id);
      return;
    }
    if (e.target.closest('[data-close]') || e.target === $('lightbox')) $('lightbox').hidden = true;
  });

  // ---------- 관리자 로그인 ----------
  function isAdmin() { return STORE.sessionGet(KEY.session) === '1'; }
  function openLogin() {
    stopTour(); closeSheet();
    $('loginMsg').textContent = '';
    $('loginPw').value = '';
    $('login').hidden = false;
    setTimeout(function () { $('loginPw').focus(); }, 50);
  }
  function closeLogin() { $('login').hidden = true; }
  function logout() { STORE.sessionSet(KEY.session, null); admin.close(); }
  $('loginForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var now = Date.now();
    if (now < state.loginLockUntil) { $('loginMsg').textContent = '여러 번 틀렸어요. ' + Math.ceil((state.loginLockUntil - now) / 1000) + '초 뒤에 다시 해 보세요.'; return; }
    if (STORE.sha256($('loginPw').value) === settings.passHash) {
      state.loginFails = 0;
      STORE.sessionSet(KEY.session, '1');
      closeLogin();
      openPanel();
    } else {
      state.loginFails++;
      if (state.loginFails >= 5) { state.loginLockUntil = now + 30000; state.loginFails = 0; }
      $('loginMsg').textContent = '비밀번호가 맞지 않아요.';
      $('loginPw').value = '';
    }
  });
  $('login').addEventListener('click', function (e) { if (e.target.closest('[data-close]')) closeLogin(); });
  function openPanel() { closeHowto(); stopTour(); closeSheet(); closeLab(); admin.open(); armIdle(); }
  function openAdmin() { if (admin.isOpen()) admin.close(); else if (isAdmin()) openPanel(); else openLogin(); }
  $('adminBtn').addEventListener('click', openAdmin);
  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey && e.shiftKey && (e.key === 'E' || e.key === 'e')) { e.preventDefault(); openAdmin(); }
    else if (e.key === 'Escape') { if (!$('howto').hidden) closeHowto(); else if (!$('lightbox').hidden) $('lightbox').hidden = true; else if (map && map.isWalking() && $('sheet').hidden && $('login').hidden && $('lab').hidden) map.walk(false); else if (!$('sheet').hidden || !$('login').hidden || !$('lab').hidden) { closeSheet(); closeLogin(); closeLab(); } else admin.close(); }
  });

  // ---------- 관리자 패널 (화면과 동작은 admin.js) ----------
  function applyHideSetting() { $('adminBtn').hidden = STORE.get(KEY.hideAdmin, false) === true; }
  var saveOk = true;
  // 설정이 바뀐 뒤 공통으로 할 일: 화면을 모두 새 설정에 맞춘다
  function refreshAll() {
    $('tempFlag').hidden = !!DATA.assignment.confirmed;
    drawNotice(); drawPartSeg(); applyHideSetting();
    var drawn = JSON.stringify([DATA.assignment, settings.texts]);   // 자리나 글이 바뀐 때만 지도를 다시 그린다
    if (map) { if (drawn !== state.drawn) { state.drawn = drawn; map.refresh(); } applyCrowd(); }
    if (!detail.hidden && state.detailId) showDetail(state.detailId, true);
    if (state.explain) renderExplain();
  }
  function drawNotice() {
    ['notice', 'splashNotice'].forEach(function (id) { $(id).hidden = !settings.notice; $(id).querySelector('span').textContent = settings.notice; });
  }
  function restoreAll(text) {
    var o = JSON.parse(text), part = settings.livePart;
    applySaved(o.settings);
    DATA.assignment.confirmed = !!o.settings.assignment.confirmed;
    STORE.set(KEY.unanswered, o.unanswered); STORE.set(KEY.feedback, o.feedback); STORE.set(KEY.hideAdmin, o.hide);
    saveOk = saveSettings();
    if (settings.livePart !== part) setPart(settings.livePart);
    refreshAll(); armIdle();
  }
  function feedbackList() { var l = STORE.get(KEY.feedback, []); return Array.isArray(l) ? l : []; }
  var admin = window.CODEON_ADMIN.create({
    DATA: DATA, STORE: STORE, bot: bot, esc: esc, intentLabel: INTENT_LABEL, statusLabel: STATUS_LABEL, maxVisitors: MAX_VISITORS,
    settings: function () { return settings; }, isAdmin: isAdmin, logout: logout,
    statusOf: statusOf, congestion: congestion, levelOf: levelOf, clampVisitors: clampVisitors, viewPart: function () { return state.part; },
    bundle: settingsBundle, apply: applySaved, applyTexts: applyTexts, setLive: setLive,
    snapshot: function () { return JSON.stringify({ settings: settingsBundle(), unanswered: readLog(), feedback: feedbackList(), hide: STORE.get(KEY.hideAdmin, false) === true }); },
    restore: restoreAll,
    changed: function () { saveOk = saveSettings(); refreshAll(); armIdle(); },
    saveFailed: function () { return !saveOk; },
    preview: applyCrowd,
    defaultAssign: function () { applyAssignment(DEFAULT_ASSIGN); },
    resetSettings: function () { applyAssignment(DEFAULT_ASSIGN); settings = freshSettings(); STORE.set(KEY.hideAdmin, false); applySaved(DATA.saved || {}); applyTexts(); setPart(settings.livePart); },
    adminHidden: function () { return STORE.get(KEY.hideAdmin, false) === true; },
    hideAdmin: function (on) { STORE.set(KEY.hideAdmin, on); },
    unanswered: readLog, feedback: feedbackList,
    setLogs: function (un, fb) { if (un) STORE.set(KEY.unanswered, un); if (fb) STORE.set(KEY.feedback, fb); },
    showZones: function (ids, part) { hideDetail(); setRoute(false); if (part) setPart(part); if (ids.length) map.highlight(ids); else map.overview(); },
    ask: function (text) { send(text); }
  });
  // 같은 컴퓨터에서 창을 두 개 띄웠을 때(방문자용 화면 + 관리자용 화면), 한쪽에서 바꾼 설정이 다른 쪽에도 바로 나오게 한다
  window.addEventListener('storage', function (e) {
    if (e.key === KEY.settings && e.newValue) {
      var obj = null, part = settings.livePart;
      try { obj = JSON.parse(e.newValue); } catch (err) { obj = null; }
      if (!obj) return;
      applySaved(obj);
      if (settings.livePart !== part && map) setPart(settings.livePart);
      refreshAll(); admin.render();
    } else if (e.key === KEY.unanswered || e.key === KEY.feedback) admin.render();
    else if (e.key === KEY.hideAdmin) applyHideSetting();
  });

  // ---------- 작동 원리 ----------
  function setExplain(on) {
    state.explain = on;
    $('explain').hidden = !on;
    $('explainBtn').setAttribute('aria-pressed', String(on));
    if (on) renderExplain();
    scrollDown();
  }
  $('explainBtn').addEventListener('click', function () { setExplain(!state.explain); });
  $('explain').addEventListener('click', function (e) { if (e.target.closest('[data-lab]')) openLab(state.lastDebug ? state.lastDebug.input : ''); });

  // 작동 원리 크게 보기 (lab.js). 채팅 기록이나 지도를 건드리지 않도록 따로 만든 챗봇을 쓴다.
  var lab = window.CODEON_LAB.create({ NLP: NLP, labels: INTENT_LABEL, esc: esc, el: $('labBody'),
    bot: window.CODEON_CHATBOT.create(DATA, MODEL, NLP, { getPart: function () { return state.part; }, getStatus: statusOf, getCongestion: congestion }) });
  function openLab(text) { stopTour(); closeSheet(); $('lab').hidden = false; lab.ask(text); }
  function closeLab() { $('lab').hidden = true; lab.stop(); }
  $('lab').addEventListener('click', function (e) { if (e.target.closest('[data-close]')) closeLab(); });

  function layerHtml(values, cols) {
    var max = 0;
    values.forEach(function (v) { if (v > max) max = v; });
    return '<div class="layer" style="grid-template-columns:repeat(' + cols + ',1fr)">' + values.map(function (v) {
      return '<i style="opacity:' + (0.07 + 0.93 * (max ? v / max : 0)).toFixed(2) + '"></i>';
    }).join('') + '</div>';
  }
  function renderExplain() {
    var el = $('explain'), d = state.lastDebug, m = bot.model, meta = m.meta || {};
    var foot = '<div class="foot"><span>어휘 ' + m.V.toLocaleString() + '개 · 은닉층 ' + m.H1 + '→' + m.H2 + ' · 의도 ' + m.K + '개 · 학습 문장 ' + (meta.samples || 0).toLocaleString() + '개</span>' +
      '<span>못 알아들은 질문 ' + readLog().length + '개 (관리자 창에서 확인)</span></div>';
    if (!d) { el.innerHTML = '<p class="empty">질문을 하나 보내면, 신경망이 그 문장을 어떻게 이해했는지 단계별로 보여 줘요.</p>' + foot; return; }

    // 1) 개체를 기호로 바꾼 문장
    var ents = d.entities.slice(), sent = '';
    Array.prototype.forEach.call(d.masked, function (ch) {
      var type = ch === NLP.PH.T ? 'T' : ch === NLP.PH.F ? 'F' : ch === NLP.PH.G ? 'G' : ch === NLP.PH.S ? 'S' : null;
      if (type) { var e = ents.shift(); sent += '<span class="ent ' + type + '">' + esc(e ? e.name : '') + (e && e.fuzzy ? ' (오타 보정)' : '') + '</span>'; }
      else sent += esc(ch);
    });
    var typeName = { T: '팀', F: '진로 분야', G: '주제', S: '자리' };
    var entText = d.entities.length ? d.entities.map(function (e) { return typeName[e.type] + ' "' + esc(e.text) + '"'; }).join(', ') + ' 을(를) 찾아 기호로 바꿨어요.' : '팀 이름이나 주제어는 없었어요.';

    var changed = d.raw[0].intent !== d.ranked[0].intent;
    var bars = d.ranked.map(function (r, i) {
      return '<div class="bar' + (i === 0 ? ' win' : '') + '"><span class="name">' + (INTENT_LABEL[r.intent] || r.intent) + '</span><span class="track"><span class="fill" style="width:' + (r.p * 100).toFixed(1) + '%"></span></span><span class="pct">' + (r.p * 100).toFixed(1) + '%</span></div>';
    }).join('');

    var pct = (d.confidence * 100).toFixed(0), why;
    if (d.reason === 'dnn' && d.chosen === 'oos') why = '"범위 밖 질문"일 확률이 ' + pct + '%라서, 아는 척하지 않고 모른다고 답했어요.';
    else if (d.reason === 'dnn') why = '확신도 ' + pct + '%로 기준(42%)을 넘어서 이 의도로 답했어요.';
    else if (d.reason === 'entity-only') why = '이름만 입력해서, 그 대상을 소개하는 답을 골랐어요.';
    else if (d.reason === 'low-confidence+entity') why = '확신도는 ' + pct + '%로 낮지만 이름을 찾았기 때문에, 그 대상을 소개하는 답을 골랐어요.';
    else if (d.reason === 'manners') why = '거친 말이나 위험한 말은 신경망에 맡기지 않고, 정해 둔 규칙으로 먼저 걸러요.';
    else if (d.reason === 'rule') why = '계산이나 놀이처럼 답이 정해진 것은 신경망 대신 간단한 규칙으로 답했어요.';
    else if (d.reason === 'playful') why = '확신도는 ' + pct + '%로 낮지만 부스 질문일 가능성도 낮아서, 장난 질문으로 보고 답했어요.';
    else if (d.reason === 'booth-word') why = '장난처럼 보였지만 부스에서 쓰는 말이 들어 있어서, 부스 질문으로 보고 답했어요.';
    else if (d.reason === 'ask-back') why = '확신도 ' + pct + '%로 기준(42%)보다 낮아서, 짐작한 뜻을 버튼으로 되물었어요.';
    else if (d.reason === 'empty') why = '읽을 수 있는 글자가 없었어요.';
    else why = '확신도 ' + pct + '%, 아는 조각 ' + (d.coverage * 100).toFixed(0) + '%로 기준에 못 미쳐서 "배우지 않은 질문"으로 처리했어요.';

    var inf = NLP.influence(m, d.feat, d.classIndex), infMax = 1e-6;
    Object.keys(inf).forEach(function (k) { infMax = Math.max(infMax, inf[k]); });
    el.innerHTML = '<div class="big"><button type="button" class="btn small primary" data-lab>크게 보기 · 단계별로 천천히</button></div>' +
      '<h3><b>1</b>개체 찾기 <span>' + entText + '</span></h3><div class="sentence">' + (sent || '(빈 문장)') + '</div>' +
      '<h3><b>2</b>글자 조각으로 쪼개기 <span>조각 ' + d.gramCount + '개 중 ' + Math.round(d.coverage * d.gramCount) + '개가 학습 때 본 조각 · 진할수록 판단에 큰 영향</span></h3>' +
      '<div class="grams">' + d.gramList.map(function (g) { return '<span class="' + (g.known ? '' : 'unk') + '"' + (inf[g.g] > 0 ? ' style="background:rgba(242,129,29,' + (0.7 * inf[g.g] / infMax).toFixed(2) + ')"' : '') + '>' + esc(g.g.replace('^', '⟨').replace('$', '⟩')) + '</span>'; }).join('') + '</div>' +
      '<h3><b>3</b>신경망 계산 <span>칸이 진할수록 강하게 반응한 뉴런</span></h3>' +
      layerHtml(d.hidden1, 32) + layerHtml(d.hidden2, 32) +
      '<h3><b>4</b>의도별 확률 <span>' + (changed ? '개체 보정으로 1위가 바뀌었어요' : '상위 5개') + '</span></h3><div class="bars">' + bars + '</div>' +
      '<h3><b>5</b>결정</h3><div class="verdict"><b>' + (INTENT_LABEL[d.chosen] || d.chosen) + '</b> · ' + why + '</div>' + foot;
  }

  // ---------- 첫 화면과 자동 초기화 ----------
  var splash = $('splash');
  // ---------- 조작 안내 ----------
  // 방문자마다 새로 시작하므로, 시작할 때마다 한 번 보여 준다. 지도를 만지거나 질문을 하면 알아서 닫힌다.
  function openHowto(auto) { if (map.isWalking() || admin.isOpen()) return; hideDetail(); $('howto').hidden = false; state.howtoAuto = !!auto; }
  function closeHowto() { $('howto').hidden = true; }
  $('howtoOk').addEventListener('click', closeHowto);
  // 챗봇 창 접기와 펴기 (접힌 동안 새 답이 오면 손잡이에 점을 찍는다)
  function setChat(open) {
    $('app').classList.toggle('chat-closed', !open); $('app').scrollLeft = 0; $('chatTab').hidden = open; $('chatTab').classList.remove('has-new');
    if (open) { var m = $('messages'); if (m) m.scrollTop = m.scrollHeight; }
  }
  $('chatFold').addEventListener('click', function () { setChat(false); $('chatTab').focus(); });
  // 창이 다 들어온 뒤에 입력 칸으로 간다 (들어오는 도중에 가면 브라우저가 화면을 밀어서 모션이 끊긴다)
  $('chatTab').addEventListener('click', function () { setChat(true); var q = $('q'); if (q && !(window.matchMedia && window.matchMedia('(pointer: coarse)').matches)) setTimeout(function () { if (!$('app').classList.contains('chat-closed')) q.focus({ preventScroll: true }); }, 400); });
  // 전체화면: 단추를 누르거나 F11. 걷는 중에 Esc 를 누르면 브라우저가 전체화면부터 푼다.
  var fsRoot = document.documentElement;
  function fsOn() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }
  function fsSync() { var on = fsOn(), b = $('fullBtn'); b.setAttribute('aria-pressed', String(on)); b.title = on ? '전체화면 끝내기' : '전체화면'; b.setAttribute('aria-label', b.title); }
  $('fullBtn').addEventListener('click', function () {
    try {
      if (fsOn()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      else { var r = (fsRoot.requestFullscreen || fsRoot.webkitRequestFullscreen).call(fsRoot); if (r && r.catch) r.catch(function () {}); }
    } catch (e) { /* 전체화면을 막아 둔 브라우저에서는 아무 일도 하지 않는다 */ }
  });
  document.addEventListener('fullscreenchange', fsSync); document.addEventListener('webkitfullscreenchange', fsSync);
  if (!(fsRoot.requestFullscreen || fsRoot.webkitRequestFullscreen)) $('fullBtn').hidden = true;
  $('helpBtn').addEventListener('click', function () { if ($('howto').hidden) { stopTour(); setRoute(false); openHowto(); } else closeHowto(); });
  function showSplash() {
    splash.classList.remove('gone'); drawBest();
    if (map) map.setAutoRotate(true);
  }
  function drawBest() { var p = $('missionBest'), b = mission && mission.best(); p.hidden = !(b && b.count); if (b && b.count) p.innerHTML = '1분 미션 오늘 최고 기록 <b>' + b.score.toLocaleString() + '점</b>'; }
  function hideSplash() {
    splash.classList.add('gone');
    map.setAutoRotate(false);
    map.overview();
    armIdle();
    if (DATA.showControls !== false) setTimeout(function () { if (splash.classList.contains('gone') && !map.isWalking() && !(mission && mission.isOn()) && detail.hidden && $('routeBar').hidden && !state.tour && messages.querySelectorAll('.msg.user').length === 0) openHowto(true); }, 500);
  }
  function resetAll() {
    if (booth) booth.close();
    if (mission) mission.stop();
    if (quest) quest.reset();
    stopTour(); closeSheet(); closeLogin(); closeLab(); closeHowto(); hideDetail(); setRoute(false); map.walk(false); setChat(true);
    $('lightbox').hidden = true;
    logout();   // 자리를 비운 사이에 다른 사람이 관리자 패널을 쓰지 못하게
    setPart(settings.livePart);   // 방문자가 다른 부를 보고 있었어도 지금 운영하는 부로 돌아온다
    state.lastDebug = null;
    if (state.explain) renderExplain();
    greet();
    map.overview();
    $('q').value = '';
    showSplash();
  }
  function armIdle() {
    clearTimeout(state.idleTimer);
    if (!settings.idle) return;
    state.idleTimer = setTimeout(function () {
      if (!splash.classList.contains('gone')) return;
      if (state.tour) { armIdle(); return; }   // 투어가 도는 동안에는 초기화하지 않음
      resetAll();
    }, (admin.isOpen() ? Math.max(settings.idle, ADMIN_IDLE_SEC) : settings.idle) * 1000);
  }
  document.addEventListener('mousemove', function () { if (map && map.isWalking() && document.pointerLockElement && Date.now() - (state.armedAt || 0) > 1000) { state.armedAt = Date.now(); armIdle(); } });   // 마우스로 둘러보는 동안에도 첫 화면으로 돌아가지 않게
  ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(function (ev) {
    window.addEventListener(ev, armIdle, { passive: true });
  });
  $('startBtn').addEventListener('click', function () { hideSplash(); setTimeout(function () { $('q').focus(); }, 400); });
  $('missionBtn').addEventListener('click', function () { if (!mission) return; hideSplash(); mission.open(); });
  $('resetBtn').addEventListener('click', resetAll);

  // ---------- 시작 ----------
  function start() {
    var e = DATA.event;
    $('eventLine').textContent = e.title + ' · ' + e.dateText + ' · ' + e.place;
    $('splashLine').textContent = e.dateText + ' ' + e.timeText + ' · ' + e.place;
    $('tempFlag').hidden = !!DATA.assignment.confirmed;
    applyHideSetting(); drawNotice();
    state.drawn = JSON.stringify([DATA.assignment, settings.texts]);
    if (DATA.theme === 'christmas') {
      document.body.classList.add('xmas');
      for (var i = 0, flakes = ''; i < 34; i++) {
        var size = 3 + Math.random() * 5, time = 14 + Math.random() * 16;
        flakes += '<i style="left:' + (Math.random() * 100).toFixed(1) + '%;width:' + size.toFixed(1) + 'px;height:' + size.toFixed(1) + 'px;opacity:' + (0.5 + Math.random() * 0.5).toFixed(2) + ';animation-duration:' + time.toFixed(1) + 's;animation-delay:-' + (Math.random() * time).toFixed(1) + 's"></i>';
      }
      $('snow').innerHTML = flakes;
    }
    buildPartSeg();
    buildLegend();

    map = window.CODEON_MAP.create($('map'), DATA, {
      onSelect: function (id) {
        stopTour(); closeHowto();
        if (admin.onZone(id)) return;
        if (!id) { hideDetail(); map.clear(); return; }
        setRoute(false);
        map.focus([id]); showDetail(id);
      },
      onBooth: function () {
        if (!splash.classList.contains('gone')) return;
        stopTour(); closeHowto();
        if (admin.onZone('photo')) return;
        openBooth();
      },
      onFox: function () {
        if (!splash.classList.contains('gone')) return;
        // 숨은 기능: 3초 안에 여우를 3번 누르면 여우가 하소연한다
        var now = Date.now();
        foxClicks = foxClicks.filter(function (t) { return now - t < 3000; });
        foxClicks.push(now);
        if (foxClicks.length >= 3) {
          foxClicks = [];
          addBot('그만 건드려... 지금 이걸 만드는 부기장은 몇 시에 잘 수 있을까... 살려줘');
          foxScare();
        } else if (foxClicks.length === 1) {
          addBot('저를 찾았네요! 저는 코드온 마스코트 여우예요. 궁금한 부스가 있으면 물어보세요.', ['추천해줘', '코드온이 뭐야?']);
        }
      },
      // 1인칭으로 걷기
      onWalk: function (on, locked) {
        $('stage').classList.toggle('walking', on);
        $('walkUi').hidden = !on; $('walkAim').hidden = !on; if (quest) quest.walk(on); if (!on && mission && mission.isOn()) mission.stop();
        $('walkLook').innerHTML = locked ? '<kbd>마우스</kbd> 둘러보기 <kbd>Esc</kbd> 마우스 풀기' : '<kbd>끌기</kbd> 둘러보기 <kbd>Esc</kbd> 그만';
      },
      // 조준점이 무엇을 가리키는지. 단추 글자는 도장판 체험(quest.js)이 정한다
      onAim: function (t) {
        var b = $('walkNear'), text = t && quest ? quest.label(t) : '';
        if (t && t.kind === 'zone' && !detail.hidden && state.detailId === t.zone && /설명 보기$/.test(text)) text = '설명 닫기';
        b.hidden = !t; $('walkAim').classList.toggle('on', !!t);
        if (t && b.querySelector('span').textContent !== text) b.querySelector('span').textContent = text;
      },
      onAct: function (t) {
        if (mission && mission.act(t)) return;
        if (quest && quest.act(t)) return;
        if (t.kind === 'fox') map.pokeFox();
        else if (t.kind === 'zone') { if (!detail.hidden && state.detailId === t.zone) { hideDetail(); map.setCard(null); } else { showDetail(t.zone); map.setCard(t.zone); } }
      },
      onLeave: function () { hideDetail(); map.setCard(null); },
      canPan: function () { return splash.classList.contains('gone') && $('sheet').hidden && $('login').hidden && $('lab').hidden && $('lightbox').hidden; },
      // 빈 의자 가까이 가면 앉기 단추가 나온다
      onSeat: function (s) { var b = $('walkSit'); b.hidden = !s; b.querySelector('span').textContent = s === 'sit' ? '일어서기' : '앉기'; $('walkNear').classList.toggle('lifted', !!s); },
      onUserMove: function () { $('hint').hidden = true; closeHowto(); if (state.tour) stopTour(); }
    });
    if (map.isReal) document.body.classList.add('real');
    // 1인칭 도장판 체험
    if (window.CODEON_QUEST && window.CODEON_CARD) quest = window.CODEON_QUEST.create({
      DATA: DATA, map: map, ui: $('walkUi'), booth: openBooth, zone: zoneDef, teamOf: teamOfZone, title: map.zoneTitle,
      detail: function (id) { showDetail(id); map.setCard(id); }, chip: function (text) { var c = $('walkChip'); c.hidden = !text; c.textContent = text; }
    });
    if (window.CODEON_BOOTH && DATA.photoBooth) booth = window.CODEON_BOOTH.create({ DATA: DATA, map: map, stage: $('stage'), busy: armIdle });
    // 1분 미션
    if (window.CODEON_MISSION && quest && DATA.mission && DATA.mission.on) {
      mission = window.CODEON_MISSION.create({
        DATA: DATA, map: map, quest: quest, stage: $('stage'), zone: zoneDef, title: map.zoneTitle, booth: openBooth, home: resetAll,
        isOpen: function (id) { return zoneStatus(id) !== 'stop'; },
        prepare: function () { stopTour(); setRoute(false); closeSheet(); closeHowto(); hideDetail(); setChat(false); setPart(settings.livePart); },
        ask: function (text) { hideDetail(); setChat(true); send(text); setTimeout(hideDetail, 420); }, fold: function () { hideDetail(); setChat(false); }
      });
      $('missionBtn').hidden = false; document.querySelector('[data-view="mission"]').hidden = false; drawBest();
    }
    setPart(settings.livePart);
    autoPart(); setInterval(autoPart, 20000);
    applyCrowd();
    greet();
    map.setAutoRotate(true);
    window.CODEON_APP = { map: map, bot: bot, send: send, setChat: setChat, state: state, settings: function () { return settings; }, routePlan: routePlan, lab: lab, admin: admin, booth: booth, quest: quest, mission: mission };
  }

  // 3D 안의 글자(칠판, 좌석 번호)에 글꼴이 적용되도록, 글꼴을 먼저 불러온 뒤 시작한다
  var started = false;
  function once() { if (!started) { started = true; start(); } }
  if (document.fonts && document.fonts.load) {
    Promise.all([document.fonts.load('700 20px Pretendard'), document.fonts.load('400 20px Jua')]).then(once, once);
    setTimeout(once, 1800);
  } else once();
})();
