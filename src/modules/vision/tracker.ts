// Layer 4: Fast offline visual template tracker for Janus Vision.
// Captures a lightweight downsampled anchor patch next to each selected area
// (typically the "Diferença" label) and tracks it with Normalized Cross-Correlation
// if the panel scrolls or moves on screen.
import type { Box } from './screen';

export type AnchorTemplate = {
  /** Offset from the tracked value box [rx, ry] to the anchor patch [ax, ay] */
  ox: number;
  oy: number;
  /** Original pixel dimensions of the anchor patch */
  aw: number;
  ah: number;
  /** Downsample factor used for matching (2 = half resolution) */
  step: number;
  /** Downsampled template width & height */
  tw: number;
  th: number;
  /** Grayscale luminance samples (0..255) */
  data: number[];
};

const STEP = 2;

function toGrayscaleDownsampled(
  canvas: HTMLCanvasElement,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  step = STEP
): { tw: number; th: number; pixels: Uint8Array; variance: number } {
  const ctx = canvas.getContext('2d');
  if (!ctx || rw < step * 4 || rh < step * 3) {
    return { tw: 0, th: 0, pixels: new Uint8Array(0), variance: 0 };
  }
  const x0 = Math.max(0, Math.min(canvas.width - 1, Math.round(rx)));
  const y0 = Math.max(0, Math.min(canvas.height - 1, Math.round(ry)));
  const w = Math.max(1, Math.min(canvas.width - x0, Math.round(rw)));
  const h = Math.max(1, Math.min(canvas.height - y0, Math.round(rh)));
  const raw = ctx.getImageData(x0, y0, w, h).data;

  const tw = Math.floor(w / step);
  const th = Math.floor(h / step);
  const pixels = new Uint8Array(tw * th);
  let sum = 0;

  for (let ty = 0; ty < th; ty++) {
    const sy = ty * step;
    for (let tx = 0; tx < tw; tx++) {
      const sx = tx * step;
      const i = (sy * w + sx) * 4;
      const lum = Math.round(0.299 * raw[i] + 0.587 * raw[i + 1] + 0.114 * raw[i + 2]);
      pixels[ty * tw + tx] = lum;
      sum += lum;
    }
  }

  const n = pixels.length;
  if (!n) return { tw: 0, th: 0, pixels, variance: 0 };
  const mean = sum / n;
  let sq = 0;
  for (let i = 0; i < n; i++) {
    const diff = pixels[i] - mean;
    sq += diff * diff;
  }
  return { tw, th, pixels, variance: sq / n };
}

/**
 * Extracts the highest-contrast static anchor patch adjacent to the selected number box
 * (checking left label strip "Diferença" first, then top header strip).
 */
export function extractAnchorTemplate(source: HTMLCanvasElement, rect: Box): AnchorTemplate | null {
  const [rx, ry, rw, rh] = rect;
  const sw = source.width;
  const sh = source.height;

  const candidates: Box[] = [];

  // Candidate 1: Left strip (typically "Diferença:" label sitting right beside the number)
  const leftW = Math.min(92, rx);
  if (leftW >= 24) {
    const ax = Math.max(0, rx - leftW);
    const ay = Math.max(0, ry - 4);
    const ah = Math.min(sh - ay, Math.max(rh + 8, 18));
    candidates.push([ax, ay, leftW, ah]);
  }

  // Candidate 2: Top strip (in case "Diferença" is a column header directly above the number)
  const topH = Math.min(28, ry);
  if (topH >= 14) {
    const ax = Math.max(0, rx - 10);
    const ay = Math.max(0, ry - topH);
    const aw = Math.min(sw - ax, Math.max(rw + 20, 76));
    candidates.push([ax, ay, aw, topH]);
  }

  let best: { box: Box; tw: number; th: number; pixels: Uint8Array; variance: number } | null = null;

  for (const box of candidates) {
    const sample = toGrayscaleDownsampled(source, box[0], box[1], box[2], box[3], STEP);
    if (sample.tw >= 8 && sample.th >= 5 && sample.variance >= 140) {
      // Slight preference (1.15x) for left strip since "Diferença" is usually to the left
      const score = box === candidates[0] ? sample.variance * 1.15 : sample.variance;
      const bestScore = best ? best.variance : 0;
      if (!best || score > bestScore) {
        best = { box, ...sample };
      }
    }
  }

  if (!best) return null;

  return {
    ox: best.box[0] - rx,
    oy: best.box[1] - ry,
    aw: best.box[2],
    ah: best.box[3],
    step: STEP,
    tw: best.tw,
    th: best.th,
    data: Array.from(best.pixels)
  };
}

