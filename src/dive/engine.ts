import type { Cover } from "../art";
import type { Frame } from "../frame";
import { HEAD, SCREEN, type Target, coverImage, createKit } from "../gl";
import type { Lettering } from "../lettering";
import type { Effect } from "../meaning";
import { type Verse, wordProgress } from "../timing";
import { RADIUS, type View, gapBetween } from "./flight";
import { gesture } from "./gesture";

const LAYERS = 30;
const STREAKS = 1600;
const NEAR = 0.05;
const FAR = 90;
/** How strongly things get smaller with distance. */
const LENS = 1.5;
const SAMPLES = 4;

const SPACE = `
uniform float place;
/** The tunnel winds; this is how far its middle is from the straight view at a distance. */
vec2 curve(float z) { return vec2(sin(z * 0.075) * 2.6, cos(z * 0.058) * 1.9); }
vec2 bend(float z) {
  vec2 slope = vec2(cos(place * 0.075) * 0.195, -sin(place * 0.058) * 0.1102);
  return curve(place + z) - curve(place) - slope * z;
}
vec3 fogColor(vec3 deep, vec3 a, float bass) { return deep * deep * 0.5 + a * a * (0.05 + bass * 0.10); }
mat2 turned(float angle) { return mat2(cos(angle), sin(angle), -sin(angle), cos(angle)); }
`;

const WALL = `${HEAD}${SPACE}
in vec2 uv;
uniform sampler2D cover, bands;
uniform vec2 lens;
uniform float roll, travel, bass, beat, shock, build, time, pulse;
uniform vec3 deep, a, b, c;
out vec4 color;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
void main() {
  vec2 ray = turned(roll) * ((uv * 2.0 - 1.0) / lens);
  float z = ${RADIUS.toFixed(1)} / max(length(ray), 0.02);
  vec2 middle;
  for (int i = 0; i < 5; i++) {
    middle = bend(min(z, 70.0));
    float qa = dot(ray, ray), qb = dot(ray, middle), qc = dot(middle, middle) - ${(RADIUS * RADIUS).toFixed(1)};
    z = mix(z, (qb + sqrt(max(qb * qb - qa * qc, 0.0))) / max(qa, 1e-4), 0.8);
  }
  z = clamp(z, 0.0, 80.0);
  vec2 wall = ray * z - middle;
  float angle = atan(wall.y, wall.x) / 6.28318 + 0.5;
  float along = place + travel + z;

  // The wall is a mosaic of the cover, and each tile is lit by its own part of the sound.
  vec2 grid = vec2(angle * 36.0, along * 0.9);
  vec2 cell = floor(grid), inside = fract(grid);
  float random = hash(cell + 3.0);
  float mirrored = abs(cell.x / 36.0 - 0.5) * 2.0;
  float level = texture(bands, vec2(clamp(mirrored * 0.85 + 0.05, 0.0, 1.0), 0.5)).r;
  vec2 pictureAt = vec2(angle * 4.0, along * 0.1);
  vec3 picture = textureLod(cover, (floor(pictureAt * vec2(9.0)) + 0.5) / 9.0, 3.0).rgb;
  vec3 sharp = textureLod(cover, fract(pictureAt), 1.5).rgb;
  picture = mix(picture, sharp, 0.35);
  picture *= picture;
  vec3 paint = random < 0.34 ? a : random < 0.67 ? b : c;
  float on = smoothstep(0.0, 0.16, level * level * 1.25 - random * 0.62);
  float edge = 0.02 + z * 0.0025;
  float tile = smoothstep(0.03, 0.03 + edge * 2.0, inside.x) * smoothstep(0.97, 0.97 - edge * 2.0, inside.x)
             * smoothstep(0.05, 0.05 + edge * 2.0, inside.y) * smoothstep(0.95, 0.95 - edge * 2.0, inside.y);
  float round_ = 0.55 + 0.45 * smoothstep(0.75, 0.1, length(inside - 0.5));
  vec3 light = picture * (0.055 + 0.16 * bass) + mix(picture, paint * paint, 0.55) * on * round_ * (0.75 + beat * 0.5);
  light *= tile * 0.62;
  // Seams glow, and each beat sends a ring of light down the tunnel.
  float ring = exp(-pow((z - pulse) / (1.0 + pulse * 0.08), 2.0));
  light += (1.0 - tile) * mix(b, c, 0.5 + 0.5 * sin(along * 0.2)) * (0.03 + build * 0.35 + ring * 0.9);
  light += ring * a * a * 0.25 + shock * paint * paint * 0.5 * tile;

  float fog = exp(-z * 0.052);
  vec3 far = fogColor(deep, a, bass);
  float core = smoothstep(30.0, 80.0, z);
  color = vec4(light * fog + far * (1.0 - fog) + a * a * core * (0.02 + bass * 0.12 + build * 0.7 + shock), 1.0);
}`;

