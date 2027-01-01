import type { Effect } from "../meaning";
import { type Row, layoutPoster } from "./rows";

/** Pages are this high; the width follows from the window. */
export const PAGE = 1080;
/** Text stays this far from the edges, where scraps of older posters hang. */
export const MARGIN = 46;
/** Letters may run off the page by this part of its width, but only in the giant layout. */
export const BLEED = 0.03;

/** Letters this heavy need more room between words than the font gives. */
const WORD_SPACE = 1.35;

const MAX_WIDE = 1.35;

/** 0 is narrow, for stacks of huge letters; 1 is wide. */
export type Face = 0 | 1;

/** A word or a letter on the page. */
export interface Item {
  text: string;
  word: number;
  /** Which part of the word has been sung when this appears, from 0 to 1. */
  along: number;
  /** Center. */
  x: number;
  y: number;
  size: number;
  /** Extra width and height. */
  stretch: [number, number];
  /** Clockwise, in radians. */
  angle: number;
  face: Face;
  /** A copy in the second color, which follows the real one after `delay` seconds. */
  ghost?: boolean;
  delay?: number;
}

export const LAYOUTS = ["block", "tilt", "giant", "echo", "ring", "stairs", "column"] as const;
export type LayoutName = (typeof LAYOUTS)[number];

