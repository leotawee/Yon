// What happens when: the camera path, the lighting, and everything that moves
// (her, the devices, the folder and its chunks, clouds, the check, the logo) as
// a pure function of time. Times come from web/film2/timeline.json.

import type { Cube, Frame, RGB, V3 } from "../film/engine";
import { add, lerp3, sub } from "../film/engine";
import { CELLS, FLIGHT, N, T, leaveAt } from "./beats";
import { C, arc, back, clamp, hex, laptop, monitor, person, phoneFlat, rnd, smooth, span, type Out, type Pose } from "./kit";
import { ROOM } from "./world";

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** Linear-in-time keyframes with smoothstep between them. */
function kf(t: number, keys: [number, number][]): number {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (t <= keys[i][0]) {
      const [t0, v0] = keys[i - 1];
      const [t1, v1] = keys[i];
      return lerp(v0, v1, smooth((t - t0) / (t1 - t0)));
    }
  }
  return keys[keys.length - 1][1];
}
/** 1 from a to b, eased on both ends over `e` seconds. */
const pulse = (t: number, a: number, b: number, e = 0.18) => span(t, a, a + e) * (1 - span(t, b - e, b));

// ---------- her ----------

const WALK_A = 39.7;
const WALK_B = 41.5;

function her(t: number, out: Out): V3 {
  const p = clamp((t - WALK_A) / (WALK_B - WALK_A));
  let feet = lerp3(ROOM.standAt, ROOM.pcAt, smooth(p));
  const turn = span(t, WALK_A - 0.2, WALK_A + 0.2) * (1 - span(t, WALK_B - 0.1, WALK_B + 0.3));
  const jump = t > 47.5 && t < 48.7 ? Math.max(0, Math.sin(((t - 47.5) / 0.6) * Math.PI)) * 3.5 : 0;
  feet = [feet[0], feet[1] + jump, feet[2]];

  const pose: Pose = {
    typing: Math.max(pulse(t, 0.6, 4.5), pulse(t, 12.4, 14.2), pulse(t, 16, 17.4), pulse(t, 36.4, 38.2), pulse(t, 49.4, 53.6)),
    think: Math.max(pulse(t, 6.4, 12.2) * 0.9, pulse(t, 21, 26.5)),
    reach: Math.max(pulse(t, 4.6, 5.1), pulse(t, 14.3, 14.8), pulse(t, 32.8, 33.5), pulse(t, 38.3, 39.4), pulse(t, 41.6, 42.1), pulse(t, 50, 50.5)),
    cheer: pulse(t, 47.4, 49.4, 0.25),
    slump: span(t, 26.8, 27.6) * (1 - span(t, 30.3, 31)),
    walking: p > 0 && p < 1 ? 1 : 0,
    walk: (t - WALK_A) * 11,
    headYaw: kf(t, [
      [0, 0], [6, 0], [6.5, -0.9], [7.8, -0.9], [8.3, 0.7], [9.3, 0.7], [9.9, -0.9], [11, -0.9], [11.8, 0],
      [30.2, 0], [30.8, -0.75], [33.8, -0.75], [34.2, 0], [34.5, -0.75], [35.2, -0.75], [35.8, 0],
      [41.8, 0], [42.3, 0.95], [46.8, 0], [47.2, 0],
    ]),
  };
  person(feet, -Math.PI / 2 * turn, pose, t, out);
  return add(feet, [0, 18.5, 0]);
}

// ---------- the folder ----------

const SRC = ROOM.folderSrc;
const DST = ROOM.folderDst;
const cell = (c: number, r: number, k: number): V3 => [(c - 3.5) * k, (r - 2.5) * k, 0];

/** The folder's label: a band of deeper marigold across the front. */
const tint = (c: number, r: number): RGB => (r === 1 && c >= 2 && c <= 5 ? C.tossDeep : C.toss);

function folder(t: number, out: Out) {
  const pop = back((t - T.folder) / 0.6);
  if (t < T.folder) return;
  const bob = Math.sin(t * 1.6) * 0.5;
  const src: V3 = [SRC[0], SRC[1] + bob, SRC[2]];
  const collapse = span(t, 47.95, 48.65);
  const monitorFace: V3 = [DST[0], ROOM.monitor[1], ROOM.monitor[2] + 0.5];
  CELLS.forEach(([c, r], k) => {
    const L = leaveAt(k);
    const rel = cell(c, r, 1);
    const relD = cell(c, r, 0.9);
    if (t < L) {
      const s = 1.0 * pop;
      if (s > 0.01) out.push({ p: add(src, [rel[0] * pop, rel[1] * pop, 0]), s: [s, s, s], c: tint(c, r), e: 0.5 });
    } else if (t < L + FLIGHT) {
      const u = smooth((t - L) / FLIGHT);
      const a = add(src, rel);
      const b = add(DST, relD);
      const p = arc(a, b, 13, u);
      const sz = 0.95 - 0.1 * Math.sin(u * Math.PI);
      out.push({ p, s: [sz, sz, sz], c: tint(c, r), e: 1, rx: u * 6, ry: u * 4 });
      for (let i = 1; i <= 3; i++) {
        const uu = Math.max(0, u - i * 0.05);
        const sz2 = 0.55 - i * 0.12;
        out.push({ p: arc(a, b, 13, uu), s: [sz2, sz2, sz2], c: C.tossDeep, e: 1 });
      }
    } else {
      const base = add(DST, relD);
      const p = lerp3(base, monitorFace, collapse);
      const s = 0.9 * (1 - collapse);
      if (s > 0.02) out.push({ p, s: [s, s, s], c: tint(c, r), e: 0.5 });
    }
  });
}

