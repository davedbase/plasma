// Solid 2's isPending and latest over a held update: what each step
// applies. An async memo d over a signal p ("d<p>"), a signal x apart from
// it, and in "derived" a memo m over p ("m<p>"). Variants:
//   stale     render effects over d, and over isPending(d)
//   together  one render effect over [d, isPending(d)]
//   memo      a memo s = isPending(d) and a render effect over it ("s:"),
//             a render effect over d
//   latest    render effects over d and p, over latest(p), and over
//             isPending(p)
//   latestd   render effects over d, and over latest(d)
//   sync      render effects over d, and over x and isPending(x)
//   derived   render effects over d and m, over isPending(m), over latest(m)
//   chain     a memo c over d ("<d>!"), render effects over c, and over
//             isPending(c) and latest(c)
//   user      a render effect over d, a user effect over isPending(d)
//   beside    a render effect over [d, isPending(d)], one over p
//   made      a render effect over d; once a signal on is set (step s, with
//             p + 1), a render effect that makes a memo m over p and render
//             effects over isPending(m) and latest(m) ("made2": and one
//             over p)
// Steps: p (p + 1), x (x + 1), a (answer d's newest ask, dropping the
// older), o (answer d's oldest ask), s (p + 1 and on, at once). Rows: `variant steps : applies / ...`.
const S = await import(new URL("../js/node_modules/@solidjs/signals/dist/prod/index.js", import.meta.url));
const { createRoot, createMemo, createSignal, flush, createRenderEffect, createEffect, isPending, latest } = S;
const tick = () => new Promise((r) => setTimeout(r, 0));
export async function run(variant, steps) {
  const [p, setP] = createSignal(1), [x, setX] = createSignal(1), [on, setOn] = createSignal(false);
  const asks = [];
  const log = [];
  const fx = (f, tag = "") => createRenderEffect(f, (v) => { log.push(tag + v); });
  createRoot(() => {
    const d = createMemo(() => { const v = p(); return new Promise((ok) => asks.push(() => ok("d" + v))); });
    if (variant === "stale") { fx(() => d()); fx(() => isPending(d), "pd:"); }
    else if (variant === "together") fx(() => [d(), isPending(d)].join(","));
    else if (variant === "memo") { const s = createMemo(() => isPending(d)); fx(() => d()); fx(() => s(), "s:"); }
    else if (variant === "latest") { fx(() => d() + " p" + p()); fx(() => latest(p), "lp:"); fx(() => isPending(p), "pp:"); }
    else if (variant === "latestd") { fx(() => d()); fx(() => latest(d), "ld:"); }
    else if (variant === "sync") { fx(() => d()); fx(() => "x" + x() + " " + isPending(x)); }
    else if (variant === "chain") { const c = createMemo(() => d() + "!"); fx(() => c()); fx(() => isPending(c) + " " + latest(c), "pc:"); }
    else if (variant === "user") { fx(() => d()); createEffect(() => isPending(d), (v) => { log.push("u:" + v); }); }
    else if (variant === "beside") { fx(() => [d(), isPending(d)].join(",")); fx(() => p(), "p"); }
    else if (variant === "made" || variant === "made2") {
      fx(() => d());
      createRenderEffect(() => {
        if (on()) { const m = createMemo(() => "m" + p()); fx(() => isPending(m), "pm:"); fx(() => latest(m), "lm:"); if (variant === "made2") fx(() => p(), "p"); }
        return on();
      }, () => {});
    }
    else if (variant === "derived") { const m = createMemo(() => "m" + p()); fx(() => d() + " " + m()); fx(() => isPending(m), "pm:"); fx(() => latest(m), "lm:"); }
  });
  const out = [];
  const settle = async () => { for (let k = 0; k < 3; k++) { await tick(); flush(); } out.push(log.splice(0).join(" ")); };
  flush(); await settle();
  for (const c of steps) {
    if (c === "p") setP((v) => v + 1);
    else if (c === "x") setX((v) => v + 1);
    else if (c === "s") { setP((v) => v + 1); setOn(true); }
    else if (c === "a") { const f = asks.pop(); asks.length = 0; f && f(); }
    else if (c === "o") { const f = asks.shift(); f && f(); }
    await settle();
  }
  return out.join(" / ");
}
const rows = [["stale", "apaxppaa"], ["together", "apaxppaa"], ["memo", "apaxppaa"], ["latest", "apappa"], ["latestd", "apapoa"], ["sync", "axpxa"], ["derived", "apappa"], ["stale", "appoa"], ["chain", "apaxppa"], ["user", "apappa"], ["beside", "apaxpa"], ["made", "asapa"], ["made2", "asapa"]];
if (process.argv[1].endsWith("verdict.mjs")) for (const [v, s] of rows) console.log(`${v} ${s} : ${await run(v, [...s])}`);
