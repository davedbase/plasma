// The frames check's client component. Compile with
// `node tools/tpl.mjs bench/web/frames/plasma/pin.tpl`.
namespace bench.frames

/// A count the reader clicks up, in a slot occurrence.
template Pin {
    <button class="pin" type="button">{count:i64}</button>
}
