// The probe page (../../ssr/page.jsx), hydrated on Solid 2: the timed call
// makes the data, as Plasma's does, then hydrates the server's page.
import { createSignal } from "solid-js";
import { hydrate } from "@solidjs/web";
import { Page, rows } from "../../ssr/page.jsx";

const main = document.getElementById("main");
// Hydration should write nothing: anything this records is a mismatch.
const observer = new MutationObserver(() => {});
observer.observe(main, { subtree: true, childList: true, attributes: true, characterData: true });
const t0 = performance.now();
const data = rows(1000);
const [selected, setSelected] = createSignal(5);
hydrate(() => <Page rows={data} selected={selected()} />, main);
const t1 = performance.now();
window.__res = { call: t1 - t0, done: t1, start: t0, ready: t0, mutations: observer.takeRecords().length };
observer.disconnect();
window.__select = setSelected;
