# js-framework-benchmark, with Plasma in it

[js-framework-benchmark](https://github.com/krausest/js-framework-benchmark) is the standard benchmark for front-end frameworks: one keyed table app, written for each framework, driven in Chrome by one harness. This folder runs that harness itself, at a pinned commit, with Plasma's entry in it beside Solid 2's and those of four of the most popular frameworks.

| Entry | What it is |
|---|---|
| `plasma` | Plasma's app (`bench/web/dom/plasma`, the same app as the [DOM lab](../web/README.md#dom-dom)), in Blood, compiled to Wasm with the one documented build |
| `solid-next` | Solid's own Solid 2 entry from upstream, unchanged except that its packages are pinned to 2.0.4, the version every other Plasma benchmark uses (upstream pins 2.0.0-rc.18) |
| `svelte`, `vue`, `angular-cf`, `react-hooks` | upstream's main entries for Svelte 5, Vue 3, Angular 22 and React 19, unchanged. With Solid, they are among the most popular front-end frameworks by GitHub stars and npm downloads |
| `vanillajs` | the benchmark's hand-written baseline from upstream, unchanged |

## Results

Measured on 2026-12-29 in headless Chrome 159, on an i7-8700K under WSL2, with no other heavy work running. The harness ran three times, with every entry in each run. Each figure is the median of the three runs' medians, and each run's raw results are in `results/run-1` to `results/run-3`.

**Plasma's weighted geometric mean is 1.06, against 1.10 for Solid 2.0.4 (0.96×).** Svelte comes out at 1.14, Vue at 1.25, Angular at 1.42, React at 1.46 and vanillajs at 1.01. Each factor is against the fastest of these seven entries, not upstream's full table.

Duration, median ms (factor against the fastest here):

| Benchmark | vanillajs | Plasma | Solid 2.0.4 | Svelte 5.42.1 | Vue 3.5.39 | Angular 22.2.2 | React 19.2.0 | Plasma / Solid 2 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| create rows | 72.3 (1.00) | 77.4 (1.07) | 77.6 (1.07) | 79.7 (1.10) | 87.6 (1.21) | 118 (1.63) | 90.5 (1.25) | 1.00× |
| replace all rows | 76.4 (1.00) | 82.7 (1.08) | 85.4 (1.12) | 87.0 (1.14) | 93.1 (1.22) | 125 (1.64) | 102 (1.34) | 0.97× |
| partial update | 40.6 (1.00) | 43.6 (1.07) | 46.3 (1.14) | 46.1 (1.14) | 51.3 (1.26) | 44.1 (1.09) | 56.7 (1.40) | 0.94× |
| select row | 10.5 (1.03) | 10.2 (1.00) | 12.5 (1.23) | 17.8 (1.75) | 14.7 (1.44) | 18.2 (1.78) | 21.0 (2.06) | 0.82× |
| swap rows | 47.6 (1.00) | 49.2 (1.03) | 52.3 (1.10) | 54.7 (1.15) | 53.6 (1.13) | 51.2 (1.08) | 325 (6.82) | 0.94× |
| remove row | 40.2 (1.09) | 39.3 (1.07) | 41.5 (1.13) | 41.1 (1.12) | 48.4 (1.32) | 36.8 (1.00) | 44.6 (1.21) | 0.95× |
| create many rows | 797 (1.00) | 822 (1.03) | 832 (1.04) | 851 (1.07) | 904 (1.13) | 1139 (1.43) | 1064 (1.34) | 0.99× |
| append rows to large table | 83.0 (1.00) | 87.1 (1.05) | 87.0 (1.05) | 88.2 (1.06) | 96.9 (1.17) | 124 (1.49) | 104 (1.26) | 1.00× |
| clear rows | 25.4 (1.00) | 28.3 (1.11) | 29.4 (1.16) | 31.9 (1.26) | 39.5 (1.56) | 47.4 (1.87) | 52.6 (2.07) | 0.96× |
| **weighted geometric mean** | **1.01** | **1.06** | **1.10** | **1.14** | **1.25** | **1.42** | **1.46** | **0.96×** |

Memory, median MB:

| Benchmark | vanillajs | Plasma, the harness's figure | Plasma with its Wasm memory | Solid 2.0.4 | Svelte 5.42.1 | Vue 3.5.39 | Angular 22.2.2 | React 19.2.0 | Plasma / Solid 2 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| ready memory | 0.57 | 0.65 | 1.77 | 0.74 | 0.67 | 0.88 | 1.61 | 1.19 | 2.40× |
| run memory | 1.86 | 1.86 | 3.80 | 2.90 | 2.87 | 3.90 | 4.56 | 4.41 | 1.31× |
| creating/clearing 1k rows (5 cycles) | 0.66 | 0.74 | 2.67 | 1.15 | 0.98 | 1.19 | 2.21 | 1.98 | 2.32× |

Size and first paint:

| Benchmark | vanillajs | Plasma | Solid 2.0.4 | Svelte 5.42.1 | Vue 3.5.39 | Angular 22.2.2 | React 19.2.0 | Plasma / Solid 2 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| uncompressed size | 11.3 KB | 82.2 KB | 58.3 KB | 26.6 KB | 64.3 KB | 144 KB | 190 KB | 1.41× |
| compressed size | 2.5 KB | 27.3 KB | 20.3 KB | 9.7 KB | 23.3 KB | 44.7 KB | 51.4 KB | 1.34× |
| first paint | 58.8 ms | 173 ms | 123 ms | 74.4 ms | 138 ms | 257 ms | 345 ms | 1.41× |

js-framework-benchmark's own results table for these runs (each cell is from the run with the middle result of the three, so its durations are the medians above; its memory rows leave out Plasma's Wasm memory):

