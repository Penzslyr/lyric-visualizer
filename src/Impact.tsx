import { type ReactNode, useRef } from "react";
import { useFrame } from "./frame";

const calm = matchMedia("(prefers-reduced-motion: reduce)");
/** Drops are at least seconds apart, so this never flickers. */
const FLASH = 0.5;
const COLORS = [
  ["red", "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"],
  ["green", "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0"],
  ["blue", "0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0"],
] as const;

/**
 * Lets every scene feel the song: the picture closes in and trembles while the song holds back,
 * and a drop hits it like a punch.
 */
export function Impact({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const squeeze = useRef<HTMLDivElement>(null);
  const flash = useRef<HTMLDivElement>(null);
  const red = useRef<SVGFEOffsetElement>(null);
  const blue = useRef<SVGFEOffsetElement>(null);
  const isStill = useRef(true);

  useFrame(({ now, beat, build, shock }) => {
    const { style } = ref.current!;
    const isQuiet = calm.matches || (build < 0.01 && shock < 0.01 && beat < 0.02);
    if (isQuiet) {
      if (!isStill.current) {
        style.transform = style.filter = "";
        squeeze.current!.style.opacity = flash.current!.style.opacity = "0";
      }
      isStill.current = true;
      return;
    }
    isStill.current = false;
    const t = now / 1000;
    const hit = shock * shock;
    const tremble = build * build * 2.2 + hit * 26;
    const x = (Math.sin(t * 47) + Math.sin(t * 71 + 2)) * 0.5 * tremble;
    const y = (Math.sin(t * 53 + 1) + Math.sin(t * 83)) * 0.5 * tremble;
    const turn = Math.sin(t * 39) * hit * 1.3;
    // Always large enough to hide the edges while it shakes.
    const scale = 1 + beat * 0.006 + build * 0.06 + hit * 0.16;
    style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) rotate(${turn.toFixed(3)}deg) scale(${scale.toFixed(4)})`;
    squeeze.current!.style.opacity = String(build * 0.85);
    flash.current!.style.opacity = String(Math.max(shock - 0.45, 0) * FLASH);

    // Splitting the colors costs a lot, so only do it while it shows.
    const split = hit * 22;
    if (split > 0.6) {
      red.current!.setAttribute("dx", split.toFixed(1));
      blue.current!.setAttribute("dx", (-split).toFixed(1));
      style.filter = "url(#split)";
    } else if (style.filter) style.filter = "";
  });

  return (
    <>
      <svg width="0" height="0" aria-hidden="true">
        <filter id="split" x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          {COLORS.map(([name, values]) => (
            <feColorMatrix key={name} in="SourceGraphic" values={values} result={name} />
          ))}
          <feOffset ref={red} in="red" dx="0" result="redMoved" />
          <feOffset ref={blue} in="blue" dx="0" result="blueMoved" />
          <feBlend in="redMoved" in2="green" mode="screen" result="both" />
          <feBlend in="both" in2="blueMoved" mode="screen" />
        </filter>
      </svg>
      <div ref={ref} className="impact">
        {children}
      </div>
      <div ref={squeeze} className="squeeze" />
      <div ref={flash} className="flash" />
    </>
  );
}
