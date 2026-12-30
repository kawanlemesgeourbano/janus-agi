// Layer 4: Persistent real-time Janus Vision monitor.
// Continuously reads calibrated Lote and Construção screen corners in the background
// while active, and automatically adjusts Lote / Área Construída divergences upon copy.
import { get, writable } from 'svelte/store';
import type { City, Item } from '../../app/config';
import { fillTemplate, normalize } from '../../models/model.mjs';
import { tauriService } from '../../services/tauri';
import { capture, clip, getSetup, key as legacyKey, visionBusy, type Box, type Setup } from './screen';
import { consensus, defaults, labels, names, numberBR, preview, slot, validSelection, validTemplate } from './logic.mjs';
import { recognize, stopOCR } from './ocr';

export const REALTIME_SETUP_KEY = 'janus.vision.realtime.1';

export type VisionLiveState = {
  lotValue: string;
  builtValue: string;
  lotZero: boolean;
  builtZero: boolean;
  lotShot: string;
  builtShot: string;
  demo: boolean;
  scanning: boolean;
  lastUpdated: number;
  message: string;
};

const INITIAL_LIVE: VisionLiveState = {
  lotValue: '',
  builtValue: '',
  lotZero: false,
  builtZero: false,
  lotShot: '',
  builtShot: '',
  demo: false,
  scanning: false,
  lastUpdated: 0,
  message: ''
};

export const visionActive = writable<boolean>(false);
export const visionSetup = writable<Setup | undefined>(loadRealtimeSetup());
export const visionLive = writable<VisionLiveState>({ ...INITIAL_LIVE });

let pollTimer = 0;
let tickBusy = false;
let lastHashes: [number, number] = [0, 0];
let manualHold: [boolean, boolean] = [false, false];

function loadRealtimeSetup(fallbackCityId = ''): Setup | undefined {
  try {
    const raw = JSON.parse(localStorage.getItem(REALTIME_SETUP_KEY) || 'null');
    if (raw && Array.isArray(raw.rects) && raw.rects.length >= 2 && Array.isArray(raw.monitor)) {
      return {
        monitor: raw.monitor as Box,
        rects: raw.rects.slice(0, 2) as Box[],
        auto: true
      };
    }
  } catch {
    /* Ignore malformed storage */
  }
  if (fallbackCityId) {
    const legacy = getSetup(fallbackCityId);
    if (legacy && Array.isArray(legacy.rects) && legacy.rects.length >= 2) {
      return {
        monitor: legacy.monitor,
        rects: legacy.rects.slice(0, 2),
        auto: true
      };
    }
  }
  return undefined;
}

export function ensureVisionSetupLoaded(cityId: string): Setup | undefined {
  const current = get(visionSetup);
  if (current) return current;
  const loaded = loadRealtimeSetup(cityId);
  if (loaded) visionSetup.set(loaded);
  return loaded;
}

export function saveVisionSetup(next: Setup) {
  const normalized: Setup = {
    monitor: next.monitor,
    rects: next.rects.slice(0, 2),
    auto: true
  };
  localStorage.setItem(REALTIME_SETUP_KEY, JSON.stringify(normalized));
  visionSetup.set(normalized);
  lastHashes = [0, 0];
  manualHold = [false, false];
}

export function clearVisionSetup(cityId = '') {
  deactivateVision();
  localStorage.removeItem(REALTIME_SETUP_KEY);
  if (cityId) localStorage.removeItem(legacyKey(cityId));
  visionSetup.set(undefined);
  visionLive.set({ ...INITIAL_LIVE, message: 'Cantos da tela removidos.' });
}

export function loadCityVisionTemplates(city: City): string[] {
  const base = defaults.map((text, i) => city.items.find((item) => slot(item) === i)?.text ?? text);
  try {
    const list = JSON.parse(localStorage.getItem(legacyKey(city.id) + '.texts') ?? 'null');
    if (Array.isArray(list) && list.length === 4 && list.every(validTemplate)) {
      return list as string[];
    }
  } catch {
    /* Use project or default templates */
  }
  return base;
}

