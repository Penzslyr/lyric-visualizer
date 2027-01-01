import { HEAD } from "../gl";
import { EFFECTS } from "../meaning";
import { SIDE } from "./shape";

const EFFECT_NUMBERS = EFFECTS.map((name, i) => `#define ${name.toUpperCase()} ${i}`).join("\n");

/** Shared by the movement and the drawing, so that both agree on what a particle is doing. */
const PARTICLE = `
${EFFECT_NUMBERS}
uniform sampler2D points, details;
uniform float now, time, bass, beat;

vec4 hash(int n) {
  uvec4 v = uvec4(n) * uvec4(1597334673u, 3812015801u, 2798796415u, 1979697957u) + uvec4(7u, 77u, 777u, 7777u);
  v ^= v >> 15; v *= 2246822519u; v ^= v >> 13; v *= 3266489917u; v ^= v >> 16;
  return vec4(v) / 4294967295.0;
}

ivec2 slot() {
  int n = gl_VertexID % ${SIDE * SIDE};
  return ivec2(n % ${SIDE}, n / ${SIDE});
}

/** Particles that leave the word again and again, such as flames and drops. */
bool streams(int effect) {
  return effect == FIRE || effect == RAIN || effect == HEART || effect == COLD || effect == LIGHT;
}
float rate(int effect) { return effect == LIGHT ? 1.3 : effect == COLD ? 0.35 : effect == HEART ? 0.6 : 0.85; }
`;

