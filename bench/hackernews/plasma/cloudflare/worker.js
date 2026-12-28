// The hackernews example on Plasma as a Cloudflare Worker: ../server.mjs's
// routes, with the pages written by the same Wasm (../server/server.blood)
// from the same fixtures. The client's files are the Worker's static assets
// (`assets` in wrangler.jsonc, copied there by build.mjs), which Cloudflare
// serves before the Worker runs, compressed and cached at the edge.
//
// `HN_LATENCY` (a var, ms, default 0): how long the data takes to come, as
// ../server.mjs has it. With it, a page is streamed: its shell with the
// view's fallback at once, and the view with its data when the data comes.
// `HN_STREAM=swap` streams the view out of order instead of in place.
import { instantiateServer, partsStream } from "../../../../web/js/plasma-server.js";
// build.mjs copies these in from the example's build and its fixtures.
import serverModule from "./dist/hn_server.wasm";
import news from "./dist/news-1.bin";
import story from "./dist/story-30186326.bin";
import user from "./dist/user-lxm.bin";

// The fixtures come as bytes (an ArrayBuffer each), as the API would send
// them: decoded once, by the Wasm, as ../server.mjs does.
const API = { "/api/news?page=1": news, "/api/item/30186326": story, "/api/user/lxm": user };
const MODES = { "": 0, place: 1, swap: 2 };

// One instance per isolate, made in the global scope and kept. Decoding
// the fixtures takes about 9 ms, which here counts against the Worker's
// startup time (1 s) rather than a request's CPU time (10 ms on the Free
// plan). Requests run one at a time through the instance, since each
// render is one synchronous call.
const a = instantiateServer(serverModule, "hn_emit");
const x = a.exports;
const handle = x.hn_setup();
[news, story, user].forEach((data, which) => {
  if (!a.withBytes(new Uint8Array(data), (at, len) => x.hn_load(handle, which, at, len))) throw new Error(`fixture ${which} did not decode`);
});

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname + url.search;
    const latency = Number(env.HN_LATENCY || 0);
    if (url.pathname.startsWith("/api/")) {
      if (latency) await sleep(latency);
      const data = API[path];
      return new Response(data ?? '{"error":"no fixture"}', { status: data ? 200 : 404, headers: { "content-type": "application/json" } });
    }
    const stream = latency > 0 ? (env.HN_STREAM === "swap" ? "swap" : "place") : "";
    const [status, parts] = a.collect(() => a.withStr(path, (at, len) => x.hn_render(handle, at, len, MODES[stream])));
    // A route with data was sent pending: its view follows when the data comes.
    const rest = stream && status === 200 ? sleep(latency).then(() => a.collect(() => a.withStr(path, (at, len) => x.hn_fill(handle, at, len, MODES[stream])))[1]) : null;
    return new Response(partsStream(parts, rest), { status, headers: { "content-type": "text/html; charset=utf-8" } });
  },
};
