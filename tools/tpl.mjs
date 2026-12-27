#!/usr/bin/env node
// Plasma's template compiler: what Solid's compiler does for a component's
// markup, for Blood. A `.tpl` file holds templates written as HTML with
// named holes; each compiles into a Blood module beside it (`x.tpl` ->
// `x_tpl.blood`) with, per template:
//
//   - `T.template(mut d)`: the client's template and its holes' paths,
//     in the shape the server writes, so a claim finds every hole;
//   - `T` (a struct) and `T.at(slot)` / `T.stamp(mut d, tpl)`: each hole's
//     slot by name, in place of `slot + 3`;
//   - `T.write(mut h, ...)`: the server's markup with the holes' values,
//     escaped, and `T.write_after_<name>(mut h, ...)` after each children
//     hole, where the caller writes the children.
//
//   node tools/tpl.mjs FILE.tpl...           # compile
//   node tools/tpl.mjs --all                 # every .tpl in the repo
//   node tools/tpl.mjs --check --all         # fail if a module is not what its .tpl compiles to
//
// A file:
//
//   namespace bench.todomvc
//
//   /// A row of the list.
//   template Row {
//       <li class={cls?}>
//           <div class="view">
//               <input class="toggle" type="checkbox" ref={toggle}>
//               <label ref={label}>{title}</label>
//               <button class="destroy" ref={destroy}></button>
//           </div>
//           {...edit}
//       </li>
//   }
//
// Holes:
//
//   {name}          text (str); {name:u64}, {name:i64} a number
//   {...name}       where children go: the element's slot when it is the
//                   element's only child; else between two markers,
//                   `<!--$-->` and `<!--/-->`, as Solid's hydratable output
//                   marks an insert (a claim's walk steps over what the
//                   server wrote between them, as Solid's does), with
//                   `name` the end one (children go in before it),
//                   `name_start` the start one (a claim begins after it:
//                   `Dom.claim_after(name_parent, name_start)`) and
//                   `name_parent` the element
//   a={name}        an attribute's value (str); a={name?} Option<str>, left
//                   out for .None (as Solid leaves out undefined); a={name:bool}
//                   a boolean attribute
//   ref={name}      the element's slot, written nowhere
//
// Static attributes and text are copied as written: they are HTML, so `&`
// is written `&amp;`, and a literal `{` is `&#123;`. Whitespace is JSX's:
// text with a line break in it is trimmed line by line and joined with
// spaces, and whitespace only between tags is dropped.
//
// Text the HTML parser would merge into one node is kept apart, so that a
// claim finds each hole where the template has it: between two text parts
// (static text, a text hole), the client's template has a comment (`<!>`),
// and the server writes one (`<!---->`). Solid's hydratable output puts a
// text hole that is not its element's only child between two markers, as
// it does every insert; one comment between text parts is enough here, and
// none next to an element. A text hole whose value is empty leaves no text
// node in the server's markup; the host makes one when it claims the
// template (web/js/plasma-web.js).

import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

class TplError extends Error {}

// ----- the file ---------------------------------------------------------------

function parseFile(src, file) {
  const lines = src.split(/\r?\n/);
  let ns = null;
  const templates = [];
  let doc = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    if (t === "") { doc = []; continue; }
    if (t.startsWith("///")) { doc.push(t.slice(3).replace(/^ /, "")); continue; }
    if (t.startsWith("//")) continue;
    let m;
    if ((m = t.match(/^namespace\s+([A-Za-z_][\w.]*)$/))) { ns = m[1]; doc = []; continue; }
    if ((m = t.match(/^template\s+([A-Z][A-Za-z0-9_]*)\s*\{$/))) {
      const body = [];
      const start = i + 1;
      for (i++; i < lines.length && lines[i].trim() !== "}"; i++) body.push(lines[i]);
      if (i >= lines.length) throw new TplError(`${file}:${start}: template ${m[1]} has no closing "}" line`);
      templates.push({ name: m[1], doc, body: body.join("\n"), line: start });
      doc = [];
      continue;
    }
    throw new TplError(`${file}:${i + 1}: expected "namespace", "template Name {" or a comment`);
  }
  if (!ns) throw new TplError(`${file}: no namespace`);
  return { ns, templates };
}

