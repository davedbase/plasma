# Deploying to Cloudflare

[Back to the README](../README.md) · [The web host](web.md)

A Plasma app is two Wasm modules: the server's, which writes the pages, and the client's, which hydrates them. On Cloudflare, the server's module runs in a Worker, and the client's files are the Worker's static assets. The hackernews example deploys this way (`bench/hackernews/plasma/cloudflare`), with pages that are byte for byte the Node server's.

## What goes where

| Piece | On Cloudflare |
|---|---|
| The server's Wasm | Imported by the Worker's script: `import server from "./app.wasm"` gives a compiled `WebAssembly.Module`. A Worker cannot compile Wasm from bytes at run time. |
| `web/js/plasma-server.js` | Bundled into the Worker. It instantiates the module, passes bytes in, collects the parts the page writer sends out, and streams them. It uses no Node APIs, so it runs in Node, Deno and Bun too. |
| The client's script, Wasm and CSS | Static assets (`assets.directory` in `wrangler.jsonc`). Cloudflare serves them before the Worker runs, and serves `.wasm` as `application/wasm`, which `WebAssembly.compileStreaming` needs. Headers such as `Cache-Control` go in the directory's `_headers` file. |
| Data the server reads | Imported as bytes: a `.bin` file is a `Data` module, an `ArrayBuffer`. |

## A Worker

```js
// The path to plasma-server.js in a checkout of Plasma; wrangler bundles it.
import { instantiateServer, partsStream } from "../plasma/web/js/plasma-server.js";
import server from "./dist/app_server.wasm";

// In the global scope: this counts against the Worker's startup time,
// not each request's CPU time.
const app = instantiateServer(server, "app_emit");
const handle = app.exports.app_setup();

export default {
  fetch(request) {
    const url = new URL(request.url);
    const [status, parts] = app.collect(() => app.withStr(url.pathname, (at, len) => app.exports.app_render(handle, at, len)));
    return new Response(partsStream(parts), { status, headers: { "content-type": "text/html; charset=utf-8" } });
  },
};
```

- `instantiateServer(module, emit, imports)` instantiates the module. Its parts go out through the import `env[emit]`, and `imports` adds any others. It answers:
  - `exports`;
  - `withBytes(bytes, f)` and `withStr(s, f)`, which put bytes in Wasm memory for one call `f(at, len)`, then free them;
  - `collect(f)`, which runs `f` and answers its result and the parts it sent.
- `partsStream(parts, rest)` is a response body that sends `parts` at once, then, if `rest` is given, waits for it: a promise of more parts, such as a streamed page's view when its data comes.
- One instance serves every request in an isolate, one at a time, since each render is one synchronous call. Cloudflare runs as many isolates as it needs, and each makes its own instance when it starts.

## The hackernews example

```sh
(cd bench/hackernews/plasma && node build.mjs)   # the Wasm modules and the client's script, into bench/out
cd bench/hackernews/plasma/cloudflare
npm ci
npm run dev           # builds dist/ and public/, then serves it locally in workerd, on http://localhost:8787
node check.mjs        # the checks below, on local Workers it starts itself
npx wrangler login    # once: signs in to a Cloudflare account, in a browser
npm run deploy        # builds, then uploads the Worker and its assets; prints its workers.dev URL
```

- **Its files.** `worker.js` has `server.mjs`'s routes: the pages, `/api/...` with the fixtures' bytes, and a 404 for anything else. `build.mjs` copies the server's Wasm and the fixtures into `dist/`, and the client's files into `public/assets/` with a `_headers` file that caches them for an hour, as `server.mjs` does. `wrangler.jsonc` names the Worker `plasma-hackernews`.
- **Streaming.** `HN_LATENCY` and `HN_STREAM` are vars in `wrangler.jsonc`, or `--var HN_LATENCY:100` on the command line. They do what they do for `server.mjs`: above 0 ms, a page sends its shell and the view's fallback at once, and the view when the data comes.
- **`check.mjs`.** It starts `wrangler dev` three times: unstreamed, streamed in place, and streamed out of order. Each time it checks:
  - seven pages, 404s included, are the same bytes as `server.mjs`'s `render` and `fill`;
  - a streamed page's first bytes come before the data does, and its last after.

  Unstreamed, it also checks:
  - the API answers the fixtures' bytes and a 404, and the assets are the build's bytes with their types;
  - in headless Chrome, three pages hydrate without a DOM write or an error;
  - a click navigates on the client, with the data fetched from the Worker.

  With a byte added to one page and a streamed page sent before its data, it fails on both.
