// TodoMVC on Solid 2.0.4 and on Plasma, in headless Chrome.
//
//   node lab.mjs --check [--show]             # both driven with real input, compared after every step
//   node lab.mjs [--items 100] [--samples 20] [--rounds 4] [--settle 1500]
//                                             # Speedometer's TodoMVC steps, timed
//
// Build first: `node solid/build.mjs`, and
//   blood build bench.todomvc.root --emit cdylib --target wasm32-unknown-unknown --lto full -o bench/out/todomvc.wasm
//
// --check: the TodoMVC spec's interactions with CDP's mouse, typed text and
// keys (add, complete, the three filters by the location's hash, toggle
// all, edit by double click and Enter, Escape, an emptied edit, focus out,
// clear completed, destroy on hover). After each step it compares the DOM
// (canonical: comments and empty text nodes left out, attributes sorted,
// class and style as sets), which element has focus, the hash, and the
// live properties (the new todo's value, every checkbox's checked).
//
// Timed: Speedometer's three TodoMVC steps, as it dispatches them: add N
// items (set the input's value, dispatch `input`, then `keydown` Enter),
// complete each (`click` on every toggle), delete each (`click` on every
// destroy button, from the last), in that order on one page. Each step is
// timed from its start until both the app's render and the browser's
// style and layout are done (see STEP_JS). Speedometer's own async measure
// waits for the next frame, so it would hold the 0-17 ms to the next vsync,
// and that is noise. A trace (the DOM lab's measure) slows the handlers,
// and not equally for both apps. A fresh browser per sample, the apps
// alternating, each left to settle for `--settle` ms after the page loads;
// medians. The first round of the three steps on a page is cold, as in
// Speedometer: for Plasma it is the first call of each of its Wasm
// functions, which V8 compiles then, and starts on baseline code, tiering
// up while it runs. Rounds 2 on are warm (`--rounds`; each round ends with
// the list empty).
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { launch, browsers } from "../cdp.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..", "..");
const args = process.argv.slice(2);
const opt = (name, d) => { const i = args.indexOf(name); return i < 0 ? d : Number(args[i + 1]); };
const CHECK = args.includes("--check");
const SHOW = args.includes("--show");
const ITEMS = opt("--items", 100);
const SAMPLES = opt("--samples", 20);
const ROUNDS = opt("--rounds", 4);
const SETTLE = opt("--settle", 1500);

