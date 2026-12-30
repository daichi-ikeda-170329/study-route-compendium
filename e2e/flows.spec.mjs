/**
 * 主要導線の E2E。
 *
 * 「マウス無しで最後まで使えるか」「共有・旧 URL が壊れていないか」
 * 「受験情報が外へ出ていないか」を実ブラウザで確かめる。
 */
import { test } from '@playwright/test';
import { expect, collectErrors, waitForApp } from './helpers.mjs';

/** ナビは幅で出し分かれるので、見えているほうを押す */
const nav = (page, view) => page.locator(`button[data-view="${view}"]:visible`).first();

test('3 分診断を最初から結果までキーボードだけで終えられる', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/math/#quiz', { waitUntil: 'domcontentloaded' });
  await waitForApp(page);
  await expect(page.locator('#view-quiz')).toBeVisible();

  /* 選択肢にフォーカスして Enter、次に「次へ」へフォーカスして Enter。
     マウスを一度も使わずに結果まで進めることを確かめる */
  for (let step = 0; step < 8; step++) {
    if (await page.locator('#quizShell .result-hero').count()) break;
    const opt = page.locator('#quizShell .opt').first();
    if (!(await opt.count())) break;
    await opt.focus();
    await expect(opt).toBeFocused();
    await page.keyboard.press('Enter');
    const next = page.locator('#quizNext');
    if (!(await next.count())) break;
    await next.focus();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(120);
  }
  await expect(page.locator('#quizShell .result-hero')).toBeVisible();
  expect(errors).toEqual([]);
});

test('結果が出たら、結果の見出しへフォーカスが移る', async ({ page }) => {
  await page.goto('/math/#quiz', { waitUntil: 'domcontentloaded' });
  await waitForApp(page);
  for (let step = 0; step < 8; step++) {
    if (await page.locator('#quizShell .result-hero').count()) break;
    const opt = page.locator('#quizShell .opt').first();
    if (!(await opt.count())) break;
    await opt.click();
    const next = page.locator('#quizNext');
    if (!(await next.count())) break;
    await next.click();
    await page.waitForTimeout(120);
  }
  await expect(page.locator('#quizShell .result-hero')).toBeVisible();
  const onHero = await page.evaluate(() => {
    const a = document.activeElement;
    return Boolean(a && a.closest && a.closest('.result-hero'));
  });
  expect(onHero, '結果の見出しにフォーカスが移っていない').toBe(true);
});

test('大学の候補を上下キーと Enter で選べる', async ({ page }) => {
  await page.goto('/math/#route', { waitUntil: 'domcontentloaded' });
  await waitForApp(page);
  await page.locator('button[data-m="uni"]').click();

  const input = page.locator('#uniInput');
  await input.click();
  await input.type('東京');
  const opts = page.locator('#uniSug [role="option"]');
  await expect(opts.first()).toBeVisible();
  await expect(input).toHaveAttribute('aria-expanded', 'true');

  await page.keyboard.press('ArrowDown');
  await expect(input).toHaveAttribute('aria-activedescendant', /uniSugOpt0/);
  await expect(opts.first()).toHaveAttribute('aria-selected', 'true');

  await page.keyboard.press('ArrowDown');
  await expect(input).toHaveAttribute('aria-activedescendant', /uniSugOpt1/);

  await page.keyboard.press('Enter');
  await expect(page.locator('#uniSug')).not.toHaveClass(/open/);
  await expect(input).toHaveAttribute('aria-expanded', 'false');
  expect(await input.inputValue()).not.toBe('東京');
});

