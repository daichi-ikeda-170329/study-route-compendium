import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { ROOT } from './helpers.mjs';
import { adsenseLoader, ADSENSE_SERVING, ADSENSE_LIVE, adUnit, adsensePrSentence, syncPrBar } from '../build/lib/ads.mjs';
import { prBarText } from '../build/lib/parts.mjs';
import { PAGES } from '../build/content/legal.mjs';
import { affiliateEnabled } from '../build/lib/load-subject-data.mjs';

const SUBJECT_DIRS = ['english', 'japanese', 'math', 'science', 'social', 'joho', 'shoron'];
const HANDWRITTEN = ['index.html', '404.html', ...SUBJECT_DIRS.map(s => `${s}/index.html`)];

/** 配信していた当時の PR バーの一文。配信を有効にしたら、この文に戻る */
const SERVING_PR_SENTENCE = 'また、Google AdSense の<b>第三者配信広告</b>を掲載することがあります。';
const AFF_PR = '<b>アフィリエイト広告</b>を利用しています。';

/**
 * AdSense の広告を掲載している・掲載することがある・AdSense で運営費をまかなっている、と読める文。
 * 配信していないあいだ（所有権の確認だけ）の公開ページに、これが 1 つも無いことを守る。
 */
const AD_CLAIMS = [
  /Google AdSense の(?:<b>)?第三者配信広告(?:<\/b>)?を掲載/,
  /「Google AdSense」を利用しています/,
  /広告（Google AdSense）/,
];
const claimsIn = text => AD_CLAIMS.filter(re => re.test(text)).map(String);

/** 信頼性ページの本文を組む値。ID は書かない（真偽値だけ）。stats は /about/ の件数（値はダミー） */
const legalCtx = adsenseServing => ({
  total: 1000, unis: 100, subjects: {}, affAz: true, affRk: true,
  adsense: true, adsenseServing, ga: 'G-TEST', xHandle: 'route_taizen', amazonName: 'ルート大全',
  stats: {
    books: 1000, rated: 900, provisional: 96, verified: 800, partial: 150, unverified: 46, notApplicable: 4,
    uniPages: 100, uniSourced: 90, facultyRows: 500, examUnis: 50, examSubjects: 120,
  },
});
const pageText = (pages, slug) => JSON.stringify(pages.find(p => p.slug === slug));

test('確認のみの状態ではメタタグを残し、広告スクリプトを配信しない', () => {
  const markup = adsenseLoader(false);
  assert.match(markup, /<meta name="google-adsense-account"/);
  assert.doesNotMatch(markup, /<script|adsbygoogle/);
});

