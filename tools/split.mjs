#!/usr/bin/env node
// Splits an app's Wasm module in two, with Binaryen's wasm-split: the
// functions that run while the given pages load stay in the main module,
// and the rest go to a second module, which the page loads later
// (`splitModule` in web/js/plasma-web.js). Opt in: no build or benchmark
// here uses it. See docs/web.md, "Splitting a module".
//
//   node tools/split.mjs APP.wasm --page URL [--page URL...]
//       [--module-url PATTERN] [--ready JS] [--settle MS] [-o1 MAIN.wasm] [-o2 SECOND.wasm]
//
// --page        a page of the app, served as it would be (the app's own
//               server, running): its module is profiled as that page
//               loads. Every --page's functions stay in the main module.
// --module-url  the requests to answer with the profiled module (a
//               DevTools URL pattern; default `*.wasm*`, every .wasm).
// --ready       a JS expression to wait for on each page (default: the
//               load event), then --settle ms more (default 1000) for
//               what runs when the page is idle.
// -o1, -o2      the outputs (default APP.main.wasm and APP.second.wasm,
//               beside APP.wasm). Serve the main module where APP.wasm
//               was, and the second where `splitModule` is told.
//
// Needs Chrome (`CHROME`, default google-chrome) and wasm-split from
// Binaryen (`WASM_SPLIT`, default wasm-split on PATH; tested with 134).
// The profile only fits the module it was made from (wasm-split checks
// its hash), so split again after every build.
import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { brotliCompressSync, constants } from "node:zlib";

const args = process.argv.slice(2);
const pages = [];
let input, moduleUrl = "*.wasm*", ready = null, settle = 1000, out1, out2;
for (let i = 0; i < args.length; i++) {
  const a = args[i], v = () => args[++i];
  if (a === "--page") pages.push(v());
  else if (a === "--module-url") moduleUrl = v();
  else if (a === "--ready") ready = v();
  else if (a === "--settle") settle = Number(v());
  else if (a === "-o1") out1 = v();
  else if (a === "-o2") out2 = v();
  else if (!a.startsWith("-") && !input) input = a;
  else fail(`unknown argument ${a}`);
}
if (!input || !pages.length) fail("usage: node tools/split.mjs APP.wasm --page URL [--page URL...] [-o1 MAIN.wasm] [-o2 SECOND.wasm]");
if (!existsSync(input)) fail(`${input}: not found`);
const stem = join(dirname(input), basename(input, ".wasm"));
out1 ??= `${stem}.main.wasm`;
out2 ??= `${stem}.second.wasm`;

function fail(msg) {
  console.error(`split: ${msg}`);
  process.exit(2);
}

// The features Blood's wasm32 code uses (its link line's -mattr).
const FEATURES = ["--enable-simd", "--enable-bulk-memory", "--enable-mutable-globals", "--enable-sign-ext", "--enable-nontrapping-float-to-int"];
const wasmSplit = process.env.WASM_SPLIT ?? "wasm-split";
const run = (...a) => execFileSync(wasmSplit, a, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
try {
  run("--version");
} catch {
  fail(`${wasmSplit} did not run: install Binaryen, or set WASM_SPLIT to its wasm-split`);
}

const tmp = mkdtempSync(join(process.env.PLASMA_TMP ?? tmpdir(), "plasma-split-"));
// Each browser runs in its own process group (see launch); a group is
// signalled whole, and gives false once no process is left in it.
const browsers = new Set();
const signalGroup = (chrome, signal) => {
  try {
    process.kill(-chrome.pid, signal);
    return true;
  } catch {
    return false;
  }
};
const cleanup = () => {
  if ([...browsers].filter((c) => signalGroup(c, "SIGKILL")).length)
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100); // a moment for them to go
  rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
};
// Stopped by a signal, it still removes its folder. Killed outright, it can't,
// but its browser exits with it (see launch).
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"])
  process.once(signal, () => {
    cleanup();
    process.kill(process.pid, signal);
  });
try {
  const instrumented = join(tmp, "instrumented.wasm");
  run("--instrument", ...FEATURES, input, "-o", instrumented);
  const body = readFileSync(instrumented).toString("base64");
  const profiles = [];
  for (const [k, page] of pages.entries()) {
    const file = join(tmp, `page-${k}.prof`);
    writeFileSync(file, await profile(page, body));
    profiles.push(file);
  }
  let prof = profiles[0];
  if (profiles.length > 1) {
    prof = join(tmp, "merged.prof");
    run("--merge-profiles", ...profiles, "-o", prof);
  }
  const listing = run("--print-profile=" + prof, ...FEATURES, input);
  const kept = listing.split("\n").filter((l) => l.startsWith("+")).length;
  const moved = listing.split("\n").filter((l) => l.startsWith("-")).length;
  run("--split", ...FEATURES, input, "--profile=" + prof, "-o1", out1, "-o2", out2, "--export-prefix=%");
  const size = (f) => {
    const b = readFileSync(f);
    const br = brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
    return `${(b.length / 1000).toFixed(1)} KB (brotli ${(br / 1000).toFixed(1)} KB)`;
  };
  console.log(`${kept} functions ran on ${pages.length === 1 ? "the page" : `the ${pages.length} pages`} and stay; ${moved} move`);
  console.log(`  ${input}: ${size(input)}`);
  console.log(`  ${out1}: ${size(out1)}`);
  console.log(`  ${out2}: ${size(out2)}`);
} catch (e) {
  console.error(`split: ${e.stderr?.trim() || e.message}`);
  process.exitCode = 1;
} finally {
  cleanup();
}