const WORD_VERTEX = `${HEAD}${SPACE}
uniform vec4 box, uvBox;
uniform vec3 shift;
uniform vec2 lens;
uniform vec2 swing;
uniform float distance_, blockRoll, roll, depth, turn, grow;
out vec2 at;
out float layer, away, across;
void main() {
  vec2 corner = vec2(gl_VertexID == 1 || gl_VertexID == 2 || gl_VertexID == 4, gl_VertexID == 2 || gl_VertexID == 4 || gl_VertexID == 5);
  layer = float(gl_InstanceID) / ${(LAYERS - 1).toFixed(1)};
  at = uvBox.xy + corner * uvBox.zw;
  across = corner.x;
  vec3 p = vec3(turned(turn) * ((corner * 2.0 - 1.0) * box.zw * grow) + box.xy, layer * depth) + shift;
  // The whole block swings a little, which shows how thick the letters are.
  p.xz = turned(swing.x) * p.xz;
  p.yz = turned(swing.y) * p.yz;
  p.z += distance_;
  p.xy = turned(blockRoll) * p.xy + bend(p.z);
  p.xy = turned(-roll) * p.xy;
  away = p.z;
  gl_Position = vec4(p.xy * lens, (p.z * ${(FAR + NEAR).toFixed(2)} - ${(2 * FAR * NEAR).toFixed(2)}) / ${(FAR - NEAR).toFixed(2)}, p.z);
}`;

const WORD = `${HEAD}${SPACE}
in vec2 at;
in float layer, away, across;
uniform sampler2D letters;
uniform float progress, flash, bass, beat, solid;
uniform vec3 deep, a, tint, side;
out vec4 color;
void main() {
  vec2 ink = texture(letters, at).rg;
  float lit = step(across, progress);
  float shape = max(ink.g, ink.r * lit);
  if (lit < 0.5 && layer > 0.08) discard;
  float width = max(fwidth(shape), 0.02);
  float cover = smoothstep(0.5 - width, 0.5 + width, shape) * smoothstep(0.25, 1.3, away);
  if (cover < 0.05) discard;
  vec3 light;
  if (layer < 0.01) {
    // The front: nearly white while it is sung, with a thin edge in the song's color.
    float rim = ink.g * (1.0 - ink.r * 0.4);
    light = mix(mix(tint, vec3(1.0), 0.4) * (0.85 + flash * 2.6), tint * 0.6, rim * 0.6);
    light = mix(mix(tint, vec3(1.0), 0.35) * 0.8, light, lit);
  } else {
    float fade = 1.0 - layer;
    light = mix(side * 0.10, side * (1.0 + beat * 0.8 + flash), fade * fade);
  }
  // A line that is still to come only shows once it is close.
  float fog = exp(-max(away - 5.6, 0.0) * mix(0.4, 0.085, lit));
  color = vec4(mix(fogColor(deep, a, bass), light, fog), cover);
}`;

