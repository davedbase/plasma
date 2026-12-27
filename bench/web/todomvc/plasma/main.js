// Loads TodoMVC's Wasm and the DOM host's JS half. A handler's writes are
// rendered by one flush queued as a microtask, as Solid 2 batches its
// writes: the events of one task render once. The location's hash is the
// filter.
import { createHost, withStr } from "./plasma-web.js";

const host = createHost(document.getElementById("main"));
const { instance } = await WebAssembly.instantiateStreaming(fetch("app.wasm"), host.imports);
const x = instance.exports;
let app;
let queued = false;
const flush = () => {
  queued = false;
  x.app_flush(app);
};
const later = () => {
  if (!queued) {
    queued = true;
    queueMicrotask(flush);
  }
};
host.attach(x, (handler, data, fields) => {
  withStr(x, fields, (p, n) => x.app_event(app, handler, data, p, n));
  later();
});
app = withStr(x, location.hash, (p, n) => x.app_start(p, n));
addEventListener("hashchange", () => {
  withStr(x, location.hash, (p, n) => x.app_hash(app, p, n));
});
window.__ready = true;