// ---------- clouds, rain, the check ----------

const PUFFS: V3[] = [[-9, 8, -3], [-3, 10, 1], [4, 9, -2], [10, 7, 2], [-6, 6, 4], [2, 7, 5], [8, 11, -5]];

function clouds(t: number, out: Out) {
  const grow = span(t, 12, 13.4) * (1 - span(t, 35.4, 36.8));
  if (grow < 0.02) return;
  const dark = span(t, 14, 26);
  const col = lerp3(C.cloud, C.stormy, dark);
  const sink = 4 * span(t, 12.8, 26);
  PUFFS.forEach((pf, i) => {
    for (let j = 0; j < 12; j++) {
      const dx = (rnd(i * 20 + j, 1) - 0.5) * 5;
      const dy = (rnd(i * 20 + j, 2) - 0.3) * 2.4;
      const dz = (rnd(i * 20 + j, 3) - 0.5) * 4;
      const s = (1.7 + rnd(i * 20 + j, 4) * 1.2) * grow;
      const wob = Math.sin(t * 0.9 + i) * 0.6;
      out.push({ p: [SRC[0] + pf[0] + dx, SRC[1] + pf[1] - sink + dy + wob, SRC[2] + pf[2] + dz], s: [s, s * 0.8, s], c: col });
    }
  });
  const rain = span(t, 20, 22) * (1 - span(t, 29, 30));
  if (rain > 0.02) {
    for (let i = 0; i < 22; i++) {
      const fall = (t * 13 + rnd(i, 5) * 14) % 14;
      out.push({
        p: [SRC[0] + (rnd(i, 6) - 0.5) * 28, SRC[1] + 12 - sink - fall, SRC[2] + (rnd(i, 7) - 0.5) * 10],
        s: [0.22, 1.3 * rain, 0.22],
        c: hex("#9fb4ff"),
        e: 0.4,
      });
    }
  }
}

function check(t: number, out: Out) {
  const s = t - T.check;
  if (s < 0 || s > 3) return;
  const r = 8 * back(s / 0.6);
  const sz = 0.9 * (1 - span(s, 1.2, 2.2));
  for (let i = 0; i < 44; i++) {
    const a = (i / 44) * Math.PI * 2;
    out.push({ p: [DST[0] + Math.cos(a) * r, 11.5, DST[2] + Math.sin(a) * r], s: [sz, sz * 0.5, sz], c: C.green, e: 1 });
  }
  const k = back(s / 0.4) * (1 - span(s, 1.8, 2.5));
  for (const [x, y] of [[-2, 0], [-1, -1], [0, -2], [1, -1], [2, 0], [3, 1], [4, 2]] as [number, number][])
    out.push({ p: [DST[0] + x * 0.9 * k, DST[1] + 7.5 + y * 0.9 * k, DST[2]], s: [k, k, k], c: C.green, e: 1 });
}

// ---------- the Yon logo, built from blocks in the night sky ----------

const LOGO: V3 = [30, 78, -150];
const GLYPH: Record<string, string[]> = {
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  o: ["00000", "00000", "01110", "10001", "10001", "10001", "01110"],
  n: ["00000", "00000", "10110", "11001", "10001", "10001", "10001"],
};
interface Block {
  p: V3;
  c: RGB;
  order: number;
}
const BLOCKS: Block[] = [];
{
  const K = 3;
  const x0 = LOGO[0] - 14 * K;
  // the icon: marigold square, a dark page, two speed lines
  for (let r = 0; r < 9; r++)
    for (let c2 = 0; c2 < 9; c2++) {
      if ((c2 === 0 || c2 === 8) && (r === 0 || r === 8)) continue;
      const page = c2 >= 3 && c2 <= 6 && r >= 2 && r <= 6 && !(c2 === 6 && r === 6);
      const fold = c2 === 6 && r === 6;
      const line = (r === 4 || r === 2) && c2 <= 1;
      const col: RGB = page ? C.dark : fold ? hex("#4a5266") : line ? C.tossDeep : C.toss;
      BLOCKS.push({ p: [x0 + c2 * K, LOGO[1] + (r - 4) * K, LOGO[2]], c: col, order: c2 });
    }
  let col0 = 11;
  for (const ch of "Yon") {
    GLYPH[ch].forEach((row, r) =>
      [...row].forEach((v, c2) => {
        if (v === "1") BLOCKS.push({ p: [x0 + (col0 + c2) * K, LOGO[1] + (3 - r) * K, LOGO[2]], c: C.paper, order: col0 + c2 });
      }),
    );
    col0 += 6;
  }
}