const STREAK_VERTEX = `${HEAD}${SPACE}
uniform vec2 lens;
uniform float roll, travel, speed, bass;
uniform vec3 a, c;
out vec3 light;
float hash(float n) { return fract(sin(n * 91.17) * 43758.5453); }
void main() {
  float n = float(gl_VertexID / 2);
  float z = mod(hash(n) * 60.0 - place * 1.0 - travel * 1.6, 60.0);
  float back = float(gl_VertexID % 2) * (0.08 + min(speed, 60.0) * 0.045);
  float angle = hash(n + 0.3) * 6.28318, radius = mix(1.0, ${(RADIUS - 0.2).toFixed(1)}, sqrt(hash(n + 0.7)));
  z += back;
  vec2 p = vec2(cos(angle), sin(angle)) * radius + bend(z);
  p = turned(-roll) * p;
  light = mix(a, c, hash(n + 0.5)) * exp(-z * 0.05) * smoothstep(0.2, 2.0, z) * (0.25 + bass * 0.9) * (1.0 - 0.8 * float(gl_VertexID % 2));
  gl_Position = vec4(p * lens, 0.0, z);
}`;
const STREAK = `${HEAD}
in vec3 light;
out vec4 color;
void main() { color = vec4(light, 1.0); }`;

export interface Block {
  verse: Verse;
  lettering: Lettering;
  index: number;
}

