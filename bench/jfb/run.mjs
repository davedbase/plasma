// js-framework-benchmark (https://github.com/krausest/js-framework-benchmark)
// with Plasma in it: its own harness, at a pinned commit, runs Plasma's
// entry beside Solid 2's, four of the most popular frameworks' and the
// benchmark's vanillajs baseline.
//
//   node run.mjs                 setup, build, bench (3 runs), table
//   node run.mjs setup           fetch the harness into upstream/ and install it
//   node run.mjs build           build Plasma from source, put the entries in, build them
//   node run.mjs bench [opts]    start the harness's server, run its benchmarks (each run
//                                archived in results/run-N), then Plasma's Wasm memory
//   node run.mjs memory          Plasma's Wasm memory after the memory benchmarks' steps
//   node run.mjs table           results/results.md: each figure the median over the runs
//
// bench options: --runs N (whole runs of the harness; default 1, 3 for a bare
// `node run.mjs`). Passed on to the harness: --count N (runs per benchmark;
// the harness's default is 15 for CPU), --benchmark ID... (e.g. 01_ 04_),
// --framework keyed/NAME... (default: every framework below).
// CHROME_BIN picks the browser (default: google-chrome on the PATH).
//
// Pause anything else that uses the CPU first.

import { execFileSync, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const upstream = join(here, "upstream");
const results = join(here, "results");

// The harness's commit (2026-12-14). Everything but the frameworks it ships
// is checked out; of those, only the ones run here.
const REPO = "https://github.com/krausest/js-framework-benchmark";
const COMMIT = "b1b9f732a174c03f5bc9ecc8b1aeec89ff04b144";
// Upstream's main entries for four of the most popular front-end frameworks
// (by GitHub stars and npm downloads, 2026-12-29), each unchanged.
const POPULAR = ["react-hooks", "vue", "angular-cf", "svelte"];
const FROM_UPSTREAM = ["vanillajs", ...POPULAR];
// Ours: Plasma, and upstream's solid-next on Solid 2.0.4 (frameworks/keyed).
const OURS = readdirSync(join(here, "frameworks", "keyed"));
const FRAMEWORKS = ["vanillajs", "solid-next", "plasma", ...POPULAR];

const run = (cmd, args, cwd, env = {}) =>
  execFileSync(cmd, args, { cwd, stdio: "inherit", env: { ...process.env, ...env } });

function setup() {
  if (!existsSync(join(upstream, ".git"))) {
    mkdirSync(upstream, { recursive: true });
    run("git", ["init", "-q"], upstream);
    run("git", ["remote", "add", "origin", REPO], upstream);
  }
  // Not its retired and broken frameworks: they hold symbolic links, which
  // stop Blood's walk of the bench package (its source is all of bench/).
  const skip = ["/frameworks/*", "/retired/", "/broken-frameworks/", "/.claude"];
  run("git", ["sparse-checkout", "set", "--no-cone", "/*", ...skip.map((p) => `!${p}`), ...FROM_UPSTREAM.map((f) => `/frameworks/keyed/${f}/`)], upstream);
  run("git", ["fetch", "-q", "--depth", "1", "--filter=blob:none", "origin", COMMIT], upstream);
  run("git", ["checkout", "-q", "--detach", COMMIT], upstream);
  // The harness drives Chrome through puppeteer; it needs none of the
  // browsers or drivers its other runners download.
  const quiet = { CHROMEDRIVER_SKIP_DOWNLOAD: "true", PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: "1" };
  // --legacy-peer-deps: its lint tools' peers conflict (eslint 10 against
  // eslint-plugin-react); the harness needs none of them.
  run("npm", ["ci", "--legacy-peer-deps", "--no-audit", "--no-fund"], upstream, quiet);
  run("npm", ["run", "install-webdriver-ts"], upstream, quiet);
}

function build() {
  run("node", [join(here, "frameworks", "keyed", "plasma", "build.mjs")], here);
  for (const name of OURS) {
    const dest = join(upstream, "frameworks", "keyed", name);
    rmSync(dest, { recursive: true, force: true });
    cpSync(join(here, "frameworks", "keyed", name), dest, {
      recursive: true,
      filter: (src) => !src.includes("node_modules") && !src.endsWith("/dist"),
    });
  }
  for (const name of FRAMEWORKS) {
    const dir = join(upstream, "frameworks", "keyed", name);
    run("npm", ["ci", "--no-audit", "--no-fund"], dir);
    run("npm", ["run", "build-prod"], dir);
  }
}

const chromeBin = () => process.env.CHROME_BIN ?? execFileSync("which", ["google-chrome"], { encoding: "utf8" }).trim();

// Runs `fn` with the harness's server up on its port, 8080.
async function withServer(fn) {
  const server = spawn("npm", ["start"], { cwd: upstream, stdio: "ignore", detached: true });
  try {
    for (let i = 0; ; i++) {
      try {
        if ((await fetch("http://localhost:8080/ls")).ok) break;
      } catch {}
      if (i > 120) throw new Error("the harness's server did not start");
      await new Promise((r) => setTimeout(r, 500));
    }
    await fn();
  } finally {
    process.kill(-server.pid);
  }
}

function harness(extra) {
  const frameworks = extra.includes("--framework") ? [] : ["--framework", ...FRAMEWORKS.map((f) => `keyed/${f}`)];
  run("node", ["dist/benchmarkRunner.js", "--headless", "--chromeBinary", chromeBin(), ...frameworks, ...extra], join(upstream, "webdriver-ts"), {
    LANG: "en_US.UTF-8",
  });
}

// The harness's memory figure is `performance.measureUserAgentSpecificMemory()`,
// which does not count Wasm linear memory. This repeats its three memory
// benchmarks' steps on Plasma's page and reads the size of the page's
// `WebAssembly.Memory` over the DevTools protocol (the app is not changed),
// for the table's row with it added. Linear memory grows the same way on
// every run, so one run is enough.
async function wasmMemory() {
  const { createRequire } = await import("node:module");
  const puppeteer = createRequire(join(upstream, "webdriver-ts", "package.json"))("puppeteer-core");
  const browser = await puppeteer.launch({ executablePath: chromeBin(), headless: true });
  const url = "http://localhost:8080/frameworks/keyed/plasma/bundled-dist/index.html";
  const rows = (page) => page.$$eval("tbody > tr", (trs) => trs.length);
  const until = async (page, test) => {
    for (let i = 0; !(await test()); i++) {
      if (i > 500) throw new Error("timed out");
      await new Promise((r) => setTimeout(r, 10));
    }
  };
  const steps = {
    "21_ready-memory": async () => {},
    "22_run-memory": async (page) => {
      await page.click("#run");
      await until(page, async () => (await rows(page)) === 1000);
    },
    "25_run-clear-memory": async (page) => {
      for (let i = 0; i < 5; i++) {
        await page.click("#run");
        await until(page, async () => (await rows(page)) === 1000);
        await page.click("#clear");
        await until(page, async () => (await rows(page)) === 0);
      }
    },
  };
  const out = {};
  try {
    for (const [id, step] of Object.entries(steps)) {
      const page = await browser.newPage();
      await page.goto(url);
      await page.waitForSelector("#run");
      await step(page);
      const cdp = await page.createCDPSession();
      const { result: proto } = await cdp.send("Runtime.evaluate", { expression: "WebAssembly.Memory.prototype" });
      const { objects } = await cdp.send("Runtime.queryObjects", { prototypeObjectId: proto.objectId });
      const { result } = await cdp.send("Runtime.callFunctionOn", {
        objectId: objects.objectId,
        functionDeclaration: "function () { return this.reduce((n, m) => n + m.buffer.byteLength, 0); }",
        returnByValue: true,
      });
      out[id] = result.value / 1024 / 1024;
      await page.close();
    }
  } finally {
    await browser.close();
  }
  mkdirSync(results, { recursive: true });
  writeFileSync(join(results, "plasma-wasm-memory.json"), JSON.stringify(out, null, 2) + "\n");
  console.log("Plasma's Wasm memory, MB:", out);
}

// ----- the table ------------------------------------------------------------

// Upstream's labels, and the weights of its weighted geometric mean over the
// CPU benchmarks (webdriver-ts-results/src/Common.ts).
const CPU = [
  ["01_run1k", "create rows", 0.64280248137063],
  ["02_replace1k", "replace all rows", 0.5607178150466176],
  ["03_update10th1k_x16", "partial update", 0.5643800750716564],
  ["04_select1k", "select row", 0.1925635870170522],
  ["05_swap1k", "swap rows", 0.13200612879341714],
  ["06_remove-one-1k", "remove row", 0.5277091212292658],
  ["07_create10k", "create many rows", 0.5644449600965534],
  ["08_create1k-after1k_x2", "append rows to large table", 0.5508359820582848],
  ["09_clear1k_x8", "clear rows", 0.4225836631419211],
];
const MEM = [
  ["21_ready-memory", "ready memory"],
  ["22_run-memory", "run memory"],
  ["25_run-clear-memory", "creating/clearing 1k rows (5 cycles)"],
];
const STARTUP = [
  ["41_size-uncompressed", "uncompressed size", "KB"],
  ["42_size-compressed", "compressed size", "KB"],
  ["43_first-paint", "first paint", "ms"],
];

// The results of each archived run (results/run-N), or else the harness's
// own results folder: framework name -> benchmark id -> that run's stats.
function readRun(dir) {
  const byName = new Map();
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json") && f.includes("-keyed_"))) {
    const r = JSON.parse(readFileSync(join(dir, file), "utf8"));
    const name = r.framework.replace(/-keyed$/, "");
    if (!FRAMEWORKS.some((f) => name === f || name.startsWith(`${f}-v`))) continue;
    if (!byName.has(name)) byName.set(name, {});
    byName.get(name)[r.benchmark] = r.values.total ?? r.values.DEFAULT;
  }
  return byName;
}

