# Plasma: plan and status

## Goal

Solid 2.0's runtime in Blood, compiled to WebAssembly, measured directly against Solid 2.0. Built in stages, each measured before the next; stop early if Blood clearly loses.

1. **Reactive core** vs `@solidjs/signals` 2.0.4 on the 18 P0 workloads (creation, updates, propagation, kairo). Then the rest of the reactive layer: async memos, loading and error boundaries, transitions, optimistic updates, stores and projections.
2. **DOM host**: templates, server rendering, streaming, hydration.
3. **An app** (Solid's hackernews): server render speed, hydration time and bundle size against Solid's.

## Rules

- Plasma references only Solid: names, comments, docs and benchmarks compare with Solid and nothing else.
- Benchmarks use Plasma's one documented build (README: full LTO, so the app's computations inline across the package boundary), the same for every workload, with no per-app tuning.

## Status (2026-12-27)

- Stage 1 synchronous core done: signals, memos, render and user effects, owners, cleanups, disposal, release of unowned memos.
- Stage 1 async, first part, done: async memos (`async_memo`, `ask`, `answer`, `is_pending`, `ready`) and transactions. A flush that makes async pending holds its whole update until the answer lands; superseded answers are ignored; landings apply this flush's runs first, then the held ones; creation holds too. Readers of a new flight go pending without a re-run (Solid's status propagation); dependencies are trimmed only when a pass's value commits (effect: at its apply; staged memo: at its commit; unchanged pass: when the flush commits). Not built yet: loading and error boundaries, `latest`/`isPending` over a boundary, stores and projections, stages 2 and 3.
- Optimistic writes and actions done: `optimistic(kind)` (Solid's `createOptimistic` over a computation), `action()`, `action_set(a, id, v)`, `action_done(a)`. An action's optimistic value shows from the next flush; its signal writes are held until it is done and lands; at the landing each overridden memo is re-derived on the landed world, and readers hear of it only if that differs from what they were shown. Actions over the same memo or signal are one transaction, and a later write wins (probed against Solid: `plasma/optimistic_tests.blood`). Not built: optimistic stores, an action that awaits async it started.
- **Oracle** (`bench/oracle`): random programs over signals, memos, async memos and both effect kinds, run on Solid and on Plasma, logs compared line by line. Plasma agrees on 1933 of 2000 (96.7%). The rest are programs with several transactions in flight at once: the same values, but a held effect applied in a different order relative to this flush's own, or once more. Solid 2.0.4's held-frame rules (lanes, verdicts, frame reads) are larger than this port; the oracle is the guide for closing them.
- Tests pass on the Blood interpreter (`blood test --engine vm --timeout 600`): a differential test over 300 random programs, 9 semantics tests, and every workload matching Solid's checksums. Run the workloads one per test: all of them in one test stops the interpreter (trap 7).
- **Measured (2026-12-27, Node 24, full LTO, load about 4):** Plasma takes 0.19× Solid's time (geometric mean over 19 workloads), every checksum matching. `async:transition` (1,000 render effects held across a page change) 0.09–0.10× (190 µs against 2.0 ms); `optimistic:churn` (1,000 render effects over an optimistic memo, one action per op) 0.13× (82 µs against 649 µs). Range 0.09× (kairo:avoidable) to 0.48× (createOwners). Earlier: 0.20× (18 workloads, before async), 0.25× first run.
- Async costs the synchronous core nothing measurable: Wasm A/B against the build before it, 0.990 geomean. Everything async sits behind one counter (`async_live`), with its own flush loop; a run's not-ready and asked marks are node flags, so `recompute` keeps one call of the app's `run` and LTO still inlines it.
- Hot-path work so far: flushes reuse the write and effect-queue buffers instead of allocating; recompute skips `run_cleanups`/`trim_deps` when there is nothing to do; `heap_insert` walks the owner chain only for nodes under a computation (`UNDER_COMPUTED`); `dispose_node` skips children, cleanups and dependencies a node does not have (createOwners 18% faster). Async: `join` and `list_stage` keep their fast paths inline and their slow halves cold (transition 10% fewer instructions). Tried and dropped: forcing `get` inline (no change), an intrusive heap list through the nodes (6% more instructions).
- Bench harness: `bench_run` unpacks the workload once per batch (`Bench.run_n`). `bench_has` says which of the reference list's indexes Plasma has; the driver skips the others.
- **Blood codegen trap (Wasm):** a `pub fn` taking `mut rt` that the inliner leaves out of line can copy the whole buffer it writes on every call (`__blood_buf_cow` on `Buf<Node>` in `set`, which was 72% of `propagation:avoidable`). `@inline(always)` on `set` fixed it: avoidable 0.58× of the build before. Check the Wasm for `buf_cow` calls in hot functions after changes. Also: bare `@inline` does not force anything; `@inline(always)` does.

## Design notes

- Blood stores only capture-free functions and has no trait objects, so computations are app values (an enum) run through `plasma.App<V, S>` (`run`, `apply`, `clean`). One value type `V` per runtime; the app's state `S` is where effects and cleanups write.
- A running computation is moved out of the arena while it runs and put back, so computations need not be `Copy`.
- An effect applies after every run of its compute (Solid's effects use `equals: false`); memos compare with `Eq`, or never with `memo_never_equal`.
- Wasm exports keep a workload's state in a `std.hot` box; `bench_setup` returns its handle and JS passes it back.
- Blood traps: a `match` binding is a copy (move the value out and rebuild it); no type aliases; `std.Default.default<V>()` must name its trait when `V` has several bounds; containers moved with `std.mem.replace`/`take` need `std.Storable`.