/** A flight through a winding tunnel, from one block of giant letters to the next. */
export function createDive() {
  const kit = createKit("dive");
  if (!kit) return null;
  const { gl } = kit;
  const wall = kit.program(SCREEN, WALL);
  const word = kit.program(WORD_VERTEX, WORD);
  const streak = kit.program(STREAK_VERTEX, STREAK);
  const cover = kit.picture(gl.MIRRORED_REPEAT);
  const bands = kit.numbers(64, 1, 1);
  const slots = [0, 1, 2, 3].map(() => kit.picture());
  const empty = gl.createVertexArray();

  const smooth = gl.createFramebuffer();
  const color = gl.createRenderbuffer();
  const depth = gl.createRenderbuffer();
  let image: Target | null = null;
  const resize = (quality: number) => {
    if (!kit.resize(quality) && image) return;
    const { width, height } = kit.canvas;
    if (image) kit.drop([image]);
    image = kit.target(width, height);
    gl.bindRenderbuffer(gl.RENDERBUFFER, color);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, SAMPLES, gl.RGBA16F, width, height);
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, SAMPLES, gl.DEPTH_COMPONENT24, width, height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, smooth);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
  };

  let place: number | null = null;
  let travel = Math.random() * 100;
  let speed = 0;
  let roll = 0;
  let pulse = 99;
  let time = 0;

  return {
    canvas: kit.canvas,
    draw(frame: Frame, view: View, blocks: Block[], picture: Cover | null, tints: Record<Effect, number[]>) {
      const { dt, bass, beat, hit, build, shock, colors, position } = frame;
      resize(kit.keepPace(dt));
      const { width, height } = kit.canvas;
      const aspect = width / height;
      time += dt;

      // Follow smoothly, but jump when the song does.
      const old = place;
      const isJump = place === null || Math.abs(view.place - place) > gapBetween * 1.5;
      place = isJump ? view.place : place! + (view.place - place!) * (1 - Math.exp(-dt * 11));
      roll = isJump ? view.roll : roll + (view.roll - roll) * (1 - Math.exp(-dt * 7));
      const cruise = 0.8 + bass * 2.5 + build * 9 + shock * 26;
      travel += cruise * dt;
      const now = (isJump || dt === 0 ? 0 : Math.abs(place - old!) / dt) + cruise * 0.6;
      speed += (now - speed) * (1 - Math.exp(-dt * 12));
      pulse = hit > 0.3 && pulse > 12 ? 0 : pulse + dt * (24 + pulse);

      // Holding back pulls the view wide, a drop throws it forward.
      const zoom = LENS * (1 - build * 0.22 + shock * 0.12 + beat * 0.012);
      const lens = [aspect > 1 ? zoom / aspect : zoom, aspect > 1 ? zoom : zoom * aspect];
      const sway = roll + Math.sin(time * 0.37) * 0.035 + build * Math.sin(time * 31) * 0.006;
      cover.show(coverImage(picture, colors));
      bands.set(frame.bands);
      const shared = { ...colors, place, travel, lens, roll: sway, bass, beat, shock, build, time, speed };

      gl.bindFramebuffer(gl.FRAMEBUFFER, smooth);
      gl.viewport(0, 0, width, height);
      gl.bindVertexArray(empty);
      gl.disable(gl.BLEND);
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      wall({ ...shared, cover: cover.texture, bands: bands.texture, pulse });
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      for (const { verse, lettering, index } of blocks) {
        const distance = index * gapBetween - place;
        if (distance < -3 || distance > 45) continue;
        const slot = slots[((index % 4) + 4) % 4];
        slot.show(lettering.image);
        // The letters make way when the camera flies through them.
        const open = Math.max(0, 1 - Math.max(distance, 0) / 2.6) ** 2;
        const blockAspect = lettering.image.width / lettering.image.height;
        const half = (view.fit * Math.min(aspect, 1.9)) / LENS / Math.min(aspect, 1);
        lettering.words.forEach((box, i) => {
          const { from, effect } = verse.words[i];
          const age = (position - from) / 1000;
          const progress = wordProgress(verse.words[i], position);
          const flash = age > 0 ? Math.exp(-age * 5) : 0;
          const x = (box.x + box.width / 2) * 2 - 1;
          const y = 1 - (box.y + box.height / 2) * 2;
          const pose = gesture(effect, age, i);
          const away = Math.hypot(x, y) + 0.001;
          const pad = 0.012;
          const amount = effect ? Math.min(Math.max(age * 4, 0), 1) : 0;
          const own = effect ? tints[effect] : colors.a;
          // Squared, because the shaders add light while colors are stored for the eye.
          const blend = (color: number[]) => color.map((v, k) => (v + (own[k] - v) * amount) ** 2);
          const tint = blend(colors[i % 2 === 0 ? "b" : "a"]);
          const side = blend(i % 2 === 0 ? colors.a : colors.c);
          word({
            ...shared,
            letters: slot.texture,
            box: [x * half, (y * half) / blockAspect, (box.width / 2 + pad) * 2 * half, ((box.height / 2) * 2 * half) / blockAspect],
            uvBox: [box.x - pad, 1 - box.y - box.height, box.width + pad * 2, box.height],
            shift: [
              pose.x + (x / away) * open * 3.4,
              pose.y + (y / away + 0.2) * open * 2.6,
              pose.z - flash * 0.35 + open * Math.sin(i * 5.1) * 0.8,
            ],
            distance_: distance,
            swing: [
              Math.sin(time * 0.55 + index * 2.1) * 0.24 * (1 - open),
              Math.sin(time * 0.43 + index) * 0.13 * (1 - open),
            ],
            blockRoll: view.rollOf(index),
            depth: 0.12 + (progress > 0 ? 0.6 + beat * 0.3 + flash * 0.5 : 0),
            turn: pose.turn + open * Math.sin(i * 2.7) * 1.2,
            grow: pose.grow * (1 + flash * 0.07),
            progress: progress <= 0 ? -1 : progress >= 1 ? 2 : progress,
            flash,
            tint,
            side,
          });
          gl.bindVertexArray(empty);
          gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, LAYERS);
        });
      }
      gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.disable(gl.DEPTH_TEST);
      streak(shared);
      gl.drawArrays(gl.LINES, 0, STREAKS * 2);
      gl.disable(gl.BLEND);

      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, smooth);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, image!.frame);
      gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      const rush = Math.min(Math.max(speed - 6, 0) / 90, 0.32);
      kit.finish(image!, { time, glow: 0.55, speed: rush, split: 0.004 + rush * 0.12 + shock * 0.05 });
    },
  };
}
