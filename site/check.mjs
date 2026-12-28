// Check the site, built (node build.mjs): its server in Node and as a
// Cloudflare Worker (wrangler dev, on this machine), and the page in
// headless Chrome.
//   node check.mjs            Node, then the Worker
//   node check.mjs --node     Node only
//
// - The Worker's page is the Node server's, byte for byte, and its static
//   files are public/'s.
// - In Chrome: no errors; the three islands hydrate, and hydration writes
//   nothing to them; each island answers, by the rules it shows: the
//   graph's run counts follow Solid's (a memo that comes out the same
//   stops the update), the keyed cells keep their nodes when they move, and
//   the counter counts. The x-ray outlines the islands.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { launch } from "../bench/web/cdp.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const problems = [];
const fail = (what) => problems.push(what);
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

// Servers this run started, each in a process group of its own (wrangler
// runs workerd under it), so that stopping one stops all of it.
const servers = new Set();
const alive = (c) => { try { process.kill(-c.pid, 0); return true; } catch { return false; } };
async function end(c) {
  try { process.kill(-c.pid, "SIGTERM"); } catch {}
  for (let i = 0; i < 100 && alive(c); i++) await sleep(50);
  if (alive(c)) { try { process.kill(-c.pid, "SIGKILL"); } catch {} }
  servers.delete(c);
}
process.on("exit", () => { for (const c of servers) { try { process.kill(-c.pid, "SIGKILL"); } catch {} } });
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, () => { for (const c of servers) { try { process.kill(-c.pid, "SIGTERM"); } catch {} } process.exit(130); });

async function serve(command, args, env = {}) {
  const port = 8800 + Math.floor(Math.random() * 1000);
  const c = spawn(command, [...args, "--port", String(port)], { cwd: here, detached: true, stdio: "ignore", env: { ...process.env, ...env } });
  servers.add(c);
  const origin = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 300; i++) {
    try { if ((await fetch(`${origin}/`)).ok) return { origin, close: () => end(c) }; } catch {}
    await sleep(100);
  }
  await end(c);
  throw new Error(`${command} ${args.join(" ")} did not start`);
}

const bytes = async (url) => {
  const r = await fetch(url);
  return { status: r.status, type: r.headers.get("content-type"), body: Buffer.from(await r.arrayBuffer()) };
};
const ASSETS = ["/assets/client.js", "/assets/client.wasm", "/assets/site.css", "/assets/fonts/anton-latin-400-normal.woff2"];

// ----- the page in Chrome -------------------------------------------------------------

