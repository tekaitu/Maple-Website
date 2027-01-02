import crypto from 'node:crypto';

export const BUG_SOURCES = [
  'backend_runtime',
  'api_error',
  'frontend_js',
  'frontend_rejection',
  'database',
  'auth_anomaly',
  'payment_webhook',
  'external_integration',
  'scheduled_job',
  'security',
] as const;

export type BugSource = (typeof BUG_SOURCES)[number];

export const BUG_SEVERITIES = [
  'critical',
  'high',
  'medium',
  'low',
  'informational',
] as const;

export type BugSeverity = (typeof BUG_SEVERITIES)[number];

export const BUG_STATUSES = [
  'detected',
  'investigating',
  'confirmed',
  'fix_in_progress',
  'resolved',
  'reopened',
  'ignored',
] as const;

export type BugStatus = (typeof BUG_STATUSES)[number];

export const BUG_SOURCE_LABELS: Record<BugSource, string> = {
  backend_runtime: 'Backend Runtime',
  api_error: 'API Error (5xx)',
  frontend_js: 'Frontend JS Exception',
  frontend_rejection: 'Frontend Promise Rejection',
  database: 'Database',
  auth_anomaly: 'Auth Anomaly',
  payment_webhook: 'Payment / Webhook',
  external_integration: 'External Integration',
  scheduled_job: 'Scheduled Job',
  security: 'Security Event',
};

export const BUG_SEVERITY_LABELS: Record<BugSeverity, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  informational: 'Informational',
};

export const BUG_STATUS_LABELS: Record<BugStatus, string> = {
  detected: 'Detected',
  investigating: 'Investigating',
  confirmed: 'Confirmed',
  fix_in_progress: 'Fix in Progress',
  resolved: 'Resolved',
  reopened: 'Reopened',
  ignored: 'Ignored / False Positive',
};

export const BUG_SEVERITY_RANK: Record<BugSeverity, number> = {
  critical: 5,
  high: 4,
  medium: 3,
  low: 2,
  informational: 1,
};

export const INSTRUMENTED_BUG_SOURCES: {
  source: BugSource;
  status: 'active';
  description: string;
}[] = [
  {
    source: 'backend_runtime',
    status: 'active',
    description: 'Node.js uncaughtExceptionMonitor and unhandledRejection hooks in server.ts.',
  },
  {
    source: 'api_error',
    status: 'active',
    description: 'Express error-handling middleware and unexpected 5xx API response interceptor in server/app.ts.',
  },
  {
    source: 'frontend_js',
    status: 'active',
    description: 'Global window "error" listener in src/lib/bugReporter.ts reporting to /api/v1/telemetry/client-error.',
  },
  {
    source: 'frontend_rejection',
    status: 'active',
    description: 'Global window "unhandledrejection" listener in src/lib/bugReporter.ts.',
  },
  {
    source: 'database',
    status: 'active',
    description: 'PostgreSQL pool connect/query unexpected failures via server/db/client.ts reporter hook (skips bug-tracker tables).',
  },
  {
    source: 'auth_anomaly',
    status: 'active',
    description: 'Unexpected Microsoft/Discord OAuth start & callback failures and identity verification anomalies in server/routes/oauthRoutes.ts.',
  },
  {
    source: 'payment_webhook',
    status: 'active',
    description: 'Tebex checkout creation, lookup, and webhook processing errors in server/routes/tebexRoutes.ts.',
  },
  {
    source: 'external_integration',
    status: 'active',
    description: 'External OAuth/provider call failures reported from OAuth and Tebex integration routes.',
  },
  {
    source: 'scheduled_job',
    status: 'active',
    description: 'Scheduled support workflow interval failures in server.ts.',
  },
  {
    source: 'security',
    status: 'active',
    description: 'Explicitly flagged security anomalies (e.g., forged state/signature anomalies or unexpected CSRF/auth bypass faults).',
  },
];

export const DEFAULT_ALERT_COOLDOWN_MS = 6 * 60 * 60 * 1000; // 6 hours

