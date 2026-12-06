/**
 * 右下の「ルート相談」チャット（assets/js/chat-engine.js と assets/generated/chat-kb.json）。
 *
 * 本物の相談データで、選択式の流れと自由入力の答えを確かめる。
 * チャットは AI ではないので、**答えはすべてデータから引けるものでなければならない**。
 * ここでは「科目トップの診断と同じルートを出すか」「データに無いことを作らないか」を中心に見る。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT } from './helpers.mjs';

const require = createRequire(import.meta.url);
const E = require('../assets/js/chat-engine.js');
const KB_FILE = path.join(ROOT, 'assets/generated/chat-kb.json');
const kb = JSON.parse(fs.readFileSync(KB_FILE, 'utf8'));
kb.ext = {};

/** 画面側（assets/js/chat.js）と同じく、need が返ったらデータを足してもう一度呼ぶ */
function respond(state, input) {
  let r = E.respond(kb, state, input);
  if (r.need) {
    for (const k of r.need) {
      const [kind, s] = k.split(':');
      kb.ext[k] = JSON.parse(fs.readFileSync(path.join(ROOT, `assets/generated/subjects/${s}.${kind}.json`), 'utf8'));
    }
    r = E.respond(kb, state, input);
  }
  assert.ok(!r.need, '必要なデータを足したのに、まだ need が返る');
  return r;
}
function talk(inputs) {
  let st = null, r;
  for (const i of inputs) { r = respond(st, i); st = r.state; }
  return r;
}
const plain = (r) => r.messages.map(m => m.html.replace(/<[^>]+>/g, ' ')).join(' ').replace(/\s+/g, ' ');
const bookIdx = (dir, id) => kb.books.findIndex(b => kb.subjects[b[0]].id === dir && b[1] === id);

test('最初のあいさつで 7 科目とよくある質問を選べる', () => {
  const r = respond(null, null);
  assert.equal(r.state.step, 'subject');
  for (const s of kb.subjects) assert.ok(r.choices.some(c => c.value === `s:${s.id}`), s.id);
  assert.ok(r.choices.some(c => c.value === 'act:faq'));
});

test('選択式で進めると、科目トップの診断と同じルート（飛ばす本・型）を出す', () => {
  const r = talk([null, { choice: 's:english' }, { choice: 'tier:march' }, { choice: 'trk:ri' }, { choice: 'lv:1' }, { choice: 'tm:mid' }]);
  assert.equal(r.state.step, 'done');
  /* routes.json の march.ri.omni から、lvl < 2 の本を飛ばしたもの（subject-english.js の renderQuizResult と同じ） */
  const routes = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/subjects/english/routes.json'), 'utf8'));
  const seq = routes.routes.march.ri.omni.filter(s => !(s.lvl < 2 && s.lvl < 4));
  const item = r.state.summary.at(-1);
  assert.equal(item.first, kb.books[bookIdx('english', seq[0].id)][2]);
  assert.equal(item.books.length, seq.length);
  assert.match(item.head, /王道網羅型/);
  assert.equal(item.url, '/english/routes/march/');
  assert.match(plain(r), /まず最初の 1 冊/);
});

test('型の決め方が科目トップの診断と同じ', () => {
  assert.equal(E.policyOf({ time: 'long', tier: 'kyote', level: 0 }), 'omni');
  assert.equal(E.policyOf({ time: 'short', tier: 'top', level: 2 }), 'quick');
  assert.equal(E.policyOf({ time: 'mid', tier: 'nikkoma', level: 2 }), 'quick');
  assert.equal(E.policyOf({ time: 'mid', tier: 'march', level: 1 }), 'omni');
  assert.equal(E.policyOf({ time: 'mid', tier: 'march', level: 0 }), 'quick');
});

test('ルートのある 5 科目すべて、すべての志望レベル・分野でルートが出る', () => {
  for (const s of kb.subjects.filter(x => x.tiers.length)) {
    for (const t of s.tiers) {
      for (const tr of Object.keys(s.routes[t.id])) {
        for (const lv of [0, 2]) {
          const r = talk([null, { choice: `s:${s.id}` }, { choice: `tier:${t.id}` }, { choice: `trk:${tr}` }, { choice: `lv:${lv}` }, { choice: 'tm:mid' }]);
          assert.equal(r.state.step, 'done', `${s.id}/${t.id}/${tr}/lv${lv}`);
          assert.ok(r.state.summary.at(-1).books.length > 0, `${s.id}/${t.id}/${tr}: 本が 0 冊`);
        }
      }
    }
  }
});

test('ルートを持たない科目（情報・小論文）は、段階ごとの本を挙げる', () => {
  const r = talk([null, { choice: 's:joho' }]);
  assert.match(plain(r), /志望レベル別のルートを用意していません/);
  assert.ok(r.messages[0].html.includes('/joho/books/'));
});

