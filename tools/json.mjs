#!/usr/bin/env node
// Plasma's JSON codegen: Transfusion readers and writers for Blood structs.
// seroval serializes any value it is given; Blood has no reflection at run
// time, so the code is written from the types instead. A file's structs
// that derive `std.Json` each get, in a module beside it (`x.blood` ->
// `x_json.blood`):
//
//   - `T.read_json(mut j)` and `T.read_json_list(mut j)`: read with the web
//     host's reader (`plasma.web.Json`): keys matched against the struct's,
//     what is not there skipped, a missing field left at its default;
//   - `T.parse_json(s)`, `T.parse_json_list(s)`: a whole text, none if it is
//     not that shape; `T.take_json(j)`, `T.take_json_list(j)`: the same from
//     a reader at the value (a Transfusion payload's);
//   - `T.write_json(mut h, v)`, `T.write_json_list(mut h, v)`: what the
//     reader reads back, for a page's payload (`Html.transfusion_begin`).
//
//   node tools/json.mjs FILE.blood...        # generate
//   node tools/json.mjs --all                # every file with a `// json:` line
//   node tools/json.mjs --check --all        # fail if a module is not what its file generates
//
// Field types: u64, i64, str, a struct of the file, `Option<...>` of those
// (null for `.None`) and `Vec<struct>`. `@std.Json(rename: "x")` names the
// key. A `Vec` field whose default is `[]` is left out when empty, as the
// reader takes none for it. A file is generated only if it has the line
// `// json: generate` (so `--all` finds it).
//
// What the page's markup already holds need not be sent twice. A field
// with `// json: held` on the line above it is left out by `T.write_json_held`
// (and so by the writers of whatever holds a T, which get `_held` variants
// too); the client puts it back from the markup.
//
// Each key is written with the punctuation around it, the quotes of the
// strings next to it included, so a record is a few copies and its values:
// a page writes thousands of these.

import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");

class GenError extends Error {}

// ----- the structs -------------------------------------------------------------

