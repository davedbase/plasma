// Transfusion against seroval, side by side, on the hackernews example's
// data (bench/hackernews/fixtures): the top feed's first page, the story
// (1,406 comments) and the user.
//
//   node measure.mjs [--ms=1500] [--samples=15] [--no-browser]
//
// Build first:
//   blood build bench.transfusion.root --emit cdylib --target wasm32-unknown-unknown --lto full -o bench/out/transfusion.wasm
// and install Solid's example (bench/hackernews/solid: npm ci), whose seroval
// this uses.
//
// Both get the same data: what Transfusion's payload holds, which is the
// fields the pages show (seroval is given that payload parsed into JS
// objects). Seroval runs as Solid's server runs it: `crossSerializeStream`
// with Solid's plugins, disabled features and a scope id, and its output
// keyed into `_$HY.r` as the page's script does. Transfusion runs as
// Plasma's does: the generated writers (`hn.Story.write_json`, ...) in Wasm
// on the server; on the client, the payload's script text put in Wasm
// memory by plasma-web.js's `withParts`, then `Transfusion.read`, `take`
// and the generated readers (`hn.Story.take_json`, ...).
//
// Reports, per page and side, the median µs per call over batches of about
// 50 ms, each after a full collection: serialize (server), deserialize
// (client), and the payload's size (its script element as in the page),
// raw and brotli q4. Deserialize for seroval is the browser's work: its
// script compiled and run (a fresh source each time, so V8's eval cache
// does not skip the compile). Checks first that each round-trips:
// seroval's result deep-equals its input, and Transfusion's read, written
// again, is the same bytes.
//
// Then the client's half where it runs, in headless Chrome: a fresh page
// per sample (a new browser each sample, each page loaded once in it),
// holding one page's payload as each app's page holds it. Seroval's is its
// script, `_$HY.r[key]=...`, timed from just before it to just after it
// (the browser parses, compiles and runs it). Transfusion's is its inert
// script, timed the same, plus the client's read once its Wasm is ready:
// `transfusion()` and `withParts` (plasma-web.js), then `Transfusion.read`,
// `take` and `hn.take_*`. Loading each app's code is not counted.
//
// Last, for reference, Transfusion only: the story as its page sends it,
// the comments' content left out (the client takes it from the markup,
// bench/hackernews/plasma/client.js), so no longer the same data.
//
// The Node part is pinned to one core (taskset), as
// bench/hackernews/measure.mjs pins; the browser is not.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { deepStrictEqual } from "node:assert";
import { brotliCompressSync, constants } from "node:zlib";
import { withParts } from "../../web/js/plasma-web.js";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..");
const PINNED = !!process.env.TF_PINNED;
if (!PINNED) {
  const r = spawnSync("taskset", ["-c", "3", process.execPath, "--expose-gc", ...process.execArgv, fileURLToPath(import.meta.url), ...process.argv.slice(2)], { stdio: "inherit", env: { ...process.env, TF_PINNED: "1" } });
  if (r.status !== 0 || process.argv.includes("--no-browser")) process.exit(r.status ?? 1);
}
const arg = (name, d) => Number((process.argv.find((a) => a.startsWith(`--${name}=`)) ?? `--${name}=${d}`).split("=")[1]);
const MS = arg("ms", 1500);
const SAMPLES = arg("samples", 15);

