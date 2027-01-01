import { useMemo, useRef } from "react";
import { type Block, createDive } from "../dive/engine";
import { TITLE_MS, rollOf, viewAt } from "../dive/flight";
import { useFrame } from "../frame";
import { player } from "../player";
import { useStore } from "../store";
import { type Verse, splitWords } from "../timing";
import { TINTS, once, useLetterings, useStageCanvas } from "./glScene";

export const dive = once(createDive);

export function Dive() {
  const ref = useRef<HTMLDivElement>(null);
  const aspect = useStageCanvas(ref, dive);
  const { verses, index, song, title, letteringOf } = useLetterings(Math.min(Math.max(aspect, 0.6), 1.9), 0.03);
  const cover = useStore(player, (state) => state.cover);
  const artist = useMemo((): Verse => {
    const text = song?.artist || title.text;
    return { text, from: -2, to: -1, words: splitWords(text).map((word) => ({ text: word, from: -2, to: -1 })) };
  }, [song, title]);

  useFrame((frame) => {
    const engine = dive();
    if (!engine || !aspect) return;
    const { position } = frame;
    const now = verses.length > 0 ? index : Math.floor(Math.max(position, 0) / TITLE_MS);
    const verseOf = (i: number) => (verses.length === 0 ? (i % 2 === 0 ? title : artist) : i === -1 ? title : verses[i]);
    // The one that was just passed, this one, and the next in the distance.
    const blocks = [now - 1, now, now + 1].flatMap((i): Block[] => {
      const verse = i < -1 || (verses.length === 0 && i < 0) ? undefined : verseOf(i);
      return verse ? [{ verse, index: i, lettering: letteringOf(verse) }] : [];
    });
    engine.draw(frame, { ...viewAt(verses, index, position), rollOf, fit: 3.45 }, blocks, cover, TINTS);
  });
  return <div ref={ref} className="scene dive" />;
}