/** Moves every particle towards its place in the word, or lets it act out the word's meaning. */
export const MOVE = `${HEAD}${PARTICLE}
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 velocity;
uniform float dt, hit, burst, aspect;
out vec3 newPosition;
out vec3 newVelocity;

/** A flow that turns in on itself, so particles never bunch up. */
vec3 flow(vec3 p, float t) {
  return 0.5 * vec3(sin(p.y * 3.1 + t) + cos(p.z * 2.7 - t * 0.7),
                    sin(p.z * 2.9 + t * 1.1) + cos(p.x * 3.3 + t * 0.6),
                    sin(p.x * 2.3 - t * 0.8) + cos(p.y * 2.1 + t));
}

void main() {
  vec4 h = hash(gl_VertexID);
  vec4 point = texelFetch(points, slot(), 0);
  vec4 detail = texelFetch(details, slot(), 0);
  int effect = int(point.w + 0.5);
  float age = now - point.z;
  float sung = smoothstep(-0.05, 0.2, age);
  vec3 p = position, v = velocity;
  vec3 wind = flow(p * 1.5, time * 0.5) + 0.5 * flow(p * 4.0 + 3.0, time * 0.9);

  // One in forty never joins a word and drifts around the scene.
  if (h.x > 0.975) {
    vec3 home = (hash(gl_VertexID + 991).xyz - 0.5) * vec3(aspect * 2.6, 2.4, 1.6);
    v += (wind * (0.25 + bass * 0.6) + (home - p) * 0.35 - v * 0.9) * dt;
    v += normalize(p + 0.001) * hit * 0.22;
    newPosition = p + v * dt;
    newVelocity = v;
    return;
  }

  vec3 goal = vec3(point.xy, (h.z - 0.5) * 0.06);
  float stiffness = mix(22.0, 130.0, sung);
  float drag = 2.0 * sqrt(stiffness) * 0.75;
  vec2 fromCenter = detail.w > 0.5 ? point.xy : point.xy - detail.xy;

  // Before it is sung, a word is a loose cloud in roughly the right place.
  goal += (1.0 - sung) * (wind * 0.045 + (h.yzx - 0.5) * vec3(0.04, 0.04, 0.4));

  if (effect != NONE && age > 0.0) {
    if (streams(effect) && h.w > 0.45) {
      float speed = rate(effect);
      float phase = fract(age * speed + h.y);
      if (phase < dt * speed * 1.5) {
        p = goal;
        v = vec3(0.0);
      }
      if (effect == FIRE) goal += vec3(wind.x * 0.16 * phase, phase * (0.16 + 0.42 * h.z), wind.z * 0.1);
      if (effect == RAIN) goal += vec3(0.0, -phase * phase * (0.5 + 1.1 * h.z), 0.0);
      if (effect == COLD) goal += vec3(wind.x * 0.2 * phase, -phase * (0.2 + 0.7 * h.z), wind.z * 0.3 * phase);
      if (effect == HEART) goal += vec3(sin(age * 3.0 + h.x * 40.0) * 0.05, phase * 0.6, wind.z * 0.2) * phase;
      if (effect == LIGHT) {
        float angle = (floor(h.x * 28.0) + 0.5) / 28.0 * 6.2832 * 1.0905 + time * 0.12;
        goal = mix(goal, vec3(detail.xy + vec2(cos(angle), sin(angle)) * (0.15 + phase * 1.2), 0.1), phase);
      }
      stiffness = 60.0;
    }
    float late = max(age - 0.4, 0.0);
    if (effect == FALL) {
      goal.y = max(goal.y - late * late * (2.2 + h.y), -0.9 + h.z * 0.07);
      goal.x += late * (h.x - 0.45) * 0.12;
    }
    if (effect == FLY) goal += vec3(wind.x * 0.3, 0.35 + late * (0.4 + h.y), wind.z * 0.4) * late;
    if (effect == WIND) goal += vec3(0.5 + 1.6 * h.y, wind.y * 0.5, wind.z * 0.5) * late * late * 1.5;
    if (effect == HEART) {
      float pulse = exp(-fract(age * 1.6) * 6.0) + 0.6 * exp(-fract(age * 1.6 - 0.22) * 7.0);
      goal.xy += fromCenter * pulse * 0.16;
    }
    if (effect == BREAK) {
      vec4 shard = hash(int(floor(point.x * 9.0 + point.y * 4.0) * 57.0 + floor(point.y * 11.0 - point.x * 3.0)) + 4000);
      float open = min(max(age - 0.4, 0.0) * 1.8, 0.6 + late * 0.12);
      goal += vec3((shard.xy - 0.5) * vec2(0.55, 0.4), (shard.z - 0.5) * 1.1) * open;
    }
    if (effect == DANCE) goal.xy += vec2(cos(age * 7.0), sin(age * 14.0 + point.x * 6.0)) * vec2(0.03, 0.055);
    if (effect == DREAM) goal += vec3(sin(age * 1.3 + point.y * 5.0), sin(age * 1.7 + point.x * 3.0), 0.6 * sin(age + h.x * 6.0)) * 0.07 * min(age, 1.0);
  }

  v += ((goal - p) * stiffness - v * drag + wind * mix(0.8, 0.15, sung)) * dt;
  // Beats push outward, and a new line starts with a blast that the spring pulls back in.
  vec3 away = normalize(vec3(p.xy, (h.z - 0.5) * 1.5) + 0.001);
  v += away * hit * (0.12 + h.w * h.w * 0.9);
  v += (away * 0.7 + (h.xyz - 0.5) * 2.0) * burst * (0.5 + 2.2 * h.w);
  newPosition = p + v * dt;
  newVelocity = v;
}`;

