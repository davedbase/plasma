// Solid 2's optimistic memo when what it derives from changes beneath a
// guess. A signal count (start 0) and createOptimistic(() => count()),
// read per the shape's letters, in order: r a render effect over it, u a
// user effect over it, m a memo over it (its value) and a render effect
// over that. Render effect k (0, 1, ...) applies 1000 * (k + 1) + v, the
// user effect 9000 + v (plasma/optimistic_tests.blood). Steps,
// space-separated:
//   g<v>  an action guesses v, then waits
//   c<v>  count = v outside any action
//   d     the oldest waiting action ends
// Rows: `shape steps : applies / ...`, after the first flush and each step.
const S = await import(new URL("../js/node_modules/@solidjs/signals/dist/prod/index.js", import.meta.url));
const { createRoot, createSignal, createMemo, createOptimistic, flush, createRenderEffect, createEffect, action } = S;
const tick = () => new Promise((r) => setTimeout(r, 0));
export async function run(shape, steps) {
  const applied = [];
  const [count, setCount] = createSignal(0);
  let setOpt;
  createRoot(() => {
    const [opt, so] = createOptimistic(() => count());
    setOpt = so;
    let k = 0;
    const render = (src) => { const n = ++k; createRenderEffect(() => src(), (v) => { applied.push(1000 * n + v); }); };
    for (const ch of shape) {
      if (ch === "r") render(opt);
      else if (ch === "m") render(createMemo(() => opt()));
      else createEffect(() => opt(), (v) => { applied.push(9000 + v); });
    }
  });
  const waits = [];
  const out = [];
  const settle = async () => { flush(); for (let k = 0; k < 3; k++) { await tick(); flush(); } out.push(applied.splice(0).join(" ")); };
  await settle();
  for (const st of steps.split(" ")) {
    if (st[0] === "g") { const v = Number(st.slice(1)); action(function* () { setOpt(v); yield new Promise((r) => waits.push(r)); })(); }
    else if (st[0] === "c") setCount(Number(st.slice(1)));
    else if (st === "d") waits.shift()();
    await settle();
  }
  return out.join(" / ");
}
const steps = ["g101 d", "g101 c5 d", "g101 c101 d", "g101 c5 c101 d", "g101 c5 c0 d", "g101 c5 c6 d", "g101 g102 c5 d d", "g101 c5 g102 d d", "g101 c5 d g102 c7 d", "g101 c5 c5 d"];
const programs = [];
for (const sh of ["rru", "r", "rr", "rm"]) for (const st of steps) programs.push([sh, st]);
if (import.meta.url === `file://${process.argv[1]}`) {
  for (const [sh, st] of programs) console.log(`${sh} ${st} : ${await run(sh, st)}`);
}
