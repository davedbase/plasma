// TodoMVC's markup (todomvc-app-css). Compile with
// `node tools/tpl.mjs bench/web/todomvc/plasma/todo.tpl`.
namespace bench.todomvc

/// The app: the main section and the footer go in after the header.
template Todoapp {
    <section class="todoapp">
        <header class="header">
            <h1>todos</h1>
            <input class="new-todo" placeholder="What needs to be done?" ref={input}>
        </header>
    </section>
}

/// The list, with the toggle-all checkbox.
template Main {
    <section class="main">
        <input id="toggle-all" class="toggle-all" type="checkbox" ref={toggle_all}>
        <label for="toggle-all">Mark all as complete</label>
        <ul class="todo-list">{...todos}</ul>
    </section>
}

/// The count, the filters; the clear button goes in at the end.
template Footer {
    <footer class="footer">
        <span class="todo-count"><strong>{count:u64}</strong>{left}</span>
        <ul class="filters">
            <li><a href="#/" ref={all}>All</a></li>
            <li><a href="#/active" ref={active}>Active</a></li>
            <li><a href="#/completed" ref={completed}>Completed</a></li>
        </ul>
    </footer>
}

template Clear {
    <button class="clear-completed">Clear completed</button>
}

/// A todo; its edit input goes in at the end while it is edited.
template Row {
    <li>
        <div class="view">
            <input class="toggle" type="checkbox" ref={toggle}>
            <label ref={label}>{title}</label>
            <button class="destroy" ref={destroy}></button>
        </div>
    </li>
}

template Edit {
    <input class="edit">
}
