import type { SceneName } from "./settings";
import type { Verse } from "./timing";

export interface Cut {
  /** Time in the lyrics, in ms. */
  at: number;
  scene: SceneName;
  /** A chorus opens with a bang. */
  loud: boolean;
}

type Kind = "intro" | "verse" | "chorus" | "break";
interface Section {
  kind: Kind;
  at: number;
}

/** Which scenes suit which part of a song. */
const POOL: Record<Kind, SceneName[]> = {
  intro: ["vinyl", "ridge", "melt"],
  verse: ["aurora", "melt", "ridge", "dive", "vinyl"],
  chorus: ["dive", "trip", "swarm", "poster"],
  break: ["trip", "melt", "swarm"],
};
/** For songs without lyrics. */
const TOUR: SceneName[] = ["trip", "vinyl", "dive", "melt", "swarm", "ridge", "dive", "trip", "poster", "aurora"];
const LOUD = new Set<SceneName>(["swarm", "dive", "trip"]);
const TOUR_MS = 26_000;
const MAX_TOUR_MS = 3 * 60 * 60 * 1000;

const MIN_SECTION_MS = 6_500;
/** Longer parts change scene in between. */
const MAX_VERSE_MS = 34_000;
const BREAK_MS = 9_000;
/** Cut slightly early, so the new scene is there when the line starts. */
const EARLY_MS = 250;

const normalize = (text: string) =>
  text
    .toLowerCase()
    .replace(/\(.*?\)/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** A chorus is a block of lines that comes back. Returns the start and end index of each. */
export function findChoruses(verses: Verse[]): [number, number][] {
  const texts = verses.map((verse) => normalize(verse.text));
  const count = new Map<string, number>();
  for (const text of texts) count.set(text, (count.get(text) ?? 0) + 1);
  const times = texts.map((text) => (text ? count.get(text)! : 0));
  const repeats = (i: number) => times[i] >= 2;

  const blocks: [number, number][] = [];
  let i = 0;
  while (i < verses.length) {
    if (!repeats(i)) {
      i++;
      continue;
    }
    let end = i;
    // One changed line inside a chorus is common ("this time" instead of "every time").
    while (end + 1 < verses.length && (repeats(end + 1) || (end + 2 < verses.length && repeats(end + 2)))) end++;
    blocks.push([i, end]);
    i = end + 1;
  }

  const long = ([from, to]: [number, number]) => to > from && verses[to].to - verses[from].from >= MIN_SECTION_MS;
  const choruses = blocks.filter(long).map(([from, to]): [number, number] => {
    // A pre-chorus repeats too, but usually less often than the chorus itself.
    const most = Math.max(...times.slice(from, to + 1));
    let start = from;
    while (times[start] < most) start++;
    return long([start, to]) ? [start, to] : [from, to];
  });
  const covered = choruses.reduce((sum, [from, to]) => sum + to - from + 1, 0);
  // If nearly everything repeats, repetition says nothing about the parts.
  return covered > verses.length * 0.8 ? [] : choruses;
}

function toSections(verses: Verse[]): Section[] {
  const choruses = findChoruses(verses);
  const sections: Section[] = [{ kind: "intro", at: 0 }];
  let partStart = 0;
  verses.forEach((verse, i) => {
    const chorus = choruses.find(([from, to]) => i >= from && i <= to);
    const kind: Kind = chorus ? "chorus" : "verse";
    const last = sections.at(-1)!;
    const isLong = !chorus && verse.from - partStart > MAX_VERSE_MS * 0.7;
    if (last.kind !== kind || isLong) {
      sections.push({ kind, at: verse.from });
      partStart = verse.from;
    }
    const next = verses[i + 1];
    if (next && next.from - verse.to >= BREAK_MS) sections.push({ kind: "break", at: verse.to + 800 });
  });
  const end = verses.at(-1)!.to;
  // Drop parts that are too short to be worth a cut, but never a chorus.
  return sections.filter((section, i) => {
    const length = (sections[i + 1]?.at ?? Math.max(end, section.at + MIN_SECTION_MS)) - section.at;
    return section.kind === "chorus" || length >= MIN_SECTION_MS;
  });
}

/** The scenes for a whole song. The same song is always filmed the same way. */
export function planCuts(verses: Verse[], durationMs: number, name: string): Cut[] {
  let seed = 0;
  for (const letter of name) seed = (seed * 33 + letter.codePointAt(0)!) >>> 0;

  if (verses.length === 0) {
    const count = Math.ceil((durationMs || MAX_TOUR_MS) / TOUR_MS);
    return Array.from({ length: count }, (_, i) => ({
      at: i * TOUR_MS,
      scene: TOUR[(i + seed) % TOUR.length],
      loud: LOUD.has(TOUR[(i + seed) % TOUR.length]),
    }));
  }

  const used: Record<Kind, number> = { intro: seed, verse: seed >>> 3, chorus: seed >>> 6, break: seed >>> 9 };
  const cuts: Cut[] = [];
  for (const { kind, at } of toSections(verses)) {
    const previous = cuts.at(-1)?.scene;
    const pool = POOL[kind];
    let scene = pool[used[kind]++ % pool.length];
    if (scene === previous) scene = pool[used[kind]++ % pool.length];
    cuts.push({ at: cuts.length === 0 ? 0 : Math.max(at - EARLY_MS, 0), scene, loud: kind === "chorus" });
  }
  return cuts;
}

/** The scene for a drop that comes in the middle of a part. */
export const dropScene = (now: SceneName): SceneName => POOL.chorus[(POOL.chorus.indexOf(now) + 1) % POOL.chorus.length];

/** The cut that is on screen, and the one after it. */
export function cutAt(cuts: Cut[], position: number): { current: Cut; next?: Cut } {
  let i = cuts.length - 1;
  while (i > 0 && cuts[i].at > position) i--;
  return { current: cuts[i], next: cuts[i + 1] };
}
