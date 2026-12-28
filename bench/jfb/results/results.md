Duration, median ms (factor against the fastest here):

| Benchmark | vanillajs | solid-v1.9.3 | solid-next-v2.0.4 | plasma-v0.1.0 | Plasma / Solid 2 |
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

Memory, median MB (the harness's figure leaves out Wasm memory; the last column adds Plasma's):

| Benchmark | vanillajs | solid-v1.9.3 | solid-next-v2.0.4 | plasma-v0.1.0 | plasma with Wasm memory | Plasma / Solid 2 |
|---|---:|---:|---:|---:|---:|---:|
| ready memory | 0.56 | 0.60 | 0.74 | 0.65 | 1.78 | 2.41× |
| run memory | 1.86 | 2.67 | 2.90 | 1.86 | 4.49 | 1.55× |
| creating/clearing 1k rows (5 cycles) | 0.66 | 0.78 | 1.18 | 0.74 | 3.36 | 2.85× |

Size and first paint:

| Benchmark | vanillajs | solid-v1.9.3 | solid-next-v2.0.4 | plasma-v0.1.0 | Plasma / Solid 2 |
|---|---:|---:|---:|---:|---:|
| uncompressed size (KB) | 11.3 | 11.5 | 58.3 | 90.6 | 1.55× |
| compressed size (KB) | 2.5 | 4.5 | 20.3 | 29.0 | 1.43× |
| first paint (ms) | 61.8 | 55.9 | 132 | 212 | 1.60× |
