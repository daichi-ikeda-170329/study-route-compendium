/**
 * 生成ページで共有する HTML パーツ（head・ヘッダー・フッター）。
 */
import path from 'path';
import { fileURLToPath } from 'url';
import { SUBJECTS, ORIGIN, X_HANDLE, esc } from './extract.mjs';
import { affiliateEnabled, amazonEnabled } from './load-subject-data.mjs';
import { ADSENSE_LIVE, adsenseLoader, adsensePrSentence } from './ads.mjs';
import { createRequire } from 'module';

/**
 * アフィリエイト ID が設定されているか。未設定のうちは広告表記を出さない
 * （未参加の状態で参加者の表記を出さないため）。ID を入れて再生成すれば戻る。
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
/** 共有の本文（X・LINE）。科目トップと同じ関数を使う */
const shareText = createRequire(import.meta.url)('../../assets/js/share-text.js');
const AFF = affiliateEnabled(ROOT);
/** Amazon アソシエイトの ID が入っているか。必須表記の出し分けに使う */
const AFF_AZ = amazonEnabled(ROOT);

/**
 * <head> の共通部分。
 * @param {object} o title/desc/url/ogImage/subject(色用)/noindex/jsonLd
 */
/**
 * アイコンの版。**アイコンの意匠を変えたら上げる。**
 *
 * アイコンは端末・ブラウザ・検索エンジンが長く覚えておくので、URL が同じだと
 * 古い意匠（2026-11 までの黒地に黄色）が出続ける。URL に版を付けて取り直させる。
 * 手書き HTML（ポータル・科目トップ・404）と manifest.webmanifest にも同じ版を書く。
 * そろっているかは test/icons.test.mjs が見る。作り方は build/gen-icons.mjs。
 */
export const ICON_VERSION = '20261206';

/** <head> に置くアイコンと manifest の行（生成ページ・手書き HTML で共通） */
export function iconLinks() {
  const v = `?v=${ICON_VERSION}`;
  return `<link rel="icon" href="/favicon.ico${v}" sizes="48x48">
<link rel="icon" href="/favicon.svg${v}" type="image/svg+xml">
<link rel="manifest" href="/manifest.webmanifest${v}">
<meta name="theme-color" content="#FFFFFF">
<link rel="apple-touch-icon" href="/assets/apple-touch-icon.png${v}">`;
}

export function head(o) {
  const img = o.ogImage || `${ORIGIN}/assets/ogp.png`;
  return `<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(o.title)}</title>
<meta name="description" content="${esc(o.desc)}">
<meta name="robots" content="${o.noindex ? 'noindex,follow' : 'index,follow,max-image-preview:large,max-snippet:-1'}">
<meta name="format-detection" content="telephone=no">
<link rel="canonical" href="${o.url}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="ルート大全">
<meta property="og:locale" content="ja_JP">
<meta property="og:title" content="${esc(o.ogTitle || o.title)}">
<meta property="og:description" content="${esc(o.desc)}">
<meta property="og:url" content="${o.url}">
<meta property="og:image" content="${img}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:site" content="@${X_HANDLE}">
<meta name="twitter:title" content="${esc(o.ogTitle || o.title)}">
<meta name="twitter:description" content="${esc(o.desc)}">
<meta name="twitter:image" content="${img}">
${iconLinks()}
<link rel="preconnect" href="https://images-fe.ssl-images-amazon.com">
<link rel="stylesheet" href="/assets/site.css">
<!-- 解析イベントの送信口。**search.js より先に読む**（allowlist を通らない
     送信が先に走らないようにするため）。defer どうしは文書の順に実行される。

     以前は defer を付けていなかった。科目トップのデータと描画コードが本文中の
     同期スクリプトで、読み込み直後に共有 URL の復元を記録していたためである。
     2026-09-05 に科目データを外へ出し、描画コードは
     assets/js/subject-<科目>.js（defer）＋ assets/js/subject-loader.js（fetch のあとに起動）
     になった。復元の記録は起動時に走るので、defer な analytics.js より必ずあとになる。
     RTAnalytics を使う箇所はすべて if (window.RTAnalytics) で守られており、
     クリックなどの操作時にしか呼ばれない。
     defer にすると、この 1 本だけで描画のブロックが約 300ms 減る（Lighthouse 実測）。 -->
<script src="/assets/js/analytics.js" defer></script>
<script src="/assets/js/search.js" defer></script>
<!-- 右下の「ルート相談」。中身（chat-engine.js と相談データ）は開いたときに読む -->
<script src="/assets/js/chat.js" defer></script>
${analytics()}${adsenseLoader() ? '\n' + adsenseLoader() : ''}`;
}

