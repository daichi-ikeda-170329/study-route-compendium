/**
 * サイトのアイコンから派生する画像を作る（手で流す。npm run build には入れていない）。
 *
 *   node build/gen-icons.mjs
 *
 * 作るもの
 *   favicon.ico            favicon.svg を 16・32・48px にして 1 本にまとめる。
 *                          検索結果・ブックマーク・一部のブラウザは /favicon.ico を直接取りに行く。
 *                          2026-12-06 まで置いておらず 404 だったため、端末に残った古い
 *                          アイコン（黒地に黄色）が差し替わらないことがあった
 *   assets/x-icon.svg/png  X のプロフィール画像（400×400。円形に切り抜かれる）
 *   assets/x-header.svg/png X のヘッダー画像（1500×500）。冊数はデータから入れる
 *
 * X の 2 枚はサイトからは参照しない（build/build-public.mjs の ASSET_SKIP）。
 * **X への反映は運営者が手で行う**（X の設定画面でアップロードする）。
 *
 * アイコンの意匠を変えたら、build/lib/parts.mjs の ICON_VERSION を上げる
 * （URL を変えないと、端末やブラウザが古いアイコンを持ち続ける）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import { SUBJECTS } from './lib/extract.mjs';
import { loadSubjectData } from './lib/load-subject-data.mjs';
import { ensureFonts, SANS } from './ogp/fonts.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NAVY = '#1C2E55';
const SKY = '#9DB7E8';
const INK = '#1C2433';

const fonts = await ensureFonts();
const render = (svg, width) => new Resvg(svg, {
  fitTo: { mode: 'width', value: width },
  font: { loadSystemFonts: false, fontFiles: fonts, defaultFontFamily: SANS },
}).render().asPng();

/* ---------- favicon.ico ---------- */
const fav = fs.readFileSync(path.join(ROOT, 'favicon.svg'), 'utf8');
const sizes = [16, 32, 48];
const pngs = sizes.map(s => render(fav, s));
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
let off = head.length;
sizes.forEach((s, i) => {
  const e = 6 + 16 * i;
  head.writeUInt8(s, e); head.writeUInt8(s, e + 1); head.writeUInt8(0, e + 2); head.writeUInt8(0, e + 3);
  head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
  head.writeUInt32LE(pngs[i].length, e + 8); head.writeUInt32LE(off, e + 12);
  off += pngs[i].length;
});
fs.writeFileSync(path.join(ROOT, 'favicon.ico'), Buffer.concat([head, ...pngs]));
console.log('  ✓ favicon.ico（16・32・48px）');

/* ---------- 道のりのマーク（favicon.svg と同じ形） ---------- */
/** 64 の格子で描いた favicon.svg のマークを、(x, y) を左上に大きさ size で置く */
function mark(x, y, size, line = '#FFFFFF') {
  const k = size / 64;
  const p = (a, b) => `${(x + a * k).toFixed(1)} ${(y + b * k).toFixed(1)}`;
  return `<path d="M${p(16, 47)} L${p(28, 35)} L${p(36, 41)} L${p(48, 22)}" fill="none" stroke="${line}" stroke-width="${(5.5 * k).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="${(x + 16 * k).toFixed(1)}" cy="${(y + 47 * k).toFixed(1)}" r="${(4.5 * k).toFixed(1)}" fill="${line}"/>
  <circle cx="${(x + 48 * k).toFixed(1)}" cy="${(y + 20 * k).toFixed(1)}" r="${(7 * k).toFixed(1)}" fill="${SKY}"/>`;
}

/* ---------- X のプロフィール画像 ---------- */
const xIcon = `<!--
  X のプロフィール画像（400×400）。build/gen-icons.mjs が作る。手で編集しない。
  サイトのアイコン（favicon.svg）と同じ紺地に道のりのマーク。X は円形に切り抜くので、
  マークは半径 150 の円の内側に収める。
-->
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" width="400" height="400">
  <rect width="400" height="400" fill="${NAVY}"/>
  ${mark(56, 64, 288)}
</svg>
`;
fs.writeFileSync(path.join(ROOT, 'assets/x-icon.svg'), xIcon);
fs.writeFileSync(path.join(ROOT, 'assets/x-icon.png'), render(xIcon, 400));
console.log('  ✓ assets/x-icon.svg / .png');

/* ---------- X のヘッダー画像 ---------- */
const total = SUBJECTS.reduce((a, s) => a + loadSubjectData(ROOT, s.dir).books.length, 0);
const chips = SUBJECTS.map((s, i) => {
  const w = s.ja.length * 26 + 36;
  return { s, w };
});
let cx = 452;
const chipSvg = chips.map(({ s, w }) => {
  const g = `<rect x="${cx}" y="352" width="${w}" height="44" rx="6" fill="#FFFFFF" stroke="#DCDFE6"/>
    <text x="${cx + w / 2}" y="382" text-anchor="middle" font-size="22" font-weight="500" fill="${INK}">${s.ja}</text>`;
  cx += w + 12;
  return g;
}).join('\n    ');
const xHeader = `<!--
  X のヘッダー画像（1500×500）。build/gen-icons.mjs が作る。手で編集しない。冊数はデータから入れる。
  サイトの OGP（assets/ogp.png）と同じ版面。左下（x 0〜310）はプロフィール画像が重なるので空け、
  文字は x 452〜1150 に収める（端末によって左右が切れるため）。マークはプロフィール画像が
  すぐ左下に出るので、ここには置かない（同じマークが 2 つ並ぶ）。
-->
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1500 500" width="1500" height="500" font-family="${SANS}">
  <rect width="1500" height="500" fill="#FFFFFF"/>
  <rect width="1500" height="12" fill="${NAVY}"/>
  <text x="452" y="122" font-size="24" font-weight="700" fill="${INK}" letter-spacing="3">ROUTE TAIZEN　—　大学受験 参考書ルート &amp; 図鑑</text>
  <text x="446" y="226" font-size="92" font-weight="900" fill="${INK}" letter-spacing="6">ルート大全</text>
  <text x="452" y="298" font-size="30" font-weight="500" fill="#3D4657">参考書<tspan font-weight="900" fill="${INK}">${total.toLocaleString('en-US')}冊</tspan>を図鑑化・ルート化</text>
    ${chipSvg}
  <text x="452" y="452" font-size="20" font-weight="500" fill="#6B7280" letter-spacing="2">ROUTE-TAIZEN.COM　登録不要・完全無料</text>
</svg>
`;
fs.writeFileSync(path.join(ROOT, 'assets/x-header.svg'), xHeader);
fs.writeFileSync(path.join(ROOT, 'assets/x-header.png'), render(xHeader, 1500));
console.log(`  ✓ assets/x-header.svg / .png（${total.toLocaleString('en-US')}冊）`);
