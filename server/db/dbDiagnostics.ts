export type DbTimeoutCategory =
  | 'query_timeout'
  | 'statement_timeout'
  | 'lock_timeout'
  | 'connect_timeout'
  | 'connection_error';

export interface ClassifiedPgError {
  pgCode: string | null;
  timeoutCategory: DbTimeoutCategory | null;
  isBrokenConnection: boolean;
  message: string;
}

export interface SafePoolSnapshot {
  total?: number;
  idle?: number;
  waiting?: number;
}

export interface SafeDbLogEvent {
  event:
    | 'db_connect'
    | 'db_query'
    | 'db_tx'
    | 'db_lock'
    | 'db_unlock_warning'
    | 'db_pool_error'
    | 'db_startup_fast_path';
  op?: string;
  durationMs?: number;
  connectMs?: number;
  lockWaitMs?: number;
  holdMs?: number;
  pgCode?: string | null;
  timeoutCategory?: DbTimeoutCategory | null;
  pool?: SafePoolSnapshot;
  skippedRollback?: boolean;
  reason?: string;
  message?: string;
}

export interface NormalizedPostgresSslConfig {
  connectionString: string;
  ssl: {rejectUnauthorized: true} | undefined;
  sslModeNormalized: boolean;
  sslMode: string | null;
}

const CONNECTION_ERROR_CODES = new Set([
  '08000',
  '08001',
  '08003',
  '08004',
  '08006',
  '57P01',
  '57P02',
  '57P03',
  'ECONNRESET',
  'ECONNREFUSED',
  'EPIPE',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ETIMEDOUT',
]);

const DEFAULT_SLOW_CONNECT_MS = 1_000;
const DEFAULT_SLOW_QUERY_MS = 1_500;
const DEFAULT_SLOW_TX_MS = 2_000;
const DEFAULT_SLOW_LOCK_MS = 500;

