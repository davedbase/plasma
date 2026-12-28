// The site's client: hydrates the page's three islands, and nothing else.
// The Wasm compiles while the page parses (`__plasmaModule`, started by a
// script in the head); this module, at the end of the body, instantiates
// it and hydrates each island from its payload. The host's root is the
// body, so the islands' events are delegated from there.
//
// The frame inspector is plain JS beside Plasma, not part of it: it wraps
// the host's one import, `web_apply`, to show each frame's op words.
import { createHost, transfusion, withParts, withStr } from "../../web/js/plasma-web.js";

// The op codes and how many words each takes (web/js/plasma-web.js); a
// TEMPLATE, an INSERTS and an EVENT say their length in their operands.
const NAMES = [, "TEMPLATE", "STAMP", "TEXT", "CLASS", "ATTR", "DEL_ATTR", "INSERTS", "REMOVE", "CLEAR", "HANDLER", "EVENT", "RELEASE", "CLAIM", "HTML", "PROP", "PROP_FLAG", "TOGGLE", "STYLE", "DEL_STYLE", "CALL", "ELEMENT", "TEXT_NODE", "PORTAL", "REMOVE_RANGE", "FIND", "CLAIM_NODE", "CLAIM_AT", "ATTR_NS", "DEL_ATTR_NS"];
const WORDS = [, 0, 3, 4, 4, 6, 4, 0, 2, 2, 5, 0, 3, 4, 4, 6, 5, 5, 6, 4, 4, 5, 4, 4, 3, 4, 3, 3, 7, 5];
function opWords(w, i) {
  const op = w[i];
  if (op === 1) {
    let j = i + 5;
    for (let n = w[i + 4]; n > 0; n--) j += 1 + w[j];
    return j - i;
  }
  if (op === 7) return 4 + w[i + 3];
  if (op === 11) return 6 + w[i + 5];
  return WORDS[op] ?? 0;
}

const inspector = document.querySelector(".inspector");
let frames = 0;
function show(words, textLen) {
  frames++;
  if (!inspector) return;
  const ops = new Map();
  const starts = new Set();
  let i = 0;
  while (i < words.length) {
    const n = opWords(words, i);
    if (!n) break; // an op this table does not know: the rest stays raw
    starts.add(i);
    const name = NAMES[words[i]];
    ops.set(name, (ops.get(name) ?? 0) + 1);
    i += n;
  }
  const what = frames === 1 ? "the page's hydration" : `frame ${frames}`;
  inspector.querySelector("[data-stat]").textContent = `${what}: ${words.length} words · ${textLen} bytes of text · 1 call`;
  const chips = inspector.querySelector("[data-ops]");
  chips.replaceChildren(
    ...[...ops].map(([name, count]) => {
      const c = document.createElement("span");
      c.className = "op-chip";
      c.textContent = name + " ";
      const b = document.createElement("b");
      b.textContent = `×${count}`;
      c.append(b);
      return c;
    })
  );
  const strip = inspector.querySelector("[data-words]");
  const shown = Math.min(words.length, 240);
  const cells = [];
  for (let k = 0; k < shown; k++) {
    const s = document.createElement("span");
    if (starts.has(k)) {
      s.className = "op";
      s.textContent = NAMES[words[k]];
    } else {
      s.textContent = words[k] === 0xffffffff ? "∅" : words[k].toString(16).padStart(2, "0");
    }
    cells.push(s);
  }
  if (words.length > shown) {
    const more = document.createElement("span");
    more.className = "more";
    more.textContent = `+${words.length - shown} more`;
    cells.push(more);
  }
  strip.replaceChildren(...cells);
}

// Hydration should write nothing to an island: anything this records is a
// mismatch (the check reads it).
const islands = [...document.querySelectorAll("plasma-island")];
const observer = new MutationObserver(() => {});
for (const island of islands) observer.observe(island, { subtree: true, childList: true, attributes: true, characterData: true });

const host = createHost(document.body);
const apply = host.imports.env.web_apply;
let x;
// How long the host's apply and the inspector take, apart (the check reads
// them: the inspector's DOM is not Plasma's).
const spent = { apply: 0, inspect: 0 };
host.imports.env.web_apply = (opsAt, opsLen, textAt, textLen) => {
  const words = new Uint32Array(x.memory.buffer, opsAt >>> 0, opsLen >>> 0).slice();
  const t = performance.now();
  apply(opsAt, opsLen, textAt, textLen);
  const u = performance.now();
  show(words, textLen >>> 0);
  spent.apply += u - t;
  spent.inspect += performance.now() - u;
};

const module = await window.__plasmaModule;
x = new WebAssembly.Instance(module, host.imports).exports;
let app;
host.attach(x, (handler, data, fields) => withStr(x, fields, (p, n) => x.site_event(app, handler, data, p, n)));
const t0 = performance.now();
app = withParts(x, transfusion(document), (p, n) => x.site_hydrate(p, n));
const t1 = performance.now();
window.__site = { hydrate: t1 - t0 - spent.inspect, apply: spent.apply, inspect: spent.inspect, islands: islands.length, mutations: observer.takeRecords().length };
observer.disconnect();