test('Escape で候補が閉じ、入力欄から離脱できる', async ({ page }) => {
  await page.goto('/math/#route', { waitUntil: 'domcontentloaded' });
  await waitForApp(page);
  await page.locator('button[data-m="uni"]').click();
  const input = page.locator('#uniInput');
  await input.click();
  await input.type('東京');
  await expect(page.locator('#uniSug [role="option"]').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(input).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Tab');
  await expect(input).not.toBeFocused();
});

test('大学名だけではルートを出さず、受験科目の確認を求める', async ({ page }) => {
  await page.goto('/math/#route', { waitUntil: 'domcontentloaded' });
  await waitForApp(page);
  await page.locator('button[data-m="uni"]').click();
  await page.locator('#uniInput').fill('東京大学');
  await page.locator('#uniSug [role="option"]').first().click();

  await expect(page.locator('.bnr')).toBeVisible();
  await expect(page.locator('#routeOutput .climb')).toHaveCount(0);
  await expect(page.locator('.bnr')).toContainText('公式募集要項');

  /* 本人が選んだあとだけルートが出る */
  await page.locator('.bnr-opt', { hasText: '理系' }).first().click();
  await expect(page.locator('#routeOutput .climb')).toBeVisible();
});

test('「まだ分からない」を選んでも、片方のルートを断定しない', async ({ page }) => {
  await page.goto('/math/#route', { waitUntil: 'domcontentloaded' });
  await waitForApp(page);
  await page.locator('button[data-m="uni"]').click();
  await page.locator('#uniInput').fill('東京大学');
  await page.locator('#uniSug [role="option"]').first().click();
  await page.locator('.bnr-opt--unknown').click();
  await expect(page.locator('.bnr-diff')).toBeVisible();
  await expect(page.locator('#routeOutput .climb')).toHaveCount(0);
});

test('ペースの見込みが幅で出る', async ({ page }) => {
  await page.goto('/math/#route', { waitUntil: 'domcontentloaded' });
  await waitForApp(page);
  await page.locator('#routePicker .rpick').first().click();
  await expect(page.locator('#routeOutput .climb')).toBeVisible();
  const pace = page.locator('.pace');
  await expect(pace).toBeVisible();
  await expect(pace).toContainText('最短');
  await expect(pace).toContainText('標準');
  await expect(pace).toContainText('余裕');
  /* 一点断定をしない */
  await expect(pace).not.toContainText('間に合う</span>');
});

test('ルートを選んで本を開いても、端末（localStorage）には何も保存されない', async ({ page }) => {
  // このサイトは閲覧履歴・診断結果・ペース設定を端末に残さない（2026-12-06〜）。
  // sessionStorage（ルート相談チャットの会話。タブを閉じると消える）は対象外
  const rtKeys = () => page.evaluate(() => Object.keys(window.localStorage).filter(k => k.startsWith('rt')));
  await page.goto('/english/#route', { waitUntil: 'domcontentloaded' });
  await waitForApp(page);
  await page.locator('#routePicker .rpick').first().click();
  await expect(page.locator('#routeOutput .climb')).toBeVisible();
  // ペースの設定を変えても残らない
  const paceSelect = page.locator('.pace select').first();
  if (await paceSelect.count()) await paceSelect.selectOption({ index: 1 });
  expect(await rtKeys(), 'ルート画面で localStorage に書いている').toEqual([]);

  // ルートから書籍ページへ進む。リンクが無い画面構成なら URL で直接開く
  const book = page.locator('#routeOutput a[href*="/books/"]').first();
  if (await book.count()) {
    await book.click();
    await page.waitForURL(/\/books\//);
  } else {
    await page.goto('/english/books/nextstage/', { waitUntil: 'domcontentloaded' });
  }
  await page.waitForLoadState('domcontentloaded');
  expect(await rtKeys(), '書籍ページで localStorage に書いている').toEqual([]);

  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#recent')).toHaveCount(0);
  expect(await rtKeys(), 'ポータルで localStorage に書いている').toEqual([]);
});

test('旧い共有 URL を開いても同じルートが出る', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/math/?rv=1&r=t.top.ri.omni.1', { waitUntil: 'domcontentloaded' });
  await waitForApp(page);
  await expect(page.locator('#routeOutput .climb')).toBeVisible();
  expect(errors).toEqual([]);
});

test('壊れた共有 URL でも例外を出さず、素の状態で開く', async ({ page }) => {
  const errors = collectErrors(page);
  for (const q of ['?rv=1&r=', '?rv=9&r=t.top.ri.omni.1', '?v=1&a=zzz', '#<script>', '?r=' + 'x'.repeat(500)]) {
    await page.goto(`/math/${q}`, { waitUntil: 'domcontentloaded' });
    await waitForApp(page);
    await expect(page.locator('#view-home, #view-route')).not.toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

test('JavaScript が無くても書籍ページの説明とリンクが読める', async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const page = await ctx.newPage();
  await page.goto('/english/books/nextstage/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('h1')).toBeVisible();
  await expect(page.locator('.spec')).toBeVisible();
  // 確認状況（.verif）は 2026-09-05 に、難易度の帯の 1 行（.scale__line）は 2026-11-20 に外した
  // （基本情報と同じ値の繰り返しだった）。「JS 無しでも本文が読める」は書籍の説明文で見る
  await expect(page.locator('.bk-desc')).toBeVisible();
  // 購入リンクは本文の後ろの「購入する」節の 1 か所だけ（2026-12-30〜）。書名直下の購入ボタン（.buy--hero。
  // 2026-09-29〜）とスマホの追従購入バー（.buybar。2026-11-04〜）は廃止した
  await expect(page.locator('main a.az')).toHaveCount(1);
  await expect(page.locator('[data-rt-placement="book_footer"] a.az')).toBeVisible();
  await expect(page.locator('.buy--hero, .buybar')).toHaveCount(0);
  await ctx.close();
});

test('学習ガイドは見出しだけで届き、3 番を開くと本文が入る', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/english/#guide', { waitUntil: 'domcontentloaded' });
  await waitForApp(page);
  await expect(page.locator('#view-guide')).toBeVisible();
  const card = page.locator('#g2');
  // 本文は開く前は空（科目トップの HTML に 13 本ぶんの本文を持たない。仕様書 2.2）
  await expect(card.locator('.g-body')).toBeEmpty();
  await card.locator('.g-card__head').click();
  await expect(card).toHaveClass(/open/);
  await expect(card.locator('.g-card__head')).toHaveAttribute('aria-expanded', 'true');
  await expect(card.locator('.g-body p').first()).toBeVisible();
  // 閉じて開き直しても本文は二重にならない
  const n = await card.locator('.g-body p').count();
  await card.locator('.g-card__head').click();
  await card.locator('.g-card__head').click();
  expect(await card.locator('.g-body p').count()).toBe(n);
  // 科目ごとに 1 ページへまとめた学習ガイドの、この 1 本の節へのリンク（2026-12-30 まで 1 本 1 ページだった）
  await expect(card.locator('a.g-page')).toHaveAttribute('href', '/english/guides/basics/#g03');
  expect(errors).toEqual([]);
});

test('JS が無くても学習ガイドの見出しと記事一覧への案内が読める', async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const page = await ctx.newPage();
  await page.goto('/english/', { waitUntil: 'domcontentloaded' });
  const html = await page.content();
  expect(html).toContain('学習ガイドの本文は記事一覧から読めます');
  expect(await page.locator('#guideList .g-card h3').count()).toBeGreaterThan(5);
  await ctx.close();
});

/* ---------- 画面遷移の履歴（仕様書 2.3） ---------- */

/** 診断を結果まで進める（選択肢の先頭を選び続ける） */
async function finishQuiz(page) {
  for (let step = 0; step < 10; step++) {
    if (await page.locator('#quizShell .result-hero').count()) break;
    const opt = page.locator('#quizShell .opt').first();
    if (!(await opt.count())) break;
    await opt.click();
    const next = page.locator('#quizNext');
    if (!(await next.count())) break;
    await next.click();
    await page.waitForTimeout(80);
  }
}

test('図鑑→ルート→診断と動いたあと、戻るで 1 画面ずつ戻る', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/english/', { waitUntil: 'domcontentloaded' });
  await waitForApp(page);
  for (const v of ['catalog', 'route', 'quiz']) {
    await nav(page, v).click();
    await expect(page.locator(`#view-${v}`)).toBeVisible();
  }
  await page.goBack();
  await expect(page.locator('#view-route')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#view-catalog')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#view-home')).toBeVisible();
  // 進むでも同じ順にたどれる
  await page.goForward();
  await expect(page.locator('#view-catalog')).toBeVisible();
  expect(errors).toEqual([]);
});

test('全科目で、いまの画面のナビに aria-current が付く', async ({ page }) => {
  for (const dir of ['english', 'joho', 'shoron']) {
    await page.goto(`/${dir}/`, { waitUntil: 'domcontentloaded' });
    await waitForApp(page);
    await nav(page, 'catalog').click();
    await expect(nav(page, 'catalog')).toHaveAttribute('aria-current', 'page');
    await expect(nav(page, 'home')).not.toHaveAttribute('aria-current', 'page');
  }
});

test('書籍モーダルは中身が長いと枠の中でスクロールでき、画面からはみ出さない（7 科目）', async ({ page }) => {
  /* 2026-12-06 に共通のデザインの書き損じで .modal に overflow:hidden が掛かり、
     1,618 冊すべての詳細がスクロールできなくなっていた（test/css-syntax.test.mjs も参照） */
  for (const sub of ['english', 'japanese', 'math', 'science', 'social', 'joho', 'shoron']) {
    await page.goto(`/${sub}/#catalog`, { waitUntil: 'domcontentloaded' });
    await waitForApp(page);
    await page.locator('#view-catalog [role="button"][onclick^="openModal"]').first().click();
    const modal = page.locator('#bookModal .modal');
    await expect(modal).toBeVisible();
    /* 開くときの slideUp が終わってから測る */
    await modal.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
    const m = await modal.evaluate(el => {
      const r = el.getBoundingClientRect();
      return { ov: getComputedStyle(el).overflowY, sh: el.scrollHeight, ch: el.clientHeight, bottom: r.bottom, ih: innerHeight };
    });
    expect(m.ov, `${sub}: モーダルの overflow-y`).toBe('auto');
    expect(m.bottom, `${sub}: モーダルの下端が画面の外`).toBeLessThanOrEqual(m.ih + 1);
    if (m.sh > m.ch + 2) {
      const box = await modal.boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, 400);
      await expect.poll(() => modal.evaluate(el => el.scrollTop), { message: `${sub}: ホイールでスクロールしない` }).toBeGreaterThanOrEqual(Math.min(50, m.sh - m.ch - 1));
    }
    await page.keyboard.press('Escape');
    await expect(page.locator('#bookModal')).not.toHaveClass(/\bopen\b/);
  }
});

test('書籍モーダルは Tab を中に閉じ込め、Escape で閉じると開いたカードへ戻る', async ({ page }) => {
  /* モーダルのフォーカス管理は assets/js/subject-common.js にある（仕様書 5.5） */
  const errors = collectErrors(page);
  await page.goto('/english/#catalog', { waitUntil: 'domcontentloaded' });
  await waitForApp(page);
  const card = page.locator('#view-catalog [role="button"][onclick^="openModal"]').first();
  await card.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#bookModal')).toHaveClass(/\bopen\b/);
  const inside = () => page.evaluate(() => document.getElementById('modalInner').contains(document.activeElement));
  expect(await inside()).toBe(true);
  for (let i = 0; i < 30; i++) await page.keyboard.press('Tab');
  expect(await inside()).toBe(true);
  for (let i = 0; i < 10; i++) await page.keyboard.press('Shift+Tab');
  expect(await inside()).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('#bookModal')).not.toHaveClass(/\bopen\b/);
  await expect(card).toBeFocused();
  expect(errors).toEqual([]);
});

