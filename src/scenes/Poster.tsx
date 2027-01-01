import { useEffect, useMemo, useRef } from "react";
import { startEffect } from "../Effects";
import { css } from "../color";
import { type Frame, useFrame } from "../frame";
import { player } from "../player";
import { PAGE, planLayouts, random, suitable } from "../poster/layout";
import { createPress } from "../poster/engine";
import { type Sheet, makeSheet, press, toText } from "../poster/sheet";
import { useStore } from "../store";
import { type Verse, activeVerse, isResting } from "../timing";
import { once, useStageCanvas } from "./glScene";
import { clamp, useTitle } from "./shared";

export const poster = once(createPress);

/** The next poster is uncovered this much before its first word, if the singer pauses that long. */
const EARLY_MS = 320;
/** Without lyrics, the title gets a new poster every few seconds. */
const TITLE_MS = 9000;
const KEEP = 6;
const MAX_EFFECT = PAGE * 0.18;
const calm = matchMedia("(prefers-reduced-motion: reduce)");

const CREAM = [0.95, 0.935, 0.9];
type Colors = Frame["colors"];
const dim = (color: number[], deep: number[], amount: number) => color.map((v, i) => v * amount + deep[i] * (1 - amount));

/**
 * Two strong colors that are far apart turn to mud between fine dots, so the second one gets lighter.
 * One that is too close to the paper gets darker, so the picture shows.
 */
function clear(color: number[], paper: number[], deep: number[]) {
  if (Math.hypot(...color.map((v, i) => v - paper[i])) < 0.3) return dim(paper, deep, 0.62);
  const strength = (rgb: number[]) => Math.max(...rgb) - Math.min(...rgb);
  const between = strength(color.map((v, i) => (v + paper[i]) / 2));
  const mud = clamp(1 - between / (0.7 * Math.min(strength(color), strength(paper)) + 0.001));
  return color.map((v, i) => v + (CREAM[i] - v) * mud * 0.85);
}

/** Paper, second color and ink, all from the cover. Light on dark or dark on light, so words stay clear. */
const PRINTS: ((colors: Colors) => { paper: number[]; spot: number[]; ink: number[]; isDark: boolean })[] = [
  ({ deep, a, b }) => ({ paper: a, spot: clear(b, a, deep), ink: deep, isDark: false }),
  ({ deep, a }) => ({ paper: deep, spot: dim(a, deep, 0.6), ink: CREAM, isDark: true }),
  ({ deep, a }) => ({ paper: CREAM, spot: clear(a, CREAM, deep), ink: deep, isDark: false }),
  ({ deep, b, c }) => ({ paper: b, spot: clear(c, b, deep), ink: deep, isDark: false }),
  ({ deep, a, c }) => ({ paper: deep, spot: dim(c, deep, 0.5), ink: a, isDark: true }),
  ({ deep, c }) => ({ paper: c, spot: clear(CREAM, c, deep), ink: deep, isDark: false }),
];

/** Prints that look good without any words. */
const CONTRASTY = [1, 2, 4];

