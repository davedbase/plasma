// Cross-runtime differential test for the async layer.
//   node diff.mjs <plasma-oracle-exe> [count] [first-seed]
// Generates programs, runs each on @solidjs/signals and on Plasma's
// interpreter, and compares the effect logs line by line.
// Each Solid run is its own process, so no state leaks between programs.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generate } from "./gen.mjs";

const [exe, countArg = "300", firstArg = "1"] = process.argv.slice(2);
const count = Number(countArg);
const first = Number(firstArg);
const dir = mkdtempSync(join(tmpdir(), "plasma-oracle-"));
// Solid's logs depend only on the program: kept between runs (ORACLE_CACHE
// names the folder; delete it after changing the generator or Solid).
const cache = process.env.ORACLE_CACHE;
if (cache) mkdirSync(cache, { recursive: true });

const programs = [];
const expected = [];
let halted = 0;
for (let s = first; s < first + count; s++) {
  const text = generate(s);
  const pf = join(dir, `p${s}.txt`);
  writeFileSync(pf, text);
  const cf = cache && join(cache, `s${s}.json`);
  let log;
  if (cf && existsSync(cf) && JSON.parse(readFileSync(cf, "utf8")).text === text) {
    log = JSON.parse(readFileSync(cf, "utf8")).log;
  } else {
    log = JSON.parse(execFileSync(process.execPath, [new URL("./solid-run.mjs", import.meta.url).pathname, pf], { encoding: "utf8" }));
    if (cf) writeFileSync(cf, JSON.stringify({ text, log }));
  }
  if (log.some(l => l.startsWith("HALT"))) {
    halted++;
    continue;
  }
  programs.push([s, text]);
  expected.push(log);
}

const file = join(dir, "programs.txt");
writeFileSync(file, programs.map(([, t]) => t).join("\n") + "\n");
const out = execFileSync(exe, [file], { encoding: "utf8", maxBuffer: 1 << 28 });
const got = out.split("== program\n").slice(1).map(b => b.trimEnd().split("\n").filter(Boolean));

let failed = 0;
const failing = [];
for (let i = 0; i < programs.length; i++) {
  const e = expected[i];
  const g = got[i] || [];
  const n = Math.max(e.length, g.length);
  let at = -1;
  for (let j = 0; j < n; j++) if (e[j] !== g[j]) { at = j; break; }
  if (at < 0) continue;
  failed++;
  failing.push(programs[i][0]);
  if (failed <= 3) {
    console.log(`seed ${programs[i][0]} differs at line ${at}:`);
    console.log(programs[i][1].split("\n").map(l => "  | " + l).join("\n"));
    const lo = Math.max(0, at - 6);
    console.log("  solid:  " + e.slice(lo, at + 4).join("  "));
    console.log("  plasma: " + g.slice(lo, at + 4).join("  "));
  }
}
if (failing.length) console.log(`failing: ${failing.join(" ")}`);
console.log(`${programs.length - failed}/${programs.length} programs match (${halted} skipped: Solid halted)`);
process.exit(failed ? 1 : 0);
