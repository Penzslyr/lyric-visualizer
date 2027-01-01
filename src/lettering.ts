import { EFFECTS } from "./meaning";
import type { Verse } from "./timing";

const FONT = '"Archivo Variable", "Segoe UI", "Yu Gothic UI", "Malgun Gothic", sans-serif';
const WEIGHT = 800;
export const LINE_HEIGHT = 1.02;
/** From the top of a row to the line that the letters stand on. */
export const BASELINE = 0.8;

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PlacedWord extends Box {
  text: string;
  row: number;
}

interface Layout {
  size: number;
  words: PlacedWord[];
}

const measurer = document.createElement("canvas").getContext("2d")!;

/** Makes the words as large as fits into the box, and centers them. */
export function layoutWords(words: { text: string }[], box: Box, maxRows: number, maxSize: number): Layout {
  measurer.font = `${WEIGHT} 100px ${FONT}`;
  const widths = words.map(({ text }) => measurer.measureText(text).width / 100);
  const inks = words.map(({ text }) => measurer.measureText(text.trimEnd()).width / 100);

  const wrap = (size: number) => {
    const rows: number[][] = [[]];
    let x = 0;
    widths.forEach((width, i) => {
      if (x > 0 && (x + inks[i]) * size > box.width) {
        rows.push([]);
        x = 0;
      }
      rows.at(-1)!.push(i);
      x += width;
    });
    return rows;
  };
  let size = Math.min(maxSize, box.height / LINE_HEIGHT, box.width / Math.max(...inks));
  let rows = wrap(size);
  while (rows.length > maxRows || rows.length * size * LINE_HEIGHT > box.height) {
    size *= 0.95;
    rows = wrap(size);
  }

  const height = size * LINE_HEIGHT;
  const top = box.y + (box.height - rows.length * height) / 2;
  const placed = rows.flatMap((indexes, row) => {
    const last = indexes.at(-1)!;
    const length = indexes.reduce((sum, i) => sum + (i === last ? inks[i] : widths[i]), 0) * size;
    let x = box.x + (box.width - length) / 2;
    return indexes.map((i) => {
      const word = { text: words[i].text.trimEnd(), row, x, y: top + row * height, width: inks[i] * size, height };
      x += widths[i] * size;
      return word;
    });
  });
  return { size, words: placed };
}

export const setFont = (context: CanvasRenderingContext2D, size: number) => {
  context.font = `${WEIGHT} ${size}px ${FONT}`;
  context.textBaseline = "alphabetic";
};

/** A line of lyrics for the graphics card. */
export interface Lettering {
  /** Red is the letters, green their outlines. */
  image: HTMLCanvasElement;
  /** For each cell of a `CELLS` × `CELLS` grid: when it is sung, in seconds from the start of the line, and the effect number. */
  cells: Float32Array;
  /** Where the words are, as parts of the width and height. */
  words: PlacedWord[];
}
export const CELLS = 256;
const WIDTH = 2048;
const NEVER = 1e6;

/** `margin` is the part of the width that stays free on each side; the title is lit from the start. */
export function drawLettering(verse: Verse, aspect: number, margin = 0.07, isTitle = false): Lettering {
  const image = document.createElement("canvas");
  image.width = WIDTH;
  image.height = Math.round(Math.min(WIDTH / aspect, WIDTH * 2));
  const { height } = image;
  const context = image.getContext("2d")!;
  const box = { x: WIDTH * margin, y: height * 0.15, width: WIDTH * (1 - margin * 2), height: height * 0.68 };
  const layout = layoutWords(verse.words, box, aspect > 1 ? 3 : 7, height * 0.42);

  context.fillStyle = "#000";
  context.fillRect(0, 0, WIDTH, height);
  setFont(context, layout.size);
  context.globalCompositeOperation = "lighter";
  context.fillStyle = "#f00";
  context.strokeStyle = "#0f0";
  context.lineWidth = Math.max(layout.size * 0.022, 3);
  context.lineJoin = "round";
  const cells = new Float32Array(CELLS * CELLS * 2);
  for (let i = 0; i < cells.length; i += 2) cells[i] = NEVER;

  layout.words.forEach(({ text, x, y, width, height: rowHeight }, i) => {
    context.fillText(text, x, y + layout.size * BASELINE);
    context.strokeText(text, x, y + layout.size * BASELINE);
    const { from, to, effect } = verse.words[i];
    const pad = layout.size * 0.1;
    const [left, right] = [((x - pad) / WIDTH) * CELLS, ((x + width + pad) / WIDTH) * CELLS];
    const [top, bottom] = [(y / height) * CELLS, ((y + rowHeight) / height) * CELLS];
    for (let row = Math.max(Math.round(top), 0); row < Math.min(Math.round(bottom), CELLS); row++) {
      for (let column = Math.max(Math.floor(left), 0); column < Math.min(right, CELLS); column++) {
        const along = Math.min(Math.max((column - left) / (right - left), 0), 1);
        const at = (row * CELLS + column) * 2;
        cells[at] = isTitle ? -10 : (from + (to - from) * along * 0.8 - verse.from) / 1000;
        cells[at + 1] = effect ? EFFECTS.indexOf(effect) : 0;
      }
    }
  });
  const words = layout.words.map((word) => ({
    ...word,
    x: word.x / WIDTH,
    y: word.y / height,
    width: word.width / WIDTH,
    height: word.height / height,
  }));
  return { image, cells, words };
}
