/**
 * 古い URL に置く「転送だけの最小の HTML」。
 *
 * GitHub Pages は 301 を返せない。ページをまとめたあとも古い URL へ来た人
 * （検索結果・ブックマーク・外部リンク）を行き止まりにしないため、古い URL には
 * meta refresh（0 秒）と canonical だけを持つ 1 枚を置く。
 *
 * 決まり（2026-12-30。AdSense「有用性の低いコンテンツ」への対応 B）
 *   - canonical はまとめ先のページ（断片 # は付けない）。refresh の行き先は断片つきでよい
 *   - 本文は行き先へのリンク 1 行だけ。広告・アフィリエイトのリンク・解析の計測は置かない。
 *     置いてよいのは AdSense のサイト確認タグ（google-adsense-account）だけ
 *   - sitemap に入れない。サイト内のリンクはまとめ先へ直接張り、転送ページを経由させない
 *   - 検査（build/check-site.mjs・test/）は isRedirectStub() で見分け、意図した転送だけを許す
 */
import { ORIGIN, esc } from './extract.mjs';
import { ADSENSE_CLIENT } from './ads.mjs';

/** 転送ページの目印。isRedirectStub() はこれと refresh の両方を見る */
export const REDIRECT_MARKER = '<meta name="rt-redirect" content="1">';

/**
 * @param {object} o
 * @param {string} o.to        行き先のサイト内パス（/english/books/#xxx など。断片つき可）
 * @param {string} o.canonical canonical にするサイト内パス（/english/books/ など。断片なし）
 * @param {string} o.title     <title>
 * @param {string} o.text      本文のリンクの文言（「〇〇は英語の参考書一覧に移しました」など）
 */
export function renderRedirectStub({ to, canonical, title, text }) {
  if (!to || !to.startsWith('/')) throw new Error(`転送先はサイト内の絶対パスにする: ${to}`);
  if (!canonical || !canonical.startsWith('/') || canonical.includes('#')) {
    throw new Error(`canonical は断片の無いサイト内パスにする: ${canonical}`);
  }
  const verification = ADSENSE_CLIENT ? `\n<meta name="google-adsense-account" content="${esc(ADSENSE_CLIENT)}">` : '';
  return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
${REDIRECT_MARKER}
<meta http-equiv="refresh" content="0; url=${esc(to)}">
<link rel="canonical" href="${ORIGIN}${esc(canonical)}">${verification}
</head>
<body>
<p><a href="${esc(to)}">${esc(text)}</a></p>
</body>
</html>
`;
}

/** 転送ページか（目印と 0 秒の refresh の両方を持つ） */
export function isRedirectStub(html) {
  const s = String(html || '');
  return s.includes(REDIRECT_MARKER) && /<meta http-equiv="refresh" content="0; url=\/[^"]*">/.test(s);
}

/** 転送ページの行き先（refresh の url）。転送ページでなければ null */
export function redirectTarget(html) {
  if (!isRedirectStub(html)) return null;
  const m = String(html).match(/<meta http-equiv="refresh" content="0; url=([^"]*)">/);
  return m ? m[1].replace(/&amp;/g, '&') : null;
}