// ----- seroval, as Solid's server uses it (@solidjs/web, createHydrationSerializer)
const solid = createRequire(join(here, "..", "hackernews", "solid", "package.json"));
const seroval = await import(pathToFileURL(solid.resolve("seroval")));
const web = await import(pathToFileURL(solid.resolve("seroval-plugins/web")));
const { Feature, crossSerializeStream, getCrossReferenceHeader } = seroval;
const TRACE = Symbol.for("solid.container-trace");
const ContainerTracePlugin = {
  tag: "solid/container-trace",
  test: (v) => v != null && typeof v === "object" && TRACE in v,
  parse: { sync() { throw new Error("unused"); }, async async() { throw new Error("unused"); }, stream() { throw new Error("unused"); } },
  serialize: () => { throw new Error("unused"); },
  deserialize: () => { throw new Error("unused"); },
};
const plugins = [web.AbortSignalPlugin, web.CustomEventPlugin, web.DOMExceptionPlugin, web.EventPlugin, web.FormDataPlugin, web.HeadersPlugin, web.ReadableStreamPlugin, web.RequestPlugin, web.ResponsePlugin, web.URLSearchParamsPlugin, web.URLPlugin, ContainerTracePlugin];
const disabledFeatures = Feature.AggregateError | Feature.BigIntTypedArray | Feature.ErrorPrototypeStack;
const SCOPE = "";
// One value under `key`, as the page's script holds it.
function serovalWrite(key, value) {
  let out = "";
  crossSerializeStream(value, {
    scopeId: SCOPE,
    refs: new Map(),
    plugins,
    disabledFeatures,
    onSerialize(data, initial) { out += initial ? '_$HY.r["' + key + '"]=' + data : data; },
    onDone() {},
    onError(e) { throw e; },
  });
  return out;
}
globalThis.self = globalThis;
globalThis._$HY = { r: {} };
(0, eval)(getCrossReferenceHeader(SCOPE));
let fresh = 0;
const serovalRead = (key, code) => {
  (0, eval)(code + "//" + fresh++);
  return globalThis._$HY.r[key];
};

// ----- Transfusion, as Plasma's server and client use it
const wasm = readFileSync(join(repo, "bench", "out", "transfusion.wasm"));
let last;
const { instance } = await WebAssembly.instantiate(wasm, { env: { tf_emit: (at, len) => (last = Buffer.from(new Uint8Array(x.memory.buffer, at >>> 0, len >>> 0))) } });
const x = instance.exports;
x.__wasm_call_ctors?.();
const handle = x.tf_setup();
const enc = new TextEncoder();
const withBytes = (bytes, f) => {
  const at = x.blood_alloc(bytes.length || 1, 16) >>> 0;
  new Uint8Array(x.memory.buffer, at, bytes.length).set(bytes);
  try { return f(at, bytes.length); } finally { x.blood_free(at, bytes.length || 1); }
};
// A string into Wasm memory as UTF-8, as the client's loader passes one.
const withStr = (s, f) => {
  const cap = s.length * 3 || 1;
  const at = x.blood_alloc(cap, 16) >>> 0;
  const { written } = enc.encodeInto(s, new Uint8Array(x.memory.buffer, at, cap));
  try { return f(at, written); } finally { x.blood_free(at, cap); }
};
// As the client passes the page's payloads: plasma-web.js's withParts over
// what transfusion() gathered, `[key, text]`.
const tfRead = (which, key, text) => withStr(key, (k, kn) => withParts(x, [key, text], (g, gn) => x.tf_read(handle, which, k, kn, g, gn)));

const PAGES = [
  ["/", "news-1.json", "/api/news?page=1"],
  ["/stories/30186326", "story-30186326.json", "/api/item/30186326"],
  ["/users/lxm", "user-lxm.json", "/api/user/lxm"],
  // Transfusion only: as the story's page sends it.
  ["/stories/30186326, as sent", "story-30186326.json", "/api/item/30186326"],
];
const ALONE = 3;
// The reports' first column.
const W = 44;
const fixtures = join(repo, "bench", "hackernews", "fixtures");

// Median µs per call of `f`, over batches of about 50 ms for `MS` ms. A
// full collection before each batch, untimed, so that what earlier calls
// left (and the compiled scripts of seroval's earlier reads) does not
// weigh on later ones: a page reads its payload once, on a fresh heap.
function time(f) {
  for (let i = 0; i < 3; i++) f();
  const t0 = performance.now();
  let n = 1;
  while (performance.now() - t0 < 50) { f(); n++; }
  const per = Math.max(1, Math.round(n / ((performance.now() - t0) / 50)));
  const batches = [];
  const end = performance.now() + MS;
  while (performance.now() < end) {
    globalThis.gc();
    const t = performance.now();
    for (let i = 0; i < per; i++) f();
    batches.push(((performance.now() - t) * 1000) / per);
  }
  batches.sort((a, b) => a - b);
  return batches[batches.length >> 1];
}
const br = (s) => brotliCompressSync(Buffer.from(s), { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }).length;

