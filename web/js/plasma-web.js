// Plasma's DOM host, JS half: applies the frames `web/dom.blood` writes in
// Wasm memory, and delegates events back into Wasm. The op codes match
// `dom.blood`'s.
//
//   const host = createHost(document.getElementById("main"));
//   const { instance } = await WebAssembly.instantiate(bytes, host.imports);
//   host.attach(instance.exports, (handler, data, fields, e) => exports.app_event(app, handler, data));
//
// Wasm calls `web_apply` at the end of each call into it, with its op words
// and the text they name; nothing here calls back into Wasm while a frame
// is applied. The browser can fire an event while a frame is being
// applied: removing the focused element fires `focusout`, and a `focus()`
// call fires `focusin`. Such an event has its fields taken at once, but its
// handler runs in a microtask, once the call into Wasm has returned. Its
// flags then come too late to matter, since the event is over.
//
// A claim (hydrating) finds a template's holes in the server's markup by
// the template's paths. Two things in that markup are not in the template:
// a text hole whose value was empty has no node, so one is made where the
// template has it; and a children region (`<!--$-->` to `<!--/-->`, as
// tools/tpl.mjs writes them) holds whatever the server wrote, so the walk
// steps from its start to its end. A template without regions keeps the
// plain walk.
//
// A handler's call gets its number, its data number, the fields its event
// asked for (`Dom.event_with`: one string, each field followed by a NUL;
// pass it to Wasm with `withStr`) and the event. What it answers is flags:
// 1 calls `preventDefault`, 2 stops the walk up (no handler above runs).

const TEMPLATE = 1, STAMP = 2, TEXT = 3, CLASS = 4, ATTR = 5, DEL_ATTR = 6, INSERTS = 7, REMOVE = 8, CLEAR = 9;
const HANDLER = 10, EVENT = 11, RELEASE = 12, CLAIM = 13, HTML = 14;
const PROP = 15, PROP_FLAG = 16, TOGGLE = 17, STYLE = 18, DEL_STYLE = 19, CALL = 20, ELEMENT = 21, TEXT_NODE = 22;
const PORTAL = 23, REMOVE_RANGE = 24, FIND = 25, CLAIM_NODE = 26, CLAIM_AT = 27;
const ATTR_NS = 28, DEL_ATTR_NS = 29, SELECT_VALUES = 30;
const FIELD_VALUE = 1, FIELD_CHECKED = 2, FIELD_KEY = 3;
const PREVENT = 1, STOP = 2;
const NS = [null, "http://www.w3.org/2000/svg", "http://www.w3.org/1998/Math/MathML"];
const ATTR_NAMESPACES = [null, "http://www.w3.org/1999/xlink", "http://www.w3.org/XML/1998/namespace"];

// A select's value, as Solid's `writeSelectValue`: a string picks its
// option, a list (`multiple`) selects each option whose value is in it. A
// value that has not found all its options is kept (`$$v`) and tried again
// in a microtask and whenever options go into the select, until it has; a
// list also stops at the user's first change.
let selects = false;
// Set by the page's first portal (see INSERTS).
let portals = false;
function selectValue(n, v) {
  selects = true;
  const had = n.$$v && n.$$v.map, has = v.map;
  if (has) had || n.addEventListener("change", selectChange, true);
  else had && n.removeEventListener("change", selectChange, true);
  n.$$v = v;
  applySelect(n);
  queueMicrotask(() => applySelect(n));
}
function selectChange(e) {
  (e = e.currentTarget || e).$$v = null;
  e.removeEventListener("change", selectChange, true);
}
function applySelect(p) {
  const v = p.$$v;
  if (v == null) return;
  if (v.map) {
    const o = [...p.options];
    for (let i = 0; i < o.length; i++) o[i].selected = v.some((x) => x == o[i].value);
    v.every((x) => o.some((el) => el.value == x)) && selectChange(p);
  } else {
    p.value = v;
    if (p.selectedIndex > -1 && p.value == v) p.$$v = null;
  }
}
// Options went into `p` (or into an optgroup of it).
function selectInsert(p) {
  if (p.$$v != null) applySelect(p);
  else if (p.localName === "optgroup" && (p = p.parentNode) && p.$$v != null) applySelect(p);
}
// `multiple` set on a select, the first time: the options marked selected
// in its markup are all selected (a single select kept only one of them).
function multipleSet(n) {
  if (n.localName !== "select") return;
  if (!n.$$multiple) {
    const o = n.options;
    for (let i = 0; i < o.length; i++) if (o[i].defaultSelected) o[i].selected = true;
  }
  n.$$multiple = true;
}