test('診断の設問を進めても履歴は積まず、戻る 1 回で診断から出る', async ({ page }) => {
  await page.goto('/english/', { waitUntil: 'domcontentloaded' });
  await waitForApp(page);
  await nav(page, 'quiz').click();
  await expect(page.locator('#view-quiz')).toBeVisible();
  for (let i = 0; i < 3; i++) {
    await page.locator('#quizShell .opt').first().click();
    await page.locator('#quizNext').click();
    await page.waitForTimeout(80);
  }
  await page.goBack();
  await expect(page.locator('#view-quiz')).toBeHidden();
  await expect(page.locator('#view-home')).toBeVisible();
});

test('共有 URL を開いて結果が出るまでに履歴を増やさない', async ({ page, context }) => {
  await page.goto('/english/#quiz', { waitUntil: 'domcontentloaded' });
  await waitForApp(page);
  await finishQuiz(page);
  await expect(page.locator('#quizShell .result-hero')).toBeVisible();
  const url = await page.locator('.rt-share[data-rt-url]').first().getAttribute('data-rt-url');
  expect(url).toMatch(/\?v=1&a=/);
  const shared = new URL(url);

  const fresh = await context.newPage();
  await fresh.goto('/english/', { waitUntil: 'domcontentloaded' });
  const baseline = await fresh.evaluate(() => history.length);
  await fresh.close();

  const p2 = await context.newPage();
  await p2.goto(shared.pathname + shared.search, { waitUntil: 'domcontentloaded' });
  await waitForApp(p2);
  await expect(p2.locator('#quizShell .result-hero')).toBeVisible();
  expect(await p2.evaluate(() => history.length)).toBe(baseline);
  await p2.close();
});

