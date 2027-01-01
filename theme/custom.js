/* NanoHive ABS - hobesman fork customizations */

// Fork-only additions live here, not in the upstream theme files, so the daily
// upstream merge rarely conflicts. Injected after book-details.js by the
// '</html>' sub_filter in default.conf.template.
// Runs on both of the theme's versions: window.NH3 (theme3/app.js) is there on
// Audiobookshelf 3 only, and marks the places where the two pages differ.

(function () {
  'use strict';

  // ==========================================
  // Readaloud badge: a speaker icon on the corner of the Read button (on the
  // book page, and on the home page carousel's slides) when the item has an
  // ebook file with "readaloud" in its filename. Clicking it opens the
  // read-along reader.
  // Absolutely positioned inside the button, so the button row's layout (and
  // where it wraps) is unchanged.
  // ==========================================
  const css = `
    .nh-ra-badge {
        position: absolute; top: -9px; right: -9px; z-index: 2;
        display: inline-flex; align-items: center; justify-content: center;
        width: 26px; height: 26px; border-radius: 50%;
        color: var(--nh-amber, #e0c27a) !important;
        background: var(--nh-canvas, #14110d) !important;
        border: 1.5px solid var(--nh-amber, #e0c27a) !important;
        box-shadow: 0 2px 6px rgba(0,0,0,0.45);
        cursor: pointer; transition: transform .15s ease;
    }
    .nh-ra-badge svg { width: 15px; height: 15px; }
    .nh-ra-badge:hover { transform: scale(1.15); }
    .nh-hero-read .nh-ra-badge, .nh-hero-read .nh-ra-badge * { color: var(--nh-amber, #e0c27a) !important; }
    /* core.js forces dark text on everything in the Read button
       (body #page-wrapper #item-page-wrapper button.abs-btn.bg-info *),
       so the badge's colors need a more specific selector to win. */
    body #page-wrapper #item-page-wrapper #nh-readaloud-badge,
    body #page-wrapper #item-page-wrapper #nh-readaloud-badge *,
    html body .page-wrapper .page-bg-gradient #nh-readaloud-badge#nh-readaloud-badge,
    html body .page-wrapper .page-bg-gradient #nh-readaloud-badge#nh-readaloud-badge * {
        color: var(--nh-amber, #e0c27a) !important;
    }
  `;
  const style = document.createElement('style');
  style.id = 'nh-custom-css';
  style.textContent = css;
  document.head.appendChild(style);

  // Inline SVG rather than a material-symbols ligature: ligatures do not always
  // substitute in injected markup (see NH_SA_CHEV in enhancements.js).
  const SPEAKER_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<path d="M11 5 6 9H3v6h3l5 4z" fill="currentColor"/>'
    + '<path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg>';

  const READALOUD_RE = /readaloud/i;
  const cache = {}; // itemId -> readaloudFile() result, '' (none) or 'pending'

  function token() {
    // ABS 3 logs in with a cookie; this marker makes theme3's fetch use it.
    if (window.NH3) return window.NH3.user ? window.NH3.TOKEN : '';
    if (window.__NH_TOKEN) return window.__NH_TOKEN;
    try {
      const st = window.$nuxt && window.$nuxt.$store;
      const t = st && (st.getters['user/getToken'] || (st.state.user.user && (st.state.user.user.accessToken || st.state.user.user.token)));
      if (t) return t;
    } catch (e) {}
    try { return localStorage.getItem('token') || ''; } catch (e) { return ''; }
  }

  window.__nhFork = { token: token };

  // -> { name, ino, primary } for the readaloud ebook, or '' when there is none.
  function readaloudFile(item) {
    const files = [];
    ((item && item.libraryFiles) || []).forEach((f) => {
      if (f && f.fileType === 'ebook' && f.metadata) files.push({ name: f.metadata.filename || '', ino: f.ino });
    });
    const ef = item && item.media && item.media.ebookFile;
    if (ef && ef.metadata) files.push({ name: ef.metadata.filename || '', ino: ef.ino });
    const hit = files.find((f) => READALOUD_RE.test(f.name));
    if (!hit) return '';
    const md = (item.media && item.media.metadata) || {};
    return { name: hit.name, ino: hit.ino, primary: !!(ef && String(ef.ino) === String(hit.ino)),
      title: md.title || '', author: md.authorName || '' };
  }

  // The carousel fetches each slide's full record (expanded=1) anyway: read the
  // readaloud file from those answers instead of asking ABS again.
  const ITEM_RE = /\/api\/items\/([0-9a-f-]{36})\?(?:[^#]*&)?expanded=1(?:&|$)/;
  const f0 = window.fetch;
  window.fetch = function (input) {
    const p = f0.apply(this, arguments);
    try {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      const m = ITEM_RE.exec(url);
      if (m && (cache[m[1]] === undefined || cache[m[1]] === 'pending')) {
        p.then((r) => {
          if (!r || !r.ok) return;
          r.clone().json().then((item) => { if (item && item.id === m[1]) { cache[m[1]] = readaloudFile(item); queueTick(); } }).catch(() => {});
        }).catch(() => {});
      }
    } catch (e) {}
    return p;
  };

  function lookup(itemId) {
    cache[itemId] = 'pending';
    const t = token();
    fetch('/api/items/' + encodeURIComponent(itemId) + '?expanded=1', {
      headers: t ? { Authorization: 'Bearer ' + t } : {},
      credentials: 'include',
    })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((item) => { cache[itemId] = readaloudFile(item); tick(); })
      .catch(() => { // no badge for now; try again in 15s
        cache[itemId] = '';
        setTimeout(() => { if (cache[itemId] === '') delete cache[itemId]; }, 15000);
      });
  }

  // The Read button in the action row (the same row book-details.js anchors the
  // ratings under). ABS only shows it when the item has a primary ebook.
  // Matched by its label (localized via ABS's strings), then by ABS's
  // bg-info class.
  function findReadButton() {
    const row = (window.NH3 && document.querySelector('.page-bg-gradient div.flex.flex-wrap.pt-4'))
      || document.querySelector('#item-page-wrapper .flex.items-center.justify-center.md\\:justify-start.pt-4')
      || document.querySelector('#item-page-wrapper [class*="pt-4 flex"]');
    if (!row) return null;
    const btns = Array.from(row.querySelectorAll(':scope > button'));
    const s = (window.$nuxt && window.$nuxt.$strings) || {};
    const labels = [s.ButtonRead, 'Read']
      .filter(Boolean).map((x) => x.toLowerCase());
    const label = (b) => Array.from(b.childNodes)
      .filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim().toLowerCase();
    return btns.find((b) => labels.includes(label(b)))
      || btns.find((b) => b.classList.contains('bg-info'))
      || null;
  }

  function makeBadge(id) {
    const badge = document.createElement('span');
    if (id) badge.id = id;
    badge.className = 'nh-ra-badge';
    badge.setAttribute('role', 'button');
    badge.tabIndex = 0;
    badge.innerHTML = SPEAKER_SVG;
    // It sits inside a Read button: its click opens the read-along reader
    // (theme/reader/readalong.js, loaded on first use), not ABS's reader.
    const go = (e) => {
      e.stopPropagation(); e.preventDefault();
      const f = cache[badge.dataset.item];
      if (!f || !f.ino) return;
      import('/_nh/reader/readalong.js')
        .then((m) => m.open({ itemId: badge.dataset.item, ino: f.ino, primary: f.primary, title: f.title, author: f.author }))
        .catch((er) => { console.error('[nh-readalong]', er); alert('Could not open the read-along reader.'); });
    };
    badge.addEventListener('click', go);
    badge.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') go(e); });
    return badge;
  }
  function place(badge, btn, itemId, file) {
    badge.dataset.item = itemId;
    badge.title = 'Read and listen at the same time';
    badge.setAttribute('aria-label', badge.title);
    if (getComputedStyle(btn).position === 'static') btn.style.position = 'relative';
    if (window.NH3) btn.style.setProperty('overflow', 'visible', 'important'); // ABS 3 buttons clip, the badge sits past the corner
    btn.appendChild(badge);
  }

  // Home page carousel: each slide's banner carries its item id
  // (enhancements.js, marked hook). Slides are rebuilt freely, so this checks
  // every Read button each tick and only touches ones without their badge.
  function heroTick() {
    document.querySelectorAll('#nh-hero-container .nh-hero-banner[data-item-id]').forEach((banner) => {
      const id = banner.dataset.itemId;
      const btn = banner.querySelector('.nh-hero-read');
      if (!id || !btn) return;
      const file = cache[id];
      if (file === undefined) { lookup(id); return; } // the carousel's own answer was missed
      const have = btn.querySelector('.nh-ra-badge');
      if (!file || file === 'pending') { if (have) have.remove(); return; }
      if (have && have.dataset.item === id) return;
      if (have) have.remove();
      place(makeBadge(''), btn, id, file);
    });
  }

  function tick() {
    heroTick();
    const m = window.location.pathname.match(/\/item\/([^/?#]+)/);
    const itemId = m ? m[1] : null;
    let badge = document.getElementById('nh-readaloud-badge');

    const file = itemId ? cache[itemId] : '';
    if (itemId && file === undefined) lookup(itemId);
    const btn = itemId && file && file !== 'pending' ? findReadButton() : null;

    if (!btn) {
      if (badge) badge.remove();
      return;
    }
    if (badge && badge.dataset.item === itemId && badge.parentElement === btn) return;

    if (!badge) badge = makeBadge('nh-readaloud-badge');
    place(badge, btn, itemId, file);
  }

  let queued = false;
  function queueTick() {
    if (queued) return;
    queued = true;
    setTimeout(() => { queued = false; try { tick(); } catch (e) {} }, 80);
  }
  try {
    new MutationObserver(queueTick).observe(document.documentElement, { childList: true, subtree: true });
  } catch (e) {}
  setInterval(queueTick, 1000);
})();

(function () {
  'use strict';

  // ==========================================
  // Request a book: a top-bar button opening a ReadMeABook search. Requesting a
  // result first runs a fuzzy search of the ABS library and asks the user to
  // confirm the book is not already there; only then is it sent to RMAB.
  // RMAB is reached through the /_nh/rmab/* bridge (fork/nh-fork.locations.template),
  // which adds the RMAB token server side. The button only appears when that
  // bridge is configured (NH_RMAB_URL).
  // ==========================================
  const css = `
    #nh-rq-btn {
        display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 12px;
        margin: 0 8px 0 4px; border-radius: 999px; cursor: pointer; white-space: nowrap;
        border: 1px solid var(--nh-hairline-lit, rgba(255,255,255,0.14));
        background: var(--nh-raised, #221e1a); color: var(--nh-text-2, #d8cfc2);
        font-family: var(--nh-sans, system-ui); font-size: 0.85rem; flex-shrink: 0;
        transition: border-color .15s ease, color .15s ease;
    }
    #nh-rq-btn:hover { border-color: var(--nh-amber, #e0c27a); color: var(--nh-text-1, #f4eee2); }
    #nh-rq-btn svg { width: 16px; height: 16px; flex-shrink: 0; }
    @media (max-width: 1100px) { header[cy-id="appbar"] #nh-rq-btn { padding: 0 8px; margin: 0 4px; } header[cy-id="appbar"] #nh-rq-btn .nh-rq-btn-label { display: none; } }
    @media (max-width: 767px) { #nh-rq-btn { padding: 0 8px; margin: 0 4px; } #nh-rq-btn .nh-rq-btn-label { display: none; } }

    #nh-rq { position: fixed; inset: 0; z-index: 600; display: flex; justify-content: center; align-items: flex-start; padding-top: 8vh; font-family: var(--nh-sans, system-ui); }
    #nh-rq .nh-rq-bg { position: absolute; inset: 0; background: rgba(10,8,6,0.6); backdrop-filter: blur(3px); }
    #nh-rq .nh-rq-box { position: relative; width: min(94vw, 640px); max-height: 82vh; display: flex; flex-direction: column; background: var(--nh-raised, #221e1a); border: 1px solid var(--nh-hairline-lit, rgba(255,255,255,0.14)); border-radius: 16px; box-shadow: 0 24px 70px rgba(0,0,0,0.6); color: var(--nh-text-2, #d8cfc2); }
    #nh-rq .nh-rq-head { display: flex; align-items: center; gap: 10px; padding: 16px 18px 12px; }
    #nh-rq .nh-rq-title { font-family: var(--nh-serif, Georgia, serif); font-size: 1.25rem; color: var(--nh-text-1, #f4eee2); flex: 1; }
    #nh-rq .nh-rq-x { background: none; border: none; color: var(--nh-muted-2, #8a8075); font-size: 1.5rem; line-height: 1; cursor: pointer; padding: 2px 6px; }
    #nh-rq .nh-rq-x:hover { color: var(--nh-text-1, #f4eee2); }
    #nh-rq .nh-rq-search { position: relative; margin: 0 18px 12px; }
    #nh-rq .nh-rq-search svg { position: absolute; left: 13px; top: 50%; transform: translateY(-50%); width: 17px; height: 17px; color: var(--nh-muted-2, #8a8075); pointer-events: none; }
    #nh-rq .nh-rq-search input { width: 100%; box-sizing: border-box; padding: 10px 14px 10px 40px; border-radius: 999px; border: 1px solid var(--nh-hairline-lit, rgba(255,255,255,0.14)); background: rgba(0,0,0,0.25); color: var(--nh-text-1, #f4eee2); font-size: 0.95rem; }
    #nh-rq .nh-rq-search input:focus { outline: none; border-color: var(--nh-amber, #e0c27a); }
    #nh-rq .nh-rq-body { overflow-y: auto; padding: 0 18px 14px; }
    #nh-rq .nh-rq-msg { color: var(--nh-muted-2, #8a8075); font-size: 0.9rem; padding: 14px 2px; }
    #nh-rq .nh-rq-msg.nh-rq-err { color: #e08a7a; }
    #nh-rq .nh-rq-row { display: flex; gap: 12px; align-items: center; padding: 10px 2px; border-top: 1px solid var(--nh-hairline, rgba(255,255,255,0.06)); }
    #nh-rq .nh-rq-cover { width: 54px; height: 54px; flex-shrink: 0; border-radius: 6px; object-fit: cover; background: rgba(255,255,255,0.05); }
    #nh-rq .nh-rq-info { flex: 1; min-width: 0; }
    #nh-rq .nh-rq-t { color: var(--nh-text-1, #f4eee2); font-size: 0.95rem; line-height: 1.25; overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
    #nh-rq .nh-rq-sub { color: var(--nh-muted-2, #8a8075); font-size: 0.8rem; margin-top: 3px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    #nh-rq .nh-rq-act { flex-shrink: 0; display: flex; align-items: center; gap: 8px; }
    @media (max-width: 560px) { #nh-rq .nh-rq-act { flex-direction: column-reverse; align-items: stretch; text-align: center; } }
    #nh-rq .nh-rq-go { padding: 7px 14px; border-radius: 8px; border: none; cursor: pointer; background: var(--nh-amber, #e0c27a); color: #14110d; font-weight: 600; font-size: 0.85rem; }
    #nh-rq .nh-rq-go:hover { filter: brightness(1.08); }
    #nh-rq .nh-rq-go:disabled { cursor: default; filter: none; opacity: 0.55; }
    #nh-rq .nh-rq-ghost { padding: 7px 14px; border-radius: 8px; cursor: pointer; background: none; border: 1px solid var(--nh-hairline-lit, rgba(255,255,255,0.14)); color: var(--nh-text-2, #d8cfc2); font-size: 0.85rem; }
    #nh-rq .nh-rq-ghost:hover { border-color: var(--nh-text-2, #d8cfc2); }
    #nh-rq .nh-rq-chip { display: inline-block; padding: 5px 10px; border-radius: 999px; font-size: 0.78rem; background: rgba(255,255,255,0.06); color: var(--nh-text-2, #d8cfc2); white-space: nowrap; }
    #nh-rq .nh-rq-chip.nh-rq-ok { background: rgba(124,184,124,0.16); color: #a8d8a0; }
    #nh-rq .nh-rq-more { display: block; margin: 12px auto 0; }
    #nh-rq .nh-rq-confirm { padding: 4px 18px 16px; overflow-y: auto; }
    #nh-rq .nh-rq-pick { display: flex; gap: 12px; align-items: center; padding: 4px 0 12px; }
    #nh-rq .nh-rq-q { color: var(--nh-text-1, #f4eee2); font-size: 0.95rem; margin: 6px 0 8px; }
    #nh-rq .nh-rq-lib { background: rgba(0,0,0,0.18); border-radius: 10px; padding: 2px 12px; }
    #nh-rq .nh-rq-lib .nh-rq-row:first-child { border-top: none; }
    #nh-rq .nh-rq-lib a { color: inherit; text-decoration: none; }
    #nh-rq .nh-rq-lib a:hover .nh-rq-t { text-decoration: underline; }
    #nh-rq .nh-rq-score { font-size: 0.75rem; color: var(--nh-amber, #e0c27a); margin-top: 3px; }
    #nh-rq .nh-rq-btns { display: flex; justify-content: flex-end; gap: 10px; margin-top: 14px; }
    #nh-rq .nh-rq-open { cursor: pointer; }
    #nh-rq .nh-rq-open:hover .nh-rq-t { text-decoration: underline; }

    #nh-rq-page { position: fixed; right: 0; bottom: 0; z-index: 45; overflow-y: auto; background: var(--nh-canvas, #181512); color: var(--nh-text-2, #d8cfc2); font-family: var(--nh-sans, system-ui); }
    #nh-rq-page .rp-in { max-width: 1180px; margin: 0 auto; padding: 14px 32px 120px; }
    #nh-rq-page .rp-back { display: inline-flex; align-items: center; gap: 6px; background: none; border: none; padding: 6px 0; margin-bottom: 12px; color: var(--nh-muted-2, #9a9085); font-size: 0.9rem; cursor: pointer; }
    #nh-rq-page .rp-back:hover { color: var(--nh-text-1, #f4eee2); }
    /* same places as on ABS's own book page: cover and facts left, title, buttons, text right */
    #nh-rq-page .rp-top { display: grid; grid-template-columns: minmax(0, 420px) minmax(0, 1fr); gap: clamp(28px, 7vw, 100px); align-items: start; }
    #nh-rq-page .rp-cover { display: block; width: 100%; aspect-ratio: 1; border-radius: 20px; object-fit: cover; background: rgba(255,255,255,0.05); box-shadow: 0 18px 50px rgba(0,0,0,0.45); }
    #nh-rq-page .rp-tag { display: inline-block; margin-bottom: 10px; padding: 4px 10px; border-radius: 999px; font-size: 0.75rem; background: var(--nh-amber-tint, rgba(224,194,122,0.12)); color: var(--nh-amber, #e0c27a); }
    #nh-rq-page h1 { margin: 0; font-family: var(--nh-serif, Georgia, serif); font-size: 44px; line-height: 1.1; font-weight: 500; color: var(--nh-text-1, #f4eee2); overflow-wrap: anywhere; }
    #nh-rq-page .rp-subt { margin-top: 8px; font-size: 1.1rem; }
    #nh-rq-page .rp-ser { margin-top: 8px; color: var(--nh-amber, #e0c27a); }
    #nh-rq-page .rp-by { margin-top: 10px; font-size: 1.15rem; color: var(--nh-muted-2, #9a9085); }
    #nh-rq-page .rp-by b { font-weight: 600; color: var(--nh-text-1, #f4eee2); }
    #nh-rq-page dl { display: grid; grid-template-columns: 1fr 1fr; gap: 20px 24px; margin: 40px 0 0; font-size: 0.92rem; }
    #nh-rq-page dt { margin-bottom: 4px; font-size: 0.75rem; letter-spacing: 0.06em; text-transform: uppercase; color: var(--nh-muted-2, #9a9085); }
    #nh-rq-page dd { margin: 0; font-weight: 600; color: var(--nh-text-1, #f4eee2); }
    #nh-rq-page .rp-facts-m { display: none; }
    #nh-rq-page .rp-acts { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-top: 26px; }
    #nh-rq-page .rp-go, #nh-rq-page .rp-chip, #nh-rq-page .rp-link { display: inline-flex; align-items: center; gap: 8px; height: 48px; padding: 0 26px; border-radius: 999px; font-size: 1.05rem; text-decoration: none; }
    #nh-rq-page .rp-go { border: none; cursor: pointer; background: var(--nh-amber, #e0c27a); color: #14110d; font-family: var(--nh-serif, Georgia, serif); font-weight: 600; }
    #nh-rq-page .rp-go:hover { filter: brightness(1.08); }
    #nh-rq-page .rp-chip { background: rgba(127,127,127,0.16); color: var(--nh-text-1, #f4eee2); }
    #nh-rq-page .rp-link { padding: 0 20px; font-size: 0.95rem; border: 1px solid var(--nh-hairline-lit, rgba(255,255,255,0.15)); color: var(--nh-text-2, #d8cfc2); }
    #nh-rq-page .rp-link:hover { border-color: var(--nh-text-2, #d8cfc2); }
    #nh-rq-page .rp-rate { margin-top: 18px; font-size: 0.92rem; color: var(--nh-muted-2, #9a9085); }
    #nh-rq-page .rp-rate b { color: var(--nh-amber, #e0c27a); font-weight: 600; }
    #nh-rq-page .rp-desc { margin-top: 24px; white-space: pre-line; line-height: 1.6; }
    #nh-rq-page h2 { margin: 40px 0 12px; font-family: var(--nh-serif, Georgia, serif); font-size: 1.25rem; color: var(--nh-text-1, #f4eee2); }
    #nh-rq-page .rp-sim { display: flex; flex-wrap: wrap; gap: 18px; }
    #nh-rq-page .rp-sim a { width: 130px; color: inherit; text-decoration: none; font-size: 0.82rem; }
    #nh-rq-page .rp-sim img { width: 130px; height: 130px; border-radius: 8px; object-fit: cover; background: rgba(255,255,255,0.05); display: block; margin-bottom: 6px; }
    #nh-rq-page .rp-sim b { display: block; font-weight: 500; color: var(--nh-text-1, #f4eee2); }
    #nh-rq-page .rp-note { color: var(--nh-muted-2, #9a9085); font-size: 0.9rem; }
    @media (max-width: 767px) {
      #nh-rq-page .rp-in { padding: 10px 18px 140px; }
      #nh-rq-page .rp-top { grid-template-columns: minmax(0, 1fr); gap: 22px; }
      #nh-rq-page .rp-cover { width: min(240px, 70vw); margin: 0 auto; }
      #nh-rq-page h1 { font-size: 1.7rem; }
      #nh-rq-page .rp-facts { display: none; }
      #nh-rq-page .rp-facts-m { display: block; }
      #nh-rq-page dl { margin-top: 24px; gap: 16px 20px; }
    }

    #nh-gs-panel #nh-rq-gs { border-top: 1px solid var(--nh-hairline, rgba(255,255,255,0.08)); margin-top: 6px; padding-top: 4px; }
    #nh-rq-gs .rg-row { display: flex; align-items: center; gap: 12px; padding: 8px 14px; cursor: pointer; }
    #nh-rq-gs .rg-row:hover { background: var(--nh-amber-tint, rgba(255,255,255,0.06)); }
    #nh-rq-gs .rg-row img, #nh-rq-gs .rg-noimg { width: 40px; height: 40px; flex-shrink: 0; border-radius: 5px; object-fit: cover; background: rgba(255,255,255,0.05); }
    #nh-rq-gs .rg-tx { flex: 1; min-width: 0; }
    #nh-rq-gs .rg-tx p { margin: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #nh-rq-gs .rg-t { color: var(--nh-text-1, #f4eee2); font-size: 0.9rem; }
    #nh-rq-gs .rg-s, #nh-rq-gs .rg-msg { color: var(--nh-muted-2, #9a9085); font-size: 0.78rem; }
    #nh-rq-gs .rg-msg { padding: 6px 14px 10px; }
    #nh-rq-gs .rg-c { flex-shrink: 0; padding: 3px 9px; border-radius: 999px; font-size: 0.72rem; font-family: inherit; background: none; border: 1px solid var(--nh-hairline-lit, rgba(255,255,255,0.14)); color: var(--nh-text-2, #d8cfc2); }
    #nh-rq-gs button.rg-c { cursor: pointer; }
    #nh-rq-gs button.rg-c:hover { border-color: var(--nh-text-2, #d8cfc2); }
    #nh-rq-gs button.rg-req { border-color: var(--nh-amber, #e0c27a); background: var(--nh-amber, #e0c27a); color: #14110d; font-weight: 600; }
    #nh-rq-gs .rg-act { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
    @media (max-width: 560px) { #nh-rq-gs .rg-act { flex-direction: column-reverse; align-items: stretch; gap: 5px; text-align: center; } #nh-rq-gs .rg-c { padding: 5px 11px; } }
    #nh-rq-gs .rg-all { padding: 8px 14px 10px; font-size: 0.82rem; color: var(--nh-amber, #e0c27a); cursor: pointer; }
    #nh-rq-gs .rg-all:hover { text-decoration: underline; }
  `;
  const style = document.createElement('style');
  style.id = 'nh-custom-rq-css';
  style.textContent = css;
  document.head.appendChild(style);

  const ICON_PLUS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M12 7v6M9 10h6"/></svg>';
  const ICON_SEARCH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';

  const token = () => (window.__nhFork && window.__nhFork.token()) || '';
  const authHeaders = (json) => {
    const h = {}; const t = token();
    if (t) h.Authorization = 'Bearer ' + t;
    if (json) h['Content-Type'] = 'application/json';
    return h;
  };
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const getJSON = (url) => fetch(url, { headers: authHeaders(false), credentials: 'include' })
    .then((r) => (r.ok ? r.json() : Promise.reject(r.status)));

  // ---- Is the bridge configured? (404 = no NH_RMAB_URL, keep the button hidden) ----
  let enabled = null; // null unknown, 'pending', true, false
  function checkEnabled() {
    if (enabled !== null || !token()) return;
    enabled = 'pending';
    fetch('/_nh/rmab/enabled', { headers: authHeaders(false), credentials: 'include' })
      .then((r) => { enabled = r.status === 200; if (r.status === 401) enabled = null; })
      .catch(() => { enabled = null; });
  }

  // ---- Top-bar button, right after ABS's search box ----
  function placeButton() {
    checkEnabled();
    const appbar = document.getElementById('appbar') || (window.NH3 && document.querySelector('header[cy-id="appbar"]'));
    let btn = document.getElementById('nh-rq-btn');
    if (enabled !== true || !appbar) { if (btn) btn.remove(); return; }
    // The search box's block in the appbar row (the row is the element that
    // also holds ABS's flex-grow spacer).
    let anchor = appbar.querySelector('form');
    if (window.NH3) { // ABS 3: the header's own child that holds the search box
      anchor = appbar.querySelector('input[aria-controls="global-search-menu"]');
      while (anchor && anchor.parentElement !== appbar) anchor = anchor.parentElement;
    } else
    while (anchor && anchor.parentElement && anchor.parentElement !== appbar && !anchor.parentElement.querySelector(':scope > .grow')) anchor = anchor.parentElement;
    if (!anchor || !anchor.parentElement || (!window.NH3 && anchor.parentElement === appbar)) { if (btn) btn.remove(); return; }
    if (btn && btn.previousElementSibling === anchor) return;
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'nh-rq-btn';
      btn.title = 'Request a book';
      btn.innerHTML = ICON_PLUS + '<span class="nh-rq-btn-label">Request a book</span>';
      btn.addEventListener('click', () => { closePage(); openPanel(); });
    }
    anchor.insertAdjacentElement('afterend', btn);
  }

  // ---- Panel ----
  const S = { q: '', page: 1, results: [], hasMore: false, loading: false, error: '', seq: 0, confirm: null, fromPage: false };

  // ---- Back closes our windows, one at a time ----
  // ABS 3: the theme's own helper (theme3/player.js) keeps one history entry per
  // open window. Its steps take a moment, so ours wait for each other.
  let steps = Promise.resolve();
  const layers = () => (window.NH3 && window.NH3.player && window.NH3.player.layerOpen ? window.NH3.player : null);
  function layerOn(close) { steps = steps.then(() => { const l = layers(); if (l) l.layerOpen(close); }).catch(() => {}); }
  function layerOff(close) { steps = steps.then(() => { const l = layers(); return l && l.layerGone(close); }).catch(() => {}); return steps; }
  const panelEl = () => document.getElementById('nh-rq');
  const panelShown = () => { const el = panelEl(); return !!el && el.style.display !== 'none'; };

  function openPanel() {
    // Kept, hidden, under a details page that was opened from it.
    if (panelEl()) { panelEl().style.display = ''; return; }
    const el = document.createElement('div');
    el.id = 'nh-rq';
    el.innerHTML = `
      <div class="nh-rq-bg"></div>
      <div class="nh-rq-box" role="dialog" aria-label="Request a book">
        <div class="nh-rq-head"><div class="nh-rq-title">Request a book</div><button type="button" class="nh-rq-x" aria-label="Close">×</button></div>
        <div class="nh-rq-search">${ICON_SEARCH}<input type="search" placeholder="Search by title or author" autocomplete="off"></div>
        <div class="nh-rq-body"></div>
      </div>`;
    document.body.appendChild(el);
    el.querySelector('.nh-rq-bg').addEventListener('click', () => dismiss());
    el.querySelector('.nh-rq-x').addEventListener('click', () => dismiss());
    const input = el.querySelector('input');
    input.value = S.q;
    let t = null;
    input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => search(input.value, 1), 450); });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { clearTimeout(t); search(input.value, 1); } });
    document.addEventListener('keydown', onKey);
    S.confirm = null;
    render();
    setTimeout(() => input.focus(), 30);
    layerOn(dismiss);
  }
  function closePanel(fromBack) {
    const el = panelEl();
    if (!el) return;
    el.remove();
    document.removeEventListener('keydown', onKey);
    S.confirm = null; S.fromPage = false;
    if (fromBack !== true) layerOff(dismiss);
    if (P.book) drawPage();
  }
  // Closes what is on top: the confirm step of a details page, or the whole panel.
  function dismiss(fromBack) {
    if (S.fromPage && P.book && P.from === 'panel') dropConfirm(fromBack); else closePanel(fromBack);
  }
  function dropConfirm(fromBack) {
    S.confirm = null; S.fromPage = false;
    render();
    panelEl().style.display = 'none';
    if (fromBack !== true) layerOff(dropConfirm);
    drawPage();
  }
  function confirmFromPage(b) {
    const under = !!panelEl();
    openPanel();
    S.fromPage = true;
    if (under) layerOn(dropConfirm);
    startConfirm(b);
  }
  function leaveConfirm() { if (S.fromPage) dismiss(); else { S.confirm = null; render(); } }
  function onKey(e) {
    if (e.key !== 'Escape' || !panelShown()) return;
    e.stopImmediatePropagation(); // one thing per press
    if (S.confirm && !S.confirm.sending) leaveConfirm(); else dismiss();
  }

  function search(q, page) {
    q = (q || '').trim();
    S.q = q;
    if (q.length < 2) { S.results = []; S.hasMore = false; S.error = ''; S.loading = false; render(); return; }
    const seq = ++S.seq;
    S.loading = true; S.error = '';
    if (page === 1) S.results = [];
    render();
    getJSON('/_nh/rmab/search?q=' + encodeURIComponent(q) + '&page=' + page)
      .then((d) => {
        if (seq !== S.seq) return;
        S.page = page;
        S.results = (page === 1 ? [] : S.results).concat((d && d.results) || []);
        S.hasMore = !!(d && d.hasMore);
        S.loading = false; render();
      })
      .catch((st) => {
        if (seq !== S.seq) return;
        S.loading = false;
        S.error = st === 404 ? 'Book requests are not set up on this server.' : 'Search failed' + (typeof st === 'number' ? ' (' + st + ')' : '') + '. Is ReadMeABook running?';
        render();
      });
  }

  const fmtLen = (m) => (m ? (m >= 60 ? Math.floor(m / 60) + 'h ' : '') + (m % 60 ? (m % 60) + 'm' : '') : '');
  const year = (d) => (d ? String(d).slice(0, 4) : '');
  function subLine(b) {
    const parts = [b.author];
    if (b.narrator) parts.push('Narrated by ' + b.narrator);
    const len = fmtLen(b.durationMinutes); if (len) parts.push(len.trim());
    const y = year(b.releaseDate); if (y) parts.push(y);
    return parts.filter(Boolean).join(' · ');
  }
  function seriesLine(b) {
    return b.series ? b.series + (b.seriesPart ? ' #' + b.seriesPart : '') : '';
  }

  function statusFor(b) {
    if (b._nhRequested) return '<span class="nh-rq-chip nh-rq-ok">Requested</span>';
    if (b.isAvailable) return '<span class="nh-rq-chip nh-rq-ok">In library</span>';
    if (b.isRequested) return '<span class="nh-rq-chip">' + esc(prettyStatus(b.requestStatus)) + '</span>';
    return '';
  }
  function prettyStatus(s) {
    if (!s) return 'Requested';
    if (s === 'available' || s === 'downloaded') return 'In library';
    if (s === 'awaiting_approval') return 'Awaiting approval';
    if (s === 'failed') return 'Request failed';
    return 'Requested · ' + s.replace(/_/g, ' ');
  }

  function render() {
    const el = document.getElementById('nh-rq');
    if (!el) return;
    const body = el.querySelector('.nh-rq-body');
    const searchBox = el.querySelector('.nh-rq-search');
    if (S.confirm) { searchBox.style.display = 'none'; body.innerHTML = renderConfirm(); wireConfirm(body); coverFallback(body); return; }
    searchBox.style.display = '';
    let h = '';
    if (S.error) h += `<div class="nh-rq-msg nh-rq-err">${esc(S.error)}</div>`;
    else if (!S.q || S.q.length < 2) h += '<div class="nh-rq-msg">Search for an audiobook to request. Ebooks follow automatically when ReadMeABook is set up for them.</div>';
    else if (!S.loading && !S.results.length) h += '<div class="nh-rq-msg">No results.</div>';
    S.results.forEach((b, i) => {
      const st = statusFor(b);
      const ser = seriesLine(b);
      h += `<div class="nh-rq-row nh-rq-open" data-o="${i}">
        ${b.coverArtUrl ? `<img class="nh-rq-cover" src="${esc(b.coverArtUrl)}" alt="" loading="lazy">` : '<div class="nh-rq-cover"></div>'}
        <div class="nh-rq-info"><div class="nh-rq-t" role="link" tabindex="0">${esc(b.title)}</div>
          ${ser ? `<div class="nh-rq-sub">${esc(ser)}</div>` : ''}
          <div class="nh-rq-sub">${esc(subLine(b))}</div></div>
        <div class="nh-rq-act"><button type="button" class="nh-rq-ghost nh-rq-det" aria-label="Details of ${esc(b.title)}">Details</button>${st || `<button type="button" class="nh-rq-go" data-i="${i}">Request</button>`}</div>
      </div>`;
    });
    if (S.loading) h += '<div class="nh-rq-msg">Searching…</div>';
    else if (S.hasMore) h += '<button type="button" class="nh-rq-ghost nh-rq-more">More results</button>';
    body.innerHTML = h;
    coverFallback(body);
    body.querySelectorAll('.nh-rq-go').forEach((b) => b.addEventListener('click', () => startConfirm(S.results[+b.dataset.i])));
    body.querySelectorAll('.nh-rq-open').forEach((row) => {
      const details = (b) => { if (!panelShown()) return; S.scroll = body.scrollTop; panelEl().style.display = 'none'; openPage(b, 'panel'); };
      const open = () => {
        const b = S.results[+row.dataset.o];
        if (!b.isAvailable || !b.plexGuid) { details(b); return; }
        // Already yours: its own page has more. RMAB knows the ABS item, ABS its library.
        getJSON('/api/items/' + encodeURIComponent(b.plexGuid)).then((it) => {
          if (it && it.id && panelShown()) goTo(itemHref(it)); else details(b);
        }, () => details(b));
      };
      row.addEventListener('click', (e) => { if (!e.target.closest('button:not(.nh-rq-det)')) open(); });
      row.querySelector('.nh-rq-t').addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
    });
    const more = body.querySelector('.nh-rq-more');
    if (more) more.addEventListener('click', () => search(S.q, S.page + 1));
  }

  // A cover that fails to load becomes the empty placeholder box.
  function coverFallback(root) {
    root.querySelectorAll('img.nh-rq-cover').forEach((img) => img.addEventListener('error', () => {
      const d = document.createElement('div'); d.className = 'nh-rq-cover'; img.replaceWith(d);
    }, { once: true }));
  }

  // ---- Confirm step: fuzzy library check, then request ----
  function startConfirm(book) {
    S.confirm = { book, matches: null, error: '', sending: false, done: '' };
    render();
    const c = S.confirm;
    findInLibrary(book)
      .then((m) => { c.matches = m; })
      .catch(() => { c.matches = []; c.libError = true; })
      .then(() => { if (S.confirm === c) render(); });
  }

  function renderConfirm() {
    const c = S.confirm; const b = c.book;
    let h = `<div class="nh-rq-confirm"><div class="nh-rq-pick">
      ${b.coverArtUrl ? `<img class="nh-rq-cover" src="${esc(b.coverArtUrl)}" alt="">` : '<div class="nh-rq-cover"></div>'}
      <div class="nh-rq-info"><div class="nh-rq-t">${esc(b.title)}</div><div class="nh-rq-sub">${esc(subLine(b))}</div></div></div>`;
    if (c.done) {
      h += `<div class="nh-rq-msg">${esc(c.done)}</div><div class="nh-rq-btns"><button type="button" class="nh-rq-go nh-rq-back">Done</button></div></div>`;
      return h;
    }
    if (c.matches === null) {
      h += '<div class="nh-rq-msg">Checking your library for this book…</div>';
    } else if (c.matches.length) {
      h += '<div class="nh-rq-q">These books in your library look similar. Make sure it isn’t one of them:</div><div class="nh-rq-lib">';
      c.matches.forEach((m) => {
        const md = (m.item.media && m.item.media.metadata) || {};
        h += `<a class="nh-rq-row" href="${esc(itemHref(m.item))}" target="_blank" rel="noopener">
          <img class="nh-rq-cover" src="/api/items/${encodeURIComponent(m.item.id)}/cover?width=120" alt="" loading="lazy">
          <div class="nh-rq-info"><div class="nh-rq-t">${esc(md.title || '')}</div>
            <div class="nh-rq-sub">${esc(md.authorName || ((md.authors || []).map((a) => a.name).join(', ')))}${md.seriesName ? ' · ' + esc(md.seriesName) : ''}</div>
            <div class="nh-rq-score">${m.score >= 0.85 ? 'Very likely the same book' : 'Possible match'}</div></div></a>`;
      });
      h += '</div>';
    } else {
      h += `<div class="nh-rq-msg">${c.libError ? 'Could not search your library, so it was not checked.' : 'Nothing similar found in your library.'}</div>`;
    }
    if (c.error) h += `<div class="nh-rq-msg nh-rq-err">${esc(c.error)}</div>`;
    const ready = c.matches !== null && !c.sending;
    h += `<div class="nh-rq-btns"><button type="button" class="nh-rq-ghost nh-rq-back"${c.sending ? ' disabled' : ''}>Cancel</button>
      <button type="button" class="nh-rq-go nh-rq-send"${ready ? '' : ' disabled'}>${c.sending ? 'Requesting…' : (c.matches && c.matches.length ? 'Not in my library, request it' : 'Confirm request')}</button></div></div>`;
    return h;
  }

  function itemHref(item) {
    const id = item.id;
    if (window.NH3) return window.NH3.itemUrl(item.libraryId || window.NH3.libId(), encodeURIComponent(id));
    const base = (window.$nuxt && window.$nuxt.$router && window.$nuxt.$router.options && window.$nuxt.$router.options.base) || '/';
    return base.replace(/\/?$/, '/') + 'item/' + encodeURIComponent(id);
  }

  function wireConfirm(body) {
    const back = body.querySelector('.nh-rq-back');
    if (back) back.addEventListener('click', leaveConfirm);
    const send = body.querySelector('.nh-rq-send');
    if (send) send.addEventListener('click', submit);
  }

  function submit() {
    const c = S.confirm; if (!c || c.sending) return;
    const b = c.book;
    c.sending = true; c.error = ''; render();
    const audiobook = { asin: b.asin, title: b.title, author: b.author };
    ['narrator', 'description', 'coverArtUrl', 'releaseDate'].forEach((k) => { if (b[k]) audiobook[k] = String(b[k]); });
    if (typeof b.durationMinutes === 'number') audiobook.durationMinutes = b.durationMinutes;
    fetch('/_nh/rmab/request', { method: 'POST', headers: authHeaders(true), credentials: 'include', body: JSON.stringify({ audiobook }) })
      .then((r) => r.json().catch(() => ({})).then((d) => ({ status: r.status, d })))
      .then(({ status, d }) => {
        if (S.confirm !== c) return;
        c.sending = false;
        if (status === 201) {
          b._nhRequested = true;
          const st = d && d.request && d.request.status;
          c.done = st === 'awaiting_approval' ? 'Requested. It will download once an admin approves it.' : 'Requested. ReadMeABook is on it.';
        } else if (status === 409) {
          b._nhRequested = true;
          c.done = (d && d.message) || 'Already requested or already in the library.';
        } else {
          c.error = ((d && d.message) || 'The request failed') + ' (' + status + ').';
        }
        render();
      })
      .catch(() => { if (S.confirm !== c) return; c.sending = false; c.error = 'Could not reach ReadMeABook.'; render(); });
  }

  // ---- Fuzzy library search ----
  // Candidates come from ABS's own search (title, the title's longest word, the
  // ASIN) plus every book by an author whose name matches; each is then scored
  // on normalized title and author similarity.
  const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'in', 'on', 'to', 'for', 'at', 'by', 'with', 'from', 'book', 'novel', 'part', 'volume', 'vol', 'unabridged', 'abridged', 'edition']);
  function norm(s) {
    return String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/\((?:un)?abridged\)|\[(?:un)?abridged\]/g, ' ').replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, ' ').trim();
  }
  function baseTitle(t) {
    return norm(String(t || '').replace(/\s*[:(\[].*$/, '').replace(/,\s*(book|volume|vol\.?|part)\s+\w+\s*$/i, '')) || norm(t);
  }
  const words = (s) => norm(s).split(' ').filter((w) => w && !STOP.has(w));
  function bigrams(s) {
    const x = s.replace(/ /g, ''); const out = new Map();
    for (let i = 0; i < x.length - 1; i++) { const g = x.slice(i, i + 2); out.set(g, (out.get(g) || 0) + 1); }
    return out;
  }
  function dice(a, b) {
    if (!a || !b) return 0;
    if (a === b) return 1;
    const A = bigrams(a); const B = bigrams(b);
    let inter = 0; let total = 0;
    A.forEach((n, g) => { total += n; if (B.has(g)) inter += Math.min(n, B.get(g)); });
    B.forEach((n) => { total += n; });
    return total ? (2 * inter) / total : 0;
  }
  function titleSim(qTitle, itemTitle, itemSub) {
    const qa = baseTitle(qTitle); const ia = baseTitle(itemTitle);
    const full = norm(itemTitle + ' ' + (itemSub || ''));
    let s = Math.max(dice(qa, ia), dice(norm(qTitle), full));
    const qw = words(qa); const iw = new Set(words(ia));
    if (qw.length && qw.every((w) => iw.has(w))) s = Math.max(s, 0.9);
    if (ia && qa && (ia.includes(qa) || qa.includes(ia)) && Math.min(qa.length, ia.length) >= 4) s = Math.max(s, 0.85);
    return s;
  }
  function authorSim(qAuthor, names) {
    const q = words(qAuthor).filter((w) => w.length > 1);
    if (!q.length || !names.length) return 0;
    let best = 0;
    names.forEach((n) => {
      const w = new Set(words(n));
      const shared = q.filter((x) => w.has(x)).length;
      best = Math.max(best, shared / Math.max(1, Math.min(q.length, w.size)), dice(norm(qAuthor), norm(n)) * 0.9);
    });
    return Math.min(1, best);
  }
  function itemAuthors(it) {
    const md = (it.media && it.media.metadata) || {};
    const list = (md.authors || []).map((a) => a.name).filter(Boolean);
    if (!list.length && md.authorName) list.push(...md.authorName.split(/,\s*|\s+&\s+/));
    return list;
  }

  let libsCache = null;
  function bookLibraries() {
    if (!libsCache) {
      libsCache = getJSON('/api/libraries').then((d) => ((d && d.libraries) || d || []).filter((l) => (l.mediaType || 'book') === 'book'));
      libsCache.catch(() => { libsCache = null; });
    }
    return libsCache;
  }

  function findInLibrary(book) {
    const title = baseTitle(book.title);
    const longest = words(title).sort((a, b) => b.length - a.length)[0] || '';
    const authorWords = words(book.author || '').filter((w) => w.length > 2);
    const lastName = authorWords[authorWords.length - 1] || '';
    const queries = [title, longest.length >= 4 && longest !== title ? longest : '', book.asin || '', lastName].filter(Boolean);
    const found = new Map(); // item id -> libraryItem
    const authorIds = new Set();
    return bookLibraries().then((libs) => Promise.all(libs.map((lib) => Promise.all(queries.map((q) =>
      getJSON('/api/libraries/' + lib.id + '/search?limit=25&q=' + encodeURIComponent(q))
        .then((d) => {
          ((d && d.book) || []).forEach((r) => { if (r.libraryItem) found.set(r.libraryItem.id, r.libraryItem); });
          ((d && d.series) || []).forEach((s) => (s.books || []).forEach((it) => found.set(it.id, it)));
          ((d && d.authors) || []).forEach((a) => { if (authorSim(book.author, [a.name]) >= 0.6) authorIds.add(a.id); });
        })
        .catch(() => {})
    )))))
      .then(() => Promise.all(Array.from(authorIds).slice(0, 6).map((id) =>
        getJSON('/api/authors/' + id + '?include=items')
          .then((a) => ((a && a.libraryItems) || []).forEach((it) => found.set(it.id, it)))
          .catch(() => {}))))
      .then(() => {
        const out = [];
        found.forEach((it) => {
          const md = (it.media && it.media.metadata) || {};
          const ts = titleSim(book.title, md.title || '', md.subtitle || '');
          const as = authorSim(book.author, itemAuthors(it));
          const asinHit = book.asin && md.asin && md.asin.toUpperCase() === book.asin.toUpperCase();
          const score = asinHit ? 1 : 0.75 * ts + 0.25 * as;
          if (asinHit || ts >= 0.75 || score >= 0.6) out.push({ item: it, score });
        });
        return out.sort((a, b) => b.score - a.score).slice(0, 6);
      });
  }

  // ---- Details page of a book that can be requested ----
  // Everything comes from ReadMeABook (Audible's data): the search result is shown
  // at once, then /_nh/rmab/book adds the large cover and whatever else it has.
  // It lies over the page's content area; the top bar and the side rail stay usable.
  const P = { book: null, more: null, sim: null, simError: false, from: '', path: '', el: null };
  const plain = (s) => {
    const html = String(s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>\s*/gi, '\n\n');
    return (/[<&]/.test(html) ? new DOMParser().parseFromString(html, 'text/html').body.textContent : html).trim();
  };
  const cap = (s) => (s ? String(s).charAt(0).toUpperCase() + String(s).slice(1) : '');
  const longDate = (d) => {
    const x = new Date(String(d || '').slice(0, 10) + 'T12:00:00');
    return isNaN(x) ? '' : x.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
  };
  function openPage(b, from) {
    if (!b) return;
    if (from === 'panel') closePage(); else closeAll();
    Object.assign(P, { book: b, more: null, sim: null, simError: false, from: from || '', path: location.pathname });
    P.el = document.createElement('div');
    P.el.id = 'nh-rq-page';
    P.el.setAttribute('role', 'region');
    P.el.setAttribute('aria-label', 'Book details');
    document.body.appendChild(P.el);
    document.addEventListener('keydown', onPageKey);
    document.addEventListener('click', onLink, true);
    window.addEventListener('resize', fitPage);
    layerOn(goBack);
    drawPage();
    if (/^[A-Za-z0-9]{10}$/.test(b.asin || '')) {
      getJSON('/_nh/rmab/book?asin=' + b.asin)
        .then((d) => { if (P.book === b && d && d.audiobook) { P.more = d; drawPage(); } }).catch(() => {});
    }
    findInLibrary(b).then((m) => m, () => { P.simError = true; return []; })
      .then((m) => { if (P.book === b) { P.sim = m; drawPage(); } });
  }
  function closePage(fromBack) {
    if (!P.el) return steps;
    P.el.remove();
    P.el = null; P.book = null;
    document.removeEventListener('keydown', onPageKey);
    document.removeEventListener('click', onLink, true);
    window.removeEventListener('resize', fitPage);
    return fromBack === true ? steps : layerOff(goBack);
  }
  function closeAll() { closePage(); closePanel(); return steps; }
  function onPageKey(e) { if (e.key === 'Escape' && !panelShown()) goBack(); }
  // A link on or around the page: take our history entries away first, then go,
  // or Back would stop at an empty step on the way.
  function onLink(e) {
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a || !P.el || a.closest('#nh-rq') || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    if (a.target === '_blank' || a.origin !== location.origin || a.getAttribute('href').charAt(0) === '#') return;
    if (!layers()) { closeAll(); return; }
    e.preventDefault(); e.stopPropagation();
    goTo(a.href);
  }
  function goTo(to) { closeAll().then(() => { if (window.NH3 && window.NH3.go) window.NH3.go(to); else location.href = to; }); }
  function goBack(fromBack) { const from = P.from; closePage(fromBack);
    if (from !== 'panel') return;
    openPanel();
    panelEl().querySelector('.nh-rq-body').scrollTop = S.scroll || 0;
  }
  // Under the top bar, right of the side rail, wherever those are at this width.
  function fitPage() {
    if (!P.el) return;
    if (location.pathname !== P.path) { closeAll(); return; }
    const bar = document.getElementById('appbar') || document.querySelector('header[cy-id="appbar"]');
    const rail = document.querySelector('.box-shadow-side') || document.getElementById('siderail-buttons-container');
    const r = rail && rail.getBoundingClientRect();
    const top = Math.round(bar ? bar.getBoundingClientRect().bottom : 64) + 'px';
    const left = Math.round(r && r.width && r.left <= 1 && r.width < 200 ? r.right : 0) + 'px';
    if (P.el.style.top !== top) P.el.style.top = top;
    if (P.el.style.left !== left) P.el.style.left = left;
  }
  function drawPage() {
    const b = P.book; if (!b || !P.el) return;
    const d = Object.assign({}, b);
    const more = (P.more && P.more.audiobook) || {};
    Object.keys(more).forEach((k) => { if (more[k] !== null && more[k] !== undefined && more[k] !== '') d[k] = more[k]; });
    const facts = [
      ['Narrated by', d.narrator], ['Length', (fmtLen(d.durationMinutes) || '').trim()], ['Released', longDate(d.releaseDate)],
      ['Publisher', d.publisherName], ['Genres', (d.genres || []).join(', ')], ['Language', cap(d.language)], ['Edition', cap(d.formatType)],
    ].filter((f) => f[1]);
    const dl = `<dl>${facts.map((f) => `<div><dt>${f[0]}</dt><dd>${esc(f[1])}</dd></div>`).join('')}</dl>`;
    const own = b.isAvailable && b.plexGuid ? itemHref({ id: b.plexGuid, libraryId: ((P.sim || []).find((m) => m.item.id === b.plexGuid) || { item: {} }).item.libraryId }) : '';
    const st = b._nhRequested ? 'Requested' : b.isAvailable ? '' : b.isRequested ? prettyStatus(b.requestStatus) : '';
    const act = own ? `<a class="rp-go" href="${esc(own)}">Open in your library</a>` : b.isAvailable ? '<span class="rp-chip">In library</span>'
      : st ? `<span class="rp-chip">${esc(st)}</span>` : '<button type="button" class="rp-go rp-req">Request</button>';
    const site = P.more && /^https:\/\/www\.audible\.[a-z.]+$/.test(P.more.audibleBaseUrl || '') ? P.more.audibleBaseUrl + '/pd/' + b.asin : '';
    const sim = (P.sim || []).filter((m) => m.item.id !== b.plexGuid);
    const desc = plain(d.description);
    const y = P.el.scrollTop;
    P.el.innerHTML = `<div class="rp-in">
      <button type="button" class="rp-back">‹ ${P.from === 'panel' ? 'Back to request results' : 'Back'}</button>
      <div class="rp-top">
        <div class="rp-side">${d.coverArtUrl ? `<img class="rp-cover" src="${esc(d.coverArtUrl)}" alt="">` : '<div class="rp-cover"></div>'}<div class="rp-facts">${dl}</div></div>
        <div class="rp-main">
          <span class="rp-tag">${b.isAvailable ? 'In your library' : 'Not in your library'}</span>
          <h1>${esc(d.title)}</h1>
          ${d.subtitle ? `<div class="rp-subt">${esc(d.subtitle)}</div>` : ''}
          ${seriesLine(d) ? `<div class="rp-ser">${esc(seriesLine(d))}</div>` : ''}
          <div class="rp-by">by <b>${esc(d.author || 'Unknown author')}</b></div>
          <div class="rp-acts">${act}${site ? `<a class="rp-link" href="${esc(site)}" target="_blank" rel="noopener noreferrer">View on Audible ↗</a>` : ''}</div>
          ${d.rating ? `<div class="rp-rate"><b>★ ${esc(d.rating)}</b> out of 5 on Audible</div>` : ''}
          <div class="rp-facts-m">${dl}</div>
          ${desc ? `<div class="rp-desc">${esc(desc)}</div>` : ''}
        </div>
      </div>
      ${P.sim === null ? '<h2>Similar in your library</h2><div class="rp-note">Checking your library…</div>'
        : P.simError ? '<h2>Similar in your library</h2><div class="rp-note">Could not search your library.</div>'
        : sim.length ? `<h2>Similar in your library</h2><div class="rp-sim">${sim.map((m) => {
          const md = (m.item.media && m.item.media.metadata) || {};
          return `<a href="${esc(itemHref(m.item))}"><img src="/api/items/${encodeURIComponent(m.item.id)}/cover?width=260" alt="" loading="lazy"><b>${esc(md.title || '')}</b>${esc(itemAuthors(m.item).join(', '))}</a>`;
        }).join('')}</div>` : ''}
    </div>`;
    P.el.querySelector('.rp-back').addEventListener('click', goBack);
    const req = P.el.querySelector('.rp-req');
    if (req) req.addEventListener('click', () => confirmFromPage(b));
    P.el.scrollTop = y;
    fitPage();
  }

  // ---- Books to request, after the library's own results in the search menu ----
  const G = { q: '', seq: 0, timer: null, state: '', rows: [], any: false, by: null, bySeq: 0 };
  // Audible's own list goes on with books that have nothing to do with the words typed.
  function fits(b, q) {
    const have = words([b.title, b.subtitle, b.author, b.narrator, b.series].filter(Boolean).join(' '));
    const ask = words(q);
    return !ask.length || ask.every((w) => have.some((h) => h.startsWith(w) || (w.length >= 4 && dice(w, h) >= 0.6)));
  }
  // ABS's search finds an author by name but not that author's books. Without them
  // the menu would show only books to request, as if the library had none.
  // Called by __nhForkGsMore below with the authors found.
  window.__nhForkGsAuthors = function (q, authors, shown) {
    if (q.trim() !== G.q) return; // the late answer of an earlier search
    const seq = ++G.bySeq;
    G.by = null; drawMenu();
    const a = (authors || [])[0];
    if (!a) return;
    const ids = a.copies.map((c) => c.authorId || (/\/authors\/([^/?#]+)/.exec(c.path || '') || [])[1]).filter(Boolean);
    const seen = new Set((shown || []).map((b) => norm(b.title)));
    Promise.all(ids.map((id) => getJSON('/api/authors/' + encodeURIComponent(id) + '?include=items').catch(() => null))).then((all) => {
      if (seq !== G.bySeq) return;
      const books = [];
      all.forEach((d) => ((d && d.libraryItems) || []).forEach((it) => {
        const k = norm(((it.media && it.media.metadata) || {}).title);
        if (k && !seen.has(k)) { seen.add(k); books.push(it); }
      }));
      if (books.length) { G.by = { q, name: a.name, books, path: a.copies[0].path || '' }; drawMenu(); }
    });
  };
  const G_MAX = 5;
  const G_BOX = '.nh-gs-box, #appbar form[role="search"]';
  document.addEventListener('input', (e) => {
    const box = e.target && e.target.closest && e.target.closest(G_BOX);
    if (!box || enabled !== true) return;
    const q = (e.target.value || '').trim(), seq = ++G.seq;
    clearTimeout(G.timer);
    G.q = q; G.rows = []; G.any = false; G.by = null; G.bySeq++; G.state = q.length >= 3 ? 'busy' : '';
    if (!G.state) { drawMenu(); return; }
    G.timer = setTimeout(() => {
      getJSON('/_nh/rmab/search?q=' + encodeURIComponent(q) + '&page=1').then((d) => {
        if (seq !== G.seq) return;
        const all = ((d && d.results) || []).filter((b) => !b.isAvailable);
        G.any = all.length > 0; G.rows = all.filter((b) => fits(b, q)); G.state = 'done'; drawMenu();
      }, () => { if (seq === G.seq) { G.state = 'error'; drawMenu(); } });
    }, 700);
  }, true);
  // Emptied as when one of the library's own results is opened; that closes the menu.
  function leaveMenu() {
    document.querySelectorAll('.nh-gs-box input, #appbar form[role="search"] input').forEach((i) => {
      if (!i.value) return;
      i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); i.blur();
    });
  }
  function drawMenu() {
    const panel = document.getElementById('nh-gs-panel');
    let box = document.getElementById('nh-rq-gs');
    const by = G.by && G.by.q === G.q ? G.by : null;
    if (!panel || !G.state || (G.state === 'done' && !G.any && !by)) { if (box) box.remove(); return; }
    const sig = G.seq + G.state + (by ? G.bySeq : '');
    if (!box || box.dataset.sig !== sig) {
      if (box) box.remove();
      box = document.createElement('div');
      box.id = 'nh-rq-gs'; box.dataset.sig = sig;
      const mine = by ? '<div class="nh-gs-head">In your library by ' + esc(by.name) + '</div>' + by.books.slice(0, G_MAX).map((it) => {
        const md = (it.media && it.media.metadata) || {};
        return `<div class="rg-row rg-own" data-go="${esc(itemHref(it))}"><img src="/api/items/${encodeURIComponent(it.id)}/cover?width=120" alt="" loading="lazy">
          <div class="rg-tx"><p class="rg-t">${esc(md.title || '')}</p><p class="rg-s">${esc([md.seriesName, md.publishedYear].filter(Boolean).join(' · '))}</p></div></div>`;
      }).join('') + (by.books.length > G_MAX && by.path ? `<div class="rg-all rg-own" data-go="${esc(by.path)}">See all ${by.books.length} in your library</div>` : '') : '';
      box.innerHTML = mine + (G.state === 'done' && !G.any ? '' : '<div class="nh-gs-head">Not in your library, can be requested</div>') + (G.state === 'busy' ? '<div class="rg-msg">Looking for books to request…</div>'
        : G.state === 'error' ? '<div class="rg-msg">Could not reach ReadMeABook.</div>'
        : G.rows.slice(0, G_MAX).map((b, i) => `<div class="rg-row" data-i="${i}">${b.coverArtUrl ? `<img src="${esc(b.coverArtUrl)}" alt="" loading="lazy">` : '<span class="rg-noimg"></span>'}
          <div class="rg-tx"><p class="rg-t">${esc(b.title)}</p><p class="rg-s">${esc(subLine(b))}</p></div>
          <div class="rg-act"><button type="button" class="rg-c rg-det">Details</button>${b._nhRequested || b.isRequested ? '<span class="rg-c">Requested</span>' : '<button type="button" class="rg-c rg-req">Request</button>'}</div></div>`).join('')
          + (G.any ? `<div class="rg-all rg-more">${G.rows.length ? 'See all results to request' : 'No close match. See all results'}</div>` : ''));
      box.querySelectorAll('.rg-own').forEach((r) => r.addEventListener('click', () => {
        const to = r.dataset.go; leaveMenu();
        goTo(window.NH3 ? to.replace(/^\/audiobookshelf(?=\/)/, '') : to);
      }));
      box.querySelectorAll('.rg-row:not(.rg-own)').forEach((r) => r.addEventListener('click', (e) => {
        const b = G.rows[+r.dataset.i], now = e.target.closest('.rg-req');
        leaveMenu();
        if (now) { closeAll(); confirmFromPage(b); } else openPage(b, 'menu');
      }));
      const all = box.querySelector('.rg-more');
      if (all) all.addEventListener('click', () => { const q = G.q; leaveMenu(); closePage(); openPanel(); const i = document.querySelector('#nh-rq input'); i.value = q; search(q, 1); });
    }
    // Always last, also after the menu has been drawn again.
    if (box.parentElement !== panel || panel.lastElementChild !== box) panel.appendChild(box);
  }
  new MutationObserver(drawMenu).observe(document.body, { childList: true, subtree: true });

  // ---- Keep the button in place across Vue re-renders ----
  let queued = false;
  function queueTick() {
    if (queued) return;
    queued = true;
    setTimeout(() => { queued = false; try { placeButton(); fitPage(); } catch (e) {} }, 120);
  }
  try {
    new MutationObserver(queueTick).observe(document.documentElement, { childList: true, subtree: true });
  } catch (e) {}
  setInterval(queueTick, 1500);
})();

(function () {
  'use strict';

  // ==========================================
  // Readaloud index for the Format filter ("Readaloud" value).
  // The shared list lives on the server (fork/nh-fork.js, /_nh/api/readaloud):
  // { itemId: { u: updatedAt, n: numFiles, r: 0|1 } }. When the Filter & Sort
  // menu downloads a library's item list, that same response is read here (no
  // extra download) and books the list doesn't know yet, or that changed since,
  // are sent to the server to be checked against ABS, 20 at a time.
  // enhancements.js asks window.__nhForkFormats(item) for extra format values
  // and re-renders when window.__nhForkSig() changes (two marked fork hooks).
  // ==========================================
  const BATCH = 20;
  const RA = { map: null, at: 0, sig: '', loading: null, queue: [], queued: new Set(), skip: new Set(), running: false, bumpTimer: null };

  window.__nhForkFormats = (li) => (RA.map && li && RA.map[li.id] && RA.map[li.id].r ? ['Readaloud'] : []);
  window.__nhForkSig = () => RA.sig;

  const token = () => (window.__nhFork && window.__nhFork.token()) || '';
  const headers = (json) => {
    const h = {}; const t = token();
    if (t) h.Authorization = 'Bearer ' + t;
    if (json) h['Content-Type'] = 'application/json';
    return h;
  };

  // Re-render the filtered shelf, at most every 3 s while a build is running.
  function bump(now) {
    clearTimeout(RA.bumpTimer);
    const go = () => { RA.sig = String(Date.now()); };
    if (now) go(); else RA.bumpTimer = setTimeout(go, 3000);
  }

  // The shared index; re-read when older than a minute (other people's
  // checks land there too). Entries checked in this tab are kept on refresh.
  function loadIndex() {
    if (RA.loading && Date.now() - RA.at < 60000) return RA.loading;
    RA.at = Date.now();
    RA.loading = fetch('/_nh/api/readaloud', { headers: headers(false), credentials: 'include' })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((j) => { RA.map = Object.assign((j && j.items) || {}, RA.mine); bump(true); return RA.map; })
      .catch(() => { RA.loading = null; return RA.map; });
    return RA.loading;
  }
  RA.mine = {};
  // Load it as soon as there is a session, so it is ready before the Filter &
  // sort panel is opened (the panel lists its values when it opens).
  (function early(tries) {
    if (token()) loadIndex();
    else if (tries < 40) setTimeout(() => early(tries + 1), 500);
  })(0);

  function stale(li, map) {
    const e = map[li.id];
    return !e || e.u !== li.updatedAt || (typeof li.numFiles === 'number' && e.n !== li.numFiles);
  }

  function onItemList(results) {
    loadIndex().then((map) => {
      if (!map) return;
      // Books with a main ebook (media.ebookFormat) first: that is where
      // readalouds normally are, so on a big library the filter fills in after
      // a few dozen checks instead of hundreds. The rest follow: a readaloud can
      // also sit beside the audio as a supplementary file with no main ebook
      // (field report: 15 of 2,402). Either way only books the index doesn't
      // know yet, or that changed since, are checked.
      const later = [];
      results.forEach((li) => {
        if (!li || !li.id || li.mediaType === 'podcast' || RA.queued.has(li.id) || RA.skip.has(li.id)) return;
        if (!stale(li, map)) return;
        RA.queued.add(li.id);
        if (li.media && !li.media.ebookFormat) later.push(li.id);
        else RA.queue.push(li.id);
      });
      RA.queue.push(...later);
      run();
    });
  }

  async function check(ids) {
    const r = await fetch('/_nh/api/readaloud', { method: 'POST', headers: headers(true), credentials: 'include', body: JSON.stringify({ ids }) });
    if (!r.ok) throw Object.assign(new Error('readaloud check ' + r.status), { status: r.status });
    return ((await r.json()) || {}).items || {};
  }

  async function run() {
    if (RA.running) return;
    RA.running = true;
    try {
      while (RA.queue.length) {
        const ids = RA.queue.splice(0, BATCH);
        try {
          const got = await check(ids);
          Object.assign(RA.map, got); Object.assign(RA.mine, got);
        } catch (e) {
          if (e.status === 502 && ids.length > 1) {
            // ABS refused the batch (e.g. one book this user can't access): check one by one.
            for (const id of ids) {
              try { const got = await check([id]); Object.assign(RA.map, got); Object.assign(RA.mine, got); } catch (er) { RA.skip.add(id); }
            }
          } else {
            ids.forEach((id) => RA.queued.delete(id)); // network trouble: try again next time
            break;
          }
        }
        ids.forEach((id) => RA.queued.delete(id));
        bump(false);
        await new Promise((res) => setTimeout(res, 150)); // stay gentle on ABS
      }
    } finally {
      RA.running = false;
      bump(true);
    }
  }

  function afterShown(fn) {
    const t0 = Date.now();
    const ok = () => document.body && (document.body.classList.contains('nh-page-ready') || document.body.classList.contains('nh-series-ready')
      || document.documentElement.classList.contains('nh3-ready'));
    const go = () => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 3000 }) : setTimeout(fn, 200));
    (function wait() { if (ok() || Date.now() - t0 > 8000) go(); else setTimeout(wait, 200); })();
  }

  // Watch for the menu's full item-list download (items?limit=0).
  const LIST_RE = /\/api\/libraries\/[^/?#]+\/items\?(?:[^#]*&)?limit=0(?:&|$)/;
  const origFetch = window.fetch;
  window.fetch = function (input, init) {
    const p = origFetch.apply(this, arguments);
    try {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      if (LIST_RE.test(url)) {
        p.then((res) => {
          if (!res || !res.ok) return;
          // Copy now (the theme reads the original), read it once the page is
          // showing and the browser is idle: a big library's list is megabytes,
          // and parsing it a second time must not slow the page down.
          const copy = res.clone();
          afterShown(() => copy.json().then((j) => { if (j && Array.isArray(j.results)) onItemList(j.results); }).catch(() => {}));
        }).catch(() => {});
      }
    } catch (e) {}
    return p;
  };
})();

(function () {
  'use strict';

  // ==========================================
  // Search bar: close matches when there are few exact ones.
  // ABS's library search only finds the query as one exact substring, so a
  // missing word, a different word order or a typo finds nothing. When the
  // theme's global search (enhancements.js, nhGsRun) has fewer than MIN_EXACT
  // book hits, it calls window.__nhForkGsMore (a marked fork hook). This asks
  // ABS about each significant word on its own (and the first letters of long
  // words, so a typo later in the word still hits), scores what comes back
  // against the whole query and appends the good ones under "Similar matches".
  // Books also come in through a matching series (its books) or a matching
  // narrator (the books they read), with the reason shown under the author.
  // ==========================================
  const MIN_EXACT = 5;

  // The server adds similar matches to searches that find nothing (for the
  // apps; fork/nh-fork.js). This search bar does its own, with labels, so its
  // searches ask the server not to.
  const SEARCH_RE = /\/api\/libraries\/[^/?#]+\/search\?/;
  const fetch0 = window.fetch;
  window.fetch = function (input, init) {
    try {
      const url = typeof input === 'string' ? input : (input && input.url) || '';
      if (SEARCH_RE.test(url)) {
        init = Object.assign({}, init);
        const h = new Headers(init.headers || (typeof input !== 'string' && input.headers) || undefined);
        h.set('X-NH-No-Fuzzy', '1');
        init.headers = h;
      }
    } catch (e) {}
    return fetch0.call(this, input, init);
  };
  const MAX_BOOKS = 8, MAX_OTHER = 4;
  const STOP = new Set(['the', 'a', 'an', 'of', 'and', 'in', 'on', 'to', 'for', 'at', 'by', 'with', 'from', 'de', 'la', 'le', 'el', 'der', 'die', 'das']);

  const norm = (s) => {
    s = String(s || '').toLowerCase();
    try { s = s.normalize('NFD').replace(/[̀-ͯ]/g, ''); } catch (e) {}
    return s.replace(/[^a-z0-9]+/g, ' ').trim();
  };
  const words = (s) => norm(s).split(' ').filter(Boolean);

  // Edit distance, stopping early once it exceeds `max`.
  function lev(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      let best = i;
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (cur[j] < best) best = cur[j];
      }
      if (best > max) return max + 1;
      prev = cur;
    }
    return prev[b.length];
  }
  // How well one query word matches a word list: 1 exact or as a prefix of 3+
  // letters, 0.8 within one or two typos, else 0.
  function wordHit(q, list) {
    let best = 0;
    for (const w of list) {
      if (w === q) return 1;
      if (q.length >= 3 && w.startsWith(q)) best = Math.max(best, 0.95);
      else if (q.length >= 4) {
        const max = q.length >= 8 ? 2 : 1;
        if (lev(q, w, max) <= max) best = Math.max(best, 0.8);
        else if (w.length > q.length && lev(q, w.slice(0, q.length), max) <= max) best = Math.max(best, 0.7);
      }
    }
    return best;
  }
  function bigrams(s) {
    const x = s.replace(/ /g, ''); const m = new Map();
    for (let i = 0; i < x.length - 1; i++) { const g = x.slice(i, i + 2); m.set(g, (m.get(g) || 0) + 1); }
    return m;
  }
  function dice(a, b) {
    if (!a || !b) return 0;
    if (a === b) return 1;
    const A = bigrams(a), B = bigrams(b);
    let inter = 0, tot = 0;
    A.forEach((n, g) => { tot += n; if (B.has(g)) inter += Math.min(n, B.get(g)); });
    B.forEach((n) => { tot += n; });
    return tot ? (2 * inter) / tot : 0;
  }
  // 0..1: share of the query's words found (fuzzily) in the text, plus how
  // alike the query and the main field are as a whole.
  function score(qWords, qNorm, main, extra) {
    const list = words(main + ' ' + (extra || ''));
    if (!qWords.length || !list.length) return 0;
    const cover = qWords.reduce((a, w) => a + wordHit(w, list), 0) / qWords.length;
    return 0.75 * cover + 0.25 * dice(qNorm, norm(main));
  }

  function queryTerms(qWords) {
    const sig = qWords.filter((w) => w.length >= 3 && !STOP.has(w)).sort((a, b) => b.length - a.length).slice(0, 3);
    const terms = [];
    // The word, plus its first letters so a typo later in the word still finds it.
    sig.forEach((w) => { terms.push(w); if (w.length >= 6) terms.push(w.slice(0, 4)); else if (w.length >= 4) terms.push(w.slice(0, 3)); });
    return Array.from(new Set(terms)).slice(0, 5);
  }

  window.__nhForkGsMore = function (q, exact, libs, tok) {
    // theme3 leaves empty sections out
    if (exact) exact = { books: exact.books || [], series: exact.series || [], authors: exact.authors || [] };
    const tell = (a) => { if (window.__nhForkGsAuthors) window.__nhForkGsAuthors(q, a, exact && exact.books); };
    if (exact && exact.authors.length) tell(exact.authors);
    // An author's full name: their books are listed, so no look-alikes are needed.
    if (exact && exact.authors.some((a) => norm(a.name) === norm(q))) { GS.awaiting = 0; refreshPanel(); return Promise.resolve(null); }
    if (!exact || exact.books.length >= MIN_EXACT || !libs || !libs.length) return Promise.resolve(null);
    // While this runs the panel says so (instead of a bare "No results").
    GS.awaiting = 0;
    GS.pending = q;
    refreshPanel();
    return findMore(q, exact, libs, tok).then((m) => {
      // theme3 opens a result by its address, ABS 2's theme by its ids
      if (m && window.NH3) [].concat(m.books, m.series, m.authors).forEach((x) => x.copies.forEach((c) => {
        if (!c.path) c.path = '/library/' + c.lib.id + (c.itemId ? '/item/' + c.itemId : c.seriesId ? '/series/' + c.seriesId : '/authors/' + c.authorId);
      }));
      if (m && !exact.authors.length && m.authors && m.authors.length) tell(m.authors);
      return m;
    }).finally(() => {
      if (GS.pending === q) { GS.pending = null; refreshPanel(); }
    });
  };
  async function findMore(q, exact, libs, tok) {
    const qNorm = norm(q);
    const all = words(q);
    const qWords = all.filter((w) => !STOP.has(w)).length ? all.filter((w) => !STOP.has(w)) : all;
    const terms = queryTerms(all);
    if (!terms.length) return null;
    const h = { Authorization: 'Bearer ' + tok };
    const res = await Promise.all(libs.flatMap((lib) => terms.map((t) =>
      fetch('/api/libraries/' + lib.id + '/search?q=' + encodeURIComponent(t) + '&limit=25', { headers: h, credentials: 'include' })
        .then((r) => (r.ok ? r.json() : null)).catch(() => null)
        .then((j) => ({ lib, j })))));

    // Candidates, keyed like the exact list (normalized title|author and names).
    const bookKey = (title, author) => norm(title) + '|' + norm(author);
    const have = {
      books: new Set(exact.books.map((b) => bookKey(b.title, b.author))),
      series: new Set(exact.series.map((s) => norm(s.name))),
      authors: new Set(exact.authors.map((a) => norm(a.name))),
    };
    const books = new Map(), series = new Map(), authors = new Map();
    // A book candidate; `via` (series or narrator match) scores it and is
    // shown next to the author so it is clear why the book is listed.
    // Books inside series results come without authors, so rows are also
    // tracked by item id: the same book from two paths is one row.
    const exactIds = new Set(exact.books.flatMap((b) => b.copies.map((c) => c.itemId)));
    const byItem = new Map();
    const addBook = (li, lib, via) => {
      if (!li || exactIds.has(li.id)) return;
      const md = (li.media && li.media.metadata) || {};
      const author = md.authorName || md.author || (md.authors || []).map((a) => a && a.name).filter(Boolean).join(', ');
      if (author && have.books.has(bookKey(md.title, author))) return;
      const sc = via ? via.s * 0.95
        : score(qWords, qNorm, (md.title || '') + ' ' + (md.subtitle || ''), author + ' ' + (md.seriesName || '') + ' ' + (md.narratorName || ''));
      let row = byItem.get(li.id) || (author && books.get(bookKey(md.title, author)));
      if (!row) {
        row = { title: md.title || '?', author: '', copies: [], _s: -1, _a: author, _via: '' };
        books.set(author ? bookKey(md.title, author) : 'id:' + li.id, row);
      }
      byItem.set(li.id, row);
      if (author && !row._a) row._a = author;
      if (sc > row._s) { row._s = sc; row._via = via ? via.note : ''; }
      row.author = [row._a, row._via].filter(Boolean).join(' · ');
      if (!row.copies.some((c) => c.itemId === li.id)) row.copies.push({ itemId: li.id, lib });
    };
    const narrators = new Map(); // normalized name -> { name, s, libs: Set }
    res.forEach(({ lib, j }) => {
      if (!j) return;
      (j.book || []).concat(j.podcast || []).forEach((b) => addBook(b.libraryItem, lib));
      (j.series || []).forEach((s) => {
        const se = s.series || s;
        if (!se || !se.name) return;
        const key = norm(se.name);
        const sc = have.series.has(key) ? 1 : score(qWords, qNorm, se.name);
        // The books of a matching series (also of one already listed as an exact hit).
        if (sc >= 0.6) (s.books || []).forEach((li) => addBook(li, lib, { s: sc, note: se.name }));
        if (have.series.has(key)) return;
        let row = series.get(key);
        if (!row) { row = { name: se.name, copies: [], _s: sc }; series.set(key, row); }
        if (!row.copies.some((c) => c.seriesId === se.id)) row.copies.push({ seriesId: se.id, lib });
      });
      (j.narrators || []).forEach((n) => {
        if (!n || !n.name) return;
        const key = norm(n.name);
        let row = narrators.get(key);
        if (!row) { row = { name: n.name, s: score(qWords, qNorm, n.name), libs: new Set() }; narrators.set(key, row); }
        row.libs.add(lib);
      });
      (j.authors || []).forEach((a) => {
        if (!a || !a.name) return;
        const key = norm(a.name);
        if (have.authors.has(key)) return;
        let row = authors.get(key);
        if (!row) { row = { name: a.name, copies: [], _s: score(qWords, qNorm, a.name) }; authors.set(key, row); }
        if (!row.copies.some((c) => c.authorId === a.id)) row.copies.push({ authorId: a.id, lib });
      });
    });
    // Books read by a matching narrator (ABS's search names narrators but not
    // their books; the library's narrator filter lists them).
    const b64 = (x) => btoa(unescape(encodeURIComponent(x)));
    const topNarrators = Array.from(narrators.values()).filter((n) => n.s >= 0.6).sort((a, b) => b.s - a.s).slice(0, 2);
    await Promise.all(topNarrators.flatMap((n) => Array.from(n.libs).map((lib) =>
      fetch('/api/libraries/' + lib.id + '/items?limit=6&filter=' + encodeURIComponent('narrators.' + b64(n.name)), { headers: h, credentials: 'include' })
        .then((r) => (r.ok ? r.json() : null)).catch(() => null)
        .then((d) => ((d && d.results) || []).forEach((li) => addBook(li, lib, { s: n.s, note: 'read by ' + n.name }))))));

    // Keep the good ones: most of the words found, or very alike overall.
    const pick = (m, max) => Array.from(m.values()).filter((r) => r._s >= 0.6).sort((a, b) => b._s - a._s).slice(0, max);
    const more = {
      books: pick(books, Math.max(0, MAX_BOOKS - exact.books.length)),
      series: pick(series, MAX_OTHER),
      authors: pick(authors, MAX_OTHER),
    };
    if (!more.books.length && !more.series.length && !more.authors.length) return null;
    // Tell the panel decorator below where the close matches start.
    if (GS.q !== undefined && GS.q !== q.trim()) return null; // a newer search is on
    GS.split = { books: exact.books.length, series: exact.series.length, authors: exact.authors.length };
    GS.counts = { books: more.books.length, series: more.series.length, authors: more.authors.length };
    return { books: exact.books.concat(more.books), series: exact.series.concat(more.series), authors: exact.authors.concat(more.authors) };
  }

  // Label the close matches in the results panel: a "Similar matches" divider
  // in each section where they start. The panel is rebuilt on every render, so
  // this re-applies itself; GS.split is cleared when a new search starts.
  // awaiting: typed, the exact search hasn't answered yet (timestamp)
  const GS = { split: null, counts: null, pending: null, awaiting: 0 };
  const css = document.createElement('style');
  css.textContent = `
    #nh-gs-panel .nh-gs-similar { padding: 6px 14px 2px; font-size: 0.68rem; letter-spacing: 0.08em; text-transform: uppercase; color: var(--nh-muted-2, #8a8075); opacity: .85; font-style: italic; }
  `;
  document.head.appendChild(css);
  function decorate(panel) {
    // Similar search still running: say so.
    const msg = panel.querySelector(':scope > .nh-gs-msg');
    const line = panel.querySelector('.nh-gs-pending');
    // The theme draws an empty result list during its typing pause, before
    // any search has run: that is "searching", not "no results".
    if (!GS.pending && GS.awaiting && Date.now() - GS.awaiting < 8000) {
      if (msg && !msg.dataset.nhOrig && !panel.querySelector('.nh-gs-row') && !/…$/.test(msg.textContent)) {
        msg.dataset.nhOrig = msg.textContent;
        msg.textContent = 'Searching…';
      }
      return;
    }
    if (GS.pending) {
      if (msg && !panel.querySelector('.nh-gs-row') && msg.textContent !== 'No exact matches. Searching for similar results…') {
        if (!msg.dataset.nhOrig) msg.dataset.nhOrig = msg.textContent;
        msg.textContent = 'No exact matches. Searching for similar results…';
      } else if (!msg && !line) {
        const d = document.createElement('div');
        d.className = 'nh-gs-similar nh-gs-pending';
        d.textContent = 'Searching for similar matches…';
        panel.appendChild(d);
      }
    } else {
      if (msg && msg.dataset.nhOrig) { msg.textContent = msg.dataset.nhOrig; delete msg.dataset.nhOrig; }
      if (line) line.remove();
    }
    if (!GS.split || panel.querySelector('.nh-gs-simlabel')) return;
    const order = ['books', 'series', 'authors'].filter((k) => GS.split[k] + GS.counts[k] > 0);
    let sec = -1, inSec = 0;
    for (const el of Array.from(panel.children)) {
      if (el.classList.contains('nh-gs-head')) { sec++; inSec = 0; continue; }
      if (!el.classList.contains('nh-gs-row')) continue;
      const k = order[sec];
      if (k && GS.counts[k] && inSec === GS.split[k]) {
        const d = document.createElement('div');
        d.className = 'nh-gs-similar nh-gs-simlabel';
        d.textContent = GS.split[k] ? 'Similar matches' : 'No exact matches. Similar:';
        el.before(d);
      }
      inSec++;
    }
  }
  function refreshPanel() {
    const panel = document.getElementById('nh-gs-panel');
    if (panel) decorate(panel);
  }
  try {
    new MutationObserver(() => {
      const panel = document.getElementById('nh-gs-panel');
      if (panel) decorate(panel);
    }).observe(document.body, { childList: true, subtree: true });
  } catch (e) {}
  // A new search clears the labels until its own close matches arrive.
  document.addEventListener('input', (e) => {
    if (e.target && e.target.closest && e.target.closest('#appbar form[role="search"], .nh-gs-box')) {
      GS.split = null; GS.counts = null; GS.pending = null;
      GS.q = (e.target.value || '').trim();
      GS.awaiting = (e.target.value || '').trim().length >= 2 ? Date.now() : 0;
    }
  }, true);

  // ---- ABS 3 with "search all libraries" switched off: ABS's own search box ----
  // (Switched on, the theme's box is there instead and uses the code above.)
  // Its search runs on the ABS server, out of reach from here, so this looks up
  // the exact hits itself and, when there are fewer than MIN_EXACT books, adds the
  // close matches at the end of the menu.
  if (!window.NH3) return;
  const NH3 = window.NH3;
  const BOX = 'input[aria-controls="global-search-menu"]';
  const V = { q: '', seq: 0, timer: null, busy: false, rows: null };
  const css3 = document.createElement('style');
  css3.textContent = `
    #nh-sim { border-top: 1px solid var(--nh-hairline, rgba(255,255,255,0.08)); margin-top: 4px; padding: 4px 0; }
    #nh-sim .nh-sim-h { padding: 6px 12px 4px; font-size: 0.75rem; font-weight: 600; letter-spacing: .04em; color: var(--nh-muted-2, #9a9085); }
    #nh-sim a { display: flex; align-items: center; gap: 12px; padding: 8px 12px; color: var(--nh-text-1, #f4eee2); text-decoration: none; }
    #nh-sim a:hover { background: var(--color-dropdown-item-hover, rgba(255,255,255,0.08)); }
    #nh-sim img, #nh-sim .nh-sim-i { width: 48px; height: 48px; flex-shrink: 0; border-radius: 4px; object-fit: cover; background: rgba(255,255,255,0.05); display: flex; align-items: center; justify-content: center; }
    #nh-sim .nh-sim-t, #nh-sim .nh-sim-s { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #nh-sim .nh-sim-t { font-size: 0.875rem; font-weight: 500; }
    #nh-sim .nh-sim-s { font-size: 0.75rem; color: var(--nh-text-2, #d8cfc2); }
  `;
  document.head.appendChild(css3);
  const libUrl = (lib, rest) => NH3.base + '/library/' + lib.id + rest;
  function simRows(m, exact) {
    const out = [];
    m.books.slice(exact.books.length).forEach((b) => out.push({ href: NH3.itemUrl(b.copies[0].lib.id, b.copies[0].itemId), img: NH3.cover(b.copies[0].itemId, 120), t: b.title, s: b.author }));
    m.series.slice(exact.series.length).forEach((s) => out.push({ href: libUrl(s.copies[0].lib, '/series/' + s.copies[0].seriesId), icon: 'collections_bookmark', t: s.name, s: '' }));
    m.authors.slice(exact.authors.length).forEach((a) => out.push({ href: libUrl(a.copies[0].lib, '/authors/' + a.copies[0].authorId), icon: 'person', t: a.name, s: '' }));
    return out;
  }
  async function simSearch(q) {
    const seq = ++V.seq;
    V.q = q; V.rows = null; V.busy = true;
    try {
      const lib = { id: NH3.libId() };
      const d = await NH3.json('/api/libraries/' + lib.id + '/search?limit=12&q=' + encodeURIComponent(q), { headers: { 'X-NH-No-Fuzzy': '1' } });
      const exact = {
        books: (d.book || []).concat(d.podcast || []).map((b) => {
          const md = b.libraryItem.media.metadata;
          return { title: md.title || '', author: md.authorName || md.author || (md.authors || []).map((a) => a.name).join(', '), copies: [{ itemId: b.libraryItem.id, lib }] };
        }),
        series: (d.series || []).map((s) => ({ name: (s.series || s).name || '' })),
        authors: (d.authors || []).map((a) => ({ name: a.name || '' })),
      };
      if (seq !== V.seq) return;
      if (exact.books.length < MIN_EXACT) {
        simDraw();
        const m = await findMore(q, exact, [lib], NH3.TOKEN);
        if (seq !== V.seq) return;
        V.rows = m ? simRows(m, exact) : [];
      } else V.rows = [];
    } catch (e) { if (seq === V.seq) V.rows = []; }
    if (seq === V.seq) { V.busy = false; simDraw(); }
  }
  function simDraw() {
    const menu = document.querySelector('[cy-id="global-search-menu"]');
    const input = menu && menu.parentElement.querySelector(BOX) || document.activeElement;
    let box = document.getElementById('nh-sim');
    const q = input && input.matches && input.matches(BOX) ? input.value.trim() : '';
    if (!menu || !V.q || q !== V.q || (!V.busy && !(V.rows && V.rows.length))) { if (box) box.remove(); return; }
    const sig = V.seq + '|' + (V.busy ? 'busy' : V.rows.length);
    if (!box || box.dataset.sig !== sig) {
      if (box) box.remove();
      box = document.createElement('div');
      box.id = 'nh-sim'; box.dataset.sig = sig;
      const h = document.createElement('div');
      h.className = 'nh-sim-h'; h.textContent = V.busy ? 'Searching for similar matches…' : 'Similar matches';
      box.appendChild(h);
      (V.busy ? [] : V.rows).forEach((r) => {
        const a = document.createElement('a');
        a.href = r.href;
        let pic;
        if (r.img) { pic = document.createElement('img'); pic.src = r.img; pic.alt = ''; pic.loading = 'lazy'; }
        else { pic = document.createElement('span'); pic.className = 'nh-sim-i material-symbols'; pic.textContent = r.icon; }
        const tx = document.createElement('div'); tx.style.minWidth = '0';
        [['nh-sim-t', r.t], ['nh-sim-s', r.s]].forEach(([k, v]) => { if (v) { const p = document.createElement('div'); p.className = k; p.textContent = v; tx.appendChild(p); } });
        a.append(pic, tx);
        a.addEventListener('click', (e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button > 0) return;
          e.preventDefault();
          if (document.activeElement) document.activeElement.blur(); // closes ABS's menu
          NH3.go(r.href);
        });
        box.appendChild(a);
      });
    }
    // Last in the menu, also after ABS adds its own rows behind it.
    if (box.parentElement !== menu || menu.lastElementChild !== box) menu.appendChild(box);
  }
  document.addEventListener('input', (e) => {
    if (!e.target || !e.target.matches || !e.target.matches(BOX)) return;
    const q = e.target.value.trim();
    clearTimeout(V.timer);
    V.seq++; V.q = ''; V.rows = null; V.busy = false;
    if (q.length >= 3) V.timer = setTimeout(() => simSearch(q), 600);
  }, true);
  new MutationObserver(simDraw).observe(document.body, { childList: true, subtree: true });
})();

