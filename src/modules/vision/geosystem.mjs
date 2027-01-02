// Layer 4: Automatic GeoSystem & "Vincular Cadastro" white-panel and dual-"Diferença" detector.
// Identifies when the internal "Vincular Cadastro" dialog appears on a white background and
// extracts the two "Diferença" readings sorted vertically: 1st (top) = Lote, 2nd (bottom) = Construção.
import { normalize } from '../../models/model.mjs';
import { extractSignedNumberFromText } from './vision-utils.mjs';

/**
 * Checks if a window title belongs to GeoSystem or its Vincular Cadastro dialog.
 */
export function isGeosystemWindowTitle(title) {
  const folded = normalize(String(title || ''));
  return (
    folded.includes('geosystem') ||
    folded.includes('geo system') ||
    folded.includes('geosys') ||
    folded.includes('vincular cadastro')
  );
}

function matchesVincularToken(folded) {
  return /\bvincu[l1i!t]a?r?\b/.test(folded) || folded.includes('vincular') || folded.includes('vincuiar');
}

function matchesCadastroToken(folded) {
  return /\bcadastr[oa0]?\b/.test(folded) || folded.includes('cadastro') || folded.includes('cadastr');
}

function matchesDiferencaLabel(folded) {
  return /\bdiferen[cçgq]a?s?\b/.test(folded) || folded.includes('diferenca') || folded.includes('diferenga');
}

/**
 * Scans an RGBA image buffer for the largest prominent white-background dialog/panel
 * (such as the internal "Vincular Cadastro" screen), adding top padding so a colored
 * modal title bar right above the white body is also included in OCR.
 *
 * @returns {[number, number, number, number]} [x, y, w, h]
 */
export function findWhiteDialogRegion(rgba, width, height) {
  if (!rgba || width < 160 || height < 120) {
    return [0, 0, Math.max(1, width), Math.max(1, height)];
  }

  const step = 8;
  const gw = Math.floor(width / step);
  const gh = Math.floor(height / step);
  if (gw < 12 || gh < 10) {
    return [0, 0, width, height];
  }

  const rowWhite = new Float32Array(gh);
  const colWhite = new Float32Array(gw);
  let totalWhite = 0;

  for (let gy = 0; gy < gh; gy++) {
    const py = gy * step;
    let rCount = 0;
    for (let gx = 0; gx < gw; gx++) {
      const px = gx * step;
      const idx = (py * width + px) * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      // White / very light neutral background pixel
      if (r >= 224 && g >= 224 && b >= 222 && Math.max(r, g, b) - Math.min(r, g, b) <= 22) {
        rCount++;
        colWhite[gx]++;
        totalWhite++;
      }
    }
    rowWhite[gy] = rCount / gw;
  }

  const overallRatio = totalWhite / (gw * gh);
  // If the entire window is already predominantly white, inspect the whole window directly
  if (overallRatio >= 0.62 || overallRatio < 0.04) {
    return [0, 0, width, height];
  }

  // Locate contiguous band of white rows (>= 24% white across width)
  let bestY0 = -1;
  let bestY1 = -1;
  let curY0 = -1;
  for (let gy = 0; gy < gh; gy++) {
    if (rowWhite[gy] >= 0.22) {
      if (curY0 < 0) curY0 = gy;
      if (bestY0 < 0 || gy - curY0 > bestY1 - bestY0) {
        bestY0 = curY0;
        bestY1 = gy;
      }
    } else if (curY0 >= 0 && gy - 1 - curY0 < 3) {
      curY0 = -1;
    } else if (curY0 >= 0 && gy + 1 < gh && rowWhite[gy + 1] < 0.16) {
      curY0 = -1;
    }
  }

  if (bestY0 < 0 || (bestY1 - bestY0 + 1) * step < 110) {
    return [0, 0, width, height];
  }

  const bandRows = Math.max(1, bestY1 - bestY0 + 1);
  let minGx = gw;
  let maxGx = -1;
  for (let gx = 0; gx < gw; gx++) {
    // Re-evaluate white density specifically inside the vertical band
    let cWhite = 0;
    for (let gy = bestY0; gy <= bestY1; gy++) {
      const idx = (gy * step * width + gx * step) * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      if (r >= 224 && g >= 224 && b >= 222 && Math.max(r, g, b) - Math.min(r, g, b) <= 22) {
        cWhite++;
      }
    }
    if (cWhite / bandRows >= 0.25) {
      if (gx < minGx) minGx = gx;
      if (gx > maxGx) maxGx = gx;
    }
  }

  if (maxGx <= minGx || (maxGx - minGx + 1) * step < 180) {
    return [0, 0, width, height];
  }

  // Pad 56px upward to include the "Vincular Cadastro" modal header bar, and 20px around sides
  const x = Math.max(0, minGx * step - 20);
  const y = Math.max(0, bestY0 * step - 56);
  const x2 = Math.min(width, (maxGx + 1) * step + 20);
  const y2 = Math.min(height, (bestY1 + 1) * step + 20);
  return [x, y, Math.max(1, x2 - x), Math.max(1, y2 - y)];
}

