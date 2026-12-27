// Hydration of the server-rendering probe page (js-framework-benchmark's
// table, 1,000 rows), on Solid 2 and on Plasma, in headless Chrome. Each
// app hydrates its own server's page: Solid's with hydration keys
// (`renderToString`, hydratable), Plasma's without (it claims by its
// templates' shapes). Each sample is a fresh page load.
//
//   node measure.mjs [--runs N] [--rounds N]
//
// Build first: Plasma's server page into bench/out/plasma_ssr.wasm and its
// client into bench/out/plasma_hydrate.wasm (bench/web/README.md).
//
// Prints, per app, medians of: when its script starts, when the hydrate
// call starts and how long it takes (making the data, then claiming the
// page and binding it), when it ends, and the first contentful paint (ms
// from navigation start). Solid's client is one classic script at the end
// of the body, so it hydrates before the page first renders. Plasma's Wasm
// compiles while the page parses, and the result comes as a task, so the
// browser renders the page first and Plasma hydrates after.
// Checks that hydration wrote nothing to the DOM, and that a selection
// afterwards moves the "danger" class.
import { createServer } from "node:http";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { browsers, launch } from "../cdp.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..", "..");
const args = process.argv.slice(2);
const opt = (name, fallback) => (args.includes(name) ? Number(args[args.indexOf(name) + 1]) : fallback);
const RUNS = opt("--runs", 10);
const ROUNDS = opt("--rounds", 2);
const require = createRequire(join(here, "..", "package.json"));
const { transform } = require("@solidjs/compiler");
const { build } = require("esbuild");
const out = join(here, "out");
mkdirSync(out, { recursive: true });
const nodePaths = [join(here, "..", "node_modules")];

// ----- Solid: the server's page, and the client --------------------------------

const page = readFileSync(join(here, "..", "ssr", "page.jsx"), "utf8");
writeFileSync(
  join(out, "server.js"),
  transform(page, { filename: "page.jsx", generate: "ssr", hydratable: true, dev: false }).code +
    `\nexport { renderToString, generateHydrationScript } from "@solidjs/web";\n`
);
await build({
  entryPoints: [join(out, "server.js")],
  bundle: true,
  format: "esm",
  platform: "node",
  conditions: ["production", "node"],
  define: { "process.env.NODE_ENV": '"production"' },
  nodePaths,
  outfile: join(out, "server.bundle.js"),
  logLevel: "error",
});
const server = await import(join(out, "server.bundle.js"));
const solidHtml = server.renderToString(() => server.Page({ rows: server.rows(1000), selected: 5 }));
const solidHead = server.generateHydrationScript();
// The client: the page compiled for the DOM with hydration, then bundled.
mkdirSync(join(out, "client"), { recursive: true });
const jsx = { filename: "x.jsx", generate: "dom", hydratable: true, dev: false };
writeFileSync(join(out, "client", "page.jsx"), transform(page, jsx).code);
writeFileSync(
  join(out, "client", "client.jsx"),
  transform(readFileSync(join(here, "solid", "client.jsx"), "utf8").replaceAll("../../ssr/page.jsx", "./page.jsx"), jsx).code
);
await build({
  entryPoints: [join(out, "client", "client.jsx")],
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2022",
  conditions: ["production", "browser"],
  define: { "process.env.NODE_ENV": '"production"' },
  nodePaths,
  loader: { ".jsx": "js" },
  outfile: join(out, "solid-client.js"),
  legalComments: "none",
  logLevel: "error",
});

// ----- Plasma: the server's page ---------------------------------------------------

const ssr = (await WebAssembly.instantiate(readFileSync(join(repo, "bench", "out", "plasma_ssr.wasm")), {})).instance.exports;
ssr.__wasm_call_ctors?.();
const handle = ssr.ssr_setup(1000);
const len = ssr.ssr_render(handle, 1);
const bytes = new Uint8Array(len);
for (let i = 0; i < len; i++) bytes[i] = ssr.ssr_byte(handle, i);
const plasmaHtml = new TextDecoder().decode(bytes);

// The client: the loader and the host's JS half, bundled as Solid's is.
await build({
  entryPoints: [join(here, "plasma", "client.js")],
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2022",
  outfile: join(out, "plasma-client.js"),
  legalComments: "none",
  logLevel: "error",
});
// The Wasm compiles while the page parses; the client instantiates it.
const plasmaHead = `<script>window.__plasmaModule = WebAssembly.compileStreaming(fetch("app.wasm"));</script>`;

const doc = (head, body, script) =>
  `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><title>hydrate</title>${head}</head><body><div id="main">${body}</div>${script}</body></html>`;
