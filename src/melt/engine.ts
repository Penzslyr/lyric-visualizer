import type { Cover } from "../art";
import type { Frame } from "../frame";
import { HEAD, SCREEN, type Target, coverImage, createKit } from "../gl";
import { CELLS, type Lettering } from "../lettering";
import { EFFECTS, type Effect } from "../meaning";

/** Height of the simulated liquid in pixels; the shading on top of it is sharper. */
const LIQUID = 560;
const STEP = 1 / 120;
const MAX_STEPS = 4;
const DROPS = 4;

const NOISE = `
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
/** When a place is sung, and what the word there means. */
uniform sampler2D letters, cells;
uniform float now, shown;
vec2 cellAt(vec2 uv) { return texture(cells, vec2(uv.x, 1.0 - uv.y)).rg; }
`;

/** Red: height of the waves, green: their speed, blue: how much metal is here. */
const FLOW = `${HEAD}${NOISE}
in vec2 uv;
uniform sampler2D liquid;
uniform vec2 texel;
uniform vec4 drops[${DROPS}];
uniform float aspect, bass, time;
out vec4 color;
void main() {
  vec3 here = texture(liquid, uv).rgb;
  vec3 l = texture(liquid, uv - vec2(texel.x, 0)).rgb, r = texture(liquid, uv + vec2(texel.x, 0)).rgb;
  vec3 d = texture(liquid, uv - vec2(0, texel.y)).rgb, u = texture(liquid, uv + vec2(0, texel.y)).rgb;
  float around = (l.r + r.r + d.r + u.r) * 0.25;
  float speed = (here.g + (around - here.r) * 0.9) * 0.9915 - here.r * 0.0012;

  float lit = smoothstep(-0.04, 0.22, now - cellAt(uv).x) * shown;
  float wanted = texture(letters, uv).r * lit;

  // Metal without a letter to hold it runs down, in streams of different speed.
  float loose = 1.0 - smoothstep(0.0, 0.3, wanted);
  float stream = noise(vec2(uv.x * aspect * 13.0, time * 0.15));
  vec2 way = vec2(noise(uv * 5.0 + time * 0.3) - 0.5, noise(uv * 5.0 + 40.0 - time * 0.3) - 0.5) * (0.05 + bass * 0.06);
  way.y -= 0.03 + 0.75 * stream * stream * stream;
  float metal = texture(liquid, uv - way * loose * ${STEP.toFixed(5)}).b;
  float smooth_ = (l.b + r.b + d.b + u.b) * 0.25;
  metal = mix(metal, smooth_, 0.35 * loose);
  // Blobs keep a clear edge while they shrink.
  metal += loose * ${STEP.toFixed(5)} * (9.0 * metal * (1.0 - metal) * (metal - 0.42) - 1.0 * step(0.001, metal));
  metal = clamp(mix(metal, wanted, (1.0 - loose) * 0.085), 0.0, 1.0);

  // Rising words push the pool around them.
  speed += (metal - here.b) * 0.13;
  float height = here.r + speed;
  for (int i = 0; i < ${DROPS}; i++) {
    vec2 away = (uv - drops[i].xy) * vec2(aspect, 1.0);
    height -= drops[i].w * exp(-dot(away, away) / (drops[i].z * drops[i].z));
  }
  color = vec4(clamp(height, -3.0, 3.0), speed, metal, 1.0);
}`;

const SOFTEN = `${HEAD}
in vec2 uv;
uniform sampler2D image;
uniform vec2 way;
out vec4 color;
void main() {
  vec4 sum = vec4(0.0);
  float total = 0.0;
  for (int i = -7; i <= 7; i++) {
    float weight = exp(-float(i * i) / 18.0);
    sum += texture(image, uv + way * float(i)) * weight;
    total += weight;
  }
  color = sum / total;
}`;

