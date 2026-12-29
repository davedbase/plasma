# How Plasma's API differs from Solid's

[Back to the README](../README.md)

## Computations are values, not closures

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

- Each runtime has one value type (`V`, often an enum) and the app's own state (`S`), which effects' apply halves and cleanups may change.
- `uses_async` says whether the app uses the async layer (async memos, optimistic writes, actions, boundaries, thrown errors). An app that answers `false` can't make any of those (it asserts), and in return its build leaves the layer out. The DOM benchmark app's Wasm is 77 KB with that answer, against 177 KB with `true`.

## An app between calls

In JS, an app's closures keep it alive. A Wasm module is called into by its host, export by export, and Blood has no module-level state, so an app lives in a box whose handle the host holds. `plasma.keep` makes the box, and each export takes the app out with `plasma.take` and gives it back with `plasma.put`:

```blood
pub struct App { rt: plasma.Runtime<Kind, Val, State> }

priv const BOX: std.hot.BoxKey<App> = std.hot.box_key<App>()

@export("app_start")
pub fn app_start() -> u64 { plasma.keep(App { rt: start() }, BOX) }

@export("app_event")
pub fn app_event(handle: u64, handler: u32, data: u32) {
    let (lease, app) = plasma.take(handle, BOX)
    on_event(mut app.rt, handler, data)
    app.rt.flush()
    plasma.put(move lease, move app)
}
```

- The box is `std.hot`'s. Its own `box_take` and `box_put` work out the box's type tag, a BLAKE3 hash, on every call; the key, a `const`, is worked out when the module is built. That is about 3.4 KB less Wasm and a hash less per call.
- A handle that isn't a live box of the key's type traps, and so does one already taken: a call into the app from inside one of its own calls.

## Async memos

An async memo has no promise to return. Its run asks, keeps the ticket, and the app answers it later. Until then the memo is pending, and a flush that made it pending is held until the answer lands, as in Solid:

```blood
.Data(page) => {
    let v = rt.get(page)
    rt.state.ticket = rt.ask()   // later: rt.answer(ticket, value); rt.flush()
    v
}
```

- `rt.async_memo(kind)` makes one.
- `rt.ready()` says whether the run has read only ready values so far. A run that read a pending one asks nothing, just as Solid's stops at that read.
- `rt.refresh(id)` is Solid's `refresh`. An answer equal to the value the memo had re-runs nothing.

## `isPending` and `latest`

Solid's `isPending` and `latest` are `rt.pending(id)` and `rt.latest(id)`, both tracked.

- `pending` says whether a value waits on a change in flight (a write held with a transaction, or a new question of an async memo it derives from), while the value before it shows. A value with nothing yet is loading, not pending.
- `latest` reads the newest value, where `get` serves an effect the one on screen.
- As in Solid, what reads either shows ahead of a held update: it is served the values on screen, holds nothing, and re-runs when its answer flips. `plasma/verdict_tests.blood` checks 13 programs against Solid's.
- `rt.is_pending(id)` is the untracked look at a node's flag.

## Actions

Actions have no generators:

- `let a = rt.action()` opens one.
- `rt.action_set(a, id, v)` writes as part of it. To an `rt.optimistic(kind)` memo, the write shows from the next flush; to a signal, it is held until the action lands.
- `rt.action_done(a)` ends it, so its transaction can land.
- `rt.action_refresh(a, id)` asks an async memo again as part of an action.

An action that awaits async writes after its wait, then ends. What `action_set` writes to a signal takes a flush round of its own, and its readers re-run in the action's transaction. So an async memo over it asks there, and the action lands once that is answered, with its guesses going at the same time.

## Optimistic stores

Optimistic stores are `rt.optimistic_store(data)` and `rt.optimistic_projection(kind, data)`: Solid's `createOptimisticStore` over data and over a function.

- An action guesses with `rt.action_store_set(a, st, k, v)`, `rt.action_store_push(a, st, item)` and `rt.action_store_remove(a, st, k)`. The guess shows from the next flush.
- When the action lands, each leaf and each list it changed is the store's own again.
- A projection's writes go beneath the guess while it stands.
- Any other write to an optimistic store is dropped, as Solid's goes as soon as it comes.

`plasma/opt_store_tests.blood` and `plasma/action_async_tests.blood` check these against Solid's, flush by flush.

## Errors and loading boundaries

Errors have no exceptions: a run calls `rt.throw_error(msg)` and returns.

- `let b = rt.error_boundary(content, fallback)` (or `rt.loading_boundary`) takes two computations. The app's reader of the boundary returns `rt.boundary_show(b)`: the content's value, or the fallback's while the fallback shows.
- The fallback reads the error with `rt.caught(b)`. `rt.reset(b)` re-runs what threw. Errors no boundary caught are in `rt.uncaught()`.
- Solid's `<Loading on={...}>` is `rt.arm(b)`, called from a computation over what `on` reads, made outside the boundary. In that flush, anything pending under the boundary takes it back to its fallback until the content is ready.
- As in Solid, an effect run behind a fallback that shows is held, since its content is not on screen. It goes in once the content shows, with the latest value.

`plasma/loading_on_tests.blood` and `plasma/error_hold_tests.blood` check both against Solid's.

## Stores

Stores have no proxies. A store holds `plasma.Data<V>`:

- `Leaf(v)`;
- `Tree([...])`, for a record or a list matched by position;
- `Keyed([...])`, for a list of records matched by key.

A record's fields are its slots in order.

| Solid | Plasma |
|---|---|
| reading into a record or list | `rt.store_at(st, k)` (tracked) |
| reading a leaf | `rt.store_get(st, k)` (tracked) |
| a list's length | `rt.store_len(st)` (tracked) |
| writing | `rt.store_set`, `store_push`, `store_remove` |
| `reconcile(data, "id")` | `rt.reconcile(st, data, key)`, the key as a slot index |
| `createProjection` | `rt.projection(kind, data)`; its run writes `rt.draft()` with `rt.draft_set` |
| freed with the garbage | `rt.store_free(st)` |