const runDirs = () =>
  existsSync(results)
    ? readdirSync(results)
        .filter((d) => /^run-\d+$/.test(d))
        .sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)))
        .map((d) => join(results, d))
    : [];

function table() {
  const dirs = runDirs();
  const runs = (dirs.length ? dirs : [join(upstream, "webdriver-ts", "results")]).map(readRun);
  // Each benchmark's figure is the median over the runs of the harness's
  // median, as the core's driver takes the median of its runs.
  const byName = new Map();
  for (const name of new Set(runs.flatMap((r) => [...r.keys()]))) {
    const out = {};
    for (const id of new Set(runs.flatMap((r) => Object.keys(r.get(name) ?? {})))) {
      const ms = runs.map((r) => r.get(name)?.[id]?.median).filter((v) => v !== undefined).sort((a, b) => a - b);
      const h = ms.length >> 1;
      out[id] = { median: ms.length % 2 ? ms[h] : (ms[h - 1] + ms[h]) / 2, runs: ms.length };
    }
    byName.set(name, out);
  }
  const order = (n) => FRAMEWORKS.findIndex((f) => n === f || n.startsWith(`${f}-v`));
  const names = [...byName.keys()].sort((a, b) => order(a) - order(b));
  const solid2 = names.find((n) => n.startsWith("solid-next"));
  const plasma = names.find((n) => n.startsWith("plasma"));
  const head = (first) => `| ${first} | ${names.join(" | ")} | Plasma / Solid 2 |\n|---|${names.map(() => "---:").join("|")}|---:|\n`;
  const fmt = (v) => (v >= 100 ? v.toFixed(0) : v.toFixed(1));
  const ratio = (row) => (row[plasma] && row[solid2] ? `${(row[plasma] / row[solid2]).toFixed(2)}×` : "");

  const over = runs.length > 1 ? `, the median of ${runs.length} runs of the harness` : "";
  let md = `Duration, median ms${over} (factor against the fastest here):\n\n` + head("Benchmark");
  const logs = Object.fromEntries(names.map((n) => [n, 0]));
  let weights = 0;
  for (const [id, label, w] of CPU) {
    const row = Object.fromEntries(names.map((n) => [n, byName.get(n)[id]?.median]));
    if (names.some((n) => row[n] === undefined)) continue;
    const best = Math.min(...names.map((n) => row[n]));
    for (const n of names) logs[n] += w * Math.log(row[n] / best);
    weights += w;
    md += `| ${label} | ${names.map((n) => `${fmt(row[n])} (${(row[n] / best).toFixed(2)})`).join(" | ")} | ${ratio(row)} |\n`;
  }
  if (weights > 0) {
    const g = Object.fromEntries(names.map((n) => [n, Math.exp(logs[n] / weights)]));
    md += `| **weighted geometric mean** | ${names.map((n) => `**${g[n].toFixed(2)}**`).join(" | ")} | ${g[plasma] && g[solid2] ? `**${(g[plasma] / g[solid2]).toFixed(2)}×**` : ""} |\n`;
  }
  // Memory: the harness's figure, then Plasma's with its Wasm memory added
  // (see wasmMemory), which the ratio uses.
  const wasmFile = join(results, "plasma-wasm-memory.json");
  const wasm = existsSync(wasmFile) ? JSON.parse(readFileSync(wasmFile, "utf8")) : {};
  const mem = MEM.filter(([id]) => names.every((n) => byName.get(n)[id]));
  if (mem.length) {
    const withWasm = plasma && mem.every(([id]) => wasm[id] !== undefined);
    md += `\nMemory, median MB${withWasm ? " (the harness's figure leaves out Wasm memory; the last column adds Plasma's)" : ""}:\n\n`;
    md += `| Benchmark | ${names.join(" | ")}${withWasm ? " | plasma with Wasm memory" : ""} | Plasma / Solid 2 |\n`;
    md += `|---|${names.map(() => "---:").join("|")}${withWasm ? "|---:" : ""}|---:|\n`;
    for (const [id, label] of mem) {
      const row = Object.fromEntries(names.map((n) => [n, byName.get(n)[id].median]));
      const total = withWasm ? row[plasma] + wasm[id] : row[plasma];
      const r = solid2 && plasma ? `${(total / row[solid2]).toFixed(2)}×` : "";
      md += `| ${label} | ${names.map((n) => row[n].toFixed(2)).join(" | ")}${withWasm ? ` | ${total.toFixed(2)}` : ""} | ${r} |\n`;
    }
  }
  const sizes = STARTUP.filter(([id]) => names.every((n) => byName.get(n)[id]));
  if (sizes.length) {
    md += `\nSize and first paint:\n\n` + head("Benchmark");
    for (const [id, label, unit] of sizes) {
      const row = Object.fromEntries(names.map((n) => [n, byName.get(n)[id].median]));
      md += `| ${label} (${unit}) | ${names.map((n) => fmt(row[n])).join(" | ")} | ${ratio(row)} |\n`;
    }
  }
  mkdirSync(results, { recursive: true });
  writeFileSync(join(results, "results.md"), md);
  console.log(md);
}

