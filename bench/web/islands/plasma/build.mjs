// Build Plasma's islands page: the server's and the client's Wasm (the one
// documented full-LTO build) into bench/out, and the client's loader into
// bench/web/islands/out.
//   node build.mjs
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..", "..", "..");
const out = join(repo, "bench", "out");
mkdirSync(out, { recursive: true });
for (const [entry, file] of [["bench.islands.server.root", "islands_server.wasm"], ["bench.islands.client.root", "islands_client.wasm"]]) {
  execFileSync("blood", ["build", entry, "--emit", "cdylib", "--target", "wasm32-unknown-unknown", "--lto", "full", "-o", join(out, file)], { cwd: repo, stdio: "inherit" });
}
// The bench's own esbuild (bench/web: `npm ci` there first).
const { build } = createRequire(join(repo, "bench", "web", "package.json"))("esbuild");
await build({
  entryPoints: [join(here, "client.js")],
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2022",
  outfile: join(here, "..", "out", "plasma-client.js"),
  legalComments: "none",
  logLevel: "warning",
});
