import { useRef } from "react";
import { EFFECT_COLORS, startEffect } from "../Effects";
import { css, hexToRgb } from "../color";
import { type Frame, useFrame } from "../frame";
import { player } from "../player";
import { useStore } from "../store";
import { type Verse, activeVerse, wordProgress } from "../timing";
import { clamp, easeOut, mix, prepareCanvas, useTitle } from "./shared";

const FONT = '"Archivo Variable", "Segoe UI", "Yu Gothic UI", "Malgun Gothic", sans-serif';
/** Sizes relative to the smaller side of the window. */
const COVER = 0.215;
const FIRST_GROOVE = 0.385;
const GROOVE_GAP = 0.062;
const TEXT = 0.064;
const OLD_TEXT = 0.03;
const GROOVES = 9;
const MOVE_MS = 700;
const SPIN = 0.42;
const DRIFT = 0.00005;
const INK = [0.97, 0.96, 0.94];
/** Letters in these scripts join up, so words must be drawn in one piece. */
const JOINED = /[\u0590-\u08ff\u0900-\u0dff\u0e00-\u0eff]/;

interface Glyph {
  text: string;
  /** Center of the glyph along the line, for a 1 px font. */
  center: number;
  /** Index of the word it belongs to, and how far into the word it is. */
  word: number;
  start: number;
  end: number;
}

interface Engraving {
  glyphs: Glyph[];
  words: { from: number; to: number }[];
  width: number;
}

const segmenter = new Intl.Segmenter();

function engrave(context: CanvasRenderingContext2D, verse: Verse): Engraving {
  context.font = `700 100px ${FONT}`;
  const glyphs: Glyph[] = [];
  const words: Engraving["words"] = [];
  let x = 0;
  verse.words.forEach(({ text }, word) => {
    const from = x;
    const parts = JOINED.test(text) ? [text] : [...segmenter.segment(text)].map((s) => s.segment);
    const widths = parts.map((part) => context.measureText(part).width / 100 + 0.01);
    const total = widths.reduce((sum, width) => sum + width, 0);
    parts.forEach((part, i) => {
      const start = (x - from) / total;
      glyphs.push({ text: part, center: x + widths[i] / 2, word, start, end: start + widths[i] / total });
      x += widths[i];
    });
    words.push({ from, to: x });
  });
  return { glyphs, words, width: x };
}

/** How far along the line the singing is, for a 1 px font. */
function needle({ words, width }: Engraving, verse: Verse, position: number) {
  if (position >= verse.to) return width;
  let x = 0;
  verse.words.forEach((word, i) => {
    const progress = wordProgress(word, position);
    if (progress > 0) x = mix(words[i].from, words[i].to, progress);
  });
  return x;
}

/** Words are not evenly spaced in time, so average a little to turn smoothly. */
function smoothNeedle(engraving: Engraving, verse: Verse, position: number) {
  const steps = [-320, -160, 0, 160, 320];
  return steps.reduce((sum, s) => sum + needle(engraving, verse, position + s), 0) / steps.length;
}

