// Runs one program file on @solidjs/signals and prints its log as JSON lines.
//   node solid-run.mjs <program-file>
import { readFileSync } from "node:fs";
import { runSolid } from "./gen.mjs";
const S = await import(new URL("../js/node_modules/@solidjs/signals/dist/prod/index.js", import.meta.url));
const log = await runSolid(readFileSync(process.argv[2], "utf8"), S);
process.stdout.write(JSON.stringify(log));
