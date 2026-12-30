/**
 * 参考書 1 冊ごとの詳細ページを生成する。
 *
 *   node build/generate-books.mjs              全科目・全冊
 *   node build/generate-books.mjs math         数学だけ
 *   node build/generate-books.mjs math aochart 数学の 1 冊だけ（パイロット確認用）
 *
 * 出力先は <科目>/books/<id>/index.html。
 *
 * **個別ページを作らない本（build/lib/book-page.mjs の hasBookPage が false）には、同じ場所に
 * 転送だけのページ（build/lib/redirect-stub.mjs）を書く**（2026-12-30〜。AdSense の
 * 「有用性の低いコンテンツ」への対応）。行き先は科目の参考書一覧の行（/<科目>/books/#<id>）。
 * 評価を書いた本・一覧（build/data/book-page-consolidation.json）から外した本は、次の実行で
 * 判定が変わり、同じ場所に通常のページが書き戻される。ページの中から別の本へ張るリンクは
 * すべて bookHref() を通す（個別ページの無い本へは一覧の行へ張り、転送ページを経由させない）。
 */
import { addSectionNav } from './lib/book-toc.mjs';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { SUBJECTS, SUB_LABELS, ORIGIN, esc, clip } from './lib/extract.mjs';
import { loadSubjectData } from './lib/load-subject-data.mjs';
import { head, topBars, header, crumbs, footer, jsonLd, breadcrumbLd, shareBar } from './lib/parts.mjs';
import { articlesForBook } from './lib/article-refs.mjs';
import { authorsOf, searchName, withAuthor, displayName } from './lib/booktitle.mjs';
import { coverSrcs } from './lib/cover.mjs';
import { bookCards, bookCard } from './lib/cards.mjs';
import { compareNote } from './lib/compare-note.mjs';
import { bookUniversityIndex } from './lib/uni-book-picks.mjs';
/* 関連書カードには「この本との差」だけを出す。相手の概要文（1 文目）を再掲すると、
   1 冊の概要が 6〜8 ページに複製され、書籍ページ本文の約 2 割を占めていた（2026-11-20 実測）。
   概要はリンク先の本のページで読める。差分を出せない相手（評価準備中）は形式だけを出す */
const cardNote = (book, other) => compareNote(book, other) || other.style || '';
import { pacePlan } from './lib/pace.mjs';
import { adUnit } from './lib/ads.mjs';
import { isProvisional, PROVISIONAL_LABEL } from './lib/newbooks.mjs';
import { pickAlternatives, pickNext, pickPrev } from './lib/book-links.mjs';
import { seriesOf, hensachiPlain } from './lib/series.mjs';
import { bandOf } from './lib/scale.mjs';
import { DATE_PLACEHOLDER, pageContentDate, saveDates } from './lib/updated.mjs';
import { isPlaceholder, PLACEHOLDER_NOTE, PLACEHOLDER_LABEL } from './lib/record-type.mjs';
import { verificationOf, contentSourcesOf, sourceLabel } from './lib/verification.mjs';
import { bookIndexable, NOINDEX_META } from './lib/indexing.mjs';
import { routePositions, adoptedPeers, tierUniversities } from './lib/route-position.mjs';
import { amazonUrl, rakutenUrl } from './lib/purchase.mjs';
import { bookHref, hasBookPage, bookListAnchor, bookPageSummary } from './lib/book-page.mjs';
import { renderRedirectStub } from './lib/redirect-stub.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [onlyDir, onlyId] = process.argv.slice(2);

/* 大学名 → /univ/<slug>/。台帳に載っている大学だけをリンクにする（generate-routes.mjs と同じ台帳） */
const UNIV_SLUG = new Map(
  JSON.parse(fs.readFileSync(path.join(ROOT, 'build', 'data', 'university-slugs.json'), 'utf8'))
    .universities.map(u => [u.name, u.slug]),
);

/* ============================================================
   文章生成のためのヘルパー
   ============================================================ */

/** 難易度 1〜10 を、受験生が自分と照らせる言葉にする */
function diffPhrase(d) {
  if (d <= 2) return { band: '教科書・導入レベル', text: '教科書の内容そのものが不安な段階から使える難易度' };
  if (d <= 4) return { band: '基礎固めレベル', text: '教科書の内容を一通り終えた人が、入試に向けて基礎を固める難易度' };
  if (d <= 6) return { band: '入試標準レベル', text: '共通テストから中堅〜難関私大・地方国公立で問われる標準的な難易度' };
  if (d <= 8) return { band: '難関大レベル', text: '難関国公立・上位私大の入試問題に対応する難易度' };
  return { band: '最難関レベル', text: '最難関大の入試で差がつく問題に対応する、到達点として設定される難易度' };
}

/**
 * 同じ役割の中でこの本がどのあたりに位置するかを、収録データから数えて 1 文にする。
 *
 * ここを「難易度は 10 段階中 7。到達目安は 60〜70。想定学習時間は 40〜55h」と
 * 書くと、すぐ上のスペック表を文章で言い直しているだけになる。同じ役割の
 * 何冊の中のどこか、は表に無い情報で、しかも本ごとに変わる。
 */
