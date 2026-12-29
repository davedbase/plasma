// The server-components twins: Solid's examples/hackernews (solid-sc/, on
// Solid 2.0.4: every screen a server component, the browser gets the
// router and the frames runtime) and Plasma's (plasma/sc/: web/frames.blood
// on the server, web/js/plasma-frames.js and a router in the browser, no
// Wasm), serving the same fixtures.
//
//   node sc.mjs check      each page's body, and each screen's answer to a
//                          navigation, the same as Solid's
//   node sc.mjs server     each page and each answer rendered in process,
//                          one app per child pinned to one core (µs), and
//                          their bytes, raw and brotli q4 (as served)
//   node sc.mjs browser [--runs N] [--rounds N] [--cold N]
//                          headless Chrome: checks, then paint, the client
//                          ready, navigation (the answers from the HTTP
//                          cache, as both send them for 60 s, and with
//                          nothing cached), and the client's bytes
//
// Build first: `npm ci && npm run build` in solid-sc/, and `node build.mjs`
// in plasma/ (bench/out/hn_sc_server.wasm, hn_sc_client.js). Pause anything
// else that uses the CPU.
//
// Pages and answers are compared in a canonical form: scripts, Solid's
// hydration keys and markers left out, and each app's frame wrapper
// (`solid-frame`, `plasma-frame`, which name calls each its own way) named
// `frame`, without its attributes.
import { spawn, execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync, readdirSync } from "node:fs";
import { brotliCompressSync, constants } from "node:zlib";
import { browsers, launch } from "../web/cdp.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const mode = process.argv[2] ?? "check";
const opt = (name, fallback) => (process.argv.includes(name) ? Number(process.argv[process.argv.indexOf(name) + 1]) : fallback);
const PAGES = ["/", "/stories/30186326", "/users/lxm"];
const APPS = ["solid", "plasma"];
const SERVER_CORE = process.env.HN_SERVER_CORE ?? "1";

export const canon = (html) =>
  html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, "")
    .replace(/ _hk=[^ >]*/g, "")
    .replace(/<!--(\$|\/|!\$|xs)-->/g, "")
    .replace(/<(solid|plasma)-frame\b[^>]*>/g, "<frame>")
    .replace(/<\/(solid|plasma)-frame>/g, "</frame>");
const body = (html) => canon(html.slice(html.indexOf("<body>"), html.indexOf("</body>") + 7));

