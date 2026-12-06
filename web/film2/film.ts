// "Yon: it was never a cloud problem", a 60 s WebGL film. Every frame is a pure
// function of time, so the page can play it live (the soundtrack's clock drives
// it) and scripts/render-film.ts can render the same frames into an MP4.
//
// It reuses the voxel renderer and the player from web/film/ (engine.ts,
// player.ts); the room (world.ts), the story, camera and everything that moves
// (story.ts) and the 2D layer (overlay.ts) are its own. Plain WebGL, no library:
// this origin runs no third-party code. The music is scripts/film2_music.py
// (algorithmic, Python).
import timeline from "./timeline.json";
import { createEngine, meshVoxels, project } from "../film/engine";
import { boot, type Film } from "../film/player";
import { drawOverlay } from "./overlay";
import { shot } from "./story";
import { buildWorld, hidden, PAL } from "./world";

const W = timeline.width;
const H = timeline.height;
/** The pixel buffer: every "pixel" of the film is 3x3 at 1080p. */
const LOW: [number, number] = [640, 360];

function createFilm(glCanvas: HTMLCanvasElement, capCanvas: HTMLCanvasElement, opts: { preserve?: boolean } = {}): Film {
  const engine = createEngine(glCanvas, meshVoxels(buildWorld(), PAL, hidden), LOW, !!opts.preserve, 8);
  const ctx = capCanvas.getContext("2d")!;
  let scale = 1;
  const resize = (w0: number, h0: number) => {
    // The picture is a 640x360 pixel buffer scaled up, so more than 1080p adds
    // nothing but fill-rate: on a Retina screen the player asks for 2560 wide
    // and CSS scales the canvas the rest of the way.
    const k = Math.min(1, W / w0);
    const w = Math.round(w0 * k);
    const h = Math.round(h0 * k);
    engine.resize(w, h);
    capCanvas.width = w;
    capCanvas.height = h;
    scale = w / W;
  };
  resize(glCanvas.width || W, glCanvas.height || H);
  const render = (t: number) => {
    const s = shot(t, timeline.duration);
    const vp = engine.draw(s.frame);
    drawOverlay(ctx, t, scale, {
      head: s.head && project(vp, s.head, W, H),
      laptopScreen: project(vp, s.laptopScreen, W, H),
      pcScreen: project(vp, s.pcScreen, W, H),
    });
  };
  return { render, resize, duration: timeline.duration };
}

boot(createFilm, timeline);