const SHADE = `${HEAD}${NOISE}
in vec2 uv;
uniform sampler2D liquid, firm, round_, cover;
uniform vec2 texel;
uniform vec3 deep, a, b, c;
uniform vec3 tints[${EFFECTS.length}];
uniform float aspect, time, bass, beat, shock, build, reveal;
out vec4 color;

float heightAt(vec2 at) {
  float edge = texture(firm, at).b, dome = texture(round_, at).b;
  return dome * 0.115 + smoothstep(0.1, 0.9, edge) * 0.03;
}

/** What the metal mirrors: a sky above, dark ground below, and the cover all around. */
vec3 world(vec3 way) {
  float level = way.y + 0.10 * sin(way.x * 4.0 + time * 0.5) + 0.05 * sin(way.x * 9.0 - time * 0.7);
  vec3 sky = mix(a * 0.8, mix(b, vec3(1.0), 0.45), smoothstep(0.0, 0.75, level));
  vec3 ground = mix(c * c * 0.35, deep * 0.25, smoothstep(0.0, -0.45, level));
  vec3 light = mix(ground, sky, smoothstep(-0.015, 0.035, level));
  light += vec3(1.7) * smoothstep(0.07, 0.0, abs(level - 0.42)) + b * 0.8 * smoothstep(0.05, 0.0, abs(level + 0.55));
  vec3 picture = textureLod(cover, 0.5 + way.xy * 0.62, 2.5).rgb;
  return light * 0.62 + picture * picture * 0.6;
}

void main() {
  vec2 e = texel * 1.5;
  float wave = texture(liquid, uv).r;
  vec2 slope = vec2(texture(liquid, uv + vec2(e.x, 0)).r - texture(liquid, uv - vec2(e.x, 0)).r,
                    texture(liquid, uv + vec2(0, e.y)).r - texture(liquid, uv - vec2(0, e.y)).r);
  vec2 rise = vec2(heightAt(uv + vec2(e.x, 0)) - heightAt(uv - vec2(e.x, 0)),
                   heightAt(uv + vec2(0, e.y)) - heightAt(uv - vec2(0, e.y))) / (2.0 * e.y);
  vec2 view = (uv - 0.5) * vec2(aspect, 1.0);
  float edge = texture(firm, uv).b, dome = texture(round_, uv).b;
  float inside = smoothstep(0.40, 0.56, edge);

  // The pool: a dark mirror that shows the cover, broken up by the waves.
  vec2 slow = vec2(noise(view * 3.0 + time * 0.12), noise(view * 3.0 + 9.0 - time * 0.1)) - 0.5;
  vec2 bent = slope * 1.6 + slow * 0.05;
  float fit = mix(1.0 / max(aspect, 1.0), 0.95, reveal);
  vec2 at = 0.5 + view * mix(fit, 1.15, reveal) + bent * 0.6;
  vec3 picture = textureLod(cover, at, mix(4.5, 0.6, reveal)).rgb;
  picture *= picture;
  float inFrame = mix(1.0, smoothstep(0.0, 0.03, min(min(at.x, 1.0 - at.x), min(at.y, 1.0 - at.y))), reveal);
  vec3 pool = deep * deep * 0.35 + picture * mix(0.075 + bass * 0.09, 0.95, reveal) * mix(0.06, 1.0, inFrame);
  vec3 n = normalize(vec3(-slope * 3.2 - slow * 0.12, 1.0));
  float shine = pow(max(dot(n, normalize(vec3(-0.35, 0.55, 0.75))), 0.0), 60.0);
  float glint = smoothstep(0.012, 0.10, length(slope));
  pool += mix(a, b, 0.5 + 0.5 * sin(view.x * 2.0 + time * 0.3)) * glint * (0.10 + 0.35 * shine) + vec3(1.0) * pow(shine, 3.0) * glint * 0.7;
  pool *= 1.0 - 0.6 * smoothstep(0.02, 0.5, dome);

  // Words that are still to come lie just below the surface.
  vec2 cell = cellAt(uv + slope * 0.02);
  float waiting = shown * (1.0 - smoothstep(-0.04, 0.2, now - cell.x));
  vec2 ink = texture(letters, uv + slope * 0.03).rg;
  pool += waiting * (ink.g * mix(b, vec3(1.0), 0.3) * 0.33 + ink.r * b * 0.05);

  vec3 normal = normalize(vec3(-rise * 2.3 - slope * 1.3, 1.0));
  vec3 way = reflect(normalize(vec3(view * 0.45, -1.0)), normal);
  vec3 metal = world(way);
  float facing = clamp(normal.z, 0.0, 1.0);
  metal += (0.5 + 0.5 * cos(6.2832 * (facing * 1.7 + time * 0.05 + vec3(0.0, 0.33, 0.67)))) * 0.22 * (1.0 - facing * 0.6);
  metal += vec3(1.0) * pow(max(dot(normal, normalize(vec3(-0.3, 0.6, 0.72))), 0.0), 50.0) * (0.9 + beat);
  int effect = int(cellAt(uv).y + 0.5);
  float acting = shown * step(0.5, float(effect)) * smoothstep(0.0, 0.3, now - cellAt(uv).x);
  vec3 tint = tints[effect];
  metal = mix(metal, tint * tint * (0.25 + dot(metal, vec3(0.45))), acting * 0.85);
  // Fresh metal is hot.
  float heat = shown * exp(-max(now - cell.x, 0.0) * 3.5) * step(0.0, now - cell.x);
  metal += mix(c, vec3(1.0, 0.8, 0.6), 0.5) * heat * 1.3;

  vec3 light = mix(pool, metal, inside);
  light += mix(a, b, uv.x) * smoothstep(0.0, 0.5, dome) * (1.0 - inside) * 0.12;
  light *= 1.0 - build * 0.35 * dot(view, view) * 2.0;
  color = vec4(max(light, 0.0) * (1.0 + shock * 0.5), 1.0);
}`;

