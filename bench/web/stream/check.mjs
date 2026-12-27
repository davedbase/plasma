// Streaming with several, nested and grouped loading boundaries: Plasma
// against Solid 2, in headless Chrome. Each scenario (scenarios.mjs) is
// streamed by both servers with its sources' data coming one at a time,
// in every order. After the shell and after each source, what the page
// shows (the DOM without templates, comments and attributes) must be the
// same on both.
//
//   blood build bench.stream.root --emit cdylib --target wasm32-unknown-unknown --lto full -o bench/out/stream.wasm
//
// It also counts what each server streams for the scenario's first order
// (`--bytes` for each scenario): the page from its `<main>` on, and of
// that the scripts that put the parts in place.
//
//   node bench/web/stream/check.mjs [--show] [--bytes]
import { createServer } from "node:http";
import { brotliCompressSync, constants } from "node:zlib";
import { launch, browsers } from "../cdp.mjs";
import { SCENARIOS, leaves, events, orders } from "./scenarios.mjs";
import * as solid from "./solid.mjs";
import * as plasma from "./plasma.mjs";

const SHOW = process.argv.includes("--show");
const BYTES = process.argv.includes("--bytes");
const brotli = (s) => brotliCompressSync(Buffer.from(s), { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
// The page from `<main>` on (Solid writes its scripts' definitions in the
// first `<main>`), and its scripts.
const body = (s) => s.slice(s.indexOf("<main"));
const scripts = (s) => [...body(s).matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join(";");
const WAIT = 40; // ms for a server's chunk to be written after its data comes
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

// The response of the page being loaded, and who waits for it. A
// stylesheet (`/s/a.css`) is held until the run lets it go.
let waiting = null;
let sheets = new Map();
const sheet = (name) => {
  let s = sheets.get(name);
  if (!s) sheets.set(name, (s = { free: false, held: [] }));
  return s;
};
const server = createServer((req, res) => {
  if (req.url === "/favicon.ico") return res.writeHead(404).end();
  const css = req.url.match(/^\/s\/([a-z])\.css/);
  if (css) {
    const s = sheet(css[1]);
    const send = () => res.writeHead(200, { "Content-Type": "text/css", "Cache-Control": "no-store" }).end(".part{}");
    return s.free ? send() : s.held.push(send);
  }
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  const w = waiting;
  waiting = null;
  w?.(res);
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const url = `http://127.0.0.1:${server.address().port}/`;

const CANON = `(() => {
  const canon = (n) => {
    let out = "", text = "";
    const flush = () => { const t = text.replace(/\\s+/g, " ").trim(); if (t) out += JSON.stringify(t); text = ""; };
    for (const c of n.childNodes) {
      if (c.nodeType === 3) { text += c.data; continue; }
      if (c.nodeType !== 1 || c.localName === "template" || c.localName === "script") continue;
      flush();
      out += "<" + c.localName + ">" + canon(c) + "</" + c.localName + ">";
    }
    flush();
    return out;
  };
  const m = document.querySelector("main");
  return m ? canon(m) : "(no main)";
})()`;

async function run(b, impl, i, spec, order) {
  const got = new Promise((ok) => (waiting = ok));
  const nav = b.send("Page.navigate", { url: `${url}?${impl}-${i}-${order.join("")}` });
  const res = await got;
  let ended = false;
  let sent = "";
  const write = (s) => { sent += s; res.write(s); };
  const end = () => (ended = true);
  sheets = new Map();
  const side = impl === "solid" ? solid.start(i, write, end) : plasma.start(spec, write, end, leaves(spec).length);
  const states = [];
  let step = 0;
  const snap = async () => {
    await sleep(WAIT);
    res.write(`<script>__step=${step}</script>`);
    for (let t = 0; t < 200 && (await b.evaluate("window.__step").catch(() => -1)) !== step; t++) await sleep(5);
    states.push(await b.evaluate(CANON));
    step++;
  };
  await nav;
  await snap();
  for (const s of order) {
    if (s === s.toUpperCase()) {
      const h = sheet(s.toLowerCase());
      h.free = true;
      h.held.splice(0).forEach((send) => send());
    } else side.resolve(s);
    await snap();
  }
  for (let t = 0; t < 100 && !ended; t++) await sleep(10);
  const errors = await b.evaluate("window.__errors.join('; ')");
  res.end();
  return { states, ended, errors, sent };
}

let failed = 0, runs = 0;
const total = { solid: [0, 0, 0], plasma: [0, 0, 0] };
const kib = (n) => `${(n / 1024).toFixed(2)} KiB`;
try {
  const b = await launch();
  await b.send("Page.enable");
  await b.send("Page.addScriptToEvaluateOnNewDocument", { source: "window.__errors = []; addEventListener('error', (e) => __errors.push(String(e.message)));" });
  for (let i = 0; i < SCENARIOS.length; i++) {
    const spec = SCENARIOS[i];
    let bad = 0, first = true;
    for (const order of orders(events(spec))) {
      const s = await run(b, "solid", i, spec, order);
      const p = await run(b, "plasma", i, spec, order);
      runs++;
      if (first) {
        first = false;
        const n = {};
        for (const [k, r] of [["solid", s], ["plasma", p]]) {
          n[k] = [body(r.sent).length, scripts(r.sent).length, brotli(body(r.sent))];
          n[k].forEach((v, j) => (total[k][j] += v));
        }
        if (BYTES) console.log(`  ${spec} ${order.join("")}: page ${n.solid[0]} / ${n.plasma[0]} B (brotli ${n.solid[2]} / ${n.plasma[2]}), scripts ${n.solid[1]} / ${n.plasma[1]} B  (solid / plasma)`);
      }
      const same = s.states.every((x, k) => x === p.states[k]) && s.states.length === p.states.length;
      const why = [!same && "states differ", !s.ended && "Solid's stream did not end", !p.ended && "Plasma's stream did not end", s.errors && `Solid: ${s.errors}`, p.errors && `Plasma: ${p.errors}`].filter(Boolean);
      if (why.length) {
        bad++;
        if (bad <= 2) {
          console.log(`${spec}, data in order ${order.join(" ")}: ${why.join(", ")}`);
          s.states.forEach((x, k) => { if (x !== p.states[k] || SHOW) console.log(`  step ${k}\n    solid:  ${x}\n    plasma: ${p.states[k]}`); });
        }
      } else if (SHOW) {
        console.log(`${spec} ${order.join("")}:`);
        s.states.forEach((x) => console.log("   ", x));
      }
    }
    failed += bad;
    console.log(`${spec.padEnd(16)} ${bad ? `FAIL (${bad} orders)` : "ok"}`);
  }
} finally {
  for (const c of browsers) c.kill();
  server.close();
}
console.log(`streamed, each scenario's first order: solid ${kib(total.solid[0])} (brotli ${kib(total.solid[2])}, scripts ${kib(total.solid[1])}); plasma ${kib(total.plasma[0])} (brotli ${kib(total.plasma[2])}, scripts ${kib(total.plasma[1])})`);
console.log(failed ? `stream: FAIL (${failed} of ${runs} runs)` : `stream: ok (${SCENARIOS.length} scenarios, ${runs} orders, the same on both after every step)`);
if (failed) process.exitCode = 1;
