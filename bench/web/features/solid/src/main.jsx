// The DOM host's features beyond templates, on Solid 2.0.4. The same page
// is built on Plasma (../plasma), and check.mjs drives both in headless
// Chrome and compares them after every step.
//   - A form: an input's value (read on `input`, written back as a
//     property), Enter on `keydown`, a checkbox's `checked` on `change` (not
//     delegated), a class object and a style object, focus through a ref, a
//     keyed list, a `disabled` attribute.
//   - <Dynamic> by tag name, with spread props (a handler among them) that
//     change without making the element again, and by component.
//   - A spread whose bag changes: props gone are taken off.
//   - A <Portal> into #modal-root, outside the app's root: its clicks reach
//     the handler of the section it sits in, as Solid's event delegation
//     walks on from a portal's place in the tree.
//   - A handler that calls preventDefault (a link that does not navigate)
//     and one that stops propagation (its section's handler does not run).
//   - Selects: a value whose option comes later, a `multiple` select's
//     value (a list), kept until its options come or the user changes it, a
//     `multiple` set on a select whose markup marks two options selected,
//     and an `xlink:href`.
import { createSignal, For, Show } from "solid-js";
import { render, Dynamic, Portal } from "@solidjs/web";

window.__log = [];
const log = (s) => window.__log.push(s);

const A = (props) => <em class="a">A {props.label}</em>;
const B = (props) => <strong class="b">B {props.label}</strong>;
const TAGS = ["h1", "h2", "button"];
const MANY = [["b", "d"], ["a", "c"], ["a", "e"]];
const letter = (n) => String.fromCharCode(97 + n);
const BAGS = [
  { title: "a", "data-x": "1", class: "s1", style: { color: "red" } },
  { title: "b", "aria-label": "lbl", class: "s2" },
];

function App() {
  let input;
  const [name, setName] = createSignal("");
  const [agree, setAgree] = createSignal(false);
  const [items, setItems] = createSignal([]);
  const [tag, setTag] = createSignal(0);
  const [count, setCount] = createSignal(0);
  const [comp, setComp] = createSignal(true);
  const [bag, setBag] = createSignal(0);
  const [open, setOpen] = createSignal(false);
  const [n, setN] = createSignal(0);
  const [pick] = createSignal("c");
  const [opts, setOpts] = createSignal(["a", "b"]);
  const [many, setMany] = createSignal(0);
  const [mopts, setMopts] = createSignal(["a", "b", "c"]);
  const [multi, setMulti] = createSignal(true);
  const [href, setHref] = createSignal("#one");
  return (
    <>
      <section class="form">
        <input
          class="name"
          ref={input}
          value={name()}
          onInput={(e) => setName(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || !name()) return;
            log("enter " + name());
            setItems([...items(), name()]);
            setName("");
          }}
        />
        <p class="echo">Hello, {name()}</p>
        <label>
          <input
            type="checkbox"
            class="agree"
            checked={agree()}
            onChange={(e) => {
              setAgree(e.currentTarget.checked);
              log("agree " + e.currentTarget.checked);
            }}
          />
          agree
        </label>
        <div class={{ status: true, ok: agree(), bad: !agree() }} style={{ color: agree() ? "green" : "red" }}>
          {agree() ? "yes" : "no"}
        </div>
        <button class="focus" onClick={() => input.focus()}>focus</button>
        <ul class="items">
          <For each={items()}>{(it) => <li>{it()}</li>}</For>
        </ul>
        <button class="clear" disabled={items().length === 0} onClick={() => setItems([])}>clear</button>
      </section>
      <section class="dyn">
        <button class="next" onClick={() => setTag((tag() + 1) % 3)}>next</button>
        <Dynamic
          component={TAGS[tag()]}
          class="dynamic"
          title={"t" + tag()}
          data-count={count()}
          onClick={() => {
            setCount(count() + 1);
            log("dynamic " + TAGS[tag()]);
          }}
        >
          dynamic {count()}
        </Dynamic>
        <button class="swap" onClick={() => setComp(!comp())}>swap</button>
        <Dynamic component={comp() ? A : B} label={"x" + count()} />
      </section>
      <section class="spread">
        <button class="bag" onClick={() => setBag(1 - bag())}>bag</button>
        <div {...BAGS[bag()]}>spread</div>
      </section>
      <section class="portal" onClick={() => log("section")}>
        <button
          class="open"
          onClick={() => {
            log("open " + !open());
            setOpen(!open());
          }}
        >
          open
        </button>
        <Show when={open()}>
          <Portal mount={document.getElementById("modal-root")}>
            <div class="modal">
              <button
                class="inside"
                onClick={() => {
                  log("inside");
                  setN(n() + 1);
                }}
              >
                inside {n()}
              </button>
            </div>
          </Portal>
        </Show>
      </section>
      <section class="flags" onClick={() => log("flags")}>
        <a
          class="link"
          href="#moved"
          onClick={(e) => {
            e.preventDefault();
            log("link");
          }}
        >
          link
        </a>
        <button
          class="stop"
          onClick={(e) => {
            e.stopPropagation();
            log("stop");
          }}
        >
          stop
        </button>
      </section>
      <section class="select">
        <select class="pick" value={pick()}>
          <For each={opts()}>{(o) => <option value={o}>{o}</option>}</For>
        </select>
        <button class="more" onClick={() => setOpts([...opts(), letter(opts().length)])}>more</button>
        <select class="many" multiple value={MANY[many()]}>
          <For each={mopts()}>{(o) => <option value={o}>{o}</option>}</For>
        </select>
        <button class="more-many" onClick={() => setMopts([...mopts(), letter(mopts().length)])}>more many</button>
        <button class="toggle" onClick={() => setMany((many() + 1) % 3)}>toggle</button>
        <select class="multi" multiple={multi()}>
          <option value="x" selected>x</option>
          <option value="y">y</option>
          <option value="z" selected>z</option>
        </select>
        <button class="multi-on" onClick={() => setMulti(!multi())}>multi</button>
        <svg class="icon"><use xlink:href={href()} /></svg>
        <button class="href" onClick={() => setHref(href() === "#one" ? "#two" : "#one")}>href</button>
      </section>
    </>
  );
}

render(() => <App />, document.getElementById("main"));
