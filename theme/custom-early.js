/* hobesman fork: request caches that must be in place before the theme starts.
 * Injected at the top of <head> (the '<head>' sub_filter in
 * default.conf.template), ahead of core.js and enhancements.js.
 * theme/custom.js loads at the very end of the page; on a big page the browser
 * can run enhancements.js's first ticks before it gets there, so a fetch
 * wrapper installed from custom.js could miss the theme's first requests
 * (seen in the field: the series badge request went straight to ABS on a
 * full load and held up ABS's own startup requests for 7 s).
 * Wrappers installed here sit innermost: core.js (auth sniffing) and
 * custom.js (Readaloud index watcher) see every request, cached or not. */

(function () {
  'use strict';

  // ==========================================
  // Series badge data: cached, and never fetched during page load.
  // The theme's series completion badge (enhancements.js, nhSpEnsureMap) asks
  // ABS for EVERY series with all its books (series?limit=100000&page=0) on
  // each full page load. On a big library that takes ABS seconds (and ABS
  // answers one thing at a time, so the requests the page needs to appear
  // wait behind it), and the browser then spends seconds parsing megabytes.
  // The badge only uses series id -> book ids, which rarely changes, so that
  // request is answered here from a slim per-library copy kept in this
  // browser; the copy is refreshed in the background once the page is showing,
  // at most every 6 hours. The first time (no copy yet) the request is held
  // until the page is showing, so the badges appear a moment later instead of
  // the whole page waiting for them.
  // ==========================================
  const RE = /\/api\/libraries\/([^/?#]+)\/series\?limit=100000&page=0$/;
  const TTL = 6 * 3600 * 1000;
  const key = (lib) => 'nh-spmap:' + lib;
  function readCache(lib) {
    try {
      const c = JSON.parse(localStorage.getItem(key(lib)) || 'null');
      return c && Array.isArray(c.results) ? c : null;
    } catch (e) { return null; }
  }
  function writeCache(lib, results) {
    try { localStorage.setItem(key(lib), JSON.stringify({ at: Date.now(), results })); } catch (e) {}
  }
  const slim = (d) => ((d && d.results) || []).filter((s) => s && s.id).map((s) => ({
    id: s.id,
    books: (s.books || []).map((b) => ({ id: b.id || b.libraryItemId })).filter((b) => b.id),
  }));
  const respond = (results) => new Response(JSON.stringify({ results, total: results.length }), {
    status: 200, headers: { 'Content-Type': 'application/json' },
  });
  // Resolves once the theme has shown the page (or after 8 s regardless).
  function pageShown() {
    return new Promise((res) => {
      const ok = () => document.body && (document.body.classList.contains('nh-page-ready') || document.body.classList.contains('nh-series-ready'));
      if (ok()) return res();
      const t0 = Date.now();
      const iv = setInterval(() => { if (ok() || Date.now() - t0 > 8000) { clearInterval(iv); res(); } }, 200);
    });
  }
  const refreshing = {};
  function refresh(f0, input, init, lib) {
    if (!refreshing[lib]) {
      refreshing[lib] = pageShown()
        .then(() => f0(input, init))
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error('series ' + r.status))))
        .then((d) => { const s = slim(d); writeCache(lib, s); return s; })
        .finally(() => { delete refreshing[lib]; });
    }
    return refreshing[lib];
  }
  const f0 = window.fetch;
  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    const m = RE.exec(url.split('#')[0]);
    if (!m) return f0.apply(this, arguments);
    const lib = m[1];
    const c = readCache(lib);
    if (c) {
      if (Date.now() - c.at > TTL) refresh(f0, input, init, lib).catch(() => {});
      return Promise.resolve(respond(c.results));
    }
    return refresh(f0, input, init, lib).then(respond);
  };
})();