function positionSentence(book, books, st, fieldName, bn) {
  const peers = books.filter(b => !isProvisional(b) && b.stage === book.stage
    && (book.sub ? b.sub === book.sub : true));
  if (peers.length < 4) return '';
  const lower = peers.filter(b => b.diff < book.diff).length;
  const ratio = lower / (peers.length - 1);
  const where = ratio < 0.25 ? 'もっともやさしい側'
    : ratio < 0.45 ? 'やさしいほう'
      : ratio < 0.6 ? '中ほど'
        : ratio < 0.8 ? '難しいほう'
          : 'もっとも難しい側';
  return `${fieldName}の「${st.label}」には ${peers.length} 冊を収録しています。`
    + `難易度 ${book.diff} の${bn}は、そのうち${where}にあたります`
    + `（この役割で難易度が ${book.diff} より下の本は ${lower} 冊）。`;
}

/* 横の選択肢（pickAlternatives）と縦の接続（pickNext）は build/lib/book-links.mjs にある */

/* ============================================================
   志望校別ルートでの位置
   ============================================================ */

/**
 * この本が志望校別ルートのどこに置かれているかを、ROUTES から数えて書く。
 *
 * 書誌と 200 字の解説のほかは共通テンプレートだったページに、その本でしか
 * 成り立たない文（何冊目か・前後の本・そのルートでの狙い・代わりに使える本）を
 * 足すための節。数字と本の名前はすべて ROUTES の実データで、ここで評価を書かない。
 * 志望レベルの見出しは志望校別ルートのページへ、大学名は大学別ページへつなぐ
 * （大学別ページ 160 枚は 2026-09-18 時点で内部リンクが薄く、検索エンジンに
 * 検出はされてもクロールされていなかった）。
 *
 * 新刊（評価準備中）はルートに置いていないので出さない。ルートが無い科目
 * （情報・小論文）も出さない。
 */
function routePositionSection(book, ctx, bn) {
  const { sub, data: d } = ctx;
  if (isProvisional(book) || !d.tiers || !d.tiers.length) return '';
  const pos = routePositions(book, d);
  if (!pos.lines) return '';
  const link = (b) => `<a href="${bookHref(sub.dir, b)}">${esc(displayName(b, sub.dir))}</a>`;
  const routeLink = (tier) => `<a href="/${sub.dir}/routes/${tier.id}/">${esc(tier.name)}</a>`;
  const kindLabel = { para: '並行して進める本', final: '仕上げの本' };

  const tiersOf = (arr) => [...new Set(arr.map(x => x.tier.id))];
  const mainTiers = tiersOf(pos.main);

  let lead;
  let body = '';
  if (pos.main.length) {
    lead = `${esc(bn)}は、${esc(sub.ja)}の志望校別ルート ${pos.lines} 本のうち ${pos.adopted} 本の本編に入っています。`
      + `志望レベル ${mainTiers.length} 段階で、何冊目に置き、前後に何を並べているかを示します。`;
    body = `<ul class="rpos">
${mainTiers.map(tid => {
    const entries = pos.main.filter(x => x.tier.id === tid);
    const tier = entries[0].tier;
    const unis = tierUniversities(tier, d, UNIV_SLUG);
    return `      <li class="rpos__tier">
        <h3>${routeLink(tier)}<span>${esc(tier.sub || '')}</span></h3>
        <ul class="rpos__lines">
${entries.map(e => {
      const around = e.prev && e.next ? `前は${link(e.prev)}、次は${link(e.next)}。`
        : e.prev ? `前は${link(e.prev)}で、この本で締めます。`
          : e.next ? `最初の 1 冊で、次は${link(e.next)}。` : '';
      const alts = e.alts.length ? `代わりに使える本：${e.alts.map(link).join('、')}。` : '';
      return `          <li><b>${esc(e.trackNames)}・${esc(e.policyName)}</b>：${e.total} 冊中 ${e.index} 冊目。${around}${alts}${e.note ? `<span class="rpos__note">このルートでの狙い：${esc(e.note)}</span>` : ''}</li>`;
    }).join('\n')}
        </ul>${unis.length ? `
        <p class="rpos__unis">この段階の志望校の例：${unis.map(u => `<a href="/univ/${u.slug}/">${esc(u.name)}</a>`).join('・')}</p>` : ''}
      </li>`;
  }).join('\n')}
    </ul>`;
  } else if (pos.asAlt.length || pos.side.length) {
    lead = `${esc(bn)}は、${esc(sub.ja)}の志望校別ルート ${pos.lines} 本の本編には置いていませんが、次の位置で使えるようにしています。`;
    body = `<ul class="rpos__flat">
${pos.asAlt.map(e => `      <li>${routeLink(e.tier)}の${esc(e.trackNames)}・${esc(e.policyName)}では、${e.total} 冊中 ${e.index} 冊目の${link(e.forBook)}の代わりに使える本として挙げています。${e.note ? `<span class="rpos__note">その段の狙い：${esc(e.note)}</span>` : ''}</li>`).join('\n')}
${pos.side.map(e => `      <li>${routeLink(e.tier)}の${esc(e.trackNames)}では、${kindLabel[e.kind]}として置いています。${e.note ? `<span class="rpos__note">${esc(e.note)}</span>` : ''}</li>`).join('\n')}
    </ul>`;
  } else {
    const peers = adoptedPeers(book, d);
    const stLabel = (ctx.stages[book.stage] || {}).label || '';
    lead = `${esc(bn)}は、${esc(sub.ja)}の志望校別ルート ${pos.lines} 本のいずれにも組み込んでいません。`
      + (peers.length
        ? `同じ「${esc(stLabel)}」の枠でルートに採用しているのは${peers.map(p => `${link(p.book)}（${p.count} 本）`).join('、')}です。相性でこの本を選ぶなら、その位置に差し替えて進めてください。`
        : `同じ「${esc(stLabel)}」の枠からルートに採用している本もありません。`);
  }

  return `<section class="block">
      <h2 class="sec">志望校別ルートでの位置</h2>
      <p class="sec-lead">${lead}</p>
      ${body}
    </section>`;
}