export interface BugIssueDto {
  id: string;
  fingerprint: string;
  title: string;
  summary: string;
  source: BugSource;
  severity: BugSeverity;
  status: BugStatus;
  service: string;
  component: string | null;
  environment: string;
  releaseVersion: string | null;
  httpMethod: string | null;
  httpPath: string | null;
  httpStatus: number | null;
  errorName: string | null;
  sanitizedMessage: string;
  sanitizedStack: string | null;
  context: Record<string, unknown>;
  occurrenceCount: number;
  firstSeenAtIso: string;
  lastSeenAtIso: string;
  resolvedAtIso: string | null;
  reopenedCount: number;
  assignedToUserId: string | null;
  assignedToHandle: string | null;
  lastNotifiedAtIso: string | null;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface BugOccurrenceDto {
  id: string;
  issueId: string;
  severity: BugSeverity;
  httpMethod: string | null;
  httpPath: string | null;
  httpStatus: number | null;
  sanitizedMessage: string;
  sanitizedStack: string | null;
  context: Record<string, unknown>;
  environment: string;
  releaseVersion: string | null;
  createdAtIso: string;
}

export interface BugNoteDto {
  id: string;
  issueId: string;
  authorUserId: string | null;
  authorHandle: string;
  body: string;
  noteType: 'note' | 'status_change' | 'assignment' | 'auto_reopen' | 'auto_alert';
  createdAtIso: string;
}

export interface BugAlertDto {
  id: string;
  issueId: string;
  severity: BugSeverity;
  title: string;
  message: string;
  isRead: boolean;
  createdAtIso: string;
}

const SENSITIVE_KEY_PATTERN =
  /(pass(word|phrase)?|secret|token|authorization|cookie|session|api[-_]?key|private[-_]?key|credential|nonce|verifier|email|ipaddress|client[-_]?secret|signature|x-signature|set-cookie)/i;

const EMAIL_PATTERN = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const BEARER_PATTERN = /(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi;
const JWT_PATTERN = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}\b/g;
const QUERY_SECRET_PATTERN =
  /([?&](?:token|access_token|id_token|refresh_token|code|secret|password|sig|signature|key|api_key|session|state|code_verifier)=)[^&\s"'<>]+/gi;
const HEADER_SECRET_PATTERN =
  /(\b(?:authorization|cookie|set-cookie|x-api-key|x-signature|password|client_secret|secret|access_token|refresh_token|id_token|token|api_key|private_key|signature|code_verifier)["']?\s*[:=]\s*["']?)[^\s"',}\]]+/gi;
const LONG_SECRET_HEX_OR_B64 = /\b[A-Fa-f0-9]{40,}\b/g;
const IPV4_PATTERN = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
const UUID_PATTERN =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const DB_URL_PATTERN = /(postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^@\s]+@/gi;

export function sanitizeDiagnosticText(input: string | null | undefined, maxLen = 4000): string {
  if (!input) return '';
  let text = String(input);
  text = text.replace(DB_URL_PATTERN, '$1://[REDACTED]@');
  text = text.replace(BEARER_PATTERN, '$1[REDACTED]');
  text = text.replace(JWT_PATTERN, '[REDACTED_JWT]');
  text = text.replace(QUERY_SECRET_PATTERN, '$1[REDACTED]');
  text = text.replace(HEADER_SECRET_PATTERN, '$1[REDACTED]');
  text = text.replace(EMAIL_PATTERN, '[REDACTED_EMAIL]');
  text = text.replace(LONG_SECRET_HEX_OR_B64, '[REDACTED_SECRET]');
  if (text.length > maxLen) {
    text = `${text.slice(0, maxLen)}\n…[truncated]`;
  }
  return text;
}

export function sanitizePathForGrouping(rawPath: string | null | undefined): string {
  if (!rawPath) return '';
  const withoutQuery = rawPath.split('?')[0] ?? rawPath;
  return withoutQuery
    .replace(UUID_PATTERN, ':uuid')
    .replace(/\/[a-z]{2,8}_[A-Za-z0-9]{8,}/g, '/:id')
    .replace(/\/\d{4,}/g, '/:num')
    .slice(0, 180);
}

export function sanitizeContextObject(
  input: unknown,
  depth = 0,
): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input) || depth > 3) {
    return {};
  }
  const out: Record<string, unknown> = {};
  const entries = Object.entries(input as Record<string, unknown>).slice(0, 25);
  for (const [key, val] of entries) {
    const safeKey = key.slice(0, 60);
    if (SENSITIVE_KEY_PATTERN.test(safeKey)) {
      out[safeKey] = '[REDACTED]';
      continue;
    }
    if (val === null || typeof val === 'boolean' || typeof val === 'number') {
      out[safeKey] = val;
    } else if (typeof val === 'string') {
      out[safeKey] = sanitizeDiagnosticText(val, 400).replace(IPV4_PATTERN, '[IP]');
    } else if (Array.isArray(val)) {
      out[safeKey] = val.slice(0, 8).map((item) =>
        typeof item === 'string'
          ? sanitizeDiagnosticText(item, 160)
          : typeof item === 'number' || typeof item === 'boolean' || item === null
            ? item
            : '[OBJECT]',
      );
    } else if (typeof val === 'object') {
      out[safeKey] = sanitizeContextObject(val, depth + 1);
    }
  }
  return out;
}