async function browse(origin) {
  const b = await launch();
  try {
    await b.send("Page.enable");
    await b.send("Runtime.enable");
    await b.send("Log.enable");
    await b.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await b.send("Page.navigate", { url: `${origin}/` });
    let site;
    for (let i = 0; i < 200 && !site; i++) { await sleep(50); site = await b.evaluate("window.__site"); }
    if (!site) return fail("chrome: the client did not finish hydrating");
    if (site.islands !== 3) fail(`chrome: ${site.islands} islands, not 3`);
    if (site.mutations !== 0) fail(`chrome: hydration wrote to the islands (${site.mutations} mutations)`);
    console.log(`  hydrated 3 islands in ${site.hydrate.toFixed(1)} ms (the host's apply ${site.apply.toFixed(1)} ms), writing nothing`);

    const ev = (js) => b.evaluate(`(() => { ${js} })()`);
    const click = (sel, i = 0) => ev(`document.querySelectorAll(${JSON.stringify(sel)})[${i}].click()`);
    // The graph: each node's value, and its runs (writes, for a signal).
    const graph = () => ev(`
      const t = [...document.querySelectorAll(".graph-svg > g")].map((g) => [g.querySelector(".kind").textContent, g.querySelector(".val").textContent, g.querySelector(".runs").textContent]);
      return Object.fromEntries(t.map(([k, v, r]) => [k, v + " | " + r]));`);
    const want = (label, got, expect) => {
      for (const [k, v] of Object.entries(expect)) if (got[k] !== v) fail(`graph, ${label}: ${k} is "${got[k]}", not "${v}"`);
    };
    want("hydrated", await graph(), { "signal a": "2 | writes 0", "signal b": "3 | writes 0", "memo sum": "5 | runs 1", "memo parity": "odd | runs 1" });
    await click(".graph-controls .btn", 0); // a + 1: everything runs
    await sleep(30);
    let g = await graph();
    want("a + 1", g, { "signal a": "3 | writes 1", "memo sum": "6 | runs 2", "memo parity": "even | runs 2" });
    let effects = await ev(`return [...document.querySelectorAll(".graph-svg > g")].filter((g) => g.querySelector(".kind").textContent === "effect").map((g) => g.querySelector(".val").textContent + " | " + g.querySelector(".runs").textContent)`);
    if (effects.join() !== "sum = 6 | runs 2,even | runs 2") fail(`graph, a + 1: effects ${effects}`);
    await click(".graph-controls .btn", 1); // b + 2: parity reruns, comes out the same; its effect stays
    await sleep(30);
    g = await graph();
    want("b + 2", g, { "signal b": "5 | writes 1", "memo sum": "8 | runs 3", "memo parity": "even | runs 3" });
    effects = await ev(`return [...document.querySelectorAll(".graph-svg > g")].filter((g) => g.querySelector(".kind").textContent === "effect").map((g) => g.querySelector(".val").textContent + " | " + g.querySelector(".runs").textContent)`);
    if (effects.join() !== "sum = 8 | runs 3,even | runs 2") fail(`graph, b + 2: effects ${effects}`);
    await click(".graph-controls .btn", 2); // a + 1, b - 1 in one batch: sum runs once, is 8 again, and stops
    await sleep(30);
    g = await graph();
    want("both", g, { "signal a": "4 | writes 2", "signal b": "4 | writes 2", "memo sum": "8 | runs 4", "memo parity": "even | runs 3" });
    effects = await ev(`return [...document.querySelectorAll(".graph-svg > g")].filter((g) => g.querySelector(".kind").textContent === "effect").map((g) => g.querySelector(".val").textContent + " | " + g.querySelector(".runs").textContent)`);
    if (effects.join() !== "sum = 8 | runs 3,even | runs 2") fail(`graph, both: effects ${effects}`);
    const flashed = await ev(`return document.querySelector(".graph-svg > g:nth-child(4)").getAttribute("class")`);
    if (!/^node memo flash-[ab]$/.test(flashed)) fail(`graph: memo sum's class is "${flashed}"`);
    console.log("  graph: run counts follow Solid's rules (b + 2 stops at parity; the batch stops at sum)");

    // The cells: keyed, so a move keeps each node.
    const cells = () => ev(`return [...document.querySelectorAll(".cell")].map((c) => (c.$$id ??= Math.random().toString(36).slice(2)) && c.textContent + ":" + c.$$id)`);
    const before = await cells();
    if (before.map((c) => c.split(":")[0]).join() !== "1,2,3,4,5,6") fail(`cells: hydrated as ${before}`);
    await click(".cell-controls .btn", 2); // reverse
    await sleep(30);
    const reversed = await cells();
    if (reversed.join() !== [...before].reverse().join()) fail(`cells: reversed as ${reversed.map((c) => c.split(":")[0])}, or with new nodes`);
    await click(".cell-controls .btn", 0); // add
    await sleep(30);
    const added = await cells();
    if (added.length !== 7 || added[6].split(":")[0] !== "7" || added.slice(0, 6).join() !== reversed.join()) fail(`cells: after add ${added.map((c) => c.split(":")[0])}`);
    const style = await ev(`return document.querySelectorAll(".cell")[6].getAttribute("style")`);
    if (!/^--tilt:-?\d+deg;--shade:\d+%$/.test(style ?? "")) fail(`cells: the new cell's style is "${style}"`);
    await click(".cell-controls .btn", 1); // shuffle
    await sleep(30);
    const shuffled = await cells();
    if ([...shuffled].sort().join() !== [...added].sort().join()) fail("cells: a shuffle made or lost a node");
    await click(".cell-controls .btn", 3); // drop the first
    await sleep(30);
    const dropped = await cells();
    if (dropped.join() !== shuffled.slice(1).join()) fail(`cells: drop first left ${dropped.map((c) => c.split(":")[0])}`);
    const stat = await ev(`return document.querySelector("[data-stat]").textContent`);
    if (!/^frame \d+: \d+ words · \d+ bytes of text · 1 call$/.test(stat)) fail(`inspector: "${stat}"`);
    console.log(`  cells: moved, added and dropped by key, keeping their nodes; inspector: "${stat}"`);

    // The counter.
    await click(".counter .btn", 1);
    await click(".counter .btn", 1);
    await click(".counter .btn", 0);
    await sleep(30);
    const count = await ev(`return document.querySelector(".counter .count").textContent`);
    if (count !== "8") fail(`counter: 7, +1, +1, -1 is ${count}`);
    console.log("  counter: 7 + 1 + 1 - 1 = " + count);

    // The x-ray, by CSS alone.
    await ev(`document.getElementById("xray").click()`);
    const outlined = await ev(`return [...document.querySelectorAll("plasma-island > *")].filter((e) => getComputedStyle(e).outlineStyle === "dashed").length`);
    if (outlined !== 3) fail(`x-ray outlines ${outlined} islands, not 3`);

    for (const e of b.events) {
      if (e.method === "Runtime.exceptionThrown") fail(`chrome: ${e.params.exceptionDetails.exception?.description ?? e.params.exceptionDetails.text}`);
      if (e.method === "Runtime.consoleAPICalled" && e.params.type === "error") fail(`chrome console: ${JSON.stringify(e.params.args).slice(0, 200)}`);
      if (e.method === "Log.entryAdded" && e.params.entry.level === "error") fail(`chrome: ${e.params.entry.text} ${e.params.entry.url ?? ""}`);
    }
  } finally {
    await b.close();
  }
}

