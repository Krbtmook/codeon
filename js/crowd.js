/*
 * crowd.js — 방문자 모형의 움직임 (그리기는 map3d.js 와 room3d.js)
 * ------------------------------------------------------------
 * 1) 설 자리: 부스마다 설 자리를 미리 정해 두고 한 사람씩만 차지한다. 자리가 없으면 다른 부스로 간다.
 * 2) 길: 통로 그림(선)을 따라 걷되, 가는 방향의 오른쪽으로 조금 붙어 걷는다. 붐비는 통로는 돌아간다.
 * 3) 비켜 가기: 0.1초마다 걸을 방향과 빠르기 후보를 여러 개 만들어, 곧 부딪칠 후보는 벌점을 주고 가장 나은 것을 고른다.
 * 4) 그래도 가까워지면 서로 살짝 밀어내서 몸이 겹치지 않게 한다. 책상과 의자도 뚫지 않는다.
 * 5) 걸음: 실제로 움직인 거리만큼만 다리를 움직인다. 디딘 발은 바닥에 붙어 있고, 무릎과 팔꿈치가 굽는다.
 * 화면 없이도 돌릴 수 있어서 node tests/crowd.js 로 겹침을 검사한다.
 */
(function (root) {
  'use strict';
  var R = 0.27;            // 사람 반지름 (어깨 너비의 절반, m)
  var FURN = 0.2;          // 가구와 띄우는 거리
  var THINK = 0.1;         // 방향을 다시 정하는 간격(초)
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function wrap(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }
  function smooth(x) { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }

  // ---------- 길 그림 ----------
  // lines: [[x, z], ...] 묶음. 묶음에 oneWay 가 있으면 거꾸로 갈 때 더 먼 길로 친다.
  function graph(lines) {
    var N = [], E = [];
    function node(p) { for (var i = 0; i < N.length; i++) if (N[i][0] === p[0] && N[i][1] === p[1]) return i; return N.push([p[0], p[1]]) - 1; }
    lines.forEach(function (l) { for (var i = 1; i < l.length; i++) E.push({ a: node(l[i - 1]), b: node(l[i]), oneWay: !!l.oneWay }); });
    function gap(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }
    // 점에서 가장 가까운 선과, 그 선 위의 점
    function snap(x, z) {
      var best = null;
      E.forEach(function (e) {
        var a = N[e.a], b = N[e.b], dx = b[0] - a[0], dz = b[1] - a[1], u = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz), 0, 1);
        var p = [a[0] + dx * u, a[1] + dz * u], d = Math.hypot(p[0] - x, p[1] - z);
        if (!best || d < best.d - 1e-6) best = { d: d, p: p, e: e };
      });
      return best;
    }
    // 두 자리 사이에서 가장 덜 드는 길 (다익스트라). extra(선) 는 붐비는 만큼 더하는 값
    function between(from, to, extra) {
      var s = snap(from.x, from.z), t = snap(to.x, to.z), mid = [];
      if (s.e !== t.e) {
        var dist = N.map(function () { return Infinity; }), prev = [], done = [], u;
        dist[s.e.a] = gap(s.p, N[s.e.a]); dist[s.e.b] = gap(s.p, N[s.e.b]);
        for (;;) {
          u = -1;
          for (var i = 0; i < N.length; i++) if (!done[i] && dist[i] < Infinity && (u < 0 || dist[i] < dist[u])) u = i;
          if (u < 0) break;
          done[u] = true;
          E.forEach(function (e) {
            if (e.a !== u && e.b !== u) return;
            var n = e.a === u ? e.b : e.a, nd = dist[u] + gap(N[u], N[n]) * (e.oneWay && e.b === u ? 1.8 : 1) + (extra ? extra(e) : 0);
            if (nd < dist[n]) { dist[n] = nd; prev[n] = u; }
          });
        }
        for (var k = dist[t.e.a] + gap(t.p, N[t.e.a]) <= dist[t.e.b] + gap(t.p, N[t.e.b]) ? t.e.a : t.e.b; k !== undefined; k = prev[k]) mid.unshift(N[k]);
      }
      var out = [[from.x, from.z]];
      [s.p].concat(mid, [t.p, [to.x, to.z]]).forEach(function (p) { var l = out[out.length - 1]; if (gap(l, p) > 0.05) out.push([p[0], p[1]]); });
      return out;
    }
    return { N: N, E: E, between: between, snap: snap };
  }

  // ---------- 교실: 가구, 통로, 설 자리 ----------
  var DIR = { front: [0, -1], back: [0, 1], left: [-1, 0], right: [1, 0] };   // 의자가 있는 쪽
  function classroom(DATA, opt) {
    var room = { x0: -DATA.room.w / 2, x1: DATA.room.w / 2, z0: -DATA.room.d / 2, z1: DATA.room.d / 2 };
    var rects = [], discs = [], by = {}, SIT = !!(opt && opt.sit);
    function box(x, z, hx, hz) { rects.push([x - hx, x + hx, z - hz, z + hz]); }
    function sideways(d) { return !!d.turn || d.chair === 'left' || d.chair === 'right'; }
    DATA.desks.forEach(function (d) {
      by[d.n] = d;
      if (sideways(d)) box(d.x, d.z, 0.285, 0.48); else box(d.x, d.z, 0.48, 0.285);
      var c = DIR[d.chair]; if (c) box(d.x + c[0] * 0.535, d.z + c[1] * 0.535, 0.22, 0.22);
    });
    var prop = {};
    (DATA.props || []).forEach(function (p) { prop[p.id] = p; if (!p.hang) box(p.x, p.z, p.w / 2, p.d / 2); });   // 교탁, 태블릿 보관함, 태블릿 거치대, 청소도구함 … (천장에 단 TV 는 뺀다)
    // 체험 ㅁ자의 안쪽은 부원만 있는 곳이라 통째로 막는다
    var ring = null;
    DATA.zones.forEach(function (z) { if (z.kind === 'exp') z.seats.forEach(function (n) {
      var d = by[n], hx = sideways(d) ? 0.285 : 0.48, hz = sideways(d) ? 0.48 : 0.285, r = [d.x - hx, d.x + hx, d.z - hz, d.z + hz];
      ring = ring ? [Math.min(ring[0], r[0]), Math.max(ring[1], r[1]), Math.min(ring[2], r[2]), Math.max(ring[3], r[3])] : r; }); });
    if (ring) rects.push(ring);
    var info = { x: 5.6, z: room.z0 + 0.8 }, exit = { x: 5.6, z: room.z1 - 0.8, exit: true };
    var slots = {}, seatLater = [], hosts = {}, staff = {};
    /* 길 (가구 사이의 빈 통로).
     *   칠판 쪽: 문에서 칠판 전시 앞(-3.85)으로, 그 뒤로 교탁과 체험 ㅁ자 사이(F) → 태블릿 보관함 앞을 돌아 창가 통로(-5.15) → 촬영 태블릿 옆 → 뒤쪽 통로(B2)
     *   가운데: 체험 ㅁ자와 진로 전시 사이의 넓은 통로. 올라가는 줄(U)과 내려가는 줄(W)을 나눈다
     *   뒤쪽: 도장 확인 책상 앞(B1), 확인 책상과 진로 전시 사이(X)로 빠져나가 출구로 */
    var F = -3.22, V = -3.85, B1 = 2.1, B2 = 2.75, U = 0.85, W = 1.6, X = 2.34;
    var up = [[U, B1], [U, -0.3], [U, F]], down = [[W, F], [W, -0.3], [W, B1], [X, 2.75], [X, 4.2]];
    up.oneWay = down.oneWay = true;
    var ways = graph([
      [[info.x, info.z], [4.6, -4.7], [2.5, -4.6], [1.9, V], [W, F], [U, F], [-1.9, F], [-4.2, F], [-4.75, -2.55], [-5.15, -1.9], [-5.15, 0.9], [-4.9, 1.25], [-3.85, 1.6], [-3.35, 2.2], [-2.9, B2]],
      [[1.9, V], [-1.75, V], [-1.9, F]],
      [[W, B1], [U, B1], [-0.1, 2.3], [-0.75, B2], [-2.9, B2], [-3.05, 3.45]],
      up, down,
      [[X, 4.2], [4.6, 4.45], [exit.x, exit.z]]
    ]);
    function offWay(x, z) { return ways.snap(x, z).d > 0.5; }        // 서 있어도 지나다니는 길을 막지 않는 자리인가
    // 진로 전시 줄 사이의 가운데 (안쪽 의자로 들어가는 길)
    var rows = []; DATA.zones.forEach(function (z) { if (z.kind === 'career') rows.push(by[z.seats[0]].z); }); rows.sort(function (a, b) { return a - b; });
    var ROW = rows.length > 1 ? (rows[1] - rows[0]) / 2 : 0.8;
    DATA.zones.forEach(function (z) {
      var list = slots[z.id] = [], c = { x: 0, z: 0 };
      function add(x, zz, rank, look) { list.push({ zone: z.id, x: x, z: zz, rank: rank, look: look, by: null }); }
      // 앉는 자리: via 의 첫 점까지는 여느 자리처럼 걸어오고, 거기서 의자까지는 정해진 길로 들어가 앉는다 (빈 의자가 있으면 서 있기보다 앉는 쪽을 고른다)
      function seat(d, via) {
        var k = DIR[d.chair], sx = d.x + k[0] * 0.535, sz = d.z + k[1] * 0.535;
        seatLater.push({ list: list, s: { zone: z.id, x: via[0][0], z: via[0][1], rank: -0.7, look: { x: d.x, z: d.z }, by: null, seat: { x: sx, z: sz, yaw: Math.atan2(d.x - sx, d.z - sz), path: via.concat([[sx, sz]]) } } });
      }
      if (z.kind === 'wall') { var f = z.side === 'front' ? 1 : -1, wz = f > 0 ? room.z0 : room.z1; add(z.x, wz + f * 0.85, 0, { x: z.x, z: wz }); return; }   // 포스터 앞에 한 명씩
      z.seats.forEach(function (n) { c.x += by[n].x / z.seats.length; c.z += by[n].z / z.seats.length; });
      var zd = z.seats.map(function (n) { return by[n]; }).filter(function (d) { return DIR[d.chair]; });
      if (z.kind === 'exp') {
        // ㅁ자의 한 변. o 는 바깥쪽, t 는 변을 따라가는 쪽. 방문자는 바깥 의자 둘에 앉고 부원은 안쪽 의자 하나에 앉는다
        var o = DIR[zd[0].chair], t = [o[1] ? 1 : 0, o[0] ? 1 : 0];
        hosts[z.id] = { x: c.x - o[0] * 0.56, z: c.z - o[1] * 0.56, yaw: Math.atan2(o[0], o[1]) };
        // 서서 보는 자리: 의자 사이에 한 명, 의자 뒤에 두 명. 통로가 좁은 변에서는 길을 막는 자리를 뺀다
        [[0, 0.86], [-0.55, 1.1], [0.55, 1.1]].forEach(function (q, i) { var x = c.x + o[0] * q[1] + t[0] * q[0], zz = c.z + o[1] * q[1] + t[1] * q[0]; if (offWay(x, zz)) add(x, zz, i ? 1 : 0, { x: c.x + t[0] * q[0] * 0.5, z: c.z + t[1] * q[0] * 0.5 }); });
        // 의자에는 ㅁ자의 모서리 쪽에서 옆으로 들어가 앉는다 (등받이를 뚫고 지나가지 않게)
        if (SIT) zd.forEach(function (d) {
          var s = (d.x - c.x) * t[0] + (d.z - c.z) * t[1] < 0 ? -1 : 1;
          seat(d, [[d.x + o[0] * 0.8 + t[0] * s * 0.57, d.z + o[1] * 0.8 + t[1] * s * 0.57], [d.x + o[0] * 0.535 + t[0] * s * 0.47, d.z + o[1] * 0.535 + t[1] * s * 0.47]]);
        });
      } else if (z.kind === 'career') {
        if (offWay(2.42, c.z - 0.06)) add(2.42, c.z - 0.06, 0, { x: 3.4, z: c.z });          // 의자 뒤에서 보는 자리 (마지막 줄은 출구로 나가는 길이라 비워 둔다)
        // 통로 쪽 의자는 바로 옆에서, 안쪽 의자는 줄 사이로 돌아 들어간다
        if (SIT) zd.forEach(function (d) { var sx = d.x - 0.535; if (sx < 3.4) seat(d, [[2.45, d.z + 0.66], [sx, d.z + 0.46]]); else seat(d, [[2.45, d.z + ROW], [sx, d.z + ROW]]); });
      }
      else if (z.kind === 'info') { [0, -0.66, 0.66].forEach(function (d, i) { add(c.x + d, c.z - 0.66, i ? 1 : 0, c); }); box(c.x, c.z + 0.535, 0.22, 0.22); }
      else if (z.kind === 'check') { [0, -0.66, 0.66].forEach(function (d, i) { add(c.x + d, c.z - 0.66, i ? 1 : 0, c); }); box(c.x, c.z + 0.535, 0.22, 0.22); }
      else if (z.kind === 'photo') {            // 촬영 태블릿 앞(뒷벽 쪽)에 서서 찍고, 그 전에 왼쪽 벽 테이블에서 머리띠를 고른다. 담당 부원은 뒷벽 쪽 노트북 책상 뒤에 앉아 찍는 사람을 본다
        var tb = prop.tablet || { x: c.x - 1.6, z: c.z - 1 }, pd = by[z.seats[0]], hb = by[z.seats[2]];
        [[0, 1.62], [-0.55, 1.92], [0.55, 1.92]].forEach(function (p, i) { add(tb.x + p[0], tb.z + p[1], i ? 1 : 0, tb); });
        if (hb) add(hb.x + 0.66, hb.z - 0.12, 0.4, { x: hb.x, z: hb.z - 0.12 });
        var lp = by[z.seats[1]], ch = lp && DIR[lp.chair];
        if (ch) staff.photo = { x: lp.x + ch[0] * 0.535, z: lp.z + ch[1] * 0.535, yaw: Math.atan2(-ch[0], -ch[1]), sit: true };      // 노트북 책상 뒤의 의자에 앉는다
        else { var px = pd.x - 0.22, pz = pd.z - 0.7; staff.photo = { x: px, z: pz, yaw: Math.atan2(tb.x - px, tb.z + 1.5 - pz) }; discs.push({ x: px, z: pz, r: 0.22 }); }
      }
    });
    seatLater.forEach(function (q) { q.list.push(q.s); });            // 설 자리 뒤에 붙인다 (안내선과 투어는 첫 자리를 쓴다)
    return { room: room, rects: rects, discs: discs, slots: slots, ways: ways, enter: info, exit: exit, hosts: hosts, staff: staff };
  }

  // ---------- 움직임 ----------
  function create(DATA, random, opt) {
    var rnd = random || Math.random, C = classroom(DATA, opt), agents = [], weights = {}, mode = { visits: [2, 4], wait: [5, 14], spread: false }, clock = 0, guests = [];
    function rand(a, b) { return a + rnd() * (b - a); }
    function inRect(r, x, z, m) { return x > r[0] - m && x < r[1] + m && z > r[2] - m && z < r[3] + m; }
    // 가구 안에 들어가는 자리는 뺀다 (책상 배치를 고쳤을 때를 위해)
    Object.keys(C.slots).forEach(function (id) { C.slots[id] = C.slots[id].filter(function (s) { return !C.rects.some(function (r) { return inRect(r, s.x, s.z, 0.08); }); }); });
    function crowdedBy(e) {   // 그 통로에 서 있거나 느리게 걷는 사람 수만큼 돌아가게 한다
      var a = C.ways.N[e.a], b = C.ways.N[e.b], dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz, n = 0;
      agents.forEach(function (g) {
        if (g.out) return;
        var u = clamp(((g.x - a[0]) * dx + (g.z - a[1]) * dz) / L, 0, 1);
        if (Math.hypot(a[0] + dx * u - g.x, a[1] + dz * u - g.z) < 0.4) n++;
      });
      return n * 0.45;
    }
    function freeSlot(id) {
      var best = null, bs = 1e9;
      (C.slots[id] || []).forEach(function (s) { if (s.by) return; var v = s.rank + rnd() * 0.9; if (v < bs) { bs = v; best = s; } });
      return best;
    }
    function leave(a) { if (a.slot) { a.slot.by = null; a.slot = null; } }
    // 정해진 길 위에서, 처음부터 d 만큼 간 점
    function pathLen(p) { var L = 0; for (var i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return L; }
    function pathAt(p, d) {
      for (var i = 1; i < p.length; i++) { var l = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); if (d <= l || i === p.length - 1) { var u = l ? clamp(d / l, 0, 1) : 1; return [p[i - 1][0] + (p[i][0] - p[i - 1][0]) * u, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * u]; } d -= l; }
      return p[0];
    }
    /* 앉기: sp 0 의자로 들어가는 중 → 1 앉아서 체험 → 2 일어나 나오는 중. sd 는 길 위에서 간 거리, sitK 는 앉은 정도(0 서 있음 ~ 1 앉음).
     * 이 동안에는 정해진 길로만 움직이고 가구나 다른 사람에게 밀리지 않는다. */
    function seated(a, dt) {
      var st = a.slot.seat, L = pathLen(st.path), goal = 0;
      if (a.sp === 0) { a.sd = Math.min(L, a.sd + 0.62 * dt); if (L - a.sd < 0.3) goal = 1; if (a.sd >= L && a.sitK > 0.97) { a.sp = 1; a.wait = rand(mode.wait[0], mode.wait[1]) * 1.25; } }
      else if (a.sp === 1) { goal = 1; a.wait -= dt; if (a.wait <= 0) a.sp = 2; }
      else { if (a.sitK < 0.3) a.sd = Math.max(0, a.sd - 0.62 * dt); if (a.sd <= 0) { a.sitK = 0; next(a); return; } }
      a.sitK = clamp(a.sitK + (goal ? dt : -dt) / 0.7, 0, 1);
      var p = pathAt(st.path, a.sd); a.x = p[0]; a.z = p[1]; a.wx = a.wz = 0;
    }
    // 들를 곳 정하기: 대기가 있는 부스는 더 자주, 멈춘 부스(가중치 0)는 뽑히지 않는다
    function makePlan() {
      var pool = DATA.zones.filter(function (z) { return z.kind === 'exp' || z.kind === 'career' || z.kind === 'wall'; }).map(function (z) {
        var w = weights[z.id] !== undefined ? weights[z.id] : 1; return { id: z.id, w: mode.spread ? Math.sqrt(w) : w }; }).filter(function (p) { return p.w > 0; });
      var plan = ['info'], n = mode.visits[0] + Math.floor(rnd() * (mode.visits[1] - mode.visits[0] + 1));
      for (var i = 0; i < n && pool.length; i++) {
        var total = 0, k; pool.forEach(function (p) { total += p.w; });
        var r = rnd() * total; for (k = 0; k < pool.length - 1; k++) { r -= pool[k].w; if (r <= 0) break; }
        plan.push(pool.splice(k, 1)[0].id);
      }
      plan.push('check');
      if (rnd() < 0.3 && weights.photo !== 0) plan.push('photo');
      return plan;
    }
    function route(a, to) {
      a.path = C.ways.between(a, to, crowdedBy); a.seg = 0; a.stuck = 0; a.bestLeft = 1e9;
      // 구간마다 오른쪽으로 얼마나 붙을 수 있는지 (가구에 닿지 않는 만큼)
      a.lane = a.path.slice(1).map(function (p, i) {
        var q = a.path[i], dx = p[0] - q[0], dz = p[1] - q[1], L = Math.hypot(dx, dz) || 1, nx = -dz / L, nz = dx / L, best = 0;
        for (var off = 0.06; off <= a.keep; off += 0.06) {
          var ok = true;
          for (var u = 0.1; ok && u < 1; u += 0.2) { var x = q[0] + dx * u + nx * off, z = q[1] + dz * u + nz * off; ok = !C.rects.some(function (r) { return inRect(r, x, z, FURN + 0.04); }); }
          if (!ok) break; best = off;
        }
        return best;
      });
      aim(a); a.think = 0;   // 새 길의 남은 거리를 바로 계산한다
    }
    function next(a) {
      leave(a);
      while (++a.step < a.plan.length) {
        var s = freeSlot(a.plan[a.step]);
        if (!s) continue;                       // 자리가 없으면 다음 부스로
        s.by = a; a.slot = s; a.state = 'walk'; route(a, s); return;
      }
      a.state = 'walk'; a.leaving = true; route(a, C.exit);
    }
    function goOut(a, wait) { leave(a); a.out = true; a.state = 'out'; a.wait = wait; a.x = 90; a.z = 90; a.vx = a.vz = 0; a.path = null; a.leaving = false; }
    function comeIn(a) {
      if (agents.some(function (b) { return !b.out && Math.hypot(b.x - C.enter.x, b.z - C.enter.z) < 0.75; })) { a.wait = rand(0.3, 0.9); return; }   // 문 앞이 빌 때까지 기다린다
      a.out = false; a.x = C.enter.x; a.z = C.enter.z; a.yaw = -Math.PI / 2; a.vx = a.vz = a.v = 0; a.show = 0; a.card = false; a.plan = makePlan(); a.step = -1; next(a);
    }
    function add() {
      var i = agents.length, a = { i: i, x: 90, z: 90, vx: 0, vz: 0, gx: 0, gz: 0, v: 0, yaw: 0, phase: rnd(), amp: 0, show: 1, r: R, size: 0.94 + ((i * 37) % 11) / 90,
        speed: rand(0.72, 1.12), keep: rand(0.1, 0.24), think: rnd() * THINK, seed: rand(0, 6.28), out: false, slot: null, step: 0, wait: 0, stuck: 0, thin: 0 };
      agents.push(a);
      // 처음 켰을 때는 방 안 여기저기에 이미 와 있는 것처럼 놓는다
      a.plan = makePlan(); a.step = Math.floor(rnd() * a.plan.length);
      for (var k = 0; k < a.plan.length && !a.slot; k++) { a.step = (a.step + 1) % a.plan.length; var s = freeSlot(a.plan[a.step]); if (s) { s.by = a; a.slot = s; } }
      a.card = !!a.slot && a.step > 0 && a.slot.zone !== 'photo';
      if (a.slot && a.slot.seat) { var st = a.slot.seat; a.x = st.x; a.z = st.z; a.yaw = st.yaw; a.state = 'seat'; a.sp = 1; a.sd = pathLen(st.path); a.sitK = 1; a.wait = rand(1, 18); }
      else if (a.slot) { a.x = a.slot.x; a.z = a.slot.z; a.state = 'stay'; a.wait = rand(0.5, 14); a.yaw = Math.atan2(a.slot.look.x - a.x, a.slot.look.z - a.z); }
      else goOut(a, rand(0.5, 25));
    }
    function setCount(n, w, m) {
      weights = w || {}; if (m) mode = m;
      while (agents.length < n) add();
      while (agents.length > n) leave(agents.pop());
    }

    // 지금 따라갈 점: 길을 따라 조금 앞, 오른쪽으로 조금 붙은 곳
    function aim(a) {
      var P = a.path, n = P.length - 1, i = a.seg, u, d, dx, dz, L;
      for (;;) {
        dx = P[i + 1][0] - P[i][0]; dz = P[i + 1][1] - P[i][1]; L = Math.hypot(dx, dz) || 1e-6;
        u = ((a.x - P[i][0]) * dx + (a.z - P[i][1]) * dz) / (L * L);
        if (i < n - 1 && (u >= 1 || (1 - u) * L < 0.2)) { i++; continue; }
        break;
      }
      a.seg = i;
      var left = (1 - clamp(u, 0, 1)) * L, ahead = 0.7, x, z;
      for (var k = i + 1; k < n; k++) left += Math.hypot(P[k + 1][0] - P[k][0], P[k + 1][1] - P[k][1]);
      a.left = left;
      var at = clamp(u, 0, 1) * L + ahead, j = i;
      for (;;) { d = Math.hypot(P[j + 1][0] - P[j][0], P[j + 1][1] - P[j][1]); if (at <= d || j === n - 1) break; at -= d; j++; }
      at = Math.min(at, d); dx = (P[j + 1][0] - P[j][0]) / d; dz = (P[j + 1][1] - P[j][1]) / d;
      var side = a.lane[j] * smooth((left - 0.6) / 0.8);
      x = P[j][0] + dx * at - dz * side; z = P[j][1] + dz * at + dx * side;
      return [x, z];
    }
    // 두 사람이 이대로 가면 몇 초 뒤에 닿는지
    function hit(px, pz, vx, vz, rr) {
      var c = px * px + pz * pz - rr * rr, b = px * vx + pz * vz, a = vx * vx + vz * vz;
      if (c < 0) return b > 0 ? 0 : 9;     // 이미 가까우면, 더 다가가는 방향만 막는다
      if (b <= 0 || a < 1e-6) return 9;
      var q = b * b - a * c; return q <= 0 ? 9 : (b - Math.sqrt(q)) / a;
    }
    var TURNS = [0, -0.22, 0.22, -0.5, 0.5, -0.85, 0.85, -1.3, 1.3, -1.9, 1.9], PACE = [1, 0.6, 0.28];
    function choose(a) {
      var want = 0, tx, tz, d;
      if (a.state === 'walk') { var p = aim(a); tx = p[0] - a.x; tz = p[1] - a.z; d = Math.hypot(tx, tz) || 1e-6; want = Math.min(a.speed, 0.12 + Math.sqrt(1.5 * Math.max(0, a.left - 0.03))); }
      else { tx = a.slot.x - a.x; tz = a.slot.z - a.z; d = Math.hypot(tx, tz) || 1e-6; want = d > 0.09 ? 0.3 : 0; }   // 밀려났으면 제자리로
      a.gx = tx / d; a.gz = tz / d;
      if (!want) { a.wx = a.wz = 0; return; }
      var near = [], rs, i, b, dd;
      for (i = 0; i < agents.length; i++) { b = agents[i]; if (b === a || b.out) continue; dd = Math.hypot(b.x - a.x, b.z - a.z); if (dd < 2.4) near.push(b); }
      rs = C.rects.filter(function (r) { return inRect(r, a.x, a.z, 1.2); });
      var base = Math.atan2(a.gx, a.gz), best = 1e9;
      function test(vx, vz, cost) {
        var t = 9, h;
        for (var j = 0; j < near.length && cost < best; j++) {
          b = near[j];
          var still = b.state !== 'walk', rr = a.r + b.r + (still ? 0.0 : 0.05);
          // 마주 걷는 사람끼리는 서로 반씩 비킨다고 보고, 서 있는 사람은 내가 다 비킨다
          h = still ? hit(b.x - a.x, b.z - a.z, vx, vz, rr) : hit(b.x - a.x, b.z - a.z, 2 * vx - a.vx - b.vx, 2 * vz - a.vz - b.vz, rr);
          if (h < t) t = h;
        }
        for (j = 0; j < guests.length; j++) { h = hit(guests[j].x - a.x, guests[j].z - a.z, vx - guests[j].vx, vz - guests[j].vz, a.r + (guests[j].r0 ? guests[j].r0 + 0.1 : 0.36)); if (h < t) t = h; }
        for (j = 0; j < C.discs.length; j++) { h = hit(C.discs[j].x - a.x, C.discs[j].z - a.z, vx, vz, a.r * 0.8 + C.discs[j].r); if (h < t) t = h; }
        for (j = 0; j < rs.length; j++) for (var s = 0.25; s < 1; s += 0.3) if (s < t && inRect(rs[j], a.x + vx * s, a.z + vz * s, FURN)) t = s;
        if (t < 2.6) cost += 0.55 / (t + 0.12);
        if (cost < best) { best = cost; a.wx = vx; a.wz = vz; }
      }
      PACE.forEach(function (k) {
        TURNS.forEach(function (o) {
          var v = want * k, vx = Math.sin(base + o) * v, vz = Math.cos(base + o) * v;
          // 가고 싶은 방향에서 벗어난 만큼, 지금 움직임과 다른 만큼 벌점. 왼쪽으로 비키면 조금 더 (우측통행: 각이 줄어드는 쪽이 오른쪽)
          test(vx, vz, 1.15 * Math.hypot(vx - a.gx * want, vz - a.gz * want) / want + 0.35 * Math.hypot(vx - a.vx, vz - a.vz) + (o > 0 ? 0.06 : 0));
        });
      });
      test(0, 0, 1.25 + 0.2 * a.stuck);
    }

    function step(dt, visitor) {
      dt = Math.min(dt, 0.05); clock += dt; guests = !visitor ? [] : visitor.length === undefined ? [visitor] : visitor;   // 1인칭으로 걷는 나, 동선 안내 아바타
      var i, j, a, b, n = agents.length;
      for (i = 0; i < n; i++) {
        a = agents[i]; a.ox = a.x; a.oz = a.z;
        if (a.show < 1) a.show = Math.min(1, a.show + dt * 3.5);
        if (a.out) { a.wait -= dt; if (a.wait <= 0) comeIn(a); a.ox = a.x; a.oz = a.z; continue; }
        if (a.state === 'seat') { seated(a, dt); continue; }
        if (a.state === 'stay') { a.wait -= dt; if (a.wait <= 0) { if (a.slot && a.slot.zone === 'info') a.card = true; if (a.slot && a.slot.zone === 'check') a.card = false; next(a); } }
        a.think -= dt; if (a.think <= 0) { a.think += THINK; choose(a); }
        var ax = (a.wx || 0) - a.vx, az = (a.wz || 0) - a.vz, m = Math.hypot(ax, az), lim = 2.6 * dt;
        if (m > lim) { ax *= lim / m; az *= lim / m; }
        a.vx += ax; a.vz += az; a.x += a.vx * dt; a.z += a.vz * dt;
      }
      // 서로 밀어내기. 서 있는 사람은 조금만 비켜 준다.
      for (var it = 0; it < 3; it++) {
        for (i = 0; i < n; i++) {
          a = agents[i]; if (a.out) continue;
          for (j = i + 1; j < n; j++) {
            b = agents[j]; if (b.out) continue;
            var dx = b.x - a.x, dz = b.z - a.z, min = a.r + b.r, q = dx * dx + dz * dz;
            if (q >= min * min) continue;
            var d = Math.sqrt(q); if (d < 1e-4) { dx = 0.01 * (i % 2 ? 1 : -1); dz = 0.01; d = 0.014; }
            var wa = a.state === 'seat' ? 0 : a.state === 'walk' ? 1 : 0.3, wb = b.state === 'seat' ? 0 : b.state === 'walk' ? 1 : 0.3; if (!(wa + wb)) continue;
            var push = Math.min((min - d) * 0.6, 0.9 * dt) / d / (wa + wb);
            a.x -= dx * push * wa; a.z -= dz * push * wa; b.x += dx * push * wb; b.z += dz * push * wb;
          }
          if (a.state === 'seat') continue;
          guests.forEach(function (guest) { var hx = a.x - guest.x, hz = a.z - guest.z, hd = Math.hypot(hx, hz), hm = a.r + (guest.r0 || 0.24); if (hd < hm && hd > 1e-4) { var hp = Math.min((hm - hd) * 0.7, (guest.r0 ? 2.4 : 1.1) * dt) / hd; a.x += hx * hp; a.z += hz * hp; } });
          C.discs.forEach(function (o) { var ex = a.x - o.x, ez = a.z - o.z, e = Math.hypot(ex, ez), mn = o.r + a.r * 0.7; if (e < mn && e > 1e-4) { a.x += ex / e * (mn - e); a.z += ez / e * (mn - e); } });
          C.rects.forEach(function (r) {
            if (!inRect(r, a.x, a.z, FURN)) return;
            var l = a.x - r[0] + FURN, rt = r[1] + FURN - a.x, f = a.z - r[2] + FURN, k = r[3] + FURN - a.z, mn = Math.min(l, rt, f, k);
            if (mn === l) a.x -= l; else if (mn === rt) a.x += rt; else if (mn === f) a.z -= f; else a.z += k;
          });
          a.x = clamp(a.x, C.room.x0 + 0.24, C.room.x1 - 0.2); a.z = clamp(a.z, C.room.z0 + 0.24, C.room.z1 - 0.3);
        }
      }
      for (i = 0; i < n; i++) {
        a = agents[i]; if (a.out) continue;
        var mx = a.x - a.ox, mz = a.z - a.oz, ds = Math.hypot(mx, mz), v = ds / Math.max(dt, 1e-4);
        // 밀려서 못 간 만큼은 속도에서도 뺀다 (벽에 대고 헛걸음하지 않게)
        a.vx += (mx / Math.max(dt, 1e-4) - a.vx) * 0.25; a.vz += (mz / Math.max(dt, 1e-4) - a.vz) * 0.25;
        a.v += (v - a.v) * Math.min(1, dt * 9);
        if (a.state === 'walk') {
          var end = a.path[a.path.length - 1], gap = Math.hypot(end[0] - a.x, end[1] - a.z);
          if (gap < (a.leaving ? 0.3 : 0.07)) { if (a.leaving) { goOut(a, rand(1, 6)); continue; } if (a.slot.seat) { a.state = 'seat'; a.sp = 0; a.sd = 0; a.sitK = 0; a.vx = a.vz = 0; continue; } a.state = 'stay'; a.wait = a.slot.zone === 'info' || a.slot.zone === 'check' ? rand(2.5, 5.5) : rand(mode.wait[0], mode.wait[1]); }
          // 앞으로 못 나아가고 있는지: 잠깐이면 기다리고, 길어지면 몸을 옆으로 돌려 지나가고, 더 길어지면 다른 곳으로 간다
          if (a.left < a.bestLeft - 0.12) { a.bestLeft = a.left; a.stuck = 0; } else a.stuck += dt;
          if (a.stuck > 9) { if (a.leaving) route(a, C.exit); else next(a); }
        } else a.stuck = 0;
        var tight = a.state === 'walk' && a.stuck > 2.2 ? 1 : 0;
        a.thin += (tight - a.thin) * Math.min(1, dt * 3); a.r = R - 0.09 * a.thin;
        // 몸 방향: 걸을 때는 가는 쪽, 서 있을 때는 부스 쪽 (가끔 옆을 둘러본다)
        var face = a.yaw;
        if (a.state === 'seat') face = a.sp === 1 || a.sitK > 0.05 ? a.slot.seat.yaw : a.v > 0.1 ? Math.atan2(a.vx, a.vz) : a.yaw;
        else if (a.state === 'stay') face = Math.atan2(a.slot.look.x - a.x, a.slot.look.z - a.z) + 0.22 * Math.sin(clock * 0.23 + a.seed) * Math.sin(clock * 0.61 + a.seed * 2);
        else if (a.v > 0.12) face = Math.atan2(a.vx, a.vz); else face = Math.atan2(a.gx, a.gz);
        var turn = wrap(face - a.yaw), rate = clamp(turn * 5, -3.4, 3.4) * dt; a.yaw += rate;
        gaitStep(a, ds, Math.abs(rate), dt);
      }
    }
    // 동선 안내 아바타: 가는 쪽(dx, dz) 바로 앞에 사람이 있으면 늦춘다. 오래 막히면 천천히 헤치고 간다 (0 멈춤 ~ 1 그대로)
    function pace(w, dx, dz, dt) {
      var k = 1, L = Math.hypot(dx, dz) || 1;
      agents.forEach(function (a) {
        if (a.out || a.state === 'seat') return;
        var px = a.x - w.x, pz = a.z - w.z, d = Math.hypot(px, pz); if (d > 1.3 || d < 1e-4 || (px * dx + pz * dz) / d / L < 0.3) return;
        k = Math.min(k, clamp((d - 0.66) / 0.5, 0, 1));
      });
      w.waited = k < 0.35 ? (w.waited || 0) + dt : Math.max(0, (w.waited || 0) - dt * 2);
      return w.waited > 0.9 ? Math.max(k, 0.4) : k;
    }
    // 1인칭으로 걷는 사람(m)이 가구와 벽, 다른 사람을 뚫지 못하게 한다
    function block(m, extra) {
      for (var it = 0; it < 3; it++) {
        C.rects.forEach(function (r) {
          if (!inRect(r, m.x, m.z, 0.22)) return;
          var l = m.x - r[0] + 0.22, rt = r[1] + 0.22 - m.x, f = m.z - r[2] + 0.22, k = r[3] + 0.22 - m.z, mn = Math.min(l, rt, f, k);
          if (mn === l) m.x -= l; else if (mn === rt) m.x += rt; else if (mn === f) m.z -= f; else m.z += k;
        });
        C.discs.concat(extra || []).forEach(function (o) { var ex = m.x - o.x, ez = m.z - o.z, e = Math.hypot(ex, ez), mn = o.r + 0.2; if (e < mn && e > 1e-4) { m.x += ex / e * (mn - e); m.z += ez / e * (mn - e); } });
        agents.forEach(function (a) { if (a.out) return; var ex = m.x - a.x, ez = m.z - a.z, e = Math.hypot(ex, ez), mn = a.r + 0.2; if (e < mn && e > 1e-4) { m.x += ex / e * (mn - e) * 0.6; m.z += ez / e * (mn - e) * 0.6; } });
        m.x = clamp(m.x, C.room.x0 + 0.28, C.room.x1 - 0.28); m.z = clamp(m.z, C.room.z0 + 0.28, C.room.z1 - 0.28);
      }
    }
    // 둥근 자리 안의 방문자를 문밖으로 보낸다 (1분 미션을 시작할 때 앞을 비운다)
    function clear(x, z, r) { agents.forEach(function (a) { if (!a.out && Math.hypot(a.x - x, a.z - z) < r) goOut(a, rand(3, 8)); }); }
    return { agents: agents, clear: clear, step: step, setCount: setCount, room: C, block: block, pace: pace, R: R };
  }

  // ---------- 걸음 ----------
  // 한 걸음 주기(왼발+오른발)에 나아가는 거리. 천천히 걸으면 보폭도 좁다.
  function stride(v) { return 0.24 + 0.78 * Math.min(v, 1.3); }
  // 움직인 거리만큼만 다리를 움직인다. 제자리에서 돌 때도 발을 조금 옮긴다.
  function gaitStep(a, ds, turned, dt) {
    a.L = stride(a.v) * (a.size || 1);
    a.phase = (a.phase + ds / a.L + turned * 0.16) % 1;
    var goal = clamp(a.v / 0.16, 0, 1); if (turned / Math.max(dt, 1e-4) > 0.5) goal = Math.max(goal, 0.35);
    a.amp = (a.amp || 0) + (goal - (a.amp || 0)) * Math.min(1, dt * 7);
  }
  var THIGH = 0.42, SHIN = 0.41, LEG = THIGH + SHIN, STANCE = 0.6;
  /*
   * 한 사람의 자세. 각도는 라디안, 앞으로 가는 쪽이 음수(엉덩이·어깨), 무릎은 굽을수록 양수
   * out: hipL kneeL footL hipR kneeR footR armL armR elbL elbR y sway twist lean roll
   * a.sitK (0~1) 가 있으면 그만큼 앉은 자세로 바꾼다.
   */
  function pose(a, time, out) {
    var amp = a.amp, S = STANCE * (a.L || 0.5) / (a.size || 1) * amp, p = a.phase, tau = Math.PI * 2;
    // 엉덩이 높이: 두 발이 벌어지면 낮아지고, 한 발로 설 때 가장 높다. 디딘 다리는 거의 펴진 채로 몸을 넘긴다.
    var mid = 0.004 + 0.002 * amp, wide = Math.max(mid, LEG - Math.sqrt(LEG * LEG - S * S * 0.23) + 0.004 * amp);
    out.y = -(mid + (wide - mid) * (0.5 - 0.5 * Math.cos(2 * tau * (p - 0.3))));
    for (var k = 0; k < 2; k++) {
      var q = (p + k * 0.5) % 1, z, lift = 0, pitch;
      if (q < STANCE) {   // 디딘 발: 몸이 나아가는 만큼 뒤로 간다 = 바닥에 붙어 있다
        var off = smooth((q - 0.38) / 0.22);           // 뒤꿈치가 들리면 발목은 발끝을 축으로 앞으로, 위로 돈다
        z = S * (0.5 - q / STANCE) + 0.045 * off; lift = 0.06 * off; pitch = -0.24 * (1 - smooth(q / 0.1)) + 0.55 * off;
      } else {            // 앞으로 옮기는 발
        var u = (q - STANCE) / (1 - STANCE);
        z = S * (-0.5 + u - Math.sin(tau * u) / tau * 0.7) + 0.045 * (1 - smooth(u * 1.6));
        lift = 0.06 * (1 - smooth(u / 0.6)) + 0.055 * Math.sin(Math.PI * u); pitch = 0.55 * (1 - smooth(u / 0.6)) - 0.24 * smooth((u - 0.55) / 0.45);
      }
      var y = LEG + out.y - lift * amp, d = Math.min(Math.hypot(z, y), LEG - 0.001);
      var knee = Math.PI - Math.acos(clamp((THIGH * THIGH + SHIN * SHIN - d * d) / (2 * THIGH * SHIN), -1, 1));
      var hip = -(Math.atan2(z, y) + Math.acos(clamp((THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d), -1, 1)));
      out[k ? 'hipR' : 'hipL'] = hip; out[k ? 'kneeR' : 'kneeL'] = knee; out[k ? 'footR' : 'footL'] = pitch * amp - hip - knee;
    }
    var c = Math.cos(tau * p), big = amp * clamp((a.v || 0) / 0.9, 0.25, 1);
    out.armL = (0.31 * c + 0.05) * big; out.armR = (-0.31 * c + 0.05) * big;            // 팔은 다리와 반대로
    out.elbL = -big * (0.1 - 0.12 * c); out.elbR = -big * (0.1 + 0.12 * c);
    if (a.card) { out.armL = (0.14 * c + 0.03) * big; out.elbL = -0.34 - 0.05 * big; }                                  // 도장판을 든 팔은 조금만 굽힌다 (앞으로 내밀면 옆 사람 몸에 닿는다)
    out.twist = -0.075 * big * c; out.lean = 0.045 * big;
    out.sway = -0.016 * amp * Math.sin(tau * p) + (1 - amp) * 0.012 * Math.sin(time * 0.5 + (a.seed || 0)); out.roll = (1 - amp) * 0.014 * Math.sin(time * 0.5 + (a.seed || 0));
    // 앉은 자세: 엉덩이를 의자 높이로 내리고, 허벅지는 앞으로, 정강이는 아래로. 손은 책상 위에서 자판을 친다.
    if (a.sitK > 0) {
      var k = smooth(a.sitK), sd = a.seed || 0, tap = k * 0.07, busy = 0.5 + 0.5 * Math.sin(time * 0.33 + sd * 3) > 0.25 ? 1 : 0.15;
      function to(key, v) { out[key] += (v - out[key]) * k; }
      to('y', -0.345 / (a.size || 1)); to('hipL', -1.47); to('hipR', -1.47); to('kneeL', 1.5); to('kneeR', 1.5); to('footL', -0.03); to('footR', -0.03);
      to('armL', -0.46); to('armR', -0.46); to('elbL', -1.0 + tap * busy * Math.sin(time * 9.3 + sd)); to('elbR', -1.0 + tap * busy * Math.sin(time * 8.1 + sd + 2.1));
      to('lean', 0.09 + 0.02 * Math.sin(time * 0.4 + sd)); to('twist', 0); to('sway', 0); to('roll', 0);
    }
    return out;
  }

  var api = { create: create, classroom: classroom, pose: pose, gaitStep: gaitStep, stride: stride };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CODEON_CROWD = api;
})(typeof self !== 'undefined' ? self : this);
