// The P0 reactivity workloads on @solidjs/signals, mirroring
// bench/workloads.blood one-for-one (same names, same order, same graph
// shapes, same operation per run). Solid's own benchmarks are copied from
// packages/signals/tests/core/{reactivity,creation}.bench.ts; the kairo cases
// follow js-reactivity-benchmark.
import {
  action,
  createEffect,
  createMemo,
  createOptimistic,
  createProjection,
  createRenderEffect,
  createRoot,
  createSignal,
  createStore,
  flush,
  reconcile
} from "@solidjs/signals";

const COUNT = 10_000;
const UPDATE_COUNT = 2_000;
const FANOUT = 250;

function createSignals() {
  let made = 0;
  return {
    run() {
      const sources = new Array(COUNT);
      for (let i = 0; i < COUNT; i++) sources[i] = createSignal(i)[0];
      made += sources.length > 0 ? 1 : 0;
    },
    checksum: () => 0
  };
}

function create0to1() {
  return {
    run() {
      createRoot(dispose => {
        for (let i = 0; i < COUNT; i++) createMemo(() => i);
        dispose();
      });
    },
    checksum: () => 0
  };
}

function create1to1() {
  return {
    run() {
      const sources = new Array(COUNT);
      for (let i = 0; i < COUNT; i++) sources[i] = createSignal(i)[0];
      createRoot(dispose => {
        for (let i = 0; i < COUNT; i++) {
          const source = sources[i];
          createMemo(() => source());
        }
        dispose();
      });
    },
    checksum: () => 0
  };
}

function createRenderEffects() {
  return {
    run() {
      createRoot(dispose => {
        for (let i = 0; i < COUNT; i++) {
          const [source] = createSignal(i);
          createRenderEffect(
            () => source(),
            () => {}
          );
        }
        flush();
        dispose();
      });
    },
    checksum: () => 0
  };
}

function createOwners() {
  return {
    run() {
      const disposers = new Array(COUNT);
      for (let i = 0; i < COUNT; i++) disposers[i] = createRoot(dispose => dispose);
      for (let i = 0; i < COUNT; i++) disposers[i]();
    },
    checksum: () => 0
  };
}

function createDisposeMemoTree() {
  const [s, set] = createSignal(0);
  return {
    run() {
      createRoot(dispose => {
        for (let i = 0; i < COUNT; i++) {
          const m = createMemo(() => s() + i);
          m();
        }
        dispose();
      });
      set(v => v + 1);
      flush();
    },
    checksum: () => s()
  };
}

function update1to1() {
  const setters = new Array(COUNT);
  const memos = new Array(COUNT);
  let value = 0;
  createRoot(() => {
    for (let i = 0; i < COUNT; i++) {
      const [source, setSource] = createSignal(i);
      memos[i] = createMemo(() => source());
      setters[i] = setSource;
    }
  });
  return {
    run() {
      value++;
      flush(() => {
        for (let i = 0; i < COUNT; i++) setters[i](value + i);
      });
    },
    checksum: () => memos[COUNT - 1]()
  };
}

function update1to1000() {
  let value = 0;
  let setSource;
  const memos = [];
  createRoot(() => {
    const [source, set] = createSignal(0);
    setSource = set;
    for (let i = 0; i < FANOUT; i++) memos.push(createMemo(() => source()));
  });
  return {
    run() {
      flush(() => {
        for (let i = 0; i < UPDATE_COUNT; i++) setSource(++value);
      });
    },
    checksum: () => memos[0]()
  };
}

function propagationDiamond() {
  let value = 0;
  let setSource, sum;
  createRoot(() => {
    const [source, set] = createSignal(0);
    setSource = set;
    const left = createMemo(() => source() + 1);
    const right = createMemo(() => source() + 2);
    sum = createMemo(() => left() + right());
  });
  return {
    run() {
      flush(() => {
        for (let i = 0; i < UPDATE_COUNT; i++) setSource(++value);
      });
    },
    checksum: () => sum()
  };
}

