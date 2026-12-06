// The 2D layer on top of the voxel picture: a pixel-art layer (the clock,
// thought bubbles, chat, the cloud-drive window, the Yon window, the Accept
// dialog) drawn at half resolution and scaled up with smoothing off, plus
// crisp stickers and the closing line. A pure function of time: no timers, no
// randomness. Yon's own UI is drawn the way the app is: flat, square, ink edges,
// and the marigold only on the thing being tossed.
import timeline from "./timeline.json";
import { T, progress } from "./beats";

export type P = [number, number] | null; // a point in 1920x1080 design px, or null if off screen
export interface Anchors {
  head: P;
  laptopScreen: P;
  pcScreen: P;
}

const W = 1920;
const H = 1080;
const LW = 960;
const LH = 540;
const INK = "#16181d";
const PAPER = "#fbfaf6";
const MARI = "#fedd00";
const RED = "#e5594b";
const GREEN = "#3fae6b";
const BLUE = "#5b7cff";
const MUTED = "#6b6f7a";
const LINE = "#d9dce3";
const FONT = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", "SF Pro Text", "Noto Sans Thai", sans-serif';

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
const eOut = (u: number) => 1 - (1 - u) ** 3;
const eInOut = (u: number) => (u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2);
const eBack = (u: number) => 1 + 2.70158 * (u - 1) ** 3 + 1.70158 * (u - 1) ** 2;
const pop = (t: number, t0: number) => {
  const u = clamp((t - t0) / 0.25);
  if (u <= 0) return 0;
  return u < 0.6 ? 1.1 * eOut(u / 0.6) : 1.1 - 0.1 * eInOut((u - 0.6) / 0.4);
};
const fadeOut = (t: number, end: number, d = 0.2) => clamp((end - t) / d);

// ---------- drawing on the low-res layer ----------
let g: CanvasRenderingContext2D;
let low: HTMLCanvasElement | null = null;

