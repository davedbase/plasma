// The server-components twin's client (Solid's examples/hackernews): the
// router, and Plasma's frames host (web/js/plasma-frames.js). There are no
// client components, so there is no Wasm: every screen is a server
// component, and a navigation calls the route's server function again
// (`GET /_frame/<path>`, server/server.blood's `hn_sc_frame`) and morphs the
// page's frame toward the markup it answers. Another screen is swapped in
// whole, and the one it replaces is kept, so going back within a minute
// puts it back with no request, the reader's collapsed threads still
// collapsed (Solid's example asks again, and builds the screen anew).
//
// As Solid's router does: the app's links and the history are intercepted;
// a link's call is made on intent (the pointer resting on it for 20 ms,
// focus, touch: the example's `intentPreload`), and an answer is fresh for
// a minute (Solid's answers are `public, max-age=60`, read again from the
// browser's cache; these are kept in memory); the old screen stays until
// the new one is in; a pushed navigation scrolls to the top; and the links
// to where the page is are marked (`data-active`, `aria-current="page"`),
// as the server marks them in the page.
//
// The script is in the page's head, after the stylesheet and without
// `defer`, so the parser waits for both (see server/server.blood). Its
// listeners are on the document at once; the frames are adopted when the
// page is parsed, and a link clicked before that is the browser's.
import { createFrames } from "../../../../web/js/plasma-frames.js";

const FRESH = 60000;
const frames = createFrames();
let frame = null;
const here = () => location.pathname + location.search;

// Calls made, by path: the answer, and when it was asked for.
const answers = new Map();
function ask(path) {
  const a = answers.get(path), t = performance.now();
  if (a !== undefined && t - a.at < FRESH) return a.p;
  const p = fetch("/_frame" + path).then(async (r) => ({
    fid: r.headers.get("x-plasma-fid") ?? "none",
    fa: decodeURIComponent(r.headers.get("x-plasma-fa") ?? ""),
    html: await r.text(),
  }));
  p.catch(() => answers.delete(path));
  answers.set(path, { at: t, p });
  return p;
}
// What each path's frame showed: its call, to put back.
const calls = new Map();

function mark(path) {
  const p = path.split("?")[0];
  for (const a of document.querySelectorAll("a[href]")) {
    const on = a.origin === location.origin && a.pathname === p;
    if (on === a.hasAttribute("data-active")) continue;
    if (on) {
      a.setAttribute("data-active", "");
      a.setAttribute("aria-current", "page");
    } else {
      a.removeAttribute("data-active");
      a.removeAttribute("aria-current");
    }
  }
}

let latest = 0;
async function go(path, push) {
  const n = ++latest;
  const c = calls.get(path);
  if (c === undefined || !frames.show(frame, c[0], c[1], FRESH)) {
    const a = await ask(path);
    if (n !== latest) return;
    calls.set(path, [a.fid, a.fa]);
    frames.render(frame, a.html, a.fid, a.fa);
  }
  mark(path);
  if (push) scrollTo(0, 0);
  window.__sc.shown = { path, at: performance.now() };
}

// The link an event is on, if it is one of the app's.
const anchor = (e) => {
  const a = e.target.closest?.("a[href]");
  if (!a || a.target || a.hasAttribute("download") || a.origin !== location.origin) return;
  return a;
};

document.addEventListener("click", (e) => {
  if (frame === null || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = anchor(e);
  if (!a) return;
  e.preventDefault();
  const path = a.pathname + a.search;
  if (path === here()) return;
  history.pushState(null, "", path);
  go(path, true);
});
addEventListener("popstate", () => frame !== null && go(here(), false));

// A link's call on intent, once per link until the pointer or focus moves
// elsewhere.
let timer, last;
const onIntent = (e) => {
  const move = e.type === "mousemove";
  if (move) clearTimeout(timer);
  const a = anchor(e);
  if (!a) return (last = undefined);
  if (last === a) return;
  const path = a.pathname + a.search;
  if (!move) {
    clearTimeout(timer);
    last = a;
    return path !== here() && ask(path);
  }
  timer = setTimeout(() => {
    last = a;
    if (path !== here()) ask(path);
  }, 20);
};
for (const t of ["focusin", "touchstart", "mousemove"]) document.addEventListener(t, onIntent, { passive: true });

function start() {
  frame = document.querySelector(".page > plasma-frame");
  calls.set(here(), [frame.dataset.fid, frame.dataset.fa ?? ""]);
  frames.adopt(document);
  // For bench/hackernews's checks.
  window.__sc = { frames, answers, ready: performance.now() };
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
else start();
