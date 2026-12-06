/**
 * 共有の本文を組み立てる純粋関数（X・LINE 共通。2026-12-06〜）。
 *
 *   RTShareText.compose({ head, items, meta, url })  → { x, line }
 *   RTShareText.xURL(text, via)                      → X の投稿画面の URL
 *   RTShareText.lineURL(text)                        → LINE の「送信先を選ぶ」画面の URL
 *
 * ## なぜ本文に中身を入れるか
 *
 * 以前は X も LINE も「見出し 1 行 + リンク」だけを送っていた。受け取った側は
 * リンクを開くまで何のルートか分からない。**本文だけでルートの並びが読めるように、
 * 本の名前を番号付きで入れる。**
 *
 * ## X の文字数
 *
 * X の上限は 280（重み付き）。日本語などは 1 字 2、英数字は 1、URL は長さによらず 23。
 * 末尾に X が " via @<ハンドル>" を足すので、その分も先に引いておく。
 * 収まらないときは後ろの本から「…ほか N 冊」に畳み、それでも収まらなければ書名を詰める。
 *
 * ## LINE
 *
 * `https://line.me/R/share?text=` は LINE 公式の URL スキーム（「送信先を選択」画面を開く）。
 * https://developers.line.biz/ja/docs/messaging-api/using-line-url-scheme/
 * 以前使っていた social-plugins.line.me/lineit/share は、スマホのブラウザで
 * LINE へのログインを求められることがあった。
 *
 * DOM・location に依存しない。test/share.test.mjs から require して検査する。
 */
(function (global) {
  'use strict';

  var TAGS = '#ルート大全 #大学受験';
  var X_LIMIT = 280;
  var URL_WEIGHT = 23;
  /** 本文の行頭に付ける番号。21 冊目以降は「21.」にする */
  var NUM = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
  /** LINE に入れる本の上限。長すぎるとトークで読まれない */
  var LINE_MAX = 20;

  function num(i) {
    var a = Array.from(NUM);
    return i < a.length ? a[i] : (i + 1) + '.';
  }

  /** X の重み（twitter-text の既定: これらの範囲は 1、それ以外は 2） */
  function charWeight(cp) {
    if (cp <= 0x10FF) return 1;
    if (cp >= 0x2000 && cp <= 0x200D) return 1;
    if (cp >= 0x2010 && cp <= 0x201F) return 1;
    if (cp >= 0x2032 && cp <= 0x2037) return 1;
    return 2;
  }

  /** 本文の重み。http(s):// で始まる語は 23 として数える */
  function xWeight(text) {
    var s = String(text);
    var w = 0;
    var re = /https?:\/\/[^\s]+/g;
    var last = 0, m;
    while ((m = re.exec(s))) {
      w += plain(s.slice(last, m.index)) + URL_WEIGHT;
      last = m.index + m[0].length;
    }
    return w + plain(s.slice(last));
  }
  function plain(s) {
    var w = 0;
    Array.from(s).forEach(function (ch) { w += charWeight(ch.codePointAt(0)); });
    return w;
  }

  /** 書名を n 字（見た目の字数）までに詰める */
  function clip(s, n) {
    var a = Array.from(String(s));
    return a.length <= n ? a.join('') : a.slice(0, n - 1).join('') + '…';
  }

  function clean(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }

  function listLines(items, max, clipTo) {
    var shown = items.slice(0, max).map(function (name, i) {
      return num(i) + (clipTo ? clip(name, clipTo) : name);
    });
    if (items.length > max) shown.push('…ほか ' + (items.length - max) + ' 冊');
    return shown;
  }

  function join(parts) {
    return parts.filter(function (p) { return p !== null && p !== undefined && p !== ''; }).join('\n');
  }

  /**
   * X と LINE の本文を作る。
   * @param {{head:string, items?:string[], meta?:string, url:string, via?:string}} o
   *   head  1 行目（例: 【ルート大全】英語：地方国公立 / 国公立二次型）
   *   items ルートの本（並び順）
   *   meta  本の後ろに 1 行（例: 全 8 冊・目安 380 時間）
   *   url   共有する URL
   *   via   X のハンドル（X が末尾に " via @via" を足す分を引くため）
   */
  function compose(o) {
    var head = clean(o.head);
    var items = (o.items || []).map(clean).filter(Boolean);
    var meta = clean(o.meta);
    var url = String(o.url || '');
    var budget = X_LIMIT - (o.via ? (' via @' + o.via).length : 0) - 2;

    var tail = '\n\n' + url + '\n\n' + TAGS;
    var build = function (h, lines) {
      return join([h, lines.length ? lines.join('\n') : '', meta]) + tail;
    };

    var x = null;
    /* 1. 本を後ろから畳む → 2. 書名を詰める → 3. 本を外す → 4. 見出しを詰める */
    var CLIPS = [0, 16, 12];
    for (var c = 0; c < CLIPS.length && !x; c++) {
      /* 3 冊も入らないなら、書名を詰めて冊数を稼ぐほうが読める */
      var least = c < CLIPS.length - 1 ? Math.min(3, items.length) : 1;
      for (var n = items.length; n >= least && n >= 1; n--) {
        var t = build(head, listLines(items, n, CLIPS[c]));
        if (xWeight(t) <= budget) { x = t; break; }
      }
    }
    if (!x) x = build(head, []);
    if (xWeight(x) > budget) {
      var h = head;
      while (h.length > 4 && xWeight(build(h + '…', [])) > budget) h = Array.from(h).slice(0, -1).join('');
      x = build(h + '…', []);
    }

    var line = join([head, listLines(items, LINE_MAX, 0).join('\n'), meta]) + '\n\n' + url;
    return { x: x, line: line };
  }

  /** X の投稿画面。twitter.com/intent/tweet は転送で text= が落ちることがあるので x.com を直接叩く */
  function xURL(text, via) {
    return 'https://x.com/intent/post?text=' + encodeURIComponent(String(text)) + (via ? '&via=' + encodeURIComponent(via) : '');
  }

  /** LINE の送信先を選ぶ画面（公式の URL スキーム）。ログイン画面を挟まない */
  function lineURL(text) {
    return 'https://line.me/R/share?text=' + encodeURIComponent(String(text));
  }

  var api = { compose: compose, xURL: xURL, lineURL: lineURL, xWeight: xWeight, TAGS: TAGS, X_LIMIT: X_LIMIT };
  global.RTShareText = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
