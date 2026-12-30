/**
 * ページの「最終更新日」を、人が日付を書かずに出すための仕組み。
 *
 * 更新日を手で書く運用にすると必ず古くなる。ここでは 2 通りの求め方を使い分ける。
 *
 *   1. 1 ページ = 1 ファイル（手書き HTML）… ファイルの中身のハッシュ
 *   2. 1 ファイルに多数のレコード（BOOKS の 1 冊・ROUTES の 1 本・解説記事の 1 本）…
 *      レコードのハッシュを build/data/record-dates.json に控えておき、**中身が
 *      変わった日**を更新日にする。科目 HTML を 1 文字直しただけで その科目の全冊の
 *      更新日が動くのを避けるためで、git の日付をそのまま使うとそうなる。
 *
 * 台帳は増えるだけで、消さない。生成を科目単位・1 冊単位で流しても、実行しな
 * かった本の日付が消えないようにするためである。
 *
 * **git の日付は使わない。**（2026-09-04 に変更）
 * `git log -1 --format=%cs -- <path>` は、浅いクローン（GitHub Actions の
 * `actions/checkout` の既定は fetch-depth: 1）では履歴を 1 コミットしか持たない
 * ため、**すべてのファイルが「今日」になる**。手元と CI で生成物が食い違って
 * `git diff --exit-code` が落ちるだけでなく、実際には変えていない日を
 * 「更新日」として公開することになる。これは検索向けの偽更新にあたる。
 * どちらの求め方も、いまは中身のハッシュだけを根拠にしている。
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const LEDGER = path.join(ROOT, 'build', 'data', 'record-dates.json');

const today = () => new Date().toISOString().slice(0, 10);


function load() {
  try {
    return JSON.parse(fs.readFileSync(LEDGER, 'utf8'));
  } catch {
    return { _note: 'レコードの中身が変わった日を控える台帳。build/lib/updated.mjs が読み書きする。手で編集しない。', records: {} };
  }
}

const ledger = load();
let dirty = false;

/**
 * 機械が配る中身を落とす。**読者に見える中身が変わった日**を出すための前処理。
 *
 * いまのところ 1 つだけ:
 *   - `rt-search:start`〜`rt-search:end`（build/apply-search-style.mjs が
 *     assets/js/search.js の STYLE から 10 ファイルへ同じ中身を書き込む区間）
 *
 * この区間はページごとの中身ではなく配り方である。ここを勘定に入れると、
 * 検索ボックスの CSS を 1 行直しただけで 7 科目すべての更新日が進み、
 * そこから派生する一覧・おすすめ・ルートの全ページに新しい日付が付く。
 * このファイルの先頭に書いたとおり、それは検索向けの偽更新にあたる。
 */
function stripManaged(html) {
  return html.replace(/\/\* rt-search:start[\s\S]*?rt-search:end \*\/\n?/g, '');
}

/** レコードの中身から短いハッシュを作る。キーの並び順に依存しないようにする */
function hashOf(value) {
  const stable = JSON.stringify(value, (k, v) =>
    (v && typeof v === 'object' && !Array.isArray(v))
      ? Object.fromEntries(Object.keys(v).sort().map(kk => [kk, v[kk]]))
      : v);
  return crypto.createHash('sha1').update(stable).digest('hex').slice(0, 12);
}

/**
 * このレコードの更新日。中身が前回と同じなら前回の日付を返し、
 * 変わっていれば今日の日付に進めて台帳に控える。
 * @param {string} key   例 "english/porepore"
 * @param {*} value      レコードそのもの（ハッシュの材料）
 */
export function recordDate(key, value) {
  const h = hashOf(value);
  const prev = ledger.records[key];
  if (prev && prev.h === h) return prev.d;
  const d = today();
  ledger.records[key] = { h, d };
  dirty = true;
  return d;
}

/**
 * ファイル 1 枚の更新日。**中身が変わった日**を返す。
 *
 * 台帳のキーは `file:<相対パス>`。レコードの日付と同じ台帳に置くのは、
 * 求め方（中身のハッシュ）が同じで、書き戻しも 1 か所で済むため。
 *
 * 生成物そのもの（`<科目>/index.html` など）を渡してよい。生成のたびに
 * 中身が変われば日付が進み、変わらなければ据え置かれる。
 */
export function fileDate(relPath) {
  const file = path.join(ROOT, relPath);
  let content;
  try {
    content = fs.readFileSync(file, 'utf8');
  } catch {
    return today();   // まだ生成していないファイル
  }
  /* HTML は <main> の文字だけを比べる（2026-11-04〜）。書体・広告表記・共通 CSS のような
     サイト全体の版面を替えただけで、100 枚を超えるページの更新日が一斉に進むのを防ぐ（偽更新）。
     比べ方は書籍ページの pageContentDate と同じ */
  if (relPath.endsWith('.html')) return recordDate(`file:${relPath}`, mainText(content));
  /* 更新日そのものが中身に含まれると、日付が入るたびにハッシュが変わって
     毎回「今日」になる。日付らしき並びを外してから比べる */
  const stripped = stripManaged(content).replace(/\d{4}-\d{2}-\d{2}/g, '');
  return recordDate(`file:${relPath}`, stripped);
}

