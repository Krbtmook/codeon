/* node tests/crowd.js : 방문자 모형을 화면 없이 3분씩 돌려서, 겹치거나 가구를 뚫거나 길이 막히는지 검사한다 */
var DATA = require('../js/data.js'), CROWD = require('../js/crowd.js');
function seeded(s) { return function () { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; }; }
var bad = 0;
[20, 45, 80].forEach(function (count) {
  var sim = CROWD.create(DATA, seeded(count * 7 + 1)), dt = 1 / 60, T = Number(process.env.SEC || 180), min = 9, over = 0, pairs = 0, worst = 0, furn = 0, stuck = 0, seen = 0, inside = 0, maxOver = {}, jerk = 0, slip = 0, slipN = 0, out = 0, pose = {}, last = [];
  sim.setCount(count, {}, count >= 35 ? { visits: [2, 3], wait: [3, 7], spread: true } : { visits: [2, 4], wait: [5, 14], spread: false });
  for (var f = 0; f < T / dt; f++) {
    var was = sim.agents.map(function (a) { return a.out; });
    sim.step(dt);
    sim.agents.forEach(function (a, i) {
      if (a.out) { if (!was[i]) out++; return; }
      seen++; if (a.stuck > 4) stuck++;
      sim.room.rects.forEach(function (r) { if (a.x > r[0] - 0.12 && a.x < r[1] + 0.12 && a.z > r[2] - 0.12 && a.z < r[3] + 0.12) furn++; });
      for (var j = 0; j < i; j++) { var b = sim.agents[j]; if (b.out) continue; var d = Math.hypot(a.x - b.x, a.z - b.z); if (d < 1) pairs++; if (d < min) min = d; if (d < 0.42) { over++; } }
    });
  }
  console.log(count + '명: 가장 가까웠던 거리 ' + min.toFixed(2) + 'm · 0.42m보다 가까운 순간 ' + (over / (T / dt)).toFixed(3) + '쌍/장면 · 가구 침범 ' + furn + ' · 4초 넘게 막힌 비율 ' + (100 * stuck / seen).toFixed(2) + '% · 교실 안 평균 ' + (seen / (T / dt)).toFixed(0) + '명 · 나간 사람 ' + out + '명');
  if (min < 0.3 || furn) bad++;
});
process.exitCode = bad ? 1 : 0;
