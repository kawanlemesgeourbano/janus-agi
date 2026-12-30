// Layer 4: Privacy-safe in-app diagnostic log recorder and exporter.
import { APP_VERSION } from '../app/config';
import { tauriService } from './tauri';

export type LogLevel = 'INFO' | 'WARN' | 'ERROR';

export type LogEntry = {
  ts: string;
  level: LogLevel;
  area: string;
  message: string;
};

const MAX_ENTRIES = 600;
const entries: LogEntry[] = [];
let installed = false;

function redactSensitive(raw: string): string {
  return String(raw || '')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
    .replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[REDACTED_API_KEY]')
    .replace(/\bsk-[0-9A-Za-z_-]{16,}\b/g, '[REDACTED_API_KEY]')
    .replace(/([a-zA-Z0-9._%+-]+)@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g, '[EMAIL]')
    .replace(/("(?:password|token|apiKey|access_token|refresh_token|secret)"\s*:\s*)"[^"]*"/gi, '$1"[REDACTED]"')
    .slice(0, 1200);
}

function stringifyArg(arg: unknown): string {
  if (arg instanceof Error) {
    return `${arg.name}: ${arg.message}${arg.stack ? `\n${arg.stack.split('\n').slice(0, 4).join('\n')}` : ''}`;
  }
  if (typeof arg === 'string') return arg;
  try {
    return JSON.stringify(arg);
  } catch {
    return String(arg);
  }
}

export function logEvent(area: string, message: string, level: LogLevel = 'INFO') {
  entries.push({
    ts: new Date().toISOString(),
    level,
    area: area.slice(0, 32),
    message: redactSensitive(message)
  });
  if (entries.length > MAX_ENTRIES) {
    entries.splice(0, entries.length - MAX_ENTRIES);
  }
}

export function installGlobalLogger() {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  logEvent('app', `Janus ${APP_VERSION} iniciado (${tauriService.isNative ? 'desktop-native' : 'web'})`);

  const origError = console.error.bind(console);
  const origWarn = console.warn.bind(console);

  console.error = (...args: unknown[]) => {
    logEvent('console', args.map(stringifyArg).join(' '), 'ERROR');
    origError(...args);
  };

  console.warn = (...args: unknown[]) => {
    logEvent('console', args.map(stringifyArg).join(' '), 'WARN');
    origWarn(...args);
  };

  window.addEventListener('error', (e) => {
    const loc = e.filename ? ` (${e.filename}:${e.lineno}:${e.colno})` : '';
    logEvent('window', `${e.message || 'Uncaught error'}${loc}`, 'ERROR');
  });

  window.addEventListener('unhandledrejection', (e) => {
    logEvent('promise', `Unhandled rejection: ${stringifyArg(e.reason)}`, 'ERROR');
  });
}

export function getLogCount(): number {
  return entries.length;
}

export function buildDiagnosticReport(extraContext?: Record<string, unknown>): string {
  const now = new Date();
  const headerLines = [
    '============================================================',
    `JANUS DIAGNOSTIC LOGS · v${APP_VERSION}`,
    `Gerado em: ${now.toLocaleString('pt-BR')} (${now.toISOString()})`,
    `Modo: ${tauriService.isNative ? 'Windows Desktop (Tauri)' : 'Navegador Web'}`,
    `Tela / Janela: ${typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight} (DPR ${window.devicePixelRatio || 1})` : 'n/a'}`,
    `User-Agent: ${typeof navigator !== 'undefined' ? navigator.userAgent : 'n/a'}`,
    '============================================================'
  ];

  if (extraContext && Object.keys(extraContext).length > 0) {
    headerLines.push('ESTADO ATUAL:');
    for (const [k, v] of Object.entries(extraContext)) {
      headerLines.push(`  - ${k}: ${redactSensitive(stringifyArg(v))}`);
    }
    headerLines.push('------------------------------------------------------------');
  }

  headerLines.push(`EVENTOS REGISTRADOS (${entries.length}):`);
  for (const item of entries) {
    headerLines.push(`[${item.ts}] [${item.level}] [${item.area}] ${item.message}`);
  }
  headerLines.push('');

  return headerLines.join('\n');
}

function makeLogFilename(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `janus-logs-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.txt`;
}

export async function exportDiagnosticLogs(extraContext?: Record<string, unknown>): Promise<{ savedPath: string }> {
  const report = buildDiagnosticReport(extraContext);
  const filename = makeLogFilename();

  if (tauriService.isNative) {
    const savedPath = await tauriService.exportLogsFile(filename, report);
    logEvent('logs', `Logs exportados para ${savedPath}`);
    return { savedPath };
  }

  const blob = new Blob([report], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  logEvent('logs', `Logs baixados (${filename})`);
  return { savedPath: filename };
}

export async function copyDiagnosticLogs(extraContext?: Record<string, unknown>): Promise<void> {
  const report = buildDiagnosticReport(extraContext);
  if (tauriService.isNative && report.length <= 9800) {
    await tauriService.copyText(report);
  } else {
    await navigator.clipboard.writeText(report);
  }
  logEvent('logs', 'Logs copiados para a área de transferência');
}
