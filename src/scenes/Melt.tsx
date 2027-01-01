import { useRef } from "react";
import { createMelt } from "../melt/engine";
import { player } from "../player";
import { useStore } from "../store";
import { once, useFlatScene } from "./glScene";

export const melt = once(createMelt);

export function Melt() {
  const ref = useRef<HTMLDivElement>(null);
  useFlatScene(ref, melt, useStore(player, (state) => state.cover));
  return <div ref={ref} className="scene melt" />;
}