// Solid's server functions, by name: their ids, as its client calls them.
const solidIds = () => {
  const dir = join(here, "solid-sc", "dist", "client", "assets");
  const ids = {};
  for (const f of readdirSync(dir)) if (f.endsWith(".js")) for (const m of readFileSync(join(dir, f), "utf8").matchAll(/["'`](get(?:Stories|Story|User|Nav)-[0-9a-f]{8})["'`]/g)) ids[m[1].split("-")[0]] = m[1];
  return ids;
};
// The call Solid's router makes for a screen, as its client sends it.
const solidCall = (ids, p) => {
  const [path, query] = p.split("?");
  let id, arg;
  if (path.startsWith("/stories/")) [id, arg] = [ids.getStory, { params: { id: path.slice(9) } }];
  else if (path.startsWith("/users/")) [id, arg] = [ids.getUser, { params: { id: path.slice(7) } }];
  else [id, arg] = [ids.getStories, { params: path === "/" ? {} : { type: path.slice(1) }, search: { page: Number(new URLSearchParams(query).get("page")) || 1 } }];
  return `/_server/data/${id}?args=${encodeURIComponent(JSON.stringify([arg]))}`;
};
// A frame stream's markup: `;0x<length>;<json>` chunks (the length in
// UTF-8 bytes), the html records' values in order.
const solidMarkup = (bytes) => {
  let html = "";
  for (let i = 0; i < bytes.length; ) {
    const len = parseInt(bytes.toString("latin1", i + 1, i + 11), 16);
    const msg = JSON.parse(bytes.toString("utf8", i + 12, i + 12 + len));
    for (const v of Object.values(msg.r ?? {})) if (v && v.kind === "html") html += v.value;
    i += 12 + len;
  }
  return html;
};

async function serve(app, port) {
  const [cmd, cwd] = app === "solid" ? [["server.js"], join(here, "solid-sc")] : [["server.mjs"], join(here, "plasma", "sc")];
  const c = spawn("node", cmd, { cwd, env: { ...process.env, PORT: String(port) }, stdio: "ignore" });
  for (let i = 0; i < 200; i++) {
    try { await fetch(`http://127.0.0.1:${port}/users/lxm`); return c; } catch { await new Promise((r) => setTimeout(r, 50)); }
  }
  throw new Error(`${app} did not start`);
}

// ----- check ------------------------------------------------------------------------

async function check() {
  const port = 3500 + Math.floor(Math.random() * 400);
  const solid = await serve("solid", port);
  const { render, frame } = await import(join(here, "plasma", "sc", "server.mjs"));
  const ids = solidIds();
  let bad = 0;
  const compare = (what, s, q) => {
    if (s === q) return console.log(`${what}: same (${q.length} bytes)`);
    bad++;
    let i = 0;
    while (i < s.length && s[i] === q[i]) i++;
    console.log(`${what}: differs at ${i} of ${s.length}/${q.length}\n  solid:  ${JSON.stringify(s.slice(Math.max(0, i - 80), i + 120))}\n  plasma: ${JSON.stringify(q.slice(Math.max(0, i - 80), i + 120))}`);
  };
  try {
    for (const p of PAGES) {
      compare(`${p} page`, body(await (await fetch(`http://127.0.0.1:${port}${p}`)).text()), body(render(p).body.toString("utf8")));
      const r = await fetch(`http://127.0.0.1:${port}${solidCall(ids, p)}`);
      compare(`${p} answer`, canon(solidMarkup(Buffer.from(await r.arrayBuffer()))), canon(frame(p).body.toString("utf8")));
    }
  } finally {
    solid.kill();
  }
  process.exitCode = bad ? 1 : 0;
}

// ----- server: in process, and sizes ----------------------------------------------

// A child: one app's pages and answers rendered, µs each (the median of 9
// samples of `ms` / 9 each, after half a second's warming).
if (mode === "--child") {
  const app = process.argv[3], ms = Number(process.argv[4]);
  let page, answer;
  if (app === "solid") {
    const { handleRequest } = await import(join(here, "solid-sc", "dist", "server", "server.js"));
    const ids = solidIds();
    const read = async (url) => (await (await handleRequest(new Request("http://localhost" + url))).arrayBuffer()).byteLength;
    page = (p) => read(p);
    answer = (p) => read(solidCall(ids, p));
  } else {
    const { render, frame } = await import(join(here, "plasma", "sc", "server.mjs"));
    page = async (p) => render(p).body.length;
    answer = async (p) => frame(p).body.length;
  }
  const out = {};
  for (const p of PAGES) {
    for (const [k, f] of [["page", page], ["answer", answer]]) {
      for (let t = performance.now(); performance.now() - t < 500; ) await f(p);
      const samples = [];
      for (let s = 0; s < 9; s++) {
        let n = 0;
        const t = performance.now();
        while (performance.now() - t < ms / 9) { await f(p); n++; }
        samples.push(((performance.now() - t) * 1000) / n);
      }
      out[`${p} ${k}`] = samples.sort((a, b) => a - b)[4];
    }
  }
  console.log(JSON.stringify(out));
  process.exit(0);
}

async function server() {
  const ms = opt("--ms", 3000);
  const times = {};
  for (const app of APPS) times[app] = JSON.parse(execFileSync("taskset", ["-c", SERVER_CORE, "node", fileURLToPath(import.meta.url), "--child", app, String(ms)], { encoding: "utf8", maxBuffer: 1 << 26 }).trim().split("\n").pop());
  // Sizes, as served: brotli q4.
  const port = 3500 + Math.floor(Math.random() * 400);
  const solid = await serve("solid", port);
  const { render, frame } = await import(join(here, "plasma", "sc", "server.mjs"));
  const ids = solidIds();
  const br = (b) => brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }).length;
  const sizes = {};
  try {
    for (const p of PAGES) {
      const sp = Buffer.from(await (await fetch(`http://127.0.0.1:${port}${p}`)).arrayBuffer());
      const sa = Buffer.from(await (await fetch(`http://127.0.0.1:${port}${solidCall(ids, p)}`)).arrayBuffer());
      const pp = render(p).body, pa = frame(p).body;
      sizes[`${p} page`] = { solid: [sp.length, br(sp)], plasma: [pp.length, br(pp)] };
      sizes[`${p} answer`] = { solid: [sa.length, br(sa)], plasma: [pa.length, br(pa)] };
    }
  } finally {
    solid.kill();
  }
  const row = (what, s, p, unit) => console.log(what.padEnd(36), (s.toFixed(1) + unit).padStart(11), (p.toFixed(1) + unit).padStart(11), `  ${(p / s).toFixed(3)}×`);
  console.log(`rendered in process, one core (median of 9), and as served`);
  console.log("".padEnd(36), "solid".padStart(11), "plasma".padStart(11), "  plasma/solid");
  for (const k of Object.keys(sizes)) {
    row(`${k}: render`, times.solid[k], times.plasma[k], " µs");
    row(`${k}: bytes`, sizes[k].solid[0] / 1024, sizes[k].plasma[0] / 1024, " KB");
    row(`${k}: brotli q4`, sizes[k].solid[1] / 1024, sizes[k].plasma[1] / 1024, " KB");
  }
}

// ----- browser ----------------------------------------------------------------------

// In each page before its scripts: Solid's done flag as it is set (its
// router has hydrated and its frames are adopted), the largest contentful
// paint, the requests made, and \`__nav\`: click the link \`href\` (made for the
// purpose when \`make\`; \`null\` goes back), and answer the ms until \`want\`
// matches and the next frame is painted.
const HOOK = `(() => {
  let hy;
  Object.defineProperty(window, "_$HY", { configurable: true, get: () => hy, set(v) {
    hy = v;
    let d = false;
    Object.defineProperty(v, "done", { get: () => d, set(x) { d = x; window.__ready ??= performance.now(); } });
  } });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
  window.__nav = (href, want, make) => new Promise((ok) => {
    const t = performance.now();
    const seen = () => document.querySelector(want);
    const obs = new MutationObserver(() => { if (seen()) { obs.disconnect(); requestAnimationFrame(() => setTimeout(() => ok(performance.now() - t), 0)); } });
    obs.observe(document.body, { subtree: true, childList: true });
    if (href === null) return history.back();
    let a = [...document.querySelectorAll("a")].find((a) => a.getAttribute("href") === href);
    if (make) { a = document.createElement("a"); a.href = href; a.textContent = "go"; document.documentElement.append(a); }
    a.click();
  });
  // A body in canonical form: scripts and comments left out, adjacent text
  // joined, attributes sorted, Solid's hydration keys left out, and each
  // app's frame wrapper named \`frame\`, without its attributes. Of the
  // page as it is, or (\`html\`) of a page the server answers, as the parser
  // makes it.
  window.__canon = (html) => {
    const root = html === undefined ? document.body : new DOMParser().parseFromString(html, "text/html").body;
    let out = "";
    const walk = (n) => {
      for (let c = n.firstChild; c !== null; c = c.nextSibling) {
        if (c.nodeType === 3) out += c.data.replace(/&/g, "&amp;").replace(/</g, "&lt;");
        else if (c.nodeType === 1) {
          const tag = c.localName;
          if (tag === "script") continue;
          if (tag === "solid-frame" || tag === "plasma-frame") { out += "<frame>"; walk(c); out += "</frame>"; continue; }
          const attrs = [...c.attributes].filter((a) => a.name !== "_hk").map((a) => \` \${a.name}="\${a.value}"\`).sort().join("");
          out += \`<\${tag}\${attrs}>\`;
          walk(c.localName === "template" ? c.content : c);
          out += \`</\${tag}>\`;
        }
      }
    };
    walk(root);
    return out;
  };
})();`;
// Plasma's client is ready when its script has run (\`__sc.ready\`).
const READY = "window.__ready ?? window.__sc?.ready";

async function open() {
  const b = await launch();
  await b.send("Page.enable");
  await b.send("Network.enable");
  await b.send("Runtime.enable");
  await b.send("Page.addScriptToEvaluateOnNewDocument", { source: HOOK });
  return b;
}
// Load `path`: answers when its client is ready and its first paint is in,
// with the paints and the bytes its requests took on the wire.
async function load(b, origin, path) {
  b.events.length = 0;
  await b.send("Page.navigate", { url: origin + path });
  for (let i = 0; i < 800; i++) {
    const r = await b.evaluate(`(${READY}) && performance.getEntriesByName('first-contentful-paint')[0] ? { ready: ${READY}, fcp: performance.getEntriesByName('first-contentful-paint')[0].startTime } : null`).catch(() => null);
    if (r) {
      const lcp = await b.evaluate("new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => ok(window.__lcp ?? 0), 30))))");
      return { ...r, lcp, ...wire(b) };
    }
    await new Promise((ok) => setTimeout(ok, 25));
  }
  throw new Error(`${origin}${path}: did not get ready`);
}
// The bytes on the wire since `b.events` was cleared, all and scripts', and
// the requests made.
function wire(b) {
  const type = new Map(), urls = [];
  for (const e of b.events) if (e.method === "Network.responseReceived") { type.set(e.params.requestId, e.params.type); urls.push(e.params.response.url); }
  let sent = 0, scripts = 0;
  for (const e of b.events) if (e.method === "Network.loadingFinished") {
    sent += e.params.encodedDataLength;
    if (type.get(e.params.requestId) === "Script") scripts += e.params.encodedDataLength;
  }
  return { sent, scripts, urls };
}
const pageBody = (b) => b.evaluate("__canon()");

async function browser() {
  const RUNS = opt("--runs", 10), ROUNDS = opt("--rounds", 2), COLD = opt("--cold", 0);
  const servers = [], origin = {};
  const base = 3500 + Math.floor(Math.random() * 300) * 4;
  try {
    for (const [k, app] of APPS.entries()) {
      servers.push(await serve(app, base + k));
      origin[app] = `http://127.0.0.1:${base + k}`;
    }
    // The server's pages (Solid's: check mode has them the same as
    // Plasma's), as the browser parses them, to compare each page with.
    const want = {};
    {
      const b = await open();
      await b.send("Page.navigate", { url: origin.solid + "/users/lxm" });
      for (let i = 0; i < 200 && !(await b.evaluate("typeof __canon === 'function'").catch(() => false)); i++) await new Promise((r) => setTimeout(r, 25));
      for (const p of PAGES) want[p] = await b.evaluate(`__canon(${JSON.stringify(await (await fetch(origin.solid + p)).text())})`);
      await b.close();
    }

    // ----- checks ----------------------------------------------------------------
    const problems = [];
    const client = {};
    for (const app of APPS) {
      const b = await open();
      try {
        for (const p of PAGES) {
          const r = await load(b, origin[app], p);
          if ((await pageBody(b)) !== want[p]) problems.push(`${app} ${p}: the page as loaded is not the server's`);
          // The first load, in a new profile: the client's bytes.
          if (p === PAGES[0]) client[app] = r;
        }
        // To the story, to the feed by the nav, back to the story, back to
        // the user: each the server's page, the nav's link marked.
        await load(b, origin[app], "/users/lxm");
        b.events.length = 0;
        await b.evaluate(`__nav("/stories/30186326", ".item-view", true)`);
        await b.evaluate(`document.querySelectorAll("a").forEach((a) => a.textContent === "go" && a.remove())`);
        if ((await pageBody(b)) !== want["/stories/30186326"]) problems.push(`${app}: navigated to the story, the page is not the server's`);
        client[app].nav = wire(b);
        // A reader collapses the first thread.
        await b.evaluate(`document.querySelector("details.toggle").open = false`);
        await b.evaluate(`__nav("/", ".news-view", false)`);
        if ((await pageBody(b)) !== want["/"]) problems.push(`${app}: navigated to the feed, the page is not the server's`);
        b.events.length = 0;
        await b.evaluate(`__nav(null, ".item-view", false)`);
        const back = wire(b);
        const page = await pageBody(b);
        if (page.replace('<details class="toggle">', '<details class="toggle" open="">') !== want["/stories/30186326"]) problems.push(`${app}: back to the story, the page is not the server's`);
        const collapsed = await b.evaluate(`!document.querySelector("details.toggle").open`);
        console.log(`${app}: back to the story: ${back.urls.length ? `requests ${back.urls.map((u) => new URL(u).pathname).join(", ")}` : "no request"}; the collapsed thread ${collapsed ? "is still collapsed" : "is open again"}`);
        if (app === "plasma" && (back.urls.length || !collapsed)) problems.push("plasma: back to the story made a request, or lost the reader's collapse");
        await b.evaluate(`__nav(null, ".user-view", false)`);
        if ((await pageBody(b)) !== want["/users/lxm"]) problems.push(`${app}: back to the user, the page is not the server's`);
        const errors = b.events.filter((e) => e.method === "Runtime.exceptionThrown" || (e.method === "Runtime.consoleAPICalled" && e.params.type === "error"));
        for (const e of errors) problems.push(`${app}: ${JSON.stringify(e.params).slice(0, 300)}`);
      } finally {
        await b.close();
      }
    }
    for (const p of problems) console.log("FAIL", p);
    if (problems.length) process.exitCode = 1;
    else console.log("checks: every page as loaded and as navigated to is the server's; Plasma's back to the story needs no request and keeps the reader's collapse");

    // ----- timing ----------------------------------------------------------------
    const all = {};
    const put = (k, app, v) => ((all[k] ??= {})[app] ??= []).push(v);
    for (let round = 0; round < ROUNDS; round++) {
      const b = {};
      for (const app of APPS) b[app] = await open();
      const order = round % 2 ? [...APPS].reverse() : APPS;
      for (const p of PAGES) {
        for (let i = 0; i < 2 + RUNS; i++) {
          for (const app of order) {
            const r = await load(b[app], origin[app], p);
            if (i >= 2) { put(`${p}  first contentful paint`, app, r.fcp); put(`${p}  largest contentful paint`, app, r.lcp); put(`${p}  client ready`, app, r.ready); }
          }
        }
      }
      for (let i = 0; i < 2 + RUNS; i++) {
        for (const app of order) {
          await load(b[app], origin[app], "/users/lxm");
          const story = await b[app].evaluate(`__nav("/stories/30186326", ".item-view", true)`);
          const feed = await b[app].evaluate(`__nav("/", ".news-view", false)`);
          const back = await b[app].evaluate(`__nav(null, ".item-view", false)`);
          if (i >= 2) { put("navigate to the story", app, story); put("navigate to the feed", app, feed); put("back to the story", app, back); }
        }
      }
      // A first visit's: nothing in the HTTP cache, so the story's answer
      // (and Solid's frames runtime, loaded at the first navigation) is
      // fetched.
      for (let i = 0; i < 2 + RUNS; i++) {
        for (const app of order) {
          await b[app].send("Network.clearBrowserCache");
          await load(b[app], origin[app], "/users/lxm");
          const story = await b[app].evaluate(`__nav("/stories/30186326", ".item-view", true)`);
          if (i >= 2) put("navigate to the story, nothing cached", app, story);
        }
      }
      for (const app of APPS) await b[app].close();
    }
    for (let i = 0; i < COLD; i++) {
      for (const app of i % 2 ? [...APPS].reverse() : APPS) {
        for (const p of PAGES) {
          const b = await open();
          const r = await load(b, origin[app], p);
          put(`${p}  cold: first contentful paint`, app, r.fcp);
          put(`${p}  cold: largest contentful paint`, app, r.lcp);
          put(`${p}  cold: client ready`, app, r.ready);
          await b.close();
        }
      }
    }
    const median = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
    const row = (what, s, p, unit = " ms") => console.log(what.padEnd(46), (s.toFixed(1) + unit).padStart(10), (p.toFixed(1) + unit).padStart(10), `  ${(p / s).toFixed(2)}×`);
    console.log(`load ${readFileSync("/proc/loadavg", "utf8").split(" ").slice(0, 3).join(" ")}  (medians of ${ROUNDS * RUNS}${COLD ? `, cold ${COLD}` : ""})`);
    console.log("".padEnd(46), "solid".padStart(10), "plasma".padStart(10), "  plasma/solid");
    row("the feed's load, new profile: all on the wire", client.solid.sent / 1024, client.plasma.sent / 1024, " KB");
    row("  of which the client's scripts", client.solid.scripts / 1024, client.plasma.scripts / 1024, " KB");
    row("  and scripts at the first navigation", client.solid.nav.scripts / 1024, client.plasma.nav.scripts / 1024, " KB");
    row("the story's answer, on the wire", client.solid.nav.sent / 1024, client.plasma.nav.sent / 1024, " KB");
    for (const k of Object.keys(all)) row(k, median(all[k].solid), median(all[k].plasma));
  } finally {
    for (const c of browsers) c.kill();
    for (const s of servers) s.kill();
  }
}

if (mode === "check") await check();
else if (mode === "server") await server();
else if (mode === "browser") await browser();