/* ============================================================
   1 冊分のページ
   ============================================================ */
/**
 * meta description に足す「問題数・学習時間」。検索は「〇〇 問題数」「〇〇 何日」の形が多く、
 * 答えを検索結果の段階で見せるため（2026-09-29。Search Console のクエリ実測）。
 * 過去問の枠など、数えられる構成を持たないものには付けない。
 */
function descFacts(book) {
  if (isPlaceholder(book)) return '';
  const parts = [];
  if (book.problems && /\d/.test(book.problems)) parts.push(book.problems);
  if (book.hours && /\d/.test(book.hours)) parts.push(`学習${book.hours.replace(/h$/, '時間')}`);
  return parts.length ? `、${parts.join('・')}` : '';
}

function renderBook(book, ctx) {
  const { sub, books, stages, counts, config } = ctx;
  const st = stages[book.stage] || { label: '', short: '', color: sub.color };
  const subLabel = book.sub ? (SUB_LABELS[book.sub] || '') : '';

  // 新刊は現物を読んでいないので難易度・到達目安・強み・注意点・向いている人を持たない。
  // diffPhrase に undefined を通すと比較が全部 false になり「最難関レベル」に化けるので、
  // 難易度に触る処理はすべてこのフラグで分岐する（docs/new-books-plan.md の 7 節）
  const prov = isProvisional(book);
  const dp = prov ? { band: '', text: '' } : diffPhrase(book.diff);
  // レベル別に複数の巻をまとめている本。難易度の数字を単独で読ませないための注記を出す
  const series = prov ? null : seriesOf(book);
  const url = `${ORIGIN}/${sub.dir}/books/${book.id}/`;
  // 更新日は仮の値で描画し、書き出す直前に pageContentDate が本文（<main>）のハッシュで決める。
  // レコードだけを見ると、生成側で足した節の変化が日付に出ない（updated.mjs の pageContentDate）
  const updated = DATE_PLACEHOLDER;
  const alts = pickAlternatives(book, books);
  const next = pickNext(book, books, alts, sub.dir, ctx.routes);
  const covers = coverSrcs(book);
  const az = amazonUrl(book, config.amazonTag);
  const rk = rakutenUrl(book, config.rakutenId);
  // 広告リンクかどうかは販売サイトごとに違う。ID が入っている側だけ
  // rel="sponsored" を付け、もう一方はタグ無しの通常リンクとして扱う。
  const affAz = Boolean(config.amazonTag);
  const affRk = Boolean(config.rakutenId);
  const aff = affAz || affRk;
  /* 外部の販売サイトへ出るリンク。target="_blank" を使うので noopener は必須。
     noreferrer も付ける（どのページから来たかを販売サイトへ渡さない。
     アフィリエイトの計測は URL の tag= と経路 ID で行われるので影響しない）。
     広告リンクであることは sponsored で示す。ID が入っている側だけに付ける */
  const relAz = affAz ? 'nofollow sponsored noopener noreferrer' : 'nofollow noopener noreferrer';
  const relRk = 'nofollow sponsored noopener noreferrer';
  const affStores = [affAz ? 'Amazon' : null, affRk ? '楽天ブックス' : null].filter(Boolean).join('・');

  const fieldName = subLabel ? `${sub.ja}（${subLabel}）` : sub.ja;
  // 読者に見せる書名（内部略称なら正式名称。build/lib/booktitle.mjs の displayName）
  const bn = displayName(book, sub.dir);
  // 本ごとに数字が変わるだけの定型文。構成と使い方の手順を書いた本では、そちらで足りるので出さない
  const position = prov || (book.toc && book.howto) ? '' : positionSentence(book, books, st, fieldName, bn);

  // 検索されるときの書名。内部略称の本は正式名称由来に、著者名が
  // 書名の一部として通っている本（「関正生の英文法ポラリス」など）は著者名込みにする。
  const authors = authorsOf(sub.dir, book.id);
  const pageName = searchName(book, sub.dir);
  const searchTitle = withAuthor(book, sub.dir);

  // 同じ書名の本が科目内に複数ある（日本史版と世界史版、河合と駿台の同名問題集など）と
  // title が衝突し、検索結果で区別できなくなる。分野で分かれるなら分野名を、
  // それでも同じなら出版社を添えて一意にする。
  const collisions = books.filter(b => withAuthor(b, sub.dir) === searchTitle);
  const sameSub = collisions.filter(b => (SUB_LABELS[b.sub] || '') === subLabel).length;
  const titleName = collisions.length === 1 ? searchTitle
    : subLabel && sameSub === 1 ? `${searchTitle}（${subLabel}）`
      : `${searchTitle}（${book.pub}）`;

  // 書名が長い本は副題を削る。検索結果は全角 30 字ほどで切られるので、
  // 副題を並べると書名の後ろが読めないまま尻切れになる。
  // 評価が未了の本に「難易度・対象・次に進む本」と書くと、ページに無いものを
  // title で約束することになる。検索結果から来た読者の期待を外すので分ける
  const titleTail = prov ? '｜新刊・書誌情報'
    : titleName.length > 20 ? '｜レベルと使い方' : 'のレベルと使い方｜難易度・対象・次に進む本';
  const title = `${book.pageTitle || `${titleName}${titleTail}`} - ${sub.full}`;
  const by = authors.length ? `${authors.join('・')}／` : '';
  // meta description は 120 字以内。本文の頭を写すのではなく、検索結果で
  // 「自分に関係あるか」を判断できる要素（役割・難易度・向く人）だけを並べる。
  const desc = clip(prov
    ? `${pageName}（${by}${book.pub}）の書誌情報。${fieldName}の${st.label}に置かれる新刊で、難易度と到達目安は評価準備中です。`
    : `${pageName}（${by}${book.pub}）のレベルと使い方。${fieldName}の${st.label}、難易度${book.diff}/10、到達目安${hensachiPlain(book)}${descFacts(book)}。${book.bestFor}向け。`, 120);

  const crumbItems = [
    { name: 'ルート大全', url: '/', absUrl: `${ORIGIN}/` },
    { name: sub.full, url: `/${sub.dir}/`, absUrl: `${ORIGIN}/${sub.dir}/` },
    { name: '参考書一覧', url: `/${sub.dir}/books/`, absUrl: `${ORIGIN}/${sub.dir}/books/` },
    { name: pageName, url, absUrl: url },
  ];

  // 枠には Book を出さない。ISBN も刊行年も持たない「1 冊」を構造化データで
  // 主張すると、検索エンジンに実在しない商品を渡すことになる
  const placeholder = isPlaceholder(book);
  /* 枠の書影は「その本の表紙」ではなく見本（BOOKS[].coverExample）なので、
     読み上げでも見本と分かる alt を付ける。ここで嘘を書くと、枠を特定の商品と
     取り違えさせることになる（build/lib/record-type.mjs） */
  const coverAlt = placeholder
    ? `${book.name}の見本として置いた、大学赤本シリーズ「東京大学（理科）」の表紙`
    : `${bn}の表紙`;
  /* 事実として確かめた項目と、編集部が推定した項目を分けて出す。
     verified と「現物を確認した」を同じ意味にしない（build/lib/verification.mjs） */
  const ver = verificationOf(sub.dir, book);
  /* 出版社の公式ページと、構成・ページ数などを確かめた書誌データベースの両方を出典として出す。
     openBD の一括照合（全冊共通の API の URL）は 1 冊ごとの出典にならないので出さない */
  const publisherSources = [...new Map([
    ...Object.values(ver.fields)
      .filter(v => v.status === 'verified' && v.sourceKind === 'publisher'
        && /^https:\/\//.test(v.sourceUrl || '') && v.checkedAt)
      .map(v => ({ sourceUrl: v.sourceUrl, checkedAt: v.checkedAt, kind: 'publisher' })),
    ...contentSourcesOf(sub.dir, book),
  ].map(v => [v.sourceUrl, v])).values()];
  /* 固有の価値がまだ無いページは検索結果に載せない。既に流入のある URL を
     一律に noindex にはしない（build/lib/indexing.mjs） */
  const idx = bookIndexable(book);
  const bookNode = placeholder ? [] : [
      {
        '@type': 'Book',
        '@id': `${url}#book`,
        name: book.official || book.name,
        /* 別名は読者が呼ぶ名前。編集上の内部略称（「実況中継①」）は検索語にならないうえ
           別の本と同名のことがあるので出さない（build/lib/booktitle.mjs の displayName） */
        ...(bn === book.name ? { alternateName: book.name } : {}),
        /* 書誌データベースで実在を確かめられた ISBN だけを出す。
           確かめていない番号を構造化データで主張しない（指示書 14.4） */
        ...(book.isbn13 && ver.fields.isbn13 && ver.fields.isbn13.status === 'verified'
          ? { isbn: book.isbn13 } : {}),
        // 著者は openBD で実在を確認できた本にだけ載せる（build/data/authors.json）
        ...(authors.length
          ? { author: authors.map(name => ({ '@type': 'Person', name })) }
          : {}),
        publisher: { '@type': 'Organization', name: book.pub },
        /* 刊行年が書誌データベースと食い違う本は出さない。版の違いで年がずれることが
           多く、どちらが正しいかを確かめていない段階で片方を主張しない */
        ...(book.year && !(ver.fields.year && ver.fields.year.mismatch)
          ? { datePublished: String(book.year) } : {}),
        inLanguage: 'ja',
        bookFormat: 'https://schema.org/Paperback',
        about: `大学受験 ${fieldName}`,
        url,
      },
  ];

  const ld = {
    '@context': 'https://schema.org',
    '@graph': [
      breadcrumbLd(crumbItems, `${url}#breadcrumb`),
      ...bookNode,
      {
        '@type': 'WebPage',
        '@id': `${url}#webpage`,
        url, name: title, description: desc, inLanguage: 'ja',
        dateModified: updated,
        isPartOf: { '@id': `${ORIGIN}/#website` },
        breadcrumb: { '@id': `${url}#breadcrumb` },
        ...(placeholder ? {} : { mainEntity: { '@id': `${url}#book` } }),
      },
    ],
  };

  const meter = Array.from({ length: 10 }, (_, i) =>
    `<i class="${!prov && i < book.diff ? 'on' : ''}"></i>`).join('');

  const spec = [
    ...(authors.length ? [['著者', esc(authors.join('・'))]] : []),
    ['出版社', esc(book.pub)],
    ['出版年', placeholder ? '志望校・年度による' : (book.year ? `${book.year} 年` : '—')],
    ['対象範囲', esc(book.subjects || '—')],
    ['役割', esc(st.label || '—')],
    ['難易度', prov ? `<span class="bk-prov">${esc(PROVISIONAL_LABEL)}</span>`
      : `${book.diff} / 10（${bandOf(book.diff)}）${series ? `<br><small style="color:var(--muted)">${esc(series.label)}の全体の目安</small>` : ''}`],
    ['到達目安', prov ? '評価準備中'
      : `${esc(hensachiPlain(book) || '—')}<br><small style="color:var(--muted)">全統記述模試の換算</small>`],
    ['問題数・構成', esc(book.problems || '—')],
    ['想定学習時間', esc(book.hours || '—')],
    ['形式', esc(book.style || '—')],
    // 書誌情報で確かめられた本だけが持つ（仕様書 3.1）。無い本は行ごと出さない
    ...(typeof book.pages === 'number' ? [['ページ数', `${book.pages} ページ`]] : []),
    ...(Array.isArray(book.media) && book.media.length ? [['付属', esc(book.media.join('・'))]] : []),
    ['ISBN', placeholder ? '—（特定の商品ではありません）'
      : book.isbn13 ? `<span class="mono">${esc(book.isbn13)}</span>` : '—'],
  ].map(([k, v]) => `      <div><dt>${k}</dt><dd>${v}</dd></div>`).join('\n');

  /* 本文を厚くする任意項目（books.json の toc / howto / finish / editions）と、
     ルートから逆に引く「この本の前に置く本」。どれも無い本は節ごと出さない（従来と同じ HTML） */
  const toc = Array.isArray(book.toc) && book.toc.length ? book.toc : null;
  const howto = Array.isArray(book.howto) && book.howto.length ? book.howto : null;
  const editions = Array.isArray(book.editions) && book.editions.length
    ? [...book.editions].sort((a, b) => b.year - a.year) : null;
  const prevs = prov ? [] : pickPrev(book, books, ctx.routes, ctx.tiers);
  const seriesGuide = book.seriesGuide?.length ? `<section class="block prose">
      <h2 class="sec">シリーズの巻を選ぶ</h2>
      <p>分野や目的に合わせて選ぶための案内です。以下の選び分けは編集部の提案で、全巻をそろえる前提ではありません。各巻の書誌情報と使い方はリンク先で確認できます。</p>
      <ul class="bk-series-guide">
${book.seriesGuide.map(entry => {
    const item = books.find(b => b.id === entry.id);
    return `        <li><a href="${bookHref(sub.dir, item)}">${esc(item.official || item.name)}</a><span>${esc(entry.note)}</span></li>`;
  }).join('\n')}
      </ul>
    </section>` : '';
  const extraBody = [
    seriesGuide,
    toc || book.structure ? `<section class="block prose">
      <h2 class="sec">構成</h2>${book.structure ? `
      <p>${esc(book.structure)}</p>` : ''}${toc ? `
      <ol class="bk-toc">
${toc.map(t => `        <li>${esc(t)}</li>`).join('\n')}
      </ol>` : ''}
    </section>` : '',
    howto ? `<section class="block prose">
      <h2 class="sec">使い方の手順</h2>
      <ol class="bk-howto">
${howto.map(h => `        <li><b>${esc(h.phase)}</b>${esc(h.do)}</li>`).join('\n')}
      </ol>
      <p class="spec__note">編集部の推定です。</p>
    </section>` : '',
    book.finish ? `<section class="block prose">
      <h2 class="sec">終わりの基準</h2>
      <p>${esc(book.finish)}</p>
    </section>` : '',
  ].filter(Boolean).join('\n\n    ');

  /* 1 周にかかる期間。BOOKS[].hours を日数に割るだけで、新しい推定は足していない。
     総時間として読めない本（「随時参照」「通年並行」など）には出さない（build/lib/pace.mjs） */
  const pace = prov ? null : pacePlan(book);
  const paceSection = pace ? `<section class="block prose">
      <h2 class="sec">1 周にかかる期間の目安</h2>
      <p>${esc(pace.sentence)}</p>
    </section>` : '';

  const routeSection = routePositionSection(book, ctx, bn);
  /* この本を大学別ページですすめている大学（大学別ページと同じ選び方の逆引き。build/lib/uni-book-picks.mjs）。
     書籍 → 大学の導線。志望レベルの高い順に最大 12 校、残りは数だけ出す */
  const recUnis = (UNI_INDEX.get(`${sub.dir}:${book.id}`) || []).slice().sort((a, b) => a.tierNo - b.tierNo || a.name.localeCompare(b.name, 'ja'));
  const uniSection = recUnis.length ? `<section class="block">
      <h2 class="sec">${esc(bn)}をすすめている大学</h2>
      <p class="sec-lead">大学別ページで、出題の特徴と志望レベルから${esc(bn)}を挙げている大学です（${recUnis.length} 校）。</p>
      <ul class="bk-unis">
${recUnis.slice(0, 12).map(u => `        <li><a href="/univ/${u.slug}/">${esc(u.name)}</a><span>${esc(u.tier)}</span></li>`).join('\n')}
      </ul>${recUnis.length > 12 ? `
      <p class="spec__note">ほか ${recUnis.length - 12} 校。<a href="/univ/">志望校から探す</a></p>` : ''}
    </section>` : '';
  // この本を取り上げた解説記事（記事 → 書籍の逆引き。定型の説明文は置かず、記事名だけを並べる）
  const arts = isProvisional(book) ? [] : articlesForBook(sub.dir, book.id);
  const articleSection = arts.length ? `<section class="block">
      <h2 class="sec">この本を取り上げた解説記事</h2>
      <ul class="bk-arts">
${arts.map(x => `        <li><a href="${x.href}">${esc(x.title)}</a></li>`).join('\n')}
      </ul>
    </section>` : '';
  const prevSection = prevs.length ? `<section class="block">
      <h2 class="sec">この本の前に置く本</h2>
      <p class="sec-lead">${esc(sub.full)}の志望校別ルートで、${esc(bn)}の直前に置いている本です。</p>
      <ul class="bk-prev">
${prevs.map(p => {
    const pn = displayName(p.book, sub.dir);
    return `        <li><a href="${bookHref(sub.dir, p.book)}">${esc(pn)}</a><span>${esc(p.tier.name)}のルートでは${esc(pn)}の次${p.count > 1 ? `（${p.count} つのルートで直前）` : ''}</span></li>`;
  }).join('\n')}
      </ul>
    </section>` : '';

  const editionSection = editions ? `<section class="block">
      <h2 class="sec">改訂の履歴</h2>
      <ul class="bk-ed">
${editions.map(e => `        <li><b>${e.year} 年</b>${esc(e.note)}</li>`).join('\n')}
      </ul>
    </section>` : '';

  const nextLead = next.kind === 'same'
    ? `${bn}を終えたあと、同じ「${st.label}」の枠内でもう一段レベルを上げるなら、次の参考書が候補になります。`
    : next.kind === 'later'
      ? `${bn}のあとは次の段階に進みます。${fieldName}のルートでは、以下が接続先の候補です。`
      : `${bn}のあとの候補です。同じ「${st.label}」でレベルを上げる道と、次の段階へ進む道の両方を並べています。`;

  return `<!DOCTYPE html>
<html lang="ja">
<head>
${head({ title, desc, url, ogImage: `${ORIGIN}/assets/ogp/${sub.dir}/${book.id}.png` })}${idx.indexable ? '' : `
<!-- ${idx.reason}。評価を書けば自動で index へ戻る（build/lib/indexing.mjs） -->
${NOINDEX_META}`}
<style>:root{--sc:${st.color || sub.color}}</style>
</head>
<body>

${topBars(sub.dir)}

${header(sub)}

<main class="wrap wrap--read">
  ${crumbs(crumbItems)}

  <article class="page-2col">
    <div class="bk-hero">
      <div class="bk-cover">
        <div class="ph"><b>${esc(bn)}</b><span>${esc(book.pub)}</span></div>
        ${covers.length ? `<img src="${esc(covers[0])}" alt="${esc(coverAlt)}" width="186" height="260" loading="eager" referrerpolicy="no-referrer" data-srcs="${esc(covers.join('|'))}" data-s="0" onload="if(this.naturalWidth&lt;=1)this.onerror()" onerror="var s=this.dataset.srcs.split('|'),n=+this.dataset.s+1;if(s.length&gt;n){this.dataset.s=n;this.src=s[n]}else{this.remove()}">` : ''}
      </div>
      <div class="bk-hero__body">
        <div class="bk-heading">
        <span class="bk-tag"><i></i>${esc(st.label)}${subLabel ? ` — ${esc(subLabel)}` : ''}</span>
        <h1 class="bk-name">${esc(searchTitle)}</h1>
        <p class="bk-official">${esc(book.official || book.name)}／${by ? `${esc(authors.join('・'))}／` : ''}${esc(book.pub)}${book.year ? `（${book.year} 年）` : ''}</p>
        <p class="page-updated">最終更新: <time datetime="${updated}">${updated}</time></p>
        </div>
${/* 購入リンクは本文の後ろの「購入する」節（book_footer）1 か所だけに置く。
      2026-09-29〜2026-12-30 は書名の直下（book_hero）にも、2026-11-04〜2026-12-30 はスマホの
      追従バー（book_sticky）にも置いていたが、説明文より先に購入ボタンが来る並びが
      「アフィリエイトの目録」に見えるため外した（AdSense の「有用性の低いコンテンツ」対策）。
      本文より前に購入リンクを戻さない。test/book-purchase-order.test.mjs が固定している */ ''}        <p class="bk-desc">${prov
    ? `${esc(book.pub)}から刊行された新刊です。現物の確認が済んでいないため、難易度と到達目安の評価は準備中です。`
    : esc(book.desc)}</p>
        ${prov ? `<div class="bk-provbox">
          <b>${esc(PROVISIONAL_LABEL)}</b>
          <span>掲載しているのは書誌情報と役割だけです。難易度・到達目安・強み・注意点は、現物を確認してから追記します。推測では書きません。</span>
        </div>` : `<div class="bk-meter">
          <div class="bk-meter__t"><span>難易度</span><b>${book.diff} <small style="font-size:11px;color:var(--muted)">/ 10</small></b></div>
          <div class="bk-meter__bar">${meter}</div>
        </div>${series ? `<div class="bk-series"><b>${esc(series.label)}</b> — ${esc(series.note)}</div>` : ''}`}
      </div>
    </div>

    <section class="block">
      <h2 class="sec">基本情報</h2>
      <div class="spec">
        <dl>
${spec}
        </dl>
      </div>
      <p class="spec__note">難易度・到達目安・想定学習時間は編集部の推定です（<a href="/methodology/">算出方法</a>）。</p>${publisherSources.length ? `
      <p class="spec__note">書誌情報・構成の確認元: ${publisherSources.map(v => `<a href="${esc(v.sourceUrl)}" target="_blank" rel="noopener noreferrer">${esc(sourceLabel(v, book.pub))}</a>（${esc(v.checkedAt)} 確認）`).join('・')}。</p>` : ''}
    </section>

    ${prov ? `<section class="block prose">
      <h2 class="sec">この本の評価について</h2>
      <p>${esc(bn)}は${esc(st.label)}に位置づけられる${esc(fieldName)}の参考書です。${book.year ? `${book.year} 年の刊行で、` : ''}掲載したばかりのため、難易度・到達目安・強み・注意点・向いている人はまだ書いていません。</p>
      <p>このサイトの難易度は 10 段階で、収録している ${sub.full}の参考書すべてを同じ物差しで並べています。現物を確認しないまま数字を置くと、その物差し自体が狂います。${esc(bn)}についても、確認が済んでから追記します。</p>
      <p>いま分かっているのは、下の基本情報に載せた書誌情報と、${esc(st.label)}という役割だけです。志望校から逆算した参考書ルートは、評価が済んだ本だけで組んでいます。${sub.full}の<a href="/${sub.dir}/" style="color:var(--indigo);font-weight:700">ルート画面</a>をご覧ください。</p>
    </section>${adUnit('inArticle')}` : `<section class="block prose">
      <h2 class="sec">どんな人に向いているか</h2>
      <p><b>${esc(book.bestFor)}</b>に向いた一冊です。</p>
      ${position ? `<p>${esc(position)}</p>` : ''}
      ${series ? `<p>${esc(series.note)}</p>` : ''}
    </section>${adUnit('inArticle')}

    ${extraBody}${extraBody ? '\n\n    ' : ''}<div class="pc-grid">
      <div class="pc good">
        <h3><i><svg viewBox="0 0 24 24" fill="none"><path d="m5 13 4 4L19 7" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></i>強み</h3>
        <ul>
${(book.pros || []).map(p => `          <li>${esc(p)}</li>`).join('\n')}
        </ul>
      </div>
      <div class="pc care">
        <h3><i><svg viewBox="0 0 24 24" fill="none"><path d="M12 8v5m0 3.5v.5" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="12" r="9" stroke-width="1.9"/></svg></i>注意点</h3>
        <ul>
${(book.cons || []).map(c => `          <li>${esc(c)}</li>`).join('\n')}
        </ul>
      </div>
    </div>`}

    ${paceSection}${paceSection ? '\n\n    ' : ''}${uniSection || (book.unis && book.unis.length ? `<div class="note">
      <h3>この本が視野に入る志望校</h3>
      <p>${book.unis.map(u => esc(u)).join(' ／ ')}（<a href="/${sub.dir}/">志望校から探す</a>）</p>
    </div>` : '')}

    ${routeSection}${routeSection ? '\n\n    ' : ''}${prevSection}${prevSection ? '\n\n    ' : ''}${alts.length ? `<section class="block">
      <h2 class="sec">同じ役割・同じレベルの参考書</h2>
      <p class="sec-lead">${esc(bn)}と同じ「${esc(st.label)}」の枠で、難易度が近い参考書です。</p>
      <div class="bcards">
${alts.map(a => `      <div class="bcmp">
${bookCard(a, sub, stages, { note: cardNote(book, a) })}
        <a class="bcmp__go" href="/compare/?a=${sub.dir}:${book.id}&amp;b=${sub.dir}:${a.id}">この本と比較</a>
      </div>`).join('\n')}
      </div>
    </section>` : ''}

    ${next.list.length ? `<section class="block">
      <h2 class="sec">この本のあとに進む参考書</h2>
      <p class="sec-lead">${esc(nextLead)}</p>
${bookCards(next.list, sub, stages, '', b => cardNote(book, b))}
    </section>` : ''}

    ${articleSection}${articleSection ? '\n\n    ' : ''}${editionSection}${editionSection ? '\n\n' : ''}    <section class="block">
      <h2 class="sec">購入する</h2>
      <div class="buy" data-rt-placement="book_footer">
        <a class="az" href="${esc(az)}" target="_blank" rel="${relAz}" data-rt-buy="amazon" data-rt-bid="${book.id}" data-rt-sub="${sub.dir}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M5 4h5v16H6a1 1 0 0 1-1-1V4Zm9 0h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4V4Z" stroke-width="1.9" stroke-linejoin="round"/></svg>
          ${placeholder ? '志望校の過去問題集を検索' : 'Amazonで価格を見る'}
        </a>
        ${rk ? `<a class="rk" href="${esc(rk)}" target="_blank" rel="${relRk}" data-rt-buy="rakuten" data-rt-bid="${book.id}" data-rt-sub="${sub.dir}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M5 4h5v16H6a1 1 0 0 1-1-1V4Zm9 0h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4V4Z" stroke-width="1.9" stroke-linejoin="round"/></svg>
          楽天ブックスで探す
        </a>` : ''}
      </div>
      ${placeholder ? `<p class="buy__note buy__note--warn"><b>${esc(PLACEHOLDER_LABEL)}。</b>${esc(PLACEHOLDER_NOTE)}</p>` : ''}
      ${/* 広告であることの開示は残し、説明は /ads/（フッターから辿れる）に寄せて 1 文に畳んだ。
            以前の 150 字がそのまま 1,390 ページに並び、本文の 6.9% を占めていた。
            **「広告リンクです」は 1 つの文字列のまま残す**（開示の検査が
            test/affiliate-disclosure.test.mjs にあり、タグで分断すると通らない） */ ''}<p class="buy__note">${aff ? `${affStores}へのリンクは広告リンクです（<a href="/ads/">広告について</a>）。` : ''}</p>
    </section>

    <div class="cta">
      <h2>${esc(bn)}は、あなたのルートの何冊目か</h2>
      <div class="cta__btns">
        <a class="p" href="/${sub.dir}/">${esc(sub.ja)}のルートを作る<svg viewBox="0 0 24 24" fill="none"><path d="M5 12h14m-6-6 6 6-6 6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></a>
        <a class="g" href="/">全科目を見る</a>
      </div>
    </div>${adUnit('bottom')}
  </article>
</main>
${/* 共有の帯は <main> の外に置く（更新日は <main> の文字で決めるので、帯の文言を直しても全冊の日付が動かない） */ ''}
<aside class="wrap wrap--read bk-share" aria-label="このページを共有">
    ${shareBar({ url: `${ORIGIN}/${sub.dir}/books/${book.id}/`, head: 'この参考書を共有する', text: `【ルート大全】${bn}のレベルと使い方`,
      meta: prov ? `${fieldName}の${st.label}` : [`${fieldName}の${st.label}`, `難易度 ${book.diff}/10`, hensachiPlain(book) ? `到達目安 ${hensachiPlain(book)}` : ''].filter(Boolean).join('・') })}
</aside>

${footer(sub.dir, counts)}

${jsonLd(ld)}

</body>
</html>
`;
}

/* ============================================================
   個別ページを作らない本の転送ページ
   ============================================================ */
/**
 * 古い URL（/<科目>/books/<id>/）へ来た人を、科目の参考書一覧のその本の行へ送る 1 枚。
 * 本文は行き先へのリンク 1 行だけ（広告・購入リンク・計測を置かない。build/lib/redirect-stub.mjs）。
 */
function renderBookStub(book, sub) {
  const bn = displayName(book, sub.dir);
  return renderRedirectStub({
    to: bookListAnchor(sub.dir, book.id),
    canonical: `/${sub.dir}/books/`,
    title: `${bn}（${sub.ja}の参考書一覧）`,
    text: `${bn}は${sub.ja}の参考書一覧に載せています`,
  });
}

/* ============================================================
   実行
   ============================================================ */
const data = {};
const counts = {};
/** 書籍 → すすめている大学（大学別ページの逆引き） */
const UNI_INDEX = bookUniversityIndex(ROOT);
for (const s of SUBJECTS) {
  data[s.dir] = loadSubjectData(ROOT, s.dir);
  counts[s.dir] = data[s.dir].books.length;
}

let written = 0;
let stubs = 0;
const targets = onlyDir ? SUBJECTS.filter(s => s.dir === onlyDir) : SUBJECTS;
if (onlyDir && targets.length === 0) {
  console.error(`科目 "${onlyDir}" は存在しない。指定できるのは: ${SUBJECTS.map(s => s.dir).join(', ')}`);
  process.exit(1);
}

for (const sub of targets) {
  const d = data[sub.dir];
  const config = d.config;
  const list = onlyId ? d.books.filter(b => b.id === onlyId) : d.books;
  if (onlyId && list.length === 0) {
    console.error(`${sub.dir}: id "${onlyId}" が見つからない`);
    process.exit(1);
  }
  let subStubs = 0;
  for (const book of list) {
    const outDir = path.join(ROOT, sub.dir, 'books', book.id);
    fs.mkdirSync(outDir, { recursive: true });
    if (!hasBookPage(sub.dir, book)) {
      // 更新日の台帳には触らない（転送ページは本文を持たない。ページに戻ったときは前の日付と比べて決まる）
      fs.writeFileSync(path.join(outDir, 'index.html'), renderBookStub(book, sub));
      subStubs++;
      continue;
    }
    const html = addSectionNav(renderBook(book, { sub, books: d.books, stages: d.stages, routes: d.routes, tiers: d.tiers, counts, config, data: d }));
    fs.writeFileSync(path.join(outDir, 'index.html'), pageContentDate(`${sub.dir}/${book.id}`, html));
    written++;
  }
  stubs += subStubs;
  console.log(`  ✓ ${sub.dir}: ${list.length - subStubs} ページ・一覧への転送 ${subStubs} 枚`);
}
saveDates();
console.log(`合計 ${written} ページと、一覧への転送 ${stubs} 枚を生成した。`);
{
  const sum = bookPageSummary(Object.fromEntries(SUBJECTS.map(s => [s.dir, data[s.dir].books])));
  console.log(`個別ページの判定（build/lib/book-page.mjs）: 全 ${sum.total} 冊のうち個別ページ ${sum.withPage} 冊・`
    + `一覧へ集約 ${sum.noPage.provisional + sum.noPage.quiet} 冊（評価準備中 ${sum.noPage.provisional}・閲覧 0 ${sum.noPage.quiet}）・`
    + `記事やルートから参照されているため残した ${sum.kept.provisional + sum.kept.quiet} 冊`);
}

/*
 * ここには以前 extractConfig() があり、科目 HTML を正規表現で読んで
 * アフィリエイト ID を取っていた。
 *
 *     const m = src.match(new RegExp(`${key}:\\s*"([^"]*)"`));
 *
 * CONFIG を HTML の外へ出すと何にもマッチしなくなり、**例外も警告も出さずに空文字**に
 * なる。その結果、購入リンクから tag= と経路 ID が消え、rel="sponsored" と
 * 広告リンクの注記も消えた（2026-09-05 に joho の移行で実際に起きた）。
 * いまは loadSubjectData() の config を使う。**ここに正規表現で読む実装を戻さない。**
 * test/affiliate-disclosure.test.mjs の「購入リンク」の検査が固定している。
 */
