import { describe, expect, it } from "vitest";
import type { Line, Playback } from "./ipc";
import { SongClock, activeVerse, isFrameDue, isResting, splitWords, toVerses, wordProgress } from "./timing";

const at = (position_ms: number, playing = true, title = "A"): Playback => ({
  song: { title, artist: "X", duration_ms: 200_000 },
  playing,
  position_ms,
  can_seek: true,
});

const line = (at_ms: number, text: string, end_ms: number | null = null, words: Line["words"] = []): Line => ({
  at_ms,
  end_ms,
  text,
  words,
});

describe("toVerses", () => {
  it("keeps real word times and ends the last word with the line", () => {
    const [verse] = toVerses([
      line(1000, "It's on", 1900, [
        { at_ms: 1000, text: "It's " },
        { at_ms: 1400, text: "on" },
      ]),
    ]);
    expect(verse.words).toEqual([
      { text: "It's ", from: 1000, to: 1400 },
      { text: "on", from: 1400, to: 1900 },
    ]);
  });
  it("estimates words inside the line and before the next one", () => {
    const [first, last] = toVerses([line(1000, "a very quick line"), line(1500, "end")]);
    expect(first.words).toHaveLength(4);
    expect(first.words[0].from).toBe(1000);
    expect(first.to).toBeCloseTo(1500);
    expect(last.to).toBeLessThan(2500);
  });
  it("does not stretch a short line over a long break", () => {
    const [first] = toVerses([line(0, "short one"), line(60_000, "later")]);
    expect(first.to).toBeLessThan(3000);
  });
  it("survives two lines at the same time", () => {
    for (const { words } of toVerses([line(500, "a b"), line(500, "c")])) {
      for (const word of words) expect(word.to).toBeGreaterThan(word.from);
    }
  });
});

describe("activeVerse and isResting", () => {
  const verses = toVerses([line(1000, "a", 2000), line(2000, "b", 3000), line(20_000, "c", 21_000)]);
  it.each([
    [999, -1],
    [1000, 0],
    [2000, 1],
    [99_999, 2],
  ])("at %i ms is line %i", (position, index) => expect(activeVerse(verses, position)).toBe(index));
  it("rests only in long gaps", () => {
    expect(isResting(verses, 0, 1999)).toBe(false);
    expect(isResting(verses, 1, 2500)).toBe(false);
    expect(isResting(verses, 1, 10_000)).toBe(true);
    expect(isResting(verses, 2, 60_000)).toBe(true);
    expect(isResting([], -1, 0)).toBe(false);
  });
});

it("splits words with or without spaces", () => {
  expect(splitWords("one two  three")).toEqual(["one ", "two  ", "three"]);
  expect(splitWords("夜の海に声を投げた").join("")).toBe("夜の海に声を投げた");
  expect(splitWords("夜の海に声を投げた").length).toBeGreaterThan(2);
});

it("clamps word progress", () => {
  const word = { text: "a", from: 100, to: 200 };
  expect([0, 150, 900].map((t) => wordProgress(word, t))).toEqual([0, 0.5, 1]);
});

describe("SongClock", () => {
  it("runs between reports and stops when paused", () => {
    const clock = new SongClock();
    clock.update(at(10_000), 0);
    expect(clock.now(500)).toBe(10_500);
    clock.update(at(10_600, false), 600);
    expect(clock.now(5000)).toBe(10_600);
  });
  it("smooths small errors but follows seeks and new songs", () => {
    const clock = new SongClock();
    clock.update(at(10_000), 0);
    clock.update(at(10_350), 250);
    expect(clock.now(250)).toBeCloseTo(10_260);
    clock.update(at(60_000), 500);
    expect(clock.now(500)).toBe(60_000);
    clock.update(at(59_900, true, "B"), 500);
    expect(clock.now(500)).toBe(59_900);
  });
  it("ignores old positions right after a jump, but not for long", () => {
    const clock = new SongClock();
    clock.update(at(10_000), 0);
    clock.jump(50_000, 100);
    clock.update(at(10_250), 350);
    expect(clock.now(350)).toBe(50_250);
    clock.update(at(12_000), 2000);
    expect(clock.now(2000)).toBe(12_000);
  });
});

describe("isFrameDue", () => {
  it.each([[60, 60], [75, 75], [100, 100], [120, 60], [144, 72], [165, 82], [240, 80]])("draws evenly on a %i Hz screen", (hertz, expected) => {
    let last = 0;
    let frames = 0;
    for (let i = 1; i <= hertz; i++) {
      const now = (i * 1000) / hertz;
      if (!isFrameDue(now - last)) continue;
      last = now;
      frames++;
    }
    expect(frames).toBe(expected);
  });
});
