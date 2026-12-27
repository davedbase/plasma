// Solid 2's effects under a boundary while its fallback shows: what each
// step applies. Under an error boundary: a user effect U and a render effect
// R over x, and a memo m that throws while y is odd; "inner" adds a user
// effect V over x and m, "outer" a user effect W over x outside the
// boundary, "after" a user effect Z over the boundary's reader outside it.
// "load" is a loading boundary instead, whose content waits for
// data d (answered by step a), with W outside it. The boundary's reader
// logs `[c<m>]` (`[c<d>]`) or `[fb]`. Steps: x (x + 1), y (y + 1), b (both
// at once), a (answer d). Rows: `variant steps : applies / applies`.
const S = await import(new URL("../js/node_modules/@solidjs/signals/dist/prod/index.js", import.meta.url));
const { createRoot, createMemo, createSignal, createErrorBoundary, createLoadingBoundary, flush, createRenderEffect, createEffect } = S;
const tick = () => new Promise((r) => setTimeout(r, 0));
const show = (x) => (typeof x === "function" ? show(x()) : x == null ? "" : String(x));
async function run(variant, steps) {
  const [x, setX] = createSignal(1), [y, setY] = createSignal(0);
  const log = [];
  let answer;
  createRoot(() => {
    const out = variant === "load" ? createLoadingBoundary(() => {
      createEffect(() => x(), (v) => { log.push("U" + v); });
      createRenderEffect(() => x(), (v) => { log.push("R" + v); });
      const d = createMemo(() => new Promise((ok) => (answer = () => ok("D"))));
      return () => "c" + d();
    }, () => "fb") : createErrorBoundary(() => {
      createEffect(() => x(), (v) => { log.push("U" + v); });
      createRenderEffect(() => x(), (v) => { log.push("R" + v); });
      const m = createMemo(() => { if (y() % 2) throw new Error("e"); return y(); });
      if (variant === "inner") createEffect(() => x() + "," + m(), (v) => { log.push("V" + v); });
      return () => "c" + m();
    }, () => "fb");
    if (variant === "after") createEffect(() => show(out), (v) => { log.push("Z" + v); });
    if (variant === "outer" || variant === "load") createEffect(() => x(), (v) => { log.push("W" + v); });
    createRenderEffect(() => show(out), (v) => { log.push("[" + v + "]"); });
  });
  const out = [];
  const settle = async () => { for (let k = 0; k < 3; k++) { await tick(); flush(); } out.push(log.splice(0).join(" ")); };
  flush(); await settle();
  for (const c of steps) {
    if (c === "x") setX((v) => v + 1);
    else if (c === "y") setY((v) => v + 1);
    else if (c === "b") { setX((v) => v + 1); setY((v) => v + 1); }
    else if (c === "a") answer();
    await settle();
  }
  return out.join(" / ");
}
const rows = [["plain", "xyxxyxyxxy"], ["inner", "xyxxyxyxxy"], ["outer", "xyxxyxyxxy"], ["after", "xyxxyxyxxy"], ["load", "xxaxx"], ["plain", "xyxbbyy"]];
for (const [v, steps] of rows) console.log(`${v} ${steps} : ${await run(v, [...steps])}`);
