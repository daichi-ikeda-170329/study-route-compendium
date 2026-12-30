/**
 * 信頼性ページ（/about/ /contact/ /privacy/ /disclaimer/。build/generate-legal.mjs と build/content/legal.mjs）の検査。
 *
 * 2026-12-30 の改訂で守ること。
 *   - /about/ の運営者の経歴は、本人が出してよいとした 2 つの事実だけ（理工系の学部の現役大学生／個別指導塾と
 *     オンライン家庭教師で教える仕事）。「塾や予備校、出版社とは関係がありません」は経歴と矛盾して読めるので
 *     「塾・予備校・出版社はこのサイトの運営や掲載内容に関わっていません」に直した
 *   - /about/ の件数（難易度・照合・大学の出典）は生成時に収録データから数える。手で書いた数字を置かない
 *   - お問い合わせの主な窓口は Google フォーム（外部リンク）。X は従の窓口
 *   - /privacy/ に、フォームで受け取る内容と使い道を書く（決めていないこと＝保存期間などは書かない）
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './helpers.mjs';

const { PAGES, CONTACT_FORM_URL } = await import('../build/content/legal.mjs');
const { SUBJECTS } = await import('../build/lib/extract.mjs');
const { loadSubjectData } = await import('../build/lib/load-subject-data.mjs');
const { verificationOf } = await import('../build/lib/verification.mjs');
const { isProvisional } = await import('../build/lib/newbooks.mjs');

const read = (slug) => fs.readFileSync(path.join(ROOT, slug, 'index.html'), 'utf8');
const main = (html) => (html.match(/<main[\s\S]*?<\/main>/) || [''])[0];
const text = (html) => main(html).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
const FORM_A = `<a href="${CONTACT_FORM_URL}" target="_blank" rel="noopener noreferrer">`;

test('/about/ に運営者の 2 つの事実と直した文があり、古い文が無い', () => {
  const t = text(read('about'));
  assert.match(t, /理工系の学部に在籍する現役の大学生/);
  assert.match(t, /個別指導塾とオンライン家庭教師で、受験生を教える仕事をしています/);
  assert.match(t, /塾・予備校・出版社はこのサイトの運営や掲載内容に関わっていません/);
  for (const old of ['塾や予備校、出版社とは関係がありません', '塾・予備校・出版社との関係はなく', '提携関係もありません']) {
    assert.ok(!t.includes(old), `古い文が残っている: ${old}`);
  }
  // 本人が出してよいとしたのは上の 2 つだけ。氏名・大学名・年数・人数・実績を書かない
  assert.doesNotMatch(t, /指導歴|年以上|名以上|人以上|合格実績|勤務/);
  assert.match(t, /実名・大学名・顔写真は公開していません/);
});

test('/about/ の件数は収録データから数えた値と一致する', () => {
  /* 数え方は build/lib/about-stats.mjs の aboutStats() のコメントと同じ。ここでは台帳を直接数え直す */
  const st = { books: 0, rated: 0, provisional: 0, verified: 0, partial: 0, unverified: 0, notApplicable: 0 };
  for (const s of SUBJECTS) {
    for (const b of loadSubjectData(ROOT, s.dir).books) {
      st.books++;
      st[isProvisional(b) ? 'provisional' : 'rated']++;
      st[verificationOf(s.dir, b).status]++;
    }
  }
  const slugs = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, 'build/data/university-slugs.json'), 'utf8')).universities.map(u => u.slug));
  const src = Object.entries(JSON.parse(fs.readFileSync(path.join(ROOT, 'build/data/university-sources.json'), 'utf8')).universities)
    .filter(([k]) => slugs.has(k));
  const ex = Object.entries(JSON.parse(fs.readFileSync(path.join(ROOT, 'build/data/university-exams.json'), 'utf8')).universities)
    .filter(([k]) => slugs.has(k));
  const want = {
    rated: st.rated, provisional: st.provisional, books: st.books,
    verified: st.verified, partial: st.partial, unverified: st.unverified, notApplicable: st.notApplicable,
    uniPages: slugs.size, uniSourced: src.length,
    facultyRows: src.reduce((a, [, u]) => a + (u.faculties || []).length, 0),
    examUnis: ex.length, examSubjects: ex.reduce((a, [, u]) => a + Object.keys(u.subjects).length, 0),
  };
  assert.equal(st.verified + st.partial + st.unverified + st.notApplicable, st.books);
  assert.equal(st.rated + st.provisional, st.books);

  const t = text(read('about'));
  const n = (re) => {
    const m = t.match(re);
    assert.ok(m, `/about/ に ${re} が無い`);
    return Number(m[1].replace(/,/g, ''));
  };
  const got = {
    rated: n(/難易度を付けているのは ([\d,]+) 冊/),
    provisional: n(/比べる材料が足りない ([\d,]+) 冊は数字を置かず/),
    books: n(/([\d,]+) 冊のうち、出典と確認日を記録したもの/),
    verified: n(/出典と確認日を記録したものが ([\d,]+) 冊/),
    partial: n(/一部の項目だけ確かめたものが ([\d,]+) 冊/),
    unverified: n(/まだ確かめていないものが ([\d,]+) 冊/),
    notApplicable: n(/ほかの ([\d,]+) 件は、志望校の過去問のように/),
    uniPages: n(/大学別ページを作っている ([\d,]+) 校/),
    uniSourced: n(/校のうち ([\d,]+) 校は、大学公式の入試情報で/),
    facultyRows: n(/学部と方式の組み合わせで ([\d,]+) 行/),
    examUnis: n(/また ([\d,]+) 校は、大学が公表した入試問題/),
    examSubjects: n(/科目別に数えて ([\d,]+) 件/),
  };
  assert.deepEqual(got, want, '生成物が古ければ node build/generate-legal.mjs を流す');
  // 定義と手順への具体的な案内
  assert.match(main(read('about')), /<b>難易度の付け方<\/b>[^<]*<a href="\/methodology\/">データの作り方<\/a>/);
  assert.match(main(read('about')), /<b>誤りを直す手順<\/b>[\s\S]*?<a href="\/changelog\/">更新履歴<\/a>/);
});

