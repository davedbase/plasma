// Runs one workload on one runtime and prints a JSON result line.
//   node run.mjs <solid|plasma> <workload-index> <wasm-path> [verify]
// The driver starts a fresh process per (workload, runtime), so one side's GC
// or JIT state never leaks into the other's numbers.
import { readFileSync } from "node:fs";
import { workloads } from "./workloads.mjs";

const WARMUP_MS = 300;
const SAMPLE_MS = 60;
const SAMPLES = 15;

const [impl, indexArg, wasmPath] = process.argv.slice(2);
const index = Number(indexArg);
const [name, make] = workloads[index];

let run, checksum;
if (impl === "solid") {
  const w = make();
  if (w.prime) await w.prime();
  run = w.async
    ? async n => {
        for (let i = 0; i < n; i++) await w.run();
      }
    : n => {
        for (let i = 0; i < n; i++) w.run();
      };
  checksum = () => w.checksum();
} else {
  const { instance } = await WebAssembly.instantiate(readFileSync(wasmPath), {});
  const x = instance.exports;
  if (x.__wasm_call_ctors) x.__wasm_call_ctors();
  if (index >= x.bench_count() || (x.bench_has && !x.bench_has(index))) throw new Error(`Plasma has no workload ${index}`);
  // A handle to the workload's state, which Plasma keeps between calls.
  const handle = x.bench_setup(index);
  // The loop runs inside Wasm: one call per batch, as app code runs there.
  run = n => x.bench_run(handle, n);
  checksum = () => x.bench_checksum(handle);
}

if (process.argv[5] === "verify") {
  await run(3);
  console.log(JSON.stringify({ name, impl, checksum: checksum() }));
  process.exit(0);
}

const now = () => performance.now();
let ops = 0;
const start = now();
while (now() - start < WARMUP_MS) {
  await run(1);
  ops++;
}
const perOp = WARMUP_MS / Math.max(ops, 1);
const batch = Math.max(1, Math.ceil(SAMPLE_MS / perOp));
const samples = [];
for (let s = 0; s < SAMPLES; s++) {
  const t = now();
  await run(batch);
  samples.push(((now() - t) * 1e6) / batch);
}
samples.sort((a, b) => a - b);
console.log(
  JSON.stringify({ name, impl, ns_per_op: samples[SAMPLES >> 1], min: samples[0], checksum: checksum() })
);
