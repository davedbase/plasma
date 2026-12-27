# Plasma: plan and status

## Goal

Solid 2.0's runtime in Blood, compiled to WebAssembly, measured directly against Solid 2.0. Built in stages, each measured before the next; stop early if Blood clearly loses.

1. **Reactive core** vs `@solidjs/signals` 2.0.4 on the 18 P0 workloads (creation, updates, propagation, kairo). Then the rest of the reactive layer: async memos, loading and error boundaries, transitions, optimistic updates, stores and projections.
2. **DOM host**: templates, server rendering, streaming, hydration.
3. **An app** (Solid's hackernews): server render speed, hydration time and bundle size against Solid's.

## Rules

- Plasma references only Solid: names, comments, docs and benchmarks compare with Solid and nothing else.
- Benchmarks use Plasma's one documented build (README: full LTO, so the app's computations inline across the package boundary), the same for every workload, with no per-app tuning.

## Status (2026-12-26)

- Stage 1 synchronous core done: signals, memos, render and user effects, owners, cleanups, disposal, release of unowned memos.
- Tests pass on the Blood interpreter (`blood test --engine vm --timeout 600`): a differential test over 300 random programs, 9 semantics tests, and all 18 workloads matching Solid's checksums. Run the workloads one per test: all 18 in one test stops the interpreter (trap 7).
- **Measured (2026-12-26, Node 24, full LTO):** Plasma takes 0.20× Solid's time (geometric mean over the 18 workloads), every checksum matching. Range: 0.10× (kairo:avoidable) to 0.53× (createOwners, about 0.43× after the dispose fix below); creation is the weakest group, kairo the strongest (0.10–0.14×). First run, before the hot-path work below and without full LTO: 0.25×.
- Hot-path work so far: flushes reuse the write and effect-queue buffers instead of allocating; recompute skips `run_cleanups`/`trim_deps` when there is nothing to do; `heap_insert` walks the owner chain only for nodes under a computation (`UNDER_COMPUTED`); `dispose_node` skips children, cleanups and dependencies a node does not have (createOwners 18% faster). Tried and dropped: forcing `get` inline (no change), an intrusive heap list through the nodes (6% more instructions).
- Not built yet: the async layer, stores, everything in stages 2 and 3.

## Design notes

- Blood stores only capture-free functions and has no trait objects, so computations are app values (an enum) run through `plasma.App<V, S>` (`run`, `apply`, `clean`). One value type `V` per runtime; the app's state `S` is where effects and cleanups write.
- A running computation is moved out of the arena while it runs and put back, so computations need not be `Copy`.
- An effect applies after every run of its compute (Solid's effects use `equals: false`); memos compare with `Eq`, or never with `memo_never_equal`.
- Wasm exports keep a workload's state in a `std.hot` box; `bench_setup` returns its handle and JS passes it back.
- Blood traps: a `match` binding is a copy (move the value out and rebuild it); no type aliases; `std.Default.default<V>()` must name its trait when `V` has several bounds; containers moved with `std.mem.replace`/`take` need `std.Storable`.