/**
 * Google アナリティクス 4。
 * 手書き HTML（ポータル・科目トップ・404）にも同じ測定 ID を直接書いてある。
 * ID を変えるときは `rg G-DQ5WFXEFMX` で全箇所を出してから直す。
 */
export const GA_ID = 'G-DQ5WFXEFMX';

/**
 * Consent Mode v2 の既定値（仕様書 5.3）。**gtag('config') と AdSense のタグより前に置く。**
 *
 * EEA・英国・スイスからのアクセスでは、同意が得られるまで解析・広告の Cookie を使わない
 * （region 付きの宣言が region 無しより優先される）。日本など他の地域は従来どおり。
 * この地域向けの同意バナーは置いていない（IP の地域を JS から判定できず、全員に出すと
 * 日本の読者の体験を落とすため）。代わりに /privacy/ に書いてある（build/content/legal.mjs）。
 *
 * 生成ページは analytics() の中に、手書き HTML（ポータル・科目トップ・404）は
 * build/apply-consent.mjs がマーカーの間に、同じこの文字列を書き込む。
 */
export const CONSENT_REGIONS = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT',
  'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'IS', 'LI', 'NO', 'GB', 'CH'];
export const CONSENT_DEFAULT = `/* 本番以外の閲覧と本番の自動点検から GA4 へ送らない。
   2026-09-18 に GA4 の直近 7 日が 2,294 ユーザー中 2,237 が Direct・1,428 が米国（GitHub Actions の
   E2E）で、実際の読者の数十倍の水増しになっていた。assets/js/analytics.js の開発判定は
   独自イベントにしか効かず、初期化時に自動で送られる page_view はここで止めるしかない */
if (location.hostname !== 'route-taizen.com' || navigator.webdriver === true) window['ga-disable-${GA_ID}'] = true;
window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('consent','default',{ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',analytics_storage:'denied',region:${JSON.stringify(CONSENT_REGIONS).replace(/"/g, "'")},wait_for_update:500});
gtag('consent','default',{ad_storage:'granted',ad_user_data:'granted',ad_personalization:'granted',analytics_storage:'granted'});`;

export function analytics() {
  const id = GA_ID;
  return `<!-- Google アナリティクス 4 -->
<script async src="https://www.googletagmanager.com/gtag/js?id=${id}"></script>
<script>
${CONSENT_DEFAULT}
gtag('js', new Date());
gtag('config', '${id}', {
  /* **共有 URL の query と hash を GA4 へ渡さない。**
     共有リンクは診断の回答（志望レベル・型・現在地）と、場合によっては志望校名を
     query に持つ。GA4 は既定でページ URL をそのまま送るので、ここで
     origin + pathname に差し替える。ページ単位の集計はこれで足りる。
     契約は docs/analytics-events.md */
  page_location: location.origin + location.pathname
});
</` + `script>`;
}

/**
 * ページ最上部の広告表記。掲載しているものだけを名指しする。
 * アフィリエイトも AdSense の配信も無い状態では出さない（未参加の表記を出さないため）。
 *
 * AdSense の一文は**配信しているあいだだけ**出す（ads.mjs の ADSENSE_LIVE）。
 * 所有権の確認だけの状態では出さない。文言は手書き HTML と同じ adsensePrSentence() から作る。
 *
 * **<aside> にする。** <div> のままだと本文がランドマークの外に置かれ、
 * 支援技術の「見出し・領域の一覧」からこの表記だけが漏れる
 * （axe の region 規則が全ページで moderate 違反を出していた）。
 *
 * @param {boolean} live AdSense の広告を配信しているか（テストで切り替えるための引数）
 */
export function prBarText(live = ADSENSE_LIVE) {
  const aff = AFF
    ? '<b>アフィリエイト広告</b>を利用しています。'
    : '';
  const ads = adsensePrSentence(live, { aff: AFF });
  if (!aff && !ads) return '';
  return `<aside class="pr-bar" aria-label="広告についてのお知らせ">当サイトは${aff}${ads}</aside>\n\n`;
}

