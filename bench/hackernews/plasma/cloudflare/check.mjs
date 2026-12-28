// Checks the Worker locally, in workerd (wrangler dev), against the Node
// server it ports (../server.mjs):
//   - each page is the same bytes as the Node server's, unstreamed and
//     streamed (in place and out of order), and a streamed page's view
//     comes after its shell, when the data does;
//   - the API answers the fixtures' bytes, and 404 for anything else;
//   - the client's assets are the build's bytes, with their types;
//   - in headless Chrome, each page hydrates without a DOM write and
//     without an error, and a click navigates on the client, its data
//     fetched from the Worker.
//
//   node check.mjs      (after `npm ci` and `node build.mjs` here)
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { launch } from "../../../web/cdp.mjs";
import { render, fill } from "../server.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const PAGES = ["/", "/new", "/stories/30186326", "/users/lxm", "/stories/1", "/users/nobody", "/nowhere"];
const LATENCY = 300;
const problems = [];
const workers = new Set();

// wrangler dev in a process group of its own (it runs workerd under it),
// so stopping it stops all of it.
const stop = (c) => { try { process.kill(-c.pid, "SIGTERM"); } catch {} };
const alive = (c) => { try { process.kill(-c.pid, 0); return true; } catch { return false; } };
// Stop the group and wait until it is empty (5 s, then SIGKILL).
async function end(c) {
  stop(c);
  for (let i = 0; i < 100 && alive(c); i++) await new Promise((ok) => setTimeout(ok, 50));
  if (alive(c)) { try { process.kill(-c.pid, "SIGKILL"); } catch {} }
  workers.delete(c);
}
process.on("exit", () => { for (const c of workers) { try { process.kill(-c.pid, "SIGKILL"); } catch {} } });
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, () => { for (const c of workers) stop(c); process.exit(130); });

async function worker(vars) {
  const port = 8800 + Math.floor(Math.random() * 1000);
  const args = ["wrangler", "dev", "--ip", "127.0.0.1", "--port", String(port), ...Object.entries(vars).flatMap(([k, v]) => ["--var", `${k}:${v}`])];
  const c = spawn("npx", args, { cwd: here, detached: true, stdio: "ignore", env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1" } });
  workers.add(c);
  const origin = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 300; i++) {
    try { if ((await fetch(`${origin}/users/lxm`)).ok) return { origin, close: () => end(c) }; } catch {}
    await new Promise((ok) => setTimeout(ok, 100));
  }
  await end(c);
  throw new Error("wrangler dev did not start");
}

const join8 = (parts) => Buffer.concat(parts.map((p) => Buffer.from(p)));
// A response's body, and how long its first and last bytes took.
async function timed(url) {
  const t = performance.now();
  const r = await fetch(url);
  const reader = r.body.getReader();
  const chunks = [];
  let first;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    first ??= performance.now() - t;
    chunks.push(value);
  }
  return { status: r.status, type: r.headers.get("content-type"), body: join8(chunks), first, last: performance.now() - t };
}

// ----- pages, unstreamed and streamed --------------------------------------------------

for (const stream of ["", "place", "swap"]) {
  const w = await worker(stream ? { HN_LATENCY: LATENCY, HN_STREAM: stream } : { HN_LATENCY: 0 });
  try {
    for (const p of PAGES) {
      const want = render(p, stream);
      const parts = [...want.parts, ...(stream && want.status === 200 ? fill(p, stream) : [])];
      const got = await timed(w.origin + p);
      const what = `${p}${stream ? ` (streamed, ${stream})` : ""}`;
      if (got.status !== want.status) problems.push(`${what}: status ${got.status}, Node's ${want.status}`);
      if (!got.body.equals(join8(parts))) problems.push(`${what}: ${got.body.length} bytes, not Node's ${join8(parts).length}`);
      if (!got.type.startsWith("text/html")) problems.push(`${what}: ${got.type}`);
      if (stream && want.status === 200 && !(got.first < LATENCY && got.last >= LATENCY)) problems.push(`${what}: first byte at ${got.first.toFixed(0)} ms, last at ${got.last.toFixed(0)}: not streamed`);
    }
    if (!stream) {
      const fixtures = join(here, "..", "..", "fixtures");
      for (const [p, f] of [["/api/news?page=1", "news-1.json"], ["/api/item/30186326", "story-30186326.json"], ["/api/user/lxm", "user-lxm.json"]]) {
        const got = await timed(w.origin + p);
        if (got.status !== 200 || !got.body.equals(readFileSync(join(fixtures, f)))) problems.push(`${p}: not the fixture's bytes`);
      }
      if ((await fetch(`${w.origin}/api/item/1`)).status !== 404) problems.push("/api/item/1: not 404");
      for (const [p, f, type] of [["/assets/client.js", "client.js", "javascript"], ["/assets/client.wasm", "client.wasm", "application/wasm"], ["/assets/app.css", "app.css", "text/css"]]) {
        const got = await timed(w.origin + p);
        if (got.status !== 200 || !got.body.equals(readFileSync(join(here, "public", "assets", f))) || !got.type.includes(type)) problems.push(`${p}: ${got.status} ${got.type}, ${got.body.length} bytes`);
      }

      // ----- the browser ----------------------------------------------------------------
      const b = await launch();
      try {
        await b.send("Page.enable");
        await b.send("Runtime.enable");
        await b.send("Page.addScriptToEvaluateOnNewDocument", {
          source: `window.__writes = 0; document.addEventListener("DOMContentLoaded", () => new MutationObserver((rs) => { if (!window.__hydrated) window.__writes += rs.length; }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true }));`,
        });
        for (const p of ["/", "/stories/30186326", "/users/lxm"]) {
          await b.send("Page.navigate", { url: w.origin + p });
          let r = null;
          for (let i = 0; i < 400 && !r; i++) {
            r = await b.evaluate("window.__hydrated ? { writes: __writes } : null").catch(() => null);
            if (!r) await new Promise((ok) => setTimeout(ok, 25));
          }
          if (!r) problems.push(`${p}: did not hydrate in the browser`);
          else if (r.writes) problems.push(`${p}: hydration wrote to the DOM (${r.writes} records)`);
        }
        // From the user's page, a click on a link to the top feed: the
        // client draws it from data it fetches from the Worker.
        const nav = await b.evaluate(`new Promise((ok) => {
          const a = document.querySelector("header a[href='/']");
          const obs = new MutationObserver(() => { if (document.querySelector(".news-view li.news-item")) { obs.disconnect(); ok({ path: location.pathname, fetched: performance.getEntriesByType("resource").some((e) => e.name.endsWith("/api/news?page=1")) }); } });
          obs.observe(document.body, { subtree: true, childList: true });
          a.click();
          setTimeout(() => ok(null), 5000);
        })`);
        if (!nav || nav.path !== "/" || !nav.fetched) problems.push(`client navigation to the feed: ${JSON.stringify(nav)}`);
        const errors = b.events.filter((e) => e.method === "Runtime.exceptionThrown").map((e) => e.params.exceptionDetails.exception?.description ?? e.params.exceptionDetails.text);
        if (errors.length) problems.push(`page errors: ${errors.join(" | ")}`);
      } finally {
        await b.close();
      }
    }
  } finally {
    await w.close();
  }
}

console.log(problems.length ? "FAIL\n" + problems.join("\n") : `ok: ${PAGES.length} pages the same as Node's, unstreamed and streamed in place and out of order; the API and assets; hydration and client navigation in Chrome`);
process.exit(problems.length ? 1 : 0);
