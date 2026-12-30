/**
 * 書籍の個別ページを作るかの判定（build/lib/book-page.mjs）と、作らない本を図鑑の一覧へ
 * まとめた結果の検査（2026-12-30〜。AdSense の「有用性の低いコンテンツ」への対応）。
 *
 *   判定      … 評価準備中・一覧ファイル（build/data/book-page-consolidation.json）・keep・参照
 *   転送ページ … 個別ページの無い本の古い URL に、一覧の行へ送る 1 枚がある（build/lib/redirect-stub.mjs）
 *   一覧の行   … /<科目>/books/ に id="<本の id>" の行がある。リンク・購入ボタン・「準備中」の札を持たない
 *   リンク     … 生成済みのページ・配信データ・画面の JS が、転送ページを経由させない
 *   sitemap   … 転送ページを載せない
 *
 * 生成物を読むので、先に生成スクリプト（npm run build）を流す。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { ROOT } from './helpers.mjs';

const { SUBJECTS, ORIGIN, esc } = await import('../build/lib/extract.mjs');
const { loadSubjectData } = await import('../build/lib/load-subject-data.mjs');
const { displayName } = await import('../build/lib/booktitle.mjs');
const {
  bookPageStatus, hasBookPage, bookHref, bookListAnchor, bookPagePath, bookPageSummary,
  referencedBooks, loadConsolidation,
} = await import('../build/lib/book-page.mjs');
const { renderRedirectStub, isRedirectStub, redirectTarget, REDIRECT_MARKER } = await import('../build/lib/redirect-stub.mjs');
const { clientBooks, clientLegal } = await import('../build/lib/subject-assets.mjs');

const require = createRequire(import.meta.url);
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

const DATA = Object.fromEntries(SUBJECTS.map(s => [s.dir, loadSubjectData(ROOT, s.dir)]));
const ALL = SUBJECTS.flatMap(s => DATA[s.dir].books.map(b => ({ dir: s.dir, b })));
const NO_PAGE = ALL.filter(x => !hasBookPage(x.dir, x.b));
const WITH_PAGE = ALL.filter(x => hasBookPage(x.dir, x.b));
const NO_PAGE_KEYS = new Set(NO_PAGE.map(x => `${x.dir}/${x.b.id}`));

/** 購入・広告のリンク（書籍ページの検査と同じ形） */
const BUY_OR_AD = /data-rt-buy=|amazon\.co\.jp|amzn\.to|rakuten\.co\.jp|adsbygoogle|googlesyndication/;

/** ルートからの HTML（dist/ などの写しと、テスト・文書を除く） */
const SKIP = new Set(['.git', 'node_modules', 'dist', 'data', 'test-results', 'playwright-report', 'e2e', 'build', 'test', 'docs', 'private', '.agents', '.claude']);
function htmlFiles(dir = ROOT, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name) || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) htmlFiles(p, out);
    else if (e.name.endsWith('.html')) out.push(p);
  }
  return out;
}
const rel = (f) => path.relative(ROOT, f).split(path.sep).join('/');
const HTML = htmlFiles().map(f => ({ rel: rel(f), src: fs.readFileSync(f, 'utf8') }));
const PAGES = HTML.filter(h => !isRedirectStub(h.src));

