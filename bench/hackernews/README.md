# Stage 3: Solid's hackernews example

Solid's `hackernews-spa` example (`solid/`, on Solid 2.0.4 with its router and its server: streaming SSR, hydration, server functions for client navigation) against the same app on Plasma (`plasma/`). Both serve the same captures of the HN API (`fixtures/`): the top feed's first page, story 30186326 (1,406 comments, 14 levels deep) and user `lxm`. Every other path answers as the API does for a missing item.

```sh
cd bench/hackernews/solid && npm ci && npm run build && cd ..
(cd plasma && node build.mjs)     # the server's and the client's Wasm (full LTO), the client's script; needs bench/web's npm install
node check.mjs                    # each page's body the same as Solid's
node measure.mjs                  # server: render, HTTP, page size
node browser.mjs --cold 7         # headless Chrome: checks, then paint, hydration, navigation
node browser.mjs --latency 100    # the same, with the data 100 ms away: pages stream
```

Run either app's server on its own: `PORT=3105 node server.js` in `solid/`, `PORT=3006 node server.mjs` in `plasma/`. Plasma's also runs as a Cloudflare Worker (`plasma/cloudflare`): see [Deploying to Cloudflare](../../docs/cloudflare.md).

`HN_LATENCY=ms` makes either server wait that long for each read of the data, as the network would. That covers a page's render and each request for data from client navigation: Solid's in its data source (`solid/src/server/hn.ts`), Plasma's in `server.mjs`. With it, both stream their pages. Solid's `<Loading>` sends its fallback and later swaps in the view; Plasma does the same with `web/stream.blood`, in place by default and out of order (as Solid) with `HN_STREAM=swap`.

## Plasma's app

- `plasma/app`: the data (`data.blood`), its JSON reader and writer (`data_json.blood`, generated from it by `tools/json.mjs`; tested against `std.json` on the fixtures), the routes (`routes.blood`: `/:type?` for the five feeds, `/stories/:id`, `/users/:id`) and the pages (`pages.blood`). The pages are written from the example's components, and the server and the client both use them.
- `plasma/server`: Wasm exports for `server.mjs`. It decodes the fixtures once, as Solid's server imports them once, and writes each request's page in two parts: the head with the header, then the view and the data it was rendered from (a Transfusion payload, `web/transfusion.blood`, keyed by the route's API path as Solid's seroval payload is keyed by query). The story's payload leaves out each comment's content: the view above it holds that already (`hn.Story.write_json_held`). `server.mjs` has Solid's server plumbing: static assets compressed once, and pages streamed through the same brotli q4 (or gzip) encoder, each part flushed. `/api/...` serves the fixtures' bytes for the client.
  - Streamed (`HN_LATENCY`), `hn_render` sends the head, the header and the view's fallback (Solid's `Loading...`) at once; when the data comes, `hn_fill` sends the view and its payload. In place, the view goes on from the fallback in order, so the browser paints it as it parses it. Out of order (`HN_STREAM=swap`), it comes in a `<template>`, swapped in by a script, as Solid sends it.
- `plasma/client`: hydration and client navigation, as the example's components do them.
  - Hydration reads the payload into a query cache, as Solid's router seeds its `query` cache from seroval's. It then builds the component tree over the server's nodes: the nav's links, the page's view (made again when the route's kind changes), the view's parts as render effects over the shown data, and a row for every story and every comment. Each row is an owner of its own holding its nodes, with a comment's replies under it, as `<For>` makes them.
  - `client.js` intercepts the app's links and the history, as Solid's router does, and preloads a link's data on hover, focus or touch (the example's `intentPreload`).
  - The cache follows Solid's query rules. Data is fresh for 5 s for a navigation and kept for 3 minutes for back and forward; past that, it is fetched again. The old view stays until the data lands, as in Solid.
  - A view, or a part whose data changed, is written as HTML by the server's own page code and then claimed, as hydration claims the server's markup.
  - A story's comments' content is not in its payload. Once the page is idle after hydration, `client.js` takes it from the comments' nodes (their `innerHTML`, in the payload's order), and `hn_held` puts it in the story's cache entry, which showing the story again needs. If a navigation comes first, the content is taken before it. If the pieces don't match the comments one for one, the entry is not served again.
  - On a streamed page whose view has not come, hydration builds the nav and leaves the view pending. When the view and its payload are in, `client.js` hears of it (`$pfh`), and `hn_fill` caches the data and hydrates the view. If the view was dropped (out of order, a link was clicked first), a story's data is not kept, since no page holds its content. A pending entry is never served from the cache. While a view streams in place, a link is left to the browser, since the parser is still writing into the page.

## What is measured

