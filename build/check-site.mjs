/**
 * サイト全体の回帰検査。**データと、生成済みの出力 HTML の両方**を見る。
 *
 *   node build/check-site.mjs            全部流す
 *   node build/check-site.mjs --warn-ok  警告があっても終了コード 0 で返す
 *
 * ずれていれば**終了コード 1 で落ちる**。`.github/workflows/test.yml` が push の
 * たびにこれを流す。手順書ではなく、この検査が「同じ壊れ方を二度させない」担保。
 *
 * 冊数の整合は build/apply-count.mjs が受け持つ（あちらは直せる分を直す）。
 * ここは「直せないもの・直すと文章になるもの」を検出して止めるだけにする。
 *
 * 検査は 3 段階に分かれる。
 *
 *   ERROR … 落とす。事実が間違っている・リンクが切れている・規約の必須表記が無い
 *   WARN  … 落とさない。書き換えの候補（誇張語など）。--warn-ok で無視できる
 *
 * **転送だけのページ（build/lib/redirect-stub.mjs の isRedirectStub）は、通常のページの検査
 * （見出し・title・description・ナビ・定型段落・孤立ページ・sitemap の漏れ）から外し、
 * 転送ページ用の検査（checkStubs）だけを課す。** 個別ページを作らない本の古い URL
 * （/<科目>/books/<id>/。build/lib/book-page.mjs）と、1 ページへまとめたページの古い節が対象。
 * サイト内のリンク・構造化データ・配信データは転送ページを経由させない（行き先へ直接張る）。
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { SUBJECTS, ORIGIN } from './lib/extract.mjs';
import { loadSubjectData } from './lib/load-subject-data.mjs';
import { LEGAL_PAGES, amazonDisclosure } from './lib/parts.mjs';
import { STAGE_FLOW } from './lib/flow.mjs';
import { seriesOf, hensachiPlain } from './lib/series.mjs';
import { isProvisional } from './lib/newbooks.mjs';
import { bookIndexable } from './lib/indexing.mjs';
import { BANNED_WORDS, BANNED_PHRASES, BANNED_ALLOW } from './lib/words.mjs';
import { displayName } from './lib/booktitle.mjs';
import { findEscapedTags } from './lib/escaped-tags.mjs';
import { isRedirectStub, redirectTarget } from './lib/redirect-stub.mjs';
import { hasBookPage, bookListAnchor } from './lib/book-page.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WARN_OK = process.argv.includes('--warn-ok');
/** OGP を画像ファイルではなく台帳で確かめる（画像を作らない CI 用。.github/workflows/test.yml） */
const OGP_LEDGER = process.env.RT_OGP_FROM_LEDGER === '1'
  ? new Set(Object.keys(JSON.parse(fs.readFileSync(path.join(ROOT, 'build', 'data', 'ogp-hashes.json'), 'utf8')).files))
  : null;

const errors = [];
const warns = [];
const err = (where, msg) => errors.push(`${where}: ${msg}`);
const warn = (where, msg) => warns.push(`${where}: ${msg}`);

/* ============================================================
   走査対象
   ============================================================ */

// dist/ は公開用の写しなので二重に数えない（検査は build/build-public.mjs と
// test/dist.test.mjs が別に行う）。e2e/ と Playwright の出力も生成物
const SKIP_DIRS = new Set(['.git', 'node_modules', 'docs', 'build', 'test', 'data',
  'dist', 'e2e', 'test-results', 'playwright-report']);

function htmlFiles(dir = ROOT, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) htmlFiles(p, out);
    else if (e.name.endsWith('.html')) out.push(p);
  }
  return out;
}

const rel = p => path.relative(ROOT, p);
/** ファイルが表すサイト内パス（index.html → /、english/books/x/index.html → /english/books/x/） */
const pagePath = r => (r === 'index.html' ? '/' : `/${path.dirname(r)}/`);

/**
 * ソースの中に引用符で書かれたサイト内パス（相対・自サイトの絶対 URL のどちらも）。
 * href・content・JSON-LD の "url"・配信データの文字列を区別せずに拾う。
 * 戻り値はパス（断片・クエリを除き、末尾スラッシュ付きのもの）の並び。
 */
function quotedSitePaths(src) {
  const out = [];
  for (const m of String(src).matchAll(/["'](?:https:\/\/route-taizen\.com)?(\/[a-z0-9][a-z0-9_\/-]*\/)(?:[#?][^"']*)?["']/gi)) out.push(m[1]);
  return out;
}

/** 個別ページの無い本（build/lib/book-page.mjs）。キーは `<科目>/<id>` */
function noPageBooks() {
  const out = new Map();
  for (const s of SUBJECTS) {
    for (const b of data[s.dir].books) if (!hasBookPage(s.dir, b)) out.set(`${s.dir}/${b.id}`, b);
  }
  return out;
}

/** 科目の参考書一覧（/<科目>/books/）の要素 id。重複も数える */
function listPageIds(dir) {
  const f = path.join(ROOT, dir, 'books', 'index.html');
  if (!fs.existsSync(f)) return null;
  const ids = new Map();
  for (const m of fs.readFileSync(f, 'utf8').matchAll(/\sid="([^"]+)"/g)) ids.set(m[1], (ids.get(m[1]) || 0) + 1);
  return ids;
}

/** 属性値に入っている実体参照を戻す。文字数を数えるときに使う */
const unescapeHtml = s => String(s)
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/&amp;/g, '&');

/* ============================================================
   1. データ検査
   ============================================================ */

