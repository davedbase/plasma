// Solid's server rendering of the probe page: Solid's compiler in SSR
// mode, bundled for Node, rendered over and over.
//   node solid.mjs [ms]   prints µs per render; writes out/solid.html
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "..", "package.json"));
const { transform } = require("@solidjs/compiler");
const { build } = require("esbuild");
const out = join(here, "out");
mkdirSync(out, { recursive: true });
const { code } = transform(readFileSync(join(here, "page.jsx"), "utf8"), {
  filename: "page.jsx",
  generate: "ssr",
  hydratable: false,
  dev: false,
});
writeFileSync(join(out, "page.compiled.js"), code + `\nexport { renderToString } from "@solidjs/web";\n`);
await build({
  entryPoints: [join(out, "page.compiled.js")],
  bundle: true,
  format: "esm",
  platform: "node",
  conditions: ["production", "node"],
  define: { "process.env.NODE_ENV": '"production"' },
  nodePaths: [join(here, "..", "node_modules")],
  outfile: join(out, "page.js"),
  logLevel: "error",
});
const m = await import(join(out, "page.js"));
const data = m.rows(1000);
const render = () => m.renderToString(() => m.Page({ rows: data, selected: 5 }));
writeFileSync(join(out, "solid.html"), render());
const ms = Number(process.argv[2] ?? 3000);
for (let t = performance.now(); performance.now() - t < 500; ) render();
const samples = [];
for (let s = 0; s < 15; s++) {
  let n = 0;
  const t = performance.now();
  while (performance.now() - t < ms / 15) { render(); n++; }
  samples.push(((performance.now() - t) * 1000) / n);
}
samples.sort((a, b) => a - b);
// What a server writes is bytes: the same renders, encoded to UTF-8.
const wire = [];
for (let s = 0; s < 15; s++) {
  let n = 0;
  const t = performance.now();
  while (performance.now() - t < ms / 15) { Buffer.from(render()); n++; }
  wire.push(((performance.now() - t) * 1000) / n);
}
wire.sort((a, b) => a - b);
console.log(JSON.stringify({ impl: "solid", us: samples[7], us_to_bytes: wire[7], bytes: render().length }));