// ----- the markup -----------------------------------------------------------------

function parseMarkup(src, where) {
  let p = 0;
  const fail = (msg) => {
    const line = src.slice(0, p).split("\n").length - 1;
    throw new TplError(`${where.file}:${where.line + line}: ${msg}`);
  };
  const ws = () => { while (p < src.length && /\s/.test(src[p])) p++; };
  const hole = () => {
    const end = src.indexOf("}", p);
    if (end < 0) fail("a hole has no closing }");
    const body = src.slice(p + 1, end).trim();
    p = end + 1;
    let m;
    if ((m = body.match(/^\.\.\.([A-Za-z_]\w*)$/))) return { kind: "insert", name: m[1] };
    if ((m = body.match(/^([A-Za-z_]\w*)(\?)?(?::(str|u64|i64|bool))?$/))) return { kind: "hole", name: m[1], optional: !!m[2], type: m[3] ?? "str" };
    fail(`a hole is {name}, {name:u64}, {name:i64}, {name?}, {name:bool} or {...name}: got {${body}}`);
  };
  const nodes = (close) => {
    const out = [];
    while (p < src.length) {
      if (src.startsWith("<!--", p)) {
        const end = src.indexOf("-->", p);
        if (end < 0) fail("a comment has no end");
        p = end + 3;
        continue;
      }
      if (src.startsWith("</", p)) {
        const m = src.slice(p).match(/^<\/([A-Za-z][\w-]*)\s*>/);
        if (!m) fail("a bad closing tag");
        if (m[1] !== close) fail(`</${m[1]}> closes nothing open${close ? ` (open: <${close}>)` : ""}`);
        p += m[0].length;
        return out;
      }
      if (src[p] === "<") { out.push(element()); continue; }
      if (src[p] === "{") {
        const h = hole();
        if (h.kind === "hole" && (h.optional || h.type === "bool")) fail(`{${h.name}${h.optional ? "?" : ":bool"}} is for attributes`);
        out.push(h);
        continue;
      }
      let q = p;
      while (q < src.length && src[q] !== "<" && src[q] !== "{") q++;
      out.push({ kind: "text", value: src.slice(p, q) });
      p = q;
    }
    if (close) fail(`<${close}> is not closed`);
    return out;
  };
  const element = () => {
    const m = src.slice(p).match(/^<([A-Za-z][\w-]*)/);
    if (!m) fail("a bad tag");
    p += m[0].length;
    const el = { kind: "el", tag: m[1].toLowerCase(), attrs: [], children: [], ref: null };
    for (;;) {
      ws();
      if (src.startsWith("/>", p)) { p += 2; return el; }
      if (src[p] === ">") {
        p++;
        if (!VOID.has(el.tag)) el.children = nodes(m[1]);
        return el;
      }
      const a = src.slice(p).match(/^[A-Za-z_:@][\w:.\-@]*/);
      if (!a) fail(`a bad attribute in <${el.tag}>`);
      p += a[0].length;
      const name = a[0];
      ws();
      if (src[p] !== "=") { el.attrs.push({ name, value: null }); continue; }
      p++;
      ws();
      if (src[p] === "{") {
        const h = hole();
        if (h.kind !== "hole" || h.type === "u64" || h.type === "i64") fail(`${name}={...} takes {name}, {name?} or {name:bool}`);
        if (name === "ref") {
          if (h.optional || h.type !== "str") fail("ref={name} takes a bare name");
          if (el.ref) fail(`<${el.tag}> has two refs`);
          el.ref = h.name;
        } else {
          el.attrs.push({ name, hole: h });
        }
        continue;
      }
      const q = src[p];
      if (q !== '"' && q !== "'") fail(`${name}= takes "value" or {hole}`);
      const end = src.indexOf(q, p + 1);
      if (end < 0) fail(`${name}'s value is not closed`);
      el.attrs.push({ name, value: src.slice(p + 1, end), quote: q });
      p = end + 1;
    }
  };
  const out = nodes(null);
  return out;
}

