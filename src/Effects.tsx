import { useEffect, useRef } from "react";
import { css } from "./color";
import { type Frame, useFrame } from "./frame";
import type { Effect } from "./meaning";
import { prepareCanvas } from "./scenes/shared";

const MAX_BITS = 1100;
/** How long a word keeps giving off flames, drops and so on. */
const EMIT_SECONDS = 2.2;

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** On a poster, everything is printed flat instead of glowing, with an edge that shows on the letters too. */
interface Print {
  ink: string;
  paper: string;
}

interface Bit {
  effect: Effect;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Pull down, or up if negative. */
  pull: number;
  sway: number;
  size: number;
  turn: number;
  spin: number;
  age: number;
  life: number;
  color: string;
}

interface Emitter {
  effect: Effect;
  /** Where the word is right now; it may be moving. */
  where: () => Rect | null;
  age: number;
  due: number;
  flat?: Print;
}

const emitters: Emitter[] = [];
let isMounted = false;
const calm = matchMedia("(prefers-reduced-motion: reduce)");

export function startEffect(effect: Effect, where: Emitter["where"], flat?: Print) {
  if (isMounted && !calm.matches) emitters.push({ effect, where, age: 0, due: 0, flat });
}

const random = (from: number, to: number) => from + Math.random() * (to - from);
const pick = <T,>(items: readonly T[]) => items[Math.floor(Math.random() * items.length)];

export const EFFECT_COLORS: Record<Effect, readonly string[]> = {
  fire: ["#ffd27a", "#ff8a2b", "#ff4a14"],
  rain: ["#8cc4ff", "#5b9dff"],
  fall: ["#d8d2c8", "#a9a39a"],
  fly: ["#ffffff", "#d6ecff"],
  heart: ["#ff4d7d", "#ff86a8"],
  wind: ["#e9f1ee", "#b9cdc6"],
  cold: ["#ffffff", "#c9ecff"],
  light: ["#fff1b8", "#ffd45e"],
  night: ["#ffffff", "#b8adff"],
  break: ["#ffffff", "#c9c9d6"],
  dance: ["#ff5fa2", "#ffd45e", "#4fd6ff", "#8cff9e"],
  dream: ["#d9c4ff", "#ffd3ec"],
};

type Kind = Partial<Pick<Bit, "vx" | "vy" | "pull" | "sway" | "size" | "life" | "spin">> & { x?: number; y?: number };

/** Bits per second, and how one leaves the word. `r` is the word's box, `w` the window's width. */
const KINDS: Record<Effect, { rate: number; make: (r: Rect, w: number) => Kind }> = {
  fire: { rate: 190, make: (r) => ({ y: random(0.3, 0.95), vx: random(-14, 14), vy: random(-0.9, -0.2) * r.height, pull: -r.height * 1.3, sway: 26, size: random(0.1, 0.26) * r.height, life: random(0.4, 1) }) },
  rain: { rate: 230, make: (r, w) => ({ x: (random(-0.05, 1.1) * w - r.left) / r.width, y: -(r.top + 40) / r.height, vx: -60, vy: random(900, 1500), size: random(14, 34), life: 1.6 }) },
  fall: { rate: 46, make: () => ({ y: 0.9, vx: random(-30, 30), vy: 0, pull: 900, size: random(2, 6), life: 1.4, spin: 4 }) },
  fly: { rate: 40, make: () => ({ y: random(0.2, 0.9), vx: random(-40, 40), vy: random(-160, -60), sway: 60, size: random(6, 15), life: random(1.4, 2.6), spin: 1.5 }) },
  heart: { rate: 15, make: (r) => ({ y: random(0, 0.4), vx: random(-20, 20), vy: random(-130, -60), sway: 34, size: random(0.12, 0.34) * r.height, life: random(1.2, 2.2) }) },
  wind: { rate: 70, make: () => ({ vx: random(300, 760), vy: random(-60, 40), sway: 70, size: random(3, 9), life: random(0.8, 1.8), spin: 5 }) },
  cold: { rate: 60, make: (r, w) => ({ x: (random(0, 1) * w - r.left) / r.width, y: -(r.top + 20) / r.height, vx: random(-20, 20), vy: random(70, 190), sway: 40, size: random(3, 10), life: 5, spin: 1 }) },
  light: { rate: 60, make: () => ({ vx: random(-150, 150), vy: random(-150, 150), size: random(4, 15), life: random(0.4, 1), spin: 1 }) },
  night: { rate: 45, make: (r, w) => ({ x: (random(0, 1) * w - r.left) / r.width, y: (random(0, 0.75) * innerHeight - r.top) / r.height, vx: 0, vy: 0, size: random(3, 10), life: random(0.9, 2.2) }) },
  break: { rate: 0, make: (r) => ({ vx: random(-420, 420), vy: random(-480, 60), pull: 1300, size: random(0.05, 0.17) * r.height, life: random(0.9, 1.6), spin: 9 }) },
  dance: { rate: 60, make: () => ({ y: random(0, 0.3), vx: random(-190, 190), vy: random(-420, -170), pull: 620, size: random(5, 11), life: random(1.1, 1.8), spin: 8 }) },
  dream: { rate: 20, make: (r) => ({ vx: random(-22, 22), vy: random(-55, -18), sway: 24, size: random(0.06, 0.25) * r.height, life: random(1.8, 3.2) }) },
};
/** Bits that all leave at once when the word starts. */
const FIRST: Partial<Record<Effect, number>> = { break: 70, heart: 6, dance: 26, light: 34, wind: 20 };

