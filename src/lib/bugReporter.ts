let installed = false;
const reportedKeys = new Map<string, number>();
let windowCount = 0;
let windowStartMs = Date.now();

const DEDUPE_COOLDOWN_MS = 60_000;
const MAX_REPORTS_PER_MINUTE = 8;

function shouldSend(key: string): boolean {
  const now = Date.now();
  if (now - windowStartMs >= 60_000) {
    windowStartMs = now;
    windowCount = 0;
  }
  if (windowCount >= MAX_REPORTS_PER_MINUTE) return false;
  const last = reportedKeys.get(key) ?? 0;
  if (now - last < DEDUPE_COOLDOWN_MS) return false;
  reportedKeys.set(key, now);
  if (reportedKeys.size > 100) {
    const oldest = reportedKeys.keys().next().value;
    if (oldest) reportedKeys.delete(oldest);
  }
  windowCount += 1;
  return true;
}

function isIgnorableClientMessage(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    !lower.trim() ||
    lower === 'script error.' ||
    lower.includes('resizeobserver loop') ||
    lower.includes('chrome-extension://') ||
    lower.includes('moz-extension://') ||
    lower.includes('failed to fetch') && lower.includes('abort')
  );
}

function sendClientError(payload: {
  source: 'frontend_js' | 'frontend_rejection';
  errorName: string | null;
  message: string;
  stack: string | null;
  route: string;
  component?: string;
}): void {
  if (isIgnorableClientMessage(payload.message)) return;
  const key = `${payload.source}:${payload.errorName ?? ''}:${payload.message.slice(0, 120)}:${payload.route}`;
  if (!shouldSend(key)) return;

  try {
    const body = JSON.stringify(payload);
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([body], {type: 'application/json'});
      if (navigator.sendBeacon('/api/v1/telemetry/client-error', blob)) {
        return;
      }
    }
    void fetch('/api/v1/telemetry/client-error', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body,
      keepalive: true,
      credentials: 'omit',
    }).catch(() => undefined);
  } catch {
    // Client bug reporting must never throw or disturb the user experience.
  }
}

export function installClientBugReporter(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  window.addEventListener('error', (event) => {
    const err = event.error instanceof Error ? event.error : null;
    const message = err?.message || event.message || '';
    if (!message) return;
    if (event.filename && /(?:chrome|moz|safari)-extension:\/\//i.test(event.filename)) return;
    sendClientError({
      source: 'frontend_js',
      errorName: err?.name || 'Error',
      message: message.slice(0, 1000),
      stack: err?.stack?.slice(0, 3500) ?? null,
      route: window.location.pathname.slice(0, 180),
      component: 'window.onerror',
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason: unknown = event.reason;
    const err = reason instanceof Error ? reason : null;
    const message = err?.message || (typeof reason === 'string' ? reason : 'Unhandled promise rejection');
    if (!message) return;
    sendClientError({
      source: 'frontend_rejection',
      errorName: err?.name || 'UnhandledRejection',
      message: message.slice(0, 1000),
      stack: err?.stack?.slice(0, 3500) ?? null,
      route: window.location.pathname.slice(0, 180),
      component: 'window.unhandledrejection',
    });
  });
}
