// Small shared helpers for the film: easing, colours, and the people and
// devices (boxes in local space: y up, facing -z) that story.ts places.

import type { Cube, RGB, V3 } from "../film/engine";
import { add, lerp3 } from "../film/engine";

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const smooth = (x: number) => {
  const k = clamp(x);
  return k * k * (3 - 2 * k);
};
/** 0 before a, 1 after b, eased in between. */
export const span = (t: number, a: number, b: number) => smooth((t - a) / (b - a));
/** 0 → 1 with an overshoot. */
export const back = (x: number) => {
  const k = clamp(x) - 1;
  return 1 + 2.2 * k * k * k + 1.2 * k * k;
};
export const hex = (h: string): RGB => {
  const n = parseInt(h.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
export const rnd = (i: number, s = 0) => {
  let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(s + 1, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x27d4eb2d);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
/** A point on an arc from a to b that peaks `h` above the straight line. */
export const arc = (a: V3, b: V3, h: number, u: number): V3 => {
  const p = lerp3(a, b, u);
  return [p[0], p[1] + h * 4 * u * (1 - u), p[2]];
};

export const C = {
  skin: hex("#f2c29b"),
  hair: hex("#1f1410"),
  hoodie: hex("#6c63d9"),
  hoodie2: hex("#5a52c0"),
  pants: hex("#2f3b5e"),
  shoe: hex("#e9e6df"),
  eye: hex("#1d1b18"),
  body: hex("#2b2d34"),
  silver: hex("#c9ccd3"),
  screen: hex("#9fd8ff"),
  screenDim: hex("#2a3a5a"),
  paper: hex("#fbfaf6"),
  green: hex("#3fae6b"),
  red: hex("#e5594b"),
  dark: hex("#1d1b18"),
  // The brand marigold: it only ever colours the thing being tossed.
  toss: hex("#fedd00"),
  tossDeep: hex("#c9a800"),
  cloud: hex("#cfd6ea"),
  stormy: hex("#6f7894"),
  phone: hex("#23252c"),
};

export type Out = Cube[];

/** Rotate local points about y (yaw 0 faces -z) and move them to `at`. */
export function place(parts: Cube[], at: V3, yaw: number, out: Out) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  for (const p of parts) {
    const [x, y, z] = p.p;
    out.push({ ...p, p: [at[0] + x * c + z * s, at[1] + y, at[2] - x * s + z * c], ry: (p.ry ?? 0) + yaw });
  }
}

export interface Pose {
  walk?: number; // phase in radians; legs and arms swing
  walking?: number; // 0..1 how much
  headYaw?: number;
  typing?: number; // 0..1
  think?: number; // 0..1: right hand to the chin
  reach?: number; // 0..1: right arm forward (clicking)
  cheer?: number; // 0..1: both arms up
  slump?: number; // 0..1: shoulders and head drop
}

export function person(feet: V3, yaw: number, pose: Pose, t: number, out: Out) {
  const parts: Cube[] = [];
  const sw = Math.sin(pose.walk ?? 0) * 0.6 * (pose.walking ?? 0);
  const slump = pose.slump ?? 0;
  for (const side of [-1, 1]) {
    const a = sw * side;
    parts.push({ p: [side * 1.1, 6 - 3 * Math.cos(a), -3 * Math.sin(a)], s: [2, 6, 2], c: C.pants, rx: a });
    parts.push({ p: [side * 1.1, 6 - 5.6 * Math.cos(a), -5.6 * Math.sin(a) - 0.3], s: [2.1, 0.9, 2.6], c: C.shoe, rx: a });
  }
  const breathe = Math.sin(t * 2.1) * 0.08;
  const top = breathe - slump * 0.7;
  parts.push({ p: [0, 9 + top * 0.5, 0], s: [5, 6, 3], c: C.hoodie });
  parts.push({ p: [0, 12 + top, 1.3], s: [3.5, 1, 1], c: C.hoodie2 }); // hood
  const typing = (pose.typing ?? 0) * (0.45 + Math.sin(t * 18) * 0.05);
  for (const side of [-1, 1]) {
    let a = -sw * side + typing;
    if (side === 1) a = Math.max(a, (pose.think ?? 0) * 2.5, (pose.reach ?? 0) * 1.25);
    a = Math.max(a, (pose.cheer ?? 0) * 2.9);
    a *= 1 - slump * 0.6;
    parts.push({ p: [side * 3.5, 12 + top - 3 * Math.cos(a), -3 * Math.sin(a)], s: [2, 6, 2], c: C.hoodie, rx: a });
    parts.push({ p: [side * 3.5, 12 + top - 6.2 * Math.cos(a), -6.2 * Math.sin(a)], s: [1.9, 0.9, 1.9], c: C.skin, rx: a });
  }
  const hy = pose.headYaw ?? 0;
  const head: Cube[] = [
    { p: [0, 0, 0], s: [5, 5, 5], c: C.skin },
    { p: [0, 2.2, 0.3], s: [5.3, 1.2, 5.3], c: C.hair },
    { p: [0, 0.8, 2.3], s: [5.3, 3.4, 1], c: C.hair },
    { p: [-1.1, 0.2, -2.55], s: [0.8, 0.9, 0.2], c: C.eye },
    { p: [1.1, 0.2, -2.55], s: [0.8, 0.9, 0.2], c: C.eye },
    // headphones around the neck-end of the head
    { p: [-2.9, 0.2, 0], s: [0.9, 2.6, 2.6], c: C.body },
    { p: [2.9, 0.2, 0], s: [0.9, 2.6, 2.6], c: C.body },
    { p: [0, 2.9, 0], s: [5.6, 0.5, 0.7], c: C.body },
  ];
  const headAt: V3 = [0, 14.6 + top - slump * 0.9, -slump * 0.6];
  place(head, headAt, hy, parts);
  place(parts, feet, yaw, out);
}

/** Laptop, screen facing local +z, base centred on `at`. `bars` draws editor tracks on the screen. */
export function laptop(at: V3, yaw: number, lit: number, out: Out, bars = 0) {
  const a = 0.28;
  const parts: Cube[] = [{ p: [0, 0.3, 0], s: [8, 0.6, 5.6], c: C.silver }];
  const hinge: V3 = [0, 0.6, -2.8];
  const mid: V3 = [0, hinge[1] + 2.7 * Math.cos(a), hinge[2] - 2.7 * Math.sin(a)];
  parts.push({ p: mid, s: [8, 5.4, 0.35], c: C.silver, rx: -a });
  const n: V3 = [0, Math.sin(a), Math.cos(a)];
  parts.push({ p: add(mid, [n[0] * 0.2, n[1] * 0.2, n[2] * 0.2]), s: [7.2, 4.6, 0.05], c: lerp3(C.screenDim, C.screen, lit), e: 1, rx: -a });
  // editor tracks: three rows of short bars
  if (bars > 0) {
    const rows: [number, RGB, number][] = [[1.3, hex("#8b6bff"), 5.2], [0.2, C.toss, 3.4], [-0.9, hex("#4cc9b0"), 4.4]];
    for (const [dy, col, w] of rows) {
      parts.push({ p: add(mid, [-(7 - w) / 2 + 0.2, n[1] * 0.3 + dy * 0.6, n[2] * 0.3 + dy * 0.3]), s: [w * bars, 0.55, 0.05], c: col, e: 1, rx: -a });
    }
  }
  place(parts, at, yaw, out);
}

/** Desktop monitor, screen facing local +z, centred on `at`. */
export function monitor(at: V3, yaw: number, screen: RGB, out: Out, bars = 0) {
  const parts: Cube[] = [
    { p: [0, 0, 0], s: [12, 7.5, 0.6], c: C.body },
    { p: [0, 0, 0.32], s: [11.2, 6.8, 0.05], c: screen, e: 1 },
    { p: [0, -5, -0.6], s: [1.2, 3, 0.8], c: C.body },
    { p: [0, -6.4, -0.3], s: [5, 0.4, 3], c: C.body },
  ];
  if (bars > 0) {
    const rows: [number, RGB, number][] = [[1.8, hex("#8b6bff"), 8.4], [0.4, C.toss, 5.4], [-1, hex("#4cc9b0"), 7], [-2.3, hex("#ff7aa8"), 3.6]];
    for (const [dy, col, w] of rows) parts.push({ p: [-(10 - w) / 2, dy, 0.38], s: [w * bars, 0.8, 0.05], c: col, e: 1 });
  }
  place(parts, at, yaw, out);
}

/** A phone lying flat on the desk, screen up. */
export function phoneFlat(at: V3, yaw: number, lit: number, out: Out) {
  place(
    [
      { p: [0, 0.2, 0], s: [2.4, 0.4, 4.6], c: C.phone },
      { p: [0, 0.45, 0], s: [2.1, 0.06, 4.2], c: lerp3(C.screenDim, C.screen, lit), e: 1 },
    ],
    at,
    yaw,
    out,
  );
}