/** Words of liquid metal that rise from a dark pool, and run down again when they are over. */
export function createMelt() {
  const kit = createKit("melt");
  if (!kit) return null;
  const { gl } = kit;
  const flow = kit.program(SCREEN, FLOW);
  const soften = kit.program(SCREEN, SOFTEN);
  const shade = kit.program(SCREEN, SHADE);
  const cover = kit.picture(gl.MIRRORED_REPEAT);
  const letters = kit.picture();
  const cells = kit.numbers(CELLS, CELLS, 2);

  let liquid: Target[] = [];
  let soft: Target[] = [];
  let image: Target | null = null;
  let shape: Lettering | null = null;
  let due = 0;
  let time = Math.random() * 60;
  let reveal = 0;
  const pending: number[][] = [];
  const quiet = [0, 0, 1, 0];

  const resize = (quality: number) => {
    if (!kit.resize(quality) && image) return;
    const { width, height } = kit.canvas;
    if (image) kit.drop([image, ...liquid, ...soft]);
    image = kit.target(width, height);
    const size = [Math.round((LIQUID * width) / height), LIQUID] as const;
    liquid = [kit.target(...size), kit.target(...size)];
    soft = Array.from({ length: 4 }, () => kit.target(...size));
  };

  return {
    canvas: kit.canvas,
    draw(frame: Frame, lettering: Lettering | null, now: number, picture: Cover | null, tints: Record<Effect, number[]>) {
      const { dt, bass, beat, hit, drop, build, shock, colors } = frame;
      resize(kit.keepPace(dt));
      const aspect = kit.canvas.width / kit.canvas.height;
      time += dt;
      if (lettering && lettering !== shape) {
        letters.show(lettering.image);
        cells.set(lettering.cells);
      }
      shape = lettering;
      const shown = lettering ? 1 : 0;
      reveal += ((lettering ? 0 : 1) - reveal) * (1 - Math.exp(-dt * 1.6));
      cover.show(coverImage(picture, colors));

      // Beats fall into the pool like stones; a drop is a big one in the middle.
      if (hit > 0) pending.push([Math.random(), Math.random() < 0.5 ? Math.random() * 0.22 : 1 - Math.random() * 0.22, 0.03, hit * 0.24]);
      if (drop > 0) pending.push([0.5, 0.5, 0.16, drop * 0.9]);

      const [first] = liquid;
      const texel = [1 / first.width, 1 / first.height];
      const text = { letters: letters.texture, cells: cells.texture, now, shown };
      gl.disable(gl.BLEND);
      due = Math.min(due + dt, STEP * MAX_STEPS);
      for (; due >= STEP; due -= STEP) {
        const stones = Array.from({ length: DROPS }, () => pending.shift() ?? quiet).flat();
        flow({ ...text, liquid: liquid[0].texture, texel, drops: stones, aspect, bass, time });
        kit.fill(liquid[1]);
        liquid.reverse();
      }
      const blur = (from: Target, to: number, reach: number) => {
        soften({ image: from.texture, way: [texel[0] * reach, 0] });
        kit.fill(soft[to]);
        soften({ image: soft[to].texture, way: [0, texel[1] * reach] });
        kit.fill(soft[to + 1]);
        return soft[to + 1];
      };
      const firm = blur(liquid[0], 0, 0.55);
      const dome = blur(firm, 2, 2.4);
      shade({
        ...text,
        ...colors,
        liquid: liquid[0].texture,
        firm: firm.texture,
        round_: dome.texture,
        cover: cover.texture,
        texel,
        tints: EFFECTS.flatMap((name) => (name === "none" ? [1, 1, 1] : tints[name])),
        aspect,
        time,
        bass,
        beat,
        shock,
        build,
        reveal,
      });
      kit.fill(image);
      kit.finish(image!, { time, glow: 0.3, exposure: 1.35, speed: shock * 0.05, split: shock * 0.05 });
    },
  };
}
