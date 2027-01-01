import { gesture } from "../dive/gesture";
import type { Verse } from "../timing";
import {
  type Face,
  type Item,
  type LayoutName,
  MARGIN,
  PAGE,
  type Rect,
  type Text,
  boundsOf,
  freeCorners,
  layoutSheet,
  random,
} from "./layout";

const FONT = '"Archivo Variable", "Yu Gothic UI", "Malgun Gothic", sans-serif';
const STRETCH = ["extra-condensed", "expanded"] as const;
const WIDE = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
/** Where the letters stand in their row, for a 1 px font. */
const BASELINE = { capitals: 0.745, wide: 0.89 };
const STAMP_SECONDS = 0.15;
const LEAN = 0.05;

const ATLAS_WIDTH = 2048;
const MAX_ATLAS_HEIGHT = 3072;
const ATLAS_FONT = 300;
/** Room around the letters for accents and commas, for a 1 px font. */
const PAD = 0.24;

export const FLOATS = 12;
export interface Pressed {
  data: Float32Array;
  count: number;
}

export interface Sheet {
  verse: Verse;
  items: Item[];
  bounds: Rect[];
  /** All its words, white on black. */
  atlas: HTMLCanvasElement;
  /** For each item, its place in the atlas and its size on the page. */
  boxes: { source: [number, number, number, number]; half: [number, number] }[];
  seed: number;
  /** Which colors it is printed in. */
  print: number;
  /** The part of the cover: offset, zoom and turn. */
  art: number[];
  cell: number;
  isLined: boolean;
  angle: number;
  strength: number;
  shadow: number[];
  corners: number[];
  strips: number;
  direction: number;
  isBurst: boolean;
  /** Radius of the disc in the middle of a ring of words. */
  disc: number;
}

const measurer = document.createElement("canvas").getContext("2d")!;
const setFont = (context: CanvasRenderingContext2D, size: number, face: Face) => {
  context.font = `900 ${size}px ${FONT}`;
  context.fontStretch = STRETCH[face];
  context.textBaseline = "alphabetic";
};

export function toText(verse: Verse): Text {
  return {
    words: verse.words.map(({ text, effect }) => ({ text: text.trim().toLocaleUpperCase(), effect })),
    rowHeight: WIDE.test(verse.text) ? 1.02 : 0.8,
    hasSpaces: /\s/.test(verse.text.trim()),
    measure(text, face) {
      setFont(measurer, 100, face);
      return measurer.measureText(text).width / 100;
    },
  };
}

function drawAtlas(items: Item[], text: Text) {
  const baseline = text.rowHeight < 1 ? BASELINE.capitals : BASELINE.wide;
  const keyOf = (item: Item) => `${item.face}${item.text}`;
  const unique = new Map(items.map((item) => [keyOf(item), item]));
  const places = new Map<string, [number, number, number, number]>();
  let size = ATLAS_FONT;
  let atlasHeight: number;
  for (; ; size *= 0.88) {
    places.clear();
    let [x, y, isTooWide] = [0, 0, false];
    const height = Math.ceil((text.rowHeight + PAD * 2) * size);
    for (const [key, item] of unique) {
      const width = Math.ceil((text.measure(item.text, item.face) + PAD * 2) * size);
      if (width > ATLAS_WIDTH) isTooWide = true;
      if (x + width > ATLAS_WIDTH) [x, y] = [0, y + height];
      places.set(key, [x, y, width, height]);
      x += width;
    }
    atlasHeight = Math.max(y + height, 1);
    if (!isTooWide && atlasHeight <= MAX_ATLAS_HEIGHT) break;
  }
  const atlas = document.createElement("canvas");
  [atlas.width, atlas.height] = [ATLAS_WIDTH, atlasHeight];
  const context = atlas.getContext("2d")!;
  context.fillStyle = "#000";
  context.fillRect(0, 0, ATLAS_WIDTH, atlasHeight);
  context.fillStyle = "#fff";
  for (const [key, item] of unique) {
    const [x, y] = places.get(key)!;
    setFont(context, size, item.face);
    context.fillText(item.text, x + PAD * size, y + (PAD + baseline) * size);
  }
  const boxes = items.map((item): Sheet["boxes"][number] => {
    const [x, y, width, height] = places.get(keyOf(item))!;
    return {
      source: [x / ATLAS_WIDTH, y / atlasHeight, width / ATLAS_WIDTH, height / atlasHeight],
      half: [((width / size) * item.size * item.stretch[0]) / 2, ((height / size) * item.size * item.stretch[1]) / 2],
    };
  });
  return { atlas, boxes };
}

