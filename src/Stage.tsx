import { useEffect, useMemo, useRef, useState } from "react";
import { Impact } from "./Impact";
import { Effects } from "./Effects";
import { toggleFullscreen } from "./actions";
import { type Cut, cutAt, dropScene, planCuts } from "./director";
import { useFrame } from "./frame";
import { player } from "./player";
import { Aurora } from "./scenes/Aurora";
import { Dive, dive } from "./scenes/Dive";
import { Melt, melt } from "./scenes/Melt";
import { Poster, poster } from "./scenes/Poster";
import { Ridge } from "./scenes/Ridge";
import { Swarm, swarm } from "./scenes/Swarm";
import { Trip, trip } from "./scenes/Trip";
import { Vinyl } from "./scenes/Vinyl";
import { type SceneName, settings } from "./settings";
import { createStore, useStore } from "./store";
import { songKey } from "./timing";

const SCENE = {
  aurora: Aurora,
  vinyl: Vinyl,
  poster: Poster,
  ridge: Ridge,
  swarm: Swarm,
  dive: Dive,
  melt: Melt,
  trip: Trip,
};
/** A scene is set up behind the curtain this long before its cut. */
const PREPARE_MS = 2500;
/** As long as the slowest transition in the stylesheet. */
const CHANGE_MS = 1000;
/** A drop changes the scene, unless the plan does so anyway around that time. */
const DROP_ROOM_MS = 5000;

interface Show {
  scene: SceneName;
  /** The scene that will be needed soon. */
  next?: SceneName;
  loud: boolean;
}

/** The scene on screen, which the controls show as well. */
export const show = createStore<Show>({ scene: settings.get().scene, loud: false });

function useDirector() {
  const director = useStore(settings, (state) => state.director);
  const scene = useStore(settings, (state) => state.scene);
  const song = useStore(player, (state) => state.song);
  const verses = useStore(player, (state) => state.verses);
  const status = useStore(player, (state) => state.status);
  // Without lyrics yet, wait instead of planning a tour that is thrown away a second later.
  const cuts = useMemo(
    () => (song && status !== "searching" ? planCuts(verses, song.duration_ms, songKey(song)) : null),
    [song, verses, status],
  );
  /** The change that a drop made, which holds until the next planned cut. */
  const surprise = useRef<{ cut: Cut; scene: SceneName } | null>(null);
  useFrame(({ position, drop }) => {
    let wanted: Show = { scene, loud: false };
    if (director && cuts) {
      const { current, next } = cutAt(cuts, position);
      const isSoon = next && next.at - position < PREPARE_MS;
      const hasRoom = position - current.at > DROP_ROOM_MS && !(next && next.at - position < DROP_ROOM_MS);
      if (drop > 0 && hasRoom) surprise.current = { cut: current, scene: dropScene(show.get().scene) };
      const scene = surprise.current?.cut === current ? surprise.current.scene : current.scene;
      wanted = {
        scene,
        loud: current.loud || scene !== current.scene,
        next: isSoon ? next.scene : undefined,
      };
    } else if (director) {
      wanted = { scene: show.get().scene, loud: false };
    }
    const now = show.get();
    if (now.scene !== wanted.scene || now.next !== wanted.next) show.set({ next: undefined, ...wanted });
  });
}

export function Stage() {
  useDirector();
  const { scene, next, loud } = useStore(show, (state) => state);
  const [previous, setPrevious] = useState<SceneName | null>(null);
  const [current, setCurrent] = useState(scene);
  // Adjusting state while rendering keeps the old scene mounted without a gap.
  if (scene !== current) {
    setPrevious(current);
    setCurrent(scene);
  }
  useEffect(() => {
    if (!previous) return;
    const timer = setTimeout(() => setPrevious(null), CHANGE_MS);
    return () => clearTimeout(timer);
  }, [previous, current]);

  // Preparing the graphics card takes a moment per scene, so do it while nothing is happening.
  useEffect(() => {
    const engines = [poster, swarm, dive, melt, trip];
    let id = 0;
    const prepare = () => {
      engines.shift()?.();
      if (engines.length > 0) id = requestIdleCallback(prepare, { timeout: 3000 });
    };
    id = requestIdleCallback(prepare, { timeout: 3000 });
    return () => cancelIdleCallback(id);
  }, []);

  const names = [...new Set([previous, current, next].filter((name) => name != null))].sort();
  return (
    <div className="stages" onDoubleClick={() => toggleFullscreen()}>
      <Impact>
        {names.map((name) => {
          const Scene = SCENE[name];
          const role =
            name === current
              ? `current ${loud ? "loud" : "calm"}`
              : name === previous
                ? "leaving"
                : "waiting";
          return (
            <div key={name} className={`stage ${role}`}>
              <Scene />
            </div>
          );
        })}
        <Effects />
      </Impact>
    </div>
  );
}
