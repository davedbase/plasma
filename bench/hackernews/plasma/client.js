// The hackernews client's loader and router. The Wasm compiles while the
// page parses (`__plasmaModule`, started by a script in the head); this
// script, at the end of the body, hydrates once it is ready. From then on
// it intercepts the app's links and the history, as Solid's router does,
// and Wasm (client/client.blood) routes, asks for data and writes views.
import { createHost } from "../../../web/js/plasma-web.js";

const host = createHost(document.body);
let x, app;
const enc = new TextEncoder();
const withBytes = (bytes, f) => {
  const at = x.blood_alloc(bytes.length || 1, 16) >>> 0;
  new Uint8Array(x.memory.buffer, at, bytes.length).set(bytes);
  try { return f(at, bytes.length); } finally { x.blood_free(at, bytes.length || 1); }
};
const here = () => location.pathname + location.search;

host.imports.env.hn_fetch = (at, len, seq) => {
  const url = new TextDecoder().decode(new Uint8Array(x.memory.buffer, at >>> 0, len >>> 0));
  fetch(url).then(async (r) => {
    const bytes = new Uint8Array(await r.arrayBuffer());
    withBytes(bytes, (p, n) => x.hn_loaded(app, seq, r.status, p, n));
    if (seq === pushed) scrollTo(0, 0);
  });
};

let seq = 0, pushed = -1;
const go = (path, push) => {
  if (!withBytes(enc.encode(path), (p, n) => x.hn_go(app, p, n))) return false;
  seq++;
  if (push) pushed = seq;
  return true;
};

window.__plasmaModule.then((module) => {
  const t0 = performance.now();
  x = new WebAssembly.Instance(module, host.imports).exports;
  host.attach(x, () => {});
  app = withBytes(enc.encode(here()), (p, n) => x.hn_hydrate(p, n));
  window.__hydrated = { ready: t0, call: performance.now() - t0, done: performance.now() };

  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest?.("a[href]");
    if (!a || a.target || a.hasAttribute("download") || a.origin !== location.origin) return;
    const path = a.pathname + a.search;
    if (path === here()) return e.preventDefault();
    if (!go(path, true)) return;
    e.preventDefault();
    history.pushState(null, "", path);
  });
  addEventListener("popstate", () => go(here(), false) || location.reload());
});
