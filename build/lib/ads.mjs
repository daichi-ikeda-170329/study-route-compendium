/**
 * Google AdSense。広告の出力はこのファイル 1 か所で決まる。
 *
 * ADSENSE_CLIENT が空のあいだは、ローダーも広告枠も一切出力しない。
 * 未承認の状態で広告関連の記述をページに残さないため（アフィリエイト ID と同じ考え方）。
 *
 * ID の書き換えは手でやらない。`node build/apply-adsense.mjs <ca-pub-…>` が
 * このファイルと手書き HTML 7 枚、ads.txt をまとめて更新する。
 */

/** AdSense のパブリッシャー ID（例 "ca-pub-1234567890123456"）。空なら広告を出さない */
export const ADSENSE_CLIENT = 'ca-pub-4704595822429716';
/** 承認前は所有権の確認だけにする。承認後は apply-adsense.mjs <ID> で有効化する。 */
export const ADSENSE_SERVING = false;

/**
 * 手動で貼る広告ユニットのスロット ID。AdSense の管理画面で
 * 「広告ユニットごと」→「ディスプレイ広告」を作ると発行される 10 桁の数値。
 * 空のままなら、その位置には何も出さない（自動広告だけが動く）。
 */
export const AD_SLOTS = {
  inArticle: '',   // 本文の途中（記事・書籍ページ）
  bottom: '',      // 本文の終わり（全生成ページ）
};

/** AdSense の ID が入っているか（所有権の確認だけの状態も含む） */
export const ADSENSE = Boolean(ADSENSE_CLIENT);

/**
 * 広告を実際に配信している状態か。**読者に見せる AdSense の記述はこれで出し分ける。**
 *
 * ADSENSE（ID が入っているか）で出し分けると、所有権の確認だけ（メタタグと ads.txt）の
 * あいだも「AdSense の広告を掲載することがあります」「広告で運営費をまかなっています」と
 * 書くことになり、実態と合わない（2026-12 に審査で 4 回落ちた時点でこの状態だった）。
 */
export const ADSENSE_LIVE = ADSENSE && ADSENSE_SERVING;

/**
 * ページ最上部の広告表記（PR バー）のうち、AdSense の一文。
 * **生成ページ（parts.mjs の prBarText）と手書き HTML（apply-adsense.mjs が書き込む）が
 * 同じこの関数から作る。** 片方だけ文言を変えると食い違うため。
 *
 * 「掲載しています」ではなく「掲載することがあります」。広告ユニットを 1 つも
 * 置いていない状態や、自動広告が出ないページでも事実に反しないため。
 *
 * @param {boolean} live 広告を配信しているか。配信していなければ空文字
 * @param {{aff?: boolean}} [opt] aff … 直前にアフィリエイトの文があるか（あれば「また、」で続ける）
 */
export function adsensePrSentence(live = ADSENSE_LIVE, { aff = true } = {}) {
  if (!live) return '';
  return `${aff ? 'また、' : ''}Google AdSense の<b>第三者配信広告</b>を掲載することがあります。`;
}

/** 手書き HTML（ポータル・科目トップ）の静的な PR バー */
const PR_BAR_RE = /(<aside class="pr-bar" id="prBar"[^>]*>)([\s\S]*?)(<\/aside>)/;

/**
 * 手書き HTML の PR バーを、配信の状態に合わせて書き直す。
 * AdSense の一文をいったん落とし、配信中なら付け直す。PR バーが無い HTML（404）はそのまま返す。
 *
 * アフィリエイトの文は静的な本文のまま残す（ポータルと科目トップの JS が、ID の有無で
 * PR バーごと消すかを決める）。ここでは AdSense の一文だけを扱う。
 *
 * @param {string} src HTML の全文
 * @param {boolean} live 広告を配信しているか
 */
export function syncPrBar(src, live = ADSENSE_LIVE) {
  return src.replace(PR_BAR_RE, (m, open, body, close) => {
    let base = body;
    for (const aff of [true, false]) base = base.split(adsensePrSentence(true, { aff })).join('');
    return open + base + adsensePrSentence(live, { aff: base.includes('アフィリエイト') }) + close;
  });
}

/**
 * 所有権の確認用メタタグと、広告配信中だけ出すローダー。
 *
 * 所有権は Google 公式のメタタグ方式で確認できる。承認前は大きな広告
 * スクリプトを読み込まず、メタタグと ads.txt を静的に残す。
 */
export function adsenseLoader(serving = ADSENSE_SERVING) {
  if (!ADSENSE) return '';
  const verification = `<meta name="google-adsense-account" content="${ADSENSE_CLIENT}">`;
  if (!serving) return `<!-- Google AdSense -->\n${verification}`;
  return `<!-- Google AdSense -->
${verification}
<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}" crossorigin="anonymous"></` + `script>`;
}

/**
 * 広告 1 枠。スロット ID が未設定なら空文字を返すので、呼び出し側で条件分岐しなくてよい。
 *
 * 「広告」の見出しを必ず添える。AdSense のポリシーは広告をコンテンツと
 * 誤認させる配置を禁じており、ラベルを付けるのが最も確実な満たし方になる。
 *
 * **置いてよい場所は本文の切れ目だけ。** 診断の質問の途中、エラー、重要な注意書き、
 * 保存の操作、結果の最重要部分には割り込ませない。ここに広告を挟むと、
 * 押すつもりのないものを押させることになり、受験生への公益を損なう。
 * 自動広告の除外は AdSense の管理画面でしか設定できないため、
 * README の「運営者が行う手動設定」に手順を分けてある。
 *
 * 空でないときは前後の改行とインデントも自分で持つ。呼び出し側は直前の行の末尾に
 * そのまま置く。広告が無効なときに空行だけが生成物に残るのを避けるため。
 *
 * @param {'inArticle'|'bottom'} key AD_SLOTS のキー
 * @param {string} indent 出力するマークアップの字下げ
 */
export function adUnit(key, indent = '    ') {
  const slot = AD_SLOTS[key];
  if (!ADSENSE || !ADSENSE_SERVING || !slot) return '';
  const i = indent;
  /* 遅延読み込み。ファーストビューの外に置く枠だけを対象にする
     （inArticle も bottom も本文の途中以降なので、どちらも該当する） */
  return `\n\n${i}<aside class="ad-slot" aria-label="広告" data-nosnippet>
${i}  <span class="ad-slot__t">広告</span>
${i}  <ins class="adsbygoogle" style="display:block" data-ad-client="${ADSENSE_CLIENT}" data-ad-slot="${slot}" data-ad-format="auto" data-full-width-responsive="true" loading="lazy"></ins>
${i}  <script>(adsbygoogle = window.adsbygoogle || []).push({});</` + `script>
${i}</aside>`;
}