// Loads `page` in a fresh headless Chrome, answering its module's request
// with the instrumented one, and returns the profile it wrote.
async function profile(page, body) {
  const b = await launch();
  try {
    await b.send("Fetch.enable", { patterns: [{ urlPattern: moduleUrl, requestStage: "Request" }] });
    let served = 0;
    b.on("Fetch.requestPaused", ({ requestId }) => {
      served++;
      b.send("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: "application/wasm" }], body });
    });
    // Keep the instance that has wasm-split's profile export, however the page makes it.
    await b.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `{
        const W = WebAssembly, I = W.Instance, keep = (i) => (i && i.exports && i.exports.__write_profile && (self.__plasmaProfiled = i), i);
        W.Instance = function (m, imports) { return keep(new I(m, imports)); };
        W.Instance.prototype = I.prototype;
        const inst = W.instantiate, streaming = W.instantiateStreaming;
        W.instantiate = (...a) => inst(...a).then((r) => (keep(r instanceof I ? r : r.instance), r));
        if (streaming) W.instantiateStreaming = (...a) => streaming(...a).then((r) => (keep(r.instance), r));
      }`,
    });
    await b.send("Page.enable");
    const loaded = b.once("Page.loadEventFired");
    await b.send("Page.navigate", { url: page });
    await loaded;
    if (ready) {
      const until = Date.now() + 30000;
      while (!(await b.evaluate(`!!(${ready})`))) {
        if (Date.now() > until) throw new Error(`${page}: --ready never held`);
        await new Promise((r) => setTimeout(r, 50));
      }
    }
    await new Promise((r) => setTimeout(r, settle));
    if (!served) throw new Error(`${page}: the page asked for no module matching ${moduleUrl}`);
    // The profile goes in memory grown for it (the page is thrown away after).
    const b64 = await b.evaluate(`(() => {
      const i = self.__plasmaProfiled;
      if (!i) return null;
      const mem = Object.values(i.exports).find((v) => v instanceof WebAssembly.Memory);
      const size = 1 << 20, at = mem.grow(size >> 16) * 65536;
      const bytes = new Uint8Array(mem.buffer, at, i.exports.__write_profile(at, size));
      let s = "";
      for (const x of bytes) s += String.fromCharCode(x);
      return btoa(s);
    })()`);
    if (!b64) throw new Error(`${page}: the module was fetched but not instantiated`);
    return Buffer.from(b64, "base64");
  } finally {
    await b.close();
  }
}

// A minimal DevTools client for a fresh headless Chrome (as bench/web/cdp.mjs,
// with event handlers). The browser holds a DevTools pipe to this process
// (--remote-debugging-pipe), unused but for this: it quits when the pipe
// closes, so it never outlives the run, even one that is killed. It runs in
// its own process group, so that close() can wait for all of its processes:
// its network service writes to the profile for a few ms after the main one
// exits.
async function launch() {
  const profileDir = mkdtempSync(join(tmp, "chrome-"));
  const chrome = spawn(process.env.CHROME ?? "google-chrome", ["--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--disable-extensions", `--user-data-dir=${profileDir}`, "--remote-debugging-port=0", "--remote-debugging-pipe", "about:blank"], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"], detached: true });
  browsers.add(chrome);
  const released = new Promise((ok) =>
    chrome.once("exit", async () => {
      for (let t = 0; t < 400 && signalGroup(chrome, 0); t++) await new Promise((r) => setTimeout(r, 5));
      if (signalGroup(chrome, "SIGKILL")) await new Promise((r) => setTimeout(r, 100));
      browsers.delete(chrome);
      ok();
    })
  );
  const portFile = join(profileDir, "DevToolsActivePort");
  for (let i = 0; i < 200 && !existsSync(portFile); i++) await new Promise((r) => setTimeout(r, 50));
  if (!existsSync(portFile)) throw new Error("Chrome did not start (set CHROME to its binary)");
  const port = readFileSync(portFile, "utf8").split("\n")[0];
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((ok, err) => ((ws.onopen = ok), (ws.onerror = err)));
  let id = 0;
  const waiting = new Map(), handlers = new Map();
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && waiting.has(msg.id)) {
      waiting.get(msg.id)(msg);
      waiting.delete(msg.id);
    } else if (msg.method) for (const h of handlers.get(msg.method) ?? []) h(msg.params);
  };
  const send = (method, params = {}) => new Promise((ok) => { const n = ++id; waiting.set(n, ok); ws.send(JSON.stringify({ id: n, method, params })); });
  const on = (method, h) => handlers.set(method, [...(handlers.get(method) ?? []), h]);
  const once = (method) => new Promise((ok) => on(method, ok));
  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
    return r.result?.result?.value;
  };
  const close = async () => {
    ws.close();
    chrome.kill();
    await released;
  };
  return { send, on, once, evaluate, close };
}
