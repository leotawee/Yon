// The moments the picture and the overlay both need, read once from
// timeline.json so story.ts and overlay.ts cannot drift apart.

import timeline from "./timeline.json";
import { rnd } from "./kit";

export const cueT = (kind: string, after = 0): number => timeline.cues.find((c) => c.kind === kind && c.t > after)?.t ?? NaN;

export const T = {
  save: cueT("save"),
  folder: cueT("folder"),
  open: cueT("open"),
  found: cueT("found"),
  drop: cueT("drop"),
  dialog: cueT("dialog"),
  click: cueT("click"),
  toss: cueT("toss"),
  check: cueT("check"),
  project: cueT("open-project"),
};

/** The folder is a grid of cells (cols x rows); a tab sits on the top-left. */
export const COLS = 8;
export const ROWS = 6;
export const CELLS: [number, number][] = [];
for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (r < ROWS - 1 || c < 4) CELLS.push([c, r]);
export const N = CELLS.length;

export const FLIGHT = 1.5;
/** When cell k leaves the source (they leave in a shuffled order). */
const order = CELLS.map((_, i) => i).sort((a, b) => rnd(a, 77) - rnd(b, 77));
const rank = new Array<number>(N);
order.forEach((cell, i) => (rank[cell] = i));
const stagger = (T.check - FLIGHT - T.toss) / (N - 1);
export const leaveAt = (k: number) => T.toss + rank[k] * stagger;

/** 0..1 share of the folder that has landed. */
export const progress = (t: number) => Math.min(1, Math.max(0, (t - T.toss) / (T.check - T.toss)));
