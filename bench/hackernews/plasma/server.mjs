// The hackernews example's server on Plasma: the same plumbing as Solid's
// server.js (static assets compressed once, pages streamed through a
// negotiated brotli q4 or gzip encoder, each part flushed), with the pages
// written in Wasm (server/server.blood) from the same fixtures.
//
//   PORT=3006 node server.mjs [server.wasm]
//
// `HN_LATENCY` (ms, default 0): how long the data takes to come, as the
// network would take it (Solid's server waits the same, in its data source).
// With it, a page is streamed: its shell with the view's fallback at once,
// and the view with its data when the data comes. `HN_STREAM=swap` streams
// the view out of order, as Solid does, instead of in place
// (web/stream.blood).
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { brotliCompressSync, createBrotliCompress, createGzip, constants } from "node:zlib";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(here, "..", "..", "..");
const PORT = process.env.PORT || 3006;
const main = process.argv[1] === fileURLToPath(import.meta.url);
const wasmPath = (main && process.argv[2]) || process.env.HN_SERVER_WASM || path.join(repo, "bench", "out", "hn_server.wasm");

// ----- the Wasm side ---------------------------------------------------------------

let x;
let parts = null;
const { instance } = await WebAssembly.instantiate(readFileSync(wasmPath), {
  env: {
    // A part of the page, in Wasm memory: copied out at once, since the
    // next part reuses the buffer.
    hn_emit: (at, len) => parts.push(Buffer.from(new Uint8Array(x.memory.buffer, at >>> 0, len >>> 0))),
  },
});
x = instance.exports;
x.__wasm_call_ctors?.();
const handle = x.hn_setup();

// Pass bytes into Wasm: scratch from its allocator, freed after the call.
function withBytes(bytes, f) {
  const at = x.blood_alloc(bytes.length || 1, 16) >>> 0;
  if (!at) throw new Error("blood_alloc failed");
  new Uint8Array(x.memory.buffer, at, bytes.length).set(bytes);
  try {
    return f(at, bytes.length);
  } finally {
    x.blood_free(at, bytes.length || 1);
  }
}
const fixtures = path.join(here, "..", "fixtures");
["news-1.json", "story-30186326.json", "user-lxm.json"].forEach((name, which) => {
  if (!withBytes(readFileSync(path.join(fixtures, name)), (at, len) => x.hn_load(handle, which, at, len))) throw new Error(`${name} did not decode`);
});
const enc = new TextEncoder();
/** The page for `url`: its status and its parts, in order. `pending`: its
 * data has not come, so the view's place has its fallback (see `fill`):
 * "place" to stream the view in place, "swap" out of order. */
export function render(url, pending = "") {
  parts = [];
  const status = withBytes(enc.encode(url), (at, len) => x.hn_render(handle, at, len, MODES[pending]));
  const out = parts;
  parts = null;
  return { status, parts: out };
}

/** The rest of a page `render` sent pending: the view, its data, and what
 * puts it in the fallback's place. */
export function fill(url, pending) {
  parts = [];
  withBytes(enc.encode(url), (at, len) => x.hn_fill(handle, at, len, MODES[pending]));
  const out = parts;
  parts = null;
  return out;
}
const MODES = { "": 0, place: 1, swap: 2 };
const LATENCY = Number(process.env.HN_LATENCY || 0);
const STREAM = LATENCY > 0 ? (process.env.HN_STREAM === "swap" ? "swap" : "place") : "";
const later = (f) => (LATENCY ? setTimeout(f, LATENCY) : f());

// ----- HTTP ---------------------------------------------------------------------------

const MIME = { ".js": "application/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".wasm": "application/wasm" };
const assets = {
  "/assets/app.css": path.join(here, "..", "solid", "src", "app.css"),
  "/assets/client.js": path.join(repo, "bench", "out", "hn_client.js"),
  "/assets/client.wasm": path.join(repo, "bench", "out", "hn_client.wasm"),
};

function encoder(req, res) {
  const accepts = req.headers["accept-encoding"] || "";
  let stream;
  if (/\bbr\b/.test(accepts)) {
    res.setHeader("Content-Encoding", "br");
    stream = createBrotliCompress({ params: { [constants.BROTLI_PARAM_QUALITY]: 4 } });
  } else if (/\bgzip\b/.test(accepts)) {
    res.setHeader("Content-Encoding", "gzip");
    stream = createGzip();
  } else return null;
  stream.pipe(res);
  return stream;
}

// The data the client navigates with, as the API serves it (the
// fixtures' bytes, as fetched); a path without one answers 404.
const api = {
  "/api/news?page=1": readFileSync(path.join(fixtures, "news-1.json")),
  "/api/item/30186326": readFileSync(path.join(fixtures, "story-30186326.json")),
  "/api/user/lxm": readFileSync(path.join(fixtures, "user-lxm.json")),
};

const staticBrotli = new Map();
if (main) {
  createServer((req, res) => {
    const url = req.url || "/";
    const file = url.split("?")[0];
    const asset = assets[file];
    if (asset && existsSync(asset)) {
      const content = readFileSync(asset);
      const headers = { "Content-Type": MIME[path.extname(file)] ?? "application/octet-stream", "Cache-Control": "public, max-age=3600" };
      if (/\bbr\b/.test(req.headers["accept-encoding"] || "")) {
        let compressed = staticBrotli.get(file);
        if (!compressed) {
          compressed = brotliCompressSync(content, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } });
          staticBrotli.set(file, compressed);
        }
        res.writeHead(200, { ...headers, "Content-Encoding": "br" });
        return res.end(compressed);
      }
      res.writeHead(200, headers);
      return res.end(content);
    }
    if (url.startsWith("/api/")) {
      later(() => {
        const data = api[url];
        res.statusCode = data ? 200 : 404;
        res.setHeader("Content-Type", "application/json");
        const out = encoder(req, res) ?? res;
        out.end(data ?? '{"error":"no fixture"}');
      });
      return;
    }
    try {
      const { status, parts } = render(url, STREAM);
      res.statusCode = status;
      res.setHeader("Content-Type", "text/html");
      const out = encoder(req, res) ?? res;
      const send = (ps) => {
        for (const p of ps) {
          out.write(p);
          if (out !== res) out.flush();
        }
      };
      send(parts);
      // A route with data was sent pending: its view follows when the data comes.
      if (STREAM && status === 200) {
        later(() => {
          send(fill(url, STREAM));
          out.end();
        });
      } else out.end();
    } catch (e) {
      console.error(e);
      res.statusCode = 500;
      res.end(e.message);
    }
  }).listen(PORT, () => console.log(`HackerNews on Plasma on http://localhost:${PORT}`));
}
