/*
 * manners.js — 거친 말과 위험한 말을 신경망보다 먼저 살피는 규칙
 * ------------------------------------------------------------
 * 농담은 신경망이 배우지만, 여기 있는 말은 틀리면 안 되므로 규칙으로 정확히 찾는다.
 *   check(글) → { kind, clean, masked, rest, found }
 *     kind   care(힘들다는 말) · help(괴롭힘) · danger(위협) · sexual · hate · family · adult · swear · null
 *     masked 화면에 보여 줄 글 (거친 말은 ○ 로 가림)
 *     rest   거친 말을 뺀 나머지. "ㅅㅂ 화장실 어디야"에서 진짜 질문만 남긴다.
 * 멀쩡한 말을 잘못 잡지 않는 것이 더 중요하다. ("몇 시 발표", "뭐 보지", "새끼손가락", "쓰레기통")
 * 규칙을 고치면 node tests/manners.js 로 꼭 확인할 것.
 */
(function (root) {
  'use strict';
  // ---------- 영어 자판으로 친 한글 되돌리기 (예: fhqht cnrrn djeldi → 로봇 축구 어디야) ----------
  var KEY = { r: 'ㄱ', R: 'ㄲ', s: 'ㄴ', e: 'ㄷ', E: 'ㄸ', f: 'ㄹ', a: 'ㅁ', q: 'ㅂ', Q: 'ㅃ', t: 'ㅅ', T: 'ㅆ', d: 'ㅇ', w: 'ㅈ', W: 'ㅉ', c: 'ㅊ', z: 'ㅋ', x: 'ㅌ', v: 'ㅍ', g: 'ㅎ',
    k: 'ㅏ', o: 'ㅐ', i: 'ㅑ', O: 'ㅒ', j: 'ㅓ', p: 'ㅔ', u: 'ㅕ', P: 'ㅖ', h: 'ㅗ', y: 'ㅛ', n: 'ㅜ', b: 'ㅠ', m: 'ㅡ', l: 'ㅣ' };
  var CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ', JUNG = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ', JONG = ' ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ';
  var V2 = { 'ㅗㅏ': 'ㅘ', 'ㅗㅐ': 'ㅙ', 'ㅗㅣ': 'ㅚ', 'ㅜㅓ': 'ㅝ', 'ㅜㅔ': 'ㅞ', 'ㅜㅣ': 'ㅟ', 'ㅡㅣ': 'ㅢ' }, C2 = { 'ㄱㅅ': 'ㄳ', 'ㄴㅈ': 'ㄵ', 'ㄴㅎ': 'ㄶ', 'ㄹㄱ': 'ㄺ', 'ㄹㅁ': 'ㄻ', 'ㄹㅂ': 'ㄼ', 'ㄹㅅ': 'ㄽ', 'ㄹㅌ': 'ㄾ', 'ㄹㅍ': 'ㄿ', 'ㄹㅎ': 'ㅀ', 'ㅂㅅ': 'ㅄ' };
  var ENGLISH = /\b(?:fuck|shit|bitch|wtf|stfu|sex|porn|the|you|is|are|what|where|when|how|can|do|hi|hello|help|yes|no|ok|please|thank|thanks|game|robot|booth|photo|toilet|exit|map|team|food|web|app|ai|iot|pc|qr|wifi|korea|english|work|snack|snacks)\b/i;   // 영어로 쓴 말은 그대로 둔다
  function vowel(c) { return JUNG.indexOf(c) !== -1 && c !== undefined; }
  function toHangul(word) {
    var j = word.split('').map(function (c) { return KEY[c] || KEY[c.toLowerCase()] || c; }), out = '', i = 0, stray = 0;
    while (i < j.length) {
      var c = j[i];
      if (CHO.indexOf(c) !== -1 && vowel(j[i + 1])) {
        var m = j[i + 1], t = ''; i += 2;
        if (V2[m + j[i]]) { m = V2[m + j[i]]; i++; }
        if (j[i] !== undefined && JONG.indexOf(j[i]) > 0 && !vowel(j[i + 1])) { t = j[i]; i++; if (j[i] !== undefined && C2[t + j[i]] && !vowel(j[i + 1])) { t = C2[t + j[i]]; i++; } }
        out += String.fromCharCode(0xAC00 + (CHO.indexOf(c) * 21 + JUNG.indexOf(m)) * 28 + (t ? JONG.indexOf(t) : 0));
      } else { out += c; if (/[ㄱ-ㅣ]/.test(c)) stray++; i++; }
    }
    return { text: out, stray: stray };
  }
  // 한글이 하나도 없고, 바꿨을 때 온전한 글자로만 이루어질 때만 바꾼다
  function fixKeyboard(text) {
    if (/[가-힣ㄱ-ㅣ]/.test(text) || !/[a-z]{3,}/i.test(text) || ENGLISH.test(text)) return null;
    var stray = 0, full = 0, out = text.split(/(\s+)/).map(function (w) { if (!/[a-z]/i.test(w)) return w; var r = toHangul(w); stray += r.stray; full += (r.text.match(/[가-힣]/g) || []).length; return r.text; }).join('');
    return full >= 2 && !stray ? out : null;
  }

  // ---------- 찾을 말 ----------
  // N: 글자 사이에 끼워 넣는 숫자·기호 (시1발, 병.신)
  var N = '[0-9.,\\-_~!@#$%^&*/|:;]{0,3}';
  function re(s) { return new RegExp(s.replace(/·/g, N), 'gi'); }
  var RULES = [
    // 힘들다는 말: 장난처럼 보여도 가볍게 넘기지 않는다
    ['care', re('자살(?!골)|자해(?!지|야)|(?:죽고|디지고|뒤지고)\\s?(?:싶|십|시퍼|싶퍼)(?!냐|니|어\\s?환장)|죽을까|죽을래(?!\\?)|(?:살기|살아가기)\\s?싫|살고\\s?싶지\\s?않|사라지고\\s?싶|없어지고\\s?싶|뛰어\\s?내리|목\\s?매달|유서\\s?쓰|왜\\s?사는지\\s?모르')],
    // 괴롭힘
    ['help', re('왕따|학폭|학교\\s?폭력|괴롭[히힘혀]|따돌[리림려]|(?:때렸|때려서)|(?:한테|에게)\\s?맞|맞고\\s?(?:살|있어)|협박\\s?(?:당|받)|돈\\s?뺏|삥\\s?뜯|성폭행|성추행|성폭력|몰카')],
    // 남을 해치겠다는 말
    ['danger', re('폭탄\\s?(?:설치|터뜨|터트|있)|폭발물|테러|칼부림|불\\s?지르|불\\s?질러|방화|죽여\\s?버|죽인다|죽일\\s?(?:거|꺼|게|놈)|쏴\\s?죽|살인|납치')],
    ['sexual', re('섹·스|쎅·스|섹·쓰|색스하|쎄쓰|야·동|야·짤|포르노|\\bporn\\w*|\\bsex\\w*|자위(?!대)|딸딸이|딸치|콘돔|몸매|벗어\\s?(?:봐|라|줘)|알몸|누드|19금|야한|야해|꼬추|잠지|(?:보지|자지)(?:빨|털|년|새|냄)|정액|사정해|후장|애널|따먹|강간|원나잇|창녀|창년|매춘|젖(?!었|은|어|지|소|병)|유두|찌찌|가슴\\s?(?:만|커|사이즈|보여|크)')],
    // 사람을 깎아내리는 말
    ['hate', re('장애(?:냐|놈|년|새끼|임\\?)|(?:너|니|이)\\s?장애(?!인)|한남충|김치녀|된장녀|맘충|틀딱|급식충|짱깨|짱개|쪽바리|깜둥이|똥꼬충|게이새|게이냐|레즈냐|정신병자|저능아|찐따|왕찌질')],
    ['family', re('[니느너][가-힣]?\\s?(?:애미|에미|애비|에비)|니미(?:럴|시)|느금·?마?|느검|느그\\s?(?:엄|아|애|에)|(?:니|네|너네|너희|너)\\s?(?:엄마|엄빠|아빠)(?!\\s?(?:랑|와|도|한테|께))|엠창|(?:애미|에미|애비|엄마|부모)\\s?(?:없냐|없지|없네|없음|뒤)|패드립')],
    ['adult', re('담배|전담|마약(?!\\s?김밥)|대마초|(?:^|\\s)술\\s?(?:마시|먹|사|한\\s?잔|줘|있|팔)|소주|바카라|도박|토토\\s?(?:사이트|하|추천)')],
    // 욕. 앞 글자 조건은 "다시 발표", "몇 시 발표"를 욕으로 잡지 않기 위한 것
    ['swear', re('(?:^|[^가-힣0-9]|[아와야개오이앗엌])(?:시|씨|씌|쉬|쓰|슈)·\\s?(?:발|팔|빨|펄|벌|바랄|부럴|부랄|불|벨)(?!표|점|역|생|견|행|전|명|음|걸|로|송|리|자|에|장|이|레|꿈|목|티|림)')],
    ['swear', re('(?:^|\\s|[아오와])(?:씨|시|쉬)바+[ㄹ라류알]?(?=\\s|$|[!?.~ㅋㅎㅠㅜ])|[ㅅㅆ]·[ㅂ8](?!ㅏ)|ㅆ발|ㅅ발|씨ㅂ|시ㅂ|18\\s?(?:놈|년|새)|[십씹](?:새|쌔|년|놈|덕|노잼|창|할|덩|팔놈)|씹$')],
    ['swear', re('병·신(?!고|년|체|청)|븅·신|빙신|벵신|삥신|등신|ㅂ·ㅅ|ㅄ|또라이|돌아이|돌아버린놈|미친\\s?(?:놈|년|새|자식|넘|ㄴ)|ㅁㅊ\\s?(?:놈|년|ㄴ|새)|ㅁㅊ')],
    ['swear', re('(?:개|씨|십|쥐)·\\s?(?:새·?[끼키]|쌔·?끼|세끼|섀끼|색끼|색기|쉐끼)|(?:이|저|그|야|이런|저런)?\\s?(?:새·끼|새키|쉐끼|쌔끼|ㅅㄲ|ㄱㅅㄲ)(?!\\s?(?:손|발|고양|강아|여우|사자|오리|돼지|곰|치))|개자식|개년|개놈|썅|쌍[놈년]|호로')],
    ['swear', re('지·랄|ㅈ·ㄹ|염병|엿\\s?(?:먹|이나)|좆|좃|졷|조까|좇|ㅈ(?:같|까|밥|망|나)|닥쳐|닥치|ㄷㅊ|뒈져|뒈지|빡대가리|돌대가리|대가리\\s?(?:박|깨|텅)|아가리|ㅗ+(?=\\s|$)')],
    ['swear', re('\\bf[u*]?c?k\\w*|\\bfuck\\w*|\\bshit\\w*|\\bbitch\\w*|\\basshole|\\bstfu|\\bwtf')],
    ['mild', re('존나게?|존내|ㅈㄴ게?|졸라(?!맨)게?|(?:개|존)빡[쳐친]')]
  ];
  // 글 전체가 이 말뿐일 때만 욕으로 본다 ("이제 뭐 보지", "불이 꺼져 있어"는 괜찮다)
  var WHOLE = [['sexual', /^(?:보지|자지|고추|섹|섹1스)$/], ['swear', /^(?:야|너|넌|좀|걍|그냥|제발|빨리|나가|나가서|당장)*(?:꺼져|꺼지|뒤져|뒤지|디져|죽어)(?:라|버려|줘|셈|요)?$/], ['swear', /^(?:18|씹|십팔|시팔|c8|씨8|ㅅ1ㅂ)$/]];
  var ORDER = ['care', 'help', 'danger', 'sexual', 'hate', 'family', 'adult', 'swear', 'mild'];
  // 잘못 잡기 쉬운 말. 찾기 전에 잠시 가려 둔다.
  var SAFE = /고양이\s?새끼|강아지\s?새끼|여우\s?새끼|씨발라|시발점|시발역|쓰레기\s?통|병신년|애자일|미니미|조나단|아저씨|씨앗|날씨/g;

  function check(input) {
    var fixed = fixKeyboard(String(input || '')), text = (fixed !== null ? fixed : String(input || '')).normalize('NFC'), hold = text.replace(SAFE, function (m) { return m.replace(/[^\s]/g, '〓'); });
    var marks = [], kinds = {}, bare = hold.replace(/[^가-힣ㄱ-ㅣa-z0-9]/gi, '');
    RULES.forEach(function (r) {
      var m; r[1].lastIndex = 0;
      while ((m = r[1].exec(hold))) {
        if (!m[0]) { r[1].lastIndex++; continue; }
        var lead = m[0].match(/^[^가-힣ㄱ-ㅣa-z0-9]*/i)[0].length;
        marks.push([m.index + lead, m.index + m[0].length, r[0]]); kinds[r[0]] = 1;
      }
    });
    WHOLE.forEach(function (w) { if (w[1].test(bare)) { marks.push([0, text.length, w[0]]); kinds[w[0]] = 1; } });
    var kind = ORDER.filter(function (k) { return kinds[k]; })[0] || null;
    // 힘들다는 말, 괴롭힘은 가리지 않는다. 부끄러운 말이 아니다.
    var hide = marks.filter(function (m) { return ['care', 'help', 'danger', 'adult'].indexOf(m[2]) === -1; }), chars = text.split(''), keep = text.split('');
    hide.forEach(function (m) { for (var i = m[0]; i < m[1]; i++) { if (/\S/.test(chars[i])) chars[i] = '○'; keep[i] = ' '; } });
    // 욕 뒤에 붙은 말끝("시발아", "병신들아")도 진짜 질문이 아니므로 뺀다
    var rest = keep.join('').replace(/^\s*(?:아|야|놈|놈아|년|년아|들아|들|같은|같네|이|임|임마|련아|련|ㅋ+|ㅎ+|아+)(?=\s|$)/, ' ').replace(/\s+/g, ' ').trim();
    return { kind: kind === 'mild' ? null : kind, mild: !!kinds.mild || !!kinds.swear, clean: text, typed: fixed !== null, masked: fixed !== null && !hide.length ? String(input) : chars.join(''), rest: hide.length ? rest : text, found: marks };
  }
  function mask(text) { return check(text).masked; }

  var api = { check: check, mask: mask, fixKeyboard: fixKeyboard };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CODEON_MANNERS = api;
})(typeof self !== 'undefined' ? self : this);