test('件数を渡さずに本文を組もうとすると止まる（件数の節が黙って抜けない）', () => {
  assert.throws(() => PAGES({ total: 1, unis: 1, subjects: {}, xHandle: 'x' }), /ctx\.stats/);
});

test('/contact/ はフォームを主な窓口として外部リンクで載せ、X を従の窓口に残す', () => {
  const html = main(read('contact'));
  assert.ok(html.includes(FORM_A), 'フォームへの外部リンク（target="_blank" rel="noopener noreferrer"）が無い');
  assert.doesNotMatch(html, /<iframe/, 'フォームを埋め込んでいる');
  const lead = (html.match(/<p class="art-lead">([\s\S]*?)<\/p>/) || [, ''])[1];
  assert.ok(lead.indexOf(CONTACT_FORM_URL) >= 0 && lead.indexOf(CONTACT_FORM_URL) < lead.indexOf('https://x.com/'), 'リードでフォームが X より先に出ていない');
  assert.doesNotMatch(text(read('contact')), /窓口はここ 1 つです/);
  assert.match(text(read('contact')), /用件・本文、対象のページの URL または参考書名（任意）と、返信を希望する場合のメールアドレス（任意）/);
});

test('/about/ と /disclaimer/ の連絡先の文もフォームを主にする', () => {
  for (const slug of ['about', 'disclaimer']) {
    const html = main(read(slug));
    assert.ok(html.includes(FORM_A), `${slug}: フォームへのリンクが無い`);
    assert.doesNotMatch(text(read(slug)), /までお願いします|\)までご連絡ください|）までご連絡ください/, `${slug}: X だけを窓口にした文が残っている`);
  }
});

test('/privacy/ にフォームで受け取る内容と使い道があり、「フォームを設置していません」が無い', () => {
  const t = text(read('privacy'));
  assert.match(t, /お問い合わせフォームで受け取る情報/);
  assert.match(t, /Google LLC が提供する Google フォーム/);
  assert.match(t, /用件・本文、対象のページの URL または参考書名（任意）と、返信を希望する場合に入力いただくメールアドレス（任意）/);
  assert.match(t, /お問い合わせへの返信と、掲載内容の修正に使います/);
  assert.doesNotMatch(t, /個人情報を入力するフォームを設置していません/);
  assert.doesNotMatch(t, /保存期間/, '決めていない保存期間を書いている');
  assert.ok(main(read('privacy')).includes(FORM_A));
});
