// The islands page's interactive parts, on Solid 2: the components the
// client hydrates, each on its own. Plasma's are plasma/app/islands.tpl and
// plasma/client/client.blood.
import { createSignal, For } from "solid-js";

/// A counter: its label and count, with a button each way.
export function Counter(props) {
  const [count, setCount] = createSignal(props.start);
  return (
    <div class="counter">
      <button class="dec" onClick={() => setCount(count() - 1)}>-</button>
      <span class="value">{props.label}: {count()}</span>
      <button class="inc" onClick={() => setCount(count() + 1)}>+</button>
    </div>
  );
}

/// A picker: a list of items, one of them chosen by a click, and a button
/// that adds one.
export function Picker(props) {
  const [items, setItems] = createSignal(props.items);
  const [chosen, setChosen] = createSignal(props.chosen);
  return (
    <div class="picker">
      <ul>
        <For each={items()}>{(item, i) => <li class={chosen() === i() ? "selected" : undefined} onClick={() => setChosen(i())}>{item}</li>}</For>
      </ul>
      <button class="add" onClick={() => setItems([...items(), `item ${items().length + 1}`])}>Add</button>
      <p class="chosen">Chosen: {items()[chosen()]}</p>
    </div>
  );
}

/// The components by the name the page gives each island.
export const components = { counter: Counter, picker: Picker };
