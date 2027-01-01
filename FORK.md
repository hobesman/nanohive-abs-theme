# hobesman fork of NanoHive

This fork tracks [rodzalendo/nanohive-abs-theme](https://github.com/rodzalendo/nanohive-abs-theme)
and adds a few features of its own. Image: `ghcr.io/hobesman/nanohive-abs-theme:latest`.

## Staying in sync with upstream

`.github/workflows/sync-upstream.yml` merges upstream's `main` every day (or on demand from the
Actions tab). A clean merge that passes the checks is pushed and the image rebuilt. A conflict or
failure pushes nothing and opens an `upstream-sync` issue instead; the next good sync closes it.

To keep merges clean, the fork's code lives in its own files:

| File | What |
|---|---|
| `theme/custom.js` | All fork UI (injected after the upstream theme scripts) |
| `theme/custom-early.js` | Request caches (series badge data, Filter & sort list), injected first in `<head>` |
| `theme/reader/` | Read-along reader (ES modules, loaded on demand) and its foliate-js copy |
| `fork/nh-fork.locations.template` | Extra nginx locations |
| `fork/07-nh-fork.envsh` | Defaults and checks for the fork's env vars |
| `fork/nh-fork.js` | Server-side (njs) readaloud index |

Upstream files carry only small hooks: two `sub_filter`s and one `include` at the end of
`default.conf.template`, two performance fixes in `theme/core.js`, three `COPY` lines in the `Dockerfile`, and small changes in
`theme/enhancements.js` (marked `hobesman fork`): four one-line hooks (two for the Readaloud
filter, one for search, one for the carousel's readaloud badge), a small hook for the Filter &
sort list cache, and a few performance
fixes (see Performance).

## Audiobookshelf 3

On ABS 3 the page is upstream's `theme3`, with these performance changes (in
`theme3/features.js`, marked `hobesman fork`, unless noted). The features below work on both versions
(`theme/custom.js` checks for `window.NH3`, which only ABS 3 has). Measured on a 9,000-book library:

- **Filter & sort book list** (`theme/custom-early.js`, the same cache as on ABS 2): downloaded
  in pages of 500, so covers don't wait behind it (5.8 s at worst in one go, 0.4 s in pages), and
  kept in the browser across visits and reloads. ABS 3 keeps its socket to itself, so the cache
  listens to the socket's incoming messages to learn that a book changed. Not loaded ahead.
- **Series badge data**: the finished map is kept in the browser per user and library, and
  fetched again in the background after 6 hours or when a book was added or removed.
- **Filtered library**: the theme's own grid only keeps the rows near the screen in the page.
- **Browser tab**: the custom logo as the icon and the custom name in the title. The server writes
  the icon into the page and also answers `/favicon.ico` with it (`fork/nh-fork.js`);
  `theme/custom.js` keeps it up to date in an open page, tints it if that is switched on, and
  does the title. The ABS 2 theme did this; upstream's theme3 leaves it out (3.5.1 changes the
  installed app's icon only).

## Performance (Audiobookshelf 2)

Big libraries loaded slowly through the theme (seconds, versus under one directly in ABS):

- **Series badge data** (series completion badges): the theme asked ABS for every series with
  all its books on each full page load. That takes ABS seconds on a big library, and ABS
  answers one request at a time, so the page's own startup requests waited behind it. It is
  now kept in the browser (series and book ids only, about 1/20 of the size), refreshed in the
  background at most every 6 hours once the page is showing, and fetched the first time only
  after the page is showing (`theme/custom-early.js`). The caches load first in the page: from
  the end of the page (where `custom.js` loads) they could lose a race with the theme's first
  requests on a big page, which in the field let the series request through on a full load.
