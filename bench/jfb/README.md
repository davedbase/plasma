# js-framework-benchmark, with Plasma in it

[js-framework-benchmark](https://github.com/krausest/js-framework-benchmark) is the standard benchmark for front-end frameworks: one keyed table app, written for each framework, driven in Chrome by one harness. This folder runs that harness itself, at a pinned commit, with Plasma's entry in it beside Solid's.

| Entry | What it is |
|---|---|
| `plasma` | Plasma's app (`bench/web/dom/plasma`, the same app as the [DOM lab](../web/README.md#dom-dom)), in Blood, compiled to Wasm with the one documented build |
| `solid-next` | Solid's own Solid 2 entry from upstream, unchanged except that its packages are pinned to 2.0.4, the version every other Plasma benchmark uses (upstream pins 2.0.0-rc.18) |
| `solid` | Solid 1's entry from upstream, unchanged |
| `vanillajs` | the benchmark's hand-written baseline from upstream, unchanged |

## Results

Measured on 2026-12-27 in headless Chrome 159, on an i7-8700K under WSL2, with nothing else running. The raw results are in `results/`.

**Plasma's weighted geometric mean is 1.11, against 1.20 for Solid 2.0.4 (0.93×).** Solid 1 comes out at 1.13 and vanillajs at 1.05. Each factor is against the fastest of these four entries, not upstream's full table.

Duration, median ms (factor against the fastest here):

| Benchmark | vanillajs | Solid 1.9.3 | Solid 2.0.4 | Plasma | Plasma / Solid 2 |
|---|---:|---:|---:|---:|---:|
| create rows | 70.2 (1.00) | 77.6 (1.11) | 79.6 (1.13) | 80.0 (1.14) | 1.01× |
| replace all rows | 75.4 (1.00) | 83.8 (1.11) | 84.5 (1.12) | 82.9 (1.10) | 0.98× |
| partial update | 46.6 (1.10) | 44.4 (1.05) | 48.7 (1.15) | 42.2 (1.00) | 0.87× |
| select row | 11.0 (1.00) | 16.1 (1.46) | 13.6 (1.24) | 11.3 (1.03) | 0.83× |
| swap rows | 49.6 (1.00) | 55.4 (1.12) | 54.7 (1.10) | 52.2 (1.05) | 0.95× |
| remove row | 41.4 (1.01) | 45.0 (1.10) | 85.2 (2.08) | 41.0 (1.00) | 0.48× |
| create many rows | 1136 (1.28) | 903 (1.02) | 887 (1.00) | 931 (1.05) | 1.05× |
| append rows to large table | 83.4 (1.00) | 85.4 (1.02) | 87.8 (1.05) | 88.4 (1.06) | 1.01× |
| clear rows | 27.2 (1.00) | 45.1 (1.66) | 31.1 (1.14) | 45.9 (1.69) | 1.48× |
| **weighted geometric mean** | **1.05** | **1.13** | **1.20** | **1.11** | **0.93×** |

Memory, median MB:

| Benchmark | vanillajs | Solid 1.9.3 | Solid 2.0.4 | Plasma, the harness's figure | Plasma with its Wasm memory | Plasma / Solid 2 |
|---|---:|---:|---:|---:|---:|---:|
| ready memory | 0.56 | 0.60 | 0.74 | 0.65 | 1.78 | 2.41× |
| run memory | 1.86 | 2.67 | 2.90 | 1.86 | 4.49 | 1.55× |
| creating/clearing 1k rows (5 cycles) | 0.66 | 0.78 | 1.18 | 0.74 | 3.36 | 2.85× |

Size and first paint:

| Benchmark | vanillajs | Solid 1.9.3 | Solid 2.0.4 | Plasma | Plasma / Solid 2 |
|---|---:|---:|---:|---:|---:|
| uncompressed size | 11.3 KB | 11.5 KB | 58.3 KB | 90.6 KB | 1.55× |
| compressed size | 2.5 KB | 4.5 KB | 20.3 KB | 29.0 KB | 1.43× |
| first paint | 61.8 ms | 55.9 ms | 132 ms | 212 ms | 1.60× |

What the numbers say:

- **Where Plasma is ahead.** It is the fastest of the four at partial update and remove row, and within 3% of vanillajs at select. Remove row is 85 ms on Solid 2.0.4 against 41–45 ms on the other three.
- **Clear rows** is Plasma's slowest, at 1.48× Solid 2. The harness slows the CPU 4× for it, which magnifies script time: Plasma's is 38.9 ms against Solid 2's 26.0 and vanillajs's 21.5, which is little more than `textContent = ""`.
- **Memory.** The harness reads `performance.measureUserAgentSpecificMemory()`, which leaves out Wasm linear memory, so its figure undercounts Plasma, as it does upstream's other Wasm entries. `run.mjs` also reads the page's Wasm memory after the same steps (1.125, 2.625 and 2.625 MB), and the ratio uses the total. Plasma's memory starts at 1.125 MB and never shrinks, as Wasm memory can't; it grows to 2.625 MB for 1,000 rows and stays there after they are cleared.
- **Size and first paint.** Plasma's page is its 86 KB Wasm module plus the loader, and nothing shows until the module has compiled and the app has rendered.
- **Append rows to large table** failed in the first full run on all four entries: the harness could not read Chrome's trace back (`IO.read`). Run again on its own, it passed on all four, and those are its results.

## Run it

Needs Node, git, Chrome, and to build Plasma's entry, the Blood toolchain with Clang 16+ and `wasm-ld` (and `npm ci` in `bench/web` for esbuild).

```sh
cd bench/jfb
node run.mjs          # all of the below, in order
node run.mjs setup    # fetch the harness at the pinned commit into upstream/, install it
node run.mjs build    # build Plasma's entry from source, copy the entries in, build them
node run.mjs bench    # start the harness's server, run every benchmark on the four entries
node run.mjs table    # results/results.md and the raw JSON, from the harness's results
```

`node run.mjs bench --count 5 --benchmark 01_ 04_` runs fewer and shorter benchmarks; `--smoketest` runs each once and checks nothing fails. `CHROME_BIN` picks the browser. Pause anything else that uses the CPU first.

## How it measures

Everything is the harness's own: puppeteer drives Chrome, and each CPU benchmark is timed from the click to the end of the paint it causes, read from Chrome's trace.

- **CPU:** 15 runs of each benchmark, the median shown. Partial update, select, swap and clear run with Chrome's CPU slowed 4×, and remove 2×.
- **The summary** is upstream's: each benchmark's median divided by the fastest entry's, then the weighted geometric mean over the nine, with upstream's weights. Against four entries, the factors are smaller than on upstream's full table.
- **Memory:** Chrome's measure of the page's memory after load, after creating 1,000 rows, and after five rounds of creating and clearing them.
- **Size and first paint:** the bytes the page loads, raw and compressed, and its first paint.
- **Headless.** These runs use `--headless`, as the DOM lab does. Upstream runs a visible browser.

## Plasma's entry

`frameworks/keyed/plasma` follows upstream's Wasm entries (wasm-bindgen, leptos). Its built page is checked in under `bundled-dist`, which its `customURL` points to, so the harness needs no Blood toolchain. `npm run build-prod-force` (`build.mjs`) builds it again from source, and `run.mjs build` always does. `bundled-dist` holds `index.html`, `main.js` (the loader with the web host's JS, minified) and `app.wasm`.