/** ISBN-13 のチェックディジット */
function isbn13Valid(s) {
  const d = String(s).replace(/[^0-9]/g, '');
  if (d.length !== 13) return false;
  const sum = [...d.slice(0, 12)].reduce((a, c, i) => a + Number(c) * (i % 2 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === Number(d[12]);
}

/** 説明文のキーワードと役割が食い違う候補を出すための対応表 */
const STAGE_KEYWORDS = {
  english: {
    tango: ['単語', '語彙', 'ワード'],
    jukugo: ['熟語', 'イディオム', '語法', '会話', '発音'],
    bunpo: ['文法', '語法'],
    kaishaku: ['解釈', '構文', '精読', '和訳'],
    chobun: ['長文', '読解', 'リーディング'],
    eisaku: ['英作文', '和文英訳', '自由英作'],
    listening: ['リスニング', '音声', 'ディクテ'],
  },
};

const data = {};
for (const s of SUBJECTS) data[s.dir] = loadSubjectData(ROOT, s.dir);

/* 内部略称の書名（build/lib/booktitle.mjs の displayName が正式名称へ差し替える本の name）。
   これがカード・ルートの行・おすすめの行の書名要素（<b> と、書名用の class を持つ <a>）に
   単独で出ていたら、表示名を通し忘れた箇所がある。
   記事の本文リンク（[[id|ラベル]]）は書き手が文脈に合わせて選んだ表記なので見ない。
   別の本の表示名として正当に使われている文字列（重なり回避で name に戻した本）も除く */
const SHORTHAND_NAMES = (() => {
  const shown = new Set();
  const short = new Set();
  for (const s of SUBJECTS) {
    for (const b of data[s.dir].books) {
      const dn = displayName(b, s.dir);
      shown.add(dn);
      if (dn !== b.name) short.add(b.name);
    }
  }
  return [...short].filter(n => !shown.has(n));
})();
const escText = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const SHORTHAND_RE = SHORTHAND_NAMES.length
  ? new RegExp(`<(b|a class="(?:bcard|rstep__name|rside__name|ubook__name)[^"]*"[^>]*)>(${SHORTHAND_NAMES.map(n => escText(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})</(?:b|a)>`)
  : null;

function checkData() {
  const required = ['id', 'name', 'pub', 'stage', 'subjects'];
  for (const s of SUBJECTS) {
    const d = data[s.dir];
    const ids = new Set(d.books.map(b => b.id));
    const stageKeys = Object.keys(d.stages);

    // 役割の接続表に、この科目の全 stage が載っていること
    const flow = STAGE_FLOW[s.dir];
    if (!flow) err('flow.mjs', `${s.dir} の接続表が無い`);
    else {
      for (const k of stageKeys) {
        if (!(k in flow)) err('flow.mjs', `${s.dir}: 役割 "${k}" が接続表に無い`);
      }
      for (const [k, nexts] of Object.entries(flow)) {
        if (!stageKeys.includes(k)) err('flow.mjs', `${s.dir}: 接続表の "${k}" は STAGES に無い`);
        for (const n of nexts) {
          if (!stageKeys.includes(n)) err('flow.mjs', `${s.dir}: 接続先 "${n}" は STAGES に無い`);
        }
      }
    }

    for (const b of d.books) {
      const at = `${s.dir}/${b.id}`;
      for (const f of required) {
        if (!b[f]) err(at, `必須フィールド ${f} が無い`);
      }
      if (!stageKeys.includes(b.stage)) err(at, `stage "${b.stage}" が STAGES に無い`);
      if (b.isbn13 && !isbn13Valid(b.isbn13)) err(at, `ISBN-13 のチェックディジットが合わない（${b.isbn13}）`);

      // 難易度。シリーズは範囲の代表値なので整数の範囲だけ見る（評価未了の新刊は除く）
      if (!isProvisional(b)) {
        if (!Number.isInteger(b.diff) || b.diff < 1 || b.diff > 10) {
          err(at, `難易度が 1〜10 の整数でない（${b.diff}）`);
        }
        if (!b.hensachi) err(at, '到達目安が無い');
        if (!b.bestFor) err(at, '向いている人（bestFor）が無い');
        if (!b.desc) err(at, '説明文（desc）が無い');
      }

      // 分野の指定が STAGES に対して妥当か（説明文のキーワードとの突き合わせ）
      const kw = STAGE_KEYWORDS[s.dir]?.[b.stage];
      if (kw && b.desc) {
        const hay = `${b.name} ${b.official || ''} ${b.subjects || ''} ${b.desc}`;
        if (!kw.some(k => hay.includes(k))) {
          warn(at, `役割「${d.stages[b.stage].label}」だが説明文に ${kw.join('・')} のいずれも出てこない`);
        }
      }

      // シリーズ本（レベル別・分冊）は、巻によって到達点が変わるので範囲を持っているはず。
      // 「45〜65」だけでなく、このサイトが広く使う開いた範囲「〜70」も範囲として認める
      // （下限を書かないのは「最初の巻から」の意味で、数値を単独で読ませてはいない）。
      // 参照系（全レベル・全期間・通読）は通読して終える本ではなく、到達点そのものを
      // 持たないので範囲を求めない。数字を足して黙らせると、確認していない数字を置くことになる。
      const ser = seriesOf(b);
      if (ser && ser.kind !== 'reference' && !hensachiPlain(b).includes('〜')) {
        warn(at, `${ser.label} なのに到達目安が範囲になっていない（${b.hensachi}）`);
      }
      void ids;
    }
  }
}

/* ============================================================
   1-2. 想定学習時間
   ============================================================ */

/**
 * hours の書式。**信頼性ページ（/methodology/ の「想定学習時間」節）と同じ 4 種類を持つ。**
 * 条文（build/content/legal.mjs）に無い書き方が混ざると、読み手はその表記の意味を
 * どこにも確かめられない。片方だけ増やさない。
 */
const HOURS_FORMS = {
  /** 「40〜55h」「100h〜」。1 冊を通して終える本 */
  total: h => /\d+\s*h/.test(h),
  /** 「毎日30分×4か月」「1週間100語×10週/巻」「各巻3〜4か月」。毎日回す本 */
  pace: h => /(毎日|1週間|1巻|各巻|各\d)[^h]*[×=〜][^h]*(か月|週)/.test(h),
  /** 「随時参照」「通年並行」。通読せず引き続ける本 */
  reference: h => HOURS_REFERENCE.includes(h),
  /** 「継続購読」。月刊誌など、終わりの無い定期刊行物 */
  serial: h => h === '継続購読',
};

/** 参照の言い回し。ここに無い書き方が出たら、増やす前に /methodology/ に足す */
const HOURS_REFERENCE = [
  '辞書的使用', '随時参照', '通読不要・随時参照', '常時参照', '常時併用',
  '通年並行', '毎日並行', '参照用', '辞書利用', '辞書的に通年使用', '任意',
];

/** 毎日回す役割。ペースで書いてよいのはここだけ */
const STAGE_DAILY = new Set(['tango', 'jukugo', 'know']);
/** 調べ先の役割。参照の言い回しで書いてよいのはここだけ */
const STAGE_LOOKUP = new Set(['know', 'shiryo', 'text', 'kako']);

/**
 * 想定学習時間（hours）と、その代表値（h）の整合。
 *
 * hours は画面に出る文字列、h はルート画面の日程計算に使う数値で、別々に手で入れている。
 * ずれても画面は壊れないので、**ここで見張らないと静かに食い違う**（実際に
 * 「50〜80h」なのに h=195 の本が 6 冊あった。いずれも分冊で「各巻」が抜けていた）。
 *
 * 数値そのものは検算しない（算出式はコードにもデータにも無い。/methodology/ の
 * 5 節に書いたとおり、再計算はしない方針）。見るのは書式と、桁が合っているかだけ。
 */
function checkHours() {
  for (const s of SUBJECTS) {
    for (const b of data[s.dir].books) {
      const at = `${s.dir}/${b.id}`;
      const h = String(b.hours || '');
      if (!h) { if (!isProvisional(b)) warn(at, '想定学習時間（hours）が無い'); continue; }

      const form = Object.keys(HOURS_FORMS).find(k => HOURS_FORMS[k](h));
      if (!form) { warn(at, `想定学習時間の書式が /methodology/ に無い形（${h}）`); continue; }

      // 役割との対応。/methodology/ は「毎日回すほうが実態に近い本はペースで書く」
      // 「通読せず引き続ける本は参照と書く」と説明している
      if (form === 'pace' && !STAGE_DAILY.has(b.stage)) {
        warn(at, `毎日回す役割ではないのにペースで書いている（${h} / 役割 ${data[s.dir].stages[b.stage]?.label}）`);
      }
      if (form === 'reference' && !STAGE_LOOKUP.has(b.stage) && seriesOf(b)?.kind !== 'reference') {
        warn(at, `調べ先の本ではないのに参照と書いている（${h} / 役割 ${data[s.dir].stages[b.stage]?.label}）`);
      }

      // 代表値 h との桁の突き合わせ。範囲の下限より小さい、または上限より大きすぎるものを出す。
      // 「各巻」「1冊あたり」は巻数だけ積み上がるので上限を広く取る
      const range = h.match(/(\d+)\s*〜\s*(\d+)\s*h/) || null;
      const single = range ? null : h.match(/(?:^|[^〜\d])(\d+)\s*h/);
      if (!range && !single) continue;
      const lo = Number((range || single)[1]);
      const hi = Number(range ? range[2] : single[1]);
      const v = Number(b.h);
      if (!Number.isFinite(v)) { warn(at, `h が数値でない（${b.h}）`); continue; }
      const perVolume = /各巻|各\d|1冊あたり|上下合計|反復|h〜|〜$/.test(h);
      if (v < lo * 0.7 || v > hi * (perVolume ? 6 : 1.6)) {
        warn(at, `代表値 h=${v} が想定学習時間「${h}」と食い違う`);
      }
    }
  }
}

/* ============================================================
   2. テキスト検査
   ============================================================ */

const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힯]/;
const CYRILLIC = /[Ѐ-ӿ]/;
// ギリシャ文字は書名に実在する（リードα・ExcelΑ・βなど）ので、
// 数学記号として使われる範囲だけを許し、それ以外を弾く
const GREEK_OK = /[αβγΑΒΓπμλΔΩθφρστεδ]/;
const GREEK = /[Ͱ-Ͽ]/g;

/**
 * JIS X 0208 / 0213 に無い CJK 文字を返す。
 *
 * 日本語環境で encode できない漢字＝日本語の文章に入るはずのない字。
 * 簡体字（训・练・这・说 など）はここで引っかかる。LLM で下書きを作ると
 * 実際に混ざる（2026-09 の点検で「段階的に训练する」「100点까지」が見つかった）。
 *
 * 判定表 build/data/jis-kanji.txt は cp932 / euc_jis_2004 / shift_jis_2004 の
 * いずれかで encode できる CJK 文字を並べたもの。作り直すときは:
 *
 *   python3 -c "
 *   chars=[]
 *   for cp in list(range(0x3400,0x4DC0))+list(range(0x4E00,0xA000))+list(range(0xF900,0xFB00))+list(range(0x20000,0x2A6E0)):
 *       ch=chr(cp)
 *       for enc in ('cp932','euc_jis_2004','shift_jis_2004'):
 *           try: ch.encode(enc); chars.append(ch); break
 *           except Exception: pass
 *   open('build/data/jis-kanji.txt','w').write(''.join(chars))"
 */
const JIS_KANJI = new Set(fs.readFileSync(path.join(ROOT, 'build', 'data', 'jis-kanji.txt'), 'utf8'));

function nonJisCjk(text) {
  const bad = new Set();
  for (const ch of new Set(text)) {
    const cp = ch.codePointAt(0);
    const isCjk = (cp >= 0x3400 && cp <= 0x4dbf) || (cp >= 0x4e00 && cp <= 0x9fff)
      || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0x20000 && cp <= 0x2a6df);
    if (isCjk && !JIS_KANJI.has(ch)) bad.add(ch);
  }
  return [...bad];
}

