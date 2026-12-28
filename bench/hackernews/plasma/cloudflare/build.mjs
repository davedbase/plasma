// Put together what the Worker deploys, from the example's build
// (../build.mjs: bench/out/hn_server.wasm, hn_client.wasm, hn_client.js):
//   dist/    the server's Wasm and the fixtures, which worker.js imports
//            (a .bin file comes as bytes, a .wasm one as a compiled module)
//   public/  the client's files, served as static assets at /assets/
//   node build.mjs      (npm run build; `npm run dev` and `npm run deploy` run it first)
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, "..", "..", "..", "out");
const fixtures = join(here, "..", "..", "fixtures");
const need = ["hn_server.wasm", "hn_client.wasm", "hn_client.js"].map((f) => join(out, f));
const missing = need.filter((f) => !existsSync(f));
if (missing.length) {
  console.error(`missing ${missing.join(", ")}: build the example first (cd bench/hackernews/plasma && node build.mjs)`);
  process.exit(1);
}
for (const d of ["dist", "public"]) rmSync(join(here, d), { recursive: true, force: true });
mkdirSync(join(here, "dist"), { recursive: true });
mkdirSync(join(here, "public", "assets"), { recursive: true });
copyFileSync(join(out, "hn_server.wasm"), join(here, "dist", "hn_server.wasm"));
for (const f of ["news-1", "story-30186326", "user-lxm"]) copyFileSync(join(fixtures, `${f}.json`), join(here, "dist", `${f}.bin`));
copyFileSync(join(out, "hn_client.js"), join(here, "public", "assets", "client.js"));
copyFileSync(join(out, "hn_client.wasm"), join(here, "public", "assets", "client.wasm"));
copyFileSync(join(here, "..", "..", "solid", "src", "app.css"), join(here, "public", "assets", "app.css"));
// As ../server.mjs serves them: cached for an hour.
writeFileSync(join(here, "public", "_headers"), "/assets/*\n  Cache-Control: public, max-age=3600\n");
console.log("built dist/ (server Wasm, fixtures) and public/ (client assets)");
