// js-framework-benchmark (https://github.com/krausest/js-framework-benchmark)
// with Plasma in it: its own harness, at a pinned commit, runs Plasma's
// entry beside Solid's and the benchmark's vanillajs baseline.
//
//   node run.mjs                 setup, build, bench, table
//   node run.mjs setup           fetch the harness into upstream/ and install it
//   node run.mjs build           build Plasma from source, put the entries in, build them
//   node run.mjs bench [opts]    start the harness's server and run its benchmarks, then memory
//   node run.mjs memory          Plasma's Wasm memory after the memory benchmarks' steps
//   node run.mjs table           results as markdown, into results/ (raw JSON beside it)
//
// bench options, passed on to the harness: --count N (runs per benchmark;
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
const FROM_UPSTREAM = ["vanillajs", "solid"];
// Ours: Plasma, and upstream's solid-next on Solid 2.0.4 (frameworks/keyed).
const OURS = readdirSync(join(here, "frameworks", "keyed"));
const FRAMEWORKS = ["vanillajs", "solid", "solid-next", "plasma"];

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

function table() {
  const dir = join(upstream, "webdriver-ts", "results");
  const byName = new Map();
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    const r = JSON.parse(readFileSync(join(dir, file), "utf8"));
    const name = r.framework.replace(/-keyed$/, "");
    if (!FRAMEWORKS.some((f) => name === f || name.startsWith(`${f}-v`))) continue;
    if (!byName.has(name)) byName.set(name, {});
    byName.get(name)[r.benchmark] = r.values.total ?? r.values.DEFAULT;
  }
  const order = (n) => FRAMEWORKS.findIndex((f) => n === f || n.startsWith(`${f}-v`));
  const names = [...byName.keys()].sort((a, b) => order(a) - order(b));
  const solid2 = names.find((n) => n.startsWith("solid-next"));
  const plasma = names.find((n) => n.startsWith("plasma"));
  const head = (first) => `| ${first} | ${names.join(" | ")} | Plasma / Solid 2 |\n|---|${names.map(() => "---:").join("|")}|---:|\n`;
  const fmt = (v) => (v >= 100 ? v.toFixed(0) : v.toFixed(1));
  const ratio = (row) => (row[plasma] && row[solid2] ? `${(row[plasma] / row[solid2]).toFixed(2)}×` : "");

  let md = "Duration, median ms (factor against the fastest here):\n\n" + head("Benchmark");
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
  for (const n of names) {
    for (const file of readdirSync(dir).filter((f) => f.startsWith(`${n}-keyed_`))) {
      cpSync(join(dir, file), join(results, file));
    }
  }
  writeFileSync(join(results, "results.md"), md);
  console.log(md);
}

const [step = "all", ...extra] = process.argv.slice(2);
if (step === "setup" || step === "all") setup();
if (step === "build" || step === "all") build();
if (step === "bench" || step === "all") {
  await withServer(async () => {
    harness(step === "all" ? [] : extra);
    if (!extra.includes("--smoketest")) await wasmMemory();
  });
}
if (step === "memory") await withServer(wasmMemory);
if (step === "table" || step === "all") table();
