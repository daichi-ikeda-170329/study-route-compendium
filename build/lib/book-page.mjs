/**
 * 書籍の個別ページ（/<科目>/books/<id>/）を作るかどうかの判定。**正本はここだけ。**
 *
 * 2026-12-30、AdSense の「有用性の低いコンテンツ」への対応として、固有の中身が
 * まだ無い本と、誰にも読まれていない本の個別ページをやめ、図鑑の一覧
 * （/<科目>/books/#<id>）にまとめた。本そのもの（一覧・検索・比較・診断・相談・
 * 収録冊数）は残す。個別ページを作らないのは次の 2 種類。
 *
 *   provisional … 評価準備中の本（build/lib/newbooks.mjs の isProvisional）。
 *                 難易度・到達目安・使い方をまだ書いていない。評価を書けば自動で戻る。
 *   quiet       … build/data/book-page-consolidation.json に載せた本。ルートに載らず、
 *                 計測期間に検索からの入口も表示も 0 だった。一覧から行を消せば戻る。
 *
 * provisional は、本文から参照されていても個別ページを作らない。「評価は準備中」と出た
 * ままのページが作りかけに見えるため。本文のリンクは一覧の行へ張る。
 *
 * **quiet の本は、記事・志望校別ルート・大学別ページの本文から参照されていれば
 * 個別ページを残す。** リンク先が一覧の 1 行では、読み手が本文から来た意味が無くなるため。
 * 参照は生成の順序に依存しない入力（記事の本文・ルートと
 * 重点対策のデータ・大学別ページと同じ選び方の逆引き）から求める。記事の中で
 * 自動で作る表（ランキングなど）からの参照だけは本文データから求まらないので、
 * 一覧ファイルの keep に明記する。取りこぼしは test/book-page.test.mjs が
 * 生成済みの記事・ルート・大学別ページを走査して落とす。
 *
 * 生成スクリプトもブラウザ側の JS も、この判定の結果だけを使う。ブラウザ側へは
 * 配信データに「個別ページが無い」印を載せて渡す（印を付けるのは生成側で、
 * 判定はここ 1 か所）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SUBJECTS } from './extract.mjs';
import { isProvisional } from './newbooks.mjs';
import { loadSubjectData, isMigrated } from './load-subject-data.mjs';
import { articleBookKeys } from './article-refs.mjs';
import { bookUniversityIndex } from './uni-book-picks.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** 集約する本の一覧（理由・期間・取得日つき） */
export const CONSOLIDATION_FILE = 'build/data/book-page-consolidation.json';

/** 判定の理由。画面・ログ・テストで同じ語を使う */
export const NO_PAGE_REASONS = {
  provisional: '評価準備中（難易度・到達目安・使い方をまだ書いていない）',
  quiet: 'ルートに載らず、検索からの入口も表示も 0 だった（build/data/book-page-consolidation.json）',
};

let consolidation = null;
let referenced = null;

/** build/data/book-page-consolidation.json を読む。キーは `<科目>/<id>` */
export function loadConsolidation(rootDir = ROOT) {
  if (consolidation && rootDir === ROOT) return consolidation;
  const file = path.join(rootDir, CONSOLIDATION_FILE);
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') raw = { books: [] };
    else throw new Error(`${CONSOLIDATION_FILE} を読めない: ${e.message}`);
  }
  const keys = new Set();
  const keep = new Map();
  for (const r of raw.keep || []) {
    if (!r || typeof r.subject !== 'string' || typeof r.id !== 'string') {
      throw new Error(`${CONSOLIDATION_FILE}: keep に subject と id の無い行がある`);
    }
    keep.set(`${r.subject}/${r.id}`, Array.isArray(r.pages) ? r.pages : []);
  }
  for (const r of raw.books || []) {
    if (!r || typeof r.subject !== 'string' || typeof r.id !== 'string') {
      throw new Error(`${CONSOLIDATION_FILE}: subject と id の無い行がある`);
    }
    const k = `${r.subject}/${r.id}`;
    if (keys.has(k)) throw new Error(`${CONSOLIDATION_FILE}: 重複 — ${k}`);
    keys.add(k);
  }
  const out = { meta: { reason: raw.reason, period: raw.period, fetched: raw.fetched }, keys, keep };
  if (rootDir === ROOT) consolidation = out;
  return out;
}

