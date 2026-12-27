// Solid's side of the streaming scenarios: every scenario's page as a
// component, compiled once by Solid's compiler for the server, and
// streamed with `renderToStream`. A source's data comes when the harness
// says (`resolve`); one that has come is read synchronously after, as a
// value already fetched would be.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { SCENARIOS, jsx } from "./scenarios.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, "..", "package.json"));
const { transform } = require("@solidjs/compiler");
const { build } = require("esbuild");
const out = join(here, "out");
mkdirSync(out, { recursive: true });
const source = `import { Loading, Reveal, createMemo } from "solid-js";
import { useHead, HydrationScript } from "@solidjs/web";
function source(name) {
  const s = globalThis.__sources;
  if (s.came.has(name)) return name.toUpperCase();
  let p = s.waiting.get(name);
  if (!p) {
    let done;
    p = new Promise((r) => (done = r));
    p.done = () => done(name.toUpperCase());
    s.waiting.set(name, p);
  }
  return p;
}
// A content that uses a stylesheet registers it once its data is in, as a
// component the data brings registers its assets: Solid shows the boundary
// once the stylesheet has loaded.
function Sheet(props) {
  useHead([{ tag: "link", props: { rel: "stylesheet", href: props.href } }]);
  return null;
}
function Part(props) {
  const v = createMemo(() => source(props.name));
  return <div class="part">{props.name}: {v()}{props.css && v() && <Sheet href={props.css} />}{props.children}</div>;
}
// The whole document, so that Solid has a head to put stylesheets in.
export const pages = [${SCENARIOS.map((s) => `() => <html><head><meta charset="utf-8" /><HydrationScript /></head><body>${jsx(s)}</body></html>`).join(",\n")}];
`;
const { code } = transform(source, { filename: "pages.jsx", generate: "ssr", hydratable: true, dev: false });
writeFileSync(join(out, "solid-pages.js"), code + `\nexport { renderToStream, generateHydrationScript } from "@solidjs/web";\n`);
await build({
  entryPoints: [join(out, "solid-pages.js")],
  bundle: true,
  format: "esm",
  platform: "node",
  conditions: ["solid", "node"],
  nodePaths: [join(here, "..", "node_modules")],
  outfile: join(out, "solid-pages.bundle.mjs"),
  logLevel: "error",
});
const m = await import(join(out, "solid-pages.bundle.mjs"));

/** Scenario `i`'s page, streamed to `write`; `end` when the stream ends. */
export function start(i, write, end) {
  globalThis.__sources = { came: new Set(), waiting: new Map() };
  write("<!DOCTYPE html>");
  m.renderToStream(() => m.pages[i]()).pipe({ write: (c) => write(String(c)), end: () => end() });
  return {
    resolve(name) {
      const s = globalThis.__sources;
      s.came.add(name);
      s.waiting.get(name)?.done();
    },
  };
}