// The result files a run should have written, for the --benchmark filter
// it was given (as the harness filters: an id containing an argument).
function expected(filters) {
  const ids = [...CPU, ...MEM, ...STARTUP].map(([id]) => id);
  const asRun = (id) => (id.startsWith("4") ? "40_sizes" : id);
  return filters.length ? ids.filter((id) => filters.some((f) => asRun(id).toLowerCase().includes(f))) : ids;
}

// Runs the harness `count` times. After each run, a benchmark that failed
// (the harness reading Chrome's trace back can fail) is run again once, and
// the run's results are archived in results/run-N.
async function bench(extra, count) {
  const dir = join(upstream, "webdriver-ts", "results");
  const fi = extra.indexOf("--framework");
  const names = fi >= 0 ? extra.slice(fi + 1).filter((a) => a.startsWith("keyed/")).map((a) => a.slice(6)) : FRAMEWORKS;
  const bi = extra.indexOf("--benchmark");
  const filters = bi >= 0 ? extra.slice(bi + 1).filter((a) => !a.startsWith("--") && !a.startsWith("keyed/")) : [];
  const want = expected(filters);
  for (let k = 0; k < count; k++) {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const attempt = (args) => {
      try {
        harness(args);
      } catch {
        console.log("the harness reported failures; what is missing runs again");
      }
    };
    attempt(extra);
    if (extra.includes("--smoketest")) continue;
    const have = readRun(dir);
    const missing = names.flatMap((n) => {
      const got = [...have].find(([name]) => name === n || name.startsWith(`${n}-v`))?.[1] ?? {};
      return want.filter((id) => !got[id]).map((id) => [n, id.startsWith("4") ? "40_" : id]);
    });
    if (missing.length) {
      const fws = [...new Set(missing.map(([n]) => `keyed/${n}`))];
      const ids = [...new Set(missing.map(([, id]) => id))];
      console.log("running again:", fws, ids);
      attempt(["--framework", ...fws, "--benchmark", ...ids]);
    }
    const n = runDirs().length + 1;
    const out = join(results, `run-${n}`);
    mkdirSync(out, { recursive: true });
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) cpSync(join(dir, file), join(out, file));
    console.log(`archived ${out}`);
  }
}

const [step = "all", ...rest] = process.argv.slice(2);
const ri = rest.indexOf("--runs");
const count = ri >= 0 ? Number(rest[ri + 1]) : step === "all" ? 3 : 1;
const extra = ri >= 0 ? [...rest.slice(0, ri), ...rest.slice(ri + 2)] : rest;
if (step === "setup" || step === "all") setup();
if (step === "build" || step === "all") build();
if (step === "bench" || step === "all") {
  await withServer(async () => {
    await bench(step === "all" ? [] : extra, count);
    if (!extra.includes("--smoketest")) await wasmMemory();
  });
}
if (step === "memory") await withServer(wasmMemory);
if (step === "table" || step === "all") table();
