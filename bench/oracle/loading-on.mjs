// Solid's <Loading on> on small programs. Spec: boundary = letter "=" key
// ("p" page, "o" other, "s" none) ["@" what its on reads] ["[" kids "]"].
// Steps: P page+1, O other+1, B both at once, a letter answers its latest ask.
const S = await import(new URL("../js/node_modules/@solidjs/signals/dist/prod/index.js", import.meta.url));
const { createRoot, createMemo, createSignal, createLoadingBoundary, flush, createRenderEffect } = S;
const tick = () => new Promise((r) => setTimeout(r, 0));
const show = (x) => (typeof x === "function" ? show(x()) : x == null ? "" : String(x));
function parse(s) {
  let i = 0;
  const list = () => { const out = []; while (i < s.length && s[i] !== "]") { if (s[i] === ",") { i++; continue; } out.push(item()); } return out; };
  const item = () => {
    const n = { name: s[i] }; i += 2; n.key = s[i++]; n.on = "";
    if (s[i] === "@") { i++; while (/[po]/.test(s[i])) n.on += s[i++]; }
    n.kids = []; if (s[i] === "[") { i++; n.kids = list(); i++; }
    return n;
  };
  return list();
}
export async function run(spec, steps) {
  const [page, setPage] = createSignal(1), [other, setOther] = createSignal(1);
  const sig = { p: page, o: other };
  const asks = {}; let out;
  const build = (n) => {
    const data = createMemo(() => { const v = n.name.toUpperCase() + (n.key === "s" ? "" : sig[n.key]()); return new Promise((ok) => (asks[n.name] = () => ok(v))); });
    const opts = n.on ? { on: () => [...n.on].map((c) => sig[c]()) } : undefined;
    const b = createLoadingBoundary(() => { const kids = n.kids.map(build); return () => n.name + "(" + data() + kids.map(show).join("") + ")"; }, () => "~" + n.name, opts);
    return b;
  };
  const log = [];
  createRoot(() => { const top = parse(spec).map(build); createRenderEffect(() => top.map(show).join(" | "), (v) => { log.push(v); }); });
  const states = [];
  const settle = async () => { for (let k = 0; k < 3; k++) { await tick(); flush(); } states.push(log.at(-1)); };
  flush(); await settle();
  for (const c of steps) {
    if (c === "P") setPage((x) => x + 1);
    else if (c === "O") setOther((x) => x + 1);
    else if (c === "B") { setPage((x) => x + 1); setOther((x) => x + 1); }
    else { const a = asks[c]; delete asks[c]; a && a(); }
    await settle();
  }
  return states.join(" / ");
}
const cases = [
  ["a=p", "aPaOPOa"], ["a=p@p", "aPaOPOa"], ["a=p@o", "aPaOaPOa"], ["a=p@po", "aPaOPOaBa"],
  ["a=s@o", "aOO"], ["a=o@p", "aPOaPO a"],
  ["a=p@p[b=p]", "abPabPba"], ["a=p@p[b=o]", "abPaObOPba"], ["a=s@o[b=o]", "abObOab"],
  ["a=s[b=p@p]", "abPbPa"], ["a=p@p[b=p@p]", "abPbaPab"], ["a=s@p,b=p", "abPbPOb"], ["a=s@o[b=p]", "abPObPOb"],
];
if (process.argv[1].endsWith("loading-on.mjs")) for (const [spec, steps] of cases) console.log(spec, steps.replace(/ /g, ""), ":", await run(spec, steps.replace(/ /g, "")));