/** Each line is written onto a record at the needle, then moves outward as a groove. */
export function Vinyl() {
  const ref = useRef<HTMLCanvasElement>(null);
  const engravings = useRef(new WeakMap<Verse, Engraving>());
  const spin = useRef({ angle: 0, speed: 0 });
  const waves = useRef<{ age: number; strength: number }[]>([]);
  const acted = useRef<object | null>(null);
  const { song, title } = useTitle();
  const cover = useStore(player, (state) => state.cover);

  const draw = (frame: Frame) => {
    const { context, width, height } = prepareCanvas(ref.current!);
    const { position, colors, dt } = frame;
    const { verses, playing } = player.get();
    const unit = Math.min(width * 0.86, height);
    const radius = unit * COVER * (1 + frame.beat * 0.018);
    const accent = colors.a;

    const get = (verse: Verse) => {
      let engraving = engravings.current.get(verse);
      if (!engraving) engravings.current.set(verse, (engraving = engrave(context, verse)));
      return engraving;
    };

    // Like a real turntable, it takes a moment to start and stop.
    spin.current.speed += ((playing ? SPIN : 0) - spin.current.speed) * clamp(dt * 1.8);
    spin.current.angle += spin.current.speed * dt;

    context.translate(width / 2, height * 0.6);
    context.textAlign = "center";
    context.textBaseline = "alphabetic";

    // Record: faint grooves and the light that slides over them.
    const edge = unit * (FIRST_GROOVE + GROOVE_GAP * (GROOVES + 1.2));
    context.lineWidth = 1;
    for (let r = radius * 1.12; r < edge; r += unit * 0.0125) {
      context.strokeStyle = `rgb(255 255 255 / ${0.045 * (1 - r / edge)})`;
      context.beginPath();
      context.arc(0, 0, r, 0, Math.PI * 2);
      context.stroke();
    }
    const sheen = context.createConicGradient(-0.9, 0, 0);
    for (const [stop, alpha] of [[0, 0], [0.07, 0.1], [0.14, 0], [0.5, 0], [0.57, 0.07], [0.64, 0], [1, 0]]) {
      sheen.addColorStop(stop, css(colors.b, alpha * (0.7 + frame.bass * 0.6)));
    }
    context.fillStyle = sheen;
    context.beginPath();
    context.arc(0, 0, edge, 0, Math.PI * 2);
    context.fill();

    // A beat sends a ring outward.
    if (frame.hit > 0) waves.current.push({ age: 0, strength: frame.hit });
    waves.current = waves.current.filter((wave) => (wave.age += dt) < 1.3);
    for (const { age, strength } of waves.current) {
      const t = age / 1.3;
      context.strokeStyle = css(accent, (1 - t) ** 2 * 0.4 * strength);
      context.lineWidth = 2;
      context.beginPath();
      context.arc(0, 0, mix(radius, edge, easeOut(t)), 0, Math.PI * 2);
      context.stroke();
    }

    // Spectrum around the cover.
    const { bands } = frame;
    const count = bands.length;
    context.lineCap = "round";
    context.lineWidth = Math.max((Math.PI * radius) / count / 1.9, 1.5);
    const reach = unit * (FIRST_GROOVE - COVER) - unit * TEXT * 0.55;
    for (const side of [1, -1]) {
      bands.forEach((value, i) => {
        const angle = side * ((i + 0.5) / count) * Math.PI + Math.PI / 2;
        const from = radius + unit * 0.014;
        const to = from + value * reach * 0.8;
        context.strokeStyle = css(i % 2 ? colors.b : accent, 0.35 + value * 0.65);
        context.beginPath();
        context.moveTo(Math.cos(angle) * from, Math.sin(angle) * from);
        context.lineTo(Math.cos(angle) * to, Math.sin(angle) * to);
        context.stroke();
      });
    }

    const write = (
      verse: Verse,
      groove: number,
      rotation: (scale: number) => number,
      opacity: number,
      lit: (glyph: Glyph) => number,
    ) => {
      const { glyphs } = get(verse);
      const size = unit * mix(TEXT, OLD_TEXT, clamp(groove));
      const r = unit * (FIRST_GROOVE + GROOVE_GAP * groove);
      const scale = size / r;
      const base = rotation(scale);
      context.font = `${groove < 0.5 ? 700 : 500} ${size}px ${FONT}`;
      for (const glyph of glyphs) {
        const angle = base + glyph.center * scale;
        // Long lines would run into themselves, so fade out on the far side of the record.
        const fade = clamp((Math.PI * 0.97 - Math.abs(angle)) * 4);
        const alpha = opacity * fade * mix(0.3, 1, lit(glyph));
        if (alpha < 0.01) continue;
        context.save();
        context.rotate(angle);
        const effect = verse.words[glyph.word].effect;
        context.fillStyle = css(effect && lit(glyph) > 0 ? hexToRgb(EFFECT_COLORS[effect][0]) : INK, alpha);
        context.fillText(glyph.text, 0, -r);
        context.restore();
      }
    };

    const index = activeVerse(verses, position);
    if (index < 0) {
      const { width: length } = get(title);
      const turn = position * DRIFT * 0.6;
      write(title, 0, (scale) => -(length * scale) / 2 - Math.sin(turn * 9) * 0.06, 1, () => 1);
    }
    for (let i = index; i >= 0 && index - i <= GROOVES; i--) {
      const verse = verses[i];
      const engraving = get(verse);
      const moved = easeOut((position - verses[index].from) / MOVE_MS);
      const groove = i === index ? 0 : index - i - 1 + moved;
      const opacity = i === index ? moved : (1 - (groove / (GROOVES + 1)) ** 0.8) * 0.62;
      const drift = Math.max(position - verse.to, 0) * DRIFT;
      const at = smoothNeedle(engraving, verse, position);
      write(verse, groove, (scale) => -at * scale - drift, opacity, (glyph) =>
        i === index
          ? clamp((wordProgress(verse.words[glyph.word], position) - glyph.start) / (glyph.end - glyph.start))
          : 1,
      );
    }

    // The word under the needle acts out what it means.
    const singing = verses[index]?.words.find((word) => word.from <= position && position < word.to);
    if (singing?.effect && acted.current !== singing && ref.current!.closest(".stage.current")) {
      const size = unit * TEXT;
      const rect = { left: width / 2 - size * 1.6, top: height * 0.6 - unit * FIRST_GROOVE - size, width: size * 3.2, height: size * 1.1 };
      startEffect(singing.effect, () => rect);
    }
    acted.current = singing ?? null;

    // Cover as the label.
    context.save();
    context.beginPath();
    context.arc(0, 0, radius, 0, Math.PI * 2);
    context.clip();
    context.rotate(spin.current.angle);
    if (cover) {
      context.drawImage(cover.image, -radius, -radius, radius * 2, radius * 2);
    } else {
      const label = context.createLinearGradient(-radius, -radius, radius, radius);
      label.addColorStop(0, css(colors.a));
      label.addColorStop(1, css(colors.b));
      context.fillStyle = label;
      context.fillRect(-radius, -radius, radius * 2, radius * 2);
    }
    context.restore();
    context.fillStyle = css(colors.deep);
    context.beginPath();
    context.arc(0, 0, radius * 0.05, 0, Math.PI * 2);
    context.fill();
  };
  useFrame(draw);

  return (
    <div className="scene vinyl">
      {cover && <img className="backdrop" src={cover.url} alt="" />}
      <canvas ref={ref} className="fill" aria-label={song?.title} />
    </div>
  );
}