function parseFile(src, file) {
  const lines = src.split(/\r?\n/);
  let ns = null;
  const structs = [];
  let derive = false;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trim();
    let m;
    if (!ns && (m = t.match(/^namespace\s+([A-Za-z_][\w.]*)$/))) { ns = m[1]; continue; }
    if (t.startsWith("@derive(")) { derive = /\bstd\.Json\b/.test(t); continue; }
    if ((m = t.match(/^pub struct ([A-Z]\w*)\s*\{$/))) {
      const s = { name: m[1], fields: [], line: i + 1 };
      let rename = null, held = false;
      for (i++; i < lines.length && lines[i].trim() !== "}"; i++) {
        const f = lines[i].trim();
        if (f === "" || f.startsWith("///")) continue;
        if (/^\/\/\s*json:\s*held\b/.test(f)) { held = true; continue; }
        if (f.startsWith("//")) continue;
        let a;
        if ((a = f.match(/^@std\.Json\(\s*rename:\s*"([^"]*)"\s*\)$/))) { rename = a[1]; continue; }
        if (f.startsWith("@")) throw new GenError(`${file}:${i + 1}: an attribute this tool does not know: ${f}`);
        const fm = f.match(/^pub\s+([a-z_]\w*)\s*:\s*(.+?)\s*(?:=\s*(.+))?$/);
        if (!fm) throw new GenError(`${file}:${i + 1}: expected a field \`pub name: type\``);
        s.fields.push({ name: fm[1], key: rename ?? fm[1], type: parseType(fm[2], file, i + 1), def: fm[3] ?? null, held, line: i + 1 });
        rename = null;
        held = false;
      }
      if (derive) structs.push(s);
      derive = false;
      continue;
    }
    if (!t.startsWith("@") && !t.startsWith("//") && t !== "") derive = false;
  }
  if (!ns) throw new GenError(`${file}: no namespace`);
  return { ns, structs };
}

function parseType(s, file, line) {
  s = s.trim();
  let m;
  if (s === "u64" || s === "i64" || s === "str") return { k: s };
  if ((m = s.match(/^Option<(.+)>$/))) return { k: "option", of: parseType(m[1], file, line) };
  if ((m = s.match(/^Vec<(.+)>$/))) return { k: "vec", of: parseType(m[1], file, line) };
  if (/^[A-Z]\w*$/.test(s)) return { k: "struct", name: s };
  throw new GenError(`${file}:${line}: a type this tool does not write: ${s}`);
}

// ----- Blood ----------------------------------------------------------------------

const lit = (s) => '"' + s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\$/g, "$$$$") + '"';
const keysName = (T) => `${T.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toUpperCase()}_JSON_KEYS`;

function generate(ns, structs, file) {
  const byName = new Map(structs.map((s) => [s.name, s]));
  const check = (t, where) => {
    if (t.k === "struct" && !byName.has(t.name)) throw new GenError(`${file}:${where}: ${t.name} is not a struct of this file that derives std.Json`);
    if (t.k === "vec" && t.of.k !== "struct") throw new GenError(`${file}:${where}: a Vec of ${t.of.k}: only a Vec of structs is written`);
    if (t.k === "option" && (t.of.k === "option" || t.of.k === "vec")) throw new GenError(`${file}:${where}: an Option of an ${t.of.k}`);
    if (t.of) check(t.of, where);
  };
  for (const s of structs) {
    if (!s.fields.length) throw new GenError(`${file}:${s.line}: ${s.name} has no fields`);
    for (const f of s.fields) check(f.type, f.line);
    const first = s.fields[0];
    if (first.held || omittable(first)) throw new GenError(`${file}:${first.line}: ${s.name}'s first field is always written (it is neither held nor an empty-default Vec)`);
  }
  // Which structs hold a held field, themselves or through what they hold.
  const holds = new Map(structs.map((s) => [s.name, s.fields.some((f) => f.held)]));
  for (let changed = true; changed; ) {
    changed = false;
    for (const s of structs) {
      if (!holds.get(s.name) && s.fields.some((f) => inner(f.type).some((n) => holds.get(n)))) {
        holds.set(s.name, true);
        changed = true;
      }
    }
  }
  const out = [];
  // Which structs hold a list of themselves, directly or through others.
  const recursive = (s) => {
    const seen = new Set();
    const walk = (name) => {
      for (const f of byName.get(name).fields) {
        for (const n of inner(f.type)) {
          if (n === s.name) return true;
          if (!seen.has(n)) { seen.add(n); if (walk(n)) return true; }
        }
      }
      return false;
    };
    return walk(s.name);
  };
  for (const s of structs) out.push(reader(s, recursive), whole(s), writer(s, holds));
  return `// Generated by tools/json.mjs from ${basename(file)}: edit that, then run \`node tools/json.mjs ${relative(REPO, resolve(file))}\`.\nnamespace ${ns}\n\n${out.join("\n\n")}\n`;
}

const inner = (t) => (t.k === "struct" ? [t.name] : t.of ? inner(t.of) : []);
const omittable = (f) => f.type.k === "vec" && f.def !== null && f.def.trim() === "[]";

// A value of the type that a struct literal can start from.
function zero(t) {
  if (t.k === "u64" || t.k === "i64") return "0";
  if (t.k === "str") return '""';
  if (t.k === "option") return ".None";
  if (t.k === "vec") return "[]";
  return null;
}

function readExpr(t) {
  if (t.k === "u64") return "j.u64()";
  if (t.k === "i64") return "j.int()";
  if (t.k === "str") return "j.string()";
  if (t.k === "struct") return `${t.name}.read_json(mut j)`;
  if (t.k === "vec") return `${t.of.name}.read_json_list(mut j)`;
  return `if j.null() { .None } else { .Some(${readExpr(t.of)}) }`;
}

function reader(s, recursive) {
  const T = s.name;
  const out = [];
  out.push(`priv const ${keysName(T)}: [str; ${s.fields.length}] = [${s.fields.map((f) => lit(f.key)).join(", ")}]`);
  out.push("");
  out.push(`/// A \`${T}\` from \`j\`: its fields by key, a missing one at its default, others skipped.`);
  out.push(`pub fn ${T}.read_json(mut j: plasma.web.Json) -> ${T} {`);
  const req = s.fields.filter((f) => f.def === null).map((f) => {
    const z = zero(f.type);
    if (z === null) throw new GenError(`${T}.${f.name}: a struct field needs a default (\`= ...\`)`);
    return `${f.name}: ${z}`;
  });
  out.push(`    let v = ${T} { ${req.join(", ")} }`);
  out.push("    let more = j.object()");
  out.push("    while more {");
  out.push(`        let k = j.key(${keysName(T)})`);
  s.fields.forEach((f, i) => out.push(`        ${i === 0 ? "if" : "else if"} k == ${i} { v.${f.name} = ${readExpr(f.type)} }`));
  out.push("        else { j.skip() }");
  out.push("        more = j.more(125)");
  out.push("    }");
  out.push("    v");
  out.push("}");
  out.push("");
  out.push(`/// A list of \`${T}\`; none for \`null\`.`);
  // A type that holds a list of itself (a comment's replies) reads the
  // two in turn: the list's reader stays out of line, with the item's
  // inlined in it, as a hand-written pair would be. Left to itself, LLVM
  // keeps the item's out of line instead, and copies the list's loop into
  // each of its callers.
  if (recursive(s)) out.push("@inline(never)");
  out.push(`pub fn ${T}.read_json_list(mut j: plasma.web.Json) -> Vec<${T}> {`);
  out.push(`    let out: Vec<${T}> = []`);
  out.push("    let more = j.array()");
  out.push("    while more {");
  out.push(`        out.push(${T}.read_json(mut j))`);
  out.push("        more = j.more(93)");
  out.push("    }");
  out.push("    out");
  out.push("}");
  return out.join("\n");
}

function whole(s) {
  const T = s.name;
  const out = [];
  for (const [fn, ty, rd] of [["", T, "read_json"], ["_list", `Vec<${T}>`, "read_json_list"]]) {
    out.push(`/// \`s\` read whole as ${fn ? `a list of \`${T}\`` : `a \`${T}\``}: none if it is not that shape.`);
    out.push(`pub fn ${T}.parse_json${fn}(move s: str) -> Option<${ty}> {`);
    out.push("    let j = plasma.web.Json.new(move s)");
    out.push(`    let v = ${T}.${rd}(mut j)`);
    out.push("    if j.end() { .Some(v) } else { .None }");
    out.push("}");
    out.push("");
    out.push(`/// The same, from a reader at the value (a Transfusion payload's).`);
    out.push(`pub fn ${T}.take_json${fn}(move j: plasma.web.Json) -> Option<${ty}> {`);
    out.push(`    let v = ${T}.${rd}(mut j)`);
    out.push("    if j.end() { .Some(v) } else { .None }");
    out.push("}");
    if (!fn) out.push("");
  }
  return out.join("\n");
}

// The writer. `pending` is text not yet copied out: a key, its punctuation,
// a string's quotes; it is copied out just before a value is written, so
// that each copy carries as much as it can. A field written only sometimes
// (held, an empty list, an Option's two shapes) is a branch, and each arm
// starts with what was pending. When the arms end with different text
// pending, each arm copies its own out, with the next key (or the record's
// closing brace) in it if that is always written next.
function writer(s, holds) {
  const T = s.name;
  const n = s.fields.length;
  const call = (name, list, v) => {
    const fn = list ? "write_json_list" : "write_json";
    return holds.get(name) ? `${name}.${fn}_with(mut h, ${v}, held)` : `${name}.${fn}(mut h, ${v})`;
  };
  const flush = (st) => {
    if (st.pending) st.lines.push(`${st.ind}h.out.push_str(${lit(st.pending)})`);
    st.pending = "";
  };
  // A value whose key is pending already.
  const value = (st, t, v) => {
    if (t.k === "u64" || t.k === "i64") { flush(st); st.lines.push(`${st.ind}h.json_${t.k}(${v})`); }
    else if (t.k === "str") { st.pending += '"'; flush(st); st.lines.push(`${st.ind}h.json_chars(${v})`); st.pending = '"'; }
    else if (t.k === "struct") { flush(st); st.lines.push(`${st.ind}${call(t.name, false, v)}`); }
    else { flush(st); st.lines.push(`${st.ind}${call(t.of.name, true, v)}`); }
  };
  const prefix = (i) => (i === 0 ? "" : ",") + JSON.stringify(s.fields[i].key) + ":";
  const always = (f) => !f.held && !omittable(f) && f.type.k !== "option";
  // Arms run on copies of `st`; `then` is the text that always follows
  // the branch (the next key, "}"), or null if what follows is itself
  // written only sometimes. Answers whether `then` went into the arms.
  const arms = (st, list, then) => {
    const out = list.map((fill) => {
      const a = { pending: st.pending, lines: [], ind: st.ind + "    " };
      fill(a);
      return a;
    });
    if (out.every((a) => a.pending === out[0].pending)) {
      st.pending = out[0].pending;
      return [out, false];
    }
    for (const a of out) {
      if (then !== null) a.pending += then;
      flush(a);
    }
    st.pending = "";
    return [out, then !== null];
  };
  const matchOption = (st, t, v, name, then) => {
    const x = `x_${name}`;
    const [[some, none], fused] = arms(st, [(a) => value(a, t.of, x), (a) => { a.pending += "null"; }], then);
    st.lines.push(`${st.ind}match ${v} {`);
    st.lines.push(`${st.ind}    .Some(${x}) => {`, ...some.lines.map((l) => "    " + l), `${st.ind}    }`);
    st.lines.push(`${st.ind}    .None => {`, ...none.lines.map((l) => "    " + l), `${st.ind}    }`);
    st.lines.push(`${st.ind}}`);
    return fused;
  };
  const body = { pending: "{", lines: [], ind: "    " };
  let keyDone = false;
  let closed = false;
  for (let i = 0; i < n; i++) {
    const f = s.fields[i];
    const v = `v.${f.name}`;
    const key = keyDone ? "" : prefix(i);
    keyDone = false;
    // What always comes after this field: the next key, or the brace.
    const then = i + 1 === n ? "}" : always(s.fields[i + 1]) ? prefix(i + 1) : null;
    const conds = [];
    if (f.held) conds.push("!held");
    if (omittable(f)) conds.push(`${v}.len() != 0`);
    let fused = false;
    if (!conds.length && f.type.k !== "option") {
      body.pending += key;
      value(body, f.type, v);
      continue;
    }
    if (!conds.length) {
      body.pending += key;
      fused = matchOption(body, f.type, v, f.name, then);
    } else {
      // An Option inside the condition copies its own arms out.
      const fill = (a) => {
        a.pending += key;
        if (f.type.k === "option") matchOption(a, f.type, v, f.name, null);
        else value(a, f.type, v);
      };
      const [[yes, no], fz] = arms(body, [fill, () => {}], then);
      fused = fz;
      body.lines.push(`${body.ind}if ${conds.join(" && ")} {`, ...yes.lines, no.lines.length ? `${body.ind}} else {` : `${body.ind}}`);
      if (no.lines.length) body.lines.push(...no.lines, `${body.ind}}`);
    }
    if (fused) {
      if (i + 1 === n) closed = true;
      else keyDone = true;
    }
  }
  if (!closed) { body.pending += "}"; flush(body); }
  const out = [];
  const sig = (fn, extra) => `pub fn ${T}.${fn}(mut h: plasma.web.Html, v: ${T}${extra})`;
  const list = (fn, extra, each) => {
    out.push(`pub fn ${T}.${fn}(mut h: plasma.web.Html, v: [${T}]${extra}) {`);
    out.push('    h.out.push_str("[")');
    out.push("    for k in 0..v.len() {");
    out.push('        if k != 0 { h.out.push_str(",") }');
    out.push(`        ${each}`);
    out.push("    }");
    out.push('    h.out.push_str("]")');
    out.push("}");
  };
  if (holds.get(T)) {
    out.push(`/// A \`${T}\` as the reader reads it.`);
    out.push(`${sig("write_json", "")} { ${T}.write_json_with(mut h, v, false) }`);
    out.push("");
    out.push(`/// A \`${T}\` without what the page's markup holds (the fields marked \`json: held\`).`);
    out.push(`${sig("write_json_held", "")} { ${T}.write_json_with(mut h, v, true) }`);
    out.push("");
    out.push(`/// A \`${T}\`; with \`held\`, without the held fields.`);
    out.push(`${sig("write_json_with", ", held: bool")} {`, ...body.lines, "}");
    out.push("");
    out.push(`/// A list of \`${T}\`.`);
    out.push(`pub fn ${T}.write_json_list(mut h: plasma.web.Html, v: [${T}]) { ${T}.write_json_list_with(mut h, v, false) }`);
    out.push("");
    out.push(`/// A list of \`${T}\` without what the page's markup holds.`);
    out.push(`pub fn ${T}.write_json_list_held(mut h: plasma.web.Html, v: [${T}]) { ${T}.write_json_list_with(mut h, v, true) }`);
    out.push("");
    list("write_json_list_with", ", held: bool", `${T}.write_json_with(mut h, v[k], held)`);
  } else {
    out.push(`/// A \`${T}\` as the reader reads it.`);
    out.push(`${sig("write_json", "")} {`, ...body.lines, "}");
    out.push("");
    out.push(`/// A list of \`${T}\`.`);
    list("write_json_list", "", `${T}.write_json(mut h, v[k])`);
  }
  return out.join("\n");
}

// ----- the command ---------------------------------------------------------------

export function generateFile(path) {
  const src = readFileSync(path, "utf8");
  if (!/^\s*\/\/\s*json:\s*generate\b/m.test(src)) throw new GenError(`${path}: no \`// json: generate\` line`);
  const { ns, structs } = parseFile(src, path);
  if (!structs.length) throw new GenError(`${path}: no struct derives std.Json`);
  return generate(ns, structs, path);
}

export const outPath = (path) => join(dirname(path), basename(path, ".blood") + "_json.blood");

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const check = args.includes("--check");
  const files = args.filter((a) => !a.startsWith("--"));
  if (args.includes("--all")) {
    const walk = (dir) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (e.name === "node_modules" || e.name.startsWith(".") || e.name === "out") continue;
        const p = join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name.endsWith(".blood") && !e.name.endsWith("_json.blood") && /^\s*\/\/\s*json:\s*generate\b/m.test(readFileSync(p, "utf8"))) files.push(relative(process.cwd(), p));
      }
    };
    walk(REPO);
  }
  if (!files.length) {
    console.error("usage: node tools/json.mjs [--check] (--all | FILE.blood...)");
    process.exit(2);
  }
  let stale = 0;
  for (const f of files) {
    let code;
    try {
      code = generateFile(f);
    } catch (e) {
      if (e instanceof GenError) { console.error(e.message); process.exit(1); }
      throw e;
    }
    const out = outPath(f);
    if (check) {
      if (!existsSync(out) || readFileSync(out, "utf8") !== code) { console.error(`${out}: not what ${f} generates`); stale++; }
    } else {
      writeFileSync(out, code);
      console.log(`${f} -> ${out}`);
    }
  }
  if (stale) process.exit(1);
  if (check) console.log(`ok: ${files.length} file(s) current`);
}
