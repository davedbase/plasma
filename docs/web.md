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
| `web/js/plasma-web.js` | the JS half: applies frames, dispatches events |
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
