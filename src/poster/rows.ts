export interface Row {
  /** Range of words, end not included. */
  from: number;
  to: number;
  size: number;
}

const MAX_ROWS = 6;
/** One short word would otherwise become taller than the page. */
const MAX_ROW_HEIGHT = 0.72;

/**
 * Splits words into rows that each span the full width, choosing the split that covers most of
 * the page. `widths` are for a 1 px font; `rowHeight` is the height of a row for a 1 px font.
 */
export function layoutPoster(
  widths: number[],
  space: number,
  width: number,
  height: number,
  rowHeight: number,
): Row[] {
  let best: Row[] = [];
  let bestArea = -1;
  for (let count = 1; count <= Math.min(MAX_ROWS, widths.length); count++) {
    const rows = balance(widths, space, count).map(({ from, to, length }) => ({
      from,
      to,
      length,
      size: Math.min(width / length, (height * MAX_ROW_HEIGHT) / rowHeight),
    }));
    const total = rows.reduce((sum, row) => sum + row.size * rowHeight, 0);
    const shrink = Math.min(1, height / total);
    const area = rows.reduce((sum, row) => sum + row.length * (row.size * shrink) ** 2, 0);
    if (area > bestArea) {
      bestArea = area;
      best = rows.map(({ from, to, size }) => ({ from, to, size: size * shrink }));
    }
  }
  return best;
}

/** Splits into `count` rows so that the longest row is as short as possible. */
function balance(widths: number[], space: number, count: number) {
  const length = (from: number, to: number) => {
    let sum = space * (to - from - 1);
    for (let i = from; i < to; i++) sum += widths[i];
    return sum;
  };
  const n = widths.length;
  // cost[k][i]: longest row when the first i words fill k rows; cut[k][i]: where the last one starts.
  const cost = Array.from({ length: count + 1 }, () => new Array<number>(n + 1).fill(Infinity));
  const cut = Array.from({ length: count + 1 }, () => new Array<number>(n + 1).fill(0));
  cost[0][0] = 0;
  for (let k = 1; k <= count; k++) {
    for (let i = k; i <= n; i++) {
      for (let j = k - 1; j < i; j++) {
        const longest = Math.max(cost[k - 1][j], length(j, i));
        if (longest < cost[k][i]) [cost[k][i], cut[k][i]] = [longest, j];
      }
    }
  }
  const rows = [];
  for (let k = count, to = n; k > 0; k--) {
    const from = cut[k][to];
    rows.unshift({ from, to, length: length(from, to) });
    to = from;
  }
  return rows;
}