/**
 * 収録している全書籍の書名（name / official）を、長いものから並べて返す。
 *
 * 誇張語を探す前に文章からこれを取り除く。スタイルガイド 1 節が「同レベルの他書との
 * 違いを 1 点書く」ことを求めている以上、他書の書名（『大森徹の最強講義126講』など）を
 * 引用する説明文は今後も必ず出る。書名をそのまま数えると、書けば書くほど警告が増える。
 *
 * **長い書名から取り除く。**短い書名が先に消えると、長い書名の残りが地の文に見える
 * （『看護・医療系の小論文 最強独学問題集』は『小論文』を先に消すと「最強」が露出する）。
 * 科目をまたいだ引用があるので、対象は全科目の BOOKS を横断して集める。
 */
function bookNames() {
  const names = new Set(BANNED_ALLOW);
  for (const s of SUBJECTS) {
    for (const b of data[s.dir].books) {
      if (b.name) names.add(String(b.name));
      if (b.official) names.add(String(b.official));
    }
  }
  return [...names].sort((a, b) => b.length - a.length);
}

function checkText() {
  // 書名は毎回同じなので 1 度だけ組み立てる（全冊 × 全書名の置換になるため）
  const names = bookNames();
  /** 文章から書名・シリーズ名を取り除く。長いものから消す */
  const stripNames = t => names.reduce((acc, n) => acc.split(n).join(' '), t);

  // --- データの中の文章 ---
  const fields = ['desc', 'bestFor', 'style', 'subjects', 'problems', 'hours', 'hensachi'];
  for (const s of SUBJECTS) {
    for (const b of data[s.dir].books) {
      const at = `${s.dir}/${b.id}`;
      const texts = [];
      for (const f of fields) if (b[f]) texts.push([f, String(b[f])]);
      for (const arr of ['pros', 'cons']) {
        if (Array.isArray(b[arr])) b[arr].forEach((v, i) => texts.push([`${arr}[${i}]`, String(v)]));
      }
      for (const [f, t] of texts) {
        if (HANGUL.test(t)) err(at, `${f} にハングルが混ざっている: ${t.slice(0, 40)}`);
        if (CYRILLIC.test(t)) err(at, `${f} にキリル文字が混ざっている: ${t.slice(0, 40)}`);
        const badGreek = (t.match(GREEK) || []).filter(c => !GREEK_OK.test(c));
        if (badGreek.length) err(at, `${f} に想定外のギリシャ文字: ${badGreek.join('')}`);
        const bad = nonJisCjk(t);
        if (bad.length) err(at, `${f} に簡体字が混ざっている: ${bad.join('')}（${t.slice(0, 40)}）`);
      }
      // 禁止語は書名・正式名称を除いた文章だけを見る（『合格る計算』のような書名は別）。
      // 自分の書名だけでなく、引用した他書の書名も取り除く（docs/style-guide.md 2 節の例外）
      const prose = stripNames(texts.filter(([f]) => f !== 'subjects').map(([, t]) => t).join(' '));
      for (const w of BANNED_WORDS) {
        if (prose.includes(w)) warn(at, `誇張語「${w}」が説明文にある`);
      }
    }
  }
}

