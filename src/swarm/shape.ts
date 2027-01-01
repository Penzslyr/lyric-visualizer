import type { Cover } from "../art";
import { BASELINE, type Box, layoutWords, setFont } from "../lettering";
import { EFFECTS } from "../meaning";
import type { Verse } from "../timing";

/** Side of the square texture that holds the points of a shape. */
export const SIDE = 256;
const POINTS = SIDE * SIDE;
const WIDTH = 1024;
const COVER_SIZE = 256;

/**
 * What the particles build. The screen is 2 units high, with 0,0 in the middle and y up.
 * `points`: x, y, time in seconds when the point lights up, effect number.
 * `details`: center x, center y and width of the word (or a color), then 1 if it is a color.
 */
export interface Shape {
  points: Float32Array;
  details: Float32Array;
  /** Part of the screen that is covered, from 0 to 1. */
  area: number;
}

interface WordBox extends Box {
  /** On the second, fourth, … line. */
  isOdd: boolean;
}

const canvas = document.createElement("canvas");
const context = canvas.getContext("2d", { willReadFrequently: true })!;

function prepare(aspect: number) {
  canvas.width = WIDTH;
  canvas.height = Math.min(Math.round(WIDTH / aspect), WIDTH * 2);
  return canvas.height;
}

/** Draws the words as large as fits into the box, and returns where each one ended up. */
function drawWords(words: { text: string }[], box: Box, maxRows: number, maxSize: number): WordBox[] {
  const { size, words: placed } = layoutWords(words, box, maxRows, maxSize);
  setFont(context, size);
  return placed.map(({ text, row, x, y, width }) => {
    // Tall letters reach into the row above, so the color tells which row a pixel belongs to.
    const isOdd = row % 2 === 1;
    context.fillStyle = isOdd ? "#00f" : "#f00";
    const baseline = y + size * BASELINE;
    context.fillText(text, x, baseline);
    return { x, y: baseline - size * 0.86, width, height: size * 1.12, isOdd };
  });
}

/** Positions of the drawn pixels in a box. */
function inkIn({ data, width, height }: ImageData, box: WordBox) {
  const found: number[] = [];
  const right = Math.min(Math.ceil(box.x + box.width), width);
  const bottom = Math.min(Math.ceil(box.y + box.height), height);
  for (let y = Math.max(Math.floor(box.y), 0); y < bottom; y++) {
    for (let x = Math.max(Math.floor(box.x), 0); x < right; x++) {
      const at = (y * width + x) * 4;
      if (data[at + 3] > 110 && data[at + 2] > data[at] === box.isOdd) found.push(y * width + x);
    }
  }
  return found;
}

class Builder {
  readonly points = new Float32Array(POINTS * 4);
  readonly details = new Float32Array(POINTS * 4);
  constructor(
    private readonly height: number,
    private readonly aspect: number,
  ) {}

  readonly toX = (x: number) => ((x / WIDTH) * 2 - 1) * this.aspect;
  readonly toY = (y: number) => 1 - (y / this.height) * 2;

  set(i: number, point: [number, number, number, number], detail: [number, number, number, number]) {
    this.points.set(point, i * 4);
    this.details.set(detail, i * 4);
  }

  /** Spreads `count` points from `start` on over the pixels of the words. */
  addWords(image: ImageData, boxes: WordBox[], start: number, count: number, info: (word: number, along: number) => [number, number]) {
    const inks = boxes.map((box) => inkIn(image, box));
    const total = inks.reduce((sum, ink) => sum + ink.length, 0);
    if (total === 0) return 0;
    // Neighbouring pixels go to places far apart, because the particles are numbered in order and
    // a slow PC only draws some of them. The step is prime, so every place is used once.
    let word = 0;
    let before = 0;
    for (let n = 0; n < count; n++) {
      const pick = Math.floor(((n + Math.random()) / count) * total);
      while (pick >= before + inks[word].length && word < inks.length - 1) before += inks[word++].length;
      const pixel = inks[word][Math.min(pick - before, inks[word].length - 1)];
      const x = (pixel % WIDTH) + Math.random();
      const y = Math.floor(pixel / WIDTH) + Math.random();
      const box = boxes[word];
      const [time, effect] = info(word, (x - box.x) / box.width);
      this.set(
        start + ((n * 40_507) % count),
        [this.toX(x), this.toY(y), time, effect],
        [this.toX(box.x + box.width / 2), this.toY(box.y + box.height / 2), (box.width / WIDTH) * 2 * this.aspect, 0],
      );
    }
    return total / (WIDTH * this.height);
  }
}

/** Times count from the start of the line. */
export function lineShape(verse: Verse, aspect: number): Shape {
  const height = prepare(aspect);
  const box = { x: WIDTH * 0.07, y: height * 0.17, width: WIDTH * 0.86, height: height * 0.62 };
  const boxes = drawWords(verse.words, box, aspect > 1 ? 3 : 7, height * 0.4);
  const image = context.getImageData(0, 0, WIDTH, height);
  const builder = new Builder(height, aspect);
  const area = builder.addWords(image, boxes, 0, POINTS, (word, along) => {
    const { from, to, effect } = verse.words[word];
    return [(from + (to - from) * along * 0.8 - verse.from) / 1000, effect ? EFFECTS.indexOf(effect) : 0];
  });
  return { points: builder.points, details: builder.details, area };
}

/** The cover made of colored dust, with the title below when asked for. */
export function coverShape(cover: Cover | null, title: Verse | null, aspect: number): Shape {
  const height = prepare(aspect);
  const builder = new Builder(height, aspect);
  const textCount = title ? (cover ? Math.floor(POINTS * 0.3) : POINTS) : 0;
  let area = 0;
  if (title) {
    const box = cover
      ? { x: WIDTH * 0.08, y: height * 0.68, width: WIDTH * 0.84, height: height * 0.15 }
      : { x: WIDTH * 0.08, y: height * 0.2, width: WIDTH * 0.84, height: height * 0.6 };
    const boxes = drawWords(title.words, box, cover ? 2 : 4, height * 0.36);
    area += builder.addWords(context.getImageData(0, 0, WIDTH, height), boxes, 0, textCount, () => [-10, 0]);
  }
  if (cover) {
    const side = Math.min(height * (title ? 0.5 : 0.68), WIDTH * 0.8);
    const top = height * (title ? 0.12 : 0.13);
    const picture = document.createElement("canvas");
    picture.width = picture.height = COVER_SIZE;
    const pictureContext = picture.getContext("2d", { willReadFrequently: true })!;
    pictureContext.drawImage(cover.image, 0, 0, COVER_SIZE, COVER_SIZE);
    const { data } = pictureContext.getImageData(0, 0, COVER_SIZE, COVER_SIZE);
    const left = (WIDTH - side) / 2;
    for (let i = textCount; i < POINTS; i++) {
      const [u, v] = [Math.random(), Math.random()];
      const at = (Math.floor(v * COVER_SIZE) * COVER_SIZE + Math.floor(u * COVER_SIZE)) * 4;
      builder.set(
        i,
        [builder.toX(left + u * side), builder.toY(top + v * side), -10, 0],
        // Squared, because the screen adds light while the picture is stored for the eye.
        [(data[at] / 255) ** 2, (data[at + 1] / 255) ** 2, (data[at + 2] / 255) ** 2, 1],
      );
    }
    area += (side * side) / (WIDTH * height);
  }
  return { points: builder.points, details: builder.details, area: Math.max(area, 0.01) };
}
