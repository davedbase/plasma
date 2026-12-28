# Plasma

Solid 2.0's reactive runtime in [Blood](https://github.com/anomalyco/blood), compiled to WebAssembly, measured against Solid 2.0 directly.

> Early work. Blood itself is pre-alpha (v0.0.24).

## Layout

| Folder | Contents |
|---|---|
| `plasma/` | The reactive core: signals, memos, render and user effects, owners, cleanups, disposal; async memos with the transactions that hold a flush until its async lands; optimistic memos and stores, and actions (over async they start too); stores, projections and reconcile; error and loading boundaries. Same semantics as `@solidjs/signals` |
| `bench/` | The workloads as Wasm exports, and `bench/js`, which runs them on `@solidjs/signals` 2.0.4 and on Plasma in the same V8 |
| `web/` | The web host: `Html` (server rendering, escaped as Solid escapes), `Dom` (templates, stamps, writes, delegated events, keyed reconcile, hydration by template shape), `List` (Solid's keyed `<For>`), `Swap` (`<Show>`, `<Switch>`, `<Dynamic>`), spreads, portals, events with fields, Transfusion (hydration data, Plasma's counterpart of seroval: `Html.transfusion_begin`, `Transfusion.read`, `Json`) and streaming with loading boundaries (`web/stream.blood`); `web/js/plasma-web.js` is its JS half |
| `web/host/` | The DOM host's one import (`web_apply`) and `plasma.web.flush`, for apps that run in a browser; apart, so the rest of `web/` builds and tests on any target |
| `tools/` | `tpl.mjs`, the template compiler: markup with named holes in, a Blood module of templates, slots and server writers out (see [Templates](#templates)); `json.mjs`: Transfusion readers and writers from a file's structs (see [On the server](#on-the-server)) |
| `bench/web/` | Stage 2 against Solid's web runtime: server rendering, js-framework-benchmark's keyed app in headless Chrome, and hydration; `bench/web/features`: forms, spreads, Dynamic and portals checked against Solid's; `bench/web/todomvc`: TodoMVC on both, checked and timed (see its README); `bench/web/templates`: the template compiler's shapes, claimed against stamped |
| `bench/hackernews/` | Stage 3: Solid's hackernews example against the same app on Plasma (server, hydration, client navigation; see its README) |
| `bench/transfusion/` | Transfusion against seroval on the hackernews data: serializing in Node, deserializing in headless Chrome (see [Against seroval](#against-seroval-side-by-side)) |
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

Solid's `isPending` and `latest` are `rt.pending(id)` and `rt.latest(id)`, tracked. `pending` says whether a value waits on a change in flight (a write held with a transaction, or a new question of an async memo it derives from), while the value before it shows; a value with nothing yet is loading, not pending. `latest` reads the newest value, where `get` serves an effect the one on screen. As in Solid, what reads either shows ahead of a held update: it is served the values on screen, holds nothing, and re-runs when its answer flips (`plasma/verdict_tests.blood` checks 13 programs against Solid's). `rt.is_pending(id)` is the untracked look at a node's flag.

Actions have no generators either: `let a = rt.action()` opens one, `rt.action_set(a, id, v)` writes as part of it (to an `rt.optimistic(kind)` memo: shown from the next flush; to a signal: held until the action lands) and `rt.action_done(a)` ends it, so its transaction can land.

An action that awaits async writes after its wait, then ends: what `action_set` writes to a signal takes a flush round of its own, and its readers re-run in the action's transaction, so an async memo over it asks there and the action lands once that is answered, with its guesses going at the same time. `rt.action_refresh(a, id)` asks an async memo again as part of an action; `rt.refresh(id)` is Solid's `refresh` outside one. An answer equal to the value the memo had re-runs nothing.

Optimistic stores are `rt.optimistic_store(data)` and `rt.optimistic_projection(kind, data)` (Solid's `createOptimisticStore` over data and over a function). An action guesses with `rt.action_store_set(a, st, k, v)`, `rt.action_store_push(a, st, item)` and `rt.action_store_remove(a, st, k)`: the guess shows from the next flush, and when the action lands, each leaf and each list it changed is the store's own again. A projection's writes go beneath the guess while it stands. Any other write to an optimistic store is dropped, as Solid's goes as soon as it comes. `plasma/opt_store_tests.blood` and `plasma/action_async_tests.blood` check these against Solid's, flush by flush.

Errors have no exceptions: a run calls `rt.throw_error(msg)` and returns. `let b = rt.error_boundary(content, fallback)` (or `rt.loading_boundary`) takes two computations, and the app's reader of the boundary returns `rt.boundary_show(b)`: the content's value, or the fallback's while the fallback shows. The fallback reads the error with `rt.caught(b)`; `rt.reset(b)` re-runs what threw; errors no boundary caught are in `rt.uncaught()`. Solid's `<Loading on={...}>` is `rt.arm(b)`, called from a computation over what `on` reads, made outside the boundary: in that flush, anything pending under the boundary takes it back to its fallback until the content is ready. As in Solid, an effect run behind a fallback that shows is held, since its content is not on screen, and goes in once the content shows, with the latest value (`plasma/loading_on_tests.blood`, `plasma/error_hold_tests.blood` check both against Solid's).

Stores have no proxies: a store holds `plasma.Data<V>` (`Leaf(v)`, `Tree([...])` for a record or a list matched by position, `Keyed([...])` for a list of records matched by key), and a record's fields are its slots in order. `rt.store_at(st, k)` reads into a record or list, `rt.store_get(st, k)` reads a leaf, `rt.store_len(st)` a list's length, all tracked; `rt.store_set`, `store_push`, `store_remove` write. `rt.reconcile(st, data, key)` is Solid's `reconcile(data, "id")` with the key as a slot index, and `rt.projection(kind, data)` is `createProjection`: its run writes `rt.draft()` with `rt.draft_set`. Stores are freed with `rt.store_free(st)` (Solid's go with the garbage).

## The web host

Wasm can't touch the DOM, so an update writes a frame: op words, plus the text they name, in Wasm memory. At the end of each call into Wasm, the frame goes to JS in one import call (two slices, no copy), and `plasma-web.js` applies it. Nodes are slots in JS's node array. A template is parsed once, and `dom.stamp(tpl)` clones it; the template's holes take the slots after the clone's own. A list is a `plasma.web.List`: `list.update(rt, keys, build_row)` maps the rows by key, each under its own owner, and `dom.reconcile(parent, list.last, list.nodes, ...)` moves the DOM. Events are delegated, as in Solid: `dom.handler(slot, event, handler, data)`, and JS calls the app's dispatch export.

To hydrate, the app runs as it would to render, with `dom.hydrate(root)` first: each stamp then claims the server's next node instead of cloning, and finds its holes by the same paths. So the server's HTML needs no hydration keys, only the templates' shapes. Writes and inserts are dropped until `dom.hydrated()`; handlers and effects are kept. `bench/web/dom/plasma/app.blood` and `bench/web/hydrate/plasma/app.blood` are the worked examples.

What the server's render read goes in the page with it, so the client's components start from the same data: see [Transfusion](#transfusion) below. A page whose data is slow streams, with the fallback first: see [Streaming](#streaming).

A region can be written as HTML with the same `Html` writers the server uses: `dom.html_begin()` answers an `Html` writing straight into the frame's text, and `dom.html_end(slot, at, h)` sets it as the element's `innerHTML`. Claiming it afterwards (`dom.hydrate(slot)`, the stamps, `dom.hydrated()`) builds its components over what was just written, as hydration does over the server's markup. `bench/hackernews/plasma/client/client.blood` hydrates its whole component tree from the page's Transfusion payload, and draws each navigated view and each changed region that way.

### Templates

Solid's compiler turns a component's JSX into a template, the paths to its holes, and, for the server, the same markup as static parts joined with escaped values. `tools/tpl.mjs` does that for Plasma. A `.tpl` file holds templates written as HTML with named holes:

```
namespace bench.todomvc

/// A todo; its edit input goes in at the end while it is edited.
template Row {
    <li>
        <div class="view">
            <input class="toggle" type="checkbox" ref={toggle}>
            <label ref={label}>{title}</label>
            <button class="destroy" ref={destroy}></button>
        </div>
    </li>
}
```

`node tools/tpl.mjs bench/web/todomvc/plasma/todo.tpl` writes `todo_tpl.blood` beside it, and the app uses the names, not slot arithmetic:

```
let row = Row.stamp(mut rt.state.dom, rt.state.row_t)   // Row.template(mut d), once
rt.state.dom.handler(row.toggle, input, TOGGLE, t)
rt.state.dom.set_text(row.title, title)
```

| Hole | Is | The server writer takes |
|---|---|---|
| `{name}`, `{name:u64}`, `{name:i64}` | a text node | the text (escaped) or the number |
| `a={name}`, `a={name?}`, `a={name:bool}` | the element | the value (escaped); an `Option<str>`, left out for `.None` as Solid leaves out `undefined`; whether the attribute is there |
| `ref={name}` | the element | nothing |
| `{...name}` | where children go | nothing: `T.write` stops there, the caller writes the children, and `T.write_after_name` goes on |

- **One shape for both sides.** `T.write(mut h, ...)` writes exactly what `T.template` claims, so the server's markup and the client's claim can't drift apart. The probe page in `bench/web/ssr` and `bench/web/hydrate` is compiled from `bench/web/probe/probe.tpl`, and its server page is still Solid's, byte for byte.
- **Text that would merge.** The HTML parser joins adjacent text into one node, so between two text parts (static text, a text hole) the template has a comment, `<!>`, and the server writes `<!---->`. A text hole that is its element's only child, or sits next to an element, needs none. (Solid's hydratable output puts every insert that is not an only child between two markers.)
- **Empty text.** A text hole whose value is empty leaves no node in the server's markup. The host makes an empty one where the template has it when it claims.
- **Children between siblings** go between `<!--$-->` and `<!--/-->`, Solid's own markers. A claim's walk steps from one to the other, whatever the server wrote between them, and `dom.claim_after(name_parent, name_start)` claims the children after the start marker. As an element's only child, `name` is the element's slot, and the children are claimed with `dom.claim_from(name)`.
- **`bench/web/templates/check.mjs`** covers every shape: each case's markup is written by the generated writers and claimed, and the same templates are stamped fresh with the same values. The two DOMs must be the same, and again after new values and children go in through both sides' slots. The cases include empty values, `None`, adjacent holes and both kinds of children hole. Taking out the host's empty-text fix-up, or its region step, fails it.
- **Where it is used:** TodoMVC, the DOM lab, the features page and the probe page. The hackernews app writes its pages with shared `Html` writers on both sides (`app/pages.blood`), with conditionals and nesting the format does not have, and its client claims bare shapes that name only the nodes Wasm holds. It stays as written.
- `node tools/tpl.mjs --check --all` fails if a generated module is not what its `.tpl` compiles to.

### Forms, spreads, Dynamic and portals

Solid's web runtime does more than templates, lists and clicks. The host has the rest. `bench/web/features` checks each piece against Solid 2.0.4 in Chrome with real input, comparing the two pages after every step:

| Solid | Plasma |
|---|---|
| `e.currentTarget.value`, `.checked`, `e.key` in a handler | `dom.event_with("input", [FIELD_VALUE])`: the handler's call gets the fields, NUL-separated (`plasma.web.Pieces`) |
| `e.preventDefault()`, `e.stopPropagation()` | the handler answers `PREVENT`, `STOP` |
| `onChange`, `onBlur`, `onSubmit` (not delegated) | `dom.event_direct(name, fields)`: a listener on the node |
| `value={...}`, `prop:name`, `checked={...}` | `dom.set_prop(slot, name, value)`, `dom.set_flag(slot, name, on)` |
| `class={{ name: on }}`, `style={{ name: value }}` | `dom.toggle_class(slot, name, on)`, `dom.set_style(slot, name, value)` |
| a ref's `el.focus()` | `dom.call(slot, "focus")` |
| `{...props}` | `dom.spread(slot, prev, next)` over `[plasma.web.Prop]`: what went is taken off, what changed is put on |
| `<Show>`, `<Switch>`, `<Dynamic component={...}>` | `plasma.web.Swap`: one thing at a time, built for a key under its own owner, disposed when the key changes; `dom.element(tag, ns)` for a tag name |
| `<select value={v}>`, `<select multiple value={[...]}>` | `dom.set_prop(slot, "value", v)`, `dom.set_select_values(slot, values)`: as Solid's, a value whose options are not all there yet waits for them, until they come or (`multiple`) the user changes the selection |
| `multiple={...}` on a select | `dom.set_attr(slot, "multiple", "")`: the first time, every option its markup marks selected is selected |
| `xlink:href={...}` | `dom.set_attr_ns(slot, NS_XLINK, "xlink:href", v)` (`NS_XML` for `xml:`) |
| `<Portal mount={...}>` | `dom.portal(mount, host)`: its content goes between two markers in the mount, and its delegated events go on to `host`, as Solid's go on from the portal's place in the tree |

- **Events during a frame:** removing a focused element fires `focusout`, and a `focus()` call fires `focusin`. An event like this, fired while a frame is being applied, has its fields taken at once, and its handler runs in a microtask after the call into Wasm returns. Wasm is never re-entered.
- **Hydrating:** writes are dropped, and handlers and calls are kept. An element made by tag claims the server's next node, as Solid's `<Dynamic>` does. A portal's content is made with claiming paused (`dom.pause_claim()`), since Solid renders portals on the client only.
- **Spreads** follow Solid's `assign`. When no style prop is left, the `style` attribute goes whole; when no class prop is left, so does `class`.

### TodoMVC

`bench/web/todomvc` is TodoMVC on Solid 2.0.4 and on Plasma. Both follow the TodoMVC spec, use `todomvc-app-css` and route by the hash. `lab.mjs --check` drives both with real input through the spec's interactions, and they are the same after each of its 20 steps. Timed, Speedometer's three steps on 100 items count script, render, style and layout (medians of 20, a fresh browser each):

| | Solid | Plasma | Plasma/Solid |
|---|---|---|---|
| cold (the first round on a page, as Speedometer runs it): add, complete, delete | 42.5 ms | 24.8 ms | 0.58× |
| warm (rounds 2 to 4) | 19.7 ms | 9.6 ms | 0.49× |

Per step, warm, against Solid's time: add 0.71×, complete 0.61×, delete 0.20×.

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
| What is sent | the resource as the query returned it | the app's typed record: a field it doesn't have isn't sent, fields at their default can be left out, and so can what the markup already shows (the client reads it from there) |
| Escaping | every `<` as `\x3C` | `</script` (any case), `<!`, and what is not ASCII (`\uXXXX`); HTML in the data is otherwise the same bytes as in the markup |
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

An app need not write these by hand. seroval serializes whatever value it is given; Blood has no reflection at run time, so `tools/json.mjs` writes the code from the types instead. A file that has the line `// json: generate` gets, for each of its structs that derives `std.Json`, a module beside it (`data.blood` -> `data_json.blood`):

| Generated | Does |
|---|---|
| `T.write_json(mut h, v)`, `T.write_json_list(mut h, v)` | the payload: each key with the punctuation around it, as above |
| `T.read_json(mut j)`, `T.read_json_list(mut j)` | read it back with `plasma.web.Json`: keys matched against the struct's, others skipped, a missing field left at its default |
| `T.parse_json(s)`, `T.take_json(j)` (and `_list`) | a whole text, or a payload's value (`Transfusion.take`): none if it is not that shape |
| `T.write_json_held(mut h, v)` | without the fields marked `// json: held`: what the page's markup already holds (see below) |

Fields can be u64, i64, str, a struct of the file, an `Option` of those (`null` for `.None`) and a `Vec` of structs; `@std.Json(rename: "type")` names the key, and a `Vec` whose default is `[]` is left out when empty. The hackernews app's stories, comments and users are generated this way (`bench/hackernews/plasma/app/data.blood`). Their payloads are the same bytes the hand-written writers gave, and a test checks that every fixture survives the round trip. `node tools/json.mjs --check --all` fails if a generated module is stale.

### In the browser

```js
import { createHost, transfusion, withParts } from "plasma-web.js";
// [key, text, key, text, ...]: every data-transfusion script's text, as the server wrote it.
const parts = transfusion();
// Into Wasm memory as UTF-8, a NUL after each, for the hydrate call (bench/hackernews/plasma/client.js).
app = withStr(here(), (p, n) => withParts(x, parts, (q, m) => x.hn_hydrate(p, n, q, m, pending, now())));
```

```blood
// From hn_hydrate (bench/hackernews/plasma/client/client.blood):
let tf = plasma.web.Transfusion.read(std.text.from_utf8_lossy(transfusion))
let data = match tf.take(key) {
    .Some(j) => data_from(shape_of(key), move j),  // j: a plasma.web.Json at the value
    .None => Data.Missing,                         // no payload: the route had no data
}
```

- `Transfusion.read(text)` indexes the gathered text by its NULs, 64 bytes at a time, without reading any value; `take(key)` answers a `plasma.web.Json` reader at that key's value. A key is taken once, as Solid's hydration takes each key once. No payload holds a NUL: JSON escapes it, and the HTML parser takes it out of a script's text.
- A payload is ASCII, since the server writes the rest as `\uXXXX`. The browser then holds its text one byte a character, and `withParts` encodes it into Wasm memory in one pass: 30 µs for the story's whole payload (603 KB, content included). With even one wider character, the browser holds the whole text two bytes a character, and encoding it takes 0.7 ms in Node. It takes 1.4 ms if the parts are first joined into one string, which V8 copies flat before encoding.
- The last payload taken gets the text itself; others copy only their own value.
- `plasma.web.Json` is a small reader: objects of known keys (`j.key(["id", "title"])` answers an index, trying the key after the last one first, since a writer writes an object's keys in one order), strings, integers, arrays (`null` counts as an empty one), `null`, and `skip` for anything else. It finds a string's end 64 bytes at a time and copies the runs between its escapes whole. It reads the hackernews story's whole payload (603 KB, content included) with no tokens or tables in between, in 1.1 ms (V8's `JSON.parse` of the same text: 1.0 ms, making JS objects), and it is a tenth of the size of the derived `std.json` decoders in a client's Wasm.

### What the markup already holds

The hackernews story's payload was mostly the comments' content: 474 KB of its 603 KB, sent again right below the same content in the markup. The story's page now leaves that field out, and the client reads it from the comments' nodes:

```blood
hn.Story.write_json_held(mut h, story)  // the payload: every field but each comment's content
```

```js
// client.js: each comment's content as its node holds it, in the payload's order.
withParts(x, held(), (h, k) => x.hn_held(app, h, k));
```

```blood
// hn_held (client.blood): one piece per comment into the story's cache entry.
hn.fill_held(mut story, plasma.web.Pieces.read(text))
```

- **Not on the way to a live page.** Hydration needs only the tree's shape: it claims every row over the server's nodes. Only showing the story again from the cache needs the text. So `client.js` reads it once the page is idle, or before the first navigation if that comes first, and hydration does not wait for it.
- **Checked.** The pieces go in the payload's order (a comment, then its replies), walked by the view's shape, so no comment's own HTML can be taken for one. If they are not one for one, the cache entry is not served again, and the story's next visit fetches it.
- **What comes back** is the browser's serialization of the content (`innerHTML`), not the server's bytes: the same DOM, but `&#x27;` comes back as `'`. Nothing compares the text; a part is drawn again when its data changes.
- `plasma.web.Pieces` is the reader for any such field: NUL-separated pieces, in the order the payload lists the values they fill.
- **What it saved,** on the story page:
  - The payload went from 603 KB to 129 KB (21.6 KB with brotli), and the page as sent from 255.7 KB to 205.3 KB.
  - The server's render went from 1.42 ms to 0.97 ms, and the hydrate call from 5.2 ms to 3.6 ms.
  - Streamed in place at 100 ms latency, the page hydrates at 236 ms, against 319 ms before.
  - The idle task takes 6.6 ms (median), most of it the browser serializing 1,406 comments' HTML for the first time.

### What it costs, measured

On Solid's hackernews example (`bench/hackernews`), with the story page's 1,406 comments:

- **Server:** the story's render takes 0.97 ms, the payload 0.38 ms of it, against Solid's 26.0 ms.
- **Client:** hydrating takes 3.6 ms in Chrome, from the client's module being ready, instantiation included. Reading the payload into the app's types is about 0.6 ms of that; the rest is claiming every row. The comments' content, 6.6 ms, comes after, in idle time.
- **Bytes:** the user page sends 0.6 KB, against Solid's 47.1 KB. That page shows four fields; Solid's query returns the API's whole record, 15,000 submitted-item ids included, and seroval sends all of it. The story page sends 205.3 KB against Solid's 238.2 KB (0.86×), 868.5 KB raw against 1,469.4 KB; the comments' text is in it once, in the markup.

### Against seroval, side by side

`bench/transfusion/measure.mjs` runs both on the hackernews example's data. They get the same data: what Transfusion's payload holds, the fields the pages show, which seroval is given parsed into JS objects.

- **Seroval** 1.8.1 runs as Solid's server runs it: `crossSerializeStream` with Solid's plugins, disabled features and scope id. Its output is keyed into `_$HY.r` as the page's script holds it.
- **Transfusion** runs as Plasma's does: the hackernews app's writers in Wasm on the server. On the client, `transfusion()` and `withParts` hand the payload to Wasm, which reads it into the app's types.

```sh
blood build bench.transfusion.root --emit cdylib --target wasm32-unknown-unknown --lto full -o bench/out/transfusion.wasm
cd bench/transfusion && node measure.mjs   # seroval from bench/hackernews/solid (npm ci there first)
```

Serializing, in Node on one core (median µs per call):

| Page | seroval | Transfusion | |
|---|---|---|---|
| Feed, 30 stories | 61.5 µs | 12.7 µs | 0.21× |
| Story, 1,406 comments | 4,926 µs | 624 µs | 0.13× |
| User | 2.1 µs | 0.5 µs | 0.22× |

The payload, its script element as in the page:

| Page | seroval | Transfusion | brotli q4: seroval | Transfusion |
|---|---|---|---|---|
| Feed | 8.0 KB | 8.4 KB | 3.0 KB | 3.0 KB |
| Story | 608.9 KB | 602.9 KB | 198.8 KB | 193.1 KB |
| User | 144 B | 165 B | 122 B | 122 B |

Deserializing in headless Chrome, a fresh page each time (medians of 15). Seroval's figure is its script, from just before it to just after it: the browser parses, compiles and runs it. Transfusion's is its inert script, timed the same way, plus the client's read once its Wasm is ready. Loading each app's code is not counted.

| Page | seroval | Transfusion, first visit | Transfusion, return visit |
|---|---|---|---|
| Feed | 0.48 ms | 2.09 ms | 0.34 ms (0.70×) |
| Story | 20.4 ms | 11.2 ms (0.55×) | 9.05 ms (0.44×) |
| User | 0.10 ms | 0.49 ms | 0.08 ms (0.75×) |

- **Seroval sends code, and Transfusion sends data.** Seroval's script is compiled on every page. Transfusion's reader is the app's own code: on a first visit, the browser compiles it on its first call, at its baseline tier. That is most of the time on the small pages: 1.7 ms of the feed's 2.1 ms. On a return visit, the browser has the reader's code cached compiled.
- **The browser's HTML tokenizer takes most of the story's time,** going through the 600 KB script: about 7 ms of Transfusion's 9 ms. The read itself is 1.8 ms: 0.6 ms to put the text into Wasm memory, 1.2 ms in Wasm. Seroval's 20 ms includes the same tokenizing of its 609 KB script. Its `\x3C` escapes are not what makes the difference: escaping Transfusion's 2,951 `<` the same way changes nothing measurable.
- **In Node** (one core, a full collection before each batch), deserializing the story takes 21.5 ms against 1.27 ms (0.06×), the feed 142 µs against 29 µs, the user 19.5 µs against 1.6 µs.
- **As the story's page sends it,** its payload leaves the comments' content out ([above](#what-the-markup-already-holds)). That is not the same data as seroval's, so it is not in the tables. It is 128.9 KB, 21.6 KB with brotli. It is written in 334 µs, and Chrome reads it in 2.0 ms on a return visit and 2.6 ms on a first.

`bench/hackernews/browser.mjs` checks the result is live. After hydration, Wasm holds every story and comment row. Going back to a page uses its own payload without fetching. Rows are released when their view goes, and a hover preload is the fetch its click then uses.

## Streaming

`web/stream.blood` streams a page with loading boundaries, as Solid's `renderToStream` does with `<Loading>`. When a route's data is slow, the server sends the shell at once, with the boundary's fallback where its content goes. When the data comes, the content follows in the same response, with its Transfusion payload. A client that hydrated around the fallback is told (`$pfh`) and hydrates the content from its data; one that hydrates later finds the page whole. Until then the boundary's marker, `<template id="pl-ID">`, is in the page, which is how a client knows the page is still pending.

A boundary streams in one of two ways:

- **Out of order**, as Solid streams. The page goes on to its end after the fallback, and the content comes later in a `<template>`, which a script puts in the fallback's place. `h.pending_begin(id)` and `h.pending_end(id)` go around the fallback; `h.fill_begin(id)`, the content, `h.fill_end()`, the payload and `h.fill_swap(id, first)` follow.
- **In place**, for a boundary with nothing after it but the page's closing tags. The shell stops after the fallback, and the page goes on from there, in order, when the data comes. `h.pending_place(id)` goes before the fallback; `h.resume(id, first)`, the content, the rest of the page, the payload and `h.resumed(id)` follow.

Out of order, nothing of the content shows until all of it has come. Then the browser lays all of it out at once. In place, the browser parses the content into the page, and paints the first screen while the rest is still coming, as it does an unstreamed page. While it streams, the parser is still writing into the boundary's parent, so the client must not change it: a link clicked before the content has come is left to the browser. Out of order, the client can navigate at once, and content that comes for a view already gone is dropped.

The hackernews server streams its view in place when the data is slow (`bench/hackernews/plasma/server/server.blood`):

```
// The shell: the page up to the view, then the fallback, then the client.
h.pending_place("p0")
h.raw("<div class=\"news-list-nav\">Loading...</div>")
h.raw("<script src=\"/assets/client.js\"></script>")
// ...the response stays open; when the data comes:
h.resume("p0", true)
hn.story_view(mut h, story)
h.raw("</div>")
h.transfusion_begin(key)
hn.Story.write_json(mut h, story)
h.transfusion_end()
h.resumed("p0")
h.raw("</body></html>")
```

### Several boundaries, nested, and `<Reveal>`

A page can have any number of boundaries, each streaming out of order as its data comes, and a boundary's content can hold boundaries of its own. Solid's `<Reveal>` sets the order in which a group of them shows. `plasma.web.Reveal` (`web/reveal.blood`) follows the rules of Solid's server:

- **Sequential** (Solid's default): in the group's order. Content that comes early is held until the boundaries before it have shown. With **collapsed**, only the next boundary's fallback shows. The others are written hidden, and each shows when its turn comes.
- **Together**: all at once, when every boundary has its data.
- **Natural**: each as its data comes.

A `<Reveal>` directly inside another is one member of it, held until its parent gets to it. A boundary inside a boundary's content belongs to no group outside it, as in Solid. A boundary whose data is in by the time it is written is written whole.

```
let r = plasma.web.Reveal.new()
let g = r.group(plasma.web.NO_GROUP, .Sequential, true)   // its order, and collapsed
let a = r.member(g, "a")
if a.collapsed { h.pending_collapsed_begin("a") } else { h.pending_begin("a") }
h.raw("<i>loading a</i>")
if a.collapsed { h.pending_collapsed_end("a") } else { h.pending_end("a") }
// ...the group's other members, then:
r.close(g)
// ...when a's data comes: its content, held, then what the group shows now.
h.fill_begin("a")
a_view(mut h, data)
h.fill_end()
// the payload, then:
let _ = r.resolved("a")
h.reveal_steps(r.take_steps(), mut scripts)
```

A content that uses stylesheets shows only once they have loaded, as Solid's does with stylesheets registered in a boundary (`useHead`, a route's assets): `h.fill_styles(hrefs)` after the content writes their links. Solid counts the loads in a script. Here the browser does it, since a script the parser meets after a stylesheet's link runs only once the stylesheet has loaded. Later scripts wait too, as Solid's later swaps do.

The client has `<Reveal>` too: `rt.reveal(order, collapsed) { rt, owner => ... }` runs its body under a group, and the loading boundaries made in it show in that order (Solid's `createRevealOrder`). It is checked against Solid's on the same 138 programs as the stream (`plasma/reveal_tests.blood`).

A boundary in no group is put in with `h.fill_show(id, mut scripts)`. `scripts`, a `plasma.web.StreamScripts`, records which of the page's scripts it has sent. A boundary written inside another's content is marked with `scripts.nested()`. Its content can come while its place is still in a held template, and the page then waits to put it in, as Solid's does.

- **Checked against Solid 2** (`bench/web/stream/check.mjs`). 18 pages of groups, nested boundaries and stylesheets are each streamed by both servers to headless Chrome, with their data and stylesheets coming in every order (198 runs). After the shell and after each piece of data, the page shows the same on both. Breaking any of eleven rules fails the check. Among them: a group held by its parent, the hidden fallbacks, and content waiting for its place.
- **Scripts.** A page gets only the scripts it uses: 500 bytes (198 brotli) for boundaries alone, and 1,222 (355) with nested boundaries and hidden fallbacks. Solid's page carries all ten of its functions, 1,611 bytes (592), whatever it uses.

### What it costs, measured

On Solid's hackernews example, with both servers taking 100 ms to get a page's data (`node browser.mjs --latency 100`, and `--swap` for out of order; warm loads, medians of 20). The story page has 1,406 comments:

| Story page | Solid | Plasma, in place | Plasma, out of order |
|---|---|---|---|
| First contentful paint (the fallback) | 32 ms | 36 ms | 36 ms |
| Largest contentful paint (the view) | 328 ms | **144 ms** | 296 ms |
| Hydrated | 374 ms | 236 ms | **145 ms** |
| Sent, brotli | 291.8 KB | 205.7 KB | 205.7 KB |

- **In place**, the view paints 2.3× sooner than Solid's, and the page hydrates at 236 ms against 374 ms.
- **Out of order**, Plasma hydrates sooner still, at 145 ms, but the view paints at 296 ms, near Solid's. The browser lays the view out only after the script that swapped it in, hydration included.
- **Cold** (new profile, `--cold 5`): the story's view paints at 172 ms against Solid's 396 ms, and hydrates at 332 ms against 452 ms.
- **The smaller pages** paint and hydrate within a few ms of their data: feed 120 ms against 128 ms (largest paint), user 120 against 124.
- **Bytes:** streaming makes Solid's story page 54 KB larger than its unstreamed one (238.2 KB). Plasma's is the same size within 0.4 KB either way (205.3 KB unstreamed).

## Check and test

```sh
blood check
blood test --engine vm --timeout 600   # without Clang; native needs Clang 16+
node tools/tpl.mjs --check --all       # the generated templates are current
node tools/json.mjs --check --all      # and the generated readers and writers
node bench/web/stream/check.mjs        # streamed groups and nested boundaries against Solid's (build below)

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

### Results

**Plasma takes 0.136× Solid's time**, the geometric mean over all 30 workloads. Every checksum matches Solid's.

How it was measured:

- Plasma runs against `@solidjs/signals` 2.0.4 in the same V8: Node 24.22.0, on an i7-8700K under WSL2, with nothing else running.
- Each workload runs in a fresh process for each runtime: 300 ms of warm-up, then the median of 15 samples of 60 ms.
- Each figure is the median of three runs of `driver.mjs` (2026-12-27). The ratio column is the median of the three runs' ratios.
- Plasma's operations run inside Wasm, one call per batch, as an app's code would.

| Workload | Solid 2.0.4 | Plasma | Plasma / Solid |
|---|---:|---:|---:|
| `createSignals` | 486 µs | 215 µs | 0.45× |
| `createComputations:create0to1` | 1.77 ms | 364 µs | 0.21× |
| `createComputations:create1to1` | 2.99 ms | 911 µs | 0.31× |
| `createRenderEffects:create1to1` | 3.32 ms | 1.09 ms | 0.33× |
| `createOwners` | 621 µs | 293 µs | 0.47× |
| `createDispose:memoTree` | 2.81 ms | 805 µs | 0.29× |
| `updateSignals:update1to1` | 3.08 ms | 427 µs | 0.14× |
| `updateSignals:update1to1000` | 90.6 µs | 12.7 µs | 0.14× |
| `propagation:diamond` | 35.0 µs | 5.3 µs | 0.15× |
| `propagation:avoidable` | 33.3 µs | 5.7 µs | 0.17× |
| `kairo:deep` | 957 µs | 96.4 µs | 0.10× |
| `kairo:broad` | 2.65 ms | 274 µs | 0.10× |
| `kairo:diamond` | 1.78 ms | 175 µs | 0.10× |
| `kairo:triangle` | 664 µs | 64.1 µs | 0.10× |
| `kairo:mux` | 881 µs | 95.9 µs | 0.11× |
| `kairo:repeated` | 283 µs | 40.4 µs | 0.14× |
| `kairo:unstable` | 558 µs | 78.3 µs | 0.14× |
| `kairo:avoidable` | 1.31 ms | 97.2 µs | 0.08× |
| `store:create10k` | 20.83 ms | 4.21 ms | 0.21× |
| `store:update10k` | 1.79 ms | 231 µs | 0.13× |
| `store:select` | 12.9 µs | 0.3 µs | 0.03× |
| `async:transition` | 1.99 ms | 170 µs | 0.09× |
| `optimistic:churn` | 653 µs | 70.2 µs | 0.11× |
| `store:dbmon` | 116.70 ms | 13.18 ms | 0.11× |
| `store:treeReverse` | 5.44 ms | 524 µs | 0.10× |
| `store:shuffle1k` | 1.85 ms | 366 µs | 0.20× |
| `store:push1k` | 1.36 ms | 119 µs | 0.09× |
| `store:remove1k` | 355.04 ms | 2.53 ms | 0.01× |
| `store:page1k` | 139 µs | 114 µs | 0.81× |
| `store:manyLists` | 29.09 ms | 3.56 ms | 0.12× |

Where Plasma is closest to Solid:

- **`store:page1k`** spends two thirds of its time making its input: 1,000 rows a round, each label formatted as `"row ${i}"`. Formatting the number is Blood's standard library, and that alone is a quarter of the time. The reconcile itself is under a third.
- **Creating** a signal or an owner is the node allocator: a 56-byte record and two columns. A signal created and disposed takes 21 ns; Solid's takes 49 ns to create, and its garbage collector frees it later.

`store:remove1k` is 355 ms on Solid because Solid splices its list through proxies.
