// The islands page's interactive parts: bench/web/islands/solid.mjs's
// components, as templates. Compile with
// `node tools/tpl.mjs bench/web/islands/plasma/app/islands.tpl`.
namespace bench.islands

/// A counter: its label and count, with a button each way.
template Counter {
    <div class="counter">
        <button class="dec" ref={dec}>-</button>
        <span class="value">{label}: {count:i64}</span>
        <button class="inc" ref={inc}>+</button>
    </div>
}

/// A picker: a list of items, one of them chosen, and a button that adds one.
template Picker {
    <div class="picker">
        <ul>{...items}</ul>
        <button class="add" ref={add}>Add</button>
        <p class="chosen">Chosen: {chosen}</p>
    </div>
}

/// One of a picker's items: "selected" while it is the chosen one.
template PickerItem {
    <li class={selected?}>{label}</li>
}
