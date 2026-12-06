/**
 * CSS の書き損じ（中身の無いセレクタ）を止める。
 *
 * 2026-12-06 に、廃止した .rt-refine を消すときに「…,.detail-btn,.rt-refine{border-radius:12px}」の
 * 「,.rt-refine{border-radius:12px}」までまとめて消し、セレクタだけの行が残った。CSS は次の行の
 * セレクタとつなげて 1 つの規則として読むので、`.modal` に `overflow:hidden` が掛かり、
 * 参考書図鑑の詳細（1,618 冊すべて）が枠の中でスクロールできなくなった。
 *
 * セレクタが改行をまたいでいて、しかも前の行が「,」で終わっていない（＝規則の本体が抜けた）
 * ものを見つけたら落とす。改行で区切って並べた正しいセレクタ（行末が「,」）は許す。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './helpers.mjs';

function danglingSelectors(css) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const bad = [];
  const re = /([^{}]+)\{/g;
  let m;
  while ((m = re.exec(text))) {
    const sel = m[1].trim();
    if (sel.startsWith('@') || !sel.includes('\n')) continue;
    const lines = sel.split('\n').map(l => l.trim()).filter(Boolean);
    if (lines.slice(0, -1).some(l => !l.endsWith(','))) bad.push(sel.slice(0, 160).replace(/\n/g, '⏎'));
  }
  return bad;
}

test('共通のデザインと CSS ファイルに、本体の抜けたセレクタが無い', () => {
  const files = ['build/theme.css', 'assets/site.css',
    ...fs.readdirSync(path.join(ROOT, 'assets/css')).map(f => `assets/css/${f}`)];
  const bad = [];
  for (const f of files) {
    for (const s of danglingSelectors(fs.readFileSync(path.join(ROOT, f), 'utf8'))) bad.push(`${f}: ${s}`);
  }
  assert.deepEqual(bad, [], bad.join('\n'));
});

test('検査そのもの: 本体の抜けたセレクタを見つけ、改行で並べた正しいセレクタは許す', () => {
  assert.equal(danglingSelectors('.a,.modal\n.b{overflow:hidden}').length, 1);
  assert.equal(danglingSelectors('.a,\n.b{color:red}').length, 0);
});