export function normalizeMessageForFingerprint(message: string): string {
  return sanitizeDiagnosticText(message, 400)
    .replace(UUID_PATTERN, '<uuid>')
    .replace(IPV4_PATTERN, '<ip>')
    .replace(/\b\d{4,}\b/g, '<num>')
    .replace(/['"`][^'"`]{24,}['"`]/g, '<str>')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function extractTopStackFrame(stack: string | null | undefined): string {
  if (!stack) return '';
  const lines = stack.split('\n').map((l) => l.trim());
  for (const line of lines) {
    if (line.startsWith('at ') && !line.includes('node:internal')) {
      return sanitizeDiagnosticText(line, 220)
        .replace(/:\d+:\d+\)?$/, '')
        .toLowerCase();
    }
  }
  return '';
}

export function computeBugFingerprint(input: {
  source: BugSource;
  service: string;
  errorName?: string | null;
  message: string;
  stack?: string | null;
  httpPath?: string | null;
}): string {
  const parts = [
    input.source,
    input.service.trim().toLowerCase(),
    (input.errorName ?? '').trim().toLowerCase(),
    sanitizePathForGrouping(input.httpPath).toLowerCase(),
    normalizeMessageForFingerprint(input.message),
    extractTopStackFrame(input.stack),
  ];
  return crypto.createHash('sha256').update(parts.join('|'), 'utf8').digest('hex').slice(0, 32);
}

export function shouldIgnoreExpectedError(input: {
  source: BugSource;
  httpStatus?: number | null;
  message?: string;
}): boolean {
  const status = typeof input.httpStatus === 'number' ? input.httpStatus : null;
  const msg = (input.message ?? '').toLowerCase();
  if (input.source === 'security') {
    return false;
  }
  if (input.source === 'auth_anomaly' || input.source === 'external_integration') {
    if (msg.includes('access_denied') || msg.includes('cancelled by user')) {
      return true;
    }
    if (input.source === 'auth_anomaly') {
      return false;
    }
  }
  // Ignore routine client-side validation / auth / not-found / rate-limit responses.
  if (status !== null && status >= 400 && status < 500 && status !== 408) {
    return true;
  }
  if (
    input.source === 'frontend_js' ||
    input.source === 'frontend_rejection'
  ) {
    if (
      msg === 'script error.' ||
      msg.includes('resizeobserver loop') ||
      msg.includes('chrome-extension://') ||
      msg.includes('moz-extension://') ||
      msg.includes('the user aborted a request') ||
      msg.includes('aborted')
    ) {
      return true;
    }
  }
  return false;
}

export function classifyBugSeverity(input: {
  source: BugSource;
  httpStatus?: number | null;
  message: string;
  occurrenceCount?: number;
  reopenedCount?: number;
}): BugSeverity {
  const msg = input.message.toLowerCase();
  const count = input.occurrenceCount ?? 1;
  const reopened = input.reopenedCount ?? 0;

  let base: BugSeverity = 'medium';

  if (input.source === 'payment_webhook') {
    base = 'critical';
  } else if (input.source === 'database') {
    base =
      /connection refused|connection terminated|econnrefused|too many clients|timeout|deadlock|fatal|pool/i.test(
        msg,
      )
        ? 'critical'
        : 'high';
  } else if (input.source === 'security') {
    base = /bypass|forgery|signature|injection|escalation|token leak/i.test(msg)
      ? 'critical'
      : 'high';
  } else if (input.source === 'backend_runtime') {
    base = /uncaughtexception|out of memory|oom|fatal/i.test(msg) ? 'critical' : 'high';
  } else if (input.source === 'auth_anomaly') {
    base = /jwks|signature|issuer|nonce|spoof/i.test(msg) ? 'high' : 'medium';
  } else if (input.source === 'api_error') {
    base = input.httpStatus && input.httpStatus >= 502 ? 'high' : 'high';
  } else if (input.source === 'external_integration') {
    base = /timeout|econnrefused|5\d\d/i.test(msg) ? 'medium' : 'low';
  } else if (input.source === 'scheduled_job') {
    base = 'medium';
  } else if (input.source === 'frontend_js' || input.source === 'frontend_rejection') {
    base = /chunkloaderror|typeerror|referenceerror|cannot read properties/i.test(msg)
      ? 'medium'
      : 'low';
  }

  // Frequency & regression escalation (never downgrade).
  if (count >= 50 && BUG_SEVERITY_RANK[base] < BUG_SEVERITY_RANK.high) {
    base = 'high';
  } else if (count >= 15 && BUG_SEVERITY_RANK[base] < BUG_SEVERITY_RANK.medium) {
    base = 'medium';
  }
  if (reopened >= 2 && BUG_SEVERITY_RANK[base] < BUG_SEVERITY_RANK.high) {
    base = 'high';
  }
  return base;
}

export function shouldNotifyStaffForBug(params: {
  severity: BugSeverity;
  status: BugStatus;
  isNew: boolean;
  wasReopened: boolean;
  lastNotifiedAtIso: string | null;
  lastNotifiedSeverity: string | null;
  nowMs?: number;
  cooldownMs?: number;
}): boolean {
  if (params.status === 'ignored' || params.status === 'resolved') return false;
  if (params.severity !== 'critical' && params.severity !== 'high') return false;
  if (params.isNew || params.wasReopened) return true;

  // Escalated from high -> critical should re-alert even within cooldown.
  if (
    params.severity === 'critical' &&
    params.lastNotifiedSeverity &&
    params.lastNotifiedSeverity !== 'critical'
  ) {
    return true;
  }

  if (!params.lastNotifiedAtIso) return true;
  const lastMs = Date.parse(params.lastNotifiedAtIso);
  if (!Number.isFinite(lastMs)) return true;
  const nowMs = params.nowMs ?? Date.now();
  const cooldownMs = params.cooldownMs ?? DEFAULT_ALERT_COOLDOWN_MS;
  return nowMs - lastMs >= cooldownMs;
}
