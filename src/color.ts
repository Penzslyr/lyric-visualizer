/** Colors as [lightness 0-1, chroma 0-0.4, hue in degrees] in OKLCH, where equal steps look equal. */
export type Lch = [number, number, number];
export type Rgb = [number, number, number];

export interface Palette {
  /** Very dark background tone. */
  deep: Lch;
  a: Lch;
  b: Lch;
  c: Lch;
}

const CLUSTERS = 6;
const ROUNDS = 8;
const GRAY = 0.035;
const MIN_HUE_GAP = 35;

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toGamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

function toLab([r8, g8, b8]: Rgb): Rgb {
  const [r, g, b] = [toLinear(r8 / 255), toLinear(g8 / 255), toLinear(b8 / 255)];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

const labToLch = ([l, a, b]: Rgb): Lch => [
  l,
  Math.hypot(a, b),
  ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360,
];

export const rgbToLch = (rgb: Rgb) => labToLch(toLab(rgb));

/** Components from 0 to 1. */
export function lchToRgb([l, chroma, hue]: Lch): Rgb {
  const angle = (hue * Math.PI) / 180;
  const [a, b] = [chroma * Math.cos(angle), chroma * Math.sin(angle)];
  const l3 = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m3 = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s3 = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const channel = (v: number) => Math.min(Math.max(toGamma(Math.max(v, 0)), 0), 1);
  return [
    channel(4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3),
    channel(-1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3),
    channel(-0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3),
  ];
}

export const css = (rgb: readonly number[], alpha = 1) =>
  `rgb(${rgb.map((v) => Math.round(v * 255)).join(" ")} / ${alpha})`;

export const hexToRgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Rgb;

/** Colors for a song without a cover; the same song always gets the same ones. */
export function paletteFromText(text: string): Palette {
  let hash = 7;
  for (const letter of text) hash = (hash * 31 + letter.codePointAt(0)!) >>> 0;
  const hue = hash % 360;
  return {
    deep: [0.15, 0.04, hue],
    a: [0.75, 0.15, hue],
    b: [0.72, 0.15, (hue + 50) % 360],
    c: [0.7, 0.14, (hue + 310) % 360],
  };
}

/** Picks a dark background and three clear accents from RGBA pixels. */
export function paletteFromPixels(pixels: Uint8ClampedArray): Palette {
  const points: Rgb[] = [];
  for (let i = 0; i < pixels.length; i += 4) {
    points.push(toLab([pixels[i], pixels[i + 1], pixels[i + 2]]));
  }
  const groups = cluster(points);
  const main = groups.reduce((best, group) => (group.share > best.share ? group : best));
  const vivid = groups
    .map(({ color, share }) => ({ color, score: color[1] * Math.sqrt(share) }))
    .sort((x, y) => y.score - x.score)
    .map(({ color }) => color);

  const [first] = vivid;
  if (first[1] < GRAY) {
    // A black and white cover should stay that way.
    const hue = first[2];
    return {
      deep: [0.13, 0.005, hue],
      a: [0.9, 0.008, hue],
      b: [0.72, 0.01, hue],
      c: [0.58, 0.012, hue],
    };
  }
  const accents = [accent(first)];
  for (const color of vivid.slice(1)) {
    const isNew = accents.every((other) => hueGap(other[2], color[2]) >= MIN_HUE_GAP);
    if (isNew && color[1] >= GRAY && accents.length < 3) accents.push(accent(color));
  }
  const [a] = accents;
  const b = accents[1] ?? ([a[0] - 0.06, a[1], (a[2] + 42) % 360] as Lch);
  const c = accents[2] ?? ([a[0] - 0.1, a[1], (a[2] + 318) % 360] as Lch);
  const hue = main.color[1] >= GRAY / 2 ? main.color[2] : a[2];
  return { deep: [0.15, Math.min(Math.max(main.color[1], 0.02), 0.05), hue], a, b, c };
}

const accent = ([l, chroma, hue]: Lch): Lch => [
  Math.min(Math.max(l, 0.68), 0.84),
  Math.min(Math.max(chroma, 0.1), 0.2),
  hue,
];

const hueGap = (x: number, y: number) => Math.abs(((x - y + 540) % 360) - 180);

/** k-means with starting points spread far apart, so small bright areas are not lost. */
function cluster(points: Rgb[]): { color: Lch; share: number }[] {
  const distance = (p: Rgb, q: Rgb) =>
    (p[0] - q[0]) ** 2 + 4 * (p[1] - q[1]) ** 2 + 4 * (p[2] - q[2]) ** 2;
  let centers: Rgb[] = [points[0]];
  while (centers.length < CLUSTERS) {
    let farthest = points[0];
    let best = -1;
    for (const point of points) {
      const nearest = Math.min(...centers.map((center) => distance(point, center)));
      if (nearest > best) [best, farthest] = [nearest, point];
    }
    centers.push(farthest);
  }
  let counts: number[] = [];
  for (let round = 0; round < ROUNDS; round++) {
    const sums = centers.map(() => [0, 0, 0]);
    counts = centers.map(() => 0);
    for (const point of points) {
      let nearest = 0;
      centers.forEach((center, i) => {
        if (distance(point, center) < distance(point, centers[nearest])) nearest = i;
      });
      counts[nearest]++;
      point.forEach((value, axis) => (sums[nearest][axis] += value));
    }
    centers = centers.map((center, i) =>
      counts[i] ? (sums[i].map((sum) => sum / counts[i]) as Rgb) : center,
    );
  }
  return centers.map((center, i) => ({ color: labToLch(center), share: counts[i] / points.length }));
}