export function redactSensitiveText(input: string, maxLength = 240): string {
  if (!input) return '';
  const redacted = input
    .replace(/postgres(?:ql)?:\/\/[^\s"'`]+/gi, '[REDACTED_DATABASE_URL]')
    .replace(/((?:password|passwd|pwd|secret|token|api[_-]?key|signature|authorization)\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s&,;]+)/gi, '$1[REDACTED]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(/[\r\n\t]+/g, ' ')
    .trim();
  if (redacted.length <= maxLength) {
    return redacted;
  }
  return `${redacted.slice(0, maxLength)}...`;
}

export function extractSafeSqlLabel(sql: string): string {
  const compact = sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ').trim();
  if (!compact) return 'UNKNOWN';
  const upper = compact.toUpperCase();

  if (upper.includes('PG_ADVISORY_UNLOCK')) return 'PG_ADVISORY_UNLOCK';
  if (upper.includes('PG_ADVISORY_LOCK')) return 'PG_ADVISORY_LOCK';
  if (/^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE\s+SAVEPOINT|ROLLBACK\s+TO\s+SAVEPOINT)\b/.test(upper)) {
    return upper.split(/\s+/).slice(0, 3).join('_');
  }

  const fromMatch = compact.match(/\b(?:FROM|INTO|UPDATE|TABLE|JOIN)\s+"?([a-zA-Z0-9_.]+)"?/i);
  const verbMatch = compact.match(/^([a-zA-Z]+)/);
  const verb = verbMatch ? verbMatch[1].toUpperCase() : 'SQL';
  if (fromMatch) {
    return `${verb} ${fromMatch[1].slice(0, 48)}`;
  }
  return verb;
}

export function classifyPgError(err: unknown): ClassifiedPgError {
  if (!err || typeof err !== 'object') {
    return {
      pgCode: null,
      timeoutCategory: null,
      isBrokenConnection: false,
      message: redactSensitiveText(String(err ?? 'Unknown error')),
    };
  }

  const errObj = err as {code?: unknown; message?: unknown; cause?: unknown};
  const rawCode = typeof errObj.code === 'string' ? errObj.code.toUpperCase() : null;
  const rawMessage = typeof errObj.message === 'string' ? errObj.message : 'Database error';
  const safeMessage = redactSensitiveText(rawMessage);

  if (/query read timeout/i.test(rawMessage)) {
    return {
      pgCode: rawCode,
      timeoutCategory: 'query_timeout',
      isBrokenConnection: true,
      message: safeMessage,
    };
  }
  if (rawCode === '57014' || /canceling statement due to statement timeout/i.test(rawMessage)) {
    return {
      pgCode: rawCode,
      timeoutCategory: 'statement_timeout',
      isBrokenConnection: false,
      message: safeMessage,
    };
  }
  if (rawCode === '55P03' || /canceling statement due to lock timeout/i.test(rawMessage)) {
    return {
      pgCode: rawCode,
      timeoutCategory: 'lock_timeout',
      isBrokenConnection: false,
      message: safeMessage,
    };
  }
  if (
    rawCode === 'ETIMEDOUT' ||
    /connection terminated due to connection timeout|timeout expired when trying to connect/i.test(
      rawMessage,
    )
  ) {
    return {
      pgCode: rawCode,
      timeoutCategory: 'connect_timeout',
      isBrokenConnection: true,
      message: safeMessage,
    };
  }
  if (
    (rawCode && CONNECTION_ERROR_CODES.has(rawCode)) ||
    /connection terminated|client has encountered a connection error|server closed the connection unexpectedly|not queryable|socket hang up/i.test(
      rawMessage,
    )
  ) {
    return {
      pgCode: rawCode,
      timeoutCategory: 'connection_error',
      isBrokenConnection: true,
      message: safeMessage,
    };
  }

  if (errObj.cause && errObj.cause !== err) {
    const nested = classifyPgError(errObj.cause);
    if (nested.timeoutCategory || nested.isBrokenConnection) {
      return {
        pgCode: rawCode ?? nested.pgCode,
        timeoutCategory: nested.timeoutCategory,
        isBrokenConnection: nested.isBrokenConnection,
        message: safeMessage,
      };
    }
  }

  return {
    pgCode: rawCode,
    timeoutCategory: null,
    isBrokenConnection: false,
    message: safeMessage,
  };
}

export function normalizePostgresSslConnection(
  connectionString: string,
  databaseSsl: boolean,
): NormalizedPostgresSslConfig {
  if (!databaseSsl) {
    return {
      connectionString,
      ssl: undefined,
      sslModeNormalized: false,
      sslMode: null,
    };
  }

  try {
    const parsed = new URL(connectionString);
    const rawSslMode = parsed.searchParams.get('sslmode')?.trim().toLowerCase() ?? null;
    if (rawSslMode) {
      if (rawSslMode === 'prefer' || rawSslMode === 'require' || rawSslMode === 'verify-ca') {
        parsed.searchParams.set('sslmode', 'verify-full');
        return {
          connectionString: parsed.toString(),
          ssl: undefined,
          sslModeNormalized: true,
          sslMode: 'verify-full',
        };
      }
      return {
        connectionString,
        ssl: undefined,
        sslModeNormalized: false,
        sslMode: rawSslMode,
      };
    }
    return {
      connectionString,
      ssl: {rejectUnauthorized: true},
      sslModeNormalized: false,
      sslMode: null,
    };
  } catch {
    return {
      connectionString,
      ssl: {rejectUnauthorized: true},
      sslModeNormalized: false,
      sslMode: null,
    };
  }
}

export function shouldEmitDbDiagnostic(
  event: SafeDbLogEvent['event'],
  durationMs: number,
  isError: boolean,
  debugEnabled = process.env.MAPLE_DB_DEBUG_TIMING === '1',
): boolean {
  if (isError || debugEnabled) return true;
  if (event === 'db_unlock_warning' || event === 'db_pool_error') return true;
  if (event === 'db_connect') return durationMs >= DEFAULT_SLOW_CONNECT_MS;
  if (event === 'db_query') return durationMs >= DEFAULT_SLOW_QUERY_MS;
  if (event === 'db_tx') return durationMs >= DEFAULT_SLOW_TX_MS;
  if (event === 'db_lock') return durationMs >= DEFAULT_SLOW_LOCK_MS;
  return false;
}

export function formatDbLogEvent(event: SafeDbLogEvent): string {
  const payload: Record<string, unknown> = {
    source: 'maple-db',
    event: event.event,
  };
  if (event.op) payload.op = event.op;
  if (typeof event.durationMs === 'number') payload.durationMs = Math.round(event.durationMs);
  if (typeof event.connectMs === 'number') payload.connectMs = Math.round(event.connectMs);
  if (typeof event.lockWaitMs === 'number') payload.lockWaitMs = Math.round(event.lockWaitMs);
  if (typeof event.holdMs === 'number') payload.holdMs = Math.round(event.holdMs);
  if (event.pgCode !== undefined) payload.pgCode = event.pgCode;
  if (event.timeoutCategory !== undefined) payload.timeoutCategory = event.timeoutCategory;
  if (event.pool) payload.pool = event.pool;
  if (event.skippedRollback) payload.skippedRollback = true;
  if (event.reason) payload.reason = redactSensitiveText(event.reason, 120);
  if (event.message) payload.message = redactSensitiveText(event.message, 200);
  return JSON.stringify(payload);
}

export function emitSafeDbDiagnostic(
  level: 'info' | 'warn' | 'error',
  event: SafeDbLogEvent,
): void {
  const line = formatDbLogEvent(event);
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.info(line);
  }
}

export function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutMessage: string,
): Promise<T> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return promise;
  }
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(timeoutMessage);
      (err as {code?: string}).code = 'ETIMEDOUT';
      reject(err);
    }, timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) {
      clearTimeout(timer);
    }
  });
}

export function sanitizeRequestPathname(rawUrl: string | undefined): string {
  if (!rawUrl) return '/';
  const qIdx = rawUrl.indexOf('?');
  const pathOnly = qIdx >= 0 ? rawUrl.slice(0, qIdx) : rawUrl;
  return pathOnly.slice(0, 160) || '/';
}