/** 広告表示バー（ID 設定時のみ）+ 科目切り替えバー */
export function topBars(curDir) {
  const links = SUBJECTS.map(s =>
    `      <a class="xl" href="/${s.dir}/"${s.dir === curDir ? ' aria-current="page"' : ''}>${s.ja}</a>`
  ).join('\n');
  const pr = prBarText();
  return `${pr}<nav class="xbar" aria-label="科目切り替え">
  <div class="xbar__in">
    <a class="xbar__brand" href="/">
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M19 12H5m6-6-6 6 6 6" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
      ルート大全
    </a>
${links}
  </div>
</nav>`;
}

/** 科目色を帯びたヘッダー */
export function header(sub) {
  return `<header class="app-header">
  <div class="app-header__in">
    <a class="logo" href="/${sub.dir}/">
      <div class="logo__mark" aria-hidden="true">${sub.mark}</div>
      <div class="logo__txt"><b>${sub.full}</b><span>${sub.en} ROUTE</span></div>
    </a>
    <div class="rt-search" id="rtSearch" style="min-height:38px">
      <div class="rt-search__in">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="11" cy="11" r="7" stroke="currentColor" stroke-width="2"/><path d="m20 20-3.2-3.2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
        <input type="search" id="rtSearchInput" placeholder="参考書名で検索（全${SUBJECTS.length}科目）" autocomplete="off" spellcheck="false" role="combobox" aria-label="参考書を検索" aria-controls="rtSearchPop" aria-expanded="false" aria-autocomplete="list">
      </div>
      <div class="rt-search__pop" id="rtSearchPop" role="listbox" aria-label="検索候補"></div>
    </div>
    <div class="hdr-cta">
      <a href="/${sub.dir}/#catalog">参考書図鑑</a>
      <a href="/">全科目</a>
      ${sub.catalogOnly
    ? `<a class="primary" href="/${sub.dir}/books/">参考書一覧</a>`
    : `<a class="primary" href="/${sub.dir}/#route">ルートを作る</a>`}
    </div>
  </div>
</header>`;
}

/** 科目に属さないページ（全科目共通の記事など）のヘッダー */
export function portalHeader() {
  return `<header class="app-header">
  <div class="app-header__in">
    <a class="logo" href="/">
      <div class="logo__mark" aria-hidden="true">全</div>
      <div class="logo__txt"><b>ルート大全</b><span>ROUTE COMPENDIUM</span></div>
    </a>
    <div class="rt-search" id="rtSearch" style="min-height:38px">
      <div class="rt-search__in">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="11" cy="11" r="7" stroke="currentColor" stroke-width="2"/><path d="m20 20-3.2-3.2" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
        <input type="search" id="rtSearchInput" placeholder="参考書名で検索（全${SUBJECTS.length}科目）" autocomplete="off" spellcheck="false" role="combobox" aria-label="参考書を検索" aria-controls="rtSearchPop" aria-expanded="false" aria-autocomplete="list">
      </div>
      <div class="rt-search__pop" id="rtSearchPop" role="listbox" aria-label="検索候補"></div>
    </div>
    <div class="hdr-cta"><a href="/#subjects">科目から選ぶ</a><a class="primary" href="/">トップへ</a></div>
  </div>
</header>`;
}

/**
 * ページをそのまま共有する帯。LINE・X・リンクのコピー（ルートのページは画像も）を置く。
 *
 * 生成ページは静的なので、共有するものは「今見ている URL」で決まりきっている。
 * 本文は assets/js/share-text.js の compose() で組む（科目トップの共有と同じ関数）。
 * **受け取った側がリンクを開かなくても中身が分かるように**、ルートのページは本の並びを、
 * 書籍ページは役割と難易度を本文に入れる。
 *
 * - X: x.com/intent/post に本文・URL・ハッシュタグをすべて text= で渡す（改行位置を固定するため）
 * - LINE: 公式の URL スキーム line.me/R/share?text=（ログイン画面を挟まない）。押したときに本文もコピーする
 *
 * @param {object} o url: 共有する URL / text: 1 行目 / head: 帯の見出し /
 *                   items: 本文に並べる本の名前（任意） / meta: 本の後ろの 1 行（任意） / image: 画像の保存を出すか
 */