// JSX's whitespace: text with a line break is trimmed line by line and
// joined with spaces; whitespace-only text with a line break goes.
function jsxText(s) {
  if (!/[\r\n]/.test(s)) return s;
  const lines = s.split(/\r\n|\n|\r/);
  let last = -1;
  lines.forEach((l, i) => { if (/[^ \t]/.test(l)) last = i; });
  let out = "";
  lines.forEach((l, i) => {
    let t = l.replace(/\t/g, " ");
    if (i !== 0) t = t.replace(/^ +/, "");
    if (i !== lines.length - 1) t = t.replace(/ +$/, "");
    if (t) {
      if (i !== last) t += " ";
      out += t;
    }
  });
  return out;
}

function clean(list) {
  const out = [];
  for (const n of list) {
    if (n.kind === "text") {
      const v = jsxText(n.value);
      if (v !== "") out.push({ kind: "text", value: v });
    } else {
      if (n.kind === "el") n.children = clean(n.children);
      out.push(n);
    }
  }
  return out;
}

// ----- compiling ---------------------------------------------------------------------

const textLike = (n) => n.kind === "text" || (n.kind === "hole") || n.kind === "insert";

function compile(t, file) {
  const top = clean(parseMarkup(t.body.trim(), { file, line: t.line }));
  const els = top.filter((n) => n.kind === "el");
  if (els.length !== 1 || top.length !== 1) throw new TplError(`${file}:${t.line}: template ${t.name} must be one element`);
  const root = els[0];
  const names = new Map(); // name -> { kind, type, optional, node }
  const paths = []; // hole paths, in document order
  const fields = []; // [name, path index (-1: the root)]
  const add = (name, what) => {
    if (names.has(name)) throw new TplError(`${file}:${t.line}: template ${t.name} has two holes named ${name}`);
    if (name === "root") throw new TplError(`${file}:${t.line}: "root" is the template's own slot`);
    names.set(name, what);
  };

  // The client's template: static parts, a " " for each text hole, a
  // comment between text parts and for each children marker.
  let client = "";
  // The server's writer, as parts split at children holes: each part is a
  // list of [op, ...] in order.
  const parts = [{ after: null, ops: [] }];
  const raw = (s) => {
    const ops = parts[parts.length - 1].ops;
    if (ops.length && ops[ops.length - 1][0] === "raw") ops[ops.length - 1][1] += s;
    else ops.push(["raw", s]);
  };
  const op = (...o) => parts[parts.length - 1].ops.push(o);

  const visit = (el, path) => {
    // The element's slot: its own path, when anything needs it.
    const inserts = el.children.filter((c) => c.kind === "insert");
    const own = el.ref || el.attrs.some((a) => a.hole) || inserts.length > 0;
    let slot = -1;
    if (own && path !== null) {
      paths.push(path);
      slot = paths.length - 1;
    }
    if (el.ref) { add(el.ref, { kind: "ref" }); fields.push([el.ref, slot]); }
    client += `<${el.tag}`;
    raw(`<${el.tag}`);
    for (const a of el.attrs) {
      if (a.hole) {
        const h = a.hole;
        add(h.name, { kind: "attr", type: h.type, optional: h.optional });
        fields.push([h.name, slot]);
        if (h.type === "bool") op("bool", a.name, h.name);
        else if (h.optional) op("attr?", a.name, h.name);
        else op("attr", a.name, h.name);
      } else {
        const s = a.value === null ? ` ${a.name}` : ` ${a.name}=${a.quote}${a.value}${a.quote}`;
        client += s;
        raw(s);
      }
    }
    client += ">";
    raw(">");
    if (VOID.has(el.tag)) return;
    const only = el.children.length === 1 && el.children[0].kind === "insert";
    let index = 0;
    let prev = null;
    for (const c of el.children) {
      // A children hole between siblings has its own markers.
      const marked = (n) => n.kind === "insert" && !only;
      if (prev && textLike(prev) && textLike(c) && !marked(prev) && !marked(c)) {
        client += "<!>";
        raw("<!---->");
        index++;
      }
      if (c.kind === "text") {
        client += c.value;
        raw(c.value);
        index++;
      } else if (c.kind === "hole") {
        paths.push(path === null ? [index] : [...path, index]);
        add(c.name, { kind: "text", type: c.type });
        fields.push([c.name, paths.length - 1]);
        client += " ";
        op("text", c.name, c.type);
        index++;
      } else if (c.kind === "insert") {
        add(c.name, { kind: "insert" });
        if (only) {
          parts.push({ after: c.name, ops: [] });
          fields.push([c.name, slot]);
        } else {
          // Between two markers: the start one, for a claim to begin after
          // it (`Dom.claim_after`), and the end one, to insert before.
          add(`${c.name}_start`, { kind: "start" });
          add(`${c.name}_parent`, { kind: "parent" });
          paths.push(path === null ? [index] : [...path, index]);
          fields.push([`${c.name}_start`, paths.length - 1]);
          client += "<!--$-->";
          raw("<!--$-->");
          index++;
          parts.push({ after: c.name, ops: [] });
          paths.push(path === null ? [index] : [...path, index]);
          fields.push([c.name, paths.length - 1]);
          fields.push([`${c.name}_parent`, slot]);
          client += "<!--/-->";
          raw("<!--/-->");
          index++;
        }
      } else {
        visit(c, path === null ? [index] : [...path, index]);
        index++;
      }
      prev = c;
    }
    client += `</${el.tag}>`;
    raw(`</${el.tag}>`);
  };
  visit(root, null);
  return { name: t.name, doc: t.doc, client, paths, fields, parts, names };
}

