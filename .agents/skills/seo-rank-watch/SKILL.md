---
name: seo-rank-watch
description: route-taizen.com の検索順位を継続的に改善する。1 位を取れそうなキーワードを 1 つ選び、検索ニーズに答える改善を 1 つ行い、7 日間観察して実測で判定する。「SEO 改善」「順位を上げて」「seo-rank-watch」「検索順位を見て」と言われたら起動する。
---

# seo-rank-watch — 検索順位の継続改善

対象サイト: https://route-taizen.com （GitHub Pages。`main` への push で公開）

**1 回の実行で改善するキーワードは必ず 1 つだけ。**「測定・1 位に近い語を 1 つ選定・検索意図を分析・改善・7 日観察・実測判定」のサイクルを 1 位達成まで繰り返す。

## 1. データと状態

| ファイル | 役割 |
|---|---|
| `data/seo/watchwords.json` | 監視キーワード・対象ページ・優先度 |
| `data/seo/rank-history.json` | 順位履歴（**追記専用**） |
| `data/seo/improvement-log.json` | 改善履歴・`status`・`nextReviewDate` |

| `status` | 意味 |
|---|---|
| `active` | 改善候補 |
| `observing` | 改善後 7 日間の観察中（**`nextReviewDate` まで再改善禁止**） |
| `achieved` | 1 位達成（監視のみ） |

## 2. スクリプトと順位の取り方

```bash
# 今日触ってよいキーワードを一覧する（最初に必ず実行）
node .agents/skills/seo-rank-watch/scripts/status.mjs --repo .

# GSC から順位を取得（認証未設定なら終了コード 2）
node .agents/skills/seo-rank-watch/scripts/fetch_gsc_ranks.mjs --repo . --append  # 既定 28 日窓で追記
node .agents/skills/seo-rank-watch/scripts/fetch_gsc_ranks.mjs --repo . --days 7  # 7 日窓で表示のみ

# WebSearch で目視した順位を追記
echo '[{"keyword":"青チャート Focus Gold どっち","rank":3,"url":"https://route-taizen.com/math/guides/ao-vs-fg/"}]' \
  | node .agents/skills/seo-rank-watch/scripts/record_ranks.mjs --repo . --source websearch
```

- **原則は Google Search Console（GSC）を正とする。** `fetch_gsc_ranks.mjs` が終了コード 2（認証未設定）で止まるときのみ WebSearch の概算を使う。
- `rank: null` かつ `impressions: 0` は未インデックスとは限らないため、必要に応じて WebSearch で確認する。
- 改善効果の判定には 28 日平均ではなく **7 日窓（`--days 7`）** を使う。
- `fetch_gsc_ranks.mjs` を実データで初回実行するときは、終了コードと出力を必ず目視確認する（`rank-history.json` に `"source": "gsc"` が無ければ未疎通）。

GSC 有効化（運営者作業）:
1. Google Cloud で Search Console API を有効化し、サービスアカウントの JSON 鍵を発行する。
2. Search Console の `route-taizen.com` プロパティへサービスアカウントを**制限付きユーザー**で追加する。
3. 鍵を `private/gsc-service-account.json`（`.gitignore` 済み）へ置くか、環境変数 `GSC_SERVICE_ACCOUNT_JSON` に鍵ファイルのパスを渡す。

## 3. 実行手順

### ステップ 1: 順位を測る

`status.mjs` で現状を確認し、GSC または WebSearch で順位を取得・追記して前回からの変動を見る。

### ステップ 2: 7 日経過した改善をレビューする

`nextReviewDate <= 今日` のキーワードを **7 日窓** で判定し、`improvement-log.json` へ記録する。

| 結果 | 更新後の `status` |
|---|---|
| 1 位 | `achieved` |
| 改善したが 1 位未達 | `active`（次回も同じ方向で深掘り） |
| 効果なし | `active`（**次回は前回と異なる改善手法を採る**） |

### ステップ 3: 今日改善するキーワードを 1 つ選ぶ

`observing` と `achieved` を除き、次の優先順で **1 つだけ** 選ぶ。

1. 2〜10 位かつ `impressions` あり（1 位に近い語を優先）
2. 11〜20 位かつ `impressions` が多い
3. 改善したが 1 位未達／効果なし
4. 高優先度の `rank: null`
5. GSC で見つかった有望な未登録クエリ

**候補が無ければ順位チェックと報告だけで終了し、無理に対象を作らない。**

### ステップ 4: 検索ニーズを分析する

改善前に次の 4 点を必ず済ませる（SEO のために文字量を水増しせず、検索ユーザーが求める情報を足す）。

1. 「誰が・何を知りたくて検索しているか」を 1〜2 文で定義する。
2. WebSearch で上位 1〜3 ページを確認する。
3. 上位ページと対象ページを比較する。
4. 検索ニーズに対する不足情報をギャップとして特定する。

### ステップ 5: 1 キーワードだけ改善・ビルド・検証する

ギャップに応じて必要な施策だけ実装する（`title`・`description`・導入文・FAQ・不足コンテンツ・実データ・ユーザー導線に沿った記事・大学別ページ・参考書詳細ページを相互に結ぶ内部リンク）。

- **正本だけ編集する**: 科目データは `data/subjects/<科目>/`、記事本文は `build/content/`（`articles.mjs` 等）、台帳は `build/data/`。**生成 HTML（`<科目>/guides/<slug>/` 等）は直接編集しない**（配置は README「ディレクトリの要点」参照）。
- `npm run build` を生成差分が収束するまで実行（通常 2 回）し、次をすべて通す。

```bash
npm run check:data
npm test
npm run check:site
npm run check:counts
```

- 引数なしの `npm run check:links` は全冊の外部リンクを Amazon・楽天へ問い合わせる週次 CI 用ジョブ（`build/check-links.mjs` 冒頭参照）のため流さない。記事編集で見るべきは内部リンクのみ。

### ステップ 6: 改善を記録して 7 日待つ

`improvement-log.json` へ記録し、`data/seo/*.json` の変更をコミットする。

```json
{
  "keyword": "<キーワード>",
  "targetPath": "<対象パス>",
  "status": "observing",
  "nextReviewDate": "<今日+7日>",
  "actions": [{
    "date": "<YYYY-MM-DD>",
    "rankAtAction": 4.2,
    "rankSource": "websearch",
    "needs": "<検索ニーズ>",
    "done": "<実施した改善内容>"
  }]
}
```

## 4. 最終報告

次の 6 点を簡潔に報告する。**順位改善を予測で断定せず、変更内容と次回の実測判定を明記する。**

- 前回から大きく変動したキーワード
- 今回実施した効果判定
- 今回選んだキーワードと選定理由
- 分析した検索ニーズ
- 実施した改善内容
- `observing` 中のキーワードと `nextReviewDate`

## 5. してはいけないこと

- Google SERP を独自スクリプトでスクレイピングする（GSC または WebSearch を使う）
- 1 回で 2 キーワード以上を改善する
- `observing` の 7 日間クールダウンを破る
- `rank-history.json` の過去データを書き換える（`record_ranks.mjs` が同日二重記録を拒否する）
- 認証キーや秘密情報を出力・コミットする
- `noindex` や大規模構造変更を承認なしで適用する
- 改善効果を断定する、候補が無いのに無理に編集する
- **生の検索クエリをリポジトリへ書き込む**（記録するのは `watchwords.json` 登録済み語のみ。GSC 未登録クエリは画面出力にとどめる。根拠: `docs/kpi-import-guide.md` 2 節）