function clampBox(x0, y0, x1, y1, maxW, maxH, padX = 6, padY = 4) {
  const left = Math.max(0, Math.floor(x0 - padX));
  const top = Math.max(0, Math.floor(y0 - padY));
  const right = Math.min(maxW, Math.ceil(x1 + padX));
  const bottom = Math.min(maxH, Math.ceil(y1 + padY));
  return [left, top, Math.max(16, right - left), Math.max(10, bottom - top)];
}

/**
 * Analyzes structured OCR lines/words from a GeoSystem capture to detect the
 * "Vincular Cadastro" internal screen and extract its two "Diferença" values:
 *   - First (upper Y)  => Lote
 *   - Second (lower Y) => Construção
 *
 * Supports both inline rows ("Diferença: -42,50") and columnar tables where
 * "Diferença" is a column header and the numeric cell sits directly underneath.
 *
 * @param {Array<{text: string, bbox: {x0: number, y0: number, x1: number, y1: number}, confidence?: number, kind?: 'line'|'word'}>} items
 * @param {number} imageWidth
 * @param {number} imageHeight
 * @param {boolean} [forceVincularContext=false] True when Win32 already confirmed a "Vincular Cadastro" child window
 */
export function extractVincularCadastroDifferences(items, imageWidth, imageHeight, forceVincularContext = false) {
  const list = Array.isArray(items)
    ? items
        .filter((it) => it && typeof it.text === 'string' && it.text.trim() && it.bbox)
        .map((it) => ({
          text: it.text.trim(),
          folded: normalize(it.text),
          bbox: {
            x0: Number(it.bbox.x0) || 0,
            y0: Number(it.bbox.y0) || 0,
            x1: Number(it.bbox.x1) || 0,
            y1: Number(it.bbox.y1) || 0
          },
          confidence: Number(it.confidence ?? 75),
          kind: it.kind || 'line'
        }))
    : [];

  const maxW = Math.max(100, Number(imageWidth) || 1920);
  const maxH = Math.max(100, Number(imageHeight) || 1080);

  // 1. Detect "Vincular Cadastro" header
  let headerY = forceVincularContext ? 0 : -1;
  let headerX0 = 0;

  for (const item of list) {
    if (matchesVincularToken(item.folded) && matchesCadastroToken(item.folded)) {
      headerY = item.bbox.y0;
      headerX0 = item.bbox.x0;
      break;
    }
  }

  // Also check adjacent word pairs ("Vincular" + "Cadastro" split into separate OCR word tokens)
  if (headerY < 0) {
    const vincularTokens = list.filter((it) => matchesVincularToken(it.folded));
    const cadastroTokens = list.filter((it) => matchesCadastroToken(it.folded));
    for (const v of vincularTokens) {
      const vH = Math.max(12, v.bbox.y1 - v.bbox.y0);
      const partner = cadastroTokens.find(
        (c) =>
          Math.abs(c.bbox.y0 - v.bbox.y0) <= vH * 1.4 &&
          c.bbox.x0 >= v.bbox.x0 - 20 &&
          c.bbox.x0 - v.bbox.x1 <= Math.max(120, vH * 5)
      );
      if (partner) {
        headerY = Math.min(v.bbox.y0, partner.bbox.y0);
        headerX0 = v.bbox.x0;
        break;
      }
    }
  }

  if (headerY < 0) {
    return { vincularDetected: false, lot: null, built: null };
  }

  // Pre-collect all items below headerY that contain a valid signed decimal/zero number
  const belowHeader = list.filter((it) => it.bbox.y1 >= headerY - 6);
  const numericCandidates = [];
  for (const it of belowHeader) {
    const parsed = extractSignedNumberFromText(it.text);
    if (parsed.formatted || parsed.isZero) {
      numericCandidates.push({
        item: it,
        value: parsed.formatted,
        isZero: parsed.isZero,
        cy: (it.bbox.y0 + it.bbox.y1) / 2,
        cx: (it.bbox.x0 + it.bbox.x1) / 2
      });
    }
  }

  // Prefer word-level "Diferença" anchors first for tightest column/row alignment, then line-level
  const labelAnchors = belowHeader
    .filter((it) => matchesDiferencaLabel(it.folded))
    .sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'word' ? -1 : 1;
      return a.bbox.y0 - b.bbox.y0;
    });

  const foundEntries = [];

  for (const anchor of labelAnchors) {
    const ah = Math.max(12, anchor.bbox.y1 - anchor.bbox.y0);
    const aw = Math.max(28, anchor.bbox.x1 - anchor.bbox.x0);
    const acy = (anchor.bbox.y0 + anchor.bbox.y1) / 2;

    // Skip if we already matched a "Diferença" on this same vertical band
    if (foundEntries.some((e) => Math.abs(e.anchorY - acy) <= Math.max(16, ah * 1.1))) {
      continue;
    }

    // Case 1: Inline number inside the same OCR line ("Diferença: -42,50")
    const inlineParsed = extractSignedNumberFromText(anchor.text);
    if (inlineParsed.formatted || inlineParsed.isZero) {
      // Estimate numeric tail box on the right half of the line if it was a combined line
      const numX0 = anchor.bbox.x1 - anchor.bbox.x0 > 110 ? anchor.bbox.x0 + Math.round(aw * 0.42) : anchor.bbox.x0;
      foundEntries.push({
        anchorY: acy,
        sortY: acy,
        value: inlineParsed.formatted,
        isZero: inlineParsed.isZero,
        box: clampBox(numX0, anchor.bbox.y0, anchor.bbox.x1, anchor.bbox.y1, maxW, maxH)
      });
      continue;
    }

    // Case 2: Separate numeric token to the right on the same horizontal row
    const rightCandidates = numericCandidates
      .filter(
        (n) =>
          n.item !== anchor &&
          !matchesDiferencaLabel(n.item.folded) &&
          Math.abs(n.cy - acy) <= Math.max(14, ah * 0.95) &&
          n.item.bbox.x0 >= anchor.bbox.x1 - 12 &&
          n.item.bbox.x0 - anchor.bbox.x1 <= Math.max(260, aw * 3.5)
      )
      .sort((a, b) => a.item.bbox.x0 - b.item.bbox.x0);

    if (rightCandidates.length > 0) {
      const chosen = rightCandidates[0];
      foundEntries.push({
        anchorY: acy,
        sortY: chosen.cy,
        value: chosen.value,
        isZero: chosen.isZero,
        box: clampBox(
          chosen.item.bbox.x0,
          chosen.item.bbox.y0,
          chosen.item.bbox.x1,
          chosen.item.bbox.y1,
          maxW,
          maxH
        )
      });
      continue;
    }

    // Case 3: Table column header "Diferença" with numeric value cell directly below it
    const belowCellCandidates = numericCandidates
      .filter((n) => {
        if (n.item === anchor || matchesDiferencaLabel(n.item.folded)) return false;
        const dy = n.item.bbox.y0 - anchor.bbox.y1;
        if (dy < -4 || dy > Math.max(96, ah * 4.2)) return false;
        // If "n.item" is a full multi-column table row line, skip unless it's tightly aligned with column X
        const nWidth = n.item.bbox.x1 - n.item.bbox.x0;
        if (nWidth > aw * 3.2) return false;
        const horizOverlap =
          n.cx >= anchor.bbox.x0 - Math.max(36, aw * 0.55) &&
          n.cx <= anchor.bbox.x1 + Math.max(48, aw * 0.75);
        return horizOverlap;
      })
      .sort((a, b) => a.item.bbox.y0 - b.item.bbox.y0);

    if (belowCellCandidates.length > 0) {
      const chosen = belowCellCandidates[0];
      foundEntries.push({
        anchorY: acy,
        sortY: chosen.cy,
        value: chosen.value,
        isZero: chosen.isZero,
        box: clampBox(
          chosen.item.bbox.x0,
          chosen.item.bbox.y0,
          chosen.item.bbox.x1,
          chosen.item.bbox.y1,
          maxW,
          maxH
        )
      });
    }
  }

  // Deduplicate any overlapping numeric boxes & sort strictly top-to-bottom:
  // 1st (upper) = Lote, 2nd (lower) = Construção
  foundEntries.sort((a, b) => a.sortY - b.sortY);
  const uniqueEntries = [];
  for (const entry of foundEntries) {
    if (
      !uniqueEntries.some(
        (u) => Math.abs(u.sortY - entry.sortY) <= 14 && Math.abs(u.box[0] - entry.box[0]) <= 32
      )
    ) {
      uniqueEntries.push(entry);
    }
  }

  const lot = uniqueEntries[0]
    ? { value: uniqueEntries[0].value, isZero: uniqueEntries[0].isZero, box: uniqueEntries[0].box }
    : null;
  const built = uniqueEntries[1]
    ? { value: uniqueEntries[1].value, isZero: uniqueEntries[1].isZero, box: uniqueEntries[1].box }
    : null;

  void headerX0;
  return {
    vincularDetected: true,
    lot,
    built
  };
}
