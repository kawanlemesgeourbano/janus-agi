// Layer 4: Pure helpers for Vision OCR number parsing and Lote / Construção divergence matching.
import { normalize } from '../../models/model.mjs';
import { numberBR, slot, validTemplate } from './logic.mjs';

/**
 * Extracts the signed area difference number from noisy OCR text that may
 * include surrounding labels such as "Diferença", "Diferença:", "Dif.", "m²", etc.
 */
export function extractSignedNumberFromText(raw) {
  const original = String(raw || '').normalize('NFC');
  if (!original.trim()) return { formatted: '', isZero: false };

  // Strip common labels/units that may bleed into the selected region
  const stripped = original
    .replace(/\bdiferen[cç]a\b/gi, ' ')
    .replace(/\bdif\.?\b/gi, ' ')
    .replace(/\b[aá]rea\b/gi, ' ')
    .replace(/\bm\s*[²2]\b/gi, ' ')
    .replace(/[−–—]/g, '-')
    .replace(/[:;|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!stripped) return { formatted: '', isZero: false };

  // Direct fast-path if already a clean pt-BR number
  const compact = stripped.replace(/\s+/g, '');
  if (numberBR(compact) !== null) {
    return { formatted: compact, isZero: false };
  }

  // Match all candidate decimal numbers (pt-BR comma or dot decimal, 1 or 2 decimal places)
  const matches = [
    ...stripped.matchAll(/([+-])?\s*(\d{1,3}(?:\.\d{3})+|\d{1,7})\s*([.,])\s*(\d{1,2})(?!\d)/g)
  ];

  if (matches.length > 0) {
    // Take the rightmost match because labels like "Diferença" always sit to the left
    const m = matches[matches.length - 1];
    const sign = m[1] === '-' ? '-' : '';
    const intPart = m[2];
    const fracPart = m[4].length === 1 ? `${m[4]}0` : m[4];
    const candidate = `${sign}${intPart},${fracPart}`;

    const numeric = Number(candidate.replaceAll('.', '').replace(',', '.'));
    if (Number.isFinite(numeric) && numeric === 0) {
      return { formatted: '', isZero: true };
    }
    if (numberBR(candidate) !== null) {
      return { formatted: candidate, isZero: false };
    }
  }

  // Check for explicit zero (e.g. "0,00", "0.00", "0")
  if (/(?:^|\s)[+-]?0+(?:[.,]0{1,2})?(?:\s|$)/.test(stripped)) {
    return { formatted: '', isZero: true };
  }

  return { formatted: '', isZero: false };
}

/**
 * Classifies a divergence item as:
 *   0 = Lote (terreno)
 *   1 = Construção (área construída / edificada / predial)
 *  -1 = Not an area difference divergence
 */
export function classifyAreaKind(item) {
  const s = slot(item);
  if (s === 0 || s === 1) return 0;
  if (s === 2 || s === 3) return 1;
  if (!item || typeof item.text !== 'string' || !item.text.includes('{X}')) return -1;

  const textNorm = normalize(item.text);
  const catNorm = normalize(item.category || '');

  const explicitBuiltText =
    /\barea\s+(?:total\s+)?(?:construida|edificada|de\s+construcao|de\s+edificacao|predial|coberta)\b/.test(
      textNorm
    ) || /\b(?:edificacao|construcao)\s+(?:aferida|com|apresenta|consta)\b/.test(textNorm);

  const explicitLotText = /\barea\s+(?:do\s+|de\s+)?(?:lote|terreno|territorial)\b/.test(textNorm);

  if (explicitBuiltText && !explicitLotText) return 1;
  if (explicitLotText && !explicitBuiltText) return 0;

  const catBuilt = /\b(?:construida|edificada|construcao|edificacao|predial)\b/.test(catNorm);
  const catLot = /\b(?:lote|terreno|territorial)\b/.test(catNorm);

  if (catBuilt && !catLot) return 1;
  if (catLot && !catBuilt) return 0;

  if (explicitBuiltText) return 1;
  if (/\b(?:construida|edificada|construcao|edificacao)\b/.test(textNorm)) return 1;
  if (/\b(?:lote|terreno)\b/.test(textNorm)) return 0;

  return -1;
}

/**
 * Classifies the sign of an area divergence item:
 *  +1 = aumento / acréscimo / a maior
 *  -1 = redução / diminuição / a menor
 *   0 = neutral / unspecified
 */
export function classifyAreaSign(item) {
  if (!item || typeof item.text !== 'string') return 0;
  const textNorm = normalize(item.text);
  const plus = /\b(?:aument\w*|acrescim\w*|a\s+maior|superior|mais)\b/.test(textNorm);
  const minus = /\b(?:redu[czt]\w*|diminu\w*|a\s+menor|inferior|decresc\w*)\b/.test(textNorm);
  if (plus && !minus) return 1;
  if (minus && !plus) return -1;
  return 0;
}

/**
 * Enhanced slot finder (0..3) that works even when a Construção divergence
 * mentions "no lote" in the same sentence.
 *   0 = Lote · aumento
 *   1 = Lote · redução
 *   2 = Construção · aumento
 *   3 = Construção · redução
 */
export function enhancedAreaSlot(item) {
  const strict = slot(item);
  if (strict >= 0) return strict;
  if (!item || !validTemplate(item.text)) return -1;
  const kind = classifyAreaKind(item);
  if (kind < 0) return -1;
  const sign = classifyAreaSign(item);
  if (sign === 0) return -1;
  return kind * 2 + (sign < 0 ? 1 : 0);
}