const files = {
  "/solid/": [doc(solidHead, solidHtml, `<script src="client.js"></script>`), "text/html"],
  "/solid/client.js": [readFileSync(join(out, "solid-client.js")), "text/javascript"],
  "/plasma/": [doc(plasmaHead, plasmaHtml, `<script src="client.js"></script>`), "text/html"],
  "/plasma/client.js": [readFileSync(join(out, "plasma-client.js")), "text/javascript"],
  "/plasma/app.wasm": [readFileSync(process.env.PLASMA_HYDRATE_WASM ?? join(repo, "bench", "out", "plasma_hydrate.wasm")), "application/wasm"],
};
const http = createServer((req, res) => {
  const f = files[new URL(req.url, "http://x").pathname];
  if (!f) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": f[1] }).end(f[0]);
});
await new Promise((ok) => http.listen(0, "127.0.0.1", ok));
const origin = `http://127.0.0.1:${http.address().port}`;

// ----- runs --------------------------------------------------------------------------

async function load(b, app) {
  await b.send("Page.navigate", { url: `${origin}/${app}/` });
  for (let i = 0; i < 400; i++) {
    const r = await b.evaluate("window.__res ? { ...window.__res, fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime } : null").catch(() => null);
    if (r && r.fcp !== undefined) return r;
    await new Promise((ok) => setTimeout(ok, 25));
  }
  throw new Error(`${app}: no hydration result`);
}

async function check(b, app) {
  const r = await load(b, app);
  const problems = [];
  if (r.mutations) problems.push(`hydration wrote to the DOM (${r.mutations} records)`);
  const cls = (id) => `document.querySelectorAll("tbody>tr")[${id - 1}].getAttribute("class")`;
  if ((await b.evaluate(cls(5))) !== "danger") problems.push("row 5 not selected after hydration");
  await b.evaluate("(async () => { __select(7); await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))); })()");
  if ((await b.evaluate(cls(7))) !== "danger") problems.push("row 7 not selected after __select(7)");
  if ((await b.evaluate(cls(5))) !== null) problems.push("row 5 still has a class after __select(7)");
  const rows = await b.evaluate(`document.querySelectorAll("tbody>tr").length`);
  if (rows !== 1000) problems.push(`${rows} rows`);
  return problems;
}

const median = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
const all = { solid: { call: [], done: [], start: [], ready: [] }, plasma: { call: [], done: [], start: [], ready: [] } };
try {
  for (const app of ["solid", "plasma"]) {
    const b = await launch();
    await b.send("Page.enable");
    const problems = await check(b, app);
    console.log(`${app}: ${problems.length ? "FAIL " + problems.join("; ") : "ok"}`);
    await b.close();
    if (problems.length) process.exitCode = 1;
  }
  for (let round = 0; round < ROUNDS; round++) {
    for (const app of round % 2 ? ["plasma", "solid"] : ["solid", "plasma"]) {
      const b = await launch();
      await b.send("Page.enable");
      for (let i = 0; i < 2 + RUNS; i++) {
        const r = await load(b, app);
        if (i >= 2) {
          for (const k of ["call", "done", "start", "ready", "fcp"]) (all[app][k] ??= []).push(r[k] ?? NaN);
        }
      }
      await b.close();
    }
  }
  console.log(`load ${readFileSync("/proc/loadavg", "utf8").split(" ").slice(0, 3).join(" ")}  (medians of ${ROUNDS * RUNS})`);
  console.log("(ms from navigation start, except the call)".padEnd(34), "solid ms", " plasma ms", " plasma/solid");
  for (const [k, what] of [["start", "script starts"], ["ready", "hydrate call starts"], ["call", "hydrate call"], ["done", "hydrated"], ["fcp", "first contentful paint"]]) {
    const s = median(all.solid[k]);
    const p = median(all.plasma[k]);
    console.log(what.padEnd(34), s.toFixed(2).padStart(8), p.toFixed(2).padStart(10), `  ${(p / s).toFixed(2)}×`);
  }
  const kb = (n) => (n / 1024).toFixed(1);
  const { brotliCompressSync } = await import("node:zlib");
  const br = (b) => kb(brotliCompressSync(b).length);
  console.log(`page: solid ${kb(files["/solid/"][0].length)} KB, plasma ${kb(files["/plasma/"][0].length)} KB`);
  console.log(`client, brotli: solid ${br(files["/solid/client.js"][0])} KB; plasma ${br(files["/plasma/client.js"][0])} KB JS + ${br(files["/plasma/app.wasm"][0])} KB Wasm`);
} finally {
  http.close();
  for (const c of browsers) c.kill();
}
