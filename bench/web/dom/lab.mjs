// The DOM lab: js-framework-benchmark's operations on its keyed app, on
// Solid 2 (`solid/`) and on Plasma (`plasma/`), in headless Chrome, driven
// over the DevTools protocol (Node's built-in WebSocket; no dependencies).
//
//   node lab.mjs [--check] [--rounds N] [--runs N] [--apps plasma,solid]
//   node lab.mjs --jfb-time | --metrics | --counts | --dom | --profile | --jfb-memory
//
// Build first: `node solid/build.mjs`, and Plasma's app into
// bench/out/plasma_dom.wasm (see bench/web/README.md).
//
// --check verifies each app's DOM after every operation and times nothing.
// Otherwise each operation is timed from the click to the frame after it
// (a `requestAnimationFrame` then a task: script, style, layout and paint),
// `runs` times per round after a warmup, in a fresh browser per app and
// round, alternating apps. Medians are printed. This approximates
// js-framework-benchmark's click-to-paint measure from its trace
// (`--jfb-time` uses that measure); it is not that harness, and it runs
// without Bootstrap's CSS (the same for both apps). Timings are only
// meaningful on an idle machine.

import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const check = args.includes("--check");
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? Number(args[i + 1]) : fallback;
};
const ROUNDS = opt("--rounds", 3);
const RUNS = opt("--runs", 10);
const WARMUP = 3;

// ----- static server ---------------------------------------------------------

