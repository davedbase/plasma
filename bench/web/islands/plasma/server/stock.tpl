// The islands page's static table: the server writes it, and no client
// draws it. Compile with
// `node tools/tpl.mjs bench/web/islands/plasma/server/stock.tpl`.
namespace bench.islands.server

/// A row of the table.
template StockRow {
    <tr><td>{label}</td><td>{count:i64}</td></tr>
}