export interface Text {
  words: { text: string; effect?: Effect }[];
  /** Height of a row for a 1 px font. Capitals are lower than Asian characters. */
  rowHeight: number;
  hasSpaces: boolean;
  measure(text: string, face: Face): number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function random(seed: number) {
  let x = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 2 ** 32;
}

const SMALL_WORDS = new Set(
  "THE AND YOU FOR ARE BUT NOT WITH THAT THIS WAS YANG DAN DI KE KU KAU AKU DARI UNTUK DENGAN INI ITU ADA AKAN TAK".split(" "),
);
const letters = (text: string) => [...text.replace(/[^\p{L}\p{N}]/gu, "")].length;

/** The word that a poster would shout. */
export function keyWord(words: Text["words"]) {
  const score = ({ text, effect }: Text["words"][number]) => {
    const length = letters(text);
    if (SMALL_WORDS.has(text.replace(/[^\p{L}]/gu, ""))) return 0;
    return Math.min(length, 7) + (effect ? 5 : 0) - Math.max(length - 9, 0);
  };
  return words.reduce((best, word, i) => (score(word) > score(words[best]) ? i : best), 0);
}

/** The layouts that suit a line. */
export function suitable({ words, hasSpaces, rowHeight }: Pick<Text, "words" | "hasSpaces" | "rowHeight">): LayoutName[] {
  const count = words.length;
  const total = words.reduce((sum, { text }) => sum + letters(text), 0);
  const isLatin = rowHeight < 1;
  const names: LayoutName[] = ["block", "tilt"];
  if (count >= 3 && letters(words[keyWord(words)].text) >= 3) names.push("giant");
  if (total <= 18 && count <= 4) names.push("echo");
  if (isLatin && total >= 9 && total <= 20) names.push("ring");
  if (hasSpaces && count >= 3 && count <= 6) names.push("stairs");
  if (hasSpaces && count >= 4 && Math.max(letters(words[0].text), letters(words.at(-1)!.text)) >= 4) names.push("column");
  return names;
}

/** One layout per line. Neighbours never look the same if there is a choice. */
export function planLayouts(texts: Parameters<typeof suitable>[0][], salt = 0): LayoutName[] {
  const used = new Map<LayoutName, number>();
  const plan: LayoutName[] = [];
  texts.forEach((text, i) => {
    const recent = plan.slice(-2);
    let choice = suitable(text).filter((name) => !recent.includes(name));
    if (choice.length === 0) choice = suitable(text).filter((name) => name !== plan.at(-1));
    // The one that was used least so far; chance only decides between equals.
    const score = (name: LayoutName) => (used.get(name) ?? 0) + random(i * 31 + LAYOUTS.indexOf(name) + salt * 977) * 0.9;
    const name = choice.reduce((best, other) => (score(other) < score(best) ? other : best));
    used.set(name, (used.get(name) ?? 0) + 1);
    plan.push(name);
  });
  return plan;
}

/** Rows that fill the box from edge to edge. */
function stack(text: Text, from: number, to: number, box: Rect, maxStretch: number): Item[] {
  const { rowHeight, measure, hasSpaces } = text;
  const words = text.words.slice(from, to);
  if (words.length === 0) return [];
  const widths = words.map((word) => measure(word.text, 0));
  const space = hasSpaces ? measure(" ", 0) * WORD_SPACE : 0;
  const rows: Row[] = layoutPoster(widths, space, box.width, box.height, rowHeight);
  const total = rows.reduce((sum, row) => sum + row.size * rowHeight, 0);
  const stretch = Math.min(maxStretch, box.height / total);
  const lengthOf = (row: Row) =>
    (widths.slice(row.from, row.to).reduce((sum, width) => sum + width, 0) + space * (row.to - row.from - 1)) * row.size;
  // Wider letters, too, if even the longest row leaves room.
  const wide = Math.min(MAX_WIDE, box.width / Math.max(...rows.map(lengthOf)));
  let y = box.y + (box.height - total * stretch) / 2;
  return rows.flatMap((row) => {
    const height = row.size * rowHeight * stretch;
    const inks = widths.slice(row.from, row.to).map((width) => width * row.size * wide);
    const ink = inks.reduce((sum, width) => sum + width, 0);
    // Spread the words, but keep them together if the row is far too short.
    const gap = inks.length > 1 ? Math.min((box.width - ink) / (inks.length - 1), space * row.size * wide * 2.5) : 0;
    let x = box.x;
    const items = inks.map((width, i): Item => {
      const at = row.from + i;
      const item: Item = {
        text: words[at].text,
        word: from + at,
        along: 0,
        x: x + width / 2,
        y: y + height / 2,
        size: row.size,
        stretch: [wide, stretch],
        angle: 0,
        face: 0,
      };
      x += width + gap;
      return item;
    });
    y += height;
    return items;
  });
}

const turn = (items: Item[], angle: number, x: number, y: number): Item[] =>
  items.map((item) => {
    const [dx, dy] = [item.x - x, item.y - y];
    return {
      ...item,
      x: x + dx * Math.cos(angle) - dy * Math.sin(angle),
      y: y + dx * Math.sin(angle) + dy * Math.cos(angle),
      angle: item.angle + angle,
    };
  });

/** One word that fills a box, stretched a little if that helps. */
function fill(text: Text, word: number, box: Rect): Item {
  const width = text.measure(text.words[word].text, 0);
  let size = Math.min(box.width / width, (box.height / text.rowHeight) * 1.0);
  const tall = Math.min(box.height / (size * text.rowHeight), 1.7);
  const wide = Math.min(box.width / (width * size), 1.3);
  return {
    text: text.words[word].text,
    word,
    along: 0,
    x: box.x + box.width / 2,
    y: box.y + box.height / 2,
    size,
    stretch: [wide, tall],
    angle: 0,
    face: 0,
  };
}

export function layoutSheet(name: LayoutName, text: Text, width: number, seed: number): Item[] {
  const box = { x: MARGIN, y: MARGIN, width: width - MARGIN * 2, height: PAGE - MARGIN * 2 };
  const { words, measure, rowHeight, hasSpaces } = text;
  const count = words.length;
  const side = random(seed + 5) < 0.5 ? -1 : 1;
  const space = hasSpaces ? measure(" ", 0) * WORD_SPACE : 0;

  switch (name) {
    case "block":
      return stack(text, 0, count, box, 1.45);

    case "tilt": {
      const angle = side * (0.09 + random(seed) * 0.08);
      const [cos, sin] = [Math.cos(angle), Math.abs(Math.sin(angle))];
      const { width: w, height: h } = box;
      const fit = Math.min(w / (w * cos + h * sin), h / (w * sin + h * cos));
      const inner = { x: (width - w * fit) / 2, y: (PAGE - h * fit) / 2, width: w * fit, height: h * fit };
      return turn(stack(text, 0, count, inner, 1.45), angle, width / 2, PAGE / 2);
    }

    case "giant": {
      const key = keyWord(words);
      const parts = [key > 0, key < count - 1];
      const small = parts[0] && parts[1] ? 0.23 : 0.32;
      const before = parts[0] ? box.height * small : 0;
      const after = parts[1] ? box.height * small : 0;
      const gap = 20;
      const bleed = width * BLEED;
      const middle = { x: -bleed, y: box.y + before + gap, width: width + bleed * 2, height: box.height - before - after - gap * 2 };
      return [
        ...stack(text, 0, key, { ...box, height: before }, 1.2),
        fill(text, key, middle),
        ...stack(text, key + 1, count, { ...box, y: box.y + box.height - after, height: after }, 1.2),
      ];
    }

    case "echo": {
      const length = words.reduce((sum, word) => sum + measure(word.text, 0), 0) + space * (count - 1);
      const natural = (box.width / length) * rowHeight;
      const copies = Math.min(Math.max(Math.round(box.height / natural), 3), 7);
      const height = box.height / copies;
      const live = Math.floor(random(seed + 9) * copies);
      return Array.from({ length: copies }, (_, copy) => {
        const row = stack(text, 0, count, { ...box, y: box.y + copy * height, height }, 1.6);
        // More than one row would make the copies hard to tell apart.
        return row.map((item): Item => (copy === live ? item : { ...item, ghost: true, delay: Math.abs(copy - live) * 0.07 }));
      }).flat();
    }

    case "ring": {
      const parts = words.flatMap(({ text: word }, i) => {
        const all = [...word];
        const spaced = i < count - 1 ? measure(" ", 1) : 0;
        return all.map((letter, j) => ({
          letter,
          word: i,
          along: j / all.length,
          width: measure(letter, 1),
          after: j === all.length - 1 ? spaced : 0,
        }));
      });
      const length = parts.reduce((sum, part) => sum + part.width + part.after, 0);
      const outer = Math.min(box.width, box.height) / 2;
      const arc = Math.PI * 1.72;
      // The letters stand on the inner circle, whose size depends on theirs.
      const size = Math.min((outer * arc) / (length + rowHeight * arc * 0.5), outer * 0.5);
      const radius = outer - size * rowHeight * 0.5;
      let angle = -(length * size) / radius / 2;
      return parts.map((part): Item => {
        const half = (part.width * size) / radius / 2;
        const at = angle + half;
        angle += half * 2 + (part.after * size) / radius;
        return {
          text: part.letter,
          word: part.word,
          along: part.along,
          x: width / 2 + Math.sin(at) * radius,
          y: PAGE / 2 - Math.cos(at) * radius,
          size,
          stretch: [1, 1],
          angle: at,
          face: 1,
        };
      });
    }

    case "stairs": {
      const height = box.height / count;
      return words.map((_, i): Item => {
        const step = side > 0 ? i / (count - 1) : 1 - i / (count - 1);
        const item = fill(text, i, { x: 0, y: box.y + i * height, width: box.width * 0.62, height: height * 0.99 });
        const own = measure(item.text, 0) * item.size * item.stretch[0];
        return { ...item, x: box.x + own / 2 + (box.width - own) * step };
      });
    }

    case "column": {
      const isFirst = letters(words[0].text) >= letters(words.at(-1)!.text);
      const part = Math.min(box.width * 0.34, 520);
      const standing = fill(text, isFirst ? 0 : count - 1, { x: 0, y: 0, width: box.height, height: part });
      const rest = { ...box, x: isFirst ? box.x + part + 28 : box.x, width: box.width - part - 28 };
      const item: Item = {
        ...standing,
        x: isFirst ? box.x + part / 2 : box.x + box.width - part / 2,
        y: PAGE / 2,
        angle: isFirst ? -Math.PI / 2 : Math.PI / 2,
      };
      return isFirst ? [item, ...stack(text, 1, count, rest, 1.45)] : [...stack(text, 0, count - 1, rest, 1.45), item];
    }
  }
}

/** The upright box around an item. */
export function boundsOf({ x, y, size, stretch, angle, text, face }: Item, { measure, rowHeight }: Text): Rect {
  const w = measure(text, face) * size * stretch[0];
  const h = rowHeight * size * stretch[1];
  const [cos, sin] = [Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle))];
  const [width, height] = [w * cos + h * sin, w * sin + h * cos];
  return { x: x - width / 2, y: y - height / 2, width, height };
}

/** For each corner (top left, top right, bottom left, bottom right), how large a scrap may be. */
export function freeCorners(bounds: Rect[], width: number) {
  return [
    [0, 0],
    [width, 0],
    [0, PAGE],
    [width, PAGE],
  ].map(([cx, cy]) => {
    const nearest = bounds.reduce((least, { x, y, width: w, height: h }) => {
      const dx = Math.max(x - cx, cx - x - w, 0);
      const dy = Math.max(y - cy, cy - y - h, 0);
      return Math.min(least, Math.hypot(dx, dy));
    }, 460);
    return Math.max(nearest - 20, 0);
  });
}
