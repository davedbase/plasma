// The site as a Cloudflare Worker: the page written by the server module
// for each request, and the rest served as the Worker's static assets
// (`assets` in wrangler.jsonc: public/, filled by build.mjs), which
// Cloudflare serves before the Worker runs.
import module from "./dist/site_server.wasm";
import facts from "./dist/facts.json";
import { createSite } from "./app.js";

const site = createSite(module, facts);
export default { fetch: (request) => site.fetch(request) };
