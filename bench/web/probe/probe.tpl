// The probe page of bench/web/ssr/page.jsx. Compile with
// `node tools/tpl.mjs bench/web/probe/probe.tpl`.
namespace bench.probe

/// The page: the rows go in the table's body.
template Page {
    <div class="container">
        <h1>SSR probe &amp; table</h1>
        <table class="table table-hover table-striped test-data"><tbody>{...rows}</tbody></table>
    </div>
}

/// A row: its class is "danger" while it is the selected one.
template Row {
    <tr class={selected?}>
        <td class="col-md-1">{id:i64}</td>
        <td class="col-md-4"><a>{label}</a></td>
        <td class="col-md-1"><a><span class="glyphicon glyphicon-remove" aria-hidden="true"></span></a></td>
        <td class="col-md-6"></td>
    </tr>
}
