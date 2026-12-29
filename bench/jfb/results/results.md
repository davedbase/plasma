Duration, median ms, the median of 4 runs of the harness (factor against the fastest here):

| Benchmark | vanillajs | solid-v1.9.3 | solid-next-v2.0.4 | plasma-v0.1.0 | Plasma / Solid 2 |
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

Memory, median MB (the harness's figure leaves out Wasm memory; the last column adds Plasma's):

| Benchmark | vanillajs | solid-v1.9.3 | solid-next-v2.0.4 | plasma-v0.1.0 | plasma with Wasm memory | Plasma / Solid 2 |
|---|---:|---:|---:|---:|---:|---:|
| ready memory | 0.57 | 0.60 | 0.74 | 0.65 | 1.78 | 2.41× |
| run memory | 1.87 | 2.67 | 2.90 | 1.86 | 3.80 | 1.31× |
| creating/clearing 1k rows (5 cycles) | 0.66 | 0.78 | 1.17 | 0.73 | 2.67 | 2.28× |

Size and first paint:

| Benchmark | vanillajs | solid-v1.9.3 | solid-next-v2.0.4 | plasma-v0.1.0 | Plasma / Solid 2 |
|---|---:|---:|---:|---:|---:|
| uncompressed size (KB) | 11.3 | 11.5 | 58.3 | 82.2 | 1.41× |
| compressed size (KB) | 2.5 | 4.5 | 20.3 | 27.3 | 1.34× |
| first paint (ms) | 59.0 | 59.3 | 130 | 177 | 1.36× |
