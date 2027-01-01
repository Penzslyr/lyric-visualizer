import { useRef } from "react";
import { moveOverlay } from "./actions";
import { css } from "./color";
import { useFrame } from "./frame";
import { appWindow } from "./ipc";
import { Words, prepareCanvas, useLine } from "./scenes/shared";
import { saveSettings, settings } from "./settings";
import { useStore } from "./store";

/** The strip above other windows: current line, a hint of the next one, and a small spectrum. */
export function Overlay() {
  const { verses, verse, index, resting } = useLine();
  const moving = useStore(settings, (state) => state.overlayMoving);
  const next = verses[index + 1];

  const lock = async () => {
    const position = await appWindow?.outerPosition();
    if (position) saveSettings({ overlayPosition: [position.x, position.y] });
    moveOverlay(false);
  };

  return (
    <div className={moving ? "overlay moving" : "overlay"} data-tauri-drag-region={moving || undefined}>
      <Bars />
      {verse && !resting ? (
        <p key={index}><Words verse={verse} /></p>
      ) : (
        moving && <p>Drag me anywhere</p>
      )}
      {next && !moving && <small>{next.text}</small>}
      {moving && <button onClick={lock}>Lock here</button>}
    </div>
  );
}

function Bars() {
  const ref = useRef<HTMLCanvasElement>(null);
  useFrame(({ bands, colors }) => {
    const { context, width, height } = prepareCanvas(ref.current!);
    const slot = width / (bands.length * 2);
    bands.forEach((value, i) => {
      const bar = value * height * 0.5;
      context.fillStyle = css(i % 2 ? colors.b : colors.a, value * 0.5 * (1 - i / bands.length));
      context.fillRect(width / 2 + i * slot, height - bar, slot * 0.6, bar);
      context.fillRect(width / 2 - (i + 1) * slot, height - bar, slot * 0.6, bar);
    });
  });
  return <canvas ref={ref} className="fill" aria-hidden="true" />;
}