export function shareBar(o) {
  const c = shareText.compose({ head: o.text, items: o.items || [], meta: o.meta || '', url: o.url, via: X_HANDLE });
  const x = shareText.xURL(c.x, X_HANDLE);
  const line = shareText.lineURL(c.line);
  return `<div class="sharebar">
    <span class="sharebar__t">${esc(o.head)}</span>
    <div class="sharebar__btns">
    <a class="sharebar__b" href="${esc(line)}" target="_blank" rel="noopener noreferrer" data-rt-line="${esc(c.line)}">
      ${shareText.LINE_ICON}
      LINEで送る</a>
    <a class="sharebar__b" href="${esc(x)}" target="_blank" rel="noopener noreferrer">
      <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18.9 2H22l-7 8 8.2 12h-6.4l-5-7.3L5.9 22H2.8l7.5-8.6L2.4 2h6.6l4.5 6.6L18.9 2Zm-1.1 18h1.7L7.3 3.8H5.5L17.8 20Z"/></svg>
      Xに投稿</a>${o.image ? `
    <button class="sharebar__b" type="button" onclick="window.RTRouteImage &amp;&amp; RTRouteImage.save(this)">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 5h16v14H4zM4 15l5-5 4 4 3-3 4 4" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
      画像で保存</button>` : ''}
    <button class="sharebar__b" type="button" data-rt-copy="${esc(o.url)}">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M9 9h10v10H9zM5 15H4V4h11v1" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
      リンクをコピー</button>
    </div>
    <span class="sharebar__msg" role="status"></span>
  </div>
  <script>
  document.addEventListener("click", function (e) {
    var b = e.target.closest ? e.target.closest("[data-rt-copy],[data-rt-line]") : null;
    if (!b) return;
    var bar = b.closest(".sharebar");
    var msg = bar && bar.querySelector(".sharebar__msg");
    var show = function (t) {
      if (!msg) return;
      msg.textContent = t;
      setTimeout(function () { msg.textContent = ""; }, 4000);
    };
    var line = b.getAttribute("data-rt-line");
    var text = line || b.getAttribute("data-rt-copy");
    try {
      navigator.clipboard.writeText(text).then(
        function () { show(line ? "本文をコピーしました。LINE が開かないときは、トークに貼り付けて送れます" : "コピーしました"); },
        function () { if (!line) show("コピーできませんでした"); }
      );
    } catch (err) { if (!line) show("コピーできませんでした"); }
  });
  </` + `script>`;
}

/** パンくず（表示用）。JSON-LD 側は各ページで別に組む */
export function crumbs(items) {
  const parts = items.map((it, i) => {
    const last = i === items.length - 1;
    const node = last ? `<b>${esc(it.name)}</b>` : `<a href="${it.url}">${esc(it.name)}</a>`;
    return (i ? '<span class="sep">/</span>' : '') + node;
  }).join('\n    ');
  return `<nav class="crumbs" aria-label="パンくずリスト">\n    ${parts}\n  </nav>`;
}

/**
 * 信頼性ページ。全ページのフッターから同じ並びで出す。
 * 静的ページが正本で、科目トップのモーダルはここへ送る補助にすぎない。
 */
export const LEGAL_PAGES = [
  { slug: 'about', label: '運営者情報' },
  { slug: 'contact', label: 'お問い合わせ' },
  { slug: 'methodology', label: 'データの作り方' },
  { slug: 'privacy', label: 'プライバシーポリシー' },
  { slug: 'disclaimer', label: '免責事項' },
  { slug: 'ads', label: '広告について' },
  { slug: 'changelog', label: '更新履歴' },
];

/**
 * フッターのサイト内リンク。**生成ページ（footer()）と手書き HTML（build/apply-footer.mjs）の
 * 両方がここから組む。** 2026-09-10 まで手書きのポータル・科目トップ・404 には「詳細検索」
 * が無かった（仕様書 2.4）。学習の記録（/progress/）は 2026-12-06 に廃止した。
 *
 *   site  … サイトの機能・導線（どのページからも出す）
 *   legal … 信頼性ページ（LEGAL_PAGES と同じ並び）
 */