/** ルートと重点対策のデータに出てくる本の id（id・alts のどちらでも） */
function routeBookIds(d) {
  const ids = new Set();
  const walk = (v) => {
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (!v || typeof v !== 'object') return;
    if (typeof v.id === 'string') ids.add(v.id);
    if (Array.isArray(v.alts)) v.alts.forEach(x => { if (typeof x === 'string') ids.add(x); });
    Object.values(v).forEach(walk);
  };
  walk(d.routes);
  walk(d.focus);
  return ids;
}

/**
 * 記事・ルート・大学別ページの本文から参照されている本。キーは `<科目>/<id>`、
 * 値は参照元の種類（'article' | 'route' | 'univ'）の配列。
 */
export function referencedBooks(rootDir = ROOT) {
  if (referenced && rootDir === ROOT) return referenced;
  const map = new Map();
  const add = (k, kind) => {
    const arr = map.get(k) || [];
    if (!arr.includes(kind)) arr.push(kind);
    map.set(k, arr);
  };
  for (const k of articleBookKeys()) add(k, 'article');
  // 記事の中で自動で作る表からの参照は本文データからは求まらないので、一覧の keep で持つ
  for (const k of loadConsolidation(rootDir).keep.keys()) add(k, 'article');
  for (const s of SUBJECTS) {
    if (!isMigrated(rootDir, s.dir)) continue;
    for (const id of routeBookIds(loadSubjectData(rootDir, s.dir))) add(`${s.dir}/${id}`, 'route');
  }
  for (const key of bookUniversityIndex(rootDir).keys()) add(key.replace(':', '/'), 'univ');
  if (rootDir === ROOT) referenced = map;
  return map;
}

/**
 * 個別ページを作るか。
 * @param {string} dir  科目（english など）
 * @param {object} book BOOKS の 1 冊
 * @returns {{hasPage:boolean, reason:(null|'provisional'|'quiet'), keptBy:string[]}}
 *   keptBy は、集約の対象だが参照があるため残したときの参照元の種類
 */
export function bookPageStatus(dir, book) {
  const key = `${dir}/${book?.id}`;
  let reason = null;
  if (isProvisional(book)) reason = 'provisional';
  else if (loadConsolidation().keys.has(key)) reason = 'quiet';
  if (!reason) return { hasPage: true, reason: null, keptBy: [] };
  if (reason === 'provisional') return { hasPage: false, reason, keptBy: [] };
  const keptBy = referencedBooks().get(key) || [];
  if (keptBy.length) return { hasPage: true, reason, keptBy };
  return { hasPage: false, reason, keptBy: [] };
}

/** 個別ページがあるか */
export function hasBookPage(dir, book) {
  return bookPageStatus(dir, book).hasPage;
}

/** 一覧の中のその本の行（アンカー）。個別ページの有無に関係なく同じ形 */
export function bookListAnchor(dir, id) {
  return `/${dir}/books/#${id}`;
}

/** 個別ページのパス（ページがあるかどうかは見ない。転送ページの置き場所などに使う） */
export function bookPagePath(dir, id) {
  return `/${dir}/books/${id}/`;
}

/**
 * サイト内からその本へ張るリンク先。個別ページがあればそこ、無ければ一覧の行。
 * サイト内の全リンクはこれを通す（個別ページの無い本へ /<科目>/books/<id>/ を張らない）。
 */
export function bookHref(dir, book) {
  return hasBookPage(dir, book) ? bookPagePath(dir, book.id) : bookListAnchor(dir, book.id);
}

/**
 * 科目ごとの集計（ビルドのログと報告に使う）。
 * @param {Record<string, object[]>} booksBySubject 科目 → BOOKS
 */
export function bookPageSummary(booksBySubject) {
  const out = { total: 0, withPage: 0, noPage: { provisional: 0, quiet: 0 }, kept: { provisional: 0, quiet: 0 } };
  for (const [dir, books] of Object.entries(booksBySubject)) {
    for (const b of books) {
      out.total++;
      const st = bookPageStatus(dir, b);
      if (st.hasPage) out.withPage++;
      else out.noPage[st.reason]++;
      if (st.hasPage && st.reason) out.kept[st.reason]++;
    }
  }
  return out;
}
