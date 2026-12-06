// The film's static world, built from voxels once at start-up: a Minecraft-style
// dorm room (oak floor, birch desks, a bookshelf, a bed, torches, paintings)
// and the sunny meadow outside its window, with trees, flowers, hills and
// blocky clouds. Everything that moves lives in story.ts.

import { Voxels, type PaletteEntry, type V3 } from "../film/engine";

export const PAL: PaletteEntry[] = [];
const c = (hex: string, e = 0) => {
  const n = parseInt(hex.slice(1), 16);
  PAL.push({ c: [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255], e });
  return PAL.length - 1;
};
const B = {
  oak: c("#b8945f"),
  oak2: c("#a98553"),
  spruce: c("#6b4a2b"),
  birch: c("#dcc891"),
  plaster: c("#ece3cf"),
  plaster2: c("#e0d5ba"),
  skirt: c("#b8a888"),
  cobble: c("#8d8a86"),
  cobble2: c("#77736f"),
  metal: c("#4a4d55"),
  dark: c("#24252b"),
  carpet: c("#a8322a"),
  carpet2: c("#e9e6df"),
  book1: c("#3f6fb5"),
  book2: c("#c73a2c"),
  book3: c("#8b6bff"),
  book4: c("#3fae6b"),
  frame: c("#7a5534"),
  bedRed: c("#c73a2c"),
  bedWhite: c("#fbfaf6"),
  pot: c("#b8583a"),
  leaf: c("#4f9448"),
  leaf2: c("#5ea553"),
  lamp: c("#fff1c2", 1),
  torch: c("#ffb347", 1),
  paint1: c("#e5594b"),
  paint2: c("#4cc9b0"),
  paint3: c("#3f6fb5"),
  paint4: c("#f2b53a"),
  mug: c("#e9e6df"),
  screen: c("#9fd8ff", 1),
  grass: c("#6fae4f"),
  grass2: c("#62a045"),
  dirt: c("#8a6443"),
  log: c("#7a5534"),
  flowerR: c("#e5594b"),
  flowerY: c("#f2d13a"),
  flowerW: c("#fbfaf6"),
  cloud: c("#ffffff", 1),
  sun: c("#fff3b0", 1),
};

// ---------- where things are (shared with story.ts) ----------

export const ROOM = {
  laptop: [15, 11, 10] as V3, // on desk A, screen facing +z
  phone: [22, 11.2, 11.5] as V3, // lying on desk A
  standAt: [15, 0, 18] as V3, // where she stands (feet), facing -z
  pcAt: [45, 0, 18] as V3,
  monitor: [45, 17.5, 7.5] as V3, // PC monitor centre, facing +z
  laptopScreen: [15, 14.2, 6.8] as V3,
  folderSrc: [15, 22, 12] as V3, // the folder floats here, above the laptop
  folderDst: [45, 19.5, 13] as V3, // and lands here, in front of the monitor
  window: [30, 19, -1] as V3,
};

