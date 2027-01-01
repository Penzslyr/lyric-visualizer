import type { Verse } from "../timing";

/** Radius of the tunnel. */
export const RADIUS = 5;
/** From one block of words to the next. */
export const gapBetween = 17;
/** How far away a line is when it starts, and when it is over. */
const START = 5.4;
const END = 3.9;
/** Quickest flight to the next line. */
const DASH_MS = 420;
/** In breaks longer than this, the flight is a slow cruise with a dash at each end. */
const CRUISE_MS = 3500;
/** Without lyrics, the title and the artist take turns. */
export const TITLE_MS = 9000;

export interface View {
  /** Position along the tunnel; block `i` is at `i * gapBetween`. */
  place: number;
  roll: number;
  rollOf(index: number): number;
  /** Part of the screen that a line fills when it is closest. */
  fit: number;
}

/** Each line hangs at its own angle, and now and then one is nearly on its side. */
export function rollOf(index: number) {
  if (index < 0) return 0;
  const random = Math.abs(Math.sin(index * 12.9898) * 43758.5453) % 1;
  return index % 5 === 3 ? (random < 0.5 ? -1 : 1) * 1.15 : (random - 0.5) * 0.95;
}

const smooth = (t: number) => {
  const x = Math.min(Math.max(t, 0), 1);
  return x < 0.5 ? 4 * x ** 3 : 1 - (2 - 2 * x) ** 3 / 2;
};

/** The way from one line, which starts at `from` and is sung until `to`, to the one at `next`. */
function flight(position: number, from: number, to: number, next: number): { moved: number; turned: number } {
  const leave = Math.max(Math.min(to + 150, next - DASH_MS), from);
  const hold = -START + (START - END) * Math.min(Math.max((position - from) / Math.max(leave - from, 1), 0), 1);
  if (position < leave) return { moved: hold, turned: 0 };
  // A line that is too short to come closer is left from where it started.
  const near = leave > from ? END : START;
  const target = gapBetween - START;
  if (next - leave < CRUISE_MS) {
    const t = smooth((position - leave) / (next - leave));
    return { moved: -near + (target + near) * t, turned: t };
  }
  const [out, back] = [3, gapBetween - 9.5];
  const arrive = next - 900;
  const dash = smooth((position - leave) / 1100);
  const drift = Math.min(Math.max((position - leave) / (arrive - leave), 0), 1);
  const land = smooth((position - arrive) / 900);
  const cruising = -near + (out + near) * dash + (back - out) * drift;
  return { moved: cruising + (target - back) * land, turned: smooth(drift) };
}

/** Where the camera is at a time in the lyrics. The title is block -1. */
export function viewAt(verses: Verse[], index: number, position: number): Omit<View, "fit" | "rollOf"> {
  if (verses.length === 0) {
    const block = Math.floor(Math.max(position, 0) / TITLE_MS);
    const { moved, turned } = flight(position, block * TITLE_MS, block * TITLE_MS + 7600, (block + 1) * TITLE_MS);
    return { place: block * gapBetween + moved, roll: mixRoll(block, turned) };
  }
  const verse = verses[index] as Verse | undefined;
  const next = verses[index + 1]?.from ?? Infinity;
  const from = verse?.from ?? 0;
  const to = verse?.to ?? Math.max(next - 1400, 0);
  const { moved, turned } = flight(position, from, to, Number.isFinite(next) ? next : to + 30_000);
  return { place: index * gapBetween + moved, roll: mixRoll(index, turned) };
}

const mixRoll = (index: number, amount: number) => rollOf(index) + (rollOf(index + 1) - rollOf(index)) * amount;