(function () {
  'use strict';
  if (window.NH3) return; // ABS 2 only

  // ==========================================
  // Load-timing report (troubleshooting slow page loads). Off by default.
  // Turn on: open any NanoHive page with ?nhtiming=1 added to the address
  // (remembered in this browser; ?nhtiming=0 turns it off again), or in the
  // console: localStorage.setItem('nh-timing', '1'). Each page load and
  // navigation prints a report to the console and keeps it in
  // window.__nhTiming (copy(__nhTiming) copies it all).
  // ==========================================
  let on = false;
  try {
    const m = /[?&]nhtiming(?:=([01]))?(?:&|$)/.exec(location.search);
    if (m) {
      if (m[1] === '0') localStorage.removeItem('nh-timing');
      else localStorage.setItem('nh-timing', '1');
    }
    on = localStorage.getItem('nh-timing') === '1';
  } catch (e) {
    on = /[?&]nhtiming(?:=1)?(?:&|$)/.test(location.search); // storage blocked: this load only
  }
  if (!on) return;
  try { console.info('[NanoHive timing] on. Turn off with ?nhtiming=0'); } catch (e) {}

  const ms = (x) => Math.round(x);
  const reports = window.__nhTiming = [];
  let longTasks = 0, longTaskCount = 0;
  // The browser keeps only 250 request timings by default; a full load uses most
  // of them, which left in-app navigations reporting no requests at all.
  try { performance.setResourceTimingBufferSize(20000); } catch (e) {}
  try {
    new PerformanceObserver((l) => l.getEntries().forEach((e) => { longTasks += e.duration; longTaskCount++; }))
      .observe({ type: 'longtask', buffered: true });
  } catch (e) {}

  // Long animation frames (Chrome 123+): which scripts did the work, and how much
  // of it was forced style/layout. Kept briefly, summarized per page.
  const frames = [];
  try {
    new PerformanceObserver((l) => l.getEntries().forEach((f) => {
      (f.scripts || []).forEach((sc) => frames.push({
        at: sc.startTime, ms: sc.duration, layout: sc.forcedStyleAndLayoutDuration || 0,
        what: (sc.invokerType || '') + ' ' + String(sc.invoker || '').slice(0, 60) +
          (sc.sourceFunctionName ? ' -> ' + sc.sourceFunctionName : '') +
          ' [' + String(sc.sourceURL || '').replace(location.origin, '').replace(/[?#].*/, '').slice(-40) + ']',
      }));
      if (frames.length > 5000) frames.splice(0, frames.length - 5000);
    })).observe({ type: 'long-animation-frame', buffered: true });
  } catch (e) {}

  // When the theme's covers lift: the boot veil (html.nh-ready) and the page
  // mask (body.nh-page-ready / nh-series-ready).
  let nav = { kind: 'full load', path: location.pathname, start: 0, veil: null, page: null, resFrom: 0, lt0: 0, ltn0: 0 };
  const seen = () => {
    const now = performance.now();
    if (nav.veil == null && document.documentElement.classList.contains('nh-ready')) nav.veil = now;
    const b = document.body;
    if (b && nav.page == null && (b.classList.contains('nh-page-ready') || b.classList.contains('nh-series-ready'))) {
      nav.page = now;
      const n = nav;
      setTimeout(() => report(n), 3000); // let trailing requests land
    }
  };
  new MutationObserver(seen).observe(document.documentElement, { attributes: true, attributeFilter: ['class'], subtree: true });
  // Page mask never lifts: report anyway after 10 s.
  setTimeout(() => { if (nav.page == null && nav.kind === 'full load') report(nav, true); }, 10000);

  // In-app navigations (ABS is a single-page app).
  const wrap = (k) => {
    const orig = history[k];
    history[k] = function () {
      const before = location.pathname;
      const r = orig.apply(this, arguments);
      // ABS adjusts the URL while it boots: still part of the full load.
      if (location.pathname !== before && nav.kind === 'full load' && nav.page == null) nav.path = location.pathname;
      else if (location.pathname !== before) {
        nav = { kind: 'in-app', path: location.pathname, start: performance.now(), veil: 'n/a', page: null, resFrom: performance.now(), lt0: longTasks, ltn0: longTaskCount };
        const me = nav; // this navigation, not whichever is current in 10 s
        setTimeout(() => { if (me.page == null) report(me, true); }, 10000);
      }
      return r;
    };
  };
  wrap('pushState'); wrap('replaceState');

  function report(n, timedOut) {
    if (n.reported) return;
    n.reported = true;
    const out = { page: n.path, kind: n.kind };
    if (n.kind === 'full load') {
      const d = performance.getEntriesByType('navigation')[0];
      if (d) {
        out.htmlFirstByte = ms(d.responseStart);
        out.htmlDone = ms(d.responseEnd);
        out.htmlBytesOnWire = d.transferSize;
        out.htmlBytes = d.decodedBodySize;
        out.htmlCompressed = d.encodedBodySize > 0 && d.encodedBodySize < d.decodedBodySize * 0.8;
        out.domReady = ms(d.domContentLoadedEventEnd);
        out.loadEvent = ms(d.loadEventEnd);
      }
      out.veilLifted = n.veil == null ? 'not yet' : ms(n.veil);
    }
    out.pageShown = n.page == null ? (timedOut ? 'NOT within 10 s' : 'not yet') : ms(n.page - n.start);
    // From this page's start until the report (3 s after it showed).
    out.longTasksMs = ms(longTasks - n.lt0);
    out.longTaskCount = longTaskCount - n.ltn0;
    const by = {};
    frames.filter((f) => f.at >= n.start).forEach((f) => {
      const e = by[f.what] || (by[f.what] = { script: f.what, ms: 0, forcedLayoutMs: 0, times: 0 });
      e.ms += f.ms; e.forcedLayoutMs += f.layout; e.times++;
    });
    out.busiestScripts = Object.keys(by).map((k) => by[k]).sort((a, b) => b.ms - a.ms).slice(0, 8)
      .map((e) => ({ script: e.script, ms: ms(e.ms), forcedLayoutMs: ms(e.forcedLayoutMs), times: e.times }));
    const res = performance.getEntriesByType('resource').filter((r) => r.startTime >= n.resFrom);
    out.requests = res.length;
    out.slowest = res.slice().sort((a, b) => b.duration - a.duration).slice(0, 12).map((r) => ({
      url: r.name.replace(location.origin, '').slice(0, 110),
      startedAt: ms(r.startTime - n.start),
      took: ms(r.duration),
      kb: Math.round((r.transferSize || r.encodedBodySize || 0) / 1024),
    }));
    reports.push(out);
    try {
      console.groupCollapsed('%c[NanoHive timing] ' + out.page + ' (' + out.kind + '): shown after ' + out.pageShown + ' ms', 'color:#e0c27a');
      const head = Object.assign({}, out); delete head.slowest; delete head.busiestScripts;
      console.table(head);
      console.table(out.slowest);
      if (out.busiestScripts.length) console.table(out.busiestScripts);
      console.groupEnd();
    } catch (e) {}
  }
})();

(function () {
  'use strict';
  if (window.NH3) return; // ABS 2 only

  // ==========================================
  // Home shelves: one scroll measurement per shelf per frame.
  // ABS's shelf row (widgets-item-slider) re-measures its scroll width
  // (setScrollVars) every time ANY of its cards re-renders, and every
  // measurement forces the browser to lay out the whole page. A home page
  // visit made ~160 of them in testing (over a second of CPU on a fast
  // machine; layout is heavier under the theme). Calls are merged into one
  // per shelf per animation frame; the arrows' state is at most a frame late.
  // Patched on the component's constructor, so every shelf created later gets
  // it too.
  // ==========================================
  // The component isn't registered globally, so a global mixin catches the
  // first shelf as it is created (before its methods are bound), and the merged
  // version is put on its constructor for all later ones.
  function merge(M) {
    const orig = M.setScrollVars;
    M.setScrollVars = function () {
      const self = this;
      if (self.__nhSsv) return;
      self.__nhSsv = requestAnimationFrame(() => {
        self.__nhSsv = 0;
        if (!self._isDestroyed) orig.call(self);
      });
    };
    M.setScrollVars.__nh = true;
  }
  (function hook(tries) {
    const Vue = window.$nuxt && window.$nuxt.$root && window.$nuxt.$root.constructor;
    if (!Vue || typeof Vue.mixin !== 'function') { if (tries < 100) setTimeout(() => hook(tries + 1), 100); return; }
    Vue.mixin({
      beforeCreate() {
        const M = this.constructor && this.constructor.options && this.constructor.options.methods;
        if (M && typeof M.setScrollVars === 'function' && typeof M.scrollRight === 'function' && !M.setScrollVars.__nh) merge(M);
      },
    });
  })(0);
})();

(function () {
  'use strict';

  // ==========================================
  // Popular row: books from Audible's popular list that are in this library,
  // in chart order, as a home page shelf ("Popular on Audible").
  // The list comes from ReadMeABook through /_nh/rmab/popular
  // (fork/nh-fork.locations.template). RMAB refreshes it daily and has already
  // matched it against the library: isAvailable, and plexGuid = the ABS item id.
  // ABS (/api/items/batch/get, the user's own token) then says which library
  // each book is in, and its title, and leaves out books this user can't see.
  // Both answers are kept in the browser (list 1 hour, books 1 day), so a
  // normal home visit costs no request at all, and the first fetch waits until
  // the home page is showing: ABS answers one request at a time, and the page's
  // own shelves come first. NH_POPULAR (server env) sets how many books show;
  // 0, or no NH_RMAB_URL, and the route answers 404 and there is no row.
  // ==========================================
  const ROW_ID = 'nh-popular-row';
  const LIST_KEY = 'nh-pop-list';
  const META_KEY = 'nh-pop-meta:';
  const LIST_TTL = 60 * 60 * 1000;
  const META_TTL = 24 * 60 * 60 * 1000;
  const SETTLE_MS = 1500; // home page showing this long before the first fetch

  const css = `
    #${ROW_ID} { width: 100%; box-sizing: border-box; margin: 1.5em 0; }
    #${ROW_ID} .nh-sa-head { margin: 0 0 14px; }
    #${ROW_ID} .nh-pop-heading { font-family: var(--nh-serif), 'Spectral', serif !important; font-weight: 500; font-size: 1.55rem; letter-spacing: -0.01em; color: var(--nh-text-1, #f4eee2); margin: 0 !important; }
    @media (max-width: 640px) { #${ROW_ID} .nh-pop-heading { font-size: 1.05rem; } #${ROW_ID} .nh-sa-head { margin-bottom: 10px; } }
    #${ROW_ID} .nh-pop-scroll { display: flex; flex-wrap: nowrap; gap: 16px; overflow-x: auto; overflow-y: hidden; padding: 4px 2px 6px; scrollbar-width: none; }
    #${ROW_ID} .nh-pop-scroll::-webkit-scrollbar { display: none; height: 0; width: 0; }
    #${ROW_ID} .nh-pop-card { flex: 0 0 auto; width: var(--nh-pop-cw, 154px); text-decoration: none; cursor: pointer; }
    #${ROW_ID} .nh-pop-cover { position: relative; width: var(--nh-pop-cw, 154px); height: var(--nh-pop-cw, 154px); border-radius: var(--nh-tile-r, 14px); background-position: center; background-size: cover; background-color: var(--nh-raised, #221e1a); box-shadow: var(--nh-tile-sh, 0 10px 24px rgba(0,0,0,0.40)); transition: filter .18s ease; }
    html.nh-covers-std #${ROW_ID} .nh-pop-cover { height: calc(var(--nh-pop-cw, 154px) * 1.6); }
    #${ROW_ID} .nh-pop-card:hover .nh-pop-cover { filter: brightness(0.7); }
    #${ROW_ID} .nh-pop-rank { position: absolute; left: 8px; top: 8px; background: rgba(255,255,255,0.55); backdrop-filter: blur(10px) brightness(1.2); -webkit-backdrop-filter: blur(10px) brightness(1.2); border: 1px solid rgba(255,255,255,0.35); box-shadow: 0 2px 8px rgba(0,0,0,0.4); border-radius: 999px; min-width: 1.7em; text-align: center; padding: 0.12em 0.45em; color: #000; font-weight: 700; font-size: clamp(8px, calc(var(--nh-pop-cw, 154px) * 0.078), 12.5px); font-family: var(--nh-sans, system-ui); }
    #${ROW_ID} .nh-pop-title { font-family: var(--nh-serif), 'Spectral', serif; font-size: var(--nh-pop-fs, 0.82rem); color: var(--nh-text-2, #d8cfc2); margin: 8px 0 0; line-height: 1.3; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    #${ROW_ID} .nh-pop-author { font-family: var(--nh-sans, system-ui); font-size: calc(var(--nh-pop-fs, 0.82rem) * 0.88); color: var(--nh-muted-2, #9a9085); margin: 2px 0 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  `;
  const style = document.createElement('style');
  style.id = 'nh-custom-pop-css';
  style.textContent = css;
  document.head.appendChild(style);

  // Inline SVG chevrons (material-symbols ligatures don't always substitute in
  // injected markup); the .nh-sa-* classes are the theme's own shelf arrows.
  const CHEV = {
    left: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5 8 12l7 7"/></svg>',
    right: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
  };

  const token = () => (window.__nhFork && window.__nhFork.token()) || '';
  const authHeaders = (json) => {
    const h = {}; const t = token();
    if (t) h.Authorization = 'Bearer ' + t;
    if (json) h['Content-Type'] = 'application/json';
    return h;
  };
  const load = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const homeLib = () => { const m = location.pathname.match(/\/library\/([^/]+)\/?$/); return m ? m[1] : ''; };
  const basePath = () => { const p = location.pathname; const i = p.indexOf('/library/'); return i > 0 ? p.slice(0, i) : ''; };
  function userId() {
    try { const u = window.$nuxt.$store.state.user.user; return (u && u.id) || ''; } catch (e) { return ''; }
  }

  // The element holding the home shelves (the one the theme's own rows go in,
  // so the row also joins the home section order in the theme's settings).
  function host() {
    if (window.NH3) return document.querySelector('.page-bg-gradient div.pb-20');
    const r = document.querySelector('#bookshelf .bookshelf-row');
    if (!r) return null;
    let row = r;
    if (!r.querySelector('h2')) {
      let q = r.parentElement, hop = 0;
      while (q && hop < 4) { if (q.querySelector('h2')) { row = q; break; } q = q.parentElement; hop++; }
    }
    return row.parentElement;
  }
  const shelfIdOf = (el) => {
    if (window.NH3) return el && window.__nhForkShelfId ? window.__nhForkShelfId(el) : null;
    const vm = el && el.__vue__;
    if (!vm) return null;
    return vm.shelfId || (vm.$props && vm.$props.shelfId) || (vm.shelf && vm.shelf.id) || null;
  };

  // ---- State ----
  // list: { at, count, items: [{ id, rank }] } (in-library books only, chart order)
  // meta: { <itemId>: { lib, t, a, at } }, per user (what a user may see differs)
  let list = load(LIST_KEY);
  let off = false;         // the route said 404: no row this page session
  let listBusy = false;
  let metaBusy = false;
  let homeSince = 0;
  let meta = null, metaUid = '';

  function fetchList() {
    listBusy = true;
    let got = false;
    fetch('/_nh/rmab/popular', { headers: authHeaders(false), credentials: 'include' })
      .then((r) => {
        if (r.status === 404) { off = true; return null; }
        if (!r.ok) return null;
        const n = parseInt(r.headers.get('X-NH-Popular-Count'), 10);
        const count = Math.max(0, Math.min(100, isNaN(n) ? 20 : n));
        return r.json().then((j) => {
          const items = [];
          ((j && j.audiobooks) || []).forEach((b, i) => {
            if (b && b.isAvailable && b.plexGuid && /^[A-Za-z0-9_-]+$/.test(b.plexGuid)) items.push({ id: b.plexGuid, rank: i + 1 });
          });
          list = { at: Date.now(), count, items };
          save(LIST_KEY, list);
          got = true;
        });
      })
      .catch(() => {})
      .then(() => {
        // RMAB down, slow or answering garbage: keep showing the last list (if
        // any) and ask again in 5 minutes, not on every tick.
        if (!got && !off) {
          const retryAt = Date.now() - LIST_TTL + 5 * 60 * 1000;
          list = list ? Object.assign({}, list, { at: retryAt }) : { at: retryAt, count: 0, items: [] };
        }
        listBusy = false; queueTick();
      });
  }

  // Library, title and author for ids not yet known, 20 per request, one
  // request at a time. An id ABS doesn't return (deleted, or not visible to
  // this user) is recorded with lib '' so it isn't asked about again today.
  function fetchMeta(ids) {
    metaBusy = true;
    const uid = metaUid;
    const chunk = ids.slice(0, 20);
    fetch('/api/items/batch/get', {
      method: 'POST', credentials: 'include', headers: authHeaders(true),
      body: JSON.stringify({ libraryItemIds: chunk }),
    })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((j) => {
        if (uid !== metaUid) return;
        const now = Date.now();
        const seen = {};
        ((j && (j.libraryItems || j.results)) || []).forEach((it) => {
          if (!it || !it.id) return;
          seen[it.id] = true;
          const md = (it.media && it.media.metadata) || {};
          meta[it.id] = { lib: it.libraryId || '', t: md.title || '', a: md.authorName || (md.authors || []).map((x) => x.name).join(', ') || '', at: now };
        });
        chunk.forEach((id) => { if (!seen[id]) meta[id] = { lib: '', t: '', a: '', at: now }; });
        save(META_KEY + uid, meta);
      })
      .catch(() => {
        // Ask again in 10 minutes, not in a loop now.
        if (uid !== metaUid) return;
        const at = Date.now() - META_TTL + 10 * 60 * 1000;
        chunk.forEach((id) => { if (!meta[id]) meta[id] = { lib: '', t: '', a: '', at }; });
      })
      .then(() => { metaBusy = false; queueTick(); });
  }

  function remove() { const ex = document.getElementById(ROW_ID); if (ex) ex.remove(); }

  // classList.toggle to the state it already has changes nothing, so this is
  // safe to run every tick.
  function syncArrows(row) {
    const bar = row.querySelector('.nh-sa-head');
    const sc = row.querySelector('.nh-pop-scroll');
    if (!bar || !sc) return;
    const max = sc.scrollWidth - sc.clientWidth;
    bar.classList.toggle('nh-sa-on', max > 4);
    bar.querySelector('.nh-sa-left').classList.toggle('nh-sa-off', sc.scrollLeft <= 2);
    bar.querySelector('.nh-sa-right').classList.toggle('nh-sa-off', sc.scrollLeft >= max - 2);
  }

  const sigOf = (libId, books) => libId + '|' + books.map((b) => b.id + ':' + b.rank + ':' + meta[b.id].t).join(',');

  function build(row, books, libId) {
    const base = basePath();
    const tk = window.NH3 ? '' : token();
    const tq = tk ? '&token=' + encodeURIComponent(tk) : '';
    row.innerHTML = '';
    const bar = document.createElement('div');
    bar.className = 'nh-sa-head';
    const h = document.createElement('h2');
    h.className = 'nh-pop-heading';
    h.textContent = 'Popular on Audible';
    bar.appendChild(h);
    const btns = document.createElement('div');
    btns.className = 'nh-sa-btns';
    const sc = document.createElement('div');
    sc.className = 'nh-pop-scroll';
    ['left', 'right'].forEach((dir) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'nh-sa-btn nh-sa-' + dir;
      b.innerHTML = CHEV[dir];
      b.setAttribute('aria-label', dir === 'left' ? 'Scroll left' : 'Scroll right');
      b.addEventListener('click', (e) => {
        e.preventDefault(); e.stopPropagation();
        sc.scrollBy({ left: (dir === 'left' ? -1 : 1) * Math.max(160, Math.round(sc.clientWidth * 0.9)), behavior: 'smooth' });
      });
      btns.appendChild(b);
    });
    bar.appendChild(btns);
    row.appendChild(bar);
    row.appendChild(sc);
    sc.addEventListener('scroll', () => syncArrows(row), { passive: true });

    books.forEach((b) => {
      const m = meta[b.id];
      const a = document.createElement('a');
      a.className = 'nh-pop-card';
      a.href = window.NH3 ? window.NH3.itemUrl(libId, b.id) : base + '/item/' + b.id;
      a.title = m.t + (m.a ? ' · ' + m.a : '');
      const cov = document.createElement('div');
      cov.className = 'nh-pop-cover';
      cov.style.backgroundImage = 'url("' + (window.NH3 ? '' : base) + '/api/items/' + b.id + '/cover?width=400' + tq + '")';
      const rk = document.createElement('div');
      rk.className = 'nh-pop-rank';
      rk.textContent = '#' + b.rank;
      rk.title = 'Number ' + b.rank + ' on Audible\'s popular list';
      cov.appendChild(rk);
      a.appendChild(cov);
      const t = document.createElement('p');
      t.className = 'nh-pop-title';
      t.textContent = m.t;
      a.appendChild(t);
      if (m.a) {
        const au = document.createElement('p');
        au.className = 'nh-pop-author';
        au.textContent = m.a;
        a.appendChild(au);
      }
      // In-app navigation, so a playing book keeps playing. Modified clicks
      // (new tab etc.) keep the plain link.
      a.addEventListener('click', (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button > 0) return;
        try { if (window.$nuxt && window.$nuxt.$router) { e.preventDefault(); window.$nuxt.$router.push('/item/' + b.id); } } catch (err) {}
      });
      sc.appendChild(a);
    });
    row.dataset.sig = sigOf(libId, books);
  }

  // Cover size, title size and indent follow ABS's own shelves (and its
  // cover-size button), measured off a real cover on the page. Only written on
  // a change, so this can't feed the mutation observer.
  function fit(row, hostEl) {
    const setVar = (k, v) => { if (row.style.getPropertyValue(k) !== v) row.style.setProperty(k, v); };
    const own = (el) => el.closest('#' + ROW_ID) || el.closest('#nh-hero-container') || el.closest('#nh-recent-series-row') || el.closest('#nh-rate-finished-row') || el.closest('#nh-mark-finished-row');
    for (const el of document.querySelectorAll(window.NH3 ? '.page-bg-gradient div.pb-20 .box-shadow-book' : '#bookshelf [id^="cover-area-"]')) {
      if (own(el)) continue;
      const w = el.getBoundingClientRect().width;
      if (w > 40) { setVar('--nh-pop-cw', Math.round(w) + 'px'); break; }
    }
    for (const el of document.querySelectorAll(window.NH3 ? '.page-bg-gradient div.pb-20 .box-shadow-book + div.mt-2 p.text-start' : '#bookshelf [cy-id="title"]')) {
      if (own(el)) continue;
      if (el.getBoundingClientRect().width > 10) { setVar('--nh-pop-fs', getComputedStyle(el).fontSize); break; }
    }
    if (window.NH3) { // line up with the headings of ABS's own shelves
      const h = Array.prototype.find.call(hostEl.querySelectorAll('h2'), (el) => !own(el) && el.getBoundingClientRect().width > 0);
      const x = h ? Math.max(0, Math.round(h.getBoundingClientRect().left - hostEl.getBoundingClientRect().left)) + 'px' : '';
      if (x && row.style.paddingLeft !== x) row.style.paddingLeft = x;
    }
    const strip = hostEl.querySelector('.bookshelf-row');
    if (strip) {
      const cs = getComputedStyle(strip);
      if (row.style.paddingLeft !== cs.paddingLeft) row.style.paddingLeft = cs.paddingLeft;
      if (row.style.paddingRight !== cs.paddingRight) row.style.paddingRight = cs.paddingRight;
    }
    syncArrows(row);
  }

  function tick() {
    const libId = homeLib();
    const hostEl = libId && !off ? host() : null;
    if (!hostEl || !token()) { remove(); homeSince = 0; return; }
    if (!homeSince) homeSince = Date.now();

    const uid = userId();
    if (!uid) return;
    if (uid !== metaUid) { metaUid = uid; meta = load(META_KEY + uid) || {}; }

    const now = Date.now();
    const settled = now - homeSince > SETTLE_MS;
    if ((!list || now - list.at > LIST_TTL) && !listBusy && settled) fetchList();
    if (!list || !list.count) { remove(); return; }

    // Walk down the chart only as far as the row needs: books in this
    // library, skipping ones that turned out to be elsewhere or hidden.
    const books = [];
    const need = [];
    for (const b of list.items) {
      const m = meta[b.id];
      if (!m || now - m.at > META_TTL) { need.push(b.id); continue; }
      if (m.lib === libId) books.push(b);
      if (books.length >= list.count) break;
    }
    let row = document.getElementById(ROW_ID);
    if (need.length && books.length < list.count) {
      if (!metaBusy && settled) fetchMeta(need);
      if (!row) return; // the first build waits for the lookups, so it doesn't grow card by card
    }
    if (!books.length) { remove(); return; }
    if (!row) { row = document.createElement('div'); row.id = ROW_ID; }
    if (row.dataset.sig !== sigOf(libId, books)) build(row, books, libId);

    // Placed before ABS's Recently Added shelf (else at the end). The theme's
    // home section order, when set, moves it with CSS order instead.
    if (row.parentNode !== hostEl) {
      const anchor = Array.prototype.find.call(hostEl.children, (el) => el !== row && (shelfIdOf(el) === 'recently-added' || shelfIdOf(el.querySelector('.bookshelf-row')) === 'recently-added'));
      if (anchor) hostEl.insertBefore(row, anchor); else hostEl.appendChild(row);
    }
    fit(row, hostEl);
  }

  let queued = false;
  function queueTick() {
    if (queued) return;
    queued = true;
    setTimeout(() => { queued = false; try { tick(); } catch (e) {} }, 120);
  }
  try {
    new MutationObserver(queueTick).observe(document.documentElement, { childList: true, subtree: true });
  } catch (e) {}
  setInterval(queueTick, 1000);
  window.addEventListener('resize', queueTick);
})();

