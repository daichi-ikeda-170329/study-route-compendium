/**
 * フッターのリンクが 1 か所（build/lib/parts.mjs の FOOTER_LINKS）から出ていることを検査する。
 * 2026-09-10 まで手書き HTML には「詳細検索」が無かった（仕様書 2.4）。
 * 学習の記録（/progress/）は 2026-12-06 に廃止した。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './helpers.mjs';

const { FOOTER_LINKS, COPYRIGHT_YEAR, footer } = await import('../build/lib/parts.mjs');
const { TARGETS, applyToSource } = await import('../build/apply-footer.mjs');

test('FOOTER_LINKS に詳細検索があり、廃止した学習の記録は無い', () => {
  const hrefs = FOOTER_LINKS.site.map(l => l.href);
  assert.ok(hrefs.includes('/search/'));
  assert.ok(!hrefs.includes('/progress/'), '学習の記録は廃止した');
  assert.equal(FOOTER_LINKS.legal.length, 7, '信頼性ページは 7 つ');
  assert.ok(FOOTER_LINKS.legal.some(l => l.href === '/contact/'), 'お問い合わせへの導線が全ページのフッターに要る');
});

test('手書き HTML 9 枚のフッターは FOOTER_LINKS と一致している', () => {
  assert.equal(TARGETS.length, 9);
  for (const t of TARGETS) {
    const src = fs.readFileSync(path.join(ROOT, t.rel), 'utf8');
    assert.equal(applyToSource(src, t.item), src, `${t.rel}: node build/apply-footer.mjs を流す`);
    for (const l of [...FOOTER_LINKS.site, ...FOOTER_LINKS.legal]) {
      assert.ok(src.includes(`href="${l.href}"`), `${t.rel}: ${l.href} へのリンクが無い`);
    }
  }
});

test('学習の記録（/progress/）の名残がサイトに無い', () => {
  assert.ok(!fs.existsSync(path.join(ROOT, 'progress')), 'progress/ を消す');
  for (const t of TARGETS) {
    const src = fs.readFileSync(path.join(ROOT, t.rel), 'utf8');
    assert.ok(!src.includes('/progress/'), `${t.rel}: /progress/ へのリンクが残っている`);
    assert.ok(!src.includes('progress.js'), `${t.rel}: progress.js を読み込んでいる`);
    assert.ok(!src.includes('refine.js'), `${t.rel}: refine.js を読み込んでいる`);
  }
});

test('実行時の年が変わってもフッターの著作権表示と出力が変わらない', () => {
  const counts = {
    english: 100, japanese: 80, math: 90, science: 70, social: 60, joho: 20, shoron: 10,
  };
  const before = footer('english', counts);
  const RealDate = globalThis.Date;
  class FakeDate extends RealDate {
    constructor(...args) {
      super(...(args.length === 0 ? ['2031-06-15T00:00:00Z'] : args));
    }
    static now() {
      return RealDate.parse('2031-06-15T00:00:00Z');
    }
  }
  globalThis.Date = FakeDate;
  try {
    assert.equal(new Date().getFullYear(), 2031, '差し替えた Date が 2031 年を返すこと');
    const after = footer('english', counts);
    assert.equal(after, before);
    assert.ok(after.includes(`&copy; ${COPYRIGHT_YEAR} ルート大全`));
    assert.ok(after.includes('&copy; 2026 ルート大全'));
  } finally {
    globalThis.Date = RealDate;
  }
});
