/**
 * 大学別ページ（/univ/<slug>/。build/generate-universities.mjs）に、160 枚で同じ文が並ばないことの検査。
 *
 * 2026-12-30、AdSense の「有用性の低いコンテンツ」への対応として、入試区分の一般論・英数の注記・
 * 「課されます。」だけの行・各科目の「進める順番ではないので…」・対策の要点の定型文・医学科の一般論などを外し、
 * 要るものだけを 1 ページ 1 回の短い文にした（経緯は generate-universities.mjs の「160 枚に同じ文を置かない」）。
 * ここでは生成済みの univ/*\/index.html を走査して、戻っていないことを確かめる。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './helpers.mjs';

const { loadSubjectData } = await import('../build/lib/load-subject-data.mjs');
const { FEATURES } = await import('../build/lib/uni-picks.mjs');
const { bookHref } = await import('../build/lib/book-page.mjs');

const ledger = JSON.parse(fs.readFileSync(path.join(ROOT, 'build/data/university-slugs.json'), 'utf8')).universities;
const pages = ledger.map(u => ({
  ...u,
  html: fs.readFileSync(path.join(ROOT, 'univ', u.slug, 'index.html'), 'utf8')
    .replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, ''),
}));
const text = (s) => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

/** 外した定型文（どれか 1 つでも戻れば落とす）。語の一部で探す */
const REMOVED = [
  '共通テストと個別試験（二次）の二段構え',
  '共通テストと個別試験の二段構え',
  '同じ大学でも入試方式によって問題そのものが変わります',
  'ここでは可否を出していません',
  '「ここで問われる力」は出題説明に出てくる要素だけ',
  'ここで問われる力と、その対策',
  '進める順番ではないので、順番は',
  '上に挙げた出題の特徴と噛み合うものを',
  '合格に必要な得点率が大きく上がります',
  '面接・小論文の有無と配点、共通テストの必要科目は年度によって変わります',
  'ルートの最後は過去問です',
  '志望学部と年度を確かめてから選んでください',
  'として扱っている他の大学です',
  '入試がどういう形で行われるかを押さえておきます',
  '公表されている情報から特定できていません',
];

test('大学別ページに、外した定型文が 1 つも無い', () => {
  const bad = [];
  for (const p of pages) for (const w of REMOVED) if (p.html.includes(w)) bad.push(`${p.slug}: ${w}`);
  assert.deepEqual(bad, [], '定型文が戻っている（node build/generate-universities.mjs を流したか、定型文を足していないか）');
});

test('対策の要点の説明文（uni-picks.mjs の tip）を大学別ページに出さない', () => {
  const tips = Object.values(FEATURES).flat().map(f => f.tip.split('。')[0]).filter(t => t.length >= 12);
  assert.ok(tips.length > 20, 'tip が取れていない');
  const bad = [];
  for (const p of pages) for (const t of tips) if (p.html.includes(t)) bad.push(`${p.slug}: ${t}`);
  assert.deepEqual(bad.slice(0, 10), []);
});

test('半数以上の大学に同じ文で出る地の文は、決めた短い文だけ（新しい定型文を増やさない）', () => {
  /* 1 ページ 1 回だけ置くと決めた文。これ以外の文が 80 枚以上に同じ形で出たら落とす。
     事実の行（<dd>）・出典（usource）・ルートへのリンク（usec__more）・購入ボタンは見ない。
     出題される分野や共通テストの科目数のような事実は、同じ値の大学では同じ文になるため */
  const ALLOWED = new Set([
    '学部・方式で配点が変わるため、科目間の相対的な目安です（データの作り方）。',
    '各科目のおすすめの参考書は、志望レベルのルートの本を、出題の特徴に当てはまった数とルート上の位置の順に並べたもので、進める順番ではありません。',
    '年度・学部・入試方式で冊子が分かれることがあるため、特定の 1 冊は指定していません。',
    '大学・学部・入試方式によって必要科目は異なるため、出願時は公式の募集要項を確認してください。',
    '今の実力から組み直すなら、各科目の 3 分診断を使ってください。',
    '小論文の対策は小論文ルート大全にまとめています。',   // 医学科の節（医学科のある大学だけ）
  ]);
  const seen = new Map();
  for (const p of pages) {
    const main = (p.html.match(/<main[\s\S]*?<\/main>/) || [''])[0];
    const mine = new Set();
    for (const m of main.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/g)) {
      if (/class="(?:usource|usec__more|page-updated)"/.test(m[1])) continue;
      for (const s of text(m[2]).split(/(?<=。)/).map(x => x.trim()).filter(x => x.length >= 20)) mine.add(s);
    }
    for (const s of mine) seen.set(s, (seen.get(s) || 0) + 1);
  }
  const half = Math.floor(pages.length / 2);
  const common = [...seen].filter(([s, n]) => n >= half && !ALLOWED.has(s)).map(([s, n]) => `${n} 枚: ${s}`);
  assert.deepEqual(common, [], '半数以上の大学に同じ文が出ている。外すか、1 ページ 1 回の短い文にして ALLOWED に足す');
  for (const s of ALLOWED) {
    for (const p of pages) {
      const n = text(p.html).split(s).length - 1;
      assert.ok(n <= 1, `${p.slug}: 「${s.slice(0, 20)}…」が ${n} 回出ている`);
    }
  }
});