/** Designs a poster. `name` is null for one that only shows the cover. */
export function makeSheet(verse: Verse, name: LayoutName | null, width: number, seed: number, options: { print: number; isBurst?: boolean; credit?: string }): Sheet {
  const text = toText(verse);
  let items = name ? layoutSheet(name, text, width, seed) : [];
  if (options.credit && name) {
    // Make room for a small line at the top; the controls cover the bottom.
    const room = 74;
    const scale = 1 - room / (PAGE - MARGIN);
    items = items.map((item) => ({
      ...item,
      y: PAGE - (PAGE - item.y) * scale,
      ...(item.angle === 0
        ? { stretch: [item.stretch[0], item.stretch[1] * scale] as [number, number] }
        : { size: item.size * scale }),
    }));
    const credit = options.credit.toLocaleUpperCase();
    const own = text.measure(credit, 1);
    const size = Math.min(44, (width - MARGIN * 2) / own);
    items.push({ text: credit, word: 0, along: 0, x: MARGIN + (own * size) / 2, y: MARGIN + 18, size, stretch: [1, 1], angle: 0, face: 1 });
  }
  const bounds = items.map((item) => boundsOf(item, text));
  const chance = (n: number) => random(seed * 13 + n);
  const isRing = name === "ring";
  const inner = Math.min(...items.map((item) => Math.hypot(item.x - width / 2, item.y - PAGE / 2) - (item.size * text.rowHeight) / 2));
  const lean = chance(9) < 0.5 ? -1 : 1;
  return {
    verse,
    items,
    bounds,
    ...drawAtlas(items, text),
    seed: 1 + chance(1) * 50,
    print: options.print,
    art: name ? [(chance(2) - 0.5) * 0.24, (chance(3) - 0.5) * 0.24, 1.02 + chance(4) * 0.9, (chance(5) - 0.5) * 0.5] : [0, 0, 1, 0],
    cell: name ? [15, 22, 32, 46][Math.floor(chance(6) * 4)] : 17,
    isLined: !!name && chance(7) < 0.3,
    angle: name ? 0.26 + chance(8) * 1.1 : 0.5,
    // Copies in the second color would drown in dots of the same color.
    strength: name === "echo" ? 0.16 : 1,
    shadow: [lean * (7 + chance(10) * 8), 6 + chance(11) * 8],
    corners: freeCorners(bounds, width).map((room, i) => (chance(20 + i) < 0.55 ? Math.min(room * 0.72, 330) * (0.45 + chance(30 + i) * 0.55) : 0)),
    strips: 2 + Math.floor(chance(12) * 3),
    direction: (chance(13) - 0.5) * 0.9 + (chance(14) < 0.25 ? Math.PI / 2 : 0),
    isBurst: !!options.isBurst,
    disc: isRing ? Math.max(inner - 34, 0) : 0,
  };
}

const clamp = (value: number, limit: number) => Math.min(Math.max(value, -limit), limit);
const data = new Float32Array(FLOATS * 600);

/** Sets the letters for this moment: stamped on when they are sung, and acting out what they mean. */
export function press({ items, boxes, verse }: Sheet, position: number, beat: number): Pressed {
  let count = 0;
  items.forEach((item, i) => {
    if (count >= 600) return;
    const { from, to, effect } = verse.words[item.word];
    const age = (position - from - (to - from) * item.along * 0.8) / 1000 - (item.delay ?? 0);
    if (age <= 0 && item.ghost) return;
    const { source, half } = boxes[i];
    const isSung = age > 0;
    const t = Math.min(Math.max(age / STAMP_SECONDS, 0), 1);
    const pose = gesture(effect, age, item.word);
    // The gestures are made for a tunnel; on paper, a word only shifts a little.
    const unit = item.size * 0.3;
    const grow = isSung ? pose.grow * (1 + 0.4 * (1 - t) ** 3 + beat * 0.008) : 1;
    // No stamp hits the paper quite straight.
    const lean = isSung ? (random(i * 7 + item.word) - 0.5) * LEAN * (item.along || item.ghost ? 0.2 : 0.5) * (1 + 3 * (1 - t)) : 0;
    data.set(
      [
        item.x + clamp(pose.x * unit, unit),
        item.y - clamp(pose.y * unit, unit),
        half[0] * grow,
        half[1] * grow,
        ...source,
        item.angle + lean - clamp(pose.turn, 0.2),
        isSung && !item.ghost ? 1 : 0,
        isSung && item.ghost ? 1 : 0,
        isSung ? 0 : 1,
      ],
      count++ * FLOATS,
    );
  });
  return { data, count };
}
