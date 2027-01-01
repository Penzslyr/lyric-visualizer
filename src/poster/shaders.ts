import { HEAD } from "../gl";
import { PAGE } from "./layout";

/** Strips that a poster is torn into on a drop; an ordinary change uses fewer. */
export const MAX_STRIPS = 8;

/** One letter or word, pressed onto the printing plate. Red: ink, green: second color, blue: not sung yet. */
export const PRESS_VERTEX = `${HEAD}
layout(location = 0) in vec4 box;
layout(location = 1) in vec4 source;
layout(location = 2) in vec4 state;
uniform float width;
out vec2 at;
flat out vec3 plate;
void main() {
  vec2 corner = vec2(gl_VertexID == 1 || gl_VertexID == 2 || gl_VertexID == 4, gl_VertexID == 2 || gl_VertexID == 4 || gl_VertexID == 5);
  float c = cos(state.x), s = sin(state.x);
  vec2 p = (corner * 2.0 - 1.0) * box.zw;
  p = vec2(p.x * c - p.y * s, p.x * s + p.y * c) + box.xy;
  at = source.xy + corner * source.zw;
  at.y = 1.0 - at.y;
  plate = state.yzw;
  gl_Position = vec4(p.x / width * 2.0 - 1.0, 1.0 - p.y / ${PAGE.toFixed(1)} * 2.0, 0.0, 1.0);
}`;
export const PRESS = `${HEAD}
in vec2 at;
flat in vec3 plate;
uniform sampler2D letters;
out vec4 color;
void main() { color = vec4(texture(letters, at).r * plate, 1.0); }`;

const PAPER = `
uniform float width, seed;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float rough(vec2 p) { return noise(p) * 0.5 + noise(p * 2.1 + 7.0) * 0.28 + noise(p * 4.7 + 3.0) * 0.14 + noise(p * 11.0) * 0.08; }
vec2 toUv(vec2 p) { return vec2(p.x / width, 1.0 - p.y / ${PAGE.toFixed(1)}); }
`;

