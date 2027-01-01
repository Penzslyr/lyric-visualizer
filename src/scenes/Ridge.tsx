import { useRef } from "react";
import { css } from "../color";
import { useFrame } from "../frame";
import { Words, clamp, mix, prepareCanvas, useLine, useTitle } from "./shared";

const RIDGES = 34;
/** Seconds between two ridges leaving the horizon. */
const STEP = 0.085;
const POINTS = 96;
const HORIZON = 0.56;
const STARS = Array.from({ length: 90 }, (_, i) => {
  const random = (n: number) => Math.abs(Math.sin(i * 127.1 + n * 311.7) * 43758.5453) % 1;
  return { x: random(1), y: random(2) ** 1.4, size: 0.5 + random(3) * 1.1, phase: random(4) * 6.3 };
});

/** The spectrum becomes a mountain range; lines rise from behind it and set again. */
export function Ridge() {
  const ref = useRef<HTMLCanvasElement>(null);
  const skyRef = useRef<HTMLDivElement>(null);
  const range = useRef<{ ridges: Float32Array[]; phase: number }>({ ridges: [], phase: 0 });
  const { verse, index, resting } = useLine();
  const { song, title } = useTitle();

  useFrame((frame) => {
    const { context, width, height } = prepareCanvas(ref.current!);
    const { colors, dt, bands, now } = frame;
    skyRef.current!.style.setProperty("--glow", String(0.35 + frame.bass * 0.5 + frame.beat * 0.12));

    const state = range.current;
    state.phase += dt / STEP;
    if (state.phase >= 1) {
      state.phase %= 1;
      state.ridges.unshift(silhouette(bands));
      state.ridges.length = Math.min(state.ridges.length, RIDGES);
    }

    const horizon = height * HORIZON;
    for (const star of STARS) {
      const twinkle = 0.35 + 0.25 * Math.sin(now / 900 + star.phase) + frame.treble * 0.6;
      context.fillStyle = `rgb(255 255 255 / ${clamp(twinkle) * (1 - star.y) * 0.7})`;
      context.fillRect(star.x * width, star.y * horizon, star.size, star.size);
    }

    // Far to near, so that each ridge hides what is behind it.
    context.lineJoin = "round";
    state.ridges.forEach((ridge, i) => {
      const depth = (i + state.phase) / RIDGES;
      const y = horizon + (height * 1.08 - horizon) * depth ** 1.7;
      const spread = mix(0.62, 1.7, depth ** 1.3) * width;
      const lift = height * mix(0.16, 0.3, depth);
      const top = new Path2D();
      top.moveTo(-10, y);
      ridge.forEach((value, x) => {
        top.lineTo(width / 2 + (x / (POINTS - 1) - 0.5) * spread, y - value * lift);
      });
      top.lineTo(width + 10, y);
      const body = new Path2D(top);
      body.lineTo(width + 10, height + 10);
      body.lineTo(-10, height + 10);
      context.fillStyle = css(colors.deep.map((v) => v * mix(1, 0.55, depth)));
      context.fill(body);
      const line = colors.a.map((v, n) => mix(v, colors.b[n], depth));
      context.strokeStyle = css(line, clamp(0.25 + depth * 1.6) * (1 - depth * 0.55));
      context.lineWidth = mix(1, 2.4, depth);
      context.stroke(top);
    });
  });

  const isUp = !resting;
  return (
    <div className="scene ridge">
      <div ref={skyRef} className="sky" />
      <div className="line-of-sight">
        {verse ? (
          <p key={index} className={isUp ? "up" : "down"}>
            <Words verse={verse} />
          </p>
        ) : (
          <p key="title" className="up">
            <Words verse={title} />
            {song && <small>{song.artist}</small>}
          </p>
        )}
      </div>
      <canvas ref={ref} className="fill" aria-hidden="true" />
    </div>
  );
}

/** Bass in the middle, highs at the edges, flat at the ends. */
function silhouette(bands: Float32Array) {
  const ridge = new Float32Array(POINTS);
  for (let x = 0; x < POINTS; x++) {
    const side = Math.abs(x / (POINTS - 1) - 0.5) * 2;
    const at = side * (bands.length - 1);
    const low = Math.floor(at);
    const value = mix(bands[low], bands[Math.min(low + 1, bands.length - 1)], at - low);
    // A little roughness keeps both halves from looking like a mirror image.
    const rough = 0.82 + 0.18 * Math.sin(x * 2.7) * Math.sin(x * 1.3 + 2);
    ridge[x] = value * rough * (1 - side ** 3);
  }
  return ridge;
}
