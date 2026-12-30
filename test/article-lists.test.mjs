/**
 * 記事の一覧ページ（/guides/<ジャンル>/・/<科目>/guides/）のカードの文と、記事から本へのリンク。
 *
 * 2026-12-30 まで、カードには lead を 96 字で切った抜粋が「…」で終わって並んでいた。
 * 途中で切れた抜粋が並ぶ一覧は中身の薄いページに見える（AdSense「有用性の低いコンテンツ」への対応）。
 * いまは記事が持っている desc の 1 文をそのまま出す（build/generate-articles.mjs の cardSummary）。
 * 新しく文を書き起こしていないこと（desc の中の 1 文であること）もここで見る。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './helpers.mjs';
import { SUBJECTS } from '../build/lib/extract.mjs';
import { ARTICLES } from '../build/content/articles.mjs';
import { CATEGORIES } from '../build/content/article-categories.mjs';
import { cardSummary } from '../build/generate-articles.mjs';
import { loadSubjectData } from '../build/lib/load-subject-data.mjs';
import { hasBookPage } from '../build/lib/book-page.mjs';

const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const unescape = s => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
/** 記法（[[id|表示名]]・{{/path/|表示名}}・**強調**）を落とした素の文。generate-articles.mjs の plain と同じ */
const plain = t => String(t ?? '')
  .replace(/\{\{(\/[^|{}]*)\|([^{}]+)\}\}/g, (_, h, l) => l)
  .replace(/\[\[(?:[a-z]+:)?([a-z0-9_-]+)(?:\|([^\]]+))?\]\]/gi, (_, id, l) => l || '')
  .replace(/\*\*([^*]+)\*\*/g, '$1');

const hrefOf = a => (a.subject ? `/${a.subject}/guides/${a.slug}/` : `/guides/${a.slug}/`);

/** 記事のカードを持つ一覧ページ（ジャンル別と科目別） */
function listPages() {
  const out = [];
  for (const c of CATEGORIES) {
    if (ARTICLES.some(a => a.category === c.id)) out.push(`guides/${c.id}/index.html`);
  }
  for (const s of SUBJECTS) {
    if (ARTICLES.some(a => a.subject === s.dir)) out.push(`${s.dir}/guides/index.html`);
  }
  return out;
}

test('カードの文は desc の 1 文そのもので、文の途中で切れていない', () => {
  const bad = [];
  for (const a of ARTICLES) {
    const t = cardSummary(a);
    if (!/[。！？]$/.test(t)) bad.push(`${hrefOf(a)}: 文の終わりで止まっていない「${t}」`);
    if (t.endsWith('…')) bad.push(`${hrefOf(a)}: 「…」で切れている`);
    if (!plain(a.desc).replace(/\s+/g, ' ').includes(t)) bad.push(`${hrefOf(a)}: desc に無い文になっている「${t}」`);
    if ([...t].length > 120) bad.push(`${hrefOf(a)}: ${[...t].length} 字（desc は 120 字以内のはず）`);
  }
  assert.deepEqual(bad, [], bad.join('\n'));
});

test('desc の最初の文が見出しの言い換えだけの短い文なら、次の文を使う', () => {
  const a = { slug: 'x', desc: '物理の参考書の組み方。定番ルートと代替ルートの違いを整理します。' };
  assert.equal(cardSummary(a), '定番ルートと代替ルートの違いを整理します。');
  const b = { slug: 'y', desc: '数学の網羅系参考書（白・黄・青。Focus Gold）の違いを、難易度から比較。どれを選ぶかを整理します。' };
  assert.equal(cardSummary(b), '数学の網羅系参考書（白・黄・青。Focus Gold）の違いを、難易度から比較。', '括弧の中の句点で切っている');
  const c = { slug: 'z', desc: '句点の無い 1 文だけの desc でも、そのまま 1 文として出す' };
  assert.equal(cardSummary(c), c.desc);
});

test('一覧ページのカードの文が「…」で終わらず、記事ごとの cardSummary と一致する', () => {
  const pages = listPages();
  assert.ok(pages.length >= 10, `一覧が ${pages.length} 枚しか無い`);
  const byHref = new Map(ARTICLES.map(a => [hrefOf(a), a]));
  const bad = [];
  let cards = 0;
  for (const rel of pages) {
    for (const m of read(rel).matchAll(/<a class="gcard" href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
      const p = (m[2].match(/<p>([\s\S]*?)<\/p>/) || [])[1];
      if (p === undefined) { bad.push(`${rel}: ${m[1]} のカードに文が無い`); continue; }
      const text = unescape(p.trim());
      if (text.endsWith('…')) bad.push(`${rel}: ${m[1]} のカードの文が「…」で切れている`);
      const a = byHref.get(m[1]);
      if (!a) continue;   // 記事以外のカード（学習ガイドをまとめたページ）は guides-basics.test.mjs が見る
      cards++;
      if (text !== cardSummary(a)) bad.push(`${rel}: ${m[1]} のカードの文が cardSummary と違う（生成が古い）`);
    }
  }
  assert.ok(cards >= ARTICLES.length, `記事のカードが ${cards} 枚しか見つからない`);
  assert.deepEqual(bad.slice(0, 10), [], bad.slice(0, 10).join('\n'));
});

test('記事の本文から、個別ページの無い本の /<科目>/books/<id>/ へリンクしていない', () => {
  const books = {};
  for (const s of SUBJECTS) books[s.dir] = new Map(loadSubjectData(ROOT, s.dir).books.map(b => [b.id, b]));
  const bad = [];
  for (const a of ARTICLES) {
    const html = read(`${hrefOf(a).slice(1)}index.html`);
    for (const m of html.matchAll(/href="\/([a-z]+)\/books\/([a-z0-9_-]+)\/"/gi)) {
      const b = books[m[1]]?.get(m[2]);
      if (!b) bad.push(`${hrefOf(a)}: 知らない本 /${m[1]}/books/${m[2]}/`);
      else if (!hasBookPage(m[1], b)) bad.push(`${hrefOf(a)}: 個別ページの無い本 /${m[1]}/books/${m[2]}/（bookHref を通す）`);
    }
  }
  assert.deepEqual(bad.slice(0, 10), [], bad.slice(0, 10).join('\n'));
});
