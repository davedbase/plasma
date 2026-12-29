// The morph's cases, run in the page by check.mjs: Plasma's frames host
// (web/js/plasma-frames.js) morphing a frame toward new markup, each case
// checked for the frame's markup after, the nodes it kept, and what it told
// the app of its slot occurrences. Then random trees, each morphed into
// another by Plasma's morph and by Solid's (@solidjs/web/frames/wire), which
// must both end as the new markup.
import { createFrames } from "../../../web/js/plasma-frames.js";
import { morph as solidMorph } from "@solidjs/web/frames/wire";

const log = [];
const frames = createFrames(null, {
  mount: (h, o, claim) => log.push(`mount ${o.id} ${o.props}${claim ? " claim" : ""}`),
  update: (h, o) => log.push(`update ${o.id} ${o.props}`),
  drop: (h, o) => log.push(`drop ${o.id}`),
});

const box = document.createElement("div");
document.body.append(box);
// A frame holding `html`, adopted as the page's are.
function frame(html, fid = "f", fa = "") {
  box.innerHTML = `<plasma-frame data-fid="${fid}"${fa ? ` data-fa="${fa}"` : ""} style="display:contents">${html}</plasma-frame>`;
  const f = box.firstChild;
  frames.adopt(box);
  return f;
}
const $ = (f, sel) => f.querySelector(sel);

