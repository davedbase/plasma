// The server side's JS half: runs a Plasma server module (a Blood cdylib
// whose page writer sends its parts out through one import) in any JS
// runtime with WebAssembly and web streams: Cloudflare Workers, Node, Deno,
// Bun. It has no Node APIs, so a Worker can bundle it as is.
//
// A Worker cannot compile Wasm from bytes at run time, so it imports the
// module (`import server from "./app.wasm"` gives a `WebAssembly.Module`)
// and passes that in; elsewhere, `WebAssembly.compile(bytes)` gives one.
// Instantiating is synchronous, so a Worker can do it, and the app's
// setup, in its global scope: that counts against the Worker's startup
// time, not each request's CPU time.
//
//   const app = instantiateServer(module, "hn_emit");
//   const handle = app.exports.hn_setup();
//   const [status, parts] = app.collect(() => app.withStr(url, (p, n) => app.exports.hn_render(handle, p, n, 0)));
//   return new Response(partsStream(parts), { status, headers: { "content-type": "text/html" } });

const encoder = new TextEncoder();

/**
 * Instantiate `module`, the page writer's parts going out through the
 * import `env[emit]`. `imports` adds any other imports it has.
 */
export function instantiateServer(module, emit, imports = {}) {
  let x;
  let parts = null;
  const env = {
    ...imports,
    // A part of the page, in Wasm memory: copied out at once, since the
    // next part reuses the buffer.
    [emit]: (at, len) => {
      if (!parts) throw new Error(`${emit} called outside collect()`);
      parts.push(new Uint8Array(x.memory.buffer, at >>> 0, len >>> 0).slice());
    },
  };
  x = new WebAssembly.Instance(module, { env }).exports;
  x.__wasm_call_ctors?.();

  /** Bytes into Wasm memory for one call `f(at, len)`, then freed. */
  const withBytes = (bytes, f) => {
    const at = x.blood_alloc(bytes.length || 1, 16) >>> 0;
    if (!at) throw new Error("blood_alloc failed");
    new Uint8Array(x.memory.buffer, at, bytes.length).set(bytes);
    try {
      return f(at, bytes.length);
    } finally {
      x.blood_free(at, bytes.length || 1);
    }
  };
  return {
    exports: x,
    withBytes,
    /** A string into Wasm memory as UTF-8 for one call `f(at, len)`, then freed. */
    withStr: (s, f) => withBytes(encoder.encode(s), f),
    /** Run `f`; answers its result and the parts it sent, in order. */
    collect(f) {
      if (parts) throw new Error("collect() is not reentrant");
      parts = [];
      try {
        const result = f();
        return [result, parts];
      } finally {
        parts = null;
      }
    },
  };
}

/**
 * A response body that sends `parts` (byte arrays) at once and, if `rest`
 * is given, waits for it (a promise of more parts: a streamed page's view)
 * and sends those after. Each part is its own chunk, so the runtime can
 * flush it as it comes.
 */
export function partsStream(parts, rest) {
  return new ReadableStream({
    async start(controller) {
      for (const p of parts) controller.enqueue(p);
      if (rest) {
        try {
          for (const p of await rest) controller.enqueue(p);
        } catch (e) {
          controller.error(e);
          return;
        }
      }
      controller.close();
    },
  });
}
