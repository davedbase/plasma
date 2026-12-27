# Stage 3: Solid's hackernews example

Solid's `hackernews-spa` example (`solid/`, on Solid 2.0.4 with its router and its server: streaming SSR, hydration, server functions for client navigation) against the same app on Plasma (`plasma/`). Both serve the same captures of the HN API (`fixtures/`): the top feed's first page, story 30186326 (1,406 comments, 14 levels deep) and user `lxm`. Every other path answers as the API does for a missing item.

```sh
cd bench/hackernews/solid && npm ci && npm run build && cd ..
(cd plasma && node build.mjs)     # the server's and the client's Wasm (full LTO), the client's script; needs bench/web's npm install
node check.mjs                    # each page's body the same as Solid's
node measure.mjs                  # server: render, HTTP, page size
node browser.mjs --cold 7         # headless Chrome: checks, then paint, hydration, navigation
```

Run either app's server on its own: `PORT=3105 node server.js` in `solid/`, `PORT=3006 node server.mjs` in `plasma/`.

## Plasma's app

- `plasma/app`: the data (`data.blood`), a reader for the API's JSON (`json.blood`; tested against `std.json` on the fixtures), the routes (`routes.blood`: `/:type?` for the five feeds, `/stories/:id`, `/users/:id`) and the pages (`pages.blood`). The pages are written from the example's components, and the server and the client both use them.
- `plasma/server`: Wasm exports for `server.mjs`. It decodes the fixtures once, as Solid's server imports them once, and writes each request's page in two parts: the head with the header, then the view and the data it was rendered from (a Transfusion payload, `web/transfusion.blood`, keyed by the route's API path as Solid's seroval payload is keyed by query). `server.mjs` has Solid's server plumbing: static assets compressed once, and pages streamed through the same brotli q4 (or gzip) encoder, each part flushed. `/api/...` serves the fixtures' bytes for the client.
- `plasma/client`: hydration and client navigation, as the example's components do them.
  - Hydration reads the payload into a query cache, as Solid's router seeds its `query` cache from seroval's. It then builds the component tree over the server's nodes: the nav's links, the page's view (made again when the route's kind changes), the view's parts as render effects over the shown data, and a row for every story and every comment. Each row is an owner of its own holding its nodes, with a comment's replies under it, as `<For>` makes them.
  - `client.js` intercepts the app's links and the history, as Solid's router does, and preloads a link's data on hover, focus or touch (the example's `intentPreload`).
  - The cache follows Solid's query rules. Data is fresh for 5 s for a navigation and kept for 3 minutes for back and forward; past that, it is fetched again. The old view stays until the data lands, as in Solid.
  - A view, or a part whose data changed, is written as HTML by the server's own page code and then claimed, as hydration claims the server's markup.

## What is measured

- `check.mjs`: each page's `<body>` must be Solid's, once Solid's hydration keys and markers and both apps' scripts are taken out.
- `measure.mjs render`: one page rendered in-process, in µs, with each app in its own Node process pinned to one core. Solid's figure is `handleRequest` with its whole body read; Plasma's is `render` with its parts joined.
- `measure.mjs http`: each server pinned to one core and loaded over keep-alive HTTP with brotli by 8 connections on four other cores. It reports pages per second and the median time to the whole response.
- `measure.mjs size`: each page's bytes, raw and brotli q4.
- `browser.mjs`: first checks Plasma's client. Hydration must write nothing, and Wasm must hold every story and comment row. Client navigation must show the server's views and nav: to the story, to the feed, back, and from one feed to another inside the same view. Going back must use the page's own data without fetching, the rows a view leaves must be released, and a hovered link's preload must be the fetch its click uses. Then come medians over loads with a warm cache (repeat visits) and, with `--cold N`, over loads in a new profile, with both apps' loads alternating. It reports the first contentful paint, hydration (Solid's `_$HY.done`, set a timer tick after it hydrates; Plasma's `hn_hydrate` returning) and the bytes sent. Last, client navigation: a click until the view is in the DOM and painted.

Pause anything else that uses the CPU first.
