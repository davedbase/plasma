// The feature page on Solid 2.0.4 and on Plasma, driven the same way in
// headless Chrome with real input (CDP mouse clicks, typed text, keys), and
// compared after every step: the DOM of the app's root and of the portal's
// mount, the handlers' log, which element has focus, and the form's live
// properties (an input's value, a checkbox's checked, each select's
// selected options), and the location's hash (a link whose handler
// prevents its default leaves it).
//
//   node check.mjs            # both, compared
//   node check.mjs --show     # also print Solid's states
//
// Build first: `node solid/build.mjs`, and the Plasma side:
//   blood build bench.features.root --emit cdylib --target wasm32-unknown-unknown --lto full -o bench/out/features.wasm
//
// The DOM is compared in a canonical form: comments (Solid's markers) and
// empty text nodes left out, adjacent text joined, attributes sorted, and
// the class and style attributes compared as sets.
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { launch, browsers } from "../cdp.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..", "..");
const SHOW = process.argv.includes("--show");
const types = { ".html": "text/html", ".js": "application/javascript", ".wasm": "application/wasm" };
const files = {
  "/plasma/plasma-web.js": join(repo, "web", "js", "plasma-web.js"),
  "/plasma/app.wasm": join(repo, "bench", "out", "features.wasm"),
};
const server = createServer((req, res) => {
  const path = req.url.split("?")[0];
  const file = files[path] ?? join(here, path.endsWith("/") ? path + "index.html" : path);
  if (!file.startsWith(here) && !Object.values(files).includes(file)) return res.writeHead(403).end();
  if (!existsSync(file)) return res.writeHead(404).end();
  res.setHeader("Content-Type", types[extname(file)] ?? "application/octet-stream");
  res.setHeader("Cache-Control", "no-store");
  res.end(readFileSync(file));
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const origin = `http://127.0.0.1:${server.address().port}`;

// The page's state, canonical.
const SNAPSHOT = `(() => {
  const canon = (n) => {
    let out = "";
    let text = "";
    const flush = () => { if (text) out += JSON.stringify(text); text = ""; };
    for (const c of n.childNodes) {
      if (c.nodeType === 3) { text += c.data; continue; }
      if (c.nodeType !== 1) continue;
      flush();
      const attrs = [...c.attributes].map((a) => {
        let v = a.value;
        if (a.name === "class") v = v.split(/\\s+/).filter(Boolean).sort().join(" ");
        if (a.name === "style") v = v.split(";").map((s) => s.trim()).filter(Boolean).sort().join("; ");
        return (a.namespaceURI ? "{" + a.namespaceURI + "}" : "") + a.name + "=" + JSON.stringify(v);
      }).sort();
      out += "<" + c.localName + (attrs.length ? " " + attrs.join(" ") : "") + ">" + canon(c) + "</" + c.localName + ">";
    }
    flush();
    return out;
  };
  const q = (s) => document.querySelector(s);
  const active = document.activeElement;
  return {
    main: canon(q("#main")),
    portal: canon(q("#modal-root")),
    log: window.__log.join(" | "),
    focus: active && active !== document.body ? active.localName + "." + active.className : "",
    value: q("#main .name")?.value ?? null,
    checked: q("#main .agree")?.checked ?? null,
    selects: [...document.querySelectorAll("#main select")].map((s) => s.className + ":" + s.selectedIndex + ":" + [...s.options].map((o) => (o.selected ? "+" : "-") + o.value).join("")).join(" "),
    hash: location.hash,
  };
})()`;

const frames = (b) => b.evaluate("new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(ok, 0))))");
async function click(b, sel) {
  const r = await b.evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  if (!r) throw new Error(`no ${sel} to click`);
  const [x, y] = r;
  await b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await b.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
  await b.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
}
// An option of a listbox (a `multiple` select), by its row.
async function clickOption(b, sel, index) {
  const r = await b.evaluate(`(() => { const s = document.querySelector(${JSON.stringify(sel)}); s.scrollIntoView({ block: "center" }); const r = s.getBoundingClientRect(), row = s.options[0].offsetHeight || (s.clientHeight / 4); return [r.left + 8, r.top + s.clientTop + row * (${index} + 0.5)]; })()`);
  const [x, y] = r;
  await b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await b.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
  await b.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
}
const type = (b, text) => b.send("Input.insertText", { text });
async function key(b, k, code) {
  await b.send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code: k, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code });
  await b.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: k, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code });
}