/**
 * 科目の「中身が変わった日」。
 *
 * `fileDate('<科目>/index.html')` を使ってはいけない。科目データを HTML の外へ
 * 移した時点でファイルのバイト列が大きく変わり、**読者に見える中身は 1 文字も
 * 変わっていないのに**、その科目から派生する一覧・おすすめ・ルートの全ページに
 * 新しい更新日が付く。このファイルの先頭に書いたとおり、それは検索向けの偽更新にあたる。
 *
 * そこで日付の根拠を「読者に見える中身」に揃える。
 *   - 科目 HTML の body から `<script>`・`<style>`・タグを落とした文字（2026-12-30 まではタグと <style> 込み）
 *   - canonical な科目データ（BOOKS / ROUTES / TIERS / GUIDES / STAGES と大学の件数）
 *
 * 配信アセットのハッシュ（`?v=`）やマニフェストは `<script>` の中なので、
 * 再生成しただけでは日付が動かない。データや文面を直せば動く。
 *
 * 台帳のキーを `file:<科目>/index.html` から `subject/<科目>` へ、さらに `subject-text/<科目>`（2026-12-30。
 * タグを落とした文字で比べる）へ移すとき、
 * **前のキーの日付を引き継ぐ**（引き継がないと 7 科目すべてが「今日」になる）。
 */
