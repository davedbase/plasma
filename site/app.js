// The site's server half, in any JS runtime with WebAssembly: Node
// (server.mjs) or a Cloudflare Worker (worker.js). Plasma's server module
// (plasma/server) writes the whole page; this answers requests with it.
// The static files (the client, the stylesheet, the fonts) are served
// beside it: from public/ by server.mjs, as the Worker's assets by
// Cloudflare.
import { instantiateServer } from "../web/js/plasma-server.js";

const HTML = { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" };

/**
 * The site, from its server module (a `WebAssembly.Module`) and `facts`
 * (build.mjs's dist/facts.json: the client's and the server's sizes, which
 * the page states).
 */
export function createSite(module, facts) {
  const s = instantiateServer(module, "site_emit");
  const sizes = [BigInt(facts.clientJs), BigInt(facts.clientWasm), BigInt(facts.serverWasm)];
  const write = (total) => {
    const [, parts] = s.collect(() => s.exports.site_render(...sizes, BigInt(total)));
    if (parts.length === 1) return parts[0];
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) out.set(p, at), (at += p.length);
    return out;
  };
  // The footer states the page's size, so the page is written once here to
  // measure it (its digits do not move it by a tenth of a KB). In a Worker
  // this runs at startup, which also compiles the render's code before the
  // first request.
  const total = write(0).length;
  const render = () => write(total);
  return {
    render,
    fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname !== "/" && pathname !== "/index.html") {
        return new Response("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
      }
      if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response("Method not allowed", { status: 405, headers: { allow: "GET, HEAD" } });
      }
      // Written for each request: the page is the server's, every time.
      const body = render();
      return new Response(request.method === "HEAD" ? null : body, { headers: { ...HTML, "content-length": String(body.length) } });
    },
  };
}
