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
import { isRedirectStub } from '../build/lib/redirect-stub.mjs';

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

test('大学名を入れると、その大学の科目別レベルでルートへ進む（私立なら英語は私立個別型）', () => {
  const r = talk([null, { text: '明治大学の英語' }]);
  assert.match(plain(r), /明治大学/);
  assert.equal(r.state.s, 'english');
  assert.equal(r.state.tier, 'march');
  assert.equal(r.state.track, 'ri');
  assert.equal(r.state.step, 'level');
  assert.match(plain(r), /私立なので/);
  assert.ok(r.messages[0].html.includes('/univ/'));
  const k = talk([null, { text: '阪大の英語' }]);
  assert.equal(k.state.track, 'bun');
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
  assert.match(r.messages[0].html, /\/search\/#q=/);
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
        // 転送だけのページ（build/lib/redirect-stub.mjs）は <script> を置かない決まり。読み込まなくてよい
        if (isRedirectStub(h)) continue;
        if (/<html/i.test(h) && !h.includes('/assets/js/chat.js')) miss.push(path.relative(ROOT, p));
      }
    }
  };
  walk(ROOT);
  assert.deepEqual(miss.slice(0, 20), [], `${miss.length} ページで chat.js が無い`);
});

/* ---------- 自由入力の読み取り（2026-12 の作り込み） ---------- */

test('1 文から大学・科目・偏差値・残り時間を読み取り、聞かずにルートまで出す', () => {
  const r = talk([null, { text: '明治の英語、偏差値50、高3の夏' }]);
  assert.equal(r.state.step, 'done');
  assert.equal(r.state.level, 1);
  assert.equal(r.state.time, 'mid');
  assert.match(plain(r), /入力から読み取った条件/);
  assert.match(plain(r), /偏差値 50/);
  assert.ok(r.choices.some(c => c.value === 'act:relv'), '学力を変えるボタン');
  assert.ok(r.choices.some(c => c.value === 'act:retm'), '残り時間を変えるボタン');
});

test('readText: 偏差値・学年・月数・1 日の時間を読む（全角・漢数字も）', () => {
  assert.equal(E.readText('偏差値45です').level, 0);
  assert.equal(E.readText('偏差値５８').level, 1);
  assert.equal(E.readText('偏差値60を目指す').target, 60);
  assert.equal(E.readText('偏差値60を目指す').level, undefined);
  assert.equal(E.readText('高2です').time, 'long');
  assert.equal(E.readText('あと三か月').months, 3);
  assert.equal(E.readText('あと3ヶ月').time, 'short');
  assert.equal(E.readText('残り8か月').time, 'mid');
  assert.equal(E.readText('1日3時間').daily, 3);
  assert.equal(E.readText('浪人生').time, 'mid');
  assert.equal(E.readText('理系です').tracks.math, 'ri');
});

test('ルートを出したあと「1日3時間で間に合う？」に、合計時間を割った数字で答える', () => {
  const r = talk([null, { text: '明治の英語、偏差値50、高3の夏' }, { text: '1日3時間で間に合う？' }]);
  const h = r.state.summary.at(-1).hours;
  assert.match(plain(r), new RegExp(`約${h}時間`));
  assert.match(plain(r), new RegExp(`約 ${Math.ceil(h / 3)} 日`));
  assert.match(plain(r), /1 周分の目安/);
});

test('ルートを出したあと「時間がない」で、時短・精選型に出し直す', () => {
  const r = talk([null, { text: '明治の英語、偏差値50、高3の夏' }, { text: '時間がない' }]);
  assert.equal(r.state.time, 'short');
  assert.match(plain(r), /時短・精選型/);
});

test('選択式の途中で文字で答えても進む（学力の段階で「高2」→ 時間を覚えて学力を聞き直す）', () => {
  const r = talk([null, { choice: 's:social' }, { choice: 'tier:march' }, { choice: 'trk:nihonshi' }, { text: '高2' }]);
  assert.equal(r.state.time, 'long');
  assert.equal(r.state.step, 'level');
  const r2 = respond(r.state, { text: '基礎から' });
  assert.equal(r2.state.step, 'done');
  assert.equal(r2.state.level, 0);
});

