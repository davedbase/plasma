// The streaming scenarios, for check.mjs: each a page of loading
// boundaries, written as a spec both servers read. `S(...)`, `SC(...)`,
// `T(...)` and `N(...)` are reveal groups (Solid's `<Reveal>` with order
// sequential, sequential and collapsed, together, natural); a letter is a
// `<Loading>` whose content waits for that letter's data; `b[...]` is what
// b's content holds; `b*`, a content that uses a stylesheet (`/s/b.css`),
// which the harness holds until its turn (the event `B`).
export const SCENARIOS = [
  "a,b[c]", // several boundaries, one nested, no group
  "S(a,b[c])",
  "SC(a,b,c)",
  "T(a,b[c])",
  "N(a,b[c])",
  "S(a,T(b,c))", // a group in a group
  "SC(a,S(b,c))", // collapsed by its parent
  "N(a,SC(b,c))",
  "T(a,SC(b,c,d))",
  "a[S(b,c)]", // a group inside a boundary's content
  "S(a[b],c)", // a boundary nested in a member
  "S(a,N(b,c))", // a natural group, held
  "S(a,S(T(b,c),d))", // held through its parent
  "S(a,b[SC(c,d)])", // a group in held content
  "a*,b", // content that waits for its stylesheet
  "T(a*,b)", // a group that waits for a member's
  "S(a,b*[c])",
  "a*[b*]",
];

// The spec as a tree: { group: "S" | "SC" | "T" | "N", children } or
// { leaf: "a", children }.
export function parse(spec) {
  let at = 0;
  const list = () => {
    const out = [];
    while (at < spec.length && spec[at] !== ")" && spec[at] !== "]") {
      if (spec[at] === ",") { at++; continue; }
      out.push(item());
    }
    return out;
  };
  const item = () => {
    const c = spec[at];
    if (/[a-z]/.test(c)) {
      at++;
      const styled = spec[at] === "*";
      if (styled) at++;
      let children = [];
      if (spec[at] === "[") { at++; children = list(); at++; }
      return { leaf: c, styled, children };
    }
    const m = spec.slice(at).match(/^(SC|S|T|N)\(/);
    if (!m) throw new Error(`bad spec ${spec} at ${at}`);
    at += m[0].length;
    const children = list();
    at++;
    return { group: m[1], children };
  };
  return list();
}

export const leaves = (spec) => [...spec.matchAll(/[a-z]/g)].map((m) => m[0]);
// What comes, one at a time: each letter's data, and each stylesheet.
export const events = (spec) => [...leaves(spec), ...[...spec.matchAll(/([a-z])\*/g)].map((m) => m[1].toUpperCase())];

// Every order of `xs`.
export function orders(xs) {
  if (xs.length <= 1) return [xs];
  return xs.flatMap((x, i) => orders([...xs.slice(0, i), ...xs.slice(i + 1)]).map((r) => [x, ...r]));
}

// Solid's JSX for a spec.
export function jsx(spec) {
  const ORDER = { S: "sequential", SC: "sequential", T: "together", N: "natural" };
  const node = (n) => n.leaf
    ? `<Loading fallback={<i>loading ${n.leaf}</i>}><Part name="${n.leaf}"${n.styled ? ` css="/s/${n.leaf}.css"` : ""}>${n.children.map(node).join("")}</Part></Loading>`
    : `<Reveal order="${ORDER[n.group]}"${n.group === "SC" ? " collapsed" : ""}>${n.children.map(node).join("")}</Reveal>`;
  return `<main><h1>page</h1>${parse(spec).map(node).join("")}<footer>end</footer></main>`;
}
