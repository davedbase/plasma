// The server-rendering probe page: js-framework-benchmark's table with
// 1,000 rows, rendered to a string (no hydration keys).
import { For } from "solid-js";

const A = ["pretty", "large", "big", "small", "tall", "short", "long", "handsome", "plain", "quaint"];
const C = ["red", "yellow", "blue", "green", "pink", "brown", "purple", "brown", "white", "black"];
const N = ["table", "chair", "house", "bbq", "desk", "car", "pony", "cookie", "sandwich", "burger"];

export function rows(count) {
  const out = [];
  for (let i = 0; i < count; i++) out.push({ id: i + 1, label: `${A[i % 10]} ${C[(i * 7) % 10]} ${N[(i * 3) % 10]}` });
  return out;
}

export const Page = (props) => (
  <div class="container">
    <h1>SSR probe &amp; table</h1>
    <table class="table table-hover table-striped test-data">
      <tbody>
        <For each={props.rows}>
          {(row) => (
            <tr class={row.id === props.selected ? "danger" : undefined}>
              <td class="col-md-1">{row.id}</td>
              <td class="col-md-4"><a>{row.label}</a></td>
              <td class="col-md-1"><a><span class="glyphicon glyphicon-remove" aria-hidden="true" /></a></td>
              <td class="col-md-6" />
            </tr>
          )}
        </For>
      </tbody>
    </table>
  </div>
);