const STEPS = [
  ["loaded", async () => {}],
  ["type into the name", async (b) => { await click(b, "#main .name"); await type(b, "Ada"); }],
  ["Enter adds it, and clears the input", (b) => key(b, "Enter", 13)],
  ["Enter on an empty input: nothing", (b) => key(b, "Enter", 13)],
  ["another", async (b) => { await type(b, "Bob"); await key(b, "Enter", 13); }],
  ["type without Enter", (b) => type(b, "Cy")],
  ["the checkbox: change", (b) => click(b, "#main .agree")],
  ["focus through a ref", (b) => click(b, "#main .focus")],
  ["the checkbox again", (b) => click(b, "#main .agree")],
  ["click the dynamic h1", (b) => click(b, "#main .dynamic")],
  ["next: an h2", (b) => click(b, "#main .next")],
  ["click the dynamic h2", (b) => click(b, "#main .dynamic")],
  ["next: a button", (b) => click(b, "#main .next")],
  ["click the dynamic button twice", async (b) => { await click(b, "#main .dynamic"); await click(b, "#main .dynamic"); }],
  ["next: h1 again", (b) => click(b, "#main .next")],
  ["swap the component", (b) => click(b, "#main .swap")],
  ["swap it back", (b) => click(b, "#main .swap")],
  ["the spread's other bag", (b) => click(b, "#main .bag")],
  ["and back", (b) => click(b, "#main .bag")],
  ["open the portal", (b) => click(b, "#main .open")],
  ["click inside it: on to its section", (b) => click(b, "#modal-root .inside")],
  ["and again", (b) => click(b, "#modal-root .inside")],
  ["close it", (b) => click(b, "#main .open")],
  ["open it again: made anew", (b) => click(b, "#main .open")],
  ["clear the list", (b) => click(b, "#main .clear")],
  ["a link that prevents its default: on to its section", (b) => click(b, "#main .link")],
  ["a button that stops propagation", (b) => click(b, "#main .stop")],
  ["more options: the waiting value finds its option", (b) => click(b, "#main .more")],
  ["more again: the value stays", (b) => click(b, "#main .more")],
  ["the multiple select's missing option comes", (b) => click(b, "#main .more-many")],
  ["its value changes", (b) => click(b, "#main .toggle")],
  ["to one with an option not there yet", (b) => click(b, "#main .toggle")],
  ["the user picks an option: the value stops waiting", (b) => clickOption(b, "#main .many", 2)],
  ["the option it waited for comes, not selected", (b) => click(b, "#main .more-many")],
  ["multiple off", (b) => click(b, "#main .multi-on")],
  ["multiple on again", (b) => click(b, "#main .multi-on")],
  ["an xlink:href", (b) => click(b, "#main .href")],
  ["and back", (b) => click(b, "#main .href")],
];

async function run(app) {
  const b = await launch();
  await b.send("Page.enable");
  await b.send("Page.navigate", { url: `${origin}/${app}/` });
  for (let t = 0; t < 400; t++) {
    if (await b.evaluate("!!document.querySelector('#main .name')").catch(() => false)) break;
    await new Promise((ok) => setTimeout(ok, 15));
  }
  const states = [];
  for (const [name, act] of STEPS) {
    await act(b);
    await frames(b);
    states.push([name, await b.evaluate(SNAPSHOT)]);
  }
  const errors = await b.evaluate("window.__errors ?? []");
  await b.close();
  return { states, errors };
}

let failed = 0;
try {
  const solid = await run("solid");
  if (SHOW) for (const [name, s] of solid.states) console.log(`${name}\n  ${JSON.stringify(s)}`);
  const plasma = await run("plasma");
  for (let k = 0; k < STEPS.length; k++) {
    const [name, s] = solid.states[k];
    const [, p] = plasma.states[k];
    for (const f of Object.keys(s)) {
      if (s[f] !== p[f]) {
        failed++;
        console.log(`${name}: ${f} differs\n  solid:  ${s[f]}\n  plasma: ${p[f]}`);
      }
    }
  }
  console.log(failed ? `features: FAIL (${failed})` : `features: ok (${STEPS.length} steps, same on both)`);
} finally {
  for (const c of browsers) c.kill();
  server.close();
}
if (failed) process.exitCode = 1;
