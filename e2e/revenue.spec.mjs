import { test, expect } from '@playwright/test';
import { waitForApp } from './helpers.mjs';
import { ADSENSE_SERVING } from '../build/lib/ads.mjs';

// 実店舗へアクセスせず、通常のクリックで出る開発用イベントを確かめる。
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.purchaseEvents = [];
    const info = console.info;
    console.info = (...args) => {
      if (args[0] === '[analytics]' && args[2] === 'affiliate_click') window.purchaseEvents.push(args[3]);
      info.apply(console, args);
    };
    document.addEventListener('click', (event) => {
      if (event.target.closest('a[data-rt-buy]')) event.preventDefault();
    }, true);
  });
});

function destination(href) {
  const affiliate = new URL(href);
  const dest = new URL(affiliate.searchParams.get('pc'));
  expect(dest.hostname).toBe('books.rakuten.co.jp');
  expect(dest.searchParams.get('g')).toBe('001');
  return dest.searchParams.get('sitem');
}

test('所有権の確認だけの状態では、広告スクリプトを要求せずサイトを使える', async ({ page }) => {
  test.skip(ADSENSE_SERVING, '広告配信を有効にした環境では対象外');
  const ads = [];
  page.on('request', request => {
    if (/googlesyndication\.com.*adsbygoogle\.js/.test(request.url())) ads.push(request.url());
  });
  for (const url of ['/', '/science/', '/science/books/jokyu-seiko/']) {
    await page.goto(url);
    await waitForApp(page);
    await expect(page.locator('meta[name="google-adsense-account"]')).toHaveAttribute('content', /^ca-pub-\d{16}$/);
    await expect(page.locator('h1')).toBeVisible();
  }
  expect(ads).toEqual([]);
});

test('書籍の購入先は本文の後ろの「購入する」節にだけあり、店舗ごとのクリックを重複なく計測する', async ({ page }) => {
  await page.goto('/science/books/jokyu-seiko/');
  // 書名直下の購入ボタン（.buy--hero・book_hero）とスマホの追従購入バー（.buybar・book_sticky）は
  // 2026-12-30 に廃止した。説明文より先に購入ボタンが来ないことを、最初の画面で確かめる
  await expect(page.locator('.buy--hero, .buybar')).toHaveCount(0);
  await expect(page.locator('a[data-rt-buy]')).toHaveCount(2);
  await expect(page.locator('.bk-desc')).toBeInViewport();
  const foot = page.locator('[data-rt-placement="book_footer"]');
  await expect(foot.locator('a').first()).not.toBeInViewport();
  expect(destination(await foot.locator('.rk').getAttribute('href'))).toBe('9784010355343');
  await foot.locator('.az').click();
  await foot.locator('.rk').click();
  expect(await page.evaluate(() => window.purchaseEvents)).toEqual([
    { subject_id: 'science', book_id: 'jokyu-seiko', store: 'amazon', placement: 'book_footer' },
    { subject_id: 'science', book_id: 'jokyu-seiko', store: 'rakuten', placement: 'book_footer' },
  ]);
});

test('2 冊比較で選んだ本の店舗と購入クリックを計測する', async ({ page }) => {
  await page.goto('/compare/?a=science:jokyu-seiko&b=science:kosei-jokyu');
  const buy = page.locator('.cmpx__buy [data-rt-buy="rakuten"]').first();
  await expect(buy).toBeVisible();
  expect(destination(await buy.getAttribute('href'))).toBe('9784010355343');
  await buy.click();
  expect(await page.evaluate(() => window.purchaseEvents)).toEqual([
    { subject_id: 'science', book_id: 'jokyu-seiko', store: 'rakuten', placement: 'compare' },
  ]);
});