const hash = (x: number, z: number, s = 0) => {
  let h = (x * 374761393 + z * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
function noise(x: number, z: number, s: number) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const fx = x - xi, fz = z - zi;
  const u = fx * fx * (3 - 2 * fx), w = fz * fz * (3 - 2 * fz);
  const a = hash(xi, zi, s), b = hash(xi + 1, zi, s), c2 = hash(xi, zi + 1, s), d = hash(xi + 1, zi + 1, s);
  return a + (b - a) * u + (c2 - a) * w + (a - b - c2 + d) * u * w;
}

function room(v: Voxels) {
  // oak plank floor: boards two blocks wide, staggered like Minecraft planks
  for (let x = -1; x <= 60; x++)
    for (let z = -1; z <= 40; z++) v.set(x, -1, z, (Math.floor(z / 2) + Math.floor((x + (Math.floor(z / 2) % 3) * 3) / 6)) % 2 ? B.oak : B.oak2);
  v.box(-1, 0, -2, 60, 33, -1, B.plaster);
  v.box(-2, 0, -1, -1, 33, 40, B.plaster2);
  v.box(60, 0, -1, 61, 33, 40, B.plaster2);
  v.box(0, 0, 0, 59, 1, 0, B.skirt);
  // birch-log beam along the top of the back wall
  v.box(0, 30, 0, 59, 31, 0, B.spruce);
  // the window, framed in wood
  v.clear(22, 13, -2, 37, 25, -1);
  for (let x = 21; x <= 38; x++) {
    v.set(x, 12, -1, B.frame);
    v.set(x, 26, -1, B.frame);
  }
  for (let y = 12; y <= 26; y++) {
    v.set(21, y, -1, B.frame);
    v.set(38, y, -1, B.frame);
  }
  // torches either side of the window
  for (const x of [18, 41]) {
    v.box(x, 15, 0, x, 18, 0, B.frame);
    v.set(x, 19, 0, B.torch);
  }
  // paintings in wooden frames
  const painting = (x0: number, y0: number, w: number, h: number, a: number, b: number, cc: number) => {
    v.box(x0, y0, 0, x0 + w, y0 + h, 0, B.frame);
    v.box(x0 + 1, y0 + 1, 0, x0 + w - 1, y0 + h - 1, 0, a);
    v.box(x0 + 2, y0 + 2, 0, x0 + w - 2, y0 + Math.floor(h / 2), 0, b);
    v.box(x0 + 2, y0 + Math.floor(h / 2) + 1, 0, x0 + w - 2, y0 + h - 2, 0, cc);
  };
  painting(7, 16, 6, 10, B.paint1, B.paint4, B.paint3);
  painting(15, 18, 4, 7, B.paint2, B.paint3, B.paint4);
  painting(41, 17, 8, 10, B.paint3, B.paint2, B.paint1);
  // red carpet with a pale border
  for (let x = 20; x <= 40; x++)
    for (let z = 20; z <= 32; z++) v.set(x, 0, z, x === 20 || x === 40 || z === 20 || z === 32 ? B.carpet2 : B.carpet);
  // two birch desks on spruce legs
  for (const x0 of [6, 36]) {
    v.box(x0, 10, 6, x0 + 18, 10, 13, B.birch);
    for (const [lx, lz] of [[x0 + 1, 7], [x0 + 17, 7], [x0 + 1, 12], [x0 + 17, 12]]) v.box(lx, 0, lz, lx, 9, lz, B.spruce);
  }
  // PC tower and keyboard on desk B, mug on desk A
  v.box(50, 11, 7, 53, 18, 11, B.dark);
  v.set(51, 17, 12, B.screen);
  v.box(41, 11, 11, 49, 11, 12, B.dark);
  v.box(20, 11, 7, 21, 12, 8, B.mug);
  // bookshelf: a plank frame full of books
  v.box(0, 0, 18, 3, 17, 30, B.oak);
  const books = [B.book1, B.book2, B.book3, B.book4];
  for (let z = 18; z <= 29; z++) {
    const h = 3 + Math.floor(hash(z, 1) * 3);
    if (hash(z, 2) < 0.15) continue;
    v.box(0, 19, z, 2, 18 + h, z, books[z % 4]);
  }
  v.box(0, 18, 18, 3, 18, 30, B.oak2);
  // a red bed with a white pillow
  v.box(46, 0, 24, 59, 3, 38, B.frame);
  v.box(46, 4, 24, 59, 4, 38, B.bedWhite);
  v.box(46, 5, 28, 59, 5, 38, B.bedRed);
  v.box(54, 5, 24, 58, 6, 26, B.bedWhite);
  // plant in the back corner
  v.box(54, 0, 1, 57, 3, 4, B.pot);
  for (let y = 4; y <= 9; y++) v.set(55 + (y % 2), y, 2, B.leaf);
  v.box(53, 8, 0, 58, 11, 5, B.leaf2);
  // a desk lamp on desk A (glowing head)
  v.box(23, 11, 7, 23, 15, 7, B.metal);
  v.box(22, 16, 6, 24, 16, 8, B.lamp);
}

/** Ground height of the meadow (flat by the house, rolling hills far away). */
const ground = (x: number, z: number) => {
  const d = -z;
  const amp = Math.min(1, Math.max(0, (d - 30) / 70)) * 14;
  return -1 + Math.round(noise(x / 18, z / 18, 3) * amp + noise(x / 5, z / 5, 4) * Math.min(2, amp / 3));
};

function oak(v: Voxels, x: number, y: number, z: number, h: number) {
  v.box(x, y, z, x, y + h - 1, z, B.log);
  const top = y + h;
  for (let dx = -3; dx <= 3; dx++)
    for (let dy = -2; dy <= 2; dy++)
      for (let dz = -3; dz <= 3; dz++) {
        if (dx * dx + dy * dy * 2 + dz * dz > 11) continue;
        if (hash(x + dx, z + dz, y + dy) < 0.12) continue;
        v.set(x + dx, top + dy, z + dz, (dx + dz + dy) & 1 ? B.leaf : B.leaf2);
      }
}

/** The sunny meadow behind the window: grass, dirt, trees, flowers and hills. */
function meadow(v: Voxels) {
  for (let x = -70; x <= 150; x++)
    for (let z = -150; z <= -3; z++) {
      const h = ground(x, z);
      v.set(x, h, z, (x + z) & 3 ? B.grass : B.grass2);
      v.box(x, h - 3, z, x, h - 1, z, B.dirt);
      if (hash(x, z, 7) < 0.025) v.set(x, h + 1, z, [B.flowerR, B.flowerY, B.flowerW][Math.floor(hash(x, z, 8) * 3)]);
    }
  for (let i = 0; i < 46; i++) {
    const x = -60 + Math.floor(hash(i, 1, 5) * 200);
    const z = -10 - Math.floor(hash(i, 2, 5) * 120);
    if (x > 18 && x < 42 && z > -26) continue; // keep the view from the window clear
    oak(v, x, ground(x, z) + 1, z, 4 + Math.floor(hash(i, 3, 5) * 4));
  }
  // blocky clouds: flat, two layers thick, drifting high up and low on the horizon
  const cloud = (cx: number, cy: number, cz: number, rx: number, rz: number, s: number) => {
    for (let a = -rx; a <= rx; a++)
      for (let b = -rz; b <= rz; b++) {
        if ((a * a) / (rx * rx) + (b * b) / (rz * rz) > 1 - 0.3 * noise(a / 3, b / 3, s)) continue;
        v.set(cx + a, cy, cz + b, B.cloud);
        v.set(cx + a, cy + 1, cz + b, B.cloud);
        if (noise(a / 4, b / 4, s + 3) > 0.5) v.set(cx + a, cy + 2, cz + b, B.cloud);
      }
  };
  for (let i = 0; i < 26; i++) {
    const high = i % 3 !== 0;
    cloud(-60 + Math.floor(hash(i, 1, 6) * 240), high ? 62 + Math.floor(hash(i, 2, 6) * 50) : 34 + Math.floor(hash(i, 2, 6) * 10), -120 - Math.floor(hash(i, 3, 6) * 130), 8 + Math.floor(hash(i, 4, 6) * 9), 5 + Math.floor(hash(i, 5, 6) * 5), i);
  }
  // the sun
  v.box(150, 150, -300, 166, 166, -300, B.sun);
}

/**
 * Faces no camera can see, dropped before they reach the GPU: undersides, the
 * backs of the meadow's trees and the room's outer walls. The film's camera stays
 * in front of the window, so nothing ever looks at them.
 */
export const hidden = (x: number, y: number, z: number, nx: number, ny: number, nz: number) =>
  ny < 0 || (nz < 0 && z <= -2) || (nx < 0 && x <= -2) || (nx > 0 && x >= 61) || (ny > 0 && y >= 33 && z <= 40 && x >= -2 && x <= 61 && z >= -2);

export function buildWorld(): Voxels {
  const v = new Voxels();
  room(v);
  meadow(v);
  return v;
}
