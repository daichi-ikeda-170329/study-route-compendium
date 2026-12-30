/**
 * 科目トップの学習ガイドを科目ごとに 1 ページへまとめた形（build/generate-guides-static.mjs）。
 *
 * 2026-12-30 まで、ガイドは 1 本 1 ページ（/<科目>/guides/basics/<nn>/。1 枚 500〜700 字）で
 * 5 科目に 61 枚並んでいた。AdSense「有用性の低いコンテンツ」への対応として、科目ごとに
 * /<科目>/guides/basics/ の 1 ページへまとめ、古い URL は該当の節（#g<nn>）へ送る転送だけのページにした。
 *
 * ここでは次を見る。
 *   - まとめたページに、目次・節のアンカー g01…・各ガイドの本文がそろい、毎ページに付いていた結びが 1 回だけ
 *   - 古い URL の転送ページが全本ぶんあり、行き先の節が実在し、canonical がまとめたページを指す
 *   - 記事の一覧（/guides/ 配下と /<科目>/guides/）に、無くなった 1 本ずつのページへのカードが残っていない
 *   - 科目トップの JS（guidePagePath）と生成側（guidePath）が同じ行き先を組む
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, subjectAppSource } from './helpers.mjs';
import { SUBJECTS, ORIGIN, esc } from '../build/lib/extract.mjs';
import { loadSubjectData } from '../build/lib/load-subject-data.mjs';
import { isRedirectStub, redirectTarget } from '../build/lib/redirect-stub.mjs';
import {
  GUIDES_PUBLISHED, guideAnchor, guidePath, guidesIndexPath, legacyGuidePath,
} from '../build/lib/subject-guides.mjs';

const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const pageFile = p => path.join(ROOT, p.replace(/^\//, ''), 'index.html');

/** 学習ガイドを持つ科目とそのガイド */
const WITH_GUIDES = SUBJECTS
  .map(s => ({ s, guides: loadSubjectData(ROOT, s.dir).guides || [] }))
  .filter(x => x.guides.length);

/** 1 本 1 ページのころ、全ページの末尾に共通で出ていた結び（CTA の文）。まとめたページでは 1 回だけ */
const CLOSING = 'この学習ガイドの考え方が自分の並びのどこに効くかは、';

test('学習ガイドを持つ科目がある（検査が空回りしていない）', () => {
  assert.ok(WITH_GUIDES.length >= 5, `学習ガイドを持つ科目が ${WITH_GUIDES.length} しかない`);
  const total = WITH_GUIDES.reduce((n, x) => n + x.guides.length, 0);
  assert.ok(total >= 50, `学習ガイドが合計 ${total} 本しかない`);
});

test('パスの組み方: 節のアンカーは並び順の g01・g02…、行き先はまとめたページの節', () => {
  assert.equal(guideAnchor(0), 'g01');
  assert.equal(guideAnchor(12), 'g13');
  assert.equal(guidesIndexPath('english'), '/english/guides/basics/');
  assert.equal(guidePath('english', 2), '/english/guides/basics/#g03');
  assert.equal(legacyGuidePath('english', 2), '/english/guides/basics/03/');
});

test('科目トップの JS（guidePagePath）と生成側（guidePath）が同じ行き先を組む', () => {
  for (const { s, guides } of WITH_GUIDES) {
    const src = subjectAppSource(s.dir);
    const m = src.match(/function guidePagePath\(i\)\{[^}]*\}/);
    assert.ok(m, `${s.dir}: assets/js/subject-${s.dir}.js に guidePagePath が無い`);
    // eslint-disable-next-line no-new-func
    const fn = new Function('SUBJ_DIR', `${m[0]}; return guidePagePath;`)(s.dir);
    guides.forEach((_, i) => assert.equal(fn(i), guidePath(s.dir, i), `${s.dir} の ${i + 1} 本目`));
  }
});