/* ============================================================
   3. HTML 検査
   ============================================================ */

function checkHtml(files, stubPaths, listIds) {
  const legalSlugs = LEGAL_PAGES.map(p => p.slug);
  const amazon = amazonDisclosure();
  const allPaths = new Set();
  for (const f of files) allPaths.add(pagePath(rel(f)));

  // 定型段落の検出用。書籍ページの本文段落を集めて、何ページに出るかを数える
  const paraCount = new Map();
  const bookPages = [];

  for (const f of files) {
    const at = rel(f);
    const src = fs.readFileSync(f, 'utf8');
    // <script> と <style> の中はページの本文ではない。テンプレートリテラル
    // （`/english/books/${b.id}/`）をリンクとして数えると必ず切れて見えるし、
    // CSS のコメントに書いた「<select>」を入力欄として数えてしまう
    const markup = src
      .replace(/<script[\s\S]*?<\/script>/g, '')
      .replace(/<style[\s\S]*?<\/style>/g, '');
    const isBook = /\/books\/[^/]+\/index\.html$/.test(at);
    const noindex = /<meta name="robots" content="[^"]*noindex/.test(src);

    // h1 は 1 ページに 1 つ。見出しの階層も飛ばさない
    // （読み上げは見出しの深さで構造を伝えるので、h2 の次が h4 だと段が抜ける）
    const levels = [...markup.matchAll(/<h([1-6])[\s>]/g)].map(m => Number(m[1]));
    const h1 = levels.filter(l => l === 1).length;
    if (h1 !== 1) err(at, `h1 が ${h1} 個ある（1 個であること）`);
    let prev = 0;
    for (const l of levels) {
      if (prev && l > prev + 1) { err(at, `見出しの階層が飛んでいる（h${prev} → h${l}）`); break; }
      prev = l;
    }

    // 全科目へのナビ
    for (const s of SUBJECTS) {
      if (!src.includes(`href="/${s.dir}/"`) && !src.includes(`href="${ORIGIN}/${s.dir}/"`)) {
        err(at, `グローバルナビに ${s.ja}（/${s.dir}/）へのリンクが無い`);
      }
    }

    // 信頼性ページへのリンクと Amazon の必須表記
    for (const slug of legalSlugs) {
      if (!src.includes(`href="/${slug}/"`)) err(at, `フッターに /${slug}/ へのリンクが無い`);
    }
    // 詳細検索はどのページからも辿れること（手書き HTML は build/apply-footer.mjs が入れる）
    for (const href of ['/search/']) {
      if (!src.includes(`href="${href}"`)) err(at, `フッターに ${href} へのリンクが無い`);
    }
    if (amazon && !src.includes(amazon)) err(at, 'Amazon アソシエイトの必須表記が無い');

    // title / description
    const title = (src.match(/<title>([^<]*)<\/title>/) || [])[1] || '';
    if (!title) err(at, 'title が無い');
    else if ([...title].length > 60) err(at, `title が ${[...title].length} 字（60 字以内）`);
    const desc = (src.match(/<meta name="description" content="([^"]*)"/) || [])[1];
    if (desc === undefined) err(at, 'meta description が無い');
    else {
      // 実際に読まれるのは実体参照を戻した文字列。&amp; を 5 字として数えない
      const plain = unescapeHtml(desc);
      if ([...plain].length > 120) err(at, `meta description が ${[...plain].length} 字（120 字以内）`);
    }

    // canonical（noindex のページには要らない）
    if (!noindex && !/<link rel="canonical" href="https:\/\//.test(src)) err(at, 'canonical が無い');

    // OGP 画像。**指しているファイルが実在すること**を見る。
    // joho / shoron に科目別の画像が無いまま共通画像を指していた状態を二度と作らない
    for (const m of src.matchAll(/<meta (?:property="og:image"|name="twitter:image") content="([^"]+)"/g)) {
      const u = m[1];
      if (!u.startsWith(`${ORIGIN}/`)) { err(at, `og:image が絶対 URL でない（${u}）`); continue; }
      const rel_ = u.slice(ORIGIN.length + 1);
      /* OGP 画像はコミットしない（CI で作る）。画像の無い環境（test.yml）では
         RT_OGP_FROM_LEDGER=1 で、ハッシュ台帳に載っていることで代替する */
      if (OGP_LEDGER ? !OGP_LEDGER.has(rel_) : !fs.existsSync(path.join(ROOT, rel_))) {
        err(at, `og:image の${OGP_LEDGER ? '台帳（build/data/ogp-hashes.json）に無い' : 'ファイルが無い'}（${u}）`);
      }
    }

    // 書籍ページはその本の OGP を指す（科目共通の画像では、貼っても何の本か分からない）
    if (isBook) {
      const id = at.match(/([^/]+)\/books\/([^/]+)\/index\.html$/);
      const want = `${ORIGIN}/assets/ogp/${id[1]}/${id[2]}.png`;
      if (!src.includes(`<meta property="og:image" content="${want}">`)) {
        err(at, `og:image がこの本の OGP を指していない（${want} のはず）`);
      }
    }

    // 本文に文字として出たタグ（&lt;b&gt; など）。原稿にタグを書いて描画側でエスケープされると、
    // 読者には壊れたページに見える（2026-12-30 まで /methodology/ に出ていた。build/lib/escaped-tags.mjs）
    const escapedTags = findEscapedTags(markup);
    if (escapedTags.length) err(at, `タグが文字のまま出ている: ${[...new Set(escapedTags)].slice(0, 3).join(' ')}`);

    // 画像の alt
    for (const m of markup.matchAll(/<img\b[^>]*>/g)) {
      if (!/\balt=/.test(m[0])) err(at, `alt の無い img: ${m[0].slice(0, 70)}`);
    }

    // 入力欄には名前が要る。<label for> か aria-label のどちらかで結び付ける
    // （placeholder は名前にならない。入力を始めると消えるため）
    for (const m of markup.matchAll(/<(?:input|select|textarea)\b[^>]*>/g)) {
      const tag = m[0];
      if (/type="(hidden|submit|button)"/.test(tag)) continue;
      if (/aria-label=|aria-labelledby=/.test(tag)) continue;
      const id = (tag.match(/\bid="([^"]+)"/) || [])[1];
      if (id && markup.includes(`<label for="${id}"`)) continue;
      err(at, `名前の無い入力欄: ${tag.slice(0, 80)}`);
    }

    // JSON-LD が妥当な JSON か
    for (const m of src.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
      try { JSON.parse(m[1]); } catch (e) { err(at, `JSON-LD が壊れている: ${e.message}`); }
    }

    // 「本アプリ」などの禁止表現
    for (const w of BANNED_PHRASES) {
      if (src.includes(w)) err(at, `禁止表現「${w}」がある`);
    }

    // 非日本語文字（出力後の最終確認。データ側で直っていれば出ない）
    const body = src.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ');
    if (HANGUL.test(body)) err(at, 'ハングルが混ざっている');
    const badCjk = nonJisCjk(body);
    if (badCjk.length) err(at, `簡体字が混ざっている: ${badCjk.join('')}`);

    // 内部リンク切れ（ページ単位。アンカーは見ない）
    //
    // **末尾スラッシュの有無も見る。** GitHub Pages は実在するディレクトリを
    // 末尾スラッシュ無しで要求されると 301 を返す（/about → /about/）。
    // 貼った側は同じページに着くので手元では気づかないが、Search Console には
    // 「ページにリダイレクトがあります」として溜まり、クロールを 1 往復無駄にする。
    // リンク切れと同じ扱いで落とす。
    for (const m of markup.matchAll(/href="(\/[^"#?]*)"/g)) {
      const href = m[1];
      if (href.startsWith('/assets/') || /\.[a-z0-9]+$/i.test(href)) continue;
      const target = href.endsWith('/') ? href : `${href}/`;
      // 転送ページは実在するが、サイト内からは行き先へ直接張る（個別ページの無い本は bookHref が一覧の行を返す）
      if (stubPaths.has(target)) { err(at, `転送ページを経由するリンク（行き先へ直接張る）: ${href}`); continue; }
      if (!allPaths.has(target)) { err(at, `内部リンク切れ: ${href}`); continue; }
      if (!href.endsWith('/')) err(at, `内部リンクに末尾スラッシュが無い（本番で 301 になる）: ${href}`);
    }

    // 一覧の行へのリンク（/<科目>/books/#<id>。build/lib/book-page.mjs の bookListAnchor）は、
    // 一覧にその id の行があること。個別ページのある本はカードに id を持たないので、ここでも落ちる
    for (const m of markup.matchAll(/href="\/([a-z]+)\/books\/#([^"]+)"/g)) {
      const ids = listIds.get(m[1]);
      if (!ids || !ids.has(m[2])) err(at, `参考書一覧に無い行へのリンク: /${m[1]}/books/#${m[2]}`);
    }

    // 構造化データ・meta・data 属性も含めて、転送ページの URL を指していないか（リンク以外の取りこぼし）
    {
      const seenStub = new Set();
      for (const p of quotedSitePaths(src)) {
        if (!stubPaths.has(p) || seenStub.has(p)) continue;
        seenStub.add(p);
        if (!markup.includes(`href="${p}"`)) err(at, `転送ページの URL を書いている（構造化データ・meta など。行き先を書く）: ${p}`);
      }
    }

    // 自サイトを絶対 URL で指すとき（canonical・og:url・JSON-LD・本文のリンク）も同じ。
    // 併せて、リダイレクト元になるホスト表記そのものを禁じる。
    // http:// と www. は GitHub Pages が正規ホストへ 301 で送るため、
    // 自分のページから貼ると自分でリダイレクトを作ることになる
    for (const m of markup.matchAll(/(?:href|content)="(https?:\/\/(?:www\.)?route-taizen\.com[^"#?]*)"/g)) {
      const url = m[1];
      if (url.startsWith('http://')) { err(at, `自サイトへのリンクが http://（本番で 301 になる）: ${url}`); continue; }
      if (url.startsWith('https://www.')) { err(at, `自サイトへのリンクが www.（本番で 301 になる）: ${url}`); continue; }
      const p = url.slice(ORIGIN.length);
      if (p.startsWith('/assets/') || /\.[a-z0-9]+$/i.test(p)) continue;
      if (!p.endsWith('/')) err(at, `自サイトへの絶対リンクに末尾スラッシュが無い（本番で 301 になる）: ${url}`);
    }

    // 志望校別ルートで、同じ本編（<ol> 以下）を持つトラックの節が 2 つ以上並んでいないか。
    // 2026-09-10 まで英語の 8 段階で同じ 8 冊＋6 冊が見出しだけ変えて 2 回出ていた。
    // 本編が同じトラックは build/lib/tracks.mjs の groupTracks で 1 節にまとめる
    const trackBodies = new Map();
    for (const m of markup.matchAll(/<section class="block" id="track-([a-z]+)">([\s\S]*?)<\/section>/g)) {
      const ols = [...m[2].matchAll(/<ol[\s\S]*?<\/ol>/g)].map(x => x[0]).join('\n');
      if (!ols) continue;
      if (trackBodies.has(ols)) {
        err(at, `トラック「${trackBodies.get(ols)}」と「${m[1]}」の本編が同じ（groupTracks でまとめる）`);
      } else {
        trackBodies.set(ols, m[1]);
      }
    }

    // 大学別ページの中で、同じ文が 2 回出ていないか。段落（<p> / <dd>）の本文を「。」で文に
    // 分けて比べる（段落ごと比べると、補足の <span> に入った同じ文を見逃す）。
    // 2026-09-10 まで「個別試験の国語」の補足に、国語の節の「試験の構成」と同じ文が丸ごと出ていた。
    // おすすめの本ごとの理由ラベル（<span class="ubook__why">）は項目ごとの定型なので見ない
    if (/^univ\/[^/]+\/index\.html$/.test(at)) {
      const seen = new Set();
      scan: for (const m of markup.matchAll(/<(p|dd)\b[^>]*>([\s\S]*?)<\/\1>/g)) {
        const text = m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
        for (const piece of text.split(/(?<=。)/)) {
          // 文末の「。」の有無では区別しない（補足の <span> は句点で終わらないことがある）
          const t = piece.trim().replace(/。$/, '');
          if (t.length < 20) continue;
          if (seen.has(t)) { err(at, `同じ文が 2 回出ている: 「${t.slice(0, 40)}…」`); break scan; }
          seen.add(t);
        }
      }
    }

    // 内部略称の書名を単独で出していないか（表示は build/lib/booktitle.mjs の displayName を通す）
    if (SHORTHAND_RE) {
      const m = markup.match(SHORTHAND_RE);
      if (m) err(at, `内部略称の書名「${m[2]}」をそのまま出している（displayName を通す）`);
    }

    // 最終更新日
    if (isBook && !/<time datetime="\d{4}-\d{2}-\d{2}">/.test(src)) {
      err(at, '最終更新日（<time datetime>）が無い');
    }

    if (isBook) {
      bookPages.push(at);
      for (const m of src.matchAll(/<p>([^<]{60,})<\/p>/g)) {
        const t = m[1].trim();
        paraCount.set(t, (paraCount.get(t) || 0) + 1);
      }
    }
  }

  // 定型段落。書籍ページの半数以上に同じ段落があれば落とす
  const half = Math.max(2, Math.floor(bookPages.length / 2));
  for (const [t, n] of paraCount) {
    if (n >= half) err('書籍ページ', `${n} / ${bookPages.length} ページに同じ段落がある: 「${t.slice(0, 50)}…」`);
  }
}