/** Prints one poster: paper, a halftone of the cover, and the letters, each with its own small error. */
export const SHEET = `${HEAD}${PAPER}
in vec2 uv;
uniform sampler2D plate, cover, old;
uniform vec3 paper, spot, ink;
uniform vec4 art;
uniform vec4 corners;
uniform vec2 slip, shadow;
uniform float cell, lines, angle, strength, bass, beat, disc, isDark, hasOld;
out vec4 color;

mat2 turned(float a) { return mat2(cos(a), sin(a), -sin(a), cos(a)); }

/** How much of the cover is there, from 0 to 1, with its contrast pulled up. */
float tone(vec2 p, float detail) {
  vec2 q = turned(art.w) * (p - vec2(width, ${PAGE.toFixed(1)}) * 0.5) / (max(width, ${PAGE.toFixed(1)}) * art.z);
  vec2 at = vec2(q.x, -q.y) + 0.5 + art.xy;
  const vec3 weight = vec3(0.3, 0.59, 0.11);
  float light = dot(textureLod(cover, at, detail).rgb, weight);
  float usual = dot(textureLod(cover, vec2(0.5), 20.0).rgb, weight);
  return clamp(0.5 + (light - usual) * 1.45, 0.0, 1.0);
}

/** Dots or lines that grow with the tone. */
float screen(vec2 p, float size, float way, float inverted, float grow) {
  vec2 g = turned(way) * p / size;
  vec2 middle = transpose(turned(way)) * ((floor(g) + 0.5) * size);
  float soft = max(fwidth(g.y), 0.0001);
  if (lines > 0.5) {
    float t = tone(p, 3.0);
    t = clamp(mix(1.0 - t, t, inverted) * grow, 0.0, 1.0);
    return smoothstep(t * 0.5 + soft, t * 0.5 - soft, abs(fract(g.y) - 0.5)) * step(0.05, t);
  }
  float t = tone(middle, 2.5);
  t = mix(1.0 - t, t, inverted) * grow;
  float radius = sqrt(clamp(t, 0.0, 1.0)) * 0.72;
  return smoothstep(radius + soft, radius - soft, length(fract(g) - 0.5)) * step(0.04, t);
}

/** Distance to the nearest crease, and a random number for the facet. */
vec3 facets(vec2 p) {
  p = p / vec2(430.0, 350.0) + seed;
  vec2 cellAt = floor(p);
  float first = 9.0, second = 9.0, own = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 other = cellAt + vec2(x, y);
    float d = length(other + vec2(hash(other), hash(other + 17.0)) - p);
    if (d < first) { second = first; first = d; own = hash(other + 5.0); }
    else second = min(second, d);
  }
  return vec3((second - first) * 200.0, first, own);
}

float printed(float amount, float roughness) {
  amount += (roughness - 0.5) * 0.22;
  float soft = max(fwidth(amount), 0.03);
  return smoothstep(0.5 - soft, 0.5 + soft, amount);
}

void main() {
  vec2 p = vec2(uv.x * width, (1.0 - uv.y) * ${PAGE.toFixed(1)});
  // Large posters are pasted up from several sheets that never line up exactly.
  vec2 parts = vec2(max(floor(width / 620.0), 1.0), 2.0);
  vec2 part = p / vec2(width, ${PAGE.toFixed(1)}) * parts;
  vec2 which = floor(part);
  vec2 q = p + (vec2(hash(which + seed), hash(which + seed + 9.0)) - 0.5) * 5.0;
  vec2 toSeam = (0.5 - abs(fract(part) - 0.5)) * vec2(width, ${PAGE.toFixed(1)}) / parts;
  bool isInside = p.x > 8.0 && p.x < width - 8.0 && p.y > 8.0 && p.y < ${(PAGE - 8).toFixed(1)};
  float seam = isInside ? min(toSeam.x, toSeam.y) : 99.0;

  float grain = noise(p * 0.9 + seed) * 0.6 + noise(p * vec2(0.05, 0.9) + seed) * 0.4;
  float fiber = rough(p * 0.23 + seed);
  float cloud = rough(p * 0.006 + seed * 3.0);
  vec3 light = paper * (0.95 + 0.07 * grain + 0.05 * cloud);

  // Inside the disc, paper and ink change places.
  vec2 fromMiddle = p - vec2(width, ${PAGE.toFixed(1)}) * 0.5;
  float inDisc = smoothstep(disc + 1.0, disc - 1.0, length(fromMiddle) + (fiber - 0.5) * 3.0);
  float grow = strength * (0.85 + bass * 0.45 + beat * 0.15);
  float dots = screen(q + slip, cell, angle, isDark, grow);
  float fine = disc > 1.0 ? screen(q, cell * 0.62, angle + 0.52, 1.0 - isDark, 0.62 + bass * 0.3) : 0.0;

  // Ink that was rolled on unevenly: worn patches and small holes.
  float worn = smoothstep(0.52, 0.80, cloud + (fiber - 0.5) * 0.5) * smoothstep(0.42, 0.62, grain);
  float hole = smoothstep(0.80, 0.86, noise(p * 0.16 + 31.0) * 0.55 + fiber * 0.55);
  float cover1 = 1.0 - worn * 0.42 - hole * 0.7;
  float cover2 = 1.0 - worn * 0.30 - hole * 0.6;

  float letters = printed(texture(plate, toUv(q)).r, fiber);
  // The second color prints the letters too, a little to the side.
  float under = printed(texture(plate, toUv(q - shadow + slip)).r, fiber);
  float ghost = printed(texture(plate, toUv(q + slip)).g, fiber);
  float second = max(max(dots * (1.0 - inDisc), under), ghost);

  light = mix(light, spot * (0.97 + 0.05 * grain), second * cover2);
  vec3 swapped = mix(ink, paper, fine * 0.94) * (0.96 + 0.06 * grain);
  light = mix(light, swapped, inDisc * (1.0 - hole * 0.5));
  // Words that are still to come are only pressed into the paper.
  float raised = texture(plate, toUv(q - vec2(1.4))).b - texture(plate, toUv(q + vec2(1.4))).b;
  light *= 1.0 + raised * 0.16;
  vec3 over = mix(ink, paper, inDisc);
  light = mix(light, over * (0.97 + 0.06 * grain) + 0.012 * grain, letters * cover1);

  // Crumpled a little before it was pasted: flat facets with creases between them.
  vec3 fold = facets(p + (vec2(noise(p * 0.03), noise(p * 0.03 + 9.0)) - 0.5) * 14.0);
  float sharp = smoothstep(0.35, 0.7, noise(p * 0.004 + seed * 5.0));
  light *= 1.0 + (fold.z - 0.5) * 0.045;
  light *= 1.0 + sharp * (0.13 * smoothstep(2.6, 0.0, fold.x) - 0.11 * smoothstep(3.0, 0.0, abs(fold.x - 4.0)));
  light *= 1.0 - 0.13 * smoothstep(3.5, 0.0, seam) + 0.05 * smoothstep(2.0, 0.0, abs(seam - 4.5));

  // What is left of the poster that hung here before.
  if (hasOld > 0.5) {
    vec4 to = vec4(length(p), length(p - vec2(width, 0.0)), length(p - vec2(0.0, ${PAGE.toFixed(1)})), length(p - vec2(width, ${PAGE.toFixed(1)})));
    float jag = (rough(p * 0.021 + seed * 7.0) - 0.5);
    vec4 gap = to - corners * (1.0 + jag * 0.9) + (rough(p * 0.11) - 0.5) * 16.0;
    float edge = min(min(p.x, width - p.x), min(p.y, ${PAGE.toFixed(1)} - p.y)) - 6.0 - 54.0 * max(rough(p * 0.012 + seed * 2.0) - 0.42, 0.0) - (fiber - 0.5) * 7.0;
    float left = min(min(min(gap.x, gap.y), min(gap.z, gap.w)), edge);
    light *= 1.0 - 0.45 * smoothstep(16.0, 0.0, left);
    vec3 before = texture(old, uv).rgb;
    float rim = 6.0 + 7.0 * noise(p * 0.05);
    vec3 torn = mix(before, vec3(0.93, 0.915, 0.89) * (0.9 + 0.13 * grain), smoothstep(-rim, -rim + 2.0, left));
    light = mix(light, torn, smoothstep(0.7, -0.7, left));
  }
  color = vec4(clamp(light, 0.0, 1.0), 1.0);
}`;

