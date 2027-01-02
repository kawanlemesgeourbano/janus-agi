import { createWorker, OEM, PSM } from 'tesseract.js';
import { extractSignedNumberFromText } from './vision-utils.mjs';

let engine: ReturnType<typeof createWorker> | undefined;

async function init() {
  const dir = new URL('./vision/', document.baseURI).href;
  const worker = await createWorker('eng', OEM.LSTM_ONLY, {
    workerPath: dir + 'worker.min.js',
    workerBlobURL: false,
    corePath: dir + 'core.wasm.js',
    langPath: dir.slice(0, -1),
    cacheMethod: 'none',
    errorHandler: () => {}
  });
  await worker.setParameters({
    tessedit_char_whitelist: '-+0123456789,. :aAbBcCdDeEfFgGiIlLmMnNoOpPrRsStTuU',
    tessedit_pageseg_mode: PSM.SINGLE_LINE,
    user_defined_dpi: '300'
  });
  return worker;
}

export function stopOCR() {
  const worker = engine;
  engine = undefined;
  void worker?.then((w) => w.terminate()).catch(() => {});
}

function isDarkBackground(pixels: Uint8ClampedArray, w: number, h: number): boolean {
  let sum = 0;
  let count = 0;
  for (let x = 0; x < w; x++) {
    for (const y of [0, h - 1]) {
      const i = (y * w + x) * 4;
      sum += (pixels[i] + pixels[i + 1] + pixels[i + 2]) / 3;
      count++;
    }
  }
  return count > 0 && sum / count < 120;
}

function normalizeToLightCanvas(source: HTMLCanvasElement): HTMLCanvasElement {
  const w = source.width;
  const h = source.height;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d')!;
  ctx.drawImage(source, 0, 0);
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  if (isDarkBackground(d, w, h)) {
    for (let i = 0; i < d.length; i += 4) {
      d[i] = 255 - d[i];
      d[i + 1] = 255 - d[i + 1];
      d[i + 2] = 255 - d[i + 2];
    }
    ctx.putImageData(img, 0, 0);
  }
  return out;
}

/**
 * If the crop contains a left text label (e.g. "Diferença") separated by a
 * whitespace gap from the numeric value on the right, isolate the rightmost
 * ink segment so minus-sign stroke detection & OCR focus strictly on the number.
 */
function isolateRightNumericTail(lightCanvas: HTMLCanvasElement): HTMLCanvasElement | null {
  const w = lightCanvas.width;
  const h = lightCanvas.height;
  if (w < 44) return null;
  const pixels = lightCanvas.getContext('2d')!.getImageData(0, 0, w, h).data;

  const colHasInk = new Uint8Array(w);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      const i = (y * w + x) * 4;
      if (Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) < 175) {
        colHasInk[x] = 1;
        break;
      }
    }
  }

  // Find ink runs from left to right
  const runs: [number, number][] = [];
  let runStart = -1;
  for (let x = 0; x < w; x++) {
    if (colHasInk[x] && runStart < 0) runStart = x;
    if (!colHasInk[x] && runStart >= 0) {
      runs.push([runStart, x - 1]);
      runStart = -1;
    }
  }
  if (runStart >= 0) runs.push([runStart, w - 1]);
  if (runs.length < 2) return null;

  // Look for a clear horizontal gap (>= max(6, h*0.35) px) separating a label on the left from a number on the right
  const gapThreshold = Math.max(6, Math.round(h * 0.35));
  let splitX = -1;
  for (let i = runs.length - 1; i >= 1; i--) {
    const gap = runs[i][0] - runs[i - 1][1] - 1;
    if (gap >= gapThreshold) {
      const leftWidth = runs[i - 1][1] - runs[0][0];
      const rightWidth = runs[runs.length - 1][1] - runs[i][0];
      if (leftWidth >= 14 && rightWidth >= 12) {
        splitX = Math.max(0, runs[i][0] - 3);
        break;
      }
    }
  }

  if (splitX <= 0) return null;
  const tailW = w - splitX;
  const tail = document.createElement('canvas');
  tail.width = tailW;
  tail.height = h;
  tail.getContext('2d')!.drawImage(lightCanvas, -splitX, 0);
  return tail;
}

function detectLeadingMinus(canvas: HTMLCanvasElement): { hasMinus: boolean; endX: number } {
  const w = canvas.width;
  const h = canvas.height;
  const pixels = canvas.getContext('2d')!.getImageData(0, 0, w, h).data;
  let start = -1;
  let end = -1;
  let top = h;
  let bottom = -1;
  for (let x = 0; x < w; x++) {
    let ink = false;
    for (let y = 0; y < h; y++) {
      const i = (y * w + x) * 4;
      if (Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) < 175) {
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
        ink = true;
      }
    }
    if (ink && start < 0) start = x;
    if (!ink && start >= 0) {
      end = x;
      break;
    }
  }
  const strokeW = end - start;
  const strokeH = bottom - top + 1;
  const hasMinus =
    start >= 0 &&
    end > start &&
    strokeW >= 2 &&
    strokeW <= Math.max(14, h * 0.9) &&
    strokeW >= 1.35 * strokeH &&
    top > 0 &&
    bottom < h - 1;
  return { hasMinus, endX: end };
}

