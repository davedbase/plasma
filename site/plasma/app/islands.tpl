// The site's three islands. Compile with
// `node tools/tpl.mjs site/plasma/app/islands.tpl`.
namespace site

/// A reactive graph, live: signals a and b, memos sum (a + b) and parity
/// (of sum), and an effect on each memo. A node's class is set again each
/// time it runs, which replays its flash; its count says how often.
template Graph {
    <div class="graph">
        <div class="graph-scroll">
        <svg class="graph-svg" viewBox="0 0 720 300" role="img" aria-label="signals a and b feed memo sum, which feeds an effect and memo parity, which feeds another effect">
            <g class={eff_sum_cls}>
                <path class="edge" d="M330 150 C 380 150, 390 76, 452 76"/>
                <g transform="translate(520 76)">
                    <rect class="shape" x="-68" y="-30" width="136" height="60" rx="10"/>
                    <text class="kind" y="-40">effect</text>
                    <text class="val" y="6">sum = {eff_sum_val:i64}</text>
                    <text class="runs" y="50">runs {eff_sum_runs:i64}</text>
                </g>
            </g>
            <g class={eff_par_cls}>
                <path class="edge" d="M540 224 L 584 224"/>
                <g transform="translate(646 224)">
                    <rect class="shape" x="-62" y="-30" width="124" height="60" rx="10"/>
                    <text class="kind" y="-40">effect</text>
                    <text class="val" y="6">{eff_par_val}</text>
                    <text class="runs" y="50">runs {eff_par_runs:i64}</text>
                </g>
            </g>
            <g class={par_cls}>
                <path class="edge" d="M330 150 C 380 150, 400 224, 440 224"/>
                <g transform="translate(490 224)">
                    <path class="shape" d="M0 -40 L 50 0 L 0 40 L -50 0 Z"/>
                    <text class="kind" y="-50">memo parity</text>
                    <text class="val" y="6">{par_val}</text>
                    <text class="runs" y="60">runs {par_runs:i64}</text>
                </g>
            </g>
            <g class={sum_cls}>
                <path class="edge" d="M126 76 C 190 76, 210 150, 250 150"/>
                <path class="edge" d="M126 224 C 190 224, 210 150, 250 150"/>
                <g transform="translate(290 150)">
                    <path class="shape" d="M0 -40 L 40 0 L 0 40 L -40 0 Z"/>
                    <text class="kind" y="-50">memo sum</text>
                    <text class="val" y="6">{sum_val:i64}</text>
                    <text class="runs" y="60">runs {sum_runs:i64}</text>
                </g>
            </g>
            <g class={a_cls}>
                <g transform="translate(90 76)">
                    <circle class="shape" r="34"/>
                    <text class="kind" y="-44">signal a</text>
                    <text class="val" y="6">{a_val:i64}</text>
                    <text class="runs" y="54">writes {a_writes:i64}</text>
                </g>
            </g>
            <g class={b_cls}>
                <g transform="translate(90 224)">
                    <circle class="shape" r="34"/>
                    <text class="kind" y="-44">signal b</text>
                    <text class="val" y="6">{b_val:i64}</text>
                    <text class="runs" y="54">writes {b_writes:i64}</text>
                </g>
            </g>
        </svg>
        </div>
        <div class="graph-controls">
            <button class="btn" type="button" ref={a_inc}>a + 1</button>
            <button class="btn" type="button" ref={b_inc}>b + 2</button>
            <button class="btn" type="button" ref={both}>a + 1, b − 1</button>
        </div>
    </div>
}

/// A keyed list of cells (Solid's `<For>`): each cell is made once for its
/// key and kept while its key stays, however the list moves.
template Cells {
    <div class="cells">
        <ol class="cell-row" aria-label="cells, by key">{...items}</ol>
        <div class="cell-controls">
            <button class="btn" type="button" ref={add}>add</button>
            <button class="btn" type="button" ref={shuffle}>shuffle</button>
            <button class="btn" type="button" ref={reverse}>reverse</button>
            <button class="btn" type="button" ref={drop}>drop first</button>
        </div>
    </div>
}

/// One cell: its key, and a tilt of its own.
template Cell {
    <li class="cell" style={style}><span>{key:i64}</span></li>
}

/// The smallest island: a count, with a button each way.
template Counter {
    <div class="counter">
        <button class="btn" type="button" aria-label="minus one" ref={dec}>−</button>
        <output class="count">{count:i64}</output>
        <button class="btn" type="button" aria-label="plus one" ref={inc}>+</button>
    </div>
}