// A claimed text hole the server's markup has no node for (its value was
// empty): an empty one, made where the template has it, before `at` (the
// node the walk found there, or null at the end of its parent).
function makeText(root, path, at) {
  let p = root;
  if (at !== null) p = at.parentNode;
  else {
    for (let s = 0; s < path.length - 1; s++) {
      p = p.firstChild;
      for (let k = path[s]; k > 0; k--) p = p.nextSibling;
    }
  }
  const t = document.createTextNode("");
  p.insertBefore(t, at);
  return t;
}

// A claim of a template with children regions (`<!--$-->` to `<!--/-->`):
// each region is two nodes in the template, whatever the server wrote in
// it, so the walk steps from its start to its end.
function claimRegions(nodes, root, holes, texts, slot) {
  for (let h = 0; h < holes.length; h++) {
    const path = holes[h];
    let n = root;
    for (let s = 0; s < path.length; s++) {
      n = n.firstChild;
      for (let k = path[s]; k > 0; k--) n = n.nodeType === 8 && n.data === "$" ? regionEnd(n) : n.nextSibling;
    }
    if (texts[h] && (n === null || n.nodeType !== 3)) n = makeText(root, path, n);
    nodes[++slot] = n;
  }
}

// The `<!--/-->` that closes the region `start` (a `<!--$-->`) opens.
function regionEnd(start) {
  let depth = 0;
  for (let n = start.nextSibling; n !== null; n = n.nextSibling) {
    if (n.nodeType !== 8) continue;
    if (n.data === "$") depth++;
    else if (n.data === "/" && depth-- === 0) return n;
  }
  return null;
}

// The fields an event asked for, from the node that handles it.
function fieldsOf(fields, e, node) {
  if (fields.length === 0) return "";
  let s = "";
  for (let k = 0; k < fields.length; k++) {
    const f = fields[k];
    s += (f === FIELD_VALUE ? node.value ?? "" : f === FIELD_CHECKED ? (node.checked ? "1" : "0") : f === FIELD_KEY ? e.key ?? "" : "") + "\0";
  }
  return s;
}
const NONE = 0xffffffff;

