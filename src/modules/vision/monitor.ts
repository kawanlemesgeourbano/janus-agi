// Layer 4: Persistent real-time Janus Vision monitor with automatic GeoSystem & "Vincular Cadastro" recognition.
// Automatically locates the GeoSystem window (or user-selected target window), watches for the white-background
// internal "Vincular Cadastro" dialog, and reads the two "Diferença" values (top = Lote, bottom = Construção).
// Also preserves optional manual screen calibration as an advanced fallback.
import { get, writable } from 'svelte/store';
import type { City, Item } from '../../app/config';
import { directText, fillTemplate } from '../../models/model.mjs';
import { tauriService } from '../../services/tauri';
import {
  capture,
  captureTargetWindow,
  clip,
  getSetup,
  key as legacyKey,
  listVisionWindows,
  visionBusy,
  type Box,
  type Setup,
  type VisionWindowInfo
} from './screen';
import { consensus, defaults, labels, names, numberBR, preview, validSelection, validTemplate } from './logic.mjs';
import {
  classifyAreaKind,
  classifyAreaSign,
  enhancedAreaSlot,
  extractSignedNumberFromText
} from './vision-utils.mjs';
import { extractVincularCadastroDifferences, findWhiteDialogRegion } from './geosystem.mjs';
import {
  buildSearchWindow,
  extractAnchorTemplate,
  findTrackedRect,
  scoreAnchorAtRect,
  unionWithAnchor,
  type AnchorTemplate
} from './tracker';
import { recognize, recognizeDialogItems, stopOCR } from './ocr';

export const REALTIME_SETUP_KEY = 'janus.vision.realtime.1';
export const VISION_WINDOW_PREF_KEY = 'janus.vision.window.1';

export type VisionWindowTarget = {
  /** 'auto' automatically detects GeoSystem; 'window' binds a specific chosen window */
  selection: 'auto' | 'window';
  hwnd: number | null;
  title: string;
};

export type VisionLiveState = {
  lotValue: string;
  builtValue: string;
  lotZero: boolean;
  builtZero: boolean;
  lotShot: string;
  builtShot: string;
  lotTracked: boolean;
  builtTracked: boolean;
  vincularOpen: boolean;
  detectedWindowTitle: string;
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
  lotTracked: false,
  builtTracked: false,
  vincularOpen: false,
  detectedWindowTitle: '',
  demo: false,
  scanning: false,
  lastUpdated: 0,
  message: ''
};

function loadWindowTargetPref(): VisionWindowTarget {
  try {
    const raw = JSON.parse(localStorage.getItem(VISION_WINDOW_PREF_KEY) || 'null');
    if (raw && (raw.selection === 'auto' || raw.selection === 'window')) {
      return {
        selection: raw.selection,
        hwnd: typeof raw.hwnd === 'number' ? raw.hwnd : null,
        title: typeof raw.title === 'string' ? raw.title : ''
      };
    }
  } catch {
    /* Use default automatic GeoSystem detection */
  }
  return { selection: 'auto', hwnd: null, title: '' };
}

export const visionActive = writable<boolean>(false);
export const visionSetup = writable<Setup | undefined>(loadRealtimeSetup());
export const visionWindowTarget = writable<VisionWindowTarget>(loadWindowTargetPref());
export const visionAvailableWindows = writable<VisionWindowInfo[]>([]);
export const visionLive = writable<VisionLiveState>({ ...INITIAL_LIVE });

let pollTimer = 0;
let tickBusy = false;
let lastHashes: [number, number] = [0, 0];
let lastWindowFrameHash = 0;
let manualHold: [boolean, boolean] = [false, false];
let missCounts: [number, number] = [0, 0];

export function setVisionWindowTarget(next: VisionWindowTarget) {
  visionWindowTarget.set(next);
  try {
    localStorage.setItem(VISION_WINDOW_PREF_KEY, JSON.stringify(next));
  } catch {
    /* Ignore storage quota errors */
  }
  lastWindowFrameHash = 0;
  if (get(visionActive)) {
    void runVisionPollTick(true);
  }
}

export async function refreshVisionWindows(): Promise<VisionWindowInfo[]> {
  if (!tauriService.isNative) return [];
  const list = await listVisionWindows();
  visionAvailableWindows.set(list);
  return list;
}

