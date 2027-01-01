/**
 * A pretend player for working on the interface in a browser: `npm run dev`, then for example
 * http://127.0.0.1:1450/?scene=vinyl&at=20&cover=2 or &lyrics=missing or #overlay.
 */
import type { Backend, Events, Line } from "./ipc";

const query = new URLSearchParams(location.search);
const LENGTH = 100_000;
const BEAT_MS = 520;

const TEXT: [number, number, string][] = [
  [5, 8.4, "Streetlights hum in a minor key"],
  [9, 12, "I drew a map to the edge of sleep"],
  [12.4, 14.2, "Run"],
  [14.6, 18, "Run until the morning finds you"],
  [18.4, 21.5, "Every window is a small bright sea"],
  [22, 25.4, "And we were waiting for the rain"],
  [26, 29, "Set the static on fire"],
  [29.5, 32.5, "Let the satellites fall"],
  [33, 36, "I can hear your heart through the wire"],
  [36.5, 39.5, "Like a light in the hall"],
  [50, 53, "Paper wings and a frozen sky"],
  [53.5, 56.5, "Something in the signal broke"],
  [57, 60, "夜の海に声を投げた"],
  [60.5, 65, "Tell me what the static said when all the stations went to bed"],
  [66, 69, "Set the static on fire"],
  [69.5, 72.5, "Let the satellites fall"],
  [73, 76, "I can hear your heart through the wire"],
  [76.5, 79.5, "Like a light in the hall"],
  [80, 83, "Oh, dance until the dark is gone"],
];

const lines: Line[] = TEXT.map(([from, to, text], i) => {
  const parts = text.match(/\S+\s*/g)!;
  const step = ((to - from) * 1000) / parts.length;
  // Every third line has no word times, as in many real lyrics.
  const words = i % 3 === 2 ? [] : parts.map((part, j) => ({ text: part, at_ms: from * 1000 + step * j }));
  return { at_ms: from * 1000, end_ms: to * 1000, text, words };
});

const COVERS = [
  ["#ff5d3b", "#2b1055", "#ffd166"],
  ["#0b3d2e", "#f2e8cf", "#e07a5f"],
  ["#d9d9d9", "#111111", "#8a8a8a"],
  ["#1d4ed8", "#f472b6", "#0f172a"],
];

function drawCover([a, b, c]: string[]) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 480;
  const context = canvas.getContext("2d")!;
  context.fillStyle = b;
  context.fillRect(0, 0, 480, 480);
  context.fillStyle = a;
  context.beginPath();
  context.arc(300, 210, 170, 0, 7);
  context.fill();
  context.fillStyle = c;
  context.fillRect(60, 300, 230, 60);
  context.fillRect(60, 390, 360, 24);
  return canvas.toDataURL();
}

let position = Number(query.get("at") ?? 0) * 1000;
let playing = query.get("playing") !== "0";
let last = performance.now();
const handlers: { [K in keyof Events]?: ((payload: Events[K]) => void)[] } = {};
const emit = <K extends keyof Events>(event: K, payload: Events[K]) =>
  handlers[event]?.forEach((handler) => handler(payload));

const playback = (): Events["playback"] => ({
  song:
    query.get("song") === "none"
      ? null
      : {
          title: query.get("title") ?? "Static Between Stations",
          artist: query.get("artist") ?? "The Paper Satellites",
          duration_ms: LENGTH,
        },
  playing,
  position_ms: position,
  can_seek: true,
});

/** The pretend song holds back before each chorus. */
const DROPS = [26_000, 66_000];
const BUILD_MS = 6000;

let lastBeat = 0;
let lastPosition = 0;
setInterval(() => {
  const now = performance.now();
  if (playing) position = (position + now - last) % LENGTH;
  last = now;
  const beatIndex = Math.floor(position / BEAT_MS);
  const phase = (position % BEAT_MS) / BEAT_MS;
  const kick = Math.exp(-phase * 5);
  const toDrop = Math.min(...DROPS.map((at) => (at > position ? at - position : Infinity)));
  const build = playing && toDrop < BUILD_MS ? 1 - toDrop / BUILD_MS : 0;
  const isDrop = playing && DROPS.some((at) => lastPosition < at && position >= at);
  lastPosition = position;
  const bands = Array.from({ length: 64 }, (_, i) => {
    const wave = 0.5 + 0.5 * Math.sin(i * 0.55 + position / 310) * Math.sin(i * 0.21 - position / 730);
    const shape = i < 12 ? (build ? 0.15 : 0.35 + 0.65 * kick) : 0.75 - i / 130;
    return playing ? Math.round(255 * Math.min(wave * 0.55 + 0.45, 1) * shape) : 0;
  });
  emit("spectrum", { bands, beat: playing && !build && beatIndex !== lastBeat ? 0.8 : 0, build, drop: isDrop ? 0.9 : 0 });
  lastBeat = beatIndex;
}, 16);
setInterval(() => emit("playback", playback()), 250);

export const mock: Backend = {
  on: (event, handler) => void ((handlers[event] ??= []) as unknown[]).push(handler),
  snapshot: async () => {
    const status = query.get("lyrics") as "missing" | null;
    const cover = query.get("cover") ?? "0";
    return {
      playback: playback(),
      lyrics: status ? { status } : { status: "synced", lines },
      art: cover === "none" ? null : { url: drawCover(COVERS[Number(cover)]), app: "mock" },
    };
  },
  control: async (action) => {
    if (action === "toggle") playing = !playing;
    else position = 0;
  },
  seek: async (to) => void (position = to),
  setOverlay: async (on) => console.log("overlay", on),
  setOverlayMovable: async (movable) => console.log("movable", movable),
};
