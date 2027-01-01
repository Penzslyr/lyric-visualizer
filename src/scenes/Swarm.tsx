import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "../frame";
import { player } from "../player";
import { useStore } from "../store";
import { createSwarm } from "../swarm/engine";
import { type Shape, coverShape, lineShape } from "../swarm/shape";
import type { Verse } from "../timing";
import { once, useStageCanvas } from "./glScene";
import { useLine, useTitle } from "./shared";

export const swarm = once(createSwarm);

/** Songs without lyrics alternate between the cover and the title. */
const SWAP_MS = 9000;
const calm = matchMedia("(prefers-reduced-motion: reduce)");

/** Hundreds of thousands of particles build each line, and fly apart for the next one. */
export function Swarm() {
  const ref = useRef<HTMLDivElement>(null);
  const aspect = useStageCanvas(ref, swarm);
  const { verses, verse, index, resting } = useLine();
  const { title } = useTitle();
  const cover = useStore(player, (state) => state.cover);

  const lines = useMemo(() => new Map<Verse, Shape>(), [aspect, verses]);
  const lineOf = (line: Verse) => {
    let shape = lines.get(line);
    if (!shape) {
      lines.set(line, (shape = lineShape(line, aspect)));
      // Each one takes 2 MB, so only keep the newest few.
      if (lines.size > 4) lines.delete(lines.keys().next().value!);
    }
    return shape;
  };
  const titleShape = useMemo(() => (aspect ? coverShape(cover, title, aspect) : null), [cover, title, aspect]);
  const restShape = useMemo(() => (aspect && cover ? coverShape(cover, null, aspect) : titleShape), [cover, titleShape, aspect]);

  // Prepare the next line early, so that the change itself is smooth.
  const next = verses[index + 1] as Verse | undefined;
  useEffect(() => {
    if (!aspect || !next) return;
    const id = requestIdleCallback(() => lineOf(next), { timeout: 1500 });
    return () => cancelIdleCallback(id);
  }, [aspect, next]);

  useFrame((frame) => {
    const particles = swarm();
    if (!particles || !aspect || !titleShape || !restShape) return;
    let shape: Shape;
    if (verse && !resting) shape = lineOf(verse);
    else if (verse) shape = restShape;
    else if (verses.length === 0 && frame.position % (SWAP_MS * 2) > SWAP_MS) shape = restShape;
    else shape = titleShape;
    particles.build(shape, calm.matches ? 0 : 1);
    particles.draw(frame, verse && !resting ? (frame.position - verse.from) / 1000 : 0);
  });

  return <div ref={ref} className="scene swarm" />;
}