function propagationAvoidable() {
  let value = 0;
  let setSource, parity;
  createRoot(() => {
    const [source, set] = createSignal(0);
    setSource = set;
    parity = createMemo(() => source() & 1);
    for (let i = 0; i < FANOUT; i++) createMemo(() => parity());
  });
  return {
    run() {
      flush(() => {
        for (let i = 0; i < UPDATE_COUNT; i++) setSource(++value * 2);
      });
    },
    checksum: () => parity()
  };
}

// ----- kairo ----------------------------------------------------------------

function kairo(iterations, build) {
  const counter = { n: 0 };
  const effect = () => {
    counter.n++;
  };
  let step;
  createRoot(() => {
    step = build(effect);
  });
  flush();
  let tick = 0;
  return {
    run() {
      for (let i = 0; i < iterations; i++) {
        tick++;
        step(tick);
        flush();
      }
    },
    checksum: () => counter.n
  };
}

const deep = () =>
  kairo(50, effect => {
    const [head, setHead] = createSignal(0);
    let current = createMemo(() => head());
    for (let i = 0; i < 50; i++) {
      const c = current;
      current = createMemo(() => c() + 1);
    }
    const last = current;
    createEffect(() => last(), effect);
    return i => setHead(i);
  });

const broad = () =>
  kairo(50, effect => {
    const [head, setHead] = createSignal(0);
    for (let i = 0; i < 50; i++) {
      const a = createMemo(() => head() + i);
      const b = createMemo(() => a() + 1);
      createEffect(() => b(), effect);
    }
    return i => setHead(i);
  });

const diamond = () =>
  kairo(500, effect => {
    const [head, setHead] = createSignal(0);
    const branches = [];
    for (let i = 0; i < 5; i++) branches.push(createMemo(() => head() + 1));
    const sum = createMemo(() => branches.map(b => b()).reduce((a, b) => a + b, 0));
    createEffect(() => sum(), effect);
    return i => setHead(i);
  });

const triangle = () =>
  kairo(100, effect => {
    const [head, setHead] = createSignal(0);
    let current = createMemo(() => head());
    const list = [current];
    for (let i = 0; i < 10; i++) {
      const c = current;
      current = createMemo(() => c() + 1);
      list.push(current);
    }
    const sum = createMemo(() => list.map(m => m()).reduce((a, b) => a + b, 0));
    createEffect(() => sum(), effect);
    return i => setHead(i);
  });

const mux = () =>
  kairo(1, effect => {
    const heads = new Array(100).fill(null).map(() => createSignal(0));
    const muxed = createMemo(() => Object.fromEntries(heads.map(([h]) => h()).entries()));
    for (let i = 0; i < 100; i++) {
      const split = createMemo(() => muxed()[i]);
      const plus = createMemo(() => split() + 1);
      createEffect(() => plus(), effect);
    }
    return () => {
      for (let i = 0; i < 10; i++) {
        heads[i][1](i);
        flush();
      }
      for (let i = 0; i < 10; i++) {
        heads[i][1](i * 2);
        flush();
      }
    };
  });

const repeated = () =>
  kairo(100, effect => {
    const [head, setHead] = createSignal(0);
    const current = createMemo(() => {
      let result = 0;
      for (let i = 0; i < 30; i++) result += head();
      return result;
    });
    createEffect(() => current(), effect);
    return i => setHead(i);
  });

const unstable = () =>
  kairo(100, effect => {
    const [head, setHead] = createSignal(0);
    const double = createMemo(() => head() * 2);
    const inverse = createMemo(() => -head());
    const current = createMemo(() => {
      let result = 0;
      for (let i = 0; i < 20; i++) result += head() % 2 === 0 ? double() : inverse();
      return result;
    });
    createEffect(() => current(), effect);
    return i => setHead(i);
  });

const avoidable = () =>
  kairo(1000, effect => {
    const [head, setHead] = createSignal(0);
    const c1 = createMemo(() => head());
    const c2 = createMemo(() => (c1(), 0));
    const c3 = createMemo(() => c2() + 1);
    const c4 = createMemo(() => c3() + 2);
    const c5 = createMemo(() => c4() + 3);
    createEffect(() => c5(), effect);
    return i => setHead(i);
  });