export function saveCityVisionTemplates(cityId: string, templates: string[]) {
  if (templates.length === 4 && templates.every(validTemplate)) {
    localStorage.setItem(legacyKey(cityId) + '.texts', JSON.stringify(templates));
  }
}

function hashCanvasPixels(canvas: HTMLCanvasElement): number {
  const ctx = canvas.getContext('2d');
  if (!ctx) return 0;
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  let hash = 2166136261;
  const step = Math.max(4, Math.floor(data.length / 1200) * 4);
  for (let i = 0; i < data.length; i += step) {
    const lum = (data[i] + data[i + 1] + data[i + 2]) >> 3;
    hash ^= lum;
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function normalizeOcrToken(raw: string): { formatted: string; isZero: boolean } {
  const cleaned = String(raw || '')
    .trim()
    .replace(/\s+/g, '')
    .replace(/[−–—]/g, '-');
  if (!cleaned) return { formatted: '', isZero: false };

  // Direct pt-BR match
  if (numberBR(cleaned) !== null) {
    return { formatted: cleaned, isZero: false };
  }

  // Zero reading like 0,00 or 0.00
  if (/^[+-]?0+(?:[.,]0{1,3})?$/.test(cleaned)) {
    return { formatted: '', isZero: true };
  }

  // Convert dot-decimal reading (e.g. -133.96 or 45.20) to pt-BR comma format
  const dotDecimal = cleaned.match(/^([+-]?\d{1,6})\.(\d{2})$/);
  if (dotDecimal) {
    const candidate = `${dotDecimal[1]},${dotDecimal[2]}`;
    if (numberBR(candidate) !== null) {
      return { formatted: candidate, isZero: false };
    }
  }

  // Single decimal digit (e.g. 12,5 -> 12,50)
  const oneDecimal = cleaned.match(/^([+-]?\d{1,6})[.,](\d)$/);
  if (oneDecimal) {
    const candidate = `${oneDecimal[1]},${oneDecimal[2]}0`;
    if (numberBR(candidate) !== null) {
      return { formatted: candidate, isZero: false };
    }
  }

  return { formatted: '', isZero: false };
}

function extractBestReading(readings: ReadonlyArray<readonly [string, number]>): {
  value: string;
  isZero: boolean;
} {
  const strict = consensus(readings as [string, number][]);
  if (strict) return { value: strict, isZero: false };

  let sawZero = false;
  const normalizedCandidates: { text: string; conf: number }[] = [];
  for (const [raw, conf] of readings) {
    if (conf < 52) continue;
    const { formatted, isZero } = normalizeOcrToken(raw);
    if (isZero) sawZero = true;
    if (formatted) normalizedCandidates.push({ text: formatted, conf });
  }

  if (normalizedCandidates.length > 0) {
    normalizedCandidates.sort((a, b) => b.conf - a.conf);
    return { value: normalizedCandidates[0].text, isZero: false };
  }

  return { value: '', isZero: sawZero };
}

export async function runVisionPollTick(force = false) {
  if (tickBusy || !get(visionActive)) return;
  const currentLive = get(visionLive);
  if (currentLive.demo && !force) return;

  const setup = get(visionSetup);
  if (!setup || !validSelection(setup.rects, setup.monitor[2], setup.monitor[3])) {
    deactivateVision('Selecione os cantos de Lote e Construção primeiro.');
    return;
  }
  if (!tauriService.isNative) return;

  tickBusy = true;
  try {
    const lotSnap = await capture(setup.monitor, setup.rects[0]);
    const builtSnap = await capture(setup.monitor, setup.rects[1]);
    if (!get(visionActive)) return;

    const h0 = hashCanvasPixels(lotSnap.canvas);
    const h1 = hashCanvasPixels(builtSnap.canvas);
    const changed0 = force || h0 !== lastHashes[0];
    const changed1 = force || h1 !== lastHashes[1];

    if (!changed0 && !changed1) {
      return;
    }

    visionLive.update((s) => ({ ...s, scanning: true }));

    let nextLotVal = get(visionLive).lotValue;
    let nextLotZero = get(visionLive).lotZero;
    let nextLotShot = get(visionLive).lotShot;

    let nextBuiltVal = get(visionLive).builtValue;
    let nextBuiltZero = get(visionLive).builtZero;
    let nextBuiltShot = get(visionLive).builtShot;

    if (changed0) {
      lastHashes[0] = h0;
      manualHold[0] = false;
      nextLotShot = lotSnap.canvas.toDataURL();
      const r0 = extractBestReading(await recognize(lotSnap.canvas));
      nextLotVal = r0.value;
      nextLotZero = r0.isZero;
    }

    if (changed1) {
      lastHashes[1] = h1;
      manualHold[1] = false;
      nextBuiltShot = builtSnap.canvas.toDataURL();
      const r1 = extractBestReading(await recognize(builtSnap.canvas));
      nextBuiltVal = r1.value;
      nextBuiltZero = r1.isZero;
    }

    if (!get(visionActive)) return;

    visionLive.update((s) => ({
      ...s,
      lotValue: manualHold[0] ? s.lotValue : nextLotVal,
      builtValue: manualHold[1] ? s.builtValue : nextBuiltVal,
      lotZero: manualHold[0] ? false : nextLotZero,
      builtZero: manualHold[1] ? false : nextBuiltZero,
      lotShot: nextLotShot,
      builtShot: nextBuiltShot,
      demo: false,
      scanning: false,
      lastUpdated: Date.now(),
      message: 'Monitorando Lote e Construção em tempo real.'
    }));
  } catch (err) {
    visionLive.update((s) => ({
      ...s,
      scanning: false,
      message: `Aguardando captura da tela… (${String(err)})`
    }));
  } finally {
    tickBusy = false;
  }
}

export async function activateVision(crops?: HTMLCanvasElement[], isDemo = false) {
  window.clearInterval(pollTimer);
  pollTimer = 0;

  if (crops && crops.length >= 2) {
    visionBusy.set(true);
    visionLive.update((s) => ({
      ...s,
      scanning: true,
      demo: isDemo,
      message: 'Iniciando leitura dos cantos selecionados…'
    }));
    try {
      const r0 = extractBestReading(await recognize(crops[0]));
      const r1 = extractBestReading(await recognize(crops[1]));
      lastHashes = [hashCanvasPixels(crops[0]), hashCanvasPixels(crops[1])];
      manualHold = [false, false];
      visionLive.set({
        lotValue: r0.value,
        builtValue: r1.value,
        lotZero: r0.isZero,
        builtZero: r1.isZero,
        lotShot: crops[0].toDataURL(),
        builtShot: crops[1].toDataURL(),
        demo: isDemo,
        scanning: false,
        lastUpdated: Date.now(),
        message: isDemo
          ? 'Modo de teste ativo. As divergências copiadas usarão esta leitura até desativar.'
          : 'Vision ativo permanentemente em tempo real.'
      });
    } finally {
      visionBusy.set(false);
    }
    visionActive.set(true);
    if (!isDemo && tauriService.isNative) {
      pollTimer = window.setInterval(() => {
        void runVisionPollTick(false);
      }, 900);
    }
    return;
  }

  const setup = get(visionSetup);
  if (!setup || !validSelection(setup.rects, setup.monitor[2], setup.monitor[3])) {
    visionLive.update((s) => ({
      ...s,
      message: 'Selecione os cantos de Lote e Construção na tela para iniciar.'
    }));
    return;
  }

  lastHashes = [0, 0];
  manualHold = [false, false];
  visionActive.set(true);
  visionLive.update((s) => ({
    ...s,
    demo: false,
    message: 'Vision ativo permanentemente em tempo real.'
  }));

  if (tauriService.isNative) {
    await runVisionPollTick(true);
    pollTimer = window.setInterval(() => {
      void runVisionPollTick(false);
    }, 900);
  }
}

export function deactivateVision(customMessage = 'Vision desativado.') {
  window.clearInterval(pollTimer);
  pollTimer = 0;
  visionActive.set(false);
  stopOCR();
  visionLive.update((s) => ({
    ...s,
    scanning: false,
    demo: false,
    message: customMessage
  }));
}

export function setManualVisionValue(kind: 0 | 1, rawValue: string) {
  manualHold[kind] = true;
  visionLive.update((s) =>
    kind === 0
      ? { ...s, lotValue: rawValue, lotZero: false, lastUpdated: Date.now() }
      : { ...s, builtValue: rawValue, builtZero: false, lastUpdated: Date.now() }
  );
}

export function applyCalibrationCrops(source: HTMLCanvasElement, rects: Box[], bounds: Box, isDemo: boolean) {
  const pair = rects.slice(0, 2);
  const crops = pair.map((r) => clip(source, r));
  if (!isDemo) {
    saveVisionSetup({ monitor: bounds, rects: pair, auto: true });
  }
  return activateVision(crops, isDemo);
}

export function detectAreaDivergenceKind(item: Item): 0 | 1 | -1 {
  const s = slot(item);
  if (s === 0 || s === 1) return 0;
  if (s === 2 || s === 3) return 1;
  if (!item || typeof item.text !== 'string' || !item.text.includes('{X}')) return -1;
  const combined = normalize(`${item.category || ''} ${item.text}`);
  const isBuilt = /\b(?:area\s+(?:construida|edificada|predial)|construcao|edificacao)\b/.test(combined);
  const isLot = /\b(?:area\s+(?:do\s+)?(?:lote|terreno)|lote)\b/.test(combined);
  if (isBuilt && !isLot) return 1;
  if (isLot && !isBuilt) return 0;
  return -1;
}

export function previewLiveDivergence(kind: 0 | 1, city: City): string {
  const live = get(visionLive);
  const value = kind === 0 ? live.lotValue : live.builtValue;
  if (numberBR(value) === null) return '';
  const templates = loadCityVisionTemplates(city);
  return preview(value, templates, kind);
}

export type VisionCopyResolution =
  | { handled: false }
  | { handled: true; kind: 0 | 1; label: string; valueFormatted: string; text: string }
  | { handled: true; blockedReason: string };

export function resolveVisionDivergenceForCopy(item: Item, city: City): VisionCopyResolution {
  if (!get(visionActive)) return { handled: false };
  const kind = detectAreaDivergenceKind(item);
  if (kind === -1) return { handled: false };

  const live = get(visionLive);
  const rawValue = kind === 0 ? live.lotValue : live.builtValue;
  const isZero = kind === 0 ? live.lotZero : live.builtZero;
  const num = numberBR(rawValue);

  if (num === null) {
    if (isZero) {
      return {
        handled: true,
        blockedReason: `Vision leu 0,00 m² em ${names[kind]} (sem divergência de área).`
      };
    }
    return { handled: false };
  }

  const targetSlot = kind * 2 + (num < 0 ? 1 : 0);
  const templates = loadCityVisionTemplates(city);
  const itemSlot = slot(item);

  // If the user clicked an item that already matches the live sign (or is a generic {X} template), preserve its wording;
  // if the sign on screen is the opposite (e.g. clicked aumento while screen reads negative redução), automatically switch template!
  let chosenTemplate = templates[targetSlot];
  if (itemSlot === targetSlot && validTemplate(item.text)) {
    chosenTemplate = item.text;
  } else if (itemSlot < 0 && validTemplate(item.text)) {
    chosenTemplate = item.text;
  }

  const absFormatted = Math.abs(num).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  const text = fillTemplate(chosenTemplate, { X: absFormatted });

  return {
    handled: true,
    kind,
    label: labels[targetSlot],
    valueFormatted: `${num > 0 ? '+' : '-'}${absFormatted} m²`,
    text
  };
}