(function () {
  'use strict';

  // ==========================================
  // Filter & sort: the library's book list, cached in this browser.
  // The panel needs the whole library's list (items?limit=0, or the series
  // list on the series page) before it can show anything, and the theme
  // forgets it whenever you leave the library page. On a big library ABS takes
  // seconds to produce it, so every return to the library meant a long wait.
  // The list is kept here (in memory, and in IndexedDB across reloads, per user
  // and per exact request), answered at once, and refreshed in the background:
  // when ABS reports a change (its live socket events), when the copy is over
  // 6 hours old, and when a quick check says the library changed. That check
  // (book count + newest book, one-item request, ~0.1 s for ABS) runs when the
  // copy was last checked over 2 minutes ago as the panel asks for it, or over
  // 10 minutes ago when it is loaded ahead. Downloading the whole list keeps a
  // big library's ABS busy for seconds (seen in the field: ABS's own home page
  // requests waiting 4-6 s behind it), so it only happens when needed, and
  // then in pages (paged() below) so ABS can answer covers in between.
  // Background downloads also wait for the covers on screen (settled()).
  // Series-page lists have no such check and are re-downloaded instead.
  // A fresher copy replaces the one on screen
  // (enhancements.js hook window.__nhForkLf.fresh). Once the page is showing,
  // the list is also loaded ahead (window.__nhForkLf.warm), so the panel opens
  // straight away even the first time.
  // Installed before the Readaloud index's watcher, which still sees every list.
  // ==========================================
  const RE = /\/api\/libraries\/[^/?#]+\/(?:items\?(?:[^#]*&)?limit=0(?:&|$)|series\?limit=100000&filter=)/;
  const AGE_OPEN = 2 * 60 * 1000;
  const AGE_AHEAD = 10 * 60 * 1000;
  const AGE_FULL = 6 * 3600 * 1000;
  const KEEP = 8; // stored lists (one per user + filter/sort combination)
  const DIR = 'nh-lfc-keys';
  const mem = {};
  const inflight = {};
  let dirtyAll = 0, dirtyProgress = 0;
  let ahead = false;

  const userId = () => {
    try { const u = window.$nuxt.$store.state.user.user; return (u && u.id) || ''; } catch (e) { return ''; }
  };
  const shown = () => document.body && (document.body.classList.contains('nh-page-ready') || document.body.classList.contains('nh-series-ready')
    || document.documentElement.classList.contains('nh3-ready')); // nh3-ready: the ABS 3 theme
  function pageShown() {
    return new Promise((res) => {
      if (shown()) return res();
      const t0 = Date.now();
      const iv = setInterval(() => { if (shown() || Date.now() - t0 > 8000) { clearInterval(iv); res(); } }, 200);
    });
  }

  // ---- IndexedDB (best effort: without it, the memory copy still works) ----
  let dbP = null;
  function db() {
    if (!dbP) {
      dbP = new Promise((res) => {
        try {
          const rq = indexedDB.open('nh-fork', 1);
          rq.onupgradeneeded = () => rq.result.createObjectStore('lists');
          rq.onsuccess = () => res(rq.result);
          rq.onerror = rq.onblocked = () => res(null);
        } catch (e) { res(null); }
      });
    }
    return dbP;
  }
  function store(mode, fn) {
    return db().then((d) => d && new Promise((res) => {
      try {
        const tx = d.transaction('lists', mode);
        const rq = fn(tx.objectStore('lists'));
        tx.oncomplete = () => res(rq ? rq.result : null);
        tx.onerror = tx.onabort = () => res(null);
      } catch (e) { res(null); }
    }));
  }
  function save(k, e) {
    store('readwrite', (s) => s.put(e, k));
    // Remember which lists are stored; drop the least recently used beyond KEEP.
    let dir = [];
    try { dir = JSON.parse(localStorage.getItem(DIR) || '[]'); } catch (er) {}
    dir = [k].concat(dir.filter((x) => x !== k));
    const gone = dir.slice(KEEP);
    try { localStorage.setItem(DIR, JSON.stringify(dir.slice(0, KEEP))); } catch (er) {}
    gone.forEach((g) => store('readwrite', (s) => s.delete(g)));
  }
  function lookup(k) {
    if (mem[k]) return Promise.resolve(mem[k]);
    return store('readonly', (s) => s.get(k)).then((e) => {
      if (e && typeof e.text === 'string' && !mem[k]) mem[k] = e;
      return mem[k] || null;
    });
  }

  // ---- ABS's live events mark the stored lists out of date ----
  (function socket(tries) {
    let s = null;
    try { s = window.$nuxt && window.$nuxt.$root && window.$nuxt.$root.socket; } catch (e) {}
    if (!s || typeof s.on !== 'function') { if (tries < 60) setTimeout(() => socket(tries + 1), 2000); return; }
    ['item_added', 'item_updated', 'item_removed', 'items_added', 'items_updated'].forEach((ev) => s.on(ev, () => { dirtyAll = Date.now(); }));
    // Progress only shapes lists filtered or sorted by it.
    s.on('user_item_progress_updated', () => { dirtyProgress = Date.now(); });
  })(0);
  // ABS 3 keeps its socket to itself, so listen to the messages it receives
  // (read only: socket.io frames look like 42["item_updated",{...}]). Installed
  // before ABS's own scripts pick up window.WebSocket.
  try {
    const changed = /^42(?:\/[^,]*,)?\["(item_added|item_updated|item_removed|items_added|items_updated)"/;
    const progress = /^42(?:\/[^,]*,)?\["user_item_progress_updated"/;
    window.WebSocket = new Proxy(window.WebSocket, {
      construct(T, args, target) {
        const ws = Reflect.construct(T, args, target === window.WebSocket ? T : target);
        if (/\/socket\.io\//.test(String(args[0]))) {
          ws.addEventListener('message', (ev) => {
            if (typeof ev.data !== 'string') return;
            const head = ev.data.slice(0, 80);
            const m = changed.exec(head);
            if (m) {
              dirtyAll = Date.now();
              // for the series badge map (theme3/features.js, nhForkSpLoad)
              if (!/updated$/.test(m[1])) { try { localStorage.setItem('nh-fork-changed', String(dirtyAll)); } catch (e) {} }
            } else if (progress.test(head)) dirtyProgress = Date.now();
          });
        }
        return ws;
      },
    });
  } catch (e) {}
  const dirty = (k, e) => e.at < dirtyAll || (e.at < dirtyProgress && k.indexOf('progress') >= 0);

  // The list is parsed once per page session and the same data handed out on
  // every later request: re-parsing it on each visit to the library page (twice,
  // with the Readaloud watcher's copy) cost a big library ~10 MB of JSON each
  // time. Readers only read it (the theme maps it into new arrays).
  const parsed = (e) => { if (!e.data) e.data = JSON.parse(e.text); return e.data; };
  function respond(e) {
    const mk = () => {
      const r = new Response('', { status: 200, headers: { 'Content-Type': 'application/json' } });
      r.json = () => Promise.resolve().then(() => parsed(e));
      r.text = () => Promise.resolve(e.text);
      r.clone = mk;
      return r;
    };
    return mk();
  }

  // Waits for the page to be showing AND for the covers on screen to finish
  // loading (at most 6 s), so a background download never queues the covers
  // behind it. Ends at once when a filter or sort is in use (its chips are
  // showing): then the list is what the page is waiting for.
  function settled() {
    return pageShown().then(() => new Promise((res) => {
      const t0 = Date.now();
      const wanted = () => !!document.querySelector('.nh-ff-chip');
      const busy = () => Array.prototype.some.call(document.images, (im) => {
        if (im.complete || !/\/cover/.test(im.src)) return false;
        const b = im.getBoundingClientRect();
        return b.bottom > 0 && b.top < innerHeight;
      });
      (function wait() {
        if (wanted() || !busy() || Date.now() - t0 > 6000) res();
        else setTimeout(wait, 150);
      })();
    }));
  }

  // The whole list in pages. ABS answers one request at a time, and building
  // a 9,000-book list in one go (limit=0) took it 6.3 s in the field, during
  // which every cover on screen waited (21 ms alone, 4.7 s behind the list).
  // A 500-book page takes it ~0.25 s, so covers and the page's own requests
  // get answered between pages. Same filter, sort and other parameters as the
  // request, so the result is ABS's own list, in ABS's own order. Resolves the
  // response text, or null when a page fails (the caller then asks in one go).
  const PAGE_ITEMS = 500, PAGE_SERIES = 200, MAX_PAGES = 400;
  function paged(f0, url, init) {
    const u = new URL(url, location.origin);
    const asked = u.searchParams.get('limit');
    const size = /\/series$/.test(u.pathname) ? PAGE_SERIES : PAGE_ITEMS;
    u.searchParams.set('limit', String(size));
    const rows = [];
    const seen = new Set();
    let first = null;
    const page = (n) => {
      u.searchParams.set('page', String(n));
      return f0(u.pathname + u.search, init)
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          if (!j || !Array.isArray(j.results)) return null;
          if (!first) first = j;
          // A book added or removed mid-download can shift a row across a page
          // boundary: never keep it twice.
          j.results.forEach((x) => {
            const id = x && x.id;
            if (id && seen.has(id)) return;
            if (id) seen.add(id);
            rows.push(x);
          });
          if (j.results.length < size || n + 1 >= MAX_PAGES) {
            return JSON.stringify(Object.assign({}, first, {
              results: rows, total: rows.length, limit: Number(asked) || 0, page: 0,
            }));
          }
          return page(n + 1);
        });
    };
    return page(0).catch(() => null);
  }

  // One download per list at a time; resolves { e } (the new entry) or { res } (not ok).
  function load(f0, k, input, init) {
    if (!inflight[k]) {
      const url = typeof input === 'string' ? input : input.url;
      const opts = init || (typeof input === 'string' ? undefined : { headers: input.headers, credentials: input.credentials });
      inflight[k] = paged(f0, url, opts).then((text) => {
        if (text !== null) return text;
        return f0(input, init).then((r) => (r.ok ? r.text() : { res: r }));
      }).then((text) => {
        if (typeof text !== 'string') return text;
        const e = { text, at: Date.now() };
        mem[k] = e;
        save(k, { text: e.text, at: e.at }); // never the parsed copy
        return { e };
      }).finally(() => { delete inflight[k]; });
    }
    return inflight[k];
  }
  // Book count + newest book of a list, from the list itself or from ABS.
  function listSig(data) {
    const rows = (data && data.results) || [];
    let best = null;
    rows.forEach((li) => { if (li && (!best || (li.addedAt || 0) > (best.addedAt || 0))) best = li; });
    return rows.length + '|' + (best ? best.id + '@' + best.addedAt : '');
  }
  function probe(f0, url, init) {
    const u = new URL(url, location.origin);
    if (!/\/items$/.test(u.pathname) || !u.searchParams.has('filter')) return Promise.resolve(null);
    ['limit', '1', 'page', '0', 'sort', 'addedAt', 'desc', '1', 'minified', '1'].forEach((v, i, a) => { if (i % 2 === 0) u.searchParams.set(v, a[i + 1]); });
    return f0(u.pathname + u.search, init)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        const r0 = j && Array.isArray(j.results) ? j.results[0] : undefined;
        if (!j || typeof j.total !== 'number') return null; // can't tell: download
        return j.total + '|' + (r0 ? r0.id + '@' + r0.addedAt : '');
      })
      .catch(() => null);
  }
  function refresh(f0, k, url, input, init, old, check) {
    if (inflight[k] || old.checking) return;
    old.checking = true;
    settled()
      .then(() => (check ? probe(f0, url, init) : null))
      .then((sig) => {
        old.checked = Date.now();
        if (sig && sig === listSig(parsed(old))) return null; // unchanged
        return load(f0, k, input, init);
      })
      .finally(() => { old.checking = false; })
      .then((x) => {
        if (!x || !x.e || x.e.text === old.text) return;
        const j = parsed(x.e);
        if (j && Array.isArray(j.results) && window.__nhForkLf) window.__nhForkLf.fresh(url, j.results);
      })
      .catch(() => {});
  }

  const f0 = window.fetch;
  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    const method = String((init && init.method) || (input && typeof input !== 'string' && input.method) || 'GET').toUpperCase();
    const uid = method === 'GET' && RE.test(url) ? userId() : '';
    if (!uid) return f0.apply(this, arguments);
    const k = uid + '|' + url.replace(/^https?:\/\/[^/]+/, '');
    const isAhead = ahead;
    return lookup(k).then((e) => {
      if (e) {
        const now = Date.now();
        if (dirty(k, e) || now - e.at > AGE_FULL) refresh(f0, k, url, input, init, e, false);
        else if (now - (e.checked || e.at) > (isAhead ? AGE_AHEAD : AGE_OPEN)) refresh(f0, k, url, input, init, e, true);
        return respond(e);
      }
      // Loading ahead with nothing stored yet (first visit on this browser):
      // let the covers on screen finish first.
      return (isAhead ? settled() : Promise.resolve())
        .then(() => load(f0, k, input, init))
        .then((x) => (x.e ? respond(x.e) : x.res.clone()));
    });
  };

  // Load the list ahead once the library page is showing (also after in-app
  // navigation back to it). A no-op while the theme already holds it.
  setInterval(() => {
    if (!shown() || !/\/library\/[^/]+\/bookshelf(\/series)?\/?$/.test(location.pathname) || !window.__nhForkLf) return;
    ahead = true;
    try { window.__nhForkLf.warm(); } catch (e) {} finally { ahead = false; }
  }, 1500);
})();
