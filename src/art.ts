import { type Palette, paletteFromPixels } from "./color";
import type { Art } from "./ipc";

const SIZE = 640;
const SAMPLE = 32;
/** Rows darker than this at the top and bottom of a video thumbnail are bars, not picture. */
const BAR_LEVEL = 24;

export interface Cover {
  image: HTMLCanvasElement;
  url: string;
  palette: Palette;
}

export async function loadCover({ url, app }: Art): Promise<Cover> {
  const picture = new Image();
  picture.src = url;
  await picture.decode();
  const { width, height } = picture;

  let [x, y, size] = [0, 0, 0];
  if (/spotify/i.test(app) && width === 300 && height === 300) {
    // Spotify puts the cover on a 300 px card with its logo below.
    [x, y, size] = [33, 0, 234];
  } else {
    const bar = width > height ? blackBar(picture) : 0;
    size = Math.min(width, height - bar * 2);
    [x, y] = [(width - size) / 2, (height - size) / 2];
  }

  const image = canvas(Math.min(SIZE, Math.max(size, 1)));
  image.getContext("2d")!.drawImage(picture, x, y, size, size, 0, 0, image.width, image.height);
  const sample = canvas(SAMPLE);
  const context = sample.getContext("2d", { willReadFrequently: true })!;
  context.drawImage(image, 0, 0, SAMPLE, SAMPLE);
  const palette = paletteFromPixels(context.getImageData(0, 0, SAMPLE, SAMPLE).data);
  return { image, url: image.toDataURL("image/jpeg", 0.9), palette };
}

function canvas(size: number) {
  const element = document.createElement("canvas");
  element.width = element.height = size;
  return element;
}

/** Height of the black bar at the top, counted only if there is a matching one at the bottom. */
function blackBar(picture: HTMLImageElement) {
  const { width, height } = picture;
  const element = document.createElement("canvas");
  [element.width, element.height] = [16, height];
  const context = element.getContext("2d", { willReadFrequently: true })!;
  context.drawImage(picture, 0, 0, width, height, 0, 0, 16, height);
  const { data } = context.getImageData(0, 0, 16, height);
  const isBlack = (row: number) =>
    data.subarray(row * 64, row * 64 + 64).every((v, i) => i % 4 === 3 || v < BAR_LEVEL);
  let bar = 0;
  while (bar < height / 4 && isBlack(bar) && isBlack(height - 1 - bar)) bar++;
  return bar;
}
