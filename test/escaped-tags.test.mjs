/**
 * 本文に文字として出たタグ（build/lib/escaped-tags.mjs）。
 *
 * 2026-12-30 まで /methodology/ に「&lt;b&gt;模試のあいだに…&lt;/b&gt;」が文字のまま出ていた。
 * 検出関数が正しく拾い、比較の不等号などを誤って拾わないことと、公開 HTML に残っていないことを見る。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './helpers.mjs';
import { findEscapedTags } from '../build/lib/escaped-tags.mjs';

test('エスケープされた装飾タグを拾う', () => {
  const html = '<p>&lt;b&gt;模試のあいだに&lt;/b&gt;差は変わる。&lt;a href="/x/"&gt;リンク&lt;/a&gt;&lt;br/&gt;</p>';
  assert.deepEqual(findEscapedTags(html), ['&lt;b&gt;', '&lt;/b&gt;', '&lt;a href="/x/"&gt;', '&lt;/a&gt;', '&lt;br/&gt;']);
});

test('大文字・数値参照・二重エスケープ・属性に &amp; を含むものも拾う', () => {
  const html = '<p>&lt;B&gt;太字&lt;/B&gt; &#60;b&#62;x&#60;/b&#62; &#x3C;em&#x3E;y&#x3c;/em&#x3e; &amp;lt;b&amp;gt;z&amp;lt;/b&amp;gt; &lt;a href="/s/?a=1&amp;b=2"&gt;</p>';
  assert.equal(findEscapedTags(html).length, 9);
});

test('属性値（meta description など）に入ったものも拾う', () => {
  assert.equal(findEscapedTags('<meta name="description" content="&lt;strong&gt;要点&lt;/strong&gt;">').length, 2);
});

test('不等号・山括弧の文字・スクリプトの中は拾わない', () => {
  const html = [
    '<p>偏差値 &lt; 60 なら基礎から。x &lt;y&gt; のような書き方も対象外。</p>',
    '<p>〈b〉や＜b＞は全角なので対象外。</p>',
    '<script>const s = "&lt;b&gt;";</script>',
    '<style>/* &lt;p&gt; */</style>',
  ].join('');
  assert.deepEqual(findEscapedTags(html), []);
});

test('信頼性ページ・記事の入口に、タグが文字のまま出ていない', () => {
  const files = ['methodology', 'about', 'ads', 'privacy', 'disclaimer', 'contact', 'guides', 'new']
    .map(d => path.join(ROOT, d, 'index.html'))
    .filter(f => fs.existsSync(f));
  const bad = files.flatMap(f => findEscapedTags(fs.readFileSync(f, 'utf8')).map(t => `${path.relative(ROOT, f)}: ${t}`));
  assert.deepEqual(bad, [], bad.join('\n'));
});