- **Filter & sort book list**: the panel can't show anything until it has the whole library's
  book list, which ABS takes seconds to produce on a big library, and the theme threw it away
  whenever you left the library page, so every return meant waiting again (8 s reported). The
  list is now kept in the browser (in memory, and in IndexedDB across reloads; per user and
  per filter/sort, at most 8 lists), parsed once per page session, answered at once and
  refreshed in the background: as soon as ABS reports a book added, changed or removed (its
  live updates; progress updates only for lists filtered or sorted by progress), when the copy
  is over 6 hours old, and when a quick check (book count + newest book, a one-book request)
  says the library changed. That check runs when the copy was last checked over 2 minutes ago
  as the panel asks for it (10 minutes when loaded ahead). Re-downloading a 9,000-book list
  kept ABS busy for seconds, delaying the home page's own requests, so it only happens when
  something changed. A newer copy replaces the one on screen. The list is also loaded ahead once the library page is showing, so the panel opens
  at once. With ABS taking 8 s for the list in testing: back on the library page, the panel
  opened in 0.2–0.5 s instead of 7–8 s, and only the first visit ever has to wait.
- **Covers stuck behind the book list**: ABS answers one request at a time, and building the
  whole 9,000-book list in one request (`items?limit=0`) took it 6.3 s. Every cover on screen
  waited for it: 21 ms each on their own, 4.7 s each while the list was being built. That
  happened on every new browser, on every new ABS sort or filter in the panel (each is its own
  list), and whenever the stored list was refreshed. The list is now downloaded in pages of
  500 books (series: 200), each ~0.25 s for ABS, with the same filter and sort, so ABS answers
  covers between pages (at most ~0.2 s late in testing). Downloads made ahead or in the
  background also wait until the covers on screen have loaded (at most 6 s), unless a filter
  or sort is in use, when the list is what the page is waiting for (`theme/custom-early.js`).
- **Scrolling and page changes**: one shelf-heading rule in `core.js` used `:has()` in a form
  (`div:has(> strip) > div:not(...)`) that made Chrome re-check the whole shelf on every change
  inside it, even in Detail view where it matches nothing: ~270 ms of style work each time
  the shelf added or removed a book (11 ms without it), so a jump-scroll in a 9,000-book
  library froze the page for up to 3.5 s and covers took 0.6–1.5 s, versus 0.3–0.5 s in plain
  ABS. The rule turned out to be unnecessary (the rule beside it already orders the shelf)
  and is gone (marked `hobesman fork`); a sibling-selector rewrite still doubled the cost of
  every `<body>` class change, which the theme makes on each page change. Scrolling now
  measures the same as plain ABS.
- Two per-update layout reads in `enhancements.js` (the edit window's Goodreads line, the shelf
  centring) forced the browser to lay out the whole page on every theme update while a big
  shelf was built; both now skip that work.
- **Busy while idle**: the theme's update pass re-ran about 13 times a second for as long as a
  page was open, because it re-wrote the app-bar title and the Filter & sort count with the
  same text every time, and any text write counts as a page change, which queues the next pass.
  Each pass forced the browser to lay out the page. Those writes now only happen on a change
  (`enhancements.js`); an idle page went from 24–37% of a CPU core to 2% in testing.
- **App bar measuring**: `core.js` measured the app bar's height (for the toolbar position)
  every 200 ms and on every update, forcing a layout of the whole page each time it had
  changed; on a 9,000-book library's shelf (~12,000 elements) that was 150-260 ms apiece in the
  field. It now measures only when the bar changes size (ResizeObserver; marked
  `hobesman fork`).