(function () {
  'use strict';
  if (!window.NH3) return; // the ABS 2 theme does this itself (nhApplyTabIdentity)

  // ==========================================
  // Browser tab: the custom logo as the icon, the custom name in the title.
  // The ABS 2 theme had this; theme3 3.0.1 doesn't, so the tab fell back to
  // ABS's own /favicon.ico and "... - abs". Runs from theme3's passes and right
  // after ABS changes <head>, and writes only when something differs. ABS's own
  // head elements are React's: none is removed, ours is added next to them.
  // ==========================================
  const NH3 = window.NH3;
  const tint = { key: '', url: '' };
  // colorizeLogo: the logo's shape in the accent color, as in the top bar.
  function tinted(src, color) {
    const key = src + '|' + color;
    if (tint.key === key) return tint.url;
    tint.key = key; tint.url = '';
    const im = new Image();
    im.onload = () => {
      if (tint.key !== key) return;
      try {
        const cv = document.createElement('canvas');
        cv.width = im.naturalWidth || 64; cv.height = im.naturalHeight || 64;
        const c = cv.getContext('2d');
        c.drawImage(im, 0, 0);
        c.globalCompositeOperation = 'source-in';
        c.fillStyle = color; c.fillRect(0, 0, cv.width, cv.height);
        tint.url = cv.toDataURL('image/png');
        apply();
      } catch (e) {} // a logo from another site can't be read: keep it as it is
    };
    im.src = src;
    return '';
  }
  function apply() {
    const s = NH3.settings || {};
    const name = String(s.appName || '').trim();
    if (name) {
      const t = document.title.replace(/(^| - )(?:abs|audiobookshelf)$/i, (m, sep) => sep + name);
      if (t !== document.title) document.title = t;
    }
    const logo = s.logoUrl || '';
    const href = logo && ((s.colorizeLogo && tinted(logo, s.accentColor || '#e0c27a')) || logo);
    let link = document.getElementById('nh-favicon');
    if (link && link.dataset.src === href) return;
    if (link) link.remove();
    if (!href) return;
    link = document.createElement('link'); // a new element: browsers may ignore a changed href
    link.id = 'nh-favicon'; link.rel = 'icon'; link.href = href; link.dataset.src = href;
    document.head.appendChild(link);
  }
  const safe = () => { try { apply(); } catch (e) {} };
  safe();
  NH3.onChange(safe);
  new MutationObserver(safe).observe(document.head, { childList: true, subtree: true, characterData: true });
})();
