import { type ReactNode, useEffect, useRef, useState } from "react";
import { show } from "./Stage";
import {
  DELAY_STEP_MS,
  changeDelay,
  formatDelay,
  moveOverlay,
  setDirector,
  setOverlay,
  setScene,
  toast,
  toggleFullscreen,
} from "./actions";
import { useFrame } from "./frame";
import { Icon } from "./icons";
import { appWindow, backend } from "./ipc";
import { currentDelay, player, seekTo, setDelay } from "./player";
import { SCENES, settings } from "./settings";
import { useStore } from "./store";
import { songKey } from "./timing";

const IDLE_MS = 2600;
/** Long enough to discover the controls when the app opens. */
const FIRST_MS = 6000;

/** Everything around the scene. It fades away, with the cursor, while the mouse rests. */
export function Hud() {
  const { visible, hold } = useActivity();
  return (
    <div className={visible ? "hud" : "hud hidden"}>
      <header data-tauri-drag-region>
        {appWindow && (
          <nav>
            <button aria-label="Minimize" onClick={() => appWindow!.minimize()}><Icon name="minimize" /></button>
            <button aria-label="Maximize" onClick={() => appWindow!.toggleMaximize()}><Icon name="maximize" /></button>
            <button aria-label="Close" onClick={() => appWindow!.close()}><Icon name="close" /></button>
          </nav>
        )}
      </header>
      <footer onPointerEnter={() => hold(true)} onPointerLeave={() => hold(false)}>
        <SeekBar />
        <NowPlaying />
        <Transport />
        <Tools />
      </footer>
      <Toast />
    </div>
  );
}

function useActivity() {
  const [visible, setVisible] = useState(true);
  const held = useRef(false);
  const timer = useRef(0);
  const wake = (delay = IDLE_MS) => {
    setVisible(true);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => !held.current && setVisible(false), delay);
  };
  useEffect(() => {
    wake(FIRST_MS);
    const onMove = () => wake();
    const onTab = (event: KeyboardEvent) => event.key === "Tab" && wake(FIRST_MS);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("keydown", onTab);
    return () => {
      clearTimeout(timer.current);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("keydown", onTab);
    };
  }, []);
  useEffect(() => void document.body.classList.toggle("idle", !visible), [visible]);
  return {
    visible,
    hold(on: boolean) {
      held.current = on;
      wake();
    },
  };
}

