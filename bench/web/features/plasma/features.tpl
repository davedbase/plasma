// The features page's markup, as Solid's version writes it
// (../solid/src/main.jsx). Compile with
// `node tools/tpl.mjs bench/web/features/plasma/features.tpl`.
namespace bench.features

/// The form: the input and its echo, the checkbox and the status it sets,
/// the items and their clear button.
template Form {
    <section class="form">
        <input class="name" ref={input}>
        <p class="echo">Hello, {name}</p>
        <label><input type="checkbox" class="agree" ref={checkbox}>agree</label>
        <div class="status" ref={status}>{status_text}</div>
        <button class="focus" ref={focus}>focus</button>
        <ul class="items">{...items}</ul>
        <button class="clear" ref={clear}>clear</button>
    </section>
}

template Item {
    <li>{text}</li>
}

/// The two <Dynamic>s: by tag before the swap button, by component after it.
template Dyn {
    <section class="dyn">
        <button class="next" ref={next}>next</button>
        <button class="swap" ref={swap}>swap</button>
    </section>
}

template CompA {
    <em class="a">A {label}</em>
}

template CompB {
    <strong class="b">B {label}</strong>
}

template Spread {
    <section class="spread">
        <button class="bag" ref={bag}>bag</button>
        <div ref={target}>spread</div>
    </section>
}

/// The section the <Portal>'s events go on to.
template PortalSection {
    <section class="portal">
        <button class="open" ref={open}>open</button>
    </section>
}

/// The <Portal>'s content, in #modal-root.
template Modal {
    <div class="modal"><button class="inside" ref={inside}>inside {n:u64}</button></div>
}

template Flags {
    <section class="flags">
        <a class="link" href="#moved" ref={link}>link</a>
        <button class="stop" ref={stop}>stop</button>
    </section>
}
