import { describe, expect, it } from "vitest";
import { TITLE_MS, gapBetween, viewAt } from "./dive/flight";
import type { Line } from "./ipc";
import { activeVerse, toVerses } from "./timing";

const line = (at: number, end: number): Line => ({ at_ms: at, end_ms: end, text: "some words here", words: [] });
const verses = toVerses([line(4000, 6000), line(6200, 8000), line(8000, 9000), line(24_000, 26_000), line(26_100, 26_400), line(26_500, 30_000)]);
const placeAt = (ms: number) => viewAt(verses, activeVerse(verses, ms), ms).place;

describe("flight", () => {
  it("only moves forward, without jumps", () => {
    let last = placeAt(0);
    for (let ms = 5; ms < 40_000; ms += 5) {
      const place = placeAt(ms);
      expect(place).toBeGreaterThanOrEqual(last - 1e-6);
      expect(place - last).toBeLessThan(1.2);
      last = place;
    }
  });
  it("is in front of each line while it is sung", () => {
    verses.forEach(({ from, to }, i) => {
      for (const ms of [from + 1, from + (Math.min(to, verses[i + 1]?.from - 450 || to) - from) * 0.8]) {
        const distance = i * gapBetween - placeAt(ms);
        expect(distance).toBeGreaterThan(3);
        expect(distance).toBeLessThan(6);
      }
    });
  });
  it("flies on without lyrics", () => {
    const place = (ms: number) => viewAt([], -1, ms).place;
    for (let ms = 5; ms < TITLE_MS * 3; ms += 5) expect(place(ms) - place(ms - 5)).toBeGreaterThanOrEqual(0);
    expect(place(TITLE_MS * 2) - place(0)).toBeCloseTo(gapBetween * 2);
  });
});
