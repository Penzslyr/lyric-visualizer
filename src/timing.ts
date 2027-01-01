import type { Line, Playback } from "./ipc";
import type { Effect } from "./meaning";

/** Bigger jumps are a seek or a new song; smaller ones are only reporting noise. */
const SEEK_MS = 250;
const CORRECTION = 0.1;
/** After a jump made here, players keep reporting the old position for a moment. */
const SETTLE_MS = 1200;

/** Rough singing speed, for lyrics that only say when a line starts. */
const MS_PER_LETTER = 85;
const MIN_WORD_MS = 120;
/** A pause this long gets its own moment on screen. */
export const REST_MS = 3500;
const REST_DELAY_MS = 900;

/** Song position between the reports from Windows, without visible jumps. */
export class SongClock {
  private position = 0;
  private at = 0;
  private playing = false;
  private song = "";
  private jumpedAt = -Infinity;

  update({ song, playing, position_ms }: Playback, now: number) {
    const key = song ? songKey(song) : "";
    const error = position_ms - this.now(now);
    const isNewSong = key !== this.song;
    const isStale = now - this.jumpedAt < SETTLE_MS && Math.abs(error) > SEEK_MS;
    if (isStale && !isNewSong) {
      this.position = this.now(now);
    } else {
      const jump = isNewSong || Math.abs(error) > SEEK_MS || !playing;
      this.position = jump ? position_ms : this.now(now) + error * CORRECTION;
    }
    this.at = now;
    this.playing = playing;
    this.song = key;
  }

  /** Shows a jump right away instead of waiting for the player to report it. */
  jump(position: number, now: number) {
    this.position = position;
    this.at = now;
    this.jumpedAt = now;
  }

  now(now: number) {
    return this.playing ? this.position + (now - this.at) : this.position;
  }
}

export const songKey = (song: { title: string; artist: string }) => `${song.artist}\n${song.title}`;

export interface Word {
  text: string;
  from: number;
  to: number;
  /** What the word acts out on screen, if it means something visible. */
  effect?: Effect;
}

export interface Verse {
  text: string;
  from: number;
  /** When the singing of this line ends. */
  to: number;
  words: Word[];
}

/** Gives every word a start and an end, estimated where the lyrics don't say. */
export function toVerses(lines: Line[]): Verse[] {
  return lines.map((line, i) => {
    const next = lines[i + 1]?.at_ms ?? Infinity;
    const end = Math.max(Math.min(line.end_ms ?? next, next), line.at_ms + MIN_WORD_MS);
    const words = line.words.length > 0 ? timedWords(line, end) : guessedWords(line, end);
    return { text: line.text, from: line.at_ms, to: words.at(-1)!.to, words };
  });
}

function timedWords({ words }: Line, end: number): Word[] {
  return words.map(({ text, at_ms }, i) => {
    const next = words[i + 1]?.at_ms ?? Math.min(end, at_ms + singingTime(text) * 3);
    return { text, from: at_ms, to: Math.max(next, at_ms + 1) };
  });
}

function guessedWords({ at_ms, text }: Line, end: number): Word[] {
  const parts = splitWords(text);
  const weights = parts.map(singingTime);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const scale = Math.min(1, (end - at_ms) / total);
  let from = at_ms;
  return parts.map((part, i) => {
    const word = { text: part, from, to: from + weights[i] * scale };
    from = word.to;
    return word;
  });
}

const singingTime = (word: string) => MIN_WORD_MS + [...word.trim()].length * MS_PER_LETTER;

/** Each part keeps the space after it. Japanese or Chinese has no spaces, so ask the browser. */
export function splitWords(text: string): string[] {
  const bySpace = text.match(/\S+\s*/g) ?? [text];
  if (bySpace.length > 1 || !/[\u3040-\u30ff\u3400-\u9fff]/.test(text)) return bySpace;
  return [...new Intl.Segmenter(undefined, { granularity: "word" }).segment(text)].map(
    (part) => part.segment,
  );
}

/** Index of the line being sung, or -1 before the first one. */
export function activeVerse(verses: Verse[], position: number) {
  let low = 0;
  let high = verses.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (verses[middle].from <= position) low = middle + 1;
    else high = middle;
  }
  return low - 1;
}

/** True in a long instrumental part between lines, or after the last one. */
export function isResting(verses: Verse[], index: number, position: number) {
  if (index < 0) return false;
  const { to } = verses[index];
  const next = verses[index + 1]?.from ?? Infinity;
  return next - to >= REST_MS && position > to + REST_DELAY_MS;
}

/** 0 before the word, 1 after it. */
export const wordProgress = (word: Word, position: number) =>
  Math.min(Math.max((position - word.from) / (word.to - word.from), 0), 1);

/** Screens faster than this only cost power: the difference is hard to see. */
const MIN_FRAME_MS = 9;
/** Skips whole refreshes, so the frames stay even: 60 of 60 Hz, 72 of 144 Hz, 82 of 165 Hz. */
export const isFrameDue = (sinceLast: number) => sinceLast >= MIN_FRAME_MS;
