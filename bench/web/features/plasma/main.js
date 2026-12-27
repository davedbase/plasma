// Loads the feature page's Wasm and the DOM host's JS half.
import { createHost, withStr } from "./plasma-web.js";

window.__log = [];
const dec = new TextDecoder();
const host = createHost(document.getElementById("main"));
let x, app;
host.imports.env.features_log = (at, len) => window.__log.push(dec.decode(new Uint8Array(x.memory.buffer, at >>> 0, len >>> 0)));
const { instance } = await WebAssembly.instantiateStreaming(fetch("app.wasm"), host.imports);
x = instance.exports;
host.attach(x, (handler, data, fields) => withStr(x, fields, (p, n) => x.app_event(app, handler, data, p, n)));
app = x.app_start();