// ----- P1 gate: stores, async, optimistic ------------------------------------

const ROWS = 10_000;
const VIEWS = 1_000;
const table = () => ({ rows: Array.from({ length: ROWS }, (_, i) => ({ id: i, label: `row ${i}` })) });
// Promise answers land on microtasks: give them a few, then flush.
const settle = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
  flush();
};

function storeCreate() {
  return {
    run() {
      createRoot(dispose => {
        const [s] = createStore(table());
        for (let i = 0; i < ROWS; i++) {
          const row = s.rows[i];
          createRenderEffect(() => row.label.length, () => {});
        }
        flush();
        dispose();
      });
    },
    checksum: () => 0
  };
}

function storeUpdate() {
  let applied = 0;
  let round = 0;
  let setS;
  createRoot(() => {
    const [s, set] = createStore(table());
    setS = set;
    for (let i = 0; i < ROWS; i++) {
      const row = s.rows[i];
      createRenderEffect(() => row.label.length, () => void applied++);
    }
  });
  flush();
  return {
    run() {
      const k = ++round;
      setS(s => {
        for (let i = 0; i < ROWS; i += 10) s.rows[i].label = `row ${i} v${k}`;
      });
      flush();
    },
    checksum: () => applied
  };
}

function storeSelect() {
  let applied = 0;
  let round = 0;
  let setSelected;
  createRoot(() => {
    const [selected, set] = createSignal(0);
    setSelected = set;
    let prev;
    const flags = createProjection(
      draft => {
        const s = selected();
        if (prev !== undefined) draft.rows[prev].on = false;
        draft.rows[s].on = true;
        prev = s;
      },
      { rows: Array.from({ length: ROWS }, () => ({ on: false })) }
    );
    for (let i = 0; i < ROWS; i++) {
      const row = flags.rows[i];
      createRenderEffect(() => row.on, () => void applied++);
    }
  });
  flush();
  return {
    run() {
      setSelected((++round * 7) % ROWS);
      flush();
    },
    checksum: () => applied
  };
}

function asyncTransition() {
  let applied = 0;
  let open;
  let setPage;
  createRoot(() => {
    const [page, set] = createSignal(0);
    setPage = set;
    const data = createMemo(() => {
      const v = page();
      return new Promise(r => (open = () => r(v)));
    });
    for (let i = 0; i < VIEWS; i++) createRenderEffect(() => page() + data(), () => void applied++);
  });
  flush();
  open();
  return {
    async: true,
    prime: settle,
    async run() {
      setPage(p => p + 1);
      flush();
      open();
      await settle();
    },
    checksum: () => applied
  };
}

function optimisticChurn() {
  let applied = 0;
  let open;
  let n = 0;
  let act;
  createRoot(() => {
    const [count, setCount] = createSignal(0);
    const [opt, setOpt] = createOptimistic(() => count());
    for (let i = 0; i < VIEWS; i++) createRenderEffect(() => opt(), () => void applied++);
    act = action(function* (v) {
      setOpt(v);
      yield new Promise(r => (open = r));
      setCount(v);
    });
  });
  flush();
  return {
    async: true,
    async run() {
      act(++n);
      flush();
      open();
      await settle();
    },
    checksum: () => applied
  };
}

// ----- stores: the shapes of Solid's own store benches --------------------------
// packages/signals/tests/store/*.bench.ts, mirrored by bench/workloads/src/stores.rs.
// Where Solid's bench has no checksum, both sides fold what their effects read
// into one.

const fold = (h, v) => (Math.imul(h, 31) + v) >>> 0;
const LIST = 1000;
const labelled = id => ({ id, label: `row ${id}` });

