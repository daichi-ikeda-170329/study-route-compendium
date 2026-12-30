/**
 * 右下の「ルート相談」チャットが答えに使うデータ `assets/generated/chat-kb.json` を作る。
 *
 *   node build/generate-chat-kb.mjs           書き込む
 *   node build/generate-chat-kb.mjs --check   ずれているかだけ見る（書き込まない）
 *
 * ## 何を入れるか
 *
 * チャットは AI ではなく、**このサイトがすでに持っているデータだけ**で答える
 * （assets/js/chat-engine.js）。ここに入れるのは次の 6 つで、どれも正本からの写し。
 *
 *   subjects  科目・志望レベル（tiers）・分野（トラック）の名前と、ルートの並び
 *             （data/subjects/<科目>/routes.json）
 *   books     全科目の参考書の要点: 書名・出版社・段階・難易度・到達目安・想定時間・向いている人
 *             （books.json。あだ名は build/data/aliases.json）
 *   unis      大学ごとの、科目別の志望レベルと URL（universities.json と build/data/university-slugs.json）
 *   articles  解説記事の題名と URL（build/content/articles.mjs）
 *   faq       ポータルの「よくある質問」（index.html の <details>）
 *   stages    段階の名前（科目ごと。おすすめページに段階の見出しがあれば osusume に段階 ID を並べる）
 *   sl        分野キー → 分野名（books の 12 番目は分野名で入っている）
 *
 * books の 13 番目（添字 12）の 1 は「個別ページ（/<科目>/books/<id>/）が無い」印（2026-12-30〜。
 * 判定の正本は build/lib/book-page.mjs）。ページのある本には付けない。チャット側
 * （assets/js/chat-engine.js の bookUrl）はこの印だけを見て、科目の参考書一覧の行へ張る。
 *
 * 本の説明文・強み・注意点と、大学ごとの出題の特徴は大きいので入れない。
 * チャットは要るときだけ assets/generated/subjects/<科目>.{books,unis}.json を読む。
 *
 * **数字や評価をここで作らない。** 正本に無い値は null のまま渡し、チャット側も推測で埋めない。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SUBJECTS, SUB_LABELS } from './lib/extract.mjs';
import { loadSubjectData } from './lib/load-subject-data.mjs';
import { displayName } from './lib/booktitle.mjs';
import { hasBookPage } from './lib/book-page.mjs';
import { trackKeys, trackLabel } from './lib/tracks.mjs';
import { ARTICLES } from './content/articles.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'assets', 'generated', 'chat-kb.json');
const CHECK = process.argv.includes('--check');

const aliases = JSON.parse(fs.readFileSync(path.join(ROOT, 'build/data/aliases.json'), 'utf8')).aliases || {};
const slugs = JSON.parse(fs.readFileSync(path.join(ROOT, 'build/data/university-slugs.json'), 'utf8')).universities;
const slugOf = new Map(slugs.map(u => [u.name, u.slug]));

const data = SUBJECTS.map(s => loadSubjectData(ROOT, s.dir));

/* ---------- 参考書 ---------- */
const books = [];
const bookIdx = SUBJECTS.map(() => new Map());
SUBJECTS.forEach((s, si) => {
  for (const b of data[si].books) {
    bookIdx[si].set(b.id, books.length);
    books.push([
      si, b.id, displayName(b, s.dir), b.pub || '', b.stage || '',
      Number.isFinite(b.diff) ? b.diff : null,
      b.hensachi || null,
      Number.isFinite(b.h) ? b.h : null,
      b.bestFor || '',
      b.year || null,
      (aliases[`${s.dir}:${b.id}`] || []).join(' '),
      b.sub ? (SUB_LABELS[b.sub] || '') : '',
      ...(hasBookPage(s.dir, b) ? [] : [1]),
    ]);
  }
});

/* ---------- ルート ---------- */
const step = (si, x) => {
  const i = bookIdx[si].get(x.id);
  if (i == null) throw new Error(`routes.json が存在しない本を指している — ${SUBJECTS[si].dir}:${x.id}`);
  return [i, x.role || '', Number.isFinite(x.lvl) ? x.lvl : null, x.note || ''];
};
/** para / final は「トラック → 並び」か、全トラック共通の並びのどちらか */
const side = (si, v, track) => {
  if (!v) return [];
  const arr = Array.isArray(v) ? v : (v[track] || []);
  return arr.map(x => step(si, x));
};

