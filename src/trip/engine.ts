import type { Cover } from "../art";
import type { Frame } from "../frame";
import { HEAD, SCREEN, type Target, coverImage, createKit } from "../gl";
import { CELLS, type Lettering } from "../lettering";
import { EFFECTS, type Effect } from "../meaning";

/** The echo is soft anyway, so it does not need every pixel. */
const ECHO_SCALE = 0.85;
/** Always the same number of copies per second, because each one softens the picture a little. */
const STEP = 1 / 60;
/** Number of mirrors, a different one for each line. */
const MIRRORS = [6, 8, 5, 10, 4, 7, 12];

const COMMON = `
uniform sampler2D letters, cells;
uniform float now, shown, aspect, time, bass, beat, treble;
uniform vec3 deep, a, b, c;
uniform vec3 tints[${EFFECTS.length}];
mat2 turned(float angle) { return mat2(cos(angle), sin(angle), -sin(angle), cos(angle)); }
vec2 cellAt(vec2 uv) { return texture(cells, vec2(uv.x, 1.0 - uv.y)).rg; }
/** Runs through the song's colors in a circle. */
vec3 wheel(float t) {
  t = fract(t) * 3.0;
  vec3 color = t < 1.0 ? mix(a, b, t) : t < 2.0 ? mix(b, c, t - 1.0) : mix(c, a, t - 2.0);
  return color * color;
}
`;

/** Each picture is made from the one before, pulled towards you, turned, bent and shifted in color. */
const ECHO = `${HEAD}${COMMON}
in vec2 uv;
uniform sampler2D echo, cover, bands;
uniform float dt, zoom, spin, shock, build, rest;
out vec4 color;
vec3 shift(vec3 light, float angle) {
  vec3 axis = vec3(0.57735);
  return light * cos(angle) + cross(axis, light) * sin(angle) + axis * dot(axis, light) * (1.0 - cos(angle));
}
void main() {
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);
  float r = length(p);
  vec2 from = turned(-spin * dt * (1.0 + 1.5 * exp(-r * 4.0))) * p * exp(-zoom * dt);
  from += dt * (0.05 + bass * 0.07) * vec2(sin(p.y * 9.0 + time * 1.3) + sin(p.y * 4.0 - time), cos(p.x * 8.0 - time * 1.1) + cos(p.x * 5.0 + time * 0.7)) * smoothstep(0.02, 0.4, r);
  vec2 at = from / vec2(aspect, 1.0) + 0.5;
  vec3 light = texture(echo, at).rgb;
  // Repeated copying softens the picture, so keep it crisp.
  vec2 t = 1.0 / vec2(textureSize(echo, 0));
  vec3 around = (texture(echo, at + vec2(t.x, 0)).rgb + texture(echo, at - vec2(t.x, 0)).rgb + texture(echo, at + vec2(0, t.y)).rgb + texture(echo, at - vec2(0, t.y)).rgb) * 0.25;
  light = max(light + (light - around) * 0.45, 0.0);
  light = max(shift(light, dt * (0.35 + bass * 0.6)), 0.0) * exp(-dt * (0.55 + 1.6 * dot(light, vec3(0.33))));

  // The cover sits in the middle, and everything grows out of it.
  float size = mix(0.13, 0.24, rest) * (1.0 + beat * 0.16 + shock * 0.6);
  vec2 q = turned(time * 0.35) * p / size;
  float shape = max(abs(q.x), abs(q.y));
  vec3 picture = textureLod(cover, q * 0.5 + 0.5, 1.0).rgb;
  light = mix(light, picture * picture * (0.85 + beat * 0.5), smoothstep(1.0, 0.96, shape) * min(dt * mix(20.0, 60.0, rest), 1.0));
  float frame_ = smoothstep(0.07, 0.0, abs(shape - 1.04));
  light += wheel(time * 0.21) * frame_ * dt * 26.0 * (0.25 + beat);

  // A ring of sound around it.
  float angle = abs(atan(p.x, p.y)) / 3.14159;
  float level = texture(bands, vec2(angle * 0.92 + 0.02, 0.5)).r;
  float ring = size * 1.55 + level * level * 0.16;
  light += wheel(angle + time * 0.13) * smoothstep(0.012, 0.0, abs(r - ring)) * dt * 26.0 * (0.1 + level);
  float dots = smoothstep(0.35, 0.0, length(fract(vec2(angle * 24.0, r * 14.0 - time * 1.2)) - 0.5));
  light += wheel(r * 1.5 - time * 0.2) * dots * treble * treble * dt * 4.0 * smoothstep(0.1, 0.5, r);

  // A word leaves its mark for as long as it is new.
  vec2 cell = cellAt(uv);
  float age = now - cell.x;
  float fresh = shown * step(0.0, age) * exp(-max(age, 0.0) * 2.6);
  vec3 ink = cell.y > 0.5 ? tints[int(cell.y + 0.5)] * tints[int(cell.y + 0.5)] : wheel(uv.x * 0.8 + time * 0.17) * 1.3;
  vec2 mark = texture(letters, uv).rg;
  light += ink * (mark.g * 1.5 + mark.r * 0.55) * fresh * dt * 9.0;
  light += wheel(r - time) * shock * dt * 3.0 * exp(-r * 3.0);
  color = vec4(min(light, vec3(4.0)), 1.0);
}`;