const types = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm" };
const repo = join(here, "..", "..", "..");
// `/solid/...` and `/plasma/...`; Plasma's Wasm and the host's JS come from
// the build and from web/js. An `-aa` suffix serves the same app under
// another name (an A/A run measures the harness's own noise).
const fileFor = (app, rest) => {
  const base = app?.endsWith("-aa") ? app.slice(0, -3) : app;
  if (base === "plasma" && rest === "app.wasm") return process.env.PLASMA_DOM_WASM ?? join(repo, "bench", "out", "plasma_dom.wasm");
  if (base === "plasma" && rest === "plasma-web.js") return join(repo, "web", "js", "plasma-web.js");
  if (base !== "plasma" && base !== "solid") return null;
  return join(here, base, rest || "index.html");
};
const server = createServer((req, res) => {
  const path = new URL(req.url, "http://x").pathname;
  const [, app, ...rest] = path.split("/");
  const file = fileFor(app, rest.join("/"));
  if (!file || !existsSync(file)) return res.writeHead(404).end();
  // Cross-origin isolation, which `performance.measureUserAgentSpecificMemory`
  // (js-framework-benchmark's memory measure) requires.
  res
    .writeHead(200, {
      "content-type": types[extname(file)] ?? "text/plain",
      "cross-origin-opener-policy": "same-origin",
      "cross-origin-embedder-policy": "require-corp",
    })
    .end(readFileSync(file));
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const origin = `http://127.0.0.1:${server.address().port}`;

// ----- a minimal DevTools client ----------------------------------------------

import { browsers, launch } from "../cdp.mjs";

// ----- the operations -----------------------------------------------------------

// Each runs in the page: `setup` brings the table to its start state,
// `act` is the timed click. Selectors are js-framework-benchmark's.
const ops = [
  ["create 1k", "clear", "run"],
  ["replace 1k", "run", "run"],
  ["update every 10th (1k)", "run", "update"],
  ["select row", "run", "select"],
  ["swap rows", "run", "swaprows"],
  ["remove row", "run", "remove"],
  ["create 10k", "clear", "runlots"],
  ["append 1k to 1k", "run", "add"],
  ["clear 1k", "run", "clear"],
];

const pageScript = `
window.__lab = {
  frame: () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))),
  jitter: () => new Promise((r) => setTimeout(r, Math.random() * 16.7)),
  click(what) {
    const q = (s) => document.querySelector(s);
    if (what === "select") q("tbody>tr:nth-of-type(2)>td:nth-of-type(2)>a").click();
    else if (what === "remove") q("tbody>tr:nth-of-type(4)>td:nth-of-type(3)>a>span:nth-of-type(1)").click();
    else q("#" + what).click();
  },
  async step(what) { this.click(what); await this.frame(); },
  async time(setup, act) {
    await this.step(setup);
    if (setup === "clear") await this.step("clear");
    await this.jitter();
    const t0 = performance.now();
    this.click(act);
    await this.frame();
    return performance.now() - t0;
  },
  rows() {
    return [...document.querySelectorAll("tbody>tr")].map((tr) =>
      (tr.className === "danger" ? "*" : "") + tr.children[0].textContent + ":" + tr.children[1].textContent);
  },
};`;

async function open(app) {
  const b = await launch();
  await b.send("Page.enable");
  await b.send("Page.navigate", { url: `${origin}/${app}/` });
  for (let i = 0; i < 200; i++) {
    const ready = await b.evaluate("!!document.querySelector('#run') && document.readyState === 'complete'");
    if (ready) break;
    await new Promise((r) => setTimeout(r, 50));
  }
  await b.evaluate(pageScript);
  return b;
}

// ----- --check: the DOM after each operation --------------------------------------

async function verify(app) {
  const b = await open(app);
  const rows = () => b.evaluate("__lab.rows()");
  const step = (w) => b.evaluate(`__lab.step(${JSON.stringify(w)})`);
  const problems = [];
  const expect = (what, ok) => ok || problems.push(what);
  await step("run");
  let r = await rows();
  expect("run: 1000 rows", r.length === 1000);
  const firstIds = r.map((x) => x.split(":")[0]);
  await step("update");
  r = await rows();
  expect("update: every 10th ends in !!!", r.every((x, i) => x.endsWith(" !!!") === (i % 10 === 0)));
  await step("select");
  r = await rows();
  expect("select: row 2 selected, only it", r[1].startsWith("*") && r.filter((x) => x.startsWith("*")).length === 1);
  await step("swaprows");
  r = await rows();
  const ids = r.map((x) => x.replace("*", "").split(":")[0]);
  expect("swap: rows 2 and 999 swapped", ids[1] === firstIds[998] && ids[998] === firstIds[1]);
  await step("remove");
  r = await rows();
  expect("remove: 999 rows, the 4th gone", r.length === 999 && !r.some((x) => x.replace("*", "").startsWith(ids[3] + ":")));
  await step("add");
  r = await rows();
  expect("append: 1999 rows", r.length === 1999);
  await step("runlots");
  r = await rows();
  expect("runlots: 10000 rows", r.length === 10000);
  await step("clear");
  r = await rows();
  expect("clear: no rows", r.length === 0);
  await b.close();
  return problems;
}

// ----- timing ---------------------------------------------------------------------------

const median = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1];

async function timeApp(app) {
  const b = await open(app);
  const out = {};
  for (const [name, setup, act] of ops) {
    const times = [];
    for (let i = 0; i < WARMUP + RUNS; i++) {
      const t = await b.evaluate(`__lab.time(${JSON.stringify(setup)}, ${JSON.stringify(act)})`);
      if (i >= WARMUP) times.push(t);
    }
    out[name] = times;
  }
  await b.close();
  return out;
}

// ----- --metrics: where each operation's time goes -------------------------------

// Chrome's own counters (Performance.getMetrics), as deltas around each
// timed click: script, style recalculation and layout CPU time. CPU time
// holds up under load far better than wall time.
const TIMES = ["ScriptDuration", "RecalcStyleDuration", "LayoutDuration", "TaskDuration"];
// `--counts`: how many style recalculations and layouts each operation
// causes, and the change in DOM nodes. Counts do not depend on load.
const COUNTS = ["RecalcStyleCount", "LayoutCount", "Nodes"];

async function metricsApp(app, runs, keys = TIMES, scale = 1000) {
  const b = await open(app);
  await b.send("Performance.enable", { timeDomain: "threadTicks" });
  const read = async () =>
    Object.fromEntries((await b.send("Performance.getMetrics")).result.metrics.map((m) => [m.name, m.value]));
  const out = {};
  for (const [name, setup, act] of ops) {
    const rows = [];
    for (let i = 0; i < WARMUP + runs; i++) {
      await b.evaluate(`__lab.step(${JSON.stringify(setup)})`);
      if (setup === "clear") await b.evaluate("__lab.step('clear')");
      const before = await read();
      await b.evaluate(`(async () => { __lab.click(${JSON.stringify(act)}); await __lab.frame(); })()`);
      const after = await read();
      const d = (k) => (after[k] - before[k]) * scale;
      if (i >= WARMUP) rows.push(keys.map(d));
    }
    out[name] = rows;
  }
  await b.close();
  return out;
}

// Medians per operation for each app against Solid's, and the geomeans.
function report(apps, all) {
  const others = apps.filter((a) => a !== "solid");
  console.log("operation".padEnd(26), "solid ms".padStart(9), ...others.map((a) => `${a} ms`.padStart(14)), ...others.map((a) => `  ${a}/solid`));
  const logSum = others.map(() => 0);
  for (const [name] of ops) {
    const s = median(all.solid[name]);
    const ws = others.map((a) => median(all[a][name]));
    ws.forEach((w, k) => (logSum[k] += Math.log(w / s)));
    console.log(name.padEnd(26), s.toFixed(2).padStart(9), ...ws.map((w) => w.toFixed(2).padStart(14)), ...ws.map((w, k) => `  ${(w / s).toFixed(2)}×`.padEnd(others[k].length + 9)));
  }
  others.forEach((a, k) => console.log(`geometric mean ${a}/solid: ${Math.exp(logSum[k] / ops.length).toFixed(2)}×`));
}

// ----- traces: js-framework-benchmark's own measure ------------------------------------

const TRACE_CATEGORIES = ["devtools.timeline", "v8", "v8.gc", "disabled-by-default-devtools.timeline.frame", "blink.user_timing"];

// One operation under a trace: its events, and the wall time the lab's own
// measure gives. `setup` has already run.
async function traceOne(b, act) {
  b.events.length = 0;
  await b.send("Tracing.start", { traceConfig: { includedCategories: TRACE_CATEGORIES }, transferMode: "ReportEvents" });
  // A random wait first, so the click falls anywhere in the 60 Hz frame
  // tick: a frame starts only on a tick, so a click at a fixed time after
  // the setup's frame would give each app its own share of the wait for it.
  const wall = await b.evaluate(`(async () => { await __lab.jitter(); const t0 = performance.now(); __lab.click(${JSON.stringify(act)}); await __lab.frame(); await __lab.frame(); return performance.now() - t0; })()`);
  await b.send("Tracing.end");
  for (let k = 0; k < 400 && !b.events.some((e) => e.method === "Tracing.tracingComplete"); k++) await new Promise((r) => setTimeout(r, 25));
  const evs = b.events.filter((e) => e.method === "Tracing.dataCollected").flatMap((e) => e.params.value);
  const tids = new Map();
  for (const e of evs) if (e.name === "thread_name") tids.set(`${e.pid}:${e.tid}`, e.args.name);
  return { evs, tids, wall };
}

// js-framework-benchmark's duration (webdriver-ts, `computeResultsCPU`):
// from the start of the click's EventDispatch to the end of the last Paint
// (or Commit) after it, on the renderer's main thread.
function clickToPaint({ evs, tids }) {
  const mainThread = (e) => tids.get(`${e.pid}:${e.tid}`) === "CrRendererMain";
  const click = evs.find((e) => e.name === "EventDispatch" && e.args?.data?.type === "click" && mainThread(e));
  if (!click) return NaN;
  let end = 0;
  for (const e of evs) {
    if ((e.name === "Paint" || e.name === "Commit") && e.ts >= click.ts && mainThread(e)) end = Math.max(end, e.ts + (e.dur ?? 0));
  }
  // No paint (an operation that changes nothing visible): the click alone.
  if (!end) end = click.ts + (click.dur ?? 0);
  return (end - click.ts) / 1000;
}

async function jfbTimeApp(app) {
  const b = await open(app);
  const out = {};
  for (const [name, setup, act] of ops) {
    const times = [];
    for (let i = 0; i < WARMUP + RUNS; i++) {
      await b.evaluate(`__lab.step(${JSON.stringify(setup)})`);
      if (setup === "clear") await b.evaluate("__lab.step('clear')");
      const t = await traceOne(b, act);
      if (i >= WARMUP) times.push(clickToPaint(t));
    }
    out[name] = times;
  }
  await b.close();
  return out;
}

// ----- --profile: Plasma's JS hot spots on create 1k --------------------------------

async function profilePlasma(runs) {
  const b = await open("plasma");
  await b.send("Profiler.enable");
  await b.send("Profiler.setSamplingInterval", { interval: 50 });
  await b.send("Profiler.start");
  for (let i = 0; i < runs; i++) {
    await b.evaluate("__lab.time('clear', 'run')");
  }
  const { result } = await b.send("Profiler.stop");
  await b.close();
  const nodes = new Map(result.profile.nodes.map((n) => [n.id, n]));
  const self = new Map();
  const deltas = result.profile.timeDeltas;
  result.profile.samples.forEach((id, k) => {
    const n = nodes.get(id);
    const name = `${n.callFrame.functionName || "(anonymous)"} ${n.callFrame.url.split("/").pop()}:${n.callFrame.lineNumber + 1}`;
    self.set(name, (self.get(name) ?? 0) + (deltas[k] ?? 0));
  });
  const total = [...self.values()].reduce((a, b) => a + b, 0);
  for (const [name, us] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 25)) {
    console.log(`${((100 * us) / total).toFixed(1).padStart(5)}%  ${name}`);
  }
}

