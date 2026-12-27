// The hackernews example in headless Chrome, Solid's against Plasma's, each
// served by its own server (solid/server.js, plasma/server.mjs; both
// stream through the same brotli q4 encoder).
//
//   node browser.mjs [--runs N] [--rounds N] [--cold N]
//
// Checks first: Plasma's hydration writes nothing; client navigation (a
// link to the story, then the nav's HN link) shows the view the server
// writes for that page, with the nav's current link marked.
//
// Then, per page and app, medians over fresh loads with a warm cache
// (repeat visits: the browser keeps both apps' compiled code), in ms from
// navigation start: first contentful paint, hydrated (Solid: `_$HY.done`,
// set a timer tick after it hydrates; Plasma: when `hn_hydrate` returns),
// and the page's bytes as sent. `--cold N` adds N loads each in a new
// profile (nothing cached). Last, client navigation: a click on a link to
// the story (1,406 comments) and on the nav's HN link (the feed), until
// the view is in the DOM and painted.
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
const PAGES = ["/", "/stories/30186326", "/users/lxm"];
const APPS = ["solid", "plasma"];

async function serve(app, port) {
  const [args, cwd] = app === "solid" ? [["server.js"], join(here, "solid")] : [["server.mjs"], join(here, "plasma")];
  const c = spawn("node", args, { cwd, env: { ...process.env, PORT: String(port) }, stdio: "ignore" });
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
async function open() {
  const b = await launch();
  await b.send("Page.enable");
  await b.send("Page.addScriptToEvaluateOnNewDocument", { source: HOOK });
  return b;
}
async function load(b, origin, path) {
  await b.send("Page.navigate", { url: origin + path });
  for (let i = 0; i < 800; i++) {
    const r = await b.evaluate("window.__hydrated && performance.getEntriesByName('first-contentful-paint')[0] ? { done: __hydrated.done, writes: __writes, fcp: performance.getEntriesByName('first-contentful-paint')[0].startTime } : null").catch(() => null);
    if (r) return r;
    await new Promise((ok) => setTimeout(ok, 25));
  }
  throw new Error(`${origin}${path}: did not hydrate`);
}

const median = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1];
const servers = [];
try {
  const origin = {};
  for (const [k, app] of APPS.entries()) {
    const port = 3300 + k + Math.floor(Math.random() * 300) * 2;
    servers.push(await serve(app, port));
    origin[app] = `http://127.0.0.1:${port}`;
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
      const r = await load(b, origin.plasma, p);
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
    await load(b, origin.plasma, "/");
    await b.evaluate(`(() => { window.__view = document.querySelector(".news-view"); })()`);
    await b.evaluate(`__nav("/new", "header a[href='/new'][aria-current]", false)`);
    await same("/new", "a feed to another");
    if (!(await b.evaluate(`document.querySelector(".news-view") === __view`))) problems.push("a feed to another: the view was made again");
    // Live after hydration: every row is claimed (Wasm holds its node),
    // and the data came with the page.
    const held = (sel) => `(() => { const held = new Set(__plasmaNodes); const all = [...document.querySelectorAll(${JSON.stringify(sel)})]; return [all.length, all.filter((n) => held.has(n)).length]; })()`;
    const apiFetches = `performance.getEntriesByType("resource").filter((e) => e.name.includes("/api/")).map((e) => new URL(e.name).pathname)`;
    for (const [p, sel] of [["/", "li.news-item"], ["/stories/30186326", "li.comment"], ["/stories/30186326", "ul.comment-children"]]) {
      await load(b, origin.plasma, p);
      const [all, claimed] = await b.evaluate(held(sel));
      if (!all || claimed !== all) problems.push(`${p}: ${claimed} of ${all} ${sel} held by Wasm`);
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
    await load(b, origin.plasma, "/stories/30186326");
    await b.evaluate(`(() => { const a = document.querySelector('.meta a[href="/users/lxm"]'); a.dispatchEvent(new MouseEvent("mousemove", { bubbles: true })); return new Promise((ok) => setTimeout(ok, 300)); })()`);
    const pre = await b.evaluate(apiFetches);
    await b.evaluate(`__nav("/users/lxm", ".user-view", false)`);
    const post = await b.evaluate(apiFetches);
    if (pre.join() !== "/api/user/lxm" || post.join() !== "/api/user/lxm") problems.push(`preload: fetched ${JSON.stringify(pre)} on hover, ${JSON.stringify(post)} after the click`);
    await same("/users/lxm", "the user, preloaded");

    await load(b, origin.plasma, "/users/lxm");
    await b.evaluate(`__nav("/stories/30186326", ".item-view", true)`);
    await same("/stories/30186326", "the story, navigated to");
    await b.evaluate(`__nav("/", ".news-view", false)`);
    await same("/", "the feed, navigated to");
    await b.evaluate(`history.back(), new Promise((ok) => setTimeout(ok, 500))`);
    await same("/stories/30186326", "back to the story");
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
          if (i >= 2) { put(p, app, "fcp", r.fcp); put(p, app, "done", r.done); }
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
        await b.close();
      }
    }
  }
  console.log(`load ${readFileSync("/proc/loadavg", "utf8").split(" ").slice(0, 3).join(" ")}  (medians of ${ROUNDS * RUNS}${COLD ? `, cold ${COLD}` : ""})`);
  const row = (what, s, p, unit = " ms") => console.log(what.padEnd(40), (s.toFixed(1) + unit).padStart(10), (p.toFixed(1) + unit).padStart(10), `  ${(p / s).toFixed(2)}×`);
  console.log("".padEnd(40), "solid".padStart(10), "plasma".padStart(10), "  plasma/solid");
  for (const p of PAGES) {
    row(`${p}  sent, brotli`, pages[p].solid.sent / 1024, pages[p].plasma.sent / 1024, " KB");
    for (const [k, what] of [["fcp", "first contentful paint"], ["done", "hydrated"], ["cold fcp", "cold: first contentful paint"], ["cold done", "cold: hydrated"]]) {
      if (all[p].solid[k]) row(`${p}  ${what}`, median(all[p].solid[k]), median(all[p].plasma[k]));
    }
  }
  row("navigate to the story", median(all.nav.solid.story), median(all.nav.plasma.story));
  row("navigate to the feed", median(all.nav.solid.feed), median(all.nav.plasma.feed));
} finally {
  for (const c of browsers) c.kill();
  for (const s of servers) s.kill();
}
