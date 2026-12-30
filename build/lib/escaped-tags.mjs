/**
 * 本文に文字として出てしまった HTML タグ（`&lt;b&gt;` など）を探す。
 *
 * 2026-12-30 まで `/methodology/` に「<b>模試のあいだに…</b>」がタグのまま文字で出ていた。
 * 本文の原稿（build/content/legal.mjs）にタグを書き、描画側がそれをエスケープしたため。
 * 読者には壊れたページに見えるので、build/check-site.mjs が全ページでこれを落とす。
 *
 * 数式や比較の「&lt;」（「偏差値 &lt; 60」など）を拾わないように、HTML の要素名に
 * 続いて `&gt;` で閉じる形だけを対象にする。
 */

/** 本文の原稿や描画で使いうる要素名 */
const TAGS = [
  'a', 'abbr', 'b', 'br', 'cite', 'code', 'div', 'em', 'h[1-6]', 'i', 'img', 'li', 'mark',
  'ol', 'p', 'q', 'rp', 'rt', 'ruby', 's', 'small', 'span', 'strong', 'sub', 'sup',
  'table', 'td', 'th', 'time', 'tr', 'u', 'ul',
];

/* 「<」「>」の書き方は名前付き・数値参照（10 進・16 進）・二重エスケープ（&amp;lt;）のどれでも拾う。
   要素名の大文字小文字は問わない。属性値の中の &amp; などは許す */
const LT = '(?:&lt;|&#0*60;|&#x0*3c;|&amp;lt;)';
const GT = '(?:&gt;|&#0*62;|&#x0*3e;|&amp;gt;)';
const ESCAPED_TAG_RE = new RegExp(
  `${LT}\\/?(?:${TAGS.join('|')})(?:\\s(?:(?!${GT})[^<>])*)?\\/?${GT}`, 'gi');

/**
 * `<script>` と `<style>` を除いたマークアップ（属性値を含む）から、
 * エスケープされたタグを返す。見つからなければ空配列。
 * @param {string} html
 * @returns {string[]}
 */
export function findEscapedTags(html) {
  const markup = String(html)
    .replace(/<script[\s\S]*?<\/script>/g, '')
    .replace(/<style[\s\S]*?<\/style>/g, '');
  return [...markup.matchAll(ESCAPED_TAG_RE)].map(m => m[0]);
}