export function createHost(root) {
  const nodes = [root];
  const templates = []; // [element, hole paths]
  const events = []; // event number (and a delegated one's name) -> [key, data key, fields, name, direct]
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
  let exports, handle;
  // Events that came while a frame was applied, run once the call into
  // Wasm has returned.
  let applying = false;
  let late = [];
  const runLate = () => {
    const now = late;
    late = [];
    for (let k = 0; k < now.length; k += 4) handle(now[k], now[k + 1], now[k + 2], now[k + 3]);
  };
  function onEvent(h, data, fields, e) {
    if (!applying) return handle(h, data, fields, e);
    if (late.length === 0) queueMicrotask(runLate);
    late.push(h, data, fields, e);
    return 0;
  }

  // Delegated: walk from the target to the mount root, as Solid does; from
  // a portal's content, on from the portal's place in the tree (`$$host`).
  function dispatch(e) {
    const [key, dataKey, fields] = events[e.type];
    let node = e.target;
    while (node) {
      const h = node[key];
      if (h !== undefined && !node.disabled) {
        const r = onEvent(h, node[dataKey], fieldsOf(fields, e, node), e);
        if (r & PREVENT) e.preventDefault();
        if (r & STOP || e.cancelBubble) break;
      }
      if (node === root) break;
      node = node.$$host || node.parentNode;
    }
  }

  function apply(opsAt, opsLen, textAt, textLen) {
    applying = true;
    try {
      applyFrame(opsAt, opsLen, textAt, textLen);
    } finally {
      applying = false;
    }
  }

  function applyFrame(opsAt, opsLen, textAt, textLen) {
    const buffer = exports.memory.buffer;
    const ops = new Uint32Array(buffer, opsAt >>> 0, opsLen >>> 0);
    const bytes = new Uint8Array(buffer, textAt >>> 0, textLen >>> 0);
    // The text is decoded once. All ASCII (the usual case), byte offsets
    // are string offsets; otherwise each string is decoded on its own.
    const all = decoder.decode(bytes);
    const str = all.length === bytes.length
      ? (off, len) => all.slice(off, off + len)
      : (off, len) => decoder.decode(bytes.subarray(off, off + len));
    let i = 0;
    while (i < ops.length) {
      switch (ops[i]) {
        case TEMPLATE: {
          const t = document.createElement("template");
          t.innerHTML = str(ops[i + 2], ops[i + 3]);
          const holes = [];
          let n = ops[i + 4];
          const id = ops[i + 1];
          i += 5;
          while (n--) {
            const len = ops[i++];
            holes.push(Array.from(ops.subarray(i, i + len)));
            i += len;
          }
          // Which holes are text: a claim makes one the server's markup has
          // not (an empty value writes no text node).
          const root = t.content.firstChild;
          const texts = holes.map((path) => {
            let n = root;
            for (const k of path) {
              n = n.firstChild;
              for (let j = k; j > 0; j--) n = n.nextSibling;
            }
            return n.nodeType === 3;
          });
          // Whether it has a children region (`<!--$-->`): only then does
          // a claim's walk look for one.
          const regions = t.innerHTML.includes("<!--$-->");
          templates[id] = [root, holes, texts, regions];
          break;
        }
        case STAMP:
        case CLAIM: {
          // Indexed, not destructured: a page's first frame runs mostly in
          // the interpreter, where destructuring walks an iterator.
          const tp = templates[ops[i + 1]];
          const holes = tp[1];
          let slot = ops[i + 2];
          let clone;
          const claimed = ops[i] === CLAIM;
          if (!claimed) {
            clone = tp[0].cloneNode(true);
            i += 3;
          } else {
            // Hydrating: the claim parent's next child not yet claimed.
            const parent = nodes[ops[i + 3]];
            clone = parent.$$next === undefined ? parent.firstChild : parent.$$next;
            parent.$$next = clone.nextSibling;
            i += 4;
          }
          nodes[slot] = clone;
          const texts = tp[2];
          if (claimed && tp[3]) {
            claimRegions(nodes, clone, holes, texts, slot);
            break;
          }
          for (let h = 0; h < holes.length; h++) {
            const path = holes[h];
            let n = clone;
            for (let s = 0; s < path.length; s++) {
              n = n.firstChild;
              for (let k = path[s]; k > 0; k--) n = n.nextSibling;
            }
            // Claimed: an empty text hole the server wrote no node for.
            if (claimed && texts[h] && (n === null || n.nodeType !== 3)) n = makeText(clone, path, n);
            nodes[++slot] = n;
          }
          break;
        }
        case CLAIM_AT:
          // The parent's next claim is the node after `start`.
          nodes[ops[i + 1]].$$next = nodes[ops[i + 2]].nextSibling;
          i += 3;
          break;
        case TEXT:
          nodes[ops[i + 1]].data = str(ops[i + 2], ops[i + 3]);
          i += 4;
          break;
        case CLASS:
          nodes[ops[i + 1]].setAttribute("class", str(ops[i + 2], ops[i + 3]));
          i += 4;
          break;
        case ATTR: {
          const n = nodes[ops[i + 1]], name = str(ops[i + 2], ops[i + 3]);
          n.setAttribute(name, str(ops[i + 4], ops[i + 5]));
          if (name === "multiple") multipleSet(n);
          i += 6;
          break;
        }
        case DEL_ATTR: {
          const n = nodes[ops[i + 1]], name = str(ops[i + 2], ops[i + 3]);
          n.removeAttribute(name);
          if (name === "multiple" && n.localName === "select") n.$$multiple = true;
          i += 4;
          break;
        }
        case ATTR_NS:
          nodes[ops[i + 1]].setAttributeNS(ATTR_NAMESPACES[ops[i + 2]], str(ops[i + 3], ops[i + 4]), str(ops[i + 5], ops[i + 6]));
          i += 7;
          break;
        case DEL_ATTR_NS: {
          const name = str(ops[i + 3], ops[i + 4]);
          nodes[ops[i + 1]].removeAttributeNS(ATTR_NAMESPACES[ops[i + 2]], name.slice(name.indexOf(":") + 1));
          i += 5;
          break;
        }
        case SELECT_VALUES: {
          const n = nodes[ops[i + 1]], count = ops[i + 2], vs = [];
          i += 3;
          for (let k = 0; k < count; k++, i += 2) vs.push(str(ops[i], ops[i + 1]));
          selectValue(n, vs);
          break;
        }
        case INSERTS: {
          const parent = nodes[ops[i + 1]];
          const before = ops[i + 2] === NONE ? null : nodes[ops[i + 2]];
          const count = ops[i + 3];
          i += 4;
          // A connected node moves (`moveBefore`, as Solid does); new nodes
          // in a run go in together, in a fragment. Into a portal (before
          // one of its nodes), each takes the portal's host for events;
          // anywhere else, a node that had one (moved out of a portal)
          // gives it up, once the page has portals.
          const live = parent.isConnected && parent.moveBefore;
          const host = before !== null ? before.$$host : undefined;
          if (host !== undefined) for (let k = i; k < i + count; k++) nodes[ops[k]].$$host = host;
          else if (portals) for (let k = i; k < i + count; k++) if (nodes[ops[k]].$$host !== undefined) nodes[ops[k]].$$host = undefined;
          if (count === 1) {
            const n = nodes[ops[i++]];
            live && n.isConnected ? parent.moveBefore(n, before) : parent.insertBefore(n, before);
          } else {
            let fragment = null;
            for (const end = i + count; i < end; i++) {
              const n = nodes[ops[i]];
              if (live && n.isConnected) {
                if (fragment) { parent.insertBefore(fragment, before); fragment = null; }
                parent.moveBefore(n, before);
              } else (fragment ??= document.createDocumentFragment()).appendChild(n);
            }
            if (fragment) parent.insertBefore(fragment, before);
          }
          if (selects) selectInsert(parent);
          break;
        }
        case REMOVE:
          nodes[ops[i + 1]].remove();
          i += 2;
          break;
        case CLEAR:
          nodes[ops[i + 1]].textContent = "";
          i += 2;
          break;
        case HTML: {
          // New children: claims from it start at its first again.
          const n = nodes[ops[i + 1]];
          n.innerHTML = str(ops[i + 2], ops[i + 3]);
          n.$$next = undefined;
          i += 4;
          break;
        }
        case HANDLER: {
          const [key, dataKey, fields, name, direct] = events[ops[i + 2]];
          const n = nodes[ops[i + 1]];
          n[key] = ops[i + 3] === NONE ? undefined : ops[i + 3];
          n[dataKey] = ops[i + 4];
          // Not delegated: a listener on the node, once, reading its
          // handler when the event comes.
          if (direct && n[key + "L"] === undefined) {
            n.addEventListener(name, n[key + "L"] = (e) => {
              const h = n[key];
              if (h === undefined) return;
              const r = onEvent(h, n[dataKey], fieldsOf(fields, e, n), e);
              if (r & PREVENT) e.preventDefault();
              if (r & STOP) e.stopPropagation();
            });
          }
          i += 5;
          break;
        }
        case EVENT: {
          const name = str(ops[i + 2], ops[i + 3]);
          const direct = ops[i + 4] === 1;
          const nf = ops[i + 5];
          const fields = Array.from(ops.subarray(i + 6, i + 6 + nf));
          const key = direct ? "$$" + name + "$" + ops[i + 1] : "$$" + name;
          const ev = [key, key + "Data", fields, name, direct];
          events[ops[i + 1]] = ev;
          if (!direct) {
            events[name] = ev;
            document.addEventListener(name, dispatch);
          }
          i += 6 + nf;
          break;
        }
        case PROP: {
          // As Solid's setProperty: a select's value picks its option.
          const n = nodes[ops[i + 1]], name = str(ops[i + 2], ops[i + 3]), v = str(ops[i + 4], ops[i + 5]);
          if (name === "value" && n.localName === "select") selectValue(n, v);
          else n[name] = v;
          i += 6;
          break;
        }
        case PROP_FLAG:
          nodes[ops[i + 1]][str(ops[i + 2], ops[i + 3])] = ops[i + 4] === 1;
          i += 5;
          break;
        case TOGGLE:
          nodes[ops[i + 1]].classList.toggle(str(ops[i + 2], ops[i + 3]), ops[i + 4] === 1);
          i += 5;
          break;
        case STYLE:
          nodes[ops[i + 1]].style.setProperty(str(ops[i + 2], ops[i + 3]), str(ops[i + 4], ops[i + 5]));
          i += 6;
          break;
        case DEL_STYLE:
          nodes[ops[i + 1]].style.removeProperty(str(ops[i + 2], ops[i + 3]));
          i += 4;
          break;
        case CALL:
          nodes[ops[i + 1]][str(ops[i + 2], ops[i + 3])]();
          i += 4;
          break;
        case ELEMENT: {
          const tag = str(ops[i + 2], ops[i + 3]);
          const ns = NS[ops[i + 4]];
          nodes[ops[i + 1]] = ns ? document.createElementNS(ns, tag) : document.createElement(tag);
          i += 5;
          break;
        }
        case TEXT_NODE:
          nodes[ops[i + 1]] = document.createTextNode(str(ops[i + 2], ops[i + 3]));
          i += 4;
          break;
        case CLAIM_NODE: {
          const parent = nodes[ops[i + 2]];
          const n = parent.$$next === undefined ? parent.firstChild : parent.$$next;
          parent.$$next = n.nextSibling;
          nodes[ops[i + 1]] = n;
          i += 3;
          break;
        }
        case PORTAL: {
          // Two empty text nodes at the end of the mount; what goes in
          // before the end one is the portal's content.
          const start = document.createTextNode(""), end = document.createTextNode("");
          const mount = nodes[ops[i + 2]];
          portals = true;
          start.$$host = end.$$host = nodes[ops[i + 3]];
          mount.insertBefore(start, null);
          mount.insertBefore(end, null);
          nodes[ops[i + 1]] = start;
          nodes[ops[i + 1] + 1] = end;
          i += 4;
          break;
        }
        case REMOVE_RANGE: {
          const end = nodes[ops[i + 2]];
          for (let n = nodes[ops[i + 1]]; n; ) {
            const next = n.nextSibling;
            n.remove();
            if (n === end) break;
            n = next;
          }
          i += 3;
          break;
        }
        case FIND:
          nodes[ops[i + 1]] = document.querySelector(str(ops[i + 2], ops[i + 3]));
          i += 4;
          break;
        case RELEASE: {
          for (let s = ops[i + 1], end = s + ops[i + 2]; s < end; s++) nodes[s] = undefined;
          i += 3;
          break;
        }
        default:
          throw new Error(`plasma-web: unknown op ${ops[i]} at ${i}`);
      }
    }
  }

  return {
    imports: { env: { web_apply: apply } },
    attach(x, h) {
      exports = x;
      handle = h;
      x.__wasm_call_ctors?.();
    },
    nodes,
  };
}

