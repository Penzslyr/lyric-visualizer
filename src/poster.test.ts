import { describe, expect, it } from "vitest";
import { BLEED, LAYOUTS, PAGE, type Text, boundsOf, freeCorners, keyWord, layoutSheet, planLayouts, suitable } from "./poster/layout";

const text = (line: string, rowHeight = 0.8): Text => ({
  words: line.split(" ").map((word) => ({ text: word })),
  rowHeight,
  hasSpaces: true,
  measure: (part, face) => [...part].length * (face ? 0.8 : 0.42),
});
const LINES = [
  "RUN",
  "OH NO",
  "I DREW A MAP TO THE EDGE OF SLEEP",
  "SET THE STATIC ON FIRE",
  "EVERY WINDOW IS A SMALL BRIGHT SEA",
  "TELL ME WHAT THE STATIC SAID WHEN ALL THE STATIONS WENT TO BED AND NOBODY WAS LEFT TO HEAR",
  "SUPERCALIFRAGILISTIC DAYS",
  "A B C D E F",
].map((line) => text(line));

describe("poster layouts", () => {
  it.each(LAYOUTS)("%s keeps every word on the page", (name) => {
    for (const line of LINES.filter((line) => suitable(line).includes(name))) {
      for (const width of [700, 1080, 1920, 2600]) {
        for (let seed = 0; seed < 8; seed++) {
          const items = layoutSheet(name, line, width, seed);
          const real = items.filter((item) => !item.ghost);
          // All words, in the order they are sung.
          expect([...new Set(real.map((item) => item.word))]).toEqual(line.words.map((_, i) => i));
          const bleed = name === "giant" ? width * BLEED + 1 : 1;
          for (const item of items) {
            expect(item.size).toBeGreaterThan(20);
            const { x, y, width: w, height: h } = boundsOf(item, line);
            expect(x).toBeGreaterThanOrEqual(-bleed);
            expect(x + w).toBeLessThanOrEqual(width + bleed);
            expect(y).toBeGreaterThanOrEqual(-1);
            expect(y + h).toBeLessThanOrEqual(PAGE + 1);
          }
        }
      }
    }
  });
  it("does not repeat a layout right away, and uses all of them", () => {
    const lines = Array.from({ length: 60 }, (_, i) => LINES[(i * 5) % LINES.length]);
    const plan = planLayouts(lines);
    plan.slice(1).forEach((name, i) => expect(name).not.toBe(plan[i]));
    expect(new Set(plan).size).toBe(LAYOUTS.length);
    expect(planLayouts(lines)).toEqual(plan);
  });
  it("shouts the word that means something", () => {
    expect(keyWord(text("SET THE STATIC ON FIRE").words)).toBe(2);
    expect(keyWord([{ text: "SET" }, { text: "FIRE", effect: "fire" }, { text: "STATIC" }])).toBe(1);
    expect(keyWord(text("THE AND").words)).toBe(0);
  });
  it("leaves room for scraps only where there is no text", () => {
    const [topLeft, , , bottomRight] = freeCorners([{ x: 0, y: 0, width: 400, height: 300 }], 1920);
    expect(topLeft).toBe(0);
    expect(bottomRight).toBeGreaterThan(400);
  });
});
