/**
 * 年度コピーを build/data/site-meta.json の値へそろえる。X のアカウント名（twitter:site・sameAs）も書く。
 *
 *   node build/apply-site-meta.mjs          書き換える
 *   node build/apply-site-meta.mjs --check  ずれているかだけ見る（書き込まない）
 *
 * 対象は手書きの HTML（ポータル 1 枚と科目トップ 7 枚）。生成ページは
 * build/lib/site-meta.mjs を直接読むので、ここでは触らない。
 *
 * **「2026」を一括置換しない。** 刊行年・年度版書名・更新履歴・著作権年まで
 * 巻き込むため、規則ごとに前後の文脈（`hdr-tag` の中、`hero__badge` の中、
 * meta の content 末尾など）を含めて拾う。**1 件も当たらない規則があれば落とす** ——
 * 文面を変えて正規表現が外れると、年度だけが黙って古いまま凍りつくため。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ADMISSION_YEAR, ADMISSION_LABEL, ADMISSION_LABEL_SHORT,
  ADMISSION_META_SENTENCE, ADMISSION_FAQ_SENTENCE, CURRICULUM_LABEL, STALE_YEAR_PATTERNS, footerBlurb,
} from './lib/site-meta.mjs';
import { SUBJECTS, X_HANDLE } from './lib/extract.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHECK = process.argv.includes('--check');

/** 手書き HTML。生成ページは含めない（生成側は lib を読む） */
export const HAND_WRITTEN = ['index.html', ...SUBJECTS.map(s => `${s.dir}/index.html`)];

const Y = String(ADMISSION_YEAR);

/**
 * 規則。re は必ず g 付き。to は置換後の文字列（$1 などは使わない）。
 * min は「サイト全体で最低これだけは当たるはず」の件数。
 */
