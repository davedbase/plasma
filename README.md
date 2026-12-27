# Plasma

Solid 2.0's reactive runtime in [Blood](https://github.com/anomalyco/blood), compiled to WebAssembly, measured against Solid 2.0 directly.

> Early work. Blood itself is pre-alpha (v0.0.24).

## Layout

| Folder | Contents |
|---|---|
| `plasma/` | The reactive core: signals, memos, render and user effects, owners, cleanups, disposal; async memos with the transactions that hold a flush until its async lands; optimistic memos and actions; stores, projections and reconcile; error and loading boundaries. Same semantics as `@solidjs/signals` |
| `bench/` | The workloads as Wasm exports, and `bench/js`, which runs them on `@solidjs/signals` 2.0.4 and on Plasma in the same V8 |
| `web/` | The web host: `Html` (server rendering, escaped as Solid escapes), `Dom` (templates, stamps, writes, delegated events, keyed reconcile, hydration by template shape) and `List` (Solid's keyed `<For>`); `web/js/plasma-web.js` is its JS half |
| `web/host/` | The DOM host's one import (`web_apply`) and `plasma.web.flush`, for apps that run in a browser; apart, so the rest of `web/` builds and tests on any target |
| `bench/web/` | Stage 2 against Solid's web runtime: server rendering, js-framework-benchmark's keyed app in headless Chrome, and hydration (see its README) |
| `bench/hackernews/` | Stage 3: Solid's hackernews example against the same app on Plasma (server, hydration, client navigation; see its README) |
| `bench/oracle/` | A differential test of the async layer: random programs run on Solid and on Plasma, effect logs compared line by line |

## How it differs from Solid's API

Blood stores only functions that capture nothing and has no trait objects, so a computation can't be a closure. An app names its computations as values of its own type (usually an enum whose variants carry the nodes they read) and runs them through the `plasma.App` trait:

```blood
@derive(Copy)
enum Calc {
    Plus { src: plasma.Id, k: i64 }
    Add { a: plasma.Id, b: plasma.Id }
}

impl plasma.App<i64, State> for Calc {
    fn run(k: Self, mut rt: plasma.Runtime<Calc, i64, State>) -> i64 {
        match k {
            .Plus { src, k } => rt.get(src) + k,
            .Add { a, b } => rt.get(a) + rt.get(b),
        }
    }
    fn apply(_k: Self, mut _rt: plasma.Runtime<Calc, i64, State>, _value: i64) {}
    fn clean(_k: Self, mut _rt: plasma.Runtime<Calc, i64, State>) {}
    fn uses_async() -> bool { false }
}
```

`uses_async` says whether the app uses the async layer (async memos, optimistic writes, actions, boundaries, thrown errors). An app that answers `false` can't make any of those (it asserts), and in return its build leaves the layer out. The DOM benchmark app's Wasm is 92 KB with that answer, against 130 KB with `true`.

Each runtime has one value type (`V`, often an enum) and the app's own state (`S`), which effects' apply halves and cleanups may change.

An async memo has no promise to return either. Its run asks, keeps the ticket, and the app answers it later. Until then the memo is pending, and a flush that made it pending is held until the answer lands, as in Solid:

```blood
.Data(page) => {
    let v = rt.get(page)
    rt.state.ticket = rt.ask()   // later: rt.answer(ticket, value); rt.flush()
    v
}
```

`rt.async_memo(kind)` makes one. `rt.ready()` says whether the run has read only ready values so far; a run that read a pending one asks nothing, just as Solid's stops at that read.

Actions have no generators either: `let a = rt.action()` opens one, `rt.action_set(a, id, v)` writes as part of it (to an `rt.optimistic(kind)` memo: shown from the next flush; to a signal: held until the action lands) and `rt.action_done(a)` ends it, so its transaction can land.

Errors have no exceptions: a run calls `rt.throw_error(msg)` and returns. `let b = rt.error_boundary(content, fallback)` (or `rt.loading_boundary`) takes two computations, and the app's reader of the boundary returns `rt.boundary_show(b)`: the content's value, or the fallback's while the fallback shows. The fallback reads the error with `rt.caught(b)`; `rt.reset(b)` re-runs what threw; errors no boundary caught are in `rt.uncaught()`.

Stores have no proxies: a store holds `plasma.Data<V>` (`Leaf(v)`, `Tree([...])` for a record or a list matched by position, `Keyed([...])` for a list of records matched by key), and a record's fields are its slots in order. `rt.store_at(st, k)` reads into a record or list, `rt.store_get(st, k)` reads a leaf, `rt.store_len(st)` a list's length, all tracked; `rt.store_set`, `store_push`, `store_remove` write. `rt.reconcile(st, data, key)` is Solid's `reconcile(data, "id")` with the key as a slot index, and `rt.projection(kind, data)` is `createProjection`: its run writes `rt.draft()` with `rt.draft_set`. Stores are freed with `rt.store_free(st)` (Solid's go with the garbage).

## The web host

Wasm can't touch the DOM, so an update writes a frame: op words, plus the text they name, in Wasm memory. At the end of each call into Wasm, the frame goes to JS in one import call (two slices, no copy), and `plasma-web.js` applies it. Nodes are slots in JS's node array. A template is parsed once, and `dom.stamp(tpl)` clones it; the template's holes take the slots after the clone's own. A list is a `plasma.web.List`: `list.update(rt, keys, build_row)` maps the rows by key, each under its own owner, and `dom.reconcile(parent, list.last, list.nodes, ...)` moves the DOM. Events are delegated, as in Solid: `dom.handler(slot, event, handler, data)`, and JS calls the app's dispatch export.

To hydrate, the app runs as it would to render, with `dom.hydrate(root)` first: each stamp then claims the server's next node instead of cloning, and finds its holes by the same paths. So the server's HTML needs no hydration keys, only the templates' shapes. Writes and inserts are dropped until `dom.hydrated()`; handlers and effects are kept. `bench/web/dom/plasma/app.blood` and `bench/web/hydrate/plasma/app.blood` are the worked examples.

A view with nothing reactive in it can be written as HTML with the same `Html` writers the server uses: `dom.html_begin()` answers an `Html` writing straight into the frame's text, and `dom.html_end(slot, at, h)` sets it as the element's `innerHTML`. `bench/hackernews/plasma/client/client.blood` hydrates by claiming only what can change (the nav's links and the page's container) and writes each navigated view that way.

## Check and test

```sh
blood check
blood test --engine vm --timeout 600   # without Clang; native needs Clang 16+

# The async oracle: build the interpreter, then compare 2000 random programs.
blood build oracle.main --release -o /tmp/oracle
cd bench/oracle && node diff.mjs /tmp/oracle 2000   # ORACLE_CACHE=<dir> keeps Solid's logs
```

## Benchmarks

Needs Clang 16+ and `wasm-ld`.

```sh
blood build bench.plasma.root --emit cdylib --target wasm32-unknown-unknown --lto full -o bench/out/plasma_bench.wasm
cd bench/js && npm ci && node driver.mjs ../out/plasma_bench.wasm
```
