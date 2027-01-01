import { useLayoutEffect, useRef } from "react";
import { type Lch, type Rgb, lchToRgb } from "./color";
import { backend, isOverlay } from "./ipc";
import { clock, currentDelay, player } from "./player";
import { isFrameDue } from "./timing";

/** Show words slightly early, so they are lit by the time they are heard. */
const LEAD_MS = 120;
const RISE = 28;
const FALL = 6.5;
const BEAT_FADE = 5;
const SHOCK_FADE = 1.7;
const COLOR_FADE = 2.2;
const BASS_BANDS = 14;
const BANDS = 64;

/** What every scene draws from, updated up to about 100 times a second. */
export interface Frame {
  now: number;
  /** Seconds since the last frame. */
  dt: number;
  /** Time in the lyrics, in ms. */
  position: number;
  /** Time in the song, in ms. */
  songPosition: number;
  bands: Float32Array;
  bass: number;
  treble: number;
  /** 1 on a beat, then fades to 0. */
  beat: number;
  /** Strength of a beat that starts in this frame, otherwise 0. */
  hit: number;
  /** Rises to 1 while the song holds back before a drop. */
  build: number;
  /** Strength of a drop that happens in this frame, otherwise 0. */
  drop: number;
  /** 1 on a drop, then fades to 0 over about two seconds. */
  shock: number;
  /** Fades to the new cover's colors when the song changes. */
  colors: { deep: Rgb; a: Rgb; b: Rgb; c: Rgb };
}

const target = new Float32Array(BANDS);
let pendingHit = 0;
let pendingDrop = 0;
let wantedBuild = 0;
const toRgbs = () => {
  const { deep, a, b, c } = player.get().palette;
  return { deep: lchToRgb(deep), a: lchToRgb(a), b: lchToRgb(b), c: lchToRgb(c) };
};

const frame: Frame = {
  now: 0,
  dt: 0,
  position: 0,
  songPosition: 0,
  bands: new Float32Array(BANDS),
  bass: 0,
  treble: 0,
  beat: 0,
  hit: 0,
  build: 0,
  drop: 0,
  shock: 0,
  colors: toRgbs(),
};

let seen = true;
let running = false;
/** Nothing is drawn while nobody can see it, which leaves the graphics card to other apps. */
function setSeen(value: boolean) {
  if (value === seen) return;
  seen = value;
  document.documentElement.classList.toggle("unseen", !seen);
  if (!seen) return;
  // Beats and drops from the meantime are over.
  pendingHit = pendingDrop = frame.shock = 0;
  start();
}

function start() {
  if (running) return;
  running = true;
  requestAnimationFrame(tick);
}

const listeners = new Set<(frame: Frame) => void>();

const average = (from: number, to: number) => {
  let sum = 0;
  for (let i = from; i < to; i++) sum += frame.bands[i];
  return sum / (to - from);
};

function tick(now: number) {
  running = seen;
  if (!running) return;
  requestAnimationFrame(tick);
  if (!isFrameDue(now - frame.now)) return;
  const dt = Math.min((now - frame.now) / 1000, 0.1);
  frame.now = now;
  frame.dt = dt;
  frame.songPosition = clock.now(performance.now());
  frame.position = frame.songPosition - currentDelay() + LEAD_MS;

  for (let i = 0; i < BANDS; i++) {
    const gap = target[i] - frame.bands[i];
    frame.bands[i] += gap * (1 - Math.exp(-dt * (gap > 0 ? RISE : FALL)));
  }
  frame.bass = average(0, BASS_BANDS);
  frame.treble = average(BANDS - 20, BANDS);
  frame.hit = pendingHit;
  frame.drop = pendingDrop;
  pendingHit = pendingDrop = 0;
  frame.shock = Math.max(frame.drop, frame.shock * Math.exp(-dt * SHOCK_FADE));
  // Tension grows slowly, but is gone at once.
  frame.build += (wantedBuild - frame.build) * (1 - Math.exp(-dt * (wantedBuild > frame.build ? 3 : 14)));
  frame.beat = Math.max(frame.hit, frame.beat * Math.exp(-dt * BEAT_FADE));

  const wanted = colorsFor(player.get().palette);
  const step = 1 - Math.exp(-dt * COLOR_FADE);
  for (const name of ["deep", "a", "b", "c"] as const) {
    frame.colors[name].forEach((value, i) => {
      frame.colors[name][i] = value + (wanted[name][i] - value) * step;
    });
  }
  listeners.forEach((listener) => listener(frame));
}

let colorCache: { from: { deep: Lch }; colors: Frame["colors"] } | null = null;
function colorsFor(palette: { deep: Lch }) {
  if (colorCache?.from !== palette) colorCache = { from: palette, colors: toRgbs() };
  return colorCache.colors;
}

export function startFrames() {
  backend.on("spectrum", ({ bands, beat, build, drop }) => {
    bands.forEach((value, i) => (target[i] = value / 255));
    pendingHit = Math.max(pendingHit, beat, drop);
    pendingDrop = Math.max(pendingDrop, drop);
    wantedBuild = build;
  });
  if (!isOverlay) {
    backend.on("seen", setSeen);
    window.addEventListener("focus", () => setSeen(true));
  }
  start();
}

/** Runs on every frame, always with the newest version of the function. */
export function useFrame(draw: (frame: Frame) => void) {
  const latest = useRef(draw);
  latest.current = draw;
  // A layout effect stops together with the removal of the element; an effect would stop later.
  useLayoutEffect(() => {
    const listener = (f: Frame) => latest.current(f);
    listeners.add(listener);
    return () => void listeners.delete(listener);
  }, []);
}
