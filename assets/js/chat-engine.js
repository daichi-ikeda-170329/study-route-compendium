/**
 * 「ルート相談」チャットの受け答え（画面を持たない純粋な部分）。
 *
 *   RTChatEngine.respond(kb, state, input) → { state, messages, choices, need? }
 *
 *   kb     assets/generated/chat-kb.json（build/generate-chat-kb.mjs）。
 *          kb.ext['books:<科目>'] / kb.ext['unis:<科目>'] に、要るときだけ読んだ
 *          assets/generated/subjects/<科目>.{books,unis}.json を足す
 *   state  前の応答が返した state（最初は null）
 *   input  { choice: '<値>' }（ボタン）か { text: '<入力>' }（自由入力）
 *
 * `need` が返ったら、画面側はそのデータを読んで kb.ext に足し、**同じ state と input で
 * もう一度呼ぶ**。エンジンは通信しない（Node のテストからそのまま呼べる）。
 *
 * ## 決まり
 *
 * - **AI ではない。** 答えはすべて kb の中身から組み立てる。kb に無い数字・評価・合否を言わない
 * - 分からない入力には分からないと言い、検索ページと選択肢を出す（それらしく作らない）
 * - messages[].html は、このファイルの esc() を通した文字列だけで組む
 * - state は sessionStorage に入る（assets/js/chat.js）。**JSON にできる値だけを持つ**
 */