/**
 * The page's Transfusion payloads (web/transfusion.blood), for Wasm:
 * `[key, text, key, text, ...]`, each script's text as the server wrote it,
 * so nothing is parsed here. Pass them with `withParts`. With `seen` (a
 * Set), payloads gathered before are left out and the new ones added to
 * it: a streamed page's later payloads (see web/stream.blood) are gathered
 * as they come.
 */
export function transfusion(root = document, seen) {
  const parts = [];
  for (const s of root.querySelectorAll("script[data-transfusion]")) {
    if (seen) {
      if (seen.has(s)) continue;
      seen.add(s);
    }
    parts.push(s.dataset.transfusion, s.text);
  }
  return parts;
}

const encoder = new TextEncoder();

/**
 * A string into Wasm memory as UTF-8 for one call `f(at, len)`, then freed:
 * an event's fields, a path.
 */
export function withStr(x, s, f) {
  const cap = s.length * 3 || 1;
  const at = x.blood_alloc(cap, 16) >>> 0;
  try {
    return f(at, encoder.encodeInto(s, new Uint8Array(x.memory.buffer, at, cap)).written);
  } finally {
    x.blood_free(at, cap);
  }
}

/**
 * Strings into Wasm memory as UTF-8, each followed by a NUL (as
 * `Transfusion.read` takes them), for one call `f(at, len)`, then freed.
 * Each is encoded straight into place: a string joined first would be
 * copied flat by V8 before it was encoded. A payload is ASCII (the server
 * escapes the rest), so the browser holds it one byte a character and this
 * is one pass over it.
 */