const rect = (x: number, y: number, w: number, h: number, col: string) => {
  g.fillStyle = col;
  g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
};
/** Flat square with an ink edge. */
const sq = (x: number, y: number, w: number, h: number, fill = PAPER, line = INK, b = 2) => {
  rect(x, y, w, h, line);
  rect(x + b, y + b, w - 2 * b, h - 2 * b, fill);
};
const disc = (cx: number, cy: number, r: number, col: string) => {
  for (let dy = -r; dy <= r; dy++) {
    const hw = Math.floor(Math.sqrt(r * r + r - dy * dy));
    rect(cx - hw, cy + dy, 2 * hw + 1, 1, col);
  }
};
const font = (px: number, bold: boolean) => `${bold ? 700 : 400} ${px}px ${FONT}`;
function txt(s: string, x: number, y: number, px: number, col: string, bold = false, al: CanvasTextAlign = "left") {
  g.font = font(px, bold);
  g.fillStyle = col;
  g.textAlign = al;
  g.textBaseline = "alphabetic";
  g.fillText(s, Math.round(x), Math.round(y));
}
function tw(s: string, px: number, bold = false) {
  g.font = font(px, bold);
  return g.measureText(s).width;
}
function wrap(s: string, px: number, maxW: number, bold: boolean) {
  const lines: string[] = [];
  let cur = "";
  for (const word of s.split(" ")) {
    const next = cur ? `${cur} ${word}` : word;
    if (cur && tw(next, px, bold) > maxW) {
      lines.push(cur);
      cur = word;
    } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}
function about(cx: number, cy: number, s: number) {
  g.translate(cx, cy);
  g.scale(s, s);
  g.translate(-cx, -cy);
}
/** A dashed square: the app's "searching" mark. */
function dashed(x: number, y: number, s: number, col: string) {
  const d = 4;
  for (let i = 0; i < s; i += d * 2) {
    const l = Math.min(d, s - i);
    rect(x + i, y, l, 2, col);
    rect(x + i, y + s - 2, l, 2, col);
    rect(x, y + i, 2, l, col);
    rect(x + s - 2, y + i, 2, l, col);
  }
}

function folderIcon(x: number, y: number, s = 1) {
  rect(x, y + 2 * s, 14 * s, 11 * s, INK);
  rect(x, y, 6 * s, 4 * s, INK);
  rect(x + 2 * s, y + 4 * s, 10 * s, 7 * s, MARI);
  rect(x + 2 * s, y + 2 * s, 3 * s, 2 * s, MARI);
}
function cloudIcon(x: number, y: number, col: string, edge = INK) {
  for (const [grow, c] of [[2, edge], [0, col]] as const) {
    disc(x + 6, y + 9, 4 + grow, c);
    disc(x + 12, y + 6, 5 + grow, c);
    disc(x + 18, y + 9, 4 + grow, c);
    rect(x + 6 - grow, y + 9, 12 + 2 * grow, 4 + grow, c);
  }
}

// ---------- the clock ----------
function clockMinutes(t: number) {
  // The race: the minutes speed up (u^p), and the soundtrack ticks on every
  // minute it turns (scripts/film2_music.py reads the same numbers).
  const r = timeline.race;
  if (t >= r.t0 && t <= r.t1) return r.m0 + (r.m1 - r.m0) * ((t - r.t0) / (r.t1 - r.t0)) ** r.p;
  const k = timeline.clock;
  if (t <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) {
    if (t <= k[i][0]) {
      const u = (t - k[i - 1][0]) / (k[i][0] - k[i - 1][0]);
      return lerp(k[i - 1][1], k[i][1], u);
    }
  }
  return k[k.length - 1][1];
}
function hud(t: number) {
  const a = pop(t, 0.4) * fadeOut(t, 54.4, 0.8);
  if (a <= 0.01) return;
  const m = Math.floor(clockMinutes(t));
  const spare = timeline.due - m;
  const panic = t > 17 && t < 30 && Math.floor(t * 2) % 2 === 0;
  const done = t >= T.check;
  g.save();
  about(14, 12, Math.min(1, a));
  g.globalAlpha = Math.min(1, a);
  sq(12, 10, 104, 36, PAPER, panic ? RED : INK);
  txt(`11:${String(m).padStart(2, "0")} AM`, 22, 28, 15, panic ? RED : INK, true);
  if (done) txt(`${spare} min to spare`, 22, 41, 9, GREEN, true);
  else txt(`due 11:${timeline.due} AM`, 22, 41, 9, MUTED, true);
  g.restore();
}

// ---------- thought bubbles ----------
type Thought = (typeof timeline.thoughts)[number];

function icon(kind: string, x: number, y: number) {
  if (kind === "ssd") {
    rect(x, y + 6, 26, 18, INK);
    rect(x + 2, y + 8, 22, 14, "#c9ccd3");
    rect(x + 5, y + 11, 10, 4, INK);
    rect(x + 20, y + 17, 2, 2, GREEN);
  } else if (kind === "clock") {
    disc(x + 13, y + 15, 11, INK);
    disc(x + 13, y + 15, 9, PAPER);
    rect(x + 12, y + 8, 2, 8, INK);
    rect(x + 12, y + 15, 7, 2, RED);
  } else {
    cloudIcon(x + 1, y + 5, "#cfd6ea");
    rect(x + 12, y + 20, 3, 7, INK);
    rect(x + 9, y + 24, 9, 2, INK);
    rect(x + 10, y + 26, 7, 2, INK);
  }
}
function scribble(x: number, y: number, u: number) {
  const strokes: [number, number, number, number, number][] = [
    [x - 3, y - 3, x + 31, y + 31, clamp(u * 2)],
    [x + 31, y - 3, x - 3, y + 31, clamp(u * 2 - 1)],
  ];
  for (const [size, col] of [[6, INK], [4, RED]] as const)
    for (const [x0, y0, x1, y1, p] of strokes) {
      const n = Math.ceil(p * 26);
      for (let i = 0; i <= n; i++) rect(lerp(x0, x1, i / 26) - size / 2, lerp(y0, y1, i / 26) - size / 2, size, size, col);
    }
}
function thought(th: Thought, head: [number, number], t: number) {
  if (t < th.t || t >= th.until) return;
  const px = 11;
  const lines = wrap(th.text, px, 150, true);
  const textW = Math.max(...lines.map((l) => tw(l, px, true)));
  const w = Math.round(44 + textW + 12);
  const h = Math.max(44, 16 + lines.length * 14);
  const hx = head[0] / 2;
  const hy = head[1] / 2;
  // to the left of her head: the cloud-drive and Yon windows sit to its right
  const x = Math.round(Math.max(8, Math.min(hx - w - 2, LW - w - 8)));
  const y = Math.round(Math.max(8, hy - 28 - h));
  const s = pop(t, th.t);
  if (s <= 0.01) return;
  g.save();
  g.globalAlpha = fadeOut(t, th.until);
  about(hx, hy - 8, s);
  // the little trail of dots from her head
  [[0.1, 4], [0.5, 3], [0.9, 2]].forEach(([k, r]) => {
    const dx = Math.round(lerp(Math.min(x + w - 10, hx - 8), hx - 2, 1 - k));
    const dy = Math.round(lerp(y + h + 4, hy - 6, 1 - k));
    disc(dx, dy, r, INK);
    disc(dx, dy, r - 1, PAPER);
  });
  sq(x, y, w, h);
  icon(th.icon, x + 8, y + Math.round((h - 30) / 2));
  lines.forEach((l, i) => txt(l, x + 44, y + 17 + i * 14, px, INK, true));
  if (th.cross > 0) {
    const u = clamp((t - th.cross) / 0.3);
    if (u > 0) {
      scribble(x + 8, y + Math.round((h - 30) / 2), u);
      lines.forEach((l, i) => rect(x + 44, y + 13 + i * 14, tw(l, px, true) * u, 2, RED));
    }
  }
  g.restore();
}

// ---------- the cloud drive window ----------
function windowFrame(cx: number, cy: number, w: number, h: number, title: string, a: number, titleX = 24) {
  const x = Math.round(clamp(cx - w / 2, 6, LW - w - 6));
  const y = Math.round(clamp(cy - h / 2, 6, LH - h - 6));
  g.save();
  g.globalAlpha = Math.min(1, a);
  about(x + w / 2, y + h / 2, Math.min(1.08, a));
  rect(x + 3, y + 4, w, h, "rgba(0,0,0,0.28)");
  sq(x, y, w, h);
  rect(x + 2, y + 2, w - 4, 15, INK);
  txt(title, x + titleX, y + 13, 9, PAPER, true);
  return { x, y };
}

function driveWindow(t: number, at: [number, number]) {
  const t0 = 12.6;
  const t1 = 29.8;
  if (t < t0 || t >= t1) return;
  const a = pop(t, t0) * fadeOut(t, t1, 0.3);
  const { x, y } = windowFrame(at[0] + 26, at[1] - 34, 214, 124, "my drive", a, 32);
  cloudIcon(x + 4, y + 1, "#cfd6ea", "#8a94b8");
  // storage
  txt("storage", x + 10, y + 32, 8, MUTED);
  sq(x + 10, y + 36, 194, 10, PAPER, INK, 1);
  txt("15 GB free", x + 204, y + 32, 8, INK, true, "right");
  // the file
  folderIcon(x + 10, y + 54, 1);
  txt("FINAL_final_v7", x + 30, y + 64, 9, INK, true);
  txt("24 GB", x + 204, y + 64, 9, INK, true, "right");
  if (t < 14.5) {
    txt("checking" + ".".repeat(1 + (Math.floor(t * 3) % 3)), x + 10, y + 92, 9, MUTED);
  } else if (t < 16.5) {
    const j = Math.round(Math.sin(t * 60) * 2 * fadeOut(t, 16.5, 1.8) * clamp((t - 14.5) * 6));
    rect(x + 10 + j, y + 76, 194, 22, RED);
    txt("not enough space", x + 107 + j, y + 91, 10, PAPER, true, "center");
  } else {
    txt("split into 2 parts. fine.", x + 10, y + 82, 9, INK, true);
    const f = 0.03 + (t - 16.6) * 0.0035;
    sq(x + 10, y + 87, 194, 11, PAPER, INK, 1);
    rect(x + 11, y + 88, Math.max(1, 192 * f), 9, "#7a8cc8");
    txt(`part 1 of 2 · ${Math.floor(f * 100)}%`, x + 10, y + 112, 8, INK, true);
    txt("about 3 h 40 min left", x + 204, y + 112, 8, RED, true, "right");
  }
  g.restore();
}

// ---------- the Yon window ----------
function yonWindow(t: number, at: [number, number]) {
  const t0 = T.open;
  const t1 = 40.7;
  if (t < t0 || t >= t1) return;
  const a = pop(t, t0) * fadeOut(t, t1, 0.4);
  const w = 214;
  const h = 126;
  const { x, y } = windowFrame(at[0] + 26, at[1] - 34, w, h, "Yon", a);
  rect(x + 8, y + 5, 9, 9, MARI);
  rect(x + 8, y + 5, 9, 1, INK);
  rect(x + 8, y + 13, 9, 1, INK);
  rect(x + 8, y + 5, 1, 9, INK);
  rect(x + 16, y + 5, 1, 9, INK);
  txt("nearby", x + 12, y + 32, 8, MUTED);

  const cx = x + w / 2 + 10;
  const cy = y + 70;
  const S = 46;
  if (t < T.found) {
    const k = 1 + 0.06 * Math.sin(t * 4);
    const s = Math.round(S * k);
    dashed(Math.round(cx - s / 2), Math.round(cy - s / 2), s, INK);
    txt("looking…", cx, cy + S / 2 + 14, 9, MUTED, true, "center");
  } else {
    const k = pop(t, T.found);
    const hover = t > 38.9 && t < T.drop + 0.1;
    g.save();
    about(cx, cy, k);
    sq(cx - S / 2, cy - S / 2, S, S, hover ? MARI : PAPER, INK, 2);
    if (hover) {
      const r = S + 8;
      const rx = cx - r / 2;
      const ry = cy - r / 2;
      rect(rx, ry, r, 1, INK);
      rect(rx, ry + r - 1, r, 1, INK);
      rect(rx, ry, 1, r, INK);
      rect(rx + r - 1, ry, 1, r, INK);
    }
    txt("DP", cx, cy + 6, 16, INK, true, "center");
    // the strip along the tile's bottom edge: waiting
    if (t >= T.drop) {
      rect(cx - S / 2, cy + S / 2 - 6, S, 6, INK);
      rect(cx - S / 2 + 2, cy + S / 2 - 4, 4 + 2 * Math.round(((t * 2) % 1) * 6), 2, MARI);
    }
    g.restore();
    txt(t >= T.drop ? "waiting for dorm pc…" : "dorm pc", cx, cy + S / 2 + 14, 9, t >= T.drop ? INK : MUTED, true, "center");
  }
  // the dragged folder chip
  if (t >= 38.1 && t < T.drop) {
    const u = eInOut(clamp((t - 38.3) / 0.9));
    const px = lerp(x + 28, cx - 8, u);
    const py = lerp(y + 62, cy - 8, u) + Math.sin(u * Math.PI) * -6;
    rect(px - 1, py + 15, 18, 3, "rgba(0,0,0,0.25)");
    folderIcon(px, py, 1);
    cursor(px + 12, py + 10);
  }
  g.restore();
}

// ---------- the PC's dialog ----------
function cursor(x: number, y: number) {
  const art = ["X..........", "XX.........", "XPX........", "XPPX.......", "XPPPX......", "XPPPPX.....", "XPPPPPX....", "XPPPPPPX...", "XPPPPPPPX..", "XPPPPPPPPX.", "XPPPPPXXXXX", "XPPXPPX....", "XPX.XPPX...", "XX..XPPX...", "X....XPPX..", ".....XXX..."];
  art.forEach((row, r) => [...row].forEach((ch, c) => ch !== "." && rect(x + c, y + r, 1, 1, ch === "X" ? INK : PAPER)));
}

function pcDialog(t: number, at: [number, number]) {
  const t0 = T.dialog;
  const t1 = T.check + 3.3;
  if (t < t0 || t >= t1) return;
  const w = 224;
  const h = 116;
  const x = Math.round(clamp(at[0] - w / 2, 4, LW - w - 4));
  const y = Math.round(Math.max(4, at[1] - h / 2));
  const bw = 96;
  const bh = 20;
  const bx = x + w - 10 - bw;
  const by = y + h - 28;
  const pressed = t >= T.click && t < T.click + 0.12 ? 1 : 0;
  g.save();
  g.globalAlpha = fadeOut(t, t1, 0.4);
  about(x + w / 2, y + h / 2, pop(t, t0));
  rect(x + 3, y + 4, w, h, "rgba(0,0,0,0.28)");
  sq(x, y, w, h);
  g.save();
  const phase = t < T.click + 0.3 ? 0 : t < T.check ? 1 : 2;
  if (phase > 0) g.globalAlpha *= clamp((t - (phase === 1 ? T.click + 0.3 : T.check)) / 0.12);
  if (phase === 0) {
    txt("my macbook", x + 12, y + 20, 11, INK, true);
    txt("wants to send you a folder", x + 12, y + 33, 10, MUTED);
    sq(x + 10, y + 42, w - 20, 24, PAPER, LINE, 1);
    folderIcon(x + 16, y + 48, 1);
    txt("FINAL_final_v7 · 24 GB · 126 files", x + 36, y + 58, 9, INK, true);
    sq(x + 10, by, bw, bh, PAPER, INK, 2);
    txt("Decline", x + 10 + bw / 2, by + 14, 10, INK, true, "center");
    rect(bx + 2, by + 2, bw, bh, INK);
    sq(bx, by + pressed * 2, bw, bh, MARI, INK, 2);
    txt("Accept", bx + bw / 2, by + 14 + pressed * 2, 10, INK, true, "center");
  } else if (phase === 1) {
    const p = progress(t);
    txt("Receiving FINAL_final_v7", x + 12, y + 24, 11, INK, true);
    txt("from my macbook", x + 12, y + 38, 9, MUTED);
    sq(x + 10, y + 48, w - 20, 18, PAPER, INK, 2);
    rect(x + 12, y + 50, Math.max(0, (w - 24) * p), 14, MARI);
    rect(x + 12, y + 50, Math.max(0, (w - 24) * p), 1, INK);
    rect(x + 12, y + 63, Math.max(0, (w - 24) * p), 1, INK);
    txt(`${Math.round(p * 100)}%`, x + 12, y + 92, 12, INK, true);
    txt(`${(24 * p).toFixed(1)} / 24 GB`, x + w - 12, y + 92, 10, MUTED, true, "right");
  } else {
    const k = pop(t, T.check);
    g.save();
    about(x + 30, y + h / 2, k);
    sq(x + 14, y + h / 2 - 16, 32, 32, GREEN, INK, 2);
    [[-7, 0], [-5, 2], [-3, 4], [-1, 2], [1, 0], [3, -2], [5, -4], [7, -6]].forEach(([dx, dy]) => rect(x + 30 + dx - 1, y + h / 2 + dy - 1, 3, 3, PAPER));
    g.restore();
    txt("Saved to Downloads/Yon", x + 56, y + h / 2 - 3, 11, INK, true);
    txt("FINAL_final_v7 · 24 GB · verified", x + 56, y + h / 2 + 13, 9, MUTED, true);
  }
  g.restore();
  // the cursor travelling to Accept
  if (phase === 0 && t > t0 + 0.4) {
    const u = eInOut(clamp((t - (t0 + 0.4)) / (T.click - 0.2 - t0 - 0.4)));
    cursor(Math.round(lerp(bx + bw + 40, bx + bw / 2 + 4, u)), Math.round(lerp(by + 90, by + 8 + pressed * 2, u)));
  }
  g.restore();
}

// ---------- chat ----------
/** The thread on her phone while she waits (everything before the toss). */
function chatPanel(t: number) {
  const msgs = timeline.chat.filter((m) => m.t < 40);
  const t0 = msgs[0].t;
  const t1 = 35.9;
  if (t < t0 || t >= t1) return;
  const w = 206;
  const bubbleH = (m: (typeof msgs)[number]) => wrap(m.text, 10, w - 66, true).length * 13 + 10;
  const h = 44 + msgs.reduce((n, m) => n + bubbleH(m) + 8, 0);
  const slide = eBack(clamp((t - t0) / 0.5)) * (1 - eInOut(clamp((t - (t1 - 0.5)) / 0.5)));
  const x = Math.round(LW - 12 - w * slide);
  const y = 44;
  rect(x + 3, y + 4, w, h, "rgba(0,0,0,0.3)");
  sq(x, y, w, h, "#eef0f5", INK, 2);
  rect(x + 2, y + 2, w - 4, 28, INK);
  sq(x + 8, y + 6, 20, 20, BLUE, PAPER, 1);
  txt("M", x + 18, y + 21, 12, PAPER, true, "center");
  txt("maya", x + 36, y + 17, 11, PAPER, true);
  rect(x + 36, y + 21, 5, 5, GREEN);
  txt("online", x + 44, y + 26, 8, "#b9bfcc");
  let cy = y + 40;
  for (const m of msgs) {
    const u = clamp((t - m.t) / 0.3);
    if (u <= 0) continue;
    const px = 10;
    const lines = wrap(m.text, px, w - 66, true);
    const bw = Math.ceil(Math.max(...lines.map((l) => tw(l, px, true)))) + 16;
    const bh = lines.length * 13 + 10;
    const me = m.from === "me";
    const bx = me ? x + w - 10 - bw : x + 10;
    g.save();
    g.globalAlpha = u;
    about(me ? bx + bw : bx, cy + bh, Math.min(1.08, eBack(u)));
    sq(bx, cy, bw, bh, me ? BLUE : PAPER, INK, 2);
    lines.forEach((l, i) => txt(l, bx + 8, cy + 14 + i * 13, px, me ? PAPER : INK, true));
    g.restore();
    cy += bh + 8;
  }
  if (t > msgs[msgs.length - 1].t + 0.2) return;
  // typing dots while the next message is on its way
  const nxt = msgs.find((m) => m.t > t);
  if (nxt && nxt.from === "friend" && nxt.t - t < 1.1) {
    sq(x + 10, cy, 38, 18, PAPER, INK, 2);
    for (let i = 0; i < 3; i++) rect(x + 18 + i * 8, cy + 7 - Math.round(Math.max(0, Math.sin(t * 9 - i)) * 3), 4, 4, MUTED);
  }
}

/** A message sent later: a blue bubble pops at the bottom right. */
function chat(t: number) {
  for (const m of timeline.chat) {
    if (m.t < 40) continue;
    const u = clamp((t - m.t) / 0.4);
    const until = m.t + 2.4;
    if (u <= 0 || t >= until) continue;
    g.save();
    g.globalAlpha = Math.min(clamp(u * 3), fadeOut(t, until, 0.25));
    const px = 14;
    const w = Math.ceil(tw(m.text, px, true)) + 28;
    const h = 34;
    const x = 920 - w;
    const y = 320 + (1 - eBack(u)) * 60;
    rect(x + 2, y + 3, w, h, "rgba(0,0,0,0.28)");
    sq(x, y, w, h, BLUE, INK, 2);
    txt(m.text, x + 14, y + 22, px, PAPER, true);
    g.restore();
  }
}

// ---------- the pixel layer ----------
function pixelLayer(t: number, a: Anchors) {
  hud(t);
  if (a.head) for (const th of timeline.thoughts) thought(th, a.head, t);
  const L: [number, number] | null = a.laptopScreen && [a.laptopScreen[0] / 2, a.laptopScreen[1] / 2];
  if (L) {
    driveWindow(t, L);
    yonWindow(t, L);
  }
  if (a.pcScreen) pcDialog(t, [a.pcScreen[0] / 2, a.pcScreen[1] / 2]);
  chatPanel(t);
  chat(t);
}

// ---------- crisp text ----------
/** The narration: a big line and a smaller one under it, over a dark band. */
function captions(ctx: CanvasRenderingContext2D, t: number) {
  const c = timeline.captions.find((s) => t >= s.t && t < s.until);
  if (!c) return;
  const k = Math.min(clamp((t - c.t) / 0.5), clamp((c.until - t) / 0.4));
  if (k <= 0) return;
  ctx.save();
  ctx.globalAlpha = k;
  const band = ctx.createLinearGradient(0, H - 300, 0, H);
  band.addColorStop(0, "rgba(12,13,17,0)");
  band.addColorStop(0.45, "rgba(12,13,17,0.7)");
  band.addColorStop(1, "rgba(12,13,17,0.85)");
  ctx.fillStyle = band;
  ctx.fillRect(0, H - 300, W, 300);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  const rise = (1 - clamp((t - c.t) / 0.5)) * 12;
  ctx.fillStyle = "#eceef2";
  ctx.font = `700 64px ${FONT}`;
  ctx.fillText(c.caption, W / 2, H - 150 + rise);
  ctx.fillStyle = "#b9bfcc";
  ctx.font = `400 30px ${FONT}`;
  ctx.fillText(c.sub, W / 2, H - 94 + rise);
  ctx.restore();
}

function outro(ctx: CanvasRenderingContext2D, t: number) {
  const o = timeline.outro;
  const u = clamp((t - o.t) / 0.8);
  if (u <= 0) return;
  ctx.save();
  ctx.globalAlpha = u;
  const grad = ctx.createLinearGradient(0, H - 300, 0, H);
  grad.addColorStop(0, "rgba(7,10,34,0)");
  grad.addColorStop(1, "rgba(7,10,34,0.75)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, H - 300, W, 300);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = PAPER;
  ctx.font = `700 60px ${FONT}`;
  ctx.fillText(o.line, W / 2, H - 150 + (1 - u) * 12);
  ctx.fillStyle = "#b9bfcc";
  ctx.font = `400 30px ${FONT}`;
  ctx.fillText(o.sub, W / 2, H - 96 + (1 - u) * 12);
  ctx.restore();
}

export function drawOverlay(ctx: CanvasRenderingContext2D, t: number, scale: number, a: Anchors) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  const fade = clamp(Math.min(t / 1.0, (timeline.duration - t) / 1.2));
  if (fade <= 0) return;
  if (!low) {
    low = document.createElement("canvas");
    low.width = LW;
    low.height = LH;
  }
  g = low.getContext("2d")!;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1;
  g.clearRect(0, 0, LW, LH);
  g.imageSmoothingEnabled = false;
  pixelLayer(t, a);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.globalAlpha = fade;
  ctx.drawImage(low, 0, 0, LW, LH, 0, 0, W * scale, H * scale);
  ctx.restore();
  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.globalAlpha = fade;
  captions(ctx, t);
  outro(ctx, t);
  ctx.restore();
}