const formatTime = (ms: number) => {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

function SeekBar() {
  const song = useStore(player, (state) => state.song);
  const canSeek = useStore(player, (state) => state.canSeek);
  const duration = song?.duration_ms ?? 0;
  const barRef = useRef<HTMLInputElement>(null);
  const timeRef = useRef<HTMLTimeElement>(null);
  const dragging = useRef(false);

  const show = (position: number) => {
    timeRef.current!.textContent = formatTime(position);
    barRef.current!.style.setProperty("--done", String(position / duration));
  };
  useFrame(({ songPosition }) => {
    if (!duration || dragging.current) return;
    const position = Math.min(songPosition, duration);
    barRef.current!.value = String(position);
    show(position);
  });

  if (!duration) return <div className="seek" />;
  return (
    <div className="seek">
      <time ref={timeRef} />
      <input
        ref={barRef}
        type="range"
        aria-label="Position"
        min={0}
        max={duration}
        step={1000}
        disabled={!canSeek}
        onInput={(event) => {
          dragging.current = true;
          show(Number(event.currentTarget.value));
        }}
        // React's onChange fires while dragging, so wait for the release.
        onPointerUp={(event) => {
          if (dragging.current) seekTo(Number(event.currentTarget.value));
          dragging.current = false;
        }}
        onKeyUp={(event) => {
          if (dragging.current) seekTo(Number(event.currentTarget.value));
          dragging.current = false;
        }}
      />
      <time>{formatTime(duration)}</time>
    </div>
  );
}

const NOTES = {
  searching: "Looking for lyrics…",
  instrumental: "Instrumental",
  missing: "No synced lyrics found",
  failed: "Could not reach lrclib.net",
  synced: "",
};

function NowPlaying() {
  const { song, cover, status } = useStore(player, (state) => state);
  if (!song) return <p className="now">Play a song in Spotify, YouTube or any other player</p>;
  const note = NOTES[status];
  return (
    <div className="now">
      {cover && <img src={cover.url} alt="" />}
      <div>
        <strong title={song.title}>{song.title}</strong>
        <span title={song.artist}>{song.artist}</span>
        {note && <em>{note}</em>}
      </div>
    </div>
  );
}

function Transport() {
  const playing = useStore(player, (state) => state.playing);
  const song = useStore(player, (state) => state.song);
  if (!song) return <div />;
  return (
    <div className="transport">
      <button aria-label="Previous" onClick={() => backend.control("previous")}><Icon name="previous" /></button>
      <button className="main" aria-label={playing ? "Pause" : "Play"} onClick={() => backend.control("toggle")}>
        <Icon name={playing ? "pause" : "play"} />
      </button>
      <button aria-label="Next" onClick={() => backend.control("next")}><Icon name="next" /></button>
    </div>
  );
}

function Tools() {
  const { director, overlay, overlayMoving } = useStore(settings, (state) => state);
  const scene = useStore(show, (state) => state.scene);
  const song = useStore(player, (state) => state.song);
  const delay = useStore(settings, () => currentDelay());
  return (
    <div className="tools">
      <div className="scenes" role="group" aria-label="Scene">
        <button aria-pressed={director} title="The scenes follow the song (0)" onClick={setDirector}>
          director
        </button>
        {SCENES.map((name, i) => (
          <button
            key={name}
            className={name === scene ? "showing" : undefined}
            aria-pressed={!director && name === scene} title={`${name} (${i + 1})`} onClick={() => setScene(name)}>
            {name}
          </button>
        ))}
      </div>
      <Popover label="Lyric timing" icon={<Icon name="timing" />} active={delay !== 0}>
        <p>Lyrics too late or too early? Shift them for this song.</p>
        <div className="stepper" key={song ? songKey(song) : ""}>
          <button disabled={!song} onClick={() => changeDelay(-DELAY_STEP_MS)}>Earlier</button>
          <output>{formatDelay(delay)}</output>
          <button disabled={!song} onClick={() => changeDelay(DELAY_STEP_MS)}>Later</button>
        </div>
        <button className="link" disabled={delay === 0} onClick={() => setDelay(0)}>Reset</button>
      </Popover>
      <Popover label="Overlay" icon={<Icon name="overlay" />} active={overlay}>
        <p>Shows the current line above your other windows. Clicks go through it.</p>
        <div className="stepper">
          <button onClick={() => setOverlay(!overlay)}>{overlay ? "Turn off" : "Turn on"}</button>
          <button disabled={!overlay} onClick={() => moveOverlay(!overlayMoving)}>
            {overlayMoving ? "Lock in place" : "Move it"}
          </button>
        </div>
      </Popover>
      <button className="icon" aria-label="Fullscreen" title="Fullscreen (F)" onClick={() => toggleFullscreen()}>
        <Icon name="expand" />
      </button>
    </div>
  );
}

function Popover({ label, icon, active, children }: { label: string; icon: ReactNode; active: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (!ref.current!.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [open]);
  return (
    <div ref={ref} className="popover">
      <button className={active ? "icon on" : "icon"} aria-label={label} title={label} aria-expanded={open} onClick={() => setOpen(!open)}>
        {icon}
      </button>
      {open && <div role="dialog" aria-label={label}>{children}</div>}
    </div>
  );
}

function Toast() {
  const { text, id } = useStore(toast, (state) => state);
  return text ? <div key={id} className="toast" role="status">{text}</div> : null;
}