function loadRealtimeSetup(fallbackCityId = ''): Setup | undefined {
  try {
    const raw = JSON.parse(localStorage.getItem(REALTIME_SETUP_KEY) || 'null');
    if (raw && Array.isArray(raw.rects) && raw.rects.length >= 2 && Array.isArray(raw.monitor)) {
      return {
        monitor: raw.monitor as Box,
        rects: raw.rects.slice(0, 2) as Box[],
        auto: true,
        anchors: Array.isArray(raw.anchors) ? (raw.anchors.slice(0, 2) as (AnchorTemplate | null)[]) : undefined,
        track: true,
        mode: raw.mode === 'manual' ? 'manual' : 'geosystem'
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
        auto: true,
        track: true,
        mode: 'manual'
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
    auto: true,
    anchors: next.anchors?.slice(0, 2),
    track: true,
    mode: next.mode ?? 'manual'
  };
  try {
    localStorage.setItem(REALTIME_SETUP_KEY, JSON.stringify(normalized));
  } catch {
    const slim: Setup = {
      monitor: normalized.monitor,
      rects: normalized.rects,
      auto: true,
      track: true,
      mode: normalized.mode
    };
    localStorage.setItem(REALTIME_SETUP_KEY, JSON.stringify(slim));
  }
  visionSetup.set(normalized);
  lastHashes = [0, 0];
  lastWindowFrameHash = 0;
  manualHold = [false, false];
  missCounts = [0, 0];
}

export function switchToAutoGeosystemMode(cityId = '') {
  localStorage.removeItem(REALTIME_SETUP_KEY);
  if (cityId) localStorage.removeItem(legacyKey(cityId));
  visionSetup.set(undefined);
  lastWindowFrameHash = 0;
  lastHashes = [0, 0];
  if (get(visionActive)) {
    void runVisionPollTick(true);
  } else {
    visionLive.update((s) => ({
      ...s,
      message: 'Modo automático GeoSystem pronto. Ative o Vision para monitorar "Vincular Cadastro".'
    }));
  }
}

export function clearVisionSetup(cityId = '') {
  deactivateVision();
  localStorage.removeItem(REALTIME_SETUP_KEY);
  if (cityId) localStorage.removeItem(legacyKey(cityId));
  visionSetup.set(undefined);
  visionLive.set({
    ...INITIAL_LIVE,
    message: 'Calibração manual limpa. O Vision usará a detecção automática do GeoSystem.'
  });
}

export function loadCityVisionTemplates(city: City): string[] {
  const base = defaults.map(
    (text, i) => city.items.find((item) => enhancedAreaSlot(item) === i)?.text ?? text
  );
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
  const step = Math.max(4, Math.floor(data.length / 1600) * 4);
  for (let i = 0; i < data.length; i += step) {
    const lum = (data[i] + data[i + 1] + data[i + 2]) >> 3;
    hash ^= lum;
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function extractBestReading(readings: ReadonlyArray<readonly [string, number]>): {
  value: string;
  isZero: boolean;
} {
  const strict = consensus(readings as [string, number][]);
  if (strict) return { value: strict, isZero: false };

  let sawZero = false;
  const counts = new Map<string, { votes: number; maxConf: number }>();

  for (const [raw, conf] of readings) {
    if (conf < 45) continue;
    const { formatted, isZero } = extractSignedNumberFromText(raw);
    if (isZero) sawZero = true;
    if (formatted) {
      const prev = counts.get(formatted);
      if (prev) {
        prev.votes += 1;
        prev.maxConf = Math.max(prev.maxConf, conf);
      } else {
        counts.set(formatted, { votes: 1, maxConf: conf });
      }
    }
  }

  if (counts.size > 0) {
    const ranked = [...counts.entries()].sort((a, b) => {
      if (b[1].votes !== a[1].votes) return b[1].votes - a[1].votes;
      return b[1].maxConf - a[1].maxConf;
    });
    return { value: ranked[0][0], isZero: false };
  }

  return { value: '', isZero: sawZero };
}

async function captureRegionWithTracking(
  setup: Setup,
  kind: 0 | 1
): Promise<{ canvas: HTMLCanvasElement; rect: Box; relocated: boolean }> {
  let rect = setup.rects[kind];
  const anchor = setup.anchors?.[kind] ?? null;

  if (!anchor) {
    const snap = await capture(setup.monitor, rect);
    return { canvas: snap.canvas, rect, relocated: false };
  }

  const probeBox = unionWithAnchor(rect, anchor, setup.monitor);
  const probeSnap = await capture(setup.monitor, probeBox);
  const score = scoreAnchorAtRect(probeSnap.canvas, [probeBox[0], probeBox[1]], rect, anchor);

  if (score >= 0.72) {
    missCounts[kind] = 0;
    const localRect: Box = [rect[0] - probeBox[0], rect[1] - probeBox[1], rect[2], rect[3]];
    return { canvas: clip(probeSnap.canvas, localRect), rect, relocated: false };
  }

  missCounts[kind] += 1;
  const searchFull = missCounts[kind] % 3 === 0;
  const searchBox: Box = searchFull
    ? [0, 0, setup.monitor[2], setup.monitor[3]]
    : buildSearchWindow(rect, anchor, setup.monitor, 180, 300);

  const searchSnap = searchFull
    ? await capture(setup.monitor)
    : await capture(setup.monitor, searchBox);

  const found = findTrackedRect(
    searchSnap.canvas,
    [searchBox[0], searchBox[1]],
    rect,
    anchor,
    setup.monitor,
    0.75
  );

  if (found) {
    missCounts[kind] = 0;
    rect = found.rect;
    const nextRects: Box[] = [...setup.rects];
    nextRects[kind] = rect;
    visionSetup.set({ ...setup, rects: nextRects });

    const localNew: Box = [rect[0] - searchBox[0], rect[1] - searchBox[1], rect[2], rect[3]];
    if (
      localNew[0] >= 0 &&
      localNew[1] >= 0 &&
      localNew[0] + localNew[2] <= searchSnap.canvas.width &&
      localNew[1] + localNew[3] <= searchSnap.canvas.height
    ) {
      return { canvas: clip(searchSnap.canvas, localNew), rect, relocated: true };
    }
    const fresh = await capture(setup.monitor, rect);
    return { canvas: fresh.canvas, rect, relocated: true };
  }

  const localRect: Box = [rect[0] - probeBox[0], rect[1] - probeBox[1], rect[2], rect[3]];
  return { canvas: clip(probeSnap.canvas, localRect), rect, relocated: false };
}

/**
 * Automatic GeoSystem -> "Vincular Cadastro" -> 2x "Diferença" (top = Lote, bottom = Construção) pipeline.
 */
async function runAutoGeosystemTick(force: boolean) {
  const target = get(visionWindowTarget);
  const wins = await listVisionWindows();
  visionAvailableWindows.set(wins);

  let matchedWin: VisionWindowInfo | undefined;
  if (target.selection === 'window' && (target.hwnd || target.title)) {
    matchedWin =
      wins.find((w) => target.hwnd && w.hwnd === target.hwnd) ??
      wins.find((w) => target.title && w.title.toLowerCase().includes(target.title.toLowerCase()));
  } else {
    matchedWin = wins.find((w) => w.hasVincularCadastro) ?? wins.find((w) => w.isGeosystem);
  }

  const winSnap = await captureTargetWindow(
    target.selection === 'window' ? target.hwnd : (matchedWin?.hwnd ?? null),
    target.selection === 'window' ? target.title : null
  );

  if (!get(visionActive)) return;

  const frameHash = hashCanvasPixels(winSnap.canvas);
  if (!force && frameHash === lastWindowFrameHash) {
    return;
  }
  lastWindowFrameHash = frameHash;

  visionLive.update((s) => ({
    ...s,
    scanning: true,
    detectedWindowTitle: matchedWin?.title || target.title || 'GeoSystem'
  }));

  // Isolate white-background internal panel ("Vincular Cadastro" area)
  const ctx = winSnap.canvas.getContext('2d')!;
  const rgba = ctx.getImageData(0, 0, winSnap.canvas.width, winSnap.canvas.height).data;
  const whiteBox = findWhiteDialogRegion(rgba, winSnap.canvas.width, winSnap.canvas.height) as Box;
  const dialogCanvas =
    whiteBox[0] === 0 &&
    whiteBox[1] === 0 &&
    whiteBox[2] === winSnap.canvas.width &&
    whiteBox[3] === winSnap.canvas.height
      ? winSnap.canvas
      : clip(winSnap.canvas, whiteBox);

  const ocrItems = await recognizeDialogItems(dialogCanvas);
  if (!get(visionActive)) return;

  const parsed = extractVincularCadastroDifferences(
    ocrItems,
    dialogCanvas.width,
    dialogCanvas.height,
    Boolean(matchedWin?.hasVincularCadastro)
  );

  if (!parsed.vincularDetected) {
    visionLive.update((s) => ({
      ...s,
      vincularOpen: false,
      scanning: false,
      message: `Monitorando ${matchedWin?.title ? `"${matchedWin.title}"` : 'o GeoSystem'} · aguardando a janela interna "Vincular Cadastro"…`
    }));
    return;
  }

  // Refine each detected numeric box with high-precision single-line OCR + leading-minus stroke detector
  let nextLotVal = parsed.lot?.value ?? '';
  let nextLotZero = Boolean(parsed.lot?.isZero);
  let nextLotShot = '';

  let nextBuiltVal = parsed.built?.value ?? '';
  let nextBuiltZero = Boolean(parsed.built?.isZero);
  let nextBuiltShot = '';

  if (parsed.lot?.box) {
    const lotCrop = clip(dialogCanvas, parsed.lot.box as Box);
    nextLotShot = lotCrop.toDataURL();
    const refined = extractBestReading(await recognize(lotCrop));
    if (refined.value || refined.isZero) {
      nextLotVal = refined.value;
      nextLotZero = refined.isZero;
    }
    manualHold[0] = false;
  }

  if (parsed.built?.box) {
    const builtCrop = clip(dialogCanvas, parsed.built.box as Box);
    nextBuiltShot = builtCrop.toDataURL();
    const refined = extractBestReading(await recognize(builtCrop));
    if (refined.value || refined.isZero) {
      nextBuiltVal = refined.value;
      nextBuiltZero = refined.isZero;
    }
    manualHold[1] = false;
  }

  if (!get(visionActive)) return;

  const bothFound = Boolean(parsed.lot && parsed.built);
  const anyFound = Boolean(parsed.lot || parsed.built);

  visionLive.update((s) => ({
    ...s,
    lotValue: manualHold[0] ? s.lotValue : nextLotVal,
    builtValue: manualHold[1] ? s.builtValue : nextBuiltVal,
    lotZero: manualHold[0] ? false : nextLotZero,
    builtZero: manualHold[1] ? false : nextBuiltZero,
    lotShot: nextLotShot || s.lotShot,
    builtShot: nextBuiltShot || s.builtShot,
    vincularOpen: true,
    lotTracked: Boolean(parsed.lot),
    builtTracked: Boolean(parsed.built),
    scanning: false,
    lastUpdated: Date.now(),
    message: bothFound
      ? 'Vincular Cadastro identificado! Diferenças de Lote (cima) e Construção (baixo) atualizadas.'
      : anyFound
        ? 'Vincular Cadastro identificado · uma Diferença lida, aguardando a segunda linha.'
        : 'Vincular Cadastro visível · procurando os campos de Diferença…'
  }));
}

export async function runVisionPollTick(force = false) {
  if (tickBusy || !get(visionActive)) return;
  if (!tauriService.isNative) return;

  const setup = get(visionSetup);
  const useManualMode =
    setup?.mode === 'manual' && validSelection(setup.rects, setup.monitor[2], setup.monitor[3]);

  tickBusy = true;
  try {
    if (!useManualMode) {
      await runAutoGeosystemTick(force);
      return;
    }

    const lotResult = await captureRegionWithTracking(setup!, 0);
    const updatedSetup = get(visionSetup) ?? setup!;
    const builtResult = await captureRegionWithTracking(updatedSetup, 1);
    if (!get(visionActive)) return;

    const h0 = hashCanvasPixels(lotResult.canvas);
    const h1 = hashCanvasPixels(builtResult.canvas);
    const changed0 = force || lotResult.relocated || h0 !== lastHashes[0];
    const changed1 = force || builtResult.relocated || h1 !== lastHashes[1];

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
      nextLotShot = lotResult.canvas.toDataURL();
      const r0 = extractBestReading(await recognize(lotResult.canvas));
      nextLotVal = r0.value;
      nextLotZero = r0.isZero;
    }

    if (changed1) {
      lastHashes[1] = h1;
      manualHold[1] = false;
      nextBuiltShot = builtResult.canvas.toDataURL();
      const r1 = extractBestReading(await recognize(builtResult.canvas));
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
      lotTracked: lotResult.relocated || s.lotTracked,
      builtTracked: builtResult.relocated || s.builtTracked,
      demo: false,
      scanning: false,
      lastUpdated: Date.now(),
      message: 'Monitorando regiões calibradas de Lote e Construção em tempo real.'
    }));
  } catch (err) {
    visionLive.update((s) => ({
      ...s,
      scanning: false,
      vincularOpen: false,
      message: `${String(err)}`
    }));
  } finally {
    tickBusy = false;
  }
}

export async function activateVision(crops?: HTMLCanvasElement[]) {
  window.clearInterval(pollTimer);
  pollTimer = 0;

  if (crops && crops.length >= 2) {
    visionBusy.set(true);
    visionLive.update((s) => ({
      ...s,
      scanning: true,
      demo: false,
      message: 'Iniciando leitura de Lote e Construção…'
    }));
    try {
      const r0 = extractBestReading(await recognize(crops[0]));
      const r1 = extractBestReading(await recognize(crops[1]));
      lastHashes = [hashCanvasPixels(crops[0]), hashCanvasPixels(crops[1])];
      manualHold = [false, false];
      missCounts = [0, 0];
      visionLive.set({
        lotValue: r0.value,
        builtValue: r1.value,
        lotZero: r0.isZero,
        builtZero: r1.isZero,
        lotShot: crops[0].toDataURL(),
        builtShot: crops[1].toDataURL(),
        lotTracked: false,
        builtTracked: false,
        vincularOpen: true,
        detectedWindowTitle: '',
        demo: false,
        scanning: false,
        lastUpdated: Date.now(),
        message: 'Vision ativo em tempo real.'
      });
    } finally {
      visionBusy.set(false);
    }
    visionActive.set(true);
    if (tauriService.isNative) {
      pollTimer = window.setInterval(() => {
        void runVisionPollTick(false);
      }, 1100);
    }
    return;
  }

  lastHashes = [0, 0];
  lastWindowFrameHash = 0;
  manualHold = [false, false];
  missCounts = [0, 0];
  visionActive.set(true);
  const setup = get(visionSetup);
  const isManual = setup?.mode === 'manual';
  visionLive.update((s) => ({
    ...s,
    demo: false,
    message: isManual
      ? 'Vision ativo em tempo real nas áreas calibradas.'
      : 'Procurando automaticamente a janela do GeoSystem e "Vincular Cadastro"…'
  }));

  if (tauriService.isNative) {
    await runVisionPollTick(true);
    pollTimer = window.setInterval(() => {
      void runVisionPollTick(false);
    }, 1150);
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
    vincularOpen: false,
    lotTracked: false,
    builtTracked: false,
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

export function applyCalibrationCrops(source: HTMLCanvasElement, rects: Box[], bounds: Box) {
  const pair = rects.slice(0, 2);
  const crops = pair.map((r) => clip(source, r));
  const anchors: (AnchorTemplate | null)[] = [
    extractAnchorTemplate(source, pair[0]),
    extractAnchorTemplate(source, pair[1])
  ];
  saveVisionSetup({ monitor: bounds, rects: pair, auto: true, anchors, track: true, mode: 'manual' });
  return activateVision(crops);
}

export function detectAreaDivergenceKind(item: Item): 0 | 1 | -1 {
  return classifyAreaKind(item) as 0 | 1 | -1;
}

export function previewLiveDivergence(kind: 0 | 1, city: City): string {
  const live = get(visionLive);
  const value = kind === 0 ? live.lotValue : live.builtValue;
  if (numberBR(value) === null) return '';
  const templates = loadCityVisionTemplates(city);
  return preview(value, templates, kind);
}

export function formatDivergenceWithVision(
  item: Item,
  city: City,
  live: VisionLiveState,
  active: boolean
): { text: string; adjusted: boolean; badge: string } {
  const fallback = directText(item.text);
  if (!active) return { text: fallback, adjusted: false, badge: '' };

  const kind = classifyAreaKind(item);
  if (kind === -1) return { text: fallback, adjusted: false, badge: '' };

  const rawValue = kind === 0 ? live.lotValue : live.builtValue;
  const num = numberBR(rawValue);
  if (num === null) return { text: fallback, adjusted: false, badge: '' };

  const absFormatted = Math.abs(num).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  const liveSign = num < 0 ? -1 : 1;
  const itemSign = classifyAreaSign(item);

  if (itemSign === 0 || itemSign === liveSign) {
    const filled = validTemplate(item.text)
      ? fillTemplate(item.text, { X: absFormatted })
      : preview(rawValue, loadCityVisionTemplates(city), kind);
    return {
      text: filled || fallback,
      adjusted: true,
      badge: `Vision · ${num > 0 ? '+' : '-'}${absFormatted} m²`
    };
  }

  return { text: fallback, adjusted: false, badge: '' };
}

export function findBestVisionPickerIndex(items: Item[], live: VisionLiveState, active: boolean): number {
  if (!active || !items.length) return 0;
  for (let i = 0; i < items.length; i++) {
    const kind = classifyAreaKind(items[i]);
    if (kind === -1) continue;
    const rawValue = kind === 0 ? live.lotValue : live.builtValue;
    const num = numberBR(rawValue);
    if (num === null) continue;
    const liveSign = num < 0 ? -1 : 1;
    const itemSign = classifyAreaSign(items[i]);
    if (itemSign === liveSign) return i;
  }
  return 0;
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
  const itemSlot = enhancedAreaSlot(item);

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
