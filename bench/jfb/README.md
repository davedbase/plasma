# js-framework-benchmark, with Plasma in it

[js-framework-benchmark](https://github.com/krausest/js-framework-benchmark) is the standard benchmark for front-end frameworks: one keyed table app, written for each framework, driven in Chrome by one harness. This folder runs that harness itself, at a pinned commit, with Plasma's entry in it beside Solid's.

| Entry | What it is |
|---|---|
| `plasma` | Plasma's app (`bench/web/dom/plasma`, the same app as the [DOM lab](../web/README.md#dom-dom)), in Blood, compiled to Wasm with the one documented build |
| `solid-next` | Solid's own Solid 2 entry from upstream, unchanged except that its packages are pinned to 2.0.4, the version every other Plasma benchmark uses (upstream pins 2.0.0-rc.18) |
| `solid` | Solid 1's entry from upstream, unchanged |
| `vanillajs` | the benchmark's hand-written baseline from upstream, unchanged |

## Results

Measured in headless Chrome 159, on an i7-8700K under WSL2, with nothing else running. The harness ran three times in full on 2026-12-27; Plasma's entry ran three times again on 2026-12-28 after the change to its memory below, and those runs replace its earlier ones; its size and first paint were measured three times once more after a later change that made its list's code smaller. A fourth full run, of all four entries with Plasma's page as it is now, followed later on 2026-12-28. Each figure is the median of the four runs' medians (with four, the mean of the middle two), and each run's raw results are in `results/run-1` to `results/run-4`.

**Plasma's weighted geometric mean is 1.03, against 1.10 for Solid 2.0.4 (0.94×).** Solid 1 comes out at 1.09 and vanillajs at 1.01. Each factor is against the fastest of these four entries, not upstream's full table.

Duration, median ms (factor against the fastest here):

| Benchmark | vanillajs | Solid 1.9.3 | Solid 2.0.4 | Plasma | Plasma / Solid 2 |
|---|---:|---:|---:|---:|---:|
| create rows | 75.8 (1.00) | 77.0 (1.02) | 79.3 (1.05) | 78.7 (1.04) | 0.99× |
| replace all rows | 77.2 (1.00) | 83.8 (1.09) | 84.5 (1.09) | 83.8 (1.09) | 0.99× |
| partial update | 43.5 (1.01) | 45.3 (1.05) | 47.5 (1.10) | 43.2 (1.00) | 0.91× |
| select row | 10.6 (1.05) | 14.4 (1.43) | 13.6 (1.35) | 10.1 (1.00) | 0.74× |
| swap rows | 47.8 (1.00) | 53.6 (1.12) | 52.6 (1.10) | 49.7 (1.04) | 0.94× |
| remove row | 40.3 (1.03) | 41.6 (1.06) | 44.0 (1.12) | 39.2 (1.00) | 0.89× |
| create many rows | 805 (1.00) | 870 (1.08) | 870 (1.08) | 826 (1.03) | 0.95× |
| append rows to large table | 84.1 (1.00) | 86.8 (1.03) | 88.6 (1.05) | 86.7 (1.03) | 0.98× |
| clear rows | 27.0 (1.00) | 33.6 (1.24) | 30.1 (1.11) | 29.1 (1.07) | 0.97× |
| **weighted geometric mean** | **1.01** | **1.09** | **1.10** | **1.03** | **0.94×** |

Memory, median MB:

| Benchmark | vanillajs | Solid 1.9.3 | Solid 2.0.4 | Plasma, the harness's figure | Plasma with its Wasm memory | Plasma / Solid 2 |
|---|---:|---:|---:|---:|---:|---:|
| ready memory | 0.57 | 0.60 | 0.74 | 0.65 | 1.78 | 2.41× |
| run memory | 1.87 | 2.67 | 2.90 | 1.86 | 3.80 | 1.31× |
| creating/clearing 1k rows (5 cycles) | 0.66 | 0.78 | 1.17 | 0.73 | 2.67 | 2.28× |

Size and first paint:

| Benchmark | vanillajs | Solid 1.9.3 | Solid 2.0.4 | Plasma | Plasma / Solid 2 |
|---|---:|---:|---:|---:|---:|
| uncompressed size | 11.3 KB | 11.5 KB | 58.3 KB | 82.2 KB | 1.41× |
| compressed size | 2.5 KB | 4.5 KB | 20.3 KB | 27.3 KB | 1.34× |
| first paint | 59.0 ms | 59.3 ms | 130 ms | 177 ms | 1.36× |

What the numbers say:

- **Plasma is ahead of Solid 2 on all nine:** by 5–26% at partial update, select, swap, remove and create many rows, and by 1–3% at the other four, which is within what one run varies from the next. It is the fastest of the four at partial update, select and remove row. In the fourth run alone, with all four entries measured the same afternoon, the harness's own table (below) has Plasma at 1.05 against Solid 2's 1.09.
- **One run is not enough.** Between runs, a benchmark moves by more than the gaps between the entries. The first run had Plasma's clear rows at 45.9 ms (1.48× Solid 2) and Solid 2's remove row at 85.2 ms; neither repeated (Plasma's clear was 30.3 and 28.9 ms in the next two runs, Solid 2's remove 46.4 and 40.8). In the slowest of those clears, nearly all the time (133 of 140 trace samples) was Chrome removing the rows (`textContent = ""`), not Plasma's Wasm. Solid 1's clear was slow in the same run, at 45.1 ms. The second run had create rows at 114 ms for Plasma and 120 for Solid 1, against about 78 in the other two. In the fourth, the whole machine slowed for four minutes (nothing in Linux showed why; WSL2 shares the CPU with Windows): replace all rows came out at 165–190 ms on vanillajs, Solid 1 and Plasma and 97 on Solid 2, and Plasma's partial update, which ran next, at 151 ms, of which Plasma's own script was 5.8. Those two benchmarks were run again on all four entries, and the run keeps the second measurement (77.6–84.8 ms and 40.6–45.5 ms). Hence several runs.
- **Memory.** The harness reads `performance.measureUserAgentSpecificMemory()`, which leaves out Wasm linear memory, so its figure undercounts Plasma, as it does upstream's other Wasm entries. `run.mjs` also reads the page's Wasm memory after the same steps (1.125, 1.94 and 1.94 MB), and the ratio uses the total. Plasma's memory starts at 1.125 MB and never shrinks, as Wasm memory can't; it grows to 1.94 MB for 1,000 rows and stays there after they are cleared. Of the 1.125 MB, 1 MB is the stack the Blood toolchain gives every Wasm module, and 64 KB is its standard library's first arena. The stack is reserved when the module starts and is not in the file, and the app writes at most 7.5 KB of it. A build can opt into a smaller stack ([The Wasm stack](../../docs/benchmarks.md#the-wasm-stack)); at 128 KB, memory after 1,000 rows would be about even with Solid 2's. This entry keeps the toolchain's 1 MB.
- **What the 1,000 rows cost in Wasm memory.** Their heap is 0.95 MB, about what Solid 2's run memory adds over vanillajs's (2.90 against 1.87 MB). It was 1.6 MB: the runtime's per-node arrays (5,003 nodes, 108 bytes each) doubled to 8,192 entries as the rows were built, and each doubling left the arrays before it as holes that the next, twice as large, could not reuse. Now `List.update` builds a batch's first row, counts the nodes and edges it made, and reserves room for the rest in one step (`Runtime.reserve`). This costs about 1 KB of compressed Wasm, which is most of the size change against the first measurement.
- **Size and first paint.** Plasma's page is its 77 KB Wasm module plus the loader, and nothing shows until the module has compiled and the app has rendered. Most of the first-paint gap is the harness's server: with compression on, it brotli-compresses each response at quality 11 as it sends it, which takes 108 ms for Plasma's module against 69 ms for Solid 2's script, so this row follows the bytes sent. Loaded cold without compression (measured when the module was 89 KB), Plasma's first paint is 80 ms against Solid 2's 64; the module compiles and instantiates in 7 ms, and `app_start` builds the page in 4. In the third run of the first day, first paint was slower on all four (Solid 2 199 ms, Plasma 409).
- **A smaller module.** Until 2026-12-28 the module was 89 KB, and the page 93.4 KB (29.9 KB compressed) with a first paint of 193 ms. Every export took the app out of its box through a BLAKE3 hash of the box's type, the frame's writers each inlined their own copy of a `Vec` push, and a module carried the code to drop its app on a trap. Without those it is 77 KB, with select and remove row 22% and 27% faster in Wasm, and the rest within 4% ([NOTES](../../NOTES.md#a-smaller-module-2026-12-28)).
- **Append rows to large table** failed in the first run on all four entries: the harness could not read Chrome's trace back (`IO.read`). Run again on its own, it passed on all four. `run.mjs` now runs again whatever a run is missing; the later runs needed nothing.

js-framework-benchmark's own results table for the fourth run (that run's medians, so not quite the figures above, which are over four runs; Plasma's memory, size and first paint are from measuring them again after its module got smaller):

<p><img src="../../docs/jfb-results.png" alt="js-framework-benchmark's results table for the fourth run: duration, memory, and size and first paint for vanillajs, Plasma, Solid 1.9.3 and Solid 2.0.4" width="484"></p>

## Run it

Needs Node, git, Chrome, and to build Plasma's entry, the Blood toolchain with Clang 16+ and `wasm-ld` (and `npm ci` in `bench/web` for esbuild).

```sh
cd bench/jfb
node run.mjs          # all of the below, in order, with three runs
node run.mjs setup    # fetch the harness at the pinned commit into upstream/, install it
node run.mjs build    # build Plasma's entry from source, copy the entries in, build them
node run.mjs bench    # start the harness's server, run every benchmark on the four entries
node run.mjs table    # results/results.md, each figure the median over results/run-*
```

Each run of `bench` is archived as the next `results/run-N`, and `table` takes the median over all of them; remove the old ones to start again. `--runs 3` runs the harness three times in one go. `node run.mjs bench --count 5 --benchmark 01_ 04_` runs fewer and shorter benchmarks; `--smoketest` runs each once and checks nothing fails. `CHROME_BIN` picks the browser. Pause anything else that uses the CPU first.

## How it measures

Everything is the harness's own: puppeteer drives Chrome, and each CPU benchmark is timed from the click to the end of the paint it causes, read from Chrome's trace.

- **CPU:** 15 runs of each benchmark, and the harness takes the median. Across three runs of the whole harness, the median of those medians is shown. Partial update, select, swap and clear run with Chrome's CPU slowed 4×, and remove 2×.
- **The summary** is upstream's: each benchmark's median divided by the fastest entry's, then the weighted geometric mean over the nine, with upstream's weights. Against four entries, the factors are smaller than on upstream's full table.
- **Memory:** Chrome's measure of the page's memory after load, after creating 1,000 rows, and after five rounds of creating and clearing them.
- **Size and first paint:** the bytes the page loads, raw and compressed, and its first paint.
- **Headless.** These runs use `--headless`, as the DOM lab does. Upstream runs a visible browser.

## Plasma's entry

`frameworks/keyed/plasma` follows upstream's Wasm entries (wasm-bindgen, leptos). Its built page is checked in under `bundled-dist`, which its `customURL` points to, so the harness needs no Blood toolchain. `npm run build-prod-force` (`build.mjs`) builds it again from source, and `run.mjs build` always does. `bundled-dist` holds `index.html`, `main.js` (the loader with the web host's JS, minified) and `app.wasm`.