for (const { s, guides } of WITH_GUIDES) {
  const rel = `${s.dir}/guides/basics/index.html`;

  test(`${s.dir}: まとめたページに目次・節 g01〜・全本の本文があり、結びは 1 回だけ`, () => {
    const html = read(rel);
    assert.ok(!isRedirectStub(html), `${rel} が転送ページになっている`);
    assert.ok(html.includes(`<link rel="canonical" href="${ORIGIN}/${s.dir}/guides/basics/">`), 'canonical が自分を指していない');

    // 目次: 全本が並び順どおりに #g01… で並ぶ
    const toc = html.match(/<nav class="toc" aria-label="目次" id="toc">([\s\S]*?)<\/nav>/);
    assert.ok(toc, '目次（nav.toc#toc）が無い');
    const tocLinks = [...toc[1].matchAll(/<a href="#([^"]+)">([^<]*)<\/a>/g)].map(m => [m[1], m[2]]);
    assert.deepEqual(tocLinks, guides.map((g, i) => [guideAnchor(i), esc(g.t)]), '目次の並び・アンカー・見出しがガイドと合わない');

    // 節: id="gNN" の section が 1 本につき 1 つ、見出しはガイドの t
    const secs = [...html.matchAll(/<section class="block prose" id="(g\d\d)">\s*<h2 class="sec">([^<]*)<\/h2>/g)].map(m => [m[1], m[2]]);
    assert.deepEqual(secs, guides.map((g, i) => [guideAnchor(i), esc(g.t)]), '節の並び・アンカー・見出しがガイドと合わない');

    // 本文: guides.json の段落・箇条・引用をそのまま持つ（まとめるときに本文を落としていない）
    guides.forEach((g, i) => {
      assert.ok(html.includes(`<p class="g-sum">${esc(g.s)}</p>`), `${guideAnchor(i)}: 副題が無い`);
      for (const m of String(g.b).matchAll(/<(p|li|div class="g-quote")>([\s\S]*?)<\/(p|li|div)>/g)) {
        assert.ok(html.includes(m[2]), `${guideAnchor(i)}: 本文の「${m[2].replace(/<[^>]+>/g, '').slice(0, 30)}…」が無い`);
      }
    });

    // 本文の小見出し（guides.json の <h4>）は節の中の <h3> にする。見出しの段を飛ばさない
    assert.ok(!/<h4[\s>]/.test(html), '<h4> が残っている（h2 の次が h4 になり段が飛ぶ）');
    assert.ok(!/>はじめに</.test(html), '1 本 1 ページのころの「はじめに」の見出しが残っている');

    // 毎ページに付いていた結びは、ページの末尾に 1 回だけ
    assert.equal(html.split(CLOSING).length - 1, 1, `結び「${CLOSING}…」が 1 回でない`);
    assert.equal((html.match(/<div class="cta">/g) || []).length, 1, 'CTA が 1 つでない');
  });

  test(`${s.dir}: まとめたページの公開日は初公開の日、更新日は各ガイドの更新日のうち最も新しい日`, () => {
    const html = read(rel);
    const ledger = JSON.parse(read('build/data/record-dates.json'));
    const records = ledger.records || ledger;
    const dates = guides.map((_, i) => records[`guide/${s.dir}/${i + 1}`]?.d);
    assert.ok(dates.every(Boolean), `台帳（build/data/record-dates.json）に guide/${s.dir}/<n> が欠けている`);
    const newest = [...dates].sort().at(-1);
    assert.ok(html.includes(`"datePublished": "${GUIDES_PUBLISHED}"`), '公開日が GUIDES_PUBLISHED でない');
    assert.ok(html.includes(`"dateModified": "${newest}"`), `更新日が各ガイドの最新（${newest}）でない`);
  });

  test(`${s.dir}: 古い URL は全本ぶん転送ページで、該当の節へ送り、canonical はまとめたページ`, () => {
    const page = read(rel);
    const want = new Set();
    guides.forEach((g, i) => {
      const nn = String(i + 1).padStart(2, '0');
      want.add(nn);
      const file = pageFile(legacyGuidePath(s.dir, i));
      assert.ok(fs.existsSync(file), `${legacyGuidePath(s.dir, i)} が無い（古い URL が行き止まりになる）`);
      const html = fs.readFileSync(file, 'utf8');
      assert.ok(isRedirectStub(html), `${legacyGuidePath(s.dir, i)} が転送ページでない`);
      const to = redirectTarget(html);
      assert.equal(to, `/${s.dir}/guides/basics/#g${nn}`, `${nn}: 行き先が違う`);
      assert.ok(page.includes(`id="g${nn}"`), `${nn}: 行き先の節 #g${nn} がまとめたページに無い`);
      assert.ok(html.includes(`<link rel="canonical" href="${ORIGIN}/${s.dir}/guides/basics/">`), `${nn}: canonical がまとめたページでない`);
      // 本文は行き先へのリンク 1 本だけ（広告・解析・アフィリエイトを置かない）
      const links = [...html.matchAll(/<a href="([^"]*)"/g)].map(m => m[1]);
      assert.deepEqual(links, [to], `${nn}: 本文のリンクが行き先 1 本でない`);
      assert.ok(!/adsbygoogle|googletagmanager|gtag\(|amazon\.co\.jp|rakuten/.test(html), `${nn}: 転送ページに広告・解析・購入リンクがある`);
    });
    // ガイドを減らしたら、その番号の転送ページも消えている（掃除が効いている）
    const dirs = fs.readdirSync(path.join(ROOT, s.dir, 'guides', 'basics'), { withFileTypes: true })
      .filter(e => e.isDirectory()).map(e => e.name);
    assert.deepEqual(dirs.filter(d => !want.has(d)), [], 'ガイドに無い番号のページが残っている');
  });
}

test('記事の一覧（/guides/ 配下と /<科目>/guides/）に、1 本 1 ページのころのガイドへのリンクが無い', () => {
  const lists = ['guides/index.html'];
  for (const e of fs.readdirSync(path.join(ROOT, 'guides'), { withFileTypes: true })) {
    if (e.isDirectory() && fs.existsSync(path.join(ROOT, 'guides', e.name, 'index.html'))) lists.push(`guides/${e.name}/index.html`);
  }
  for (const s of SUBJECTS) {
    if (fs.existsSync(path.join(ROOT, s.dir, 'guides', 'index.html'))) lists.push(`${s.dir}/guides/index.html`);
  }
  assert.ok(lists.length > 10, `一覧が ${lists.length} 枚しか見つからない`);
  const bad = [];
  for (const rel of lists) {
    for (const m of read(rel).matchAll(/href="(\/[a-z]+\/guides\/basics\/\d+\/[^"]*)"/g)) bad.push(`${rel}: ${m[1]}`);
  }
  assert.deepEqual(bad, [], bad.join('\n'));
});

test('科目別の記事一覧は、学習ガイドをまとめたページへ 1 本で案内する', () => {
  for (const { s } of WITH_GUIDES) {
    const html = read(`${s.dir}/guides/index.html`);
    const sec = html.match(/<div class="block gsec" id="study-basics">([\s\S]*?)\n {2}<\/div>\n/);
    assert.ok(sec, `${s.dir}: 学習の進め方の節（#study-basics）が無い`);
    const cards = [...sec[1].matchAll(/<a class="gcard" href="([^"]+)"/g)].map(m => m[1]);
    assert.deepEqual(cards, [guidesIndexPath(s.dir)], `${s.dir}: 学習ガイドのカードがまとめたページ 1 枚でない`);
    assert.ok(!/…<\/p>/.test(sec[1]), `${s.dir}: 学習ガイドのカードの文が「…」で切れている`);
  }
});