const glows = new Map<string, HTMLCanvasElement>();
function glow(color: string) {
  let sprite = glows.get(color);
  if (!sprite) {
    sprite = document.createElement("canvas");
    sprite.width = sprite.height = 64;
    const context = sprite.getContext("2d")!;
    const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, color);
    gradient.addColorStop(0.35, `${color}88`);
    gradient.addColorStop(1, `${color}00`);
    context.fillStyle = gradient;
    context.fillRect(0, 0, 64, 64);
    glows.set(color, sprite);
  }
  return sprite;
}

const HEART = new Path2D("M0 .9C-1.5-.1-1-1-.45-1-.15-1 0-.75 0-.6 0-.75 .15-1 .45-1 1-1 1.5-.1 0 .9Z");
const SPARKLE = new Path2D("M0-1Q.12-.12 1 0 .12 .12 0 1-.12 .12-1 0-.12-.12 0-1Z");
const FLAME = new Path2D("M.1-1.3C.2-.7 .75-.4 .7 .25 .65 .8 .3 1 0 1-.4 1-.75 .7-.7 .2-.65-.1-.45-.2-.4-.5-.1-.3-.05-.8 .1-1.3Z");
const SHARD = new Path2D("M-.9-.5L.8-.8 .3 .9Z");
const FEATHER = new Path2D("M-1 .1Q0-.7 1-.1 0 .6-1 .1Z");

function draw(context: CanvasRenderingContext2D, bit: Bit, flat?: Print) {
  const t = bit.age / bit.life;
  const { effect, size } = bit;
  const color = flat?.ink ?? bit.color;
  context.fillStyle = context.strokeStyle = color;
  if (effect === "rain") {
    context.globalAlpha = flat ? 1 : 0.55;
    context.beginPath();
    context.moveTo(bit.x, bit.y);
    context.lineTo(bit.x - (bit.vx / bit.vy) * size, bit.y - size);
    if (flat) {
      context.lineWidth = 9;
      context.strokeStyle = flat.paper;
      context.stroke();
      context.strokeStyle = color;
    }
    context.lineWidth = flat ? 4 : 1.6;
    context.stroke();
    return;
  }
  context.save();
  context.translate(bit.x, bit.y);
  context.rotate(bit.turn);
  if (effect === "dream" || (effect === "fire" && !flat)) {
    // Flames shrink as they rise, bubbles of a dream grow and vanish.
    const radius = size * (effect === "fire" ? 1 - t : 0.5 + t);
    if (flat) {
      context.beginPath();
      context.arc(0, 0, radius * 0.5, 0, 7);
      context.lineWidth = 6;
      context.strokeStyle = flat.paper;
      context.stroke();
      context.fill();
    } else {
      context.globalAlpha = effect === "fire" ? (1 - t) * 0.75 : Math.sin(t * Math.PI) * 0.45;
      context.drawImage(glow(color), -radius * 1.5, -radius * 1.5, radius * 3, radius * 3);
    }
  } else {
    const shape = { fire: FLAME, heart: HEART, light: SPARKLE, night: SPARKLE, cold: SPARKLE, break: SHARD, fall: SHARD, wind: FEATHER, fly: FEATHER, dance: SHARD }[effect];
    const pop = effect === "light" || effect === "night" ? Math.sin(t * Math.PI) : Math.min((1 - t) * 3, 1);
    if (!flat) context.globalAlpha = Math.min(pop, 1) * 0.9;
    const scale = Math.max(size * (flat ? pop * 1.4 : 1), 0.1);
    context.scale(scale, scale);
    if (flat) {
      context.lineWidth = 6 / scale;
      context.strokeStyle = flat.paper;
      context.stroke(shape);
    }
    context.fill(shape);
  }
  context.restore();
}