// reconcile-dbmon.bench.ts, "dbmon full tick — deep reconcile".
function dbData(count, frame) {
  const out = new Array(count);
  for (let i = 0; i < count; i++) {
    const queries = new Array(5);
    for (let q = 0; q < 5; q++) {
      const v = ((i * 31 + q * 7 + frame * 13) % 100) / 10;
      queries[q] = { elapsed: v.toFixed(2), className: v > 6 ? "warn_long" : v > 3 ? "warn" : "short" };
    }
    const c = (i * 17 + frame * 5) % 30;
    out[i] = {
      id: i,
      name: `cluster-${i}`,
      count: c,
      countClass: c > 20 ? "label-important" : c > 10 ? "label-warning" : "label-success",
      queries
    };
  }
  return out;
}

function storeDbmon() {
  let sink = 0;
  const consume = v => {
    sink += typeof v === "string" ? v.length : v;
  };
  let applyTick;
  createRoot(() => {
    const [state, setState] = createStore({ rows: dbData(LIST, 0) });
    for (let i = 0; i < LIST; i++) {
      const db = state.rows[i];
      createRenderEffect(() => db.name, consume);
      createRenderEffect(() => db.count, consume);
      createRenderEffect(() => db.countClass, consume);
      for (let q = 0; q < 5; q++) {
        createRenderEffect(() => db.queries[q].elapsed, consume);
        createRenderEffect(() => db.queries[q].className, consume);
      }
    }
    applyTick = fresh =>
      setState(s => {
        reconcile(fresh, "id")(s.rows);
      });
  });
  flush();
  return {
    run() {
      for (let frame = 1; frame <= 5; frame++) {
        applyTick(dbData(LIST, frame));
        flush();
      }
    },
    checksum: () => sink
  };
}

// reconcile-tree.bench.ts, "store reconcile tree reverse: 1111 keyed nodes".
function buildTree(depth, next) {
  const id = next.id++;
  const children = [];
  if (depth < 3) for (let i = 0; i < 10; i++) children.push(buildTree(depth + 1, next));
  return { id, children };
}
function reversedClone(node) {
  const children = node.children.map(reversedClone);
  children.reverse();
  return { id: node.id, children };
}
function trackTree(node, h) {
  h = fold(h, node.id);
  const kids = node.children;
  for (let i = 0, len = kids.length; i < len; i++) h = trackTree(kids[i], h);
  return h;
}

function storeTreeReverse() {
  const template = buildTree(0, { id: 0 });
  let last = 0;
  let set;
  createRoot(() => {
    const [state, setState] = createStore(structuredClone(template));
    set = v => setState(reconcile(v, "id"));
    createEffect(
      () => trackTree(state, 0),
      h => void (last = h)
    );
  });
  flush();
  let cur = template;
  return {
    run() {
      const next = reversedClone(cur);
      cur = next;
      set(next);
      flush();
    },
    checksum: () => last
  };
}

// 2,000 keyed lists of three rows each, alternately losing their middle
// row and getting it back in one reconcile (stores.rs, StoreManyLists).
const GROUPS = 2000;
function buildGroups(drop) {
  const children = [];
  for (let g = 1; g <= GROUPS; g++) {
    const items = [];
    for (let k = 0; k < 3; k++) if (!(drop && k === 1)) items.push({ id: GROUPS + 1 + g * 3 + k, children: [] });
    children.push({ id: g, children: items });
  }
  return { id: 0, children };
}

function storeManyLists() {
  let last = 0;
  let set;
  createRoot(() => {
    const [state, setState] = createStore(buildGroups(false));
    set = v => setState(reconcile(v, "id"));
    createEffect(
      () => trackTree(state, 0),
      h => void (last = h)
    );
  });
  flush();
  let drop = false;
  return {
    run() {
      drop = !drop;
      set(buildGroups(drop));
      flush();
    },
    checksum: () => last
  };
}

// A 1,000-row keyed list in a new order each run (moves only), with
// reconcile-tree.bench.ts's xorshift32 and Fisher-Yates.
function makeRng(seed) {
  let s = seed | 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 0x7fffffff) / 0x7fffffff;
  };
}

