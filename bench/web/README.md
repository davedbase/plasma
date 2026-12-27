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

## Features (`features/`)

The DOM host beyond templates and lists, on Solid 2.0.4 (`features/solid/src/main.jsx`) and on Plasma (`features/plasma/app.blood`), checked against each other:

- **A form:**
  - an input's value, read on `input` and written back as a property;
  - Enter on `keydown`;
  - a checkbox's `checked` on `change` (not delegated);
  - a class object and a style object;
  - focus through a ref;
  - a keyed list;
  - a `disabled` attribute.
- **`<Dynamic>`:** by tag name, with spread props that change without making the element again (a handler among them), and by component.
- **A spread whose bag changes.**
- **A `<Portal>`** into a mount outside the app's root, inside a `<Show>`. Clicks in it must reach the handler of the section it sits in.
- **Handler flags:** a handler that calls `preventDefault`, and one that stops propagation.

```sh
cd bench/web/features
node solid/build.mjs
blood build bench.features.root --emit cdylib --target wasm32-unknown-unknown --lto full -o ../../out/features.wasm
node check.mjs           # --show prints Solid's state after each step
```

`check.mjs` drives both pages in headless Chrome with real input: CDP mouse clicks, typed text and keys. After each of its 27 steps it compares:
- the DOM of the app's root and of the portal's mount, in a canonical form (Solid's comment markers and empty text nodes left out, attributes sorted, class and style compared as sets);
- the handlers' log;
- which element has focus;
- the input's value and the checkbox's checked;
- the location's hash.

