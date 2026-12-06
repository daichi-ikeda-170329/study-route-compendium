/**
 * 端末に何も保存しない方針（2026-12-06〜）のテスト。
 *
 *   node --test test/no-device-storage.test.mjs
 *
 * このサイトは、閲覧した本・診断の結果・ペースの設定などを端末に保存しない。
 * 例外は「ルート相談」チャット（assets/js/chat*.js）が sessionStorage に置く会話だけで、
 * これはタブを閉じると消える。ここで禁じるのは localStorage への書き込みと Cookie の書き込みで、
 * sessionStorage は対象にしない。まだ無いファイルは見ない（存在するものだけを検査する）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './helpers.mjs';

const JS_DIR = path.join(ROOT, 'assets', 'js');
/* 外部由来・生成物は対象外 */
const SKIP = (f) => f.startsWith('vendor') || f === 'book-index.js';

/** コメントを除いたコードだけを返す（説明文に API 名が出てきても落ちないように） */
function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
}

const files = fs.existsSync(JS_DIR)
  ? fs.readdirSync(JS_DIR).filter((f) => f.endsWith('.js') && !SKIP(f))
  : [];

test('assets/js/*.js は localStorage へ書き込まない', () => {
  assert.ok(files.length > 0, '検査対象の JS が見つからない');
  const bad = [];
  for (const f of files) {
    const code = stripComments(fs.readFileSync(path.join(JS_DIR, f), 'utf8'));
    if (/localStorage\s*(\.\s*setItem|\[[^\]]*\]\s*=[^=]|\.\s*[A-Za-z_$][\w$]*\s*=[^=])/.test(code)) bad.push(f);
  }
  assert.deepEqual(bad, [], `localStorage への書き込みが残っている: ${bad.join(', ')}`);
});

test('assets/js/*.js は document.cookie へ書き込まない', () => {
  const bad = [];
  for (const f of files) {
    const code = stripComments(fs.readFileSync(path.join(JS_DIR, f), 'utf8'));
    if (/document\.cookie\s*=[^=]/.test(code)) bad.push(f);
  }
  assert.deepEqual(bad, [], `Cookie への書き込みが残っている: ${bad.join(', ')}`);
});

test('廃止した保存機能のキーが JS・ポータルに残っていない', () => {
  const targets = [...files.map((f) => path.join(JS_DIR, f)), path.join(ROOT, 'index.html')];
  const bad = [];
  for (const file of targets) {
    const src = fs.readFileSync(file, 'utf8');
    if (/rt_saved_routes|rt:recent|data-rt-recent|recent\.js/.test(src)) bad.push(path.relative(ROOT, file));
  }
  assert.deepEqual(bad, [], bad.join(', '));
});

test('最近見た参考書のスクリプトは存在しない', () => {
  assert.equal(fs.existsSync(path.join(JS_DIR, 'recent.js')), false);
});
