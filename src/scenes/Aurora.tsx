import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { type Frame, useFrame } from "../frame";
import { player, seekToLyric } from "../player";
import { useStore } from "../store";
import { REST_MS, type Verse } from "../timing";
import { Words, clamp, useLine, useSize, useTitle } from "./shared";
import { FRAGMENT, VERTEX } from "./auroraShader";

/** Soft light does not need full resolution. */
const SHADER_SCALE = 0.5;
/** Where the active line sits, from the top. */
const ANCHOR = 0.44;
const BROWSE_MS = 2500;

/** Lyrics flow like a page over moving light in the cover's colors. */
export function Aurora() {
  return (
    <div className="scene aurora">
      <Light />
      <Page />
    </div>
  );
}

function Light() {
  const ref = useRef<HTMLCanvasElement>(null);
  const draw = useRef<((frame: Frame) => void) | null>(null);
  useEffect(() => {
    draw.current = createLight(ref.current!);
  }, []);
  useFrame((frame) => draw.current?.(frame));
  return <canvas ref={ref} className="fill" aria-hidden="true" />;
}

function createLight(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error("aurora shader:", gl.getProgramInfoLog(program));
    return null;
  }
  gl.useProgram(program);
  const at = Object.fromEntries(
    ["size", "time", "bass", "beat", "deep", "a", "b", "c"].map((name) => [
      name,
      gl.getUniformLocation(program, name),
    ]),
  );
  let time = Math.random() * 100;
  let bass = 0;
  return (frame: Frame) => {
    const width = Math.max(Math.round(canvas.clientWidth * SHADER_SCALE), 1);
    const height = Math.max(Math.round(canvas.clientHeight * SHADER_SCALE), 1);
    if (canvas.width !== width || canvas.height !== height) {
      [canvas.width, canvas.height] = [width, height];
      gl.viewport(0, 0, width, height);
    }
    bass += (frame.bass - bass) * clamp(frame.dt * 5);
    time += frame.dt * (0.35 + bass * 1.1);
    gl.uniform2f(at.size, width, height);
    gl.uniform1f(at.time, time);
    gl.uniform1f(at.bass, bass);
    gl.uniform1f(at.beat, frame.beat);
    for (const name of ["deep", "a", "b", "c"] as const) gl.uniform3fv(at[name], frame.colors[name]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
}

type Item =
  | { kind: "title" }
  | { kind: "verse"; verse: Verse; index: number }
  | { kind: "rest"; from: number; to: number; index: number };

function toItems(verses: Verse[]): Item[] {
  const items: Item[] = [{ kind: "title" }];
  verses.forEach((verse, index) => {
    items.push({ kind: "verse", verse, index });
    const next = verses[index + 1];
    if (next && next.from - verse.to >= REST_MS) {
      items.push({ kind: "rest", from: verse.to, to: next.from, index });
    }
  });
  return items;
}

function Page() {
  const viewRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const { song, title } = useTitle();
  const canSeek = useStore(player, (state) => state.canSeek);
  const { verses, index, resting } = useLine();
  const items = useMemo(() => toItems(verses), [verses]);
  const size = useSize(viewRef);
  const browse = useRef({ offset: 0, timer: 0 });

  const isActive = (item: Item) =>
    item.kind === "title"
      ? index < 0
      : item.index === index &&
        (item.kind === "rest" ? resting : !resting || !verses[index + 1]);
  const active = Math.max(items.findIndex(isActive), 0);

  const place = () => {
    const line = listRef.current!.children[active] as HTMLElement;
    const y = viewRef.current!.clientHeight * ANCHOR - line.offsetTop - line.offsetHeight / 2;
    listRef.current!.style.transform = `translateY(${y + browse.current.offset}px)`;
  };
  useLayoutEffect(place, [active, items, size, title]);

  const onWheel = (event: React.WheelEvent) => {
    const list = listRef.current!;
    const { offset, timer } = browse.current;
    clearTimeout(timer);
    const limit = list.offsetHeight;
    browse.current = {
      offset: clamp(offset - event.deltaY, -limit, limit),
      timer: window.setTimeout(() => {
        browse.current.offset = 0;
        list.classList.remove("browsing");
        place();
      }, BROWSE_MS),
    };
    list.classList.add("browsing");
    place();
  };
  useEffect(() => () => clearTimeout(browse.current.timer), []);

  return (
    <div ref={viewRef} className="page" onWheel={onWheel}>
      <ol ref={listRef}>
        {items.map((item, i) => {
          const props = {
            className: `${item.kind}${i === active ? " active" : i < active ? " past" : ""}`,
            style: { "--away": Math.min(Math.abs(i - active), 5) } as React.CSSProperties,
          };
          if (item.kind === "title") {
            return (
              <li key={i} {...props}>
                {title.text}
                {song && <small>{song.artist}</small>}
              </li>
            );
          }
          if (item.kind === "rest") {
            return (
              <li key={i} {...props}>
                <Dots from={item.from} to={item.to} />
              </li>
            );
          }
          return (
            <li key={i} {...props}>
              <span
                className={canSeek ? "seekable" : undefined}
                onClick={() => seekToLyric(item.verse.from)}
              >
                {i === active ? <Words verse={item.verse} /> : item.verse.text}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Three dots that fill up until the singing starts again. */
function Dots({ from, to }: { from: number; to: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useFrame(({ position, bass }) => {
    const progress = clamp((position - from) / (to - from)) * 3;
    [...ref.current!.children].forEach((dot, i) => {
      const lit = clamp(progress - i);
      const { style } = dot as HTMLElement;
      style.opacity = String(0.25 + lit * 0.75);
      style.scale = String(0.8 + lit * 0.2 + lit * bass * 0.5);
    });
  });
  return (
    <span ref={ref} className="dots" aria-label="Instrumental">
      <i />
      <i />
      <i />
    </span>
  );
}
