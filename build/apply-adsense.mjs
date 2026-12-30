/**
 * Google AdSense の ID を、サイト全体へ一度に反映する。
 *
 *   node build/apply-adsense.mjs ca-pub-1234567890123456     # 有効にする
 *   node build/apply-adsense.mjs ca-pub-… --verify-only      # 所有権の確認だけ（承認前）
 *   node build/apply-adsense.mjs ca-pub-… --in-article=1234567890 --bottom=9876543210
 *   node build/apply-adsense.mjs --off                       # 取り消す
 *   node build/apply-adsense.mjs --check                     # いまの状態を見る（PR バーがずれていれば終了コード 1）
 *   node build/apply-adsense.mjs --sync                      # 手書き HTML の PR バーだけを ads.mjs に合わせる
 *   node build/apply-adsense.mjs --sync --check              # PR バーがずれているかだけ見る（npm run check:generated が使う）
 *
 * ID の置き場が 3 種類あるため（生成側の定数・手書き HTML の <head>・手書き HTML の
 * CONFIG）、手で書き換えると必ずどれかが取り残される。書き換えはこの 1 本に集約する。
 *
 * 手書き HTML の PR バーの AdSense の一文は、**広告を配信しているあいだだけ**入れる
 * （ads.mjs の ADSENSE_LIVE。所有権の確認だけのあいだは入れない）。文言は生成ページと
 * 同じ adsensePrSentence() から作る。`--sync` は build/all.mjs の手順に入っているので、
 * ads.mjs を手で直した場合も npm run build で PR バーがそろう。
 *
 * 実行後は生成ページを流し直すこと（このスクリプトは生成物に触らない）。
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { ADSENSE_LIVE, syncPrBar } from './lib/ads.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** ID を書き込む手書き HTML。科目の CONFIG は data/subjects/ にある。 */
const HTML = [
  { file: 'index.html',          config: true },
  { file: 'english/index.html',  config: true },
  { file: 'japanese/index.html', config: true },
  { file: 'math/index.html',     config: true },
  { file: 'science/index.html',  config: true },
  { file: 'social/index.html',   config: true },
  { file: 'joho/index.html',     config: true },
  { file: 'shoron/index.html',   config: true },
  { file: '404.html',            config: false },
];

const ADS_MJS = 'build/lib/ads.mjs';
const ADS_TXT = 'ads.txt';
const GA_MARK = '<!-- Google アナリティクス 4 -->';
/** <head> に静的に置くローダー。審査時のクローラーが HTML から直接探すため JS で作らない */
const loaderBlock = (id, verifyOnly) =>
  `<!-- Google AdSense -->\n<meta name="google-adsense-account" content="${id}">\n`
  + (verifyOnly ? '' : `<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${id}" crossorigin="anonymous"></script>\n`);
const LOADER_RE = /<!-- Google AdSense -->\n(?:<meta name="google-adsense-account" content="[^"]*">\n)?(?:<script async src="https:\/\/pagead2\.googlesyndication\.com\/pagead\/js\/adsbygoogle\.js\?client=[^"]*" crossorigin="anonymous"><\/script>\n)?/g;

const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const write = (f, s) => fs.writeFileSync(path.join(ROOT, f), s);
const configFile = h => h.file.includes('/') ? `data/subjects/${h.file.split('/')[0]}/config.json` : null;

/* ---------- 引数 ---------- */
const args = process.argv.slice(2);
const opt = k => (args.find(a => a.startsWith(`--${k}=`)) || '').split('=')[1] || '';
const off = args.includes('--off');
const verifyOnly = args.includes('--verify-only');
const check = args.includes('--check');
const sync = args.includes('--sync');
const id = args.find(a => a.startsWith('ca-pub-')) || '';

if (!off && !check && !sync && !id) {
  console.error('使い方: node build/apply-adsense.mjs <ca-pub-…> [--in-article=…] [--bottom=…] | --off | --check | --sync [--check]');
  process.exit(1);
}
if (sync && (off || id)) {
  console.error('--sync は ID の変更と同時に使わない（ID を変えるときは PR バーも一緒に書き換わる）。');
  process.exit(1);
}

/** PR バーが ads.mjs の配信状態とずれている手書き HTML */
const prBarDrift = () => HTML.filter(h => { const s = read(h.file); return syncPrBar(s, ADSENSE_LIVE) !== s; }).map(h => h.file);

/* ---------- 手書き HTML の PR バーだけをそろえる（build/all.mjs から呼ぶ） ---------- */
if (sync) {
  const drifted = prBarDrift();
  const state = ADSENSE_LIVE ? '配信中（AdSense の一文あり）' : '配信していない（AdSense の一文なし）';
  if (check) {
    if (drifted.length) {
      console.error(`手書き HTML の PR バーが ads.mjs の状態（${state}）とずれている: ${drifted.join(', ')}`);
      console.error('node build/apply-adsense.mjs --sync を流す');
      process.exit(1);
    }
    console.log(`手書き HTML の PR バーは最新（${state}）`);
    process.exit(0);
  }
  for (const f of drifted) write(f, syncPrBar(read(f), ADSENSE_LIVE));
  console.log(`手書き HTML の PR バーをそろえた（${state}。書き換え ${drifted.length} / 対象 ${HTML.length} ファイル）`);
  process.exit(0);
}
if (id && !/^ca-pub-\d{16}$/.test(id)) {
  console.error(`ID の形式が違う: ${id}\nAdSense の「アカウント情報」に出る ca-pub- + 数字 16 桁をそのまま渡す。`);
  process.exit(1);
}
for (const [k, v] of [['in-article', opt('in-article')], ['bottom', opt('bottom')]]) {
  if (v && !/^\d{6,}$/.test(v)) {
    console.error(`--${k} の形式が違う: ${v}\n広告ユニットのスロット ID（数字のみ）を渡す。`);
    process.exit(1);
  }
}

