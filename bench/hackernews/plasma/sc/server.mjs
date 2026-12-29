// The server-components twin's server on Plasma (Solid's examples/hackernews
// has the same, server.js): static assets compressed once, the page for a
// route, and the route's server function called again at `/_frame/<path>`,
// answering the screen's markup (`text/html`, its call in `x-plasma-fid`
// and `x-plasma-fa`, `public, max-age=60` as Solid's answers), each through
// a negotiated brotli q4 or gzip encoder. The markup is written in Wasm
// (server/server.blood) from the same fixtures as the SPA twin's.
//
//   PORT=3007 node server.mjs [server.wasm]
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { brotliCompressSync, createBrotliCompress, createGzip, constants } from "node:zlib";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(here, "..", "..", "..", "..");
const PORT = process.env.PORT || 3007;
const main = process.argv[1] === fileURLToPath(import.meta.url);
const wasmPath = (main && process.argv[2]) || process.env.HN_SC_SERVER_WASM || path.join(repo, "bench", "out", "hn_sc_server.wasm");

// ----- the Wasm side ---------------------------------------------------------------

let x;
let parts = null;
const { instance } = await WebAssembly.instantiate(readFileSync(wasmPath), {
  env: {
    // A part of the answer, in Wasm memory: copied out at once.
    hn_emit: (at, len) => parts.push(Buffer.from(new Uint8Array(x.memory.buffer, at >>> 0, len >>> 0))),
  },
});
x = instance.exports;
x.__wasm_call_ctors?.();
const handle = x.hn_sc_setup();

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
const fixtures = path.join(here, "..", "..", "fixtures");
["news-1.json", "story-30186326.json", "user-lxm.json"].forEach((name, which) => {
  if (!withBytes(readFileSync(path.join(fixtures, name)), (at, len) => x.hn_sc_load(handle, which, at, len))) throw new Error(`${name} did not decode`);
});
const enc = new TextEncoder();

/** The page for `url`: its status and its bytes. */
export function render(url) {
  parts = [];
  const status = withBytes(enc.encode(url), (at, len) => x.hn_sc_render(handle, at, len));
  const out = parts;
  parts = null;
  return { status, body: out[0] };
}

/** The route's server function for `url`, called again: its status, its
 * call (`fid`, `fa`) and its markup. */
export function frame(url) {
  parts = [];
  const status = withBytes(enc.encode(url), (at, len) => x.hn_sc_frame(handle, at, len));
  const [fid, fa, body] = parts;
  parts = null;
  return { status, fid: fid.toString("latin1"), fa: fa.toString("utf8"), body };
}

// ----- HTTP ---------------------------------------------------------------------------

const MIME = { ".js": "application/javascript", ".css": "text/css" };
const assets = {
  "/assets/app.css": path.join(here, "..", "..", "solid-sc", "src", "app.css"),
  "/assets/client.js": path.join(repo, "bench", "out", "hn_sc_client.js"),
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
    try {
      if (url.startsWith("/_frame/")) {
        const { status, fid, fa, body } = frame(url.slice(7));
        res.statusCode = status;
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.setHeader("Cache-Control", "public, max-age=60");
        res.setHeader("x-plasma-fid", fid);
        res.setHeader("x-plasma-fa", encodeURIComponent(fa));
        (encoder(req, res) ?? res).end(body);
        return;
      }
      const { status, body } = render(url);
      res.statusCode = status;
      res.setHeader("Content-Type", "text/html");
      (encoder(req, res) ?? res).end(body);
    } catch (e) {
      console.error(e);
      res.statusCode = 500;
      res.end(e.message);
    }
  }).listen(PORT, () => console.log(`HackerNews (server components) on Plasma on http://localhost:${PORT}`));
}
