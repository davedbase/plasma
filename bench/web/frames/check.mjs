// Server components' morph (web/js/plasma-frames.js), in headless Chrome:
// each case of cases.js (text, attributes, position, `_key`, a details'
// `open`, `data-preserve`, a frame inside, slot occurrences kept, moved to
// another parent, grafted into new markup, dropped and mounted, another
// function swapped in and back, an svg's namespaced attribute), then random trees
// morphed into others by Plasma's morph and by Solid's, which must both end
// as the new markup. Last, wasm.js: a Wasm client (plasma/client.blood)
// with a counter in each slot occurrence, claimed, kept, moved, mounted and
// dropped through `plasma.web.slot_range`.
//
//   node check.mjs
//
// Needs bench/web's `npm ci` (esbuild, @solidjs/web) and blood: the client
// is built here, with the one documented full-LTO build.
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { launch } from "../cdp.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..", "..");
const wasmFile = join(repo, "bench", "out", "frames_client.wasm");
execFileSync("blood", ["build", "bench.frames.root", "--emit", "cdylib", "--target", "wasm32-unknown-unknown", "--lto", "full", "-o", wasmFile], { cwd: repo, stdio: ["ignore", "ignore", "inherit"] });
const { build } = createRequire(join(here, "..", "package.json"))("esbuild");
const page = async (entry) => {
  const bundle = await build({
    entryPoints: [join(here, entry)],
    bundle: true,
    format: "esm",
    write: false,
    conditions: ["browser", "production"],
    nodePaths: [join(here, "..", "node_modules")],
    logLevel: "error",
  });
  const js = bundle.outputFiles[0].text;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><script type="module">${js.replace(/<\/script/g, "<\\/script")}</script></body></html>`;
};
const pages = { "/": await page("cases.js"), "/wasm": await page("wasm.js") };
const wasm = readFileSync(wasmFile);
const server = createServer((req, res) =>
  req.url === "/frames_client.wasm" ? res.writeHead(200, { "Content-Type": "application/wasm" }).end(wasm) : res.writeHead(200, { "Content-Type": "text/html" }).end(pages[req.url] ?? ""),
);
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const b = await launch();
let failed = 0;
try {
  await b.send("Page.enable");
  await b.send("Runtime.enable");
  await b.send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/` });
  for (let i = 0; i < 100 && !(await b.evaluate("typeof window.__run === 'function'")); i++) await new Promise((r) => setTimeout(r, 50));
  for (const { name, problems } of await b.evaluate("window.__run()")) {
    console.log(`${problems.length ? "FAIL" : "ok  "} ${name}`);
    for (const p of problems) console.log(`       ${p}`);
    failed += problems.length ? 1 : 0;
  }
  await b.send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/wasm` });
  for (let i = 0; i < 100 && !(await b.evaluate("typeof window.__runWasm === 'function'")); i++) await new Promise((r) => setTimeout(r, 50));
  const problems = await b.evaluate("window.__runWasm()");
  console.log(`${problems.length ? "FAIL" : "ok  "} a Wasm client's counters in slot occurrences: claimed without a write, kept through a reorder and a move, mounted, dropped`);
  for (const p of problems) console.log(`       ${p}`);
  failed += problems.length ? 1 : 0;
  const errors = b.events.filter((e) => e.method === "Runtime.exceptionThrown");
  for (const e of errors) console.log("exception:", e.params.exceptionDetails.exception?.description ?? e.params.exceptionDetails.text);
  failed += errors.length;
} finally {
  await b.close();
  server.close();
}
console.log(failed ? `\n${failed} failed` : "\nok");
process.exit(failed ? 1 : 0);
