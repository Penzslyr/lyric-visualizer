import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";

export interface Song {
  title: string;
  artist: string;
  duration_ms: number;
}

export interface Playback {
  song: Song | null;
  playing: boolean;
  position_ms: number;
  can_seek: boolean;
}

export interface Line {
  at_ms: number;
  end_ms: number | null;
  text: string;
  words: { at_ms: number; text: string }[];
}

export type Lyrics =
  | { status: "searching" | "instrumental" | "missing" | "failed" }
  | { status: "synced"; lines: Line[] };

export interface Art {
  url: string;
  app: string;
}

export interface Events {
  spectrum: { bands: number[]; beat: number; build: number; drop: number };
  playback: Playback;
  lyrics: Lyrics;
  art: Art | null;
  /** False while the main window is minimized or behind another window. */
  seen: boolean;
}

export interface Backend {
  on<K extends keyof Events>(event: K, handler: (payload: Events[K]) => void): void;
  snapshot(): Promise<{ playback: Playback; lyrics: Lyrics; art: Art | null }>;
  control(action: "toggle" | "next" | "previous"): Promise<unknown>;
  seek(positionMs: number): Promise<unknown>;
  setOverlay(on: boolean, position: [number, number] | null): Promise<unknown>;
  setOverlayMovable(movable: boolean): Promise<unknown>;
}

const native: Backend = {
  on: (event, handler) => void listen(event, (e) => handler(e.payload as never)),
  snapshot: () => invoke("snapshot"),
  control: (action) => invoke("control", { action }),
  seek: (positionMs) => invoke("seek", { positionMs: Math.round(positionMs) }),
  setOverlay: (on, position) => invoke("set_overlay", { on, position }),
  setOverlayMovable: (movable) => invoke("set_overlay_movable", { movable }),
};

const inApp = "__TAURI_INTERNALS__" in window;

/** In a plain browser during development, a pretend song plays instead. */
export const backend: Backend =
  import.meta.env.DEV && !inApp ? (await import("./mock")).mock : native;

export const appWindow = inApp ? getCurrentWindow() : null;
export const isOverlay = appWindow
  ? appWindow.label === "overlay"
  : location.hash === "#overlay";
