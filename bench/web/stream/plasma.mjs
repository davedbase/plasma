// Plasma's side of the streaming scenarios: plasma/app.blood's Wasm,
// started with a scenario's spec, told of each source's data as it comes.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const wasmPath = join(here, "..", "..", "out", "stream.wasm");
let x, sink = null;
const { instance } = await WebAssembly.instantiate(readFileSync(wasmPath), {
  env: { st_emit: (at, len) => sink(Buffer.from(new Uint8Array(x.memory.buffer, at >>> 0, len >>> 0)).toString("utf8")) },
});
x = instance.exports;
x.__wasm_call_ctors?.();
const enc = new TextEncoder();
function withBytes(bytes, f) {
  const at = x.blood_alloc(bytes.length || 1, 16) >>> 0;
  new Uint8Array(x.memory.buffer, at, bytes.length).set(bytes);
  try { return f(at, bytes.length); } finally { x.blood_free(at, bytes.length || 1); }
}

/** `spec`'s page, streamed to `write`; `end` once every source has come. */
export function start(spec, write, end, count) {
  sink = write;
  write(`<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>`);
  const page = withBytes(enc.encode(spec), (p, n) => x.st_start(p, n));
  let came = 0;
  return {
    resolve(name) {
      sink = write;
      withBytes(enc.encode(name), (p, n) => x.st_resolve(page, p, n));
      if (++came === count) { write("</body></html>"); end(); }
    },
  };
}
