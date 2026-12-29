# The web host

[Back to the README](../README.md) · [Transfusion](transfusion.md) · [Streaming](streaming.md) · [Benchmarks](benchmarks.md#the-web-host)

## What's in it

| Piece | Does |
|---|---|
| `Html` | server rendering, escaped as Solid escapes |
| `Dom` | templates, stamps, writes, delegated events, keyed reconcile, spreads, portals, events with fields, and hydration by template shape |
| `List` | Solid's keyed `<For>` |
| `Swap` | `<Show>`, `<Switch>`, `<Dynamic>` |
| `Transfusion`, `Json` | hydration data, with `Html.transfusion_begin` on the server (see [Transfusion](transfusion.md)) |
| `web/stream.blood`, `Reveal` | streaming with loading boundaries (see [Streaming](streaming.md)) |
| `web/islands.blood`, `Dom.island` | islands: a page that is the server's markup, with parts that hydrate each on their own (see [Islands](#islands)) |
| `web/frames.blood`, `web/js/plasma-frames.js` | server components: a frame of the server's markup that the client morphs toward each new answer, with slots the client fills (see [Server components](#server-components)) |
| `web/js/plasma-web.js` | the JS half: applies frames, dispatches events, and loads a split module (`splitModule`) |
| `web/js/plasma-server.js` | the server's JS half: runs a server module in a Cloudflare Worker, Node, Deno or Bun, and streams its parts (see [Deploying to Cloudflare](cloudflare.md)) |
| `tools/split.mjs` | splits an app's module in two by what its pages run as they load, opt in (see [Splitting a module](#splitting-a-module)) |
| `web/host/` | the DOM host's one import (`web_apply`) and `plasma.web.flush`, for apps that run in a browser; apart, so the rest of `web/` builds and tests on any target |

## How an update reaches the DOM

Wasm can't touch the DOM, so an update writes a frame: op words, plus the text they name, in Wasm memory. At the end of each call into Wasm, the frame goes to JS in one import call (two slices, no copy), and `plasma-web.js` applies it.

- **Nodes** are slots in JS's node array.
- **Templates** are parsed once, and `dom.stamp(tpl)` clones one. The template's holes take the slots after the clone's own.
- **Lists** are a `plasma.web.List`. `list.update(rt, keys, build_row)` maps the rows by key, each under its own owner, and `dom.reconcile(parent, list.last, list.nodes, ...)` moves the DOM.
- **Events** are delegated, as in Solid: `dom.handler(slot, event, handler, data)`, and JS calls the app's dispatch export.

## Hydration

To hydrate, the app runs as it would to render, with `dom.hydrate(root)` first. Each stamp then claims the server's next node instead of cloning, and finds its holes by the same paths. So the server's HTML needs no hydration keys, only the templates' shapes.

- Writes and inserts are dropped until `dom.hydrated()`; handlers and effects are kept.
- `bench/web/dom/plasma/app.blood` and `bench/web/hydrate/plasma/app.blood` are the worked examples.
- What the server's render read goes in the page with it, so the client's components start from the same data: see [Transfusion](transfusion.md). A page whose data is slow streams, with the fallback first: see [Streaming](streaming.md).

A region can be written as HTML with the same `Html` writers the server uses. `dom.html_begin()` answers an `Html` writing straight into the frame's text, and `dom.html_end(slot, at, h)` sets it as the element's `innerHTML`. Claiming it afterwards (`dom.hydrate(slot)`, the stamps, `dom.hydrated()`) builds its components over what was just written, as hydration does over the server's markup. `bench/hackernews/plasma/client/client.blood` hydrates its whole component tree from the page's Transfusion payload, and draws each navigated view and each changed region that way.

## Islands

A page can be the server's markup with parts that hydrate each on their own: Solid's `<NoHydration>` page with `<Hydration>` islands in it. The client runs only the islands' components, so its module holds only their code, and the rest of the page is never claimed.

- **On the server,** `h.island_begin(n)` and `h.island_end()` put island `n`'s markup in a `<plasma-island data-island="n" style="display:contents">`. Islands are numbered from 0, in page order. `h.island_props_begin(n, name)` and `h.island_props_end()` write a Transfusion payload, `island:n`, holding `["name", props]`; the app writes the props between them as one JSON value.
- **On the client,** `transfusion.island(n)` answers island `n`'s component name and a `Json` reader at its props, or none after the last island. `dom.island(n)` finds the island's root and starts claiming its children, as `dom.hydrate(ROOT)` does for a whole page. The component then stamps as it would to hydrate, and `dom.hydrated()` ends it.
- **One runtime.** All the islands share one runtime and one `Dom`. Events are delegated from the host's root, so it must hold every island: `createHost(document.body)`.
- **Against Solid.** Solid finds an island by its hydration keys: `<Hydration id>` on the server, `hydrate(fn, root, { renderId })` on the client. Plasma's markup has no keys, so an island is found by its number. Solid itself writes no wrapper and no props; a framework adds them. The example gives both sides the same ones.
- `bench/web/islands` is the worked example: two counters and a picker in a page with a 200-row static table, checked against Solid's in Chrome.
- [Plasma's website](../site/README.md) is a page of islands too: a reactive graph, keyed cells and a counter in a page the server writes, on Node or a Cloudflare Worker.

## Server components

Solid 2's server components ("frames"): a server function that answers markup. The browser gets the markup and never the function's code. Calling it again, for a navigation, a refresh or other arguments, answers new markup, and the client morphs the frame toward it in place. The client puts its own components in slots, positions the server marks. A slot's content is the client's, so it lives through every morph. Where islands are client parts in a server page, these are server parts in a client page.

- **On the server,** `h.frame_begin(fid, fa)` and `h.frame_end()` put a call's markup in a `<plasma-frame data-fid="fn" data-fa="args" style="display:contents">`, as Solid's `<solid-frame>`. The app names its function (`fid`) and the call's arguments (`fa`) itself: Plasma has no compiler step to make them from a `"use server"` function.
- **Slots.** `h.slot_begin(name, key)` and `h.slot_end(name, key)` mark an occurrence as a range between two comments, `<!--s:name:key props-->` and `<!--/s:name:key-->`. `h.slot_props_begin(name, key)` and `h.slot_props_end(at)` write its props, one JSON value. The key names the occurrence, as Solid's `$key` does, so its client state follows its entity through reorders; it is empty for a one-of-a-kind position. In the page, the server writes the client component's markup in the range, and the client claims it. In a later answer, the range is empty and the client renders it, as Solid's server never renders a client component after the page has loaded.
- **A later answer** is the markup itself, as plain `text/html`. Solid's is a length-prefixed stream of JSON records, the markup escaped inside one; Plasma's needs no decoding, and the browser parses it as it would a page.
- **On the client,** `createFrames(host, app)` in `web/js/plasma-frames.js` makes the frames host. It is a module of its own, so an app without server components loads none of it.
  - `frames.adopt(document)` finds the page's frames and tells the app of each slot occurrence, to claim.
  - `frames.render(frame, html, fid, fa)` applies an answer. The same function's is morphed in; another function's is swapped in whole; one the same as the frame's last is not applied again.
  - `frames.show(frame, fid, fa)` puts back what a call showed before a swap, if that was within 60 s: going back needs no request and parses nothing, and the browser's state in the markup (a thread the reader collapsed) is still there. Up to 16 calls' content is kept, unless it holds slot occurrences, whose content is the client's.
  - The app hears of each occurrence: `mount(handle, occurrence, claim)`, `update(handle, occurrence)` when its props change, and `drop(handle, occurrence)` when it goes. They come after the morph: the drops, then the updates, then the mounts, each in page order.
- **The morph is Solid's.** An element matches by tag and its `_key` attribute; without one, by position and tag. `data-preserve` and a frame inside are left alone, and a `<details>` or `<dialog>`'s `open` is the browser's. A slot occurrence moves with what it holds: to a new position, to another parent, or into a subtree the new markup has nothing like. `bench/web/frames` checks it case by case, and on 1,000 random trees morphed by Plasma's and by Solid's own `morph`.
- **Wasm in a slot.** `frames.imports(host.imports)` adds `web_range` to the host's imports. In `mount`, the app's module calls `plasma.web.slot_range(dom, handle)` for the occurrence's parent and markers, each in a slot the host keeps right through morphs. `dom.slot_claim(range)` claims the server's markup in it; `dom.slot_insert(range, nodes)` puts the app's nodes in; `dom.slot_release(range)` frees it after `drop`. `bench/web/frames/plasma` is the worked example: a counter in each occurrence, claimed with no DOM write, kept through a reorder and a move.
- `bench/hackernews/plasma/sc` is Solid's server-components hackernews example on Plasma: every screen a server component, a router of 2.7 KB (brotli) in the browser and no Wasm. See [its README](../bench/hackernews/README.md#server-components).
- **Not here yet:** Solid's single-flight mutations and form actions (its `todos-server` example), and an answer that streams its boundaries in parts.

## Templates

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
- **Checked.** `bench/web/templates/check.mjs` covers every shape. Each case's markup is written by the generated writers and claimed, and the same templates are stamped fresh with the same values. The two DOMs must be the same, and again after new values and children go in through both sides' slots. The cases include empty values, `None`, adjacent holes and both kinds of children hole. Taking out the host's empty-text fix-up, or its region step, fails it.
- **Where it is used:** TodoMVC, the DOM lab, the features page and the probe page. The hackernews app writes its pages with shared `Html` writers on both sides (`app/pages.blood`), with conditionals and nesting the format does not have, and its client claims bare shapes that name only the nodes Wasm holds. It stays as written.
- `node tools/tpl.mjs --check --all` fails if a generated module is not what its `.tpl` compiles to.

## Forms, spreads, Dynamic and portals

Solid's web runtime does more than templates, lists and clicks, and the host has the rest. `bench/web/features` checks each piece against Solid 2.0.4 in Chrome with real input, comparing the two pages after every step:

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

- **Events during a frame.** Removing a focused element fires `focusout`, and a `focus()` call fires `focusin`. An event like this, fired while a frame is being applied, has its fields taken at once, and its handler runs in a microtask after the call into Wasm returns. Wasm is never re-entered.
- **Hydrating.** Writes are dropped, and handlers and calls are kept. An element made by tag claims the server's next node, as Solid's `<Dynamic>` does. A portal's content is made with claiming paused (`dom.pause_claim()`), since Solid renders portals on the client only.
- **Spreads** follow Solid's `assign`. When no style prop is left, the `style` attribute goes whole; when no class prop is left, so does `class`.

## TodoMVC

`bench/web/todomvc` is TodoMVC on Solid 2.0.4 and on Plasma. Both follow the TodoMVC spec, use `todomvc-app-css` and route by the hash. `lab.mjs --check` drives both with real input through the spec's interactions, and they are the same after each of its 20 steps. Its timings are in [Benchmarks](benchmarks.md#the-web-host).

## Splitting a module

An app is one Wasm module, and nothing in Blood splits one. Binaryen's `wasm-split` can, after the build: [`tools/split.mjs`](../tools/split.mjs) profiles the module as given pages load in headless Chrome, keeps what ran in the main module, and moves the rest to a second module that the page loads later. It is opt in: no build, test or benchmark here uses it.

```sh
node tools/split.mjs bench/out/hn_client.wasm --page http://localhost:3006/ --ready "window.__hydrated"
# -> bench/out/hn_client.main.wasm, served where hn_client.wasm was, and bench/out/hn_client.second.wasm
```

The app's own server must be running: the tool answers the page's request for the module (any `.wasm`, or `--module-url`) with a profiling build of it. Each `--page` adds what it runs to the main module. It needs `wasm-split` (`WASM_SPLIT`; tested with Binaryen 134) and Chrome (`CHROME`). A profile only fits the build it was made from, so split again after every build.

In the page, `splitModule` from `plasma-web.js` instantiates the main module with a placeholder for each moved function. The first call into one instantiates the second module, which puts the real functions in the main module's table, so later calls go straight to them. The browser can't compile a module in the middle of a call, so the second module has to be compiled before code that may need it runs:

```js
const split = splitModule("/assets/client.second.wasm");
const x = split.instantiate(module, host.imports).exports;
if (!profiledPage) await split.prefetch();                      // before hydrating a page the split wasn't profiled on
(self.requestIdleCallback || setTimeout)(() => split.prefetch()); // otherwise, when the page is idle
// and before a navigation or a preload, if it isn't compiled yet:
if (!split.ready) await split.prefetch();
```

A module that wasn't split goes through `splitModule` unchanged: no placeholders, `ready` is true, and `prefetch` fetches nothing. So an app can always load through it, and choose at build time whether to split.

On the hackernews client, split by the feed page: 82 of its 221 functions run while the feed loads and hydrates. The other 139 (navigation, preloading on hover, fetching and reading new data, the story's and user's views) move.

| | Uncompressed | Brotli q11 |
|---|---:|---:|
| The client, one module | 115.5 KB | 36.0 KB |
| Main module: all the feed page loads | 72.1 KB | 24.8 KB (0.69×) |
| Second module | 39.9 KB | 13.8 KB |

The two together are 2.6 KB more than the one. A copy of the client that loads through `splitModule` showed the same page as the unsplit client at every step, in a scratch test:
- landing on the feed, the story and the user page;
- navigating between them, including a click before the second module had compiled, which waited for it;
- going back.

The split comes after the build's full LTO, so what the optimizer inlined stays inlined. A call from the main module into a moved function goes through the table. Load times with and without the split have not been measured.