/**
 * Computes Normalized Cross-Correlation (NCC) between a template and a sub-patch
 * of a downsampled grayscale image at (x0, y0). Returns value in [-1, 1].
 */
function nccAt(
  img: Uint8Array,
  iw: number,
  x0: number,
  y0: number,
  tpl: number[],
  tw: number,
  th: number,
  tplMean: number,
  tplNorm: number
): number {
  const n = tw * th;
  let sumI = 0;
  for (let y = 0; y < th; y++) {
    const rowOff = (y0 + y) * iw + x0;
    for (let x = 0; x < tw; x++) {
      sumI += img[rowOff + x];
    }
  }
  const meanI = sumI / n;
  let dot = 0;
  let normI = 0;
  for (let y = 0; y < th; y++) {
    const rowOff = (y0 + y) * iw + x0;
    const tOff = y * tw;
    for (let x = 0; x < tw; x++) {
      const di = img[rowOff + x] - meanI;
      const dt = tpl[tOff + x] - tplMean;
      dot += di * dt;
      normI += di * di;
    }
  }
  const denom = Math.sqrt(normI) * tplNorm;
  return denom > 1e-6 ? dot / denom : 0;
}

function templateStats(tpl: number[]): { mean: number; norm: number } {
  let sum = 0;
  for (let i = 0; i < tpl.length; i++) sum += tpl[i];
  const mean = sum / Math.max(1, tpl.length);
  let sq = 0;
  for (let i = 0; i < tpl.length; i++) {
    const d = tpl[i] - mean;
    sq += d * d;
  }
  return { mean, norm: Math.sqrt(sq) };
}

/**
 * Checks whether the anchor template still matches at its expected location inside a canvas
 * captured at `captureOrigin = [cx, cy]`.
 */
export function scoreAnchorAtRect(
  canvas: HTMLCanvasElement,
  captureOrigin: [number, number],
  rect: Box,
  anchor: AnchorTemplate
): number {
  const ax = rect[0] + anchor.ox - captureOrigin[0];
  const ay = rect[1] + anchor.oy - captureOrigin[1];
  if (ax < 0 || ay < 0 || ax + anchor.aw > canvas.width || ay + anchor.ah > canvas.height) {
    return 0;
  }
  const sample = toGrayscaleDownsampled(canvas, ax, ay, anchor.aw, anchor.ah, anchor.step);
  if (sample.tw !== anchor.tw || sample.th !== anchor.th) return 0;
  const { mean, norm } = templateStats(anchor.data);
  if (norm < 1) return 0;
  return nccAt(sample.pixels, sample.tw, 0, 0, anchor.data, anchor.tw, anchor.th, mean, norm);
}

/**
 * Searches `searchCanvas` (whose top-left on the monitor is `searchOrigin`)
 * for the saved anchor template using coarse-to-fine NCC, returning the updated
 * value box `[newX, newY, w, h]` if a strong match is found.
 */