/** The new poster, and the old one on top of it while it is being torn off. */
export const WALL = `${HEAD}${PAPER}
in vec2 uv;
uniform sampler2D sheet, old;
uniform float tear, strips, direction, burst, beat;
out vec4 color;

/** Edges between the strips are ragged, in the same way for both neighbours. */
float edgeAt(float number, float along) {
  if (number < 0.5) return -9999.0;
  if (number > strips - 0.5) return 9999.0;
  float share = number / strips + (hash(vec2(number, seed)) - 0.5) * 0.45 / strips;
  return (share - 0.5) * (width * abs(cos(direction)) + ${PAGE.toFixed(1)} * abs(sin(direction)))
    + (rough(vec2(along * 0.008, number * 9.0 + seed)) - 0.5) * 210.0 + (rough(vec2(along * 0.07, number + seed)) - 0.5) * 26.0;
}

/** Color of a strip at a place, or alpha 0 if it is not there. Alpha 0.5 is its torn edge. */
vec4 strip(float number, vec2 p, float go) {
  vec2 middle = vec2(width, ${PAGE.toFixed(1)}) * 0.5;
  vec2 across = vec2(cos(direction), sin(direction)), along = vec2(-across.y, across.x);
  if (along.y < 0.0) along = -along;
  float place = ((number + 0.5) / strips - 0.5) * 2.0;
  float luck = hash(vec2(number * 3.0, seed + 1.0));
  // Pulled down off the wall, or thrown to all sides by a drop.
  vec2 away = along * go * 1700.0 + across * place * go * 260.0;
  away = mix(away, (across * place * 1.25 + along * (luck - 0.5) * 1.6) * go * 2100.0, burst);
  float turn = go * (luck - 0.5) * 1.5 + go * place * 0.35;
  vec2 pivot = middle + across * place * width * 0.4 - along * 500.0 * (1.0 - burst);
  vec2 d = p - pivot - away;
  vec2 q = vec2(d.x * cos(turn) + d.y * sin(turn), -d.x * sin(turn) + d.y * cos(turn)) + pivot;
  if (q.x < 0.0 || q.y < 0.0 || q.x > width || q.y > ${PAGE.toFixed(1)}) return vec4(0.0);
  float s = dot(q - middle, across), t = dot(q - middle, along);
  float inside = min(s - edgeAt(number, t), edgeAt(number + 1.0, t) - s);
  if (inside < 0.0) return vec4(0.0);
  float rim = 7.0 + 14.0 * noise(vec2(t * 0.03, number));
  if (inside < rim && go > 0.0) return vec4(vec3(0.94, 0.925, 0.9) * (0.88 + 0.14 * noise(q * 0.6)), 1.0);
  // The paper bends as it comes off, so light runs over it.
  float bend = sin(t * 0.007 + go * 9.0 + number) * min(go * 6.0, 1.0);
  return vec4(texture(old, toUv(q)).rgb * (1.0 + bend * 0.13), 1.0);
}

void main() {
  vec2 p = vec2(uv.x * width, (1.0 - uv.y) * ${PAGE.toFixed(1)});
  vec3 light = texture(sheet, uv).rgb;
  if (tear < 1.0) {
    for (float i = 0.0; i < strips; i += 1.0) {
      float order = burst > 0.5 ? hash(vec2(i, seed + 4.0)) * 0.15 : i / strips * 0.38;
      float t = clamp((tear - order) / (1.0 - 0.38), 0.0, 1.0);
      if (t >= 1.0) continue;
      float go = burst > 0.5 ? t * (0.35 + 0.65 * t) : t * t * t + 0.012 * smoothstep(0.0, 0.1, t);
      float lift = 10.0 + go * 70.0;
      light *= 1.0 - 0.4 * strip(i, p - vec2(-0.5, 0.9) * lift, go).a * (1.0 - go);
      vec4 piece = strip(i, p, go);
      light = mix(light, piece.rgb, piece.a);
    }
  }
  vec2 view = uv - 0.5;
  light *= 1.0 - 0.32 * dot(view, view);
  color = vec4(light, 1.0);
}`;
