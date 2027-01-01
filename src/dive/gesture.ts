import type { Effect } from "../meaning";

export interface Pose {
  x: number;
  y: number;
  z: number;
  turn: number;
  grow: number;
}

const REST: Pose = { x: 0, y: 0, z: 0, turn: 0, grow: 1 };

/** How a solid word acts out its meaning, `age` seconds after it starts. */
export function gesture(effect: Effect | undefined, age: number, seed: number): Pose {
  if (!effect || age <= 0) return REST;
  const late = Math.max(age - 0.35, 0);
  const side = seed % 2 === 0 ? 1 : -1;
  switch (effect) {
    case "fall":
      return { ...REST, y: -Math.min(late * late * 2.2, 9), turn: -side * late * 0.5, z: -late * 0.3 };
    case "fly":
      return { ...REST, y: Math.min(late * late * 0.9, 6), z: -late * 0.5, turn: Math.sin(age * 3) * 0.05 };
    case "wind":
      return { ...REST, x: Math.min(late * late * 2.6, 12), y: Math.sin(late * 5) * 0.15, turn: -late * 0.25 };
    case "heart":
      return { ...REST, grow: 1 + 0.16 * Math.exp(-((age * 1.6) % 1) * 5) };
    case "break":
      return { ...REST, turn: side * Math.min(late * 3, 0.22), y: -Math.min(late, 0.12), z: Math.sin(late * 40) * 0.05 * Math.exp(-late * 4) };
    case "dance":
      return { ...REST, y: Math.abs(Math.sin(age * 7)) * 0.22, turn: Math.sin(age * 7) * 0.13 };
    case "cold":
      return { ...REST, x: Math.sin(age * 75) * 0.022 };
    case "fire":
      return { ...REST, grow: 1 + Math.sin(age * 23) * 0.012, turn: Math.sin(age * 17) * 0.012 };
    case "rain":
      return { ...REST, y: -Math.min(age * 0.09, 0.25) };
    case "light":
      return { ...REST, z: -0.6 * Math.exp(-age * 2) };
    case "night":
      return { ...REST, z: Math.min(age * 0.5, 1.2) };
    case "dream":
      return { ...REST, y: Math.sin(age * 1.6) * 0.16, turn: Math.sin(age * 1.1) * 0.07 };
  }
}
