// Builds the Solid app: Solid's compiler, then an esbuild production
// bundle (minified, `production` conditions), as a real app would ship.
//   node build.mjs   ->   dist/main.js
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "..", "..", "package.json"));
const { transform } = require("@solidjs/compiler");
const { build } = require("esbuild");
const source = readFileSync(join(here, "src", "main.jsx"), "utf8");
const { code } = transform(source, { filename: "src/main.jsx", generate: "dom", dev: false });
mkdirSync(join(here, "dist"), { recursive: true });
writeFileSync(join(here, "dist", "main.compiled.js"), code);
await build({
  entryPoints: [join(here, "dist", "main.compiled.js")],
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2022",
  conditions: ["production", "browser"],
  define: { "process.env.NODE_ENV": '"production"' },
  nodePaths: [join(here, "..", "..", "node_modules")],
  outfile: join(here, "dist", "main.js"),
  legalComments: "none",
});
console.log("built solid/dist/main.js");
