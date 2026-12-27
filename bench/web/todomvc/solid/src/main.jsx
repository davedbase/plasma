// TodoMVC on Solid 2.0.4, to the TodoMVC spec and its markup
// (todomvc-app-css): a store of todos, a keyed <For> over the filtered
// ones, <Show> for the main section, the footer, the clear button and each
// row's edit input, routing by the location's hash. Nothing is persisted,
// so every load starts empty, as the benchmark wants.
import { createStore, createMemo, For, Show } from "solid-js";
import { render } from "@solidjs/web";

const ENTER = "Enter";
const ESCAPE = "Escape";

function App() {
  const [state, setState] = createStore({ todos: [], mode: "all", editing: -1 });
  let next = 0;
  const remaining = createMemo(() => state.todos.filter((t) => !t.done).length);
  const shown = createMemo(() =>
    state.mode === "active" ? state.todos.filter((t) => !t.done) : state.mode === "completed" ? state.todos.filter((t) => t.done) : state.todos
  );
  const route = () => setState((s) => { s.mode = location.hash.slice(2) || "all"; });
  window.addEventListener("hashchange", route);
  route();

  const add = (title) => setState((s) => { s.todos.push({ id: next++, title, done: false }); });
  const remove = (id) => setState((s) => { s.todos.splice(s.todos.findIndex((t) => t.id === id), 1); });
  const toggle = (id, done) => setState((s) => { s.todos.find((t) => t.id === id).done = done; });
  const toggleAll = (done) => setState((s) => { for (const t of s.todos) t.done = done; });
  const clearDone = () => setState((s) => { s.todos = s.todos.filter((t) => !t.done); });
  const edit = (id) => setState((s) => { s.editing = id; });
  const save = (id, title) => {
    if (state.editing !== id) return;
    const t = title.trim();
    setState((s) => {
      s.editing = -1;
      if (t) s.todos.find((x) => x.id === id).title = t;
      else s.todos.splice(s.todos.findIndex((x) => x.id === id), 1);
    });
  };
  const cancel = () => setState((s) => { s.editing = -1; });

  return (
    <section class="todoapp">
      <header class="header">
        <h1>todos</h1>
        <input
          class="new-todo"
          placeholder="What needs to be done?"
          onKeyDown={(e) => {
            const title = e.currentTarget.value.trim();
            if (e.key === ENTER && title) {
              add(title);
              e.currentTarget.value = "";
            }
          }}
        />
      </header>
      <Show when={state.todos.length > 0}>
        <section class="main">
          <input id="toggle-all" class="toggle-all" type="checkbox" checked={remaining() === 0} onInput={(e) => toggleAll(e.currentTarget.checked)} />
          <label for="toggle-all">Mark all as complete</label>
          <ul class="todo-list">
            <For each={shown()}>
              {(todo) => (
                <li class={{ completed: todo.done, editing: state.editing === todo.id }}>
                  <div class="view">
                    <input class="toggle" type="checkbox" checked={todo.done} onInput={(e) => toggle(todo.id, e.currentTarget.checked)} />
                    <label onDblClick={() => edit(todo.id)}>{todo.title}</label>
                    <button class="destroy" onClick={() => remove(todo.id)} />
                  </div>
                  <Show when={state.editing === todo.id}>
                    <input
                      class="edit"
                      value={todo.title}
                      ref={(el) => queueMicrotask(() => el.focus())}
                      onFocusOut={(e) => save(todo.id, e.currentTarget.value)}
                      onKeyUp={(e) => {
                        if (e.key === ENTER) save(todo.id, e.currentTarget.value);
                        else if (e.key === ESCAPE) cancel();
                      }}
                    />
                  </Show>
                </li>
              )}
            </For>
          </ul>
        </section>
        <footer class="footer">
          <span class="todo-count">
            <strong>{remaining()}</strong> {remaining() === 1 ? "item" : "items"} left
          </span>
          <ul class="filters">
            <li><a href="#/" class={{ selected: state.mode === "all" }}>All</a></li>
            <li><a href="#/active" class={{ selected: state.mode === "active" }}>Active</a></li>
            <li><a href="#/completed" class={{ selected: state.mode === "completed" }}>Completed</a></li>
          </ul>
          <Show when={state.todos.length > remaining()}>
            <button class="clear-completed" onClick={clearDone}>Clear completed</button>
          </Show>
        </footer>
      </Show>
    </section>
  );
}

render(() => <App />, document.getElementById("main"));
