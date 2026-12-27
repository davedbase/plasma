// Lists a Wasm module's largest functions by body size, with names from the
// name section (build without `strip` to keep it).
//   node wasm-funcs.mjs <module.wasm> [top=30]
import { readFileSync } from "node:fs";

const bytes = readFileSync(process.argv[2]);
const top = Number(process.argv[3] ?? 30);
let pos = 8;
const u32 = () => {
  let result = 0;
  let shift = 0;
  for (;;) {
    const b = bytes[pos++];
    result |= (b & 0x7f) << shift;
    if (!(b & 0x80)) return result >>> 0;
    shift += 7;
  }
};
const str = () => {
  const n = u32();
  const s = bytes.subarray(pos, pos + n).toString("utf8");
  pos += n;
  return s;
};
let imported = 0;
const sizes = [];
const names = new Map();
const sections = [];
while (pos < bytes.length) {
  const id = bytes[pos++];
  const len = u32();
  const end = pos + len;
  sections.push([id, len]);
  if (id === 2) {
    for (let n = u32(); n > 0; n--) {
      str();
      str();
      const kind = bytes[pos++];
      if (kind === 0) imported++, u32();
      else if (kind === 1) pos++, (bytes[pos++] & 1 ? (u32(), u32()) : u32());
      else if (kind === 2) (bytes[pos++] & 1 ? (u32(), u32()) : u32());
      else if (kind === 3) pos += 2;
    }
  } else if (id === 10) {
    for (let n = u32(); n > 0; n--) {
      const size = u32();
      sizes.push(size);
      pos += size;
    }
  } else if (id === 0 && str() === "name") {
    while (pos < end) {
      const sub = bytes[pos++];
      const subLen = u32();
      const subEnd = pos + subLen;
      if (sub === 1) for (let n = u32(); n > 0; n--) names.set(u32(), str());
      pos = subEnd;
    }
  }
  pos = end;
}
const rows = sizes.map((size, i) => [size, names.get(i + imported) ?? `func${i + imported}`]);
rows.sort((a, b) => b[0] - a[0]);
const total = sizes.reduce((a, b) => a + b, 0);
console.log(`code: ${total} bytes in ${sizes.length} functions; sections: ${sections.map(([id, len]) => `${id}:${len}`).join(" ")}`);
for (const [size, name] of rows.slice(0, top)) console.log(`${String(size).padStart(7)}  ${name}`);
