/**
 * sitemap.xml を実ファイルから組み立て直す。
 *
 * 生成済みページを走査して作るので、ページを増やしたあとに毎回実行すれば
 * 記載漏れが起きない。**最後に実行する。**
 *
 * lastmod は「そのページが実際に表示している最終更新日」を使う。全 URL に
 * 今日の日付を入れると、何も変えていないページまで更新したと申告することになり、
 * クローラーが lastmod を信用しなくなる。ページ側の <time datetime> が正本で、
 * 無い場合だけ git のコミット日に落とす。
 *
 * **転送だけのページ（build/lib/redirect-stub.mjs の isRedirectStub）は載せない。**
 * まとめたあとの古い URL（個別ページを作らない本の /<科目>/books/<id>/、1 ページへまとめた
 * 学習ガイドの古い節など）は、行き先のページだけを載せる。判定はディレクトリ名ではなく
 * ファイルの中身で行う（add() が 1 か所で弾く）。
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { SUBJECTS, ORIGIN } from './lib/extract.mjs';
import { fileDate, saveDates } from './lib/updated.mjs';
import { isRedirectStub } from './lib/redirect-stub.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** そのページが表示している最終更新日。取れなければファイルの中身から求める */
function lastmodOf(relDir) {
  const file = path.join(ROOT, relDir, 'index.html');
  try {
    const m = fs.readFileSync(file, 'utf8').match(/<time datetime="(\d{4}-\d{2}-\d{2})"/);
    if (m) return m[1];
  } catch { /* 読めなければ中身のハッシュから求める */ }
  return fileDate(path.join(relDir, 'index.html'));
}

/** URL を 1 本足す。loc からディレクトリを割り出して lastmod を引く。転送ページは足さない */
function add(list, dirPath, priority, changefreq) {
  const file = path.join(ROOT, dirPath, 'index.html');
  if (fs.existsSync(file) && isRedirectStub(fs.readFileSync(file, 'utf8'))) return;
  list.push({
    loc: dirPath === '' ? `${ORIGIN}/` : `${ORIGIN}/${dirPath}/`,
    priority, changefreq, lastmod: lastmodOf(dirPath),
  });
}

const urls = [];
add(urls, '', '1.0', 'weekly');

// 信頼性ページ（/about/ /contact/ /methodology/ /privacy/ /disclaimer/ /ads/ /changelog/）
for (const slug of ['about', 'contact', 'methodology', 'privacy', 'disclaimer', 'ads', 'changelog', 'new']) {
  if (fs.existsSync(path.join(ROOT, slug, 'index.html'))) add(urls, slug, '0.5', 'monthly');
}

for (const s of SUBJECTS) {
  add(urls, s.dir, '0.9', 'weekly');

  for (const [sub, priority] of [['books', '0.8'], ['osusume', '0.8'], ['guides', '0.8'], ['routes', '0.8']]) {
    if (fs.existsSync(path.join(ROOT, s.dir, sub, 'index.html'))) {
      add(urls, `${s.dir}/${sub}`, priority, 'weekly');
    }
  }
  for (const [sub, priority] of [['guides', '0.8'], ['routes', '0.7'], ['books', '0.6']]) {
    const dir = path.join(ROOT, s.dir, sub);
    if (!fs.existsSync(dir)) continue;
    const ids = fs.readdirSync(dir, { withFileTypes: true })
      .filter(d => d.isDirectory() && fs.existsSync(path.join(dir, d.name, 'index.html')))
      .map(d => d.name)
      .sort();
    for (const id of ids) {
      /* noindex のページは sitemap に載せない。「載せたのに index しない」という
         食い違いを検索エンジンへ渡さないため（指示書 14.1） */
      const html = fs.readFileSync(path.join(dir, id, 'index.html'), 'utf8');
      if (/<meta[^>]*name="robots"[^>]*noindex/i.test(html)) continue;
      add(urls, `${s.dir}/${sub}/${id}`, priority, sub === 'routes' ? 'weekly' : 'monthly');
    }
  }
  /* 記事の下にもう 1 段あるページ（学習ガイドの /<科目>/guides/basics/ の古い節など。
     build/generate-guides-static.mjs）。段の名前では決め打ちせず、index.html のある子を拾う。
     親（/<科目>/guides/<x>/）は上の繰り返しで載る。転送ページの子は add() が弾く */
  const guidesDir = path.join(ROOT, s.dir, 'guides');
  if (fs.existsSync(guidesDir)) {
    for (const g of fs.readdirSync(guidesDir, { withFileTypes: true }).filter(x => x.isDirectory()).map(x => x.name).sort()) {
      const parent = path.join(guidesDir, g);
      for (const d of fs.readdirSync(parent, { withFileTypes: true }).filter(x => x.isDirectory()).map(x => x.name).sort()) {
        if (fs.existsSync(path.join(parent, d, 'index.html'))) add(urls, `${s.dir}/guides/${g}/${d}`, '0.7', 'monthly');
      }
    }
  }
}

/* 大学別ページ（/univ/…）。志望校名で検索する人が最初に着くページなので、
   科目トップに次ぐ優先度で載せる */
const univRoot = path.join(ROOT, 'univ');
if (fs.existsSync(path.join(univRoot, 'index.html'))) add(urls, 'univ', '0.9', 'weekly');
if (fs.existsSync(univRoot)) {
  const slugs = fs.readdirSync(univRoot, { withFileTypes: true })
    .filter(d => d.isDirectory() && fs.existsSync(path.join(univRoot, d.name, 'index.html')))
    .map(d => d.name)
    .sort();
  for (const slug of slugs) {
    add(urls, `univ/${slug}`, '0.8', 'weekly');
    // 学部別ページ（/univ/<slug>/<学部>/。仕様書 4.5）
    const sub = path.join(univRoot, slug);
    for (const f of fs.readdirSync(sub, { withFileTypes: true }).filter(x => x.isDirectory()).map(x => x.name).sort()) {
      if (fs.existsSync(path.join(sub, f, 'index.html'))) add(urls, `univ/${slug}/${f}`, '0.7', 'monthly');
    }
  }
}

// 科目に属さない記事（/guides/…）
const rootGuides = path.join(ROOT, 'guides');
if (fs.existsSync(path.join(rootGuides, 'index.html'))) add(urls, 'guides', '0.8', 'weekly');
if (fs.existsSync(rootGuides)) {
  for (const d of fs.readdirSync(rootGuides, { withFileTypes: true })) {
    if (d.isDirectory() && fs.existsSync(path.join(rootGuides, d.name, 'index.html'))) {
      add(urls, `guides/${d.name}`, '0.8', 'monthly');
    }
  }
}

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `  <url>
    <loc>${u.loc}</loc>
    <lastmod>${u.lastmod}</lastmod>
  </url>`).join('\n')}
</urlset>
`;

fs.writeFileSync(path.join(ROOT, 'sitemap.xml'), xml);
console.log(`  ✓ sitemap.xml — ${urls.length} URL`);

/* 更新日の台帳を書き戻す。書き戻さないと次の実行で前回の日付を思い出せず、
   実際には変えていない日を「更新日」として出してしまう */
saveDates();