/** Flames, rain, hearts and the rest, on top of whatever scene is showing. */
export function Effects() {
  const ref = useRef<HTMLCanvasElement>(null);
  const bits = useRef<(Bit & { flat?: Print })[]>([]);
  const dusk = useRef(0);
  useEffect(() => {
    isMounted = true;
    return () => {
      isMounted = false;
      emitters.length = 0;
    };
  }, []);

  useFrame(({ dt, colors }: Frame) => {
    if (emitters.length === 0 && bits.current.length === 0 && dusk.current < 0.01) {
      if (ref.current!.hidden) return;
      ref.current!.hidden = true;
      return;
    }
    ref.current!.hidden = false;
    const { context, width, height } = prepareCanvas(ref.current!);

    for (const emitter of emitters) {
      const { effect, flat } = emitter;
      const { rate, make } = KINDS[effect];
      const rect = emitter.where();
      if (emitter.age === 0) emitter.due += FIRST[effect] ?? 0;
      emitter.age += dt;
      // Fewer and fewer towards the end.
      emitter.due += rect ? rate * (flat && effect === "fire" ? 0.22 : 1) * dt * Math.min((EMIT_SECONDS - emitter.age) * 1.5, 1) : 0;
      while (rect && emitter.due >= 1) {
        emitter.due--;
        if (bits.current.length >= MAX_BITS) continue;
        const { x = Math.random(), y: height = Math.random(), ...rest } = make(rect, width);
        // Printed flames and hearts would hide the word, so they come out of its top edge.
        const y = flat && (effect === "fire" || effect === "heart") ? random(-0.12, 0.08) : height;
        if (flat && effect === "heart") rest.size! *= 0.55;
        bits.current.push({
          effect,
          flat,
          pull: 0,
          sway: 0,
          size: 5,
          life: 1,
          spin: 0,
          vx: 0,
          vy: 0,
          ...rest,
          x: rect.left + x * rect.width,
          y: rect.top + y * rect.height,
          turn: effect === "heart" || effect === "fire" ? random(-0.3, 0.3) : effect === "light" || effect === "night" ? 0 : random(0, 6.3),
          age: 0,
          color: pick(EFFECT_COLORS[effect]),
        });
      }
    }
    for (let i = emitters.length - 1; i >= 0; i--) if (emitters[i].age > EMIT_SECONDS) emitters.splice(i, 1);

    // "Night" closes in from the edges, so the words in the middle stay clear.
    const isNight = emitters.some(({ effect, flat }) => effect === "night" && !flat);
    dusk.current += ((isNight ? 1 : 0) - dusk.current) * (1 - Math.exp(-dt * 2.5));
    if (dusk.current > 0.01) {
      const shade = context.createRadialGradient(width / 2, height / 2, height * 0.2, width / 2, height / 2, width * 0.62);
      const color = colors.deep.map((value) => value * 0.25);
      shade.addColorStop(0, css(color, 0));
      shade.addColorStop(1, css(color, dusk.current * 0.94));
      context.fillStyle = shade;
      context.fillRect(0, 0, width, height);
    }

    bits.current = bits.current.filter((bit) => {
      bit.age += dt;
      bit.vy += bit.pull * dt;
      bit.x += (bit.vx + Math.sin(bit.age * 3.1 + bit.size * 9) * bit.sway) * dt;
      bit.y += bit.vy * dt;
      bit.turn += bit.spin * dt * (bit.size % 2 > 1 ? 1 : -1);
      return bit.age < bit.life && bit.y < height + 60;
    });
    for (const bit of bits.current) {
      context.globalCompositeOperation = bit.flat ? "source-over" : "lighter";
      context.globalAlpha = 1;
      draw(context, bit, bit.flat);
    }
    context.globalAlpha = 1;
    context.globalCompositeOperation = "source-over";
  });
  return <canvas ref={ref} className="fill effects" aria-hidden="true" />;
}

/** Starts a word's effect when it is sung, but not when its scene is still behind the curtain. */
export function actOut(element: HTMLElement, effect: Effect | undefined, progress: number) {
  if (!effect) return;
  const isOn = progress > 0;
  if (element.classList.contains("live") === isOn) return;
  element.classList.toggle("live", isOn);
  if (!isOn || progress >= 1 || !element.closest(".stage.current")) return;
  startEffect(effect, () => (element.isConnected ? element.getBoundingClientRect() : null));
}