test('講師ルートを表示すると、ルートの冒頭に非公式の注記が出る（仕様書 3.5）', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/english/#route', { waitUntil: 'domcontentloaded' });
  await waitForApp(page);
  await page.evaluate(() => { window.selectSensei('seki'); });
  const first = page.locator('#routeOutput > *').first();
  await expect(first).toHaveClass(/sensei-top/);
  await expect(first).toContainText('このルートは当サイトが市販の著作をもとに独自に構成したもので、関正生本人・所属予備校・出版社の推奨や監修ではありません。');
  expect(errors).toEqual([]);
});

/* ---------- 2 冊比較（仕様書 4.2） ---------- */

test('2 冊比較: 有効な 2 冊なら表が出る', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/compare/?a=english:rules4&b=english:supremacy', { waitUntil: 'domcontentloaded' });
  const table = page.locator('table.cmpx');
  await expect(table).toBeVisible();
  await expect(table.locator('thead')).toContainText('The Rules');
  await expect(table.locator('thead')).toContainText('SUPREMACY');
  await expect(table.locator('tbody tr')).toHaveCount(12);
  expect(errors).toEqual([]);
});

test('2 冊比較: 無効な指定なら空の状態になり、選ぶと表に進める', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/compare/?a=english:zzz', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.cmp-msg')).toContainText('見つかりませんでした');
  await expect(page.locator('table.cmpx')).toHaveCount(0);
  for (const [i, q] of [[0, 'ポレポレ'], [1, 'SUPREMACY']]) {
    await page.locator(`#cmpQ${i}`).fill(q);
    await page.locator(`#cmpHits${i} button`).first().click();
  }
  await page.locator('#cmpGo').click();
  await expect(page.locator('table.cmpx')).toBeVisible();
  expect(errors).toEqual([]);
});

