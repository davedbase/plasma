# Stage 2: the web host against Solid's

Solid 2.0.4's web runtime (`@solidjs/web`, through `@solidjs/compiler`) against Plasma's (`web/`), the same programs on both.

Install once: `npm install` here.

## Server rendering (`ssr/`)

js-framework-benchmark's table with 1,000 rows, rendered to a string, in Node.

```sh
cd bench/web/ssr
node solid.mjs                     # compiles page.jsx for the server, renders, writes out/solid.html
blood build bench.ssr.root --emit cdylib --target wasm32-unknown-unknown --lto full -o ../../out/plasma_ssr.wasm
node plasma.mjs ../../out/plasma_ssr.wasm
```

`plasma.mjs` first checks that Plasma's page is Solid's, byte for byte. Plasma's page (`ssr/plasma/page.blood`) is written the way Solid's compiler writes its server template: static parts joined with escaped values. Plasma has no compiler, so it is written by hand. `us_to_bytes` is Solid's render plus encoding it to UTF-8, which is what a server sends; Plasma's page is UTF-8 bytes already.

## DOM (`dom/`)

js-framework-benchmark's keyed app, on Solid (`dom/solid/src/main.jsx`, the benchmark's Solid entry on Solid 2) and on Plasma (`dom/plasma/app.blood`). Its operations run in headless Chrome, driven over the DevTools protocol.

```sh
cd bench/web/dom
node solid/build.mjs
blood build bench.dom.root --emit cdylib --target wasm32-unknown-unknown --lto full -o ../../out/plasma_dom.wasm
node lab.mjs --check                 # each app's DOM after each operation
node lab.mjs --jfb-time              # click to paint, from a trace (js-framework-benchmark's measure)
node lab.mjs --metrics               # script, style and layout CPU time per operation
```

The lab also takes `--rounds N`, `--runs N` and `--apps solid,plasma,solid-aa,plasma-aa`. An `-aa` app is the same files served under another name, which measures the harness's own noise. Other modes are `--counts`, `--dom` (the DOM each app builds), `--trace "swap rows"`, `--profile` and `--jfb-memory`.

Pause anything else that uses the CPU first: timings are only meaningful on an idle machine.
