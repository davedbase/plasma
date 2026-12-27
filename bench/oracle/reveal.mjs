// Solid 2's client <Reveal> over loading boundaries: for each spec and each
// order of its data, what the root shows after the first flush and after
// each piece. `~a` is a's fallback, `a(...)` its content.
import { parse, leaves, orders } from "../web/stream/scenarios.mjs";
const S = await import(new URL("../js/node_modules/@solidjs/signals/dist/prod/index.js", import.meta.url));
const { createRoot, createMemo, createLoadingBoundary, createRevealOrder, flush, createRenderEffect } = S;
const tick = () => new Promise((r) => setTimeout(r, 0));
const show = (x) => (typeof x === "function" ? show(x()) : Array.isArray(x) ? x.map(show).join("") : x == null ? "" : String(x));
async function run(spec, order) {
  const waits = new Map();
  const source = (name) => {
    let w = waits.get(name);
    if (!w) { let ok; w = { p: new Promise((r) => (ok = r)) }; w.ok = ok; waits.set(name, w); }
    return w.p;
  };
  const build = (n) => {
    if (n.leaf) return createLoadingBoundary(() => {
      const v = createMemo(() => source(n.leaf));
      const kids = n.children.map(build);
      return () => n.leaf + "(" + v() + kids.map(show).join("") + ")";
    }, () => "~" + n.leaf);
    const ord = { S: "sequential", SC: "sequential", T: "together", N: "natural" }[n.group];
    return createRevealOrder(() => { const kids = n.children.map(build); return () => kids.map(show).join(" "); }, { order: () => ord, collapsed: () => n.group === "SC" });
  };
  const log = [];
  createRoot(() => {
    const top = parse(spec).map(build);
    createRenderEffect(() => top.map(show).join(" | "), (v) => { log.push(v); });
  });
  flush(); await tick(); flush();
  const states = [log.at(-1)];
  for (const c of order) {
    source(c);
    waits.get(c).ok(c.toUpperCase());
    await tick(); flush(); await tick(); flush();
    states.push(log.at(-1));
  }
  return states;
}
const specs = process.argv.slice(2);
for (const spec of specs) for (const o of orders(leaves(spec))) console.log(`${spec} ${o.join("")}: ${(await run(spec, o)).join(" / ")}`);
