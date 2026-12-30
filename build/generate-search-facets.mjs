/**
 * 詳細検索（`/search/`）が使う索引を作る。
 *
 *   node build/generate-search-facets.mjs
 *   node build/generate-search-facets.mjs --check
 *
 * ## なぜ既存の索引と分けるか
 *
 * `assets/js/book-index.js` は 235,925 バイトあり、**全ページのヘッダー検索**が
 * 検索欄に最初に触れたときに読む。ここへ出版社・著者・難易度帯・出版年を
 * 足すと 400KB を超え、ヘッダー検索の初回応答が悪くなる。
 * だから**用途で分ける**。
 *
 *   assets/js/book-index.js（v1・そのまま） … 全ページ。書名の候補出しだけ
 *   assets/generated/search-facets.json（v2） … /search/ でだけ読む
 *
 * `test/performance-budget.test.mjs` が v1 の 300,000 バイト上限を守っている。
 *
 * ## 欠損を推測で埋めない
 *
 * 著者が分からない本は `authors: []`、難易度が無い本は `diff: null`、
 * 刊行年が無い本は `year: null` にする。**0 や空文字で埋めない。**
 * 画面側は「不明・確認中」として区別して出し、絞り込みを指定していないときは
 * 検索対象から外さない。
 *
 * ## 確認状態は載せない（v3・2026-09-09）
 *
 * 以前は 1 冊ごとに `vs`（verified / partial / unverified）を載せ、`/search/` に
 * 「情報の確認状態」の絞り込みと結果カードのバッジを出していた。収録のほとんどが
 * 同じ「一部情報を確認中」で、1 冊ごとの違いを伝えないまま画面と転送量を
 * 取っていたので、絞り込みごと外した（参考書カードの `.bcard__ver` と同じ理由。
 * 内訳は `docs/data-quality.md`、経緯は `docs/data-verification.md`）。
 * 台帳 `build/data/verification.json` は正本として残り、確かめた値だけを
 * 構造化データに出す出し分けも変えていない。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SUBJECTS, SUB_LABELS } from './lib/extract.mjs';
import { loadSubjectData } from './lib/load-subject-data.mjs';
import { authorsOf, searchName } from './lib/booktitle.mjs';
import { seriesOf } from './lib/series.mjs';
import { hensachiRange } from './lib/rank.mjs';
import { recordType } from './lib/record-type.mjs';
import { hasBookPage } from './lib/book-page.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ALIASES = JSON.parse(fs.readFileSync(path.join(ROOT, 'build/data/aliases.json'), 'utf8')).aliases || {};
const CHECK = process.argv.includes('--check');
const OUT = path.join(ROOT, 'assets', 'generated', 'search-facets.json');

/**
 * 難易度帯。`diff`（1〜10）をそのまま出すより、幅で選べるほうが選びやすい。
 * **`diff` を持たない本は `null`。** 「未設定＝やさしい」にしない。
 */
export const DIFF_BANDS = [
  { id: 'intro', label: '入門（1〜2）', min: 1, max: 2 },
  { id: 'basic', label: '基礎（3〜4）', min: 3, max: 4 },
  { id: 'std', label: '標準（5〜6）', min: 5, max: 6 },
  { id: 'adv', label: '応用（7〜8）', min: 7, max: 8 },
  { id: 'top', label: '最難関（9〜10）', min: 9, max: 10 },
];

export function diffBand(diff) {
  if (typeof diff !== 'number' || !isFinite(diff)) return null;
  const b = DIFF_BANDS.find(x => diff >= x.min && diff <= x.max);
  return b ? b.id : null;
}

/** 刊行年の帯。年が分からない本は null */
export function yearBand(year) {
  if (typeof year !== 'number' || !isFinite(year)) return null;
  if (year >= 2024) return 'y2024';
  if (year >= 2020) return 'y2020';
  if (year >= 2015) return 'y2015';
  return 'yold';
}

export const YEAR_BANDS = [
  { id: 'y2024', label: '2024年以降' },
  { id: 'y2020', label: '2020〜2023年' },
  { id: 'y2015', label: '2015〜2019年' },
  { id: 'yold', label: '2014年以前' },
];

/**
 * 役割コードの表示名（2026-12-06〜）。以前は画面に `adv`・`bunpo` のようなコードが
 * そのまま出ていた。並びは各科目の stages.json の順（ルートの順）。
 * 同じコードでも科目で呼び名が違う（adv は国語「応用・記述」、数学「応用・難関」など）
 * ので、科目をまたぐコードは SHARED_STAGE_LABELS の総称で出す。載っていなければ「／」でつなぐ。
 */
const SHARED_STAGE_LABELS = {
  kyotest: '共通テスト',
  kako: '過去問',
  intro: '導入・講義',
  know: '知識・暗記',
  core: '基礎演習・網羅',
  std: '入試標準',
  adv: '応用・難関・論述',
  enshu: '演習・添削',
};

