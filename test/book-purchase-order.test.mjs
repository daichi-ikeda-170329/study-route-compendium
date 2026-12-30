/**
 * 書籍ページの購入リンクの位置（2026-12-30〜）。
 *
 * 書名の直下の購入ボタン（.buy--hero・placement=book_hero）と、スマホの追従購入バー
 * （.buybar・placement=book_sticky・assets/js/book-page.js）を外し、購入リンク（Amazon・楽天）は
 * 本文の後ろの「購入する」節（placement=book_footer）1 か所だけにした。
 * 説明文より先に購入ボタンが来る並びは「アフィリエイトの目録」に見え、AdSense の審査で
 * 「有用性の低いコンテンツ」とされた。**本文より前に購入リンクを戻さない。**
 *
 * 生成済みの書籍ページ（<科目>/books/<id>/index.html）を全部読む。先に node build/generate-books.mjs
 * （または npm run build）を流す。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './helpers.mjs';
import { SUBJECTS } from '../build/lib/extract.mjs';
import { isRedirectStub } from '../build/lib/redirect-stub.mjs';

/** 生成済みの書籍ページ。個別ページを作らない本の転送ページ（購入リンクを置かない。test/book-page.test.mjs が見る）は外す */
function bookPages() {
  const out = [];
  for (const s of SUBJECTS) {
    const dir = path.join(ROOT, s.dir, 'books');
    if (!fs.existsSync(dir)) continue;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const f = path.join(dir, e.name, 'index.html');
      if (!fs.existsSync(f)) continue;
      const src = fs.readFileSync(f, 'utf8');
      if (!isRedirectStub(src)) out.push({ rel: `${s.dir}/books/${e.name}/`, src });
    }
  }
  return out;
}

const PAGES = bookPages();
// 計測の属性が無い店舗リンクも拾う（属性を付け忘れたリンクを本文より前に置いても素通りさせない）
const BUY_LINK = /<a\b[^>]*(?:\bdata-rt-buy="(?:amazon|rakuten)"|\bhref="https?:\/\/(?:www\.amazon\.co\.jp|amzn\.to|hb\.afl\.rakuten\.co\.jp|books\.rakuten\.co\.jp)[^"]*")/g;
const FOOTER_OPEN = '<div class="buy" data-rt-placement="book_footer">';

test('書籍ページの購入リンクは、本文の後ろの「購入する」節にだけある', () => {
  assert.ok(PAGES.length > 1300, `書籍ページが ${PAGES.length} 枚しか無い。先に node build/generate-books.mjs を流す`);
  const bad = [];
  let withLinks = 0;
  for (const { rel, src } of PAGES) {
    const mainAt = src.indexOf('<main');
    const mainEnd = src.indexOf('</main>');
    if (mainAt < 0 || mainEnd < 0) { bad.push(`${rel}: <main> が無い`); continue; }
    const main = src.slice(mainAt, mainEnd);
    const links = [...src.matchAll(BUY_LINK)].map(m => m.index);
    if (links.length === 0) continue;
    withLinks++;

    // 購入リンクは <main> の外（追従バーなど）に出さない
    const outside = links.filter(i => i < mainAt || i > mainEnd);
    if (outside.length) bad.push(`${rel}: <main> の外に購入リンクが ${outside.length} 本ある`);

    // 「購入する」節は最後の節。本文（説明文・基本情報・向いている人・構成・使い方など）はその前にある
    const h2 = [...main.matchAll(/<h2 class="sec"[^>]*>([^<]*)<\/h2>/g)];
    const buyH2 = h2.find(m => m[1] === '購入する');
    if (!buyH2) { bad.push(`${rel}: 「購入する」節が無い`); continue; }
    if (h2[h2.length - 1] !== buyH2) bad.push(`${rel}: 「購入する」節の後ろに「${h2[h2.length - 1][1]}」がある`);
    if (h2[0][1] !== '基本情報') bad.push(`${rel}: 最初の節が「${h2[0][1]}」（基本情報が先頭でない）`);
    const desc = main.indexOf('class="bk-desc"');
    if (desc < 0 || desc > buyH2.index) bad.push(`${rel}: 説明文（bk-desc）が「購入する」節より前に無い`);

    // 購入リンクはすべて book_footer の箱の中。本文より前（書名の直下など）には 1 本も無い
    const footAt = main.indexOf(FOOTER_OPEN);
    const footEnd = footAt < 0 ? -1 : main.indexOf('</div>', footAt);
    if (footAt < buyH2.index || footEnd < 0) { bad.push(`${rel}: 「購入する」節に book_footer の箱が無い`); continue; }
    const stray = links.map(i => i - mainAt).filter(i => i < footAt || i > footEnd);
    if (stray.length) bad.push(`${rel}: 「購入する」節の外に購入リンクが ${stray.length} 本ある（先頭の位置 ${stray[0]}）`);
  }
  assert.ok(withLinks > 1200, `購入リンクを持つ書籍ページが ${withLinks} 枚しか無い`);
  assert.deepEqual(bad.slice(0, 20), [], `${bad.length} 件:\n${bad.slice(0, 20).join('\n')}`);
});

test('書籍ページに、廃止した書名直下の購入ボタンと追従購入バーが残っていない', () => {
  const gone = [
    ['buy--hero', '書名直下の購入ボタン'],
    ['data-rt-placement="book_hero"', '書名直下の購入ボタンの計測位置'],
    ['buybar', 'スマホの追従購入バー'],
    ['data-rt-placement="book_sticky"', '追従購入バーの計測位置'],
    ['/assets/js/book-page.js', '追従購入バーの JS'],
  ];
  const bad = [];
  for (const { rel, src } of PAGES) {
    for (const [needle, what] of gone) if (src.includes(needle)) bad.push(`${rel}: ${what}（${needle}）`);
  }
  assert.deepEqual(bad.slice(0, 20), [], `${bad.length} 件:\n${bad.slice(0, 20).join('\n')}`);
});
// 購入節の広告の注記と rel=sponsored・経路 ID は test/affiliate-disclosure.test.mjs が見ている
