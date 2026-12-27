// Solid's hackernews example against Plasma's port, same machine, same
// fixtures:
//   render  each page rendered in-process, one app per child process pinned
//           to one core: µs per page (Solid: `handleRequest` and its whole
//           body read; Plasma: `render` and its parts joined).
//   http    each server pinned to one core, loaded over keep-alive HTTP with
//           brotli (as served) by 8 connections on four other cores: pages
//           per second, and the median time to the whole response.
//   size    each page's bytes, raw and as served (brotli q4).
//
//   node measure.mjs [--only=render,http,size] [--ms=3000]
// Run `node check.mjs` first: the pages must be the same.
import { spawn, execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import http from "node:http";
import { brotliCompressSync, constants } from "node:zlib";

const here = dirname(fileURLToPath(import.meta.url));
const PAGES = ["/", "/stories/30186326", "/users/lxm"];
const arg = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const only = arg("only", "render,http,size").split(",");
const MS = Number(arg("ms", "3000"));
const SERVER_CORE = process.env.HN_SERVER_CORE ?? "1";
const LOAD_CORES = process.env.HN_LOAD_CORES ?? "4-7";

// ----- a child: one app's renders -----------------------------------------------

if (process.argv[2] === "--child") {
  const app = process.argv[3];
  let renderPage;
  if (app === "solid") {
    const { handleRequest } = await import(join(here, "solid", "dist", "server", "server.js"));
    renderPage = async (p) => (await (await handleRequest(new Request("http://localhost" + p))).text()).length;
  } else {
    const { render } = await import(join(here, "plasma", "server.mjs"));
    renderPage = async (p) => Buffer.concat(render(p).parts).length;
  }
  const out = {};
  for (const p of PAGES) {
    for (let t = performance.now(); performance.now() - t < 500; ) await renderPage(p);
    const samples = [];
    for (let s = 0; s < 9; s++) {
      let n = 0;
      const t = performance.now();
      while (performance.now() - t < MS / 9) { await renderPage(p); n++; }
      samples.push(((performance.now() - t) * 1000) / n);
    }
    out[p] = samples.sort((a, b) => a - b)[4];
  }
  console.log(JSON.stringify(out));
  process.exit(0);
}

// ----- a child: load on one page over HTTP --------------------------------------------

if (process.argv[2] === "--load") {
  // The load generator: 8 keep-alive connections for `ms`, brotli accepted.
  const [, , , port, p, ms] = process.argv;
  const agent = new http.Agent({ keepAlive: true, maxSockets: 8 });
  const times = [];
  let done = 0;
  const end = performance.now() + Number(ms);
  const one = () =>
    new Promise((ok, err) => {
      const t = performance.now();
      http.get({ host: "127.0.0.1", port, path: p, agent, headers: { "accept-encoding": "br" } }, (res) => {
        res.on("data", () => {});
        res.on("end", () => { times.push(performance.now() - t); done++; ok(); });
      }).on("error", err);
    });
  const worker = async () => { while (performance.now() < end) await one(); };
  const t0 = performance.now();
  await Promise.all(Array.from({ length: 8 }, worker));
  times.sort((a, b) => a - b);
  console.log(JSON.stringify({ rps: (done * 1000) / (performance.now() - t0), p50: times[times.length >> 1] }));
  process.exit(0);
}

const run = (cmd, args, opts = {}) =>
  new Promise((ok, err) => {
    const c = spawn(cmd, args, { stdio: ["ignore", "pipe", "inherit"], ...opts });
    let s = "";
    c.stdout.on("data", (d) => (s += d));
    c.on("exit", (code) => (code ? err(new Error(`${cmd} exited ${code}`)) : ok(s)));
  });
const row = (name, s, p, unit, digits = 1) =>
  console.log(name.padEnd(30), (s.toFixed(digits) + unit).padStart(12), (p.toFixed(digits) + unit).padStart(12), `  ${(p / s).toFixed(2)}×`);

console.log(`load ${readFileSync("/proc/loadavg", "utf8").split(" ").slice(0, 3).join(" ")}`);
if (only.includes("render")) {
  const res = {};
  for (const app of ["solid", "plasma"]) {
    res[app] = JSON.parse(await run("taskset", ["-c", SERVER_CORE, "node", fileURLToPath(import.meta.url), "--child", app, `--ms=${MS}`]));
  }
  console.log("render, in-process".padEnd(30), "solid".padStart(12), "plasma".padStart(12), "  plasma/solid");
  for (const p of PAGES) row(p, res.solid[p], res.plasma[p], " µs", 0);
}

// ----- HTTP ----------------------------------------------------------------------------

async function serve(app, port) {
  const [cmd, args, cwd] = app === "solid" ? ["node", ["server.js"], join(here, "solid")] : ["node", ["server.mjs"], join(here, "plasma")];
  const c = spawn("taskset", ["-c", SERVER_CORE, cmd, ...args], { cwd, env: { ...process.env, PORT: String(port) }, stdio: "ignore" });
  for (let i = 0; i < 200; i++) {
    try { await fetch(`http://127.0.0.1:${port}/users/lxm`); return c; } catch { await new Promise((r) => setTimeout(r, 50)); }
  }
  throw new Error(`${app} did not start`);
}

if (only.includes("http")) {
  const res = { solid: {}, plasma: {} };
  for (const app of ["solid", "plasma"]) {
    const port = 3200 + (app === "solid" ? 0 : 1);
    const c = await serve(app, port);
    try {
      for (const p of PAGES) {
        await run("taskset", ["-c", LOAD_CORES, "node", fileURLToPath(import.meta.url), "--load", String(port), p, "1000"]);
        res[app][p] = JSON.parse(await run("taskset", ["-c", LOAD_CORES, "node", fileURLToPath(import.meta.url), "--load", String(port), p, String(MS)]));
      }
    } finally {
      c.kill();
    }
  }
  console.log("http, brotli, 8 connections".padEnd(30), "solid".padStart(12), "plasma".padStart(12), "  plasma/solid");
  for (const p of PAGES) {
    row(`${p} pages/s`, res.solid[p].rps, res.plasma[p].rps, "", 0);
    row(`${p} median ms`, res.solid[p].p50, res.plasma[p].p50, " ms", 2);
  }
}

if (only.includes("size")) {
  const port = 3202;
  const c = await serve("solid", port);
  const { render } = await import(join(here, "plasma", "server.mjs"));
  console.log("page size".padEnd(30), "solid".padStart(12), "plasma".padStart(12), "  plasma/solid");
  try {
    for (const p of PAGES) {
      const s = Buffer.from(await (await fetch(`http://127.0.0.1:${port}${p}`, { headers: { "accept-encoding": "identity" } })).arrayBuffer());
      const q = Buffer.concat(render(p).parts);
      const br = (b) => brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }).length;
      row(`${p} KB`, s.length / 1024, q.length / 1024, "");
      row(`${p} KB, brotli q4`, br(s) / 1024, br(q) / 1024, "");
    }
  } finally {
    c.kill();
  }
}
