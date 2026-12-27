// Plasma's server rendering of the probe page, in Wasm in this V8: checks
// the page against Solid's (run solid.mjs first), then times it.
//   node plasma.mjs <wasm> [ms]   prints µs per render
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const [wasmPath, msArg] = process.argv.slice(2);
const { instance } = await WebAssembly.instantiate(readFileSync(wasmPath), {});
const x = instance.exports;
if (x.__wasm_call_ctors) x.__wasm_call_ctors();
const h = x.ssr_setup(1000);
const len = x.ssr_render(h, 1);
const bytes = new Uint8Array(len);
for (let i = 0; i < len; i++) bytes[i] = x.ssr_byte(h, i);
const html = new TextDecoder().decode(bytes);
const solid = readFileSync(join(here, "out", "solid.html"), "utf8");
if (html !== solid) {
  let i = 0;
  while (i < html.length && html[i] === solid[i]) i++;
  throw new Error(`page differs from Solid's at ${i}: ${JSON.stringify(html.slice(i, i + 60))} vs ${JSON.stringify(solid.slice(i, i + 60))}`);
}
const ms = Number(msArg ?? 3000);
for (let t = performance.now(); performance.now() - t < 500; ) x.ssr_render(h, 1);
const samples = [];
for (let s = 0; s < 15; s++) {
  let n = 0;
  const t = performance.now();
  while (performance.now() - t < ms / 15) { x.ssr_render(h, 1); n++; }
  samples.push(((performance.now() - t) * 1000) / n);
}
samples.sort((a, b) => a - b);
console.log(JSON.stringify({ impl: "plasma", us: samples[7], bytes: len, same_as_solid: true }));
