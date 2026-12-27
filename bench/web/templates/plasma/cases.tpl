// The template compiler's cases, for bench/web/templates/check.mjs.
// Compile with `node tools/tpl.mjs bench/web/templates/plasma/cases.tpl`.
namespace bench.templates

/// Text holes: alone in an element, after and before static text, side by
/// side, numbers.
template Texts {
    <div class="texts">
        <b>{alone}</b>
        <span>Hello, {name}!</span>
        <i>{first}{last}</i>
        <em>{n:u64} items, {m:i64} left</em>
        <p>{tail}</p>
    </div>
}

/// Attributes: a value, an optional one, a boolean one; a ref.
template Attrs {
    <div class="attrs" title={tip?}>
        <input type="text" name={name} disabled={off:bool} ref={input}>
        <a href={href} class="link">{label}</a>
    </div>
}

/// Children: alone in an element, and between siblings; text holes after
/// a children region.
template Lists {
    <div class="lists">
        <ul>{...items}</ul>
        <p>before {...middle} after {note}</p>
        <section><h2>{heading}</h2>{...tail}</section>
    </div>
}

template Item {
    <li>{text}</li>
}

template Tag {
    <b>{text}</b>
}
