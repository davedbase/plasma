// Plasma's hackernews pages against Solid's: each page's body, with Solid's
// hydration keys and markers and both apps' scripts taken out, must be the
// same. Solid's server runs on a spare port for the check.
//   node check.mjs
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { render } from "./plasma/server.mjs";

const here = dirname(fileURLToPath(import.meta.url));
export const PAGES = ["/", "/stories/30186326", "/users/lxm"];
const PORT = 3105 + Math.floor(Math.random() * 400);

export const body = (html) =>
  html
    .slice(html.indexOf("<body>"), html.indexOf("</body>") + 7)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, "")
    .replace(/ _hk=[^ >]*/g, "")
    .replace(/<!--(\$|\/|!\$|xs)-->/g, "");

if (process.argv[1] === fileURLToPath(import.meta.url)) {
const solid = spawn("node", ["server.js"], { cwd: join(here, "solid"), env: { ...process.env, PORT: String(PORT) }, stdio: "ignore" });
try {
  for (let i = 0; i < 100; i++) {
    try { await fetch(`http://127.0.0.1:${PORT}/users/lxm`); break; } catch { await new Promise((r) => setTimeout(r, 50)); }
  }
  let bad = 0;
  for (const p of PAGES) {
    const s = body(await (await fetch(`http://127.0.0.1:${PORT}${p}`)).text());
    const r = render(p);
    const q = body(Buffer.concat(r.parts).toString("utf8"));
    if (s === q) { console.log(`${p}: same (${q.length} bytes of body)`); continue; }
    bad++;
    let i = 0;
    while (i < s.length && s[i] === q[i]) i++;
    console.log(`${p}: differs at ${i} of ${s.length}/${q.length}\n  solid:  ${JSON.stringify(s.slice(Math.max(0, i - 80), i + 120))}\n  plasma: ${JSON.stringify(q.slice(Math.max(0, i - 80), i + 120))}`);
  }
  process.exitCode = bad ? 1 : 0;
} finally {
  solid.kill();
}
}
