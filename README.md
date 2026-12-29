<p align="center"><img src="docs/banner.png" alt="Plasma: a SolidJS clone written in Blood. Fine-grained signals, no virtual DOM." width="100%"></p>

# Plasma

Solid 2.0's reactive runtime in [Blood](https://github.com/anomalyco/blood), compiled to WebAssembly and measured against Solid 2.0 directly.

> Early work. Blood itself is pre-alpha (v0.0.24).

## Key benchmarks

Plasma against Solid 2.0.4, in the same Node or Chrome on the same machine. Below 1× means Plasma is faster or smaller.

| | Solid 2.0.4 | Plasma | Plasma / Solid |
|---|---:|---:|---:|
| **Reactive core**, 30 workloads (geometric mean) | | | **0.136×** |
| Server render, a 1,000-row table | 288 µs | 81 µs | 0.28× |
| Hydrating that page | 11.7 ms | 2.0 ms | 0.17× |
| js-framework-benchmark, its own harness: weighted geometric mean | 1.10 | 1.06 | 0.96× |
| js-framework-benchmark: memory after 1,000 rows, with Wasm memory | 2.90 MB | 3.80 MB | 1.31× |
| TodoMVC, 100 items, warm | 20.4 ms | 9.7 ms | 0.48× |
| Hackernews story page, server render | 26.0 ms | 0.97 ms | 0.04× |
| Hackernews story page, bytes sent (brotli) | 238.2 KB | 205.3 KB | 0.86× |
| Hackernews story page with its data 100 ms away, view painted | 328 ms | 144 ms | 0.44× |
| Hackernews with server components: the story's answer, server render | 15.9 ms | 0.45 ms | 0.03× |
| Hackernews with server components: the client's scripts (brotli) | 45.4 KB | 3.0 KB | 0.07× |
| That page's hydration data serialized: seroval against Transfusion | 4,926 µs | 624 µs | 0.13× |

js-framework-benchmark's own results table, with Plasma beside Solid 2.0.4, four of the most popular frameworks and vanillajs, the benchmark's hand-written baseline (2026-12-29, each cell the middle of three runs):

<p><img src="docs/jfb-results.png" alt="js-framework-benchmark's results table: duration, memory, and size and first paint for vanillajs, Plasma, Solid 2.0.4, Svelte, Vue, Angular and React" width="694"></p>

Overall, Plasma is the fastest of the six frameworks, 5% behind vanillajs. It downloads more than Solid 2, Svelte and Vue, and paints later than they do. The table's memory rows leave out Wasm memory, which flatters Plasma: with it, Plasma's run memory is 3.80 MB, against 2.90 for Solid 2, 2.87 for Svelte, 3.90 for Vue, 4.41 for React and 4.56 for Angular. Every figure and the method: [bench/jfb](bench/jfb/README.md).

The reactive core, by kind of workload:

| Workloads | Plasma / Solid |
|---|---:|
| Creating signals, memos, effects and owners (6) | 0.21–0.47× |
| Updates and propagation (4) | 0.14–0.17× |
| Kairo's graph shapes (8) | 0.08–0.14× |
| Stores (10) | 0.01–0.81× |
| Async transitions and optimistic updates (2) | 0.09–0.11× |

Every core workload's checksum matches Solid's, and the server-rendered table is Solid's page byte for byte.

**[All results, with the method and notes →](docs/benchmarks.md)**

## What's here

| Folder | Contents |
|---|---|
| `plasma/` | The reactive core, with the same semantics as `@solidjs/signals`: signals, memos, effects, owners, async memos and transactions, optimistic memos and stores, actions, stores and projections, error and loading boundaries |
| `web/` | The web host: server rendering, the DOM host, keyed lists, `<Show>`, `<Switch>`, `<Dynamic>`, portals, hydration, islands, server components, [Transfusion](docs/transfusion.md) and [streaming](docs/streaming.md). `web/js/plasma-web.js` is its JS half |
| `web/host/` | The DOM import for apps that run in a browser, kept apart so the rest of `web/` builds on any target |
| `tools/` | `tpl.mjs`, the template compiler, and `json.mjs`, which writes Transfusion readers and writers from an app's types |
| `bench/` | The core's workloads, and `bench/js`, which runs them on Solid and on Plasma |
| `bench/web/` | The web host against Solid's: server rendering, the keyed app, hydration, forms and portals, TodoMVC, templates, streaming and islands |
| `bench/jfb/` | js-framework-benchmark's own harness, with Plasma's entry beside Solid 2, Svelte, Vue, Angular, React and vanillajs |
| `bench/hackernews/` | Solid's hackernews examples, the SPA and the server-components one, against the same apps on Plasma |
| `bench/transfusion/` | Transfusion against seroval |
| `bench/oracle/` | Random programs run on Solid and on Plasma, their effect logs compared line by line |

