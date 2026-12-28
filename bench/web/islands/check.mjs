// Islands: a page that is the server's markup, with parts that hydrate
// each on their own, on Solid 2 (`<NoHydration>`, `<Hydration>`, and
// `hydrate` with each island's `renderId`) and on Plasma
// (web/islands.blood), in headless Chrome. Each app hydrates its own
// server's page: ./page.jsx on Solid's server, plasma/server on Plasma's.
// The page has a 200-row static table and three islands: two counters and
// a picker. Each island's component and props come from a payload after
// it; each client holds only the islands' code.
//
//   node check.mjs [--runs N] [--rounds N]
//
// Build Plasma's side first: `node plasma/build.mjs` (bench/out/islands_*.wasm).
//
// Checks that both servers' pages are the same, that hydration wrote
// nothing to the DOM, and that the same clicks give the same DOM on both.
// The DOM is compared in a canonical form: comments (markers), hydration
// keys and payload scripts left out, adjacent text joined, attributes
// sorted, and each app's island wrapper (`solid-island`, `plasma-island`)
// named `island`. Then prints, per app, medians over fresh page loads of
// when the hydration starts and how long it takes, and the clients' sizes.
import { createServer } from "node:http";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { brotliCompressSync } from "node:zlib";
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
const nodePaths = [join(here, "..", "node_modules")];

// ----- Solid: the server's page, and the client --------------------------------

