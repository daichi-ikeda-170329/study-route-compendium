/**
 * 科目トップの学習ガイドを、科目ごとに 1 ページの読みものとして出す（/<科目>/guides/basics/）。
 *
 *   node build/generate-guides-static.mjs
 *
 * 型は解説記事と同じ（build/generate-articles.mjs の articlePage）。
 * 変換は build/lib/subject-guides.mjs、科目トップ側は見出しと「1 ページで読む」リンクだけを持つ。
 *
 * 2026-12-30 まで 1 本 1 ページ（/<科目>/guides/basics/<nn>/）だった。古い URL には
 * まとめたページの該当の節（#g<nn>）へ送る転送だけのページを置く（build/lib/redirect-stub.mjs）。
 * ガイドを減らしたら、その番号の転送ページも消す（下の掃除）。
 *
 * **`/<科目>/guides/basics/` は、科目に属する記事の slug と重ならないこと。**
 * 重なると同じパスに 2 枚書き出すので、ここで止める（article-categories.mjs の冒頭と同じ理由）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SUBJECTS } from './lib/extract.mjs';
import { loadSubjectData } from './lib/load-subject-data.mjs';
import { ARTICLES } from './content/articles.mjs';
import { articlePage } from './generate-articles.mjs';
import { guidesToArticle, guidePath, guidesIndexPath } from './lib/subject-guides.mjs';
import { renderRedirectStub } from './lib/redirect-stub.mjs';
import { recordDate, saveDates } from './lib/updated.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

let pages = 0;
let stubs = 0;
for (const s of SUBJECTS) {
  const guides = loadSubjectData(ROOT, s.dir).guides || [];
  const baseDir = path.join(ROOT, s.dir, 'guides', 'basics');
  if (!guides.length) continue;

  const clash = ARTICLES.find(a => a.subject === s.dir && (a.slug === 'basics' || a.slug.startsWith('basics/')));
  if (clash) throw new Error(`${s.dir}: 記事の slug「${clash.slug}」が学習ガイドのパス /${s.dir}/guides/basics/ とぶつかる`);

  /* 更新日は、まとめた各ガイドの更新日（guides.json のその 1 本が変わった日）のうち最も新しい日。
     まとめた日を更新日にすると、中身の変わっていない 62 本ぶんの本文に新しい日付を付けることになる。
     記事の求め方（articleContentDate）に通さないのは、台帳に無い新しいページが articles.mjs の
     日付を引き継ぎ、公開日より古い更新日が出るため */
  const updated = guides.map((g, i) => recordDate(`guide/${s.dir}/${i + 1}`, g)).sort().at(-1);
  fs.mkdirSync(baseDir, { recursive: true });
  fs.writeFileSync(path.join(baseDir, 'index.html'), articlePage({ ...guidesToArticle(s.dir, guides), updated }));
  pages++;

  // 古い 1 本 1 ページの URL は、まとめたページの該当の節へ送る
  const keep = new Set();
  guides.forEach((g, i) => {
    const nn = String(i + 1).padStart(2, '0');
    const dir = path.join(baseDir, nn);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), renderRedirectStub({
      to: guidePath(s.dir, i),
      canonical: guidesIndexPath(s.dir),
      title: `${g.t} - ${s.full}`,
      text: `${g.t}（${s.ja}の学習ガイドの ${nn} 節に移しました）`,
    }));
    keep.add(nn);
    stubs++;
  });

  // ガイドを減らしたときに古いページが残らないようにする（sitemap に載らないページを置かない）
  for (const e of fs.readdirSync(baseDir, { withFileTypes: true })) {
    if (e.isDirectory() && !keep.has(e.name)) {
      fs.rmSync(path.join(baseDir, e.name), { recursive: true, force: true });
      console.log(`  – /${s.dir}/guides/basics/${e.name}/ を削除した`);
    }
  }
  console.log(`  ✓ ${s.dir}: 学習ガイド ${guides.length} 節を 1 ページに（転送 ${guides.length} 枚）`);
}
console.log(`合計 ${pages} ページと転送 ${stubs} 枚を生成した。`);

saveDates();