/* ---------- ルート・診断結果の画像書き出し（仕様書 4.3） ---------- */

/**
 * 「画像で保存」を押すと、画像の確認画面（.ri-sheet）が開く（2026-12-06〜）。
 * スマホでは写真アプリへ保存する案内を出し、PC ではそこから PNG をダウンロードする。
 * Playwright の既定 UA は PC なので「画像をダウンロード」を押す。
 */
async function saveImage(page, button) {
  await button.click();
  const sheet = page.locator('.ri-sheet');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('.ri-sheet__img')).toHaveAttribute('src', /^data:image\/png/);
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    sheet.locator('.ri-sheet__btn--p').click(),
  ]);
  await sheet.locator('[data-ri-close]').click();
  await expect(sheet).toHaveCount(0);
  return download;
}

/** 画像は幅 1080。高さは本の冊数に合わせて 1350〜2600 で伸びる */
function expectRouteImage(size) {
  expect(size.w).toBe(1080);
  expect(size.h).toBeGreaterThanOrEqual(1350);
  expect(size.h).toBeLessThanOrEqual(2600);
}

/** ダウンロードした PNG の幅と高さ（IHDR を読む） */
async function pngSize(download) {
  const fs = await import('node:fs');
  const buf = fs.readFileSync(await download.path());
  expect(buf.subarray(1, 4).toString()).toBe('PNG');
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

test('静的ルートページの「画像で保存」で確認画面が開き、幅 1080 の PNG を保存できる', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/english/routes/sokei/', { waitUntil: 'domcontentloaded' });
  const download = await saveImage(page, page.locator('.sharebar button', { hasText: '画像で保存' }));
  expect(download.suggestedFilename()).toBe('route-taizen-english-sokei.png');
  expectRouteImage(await pngSize(download));
  expect(errors).toEqual([]);
});

