// The islands page's client on Solid 2: each island hydrated on its own
// (`hydrate` with the island's `renderId`), with the component and props
// its payload names. The rest of the page is not hydrated, and the bundle
// holds only the islands' components.
import { createComponent } from "solid-js";
import { hydrate } from "@solidjs/web";
import { components } from "../islands.jsx";

const start = performance.now();
// Hydration should write nothing: anything this records is a mismatch.
const observer = new MutationObserver(() => {});
observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
const t0 = performance.now();
let islands = 0;
for (const root of document.querySelectorAll("solid-island[data-island]")) {
  const n = root.dataset.island;
  const [name, props] = JSON.parse(document.querySelector(`script[data-island-props="${n}"]`).text);
  hydrate(() => createComponent(components[name], props), root, { renderId: `i${n}` });
  islands++;
}
const t1 = performance.now();
window.__res = { call: t1 - t0, done: t1, start, ready: t0, islands, mutations: observer.takeRecords().length };
observer.disconnect();