const rows = [];
for (const [which, [page, file, key]] of PAGES.entries()) {
  if (!withBytes(readFileSync(join(fixtures, file)), (at, len) => x.tf_load(handle, which, at, len))) throw new Error(`${file} did not decode`);
  x.tf_write(handle, which);
  x.tf_last(handle);
  const tf = last.toString();
  const alone = which === ALONE;
  // The same data for seroval: Transfusion's payload as JS objects.
  const value = JSON.parse(tf);
  const sv = alone ? "" : serovalWrite(key, value);
  // Checks: each reads back what it wrote.
  if (!alone) deepStrictEqual(serovalRead(key, sv), value, `${page}: seroval's round trip`);
  if (!tfRead(which, key, tf)) throw new Error(`${page}: Transfusion did not read`);
  x.tf_write(handle, which);
  x.tf_last(handle);
  if (last.toString() !== tf) throw new Error(`${page}: Transfusion's round trip differs`);

  const r = { page, which, key, sv, tf, value, alone };
  rows.push(r);
  if (!PINNED) continue;
  for (const side of alone ? ["transfusion"] : ["seroval", "transfusion"]) {
    if (side === "seroval") {
      r.sWrite = time(() => serovalWrite(key, value));
      r.sRead = time(() => serovalRead(key, sv));
    } else {
      r.tWrite = time(() => x.tf_write(handle, which));
      r.tRead = time(() => tfRead(which, key, tf));
      r.tEncode = time(() => withParts(x, [key, tf], () => 0));
    }
  }
  r.jsonParse = time(() => JSON.parse(tf));
  // In the page: each one's script element whole.
  const sEl = "<script>" + sv + "</script>";
  const tEl = '<script type="application/json" data-transfusion="' + key.replace(/&/g, "&amp;").replace(/"/g, "&quot;") + '">' + tf + "</script>";
  r.sBytes = Buffer.byteLength(sEl);
  r.tBytes = Buffer.byteLength(tEl);
  r.sBr = br(sEl);
  r.tBr = br(tEl);
}
if (!PINNED) await browser();
else report();

function report() {
console.log(`seroval ${JSON.parse(readFileSync(solid.resolve("seroval/package.json"), "utf8")).version}, node ${process.version}, one core`);
console.log("".padEnd(W), "seroval".padStart(12), "transfusion".padStart(12), "  transfusion/seroval");
for (const r of rows.filter((r) => !r.alone)) {
  line(`${r.page}  serialize`, r.sWrite, r.tWrite, us);
  line(`${r.page}  deserialize`, r.sRead, r.tRead, us);
  line(`${r.page}  payload`, r.sBytes, r.tBytes, kb);
  line(`${r.page}  payload, brotli q4`, r.sBr, r.tBr, kb);
}
console.log("\nfor reference: JSON.parse of the same payload, and Transfusion's deserialize without the UTF-8 encode in JS");
for (const r of rows.filter((r) => !r.alone)) console.log(`${r.page}`.padEnd(W), us(r.jsonParse).padStart(12), us(r.tRead - r.tEncode).padStart(12));
for (const r of rows.filter((r) => r.alone)) {
  console.log(`\nTransfusion alone: ${r.page}, its comments' content left out`);
  for (const [what, v, f] of [["serialize", r.tWrite, us], ["deserialize", r.tRead, us], ["payload", r.tBytes, kb], ["payload, brotli q4", r.tBr, kb]]) console.log(`${r.page}  ${what}`.padEnd(W), "".padStart(12), f(v).padStart(12));
}
}

function us(v) { return (v >= 100 ? v.toFixed(0) : v.toFixed(1)) + " µs"; }
function kb(v) { return v < 1024 ? v + " B" : (v / 1024).toFixed(1) + " KB"; }
function line(what, s, t, f) { console.log(what.padEnd(W), f(s).padStart(12), f(t).padStart(12), `  ${(t / s).toFixed(2)}×`); }

// ----- the client's half in the browser
async function browser() {
  const { createServer } = await import("node:http");
  const { launch, browsers } = await import("../web/cdp.mjs");
  const header = getCrossReferenceHeader(SCOPE);
  const attr = (v) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  const page = (side, r, nonce) => side === "seroval"
    ? `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>
<script>window._$HY={r:{}};${header};window.__t0=performance.now()</script>
<script>${r.sv}</script>
<script>window.__read=performance.now()-__t0;window.__size=JSON.stringify(_$HY.r[${JSON.stringify(r.key)}]).length</script>
</body></html>`
    : `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>
<script>window.__t0=performance.now()</script>
<script type="application/json" data-transfusion="${attr(r.key)}">${r.tf}</script>
<script>window.__t1=performance.now()</script>
<script type="module">
import { transfusion, withParts } from "/plasma-web.js";
const { instance } = await WebAssembly.instantiateStreaming(fetch("/transfusion.wasm?${nonce}"), { env: { tf_emit() {} } });
const x = instance.exports;
x.__wasm_call_ctors?.();
const h = x.tf_setup();
const key = new TextEncoder().encode(${JSON.stringify(r.key)});
const ka = x.blood_alloc(key.length, 16) >>> 0;
new Uint8Array(x.memory.buffer, ka, key.length).set(key);
const read = () => withParts(x, transfusion(), (g, n) => x.tf_read(h, ${r.which}, ka, key.length, g, n));
// The first read compiles the reader (a first visit); after a few more,
// its code is what a return visit's browser has cached.
let t2 = performance.now();
let ok = read();
const cold = (__t1 - __t0) + (performance.now() - t2);
for (let i = 0; i < 40; i++) ok &= read();
t2 = performance.now();
ok &= read();
window.__cold = cold;
window.__read = (__t1 - __t0) + (performance.now() - t2);
window.__size = ok === 1 ? -1 : 0;
</script></body></html>`;
  const files = {
    "/plasma-web.js": [readFileSync(join(repo, "web", "js", "plasma-web.js")), "application/javascript"],
    "/transfusion.wasm": [readFileSync(join(repo, "bench", "out", "transfusion.wasm")), "application/wasm"],
  };
  let nonce = 0;
  const server = createServer((req, res) => {
    const [path] = req.url.split("?");
    const m = /^\/(seroval|transfusion)\/(\d)$/.exec(path);
    res.setHeader("Cache-Control", "no-store");
    // Cross-origin isolated, so performance.now() is precise to 5 µs.
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
    if (m) {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      return res.end(page(m[1], rows[Number(m[2])], nonce++));
    }
    const f = files[path];
    if (!f) return res.writeHead(404).end();
    res.setHeader("Content-Type", f[1]);
    res.end(f[0]);
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const got = rows.map(() => ({ seroval: [], transfusion: [], cold: [] }));
  try {
    for (let i = 0; i < SAMPLES; i++) {
      const b = await launch();
      await b.send("Page.enable");
      for (const [k, r] of rows.entries()) {
        for (const side of r.alone ? ["transfusion"] : i % 2 ? ["transfusion", "seroval"] : ["seroval", "transfusion"]) {
          await b.send("Page.navigate", { url: `${origin}/${side}/${k}` });
          let v;
          for (let t = 0; t < 400 && !v; t++) {
            v = await b.evaluate("window.__read !== undefined ? [__read, __size, window.__cold ?? 0, crossOriginIsolated] : null").catch(() => null);
            if (!v) await new Promise((ok) => setTimeout(ok, 15));
          }
          if (!v) throw new Error(`${side} ${r.page}: did not read`);
          const want = side === "seroval" ? JSON.stringify(r.value).length : -1;
          if (v[1] !== want) throw new Error(`${side} ${r.page}: read the wrong value`);
          if (!v[3]) throw new Error("the page is not cross-origin isolated: its clock is coarse");
          got[k][side].push(v[0] * 1000);
          if (side === "transfusion") got[k].cold.push(v[2] * 1000);
        }
      }
      await b.close();
    }
  } finally {
    for (const c of browsers) c.kill();
    server.close();
  }
  const med = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
  console.log(`\nin headless Chrome, a fresh page each (medians of ${SAMPLES}): the client's deserialize`);
  console.log("Transfusion's first read compiles its reader, as on a first visit; with it compiled, as a return visit's browser has it cached");
  console.log("".padEnd(W), "seroval".padStart(12), "transfusion".padStart(12), "  transfusion/seroval");
  for (const [k, r] of rows.entries()) {
    if (r.alone) {
      console.log(`${r.page}  first visit`.padEnd(W), "".padStart(12), us(med(got[k].cold)).padStart(12));
      console.log(`${r.page}  return visit`.padEnd(W), "".padStart(12), us(med(got[k].transfusion)).padStart(12));
      continue;
    }
    line(`${r.page}  first visit`, med(got[k].seroval), med(got[k].cold), us);
    line(`${r.page}  return visit`, med(got[k].seroval), med(got[k].transfusion), us);
  }
}
