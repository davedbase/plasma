// A minimal DevTools client for headless Chrome (Node's built-in WebSocket;
// no dependencies), shared by the DOM lab and the hydration measure.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Every browser this run launched, closed on the way out even if a mode
// throws (an earlier `--dom` failure left a headless Chrome running).
export const browsers = new Set();

// Each browser's profile folder, removed once all of the browser's processes
// are gone. A browser runs in its own process group (`detached`) so that they
// can be waited for: its network service can write for a few ms after the
// main process exits, and a folder removed in that window came back with what
// it wrote. Folders piled up so, and whenever a run ended without close():
// 189 in /tmp, 3.4 GB.
const profiles = new Map();
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const removeFolder = (dir) => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
// Signals the browser's whole group; false once no process is left in it.
const signalGroup = (chrome, signal) => {
  try {
    process.kill(-chrome.pid, signal);
    return true;
  } catch {
    return false;
  }
};

// After the main process exits: up to 2 s for the rest of the group, then
// what is left is killed, and the folder goes.
async function release(chrome) {
  for (let t = 0; t < 400 && signalGroup(chrome, 0); t++) await sleep(5);
  if (signalGroup(chrome, "SIGKILL")) await sleep(100);
  const dir = profiles.get(chrome);
  profiles.delete(chrome);
  if (dir) removeFolder(dir);
}

// A run that exits, or is stopped by a signal, with browsers still open kills
// their groups and removes their folders itself. A run killed outright can't,
// but its browsers still exit with it: each holds a DevTools pipe to this
// process (--remote-debugging-pipe, otherwise unused) and quits when the pipe
// closes. Before that, three browsers outlived their runs by a day.
let guarded = false;
function guard() {
  if (guarded) return;
  guarded = true;
  const sweep = () => {
    if (!profiles.size) return;
    for (const chrome of profiles.keys()) signalGroup(chrome, "SIGKILL");
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100); // a moment for them to go
    for (const dir of profiles.values()) removeFolder(dir);
    profiles.clear();
  };
  process.once("exit", sweep);
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"])
    process.once(signal, () => {
      sweep();
      process.kill(process.pid, signal);
    });
}

export async function launch() {
  guard();
  const profile = mkdtempSync(join(process.env.PLASMA_TMP ?? tmpdir(), "plasma-lab-"));
  const chrome = spawn(
    "google-chrome",
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
      `--user-data-dir=${profile}`,
      "--remote-debugging-port=0",
      "--remote-debugging-pipe",
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"], detached: true }
  );
  browsers.add(chrome);
  profiles.set(chrome, profile);
  const released = new Promise((ok) =>
    chrome.once("exit", () => {
      browsers.delete(chrome);
      release(chrome).then(ok);
    })
  );
  const portFile = join(profile, "DevToolsActivePort");
  for (let i = 0; i < 200 && !existsSync(portFile); i++) await new Promise((r) => setTimeout(r, 50));
  if (!existsSync(portFile)) {
    chrome.kill();
    throw new Error("Chrome did not start");
  }
  const port = readFileSync(portFile, "utf8").split("\n")[0];
  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const ws = new WebSocket(pages.find((p) => p.type === "page").webSocketDebuggerUrl);
  await new Promise((ok, err) => {
    ws.onopen = ok;
    ws.onerror = err;
  });
  let id = 0;
  const waiting = new Map();
  const events = [];
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && waiting.has(msg.id)) {
      waiting.get(msg.id)(msg);
      waiting.delete(msg.id);
    } else if (msg.method) events.push(msg);
  };
  const send = (method, params = {}) =>
    new Promise((ok) => {
      const n = ++id;
      waiting.set(n, ok);
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails));
    return r.result?.result?.value;
  };
  const close = async () => {
    ws.close();
    chrome.kill();
    await released;
  };
  return { send, evaluate, close, events };
}

