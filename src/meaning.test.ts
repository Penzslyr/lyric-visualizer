import { describe, expect, it } from "vitest";
import { cutAt, findChoruses, planCuts } from "./director";
import type { Line } from "./ipc";
import { addEffects, effectOf, guessLanguage } from "./meaning";
import { toVerses } from "./timing";

const song = (texts: string[], step = 4000, start = 8000) =>
  toVerses(texts.map((text, i): Line => ({ at_ms: start + i * step, end_ms: null, text, words: [] })));

describe("word effects", () => {
  it("understands both languages", () => {
    expect(guessLanguage(song(["aku dan kau di sini", "yang tak pernah"]))).toBe("id");
    expect(guessLanguage(song(["you and I in the rain"]))).toBe("en");
  });
  it.each([
    ["Fire,", "en", "fire"],
    ["burnin'", "en", "fire"],
    ["(rain)", "en", "rain"],
    ["heart’s", "en", "heart"],
    ["air", "en", undefined],
    ["air", "id", "rain"],
    ["hatiku", "id", "heart"],
    ["cintanya", "id", "heart"],
    ["Hati-hati", "id", undefined],
    ["in", "en", undefined],
    ["♪", "en", undefined],
  ] as const)("%s (%s) is %s", (word, language, effect) => expect(effectOf(word, language)).toBe(effect));
  it("uses an effect once per line", () => {
    const [verse] = addEffects(song(["the fire and the fire and the rain"]));
    expect(verse.words.map((word) => word.effect).filter(Boolean)).toEqual(["fire", "rain"]);
  });
});

const VERSE = (n: number) => [`verse ${n} one`, `verse ${n} two`, `verse ${n} three`, `verse ${n} four`];
const PRE = ["getting closer", "nearly there"];
const CHORUS = ["this is the big part", "sing it with me", "all night long"];
const FULL = [...VERSE(1), ...PRE, ...CHORUS, ...VERSE(2), ...PRE, ...CHORUS, "a bridge line", "another bridge line", ...CHORUS];

describe("director", () => {
  it("finds the chorus without the pre-chorus", () => {
    expect(findChoruses(song(FULL))).toEqual([[6, 8], [15, 17], [20, 22]]);
  });
  it("does not call everything a chorus", () => {
    expect(findChoruses(song(Array(20).fill("same line again")))).toEqual([]);
    expect(findChoruses(song(VERSE(1)))).toEqual([]);
  });
  it("cuts to a loud scene just before each chorus", () => {
    const verses = song(FULL);
    const cuts = planCuts(verses, 200_000, "A");
    expect(cuts[0].at).toBe(0);
    const loud = cuts.filter((cut) => cut.loud);
    expect(loud).toHaveLength(3);
    expect(loud[0].at).toBe(verses[6].from - 250);
    expect(["dive", "trip", "swarm", "poster"]).toContain(loud[0].scene);
    // Each chorus looks different.
    expect(new Set(loud.map((cut) => cut.scene)).size).toBe(3);
  });
  it("never cuts to the same scene, and goes forward in time", () => {
    for (const name of ["A", "B", "C", "Some Song", "夜"]) {
      for (const verses of [song(FULL), song(FULL, 9000), song(VERSE(1)), song(Array(20).fill("same")), []]) {
        const cuts = planCuts(verses, 240_000, name);
        cuts.slice(1).forEach((cut, i) => {
          expect(cut.scene).not.toBe(cuts[i].scene);
          expect(cut.at).toBeGreaterThan(cuts[i].at);
        });
      }
    }
  });
  it("films the same song the same way", () => {
    expect(planCuts(song(FULL), 1, "A")).toEqual(planCuts(song(FULL), 1, "A"));
  });
  it("finds the current and next cut", () => {
    const cuts = planCuts([], 100_000, "A");
    expect(cutAt(cuts, 0).current).toBe(cuts[0]);
    expect(cutAt(cuts, 30_000)).toEqual({ current: cuts[1], next: cuts[2] });
    expect(cutAt(cuts, 999_999).next).toBeUndefined();
    expect(planCuts([], 0, "live stream").length).toBeGreaterThan(100);
  });
});