export function withParts(x, parts, f) {
  let cap = 1;
  for (const p of parts) cap += p.length * 3 + 1;
  const at = x.blood_alloc(cap, 16) >>> 0;
  try {
    const m = new Uint8Array(x.memory.buffer, at, cap);
    let n = 0;
    for (const p of parts) {
      n += encoder.encodeInto(p, m.subarray(n)).written;
      m[n++] = 0;
    }
    return f(at, n);
  } finally {
    x.blood_free(at, cap);
  }
}

/**
 * A module `tools/split.mjs` split in two. The main module has a placeholder
 * for each function that went to the second module (at `url`); the first
 * call into one instantiates the second, which puts the real functions in
 * the main module's table, and calls go straight to them from then on.
 *
 * The browser cannot compile a module in the middle of a call, so the
 * second module must be compiled before code that may need it runs:
 * `prefetch()` starts that and resolves when it is done (call it when the
 * page is idle), and `ready` says whether it is. Anything the split's pages
 * did not run while they loaded may need it: a navigation, a preload, the
 * hydration of a page that was not one of them. A placeholder called before
 * then throws.
 *
 *   const split = splitModule("/assets/app.second.wasm");
 *   const x = split.instantiate(module, host.imports).exports;
 *   (self.requestIdleCallback || setTimeout)(() => split.prefetch());
 *   // before code the split may have moved:
 *   if (!split.ready) await split.prefetch();
 *
 * A module that was not split has no placeholders: `instantiate` is then
 * `new WebAssembly.Instance`, `ready` is true, and `prefetch` fetches
 * nothing. Before `instantiate`, `prefetch` fetches regardless (to start
 * early on a module known to be split).
 */