// ----- --jfb-memory: js-framework-benchmark's own memory benchmarks ---------------

// Its active memory rows (webdriver-ts `benchmarksPuppeteer.ts`): ready, run
// (1k rows) and create/clear 5×; each on a fresh page, then a forced GC, a
// 40 ms wait and `performance.measureUserAgentSpecificMemory()`, which
// counts everything the page uses (JS heap, DOM, Wasm memory).
const jfbMemory = [
  ["ready memory", []],
  ["run memory (1k rows)", ["run"]],
  ["create/clear 5× 1k", ["run", "clear", "run", "clear", "run", "clear", "run", "clear", "run", "clear"]],
];

async function jfbMemoryApp(app, runs) {
  const out = {};
  for (const [name, steps] of jfbMemory) {
    const results = [];
    for (let r = 0; r < runs; r++) {
      const b = await open(app);
      for (const s of steps) await b.evaluate(`__lab.step(${JSON.stringify(s)})`);
      await b.send("HeapProfiler.enable");
      await b.send("HeapProfiler.collectGarbage");
      await new Promise((ok) => setTimeout(ok, 40));
      // The API does not count Wasm linear memory, so Plasma's is added
      // for the fair figure.
      const api = await b.evaluate("performance.measureUserAgentSpecificMemory().then((m) => m.bytes)");
      const wasm = await b.evaluate("globalThis.__plasma ? __plasma.memory.buffer.byteLength : 0");
      results.push([api, api + wasm]);
      await b.close();
    }
    out[name] = results;
  }
  return out;
}