const types = { ".html": "text/html", ".js": "application/javascript", ".wasm": "application/wasm", ".css": "text/css" };
const files = {
  "/plasma/plasma-web.js": join(repo, "web", "js", "plasma-web.js"),
  "/plasma/app.wasm": join(repo, "bench", "out", "todomvc.wasm"),
  "/css/index.css": join(here, "..", "node_modules", "todomvc-app-css", "index.css"),
};
const server = createServer((req, res) => {
  const path = req.url.split("?")[0];
  const file = files[path] ?? join(here, path.endsWith("/") ? path + "index.html" : path);
  if (!files[path] && !file.startsWith(here)) return res.writeHead(403).end();
  if (!existsSync(file)) return res.writeHead(404).end();
  res.setHeader("Content-Type", types[extname(file)] ?? "application/octet-stream");
  res.setHeader("Cache-Control", "no-store");
  res.end(readFileSync(file));
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const origin = `http://127.0.0.1:${server.address().port}`;

async function open(b, app) {
  await b.send("Page.addScriptToEvaluateOnNewDocument", { source: "window.__errors = []; addEventListener('error', (e) => __errors.push(String(e.message))); addEventListener('unhandledrejection', (e) => __errors.push(String(e.reason && (e.reason.stack || e.reason))));" });
  await b.send("Page.navigate", { url: `${origin}/${app}/` });
  for (let t = 0; t < 400; t++) {
    if (await b.evaluate("!!document.querySelector('.new-todo')").catch(() => false)) return;
    await new Promise((ok) => setTimeout(ok, 15));
  }
  throw new Error(`${app}: no .new-todo`);
}

// ----- --check ---------------------------------------------------------------

const SNAPSHOT = `(() => {
  const canon = (n) => {
    let out = "", text = "";
    const flush = () => { if (text) out += JSON.stringify(text); text = ""; };
    for (const c of n.childNodes) {
      if (c.nodeType === 3) { text += c.data; continue; }
      if (c.nodeType !== 1) continue;
      flush();
      const attrs = [...c.attributes].map((a) => {
        let v = a.value;
        if (a.name === "class") v = v.split(/\\s+/).filter(Boolean).sort().join(" ");
        if (a.name === "style") v = v.split(";").map((s) => s.trim()).filter(Boolean).sort().join("; ");
        return a.name + "=" + JSON.stringify(v);
      }).filter((a) => a !== 'class=""').sort();
      out += "<" + c.localName + (attrs.length ? " " + attrs.join(" ") : "") + ">" + canon(c) + "</" + c.localName + ">";
    }
    flush();
    return out;
  };
  const a = document.activeElement;
  return {
    dom: canon(document.getElementById("main")),
    focus: a && a !== document.body ? a.localName + "." + a.className : "",
    hash: location.hash,
    errors: window.__errors.join(" | "),
    value: document.querySelector(".new-todo").value,
    edit: document.querySelector(".edit")?.value ?? null,
    checked: [...document.querySelectorAll("input[type=checkbox]")].map((c) => (c.checked ? 1 : 0)).join(""),
  };
})()`;

const center = (b, sel) => b.evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return r.width ? [r.x + r.width / 2, r.y + r.height / 2] : null; })()`);
async function mouse(b, sel, clicks = 1) {
  const at = await center(b, sel);
  if (!at) throw new Error(`nothing to click at ${sel}`);
  const [x, y] = at;
  await b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  for (let c = 1; c <= clicks; c++) {
    await b.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: c });
    await b.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: c });
  }
}
// The row whose label is `title`.
const rowSel = (b, title) => b.evaluate(`(() => { const ls = [...document.querySelectorAll(".todo-list li")]; const i = ls.findIndex((li) => li.querySelector("label").textContent === ${JSON.stringify(title)}); return i < 0 ? null : ".todo-list li:nth-child(" + (i + 1) + ")"; })()`);
async function onRow(b, title, inner, clicks = 1) {
  const sel = await rowSel(b, title);
  if (!sel) throw new Error(`no row ${title}`);
  // Hover the row first: the destroy button shows on hover.
  const at = await center(b, sel);
  await b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: at[0], y: at[1] });
  await mouse(b, `${sel} ${inner}`, clicks);
}
const type = (b, text) => b.send("Input.insertText", { text });
async function key(b, k, code) {
  await b.send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code: k, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code });
  await b.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: k, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code });
}
const enter = (b) => key(b, "Enter", 13);
const add = async (b, t) => { await mouse(b, ".new-todo"); await type(b, t); await enter(b); };
const selectAll = (b) => b.evaluate("document.activeElement.select()");

const STEPS = [
  ["loaded", async () => {}],
  ["add one", (b) => add(b, "one")],
  ["add two, three", async (b) => { await add(b, "two"); await add(b, "three"); }],
  ["an empty Enter adds nothing", async (b) => { await mouse(b, ".new-todo"); await type(b, "   "); await enter(b); }],
  ["complete two", (b) => onRow(b, "two", ".toggle")],
  ["the Active filter", (b) => mouse(b, "a[href='#/active']")],
  ["the Completed filter", (b) => mouse(b, "a[href='#/completed']")],
  ["the All filter", (b) => mouse(b, "a[href='#/']")],
  ["toggle all on", (b) => mouse(b, "label[for='toggle-all']")],
  ["toggle all off", (b) => mouse(b, "label[for='toggle-all']")],
  ["edit one: double click", (b) => onRow(b, "one", "label", 2)],
  ["type uno, Enter", async (b) => { await selectAll(b); await type(b, "uno"); await enter(b); }],
  ["edit two, Escape", async (b) => { await onRow(b, "two", "label", 2); await type(b, "zzz"); await key(b, "Escape", 27); }],
  ["edit three to nothing: removed", async (b) => { await onRow(b, "three", "label", 2); await selectAll(b); await key(b, "Backspace", 8); await enter(b); }],
  ["edit two, then focus out: saved", async (b) => { await onRow(b, "two", "label", 2); await selectAll(b); await type(b, "dos"); await mouse(b, "h1"); }],
  ["complete uno", (b) => onRow(b, "uno", ".toggle")],
  ["clear completed", (b) => mouse(b, ".clear-completed")],
  ["destroy dos", (b) => onRow(b, "dos", ".destroy")],
  ["add after", (b) => add(b, "after")],
  ["the Completed filter, empty", (b) => mouse(b, "a[href='#/completed']")],
];

async function check() {
  const runs = {};
  for (const app of ["solid", "plasma"]) {
    const b = await launch();
    await b.send("Page.enable");
    await open(b, app);
    const states = [];
    for (const [name, act] of STEPS) {
      try {
        await act(b);
      } catch (e) {
        console.log(`${app}, ${name}: ${e.message}`);
      }
      await b.evaluate("new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(ok, 0))))");
      states.push(await b.evaluate(SNAPSHOT));
      if (SHOW) console.log(app, name, JSON.stringify(states.at(-1)));
    }
    runs[app] = states;
    await b.close();
  }
  let failed = 0;
  for (let k = 0; k < STEPS.length; k++) {
    for (const f of Object.keys(runs.solid[k])) {
      if (runs.solid[k][f] !== runs.plasma[k][f]) {
        failed++;
        console.log(`${STEPS[k][0]}: ${f} differs\n  solid:  ${runs.solid[k][f]}\n  plasma: ${runs.plasma[k][f]}`);
      }
    }
  }
  console.log(failed ? `todomvc: FAIL (${failed})` : `todomvc: ok (${STEPS.length} steps, same on both)`);
  if (failed) process.exitCode = 1;
}

// ----- timed ------------------------------------------------------------------

// The page's steps, as Speedometer dispatches them, each run by
// `__todo.run(step)` after a frame. The step's own synchronous part (the
// handlers) is timed; then the microtasks are let run, which is where both
// apps render; then style and layout are forced. The total is script,
// render, style and layout, with neither the wait for the next vsync nor a
// tracer's cost in it. Paint is left out: for the same DOM it is the
// browser's, the same for both.
const STEP_JS = (n) => `window.__todo = {
  steps: {
    add() {
      const input = document.querySelector(".new-todo");
      for (let i = 0; i < ${n}; i++) {
        input.value = "Something to do " + i;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 13, which: 13, bubbles: true }));
      }
    },
    complete() { const c = document.querySelectorAll(".toggle"); for (let i = 0; i < ${n}; i++) c[i].click(); },
    delete() { const d = document.querySelectorAll(".destroy"); for (let i = ${n} - 1; i >= 0; i--) d[i].click(); },
  },
  frame: () => new Promise((ok) => requestAnimationFrame(() => setTimeout(ok, 0))),
  async run(step) {
    await this.frame();
    const t0 = performance.now();
    this.steps[step]();
    const t1 = performance.now();
    for (let k = 0; k < 16; k++) await null;
    document.body.offsetHeight;
    const t2 = performance.now();
    return { sync: t1 - t0, total: t2 - t0 };
  },
  count: (sel) => document.querySelectorAll(sel).length,
};`;

async function timed() {
  const steps = ["add", "complete", "delete"];
  // got[app][round][sample][step] = { sync, total }
  const got = { solid: [], plasma: [] };
  for (const app in got) for (let r = 0; r < ROUNDS; r++) got[app].push([]);
  for (let s = 0; s < SAMPLES; s++) {
    for (const app of s % 2 ? ["plasma", "solid"] : ["solid", "plasma"]) {
      const b = await launch();
      await b.send("Page.enable");
      await open(b, app);
      await b.evaluate(STEP_JS(ITEMS));
      // A fresh browser is still busy for a while after the page loads
      // (one or another step then runs up to 3x slower, in either app).
      await new Promise((ok) => setTimeout(ok, SETTLE));
      for (let round = 0; round < ROUNDS; round++) {
        const r = {};
        for (const step of steps) r[step] = await b.evaluate(`__todo.run(${JSON.stringify(step)})`);
        const left = await b.evaluate("__todo.count('.todo-list li')");
        if (left !== 0) throw new Error(`${app}: ${left} rows left`);
        got[app][round].push(r);
      }
      await b.close();
    }
  }
  const med = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
  const ms = (v) => v.toFixed(2).padStart(9);
  console.log(`TodoMVC, ${ITEMS} items, Speedometer's steps: script, render, style and layout (medians of ${SAMPLES}, a fresh browser each)`);
  const show = (label, rounds) => {
    const runs = (app) => got[app].slice(rounds[0], rounds[1]).flat();
    console.log(`\n${label}`);
    console.log("step".padEnd(12), "solid handlers".padStart(15), "total".padStart(9), "  plasma handlers".padStart(17), "total".padStart(9), "  plasma/solid");
    let product = 1;
    for (const step of steps) {
      const m = (app, f) => med(runs(app).map((r) => r[step][f]));
      const ratio = m("plasma", "total") / m("solid", "total");
      product *= ratio;
      console.log(step.padEnd(12), ms(m("solid", "sync")).padStart(15), ms(m("solid", "total")), ms(m("plasma", "sync")).padStart(17), ms(m("plasma", "total")), `   ${ratio.toFixed(2)}×`);
    }
    const all = (app) => med(runs(app).map((r) => steps.reduce((t, s) => t + r[s].total, 0)));
    console.log(`all three: solid ${all("solid").toFixed(1)} ms, plasma ${all("plasma").toFixed(1)} ms (${(all("plasma") / all("solid")).toFixed(2)}×); geometric mean ${Math.pow(product, 1 / steps.length).toFixed(2)}×`);
  };
  show("cold: the first round on a fresh page (Speedometer's)", [0, 1]);
  if (ROUNDS > 1) show(`warm: rounds 2 to ${ROUNDS} on the same page`, [1, ROUNDS]);
}

try {
  if (CHECK) await check();
  else await timed();
} finally {
  for (const c of browsers) c.kill();
  server.close();
}
