/**
 * 新刊の一覧 `/new/` を作る（仕様書 4.4）。
 *
 *   node build/generate-new.mjs
 *
 * 載せるのは 2 種類。いちばん新しい刊行年に出た評価済みの本と、全科目の `provisional: true` の本
 * （build/lib/newbooks.mjs の isProvisional）。後者は評価が固まるまで難易度・到達目安は出さず、
 * 書名・出版社・ISBN・刊行年と役割だけを載せる。
 * **0 冊のときもページは作る**（フッターとポータルからリンクしているので、消すとリンク切れになる）。
 *
 * 2026-12-30 に、ページ名を「新刊・評価準備中」から「新刊」に改め、評価済みの本を先に並べた。
 * ナビとフッターに全ページで「評価準備中」と出ていると、作成途中のサイトに見えるため
 * （AdSense の 4 度目の不承認への対応）。評価待ちの本は節を分けて事実のまま載せ、
 * 0 冊の日はその節ごと出さない。
 * 公開経路: build/all.mjs の STEPS / build/build-public.mjs の ALLOW_DIRS（'new'）/ sitemap。
 *
 * 2026-12-30 から、評価待ちの本は個別ページを持たない（build/lib/book-page.mjs）。
 * この節はそれらの書誌の一覧として読めるようにし、書名のリンクは bookHref() に任せる
 * （科目の参考書一覧の行へ送る）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SUBJECTS, SUB_LABELS, ORIGIN, esc } from './lib/extract.mjs';
import { loadSubjectData } from './lib/load-subject-data.mjs';
import { isProvisional } from './lib/newbooks.mjs';
import { displayName } from './lib/booktitle.mjs';
import { head, topBars, portalHeader, footer, crumbs, jsonLd, breadcrumbLd } from './lib/parts.mjs';
import { recordDate, saveDates } from './lib/updated.mjs';
import { bookHref } from './lib/book-page.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const data = {};
const counts = {};
for (const s of SUBJECTS) { data[s.dir] = loadSubjectData(ROOT, s.dir); counts[s.dir] = data[s.dir].books.length; }

/* 科目ごとの評価待ちの本。並び順は刊行年の新しい順 → 書名（新刊は難易度を持たないので難易度では並べない） */
const groups = SUBJECTS.map(s => ({
  s,
  books: data[s.dir].books.filter(isProvisional)
    .sort((a, b) => (b.year || 0) - (a.year || 0) || String(a.name).localeCompare(String(b.name), 'ja')),
})).filter(g => g.books.length);
const total = groups.reduce((a, g) => a + g.books.length, 0);

/* 直近の刊行年に出た本（評価は済んでいる）。
   評価待ちは 0 冊の日が続くので、そのときこのページは「いま評価待ちの本はありません」の
   1 行だけになり、フッターとポータルから来た人に何も渡せていなかった。
   このページを見に来る動機は「最近出た本を知りたい」なので、収録済みの本のうち
   いちばん新しい刊行年のものを科目別に並べる。**刊行年は書誌情報で、推定値ではない。**
   年は data/subjects/<科目>/books.json の最大値から決める（西暦を固定で書かない）。 */
const LATEST_YEAR = Math.max(...SUBJECTS.flatMap(s => data[s.dir].books.map(b => Number(b.year) || 0)));
const latest = SUBJECTS.map(s => ({
  s,
  books: data[s.dir].books
    .filter(b => Number(b.year) === LATEST_YEAR && !isProvisional(b))
    .sort((a, b) => String(a.name).localeCompare(String(b.name), 'ja')),
})).filter(g => g.books.length);
const latestTotal = latest.reduce((a, g) => a + g.books.length, 0);

const url = `${ORIGIN}/new/`;
const updated = recordDate('page:new', [
  groups.map(g => [g.s.dir, g.books.map(b => b.id)]),
  latest.map(g => [g.s.dir, g.books.map(b => b.id)]),
]);
const title = `新刊の参考書 - ルート大全`;
const desc = '最近刊行された大学受験の参考書と、新しく収録した参考書を科目別にまとめた一覧です。書名・出版社・刊行年・役割と、評価が済んだ本は難易度・到達目安を載せています。';
const crumbItems = [
  { name: 'ルート大全', url: '/', absUrl: `${ORIGIN}/` },
  { name: '新刊', url: '/new/', absUrl: url },
];

/* 評価待ちの本。評価済みの新刊のあとに節を分けて置く。0 冊の日は節ごと出さない */
const body = total ? `  <div class="block" style="margin-top:34px">
    <div class="eyebrow">Newly added</div>
    <h2 class="sec">難易度を付ける前の、新しく収録した本</h2>
    <p class="sec-lead">新しく収録した本のうち、同じ役割の本と比べる材料（出版社が公表している対象レベル・構成など）がまだそろわない ${total} 冊の書誌です。書名・出版社・刊行年・ISBN と、図鑑での役割を載せています。材料のないまま難易度を推定すると物差し自体が狂うので、難易度と到達目安は材料がそろってから付けます。書名からは、その本を載せている科目の参考書一覧（1 冊ごとのページがある本はそのページ）へ移れます。判断の基準は<a href="/methodology/">データの作り方</a>にまとめています。</p>
  </div>

${groups.map(({ s, books }) => `  <section class="block">
    <div class="eyebrow">${esc(s.en)}</div>
    <h2 class="sec">${esc(s.ja)}<span class="ncount">${books.length}冊</span></h2>
    <ul class="nlist nlist--pending">
