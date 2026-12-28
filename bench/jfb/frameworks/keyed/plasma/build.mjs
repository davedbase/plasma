// Builds bundled-dist from source with Plasma's one documented build:
// js-framework-benchmark's keyed app on Plasma (bench/web/dom/plasma, the
// same app the DOM lab runs) to Wasm with full LTO, and main.js with the
// web host's JS half, bundled and minified.
//
//   node build.mjs      (npm run build-prod-force)
//
// Needs the Blood toolchain, Clang 16+ and wasm-ld, and bench/web's esbuild
// (`npm ci` in bench/web first).
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..", "..", "..", "..");
const out = join(here, "bundled-dist");
mkdirSync(out, { recursive: true });

execFileSync(
  "blood",
  ["build", "bench.dom.root", "--emit", "cdylib", "--target", "wasm32-unknown-unknown", "--lto", "full", "-o", join(out, "app.wasm")],
  { cwd: repo, stdio: "inherit" }
);

const { build } = createRequire(join(repo, "bench", "web", "package.json"))("esbuild");
await build({
  entryPoints: [join(here, "main.js")],
  bundle: true,
  minify: true,
  format: "esm",
  target: "es2022",
  outfile: join(out, "main.js"),
  legalComments: "none",
});
copyFileSync(join(here, "index.html"), join(out, "index.html"));
console.log("built bundled-dist: index.html, main.js, app.wasm");