// ----- Node ------------------------------------------------------------------------------

console.log("node:");
const node = await serve("node", ["server.mjs"]);
let page;
try {
  page = await bytes(`${node.origin}/`);
  if (page.status !== 200 || !page.type.startsWith("text/html")) fail(`node: / is ${page.status} ${page.type}`);
  const html = page.body.toString();
  const facts = JSON.parse(readFileSync(join(here, "dist", "facts.json"), "utf8"));
  const kb = (n) => (n / 1024).toFixed(1) + " KB";
  if (!html.includes(`this page: ${kb(page.body.length)} of html`)) fail(`node: the footer does not say ${kb(page.body.length)}`);
  if (!html.includes(`${kb(facts.clientJs)} of js and ${kb(facts.clientWasm)} of wasm`)) fail("node: the client's sizes are not the built ones");
  if ((await bytes(`${node.origin}/nowhere`)).status !== 404) fail("node: /nowhere is not 404");
  console.log(`  / is ${kb(page.body.length)}; client ${kb(facts.clientJs)} js + ${kb(facts.clientWasm)} wasm`);
  await browse(node.origin);
} finally {
  await node.close();
}

// ----- the Worker -----------------------------------------------------------------------

if (!process.argv.includes("--node")) {
  console.log("worker (wrangler dev):");
  const w = await serve("npx", ["wrangler", "dev", "--ip", "127.0.0.1"], { WRANGLER_SEND_METRICS: "false", CI: "1" });
  try {
    const p = await bytes(`${w.origin}/`);
    if (!p.body.equals(page.body)) fail(`worker: / differs from node's (${p.body.length} bytes against ${page.body.length})`);
    if (!(p.type ?? "").startsWith("text/html")) fail(`worker: / is ${p.type}`);
    for (const a of ASSETS) {
      const r = await bytes(`${w.origin}${a}`);
      if (r.status !== 200 || !r.body.equals(readFileSync(join(here, "public", a)))) fail(`worker: ${a} is not public/'s (${r.status})`);
    }
    if ((await bytes(`${w.origin}/nowhere`)).status !== 404) fail("worker: /nowhere is not 404");
    console.log("  / is node's, byte for byte; the assets are public/'s");
    await browse(w.origin);
  } finally {
    await w.close();
  }
}

if (problems.length) {
  console.log(`\n${problems.length} problem(s):`);
  for (const p of problems) console.log("  - " + p);
  process.exit(1);
}
console.log("\nok");
