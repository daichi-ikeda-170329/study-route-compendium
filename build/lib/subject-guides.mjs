/**
 * 科目トップの学習ガイド（data/subjects/<科目>/guides.json）を、科目ごとに 1 ページの読みものにする道具。
 *
 * 2026-09-10 まで、ガイドの本文は科目トップの HTML に閉じたアコーディオンとして
 * 事前描画されていた（英語で 13 本、科目トップが 146KB）。本文の置き場を
 * /<科目>/guides/basics/<nn>/ に移し、科目トップは見出しだけにした。
 *
 * 2026-12-30、1 本 500〜700 字の短いページが 5 科目で 62 枚並ぶ形をやめ、科目ごとに
 * 1 ページ（/<科目>/guides/basics/）へまとめた（AdSense「有用性の低いコンテンツ」への対応）。
 * 1 本は 1 つの節で、アンカーは並び順の g01・g02…に固定する。科目トップの
 * 「1 ページで読む」（assets/js/subject-<科目>.js の guidePagePath）も同じ形で張る。
 * 古い /<科目>/guides/basics/<nn>/ は転送だけのページ（build/lib/redirect-stub.mjs）。
 */
import { SUBJECTS, esc } from './extract.mjs';

/** 静的ページを初めて公開した日。記事の「公開」日に出す（更新日は各ガイドの中身で別に決まる） */
export const GUIDES_PUBLISHED = '2026-09-10';

/** 1 本の節のアンカー（g01・g02…）。n は 0 始まりの並び順 */
export function guideAnchor(n) {
  return `g${String(n + 1).padStart(2, '0')}`;
}

/** 科目の学習ガイドをまとめたページ */
export function guidesIndexPath(dir) {
  return `/${dir}/guides/basics/`;
}

/** 1 本の行き先（まとめたページの中の節）。n は 0 始まりの並び順 */
export function guidePath(dir, n) {
  return `${guidesIndexPath(dir)}#${guideAnchor(n)}`;
}

/** 2026-12-30 まで 1 本ずつ置いていたページ。いまは転送だけのページを置く */
export function legacyGuidePath(dir, n) {
  return `/${dir}/guides/basics/${String(n + 1).padStart(2, '0')}/`;
}

/**
 * meta description。見出しを頭から、120 字に収まるところまで丸ごと並べる
 * （見出しの途中で切らない。検索結果で扱う話題が分かるようにする）。
 */
function guidesDesc(sub, guides) {
  const lead = `大学受験${sub.ja}の進め方の基本を ${guides.length} 節にまとめた学習ガイドです。`;
  // 見出しは文で終わるものが多い（「…ことです」）ので、「など」で受けずに残りの節の数を添える
  const rest = titles => guides.length - titles.length;
  const text = titles => `${lead}${titles.join('／')}${rest(titles) ? `／ほか ${rest(titles)} 節` : ''}。`;
  const picked = [];
  for (const g of guides) {
    if ([...text([...picked, g.t])].length > 120) break;
    picked.push(g.t);
  }
  return picked.length ? text(picked) : lead;
}

/**
 * 科目のガイド全体を、build/generate-articles.mjs の articlePage() が受け取る形にする。
 *
 *   - 1 本 = 1 節（h2 は見出し `t`、節の頭に副題 `s`）。本文の `<h4>` は節の中の小見出し `<h3>` にする
 *   - 1 本 1 ページのころ毎ページに付いていた結び（ルート画面への案内）は、ページの末尾に 1 回だけ置く
 *   - 本文（`b`）は guides.json のまま。足すのは導入と、各節の末尾の「目次へ戻る」だけ
 */
export function guidesToArticle(dir, guides) {
  const sub = SUBJECTS.find(s => s.dir === dir);
  if (!sub) throw new Error(`guidesToArticle: 知らない科目 ${dir}`);
  if (!guides.length) throw new Error(`guidesToArticle: ${dir} に学習ガイドが無い`);
  const sections = guides.map((g, i) => ({
    id: guideAnchor(i),
    h2: g.t,
    body: [
      { html: `<p class="g-sum">${esc(g.s)}</p>` },
      { html: String(g.b).trim().replace(/<(\/?)h4>/g, '<$1h3>') },
      { html: '<p class="g-back"><a href="#toc">目次へ戻る</a></p>' },
    ],
  }));
  return {
    slug: 'basics',
    subject: dir,
    category: 'basics',
    title: `${sub.ja}の学習ガイド｜参考書の進め方の基本 ${guides.length} 節 - ${sub.full}`,
    h1: `${sub.ja}の学習ガイド — 参考書の進め方の基本`,
    desc: guidesDesc(sub, guides),
    lead: `${sub.ja}の学習の進め方を ${guides.length} の節にまとめています。参考書を選ぶ前に、進め方の土台を決めておくための話です。目次から読みたい節へ移れます。`,
    published: GUIDES_PUBLISHED,
    sections,
    tocId: 'toc',
    tocTitle: '目次',
    ctaTitle: `${sub.ja}のルートに当てはめる`,
    ctaText: `この学習ガイドの考え方が自分の並びのどこに効くかは、${sub.full}のルート画面で確認できます。志望校と今の学力を選ぶだけです。`,
  };
}
