import { appWindow, backend } from "./ipc";
import { clock, currentDelay, player, seekTo, setDelay } from "./player";
import { SCENES, type SceneName, saveSettings, settings } from "./settings";
import { createStore } from "./store";

const SEEK_STEP_MS = 5000;
export const DELAY_STEP_MS = 100;
const TOAST_MS = 1600;

/** A short message in the middle of the screen, for changes made with the keyboard. */
export const toast = createStore({ text: "", id: 0 });
let toastTimer = 0;
function show(text: string) {
  toast.set({ text, id: toast.get().id + 1 });
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.set({ text: "" }), TOAST_MS);
}

export const formatDelay = (ms: number) => `${ms > 0 ? "+" : ms < 0 ? "−" : ""}${(Math.abs(ms) / 1000).toFixed(1)} s`;

export function setScene(scene: SceneName) {
  const { director, scene: old } = settings.get();
  if (!director && scene === old) return;
  saveSettings({ scene, director: false });
  show(scene[0].toUpperCase() + scene.slice(1));
}

export function setDirector() {
  if (settings.get().director) return;
  saveSettings({ director: true });
  show("Director");
}

export function changeDelay(by: number) {
  if (!player.get().song) return;
  setDelay(currentDelay() + by);
  show(`Lyrics ${formatDelay(currentDelay())}`);
}

export async function toggleFullscreen(on?: boolean) {
  if (!appWindow) return;
  await appWindow.setFullscreen(on ?? !(await appWindow.isFullscreen()));
}

export function setOverlay(on: boolean) {
  saveSettings({ overlay: on, overlayMoving: false });
  void backend.setOverlay(on, settings.get().overlayPosition);
}

export function moveOverlay(moving: boolean) {
  saveSettings({ overlayMoving: moving });
  void backend.setOverlayMovable(moving);
}

const seekBy = (ms: number) => seekTo(clock.now(performance.now()) + ms);

const KEYS: Record<string, () => void> = {
  " ": () => void backend.control("toggle"),
  ArrowLeft: () => seekBy(-SEEK_STEP_MS),
  ArrowRight: () => seekBy(SEEK_STEP_MS),
  "[": () => changeDelay(-DELAY_STEP_MS),
  "]": () => changeDelay(DELAY_STEP_MS),
  f: () => void toggleFullscreen(),
  F11: () => void toggleFullscreen(),
  Escape: () => void toggleFullscreen(false),
  o: () => {
    setOverlay(!settings.get().overlay);
    show(settings.get().overlay ? "Overlay on" : "Overlay off");
  },
  "0": setDirector,
  ...Object.fromEntries(SCENES.map((scene, i) => [String(i + 1), () => setScene(scene)])),
};

export function onKey(event: KeyboardEvent) {
  if (event.ctrlKey || event.altKey || event.metaKey) return;
  const target = event.target as HTMLElement;
  // Buttons and the seek bar handle these themselves.
  if (event.key === " " && target.closest("button")) return;
  if (event.key.startsWith("Arrow") && target.closest("input")) return;
  const action = KEYS[event.key.length === 1 ? event.key.toLowerCase() : event.key];
  if (!action) return;
  event.preventDefault();
  action();
}
