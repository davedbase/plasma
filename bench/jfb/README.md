# js-framework-benchmark, with Plasma in it

[js-framework-benchmark](https://github.com/krausest/js-framework-benchmark) is the standard benchmark for front-end frameworks: one keyed table app, written for each framework, driven in Chrome by one harness. This folder runs that harness itself, at a pinned commit, with Plasma's entry in it beside Solid's.

| Entry | What it is |
|---|---|
| `plasma` | Plasma's app (`bench/web/dom/plasma`, the same app as the [DOM lab](../web/README.md#dom-dom)), in Blood, compiled to Wasm with the one documented build |
| `solid-next` | Solid's own Solid 2 entry from upstream, unchanged except that its packages are pinned to 2.0.4, the version every other Plasma benchmark uses (upstream pins 2.0.0-rc.18) |
| `solid` | Solid 1's entry from upstream, unchanged |
| `vanillajs` | the benchmark's hand-written baseline from upstream, unchanged |

## Results

Measured on 2026-12-27 in headless Chrome 159, on an i7-8700K under WSL2, with nothing else running. The harness ran three times in full. Each figure is the median of the three runs' medians, and each run's raw results are in `results/run-1` to `results/run-3`.

**Plasma's weighted geometric mean is 1.05, against 1.11 for Solid 2.0.4 (0.95×).** Solid 1 comes out at 1.10 and vanillajs at 1.01. Each factor is against the fastest of these four entries, not upstream's full table.

Duration, median ms (factor against the fastest here):

| Benchmark | vanillajs | Solid 1.9.3 | Solid 2.0.4 | Plasma | Plasma / Solid 2 |
|---|---:|---:|---:|---:|---:|
| create rows | 72.1 (1.00) | 77.6 (1.08) | 79.6 (1.10) | 80.0 (1.11) | 1.01× |
| replace all rows | 76.8 (1.00) | 83.9 (1.09) | 84.5 (1.10) | 82.9 (1.08) | 0.98× |
| partial update | 44.7 (1.05) | 45.7 (1.08) | 48.7 (1.15) | 42.5 (1.00) | 0.87× |
| select row | 10.5 (1.00) | 14.3 (1.36) | 13.5 (1.29) | 11.2 (1.07) | 0.83× |
| swap rows | 48.1 (1.00) | 54.2 (1.13) | 53.4 (1.11) | 50.8 (1.06) | 0.95× |
| remove row | 40.8 (1.00) | 42.2 (1.03) | 46.4 (1.14) | 41.0 (1.00) | 0.88× |
| create many rows | 822 (1.00) | 903 (1.10) | 887 (1.08) | 849 (1.03) | 0.96× |
| append rows to large table | 84.3 (1.00) | 86.8 (1.03) | 88.6 (1.05) | 88.4 (1.05) | 1.00× |
| clear rows | 27.2 (1.00) | 35.0 (1.29) | 30.1 (1.11) | 30.3 (1.11) | 1.01× |
| **weighted geometric mean** | **1.01** | **1.10** | **1.11** | **1.05** | **0.95×** |

Memory, median MB:

| Benchmark | vanillajs | Solid 1.9.3 | Solid 2.0.4 | Plasma, the harness's figure | Plasma with its Wasm memory | Plasma / Solid 2 |
|---|---:|---:|---:|---:|---:|---:|
| ready memory | 0.58 | 0.60 | 0.74 | 0.65 | 1.78 | 2.40× |
| run memory | 1.87 | 2.67 | 2.90 | 1.86 | 4.49 | 1.55× |
| creating/clearing 1k rows (5 cycles) | 0.66 | 0.78 | 1.18 | 0.70 | 3.32 | 2.83× |

Size and first paint:

| Benchmark | vanillajs | Solid 1.9.3 | Solid 2.0.4 | Plasma | Plasma / Solid 2 |
|---|---:|---:|---:|---:|---:|
| uncompressed size | 11.3 KB | 11.5 KB | 58.3 KB | 90.6 KB | 1.55× |
| compressed size | 2.5 KB | 4.5 KB | 20.3 KB | 29.0 KB | 1.43× |
| first paint | 61.8 ms | 57.8 ms | 132 ms | 212 ms | 1.60× |

What the numbers say:

- **Against Solid 2, Plasma is ahead or within 1% on all nine.** It is the fastest of the four at partial update, level with vanillajs at remove row (41.0 against 40.8 ms), and 7% behind vanillajs at select.
- **One run is not enough.** Between runs, a benchmark moves by more than the gaps between the entries. The first run had Plasma's clear rows at 45.9 ms (1.48× Solid 2) and Solid 2's remove row at 85.2 ms; neither repeated (Plasma's clear was 30.3 and 28.9 ms after that, Solid 2's remove 46.4 and 40.8). In the slowest of those clears, nearly all the time (133 of 140 trace samples) was Chrome removing the rows (`textContent = ""`), not Plasma's Wasm. Solid 1's clear was slow in the same run, at 45.1 ms. The second run had create rows at 114 ms for Plasma and 120 for Solid 1, against about 78 in the other two. Hence the three runs.
- **Memory.** The harness reads `performance.measureUserAgentSpecificMemory()`, which leaves out Wasm linear memory, so its figure undercounts Plasma, as it does upstream's other Wasm entries. `run.mjs` also reads the page's Wasm memory after the same steps (1.125, 2.625 and 2.625 MB), and the ratio uses the total. Plasma's memory starts at 1.125 MB and never shrinks, as Wasm memory can't; it grows to 2.625 MB for 1,000 rows and stays there after they are cleared.
- **Size and first paint.** Plasma's page is its 86 KB Wasm module plus the loader, and nothing shows until the module has compiled and the app has rendered. The third run's first paint was slower on all four (Plasma 409 ms, Solid 2 199).
- **Append rows to large table** failed in the first run on all four entries: the harness could not read Chrome's trace back (`IO.read`). Run again on its own, it passed on all four. `run.mjs` now runs again whatever a run is missing; the second and third runs needed nothing.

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
