// Build the site: the client's Wasm and the server's (the one documented
// full-LTO build), the client's loader, and public/ for the static files.
// dist/facts.json gets the sizes the page states, as they are built.
//   node build.mjs
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants } from "node:zlib";
import { build } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..");
const dist = join(here, "dist");
const pub = join(here, "public");
const assets = join(pub, "assets");
rmSync(pub, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
mkdirSync(join(assets, "fonts"), { recursive: true });

const blood = (entry, out) =>
  execFileSync("blood", ["build", entry, "--emit", "cdylib", "--target", "wasm32-unknown-unknown", "--lto", "full", "-o", out], { cwd: repo, stdio: "inherit" });
blood("site.client.root", join(assets, "client.wasm"));
blood("site.server.root", join(dist, "site_server.wasm"));

await build({
  entryPoints: [join(here, "assets", "client.js")],
  bundle: true,
  minify: true,
  format: "esm",
  target: "es2022",
  outfile: join(assets, "client.js"),
  legalComments: "none",
  logLevel: "warning",
});
copyFileSync(join(here, "assets", "site.css"), join(assets, "site.css"));

// IBM Plex Mono and Anton, both under the SIL Open Font License: the
// Latin files the stylesheet names, with their licences.
const fonts = join(here, "node_modules", "@fontsource");
for (const w of [400, 500, 700]) {
  const f = `ibm-plex-mono-latin-${w}-normal.woff2`;
  copyFileSync(join(fonts, "ibm-plex-mono", "files", f), join(assets, "fonts", f));
}
copyFileSync(join(fonts, "anton", "files", "anton-latin-400-normal.woff2"), join(assets, "fonts", "anton-latin-400-normal.woff2"));
copyFileSync(join(fonts, "ibm-plex-mono", "LICENSE"), join(assets, "fonts", "ibm-plex-mono-LICENSE.txt"));
copyFileSync(join(fonts, "anton", "LICENSE"), join(assets, "fonts", "anton-LICENSE.txt"));

// Cloudflare's static assets: cached for an hour (the names do not change
// with their content).
writeFileSync(join(pub, "_headers"), "/assets/*\n  Cache-Control: public, max-age=3600\n");

const br = (file) => brotliCompressSync(readFileSync(file), { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
const facts = {
  clientJs: br(join(assets, "client.js")),
  clientWasm: br(join(assets, "client.wasm")),
  serverWasm: statSync(join(dist, "site_server.wasm")).size,
};
writeFileSync(join(dist, "facts.json"), JSON.stringify(facts, null, 2) + "\n");
const kb = (n) => (n / 1024).toFixed(1);
console.log(`client: ${kb(facts.clientJs)} KB js + ${kb(facts.clientWasm)} KB wasm (brotli); server module: ${kb(facts.serverWasm)} KB`);