export function subjectContentDate(dir, data) {
  const rel = `${dir}/index.html`;
  let html = '';
  try {
    html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  } catch { /* まだ無いなら空で扱う */ }
  /* <head>（書体・CSS の ?v= など配り方）と、全ページ共通の広告表記は勘定に入れない（2026-11-04〜）。
     サイト全体の版面を替えただけで 7 科目と派生ページ全部の日付が進むのを防ぐ */
  const body = (html.match(/<body[\s\S]*<\/body>/) || [html])[0];
  /* markup はタグを落とした文字だけにする（2026-12-30〜）。それまではタグ込みで比べていたため、
     学習ガイドのリンク先を /basics/01/ から /basics/#g01 へ替えただけ（読者に見える文字は同じ）で
     5 科目と派生する一覧・おすすめ・ルートの全ページの日付が進んだ。書籍ページの mainText と同じ考え方 */
  const markup = stripManaged(body)
    .replace(/<aside class="pr-bar"[\s\S]*?<\/aside>/g, '')
    .replace(/<script[\s\S]*?<\/script>/g, '')
    .replace(/<style[\s\S]*?<\/style>/g, '')
    // 読み込み状態の受け皿は、データを外へ出す仕組みが置く足場で、読者に見える中身ではない
    .replace(/<div id="rtLoadStatus"[^>]*><\/div>\s*/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\d{4}-\d{2}-\d{2}/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const value = {
    markup,
    books: data.books, routes: data.routes, tiers: data.tiers,
    guides: data.guides, stages: data.stages, unis: data.unis.length,
  };

  /* キーを subject/<科目>（タグ込みで比べていた頃）から subject-text/<科目> へ移した。
     下の引き継ぎで、切り替えの瞬間には前の日付を保つ（引き継がないと 7 科目すべてが「今日」になる） */
  const key = `subject-text/${dir}`;
  if (!ledger.records[key]) {
    const prev = ledger.records[`subject/${dir}`] || ledger.records[`file:${rel}`];
    if (prev) {
      // 求め方を変えただけ。**いまの中身のハッシュに前の日付を結び付ける**ので、
      // 切り替えの瞬間に日付が動かない。次に中身が変われば普通に進む
      ledger.records[key] = { h: hashOf(value), d: prev.d };
      dirty = true;
    }
  }
  return recordDate(key, value);
}

/**
 * 解説記事 1 本の「中身が変わった日」。
 *
 * `fileDate('build/content/articles.mjs')` を使ってはいけない。53 本の記事が
 * 1 つのファイルに同居しているので、**1 本直すだけで残り 52 本の更新日まで動く。**
 * このファイルの先頭に書いたとおり、それは検索向けの偽更新にあたる。
 * 2026-09-09 のコミット d67da7674 では、記事 1 本の編集で 30 本以上の
 * dateModified が実際に繰り上がった。
 *
 * 日付の根拠は「読者に見える中身」だけに揃える。`published` は入れない。
 * 公開日は「公開 …」として別枠で出すものだし、ここに入れると published を
 * 直すたびに更新日まで動く。
 *
 * 台帳のキーは `article/<科目 or _>/<slug>`。slug だけにしないのは、
 * generate-articles.mjs の重複検査が `<科目>/<slug>` の単位でしか一意性を
 * 保証しておらず、科目をまたいで同じ slug が並びうるため。キーがぶつかると
 * その 2 本がまた同じ日付を共有する（いま直している不具合そのものになる）。
 *
 * 台帳のキーを `file:build/content/articles.mjs` から移すとき、**前のキーの
 * 日付を引き継ぐ**（引き継がないと 53 本すべてが「今日」になり、無くしたい
 * 偽更新を切り替えの瞬間に一度だけ起こす）。
 *
 * `fileDate` が持っている「日付らしき並びを落とす」処理は、ここには入れない。
 * あれは生成物の中に更新日そのものが混ざってハッシュが毎回変わるのを防ぐもので、
 * ここで受け取るのは生成前の原稿なので、その混入は起きない。本文に書かれた
 * 日付は読者に見える中身であり、直したなら更新日が動くのが正しい。
 */
export function articleContentDate(a) {
  const value = {
    title: a.title, h1: a.h1, desc: a.desc, lead: a.lead,
    sections: a.sections, ctaTitle: a.ctaTitle, ctaText: a.ctaText,
  };

  const key = `article/${a.subject || '_'}/${a.slug}`;
  if (!ledger.records[key]) {
    const prev = ledger.records['file:build/content/articles.mjs'];
    if (prev) {
      // 求め方を変えただけ。**いまの中身のハッシュに前の日付を結び付ける**ので、
      // 切り替えの瞬間に日付が動かない。次に中身が変われば普通に進む
      ledger.records[key] = { h: hashOf(value), d: prev.d };
      dirty = true;
    }
  }
  return recordDate(key, value);
}

/** 生成中のページに仮に入れておく更新日。`pageContentDate` が本文を見てから実際の日付に差し替える */
export const DATE_PLACEHOLDER = '__RT_UPDATED__';

/**
 * 生成したページ 1 枚の「読者に見える本文が変わった日」。
 *
 * 書籍ページは以前、**その本のレコード**のハッシュだけで日付を決めていた。すると、
 * 生成側で節を足しても（2026-09-18 の「志望校別ルートでの位置」、09-21 の関連書カードの
 * 差分化・「1 周にかかる期間」）日付が動かず、1,371 枚が sitemap で 09-03 のままだった。
 * 読者に見える中身は変わっているのに「変わっていない」と伝えるのは、偽更新の逆向きの誤りで、
 * クロールが少ないサイトでは改善が Google に読まれない原因になる（2026-09-29 に修正）。
 *
 * 根拠は `<main>` のテキストだけにする。ヘッダー・フッター・`<head>`・スクリプト・
 * 配信アセットのハッシュは入れないので、サイト共通の部品を直しても全ページの日付は動かない。
 * 本文中の日付らしき並び（更新日そのもの）は外してから比べる。
 *
 * @param {string} key   台帳のキー（例 "math/shin-kaihou"）
 * @param {string} html  `DATE_PLACEHOLDER` を更新日の位置に入れて生成したページ
 * @returns {string}     プレースホルダーを実際の日付に置き換えたページ
 */
/** ページの <main> の文字（タグ・スクリプト・日付を除く）。更新日のハッシュの材料 */
export function mainText(html) {
  const main = (html.match(/<main[\s\S]*<\/main>/) || [html])[0];
  return stripManaged(main)
    // ページ内の目次（build/lib/book-toc.mjs）は見出しの写しなので数えない
    .replace(/<nav class="bk-secnav"[\s\S]*?<\/nav>/g, '')
    // 法務・信頼性ページの目次（build/generate-legal.mjs）も見出しの写し
    .replace(/<nav class="toc toc--auto"[\s\S]*?<\/nav>/g, '')
    .replace(/<script[\s\S]*?<\/script>/g, '')
    .replace(/<style[\s\S]*?<\/style>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .split(DATE_PLACEHOLDER).join('')
    .replace(/\d{4}-\d{2}-\d{2}/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function pageContentDate(key, html) {
  const text = mainText(html);
  const d = recordDate(key, text);
  return html.split(DATE_PLACEHOLDER).join(d);
}

/** 台帳を書き戻す。変化が無ければ何もしない（差分を無駄に作らない） */
export function saveDates() {
  if (!dirty) return;
  const sorted = Object.fromEntries(Object.keys(ledger.records).sort().map(k => [k, ledger.records[k]]));
  fs.writeFileSync(LEDGER, `${JSON.stringify({ ...ledger, records: sorted }, null, 1)}\n`, 'utf8');
  dirty = false;
}

/** 「最終更新: YYYY-MM-DD」の表示。<time> で機械にも読ませる */
export function updatedLine(date) {
  return `<p class="page-updated">最終更新: <time datetime="${date}">${date}</time></p>`;
}
