/**
 * サイトのアイコン。
 *
 * 2026-12 に意匠を黒地・黄色から紺地の道のりのマークへ替えたが、アイコンの URL が同じだったため、
 * 端末・ブラウザ・検索結果に古いアイコンが残り続けた。/favicon.ico も無く 404 だった。
 * URL に版（build/lib/parts.mjs の ICON_VERSION）を付け、すべてのページと manifest でそろえる。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './helpers.mjs';
import { ICON_VERSION, iconLinks } from '../build/lib/parts.mjs';

const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const HAND = ['index.html', '404.html', ...['english', 'japanese', 'math', 'science', 'social', 'joho', 'shoron'].map(s => `${s}/index.html`)];

test('/favicon.ico があり、16・32・48px の 3 枚を持つ', () => {
  const b = fs.readFileSync(path.join(ROOT, 'favicon.ico'));
  assert.equal(b.readUInt16LE(2), 1, 'ICO の種別');
  assert.equal(b.readUInt16LE(4), 3, '入っている枚数');
  assert.deepEqual([0, 1, 2].map(i => b.readUInt8(6 + 16 * i) || 256), [16, 32, 48]);
});

test('生成ページのアイコンの URL に版が付いている', () => {
  const h = iconLinks();
  for (const u of ['/favicon.ico', '/favicon.svg', '/manifest.webmanifest', '/assets/apple-touch-icon.png']) {
    assert.ok(h.includes(`${u}?v=${ICON_VERSION}`), u);
  }
  assert.ok(read('english/books/target1200/index.html').includes(`/favicon.svg?v=${ICON_VERSION}`));
});

test('手書き HTML と manifest のアイコンも同じ版を使う（版の付いていない URL が残っていない）', () => {
  for (const f of HAND) {
    const h = read(f);
    assert.ok(h.includes(`/favicon.svg?v=${ICON_VERSION}`), `${f}: favicon.svg の版`);
    assert.ok(h.includes(`/favicon.ico?v=${ICON_VERSION}`), `${f}: favicon.ico`);
    assert.doesNotMatch(h, /(?:href)="(?:https:\/\/route-taizen\.com)?\/(?:favicon\.(?:svg|ico)|assets\/apple-touch-icon\.png|manifest\.webmanifest)"/, `${f}: 版の無い URL`);
  }
  const m = JSON.parse(read('manifest.webmanifest'));
  for (const i of m.icons) assert.match(i.src, new RegExp(`\\?v=${ICON_VERSION}$`), i.src);
});

test('アイコンに古い意匠（黒地に黄色）が残っていない', () => {
  for (const f of ['favicon.svg', 'assets/x-icon.svg', 'assets/x-header.svg']) {
    assert.doesNotMatch(read(f), /#FFE24A|#161616/i, f);
  }
  assert.match(read('favicon.svg'), /#1C2E55/);
});
