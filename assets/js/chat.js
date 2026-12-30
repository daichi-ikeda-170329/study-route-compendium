/**
 * 右下の「ルート相談」チャット（全ページ）。
 *
 * 受け答えは assets/js/chat-engine.js、答えに使うデータは assets/generated/chat-kb.json
 * （build/generate-chat-kb.mjs）。**AI ではなく、サイトのデータだけで答える。**
 * どちらも、初めて開いたときに読む（ページの表示を重くしない）。
 *
 * ## 残すもの
 *
 * 会話は sessionStorage（キー rt-chat:v1）にだけ置き、同じタブで別のページへ移っても続けられる
 * ようにする。タブを閉じると消える。localStorage・Cookie・サーバーには何も置かない
 * （test/no-device-storage.test.mjs が見ている。プライバシーポリシーにも同じことを書いている）。
 *
 * ## 置き方
 *
 * - パソコン: 右下に 400×640 前後のパネル。ページは操作したまま読める
 * - スマホ（640px 未満）: 画面いっぱいのシート。会話のリンクを押したら閉じてから移る
 * - 画面下に固定のバー（科目ページの .tabbar・data-rc-avoid を付けた要素）があれば、その上に出す
 */
(function () {
  'use strict';
  if (window.__rtChat) return;
  window.__rtChat = true;

  var KEY = 'rt-chat:v1';
  var MAX_LOG = 80;
  var ENGINE_SRC = '/assets/js/chat-engine.js';
  var KB_SRC = '/assets/generated/chat-kb.json';
  var MOBILE = '(max-width: 639px)';

  var STYLE = [
    '.rc-fab{position:fixed;right:max(16px,env(safe-area-inset-right));bottom:calc(var(--rc-bottom,0px) + 16px + env(safe-area-inset-bottom));z-index:85;display:inline-flex;align-items:center;gap:8px;min-height:52px;padding:0 20px 0 16px;border:0;border-radius:999px;background:#1C2E55;color:#fff;font:700 14.5px/1 system-ui,-apple-system,"Hiragino Sans","Noto Sans JP",sans-serif;letter-spacing:.04em;box-shadow:0 8px 24px rgba(16,24,40,.22),0 2px 6px rgba(16,24,40,.12);cursor:pointer;transition:transform .15s,box-shadow .15s}',
    '.rc-fab:hover{transform:translateY(-1px);box-shadow:0 12px 28px rgba(16,24,40,.26)}',
    '.rc-fab:focus-visible{outline:3px solid #9DB7E8;outline-offset:3px}',
    '.rc-fab svg{flex:none}',
    '.rc-fab[hidden]{display:none}',
    '@media(max-width:639px){.rc-fab{min-height:48px;padding:0 16px 0 13px;font-size:13.5px}}',
    '.rc{position:fixed;right:max(16px,env(safe-area-inset-right));bottom:calc(var(--rc-bottom,0px) + 16px + env(safe-area-inset-bottom));z-index:95;width:min(420px,calc(100vw - 32px));height:min(660px,calc(100dvh - var(--rc-bottom,0px) - 32px));display:flex;flex-direction:column;background:#fff;color:#1d2433;border:1px solid #d9dde6;border-radius:16px;box-shadow:0 24px 60px rgba(16,24,40,.24),0 4px 12px rgba(16,24,40,.08);overflow:hidden;font:15px/1.7 system-ui,-apple-system,"Hiragino Sans","Noto Sans JP",sans-serif}',
    '.rc[hidden]{display:none}',
    '@media(max-width:639px){.rc{inset:0;width:auto;height:100dvh;border-radius:0;border:0;z-index:1001}}',
    '.rc__head{display:flex;align-items:center;gap:10px;padding:12px 10px 12px 16px;background:#1C2E55;color:#fff;flex:none}',
    '.rc__title{flex:1;min-width:0;display:flex;flex-direction:column;line-height:1.3}',
    '.rc__title b{font-size:15px;letter-spacing:.04em}',
    '.rc__title span{font-size:11.5px;color:#c9d6ef}',
    '.rc__hbtn{min-width:44px;min-height:44px;display:inline-flex;align-items:center;justify-content:center;gap:4px;padding:0 10px;border:0;border-radius:10px;background:transparent;color:#fff;font:600 12.5px/1 inherit;cursor:pointer}',
    '.rc__hbtn:hover{background:rgba(255,255,255,.12)}',
    '.rc__hbtn:focus-visible{outline:2px solid #9DB7E8;outline-offset:-2px}',
    '.rc__log{flex:1;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;padding:16px 14px 8px;background:#f6f7fa;display:flex;flex-direction:column;gap:10px}',
    '.rc-m{max-width:92%;padding:10px 13px;border-radius:14px;background:#fff;border:1px solid #e3e6ee;font-size:14px;line-height:1.75;word-break:break-word;overflow-wrap:anywhere}',
    '.rc-m--me{align-self:flex-end;background:#1C2E55;color:#fff;border-color:#1C2E55;border-bottom-right-radius:4px}',
    '.rc-m--bot{align-self:flex-start;border-bottom-left-radius:4px}',
    '.rc-m p{margin:0}.rc-m p+p,.rc-m p+ul,.rc-m ul+p,.rc-m .rc-card+p,.rc-m p+.rc-card,.rc-m .rc-card+.rc-card,.rc-m ol+p,.rc-m .rc-card+ol,.rc-m p+ol,.rc-m .rc-tbl+p,.rc-m p+.rc-tbl{margin-top:8px}',
    '.rc-m a{color:#24427C;text-decoration:underline;text-underline-offset:2px;text-decoration-color:#9DB7E8}',
    '.rc-m--me a{color:#fff}',
    '.rc-h{font-weight:700;color:#1C2E55}',
    '.rc-note{font-size:13px;color:#4a5263}',
    '.rc-list{margin:4px 0 0;padding-left:1.2em}.rc-list li{margin:2px 0}',
    '.rc-card{border:1px solid #dfe4ef;border-radius:10px;padding:10px 12px;background:#fafbfd}',
    '.rc-card__lead{font-size:11.5px;font-weight:700;color:#B5432A;letter-spacing:.04em}',
    '.rc-card__t{font-weight:700;font-size:14.5px}',
    '.rc-card__m{font-size:12px;color:#5b6475;margin-top:2px}',
    '.rc-card__f{font-size:12.5px;margin-top:4px}',
    '.rc-route{margin:8px 0 0;padding-left:1.4em}.rc-route li{margin:6px 0}',
    '.rc-route__r{display:block;font-size:11.5px;font-weight:700;color:#5b6475}',
    '.rc-route__n{display:block;font-size:12.5px;color:#4a5263}',
    '.rc-links{display:flex;flex-direction:column;gap:2px;font-size:13px}',
    '.rc-links a{padding:4px 0}',
    '.rc-tbl{overflow-x:auto;margin:0 -4px}',
    '.rc-tbl table{border-collapse:collapse;font-size:12.5px;min-width:100%}',
    '.rc-tbl th,.rc-tbl td{border:1px solid #e3e6ee;padding:6px 8px;vertical-align:top;text-align:left;white-space:normal}',
    '.rc-tbl thead th{background:#f1f3f8}',
    '.rc-tbl tbody th{white-space:nowrap;background:#fafbfd;font-weight:600}',
    '.rc-sum{display:flex;flex-direction:column;gap:2px;padding:10px 0;border-top:1px solid #e3e6ee;font-size:13px}',
    '.rc-sum b{font-size:14px;color:#1C2E55}',
    '.rc-acts{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}',
    '.rc-act{min-height:44px;display:inline-flex;align-items:center;gap:6px;padding:0 14px;border-radius:10px;border:1px solid #c9d1e0;background:#fff;color:#1C2E55;font:700 13px/1 inherit;cursor:pointer;text-decoration:none}',
    '.rc-m a.rc-act{text-decoration:none;color:#1C2E55}',
    '.rc-m a.rc-act--line,.rc-act--line{background:#06C755;border-color:#06C755;color:#fff}',
    '.rc__choices{flex:none;display:flex;flex-wrap:wrap;gap:8px;padding:10px 12px;max-height:38%;overflow-y:auto;border-top:1px solid #e3e6ee;background:#fff}',
    '.rc__choices:empty{display:none}',
    '.rc-c{min-height:44px;display:inline-flex;flex-direction:column;justify-content:center;align-items:flex-start;padding:7px 14px;border:1px solid #c9d1e0;border-radius:12px;background:#fff;color:#1C2E55;font:700 13.5px/1.35 inherit;text-align:left;cursor:pointer;max-width:100%}',
    '.rc-c span{font-weight:500;font-size:11.5px;color:#5b6475;margin-top:2px}',
    '.rc-c:hover{border-color:#1C2E55;background:#f3f6fc}',
    '.rc-c:focus-visible,.rc-act:focus-visible,.rc__send:focus-visible,.rc__in:focus-visible{outline:3px solid #9DB7E8;outline-offset:1px}',
    '.rc__form{flex:none;display:flex;gap:8px;padding:10px 12px calc(10px + env(safe-area-inset-bottom));border-top:1px solid #e3e6ee;background:#fff}',
    '.rc__in{flex:1;min-width:0;min-height:44px;padding:0 12px;border:1px solid #c9d1e0;border-radius:10px;font:16px/1.4 inherit;color:#1d2433;background:#fff}',
    '.rc__send{min-width:64px;min-height:44px;border:0;border-radius:10px;background:#1C2E55;color:#fff;font:700 14px/1 inherit;cursor:pointer}',
    '.rc__send:disabled{opacity:.5;cursor:default}',
    '.rc__busy{align-self:flex-start;display:inline-flex;gap:5px;padding:12px 14px;border-radius:14px;border-bottom-left-radius:4px;background:#fff;border:1px solid #e3e6ee}',
    '.rc__busy i{width:7px;height:7px;border-radius:50%;background:#9aa3b5;animation:rcDot 1s infinite ease-in-out}',
    '.rc__busy i:nth-child(2){animation-delay:.15s}.rc__busy i:nth-child(3){animation-delay:.3s}',
    '@keyframes rcDot{0%,80%,100%{opacity:.35;transform:translateY(0)}40%{opacity:1;transform:translateY(-3px)}}',
    '.rc-route__h{font-size:11.5px;color:#5b6475;margin-left:6px;white-space:nowrap}',
    '.rc__sugg{flex:none;margin:0;padding:4px 0;list-style:none;max-height:min(232px,34%);overflow-y:auto;border-top:1px solid #e3e6ee;background:#fff}',
    '.rc__sugg[hidden]{display:none}',
    '.rc-s{min-height:44px;display:flex;flex-direction:column;justify-content:center;padding:6px 14px;cursor:pointer;font-size:14px;line-height:1.35;color:#1d2433}',
    '.rc-s small{font-size:11.5px;color:#5b6475}',
    '.rc-s[aria-selected="true"],.rc-s:hover{background:#eef2fa}',
    '.rc-spacer{height:0}',
    '@media(max-width:639px){.rc-spacer{height:84px}}',
    '@media(max-width:419px){.rc__title span{display:none}}',
    '@media(max-width:359px){.rc__hbtn{padding:0 7px}}',
    '@media(max-width:639px){.rc__choices{max-height:32%}}',
    '.rc--typing .rc__choices{display:none}',
    '.rc__sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}',
    '@media print{.rc,.rc-fab{display:none!important}}',
    '@media(prefers-reduced-motion:reduce){.rc-fab{transition:none}.rc__busy i{animation:none}}',
  ].join('\n');

  var ICON = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z"/><path d="M8.5 12h.01M12 12h.01M15.5 12h.01"/></svg>';

  /* ---------- 状態（sessionStorage だけ） ---------- */

  var store = { state: null, log: [], choices: [], open: false };
  function load() {
    try {
      var raw = window.sessionStorage.getItem(KEY);
      if (raw) {
        var v = JSON.parse(raw);
        if (v && Array.isArray(v.log)) store = { state: v.state || null, log: v.log.slice(-MAX_LOG), choices: v.choices || [], open: !!v.open };
      }
    } catch (e) { /* 使えない環境では、このページの中だけで動く */ }
  }
  function save() {
    try { window.sessionStorage.setItem(KEY, JSON.stringify({ state: store.state, log: store.log.slice(-MAX_LOG), choices: store.choices, open: store.open })); } catch (e) { /* 同上 */ }
  }

  /* ---------- 読み込み ---------- */

  var kb = null, kbPromise = null;
  function script(src) {
    return new Promise(function (ok, ng) {
      if (window.RTChatEngine) return ok();
      var s = document.createElement('script');
      s.src = src; s.async = true; s.onload = function () { ok(); }; s.onerror = ng;
      document.head.appendChild(s);
    });
  }
  function json(url) {
    return fetch(url, { credentials: 'same-origin' }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
  }
  function ready() {
    if (!kbPromise) {
      kbPromise = Promise.all([script(ENGINE_SRC), json(KB_SRC)]).then(function (r) { kb = r[1]; kb.ext = {}; return kb; });
      kbPromise.catch(function () { kbPromise = null; });
    }
    return kbPromise;
  }
  /** エンジンが求めた追加データ（books:<科目> / unis:<科目>）を読む */
  function fetchNeed(keys) {
    return Promise.all(keys.map(function (k) {
      var m = /^(books|unis):([a-z]+)$/.exec(k);
      if (!m) return null;
      return json('/assets/generated/subjects/' + m[2] + '.' + m[1] + '.json').then(function (d) { kb.ext[k] = d; });
    }));
  }

  /* ---------- 画面 ---------- */

  var fab, panel, log, choicesEl, form, input, send, live, sugg, lastFocus = null, busy = false;
  var suggItems = [], suggIdx = -1, suggTimer = 0;

  function build() {
    var st = document.createElement('style');
    st.id = 'rc-style';
    st.textContent = STYLE;
    document.head.appendChild(st);

    fab = document.createElement('button');
    fab.type = 'button';
    fab.className = 'rc-fab';
    fab.setAttribute('aria-haspopup', 'dialog');
    fab.setAttribute('aria-controls', 'rcPanel');
    fab.setAttribute('aria-expanded', 'false');
    fab.innerHTML = ICON + '<span>ルート相談</span>';
    fab.addEventListener('click', function () { open(true); });

    panel = document.createElement('section');
    panel.className = 'rc';
    panel.id = 'rcPanel';
    panel.hidden = true;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-labelledby', 'rcTitle');
    panel.innerHTML =
      '<div class="rc__head"><div class="rc__title"><b id="rcTitle">ルート相談</b><span>サイトのデータで回答（AI ではありません）</span></div>' +
      '<button type="button" class="rc__hbtn" data-rc="summary">まとめ</button>' +
      '<button type="button" class="rc__hbtn" data-rc="restart">最初から</button>' +
      '<button type="button" class="rc__hbtn" data-rc="close" aria-label="相談を閉じる"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>' +
      '<div class="rc__log" role="log" aria-live="polite" aria-relevant="additions" tabindex="0" aria-label="相談の会話"></div>' +
      '<div class="rc__choices" role="group" aria-label="選択肢"></div>' +
      '<ul class="rc__sugg" id="rcSugg" role="listbox" aria-label="入力の候補" hidden></ul>' +
      '<form class="rc__form" autocomplete="off"><label class="rc__sr" for="rcIn">相談したいことを入力</label>' +
      '<input class="rc__in" id="rcIn" type="text" enterkeyhint="send" maxlength="200" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="rcSugg" placeholder="例: 明治の英語、偏差値50">' +
      '<button class="rc__send" type="submit">送信</button></form>' +
      '<div class="rc__sr" aria-live="assertive"></div>';
    log = panel.querySelector('.rc__log');
    choicesEl = panel.querySelector('.rc__choices');
    form = panel.querySelector('.rc__form');
    input = panel.querySelector('.rc__in');
    send = panel.querySelector('.rc__send');
    live = panel.querySelector('.rc__sr[aria-live]');
    sugg = panel.querySelector('.rc__sugg');

    panel.addEventListener('click', onPanelClick);
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var t = input.value.trim();
      if (!t || busy) return;
      input.value = '';
      hideSugg();
      ask({ text: t }, t);
    });
    input.addEventListener('input', function () { clearTimeout(suggTimer); suggTimer = setTimeout(updateSugg, 90); });
    input.addEventListener('keydown', onInputKey);
    input.addEventListener('blur', function () { setTimeout(hideSugg, 150); });
    /* 候補は押した瞬間にフォーカスを入力欄から奪わない（blur で消えないように） */
    sugg.addEventListener('mousedown', function (e) { e.preventDefault(); });
    sugg.addEventListener('click', function (e) {
      var li = e.target.closest('[data-i]');
      if (li) chooseSugg(+li.getAttribute('data-i'));
    });
    /* Escape で閉じる。前のページから開いたまま来たときは、フォーカスがまだ本文側（body）にあるので
       文書全体で受ける。ほかのダイアログや入力欄にフォーカスがあるときは、そちらに任せる */
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || panel.hidden) return;
      var a = document.activeElement;
      if (panel.contains(a) || !a || a === document.body) { e.preventDefault(); close(); }
    });

    /* スマホでは右下のボタンがページの最後の行に重ならないよう、ページの下に余白を足す */
    var spacer = document.createElement('div');
    spacer.className = 'rc-spacer';
    spacer.setAttribute('aria-hidden', 'true');
    document.body.appendChild(spacer);
    document.body.appendChild(panel);
    document.body.appendChild(fab);
    /* スマホのキーボードが開いたら、見えている高さにパネルを合わせる（入力欄が隠れないように） */
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', fitViewport);
      window.visualViewport.addEventListener('scroll', fitViewport);
    }
    placeAboveBars();
    /* 固定のバーは途中で出たり消えたりすることがあるので、スクロールでも測り直す
       （書籍ページのスマホ追従購入バー .buybar は 2026-12-30 に廃止した） */
    var queued = false;
    var later = function () { if (queued) return; queued = true; requestAnimationFrame(function () { queued = false; placeAboveBars(); }); };
    window.addEventListener('resize', later);
    window.addEventListener('scroll', later, { passive: true });
    /* バーの出し入れがスクロールと関係なく起きても、次にスクロールするまでボタンがバーに
       重ならないよう、バー自体の変化でも測り直す */
    if ('MutationObserver' in window) {
      var mo = new MutationObserver(later);
      var bars = document.querySelectorAll('.tabbar,[data-rc-avoid]');
      for (var b = 0; b < bars.length; b++) mo.observe(bars[b], { attributes: true, attributeFilter: ['hidden', 'class', 'style'] });
      mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    }
    setTimeout(placeAboveBars, 1200);
  }

  /** 画面下に固定のバーがあれば、その高さぶん上げる */
  function placeAboveBars() {
    var h = 0;
    var bars = document.querySelectorAll('.tabbar,[data-rc-avoid]');
    for (var i = 0; i < bars.length; i++) {
      var el = bars[i], cs = window.getComputedStyle(el);
      if (cs.position !== 'fixed' || cs.display === 'none' || cs.visibility === 'hidden') continue;
      var r = el.getBoundingClientRect();
      if (r.height && r.bottom >= window.innerHeight - 2) h = Math.max(h, r.height);
    }
    document.documentElement.style.setProperty('--rc-bottom', h + 'px');
  }

  function isMobile() { return window.matchMedia && window.matchMedia(MOBILE).matches; }

  function fitViewport() {
    if (!panel) return;
    var vv = window.visualViewport;
    if (!vv || panel.hidden || !isMobile()) { panel.style.height = ''; panel.style.top = ''; panel.style.bottom = ''; return; }
    panel.style.top = vv.offsetTop + 'px';
    panel.style.bottom = 'auto';
    panel.style.height = vv.height + 'px';
    log.scrollTop = log.scrollHeight;
  }

  /* ---------- 入力の候補（書名・大学名） ---------- */

  function updateSugg() {
    var v = input.value.trim();
    if (!kb || !window.RTChatEngine || !window.RTChatEngine.suggest || v.length < 2 || v.length > 24 || busy) return hideSugg();
    suggItems = window.RTChatEngine.suggest(kb, v, 5);
    /* 入力と同じ 1 件だけなら出さない */
    if (!suggItems.length || (suggItems.length === 1 && suggItems[0].label === v)) return hideSugg();
    suggIdx = -1;
    sugg.innerHTML = '';
    suggItems.forEach(function (x, i) {
      var li = document.createElement('li');
      li.className = 'rc-s';
      li.id = 'rcS' + i;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'false');
      li.setAttribute('data-i', i);
      li.textContent = x.label;
      if (x.sub) { var sm = document.createElement('small'); sm.textContent = x.sub; li.appendChild(sm); }
      sugg.appendChild(li);
    });
    sugg.hidden = false;
    panel.classList.add('rc--typing');
    input.setAttribute('aria-expanded', 'true');
    input.removeAttribute('aria-activedescendant');
  }
  function hideSugg() {
    if (!sugg) return;
    sugg.hidden = true;
    sugg.innerHTML = '';
    panel.classList.remove('rc--typing');
    suggItems = []; suggIdx = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }
  function moveSugg(d) {
    if (!suggItems.length) return;
    suggIdx = (suggIdx + d + suggItems.length) % suggItems.length;
    var items = sugg.querySelectorAll('.rc-s');
    for (var i = 0; i < items.length; i++) items[i].setAttribute('aria-selected', i === suggIdx ? 'true' : 'false');
    input.setAttribute('aria-activedescendant', 'rcS' + suggIdx);
    items[suggIdx].scrollIntoView({ block: 'nearest' });
  }
  function chooseSugg(i) {
    var x = suggItems[i];
    if (!x || busy) return;
    input.value = '';
    hideSugg();
    ask({ text: x.label }, x.label);
  }
  function onInputKey(e) {
    if (sugg.hidden) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); moveSugg(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); moveSugg(-1); }
    else if (e.key === 'Enter' && suggIdx >= 0 && !e.isComposing) { e.preventDefault(); chooseSugg(suggIdx); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); hideSugg(); }
  }

  function onPanelClick(e) {
    var t = e.target.closest('[data-rc],[data-v],a');
    if (!t) return;
    if (t.tagName === 'A') {
      /* スマホでは画面いっぱいなので、閉じてから移る（戻ってきたとき会話は残っている） */
      if (isMobile()) { store.open = false; save(); }
      return;
    }
    var k = t.getAttribute('data-rc');
    if (k === 'close') return close();
    if (k === 'restart') { store.log = []; log.innerHTML = ''; return ask({ choice: 'act:restart' }, null); }
    if (k === 'summary') return ask({ choice: 'act:summary' }, 'まとめを見る');
    if (k === 'copy') return copy(t);
    if (t.hasAttribute('data-v')) {
      if (busy) return;
      ask({ choice: t.getAttribute('data-v') }, t.getAttribute('data-label'));
    }
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function lineURL(text) {
    var T = window.RTShareText;
    return T && T.lineURL ? T.lineURL(text) : 'https://line.me/R/share?text=' + encodeURIComponent(text);
  }

  function bubble(entry) {
    var d = document.createElement('div');
    d.className = 'rc-m ' + (entry.me ? 'rc-m--me' : 'rc-m--bot');
    if (entry.me) d.textContent = entry.text;
    else {
      d.innerHTML = entry.html;
      if (entry.summary) {
        var acts = document.createElement('div');
        acts.className = 'rc-acts';
        acts.innerHTML = '<button type="button" class="rc-act" data-rc="copy">まとめをコピー</button>' +
          '<a class="rc-act rc-act--line" target="_blank" rel="noopener noreferrer" href="' + esc(lineURL(entry.summary)) + '">LINEで送る</a>';
        acts.querySelector('[data-rc="copy"]').setAttribute('data-text', entry.summary);
        d.appendChild(acts);
      }
    }
    return d;
  }

  function renderLog() {
    log.innerHTML = '';
    store.log.forEach(function (e) { log.appendChild(bubble(e)); });
    log.scrollTop = log.scrollHeight;
  }

  function renderChoices() {
    choicesEl.innerHTML = '';
    (store.choices || []).forEach(function (c) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'rc-c';
      b.setAttribute('data-v', c.value);
      b.setAttribute('data-label', c.label);
      b.textContent = c.label;
      if (c.sub) { var s = document.createElement('span'); s.textContent = c.sub; b.appendChild(s); }
      choicesEl.appendChild(b);
    });
  }

  function push(entry) {
    store.log.push(entry);
    if (store.log.length > MAX_LOG) store.log = store.log.slice(-MAX_LOG);
    var el = bubble(entry);
    log.appendChild(el);
    return el;
  }

  function setBusy(on) {
    busy = on;
    send.disabled = on;
    var b = log.querySelector('.rc__busy');
    if (on && !b) { b = document.createElement('div'); b.className = 'rc__busy'; b.setAttribute('role', 'status'); b.innerHTML = '<i></i><i></i><i></i><span class="rc__sr">答えを用意しています</span>'; log.appendChild(b); log.scrollTop = log.scrollHeight; }
    if (!on && b) b.remove();
  }

  function ask(input, label) {
    /* ボタンで答えたら、次の選択肢の先頭へフォーカスを移す（キーボードで続けられるように） */
    var fromChoice = document.activeElement && choicesEl.contains(document.activeElement);
    if (label) push({ me: true, text: label });
    store.choices = [];
    renderChoices();
    setBusy(true);
    var run = function () {
      var r = window.RTChatEngine.respond(kb, store.state, input);
      if (r.need && r.need.length) return fetchNeed(r.need).then(run);
      return r;
    };
    return ready().then(run).then(function (r) {
      setBusy(false);
      store.state = r.state;
      var first = null;
      r.messages.forEach(function (m) { var el = push({ html: m.html, summary: m.summary || null }); if (!first) first = el; });
      store.choices = r.choices || [];
      renderChoices();
      save();
      if (fromChoice) { var fc = choicesEl.querySelector('.rc-c'); (fc || input).focus({ preventScroll: true }); }
      /* 長い答えは頭から読めるように、答えの先頭までだけ送る */
      if (first) log.scrollTop = Math.max(0, first.offsetTop - log.offsetTop - 8);
      if (live) live.textContent = '';
    }, function () {
      setBusy(false);
      push({ html: '<p>相談のデータを読み込めませんでした。通信の状態を確かめて、もう一度お試しください。</p>' });
      store.choices = [{ label: 'もう一度試す', value: input.choice || 'act:subjects' }];
      renderChoices();
    });
  }

  function copy(btn) {
    var text = btn.getAttribute('data-text') || '';
    var done = function () { btn.textContent = 'コピーしました'; if (live) live.textContent = 'まとめをコピーしました'; setTimeout(function () { btn.textContent = 'まとめをコピー'; }, 2000); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); });
    } else { fallbackCopy(text); done(); }
  }
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) { /* 手で選んでもらう */ }
    ta.remove();
  }

  function open(byUser) {
    if (!panel) build();
    if (byUser) lastFocus = document.activeElement;
    panel.hidden = false;
    fab.hidden = true;
    fab.setAttribute('aria-expanded', 'true');
    store.open = true;
    save();
    if (isMobile()) { document.documentElement.style.overflow = 'hidden'; fitViewport(); }
    renderLog();
    renderChoices();
    if (!store.log.length) ask(null, null);
    else ready();
    if (byUser) setTimeout(function () { (isMobile() ? panel.querySelector('[data-rc="close"]') : input).focus(); }, 0);
  }

  function close() {
    panel.hidden = true;
    fab.hidden = false;
    fab.setAttribute('aria-expanded', 'false');
    document.documentElement.style.overflow = '';
    hideSugg();
    fitViewport();
    store.open = false;
    save();
    (lastFocus && document.contains(lastFocus) ? lastFocus : fab).focus();
  }

  function init() {
    load();
    build();
    /* パソコンでは、前のページで開いていたらそのまま開いておく（スマホは画面を覆うので開かない） */
    if (store.open && !isMobile()) open(false);
  }

  window.RTChat = { open: function () { open(true); } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
