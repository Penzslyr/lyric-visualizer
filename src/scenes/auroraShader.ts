/** One triangle that covers the screen. */
export const VERTEX = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

/** Curtains of light: noise that is pushed around by more noise. */
export const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 size;
uniform float time, bass, beat;
uniform vec3 deep, a, b, c;
out vec4 color;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
             mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

float fbm(vec2 p) {
  float sum = 0.0, weight = 0.5;
  for (int i = 0; i < 4; i++) {
    sum += weight * noise(p);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p;
    weight *= 0.5;
  }
  return sum;
}

void main() {
  vec2 uv = gl_FragCoord.xy / size;
  vec2 p = (gl_FragCoord.xy - 0.5 * size) / size.y;

  vec2 q = vec2(fbm(p * 1.1 + time * 0.09), fbm(p * 1.1 + vec2(5.2, 1.3) - time * 0.07));
  vec2 warped = vec2(p.x * 1.5, p.y * 0.45) + 1.9 * q;
  vec2 r = vec2(fbm(warped + vec2(1.7, 9.2) + time * 0.10),
                fbm(warped + vec2(8.3, 2.8) - time * 0.08));
  float curtain = fbm(vec2(p.x * 2.4, p.y * 0.35) + 2.6 * r);

  float light = smoothstep(0.26, 0.70, curtain);
  vec3 tint = mix(a, b, smoothstep(0.35, 0.65, q.x));
  tint = mix(tint, c, smoothstep(0.45, 0.72, r.y));

  // Brighter towards the right and the top, so the words on the left stay easy to read.
  float place = mix(0.42, 1.0, smoothstep(0.05, 0.8, uv.x)) * mix(0.6, 1.0, uv.y);
  float power = (0.6 + bass * 0.5 + beat * 0.12) * place;
  vec3 rich = mix(tint, tint * tint, 0.6);
  vec3 result = mix(deep * 0.8, deep + tint * 0.10, uv.x * 0.6) + rich * light * power;
  result += tint * pow(light, 3.0) * 0.4 * power;

  // Hold back the brightest spots; white words may be in front of them.
  result /= 1.0 + 0.9 * dot(result, vec3(0.3, 0.6, 0.1));

  // Fine grain hides the steps in dark gradients.
  result += (hash(gl_FragCoord.xy + fract(time)) - 0.5) * 0.022;
  color = vec4(result, 1.0);
}`;
