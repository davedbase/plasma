// Plasma's server components, JS half: the page's frames adopted when it
// loads, and a frame morphed in place toward the markup a later call of its
// server function answers, as Solid 2's frames client does. The server's
// writer and the markers' format are in web/frames.blood:
//
//   <plasma-frame data-fid="fn" data-fa="args"> ... </plasma-frame>
//   <!--s:name:key props-->  the client's  <!--/s:name:key-->
//
//   const frames = createFrames(host, { mount, update, drop });
//   const x = new WebAssembly.Instance(module, frames.imports(host.imports)).exports;
//   frames.adopt(document);      // each occurrence: mount(handle, o, true)
//   frames.render(frame, html);  // a later answer, morphed in
//
// An app without client components (no slots) needs no host and no Wasm:
// `createFrames()` and `render`.
//
// The app hears of its slot occurrences (`o`: { name, key, props, start,
// end }), each by a handle, a number it can give Wasm:
//
// - `mount(handle, o, claim)`: a new occurrence. With `claim` (the page's,
//   when it loads) the server wrote its component's markup in the range, to
//   claim; otherwise the range is empty, to render into.
// - `update(handle, o)`: a kept occurrence's props changed.
// - `drop(handle, o)`: the occurrence is gone, and so are its nodes.
//
// Wasm asks for an occurrence's nodes with `plasma.web.slot_range` (web/
// host), which calls `web_range(slot, handle)`: the markers' parent and the
// markers go in host slots `slot`..`slot + 2`, and the parent is kept right
// when a morph moves the occurrence.
//
// The morph, by Solid's rules: the frame's children are matched to the new
// markup's in order; text and comments take the new text; an element
// matches an old one with its tag and its `_key` (looked for ahead among
// the old ones when the one in place is not), takes the new attributes
// (`open` on a `<details>` or `<dialog>` is the browser's, and kept), and
// is morphed in turn; one that is the same is left alone (`isEqualNode`),
// and so is one marked `data-preserve`. What is new goes in; what is left
// over goes. A slot occurrence is a whole: the old one with the new one's
// id is moved to where the new markup has it, wherever it was (under
// another parent too), with what the client put in it, and an occurrence
// the new markup has not is dropped. A frame inside the frame is its own
// call's, and left to it. Different arguments of the same function are
// morphed too; another function is swapped in whole, as Solid mounts
// another component, and what it swapped out is kept for a while (up to 16
// calls), so that going back to it (`show`) is a swap, with no request and
// nothing parsed, and the browser's state in it (a collapsed `<details>`)
// still there. (Solid's hackernews example asks again on going back, and
// builds the screen anew from the answer.)

const MOVE = typeof Element !== "undefined" && "moveBefore" in Element.prototype;
// Into the page, a node that is already in it moves (`moveBefore` keeps its
// state: focus, an iframe's document, transitions).
const put = (parent, n, before) => (MOVE && n.isConnected && parent.isConnected ? parent.moveBefore(n, before) : parent.insertBefore(n, before));
const NO_SLOTS = new Map();

// A start marker's occurrence: `s:name`, `s:name:key`, then ` props`.
function occurrence(start) {
  const d = start.data, sp = d.indexOf(" ");
  const id = sp < 0 ? d.slice(2) : d.slice(2, sp);
  const c = id.indexOf(":");
  return { id, name: c < 0 ? id : id.slice(0, c), key: c < 0 ? "" : id.slice(c + 1), props: sp < 0 ? "" : d.slice(sp + 1), start, end: null, handle: -1, slot: -1, used: false, done: false };
}

// The occurrences in `root` (a frame, or a fragment of new markup), each
// marked on its start marker (`$$o`): not those inside another occurrence
// (they are its client's) or inside a frame inside this one (they are its).
function scan(root, frame, out) {
  const nested = root.querySelector("plasma-frame") !== null;
  const w = document.createTreeWalker(root, 128 /* comments */);
  for (let n = w.nextNode(); n !== null; n = w.nextNode()) {
    const d = n.data;
    if (d.charCodeAt(0) !== 115 || d.charCodeAt(1) !== 58) continue; // "s:"
    if (nested) {
      const p = n.parentNode;
      if ((p.closest ? p.closest("plasma-frame") : null) !== frame) continue;
    }
    const o = occurrence(n), want = "/s:" + o.id;
    for (let e = n.nextSibling; e !== null; e = e.nextSibling) if (e.nodeType === 8 && e.data === want) { o.end = e; break; }
    if (o.end === null) continue;
    n.$$o = o;
    out.push(o);
    w.currentNode = o.end;
  }
  return out;
}

// An occurrence's nodes, its markers and what is between them, before
// `before` in `parent` (`null`: a fragment, out of the page).
function moveRange(parent, o, before) {
  for (let n = o.start; ; ) {
    const next = n.nextSibling;
    put(parent, n, before);
    if (n === o.end) break;
    n = next;
  }
}

