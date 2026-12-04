export interface ClientErrorLog {
  id: string;
  at: string;
  page: string;
  source: string;
  message: string;
  stack?: string;
  count?: number;
}

export const MAX_CLIENT_ERROR_LOGS = 50;
export const MAX_BREADCRUMBS = 80;

export interface Breadcrumb { at: string; event: string; detail: string }

const LIST_KEY = 'nexora-client-error-logs';
const LAST_KEY = 'nexora-last-client-error';
const BREADCRUMB_KEY = 'nexora-breadcrumbs';

function normalizeEntry(raw: any): ClientErrorLog | null {
  if (!raw || typeof raw !== 'object') return null;
  const message = String(raw.message ?? '').slice(0, 4000);
  if (!message) return null;
  return {
    id: String(raw.id ?? `${raw.at ?? ''}:${message.slice(0, 80)}`),
    at: String(raw.at ?? new Date().toISOString()),
    page: String(raw.page ?? 'app'),
    source: String(raw.source ?? 'client'),
    message,
    stack: raw.stack ? String(raw.stack).slice(0, 8000) : undefined,
    count: typeof raw.count === 'number' && raw.count > 1 ? raw.count : undefined,
  };
}

export function normalizeClientErrors(raw: unknown): ClientErrorLog[] {
  const parsed = typeof raw === 'string' ? (() => { try { return JSON.parse(raw); } catch { return null; } })() : raw;
  const list = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
  const seen = new Set<string>();
  const entries: ClientErrorLog[] = [];
  for (const item of list) {
    const entry = normalizeEntry(item);
    if (!entry || seen.has(entry.id)) continue;
    seen.add(entry.id);
    entries.push(entry);
  }
  return entries.sort((a, b) => b.at.localeCompare(a.at)).slice(0, MAX_CLIENT_ERROR_LOGS);
}

export function loadClientErrors(): ClientErrorLog[] {
  try {
    const list = normalizeClientErrors(localStorage.getItem(LIST_KEY) ?? '[]');
    if (list.length) return list;
    return normalizeClientErrors(localStorage.getItem(LAST_KEY) ?? '[]');
  } catch {
    return [];
  }
}

export function saveClientErrors(entries: ClientErrorLog[]): ClientErrorLog[] {
  const normalized = normalizeClientErrors(entries);
  try {
    localStorage.setItem(LIST_KEY, JSON.stringify(normalized));
    if (normalized[0]) localStorage.setItem(LAST_KEY, JSON.stringify(normalized[0]));
    else localStorage.removeItem(LAST_KEY);
  } catch { /* storage may be unavailable */ }
  return normalized;
}

export function saveClientError(message: string, stack?: string, source = 'client') {
  const now = new Date();
  const cleanMessage = String(message).slice(0, 4000);
  const page = window.location.hash || window.location.pathname || 'app';
  const entries = loadClientErrors();
  const recent = entries.find((entry) => entry.message === cleanMessage && entry.page === page && entry.source === source && now.getTime() - new Date(entry.at).getTime() < 60000);
  if (recent) {
    recent.at = now.toISOString();
    recent.count = (recent.count ?? 1) + 1;
    if (stack && !recent.stack) recent.stack = String(stack).slice(0, 8000);
    saveClientErrors(entries);
    return recent;
  }
  const entry: ClientErrorLog = {
    id: `${now.getTime()}-${Math.random().toString(36).slice(2, 10)}`,
    at: now.toISOString(),
    page,
    source,
    message: cleanMessage,
    stack: stack ? String(stack).slice(0, 8000) : undefined,
  };
  saveClientErrors([entry, ...entries]);
  return entry;
}

export function loadClientError(): ClientErrorLog | null {
  return loadClientErrors()[0] ?? null;
}

export function clearClientErrors() {
  try {
    localStorage.removeItem(LIST_KEY);
    localStorage.removeItem(LAST_KEY);
  } catch { /* ignore */ }
}

export function clearClientError() {
  clearClientErrors();
}

export function loadBreadcrumbs(): Breadcrumb[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(BREADCRUMB_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && typeof item === 'object').map((item) => ({ at: String(item.at ?? ''), event: String(item.event ?? ''), detail: String(item.detail ?? '') })).slice(0, MAX_BREADCRUMBS);
  } catch { return []; }
}

export function recordBreadcrumb(event: string, detail = '') {
  const entry: Breadcrumb = { at: new Date().toISOString(), event: String(event).slice(0, 80), detail: String(detail).slice(0, 240) };
  try { localStorage.setItem(BREADCRUMB_KEY, JSON.stringify([entry, ...loadBreadcrumbs()].slice(0, MAX_BREADCRUMBS))); } catch { /* breadcrumb must never break navigation */ }
  return entry;
}

export function clearBreadcrumbs() {
  try { localStorage.removeItem(BREADCRUMB_KEY); } catch { /* ignore */ }
}

export function formatClientErrors(entries: ClientErrorLog[], panicLog?: string | null, androidCrashLog?: string | null, breadcrumbs: Breadcrumb[] = [], androidExitLog?: string | null) {
  const lines = [`NEXORA log error (${entries.length} entri client, maks ${MAX_CLIENT_ERROR_LOGS})`];
  for (const entry of entries) {
    lines.push('', `[${entry.at}] ${entry.source} • ${entry.page}${entry.count ? ` • ${entry.count}x` : ''}`, entry.message);
    if (entry.stack) lines.push(entry.stack);
  }
  if (panicLog) lines.push('', '[Rust panic terakhir]', panicLog);
  if (androidCrashLog) lines.push('', '[Android crash terakhir]', androidCrashLog);
  if (androidExitLog) lines.push('', '[Riwayat keluar Android]', androidExitLog);
  if (breadcrumbs.length) {
    lines.push('', '[Jejak terakhir sebelum crash]');
    for (const crumb of [...breadcrumbs].reverse()) lines.push(`[${crumb.at}] ${crumb.event}${crumb.detail ? ` • ${crumb.detail}` : ''}`);
  }
  return lines.join('\n');
}

export function installClientErrorCapture(onError?: (entry: ClientErrorLog) => void) {
  const onWindowError = (event: ErrorEvent) => {
    const entry = saveClientError(event.message || 'Unknown window error', event.error?.stack, 'window-error');
    onError?.(entry);
  };
  const onUnhandled = (event: PromiseRejectionEvent) => {
    const reason = event.reason;
    const entry = saveClientError(reason instanceof Error ? reason.message : String(reason), reason instanceof Error ? reason.stack : undefined, 'unhandled-rejection');
    onError?.(entry);
  };
  const originalConsoleError = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    try {
      const message = args.map((arg) => arg instanceof Error ? arg.message : typeof arg === 'string' ? arg : JSON.stringify(arg)).join(' ').slice(0, 4000);
      const stack = args.find((arg): arg is Error => arg instanceof Error)?.stack;
      if (message) onError?.(saveClientError(message, stack, 'console-error'));
    } catch { /* logging must never break the app */ }
    originalConsoleError(...args);
  };
  window.addEventListener('error', onWindowError);
  window.addEventListener('unhandledrejection', onUnhandled);
  return () => {
    window.removeEventListener('error', onWindowError);
    window.removeEventListener('unhandledrejection', onUnhandled);
    console.error = originalConsoleError;
  };
}
