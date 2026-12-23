/*
 * admin.js — 관리자 패널
 * ------------------------------------------------------------
 * 챗봇이 있던 오른쪽 자리에 열린다. 지도를 가리지 않으므로, 바꾼 결과를 바로 보면서 쓸 수 있다.
 *   운영       지금 몇 부인지, 부스 상태, 붐비는 정도, 공지
 *   자리       두 자리를 차례로 눌러 팀 맞바꾸기
 *   팀 설명    챗봇과 지도에 나오는 팀 소개 글 고치기
 *   질문 기록  못 알아들은 질문과 틀렸다고 표시된 답
 *   설정       비밀번호, 파일로 저장하고 불러오기
 * 무엇을 바꾸든 바로 저장되고, 아래 막대의 "되돌리기"로 바로 전 상태로 돌아갈 수 있다.
 * 설정을 읽고 쓰는 일은 app.js 가 하고, 이 파일은 화면과 누르는 동작만 맡는다. (app.js 가 넘겨 주는 ctx 로 연결)
 */
(function (root) {
  'use strict';
  var DEFAULT_HASH = 'f63851b6643059304f1f35d68b6bc1de175296b13de8b854c754ab20d261dda4';   // 처음 비밀번호
  var STALE_MIN = 20;   // 상태를 표시한 지 이 시간(분)이 지나면 아직 맞는지 물어본다
  var STATES = ['ok', 'busy', 'stop'], SHORT = { ok: '가능', busy: '대기', stop: '중단' };
  var PLAN_ORDER = ['B', 'A', 'D', 'C'];   // 칠판을 위에 두고 본 책상 순서
  var PRESET = [{ n: 10, label: '여유' }, { n: 25, label: '보통' }, { n: 45, label: '혼잡' }];
  var PEOPLE = [{ v: 'all', label: '모두 보이기' }, { v: 'staff', label: '방문자 숨기기' }, { v: 'none', label: '모두 숨기기' }];
  var IDLE = [{ s: 60, label: '1분' }, { s: 120, label: '2분' }, { s: 300, label: '5분' }, { s: 0, label: '안 함' }];

  function create(ctx) {
    var DATA = ctx.DATA, STORE = ctx.STORE, bot = ctx.bot, esc = ctx.esc, LABEL = ctx.intentLabel;
    var $ = function (id) { return document.getElementById(id); };
    var panel = $('admin'), body = $('adminBody'), toastEl = $('adminToast');
    var tab = 'live', pick = null, openTeam = null, undo = null, groups = [], timer = null;
    var TABS = [{ id: 'live', label: '운영' }, { id: 'seat', label: '자리' }, { id: 'team', label: '팀 설명' }, { id: 'log', label: '질문 기록' }, { id: 'set', label: '설정' }];

    function S() { return ctx.settings(); }
    function btn(act, label, cls, extra) { return '<button type="button" class="btn ' + (cls || '') + '" data-act="' + act + '"' + (extra || '') + '>' + label + '</button>'; }

    // ---------- 바꾸기와 되돌리기 ----------
    // 바꾸기 전 상태를 통째로 적어 두었다가, 되돌리기를 누르면 그대로 덮어쓴다
    function change(message, fn, opt) {
      var before = ctx.snapshot();
      fn();
      undo = before;
      ctx.changed();
      if (!(opt && opt.keep)) render(); else renderHead();
      toast(message, true);
    }
    function toast(message, canUndo, bad) {
      toastEl.hidden = !message;
      toastEl.className = 'admin-toast' + (bad ? ' bad' : '');
      toastEl.innerHTML = '<span>' + esc(message) + '</span>' + (canUndo && undo ? btn('undo', '되돌리기', 'small') : '');
      if (message && !bad && ctx.saveFailed()) toastEl.firstChild.textContent += ' (이 브라우저에는 저장하지 못했어요)';
    }

    // ---------- 운영 ----------
    function nameOf(key) { return bot.teamById[key] ? bot.teamById[key].name : key === 'photo' ? '포토부스' : bot.careerById[bot.zoneById[key].field].name; }
    function minutesOf(key) { var at = S().statusAt[key]; return at ? Math.max(0, Math.floor((Date.now() - at) / 60000)) : 0; }
    function agoText(key) {
      if (ctx.statusOf(key) === 'ok') return '';
      var m = minutesOf(key);
      return m >= STALE_MIN ? m + '분 지남 · 아직 맞나요?' : m < 1 ? '방금 바꿈' : m + '분째';
    }
    function statusRow(key, zoneId, seat) {
      var now = ctx.statusOf(key);
      return '<li class="op-row ' + now + '" data-row="' + zoneId + '"><div class="who"><b>' + esc(nameOf(key)) + '</b><span>' + seat + '<em data-ago="' + key + '" class="' + (minutesOf(key) >= STALE_MIN ? 'old' : '') + '">' + agoText(key) + '</em></span></div>' +
        '<div class="op-seg" role="group" aria-label="' + esc(nameOf(key)) + ' 상태">' + STATES.map(function (s) {
          return '<button type="button" class="' + s + '" data-st="' + key + '|' + s + '" aria-pressed="' + (s === now) + '" title="' + ctx.statusLabel[s] + '">' + SHORT[s] + '</button>'; }).join('') + '</div></li>';
    }
    function liveTab() {
      var s = S(), live = s.livePart, A = DATA.assignment['part' + live];
      var team = ['A', 'B', 'C', 'D'].map(function (z) { return statusRow(A[z], z, bot.zoneById[z].seats.join('·') + '번 '); }).join('');
      var rest = DATA.zones.filter(function (z) { return z.kind === 'career' || z.kind === 'photo'; }).map(function (z) { return statusRow(z.id, z.id, z.seats.join('·') + '번 '); }).join('');
      var any = Object.keys(s.status).length;
      return '<section><h3>지금 운영하는 부</h3><div class="big-seg" role="group" aria-label="지금 운영하는 부">' + DATA.parts.map(function (p) {
          return '<button type="button" data-live="' + p.id + '" aria-pressed="' + (p.id === live) + '"><b>' + p.label + '</b><span>' + p.time + '</span></button>'; }).join('') + '</div>' +
        '<p class="help">교대할 때 눌러 주세요. 챗봇의 "지금" 답과 추천 동선이 여기에 맞춰지고, 새로고침해도 그대로예요.</p></section>' +
        '<section><div class="h-row"><h3>부스 상태</h3>' + (any ? btn('clear-status', '모두 가능으로', 'small') : '') + '</div>' +
        '<h4>' + DATA.parts[live - 1].label + ' 체험</h4><ul class="op-list">' + team + '</ul><h4>진로 전시 · 포토부스</h4><ul class="op-list">' + rest + '</ul>' +
        '<p class="help">대기로 두면 뒤로 미뤄서 추천하고, 중단으로 두면 추천에서 빼요.</p></section>' +
        '<section><h3>붐비는 정도 <span class="lv ' + ctx.congestion().level + '">' + ctx.congestion().label + '</span></h3><div class="preset">' + PRESET.map(function (p) {
          return '<button type="button" class="btn" data-vis="' + p.n + '" aria-pressed="' + (ctx.levelOf(s.visitors) === ctx.levelOf(p.n)) + '">' + p.label + '</button>'; }).join('') + '</div>' +
        '<div class="visitors"><input type="range" id="visRange" min="0" max="' + ctx.maxVisitors + '" step="1" value="' + s.visitors + '" aria-label="방문 인원수 조절"><input class="num" type="number" id="visNum" min="0" max="' + ctx.maxVisitors + '" value="' + s.visitors + '" aria-label="방문 인원수"><span>명</span></div>' +
        '<p class="help">지도에 걸어 다니는 사람 수예요. ' + DATA.congestion.quietBelow + '명 미만은 여유, ' + DATA.congestion.busyFrom + '명 이상은 혼잡으로 보고 추천 동선을 바꿔요.</p>' +
        '<h4>사람 모형</h4><div class="preset" role="group" aria-label="사람 모형 보이기">' + PEOPLE.map(function (p) { return '<button type="button" class="btn" data-people="' + p.v + '" aria-pressed="' + ((s.people || 'all') === p.v) + '">' + p.label + '</button>'; }).join('') + '</div>' +
        '<p class="help">지도를 깔끔하게 보거나 화면이 느릴 때 숨겨요. 숨겨도 붐비는 정도와 추천 동선은 그대로예요.</p></section>' +
        '<section><h3>공지</h3><div class="inline"><input type="text" id="noticeText" maxlength="60" value="' + esc(s.notice) + '" placeholder="예: 2부는 10분 뒤에 시작해요" aria-label="공지 내용">' + btn('notice-on', s.notice ? '고치기' : '띄우기', 'primary') + (s.notice ? btn('notice-off', '내리기') : '') + '</div>' +
        '<p class="help">첫 화면과 챗봇 위에 한 줄로 나와요.</p></section>';
    }

    // ---------- 자리 ----------
    function slotCard(g, k) {
      var t = bot.teamById[DATA.assignment[g][k]], z = bot.zoneById[g === 'exhibit' ? 'ex' + k : k];
      var on = pick && pick.g === g && pick.k === k, can = pick && !on && (pick.g === 'exhibit') === (g === 'exhibit');
      return '<button type="button" class="slot' + (can ? ' can' : '') + '" data-slot="' + g + '.' + k + '" aria-pressed="' + !!on + '"><small>' + (z.seats ? z.seats.join('·') + '번' : z.name) + '</small><b>' + esc(t.name) + '</b></button>';
    }
    function seatTab() {
      var A = DATA.assignment, live = S().livePart;
      var picked = pick ? bot.teamById[A[pick.g][pick.k]].name : '';
      return '<p class="lead' + (pick ? ' on' : '') + '" role="status">' + (pick ? '<b>' + esc(picked) + '</b> 팀을 골랐어요. 바꿀 자리를 누르세요. ' + btn('unpick', '취소', 'small') : '두 자리를 차례로 누르면 팀이 서로 바뀌어요.') + '</p>' +
        '<div class="plans">' + [1, 2].map(function (p) {
          return '<section class="plan"><h3>' + DATA.parts[p - 1].label + ' <span>' + DATA.parts[p - 1].time + '</span>' + (p === live ? '<em>지금</em>' : '') + '</h3><div class="board">칠판</div><div class="slots">' + PLAN_ORDER.map(function (k) { return slotCard('part' + p, k); }).join('') + '</div></section>'; }).join('') + '</div>' +
        '<section class="plan"><h3>' + DATA.showPlace + ' 전시 <span>교실에서 볼 때 왼쪽부터</span></h3><div class="slots four">' + ['1', '2', '3', '4'].map(function (k) { return slotCard('exhibit', k); }).join('') + '</div></section>' +
        '<label class="check"><input type="checkbox" id="confirmChk"' + (A.confirmed ? ' checked' : '') + '>자리 확정 <small>화면과 챗봇 답에서 "임시 배정" 표시를 없애요</small></label>' +
        '<div class="editor-actions">' + btn('reset-assign', '처음 배정으로') + '</div>';
    }
    function pressSlot(g, k) {
      var A = DATA.assignment;
      if (pick && pick.g === g && pick.k === k) { pick = null; render(); ctx.showZones([]); return; }
      if (!pick || (pick.g === 'exhibit') !== (g === 'exhibit')) {
        pick = { g: g, k: k };
        toast('');
        render();
        ctx.showZones([g === 'exhibit' ? 'ex' + k : k], g === 'part1' ? 1 : g === 'part2' ? 2 : 0);
        return;
      }
      var p = pick, a = A[p.g][p.k], b = A[g][k];
      pick = null;
      change(bot.teamById[a].name + ' 팀과 ' + bot.teamById[b].name + ' 팀의 자리를 바꿨어요.', function () { A[p.g][p.k] = b; A[g][k] = a; });
      ctx.showZones([p, { g: g, k: k }].filter(function (x) { return x.g === g; }).map(function (x) { return g === 'exhibit' ? 'ex' + x.k : x.k; }), g === 'part1' ? 1 : g === 'part2' ? 2 : 0);
    }

    // ---------- 팀 설명 ----------
    var FIELDS = [{ k: 'topic', label: '주제', max: 45, rows: 0 }, { k: 'desc', label: '소개', max: 160, rows: 3 }, { k: 'how', label: '체험 방법', max: 160, rows: 3 }];
    function teamTab() {
      function row(t) {
        var edited = !!S().texts[t.id], open = openTeam === t.id;
        return '<li class="tm' + (open ? ' open' : '') + '"><button type="button" class="tm-head" data-team-open="' + t.id + '" aria-expanded="' + open + '"><b>' + esc(t.name) + '</b><span data-topic="' + t.id + '">' + esc(t.topic) + '</span><em data-edited="' + t.id + '"' + (edited ? '' : ' hidden') + '>고침</em></button>' +
          (open ? '<div class="tm-body">' + FIELDS.map(function (f) {
            var id = 'tx-' + f.k, label = f.k === 'how' && t.type === 'exh' ? '관람 방법' : f.label;
            return '<label class="field" for="' + id + '">' + label + '</label>' + (f.rows ? '<textarea id="' + id + '" rows="' + f.rows + '" maxlength="' + f.max + '" data-tx="' + t.id + '|' + f.k + '">' + esc(t[f.k]) + '</textarea>' : '<input type="text" id="' + id + '" maxlength="' + f.max + '" data-tx="' + t.id + '|' + f.k + '" value="' + esc(t[f.k]) + '">');
          }).join('') + '<div class="editor-actions">' + btn('team-save', '저장', 'primary') + btn('team-see', '챗봇 답으로 보기', '', ' data-id="' + t.id + '"') + btn('team-reset', '원래 글로', '', ' data-id="' + t.id + '"') + '</div></div>' : '') + '</li>';
      }
      function list(type) { return '<ul class="tm-list">' + DATA.teams.filter(function (t) { return t.type === type; }).map(row).join('') + '</ul>'; }
      return '<p class="lead">팀을 눌러 글을 고치세요. 다른 칸으로 옮기면 저장되고, 지도와 챗봇 답에 바로 나와요.</p><h3>체험형</h3>' + list('exp') + '<h3>전시형</h3>' + list('exh');
    }
    // 칸 하나 또는 여러 개를 한 번에 저장한다. 바뀐 것이 있으면 true
    function saveText(els) {
      var list = [], t = null;
      (els.length === undefined ? [els] : Array.prototype.slice.call(els)).forEach(function (el) {
        var p = el.dataset.tx.split('|'), v = el.value.replace(/\s+/g, ' ').trim(); t = bot.teamById[p[0]];
        if (!v) { el.value = t[p[1]]; toast('빈칸으로는 저장할 수 없어서 원래 글을 남겼어요.', false, true); } else if (v !== t[p[1]]) list.push([p[1], v]);
      });
      if (!list.length) return false;
      // 다시 그리면 누르려던 단추가 사라질 수 있으므로, 글만 저장하고 필요한 곳만 고친다
      change(t.name + ' 팀의 글을 저장했어요.', function () { var tx = S().texts; tx[t.id] = tx[t.id] || {}; list.forEach(function (x) { tx[t.id][x[0]] = x[1]; }); ctx.applyTexts(); }, { keep: true });
      var badge = body.querySelector('[data-edited="' + t.id + '"]'), topic = body.querySelector('[data-topic="' + t.id + '"]');
      if (badge) badge.hidden = !S().texts[t.id];
      if (topic) topic.textContent = t.topic;
      return true;
    }

    // ---------- 질문 기록 ----------
    function plain(q) { return String(q).toLowerCase().replace(/[\s?!.,~]/g, ''); }
    function when(at) { var d = new Date(at); if (isNaN(d)) return ''; function p(x) { return (x < 10 ? '0' : '') + x; } return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); }
    // 같은 질문은 한 줄로 묶고, 많이 나온 것부터 보여 준다
    function group(list, kind) {
      var by = {}, out = [];
      list.forEach(function (x) {
        var k = plain(x.q), g = by[k];
        if (!g) { g = by[k] = { kind: kind, key: k, q: x.q, n: 0, items: [] }; out.push(g); }
        g.n++; g.at = x.at; g.items.push(x);
      });
      return out.sort(function (a, b) { return b.n - a.n || String(b.at).localeCompare(String(a.at)); });
    }
    function logTab() {
      var fb = ctx.feedback(), un = ctx.unanswered(), down = fb.filter(function (f) { return f.vote !== 'up'; });
      var gu = group(un, 'un'), gd = group(down, 'down');
      groups = gu.concat(gd);
      function item(g, i) {
        var last = g.items[g.items.length - 1];
        var notes = g.kind === 'down' ? g.items.map(function (f) { return [f.want ? '원한 답: ' + (LABEL[f.want] || f.want) : '', f.comment || ''].filter(Boolean).join(' · '); }).filter(Boolean) : [];
        return '<li class="q-item"><div><b>' + esc(g.q) + '</b>' + (g.n > 1 ? '<em>' + g.n + '번</em>' : '') + '<span>' + when(g.at) + (g.kind === 'down' ? ' · 챗봇은 "' + esc(LABEL[last.intent] || last.intent) + '"(으)로 답함' : '') + '</span>' + notes.slice(0, 3).map(function (n) { return '<p>' + esc(n) + '</p>'; }).join('') + '</div>' +
          '<button type="button" class="btn small" data-del="' + i + '" aria-label="' + esc(g.q) + ' 지우기">지우기</button></li>';
      }
      function list(arr, from, empty) { return arr.length ? '<ul class="q-list">' + arr.map(function (g, i) { return item(g, from + i); }).join('') + '</ul>' : '<p class="empty-note">' + empty + '</p>'; }
      var total = fb.length + un.length;
      return '<div class="stat-row"><div class="stat"><b>' + un.length + '</b><span>못 알아들음</span></div><div class="stat"><b>' + down.length + '</b><span>틀렸다고 함</span></div><div class="stat"><b>' + (fb.length - down.length) + '</b><span>도움 됐다고 함</span></div></div>' +
        '<div class="editor-actions">' + btn('save-log', '엑셀용 파일로 저장', 'primary', total ? '' : ' disabled') + btn('copy-train', '학습 자료로 복사', '', total ? '' : ' disabled') + btn('clear-log', '모두 비우기', '', total ? '' : ' disabled') + '</div>' +
        '<section><h3>못 알아들은 질문</h3>' + list(gu, 0, '아직 없어요. 챗봇이 답하지 못한 질문이 여기에 쌓여요.') + '</section>' +
        '<section><h3>틀렸다고 표시된 답</h3>' + list(gd, gu.length, '아직 없어요. 방문자가 답 아래 "틀렸어요"를 누르면 여기에 쌓여요.') + '</section>';
    }
    function trainingText() {
      var by = {}, lines = [];
      ctx.feedback().forEach(function (f) {
        if (f.vote === 'up') return;
        var k = f.want || '(원했던 답을 고르지 않음)';
        (by[k] = by[k] || []).push("  '" + String(f.q).replace(/'/g, '') + "',   // 챗봇 답: " + (LABEL[f.intent] || f.intent) + (f.comment ? ' / 의견: ' + f.comment : ''));
      });
      Object.keys(by).forEach(function (k) { lines.push('// ' + k + (LABEL[k] ? ' (' + LABEL[k] + ')' : '')); lines = lines.concat(by[k]); lines.push(''); });
      var un = ctx.unanswered();
      if (un.length) { lines.push('// 못 알아들은 질문 (알맞은 의도를 찾아 넣으세요)'); un.forEach(function (u) { lines.push("  '" + String(u.q).replace(/'/g, '') + "',"); }); }
      return lines.join('\n');
    }
    function csvText() {
      // 앞에 = + - @ 가 오면 엑셀이 수식으로 읽으므로 작은따옴표를 붙인다
      function cell(v) { v = String(v === undefined || v === null ? '' : v); if (/^[=+\-@]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; }
      var rows = [['시각', '구분', '질문', '챗봇이 고른 답', '확신도', '원했던 답', '의견']];
      ctx.unanswered().forEach(function (u) { rows.push([when(u.at), '못 알아들음', u.q, '', '', '', '']); });
      ctx.feedback().forEach(function (f) { rows.push([when(f.at), f.vote === 'up' ? '도움 됨' : '틀림', f.q, LABEL[f.intent] || f.intent, Math.round((f.conf || 0) * 100) + '%', f.want ? (LABEL[f.want] || f.want) : '', f.comment]); });
      return '\ufeff' + rows.map(function (r) { return r.map(cell).join(','); }).join('\r\n');
    }

    // ---------- 설정 ----------
    function setTab() {
      var s = S();
      return '<section><h3>비밀번호</h3><div class="pw"><label class="field">새 비밀번호 (4자 이상)<input type="password" id="newPw" autocomplete="new-password"></label><label class="field">한 번 더<input type="password" id="newPw2" autocomplete="new-password"></label></div>' +
        '<div class="editor-actions">' + btn('change-pw', '비밀번호 바꾸기', 'primary') + '</div>' +
        '<p class="help">방문자가 설정을 건드리지 못하게 막는 용도예요. 이 컴퓨터를 잘 아는 사람까지 막지는 못해요.</p></section>' +
        '<section><h3>가만히 두면 첫 화면으로</h3><div class="preset">' + IDLE.map(function (x) { return '<button type="button" class="btn" data-idle="' + x.s + '" aria-pressed="' + (s.idle === x.s) + '">' + x.label + '</button>'; }).join('') + '</div>' +
        '<p class="help">앞에서 발표할 때는 "안 함"으로 두면 설명하는 도중에 화면이 돌아가지 않아요.</p></section>' +
        '<section><h3>저장하고 옮기기</h3><p class="help">바꾼 내용은 이 컴퓨터의 이 브라우저에만 저장돼요. 다른 컴퓨터에서 쓰려면 파일로 저장해서 옮기세요.</p>' +
        '<div class="editor-actions">' + btn('save-settings', '설정 파일로 저장', 'primary') + '<label class="btn file">설정 파일 불러오기<input type="file" id="settingsFile" accept=".json,application/json"></label></div>' +
        '<details><summary>인터넷에 올린 사이트에 적용하기</summary><p>아래 코드를 복사해서 js/data.js 의 <b>var saved = null;</b> 에서 null 자리에 붙여넣고 다시 올리면, 모든 방문자에게 적용돼요.</p><textarea class="code-box" id="settingsCode" rows="6" readonly spellcheck="false">' + esc(JSON.stringify(ctx.bundle(), null, 1)) + '</textarea><div class="editor-actions">' + btn('copy-settings', '코드 복사') + '</div></details></section>' +
        '<section><h3>그 밖에</h3><label class="check"><input type="checkbox" id="hideChk"' + (ctx.adminHidden() ? ' checked' : '') + '>화면에서 관리자 단추 숨기기 <small>숨긴 뒤에는 Ctrl + Shift + E 로 열어요</small></label>' +
        '<div class="editor-actions">' + btn('reset-all', '모든 설정을 처음으로') + '</div></section>';
    }

    // ---------- 그리기 ----------
    function renderHead() {
      var un = ctx.unanswered().length, weak = S().passHash === DEFAULT_HASH;
      $('adminTabs').innerHTML = TABS.map(function (t) {
        return '<button type="button" role="tab" data-atab="' + t.id + '" aria-selected="' + (t.id === tab) + '">' + t.label + (t.id === 'log' && un ? '<em>' + un + '</em>' : '') + '</button>'; }).join('');
      $('adminWarn').hidden = !weak;
    }
    function render() {
      renderHead();
      var top = body.scrollTop;
      body.innerHTML = tab === 'live' ? liveTab() : tab === 'seat' ? seatTab() : tab === 'team' ? teamTab() : tab === 'log' ? logTab() : setTab();
      body.scrollTop = top;
    }
    function go(id) { flush(); if (pick) ctx.showZones([]); tab = id; pick = null; toast(''); render(); body.scrollTop = 0; }
    // 글을 쓰다가 탭을 옮기거나 닫아도 쓰던 글이 저장되게 한다
    function flush() { var a = document.activeElement; if (a && a.dataset && a.dataset.tx && body.contains(a)) saveText(a); }
    function isOpen() { return !panel.hidden; }
    function open() {
      if (isOpen()) return;
      panel.hidden = false; $('app').classList.add('admin-open');
      pick = null; undo = null; toast(''); render(); body.scrollTop = 0;
      clearInterval(timer);
      timer = setInterval(function () {   // "몇 분째"를 저절로 고친다
        Array.prototype.forEach.call(body.querySelectorAll('[data-ago]'), function (e) { e.textContent = agoText(e.dataset.ago); e.className = minutesOf(e.dataset.ago) >= STALE_MIN && ctx.statusOf(e.dataset.ago) !== 'ok' ? 'old' : ''; });
      }, 15000);
    }
    function close() {
      if (!isOpen()) return;
      flush(); clearInterval(timer); pick = null;
      panel.hidden = true; $('app').classList.remove('admin-open');
    }
    // 지도에서 부스를 눌렀을 때. 자리 탭에서는 그 자리를 고른 것으로 치고 true 를 돌려준다.
    function onZone(id) {
      if (!isOpen() || !id) return false;
      var z = bot.zoneById[id];
      if (tab === 'seat' && (z.kind === 'exp' || z.kind === 'wall')) { if (z.kind === 'exp') pressSlot('part' + ctx.viewPart(), id); else pressSlot('exhibit', String(z.wall)); return true; }
      if (tab === 'live') {
        var row = body.querySelector('[data-row="' + id + '"]');
        if (row && ctx.viewPart() !== S().livePart && z.kind === 'exp') row = null;
        if (row) { row.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); row.classList.remove('flash'); void row.offsetWidth; row.classList.add('flash'); }
      }
      return false;
    }

    function saveFile(name, text, type) {
      var a = document.createElement('a'), url = URL.createObjectURL(new Blob([text], { type: type }));
      a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      toast('"' + name + '" 파일을 다운로드 폴더에 저장했어요.');
    }
    function copyText(text, done) {
      function old() {   // 새 복사 기능이 막힌 브라우저용
        var t = document.createElement('textarea'); t.value = text; t.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(t); t.select();
        var ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
        t.remove(); toast(ok ? done : '복사하지 못했어요.', false, !ok);
      }
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { toast(done); }, old); else old();
    }
    function today() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
    function setNotice(text) { change(text ? '공지를 띄웠어요.' : '공지를 내렸어요.', function () { S().notice = text; }); }

    var ACT = {
      logout: function () { flush(); ctx.logout(); },
      undo: function () { if (!undo) return; var u = undo; undo = null; pick = null; ctx.restore(u); render(); toast('되돌렸어요.'); },
      'go-pw': function () { go('set'); $('newPw').focus(); },
      'clear-status': function () { change('모든 부스를 가능으로 바꿨어요.', function () { S().status = {}; S().statusAt = {}; }); },
      'notice-on': function () { var v = $('noticeText').value.replace(/\s+/g, ' ').trim(); if (!v) { toast('공지 내용을 적어 주세요.', false, true); $('noticeText').focus(); return; } setNotice(v); },
      'notice-off': function () { setNotice(''); },
      unpick: function () { pick = null; render(); ctx.showZones([]); },
      'reset-assign': function () { pick = null; change('처음 배정으로 되돌렸어요.', ctx.defaultAssign); },
      'team-save': function () { if (!saveText(body.querySelectorAll('[data-tx]')) && toastEl.className.indexOf('bad') === -1) toast(undo ? '저장했어요.' : '바뀐 내용이 없어요.', true); },
      'team-see': function (b) { var t = bot.teamById[b.dataset.id]; saveText(body.querySelectorAll('[data-tx]')); close(); ctx.ask(t.name + ' 뭐하는 팀이야?'); },
      'team-reset': function (b) { var id = b.dataset.id; if (!S().texts[id]) { toast('이미 원래 글이에요.'); return; } change(bot.teamById[id].name + ' 팀의 글을 원래대로 되돌렸어요.', function () { delete S().texts[id]; ctx.applyTexts(); }); },
      'save-log': function () { saveFile('코드온 질문 기록 ' + today() + '.csv', csvText(), 'text/csv;charset=utf-8'); },
      'copy-train': function () { copyText(trainingText(), '학습 자료로 복사했어요. js/intents.js 의 알맞은 의도에 붙여넣으세요.'); },
      'clear-log': function () { change('질문 기록을 비웠어요.', function () { ctx.setLogs([], []); }); },
      'change-pw': function () {
        var a = $('newPw').value, b = $('newPw2').value;
        if (a.length < 4) { toast('비밀번호는 4자 이상이어야 해요.', false, true); return; }
        if (a !== b) { toast('두 칸의 비밀번호가 서로 달라요.', false, true); return; }
        change('비밀번호를 바꿨어요. 다음 로그인부터 새 비밀번호를 쓰세요.', function () { S().passHash = STORE.sha256(a); });
      },
      'save-settings': function () { saveFile('코드온 설정 ' + today() + '.json', JSON.stringify(ctx.bundle(), null, 1), 'application/json'); },
      'copy-settings': function () { copyText(JSON.stringify(ctx.bundle(), null, 1), '코드를 복사했어요.'); },
      'reset-all': function () { change('모든 설정을 처음으로 되돌렸어요. 비밀번호도 처음 것으로 돌아갔어요. 질문 기록은 그대로예요.', ctx.resetSettings); }
    };

    panel.addEventListener('click', function (e) {
      var t = e.target, b;
      if (t.closest('[data-close]')) { close(); return; }
      if (!ctx.isAdmin()) return;
      if ((b = t.closest('[data-atab]'))) { go(b.dataset.atab); return; }
      if ((b = t.closest('[data-live]'))) { var n = Number(b.dataset.live); if (n !== S().livePart) change(DATA.parts[n - 1].label + '를 시작했어요.', function () { ctx.setLive(n); }); return; }
      if ((b = t.closest('[data-st]'))) {
        var p = b.dataset.st.split('|');
        if (ctx.statusOf(p[0]) === p[1]) return;
        change(nameOf(p[0]) + ': ' + ctx.statusLabel[p[1]], function () { var s = S(); if (p[1] === 'ok') { delete s.status[p[0]]; delete s.statusAt[p[0]]; } else { s.status[p[0]] = p[1]; s.statusAt[p[0]] = Date.now(); } });
        return;
      }
      if ((b = t.closest('[data-people]'))) { change('사람 모형: ' + b.textContent, function () { S().people = b.dataset.people; }); return; }
      if ((b = t.closest('[data-vis]'))) { change('방문 인원을 ' + b.dataset.vis + '명으로 바꿨어요.', function () { S().visitors = Number(b.dataset.vis); }); return; }
      if ((b = t.closest('[data-idle]'))) { change(Number(b.dataset.idle) ? '가만히 두면 ' + b.textContent + ' 뒤에 첫 화면으로 돌아가요.' : '저절로 첫 화면으로 돌아가지 않아요.', function () { S().idle = Number(b.dataset.idle); }); return; }
      if ((b = t.closest('[data-slot]'))) { var sl = b.dataset.slot.split('.'); pressSlot(sl[0], sl[1]); return; }
      if ((b = t.closest('[data-team-open]'))) { openTeam = openTeam === b.dataset.teamOpen ? null : b.dataset.teamOpen; toast(''); render(); return; }
      if ((b = t.closest('[data-del]'))) {
        var g = groups[Number(b.dataset.del)];
        if (g) change('"' + g.q + '" 기록을 지웠어요.', function () {
          function keep(x) { return plain(x.q) !== g.key; }
          if (g.kind === 'un') ctx.setLogs(ctx.unanswered().filter(keep), null); else ctx.setLogs(null, ctx.feedback().filter(function (f) { return f.vote === 'up' || keep(f); }));
        });
        return;
      }
      if ((b = t.closest('[data-act]')) && ACT[b.dataset.act]) ACT[b.dataset.act](b);
    });
    panel.addEventListener('change', function (e) {
      var t = e.target;
      if (!ctx.isAdmin()) return;
      if (t.dataset.tx) { saveText(t); return; }
      if (t.id === 'confirmChk') change(t.checked ? '자리를 확정으로 표시했어요.' : '임시 배정으로 표시했어요.', function () { DATA.assignment.confirmed = t.checked; });
      else if (t.id === 'hideChk') change(t.checked ? '관리자 단추를 숨겼어요. Ctrl + Shift + E 로 다시 열 수 있어요.' : '관리자 단추를 다시 보이게 했어요.', function () { ctx.hideAdmin(t.checked); });
      else if (t.id === 'visNum' || t.id === 'visRange') { if (dragFrom !== null) { S().visitors = dragFrom; dragFrom = null; } var n = ctx.clampVisitors(t.value); change('방문 인원을 ' + n + '명으로 바꿨어요.', function () { S().visitors = n; }); }
      else if (t.id === 'settingsFile') {
        var f = t.files && t.files[0]; if (!f) return;
        var r = new FileReader();
        r.onload = function () {
          var obj = null; try { obj = JSON.parse(String(r.result).replace(/^\ufeff/, '')); } catch (err) { obj = null; }
          if (!obj || typeof obj !== 'object' || !obj.assignment) { toast('코드온 설정 파일이 아니에요. 바꾼 것은 없어요.', false, true); return; }
          var problem = '';
          change('설정 파일을 불러왔어요.', function () { problem = ctx.apply(obj); });
          if (problem) toast('자리 배정만 빼고 불러왔어요. ' + problem, true, true);
        };
        r.readAsText(f); t.value = '';
      }
    });
    // 막대를 끄는 동안에도 지도 속 사람 수가 바로 바뀌게 한다. 되돌리기는 끌기 전 값으로 돌아간다.
    var dragFrom = null;
    panel.addEventListener('input', function (e) {
      if (e.target.id !== 'visRange' || !ctx.isAdmin()) return;
      if (dragFrom === null) dragFrom = S().visitors;
      S().visitors = ctx.clampVisitors(e.target.value);
      $('visNum').value = S().visitors;
      ctx.preview();
    });
    panel.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' || e.isComposing) return;
      if (e.target.id === 'noticeText') { e.preventDefault(); ACT['notice-on'](); }
      else if (e.target.id === 'newPw' || e.target.id === 'newPw2') { e.preventDefault(); ACT['change-pw'](); }
      else if (e.target.dataset.tx) { e.preventDefault(); saveText(e.target); }
    });

    return { open: open, close: close, isOpen: isOpen, onZone: onZone, render: function () { if (isOpen()) { var a = document.activeElement; if (a && body.contains(a) && /INPUT|TEXTAREA/.test(a.tagName)) renderHead(); else render(); } }, go: go };
  }
  root.CODEON_ADMIN = { create: create };
})(typeof self !== 'undefined' ? self : this);