/** ソースの中の、個別ページの無い本の個別ページ URL（相対・自サイトの絶対 URL のどちらも） */
function noPageUrlsIn(src) {
  const out = new Set();
  for (const m of String(src).matchAll(/(?:https:\/\/route-taizen\.com)?\/([a-z]+)\/books\/([a-z0-9_-]+)\//g)) {
    if (NO_PAGE_KEYS.has(`${m[1]}/${m[2]}`)) out.add(`/${m[1]}/books/${m[2]}/`);
  }
  return [...out];
}

/* ============================================================
   判定
   ============================================================ */

test('判定: 評価準備中の本は、参照が無ければ個別ページを作らない', () => {
  const st = bookPageStatus('english', { id: 'zz-test-provisional', name: 'テスト', provisional: true });
  assert.deepEqual(st, { hasPage: false, reason: 'provisional', keptBy: [] });
  assert.equal(bookHref('english', { id: 'zz-test-provisional', provisional: true }), '/english/books/#zz-test-provisional');
});

test('判定: 評価済みで一覧ファイルに無い本は、個別ページを作る', () => {
  const st = bookPageStatus('english', { id: 'zz-test-rated', name: 'テスト', diff: 5 });
  assert.deepEqual(st, { hasPage: true, reason: null, keptBy: [] });
  assert.equal(bookHref('english', { id: 'zz-test-rated', diff: 5 }), '/english/books/zz-test-rated/');
  assert.equal(bookPagePath('english', 'x'), '/english/books/x/');
  assert.equal(bookListAnchor('english', 'x'), '/english/books/#x');
});

test('判定: 一覧ファイルの本（閲覧 0）は個別ページを作らない。参照されている本だけ残す', () => {
  const c = loadConsolidation();
  const refs = referencedBooks();
  assert.ok(c.keys.size > 0, '一覧ファイルが空');
  const byKey = new Map(ALL.map(x => [`${x.dir}/${x.b.id}`, x]));
  const quiet = [...c.keys].map(k => byKey.get(k)).filter(x => x && !x.b.provisional);
  const free = quiet.find(x => !refs.has(`${x.dir}/${x.b.id}`));
  assert.ok(free, '参照の無い閲覧 0 の本が見つからない');
  assert.deepEqual(bookPageStatus(free.dir, free.b), { hasPage: false, reason: 'quiet', keptBy: [] });
  const kept = quiet.find(x => refs.has(`${x.dir}/${x.b.id}`));
  if (kept) {
    const st = bookPageStatus(kept.dir, kept.b);
    assert.equal(st.hasPage, true);
    assert.equal(st.reason, 'quiet');
    assert.ok(st.keptBy.length > 0);
  }
});

test('判定: 一覧ファイルの行（books・keep）はすべて収録している本を指す', () => {
  const raw = JSON.parse(read('build/data/book-page-consolidation.json'));
  const ids = new Set(ALL.map(x => `${x.dir}/${x.b.id}`));
  const stale = [...raw.books, ...raw.keep].map(r => `${r.subject}/${r.id}`).filter(k => !ids.has(k));
  assert.deepEqual(stale, [], `収録していない本が一覧ファイルに残っている（行を消す）: ${stale.join(', ')}`);
  // 評価準備中の本は books に書かない（評価を書けば自動で戻る）
  const provInBooks = raw.books.filter(r => ALL.find(x => x.dir === r.subject && x.b.id === r.id)?.b.provisional);
  assert.deepEqual(provInBooks, [], '評価準備中の本が books に入っている');
});

test('判定: keep の本は、一覧ファイルに当たっても個別ページを残す（記事の自動の表から参照）', () => {
  const c = loadConsolidation();
  assert.ok(c.keep.size > 0, 'keep が空');
  for (const k of c.keep.keys()) {
    const [dir, id] = k.split('/');
    const b = DATA[dir].books.find(x => x.id === id);
    const st = bookPageStatus(dir, b);
    assert.equal(st.hasPage, true, `${k}: keep なのに個別ページが無い`);
    if (st.reason) assert.ok(st.keptBy.includes('article'), `${k}: 残した理由に記事が入っていない`);
  }
});

test('判定: 評価準備中の本は、記事やルートから参照されていても個別ページを作らない', () => {
  const routeBook = DATA.english.books.find(b => referencedBooks().get(`english/${b.id}`)?.includes('route'));
  assert.ok(routeBook, 'ルートに載る本が見つからない');
  assert.deepEqual(bookPageStatus('english', { ...routeBook, provisional: true }), { hasPage: false, reason: 'provisional', keptBy: [] });
  const left = ALL.filter(x => x.b.provisional && bookPageStatus(x.dir, x.b).hasPage).map(x => `${x.dir}/${x.b.id}`);
  assert.deepEqual(left, []);
});

test('判定: 集計は全冊を数え、ページの無い本の数と転送ページの数が一致する', () => {
  const sum = bookPageSummary(Object.fromEntries(SUBJECTS.map(s => [s.dir, DATA[s.dir].books])));
  assert.equal(sum.total, ALL.length);
  assert.equal(sum.withPage + sum.noPage.provisional + sum.noPage.quiet, sum.total);
  assert.equal(sum.noPage.provisional + sum.noPage.quiet, NO_PAGE.length);
  const stubs = HTML.filter(h => /^[a-z]+\/books\/[^/]+\/index\.html$/.test(h.rel) && isRedirectStub(h.src));
  assert.equal(stubs.length, NO_PAGE.length, '書籍の転送ページの数が、個別ページの無い本の数と違う');
});

/* ============================================================
   転送ページ
   ============================================================ */

test('転送ページ: 作った HTML は isRedirectStub で見分けられ、行き先と canonical を持つ', () => {
  const html = renderRedirectStub({ to: '/english/books/#x', canonical: '/english/books/', title: 'X（英語の参考書一覧）', text: 'Xは英語の参考書一覧に載せています' });
  assert.ok(isRedirectStub(html));
  assert.equal(redirectTarget(html), '/english/books/#x');
  assert.ok(html.includes(REDIRECT_MARKER));
  assert.ok(html.includes(`<link rel="canonical" href="${ORIGIN}/english/books/">`));
  assert.doesNotMatch(html, /<script\b/);
  assert.throws(() => renderRedirectStub({ to: 'english/books/', canonical: '/english/books/', title: 't', text: 't' }));
  assert.throws(() => renderRedirectStub({ to: '/english/books/#x', canonical: '/english/books/#x', title: 't', text: 't' }));
  // 目印だけ・refresh だけのページは転送ページとして扱わない
  assert.equal(isRedirectStub(`<html>${REDIRECT_MARKER}</html>`), false);
  assert.equal(isRedirectStub('<meta http-equiv="refresh" content="0; url=/x/">'), false);
  assert.equal(redirectTarget('<html></html>'), null);
});

test('転送ページ: 個別ページの無い本の古い URL は、その本の一覧の行へ送る 1 枚だけ', () => {
  const bad = [];
  for (const { dir, b } of NO_PAGE) {
    const r = `${dir}/books/${b.id}/index.html`;
    if (!exists(r)) { bad.push(`${r}: 無い（古い URL が 404 になる）`); continue; }
    const src = read(r);
    if (!isRedirectStub(src)) { bad.push(`${r}: 転送ページでない`); continue; }
    if (redirectTarget(src) !== bookListAnchor(dir, b.id)) bad.push(`${r}: 行き先が ${redirectTarget(src)}`);
    if (!src.includes(`<link rel="canonical" href="${ORIGIN}/${dir}/books/">`)) bad.push(`${r}: canonical が一覧でない`);
    if (/<script\b/.test(src)) bad.push(`${r}: <script> がある`);
    if (BUY_OR_AD.test(src)) bad.push(`${r}: 広告・購入リンクがある`);
    if (!src.includes(esc(displayName(b, dir)))) bad.push(`${r}: 書名が無い`);
  }
  assert.deepEqual(bad.slice(0, 10), [], bad.slice(0, 10).join('\n'));
});

test('転送ページ: 個別ページのある本の URL は通常のページ（転送ページになっていない）', () => {
  const bad = WITH_PAGE.filter(({ dir, b }) => !exists(`${dir}/books/${b.id}/index.html`) || isRedirectStub(read(`${dir}/books/${b.id}/index.html`)))
    .map(({ dir, b }) => `${dir}/${b.id}`);
  assert.deepEqual(bad.slice(0, 10), [], bad.slice(0, 10).join('\n'));
});

test('転送ページ: すべての転送ページの行き先が実在し、#id がそのページにある', () => {
  const bad = [];
  for (const h of HTML.filter(x => isRedirectStub(x.src))) {
    const to = redirectTarget(h.src);
    const [p, frag] = to.split('#');
    const target = `${p.replace(/^\//, '')}index.html`;
    if (!exists(target)) { bad.push(`${h.rel}: 行き先 ${to} が無い`); continue; }
    const tsrc = read(target);
    if (isRedirectStub(tsrc)) bad.push(`${h.rel}: 行き先 ${to} がまた転送ページ`);
    if (frag && !tsrc.includes(` id="${frag}"`)) bad.push(`${h.rel}: 行き先に id="${frag}" が無い`);
    if (!h.src.includes(`<link rel="canonical" href="${ORIGIN}${p}">`)) bad.push(`${h.rel}: canonical が行き先の ${p} でない`);
  }
  assert.deepEqual(bad.slice(0, 10), [], bad.slice(0, 10).join('\n'));
});

/* ============================================================
   一覧の行
   ============================================================ */

test('一覧: 個別ページの無い本は id 付きの行で載り、リンク・購入ボタン・「準備中」の札を持たない', () => {
  const bad = [];
  for (const s of SUBJECTS) {
    const src = read(`${s.dir}/books/index.html`);
    const ids = [...src.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
    const dup = ids.filter((x, i) => ids.indexOf(x) !== i);
    if (dup.length) bad.push(`${s.dir}: id が重なっている（${[...new Set(dup)].join(', ')}）`);
    for (const { b } of NO_PAGE.filter(x => x.dir === s.dir)) {
      const m = src.match(new RegExp(`<div class="brow" id="${b.id}"[^>]*>([\\s\\S]*?)\\n      </div>`));
      if (!m) { bad.push(`${s.dir}/${b.id}: 一覧に行が無い`); continue; }
      const row = m[1];
      if (/<a\b/.test(row)) bad.push(`${s.dir}/${b.id}: 行にリンクがある`);
      if (BUY_OR_AD.test(row)) bad.push(`${s.dir}/${b.id}: 行に購入・広告のリンクがある`);
      if (/準備中|未評価/.test(row)) bad.push(`${s.dir}/${b.id}: 行に「準備中」「未評価」の札がある`);
      if (!row.includes(`<b>${esc(displayName(b, s.dir))}</b>`)) bad.push(`${s.dir}/${b.id}: 書名が無い`);
      if (b.pub && !row.includes(esc(b.pub))) bad.push(`${s.dir}/${b.id}: 出版社が無い`);
      if (b.isbn13 && !row.includes(`ISBN ${b.isbn13}`)) bad.push(`${s.dir}/${b.id}: ISBN が無い`);
      if (!b.isbn13 && /ISBN/.test(row)) bad.push(`${s.dir}/${b.id}: ISBN が無いのに ISBN の欄がある`);
      if (b.provisional && /難易度/.test(row)) bad.push(`${s.dir}/${b.id}: 難易度の無い本に難易度の欄がある`);
      // ひとこと説明は説明文の 1 文目。文字数で切って「…」で終える形に戻さない
      const desc = (row.match(/<p>([^<]*)<\/p>/) || [])[1];
      if (b.desc && !desc) bad.push(`${s.dir}/${b.id}: 説明文があるのにひとこと説明が無い`);
      if (desc && /…$/.test(desc)) bad.push(`${s.dir}/${b.id}: ひとこと説明が文の途中の「…」で終わっている`);
      if (desc && b.desc && !String(b.desc).replace(/\s+/g, ' ').trim().startsWith(desc.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>'))) {
        bad.push(`${s.dir}/${b.id}: ひとこと説明が説明文の書き出しと一致しない`);
      }
    }
  }
  assert.deepEqual(bad.slice(0, 10), [], bad.slice(0, 10).join('\n'));
});

test('一覧: 収録冊数は変わらず、ページのある本はカードで個別ページへ張る', () => {
  for (const s of SUBJECTS) {
    const src = read(`${s.dir}/books/index.html`);
    const cards = [...src.matchAll(/<a class="bcard" href="\/[a-z]+\/books\/([a-z0-9_-]+)\/"/g)].map(m => m[1]);
    const rows = [...src.matchAll(/<div class="brow" id="([^"]+)"/g)].map(m => m[1]);
    assert.equal(cards.length + rows.length, DATA[s.dir].books.length, `${s.dir}: カードと行の数が収録冊数と違う`);
    assert.deepEqual(new Set(cards), new Set(WITH_PAGE.filter(x => x.dir === s.dir).map(x => x.b.id)), `${s.dir}: カードの本が個別ページのある本と違う`);
    assert.deepEqual(new Set(rows), new Set(NO_PAGE.filter(x => x.dir === s.dir).map(x => x.b.id)), `${s.dir}: 行の本が個別ページの無い本と違う`);
    assert.match(src, new RegExp(`${s.ja}の参考書一覧　${DATA[s.dir].books.length}冊`));
    // 構造化データの ItemList も転送ページの URL を指さない
    assert.deepEqual(noPageUrlsIn(src), [], `${s.dir}/books/: 転送ページの URL がある`);
  }
});

/* ============================================================
   サイト内のリンク
   ============================================================ */

test('リンク: 生成済みのページに、個別ページの無い本への /<科目>/books/<id>/ が 1 本も無い', () => {
  const bad = [];
  for (const h of PAGES) {
    const hit = noPageUrlsIn(h.src);
    if (hit.length) bad.push(`${h.rel}: ${hit.slice(0, 3).join(' ')}`);
  }
  assert.deepEqual(bad.slice(0, 10), [], `転送ページを経由するリンク（bookHref を通す）:\n${bad.slice(0, 10).join('\n')}`);
});

test('リンク: 記事・志望校別ルート・大学別ページは、個別ページの無い本へリンクしない', () => {
  /* 本文から参照される本は build/lib/book-page.mjs の参照判定で個別ページを残す。
     自動で作る表など、本文データから参照が求まらない箇所が個別ページの無い本を指したらここで落ちる */
  const provisional = new Set(ALL.filter(x => x.b.provisional).map(x => `${x.dir}/${x.b.id}`));
  const area = /^([a-z]+\/guides\/|guides\/|[a-z]+\/routes\/|univ\/)/;
  const bad = [];
  for (const h of PAGES.filter(x => area.test(x.rel))) {
    for (const m of h.src.matchAll(/href="\/([a-z]+)\/books\/(?:#([a-z0-9_-]+)|([a-z0-9_-]+)\/)"/g)) {
      const key = `${m[1]}/${m[2] || m[3]}`;
      // 評価準備中の本は参照があっても個別ページを作らない。一覧の行（#id）へのリンクだけを許す
      if (m[2] && provisional.has(key)) continue;
      if (NO_PAGE_KEYS.has(key)) bad.push(`${h.rel} → ${key}`);
    }
  }
  const uniq = [...new Set(bad)];
  assert.deepEqual(uniq.slice(0, 20), [],
    `個別ページの無い本へリンクしている。build/data/book-page-consolidation.json の keep に {subject, id, pages} を足して個別ページを残す:\n${uniq.slice(0, 20).join('\n')}`);
});

test('リンク: 一覧の行へのリンク（/<科目>/books/#<id>）は、一覧に実在する行を指す', () => {
  const ids = Object.fromEntries(SUBJECTS.map(s => [s.dir, new Set([...read(`${s.dir}/books/index.html`).matchAll(/\sid="([^"]+)"/g)].map(m => m[1]))]));
  const bad = [];
  for (const h of PAGES) {
    for (const m of h.src.matchAll(/href="\/([a-z]+)\/books\/#([^"]+)"/g)) {
      if (!ids[m[1]] || !ids[m[1]].has(m[2])) bad.push(`${h.rel} → /${m[1]}/books/#${m[2]}`);
    }
  }
  assert.deepEqual([...new Set(bad)].slice(0, 10), [], [...new Set(bad)].slice(0, 10).join('\n'));
});

test('リンク: sitemap に転送ページと個別ページの無い本が無い', () => {
  const xml = read('sitemap.xml');
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  const bad = locs.filter(u => {
    const p = u.slice(ORIGIN.length);
    const f = `${p.replace(/^\//, '')}index.html`;
    return exists(f) && isRedirectStub(read(f));
  });
  assert.deepEqual(bad.slice(0, 10), [], `転送ページが sitemap に載っている:\n${bad.slice(0, 10).join('\n')}`);
  assert.deepEqual(noPageUrlsIn(xml), []);
  // 学習ガイドのように 1 ページへまとめた先は載る（転送ページの子だけを外す）
  for (const h of PAGES.filter(x => /^[a-z]+\/guides\/[^/]+\/index\.html$/.test(x.rel) && !/noindex/.test(x.src))) {
    assert.ok(locs.includes(`${ORIGIN}/${h.rel.replace(/index\.html$/, '')}`), `${h.rel} が sitemap に無い`);
  }
});

/* ============================================================
   配信データと画面の JS
   ============================================================ */

test('配信データ: 4 つの配信データの「個別ページが無い」印が判定と一致する', () => {
  for (const s of SUBJECTS) {
    const j = JSON.parse(read(`assets/generated/subjects/${s.dir}.books.json`));
    for (const b of j.books) assert.equal(b.noPage === true, NO_PAGE_KEYS.has(`${s.dir}/${b.id}`), `${s.dir}.books.json: ${b.id}`);
    // 生成側の関数も同じ印を返す（事前描画・テストもこれを使う）
    for (const b of clientBooks(DATA[s.dir])) assert.equal(b.noPage === true, NO_PAGE_KEYS.has(`${s.dir}/${b.id}`));
  }
  const g = {};
  vm.runInNewContext(read('assets/js/book-index.js'), { window: g });
  const idx = g.RT_BOOK_INDEX;
  for (const row of idx.books) assert.equal(row[6] === 1, NO_PAGE_KEYS.has(`${idx.subjects[row[0]][0]}/${row[1]}`), `book-index.js: ${row[1]}`);
  const facets = JSON.parse(read('assets/generated/search-facets.json'));
  for (const b of facets.books) assert.equal(b.np === 1, NO_PAGE_KEYS.has(`${facets.subjects[b.s].id}/${b.id}`), `search-facets.json: ${b.id}`);
  const kb = JSON.parse(read('assets/generated/chat-kb.json'));
  for (const row of kb.books) assert.equal(row[12] === 1, NO_PAGE_KEYS.has(`${kb.subjects[row[0]].id}/${row[1]}`), `chat-kb.json: ${row[1]}`);
});

test('配信データ: 画面の JS は印だけを見る（判定を複製しない）', () => {
  const files = ['compare.js', 'search.js', 'search-page.js', 'chat-engine.js', 'chat.js', ...SUBJECTS.map(s => `subject-${s.dir}.js`)];
  for (const f of files) {
    const src = read(`assets/js/${f}`);
    assert.doesNotMatch(src, /book-page-consolidation|keptBy|referencedBooks/, `${f}: 判定を JS に持ち込んでいる`);
  }
  for (const s of SUBJECTS) {
    assert.match(read(`assets/js/subject-${s.dir}.js`), /const detail = b\.noPage \? "" : `<div class="mb-block"><h6>この参考書をもっと詳しく<\/h6>/,
      `subject-${s.dir}.js: 個別ページの無い本に詳細ページのボタンを出している`);
  }
  assert.match(read('assets/js/compare.js'), /b\.noPage \? '\/' \+ x\.key\.dir \+ '\/books\/#' \+ b\.id/);
  assert.match(read('assets/js/search-page.js'), /b\.np === 1 \? '\/' \+ subject\.id \+ '\/books\/#' \+ b\.id/);
  assert.match(read('assets/js/search.js'), /b\[6\] === 1 \? "\/" \+ dir \+ "\/books\/#" \+ b\[1\]/);
});

/** 科目トップの JS を vm で起動し、詳細（openModal）の中身を返す。build/prerender-tops.mjs と同じ起動の仕方 */
function modalHtml(dir, id) {
  const html = new Map();
  const noop = () => {};
  const el = (k) => new Proxy({}, {
    get: (t, p) => {
      if (p === 'innerHTML') return html.get(k) || '';
      if (p === 'value' || p === 'textContent') return '';
      if (p === 'classList') return { add: noop, remove: noop, toggle: () => false, contains: () => false };
      if (p === 'style' || p === 'dataset') return {};
      if (p === 'children') return [];
      if (typeof p === 'symbol') return undefined;
      if (p === 'querySelectorAll') return () => [];
      return () => null;
    },
    set: (t, p, v) => { if (p === 'innerHTML') html.set(k, String(v)); return true; },
  });
  const nodes = new Map();
  const doc = {
    getElementById: (k) => { if (!nodes.has(k)) nodes.set(k, el(k)); return nodes.get(k); },
    querySelector: () => null, querySelectorAll: () => [], createElement: () => el('#tmp'),
    addEventListener: noop, removeEventListener: noop, body: el('body'), documentElement: el('html'), activeElement: null,
  };
  const share = { setup: noop, beforeQuiz: () => '', beforeResult: () => '', afterResult: () => '', routeBlock: () => '' };
  const win = {
    addEventListener: noop, location: { hash: '', href: '', search: '', pathname: `/${dir}/` },
    matchMedia: () => ({ matches: false, addEventListener: noop }),
    RTShare: share, RTPace: { setup: noop, apply: noop }, RTBunri: { needsAsk: () => false, ask: () => '' }, document: doc,
  };
  const ctx = {
    console: { log: noop, warn: noop, error: noop }, document: doc, window: win, RTShare: share, RTPace: win.RTPace, RTBunri: win.RTBunri,
    localStorage: { getItem: () => null, setItem: noop, removeItem: noop }, sessionStorage: { getItem: () => null, setItem: noop },
    navigator: { userAgent: '' }, location: win.location, history: { replaceState: noop, pushState: noop, state: null },
    setTimeout: noop, setInterval: noop, clearTimeout: noop, addEventListener: noop, requestAnimationFrame: noop,
    URL, URLSearchParams, Math, Date, JSON, Intl,
  };
  ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  for (const f of ['subject-common.js', `subject-${dir}.js`]) {
    try { vm.runInContext(read(`assets/js/${f}`), ctx); } catch { /* 初期化が DOM に触れて落ちるのは想定内 */ }
  }
  const d = DATA[dir];
  try {
    win.RT_SUBJECT_APP({ config: d.config, stages: d.stages, tiers: d.tiers, legal: clientLegal(), routes: d.routes, unis: d.unis, guides: d.guides, books: clientBooks(d), focus: d.focus });
  } catch { /* 同上 */ }
  win.openModal(id);
  return html.get('modalInner') || '';
}

test('画面: 図鑑の詳細は、個別ページの無い本に詳細ページのボタンを出さず、ある本には出す', () => {
  for (const s of SUBJECTS) {
    const none = NO_PAGE.find(x => x.dir === s.dir);
    const some = WITH_PAGE.find(x => x.dir === s.dir);
    if (none) {
      const h = modalHtml(s.dir, none.b.id);
      assert.ok(h.includes('modal__head'), `${s.dir}: 詳細が描かれていない`);
      assert.doesNotMatch(h, /detail-btn/, `${s.dir}/${none.b.id}: 詳細ページのボタンがある`);
      assert.deepEqual(noPageUrlsIn(h), []);
    }
    if (some) assert.match(modalHtml(s.dir, some.b.id), new RegExp(`class="detail-btn" href="/${s.dir}/books/${some.b.id}/"`));
  }
});

test('画面: 相談チャットは、個別ページの無い本を一覧の行へ張り、「購入リンクあり」と書かない', () => {
  const E = require('../assets/js/chat-engine.js');
  const kb = JSON.parse(read('assets/generated/chat-kb.json'));
  kb.ext = {};
  const respond = (st, input) => {
    let r = E.respond(kb, st, input);
    if (r.need) {
      for (const k of r.need) { const [kind, s] = k.split(':'); kb.ext[k] = JSON.parse(read(`assets/generated/subjects/${s}.${kind}.json`)); }
      r = E.respond(kb, st, input);
    }
    return r;
  };
  const talk = (inputs) => { let st = null, r; for (const i of inputs) { r = respond(st, i); st = r.state; } return r; };
  // 書名だけで一意に引ける、個別ページの無い本
  const target = NO_PAGE.find(x => x.dir === 'english' && x.b.id === 'sokutan-nyumon') || NO_PAGE.find(x => x.dir === 'english');
  const name = displayName(target.b, 'english');
  const card = talk([null, { text: name }]).messages.map(m => m.html).join('');
  assert.ok(card.includes(`href="/english/books/#${target.b.id}"`), `${name}: 一覧の行へ張っていない`);
  assert.deepEqual(noPageUrlsIn(card), []);
  const price = talk([null, { text: `${name}の値段は？` }]).messages.map(m => m.html).join('');
  assert.ok(price.includes(`href="/english/books/#${target.b.id}"`));
  assert.doesNotMatch(price, new RegExp(`${name}のページ（購入リンクあり）`));
  // ページのある本は従来どおり個別ページへ
  const nx = talk([null, { text: 'ネクステの値段は？' }]).messages.map(m => m.html).join('');
  assert.match(nx, /href="\/english\/books\/nextstage\/"[^>]*>[^<]*のページ（購入リンクあり）/);
});

test('OGP: 個別ページの無い本の画像は台帳に無く、ある本の画像は台帳にある', () => {
  const files = JSON.parse(read('build/data/ogp-hashes.json')).files;
  const stale = NO_PAGE.map(({ dir, b }) => `assets/ogp/${dir}/${b.id}.png`).filter(r => r in files);
  assert.deepEqual(stale.slice(0, 10), [], `台帳に残っている（node build/gen-ogp.mjs を流す）: ${stale.slice(0, 10).join(', ')}`);
  const missing = WITH_PAGE.map(({ dir, b }) => `assets/ogp/${dir}/${b.id}.png`).filter(r => !(r in files));
  assert.deepEqual(missing.slice(0, 10), [], missing.slice(0, 10).join(', '));
});