function logo(t: number, out: Out) {
  if (t < 54.8) return;
  const glow = span(t, 58, 58.6) * (0.5 + 0.1 * Math.sin(t * 3));
  BLOCKS.forEach((b, i) => {
    const start = 55.0 + (b.order / 28) * 2.4 + rnd(i, 9) * 0.35;
    const u = clamp((t - start) / 1.1);
    if (u <= 0) return;
    const from: V3 = [b.p[0] + (rnd(i, 1) - 0.5) * 80, b.p[1] - 60 - rnd(i, 2) * 40, b.p[2] + 30 + rnd(i, 3) * 40];
    out.push({ p: lerp3(from, b.p, back(u)), s: [2.9, 2.9, 2.9], c: b.c, e: Math.max(0.55, glow + 0.55), rx: (1 - u) * 4, ry: (1 - u) * 3 });
  });
}

// ---------- the clock-free dynamic scene ----------

function scene(t: number, out: Out): { head: V3 } {
  // the laptop: editor tracks build up while she works
  laptop(ROOM.laptop, 0, 1, out, span(t, 0.4, 3.4));

  // the phone: buzzes twice, screen wakes
  const buzz = (t > 30.8 && t < 31.6) || (t > 34.4 && t < 35.0) ? Math.sin(t * 90) * 0.18 : 0;
  const wake = span(t, 30.8, 31) * (1 - span(t, 36, 36.6));
  phoneFlat([ROOM.phone[0] + buzz, ROOM.phone[1], ROOM.phone[2]], 0.25, wake, out);

  // the PC: asleep until the Accept dialog, then the project
  const wakePc = span(t, T.dialog - 0.2, T.dialog + 0.1);
  const proj = span(t, T.project + 0.5, T.project + 1.2);
  monitor(ROOM.monitor, 0, lerp3(lerp3(C.screenDim, C.screen, wakePc), hex("#1c2030"), proj), out, proj);

  const head = her(t, out);
  folder(t, out);
  clouds(t, out);
  check(t, out);
  logo(t, out);
  return { head };
}

// ---------- camera ----------

interface Key {
  t: number;
  eye: V3;
  look: V3;
  fov?: number;
  cut?: boolean;
}
const KEYS: Key[] = [
  { t: 0, eye: [46, 29, 54], look: [24, 13, 10], fov: 44 },
  { t: 3, eye: [42, 26, 50], look: [22, 14, 10] },
  { t: 5.2, eye: [40, 25, 46], look: [20, 17, 10], fov: 44 },
  { t: 6.4, eye: [38, 22, 42], look: [22, 14, 11] },
  { t: 7.8, eye: [38, 21, 44], look: [28, 14, 10] },
  { t: 9.4, eye: [36, 21, 40], look: [21, 14, 11] },
  { t: 11.8, eye: [35, 22, 40], look: [18, 16, 11] },
  { t: 12.5, eye: [37, 23, 43], look: [17, 21, 11], fov: 46 },
  { t: 22, eye: [36, 23, 41], look: [17, 21, 11], fov: 45 },
  { t: 28, eye: [35, 22, 38], look: [16, 18, 11], fov: 43 },
  { t: 29.8, eye: [38, 19, 38], look: [20, 12, 12], fov: 40 },
  { t: 31, eye: [36, 17, 34], look: [21, 11.5, 12], fov: 38 },
  { t: 33.5, eye: [37, 19, 38], look: [18, 14, 12], fov: 40 },
  { t: 35.8, eye: [36, 21, 38], look: [17, 16, 11] },
  { t: 36, eye: [30, 22, 36], look: [16, 17, 11], fov: 42, cut: true },
  { t: 38.5, eye: [30, 22, 36], look: [18, 17, 11] },
  { t: 40.2, eye: [30, 26, 55], look: [30, 15, 10], fov: 46 },
  { t: 43.5, eye: [30, 27, 56], look: [30, 15, 10], fov: 46 },
  { t: 46, eye: [33, 25, 52], look: [32, 16, 10] },
  { t: 47.3, eye: [30, 19, 34], look: [45, 16, 10], fov: 40 },
  { t: 49, eye: [31, 19, 33], look: [45, 15, 10] },
  { t: 51, eye: [32, 20, 34], look: [45, 15, 9], fov: 38 },
  { t: 53.2, eye: [36, 21, 30], look: [37, 19, 4], fov: 40 },
  { t: 54.5, eye: [30, 20, 22], look: [30, 19, -2], fov: 44 },
  { t: 56, eye: [30, 20, 0], look: [30, 24, -40], fov: 50 },
  { t: 57.2, eye: [30, 40, -22], look: [30, 70, -150], fov: 50 },
  { t: 59, eye: [30, 58, -50], look: [30, 78, -150], fov: 46 },
  { t: 60, eye: [30, 59, -54], look: [30, 78, -150], fov: 46 },
];

