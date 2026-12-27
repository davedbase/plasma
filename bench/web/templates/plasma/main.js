// Runs every case of app.blood, comparing #a (the server's markup,
// claimed) with #b (stamped fresh) after the case and after its update.
import { createHost } from "./plasma-web.js";

const CASES = 12;
// Comments and empty text left out, adjacent text joined, attributes sorted.
function canon(n) {
  let out = "", text = "";
  const flush = () => { if (text) out += JSON.stringify(text); text = ""; };
  for (const c of n.childNodes) {
    if (c.nodeType === 3) { text += c.data; continue; }
    if (c.nodeType !== 1) continue;
    flush();
    const attrs = [...c.attributes].map((a) => `${a.name}=${JSON.stringify(a.value)}`).sort();
    out += `<${c.localName}${attrs.length ? " " + attrs.join(" ") : ""}>${canon(c)}</${c.localName}>`;
  }
  flush();
  return out;
}
const host = createHost(document.getElementById("a"));
const { instance } = await WebAssembly.instantiateStreaming(fetch("app.wasm"), host.imports);
const x = instance.exports;
host.attach(x, () => 0);
const app = x.app_start();
const results = [];
for (let c = 0; c < CASES; c++) {
  x.app_case(app, c);
  const a1 = canon(document.getElementById("a")), b1 = canon(document.getElementById("b"));
  x.app_update(app, c);
  const a2 = canon(document.getElementById("a")), b2 = canon(document.getElementById("b"));
  results.push({ c, same: a1 === b1, updated: a2 === b2, a1, b1, a2, b2 });
}
window.__results = results;
