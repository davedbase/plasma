// The frames host with a Wasm client, run in the page by check.mjs: the
// counters of plasma/client.blood, one in each slot occurrence of a frame.
// The page's are claimed with no write to the DOM, a click counts up, and
// each later answer keeps, moves, mounts and drops them as the frames host
// tells the module. Each step is checked for the frame's markup, the
// counters' nodes and counts, and what the module holds.
import { createHost, withStr } from "../../../web/js/plasma-web.js";
import { createFrames } from "../../../web/js/plasma-frames.js";

const pin = (k, start, html = "") => `<!--s:pin:${k} {"start":${start}}-->${html}<!--/s:pin:${k}-->`;
const button = (n) => `<button class="pin" type="button">${n}</button>`;
// The page: as the server writes it, the client's markup in each range.
const PAGE = `<plasma-frame data-fid="list" data-fa="a-z" style="display:contents"><ul><li _key="a">A ${pin("a", 1, button(1))}</li><li _key="b">B ${pin("b", 2, button(2))}</li></ul></plasma-frame>`;

window.__runWasm = async () => {
  const problems = [];
  const expect = (what, got, want) => {
    if (got !== want) problems.push(`${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
  };
  document.body.innerHTML = PAGE;
  const f = document.querySelector("plasma-frame");
  const host = createHost(document.body);
  let x, app;
  const frames = createFrames(host, {
    mount: (h, o, claim) => withStr(x, o.props, (p, n) => x.fc_mount(app, h, claim ? 1 : 0, p, n)),
    update: (h) => x.fc_update(app, h),
    drop: (h) => x.fc_drop(app, h),
  });
  const module = await WebAssembly.compileStreaming(fetch("/frames_client.wasm"));
  x = new WebAssembly.Instance(module, frames.imports(host.imports)).exports;
  host.attach(x, (handler, data, fields) => withStr(x, fields, (p, n) => x.fc_event(app, handler, data, p, n)));
  app = x.fc_new();

  // Claimed: no write to the page.
  const observer = new MutationObserver(() => {});
  observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  const [a, b] = f.querySelectorAll("button");
  frames.adopt(document);
  expect("claimed without a write", observer.takeRecords().length, 0);
  observer.disconnect();
  expect("live after the claim", x.fc_live(app), 2);
  a.click();
  a.click();
  b.click();
  expect("a counted", a.textContent, "3");
  expect("b counted", b.textContent, "3");

  // A reorder, a new occurrence and new props: a and b keep their nodes
  // and counts; c is stamped into its range.
  frames.render(f, `<ul><li _key="b">B ${pin("b", 9)}</li><li _key="c">C ${pin("c", 5)}</li><li _key="a">A ${pin("a", 1)}</li></ul>`, "list", "z-a");
  const now = [...f.querySelectorAll("button")];
  expect("order", now.map((n) => n.parentNode.getAttribute("_key")).join(""), "bca");
  expect("b kept", now[0], b);
  expect("a kept", now[2], a);
  expect("a's count kept", a.textContent, "3");
  const c = now[1];
  expect("c mounted", c.textContent, "5");
  expect("c's place", c.previousSibling?.data, 's:pin:c {"start":5}');
  expect("props heard", Number(x.fc_updates(app)), 1);
  expect("live after the reorder", x.fc_live(app), 3);
  c.click();
  a.click();
  expect("c counts", c.textContent, "6");
  expect("a counts", a.textContent, "4");

  // a moved into new markup; b gone: its counter disposed and its node out.
  frames.render(f, `<section><p>${pin("a", 1)}</p></section><ul><li _key="c">C ${pin("c", 5)}</li></ul>`, "list", "c");
  expect("a moved", a.parentNode, f.querySelector("section p"));
  expect("b out", b.isConnected, false);
  expect("live after the drop", x.fc_live(app), 2);
  a.click();
  expect("a counts where it moved", a.textContent, "5");
  expect("markup", f.innerHTML, `<section><p>${pin("a", 1, button(5))}</p></section><ul><li _key="c">C ${pin("c", 5, button(6))}</li></ul>`);
  // Another function's answer: every counter goes, and the host's node
  // array lets go of their nodes.
  frames.render(f, `<p>none</p>`, "other");
  expect("live after the swap", x.fc_live(app), 0);
  expect("nodes let go", host.nodes.includes(a) || host.nodes.includes(c), false);
  expect("handles free", frames.occurrences.filter(Boolean).length, 0);
  return problems;
};