function camera(t: number) {
  let s = 0;
  for (let i = 0; i < KEYS.length; i++) if (KEYS[i].cut && KEYS[i].t <= t) s = i;
  let e = s;
  while (e + 1 < KEYS.length && !KEYS[e + 1].cut) e++;
  const k = KEYS.slice(s, e + 1);
  let i = 0;
  while (i < k.length - 2 && t >= k[i + 1].t) i++;
  const p0 = k[Math.max(0, i - 1)], p1 = k[i], p2 = k[Math.min(k.length - 1, i + 1)], p3 = k[Math.min(k.length - 1, i + 2)];
  const u = p2.t > p1.t ? clamp((t - p1.t) / (p2.t - p1.t)) : 0;
  const cr = (a: V3, b: V3, c2: V3, d: V3): V3 => {
    const u2 = u * u, u3 = u2 * u;
    const f = (i2: number) => 0.5 * (2 * b[i2] + (-a[i2] + c2[i2]) * u + (2 * a[i2] - 5 * b[i2] + 4 * c2[i2] - d[i2]) * u2 + (-a[i2] + 3 * b[i2] - 3 * c2[i2] + d[i2]) * u3);
    return [f(0), f(1), f(2)];
  };
  const fovAt = (idx: number) => {
    for (let j = idx; j >= 0; j--) if (k[j].fov) return k[j].fov!;
    return 45;
  };
  const f1 = fovAt(i), f2 = fovAt(Math.min(k.length - 1, i + 1));
  return { eye: cr(p0.eye, p1.eye, p2.eye, p3.eye), look: cr(p0.look, p1.look, p2.look, p3.look), fov: f1 + (f2 - f1) * smooth(u) };
}

// ---------- light ----------

const SUN = { light: hex("#fff4e0"), fog: hex("#dbe9f2"), density: 0.0026, skyTop: hex("#5a9be0"), skyBottom: hex("#d6eaf6") };
const STORM = { light: hex("#c4cbd8"), fog: hex("#aab3c0"), density: 0.003, skyTop: hex("#566073"), skyBottom: hex("#a4adbb") };

/** Rain falling outside the window while the cloud route drags on. */
function stormRain(storm: number, t: number, out: Out) {
  if (storm < 0.15) return;
  for (let i = 0; i < 70; i++) {
    const fall = (t * 22 + rnd(i, 11) * 48) % 48;
    out.push({ p: [4 + rnd(i, 12) * 52, 46 - fall, -3 - rnd(i, 13) * 46], s: [0.22, 1.7 * storm, 0.22], c: hex("#9fb4ff"), e: 0.35 });
  }
}

export interface Shot {
  frame: Frame;
  head: V3 | null;
  laptopScreen: V3;
  pcScreen: V3;
}

export function shot(t: number, duration: number): Shot {
  const cubes: Cube[] = [];
  const { head } = scene(t, cubes);
  const cam = camera(t);
  // the weather follows the story: sunny, a storm while the cloud route drags on, sunny again
  const storm = span(t, 13, 15.5) * (1 - span(t, 35.2, 37.8));
  stormRain(storm, t, cubes);
  return {
    frame: {
      eye: cam.eye,
      look: cam.look,
      fov: cam.fov,
      cubes,
      light: lerp3(SUN.light, STORM.light, storm),
      fog: lerp3(SUN.fog, STORM.fog, storm),
      fogDensity: lerp(lerp(SUN.density, STORM.density, storm), 0.0032, span(t, 54.5, 57)),
      skyTop: lerp3(SUN.skyTop, STORM.skyTop, storm),
      skyBottom: lerp3(SUN.skyBottom, STORM.skyBottom, storm),
      fade: Math.min(1, t / 1.0, Math.max(0, (duration - t) / 1.2)),
      wipe: 0,
    },
    head,
    laptopScreen: ROOM.laptopScreen,
    pcScreen: [ROOM.monitor[0], ROOM.monitor[1], ROOM.monitor[2] + 1],
  };
}

// keep the compiler honest about helpers used only by some branches
void sub;
void N;