[NOTES.md](NOTES.md) has the plan, the status and what each stage found.

## Writing an app

Blood stores only functions that capture nothing, and has no trait objects, so a computation can't be a closure. An app names its computations as values of its own type, usually an enum, and runs them through the `plasma.App` trait:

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

| Solid | Plasma |
|---|---|
| `createSignal`, `createMemo`, `createEffect`, `createRenderEffect` | `rt.signal(v)`, `rt.memo(kind)`, `rt.effect(kind)`, `rt.render_effect(kind)` |
| an async memo | `rt.async_memo(kind)`: its run calls `rt.ask()`, and the app answers later |
| `isPending`, `latest` | `rt.pending(id)`, `rt.latest(id)` |
| actions | `rt.action()`, `rt.action_set(a, id, v)`, `rt.action_done(a)` |
| `createOptimistic`, `createOptimisticStore` | `rt.optimistic(kind)`, `rt.optimistic_store(data)` |
| `createStore`, `reconcile`, `createProjection` | `rt.store(data)`, `rt.reconcile(st, data, key)`, `rt.projection(kind, data)` |
| error boundaries, `<Loading>` | `rt.error_boundary(content, fallback)`, `rt.loading_boundary(content, fallback)` |

**[How each of these works →](docs/api.md)**

## The web host

Wasm can't touch the DOM, so each update writes a frame of DOM operations into Wasm memory, and `plasma-web.js` applies it in one call. Templates are compiled from HTML with named holes by `tools/tpl.mjs`. Hydration claims the server's nodes by the templates' shapes, so the server's HTML needs no hydration keys. A page can also be islands, as with Solid's `<NoHydration>` and `<Hydration>`: the server's markup, with parts that hydrate each on their own and a client that holds only their code. Or it can have server components, as Solid 2's frames: markup from a server function that the client morphs toward each new answer, with slots its own components fill. Forms, spreads, `<Dynamic>` and portals are checked against Solid's in Chrome, step by step. An app is one Wasm module; `tools/split.mjs` can split it in two by what its pages run as they load, as an opt-in step after the build.

**[The web host in detail →](docs/web.md)**

## Server components

These are Solid 2's server components, which Solid calls frames. A server function answers markup, and the browser never gets its code. On each new answer, the client updates the page's frame in place. What the client's own components put in its slots lives on. Going back to a screen puts back the one the client kept, with no request. The browser's half is a module of its own, so other apps load none of it.

### Against Solid's hackernews example

Solid's `examples/hackernews` makes every screen a server component. Plasma's twin serves the same data, and each page and each screen's answer is the same markup as Solid's. Measured on 2026-12-28:

| Story page, 1,406 comments | Solid 2.0.4 | Plasma | Plasma / Solid |
|---|---:|---:|---:|
| The story's answer to a navigation, server render | 15.9 ms | 0.45 ms | 0.03× |
| The page, server render | 17.8 ms | 0.46 ms | 0.03× |
| The answer, sent (brotli) | 186.3 KB | 184.5 KB | 0.99× |
| The client's scripts (brotli) | 45.4 KB | 3.0 KB | 0.07× |
| Navigating to it, nothing cached | 238 ms | 197 ms | 0.83× |
| Navigating to it, the answer in the HTTP cache | 218 ms | 211 ms | 0.97× |
| Going back to it | 273 ms | 179 ms | 0.66× |
| First paint, warm | 152 ms | 136 ms | 0.89× |
| First paint, new profile | 148 ms | 160 ms | 1.08× |

- **Going back** makes no request on Plasma, and a thread the reader collapsed stays collapsed. Solid's example asks again and builds the screen anew, so the thread opens again.
- **The client** is Plasma's router and its half of the frames, with no Wasm, since the example has no client components. Solid's client loads another 3.8 KB at its first navigation.
- **First paint in a new profile** is the one row where Plasma is behind. Solid's script runs while the page is still being read, which lets Chrome paint early.