try {
  if (args.includes("--jfb-memory")) {
    const runs = opt("--runs", 3);
    // `--apps solid,plasma,...`: each build against Solid.
    const i = args.indexOf("--apps");
    const others = (i >= 0 ? args[i + 1].split(",") : ["plasma"]).filter((a) => a !== "solid");
    const res = { solid: await jfbMemoryApp("solid", runs) };
    for (const a of others) res[a] = await jfbMemoryApp(a, runs);
    const mb = (x) => (x / 1048576).toFixed(2).padStart(7);
    console.log(`js-framework-benchmark memory (measureUserAgentSpecificMemory, medians of ${runs}, a fresh page each)`);
    for (const a of others) {
      console.log("benchmark".padEnd(24), "solid MB", `  ${a} (API only)`, `  ${a} + wasm memory`);
      for (const [name] of jfbMemory) {
        const s = median(res.solid[name].map((r) => r[1]));
        const wApi = median(res[a][name].map((r) => r[0]));
        const wAll = median(res[a][name].map((r) => r[1]));
        console.log(name.padEnd(24), mb(s), `${mb(wApi)} ${(wApi / s).toFixed(2)}×`.padStart(17), `${mb(wAll)} ${(wAll / s).toFixed(2)}×`.padStart(20));
      }
    }
  } else if (args.includes("--dom")) {
    // The DOM each app builds for one row and for the page shell, to
    // compare (style and layout costs depend on it).
    for (const app of ["solid", "plasma"]) {
      const b = await open(app);
      await b.evaluate("__lab.step('run')");
      const r = await b.evaluate(`(() => {
        const tr = document.querySelector('tbody>tr');
        const kinds = (n) => [...n.childNodes].map((c) => c.nodeType === 3 ? 'text:' + JSON.stringify(c.data) : c.nodeType === 8 ? 'comment' : c.nodeName.toLowerCase());
        return {
          row: tr.outerHTML,
          rowKinds: [...tr.querySelectorAll('*')].map((e) => e.nodeName.toLowerCase() + '[' + kinds(e).join(',') + ']').join(' '),
          tbodyKinds: [...new Set(kinds(document.querySelector('tbody')))].join(','),
          nodes: document.querySelectorAll('*').length,
          textNodes: document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT).nextNode() ? (() => { let w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), n = 0; while (w.nextNode()) n++; return n; })() : 0,
          comments: (() => { let w = document.createTreeWalker(document.body, NodeFilter.SHOW_COMMENT), n = 0; while (w.nextNode()) n++; return n; })(),
          main: (() => { const h = document.getElementById('main').innerHTML; const a = h.indexOf('<tbody'), b = h.lastIndexOf('</tbody>'); return h.slice(0, a) + '<tbody>…' + h.slice(b); })(),
        };
      })()`);
      console.log(`== ${app}\n${JSON.stringify(r, null, 1)}`);
      await b.close();
    }
  } else if (args.includes("--profile")) {
    await profilePlasma(RUNS);
  } else if (args.includes("--jfb-time")) {
    // Timing by js-framework-benchmark's measure (click to last paint, from
    // a trace) instead of the lab's click-to-next-frame. Rounds alternate.
    const i = args.indexOf("--apps");
    const apps = i >= 0 ? args[i + 1].split(",") : ["solid", "plasma"];
    const all = Object.fromEntries(apps.map((a) => [a, {}]));
    for (let round = 0; round < ROUNDS; round++) {
      for (const app of round % 2 ? [...apps].reverse() : apps) {
        const r = await jfbTimeApp(app);
        for (const [k, v] of Object.entries(r)) (all[app][k] ??= []).push(...v);
      }
    }
    console.log(`load ${readFileSync("/proc/loadavg", "utf8").split(" ").slice(0, 3).join(" ")}  (click to paint, medians of ${ROUNDS * RUNS})`);
    report(apps, all);
  } else if (args.includes("--slow")) {
    // A slow run of one operation on one app (over `--over` ms click to
    // paint): every thread's events from the click to the frame.
    const which = args[args.indexOf("--slow") + 1] ?? "remove row";
    const app = args.includes("--app") ? args[args.indexOf("--app") + 1] : "plasma";
    const over = opt("--over", 14);
    const [, setup, act] = ops.find(([n]) => n === which);
    const b = await open(app);
    for (let i = 0; i < 40; i++) {
      await b.evaluate(`__lab.step(${JSON.stringify(setup)})`);
      const t = await traceOne(b, act);
      const ms = clickToPaint(t);
      if (i < WARMUP || ms < over) continue;
      const click = t.evs.find((e) => e.name === "EventDispatch" && e.args?.data?.type === "click" && t.tids.get(`${e.pid}:${e.tid}`) === "CrRendererMain");
      console.log(`== ${app}: ${which}, click to paint ${ms.toFixed(2)} ms`);
      const rows = t.evs.filter((e) => e.ts >= click.ts - 30000 && e.ts - click.ts < ms * 1000 && ((e.dur ?? 0) >= 30 || /Frame|Vsync|Begin|Commit|Draw/.test(e.name))).sort((x, y) => x.ts - y.ts);
      for (const e of rows.slice(0, 140)) console.log(((e.ts - click.ts) / 1000).toFixed(2).padStart(8), ((e.dur ?? 0) / 1000).toFixed(2).padStart(7), (t.tids.get(`${e.pid}:${e.tid}`) ?? "?").slice(0, 22).padEnd(22), e.ph, e.name);
      break;
    }
    await b.close();
  } else if (args.includes("--spread")) {
    // One operation's click-to-paint times, sorted, per app: whether they
    // split into frames that started at once and frames that waited a vsync.
    const which = args[args.indexOf("--spread") + 1] ?? "remove row";
    const [, setup, act] = ops.find(([n]) => n === which);
    for (const app of ["solid", "plasma"]) {
      const b = await open(app);
      const ts = [];
      for (let i = 0; i < WARMUP + RUNS; i++) {
        await b.evaluate(`__lab.step(${JSON.stringify(setup)})`);
        if (setup === "clear") await b.evaluate("__lab.step('clear')");
        const t = await traceOne(b, act);
        if (i >= WARMUP) ts.push(clickToPaint(t));
      }
      await b.close();
      console.log(app.padEnd(7), ts.sort((x, y) => x - y).map((x) => x.toFixed(1)).join(" "));
    }
  } else if (args.includes("--timeline")) {
    // One operation's main-thread events from the click on, for each app,
    // in order (ms from the click): where the time between them goes.
    const which = args[args.indexOf("--timeline") + 1] ?? "remove row";
    const [, setup, act] = ops.find(([n]) => n === which);
    for (const app of ["solid", "plasma"]) {
      const b = await open(app);
      for (let i = 0; i < WARMUP; i++) {
        await b.evaluate(`__lab.step(${JSON.stringify(setup)})`);
        if (setup === "clear") await b.evaluate("__lab.step('clear')");
        await b.evaluate(`__lab.step(${JSON.stringify(act)})`);
      }
      await b.evaluate(`__lab.step(${JSON.stringify(setup)})`);
      if (setup === "clear") await b.evaluate("__lab.step('clear')");
      const t = await traceOne(b, act);
      await b.close();
      const main = (e) => t.tids.get(`${e.pid}:${e.tid}`) === "CrRendererMain";
      const click = t.evs.find((e) => e.name === "EventDispatch" && e.args?.data?.type === "click" && main(e));
      console.log(`== ${app}: ${which}, click to paint ${clickToPaint(t).toFixed(2)} ms`);
      const rows = t.evs.filter((e) => main(e) && e.ts >= click.ts && e.ts - click.ts < (process.env.TL_MS ?? 1e9) * 1000 && ((e.dur ?? 0) >= (process.env.TL_MIN ?? 50) || e.ph !== "X")).sort((x, y) => x.ts - y.ts);
      for (const e of rows.slice(0, 80)) console.log(((e.ts - click.ts) / 1000).toFixed(2).padStart(8), ((e.dur ?? 0) / 1000).toFixed(2).padStart(7), e.ph, e.name, e.args?.data?.type ?? "");
    }
  } else if (args.includes("--trace")) {
    // The trace events of one timed operation (default replace 1k), by
    // name, with counts and summed durations on the renderer's main thread
    // and elsewhere: which work falls outside the main thread's tasks.
    const which = args[args.indexOf("--trace") + 1]?.startsWith("--") ? "replace 1k" : (args[args.indexOf("--trace") + 1] ?? "replace 1k");
    const [, setup, act] = ops.find(([n]) => n === which);
    for (const app of ["solid", "plasma"]) {
      const b = await open(app);
      const sums = new Map();
      for (let i = 0; i < WARMUP + RUNS; i++) {
        await b.evaluate(`__lab.step(${JSON.stringify(setup)})`);
        if (setup === "clear") await b.evaluate("__lab.step('clear')");
        if (i < WARMUP) {
          await b.evaluate(`__lab.step(${JSON.stringify(act)})`);
          continue;
        }
        const t = await traceOne(b, act);
        const { evs, tids, wall } = t;
        const add = (k, d) => { const v = sums.get(k) ?? [0, 0]; v[0]++; v[1] += d; sums.set(k, v); };
        add("(wall, two frames ms)", wall);
        add("(click to paint ms)", clickToPaint(t));
        for (const e of evs) {
          if (e.ph !== "X" || !e.dur) continue;
          const thread = tids.get(`${e.pid}:${e.tid}`) ?? "?";
          if (!/CrRendererMain|V8|Worker|Compositor|Raster|Thread/.test(thread)) continue;
          add(`${thread.padEnd(22)} ${e.name}`, e.dur / 1000);
        }
      }
      await b.close();
      console.log(`== ${app}: ${which}, per run (${RUNS} runs)`);
      const rows = [...sums].map(([k, [n, d]]) => [k, n / RUNS, d / RUNS]).filter((r) => r[2] >= 0.2).sort((a, b) => b[2] - a[2]);
      for (const [k, n, d] of rows.slice(0, 25)) console.log(d.toFixed(2).padStart(8), "ms", n.toFixed(1).padStart(6), "×", k);
    }
  } else if (args.includes("--counts")) {
    const res = { solid: await metricsApp("solid", RUNS, COUNTS, 1), plasma: await metricsApp("plasma", RUNS, COUNTS, 1) };
    console.log(`(medians of ${RUNS})`);
    console.log("operation".padEnd(24), "      styles layouts  nodes");
    for (const [name] of ops) {
      for (const app of ["solid", "plasma"]) {
        const rs = res[app][name];
        const m = (k) => String(median(rs.map((r) => r[k]))).padStart(7);
        console.log((app === "solid" ? name : "").padEnd(24), app.padEnd(5), m(0), m(1), m(2));
      }
    }
  } else if (args.includes("--metrics")) {
    const res = { solid: await metricsApp("solid", RUNS), plasma: await metricsApp("plasma", RUNS) };
    console.log(`load ${readFileSync("/proc/loadavg", "utf8").split(" ").slice(0, 3).join(" ")}  (CPU ms, medians of ${RUNS})`);
    console.log("operation".padEnd(24), "      script   style  layout   task");
    for (const [name] of ops) {
      for (const app of ["solid", "plasma"]) {
        const rs = res[app][name];
        const m = (k) => median(rs.map((r) => r[k])).toFixed(1).padStart(7);
        console.log((app === "solid" ? name : "").padEnd(24), app.padEnd(5), m(0), m(1), m(2), m(3));
      }
    }
  } else if (check) {
    let bad = 0;
    const i = args.indexOf("--apps");
    for (const app of i >= 0 ? args[i + 1].split(",") : ["solid", "plasma"]) {
      const problems = await verify(app);
      bad += problems.length;
      console.log(`${app}: ${problems.length ? "FAIL " + problems.join("; ") : "ok"}`);
    }
    process.exitCode = bad ? 1 : 0;
  } else {
    const i = args.indexOf("--apps");
    const apps = i >= 0 ? args[i + 1].split(",") : ["solid", "plasma"];
    const all = Object.fromEntries(apps.map((a) => [a, {}]));
    for (let round = 0; round < ROUNDS; round++) {
      for (const app of round % 2 ? [...apps].reverse() : apps) {
        const r = await timeApp(app);
        for (const [k, v] of Object.entries(r)) (all[app][k] ??= []).push(...v);
      }
    }
    console.log(`load ${readFileSync("/proc/loadavg", "utf8").split(" ").slice(0, 3).join(" ")}`);
    report(apps, all);
  }
} finally {
  server.close();
  for (const chrome of browsers) chrome.kill();
}