function removeRange(o) {
  for (let n = o.start; ; ) {
    const next = n.nextSibling;
    n.remove();
    if (n === o.end) break;
    n = next;
  }
}

// A frame inside the one being morphed is its own call's: the same call is
// kept as it is, another goes in whole.
function same(a, b) {
  if (a.nodeType !== b.nodeType) return false;
  if (a.nodeType !== 1) return true;
  if (a.localName !== b.localName || a.getAttribute("_key") !== b.getAttribute("_key")) return false;
  return a.localName !== "plasma-frame" || (a.getAttribute("data-fid") === b.getAttribute("data-fid") && a.getAttribute("data-fa") === b.getAttribute("data-fa"));
}

function attributes(a, b) {
  const own = a.localName === "details" || a.localName === "dialog";
  const old = a.attributes;
  for (let i = old.length - 1; i >= 0; i--) {
    const at = old[i];
    if (own && at.name === "open") continue;
    if (at.namespaceURI === null ? !b.hasAttribute(at.name) : !b.hasAttributeNS(at.namespaceURI, at.localName)) a.removeAttributeNode(at);
  }
  const nw = b.attributes;
  for (let i = 0; i < nw.length; i++) {
    const at = nw[i];
    if (own && at.name === "open") continue;
    if (at.namespaceURI === null) {
      if (a.getAttribute(at.name) !== at.value) a.setAttribute(at.name, at.value);
    } else if (a.getAttributeNS(at.namespaceURI, at.localName) !== at.value) a.setAttributeNS(at.namespaceURI, at.name, at.value);
  }
}

function update(a, b, m) {
  if (a.nodeType !== 1) {
    if (a.data !== b.data) a.data = b.data;
    return;
  }
  if (a.hasAttribute("data-preserve") || a.localName === "plasma-frame") return;
  // Without occurrences, a subtree like the new one is left as it is.
  if (m.had.size === 0 && a.isEqualNode(b)) return;
  attributes(a, b);
  if (a.localName === "template") a.innerHTML = b.innerHTML;
  else children(a, b, m);
}

// `parent`'s children toward `src`'s (moved out of `src` as they go in).
function children(parent, src, m) {
  let cur = parent.firstChild, n = src.firstChild;
  while (n !== null) {
    const next = n.nextSibling, o = n.$$o;
    if (o !== undefined) {
      // An occurrence: the old one with its id, whatever it holds, or the
      // new one's empty range.
      const after = o.end.nextSibling, old = m.had.get(o.id);
      o.done = true;
      if (old !== undefined && !old.used) {
        m.keep(old, o);
        if (cur === old.start) cur = old.end.nextSibling;
        else moveRange(parent, old, cur);
      } else {
        m.fresh.push(o);
        moveRange(parent, o, cur);
      }
      n = after;
    } else if (cur === null) {
      parent.insertBefore(n, null);
      n = next;
    } else if (cur.$$o !== undefined) {
      // An old occurrence in the way: the new node goes before it, and it
      // waits for its own place, or the end.
      parent.insertBefore(n, cur);
      n = next;
    } else if (same(cur, n)) {
      update(cur, n, m);
      cur = cur.nextSibling;
      n = next;
    } else if (cur.nodeType === 3 && n.nodeType !== 3) {
      const dead = cur;
      cur = cur.nextSibling;
      dead.remove();
    } else {
      let like = null;
      if (n.nodeType === 1) {
        for (let k = cur.nextSibling; k !== null; k = k.$$o !== undefined ? k.$$o.end.nextSibling : k.nextSibling)
          if (k.$$o === undefined && same(k, n)) { like = k; break; }
      }
      if (like !== null) {
        put(parent, like, cur);
        update(like, n, m);
      } else parent.insertBefore(n, cur);
      n = next;
    }
  }
  // What is left goes; an occurrence the new markup still has waits out of
  // the page for its place.
  while (cur !== null) {
    const o = cur.$$o;
    if (o !== undefined) {
      const after = o.end.nextSibling;
      if (!o.used && m.want.has(o.id)) moveRange(m.aside ??= document.createDocumentFragment(), o, null);
      else removeRange(o);
      cur = after;
    } else {
      const next = cur.nextSibling;
      parent.removeChild(cur);
      cur = next;
    }
  }
}

// How many swapped-out calls' content is kept, at most.
const RETAIN = 16;