const cases = [];
const test = (name, run) => cases.push([name, run]);
function expect(problems, what, got, want) {
  if (got !== want) problems.push(`${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
}

test("text and attributes take the new markup's, on the same nodes", (p) => {
  const f = frame(`<p class="a" title="t">one <b>two</b></p><img src="x.png" alt="">`);
  const para = $(f, "p"), b = $(f, "b"), img = $(f, "img");
  frames.render(f, `<p class="b" data-x="1">uno <b>dos</b></p><img src="y.png">`);
  expect(p, "markup", f.innerHTML, `<p class="b" data-x="1">uno <b>dos</b></p><img src="y.png">`);
  expect(p, "same p", $(f, "p"), para);
  expect(p, "same b", $(f, "b"), b);
  expect(p, "same img", $(f, "img"), img);
});

test("new nodes go in, left-over ones go, by position", (p) => {
  const f = frame(`<ul><li>a</li><li>b</li><li>c</li></ul>`);
  const [a, b] = f.querySelectorAll("li");
  frames.render(f, `<ul><li>a</li><li>b</li><li>c</li><li>d</li></ul>`);
  expect(p, "grown", f.innerHTML, `<ul><li>a</li><li>b</li><li>c</li><li>d</li></ul>`);
  frames.render(f, `<ul><li>a</li><li>b2</li></ul>`);
  expect(p, "shrunk", f.innerHTML, `<ul><li>a</li><li>b2</li></ul>`);
  const now = f.querySelectorAll("li");
  expect(p, "kept a", now[0], a);
  expect(p, "kept b", now[1], b);
});

test("an element with a _key follows it through a reorder", (p) => {
  const f = frame(`<ol><li _key="1">one</li><li _key="2">two</li><li _key="3">three</li></ol>`);
  const by = Object.fromEntries([...f.querySelectorAll("li")].map((li) => [li.getAttribute("_key"), li]));
  frames.render(f, `<ol><li _key="3">three</li><li _key="1">one!</li><li _key="4">four</li></ol>`);
  expect(p, "markup", f.innerHTML, `<ol><li _key="3">three</li><li _key="1">one!</li><li _key="4">four</li></ol>`);
  const now = f.querySelectorAll("li");
  expect(p, "3 kept", now[0], by[3]);
  expect(p, "1 kept", now[1], by[1]);
});

test("another tag is another element", (p) => {
  const f = frame(`<p>x</p>text<b>y</b>`);
  const b = $(f, "b");
  frames.render(f, `<div>x</div><b>y</b>`);
  expect(p, "markup", f.innerHTML, `<div>x</div><b>y</b>`);
  expect(p, "kept b", $(f, "b"), b);
});

test("a details' open is the browser's", (p) => {
  const f = frame(`<details open><summary>s</summary>x</details><details><summary>t</summary>y</details>`);
  const [a, b] = f.querySelectorAll("details");
  a.open = false; // the reader closed one
  b.open = true; // and opened the other
  frames.render(f, `<details open class="c"><summary>s</summary>x2</details><details><summary>t</summary>y2</details>`);
  expect(p, "first still closed", a.open, false);
  expect(p, "second still open", b.open, true);
  expect(p, "class", a.className, "c");
  expect(p, "text", a.lastChild.data, "x2");
});

test("data-preserve and a frame inside are left alone", (p) => {
  const f = frame(`<div data-preserve>client <i>own</i></div><plasma-frame data-fid="inner">inner</plasma-frame><p>a</p>`);
  const kept = $(f, "div"), inner = $(f, "plasma-frame");
  frames.render(f, `<div data-preserve>server</div><plasma-frame data-fid="inner">new inner</plasma-frame><p>b</p>`);
  expect(p, "markup", f.innerHTML, `<div data-preserve="">client <i>own</i></div><plasma-frame data-fid="inner">inner</plasma-frame><p>b</p>`);
  expect(p, "kept div", $(f, "div"), kept);
  expect(p, "kept frame", $(f, "plasma-frame"), inner);
  frames.render(f, `<div data-preserve>server</div><plasma-frame data-fid="other">other</plasma-frame><p>b</p>`);
  expect(p, "another inner call goes in whole", $(f, "plasma-frame").textContent, "other");
});

test("an occurrence keeps what the client put in it, and hears of new props", (p) => {
  log.length = 0;
  const f = frame(`<ul><li _key="a">A<!--s:pin:a {"on":false}--><button>client a</button><!--/s:pin:a--></li><li _key="b">B<!--s:pin:b {"on":true}--><button>client b</button><!--/s:pin:b--></li></ul>`);
  expect(p, "adopted", log.join("; "), `mount pin:a {"on":false} claim; mount pin:b {"on":true} claim`);
  const [ba, bb] = f.querySelectorAll("button");
  log.length = 0;
  // Reordered, a's props changed, b kept, c new: the server answers empty ranges.
  frames.render(f, `<ul><li _key="b">B<!--s:pin:b {"on":true}--><!--/s:pin:b--></li><li _key="a">A!<!--s:pin:a {"on":true}--><!--/s:pin:a--></li><li _key="c">C<!--s:pin:c--><!--/s:pin:c--></li></ul>`);
  expect(p, "markup", f.innerHTML, `<ul><li _key="b">B<!--s:pin:b {"on":true}--><button>client b</button><!--/s:pin:b--></li><li _key="a">A!<!--s:pin:a {"on":false}--><button>client a</button><!--/s:pin:a--></li><li _key="c">C<!--s:pin:c--><!--/s:pin:c--></li></ul>`);
  expect(p, "told", log.join("; "), `update pin:a {"on":true}; mount pin:c `);
  const [nb, na] = f.querySelectorAll("button");
  expect(p, "a's button", na, ba);
  expect(p, "b's button", nb, bb);
  log.length = 0;
  frames.render(f, `<ul><li _key="c">C<!--s:pin:c--><!--/s:pin:c--></li></ul>`);
  expect(p, "dropped, in page order", log.join("; "), `drop pin:b; drop pin:a`);
  expect(p, "markup after", f.innerHTML, `<ul><li _key="c">C<!--s:pin:c--><!--/s:pin:c--></li></ul>`);
});

test("an occurrence moves to another parent, and into new markup, with what it holds", (p) => {
  log.length = 0;
  const f = frame(`<div class="left"><!--s:card:1--><input value="typed"><!--/s:card:1--></div><div class="right"></div>`);
  const input = $(f, "input");
  input.value = "typed by the reader";
  log.length = 0;
  frames.render(f, `<div class="left"></div><div class="right"><!--s:card:1--><!--/s:card:1--></div>`);
  expect(p, "moved across", $(f, ".right input"), input);
  expect(p, "value kept", input.value, "typed by the reader");
  // Into a subtree the old markup has nothing like: grafted in.
  frames.render(f, `<section><h2>new</h2><p><!--s:card:1--><!--/s:card:1--></p></section>`);
  expect(p, "grafted", $(f, "section p input"), input);
  expect(p, "markup", f.innerHTML.replace(/<input[^>]*>/, "<input>"), `<section><h2>new</h2><p><!--s:card:1--><input><!--/s:card:1--></p></section>`);
  expect(p, "nothing told", log.join("; "), "");
});

test("another function is swapped in whole; the same answer is not applied again", (p) => {
  log.length = 0;
  const f = frame(`<p>feed</p><!--s:x--><b>x</b><!--/s:x-->`, "stories", "top");
  const para = $(f, "p");
  log.length = 0;
  frames.render(f, `<p>story</p><!--s:x--><!--/s:x-->`, "story", "1");
  expect(p, "swapped", $(f, "p") !== para, true);
  expect(p, "told", log.join("; "), "drop x; mount x ");
  expect(p, "named", `${f.dataset.fid} ${f.dataset.fa}`, "story 1");
  const now = $(f, "p");
  frames.render(f, `<p>story</p><!--s:x--><!--/s:x-->`, "story", "1");
  expect(p, "not again", $(f, "p"), now);
  frames.render(f, `<p>story two</p>`, "story", "2");
  expect(p, "other arguments morph", $(f, "p"), now);
  expect(p, "text", now.textContent, "story two");
});

test("going back to a swapped-out call puts its very nodes back, with no request", (p) => {
  const f = frame(`<details open><summary>thread</summary>text</details>`, "story", "1");
  const details = $(f, "details");
  details.open = false; // the reader's
  frames.render(f, `<p>feed</p>`, "stories", "top");
  const feed = $(f, "p");
  expect(p, "shown back", frames.show(f, "story", "1"), true);
  expect(p, "same details", $(f, "details"), details);
  expect(p, "reader's collapse kept", details.open, false);
  expect(p, "named", `${f.dataset.fid} ${f.dataset.fa}`, "story 1");
  // What went out is kept in turn, once.
  expect(p, "forward again", frames.show(f, "stories", "top"), true);
  expect(p, "same feed", $(f, "p"), feed);
  expect(p, "the current call", frames.show(f, "stories", "top"), true);
  frames.render(f, `<p>user</p>`, "user", "lxm");
  expect(p, "too old", frames.show(f, "stories", "top", -1), false);
  expect(p, "and gone", frames.show(f, "stories", "top"), false);
  // A fresh answer for the call shown again morphs into what it shows: the
  // same nodes, the reader's collapse still the browser's.
  frames.show(f, "story", "1");
  frames.render(f, `<details open=""><summary>thread</summary>text</details>`, "story", "1");
  expect(p, "morphed in", $(f, "details"), details);
  expect(p, "still collapsed", details.open, false);
});

test("content with slot occurrences is not kept: they are the client's, dropped with it", (p) => {
  const f = frame(`<p>a</p><!--s:pin--><b>x</b><!--/s:pin-->`, "a");
  log.length = 0;
  frames.render(f, `<p>b</p>`, "b");
  expect(p, "dropped", log.join("; "), "drop pin");
  expect(p, "not kept", frames.show(f, "a"), false);
});

test("the Wasm side's range: parent, start and end, the parent kept up when a morph moves it", (p) => {
  const host = { nodes: [] };
  let at = 0;
  const frames2 = createFrames(host, { mount: (h, o) => web_range((at += 3), h) });
  const { web_range } = frames2.imports().env;
  box.innerHTML = `<plasma-frame data-fid="f" style="display:contents"><ul><li><!--s:pin:1--><!--/s:pin:1--></li></ul></plasma-frame>`;
  const f = box.firstChild;
  frames2.adopt(box);
  const [parent, start, end] = host.nodes.slice(3, 6);
  expect(p, "parent", parent, $(f, "li"));
  expect(p, "start", start.data, "s:pin:1");
  expect(p, "end", end.data, "/s:pin:1");
  frames2.render(f, `<section><p><!--s:pin:1--><!--/s:pin:1--></p></section>`);
  expect(p, "moved", host.nodes[3], $(f, "section p"));
  expect(p, "same markers", host.nodes[4] === start && host.nodes[5] === end, true);
});

test("an svg's namespaced attribute", (p) => {
  const f = frame(`<svg><use xlink:href="#a"></use></svg>`);
  const use = $(f, "use");
  frames.render(f, `<svg><use xlink:href="#b"></use></svg>`);
  expect(p, "same use", $(f, "use"), use);
  expect(p, "href", use.getAttributeNS("http://www.w3.org/1999/xlink", "href"), "#b");
});

// ----- random trees ----------------------------------------------------------------

let seed = 7;
const rand = (n) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n);
const TAGS = ["div", "p", "span", "li", "b", "section"];
function tree(depth) {
  let s = "";
  for (let k = rand(5); k > 0; k--) {
    const r = rand(10);
    if (r < 3) s += ["a", "b", "c d", "e"][rand(4)];
    else if (r < 4) s += `<!--${rand(3)}-->`;
    else {
      const t = TAGS[rand(TAGS.length)];
      const attrs = (rand(3) === 0 ? ` class="c${rand(3)}"` : "") + (rand(4) === 0 ? ` _key="k${rand(4)}"` : "") + (rand(5) === 0 ? ` title="${rand(9)}"` : "");
      s += `<${t}${attrs}>${depth > 0 ? tree(depth - 1) : ""}</${t}>`;
    }
  }
  return s;
}
// Whether `f`'s children are the new markup's, as the parser makes it
// (adjacent text, a <p> closed early): node for node, attributes as a set
// (a morph sets the new ones on the old elements, in its own order).
const ends = (f, html) => {
  const t = document.createElement("template");
  t.innerHTML = html;
  const want = t.content.childNodes, got = f.childNodes;
  if (want.length !== got.length) return false;
  for (let i = 0; i < want.length; i++) if (!got[i].isEqualNode(want[i])) return false;
  return true;
};

window.__run = () => {
  const out = [];
  for (const [name, run] of cases) {
    const problems = [];
    try {
      run(problems);
    } catch (e) {
      problems.push(`threw ${e.stack}`);
    }
    out.push({ name, problems });
  }
  // Random pairs: both morphs end as the new markup.
  const rnd = { name: "1000 random trees morphed into others end as the new markup, by Plasma's morph and by Solid's", problems: [] };
  for (let i = 0; i < 1000; i++) {
    const a = tree(3), b = tree(3);
    const f = frame(a);
    frames.render(f, b);
    if (!ends(f, b)) rnd.problems.push(`plasma #${i}: ${JSON.stringify(a)} -> ${JSON.stringify(b)}: got ${JSON.stringify(f.innerHTML)}`);
    const g = frame(a);
    const t = document.createElement("template");
    t.innerHTML = b;
    solidMorph(g, t.content, null, new Map());
    if (!ends(g, b)) rnd.problems.push(`solid #${i}: got ${JSON.stringify(g.innerHTML)}`);
    if (rnd.problems.length > 4) break;
  }
  out.push(rnd);
  // Random trees with slot occurrences in them, each id once a tree: the
  // old ones hold client nodes, the new markup's are empty. Each id both
  // have keeps its nodes, wherever the new markup puts it; the others are
  // mounted or dropped.
  const slotted = { name: "1000 random trees with slot occurrences: each kept one keeps its nodes, the rest mounted or dropped", problems: [] };
  for (let i = 0; i < 1000 && slotted.problems.length < 5; i++) {
    const ids = [0, 1, 2, 3, 4, 5].filter(() => rand(2) === 0);
    const withSlots = (html, fill) => {
      // An occurrence before a random `<` (an element's start) or at the end.
      let out = html;
      for (const k of ids) {
        const at = [...out.matchAll(/<(?!\/|!)/g)].map((m) => m.index);
        const pos = at.length && rand(3) ? at[rand(at.length)] : out.length;
        out = out.slice(0, pos) + `<!--s:o:${k}--><!--/s:o:${k}-->` + out.slice(pos);
      }
      // Filled once all are placed: an occurrence is never in another's.
      if (fill) for (const k of ids) out = out.replace(`<!--s:o:${k}--><!--/s:o:${k}-->`, `<!--s:o:${k}--><i>${k}</i><!--/s:o:${k}-->`);
      return out;
    };
    const oldIds = ids.slice();
    const a = withSlots(tree(3), true);
    ids.splice(0, ids.length, ...[0, 1, 2, 3, 4, 5].filter(() => rand(2) === 0));
    const b = withSlots(tree(3), false);
    log.length = 0;
    const f = frame(a);
    const held = Object.fromEntries([...f.querySelectorAll("i")].map((n) => [n.textContent, n]));
    log.length = 0;
    frames.render(f, b);
    const problems = [];
    // Expected: the new markup with each kept occurrence's client node in it.
    let want = b;
    for (const k of ids) if (oldIds.includes(k)) want = want.replace(`<!--s:o:${k}--><!--/s:o:${k}-->`, `<!--s:o:${k}--><i>${k}</i><!--/s:o:${k}-->`);
    if (!ends(f, want)) problems.push(`markup: ${JSON.stringify(f.innerHTML)}, want ${JSON.stringify(want)}`);
    for (const k of ids) if (oldIds.includes(k)) {
      const n = held[k];
      if (!n.isConnected || !f.contains(n) || n.previousSibling?.data !== `s:o:${k}`) problems.push(`${k}'s node is not in its occurrence`);
    }
    const told = log.slice().sort().join("; ");
    const wantTold = [...ids.filter((k) => !oldIds.includes(k)).map((k) => `mount o:${k} `), ...oldIds.filter((k) => !ids.includes(k)).map((k) => `drop o:${k}`)].sort().join("; ");
    if (told !== wantTold) problems.push(`told ${JSON.stringify(told)}, want ${JSON.stringify(wantTold)}`);
    if (problems.length) slotted.problems.push(`#${i}: ${JSON.stringify(a)} -> ${JSON.stringify(b)}: ${problems.join("; ")}`);
  }
  out.push(slotted);
  return out;
};
