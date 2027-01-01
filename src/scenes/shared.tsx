import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { actOut } from "../Effects";
import { useFrame } from "../frame";
import type { Song } from "../ipc";
import { player } from "../player";
import { useStore } from "../store";
import { type Verse, activeVerse, isResting, splitWords, wordProgress } from "../timing";

/** The line being sung, updated only when it changes. */
export function useLine() {
  const verses = useStore(player, (state) => state.verses);
  const [line, setLine] = useState({ index: -1, resting: false });
  useFrame(({ position }) => {
    const index = activeVerse(verses, position);
    const resting = isResting(verses, index, position);
    if (index !== line.index || resting !== line.resting) setLine({ index, resting });
  });
  // For one frame after a song change, the index still belongs to the previous lyrics.
  const verse = verses[line.index] as Verse | undefined;
  return { verses, verse, index: verse ? line.index : -1, resting: line.resting && !!verse };
}

/** The song title in the shape of a lyric line, for songs or moments without lyrics. */
export function useTitle(): { song: Song | null; title: Verse } {
  const song = useStore(player, (state) => state.song);
  const title = useMemo(() => {
    const text = song?.title ?? "Play something";
    return { text, from: -2, to: -1, words: splitWords(text).map((word) => ({ text: word, from: -2, to: -1 })) };
  }, [song]);
  return { song, title };
}

/** Words that light up as they are sung. The stylesheet reads `--p`, from 0 to 1. */
export function Words({ verse }: { verse: Verse }) {
  const ref = useRef<HTMLSpanElement>(null);
  useFrame(({ position }) => {
    const spans = ref.current!.children;
    verse.words.forEach((word, i) => {
      const span = spans[i] as HTMLElement;
      const value = wordProgress(word, position);
      actOut(span, word.effect, value);
      const progress = value.toFixed(3);
      if (span.dataset.p !== progress) {
        span.dataset.p = progress;
        span.style.setProperty("--p", progress);
      }
    });
  });
  return (
    <span ref={ref}>
      {verse.words.flatMap(({ text, effect }, i) => [
        <span key={i} className={effect ? `word fx-${effect}` : "word"}>
          {text.trimEnd()}
        </span>,
        /\s$/.test(text) ? " " : "",
      ])}
    </span>
  );
}

/** Size of an element in CSS pixels. */
export function useSize(ref: RefObject<HTMLElement | null>) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width, height });
    });
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

/** Matches the canvas to its size on screen and returns a context that draws in CSS pixels. */
export function prepareCanvas(canvas: HTMLCanvasElement) {
  const { clientWidth: width, clientHeight: height } = canvas;
  const ratio = Math.min(devicePixelRatio, 2);
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  const context = canvas.getContext("2d")!;
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  return { context, width, height, ratio };
}

export const clamp = (value: number, from = 0, to = 1) => Math.min(Math.max(value, from), to);
export const mix = (from: number, to: number, amount: number) => from + (to - from) * amount;
export const easeOut = (t: number) => 1 - (1 - clamp(t)) ** 3;