const SHOW = `${HEAD}${COMMON}
in vec2 uv;
uniform sampler2D echo;
uniform float mirrors, oldMirrors, change, shock, build, rest;
out vec4 color;
vec3 kaleidoscope(vec2 p, float count) {
  float r = length(p), part = 3.14159265 / count;
  float angle = atan(p.y, p.x) + time * 0.06;
  angle = abs(mod(angle, part * 2.0) - part) + time * 0.043;
  vec2 q = vec2(cos(angle), sin(angle)) * r;
  // Bounce back at the edges instead of running out of picture.
  vec2 at = q / vec2(aspect, 1.0) * 0.92 + 0.5;
  at = 1.0 - abs(1.0 - mod(at, 2.0));
  return texture(echo, at).rgb;
}
void main() {
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);
  float r = length(p);
  // The whole picture breathes like something seen through hot air.
  p += 0.012 * (1.0 + build * 2.5) * vec2(sin(p.y * 7.0 + time * 1.7), cos(p.x * 6.0 - time * 1.3));
  p *= 1.0 - 0.05 * beat * exp(-r * 2.0) - 0.25 * shock * sin(r * 9.0 - shock * 12.0) * exp(-r * 1.5);
  vec3 light = mix(kaleidoscope(p, oldMirrors), kaleidoscope(p, mirrors), change);
  vec3 plain = texture(echo, p / vec2(aspect, 1.0) + 0.5).rgb;
  light = mix(light, plain, mix(0.18, 0.55, rest * smoothstep(0.75, 0.25, r)));
  // Deep blacks and full colors, so the shapes stay clear.
  float gray = dot(light, vec3(0.3, 0.5, 0.2));
  light = max(mix(vec3(gray), light, 1.7), 0.0) * smoothstep(0.015, 0.42, gray) * 0.95 + deep * deep * 0.3;

  // The words themselves stay sharp, on a calm patch of the storm.
  float patch_ = textureLod(letters, uv, 6.5).r + textureLod(letters, uv, 5.0).r;
  light *= 1.0 - shown * clamp(patch_ * 1.5, 0.0, 0.80);
  light *= 1.0 - 0.45 * dot(p, p) * (1.0 + build * 2.0);
  vec2 cell = cellAt(uv);
  float age = now - cell.x;
  float lit = shown * smoothstep(-0.03, 0.12, age), flash = shown * step(0.0, age) * exp(-max(age, 0.0) * 4.5);
  float gap = 0.0012 + 0.004 * beat + 0.012 * flash + 0.02 * shock;
  vec2 way = vec2(gap / aspect, gap * 0.4);
  vec3 ink = vec3(texture(letters, uv + way).r, texture(letters, uv).r, texture(letters, uv - way).r);
  float line = texture(letters, uv).g;
  vec3 own = cell.y > 0.5 ? tints[int(cell.y + 0.5)] * tints[int(cell.y + 0.5)] * 1.4 : mix(wheel(uv.x * 0.7 + uv.y * 0.3 + time * 0.12), vec3(1.0), 0.72);
  vec3 word = own * ink * (1.15 + flash * 2.2);
  light = mix(light, word, clamp(max(ink.r, max(ink.g, ink.b)) * lit, 0.0, 1.0));
  light += shown * (1.0 - lit) * line * mix(b, vec3(1.0), 0.45) * 0.55;
  color = vec4(light, 1.0);
}`;

