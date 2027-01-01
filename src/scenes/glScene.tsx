import { type RefObject, useEffect, useMemo, useRef } from "react";
import type { Cover } from "../art";
import { EFFECT_COLORS, startEffect } from "../Effects";
import { hexToRgb } from "../color";
import { type Frame, useFrame } from "../frame";
import { type Lettering, drawLettering } from "../lettering";
import type { Effect } from "../meaning";
import type { Verse } from "../timing";
import { useLine, useSize, useTitle } from "./shared";

/** The main color of each effect. */
export const TINTS = Object.fromEntries(
  Object.entries(EFFECT_COLORS).map(([effect, colors]) => [effect, hexToRgb(colors[effect === "fire" ? 1 : 0])]),
) as unknown as Record<Effect, number[]>;

/** Songs without lyrics show their title for this long, then only the picture. */
const SWAP_MS = 9000;
const KEEP = 5;

/** Engines are made once and kept, because preparing the graphics card would stall a scene change. */
export function once<T>(make: () => T) {
  let made: { engine: T } | undefined;
  return () => (made ??= { engine: make() }).engine;
}

/** Puts an engine's canvas into the scene, and returns the shape of the scene. */
export function useStageCanvas(ref: RefObject<HTMLDivElement | null>, get: () => { canvas: HTMLCanvasElement } | null) {
  useEffect(() => {
    const canvas = get()?.canvas;
    if (canvas) ref.current!.append(canvas);
    return () => canvas?.remove();
  }, []);
  const { width, height } = useSize(ref);
  return width && height ? width / height : 0;
}

/** Draws lines ahead of time, and remembers the last few. */
export function useLetterings(aspect: number, margin?: number) {
  const { verses, verse, index, resting } = useLine();
  const { song, title } = useTitle();
  const cache = useMemo(() => new Map<Verse, Lettering>(), [aspect, verses, title]);
  const letteringOf = (line: Verse) => {
    let lettering = cache.get(line);
    if (!lettering) {
      cache.set(line, (lettering = drawLettering(line, aspect, margin, line.to < 0)));
      if (cache.size > KEEP) cache.delete(cache.keys().next().value!);
    }
    return lettering;
  };
  const next = verses[index + 1] as Verse | undefined;
  useEffect(() => {
    if (!aspect || !next) return;
    const id = requestIdleCallback(() => letteringOf(next), { timeout: 1500 });
    return () => cancelIdleCallback(id);
  }, [aspect, next, cache]);
  return { verses, verse, index, resting, song, title, letteringOf };
}

interface FlatEngine {
  canvas: HTMLCanvasElement;
  /** `now` is the time in the line, in seconds. */
  draw(frame: Frame, lettering: Lettering | null, now: number, cover: Cover | null, tints: typeof TINTS): void;
}

/** A scene whose words stay flat on the screen: one line at a time, and nothing in the breaks. */
export function useFlatScene(ref: RefObject<HTMLDivElement | null>, get: () => FlatEngine | null, cover: Cover | null) {
  const aspect = useStageCanvas(ref, get);
  const { verses, verse, resting, title, letteringOf } = useLetterings(aspect);
  const acted = useRef<object | null>(null);
  useFrame((frame) => {
    const engine = get();
    if (!engine || !aspect) return;
    const { position } = frame;
    let line: Verse | null = verse ?? title;
    if (resting || (verses.length === 0 && position % (SWAP_MS * 2) > SWAP_MS)) line = null;
    const lettering = line && letteringOf(line);
    engine.draw(frame, lettering, verse ? (position - verse.from) / 1000 : 0, cover, TINTS);

    // The word that is being sung acts out what it means.
    const at = verse && lettering ? verse.words.findIndex((word) => word.from <= position && position < word.to) : -1;
    const word = verse?.words[at];
    if (word?.effect && acted.current !== word && ref.current!.closest(".stage.current")) {
      const { clientWidth, clientHeight } = ref.current!;
      const { x, y, width, height } = lettering!.words[at];
      const rect = { left: x * clientWidth, top: y * clientHeight, width: width * clientWidth, height: height * clientHeight };
      startEffect(word.effect, () => rect);
    }
    acted.current = word ?? null;
  });
}