/* ============================================================
   4. 孤立ページ
   ============================================================ */

function checkOrphans(files, listIds) {
  const linked = new Set();
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(/href="\/([a-z]+)\/books\/([a-z0-9_-]+)\/"/gi)) {
      linked.add(`${m[1]}/${m[2]}`);
    }
  }
  const sitemap = fs.existsSync(path.join(ROOT, 'sitemap.xml'))
    ? fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8') : '';
  for (const s of SUBJECTS) {
    const anchors = listIds.get(s.dir);
    if (!anchors) { err(`${s.dir}/books/index.html`, '参考書一覧が無い'); continue; }
    // 一覧の要素 id は一意であること（本の id を行のアンカーに使うので、ページの他の id と重なると行き先がずれる）
    for (const [id, n] of anchors) if (n > 1) err(`${s.dir}/books/index.html`, `id="${id}" が ${n} 回ある（行のアンカーが一意にならない）`);
    for (const b of data[s.dir].books) {
      const key = `${s.dir}/${b.id}`;
      /* 個別ページの無い本（build/lib/book-page.mjs）は、一覧の行が受け皿。
         孤立ページの代わりに「一覧に id の行がある」「古い URL に転送ページがある」「sitemap に載っていない」を見る */
      if (!hasBookPage(s.dir, b)) {
        if (!anchors.has(b.id)) err(key, `個別ページが無いのに、参考書一覧（/${s.dir}/books/）に id="${b.id}" の行が無い`);
        const stub = path.join(ROOT, s.dir, 'books', b.id, 'index.html');
        if (!fs.existsSync(stub) || !isRedirectStub(fs.readFileSync(stub, 'utf8'))) {
          err(key, '個別ページが無いのに、古い URL に転送ページが無い（node build/generate-books.mjs を流す）');
        }
        if (sitemap.includes(`<loc>${ORIGIN}/${s.dir}/books/${b.id}/</loc>`)) err(key, '個別ページが無いのに sitemap.xml に載っている');
        continue;
      }
      if (!linked.has(key)) err(key, 'どのページからもリンクされていない（孤立ページ）');
      // noindex の本（評価準備中の新刊）は sitemap に載せない設計（build/lib/indexing.mjs）
      if (sitemap && bookIndexable(b).indexable && !sitemap.includes(`${ORIGIN}/${s.dir}/books/${b.id}/`)) {
        err(key, 'sitemap.xml に載っていない');
      }
    }
    // 逆向き。BOOKS から外したのにページが残っていないか
    const dir = path.join(ROOT, s.dir, 'books');
    const ids = new Set(data[s.dir].books.map(b => b.id));
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory() && !ids.has(e.name)) {
        err(`${s.dir}/books/${e.name}`, 'BOOKS に無いのにページが残っている（孤児ページ）');
      }
    }
  }
}