/* ---------- 現状の確認 ---------- */
if (check) {
  const cur = (read(ADS_MJS).match(/ADSENSE_CLIENT = '([^']*)'/) || [, ''])[1];
  const serving = /ADSENSE_SERVING = true/.test(read(ADS_MJS));
  const slots = read(ADS_MJS).match(/inArticle: '([^']*)',[\s\S]*?bottom: '([^']*)'/) || [, '', ''];
  console.log(`ads.mjs の ADSENSE_CLIENT : ${cur || '(未設定)'}`);
  console.log(`  広告スクリプトの配信    : ${serving ? '有効' : '無効（所有権の確認のみ）'}`);
  console.log(`  広告ユニット inArticle  : ${slots[1] || '(未設定 — 自動広告のみ)'}`);
  console.log(`  広告ユニット bottom     : ${slots[2] || '(未設定 — 自動広告のみ)'}`);
  for (const h of HTML) {
    const s = read(h.file);
    const head = (s.match(/adsbygoogle\.js\?client=([^"]*)/) || [, ''])[1];
    const meta = (s.match(/name="google-adsense-account" content="([^"]*)"/) || [, ''])[1];
    const dataFile = configFile(h);
    const conf = !h.config ? '—' : dataFile
      ? JSON.parse(read(dataFile)).config.adsenseId
      : (s.match(/adsenseId:\s*"([^"]*)"/) || [, ''])[1];
    console.log(`${h.file.padEnd(20)} script: ${head ? '有効' : '無し'} meta: ${meta ? '有り' : '無し'} CONFIG: ${conf || '(空)'}`);
  }
  console.log(`${ADS_TXT.padEnd(20)} ${fs.existsSync(path.join(ROOT, ADS_TXT)) ? read(ADS_TXT).trim() : '(なし)'}`);
  const drifted = prBarDrift();
  console.log(`PR バーの AdSense の一文  : ${ADSENSE_LIVE ? '配信中なので入れる' : '配信していないので入れない'}`
    + ` — ${drifted.length ? `ずれている（${drifted.join(', ')}。node build/apply-adsense.mjs --sync を流す）` : '全ファイル最新'}`);
  process.exit(drifted.length ? 1 : 0);
}

/* ---------- 反映 ---------- */
const changed = [];

let ads = read(ADS_MJS);
ads = ads.replace(/ADSENSE_CLIENT = '[^']*'/, `ADSENSE_CLIENT = '${off ? '' : id}'`);
ads = ads.replace(/ADSENSE_SERVING = (?:true|false)/, `ADSENSE_SERVING = ${!off && !verifyOnly}`);
if (off) {
  ads = ads.replace(/inArticle: '[^']*'/, `inArticle: ''`).replace(/bottom: '[^']*'/, `bottom: ''`);
} else {
  if (opt('in-article')) ads = ads.replace(/inArticle: '[^']*'/, `inArticle: '${opt('in-article')}'`);
  if (opt('bottom')) ads = ads.replace(/bottom: '[^']*'/, `bottom: '${opt('bottom')}'`);
}
write(ADS_MJS, ads);
changed.push(ADS_MJS);

for (const h of HTML) {
  let s = read(h.file);
  s = s.replace(LOADER_RE, '');                       // 既存のローダーを必ず落としてから入れ直す
  if (!off) {
    if (!s.includes(GA_MARK)) {
      console.error(`${h.file} に ${GA_MARK} が無い。挿入位置が見つからないので中断する。`);
      process.exit(1);
    }
    s = s.replace(GA_MARK, loaderBlock(id, verifyOnly) + GA_MARK);
  }
  if (h.config) s = s.replace(/adsenseId:(\s*)"[^"]*"/, `adsenseId:$1"${off ? '' : id}"`);
  const dataFile = configFile(h);
  if (dataFile) {
    const source = read(dataFile);
    const next = source.replace(/"adsenseId":(\s*)"[^"]*"/, `"adsenseId":$1"${off ? '' : id}"`);
    if (next !== source) { write(dataFile, next); changed.push(dataFile); }
  }
  // PR バーの AdSense の一文は配信するときだけ入れる（--verify-only・--off では外す）
  s = syncPrBar(s, !off && !verifyOnly);
  write(h.file, s);
  changed.push(h.file);
}

const adsTxtPath = path.join(ROOT, ADS_TXT);
if (off) {
  if (fs.existsSync(adsTxtPath)) { fs.unlinkSync(adsTxtPath); changed.push(`${ADS_TXT} (削除)`); }
} else {
  // AdSense の直販枠を宣言する 1 行。f08c47fec0942fa0 は Google 共通の認証 ID
  write(ADS_TXT, `google.com, ${id.replace(/^ca-/, '')}, DIRECT, f08c47fec0942fa0\n`);
  changed.push(ADS_TXT);
}

console.log(off ? 'AdSense の設定を取り消した。' : `AdSense を${verifyOnly ? '所有権の確認のみ' : '広告配信'}に設定した。`);
console.log(changed.map(f => `  - ${f}`).join('\n'));
console.log(`
次にやること:
  1) 生成ページを作り直す
     npm run build
  2) npm run check:data && npm test && npm run check:site && npm run check:counts
  3) 今回の変更だけをコミットし、通常の push で GitHub Pages へ反映する
  4) node build/apply-adsense.mjs --check で全箇所に入ったか確認`);
