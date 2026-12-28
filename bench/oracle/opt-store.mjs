// Solid 2's createOptimisticStore under actions: what each step applies.
// Variants:
//   plain     createOptimisticStore({ a: 1, b: 1 }); render effects over s.a
//             ("a") and s.b ("b")
//   derived   createOptimisticStore(draft => { draft.a = src() }, { a: 0 }),
//             render effect over s.a ("a"); src starts at 1
//   list      createOptimisticStore({ list: [{ id: 1, v: 1 }] }), render
//             effects over list.length ("n") and the v's joined ("v")
//   dlist     createOptimisticStore(() => ({ list: ids().map(i => ({ id: i,
//             v: i })) })), ids a signal ([1] at first), effects as list
// Steps:
//   w  an action: guess (plain/derived: s.a = 100 + n; list: push { id:
//      100 + n, v: 100 + n }), then wait for its promise
//   W  as w, and once the wait is over it writes again before it ends
//      (plain: s.a = m, a guess too; derived: src = 10 + m; list:
//      s.list[0].v = m, a guess; dlist: ids gets 100 + m, the server's
//      row for the guess), m the step that made it
//   r  (lists) an action: guess the first row gone, then wait
//   d  the oldest waiting action's promise resolves
//   t  a write outside any action (plain: s.b = 200 + n; derived: src =
//      200 + n; list: s.list[0].v = 200 + n; dlist: ids gets 200 + n)
// n counts steps. Rows: `variant steps : applies / ...`.
const S = await import(new URL("../js/node_modules/@solidjs/signals/dist/prod/index.js", import.meta.url));
const { createRoot, createSignal, flush, createRenderEffect, createOptimisticStore, action } = S;
const tick = () => new Promise((r) => setTimeout(r, 0));
export async function run(variant, steps) {
  const log = [];
  const fx = (f, tag) => createRenderEffect(f, (v) => { log.push(tag + v); });
  const [src, setSrc] = createSignal(1);
  const [ids, setIds] = createSignal([1]);
  let s, set;
  createRoot(() => {
    if (variant === "plain") { [s, set] = createOptimisticStore({ a: 1, b: 1 }); fx(() => s.a, "a"); fx(() => s.b, "b"); }
    else if (variant === "derived") { [s, set] = createOptimisticStore((draft) => { draft.a = src(); }, { a: 0 }); fx(() => s.a, "a"); }
    else if (variant === "list") { [s, set] = createOptimisticStore({ list: [{ id: 1, v: 1 }] }); fx(() => s.list.length, "n"); fx(() => s.list.map((r) => r.v).join(","), "v"); }
    else if (variant === "dlist") { [s, set] = createOptimisticStore(() => ({ list: ids().map((i) => ({ id: i, v: i })) })); fx(() => s.list.length, "n"); fx(() => s.list.map((r) => r.v).join(","), "v"); }
  });
  const waits = [];
  const out = [];
  const settle = async () => {
    const parts = [log.splice(0).join(" ")];
    for (let k = 0; k < 3; k++) { await tick(); flush(); parts.push(log.splice(0).join(" ")); }
    out.push(process.env.FLUSHES ? parts.join("|") : parts.filter(Boolean).join(" "));
  };
  flush(); await settle();
  let n = 0;
  const guess = (n, c) => {
    if (c === "r") set((d) => { d.list.splice(0, 1); });
    else if (variant === "list" || variant === "dlist") set((d) => { d.list.push({ id: 100 + n, v: 100 + n }); });
    else set((d) => { d.a = 100 + n; });
  };
  const truth = (n) => {
    if (variant === "plain") set((d) => { d.a = n; });
    else if (variant === "derived") setSrc(10 + n);
    else if (variant === "dlist") setIds((v) => [...v, 100 + n]);
    else set((d) => { d.list[0].v = n; });
  };
  for (const c of steps) {
    n++;
    const m = n;
    if (c === "w" || c === "W" || c === "r") {
      const act = action(function* () {
        guess(m, c);
        yield new Promise((r) => waits.push(r));
        if (c === "W") truth(m);
      });
      act();
      flush();
    } else if (c === "d") { const r = waits.shift(); r && r(); }
    else if (c === "t") {
      if (variant === "plain") set((d) => { d.b = 200 + m; });
      else if (variant === "derived") setSrc(200 + m);
      else if (variant === "dlist") setIds((v) => [...v, 200 + m]);
      else set((d) => { d.list[0].v = 200 + m; });
      flush();
    }
    await settle();
  }
  return out.join(" / ");
}
const programs = [["plain", "wd"], ["plain", "Wd"], ["plain", "t"], ["plain", "wtd"], ["plain", "wwdd"], ["plain", "WWdd"], ["plain", "WWd"],
  ["derived", "wd"], ["derived", "Wd"], ["derived", "t"], ["derived", "wtd"], ["derived", "WWdd"],
  ["list", "wd"], ["list", "Wd"], ["list", "t"], ["list", "wtd"], ["list", "wwdd"], ["list", "rd"], ["list", "wrdd"],
  ["dlist", "wd"], ["dlist", "Wd"], ["dlist", "t"], ["dlist", "wtd"], ["dlist", "Wtd"], ["dlist", "rd"]];
if (import.meta.url === `file://${process.argv[1]}`) {
  for (const [v, st] of programs) console.log(`${v} ${st} : ${await run(v, st)}`);
}
