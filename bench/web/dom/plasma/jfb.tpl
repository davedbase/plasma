// js-framework-benchmark's keyed app: its page and a row. Compile with
// `node tools/tpl.mjs bench/web/dom/plasma/jfb.tpl`.
namespace bench.dom

/// The page: six buttons, and the table's body for the rows.
template Page {
    <div class="container">
        <div class="jumbotron"><div class="row">
            <div class="col-md-6"><h1>Plasma</h1></div>
            <div class="col-md-6"><div class="row">
                <div class="col-sm-6 smallpad"><button id="run" class="btn btn-primary btn-block" type="button" ref={run}>Create 1,000 rows</button></div>
                <div class="col-sm-6 smallpad"><button id="runlots" class="btn btn-primary btn-block" type="button" ref={runlots}>Create 10,000 rows</button></div>
                <div class="col-sm-6 smallpad"><button id="add" class="btn btn-primary btn-block" type="button" ref={add}>Append 1,000 rows</button></div>
                <div class="col-sm-6 smallpad"><button id="update" class="btn btn-primary btn-block" type="button" ref={update}>Update every 10th row</button></div>
                <div class="col-sm-6 smallpad"><button id="clear" class="btn btn-primary btn-block" type="button" ref={clear}>Clear</button></div>
                <div class="col-sm-6 smallpad"><button id="swaprows" class="btn btn-primary btn-block" type="button" ref={swaprows}>Swap Rows</button></div>
            </div></div>
        </div></div>
        <table class="table table-hover table-striped test-data"><tbody>{...rows}</tbody></table>
        <span class="preloadicon glyphicon glyphicon-remove" aria-hidden="true"></span>
    </div>
}

/// A row: its id, its label (a link that selects it), and a link that
/// removes it.
template Row {
    <tr>
        <td class="col-md-1">{id:u64}</td>
        <td class="col-md-4"><a ref={select}>{label}</a></td>
        <td class="col-md-1"><a ref={remove}><span class="glyphicon glyphicon-remove" aria-hidden="true"></span></a></td>
        <td class="col-md-6"></td>
    </tr>
}