**[How it works →](docs/web.md#server-components)** · **[The method and every figure →](docs/benchmarks.md#server-components)**

## Transfusion

Transfusion is Plasma's counterpart of seroval: it carries what the server's render read into the page for the client. Seroval sends a script that rebuilds JS objects. Transfusion sends inert JSON, which the client's Wasm reads straight into the app's types.

### Against seroval

Both get the same data from Solid's hackernews example. Seroval 1.8.1 runs as Solid's server runs it; Transfusion runs as Plasma's does, in Wasm on both sides.

Serializing, in Node on one core:

| Page | seroval | Transfusion | Transfusion / seroval |
|---|---:|---:|---:|
| Feed, 30 stories | 61.5 µs | 12.7 µs | 0.21× |
| Story, 1,406 comments | 4,926 µs | 624 µs | 0.13× |
| User | 2.1 µs | 0.5 µs | 0.22× |

Deserializing, in headless Chrome:

| Page | seroval | Transfusion, first visit | Transfusion, return visit |
|---|---:|---:|---:|
| Feed | 0.48 ms | 2.09 ms | 0.34 ms (0.70×) |
| Story | 20.4 ms | 11.2 ms (0.55×) | 9.05 ms (0.44×) |
| User | 0.10 ms | 0.49 ms | 0.08 ms (0.75×) |

- **The story's payload** is about the same size from both: 602.9 KB from Transfusion against 608.9 KB from seroval.
- **On a first visit**, the browser compiles Transfusion's reader on its first call. That is most of the time on the small pages. On a return visit, the compiled reader is cached.
- **As the story page sends it,** the payload leaves out the comments' text, which the client reads from the markup instead. That brings it to 128.9 KB, and Chrome reads it in 2.0 ms on a return visit.

**[How it works →](docs/transfusion.md)** · **[The method, payload sizes and Node timings →](docs/benchmarks.md#transfusion-against-seroval)**

## Streaming

A page whose data is slow streams, as Solid's `renderToStream` does with `<Loading>`: the fallback goes first, and the content follows in the same response. A boundary streams out of order, as Solid's does, or in place, so the browser paints the content as it parses it. Nested boundaries and `<Reveal>` groups follow Solid's rules, checked against Solid's server in 198 data orders.

**[Streaming in detail →](docs/streaming.md)**

## Build and test

Native tests and the benchmarks need Clang 16+ and `wasm-ld`.

```sh
blood check
blood test --engine vm --timeout 600   # or --engine native
node tools/tpl.mjs --check --all       # the generated templates are current
node tools/json.mjs --check --all      # and the generated readers and writers

# The async oracle: compare 2000 random programs against Solid.
blood build oracle.main --release -o /tmp/oracle
cd bench/oracle && node diff.mjs /tmp/oracle 2000   # ORACLE_CACHE=<dir> keeps Solid's logs

# The core's benchmarks, with the one documented build.
blood build bench.plasma.root --emit cdylib --target wasm32-unknown-unknown --lto full -o bench/out/plasma_bench.wasm
cd bench/js && npm ci && node driver.mjs ../out/plasma_bench.wasm
```

Every Wasm module gets the Blood toolchain's 1 MB stack. It is reserved at load, not downloaded, and the apps here write at most 12.4 KB of it. To link with a smaller one, put `BLOOD_WASM_LD="$PWD/tools/wasm-ld-stack" PLASMA_WASM_STACK=<bytes>` before `blood build`. The benchmarks keep the default; [The Wasm stack](docs/benchmarks.md#the-wasm-stack) has the measurements.

The web benchmarks and checks are in [bench/web/README.md](bench/web/README.md) and [bench/hackernews/README.md](bench/hackernews/README.md).

## Deploying to Cloudflare

An app's server is a Wasm module, which runs in a Cloudflare Worker as it does in Node; the client's files are the Worker's static assets. `web/js/plasma-server.js` instantiates the module and streams its pages. The hackernews example deploys this way, with pages byte for byte the Node server's:

```sh
cd bench/hackernews/plasma/cloudflare && npm ci
npm run dev                            # locally, in workerd
npx wrangler login && npm run deploy   # to a Cloudflare account
```

**[Deploying to Cloudflare in detail →](docs/cloudflare.md)**

## The website

<p><img src="docs/site.png" alt="Plasma's website: the red PLASMA wordmark, a stamped tagline, and a dithered sphere holding a reactive graph" width="720"></p>

`site/` is a page about Plasma, written by Plasma: its server module writes the whole page for each request, and three parts of it are islands, live in Wasm. They are a reactive graph that counts its runs, keyed cells with an inspector that decodes each frame, and a counter. The look follows Blood's site. It runs in Node or as a Cloudflare Worker, with the same bytes from each.

```sh
cd site && npm install
npm start                              # http://localhost:8787
npm run check                          # Node and a local Worker, in Chrome
npx wrangler login && npm run deploy   # to a Cloudflare account
```

**[The website in detail →](site/README.md)**