export const DRAW = `${HEAD}${PARTICLE}
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 velocity;
uniform float aspect, pixel, gain;
uniform vec3 a, b, c;
out vec3 light;

void main() {
  vec4 h = hash(gl_VertexID);
  vec4 point = texelFetch(points, slot(), 0);
  vec4 detail = texelFetch(details, slot(), 0);
  int effect = int(point.w + 0.5);
  float age = now - point.z;
  float sung = smoothstep(-0.05, 0.12, age);

  // The camera sways a little, which shows the depth.
  float yaw = sin(time * 0.31) * 0.16, pitch = sin(time * 0.23) * 0.07;
  vec3 p = position;
  p.xz = mat2(cos(yaw), -sin(yaw), sin(yaw), cos(yaw)) * p.xz;
  p.yz = mat2(cos(pitch), -sin(pitch), sin(pitch), cos(pitch)) * p.yz;
  float depth = 2.8 / max(2.8 - p.z, 0.4) * (1.0 + beat * 0.015);
  gl_Position = vec4(p.x * depth / aspect, p.y * depth, 0.0, 1.0);

  vec3 tint = mix(a, b, smoothstep(-0.8, 0.8, point.x / aspect + 0.4 * sin(time * 0.2 + point.y * 2.0)));
  tint = mix(tint * tint, vec3(1.0), 0.12);
  float bright = mix(0.13, 1.0, sung) * (1.0 + 2.2 * exp(-abs(age) * 7.0) * step(0.0, age));
  float size = 1.0;

  if (h.x > 0.975) {
    tint = mix(c, a, h.y);
    bright = (0.5 + bass) * (0.2 + h.z * h.z * 1.6);
    size = 0.7 + h.w * h.w * 2.0;
  } else if (detail.w > 0.5) {
    tint = detail.rgb;
    bright = 0.95;
  } else if (effect != NONE && age > 0.0) {
    bool flying = streams(effect) && h.w > 0.45;
    float phase = flying ? fract(age * rate(effect) + h.y) : 0.0;
    float on = min(age * 4.0, 1.0);
    vec3 own = tint;
    if (effect == FIRE) own = mix(vec3(1.0, 0.72, 0.25), vec3(1.0, 0.16, 0.03), flying ? phase : 0.35 + 0.35 * sin(age * 19.0 + point.x * 14.0));
    if (effect == RAIN) own = vec3(0.32, 0.62, 1.0);
    if (effect == HEART) own = vec3(1.0, 0.2, 0.38);
    if (effect == COLD) own = vec3(0.45, 0.78, 1.0);
    if (effect == LIGHT) own = vec3(1.0, 0.87, 0.5) * 1.5;
    if (effect == NIGHT) own = vec3(0.42, 0.34, 1.0) * (0.35 + 1.5 * pow(0.5 + 0.5 * sin(time * 3.0 + h.x * 90.0), 8.0));
    if (effect == DREAM) own = mix(vec3(0.75, 0.62, 1.0), vec3(1.0, 0.75, 0.9), h.y);
    tint = mix(tint, own, on);
    if (flying) bright *= (1.0 - phase) * 1.5;
    if (effect == WIND || effect == FLY) bright *= mix(1.0, 0.45, smoothstep(0.5, 2.5, age));
    if (effect == LIGHT || effect == FIRE) bright *= 1.25;
  }
  light = tint * bright * gain;
  gl_PointSize = pixel * size * depth;
}`;

export const DOT = `${HEAD}
in vec3 light;
out vec4 color;
void main() {
  float distance = length(gl_PointCoord - 0.5) * 2.0;
  color = vec4(light * smoothstep(1.0, 0.3, distance), 1.0);
}`;

export const COPY = `${HEAD}
in vec2 uv;
uniform sampler2D image;
uniform float strength;
out vec4 color;
void main() { color = texture(image, uv) * strength; }`;

export const FINISH = `${HEAD}
in vec2 uv;
uniform sampler2D image, glow;
uniform vec3 deep, a, c;
uniform float bass, time, aspect;
out vec4 color;
void main() {
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);
  vec3 back = deep * deep * (0.9 - 0.6 * dot(p, p));
  back += a * a * 0.05 * (0.5 + bass) * exp(-3.5 * dot(p + vec2(0.35, -0.1), p + vec2(0.35, -0.1)));
  back += c * c * 0.05 * (0.5 + bass) * exp(-3.5 * dot(p - vec2(0.45, 0.2), p - vec2(0.45, 0.2)));
  vec3 light = max(back, 0.0) + texture(image, uv).rgb + texture(glow, uv).rgb * 0.55;
  light = 1.0 - exp(-light * 1.25);
  light = pow(light, vec3(0.4545));
  light += (fract(sin(dot(gl_FragCoord.xy + fract(time) * 61.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.02;
  color = vec4(light, 1.0);
}`;
