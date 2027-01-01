import type { Cover } from "../art";
import type { Frame } from "../frame";
import { SCREEN, type Target, coverImage, createKit } from "../gl";
import { PAGE } from "./layout";
import { MAX_STRIPS, PRESS, PRESS_VERTEX, SHEET, WALL } from "./shaders";
import { FLOATS, type Pressed, type Sheet } from "./sheet";

const TEAR_SECONDS = 0.62;
const BURST_SECONDS = 0.95;

/** What changes on a poster from frame to frame. */
export interface Print {
  /** Letters for the plate, as made by `press`. */
  letters: Pressed;
  colors: { paper: number[]; spot: number[]; ink: number[]; isDark: boolean };
  /** Radius of the disc in which paper and ink are swapped. */
  disc: number;
  isStill: boolean;
}

/** Prints posters and pastes each one over the last, which is torn off first. */
export function createPress() {
  const kit = createKit("poster");
  if (!kit) return null;
  const { gl } = kit;
  const press = kit.program(PRESS_VERTEX, PRESS);
  const print = kit.program(SCREEN, SHEET);
  const wall = kit.program(SCREEN, WALL);
  const cover = kit.picture(gl.MIRRORED_REPEAT);
  const letters = kit.picture();

  const buffer = gl.createBuffer();
  const layout = gl.createVertexArray();
  gl.bindVertexArray(layout);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  for (const i of [0, 1, 2]) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, 4, gl.FLOAT, false, FLOATS * 4, i * 16);
    gl.vertexAttribDivisor(i, 1);
  }
  gl.bindVertexArray(null);

  /** The plate, the finished sheet, and the wall as it looked before. */
  let targets: Target[] = [];
  let shown: Sheet | null = null;
  let hasOld = false;
  let tear = 1;
  let isBurst = false;
  /** Values of the last wall, for taking a picture of it. */
  let last: Parameters<typeof wall>[0] | null = null;
  /** The second color never sits quite right, and every beat knocks it somewhere else. */
  let slip = [2, -1];
  let wanted = [2, -1];

  const resize = (quality: number) => {
    if (!kit.resize(quality) && targets.length > 0) return;
    const { width, height } = kit.canvas;
    kit.drop(targets);
    targets = [0, 1, 2, 3].map(() => kit.target(width, height));
    hasOld = false;
    tear = 1;
    last = null;
  };

  return {
    canvas: kit.canvas,
    draw(frame: Frame, sheet: Sheet, { letters: pressed, colors, disc, isStill }: Print, picture: Cover | null) {
      const { dt, bass, beat, hit, drop } = frame;
      resize(kit.keepPace(dt));
      const width = (PAGE * kit.canvas.width) / kit.canvas.height;
      gl.disable(gl.BLEND);

      if (sheet !== shown) {
        if (last && !isStill) {
          // Keep the wall as it is now, even if the last tear was not over yet.
          const [, , old, next] = targets;
          wall({ ...last, sheet: targets[1].texture, old: old.texture });
          kit.fill(next);
          [targets[2], targets[3]] = [next, old];
          hasOld = true;
          tear = 0;
          isBurst = sheet.isBurst;
        }
        shown = sheet;
      }
      tear = Math.min(tear + dt / (isBurst ? BURST_SECONDS : TEAR_SECONDS), 1);

      if (hit > 0 || drop > 0) {
        const angle = Math.random() * 6.3;
        const reach = 2 + hit * 7 + drop * 22;
        wanted = isStill ? [2, -1] : [Math.cos(angle) * reach, Math.sin(angle) * reach];
      }
      slip = slip.map((value, i) => value + (wanted[i] - value) * (1 - Math.exp(-dt * 26)));
      wanted = wanted.map((value, i) => value + ([2, -1][i] - value) * (1 - Math.exp(-dt * 2.2)));

      letters.show(sheet.atlas);
      const [plate, page, old] = targets;
      gl.bindFramebuffer(gl.FRAMEBUFFER, plate.frame);
      gl.viewport(0, 0, plate.width, plate.height);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (pressed.count > 0) {
        press({ letters: letters.texture, width });
        gl.bindVertexArray(layout);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, pressed.data, gl.DYNAMIC_DRAW, 0, pressed.count * FLOATS);
        gl.enable(gl.BLEND);
        gl.blendEquation(gl.MAX);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, pressed.count);
        gl.blendEquation(gl.FUNC_ADD);
        gl.disable(gl.BLEND);
      }

      cover.show(coverImage(picture, frame.colors));
      print({
        plate: plate.texture,
        cover: cover.texture,
        old: old.texture,
        width,
        seed: sheet.seed,
        paper: colors.paper,
        spot: colors.spot,
        ink: colors.ink,
        isDark: colors.isDark ? 1 : 0,
        art: sheet.art,
        corners: sheet.corners,
        cell: sheet.cell,
        lines: sheet.isLined ? 1 : 0,
        angle: sheet.angle,
        strength: sheet.strength,
        shadow: sheet.shadow,
        slip,
        bass,
        beat,
        disc,
        hasOld: hasOld ? 1 : 0,
      });
      kit.fill(page);

      last = {
        width,
        seed: sheet.seed,
        tear,
        strips: isBurst ? MAX_STRIPS : sheet.strips,
        direction: sheet.direction,
        burst: isBurst ? 1 : 0,
        beat,
      };
      wall({ ...last, sheet: page.texture, old: old.texture });
      kit.fill(null);
    },
  };
}