export const FOOTER_LINKS = {
  site: [
    { href: '/univ/', label: '志望校から探す' },
    { href: '/search/', label: '詳細検索' },
    { href: '/new/', label: '新刊' },
    { href: '/#faq', label: 'よくある質問' },
    { href: `https://x.com/${X_HANDLE}`, label: `X @${X_HANDLE}`, external: true },
  ],
  legal: LEGAL_PAGES.map(p => ({ href: `/${p.slug}/`, label: p.label })),
};

/** フッターのリンク 1 本。外部リンクは別タブで開き、X には rel="me" を付ける */
export function footerLink(l) {
  const rel = l.external ? ` target="_blank" rel="noopener noreferrer${/x\.com/.test(l.href) ? ' me' : ''}"` : '';
  return `<a href="${l.href}"${rel}>${l.label}</a>`;
}

/**
 * Amazon アソシエイトの運営規約が求める表記。
 * amazonTag が入っているときだけ出す（未参加の状態で参加者の表記を出さない）。
 * 表示名はアソシエイトの登録名。リポジトリからは分からないのでサイト名を使う。
 */
export const AMAZON_NAME = 'ルート大全';
export function amazonDisclosure() {
  return AFF_AZ
    ? `Amazon のアソシエイトとして、${AMAZON_NAME}は適格販売により収入を得ています。`
    : '';
}

/** 著作権表示の年。実行日で生成物が変わらないように、公開開始年のまま固定する */
export const COPYRIGHT_YEAR = 2026;

/** フッター。counts は {dir: 冊数} */
export function footer(curDir, counts) {
  const items = SUBJECTS.map(s =>
    `      <a href="/${s.dir}/" style="--fsc:${s.color}"${s.dir === curDir ? ' aria-current="page"' : ''}>
        <span class="fs-mark" aria-hidden="true">${s.mark}</span>
        <span class="fs-txt"><b>${s.full}</b><span>${counts[s.dir]}冊</span></span>
      </a>`
  ).join('\n');
  return `<footer class="site-foot">
  <div class="site-foot__in">
    <div class="foot-subjects__t">ほかの科目</div>
    <div class="foot-subjects__list">
${items}
    </div>
    <div class="foot-links">
      <a href="/">ルート大全 トップ</a>
${curDir ? `      <a href="/${curDir}/">参考書図鑑</a>
      <a href="/${curDir}/books/">参考書一覧</a>${SUBJECTS.find(s => s.dir === curDir)?.catalogOnly ? '' : `
      <a href="/${curDir}/routes/">志望校別ルート</a>
      <a href="/${curDir}/guides/">参考書の選び方</a>`}` : `      <a href="/#subjects">科目から選ぶ</a>
      <a href="/#catalog">参考書から探す</a>
      <a href="/guides/">参考書の選び方</a>`}
${FOOTER_LINKS.site.map(l => `      ${footerLink(l)}`).join('\n')}
    </div>
    <nav class="foot-links foot-links--legal" aria-label="サイトの表記">
${FOOTER_LINKS.legal.map(l => `      ${footerLink(l)}`).join('\n')}
    </nav>
    <div class="foot-legal">
      <b>ルート大全</b> — 大学受験 参考書ルート&amp;図鑑<br>
      掲載している難易度・到達偏差値・想定学習時間は<a href="/methodology/">編集部の推定値</a>であり、学習成果を保証するものではありません。講師名を冠したルートは当サイトが独自に構成したもので、講師本人・所属予備校・出版社の推奨や監修ではありません。書影は Amazon 等が提供する商品画像 URL を参照して表示しています。<br>
      ${AFF ? '当サイトはアフィリエイト広告を利用しています。' : ''}${amazonDisclosure()}<br>
      &copy; ${COPYRIGHT_YEAR} ルート大全
    </div>
  </div>
</footer>`;
}

/** JSON-LD の script タグ（終了タグは分割して埋め込み事故を防ぐ） */
export function jsonLd(data) {
  return `<script type="application/ld+json">\n${JSON.stringify(data, null, 1)}\n</` + `script>`;
}

/** パンくずの JSON-LD */
export function breadcrumbLd(items, id) {
  return {
    '@type': 'BreadcrumbList',
    '@id': id,
    itemListElement: items.map((it, i) => ({
      '@type': 'ListItem', position: i + 1, name: it.name, item: it.absUrl,
    })),
  };
}