export function splitModule(url) {
  let main = null, split = false, compiled = null, second = null, pending = null, table = null;
  const prefetch = () => {
    if (main && !split) return Promise.resolve();
    return (pending ??= WebAssembly.compileStreaming(fetch(url)).then((m) => {
      compiled = m;
    }));
  };
  const load = () => {
    if (second) return;
    if (!compiled) throw new Error(`plasma: ${url} is not compiled yet (await prefetch() before code the split moved)`);
    // Everything the second module imports is the main module's: its
    // memory, table, stack pointer and the functions it calls.
    const imports = {};
    for (const i of WebAssembly.Module.imports(compiled)) imports[i.module] = main.exports;
    second = new WebAssembly.Instance(compiled, imports);
    table = main.exports[WebAssembly.Module.imports(compiled).find((i) => i.kind === "table").name];
  };
  // A placeholder's name is its function's slot in the table.
  const placeholders = new Proxy({}, {
    get: (_, slot) => (...args) => {
      load();
      return table.get(Number(slot))(...args);
    },
  });
  return {
    instantiate(module, imports) {
      const all = { ...imports };
      for (const i of WebAssembly.Module.imports(module))
        if (i.module.startsWith("placeholder")) {
          all[i.module] = placeholders;
          split = true;
        }
      main = new WebAssembly.Instance(module, all);
      return main;
    },
    prefetch,
    get ready() {
      return (main && !split) || !!compiled;
    },
  };
}
