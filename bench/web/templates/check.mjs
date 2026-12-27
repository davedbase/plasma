// The template compiler's check: every case in plasma/app.blood, in
// headless Chrome. #a holds the markup the generated server writers
// write, claimed by the generated templates; #b the same templates stamped
// fresh with the same values. The two must be the same after each case,
// and again after new values and children go through both sides' slots.
//
//   node tools/tpl.mjs bench/web/templates/plasma/cases.tpl
//   blood build bench.templates.root --emit cdylib --target wasm32-unknown-unknown --lto full -o bench/out/templates.wasm
//   node bench/web/templates/check.mjs
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { launch, browsers } from "../cdp.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..", "..");
const files = {
  "/plasma-web.js": join(repo, "web", "js", "plasma-web.js"),
  "/app.wasm": join(repo, "bench", "out", "templates.wasm"),
};
const types = { ".html": "text/html", ".js": "application/javascript", ".wasm": "application/wasm" };
const server = createServer((req, res) => {
  const path = req.url.split("?")[0];
  const file = files[path] ?? join(here, "plasma", path === "/" ? "index.html" : path);
  if (!existsSync(file)) return res.writeHead(404).end();
  res.setHeader("Content-Type", types[extname(file)] ?? "application/octet-stream");
  res.end(readFileSync(file));
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
try {
  const b = await launch();
  await b.send("Page.enable");
  await b.send("Page.addScriptToEvaluateOnNewDocument", { source: "window.__errors = []; addEventListener('error', (e) => __errors.push(String(e.message)));" });
  await b.send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/` });
  let r;
  for (let t = 0; t < 400 && !(r = await b.evaluate("window.__results || (window.__errors.length ? { errors: window.__errors } : null)").catch(() => null)); t++) await new Promise((ok) => setTimeout(ok, 25));
  if (!r || r.errors) throw new Error(`no results: ${JSON.stringify(r)}`);
  let failed = 0;
  for (const c of r) {
    if (!c.same) { failed++; console.log(`case ${c.c}, claimed against stamped:\n  claimed: ${c.a1}\n  stamped: ${c.b1}`); }
    if (!c.updated) { failed++; console.log(`case ${c.c}, after the update:\n  claimed: ${c.a2}\n  stamped: ${c.b2}`); }
  }
  console.log(failed ? `templates: FAIL (${failed})` : `templates: ok (${r.length} cases, claimed and stamped the same, before and after updates)`);
  if (failed) process.exitCode = 1;
} finally {
  for (const c of browsers) c.kill();
  server.close();
}
