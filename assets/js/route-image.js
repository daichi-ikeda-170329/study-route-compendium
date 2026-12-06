/**
 * 表示中のルート・診断結果を画像（PNG・幅 1080）にして、スマホの写真アプリへ保存できるようにする。
 *
 *   RTRouteImage.save(button)   ボタンから呼ぶ。近くの [data-route-image] を描き、保存用の画面を開く
 *   RTRouteImage.collect(el)    描く中身を集める（共有の本文づくりとテストでも使う）
 *   RTRouteImage.findBox(btn)   ボタンに対応する [data-route-image] を探す
 *
 * ## 保存のしかた（2026-12-06〜）
 *
 * 以前は `<a download>` でファイルとして落としていた。iPhone では「ファイル」アプリに入り、
 * 写真アプリ（アルバム）には入らない。そこで、描いた画像を画面に大きく出し、
 *
 *   - iPhone / iPad … 「画像を保存する」で共有シートを開く（`navigator.share({ files })`）。
 *                      シートの「画像を保存」で写真アプリに入る。画像の長押し →「"写真"に保存」でもよい
 *   - Android        … 「画像を保存する」でダウンロード（フォト / ギャラリーの Download に入る）。
 *                      画像の長押し →「画像をダウンロード」でもよい。共有シートも別ボタンで出す
 *   - パソコン        … PNG をダウンロード
 *
 * の順に案内する。共有シートは押した直後でないと開けない（ユーザー操作の制約）ので、
 * 画像を作ってから「保存する」をもう 1 回押してもらう形にしている。
 *
 * ## 何を読むか
 *
 * `[data-route-image]` を持つ要素の中から、次の順で行を拾う。
 *   1. `[data-ri-item]`（静的な志望校別ルートページ。data-ri-no / -name / -role / -diff / -kind）
 *   2. `.climb-node[data-book-id]`（科目トップのルート画面。書名は h3/h4、役割は .cn-info__role）
 *   3. `.opt-list .opt`（3 分診断の結果）
 * 見出しは `data-ri-title` / `data-ri-sub`、無ければ `.rs-goal` / `.result-hero h3` から取る。
 * 科目トップのルート画面の数字（残りの教材・目安時間など）は `.route-summary .rs-item` から取る。
 *
 * ## 書影は描かない
 *
 * 外部の画像を canvas に描くと canvas が汚染され、toBlob が失敗する。
 * 依存パッケージ・CDN は使わない。
 */
