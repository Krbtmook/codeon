/*
 * data.js — 행사, 좌석, 팀 정보
 * ------------------------------------------------------------
 * 이 파일만 고치면 지도와 챗봇 답변이 함께 바뀝니다.
 * 고친 뒤 브라우저에서 새로고침(F5)만 하면 됩니다. (다시 학습할 필요 없음)
 * 단, 팀의 "aliases(다르게 부르는 이름)"를 고쳤다면 node train.js 를 한 번 실행하세요.
 */
(function (root, factory) {
  var data = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = data;
  else root.CODEON_DATA = data;
})(typeof self !== 'undefined' ? self : this, function () {

  var event = {
    title: '2026학년도 동아리 발표회',
    club: '코드온',
    clubEn: 'CODE:ON',
    date: '2026-12-24',               // 자동 1부/2부 전환에 쓰는 날짜
    dateText: '2026년 12월 24일(목)',
    timeText: '1교시 ~ 4교시',
    place: '2-7 교실',
    target: '전교생 · 선생님 등 누구나',
    members: 26,
    // 2교시 쉬는 시간(교대 시각)을 "10:30" 처럼 적으면 행사 당일에 1부→2부가 자동으로 바뀝니다.
    // null 이면 화면의 1부/2부 버튼으로만 바뀝니다.
    partSwitchTime: null
  };

  var parts = [
    { id: 1, label: '1부', time: '1~2교시' },
    { id: 2, label: '2부', time: '3~4교시' }
  ];

  /*
   * 배치도 (2-7 교실). 바탕은 github.com/downloades/codeon-3d (3d.cdoeroom.cloud, 2026-12-23 11:49 판)이고,
   * 그 평면도에 손으로 표시해 준 배치 사진(12월 23일 오후)을 반영했다:
   *   체험형 4팀은 교실 왼쪽 가운데에 ㅁ자로 모은다 (한 변에 한 팀, 방문자 의자는 바깥에 2개, 부원 의자는 안쪽에 1개)
   *   전시형 4장은 칠판에 붙인다 / 교탁과 태블릿 보관함 2개는 칠판 왼쪽 구역으로
   *   포토부스는 프린터·노트북 책상을 뒷벽 쪽으로, 머리띠 책상을 왼쪽 벽으로. 담당 부원은 노트북 책상 뒤(뒷벽 쪽)에 앉고, 프린터와 노트북은 부원 쪽을 본다
   *   청소도구함과 분리수거함은 뺐다. 비워 둔 왼쪽 뒤 구석이 사진 찍는 자리의 배경이 되므로 휴지통은 노트북 책상 오른쪽으로 옮겼다
   * 번호는 구역끼리 이어지게 1~23번으로 매겼다: 1~2 입구 안내, 3~10 체험, 11~18 진로, 19~20 출구 확인, 21~23 포토부스(21 프린터, 22 노트북, 23 머리띠).
   * 좌표: x = 왼쪽(-) ~ 오른쪽(+), z = 칠판 쪽(-) ~ 뒷벽 쪽(+), 단위 m. 교실 치수는 실측이 아닌 어림값이다.
   * 문은 둘 다 오른쪽 벽에 있다: 입구가 앞, 출구가 뒤.
   * layoutId: 배치를 크게 바꾸면 이 이름도 바꾼다. 브라우저에 저장된 옛 자리 배정이 새 배치에 섞이는 것을 막는다.
   */
  var layoutId = '2-7';
  // 화면 분위기: 'christmas' 크리스마스(전구, 창밖 눈, 산타 모자) / 'basic' 장식 없음
  var theme = 'christmas';
  // 교실 모습: 'real' 실사풍 / 'simple' 기본 지도. 아래의 room, desks, props 를 고치면 실사풍 그림자와 맞지 않으므로 자동으로 기본 지도가 나온다.
  var look = 'real';
  // 시작할 때 조작 안내 카드를 보여 줄지 (false 로 바꾸면 ? 단추를 눌렀을 때만 나온다)
  var showControls = true;
  var room = { w: 11.6, d: 10.8, h: 3.1 };
  // 체험 ㅁ자: 가운데가 (-2.43, -0.30), 안쪽 빈 곳은 한 변 1.96m. 책상 가운데는 거기서 1.265m 바깥이다.
  // [책상 번호, x, z, 의자가 있는 쪽(front 칠판 쪽 / back 뒷벽 쪽 / left 왼쪽 / right 오른쪽 / none 없음), 노트북, 세로로 돌려 놓았는지]
  var desks = [
    [1, 4.33, -3.249, 'none', 0],  [2, 3.35, -3.249, 'none', 0],
    [3, -1.95, -1.565, 'front', 1], [4, -2.91, -1.565, 'front', 1],     // 체험 A: ㅁ자의 칠판 쪽 변
    [5, -3.695, -0.78, 'left', 1],  [6, -3.695, 0.18, 'left', 1],        // 체험 B: 창가 쪽 변
    [7, -1.165, -0.78, 'right', 1], [8, -1.165, 0.18, 'right', 1],       // 체험 C: 복도 쪽 변
    [9, -1.95, 0.965, 'back', 1],   [10, -2.91, 0.965, 'back', 1],       // 체험 D: 뒷벽 쪽 변
    [11, 4.93, -1.574, 'left', 1], [12, 3.55, -1.574, 'left', 1],
    [13, 4.93, 0.00, 'left', 1],   [14, 3.55, 0.00, 'left', 1],
    [15, 4.93, 1.574, 'left', 1],  [16, 3.55, 1.574, 'left', 1],
    [17, 4.93, 3.148, 'left', 1],  [18, 3.55, 3.148, 'left', 1],
    [19, 1.41, 3.421, 'none', 0],  [20, 0.43, 3.421, 'none', 0],
    [21, -2.50, 4.44, 'none', 0],  [22, -1.52, 4.44, 'back', 1],         // 포토부스: 프린터, 노트북 (담당 부원이 뒷벽 쪽 의자에 앉아 교실을 본다)
    [23, -5.50, 3.52, 'none', 0, 1]                                      // 포토부스: 머리띠 테이블 (왼쪽 벽에 붙여 세로로)
  ].map(function (d) { return { n: d[0], x: d[1], z: d[2], chair: d[3], laptop: !!d[4], turn: !!d[5] || d[3] === 'left' || d[3] === 'right' }; });

  /*
   * 책상 말고 교실에 놓인 것들. 사람 모형과 1인칭 걷기가 이 자리를 피해 다닌다 (w 가로(x), d 세로(z), h 높이, 단위 m).
   * face: 앞면이 보는 쪽 (없으면 벽을 등지고 교실 안쪽). 자리를 옮기면 실사풍 그림자와 맞지 않으므로 자동으로 기본 지도가 나온다.
   */
  var props = [
    { id: 'teacher',  name: '교탁',             x: -3.05, z: -3.95,  w: 1.44, d: 0.57, h: 0.85 },
    { id: 'tv',       name: '75인치 TV',        x: -4.78, z: -4.768, w: 1.68, d: 0.07, h: 0.96, y: 2.26, angle: 35, hang: true },
    { id: 'charge1',  name: '태블릿 보관함 1',   x: -5.36, z: -4.72,  w: 0.60, d: 0.82, h: 1.62, face: 'right' },
    { id: 'charge2',  name: '태블릿 보관함 2',   x: -5.36, z: -3.45,  w: 0.60, d: 0.82, h: 1.62, face: 'right' },
    { id: 'tablet',   name: '촬영 태블릿',       x: -4.00, z: 2.334,  w: 0.34, d: 0.34, h: 1.55 },
    { id: 'trash',    name: '일반 휴지통',       x: -0.80, z: 5.19,   w: 0.36, d: 0.36, h: 0.78 }
  ];

  /*
   * 좌석 구역 (좌석 번호는 배치도와 같음)
   * kind: info(입구 안내) / exp(체험형) / career(진로 전시) / check(출구 확인) / photo(포토부스) / wall(칠판 전시)
   * where: 챗봇이 말하는 위치. 왼쪽·오른쪽은 칠판을 바라볼 때 기준이다.
   */
  var zones = [
    { id: 'info',  kind: 'info',   name: '입구 안내',   seats: [1, 2], where: '입구로 들어오면 바로 앞에 있는 책상',
      short: '도장판 받는 곳',
      desc: '도장판(스탬프 용지)을 1인당 1장 받고, 관람 순서와 동선을 안내받는 곳이에요.' },

    // 체험형은 교실 왼쪽 가운데에 ㅁ자로 모여 있다. 부원은 ㅁ자 안쪽에, 방문자는 바깥쪽 의자에 앉는다
    { id: 'A', kind: 'exp', name: '체험 A', seats: [3, 4],  where: '교실 왼쪽 가운데 체험 구역의 칠판 쪽 책상' },
    { id: 'B', kind: 'exp', name: '체험 B', seats: [5, 6],  where: '교실 왼쪽 가운데 체험 구역의 창가 쪽 책상' },
    { id: 'C', kind: 'exp', name: '체험 C', seats: [7, 8],  where: '교실 왼쪽 가운데 체험 구역의 복도 쪽 책상' },
    { id: 'D', kind: 'exp', name: '체험 D', seats: [9, 10], where: '교실 왼쪽 가운데 체험 구역의 뒷벽 쪽 책상' },

    { id: 'pc1', kind: 'career', name: '진로 전시 PC 1', seats: [11, 12], field: 'web',   where: '오른쪽 줄 앞에서 1번째' },
    { id: 'pc2', kind: 'career', name: '진로 전시 PC 2', seats: [13, 14], field: 'iot',   where: '오른쪽 줄 앞에서 2번째' },
    { id: 'pc3', kind: 'career', name: '진로 전시 PC 3', seats: [15, 16], field: 'aisec', where: '오른쪽 줄 앞에서 3번째' },
    { id: 'pc4', kind: 'career', name: '진로 전시 PC 4', seats: [17, 18], field: 'app',   where: '오른쪽 줄 앞에서 4번째' },

    { id: 'check', kind: 'check', name: '출구 확인', seats: [19, 20], where: '교실 뒤쪽 가운데 책상',
      short: '도장 확인 · 보상 받는 곳',
      desc: '도장 개수를 확인하고, 다 모았으면 학교 동아리 도장을 찍어 줘요. 포토부스 티켓이나 간식 중 하나를 고를 수 있어요.' },

    { id: 'photo', kind: 'photo', name: '포토부스', seats: [21, 22, 23], where: '교실 뒤쪽 왼쪽',
      short: '네 컷 사진 찍는 곳',
      desc: '인생네컷처럼 네 컷 사진을 찍는 곳이에요. 출구에서 티켓을 받은 사람만 찍을 수 있고, 찍고 나면 바로 인화해 줘요. 티켓 뒷면의 번호를 보여 주면 사진을 받을 수 있어요. 촬영용 머리띠는 왼쪽 벽 테이블에 있어요.' },

    // 칠판에 붙이는 전시 네 장. x: 칠판에서의 위치, 칠판을 바라볼 때 왼쪽부터 1, 2, 3, 4. side: 'front' 칠판 / 'back' 뒷벽
    { id: 'ex1', kind: 'wall', name: '전시 1', wall: 1, x: -1.62, side: 'front' },
    { id: 'ex2', kind: 'wall', name: '전시 2', wall: 2, x: -0.54, side: 'front' },
    { id: 'ex3', kind: 'wall', name: '전시 3', wall: 3, x: 0.54, side: 'front' },
    { id: 'ex4', kind: 'wall', name: '전시 4', wall: 4, x: 1.62, side: 'front' }
  ];

  // 전시형 작품이 붙은 곳의 이름 (화면 글과 챗봇 답에 쓴다)
  var showPlace = zones.some(function (z) { return z.kind === 'wall' && z.side === 'front'; }) ? '칠판' : '뒷벽';

  /*
   * "창가 쪽에 뭐 있어?" 같은 질문에 쓰는 위치별 구역 (칠판을 바라볼 때 기준). 두 가지를 함께 말하면 겹치는 곳만 답한다.
   */
  var areas = {
    left:   { name: '왼쪽(창가)',   zones: ['A', 'B', 'C', 'D', 'photo'] },
    center: { name: '가운데',       zones: ['A', 'B', 'C', 'D', 'check'] },
    right:  { name: '오른쪽(복도 쪽)', zones: ['info', 'pc1', 'pc2', 'pc3', 'pc4'] },
    front:  { name: '앞쪽(칠판 쪽)', zones: ['info', 'ex1', 'ex2', 'ex3', 'ex4', 'A', 'pc1', 'pc2'] },
    back:   { name: '뒤쪽',         zones: ['D', 'pc3', 'pc4', 'check', 'photo'] },
    corner: { name: '구석',         zones: ['photo'] }
  };

  /*
   * 팀 목록 (계획서 "코드온 팀 프로젝트 리스트" 기준)
   * desc / how 는 주제만 보고 적은 임시 문구입니다. 각 팀에게 받아서 고쳐 주세요.
   * aliases: 사람들이 이 팀을 부를 만한 말 (띄어쓰기 없이, 소문자로)
   * tags: 주제 묶음 ("게임 있어?" 같은 질문에 쓰임)
   */
  var teams = [
    { id: 'mokaji', name: '목아지', type: 'exp', topic: '게임 만들기',
      desc: '팀이 직접 만든 게임을 해 볼 수 있는 부스예요.',
      how: '자리에 앉아 게임을 한 판 해 보세요.',
      aliases: ['목아지', '모가지', '게임만들기'], tags: ['게임'] },

    { id: 'joyeonguk', name: '조영욱 엔터테인먼트', type: 'exp', topic: '주가 예측 AI',
      desc: '인공지능으로 주가를 예측해 보는 프로젝트예요.',
      how: 'AI가 내놓는 예측 결과를 직접 확인해 보세요.',
      aliases: ['조영욱엔터테인먼트', '조영욱엔터', '조영욱', '주가예측ai', '주가예측', '주가', '주식'], tags: ['ai'] },

    { id: 'chidonggo', name: '치동고 인재들', type: 'exp', topic: '자동문 쓰레기통',
      desc: '다가가면 뚜껑이 자동으로 열리는 쓰레기통을 만든 팀이에요.',
      how: '쓰레기통에 손을 가까이 대서 뚜껑이 열리는지 확인해 보세요.',
      aliases: ['치동고인재들', '치동고인재', '인재들', '자동문쓰레기통', '쓰레기통', '자동문'], tags: ['하드웨어'] },

    { id: 'chidongfc', name: '치동fc', type: 'exp', topic: '로봇 축구',
      desc: '로봇으로 축구를 하는 프로젝트예요.',
      how: '로봇을 조종해서 골을 넣어 보세요.',
      aliases: ['치동fc', '치동에프씨', '로봇축구', '축구'], tags: ['로봇', '하드웨어'] },

    { id: 'ctrlcook', name: 'ctrl+cook', type: 'exp', topic: '스마트 샐러드 조리기',
      desc: '샐러드 조리를 도와주는 스마트 조리기를 만든 팀이에요.',
      how: '조리기가 어떻게 움직이는지 직접 작동시켜 보세요.',
      aliases: ['ctrl+cook', 'ctrlcook', '컨트롤쿡', '컨트롤+쿡', '컨트롤쿠크', '샐러드조리기', '스마트샐러드', '샐러드', '조리기'], tags: ['하드웨어'] },

    { id: 'udangtang', name: '우당탕 개발사', type: 'exp', topic: '1인칭 사격장(점수 랭크) 게임',
      desc: '1인칭 시점으로 과녁을 맞히고 점수 순위를 겨루는 사격장 게임이에요.',
      how: '제한 시간 동안 과녁을 맞혀 점수 순위에 도전해 보세요.',
      aliases: ['우당탕개발사', '우당탕', '사격장게임', '사격장', '사격게임', '사격', '1인칭사격', 'fps', '슈팅게임', '총게임'], tags: ['게임'] },

    { id: 'nurungji', name: '누룽지', type: 'exp', topic: 'C언어 가상 로그인 환경의 오버플로우 취약점 분석 · 시큐어 코딩 가이드',
      desc: 'C언어로 만든 가상 로그인 화면에서 오버플로우 취약점이 어떻게 생기는지 보여 주고, 안전하게 코딩하는 방법을 안내해요.',
      how: '가상 로그인 화면에 입력을 넣어 보며 취약점이 드러나는 과정을 따라가 보세요.',
      aliases: ['누룽지', '오버플로우취약점', '버퍼오버플로우', '오버플로우', '오버플로', '시큐어코딩', '취약점분석', '취약점', 'c언어', '가상로그인'], tags: ['보안'] },

    { id: 'cat', name: '고양이', type: 'exp', topic: '자연어 처리(NLP) · 심층 신경망(DNN) 기반 독립형 동아리 안내 챗봇',
      desc: '지금 이 화면의 안내 챗봇을 만든 팀이에요. 인터넷 없이, 직접 학습시킨 신경망이 질문의 뜻을 알아듣고 답해요.',
      how: '챗봇에게 부스 위치나 도장 받는 법을 물어보세요. "작동 원리"를 켜면 신경망이 질문을 어떻게 이해했는지 볼 수 있어요.',
      aliases: ['고양이', '안내챗봇', '동아리안내챗봇', '챗봇'], tags: ['ai'] },

    { id: 'lol', name: '리그오브레전드', type: 'exh', topic: '게임 데이터 분석을 통한 승률과 플레이 스타일 탐구',
      desc: '게임 데이터를 분석해서 승률과 플레이 스타일 사이의 관계를 탐구한 전시예요.',
      how: '칠판에 붙은 전시물을 자유롭게 읽어 보세요.',
      aliases: ['리그오브레전드', '리그오브레전드팀', '롤', 'lol', '승률', '플레이스타일', '게임데이터'], tags: ['게임', '데이터'] },

    { id: 'medical', name: 'Medical Guide', type: 'exh', topic: '환자 맞춤형 복약 가이드 · 성분 충돌 방지 검색 앱',
      desc: '환자에게 맞는 복약 방법을 안내하고, 함께 먹으면 안 되는 성분을 검색해 주는 앱을 소개하는 전시예요.',
      how: '칠판에 붙은 전시물을 자유롭게 읽어 보세요.',
      aliases: ['medicalguide', 'medical', '메디컬가이드', '메디칼가이드', '메디컬', '복약가이드', '복약', '성분충돌', '약검색'], tags: ['앱'] },

    { id: 'ttobot', name: '또봇', type: 'exh', topic: '피지컬 컴퓨팅을 이용한 로봇 만들기',
      desc: '피지컬 컴퓨팅으로 로봇을 만든 과정을 소개하는 전시예요.',
      how: '칠판에 붙은 전시물을 자유롭게 읽어 보세요.',
      aliases: ['또봇', '피지컬컴퓨팅', '로봇만들기'], tags: ['로봇', '하드웨어'] },

    { id: 'j', name: 'J', type: 'exh', topic: '비밀번호 강도 측정 툴',
      desc: '비밀번호가 얼마나 안전한지 측정해 주는 도구를 소개하는 전시예요.',
      how: '칠판에 붙은 전시물을 자유롭게 읽어 보세요.',
      aliases: ['j', '제이', '비밀번호강도', '비밀번호', '비번', '패스워드'], tags: ['보안'] }
  ];

  /*
   * 팀별 자리 배정
   * confirmed 를 true 로 바꾸면 화면의 "임시 배정" 표시가 사라집니다.
   * part1 / part2: 체험 구역(A~D)에 앉는 팀 id
   * exhibit: 칠판 전시 1~4번에 붙는 팀 id
   */
  var assignment = {
    confirmed: false,
    part1: { A: 'chidonggo', B: 'chidongfc', C: 'joyeonguk', D: 'mokaji' },
    part2: { A: 'cat',       B: 'udangtang', C: 'nurungji',  D: 'ctrlcook' },
    exhibit: { 1: 'j', 2: 'medical', 3: 'lol', 4: 'ttobot' }
  };

  /*
   * 혼잡도 기준 (방문 인원수로 판단)
   *   quietBelow 명보다 적으면 "여유"  → 전부 즐기는 동선 추천
   *   busyFrom 명 이상이면 "혼잡"      → 도장만 빠르게 모으는 동선 추천
   *   그 사이는 "보통"                 → 기본 동선 추천
   * minutes: 예상 시간 계산에 쓰는 어림값(분). exp 는 계획서의 "1인당 2~3분" 기준.
   */
  var congestion = {
    quietBelow: 15,
    busyFrom: 35,
    minutes: { exp: 2.5, career: 2, wall: 1, photo: 3, inOut: 2 }
  };

  /*
   * 관리자 · 방문자 기본 설정
   * visitors: 지도에 걸어 다니는 방문자 모형 수 (동아리 방문 인원수, 0~80)
   * adminPasswordHash: 관리자 비밀번호의 SHA-256 해시.
   *                    관리자 창 > 설정에서 바꾸세요. (비밀번호를 글자 그대로 적어 두지 않기 위해 해시로 저장)
   */
  var settings = {
    visitors: 20,
    adminPasswordHash: 'f63851b6643059304f1f35d68b6bc1de175296b13de8b854c754ab20d261dda4'
  };

  /*
   * 관리자 창 > 설정 > "설정 코드"를 복사해서 아래 null 자리에 붙여넣으면,
   * 이 파일로 여는 모든 사람(인터넷에 올렸다면 모든 방문자)에게 그 설정이 적용됩니다.
   *   예)  var saved = { "assignment": { ... }, "visitors": 30, "status": { ... }, "passHash": "..." };
   */
  var saved = null;

  /* 진로 관련 전시 (계획서 "PC 웹/앱 내용") */
  var career = [
    { id: 'web', pc: 1, name: '웹 개발',
      goal: '눈에 보이는 화면(프론트엔드)과 보이지 않는 데이터 처리(백엔드)가 어떻게 이어지는지 이해하기',
      how: '왼쪽에서 색, 토글, 글꼴 같은 HTML/CSS 설정을 바꾸면 오른쪽 미리보기에 바로 반영돼요. 방명록을 쓰거나 좋아요를 누르면 DB 카운트가 올라가는 것도 볼 수 있어요.',
      aliases: ['웹개발', '웹', '웹사이트', '프론트엔드', '백엔드', 'html', 'css', '홈페이지만들기'] },
    { id: 'iot', pc: 2, name: '임베디드 & IoT',
      goal: '소프트웨어 코드가 하드웨어를 어떻게 움직이는지 보기',
      how: '화면 속 대시보드에서 온도, 조명, 팬 속도를 조작하면 연결된 (가상) 기기의 LED와 모터가 바로 반응해요.',
      aliases: ['임베디드', 'iot', '아이오티', '사물인터넷', '아두이노', '스마트홈'] },
    { id: 'aisec', pc: 3, name: 'AI 보안',
      goal: '인공지능을 노리는 해킹(프롬프트 인젝션)과 이를 막는 AI 보안의 원리를 게임으로 이해하기',
      how: '1인용(AI와 대결)이나 2인용(옆 친구와 대결)을 고르고, 공격자는 해킹 문장 카드를, 방어자는 보안 필터를 골라 겨뤄요.',
      aliases: ['ai보안', '에이아이보안', '인공지능보안', '프롬프트인젝션', '프롬프트', '해킹게임'] },
    { id: 'app', pc: 4, name: '앱 개발',
      goal: '스마트폰 환경과 모바일에 맞춘 앱 기술 이해하기',
      how: '화면 속 스마트폰을 클릭하고 스크롤하면서 급식 만족도 조사 같은 미니 앱을 써 보고, 옆에서 앱 제작 기술 설명을 읽어요.',
      aliases: ['앱개발', '어플개발', '모바일앱', '앱만들기', '앱시뮬레이터'] }
  ];

  /* 주제 묶음: "게임 있어?" 같은 질문에서 쓰는 말 → 태그 */
  var tagWords = {
    '게임': '게임',
    '로봇': '로봇',
    '보안': '보안', '해킹': '보안', '해커': '보안',
    'ai': 'ai', '인공지능': 'ai', '에이아이': 'ai',
    '앱': '앱', '어플': '앱', '애플리케이션': '앱',
    '하드웨어': '하드웨어',
    '데이터': '데이터'
  };

  /* 포토부스에서 쓰는 사진 틀 (assets/photo 폴더의 그림, 2:3 비율). 틀을 바꾸려면 그림 파일을 바꾸거나 여기에 줄을 추가하세요. group 이 같은 것끼리 묶어서 보여 줍니다. */
  var photoFrames = [
    { id: 'wood', name: '클래식 우드 크리스마스', group: '크리스마스', file: 'assets/photo/wood.jpg' },
    { id: 'ribbon', name: '레드 리본 크리스마스', group: '크리스마스', file: 'assets/photo/ribbon.jpg' },
    { id: 'santa-rudolph', name: '산타와 루돌프', group: '크리스마스', file: 'assets/photo/santa-rudolph.jpg' },
    { id: 'santa', name: '크리스마스 산타', group: '크리스마스', file: 'assets/photo/santa.jpg' },
    { id: 'snowman', name: '크리스마스 눈사람', group: '크리스마스', file: 'assets/photo/snowman.jpg' },
    { id: 'mint', name: '크리스마스 민트', group: '크리스마스', file: 'assets/photo/mint.jpg' },
    { id: 'pink', name: '핑크 크리스마스', group: '크리스마스', file: 'assets/photo/pink.jpg' },
    { id: 'gingerbread', name: '진저브레드', group: '크리스마스', file: 'assets/photo/gingerbread.jpg' },
    { id: 'tree', name: '트리 패턴', group: '크리스마스', file: 'assets/photo/tree.jpg' },
    { id: 'starlight', name: '베이지 별빛', group: '크리스마스', file: 'assets/photo/starlight.jpg' },
    { id: 'basic-white', name: '베이직 화이트', group: '베이직', file: 'assets/photo/basic-white.jpg' },
    { id: 'basic-black', name: '베이직 블랙', group: '베이직', file: 'assets/photo/basic-black.jpg' },
    { id: 'basic-blue', name: '베이직 블루', group: '베이직', file: 'assets/photo/basic-blue.jpg' },
    { id: 'basic-sage', name: '베이직 세이지', group: '베이직', file: 'assets/photo/basic-sage.jpg' }
  ];

  /* 태블릿으로 네 컷 사진 찍어 보기 (js/booth.js). size 는 완성 사진의 크기, slots 는 사진 틀 안의 칸 [왼쪽, 위, 너비, 높이] 로 실제 포토부스와 같다 */
  var photoBooth = { countdown: 3, gapSeconds: 1.1, numberSeconds: 2.6, size: [1200, 1800], slots: [[80, 80, 500, 660], [620, 80, 500, 660], [80, 780, 500, 660], [620, 780, 500, 660]] };

  var stamp = {
    slots: 4,                     // 체험형 부스 한 곳에 한 칸. 진로 전시에는 도장이 없다
    rules: [
      '도장판은 입구에서 1인당 1장 받아요.',
      '① ~ ④번 칸: 체험형 부스를 체험하면 그 부스 담당자가 찍어 줘요.',
      '진로 전시, 전시형 부스, 포토부스에서는 도장을 찍지 않아요.',
      '도장판은 잃어버려도 다시 주지 않으니 잘 챙겨 주세요.'
    ],
    reward: '도장을 모두 모아 출구로 가면 학교 동아리 도장을 찍어 주고, 포토부스 티켓과 간식 중 하나를 고를 수 있어요.',
    snackNote: '간식은 교실 밖에서 먹어 주세요.',
    playTime: '체험은 1인당 2~3분 정도예요.'
  };

  // 1분 미션: 제한 시간(초). on 을 false 로 하면 단추가 사라진다
  var mission = { on: true, seconds: 60 };

  return {
    mission: mission, layoutId: layoutId, theme: theme, look: look, showControls: showControls, room: room, desks: desks, props: props, showPlace: showPlace,
    event: event, parts: parts, zones: zones, areas: areas, teams: teams,
    assignment: assignment, career: career, tagWords: tagWords, stamp: stamp,
    settings: settings, saved: saved, congestion: congestion, photoFrames: photoFrames, photoBooth: photoBooth
  };
});