(function (global) {
  'use strict';

  var ORIGIN = 'https://route-taizen.com';
  var LEVELS = [
    { v: 0, b: 'ゼロ〜教科書レベル', s: '基礎の文法・公式・用語にまだ不安がある' },
    { v: 1, b: '入試基礎は完成', s: '基礎の問題集を一通り終え、基本問題は解ける' },
    { v: 2, b: '入試標準まで完成', s: '標準レベルの問題集まで一通り終えた' },
  ];
  var TIMES = [
    { v: 'long', b: '高1・高2（1年以上ある）', s: '網羅型の本にじっくり取り組める' },
    { v: 'mid', b: '高3の春〜夏', s: '網羅と効率のバランスを取る' },
    { v: 'short', b: '高3の秋以降・時間が少ない', s: '精選型で最短距離を取る' },
  ];
  var POLICY_LABEL = { omni: '王道網羅型', quick: '時短・精選型' };
  var LVL_LABEL = ['導入', '基礎', '標準', '応用', '過去問'];

  /* 科目・分野を表す言葉。分野はルートのトラックキーへ寄せる */
  var SUBJECT_WORDS = [
    ['english', 'english', ['英語', '英単語', '英文法', '長文', '英作文', 'リスニング', 'えいご']],
    ['japanese', 'gendai', ['現代文', 'げんだいぶん']],
    ['japanese', 'kobun', ['古文', 'こぶん', '古典文法']],
    ['japanese', 'kanbun', ['漢文', 'かんぶん']],
    ['japanese', '', ['国語', 'こくご']],
    ['math', '', ['数学', 'すうがく', '数iii', '数3', '数ia', '数iib', '数c']],
    ['science', 'butsuri', ['物理', 'ぶつり']],
    ['science', 'kagaku', ['化学', 'かがく']],
    ['science', 'seibutsu', ['生物', 'せいぶつ']],
    ['science', 'chigaku', ['地学', 'ちがく']],
    ['science', '', ['理科', 'りか']],
    ['social', 'nihonshi', ['日本史', 'にほんし']],
    ['social', 'sekaishi', ['世界史', 'せかいし']],
    ['social', 'chiri', ['地理', 'ちり']],
    ['social', 'kokyo', ['公共']],
    ['social', 'seikei', ['政経', '政治経済']],
    ['social', 'rinri', ['倫理']],
    ['social', '', ['社会', '地歴', '公民']],
    ['joho', '', ['情報', 'じょうほう', 'プログラミング']],
    ['shoron', '', ['小論文', 'しょうろんぶん', '志望理由']],
  ];
  /* 志望レベルを表す言葉（大学名で引けないときに使う） */
  var TIER_WORDS = [
    ['kyote', ['共通テスト', '共テ', 'センター']],
    ['nikkoma', ['日東駒専', '産近甲龍', 'にっとうこません']],
    ['march', ['march', 'まーち', '関関同立', 'かんかんどうりつ']],
    ['chikoku', ['地方国公立', '地方国立', '地方大']],
    ['sokei', ['早慶', 'そうけい']],
    ['kyutei', ['旧帝', 'きゅうてい']],
    ['top', ['東大京大', '最難関']],
    ['med', ['国公立医', '医学部']],
    ['shiritsui', ['私立医', '私大医']],
  ];
  /* よくある質問を引く言葉（kb.faq の並び順に対応。index.html の並びが変わったらテストが落ちる） */
  var FAQ_WORDS = [
    ['無料', 'お金', '料金', '有料', '登録', '会員', 'ログイン'],
    ['新課程', '旧課程', '課程'],
    ['順番', '飛ば', '並行', 'この順'],
    ['根拠', '基準', '誰が', 'どうやって決め', '信頼', '本当'],
    ['載っていない', 'のっていない', '無い本', 'ない本', '収録'],
    ['何冊', 'なんさつ', '冊数', '買い揃え', 'まとめ買い'],
    ['スマホ', 'スマートフォン', 'アプリ', 'タブレット', 'iphone', 'android'],
  ];
  var COMPARE_WORDS = ['どっち', 'どちら', '比較', '比べ', 'くらべ', 'vs', '違い', 'ちがい'];
  var HOURS_WORDS = ['何時間', '勉強時間', '学習時間', 'どれくらいかか', 'どのくらいかか', '間に合'];

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /** assets/js/search.js の normalize() と同じ形にそろえ、全角の「？」「！」も落とす */
  function norm(s) {
    return String(s == null ? '' : s)
      .replace(/[Ａ-Ｚａ-ｚ０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
      .toLowerCase()
      .replace(/[ァ-ヶ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x60); })
      .replace(/[\s　!-\/:-@\[-`{-~、。・「」『』（）〈〉【】〜ー―－‐？！]/g, '');
  }

  /* ---------- kb の下ごしらえ（1 回だけ） ---------- */

  function prep(kb) {
    if (kb._p) return kb._p;
    var p = { sub: {}, bookKeys: [], uniKeys: [], route: {} };
    kb.subjects.forEach(function (s, i) { p.sub[s.id] = i; });
    kb.books.forEach(function (b, i) {
      var keys = [norm(b[2])];
      String(b[10] || '').split(/\s+/).forEach(function (a) { var k = norm(a); if (k.length >= 2) keys.push(k); });
      p.bookKeys[i] = keys;
    });
    kb.unis.forEach(function (u, i) {
      var keys = [norm(u[0]), norm(String(u[0]).replace(/大学$/, '大')), norm(String(u[0]).replace(/大学$/, ''))];
      String(u[1] || '').split(/\s+/).forEach(function (a) { var k = norm(a); if (k.length >= 2) keys.push(k); });
      p.uniKeys[i] = keys.filter(function (k) { return k.length >= 2; });
    });
    /* 本 → それを含むルート（「この本はどのルートに入っている？」に答える） */
    kb.subjects.forEach(function (s, si) {
      (s.tiers || []).forEach(function (t) {
        var r = s.routes[t.id] || {};
        Object.keys(r).forEach(function (tr) {
          ['omni', 'quick'].forEach(function (pol) {
            r[tr][pol].forEach(function (st, k) {
              var key = st[0];
              (p.route[key] = p.route[key] || []).push({ si: si, tier: t.id, track: tr, pol: pol, pos: k + 1, role: st[1] });
            });
          });
        });
      });
    });
    Object.defineProperty(kb, '_p', { value: p, enumerable: false });
    return p;
  }

  /* ---------- 文字列の照合 ---------- */

  /** 2 つの文字列で共通する一番長い部分文字列の長さ */
  function lcs(a, b) {
    if (!a || !b) return 0;
    var best = 0, prev = new Array(b.length + 1).fill(0);
    for (var i = 1; i <= a.length; i++) {
      var cur = [0];
      for (var j = 1; j <= b.length; j++) {
        var v = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? prev[j - 1] + 1 : 0;
        cur[j] = v;
        if (v > best) best = v;
      }
      prev = cur;
    }
    return best;
  }

  /**
   * 入力に出てくる本を探す。書名かあだ名が丸ごと入っていれば最優先、
   * 次に「書名の大部分（半分以上・4 文字以上）が入力に出てくる」もの。
   * 返り値は良い順の [{i, score, key}]
   */
  function findBooks(kb, q, onlySi) {
    var p = prep(kb);
    var out = [];
    if (q.length < 2) return out;
    for (var i = 0; i < kb.books.length; i++) {
      if (onlySi != null && kb.books[i][0] !== onlySi) continue;
      var keys = p.bookKeys[i], best = 0, bk = '';
      for (var k = 0; k < keys.length; k++) {
        var key = keys[k];
        var sc = 0;
        if (q.indexOf(key) >= 0) sc = 100 + key.length;
        else if (key.indexOf(q) >= 0 && q.length >= 3) sc = 60 + q.length * 2 - (key.length - q.length) * 0.3;
        else {
          var L = lcs(q, key);
          if (L >= 4 && L / key.length >= 0.5) sc = 20 + L * 2 + (L / key.length) * 10;
        }
        if (sc > best) { best = sc; bk = key; }
      }
      if (best) out.push({ i: i, score: best, key: bk });
    }
    out.sort(function (a, b) { return b.score - a.score || kb.books[a.i][2].length - kb.books[b.i][2].length; });
    return out;
  }

  function findUni(kb, q) {
    var p = prep(kb), best = -1, bl = 0;
    for (var i = 0; i < kb.unis.length; i++) {
      p.uniKeys[i].forEach(function (k) {
        if (k.length > bl && q.indexOf(k) >= 0) { best = i; bl = k.length; }
      });
    }
    return best;
  }

  function findWord(list, q) {
    var hit = null, hl = 0;
    list.forEach(function (row) {
      row[row.length - 1].forEach(function (w) {
        var n = norm(w);
        if (n.length > hl && q.indexOf(n) >= 0) { hit = row; hl = n.length; }
      });
    });
    return hit;
  }

  function has(q, words) {
    return words.some(function (w) { return q.indexOf(norm(w)) >= 0; });
  }

  /* ---------- 表示の部品 ---------- */

  function bookUrl(kb, i) { var b = kb.books[i]; return '/' + kb.subjects[b[0]].id + '/books/' + b[1] + '/'; }
  function bookLink(kb, i) { return '<a href="' + bookUrl(kb, i) + '">' + esc(kb.books[i][2]) + '</a>'; }
  function stageLabel(kb, i) { var b = kb.books[i]; return (kb.subjects[b[0]].stages || {})[b[4]] || ''; }
  function tierOf(s, id) { for (var i = 0; i < s.tiers.length; i++) if (s.tiers[i].id === id) return s.tiers[i]; return null; }
  function tracksOf(s, tier) { return Object.keys(s.routes[tier] || {}); }

  function bookFacts(kb, i) {
    var b = kb.books[i], parts = [];
    if (b[3]) parts.push(esc(b[3]) + (b[9] ? '・' + b[9] + '年' : ''));
    var st = stageLabel(kb, i);
    if (st) parts.push('段階: ' + esc(st));
    if (b[5] != null) parts.push('難易度 ' + b[5] + '/10');
    if (b[6]) parts.push('到達目安 ' + esc(b[6]));
    if (b[7] != null) parts.push('想定 約' + b[7] + '時間');
    return parts.join('　');
  }

  function bookCard(kb, i, lead) {
    var b = kb.books[i];
    return '<div class="rc-card">' + (lead ? '<div class="rc-card__lead">' + esc(lead) + '</div>' : '') +
      '<div class="rc-card__t">' + bookLink(kb, i) + '</div>' +
      '<div class="rc-card__m">' + esc(kb.subjects[b[0]].ja) + (b[11] ? '・' + esc(b[11]) : '') + '　' + bookFacts(kb, i) + '</div>' +
      (b[8] ? '<div class="rc-card__f">向いている人: ' + esc(b[8]) + '</div>' : '') + '</div>';
  }

  function msg(html) { return { html: html }; }
  function text(t) { return { html: esc(t) }; }

  function subjectChoices(kb) {
    return kb.subjects.map(function (s) { return { label: s.ja, value: 's:' + s.id }; });
  }
  function baseChoices(state) {
    var c = [];
    if (state.summary && state.summary.length) c.push({ label: 'まとめを見る', value: 'act:summary' });
    c.push({ label: '別の科目を相談', value: 'act:subjects' });
    c.push({ label: 'よくある質問', value: 'act:faq' });
    return c;
  }

  function fresh() {
    return { v: 1, step: 'subject', s: null, tier: null, uni: null, track: null, level: null, time: null, hint: null, summary: [] };
  }

  /* ---------- 選択式の流れ ---------- */

  function askSubject(kb, st, lead) {
    st.step = 'subject';
    return {
      messages: [text(lead || 'どの科目について相談しますか？ 下から選ぶか、参考書の名前・大学名・質問をそのまま入力してください。')],
      choices: subjectChoices(kb).concat([{ label: 'よくある質問', value: 'act:faq' }]),
    };
  }

  function chooseSubject(kb, st, sid) {
    var si = prep(kb).sub[sid];
    if (si == null) return askSubject(kb, st);
    var s = kb.subjects[si];
    var hint = st.hint; st.hint = null;
    st.s = sid; st.tier = null; st.track = hint && hint.s === sid ? hint.track || null : null; st.level = null; st.time = null;
    if (!s.tiers.length) return noRouteSubject(kb, st, si);
    if (st.uni != null && kb.unis[st.uni] && kb.unis[st.uni][4][si] && kb.unis[st.uni][4][si][0] && tierOf(s, kb.unis[st.uni][4][si][0])) {
      return chooseTier(kb, st, kb.unis[st.uni][4][si][0], '志望校の' + kb.unis[st.uni][0] + 'に合わせて、' + s.ja + 'は「' + tierOf(s, kb.unis[st.uni][4][si][0]).name + '」のルートで考えます。');
    }
    if (hint && hint.tier && tierOf(s, hint.tier)) return chooseTier(kb, st, hint.tier);
    st.step = 'goal';
    return {
      messages: [text(s.ja + 'ですね。志望校はどのレベルですか？ 大学名がはっきりしていれば、そのまま入力してください（例: 明治、阪大）。')],
      choices: s.tiers.map(function (t) { return { label: t.name, sub: t.sub, value: 'tier:' + t.id }; })
        .concat([{ label: '大学名を入力する', value: 'act:uni' }]),
    };
  }

  function noRouteSubject(kb, st, si) {
    var s = kb.subjects[si];
    st.step = 'free';
    var byStage = {};
    kb.books.forEach(function (b, i) { if (b[0] === si) (byStage[b[4]] = byStage[b[4]] || []).push(i); });
    var rows = Object.keys(s.stages).filter(function (k) { return byStage[k]; }).map(function (k) {
      var list = byStage[k].slice().sort(function (a, b) { return (kb.books[a][5] || 9) - (kb.books[b][5] || 9); }).slice(0, 2);
      return '<li><b>' + esc(s.stages[k]) + '</b>（' + byStage[k].length + '冊）: ' + list.map(function (i) { return bookLink(kb, i); }).join('、') + '</li>';
    });
    return {
      messages: [msg(esc(s.ja) + 'は志望レベル別のルートを用意していません。段階ごとに本を ' + s.count + ' 冊収録しています。各段階で難易度のやさしい本から 2 冊ずつ挙げます。' +
        '<ul class="rc-list">' + rows.join('') + '</ul><p><a href="/' + s.id + '/">' + esc(s.ja) + 'の参考書図鑑を開く</a></p>')],
      choices: baseChoices(st),
    };
  }

  function chooseTier(kb, st, tid, lead) {
    var s = kb.subjects[prep(kb).sub[st.s]];
    if (!tierOf(s, tid)) return chooseSubject(kb, st, st.s);
    st.tier = tid;
    var tr = tracksOf(s, tid);
    if (st.track && tr.indexOf(st.track) < 0) st.track = null;
    if (!st.track && tr.length === 1) st.track = tr[0];
    var msgs = lead ? [text(lead)] : [];
    if (!st.track) {
      st.step = 'track';
      var q = s.id === 'english' ? '二次試験（個別試験）の英語はどちらの形式ですか？' :
        s.id === 'math' ? '文系・理系のどちらですか？（数III・Cを使うかで変わります）' :
        s.id === 'japanese' ? 'まずどの分野から相談しますか？（あとで別の分野も出せます）' :
        '受験で使う科目はどれですか？（あとで別の科目も出せます）';
      msgs.push(text(q));
      return { messages: msgs, choices: tr.map(function (k) { return { label: s.labels[k].label, sub: s.labels[k].lead, value: 'trk:' + k }; }) };
    }
    return askLevel(kb, st, msgs);
  }

  function askLevel(kb, st, msgs) {
    st.step = 'level';
    (msgs = msgs || []).push(text('今の学力はどのくらいですか？ 「完璧にできる」レベルで正直に選ぶと、ルートの始まりが合います。'));
    return { messages: msgs, choices: LEVELS.map(function (l) { return { label: l.b, sub: l.s, value: 'lv:' + l.v }; }) };
  }

  function askTime(kb, st) {
    st.step = 'time';
    return {
      messages: [text('受験までの時間はどのくらいありますか？ 網羅型か精選型かを決めます。')],
      choices: TIMES.map(function (t) { return { label: t.b, sub: t.s, value: 'tm:' + t.v }; }),
    };
  }

  /** 科目トップの診断（assets/js/subject-*.js の renderQuizResult）と同じ決め方 */
  function policyOf(st) {
    if (st.time === 'long') return 'omni';
    if (st.time === 'short') return 'quick';
    if (st.tier === 'kyote' || st.tier === 'nikkoma') return 'quick';
    return st.level >= 1 ? 'omni' : 'quick';
  }

  function showRoute(kb, st) {
    var si = prep(kb).sub[st.s], s = kb.subjects[si], t = tierOf(s, st.tier);
    var r = s.routes[st.tier][st.track];
    var pol = policyOf(st);
    var seq = r[pol].length ? r[pol] : r.omni;
    var bound = [0, 2, 3][st.level] || 0;
    var todo = seq.filter(function (x) { return !(x[2] != null && x[2] < bound && x[2] < 4); });
    /* 今の学力がそのルートの終わり近くまで届いていると、全部飛ばして 0 冊になる。
       そのときは最後の 1 冊だけ残し、一つ上のレベルも勧める */
    var beyond = !todo.length && seq.length > 0;
    if (beyond) todo = seq.slice(-1);
    var skipped = seq.length - todo.length;
    var hours = 0, missing = 0, seen = {};
    todo.concat(r.para).concat(r.final).forEach(function (x) {
      if (seen[x[0]]) return; seen[x[0]] = 1;
      var h = kb.books[x[0]][7]; if (h == null) missing++; else hours += h;
    });
    var first = todo[0];
    var lab = s.labels[st.track];
    var head = s.ja + '・' + t.name + (tracksOf(s, st.tier).length > 1 ? '・' + lab.short : '') + '（' + POLICY_LABEL[pol] + '）';
    var uni = st.uni != null ? kb.unis[st.uni] : null;
    st.step = 'done';

    var html = '<p class="rc-h">' + esc(head) + '</p>';
    if (t.goal || t.hensachi) html += '<p class="rc-note">ゴール: ' + esc([t.goal, t.hensachi].filter(Boolean).join('／')) + '</p>';
    if (first) html += bookCard(kb, first[0], 'まず最初の 1 冊' + (first[1] ? '（' + first[1] + '）' : ''));
    html += '<ol class="rc-route">' + todo.map(function (x) {
      return '<li><span class="rc-route__r">' + esc((x[2] != null ? LVL_LABEL[x[2]] + '・' : '') + x[1]) + '</span>' + bookLink(kb, x[0]) +
        (x[3] ? '<span class="rc-route__n">' + esc(x[3]) + '</span>' : '') + '</li>';
    }).join('') + '</ol>';
    if (r.para.length) html += '<p class="rc-note"><b>並行して進める:</b> ' + r.para.map(function (x) { return bookLink(kb, x[0]); }).join('、') + '</p>';
    if (r.final.length) html += '<p class="rc-note"><b>最後の仕上げ:</b> ' + r.final.map(function (x) { return bookLink(kb, x[0]); }).join('、') + '</p>';
    if (beyond) html += '<p class="rc-note">今の学力なら、このレベルのルートの本はほぼ終えている段階です。最後の 1 冊と過去問で仕上げ、物足りなければ一つ上のレベルのルートも見てください。</p>';
    html += '<p class="rc-note">' + (skipped ? '今の学力に合わせて、最初の ' + skipped + ' 冊は飛ばしています。' : '') +
      '想定学習時間は合計で約 ' + hours + ' 時間（1 周分の目安で下限に近い数字です' + (missing ? '。時間の目安が無い本が ' + missing + ' 冊あり、その分は入っていません' : '') + '）。</p>';
    var links = [];
    if (s.routePages.indexOf(st.tier) >= 0) links.push('<a href="/' + s.id + '/routes/' + st.tier + '/">このレベルのルートを詳しく見る</a>');
    if (uni && uni[3]) links.push('<a href="/univ/' + uni[3] + '/">' + esc(uni[0]) + 'の参考書ルート</a>');
    links.push('<a href="/' + s.id + '/#quiz">' + esc(s.ja) + 'の診断で進み具合を確かめる</a>');
    html += '<p class="rc-links">' + links.join('') + '</p>';

    var item = {
      s: s.id, ja: s.ja, head: head, uni: uni ? uni[0] : null,
      first: first ? kb.books[first[0]][2] : null, firstUrl: first ? bookUrl(kb, first[0]) : null,
      books: todo.map(function (x) { return kb.books[x[0]][2]; }),
      hours: hours,
      url: s.routePages.indexOf(st.tier) >= 0 ? '/' + s.id + '/routes/' + st.tier + '/' : '/' + s.id + '/',
    };
    st.summary = (st.summary || []).filter(function (x) { return x.head !== item.head; }).concat([item]).slice(-8);

    var choices = [];
    if (first) choices.push({ label: '最初の 1 冊の強みと注意点', value: 'pros:' + first[0] });
    var others = tracksOf(s, st.tier).filter(function (k) { return k !== st.track; });
    if (others.length && (s.id === 'japanese' || s.id === 'science' || s.id === 'social')) {
      others.slice(0, 3).forEach(function (k) { choices.push({ label: s.labels[k].short + 'も出す', value: 'trk:' + k }); });
    }
    choices.push({ label: 'まとめを見る', value: 'act:summary' });
    choices.push({ label: '別の科目も相談', value: 'act:subjects' });
    return { messages: [msg(html), text('この結果は「まとめ」に入れました。ほかの科目も続けて相談すると、最後に 1 枚にまとめてコピーや LINE で送れます。')], choices: choices };
  }

  /* ---------- 自由入力 ---------- */

  function showBook(kb, st, i) {
    var p = prep(kb), b = kb.books[i], s = kb.subjects[b[0]];
    var on = (p.route[i] || []).filter(function (x) { return x.pol === 'omni'; });
    var html = bookCard(kb, i);
    if (on.length) {
      var names = {};
      on.forEach(function (x) { var t = tierOf(kb.subjects[x.si], x.tier); if (t) names[t.name] = 1; });
      html += '<p class="rc-note">' + esc(s.ja) + 'の「' + Object.keys(names).slice(0, 4).map(esc).join('」「') + '」' + (Object.keys(names).length > 4 ? 'など' : '') + 'のルートに入っています。</p>';
    } else {
      html += '<p class="rc-note">志望レベル別のルートには入っていませんが、同じ段階の本の 1 つとして収録しています。</p>';
    }
    st.step = 'free'; st.book = i;
    var choices = [
      { label: '強みと注意点', value: 'pros:' + i },
      { label: '同じ段階の別の本', value: 'alt:' + i },
    ];
    if (s.tiers.length) choices.push({ label: s.ja + 'のルートを相談', value: 's:' + s.id });
    return { messages: [msg(html)], choices: choices.concat(baseChoices(st).slice(-2)) };
  }

  function showPros(kb, st, i) {
    var b = kb.books[i], sid = kb.subjects[b[0]].id, key = 'books:' + sid;
    if (!kb.ext || !kb.ext[key]) return { need: [key] };
    var full = null;
    (kb.ext[key].books || []).some(function (x) { if (x.id === b[1]) { full = x; return true; } return false; });
    if (!full) return { messages: [text('この本の詳しい情報を読み込めませんでした。書籍ページをご覧ください。')], choices: baseChoices(st) };
    var li = function (a) { return (a || []).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join(''); };
    var html = '<p class="rc-h">' + bookLink(kb, i) + '</p>' + (full.desc ? '<p>' + esc(full.desc) + '</p>' : '') +
      (full.pros && full.pros.length ? '<p class="rc-note"><b>強み</b></p><ul class="rc-list">' + li(full.pros) + '</ul>' : '') +
      (full.cons && full.cons.length ? '<p class="rc-note"><b>注意点</b></p><ul class="rc-list">' + li(full.cons) + '</ul>' : '') +
      (full.hours ? '<p class="rc-note">進め方の目安: ' + esc(full.hours) + '</p>' : '');
    st.step = 'free'; st.book = i;
    return { messages: [msg(html)], choices: [{ label: '同じ段階の別の本', value: 'alt:' + i }].concat(baseChoices(st)) };
  }

  function showAlts(kb, st, i) {
    var b = kb.books[i];
    var list = [];
    kb.books.forEach(function (x, j) {
      if (j !== i && x[0] === b[0] && x[4] === b[4] && (!b[11] || x[11] === b[11])) list.push(j);
    });
    list.sort(function (a, c) {
      var da = Math.abs((kb.books[a][5] || 0) - (b[5] || 0)), dc = Math.abs((kb.books[c][5] || 0) - (b[5] || 0));
      return da - dc || (kb.books[c][9] || 0) - (kb.books[a][9] || 0);
    });
    list = list.slice(0, 4);
    st.step = 'free';
    if (!list.length) return { messages: [text('同じ段階の本はほかに収録していません。')], choices: baseChoices(st) };
    var html = '<p>' + bookLink(kb, i) + 'と同じ「' + esc(stageLabel(kb, i)) + '」の本を、難易度の近い順に挙げます。</p>' +
      list.map(function (j) { return bookCard(kb, j); }).join('');
    var choices = list.slice(0, 2).map(function (j) {
      return { label: kb.books[j][2] + 'と比べる', value: 'cmp:' + i + ':' + j };
    });
    return { messages: [msg(html)], choices: choices.concat(baseChoices(st)) };
  }

  function showCompare(kb, st, a, c) {
    var A = kb.books[a], C = kb.books[c];
    var row = function (label, f) { return '<tr><th>' + label + '</th><td>' + f(A, a) + '</td><td>' + f(C, c) + '</td></tr>'; };
    var html = '<p>2 冊を並べます。</p><div class="rc-tbl"><table><thead><tr><th></th><th>' + bookLink(kb, a) + '</th><th>' + bookLink(kb, c) + '</th></tr></thead><tbody>' +
      row('科目', function (b) { return esc(kb.subjects[b[0]].ja + (b[11] ? '・' + b[11] : '')); }) +
      row('段階', function (b, i) { return esc(stageLabel(kb, i) || '—'); }) +
      row('難易度', function (b) { return b[5] != null ? b[5] + '/10' : '—'; }) +
      row('到達目安', function (b) { return esc(b[6] || '—'); }) +
      row('想定時間', function (b) { return b[7] != null ? '約' + b[7] + '時間' : '—'; }) +
      row('向いている人', function (b) { return esc(b[8] || '—'); }) +
      '</tbody></table></div>';
    var diff = (A[5] != null && C[5] != null && A[5] !== C[5])
      ? (A[5] < C[5] ? A[2] : C[2]) + 'のほうがやさしい本です。基礎に不安があればそちらから始め、もう一方を次の段階に使う手もあります。'
      : '難易度は同じ帯です。どちらか 1 冊を選んで仕上げれば十分で、両方を買う必要はありません。「向いている人」が自分に近いほうを選んでください。';
    html += '<p class="rc-note">' + esc(diff) + '</p><p class="rc-links"><a href="/compare/?a=' + encodeURIComponent(kb.subjects[A[0]].id + ':' + A[1]) + '&amp;b=' + encodeURIComponent(kb.subjects[C[0]].id + ':' + C[1]) + '">比較ページで詳しく見る</a></p>';
    st.step = 'free';
    return { messages: [msg(html)], choices: [{ label: A[2] + 'の強みと注意点', value: 'pros:' + a }, { label: C[2] + 'の強みと注意点', value: 'pros:' + c }].concat(baseChoices(st).slice(-2)) };
  }

  function showUni(kb, st, ui, subjHint) {
    var u = kb.unis[ui];
    st.uni = ui;
    var rows = Object.keys(u[4]).map(function (k) {
      var s = kb.subjects[k], t = tierOf(s, u[4][k][0]);
      return t ? '<li><b>' + esc(s.ja) + '</b>: ' + esc(t.name) + 'のルート</li>' : '';
    }).join('');
    var html = '<p class="rc-h">' + esc(u[0]) + (u[2] ? '（' + esc(u[2]) + '）' : '') + '</p>' +
      (rows ? '<p class="rc-note">このサイトでは、科目ごとに次のレベルのルートを当てています。</p><ul class="rc-list">' + rows + '</ul>' : '') +
      (u[3] ? '<p class="rc-links"><a href="/univ/' + u[3] + '/">' + esc(u[0]) + 'の参考書ルートと出題の特徴</a></p>' : '') +
      '<p class="rc-note">出題科目・配点は年度で変わります。必ず大学の募集要項で確かめてください。</p>';
    if (subjHint && u[4][prep(kb).sub[subjHint.s]]) {
      st.hint = subjHint;
      var r = chooseSubject(kb, st, subjHint.s);
      r.messages.unshift(msg(html));
      return r;
    }
    st.step = 'free';
    var choices = Object.keys(u[4]).filter(function (k) { return kb.subjects[k].tiers.length && tierOf(kb.subjects[k], u[4][k][0]); })
      .map(function (k) { return { label: kb.subjects[k].ja + 'のルートを出す', value: 's:' + kb.subjects[k].id }; });
    return { messages: [msg(html), text('どの科目のルートを出しますか？')], choices: choices.concat([{ label: '最初から', value: 'act:restart' }]) };
  }

  function showFaq(kb, st, n) {
    st.step = 'free';
    if (n == null) {
      return {
        messages: [text('よくある質問です。知りたいものを選んでください。')],
        choices: kb.faq.map(function (f, i) { return { label: f[0].replace(/？$/, ''), value: 'faq:' + i }; }).concat([{ label: '科目の相談に戻る', value: 'act:subjects' }]),
      };
    }
    var f = kb.faq[n];
    if (!f) return showFaq(kb, st);
    return { messages: [msg('<p class="rc-h">' + esc(f[0]) + '</p><p>' + esc(f[1]) + '</p>')], choices: baseChoices(st) };
  }

  function showHours(kb, st) {
    st.step = 'free';
    return {
      messages: [msg('<p>各参考書の「想定時間」は、1 周分の目安です。復習の周回・過去問演習・学校の課題は入っていないので、<b>下限に近い数字</b>として読んでください。ルートを出すと、その並びの合計時間も出します。</p>' +
        '<p class="rc-links"><a href="/methodology/">想定時間の出し方（データの作り方）</a></p>')],
      choices: [{ label: '自分のルートの合計時間を出す', value: 'act:subjects' }].concat(baseChoices(st).slice(-1)),
    };
  }

  function showArticles(kb, st, q, si) {
    var scored = kb.articles.map(function (a, i) {
      var t = norm(a[0] + a[3]), sc = 0;
      for (var n = 2; n <= 4; n++) for (var k = 0; k + n <= q.length; k++) if (t.indexOf(q.substr(k, n)) >= 0) sc += n;
      if (si != null && a[2] === kb.subjects[si].id) sc += 4;
      return { i: i, sc: sc };
    }).filter(function (x) { return x.sc >= 8; }).sort(function (a, b) { return b.sc - a.sc; }).slice(0, 3);
    return scored.map(function (x) { return kb.articles[x.i]; });
  }

  function summary(kb, st) {
    var items = st.summary || [];
    st.step = 'free';
    if (!items.length) return { messages: [text('まだまとめに入ったルートはありません。科目を選んでルートを出すと、ここに入ります。')], choices: subjectChoices(kb) };
    var html = '<p class="rc-h">相談のまとめ</p>' + items.map(function (x) {
      return '<div class="rc-sum"><b>' + esc(x.head) + '</b>' + (x.uni ? '<span>志望校: ' + esc(x.uni) + '</span>' : '') +
        (x.first ? '<span>最初の 1 冊: <a href="' + x.firstUrl + '">' + esc(x.first) + '</a></span>' : '') +
        '<span>' + esc(x.books.join(' → ')) + '</span><span>想定 約' + x.hours + '時間・<a href="' + x.url + '">ルートの詳細</a></span></div>';
    }).join('');
    return { messages: [{ html: html, summary: summaryText(items) }], choices: [{ label: '別の科目も相談', value: 'act:subjects' }, { label: '最初からやり直す', value: 'act:restart' }] };
  }

  /** コピー・LINE で送る文面。URL は絶対にする（送った先で開けるように） */
  function summaryText(items) {
    var lines = ['【ルート大全で相談したまとめ】'];
    items.forEach(function (x) {
      lines.push('');
      lines.push('■ ' + x.head);
      if (x.uni) lines.push('志望校: ' + x.uni);
      if (x.first) lines.push('最初の1冊: ' + x.first);
      lines.push('ルート: ' + x.books.join(' → '));
      lines.push('想定 約' + x.hours + '時間（1周分の目安）');
      lines.push(ORIGIN + x.url);
    });
    return lines.join('\n');
  }

  function freeText(kb, st, raw) {
    var q = norm(raw);
    var p = prep(kb);
    if (!q) return askSubject(kb, st);

    /* 大学名を入力してもらっている途中 */
    if (st.step === 'uni' && st.s) {
      var ui0 = findUni(kb, q);
      var si0 = p.sub[st.s];
      if (ui0 >= 0 && kb.unis[ui0][4][si0]) {
        st.uni = ui0;
        return chooseSubject(kb, st, st.s);
      }
      if (ui0 >= 0) return { messages: [text(kb.unis[ui0][0] + 'は、' + kb.subjects[si0].ja + 'の大学別データに入っていません。近いレベルを選んでください。')], choices: kb.subjects[si0].tiers.map(function (t) { return { label: t.name, sub: t.sub, value: 'tier:' + t.id }; }) };
    }

    if (has(q, ['最初から', 'やり直', 'リセット'])) return route(kb, st, 'act:restart');
    if (has(q, ['まとめ'])) return summary(kb, st);

    var subj = findWord(SUBJECT_WORDS, q);
    var tierW = findWord(TIER_WORDS, q);
    var ui = findUni(kb, q);
    var books = findBooks(kb, q);
    var strong = books.filter(function (x) { return x.score >= 100; });

    /* 2 冊の比較: 「A と B どっち」 */
    if (has(q, COMPARE_WORDS) && books.length) {
      var a = books[0], rest = q.split(a.key).join('');
      var b2 = findBooks(kb, rest).filter(function (x) { return x.i !== a.i; })[0];
      if (b2) return showCompare(kb, st, a.i, b2.i);
    }
    if (strong.length >= 2 && strong[0].key.length + strong[1].key.length <= q.length && strong[1].key.indexOf(strong[0].key) < 0 && strong[0].key.indexOf(strong[1].key) < 0) {
      return showCompare(kb, st, strong[0].i, strong[1].i);
    }

    /* 大学名（科目も書いてあれば、その科目のルートまで進める） */
    if (ui >= 0 && !(strong.length && strong[0].key.length > p.uniKeys[ui][0].length)) {
      return showUni(kb, st, ui, subj ? { s: subj[0], track: subj[1] || null } : null);
    }

    /* 本の名前 */
    if (books.length && (books[0].score >= 100 || (books[0].score >= 40 && !subj))) {
      if (has(q, ['強み', '注意', '評判', 'レビュー', '詳しく', 'どんな'])) return showPros(kb, st, books[0].i);
      var top = books.filter(function (x) { return x.score >= books[0].score - 5; }).slice(0, 4);
      if (top.length > 1 && books[0].score < 100) {
        st.step = 'free';
        return { messages: [text('どの本のことですか？')], choices: top.map(function (x) { return { label: kb.books[x.i][2], sub: kb.subjects[kb.books[x.i][0]].ja, value: 'book:' + x.i }; }) };
      }
      return showBook(kb, st, books[0].i);
    }

    var faqRow = -1;
    FAQ_WORDS.forEach(function (ws, i) { if (faqRow < 0 && has(q, ws)) faqRow = i; });
    if (faqRow >= 0 && kb.faq[faqRow]) return showFaq(kb, st, faqRow);
    if (has(q, HOURS_WORDS) && !subj) return showHours(kb, st);

    /* 科目（＋レベル）だけ書いてある */
    if (subj) {
      st.uni = null;
      st.hint = { s: subj[0], track: subj[1] || null, tier: tierW ? tierW[0] : null };
      var arts = showArticles(kb, st, q, p.sub[subj[0]]);
      var r = chooseSubject(kb, st, subj[0]);
      if (arts.length && has(q, ['勉強法', 'やり方', '進め方', 'どうやって', 'コツ', '選び方', 'いつから'])) {
        r.messages.unshift(msg('<p>関係しそうな解説記事です。</p><ul class="rc-list">' + arts.map(function (a) { return '<li><a href="' + a[1] + '">' + esc(a[0]) + '</a></li>'; }).join('') + '</ul>'));
      }
      return r;
    }
    if (tierW) {
      st.hint = { s: null, track: null, tier: tierW[0] };
      return askSubject(kb, st, '目指すレベルは分かりました。どの科目のルートを出しますか？');
    }

    var arts2 = showArticles(kb, st, q, null);
    if (arts2.length) {
      st.step = 'free';
      return { messages: [msg('<p>関係しそうな解説記事です。</p><ul class="rc-list">' + arts2.map(function (a) { return '<li><a href="' + a[1] + '">' + esc(a[0]) + '</a></li>'; }).join('') + '</ul>')], choices: baseChoices(st) };
    }

    st.step = st.step === 'uni' ? 'uni' : 'free';
    return {
      messages: [msg('<p>すみません、「' + esc(raw) + '」に当てはまる参考書・大学・質問を見つけられませんでした。書名の一部（例: ネクステ、青チャート）や大学名（例: 明治、阪大）で聞き直すか、下から選んでください。</p>' +
        '<p class="rc-links"><a href="/search/?q=' + encodeURIComponent(raw) + '">サイト内で「' + esc(raw) + '」を検索する</a></p>')],
      choices: subjectChoices(kb).concat([{ label: 'よくある質問', value: 'act:faq' }]),
    };
  }

  /* ---------- 入口 ---------- */

  function route(kb, st, v) {
    var m = /^([a-z]+):(.*)$/.exec(v || '') || [];
    var k = m[1], a = m[2];
    switch (k) {
      case 's': st.uni = st.step === 'free' || st.step === 'subject' || st.step === 'done' ? st.uni : null; return chooseSubject(kb, st, a);
      case 'tier': return chooseTier(kb, st, a);
      case 'trk': {
        var s = kb.subjects[prep(kb).sub[st.s]];
        if (!s || !st.tier || !s.routes[st.tier][a]) return askSubject(kb, st);
        st.track = a;
        if (st.step === 'done' && st.level != null && st.time) return showRoute(kb, st);
        return askLevel(kb, st);
      }
      case 'lv': st.level = Math.max(0, Math.min(2, +a || 0));
        if (st.s && st.tier && !st.track) return chooseTier(kb, st, st.tier);
        return askTime(kb, st);
      case 'tm': st.time = /^(long|mid|short)$/.test(a) ? a : 'mid';
        if (st.s && st.tier && !st.track) return chooseTier(kb, st, st.tier);
        if (st.s && st.tier && st.level == null) return askLevel(kb, st);
        if (!st.s || !st.tier || !st.track) return askSubject(kb, st);
        return showRoute(kb, st);
      case 'book': return kb.books[+a] ? showBook(kb, st, +a) : askSubject(kb, st);
      case 'pros': return kb.books[+a] ? showPros(kb, st, +a) : askSubject(kb, st);
      case 'alt': return kb.books[+a] ? showAlts(kb, st, +a) : askSubject(kb, st);
      case 'cmp': { var ab = a.split(':'); return kb.books[+ab[0]] && kb.books[+ab[1]] ? showCompare(kb, st, +ab[0], +ab[1]) : askSubject(kb, st); }
      case 'faq': return showFaq(kb, st, +a);
      case 'act':
        if (a === 'faq') return showFaq(kb, st);
        if (a === 'summary') return summary(kb, st);
        if (a === 'uni') {
          st.step = 'uni';
          return { messages: [text('大学名を入力してください（例: 明治、阪大、早稲田）。')], choices: [{ label: 'レベルから選ぶ', value: 's:' + st.s }] };
        }
        if (a === 'restart') { Object.keys(st).forEach(function (x) { delete st[x]; }); var f = fresh(); Object.keys(f).forEach(function (x) { st[x] = f[x]; }); return askSubject(kb, st, '最初からやり直します。どの科目について相談しますか？'); }
        st.uni = null; st.hint = null;
        return askSubject(kb, st);
      default: return askSubject(kb, st);
    }
  }

  function respond(kb, state, input) {
    var st = state && state.v === 1 ? JSON.parse(JSON.stringify(state)) : fresh();
    var out;
    if (!input || (input.choice == null && input.text == null)) {
      out = askSubject(kb, st, 'こんにちは。ルート大全の相談窓口です。科目・志望校・今の学力・残り時間を順に聞いて、あなたに合う参考書ルートと最初の 1 冊を出します。参考書の名前や大学名、「〇〇と△△どっち？」のような質問をそのまま入力しても答えます。');
    } else if (input.choice != null) {
      out = route(kb, st, String(input.choice));
    } else {
      out = freeText(kb, st, String(input.text).slice(0, 200));
    }
    if (out.need) return { state: state, need: out.need, messages: [], choices: [] };
    return { state: st, messages: out.messages || [], choices: out.choices || [] };
  }

  var api = { respond: respond, norm: norm, esc: esc, findBooks: findBooks, findUni: findUni, summaryText: summaryText, policyOf: policyOf };
  global.RTChatEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