for (const [dir, generate] of [["server", "ssr"], ["client", "dom"]]) {
  mkdirSync(join(out, dir, "solid"), { recursive: true });
  for (const f of ["page.jsx", "islands.jsx", "solid/client.jsx"]) {
    const code = transform(readFileSync(join(here, f), "utf8"), { filename: f, generate, hydratable: true, dev: false }).code;
    writeFileSync(join(out, dir, f), code);
  }
}
await build({
  entryPoints: [join(out, "server", "page.jsx")],
  bundle: true,
  format: "esm",
  platform: "node",
  conditions: ["production", "node"],
  define: { "process.env.NODE_ENV": '"production"' },
  nodePaths,
  loader: { ".jsx": "js" },
  outfile: join(out, "server.bundle.mjs"),
  logLevel: "error",
});
const solidServer = await import(join(out, "server.bundle.mjs"));
const solidHtml = solidServer.renderToString(() => solidServer.Page());
const solidHead = solidServer.generateHydrationScript();
await build({
  entryPoints: [join(out, "client", "solid", "client.jsx")],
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

// ----- Plasma: the server's page (built by plasma/build.mjs) -----------------------

let plasmaHtml = "";
const dec = new TextDecoder();
const ssr = (
  await WebAssembly.instantiate(readFileSync(join(repo, "bench", "out", "islands_server.wasm")), {
    env: { isl_emit: (at, len) => (plasmaHtml += dec.decode(new Uint8Array(ssr.memory.buffer, at >>> 0, len >>> 0))) },
  })
).instance.exports;
ssr.__wasm_call_ctors?.();
ssr.isl_render();
// The Wasm compiles while the page parses; the client instantiates it.
const plasmaHead = `<script>window.__plasmaModule = WebAssembly.compileStreaming(fetch("app.wasm"));</script>`;

const doc = (head, body) =>
  `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><title>islands</title>${head}</head><body>${body}<script src="client.js"></script></body></html>`;
const files = {
  "/solid/": [doc(solidHead, solidHtml), "text/html"],
  "/solid/client.js": [readFileSync(join(out, "solid-client.js")), "text/javascript"],
  "/plasma/": [doc(plasmaHead, plasmaHtml), "text/html"],
  "/plasma/client.js": [readFileSync(join(out, "plasma-client.js")), "text/javascript"],
  "/plasma/app.wasm": [readFileSync(join(repo, "bench", "out", "islands_client.wasm")), "application/wasm"],
};
const http = createServer((req, res) => {
  const f = files[new URL(req.url, "http://x").pathname];
  if (!f) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": f[1] }).end(f[0]);
});
await new Promise((ok) => http.listen(0, "127.0.0.1", ok));
const origin = `http://127.0.0.1:${http.address().port}`;

// ----- the checks ----------------------------------------------------------------------

// The page's state, canonical.
const SNAPSHOT = `(() => {
  const canon = (n) => {
    let out = "";
    let text = "";
    const flush = () => { if (text) out += JSON.stringify(text); text = ""; };
    for (const c of n.childNodes) {
      if (c.nodeType === 3) { text += c.data; continue; }
      if (c.nodeType !== 1 || c.localName === "script") continue;
      flush();
      const attrs = [...c.attributes].filter((a) => a.name !== "_hk" && a.name !== "data-hk").map((a) => {
        let v = a.value;
        if (a.name === "class") v = v.split(/\\s+/).filter(Boolean).sort().join(" ");
        return a.name + "=" + JSON.stringify(v);
      }).sort();
      const name = c.localName.endsWith("-island") ? "island" : c.localName;
      out += "<" + name + (attrs.length ? " " + attrs.join(" ") : "") + ">" + canon(c) + "</" + name + ">";
    }
    flush();
    return out;
  };
  return canon(document.querySelector("main"));
})()`;

// What the server wrote, as the browser parses it.
async function served(b, app) {
  await b.send("Page.navigate", { url: `${origin}/${app}/?static` });
  for (let i = 0; i < 200; i++) {
    const s = await b.evaluate(`document.readyState === "complete" && document.querySelector("footer") ? true : null`).catch(() => null);
    if (s) break;
    await new Promise((ok) => setTimeout(ok, 25));
  }
  return b.evaluate(SNAPSHOT);
}

async function load(b, app) {
  await b.send("Page.navigate", { url: `${origin}/${app}/` });
  for (let i = 0; i < 400; i++) {
    const r = await b.evaluate("window.__res ? { ...window.__res, fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime } : null").catch(() => null);
    if (r && r.fcp !== undefined) return r;
    await new Promise((ok) => setTimeout(ok, 25));
  }
  throw new Error(`${app}: no hydration result`);
}

// Each step: a click, by selector and index among its matches.
const STEPS = [
  [".counter .inc", 0],
  [".counter .inc", 0],
  [".counter .dec", 1],
  [".counter .dec", 1],
  [".counter .dec", 1],
  [".picker li", 0],
  [".picker .add", 0],
  [".picker .add", 0],
  [".picker li", 4],
  [".counter .inc", 1],
  [".picker li", 2],
];

async function walk(b, app) {
  const r = await load(b, app);
  const states = [await b.evaluate(SNAPSHOT)];
  for (const [sel, k] of STEPS) {
    const found = await b.evaluate(`(async () => { const el = document.querySelectorAll(${JSON.stringify(sel)})[${k}]; if (!el) return false; el.click(); await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))); return true; })()`);
    states.push(found ? await b.evaluate(SNAPSHOT) : `no ${sel} #${k}`);
  }
  const errors = b.events.filter((e) => e.method === "Runtime.exceptionThrown").map((e) => e.params.exceptionDetails.exception?.description ?? e.params.exceptionDetails.text);
  return { r, states, errors };
}

const median = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
const all = { solid: {}, plasma: {} };
try {
  const b = await launch();
  await b.send("Page.enable");
  await b.send("Runtime.enable");
  const page = { solid: await served(b, "solid"), plasma: await served(b, "plasma") };
  const runs = { solid: await walk(b, "solid"), plasma: await walk(b, "plasma") };
  await b.close();
  const problems = [];
  if (page.solid !== page.plasma) problems.push(`the servers' pages differ:\n  solid  ${page.solid.slice(0, 400)}\n  plasma ${page.plasma.slice(0, 400)}`);
  for (const app of ["solid", "plasma"]) {
    const { r, states, errors } = runs[app];
    if (r.mutations) problems.push(`${app}: hydration wrote to the DOM (${r.mutations} records)`);
    if (r.islands !== 3) problems.push(`${app}: ${r.islands} islands hydrated`);
    if (errors.length) problems.push(`${app}: ${errors.join(" | ")}`);
    if (states[0] !== page[app]) problems.push(`${app}: hydration changed the page`);
  }
  const at = runs.solid.states.findIndex((s, i) => s !== runs.plasma.states[i]);
  if (at >= 0) {
    const s = runs.solid.states[at];
    const p = runs.plasma.states[at];
    let i = 0;
    while (s[i] === p[i]) i++;
    problems.push(`after ${at ? "step " + at + " (" + STEPS[at - 1].join(" #") + ")" : "hydration"}, the DOMs differ at ${i}:\n  solid  ${s.slice(Math.max(0, i - 80), i + 120)}\n  plasma ${p.slice(Math.max(0, i - 80), i + 120)}`);
  }
  const last = runs.plasma.states.at(-1);
  for (const want of [`"Apples: 5"`, `"Pears: 5"`, `"Chosen: blue"`, `"item 4"`]) if (!last.includes(want)) problems.push(`the last state has no ${want}`);
  console.log(problems.length ? "FAIL\n" + problems.join("\n") : `ok: the same page, hydrated without a write, and the same DOM after each of ${STEPS.length} clicks`);
  if (problems.length) process.exit(1);

  for (let round = 0; round < ROUNDS; round++) {
    for (const app of round % 2 ? ["plasma", "solid"] : ["solid", "plasma"]) {
      const b = await launch();
      await b.send("Page.enable");
      for (let i = 0; i < 2 + RUNS; i++) {
        const r = await load(b, app);
        if (i >= 2) for (const k of ["call", "done", "start", "ready", "fcp"]) (all[app][k] ??= []).push(r[k] ?? NaN);
      }
      await b.close();
    }
  }
  console.log(`load ${readFileSync("/proc/loadavg", "utf8").split(" ").slice(0, 3).join(" ")}  (medians of ${ROUNDS * RUNS})`);
  console.log("(ms from navigation start, except the call)".padEnd(44), "solid ms", " plasma ms", " plasma/solid");
  for (const [k, what] of [["start", "script starts"], ["ready", "hydration starts"], ["call", "hydration (3 islands)"], ["done", "hydrated"], ["fcp", "first contentful paint"]]) {
    const s = median(all.solid[k]);
    const p = median(all.plasma[k]);
    console.log(what.padEnd(44), s.toFixed(2).padStart(8), p.toFixed(2).padStart(10), `  ${(p / s).toFixed(2)}×`);
  }
  const kb = (n) => (n / 1024).toFixed(1);
  const br = (b) => kb(brotliCompressSync(b).length);
  console.log(`page: solid ${kb(files["/solid/"][0].length)} KB, plasma ${kb(files["/plasma/"][0].length)} KB`);
  console.log(`client, brotli: solid ${br(files["/solid/client.js"][0])} KB; plasma ${br(files["/plasma/client.js"][0])} KB JS + ${br(files["/plasma/app.wasm"][0])} KB Wasm`);
  console.log(`client, raw: solid ${kb(files["/solid/client.js"][0].length)} KB; plasma ${kb(files["/plasma/client.js"][0].length)} KB JS + ${kb(files["/plasma/app.wasm"][0].length)} KB Wasm`);
} finally {
  http.close();
  for (const c of browsers) c.kill();
}