const subjects = SUBJECTS.map((s, si) => {
  const d = data[si];
  const tiers = (d.tiers || []).map(t => ({ id: t.id, name: t.name, sub: t.sub || '', goal: t.goal || '', hensachi: t.hensachi || '' }));
  const labels = {};
  const routes = {};
  for (const t of tiers) {
    const node = d.routes[t.id];
    if (!node) continue;
    const r = {};
    const add = (key, seqs, label) => {
      if (!seqs || !(seqs.omni || seqs.quick)) return;
      r[key] = {
        omni: (seqs.omni || []).map(x => step(si, x)),
        quick: (seqs.quick || []).map(x => step(si, x)),
        para: side(si, node.para, key.replace(/^basic:/, '')),
        final: side(si, node.final, key.replace(/^basic:/, '')),
      };
      if (!labels[key]) labels[key] = label;
    };
    for (const k of trackKeys(node)) {
      add(k, node[k], { label: trackLabel(d, k, 'label'), short: trackLabel(d, k, 'short'), lead: trackLabel(d, k, 'lead') || '' });
    }
    /* 理科基礎（文系・共テのみ）。routes.kyote.basic.<分野> にだけある */
    if (node.basic && typeof node.basic === 'object') {
      for (const [k, seqs] of Object.entries(node.basic)) {
        const nm = `${SUB_LABELS[k] || k}基礎`;
        add(`basic:${k}`, seqs, { label: `${nm}（文系・共通テストのみ）`, short: nm, lead: '理科基礎として共通テストだけで使う' });
      }
    }
    if (Object.keys(r).length) routes[t.id] = r;
  }
  const routePages = fs.existsSync(path.join(ROOT, s.dir, 'routes'))
    ? fs.readdirSync(path.join(ROOT, s.dir, 'routes')).filter(n => fs.existsSync(path.join(ROOT, s.dir, 'routes', n, 'index.html')))
    : [];
  /* 科目のおすすめページ（<科目>/osusume/）の段階ごとの見出し。チャットの「〇〇のおすすめ」から飛ばす */
  const osu = path.join(ROOT, s.dir, 'osusume', 'index.html');
  const osusume = fs.existsSync(osu) ? [...fs.readFileSync(osu, 'utf8').matchAll(/id="stage-([a-z]+)"/g)].map(m => m[1]) : [];
  return {
    id: s.dir, ja: s.ja, en: s.en, color: s.color, count: d.books.length, osusume,
    stages: Object.fromEntries(Object.entries(d.stages).map(([k, v]) => [k, v.label])),
    tiers: tiers.filter(t => routes[t.id]),
    labels, routes, routePages,
  };
});

/* ---------- 大学 ---------- */
const uniMap = new Map();
SUBJECTS.forEach((s, si) => {
  for (const u of data[si].unis) {
    if (!u || !u.n) continue;
    let e = uniMap.get(u.n);
    if (!e) {
      e = { n: u.n, a: '', ty: u.ty || '', slug: slugOf.get(u.n) || null, by: {} };
      uniMap.set(u.n, e);
    }
    const al = new Set(`${e.a} ${u.a || ''}`.split(/\s+/).filter(Boolean));
    e.a = [...al].join(' ');
    e.by[si] = [u.t || null, Number.isFinite(u.h) ? u.h : null];
  }
});
const unis = [...uniMap.values()].map(u => [u.n, u.a, u.ty, u.slug, u.by]);

/* ---------- 記事・FAQ ---------- */
const articles = ARTICLES.map(a => [a.title, a.subject ? `/${a.subject}/guides/${a.slug}/` : `/guides/${a.slug}/`, a.subject || '', a.desc || '']);

const portal = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const strip = (h) => h.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const faq = [];
for (const m of portal.matchAll(/<details[^>]*>\s*<summary[^>]*>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)) {
  faq.push([strip(m[1]), strip(m[2])]);
}
if (faq.length < 5) throw new Error(`ポータルのよくある質問を読み取れない（${faq.length} 件）。index.html の <details> の形が変わったら直す`);

const kb = { v: 1, subjects, books, unis, articles, faq, sl: SUB_LABELS };
const json = JSON.stringify(kb);

const cur = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
if (CHECK) {
  if (cur !== json) { console.error('  ✗ assets/generated/chat-kb.json が古い。npm run build を流す'); process.exit(1); }
  console.log('  ✓ assets/generated/chat-kb.json は最新');
} else {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  if (cur !== json) fs.writeFileSync(OUT, json);
  console.log(`  ✓ assets/generated/chat-kb.json（本 ${books.length} 冊 / 大学 ${unis.length} 校 / 記事 ${articles.length} 本 / ${(Buffer.byteLength(json) / 1024).toFixed(1)}KB）`);
}
