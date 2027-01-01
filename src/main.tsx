import "@fontsource-variable/archivo/wdth.css";
import "@fontsource-variable/newsreader/opsz.css";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { Overlay } from "./Overlay";
import { startFrames } from "./frame";
import { isOverlay } from "./ipc";
import { startPlayer } from "./player";
import { SCENES, type SceneName, saveSettings } from "./settings";
import "./styles.css";

if (import.meta.env.DEV) {
  const scene = new URLSearchParams(location.search).get("scene") as SceneName;
  if (SCENES.includes(scene)) saveSettings({ scene, director: false });
}

// Poster and Vinyl measure text, so the fonts must be there first. They are part of the app.
await Promise.all(
  ['900 20px "Archivo Variable"', '700 20px "Archivo Variable"', '500 20px "Newsreader Variable"'].map(
    (font) => document.fonts.load(font),
  ),
);
if (isOverlay) document.documentElement.classList.add("is-overlay");
else saveSettings({ overlayMoving: false });
startFrames();
await startPlayer();
createRoot(document.getElementById("root")!).render(isOverlay ? <Overlay /> : <App />);
