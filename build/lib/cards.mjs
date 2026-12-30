/**
 * 参考書 1 冊のカード。
 *
 * 一覧（/<科目>/books/）・書籍ページの「同じ役割の本」「次に進む本」・解説記事の
 * 3 か所で同じものを出す。以前は 3 か所に似て非なる HTML が置かれていて、
 * 書影を足すときに直し忘れが出たのでここに 1 本化した。
 * 見た目は assets/site.css の .bcard が持つ。
 */
import { esc, clip } from './extract.mjs';
import { coverBox } from './cover.mjs';
import { displayName } from './booktitle.mjs';
import { isProvisional, PROVISIONAL_LABEL } from './newbooks.mjs';
import { seriesOf, hensachiPlain } from './series.mjs';
import { bookHref, hasBookPage } from './book-page.mjs';

/**
 * @param {object} b      BOOKS の 1 冊
 * @param {object} sub    SUBJECTS の 1 科目
 * @param {object} stages その科目の STAGES
 * @param {object} [opts] note を渡すと、概要文の代わりにその文を出す。
 *                        書籍ページの「同じ役割の本」「次に進む本」で、相手の
 *                        概要文（ほかのページにも同じものが出る）ではなく
 *                        「そのページの本との違い」を出すために使う。
 *                        → build/lib/compare-note.mjs
 */
export function bookCard(b, sub, stages, opts = {}) {
  const st = stages[b.stage] || {};
  const color = st.color || sub.color;

  // 新刊は現物を読んでいないので難易度を持たない。バーは 0 本、数字は出さずに
  // 「評価準備中」と書く。ここで `難易度 ${b.diff}` を通すと undefined が出る
  const prov = isProvisional(b);
  const bars = Array.from({ length: 10 }, (_, i) => `<i class="${!prov && i < b.diff ? 'on' : ''}"></i>`).join('');
  // レベル別に複数の巻をまとめている本は、難易度の数字がシリーズ全体の代表値。
  // 数字だけを並べると 1 冊の難易度として読まれるので、その場でしるしを付ける
  const series = prov ? null : seriesOf(b);
  const foot = prov
    ? `<span class="bcard__prov">${esc(PROVISIONAL_LABEL)}</span>`
    : `<span class="bcard__diff">${bars}</span><span>難易度 ${b.diff}／${esc(hensachiPlain(b) || '—')}`
      + `${series ? `<span class="bcard__series">${esc(series.label)}</span>` : ''}</span>`;

  /* 確認状態のバッジ（.bcard__ver）は 2026-09-09 に外した。1,390 冊のほぼ全部に
     同じ「一部情報を確認中」が並び、1 件ごとの違いを伝えないまま面積だけを取っていた。
     2026-09-05 に書籍ページの「この情報の確かめ方」を外したのと同じ理由。
     台帳（build/data/verification.json）と、確かめた値だけを構造化データに出す
     出し分けは残っている（docs/data-verification.md）。 */

  /* 個別ページの無い本（build/lib/book-page.mjs）は一覧の行（/<科目>/books/#<id>）へ張る。
     転送ページ（/<科目>/books/<id>/）を経由させない */
  return `      <a class="bcard" href="${bookHref(sub.dir, b)}" style="--bc:${color}">
        <div class="bcard__head">
          ${coverBox(b, { color })}
          <div class="bcard__meta">
            <div class="bcard__top"><span class="bcard__stage">${esc(st.short || '')}</span><span class="bcard__pub">${esc(b.pub || '')}</span></div>
            <b>${esc(displayName(b, sub.dir))}</b>
          </div>
        </div>
        <p>${esc(opts.note || clip(b.desc || `${b.pub} から刊行された新刊。評価は準備中です。`, 72))}</p>
        <div class="bcard__foot">${foot}</div>
      </a>`;
}

/**
 * 個別ページの無い本を一覧（/<科目>/books/）に載せる行。リンクは持たず、
 * `id="<本の id>"` でサイト内のリンク（build/lib/book-page.mjs の bookListAnchor）を受ける。
 *
 * 出すのは分かっている書誌だけ（書名・出版社・役割・難易度・ひとこと説明・ISBN）。ひとこと説明は
 * 説明文の最初の 1 文（firstSentence）で、文の途中で切らない。
 * 値の無い項目は出さない。評価を書いていない本に「準備中」の札を並べない。
 * 購入ボタンは付けない（2026-12-30。AdSense の「有用性の低いコンテンツ」への対応）。
 * 見た目は build/generate-index.mjs の .brow が持つ。
 */
/**
 * 説明文の最初の 1 文（括弧の中の句点では切らない）。一覧の行の「ひとこと説明」に使う。
 * 文字数で切って「…」を付けると文の途中で終わる（記事の一覧の抜粋で直したのと同じ弱さ）ので、
 * 文の切れ目で取る。個別ページの無い本の 1 文目は 2026-12-30 時点で最長 74 字。
 */
export function firstSentence(text) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  let depth = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if ('（(「『【'.includes(c)) depth++;
    else if ('）)」』】'.includes(c)) depth = Math.max(0, depth - 1);
    else if (c === '。' && depth === 0) return t.slice(0, i + 1);
  }
  return t;
}

export function bookRow(b, sub, stages) {
  const st = stages[b.stage] || {};
  const color = st.color || sub.color;
  const prov = isProvisional(b);
  const hasDiff = !prov && Number.isInteger(b.diff);
  const series = hasDiff ? seriesOf(b) : null;
  const facts = [
    hasDiff ? `<span>難易度 ${b.diff} / 10${series ? `<span class="bcard__series">${esc(series.label)}</span>` : ''}</span>` : '',
    b.isbn13 ? `<span>ISBN ${esc(b.isbn13)}</span>` : '',
  ].filter(Boolean);
  return `      <div class="brow" id="${esc(b.id)}" style="--bc:${color}">
        <div class="bcard__top"><span class="bcard__stage">${esc(st.short || st.label || '')}</span>${b.pub ? `<span class="bcard__pub">${esc(b.pub)}</span>` : ''}</div>
        <b>${esc(displayName(b, sub.dir))}</b>${b.desc ? `
        <p>${esc(firstSentence(b.desc))}</p>` : ''}${facts.length ? `
        <div class="bcard__foot">${facts.join('')}</div>` : ''}
      </div>`;
}

/**
 * 一覧（/<科目>/books/）のグリッド。個別ページのある本はカード、無い本は bookRow の行にする。
 * 並び・冊数は渡された list のまま。
 */
export function catalogCards(list, sub, stages) {
  return `      <div class="bcards">
${list.map(b => (hasBookPage(sub.dir, b) ? bookCard(b, sub, stages) : bookRow(b, sub, stages))).join('\n')}
      </div>`;
}

/**
 * カードを並べるグリッド。style は呼び出し側の余白調整用。
 * note は「その 1 冊に出す文」を返す関数。渡すと概要文の代わりに使う（bookCard の opts）
 */
export function bookCards(list, sub, stages, style = '', note = null) {
  return `      <div class="bcards"${style ? ` style="${style}"` : ''}>
${list.map(b => bookCard(b, sub, stages, note ? { note: note(b) } : {})).join('\n')}
      </div>`;
}
