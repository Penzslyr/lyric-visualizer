import type { Frame } from "../frame";
import { SCREEN, type Target, createKit } from "../gl";
import { COPY, DOT, DRAW, FINISH, MOVE } from "./shaders";
import { SIDE, type Shape } from "./shape";

const MAX_PARTICLES = 262_144;
const MIN_PARTICLES = 32_768;
/** Below this many frames per second, some particles are given up. */
const LOW_FPS = 48;
const FLOATS = 6;
/** Seconds until a trail has mostly faded. */
const TRAIL = 0.055;
const MAX_STEP = 1 / 50;

/** Simulates and draws the particles. Returns null if the graphics card can't do it. */
export function createSwarm() {
  const kit = createKit("swarm");
  if (!kit) return null;
  const { canvas, gl, program, target, fill } = kit;
  const move = program(MOVE, "#version 300 es\nprecision lowp float;\nvoid main() {}", ["newPosition", "newVelocity"]);
  const draw = program(DRAW, DOT);
  const copy = program(SCREEN, COPY);
  const finish = program(SCREEN, FINISH);

  const start = new Float32Array(MAX_PARTICLES * FLOATS);
  for (let i = 0; i < start.length; i += FLOATS) {
    start[i] = (Math.random() - 0.5) * 4;
    start[i + 1] = (Math.random() - 0.5) * 2.4;
    start[i + 2] = (Math.random() - 0.5) * 1.5;
  }
  const states = [0, 1].map(() => {
    const buffer = gl.createBuffer();
    const layout = gl.createVertexArray();
    gl.bindVertexArray(layout);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, start, gl.DYNAMIC_COPY);
    for (const i of [0, 1]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 3, gl.FLOAT, false, FLOATS * 4, i * 12);
    }
    gl.bindVertexArray(null);
    return { buffer, layout };
  });
  gl.bindBuffer(gl.ARRAY_BUFFER, null);
  const feedback = gl.createTransformFeedback();

  const points = kit.numbers(SIDE, SIDE, 4);
  const details = kit.numbers(SIDE, SIDE, 4);

  let images: Target[] = [];
  const resize = () => {
    if (!kit.resize() && images.length > 0) return;
    kit.drop(images);
    images = [target(canvas.width, canvas.height), target(canvas.width, canvas.height)];
  };

  let count = MAX_PARTICLES;
  let shape: Shape | null = null;
  let burst = 0;
  let time = Math.random() * 50;
  const pace = { frames: 0, seconds: 0 };

  return {
    canvas,
    /** Gives the particles something new to build. `blast` is how hard they are thrown first. */
    build(next: Shape, blast: number) {
      if (next === shape) return;
      shape = next;
      burst = blast;
      points.set(next.points);
      details.set(next.details);
    },
    /** `now` is the time in the shape, in seconds. */
    draw({ dt, bass, beat, hit, drop, colors }: Frame, now: number) {
      if (!shape) return;
      resize();
      time += dt;
      const { width, height } = canvas;
      const aspect = width / height;

      // dt is capped, so a long pause such as a hidden window does not count as slow.
      if (dt < 0.1) {
        pace.frames++;
        pace.seconds += dt;
      }
      if (pace.seconds > 1.5) {
        if (pace.frames / pace.seconds < LOW_FPS) count = Math.max(Math.round(count * 0.65), MIN_PARTICLES);
        pace.frames = pace.seconds = 0;
      }

      const shared = { points: points.texture, details: details.texture, now, time, bass, beat, aspect };
      const [from, to] = states;
      gl.disable(gl.BLEND);
      move({ ...shared, dt: Math.min(dt, MAX_STEP), hit: hit + drop * 2.5, burst });
      burst = 0;
      gl.bindVertexArray(from.layout);
      gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, feedback);
      gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, to.buffer);
      gl.enable(gl.RASTERIZER_DISCARD);
      gl.beginTransformFeedback(gl.POINTS);
      gl.drawArrays(gl.POINTS, 0, count);
      gl.endTransformFeedback();
      gl.disable(gl.RASTERIZER_DISCARD);
      gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
      gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
      states.reverse();

      // The new image is the faded old one plus the particles, which leaves short trails.
      const keep = Math.exp(-dt / TRAIL);
      const [old, image] = images;
      copy({ image: old.texture, strength: keep });
      fill(image);
      images.reverse();
      const pixel = Math.max((height / 1080) * 2.3 * Math.sqrt(MAX_PARTICLES / count) ** 0.6, 1.4);
      // Short words get as many particles as long ones, so spread the same light over both.
      const covering = (count * 0.97 * pixel * pixel * 0.4) / (shape.area * width * height);
      const gain = (0.95 / Math.max(covering, 0.35)) * (1 - keep);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      draw({ ...shared, pixel, gain, a: colors.a, b: colors.b, c: colors.c });
      gl.bindVertexArray(states[0].layout);
      gl.drawArrays(gl.POINTS, 0, count);

      gl.disable(gl.BLEND);
      const glow = kit.glow(image);
      finish({ image: image.texture, glow, deep: colors.deep, a: colors.a, c: colors.c, bass, time, aspect });
      fill(null);
    },
    /** For checking how the quality adapts. */
    particles: () => count,
  };
}
