// Loads the app: its Wasm, and the DOM host's JS half.
import { createHost } from "./plasma-web.js";

const host = createHost(document.getElementById("main"));
const { instance } = await WebAssembly.instantiateStreaming(fetch("app.wasm"), host.imports);
const x = instance.exports;
let app;
host.attach(x, (handler, data) => x.app_event(app, handler, data));
app = x.app_start();
