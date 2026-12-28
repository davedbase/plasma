// Solid 2's actions that start async: what each step applies. A signal c
// (start 1), an async memo d over c ("d<c>"), an optimistic memo o over c
// (createOptimistic(() => c())), render effects over d ("d"), o ("o"), and
// in "all" c ("c"). "chain": a memo m = o + "!" and a render effect over it
// ("m") in place of the one over o; "user": a user effect over o ("u")
// beside the render effects; "gate": a signal s (start 1) and a render
// effect over d + ":" + s ("x"), the actions writing s = 50 + m in place of
// c, so the action's write has a reader that first reads d. Steps:
//   w  an action: o = 100 + n, wait for its promise, then c = n
//   v  an action: wait for its promise, then c = n (no guess)
//   W  as w, and after c = n it waits again (a second d ends it)
//   R  as w, but when it goes on it refreshes d (d asks again over the same
//      c) in place of writing c
//   f  refresh d outside any action
//   d  the oldest waiting action's promise resolves
//   a  answer d's newest question (dropping older ones)
//   t  c = 200 + n outside any action
//   s  (gate) s = 50 + n outside any action
//   e  as d, and in the same tick c = 300 + n outside any action
// n counts steps. Rows: `steps : applies / ...` (FLUSHES=1: `|` between
// the flushes of a step).
const S = await import(new URL("../js/node_modules/@solidjs/signals/dist/prod/index.js", import.meta.url));
const { createRoot, createSignal, createMemo, createOptimistic, flush, createRenderEffect, createEffect, action, refresh } = S;
const tick = () => new Promise((r) => setTimeout(r, 0));
export async function run(variant, steps) {
  const log = [];
  const fx = (f, tag) => createRenderEffect(f, (v) => { log.push(tag + v); });
  const [c, setC] = createSignal(1);
  const [s, setS] = createSignal(1);
  const asks = [];
  let setO, d;
  createRoot(() => {
    d = createMemo(() => { const v = c(); return new Promise((ok) => asks.push(() => ok(v))); });
    const [o, so] = createOptimistic(() => c());
    setO = so;
    fx(() => d(), "d");
    if (variant === "chain") { const m = createMemo(() => o() + "!"); fx(() => m(), "m"); }
    else fx(() => o(), "o");
    if (variant === "all" || variant === "user") fx(() => c(), "c");
    if (variant === "user") createEffect(() => o(), (v) => { log.push("u" + v); });
    if (variant === "gate") fx(() => d() + ":" + s(), "x");
  });
  const waits = [];
  const out = [];
  const settle = async () => {
    const parts = [log.splice(0).join(" ")];
    for (let k = 0; k < 3; k++) { await tick(); flush(); parts.push(log.splice(0).join(" ")); }
    out.push(process.env.FLUSHES ? parts.join("|") : parts.filter(Boolean).join(" "));
  };
  flush(); await settle();
  { const f = asks.pop(); asks.length = 0; f && f(); }
  await settle();
  let n = 0;
  for (const ch of steps) {
    n++;
    const m = n;
    if (ch === "w" || ch === "v" || ch === "W" || ch === "R") {
      const act = action(function* () {
        if (ch !== "v") setO(100 + m);
        yield new Promise((r) => waits.push(r));
        if (ch === "R") { refresh(d); return; }
        if (variant === "gate") setS(50 + m); else setC(m + 1);
        if (ch === "W") yield new Promise((r) => waits.push(r));
      });
      act();
      flush();
    } else if (ch === "d") { const r = waits.shift(); r && r(); }
    else if (ch === "e") { const r = waits.shift(); r && r(); await Promise.resolve(); setC(300 + m); }
    else if (ch === "a") { const f = asks.pop(); asks.length = 0; f && f(); }
    else if (ch === "t") { setC(200 + m); flush(); }
    else if (ch === "f") { refresh(d); flush(); }
    else if (ch === "s") { setS(50 + m); flush(); }
    await settle();
  }
  return out.join(" / ");
}
const programs = [["some", "wda"], ["all", "wda"], ["all", "vda"], ["all", "wdta"], ["all", "wtda"], ["all", "wwddaa"], ["all", "wdwda"], ["all", "wdad"], ["all", "Wdad"], ["all", "Wdda"], ["all", "Wdtad"], ["all", "Wwdadd"], ["chain", "wda"], ["chain", "wdwda"], ["chain", "Wdad"], ["user", "wda"], ["user", "wdwda"], ["user", "Wdad"], ["all", "Rda"], ["all", "f"], ["all", "fa"], ["all", "Rdfa"], ["all", "wfda"],
  ["gate", "wda"], ["gate", "twda"], ["gate", "wtda"], ["gate", "twad"], ["gate", "wtad"], ["gate", "tWdad"], ["gate", "tsa"], ["gate", "tvda"], ["gate", "tvad"], ["gate", "wea"], ["gate", "vea"], ["all", "vea"], ["gate", "wae"]];
if (import.meta.url === `file://${process.argv[1]}`) {
  for (const [v, st] of programs) console.log(`${v} ${st} : ${await run(v, st)}`);
}
