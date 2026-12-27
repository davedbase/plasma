// The hackernews example in headless Chrome, Solid's against Plasma's, each
// served by its own server (solid/server.js, plasma/server.mjs; both
// stream through the same brotli q4 encoder).
//
//   node browser.mjs [--runs N] [--rounds N] [--cold N] [--latency MS] [--swap]
//
// `--latency MS`: both servers take that long to get a page's data
// (`HN_LATENCY`), so pages stream: the shell with the view's fallback first,
// the view when its data comes. Plasma streams the view in place
// (web/stream.blood); with `--swap`, out of order, as Solid does.
//
// Checks first: Plasma's hydration writes nothing; client navigation (a
// link to the story, then the nav's HN link) shows the view the server
// writes for that page, with the nav's current link marked; and streamed,
// in place and out of order, with the view coming before the client
// hydrates and after, the page ends as the unstreamed one, every row held
// by Wasm, and a link clicked before the view comes goes where it points.
//
// Then, per page and app, medians over fresh loads with a warm cache
// (repeat visits: the browser keeps both apps' compiled code), in ms from
// navigation start: first and largest contentful paint (streamed, the
// largest is the view's), hydrated (Solid: `_$HY.done`, set a timer tick
// after it hydrates, streamed boundaries too; Plasma: when `hn_hydrate`
// returns, or streamed, `hn_fill`), and the page's bytes as sent.
// `--cold N` adds N loads each in a new profile (nothing cached). Last,
// client navigation: a click on a link to the story (1,406 comments) and
// on the nav's HN link (the feed), until the view is in the DOM and
// painted.
import { spawn } from "node:child_process";
import http from "node:http";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browsers, launch } from "../web/cdp.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name, fallback) => (args.includes(name) ? Number(args[args.indexOf(name) + 1]) : fallback);
const RUNS = opt("--runs", 10);
const ROUNDS = opt("--rounds", 2);
const COLD = opt("--cold", 0);
const LATENCY = opt("--latency", 0);
const SWAP = process.argv.includes("--swap");
const PAGES = ["/", "/stories/30186326", "/users/lxm"];
const APPS = ["solid", "plasma"];

async function serve(app, port, latency = LATENCY, stream = "place") {
  const [args, cwd] = app === "solid" ? [["server.js"], join(here, "solid")] : [["server.mjs"], join(here, "plasma")];
  const c = spawn("node", args, { cwd, env: { ...process.env, PORT: String(port), HN_LATENCY: String(latency), HN_STREAM: stream }, stdio: "ignore" });
  for (let i = 0; i < 200; i++) {
    try { await fetch(`http://127.0.0.1:${port}/users/lxm`); return c; } catch { await new Promise((r) => setTimeout(r, 50)); }
  }
  throw new Error(`${app} did not start`);
}

// In each page before its scripts: Solid's done flag, recorded as it is set;
// a count of DOM writes from the end of parsing to hydration.
const HOOK = `(() => {
  let hy;
  Object.defineProperty(window, "_$HY", { configurable: true, get: () => hy, set(v) {
    hy = v;
    let d = false;
    Object.defineProperty(v, "done", { get: () => d, set(x) { d = x; window.__hydrated ??= { done: performance.now() }; } });
  } });
  window.__writes = 0;
  // Largest contentful paint, and what it painted: streamed, the view.
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp = [e.startTime, e.element && e.element.closest(".news-view, .item-view, .user-view") ? 1 : 0]; }).observe({ type: "largest-contentful-paint", buffered: true });
  // When the view is in the page (streamed: when the fill puts it in).
  const view = () => document.querySelector(".page > .news-view, .page > .item-view, .page > .user-view");
  const watch = new MutationObserver(() => { if (view()) { window.__content = performance.now(); watch.disconnect(); } });
  watch.observe(document, { subtree: true, childList: true });
  document.addEventListener("DOMContentLoaded", () => {
    window.__observer = new MutationObserver((rs) => { if (!window.__hydrated) window.__writes += rs.length; });
    window.__observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  });
  // Click the link \`href\` (made for the purpose when \`make\`), and answer
  // the ms until \`want\` matches and the next frame is painted.
  window.__nav = (href, want, make) => new Promise((ok) => {
    let a = [...document.querySelectorAll("a")].find((a) => a.getAttribute("href") === href);
    if (make) { a = document.createElement("a"); a.href = href; a.textContent = "go"; document.documentElement.append(a); }
    const t = performance.now();
    const seen = () => document.querySelector(want);
    const obs = new MutationObserver(() => { if (seen()) { obs.disconnect(); requestAnimationFrame(() => setTimeout(() => ok(performance.now() - t), 0)); } });
    obs.observe(document.body, { subtree: true, childList: true });
    a.click();
  });
})();`;