async function recognizeCanvas(
  w: Awaited<ReturnType<typeof createWorker>>,
  source: HTMLCanvasElement,
  thresholds: number[]
): Promise<[string, number][]> {
  const { hasMinus, endX } = detectLeadingMinus(source);
  const results: [string, number][] = [];

  for (const threshold of thresholds) {
    const canvas = document.createElement('canvas');
    const scale = Math.max(2, Math.min(8, Math.floor(140 / Math.max(1, source.height))));
    canvas.width = source.width * scale + 40;
    canvas.height = source.height * scale + 40;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 20, 20, canvas.width - 40, canvas.height - 40);
    if (hasMinus) {
      ctx.fillRect(0, 0, 20 + endX * scale, canvas.height);
    }
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i] = d[i + 1] = d[i + 2] = Math.min(d[i], d[i + 1], d[i + 2]) < threshold ? 0 : 255;
    }
    ctx.putImageData(img, 0, 0);
    const { data } = await w.recognize(canvas);
    const raw = data.text.trim();
    const parsed = extractSignedNumberFromText(raw);
    if (parsed.formatted) {
      const value = hasMinus && !parsed.formatted.startsWith('-') ? `-${parsed.formatted}` : parsed.formatted;
      results.push([value, data.confidence]);
    } else if (parsed.isZero) {
      results.push(['0,00', data.confidence]);
    } else {
      results.push([(hasMinus ? '-' : '') + raw, data.confidence]);
    }
  }

  return results;
}

export async function recognize(source: HTMLCanvasElement) {
  const w = await (engine ??= init());
  const light = normalizeToLightCanvas(source);

  // If the crop accidentally includes "Diferença" on the left separated by a gap,
  // prioritize reading the isolated numeric tail on the right first.
  const tail = isolateRightNumericTail(light);
  if (tail) {
    const tailResults = await recognizeCanvas(w, tail, [165, 195, 135]);
    const validTail = tailResults.filter(([s, conf]) => {
      const p = extractSignedNumberFromText(s);
      return (p.formatted || p.isZero) && conf >= 58;
    });
    if (validTail.length >= 2) {
      return tailResults;
    }
  }

  return recognizeCanvas(w, light, [165, 195, 135]);
}

export type OcrLocatedItem = {
  text: string;
  bbox: { x0: number; y0: number; x1: number; y1: number };
  confidence: number;
  kind: 'line' | 'word';
};

/**
 * Performs layout-aware OCR on a white-background dialog region (such as GeoSystem's
 * "Vincular Cadastro" panel) to locate headers, "Diferença" labels, and numeric cells
 * with pixel coordinates in the source canvas coordinate space.
 */
export async function recognizeDialogItems(source: HTMLCanvasElement): Promise<OcrLocatedItem[]> {
  const w = await (engine ??= init());
  // Upscale moderately when small so 11-12px ERP table fonts read crisply, or keep 1x on HD captures
  const scale = source.width < 900 ? 1.5 : 1;
  const work = document.createElement('canvas');
  work.width = Math.max(1, Math.round(source.width * scale));
  work.height = Math.max(1, Math.round(source.height * scale));
  const ctx = work.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, work.width, work.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, work.width, work.height);

  await w.setParameters({
    tessedit_char_whitelist:
      '-+0123456789,. :/%()aAbBcCdDeEfFgGhHiIjJkKlLmMnNoOpPqQrRsStTuUvVwWxXyYzZçÇãÃõÕáÁéÉíÍóÓúÚâÂêÊôÔ²',
    tessedit_pageseg_mode: PSM.SPARSE_TEXT
  });

  try {
    const res = await w.recognize(work, {}, { blocks: true });
    const items: OcrLocatedItem[] = [];
    const blocks = (res.data as unknown as {
      blocks?: Array<{
        paragraphs?: Array<{
          lines?: Array<{
            text?: string;
            confidence?: number;
            bbox?: { x0: number; y0: number; x1: number; y1: number };
            words?: Array<{
              text?: string;
              confidence?: number;
              bbox?: { x0: number; y0: number; x1: number; y1: number };
            }>;
          }>;
        }>;
      }>;
    }).blocks;

    for (const block of blocks ?? []) {
      for (const para of block.paragraphs ?? []) {
        for (const line of para.lines ?? []) {
          if (line.text?.trim() && line.bbox) {
            items.push({
              text: line.text.trim(),
              confidence: line.confidence ?? 70,
              kind: 'line',
              bbox: {
                x0: Math.round(line.bbox.x0 / scale),
                y0: Math.round(line.bbox.y0 / scale),
                x1: Math.round(line.bbox.x1 / scale),
                y1: Math.round(line.bbox.y1 / scale)
              }
            });
          }
          for (const word of line.words ?? []) {
            if (word.text?.trim() && word.bbox) {
              items.push({
                text: word.text.trim(),
                confidence: word.confidence ?? 70,
                kind: 'word',
                bbox: {
                  x0: Math.round(word.bbox.x0 / scale),
                  y0: Math.round(word.bbox.y0 / scale),
                  x1: Math.round(word.bbox.x1 / scale),
                  y1: Math.round(word.bbox.y1 / scale)
                }
              });
            }
          }
        }
      }
    }
    return items;
  } finally {
    // Restore single-line high-precision numeric mode for cropped Lote & Construção boxes
    await w.setParameters({
      tessedit_char_whitelist: '-+0123456789,. :aAbBcCdDeEfFgGiIlLmMnNoOpPrRsStTuU',
      tessedit_pageseg_mode: PSM.SINGLE_LINE
    });
  }
}