- `check.mjs`: each page's `<body>` must be Solid's, once Solid's hydration keys and markers and both apps' scripts are taken out.
- `measure.mjs render`: one page rendered in-process, in µs, with each app in its own Node process pinned to one core. Solid's figure is `handleRequest` with its whole body read; Plasma's is `render` with its parts joined.
- `measure.mjs http`: each server pinned to one core and loaded over keep-alive HTTP with brotli by 8 connections on four other cores. It reports pages per second and the median time to the whole response.
- `measure.mjs size`: each page's bytes, raw and brotli q4.
- `browser.mjs`: first checks Plasma's client. Hydration must write nothing, and Wasm must hold every story and comment row. Client navigation must show the server's views and nav: to the story, to the feed, back, and from one feed to another inside the same view. Going back must use the page's own data without fetching, the rows a view leaves must be released, and a hovered link's preload must be the fetch its click uses.
  - The story's comments' content must reach its cache entry from the markup (`hn_held` answering 1), streamed or not. In a page that is never idle, it must go at the first navigation, and going back must show the server's view without fetching.
  - Streamed, in place and out of order, each page must end the same as the unstreamed one with every row held by Wasm. That holds whether the view comes before the client hydrates (hydration held back 800 ms, 1 ms latency) or after (1.5 s latency). A link clicked before the view comes must reach its page: by the client out of order, by the browser in place.
  - Then come medians over loads with a warm cache (repeat visits) and, with `--cold N`, over loads in a new profile, with both apps' loads alternating. It reports the first and the largest contentful paint (streamed, the largest is the view's) and the bytes sent. It also reports hydration: Solid's `_$HY.done`, set a timer tick after it hydrates, streamed boundaries included; Plasma's `hn_hydrate` returning, or when streamed, `hn_fill`. `--latency MS` sets both servers' `HN_LATENCY`, and `--swap` streams Plasma's out of order. Last, client navigation: a click until the view is in the DOM and painted.

Pause anything else that uses the CPU first.

## Server components

Solid's other hackernews example, `examples/hackernews` (`solid-sc/`, on Solid 2.0.4), makes every screen a server component: the nav and each route's view are `"use server"` functions answering markup. The browser gets the router and the frames runtime, and none of the screens' code. A navigation calls the route's function again and morphs the page's frame toward its answer. Plasma's twin is `plasma/sc`, on [Plasma's server components](../../docs/web.md#server-components). Both serve the same fixtures as the SPA twins.

```sh
cd bench/hackernews/solid-sc && npm ci && npm run build && cd ..
(cd plasma && node build.mjs)     # also builds bench/out/hn_sc_server.wasm and hn_sc_client.js
node sc.mjs check                 # each page's body, and each screen's answer, the same as Solid's
node sc.mjs server                # each page and answer rendered in process (µs), and their bytes
node sc.mjs browser --cold 5      # headless Chrome: checks, then paint, navigation, the client's bytes
```

Run either on its own: `PORT=3004 node server.js` in `solid-sc/`, `PORT=3007 node server.mjs` in `plasma/sc/`.

- `solid-sc/` is Solid's example as it is at `@solidjs/web@2.0.4`, but for its data source, the SPA twin's `src/server/hn.ts`. That file has no `import "server-only"`: the example's vite plugin (3.0.1, the latest) loads a server component's imports in the client build to find their stylesheets, and the marker fails that build. The client build still leaves the module out.
- `plasma/sc/server` writes the page and each answer in Wasm with the SPA twin's page code (`hn-app`): the nav's frame, then the route's, with `web/frames.blood`. `server.mjs` serves the page, and the route's function called again at `/_frame/<path>`. An answer is the screen's markup as `text/html`, its call in `x-plasma-fid` and `x-plasma-fa`, `public, max-age=60` as Solid's are.
- `plasma/sc/client.js` is the router: Solid's link and history handling, its preload on intent (20 ms of hover, focus or touch), a minute's freshness for an answer, and the active link marked as the server marks it. There are no client components, so there is no Wasm. Another route's screen is swapped in whole, and the one it replaces is kept: going back within a minute puts it back with no request, and the threads a reader collapsed stay collapsed. Solid's example asks again, and its collapsed threads open.
- The page's head has the client's script after the stylesheet, without `defer`, so the parser waits for the stylesheet before it reads the body. With `defer`, Chrome parsed the story's whole 740 KB before the stylesheet came, and painted nothing until it had laid all of it out: first paint in a new profile at 224 ms against Solid's 160. It is 160 ms against Solid's 148 now. The parse then ends later, as the browser paints while it parses: the client is ready at 270 ms instead of 220, against Solid's 317.
- `sc.mjs check` compares each page's body and each answer's markup with Solid's: its answer is a stream of JSON records, whose markup is read out of them. Solid's hydration keys and markers, scripts, and each frame wrapper's name and attributes are left out.
- `sc.mjs browser` first checks both in Chrome: each page as loaded, and as navigated to (to the story, to the feed, back), is the server's, with no error. It then measures warm loads (and, with `--cold N`, loads in a new profile), both apps alternating; navigation with the answers in the HTTP cache, as both send them, and with nothing cached; and the client's bytes.
