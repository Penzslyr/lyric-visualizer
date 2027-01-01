import type { Cover } from "./art";
import { css } from "./color";
import type { Frame } from "./frame";

export type Values = Record<string, number | readonly number[] | Float32Array | WebGLTexture>;
export interface Target {
  texture: WebGLTexture;
  frame: WebGLFramebuffer;
  width: number;
  height: number;
}

export const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
`;

/** One triangle that covers the screen. */
export const SCREEN = `${HEAD}
out vec2 uv;
void main() {
  uv = vec2(gl_VertexID == 1 ? 2.0 : 0.0, gl_VertexID == 2 ? 2.0 : 0.0);
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}`;

/** Nine soft samples, used both to shrink and to grow the image for the glow. */
const BLUR = `${HEAD}
in vec2 uv;
uniform sampler2D image;
uniform vec2 texel;
uniform float strength;
out vec4 color;
void main() {
  vec3 sum = texture(image, uv).rgb * 4.0;
  for (int i = 0; i < 4; i++) {
    vec2 side = i == 0 ? vec2(1, 0) : i == 1 ? vec2(-1, 0) : i == 2 ? vec2(0, 1) : vec2(0, -1);
    vec2 corner = i == 0 ? vec2(1, 1) : i == 1 ? vec2(-1, 1) : i == 2 ? vec2(1, -1) : vec2(-1, -1);
    sum += texture(image, uv + side * texel).rgb * 2.0 + texture(image, uv + corner * texel).rgb;
  }
  color = vec4(sum / 16.0 * strength, 1.0);
}`;

/** The last step of a scene: speed blur from the middle, split colors, glow and grain. */
const FINISH = `${HEAD}
in vec2 uv;
uniform sampler2D image, glow;
uniform float glowStrength, speed, split, time, exposure;
uniform vec2 middle;
out vec4 color;
float noise(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 out_ = uv - middle;
  vec3 light = vec3(0.0);
  if (speed + split < 0.002) light = texture(image, uv).rgb;
  else {
    float start = noise(gl_FragCoord.xy + fract(time) * 9.0);
    vec3 total = vec3(0.0);
    for (int i = 0; i < 14; i++) {
      float t = (float(i) + start) / 14.0;
      vec2 at = uv - out_ * (t * speed + (t - 0.5) * split);
      // Red, green and blue each take a different part of the way.
      vec3 weight = max(vec3(0.0), 1.0 - abs(vec3(t) - vec3(0.15, 0.5, 0.85)) * 2.6 * step(0.002, split));
      light += texture(image, at).rgb * weight;
      total += weight;
    }
    light /= total;
  }
  light += texture(glow, uv).rgb * glowStrength;
  light = 1.0 - exp(-max(light, 0.0) * exposure);
  light = pow(light, vec3(0.4545));
  light += (noise(gl_FragCoord.xy + fract(time) * 61.0) - 0.5) * 0.02;
  color = vec4(light, 1.0);
}`;

const GLOW_LEVELS = 5;
/** Below this many frames per second, a scene gives up some quality. */
const LOW_FPS = 48;
const LOWEST_QUALITY = 0.4;

/** A canvas with the pieces that all graphics-card scenes need. Returns null if it can't do them. */
export function createKit(name: string) {
  const canvas = document.createElement("canvas");
  canvas.className = "fill";
  canvas.setAttribute("aria-hidden", "true");
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "high-performance" });
  if (!gl?.getExtension("EXT_color_buffer_float")) return null;
  gl.getExtension("OES_texture_float_linear");
  const empty = gl.createVertexArray();

  /** Compiles a program and returns a function that selects it and sets its values. */
  const program = (vertex: string, fragment: string, captured?: string[]) => {
    const result = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) console.error(`${name} shader:`, gl.getShaderInfoLog(shader));
      gl.attachShader(result, shader);
    }
    if (captured) gl.transformFeedbackVaryings(result, captured, gl.INTERLEAVED_ATTRIBS);
    gl.linkProgram(result);
    if (!gl.getProgramParameter(result, gl.LINK_STATUS)) console.error(`${name} program:`, gl.getProgramInfoLog(result));
    const uniforms = new Map<string, { at: WebGLUniformLocation; type: number; unit: number }>();
    let units = 0;
    const count = gl.getProgramParameter(result, gl.ACTIVE_UNIFORMS) ?? 0;
    for (let i = 0; i < count; i++) {
      const { name: full, type } = gl.getActiveUniform(result, i)!;
      const unit = type === gl.SAMPLER_2D ? units++ : 0;
      uniforms.set(full.replace("[0]", ""), { at: gl.getUniformLocation(result, full)!, type, unit });
    }
    return (values: Values) => {
      gl.useProgram(result);
      for (const [key, value] of Object.entries(values)) {
        const uniform = uniforms.get(key);
        if (!uniform) continue;
        const { at, type, unit } = uniform;
        if (type === gl.SAMPLER_2D) {
          gl.activeTexture(gl.TEXTURE0 + unit);
          gl.bindTexture(gl.TEXTURE_2D, value as WebGLTexture);
          gl.uniform1i(at, unit);
        } else if (type === gl.FLOAT) {
          if (typeof value === "number") gl.uniform1f(at, value);
          else gl.uniform1fv(at, value as Float32Array);
        } else if (type === gl.FLOAT_VEC2) gl.uniform2fv(at, value as number[]);
        else if (type === gl.FLOAT_VEC3) gl.uniform3fv(at, value as number[]);
        else gl.uniform4fv(at, value as number[]);
      }
    };
  };

  const setSampling = (filter: number, wrap: number, shrink = filter) => {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, shrink);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  };

  /** An image to draw into. */
  const target = (width: number, height: number, wrap: number = gl.CLAMP_TO_EDGE): Target => {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, width, height);
    setSampling(gl.LINEAR, wrap);
    const frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { texture, frame, width, height };
  };
  const drop = (targets: Target[]) => {
    for (const { texture, frame } of targets) {
      gl.deleteTexture(texture);
      gl.deleteFramebuffer(frame);
    }
  };

  /** Runs the selected program for every pixel of the target, or of the screen. */
  const fill = (to: Target | null) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, to?.frame ?? null);
    gl.viewport(0, 0, to?.width ?? canvas.width, to?.height ?? canvas.height);
    gl.bindVertexArray(empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  /** A picture that gets a new content now and then. */
  const picture = (wrap: number = gl.CLAMP_TO_EDGE) => {
    let texture = gl.createTexture();
    let shown: unknown = null;
    return {
      get texture() {
        return texture;
      },
      show(image: HTMLCanvasElement) {
        if (shown === image) return;
        shown = image;
        gl.deleteTexture(texture);
        texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.generateMipmap(gl.TEXTURE_2D);
        setSampling(gl.LINEAR, wrap, gl.LINEAR_MIPMAP_LINEAR);
      },
    };
  };

  /** A grid of numbers. The first row is at the bottom. */
  const numbers = (width: number, height: number, channels: 1 | 2 | 4) => {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    const inside = { 1: gl.R32F, 2: gl.RG32F, 4: gl.RGBA32F }[channels];
    const format = { 1: gl.RED, 2: gl.RG, 4: gl.RGBA }[channels];
    gl.texStorage2D(gl.TEXTURE_2D, 1, inside, width, height);
    setSampling(gl.NEAREST, gl.CLAMP_TO_EDGE);
    return {
      texture,
      set(data: Float32Array) {
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, format, gl.FLOAT, data);
      },
    };
  };

  const blur = program(SCREEN, BLUR);
  const finishing = program(SCREEN, FINISH);
  let glows: Target[] = [];
  /** A soft copy of the image for things that shine. */
  const glow = ({ texture, width, height }: Target) => {
    if (glows[0]?.width !== width >> 1 || glows[0].height !== height >> 1) {
      drop(glows);
      glows = Array.from({ length: GLOW_LEVELS }, (_, i) => target(Math.max(width >> (i + 1), 2), Math.max(height >> (i + 1), 2)));
    }
    gl.disable(gl.BLEND);
    let source = { texture, width, height };
    for (const next of glows) {
      blur({ image: source.texture, texel: [1 / source.width, 1 / source.height], strength: 1 });
      fill(next);
      source = next;
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = glows.length - 1; i > 0; i--) {
      blur({ image: glows[i].texture, texel: [1 / glows[i].width, 1 / glows[i].height], strength: 0.75 });
      fill(glows[i - 1]);
    }
    gl.disable(gl.BLEND);
    return glows[0].texture;
  };

  const pace = { frames: 0, seconds: 0, quality: 1 };
  return {
    canvas,
    gl,
    program,
    target,
    drop,
    fill,
    picture,
    numbers,
    glow,
    /** Puts the finished image on the screen. */
    finish(image: Target, options: { time: number; glow?: number; speed?: number; split?: number; exposure?: number; middle?: number[] }) {
      const { time, glow: strength = 0.5, speed = 0, split = 0, exposure = 1.25, middle = [0.5, 0.5] } = options;
      const soft = glow(image);
      finishing({ image: image.texture, glow: soft, glowStrength: strength, speed, split, time, exposure, middle });
      fill(null);
    },
    /** From 1 down to `LOWEST_QUALITY` on a computer that can't keep up. */
    keepPace(dt: number) {
      // dt is capped, so a long pause such as a hidden window does not count as slow.
      if (dt < 0.1) {
        pace.frames++;
        pace.seconds += dt;
      }
      if (pace.seconds > 1.5) {
        if (pace.frames / pace.seconds < LOW_FPS) pace.quality = Math.max(pace.quality * 0.75, LOWEST_QUALITY);
        pace.frames = pace.seconds = 0;
      }
      return pace.quality;
    },
    /** Matches the canvas to its size on screen. Returns true if that changed it. */
    resize(quality = 1) {
      const ratio = Math.min(devicePixelRatio, 1.5) * quality;
      const width = Math.max(Math.round(canvas.clientWidth * ratio), 32);
      const height = Math.max(Math.round(canvas.clientHeight * ratio), 32);
      if (canvas.width === width && canvas.height === height) return false;
      [canvas.width, canvas.height] = [width, height];
      return true;
    },
  };
}
export type Kit = NonNullable<ReturnType<typeof createKit>>;

/** The cover, or a made-up one in the song's colors. */
let made: { canvas: HTMLCanvasElement; key: string } | null = null;
export function coverImage(cover: Cover | null, colors: Frame["colors"]) {
  if (cover) return cover.image;
  const key = [colors.a, colors.b, colors.c].map((color) => css(color.map((v) => Math.round(v * 8) / 8))).join();
  if (made?.key === key) return made.canvas;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const context = canvas.getContext("2d")!;
  context.fillStyle = css(colors.a);
  context.fillRect(0, 0, 256, 256);
  for (const [color, x, y] of [[colors.b, 190, 70], [colors.c, 70, 200]] as const) {
    const gradient = context.createRadialGradient(x, y, 0, x, y, 170);
    gradient.addColorStop(0, css(color));
    gradient.addColorStop(1, css(color, 0));
    context.fillStyle = gradient;
    context.fillRect(0, 0, 256, 256);
  }
  made = { canvas, key };
  return canvas;
}
