import { useRef } from "react";
import { createTrip } from "../trip/engine";
import { player } from "../player";
import { useStore } from "../store";
import { once, useFlatScene } from "./glScene";

export const trip = once(createTrip);

export function Trip() {
  const ref = useRef<HTMLDivElement>(null);
  useFlatScene(ref, trip, useStore(player, (state) => state.cover));
  return <div ref={ref} className="scene trip" />;
}