<p><img src="../../docs/jfb-results.png" alt="js-framework-benchmark's results table: duration, memory, and size and first paint for vanillajs, Plasma, Solid 2.0.4, Svelte, Vue, Angular and React" width="694"></p>

What the numbers say:

- **Against Solid 2,** Plasma is ahead by 18% at select row, by 3–6% at replace, partial update, swap, remove and clear, and level (within 1%) at create, create many and append.
- **Against the other frameworks,** Plasma's mean is 0.93× Svelte's, 0.85× Vue's, 0.75× Angular's and 0.73× React's. Angular is the fastest entry at remove row (36.8 ms against Plasma's 39.3), and about level with Plasma at partial update. React's swap rows took 324 to 355 ms in every run.
- **One run is not enough.** Between runs, a benchmark can move by more than the gaps between the entries. In the second run, create rows came out at 121 ms on vanillajs, 145 on Solid 2, 112 on Vue and 92 on Svelte, against about 72, 77, 87 and 79 in the other two. In the first, Plasma's swap rows was 64.6 ms, against 49.2 and 48.8 after it. Hence three runs, and the middle one.
- **The earlier runs,** from 2026-12-27 and 28, are in `results/earlier`, with Solid 1.9.3 beside Solid 2. They had Plasma at 1.03 against Solid 2's 1.10 (0.94×), but in three of the four, Plasma was measured on a different day from the others. Here every entry is in every run.
- **Memory.** The harness reads `performance.measureUserAgentSpecificMemory()`, which leaves out Wasm linear memory, so its figure undercounts Plasma, as it does upstream's other Wasm entries. `run.mjs` also reads the page's Wasm memory after the same steps (1.125, 1.94 and 1.94 MB), and the ratio uses the total. With it, memory after 1,000 rows is above Solid 2's and Svelte's, and below Vue's, React's and Angular's. Plasma's memory starts at 1.125 MB and never shrinks, as Wasm memory can't; it grows to 1.94 MB for 1,000 rows and stays there after they are cleared. Of the 1.125 MB, 1 MB is the stack the Blood toolchain gives every Wasm module, and 64 KB is its standard library's first arena. The stack is reserved when the module starts and is not in the file, and the app writes at most 7.5 KB of it. A build can opt into a smaller stack ([The Wasm stack](../../docs/benchmarks.md#the-wasm-stack)); at 128 KB, memory after 1,000 rows would be about even with Solid 2's. This entry keeps the toolchain's 1 MB.
- **What the 1,000 rows cost in Wasm memory.** Their heap is 0.95 MB, about what Solid 2's run memory adds over vanillajs's (2.90 against 1.86 MB). It was 1.6 MB: the runtime's per-node arrays (5,003 nodes, 108 bytes each) doubled to 8,192 entries as the rows were built, and each doubling left the arrays before it as holes that the next, twice as large, could not reuse. Now `List.update` builds a batch's first row, counts the nodes and edges it made, and reserves room for the rest in one step (`Runtime.reserve`). This costs about 1 KB of compressed Wasm.
- **Size and first paint.** Plasma's page is its 77 KB Wasm module plus the loader, and nothing shows until the module has compiled and the app has rendered. Compressed, it is larger than Solid 2's, Svelte's and Vue's, and smaller than Angular's and React's, and first paint comes in the same order. Most of the gap to Solid 2 is the harness's server: with compression on, it brotli-compresses each response at quality 11 as it sends it, which takes 108 ms for Plasma's module against 69 ms for Solid 2's script, so this row follows the bytes sent. Loaded cold without compression (measured when the module was 89 KB), Plasma's first paint is 80 ms against Solid 2's 64; the module compiles and instantiates in 7 ms, and `app_start` builds the page in 4.
- **A smaller module.** Until 2026-12-28 the module was 89 KB, and the page 93.4 KB (29.9 KB compressed). Every export took the app out of its box through a BLAKE3 hash of the box's type, the frame's writers each inlined their own copy of a `Vec` push, and a module carried the code to drop its app on a trap. Without those it is 77 KB, with select and remove row 22% and 27% faster in Wasm, and the rest within 4% ([NOTES](../../NOTES.md#a-smaller-module-2026-12-28)).

## Run it

Needs Node, git, Chrome, and to build Plasma's entry, the Blood toolchain with Clang 16+ and `wasm-ld` (and `npm ci` in `bench/web` for esbuild).

```sh
cd bench/jfb
node run.mjs          # all of the below, in order, with three runs
node run.mjs setup    # fetch the harness at the pinned commit into upstream/, install it
node run.mjs build    # build Plasma's entry from source, copy the entries in, build them
node run.mjs bench    # start the harness's server, run every benchmark on the seven entries
node run.mjs table    # results/results.md, each figure the median over results/run-*
```

Each run of `bench` is archived as the next `results/run-N`, and `table` takes the median over all of them; remove the old ones to start again. `--runs 3` runs the harness three times in one go. `node run.mjs bench --count 5 --benchmark 01_ 04_` runs fewer and shorter benchmarks; `--smoketest` runs each once and checks nothing fails. `CHROME_BIN` picks the browser. Pause anything else that uses the CPU first.

## How it measures

Everything is the harness's own: puppeteer drives Chrome, and each CPU benchmark is timed from the click to the end of the paint it causes, read from Chrome's trace.

- **CPU:** 15 runs of each benchmark, and the harness takes the median. Across three runs of the whole harness, the median of those medians is shown. Partial update, select, swap and clear run with Chrome's CPU slowed 4×, and remove 2×.
- **The summary** is upstream's: each benchmark's median divided by the fastest entry's, then the weighted geometric mean over the nine, with upstream's weights. Against seven entries, the factors are smaller than on upstream's full table.
- **Memory:** Chrome's measure of the page's memory after load, after creating 1,000 rows, and after five rounds of creating and clearing them.
- **Size and first paint:** the bytes the page loads, raw and compressed, and its first paint.
- **Headless.** These runs use `--headless`, as the DOM lab does. Upstream runs a visible browser.

## Plasma's entry

`frameworks/keyed/plasma` follows upstream's Wasm entries (wasm-bindgen, leptos). Its built page is checked in under `bundled-dist`, which its `customURL` points to, so the harness needs no Blood toolchain. `npm run build-prod-force` (`build.mjs`) builds it again from source, and `run.mjs build` always does. `bundled-dist` holds `index.html`, `main.js` (the loader with the web host's JS, minified) and `app.wasm`.
