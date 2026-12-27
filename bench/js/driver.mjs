// Runs every workload Plasma exports on @solidjs/signals and on Plasma (Wasm)
// in separate Node processes, checks that both computed the same checksum
// after the same number of operations, and prints time per operation and the
// ratio.
//   node driver.mjs <wasm-path> [filter]
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { workloads } from "./workloads.mjs";

const wasm = process.argv[2] || "../out/plasma_bench.wasm";
const filter = process.argv[3] ?? "";
const node = process.execPath;
const runOne = (impl, i, extra = []) =>
  JSON.parse(execFileSync(node, ["run.mjs", impl, String(i), wasm, ...extra], { encoding: "utf8" }).trim());

const { instance } = await WebAssembly.instantiate(readFileSync(wasm), {});
const count = instance.exports.bench_count();

const rows = [];
for (let i = 0; i < count; i++) {
  const name = workloads[i][0];
  if (!name.includes(filter)) continue;
  // Workloads Plasma does not have yet.
  if (instance.exports.bench_has && !instance.exports.bench_has(i)) continue;
  const vs = runOne("solid", i, ["verify"]).checksum;
  const vp = runOne("plasma", i, ["verify"]).checksum;
  // Alternate which runtime goes first to spread thermal and frequency drift.
  const pair = i % 2 === 0 ? ["solid", "plasma"] : ["plasma", "solid"];
  const res = Object.fromEntries(pair.map(impl => [impl, runOne(impl, i)]));
  const ratio = res.plasma.ns_per_op / res.solid.ns_per_op;
  rows.push({ name, solid_ns: res.solid.ns_per_op, plasma_ns: res.plasma.ns_per_op, ratio, checksum_ok: vs === vp, vs, vp });
  const fmt = n => (n >= 1e6 ? (n / 1e6).toFixed(2) + " ms" : (n / 1e3).toFixed(1) + " µs");
  console.log(
    `${name.padEnd(34)} solid ${fmt(res.solid.ns_per_op).padStart(10)}  plasma ${fmt(res.plasma.ns_per_op).padStart(10)}  ${ratio.toFixed(2)}×${vs === vp ? "" : `  CHECKSUM MISMATCH ${vs} vs ${vp}`}`
  );
}
mkdirSync("results", { recursive: true });
writeFileSync(`results/run-${Date.now()}.json`, JSON.stringify({ node: process.version, rows }, null, 1));
const geo = Math.exp(rows.reduce((a, r) => a + Math.log(r.ratio), 0) / rows.length);
console.log(`geometric mean plasma/solid: ${geo.toFixed(2)}×`);
