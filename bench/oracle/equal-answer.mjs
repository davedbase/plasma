// Solid 2: an async memo answering the value it had re-runs nothing, after
// its source changes (to a value it maps the same) and after a refresh.
const S = await import(new URL("../js/node_modules/@solidjs/signals/dist/prod/index.js", import.meta.url));
const { createRoot, createSignal, createMemo, flush, createRenderEffect, refresh } = S;
const tick = () => new Promise((r) => setTimeout(r, 0));
const log = [];
const [p, setP] = createSignal(1);
const asks = [];
let d;
createRoot(() => {
  d = createMemo(() => { const v = p() % 2; log.push("ask" + v); return new Promise((ok) => asks.push(() => ok(v))); });
  createRenderEffect(() => { const v = d(); log.push("run:" + v); return v; }, (v) => log.push("d" + v));
});
const settle = async (n) => { flush(); for (let k = 0; k < 3; k++) { await tick(); flush(); } console.log(n, ":", log.splice(0).join(" ")); };
await settle("mount");
asks.pop()(); await settle("answer");
setP(3); await settle("p=3 (same parity)");
asks.pop()(); await settle("answer same");
refresh(d); await settle("refresh");
asks.pop()(); await settle("answer same");
