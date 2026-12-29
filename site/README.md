# Plasma's website

[Back to the README](../README.md) · [Islands](../docs/web.md#islands) · [Deploying to Cloudflare](../docs/cloudflare.md)

<p><img src="../docs/site.png" alt="The site's first screen: the red PLASMA wordmark, a stamped tagline, and a dithered sphere holding a reactive graph" width="720"></p>

One page about Plasma, written by Plasma: its server module, compiled to Wasm, writes the whole page for each request, and three parts of it are islands that hydrate on their own. The look follows [Blood's site](https://blood-lang.org): a black ground, a mono face, red ink stamped on, grey drawn in dither.

```sh
npm install
npm start           # builds, then serves it on http://localhost:8787
npm run check       # the checks below, on Node and on a local Worker
npm run dev:worker  # builds, then serves it in workerd (wrangler dev)
npx wrangler login  # once: signs in to a Cloudflare account, in a browser
npm run deploy      # builds, then deploys the Worker and its assets
```

To build and deploy from Git in Cloudflare's dashboard instead, set the root directory to `site`, the build command to `npm run build:cloudflare` and the deploy command to `npx wrangler deploy`: see [Deploying to Cloudflare](../docs/cloudflare.md#the-website).

It needs Blood v0.0.24 on the `PATH` and Node 22 or later.

## What is on it

| Section | What it shows |
|---|---|
| Hero | The tagline, and a dithered sphere holding a reactive graph, with a write running out along its edges to the DOM (SMIL and CSS) |
| Really fast | Plasma over Solid 2.0.4 on one log scale, the core's workloads by kind, and js-framework-benchmark's means. The figures are the repo's (README, [docs/benchmarks.md](../docs/benchmarks.md)), and each chart has its table |
| The reactive core | **Island 0**: signals a and b, memos sum and parity, and an effect on each, live. Each node counts its runs and flashes when it runs, so the page shows Solid's rules: `b + 2` changes sum but not parity, so parity's effect does not run; `a + 1, b − 1` is one batch, sum runs once and comes out the same, and nothing after it runs |
| One call per update | A tape of op words running through `web_apply` into the DOM, and **island 1**: keyed cells (Solid's `<For>`) with a frame inspector beside them that decodes every frame's words as it is applied |
| Hydration without keys | Solid's markup with its `_hk` keys stamped, beside Plasma's, which a scan claims in order |
| Islands | A chart of the page as an archipelago, an x-ray switch (CSS only) that outlines the islands, and **island 2**: a counter, with the server's, the client's and the HTML's side of it |
| Transfusion | An IV bag of inert JSON dripping into Wasm, and Transfusion's serializing time as a share of seroval's |
| Streaming | The hackernews story's paints and hydration as a heartbeat, Solid's and Plasma's |
| The panel | What is in Plasma beside Solid 2.0.4, as a blood panel |
| To the edge | The Worker that serves the page |

The page has no script but the islands' client and its loader. Tabs are radio buttons, the tooltips are CSS, and the x-ray is a checkbox read by `:has()`. A reader who asks for reduced motion gets none.

## Files

| File | |
|---|---|
| `plasma/app/islands.tpl` | The islands' templates (`node ../tools/tpl.mjs site/plasma/app/islands.tpl` from the repo writes `islands_tpl.blood`), and `style.blood`, a cell's style, which the server writes and the client sets |
| `plasma/server/` | The page: `page.blood` (the sections and the islands' markup and props), `charts.blood` (the charts, drawn from their data), `art.blood` (the drawings, as SVG) and `code.blood` (the code samples' highlighter). `site_render` writes it and sends it out through `site_emit` |
| `plasma/client/client.blood` | The islands' client: `site_hydrate` and `site_event` |
| `assets/client.js` | The loader: instantiates the client, hydrates the islands from their payloads, and runs the frame inspector, which wraps the host's one import |
| `assets/site.css` | The stylesheet |
| `app.js` | The server's JS half, for any runtime: `createSite(module, facts)` gives `{ fetch, render }` |
| `server.mjs`, `worker.js` | Node, and a Cloudflare Worker (`wrangler.jsonc`) |
| `build.mjs` | Builds both modules (the one documented full-LTO build), bundles the loader, and fills `public/` (the static files, with IBM Plex Mono and Anton, both under the SIL Open Font License) and `dist/facts.json` (the sizes the page states) |
| `check.mjs` | The checks |

## Checks

`npm run check` runs the site in Node, then as a Worker in `wrangler dev`:

- the Worker's page is Node's, byte for byte, and its assets are `public/`'s;
- the footer states the page's size, and the islands section the client's as built;
- in headless Chrome, there is no error, the three islands hydrate, and hydration writes nothing to them;
- the graph's run counts after each button follow Solid's rules. With a flush planted between the batch's two writes, the check fails on sum's, parity's and both effects' counts;
- the cells keep their nodes through a reverse, an add, a shuffle and a drop, and the inspector reads each frame;
- the counter counts, and the x-ray outlines the three islands.

`blood test site/plasma/server --engine vm` tests the page writer: the islands and their payloads in order, the stated sizes, the graph as the client's first run leaves it, and the charts' scale and numbers.

## Numbers

Measured on the build in this repo (Node 24, headless Chrome 159):

- **The page:** 66.6 KB of HTML, written in 0.6 to 1.2 ms (warm, in Node). The module is 121.9 KB: 85.8 KB of code, half of it `write_page` with its few hundred writes inlined by full LTO, and 38.5 KB of data, the page's text.
- **Startup:** about 20 ms in Node, compiling included: instantiating, and one render to measure the page, whose size the footer states. A Worker gets the module compiled, and does this in its global scope, under its 1 s startup limit; a request then pays one render, well under the Free plan's 10 ms.
- **The client:** 3.5 KB of JS and 33.4 KB of Wasm, brotli.
- **Hydrating the three islands:** 1.6 to 2.0 ms on a return visit, of which 1.2 to 1.6 ms is the host applying the frame (four templates parsed, one of them the graph's SVG, and nine nodes claimed). A first visit takes 5 to 9 ms, as Chrome compiles the client's code on its first call.
- **The Worker:** 125 KiB to upload, 37 KiB gzipped (`wrangler deploy --dry-run`).
