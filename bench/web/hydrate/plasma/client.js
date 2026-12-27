// The probe page hydrated on Plasma: the loader. The Wasm compiles while
// the page parses (`__plasmaModule`, started by a script in the head); this
// script at the end of the body instantiates it and hydrates when it is
// ready.
import { createHost } from "../../../../web/js/plasma-web.js";

const start = performance.now();
const main = document.getElementById("main");
// Hydration should write nothing: anything this records is a mismatch.
const observer = new MutationObserver(() => {});
observer.observe(main, { subtree: true, childList: true, attributes: true, characterData: true });
const host = createHost(main);
const go = (module) => {
  const x = new WebAssembly.Instance(module, host.imports).exports;
  host.attach(x, () => {});
  const t0 = performance.now();
  const app = x.app_hydrate(1000, 5);
  const t1 = performance.now();
  window.__res = { call: t1 - t0, done: t1, start, ready: t0, mutations: observer.takeRecords().length };
  observer.disconnect();
  window.__select = (id) => x.app_select(app, id);
};
window.__plasmaModule.then(go);