function storeShuffle() {
  const order = Array.from({ length: LIST }, (_, i) => i);
  const rng = makeRng(0xa5a5a5a5);
  let last = 0;
  let setS;
  createRoot(() => {
    const [s, set] = createStore({ rows: order.map(labelled) });
    setS = set;
    createRenderEffect(
      () => {
        let h = 0;
        for (let i = 0; i < s.rows.length; i++) h = fold(h, s.rows[i].id);
        return h;
      },
      h => void (last = h)
    );
  });
  flush();
  return {
    run() {
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const t = order[i];
        order[i] = order[j];
        order[j] = t;
      }
      const fresh = order.map(labelled);
      setS(s => {
        reconcile(fresh, "id")(s.rows);
      });
      flush();
    },
    checksum: () => last
  };
}

// 1,000 pushes in one tick (one setter), flush, dispose.
function storePush() {
  let applied = 0;
  return {
    run() {
      createRoot(dispose => {
        const [s, set] = createStore({ rows: [] });
        createRenderEffect(
          () => s.rows.length,
          () => void applied++
        );
        set(d => {
          for (let i = 0; i < LIST; i++) d.rows.push(labelled(i));
        });
        flush();
        dispose();
      });
    },
    checksum: () => applied
  };
}

// 1,000 of 2,000 rows removed in one tick (one setter splicing from the back).
function storeRemove() {
  let applied = 0;
  let sum = 0;
  return {
    run() {
      createRoot(dispose => {
        const [s, set] = createStore({ rows: Array.from({ length: 2 * LIST }, (_, i) => labelled(i)) });
        createRenderEffect(
          () => s.rows.length,
          () => void applied++
        );
        flush();
        set(d => {
          for (let i = 2 * LIST - 2; i >= 0; i -= 2) d.rows.splice(i, 1);
        });
        flush();
        sum = 0;
        for (let i = 0; i < s.rows.length; i++) sum += s.rows[i].id;
        dispose();
      });
    },
    checksum: () => sum + applied
  };
}

// A keyed page replaced by 1,000 rows with new keys each run.
function storePage() {
  const page = round => Array.from({ length: LIST }, (_, i) => ({ id: round * LIST + i, label: `row ${i}` }));
  let round = 0;
  let state;
  let setS;
  createRoot(() => {
    const [s, set] = createStore({ rows: page(0) });
    state = s;
    setS = set;
    createRenderEffect(
      () => s.rows.length,
      () => {}
    );
  });
  flush();
  return {
    run() {
      const fresh = page(++round);
      setS(s => {
        reconcile(fresh, "id")(s.rows);
      });
      flush();
    },
    checksum: () => state.rows[0].id
  };
}

export const workloads = [
  ["createSignals", createSignals],
  ["createComputations:create0to1", create0to1],
  ["createComputations:create1to1", create1to1],
  ["createRenderEffects:create1to1", createRenderEffects],
  ["createOwners", createOwners],
  ["createDispose:memoTree", createDisposeMemoTree],
  ["updateSignals:update1to1", update1to1],
  ["updateSignals:update1to1000", update1to1000],
  ["propagation:diamond", propagationDiamond],
  ["propagation:avoidable", propagationAvoidable],
  ["kairo:deep", deep],
  ["kairo:broad", broad],
  ["kairo:diamond", diamond],
  ["kairo:triangle", triangle],
  ["kairo:mux", mux],
  ["kairo:repeated", repeated],
  ["kairo:unstable", unstable],
  ["kairo:avoidable", avoidable],
  ["store:create10k", storeCreate],
  ["store:update10k", storeUpdate],
  ["store:select", storeSelect],
  ["async:transition", asyncTransition],
  ["optimistic:churn", optimisticChurn],
  ["store:dbmon", storeDbmon],
  ["store:treeReverse", storeTreeReverse],
  ["store:shuffle1k", storeShuffle],
  ["store:push1k", storePush],
  ["store:remove1k", storeRemove],
  ["store:page1k", storePage],
  ["store:manyLists", storeManyLists]
];
