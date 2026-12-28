Duration, median ms, the median of 3 runs of the harness (factor against the fastest here):

| Benchmark | vanillajs | solid-v1.9.3 | solid-next-v2.0.4 | plasma-v0.1.0 | Plasma / Solid 2 |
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

Memory, median MB (the harness's figure leaves out Wasm memory; the last column adds Plasma's):

| Benchmark | vanillajs | solid-v1.9.3 | solid-next-v2.0.4 | plasma-v0.1.0 | plasma with Wasm memory | Plasma / Solid 2 |
|---|---:|---:|---:|---:|---:|---:|
| ready memory | 0.58 | 0.60 | 0.74 | 0.65 | 1.78 | 2.40× |
| run memory | 1.87 | 2.67 | 2.90 | 1.86 | 4.49 | 1.55× |
| creating/clearing 1k rows (5 cycles) | 0.66 | 0.78 | 1.18 | 0.70 | 3.32 | 2.83× |

Size and first paint:

| Benchmark | vanillajs | solid-v1.9.3 | solid-next-v2.0.4 | plasma-v0.1.0 | Plasma / Solid 2 |
|---|---:|---:|---:|---:|---:|
| uncompressed size (KB) | 11.3 | 11.5 | 58.3 | 90.6 | 1.55× |
| compressed size (KB) | 2.5 | 4.5 | 20.3 | 29.0 | 1.43× |
| first paint (ms) | 61.8 | 57.8 | 132 | 212 | 1.60× |
