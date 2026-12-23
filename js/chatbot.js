/*
 * chatbot.js — 챗봇의 대화 부분
 * ------------------------------------------------------------
 * 흐름:  질문 → (manners.js) 거친 말 살피기 → (nlp.js) 의도 분류 + 개체 찾기 → 이 파일에서 의도에 맞는 답 만들기
 *         장난 질문의 답은 playful.js 에 있습니다.
 *
 * 답은 { html, chips, actions } 모양으로 돌려줍니다.
 *   html    : 채팅창에 보일 내용
 *   chips   : 이어서 눌러 볼 추천 질문
 *   actions : 3D 지도에 시킬 일 (예: 그 팀 자리로 카메라 이동)
 */
(function (root, factory) {
  var node = typeof module !== 'undefined' && module.exports;
  var api = node ? factory(require('./manners.js'), require('./playful.js')) : factory(root.CODEON_MANNERS, root.CODEON_PLAYFUL);
  if (node) module.exports = api;
  else root.CODEON_CHATBOT = api;
})(typeof self !== 'undefined' ? self : this, function (MANNERS, PLAYFUL) {

  var MIN_CONFIDENCE = 0.42;   // 이보다 확신이 낮으면 "잘 모르겠어요"로 답함
  var ASK_CONFIDENCE = 0.12;   // 확신은 낮지만 이 정도는 되는 뜻이 있으면 "혹시 이런 뜻인가요?"라고 되묻는다
  var PLAY_CONFIDENCE = 0.27;  // 장난 질문은 틀려도 크게 곤란하지 않으므로 조금 낮은 확신에도 답한다. 단, 부스 질문일 가능성이 30%보다 낮을 때만
  var MIN_COVERAGE = 0.34;     // 질문의 글자 조각 중 아는 것이 이 비율보다 적으면 모르는 말로 봄

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function create(DATA, MODEL, NLP, options) {
    options = options || {};
    var model = NLP.loadModel(MODEL);
    var lexicon = NLP.buildLexicon(DATA);
    var vocabIndex = NLP.makeVocabIndex(model.vocab);
    var getPart = options.getPart || function () { return 1; };
    var state = { lastTeam: null, turns: 0 };

    // ---------- 자료 찾기 도우미 ----------
    var teamById = {}, zoneById = {}, careerById = {};
    DATA.teams.forEach(function (t) { teamById[t.id] = t; });
    DATA.zones.forEach(function (z) { zoneById[z.id] = z; });
    DATA.career.forEach(function (c) { careerById[c.id] = c; });
    var A = DATA.assignment;
    var tempNote = '';   // 질문을 받을 때마다 현재 배정 상태로 다시 정한다
    function updateTempNote() { tempNote = A.confirmed ? '' : ' <span class="note">자리는 임시 배정이에요.</span>'; }
    updateTempNote();

    // ---------- 부스 상태 (관리자가 정함: 대기 있음 / 잠시 중단) ----------
    function statusOf(key) { return options.getStatus ? options.getStatus(key) : 'ok'; }
    function statusKey(zone, part) { if (zone.kind !== 'exp') return zone.id; var t = teamAt(zone.id, part || getPart()); return t ? t.id : zone.id; }
    function statusBadge(key) { var s = statusOf(key); return s === 'busy' ? ' <span class="st busy">대기 있음</span>' : s === 'stop' ? ' <span class="st stop">잠시 중단</span>' : ''; }
    function statusText(key) {
      var s = statusOf(key);
      return s === 'busy' ? ' <b>지금은 기다리는 사람이 있어요.</b>' : s === 'stop' ? ' <b>지금은 잠시 멈췄어요.</b> 조금 뒤에 다시 와 주세요.' : '';
    }
    // 바로 갈 수 있는 곳 먼저, 멈춘 곳은 맨 뒤로
    function byStatus(list, keyOf) { var w = { ok: 0, busy: 1, stop: 2 }; return list.map(function (x, i) { return { x: x, i: i, w: w[statusOf(keyOf(x))] }; }).sort(function (a, b) { return a.w - b.w || a.i - b.i; }).map(function (o) { return o.x; }); }

    function partLabel(n) { var p = DATA.parts[n - 1]; return p.label + '(' + p.time + ')'; }

    // 팀이 어느 부, 어느 구역에 있는지
    function placeOf(team) {
      if (team.type === 'exh') {
        for (var w in A.exhibit) if (A.exhibit[w] === team.id) return { zone: zoneById['ex' + w], part: 0 };
        return null;
      }
      for (var p = 1; p <= 2; p++) {
        var map = A['part' + p];
        for (var z in map) if (map[z] === team.id) return { zone: zoneById[z], part: p };
      }
      return null;
    }
    function teamAt(zoneId, part) {
      var id = A['part' + part][zoneId];
      return id ? teamById[id] : null;
    }
    function seatWhere(zone) {
      if (zone.kind === 'wall') return DATA.showPlace + ' ' + zone.name + ' 자리';
      return zone.where + ' (' + zone.seats.join('·') + '번 자리)';
    }
    function badge(team) {
      return '<span class="badge ' + team.type + '">' + (team.type === 'exp' ? '체험형' : '전시형') + '</span>';
    }
    function teamLink(team) {
      return '<button class="inline-link" data-team="' + team.id + '">' + esc(team.name) + '</button>';
    }
    function teamLine(team) {
      return '<li>' + teamLink(team) + statusBadge(team.id) + ' <span class="dim">' + esc(team.topic) + '</span></li>';
    }
    function zonesOfKind(kind) {
      return DATA.zones.filter(function (z) { return z.kind === kind; }).map(function (z) { return z.id; });
    }
    function currentTeams() {
      var part = getPart();
      return byStatus(['A', 'B', 'C', 'D'].map(function (z) { return teamAt(z, part); }).filter(Boolean), function (t) { return t.id; });
    }

    var FUN = PLAYFUL.create({ DATA: DATA, esc: esc, neurons: model.H1 + model.H2, samples: (model.meta || {}).samples, teams: currentTeams, link: teamLink, random: options.random });

    // ---------- 답 만들기 ----------
    function whereText(team) {
      var pl = placeOf(team);
      if (!pl) return { html: esc(team.name) + ' 팀의 자리는 아직 정해지지 않았어요.', actions: [] };
      if (team.type === 'exh') {
        return {
          html: '<b>' + esc(team.name) + '</b> 팀은 전시형이라 <b>' + seatWhere(pl.zone) + '</b>에 붙어 있어요. 1부, 2부 내내 볼 수 있어요.' + tempNote,
          actions: [{ type: 'focus', ids: [pl.zone.id] }]
        };
      }
      var now = getPart(), html = '<b>' + esc(team.name) + '</b> 팀은 <b>' + partLabel(pl.part) + '</b>에 <b>' + seatWhere(pl.zone) + '</b>에서 해요.';
      var actions = [{ type: 'focus', ids: [pl.zone.id] }];
      if (pl.part !== now) {
        var other = teamAt(pl.zone.id, now);
        html += pl.part < now ? ' ' + DATA.parts[pl.part - 1].label + '가 끝나서 지금은 체험할 수 없고, 그 자리에서는 ' + (other ? esc(other.name) + ' 팀이' : '다른 팀이') + ' 하고 있어요.' : ' 지금은 ' + DATA.parts[now - 1].label + '라서 그 자리에 ' + (other ? esc(other.name) + ' 팀이' : '다른 팀이') + ' 있어요.';
        actions.unshift({ type: 'part', part: pl.part });
        html += ' 지도를 ' + DATA.parts[pl.part - 1].label + ' 배치로 바꿔서 보여 드릴게요.';
      }
      if (pl.part === now) html += statusText(team.id);
      return { html: html + tempNote, actions: actions };
    }

    function teamCard(team) {
      var w = whereText(team);
      var html = '<div class="card"><div class="card-title">' + esc(team.name) + ' ' + badge(team) + '</div>' +
        '<div class="card-topic">' + esc(team.topic) + '</div>' +
        '<p>' + esc(team.desc) + '</p>' +
        '<p class="dim">' + (team.type === 'exp' ? '체험 방법: ' : '관람 방법: ') + esc(team.how) + '</p></div>' +
        '<p>' + w.html + '</p>';
      return { html: html, actions: w.actions };
    }

    var HANDLERS = {
      greet: function () {
        return { html: '안녕하세요! 코드온 부스 안내 챗봇이에요. 부스 위치, 팀 소개, 도장 받는 법을 물어보세요.',
          chips: ['체험 부스 뭐 있어?', '도장 어떻게 받아?', '추천해줘'] };
      },
      thanks: function () {
        return { html: '도움이 됐다니 다행이에요. 더 궁금한 게 있으면 또 물어보세요.', chips: ['동선 알려줘', '포토부스 어떻게 해?'] };
      },
      bye: function () {
        return { html: '즐겁게 구경하세요! 도장을 다 모으면 출구에서 보상 받는 것 잊지 마세요.', chips: ['출구 어디야?'] };
      },
      bot_who: function () {
        var cat = teamById.cat;
        return { html: '저는 코드온 부스를 안내하는 챗봇이에요. 체험형 팀 ' + (cat ? teamLink(cat) : '고양이') + ' 팀이 만들었고, 인터넷 없이 이 컴퓨터 안에서만 돌아가요.',
          chips: ['어떻게 만들었어?', '뭘 물어볼 수 있어?'] };
      },
      bot_how: function () {
        var m = model.meta || {};
        return { html: '<p>외부 AI 서비스를 쓰지 않고, 직접 학습시킨 작은 신경망으로 답해요.</p>' +
          '<ol class="steps"><li>질문에서 팀 이름 같은 <b>개체</b>를 찾아요.</li>' +
          '<li>문장을 글자 1~3개짜리 <b>조각</b>으로 쪼개 숫자로 바꿔요.</li>' +
          '<li><b>신경망</b>(은닉층 2개)이 ' + model.K + '가지 의도 중 무엇인지 확률을 계산해요.</li>' +
          '<li>가장 확률이 높은 의도에 맞는 답을 행사 자료에서 꺼내요.</li></ol>' +
          '<p class="dim">예시 문장 ' + (m.samples || '-') + '개로 학습했고, 처음 보는 시험 질문 ' + (m.freshCount || m.testCount || '-') + '개 중 ' + (m.freshAccuracy || m.testAccuracy || '-') + '%를 맞혔어요.</p>',
          chips: ['작동 원리 보기'], actions: [{ type: 'explain' }] };
      },
      help: function () {
        return { html: '이런 걸 물어볼 수 있어요.<ul><li>팀 위치와 소개: "로봇 축구 어디야?"</li><li>주제로 찾기: "게임 있어?"</li><li>도장과 보상: "도장 어떻게 받아?"</li><li>길 안내: "동선 알려줘", "투어 해줘"</li></ul>',
          chips: ['체험 부스 뭐 있어?', '전시 뭐 있어?', '진로 전시가 뭐야?', '투어 해줘'] };
      },
      controls: function () {
        return { html: '이렇게 움직여요.<ul><li><b>지도</b>: 끌면 돌아가고, 휠을 굴리거나 두 손가락을 벌리면 커져요. 책상을 누르면 설명이 나와요.</li><li><b>직접 걷기</b>: 지도 아래 단추를 누르고 W A S D 로 걸어요. 부스 앞에서 E 를 누르면 설명이 나와요. Esc 를 누르면 나가요.</li><li><b>처음으로</b>: 오른쪽 위 단추를 누르면 처음 화면으로 돌아가요.</li></ul>',
          chips: ['투어 해줘', '동선 추천해줘', '뭘 물어볼 수 있어?'], actions: [{ type: 'guide' }] };
      },
      event_when: function () {
        var e = DATA.event;
        return { html: '<b>' + e.dateText + ' ' + e.timeText + '</b>에 해요. 1부는 ' + DATA.parts[0].time + ', 2부는 ' + DATA.parts[1].time + '이고 2교시 쉬는 시간에 체험 팀이 교대해요.',
          chips: ['1부 2부 팀 알려줘', '지금 몇 부야?'] };
      },
      event_where: function () {
        return { html: '코드온 부스는 <b>' + DATA.event.place + '</b>에서 해요. 지금 보이는 3D 지도가 바로 그 ' + DATA.event.place + '이에요.',
          chips: ['입구 어디야?', '동선 알려줘'], actions: [{ type: 'overview' }] };
      },
      event_what: function () {
        var e = DATA.event;
        return { html: '<b>' + e.title + '</b>의 ' + e.club + ' 부스예요. ' + '전교생과 선생님 등 누구나 올 수 있고, 체험형 8팀과 전시형 4팀, 진로 전시, 포토부스가 있어요.',
          chips: ['체험 부스 뭐 있어?', '도장 어떻게 받아?'] };
      },
      parts: function () {
        function list(p) {
          return ['A', 'B', 'C', 'D'].map(function (z) { var t = teamAt(z, p); return t ? teamLink(t) : ''; }).filter(Boolean).join(', ');
        }
        return { html: '체험형 8팀은 둘로 나눠서 교대해요.<ul><li><b>' + partLabel(1) + '</b>: ' + list(1) + '</li><li><b>' + partLabel(2) + '</b>: ' + list(2) + '</li></ul>체험 팀은 자기 부에만 운영하니 보고 싶은 팀의 시간을 확인하세요. 전시형 4팀, 진로 전시, 포토부스는 계속 운영해요.' + tempNote,
          chips: ['지금 몇 부야?', '전시 뭐 있어?'], actions: [{ type: 'highlight', ids: ['A', 'B', 'C', 'D'] }] };
      },
      now_part: function () {
        var part = getPart();
        return { html: '지금은 <b>' + partLabel(part) + '</b>예요. 체험할 수 있는 팀은 이렇게 있어요.<ul>' + currentTeams().map(teamLine).join('') + '</ul>' + tempNote,
          chips: ['추천해줘', '전시 뭐 있어?'], actions: [{ type: 'highlight', ids: ['A', 'B', 'C', 'D'] }] };
      },
      list_experience: function () {
        var teams = DATA.teams.filter(function (t) { return t.type === 'exp'; });
        return { html: '체험형은 8팀이에요. 교실 왼쪽 가운데 초록색 자리에 ㅁ자로 모여 있고, 1부, 2부로 4팀씩 운영해요. 바깥쪽 의자에 앉으면 돼요.<ul>' + teams.map(teamLine).join('') + '</ul>',
          chips: ['1부 2부 팀 알려줘', '추천해줘'], actions: [{ type: 'highlight', ids: ['A', 'B', 'C', 'D'] }] };
      },
      list_exhibit: function () {
        var teams = DATA.teams.filter(function (t) { return t.type === 'exh'; });
        return { html: '전시형은 4팀이고, ' + DATA.showPlace + ' 파란색 자리에 계속 붙어 있어요. 전시는 도장이 없어요.<ul>' + teams.map(teamLine).join('') + '</ul>',
          chips: ['체험 부스 뭐 있어?', '도장 어떻게 받아?'], actions: [{ type: 'focus', ids: zonesOfKind('wall') }] };
      },
      list_all: function () {
        var exp = DATA.teams.filter(function (t) { return t.type === 'exp'; });
        var exh = DATA.teams.filter(function (t) { return t.type === 'exh'; });
        return { html: '모두 12팀이에요.<p><b>체험형 8팀</b></p><ul>' + exp.map(teamLine).join('') + '</ul><p><b>전시형 4팀</b></p><ul>' + exh.map(teamLine).join('') + '</ul>여기에 진로 전시와 포토부스가 더 있어요.',
          chips: ['진로 전시가 뭐야?', '포토부스 어떻게 해?'], actions: [{ type: 'overview' }] };
      },
      team_info: function (ctx) {
        if (!ctx.team) return askWhichTeam('어느 팀이 궁금한가요?');
        var c = teamCard(ctx.team);
        return { html: c.html, actions: c.actions, chips: [ctx.team.name + ' 어디야?', '추천해줘'] };
      },
      team_where: function (ctx) {
        if (!ctx.team) return askWhichTeam('어느 팀 자리를 찾을까요?');
        var w = whereText(ctx.team);
        return { html: w.html, actions: w.actions, chips: [ctx.team.name + ' 뭐하는 팀이야?', '동선 알려줘'] };
      },
      team_when: function (ctx) {
        if (!ctx.team) return askWhichTeam('어느 팀이 언제 하는지 알려 드릴까요?');
        var t = ctx.team, pl = placeOf(t);
        if (!pl) return { html: esc(t.name) + ' 팀의 시간은 아직 정해지지 않았어요.' };
        if (t.type === 'exh') {
          return { html: '<b>' + esc(t.name) + '</b> 팀은 전시형이라 1부, 2부 내내 ' + DATA.showPlace + '에서 볼 수 있어요.' + tempNote,
            actions: [{ type: 'focus', ids: [pl.zone.id] }], chips: [t.name + ' 뭐하는 팀이야?'] };
        }
        var now = getPart();
        var html = '<b>' + esc(t.name) + '</b> 팀은 <b>' + partLabel(pl.part) + '</b>에 운영해요. ' +
          (pl.part === now ? '지금 하고 있는 팀이에요.' : pl.part < now ? DATA.parts[pl.part - 1].label + '가 끝나서 지금은 체험할 수 없어요. 자리만 보여 드릴게요.' : '지금은 ' + DATA.parts[now - 1].label + '라서 조금 기다려야 해요. 앉을 자리를 미리 보여 드릴게요.');
        var actions = [{ type: 'focus', ids: [pl.zone.id] }];
        if (pl.part !== now) actions.unshift({ type: 'part', part: pl.part });
        return { html: html + tempNote, actions: actions, chips: [t.name + ' 어디야?', t.name + ' 뭐하는 팀이야?'] };
      },
      topic_search: function (ctx) {
        if (!ctx.tag) return HANDLERS.recommend(ctx);
        var teams = DATA.teams.filter(function (t) { return (t.tags || []).indexOf(ctx.tag) !== -1; });
        var fields = DATA.career.filter(function (c) {
          return (ctx.tag === '보안' && c.id === 'aisec') || (ctx.tag === 'ai' && c.id === 'aisec') ||
                 (ctx.tag === '앱' && c.id === 'app') || (ctx.tag === '하드웨어' && c.id === 'iot');
        });
        var label = ctx.tag === 'ai' ? 'AI' : ctx.tag;
        if (!teams.length && !fields.length) return { html: esc(label) + ' 관련 팀은 찾지 못했어요.', chips: ['전체 팀 알려줘'] };
        var ids = [];
        teams.forEach(function (t) { var pl = placeOf(t); if (pl) ids.push(pl.zone.id); });
        var html = '<b>' + esc(label) + '</b> 관련해서는 이런 곳이 있어요.<ul>' + teams.map(function (t) {
          var pl = placeOf(t), when = t.type === 'exh' ? '전시 · 계속' : (pl ? DATA.parts[pl.part - 1].label : '');
          return '<li>' + teamLink(t) + ' ' + badge(t) + ' <span class="dim">' + esc(t.topic) + (when ? ' · ' + when : '') + '</span></li>';
        }).join('');
        fields.forEach(function (c) {
          var z = DATA.zones.filter(function (zz) { return zz.field === c.id; })[0];
          if (z) ids.push(z.id);
          html += '<li><button class="inline-link" data-field="' + c.id + '">진로 전시 PC ' + c.pc + ' · ' + esc(c.name) + '</button></li>';
        });
        html += '</ul>이름을 누르면 자리를 보여 줘요.';
        return { html: html, actions: [{ type: 'highlight', ids: ids }], chips: teams.slice(0, 2).map(function (t) { return t.name + ' 어디야?'; }) };
      },
      recommend: function () {
        var part = getPart(), teams = currentTeams(), marked = teams.some(function (t) { return statusOf(t.id) !== 'ok'; });
        return { html: '지금(' + DATA.parts[part - 1].label + ') 체험할 수 있는 팀이에요. ' + (marked ? '바로 갈 수 있는 곳부터 적었어요.' : '체험은 1인당 2~3분이라 4곳 모두 돌 수 있어요.') + '<ul>' + teams.map(teamLine).join('') + '</ul>관심 있는 분야를 고르면 맞는 팀을 찾아 줄게요.' + tempNote,
          chips: ['게임 있어?', '로봇 있어?', '보안 쪽 뭐 있어?', 'AI 관련 팀'], actions: [{ type: 'highlight', ids: ['A', 'B', 'C', 'D'] }] };
      },

      // ---------- 자리로 찾기: "7번 자리 뭐야", "창가 쪽에 뭐 있어" ----------
      place_search: function (ctx) {
        var ids = ctx.seats || [], one = null, bad = null, areas = [];
        ids.forEach(function (id) {
          var k = id.split(':');
          if (k[0] === 'seat') { one = DATA.zones.filter(function (z) { return z.seats && z.seats.indexOf(Number(k[1])) !== -1; })[0] || null; if (!one) bad = k[1]; }
          else if (k[0] === 'pc') one = zoneById['pc' + k[1]];
          else if (k[0] === 'wall') one = zoneById['ex' + k[1]];
          else if (DATA.areas[k[1]]) areas.push(DATA.areas[k[1]]);
        });
        if (one) return placeAnswer(one);
        if (bad) return { html: '<b>' + esc(bad) + '번</b> 책상은 이번 배치에 없어요. 책상에 적힌 번호를 다시 확인해 주세요.', chips: ['전체 지도 보여줘', '체험 부스 뭐 있어?'], actions: [{ type: 'overview' }] };
        if (!areas.length) return HANDLERS.map_show();
        // 두 위치를 함께 말했으면 겹치는 곳만 ("왼쪽 앞" → 왼쪽이면서 앞쪽)
        var list = areas[0].zones, name = areas.map(function (a) { return a.name; }).join(' · ');
        areas.slice(1).forEach(function (a) { var both = list.filter(function (z) { return a.zones.indexOf(z) !== -1; }); if (both.length) list = both; });
        if (list.length === 1) return placeAnswer(zoneById[list[0]]);
        var items = list.filter(function (id) { return !/^(pc|ex)/.test(id); }).map(function (id) { return '<li>' + placeName(zoneById[id]) + '</li>'; });
        var pcs = list.filter(function (id) { return /^pc/.test(id); }), exs = list.filter(function (id) { return /^ex/.test(id); });
        if (pcs.length) items.push('<li>진로 전시: ' + pcs.map(function (id) { var c = careerById[zoneById[id].field]; return '<button class="inline-link" data-field="' + c.id + '">' + esc(c.name) + '</button>'; }).join(', ') + '</li>');
        if (exs.length) items.push('<li>' + DATA.showPlace + ' 전시: ' + exs.map(function (id) { return teamLink(teamById[A.exhibit[zoneById[id].wall]]); }).join(', ') + '</li>');
        return { html: '칠판을 바라볼 때 <b>' + esc(name) + '</b>에는 이런 곳이 있어요. (' + DATA.parts[getPart() - 1].label + ' 기준)<ul>' + items.join('') + '</ul>' + tempNote, chips: ['전체 지도 보여줘', '추천해줘'], actions: [{ type: 'highlight', ids: list }] };
      },

      // ---------- 처음 온 사람, 참여 조건, 규칙 ----------
      start_guide: function () {
        return { html: '이렇게 하면 돼요.<ol class="steps"><li>입구에서 <b>도장판</b>을 1장 받아요.</li><li>초록색 <b>체험 부스</b>를 체험하고 도장을 받아요. (4칸)</li><li>노란색 <b>진로 전시</b>도 자유롭게 체험해요. 여기는 도장이 없어요.</li><li><b>도장 확인</b> 책상에서 포토부스 티켓이나 간식을 골라요.</li></ol>시간이 없으면 몇 분 있는지 알려 주세요. 맞춰서 길을 짜 드릴게요.',
          chips: ['시간이 5분밖에 없어', '동선 추천해줘', '체험 부스 뭐 있어?'], actions: [{ type: 'highlight', ids: ['info', 'A', 'B', 'C', 'D'].concat(zonesOfKind('career')).concat(['check']) }] };
      },
      beginner: function () {
        return { html: '코딩을 몰라도 괜찮아요. 게임을 하거나 로봇을 움직여 보는 것처럼 직접 해 보는 체험이고, 부스마다 담당 부원이 있어요. 모르면 물어보세요.<ul>' + currentTeams().map(teamLine).join('') + '</ul>' + tempNote,
          chips: ['게임 있어?', '로봇 있어?', '친구랑 같이 해도 돼?'], actions: [{ type: 'highlight', ids: ['A', 'B', 'C', 'D'] }] };
      },
      together: function () {
        var c = careerById.aisec;
        return { html: '혼자 와도, 친구와 함께 와도 돼요. 도장판은 <b>1인당 1장</b>이라 각자 받아 주세요.' + (c ? ' 둘이 겨뤄 보고 싶다면 진로 전시의 <button class="inline-link" data-field="' + c.id + '">' + esc(c.name) + '</button>에서 옆 친구와 대결할 수 있어요.' : ''),
          chips: ['도장 어떻게 받아?', '동선 추천해줘'], actions: [{ type: 'focus', ids: DATA.zones.filter(function (z) { return z.field === 'aisec'; }).map(function (z) { return z.id; }) }] };
      },
      who_can: function () {
        return { html: '누구나 올 수 있어요. 전교생은 물론 <b>선생님도 참여할 수 있어요.</b> 입구에서 도장판을 받고 시작하면 돼요.', chips: ['뭐부터 하면 돼?', '체험 부스 뭐 있어?'], actions: [{ type: 'focus', ids: ['info'] }] };
      },
      stamp_lost: function () {
        return { html: '도장판은 1인당 1장이고, <b>잃어버려도 다시 드리지 않아요.</b> 누가 주워서 맡겼을 수도 있으니 입구 안내에 먼저 물어보세요.' + CARD_PIC, chips: ['입구 어디야?', '도장 어떻게 받아?'], actions: [{ type: 'focus', ids: ['info'] }] };
      },
      help_desk: function () {
        return { html: '그건 제가 가진 자료에 없어요. 입구 안내 책상에 있는 부원에게 바로 말해 주세요. 다쳤거나 몸이 안 좋으면 가까운 부원이나 선생님께 먼저 알려 주세요.', chips: ['입구 어디야?'], actions: [{ type: 'focus', ids: ['info'] }] };
      },
      touch_ok: function () {
        return { html: '초록색 <b>체험형</b> 부스와 노란색 <b>진로 전시</b>는 직접 해 보는 곳이에요. 담당 부원의 안내에 따라 만져 주세요. 파란색 <b>' + DATA.showPlace + ' 전시</b>는 눈으로 봐 주세요.', chips: ['체험 부스 뭐 있어?', '전시 뭐 있어?'], actions: [{ type: 'highlight', ids: ['A', 'B', 'C', 'D'].concat(zonesOfKind('career')) }] };
      },
      stamp_how: function (ctx) {
        // 진로 전시를 콕 집어 물었으면 그 답부터 한다
        var lead = ctx && (ctx.field || /진로/.test(ctx.text || '')) ? '<b>진로 전시는 도장이 없어요.</b> 도장은 체험형 부스에서만 찍어 줘요. ' : '';
        return { html: lead + '도장판에는 칸이 <b>' + DATA.stamp.slots + '개</b> 있어요.' + CARD_PIC + '<ul>' + DATA.stamp.rules.map(function (r) { return '<li>' + esc(r) + '</li>'; }).join('') + '</ul>',
          chips: ['도장 다 모으면 뭐 줘?', '도장판 어디서 받아?'], actions: [{ type: 'highlight', ids: ['info', 'A', 'B', 'C', 'D'] }] };
      },
      reward: function () {
        return { html: esc(DATA.stamp.reward) + ' 포토부스를 고르면 티켓을 받아요. ' + esc(DATA.stamp.snackNote),
          chips: ['포토부스 어떻게 해?', '출구 어디야?'], actions: [{ type: 'focus', ids: ['check'] }] };
      },
      photo: function (ctx) {
        var z = zoneById.photo, frames = DATA.photoFrames || [];
        var frameText = frames.length ? ' 사진 틀은 ' + frames.slice(0, 3).map(function (f) { return esc(f.name); }).join(', ') + (frames.length > 3 ? ' 등 ' : ' ') + frames.length + '가지예요.' : '';
        // 틀·프레임·테마를 물었으면 사진 틀을 바로 보여 준다
        if (frames.length && /틀|프레임|테마|템플릿|배경/.test(ctx.text || '')) {
          // "진저브레드 틀 보여줘"처럼 이름을 말했으면 그 틀을 크게 띄운다
          var said = (ctx.text || '').replace(/\s/g, ''), hit = frames.filter(function (f) { return said.indexOf(f.name.replace(/\s/g, '')) !== -1; })[0];
          if (hit) return { html: '<b>' + esc(hit.name) + '</b> 틀을 크게 띄워 드릴게요. 이전, 다음 단추로 다른 틀도 볼 수 있어요.', chips: ['사진 틀 보여줘', '포토부스 어떻게 해?'], actions: [{ type: 'frames', id: hit.id }] };
          var groups = []; frames.forEach(function (f) { if (groups.indexOf(f.group) < 0) groups.push(f.group); });
          // 두 장만 먼저 보여 주고, 나머지는 "전체 보기"로. 크리스마스나 베이직을 말했으면 그중에서 두 장
          var only = groups.filter(function (k) { return k && said.indexOf(k) !== -1; }), list = only.length === 1 ? frames.filter(function (f) { return f.group === only[0]; }) : null;
          var two = list ? list.slice(0, 2) : groups.length > 1 ? [frames[0], frames.filter(function (f) { return f.group === groups[1]; })[0]] : frames.slice(0, 2);
          return { html: (list ? '<b>' + esc(only[0]) + '</b> 사진 틀은 ' + list.length + '가지예요.' : '포토부스 사진 틀은 모두 <b>' + frames.length + '가지</b>예요. ' + groups.map(function (k) { return esc(k) + ' ' + frames.filter(function (f) { return f.group === k; }).length + '가지'; }).join(', ') + '가 있어요.') +
            '<div class="chat-pics">' + two.map(function (f) { return '<button type="button" data-pic="' + f.id + '"><img src="' + esc(f.file) + '" alt=""><span>' + esc(f.name) + '</span></button>'; }).join('') + '<button type="button" class="more" data-pic="all"><b>전체 보기</b><span>' + frames.length + '가지</span></button></div>',
            chips: ['사진 찍어 보기', '포토부스 어떻게 해?'], actions: [] };
        }
        return { html: '<b>포토부스</b>는 ' + seatWhere(z) + '에 있어요. ' + esc(z.desc) + frameText + statusText('photo') + ' 도장 ' + DATA.stamp.slots + '개를 다 모아야 티켓을 고를 수 있어요.',
          chips: frames.length ? ['사진 찍어 보기', '사진 틀 보여줘', '포토부스까지 가는 동선'] : ['도장 다 모으면 뭐 줘?', '도장 어떻게 받아?'], actions: [{ type: 'focus', ids: ['photo'] }] };
      },
      career: function () {
        return { html: '<b>진로 관련 전시</b>는 오른쪽 줄 노란색 자리에 있어요. 4가지 분야를 자유롭게 체험할 수 있고, <b>도장은 없어요.</b><ul>' +
          DATA.career.map(function (c) { return '<li><button class="inline-link" data-field="' + c.id + '">PC ' + c.pc + ' · ' + esc(c.name) + '</button></li>'; }).join('') + '</ul>',
          chips: ['AI 보안 뭐야?', '웹 개발 뭐야?'], actions: [{ type: 'focus', ids: zonesOfKind('career') }] };
      },
      field_info: function (ctx) {
        if (!ctx.field) return HANDLERS.career(ctx);
        var c = ctx.field, z = DATA.zones.filter(function (zz) { return zz.field === c.id; })[0];
        return { html: '<div class="card"><div class="card-title">진로 전시 PC ' + c.pc + ' · ' + esc(c.name) + '</div><p><b>목표</b> ' + esc(c.goal) + '</p><p><b>체험 방법</b> ' + esc(c.how) + '</p></div>' +
          (z ? '<p>자리는 ' + seatWhere(z) + '예요.' + statusText(z.id) + tempNote + ' 진로 전시는 도장이 없어요.</p>' : ''),
          chips: ['진로 전시가 뭐야?', '도장 어떻게 받아?'], actions: z ? [{ type: 'focus', ids: [z.id] }] : [] };
      },
      where_entrance: function () {
        var z = zoneById.info;
        return { html: '<b>입구</b>는 칠판을 바라보고 오른쪽 앞문이에요. 들어오면 바로 앞 ' + z.seats.join('·') + '번 자리에서 도장판을 1인당 1장 받아요.',
          chips: ['도장 어떻게 받아?', '동선 알려줘'], actions: [{ type: 'focus', ids: ['info'] }] };
      },
      where_exit: function () {
        var z = zoneById.check;
        return { html: '<b>출구</b>는 칠판을 바라보고 오른쪽 뒷문이에요. 나가기 전에 뒤쪽 가운데 ' + z.seats.join('·') + '번 자리에서 도장을 확인받고 포토부스 티켓이나 간식을 받아요.',
          chips: ['도장 다 모으면 뭐 줘?', '포토부스 어떻게 해?'], actions: [{ type: 'focus', ids: ['check'] }] };
      },
      route: function (ctx) {
        // 동선은 app.js 가 만든다. 질문에 나온 팀·주제·문장을 함께 넘겨서 조건에 맞게 짜게 한다.
        var plan = options.getRoutePlan ? options.getRoutePlan({ teams: (ctx && ctx.teams) || [], fields: (ctx && ctx.fields) || [], tag: ctx && ctx.tag, text: (ctx && ctx.text) || '' }) : null;
        if (!plan) {
          return { html: '입구에서 도장판을 받고, 체험형 부스 4곳을 돌아 도장을 모은 뒤 출구에서 확인받으면 돼요.',
            chips: ['투어 해줘', '도장 어떻게 받아?'], actions: [{ type: 'route' }] };
        }
        var lead = plan.custom
          ? '말씀하신 조건으로 <b>맞춤 동선</b>을 짰어요. ' + esc(plan.reason)
          : '지금 혼잡도는 <b>' + esc(plan.levelLabel) + '</b>(방문 ' + plan.visitors + '명 기준)이라 <b>' + esc(plan.title) + '</b>을 추천해요. ' + esc(plan.reason);
        var notes = (plan.notes || []).map(function (n) { return '<p class="note">' + esc(n) + '</p>'; }).join('');
        return { html: lead + '<ol class="steps">' + plan.steps.map(function (st) { return '<li>' + esc(st) + '</li>'; }).join('') + '</ol>' + notes +
            '<p class="dim">들르는 곳 ' + plan.steps.length + '곳, 예상 ' + plan.minutes + '분 (기다리는 시간 제외, 어림값). 지도에 번호 순서로 길을 표시했어요.</p>',
          chips: plan.custom ? ['동선 추천해줘', '시간이 5분밖에 없어'] : ['시간이 5분밖에 없어', '게임 위주 동선 짜줘', '포토부스까지 가는 동선'], actions: [{ type: 'route' }] };
      },
      tour: function () {
        return { html: '부스를 하나씩 보여 드릴게요. 지도를 만지면 멈춰요.', actions: [{ type: 'tour' }], chips: ['전체 지도 보여줘'] };
      },
      map_show: function () {
        return { html: '교실 전체를 보여 드릴게요. 책상을 누르면 그 자리 설명이 나와요.', actions: [{ type: 'overview' }], chips: ['동선 알려줘', '투어 해줘'] };
      },
      wait: function (ctx) {
        ctx = ctx || {};
        // 콕 집어 물은 곳이 있으면 그곳의 상태만 답한다
        var key = null, name = '', zid = null;
        if (ctx.team) { var pl = placeOf(ctx.team); key = ctx.team.type === 'exp' ? ctx.team.id : null; name = ctx.team.name; zid = pl && (!pl.part || pl.part === getPart()) ? pl.zone.id : null; if (pl && pl.part && pl.part !== getPart()) return whereWhen(ctx.team, pl); }
        else if (ctx.field) { var fz = DATA.zones.filter(function (z) { return z.field === ctx.field.id; })[0]; key = fz.id; name = ctx.field.name; zid = fz.id; }
        else if (/포토|사진|네\s*컷/.test(ctx.text || '')) { key = 'photo'; name = '포토부스'; zid = 'photo'; }
        if (name) {
          var st = key ? statusOf(key) : 'ok';
          return { html: '<b>' + esc(name) + '</b>: ' + (!key ? '전시라서 기다리지 않고 볼 수 있어요.' : st === 'busy' ? '지금은 기다리는 사람이 있어요. 다른 곳을 먼저 보고 오는 게 빨라요.' : st === 'stop' ? '지금은 잠시 멈췄어요. 조금 뒤에 다시 와 주세요.' : '지금은 대기 표시가 없어요. ' + (key === 'photo' ? '티켓이 있으면 바로 가 보세요.' : '바로 가 보세요.')),
            chips: ['지금 줄 없는 부스 어디야?', '동선 추천해줘'], actions: zid ? [{ type: 'focus', ids: [zid] }] : [] };
        }
        var c = options.getCongestion ? options.getCongestion() : null, busy = [], free = [];
        currentTeams().forEach(function (t) { (statusOf(t.id) === 'ok' ? free : busy).push(t); });
        var now = c ? '지금 혼잡도는 <b>' + esc(c.label) + '</b>이에요 (방문 ' + c.visitors + '명 기준). ' : '';
        return { html: now + esc(DATA.stamp.playTime) + (busy.length ? '<ul>' + free.concat(busy).map(teamLine).join('') + '</ul>' + (free.length ? '표시가 없는 곳은 바로 갈 수 있어요.' : '') : ' 지금 대기 표시가 있는 체험 부스는 없어요.') + ' 전시는 기다리지 않고 볼 수 있어요.',
          chips: ['동선 추천해줘', '추천해줘'], actions: free.length && busy.length ? [{ type: 'highlight', ids: free.map(function (t) { return placeOf(t).zone.id; }) }] : [] };
      },
      club_about: function () {
        var e = DATA.event;
        return { html: '<b>' + e.club + '(' + e.clubEn + ')</b>은 코딩 동아리예요. 부원은 ' + e.members + '명이고, 이번 발표회에는 직접 만든 프로젝트 12개(체험형 8, 전시형 4)를 가지고 나왔어요. 노트북을 하는 여우가 마스코트예요.',
          chips: ['전체 팀 알려줘', '어떻게 가입해?'] };
      },
      club_join: function () {
        return { html: '가입 방법은 제가 가진 자료에 없어요. 부스에 있는 코드온 부원에게 직접 물어보면 알려 줄 거예요.', chips: ['코드온이 뭐야?'] };
      },
      outside: function () {
        return { html: '저는 이 교실 안만 안내할 수 있어요. 교실 밖 장소는 입구에 있는 안내 담당에게 물어보세요.',
          chips: ['입구 어디야?', '전체 지도 보여줘'] };
      },
      oos: function () { return fallback(); }
    };
    // 장난과 잡담의 답은 playful.js 에 있다
    Object.keys(FUN.HANDLERS).forEach(function (k) { HANDLERS[k] = FUN.HANDLERS[k]; });

    // 다른 부에 운영하는 팀의 대기를 물었을 때
    function whereWhen(team, pl) {
      return { html: '<b>' + esc(team.name) + '</b> 팀은 <b>' + partLabel(pl.part) + '</b>에 운영해요. ' + (pl.part < getPart() ? '이미 끝나서 지금은 체험할 수 없어요.' : '지금은 ' + DATA.parts[getPart() - 1].label + '라서 아직 줄이 없어요.'), chips: [team.name + ' 어디야?', '지금 줄 없는 부스 어디야?'] };
    }
    function placeName(z) {
      if (z.kind === 'exp') { var t = teamAt(z.id, getPart()); return t ? teamLink(t) + statusBadge(t.id) + ' <span class="dim">' + z.seats.join('·') + '번 · ' + esc(t.topic) + '</span>' : esc(z.name); }
      return '<b>' + esc(z.name) + '</b>' + statusBadge(z.id) + ' <span class="dim">' + z.seats.join('·') + '번' + (z.short ? ' · ' + esc(z.short) : '') + '</span>';
    }
    // 자리 하나를 물었을 때
    function placeAnswer(z) {
      if (z.kind === 'career') return HANDLERS.field_info({ field: careerById[z.field] });
      if (z.kind === 'wall') { var w = teamCard(teamById[A.exhibit[z.wall]]); return { html: w.html, actions: w.actions, chips: ['전시 뭐 있어?', '추천해줘'] }; }
      if (z.kind === 'exp') {
        var now = teamAt(z.id, getPart()), next = teamAt(z.id, getPart() === 1 ? 2 : 1), c = teamCard(now);
        return { html: '<p>' + z.seats.join('·') + '번은 <b>' + esc(z.where) + '</b>이에요.</p>' + c.html + (next ? '<p class="dim">' + DATA.parts[getPart() === 1 ? 1 : 0].label + '에는 ' + esc(next.name) + ' 팀이 앉아요.</p>' : ''), actions: c.actions, chips: [now.name + ' 뭐하는 팀이야?', '추천해줘'] };
      }
      return { html: '<b>' + esc(z.name) + '</b> 자리예요. ' + seatWhere(z) + '에 있어요. ' + esc(z.desc) + statusText(z.id), actions: [{ type: 'focus', ids: [z.id] }], chips: ['도장 어떻게 받아?', '전체 지도 보여줘'] };
    }
    function askWhichTeam(question) {
      return { html: question, chips: currentTeams().map(function (t) { return t.name; }).slice(0, 4) };
    }
    // 뜻마다 대표 질문 하나: 되물을 때 버튼으로 보여 준다
    var CANON = {
      bot_who: '너는 누구야?', bot_how: '어떻게 만들었어?', help: '뭘 물어볼 수 있어?', controls: '조작법 알려줘', event_when: '언제 해?', event_where: '행사 어디서 해?', event_what: '무슨 행사야?', parts: '1부 2부 팀 알려줘', now_part: '지금 몇 부야?',
      list_experience: '체험 부스 뭐 있어?', list_exhibit: '전시 뭐 있어?', list_all: '전체 팀 알려줘', recommend: '추천해줘', start_guide: '뭐부터 하면 돼?', beginner: '코딩 몰라도 할 수 있어?', together: '친구랑 같이 해도 돼?', who_can: '누가 참여할 수 있어?',
      stamp_how: '도장 어떻게 받아?', stamp_lost: '도장판 잃어버렸어', reward: '도장 다 모으면 뭐 줘?', photo: '포토부스 어떻게 해?', career: '진로 전시가 뭐야?', where_entrance: '입구 어디야?', where_exit: '출구 어디야?', route: '동선 추천해줘', tour: '투어 해줘',
      map_show: '전체 지도 보여줘', wait: '지금 줄 없는 부스 어디야?', club_about: '코드온이 뭐야?', club_join: '어떻게 가입해?', touch_ok: '만져봐도 돼?', help_desk: '도와주는 사람 어디 있어?', outside: '화장실 어디야?'
    };
    function askBack(ranked) {
      var list = ranked.filter(function (r) { return CANON[r.intent] && r.p >= ASK_CONFIDENCE / 2; }).slice(0, 3);
      return { html: '제가 정확히 알아듣지 못했어요. 혹시 이런 게 궁금한가요?', chips: list.map(function (r) { return CANON[r.intent]; }).concat(['뭘 물어볼 수 있어?']).filter(function (c, i, a) { return a.indexOf(c) === i; }), fallback: true };
    }
    function fallback() {
      var LINES = ['그건 제가 배우지 않은 내용이에요. 저는 코드온 부스 안내를 맡고 있어요.', '아는 척하고 싶지만 정말 몰라요. 부스에 대해 물어보면 자신 있게 답할게요.', '그건 제 공부 범위 밖이에요. 팀 이름이나 자리 번호로 물어봐 주세요.'];
      return { html: LINES[state.turns % LINES.length],
        chips: ['뭘 물어볼 수 있어?', '체험 부스 뭐 있어?', '도장 어떻게 받아?'], fallback: true };
    }

    function seatName(e) { var k = e.id.split(':'); return k[0] === 'area' ? DATA.areas[k[1]].name : (k[0] === 'pc' ? 'PC ' + k[1] : k[0] === 'wall' ? '전시 ' + k[1] : k[1] + '번 자리'); }

    var CANON_OR_TEAM = new RegExp('^(?:' + Object.keys(CANON).concat(['team_info', 'team_where', 'team_when', 'topic_search', 'field_info', 'place_search']).join('|') + ')$');
    var BOOTH_WORD = /도장|스탬프|티켓|부스|체험|전시|포토|네\s?컷|동선|투어|입구|출구|책상|자리|행사|발표회|동아리|1부|2부/, TRICK_WORD = /그냥|몰래|공짜|슬쩍|서비스|위조|가짜|두 ?개|한 번만|대신|안 하고|먼저|팔아|봐줘|써도|거래|몇 명 사귀|솔로|커플|여친|남친|잘생|예쁜|번호|인스타/;
    // 부스와 관련된 뜻들의 확률을 모두 더한 값
    function boothChance(ranked) { return ranked.reduce(function (sum, x) { return sum + (CANON_OR_TEAM.test(x.intent) ? x.p : 0); }, 0); }
    var PRONOUN = /(거기|그팀|그 팀|그거|그 부스|그부스|걔네|그곳|그 전시)/;

    /* 배치에 있는 물건과 앉는 자리를 묻는 말. 학습한 문장에 없던 말이라 규칙으로 챙긴다 (data.js 의 배치를 바꾸면 여기 문장도 함께 본다) */
    var CARD_PIC = '<div class="chat-pics"><button type="button" class="wide" data-pic="stamp"><img src="assets/stamp-card.jpg" alt="코드온 도장판"><span>도장판 크게 보기</span></button></div>';
    function spotRule(raw) {
      var q = raw.replace(/\s+/g, ''), where = [{ type: 'focus', ids: ['photo'] }], res = null, seats = (zoneById.photo || {}).seats || [];
      if (/칠판/.test(q) && /붙|걸려|걸린|전시|포스터|작품/.test(q)) { res = HANDLERS.list_exhibit({ text: raw }); res.intent = 'list_exhibit'; }
      // 도장판이 어떻게 생겼는지, 보여 달라는 말
      else if (/(도장판|스탬프판|스탬프용지|도장용지|스탬프카드|도장카드)/.test(q) && /(생겼|보여|사진|모양|그림|이미지|뭐야|뭐예요|뭔데|무엇)/.test(q)) { res = { html: '이게 <b>도장판</b>이에요. 입구에서 1인당 1장 받고, 체험 부스에서 도장 ' + DATA.stamp.slots + '개를 모으면 돼요.' + CARD_PIC, actions: [{ type: 'focus', ids: ['info'] }], chips: ['도장 어떻게 받아?', '도장 다 모으면 뭐 줘?'], intent: 'stamp_how' }; }
      // 화면 속 태블릿으로 지금 찍어 보기
      else if (DATA.photoBooth && /(사진|네컷|셀카|태블릿)/.test(q) && /찍어(보기|볼래|볼게|보자|봐도|볼수|보고싶)|(지금|여기서|화면에서|챗봇에서).{0,8}찍/.test(q) && !/어디|언제/.test(q)) res = { html: '화면 속 <b>촬영 태블릿</b>을 열어 드릴게요. 네 컷을 찍으면 대기번호가 뜨고, 프린터에서 사진이 나와요.<p class="dim">체험용이라 종이 사진은 나오지 않아요.</p>', actions: [{ type: 'booth' }], chips: ['포토부스 어떻게 해?'], intent: 'photo' };
      else if (/머리띠|헤어밴드/.test(q)) res = { html: '촬영용 <b>머리띠</b>는 교실 왼쪽 벽에 붙은 ' + seats[2] + '번 테이블에 있어요. 골라서 쓰고 옆의 촬영 태블릿 앞에서 찍으면 돼요. 포토부스는 출구에서 티켓을 받은 사람만 찍을 수 있어요.', actions: where, chips: ['포토부스 어떻게 해?', '도장 어떻게 받아?'], intent: 'photo' };
      else if (/프린터|인화기/.test(q)) res = { html: '사진을 뽑는 <b>프린터</b>는 뒷벽 쪽 ' + seats[0] + '번 책상에 있어요. 찍은 사진을 바로 인화해 줘요. 어떻게 나오는지는 태블릿으로 찍어 보면 볼 수 있어요.', actions: where, chips: ['사진 찍어 보기', '포토부스 어떻게 해?'], intent: 'photo' };
      else if (/(태블릿|노트북|충전)(보관함|보관소|저장소|충전함)|보관함/.test(q)) res = { html: '칠판 왼쪽 창가에 있는 유리문 보관함 두 대는 <b>태블릿 보관함</b>이에요. 체험하는 곳은 아니니 열지 말아 주세요.', chips: ['체험 부스 뭐 있어?', '전체 지도 보여줘'], intent: 'map_show' };
      else if (/(어디|의자).{0,3}앉|앉아도/.test(q) && !/앉(아있|았|은)/.test(q) && !NLP.classify(raw, model, lexicon, vocabIndex, {}).analysis.entities.length) res = { html: '<b>체험 부스</b>는 ㅁ자 바깥쪽 의자, <b>진로 전시</b>는 노트북 앞 의자에 앉으면 돼요. 안쪽 의자는 부원 자리예요. 자리가 차 있으면 다른 부스를 먼저 봐도 좋아요.', chips: ['지금 줄 없는 부스 어디야?', '체험 부스 뭐 있어?'], actions: [{ type: 'highlight', ids: ['A', 'B', 'C', 'D'].concat(zonesOfKind('career')) }], intent: 'touch_ok' };
      // 포토부스 사진 틀의 이름을 말했거나, 크리스마스·베이직 틀을 찾을 때
      else if (/틀|프레임|테마|배경|템플릿/.test(q) && (DATA.photoFrames || []).some(function (f) { return q.indexOf(f.name.replace(/\s/g, '')) !== -1 || (f.group && q.indexOf(f.group) !== -1); })) { res = HANDLERS.photo({ text: raw }); res.intent = 'photo'; }
      return res;
    }

    // ---------- 질문 하나 처리 ----------
    function ask(text) {
      state.turns++;
      updateTempNote();
      var typed = String(text || '').trim(), M = MANNERS.check(typed), raw = M.rest.trim(), before = '', forced = null;
      // 1) 거친 말과 위험한 말은 규칙으로 먼저 살핀다
      if (M.kind && M.kind !== 'swear') { forced = FUN.firm(M.kind); forced.intent = 'manners'; forced.manners = M.kind; }
      else {
        // 욕이 섞인 진짜 질문은, 욕을 빼고 남은 말로 답한다
        // 2) 놀이 중인 답, 계산, 시계처럼 규칙으로 충분한 것
        forced = raw ? FUN.rule(raw) : null;
        // 교실 밖 장소는 급할 때가 많으므로 다른 답으로 새지 않게 한다
        var out = !forced && /보건실|화장실|교무실|급식실|행정실|도서[관실]|체육관|강당|운동장|정수기/.test(raw);
        if (out) {
          var held = /(급식실|도서[관실]|체육관|강당|운동장)에서\s?(하|해|열|진행)/.test(raw) ? 'event_where' : 'outside';   // "체육관에서 해?"는 행사 장소를 묻는 말
          forced = HANDLERS[held]({ text: raw }); forced.intent = held;
        }
        var spot = forced ? null : spotRule(raw);
        if (spot) forced = spot;
        // 아프거나 다쳤다는 말에 농담하지 않도록 규칙으로 챙긴다
        var hurt = /(속이?|몸이?|배가?|머리가?)\s?(너무\s?|좀\s?|갑자기\s?)?(안\s?좋|아파|아프|이상해)|토할\s?것|토할\s?거|어지러|다쳤|피\s?나|쓰러[졌질]|숨이?\s?안/.test(raw) && !/너|넌|챗봇|전원|코드|끄면/.test(raw);
        var desk = !forced && (hurt || /와이파이|wi-?fi/i.test(raw));
        if (desk) { forced = HANDLERS.help_desk({ text: raw }); forced.intent = 'help_desk'; }
        if (M.kind === 'swear' && (out || desk || spot)) before = '<p class="dim">거친 말은 빼고 들었어요.</p>';   // 급한 말은 욕이 섞여도 답한다
        else if (M.kind === 'swear') {
          var q = !forced && raw.replace(/[^가-힣a-z0-9]/gi, '').length >= 2 ? NLP.classify(raw, model, lexicon, vocabIndex, {}) : null;
          if (q && CANON_OR_TEAM.test(q.ranked[0].intent) && (q.ranked[0].p >= 0.55 || q.analysis.entities.length)) before = '<p class="dim">거친 말은 빼고 들었어요.</p>';
          else { forced = FUN.firm('swear'); forced.intent = 'manners'; forced.manners = 'swear'; }
        } else FUN.calm();
      }
      if (M.typed && raw && !forced) before += '<p class="dim">"' + esc(raw) + '" 맞죠? 한/영 키가 영어로 되어 있어요.</p>';
      // "거기 어디야?"처럼 앞에서 말한 팀을 가리키면, 그 팀 이름으로 바꿔서 이해한다
      var usesContext = !!(PRONOUN.test(raw) && state.lastTeam);
      var understood = usesContext ? raw.replace(PRONOUN, state.lastTeam.name + ' ') : raw;
      var r = NLP.classify(understood, model, lexicon, vocabIndex, {});
      var ents = r.analysis.entities;
      var teamEnt = ents.filter(function (e) { return e.type === 'T'; })[0];
      var fieldEnt = ents.filter(function (e) { return e.type === 'F'; })[0];
      var tagEnt = ents.filter(function (e) { return e.type === 'G'; })[0];
      var seatEnts = ents.filter(function (e) { return e.type === 'S'; }).map(function (e) { return e.id; });

      var top = r.ranked[0], intent = top.intent, reason = 'dnn';
      var onlyEntity = r.analysis.masked.replace(/[ⓉⒻⒼⓈ]/g, '').length <= 1 && ents.length > 0;

      if (!r.analysis.masked) { intent = 'oos'; reason = 'empty'; }
      else if (onlyEntity) {
        // 팀 이름만 입력한 경우: 소개를 보여 준다
        intent = teamEnt ? 'team_info' : (fieldEnt ? 'field_info' : (tagEnt ? 'topic_search' : 'place_search')); reason = 'entity-only';
      } else if (top.p < MIN_CONFIDENCE || r.feat.coverage < MIN_COVERAGE) {
        if (teamEnt) { intent = 'team_info'; reason = 'low-confidence+entity'; }
        else if (fieldEnt) { intent = 'field_info'; reason = 'low-confidence+entity'; }
        else if (tagEnt) { intent = 'topic_search'; reason = 'low-confidence+entity'; }
        else if (seatEnts.length) { intent = 'place_search'; reason = 'low-confidence+entity'; }
        else if (r.feat.coverage >= MIN_COVERAGE && top.p >= PLAY_CONFIDENCE && FUN.HANDLERS[top.intent] && boothChance(r.ranked) < 0.3) { reason = 'playful'; }
        else if (r.feat.coverage >= MIN_COVERAGE && top.p >= ASK_CONFIDENCE && CANON[top.intent]) { intent = 'ask_back'; reason = 'ask-back'; }
        else { intent = 'oos'; reason = 'low-confidence'; }
      }

      // 장난인지 부스 질문인지 애매하면 농담 대신 되묻는다
      if (reason === 'dnn' && FUN.HANDLERS[intent] && top.p < 0.6 && boothChance(r.ranked) > 0.3) { intent = 'ask_back'; reason = 'ask-back'; }
      // 부스에서 쓰는 말이 들어 있는데 장난으로 분류됐고 아주 확실하지 않으면, 부스 질문으로 본다. (진짜 질문에 농담으로 답하는 쪽이 더 나쁘다)
      if (FUN.HANDLERS[intent] && intent !== 'worst_booth' && top.p < 0.9 && BOOTH_WORD.test(raw) && !TRICK_WORD.test(raw)) {
        var real = r.ranked.filter(function (x) { return CANON_OR_TEAM.test(x.intent); })[0];
        if (real && real.p >= 0.05) { intent = real.p >= 0.15 || !CANON[real.intent] ? real.intent : 'ask_back'; reason = 'booth-word'; }
      }

      var ctx = {
        team: teamEnt ? teamById[teamEnt.id] : null,
        field: fieldEnt ? careerById[fieldEnt.id] : null,
        tag: tagEnt ? tagEnt.id : null,
        seats: seatEnts,
        teams: ents.filter(function (e) { return e.type === 'T'; }).map(function (e) { return e.id; }).filter(function (id, i, arr) { return arr.indexOf(id) === i; }),
        fields: ents.filter(function (e) { return e.type === 'F'; }).map(function (e) { return e.id; }).filter(function (id, i, arr) { return arr.indexOf(id) === i; }),
        text: raw
      };
      // 팀을 물었는데 그 의도가 팀이 필요 없는 것이면, 팀 소개가 더 알맞은 답이다
      if (forced) { intent = forced.intent; reason = forced.manners ? 'manners' : 'rule'; }
      else if (intent !== 'play') FUN.endGame();
      var res = forced || (intent === 'ask_back' ? askBack(r.ranked) : (HANDLERS[intent] || HANDLERS.oos)(ctx));
      if (before) res.html = before + res.html;
      if (ctx.team && /^team_/.test(intent)) state.lastTeam = ctx.team;
      if (intent === 'oos') res.fallback = true;

      res.intent = intent;
      res.debug = {
        input: M.masked, understood: understood, cleaned: r.analysis.cleaned, masked: r.analysis.masked,
        entities: ents.map(function (e) {
          var name = e.type === 'T' ? teamById[e.id].name : (e.type === 'F' ? careerById[e.id].name : (e.type === 'S' ? seatName(e) : e.id));
          return { type: e.type, id: e.id, text: e.text, name: name, fuzzy: e.fuzzy };
        }),
        feat: r.feat, classIndex: model.intents.indexOf(top.intent), minConfidence: MIN_CONFIDENCE,
        gramCount: r.feat.grams.length, knownCount: r.feat.idx.length, coverage: r.feat.coverage,
        gramList: (function () {
          var seen = {}, list = [];
          r.feat.grams.forEach(function (g) {
            if (g.length < 2 || seen[g] || list.length >= 26) return;
            seen[g] = 1; list.push({ g: g, known: vocabIndex[g] !== undefined });
          });
          return list;
        })(),
        raw: r.raw.slice(0, 5), ranked: r.ranked.slice(0, 5),
        hidden1: Array.from(r.hidden1), hidden2: Array.from(r.hidden2),
        chosen: intent, reason: reason, confidence: top.p
      };
      return res;
    }

    return {
      ask: ask, state: state, model: model, reset: function () { state.lastTeam = null; FUN.reset(); }, isBooth: function (k) { return CANON_OR_TEAM.test(k); },
      teamById: teamById, zoneById: zoneById, careerById: careerById,
      placeOf: placeOf, teamAt: teamAt, seatWhere: seatWhere, partLabel: partLabel,
      teamCard: teamCard, fieldAnswer: function (id) { return HANDLERS.field_info({ field: careerById[id] }); }
    };
  }

  return { create: create, esc: esc };
});