test('承認後の配信を有効にするとローダーとメタタグの両方を出す', () => {
  const markup = adsenseLoader(true);
  assert.match(markup, /<meta name="google-adsense-account"/);
  assert.match(markup, /<script async src="https:\/\/pagead2\.googlesyndication\.com/);
});

test('手書きページも生成ページも同じ広告配信設定を使う', () => {
  for (const relative of ['index.html', '404.html', ...['english', 'japanese', 'math', 'science', 'social', 'joho', 'shoron'].map(s => `${s}/index.html`), 'science/books/jokyu-seiko/index.html']) {
    const html = fs.readFileSync(path.join(ROOT, relative), 'utf8');
    assert.match(html, /<meta name="google-adsense-account"/);
    assert.equal(/adsbygoogle\.js\?client=/.test(html), ADSENSE_SERVING, relative);
  }
  if (!ADSENSE_SERVING) assert.equal(adUnit('inArticle'), '');
});

test('PR バーの AdSense の一文は、配信しているあいだだけ出し、配信に切り替えると従来の文に戻る', () => {
  assert.equal(adsensePrSentence(false), '');
  assert.equal(adsensePrSentence(false, { aff: false }), '');
  assert.equal(adsensePrSentence(true), SERVING_PR_SENTENCE);
  assert.equal(adsensePrSentence(true, { aff: false }), 'Google AdSense の<b>第三者配信広告</b>を掲載することがあります。');
});

test('生成ページの PR バー: 配信していなければアフィリエイトの表記だけ、配信中は従来の文', () => {
  const aff = affiliateEnabled(ROOT);
  const off = prBarText(false);
  assert.deepEqual(claimsIn(off), [], off);
  const on = prBarText(true);
  assert.ok(on.includes(`当サイトは${aff ? AFF_PR : ''}${aff ? SERVING_PR_SENTENCE : SERVING_PR_SENTENCE.replace('また、', '')}</aside>`), on);
  // アフィリエイトの開示は配信の有無にかかわらず残す
  if (aff) for (const bar of [off, on]) assert.ok(bar.includes(AFF_PR), bar);
});

test('手書き HTML の PR バーの書き換え: 配信の切り替えで一文を出し入れし、何度流しても増えない', () => {
  const bar = body => `<body>\n<aside class="pr-bar" id="prBar" aria-label="広告についてのお知らせ">${body}</aside>\n</body>`;
  const old = bar(`当サイトは${AFF_PR}${SERVING_PR_SENTENCE}`);
  const offHtml = syncPrBar(old, false);
  assert.equal(offHtml, bar(`当サイトは${AFF_PR}`));
  assert.equal(syncPrBar(offHtml, false), offHtml);
  const onHtml = syncPrBar(offHtml, true);
  assert.equal(onHtml, old, '配信に切り替えたら従来の文に戻る');
  assert.equal(syncPrBar(onHtml, true), onHtml, '同じ操作で一文が増えない');
  // アフィリエイトの文が無い PR バーには「また、」を付けない
  assert.equal(syncPrBar(bar('当サイトは'), true), bar(`当サイトは${SERVING_PR_SENTENCE.replace('また、', '')}`));
  // PR バーが無い HTML（404）はそのまま
  assert.equal(syncPrBar('<body></body>', true), '<body></body>');
});

test('手書き HTML の PR バーは ads.mjs の配信状態と一致し、アフィリエイトの表記を残している', () => {
  const aff = affiliateEnabled(ROOT);
  for (const relative of HANDWRITTEN) {
    const html = fs.readFileSync(path.join(ROOT, relative), 'utf8');
    assert.equal(syncPrBar(html, ADSENSE_LIVE), html, `${relative}: node build/apply-adsense.mjs --sync を流す`);
    const pr = (html.match(/<aside class="pr-bar" id="prBar"[^>]*>[\s\S]*?<\/aside>/) || [''])[0];
    if (!pr) continue; // 404 は PR バーを持たない
    assert.equal(pr.includes(SERVING_PR_SENTENCE), ADSENSE_LIVE, relative);
    if (aff) assert.ok(pr.includes(AFF_PR), `${relative}: アフィリエイトの表記が PR バーから消えている`);
  }
});

test('信頼性ページ: 配信していないあいだは AdSense の掲載・広告収入をうたわず、Google 必須の開示は残す', () => {
  const pages = PAGES(legalCtx(false));
  assert.deepEqual(claimsIn(JSON.stringify(pages)), []);
  const about = pageText(pages, 'about');
  assert.match(about, /参考書の紹介リンク（Amazonアソシエイト・プログラムと楽天アフィリエイト）によってまかなっています/);
  const privacy = pageText(pages, 'privacy');
  assert.match(privacy, /現在、Google AdSense による広告を配信していません/);
  assert.match(privacy, /配信を開始した場合/);
  assert.match(privacy, /第三者配信事業者が、Cookie を使用して/);
  assert.match(privacy, /https:\/\/myadcenter\.google\.com\//, 'パーソナライズ広告の無効化（広告設定）が消えている');
  assert.match(privacy, /https:\/\/optout\.aboutads\.info\//, 'aboutads.info が消えている');
  const ads = pageText(pages, 'ads');
  assert.match(ads, /現在、Google AdSense などの第三者配信の広告を掲載していません/);
  assert.doesNotMatch(ads, /広告配信、掲載順/, 'description が広告配信をうたっている');
  // アフィリエイトの開示は配信の有無にかかわらず残す
  assert.match(ads, /Amazon のアソシエイトとして、ルート大全は適格販売により収入を得ています。/);
  assert.match(ads, /Amazonアソシエイト・プログラムと楽天アフィリエイトに参加しています/);
});

test('信頼性ページ: 配信に切り替えると従来の文に戻る', () => {
  const pages = PAGES(legalCtx(true));
  assert.match(pageText(pages, 'about'), /と、ページに掲載する広告（Google AdSense）によってまかなっています/);
  const privacy = pageText(pages, 'privacy');
  assert.match(privacy, /"h2":"Google AdSense による広告配信について"/);
  assert.match(privacy, /当サイトは、第三者配信の広告サービス「Google AdSense」を利用しています。Google をはじめとする第三者配信事業者は、Cookie を使用して/);
  assert.match(privacy, /https:\/\/myadcenter\.google\.com\//);
  assert.match(privacy, /https:\/\/optout\.aboutads\.info\//);
  const ads = pageText(pages, 'ads');
  assert.match(ads, /当サイトは、Google LLC が提供する広告配信サービス「Google AdSense」を利用しています。/);
  assert.match(ads, /アフィリエイト・プログラムと広告配信、掲載順との関係/);
  assert.doesNotMatch(JSON.stringify(pages), /配信していません|掲載していません。ページ内の広告/);
});

test('ID が無ければ、配信の設定にかかわらず信頼性ページに AdSense の節を出さない', () => {
  for (const serving of [false, true]) {
    const pages = PAGES({ ...legalCtx(serving), adsense: false });
    assert.doesNotMatch(JSON.stringify(pages), /AdSense/);
  }
});

test('配信していないあいだ、公開ページに AdSense の掲載をうたう文が無い', { skip: ADSENSE_LIVE ? '広告を配信中' : undefined }, () => {
  const files = [
    ...HANDWRITTEN,
    ...['about', 'contact', 'methodology', 'privacy', 'disclaimer', 'ads', 'changelog'].map(s => `${s}/index.html`),
    // 生成ページの代表（PR バーは全生成ページで parts.mjs の topBars() から出る）
    'science/books/jokyu-seiko/index.html', 'english/books/index.html', 'univ/index.html',
    'guides/index.html', 'new/index.html', 'search/index.html', 'compare/index.html',
  ];
  const bad = [];
  for (const relative of files) {
    const file = path.join(ROOT, relative);
    if (!fs.existsSync(file)) continue;
    for (const c of claimsIn(fs.readFileSync(file, 'utf8'))) bad.push(`${relative}: ${c}`);
  }
  assert.deepEqual(bad, [], `生成物が古ければ npm run build を流す:\n${bad.join('\n')}`);
});

test('運用 CLI は全 7 科目で確認のみ・配信・解除を切り替え、同じ操作でタグを増やさない', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-adsense-'));
  const subjects = ['english', 'japanese', 'math', 'science', 'social', 'joho', 'shoron'];
  const htmlFiles = ['index.html', '404.html', ...subjects.map(s => `${s}/index.html`)];
  const write = (file, value) => {
    fs.mkdirSync(path.dirname(path.join(temp, file)), { recursive: true });
    fs.writeFileSync(path.join(temp, file), value);
  };
  const read = file => fs.readFileSync(path.join(temp, file), 'utf8');
  const run = (...args) => spawnSync(process.execPath, [path.join(temp, 'build/apply-adsense.mjs'), ...args], { encoding: 'utf8' });
  const id = 'ca-pub-1234567890123456';
  try {
    for (const file of ['build/apply-adsense.mjs', 'build/lib/ads.mjs']) write(file, fs.readFileSync(path.join(ROOT, file), 'utf8'));
    // 404 以外は PR バーを持つ（本番と同じ。配信していた当時の文から始める）
    const prBar = `<aside class="pr-bar" id="prBar" aria-label="広告についてのお知らせ">当サイトは${AFF_PR}${SERVING_PR_SENTENCE}</aside>`;
    for (const file of htmlFiles) write(file, `<head>\n<!-- Google アナリティクス 4 -->\n</head>\n<body>\n${file === '404.html' ? '' : prBar}\n</body>\n`);
    const prCount = file => read(file).split(SERVING_PR_SENTENCE).length - 1;
    for (const s of subjects) write(`data/subjects/${s}/config.json`, '{"config":{"adsenseId":""}}');
    for (const args of [[id, '--verify-only'], [id], [id]]) {
      const result = run(...args);
      assert.equal(result.status, 0, result.stderr);
      const serving = !args.includes('--verify-only');
      for (const file of htmlFiles) {
        assert.equal((read(file).match(/name="google-adsense-account"/g) || []).length, 1, file);
        assert.equal((read(file).match(/adsbygoogle\.js/g) || []).length, serving ? 1 : 0, file);
        // PR バーの AdSense の一文は配信するときだけ。何度流しても 1 つまで
        if (file !== '404.html') {
          assert.equal(prCount(file), serving ? 1 : 0, `${file}: ${args.join(' ')}`);
          assert.ok(read(file).includes(AFF_PR), `${file}: アフィリエイトの表記が消えた`);
        }
      }
      for (const s of subjects) assert.equal(JSON.parse(read(`data/subjects/${s}/config.json`)).config.adsenseId, id);
      // ID を変える操作のあとは、PR バーが ads.mjs と一致している
      assert.equal(run('--sync', '--check').status, 0, `${args.join(' ')} のあとに PR バーがずれている`);
      assert.equal(run('--check').status, 0);
    }

    // ads.mjs だけを手で配信なしに戻した場合も、--sync（npm run build の手順）で PR バーがそろう
    write('build/lib/ads.mjs', read('build/lib/ads.mjs').replace('ADSENSE_SERVING = true', 'ADSENSE_SERVING = false'));
    assert.equal(run('--sync', '--check').status, 1, '配信をやめたのに PR バーのずれを検出しない');
    assert.equal(run('--check').status, 1, '--check が PR バーのずれで落ちない');
    assert.equal(run('--sync').status, 0);
    for (const file of htmlFiles) if (file !== '404.html') assert.equal(prCount(file), 0, file);
    assert.equal(run('--sync', '--check').status, 0);
    // 配信に戻すと従来の文に戻る
    write('build/lib/ads.mjs', read('build/lib/ads.mjs').replace('ADSENSE_SERVING = false', 'ADSENSE_SERVING = true'));
    assert.equal(run('--sync').status, 0);
    for (const file of htmlFiles) if (file !== '404.html') assert.ok(read(file).includes(prBar), file);
    assert.equal(run('--sync', id).status, 1, '--sync と ID の変更は同時に受け付けない');

    assert.equal(run('--off').status, 0);
    for (const file of htmlFiles) assert.doesNotMatch(read(file), /google-adsense-account|adsbygoogle\.js/);
    for (const file of htmlFiles) if (file !== '404.html') assert.equal(prCount(file), 0, file);
    for (const s of subjects) assert.equal(JSON.parse(read(`data/subjects/${s}/config.json`)).config.adsenseId, '');
    assert.equal(fs.existsSync(path.join(temp, 'ads.txt')), false);
    const before = read('build/lib/ads.mjs');
    assert.equal(run('ca-pub-invalid').status, 1);
    assert.equal(read('build/lib/ads.mjs'), before);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
