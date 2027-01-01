// Checks a running app: node tools/check-installed.mjs <folder for the screenshot>
// The app must be started with remote debugging on port 9333, see .github/workflows/build.yml.
import { mkdirSync, writeFileSync } from "node:fs";

const folder = process.argv[2] ?? "shots";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
setTimeout(() => {
  console.error("The app did not answer in time");
  process.exit(1);
}, 240_000);

let page;
while (!page) {
  try {
    const pages = await (await fetch("http://127.0.0.1:9333/json")).json();
    page = pages.find(({ type }) => type === "page");
  } catch {
    // Not started yet.
  }
  if (!page) await sleep(500);
}

const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve) => (socket.onopen = resolve));
const waiting = new Map();
const errors = [];
let id = 0;
socket.onmessage = ({ data }) => {
  const message = JSON.parse(data);
  if (message.id) waiting.get(message.id)(message.result);
  else if (message.method === "Runtime.exceptionThrown") errors.push(message.params.exceptionDetails.exception?.description);
};
const send = (method, params = {}) =>
  new Promise((resolve) => {
    waiting.set(++id, resolve);
    socket.send(JSON.stringify({ id, method, params }));
  });
const run = async (expression) => {
  const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description);
  return result.value;
};

await send("Runtime.enable");
// Build machines have no graphics card, and a small picture keeps the processor free for the rest.
await send("Emulation.setDeviceMetricsOverride", { width: 480, height: 300, deviceScaleFactor: 1, mobile: false });
while (!(await run(`!!document.querySelector(".stage.current .scene")`))) await sleep(300);
// Without a player there is no song, but the Rust side must answer.
const { playback } = await run(`window.__TAURI_INTERNALS__.invoke("snapshot")`);
if (!playback) throw new Error("No answer from the Rust side");
for (let key = 1; key <= 8; key++) {
  await run(`document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "${key}", bubbles: true, cancelable: true }))`);
  await sleep(1500);
  console.log("scene", await run(`document.querySelector(".stage.current .scene").className`));
}
const { data } = await send("Page.captureScreenshot", { format: "png" });
mkdirSync(folder, { recursive: true });
writeFileSync(`${folder}/app.png`, Buffer.from(data, "base64"));
if (errors.length > 0) throw new Error(errors.join("\n"));
console.log("The installed app works");
process.exit(0);
