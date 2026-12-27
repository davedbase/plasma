// Plasma's DOM host, JS half: applies the frames `web/dom.blood` writes in
// Wasm memory, and delegates events back into Wasm. The op codes match
// `dom.blood`'s.
//
//   const host = createHost(document.getElementById("main"));
//   const { instance } = await WebAssembly.instantiate(bytes, host.imports);
//   host.attach(instance.exports, (handler, data) => exports.app_event(app, handler, data));
//
// Wasm calls `web_apply` at the end of each call into it, with its op words
// and the text they name; nothing here calls back into Wasm while a frame
// is applied.

const TEMPLATE = 1, STAMP = 2, TEXT = 3, CLASS = 4, ATTR = 5, DEL_ATTR = 6, INSERTS = 7, REMOVE = 8, CLEAR = 9;
const HANDLER = 10, EVENT = 11, RELEASE = 12, CLAIM = 13, HTML = 14;
const NONE = 0xffffffff;

export function createHost(root) {
  const nodes = [root];
  const templates = []; // [element, hole paths]
  const events = []; // event number -> its handler and data keys
  const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
  let exports, onEvent;

  // Delegated: walk from the target to the mount root, as Solid does.
  function dispatch(e) {
    const [key, dataKey] = events[e.type];
    let node = e.target;
    while (node) {
      const h = node[key];
      if (h !== undefined && !node.disabled) {
        onEvent(h, node[dataKey]);
        if (e.cancelBubble) break;
      }
      if (node === root) break;
      node = node.parentNode;
    }
  }

  function apply(opsAt, opsLen, textAt, textLen) {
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
          templates[id] = [t.content.firstChild, holes];
          break;
        }
        case STAMP:
        case CLAIM: {
          const [el, holes] = templates[ops[i + 1]];
          let slot = ops[i + 2];
          let clone;
          if (ops[i] === STAMP) {
            clone = el.cloneNode(true);
            i += 3;
          } else {
            // Hydrating: the claim parent's next child not yet claimed.
            const parent = nodes[ops[i + 3]];
            clone = parent.$$next === undefined ? parent.firstChild : parent.$$next;
            parent.$$next = clone.nextSibling;
            i += 4;
          }
          nodes[slot] = clone;
          for (let h = 0; h < holes.length; h++) {
            const path = holes[h];
            let n = clone;
            for (let s = 0; s < path.length; s++) {
              n = n.firstChild;
              for (let k = path[s]; k > 0; k--) n = n.nextSibling;
            }
            nodes[++slot] = n;
          }
          break;
        }
        case TEXT:
          nodes[ops[i + 1]].data = str(ops[i + 2], ops[i + 3]);
          i += 4;
          break;
        case CLASS:
          nodes[ops[i + 1]].setAttribute("class", str(ops[i + 2], ops[i + 3]));
          i += 4;
          break;
        case ATTR:
          nodes[ops[i + 1]].setAttribute(str(ops[i + 2], ops[i + 3]), str(ops[i + 4], ops[i + 5]));
          i += 6;
          break;
        case DEL_ATTR:
          nodes[ops[i + 1]].removeAttribute(str(ops[i + 2], ops[i + 3]));
          i += 4;
          break;
        case INSERTS: {
          const parent = nodes[ops[i + 1]];
          const before = ops[i + 2] === NONE ? null : nodes[ops[i + 2]];
          const count = ops[i + 3];
          i += 4;
          // A connected node moves (`moveBefore`, as Solid does); new nodes
          // in a run go in together, in a fragment.
          const live = parent.isConnected && parent.moveBefore;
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
          const [key, dataKey] = events[ops[i + 2]];
          const n = nodes[ops[i + 1]];
          n[key] = ops[i + 3];
          n[dataKey] = ops[i + 4];
          i += 5;
          break;
        }
        case EVENT: {
          const name = str(ops[i + 2], ops[i + 3]);
          events[ops[i + 1]] = events[name] = ["$$" + name, "$$" + name + "Data"];
          document.addEventListener(name, dispatch);
          i += 4;
          break;
        }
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
    attach(x, handle) {
      exports = x;
      onEvent = handle;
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
