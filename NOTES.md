# Plasma: plan and status

## Goal

Solid 2.0's runtime in Blood, compiled to WebAssembly, measured directly against Solid 2.0. Built in stages, each measured before the next; stop early if Blood clearly loses.

1. **Reactive core** vs `@solidjs/signals` 2.0.4 on the 18 P0 workloads (creation, updates, propagation, kairo). Then the rest of the reactive layer: async memos, loading and error boundaries, transitions, optimistic updates, stores and projections.
2. **DOM host**: templates, server rendering, streaming, hydration.
3. **An app** (Solid's hackernews): server render speed, hydration time and bundle size against Solid's.

## Rules

- Plasma references only Solid: names, comments, docs and benchmarks compare with Solid and nothing else.
- Benchmarks use Plasma's one documented build (README: full LTO, so the app's computations inline across the package boundary), the same for every workload, with no per-app tuning.

## Status (2026-12-27)

Stage 1 and stage 2 are done; stage 3 (Solid's hackernews example) is below them, its client hydrated from the page's data since "Stage 3 with data", and its pages streamed with a loading boundary since "Streaming". Transfusion is measured against seroval since "Transfusion against seroval", and the story's payload leaves out what its markup holds since "What the markup holds". The DOM host has forms, spreads, Dynamic and portals since "Stage 5". Apps' templates and Transfusion's readers and writers are generated since "Stage 7". A streamed page can have several boundaries, nested ones, and `<Reveal>` groups since "Stage 7c".

- Stage 1 synchronous core done: signals, memos, render and user effects, owners, cleanups, disposal, release of unowned memos.
- Stage 1 async, first part, done: async memos (`async_memo`, `ask`, `answer`, `is_pending`, `ready`) and transactions. A flush that makes async pending holds its whole update until the answer lands; superseded answers are ignored; landings apply this flush's runs first, then the held ones; creation holds too. Readers of a new flight go pending without a re-run (Solid's status propagation); dependencies are trimmed only when a pass's value commits (effect: at its apply; staged memo: at its commit; unchanged pass: when the flush commits). Not built yet: `latest`/`isPending` over a boundary, stage 3 (built since, in "Stage 8b"). Stage 2 below.
- Optimistic writes and actions done: `optimistic(kind)` (Solid's `createOptimistic` over a computation), `action()`, `action_set(a, id, v)`, `action_done(a)`. An action's optimistic value shows from the next flush; its signal writes are held until it is done and lands; at the landing each overridden memo is re-derived on the landed world, and readers hear of it only if that differs from what they were shown (since "Stage 9" it shows the latest value it derived beneath the guess instead, as Solid's does). Actions over the same memo or signal are one transaction, and a later write wins (probed against Solid: `plasma/optimistic_tests.blood`). Not built: optimistic stores, an action that awaits async it started (built since, in "Stage 9").
- Stores, projections and reconcile done: `store(data)`, `store_get`/`store_at`/`store_len` (tracked), `store_set`/`store_put`/`store_push`/`store_remove`, `store_free`; `projection(kind, data)` with `draft()`/`draft_set` (Solid's `createProjection`); `reconcile(st, data, key)`. A store is a tree of records and lists held by the runtime, without proxies: `Data<V>` is `Leaf`, `Tree` (matched by position) or `Keyed` (a list of records matched by their slot `key`, Solid's `reconcile(data, "id")`). Leaf writes are held until the flush like a signal's; pushes, removals and reconciles show at once to untracked reads. Probed against Solid (`plasma/store_tests.blood`): writes wait for the flush, an equal write is not heard, a projection's writes reach its readers in the same flush and in Solid's order.
- Error and loading boundaries done: `throw_error(msg)` from a compute or an apply, `error_boundary(content, fallback)`, `loading_boundary(content, fallback)`, `boundary_show(b)` (what the boundary's reader returns), `caught(b)`, `reset(b)`, `uncaught()`. A computation that reads an errored one takes its error; the nearest error boundary above an errored computation (by ownership) shows its fallback until nothing under it is errored, and a good run clears an error (its readers hear of it whatever the value). The fallback is made once per show, beside the boundary, and re-runs when the error changes. A loading boundary shows its fallback until its content has shown once; render effects behind a fallback hold no flush, so what is outside the boundary goes on; after the first show a wait holds the content as it was (a transaction), as in Solid. Probed against Solid 2.0.4 (`plasma/boundary_tests.blood`). Not built: user effects held behind an error fallback, `on` (re-arming a loading boundary), reveal order, nested boundaries' interplay beyond nearest-first (built since, in "Stage 7d" and "Stage 8"). All of it is on the async path (`async_live`), so the sync core pays nothing.
- How stores stay cheap: a record or list is plain data until a read goes into it (`store_at` builds it), so a reconcile over rows nobody read just swaps data (`store:page1k` 0.57× the eager build); a position gets a signal only when a computation reads it; signals belong to positions, not to the items in them, so removals and keyed moves tell exactly the positions that changed; a leaf a reconcile leaves as it was costs no write; a freed record keeps its buffers for the next one. A list that gets shorter tells the readers of the positions it lost and disposes their signals: left in a reader's dependency list, one stale signal made that reader relink every dependency after it (4× the links in `store:manyLists`).
- **Oracle** (`bench/oracle`): random programs over signals, memos, async memos and both effect kinds, run on Solid and on Plasma, logs compared line by line. Plasma agrees on 1942 of 2000 (97.1%; 1933 before "Stage 9"). The rest are programs with several transactions in flight at once: the same values, but a held effect applied in a different order relative to this flush's own, or once more. Solid 2.0.4's held-frame rules (lanes, verdicts, frame reads) are larger than this port; the oracle is the guide for closing them.
- Tests pass on the Blood interpreter (`blood test --engine vm --timeout 600`): a differential test over 300 random programs, semantics tests for async, optimistic writes and stores, and every workload matching Solid's checksums. Run the workloads one per test: all of them in one test stops the interpreter (trap 7). Three store workloads (`create10k`, `dbmon`, `manyLists`) pass the interpreter's 64 MiB cap and are refused there; run them natively: `blood test --engine native -k 'workload 18' -k 'workload 23' -k 'workload 29'`.
- **Measured (2026-12-27, after Stage 9, Node 24, full LTO, the medians of three runs; the table is in docs/benchmarks.md):** Plasma takes 0.136× Solid's time (geometric mean over all 30 workloads), every checksum matching. Stores: `store:create10k` 0.21×, `update10k` 0.13×, `select` 0.03×, `dbmon` 0.11×, `treeReverse` 0.10×, `shuffle1k` 0.20×, `push1k` 0.09×, `remove1k` 0.01× (2.5 ms against 355 ms: Solid splices through proxies), `page1k` 0.81× (the closest: two thirds of it is making the input, see "Stage 9: faster reads and queueing"), `manyLists` 0.12×. `async:transition` 0.09×, `optimistic:churn` 0.11×. Earlier: 0.15× (that morning, before Stage 9), 0.19× (19 workloads, before stores), 0.20× (18, before async), 0.25× first run.
- Async costs the synchronous core nothing measurable: Wasm A/B against the build before it, 0.990 geomean. Everything async sits behind one counter (`async_live`), with its own flush loop; a run's not-ready and asked marks are node flags, so `recompute` keeps one call of the app's `run` and LTO still inlines it.
- `recompute` skips the call to `reset_owner` for a node with no children and no cleanups (most effects): 2.6–2.8% fewer instructions on the async workloads, 0.8% fewer on the sync ones; in Wasm, 0.980 geomean over all 30 workloads against the build before boundaries. A transaction's node list was copied whole on every `tx_blocked` (a binding kept in a local); it is read in place now.
- Hot-path work so far: flushes reuse the write and effect-queue buffers instead of allocating; recompute skips `run_cleanups`/`trim_deps` when there is nothing to do; `heap_insert` walks the owner chain only for nodes under a computation (`UNDER_COMPUTED`); `dispose_node` skips children, cleanups and dependencies a node does not have (createOwners 18% faster). Async: `join` and `list_stage` keep their fast paths inline and their slow halves cold (transition 10% fewer instructions). Tried and dropped: forcing `get` inline (no change), an intrusive heap list through the nodes (6% more instructions).
- Bench harness: `bench_run` unpacks the workload once per batch (`Bench.run_n`). `bench_has` says which of the reference list's indexes Plasma has; the driver skips the others.
- **Blood codegen trap (Wasm):** a `pub fn` taking `mut rt` that the inliner leaves out of line can copy the whole buffer it writes on every call (`__blood_buf_cow` on `Buf<Node>` in `set`, which was 72% of `propagation:avoidable`). `@inline(always)` on `set` fixed it: avoidable 0.58× of the build before. Check the Wasm for `buf_cow` calls in hot functions after changes. Also: bare `@inline` does not force anything; `@inline(always)` does.

## Stage 2: the web host (2026-12-27)

- Built: server rendering (`web/html.blood`), the DOM host (`web/dom.blood` with `web/js/plasma-web.js`), the keyed list (`web/list.blood`), hydration. In the core: `with_owner` (Solid's `runWithOwner`), `enter_root`/`leave` (a row's owner without a closure), `dispose_owned` (Solid's `owner.dispose(false)`), and `uses_async` on `App`.
- **Server rendering** (`bench/web/ssr`): js-framework-benchmark's table with 1,000 rows, the same page byte for byte as Solid's `renderToString` (checked on every run). Plasma 81 µs per render, Solid 288 µs: **0.28×**. Solid's encoded to the UTF-8 a server sends: 530 µs; Plasma's page is UTF-8 already.
- **DOM** (`bench/web/dom`, js-framework-benchmark's keyed app, headless Chrome 159, driven over the DevTools protocol). Both apps build the same DOM row for row (`lab.mjs --dom`). By js-framework-benchmark's measure, click to last paint, with A/A copies of both apps (4×10 runs, medians, the final build): **0.88× Solid's time** (A/A 0.99× and 0.88×). Per operation: create 1k 1.08× (its A/A copy 1.04×), replace 1k 0.99×, update every 10th 0.91×, select 0.42×, swap 0.88×, remove 0.98×, create 10k 0.98×, append 0.96×, clear 0.94×. Script time is at or below Solid's on every operation (`--metrics`); style, layout and paint are the browser's, and they are the same for the same DOM. Select is the one operation where script time is most of the frame.
- **The lab's frame wait.** Chrome starts a frame only on its 60 Hz tick, so click to paint includes the wait from the click to the next tick. The lab clicked a fixed time after the setup's frame, which put each app at its own, mostly constant, point in the tick. The first runs showed Plasma 1.4–1.6× on swap, remove and clear, the A/A copies agreed, and it was all that wait: Solid's clicks fell just before a tick. Every timed click now waits a random 0–16.7 ms first (`__lab.jitter`), and the spreads match (`lab.mjs --spread`).
- How the DOM host keeps the browser's work Solid's: one import call per frame; a stamp is one op whatever its holes (paths walked in JS, as Solid's compiled code does); runs of new nodes go in through one fragment (create 10k 0.98×); connected nodes move with `moveBefore`, as Solid's do; emptying a list that is all of its parent is one `textContent = ""`, and so is replacing every row, followed by one insert. Wasm can't see `nextSibling`, so `reconcile` works from the two orders it knows: common ends, then the longest run already in order stays, and each other node is inserted before the next node in its final place. That is two moves for swap rows, as in Solid (`web/dom_tests.blood` replays the ops on a model).
- **Hydration** (`bench/web/hydrate`): the server-rendering probe page, 1,000 rows, each app hydrating its own server's page in a fresh page load (Solid's with hydration keys, Plasma's without). Both write nothing to the DOM (a MutationObserver checks), and a later selection moves the class on both. The hydrate call, making the data and claiming the page: Solid 11.9 ms, Plasma 2.1 ms (**0.18×**). End to end it differs in kind. Solid's client is a synchronous script at the end of the body, so it hydrates by 33 ms and paints at 72 ms. Plasma's Wasm compile result arrives as a task, which the browser runs only after rendering the parsed page, so it hydrates at 62 ms and paints at 68 ms. Painted and hydrated comes to 68 ms for Plasma against 72 ms for Solid. Fetching the bytes early doesn't help: every async result waits for that render. Only Wasm inlined in the HTML would hydrate before the first paint.
- **Size**, brotli: the hydrating client is 1.2 KB of JS plus 25.0 KB of Wasm, against Solid's 22.8 KB bundle. `uses_async` took the Wasm from 34.7 KB (130 KB raw) to 25.0 KB (78.5 KB raw), because a sync-only app's build now leaves the async layer out. What's left is mostly compiler-made buffer copy and drop code (`__blood_buf_cow_*`, `__blood_drop_*`), `std.Map` (the list's key index) and the core.
- Not built yet (built since, in "Stage 5"): the DOM host's portals, spreads, dynamic components and event fields. There is no template compiler: templates and their hole paths are written by hand, in the shape Solid's compiler gives (built since, in "Stage 7").

## Stage 3: Solid's hackernews example (2026-12-27)

- Built (`bench/hackernews`): Solid's `hackernews-spa` example on Solid 2.0.4 (`solid/`), and the same app on Plasma (`plasma/`), both serving the same captures of the HN API. The feed, the story with 1,406 comments, and the user page have the same `<body>` as Solid's, once Solid's hydration keys and markers are taken out (`check.mjs`). For the client, the web host gained an `innerHTML` op (`Dom.html_begin`/`html_end`, writing straight into the frame's text), and the DOM import moved to its own package (`web/host`). The web host then builds and tests natively, and its tests run with the rest (62 of 62 native).
- **Server** (`measure.mjs`, each app in its own process pinned to one core, Node 24). One render in-process: feed 1,197 µs against 32 µs, story 24.6 ms against 0.59 ms, user 2,525 µs against 3 µs (Plasma 0.03×, 0.02×, 0.001×). Over HTTP with brotli, 8 keep-alive connections: feed 472 against 1,340 pages/s (**2.8×**), story 24 against 83 (**3.5×**, median 328 ms against 92 ms), user 142 against 2,601 (18×). Brotli q4 compression of the streamed page is most of Plasma's time over HTTP; the render is a sliver of it.
- **Why the render gap is so wide**: Solid's server does more than write the page. It serializes every resource the page read into the page, for its client to hydrate with (`$R`, seroval): the story's whole comment tree (the story page is 1,469 KB against 740 KB), and the user's whole record, its 15,000 `submitted` ids included, which the page never shows (123 KB against 1.1 KB). Plasma's client needs no data to hydrate, so its server sends none. Brotli q4 as sent: feed 5.7 KB against 3.4 KB, story 238 KB against 185 KB, user 47.1 KB against 0.5 KB.
- **Browser** (`browser.mjs`, headless Chrome, 30 warm loads per page with the apps alternating, 7 cold). Warm, hydrated: feed 28.1 ms against 18.6 ms (0.66×), story 306 ms against 218 ms (0.71×), user 23.0 ms against 12.3 ms (0.53×). First contentful paint: feed 32 against 28 ms, story 184 against 124 ms, user 28 against 20 ms. Cold, hydrated: 0.78×, 0.63×, 0.83×. Cold first paint is even on the feed and user page; on the story it was 208 ms against 256 ms over 7 samples, the one measure where Plasma came out behind. Client navigation, click to painted: to the story 262 ms against 184 ms (0.70×), to the feed 28.4 ms against 17.5 ms (0.62×). On Plasma, navigating to the story spends about 17 ms fetching and 26 ms in Wasm, including the `innerHTML` parse; the remaining ~165 ms is the browser's style, layout and paint of 1,406 comments, which costs the same for both apps' DOM.
- **(Superseded by "Stage 3 with data" below.) Hydration claims only what can change.** The page's views change only on navigation, and each is rendered whole, so Plasma claims two things: the nav's five links (the current one marked by a render effect over a signal) and the page's container. Everything else the server wrote stays as it is. That is why hydrating needs none of the page's data. On the story page Plasma is hydrated as soon as the body has parsed; Solid then walks and binds 1,406 comments.
- **Bundle**, brotli q11: Plasma's client is 1.5 KB of JS plus 31.6 KB of Wasm (33.1 KB), against Solid's 35.0 KB entry plus a 7.4 KB chunk loaded on navigation. The first build was 47.6 KB of Wasm. A reader for the API's JSON (`app/json.blood`, tested against `std.json` on every fixture) replaced the derived `std.json` decoders, which were 70 KB of the 160 KB of code; now it is 99 KB. Making the nav's signal a number rather than the path took the string drop code out of the runtime's value type. What is left: the views (inlined into `hn_loaded`), the core, the runtime's allocator and buffers, and UTF-8 validation of the fetched JSON (std has no unchecked conversion). The server's Wasm went from 139 KB to 76 KB with the same reader.
- The Wasm's compile starts first in the head. A script after a stylesheet waits for the stylesheet, which had put the Wasm's fetch behind the CSS.
- Measuring: the wasm size tool must take its names from the name section by function index (wabt's disassembly). An offset between imports and definitions put the wrong names on the biggest functions and pointed at the wrong code.
- Not built: pages for the other feeds (no captures; both apps render an empty feed). Solid's `Loading...` fallback does not show on navigation either: Solid keeps the old view until the data lands, as Plasma does (probed: the view goes from the old page to the new one with nothing between).

## Stage 3 with data: Transfusion (2026-12-27)

The first port of the hackernews client hydrated without data: it claimed only the nav and the page's container, since nothing on the pages changes but the view. That left Plasma doing less than Solid, whose pages are live after hydration: every component is bound, its data is in the client, and the query cache holds it. Now Plasma does the same work.

- **Transfusion** (`web/transfusion.blood`), Plasma's counterpart of seroval. The server writes what its render read into the page, keyed as Solid's `_$HY.r[key]`: `h.transfusion_begin(key)`, the value (`json_chars`, `json_u64`, ...), then `h.transfusion_end()`. That makes an inert `<script type="application/json" data-transfusion="key">`. In the browser, `transfusion()` (plasma-web.js) gathers the payloads into one JSON object (NUL-separated parts since "Transfusion against seroval"), `Transfusion.read` indexes it, and `take(key)` gives a `Json` reader at the value.
  - Seroval writes JavaScript that rebuilds JS objects. Plasma's components live in Wasm, so a payload is JSON that Wasm reads straight into the app's types: no JS objects are made, and nothing in the page runs.
  - Only `</script` and `<!` are escaped (`<\/script`, `\u003c!`), so HTML in the data is the same bytes as in the markup, and the reader takes it without unescaping.
  - Blood values are not shared, so there are no references to keep. Fields at their default are left out (a comment with no replies).
  - The payload is the app's typed record, so the user page sends its four fields and not the API's 15,000 `submitted` ids. Solid's query returns the API's whole object, and seroval sends it all.
- **The client** (`client/client.blood`) is the example's component tree, hydrated from that data.
  - The payload seeds a query cache with Solid's rules: 5 s fresh for a navigation, 3 minutes for back and forward, then a refetch. The old view stays until data lands; Solid's `Loading` does not show either.
  - Links preload on hover, focus or touch (`intentPreload`), and a click takes the fetch in flight.
  - The page's view is made again when the route's kind changes. Inside it, the feed's nav and stories, the story's header and comments, and the user are render effects over the shown data.
  - Every story and every comment is a row: its own owner, holding its nodes and releasing them when it goes, with a comment's replies under it.
  - Rows are keyed by the data they show, as Solid's `<For>` keys by reference.
  - A view or a region whose data changed is written as HTML by the server's own page code, then claimed, as hydration claims the server's markup (`html_end` resets the claim cursor). The DOM work is one `innerHTML` per region, and every component is built over it.
- **Checks** (`browser.mjs`). Hydration must write nothing, and Wasm must hold every `li.news-item`, `li.comment` and reply list. Navigation must match the server's views: to the story, to the feed, back, and from one feed to another inside the same view, which must stay the same node. Back to a page uses its own payload with no fetch. The rows of a view that goes are released. A hover preload is the fetch its click uses. `check.mjs` still finds the same `<body>` as Solid's on every page.
- **Server** (measured 2026-12-27, runner paused). One render in-process: feed 1,258 µs against 60 µs, story 26.8 ms against 1.49 ms (0.06×), user 2,504 µs against 3 µs. Over HTTP: feed 512 against 1,163 pages/s (2.3×), story 23 against 56 (2.4×, median 328 ms against 133 ms), user 138 against 2,383 (17×). The payload is what the render now costs: the story went from 0.59 ms to 2.13 ms when the data went in, and back down to 1.49 ms through three changes.
  - `json_chars` copies a string in whole and searches the copy 16 bytes at a time (`std.bytes.find_stop_nibble`, nibble classes for controls, `"`, `\`, `<`), rewriting only from the first byte that needs escaping. The byte loop it replaced was a third of the render.
  - The JSON keys carry the quotes of the strings next to them. Each small `push_str` is a call and a `memory.copy`, and V8's `memory.copy` has a fixed cost.
  - `Json.skip` reads past strings without making them, and `take` moves the gathered text into the reader when it is the last payload left.
- **Size.** Page, brotli q4 in one go: story 238.2 KB against 214.9 KB, feed 5.7 against 4.7, user 47.1 against 0.6.
  - As streamed, the story page is 247.3 KB against Solid's 238.2 (1.04×). The comment text is in the page twice, in the markup and in the payload, about 700 KB apart. Brotli q4 finds those matches only when it is told the size up front (222 KB); streaming, it is not told.
  - Solid's payload writes `<` as `\x3C`, so its copy of the text does not match its markup anyway. Both servers use the same encoder, so this stands.
  - Dropping the keys (positional arrays, which the typed reader could take) would save 1–3%, but it needs a second reader beside the API's, so it is not done.
- **Browser** (30 warm loads per page, apps alternating, 7 cold). Warm, hydrated: feed 27.2 ms against 19.3 ms (0.71×), story 315 ms against 230 ms (0.73×), user 23.2 ms against 13.4 ms (0.58×). First contentful paint: feed 32 against 28 ms, story 180 against 116 ms (0.64×), user 28 against 20 ms. Cold, hydrated: 0.79×, 0.73×, 0.77×. Cold first paint: 0.95×, 0.56× (264 ms against 148 ms; behind in the first port, over 7 samples), 0.94×. Navigation, click to painted: to the story 264 ms against 186 ms (0.70×), to the feed 28.3 against 18.4 ms (0.65×), the same as without data.
  - On the story page, Plasma's hydrate takes about 8 ms. That is 2.6 ms to encode the 626 KB payload to UTF-8 in JS and 5 ms in Wasm, which covers the UTF-8 check, indexing, reading the tree and claiming 1,406 comment rows, with JS walking the claims. It finishes within about 10 ms of the browser finishing parsing the 1.34 MB page, and that parse is the load.
- **Bundle**, brotli q11: 1.9 KB of JS plus 33.8 KB of Wasm (35.7 KB), against Solid's 35.0 KB entry plus its 7.4 KB navigation chunk. The client grew from 31.6 KB, gaining the cache, the component tree, preloading and the payload reader.
  - std's decimal formatter (`push_u64`/`push_i64` with `write_decimal`, 6 KB) gave way to a 20-line `plasma.web.push_u64`, which writes the digits last first, dividing by the constant 10, a multiply. The stage 2 server-rendering probe is the same speed with it, A/B. A first version divided by a power of ten for every digit, a real 64-bit divide, and was slower there. That covers the pages, the frame's numbers, the payload and `hn.api`, which no longer uses string interpolation.
  - What is left, largest first: `hn_hydrate` (the templates), the core's `recompute`, UTF-8 validation (std has no unchecked conversion), and the hash in `std.hot.box_new`.

## Streaming (2026-12-27)

Solid's server streams a `<Loading>` whose data is not ready: the shell with its fallback goes first, and the content follows in the same response when the data comes. On fixtures that answer at once nothing streams, so both servers now take a set time per read of the data (`HN_LATENCY`, the same for both: Solid's in its data source, Plasma's in `server.mjs`).

- **`web/stream.blood`**: a boundary's fallback, then its content with its Transfusion payload, in either of two forms. Out of order, as Solid streams: `<template id="pl-ID">` and `<!--pl-ID-->` around the fallback; later, the content in `<template id="ID">`, the payload, and `$pf(id)`, which swaps it in. In place, for a boundary with nothing after it but the page's closing tags: `<template id="pl-ID" data-place>`, the fallback, and the shell stops; later, `$pr(id)` takes out what followed the marker, the content and the rest of the page follow in order, then the payload, then `$pd(id)`. The marker stays until the content and data are in, and the client tells a pending page by it. The first boundary's script defines the three functions (500 bytes).
- **Why in place.** Out of order, the content parses into a template, off the page, so nothing of it shows until all of it has come; then the browser lays out the whole of it in one go, after the swap script and the hydration in it. In place, the browser parses into the page and paints the first screen while the rest comes, as it does an unstreamed page. On the story, both forms are done at about 320 ms; in place, the view shows 180 ms sooner.
  - Tried: the first screen in place and the rest of the comment list in a template where the rows go, swapped in by a script. Split at 8 KB, 30 KB or 100 KB into the list, it painted as in place (148 ms) and hydrated as in place (310–320 ms). The total parse and layout is the same either way, only its order changes, so this was not kept.
- **Client.** `hn_hydrate(..., pending)`: with the boundary's marker in the page, the route's entry is `Data.Pending` and the page's view claims nothing. `$pfh` calls `hn_fill` with the new payloads (`transfusion(root, seen)` gathers only those not gathered before). It caches the data, and if the pending entry is still the one shown, it hydrates the view over what the stream put in. A pending entry is never a cache hit. While a view streams in place, a link is left to the browser, since the parser is still writing into `.page`. Out of order, the client navigates at once, and `$pf` drops content whose fallback is gone.
- **Checks** (`browser.mjs`). Streamed in place and out of order, each page must end with the same header and `.page` as the unstreamed one, and Wasm must hold every row. That holds with the view coming before the client hydrates (hydration held back 800 ms, 1 ms latency) and after (1.5 s). A link clicked while the view streams must reach `/new`: by the client out of order, by the browser in place, with no template left. `check.mjs`, the native tests (71) and stage 2's checks pass.
- **Browser, data 100 ms away** (runner paused; medians of 10 warm loads, apps alternating; 3 cold).
  - Story, warm. Largest contentful paint (the view): Solid 344 ms, Plasma in place 144 ms (0.42×), out of order 324 ms. Hydrated: 392 ms, 319 ms (0.81×), 165 ms. First paint (the fallback): 40 against 36 ms.
  - Story, cold: largest paint 396 against 184 ms (0.46×), hydrated 457 against 382 ms (0.84×).
  - Feed: largest paint 128 against 120 ms, hydrated 117 against 106 ms (0.91×). User: 124 against 120 ms, 116 against 105 ms (0.91×).
  - Navigation, click to painted, the data fetched 100 ms away: to the story 430 against 306 ms (0.71×), to the feed 134 against 121 ms.
  - Sent, brotli: story 291.8 KB against 247.8 KB (0.85×). Streaming makes Solid's story page 54 KB larger: its payload comes after its markup and is no longer one block. Plasma's is the same size streamed or not.
- **Not streamed** (no latency; the same server path as before, and the A/B against the previous stage matches). Largest contentful paint is the first: feed 36 against 28 ms, story 172 against 92 ms (0.53×), user 36 against 24 ms. Hydrated: 0.69×, 0.69×, 0.53×. Cold, over 9: story first paint 208 against 188 ms (0.90×), and 216 against 188 ms on the previous stage's build in the same session, so the 0.56× recorded for it before was that session's conditions. Server render in-process: feed 46 µs, story 1.40 ms, user 3 µs.
- **Bundle**, brotli q11: 2.0 KB of JS plus 34.7 KB of Wasm (36.7 KB, from 35.7 KB): `hn_fill`, the pending state and the payload gathering.
- Not built: more than one boundary in a page (the writer and the scripts take any number, keyed by id; the hackernews pages have one), nested boundaries, and Solid's `<Reveal>` order across them (built since, in "Stage 7c").

## Transfusion against seroval (2026-12-27)

`bench/transfusion/measure.mjs` measures Transfusion against seroval 1.8.1 on the hackernews data, both given the same data: Transfusion's payload, which seroval gets parsed into JS objects. Seroval runs as Solid's server runs it (`crossSerializeStream`, Solid's plugins, disabled features and scope id, keyed into `_$HY.r`). Transfusion runs as the hackernews app runs it (`bench/transfusion/transfusion.blood` exports the app's writers and the client's read). Serializing is timed in Node on one core. Deserializing is timed in Node and in headless Chrome, a fresh page each time; each side's script is timed from just before it to just after it, plus the Wasm read for Transfusion. Both check their round trip first. Runner paused.

- **The reader, twice as fast** (A/B on the story, Wasm only: 2,065 µs to 1,099 µs; the feed 80 µs to 62 µs):
  - `Transfusion.read` no longer reads every payload as JSON to find where it ends. `transfusion()` gathers `key NUL value NUL ...`, and the index is a 64-byte search for NUL. No payload holds a NUL: JSON escapes it, and the HTML parser takes it out of a script's text.
  - A string's end is found with `std.text.find_byte_in` (64 bytes at a time): the first quote with no backslash before it in the run ends it. Strings of 16 bytes or fewer go byte by byte, since two vector calls cost more than the loop for a key. The runs between escapes are copied whole.
  - `key` tries the key after the last one matched first: a writer writes an object's keys in one order.
  - `int` keeps its index in a local and multiplies wrapping.
  - Tried, no change: comparing keys through a helper so the candidate is not copied (it was not), and `[u8]` indexing over `str` byte reads (0.65 ns a byte either way in Wasm).
- **ASCII payloads.** The story's text has 1,200 characters past ASCII in 614,000, and one is enough for the browser (and V8) to hold the whole text two bytes a character. `TextEncoder.encodeInto` then takes 0.7 ms, against 30 µs for one-byte text. `json_chars` now writes what is not ASCII as `\uXXXX` (pairs past U+FFFF): 1.8 KB more raw on the story. The cost is 8.4 KB as streamed (4.6 KB in one go), because the escapes split brotli's matches between the markup and the payload. The page as sent is 255.7 KB, against 247.3 KB before and Solid's 238.2 KB.
  - `withParts(x, parts, f)` (plasma-web.js) encodes the parts one after another into Wasm memory. A string joined first would be copied flat by V8 before encoding: 1.4 ms against 0.7 ms for two-byte text.
- **The hackernews client:** the story's hydrate call went from 7.8 ms to 5.2 ms (instantiation included), with 0.6 ms of encoding and 1.3 ms of reading in it. Server render: story 1.42 ms (the escapes add about 70 µs to writing the payload).
- **Results.**
  - Serialize, Node: feed 61.5 µs against 12.7 µs (0.21×), story 4,926 µs against 624 µs (0.13×), user 2.1 µs against 0.5 µs.
  - Payload as a script element: feed 8.0 KB against 8.4 KB, story 608.9 KB against 602.9 KB (brotli 198.8 against 193.1), user 144 B against 165 B (brotli 122 B both).
  - Deserialize, Chrome (medians of 15): feed 0.48 ms against 2.09 ms on a first visit and 0.34 ms on a return visit. Story 20.4 ms against 11.2 ms and 9.05 ms (0.44×). User 0.10 ms against 0.49 ms and 0.08 ms.
  - Deserialize, Node (a full collection before each batch): story 21.5 ms against 1.27 ms (0.06×).
- **What the browser numbers mean.**
  - Seroval sends code, compiled on every page. Transfusion's reader is the app's code: on a first visit Chrome compiles it on the first call, lazily and at its baseline tier, which takes 1.7 ms. That is most of the small pages' time. On a return visit it is cached compiled, which the page shows after warming the reader with 40 reads.
  - On the story, the HTML tokenizer's pass over the 600 KB inert script is about 7 ms of Transfusion's 9 ms; the read is 1.8 ms. Escaping the payload's 2,951 `<` as seroval does (`\x3C`) changes nothing measurable there.
  - Seroval's Node figure climbed run to run (13, 18, 24 ms) without a collection between batches: compiled scripts and garbage built up, which a page never sees. Hence the collection before each batch, on both sides.
- **Next:** the payload's bytes are what the browser spends on the story: about 7 ms of tokenizing, and the second copy of the comment text. A field the markup already holds (a comment's content) need not be sent at all; the client can take it from the node it claims. Done in the next section: the payload is 129 KB instead of 603 KB.

## What the markup holds (2026-12-27)

The story's payload sent each comment's content again, right after the markup that shows it: 474 KB of its 603 KB.

- **The server:** `hn.write_story_held` (now the generated `hn.Story.write_json_held`) leaves the field out of the story page's payload.
- **The client:** it takes the content from the comments' nodes instead (`innerHTML` of each `li.comment`'s text `div`, walked by the view's shape in the payload's order), NUL-separated through `withParts`. `hn_held` fills the story's cache entry with `hn.fill_held` and `plasma.web.Pieces` (web/transfusion.blood), checking one piece per comment.
- **When:** first tried in the hydrate call, which went from 5.2 ms to 10.2 ms. The cold `innerHTML` pass over 1,406 comments is 4–11 ms (median about 6.5; 2.9 ms warm), encoding 1.0 ms, Wasm about 1 ms. Hydration needs none of it: it claims rows by the tree's shape, and only showing the story again from the cache needs the text. So `client.js` gives it once the page is idle (`requestIdleCallback`), or before the first navigation (click or popstate) if that comes first. In streaming, it is given after `hn_fill`.
- **Kept safe:**
  - `State.held` names the entry (by generation) and is filled only while that entry is the one shown, so the DOM's comments are its own.
  - A count mismatch clears the entry's key, so it is never served from the cache again and the next visit fetches it.
  - In `hn_fill`, if the view was dropped (out of order, a link clicked first), a story's data is not cached, since no page holds its content.
- **Text:** `innerHTML` gives the browser's serialization (`&#x27;` comes back as `'`), so the same DOM but not the same bytes. Nothing compares content: the comments part is drawn again when the shown data's generation changes.
- **Checks** (browser.mjs):
  - `hn_held` answers 1 on the story, unstreamed and in all four streamed cases.
  - A browser with `requestIdleCallback` disabled must give the content at the first navigation, and going back must show the server's view with no fetch but the user's. Without the call before `go()`, that check fails: "given not ... at it" and a refetch of the story.
  - A native test: the held payload is under half the full one, filling restores the story exactly, and one piece short, one over, or none at all each fail.
- **Results.**
  - Story payload 603 → 129 KB (brotli 193.1 → 21.6 KB). Page as sent 255.7 → 205.3 KB against Solid's 238.2 (0.86×); raw 1,342.5 → 868.5 KB against 1,469.4.
  - Server render 1.42 → 0.97 ms. Hydrate call 5.2 → 3.6 ms, with the idle task 6.6 ms after.
  - Browser, unstreamed warm: story FCP 100 against 152 ms, hydrated 239 against 321 ms. Cold: hydrated 287 against 436 ms; FCP 224 against 220.
  - At 100 ms latency in place: LCP 144 against 328, hydrated 236 (was 319) against 374. Out of order: hydrated 145 (was 165), LCP 296. Cold in place: LCP 172 (was 184) against 396, hydrated 332 (was 382) against 452.
  - Side-by-side reference (bench/transfusion, Transfusion alone): serialize 334 µs, Chrome read 2.0 ms return and 2.6 ms first visit, against 9.0 ms and 10.9 ms for the full payload.
- **The `\uXXXX` escapes** cost 8.4 KB as streamed while the content was in the payload, because they split brotli's matches between the two copies. With one copy, they cost only their own bytes.

## Stage 5: the rest of the DOM host (2026-12-27)

What Solid's web runtime has beyond templates, lists and clicks, checked against Solid 2.0.4 on one page (`bench/web/features`, 27 steps with real input, the same on both).

- **Events.**
  - `Dom.event_with(name, fields)` declares what a handler gets: the handling node's `value`, its `checked`, the event's `key`. JS builds them into one NUL-separated string, and the app passes it into Wasm (`withStr`, now exported by plasma-web.js) and reads it with `plasma.web.Pieces` (`Held` renamed: it is the reader for any NUL-separated text from JS).
  - A handler answers flags, `PREVENT` and `STOP`. JS calls `preventDefault`, or stops the walk up.
  - `Dom.event_direct` puts a listener on each node, for events Solid does not delegate (`change`, `blur`, `submit`...). The listener is put on once per node and reads the node's handler when the event comes, so changing or removing a handler is only a property write (`Dom.unhandle` sets it to `NONE`).
  - The `EVENT` op now carries a direct flag and the field list. Every app was rebuilt.
- **Writes:**
  - `set_prop` (Solid's `prop:` and an input's `value`, set as a property);
  - `set_flag` (`checked`, `disabled`...);
  - `toggle_class` (a class object's keys);
  - `set_style` and `remove_style` (a style object's);
  - `call(slot, method)` (a ref's `focus()`; kept while hydrating, as a ref runs then too).
  - Each is dropped while hydrating, as Solid's `isHydrating` checks drop them.
- **Nodes without a template:**
  - `element(tag, ns)` (Dynamic's tag) and `text_node`; while hydrating, each claims the claim parent's next child (`CLAIM_NODE`), as Solid's `<Dynamic>` claims its element.
  - `find(selector)` gives a node from the document (a portal's mount).
- **Spreads** (`web/spread.blood`): `Prop` is a tagged prop (attribute, class, class toggle, style, property, flag, handler). `Dom.spread(slot, prev, next)` takes off what went and puts on what is new or changed, as Solid's `assign` does. Like Solid, when no style prop is left the `style` attribute goes whole, and so does `class`. The first check caught `style=""` left behind.
- **`Swap`** (`web/swap.blood`): `<Show>`, `<Switch>` and `<Dynamic>`. One thing is shown at a time, built for a key under its own owner, and disposed when the key changes. `Dom.place(parent, before, swap)` moves the DOM, as `reconcile` does for `List`.
- **Portals:** `Dom.portal(mount, host)` puts two empty text markers at the end of the mount, and the content goes in before the end one. Both markers carry `$$host`, the portal's place in the tree, and so does each node inserted before a node that has one. The delegated walk goes `node.$$host || node.parentNode`, so a click inside reaches its section's handler, as Solid's `_$host` walk does. `portal_close` removes the markers and everything between them (`REMOVE_RANGE`). Solid renders a portal on the client only, so while hydrating its content is made with claiming paused (`pause_claim`/`resume_claim`).
- **Checks.**
  - Unit tests (`web/host_tests.blood`, 6): a spread's ops and texts in every case, event layouts, the writes, what hydration drops or keeps, a portal's ops, and a `Swap` over a runtime whose cleanups log.
  - The feature page. A mutation check: with the link's handler not answering `PREVENT`, the hash differs.
  - Every existing check passes: the DOM lab, hydration, hackernews (`check.mjs`, `browser.mjs`) and 79 native tests.
  - The DOM lab after the dispatch and insert changes, with A/A copies (3×10 runs): 0.90× Solid's time (Plasma's copy 0.90×, Solid's 1.01×), against 0.88× before. A first run without the copies showed "update every 10th" at 1.10×; with them it is 0.96× (its copy 0.99×), so that was noise.
- Not built: a select's `value` picking among several options (`multiple`); namespaced attributes (`xlink:`); `<Portal useShadow>` (built since, in "Stage 7d"; Solid 2 has no `useShadow`). A node moved out of a portal into the main tree kept its `$$host` (fixed in "Stage 8").

### TodoMVC (`bench/web/todomvc`)

- **The app on both.** Solid's is written as a Solid 2 app is: a store, `<For>`, `<Show>`, a class object per row. Plasma's has a signal per todo field and a version signal for the list. Both render once per task, Solid 2 by itself, Plasma by `main.js` queueing `app_flush` as a microtask.
  - Each row writes only what changed of its `completed` and `editing` (and the checkbox's `checked`), as Solid's class object does. A new row writes none of them, since its template's state is already right.
- **The first check failed in Plasma: a trap, re-entering Wasm.** Saving an edit removes the edit input. Chrome fires `focusout` on the focused element as it goes, synchronously, inside the frame apply. The handler then called into the app while `app_flush` still held it.
  - Solid runs that handler at the same point; its `save` returns, as the todo is no longer being edited.
  - The host now takes such an event's fields at once and runs its handler in a microtask, after the call into Wasm returns, so Wasm is never re-entered (see `plasma-web.js`'s header). The check then passes all 20 steps.
  - A mutation check: with a row's `checked` never set, 5 steps differ.
- **Choosing the measure.**
  - **Speedometer's own async measure** waits for the next frame, so each step holds 0 to 17 ms of waiting for the vsync. With 4 samples, Plasma's add came out at 1.49×, which was noise.
  - **A trace,** as the DOM lab reads js-framework-benchmark's measure, slows the handlers, and not equally: Solid's complete step went from 8 to 30 ms of script, Plasma's from 3 to 12.
  - **The lab's measure:** from the step's start until the microtasks have run (both apps render there) and style and layout are forced. Paint is left out; for the same DOM it is the browser's.
- **Noise.** For a while after the page loads, a fresh browser runs one or another step up to 3× slower, in either app and even in pure script. The lab waits 1.5 s first. With that, Plasma's first add still varies: its handlers took 2.9 to 11.9 ms.
  - This is the first call of each Wasm function: V8 compiles each lazily and starts on baseline code. With eager optimized compilation (`--no-wasm-lazy-compilation --no-wasm-dynamic-tiering`, a diagnostic only), the first add was a steady 1.9 ms of handlers.
  - The lab reports the first round (cold, as Speedometer runs it) apart from rounds 2 to 4 (warm).
- **Measured** (100 items, medians of 20, a fresh browser each): all three steps take 0.59× Solid's time cold (26.0 against 44.0 ms) and 0.48× warm (9.9 against 20.5 ms).
  - Warm, per step: add 0.69×, complete 0.58×, delete 0.20×.
  - Delete: Solid's handlers find and splice each todo through the store's proxy, 6.2 ms for 100.
  - Add: style and layout take most of the step in both apps (about 2.5 ms of the 4.6 in Plasma, profiled). Plasma's own share is about 0.5 ms applying frames and 1 ms in Wasm.
- **Size.** `todomvc.wasm` is 110.9 KB (41.5 KB gzipped), against 66.2 KB (25.7 KB) for Solid's bundle.
  - In its code section (109.0 KB, 187 functions), the largest are the core's `recompute` (8.0 KB) and `apply_effect` (6.7 KB), `List.update` (6.6 KB) and the app's `app_event` (5.9 KB).
  - UTF-8 validation of the text JS sends (`from_utf8_lossy`, `validate_utf8_slow`) takes 6.3 KB, though TextEncoder's output is always valid.
  - Client Wasm size is its own piece of work, across all the apps.

## Stage 6: client size (2026-12-27)

What the client Wasm holds, from a build with `--symbols` (names only; the measured builds are the documented one). In TodoMVC's 109.0 KB of code (187 functions), by origin:

| Origin | Size |
|---|---|
| the core | 32.2 KB |
| std | 26.1 KB |
| the web host | 18.7 KB |
| the app | 21.2 KB |
| runtime, allocator and drops | 9.8 KB |

- **The core** holds nothing of the async layer in a sync app (`uses_async`). Its largest functions, `recompute` and `apply_effect`, are large because the app's `run` and `apply` are inlined into them.
- **`List`'s key index.** `List.update` matched keys with `std.Map<u64, u32>`, about 8.2 KB of Wasm (its hashing, `reindex`, `put_slow`, `map_init_first`). It now uses `KeyIndex` in `web/list.blood`: open addressing with linear probing, in a power-of-two table at least twice the keys, hashed by one multiply. Solid's `mapArray` uses a JS `Map`, which costs it nothing to ship.
  - A new test: 200 rounds of random edits, over random 64-bit keys and runs of consecutive ones. It checks each row's node, that kept keys keep their rows, and that exactly the keys that went were disposed. With a planted bug in the index (`get` never finds a key), it fails.
  - When the middle only gains rows (an append, a prepend), there is no old row to look up, so the index is skipped and the rows are built in place. Before, an append put each new key in the index for nothing. A second test covers appends, prepends and middle inserts.
- **Text from JS.** Client apps read what JS passes in with `plasma.web.from_js`, which is checked (`std.bytes.to_str`) but not repaired. `std.text.from_utf8_lossy`'s repair path is 2.6 KB that never runs: TextEncoder's output is always valid UTF-8. Servers and the seroval bench keep the lossy conversion; their numbers stay as measured.
- **Kept as is.**
  - **`std.hot`'s boxes,** which hold the app between calls, derive a type key with Blake3 on every access: 3.3 KB, called from every export. Even a module that only makes a box and bumps it has it. std has no other way to keep a value between exported calls (`--state-type` is for hot-reload dylibs).
  - **Out-of-line emitters** for the DOM writes (op, slot, text) took TodoMVC 1.4 KB smaller raw, but only 0.2 KB with brotli, and the DOM app 45 B larger. Brotli already folds the repeated inline code, so it was reverted; `set_text` stays inlined on the hot path.
  - **`--opt s` and `--opt z`** give 9 and 12% less brotli, at a speed cost. That would mean changing the one documented build for every app, so it was not taken.
- **Sizes, brotli q11 (Node's default; KB of 1,024 bytes, as the repo's scripts give them), before and after:**

| Client | Before | After |
|---|---|---|
| hydration page | 24.0 KB | 22.4 KB (plus 1.8 KB of JS, against Solid's 22.8 KB) |
| DOM lab | 27.6 KB | 26.1 KB |
| TodoMVC | 33.9 KB | 31.4 KB |
| features | 36.2 KB | 33.7 KB |
| hackernews | 35.5 KB | 34.3 KB |

- **Timed after the changes** (runner paused). The DOM lab with A/A copies (3×10 runs, click to paint): 0.91× Solid's time, with Plasma's copy at 0.91× and Solid's at 1.00×. The two stage 5 and 6 runs before gave 0.90× and 0.89×.
  - **Append.** In the run before the insert-only path, append came out at 1.14× (copy 1.09×); with it, 0.99× (copy 0.96×).
  - **Swap** went from 0.89× to 0.99× between those two runs, on a path the last change does not touch. `--metrics` puts Plasma's script time for a swap at 0.2 ms against Solid's 0.3 (layout 4.2 against 4.0 ms), so the difference is the browser's frame.
  - **Script time** is at or below Solid's on every operation: create 10k 52.2 against 56.4 ms, append 4.8 against 5.8.
- **TodoMVC** (medians of 20): 0.58× Solid's time cold (24.8 against 42.5 ms) and 0.49× warm (9.6 against 19.7 ms). The first add, cold, varies most between runs: 0.73× to 0.86×.

## Stage 7: a template compiler and generated serializers (2026-12-27)

Two kinds of code that every app wrote by hand are now written from one source.

**Templates** (`tools/tpl.mjs`). A `.tpl` file holds templates as HTML with named holes (`{title}`, `{n:u64}`, `class={cls?}`, `disabled={off:bool}`, `ref={input}`, `{...children}`). Each compiles into a Blood module with the client's template and hole paths, a struct of the holes' slots by name, and the server's writers. The server's markup and the client's claim come from one shape, so they can't drift apart.
- **Converted:** TodoMVC, the DOM lab, the features page and the server-rendering probe page (and so the hydration page). The DOM lab's generated page and row are the same template strings and paths it had by hand. The probe's server page is still Solid's, byte for byte, and its hydration page claims it with the same module.
- **The features page now has Solid's shapes.** It used to write `"Hello, " + name` into one text node. Now it has `Hello, {name}` as Solid does, and the same for `A {label}` and `inside {n}`.
- **Two claim cases had never come up.**
  - An empty text value writes no text node, so a claim's walk found the next node, or none, in its place. The host now makes an empty text node there when it claims.
  - Children between siblings need markers. They go between `<!--$-->` and `<!--/-->`, which are Solid's hydratable markers, and the claim's walk steps from one to the other. A new op, `CLAIM_AT` (`dom.claim_after`), starts a claim after the start marker.
- **Text separators** differ from Solid's. Solid's hydratable output puts every insert that is not an only child between two markers. Plasma puts one `<!>` between two text parts, and none next to an element, since a hole in Plasma is a node in the template that the walk finds, not an insert.
- **The check** (`bench/web/templates/check.mjs`): 12 cases over every shape, each written by the generated writers and claimed, against the same templates stamped fresh with the same values. The two must be the same before and after an update through both sides' slots. Taking out either claim fix fails it. The depth count in the region scan has no failing case, since a template's nested regions are always inside a child element.
- **The claim walk's cost.** A one-shot hydration runs mostly in the interpreter, where destructuring the template record (`const [a, b, c, d] = ...`) walks an iterator. Reading it by index keeps the hydrate call at main's time: 2.13 against 2.15 ms over four alternating runs each. With destructuring it was 2.2 against 2.0. A template without regions keeps the plain walk.
- **Not converted:** the hackernews app. It writes its pages with shared `Html` writers (`app/pages.blood`), with conditionals and nesting the format does not have, and its client claims bare shapes that name only the nodes Wasm holds.

**Serializers** (`tools/json.mjs`). seroval serializes any value it is given. Blood has no reflection at run time, so Transfusion's readers and writers are written from the types instead: each struct deriving `std.Json` in a file marked `// json: generate` gets `read_json`, `parse_json`, `take_json`, `write_json` and their `_list` forms. A field marked `// json: held` (what the page's markup holds) is left out by `write_json_held`.
- The writer copies each key with the punctuation around it, the quotes of neighbouring strings included. A field written only sometimes (held, an empty list, an `Option`) is a branch. When its arms end with different text pending, the next key goes into each arm. That is what the hand-written code did, and the generated code makes the same calls.
- **The hackernews app's** readers and writers are generated from `app/data.blood`. `app/json.blood` keeps only `fill_held`, which puts the comments' content back from the markup.
  - **Checked:** every page the server writes is the same bytes as main's, on six routes in each of the three stream modes (18 pages, 15 payloads, 2.75 MB). The data tests, the fixtures' round trips included, pass, and so do the hackernews checks.
  - **Code size.** Left to itself, LLVM kept a comment's reader out of line and copied the list loop into both of its callers. The list reader of a type that holds a list of itself is now `@inline(never)`, which gives back the hand-written pair's shape. A `null` list check in every list reader cost 234 bytes, because `j.null()` inlines a white-space skip. `Json.array()` now takes `null` as an empty list with the same single look at the next byte (`skip` calls it only after a `[`). The client's code is 196 bytes smaller than main's. After brotli it is 181 bytes larger, from the new function order: the hydration client, whose code differs from main's by one byte, comes out 93 bytes larger the same way.
  - **Speed** (`bench/transfusion`, runner paused, alternating with main's build): the story's serialize is 551–564 µs against main's 554–581, and its deserialize 1143–1157 against 1128–1150. Chrome's first-visit and return-visit reads are within the same noise.

**Timed after the changes** (runner paused). The template conversions touch every app's stamps, and the host's claim and stamp code changed.
- **The DOM lab with A/A copies** (click to paint, medians of 30): 0.89× Solid's time, with Plasma's copy at 0.89× and Solid's at 0.98× (stage 6: 0.91×). Script time is at or below Solid's on every operation (`--metrics`): create 1k 5.3 against 5.6 ms, create 10k 52.6 against 53.4.
- **TodoMVC** (medians of 20): 0.54× Solid's time cold (24.5 against 45.3 ms), and 0.48× warm (9.7 against 20.4 ms).
- **Hydration:** the hydrate call is 2.0 ms against Solid's 11.7 (0.17×).
- **Sizes**, brotli, against main's builds:

| Client | main | Stage 7 | Code (raw) |
|---|---|---|---|
| hydration page | 22.4 KB | 22.5 KB | −1 B |
| DOM lab | 26.1 KB | 25.5 KB | −2,053 B (its page template is a constant now, not built in a loop) |
| TodoMVC | 31.4 KB | 31.4 KB | +274 B |
| features | 33.7 KB | 33.9 KB | −51 B |
| hackernews | 34.3 KB | 34.5 KB | −196 B |

## Stage 7c: several boundaries, nested, and `<Reveal>` (2026-12-27)

A streamed page can now have several loading boundaries, nested ones, and Solid's `<Reveal>` groups over them.

- **`web/reveal.blood`**: Solid 2.0.4's server `Reveal` (`solid-js/dist/server.js`), kept in one value instead of closures. Groups are sequential, collapsed sequential, together or natural. A group inside a group is one member of it, with Solid's held-by-parent and collapsed-by-parent states, its frontier, its stash, and "minimally resolved", which is when a together or natural parent counts it. Registering a member says whether to write its fallback hidden. `resolved(id)` gives the steps: content to put in, together, and hidden fallbacks to show. Native tests check it against the sequences Solid's stream gives for the same groups.
  - Solid also sends `$dflj` for a fallback it never hid: after b, in a collapsed group of a and b, it sends `$dflj(["a"])`. That marker's template is empty, so nothing shows, and Reveal leaves the step out.
- **`web/stream.blood`**: `pending_collapsed_begin/end` writes the fallback in the marker's template. `fill_show` and `reveal_steps` put content in, and `$pl` shows a hidden fallback once, before its end marker. A boundary written inside another's content is marked with `StreamScripts.nested()`. From then on, the page defines `$pf` again with a wait: content whose place is still in a template waiting to be shown (`$pi`) is queued in `$pq`. The queue is retried after every `$pf`, as Solid's `$dfr` and `$dfd` do. Content whose place is gone for good is dropped, as before.
  - **Scripts only as needed.** A page with no nesting and no group gets main's `FILL` unchanged, and the hackernews pages are the same bytes as main's: 18 pages, six routes in each of the three stream modes, 2.75 MB. Its server's Wasm is the same size (90,417 bytes), since nothing of Reveal is left in it. Definitions: `FILL` 500 bytes (198 brotli), with `NEST` 937 (284), and with `FALLBACK` too 1,222 (355). Solid sends its ten functions on every streamed page: 1,611 bytes (592).
  - **Why `NEST` repeats `$pf`.** A wrapper around `FILL`'s `$pf` is 135 bytes shorter raw, but 54 bytes larger after brotli: brotli codes a copy of text already in the stream in a few bytes. Of the shapes tried (two queues or one, a loop or `.some` for `$pi`), one queue and `.some` over `getElementsByTagName` came out smallest with all three scripts.
- **The check** (`bench/web/stream/check.mjs`). It runs 14 pages: boundaries side by side, nested, each kind of group, groups in groups (collapsed by the parent, a natural group held, held through a held parent), a group inside a boundary's content, and one inside held content. Each is streamed by both servers to headless Chrome, with its data coming one piece at a time in every order (138 runs). What the page shows is compared after the shell and after each piece, and is the same on every run.
  - **Mutants.** Each of these fails the check:
    - together shown as natural;
    - no group order at all;
    - hidden fallbacks written visible;
    - hidden fallbacks never shown;
    - a child group not held through its parent;
    - a held natural group showing its content anyway;
    - a sequential group minimal only when its last member is;
    - no wait for a nested place;
    - no wait for a hidden fallback's place;
    - the queue never retried;
    - nesting never marked.

    Three of them passed until the check gained the pages that need them: a child group not held (`S(a,S(T(b,c),d))`), the held natural group (`S(a,N(b,c))`), and the fallback's wait (`S(a,b[SC(c,d)])`).
  - **Bytes** (each page's first order, from its `<main>` on): Solid 44.5 KiB (14.1 brotli), Plasma 18.2 KiB (5.5 brotli). Solid's include its hydration keys and its data (seroval's resolvers, 819 bytes in a three-boundary page), which this bench page of Plasma's does not send. Only the scripts' definitions above compare like for like.
- **Checked:** `blood check`; native tests 86 of 86 (five new); the hackernews checks, `check.mjs` and `browser.mjs` (unstreamed, and with 100 ms data latency).
- **Not built:** Reveal in the hackernews app, whose pages have one boundary. (The stylesheet wait and the client's `<Reveal>` are built since, in "Stage 7d".)

## Stage 7d: the rest of Solid's host and streaming (2026-12-27)

- **Selects and namespaced attributes** (`web/dom.blood`, `web/js/plasma-web.js`), as Solid 2.0.4's `writeSelectValue`, `setAttribute` and `setAttributeNS`:
  - `set_prop(slot, "value", v)` on a select, and `set_select_values(slot, values)` for `multiple`. A value whose options are not all there is kept and tried again in a microtask and whenever options go in, until it has found them all. A list also stops waiting at the user's first change.
  - `multiple` set on a select the first time selects every option its markup marks selected. A single select had kept only the last.
  - `set_attr_ns` and `remove_attr_ns` (`NS_XLINK`, `NS_XML`).
  - The features check grew to 38 steps, with the selects compared by their selected options and attributes by namespace. Five mutants fail it. A sixth, a value that keeps waiting after it has found all its options, has nothing to show: trying it again changes nothing.
  - Solid's compiler puts a template's props in one effect, and sets a select's value again on every run of it, unless the run is a held one. Clicking another button in the same section selects the value's options again. The Plasma app mirrors the compiled code, so it does the same.
  - Cost on the host's paths: one compare of the name in `ATTR`, `DEL_ATTR` and `PROP`, and one flag check in `INSERTS` (`selects`, set by the first select value). The DOM lab's click to paint is 0.89× Solid's afterwards (runner paused, medians of 30), as in Stage 7.
- **`<Portal useShadow>`:** Solid 2.0.4's `Portal` has no `useShadow` (it mounts into `mount` or `document.body`), so there is nothing to match.
- **Stylesheets in streamed content.** Solid gates a fragment on the stylesheets registered inside its boundary (`useHead` or a route's assets), but only those registered once its data is in: one registered while the shell renders goes in the head. `h.fill_styles(hrefs)` writes their links after the content. Solid then counts their loads in a script (`$dfs`, `$dfc`). Plasma needs no script: the parser runs a script after a pending stylesheet's link only once the stylesheet has loaded, and that holds the swap and every later swap, as Solid's are held.
  - A first version counted loads as Solid does, and a mutant that took the counting out still passed: the browser had already waited. The links-only version streams 0.75 KiB less over the bench's pages (brotli).
  - The listener for the loads had to be on `document`: an element's `load` event leaves the window out of its path.
  - The check gained four pages with stylesheets (`a*,b`, `T(a*,b)`, `S(a,b*[c])`, `a*[b*]`), whose stylesheets the harness holds until their turn among the data: 18 pages, 198 orders, the same on both. Writing no links fails 28 runs. An outer boundary that waits only for its own stylesheet, not that of a boundary written whole inside it, fails 3.
  - Solid's bench pages now render the whole document (`<html>`, its head, `<HydrationScript />`), so that Solid has a head to put stylesheets in.
- **The client's `<Reveal>`** (`plasma/core.blood`): `rt.reveal(order, collapsed) { ... }`, Solid's `createRevealOrder`. The group owns each slot until it shows content, and forces on it its fallback or, in a collapsed tail, nothing. Its slots are the loading boundaries made under it, unless another boundary comes first, and the groups made in it. A boundary finds its group through its owners, and only when the page has groups. Nodes' flag bits are all taken, so groups are kept in a table by owner.
  - **Checked** on 138 programs, the stream's 14 pages without stylesheets in every order of their data. `plasma/reveal_tests.blood` holds what Solid's `@solidjs/signals` showed after each answer, and Plasma must show the same. Four mutants fail it. A fifth, a boundary never leaving its group after it has shown, has nothing to show: a boundary that has shown counts as ready.
- **Checked:** native tests 100 of 100 (14 new); the DOM lab, TodoMVC, features, templates, hydration, SSR, stream and hackernews checks; the hackernews pages are the same bytes as main's.

## Stage 8: the rest of the runtime's boundaries (2026-12-27)

- **`<Loading on>`** is `rt.arm(b)`, as Solid's `arm` in `boundaries.js`. Call it from a computation over what `on` reads, made outside the boundary. For the rest of the flush, anything under the boundary that is pending (now, or from an earlier flush) takes it back to its fallback until the content is ready. If nothing is, the content stays. A boundary that has not shown its content yet is left alone.
  - **What it took besides `arm`**, each needed for Solid's results:
    - A boundary that shows its content passes a new wait on to the boundary above, as Solid's do (`catcher`). A re-armed outer boundary takes a wait from inside a shown inner one, and `unwait` finds the wait where it went.
    - A flight's readers are marked pending without a re-run (`notify_pending`). The boundary that catches them now hears of it, so a boundary re-armed in the same flush as the flight sees it.
    - A transaction's pending memo no longer holds the flush through a reader behind a fallback (`tx_blocked`). Pending render effects were already treated this way.
  - **Checked** on 13 programs (`plasma/loading_on_tests.blood`, from `bench/oracle/loading-on.mjs`): `on` over the data's source or another, nested boundaries with and without their own `on`, and waits from earlier flushes. Every state matches Solid's. Seven mutants fail it.
- **Effects behind a fallback**, as Solid's `heldRun`: a queued run under a boundary whose fallback shows is held, since its content is not on screen, and goes in once the content shows, with the latest value. Render updates go in with the frame that puts the content in; user effects follow them, queued where the release comes. This holds a user effect's first run under a loading boundary on its first load too. Solid puts an error boundary's fallback in a round after the error, so a run made in the flush the error comes in still goes in; Plasma holds error runs from the next flush on.
  - **One difference:** in that flush, Solid puts the fallback in after the flush's user effects, and Plasma puts it in with the render updates, before them. A test pins both rows.
  - **Checked** on 6 programs (`plasma/error_hold_tests.blood`, from `bench/oracle/error-hold.mjs`): an error boundary with effects under it, one over the errored memo, one outside it, one over the boundary's reader, and a loading boundary on its first load. Every flush's applies match Solid's, in order. Seven mutants fail it.
  - **Cost:** while no fallback is made (`fb_live`), the flush's effects take the old path. While one is, each queued run walks its owners.
- **Fixed:** a node moved out of a portal into the main tree kept its portal's host, so its delegated events still went on to the portal's place.
- **Checked:** native tests 119 of 119 (19 new); the oracle 1933 of 2000, as before; the DOM lab, TodoMVC, features, templates, stream, hydration, SSR and hackernews checks. The async transition workload times the same as main's (178 to 181 µs, runner paused).
- Solid's probes for the client's Reveal (`bench/oracle/reveal.mjs`), `on` and held effects are in `bench/oracle`, to regenerate the tests' tables from.

## Stage 8b: `isPending` and `latest` (2026-12-27)

- **`rt.pending(id)` and `rt.latest(id)`** are Solid's `isPending` and `latest` (`core/verdict.js`), tracked. A computation that reads either is a *verdict reader*, kept in a side table by node and generation, grown on first use. Solid's rules, each probed:
  - **It shows ahead of a held update.** Served a held node, it gets the committed value; served a question in flight, its last answer. It joins no transaction and holds no flush. A value only its creation has is the staged one.
  - **At the seam of a flush that is held,** the verdict readers that are ready commit on their own, and their effects go in ahead of the frame. A probe (it read `pending`) is redone after the seam instead, so it sees the flush as held: `pending` is true. So is a `latest` reader of a value this flush staged (a write, not an answer): its value is provisional.
  - **A new question's readers re-run,** where other readers are only marked pending, since their answer flips.
  - **At a landing,** probes over a held change re-run (their answer flips back), and `latest` readers do not: they show the value already. A first value is no change: a memo made in a held flush is loading, so its probes say false.
  - **What reads a verdict reader's value** is one too, of the same kind (a memo over `pending(d)`, a memo chain under `latest`).
- **Two fixes to the async core**, both needed for Solid's results and neither changing any other check:
  - A render effect made in a flush applies its first run with the value it computed, as Solid's does. Before, it applied the empty value it had committed, and the seam applied it again.
  - A first value staged in a flush has no committed value until it commits. Before, `pending` read a memo made in a held flush as pending.
- **Checked** on 13 programs (`plasma/verdict_tests.blood`, from `bench/oracle/verdict.mjs`): probes and `latest` over an async memo, a held signal, a memo over one, a memo chain, a memo over the probe, a user effect, readers made in a held flush, superseded and out-of-order answers. Every flush's applies match Solid's, in order. Fourteen mutants of these rules and fixes all fail it.
- **Cost:** with no verdict reader the core checks one length at each read that goes slow, in the flight and landing loops and at the seam. The async transition workload takes 181 to 185 µs against main's 178 to 180 (runner paused), about 2%. Builds without each check one at a time land in the same range, so no one check accounts for it: it is code size.
- **Where `store:page1k`'s time goes** (the row closest to Solid's, 0.83×): building its 1,000 input rows takes Plasma 107 µs of its 114, and V8 66 µs of Solid's 138. The reconcile is 7 µs for Plasma and about 72 µs for Solid. In Blood's Wasm a row of two fields costs about 55 ns and a `"row ${i}"` label about 40 ns, the same with `std.text.push_u64`. That is the compiler's and allocator's, not the runtime's.
- **Checked:** native tests 132 of 132 (13 new); the oracle 1933 of 2000, as before; the DOM lab, TodoMVC, features, templates, stream, hydration, SSR and hackernews checks.

## Stage 9: optimistic stores, and actions over async (2026-12-27)

- **An action's writes take a round of their own** (Solid's lane). `action_set` on a signal stages the write and holds it with the action's transaction; at the next flush its readers re-run in a round before any other write, in that transaction. An async memo over it asks there, so the action lands only once that is answered, and its guesses go when it does. The readers its landing re-runs take the next round, still ahead of the writes that waited, though the landing's own writes go in with them. `rt.action_refresh(a, id)` asks an async memo again as part of an action, and `rt.refresh(id)` is Solid's `refresh` outside one.
- **Optimistic stores**:
  - `optimistic_store(data)` and `optimistic_projection(kind, data)` are Solid's `createOptimisticStore` over data and over a function.
  - An action guesses with `action_store_set`, `action_store_push` and `action_store_remove`. A leaf's guess is an optimistic signal. A list's guess keeps a copy of what the list held beneath it, by position.
  - A projection's writes go beneath a guess: its reconcile of a guessed list replaces that copy, and the list's readers re-run and still see the guess. Any other write to an optimistic store is dropped, as Solid's goes as soon as it comes.
  - When the action lands, a list holds what it held beneath, by position, and its length's readers hear first. Runs the transaction made of its readers are void, so they re-run. A leaf is its own value again, and its readers re-run whatever it is.
- **What lies beneath a guess at a memo** (`bench/oracle/opt-beneath.mjs`):
  - A guess at a node that a transaction holds joins the action to that transaction.
  - The first change beneath a guess re-runs the readers, which show the guess again, but only if every reader is a render effect. A memo or a user effect among them holds them in the action's lane until it ends. Later changes tell no one.
  - When the guess ends, the memo shows the latest value it derived beneath it. It was re-derived before, and that re-derive read a held transaction's values and joined it, where Solid shows the value. Its readers re-run if what they see changes, or, if they joined the lane, whatever it ends as, and so do readers of memos below them. They don't re-run if the memo derived that value in the action's own transaction, since they re-ran over it there.
  - A memo the guess covers commits beneath the guess, not over it.
- **Across transactions** (the gate rows of `bench/oracle/action-async.mjs`):
  - An effect that re-runs outside the transaction holding it is served that transaction's values as committed. It now leaves the hold and applies at once, as Solid's does, and re-runs when the hold lands. Before, its run joined the hold, so a plain write's readers waited for an unrelated async memo.
  - A run replaces the stale reads of the run before it. Before, an effect that had since re-run inside the transaction re-ran again at its landing.
  - A stale reader keeps its parked place among the hold's runs, and its re-run supplies the value. Solid's run stays in its transition's queue, so the order of applies is Solid's.
  - An answer equal to the value the memo had re-runs nothing. Readers the question only marked pending are pending no more (`bench/oracle/equal-answer.mjs`).
- **A bug fixed:** under async, a version signal (a list's shape) never told its readers. `stage_write` checked equality before the always-notify flag.
- **Checked** against Solid 2.0.4, every flush's applies in order:
  - 36 action programs (`plasma/action_async_tests.blood`, from `bench/oracle/action-async.mjs`): some, all, chain, user and gate, with actions that guess or don't, wait twice or refresh, plain writes before, during and in the same tick, and answers before and after.
  - 25 optimistic store programs (`plasma/opt_store_tests.blood`, from `bench/oracle/opt-store.mjs`): plain, derived and list stores, and a list a projection writes.
  - 40 beneath programs (`plasma/optimistic_tests.blood`, from `bench/oracle/opt-beneath.mjs`), over four reader shapes.
  - The oracle: 1942 of 2000, up from 1933. Nine programs pass that failed before, and none fails that passed.
  - Native tests 234 of 234. The DOM lab, TodoMVC (20 steps), features (38), templates (12), stream (18 scenarios, 198 orders), hydration and SSR checks pass. The hackernews pages are the same bytes as main's, and its `check.mjs` and `browser.mjs` pass. All of this, and the oracle's 1942 (the same failing programs), held again after the work on speed below.
  - 38 mutants of the new rules and fixes. All fail but one: clearing a verdict reader's parked run when it goes ahead, which no probe can tell apart from its re-run.
- **Cost, before the work on speed below:** the same as main over the 30 workloads (A/B, 9 rounds, 0.998 geomean), apart from three. `optimistic:churn` (1,000 render effects over one optimistic memo) was 1.18× at first. Marking every reader of a guess as shown filled the verdict table, and once that table is in use, every read takes the slower verdict path. A guess's readers are now marked only when something could hold them: a flight, a staged write, or a transaction holding nodes (`could_hold_any`). Then only the readers a hold could reach are marked (`could_hold`). That left churn at 1.04×, `async:transition` 1.03× and `kairo:mux` 1.06×.
  - `kairo:mux` reads no async at all. Neither of its two costs is runtime work. LLVM now inlines the standard library's slice compare into the app's derived `Eq` for its list value, vectorized. That makes the function too large for V8 to inline, and the vectorized form is slower on a 100-entry list. The memo's own list also grows by `realloc` that moves it more often, which is heap layout. With V8's Wasm inlining off, mux is 1.02×.
  - Churn's and transition's runs are the same in number as main's, one by one, so their costs were the size of the hot functions. `settle_run` grew by about 30% of its Wasm, mostly because LLVM inlined `stage` into it in some instances and not others.

### Stage 9: faster reads and queueing

Plasma against main, the same 30 workloads (Wasm A/B, 7 rounds, the runner paused): **0.936 geomean**. `updateSignals:update1to1` 0.755×, `kairo:deep` 0.762×, `triangle` 0.779×, `broad` 0.782×, `avoidable` 0.822×, `update1to1000` 0.832×, `kairo:diamond` 0.844×, `create0to1` 0.891×, `store:dbmon` 0.899×, `kairo:mux` 0.922×, `async:transition` 0.944×, `store:update10k` 0.949×, `optimistic:churn` 0.958×. Slower: `kairo:unstable` 1.07×, `store:create10k` 1.06×, `store:treeReverse` and `shuffle1k` 1.04×, `kairo:repeated` 1.04×.

- **A computation queued is no longer a call.** `push_bucket` had stayed out of line, called once for every computation `heap_insert` queues. It is inlined now, with the growing of the bucket list in a cold function (`grow_buckets`). Alone: 0.979 geomean. Sync propagation went 7–8% faster, and churn, mux and transition came back to main's time.
- **`stage` is inlined everywhere.** LLVM had inlined it in some instances of `settle_run` and not others. Pinned out of line, churn was 1.08×. Pinned inline, transition went from 1.03× to 1.01×.
- **`insert_subs` is inlined at the sync core's two hot sites:** a memo whose value changed (in `recompute`), and a signal written (`commit_writes`). Every other site keeps the call.
- **Most reads touch only their link, in place.** A running computation mostly reads a node that has nothing to update. It mostly reads it in the order its last run did, so the link it needs is the next one in line. `prepare_read` is inlined at every read site and checks both. If they hold, the read sets that link's version and moves the tail, and nothing more. Anything else calls `prepare_read_slow`. That call is told whether only the link is left to do, so a miss does not repeat the node's checks. That is a repeated read, a link that changed, or a first run.
  - **The read path inlined at each site must stay small.** In a version that made a second call at each site on a miss, LLVM stopped inlining the bench app's `run` (15 read sites) into `recompute`, and its sync workloads lost a third of the gain. Passing a flag to the one slow call keeps a single call per site. The app's `run` inlines into `recompute` only while its read sites fit, so an app with many more could lose that.
  - **A miss still costs the inlined check first.** `kairo:repeated` reads one node many times, and `kairo:unstable` changes what it reads on each run. Without the flag, they were 1.14× and 1.23×; with it, 1.04× and 1.07×. A first run always misses: creating a store and reading each field once is 1.06×.
- **What did not help:**
  - Forcing `tx_blocked` inline.
  - Moving the beneath and held branches of `settle_run` into cold functions (within noise either way).
  - Comparing a guessed list's items in place instead of through `Data`'s derived `Eq`: mux was unchanged, so that was not the cause of its cost.
- **Not the runtime's:**
  - `store:page1k` (0.84× Solid's time) spends 67% of its time making its input: 1,000 rows, each label formatted with `"row ${i}"`. Blood's integer to text (`std.text.push_u64`) alone is 27%. The reconcile is 29%.
  - The creation workloads are the node allocator and the free path: a 56-byte record and two columns, with no calls on the path that reuses a row. Creating and disposing a signal takes 21 ns, against Solid's 49 ns to create one.
- **Size:**
  - The shipped apps grow by 0.4–0.8 KB with brotli: the DOM lab +798 B, TodoMVC +672 B, the hackernews client +533 B, features +419 B. Hydration's is 350 B smaller. The server-rendering, streaming, templates, Transfusion and hackernews server builds are the same bytes.
  - The bench's Wasm, which holds every workload's app and five async ones, went from 481 KB on main to 669 KB. Stage 9's own code is 118 KB of that, mostly the store landing every async instance carries, stores or not. The inlining above is 70 KB: the queueing, `insert_subs` and the read path, at every site in every instance.
- **The DOM lab** (`lab.mjs --metrics`, script time, medians of 10, each build twice): the same within noise, since its time is in the DOM. Create 10k takes 52.6 and 53.0 ms on main and 53.1 and 52.2 ms on this build; create 1k varies more between two runs of one build (6.3 against 5.8 ms) than between builds. `--check` passes on both.


- Blood stores only capture-free functions and has no trait objects, so computations are app values (an enum) run through `plasma.App<V, S>` (`run`, `apply`, `clean`). One value type `V` per runtime; the app's state `S` is where effects and cleanups write.
- A running computation is moved out of the arena while it runs and put back, so computations need not be `Copy`.
- An effect applies after every run of its compute (Solid's effects use `equals: false`); memos compare with `Eq`, or never with `memo_never_equal`.
- Wasm exports keep a workload's state in a `std.hot` box; `bench_setup` returns its handle and JS passes it back.
- Blood traps: a binding kept in a local is a copy, deep for a `Vec` (`let xs = if d is .Tree(items) { items } ...` copied every record a key compare looked at: `store:manyLists` 1.6×); a binding used inside its own `if`/`match` arm is a view, so keep it there; no type aliases; `std.Default.default<V>()` must name its trait when `V` has several bounds; containers moved with `std.mem.replace`/`take` need `std.Storable`.

## js-framework-benchmark (2026-12-27)

- **Built** (`bench/jfb`): js-framework-benchmark's own harness at a pinned commit (b1b9f73), fetched sparsely into `bench/jfb/upstream` (git-ignored) by `run.mjs`. Plasma's entry (`frameworks/keyed/plasma`) follows upstream's Wasm entries: its built page is checked in under `bundled-dist` (`customURL`), and `build.mjs` builds it from `bench/web/dom/plasma`, byte for byte the DOM lab's Wasm. Solid 2 is upstream's `solid-next` with its packages pinned to 2.0.4 (`@solidjs/signals` by an override); Solid 1 and vanillajs are upstream's, unchanged.
- **Setup snags.** Upstream's root lockfile needs `--legacy-peer-deps` (its lint tools' eslint peers conflict). Its `retired/` folder and `.claude` are symbolic links, and the bench package's source is all of `bench/`, so Blood's walk stopped on them; the sparse checkout leaves them out.
- **Results** (headless Chrome 159, three full runs of the harness, 15 runs per CPU benchmark in each; the median of the three runs' medians): weighted geometric mean 1.05 against Solid 2.0.4's 1.11 (0.95×), Solid 1 1.10, vanillajs 1.01. Plasma is ahead of Solid 2 or within 1% on all nine: fastest of the four at partial update (42.5 ms), level with vanillajs at remove row (41.0 against 40.8), 11.2 ms at select against vanillajs's 10.5, and clear rows 30.3 ms against Solid 2's 30.1.
- **The first single run's clear rows did not repeat.** It had Plasma's clear at 45.9 ms (1.48× Solid 2), which looked like the weak point; the next two runs gave 30.3 and 28.9 ms. Chasing it first: under a CDP profile with the harness's 4× slowdown, Plasma's clear handler took 24–26 ms, the same as vanillajs (27.7) and Solid 2 (30.6), with under 1 ms in Wasm; the rest is `textContent = ""` in the web host's frame. In the harness's trace of the slowest click (49.5 ms), 133 of 140 profile samples were in that frame function, against 50 in a fast click, and no GC fell inside it: Chrome's row removal, not Plasma. Solid 1's clear was slow in the same run (45.1, then 35.0 and 32.3), and Solid 2's remove row was 85.2 ms in it (then 46.4 and 40.8). So `run.mjs` now runs the harness several times (`--runs N`, three for a bare `node run.mjs`), archives each run in `results/run-N`, runs again whatever a run is missing, and the table takes the median over the runs.
- **Memory** (before the next section's change). The harness reads `performance.measureUserAgentSpecificMemory()`, which leaves out Wasm linear memory. `run.mjs memory` reads the page's `WebAssembly.Memory` after the same steps over CDP (`Runtime.queryObjects`): 1.125 MB at load, 2.625 MB after 1,000 rows, and the same after five create/clear rounds. With it, Plasma is 1.78, 4.49 and 3.36 MB against Solid 2's 0.74, 2.90 and 1.18.
- **Size and first paint** (before the next section's change): 29.0 KB compressed against 20.3 KB, first paint 212 ms against 132 ms: nothing shows until the module has compiled and the app has rendered.
- **A harness failure:** in the first full run, append rows to a large table failed on all four entries at its second run (`IO.read: Read failed` reading the trace). Run again alone (`node run.mjs bench --benchmark 08_`), it passed on all four. The second and third runs had no failures.

## js-framework-benchmark memory: a list reserves its rows (2026-12-28)

- **Where the Wasm memory went.** A walk of the heap in the page (`__blood_wasm_alloc`'s blocks run from the heap base to the bump pointer, each with a 16-byte header: size, used bit, magic), after the memory benchmarks' steps. At load, 18 pages: 1 MB of stack below the data (wasm-ld `-z stack-size=1048576`, `--stack-first`; Blood's Wasm `ld_flags` allow only `--allow-undefined`, `--export-memory` and `-L`, so it stays), a 64 KB block from std's runtime arena, and 8 KB of the app. After 1,000 rows, 42 pages: the heap was 1,613 KB, of which 1,199 KB in use and 414 KB free in holes.
- **The holes were the node arrays' doublings.** A row is 5 nodes (its owner, two signals, two render effects), so 5,003 nodes; `nodes` (56 B), `values` (32 B: a `str` is 24 B on wasm32) and `kinds` (20 B) had doubled to 8,192 entries (448 + 256 + 160 KB), and each doubling moved them, leaving the arrays before it free. `realloc` grows in place only into a free next block or at the top of the heap, and a doubled array never fits the holes its own past leaves, so they stay.
- **The change.** `Runtime.reserve(nodes, links)` makes room for that many more than the free lists hold, in one step (`free_nodes` now counts the node free list; links use `stats.live_links`). `List.update`, on a batch of new rows (a first fill, an insertion, the general path's new keys), builds the first, counts the nodes and edges it made, and reserves for the rest. `Vec.reserve` grows to the larger of twice the capacity and what is asked, so a first batch lands exactly: 5,003 nodes and 2,002 links for 1,000 rows. The two signals a row's data makes come earlier, by `push`, and still double to 2,048; those holes are mostly filled again by the frame's buffers.
- **Result.** After 1,000 rows the heap is 955 KB (861 in use, 94 free), 32 pages: Wasm memory 2.625 to 1.94 MB, the same after five create/clear rounds. In the harness (Plasma's entry three times again; the other entries' runs of the day before kept): run memory 4.49 to 3.80 MB against Solid 2's 2.90 (1.55× to 1.31×), after five rounds 3.32 to 2.67 against 1.18 (2.83× to 2.28×). The rows' heap is now about what Solid 2's run memory adds over vanillajs's; most of what is left of the gap is the stack. Ten thousand rows still double (to 65,536 nodes), since the signals' pushes have grown the arrays past half of what the list asks first.
- **Cost.** About 1 KB of compressed Wasm in every app with a list (the keyed app 26.3 to 27.3 KB; hydration 22.2 to 23.1, TodoMVC 32.0 to 33.1, features 36.2 to 37.3; hackernews unchanged), mostly the four `Vec.reserve` instantiations and std's regrow path: the jfb page 29.0 to 30.0 KB compressed (1.43× to 1.48×). Leaving the links out saved only 110 bytes. The core's 30 workloads are unchanged (A/B against main, 7 rounds, 1.027 with a few outliers; those again at 15 rounds, 0.997).
- **Tried and left.** Exact growth through `with_capacity` and `append_move`: `append_move` into an empty vector takes over the other's buffer, capacity and all, so nothing changed; element-by-element moves would cost more code for the 10,000-row case only, which no memory benchmark measures. Applying a frame's ops in pieces would bound the op buffer (128 KB at 1,000 rows, 1.28 MB at 10,000), but the DOM's code would need the host import, which it is kept apart from so that it builds and tests on any target.
- **Timings.** Plasma's second measurement is within 5% of its first on eight of nine, and 12% faster at select, which this does not touch: day-to-day drift on this machine. Weighted geometric mean 1.04 against Solid 2's 1.12 (0.93×).
- **First paint is mostly the harness's compression.** Its server, with compression on, runs `zlib.brotliCompressSync` (quality 11) on each response as it sends it: 130 ms for Plasma's 89 KB module, 69 ms for Solid 2's 59 KB script, 7 ms for Plasma's loader. That is most of the 65 ms between them (197 against 132). Loaded cold in a fresh Chrome without compression (`performance` entries and a wrapped `instantiateStreaming`), Plasma's first paint is 80 ms against Solid 2's 64: the loader arrives at 36 ms, the module at 44, compiling and instantiating it takes 7 ms, `app_start` 4, and the paint waits for the frame after. So this row follows the module's bytes.
- **Smaller lists.** `List.update` made rows in three places (a first fill, insertions, the general path's new keys), and each inlined the owner, the row's build and the scope; one non-inlined `build_one` now does it for all three. Compressed Wasm: the keyed app 27.3 to 27.2 KB, TodoMVC 33.1 to 32.7, features 37.3 to 37.2 (hydration unchanged). The jfb page is 29.9 KB compressed (1.47×), first paint 189 ms (1.43×; size and first paint measured three times again, the rest kept).
- **What is left of the size is not all Plasma's.** The largest pieces of the keyed app's 88.6 KB are `List.update` with what it inlines (about 10 KB), the event export with the flush (8.8), `app_start` (5.1), `Dom.reconcile` (4.7) and `recompute` (4.5). `std.hot`'s boxes, which keep the app between exports, bring a 3.4 KB hash (`std.hash.mix_rows_scalar`) that tags the box's type at run time; Blood has no module-level state to keep the app in instead.

## The Wasm stack: how much is used, and a smaller one opt in (2026-12-28)

- **Not downloaded.** js-framework-benchmark's module (88,608 B) has a 3-byte memory section asking for 17 pages and one 2,976-byte data segment at 1,048,576, its stack pointer starting there (`--stack-first`). The 1 MB below is zeros the browser makes at instantiation, so it costs nothing in bytes sent or in first paint; it counts only where memory is read as `memory.buffer.byteLength`, as `run.mjs` reads it.
- **How much is written.** Linear memory starts as zeros and the stack grows down from 1 MB, so the lowest nonzero byte below the data is a high-water mark (read over CDP after each step; a frame that wrote only zeros would hide below it, so it is a floor). The jfb app: 7.5 KB, from load through 10,000 rows, update, swap, select and remove. Hackernews server, after reading the fixtures and rendering all three pages: 6.4 KB. Hackernews client, hydrated: feed 8.3 KB, user 7.9, the story (1,406 comments, replies 14 deep) 12.4; navigating from the feed to the story, 10.0.
- **Opt in.** Blood's Wasm `ld_flags` cannot change the stack, but it links with the `wasm-ld` that `BLOOD_WASM_LD` names. Its arguments are `--rsp-quoting=posix @<objects>.rsp -o <out> --gc-sections --stack-first -z stack-size=1048576 --no-entry --export-if-defined=__wasm_call_ctors --export-memory --lto-O3 -O3 --strip-all --mllvm=-mattr=… --allow-undefined` (the response file holds only the objects). `tools/wasm-ld-stack` replaces the `stack-size` with `PLASMA_WASM_STACK` (appends it if there is none), and refuses without `--stack-first`, a size that is not a multiple of 16, or one under 16 KB. The documented builds and the benchmarks keep 1 MB.
- **At 128 KB.** All eleven modules the docs build (the core, SSR, the DOM app, hydration, features, TodoMVC, templates, streaming, Transfusion, the Hackernews server and client) build, and every check passes on them: the core's 30 checksums against Solid's, the SSR page byte for byte, the DOM lab, hydration, features (38 steps), TodoMVC (20), templates (12 cases), streaming, Transfusion, and Hackernews's bodies and browser checks. Initial memory 17 to 3 pages; the jfb app 18 to 4 pages when ready and 31 to 17 after 1,000 rows (0.875 MB less at every step). Subtracting that from the harness's figures: run memory 2.92 MB against Solid 2's 2.90 (1.01×), ready 0.90 (1.22×), five create/clear rounds 1.80 (1.53×).
- **Running out.** A frame below address 0 wraps the stack pointer to the top of the address space, and the next store traps (`RuntimeError: memory access out of bounds`), so it cannot write over the data. Plasma's JSON reader stops at 64 levels of nesting (`web/transfusion.blood`), which is 31 levels of Hackernews replies, so real input fails there, cleanly, at any stack size. With the limit raised in a scratch worktree, a single chain of replies decoded and rendered on the server: at 128 KB, 300 levels and a trap at 400 (330 to 440 B of stack a level); at 1 MB, 2,000 levels and a trap at 3,000.

## Splitting a module, opt in (2026-12-28)

- **Blood has no splitter.** `blood build` makes one module per entry (`--emit exe|dylib|cdylib|staticlib|ir`), its guides say nothing of splitting, and the binary names neither `wasm-split` nor Binaryen. `--emit dylib` for wasm32 builds a 72-byte empty module with its own memory and no `dylink.0`, so there is no Wasm dynamic linking either.
- **Binaryen's `wasm-split` works on Blood's output** (version 134, from its release, in a scratch directory): `--instrument`, then the page's `__write_profile`, then `--split --profile`, with Blood's features enabled (simd, bulk memory, mutable globals, sign-ext, nontrapping float-to-int). The main module imports one placeholder per moved function (namespace `placeholder.deferred`, named by its table slot) and exports its memory, table, stack pointer and what the second calls; the second imports all of that (namespace `primary`) and has an element segment that puts its functions over the placeholders' slots.
- **The hackernews client, split by the feed:** 82 of 221 functions run while the feed loads and hydrates (and while it is idle after, `hn_held`). Main 72,126 B (24.8 KB brotli q11), second 39,922 B (13.8 KB), against 115,471 B (36.0 KB): the feed loads 0.69× the bytes; the two are 2.6 KB more than the one. That is more than the 6 KB of the client's code that is one page's own, because the split also moves what runs only after load: navigation, preloading, fetching and reading new data. Splitting by the feed and the user page gives the same split: the user page runs nothing the feed does not.
- **`tools/split.mjs`** does those steps for a page served by the app's own server: it answers the page's module request with the instrumented build (DevTools `Fetch`), keeps the instance with `__write_profile` however the page makes it, grows memory by 1 MB for the profile, merges the pages' profiles, and splits. Its main module is byte for byte the one the manual steps made. `wasm-split` refuses a profile of another build (its checksum), so the split has to run after every build.
- **`splitModule` (plasma-web.js)** gives the main module a `Proxy` for each placeholder namespace; a placeholder instantiates the second module (from a compiled `WebAssembly.Module`; it cannot compile one mid-call) and calls through the table, once, since the second module's elements replace the placeholders. Tested on a scratch copy of the hackernews client that loads through it (waiting for `prefetch()` before hydrating a page other than the feed, before a click or a popstate when it is not `ready`, and skipping a preload until then): the same page as the unsplit client after every step of landing on each page, navigating between them, a click before the second module had compiled, and going back; no exceptions. An unsplit module through it ran the same and never asked for the second URL.
- **Not done:** load-time measurement, and any build, test or benchmark using it (opt in, as asked). The features check and the DOM lab pass with the new `plasma-web.js`.

## Headless browsers that outlived their runs (2026-12-28)

- **What was left.** Three headless Chromes from runs a day earlier were still running (33 processes), and `/tmp` held 189 `plasma-lab-*` profiles, 3.4 GB. `bench/web/cdp.mjs` removed a profile only in `close()`. The templates and stream checks never call it (they kill their browsers on the way out), a run that failed before it left its profile, and a run killed by a signal or a timeout left its browser running too: Chrome is not told when the process that started it dies.
- **The fix.** Each browser holds a DevTools pipe to the run (`--remote-debugging-pipe`, fds 3 and 4, otherwise unused) and quits when the pipe closes, so it exits with the run even when the run is killed outright (tested: without the pipe a browser outlives a `SIGKILL`ed parent, with it it does not). Each runs in its own process group, and its profile is removed once the whole group is gone, however the browser exits: its network service can still write `Network Persistent State` and a cache index for a few ms after the main process, and a profile removed in that window came back as an 8 KB stub (about 80 of the 189; the old `close()` left one in about 70 launches, the new none in 144). On `SIGINT`, `SIGTERM`, `SIGHUP` or an exit with browsers open, the run kills their groups and removes their profiles, then ends as it would have. `tools/split.mjs` does the same for its browsers and its folder.
- **Checked.** Every browser script (the DOM lab, features, TodoMVC, templates, streaming, hydration, Transfusion, Hackernews) passes and leaves no profile and no process; a stream check stopped by `SIGTERM`, `SIGINT` or `SIGHUP` leaves neither, and stopped by `SIGKILL`, no process and one profile (nothing can run then). A launch and close takes about 30 ms longer (the wait for the group), which no measurement includes. `tools/split.mjs` still makes the same two modules byte for byte.

## js-framework-benchmark: a fourth run (2026-12-28)

- **What ran.** One more full run of the harness on all four entries, with Plasma's page as checked in (`run.mjs build` rebuilt the loader with only its minified names changed, so the checked-in one was served), the CI runner paused. Archived as `results/run-4`; the figures are now the median of four runs.
- **Rerun.** For four minutes the whole machine slowed (nothing in Linux's journal; WSL2 shares the CPU with Windows): replace all rows came out at 165–190 ms on vanillajs, Solid 1 and Plasma and 97 on Solid 2 (about 80 in the other runs), and Plasma's partial update, which ran next, at 151 ms with 5.8 ms of its own script (about 43 in the other runs). Both benchmarks were run again on all four entries straight away, and `run-4` holds the second measurement. Against the range of the first three runs, the rest of the run is within 4.2%, except select row, slower on Plasma (12.2 ms against 9.9–10.2) and on Solid 2 (15.5 against 12.3–13.6), each with a wide interval in this run (±2.1 and ±5.9 ms), and vanillajs's clear, faster (24.9 against 26.9–28.2). The four-run median keeps select at 10.1 ms for Plasma.
- **Result.** Weighted geometric mean 1.03 against Solid 2's 1.10 (0.94×; it was 1.04 against 1.12 over three runs), Solid 1 1.09, vanillajs 1.01. Plasma is now ahead of Solid 2 on all nine, by 1–3% on create, replace, append and clear. Memory and size are unchanged (Wasm memory 1.125, 1.94, 1.94 MB again); first paint 193 ms against 130 (1.48×).
- **Screenshot.** `docs/jfb-results.png` is the harness's own results app (`webdriver-ts-results`, built from the run with `createResultJS`) for the fourth run, cropped to its three tables in headless Chrome. The app's header names Chrome 158, its own fixed label; the runs used 159. The README shows it under the key benchmarks, and `bench/jfb/README.md` in its results.

## Islands (2026-12-28)

- **What.** Solid's `<NoHydration>` page with `<Hydration>` islands: the server's markup, with parts that hydrate each on their own, and a client that has only those parts' code.
  - On the server, `web/islands.blood` writes an island's wrapper and its props payload.
  - On the client, it reads the payloads, and `Dom.island(n)` (dom.blood) finds an island's root and claims its children.
  - `plasma-web.js` and the `Dom` and `Html` structs are unchanged: an island's root is found with the existing `FIND` op.
- **The benchmarks are unaffected.** Every module the docs build (11 Wasm modules), the Hackernews client's script and js-framework-benchmark's `main.js` are byte for byte main's (sha256, built before and after). `Dom.island` and `Dom.set_text_i64` are new functions that nothing else calls, so full LTO leaves them out. Every check passes.
- **A trap in Solid.** A spread inside `<Hydration id="i0">` throws the keys out of step:
  - On the server, `<Comp {...props} />` takes a hydration key (`i01`).
  - On the client, `hydrate(() => <Comp {...props} />, root, { renderId: "i0" })` does not (`i00`).
  - The client then finds no node to claim. It makes detached copies and binds their handlers, so the island never responds, with no error and no DOM write.
  - `createComponent(Comp, props)` on both sides keeps the keys in step.
- **Size.** The first build was 108.4 KB (34.2 KB brotli). Two changes took it to 103.0 KB (32.1 KB):
  - `Dom.island` writes its selector straight into the frame's text, where it used a `std.text.Builder` before.
  - The example writes numbers with Plasma's `push_u64` and `push_i64` (`Dom.set_text_i64` is new) instead of string interpolation, which brings in std's formatter.
  - What it has beyond the hydration page's client: about 10 KB of code for the JSON reader, `Transfusion` and `validate_utf8_slow` (which `from_js` brings), and the picker's `List`, as in every app with a keyed list.
- **Result** (runner paused, two runs of 20 fresh loads each).
  - Hydrating the three islands: 0.9 ms against Solid's 1.6 to 1.7 ms (0.53 to 0.56×).
  - First contentful paint: 32 to 36 ms against 40 to 44 ms (0.80 to 0.82×). Solid's script runs before the first paint; Plasma's Wasm compiles while the page parses, and hydrates after it.
  - Client, brotli: 2.8 KB of JS and 32.1 KB of Wasm, against Solid's 23.1 KB.

## Deploying to Cloudflare (2026-12-28)

- **What.** A Plasma app's server runs in a Cloudflare Worker, and its client's files are the Worker's static assets.
  - `web/js/plasma-server.js` is the server's JS half. It instantiates a server module, passes bytes in, collects the parts its page writer sends out, and streams them. It uses no Node APIs.
  - `bench/hackernews/plasma/cloudflare` is the hackernews example as a Worker: `server.mjs`'s routes, the same Wasm and the same fixtures.
  - Nothing that a benchmark runs changed. `server.mjs` keeps its own copy of the plumbing.
- **What a Worker needs.**
  - It cannot compile Wasm from bytes at run time, so it imports the module, which wrangler compiles at deploy.
  - Data is imported as bytes (`.bin` files are `Data` modules).
  - `.wasm` assets are served as `application/wasm`, which `compileStreaming` needs, and a `_headers` file gives them `server.mjs`'s `Cache-Control`.
- **CPU.** The Free plan allows 10 ms of CPU per request. Decoding the fixtures takes 9 to 18 ms (in Node, the same V8), more than that on its own.
  - The setup is now in the Worker's global scope, which has its own 1 s startup limit. `instantiateServer` is synchronous for this.
  - A request then pays only its render: the story page in 0.78 ms warm, 1.6 ms the first time in an isolate.
- **Checked locally,** in workerd with wrangler 4.177.0 (`check.mjs`). It runs wrangler dev unstreamed, streamed in place and streamed out of order:
  - Seven pages, 404s included, are the same bytes as `server.mjs`'s `render` and `fill`.
  - A streamed page's first bytes come before its 300 ms of latency and its last after.
  - The API and the assets are the right bytes with the right types.
  - In headless Chrome, three pages hydrate without a DOM write or an error, and a click navigates on the client with data from the Worker.
  - With a byte added to one page and a streamed page sent before its data, it fails on both.
  - Each wrangler runs in its own process group, which is stopped and waited for, so nothing is left running.
- **Size.** 833 KiB to upload, 280 KiB gzipped (`wrangler deploy --dry-run`), against a 3 MB limit on Free. Most of it is the story's fixture.
- **Not done:** a deploy. It needs a Cloudflare account (`wrangler login`), so nothing was measured on Cloudflare itself.

## The website (2026-12-28)

- **What.** `site/`: one page about Plasma, written by Plasma's server module for each request, on Node or a Cloudflare Worker, in the look of Blood's site.
  - Its three islands are the demos: a reactive graph whose nodes count their runs, keyed cells with an inspector that decodes each frame as it is applied, and a counter.
  - The rest is the server's: the charts, drawn from the repo's figures with a table for each; SVG drawings in dither; code samples highlighted on the server; CSS-only tabs, tooltips and an x-ray that outlines the islands.
- **The benchmarks are unaffected.** The site is three new workspace members, and nothing outside `site/` changed but the member list. Every module the docs build (15 Wasm modules), the Hackernews client's script and js-framework-benchmark's `main.js` are byte for byte what they were (sha256).
- **The graph checks Solid's rules live.** `check.mjs` presses each button and reads the run counts.
  - `b + 2` changes sum but not its parity, so parity reruns and its effect does not.
  - `a + 1, b − 1` is two writes and one flush: sum runs once and comes out the same, so nothing after it runs.
  - With a flush planted between the two writes, the check fails on four counts.
- **The page's size in its footer.** Writing the page twice per request to state its own size cost double. `createSite` writes it once at startup to measure it instead, which also compiles the render's code before the first request. A request's render went from 10 ms the first time (cold code, two passes) to 0.6 ms.
- **Phones.** The charts' tooltips are hidden until hover, but placed absolutely and unwrapped, so they widened the page to 485 px on a 390 px phone, and the browser zoomed out to fit. They now wrap within their row. On phones, the wide drawings and the graph get a minimum width and scroll sideways at a size that reads.
- **Hydration.** 1.6 to 2.0 ms on a return visit, of which 1.2 to 1.6 ms is the host applying the frame: four templates parsed, one of them the graph's SVG, and nine nodes claimed. The inspector costs about 0.5 ms more, and is timed apart. A first visit takes 5 to 9 ms, as Chrome compiles the client on its first call.
- **Size.** The client is 3.5 KB of JS and 34.3 KB of Wasm (brotli). The server module is 121.9 KB: 85.8 KB of code, 41 KB of it `write_page` with its writes inlined, and 38.5 KB of the page's text. The Worker uploads 125 KiB, 37 KiB gzipped.
- **Not done:** a deploy. It needs the Cloudflare account's `wrangler login`.

## Server components (2026-12-28)

- **What.** Solid 2's server components (frames): a server function answers markup, and the client morphs its frame toward each new answer, with slots its own components fill.
  - `web/frames.blood` writes a frame and its slot occurrences on the server, and gives a Wasm client an occurrence's place (`SlotRange`, `Dom.slot_claim`, `slot_insert`, `slot_release`; `plasma.web.slot_range` in web/host, the host's second import, `web_range`).
  - `web/js/plasma-frames.js` is the browser's half: the morph, the slot occurrences' bookkeeping, and the content a swap took out, kept to put back. It is a module of its own, so other apps load none of it.
  - `bench/hackernews/plasma/sc` is Solid's `examples/hackernews` (every screen a server component) on Plasma, against Solid's own (`solid-sc`).
- **The morph is checked** (`bench/web/frames/check.mjs`, in Chrome):
  - 13 cases: text and attributes on the same nodes, position, `_key`, another tag, a details' `open`, `data-preserve` and a frame inside, slot occurrences kept, moved and grafted, swaps, going back, content with occurrences not kept, the Wasm side's range, and svg.
  - 1,000 random trees morphed by Plasma's and by Solid's own `morph`, both ending as the new markup; 1,000 with slot occurrences, each kept one keeping its nodes.
  - A Wasm client (`plasma/client.blood`) with a counter in each occurrence: claimed with no DOM write, kept through a reorder and a move with its count, mounted into a new occurrence, disposed when its occurrence goes. With the claim broken on purpose (every counter stamped), it fails, from the claim on.
- **The benchmarks are unaffected.** Every module the docs build (15 Wasm modules), the Hackernews client's script and js-framework-benchmark's `main.js` are byte for byte main's (sha256, built before and after). No module imports `web_range`: wasm-ld imports only what a module calls.
- **Solid's baseline** is its example at `@solidjs/web@2.0.4`, with the SPA twin's data source. That source has no `import "server-only"` here: `@solidjs/vite-plugin` 3.0.1 (the latest) loads a server component's imports in the client build to find their stylesheets, and the marker fails the build. The client build still leaves the module out.
- **Result** (runner paused; see [Benchmarks](docs/benchmarks.md#server-components)).
  - The story's answer renders in 0.45 ms against 15.9 ms (0.03×). The story page renders in 0.46 ms; Solid's took 17.8 to 35.1 ms over four runs.
  - The client is 3.0 KB of script against Solid's 45.4 KB, plus 3.8 KB at its first navigation.
  - Going back to the story takes 179 ms against 273 ms, with no request. A thread the reader collapsed stays collapsed; Solid's asks again and opens it.
  - Navigating to the story with nothing cached takes 197 ms against 238 ms; with the answer in the HTTP cache, 211 ms against 218 ms. Most of it is Chrome laying out 1,406 comments.
- **First paint of a big page.** With the client's script `defer`red, Chrome parsed the story's whole 740 KB before the stylesheet came, and painted nothing until it had laid all of it out: 224 ms in a new profile, against Solid's 160. A parser-blocking script after the stylesheet makes the parser wait for it, and Chrome then paints the first screen as it parses the rest. The client's script is now that script, at 160 ms against Solid's 148; the parse ends 50 ms later for it.
  - Inlining the stylesheet instead helps only warm loads (cold 212 ms). An inline script after it does as well as the external one.
  - The SPA twin's head puts its inline script before the stylesheet, so its Wasm's fetch starts first, and has the same race: its story's cold first paint is 224 ms against Solid's 220 (docs/benchmarks.md). Moving a script after the stylesheet should help it too, and is left for its own change, with its numbers measured again.
- **Tried and dropped.** Keeping a swapped-out screen in the document under `content-visibility: hidden`, so its rendering is kept, made showing it again about 30% faster (176 ms against 245, under load). The browser still lays out the 1,406 comments again, and the frame's DOM would no longer be the server's markup, so the kept content stays out of the document.
- **Not done:** Solid's single-flight mutations and form actions (its `todos-server` example), and an answer that streams its boundaries in parts.

## A smaller module (2026-12-28)

- **Where the bytes were.** js-framework-benchmark's keyed app was 88,608 bytes of Wasm (27,832 brotli q11). By function, and by what calls what:
  - `std.hot`'s `box_new`, `box_take` and `box_put`, which keep the app between the host's calls, work out the box's type tag with BLAKE3 on every call: `std.hash.mix_rows_scalar`, 3.4 KB, and a hash for each event.
  - Each export held the code to drop the app, reached only from a trap: Blood drops a function's owned arguments when it traps.
  - The frame's writers put their op words one `Vec.push` at a time, and each push inlined its own check and growth: 103 runs of pushes in `web/dom.blood`, inlined into much of an app.
  - `List.update`'s loops that build rows each inlined three pushes.
- **What changed.**
  - `plasma.keep`, `plasma.take` and `plasma.put` (`plasma/keep.blood`) keep the app in the box std.hot makes with a key: a `const` of the app's (`std.hot.box_key<App>()`), so the tag is worked out when the module is built. A handle that isn't a live box of the key's type, or one already taken, still traps (checked with a bad handle and a call from inside a call, as on main). Every app here uses them, and [docs/api.md](docs/api.md#an-app-between-calls) shows how.
  - When the box can't be made, `keep` traps and hands the value on to a call that never comes, rather than dropping it. No module has code to drop its app now: about 3.7 KB raw in the keyed app.
  - The frame's writers go through five out-of-line helpers, `Dom.word` to `Dom.words5`: the 103 runs of pushes are 44 calls.
  - `List.update`'s two loops that build rows push a row's key, id and node through one out-of-line `push_row`. The loops that copy rows keep their pushes inlined: through the call, swap was 8% slower and append 7.5%. Its copy of the last frame's nodes is `append_copy`.
- **Sizes**, every module built with the one documented build (bytes):

| Module | Before | After | Brotli before | Brotli after |
|---|---:|---:|---:|---:|
| js-framework-benchmark's keyed app (`plasma_dom`) | 88,608 | 77,153 | 27,832 | 25,212 (−2,620) |
| TodoMVC (`todomvc`) | 108,756 | 94,851 | 33,463 | 30,561 (−2,902) |
| Transfusion (`transfusion`) | 76,372 | 58,181 | 22,013 | 19,547 (−2,466) |
| Islands client (`islands_client`) | 105,511 | 94,114 | 32,846 | 30,467 (−2,379) |
| Features page (`features`) | 130,953 | 118,346 | 38,077 | 35,725 (−2,352) |
| Reactive core workloads (`plasma_bench`) | 669,658 | 655,643 | 111,612 | 109,394 (−2,218) |
| Hackernews client (`hn_client`) | 115,471 | 105,835 | 35,985 | 33,788 (−2,197) |
| Templates (`templates`) | 48,623 | 42,101 | 15,582 | 13,786 (−1,796) |
| Hackernews server components, server (`hn_sc_server`) | 70,376 | 63,317 | 21,858 | 20,169 (−1,689) |
| Hydration page (`plasma_hydrate`) | 73,579 | 66,183 | 23,690 | 22,089 (−1,601) |
| Hackernews server (`hn_server`) | 90,417 | 84,587 | 25,348 | 24,007 (−1,341) |
| Streaming (`stream`) | 77,196 | 72,525 | 22,397 | 21,128 (−1,269) |
| Server render page (`plasma_ssr`) | 35,670 | 30,689 | 11,260 | 10,040 (−1,220) |

  The islands server is unchanged; the frames client is 60,030 bytes against 71,730, and the site's client 33.4 KB brotli against 34.3. Built with the async layer (`uses_async() -> true`), the keyed app is 176,702 bytes against 187,218.
- **js-framework-benchmark,** Plasma's memory, size and first paint run again four times, the runner paused: the page is 82.2 KB against 93.4 (27.3 KB compressed against 29.9, 1.34× Solid 2's), and first paint 177 ms against 193 (1.36×). The harness's server compresses the module at quality 11 in 108 ms, against 127. Memory is unchanged (Wasm memory 1.125 and 1.94 MB). The results are in `results/run-1` to `run-4`, beside the durations of those runs.
- **Time in Wasm** (the keyed app's operations, the builds alternating in fresh instances, the frame not applied, a quiet machine):
  - Against main, before the change to lists: select row 22% faster and remove row 27%, with no hash on each event; create 1,000 rows 3.8% slower and 10,000 2.7%; geometric mean 0.958.
  - The change to lists against the build before it: swap 3.5% faster and append 3.8%, from `append_copy`; geometric mean 0.991.
- **Checks.** Every check passes as on main: the apps' checks in Chrome (the DOM lab, TodoMVC, features, templates, streaming, islands, frames, hydration, hackernews, its server components), `blood test` (243 passed, 7 refused by the VM, as before), and the site's checks on Node and on a local Worker.
- **Tried and dropped.**
  - `wasm-opt -O3` after the build: 0.5 KB less brotli. Compressed relocations: 0.34 KB. Merging identical functions: nothing.
  - `-Oz`: 2.9 KB less, and slower. The build stays the one documented full-LTO build.
  - Moving `Runtime.set`, `insert_subs_here`, `push_bucket` or `Dom.put` out of line: 0.1 to 0.3 KB less each, and slower.
- **What is left,** largest first: `List.update` with what it inlines (8.6 KB), the event export with the flush (8.3), `Runtime.recompute` (4.5), `Dom.reconcile` (4.5) and `app_start` (4.5). Then std's string growth (2.4) and `dispose_node` (2.2).

## js-framework-benchmark beside the popular frameworks (2026-12-29)

- **Entries.** `run.mjs` now runs seven: vanillajs, Plasma, Solid 2.0.4, and upstream's `svelte`, `vue`, `angular-cf` and `react-hooks`, unchanged. Solid 1 is out. The four new ones, with Solid, are among the most popular front-end frameworks by GitHub stars and npm downloads.
- **What ran.** Three full runs, the CI runner paused and no other heavy work running. The first run also had Solid 1, Preact and Qwik in it, whose results were not kept. The four runs before these moved to `results/earlier`, so the sections above that name `results/run-1` to `run-4` mean those.
- **Result.** Weighted geometric mean 1.06 against Solid 2's 1.10 (0.96×), Svelte 1.14, Vue 1.25, Angular 1.42, React 1.46, vanillajs 1.01. The four-run figure was 1.03 against 1.10 (0.94×), but Plasma had been measured on a different day from the others in three of those runs. The factors are also against a new fastest at remove row, Angular's 36.8 ms, which raises every other entry's mean a little.
- **Noise.** Create rows in the second run was slow on vanillajs, Solid 2, Vue and Svelte (121, 145, 112 and 92 ms), and Plasma's swap rows in the first (64.6 ms). Neither repeated, and the median of three leaves both out.
- **Screenshot.** `docs/jfb-results.png` is the harness's own results app again. Each result file given to it is the one from the run with the middle median of the three, so the app shows the same figures as `results.md`.