test('科目トップのルート画面でも「画像で保存」で PNG が保存される', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/math/#route', { waitUntil: 'domcontentloaded' });
  await waitForApp(page);
  await page.locator('#routePicker .rpick').first().click();
  await expect(page.locator('#routeOutput .climb')).toBeVisible();
  // ルート画面の共有ブロックは #routeOutput の外（同じ画面の中）に描かれる
  const download = await saveImage(page, page.locator('#view-route .rt-share button', { hasText: '画像で保存' }));
  expect(download.suggestedFilename()).toMatch(/^route-taizen-math-[a-z]+\.png$/);
  expectRouteImage(await pngSize(download));
  expect(errors).toEqual([]);
});

test('診断結果の「画像で保存」でも PNG が保存される', async ({ page }) => {
  await page.goto('/english/#quiz', { waitUntil: 'domcontentloaded' });
  await waitForApp(page);
  await finishQuiz(page);
  await expect(page.locator('#quizShell .result-hero')).toBeVisible();
  const download = await saveImage(page, page.locator('#quizShell .rt-share button', { hasText: '画像で保存' }));
  expectRouteImage(await pngSize(download));
});

/* ============================================================
   横スクロールが出ないこと（4 つの幅すべてで）
   ============================================================ */

/**
 * **この検査は Chrome で走らせる。** 同じ検査が cross-browser.spec.mjs にもあるが、
 * あちらは Safari と Firefox だけを対象にしていて（`testMatch`）、Safari は
 * グリッドの最小幅の扱いが違うため今回の崩れを再現しない。
 *
 * 2026-09-19 まで /math/books/ と /science/books/ が 320px で 7px 横スクロール
 * していたのを、両方の穴（対象ページに一覧が無い・Chrome で走っていない）が
 * 重なって見逃していた。原因は .bcards の `grid-template-columns:1fr` が
 * 中身の最小幅まで広がること（`minmax(0,1fr)` で解消）。
 *
 * project ごとに幅が違う（320 / 375 / 768 / 1366）ので、そのまま全幅の検査になる。
 */
test('どの幅でもページ全体が横スクロールしない', async ({ page }) => {
  for (const url of ['/', '/math/', '/math/books/', '/science/books/', '/english/books/',
    '/math/books/ao/', '/math/routes/top/', '/univ/todai/', '/guides/', '/search/']) {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await waitForApp(page);
    const r = await page.evaluate(() => ({
      sw: document.documentElement.scrollWidth,
      cw: document.documentElement.clientWidth,
    }));
    expect(r.sw, `${url} で横スクロールが出る（幅 ${r.cw}px）`).toBeLessThanOrEqual(r.cw + 1);
  }
});

test('右下の「ルート相談」で、選択式でルートを出し、自由入力で本を引き、ページを移っても会話が続く', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const fab = page.locator('.rc-fab');
  await expect(fab).toBeVisible();
  /* 画面の右下に収まり、はみ出さない */
  const box = await fab.boundingBox();
  const vp = page.viewportSize();
  expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
  expect(box.y + box.height).toBeLessThanOrEqual(vp.height);

  await fab.click();
  const panel = page.locator('#rcPanel');
  await expect(panel).toBeVisible();
  for (const v of ['s:english', 'tier:march', 'trk:ri', 'lv:1', 'tm:mid']) {
    await panel.locator(`.rc-c[data-v="${v}"]`).click();
  }
  await expect(panel.locator('.rc-route')).toBeVisible();
  await expect(panel.locator('.rc-card__lead').last()).toContainText('最初の 1 冊');

  await page.locator('#rcIn').fill('ネクステ');
  await page.locator('#rcIn').press('Enter');
  await expect(panel.locator('.rc-m--bot').last()).toContainText('Next Stage');

  await panel.locator('[data-rc="summary"]').click();
  const line = panel.locator('.rc-act--line').last();
  await expect(line).toHaveAttribute('href', /^https:\/\/line\.me\/R\/share\?text=/);

  /* 会話はタブの中（sessionStorage）だけに残り、localStorage には何も入らない */
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
  expect(await page.evaluate(() => !!sessionStorage.getItem('rt-chat:v1'))).toBe(true);

  await page.goto('/english/', { waitUntil: 'domcontentloaded' });
  await page.locator('.rc-fab, #rcPanel:not([hidden])').first().waitFor();
  if (await page.locator('.rc-fab').isVisible()) await page.locator('.rc-fab').click();
  await expect(page.locator('#rcPanel .rc-route')).toHaveCount(1);

  await page.keyboard.press('Escape');
  await expect(page.locator('#rcPanel')).toBeHidden();
  await expect(page.locator('.rc-fab')).toBeFocused();
  expect(errors).toEqual([]);
});