- **npm 11** does not run install scripts it has not been told to allow. Wrangler's two (esbuild's and workerd's) only fetch a platform binary when its package is missing, and `npm ci` installs that package, so they are not needed. That was tested on Linux x64.

## The website

`site/` deploys the same way: a Worker (`site/worker.js`) that writes the page with the site's server module for each request, and the client, the stylesheet and the fonts as its assets.

```sh
cd site && npm install
npm run dev:worker    # builds, then serves it locally in workerd
npm run check         # on Node, then on a local Worker: the same bytes, and the islands in Chrome
npx wrangler login    # once
npm run deploy        # builds, then deploys the Worker plasma
```

It is served at `plasma.davedbase.com`, the custom domain in `site/wrangler.jsonc`. Cloudflare makes the DNS record and the certificate when it deploys, so the domain must be in the account it deploys to. To deploy a copy to another account, change or remove `routes`.

**From Git, in Cloudflare's dashboard** (Workers Builds), with these build settings:

| Setting | Value |
|---|---|
| Worker name | `plasma`, the `name` in `site/wrangler.jsonc` |
| Production branch | `main` |
| Root directory | `site` |
| Build command | `npm run build:cloudflare` |
| Deploy command | `npx wrangler deploy` (the default) |

Once connected, each push to `main` builds and deploys. `npx wrangler rollback`, in `site/`, goes back to the version before.

- **Why its own build command.** Cloudflare's build image (Ubuntu 24.04) has Node, but not Blood, or the clang and wasm-ld that Blood compiles with, and a build has no root to install them. `site/cloudflare-build.sh` puts them under `$HOME`, then runs `node build.mjs`.
  - Blood 0.0.24 comes from its installer at the release's tag, which checks the release's checksums.
  - clang and wasm-ld come from wasi-sdk 30 (LLVM 21.1.4), one 119 MB archive, checked against its SHA-256.
  - Anything already on the `PATH` is used instead.
- **The same bytes as a local build.** In an Ubuntu 24.04 container with Cloudflare's listed packages (all but libvips-dev) and Node 22, as a user with no sudo, the build took about a minute with its downloads. Its `public/` and `dist/` were byte for byte those of `node build.mjs` on a machine with Blood 0.0.24 and LLVM 21.1.8, and `wrangler deploy --dry-run` read them. wasi-sdk 35 (a later LLVM) also builds, but different bytes: the client 0.6 KB smaller in brotli, and the server module 3.2 KB larger.
- **The deploy command** is wrangler's own. `npm run deploy` would build a second time.
- **Not tried on Cloudflare itself,** only in that container. Blood's compiler needs an Intel Haswell or AMD Zen CPU or newer.

- **Startup.** `createSite` instantiates the module and writes the page once, to measure it (the footer states its size). That is about 20 ms in Node with compiling, and a Worker gets the module compiled; it runs in the global scope, under the 1 s limit.
- **A request** pays one render: 0.6 to 1.2 ms warm, in Node.
- **Size.** 125 KiB to upload, 37 KiB gzipped (`wrangler deploy --dry-run`).

More in [site/README.md](../site/README.md).

## Limits

These are Cloudflare's [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), against the example as measured in Node, which runs the same V8 as workerd.

- **CPU time per request:** 10 ms on the Free plan, 30 s by default on Paid. The story page (1,406 comments) renders in 0.78 ms warm, and 1.6 ms the first time in an isolate. The feed takes 0.06 to 0.08 ms, and the user page under 0.01 ms.
- **Startup:** 1 s. Instantiating and setting up take about 1 ms, and decoding the fixtures 9 to 18 ms. The Worker does both in its global scope, so no request pays for them.
- **Size:** 3 MB compressed on Free, 10 MB on Paid. The example uploads 833 KiB, 280 KiB gzipped (`wrangler deploy --dry-run`), mostly the story's fixture. The client's files are assets, which do not count toward it.
- **Compression:** Cloudflare compresses responses at the edge, by the zone's [compression settings](https://developers.cloudflare.com/speed/optimization/content/compression/), so the Worker sends plain bytes. `server.mjs` compresses its own, with brotli q4.
- **Not measured:** anything on Cloudflare itself (latency, throughput, cold starts). That needs an account, and no benchmark here uses it.