export function createFrames(host = null, app = {}) {
  // Occurrences by handle, and the handles free to give again.
  const occs = [], free = [];
  // Content a swap took out, by call ("fid\nfa"), to put back (`show`).
  const retained = new Map();
  const give = (o) => {
    o.handle = free.length ? free.pop() : occs.length;
    occs[o.handle] = o;
  };
  const web_range = (slot, at) => {
    const o = occs[at];
    o.slot = slot;
    host.nodes[slot] = o.start.parentNode;
    host.nodes[slot + 1] = o.start;
    host.nodes[slot + 2] = o.end;
  };

  function settle(frame, kept, fresh, had, claim) {
    const slots = new Map();
    for (const o of had.values()) {
      if (o.used) continue;
      app.drop?.(o.handle, o);
      occs[o.handle] = undefined;
      free.push(o.handle);
    }
    for (const [o, props] of kept) {
      o.used = false;
      slots.set(o.id, o);
      if (o.slot >= 0) host.nodes[o.slot] = o.start.parentNode;
      if (props !== o.props) {
        o.props = props;
        app.update?.(o.handle, o);
      }
    }
    for (const o of fresh) slots.set(o.id, o);
    frame.$$slots = slots;
    for (const o of fresh) {
      give(o);
      app.mount?.(o.handle, o, claim);
    }
  }

  // A morph's state: the old occurrences by id, the new ones' ids, and
  // what became of each.
  function morph(frame, src, news) {
    const had = frame.$$slots ?? NO_SLOTS, kept = [], fresh = [];
    const m = {
      had, fresh, aside: null,
      want: news.length ? new Set(news.map((o) => o.id)) : NO_SLOTS,
      keep(old, o) {
        old.used = true;
        kept.push([old, o.props]);
      },
    };
    children(frame, src, m);
    // New occurrences that came in inside new subtrees: the old one with
    // the id takes the place of the empty range.
    for (const o of news) {
      if (o.done) continue;
      const old = had.get(o.id);
      if (old !== undefined && !old.used) {
        m.keep(old, o);
        moveRange(o.start.parentNode, old, o.start);
        removeRange(o);
      } else fresh.push(o);
    }
    settle(frame, kept, fresh, had, false);
  }

  // Another call's content goes in whole: what goes out is kept for its
  // call, when it holds no occurrences (theirs are the client's, and are
  // dropped with it).
  function swap(frame, nodes, html, fid, fa, news) {
    const had = frame.$$slots ?? NO_SLOTS;
    if (had.size === 0 && frame.firstChild !== null) {
      const r = document.createRange();
      r.selectNodeContents(frame);
      retained.delete(call(frame));
      retained.set(call(frame), { nodes: r.extractContents(), html: frame.$$html, at: performance.now() });
      if (retained.size > RETAIN) retained.delete(retained.keys().next().value);
    }
    frame.replaceChildren(nodes);
    settle(frame, [], news, had, false);
    frame.$$html = html;
    name(frame, fid, fa);
  }

  return {
    occurrences: occs,
    /** `base` imports (the host's), with the frames host's `web_range`. */
    imports: (base = {}) => ({ ...base, env: { ...base.env, web_range } }),
    /** The page's frames, as it loaded: each occurrence's markup, to claim. */
    adopt(root = document) {
      for (const f of root.querySelectorAll("plasma-frame")) settle(f, [], scan(f, f, []), NO_SLOTS, true);
    },
    /**
     * A later answer of the frame's server function: its markup. The same
     * function (`fid`, by default the frame's) is morphed in, with its
     * arguments `fa`; another is swapped in whole. An answer the same as
     * the frame's last is not applied again.
     */
    render(frame, html, fid = frame.dataset.fid, fa = "") {
      const was = frame.dataset.fid;
      if (was === fid && frame.$$html === html && (frame.dataset.fa ?? "") === fa) return;
      const t = document.createElement("template");
      t.innerHTML = html;
      const src = t.content;
      const news = html.includes("<!--s:") ? scan(src, null, []) : [];
      if (was !== fid) return swap(frame, src, html, fid, fa, news);
      morph(frame, src, news);
      frame.$$html = html;
      name(frame, fid, fa);
    },
    /**
     * Put back what the frame showed for call `fid`, `fa` when another
     * call was swapped in, if that was less than `within` ms ago: answers
     * whether it did (a navigation back, with no request). The content
     * going out is kept in turn.
     */
    show(frame, fid, fa = "", within = 60000) {
      if (frame.dataset.fid === fid && (frame.dataset.fa ?? "") === fa) return true;
      const k = fid + "\n" + fa, r = retained.get(k);
      if (r === undefined) return false;
      retained.delete(k);
      if (performance.now() - r.at > within) return false;
      swap(frame, r.nodes, r.html, fid, fa, []);
      return true;
    },
  };
}

const call = (frame) => frame.dataset.fid + "\n" + (frame.dataset.fa ?? "");
function name(frame, fid, fa) {
  if (frame.dataset.fid !== fid) frame.dataset.fid = fid;
  if (fa) frame.dataset.fa = fa;
  else frame.removeAttribute("data-fa");
}