/* ============================================================
   5. sitemap.xml
   ============================================================ */

/**
 * sitemap.xml に、**そのまま取りに行って 200 が返る URL だけ**が載っている状態を守る。
 *
 * ここに 301 になる URL（末尾スラッシュ無し・http://・www.）を 1 件でも入れると、
 * Search Console の「ページにリダイレクトがあります」に直結する。sitemap は
 * クローラーが最初に読む一覧なので、リンクの貼り間違いより影響が大きい。
 *
 * 併せて、noindex を付けていないのに sitemap から漏れているページも拾う。
 * 生成の取りこぼしはここでしか気づけない。
 */
function checkSitemap(files) {
  const at = 'sitemap.xml';
  const file = path.join(ROOT, 'sitemap.xml');
  if (!fs.existsSync(file)) { err(at, '存在しない'); return; }
  const xml = fs.readFileSync(file, 'utf8');
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  if (!locs.length) { err(at, '<loc> が 1 件も無い'); return; }

  const seen = new Set();
  for (const u of locs) {
    if (seen.has(u)) { err(at, `同じ URL が 2 回載っている: ${u}`); continue; }
    seen.add(u);
    if (!u.startsWith(`${ORIGIN}/`)) { err(at, `正規のホストで書かれていない（本番で 301 になる）: ${u}`); continue; }
    const p = u.slice(ORIGIN.length);
    if (!p.endsWith('/')) { err(at, `末尾スラッシュが無い（本番で 301 になる）: ${u}`); continue; }
    const f = path.join(ROOT, p, 'index.html');
    if (!fs.existsSync(f)) { err(at, `指しているページが無い（本番で 404 になる）: ${u}`); continue; }
    if (isRedirectStub(fs.readFileSync(f, 'utf8'))) err(at, `転送ページが載っている（行き先だけを載せる）: ${u}`);
  }

  // 逆向き。noindex でないページは載っているはず
  for (const f of files) {
    const r = rel(f);
    if (r === '404.html') continue;
    if (/<meta name="robots" content="[^"]*noindex/.test(fs.readFileSync(f, 'utf8'))) continue;
    const u = r === 'index.html' ? `${ORIGIN}/` : `${ORIGIN}/${path.dirname(r)}/`;
    if (!seen.has(u)) err(at, `noindex でないのに載っていない: ${u}`);
  }
}

