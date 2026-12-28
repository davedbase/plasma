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

`plasma.mjs` first checks that Plasma's page is Solid's, byte for byte. Plasma's page (`ssr/plasma/page.blood`) is written the way Solid's compiler writes its server template: static parts joined with escaped values. Its markup comes from `probe/probe.tpl`, through Plasma's template compiler (`tools/tpl.mjs`), and the hydration page claims it with the same module's templates. `us_to_bytes` is Solid's render plus encoding it to UTF-8, which is what a server sends; Plasma's page is UTF-8 bytes already.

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
- **Selects:** a value whose option comes later, a `multiple` select's value (a list) that waits for its options until the user changes the selection, `multiple` set on a select whose markup marks two options selected, and an `xlink:href`. Solid's compiler puts the section's props in one effect, which sets both values again whenever it runs; Plasma's app does the same.
- **Handler flags:** a handler that calls `preventDefault`, and one that stops propagation.

```sh
cd bench/web/features
node solid/build.mjs
blood build bench.features.root --emit cdylib --target wasm32-unknown-unknown --lto full -o ../../out/features.wasm
node check.mjs           # --show prints Solid's state after each step
```

`check.mjs` drives both pages in headless Chrome with real input: CDP mouse clicks, typed text and keys. After each of its 38 steps it compares:
- the DOM of the app's root and of the portal's mount, in a canonical form (Solid's comment markers and empty text nodes left out, attributes sorted, class and style compared as sets);
- the handlers' log;
- which element has focus;
- the input's value, the checkbox's checked, and each select's selected options;
- the location's hash.

## TodoMVC (`todomvc/`)

TodoMVC to [its spec](https://github.com/tastejs/todomvc/blob/master/app-spec.md) and markup (`todomvc-app-css`), on Solid 2.0.4 (`todomvc/solid/src/main.jsx`) and on Plasma (`todomvc/plasma/app.blood`):

- **Solid's** is written as a Solid 2 app is: a store of todos, a keyed `<For>` over the filtered ones, `<Show>` for the main section, footer, clear button and edit input, and a class object per row.
- **Plasma's** has a signal per todo field, a version signal for the list, a memo of how many are left, `Swap` for the `<Show>`s and `List` for the `<For>`.
- **Rendering:** both render once per task. A handler's writes wait for a flush queued as a microtask: Solid 2 does this itself; Plasma's `main.js` queues `app_flush`.

```sh
cd bench/web/todomvc
node solid/build.mjs     # PLAIN=1 for an unminified build, to read errors by
blood build bench.todomvc.root --emit cdylib --target wasm32-unknown-unknown --lto full -o ../../out/todomvc.wasm
node lab.mjs --check     # --show prints each step's state
node lab.mjs             # --samples 20 --rounds 4 --items 100 --settle 1500
```

**`--check`** goes through the spec's interactions with CDP's mouse, typed text and keys: add (and an empty Enter), complete, the three filters, toggle all, edit by double click (Enter, Escape, emptied, focus out), clear completed, and destroy on hover. After each step it compares:
- the DOM, in a canonical form;
- which element has focus;
- the location's hash;
- the new todo's and the edit input's values;
- every checkbox's `checked`;
- any page error.

**Timed** runs Speedometer's three TodoMVC steps on one page, as Speedometer dispatches them: add N (each with its value set, then `input` and `keydown` Enter), complete each, delete each. Each step is timed from its start until the app has rendered (both render in a microtask) and the browser has done style and layout (forced). It leaves out:
- **the wait for the next vsync,** 0 to 17 ms, which Speedometer's async measure holds;
- **a tracer's cost,** which the DOM lab's measure would add, and not equally to both apps;
- **paint,** which is the browser's, the same for the same DOM.

The first round on a fresh page is cold, as in Speedometer; rounds 2 on are warm.

On 2026-12-27, with medians of 20:

| step | Solid cold | Plasma cold | | Solid warm | Plasma warm | |
|---|---|---|---|---|---|---|
| add 100 | 19.1 ms | 16.5 ms | 0.86× | 6.5 ms | 4.6 ms | 0.71× |
| complete 100 | 12.2 ms | 6.1 ms | 0.50× | 6.2 ms | 3.8 ms | 0.61× |
| delete 100 | 10.4 ms | 2.5 ms | 0.24× | 7.0 ms | 1.4 ms | 0.20× |
| all three | 42.5 ms | 24.8 ms | 0.58× | 19.7 ms | 9.6 ms | 0.49× |

The cold add varies most from run to run: 0.73× to 0.86× of Solid's time.


## Templates (`templates/`)

The template compiler's check (`tools/tpl.mjs`; see [Templates](../../docs/web.md#templates)). `templates/plasma/cases.tpl` holds a template for each shape: text holes alone, between static text and side by side, numbers, value, optional and boolean attributes, refs, and children both as an element's only child and between siblings. Each of 12 cases writes the markup the generated server writers write into one element and claims it, and stamps the same templates fresh into another with the same values. The two DOMs, compared without comments, must be the same, and again after new values, and a new child in each children hole, go in through both sides' slots. The values include empty text and `None`.

```sh
node tools/tpl.mjs bench/web/templates/plasma/cases.tpl
blood build bench.templates.root --emit cdylib --target wasm32-unknown-unknown --lto full -o bench/out/templates.wasm
node bench/web/templates/check.mjs
```

## Streaming (`stream/`)

Several loading boundaries in one page, nested ones, and `<Reveal>` groups, streamed by Solid 2's `renderToStream` and by Plasma (`web/stream.blood`, `web/reveal.blood`; see [Streaming](../../docs/streaming.md)). `stream/scenarios.mjs` writes each page as a spec that both sides read. `S(...)`, `SC(...)`, `T(...)` and `N(...)` are groups: sequential, sequential and collapsed, together and natural. A letter is a boundary whose content waits for that letter's data, `b[...]` is what b's content holds, and `b*` a content that uses a stylesheet, which the harness holds until its turn. Solid's side compiles every page's JSX once, with Solid's compiler. Plasma's (`stream/plasma/app.blood`) writes the page from the spec and is told of each piece of data as it comes.

`check.mjs` streams each page from both servers to headless Chrome, with the data coming one piece at a time in every order. After the shell and after each piece, it compares what the page shows: the DOM without templates, scripts, comments and attributes. It also counts what each server sent for each page's first order. Solid's pages carry hydration keys and data, which Plasma's bench page has none of, so only the scripts that put the parts in place compare like for like.

```sh
blood build bench.stream.root --emit cdylib --target wasm32-unknown-unknown --lto full -o bench/out/stream.wasm
node bench/web/stream/check.mjs           # --show prints every state, --bytes each page's sizes
```

## Islands (`islands/`)

A page that is the server's markup with three islands in it: two counters and a picker, with a 200-row static table between them. On Solid 2 it is a `<NoHydration>` page with `<Hydration>` islands, each hydrated by `hydrate` with its `renderId`. On Plasma it uses `web/islands.blood`. Each island's component and props come from a payload after it, and each client holds only the islands' components: `islands.jsx` on Solid, `plasma/app/islands.tpl` and `plasma/client/client.blood` on Plasma. `page.jsx` and `plasma/server/page.blood` write the page.

`check.mjs` checks three things: both servers write the same page, hydrating writes nothing to the DOM, and 11 clicks give the same DOM on both. It compares the DOM in a canonical form, without comments, hydration keys or payload scripts. It then times the hydration over fresh page loads and prints both clients' sizes.

```sh
node bench/web/islands/plasma/build.mjs   # bench/out/islands_server.wasm and islands_client.wasm
node bench/web/islands/check.mjs          # --runs N --rounds N
```