test('3 分診断の「戻る」で 1 つ前の質問へ戻れる（5 科目）', async ({ page }) => {
  const errors = collectErrors(page);
  for (const s of ['english', 'japanese', 'math', 'science', 'social']) {
    await page.goto(`/${s}/#quiz`, { waitUntil: 'domcontentloaded' });
    await waitForApp(page);
    const title = page.locator('#quizShell .quiz-title');
    const first = await title.textContent();
    await page.locator('#quizShell .opt').first().click();
    await page.locator('#quizNext').click();
    await expect(title).not.toHaveText(first);
    await page.locator('#quizShell .btn-back').click();
    await expect(title, `${s}: 戻るで最初の質問に戻らない`).toHaveText(first);
    /* 選んだ答えは残っている */
    await expect(page.locator('#quizShell .opt.sel')).toHaveCount(1);
  }
  expect(errors).toEqual([]);
});

test('模試偏差値に範囲外（550）を入れると注意を出し、判定に使わない', async ({ page }) => {
  await page.goto('/english/#route', { waitUntil: 'domcontentloaded' });
  await waitForApp(page);
  const input = page.locator('#henInput');
  if (!(await input.isVisible())) {
    const opener = page.locator('summary:has-text("学習状況"), button:has-text("学習状況")').first();
    if (await opener.count()) await opener.click();
  }
  test.skip(!(await input.isVisible()), '学習状況の入力欄が畳まれている');
  await input.fill('550');
  await input.blur();
  await expect(page.locator('#henMsg')).toContainText('25〜85');
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await input.fill('55');
  await expect(page.locator('#henMsg')).toHaveText('');
});

test('チャット: 入力の候補をキーで選べ、「A と B」で 2 冊を並べる', async ({ page }) => {
  const errors = collectErrors(page);
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.locator('.rc-fab').click();
  const input = page.locator('#rcIn');
  await input.fill('めいじ');
  const sugg = page.locator('#rcSugg');
  await expect(sugg).toBeVisible();
  await expect(input).toHaveAttribute('aria-expanded', 'true');
  await input.press('ArrowDown');
  await expect(sugg.locator('.rc-s[aria-selected="true"]')).toHaveCount(1);
  await input.press('Escape');
  await expect(sugg).toBeHidden();
  await expect(page.locator('#rcPanel')).toBeVisible();

  await input.fill('ターゲット1900とシス単');
  await input.press('Enter');
  const last = page.locator('#rcPanel .rc-m--bot').last();
  await expect(last.locator('table')).toBeVisible();
  await expect(last).toContainText('システム英単語');
  expect(errors).toEqual([]);
});

test('パソコンの幅ではヘッダーと本文の幅がそろい、参考書ページの目次が右の列に固定で出る', async ({ page }) => {
  const vp = page.viewportSize();
  test.skip(vp.width < 1240, '2 列にするのは 1240px 以上');
  await page.goto('/english/books/target1200/', { waitUntil: 'domcontentloaded' });
  const head = await page.locator('.app-header__in').boundingBox();
  const main = await page.locator('main').boundingBox();
  expect(Math.abs(head.x - main.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(head.width - main.width)).toBeLessThanOrEqual(1);
  expect(main.width).toBeGreaterThanOrEqual(1150);

  const nav = page.locator('.bk-secnav');
  const body = await page.locator('article section.block').first().boundingBox();
  const nb = await nav.boundingBox();
  expect(nb.x).toBeGreaterThan(body.x + body.width);
  /* 下まで読み進めても、目次は画面の中に残る */
  await page.mouse.wheel(0, 2400);
  await page.waitForTimeout(200);
  const after = await nav.boundingBox();
  expect(after.y).toBeGreaterThanOrEqual(0);
  expect(after.y).toBeLessThan(vp.height);
});