${books.map(b => {
    const st = data[s.dir].stages[b.stage] || {};
    const field = b.sub ? SUB_LABELS[b.sub] : '';
    return `      <li><a href="${bookHref(s.dir, b)}">${esc(displayName(b, s.dir))}</a>
        <span>${esc(b.pub || '—')}${b.year ? `／<span class="nw">${b.year} 年</span>` : ''}${b.isbn13 ? `／<span class="nw">ISBN ${esc(b.isbn13)}</span>` : ''}</span>
        <span>${esc([field, st.label].filter(Boolean).join('・') || '—')}</span></li>`;
  }).join('\n')}
    </ul>
  </section>`).join('\n\n')}` : '';

/* 評価済みの本も評価待ちの本も無い日だけ、空の理由を 1 行出す */
const emptyBody = !total && !latestTotal ? `  <section class="block">
    <p class="nempty">いま掲載している新刊はありません。</p>
  </section>` : '';

/* 最新の刊行年に出た本（評価済み）。ページの先頭に置く */
const latestBody = latestTotal ? `  <div class="block" style="margin-top:34px">
    <div class="eyebrow">This year</div>
    <h2 class="sec">${LATEST_YEAR} 年に刊行された参考書</h2>
    <p class="sec-lead">評価が済んだ本のうち ${latestTotal} 冊が ${LATEST_YEAR} 年の刊行です。改訂版・新課程対応版を含みます。難易度と到達目安は各行に添えています。</p>
  </div>

${latest.map(({ s, books }) => `  <section class="block">
    <div class="eyebrow">${esc(s.en)}</div>
    <h2 class="sec">${esc(s.ja)}<span class="ncount">${books.length}冊</span></h2>
    <ul class="nlist nlist--latest">
${books.map(b => {
    const st = data[s.dir].stages[b.stage] || {};
    const field = b.sub ? SUB_LABELS[b.sub] : '';
    return `      <li><a href="${bookHref(s.dir, b)}">${esc(displayName(b, s.dir))}</a>
        <span>${esc(b.pub || '—')}${esc([field, st.label].filter(Boolean).join('・') ? `／${[field, st.label].filter(Boolean).join('・')}` : '')}　難易度 ${b.diff}／${esc(b.hensachi || '—')}</span></li>`;
  }).join('\n')}
    </ul>
  </section>`).join('\n\n')}` : '';

const ld = {
  '@context': 'https://schema.org',
  '@graph': [
    breadcrumbLd(crumbItems, `${url}#breadcrumb`),
    { '@type': 'CollectionPage', '@id': `${url}#webpage`, url, name: title, description: desc, inLanguage: 'ja',
      dateModified: updated, isPartOf: { '@id': `${ORIGIN}/#website` }, breadcrumb: { '@id': `${url}#breadcrumb` } },
  ],
};

const html = `<!DOCTYPE html>
<html lang="ja">
<head>
${head({ title, desc, url, ogImage: `${ORIGIN}/assets/ogp.png` })}
<style>
:root{--sc:#24427C}
.ncount{font-family:var(--mono);font-size:11px;color:var(--muted);font-weight:600;margin-left:10px}
.nlist{list-style:none;margin-top:14px;display:flex;flex-direction:column;gap:1px;background:var(--line);border:1px solid var(--line);box-shadow:var(--sh-s)}
.nlist li{background:var(--surface);padding:13px 16px}
.nlist a{font-weight:700;color:var(--ink);text-decoration:underline;text-decoration-color:var(--line-d);text-underline-offset:3px;padding:3px 0;display:inline-block}
.nlist span{display:block;font-size:12px;color:var(--muted);margin-top:3px}
.nlist span .nw{display:inline;margin:0;white-space:nowrap}
.nlist b{color:var(--accent-deep);font-weight:700}
.nempty{font-size:14px;color:var(--ink-2);padding:18px 0}
</style>
</head>
<body>

${topBars('')}

${portalHeader()}

<main class="wrap">
  ${crumbs(crumbItems)}

  <div class="block" style="margin-top:26px">
    <div class="eyebrow">New books</div>
    <h1 class="sec" style="font-size:29px">新刊の参考書</h1>
    <p class="sec-lead">${latestTotal ? `${LATEST_YEAR} 年に刊行された参考書` : ''}${latestTotal && total ? 'と、' : ''}${total ? '新しく収録した参考書' : ''}${latestTotal || total ? 'を科目別にまとめています。' : ''}${total ? '難易度と到達目安は、同じ役割の本と比べる材料がそろった本にだけ付けています。' : (latestTotal ? 'いずれも難易度と到達目安を各行に添えています。' : '')}</p>
    <p class="page-updated">最終更新: <time datetime="${updated}">${updated}</time></p>
  </div>

${latestBody}

${body}
${emptyBody}
</main>

${footer('', counts)}

${jsonLd(ld)}

</body>
</html>
`;

fs.mkdirSync(path.join(ROOT, 'new'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'new', 'index.html'), html);
console.log(`  ✓ /new/（評価待ち ${total} 冊）`);
saveDates();
