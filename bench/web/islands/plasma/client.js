// The islands page's loader on Plasma: ../solid/client.jsx's. The Wasm
// compiles while the page parses (`__plasmaModule`, started by a script in
// the head); this script, at the end of the body, instantiates it and
// hydrates the islands from their payloads. The host's root is the body,
// so the islands' events are delegated from there.
import { createHost, transfusion, withParts, withStr } from "../../../../web/js/plasma-web.js";

const start = performance.now();
// Hydration should write nothing: anything this records is a mismatch.
const observer = new MutationObserver(() => {});
observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
const host = createHost(document.body);
window.__plasmaModule.then((module) => {
  const x = new WebAssembly.Instance(module, host.imports).exports;
  let app;
  host.attach(x, (handler, data, fields) => withStr(x, fields, (p, n) => x.isl_event(app, handler, data, p, n)));
  const t0 = performance.now();
  app = withParts(x, transfusion(document), (p, n) => x.isl_hydrate(p, n));
  const t1 = performance.now();
  window.__res = { call: t1 - t0, done: t1, start, ready: t0, islands: document.querySelectorAll("plasma-island").length, mutations: observer.takeRecords().length };
  observer.disconnect();
});