const rowOf = (p, name) => {
  const m = p.html.match(new RegExp(`<dt>個別試験（二次）の${name}</dt><dd>([^<]*)<a class="unote__go"`));
  assert.ok(m, `${p.slug}: 個別試験（二次）の${name}の行が無い`);
  return m[1];
};

test('個別試験（二次）の行は「課されます。」だけにせず、大学全体の代表値から言い切らない', () => {
  for (const p of pages) {
    for (const name of ['国語', '理科', '社会']) {
      const s = rowOf(p, name);
      assert.notEqual(s, '課されます。', `${p.slug}: ${name}`);
      assert.doesNotMatch(s, /理系学部では課されません/, `${p.slug}: ${name}`);
    }
    /* 理科の科目数は学部で違う（医学科だけ 2 科目など）。1 つの値で書かない */
    assert.doesNotMatch(rowOf(p, '理科'), /\d科目/, `${p.slug}: 理科`);
  }
});

test('個別試験（二次）の行が、同じページの学部別の表と矛盾しない（表にある科目を「課されません」と書かない）', () => {
  const words = { 国語: /国語/, 理科: /理科|物理|化学|生物/, 社会: /地歴|公民|日本史|世界史/ };
  const sources = JSON.parse(fs.readFileSync(path.join(ROOT, 'build/data/university-sources.json'), 'utf8')).universities;
  const bad = [];
  for (const p of pages) {
    for (const f of sources[p.slug]?.faculties || []) {
      if (/共通テスト利用/.test(f.method || '')) continue;
      const second = String(f.subjects || '').split('／').filter(s => !s.trim().startsWith('共通テスト')).join('／');
      for (const [name, re] of Object.entries(words)) {
        if (re.test(second) && rowOf(p, name) === '課されません。') bad.push(`${p.slug} ${f.name}: ${name}`);
      }
    }
  }
  assert.deepEqual(bad, []);
});

test('科目の節の「対策の要点」は、当たった特徴の名前だけを並べる', () => {
  const html = pages.find(p => p.slug === 'waseda').html;
  const en = html.slice(html.indexOf('id="sub-english"'), html.indexOf('id="sub-japanese"'));
  const m = en.match(/<dt>対策の要点<\/dt><dd>([^<]+)<\/dd>/);
  assert.ok(m, '早稲田の英語に「対策の要点」の行が無い');
  const keys = new Set(FEATURES.english.map(f => f.key));
  for (const k of m[1].split('、')) assert.ok(keys.has(k), `特徴の名前でないものが入っている: ${k}`);
});

test('大学別ページから書籍へのリンクは bookHref と同じ行き先（個別ページをやめた本へ /books/<id>/ を張らない）', () => {
  const data = {};
  const bad = [];
  let n = 0;
  for (const p of pages) {
    for (const m of p.html.matchAll(/href="\/([a-z]+)\/books\/(?:#([^"]+)|([^"/#]+)\/)"/g)) {
      const dir = m[1], id = m[2] || m[3];
      data[dir] ||= loadSubjectData(ROOT, dir);
      const b = data[dir].books.find(x => x.id === id);
      if (!b) { bad.push(`${p.slug}: 収録に無い本 ${dir}/${id}`); continue; }
      n++;
      const want = bookHref(dir, b);
      const got = m[2] ? `/${dir}/books/#${id}` : `/${dir}/books/${id}/`;
      if (got !== want) bad.push(`${p.slug}: ${got}（bookHref は ${want}）`);
    }
  }
  assert.ok(n > 1000, `書籍へのリンクが少なすぎる（${n}）`);
  assert.deepEqual(bad.slice(0, 10), []);
});