export function findTrackedRect(
  searchCanvas: HTMLCanvasElement,
  searchOrigin: [number, number],
  currentRect: Box,
  anchor: AnchorTemplate,
  monitorBounds: Box,
  minScore = 0.76
): { rect: Box; score: number } | null {
  const full = toGrayscaleDownsampled(
    searchCanvas,
    0,
    0,
    searchCanvas.width,
    searchCanvas.height,
    anchor.step
  );
  if (full.tw < anchor.tw || full.th < anchor.th) return null;

  const { mean, norm } = templateStats(anchor.data);
  if (norm < 1) return null;

  const maxX = full.tw - anchor.tw;
  const maxY = full.th - anchor.th;

  // Stage 1: Coarse search (stride 2 in downsampled space = 4px on screen)
  let bestScore = -1;
  let bestX = 0;
  let bestY = 0;
  const coarseStride = 2;

  for (let y = 0; y <= maxY; y += coarseStride) {
    for (let x = 0; x <= maxX; x += coarseStride) {
      const s = nccAt(full.pixels, full.tw, x, y, anchor.data, anchor.tw, anchor.th, mean, norm);
      if (s > bestScore) {
        bestScore = s;
        bestX = x;
        bestY = y;
      }
    }
  }

  if (bestScore < minScore - 0.14) return null;

  // Stage 2: Fine search around coarse peak (stride 1 in downsampled space = 2px on screen)
  const xStart = Math.max(0, bestX - coarseStride);
  const xEnd = Math.min(maxX, bestX + coarseStride);
  const yStart = Math.max(0, bestY - coarseStride);
  const yEnd = Math.min(maxY, bestY + coarseStride);

  for (let y = yStart; y <= yEnd; y++) {
    for (let x = xStart; x <= xEnd; x++) {
      const s = nccAt(full.pixels, full.tw, x, y, anchor.data, anchor.tw, anchor.th, mean, norm);
      if (s > bestScore) {
        bestScore = s;
        bestX = x;
        bestY = y;
      }
    }
  }

  if (bestScore < minScore) return null;

  const foundAnchorX = searchOrigin[0] + bestX * anchor.step;
  const foundAnchorY = searchOrigin[1] + bestY * anchor.step;
  const newX = Math.max(0, Math.min(monitorBounds[2] - currentRect[2], Math.round(foundAnchorX - anchor.ox)));
  const newY = Math.max(0, Math.min(monitorBounds[3] - currentRect[3], Math.round(foundAnchorY - anchor.oy)));

  return {
    rect: [newX, newY, currentRect[2], currentRect[3]],
    score: bestScore
  };
}

/**
 * Computes the bounding box covering both a value rect and its anchor patch.
 */
export function unionWithAnchor(rect: Box, anchor: AnchorTemplate | null, monitorBounds: Box): Box {
  if (!anchor) return rect;
  const x1 = Math.max(0, Math.min(rect[0], rect[0] + anchor.ox));
  const y1 = Math.max(0, Math.min(rect[1], rect[1] + anchor.oy));
  const x2 = Math.min(monitorBounds[2], Math.max(rect[0] + rect[2], rect[0] + anchor.ox + anchor.aw));
  const y2 = Math.min(monitorBounds[3], Math.max(rect[1] + rect[3], rect[1] + anchor.oy + anchor.ah));
  return [x1, y1, Math.max(1, x2 - x1), Math.max(1, y2 - y1)];
}

/**
 * Computes a local search window around the current anchor position, clamped to monitor bounds.
 */
export function buildSearchWindow(rect: Box, anchor: AnchorTemplate, monitorBounds: Box, padX = 160, padY = 280): Box {
  const ax = rect[0] + anchor.ox;
  const ay = rect[1] + anchor.oy;
  const x1 = Math.max(0, Math.round(ax - padX));
  const y1 = Math.max(0, Math.round(ay - padY));
  const x2 = Math.min(monitorBounds[2], Math.round(ax + anchor.aw + padX));
  const y2 = Math.min(monitorBounds[3], Math.round(ay + anchor.ah + padY));
  return [x1, y1, Math.max(anchor.aw, x2 - x1), Math.max(anchor.ah, y2 - y1)];
}
