// The site in Node: the page from the server module, the rest from
// public/. Build first (node build.mjs, or npm start).
//   node server.mjs [--port 8787]
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { extname, join, normalize, sep, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createSite } from "./app.js";

const here = dirname(fileURLToPath(import.meta.url));
const pub = join(here, "public");
const flag = process.argv.indexOf("--port");
const port = Number(flag > 0 ? process.argv[flag + 1] : process.env.PORT ?? 8787);

const module = await WebAssembly.compile(readFileSync(join(here, "dist", "site_server.wasm")));
const site = createSite(module, JSON.parse(readFileSync(join(here, "dist", "facts.json"), "utf8")));
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8" };

createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname.startsWith("/assets/")) {
    const file = normalize(join(pub, decodeURIComponent(url.pathname)));
    let body;
    try {
      if (!file.startsWith(pub + sep)) throw new Error("outside");
      body = readFileSync(file);
    } catch {
      res.writeHead(404, { "content-type": "text/plain" }).end("Not found");
      return;
    }
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-cache" });
    res.end(req.method === "HEAD" ? undefined : body);
    return;
  }
  const r = site.fetch(new Request(url, { method: req.method }));
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(Buffer.from(await r.arrayBuffer()));
}).listen(port, "127.0.0.1", () => console.log(`plasma site: http://localhost:${port}/`));
