import { createStore } from "./store";

export const SCENES = ["aurora", "vinyl", "poster", "ridge", "swarm", "dive", "melt", "trip"] as const;
export type SceneName = (typeof SCENES)[number];

interface Settings {
  /** The app picks the scenes to fit the song. */
  director: boolean;
  scene: SceneName;
  /** Lyric delay in ms per song; positive shows the lyrics later. */
  delays: Record<string, number>;
  overlay: boolean;
  overlayMoving: boolean;
  overlayPosition: [number, number] | null;
}

const KEY = "settings";
const DEFAULTS: Settings = {
  director: true,
  scene: "aurora",
  delays: {},
  overlay: false,
  overlayMoving: false,
  overlayPosition: null,
};

function load(): Settings {
  try {
    const saved = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
    return SCENES.includes(saved.scene) ? saved : { ...saved, scene: DEFAULTS.scene };
  } catch {
    return DEFAULTS;
  }
}

export const settings = createStore(load());

export function saveSettings(change: Partial<Settings>) {
  settings.set(change);
  localStorage.setItem(KEY, JSON.stringify(settings.get()));
}

// The main window and the overlay share the same storage.
window.addEventListener("storage", (event) => {
  if (event.key === KEY) settings.set(load());
});