test('大学名を入れると、その大学の科目別レベルでルートへ進む', () => {
  const r = talk([null, { text: '明治大学の英語' }]);
  assert.match(plain(r), /明治大学/);
  assert.equal(r.state.s, 'english');
  assert.equal(r.state.tier, 'march');
  assert.equal(r.state.step, 'track');
  assert.ok(r.messages[0].html.includes('/univ/'));
});

test('略称でも大学を引ける（阪大 → 大阪大学）', () => {
  const r = talk([null, { text: '阪大' }]);
  assert.match(plain(r), /大阪大学/);
});

test('書名のあだ名で本を引ける（ネクステ）', () => {
  const r = talk([null, { text: 'ネクステ' }]);
  assert.match(plain(r), /Next Stage/);
  assert.match(r.messages[0].html, /\/english\/books\//);
});

test('「A と B どっち」で 2 冊を並べ、比較ページへの URL を出す', () => {
  const r = talk([null, { text: 'ネクステとスクランブルどっちがいい？' }]);
  const h = r.messages[0].html;
  assert.match(h, /<table>/);
  assert.match(plain(r), /Next Stage/);
  assert.match(plain(r), /スクランブル/);
  assert.match(h, /\/compare\/\?a=english%3A[^&]+&amp;b=english%3A/);
});

test('本の強みと注意点は、科目の配信データから読む（need → 再呼び出し）', () => {
  const i = bookIdx('english', 'target1200');
  kb.ext = {};
  const first = E.respond(kb, null, { choice: `pros:${i}` });
  assert.deepEqual(first.need, ['books:english']);
  const r = respond(null, { choice: `pros:${i}` });
  const src = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/subjects/english/books.json'), 'utf8'));
  const b = (src.books || src).find(x => x.id === 'target1200');
  for (const p of b.pros) assert.ok(plain(r).includes(p), p);
});

test('よくある質問はポータルの文面をそのまま返す', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const r = talk([null, { text: '参考書は何冊買えばいい？' }]);
  assert.match(plain(r), /2〜3冊/);
  assert.ok(html.includes('2〜3冊'));
  assert.ok(kb.faq.length >= 5);
});

test('分からない入力には分からないと答え、検索ページへの URL を出す（作り話をしない）', () => {
  const r = talk([null, { text: 'ポケモンの攻略' }]);
  assert.match(plain(r), /見つけられませんでした/);
  assert.match(r.messages[0].html, /\/search\/\?q=/);
});

test('まとめは複数の科目をまとめ、コピー・LINE 用の文面に絶対 URL を入れる', () => {
  let st = null;
  for (const inp of [null, { choice: 's:english' }, { choice: 'tier:march' }, { choice: 'trk:ri' }, { choice: 'lv:1' }, { choice: 'tm:mid' },
    { choice: 'act:subjects' }, { choice: 's:math' }, { choice: 'tier:march' }, { choice: 'trk:bun' }, { choice: 'lv:0' }, { choice: 'tm:short' },
    { choice: 'act:summary' }]) {
    st = respond(st, inp).state;
  }
  const r = respond(st, { choice: 'act:summary' });
  const sum = r.messages.find(m => m.summary).summary;
  assert.match(sum, /英語・MARCH/);
  assert.match(sum, /数学・MARCH/);
  assert.match(sum, /https:\/\/route-taizen\.com\/english\/routes\/march\//);
  assert.match(sum, /https:\/\/route-taizen\.com\/math\/routes\/march\//);
});

test('利用者の入力は HTML として出さない', () => {
  const r = talk([null, { text: '<img src=x onerror=alert(1)>' }]);
  for (const m of r.messages) assert.ok(!/<img/i.test(m.html), m.html);
});

test('state は JSON にでき、往復しても同じ答えになる（sessionStorage に入れるため）', () => {
  const a = talk([null, { choice: 's:english' }, { choice: 'tier:march' }]);
  const st = JSON.parse(JSON.stringify(a.state));
  const r1 = respond(a.state, { choice: 'trk:bun' });
  const r2 = respond(st, { choice: 'trk:bun' });
  assert.deepEqual(r1.messages, r2.messages);
});

test('相談データは最新で、上限（600KB）を超えていない', () => {
  const n = fs.statSync(KB_FILE).size;
  assert.ok(n < 600_000, `chat-kb.json が ${n.toLocaleString()} バイト。本の説明文などは入れず、要るときに科目の配信データから読む`);
  assert.equal(kb.books.length, kb.subjects.reduce((a, s) => a + s.count, 0));
});

test('すべての HTML ページが相談チャットを読み込む', () => {
  const skip = new Set(['node_modules', 'dist', '.git', 'private', 'test', 'e2e', 'build', 'docs', 'data', 'assets']);
  const miss = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (skip.has(e.name) || e.name.startsWith('.')) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.html')) {
        const h = fs.readFileSync(p, 'utf8');
        if (/<html/i.test(h) && !h.includes('/assets/js/chat.js')) miss.push(path.relative(ROOT, p));
      }
    }
  };
  walk(ROOT);
  assert.deepEqual(miss.slice(0, 20), [], `${miss.length} ページで chat.js が無い`);
});