function stageLabels() {
  const map = new Map();
  for (const s of SUBJECTS) {
    const p = path.join(ROOT, 'data', 'subjects', s.dir, 'stages.json');
    if (!fs.existsSync(p)) continue;
    const st = JSON.parse(fs.readFileSync(p, 'utf8')).stages || {};
    for (const [id, v] of Object.entries(st)) {
      if (!v || !v.label) continue;
      if (!map.has(id)) map.set(id, []);
      if (!map.get(id).includes(v.label)) map.get(id).push(v.label);
    }
  }
  return [...map].map(([id, labels]) => ({
    id,
    label: labels.length === 1 ? labels[0] : (SHARED_STAGE_LABELS[id] || labels.join('／')),
  }));
}

function build() {
  const subjects = SUBJECTS.map(s => ({ id: s.dir, label: s.ja, mark: s.mark, color: s.color }));
  const subjectIndex = Object.fromEntries(SUBJECTS.map((s, i) => [s.dir, i]));

  const books = [];
  const publishers = new Set();
  const authorSet = new Set();

  for (const s of SUBJECTS) {
    const d = loadSubjectData(ROOT, s.dir);
    for (const b of d.books) {
      const authors = authorsOf(s.dir, b.id);
      const series = seriesOf(b);
      const [lo, hi] = hensachiRange(b);

      authors.forEach(a => authorSet.add(a));
      /* 出版社の絞り込みで「ナガセ(東進ブックス)」と「ナガセ（東進ブックス）」が別の選択肢に分かれないよう、
         括弧だけ全角にそろえる（書き方の違いであって別の出版社ではない）。データそのものは直さない */
      const pub = b.pub ? b.pub.replace(/\(/g, '（').replace(/\)/g, '）') : null;
      if (pub) publishers.add(pub);

      books.push({
        s: subjectIndex[s.dir],
        id: b.id,
        n: searchName(b, s.dir),
        // 分からないものは null のまま。0 や空文字で埋めない
        pub: pub,
        au: authors,
        // 分野（現代文・物理 など）。持たない科目もある
        sub: b.sub ? (SUB_LABELS[b.sub] || b.sub) : null,
        stage: b.stage || null,
        diff: typeof b.diff === 'number' ? b.diff : null,
        db: diffBand(b.diff),
        // 目安偏差値。数値で書かれていない本（「共テ7割〜9割」など）は null
        hen: lo === 999 ? null : [lo, hi],
        year: typeof b.year === 'number' ? b.year : null,
        yb: yearBand(b.year),
        /* 同名シリーズ・巻違いの取り違えを防ぐための手がかり。
           seriesOf() は「レベル別 3 巻」「4 冊構成」「全レベル（調べ先）」を返す。
           該当しなければ null（無理に埋めない） */
        ser: series ? series.label : null,
        serKind: series ? series.kind : null,
        // ルート上の枠（実在の 1 冊ではないもの）を区別する
        rt: recordType(b),
        // あだ名（「ネクステ」「シス単」）。書名に無い呼び名でも検索で引けるように。無ければ持たない
        ...(ALIASES[`${s.dir}:${b.id}`] ? { al: ALIASES[`${s.dir}:${b.id}`].join(' ') } : {}),
        /* 個別ページ（/<科目>/books/<id>/）が無い本の印（判定の正本は build/lib/book-page.mjs）。
           画面（assets/js/search-page.js）は、印のある本を科目の参考書一覧の行へ張る */
        ...(hasBookPage(s.dir, b) ? {} : { np: 1 }),
      });
    }
  }

  return {
    schemaVersion: 3,
    subjects,
    stages: stageLabels(),
    diffBands: DIFF_BANDS,
    yearBands: YEAR_BANDS,
    publishers: [...publishers].sort((a, b) => a.localeCompare(b, 'ja')),
    authors: [...authorSet].sort((a, b) => a.localeCompare(b, 'ja')),
    books,
  };
}

const data = build();
const text = JSON.stringify(data) + '\n';

if (CHECK) {
  const cur = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
  if (cur !== text) {
    console.error('検索の絞り込み索引が古い。node build/generate-search-facets.mjs を流す');
    process.exit(1);
  }
  console.log('検索の絞り込み索引は最新');
} else {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, text);
  const missing = {
    pub: data.books.filter(b => !b.pub).length,
    author: data.books.filter(b => !b.au.length).length,
    diff: data.books.filter(b => b.diff === null).length,
    year: data.books.filter(b => b.year === null).length,
  };
  console.log(`  ✓ assets/generated/search-facets.json  (${data.books.length}冊 / ${(text.length / 1024).toFixed(1)}KB)`);
  console.log(`    出版社 ${data.publishers.length} / 著者 ${data.authors.length}`);
  console.log(`    不明のまま残した項目: 出版社 ${missing.pub} / 著者 ${missing.author} / 難易度 ${missing.diff} / 刊行年 ${missing.year}`);
}
