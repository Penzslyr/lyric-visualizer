import { describe, expect, it } from "vitest";
import { lchToRgb, paletteFromPixels, paletteFromText, rgbToLch } from "./color";
import { layoutPoster } from "./poster/rows";

const pixels = (...colors: [number, number, number, number][]) =>
  new Uint8ClampedArray(colors.flatMap(([r, g, b, count]) => Array(count).fill([r, g, b, 255]).flat()));

describe("palette", () => {
  it("converts there and back", () => {
    for (const rgb of [[255, 0, 0], [12, 200, 90], [240, 240, 240]] as [number, number, number][]) {
      lchToRgb(rgbToLch(rgb)).forEach((v, i) => expect(v * 255).toBeCloseTo(rgb[i], 0));
    }
  });
  it("finds a small bright color on a dark cover", () => {
    const { a, deep } = paletteFromPixels(pixels([15, 15, 40, 900], [255, 80, 40, 120]));
    expect(Math.abs(a[2] - rgbToLch([255, 80, 40])[2])).toBeLessThan(12);
    expect(deep[0]).toBeLessThan(0.2);
  });
  it("keeps black and white covers gray", () => {
    const palette = paletteFromPixels(pixels([20, 20, 20, 500], [230, 230, 230, 500]));
    for (const color of Object.values(palette)) expect(color[1]).toBeLessThan(0.02);
  });
  it("copes with a single color", () => {
    expect(paletteFromPixels(pixels([0, 0, 0, 1024])).a.every(Number.isFinite)).toBe(true);
  });
  it("always gives accents that stand out from the background", () => {
    for (const { deep, a, b, c } of [
      paletteFromText("x"),
      paletteFromPixels(pixels([250, 240, 60, 1000])),
      paletteFromPixels(pixels([10, 20, 120, 1000], [90, 10, 60, 200])),
    ]) {
      for (const color of [a, b, c]) expect(color[0] - deep[0]).toBeGreaterThan(0.4);
    }
  });
});

describe("layoutPoster", () => {
  const check = (widths: number[], width: number, height: number) => {
    const rows = layoutPoster(widths, 0.2, width, height, 0.8);
    expect(rows[0].from).toBe(0);
    expect(rows.at(-1)!.to).toBe(widths.length);
    rows.slice(1).forEach((row, i) => expect(row.from).toBe(rows[i].to));
    expect(rows.reduce((sum, row) => sum + row.size * 0.8, 0)).toBeLessThanOrEqual(height + 0.01);
    for (const { from, to, size } of rows) {
      const length = widths.slice(from, to).reduce((a, b) => a + b, 0) + 0.2 * (to - from - 1);
      expect(length * size).toBeLessThanOrEqual(width + 0.01);
    }
    return rows;
  };
  it("fits any number of words", () => {
    for (let n = 1; n <= 40; n++) check(Array.from({ length: n }, (_, i) => 1 + (i % 4)), 1000, 600);
  });
  it("gives a single short word one big row", () => expect(check([1.2], 1000, 600)).toHaveLength(1));
  it("stacks more rows in a tall window", () => {
    const words = [2, 3, 2, 3, 2, 3];
    expect(check(words, 500, 900).length).toBeGreaterThan(check(words, 1600, 400).length);
  });
});
