import { useEffect } from "react";
import { Hud } from "./Hud";
import { Stage } from "./Stage";
import { onKey, setOverlay } from "./actions";
import { css, lchToRgb } from "./color";
import { player } from "./player";
import { settings } from "./settings";
import { useStore } from "./store";

export function App() {
  useColors();
  useEffect(() => {
    if (settings.get().overlay) setOverlay(true);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <>
      <Stage />
      <Hud />
    </>
  );
}

/** Hands the cover's colors to the stylesheet, which fades between them. */
function useColors() {
  const palette = useStore(player, (state) => state.palette);
  useEffect(() => {
    const { style } = document.documentElement;
    for (const name of ["deep", "a", "b", "c"] as const) {
      style.setProperty(`--${name}`, css(lchToRgb(palette[name])));
    }
  }, [palette]);
}
