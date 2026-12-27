// The hackernews client's loader and router. The Wasm compiles while the
// page parses (`__plasmaModule`, started by a script in the head); this
// script, at the end of the body, hydrates once it is ready, from the
// page's Transfusion payload. A streamed page whose view has not come yet
// hydrates around its fallback, and hydrates the view when its content
// and data are in (`$pfh`, web/stream.blood); until then, if the view
// streams in place, the parser is still writing into the page, so a link
// is left to the browser. From then on it intercepts the app's links
// and the history, and preloads a link's data on hover, focus or touch, as
// Solid's router does with the example's `intentPreload`; Wasm
// (client/client.blood) routes, caches data and draws views.
import { createHost, transfusion, withParts } from "../../../web/js/plasma-web.js";

const host = createHost(document.body);
let x, app;
const enc = new TextEncoder();
const dec = new TextDecoder();
// A string into Wasm memory as UTF-8 for one call, then freed.
const withStr = (s, f) => {
  const cap = s.length * 3 || 1;
  const at = x.blood_alloc(cap, 16) >>> 0;
  const { written } = enc.encodeInto(s, new Uint8Array(x.memory.buffer, at, cap));
  try { return f(at, written); } finally { x.blood_free(at, cap); }
};
const withBytes = (bytes, f) => {
  const at = x.blood_alloc(bytes.length || 1, 16) >>> 0;
  new Uint8Array(x.memory.buffer, at, bytes.length).set(bytes);
  try { return f(at, bytes.length); } finally { x.blood_free(at, bytes.length || 1); }
};
const now = () => performance.now() >>> 0;
const here = () => location.pathname + location.search;

// A URL is fetched once at a time; its data goes to Wasm when it lands.
const inflight = new Set();
let scrollOnShow = false;
host.imports.env.hn_fetch = (at, len) => {
  const url = dec.decode(new Uint8Array(x.memory.buffer, at >>> 0, len >>> 0));
  if (inflight.has(url)) return;
  inflight.add(url);
  const stamp = now();
  fetch(url).then(async (r) => {
    const bytes = new Uint8Array(await r.arrayBuffer());
    inflight.delete(url);
    const shown = withStr(url, (u, ul) => withBytes(bytes, (p, n) => x.hn_loaded(app, u, ul, r.status, p, n, stamp)));
    if (shown && scrollOnShow) { scrollOnShow = false; scrollTo(0, 0); }
  });
};

const go = (path, push) => {
  const r = withStr(path, (p, n) => x.hn_go(app, p, n, push ? 0 : 1, now()));
  if (!r) return false;
  if (push) {
    if (r === 1) scrollTo(0, 0);
    scrollOnShow = r === 2;
  } else scrollOnShow = false;
  return true;
};

// What the story page's markup holds that its payload leaves out: each
// comment's content, as its text node holds it, in the payload's order (a
// comment, then its replies). Walked by the view's shape, so no comment's
// own HTML can be taken for one.
const held = () => {
  const out = [];
  const walk = (ul) => {
    for (const li of ul.children) {
      out.push(li.children[1].innerHTML);
      const replies = li.children[2];
      if (replies) walk(replies.children[1]);
    }
  };
  const top = document.querySelector(".page > .item-view > .item-view-comments > ul");
  if (top) walk(top);
  return out;
};

// The link an event is on, if it is one of the app's.
const anchor = (e) => {
  const a = e.target.closest?.("a[href]");
  if (!a || a.target || a.hasAttribute("download") || a.origin !== location.origin) return;
  return a;
};

window.__plasmaModule.then((module) => {
  const t0 = performance.now();
  x = new WebAssembly.Instance(module, host.imports).exports;
  host.attach(x, () => {});
  const seen = new Set();
  const pending = !!document.getElementById("pl-p0");
  app = withStr(here(), (p, n) => withParts(x, transfusion(document, seen), (q, m) => x.hn_hydrate(p, n, q, m, pending ? 1 : 0, now())));
  window.__hydrated = { ready: t0, call: performance.now() - t0, done: performance.now(), pending };
  // The story's comments' content, which its payload leaves out, goes to
  // Wasm when the page is idle, or before the first navigation: the page is
  // live without it, and only showing the story again needs it.
  let heldDue = false;
  const giveHeld = () => {
    if (!heldDue) return;
    heldDue = false;
    const t = performance.now();
    window.__hydrated.held = withParts(x, held(), (h, k) => x.hn_held(app, h, k));
    window.__hydrated.heldMs = performance.now() - t;
  };
  const holdLater = () => { heldDue = true; (self.requestIdleCallback || setTimeout)(giveHeld); };
  if (!pending) holdLater();
  self.$pfh = () => {
    withParts(x, transfusion(document, seen), (q, m) => x.hn_fill(app, q, m, now()));
    window.__hydrated.filled = performance.now();
    holdLater();
  };
  // For bench/hackernews/browser.mjs's checks: the nodes Wasm holds.
  window.__plasmaNodes = host.nodes;

  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = anchor(e);
    if (!a) return;
    const path = a.pathname + a.search;
    if (document.querySelector("template[id='pl-p0'][data-place]")) return;
    if (path === here()) return e.preventDefault();
    giveHeld();
    if (!go(path, true)) return;
    e.preventDefault();
    history.pushState(null, "", path);
  });
  addEventListener("popstate", () => (giveHeld(), go(here(), false)) || location.reload());

  // Preload on intent: the pointer resting on a link for 20 ms, focus, or
  // touch; once per link until the pointer or focus moves elsewhere.
  let timer, last;
  const preload = (a) => withStr(a.pathname + a.search, (p, n) => x.hn_preload(app, p, n, now()));
  const onIntent = (e) => {
    const move = e.type === "mousemove";
    if (move) clearTimeout(timer);
    const a = anchor(e);
    if (!a) return (last = undefined);
    if (last === a) return;
    if (!move) {
      clearTimeout(timer);
      last = a;
      return preload(a);
    }
    timer = setTimeout(() => { preload(a); last = a; }, 20);
  };
  for (const t of ["focusin", "touchstart", "mousemove"]) document.addEventListener(t, onIntent, { passive: true });
});