(function (global) {
  'use strict';

  var W = 1080, MIN_H = 1350, MAX_H = 2600, PAD = 72;
  var NAVY = '#1C2E55', NAVY_DEEP = '#121F3D', INK = '#171A21', INK2 = '#3A3F4B', MUTED = '#5C616C';
  var LINE = '#DFE2E8', SOFT = '#F5F6F8';

  function text(el) { return el ? String(el.textContent || '').replace(/\s+/g, ' ').trim() : ''; }

  /** 描く中身を集める */
  function collect(box) {
    var doc = box.ownerDocument || global.document;
    var items = [];
    var marked = box.querySelectorAll('[data-ri-item]');
    if (marked.length) {
      for (var i = 0; i < marked.length; i++) {
        var m = marked[i];
        items.push({
          no: m.getAttribute('data-ri-no') || '', name: m.getAttribute('data-ri-name') || '',
          role: m.getAttribute('data-ri-role') || '', diff: m.getAttribute('data-ri-diff') || '',
          para: m.getAttribute('data-ri-kind') === 'para',
        });
      }
    } else {
      var nodes = box.querySelectorAll('.climb-node[data-book-id]');
      for (var j = 0; j < nodes.length; j++) {
        var n = nodes[j];
        /* 習得済みで飛ばす段・済みの段は描かない（画面の「残りの教材」と数を合わせる） */
        if (n.classList.contains('skip') || n.classList.contains('done')) continue;
        var d = (text(n).match(/難易度\s*(\d+)\s*\/\s*10/) || [])[1] || '';
        items.push({
          no: text(n.querySelector('.cn-step')), name: text(n.querySelector('.cn-info h3, .cn-info h4')),
          role: text(n.querySelector('.cn-info__role')), diff: d, para: n.classList.contains('para'),
        });
      }
      if (!items.length) {
        var opts = box.querySelectorAll('.opt-list .opt');
        for (var k = 0; k < opts.length; k++) {
          var o = opts[k];
          var sub = text(o.querySelector('.opt__txt > span'));
          items.push({ no: text(o.querySelector('.opt__ic')), name: text(o.querySelector('.opt__txt b')),
            role: sub.split('・')[0].trim(), diff: '', para: false });
        }
      }
    }
    var stats = [];
    var rs = box.querySelectorAll('.route-summary .rs-item');
    for (var s = 0; s < rs.length; s++) {
      var dt = text(rs[s].querySelector('dt')), dd = text(rs[s].querySelector('dd'));
      if (dt && dd) stats.push({ label: dt, value: dd });
    }
    /* 科目トップのルート画面の「目標」。目標そのものと、型・方針を — でつなぐ */
    var gv = box.querySelector('.rs-goal__v');
    var goal = gv ? [text(gv.querySelector('b')), text(gv.querySelector('.rs-goal__sub'))].filter(Boolean).join(' — ')
      : text(box.querySelector('.rs-goal'));
    var title = box.getAttribute('data-ri-title')
      || text(box.querySelector('.result-hero h3')) || goal.replace(/^目標[:：]\s*/, '') || text(doc.querySelector('h1'));
    /* 科目トップのロゴは「英語ルート大全」。画像の上の行は「ルート大全 | 英語の参考書ルート」にしたいので科目名だけにする */
    var subject = box.getAttribute('data-ri-sub') || text(doc.querySelector('.logo__txt b')).replace(/ルート大全$/, '') || '';
    var share = box.querySelector('.rt-share[data-rt-url]');
    var url = box.getAttribute('data-ri-url') || (share && share.getAttribute('data-rt-url')) || String(global.location.href);
    var file = box.getAttribute('data-ri-file') || fileName(url);
    return { subject: subject, title: title, url: url, file: file, stats: stats,
      items: items.filter(function (x) { return x.name; }) };
  }

  /** route-taizen-<科目>-<志望レベル>.png。分からなければ shindan */
  function fileName(url) {
    var dir = '', tier = '';
    try {
      var u = new URL(url, global.location.href);
      dir = (u.pathname.split('/').filter(Boolean)[0] || '');
      var r = u.searchParams.get('r');
      if (r) tier = r.split('.')[1] || '';
    } catch (e) { /* URL を読めなければ既定の名前にする */ }
    return 'route-taizen-' + (dir || 'route') + '-' + (tier || 'shindan') + '.png';
  }

  /** 幅に収まるように 1 行ずつ切る（最大 lines 行。はみ出す分は … で切る） */
  function wrap(ctx, s, maxW, lines) {
    var out = [], cur = '';
    var chars = Array.from(String(s));
    for (var i = 0; i < chars.length; i++) {
      var t = cur + chars[i];
      if (ctx.measureText(t).width > maxW && cur) { out.push(cur); cur = chars[i]; if (out.length === lines) break; }
      else cur = t;
    }
    if (out.length < lines && cur) out.push(cur);
    var used = out.join('').length;
    if (used < chars.length && out.length) {
      var last = out[out.length - 1];
      while (last && ctx.measureText(last + '…').width > maxW) last = last.slice(0, -1);
      out[out.length - 1] = last + '…';
    }
    return out;
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  var ROW = 112, PARA_ROW = 52;

  /** 行数から画像の高さを決める。4:5 より短くしない。長すぎる分は「ほか N 冊」に畳む */
  function layout(data) {
    var main = data.items.filter(function (x) { return !x.para; });
    var para = data.items.filter(function (x) { return x.para; });
    var head = 360 + (data.stats.length ? 170 : 0);
    var foot = 190;
    var paraH = para.length ? 90 + Math.min(para.length, 6) * PARA_ROW : 0;
    var room = MAX_H - head - foot - paraH - 40;
    var maxMain = Math.max(4, Math.floor(room / ROW));
    var shown = main.length > maxMain ? maxMain - 1 : main.length;
    var h = head + shown * ROW + (main.length > shown ? 70 : 0) + paraH + foot + 40;
    return { main: main, para: para.slice(0, 6), paraMore: Math.max(0, para.length - 6), shown: shown,
      H: Math.max(MIN_H, Math.min(MAX_H, h)) };
  }

  /** canvas に描く */
  function draw(data, doc) {
    var L = layout(data);
    var H = L.H;
    var c = (doc || global.document).createElement('canvas');
    c.width = W; c.height = H;
    var ctx = c.getContext('2d');
    var family = '"Hiragino Sans","Hiragino Kaku Gothic ProN","Yu Gothic UI","Yu Gothic",Meiryo,"Noto Sans JP",sans-serif';
    try {
      var f = global.getComputedStyle(global.document.body).fontFamily;
      if (f) family = f + ',sans-serif';
    } catch (e) { /* 取れなければ既定の書体 */ }
    var font = function (px, w) { return (w || 400) + ' ' + px + 'px ' + family; };

    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(0, 0, W, H);

    /* 見出しの帯 */
    var g = ctx.createLinearGradient(0, 0, W, 320);
    g.addColorStop(0, NAVY_DEEP); g.addColorStop(1, NAVY);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, 320);
    ctx.fillStyle = 'rgba(255,255,255,.72)'; ctx.font = font(28, 700);
    ctx.fillText('ルート大全' + (data.subject ? '  |  ' + data.subject.replace(/の参考書ルート$/, '') + 'の参考書ルート' : ''), PAD, 92);
    /* 「地方国公立 合格 — 国公立二次型 / 王道網羅型」は、— の前を大きく、後ろを小さく描く
       （1 行に詰めると「王 / 道網羅型」のように語の途中で折り返して読みにくい） */
    var parts = String(data.title).split(/\s+—\s+/);
    var main1 = parts[0], sub1 = parts.slice(1).join(' — ');
    ctx.fillStyle = '#FFFFFF'; ctx.font = font(56, 800);
    var y = sub1 ? 178 : 190;
    var tl = wrap(ctx, main1, W - PAD * 2, sub1 ? 1 : 2);
    tl.forEach(function (l) { ctx.fillText(l, PAD, y); y += 70; });
    if (sub1) {
      ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.font = font(32, 700);
      ctx.fillText(wrap(ctx, sub1, W - PAD * 2, 1)[0] || '', PAD, y + 4);
    }

    y = 360;
    /* 数字（残りの教材・目安時間など） */
    if (data.stats.length) {
      var st = data.stats.slice(0, 4);
      var gap = 16, bw = (W - PAD * 2 - gap * (st.length - 1)) / st.length;
      st.forEach(function (s, i) {
        var x = PAD + i * (bw + gap);
        ctx.fillStyle = SOFT; roundRect(ctx, x, y, bw, 130, 18); ctx.fill();
        ctx.fillStyle = MUTED; ctx.font = font(22, 700);
        ctx.fillText(wrap(ctx, s.label, bw - 40, 1)[0] || '', x + 22, y + 44);
        ctx.fillStyle = NAVY;
        ctx.font = font(40, 800);
        if (ctx.measureText(s.value).width <= bw - 40) {
          ctx.fillText(s.value, x + 22, y + 100);
        } else {
          /* 「偏差値 50〜60」のような長い値は 2 行に分けて小さく描く（… で切らない） */
          ctx.font = font(26, 800);
          wrap(ctx, s.value, bw - 40, 2).forEach(function (l, li) { ctx.fillText(l, x + 22, y + 80 + li * 32); });
        }
      });
      y += 170;
    }

    /* 本の並び */
    L.main.slice(0, L.shown).forEach(function (it, i) {
      var cy = y + 44;
      ctx.fillStyle = NAVY;
      ctx.beginPath(); ctx.arc(PAD + 30, cy, 30, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#FFFFFF'; ctx.font = font(26, 800); ctx.textAlign = 'center';
      ctx.fillText(String(it.no || i + 1).replace(/^0+(?=\d)/, ''), PAD + 30, cy + 9);
      ctx.textAlign = 'left';
      if (i < L.shown - 1 || L.main.length > L.shown) {
        ctx.fillStyle = LINE; ctx.fillRect(PAD + 28, cy + 32, 4, ROW - 64);
      }
      ctx.fillStyle = INK; ctx.font = font(34, 800);
      ctx.fillText(wrap(ctx, it.name, W - PAD * 2 - 90, 1)[0] || '', PAD + 86, cy + 2);
      ctx.fillStyle = MUTED; ctx.font = font(24, 500);
      ctx.fillText([it.role, it.diff ? '難易度 ' + it.diff + '/10' : ''].filter(Boolean).join('  ・  '), PAD + 86, cy + 40);
      y += ROW;
    });
    if (L.main.length > L.shown) {
      ctx.fillStyle = MUTED; ctx.font = font(26, 700);
      ctx.fillText('ほか ' + (L.main.length - L.shown) + ' 冊（サイトで全体を見られます）', PAD + 86, y + 34);
      y += 70;
    }

    if (L.para.length) {
      y += 14;
      ctx.fillStyle = SOFT; roundRect(ctx, PAD, y, W - PAD * 2, 70 + L.para.length * PARA_ROW, 18); ctx.fill();
      ctx.fillStyle = NAVY; ctx.font = font(26, 800);
      ctx.fillText('並行して進める本', PAD + 28, y + 50);
      var py = y + 50;
      ctx.font = font(26, 500); ctx.fillStyle = INK2;
      L.para.forEach(function (p, i) {
        py += PARA_ROW;
        var name = p.name + (i === L.para.length - 1 && L.paraMore ? '（ほか ' + L.paraMore + ' 冊）' : '');
        ctx.fillText('・' + (wrap(ctx, name, W - PAD * 2 - 80, 1)[0] || ''), PAD + 28, py);
      });
    }

    /* 足元 */
    ctx.fillStyle = NAVY; ctx.fillRect(0, H - 150, W, 150);
    ctx.fillStyle = '#FFFFFF'; ctx.font = font(36, 800);
    ctx.fillText('route-taizen.com', PAD, H - 82);
    ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.font = font(22, 500);
    ctx.fillText('志望校から逆算する参考書ルート（無料）', PAD, H - 44);
    return c;
  }

  /** ボタンに対応する [data-route-image]。囲むものが無ければ「表示中で行を持つもの」 */
  function findBox(btn) {
    var doc = global.document;
    var box = btn && btn.closest ? btn.closest('[data-route-image]') : null;
    if (box && collect(box).items.length) return box;
    var all = doc.querySelectorAll('[data-route-image]');
    for (var i = 0; i < all.length; i++) {
      if (all[i].offsetParent !== null && collect(all[i]).items.length) return all[i];
    }
    return null;
  }

  /* ---------- 保存用の画面 ---------- */

  var STYLE = [
    '.ri-sheet{position:fixed;inset:0;z-index:1000;display:flex;align-items:flex-end;justify-content:center;background:rgba(18,31,61,.62);padding:0}',
    '@media(min-width:640px){.ri-sheet{align-items:center;padding:24px}}',
    '.ri-sheet__panel{position:relative;width:100%;max-width:520px;max-height:100%;display:flex;flex-direction:column;background:#fff;border-radius:16px 16px 0 0;box-shadow:0 -8px 32px rgba(0,0,0,.25);overflow:hidden}',
    '@media(min-width:640px){.ri-sheet__panel{border-radius:16px;max-height:calc(100vh - 48px)}}',
    '.ri-sheet__head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 12px 12px 18px;border-bottom:1px solid #ECEEF2}',
    '.ri-sheet__head b{font-size:15px;font-weight:800;color:#171A21}',
    '.ri-sheet__x{min-width:44px;min-height:44px;border:0;background:#F5F6F8;border-radius:999px;font-size:13px;font-weight:700;color:#3A3F4B;cursor:pointer;padding:0 14px;white-space:nowrap}',
    '.ri-sheet__body{overflow:auto;padding:14px 18px;-webkit-overflow-scrolling:touch}',
    '.ri-sheet__img{display:block;width:100%;height:auto;max-height:52vh;object-fit:contain;border:1px solid #DFE2E8;border-radius:10px;background:#F5F6F8;-webkit-touch-callout:default;user-select:auto}',
    '.ri-sheet__hint{margin:12px 0 0;font-size:12.5px;line-height:1.7;color:#3A3F4B}',
    '.ri-sheet__hint b{font-weight:800;color:#171A21}',
    '.ri-sheet__acts{display:grid;gap:8px;padding:12px 18px calc(14px + env(safe-area-inset-bottom));border-top:1px solid #ECEEF2}',
    '.ri-sheet__btn{display:flex;align-items:center;justify-content:center;gap:8px;min-height:50px;padding:10px 16px;border-radius:10px;font:inherit;font-size:15px;font-weight:800;text-decoration:none;cursor:pointer;white-space:nowrap;border:1px solid #B7BCC7;background:#fff;color:#171A21}',
    '.ri-sheet__btn--p{background:#1C2E55;border-color:#1C2E55;color:#fff}',
    '.ri-sheet__btn:focus-visible,.ri-sheet__x:focus-visible{outline:3px solid #1C2E55;outline-offset:2px}',
    '.ri-sheet__msg{min-height:1em;font-size:12.5px;font-weight:700;color:#2F8659;text-align:center}',
    'html.ri-lock,html.ri-lock body{overflow:hidden}'
  ].join('\n');

  function injectStyle(doc) {
    if (doc.getElementById('ri-sheet-style')) return;
    var el = doc.createElement('style');
    el.id = 'ri-sheet-style';
    el.textContent = STYLE;
    doc.head.appendChild(el);
  }

  function platform() {
    var nav = global.navigator || {};
    var ua = String(nav.userAgent || '');
    var ios = /iPhone|iPad|iPod/.test(ua) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
    var android = /Android/.test(ua);
    return { ios: ios, android: android, mobile: ios || android || /Mobi/.test(ua) };
  }

  function canShareFile(file) {
    try {
      var nav = global.navigator;
      return !!(file && nav && typeof nav.share === 'function' && typeof nav.canShare === 'function' && nav.canShare({ files: [file] }));
    } catch (e) { return false; }
  }

  function download(doc, href, name) {
    var a = doc.createElement('a');
    a.href = href; a.download = name; a.rel = 'noopener';
    doc.body.appendChild(a); a.click();
    setTimeout(function () { a.remove(); }, 1000);
  }

  /** 画像を出して、保存のしかたを案内する */
  function openSheet(canvas, data, opener) {
    var doc = global.document;
    injectStyle(doc);
    var old = doc.getElementById('riSheet');
    if (old) old.remove();

    var dataURL = canvas.toDataURL('image/png');
    var file = null;
    var p = platform();

    var wrapEl = doc.createElement('div');
    wrapEl.className = 'ri-sheet';
    wrapEl.id = 'riSheet';
    wrapEl.setAttribute('role', 'dialog');
    wrapEl.setAttribute('aria-modal', 'true');
    wrapEl.setAttribute('aria-labelledby', 'riSheetTitle');
    wrapEl.innerHTML = '<div class="ri-sheet__panel">'
      + '<div class="ri-sheet__head"><b id="riSheetTitle">ルートを画像で保存</b><button type="button" class="ri-sheet__x" data-ri-close>閉じる</button></div>'
      + '<div class="ri-sheet__body"><img class="ri-sheet__img" alt=""><p class="ri-sheet__hint"></p></div>'
      + '<div class="ri-sheet__acts"></div></div>';
    var img = wrapEl.querySelector('.ri-sheet__img');
    img.src = dataURL;
    img.alt = data.title + 'のルートの画像';
    var hint = wrapEl.querySelector('.ri-sheet__hint');
    var acts = wrapEl.querySelector('.ri-sheet__acts');
    var msg = doc.createElement('p');
    msg.className = 'ri-sheet__msg';
    msg.setAttribute('role', 'status');

    var say = function (t) { msg.textContent = t; };
    var mkBtn = function (label, primary, onClick) {
      var b = doc.createElement('button');
      b.type = 'button';
      b.className = 'ri-sheet__btn' + (primary ? ' ri-sheet__btn--p' : '');
      b.textContent = label;
      b.addEventListener('click', onClick);
      return b;
    };
    var shareFile = function () {
      if (!file) { say('画像を準備しています。もう一度押してください'); return; }
      global.navigator.share({ files: [file], title: 'ルート大全 — ' + data.title }).then(function () {
        say('保存・共有しました');
      }, function (e) {
        if (e && e.name === 'AbortError') return;
        download(doc, dataURL, data.file);
        say('画像をダウンロードしました');
      });
    };
    var dl = function () { download(doc, dataURL, data.file); say(p.android ? 'ダウンロードしました（フォトの「Download」に入ります）' : '画像をダウンロードしました'); };

    var render = function () {
      acts.innerHTML = '';
      var share = canShareFile(file);
      if (p.ios) {
        hint.innerHTML = '<b>「画像を保存する」</b>を押し、出てきたメニューで<b>「画像を保存」</b>を選ぶと写真アプリ（アルバム）に入ります。画像を長押しして<b>「"写真"に保存」</b>でも保存できます。';
        acts.appendChild(mkBtn('画像を保存する', true, share ? shareFile : dl));
      } else if (p.android) {
        hint.innerHTML = '<b>「画像を保存する」</b>で端末に保存され、フォト（ギャラリー）の「Download」に入ります。画像を長押しして<b>「画像をダウンロード」</b>でも保存できます。';
        acts.appendChild(mkBtn('画像を保存する', true, dl));
        if (share) acts.appendChild(mkBtn('LINE・X などに画像を送る', false, shareFile));
      } else {
        hint.innerHTML = 'PNG 画像（幅 1080px）として保存します。X や Instagram に投稿するときにそのまま使えます。';
        acts.appendChild(mkBtn('画像をダウンロード', true, dl));
        if (share) acts.appendChild(mkBtn('共有する', false, shareFile));
      }
      acts.appendChild(msg);
    };
    render();
    try {
      canvas.toBlob(function (blob) {
        if (!blob) return;
        try { file = new File([blob], data.file, { type: 'image/png' }); } catch (e) { file = null; }
        render();
      }, 'image/png');
    } catch (e) { /* データ URL だけで保存できる */ }

    var close = function () {
      wrapEl.remove();
      doc.documentElement.classList.remove('ri-lock');
      doc.removeEventListener('keydown', onKey);
      if (opener && opener.focus) { try { opener.focus(); } catch (e) { /* 戻せなくてもよい */ } }
    };
    var onKey = function (e) {
      if (e.key === 'Escape') { close(); return; }
      if (e.key !== 'Tab') return;
      var f = wrapEl.querySelectorAll('button, a[href]');
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && doc.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    wrapEl.addEventListener('click', function (e) {
      if (e.target === wrapEl || (e.target.closest && e.target.closest('[data-ri-close]'))) close();
    });
    doc.addEventListener('keydown', onKey);
    doc.body.appendChild(wrapEl);
    doc.documentElement.classList.add('ri-lock');
    wrapEl.querySelector('[data-ri-close]').focus();
    return wrapEl;
  }

  /** ボタンから呼ぶ。近くの [data-route-image] を描いて、保存用の画面を開く */
  function save(btn) {
    var box = findBox(btn);
    var bar = btn && btn.closest ? btn.closest('.rt-share, .sharebar') : null;
    var host = bar ? bar.querySelector('.rt-share__msg, .sharebar__msg') : null;
    var say = function (t) { if (host) host.textContent = t; };
    if (!box) { say('保存できるルートがありません'); return; }
    var data = collect(box);
    // 共有 URL は押したボタンの共有ブロックのものを使う（ファイル名の志望レベル）
    var share = btn && btn.closest ? btn.closest('.rt-share[data-rt-url]') : null;
    if (share && !box.getAttribute('data-ri-url')) {
      data.url = share.getAttribute('data-rt-url');
      if (!box.getAttribute('data-ri-file')) data.file = fileName(data.url);
    }
    if (!data.items.length) { say('保存できるルートがありません'); return; }
    try {
      openSheet(draw(data, global.document), data, btn);
    } catch (e) { say('画像を作れませんでした'); }
  }

  var api = { save: save, collect: collect, findBox: findBox, draw: draw, layout: layout, W: W };
  global.RTRouteImage = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
