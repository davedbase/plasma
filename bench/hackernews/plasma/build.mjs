// Build Plasma's hackernews: the server's and the client's Wasm (the one
// documented full-LTO build) and the client's script, into bench/out; and
// the server-components twin's (sc/): its server's Wasm and its client's
// script, which is all of its client.
//   node build.mjs
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..", "..");
const out = join(repo, "bench", "out");
// The bench's own esbuild (bench/web: `npm ci` there first).
const { build } = createRequire(join(repo, "bench", "web", "package.json"))("esbuild");
for (const [entry, file] of [["hn.server.root", "hn_server.wasm"], ["hn.client.root", "hn_client.wasm"], ["hn.sc.root", "hn_sc_server.wasm"]]) {
  execFileSync("blood", ["build", entry, "--emit", "cdylib", "--target", "wasm32-unknown-unknown", "--lto", "full", "-o", join(out, file)], { cwd: repo, stdio: "inherit" });
}
await build({
  entryPoints: [join(here, "client.js")],
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2022",
  outfile: join(out, "hn_client.js"),
  logLevel: "warning",
});
await build({
  entryPoints: [join(here, "sc", "client.js")],
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2022",
  outfile: join(out, "hn_sc_client.js"),
  logLevel: "warning",
});