/* ============================================================
   6. 転送ページ
   ============================================================ */

/** 転送ページに置いてよい meta（build/lib/redirect-stub.mjs の決まり）。AdSense はサイト確認タグだけ */
const STUB_META_OK = [
  /^<meta charset="UTF-8">$/,
  /^<meta name="viewport" content="[^"]*">$/,
  /^<meta name="rt-redirect" content="1">$/,
  /^<meta http-equiv="refresh" content="0; url=\/[^"]*">$/,
  /^<meta name="google-adsense-account" content="ca-pub-\d+">$/,
];

/**
 * 転送ページが「意図した転送」になっているか。
 *   - 行き先のページが実在し、転送ページではない（多段の転送にしない）。断片 #id はそのページに実在する
 *   - canonical は行き先の断片なしパス（1 本だけ）
 *   - <script>・広告・アフィリエイトのリンクを持たない（AdSense のサイト確認タグの meta だけ可）
 *   - 本文のリンクは行き先 1 本だけ
 *   - 個別ページの無い本の古い URL（/<科目>/books/<id>/）は、その本の一覧の行へ送る。
 *     個別ページがあるはずの本・BOOKS に無い本の転送ページは落とす
 * sitemap に載っていないことは checkSitemap が見る。
 */
function checkStubs(stubFiles, listIds) {
  for (const f of stubFiles) {
    const at = rel(f);
    const src = fs.readFileSync(f, 'utf8');
    const to = redirectTarget(src);
    const [toPath, frag] = to.split('#');
    if (!toPath.endsWith('/')) { err(at, `転送先に末尾スラッシュが無い: ${to}`); continue; }
    const target = path.join(ROOT, toPath, 'index.html');
    if (!fs.existsSync(target)) { err(at, `転送先のページが無い: ${to}`); continue; }
    const tsrc = fs.readFileSync(target, 'utf8');
    if (isRedirectStub(tsrc)) err(at, `転送先がまた転送ページ（多段の転送）: ${to}`);
    if (frag !== undefined && !new RegExp(`\\sid="${frag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`).test(tsrc)) {
      err(at, `転送先のページに id="${frag}" が無い: ${to}`);
    }
    const canon = [...src.matchAll(/<link rel="canonical" href="([^"]*)">/g)].map(m => m[1]);
    if (canon.length !== 1 || canon[0] !== `${ORIGIN}${toPath}`) {
      err(at, `canonical が転送先の断片なしパスでない（${canon.join(', ') || '無い'} / 期待 ${ORIGIN}${toPath}）`);
    }
    if (/<script\b/i.test(src)) err(at, '転送ページに <script> がある');
    if (/adsbygoogle|googlesyndication|googletagmanager|data-rt-buy|amazon\.co\.jp|amzn\.to|rakuten\.co\.jp/i.test(src)) {
      err(at, '転送ページに広告・解析・アフィリエイトのリンクがある');
    }
    for (const m of src.matchAll(/<meta\b[^>]*>/g)) {
      if (!STUB_META_OK.some(re => re.test(m[0]))) err(at, `転送ページに置かない meta: ${m[0].slice(0, 80)}`);
    }
    const links = [...src.matchAll(/<a\b[^>]*href="([^"]*)"/g)].map(m => m[1].replace(/&amp;/g, '&'));
    if (links.length !== 1 || links[0] !== to) err(at, `本文のリンクが転送先 1 本になっていない（${links.join(', ')}）`);

    /* 意図した転送だけを許す。置いてよいのは、集約した書籍の古い URL と、まとめた学習ガイドの古い URL だけ。
       ほかの場所に転送ページが現れたら、行き先が正しくても落とす（どこからもリンクされない転送の置き忘れを拾う） */
    const book = at.match(/^([a-z]+)\/books\/([^/]+)\/index\.html$/);
    const guide = at.match(/^([a-z]+)\/guides\/basics\/(\d{2})\/index\.html$/);
    if (!book && !guide) { err(at, '転送ページを置いてよい場所ではない（/<科目>/books/<id>/ と /<科目>/guides/basics/<nn>/ だけ）'); continue; }
    if (guide && to !== `/${guide[1]}/guides/basics/#g${guide[2]}`) {
      err(at, `転送先がまとめた学習ガイドの該当の節でない: ${to}（期待 /${guide[1]}/guides/basics/#g${guide[2]}）`);
    }
    if (book) {
      const b = (data[book[1]]?.books || []).find(x => x.id === book[2]);
      if (!b) continue;   // BOOKS に無いディレクトリは checkOrphans が孤児ページとして落とす
      if (hasBookPage(book[1], b)) err(at, '個別ページがあるはずの本が転送ページになっている（node build/generate-books.mjs を流す）');
      else if (to !== bookListAnchor(book[1], b.id)) err(at, `転送先がこの本の一覧の行でない: ${to}（期待 ${bookListAnchor(book[1], b.id)}）`);
      else if (!listIds.get(book[1])?.has(b.id)) err(at, `転送先の一覧に id="${b.id}" の行が無い`);
    }
  }
}