- **Home page shown late**: the home page waits for the hero carousel when there is a Continue
  Listening shelf, but it recognised that shelf by the word "continue" in any shelf title, so a
  Continue Series shelf with nothing in progress meant waiting for a hero that never comes,
  until a 3.5 s failsafe. It now uses the same rule as the hero (ABS's shelf id).
  In-app home visits: 3.7 s to 0.8 s in testing.
- **Home shelf measuring**: ABS re-measures a shelf's scroll width every time any of its cards
  re-renders (~160 times per home visit), each a full page layout. `custom.js` merges those
  into one per shelf per frame (a global Vue mixin patches the shelf component as it is created).
  CPU per home visit: 1.9 s to 0.8 s in testing.
- **Timing report** for troubleshooting: add `?nhtiming=1` to any NanoHive address (remembered;
  `?nhtiming=0` turns it off), reload, and read the `[NanoHive timing]` lines in the browser
  console (`copy(__nhTiming)` copies them). Long-task time is per page (from its start until
  the report, 3 s after it showed). `busiestScripts` lists what did the work (Chrome's Long
  Animation Frames: which script or callback, how long, and how much was forced layout).

## Features

### Readaloud badge

On a book's page, and on the home page carousel, a speaker icon sits on the corner of the
**Read** button when the book has an ebook file with "readaloud" in its filename ("Read and listen
at the same time"). Clicking it opens the read-along reader (below). The carousel's slides carry
their book's id (`data-item-id`, a marked one-attribute hook in `enhancements.js`), and the badge
reads the files from the full record the carousel already downloads, so it costs no extra request.

### Search: similar matches

ABS's library search only finds the typed text as one exact string. When the search bar finds
fewer than 5 books, it also looks for close matches and lists them under **Similar matches**:
words in any order, a missing or extra word, small typos (one or two letters off), in titles,
authors, series and narrators. A matching series also brings its books, and a matching narrator
the books they read; the reason is shown under the author ("read by …", or the series name). It asks ABS about each significant word separately (and the first letters
of long words, to catch typos later in the word), then ranks the results by how many of the
typed words they match. That is a handful of extra small searches, only when the exact search
came up short.

**Apps too.** Searches from apps (or ABS's own web UI) that go through NanoHive are handled on the
server (`fork/nh-fork.js`): a search ABS finds **nothing** for is answered with similar matches
instead, in ABS's own format with full book records, so apps show them as ordinary results (the
reply carries an `X-NH-Similar: 1` header). Any search with even one exact result is passed
through untouched, so exact results are never delayed. Apps that talk to ABS directly, not
through NanoHive, are not affected. The theme's search bar marks its own searches
(`X-NH-No-Fuzzy`) so the server leaves them alone.

On ABS 3 the close matches are added at the end of ABS's own search menu; its full search
results page (Enter) is not changed.

### Readaloud filter

**Filter & sort → Format → Readaloud** shows only books with a readaloud ebook. ABS's library
list doesn't include file names, so which books have one is kept in a small shared index on the
server (`/data/nh/readaloud.json`, keep the `/data/nh` volume):

- When the panel downloads a library's book list, books the index doesn't know yet, or that ABS
  says changed since (`updatedAt` / file count), are checked: 20 at a time, by the NanoHive
  container asking ABS (`/api/items/batch/get` with the user's own token). Browsers only say
  which books to check, never what the answer is.
- Books with a main ebook (the list says which) are checked first, since that is where readalouds
  normally are: on a 9,000-book test library with 600 ebooks the filter filled in after 30 check
  requests instead of 450. Books without one follow, since a readaloud can also sit beside the
  audio as a supplementary file. After that only changed books are re-checked.
- The index is built from the libraries you open: a library whose page has never been opened in
  NanoHive has no readaloud entries yet.

### Read-along reader

Click the speaker icon on a readaloud book's **Read** button to open a full-screen reader that
plays the book's narration and highlights each sentence as it is read, turning pages to follow
(EPUB 3 Media Overlays, as made by [Storyteller](https://gitlab.com/storyteller-platform/storyteller)).

- Play/pause (Space), previous/next sentence (↑/↓), page turns (←/→ or the page edges), speed
  (presets from 0.75× to 5×, or any speed from 0.5× to 5× in 0.05 steps),
  contents, theme (dark/sepia/light) and text size. Tap a sentence to read from there.
- After pressing play, a ring spins round the play button until the narration is audible (the
  chapter's audio is downloaded from the EPUB first, and may buffer); pressing it again cancels.
- Lock-screen / headphone controls through the browser's Media Session API.
- The EPUB is read from ABS with HTTP range requests: only the parts being read or played are
  downloaded, never the whole file.
- Progress goes to Audiobookshelf, not Storyteller:
  - the **audiobook position** (`currentTime`), mapped from the EPUB's audio onto the ABS
    audiobook's timeline, so the ABS apps resume listening at the same sentence;
  - the **ebook position** (`ebookLocation` + `ebookProgress`), so ABS's own **Read** button opens
    at the same page. When the book's primary ebook is the regular EPUB (not the readaloud), the
    position is translated by finding the text at the top of the page in the same chapter of that
    EPUB (Storyteller rewrites the XHTML, so locations can't be copied across); the same works in
    reverse when you have been reading in ABS's reader;
  - a real **listening session** (device "NanoHive Read-Along") while audio plays, so listening
    stats count.
- On open it resumes from whichever position moved last: listening in the ABS app or reading in
  ABS's own reader is picked up.
- Opening it stops anything else playing in that browser window first. ABS's own player is
  closed properly (position saved, session ended), so the reader carries on from where it stopped.

Code: `theme/reader/readalong.js` (loaded on first use) and `theme/reader/foliate/`, an unmodified
copy of [foliate-js](https://github.com/johnfactotum/foliate-js) (MIT) at commit `78914ae`, used for
rendering.

### Request a book (ReadMeABook)

A **Request a book** button next to the search box opens a search of
[ReadMeABook](https://github.com/kikootwo/readmeabook). Pressing **Request** on a result first
searches your ABS libraries for similar books (fuzzy title and author match) and lists them, so
you can check you don't already have it. Confirming sends the request to RMAB. If RMAB is set up
to download ebooks, it adds the ebook on its own once the audiobook is in.

Set these on the theme container:

```yaml
    environment:
      NH_RMAB_URL: "http://readmeabook:3030"   # RMAB's address from inside this container, no trailing slash
      NH_RMAB_TOKEN: "rmab_..."                # RMAB -> Settings -> API tokens
```

The theme container must be able to reach RMAB at that address (for example the same Docker
network, using RMAB's service name). The token stays on the server; the browser only talks to
`/_nh/rmab/*`, which needs a signed-in ABS user and can only search and create requests. All
requests appear in RMAB under the token's user, and that user's approval settings apply. Without
`NH_RMAB_URL` the button doesn't appear.

**Details page.** A result (or its **Details** button) opens a page laid out like an ABS book
page, with **Request** where Play would be: narrator, length, release date, publisher, genres,
language, Audible's rating, description, and similar books in your library. It shows the search
result at once and fills in the rest from `/_nh/rmab/book?asin=`. RMAB answers that address
without a login and refuses API tokens on it, so the token is not sent. There is no chapter list
or file size: RMAB has neither. A result you already have opens its own library page instead. On ABS 3 the browser's Back button closes one step at a time
(confirm, details, results), using NanoHive's own helper (`NH3.player.layerOpen`/`layerGone`).

**In the normal search menu.** Every search of 3 letters or more also asks RMAB (0.7 s after the
last key) and lists up to five books under **Not in your library, can be requested**, after the
library's own results. Results that don't match the words typed are left out, since Audible's list
goes on with unrelated books; **See all results to request** opens the full list. ABS's search
finds an author but not the author's books, so when an author matches, your books by them are
listed first.

### Popular on Audible (home row)

A **Popular on Audible** row on each library's home page, just above Recently Added, shows
the books from Audible's popular list that are in that library, in chart order, with their
place on the chart (`#1`, `#7`…) on the cover. Clicking one opens the book.

The list comes from ReadMeABook (same `NH_RMAB_URL` / `NH_RMAB_TOKEN` as above), which
refreshes it daily from Audible and already knows which entries are in your library and their
ABS item ids. The browser gets it through `/_nh/rmab/popular` (signed-in ABS users only;
the top 100, nothing else). ABS is then asked, with the user's own token, which library each
of those books is in, so a library only shows its own books and a user only sees books they
have access to. Both answers are kept in the browser (the list for an hour, the books for a
day), so most home visits make no extra requests; the first fetch waits until the home page
is showing, so the page's own shelves load first. If RMAB is down or doesn't answer, the
home page is unaffected: the row keeps the last list the browser had (or doesn't appear),
and the browser asks again 5 minutes later. The row takes part in the theme's home
section order.

```yaml
    environment:
      NH_POPULAR: "20"   # how many books the row shows (default 20, at most 100); 0 = no row
```

Without `NH_RMAB_URL` there is no row.
