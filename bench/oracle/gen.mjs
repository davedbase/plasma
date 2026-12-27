// Random async programs for the cross-runtime differential test, and their
// effect logs on @solidjs/signals (the oracle).
//
// A program is text, one statement per line, read the same way by Plasma's
// interpreter (bench/oracle/oracle.blood):
//   node <kind> <cond> <a> <b> <c> <k>   kind: S signal (k = initial value),
//                                        M memo, A async memo, R render effect,
//                                        U user effect; sources are earlier
//                                        S/M/A nodes by index
//   set <node> <value>                   write a signal (held until a flush)
//   flush
//   answer <node> <ask>                  answer the async memo's ask number
//                                        <ask> (0 = its first); the answer is
//                                        the value it computed when it asked
//   end
// A computation reads `cond`; if that is even it reads `a`, else `b`; then it
// reads `c` and mixes: ((branch * 3) ^ (c + k)) mod 97.
// The log has one line per effect apply ("R3=41"), and "-- <op>" after each
// statement.

export const mix = (branch, c, k) => (((branch * 3) ^ (c + k)) % 97 + 97) % 97;

// xorshift64*, as in plasma/core_tests.blood, so seeds replay.
export function rng(seed) {
  let s = BigInt.asUintN(64, BigInt(seed) * 0x9e3779b97f4a7c15n + 1n);
  const next = () => {
    s ^= s >> 12n;
    s = BigInt.asUintN(64, s ^ (s << 25n));
    s ^= s >> 27n;
    return BigInt.asUintN(64, s * 0x2545f4914f6cdd1dn);
  };
  return n => Number(next() % BigInt(n));
}

export function generate(seed) {
  const r = rng(seed);
  const nodes = [];
  const sources = [];
  const signals = r(3) + 1;
  for (let i = 0; i < signals; i++) {
    nodes.push({ kind: "S", f: [0, 0, 0, 0, r(10)] });
    sources.push(nodes.length - 1);
  }
  const pick = () => sources[r(sources.length)];
  const derived = r(6) + 2;
  for (let i = 0; i < derived; i++) {
    const roll = r(10);
    const kind = roll < 3 ? "A" : roll < 6 ? "M" : roll < 9 ? "R" : "U";
    nodes.push({ kind, f: [pick(), pick(), pick(), pick(), r(10)] });
    if (kind === "M" || kind === "A") sources.push(nodes.length - 1);
  }
  // At least one effect, so the log says something.
  if (!nodes.some(n => n.kind === "R" || n.kind === "U")) nodes.push({ kind: "R", f: [pick(), pick(), pick(), pick(), r(10)] });
  const asyncs = nodes.map((n, i) => (n.kind === "A" ? i : -1)).filter(i => i >= 0);
  const sigs = nodes.map((n, i) => (n.kind === "S" ? i : -1)).filter(i => i >= 0);
  const ops = [];
  const count = r(12) + 4;
  for (let i = 0; i < count; i++) {
    const roll = r(10);
    if (roll < 4) ops.push(`set ${sigs[r(sigs.length)]} ${r(10)}`);
    else if (roll < 6 || asyncs.length === 0) ops.push("flush");
    else {
      const a = asyncs[r(asyncs.length)];
      // Asks are numbered by the oracle as they happen; ask for one at random
      // among the first few, out-of-range answers are skipped by both sides.
      ops.push(`answer ${a} ${r(4)}`);
    }
  }
  // Flush, answer whatever is left (newest asks included), flush again.
  ops.push("flush");
  for (const a of asyncs) for (let j = 0; j < 8; j++) ops.push(`answer ${a} ${j}`);
  ops.push("flush");
  return [...nodes.map(n => `node ${n.kind} ${n.f.join(" ")}`), ...ops, "end"].join("\n");
}

const settle = async flush => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
  flush();
};

/** Run a program on @solidjs/signals; answers its log lines. */
export async function runSolid(text, S) {
  const { createRoot, createSignal, createMemo, createRenderEffect, createEffect, flush } = S;
  const lines = text.split("\n");
  const log = [];
  const read = [];
  const set = [];
  // Per async memo: the asks so far, as [resolve, value].
  const asks = new Map();
  let disposeRoot;
  const decls = lines.filter(l => l.startsWith("node "));
  const ops = lines.filter(l => !l.startsWith("node ") && l !== "end");
  const trace = process.env.TRACE ? (i => log.push(`c${i}`)) : (() => {});
  const evalF = ([cond, a, b, c, k], i) => {
    trace(i);
    const branch = read[cond]() % 2 === 0 ? read[a]() : read[b]();
    return mix(branch, read[c](), k);
  };
  try {
    createRoot(dispose => {
      disposeRoot = dispose;
      decls.forEach((l, i) => {
        const [, kind, ...f] = l.split(" ");
        const ff = f.map(Number);
        if (kind === "S") {
          const [get, s] = createSignal(ff[4]);
          read[i] = get;
          set[i] = s;
        } else if (kind === "M") {
          read[i] = createMemo(() => evalF(ff, i));
        } else if (kind === "A") {
          asks.set(i, []);
          read[i] = createMemo(() => {
            const v = evalF(ff, i);
            return new Promise(res => asks.get(i).push([res, v]));
          });
        } else if (kind === "R") {
          createRenderEffect(() => evalF(ff, i), v => {
            log.push(`R${i}=${v}`);
          });
        } else {
          createEffect(() => evalF(ff, i), v => {
            log.push(`U${i}=${v}`);
          });
        }
      });
    });
    flush();
    log.push("-- built");
    for (const op of ops) {
      const [verb, x, y] = op.split(" ");
      if (verb === "set") set[Number(x)](Number(y));
      else if (verb === "flush") flush();
      else {
        const list = asks.get(Number(x));
        const ask = list && list[Number(y)];
        if (ask && ask[0]) {
          ask[0](ask[1]);
          ask[0] = null;
          await settle(flush);
        }
      }
      log.push(`-- ${op}`);
    }
  } catch (e) {
    log.push(`HALT ${String(e && e.message).split("\n")[0]}`);
  }
  try { disposeRoot && disposeRoot(); } catch {}
  return log;
}
