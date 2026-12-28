# Streaming

[Back to the README](../README.md) · [Measured](benchmarks.md#streaming)

`web/stream.blood` streams a page with loading boundaries, as Solid's `renderToStream` does with `<Loading>`.

- When a route's data is slow, the server sends the shell at once, with the boundary's fallback where its content goes.
- When the data comes, the content follows in the same response, with its Transfusion payload.
- A client that hydrated around the fallback is told (`$pfh`) and hydrates the content from its data. One that hydrates later finds the page whole.
- Until then the boundary's marker, `<template id="pl-ID">`, is in the page, which is how a client knows the page is still pending.

## Two ways to stream a boundary

- **Out of order**, as Solid streams. The page goes on to its end after the fallback, and the content comes later in a `<template>`, which a script puts in the fallback's place. `h.pending_begin(id)` and `h.pending_end(id)` go around the fallback; `h.fill_begin(id)`, the content, `h.fill_end()`, the payload and `h.fill_swap(id, first)` follow.
- **In place**, for a boundary with nothing after it but the page's closing tags. The shell stops after the fallback, and the page goes on from there, in order, when the data comes. `h.pending_place(id)` goes before the fallback; `h.resume(id, first)`, the content, the rest of the page, the payload and `h.resumed(id)` follow.

Out of order, nothing of the content shows until all of it has come; then the browser lays all of it out at once. The client can navigate at once, and content that comes for a view already gone is dropped.

In place, the browser parses the content into the page, and paints the first screen while the rest is still coming, as it does an unstreamed page. While it streams, the parser is still writing into the boundary's parent, so the client must not change it: a link clicked before the content has come is left to the browser.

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

## Several boundaries, nested, and `<Reveal>`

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

- **Stylesheets.** A content that uses stylesheets shows only once they have loaded, as Solid's does with stylesheets registered in a boundary (`useHead`, a route's assets): `h.fill_styles(hrefs)` after the content writes their links. Solid counts the loads in a script. Here the browser does it, since a script the parser meets after a stylesheet's link runs only once the stylesheet has loaded. Later scripts wait too, as Solid's later swaps do.
- **On the client.** `rt.reveal(order, collapsed) { rt, owner => ... }` runs its body under a group, and the loading boundaries made in it show in that order (Solid's `createRevealOrder`). It is checked against Solid's on the same 138 programs as the stream (`plasma/reveal_tests.blood`).
- **Outside a group.** A boundary in no group is put in with `h.fill_show(id, mut scripts)`. `scripts`, a `plasma.web.StreamScripts`, records which of the page's scripts it has sent. A boundary written inside another's content is marked with `scripts.nested()`. Its content can come while its place is still in a held template, and the page then waits to put it in, as Solid's does.
- **Checked against Solid 2** (`bench/web/stream/check.mjs`). 18 pages of groups, nested boundaries and stylesheets are each streamed by both servers to headless Chrome, with their data and stylesheets coming in every order (198 runs). After the shell and after each piece of data, the page shows the same on both. Breaking any of eleven rules fails the check. Among them: a group held by its parent, the hidden fallbacks, and content waiting for its place.
- **Scripts.** A page gets only the scripts it uses: 500 bytes (198 brotli) for boundaries alone, and 1,222 (355) with nested boundaries and hidden fallbacks. Solid's page carries all ten of its functions, 1,611 bytes (592), whatever it uses.
