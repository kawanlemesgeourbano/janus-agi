// Layer 3: Persistent per-project activity & audit accumulator for the "Panorama do Projeto" PDF report.
import { writable } from 'svelte/store';

export type PanoramaRunKind =
  | 'check-activities'
  | 'check-cross'
  | 'check-descriptions'
  | 'check-basic'
  | 'qgis-cadastro';

export type PanoramaRunEntry = {
  id: string;
  kind: PanoramaRunKind;
  label: string;
  sourceName: string;
  timestamp: string;
  totalRecords: number;
  affectedRecords: number;
  totalIssues: number;
  unmatchedCount?: number;
  topIssueTypes: { label: string; count: number }[];
  sampleFindings: { code: string; detail: string }[];
};

const STORAGE_PREFIX = 'janus.panorama.v1.';
const MAX_RUNS_PER_PROJECT = 40;

export const panoramaTick = writable(0);

function storageKey(cityId: string): string {
  return `${STORAGE_PREFIX}${cityId || 'default'}`;
}

export function loadProjectPanoramaHistory(cityId: string): PanoramaRunEntry[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey(cityId)) || '[]');
    if (Array.isArray(raw)) {
      return raw.filter((r) => r && typeof r.id === 'string' && typeof r.label === 'string');
    }
  } catch {
    /* Ignore malformed history */
  }
  return [];
}

export function recordProjectPanoramaRun(
  cityId: string,
  entry: Omit<PanoramaRunEntry, 'id' | 'timestamp'>
): PanoramaRunEntry {
  const full: PanoramaRunEntry = {
    ...entry,
    id: `run-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    topIssueTypes: (entry.topIssueTypes || []).slice(0, 8),
    sampleFindings: (entry.sampleFindings || []).slice(0, 25)
  };
  if (typeof localStorage !== 'undefined') {
    try {
      const prev = loadProjectPanoramaHistory(cityId);
      const next = [full, ...prev].slice(0, MAX_RUNS_PER_PROJECT);
      localStorage.setItem(storageKey(cityId), JSON.stringify(next));
      panoramaTick.update((n) => n + 1);
    } catch {
      /* Storage full or unavailable */
    }
  }
  return full;
}

export function clearProjectPanoramaHistory(cityId: string) {
  if (typeof localStorage === 'undefined') return;
  localStorage.removeItem(storageKey(cityId));
  panoramaTick.update((n) => n + 1);
}
