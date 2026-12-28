Duration, median ms, the median of 3 runs of the harness (factor against the fastest here):

| Benchmark | vanillajs | solid-v1.9.3 | solid-next-v2.0.4 | plasma-v0.1.0 | Plasma / Solid 2 |
|---|---:|---:|---:|---:|---:|
| create rows | 72.1 (1.00) | 77.6 (1.08) | 79.6 (1.10) | 78.9 (1.09) | 0.99× |
| replace all rows | 76.8 (1.00) | 83.9 (1.09) | 84.5 (1.10) | 83.3 (1.08) | 0.99× |
| partial update | 44.7 (1.03) | 45.7 (1.05) | 48.7 (1.12) | 43.6 (1.00) | 0.90× |
| select row | 10.5 (1.06) | 14.3 (1.44) | 13.5 (1.36) | 9.9 (1.00) | 0.73× |
| swap rows | 48.1 (1.00) | 54.2 (1.13) | 53.4 (1.11) | 50.1 (1.04) | 0.94× |
| remove row | 40.8 (1.04) | 42.2 (1.08) | 46.4 (1.18) | 39.2 (1.00) | 0.84× |
| create many rows | 822 (1.00) | 903 (1.10) | 887 (1.08) | 826 (1.00) | 0.93× |
| append rows to large table | 84.3 (1.00) | 86.8 (1.03) | 88.6 (1.05) | 86.8 (1.03) | 0.98× |
| clear rows | 27.2 (1.00) | 35.0 (1.29) | 30.1 (1.11) | 29.3 (1.08) | 0.97× |
| **weighted geometric mean** | **1.01** | **1.11** | **1.12** | **1.04** | **0.93×** |

Memory, median MB (the harness's figure leaves out Wasm memory; the last column adds Plasma's):

| Benchmark | vanillajs | solid-v1.9.3 | solid-next-v2.0.4 | plasma-v0.1.0 | plasma with Wasm memory | Plasma / Solid 2 |
|---|---:|---:|---:|---:|---:|---:|
| ready memory | 0.58 | 0.60 | 0.74 | 0.65 | 1.77 | 2.40× |
| run memory | 1.87 | 2.67 | 2.90 | 1.86 | 3.80 | 1.31× |
| creating/clearing 1k rows (5 cycles) | 0.66 | 0.78 | 1.18 | 0.74 | 2.67 | 2.28× |

Size and first paint:

| Benchmark | vanillajs | solid-v1.9.3 | solid-next-v2.0.4 | plasma-v0.1.0 | Plasma / Solid 2 |
|---|---:|---:|---:|---:|---:|
| uncompressed size (KB) | 11.3 | 11.5 | 58.3 | 93.4 | 1.60× |
| compressed size (KB) | 2.5 | 4.5 | 20.3 | 29.9 | 1.47× |
| first paint (ms) | 61.8 | 57.8 | 132 | 189 | 1.43× |