// ----- Blood ----------------------------------------------------------------------------

const lit = (s) => '"' + s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\$/g, "$$$$").replace(/\n/g, "\\n") + '"';
const PARAM = { str: "str", u64: "u64", i64: "i64", bool: "bool" };

function emit(c) {
  const T = c.name;
  const out = [];
  const docs = c.doc.length ? [...c.doc.map((d) => `/// ${d}`.trimEnd()), "///"] : [];
  // The slots.
  out.push(...docs);
  out.push(`/// The slots of a stamped \`${T}\` (\`${T}.at\`, \`${T}.stamp\`): \`root\` is its element.`);
  out.push("@derive(Copy, Default)");
  out.push(`pub struct ${T} {`);
  out.push("    pub root: u32");
  for (const [n] of c.fields) out.push(`    pub ${n}: u32`);
  out.push("}");
  out.push("");
  out.push(`/// \`${T}\`'s template, in the shape \`${T}.write\` writes (once per \`Dom\`).`);
  out.push(`pub fn ${T}.template(mut d: plasma.web.Dom) -> plasma.web.Tpl {`);
  out.push(`    d.template(`);
  out.push(`        ${lit(c.client)},`);
  out.push(`        [${c.paths.map((p) => `[${p.join(", ")}]`).join(", ")}],`);
  out.push("    )");
  out.push("}");
  out.push("");
  out.push(`/// The slots of the stamp whose first slot is \`s\`.`);
  out.push("@inline(always)");
  out.push(`pub fn ${T}.at(s: u32) -> ${T} {`);
  const f = c.fields.map(([n, i]) => `${n}: ${i < 0 ? "s" : `s + ${i + 1}`}`);
  out.push(`    ${T} { root: s${f.length ? ", " + f.join(", ") : ""} }`);
  out.push("}");
  out.push("");
  out.push(`/// Stamp \`tpl\` (\`${T}.template\`'s), or claim the server's markup while hydrating.`);
  out.push("@inline(always)");
  out.push(`pub fn ${T}.stamp(mut d: plasma.web.Dom, tpl: plasma.web.Tpl) -> ${T} { ${T}.at(d.stamp(tpl)) }`);
  // The server's writers.
  c.parts.forEach((part, k) => {
    const params = [];
    for (const o of part.ops) {
      if (o[0] === "text") params.push(`${o[1]}: ${PARAM[o[2]]}`);
      else if (o[0] === "attr") params.push(`${o[2]}: str`);
      else if (o[0] === "attr?") params.push(`${o[2]}: Option<str>`);
      else if (o[0] === "bool") params.push(`${o[2]}: bool`);
    }
    const fn = k === 0 ? "write" : `write_after_${part.after}`;
    out.push("");
    if (k === 0) out.push(`/// \`${T}\`'s markup on the server${c.parts.length > 1 ? `, up to \`${c.parts[1].after}\`'s children` : ""}.`);
    else out.push(`/// \`${T}\`'s markup after \`${part.after}\`'s children${k + 1 < c.parts.length ? `, up to \`${c.parts[k + 1].after}\`'s` : ""}.`);
    out.push(`pub fn ${T}.${fn}(mut h: plasma.web.Html${params.length ? ", " + params.join(", ") : ""}) {`);
    for (const o of part.ops) {
      if (o[0] === "raw") out.push(`    h.raw(${lit(o[1])})`);
      else if (o[0] === "text") {
        if (o[2] === "str") out.push(`    h.text(${o[1]})`);
        else if (o[2] === "i64") out.push(`    h.int(${o[1]})`);
        else out.push(`    plasma.web.push_u64(mut h.out, ${o[1]})`);
      } else if (o[0] === "attr") {
        out.push(`    h.raw(${lit(` ${o[1]}="`)})`);
        out.push(`    h.attr_value(${o[2]})`);
        out.push(`    h.raw("\\"")`);
      } else if (o[0] === "attr?") out.push(`    h.attr(${lit(o[1])}, ${o[2]})`);
      else if (o[0] === "bool") out.push(`    if ${o[2]} { h.raw(${lit(` ${o[1]}`)}) }`);
    }
    out.push("}");
  });
  return out.join("\n");
}

export function compileFile(path) {
  const src = readFileSync(path, "utf8");
  const file = basename(path);
  const { ns, templates } = parseFile(src, file);
  if (!templates.length) throw new TplError(`${file}: no templates`);
  const body = templates.map((t) => emit(compile(t, file))).join("\n\n");
  const rel = relative(REPO, resolve(path));
  return `// Generated by tools/tpl.mjs from ${file}: edit that, then run \`node tools/tpl.mjs ${rel}\`.\nnamespace ${ns}\n\n${body}\n`;
}

export const outPath = (path) => join(dirname(path), basename(path, ".tpl") + "_tpl.blood");

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const check = args.includes("--check");
  const files = args.filter((a) => !a.startsWith("--"));
  // --all: every .tpl in the repo.
  if (args.includes("--all")) {
    const walk = (dir) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (e.name === "node_modules" || e.name.startsWith(".")) continue;
        const p = join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else if (e.name.endsWith(".tpl")) files.push(relative(process.cwd(), p));
      }
    };
    walk(REPO);
  }
  if (!files.length) {
    console.error("usage: node tools/tpl.mjs [--check] (--all | FILE.tpl...)");
    process.exit(2);
  }
  let stale = 0;
  for (const f of files) {
    let code;
    try {
      code = compileFile(f);
    } catch (e) {
      if (e instanceof TplError) { console.error(e.message); process.exit(1); }
      throw e;
    }
    const out = outPath(f);
    if (check) {
      if (!existsSync(out) || readFileSync(out, "utf8") !== code) { console.error(`${out}: not what ${f} compiles to`); stale++; }
    } else {
      writeFileSync(out, code);
      console.log(`${f} -> ${out}`);
    }
  }
  if (stale) process.exit(1);
  if (check) console.log(`ok: ${files.length} file(s) current`);
}
