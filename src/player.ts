import { type Cover, loadCover } from "./art";
import { type Palette, paletteFromText } from "./color";
import { type Art, type Lyrics, type Playback, type Song, backend } from "./ipc";
import { addEffects } from "./meaning";
import { saveSettings, settings } from "./settings";
import { createStore } from "./store";
import { SongClock, type Verse, songKey, toVerses } from "./timing";

const MAX_DELAY_MS = 10_000;

interface Player {
  song: Song | null;
  playing: boolean;
  canSeek: boolean;
  status: Lyrics["status"];
  verses: Verse[];
  cover: Cover | null;
  palette: Palette;
}

const NO_VERSES: Verse[] = [];

export const clock = new SongClock();
export const player = createStore<Player>({
  song: null,
  playing: false,
  canSeek: false,
  status: "searching",
  verses: NO_VERSES,
  cover: null,
  palette: paletteFromText("Lyric Visualizer"),
});

function onPlayback(playback: Playback) {
  clock.update(playback, performance.now());
  const { song, playing, canSeek } = player.get();
  const next = playback.song;
  const isSameSong =
    next && song ? songKey(next) === songKey(song) && next.duration_ms === song.duration_ms : next === song;
  // Arrives four times a second, so only pass on real changes.
  if (!isSameSong || playback.playing !== playing || playback.can_seek !== canSeek) {
    player.set({
      song: isSameSong ? song : next,
      playing: playback.playing,
      canSeek: playback.can_seek,
    });
  }
}

function onLyrics(lyrics: Lyrics) {
  const verses = lyrics.status === "synced" ? addEffects(toVerses(lyrics.lines)) : NO_VERSES;
  player.set({ status: lyrics.status, verses });
}

let artRequest = 0;

async function onArt(art: Art | null) {
  const request = ++artRequest;
  const cover = art && (await loadCover(art).catch(() => null));
  if (request !== artRequest) return;
  const { song } = player.get();
  player.set({
    cover,
    palette: cover?.palette ?? paletteFromText(song ? songKey(song) : "Lyric Visualizer"),
  });
}

export async function startPlayer() {
  backend.on("playback", onPlayback);
  backend.on("lyrics", onLyrics);
  backend.on("art", onArt);
  const now = await backend.snapshot();
  onPlayback(now.playback);
  onLyrics(now.lyrics);
  if (now.art) void onArt(now.art);
}

export function currentDelay() {
  const { song } = player.get();
  return song ? (settings.get().delays[songKey(song)] ?? 0) : 0;
}

export function setDelay(delay: number) {
  const { song } = player.get();
  if (!song) return;
  const { [songKey(song)]: _, ...delays } = settings.get().delays;
  const limited = Math.min(Math.max(delay, -MAX_DELAY_MS), MAX_DELAY_MS);
  if (limited !== 0) delays[songKey(song)] = limited;
  saveSettings({ delays });
}

export function seekTo(position: number) {
  const { song, canSeek } = player.get();
  if (!song || !canSeek) return;
  const target = Math.min(Math.max(position, 0), song.duration_ms);
  clock.jump(target, performance.now());
  void backend.seek(target);
}

/** Jumps to a time in the lyrics, which may be shifted against the song. */
export const seekToLyric = (time: number) => seekTo(time + currentDelay());
