Duration, median ms, the median of 3 runs of the harness (factor against the fastest here):

| Benchmark | vanillajs | solid-next-v2.0.4 | plasma-v0.1.0 | react-hooks-v19.2.0 | vue-v3.5.39 | angular-cf-v22.2.2 | svelte-v5.42.1 | Plasma / Solid 2 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| create rows | 72.3 (1.00) | 77.6 (1.07) | 77.4 (1.07) | 90.5 (1.25) | 87.6 (1.21) | 118 (1.63) | 79.7 (1.10) | 1.00× |
| replace all rows | 76.4 (1.00) | 85.4 (1.12) | 82.7 (1.08) | 102 (1.34) | 93.1 (1.22) | 125 (1.64) | 87.0 (1.14) | 0.97× |
| partial update | 40.6 (1.00) | 46.3 (1.14) | 43.6 (1.07) | 56.7 (1.40) | 51.3 (1.26) | 44.1 (1.09) | 46.1 (1.14) | 0.94× |
| select row | 10.5 (1.03) | 12.5 (1.23) | 10.2 (1.00) | 21.0 (2.06) | 14.7 (1.44) | 18.2 (1.78) | 17.8 (1.75) | 0.82× |
| swap rows | 47.6 (1.00) | 52.3 (1.10) | 49.2 (1.03) | 325 (6.82) | 53.6 (1.13) | 51.2 (1.08) | 54.7 (1.15) | 0.94× |
| remove row | 40.2 (1.09) | 41.5 (1.13) | 39.3 (1.07) | 44.6 (1.21) | 48.4 (1.32) | 36.8 (1.00) | 41.1 (1.12) | 0.95× |
| create many rows | 797 (1.00) | 832 (1.04) | 822 (1.03) | 1064 (1.34) | 904 (1.13) | 1139 (1.43) | 851 (1.07) | 0.99× |
| append rows to large table | 83.0 (1.00) | 87.0 (1.05) | 87.1 (1.05) | 104 (1.26) | 96.9 (1.17) | 124 (1.49) | 88.2 (1.06) | 1.00× |
| clear rows | 25.4 (1.00) | 29.4 (1.16) | 28.3 (1.11) | 52.6 (2.07) | 39.5 (1.56) | 47.4 (1.87) | 31.9 (1.26) | 0.96× |
| **weighted geometric mean** | **1.01** | **1.10** | **1.06** | **1.46** | **1.25** | **1.42** | **1.14** | **0.96×** |

Memory, median MB (the harness's figure leaves out Wasm memory; the last column adds Plasma's):

| Benchmark | vanillajs | solid-next-v2.0.4 | plasma-v0.1.0 | react-hooks-v19.2.0 | vue-v3.5.39 | angular-cf-v22.2.2 | svelte-v5.42.1 | plasma with Wasm memory | Plasma / Solid 2 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| ready memory | 0.57 | 0.74 | 0.65 | 1.19 | 0.88 | 1.61 | 0.67 | 1.77 | 2.40× |
| run memory | 1.86 | 2.90 | 1.86 | 4.41 | 3.90 | 4.56 | 2.87 | 3.80 | 1.31× |
| creating/clearing 1k rows (5 cycles) | 0.66 | 1.15 | 0.74 | 1.98 | 1.19 | 2.21 | 0.98 | 2.67 | 2.32× |

Size and first paint:

| Benchmark | vanillajs | solid-next-v2.0.4 | plasma-v0.1.0 | react-hooks-v19.2.0 | vue-v3.5.39 | angular-cf-v22.2.2 | svelte-v5.42.1 | Plasma / Solid 2 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| uncompressed size (KB) | 11.3 | 58.3 | 82.2 | 190 | 64.3 | 144 | 26.6 | 1.41× |
| compressed size (KB) | 2.5 | 20.3 | 27.3 | 51.4 | 23.3 | 44.7 | 9.7 | 1.34× |
| first paint (ms) | 58.8 | 123 | 173 | 345 | 138 | 257 | 74.4 | 1.41× |
