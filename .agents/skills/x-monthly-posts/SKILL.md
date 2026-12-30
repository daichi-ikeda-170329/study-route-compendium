---
name: x-monthly-posts
description: ルート大全の X（@route_taizen）の翌月分の投稿文を、前月までの実績を分析してから 1 か月分まとめて書く。池田さんが月末に「新しい投稿を作成して」「来月の X の投稿を作って」「X の投稿文をお願い」と頼んだら起動する。自動生成はしない。
---

# x-monthly-posts — ルート大全の X 月次投稿作成

**自動実行はしない。** 月末に池田さんから依頼されたときだけ、前月までの実績を実測し、効いた型を増やして翌月全日分の投稿文を書くスキル（予約投稿の貼り付けは本人）。

- 出力先: `docs/x-posts/YYYY-MM.md`（書式は `docs/x-posts/2026-10.md` 準拠）
- 運用設計: `docs/x-account-plan.md`（特に 14 節の決定 5〜7）

## 1. 守る条件（予約投稿で完結させる）

- **1 日 1 本・月の全日分**: 見出しは `### M/D(曜) HH:MM — 型 — 内容`、直後に本文のコードブロックを 1 つ置く。
- **URL 必須**: 本文末尾に自サイト URL を 1 本入れる（`docs/x-account-plan.md` 6 節の型別 utm 付き。例: `rt_a_catalog`）。
- **予約非対応の形式を使わない**: 返信・スレッド・アンケートは禁止。参加を促す場合は「リプで◯◯とだけ教えてください」とする。
- **文字数制限**: 280 以内（全角 2・半角 1・URL 一律 23）。`build/gen-x-posts.mjs` の `weightedLen` で確認する。
- **事実と数値の厳密化**:
  - 難易度・時間・問題数・ルート本数と位置は**書籍ページの表示から写す**（ルート本数は「◯◯の志望校別ルート N 本のうち M 本の本編」の N・M、全科目段階数は各科目 `stages.json` の `stages` 項目数合計）。
  - 試験日程など外部事実は一次情報（大学入試センター等）で確認し、出典をファイル冒頭へ書く。
  - 古い冊数を書かない（`npm test` の冊数検査に落ちる）。
  - 個別ページの無い本（`build/lib/book-page.mjs` の `hasBookPage()` が偽。評価準備中の本と、`build/data/book-page-consolidation.json` に載せた本）を取り上げない。書籍ページの表示から写せる数字が無く、URL も一覧の行になる。`build/gen-x-posts.mjs` が出す A・E・F 型は自動で除いている。
- **中立表現**: 特定の本・講師・予備校を否定せず「合う人／合わない人」で書く（運用設計 13 節）。

## 2. 作成手順

### ステップ 1: 前月の実績を実測する（推測で埋めない）

1. **各投稿の表示回数**: ルート大全は個人の案件のため、個人用 Chrome プロファイル（Claude Code は Claude in Chrome。手順は `browse` スキル）で `https://x.com/route_taizen` を開く。仮想スクロールで長いループの JS は 45 秒で固まるため、**1 回 8 スクロールまでに分けて `window.__seen` に蓄積し、何度か呼ぶ**。

```js
window.__seen = window.__seen || new Map();
for (let i = 0; i < 8; i++) {
  document.querySelectorAll('article').forEach(a => {
    const t = a.querySelector('time')?.getAttribute('datetime') || '';
    const txt = (a.querySelector('[data-testid="tweetText"]')?.innerText || '').slice(0, 30).replace(/\n/g, ' ');
    const g = a.querySelector('[role="group"]')?.getAttribute('aria-label') || '';
    window.__seen.set(t + txt, `${t.slice(0, 10)} | ${txt} | ${g}`);
  });
  window.scrollBy(0, 700);
  await new Promise(r => setTimeout(r, 800));
}
[...window.__seen.values()].sort().join('\n')
```

2. **フォロワー数**: プロフィール画面のスクリーンショットで確認する。
3. **返信件数**: `https://x.com/route_taizen/with_replies` で他者への返信件数を数える（伸ばす本命施策のため必須）。
4. **サイト流入**: Vault `00-Dashboard/ルート大全.md`（Deck が日次で更新）の「X 流入」「X 経由クリック」列を確認する。GA4 を開ける場合は `utm_campaign` 別も見る（**2026-09-19 以前は汚染されているため跨いで比較しない**）。
5. 前月ファイルの各投稿（型・テーマ・時刻・URL 有無）と表示回数を突き合わせる。

### ステップ 2: 分析する

- 型別・テーマ別に表示回数を並べる。フォロワー 2 桁のうちは 1 本ごとの差は偶然が大きいため、複数月で同じ傾向が続いたときだけ配分を変える。
- 確認の軸は「表示の多かった型とテーマ」「リプ・いいねが付いた投稿」「X からの流入があった日」の 3 点。
- 返信件数が 0 件なら、投稿配分を調整しても伸びない旨を最初に明記する。
- 分析結果は翌月ファイルの冒頭「前月の実測」「今月の方針」へ数値付きで書く。

### ステップ 3: 翌月の受験暦を確認する

一次情報で日付を確かめてから本文へ織り込む（共通テストの出願・訂正・受験票・本番・自己採点・リサーチ、国公立二次・私大の出願締切、模試返却時期、学年の節目）。本番までの残り日数は `node -e` で計算する。

### ステップ 4: 投稿文を書く

- 型の配分は分析に基づき決める（初期値は 2026-10 の配分: A 12・B 4・C 6・D 4・E 4・質問募集 1）。
- 過去月のファイルを `rg` で引き、同じ本・同じ対決の連続を避ける。
- A 型（図鑑カード）・E 型（データ事実）の下書きや候補データは `node build/gen-x-posts.mjs YYYY-MM` で生成できる。ただし `docs/x-posts/used.json` を書き換えるため、採用した本だけ残して `used.json` を整えるか出力を参考に手書きする。
- 固定ポストやプロフィールの修正提案があればファイル冒頭へ文面ごと書く。

### ステップ 5: 検証・コミット・確認事項への追記

```bash
node .agents/skills/x-monthly-posts/scripts/check-month.mjs YYYY-MM   # 全日・280 以内・URL 実在・返信/アンケート混入なし
npm run check:data && npm test && npm run check:site && npm run check:counts
```

すべて通ったらコミット・プッシュし、Vault `00-Dashboard/確認事項.md` の AI 節へ「翌月分を予約投稿する」を 1 行追加し、最初の投稿の日時を添える。

## 3. 最終報告

次の 4 点を報告する。

- **前月の実測**: フォロワー数・表示回数の上位／下位・返信件数・サイト流入
- **今月の変更点**: 分析を踏まえて変えた配分・方針
- **未確認事項**: 取得できなかった指標など
- **池田さんの作業**: 予約投稿・プロフィール修正・返信の案内