const pages = {};
async function open(extra = "") {
  const b = await launch();
  await b.send("Page.enable");
  await b.send("Page.addScriptToEvaluateOnNewDocument", { source: HOOK + extra });
  return b;
}
// For a check: Plasma's client hydrates 800 ms late, so a streamed view
// surely comes before it does.
const HOLD = `(() => { let m; Object.defineProperty(window, "__plasmaModule", { configurable: true, get: () => m,
  set(v) { m = v.then((x) => new Promise((ok) => setTimeout(() => ok(x), 800))); } }); })();`;
// For a check: the page is never idle, so a story's comments' content goes
// to Wasm only when the first navigation comes.
const BUSY = "self.requestIdleCallback = () => 0;";
// Plasma's story: its comments' content, which its payload leaves out,
// went to Wasm and filled its cache entry (client.js's hn_held, 1).
const heldGiven = "new Promise((ok) => { const t = setInterval(() => { if (window.__hydrated?.held !== undefined) { clearInterval(t); ok(__hydrated.held); } }, 10); setTimeout(() => ok('never'), 3000); })";
async function load(b, origin, path) {
  await b.send("Page.navigate", { url: origin + path });
  for (let i = 0; i < 800; i++) {
    // Hydrated: Solid's done flag (set once its streamed boundaries have
    // hydrated too); Plasma's hydrate call, or its fill's if it hydrated
    // around a fallback.
    const r = await b.evaluate("window.__hydrated && (!__hydrated.pending || __hydrated.filled) && window.__content && performance.getEntriesByName('first-contentful-paint')[0] ? { done: __hydrated.filled ?? __hydrated.done, pending: !!__hydrated.pending, content: __content, writes: __writes, fcp: performance.getEntriesByName('first-contentful-paint')[0].startTime } : null").catch(() => null);
    if (r) {
      // The view's paint is reported a frame or two after it.
      const [lcp, inView] = await b.evaluate("new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => ok(window.__lcp ?? [0, 0]), 30))))");
      return { ...r, lcp, inView };
    }
    await new Promise((ok) => setTimeout(ok, 25));
  }
  throw new Error(`${origin}${path}: did not hydrate`);
}

