# Plasma

Solid 2.0's reactive runtime in [Blood](https://github.com/anomalyco/blood), compiled to WebAssembly, measured against Solid 2.0 directly.

> Early work. Blood itself is pre-alpha (v0.0.24).

## Layout

| Folder | Contents |
|---|---|
| `plasma/` | The reactive core: signals, memos, render and user effects, owners, cleanups, disposal; async memos with the transactions that hold a flush until its async lands; optimistic memos and actions; stores, projections and reconcile; error and loading boundaries. Same semantics as `@solidjs/signals` |
| `bench/` | The workloads as Wasm exports, and `bench/js`, which runs them on `@solidjs/signals` 2.0.4 and on Plasma in the same V8 |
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
}
```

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
