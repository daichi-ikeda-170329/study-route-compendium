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
 *   （ペースの計算は、想定時間を入力された時間で割るだけ）
 * - 分からない入力には分からないと言い、検索ページと選択肢を出す（それらしく作らない）
 * - messages[].html は、このファイルの esc() を通した文字列だけで組む
 * - state は sessionStorage に入る（assets/js/chat.js）。**JSON にできる値だけを持つ**
 *
 * ## 自由入力の読み方（freeText）
 *
 * 1 文から「科目・分野・志望レベル・大学・本・段階（単語帳・文法…）・今の学力（偏差値など）・
 * 残り時間（高2・あと3か月など）・1 日の勉強時間」を拾い（readText）、拾えたものは
 * 聞き直さずに使う。何を読み取ったかは答えの中で必ず見せ、選び直すボタンも出す。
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
  var TIME_LABEL = { long: '1年以上ある', mid: '高3の春〜夏くらい', short: '時間が少ない（高3の秋以降）' };
  var POLICY_LABEL = { omni: '王道網羅型', quick: '時短・精選型' };
  var LVL_LABEL = ['導入', '基礎', '標準', '応用', '過去問'];

  /* 科目・分野を表す言葉。分野はルートのトラックキーへ寄せる */
  var SUBJECT_WORDS = [
    ['english', '', ['英語', '英単語', '英文法', '英文解釈', '長文読解', '英語長文', '英作文', 'リスニング', 'えいご', '英熟語', '英検']],
    ['japanese', 'gendai', ['現代文', 'げんだいぶん', '現文', '評論']],
    ['japanese', 'kobun', ['古文', 'こぶん', '古典文法', '古文単語', '古典']],
    ['japanese', 'kanbun', ['漢文', 'かんぶん', '句法', '句形']],
    ['japanese', '', ['国語', 'こくご']],
    ['math', 'ri', ['数iii', '数3', '数学iii', '数学3', '理系数学']],
    ['math', 'bun', ['文系数学']],
    ['math', '', ['数学', 'すうがく', '数ia', '数iia', '数iib', '数iibc', '数1a', '数2b', '数c', '数a', '数b', '算数']],
    ['science', 'basic:butsuri', ['物理基礎']],
    ['science', 'basic:kagaku', ['化学基礎']],
    ['science', 'basic:seibutsu', ['生物基礎']],
    ['science', 'basic:chigaku', ['地学基礎']],
    ['science', 'butsuri', ['物理', 'ぶつり', '力学', '電磁気']],
    ['science', 'kagaku', ['化学', 'かがく', '有機化学', '無機化学', '理論化学']],
    ['science', 'seibutsu', ['生物', 'せいぶつ']],
    ['science', 'chigaku', ['地学', 'ちがく']],
    ['science', '', ['理科', 'りか', '理科基礎']],
    ['social', 'nihonshi', ['日本史', 'にほんし', '日史']],
    ['social', 'sekaishi', ['世界史', 'せかいし', '世史']],
    ['social', 'chiri', ['地理', 'ちり']],
    ['social', 'kokyo', ['公共']],
    ['social', 'seikei', ['政経', '政治経済', '政治・経済']],
    ['social', 'rinri', ['倫理']],
    ['social', '', ['社会', '地歴', '公民', '歴史']],
    ['joho', '', ['情報i', '情報1', '情報', 'じょうほう', 'プログラミング']],
    ['shoron', '', ['小論文', 'しょうろんぶん', '小論', '志望理由', '総合型', '推薦入試', '学校推薦']],
  ];
  /* 志望レベルを表す言葉（大学名で引けないときに使う） */
  var TIER_WORDS = [
    ['kyote', ['共通テスト', '共テ', 'センター試験', 'センター', 'きょうてす']],
    ['nikkoma', ['日東駒専', '産近甲龍', 'にっとうこません', '中堅私大']],
    ['march', ['gmarch', 'march', 'まーち', '関関同立', 'かんかんどうりつ', '難関私大']],
    ['chikoku', ['地方国公立', '地方国立', '地方公立', '地方大', '地方の国立']],
    ['sokei', ['早慶上智', '早慶', 'そうけい', '最難関私大']],
    ['kyutei', ['旧帝大', '旧帝', 'きゅうてい']],
    ['top', ['東大京大', '東大・京大', '最難関国立', '最難関']],
    ['hitotsubashi', ['一橋大']],
    ['med', ['国公立医', '国立医', '医学部', '医学科', '医大']],
    ['shiritsui', ['私立医学部', '私大医学部', '私立医', '私大医']],
  ];
  /*
   * 段階を表す言葉。[科目, 段階, 分野, 言葉]。科目が分かっていればその科目の行だけを見る。
   * 言葉だけで科目が決まるもの（「単語帳」→英語）は、科目が書かれていないときにも使う
   */
  var STAGE_WORDS = [
    ['english', 'tango', '', ['英単語帳', '英単語', '単語帳', '単語', '語彙', 'ボキャブラリー']],
    ['english', 'jukugo', '', ['英熟語', '熟語', 'イディオム', '発音アクセント', '会話表現', '知識問題']],
    ['english', 'bunpo', '', ['英文法', '文法', '語法']],
    ['english', 'kaishaku', '', ['英文解釈', '解釈', '精読', '構文']],
    ['english', 'chobun', '', ['英語長文', '長文読解', '長文', '速読', '読解']],
    ['english', 'eisaku', '', ['自由英作文', '英作文', '和文英訳', 'ライティング']],
    ['english', 'listening', '', ['リスニング', '聞き取り']],
    ['japanese', 'know', 'kobun', ['古文単語', '古典文法', '古文文法', '古文常識']],
    ['japanese', 'know', 'kanbun', ['句法', '句形', '漢文句法']],
    ['japanese', 'know', 'gendai', ['漢字', '現代文単語', '現代文キーワード', 'キーワード集']],
    ['japanese', 'know', '', ['単語', '文法', '語彙']],
    ['japanese', 'intro', '', ['講義', '入門', '導入']],
    ['japanese', 'adv', '', ['記述', '論述', '要約']],
    ['math', 'calc', '', ['計算力', '計算']],
    ['math', 'core', '', ['網羅系', '網羅', 'チャート式', '基礎問題']],
    ['math', 'std', '', ['入試標準', '標準問題']],
    ['math', 'adv', '', ['難関', 'ハイレベル', '難問', '応用']],
    ['math', 'intro', '', ['講義', '入門', '導入']],
    ['math', 'field', '', ['分野別', '確率', '場合の数', '微分', '積分', '微積', 'ベクトル', '整数', '数列', '複素数', '図形', '三角関数', '指数', '対数', '極限', 'データの分析', '二次関数']],
    ['science', 'know', '', ['一問一答', '図録', '用語', '暗記']],
    ['science', 'intro', '', ['講義', '入門', '導入']],
    ['science', 'core', '', ['基礎問題', '基礎演習']],
    ['science', 'std', '', ['入試標準', '標準問題']],
    ['science', 'adv', '', ['難関', 'ハイレベル', '難問', '応用', '発展']],
    ['social', 'know', '', ['一問一答', '用語集', '用語', '暗記']],
    ['social', 'text', '', ['教科書']],
    ['social', 'shiryo', '', ['資料集', '図説', '地図帳', '統計']],
    ['social', 'intro', '', ['実況中継', '講義', '入門', '導入']],
    ['social', 'adv', '', ['論述']],
    ['joho', 'kogi', '', ['講義', '教科書', '入門']],
    ['joho', 'know', '', ['一問一答', '用語']],
    ['joho', 'enshu', '', ['問題集', '演習']],
    ['joho', 'kyotest', '', ['共通テスト', '共テ']],
    ['shoron', 'intro', '', ['書き方', '入門', '基礎']],
    ['shoron', 'kata', '', ['答案の型', '講義']],
    ['shoron', 'neta', '', ['ネタ', '時事', 'キーワード', '背景知識']],
    ['shoron', 'enshu', '', ['添削', '演習', '問題集']],
    ['shoron', 'gakubu', '', ['学部別', '看護', '医療系', '志望理由書']],
    ['*', 'kako', '', ['過去問', '赤本', '青本']],
  ];
  /* 本の性質で絞る言葉。科目の配信データ（説明・強み）の文面で照らす */
  var ATTRS = [
    { k: 'audio', label: '音声・アプリ', words: ['音声', 'アプリ', 'cd付', '読み上げ'], re: /音声|アプリ|CD|ダウンロード|読み上げ/ },
    { k: 'clear', label: '解説がわかりやすい', words: ['わかりやすい', '分かりやすい', '解説が丁寧', '解説が詳しい', '詳しい解説', '丁寧'], re: /わかりやすい|分かりやすい|丁寧|詳し|かみ砕|噛み砕|講義調|会話調/ },
    { k: 'thin', label: '薄くて早く終わる', words: ['薄い', '薄め', 'うすい', 'コンパクト', 'すぐ終わ', '短期間で終わ'], sort: function (x) { return (x.pages || 9999) + (x.h || 0) * 2; } },
    { k: 'thick', label: '問題数が多い', words: ['問題数が多い', '分厚い', '量が多い', 'たくさん解'], sort: function (x) { return -(x.pages || 0); } },
    { k: 'new', label: '新しい版', words: ['新しい', '最新', '新課程対応', '改訂'], sort: function (x) { return -(x.year || 0); } },
  ];
  /* よくある質問を引く言葉（kb.faq の並び順に対応。index.html の並びが変わったらテストが落ちる） */
  var FAQ_WORDS = [
    ['無料', 'お金', '料金', '有料', '登録', '会員', 'ログイン'],
    ['新課程', '旧課程', '課程'],
    ['順番', '飛ば', '並行', 'この順'],
    ['根拠', '基準', '誰が', 'どうやって決め', '信頼', '本当', '出典', 'ソース', '情報源', 'どこの情報'],
    ['載っていない', 'のっていない', '無い本', 'ない本', '収録'],
    ['何冊', 'なんさつ', '冊数', '買い揃え', 'まとめ買い'],
    ['スマホ', 'スマートフォン', 'アプリ', 'タブレット', 'iphone', 'android'],
  ];
  var COMPARE_WORDS = ['どっち', 'どちら', '比較', '比べ', 'くらべ', 'vs', '違い', 'ちがい'];
  var HOURS_WORDS = ['何時間', '勉強時間', '学習時間', 'どれくらいかか', 'どのくらいかか', '間に合', 'ペース'];
  var EXAM_WORDS = ['特徴', '傾向', '出題', 'どんな問題', '問題形式', '形式', '配点', '試験時間', '何分', '難易度', '難しさ', '対策'];
  var REC_WORDS = ['おすすめ', 'オススメ', 'お勧め', 'お薦め', '何がいい', 'なにがいい', 'どれがいい', '教えて', '参考書', '問題集', '使う本', '選び'];
  var STUDY_WORDS = ['勉強法', '勉強の仕方', 'やり方', '進め方', 'どうやって', 'コツ', '選び方', 'いつから', '使い方'];
  var BOOK_INTENTS = [
    ['next', ['次は', '次に', 'のつぎ', 'の次', 'その後', 'そのあと', '終わったら', '終えたら', 'おわったら', '次の本', '次やる']],
    ['prev', ['前にやる', 'の前', 'まえに', 'までに', '入る前', '前の本', '難しすぎ', 'むずかしすぎ', 'つまず', '歯が立た', 'わからない']],
    ['howto', ['何時間', '何周', 'なんしゅう', '何日', 'どれくらいかか', 'どのくらいかか', '期間', 'ペース', '進め方', '使い方', 'やり方', '何ページ', 'ページ数', '問題数', '何問']],
    ['easier', ['簡単な', 'やさしい', '易しい', 'かんたん', '基礎的', 'レベルを下げ', '初心者向け', '下のレベル']],
    ['harder', ['難しい本', '難しめ', 'むずかしい本', 'ハイレベル', 'レベルを上げ', '上のレベル', 'もっと上', '発展的']],
    ['pros', ['強み', '注意点', '評判', 'レビュー', 'メリット', 'デメリット', '良いところ', '悪いところ', '詳しく', 'どんな本', 'どう']],
    ['route', ['どのルート', 'どのレベル', '偏差値', 'レベル', 'どこまで', '対象', '向いて', '使える', '足りる', '十分']],
  ];
  /* 大学名として使わない短い言葉（学部名・地名の一部。aliases.json には検索用に入っている） */
  var UNI_KEY_SKIP = ['理工', '建築', '獣医', '生命医科学', '医療健康科学', '日本', '東京', '関西', '大学'];

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  var ROMAN = { 'Ⅰ': 'i', 'Ⅱ': 'ii', 'Ⅲ': 'iii', 'Ⅳ': 'iv', 'ⅰ': 'i', 'ⅱ': 'ii', 'ⅲ': 'iii' };
  /** 全角英数字を半角にし、ローマ数字を英字にする（数字を読むときの下ごしらえ） */
  function narrow(s) {
    return String(s == null ? '' : s)
      .replace(/[Ａ-Ｚａ-ｚ０-９．]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
      .replace(/[ⅠⅡⅢⅣⅰⅱⅲ]/g, function (c) { return ROMAN[c]; })
      .replace(/[〇一二三四五六七八九十]+(?=(か月|ヶ月|カ月|ケ月|ヵ月|時間|日|年|周))/g, kanjiNum)
      .toLowerCase();
  }
  function kanjiNum(s) {
    var d = { '〇': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
    if (s === '十') return '10';
    var m = /^([一二三四五六七八九])?十([一二三四五六七八九])?$/.exec(s);
    if (m) return String((m[1] ? d[m[1]] : 1) * 10 + (m[2] ? d[m[2]] : 0));
    return s.split('').map(function (c) { return d[c] != null ? d[c] : c; }).join('');
  }

  /** assets/js/search.js の normalize() と同じ形にそろえ、全角の「？」「！」も落とす */
  function norm(s) {
    return narrow(s)
      .replace(/[ァ-ヶ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x60); })
      .replace(/[\s　!-\/:-@\[-`{-~、。・「」『』（）〈〉【】〜ー―－‐？！…♪☆★]/g, '');
  }

  /* ---------- kb の下ごしらえ（1 回だけ） ---------- */

  var DERIVE_HEAD = /^(英単語|英熟語|英文法|英文解釈|英語長文|英作文|英語頻出問題|古文単語|古文|漢文|現代文|数学|物理|化学|生物|地学|日本史|世界史|地理|政治経済|政経|倫理|公共|情報)の?/;
  function prep(kb) {
    if (kb._p) return kb._p;
    var p = { sub: {}, bookKeys: [], uniKeys: [], route: {}, stageOrder: {} };
    kb.subjects.forEach(function (s, i) { p.sub[s.id] = i; p.stageOrder[s.id] = Object.keys(s.stages || {}); });
    kb.books.forEach(function (b, i) {
      var keys = [norm(b[2])];
      String(b[10] || '').split(/\s+/).forEach(function (a) { var k = norm(a); if (k.length >= 2) keys.push(k); });
      /* 頭の分類語を落とした呼び名（「英単語ターゲット1900」→「ターゲット1900」）。同じ科目で重なるものは下で外す */
      var d = DERIVE_HEAD.exec(keys[0]), rest = d ? keys[0].slice(d[0].length) : '';
      if (rest.length >= 5 && /^[ぁ-ゖ]{3}/.test(rest) && !/^[をのにはがとでも]/.test(rest)) keys.push(rest); /* かな（norm でカタカナもかなになる）の固有名で始まる残りだけ（「一問一答」「をはじめから」は呼び名にしない） */
      p.bookKeys[i] = keys;
    });
    var dcount = {};
    kb.books.forEach(function (b, i) { p.bookKeys[i].forEach(function (k) { var c = b[0] + ':' + k; dcount[c] = (dcount[c] || 0) + 1; }); });
    kb.books.forEach(function (b, i) {
      p.bookKeys[i] = p.bookKeys[i].filter(function (k, n) { return n === 0 || dcount[b[0] + ':' + k] === 1; });
    });
    /* 大学の呼び名。2 校以上が同じ呼び名を持つもの（「福大」など）は、どちらとも決められないので使わない */
    var count = {};
    var raw = kb.unis.map(function (u) {
      var keys = [norm(u[0]), norm(String(u[0]).replace(/大学$/, '大')), norm(String(u[0]).replace(/大学$/, ''))];
      String(u[1] || '').split(/\s+/).forEach(function (a) { keys.push(norm(a)); });
      var uniq = {};
      keys.forEach(function (k) {
        if (k.length < 2 || UNI_KEY_SKIP.indexOf(k) >= 0 || (k.length >= 4 && /(学部|学科|工)$/.test(k)) || k === '理工') return; /* 学部名（「システム理工」）は大学名にしない */
        if (/^[ぁ-ゖ]{1,2}$/.test(k)) return; /* 「ほし」「つる」などは普通の言葉に紛れる */
        uniq[k] = 1;
      });
      Object.keys(uniq).forEach(function (k) { count[k] = (count[k] || 0) + 1; });
      return Object.keys(uniq);
    });
    raw.forEach(function (keys, i) {
      p.uniKeys[i] = keys.filter(function (k) { return count[k] === 1 || k === norm(kb.unis[i][0]); });
    });
    /* 本 → それを含むルート（「この本はどのルートに入っている？」「次の本は？」に答える） */
    kb.subjects.forEach(function (s, si) {
      (s.tiers || []).forEach(function (t) {
        var r = s.routes[t.id] || {};
        Object.keys(r).forEach(function (tr) {
          ['omni', 'quick', 'para', 'final'].forEach(function (pol) {
            (r[tr][pol] || []).forEach(function (st, k) {
              var key = st[0];
              (p.route[key] = p.route[key] || []).push({ si: si, tier: t.id, track: tr, pol: pol, pos: k, role: st[1] });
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

  /** q の中に key があるか。英字だけの短い key は、前後が英数字でないときだけ当たりにする（「asdfg」に「fg」を見ない） */
  function contains(q, key) {
    var at = q.indexOf(key);
    if (at < 0) return false;
    if (!/^[a-z0-9]+$/.test(key) || key.length > 5) return true;
    while (at >= 0) {
      var a = q.charAt(at - 1), z = q.charAt(at + key.length);
      if (!/[a-z0-9]/.test(a) && !/[a-z0-9]/.test(z)) return true;
      at = q.indexOf(key, at + 1);
    }
    return false;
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
    var qn = q.replace(/の/g, '');
    for (var i = 0; i < kb.books.length; i++) {
      if (onlySi != null && kb.books[i][0] !== onlySi) continue;
      var keys = p.bookKeys[i], best = 0, bk = '';
      for (var k = 0; k < keys.length; k++) {
        var key = keys[k];
        var sc = 0;
        if (contains(q, key)) sc = 100 + key.length;
        else if (key.length >= 4 && qn !== q && contains(qn, key.replace(/の/g, ''))) sc = 98 + key.length;
        else if (key.indexOf(q) >= 0 && q.length >= 3) sc = 60 + q.length * 2 - (key.length - q.length) * 0.3;
        else if (!/^[a-z0-9]+$/.test(q)) {
          var L = lcs(q, key);
          /* 書名の頭（「ポレポレ」英文読解プロセス50）が入力に出てくるものは少し上げる */
          var head = L >= 4 && isHead(q, key, L);
          if (L >= 4 && (head || L / key.length >= 0.5 || (onlySi != null && L / key.length >= 0.35))) {
            sc = 20 + L * 2 + (L / key.length) * 10 + (head ? 12 : 0) + digitFit(q, key);
          }
        }
        if (sc > best) { best = sc; bk = key; }
      }
      if (best) out.push({ i: i, score: best, key: bk });
    }
    /* あいまい一致（100 未満）は 4 点刻みで同点とみなし、ルートでよく使う本を先にする */
    var band = function (x) { return x.score >= 100 ? x.score : Math.floor(x.score / 4) * 4; };
    out.sort(function (a, b) {
      return band(b) - band(a) || (p.route[b.i] || []).length - (p.route[a.i] || []).length || b.score - a.score || kb.books[a.i][2].length - kb.books[b.i][2].length;
    });
    return out;
  }

  /** 書名の数字（1900・500 など）が入力の数字と合えば上げ、違えば下げる */
  function digitFit(q, key) {
    var kd = key.match(/\d{2,}/g), qd = q.match(/\d{2,}/g);
    if (!kd || !qd) return 0;
    return kd.some(function (d) { return qd.indexOf(d) >= 0; }) ? 10 : -15;
  }

  /** key の頭 L 文字が q に出てきて、それが科目・段階の決まり文句だけでできていない */
  function isHead(q, key, L) {
    var head = key.slice(0, L);
    if (q.indexOf(head) < 0) return false;
    return residual(head).length >= 3;
  }

  /**
   * 「A と B」を 2 冊に分ける。返り値 [A の候補, B の候補]（候補が 1 つならはっきりしている）か null。
   * 書名に「と」を含む本（「句形とキーワード」）は、その「と」で分けない
   */
  function splitPair(kb, q, cmpWord) {
    var body = q.replace(/(どっちがいい|どちらがいい|どっちが|どちらが|どっち|どちら|を?比較して?|を?比べて?|の?違いは?|の?ちがいは?|はどう|が?いい|がよい|vs|[?!.。]+)/g, '|');
    var full = findBooks(kb, q).filter(function (x) { return x.score >= 100; });
    var best = null;
    var re = /(と|、|,|\|)/g, m;
    while ((m = re.exec(body))) {
      var at = m.index;
      if (full.some(function (x) { var k = q.indexOf(x.key); return k >= 0 && k < at && k + x.key.length > at && body.charAt(at) === 'と'; })) continue;
      var l = body.slice(0, at).replace(/\|/g, ''), r = body.slice(at + 1).replace(/\|/g, '').replace(/(なら|では|って|は|の)$/, '');
      if (l.length < 2 || r.length < 2) continue;
      var L = candidates(kb, l, cmpWord), R = candidates(kb, r, cmpWord);
      if (!L.length || !R.length) continue;
      var sc = L[0].score + R[0].score;
      if (!best || sc > best.sc) best = { sc: sc, v: [L, R] };
    }
    return best ? best.v : null;
  }

  /** 名前の一部からの本の候補。はっきりしていれば 1 冊、あいまいなら同じくらいの点の本を並べる */
  function candidates(kb, part, cmpWord) {
    var p = prep(kb);
    var list = findBooks(kb, part);
    if (!list.length) return [];
    var top = list[0];
    if (top.score < (cmpWord ? 60 : 64)) return [];
    if (!cmpWord && findSubjects(part).length && residual(part) === '') return [];
    if (top.score >= 100) {
      var ties = list.filter(function (x) { return x.score === top.score; });
      return ties.length > 1 && ties.some(function (x) { return kb.books[x.i][0] !== kb.books[top.i][0]; }) ? ties : [top];
    }
    /* 名前の一部（「ポラリス」）が書名に入っている本が複数あれば、それを全部候補にする */
    var inKey = part.length >= 3 ? list.filter(function (x) { return x.key.indexOf(part) >= 0; }) : [];
    if (inKey.length > 1) {
      /* 「スクランブル」→ スクランブル英文法・語法 と その Basic 版: 他がすべて同じ名前の続きなら、短い本体のほう */
      var base = inKey.slice().sort(function (a, b) { return a.key.length - b.key.length; })[0];
      if (inKey.every(function (x) { return x === base || x.key.indexOf(base.key) === 0 || p.bookKeys[x.i].some(function (k) { return k.indexOf(base.key) === 0 && k !== base.key; }); })) return [base];
      return inKey.slice(0, 30);
    }
    var band = Math.floor(top.score / 4);
    var near = list.filter(function (x) { return Math.floor(x.score / 4) === band; });
    return near.length > 1 ? near.slice(0, 8) : [top];
  }

  function findUni(kb, q) {
    var p = prep(kb), best = -1, bl = 0;
    for (var i = 0; i < kb.unis.length; i++) {
      p.uniKeys[i].forEach(function (k) {
        if (k.length > bl && contains(q, k)) { best = i; bl = k.length; }
      });
    }
    return best;
  }

  /** 大学の呼び名が q のどこで当たったか。科目・志望レベルの言葉の一部（「日本史」の「日本」）なら当たりにしない */
  function uniInRaw(kb, q) {
    var p = prep(kb), best = null;
    var words = [];
    SUBJECT_WORDS.forEach(function (r) { words = words.concat(r[2]); });
    TIER_WORDS.forEach(function (r) { words = words.concat(r[1]); });
    words = words.map(norm);
    for (var i = 0; i < kb.unis.length; i++) {
      p.uniKeys[i].forEach(function (k) {
        if (best && k.length <= best.key.length) return;
        if (!contains(q, k)) return;
        var at = q.indexOf(k);
        var covered = words.some(function (w) {
          if (w.length < k.length) return false;
          var j = q.indexOf(w);
          while (j >= 0) { if (j <= at && j + w.length >= at + k.length) return true; j = q.indexOf(w, j + 1); }
          return false;
        });
        if (!covered) best = { i: i, key: k };
      });
    }
    return best;
  }
  function uniKeyLen(kb, ui, q) {
    if (ui < 0) return 0;
    return Math.max.apply(null, prep(kb).uniKeys[ui].filter(function (k) { return contains(q, k); }).map(function (k) { return k.length; }).concat([0]));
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

  /** 出てくる科目をすべて、文中の順に（「英語と数学」→ 英語, 数学）。同じ言葉の短い方は数えない */
  function findSubjects(q) {
    var hits = [];
    SUBJECT_WORDS.forEach(function (row) {
      row[2].forEach(function (w) {
        var n = norm(w), at = q.indexOf(n);
        while (at >= 0) { hits.push({ row: row, at: at, len: n.length }); at = q.indexOf(n, at + 1); }
      });
    });
    /* 長い言葉に含まれる短い言葉（「英文法」の中の「英語」は無いが、「物理基礎」の中の「物理」）は落とす */
    hits = hits.filter(function (h) {
      return !hits.some(function (o) { return o !== h && o.len > h.len && o.at <= h.at && o.at + o.len >= h.at + h.len; });
    });
    hits.sort(function (a, b) { return a.at - b.at || b.len - a.len; });
    var out = [], seen = {};
    hits.forEach(function (h) {
      var k = h.row[0] + ':' + h.row[1];
      if (seen[k]) return;
      /* 「英語の長文」のように同じ科目の分野なしと分野ありが並んだら、分野ありを残す */
      var same = out.filter(function (o) { return o[0] === h.row[0]; })[0];
      if (same && !same[1] && h.row[1]) { out[out.indexOf(same)] = h.row; seen[k] = 1; return; }
      if (same && !h.row[1]) return;
      seen[k] = 1; out.push(h.row);
    });
    return out;
  }

  /** 段階の言葉。科目が分かっていればその科目の行だけ、分からなければ科目の決まる行を使う */
  function findStage(q, sid, track) {
    var hit = null, hl = 0;
    STAGE_WORDS.forEach(function (row) {
      if (sid && row[0] !== sid && row[0] !== '*') return;
      if (!sid && (row[0] === '*' || !(row[0] === 'english' || row[2] || (row[0] === 'math' && (row[1] === 'field' || row[1] === 'calc'))))) return;
      if (row[2] && track && row[2] !== track) return;
      row[3].forEach(function (w) {
        var n = norm(w);
        if (n.length > hl && q.indexOf(n) >= 0) { hit = row; hl = n.length; }
      });
    });
    if (!hit) return null;
    return { s: hit[0] === '*' ? sid : hit[0], stage: hit[1], track: hit[2] || null, len: hl };
  }

  function has(q, words) {
    return words.some(function (w) { return q.indexOf(norm(w)) >= 0; });
  }

  /** 科目・志望レベルの言葉を伏せる（「日本史」の「日本」を日本大学と読まない） */
  function mask(q) {
    var out = q;
    var words = [];
    SUBJECT_WORDS.forEach(function (r) { words = words.concat(r[2]); });
    TIER_WORDS.forEach(function (r) { words = words.concat(r[1]); });
    ['日本語', '日本の', '東京の', '関西の', '関東の', '全国'].forEach(function (w) { words.push(w); });
    words.map(norm).sort(function (a, b) { return b.length - a.length; }).forEach(function (w) {
      if (w.length >= 2) out = out.split(w).join('|');
    });
    return out;
  }

  /**
   * 文から「今の学力・残り時間・1 日の時間・分野の手がかり」を拾う。
   * 返り値 { level, hensachi, target, time, months, daily, tracks:{english,math,science} }
   */
  function readText(raw) {
    var t = narrow(raw).replace(/\s+/g, '');
    var o = { tracks: {} };
    var m = /偏差値(?:は|が|:)?(\d{2})(?:\.\d)?/.exec(t);
    if (m) {
      var n = +m[1], after = t.slice(m.index + m[0].length, m.index + m[0].length + 10), before = t.slice(Math.max(0, m.index - 4), m.index);
      var goal = /^(を目指|まで上げ|に上げ|にしたい|に届|が必要|以上|を取りたい|ほしい|欲しい)/.test(after) || /目標/.test(before);
      if (goal) o.target = n;
      else { o.hensachi = n; o.level = n < 50 ? 0 : n < 60 ? 1 : 2; }
      /* 「偏差値40から60」 */
      var m2 = /^から(\d{2})/.exec(after);
      if (m2 && !goal) o.target = +m2[1];
    }
    if (o.level == null) {
      if (/(初心者|初学者|ゼロから|0から|何から|なにから|苦手|全然できない|全くできない|中学(の|レベル)|基礎から|教科書レベル)/.test(t)) o.level = 0;
      else if (/基礎(は|が)?(終わ|完成|固ま|でき|ok)/.test(t)) o.level = 1;
      else if (/(標準(問題)?(は|まで)?(終わ|完成|でき)|得意)/.test(t)) o.level = 2;
    }
    var mo = /(?:あと|残り|のこり)?(\d{1,2})(?:か月|ヶ月|カ月|ケ月|ヵ月|ゕ月|ゖ月|かげつ)/.exec(t);
    if (mo) o.months = +mo[1];
    else if (/半年/.test(t)) o.months = 6;
    else if (/(?:あと|残り)(\d)年/.test(t)) o.months = 12 * +/(?:あと|残り)(\d)年/.exec(t)[1];
    if (o.months != null) o.time = o.months >= 12 ? 'long' : o.months >= 6 ? 'mid' : 'short';
    if (!o.time) {
      if (/(高1|高校1年|高一|高2|高校2年|高二|中3|中学3年|中学生|新高[12]|1年生|2年生|1年以上)/.test(t)) o.time = 'long';
      else if (/(直前|時間がない|時間がな|時間が足り|急いで|間に合わな|短期|最短|秋から|冬から|9月|10月|11月|12月)/.test(t)) o.time = 'short';
      else if (/(高3|高校3年|高三|3年生|受験生|浪人|新高3)/.test(t)) o.time = /(秋|冬|9月|10月|11月|12月|1月|直前)/.test(t) ? 'short' : 'mid';
      else if (/(じっくり|時間はある|時間がある|余裕がある)/.test(t)) o.time = 'long';
    }
    var d = /(?:1日|一日|毎日|平日)(?:に)?(\d{1,2}(?:\.\d)?)時間/.exec(t) || /(\d{1,2}(?:\.\d)?)時間(?:\/日|毎日)/.exec(t);
    if (d) o.daily = +d[1];
    var w = /週(?:に)?(\d{1,2})時間/.exec(t);
    if (!o.daily && w) o.daily = Math.round(+w[1] / 7 * 10) / 10;
    if (/(私立|私大|マーク)/.test(t)) o.tracks.english = 'ri';
    if (/(国公立|国立|公立|記述|二次|2次)/.test(t)) o.tracks.english = 'bun';
    if (/(理系|数3|数iii|数学iii|数学3)/.test(t)) o.tracks.math = 'ri';
    else if (/文系/.test(t)) o.tracks.math = 'bun';
    o.bun = /文系/.test(t);
    return o;
  }

  /* ---------- 表示の部品 ---------- */

  /* 個別ページの無い本（chat-kb の books の添字 12 が 1。判定は build/lib/book-page.mjs）は、
     科目の参考書一覧のその本の行へ張る。判定はここでしない（印だけを見る） */
  function hasPage(kb, i) { return kb.books[i][12] !== 1; }
  function bookUrl(kb, i) { var b = kb.books[i]; return '/' + kb.subjects[b[0]].id + '/books/' + (hasPage(kb, i) ? b[1] + '/' : '#' + b[1]); }
  function bookLink(kb, i) { return '<a href="' + bookUrl(kb, i) + '">' + esc(kb.books[i][2]) + '</a>'; }
  function stageLabel(kb, i) { var b = kb.books[i]; return (kb.subjects[b[0]].stages || {})[b[4]] || ''; }
  function tierOf(s, id) { for (var i = 0; i < s.tiers.length; i++) if (s.tiers[i].id === id) return s.tiers[i]; return null; }
  function tracksOf(s, tier) { return Object.keys(s.routes[tier] || {}); }
  function subj(kb, sid) { var i = prep(kb).sub[sid]; return i == null ? null : kb.subjects[i]; }
  function trackLabel(kb, sid, tr) { var s = subj(kb, sid); return s && s.labels[tr] ? s.labels[tr].short : (kb.sl && kb.sl[tr]) || ''; }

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
  /** 一覧用の短い説明（難易度・到達目安・時間） */
  function shortFacts(kb, i) {
    var b = kb.books[i], parts = [];
    if (b[11]) parts.push(esc(b[11]));
    if (b[5] != null) parts.push('難易度 ' + b[5] + '/10');
    if (b[6]) parts.push(esc(b[6]));
    if (b[7] != null) parts.push('約' + b[7] + '時間');
    return parts.join('・');
  }

  function bookCard(kb, i, lead) {
    var b = kb.books[i];
    return '<div class="rc-card">' + (lead ? '<div class="rc-card__lead">' + esc(lead) + '</div>' : '') +
      '<div class="rc-card__t">' + bookLink(kb, i) + '</div>' +
      '<div class="rc-card__m">' + esc(kb.subjects[b[0]].ja) + (b[11] ? '・' + esc(b[11]) : '') + '　' + bookFacts(kb, i) + '</div>' +
      (b[8] ? '<div class="rc-card__f">向いている人: ' + esc(b[8]) + '</div>' : '') + '</div>';
  }

  /** 本の一覧（<ol>）。extra(i) で 1 行足せる */
  function bookList(kb, list, extra) {
    return '<ol class="rc-route">' + list.map(function (i) {
      var ex = extra ? extra(i) : '';
      return '<li>' + bookLink(kb, i) + '<span class="rc-route__n">' + shortFacts(kb, i) + '</span>' + (ex ? '<span class="rc-route__n">' + ex + '</span>' : '') + '</li>';
    }).join('') + '</ol>';
  }

  /** その本が入っているルートの志望レベル名（重複なし・やさしい順） */
  function tiersUsing(kb, i, track) {
    var p = prep(kb), names = [], seen = {};
    var s = kb.subjects[kb.books[i][0]];
    (p.route[i] || []).forEach(function (o) {
      if (track && o.track !== track) return;
      if (seen[o.tier]) return; seen[o.tier] = 1;
    });
    s.tiers.forEach(function (t) { if (seen[t.id]) names.push(t.name); });
    return names;
  }
  function usingNote(kb, i, track) {
    var n = tiersUsing(kb, i, track);
    if (!n.length) return 'ルートには入っていない本';
    return 'ルートで使用: ' + esc(n.slice(0, 3).join('／')) + (n.length > 3 ? ' ほか' + (n.length - 3) + 'レベル' : '');
  }

  function msg(html) { return { html: html }; }
  function text(t) { return { html: esc(t) }; }
  function linksHtml(list) { return '<p class="rc-links">' + list.join('') + '</p>'; }
  function articleList(arts) {
    return '<p>関係しそうな解説記事です。</p><ul class="rc-list">' + arts.map(function (a) { return '<li><a href="' + a[1] + '">' + esc(a[0]) + '</a></li>'; }).join('') + '</ul>';
  }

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
  /** 本について続けて聞けること */
  function bookChoices(kb, st, i, skip) {
    var s = kb.subjects[kb.books[i][0]];
    var all = [
      { k: 'pros', label: '強みと注意点', value: 'pros:' + i },
      { k: 'next', label: 'この本の次にやる本', value: 'nx:' + i },
      { k: 'prev', label: 'この本の前にやる本', value: 'pv:' + i },
      { k: 'howto', label: '進め方と時間の目安', value: 'hw:' + i },
      { k: 'alt', label: '同じ段階の別の本', value: 'alt:' + i },
    ];
    var out = all.filter(function (c) { return (skip || []).indexOf(c.k) < 0; }).map(function (c) { return { label: c.label, value: c.value }; });
    if (s.tiers.length) out.push({ label: s.ja + 'のルートを相談', value: 's:' + s.id });
    return out.concat(baseChoices(st).slice(-1));
  }

  function fresh() {
    return { v: 1, step: 'subject', s: null, tier: null, uni: null, track: null, level: null, time: null, hint: null, pre: null, queue: [], book: null, lastTime: null, summary: [] };
  }

  /* ---------- 選択式の流れ ---------- */

  function askSubject(kb, st, lead, extra) {
    st.step = 'subject';
    return {
      messages: (extra || []).concat([text(lead || 'どの科目について相談しますか？ 下から選ぶか、参考書の名前・大学名・質問をそのまま入力してください。')]),
      choices: subjectChoices(kb).concat([{ label: 'よくある質問', value: 'act:faq' }, { label: 'できること・使い方', value: 'act:help' }]),
    };
  }

  /**
   * 科目を決めて、足りないもの（志望レベル → 分野 → 学力 → 残り時間）を順に聞く。
   * st.pre（自由入力から読み取ったもの）と志望校があれば、それで埋めて聞かずに進む
   */
  function chooseSubject(kb, st, sid, msgs) {
    var si = prep(kb).sub[sid];
    if (si == null) return askSubject(kb, st);
    var s = kb.subjects[si];
    var pre = st.pre || {}; st.pre = null;
    var hint = st.hint; st.hint = null;
    msgs = msgs || [];
    st.s = sid; st.tier = null; st.level = null; st.time = null; st.timeCarried = false; st.lastRoute = false;
    st.track = pre.track || (hint && hint.s === sid ? hint.track : null) || null;
    st.queue = (st.queue || []).filter(function (x) { return x.s !== sid || (x.track && x.track !== st.track); });
    if (!s.tiers.length) return noRouteSubject(kb, st, si, msgs);
    if (pre.level != null) st.level = pre.level;
    if (pre.time) st.time = pre.time;
    else if (st.lastTime) { st.time = st.lastTime; st.timeCarried = true; }
    var ut = st.uni != null && kb.unis[st.uni] && kb.unis[st.uni][4][si] ? kb.unis[st.uni][4][si][0] : null;
    /* 医学部志望と分かっていれば、大学のレベルより医学部のルートを使う */
    var preTier = pre.tier || (hint && hint.tier) || null;
    if (preTier === 'med' && st.uni != null && kb.unis[st.uni] && kb.unis[st.uni][2] === '私立' && tierOf(s, 'shiritsui')) preTier = 'shiritsui';
    if (preTier === 'shiritsui' && !tierOf(s, 'shiritsui') && tierOf(s, 'med')) preTier = 'med';
    var medNote = (preTier === 'med' || preTier === 'shiritsui') && tierOf(s, preTier) ? '医学部志望なので、' + s.ja + 'は「' + tierOf(s, preTier).name + '」のルートで考えます。' : '';
    if (preTier && (preTier === 'med' || preTier === 'shiritsui') && tierOf(s, preTier)) ut = null;
    if (ut && tierOf(s, ut)) {
      var u = kb.unis[st.uni];
      /* 英語の形式は、私立か国公立かで決まる */
      if (sid === 'english' && !st.track) st.track = u[2] === '私立' ? 'ri' : (u[2] === '国立' || u[2] === '公立') ? 'bun' : null;
      msgs.push(text('志望校の' + u[0] + 'に合わせて、' + s.ja + 'は「' + tierOf(s, ut).name + '」のルートで考えます。' +
        (sid === 'english' && st.track ? '（' + u[2] + 'なので「' + s.labels[st.track].label + '」）' : '')));
      return chooseTier(kb, st, ut, msgs);
    }
    if (preTier && tierOf(s, preTier)) { if (medNote) msgs.push(text(medNote)); return chooseTier(kb, st, preTier, msgs); }
    if (preTier === 'hitotsubashi' && tierOf(s, 'top')) return chooseTier(kb, st, 'top', msgs);
    st.step = 'goal';
    msgs.push(text(s.ja + 'ですね。志望校はどのレベルですか？ 大学名がはっきりしていれば、そのまま入力してください（例: 明治、阪大）。'));
    return {
      messages: msgs,
      choices: s.tiers.map(function (t) { return { label: t.name, sub: t.sub, value: 'tier:' + t.id }; })
        .concat([{ label: '大学名を入力する', value: 'act:uni' }]),
    };
  }

  function noRouteSubject(kb, st, si, msgs) {
    var s = kb.subjects[si];
    st.step = 'free';
    var byStage = {};
    kb.books.forEach(function (b, i) { if (b[0] === si) (byStage[b[4]] = byStage[b[4]] || []).push(i); });
    var keys = Object.keys(s.stages).filter(function (k) { return byStage[k]; });
    var rows = keys.map(function (k) {
      var list = byStage[k].slice().sort(function (a, b) { return (kb.books[a][5] || 9) - (kb.books[b][5] || 9); }).slice(0, 2);
      return '<li><b>' + esc(s.stages[k]) + '</b>（' + byStage[k].length + '冊）: ' + list.map(function (i) { return bookLink(kb, i); }).join('、') + '</li>';
    });
    return {
      messages: (msgs || []).concat([msg(esc(s.ja) + 'は志望レベル別のルートを用意していません。段階ごとに本を ' + s.count + ' 冊収録しています。各段階で難易度のやさしい本から 2 冊ずつ挙げます。' +
        '<ul class="rc-list">' + rows.join('') + '</ul>' + linksHtml(['<a href="/' + s.id + '/">' + esc(s.ja) + 'の参考書図鑑を開く</a>']))]),
      choices: keys.slice(0, 5).map(function (k) { return { label: s.stages[k] + 'の本をもっと見る', value: 'stg:' + si + '.' + k + '..' + '.0' }; }).concat(baseChoices(st).slice(-2)),
    };
  }

  function chooseTier(kb, st, tid, msgs) {
    var s = subj(kb, st.s);
    if (!s) return askSubject(kb, st);
    if (!tierOf(s, tid)) return chooseSubject(kb, st, st.s, msgs);
    st.tier = tid;
    var tr = tracksOf(s, tid);
    if (st.track && tr.indexOf(st.track) < 0) {
      /* 理科基礎は共通テスト対策にしか無い。ほかのレベルでは同じ分野の発展科目に寄せる */
      var base = String(st.track).replace(/^basic:/, '');
      st.track = tr.indexOf(base) >= 0 ? base : null;
    }
    if (!st.track && tr.length === 1) st.track = tr[0];
    msgs = typeof msgs === 'string' ? [text(msgs)] : (msgs || []);
    if (!st.track) {
      st.step = 'track';
      var q = s.id === 'english' ? '二次試験（個別試験）の英語はどちらの形式ですか？' :
        s.id === 'math' ? '文系・理系のどちらですか？（数III・Cを使うかで変わります）' :
        s.id === 'japanese' ? 'まずどの分野から相談しますか？（あとで別の分野も出せます）' :
        '受験で使う科目はどれですか？（あとで別の科目も出せます）';
      msgs.push(text(q));
      return { messages: msgs, choices: tr.map(function (k) { return { label: s.labels[k].label, sub: s.labels[k].lead, value: 'trk:' + k }; }) };
    }
    return advance(kb, st, msgs);
  }

  /** 科目・レベル・分野が決まったあと、学力 → 残り時間 → ルート の足りないところから */
  function advance(kb, st, msgs) {
    msgs = msgs || [];
    if (!st.s) return askSubject(kb, st, null, msgs);
    if (!st.tier) return chooseSubject(kb, st, st.s, msgs);
    if (!st.track) return chooseTier(kb, st, st.tier, msgs);
    if (st.level == null) return askLevel(kb, st, msgs);
    if (!st.time) return askTime(kb, st, msgs);
    return showRoute(kb, st, msgs);
  }

  function askLevel(kb, st, msgs) {
    st.step = 'level';
    (msgs = msgs || []).push(text('今の学力はどのくらいですか？ 「完璧にできる」レベルで正直に選ぶと、ルートの始まりが合います。'));
    return { messages: msgs, choices: LEVELS.map(function (l) { return { label: l.b, sub: l.s, value: 'lv:' + l.v }; }) };
  }

  function askTime(kb, st, msgs) {
    st.step = 'time';
    (msgs = msgs || []).push(text('受験までの時間はどのくらいありますか？ 網羅型か精選型かを決めます。'));
    return { messages: msgs, choices: TIMES.map(function (t) { return { label: t.b, sub: t.s, value: 'tm:' + t.v }; }) };
  }

  /** 今の段階で聞いていることを、選択肢ごともう一度出す（入力が読み取れなかったとき） */
  function reask(kb, st, lead) {
    var m = [text(lead || 'すみません、読み取れませんでした。下の選択肢から選ぶか、言い方を変えて入力してください。')];
    if (st.step === 'goal') { var r = chooseSubject(kb, st, st.s); r.messages = m.concat(r.messages.slice(-1)); return r; }
    if (st.step === 'track') return chooseTier(kb, st, st.tier, m);
    if (st.step === 'level') return askLevel(kb, st, m);
    if (st.step === 'time') return askTime(kb, st, m);
    return null;
  }

  /** 科目トップの診断（assets/js/subject-*.js の renderQuizResult）と同じ決め方 */
  function policyOf(st) {
    if (st.time === 'long') return 'omni';
    if (st.time === 'short') return 'quick';
    if (st.tier === 'kyote' || st.tier === 'nikkoma') return 'quick';
    return st.level >= 1 ? 'omni' : 'quick';
  }

  /** 科目の大学別データ（unis.json）から 1 校の行を引く。無ければ null、データ未読なら undefined */
  function uniRow(kb, sid, name) {
    var d = kb.ext && kb.ext['unis:' + sid];
    if (!d) return undefined;
    var keys = d.keys || [];
    for (var i = 0; i < (d.rows || []).length; i++) {
      if (d.rows[i][0] === name) {
        var o = {};
        keys.forEach(function (k, j) { o[k] = d.rows[i][j]; });
        return o;
      }
    }
    return null;
  }
  var UNI_DATA = { english: 1, japanese: 1, math: 1, science: 1, social: 1 };

  function showRoute(kb, st, msgs) {
    var si = prep(kb).sub[st.s], s = kb.subjects[si], t = tierOf(s, st.tier);
    var r = s.routes[st.tier] && s.routes[st.tier][st.track];
    if (!t || !r) return chooseSubject(kb, st, st.s);
    var uni = st.uni != null ? kb.unis[st.uni] : null;
    var urow = null;
    if (uni && UNI_DATA[s.id] && uni[4][si]) {
      urow = uniRow(kb, s.id, uni[0]);
      if (urow === undefined) return { need: ['unis:' + s.id] };
    }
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
    st.step = 'done';
    st.lastTime = st.time;
    st.lastRoute = true;
    if (first) st.book = first[0];

    var cond = [
      '志望: ' + t.name + (uni ? '（' + uni[0] + '）' : ''),
      tracksOf(s, st.tier).length > 1 ? '分野: ' + lab.label : '',
      '学力: ' + LEVELS[st.level].b,
      '残り時間: ' + (TIMES.filter(function (x) { return x.v === st.time; })[0] || TIMES[1]).b + (st.timeCarried ? '（前の相談と同じ）' : ''),
    ].filter(Boolean);
    var html = '<p class="rc-h">' + esc(head) + '</p>';
    html += '<p class="rc-note">' + esc(cond.join('／')) + '</p>';
    if (t.goal || t.hensachi) html += '<p class="rc-note">ゴール: ' + esc([t.goal, t.hensachi].filter(Boolean).join('／')) + '</p>';
    if (first) html += bookCard(kb, first[0], 'まず最初の 1 冊' + (first[1] ? '（' + first[1] + '）' : ''));
    html += '<ol class="rc-route">' + todo.map(function (x) {
      return '<li><span class="rc-route__r">' + esc((x[2] != null ? LVL_LABEL[x[2]] + '・' : '') + x[1]) + '</span>' + bookLink(kb, x[0]) +
        (kb.books[x[0]][7] != null ? '<span class="rc-route__h">約' + kb.books[x[0]][7] + '時間</span>' : '') +
        (x[3] ? '<span class="rc-route__n">' + esc(x[3]) + '</span>' : '') + '</li>';
    }).join('') + '</ol>';
    if (r.para.length) html += '<p class="rc-note"><b>並行して進める:</b> ' + r.para.map(function (x) { return bookLink(kb, x[0]) + (x[3] ? '（' + esc(x[3]) + '）' : ''); }).join('、') + '</p>';
    if (r.final.length) html += '<p class="rc-note"><b>最後の仕上げ:</b> ' + r.final.map(function (x) { return bookLink(kb, x[0]); }).join('、') + '</p>';
    if (beyond) html += '<p class="rc-note">今の学力なら、このレベルのルートの本はほぼ終えている段階です。最後の 1 冊と過去問で仕上げ、物足りなければ一つ上のレベルのルートも見てください。</p>';
    html += '<p class="rc-note">' + (skipped ? '今の学力に合わせて、最初の ' + skipped + ' 冊は飛ばしています。' : '') +
      '想定学習時間は合計で約 ' + hours + ' 時間（1 周分の目安で下限に近い数字です' + (missing ? '。時間の目安が無い本が ' + missing + ' 冊あり、その分は入っていません' : '') + '）。</p>';
    if (urow && urow.no) {
      html += '<p class="rc-note"><b>' + esc(uni[0]) + 'の' + esc(s.ja) + 'の出題:</b> ' + esc(urow.no) + '</p>';
    }
    var links = [];
    if (s.routePages.indexOf(st.tier) >= 0) links.push('<a href="/' + s.id + '/routes/' + st.tier + '/">このレベルのルートを詳しく見る</a>');
    if (uni && uni[3]) links.push('<a href="/univ/' + uni[3] + '/">' + esc(uni[0]) + 'の参考書ルートと出題の特徴</a>');
    links.push('<a href="/' + s.id + '/#quiz">' + esc(s.ja) + 'の診断で進み具合を確かめる</a>');
    html += linksHtml(links);

    var item = {
      s: s.id, ja: s.ja, head: head, uni: uni ? uni[0] : null,
      first: first ? kb.books[first[0]][2] : null, firstUrl: first ? bookUrl(kb, first[0]) : null,
      books: todo.map(function (x) { return kb.books[x[0]][2]; }),
      hours: hours,
      url: s.routePages.indexOf(st.tier) >= 0 ? '/' + s.id + '/routes/' + st.tier + '/' : '/' + s.id + '/',
    };
    st.summary = (st.summary || []).filter(function (x) { return x.head !== item.head; }).concat([item]).slice(-8);

    var choices = [];
    (st.queue || []).slice(0, 2).forEach(function (x) {
      choices.push({ label: (x.track ? trackLabel(kb, x.s, x.track) : subj(kb, x.s).ja) + 'のルートも出す', value: x.s === s.id && x.track ? 'trk:' + x.track : 's:' + x.s + (x.track ? ':' + x.track : '') });
    });
    if (first) choices.push({ label: '最初の 1 冊の強みと注意点', value: 'pros:' + first[0] });
    var others = tracksOf(s, st.tier).filter(function (k) { return k !== st.track && !/^basic:/.test(k) === !/^basic:/.test(st.track); });
    if (others.length && (s.id === 'japanese' || s.id === 'science' || s.id === 'social') && !(st.queue || []).length) {
      others.slice(0, 2).forEach(function (k) { choices.push({ label: s.labels[k].short + 'も出す', value: 'trk:' + k }); });
    }
    choices.push({ label: '学力を変える', value: 'act:relv' });
    choices.push({ label: '残り時間を変える', value: 'act:retm' });
    choices.push({ label: '志望レベルを変える', value: 'act:retier' });
    if (st.summary.length > 1 || !(st.queue || []).length) choices.push({ label: 'まとめを見る', value: 'act:summary' });
    choices.push({ label: '別の科目も相談', value: 'act:subjects' });
    var tail = 'この結果は「まとめ」に入れました。' + ((st.queue || []).length ? '続けてほかの科目も出せます。' : 'ほかの科目も続けて相談すると、最後に 1 枚にまとめてコピーや LINE で送れます。') +
      '「1日3時間で間に合う？」のように聞くと、この合計時間で計算します。';
    return { messages: (msgs || []).concat([msg(html), text(tail)]), choices: choices };
  }

  /* ---------- 本について ---------- */

  function showBook(kb, st, i, lead) {
    var b = kb.books[i], s = kb.subjects[b[0]];
    var names = tiersUsing(kb, i);
    var html = (lead ? '<p>' + esc(lead) + '</p>' : '') + bookCard(kb, i);
    if (names.length) {
      html += '<p class="rc-note">' + esc(s.ja) + 'の「' + names.slice(0, 5).map(esc).join('」「') + '」' + (names.length > 5 ? 'など' : '') + 'のルートに入っています。</p>';
    } else if (s.tiers.length) {
      html += '<p class="rc-note">志望レベル別のルートには入っていませんが、同じ段階の本の 1 つとして収録しています。</p>';
    }
    st.step = 'free'; st.book = i;
    return { messages: [msg(html)], choices: bookChoices(kb, st, i) };
  }

  function fullBook(kb, i) {
    var b = kb.books[i], key = 'books:' + kb.subjects[b[0]].id;
    if (!kb.ext || !kb.ext[key]) return undefined;
    var full = null;
    (kb.ext[key].books || []).some(function (x) { if (x.id === b[1]) { full = x; return true; } return false; });
    return full;
  }

  function showPros(kb, st, i) {
    var full = fullBook(kb, i);
    if (full === undefined) return { need: ['books:' + kb.subjects[kb.books[i][0]].id] };
    st.step = 'free'; st.book = i;
    if (!full) return { messages: [text('この本の詳しい情報を読み込めませんでした。' + (hasPage(kb, i) ? '書籍ページ' : '参考書一覧のこの本の行') + 'をご覧ください。')], choices: baseChoices(st) };
    var li = function (a) { return (a || []).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join(''); };
    var html = '<p class="rc-h">' + bookLink(kb, i) + '</p>' + (full.desc ? '<p>' + esc(full.desc) + '</p>' : '') +
      (full.pros && full.pros.length ? '<p class="rc-note"><b>強み</b></p><ul class="rc-list">' + li(full.pros) + '</ul>' : '') +
      (full.cons && full.cons.length ? '<p class="rc-note"><b>注意点</b></p><ul class="rc-list">' + li(full.cons) + '</ul>' : '') +
      (full.bestFor ? '<p class="rc-note"><b>向いている人:</b> ' + esc(full.bestFor) + '</p>' : '') +
      (full.hours ? '<p class="rc-note"><b>進め方の目安:</b> ' + esc(full.hours) + '</p>' : '');
    return { messages: [msg(html)], choices: bookChoices(kb, st, i, ['pros']) };
  }

  function showHowto(kb, st, i, q) {
    var full = fullBook(kb, i);
    if (full === undefined) return { need: ['books:' + kb.subjects[kb.books[i][0]].id] };
    var b = kb.books[i];
    st.step = 'free'; st.book = i;
    var rows = [];
    if (b[7] != null) rows.push('<li>想定学習時間: <b>約' + b[7] + '時間</b>（1 周分の目安）</li>');
    if (full && full.hours) rows.push('<li>進め方の目安: ' + esc(full.hours) + '</li>');
    if (full && full.problems) rows.push('<li>分量: ' + esc(full.problems) + '</li>');
    if (full && full.pages) rows.push('<li>ページ数: ' + full.pages + 'ページ</li>');
    if (full && full.style) rows.push('<li>形式: ' + esc(full.style) + '</li>');
    var html = '<p class="rc-h">' + bookLink(kb, i) + 'の進め方と時間</p>' +
      (rows.length ? '<ul class="rc-list">' + rows.join('') + '</ul>' : '<p>この本の時間の目安はデータにありません。</p>');
    if (q && has(q, ['何周', 'なんしゅう', '周回'])) {
      html += '<p class="rc-note">何周するかはデータに持っていません。想定時間は 1 周分なので、周回するならその分を足して見積もってください。' +
        'ルートの手順（<a href="/methodology/">データの作り方</a>）では、1 冊を仕上げてから次へ進むことを前提にしています。</p>';
    }
    return { messages: [msg(html)], choices: bookChoices(kb, st, i, ['howto']) };
  }

  /**
   * ルートの並びで、その本の次（dir=1）・前（dir=-1）に来る本を数える。
   * 今相談している志望レベルのルートがあれば、それを優先する
   */
  function neighbors(kb, st, i, dir) {
    var p = prep(kb);
    var occ = (p.route[i] || []).filter(function (o) { return o.pol === 'omni' || o.pol === 'quick'; });
    var pref = occ.filter(function (o) { return st.tier && o.tier === st.tier && kb.subjects[o.si].id === st.s && (!st.track || o.track === st.track); });
    if (pref.length) occ = pref;
    var cnt = {}, tiers = {};
    occ.forEach(function (o) {
      var s = kb.subjects[o.si], seq = s.routes[o.tier][o.track][o.pol], j = o.pos + dir;
      if (j < 0 || j >= seq.length) return;
      var b = seq[j][0];
      if (b === i) return;
      cnt[b] = (cnt[b] || 0) + 1;
      var t = tierOf(s, o.tier); (tiers[b] = tiers[b] || {})[t ? t.name : o.tier] = 1;
    });
    return {
      list: Object.keys(cnt).map(Number).sort(function (a, b) { return cnt[b] - cnt[a] || (kb.books[a][5] || 0) - (kb.books[b][5] || 0); }).slice(0, 4),
      cnt: cnt, tiers: tiers, scoped: pref.length > 0,
    };
  }

  function showNeighbor(kb, st, i, dir) {
    var b = kb.books[i], s = kb.subjects[b[0]];
    var nb = neighbors(kb, st, i, dir);
    st.step = 'free'; st.book = i;
    var word = dir > 0 ? '次' : '前';
    var html;
    if (nb.list.length) {
      var t = nb.scoped ? tierOf(s, st.tier) : null;
      html = '<p>' + bookLink(kb, i) + 'の' + word + 'に来る本です（' + (t ? '今相談している「' + esc(t.name) + '」のルートでの並び' : 'このサイトのルートでの並び。多く使われている順') + '）。</p>' +
        bookList(kb, nb.list, function (j) {
          var names = Object.keys(nb.tiers[j]);
          return t ? '' : esc(names.slice(0, 3).join('／') + (names.length > 3 ? ' ほか' : '')) + 'のルート';
        });
      if (dir < 0) html += '<p class="rc-note">この本が難しすぎると感じたら、ここに挙げた本から入ると段差が小さくなります。</p>';
    } else {
      /* ルートの端・並行して進める本・ルートに無い本: 同じ段階で難易度が隣の本を挙げる */
      var alt = shiftDiff(kb, i, dir);
      var occ = prep(kb).route[i] || [];
      var inSeq = occ.some(function (x) { return x.pol === 'omni' || x.pol === 'quick'; });
      var para = !inSeq && occ.some(function (x) { return x.pol === 'para'; });
      var fin = !inSeq && !para && occ.length > 0;
      if (para) html = '<p>' + bookLink(kb, i) + 'は、このサイトのルートでは本線と<b>並行して進める本</b>として入っています（単語帳などは前後の順番を決めず、毎日少しずつ続けます）。</p>';
      else if (fin) html = '<p>' + bookLink(kb, i) + 'は、このサイトのルートでは<b>最後の仕上げ</b>に使う本です。' + (dir > 0 ? 'この後は志望校の過去問です。' : '') + '</p>';
      else if (inSeq) html = '<p>' + bookLink(kb, i) + 'は、このサイトのルートでは' + (dir > 0 ? '最後' : '最初') + 'に置いている本です。' + (dir > 0 ? 'この後は志望校の過去問に進むのが基本です。' : '') + '</p>';
      else html = '<p>' + bookLink(kb, i) + 'は、志望レベル別のルートに入っていない本です。</p>';
      html += '<p>同じ「' + esc(stageLabel(kb, i)) + '」で難易度が' + (dir > 0 ? '少し高い' : '少し低い') + '本を挙げます。' + (dir > 0 ? 'もう 1 冊重ねるならこちらです。' : '') + '</p>';
      html += alt.length ? bookList(kb, alt) : '<p class="rc-note">同じ段階で' + (dir > 0 ? '難しい' : 'やさしい') + '本はほかに収録していません。</p>';
      if (dir > 0 && s.tiers.length) html += linksHtml(['<a href="/' + s.id + '/#route">' + esc(s.ja) + 'のルート一覧を見る</a>']);
    }
    var choices = nb.list.slice(0, 2).map(function (j) { return { label: kb.books[j][2] + 'について', value: 'book:' + j }; });
    return { messages: [msg(html)], choices: choices.concat(bookChoices(kb, st, i, [dir > 0 ? 'next' : 'prev', 'alt']).slice(0, 4)) };
  }

  /** 同じ段階（同じ分野）で、難易度が上（dir=1）・下（dir=-1）の本を近い順に */
  function shiftDiff(kb, i, dir) {
    var b = kb.books[i], d = b[5] == null ? 5 : b[5];
    var list = [];
    kb.books.forEach(function (x, j) {
      if (j === i || x[0] !== b[0] || x[4] !== b[4] || (b[11] && x[11] !== b[11]) || x[5] == null) return;
      if (dir > 0 ? x[5] > d : x[5] < d) list.push(j);
    });
    var p = prep(kb);
    list.sort(function (a, c) {
      return Math.abs(kb.books[a][5] - d) - Math.abs(kb.books[c][5] - d) || (p.route[c] || []).length - (p.route[a] || []).length;
    });
    return list.slice(0, 4);
  }

  function showShift(kb, st, i, dir) {
    var list = shiftDiff(kb, i, dir);
    st.step = 'free'; st.book = i;
    var b = kb.books[i];
    if (!list.length) {
      return { messages: [msg('<p>' + bookLink(kb, i) + '（難易度 ' + (b[5] != null ? b[5] + '/10' : '不明') + '）と同じ「' + esc(stageLabel(kb, i)) + '」で、これより' + (dir > 0 ? '難しい' : 'やさしい') + '本は収録していません。</p>' +
        (dir < 0 ? '<p>' + bookLink(kb, i) + 'の前に、ひとつ前の段階の本で土台を作る手があります。</p>' : ''))],
        choices: [{ label: 'この本の' + (dir > 0 ? '次' : '前') + 'にやる本', value: (dir > 0 ? 'nx:' : 'pv:') + i }].concat(bookChoices(kb, st, i, ['next', 'prev']).slice(0, 3)) };
    }
    var html = '<p>' + bookLink(kb, i) + '（難易度 ' + (b[5] != null ? b[5] + '/10' : '不明') + '）と同じ「' + esc(stageLabel(kb, i)) + '」で、' + (dir > 0 ? '難しい' : 'やさしい') + '本を難易度の近い順に挙げます。</p>' +
      bookList(kb, list, function (j) { return usingNote(kb, j); });
    var choices = [{ label: kb.books[list[0]][2] + 'と比べる', value: 'cmp:' + i + ':' + list[0] }];
    return { messages: [msg(html)], choices: choices.concat(bookChoices(kb, st, i, ['alt']).slice(0, 4)) };
  }

  function showAlts(kb, st, i) {
    var b = kb.books[i];
    var list = [];
    kb.books.forEach(function (x, j) {
      if (j !== i && x[0] === b[0] && x[4] === b[4] && (!b[11] || x[11] === b[11])) list.push(j);
    });
    var p = prep(kb);
    list.sort(function (a, c) {
      var da = Math.abs((kb.books[a][5] || 0) - (b[5] || 0)), dc = Math.abs((kb.books[c][5] || 0) - (b[5] || 0));
      return da - dc || (p.route[c] || []).length - (p.route[a] || []).length || (kb.books[c][9] || 0) - (kb.books[a][9] || 0);
    });
    list = list.slice(0, 4);
    st.step = 'free'; st.book = i;
    if (!list.length) return { messages: [text('同じ段階の本はほかに収録していません。')], choices: bookChoices(kb, st, i, ['alt']) };
    var html = '<p>' + bookLink(kb, i) + 'と同じ「' + esc(stageLabel(kb, i)) + '」の本を、難易度の近い順に挙げます。</p>' +
      bookList(kb, list, function (j) { return usingNote(kb, j); });
    var choices = list.slice(0, 2).map(function (j) {
      return { label: kb.books[j][2] + 'と比べる', value: 'cmp:' + i + ':' + j };
    });
    return { messages: [msg(html)], choices: choices.concat(bookChoices(kb, st, i, ['alt']).slice(0, 3)) };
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
      row('ルート', function (b, i) { var n = tiersUsing(kb, i); return n.length ? esc(n.slice(0, 3).join('／') + (n.length > 3 ? ' ほか' : '')) : '—'; }) +
      row('向いている人', function (b) { return esc(b[8] || '—'); }) +
      '</tbody></table></div>';
    var diff;
    if (A[0] !== C[0] || A[4] !== C[4]) {
      diff = '科目か段階が違う本どうしです。役割が違うので、どちらか一方を選ぶ比べ方にはなりません。それぞれの段階で 1 冊ずつ選んでください。';
    } else if (A[5] != null && C[5] != null && A[5] !== C[5]) {
      diff = (A[5] < C[5] ? A[2] : C[2]) + 'のほうがやさしい本です。基礎に不安があればそちらから始め、もう一方を次の段階に使う手もあります。';
    } else {
      diff = '難易度は同じ帯です。どちらか 1 冊を選んで仕上げれば十分で、両方を買う必要はありません。「向いている人」が自分に近いほうを選んでください。';
    }
    html += '<p class="rc-note">' + esc(diff) + '</p>' + linksHtml(['<a href="/compare/?a=' + encodeURIComponent(kb.subjects[A[0]].id + ':' + A[1]) + '&amp;b=' + encodeURIComponent(kb.subjects[C[0]].id + ':' + C[1]) + '">比較ページで詳しく見る</a>']);
    st.step = 'free';
    return { messages: [msg(html)], choices: [{ label: A[2] + 'の強みと注意点', value: 'pros:' + a }, { label: C[2] + 'の強みと注意点', value: 'pros:' + c }].concat(baseChoices(st).slice(-2)) };
  }

  /* ---------- 段階ごとのおすすめ ---------- */

  /**
   * 段階のおすすめを並べる。ルートで使われている本を先に（志望レベルが分かればそのレベルのルートを優先）、
   * 学力が分かれば難易度の合う本を先にする。o = { si, stage, track, tier, level, topic, off, attr }
   */
  function stageBooks(kb, o) {
    var p = prep(kb), lab = o.track ? kb.sl && kb.sl[String(o.track).replace(/^basic:/, '')] : null;
    var list = [];
    kb.books.forEach(function (b, i) {
      if (b[0] !== o.si || (o.stage && b[4] !== o.stage)) return;
      if (lab && b[11] && b[11] !== lab && b[11] !== '総合') return;
      list.push(i);
    });
    if (o.topic) {
      var tp = list.filter(function (i) { return p.bookKeys[i].some(function (k) { return k.indexOf(o.topic) >= 0; }); });
      if (tp.length) list = tp;
    }
    var band = o.level == null ? null : [[1, 4], [3, 6], [5, 10]][o.level];
    var score = function (i) {
      var occ = (p.route[i] || []).filter(function (x) { return !o.track || x.track === o.track || x.track === 'basic:' + o.track; });
      var inT = o.tier ? occ.filter(function (x) { return x.tier === o.tier; }).length : 0;
      var d = kb.books[i][5];
      var inBand = band && d != null && d >= band[0] && d <= band[1] ? 1 : 0;
      return inT * 1000 + inBand * 300 + Math.min(occ.length, 30) * 10;
    };
    list.sort(function (a, b) { return score(b) - score(a) || (kb.books[a][5] || 9) - (kb.books[b][5] || 9); });
    return list;
  }

  function showStage(kb, st, o) {
    var s = kb.subjects[o.si];
    var list = stageBooks(kb, o);
    st.step = 'free';
    st.stg = { si: o.si, stage: o.stage, track: o.track || '', tier: o.tier || '', level: o.level == null ? null : o.level, topic: o.topic || '' };
    var stName = o.stage ? s.stages[o.stage] : '';
    var trName = o.track ? trackLabel(kb, s.id, o.track) : '';
    var t = o.tier ? tierOf(s, o.tier) : null;
    if (!list.length) {
      return { messages: [text((trName || s.ja) + 'の「' + stName + '」の本は収録していません。')], choices: [{ label: s.ja + 'のルートを相談', value: 's:' + s.id }].concat(baseChoices(st).slice(-2)) };
    }
    var off = o.off || 0, page = list.slice(off, off + 5);
    var head = (trName || s.ja) + (stName ? '・' + stName : '') + 'のおすすめ' + (o.topic ? '（「' + o.topic + '」を書名に含む本）' : '');
    var how = t ? '「' + t.name + '」のルートで使う本を先に、' : 'このサイトのルートで多く使われている順に、';
    if (o.level != null) how += '今の学力（' + LEVELS[o.level].b + '）に合う難易度の本を優先して';
    else how += '同じなら難易度のやさしい順に';
    var html = '<p class="rc-h">' + esc(head) + '</p><p class="rc-note">' + esc(how) + '並べています（全 ' + list.length + ' 冊中 ' + (off + 1) + '〜' + (off + page.length) + ' 冊目）。</p>' +
      bookList(kb, page, function (i) { return usingNote(kb, i, o.track && kb.subjects[o.si].labels[o.track] ? o.track : null); });
    var first = page[0];
    if (first != null && kb.books[first][8]) html += '<p class="rc-note"><b>' + esc(kb.books[first][2]) + 'が向いている人:</b> ' + esc(kb.books[first][8]) + '</p>';
    var links = [];
    if (o.stage && (s.osusume || []).indexOf(o.stage) >= 0) links.push('<a href="/' + s.id + '/osusume/#stage-' + o.stage + '">' + esc(s.ja) + 'の「' + esc(stName) + '」のおすすめを図鑑で見る</a>');
    else links.push('<a href="/' + s.id + '/books/">' + esc(s.ja) + 'の参考書一覧（' + s.count + '冊）</a>');
    html += linksHtml(links);
    html += '<p class="rc-note">1 冊を選んで仕上げれば十分です。迷ったら上の 2 冊を比べてください。</p>';
    var enc = function (extra) {
      var x = { stage: o.stage || '', track: o.track || '', tier: o.tier || '', off: 0 };
      Object.keys(extra || {}).forEach(function (k) { x[k] = extra[k]; });
      return 'stg:' + o.si + '.' + x.stage + '.' + x.track + '.' + x.tier + '.' + x.off;
    };
    var choices = [];
    if (page.length >= 2) choices.push({ label: '上の 2 冊を比べる', value: 'cmp:' + page[0] + ':' + page[1] });
    if (first != null) choices.push({ label: kb.books[first][2] + 'の強みと注意点', value: 'pros:' + first });
    if (list.length > off + 5) choices.push({ label: '続きを見る（' + (off + 6) + '冊目〜）', value: enc({ off: off + 5 }) });
    if (!o.tier && s.tiers.length) choices.push({ label: '志望レベルで絞る', value: 'act:stgtier' });
    if (s.tiers.length) choices.push({ label: s.ja + 'のルートを相談', value: 's:' + s.id + (o.track && s.labels[o.track] ? ':' + o.track : '') });
    return { messages: [msg(html)], choices: choices.concat(baseChoices(st).slice(-1)) };
  }

  /** 本の性質（音声つき・薄い…）で絞る。科目の配信データの説明・強みを見る */
  function showAttr(kb, st, attr, o) {
    var s = kb.subjects[o.si], key = 'books:' + s.id;
    if (!kb.ext || !kb.ext[key]) return { need: [key] };
    var full = {};
    (kb.ext[key].books || []).forEach(function (x) { full[x.id] = x; });
    var list = stageBooks(kb, o);
    var rows = [];
    if (attr.re) {
      list.forEach(function (i) {
        var f = full[kb.books[i][1]] || {};
        var hit = null;
        (f.pros || []).concat([f.desc || '', f.style || '']).some(function (t) { if (attr.re.test(t)) { hit = t; return true; } return false; });
        if (hit) rows.push({ i: i, why: hit });
      });
    } else {
      rows = list.map(function (i) { var f = full[kb.books[i][1]] || {}; return { i: i, v: attr.sort({ pages: f.pages, h: kb.books[i][7], year: kb.books[i][9] }), f: f }; })
        .filter(function (x) { return isFinite(x.v); })
        .sort(function (a, b) { return a.v - b.v; })
        .map(function (x) { return { i: x.i, why: [x.f.pages ? x.f.pages + 'ページ' : '', kb.books[x.i][7] != null ? '想定 約' + kb.books[x.i][7] + '時間' : '', kb.books[x.i][9] ? kb.books[x.i][9] + '年' : ''].filter(Boolean).join('・') }; });
    }
    st.step = 'free';
    var stName = o.stage ? s.stages[o.stage] : '';
    var where = (o.track ? trackLabel(kb, s.id, o.track) : s.ja) + (stName ? 'の「' + stName + '」' : '');
    if (!rows.length) {
      var r = showStage(kb, st, o);
      r.messages.unshift(text('本の説明・強みの中で「' + attr.label + '」に当たる記述のある' + where + 'の本は見つかりませんでした。代わりに、ルートでよく使う本を挙げます。'));
      return r;
    }
    rows = rows.slice(0, 5);
    var html = '<p class="rc-h">' + esc(where) + '・' + esc(attr.label) + '</p>' +
      '<p class="rc-note">' + (attr.re ? '各本の説明・強みに書いてあることから選んでいます（' + esc(attr.label) + 'に当たる記述を引用）。' : '各本のデータ（ページ数・想定時間・刊行年）で並べています。') + '</p>' +
      '<ol class="rc-route">' + rows.map(function (x) {
        return '<li>' + bookLink(kb, x.i) + '<span class="rc-route__n">' + shortFacts(kb, x.i) + '</span><span class="rc-route__n">' + (attr.re ? '「' + esc(x.why) + '」' : esc(x.why)) + '</span></li>';
      }).join('') + '</ol>';
    var choices = rows.length >= 2 ? [{ label: '上の 2 冊を比べる', value: 'cmp:' + rows[0].i + ':' + rows[1].i }] : [];
    choices.push({ label: kb.books[rows[0].i][2] + 'の強みと注意点', value: 'pros:' + rows[0].i });
    return { messages: [msg(html)], choices: choices.concat(baseChoices(st).slice(-2)) };
  }

  /* ---------- 大学 ---------- */

  function showUni(kb, st, ui, pre, msgs) {
    var u = kb.unis[ui];
    st.uni = ui;
    var rows = Object.keys(u[4]).map(function (k) {
      var s = kb.subjects[k], t = tierOf(s, u[4][k][0]);
      return t ? '<li><b>' + esc(s.ja) + '</b>: ' + esc(t.name) + 'のルート</li>' : '';
    }).join('');
    var html = '<p class="rc-h">' + esc(u[0]) + (u[2] ? '（' + esc(u[2]) + '）' : '') + '</p>' +
      (rows ? '<p class="rc-note">このサイトでは、科目ごとに次のレベルのルートを当てています。</p><ul class="rc-list">' + rows + '</ul>' : '') +
      (u[3] ? linksHtml(['<a href="/univ/' + u[3] + '/">' + esc(u[0]) + 'の参考書ルートと出題の特徴</a>']) : '') +
      '<p class="rc-note">出題科目・配点は年度で変わります。必ず大学の募集要項で確かめてください。</p>';
    msgs = (msgs || []).concat([msg(html)]);
    if (pre && pre.s && u[4][prep(kb).sub[pre.s]]) {
      st.pre = { track: pre.track, level: pre.level, time: pre.time, tier: pre.tier };
      return chooseSubject(kb, st, pre.s, msgs);
    }
    if (pre) st.pre = { level: pre.level, time: pre.time, tier: pre.tier };
    st.step = 'free';
    var choices = Object.keys(u[4]).filter(function (k) { return kb.subjects[k].tiers.length && tierOf(kb.subjects[k], u[4][k][0]); })
      .map(function (k) { return { label: kb.subjects[k].ja + 'のルートを出す', value: 's:' + kb.subjects[k].id }; });
    choices.push({ label: '科目ごとの出題の特徴', value: 'ux:' + ui + ':' });
    return { messages: msgs.concat([text('どの科目のルートを出しますか？')]), choices: choices.concat([{ label: '最初から', value: 'act:restart' }]) };
  }

  /** 2 校を並べる（科目ごとにこのサイトが当てているルートのレベル）。どちらが良いかは決めない */
  function showUniCompare(kb, st, a, c, sid) {
    var A = kb.unis[a], C = kb.unis[c];
    var keys = Object.keys(A[4]).concat(Object.keys(C[4]).filter(function (k) { return !A[4][k]; })).sort(function (x, y) { return x - y; });
    var cell = function (u, k) { var t = u[4][k] && tierOf(kb.subjects[k], u[4][k][0]); return t ? esc(t.name) : '—'; };
    var head = function (u) { return u[3] ? '<a href="/univ/' + u[3] + '/">' + esc(u[0]) + '</a>' : esc(u[0]); };
    var html = '<p>2 校で、このサイトが科目ごとに当てているルートのレベルを並べます。</p><div class="rc-tbl"><table><thead><tr><th></th><th>' + head(A) + '</th><th>' + head(C) + '</th></tr></thead><tbody>' +
      '<tr><th>区分</th><td>' + esc(A[2] || '—') + '</td><td>' + esc(C[2] || '—') + '</td></tr>' +
      keys.map(function (k) { return '<tr><th>' + esc(kb.subjects[k].ja) + '</th><td>' + cell(A, k) + '</td><td>' + cell(C, k) + '</td></tr>'; }).join('') +
      '</tbody></table></div><p class="rc-note">どちらの大学が良いかは、このサイトのデータでは決められません。学部・入試方式で出題科目と配点が変わるので、募集要項で確かめてください。</p>';
    st.step = 'free';
    var ch = [];
    [a, c].forEach(function (ui) {
      var u = kb.unis[ui];
      if (sid && u[4][prep(kb).sub[sid]]) ch.push({ label: u[0] + 'の' + subj(kb, sid).ja + 'のルート', value: 'ur:' + ui + ':' + sid });
      ch.push({ label: u[0] + 'の出題の特徴', value: 'ux:' + ui + ':' + (sid && UNI_DATA[sid] && u[4][prep(kb).sub[sid]] ? sid : '') });
    });
    return { messages: [msg(html)], choices: ch.concat(baseChoices(st).slice(-1)) };
  }

  /** 出版社の本（ルートでよく使われる順）。科目が分かればその科目だけ */
  function showPublisher(kb, st, pub, si) {
    var p = prep(kb);
    var list = [];
    kb.books.forEach(function (b, i) { if (norm(b[3]) === pub.key && (si == null || b[0] === si)) list.push(i); });
    list.sort(function (x, y) { return (p.route[y] || []).length - (p.route[x] || []).length || (kb.books[y][9] || 0) - (kb.books[x][9] || 0); });
    st.step = 'free';
    var name = pub.name;
    if (!list.length) return { messages: [text(name + 'の本は' + (si != null ? kb.subjects[si].ja + 'には' : '') + '載っていません。')], choices: baseChoices(st) };
    var used = list.filter(function (i) { return (p.route[i] || []).length; });
    var show = (used.length ? used : list).slice(0, 8);
    var html = '<p>' + esc(name) + 'の本は、' + (si != null ? esc(kb.subjects[si].ja) + 'に' : 'このサイトに') + ' ' + list.length + ' 冊載っています。' + (used.length ? 'ルートでよく使われる順に並べます。' : '') + '</p>' +
      '<ul class="rc-list">' + show.map(function (i) { return '<li>' + bookLink(kb, i) + '<span class="rc-note">（' + esc(kb.subjects[kb.books[i][0]].ja + '・' + (stageLabel(kb, i) || '')) + '）</span></li>'; }).join('') + '</ul>' +
      (list.length > show.length ? '<p class="rc-note">ほかの本は、各科目の参考書一覧で出版社を選ぶと出せます。</p>' : '');
    var subs = {};
    list.forEach(function (i) { subs[kb.books[i][0]] = 1; });
    var ch = si == null && Object.keys(subs).length > 1 ? Object.keys(subs).map(function (k) { return { label: kb.subjects[k].ja + 'の本だけ', value: 'ex:' + pub.name + 'の' + kb.subjects[k].ja }; }) : [];
    return { messages: [msg(html)], choices: ch.slice(0, 6).concat(show.slice(0, 2).map(function (i) { return { label: kb.books[i][2] + 'について', value: 'book:' + i }; })).concat(baseChoices(st).slice(-1)) };
  }

  /** 文の中の出版社名。書誌の表記（「駿台文庫」）の頭だけ（「駿台」）でもよい */
  function findPublisher(kb, q) {
    var p = prep(kb);
    if (!p.pubs) {
      var seen = {};
      p.pubs = [];
      kb.books.forEach(function (b) { var k = norm(b[3]); if (k.length >= 2 && !seen[k]) { seen[k] = 1; p.pubs.push({ key: k, name: b[3] }); } });
      p.pubs.sort(function (a, b) { return b.key.length - a.key.length; });
    }
    var r = q.replace(/(から出てる|から出ている|が出してる|の本|の参考書|の問題集|の|は|って)+$/, '');
    for (var i = 0; i < p.pubs.length; i++) if (contains(q, p.pubs[i].key)) return p.pubs[i];
    if (r.length >= 2) for (var j = 0; j < p.pubs.length; j++) if (p.pubs[j].key.indexOf(r) === 0 && r.length >= p.pubs[j].key.length - 2) return p.pubs[j];
    return null;
  }

  /** 大学 × 科目の出題の特徴（科目の配信データ unis.json の no・fx・time など） */
  function showUniExam(kb, st, ui, sid) {
    var u = kb.unis[ui];
    st.uni = ui;
    var avail = Object.keys(u[4]).map(function (k) { return kb.subjects[k]; }).filter(function (s) { return UNI_DATA[s.id]; });
    if (!sid) {
      st.step = 'free';
      return { messages: [text(u[0] + 'のどの科目の出題を見ますか？')], choices: avail.map(function (s) { return { label: s.ja, value: 'ux:' + ui + ':' + s.id }; }) };
    }
    var s = subj(kb, sid), si = prep(kb).sub[sid];
    if (!UNI_DATA[sid] || !u[4][si]) {
      st.step = 'free';
      return { messages: [text(u[0] + 'の' + (s ? s.ja : '') + 'の出題データは持っていません。')], choices: avail.map(function (x) { return { label: x.ja + 'の出題', value: 'ux:' + ui + ':' + x.id }; }).concat(baseChoices(st).slice(-1)) };
    }
    var row = uniRow(kb, sid, u[0]);
    if (row === undefined) return { need: ['unis:' + sid] };
    st.step = 'free';
    if (!row || !row.no) return { messages: [text(u[0] + 'の' + s.ja + 'の出題データは持っていません。')], choices: [{ label: s.ja + 'のルートを出す', value: 'ur:' + ui + ':' + sid }].concat(baseChoices(st).slice(-1)) };
    var facts = [];
    if (sid === 'english' && row.fx && row.fx.length) facts.push('よく出る形式: ' + row.fx.join('・'));
    if (sid === 'japanese') {
      var parts = [['g', '現代文'], ['k', '古文'], ['kan', '漢文']].filter(function (x) { return row[x[0]]; }).map(function (x) { return x[1]; });
      if (parts.length) facts.push('出題分野: ' + parts.join('・'));
    }
    if (sid === 'science') {
      var sc = [['p', '物理'], ['c', '化学'], ['b', '生物'], ['g', '地学']].filter(function (x) { return row[x[0]]; }).map(function (x) { return x[1]; });
      if (sc.length) facts.push('選べる科目: ' + sc.join('・') + (row.need ? '（' + row.need + '科目）' : ''));
      ['fix', 'med', 'bun'].forEach(function (k) { if (row[k]) facts.push(row[k]); });
    }
    if (sid === 'social') {
      var sl = ['nihonshi', 'sekaishi', 'chiri', 'kokyo', 'seikei', 'rinri'].filter(function (k) { return row[k]; }).map(function (k) { return kb.sl[k]; });
      if (sl.length) facts.push('選べる科目: ' + sl.join('・'));
    }
    if (row.time) facts.push('試験の形: ' + row.time);
    var t = tierOf(s, u[4][si][0]);
    var html = '<p class="rc-h">' + esc(u[0]) + 'の' + esc(s.ja) + 'の出題</p><p>' + esc(row.no) + '</p>' +
      (facts.length ? '<ul class="rc-list">' + facts.map(function (f) { return '<li>' + esc(f) + '</li>'; }).join('') + '</ul>' : '') +
      (t ? '<p class="rc-note">このサイトでは「' + esc(t.name) + '」のルートを当てています。</p>' : '') +
      (u[3] ? linksHtml(['<a href="/univ/' + u[3] + '/">' + esc(u[0]) + 'の参考書ルートと出題の特徴</a>']) : '') +
      '<p class="rc-note">出題形式・配点・試験時間は年度で変わります。必ず大学の募集要項と過去問で確かめてください。</p>';
    var choices = [];
    if (s.tiers.length && t) choices.push({ label: u[0] + 'の' + s.ja + 'ルートを出す', value: 'ur:' + ui + ':' + sid });
    avail.filter(function (x) { return x.id !== sid; }).slice(0, 4).forEach(function (x) { choices.push({ label: x.ja + 'の出題', value: 'ux:' + ui + ':' + x.id }); });
    return { messages: [msg(html)], choices: choices.concat(baseChoices(st).slice(-1)) };
  }

  /* ---------- よくある質問・その他 ---------- */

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
    return { messages: [msg('<p class="rc-h">' + esc(f[0]) + '</p><p>' + esc(f[1]) + '</p>')], choices: [{ label: 'ほかの質問', value: 'act:faq' }].concat(baseChoices(st).slice(0, -1)) };
  }

  var EXAMPLES = [
    ['明治の英語のルート', '大学名と科目で、その大学に合うルートを出します'],
    ['偏差値45で高2、MARCH志望の数学', '学力・残り時間もまとめて読み取ります'],
    ['シス単とターゲット1900どっち？', '2 冊を並べて比べます'],
    ['日本史の一問一答のおすすめ', '段階ごとのおすすめを、ルートで使う順に'],
    ['ポレポレの前にやる本は？', 'ルートでの前後の本'],
    ['東大の数学の特徴', '大学ごとの出題の特徴'],
    ['音声付きの英単語帳', '本の説明から性質で絞ります'],
  ];
  function showHelp(kb, st, lead) {
    st.step = 'free';
    var html = '<p>' + esc(lead || 'このサイトのデータ（参考書 ' + kb.books.length + ' 冊・大学 ' + kb.unis.length + ' 校・ルート・解説記事）だけを使って答えます。AI ではないので、データに無いことは「分かりません」と答えます。') + '</p>' +
      '<p class="rc-note"><b>こんな聞き方ができます</b></p><ul class="rc-list">' +
      EXAMPLES.map(function (e) { return '<li>「' + esc(e[0]) + '」… ' + esc(e[1]) + '</li>'; }).join('') + '</ul>' +
      '<p class="rc-note">続けて「次の本は？」「何時間かかる？」「もっと簡単な本は？」と聞くと、直前の本について答えます。</p>';
    return { messages: [msg(html)], choices: EXAMPLES.slice(0, 5).map(function (e) { return { label: e[0], value: 'ex:' + e[0] }; }).concat([{ label: '科目から選ぶ', value: 'act:subjects' }]) };
  }

  function showHours(kb, st) {
    st.step = 'free';
    return {
      messages: [msg('<p>各参考書の「想定時間」は、1 周分の目安です。復習の周回・過去問演習・学校の課題は入っていないので、<b>下限に近い数字</b>として読んでください。ルートを出すと、その並びの合計時間も出します。</p>' +
        '<p class="rc-note">ルートを出したあとに「1日3時間で間に合う？」「あと4か月しかない」と入力すると、合計時間から 1 日あたり・何か月かを計算します。</p>' +
        linksHtml(['<a href="/methodology/">想定時間の出し方（データの作り方）</a>']))],
      choices: [{ label: '自分のルートの合計時間を出す', value: 'act:subjects' }].concat(baseChoices(st).slice(-1)),
    };
  }

  /** ルートの合計時間を、1 日の時間・残り月数で割る（割り算だけ。合否は言わない） */
  function showPace(kb, st, o) {
    var items = st.summary || [];
    var cur = items.filter(function (x) { return x.s === st.s; }).slice(-1)[0] || items[items.length - 1];
    var total = items.reduce(function (a, x) { return a + (x.hours || 0); }, 0);
    st.step = 'free';
    var lines = [];
    var H = cur.hours;
    var fmt = function (n) { return Math.round(n * 10) / 10; };
    if (o.daily) {
      var days = Math.ceil(H / o.daily);
      lines.push('「' + cur.head + '」の想定 約' + H + '時間を、1日 ' + o.daily + ' 時間で進めると <b>約 ' + days + ' 日（約 ' + fmt(days / 30) + ' か月）</b>で 1 周です。');
      if (items.length > 1) {
        var d2 = Math.ceil(total / o.daily);
        lines.push('相談した ' + items.length + ' 科目の合計 約' + total + '時間を同じ 1 日 ' + o.daily + ' 時間でこなすと、約 ' + d2 + ' 日（約 ' + fmt(d2 / 30) + ' か月）です。');
      }
      if (o.months) {
        var need = fmt(H / (o.months * 30));
        lines.push('残り ' + o.months + ' か月で 1 周するなら、この科目だけで 1 日あたり約 ' + need + ' 時間が要ります（1日 ' + o.daily + ' 時間の予定' + (need <= o.daily ? 'に収まる計算です' : 'を超えます。精選型に切り替えるか、ルートの冊数を減らす相談をしてください') + '）。');
      }
    } else if (o.months) {
      lines.push('「' + cur.head + '」の想定 約' + H + '時間を、残り ' + o.months + ' か月（約 ' + o.months * 30 + ' 日）で 1 周するなら、<b>1 日あたり約 ' + fmt(H / (o.months * 30)) + ' 時間</b>です。');
      if (items.length > 1) lines.push('相談した ' + items.length + ' 科目の合計 約' + total + '時間なら、1 日あたり約 ' + fmt(total / (o.months * 30)) + ' 時間です。');
    }
    var html = '<p>' + lines.join('</p><p>') + '</p><p class="rc-note">想定時間は 1 周分の目安で、復習の周回・過去問・学校の課題は入っていません。実際にはこれより多くかかると見てください。</p>';
    var choices = [];
    if (st.s && st.tier && st.track && st.time !== 'short') choices.push({ label: '時短・精選型で出し直す', value: 'tm:short' });
    return { messages: [msg(html)], choices: choices.concat(baseChoices(st)) };
  }

  function showArticles(kb, st, q, si) {
    var scored = kb.articles.map(function (a, i) {
      var t = norm(a[0] + a[3]), sc = 0;
      for (var n = 2; n <= 4; n++) for (var k = 0; k + n <= q.length; k++) {
        var g = q.substr(k, n);
        if (/^[\x00-\x7f]+$/.test(g) && (n < 4 || !/^[a-z0-9]+$/.test(g))) continue; /* 英字の切れ端（「er」「<im」）では当てない */
        if (t.indexOf(g) >= 0) sc += n;
      }
      if (si != null && a[2] === kb.subjects[si].id) sc += 4;
      if (si != null && a[2] && a[2] !== kb.subjects[si].id) sc -= 6;
      return { i: i, sc: sc };
    }).filter(function (x) { return x.sc >= 8; }).sort(function (a, b) { return b.sc - a.sc; }).slice(0, 3);
    return scored.map(function (x) { return kb.articles[x.i]; });
  }

  function summary(kb, st) {
    var items = st.summary || [];
    st.step = 'free';
    if (!items.length) return { messages: [text('まだまとめに入ったルートはありません。科目を選んでルートを出すと、ここに入ります。')], choices: subjectChoices(kb) };
    var total = items.reduce(function (a, x) { return a + (x.hours || 0); }, 0);
    var html = '<p class="rc-h">相談のまとめ</p>' + items.map(function (x) {
      return '<div class="rc-sum"><b>' + esc(x.head) + '</b>' + (x.uni ? '<span>志望校: ' + esc(x.uni) + '</span>' : '') +
        (x.first ? '<span>最初の 1 冊: <a href="' + x.firstUrl + '">' + esc(x.first) + '</a></span>' : '') +
        '<span>' + esc(x.books.join(' → ')) + '</span><span>想定 約' + x.hours + '時間・<a href="' + x.url + '">ルートの詳細</a></span></div>';
    }).join('') + (items.length > 1 ? '<p class="rc-note">' + items.length + ' 科目の想定時間の合計: 約' + total + '時間（1 周分の目安）</p>' : '');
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

  /* ---------- 自由入力 ---------- */

  var SMALLTALK = [
    ['hello', /^(こんにちは|こんばんは|おはよう|おはようございます|はじめまして|はろー|hello|hi|やあ|どうも|よろしく|よろしくおねがいします)$/],
    ['thanks', /(ありがとう|ありがと|助かり|たすかり|サンキュー|さんきゅー|thanks|thankyou|thx|感謝)/],
    ['help', /(何ができ|なにができ|何を聞け|なにを聞け|使い方|つかいかた|ヘルプ|へるぷ|help|どうやって使|何ができる|機能)/],
    ['ai', /(aiですか|aiなの|ai$|chatgpt|gpt|人間|ロボット|ろぼっと|botですか|あなたは誰|あなたはだれ|君は誰)/],
    ['bye', /^(さようなら|さよなら|ばいばい|おやすみ|またね|終わり|おわり)$/],
    ['ok', /^(はい|うん|ok|おけ|了解|りょうかい|わかった|分かった|なるほど|いいね|すごい|へー|ふーん|いいえ|いや|ううん)$/],
  ];

  /*
   * つらい気持ちを打ち明けられたとき。参考書の話に戻さず、公的な相談窓口を先に出す。
   * 番号は文部科学省「24時間子供SOSダイヤル」と厚生労働省「まもろうよ こころ」（2026-12-06 確認）。
   */
  var CRISIS = /(死にたい|しにたい|死のう|しのう|消えたい|きえたい|自殺|じさつ|いなくなりたい|生きるのが(つら|辛|しんど|嫌|いや)|生きてる意味|生きている意味|生きる意味がな|死んだほうが|しんだほうが|死ねたら|リスカ|リストカット|自傷)/;
  function showCrisis(st) {
    st.step = 'free';
    var html = '<p>話してくれてありがとうございます。この窓口は参考書の案内しかできませんが、つらい気持ちをひとりで抱えなくて大丈夫です。今すぐ話を聞いてくれる窓口があります。</p>' +
      '<ul class="rc-list">' +
      '<li><a href="tel:0120078310">24時間子供SOSダイヤル 0120-0-78310</a><br>文部科学省の窓口。無料・夜間や休日も 24 時間つながります（一部の IP 電話からはつながりません）。</li>' +
      '<li><a href="https://www.mhlw.go.jp/mamorouyokokoro/" target="_blank" rel="noopener noreferrer">まもろうよ こころ（厚生労働省）</a><br>電話のほか、LINE などの SNS で相談できる窓口の一覧です。</li>' +
      '</ul>' +
      '<p>家族や学校の先生、保健室の先生など、身近な大人に話すこともできます。命の危険が迫っているときは 119 番に電話してください。</p>';
    return { messages: [msg(html)], choices: [{ label: '勉強の相談に戻る', value: 'act:subjects' }] };
  }

  function freeText(kb, st, raw) {
    var q = norm(raw);
    var p = prep(kb);
    if (!q) return askSubject(kb, st);
    if (CRISIS.test(q)) return showCrisis(st);
    var o = readText(raw);
    var masked = mask(q);
    var ui = findUni(kb, masked);
    /* 科目の言葉を含む大学の呼び名（「理科大」）。伏せる前の文で探し、その呼び名の中の「理科」は科目として読まない */
    var uq = q;
    var ur = uniInRaw(kb, q);
    if (ur && (ui < 0 || ur.i === ui || ur.key.length > uniKeyLen(kb, ui, masked))) { ui = ur.i; uq = q.split(ur.key).join('|'); }
    var subjs = findSubjects(uq);
    var sj = subjs[0] || null;
    var tierW = findWord(TIER_WORDS, uq);
    var books = findBooks(kb, q);
    /* 書名が科目・志望レベルの言葉だけでできている本（「医学部の化学」）は、それらの言葉があるときは本として読まない */
    if (sj || tierW) books = books.filter(function (x) { return residual(x.key) !== '' || x.key === q; });
    var strong = books.filter(function (x) { return x.score >= 100; });
    /* 「医学部」「共通テスト」だけなら志望レベルとして読む（書名の一部としては読まない） */
    if (tierW && !strong.length) books = [];
    var bookIntent = null;
    BOOK_INTENTS.forEach(function (row) { if (!bookIntent && has(q, row[1])) bookIntent = row[0]; });

    /* 大学名を入力してもらっている途中 */
    if (st.step === 'uni' && st.s) {
      var si0 = p.sub[st.s];
      if (ui >= 0 && kb.unis[ui][4][si0]) { st.uni = ui; return chooseSubject(kb, st, st.s); }
      if (ui >= 0) return { messages: [text(kb.unis[ui][0] + 'は、' + kb.subjects[si0].ja + 'の大学別データに入っていません。近いレベルを選んでください。')], choices: kb.subjects[si0].tiers.map(function (t) { return { label: t.name, sub: t.sub, value: 'tier:' + t.id }; }) };
      if (tierW && tierOf(kb.subjects[si0], tierW[0])) return chooseTier(kb, st, tierW[0]);
      var nm0 = /([^\s　]{2,10}大学?)/.exec(raw);
      return { messages: [text('「' + raw + '」は大学別データに見つかりませんでした。略さずに入れ直すか（例: 明治大学）、近いレベルを選んでください。')], choices: kb.subjects[si0].tiers.map(function (t) { return { label: t.name, sub: t.sub, value: 'tier:' + t.id }; }) };
    }

    if (/^(最初から|はじめから|やりなおし|やり直し|やり直す|リセット|りせっと|restart)/.test(q) || (has(q, ['最初から', 'やり直', 'リセット']) && !strong.length)) return route(kb, st, 'act:restart');
    if (/^(まとめ|まとめて|まとめを?(見|み|表示|出)|まとめ(見|み)せて)/.test(q)) return summary(kb, st);

    var entity = sj || tierW || ui >= 0 || strong.length;

    /* あいさつ・お礼・使い方 */
    for (var k = 0; k < SMALLTALK.length; k++) {
      if (!SMALLTALK[k][1].test(q)) continue;
      var kind = SMALLTALK[k][0];
      if (entity && kind !== 'hello' && kind !== 'thanks') break;
      if (kind === 'hello' && !entity) return askSubject(kb, st, 'こんにちは。どの科目について相談しますか？ 参考書の名前や大学名、「〇〇と△△どっち？」のような質問もそのまま入力できます。');
      if (kind === 'thanks' && !entity) {
        st.step = 'free';
        return { messages: [text('どういたしまして。ほかの科目も続けて相談できます。' + ((st.summary || []).length ? '相談した内容は「まとめ」からコピーや LINE で送れます。' : ''))], choices: baseChoices(st) };
      }
      if (kind === 'help') return showHelp(kb, st);
      if (kind === 'ai') return showHelp(kb, st, 'AI ではありません。このサイトのデータ（参考書 ' + kb.books.length + ' 冊・大学 ' + kb.unis.length + ' 校・ルート・解説記事）から、決まった手順で答えを組み立てています。データに無いことは「分かりません」と答えます。');
      if (kind === 'bye') { st.step = 'free'; return { messages: [text('ご相談ありがとうございました。会話はこのタブを閉じるまで残ります。')], choices: baseChoices(st) }; }
      if (kind === 'ok') {
        var ra = reask(kb, st, '下の選択肢から選んでください。');
        if (ra) return ra;
        st.step = 'free';
        return { messages: [text('ほかに知りたいことがあれば、参考書の名前・大学名・科目をそのまま入力してください。')], choices: (st.book != null ? bookChoices(kb, st, st.book).slice(0, 4) : []).concat(baseChoices(st)) };
      }
    }

    /* 選択式の途中で、ボタンの代わりに文字で答えた */
    var inFlow = (st.step === 'goal' || st.step === 'track' || st.step === 'level' || st.step === 'time') && st.s;
    if (inFlow && !strong.length && !(sj && sj[0] !== st.s)) {
      var s0 = subj(kb, st.s);
      if (st.step === 'goal') {
        if (ui >= 0) { st.uni = ui; return chooseSubject(kb, st, st.s); }
        if (tierW && tierOf(s0, tierW[0])) return chooseTier(kb, st, tierW[0]);
        if (o.target) { var tt = tierByTarget(s0, o.target); if (tt) return chooseTier(kb, st, tt.id, [text('偏差値 ' + o.target + ' を目指すなら、「' + tt.name + '」（' + tt.hensachi + '）のルートで考えます。')]); }
      }
      if (st.step === 'track') {
        var tr = trackFromText(kb, st, q, o, sj);
        if (tr) { st.track = tr; return advance(kb, st); }
      }
      var got = false;
      if (o.level != null && (st.step === 'level' || st.level == null)) { st.level = o.level; got = true; }
      if (o.time && (st.step === 'time' || !st.time)) { st.time = o.time; st.timeCarried = false; got = true; }
      if (got && st.step !== 'goal' && st.step !== 'track') return advance(kb, st, readNote(o));
      if (!sj && ui < 0 && !tierW && o.level == null && !o.time && !books.length) {
        var again = reask(kb, st);
        if (again) return again;
      }
    }

    /* ルートを出したあとに条件だけ変えた（「時間がない」「偏差値55なら？」） */
    if (st.lastRoute && st.s && st.tier && st.track && st.level != null && !sj && ui < 0 && !tierW && !strong.length && (o.level != null || o.time) && !o.daily && o.months == null) {
      if (o.level != null) st.level = o.level;
      if (o.time) { st.time = o.time; st.timeCarried = false; }
      return showRoute(kb, st, [text('条件を変えて出し直します。')]);
    }

    /* 学習ペース（ルートの合計時間 ÷ 時間） */
    if ((o.daily || o.months != null) && (st.summary || []).length && !strong.length && ui < 0 && (has(q, HOURS_WORDS) || has(q, ['終わる', 'おわる', '足りる', 'できる', '大丈夫', '無理', 'しかない', '残り', 'あと']) || o.daily)) {
      if (!sj || sj[0] === st.s) return showPace(kb, st, o);
    }

    /* 値段・買い方 */
    if (has(q, ['値段', '価格', 'いくら', '何円', 'なんえん', '安く', '定価', '中古', 'メルカリ', 'どこで買', 'どこに売', '購入', '買いたい', '買える', 'amazon', 'アマゾン', '楽天', '電子書籍', 'kindle', 'pdf'])) {
      var bi = strong.length ? strong[0].i : (books[0] && books[0].score >= 40 ? books[0].i : st.book);
      st.step = 'free';
      var used = has(q, ['中古', 'メルカリ']);
      var html = '<p>価格は版や店で変わるため、このサイトでは載せていません。書籍ページと、各科目の参考書図鑑で本を開いた画面に Amazon・楽天ブックスの商品ページへのリンクがあり、そこで今の価格を確かめられます（リンクは広告リンクです）。</p>' +
        (used ? '<p class="rc-note">中古で買うときは、このサイトに載せている刊行年・ISBN（版）と同じものかを確かめてください。古い版は新課程に合っていないことがあります。書き込み式の本は書き込みの有無も見てください。</p>' : '') +
        (bi != null ? linksHtml([hasPage(kb, bi)
          ? '<a href="' + bookUrl(kb, bi) + '">' + esc(kb.books[bi][2]) + 'のページ（購入リンクあり）</a>'
          /* 個別ページの無い本は、一覧の行（購入リンクは置いていない）と、購入リンクのある図鑑を案内する */
          : '<a href="' + bookUrl(kb, bi) + '">' + esc(kb.books[bi][2]) + '（' + esc(kb.subjects[kb.books[bi][0]].ja) + 'の参考書一覧）</a>'
          ].concat(hasPage(kb, bi) ? [] : ['<a href="/' + kb.subjects[kb.books[bi][0]].id + '/#catalog">' + esc(kb.subjects[kb.books[bi][0]].ja) + 'の参考書図鑑（本を開くと購入リンクあり）</a>'])) : '') +
        linksHtml(['<a href="/ads/">広告について</a>']);
      return { messages: [msg(html)], choices: (bi != null ? bookChoices(kb, st, bi).slice(0, 3) : []).concat(baseChoices(st).slice(-2)) };
    }

    /* サイトについて */
    var SITE = [
      [['運営者', '運営会社', '誰が作', '作った人', '管理人'], '/about/', '運営者について'],
      [['問い合わせ', '問合せ', '連絡', '誤り', '間違い', '報告', '要望'], '/contact/', 'お問い合わせ'],
      [['広告', 'アフィリエイト', 'ステマ', 'pr'], '/ads/', '広告について'],
      [['プライバシー', '個人情報', 'クッキー', 'cookie', 'データを保存', '履歴'], '/privacy/', 'プライバシーポリシー'],
      [['免責'], '/disclaimer/', '免責事項'],
      [['データの作り方', '難易度の決め方', '想定時間の出し方', '評価方法'], '/methodology/', 'データの作り方'],
      [['更新履歴', '更新情報', '最近の更新'], '/changelog/', '更新履歴'],
      [['新刊', '新しく出た', '評価準備中'], '/new/', '新刊の参考書'],
    ];
    if (!strong.length) {
      for (var j = 0; j < SITE.length; j++) {
        if (has(q, SITE[j][0])) {
          st.step = 'free';
          var extra = SITE[j][1] === '/privacy/' ? '<p>この相談の会話は、このタブの中（sessionStorage）にだけ置いています。タブを閉じると消え、サーバーには送りません。</p>' :
            SITE[j][1] === '/contact/' ? '<p>データの誤りや載せてほしい本は、お問い合わせページから送れます。</p>' : '';
          return { messages: [msg(extra + linksHtml(['<a href="' + SITE[j][1] + '">' + SITE[j][2] + 'のページを開く</a>']))], choices: baseChoices(st) };
        }
      }
    }

    /* 2 冊の比較: 「A と B」（比べる言葉が無くても、両側が本の名前なら比べる） */
    var pair = ui < 0 && !(sj && !has(q, COMPARE_WORDS)) ? splitPair(kb, q, has(q, COMPARE_WORDS)) : null;
    if (pair) {
      var A = pair[0], B = pair[1];
      /* 片方だけはっきりしていれば、もう片方の候補はその科目に寄せる */
      var same = function (L, si) { var f = L.filter(function (x) { return kb.books[x.i][0] === si; }); return f.length ? f : L; };
      if (A.length === 1 && B.length > 1) B = same(B, kb.books[A[0].i][0]);
      if (B.length === 1 && A.length > 1) A = same(A, kb.books[B[0].i][0]);
      if (A.length === 1 && B.length === 1) return A[0].i === B[0].i ? showBook(kb, st, A[0].i) : showCompare(kb, st, A[0].i, B[0].i);
      st.step = 'free';
      if (A.length === 1 || B.length === 1) {
        var fix = A.length === 1 ? A[0] : B[0], open = (A.length === 1 ? B : A).filter(function (x) { return x.i !== fix.i; });
        /* 同じ段階の本（ネクステなら文法のポラリス）を先に */
        var fs0 = kb.books[fix.i][4];
        open = open.filter(function (x) { return kb.books[x.i][4] === fs0; }).concat(open.filter(function (x) { return kb.books[x.i][4] !== fs0; }));
        return { messages: [text(kb.books[fix.i][2] + 'と、どの本を比べますか？')], choices: open.slice(0, 8).map(function (x) { return { label: kb.books[x.i][2], sub: kb.subjects[kb.books[x.i][0]].ja + '・' + stageLabel(kb, x.i), value: 'cmp:' + fix.i + ':' + x.i }; }) };
      }
      return { messages: [text('どちらの本も、名前に当てはまるものが複数あります。まず 1 冊目を選んでください（そのあと「〇〇と比べて」と入力すると並べます）。')], choices: A.slice(0, 6).map(function (x) { return { label: kb.books[x.i][2], sub: kb.subjects[kb.books[x.i][0]].ja + '・' + stageLabel(kb, x.i), value: 'book:' + x.i }; }) };
    }
    if (has(q, COMPARE_WORDS) && books.length && books[0].score >= 40) {
      var a = books[0], rest = q.split(a.key).join('|');
      var notA = function (x) { return x.i !== a.i; };
      var cands = findBooks(kb, rest, kb.books[a.i][0]).filter(notA);
      if (!cands.length) cands = findBooks(kb, rest).filter(notA);
      var b2 = cands[0];
      /* 2 冊目があいまい（「ターゲット」→ 1200・1400・1900…）なら、どれと比べるか選んでもらう */
      var tie = b2 && b2.score < 100 ? cands.filter(function (x) { return Math.floor(x.score / 4) === Math.floor(b2.score / 4); }) : [];
      if (tie.length > 1 && a.score >= 60) {
        st.step = 'free';
        return { messages: [text(kb.books[a.i][2] + 'と、どの本を比べますか？')], choices: tie.slice(0, 5).map(function (x) { return { label: kb.books[x.i][2], sub: stageLabel(kb, x.i), value: 'cmp:' + a.i + ':' + x.i }; }) };
      }
      if (b2 && b2.score >= 60 && a.score >= 60) return showCompare(kb, st, a.i, b2.i);
      /* 1 冊しか名前が無い（「スクランブルとどっちがいい？」）: 直前に話していた本と比べる */
      if (st.book != null && kb.books[st.book] && st.book !== a.i) return showCompare(kb, st, st.book, a.i);
      if (b2) return showCompare(kb, st, a.i, b2.i);
    }
    if (strong.length >= 2 && strong[0].key.length + strong[1].key.length <= q.length && strong[1].key.indexOf(strong[0].key) < 0 && strong[0].key.indexOf(strong[1].key) < 0) {
      return showCompare(kb, st, strong[0].i, strong[1].i);
    }
    /* 「Aとどっちがいい」で 1 冊しか分からないときは、直前の本と比べる */
    if (has(q, COMPARE_WORDS) && strong.length === 1 && st.book != null && st.book !== strong[0].i) return showCompare(kb, st, st.book, strong[0].i);

    var uniLen = ui >= 0 ? Math.max.apply(null, p.uniKeys[ui].filter(function (k) { return contains(masked, k); }).map(function (k) { return k.length; }).concat([0])) : 0;
    var kakoQ = has(q, ['過去問', '赤本', '青本']);
    /* 「早稲田の英語」「明治大の英語」は過去問集の書名でもあるが、たいていは大学の相談。過去問を聞かれたときだけ本として読む */
    var kakoBook = strong.length && kb.books[strong[0].i][4] === 'kako' ? strong[0].i : null;
    var bookWins = strong.length && strong[0].key.length > uniLen && !(kakoBook != null && ui >= 0 && !kakoQ);

    /* 大学 × 科目の出題の特徴（大学名が無ければ、直前に話していた大学） */
    if (ui >= 0 && !bookWins && has(q, EXAM_WORDS) && !has(q, ['ルート'])) {
      return showUniExam(kb, st, ui, sj ? sj[0] : null);
    }
    if (ui < 0 && st.uni != null && kb.unis[st.uni] && !strong.length && has(q, EXAM_WORDS) && !has(q, ['ルート']) && !tierW) {
      return showUniExam(kb, st, st.uni, sj ? sj[0] : (st.s && UNI_DATA[st.s] && st.step !== 'free' ? st.s : null));
    }

    /* 2 校の比較（「明治と早稲田どっち」） */
    if (ui >= 0 && !bookWins && (has(q, COMPARE_WORDS) || /(と|、)/.test(q))) {
      var k1 = p.uniKeys[ui].filter(function (k) { return contains(uq === q ? masked : q, k); }).sort(function (x, y) { return y.length - x.length; })[0] || '';
      var ui2 = findUni(kb, (uq === q ? masked : mask(uq)).split(k1).join('|'));
      if (ui2 >= 0 && ui2 !== ui) {
        var first = q.indexOf(k1) <= q.search(new RegExp(p.uniKeys[ui2].filter(function (k) { return contains(q, k); }).join('|') || '$^')) ? [ui, ui2] : [ui2, ui];
        return showUniCompare(kb, st, first[0], first[1], sj ? sj[0] : null);
      }
    }
    /* 大学名（科目も書いてあれば、その科目のルートまで進める） */
    if (ui >= 0 && !bookWins) {
      var preU = { s: sj ? sj[0] : null, track: sj ? sj[1] || o.tracks[sj[0]] || null : null, level: o.level, time: o.time, tier: tierW ? tierW[0] : null };
      st.queue = subjs.slice(1).map(function (r) { return { s: r[0], track: r[1] || null }; });
      var ru = showUni(kb, st, ui, preU, readNote(o));
      if (kakoBook != null) ru.messages.splice(Math.max(0, ru.messages.length - 1), 0, msg('<p>同じ名前の過去問集もあります。</p>' + linksHtml(['<a href="' + bookUrl(kb, kakoBook) + '">' + esc(kb.books[kakoBook][2]) + '（過去問集）</a>'])));
      if (kakoQ) {
        var ka = showArticles(kb, st, norm('過去問 いつから'), null);
        ru.messages.splice(Math.max(0, ru.messages.length - 1), 0, msg('<p>過去問（赤本など）は、各科目のルートの最後に入れています。ルートを出すと、どこから過去問に入るかが分かります。</p>' + (ka.length ? articleList(ka.slice(0, 1)) : '')));
      }
      return ru;
    }
    if (kakoQ && !sj && !strong.length) {
      var ka2 = showArticles(kb, st, norm('過去問 いつから'), null);
      return askSubject(kb, st, 'どの科目の過去問について知りたいですか？ 志望校の名前を入れると、その大学の出題の特徴も出します（例: 「早稲田の英語の特徴」）。', ka2.length ? [msg('<p>過去問（赤本など）は、各科目のルートの最後に入れています。</p>' + articleList(ka2.slice(0, 2)))] : []);
    }

    /* 出版社（「旺文社の本」「駿台の英語」） */
    if (!strong.length && ui < 0) {
      var pub = findPublisher(kb, q);
      if (pub) return showPublisher(kb, st, pub, sj ? p.sub[sj[0]] : null);
    }

    /* 本の名前（＋次・前・時間・やさしい・難しい・強み） */
    var bi2 = null;
    var stgEarly = findStage(q, sj ? sj[0] : null, sj && sj[1] ? sj[1] : null) || (!sj ? findStage(q, null, null) : null);
    if (books.length && (books[0].score >= 100 || (books[0].score >= 40 && !sj && !stgEarly))) {
      var top = books.filter(function (x) { return x.score >= books[0].score - 5; }).slice(0, 4);
      if (top.length > 1 && books[0].score < 100) {
        st.step = 'free';
        return { messages: [text('どの本のことですか？')], choices: top.map(function (x) { return { label: kb.books[x.i][2], sub: kb.subjects[kb.books[x.i][0]].ja + '・' + stageLabel(kb, x.i), value: 'book:' + x.i }; }) };
      }
      bi2 = books[0].i;
    } else if (bookIntent && st.book != null && kb.books[st.book] && !sj && !tierW && (q.length <= 14 || has(q, ['この本', 'その本', 'それ', 'これ']))) {
      bi2 = st.book; /* 直前に話していた本 */
    }
    if (bi2 == null && bookIntent && /^(next|prev|easier|harder|howto)$/.test(bookIntent) && !sj && !tierW && ui < 0 && q.length <= 16) {
      st.step = 'free';
      return { messages: [text('どの本についてですか？ 本の名前を入れてください（例: 「ネクステの次は？」「青チャートより簡単な本は？」）。')], choices: subjectChoices(kb).slice(0, 5).concat([{ label: 'できること・使い方', value: 'act:help' }]) };
    }
    if (bi2 != null) {
      if (bookIntent === 'next') return showNeighbor(kb, st, bi2, 1);
      if (bookIntent === 'prev') return showNeighbor(kb, st, bi2, -1);
      if (bookIntent === 'howto') return showHowto(kb, st, bi2, q);
      if (bookIntent === 'easier') return showShift(kb, st, bi2, -1);
      if (bookIntent === 'harder') return showShift(kb, st, bi2, 1);
      if (bookIntent === 'pros') return showPros(kb, st, bi2);
      return showBook(kb, st, bi2);
    }

    var faqRow = -1;
    FAQ_WORDS.forEach(function (ws, i) { if (faqRow < 0 && has(q, ws)) faqRow = i; });
    var attr = null;
    ATTRS.forEach(function (x) { if (!attr && has(q, x.words)) attr = x; });

    /* 段階のおすすめ（「日本史の一問一答」「英文法の問題集」「物理の講義系」） */
    var stg = findStage(q, sj ? sj[0] : null, sj && sj[1] ? sj[1] : null);
    if (!stg && !sj) stg = findStage(q, null, null);
    var stSid = stg ? stg.s : null;
    var stTrack = sj && sj[1] && (!stg || sj[0] === stg.s) ? sj[1] : (stg ? stg.track : null);
    if (stg && stSid && !(stg.stage === 'kako' && ui >= 0)) {
      var ssi = p.sub[stSid];
      var ctxTier = tierW && tierOf(kb.subjects[ssi], tierW[0]) ? tierW[0] : (st.s === stSid && st.tier ? st.tier : '');
      var so = { si: ssi, stage: stg.stage, track: stTrack, tier: ctxTier, level: o.level, topic: kb.subjects[ssi].id === 'math' && stg.stage === 'field' ? stageTopic(q) : '' };
      if (attr) return showAttr(kb, st, attr, so);
      var rs = showStage(kb, st, so);
      var note = readNote(o);
      if (note.length) rs.messages = note.concat(rs.messages);
      return rs;
    }
    if (attr && sj) return showAttr(kb, st, attr, { si: p.sub[sj[0]], stage: '', track: sj[1] || null, tier: '', level: o.level });

    if (faqRow >= 0 && kb.faq[faqRow] && !sj) return showFaq(kb, st, faqRow);
    if (has(q, HOURS_WORDS) && !sj && !(st.summary || []).length) return showHours(kb, st);
    if (has(q, HOURS_WORDS) && !sj && (st.summary || []).length) {
      st.step = 'free';
      var last = st.summary[st.summary.length - 1];
      return { messages: [msg('<p>直前に出した「' + esc(last.head) + '」の想定時間は合計で約 ' + last.hours + ' 時間です（1 周分の目安）。「1日3時間」「あと4か月」のように入れると、1 日あたり・何か月かかるかを計算します。</p>')], choices: baseChoices(st) };
    }

    /* 科目（＋レベル・学力・時間）が書いてある */
    if (sj) {
      if (tierW || o.target) st.uni = null;
      var sidx = p.sub[sj[0]];
      var track = sj[1] || o.tracks[sj[0]] || null;
      var tierId = tierW ? tierW[0] : (o.target ? (tierByTarget(kb.subjects[sidx], o.target) || {}).id : null);
      /* 理科基礎は共通テスト対策のルートにだけある */
      if (track && /^basic:/.test(track) && !tierId) tierId = 'kyote';
      st.pre = { track: track, level: o.level, time: o.time, tier: tierId || null };
      st.queue = subjs.slice(1).map(function (r) { return { s: r[0], track: r[1] || null, tier: tierId || null }; });
      var lead = readNote(o, tierId && !tierW && o.target ? kb.subjects[sidx] : null, tierId);
      var arts = has(q, STUDY_WORDS) ? showArticles(kb, st, q, sidx) : [];
      if (arts.length) lead.unshift(msg(articleList(arts)));
      if (has(q, HOURS_WORDS) && !o.daily && o.months == null) lead.unshift(text(kb.subjects[sidx].ja + 'の勉強時間は、ルートを出すと参考書ごとの想定時間とその合計で示します（1 周分の目安）。まず条件を選んでください。'));
      /* 書名に含まれる言葉（「有機化学」「考察」）があれば、その本も添える */
      var resid = residual(q);
      if (resid.length >= 2) {
        var tlab = track && kb.sl ? kb.sl[String(track).replace(/^basic:/, '')] : null;
        var hitB = kb.books.map(function (b, i) { return i; }).filter(function (i) { return kb.books[i][0] === sidx && (!tlab || !kb.books[i][11] || kb.books[i][11] === tlab) && p.bookKeys[i][0].indexOf(resid) >= 0; });
        if (hitB.length) lead.push(msg('<p>書名に「' + esc(resid) + '」を含む本: </p>' + bookList(kb, hitB.slice(0, 4)) + (hitB.length > 4 ? '<p class="rc-note">ほか ' + (hitB.length - 4) + ' 冊。<a href="/search/#q=' + encodeURIComponent(resid) + '">検索で全部見る</a></p>' : '')));
      }
      return chooseSubject(kb, st, sj[0], lead);
    }
    if (tierW || o.target) {
      st.pre = { tier: tierW ? tierW[0] : null, level: o.level, time: o.time };
      if (!tierW && o.target) st.pre.target = o.target;
      return askSubject(kb, st, (tierW ? '目指すレベルは分かりました。' : '') + 'どの科目のルートを出しますか？', readNote(o));
    }
    if (o.level != null || o.time) {
      st.pre = { level: o.level, time: o.time };
      return askSubject(kb, st, 'どの科目のルートを出しますか？', readNote(o));
    }
    if (has(q, REC_WORDS)) return askSubject(kb, st, 'どの科目のおすすめを出しますか？ 科目を選ぶと、志望校と今の学力に合わせて「最初の 1 冊」から順に出します。「英文法の問題集」「日本史の一問一答」のように段階まで書くと、その段階のおすすめを並べます。');

    /* 「〇〇大学」と書いてあるのに見つからない */
    var nm = /([一-龥ぁ-んァ-ヶーa-zA-Z]{2,12})大学/.exec(raw);
    if (nm) {
      st.step = 'free';
      return { messages: [msg('<p>「' + esc(nm[0]) + '」は、このサイトの大学別データ（' + kb.unis.length + '校）に入っていません。科目を選んで、近い志望レベルのルートを出してください。</p>' + linksHtml(['<a href="/univ/">データのある大学の一覧</a>']))], choices: subjectChoices(kb) };
    }

    /* 書名の一部（「考察」「確率」）として出てくる本 */
    var res2 = residual(q);
    if (res2.length >= 2) {
      var hit2 = [];
      kb.books.forEach(function (b, i) { if (p.bookKeys[i][0].indexOf(res2) >= 0) hit2.push(i); });
      if (hit2.length) {
        st.step = 'free';
        hit2.sort(function (a, c) { return (p.route[c] || []).length - (p.route[a] || []).length; });
        return { messages: [msg('<p>書名に「' + esc(res2) + '」を含む本が ' + hit2.length + ' 冊あります' + (hit2.length > 5 ? '（ルートでよく使う順に 5 冊）' : '') + '。</p>' + bookList(kb, hit2.slice(0, 5), function (i) { return esc(kb.subjects[kb.books[i][0]].ja) + '・' + usingNote(kb, i); }) +
          (hit2.length > 5 ? linksHtml(['<a href="/search/#q=' + encodeURIComponent(raw) + '">サイト内検索で全部見る</a>']) : ''))], choices: hit2.slice(0, 3).map(function (i) { return { label: kb.books[i][2], value: 'book:' + i }; }).concat(baseChoices(st).slice(-1)) };
      }
    }

    if (faqRow >= 0 && kb.faq[faqRow]) return showFaq(kb, st, faqRow);

    var arts2 = showArticles(kb, st, q, null);
    if (arts2.length) {
      st.step = 'free';
      return { messages: [msg(articleList(arts2))], choices: baseChoices(st) };
    }

    st.step = st.step === 'uni' ? 'uni' : 'free';
    return {
      messages: [msg('<p>すみません、「' + esc(raw) + '」に当てはまる参考書・大学・質問を見つけられませんでした。</p><p class="rc-note">この相談窓口は、このサイトのデータ（参考書・ルート・大学の出題・解説記事）から答えます。勉強の悩み全般や塾選びには答えられません。書名の一部（例: ネクステ、青チャート）、大学名（例: 明治、阪大）、科目と段階（例: 英文法の問題集）で聞き直すか、下から選んでください。</p>' +
        linksHtml(['<a href="/search/#q=' + encodeURIComponent(raw) + '">サイト内で「' + esc(raw) + '」を検索する</a>']))],
      choices: subjectChoices(kb).concat([{ label: 'できること・使い方', value: 'act:help' }]),
    };
  }

  /** 読み取った学力・残り時間を、答えの頭で見せる（勝手に決めたと思われないように） */
  function readNote(o, s, tierId) {
    var parts = [];
    if (o.hensachi) parts.push('今の偏差値 ' + o.hensachi + ' →「' + LEVELS[o.level].b + '」');
    else if (o.level != null) parts.push('今の学力 →「' + LEVELS[o.level].b + '」');
    if (o.target && s && tierId) { var t = tierOf(s, tierId); if (t) parts.push('目標の偏差値 ' + o.target + ' →「' + t.name + '」'); }
    if (o.months != null) parts.push('残り ' + o.months + ' か月 →「' + TIME_LABEL[o.time] + '」');
    else if (o.time) parts.push('残り時間 →「' + TIME_LABEL[o.time] + '」');
    if (!parts.length) return [];
    return [text('入力から読み取った条件: ' + parts.join('、') + '。違っていたら、ルートを出したあとに変えられます。')];
  }

  function tierByTarget(s, n) {
    var best = null;
    s.tiers.forEach(function (t) {
      var m = /(\d{2})?〜(\d{2})/.exec(t.hensachi || '');
      if (!m) return;
      var lo = m[1] ? +m[1] : 0, hi = +m[2];
      if (n >= lo && n <= hi && t.id !== 'med' && t.id !== 'shiritsui' && (!best || hi - lo < best.hi - best.lo)) best = { id: t.id, name: t.name, hensachi: t.hensachi, lo: lo, hi: hi };
    });
    return best;
  }

  function trackFromText(kb, st, q, o, sj) {
    var s = subj(kb, st.s), tr = tracksOf(s, st.tier);
    if (sj && sj[0] === st.s && sj[1] && tr.indexOf(sj[1]) >= 0) return sj[1];
    if (o.tracks[st.s] && tr.indexOf(o.tracks[st.s]) >= 0) return o.tracks[st.s];
    var hit = null;
    tr.forEach(function (k) { if (!hit && (q.indexOf(norm(s.labels[k].short)) >= 0 || q.indexOf(norm(s.labels[k].label)) >= 0)) hit = k; });
    return hit;
  }

  /** 科目・段階・あいさつなどの決まった言葉を除いた残り（書名の一部として探す） */
  function residual(q) {
    var out = q;
    var words = ['おすすめ', 'オススメ', '参考書', '問題集', 'について', 'を教えて', '教えて', 'ありますか', 'ある', 'の本', '本', 'とは', 'って何', 'ってなに', 'どう', 'いい', 'です', 'ですか', 'ください', '対策', '勉強', 'したい', 'がしたい', 'ルート', '志望', '受験', '入試', 'レベル', 'を', 'は', 'が', 'の', 'で', 'に', 'も', 'と'];
    SUBJECT_WORDS.forEach(function (r) { words = words.concat(r[2]); });
    TIER_WORDS.forEach(function (r) { words = words.concat(r[1]); });
    words.map(norm).sort(function (a, b) { return b.length - a.length; }).forEach(function (w) { if (w) out = out.split(w).join(''); });
    out = out.replace(/偏差値\d*|\d+(か月|時間|日)|高[123]|[0-9]+$/g, '');
    /* 短すぎる・ありふれた言葉は書名探しに使わない */
    if (out.length < 2 || /^[a-z0-9]{1,3}$/.test(out) || (out.length === 2 && RESID_SKIP.indexOf(out) >= 0) || (out.length === 2 && !/^[一-龥]{2}$/.test(out))) return '';
    return out;
  }

  var RESID_SKIP = ['基礎', '標準', '応用', '入門', '共通', '大学', '高校', '最初', '苦手', '得意', '初心', '全部', '問題', '勉強', '講義', '演習'];

  function stageTopic(q) {
    var row = STAGE_WORDS.filter(function (r) { return r[0] === 'math' && r[1] === 'field'; })[0];
    var hit = '';
    row[3].forEach(function (w) { var n = norm(w); if (n !== '分野別' && q.indexOf(n) >= 0 && n.length > hit.length) hit = n; });
    return hit;
  }

  /* ---------- 入口 ---------- */

  function route(kb, st, v) {
    var m = /^([a-z]+):(.*)$/.exec(v || '') || [];
    var k = m[1], a = m[2];
    switch (k) {
      case 's': {
        var parts = a.split(':');
        var sid = parts[0], tr = parts.slice(1).join(':') || null;
        st.uni = st.step === 'free' || st.step === 'subject' || st.step === 'done' ? st.uni : null;
        var qi = (st.queue || []).filter(function (x) { return x.s === sid && (!tr || !x.track || x.track === tr); })[0];
        if (tr || (qi && (qi.tier || qi.track))) st.pre = { track: tr || (qi && qi.track) || null, tier: (st.pre && st.pre.tier) || (qi && qi.tier) || null, level: st.pre ? st.pre.level : null, time: st.pre ? st.pre.time : null };
        return chooseSubject(kb, st, sid);
      }
      case 'tier': return chooseTier(kb, st, a);
      case 'trk': {
        var s = subj(kb, st.s);
        if (!s || !st.tier || !s.routes[st.tier] || !s.routes[st.tier][a]) return askSubject(kb, st);
        st.track = a;
        st.queue = (st.queue || []).filter(function (x) { return !(x.s === st.s && x.track === a); });
        if (st.step === 'done' && st.level != null && st.time) return showRoute(kb, st);
        return advance(kb, st);
      }
      case 'lv': st.level = Math.max(0, Math.min(2, +a || 0));
        if (!st.s) return askSubject(kb, st);
        return advance(kb, st);
      case 'tm': st.time = /^(long|mid|short)$/.test(a) ? a : 'mid';
        st.timeCarried = false;
        if (!st.s) return askSubject(kb, st);
        return advance(kb, st);
      case 'book': return kb.books[+a] ? showBook(kb, st, +a) : askSubject(kb, st);
      case 'pros': return kb.books[+a] ? showPros(kb, st, +a) : askSubject(kb, st);
      case 'alt': return kb.books[+a] ? showAlts(kb, st, +a) : askSubject(kb, st);
      case 'nx': return kb.books[+a] ? showNeighbor(kb, st, +a, 1) : askSubject(kb, st);
      case 'pv': return kb.books[+a] ? showNeighbor(kb, st, +a, -1) : askSubject(kb, st);
      case 'hw': return kb.books[+a] ? showHowto(kb, st, +a, '') : askSubject(kb, st);
      case 'cmp': { var ab = a.split(':'); return kb.books[+ab[0]] && kb.books[+ab[1]] ? showCompare(kb, st, +ab[0], +ab[1]) : askSubject(kb, st); }
      case 'faq': return showFaq(kb, st, +a);
      case 'ex': return freeText(kb, st, a.slice(0, 200));
      case 'stg': {
        var x = a.split('.');
        var si = +x[0];
        if (!kb.subjects[si]) return askSubject(kb, st);
        return showStage(kb, st, { si: si, stage: x[1] || '', track: x[2] || null, tier: x[3] || '', off: +x[4] || 0, level: st.stg && st.stg.si === si ? st.stg.level : null, topic: st.stg && st.stg.si === si && st.stg.stage === (x[1] || '') ? st.stg.topic : '' });
      }
      case 'ux': { var u = a.split(':'); return kb.unis[+u[0]] ? showUniExam(kb, st, +u[0], u[1] || null) : askSubject(kb, st); }
      case 'ur': { var w = a.split(':'); if (!kb.unis[+w[0]]) return askSubject(kb, st); st.uni = +w[0]; return chooseSubject(kb, st, w[1]); }
      case 'act':
        if (a === 'faq') return showFaq(kb, st);
        if (a === 'help') return showHelp(kb, st);
        if (a === 'summary') return summary(kb, st);
        if (a === 'uni') {
          st.step = 'uni';
          return { messages: [text('大学名を入力してください（例: 明治、阪大、早稲田）。')], choices: [{ label: 'レベルから選ぶ', value: 's:' + st.s }] };
        }
        if (a === 'relv' && st.s && st.tier) return askLevel(kb, st);
        if (a === 'retm' && st.s && st.tier) return askTime(kb, st);
        if (a === 'retier' && st.s) {
          var s2 = subj(kb, st.s);
          st.step = 'goal'; st.uni = null;
          return { messages: [text('どのレベルのルートにしますか？（学力と残り時間はそのまま使います）')], choices: s2.tiers.map(function (t) { return { label: t.name, sub: t.sub, value: 'tier:' + t.id }; }) };
        }
        if (a === 'stgtier' && st.stg && kb.subjects[st.stg.si]) {
          var g = st.stg, s3 = kb.subjects[g.si];
          return { messages: [text('どのレベルを目指していますか？ そのレベルのルートで使う本を先に並べます。')], choices: s3.tiers.map(function (t) { return { label: t.name, sub: t.sub, value: 'stg:' + g.si + '.' + g.stage + '.' + g.track + '.' + t.id + '.0' }; }) };
        }
        if (a === 'restart') { Object.keys(st).forEach(function (x) { delete st[x]; }); var f = fresh(); Object.keys(f).forEach(function (x) { st[x] = f[x]; }); return askSubject(kb, st, '最初からやり直します。どの科目について相談しますか？'); }
        st.uni = null; st.hint = null; st.pre = null;
        return askSubject(kb, st);
      default: return askSubject(kb, st);
    }
  }

  function respond(kb, state, input) {
    var st = state && state.v === 1 ? JSON.parse(JSON.stringify(state)) : fresh();
    var f = fresh();
    Object.keys(f).forEach(function (x) { if (st[x] === undefined) st[x] = f[x]; });
    var out;
    if (!input || (input.choice == null && input.text == null)) {
      out = askSubject(kb, st);
      out.messages = [msg('<p>科目・志望校・今の学力・残り時間を順に聞いて、あなたに合う参考書ルートと最初の 1 冊を出します。</p>' +
        '<p class="rc-note">科目を選ぶか、次のように入力してください。</p>' +
        '<ul class="rc-list rc-note"><li>明治の英語、偏差値50</li><li>シス単とターゲットどっち？</li><li>日本史の一問一答のおすすめ</li></ul>')];
    } else if (input.choice != null) {
      out = route(kb, st, String(input.choice));
    } else {
      out = freeText(kb, st, String(input.text).slice(0, 200));
    }
    if (out.need) return { state: state, need: out.need, messages: [], choices: [] };
    return { state: st, messages: out.messages || [], choices: out.choices || [] };
  }

  /**
   * 入力中の候補（書名・大学名）。入力欄の下に出す。返り値 [{ label, sub }]（最大 n 件）。
   * 頭から一致するものを先に、同じならルートでよく使う本を先にする
   */
  function suggest(kb, raw, n) {
    var q = norm(raw), p = prep(kb), out = [];
    n = n || 6;
    if (q.length < 2) return out;
    kb.unis.forEach(function (u, i) {
      var at = -1;
      p.uniKeys[i].forEach(function (k) { var x = k.indexOf(q); if (x >= 0 && (at < 0 || x < at)) at = x; });
      if (at >= 0) out.push({ label: u[0], sub: '大学' + (u[2] ? '・' + u[2] : ''), rank: (at === 0 ? 0 : 50), use: 100 });
    });
    kb.books.forEach(function (b, i) {
      var at = -1;
      p.bookKeys[i].forEach(function (k) { var x = k.indexOf(q); if (x >= 0 && (at < 0 || x < at)) at = x; });
      if (at >= 0) out.push({ label: b[2], sub: kb.subjects[b[0]].ja + (b[11] ? '・' + b[11] : '') + '・' + stageLabel(kb, i), rank: (at === 0 ? 0 : 50), use: (p.route[i] || []).length });
    });
    out.sort(function (a, b) { return a.rank - b.rank || b.use - a.use || a.label.length - b.label.length; });
    var seen = {};
    return out.filter(function (x) { if (seen[x.label]) return false; seen[x.label] = 1; return true; }).slice(0, n)
      .map(function (x) { return { label: x.label, sub: x.sub }; });
  }

  var api = { suggest: suggest, respond: respond, norm: norm, esc: esc, findBooks: findBooks, findUni: findUni, summaryText: summaryText, policyOf: policyOf, readText: readText };
  global.RTChatEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