const median = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
const servers = [];
try {
  const origin = {};
  const base = 3300 + Math.floor(Math.random() * 300) * 8;
  for (const [k, app] of APPS.entries()) {
    servers.push(await serve(app, base + k, LATENCY, SWAP ? "swap" : "place"));
    origin[app] = `http://127.0.0.1:${base + k}`;
  }
  // Plasma's checks run at no latency, then streamed, in place and out of
  // order: its view coming before the client hydrates (1 ms) and after
  // (1.5 s).
  const check = { 0: origin.plasma };
  if (LATENCY) {
    servers.push(await serve("plasma", base + 2, 0));
    check[0] = `http://127.0.0.1:${base + 2}`;
  }
  let port = base + 3;
  for (const stream of ["place", "swap"]) {
    for (const latency of [1, 1500]) {
      servers.push(await serve("plasma", port, latency, stream));
      check[`${stream} ${latency}`] = `http://127.0.0.1:${port++}`;
    }
  }
  for (const p of PAGES) {
    for (const app of APPS) {
      // The bytes on the wire, as the browser is sent them (brotli).
      const sent = await new Promise((ok, err) => http.get(origin[app] + p, { headers: { "accept-encoding": "br" } }, (res) => {
        let n = 0;
        res.on("data", (d) => (n += d.length)).on("end", () => ok(n));
      }).on("error", err));
      (pages[p] ??= {})[app] = { sent };
    }
  }
  // ----- checks ----------------------------------------------------------------------
  {
    const b = await open();
    const problems = [];
    // Each page as the browser parsed the server's markup.
    const dom = `[document.querySelector("header").outerHTML, document.querySelector(".page").outerHTML]`;
    const parsed = {};
    for (const p of [...PAGES, "/new"]) {
      const r = await load(b, check[0], p);
      if (r.writes) problems.push(`${p}: hydration wrote to the DOM (${r.writes} records)`);
      parsed[p] = await b.evaluate(dom);
    }
    const same = async (p, what) => {
      const [h, v] = await b.evaluate(dom);
      if (v !== parsed[p][1]) problems.push(`${what}: the view differs from the server's (${v.length}/${parsed[p][1].length})`);
      if (h !== parsed[p][0]) problems.push(`${what}: the nav differs from the server's`);
      if ((await b.evaluate("location.pathname + location.search")) !== p) problems.push(`${what}: location is not ${p}`);
    };
    // The same view, new data: the feed's parts redraw in place.
    await load(b, check[0], "/");
    await b.evaluate(`(() => { window.__view = document.querySelector(".news-view"); })()`);
    await b.evaluate(`__nav("/new", "header a[href='/new'][aria-current]", false)`);
    await same("/new", "a feed to another");
    if (!(await b.evaluate(`document.querySelector(".news-view") === __view`))) problems.push("a feed to another: the view was made again");
    // Live after hydration: every row is claimed (Wasm holds its node),
    // and the data came with the page.
    const held = (sel) => `(() => { const held = new Set(__plasmaNodes); const all = [...document.querySelectorAll(${JSON.stringify(sel)})]; return [all.length, all.filter((n) => held.has(n)).length]; })()`;
    const apiFetches = `performance.getEntriesByType("resource").filter((e) => e.name.includes("/api/")).map((e) => new URL(e.name).pathname)`;
    for (const [p, sel] of [["/", "li.news-item"], ["/stories/30186326", "li.comment"], ["/stories/30186326", "ul.comment-children"]]) {
      await load(b, check[0], p);
      const [all, claimed] = await b.evaluate(held(sel));
      if (!all || claimed !== all) problems.push(`${p}: ${claimed} of ${all} ${sel} held by Wasm`);
    }
    const given = await b.evaluate(heldGiven);
    if (given !== 1) problems.push(`the story: its comments' content given to Wasm: ${given}, want 1 (filled)`);
    // Navigated away before the page is idle: the content goes first.
    {
      const busy = await open(BUSY);
      await load(busy, check[0], "/stories/30186326");
      const before = await busy.evaluate("window.__hydrated.held");
      await busy.evaluate(`__nav("/users/lxm", ".user-view", true)`);
      const after = await busy.evaluate("window.__hydrated.held");
      await busy.evaluate(`history.back(), new Promise((ok) => setTimeout(ok, 500))`);
      const [, v] = await busy.evaluate(dom);
      const fetched = await busy.evaluate(apiFetches);
      if (before !== undefined || after !== 1) problems.push(`never idle: the content given ${before ?? "not"} before the navigation and ${after ?? "not"} at it, want not and 1`);
      if (v !== parsed["/stories/30186326"][1]) problems.push("never idle: back to the story, the view differs from the server's");
      if (fetched.join() !== "/api/user/lxm") problems.push(`never idle: fetched ${JSON.stringify(fetched)}, want only the user's`);
      await busy.close();
    }
    // Back to the story within the cache's keeping: no fetch, the
    // payload's data shows it. The rows that left are let go.
    await b.evaluate(`__nav("/users/lxm", ".user-view", true)`);
    const [left] = await b.evaluate(`[__plasmaNodes.filter((n) => n && n.matches?.("li.comment")).length]`);
    if (left) problems.push(`left the story: ${left} comment rows still held`);
    await b.evaluate(`history.back(), new Promise((ok) => setTimeout(ok, 500))`);
    await same("/stories/30186326", "back to the story from its own page");
    const fetched = await b.evaluate(apiFetches);
    if (fetched.join() !== "/api/user/lxm") problems.push(`fetched ${JSON.stringify(fetched)}, want only the user's`);
    const [all, claimed] = await b.evaluate(held("li.comment"));
    if (claimed !== all) problems.push(`back to the story: ${claimed} of ${all} comment rows held`);
    // A link preloads on hover; the click then takes that fetch.
    await load(b, check[0], "/stories/30186326");
    await b.evaluate(`(() => { const a = document.querySelector('.meta a[href="/users/lxm"]'); a.dispatchEvent(new MouseEvent("mousemove", { bubbles: true })); return new Promise((ok) => setTimeout(ok, 300)); })()`);
    const pre = await b.evaluate(apiFetches);
    await b.evaluate(`__nav("/users/lxm", ".user-view", false)`);
    const post = await b.evaluate(apiFetches);
    if (pre.join() !== "/api/user/lxm" || post.join() !== "/api/user/lxm") problems.push(`preload: fetched ${JSON.stringify(pre)} on hover, ${JSON.stringify(post)} after the click`);
    await same("/users/lxm", "the user, preloaded");

    await load(b, check[0], "/users/lxm");
    await b.evaluate(`__nav("/stories/30186326", ".item-view", true)`);
    await same("/stories/30186326", "the story, navigated to");
    await b.evaluate(`__nav("/", ".news-view", false)`);
    await same("/", "the feed, navigated to");
    await b.evaluate(`history.back(), new Promise((ok) => setTimeout(ok, 500))`);
    await same("/stories/30186326", "back to the story");
    // Streamed: the same page in the end, every row held, whichever came
    // first. At 1 ms with hydration held back, the view comes before the
    // client hydrates; at 1.5 s, after.
    const late = await open(HOLD);
    for (const stream of ["place", "swap"]) {
      for (const [latency, browser] of [[1, late], [1500, b]]) {
        const at = `${stream} ${latency}`;
        for (const p of PAGES) {
          const r = await load(browser, check[at], p);
          if (r.pending !== (latency > 1)) problems.push(`${p} (${at} ms): the view came ${r.pending ? "after" : "before"} hydration, not as meant`);
          const [h, v] = await browser.evaluate(dom);
          if (v !== parsed[p][1] || h !== parsed[p][0]) problems.push(`${p} (${at} ms): the page differs from the unstreamed one`);
          for (const sel of p === "/" ? ["li.news-item"] : p === "/users/lxm" ? [] : ["li.comment", "ul.comment-children"]) {
            const [all, claimed] = await browser.evaluate(held(sel));
            if (!all || claimed !== all) problems.push(`${p} (${at} ms): ${claimed} of ${all} ${sel} held by Wasm`);
          }
          if (p.startsWith("/stories/")) {
            const given = await browser.evaluate(heldGiven);
            if (given !== 1) problems.push(`${p} (${at} ms): its comments' content given to Wasm: ${given}, want 1`);
          }
        }
      }
    }
    await late.close();
    // A link clicked before the view comes: out of order, the client goes
    // there and the view, when it comes, is dropped; in place, the browser
    // goes there.
    for (const stream of ["place", "swap"]) {
      await b.send("Page.navigate", { url: "about:blank" });
      await b.send("Page.navigate", { url: check[`${stream} 1500`] + "/users/lxm" });
      await b.evaluate("new Promise((ok) => { const t = setInterval(() => { if (window.__hydrated) { clearInterval(t); ok(); } }, 10); })");
      const doc = await b.evaluate("(window.__doc = Math.random())");
      await b.evaluate(`document.querySelector('a[href="/new"]').click()`);
      await new Promise((ok) => setTimeout(ok, 2000));
      await b.evaluate("new Promise((ok) => { const t = setInterval(() => { if (window.__hydrated && (!__hydrated.pending || __hydrated.filled) && document.querySelector('.news-view')) { clearInterval(t); ok(); } }, 10); })");
      const [h, v] = await b.evaluate(dom);
      if (v !== parsed["/new"][1] || h !== parsed["/new"][0]) problems.push(`${stream}: a link clicked while the view streams: the page is not /new's`);
      const same = (await b.evaluate("window.__doc")) === doc;
      if (same !== (stream === "swap")) problems.push(`${stream}: a link clicked while the view streams went by ${same ? "the client" : "the browser"}`);
      if (await b.evaluate("document.querySelectorAll('template').length")) problems.push(`${stream}: a template is left in the page`);
    }
    await load(b, check["place 1500"], "/users/lxm");
    await b.evaluate(`__nav("/stories/30186326", ".item-view", true)`);
    await same("/stories/30186326", "streamed, then navigated");
    console.log(`plasma: ${problems.length ? "FAIL\n  " + problems.join("\n  ") : "ok"}`);
    if (problems.length) process.exitCode = 1;
    await b.close();
  }

  // ----- timing ----------------------------------------------------------------------
  const all = {};
  const put = (p, app, k, v) => (((all[p] ??= {})[app] ??= {})[k] ??= []).push(v);
  // One browser per app, the apps' loads alternating, so that what else
  // the machine does falls on both alike.
  for (let round = 0; round < ROUNDS; round++) {
    const b = {};
    for (const app of APPS) b[app] = await open();
    const order = round % 2 ? [...APPS].reverse() : APPS;
    for (const p of PAGES) {
      for (let i = 0; i < 2 + RUNS; i++) {
        for (const app of order) {
          const r = await load(b[app], origin[app], p);
          if (i >= 2) { put(p, app, "fcp", r.fcp); put(p, app, "done", r.done); put(p, app, "lcp", r.lcp); if (!r.inView) put(p, app, "lcp outside the view", 1); }
        }
      }
    }
    for (let i = 0; i < 2 + RUNS; i++) {
      for (const app of order) {
        await load(b[app], origin[app], "/users/lxm");
        const story = await b[app].evaluate(`__nav("/stories/30186326", ".item-view", true)`);
        const feed = await b[app].evaluate(`__nav("/", ".news-view", false)`);
        if (i >= 2) { put("nav", app, "story", story); put("nav", app, "feed", feed); }
      }
    }
    for (const app of APPS) await b[app].close();
  }
  for (let i = 0; i < COLD; i++) {
    for (const app of i % 2 ? [...APPS].reverse() : APPS) {
      for (const p of PAGES) {
        const b = await open();
        const r = await load(b, origin[app], p);
        put(p, app, "cold fcp", r.fcp);
        put(p, app, "cold done", r.done);
        put(p, app, "cold lcp", r.lcp);
        await b.close();
      }
    }
  }
  console.log(`load ${readFileSync("/proc/loadavg", "utf8").split(" ").slice(0, 3).join(" ")}  (medians of ${ROUNDS * RUNS}${COLD ? `, cold ${COLD}` : ""}${LATENCY ? `; data latency ${LATENCY} ms${SWAP ? ", plasma out of order" : ""}` : ""})`);
  const row = (what, s, p, unit = " ms") => console.log(what.padEnd(40), (s.toFixed(1) + unit).padStart(10), (p.toFixed(1) + unit).padStart(10), `  ${(p / s).toFixed(2)}×`);
  console.log("".padEnd(40), "solid".padStart(10), "plasma".padStart(10), "  plasma/solid");
  for (const p of PAGES) {
    row(`${p}  sent, brotli`, pages[p].solid.sent / 1024, pages[p].plasma.sent / 1024, " KB");
    for (const [k, what] of [["fcp", "first contentful paint"], ["lcp", "largest contentful paint"], ["done", "hydrated"], ["cold fcp", "cold: first contentful paint"], ["cold lcp", "cold: largest contentful paint"], ["cold done", "cold: hydrated"]]) {
      if (all[p].solid[k]) row(`${p}  ${what}`, median(all[p].solid[k]), median(all[p].plasma[k]));
    }
  }
  for (const p of PAGES) for (const app of APPS) if (all[p][app]["lcp outside the view"]) console.log(`${app} ${p}: largest contentful paint outside the view in ${all[p][app]["lcp outside the view"].length} loads`);
  row("navigate to the story", median(all.nav.solid.story), median(all.nav.plasma.story));
  row("navigate to the feed", median(all.nav.solid.feed), median(all.nav.plasma.feed));
} finally {
  for (const c of browsers) c.kill();
  for (const s of servers) s.kill();
}