/** Every line is a poster: printed from the cover, stamped on word by word, and torn off for the next. */
export function Poster() {
  const ref = useRef<HTMLDivElement>(null);
  const aspect = useStageCanvas(ref, poster);
  const width = Math.round(PAGE * aspect);
  const verses = useStore(player, (state) => state.verses);
  const cover = useStore(player, (state) => state.cover);
  const { song, title } = useTitle();
  /** Flames and so on stop when their poster is torn off. */
  const shown = useRef<Sheet | null>(null);
  const acted = useRef<object | null>(null);
  /** A drop gives the line on screen a new poster. */
  const drops = useRef({ index: -2, count: 0 });

  const makeAt = useMemo(() => {
    const cache = new Map<string, Sheet>();
    const plan = planLayouts(verses.map(toText));
    const titleText = toText(title);
    const titlePlan = planLayouts(Array(24).fill(titleText));
    return (index: number, isRest: boolean, salt: number) => {
      const key = `${index} ${isRest} ${salt}`;
      let sheet = cache.get(key);
      if (!sheet) {
        const verse = (index >= 0 && verses[index]) || title;
        const isTitle = verse === title;
        const seed = index * 17 + salt * 101 + (isRest ? 7 : 0) + 40;
        const print = isRest
          ? CONTRASTY[(index + 1) % CONTRASTY.length]
          : ((index + 1) * (verses.length ? 1 : 5) + salt * 3 + 1) % PRINTS.length;
        let name = isTitle ? titlePlan[(index + 1) % titlePlan.length] : plan[index];
        if (salt > 0) {
          const others = suitable(toText(verse)).filter((other) => other !== name);
          name = others[Math.floor(random(seed) * others.length)] ?? name;
        }
        sheet = makeSheet(verse, isRest ? null : name, width, seed, {
          print,
          isBurst: salt > 0,
          credit: isTitle ? song?.artist : undefined,
        });
        cache.set(key, sheet);
        if (cache.size > KEEP) cache.delete(cache.keys().next().value!);
      }
      return sheet;
    };
  }, [verses, title, song, width]);

  /** Prepared while nothing else happens, so that the change itself is smooth. */
  const prepared = useRef("");
  const idle = useRef(0);
  useEffect(() => () => cancelIdleCallback(idle.current), []);

  useFrame((frame) => {
    const engine = poster();
    if (!engine || !aspect) return;
    const { position, drop, bass, beat, colors } = frame;

    let index: number;
    let isRest = false;
    let left = 1;
    if (verses.length === 0) index = Math.floor(Math.max(position, 0) / TITLE_MS);
    else {
      const current = activeVerse(verses, position);
      const next = verses[current + 1] as Verse | undefined;
      const end = verses[current]?.to ?? -Infinity;
      const isEarly = next && position >= Math.max(next.from - EARLY_MS, end);
      index = isEarly ? current + 1 : current;
      isRest = !isEarly && isResting(verses, current, position);
      if (isRest) left = next ? clamp((next.from - position) / (next.from - end)) : 1;
    }

    if (drops.current.index !== index) drops.current = { index, count: 0 };
    if (drop > 0 && !isRest) drops.current.count++;
    const sheet = makeAt(index, isRest, drops.current.count);
    shown.current = sheet;

    const upcoming = `${width} ${verses.length} ${song?.title} ${index}`;
    if (prepared.current !== upcoming) {
      prepared.current = upcoming;
      cancelIdleCallback(idle.current);
      idle.current = requestIdleCallback(
        () => {
          makeAt(index, false, 1);
          if (verses.length === 0 || index + 1 < verses.length) makeAt(index + 1, false, 0);
        },
        { timeout: 1500 },
      );
    }

    const print = PRINTS[sheet.print](colors);
    // In a break, the disc has shrunk to nothing by the time the singing starts again.
    const disc = isRest ? left * PAGE * 0.47 * (0.94 + bass * 0.1 + beat * 0.05) : sheet.disc * (0.9 + bass * 0.12 + beat * 0.05);
    engine.draw(frame, sheet, { letters: press(sheet, position, beat), colors: print, disc, isStill: calm.matches }, cover);

    // The word that is being sung throws off flames, drops and so on, printed in the same ink.
    const at = isRest || index < 0 ? -1 : sheet.verse.words.findIndex((word) => word.from <= position && position < word.to);
    const word = sheet.verse.words[at];
    if (word?.effect && acted.current !== word && ref.current!.closest(".stage.current")) {
      const scale = ref.current!.clientHeight / PAGE;
      const boxes = sheet.bounds.filter((_, i) => sheet.items[i].word === at && !sheet.items[i].ghost);
      const [x, y] = [Math.min(...boxes.map((box) => box.x)), Math.min(...boxes.map((box) => box.y))];
      const [right, bottom] = [Math.max(...boxes.map((box) => box.x + box.width)), Math.max(...boxes.map((box) => box.y + box.height))];
      // Flames as tall as a giant word would hide all the others.
      const height = Math.min(bottom - y, MAX_EFFECT);
      const top = word.effect === "fire" || word.effect === "heart" ? y : (y + bottom - height) / 2;
      const rect = { left: x * scale, top: top * scale, width: (right - x) * scale, height: height * scale };
      startEffect(word.effect, () => (shown.current === sheet ? rect : null), { ink: css(print.ink), paper: css(print.paper) });
    }
    acted.current = word ?? null;
  });

  return <div ref={ref} className="scene poster" />;
}
