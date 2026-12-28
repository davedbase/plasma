# Transfusion

[Back to the README](../README.md) · [Measured against seroval](benchmarks.md#transfusion-against-seroval)

Transfusion is Plasma's hydration data: its counterpart of [seroval](https://github.com/lxsmnsyc/seroval), the serializer Solid uses to send what a server render read to the client that hydrates it. It lives in `web/transfusion.blood`, with its JS half in `web/js/plasma-web.js`.

## Why it exists

A page that stays live after hydration needs its data in the client: the components re-run over it, lists diff it, and a query cache serves it to the next navigation without fetching again. Solid gets this by serializing every resource the render read into the page (`_$HY.r[key]`, written by seroval), and its client seeds its `query` cache from it.

Seroval writes JavaScript: a script that rebuilds the JS objects, references and promises included. Plasma's components and data live in Wasm, so a port of seroval would rebuild JS objects only to copy them into Wasm. Transfusion keeps what seroval does for hydration and drops what Wasm has no use for:

| | seroval (Solid) | Transfusion (Plasma) |
|---|---|---|
| In the page | a script that rebuilds the data | inert `<script type="application/json">`, one per key |
| Read by | the JS engine, running it | Wasm, straight into the app's types; nothing in the page runs |
| Keyed by | query key (`_$HY.r["stories[\"top\",1]"]`) | any string, usually the query's (the hackernews app uses the API path) |
| Shared references | kept (`$R[n]`) | none to keep: Blood values are not shared |
| What is sent | the resource as the query returned it | the app's typed record: a field it doesn't have isn't sent, fields at their default can be left out, and so can what the markup already shows (the client reads it from there) |
| Escaping | every `<` as `\x3C` | `</script` (any case), `<!`, and what is not ASCII (`\uXXXX`); HTML in the data is otherwise the same bytes as in the markup |
| Streaming | chunks as promises resolve | each payload is its own script, sent when its data is ready |

## On the server

Write the payload after the markup it belongs to, with the same `Html` buffer:

```blood
hn.story_view(mut h, story)                // the markup
h.transfusion_begin("/api/item/30186326")  // <script type="application/json" data-transfusion="...">
h.out.push_str("{\"id\":")
h.json_u64(story.id)
h.out.push_str(",\"title\":\"")
h.json_chars(story.title)                  // inside the quotes, escaped
h.out.push_str("\"}")                     // ...the rest of the record
h.transfusion_end()                        // </script>
```

- `json_str(s)` writes a quoted JSON string. `json_chars(s)` writes only what goes between the quotes, so a writer can put the quotes in with the key next to them (each small write is a call and a copy, and a page makes thousands).
- `json_u64(n)` and `json_i64(n)` write numbers.
- `json_chars` copies a string in whole and searches the copy 16 bytes at a time for anything that needs escaping (`std.bytes.find_stop_nibble`). It writes the string again only from the first such byte, so most strings cost one copy.

### Generated readers and writers

An app need not write these by hand. Seroval serializes whatever value it is given; Blood has no reflection at run time, so `tools/json.mjs` writes the code from the types instead. A file that has the line `// json: generate` gets, for each of its structs that derives `std.Json`, a module beside it (`data.blood` -> `data_json.blood`):

| Generated | Does |
|---|---|
| `T.write_json(mut h, v)`, `T.write_json_list(mut h, v)` | the payload: each key with the punctuation around it, as above |
| `T.read_json(mut j)`, `T.read_json_list(mut j)` | read it back with `plasma.web.Json`: keys matched against the struct's, others skipped, a missing field left at its default |
| `T.parse_json(s)`, `T.take_json(j)` (and `_list`) | a whole text, or a payload's value (`Transfusion.take`): none if it is not that shape |
| `T.write_json_held(mut h, v)` | without the fields marked `// json: held`: what the page's markup already holds (see below) |

- Fields can be u64, i64, str, a struct of the file, an `Option` of those (`null` for `.None`) and a `Vec` of structs.
- `@std.Json(rename: "type")` names the key, and a `Vec` whose default is `[]` is left out when empty.
- The hackernews app's stories, comments and users are generated this way (`bench/hackernews/plasma/app/data.blood`). Their payloads are the same bytes the hand-written writers gave, and a test checks that every fixture survives the round trip.
- `node tools/json.mjs --check --all` fails if a generated module is stale.

## In the browser

```js
import { createHost, transfusion, withParts } from "plasma-web.js";
// [key, text, key, text, ...]: every data-transfusion script's text, as the server wrote it.
const parts = transfusion();
// Into Wasm memory as UTF-8, a NUL after each, for the hydrate call (bench/hackernews/plasma/client.js).
app = withStr(here(), (p, n) => withParts(x, parts, (q, m) => x.hn_hydrate(p, n, q, m, pending, now())));
```

```blood
// From hn_hydrate (bench/hackernews/plasma/client/client.blood):
let tf = plasma.web.Transfusion.read(std.text.from_utf8_lossy(transfusion))
let data = match tf.take(key) {
    .Some(j) => data_from(shape_of(key), move j),  // j: a plasma.web.Json at the value
    .None => Data.Missing,                         // no payload: the route had no data
}
```

- **Indexing.** `Transfusion.read(text)` indexes the gathered text by its NULs, 64 bytes at a time, without reading any value. `take(key)` answers a `plasma.web.Json` reader at that key's value. A key is taken once, as Solid's hydration takes each key once. No payload holds a NUL: JSON escapes it, and the HTML parser takes it out of a script's text.
- **Encoding.** A payload is ASCII, since the server writes the rest as `\uXXXX`. The browser then holds its text one byte a character, and `withParts` encodes it into Wasm memory in one pass: 30 µs for the story's whole payload (603 KB, content included). With even one wider character, the browser holds the whole text two bytes a character, and encoding it takes 0.7 ms in Node. It takes 1.4 ms if the parts are first joined into one string, which V8 copies flat before encoding.
- **Copies.** The last payload taken gets the text itself; others copy only their own value.
- **The reader.** `plasma.web.Json` reads objects of known keys (`j.key(["id", "title"])` answers an index, trying the key after the last one first, since a writer writes an object's keys in one order), strings, integers, arrays (`null` counts as an empty one), `null`, and `skip` for anything else. It finds a string's end 64 bytes at a time and copies the runs between its escapes whole. It reads the hackernews story's whole payload (603 KB, content included) in 1.1 ms, with no tokens or tables in between; V8's `JSON.parse` of the same text takes 1.0 ms, making JS objects. It is a tenth of the size of the derived `std.json` decoders in a client's Wasm.

## What the markup already holds

The hackernews story's payload was mostly the comments' content: 474 KB of its 603 KB, sent again right below the same content in the markup. The story's page now leaves that field out, and the client reads it from the comments' nodes:

```blood
hn.Story.write_json_held(mut h, story)  // the payload: every field but each comment's content
```

```js
// client.js: each comment's content as its node holds it, in the payload's order.
withParts(x, held(), (h, k) => x.hn_held(app, h, k));
```

```blood
// hn_held (client.blood): one piece per comment into the story's cache entry.
hn.fill_held(mut story, plasma.web.Pieces.read(text))
```

- **Not on the way to a live page.** Hydration needs only the tree's shape: it claims every row over the server's nodes. Only showing the story again from the cache needs the text. So `client.js` reads it once the page is idle, or before the first navigation if that comes first, and hydration does not wait for it.
- **Checked.** The pieces go in the payload's order (a comment, then its replies), walked by the view's shape, so no comment's own HTML can be taken for one. If they are not one for one, the cache entry is not served again, and the story's next visit fetches it.
- **What comes back** is the browser's serialization of the content (`innerHTML`), not the server's bytes: the same DOM, but `&#x27;` comes back as `'`. Nothing compares the text; a part is drawn again when its data changes.
- `plasma.web.Pieces` is the reader for any such field: NUL-separated pieces, in the order the payload lists the values they fill.

What it saved on the story page:

- The payload went from 603 KB to 129 KB (21.6 KB with brotli), and the page as sent from 255.7 KB to 205.3 KB.
- The server's render went from 1.42 ms to 0.97 ms, and the hydrate call from 5.2 ms to 3.6 ms.
- Streamed in place at 100 ms latency, the page hydrates at 236 ms, against 319 ms before.
- The idle task takes 6.6 ms (median), most of it the browser serializing 1,406 comments' HTML for the first time.