const RULES = [
  {
    label: 'ヘッダーのタグ',
    re: /(<span class="hdr-tag">)[^<]*(<\/span>)/g,
    to: `$1${ADMISSION_LABEL_SHORT}$2`,
    min: 8,
  },
  {
    // 「— 」のあとの年度で始まる部分を丸ごと現行のラベルにする（2026-12-30 に「順次確認・更新中」から
    // 「〜年度入試向け」へ替えた。前の言い回しからも移れるよう、年度の後ろは文言を決め打ちしない）
    label: 'ヒーローのバッジ（年度つき）',
    re: /(<span class="hero__badge"><i><\/i>[^<]*?)\s*—\s*20\d\d\s*(?:年度[^<]*|共通テスト[^<]*?対応|入試対応)(<\/span>)/g,
    to: `$1 — ${ADMISSION_LABEL}$2`,
    min: 6,
  },
  {
    label: 'meta / JSON-LD の説明文の末尾',
    re: /20\d\d年度(?:入試対応・完全無料。|入試に向けて順次確認・更新中。完全無料。|に向けて更新中・完全無料。|入試向け・完全無料。)/g,
    to: ADMISSION_META_SENTENCE,
    min: 12,
  },
  {
    label: 'FAQ の新課程の答えに入る年度',
    re: /掲載内容は20\d\d年度入試(?:に向けて順次確認・更新しています(?:（全ページの確認を終えた状態ではありません）)?|を前提に整理し、出版社の改訂や大学の発表に合わせて随時直しています)。/g,
    to: ADMISSION_FAQ_SENTENCE,
    min: 2,
  },
  {
    label: 'FAQ の新課程の質問（年度と新課程を同義にしない）',
    re: /(?:20\d\d年度の)?新課程には対応していますか？/g,
    to: `${CURRICULUM_LABEL}には対応していますか？`,
    min: 2,
  },
  /* X のアカウント名。正本は assets/js/subject-common.js の X_HANDLE（仕様書 5.5）。
     フッターのリンクは build/apply-footer.mjs が書く */
  {
    label: 'twitter:site',
    re: /(<meta name="twitter:site" content="@)[^"]*(">)/g,
    to: `$1${X_HANDLE}$2`,
    min: 8,
  },
  {
    label: 'JSON-LD の sameAs（X）',
    re: /("sameAs": \["https:\/\/x\.com\/)[^"]*("\])/g,
    to: `$1${X_HANDLE}$2`,
    min: 1,
  },
];

/**
 * ポータルのフッター文。マーカーの間を site-meta.json の footerBlurb で置き換える。
 * 冊数は count-state.json の前回値で埋める（冊数を変えるのは build/apply-count.mjs の役目。
 * ここで実データから数え直すと、apply-count の「前回値→新値」の置換と二重に動く）。
 */
const BLURB_RE = /(<!-- site-meta:blurb:start -->)[\s\S]*?(<!-- site-meta:blurb:end -->)/g;
function blurbHtml() {
  const state = JSON.parse(fs.readFileSync(path.join(ROOT, 'build', 'data', 'count-state.json'), 'utf8'));
  return `<p>${footerBlurb(state.total)}</p>`;
}

/** 年度を変えても中身が追従することを確かめるため、テストから同じ処理を呼べるようにする */
export function applyToSource(src) {
  let out = src;
  const hits = {};
  for (const r of RULES) {
    const before = out;
    out = out.replace(r.re, r.to);
    hits[r.label] = (before.match(r.re) || []).length;
  }
  const beforeBlurb = out;
  out = out.replace(BLURB_RE, (m, a, b) => `${a}${blurbHtml()}${b}`);
  hits['ポータルのフッター文'] = (beforeBlurb.match(BLURB_RE) || []).length;
  return { out, hits };
}

/** 置換後にも残っている古い年度コピーを拾う（書名・刊行年は文脈語が無いので当たらない） */
export function findStaleYearCopy(src) {
  const found = [];
  for (const re of STALE_YEAR_PATTERNS) {
    for (const m of src.matchAll(re)) {
      // 現在の年度で書かれた「順次確認・更新中」は対象外
      if (m[1] === Y && /順次/.test(src.slice(m.index, m.index + 60))) continue;
      found.push(m[0]);
    }
  }
  return found;
}

function main() {
  const total = {};
  let changed = 0;
  const stale = [];

  for (const rel of HAND_WRITTEN) {
    const file = path.join(ROOT, rel);
    if (!fs.existsSync(file)) continue;
    const src = fs.readFileSync(file, 'utf8');
    const { out, hits } = applyToSource(src);
    for (const [k, v] of Object.entries(hits)) total[k] = (total[k] || 0) + v;
    if (out !== src) {
      changed++;
      if (CHECK) console.log(`ずれ: ${rel}`);
      else fs.writeFileSync(file, out);
    }
    for (const s of findStaleYearCopy(out)) stale.push(`${rel}: ${s}`);
  }

  let bad = false;
  if ((total['ポータルのフッター文'] || 0) < 1) {
    console.error('規則が当たらない: ポータルのフッター文（index.html の site-meta:blurb マーカー）');
    bad = true;
  }
  for (const r of RULES) {
    const n = total[r.label] || 0;
    if (n < r.min) {
      console.error(`規則が当たらない: ${r.label} — ${n} 件（最低 ${r.min} 件のはず）。文面を変えたなら規則も直す`);
      bad = true;
    }
  }
  if (stale.length) {
    console.error('古い年度コピーが残っている:\n  ' + stale.join('\n  '));
    bad = true;
  }

  if (CHECK && changed) {
    console.error(`年度コピーが site-meta.json とずれている（${changed} ファイル）。node build/apply-site-meta.mjs を流す`);
    bad = true;
  }
  if (!CHECK) console.log(`年度コピーを ${ADMISSION_YEAR} 年度基準にそろえた（書き換え ${changed} ファイル）`);
  if (bad) process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) main();
