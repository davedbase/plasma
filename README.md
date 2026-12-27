# Plasma

Solid 2.0's reactive runtime in [Blood](https://github.com/anomalyco/blood), compiled to WebAssembly, measured against Solid 2.0 directly.

> Early work. Blood itself is pre-alpha (v0.0.24).

## Layout

| Folder | Contents |
|---|---|
| `plasma/` | The reactive core: signals, memos, render and user effects, owners, cleanups, disposal; async memos with the transactions that hold a flush until its async lands; optimistic memos and actions; stores, projections and reconcile; error and loading boundaries. Same semantics as `@solidjs/signals` |
| `bench/` | The workloads as Wasm exports, and `bench/js`, which runs them on `@solidjs/signals` 2.0.4 and on Plasma in the same V8 |
| `web/` | The web host: `Html` (server rendering, escaped as Solid escapes), `Dom` (templates, stamps, writes, delegated events, keyed reconcile, hydration by template shape), `List` (Solid's keyed `<For>`) and Transfusion (hydration data, Plasma's counterpart of seroval: `Html.transfusion_begin`, `Transfusion.read`, `Json`); `web/js/plasma-web.js` is its JS half |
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

What the server's render read goes in the page with it, so the client's components start from the same data: see [Transfusion](#transfusion) below.

A region can be written as HTML with the same `Html` writers the server uses: `dom.html_begin()` answers an `Html` writing straight into the frame's text, and `dom.html_end(slot, at, h)` sets it as the element's `innerHTML`. Claiming it afterwards (`dom.hydrate(slot)`, the stamps, `dom.hydrated()`) builds its components over what was just written, as hydration does over the server's markup. `bench/hackernews/plasma/client/client.blood` hydrates its whole component tree from the page's Transfusion payload, and draws each navigated view and each changed region that way.

## Transfusion

Transfusion is Plasma's hydration data: its counterpart of [seroval](https://github.com/lxsmnsyc/seroval), the serializer Solid uses to send what a server render read to the client that hydrates it. It lives in `web/transfusion.blood`, with its JS half in `web/js/plasma-web.js`.

### Why it exists

A page that stays live after hydration needs its data in the client: the components re-run over it, lists diff it, and a query cache serves it to the next navigation without fetching again. Solid gets this by serializing every resource the render read into the page (`_$HY.r[key]`, written by seroval), and its client seeds its `query` cache from it.

Seroval writes JavaScript: a script that rebuilds the JS objects, references and promises included. Plasma's components and data live in Wasm, so a port of seroval would rebuild JS objects only to copy them into Wasm. Transfusion keeps what seroval does for hydration and drops what Wasm has no use for:

| | seroval (Solid) | Transfusion (Plasma) |
|---|---|---|
| In the page | a script that rebuilds the data | inert `<script type="application/json">`, one per key |
| Read by | the JS engine, running it | Wasm, straight into the app's types; nothing in the page runs |
| Keyed by | query key (`_$HY.r["stories[\"top\",1]"]`) | any string, usually the query's (the hackernews app uses the API path) |
| Shared references | kept (`$R[n]`) | none to keep: Blood values are not shared |
| What is sent | the resource as the query returned it | the app's typed record: a field it doesn't have isn't sent, and fields at their default can be left out |
| Escaping | every `<` as `\x3C` | only `</script` (any case) and `<!`; HTML in the data is the same bytes as in the markup |
| Streaming | chunks as promises resolve | each payload is its own script, sent when its data is ready |

### On the server

Write the payload after the markup it belongs to, with the same `Html` buffer:

```blood
hn.story_view(mut h, story)                // the markup
h.transfusion_begin("/api/item/30186326")  // <script type="application/json" data-transfusion="...">
h.out.push_str("{\"id\":")
h.json_u64(story.id)
h.out.push_str(",\"title\":\"")
h.json_chars(story.title)                  // inside the quotes, escaped
h.out.push_str("\"}")                     // ...the rest of the record
h.transfusion_end()                        // </script>
```

- `json_str(s)` writes a quoted JSON string; `json_chars(s)` writes only what goes between the quotes, so a writer can put the quotes in with the key next to them (each small write is a call and a copy, and a page makes thousands).
- `json_u64(n)` and `json_i64(n)` write numbers.
- `json_chars` copies a string in whole and searches the copy 16 bytes at a time for anything that needs escaping (`std.bytes.find_stop_nibble`). It writes the string again only from the first such byte, so most strings cost one copy.

An app writes its own types with these (`bench/hackernews/plasma/app/json.blood` writes stories, comments and users); the same module's reader reads them back, and a test checks that every fixture survives the round trip.

### In the browser

```js
import { createHost, transfusion } from "plasma-web.js";
// One JSON object, {"key": value, ...}, from every data-transfusion script in the page.
const data = transfusion();
// Into Wasm memory as UTF-8 with the hydrate call (bench/hackernews/plasma/client.js).
app = withStr(here(), (p, n) => withStr(data, (q, m) => x.hn_hydrate(p, n, q, m, now())));
```

```blood
// From hn_hydrate (bench/hackernews/plasma/client/client.blood):
let tf = plasma.web.Transfusion.read(std.text.from_utf8_lossy(transfusion))
let data = match tf.take(key) {
    .Some(j) => data_from(shape_of(key), move j),  // j: a plasma.web.Json at the value
    .None => Data.Missing,                         // no payload: the route had no data
}
```

- `Transfusion.read(text)` indexes the gathered object without making its values; `take(key)` answers a `plasma.web.Json` reader at that key's value. A key is taken once, as Solid's hydration takes each key once.
- The last payload taken gets the text itself; others copy only their own value.
- `plasma.web.Json` is a small reader: objects of known keys (`j.key(["id", "title"])` answers an index), strings, integers, arrays, `null`, and `skip` for anything else. It reads the hackernews story's 626 KB with no tokens or tables in between, and it is a tenth of the size of the derived `std.json` decoders in a client's Wasm.

### What it costs, measured

On Solid's hackernews example (`bench/hackernews`), with the story page's 1,406 comments:

- **Server:** writing the payload is most of Plasma's render now: 1.49 ms with it, 0.59 ms without, against Solid's 26.8 ms.
- **Client:** hydrating from the payload takes about 8 ms. That is 2.6 ms to encode it to UTF-8 in JS, and 5 ms in Wasm to check it, index it, read the comment tree and claim every row. It ends within about 10 ms of the browser finishing parsing the page.
- **Bytes:** the user page sends 0.6 KB, against Solid's 47.1 KB. That page shows four fields; Solid's query returns the API's whole record, 15,000 submitted-item ids included, and seroval sends all of it. On the story page, the comment text is in the page twice, in the markup and in the payload. Compressed in one go, the page is 214.9 KB against Solid's 238.2 KB. As streamed through brotli q4, the encoder doesn't reach copies about 700 KB apart, and it is 247.3 KB against Solid's 238.2 KB.

`bench/hackernews/browser.mjs` checks the result is live. After hydration, Wasm holds every story and comment row. Going back to a page uses its own payload without fetching. Rows are released when their view goes, and a hover preload is the fetch its click then uses.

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