test('月刊誌は書籍に限定せず、雑誌ジャンルと誌名で探せる', async ({ page }) => {
  for (const url of ['/math/books/gekkan-daisu/', '/compare/?a=math:gekkan-daisu&b=math:ao']) {
    await page.goto(url);
    const buy = page.locator('a[data-rt-buy="rakuten"]').first();
    await expect(buy).toBeVisible();
    const dest = new URL(new URL(await buy.getAttribute('href')).searchParams.get('pc'));
    expect(dest.hostname).toBe('books.rakuten.co.jp');
    expect(dest.searchParams.get('g')).toBe('007');
    expect(dest.searchParams.get('sitem')).toBe('大学への数学');
  }
});

test('全 7 科目の図鑑で、開いた本の購入クリックを 1 回だけ計測する', async ({ page }) => {
  for (const subject of ['english', 'japanese', 'math', 'science', 'social', 'joho', 'shoron']) {
    await page.goto(`/${subject}/#catalog`);
    await waitForApp(page);
    await page.locator('#view-catalog [role="button"][onclick^="openModal"]').first().click();
    const link = page.locator('#bookModal a[data-rt-buy="rakuten"]');
    await expect(link).toBeVisible();
    const id = await link.getAttribute('data-rt-bid');
    expect(destination(await link.getAttribute('href'))).toBeTruthy();
    await link.click();
    expect(await page.evaluate(() => window.purchaseEvents)).toEqual([
      { subject_id: subject, book_id: id, store: 'rakuten', placement: 'catalog_modal' },
    ]);
  }
});

test('比較記事から選んだ本の販売先へ直接進み、記事のクリックとして記録する', async ({ page }) => {
  await page.goto('/english/guides/nextstage-vs-vintage/');
  const link = page.locator('[data-rt-placement="article"] [data-rt-buy="amazon"]').first();
  await expect(link).toBeVisible();
  const id = await link.getAttribute('data-rt-bid');
  const href = new URL(await link.getAttribute('href'));
  expect(href.hostname).toBe('www.amazon.co.jp');
  expect(href.searchParams.get('tag')).toBeTruthy();
  await link.click();
  expect(await page.evaluate(() => window.purchaseEvents)).toEqual([
    { subject_id: 'english', book_id: id, store: 'amazon', placement: 'article' },
  ]);
});

test('志望校別ルートの一冊から購入先へ進んでも大学名を送らない', async ({ page }) => {
  await page.goto('/science/routes/top/');
  const link = page.locator('[data-rt-placement="route_step"] [data-rt-buy="rakuten"]').first();
  await expect(link).toBeVisible();
  const id = await link.getAttribute('data-rt-bid');
  expect(destination(await link.getAttribute('href'))).toBeTruthy();
  await link.click();
  expect(await page.evaluate(() => window.purchaseEvents)).toEqual([
    { subject_id: 'science', book_id: id, store: 'rakuten', placement: 'route_step' },
  ]);
});

test('原点からの化学の5冊を目的で選び、各巻の詳細に進める', async ({ page }) => {
  await page.goto('/science/books/genten-riron/');
  const guide = page.locator('.bk-series-guide');
  await expect(guide.locator('a')).toHaveCount(5);
  await guide.getByRole('link', { name: '原点からの化学 化学の計算〈四訂版〉', exact: true }).click();
  await expect(page).toHaveURL(/\/science\/books\/genten-keisan\/$/);
  await expect(page.locator('h1')).toContainText('化学の計算');
});

test('記事内の購入先は本文リンクの色に上書きされず44px以上で操作できる', async ({ page }) => {
  await page.goto('/english/guides/nextstage-vs-vintage/');
  const link = page.locator('.article-books [data-rt-buy="amazon"]').first();
  await expect(link).toBeVisible();
  const style = await link.evaluate(el => ({ color: getComputedStyle(el).color, height: el.getBoundingClientRect().height }));
  // Amazon のボタンは紺地に白い文字（build/theme.css の .buy a.az。2026-12〜）。本文リンクの色になっていないことを見る
  expect(style.color).toBe('rgb(255, 255, 255)');
  expect(style.height).toBeGreaterThanOrEqual(44);
});
