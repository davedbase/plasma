// The islands page on Solid 2's server: a page that is the server's markup
// (`<NoHydration>`) with islands in it that hydrate (`<Hydration>`), each in
// a wrapper of the app's own with its component's name and props in a
// payload after it, as Plasma's server writes them (web/islands.blood).
// Plasma's server writes the same page (plasma/server/page.blood).
import { createComponent } from "solid-js";
import { NoHydration, Hydration } from "@solidjs/web";
import { components } from "./islands.jsx";

/// The page's static table: this many rows, which no client draws.
export const ROWS = 200;
const A = ["pretty", "large", "big", "small", "tall", "short", "long", "handsome", "plain", "quaint"];
const C = ["red", "yellow", "blue", "green", "pink", "brown", "purple", "brown", "white", "black"];
const N = ["table", "chair", "house", "bbq", "desk", "car", "pony", "cookie", "sandwich", "burger"];
const rows = Array.from({ length: ROWS }, (_, i) => ({ label: `${A[i % 10]} ${C[(i * 7) % 10]} ${N[(i * 3) % 10]}`, count: (i * 37) % 100 }));

/// Island `n`: the component `name` with `props`, hydrated on its own. The
/// component is made as the client makes it (`createComponent`): a spread
/// (`<Comp {...props} />`) would take a hydration key on the server that
/// the client's does not.
function Island(props) {
  const Comp = components[props.name];
  const json = JSON.stringify([props.name, props.props]).replaceAll("<", "\\u003c");
  return (
    <>
      <solid-island data-island={props.n} style="display:contents">
        <Hydration id={`i${props.n}`}>
          {createComponent(Comp, props.props)}
        </Hydration>
      </solid-island>
      <script type="application/json" data-island-props={props.n} innerHTML={json} />
    </>
  );
}

export function Page() {
  return (
    <NoHydration>
      <main class="article">
        <h1>Islands &amp; static markup</h1>
        <p class="lede">The server writes this page. Only the counters and the picker hydrate; the rest is never claimed.</p>
        <Island n={0} name="counter" props={{ label: "Apples", start: 3 }} />
        <table class="stock">
          <thead>
            <tr><th>Item</th><th>Count</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr><td>{r.label}</td><td>{r.count}</td></tr>
            ))}
          </tbody>
        </table>
        <Island n={1} name="counter" props={{ label: "Pears", start: 7 }} />
        <p>Between the islands, more of the server's text.</p>
        <Island n={2} name="picker" props={{ items: ["red", "green", "blue"], chosen: 1 }} />
        <footer><p>Written on the server.</p></footer>
      </main>
    </NoHydration>
  );
}

export { renderToString, generateHydrationScript } from "@solidjs/web";