/* ============================================================
   7. 配信データ（画面の JS が読む）
   ============================================================ */

/**
 * 画面の JS は判定を持たず、配信データの「個別ページが無い」印だけを見てリンク先を決める
 * （build/lib/book-page.mjs）。印が判定とずれていると、転送ページへのリンクや、ページのある本を
 * 一覧の行へ送るリンクが画面に出る。4 つの配信データの印を判定と突き合わせ、
 * 配信データの中に転送ページの URL が書かれていないことも見る。
 */
function checkDeliveredData(stubPaths) {
  const truth = new Map();
  for (const s of SUBJECTS) for (const b of data[s.dir].books) truth.set(`${s.dir}/${b.id}`, !hasBookPage(s.dir, b));
  const mismatch = (where, key, flagged) => {
    if (!truth.has(key)) return;
    if (truth.get(key) !== flagged) err(where, `${key}: 個別ページが無い印が判定とずれている（印 ${flagged ? 'あり' : 'なし'}）`);
  };
  const readJson = (r) => {
    const f = path.join(ROOT, r);
    return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
  };

  for (const s of SUBJECTS) {
    const r = `assets/generated/subjects/${s.dir}.books.json`;
    const j = readJson(r);
    if (!j) continue;
    for (const b of j.books || []) mismatch(r, `${s.dir}/${b.id}`, b.noPage === true);
  }
  {
    const r = 'assets/js/book-index.js';
    const f = path.join(ROOT, r);
    if (fs.existsSync(f)) {
      const m = fs.readFileSync(f, 'utf8').match(/window\.RT_BOOK_INDEX = (\{[\s\S]*\});/);
      if (!m) err(r, '索引を読み取れない');
      else {
        const idx = JSON.parse(m[1]);
        for (const row of idx.books) mismatch(r, `${idx.subjects[row[0]][0]}/${row[1]}`, row[6] === 1);
      }
    }
  }
  {
    const r = 'assets/generated/search-facets.json';
    const j = readJson(r);
    if (j) for (const b of j.books) mismatch(r, `${j.subjects[b.s].id}/${b.id}`, b.np === 1);
  }
  {
    const r = 'assets/generated/chat-kb.json';
    const j = readJson(r);
    if (j) for (const row of j.books) mismatch(r, `${j.subjects[row[0]].id}/${row[1]}`, row[12] === 1);
  }

  // 配信データの文字列に転送ページの URL が無いこと
  const walk = (dir, out = []) => {
    if (!fs.existsSync(dir)) return out;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, out);
      else if (e.name.endsWith('.json')) out.push(p);
    }
    return out;
  };
  for (const f of [...walk(path.join(ROOT, 'assets', 'generated')), path.join(ROOT, 'assets', 'js', 'book-index.js')]) {
    if (!fs.existsSync(f)) continue;
    const hit = quotedSitePaths(fs.readFileSync(f, 'utf8')).find(p => stubPaths.has(p));
    if (hit) err(rel(f), `配信データに転送ページの URL がある（行き先を書く）: ${hit}`);
  }
}

/* ============================================================
   実行
   ============================================================ */

const allHtml = htmlFiles();
// 転送ページは通常のページの検査から外し、checkStubs だけを課す
const stubFiles = allHtml.filter(f => isRedirectStub(fs.readFileSync(f, 'utf8')));
const stubSet = new Set(stubFiles);
const files = allHtml.filter(f => !stubSet.has(f));
const stubPaths = new Set(stubFiles.map(f => pagePath(rel(f))));
const listIds = new Map(SUBJECTS.map(s => [s.dir, listPageIds(s.dir)]).filter(([, v]) => v));
const noPage = noPageBooks();
console.log(`HTML ${files.length} 枚（ほかに転送ページ ${stubFiles.length} 枚）・書籍 ${SUBJECTS.reduce((a, s) => a + data[s.dir].books.length, 0)} 冊（うち個別ページの無い本 ${noPage.size} 冊）を検査する`);

checkData();
checkHours();
checkText();
checkHtml(files, stubPaths, listIds);
checkOrphans(files, listIds);
checkSitemap(files);
checkStubs(stubFiles, listIds);
checkDeliveredData(stubPaths);

if (warns.length) {
  console.log(`\n警告 ${warns.length} 件（落とさない）`);
  for (const w of warns.slice(0, 60)) console.log(`  - ${w}`);
  if (warns.length > 60) console.log(`  … ほか ${warns.length - 60} 件`);
}

if (errors.length) {
  console.error(`\nエラー ${errors.length} 件`);
  for (const e of errors.slice(0, 120)) console.error(`  ✗ ${e}`);
  if (errors.length > 120) console.error(`  … ほか ${errors.length - 120} 件`);
  process.exit(1);
}

console.log(`\n検査を通過した（警告 ${warns.length} 件）`);
if (warns.length && !WARN_OK) {
  // 警告だけでは落とさない。書き換えの候補は人が判断する
}
