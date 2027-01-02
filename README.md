# ルート大全

大学受験の参考書 1,618 冊を科目別に図鑑化し、志望校から逆算した参考書ルートを提示する無料サイト。

## 概要

- **公開 URL**: https://route-taizen.com/
- **対象と範囲**: 英語・国語・数学・理科・社会の 5 科目で「参考書図鑑」と「参考書ルート」を提供し、情報・小論文の 2 科目で参考書図鑑と書籍詳細ページを提供する
- **2 層構造**: 科目トップ（`<科目>/index.html`）は 1 枚の HTML で、事前描画と配信 JSON を使って図鑑・ルート・診断・学習ガイドを切り替える。書籍・志望校別ルート・大学別・記事などの生成ページは、`data/subjects/<科目>/` から `build/` が自動出力する
- **収益・ライセンス**: 書籍リンク（Amazon・楽天）と Google AdSense で運営する。コードとマークアップは MIT（[`LICENSE`](LICENSE)）、文章と評価データは著作権を留保する（[`data/LICENSE.md`](data/LICENSE.md)）

### 収録数（合計 1,618 冊）

| 科目 | ディレクトリ | 収録冊数 |
|---|---|---|
| 英語 | `english/` | 301 |
| 国語 | `japanese/` | 231 |
| 数学 | `math/` | 185 |
| 理科 | `science/` | 411 |
| 社会 | `social/` | 349 |
| 情報 | `joho/` | 35 |
| 小論文 | `shoron/` | 106 |
| 合計 | — | 1,618 |

冊数は `data/subjects/<科目>/books.json` のレコード数で、`npm run check:counts`（`build/apply-count.mjs --check`）がポータル・科目トップ・この表との一致を検証する。

## 主な機能

- **参考書図鑑・詳細ページ**: 市販の参考書を難易度・役割・接続関係で整理し、1 冊ごとの解説と関連書籍を表示。評価準備中の本と、ルートに載らず検索経由でも読まれていない本は個別ページを作らず、図鑑の一覧（`<科目>/books/`）に書誌をまとめる（判定は `build/lib/book-page.mjs`、まとめる対象の本の一覧は `build/data/book-page-consolidation.json`）
- **志望校別参考書ルート・3 分診断**: 志望校と現在地から逆算した学習ルートを提示し、URL で共有可能
- **横断検索・比較・大学別ページ**: 科目横断の書籍検索、書籍比較、大学別対策ページ、新刊・学習ガイドを提供
- **静的ビルドと品質検査**: データの正本は `data/subjects/<科目>/` だけとし（`loadSubjectData` で読み込む）、データ検証・HTML 生成・冊数整合・E2E / アクセシビリティ検査を一貫して実行

## 構成

| パス | 中身 | 編集 |
|---|---|---|
| `data/subjects/<科目>/` | 科目データの正本（`books.json`・`routes.json`・`universities.json` ほか） | 手で編集 |
| `build/` | 生成・検査スクリプト（入口は `build/all.mjs`）と本文 `build/content/`・台帳 `build/data/` | 手で編集 |
| `index.html` / `<科目>/index.html` | ポータル・科目トップのマークアップ（書き込み区間は触らない） | 手で編集 |
| `assets/js/`・`assets/css/` | 科目トップの描画・共有・検索・比較コード（配信 JSON は `assets/generated/` に生成） | 手で編集 |
| `<科目>/books/`・`univ/`・`guides/` ほか | スクリプトが生成する静的 HTML ページ群 | 生成（手動編集不可） |
| `dist/` | GitHub Pages（`pages.yml`）が配信する公開用の写し | 生成 |
| `test/` / `e2e/` | ユニットテスト / Playwright による E2E とアクセシビリティ検査 | 手で編集 |
| `docs/` | 設計・データモデル・運用・テスト・運営者手動設定の記録 | 手で編集 |

## 動かし方

ビルドの入口は `build/all.mjs` に統一されている。データを変えたときは差分が出なくなるまで流す（通常 2 回）。

```bash
npm ci
npm run build              # データ検証 → 生成 → 冊数 → sitemap → OGP → 公開用 dist/
npm run build -- --no-ogp  # OGP 画像生成を省略
npm run check:generated    # 生成物とのずれを確認
npm run serve              # 手元確認用 HTTP サーバー（file:// は使わない）
```

push 前の検査コマンド:

```bash
npm run check:data         # データの形・ISBN・出典台帳の検証
npm test                   # ユニットテスト（test/*.test.mjs）
npm run check:site         # データと出力 HTML の検査
npm run check:counts       # 収録冊数の整合チェック
npm run test:e2e           # E2E とアクセシビリティ（UI 変更時）
```

## 関連ドキュメント

- [アーキテクチャとビルド順序](docs/architecture.md)
- [データモデルと各項目の型](docs/data-model.md)
- [運用手順（更新・新刊・アフィリエイト・OGP・DNS）](docs/operations.md)
- [共有 URL スキーマ](docs/sharing.md)
- [テスト一覧と実行タイミング](docs/testing.md)
- [配信ランブック（反映・切り分け・切り戻し）](docs/deployment-runbook.md)
- [文章スタイルガイド](docs/style-guide.md)
- [データ品質レポート（生成物）](docs/data-quality.md)
- [運営者の残作業と改修時に守ること](docs/remediation-progress.md)
- [運営者が行う手動設定（Search Console・GA4・AdSense・ライセンス等）](docs/owner-manual-setup.md)
- [変更の進め方](CONTRIBUTING.md)
- [セキュリティ報告](SECURITY.md)
- [AI エージェント向け開発メモ](CLAUDE.md)