/** An endless echo of the cover and the words, seen through a kaleidoscope. */
export function createTrip() {
  const kit = createKit("trip");
  if (!kit) return null;
  const { gl } = kit;
  const echo = kit.program(SCREEN, ECHO);
  const present = kit.program(SCREEN, SHOW);
  const cover = kit.picture(gl.CLAMP_TO_EDGE);
  const letters = kit.picture();
  const cells = kit.numbers(CELLS, CELLS, 2);
  const bands = kit.numbers(64, 1, 1);

  let echoes: Target[] = [];
  let image: Target | null = null;
  let shape: Lettering | null = null;
  let due = 0;
  let time = Math.random() * 60;
  let zoom = 0.5;
  let way = 1;
  let rest = 0;
  let [mirrors, oldMirrors, change, line] = [MIRRORS[0], MIRRORS[0], 1, 0];

  const resize = (quality: number) => {
    if (!kit.resize(quality) && image) return;
    const { width, height } = kit.canvas;
    if (image) kit.drop([image, ...echoes]);
    image = kit.target(width, height);
    const size = [Math.round(width * ECHO_SCALE), Math.round(height * ECHO_SCALE)] as const;
    echoes = [kit.target(...size, gl.MIRRORED_REPEAT), kit.target(...size, gl.MIRRORED_REPEAT)];
  };

  return {
    canvas: kit.canvas,
    draw(frame: Frame, lettering: Lettering | null, now: number, picture: Cover | null, tints: Record<Effect, number[]>) {
      const { dt, bass, beat, hit, treble, build, shock, drop, colors } = frame;
      resize(kit.keepPace(dt));
      const aspect = kit.canvas.width / kit.canvas.height;
      time += dt * (1 + bass * 0.5);
      if (lettering && lettering !== shape) {
        letters.show(lettering.image);
        cells.set(lettering.cells);
      }
      if (lettering !== shape) {
        line++;
        [oldMirrors, mirrors, change] = [mirrors, MIRRORS[line % MIRRORS.length], 0];
        way = -way;
      }
      shape = lettering;
      if (drop > 0) way = -way;
      change = Math.min(change + dt * 1.6, 1);
      rest += ((lettering ? 0 : 1) - rest) * (1 - Math.exp(-dt * 2));
      // Holding back sucks everything in; a drop blows it out.
      const wanted = 0.32 + bass * 0.55 + beat * 0.5 + shock * 3.2 - build * 1.7;
      zoom += (wanted - zoom) * (1 - Math.exp(-dt * (hit > 0 || shock > 0.5 ? 30 : 5)));
      cover.show(coverImage(picture, colors));
      bands.set(frame.bands);

      const shared = {
        ...colors,
        letters: letters.texture,
        cells: cells.texture,
        cover: cover.texture,
        bands: bands.texture,
        tints: EFFECTS.flatMap((name) => (name === "none" ? [1, 1, 1] : tints[name])),
        now,
        shown: lettering ? 1 : 0,
        aspect,
        time,
        bass,
        beat,
        treble,
        shock,
        build,
        rest,
        dt: STEP,
      };
      gl.disable(gl.BLEND);
      due = Math.min(due + dt, STEP * 2);
      for (; due >= STEP; due -= STEP) {
        echo({ ...shared, echo: echoes[0].texture, zoom, spin: way * (0.22 + bass * 0.3 + shock * 1.6) });
        kit.fill(echoes[1]);
        echoes.reverse();
      }
      present({ ...shared, echo: echoes[0].texture, mirrors, oldMirrors, change });
      kit.fill(image);
      kit.finish(image!, { time, glow: 0.4, speed: shock * 0.12, split: 0.004 + beat * 0.012 + shock * 0.07 });
    },
  };
}
