/**
 * ページ下部の科目カード「◯◯ルート大全 / n冊」の冊数（build/apply-count.mjs の fixFooterBooks）。
 *
 * 2026-12-30 まで、科目トップ 5 枚のカードは「263 BOOKS」の英字表記のまま公開当初の冊数で
 * 凍っていた。正規表現が「冊」の形しか拾わず、`npm run check:counts` も素通りしていたため。
 * ここでは、英字表記も拾って実数の「冊」へ直すことと、公開 HTML にその形が残っていないことを見る。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './helpers.mjs';
import { fixFooterBooks } from '../build/apply-count.mjs';
import { SUBJECTS } from '../build/lib/extract.mjs';
import { loadSubjectData } from '../build/lib/load-subject-data.mjs';

const card = (ja, value) => `<span class="fs-txt"><b>${ja}ルート大全</b><span>${value}</span></span>`;
const byJa = new Map([['英語', 301], ['情報', 35]]);

test('「263 BOOKS」の英字表記は、実数の「冊」へ直す対象になる', () => {
  const src = card('英語', '263 BOOKS') + card('情報', '29 BOOKS');
  const r = fixFooterBooks(src, byJa);
  assert.equal(r.seen, 2);
  assert.equal(r.bad, 2);
  assert.equal(r.out, card('英語', '301冊') + card('情報', '35冊'));
});

test('数字が合っていても単位が BOOKS なら直す（英字の小見出しを残さない）', () => {
  const r = fixFooterBooks(card('英語', '301 BOOKS'), byJa);
  assert.equal(r.bad, 1);
  assert.equal(r.out, card('英語', '301冊'));
});

test('正しい「冊」の形は書き換えない。古い冊数は直す', () => {
  assert.equal(fixFooterBooks(card('英語', '301冊'), byJa).bad, 0);
  const r = fixFooterBooks(card('英語', '263冊'), byJa);
  assert.equal(r.bad, 1);
  assert.equal(r.out, card('英語', '301冊'));
});

test('未知の科目名は書き換えずに報告する', () => {
  const r = fixFooterBooks(card('古文', '10冊'), byJa);
  assert.deepEqual(r.unknown, ['古文']);
  assert.equal(r.bad, 0);
});

const SKIP_DIRS = new Set(['.git', 'node_modules', 'docs', 'changelog', 'dist', 'test-results', 'playwright-report']);
function htmlFiles(dir = ROOT, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) htmlFiles(p, out);
    else if (e.name.endsWith('.html')) out.push(p);
  }
  return out;
}

test('公開 HTML の科目カードは、置き場のある全ページで 7 科目ぶん実数の「冊」になっている', () => {
  // 置き場があるのに当たらないページ（書き方が正規表現から外れた・JS で描く空の置き場）も落とす。
  // /joho/・/shoron/ は 2026-12-30 まで JS が直書きの古い冊数を「BOOKS」で描いていた
  const truth = new Map(SUBJECTS.map(s => [s.ja, loadSubjectData(ROOT, s.dir).books.length]));
  const bad = [];
  for (const f of htmlFiles()) {
    const src = fs.readFileSync(f, 'utf8');
    if (!/class="foot-subjects__list"/.test(src)) continue;
    const r = fixFooterBooks(src, truth);
    if (r.bad || r.seen !== SUBJECTS.length) bad.push(`${path.relative(ROOT, f)}: 当たり ${r.seen} 件・ずれ ${r.bad} 件`);
  }
  assert.deepEqual(bad, [], `node build/apply-count.mjs を流す:\n${bad.slice(0, 20).join('\n')}`);
});

test('科目トップの JS が他科目の冊数を直書きで描いていない', () => {
  for (const s of SUBJECTS) {
    const js = fs.readFileSync(path.join(ROOT, 'assets/js', `subject-${s.dir}.js`), 'utf8');
    assert.doesNotMatch(js, /OTHER_SUBJECTS|BOOKS<\/span>/, `subject-${s.dir}.js が他科目のカードを描いている（冊数は静的 HTML に置き apply-count に任せる）`);
  }
});