test('段階のおすすめ: 「日本史の一問一答」はその段階の本だけを、ルートでよく使う順に並べる', () => {
  const r = talk([null, { text: '日本史の一問一答おすすめ' }]);
  const h = r.messages.map(m => m.html).join('');
  const ids = [...h.matchAll(/\/social\/books\/#?([a-z0-9_-]+)/g)].map(m => m[1]);
  assert.ok(ids.length >= 3);
  const src = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/subjects/social/books.json'), 'utf8'));
  const list = src.books || src;
  for (const id of ids) {
    const b = list.find(x => x.id === id);
    assert.equal(b.stage, 'know', id);
    assert.equal(b.sub, 'nihonshi', id);
  }
  assert.match(h, /\/social\/osusume\/#stage-know/);
});

test('段階のおすすめ: 科目を書かなくても決まる言葉（単語帳 → 英語）', () => {
  const r = talk([null, { text: '単語帳のおすすめは？' }]);
  assert.match(plain(r), /英語・単語・語彙のおすすめ/);
});

test('「日本史」を日本大学と読まない・「ほしい」を星薬科大学と読まない', () => {
  assert.doesNotMatch(plain(talk([null, { text: '日本史の一問一答おすすめ' }])), /日本大学/);
  assert.doesNotMatch(plain(talk([null, { text: '英語の参考書がほしい' }])), /星薬科/);
});

test('英字の短いあだ名を、関係ない英字列の中から拾わない', () => {
  const r = talk([null, { text: 'asdfghjkl' }]);
  assert.match(plain(r), /見つけられませんでした/);
});

test('大学 × 科目の出題の特徴を、科目の大学別データから答える（need → 再呼び出し）', () => {
  kb.ext = {};
  const first = E.respond(kb, E.respond(kb, null, null).state, { text: '東大の英語の特徴は？' });
  assert.deepEqual(first.need, ['unis:english']);
  const r = talk([null, { text: '東大の英語の特徴は？' }]);
  const u = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/generated/subjects/english.unis.json'), 'utf8'));
  const row = u.rows.find(x => x[0] === '東京大学');
  assert.ok(plain(r).includes(row[u.keys.indexOf('no')]));
  assert.match(plain(r), /募集要項/);
});

test('本のあとに「次は？」「何時間？」「もっと難しい本」を続けて聞ける', () => {
  const i = bookIdx('english', 'nextstage');
  const nx = talk([null, { text: 'ネクステ' }, { text: '次は？' }]);
  assert.match(plain(nx), /の次に来る本/);
  /* 挙げた本は、実際にルートでネクステの直後に置かれている */
  // 本へのリンクは個別ページ（/english/books/<id>/）か、ページの無い本なら一覧の行（/english/books/#<id>）
  const nextIds = [...nx.messages[0].html.matchAll(/\/english\/books\/#?([a-z0-9_-]+)/g)].map(m => m[1]).filter(id => id !== 'nextstage');
  const routes = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/subjects/english/routes.json'), 'utf8')).routes;
  const after = new Set();
  for (const t of Object.values(routes)) for (const tr of Object.values(t)) for (const pol of ['omni', 'quick']) {
    const seq = (tr && tr[pol]) || [];
    seq.forEach((s, k) => { if (s.id === 'nextstage' && seq[k + 1]) after.add(seq[k + 1].id); });
  }
  for (const id of nextIds) assert.ok(after.has(id), id);
  const hw = talk([null, { text: 'ネクステ' }, { text: '何時間かかる？' }]);
  assert.match(plain(hw), new RegExp(`約${kb.books[i][7]}時間`));
  const hd = talk([null, { text: 'ネクステ' }, { text: 'もっと難しい本' }]);
  const ds = [...hd.messages[0].html.matchAll(/\/english\/books\/#?([a-z0-9_-]+)/g)].map(m => m[1]).filter(id => id !== 'nextstage');
  for (const id of ds) assert.ok(kb.books[bookIdx('english', id)][5] > kb.books[i][5], id);
});

test('「〇〇の前にやる本」で、ルートで直前に来る本を出す（書名の頭だけでも引ける）', () => {
  const r = talk([null, { text: 'ポレポレの前にやる本は？' }]);
  assert.match(plain(r), /ポレポレ/);
  assert.match(plain(r), /の前に来る本/);
});

test('2 冊目があいまいな比較は、どれと比べるかを選んでもらう', () => {
  const r = talk([null, { text: 'シス単とターゲットどっち' }]);
  assert.ok(r.choices.length >= 2);
  assert.ok(r.choices.every(c => /^cmp:/.test(c.value)));
  assert.ok(r.choices.every(c => /ターゲット/.test(c.label)));
});

test('直前の本と「〇〇とどっちがいい？」で比べる', () => {
  const r = talk([null, { text: 'ネクステ' }, { text: 'スクランブルとどっちがいい？' }]);
  assert.match(plain(r), /Next Stage/);
  assert.match(plain(r), /スクランブル/);
});

test('複数の科目を一度に言うと、続けて出すボタンを出す（志望レベルも引き継ぐ）', () => {
  const r = talk([null, { text: '英語と数学、MARCH志望' }, { choice: 'trk:ri' }, { choice: 'lv:0' }, { choice: 'tm:mid' }]);
  const next = r.choices.find(c => c.value === 's:math');
  assert.ok(next, '数学のルートも出すボタン');
  const m = respond(r.state, { choice: 's:math' });
  assert.equal(m.state.tier, 'march');
  assert.equal(m.state.step, 'track');
});

test('医学部志望は、私立の大学なら私立医学部のルートにする', () => {
  const r = talk([null, { text: '慶應の医学部の数学' }]);
  assert.equal(r.state.tier, 'shiritsui');
  assert.match(plain(r), /医学部志望なので/);
});

test('理科基礎は共通テスト対策のルートに寄せ、残りの分野もボタンで出せる', () => {
  const r = talk([null, { text: '物理基礎と化学基礎、偏差値45' }, { choice: 'tm:short' }]);
  assert.equal(r.state.tier, 'kyote');
  assert.equal(r.state.track, 'basic:butsuri');
  assert.ok(r.choices.some(c => c.value === 'trk:basic:kagaku'));
});

test('あいさつ・お礼・使い方・値段の質問に答える（データに無い価格は言わない）', () => {
  assert.match(plain(talk([null, { text: 'こんにちは' }])), /どの科目/);
  assert.match(plain(talk([null, { text: 'ありがとう' }])), /どういたしまして/);
  const h = talk([null, { text: '何ができるの？' }]);
  assert.match(plain(h), /AI ではない/);
  assert.ok(h.choices.some(c => /^ex:/.test(c.value)));
  const p = talk([null, { text: 'ネクステの値段は？' }]);
  assert.match(plain(p), /載せていません/);
  assert.doesNotMatch(plain(p), /\d+円/);
  assert.match(p.messages[0].html, /\/english\/books\/nextstage\//);
});

test('例のボタン（ex:）は、その文を入力したのと同じ答えになる', () => {
  const a = talk([null, { choice: 'ex:東大の数学の特徴' }]);
  const b = talk([null, { text: '東大の数学の特徴' }]);
  assert.deepEqual(a.messages, b.messages);
});

test('性質で絞る: 「音声付きの単語帳」は、説明・強みに音声の記述がある本だけを引用つきで出す', () => {
  const r = talk([null, { text: '音声付きの単語帳' }]);
  const h = r.messages.map(m => m.html).join('');
  assert.match(h, /音声|アプリ/);
  const src = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/subjects/english/books.json'), 'utf8'));
  const list = src.books || src;
  const ids = [...h.matchAll(/\/english\/books\/#?([a-z0-9_-]+)/g)].map(m => m[1]);
  assert.ok(ids.length > 0);
  for (const id of ids) {
    const b = list.find(x => x.id === id);
    assert.equal(b.stage, 'tango');
    assert.ok(/音声|アプリ|CD|ダウンロード|読み上げ/.test([b.desc, ...(b.pros || []), b.style].join(' ')), id);
  }
});

test('データに無い大学は「入っていない」と答え、レベルを当てずっぽうにしない', () => {
  const r = talk([null, { text: 'ハーバード大学に行きたい' }]);
  assert.match(plain(r), /入っていません/);
});

test('どんな入力でも例外を出さず、答えを返す（いろいろな言い方）', () => {
  const inputs = ['', ' ', '？', '数学', '数学ⅢC', '偏差値99', '偏差値30から東大', 'あと0か月', '1日100時間', 'まとめ', '最初から',
    'ネクステの次の次', 'それ', 'この本の強み', '古文単語315とマドンナどっち', '旧帝の物理', '共テ8割の化学基礎', '一橋の国語の特徴',
    '早稲田の過去問', '小論文の型', '情報の一問一答', '赤本', '英検', 'ありがと！', 'a'.repeat(300)];
  for (const t of inputs) {
    let st = null;
    for (const inp of [null, { text: t }, { text: '次は？' }, { text: '1日2時間' }]) {
      const r = respond(st, inp);
      assert.ok(Array.isArray(r.messages) && r.messages.length > 0, t);
      st = r.state;
      JSON.parse(JSON.stringify(st));
    }
  }
});

test('つらい気持ちを打ち明けられたら、参考書ではなく公的な相談窓口を先に出す', () => {
  for (const t of ['死にたい', 'もう消えたい', '生きるのがつらい']) {
    const r = talk([null, { text: t }]);
    const h = r.messages[0].html;
    assert.match(h, /tel:0120078310/, t);
    assert.match(h, /mhlw\.go\.jp\/mamorouyokokoro/, t);
    assert.ok(!/books\//.test(h), t);
  }
});

test('名前の一部どうしの「A と B」は、比べる言葉が無くても 2 冊を並べる。あいまいな側は候補から選ばせる', () => {
  const r = talk([null, { text: 'ターゲット1900とシス単' }]);
  assert.match(r.messages[0].html, /<table>/);
  assert.match(plain(r), /英単語ターゲット1900/);
  assert.match(plain(r), /システム英単語/);
  /* 英語の 2 冊を比べるときに、社会の「ターゲット1400」を拾わない */
  const t = talk([null, { text: 'ターゲット1900とターゲット1400どっち' }]);
  assert.match(t.messages[0].html, /english%3Atarget1900/);
  assert.match(t.messages[0].html, /english%3Atarget1400/);
  /* 「ポラリス」は何冊もある。もう片方（ネクステ）と同じ段階の候補を先に出す */
  const p = talk([null, { text: 'ポラリスとネクステ' }]);
  assert.ok(p.choices.length >= 3);
  assert.ok(p.choices.every(c => /^cmp:\d+:\d+$/.test(c.value)));
  const first = +p.choices[0].value.split(':')[2];
  assert.equal(kb.books[first][4], 'bunpo');
  /* 科目どうし（「英語と数学」）は本の比較にしない */
  assert.ok(!/<table>/.test(talk([null, { text: '英語と数学' }]).messages.map(m => m.html).join('')));
});

test('2 校を並べ、科目ごとに当てているレベルを出す（どちらが良いかは決めない）', () => {
  const r = talk([null, { text: '明治と早稲田どっち' }]);
  const h = r.messages[0].html;
  assert.match(h, /<table>/);
  assert.match(h, /明治大学/);
  assert.match(h, /早稲田大学/);
  assert.match(plain(r), /決められません/);
});

test('出版社の名前で、その出版社の本をルートでよく使う順に出す', () => {
  const r = talk([null, { text: '旺文社の英語' }]);
  const ids = [...r.messages[0].html.matchAll(/\/english\/books\/#?([a-z0-9_-]+)/g)].map(m => m[1]);
  assert.ok(ids.length > 0);
  for (const id of ids) assert.equal(kb.books[bookIdx('english', id)][3], '旺文社', id);
  assert.match(plain(talk([null, { text: '駿台' }])), /駿台文庫の本/);
});

test('科目の言葉を含む大学の略称（理科大）を大学として読む', () => {
  const r = talk([null, { text: '理科大の数学' }]);
  assert.equal(kb.unis[r.state.uni][0], '東京理科大学');
  assert.equal(r.state.s, 'math');
});

test('「早稲田の英語」は過去問集の書名でもあるが、大学の相談として読み、過去問集は添える', () => {
  const r = talk([null, { text: '早稲田の英語' }]);
  assert.equal(kb.unis[r.state.uni][0], '早稲田大学');
  assert.equal(r.state.s, 'english');
  assert.match(plain(r), /過去問集/);
  /* 過去問と書けば本として答える */
  const k = talk([null, { text: '早稲田の英語の過去問' }]);
  assert.equal(k.state.book, bookIdx('english', kb.books.find(b => b[2] === '早稲田の英語')[1]));
});

test('「医学部」「共通テスト」だけなら志望レベルとして読み、書名の一部として本を並べない', () => {
  for (const t of ['医学部', '共通テスト']) {
    const r = talk([null, { text: t }]);
    assert.ok(r.choices.some(c => c.value === 's:english'), t);
    assert.ok(!r.choices.some(c => /^book:/.test(c.value)), t);
  }
});

test('「出典は？」にはデータの根拠の質問で答える', () => {
  const r = talk([null, { text: '出典は？' }]);
  assert.match(plain(r), /根拠/);
});
