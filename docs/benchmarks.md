# Benchmarks

[Back to the README](../README.md)

Every figure here is Plasma against Solid 2.0.4, on the same machine and in the same engine: Node 24.22.0 or headless Chrome, on an i7-8700K under WSL2, with nothing else running. All were measured on 2026-12-27, unless a section gives another date. Lower ratios are better for Plasma.

- [The reactive core](#the-reactive-core): 30 workloads against `@solidjs/signals`
- [js-framework-benchmark](#js-framework-benchmark): its own harness, with Plasma beside Solid 2, Svelte, Vue, Angular, React and vanillajs
- [The Wasm stack](#the-wasm-stack): reserved at load, how much the apps use, and a smaller one opt in
- [The web host](#the-web-host): server rendering, hydration, the DOM lab, TodoMVC
- [Solid's hackernews example](#solids-hackernews-example): server, page size, browser, client size
- [Server components](#server-components): Solid's server-components hackernews example
- [Streaming](#streaming): the hackernews story with its data 100 ms away
- [Transfusion against seroval](#transfusion-against-seroval): serializing and deserializing the same data

## The reactive core

**Plasma takes 0.136× Solid's time**, the geometric mean over all 30 workloads. Every checksum matches Solid's.

```sh
blood build bench.plasma.root --emit cdylib --target wasm32-unknown-unknown --lto full -o bench/out/plasma_bench.wasm
cd bench/js && npm ci && node driver.mjs ../out/plasma_bench.wasm
```

How it is measured:

- Plasma runs against `@solidjs/signals` 2.0.4 in the same V8.
- Each workload runs in a fresh process for each runtime: 300 ms of warm-up, then the median of 15 samples of 60 ms.
- Each figure is the median of three runs of `driver.mjs`. The ratio column is the median of the three runs' ratios.
- Plasma's operations run inside Wasm, one call per batch, as an app's code would.
- The build is the one above for every workload (full LTO, so the app's computations inline across the package boundary), with no per-app tuning.

| Workload | Solid 2.0.4 | Plasma | Plasma / Solid |
|---|---:|---:|---:|
| `createSignals` | 486 µs | 215 µs | 0.45× |
| `createComputations:create0to1` | 1.77 ms | 364 µs | 0.21× |
| `createComputations:create1to1` | 2.99 ms | 911 µs | 0.31× |
| `createRenderEffects:create1to1` | 3.32 ms | 1.09 ms | 0.33× |
| `createOwners` | 621 µs | 293 µs | 0.47× |
| `createDispose:memoTree` | 2.81 ms | 805 µs | 0.29× |
| `updateSignals:update1to1` | 3.08 ms | 427 µs | 0.14× |
| `updateSignals:update1to1000` | 90.6 µs | 12.7 µs | 0.14× |
| `propagation:diamond` | 35.0 µs | 5.3 µs | 0.15× |
| `propagation:avoidable` | 33.3 µs | 5.7 µs | 0.17× |
| `kairo:deep` | 957 µs | 96.4 µs | 0.10× |
| `kairo:broad` | 2.65 ms | 274 µs | 0.10× |
| `kairo:diamond` | 1.78 ms | 175 µs | 0.10× |
| `kairo:triangle` | 664 µs | 64.1 µs | 0.10× |
| `kairo:mux` | 881 µs | 95.9 µs | 0.11× |
| `kairo:repeated` | 283 µs | 40.4 µs | 0.14× |
| `kairo:unstable` | 558 µs | 78.3 µs | 0.14× |
| `kairo:avoidable` | 1.31 ms | 97.2 µs | 0.08× |
| `store:create10k` | 20.83 ms | 4.21 ms | 0.21× |
| `store:update10k` | 1.79 ms | 231 µs | 0.13× |
| `store:select` | 12.9 µs | 0.3 µs | 0.03× |
| `async:transition` | 1.99 ms | 170 µs | 0.09× |
| `optimistic:churn` | 653 µs | 70.2 µs | 0.11× |
| `store:dbmon` | 116.70 ms | 13.18 ms | 0.11× |
| `store:treeReverse` | 5.44 ms | 524 µs | 0.10× |
| `store:shuffle1k` | 1.85 ms | 366 µs | 0.20× |
| `store:push1k` | 1.36 ms | 119 µs | 0.09× |
| `store:remove1k` | 355.04 ms | 2.53 ms | 0.01× |
| `store:page1k` | 139 µs | 114 µs | 0.81× |
| `store:manyLists` | 29.09 ms | 3.56 ms | 0.12× |

Where Plasma is closest to Solid:

- **`store:page1k`** spends two thirds of its time making its input: 1,000 rows a round, each label formatted as `"row ${i}"`. Formatting the number is Blood's standard library, and that alone is a quarter of the time. The reconcile itself is under a third.
- **Creating** a signal or an owner is the node allocator: a 56-byte record and two columns. A signal created and disposed takes 21 ns; Solid's takes 49 ns to create, and its garbage collector frees it later.

`store:remove1k` is 355 ms on Solid because Solid splices its list through proxies.

## js-framework-benchmark

[`bench/jfb`](../bench/jfb/README.md) runs [js-framework-benchmark](https://github.com/krausest/js-framework-benchmark)'s own harness, at a pinned commit. Plasma's entry runs beside Solid 2.0.4 (Solid's own entry, pinned to that version), upstream's entries for Svelte 5, Vue 3, Angular 22 and React 19, and the benchmark's vanillajs baseline, in headless Chrome 159. Each figure is the median of three full runs of the harness on 2026-12-29.

| | vanillajs | Plasma | Solid 2.0.4 | Svelte | Vue | Angular | React | Plasma / Solid 2 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Duration, weighted geometric mean of nine | 1.01 | 1.06 | 1.10 | 1.14 | 1.25 | 1.42 | 1.46 | 0.96× |
| Partial update | 40.6 ms | 43.6 ms | 46.3 ms | 46.1 ms | 51.3 ms | 44.1 ms | 56.7 ms | 0.94× |
| Clear rows | 25.4 ms | 28.3 ms | 29.4 ms | 31.9 ms | 39.5 ms | 47.4 ms | 52.6 ms | 0.96× |
| Memory after 1,000 rows (Plasma's with Wasm memory) | 1.86 MB | 3.80 MB | 2.90 MB | 2.87 MB | 3.90 MB | 4.56 MB | 4.41 MB | 1.31× |
| Compressed size | 2.5 KB | 27.3 KB | 20.3 KB | 9.7 KB | 23.3 KB | 44.7 KB | 51.4 KB | 1.34× |
| First paint | 58.8 ms | 173 ms | 123 ms | 74.4 ms | 138 ms | 257 ms | 345 ms | 1.41× |

- **Against Solid 2:** ahead by 18% at select row, by 3–6% at replace, partial update, swap, remove and clear, and level (within 1%) at create, create many and append.
- **Against the others:** the lowest mean of the six frameworks, 5% behind vanillajs. Angular is faster at remove row (36.8 ms against 39.3).
- **Three runs, not one.** A single run can move by more than the gaps between entries: the second had create rows at 121 ms on vanillajs and 145 on Solid 2, against 72 and 77 in the other two.
- **Memory.** The harness's own figure leaves out Wasm linear memory, so Plasma's is shown with it added. Wasm memory never shrinks: 1.94 MB after 1,000 rows and the same after they are cleared. 1 MB of it is the stack the toolchain gives every Wasm module, which is reserved at load, not downloaded, and of which the app writes 7.5 KB ([The Wasm stack](#the-wasm-stack)); the rows' heap is 0.95 MB, about what Solid 2's run memory adds over vanillajs's. It was 1.6 MB until a list learned to reserve room for a batch of rows in one step, instead of doubling its arrays as it goes.
- **First paint** waits for the Wasm module to compile and the app to render, but most of the gap to Solid 2 is the harness's server compressing each response at brotli quality 11 as it sends it: 108 ms for Plasma's module, 69 ms for Solid 2's script. Cold and uncompressed, first paint is 80 ms against 64.

Every benchmark, memory and size row, and how to run it: [bench/jfb/README.md](../bench/jfb/README.md).

## The Wasm stack

Every Wasm module the Blood toolchain links has 1 MB of stack, below its data. It is reserved when the module starts, as memory filled with zeros, and is not in the file: js-framework-benchmark's module says "17 pages" in a 3-byte memory section, and its only data is 2,976 bytes placed at the 1 MB mark. So the stack adds nothing to what is downloaded or to first paint. It does count in the memory figures, which read the size of the Wasm memory.

The apps write very little of it. The stack grows down from the 1 MB mark, so the lowest byte that is no longer zero shows how deep it has been:

| App | Most stack written |
|---|---:|
| js-framework-benchmark's app, from load through 10,000 rows, update, swap, select and remove | 7.5 KB |
| Hackernews server, rendering its three pages | 6.4 KB |
| Hackernews client, hydrating the feed or the user page | 8.3 KB |
| Hackernews client, hydrating the story (1,406 comments, replies up to 14 deep) | 12.4 KB |

**A smaller stack, opt in.** Blood links with the `wasm-ld` that `BLOOD_WASM_LD` names. [`tools/wasm-ld-stack`](../tools/wasm-ld-stack) passes Blood's own arguments on to `wasm-ld` with the stack size replaced by `PLASMA_WASM_STACK` (bytes, a multiple of 16, at least 16 KB):

```sh
BLOOD_WASM_LD="$PWD/tools/wasm-ld-stack" PLASMA_WASM_STACK=131072 \
  blood build bench.dom.root --emit cdylib --target wasm32-unknown-unknown --lto full -o bench/out/plasma_dom.wasm
```

`PLASMA_WASM_LD` names another `wasm-ld`. The script refuses a link without `--stack-first`, since without it a stack that ran out would write over the module's data. It is a POSIX shell script, so not for Windows. The benchmarks here all keep the toolchain's 1 MB.

At 128 KB, every module here builds and passes its checks: the core's 30 workloads against Solid's checksums, the DOM lab, hydration, the features page, TodoMVC, templates, streaming, Transfusion, and Hackernews's pages, hydration and navigation. The module asks for 3 pages at load instead of 17. js-framework-benchmark's app then has 0.875 MB less Wasm memory at every step: 0.25 MB when ready, 1.06 MB after 1,000 rows. Subtracted from the harness's figures, not measured in it, that would make memory after 1,000 rows 2.92 MB against Solid 2's 2.90 (1.01×), 0.90 MB when ready (1.22×), and 1.80 MB after five create/clear rounds (1.56×). It changes nothing else: the module is the same size, give or take a byte of encoding.

**What happens when it runs out.** A call that goes deeper than the stack takes the stack pointer below address 0, and the module traps with `RuntimeError: memory access out of bounds`. With the stack below the data, it cannot write over anything first. The call ends partway, so the instance's state is not to be trusted after it, at either size. Plasma's JSON reader refuses input nested more than 64 levels (`web/transfusion.blood`), which for Hackernews is 31 levels of replies, so real data stops there first. With that limit lifted, in a scratch build, the Hackernews server reads and renders a chain of 300 replies at 128 KB and traps at 400. At 1 MB it handles 2,000 and traps at 3,000.

## The web host

How to build and run each of these is in [`bench/web/README.md`](../bench/web/README.md).

| | Solid 2.0.4 | Plasma | Plasma / Solid |
|---|---:|---:|---:|
| Server render: js-framework-benchmark's table, 1,000 rows | 288 µs | 81 µs | 0.28× |
| Hydrating that page: the hydrate call | 11.7 ms | 2.0 ms | 0.17× |
| The DOM lab, js-framework-benchmark's keyed app: click to paint | | | 0.89× |
| TodoMVC, 100 items, cold | 45.3 ms | 24.5 ms | 0.54× |
| TodoMVC, 100 items, warm | 20.4 ms | 9.7 ms | 0.48× |
| Islands: hydrating a page's three islands | 1.6 ms | 0.9 ms | 0.56× |

- **Server rendering** (`bench/web/ssr`). The page is Solid's `renderToString` output byte for byte, checked on every run. Solid's figure is the string; encoding it to the UTF-8 a server sends takes it to 530 µs. Plasma's page is UTF-8 already.
- **Hydration** (`bench/web/hydrate`). Each app hydrates its own server's page in a fresh page load: Solid's with hydration keys, Plasma's without. Both write nothing to the DOM (a MutationObserver checks). End to end, painted and hydrated comes to 68 ms for Plasma against 72 ms for Solid. Plasma's Wasm compile result arrives as a task, which the browser runs only after rendering the parsed page.
- **The DOM lab** (`bench/web/dom`). This is Plasma's own driver for js-framework-benchmark's keyed app, without the CPU slowdown or the benchmark's CSS: [js-framework-benchmark](#js-framework-benchmark) above is the benchmark's own harness. It measures click to last paint, with medians of 30. A/A copies of both apps measure the harness's noise: Plasma's copy comes out at 0.89× and Solid's at 0.98×. Script time is at or below Solid's on every operation: create 1k 5.3 against 5.6 ms, create 10k 52.6 against 53.4 ms. Style, layout and paint are the browser's, and they are the same for the same DOM.
- **TodoMVC** (`bench/web/todomvc`). This is Speedometer's three steps (add, complete and delete 100 items), counting script, render, style and layout, with medians of 20 and a fresh browser each time. Cold is the first round on a page, as Speedometer runs it, and warm is rounds 2 to 4. Delete is where Plasma gains most: Solid's handlers find and splice each todo through the store's proxy.
- **Islands** (`bench/web/islands`). A page with a 200-row static table and three islands (two counters and a picker), each hydrated on its own: Solid's by hydration key (`<Hydration>`, then `hydrate` with its `renderId`), Plasma's by number. Over two runs of 20 fresh loads, the hydrate call takes 0.9 ms against 1.6 to 1.7 ms. First contentful paint is 32 to 36 ms against 40 to 44 ms: Solid's script runs before the first paint, while Plasma's Wasm compiles as the page parses and hydrates after it. Plasma's client is larger, 2.8 KB of JS and 29.8 KB of Wasm against Solid's 23.1 KB (brotli). Neither client holds the page's static part.

## Solid's hackernews example

`bench/hackernews` runs Solid's `hackernews-spa` example against the same app on Plasma, both serving the same captures of the HN API (see [its README](../bench/hackernews/README.md)). The story page has 1,406 comments, 14 levels deep.

| Story page | Solid 2.0.4 | Plasma | Plasma / Solid |
|---|---:|---:|---:|
| Server render, in-process | 26.0 ms | 0.97 ms | 0.04× |
| Sent, brotli | 238.2 KB | 205.3 KB | 0.86× |
| Sent, raw | 1,469.4 KB | 868.5 KB | 0.59× |
| First contentful paint, warm | 152 ms | 100 ms | 0.66× |
| Hydrated, warm | 321 ms | 239 ms | 0.74× |
| Hydrated, cold | 436 ms | 287 ms | 0.66× |

- **The render** includes the payload, 0.38 ms of Plasma's 0.97 ms. Each app runs in its own Node process, pinned to one core.
- **The hydrate call** takes 3.6 ms in Chrome, from the client's module being ready, instantiation included. Reading the payload into the app's types is about 0.6 ms of that; the rest is claiming every row. The comments' content, 6.6 ms, comes after, in idle time.
- **The user page** sends 0.6 KB against Solid's 47.1 KB. That page shows four fields; Solid's query returns the API's whole record, 15,000 submitted-item ids included, and seroval sends all of it.
- **Cold first paint** is about even: 224 ms against Solid's 220 ms.
- **The client** is 33.0 KB of Wasm plus 3.5 KB of JS (brotli q11). Solid's is a 35.0 KB entry plus a 7.4 KB chunk loaded on navigation.

### Client size

Each client's Wasm, brotli q11, built today with the one documented build:

| Client | Wasm, brotli |
|---|---:|
| Hydration page | 21.6 KB |
| js-framework-benchmark's keyed app | 24.6 KB |
| TodoMVC | 29.8 KB |
| Features page | 34.9 KB |
| Hackernews | 33.0 KB |

An app that never uses async memos, boundaries, optimistic writes or thrown errors answers `uses_async() -> false`, and its build leaves the async layer out.

## Server components

Solid's other hackernews example, `examples/hackernews`, makes every screen a server component, against the same app on [Plasma's server components](web.md#server-components). Both serve the same fixtures, and each page and each screen's answer is the same markup as Solid's (see [its README](../bench/hackernews/README.md#server-components)). Measured on 2026-12-28.

```sh
cd bench/hackernews && node sc.mjs check && node sc.mjs server && node sc.mjs browser --cold 15
```

| | Solid 2.0.4 | Plasma | Plasma / Solid |
|---|---:|---:|---:|
| The story's answer to a navigation, server render | 15.9 ms | 0.45 ms | 0.03× |
| The story page, server render | 17.8 ms | 0.46 ms | 0.03× |
| The story's answer, sent (brotli q4) | 186.3 KB | 184.5 KB | 0.99× |
| The client's scripts, brotli | 45.4 KB, and 3.8 KB at the first navigation | 3.0 KB | 0.07× |
| Navigating to the story, nothing cached | 238 ms | 197 ms | 0.83× |
| Navigating to the story, its answer in the HTTP cache | 218 ms | 211 ms | 0.97× |
| Going back to the story | 273 ms | 179 ms | 0.66× |
| The story page's first paint, warm | 152 ms | 136 ms | 0.89× |
| The story page's first paint, cold | 148 ms | 160 ms | 1.08× |
| The client ready on the story page, cold | 317 ms | 270 ms | 0.85× |

- **The renders.** Each app runs in its own Node process, pinned to one core. Solid's figure is `handleRequest` with its whole body read. Over four runs, Solid's story page took 17.8 to 35.1 ms, and Plasma's 0.43 to 0.46 ms. In the run in the table, the feed's answer took 37 µs against Solid's 753 µs, and the user's 2.4 µs against 413 µs.
- **The answers.** Solid's is a stream of JSON records with the markup escaped in one, 799.5 KB raw for the story. Plasma's is the markup, 738.9 KB raw. Brotli makes them about the same size.
- **The client** is the router and the frames host, with no Wasm, since the example has no client components. Solid's is its router, its runtime and seroval, and its frames runtime loads at the first navigation.
- **Navigation** is a click until the new screen is in the DOM and painted, with both apps alternating. Most of it is the browser laying out 1,406 comments. Going back, Plasma puts back the screen it kept, with no request and nothing parsed. Solid asks for the story again, from the HTTP cache, and builds it anew.
- **First paint.** Plasma's page reaches the browser about 40 ms before Solid's, but in a new profile its story paints 12 ms later. Solid's async module script runs while the page parses, which gives Chrome a chance to paint, and Plasma's page has no such script. Warm, Plasma's story paints first. The user page and the feed paint at 0.86 to 1.00× Solid's time, warm and cold.

## Streaming

Both servers take 100 ms to get a page's data (`node browser.mjs --latency 100`, and `--swap` for out of order). These are warm loads, medians of 20, on the story page with 1,406 comments:

| Story page | Solid | Plasma, in place | Plasma, out of order |
|---|---|---|---|
| First contentful paint (the fallback) | 32 ms | 36 ms | 36 ms |
| Largest contentful paint (the view) | 328 ms | **144 ms** | 296 ms |
| Hydrated | 374 ms | 236 ms | **145 ms** |
| Sent, brotli | 291.8 KB | 205.7 KB | 205.7 KB |

- **In place**, the view paints 2.3× sooner than Solid's, and the page hydrates at 236 ms against 374 ms.
- **Out of order**, Plasma hydrates sooner still, at 145 ms, but the view paints at 296 ms, near Solid's. The browser lays the view out only after the script that swapped it in, hydration included.
- **Cold** (a new profile, `--cold 5`), the story's view paints at 172 ms against Solid's 396 ms, and hydrates at 332 ms against 452 ms.
- **The smaller pages** paint and hydrate within a few ms of their data: the feed's largest paint is at 120 ms against 128 ms, and the user page's at 120 ms against 124 ms.
- **Bytes.** Streaming makes Solid's story page 54 KB larger than its unstreamed one (238.2 KB). Plasma's is the same size within 0.4 KB either way (205.3 KB unstreamed).

## Transfusion against seroval

`bench/transfusion/measure.mjs` runs both on the hackernews example's data. They get the same data: what Transfusion's payload holds, the fields the pages show, which seroval is given parsed into JS objects.

- **Seroval** 1.8.1 runs as Solid's server runs it: `crossSerializeStream` with Solid's plugins, disabled features and scope id. Its output is keyed into `_$HY.r` as the page's script holds it.
- **Transfusion** runs as Plasma's does: the hackernews app's writers in Wasm on the server. On the client, `transfusion()` and `withParts` hand the payload to Wasm, which reads it into the app's types.

```sh
blood build bench.transfusion.root --emit cdylib --target wasm32-unknown-unknown --lto full -o bench/out/transfusion.wasm
cd bench/transfusion && node measure.mjs   # seroval from bench/hackernews/solid (npm ci there first)
```

Serializing, in Node on one core (median µs per call):

| Page | seroval | Transfusion | |
|---|---|---|---|
| Feed, 30 stories | 61.5 µs | 12.7 µs | 0.21× |
| Story, 1,406 comments | 4,926 µs | 624 µs | 0.13× |
| User | 2.1 µs | 0.5 µs | 0.22× |

The payload, its script element as in the page:

| Page | seroval | Transfusion | brotli q4: seroval | Transfusion |
|---|---|---|---|---|
| Feed | 8.0 KB | 8.4 KB | 3.0 KB | 3.0 KB |
| Story | 608.9 KB | 602.9 KB | 198.8 KB | 193.1 KB |
| User | 144 B | 165 B | 122 B | 122 B |

Deserializing in headless Chrome, a fresh page each time (medians of 15). Seroval's figure is its script, from just before it to just after it: the browser parses, compiles and runs it. Transfusion's is its inert script, timed the same way, plus the client's read once its Wasm is ready. Loading each app's code is not counted.

| Page | seroval | Transfusion, first visit | Transfusion, return visit |
|---|---|---|---|
| Feed | 0.48 ms | 2.09 ms | 0.34 ms (0.70×) |
| Story | 20.4 ms | 11.2 ms (0.55×) | 9.05 ms (0.44×) |
| User | 0.10 ms | 0.49 ms | 0.08 ms (0.75×) |

- **Seroval sends code, and Transfusion sends data.** Seroval's script is compiled on every page. Transfusion's reader is the app's own code: on a first visit, the browser compiles it on its first call, at its baseline tier. That is most of the time on the small pages: 1.7 ms of the feed's 2.1 ms. On a return visit, the browser has the reader's code cached compiled.
- **The browser's HTML tokenizer takes most of the story's time,** going through the 600 KB script: about 7 ms of Transfusion's 9 ms. The read itself is 1.8 ms: 0.6 ms to put the text into Wasm memory, 1.2 ms in Wasm. Seroval's 20 ms includes the same tokenizing of its 609 KB script. Its `\x3C` escapes are not what makes the difference: escaping Transfusion's 2,951 `<` the same way changes nothing measurable.
- **In Node** (one core, a full collection before each batch), deserializing the story takes 21.5 ms against 1.27 ms (0.06×), the feed 142 µs against 29 µs, the user 19.5 µs against 1.6 µs.
- **As the story's page sends it,** its payload leaves the comments' content out ([what the markup already holds](transfusion.md#what-the-markup-already-holds)). That is not the same data as seroval's, so it is not in the tables. It is 128.9 KB, 21.6 KB with brotli. It is written in 334 µs, and Chrome reads it in 2.0 ms on a return visit and 2.6 ms on a first.

`bench/hackernews/browser.mjs` checks the result is live. After hydration, Wasm holds every story and comment row. Going back to a page uses its own payload without fetching. Rows are released when their view goes, and a hover preload is the fetch its click then uses.
