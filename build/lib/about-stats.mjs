/**
 * /about/ に出す件数（難易度を付けた冊数・書誌の照合の件数・大学の出典の件数）。
 *
 * build/generate-legal.mjs が /about/ を書くときと、build/apply-count.mjs が「実データから出る冊数」を
 * 集めるときの両方が使う。数え方を 1 か所に置かないと、/about/ の数字が冊数の検査に
 * 「実データに無い冊数」として落とされる（2026-12-30）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { verificationOf, STATUSES } from './verification.mjs';
import { isProvisional } from './newbooks.mjs';
import { loadUniversitySources } from './university-sources.mjs';
import { loadUniversityExams } from './university-exams.mjs';

/**
 * /about/ の「データの確かめ方と誤りの直し方」に出す件数。**本文に手で書かず、生成のたびにここで数える。**
 * 手で書くと、収録や照合が進んだときに数字だけが古いまま残る。
 *
 *   books         data/subjects/<科目>/books.json のレコード数の合計（収録冊数と同じ数え方。ルート上の枠も含む）
 *   rated         そのうち評価準備中（build/lib/newbooks.mjs の isProvisional）でない本 = 難易度を付けている本。
 *                 ルート上の枠（過去問）にも難易度はあるので含める。ほかの記事の「評価済みの冊数」と同じ数え方
 *   provisional   評価準備中の本
 *   verified / partial / unverified / notApplicable
 *                 1 冊ずつ build/lib/verification.mjs の verificationOf で build/data/verification.json を引いた
 *                 状態の件数。docs/data-quality.md の「確認状態」（build/report-data-quality.mjs）と同じ数え方で、
 *                 4 つを足すと books になる
 *   uniPages      build/data/university-slugs.json の大学数（= 大学別ページの枚数）
 *   uniSourced    そのうち build/data/university-sources.json に出典（年度・確認日・公式 URL）がある大学
 *   facultyRows   その大学たちの faculties[]（学部×方式の表の行）の合計
 *   examUnis      build/data/university-exams.json に出題構成がある大学（slug 台帳にある大学だけ）
 *   examSubjects  その大学たちの subjects の件数の合計（文系と理系で問題が違う数学は math と math2 を別に数える）
 *
 * @param {string} rootDir リポジトリの根
 * @param {Record<string, {books: object[]}>} subjectData 科目 → loadSubjectData の戻り
 */
export function aboutStats(rootDir, subjectData) {
  const st = { books: 0, rated: 0, provisional: 0, verified: 0, partial: 0, unverified: 0, notApplicable: 0 };
  for (const [dir, d] of Object.entries(subjectData)) {
    for (const b of d.books) {
      st.books++;
      if (isProvisional(b)) st.provisional++;
      else st.rated++;
      const { status } = verificationOf(dir, b);
      if (!STATUSES.includes(status)) throw new Error(`/about/ の件数: ${dir}/${b.id} の確認状態「${status}」を数えられない`);
      st[status]++;
    }
  }
  const slugs = new Set(JSON.parse(fs.readFileSync(path.join(rootDir, 'build', 'data', 'university-slugs.json'), 'utf8'))
    .universities.map(u => u.slug));
  const sources = Object.entries(loadUniversitySources()).filter(([slug]) => slugs.has(slug));
  const exams = Object.entries(loadUniversityExams()).filter(([slug]) => slugs.has(slug));
  return {
    ...st,
    uniPages: slugs.size,
    uniSourced: sources.length,
    facultyRows: sources.reduce((a, [, u]) => a + (Array.isArray(u.faculties) ? u.faculties.length : 0), 0),
    examUnis: exams.length,
    examSubjects: exams.reduce((a, [, u]) => a + Object.keys(u.subjects || {}).length, 0),
  };
}
