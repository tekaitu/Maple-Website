import crypto from 'node:crypto';
import {
  BUG_SEVERITIES,
  BUG_SOURCES,
  BUG_STATUSES,
  classifyBugSeverity,
  computeBugFingerprint,
  INSTRUMENTED_BUG_SOURCES,
  normalizeMessageForFingerprint,
  sanitizeContextObject,
  sanitizeDiagnosticText,
  sanitizePathForGrouping,
  shouldIgnoreExpectedError,
  shouldNotifyStaffForBug,
  type BugAlertDto,
  type BugIssueDto,
  type BugNoteDto,
  type BugOccurrenceDto,
  type BugSeverity,
  type BugSource,
  type BugStatus,
} from '../../shared/bugTracker.ts';
import type {MapleDatabase, SqlExecutor, SqlParam} from '../db/client.ts';

export interface ReportBugInput {
  source: BugSource;
  service: string;
  component?: string | null;
  environment?: string;
  releaseVersion?: string | null;
  httpMethod?: string | null;
  httpPath?: string | null;
  httpStatus?: number | null;
  errorName?: string | null;
  message: string;
  stack?: string | null;
  context?: Record<string, unknown>;
  /** Override severity floor only when explicitly appropriate (never lowers classification). */
  severityHint?: BugSeverity;
  /** Skip expected-error filtering when a caller explicitly detected a real anomaly. */
  force?: boolean;
  /** Override timestamp (used in tests). */
  nowMs?: number;
}

export interface BugIssueRow extends Record<string, unknown> {
  id: string;
  fingerprint: string;
  title: string;
  summary: string;
  source: string;
  severity: string;
  status: string;
  service: string;
  component: string | null;
  environment: string;
  release_version: string | null;
  http_method: string | null;
  http_path: string | null;
  http_status: number | null;
  error_name: string | null;
  sanitized_message: string;
  sanitized_stack: string | null;
  context_json: string;
  occurrence_count: number | string;
  first_seen_at: string;
  last_seen_at: string;
  resolved_at: string | null;
  reopened_count: number | string;
  assigned_to_user_id: string | null;
  assigned_to_handle: string | null;
  last_notified_at: string | null;
  last_notified_severity: string | null;
  created_at: string;
  updated_at: string;
}

export interface BugListFilters {
  q?: string;
  status?: string;
  severity?: string;
  source?: string;
  environment?: string;
  assignedToUserId?: string;
  sort?: 'last_seen' | 'severity' | 'occurrences' | 'first_seen';
  limit?: number;
  offset?: number;
}

export function getReleaseVersion(): string | null {
  const candidates = [
    process.env.VERCEL_GIT_COMMIT_SHA,
    process.env.GIT_COMMIT_SHA,
    process.env.RELEASE_VERSION,
    process.env.npm_package_version,
  ];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) {
      const val = c.trim();
      return /^[0-9a-f]{40}$/i.test(val) ? val.slice(0, 12) : val.slice(0, 64);
    }
  }
  return null;
}

function getRuntimeEnvironment(): string {
  const env = (process.env.VERCEL_ENV || process.env.NODE_ENV || 'development').trim().toLowerCase();
  return env.slice(0, 32) || 'development';
}

function safeParseJsonObject(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function mapIssueRow(row: BugIssueRow): BugIssueDto {
  return {
    id: row.id,
    fingerprint: row.fingerprint,
    title: row.title,
    summary: row.summary,
    source: row.source as BugSource,
    severity: row.severity as BugSeverity,
    status: row.status as BugStatus,
    service: row.service,
    component: row.component ?? null,
    environment: row.environment,
    releaseVersion: row.release_version ?? null,
    httpMethod: row.http_method ?? null,
    httpPath: row.http_path ?? null,
    httpStatus: typeof row.http_status === 'number' ? row.http_status : null,
    errorName: row.error_name ?? null,
    sanitizedMessage: row.sanitized_message,
    sanitizedStack: row.sanitized_stack ?? null,
    context: safeParseJsonObject(row.context_json),
    occurrenceCount: Number(row.occurrence_count ?? 1),
    firstSeenAtIso: row.first_seen_at,
    lastSeenAtIso: row.last_seen_at,
    resolvedAtIso: row.resolved_at ?? null,
    reopenedCount: Number(row.reopened_count ?? 0),
    assignedToUserId: row.assigned_to_user_id ?? null,
    assignedToHandle: row.assigned_to_handle ?? null,
    lastNotifiedAtIso: row.last_notified_at ?? null,
    createdAtIso: row.created_at,
    updatedAtIso: row.updated_at,
  };
}

function buildIssueTitle(input: {
  source: BugSource;
  errorName: string | null;
  sanitizedMessage: string;
  httpPath: string | null;
}): string {
  const firstLine = (input.sanitizedMessage.split('\n')[0] ?? '').trim();
  const prefix = input.errorName ? `${input.errorName}: ` : '';
  const suffix = input.httpPath ? ` (${input.httpPath})` : '';
  const core = firstLine || `Unexpected ${input.source.replace(/_/g, ' ')} error`;
  const combined = `${prefix}${core}${suffix}`;
  return combined.length > 140 ? `${combined.slice(0, 137)}...` : combined;
}

const SEVERITY_ORDER: Record<BugSeverity, number> = {
  informational: 1,
  low: 2,
  medium: 3,
  high: 4,
  critical: 5,
};

function pickHigherSeverity(a: BugSeverity, b: BugSeverity): BugSeverity {
  return SEVERITY_ORDER[b] > SEVERITY_ORDER[a] ? b : a;
}

export async function recordBugEvent(
  db: MapleDatabase,
  input: ReportBugInput,
): Promise<{recorded: boolean; issueId?: string; isNew?: boolean; wasReopened?: boolean; alertCreated?: boolean}> {
  const sanitizedMessage = sanitizeDiagnosticText(input.message || 'Unknown error', 2000).trim();
  const safePath = sanitizePathForGrouping(input.httpPath);

  if (!input.force && shouldIgnoreExpectedError({source: input.source, httpStatus: input.httpStatus, message: sanitizedMessage})) {
    return {recorded: false};
  }

  const service = (input.service || 'maple-web').trim().slice(0, 64);
  const component = input.component ? input.component.trim().slice(0, 64) : null;
  const environment = (input.environment || getRuntimeEnvironment()).trim().slice(0, 32);
  const releaseVersion = input.releaseVersion ?? getReleaseVersion();
  const httpMethod = input.httpMethod ? input.httpMethod.trim().toUpperCase().slice(0, 12) : null;
  const httpStatus =
    typeof input.httpStatus === 'number' && Number.isFinite(input.httpStatus)
      ? Math.trunc(input.httpStatus)
      : null;
  const errorName = input.errorName ? sanitizeDiagnosticText(input.errorName, 80).trim() : null;
  const sanitizedStack = input.stack ? sanitizeDiagnosticText(input.stack, 4000) : null;
  const safeContext = sanitizeContextObject(input.context ?? {});
  const contextJson = JSON.stringify(safeContext);

  const nowMs = input.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const fingerprint = computeBugFingerprint({
    source: input.source,
    service,
    errorName,
    message: sanitizedMessage,
    stack: sanitizedStack,
    httpPath: safePath || null,
  });

  const computedInitialSeverity = (() => {
    const base = classifyBugSeverity({
      source: input.source,
      httpStatus,
      message: sanitizedMessage,
      occurrenceCount: 1,
      reopenedCount: 0,
    });
    return input.severityHint ? pickHigherSeverity(base, input.severityHint) : base;
  })();

  const result = await db.transaction(async (tx) => {
    const existing = await tx.queryOne<BugIssueRow>(
      `SELECT * FROM maple_bug_issues WHERE fingerprint = $1`,
      [fingerprint],
    );

    let issueId: string;
    let isNew = false;
    let wasReopened = false;
    let nextSeverity: BugSeverity;
    let nextStatus: BugStatus;
    let lastNotifiedAtIso: string | null = null;
    let lastNotifiedSeverity: string | null = null;
    let issueTitle: string;

    if (!existing) {
      isNew = true;
      issueId = `bug_${crypto.randomUUID().replace(/-/g, '')}`;
      nextSeverity = computedInitialSeverity;
      nextStatus = 'detected';
      issueTitle = buildIssueTitle({
        source: input.source,
        errorName,
        sanitizedMessage,
        httpPath: safePath || null,
      });
      const summary = normalizeMessageForFingerprint(sanitizedMessage).slice(0, 220);

      await tx.execute(
        `INSERT INTO maple_bug_issues (
           id, fingerprint, title, summary, source, severity, status,
           service, component, environment, release_version,
           http_method, http_path, http_status, error_name,
           sanitized_message, sanitized_stack, context_json,
           occurrence_count, first_seen_at, last_seen_at,
           resolved_at, reopened_count, assigned_to_user_id, assigned_to_handle,
           last_notified_at, last_notified_severity, created_at, updated_at
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7,
           $8, $9, $10, $11,
           $12, $13, $14, $15,
           $16, $17, $18,
           1, $19, $19,
           NULL, 0, NULL, NULL,
           NULL, NULL, $19, $19
         )`,
        [
          issueId,
          fingerprint,
          issueTitle,
          summary,
          input.source,
          nextSeverity,
          nextStatus,
          service,
          component,
          environment,
          releaseVersion,
          httpMethod,
          safePath || null,
          httpStatus,
          errorName,
          sanitizedMessage,
          sanitizedStack,
          contextJson,
          nowIso,
        ],
      );
    } else {
      issueId = existing.id;
      issueTitle = existing.title;
      const prevStatus = existing.status as BugStatus;
      const nextCount = Number(existing.occurrence_count ?? 1) + 1;
      let nextReopenedCount = Number(existing.reopened_count ?? 0);
      nextStatus = prevStatus;
      let nextResolvedAt = existing.resolved_at;

      if (prevStatus === 'resolved') {
        nextStatus = 'reopened';
        nextReopenedCount += 1;
        nextResolvedAt = null;
        wasReopened = true;
      }

      const escalated = classifyBugSeverity({
        source: input.source,
        httpStatus: httpStatus ?? existing.http_status,
        message: sanitizedMessage,
        occurrenceCount: nextCount,
        reopenedCount: nextReopenedCount,
      });
      nextSeverity = pickHigherSeverity(
        pickHigherSeverity(existing.severity as BugSeverity, escalated),
        computedInitialSeverity,
      );
      lastNotifiedAtIso = existing.last_notified_at ?? null;
      lastNotifiedSeverity = existing.last_notified_severity ?? null;

      await tx.execute(
        `UPDATE maple_bug_issues
         SET severity = $1,
             status = $2,
             occurrence_count = $3,
             reopened_count = $4,
             resolved_at = $5,
             last_seen_at = $6,
             release_version = COALESCE($7, release_version),
             sanitized_message = $8,
             sanitized_stack = COALESCE($9, sanitized_stack),
             context_json = $10,
             updated_at = $6
         WHERE id = $11`,
        [
          nextSeverity,
          nextStatus,
          nextCount,
          nextReopenedCount,
          nextResolvedAt,
          nowIso,
          releaseVersion,
          sanitizedMessage,
          sanitizedStack,
          contextJson,
          issueId,
        ],
      );

      if (wasReopened) {
        await tx.execute(
          `INSERT INTO maple_bug_notes (id, issue_id, author_user_id, author_handle, body, note_type, created_at)
           VALUES ($1, $2, NULL, 'System Monitor', $3, 'auto_reopen', $4)`,
          [
            `bnote_${crypto.randomUUID().replace(/-/g, '')}`,
            issueId,
            `Issue automatically reopened after occurring again (reopen #${nextReopenedCount}).`,
            nowIso,
          ],
        );
      }
    }

    await tx.execute(
      `INSERT INTO maple_bug_occurrences (
         id, issue_id, severity, http_method, http_path, http_status,
         sanitized_message, sanitized_stack, context_json, environment, release_version, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        `bocc_${crypto.randomUUID().replace(/-/g, '')}`,
        issueId,
        nextSeverity,
        httpMethod,
        safePath || null,
        httpStatus,
        sanitizedMessage,
        sanitizedStack,
        contextJson,
        environment,
        releaseVersion,
        nowIso,
      ],
    );

    // Keep occurrence table bounded per issue (trim beyond 50 oldest occurrences when noisy).
    await trimOldOccurrences(tx, issueId, 50);

    let alertCreated = false;
    if (
      shouldNotifyStaffForBug({
        severity: nextSeverity,
        status: nextStatus,
        isNew,
        wasReopened,
        lastNotifiedAtIso,
        lastNotifiedSeverity,
        nowMs,
      })
    ) {
      alertCreated = await createStaffAlertsForBug(tx, {
        issueId,
        severity: nextSeverity,
        title: issueTitle,
        source: input.source,
        wasReopened,
        nowIso,
      });
      if (alertCreated) {
        await tx.execute(
          `UPDATE maple_bug_issues
           SET last_notified_at = $1, last_notified_severity = $2, updated_at = $1
           WHERE id = $3`,
          [nowIso, nextSeverity, issueId],
        );
        await tx.execute(
          `INSERT INTO maple_bug_notes (id, issue_id, author_user_id, author_handle, body, note_type, created_at)
           VALUES ($1, $2, NULL, 'System Monitor', $3, 'auto_alert', $4)`,
          [
            `bnote_${crypto.randomUUID().replace(/-/g, '')}`,
            issueId,
            `Dispatched ${nextSeverity.toUpperCase()} alert notification to staff.`,
            nowIso,
          ],
        );
      }
    }

    return {recorded: true, issueId, isNew, wasReopened, alertCreated};
  });

  return result;
}

async function trimOldOccurrences(tx: SqlExecutor, issueId: string, maxKeep: number): Promise<void> {
  const countRow = await tx.queryOne<{cnt: number | string}>(
    `SELECT COUNT(*) AS cnt FROM maple_bug_occurrences WHERE issue_id = $1`,
    [issueId],
  );
  const total = Number(countRow?.cnt ?? 0);
  if (total <= maxKeep + 10) return;

  const cutoffRows = await tx.queryAll<{id: string}>(
    `SELECT id FROM maple_bug_occurrences WHERE issue_id = $1 ORDER BY created_at DESC LIMIT $2`,
    [issueId, maxKeep],
  );
  if (cutoffRows.length === 0) return;
  const keepIds = new Set(cutoffRows.map((r) => r.id));
  const allRows = await tx.queryAll<{id: string}>(
    `SELECT id FROM maple_bug_occurrences WHERE issue_id = $1`,
    [issueId],
  );
  for (const row of allRows) {
    if (!keepIds.has(row.id)) {
      await tx.execute(`DELETE FROM maple_bug_occurrences WHERE id = $1`, [row.id]);
    }
  }
}

async function createStaffAlertsForBug(
  tx: SqlExecutor,
  params: {
    issueId: string;
    severity: BugSeverity;
    title: string;
    source: BugSource;
    wasReopened: boolean;
    nowIso: string;
  },
): Promise<boolean> {
  const recipients = await tx.queryAll<{id: string}>(
    `SELECT id FROM maple_users WHERE role IN ('admin', 'staff')`,
  );
  if (recipients.length === 0) return false;

  // Never include stack traces, payloads, emails, or secrets in alert messages.
  const alertTitle = params.wasReopened
    ? `[Reopened · ${params.severity.toUpperCase()}] ${params.source.replace(/_/g, ' ')}`
    : `[${params.severity.toUpperCase()}] ${params.source.replace(/_/g, ' ')} issue detected`;
  const safeShortTitle = params.title.replace(/[\r\n]+/g, ' ').slice(0, 120);
  const alertMessage = `Automated monitor recorded a ${params.severity} issue in ${params.source.replace(/_/g, ' ')}: "${safeShortTitle}". Open the Bug Tracker for sanitized diagnostics.`;

  for (const r of recipients) {
    await tx.execute(
      `INSERT INTO maple_bug_alerts (id, issue_id, recipient_user_id, severity, title, message, is_read, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, 0, $7)`,
      [
        `balert_${crypto.randomUUID().replace(/-/g, '')}`,
        params.issueId,
        r.id,
        params.severity,
        alertTitle,
        alertMessage,
        params.nowIso,
      ],
    );
  }
  return true;
}

// Fail-safe in-process recursion guard & rate limiter so monitoring never crashes or loops.
let activeReportsInFlight = 0;
const MAX_CONCURRENT_REPORTS = 12;

export function reportBugSafe(db: MapleDatabase | null | undefined, input: ReportBugInput): void {
  if (!db) return;
  if (activeReportsInFlight >= MAX_CONCURRENT_REPORTS) return;
  // Never monitor bug-tracker internal endpoints recursively.
  if (
    input.httpPath &&
    (input.httpPath.startsWith('/api/v1/staff/bugs') ||
      input.httpPath.startsWith('/api/v1/telemetry/client-error'))
  ) {
    return;
  }
  activeReportsInFlight += 1;
  void recordBugEvent(db, input)
    .catch((err) => {
      // Never rethrow or invoke reportBugSafe recursively.
      const msg = err instanceof Error ? err.message : String(err);
      if (process.env.NODE_ENV !== 'test') {
        console.warn('[Maple BugTracker] Failed to persist diagnostic event:', sanitizeDiagnosticText(msg, 200));
      }
    })
    .finally(() => {
      activeReportsInFlight = Math.max(0, activeReportsInFlight - 1);
    });
}

export async function listBugIssues(
  db: MapleDatabase,
  filters: BugListFilters = {},
): Promise<{issues: BugIssueDto[]; total: number}> {
  const where: string[] = [];
  const params: SqlParam[] = [];
  let idx = 1;

  if (filters.status && (BUG_STATUSES as readonly string[]).includes(filters.status)) {
    where.push(`status = $${idx++}`);
    params.push(filters.status);
  }
  if (filters.severity && (BUG_SEVERITIES as readonly string[]).includes(filters.severity)) {
    where.push(`severity = $${idx++}`);
    params.push(filters.severity);
  }
  if (filters.source && (BUG_SOURCES as readonly string[]).includes(filters.source)) {
    where.push(`source = $${idx++}`);
    params.push(filters.source);
  }
  if (filters.environment && filters.environment.trim()) {
    where.push(`environment = $${idx++}`);
    params.push(filters.environment.trim().slice(0, 32));
  }
  if (filters.assignedToUserId === 'unassigned') {
    where.push(`assigned_to_user_id IS NULL`);
  } else if (filters.assignedToUserId && filters.assignedToUserId.trim()) {
    where.push(`assigned_to_user_id = $${idx++}`);
    params.push(filters.assignedToUserId.trim());
  }
  if (filters.q && filters.q.trim()) {
    const like = `%${filters.q.trim().toLowerCase()}%`;
    where.push(
      `(LOWER(title) LIKE $${idx} OR LOWER(sanitized_message) LIKE $${idx} OR LOWER(COALESCE(http_path, '')) LIKE $${idx} OR LOWER(service) LIKE $${idx} OR LOWER(fingerprint) LIKE $${idx})`,
    );
    params.push(like);
    idx += 1;
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const totalRow = await db.queryOne<{cnt: number | string}>(
    `SELECT COUNT(*) AS cnt FROM maple_bug_issues ${whereSql}`,
    params,
  );
  const total = Number(totalRow?.cnt ?? 0);

  let orderBy = 'ORDER BY last_seen_at DESC';
  if (filters.sort === 'occurrences') {
    orderBy = 'ORDER BY occurrence_count DESC, last_seen_at DESC';
  } else if (filters.sort === 'first_seen') {
    orderBy = 'ORDER BY first_seen_at DESC';
  } else if (filters.sort === 'severity') {
    orderBy = `ORDER BY CASE severity
      WHEN 'critical' THEN 5
      WHEN 'high' THEN 4
      WHEN 'medium' THEN 3
      WHEN 'low' THEN 2
      ELSE 1 END DESC, last_seen_at DESC`;
  }

  const limit = Math.max(1, Math.min(100, Number(filters.limit ?? 40)));
  const offset = Math.max(0, Number(filters.offset ?? 0));
  const rows = await db.queryAll<BugIssueRow>(
    `SELECT * FROM maple_bug_issues ${whereSql} ${orderBy} LIMIT $${idx++} OFFSET $${idx++}`,
    [...params, limit, offset],
  );

  return {issues: rows.map(mapIssueRow), total};
}

export async function getBugOverview(
  db: MapleDatabase,
  recipientUserId: string,
): Promise<{
  totals: {
    open: number;
    criticalOpen: number;
    highOpen: number;
    reopened: number;
    resolved: number;
    ignored: number;
    occurrences24h: number;
    unreadAlerts: number;
  };
  bySeverity: Record<BugSeverity, number>;
  byStatus: Record<BugStatus, number>;
  bySource: Record<string, number>;
  trend14d: {day: string; count: number}[];
  recentIssues: BugIssueDto[];
  instrumentedSources: typeof INSTRUMENTED_BUG_SOURCES;
}> {
  const issues = await db.queryAll<BugIssueRow>(`SELECT * FROM maple_bug_issues`);
  const bySeverity: Record<BugSeverity, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    informational: 0,
  };
  const byStatus: Record<BugStatus, number> = {
    detected: 0,
    investigating: 0,
    confirmed: 0,
    fix_in_progress: 0,
    resolved: 0,
    reopened: 0,
    ignored: 0,
  };
  const bySource: Record<string, number> = {};

  let open = 0;
  let criticalOpen = 0;
  let highOpen = 0;
  let reopened = 0;
  let resolved = 0;
  let ignored = 0;

  for (const row of issues) {
    const sev = row.severity as BugSeverity;
    const st = row.status as BugStatus;
    if (st in byStatus) byStatus[st] += 1;
    if (sev in bySeverity) bySeverity[sev] += 1;
    bySource[row.source] = (bySource[row.source] ?? 0) + 1;
    if (st === 'resolved') {
      resolved += 1;
    } else if (st === 'ignored') {
      ignored += 1;
    } else {
      open += 1;
      if (sev === 'critical') criticalOpen += 1;
      if (sev === 'high') highOpen += 1;
      if (st === 'reopened') reopened += 1;
    }
  }

  const now = Date.now();
  const cutoff24h = new Date(now - 24 * 60 * 60 * 1000).toISOString();
  const cutoff14d = new Date(now - 13 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const [occ24Row, occ14Rows, unreadRow, recentRows] = await Promise.all([
    db.queryOne<{cnt: number | string}>(
      `SELECT COUNT(*) AS cnt FROM maple_bug_occurrences WHERE created_at >= $1`,
      [cutoff24h],
    ),
    db.queryAll<{created_at: string}>(
      `SELECT created_at FROM maple_bug_occurrences WHERE created_at >= $1`,
      [`${cutoff14d}T00:00:00.000Z`],
    ),
    db.queryOne<{cnt: number | string}>(
      `SELECT COUNT(*) AS cnt FROM maple_bug_alerts WHERE recipient_user_id = $1 AND is_read = 0`,
      [recipientUserId],
    ),
    db.queryAll<BugIssueRow>(
      `SELECT * FROM maple_bug_issues WHERE status NOT IN ('resolved', 'ignored') ORDER BY last_seen_at DESC LIMIT 8`,
    ),
  ]);

  const bucketMap = new Map<string, number>();
  for (let i = 13; i >= 0; i--) {
    const day = new Date(now - i * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    bucketMap.set(day, 0);
  }
  for (const r of occ14Rows) {
    const day = String(r.created_at ?? '').slice(0, 10);
    if (bucketMap.has(day)) {
      bucketMap.set(day, (bucketMap.get(day) ?? 0) + 1);
    }
  }

  return {
    totals: {
      open,
      criticalOpen,
      highOpen,
      reopened,
      resolved,
      ignored,
      occurrences24h: Number(occ24Row?.cnt ?? 0),
      unreadAlerts: Number(unreadRow?.cnt ?? 0),
    },
    bySeverity,
    byStatus,
    bySource,
    trend14d: Array.from(bucketMap.entries()).map(([day, count]) => ({day, count})),
    recentIssues: recentRows.map(mapIssueRow),
    instrumentedSources: INSTRUMENTED_BUG_SOURCES,
  };
}

export async function getBugIssueDetail(
  db: MapleDatabase,
  issueId: string,
): Promise<{issue: BugIssueDto; occurrences: BugOccurrenceDto[]; notes: BugNoteDto[]} | null> {
  const row = await db.queryOne<BugIssueRow>(`SELECT * FROM maple_bug_issues WHERE id = $1`, [
    issueId,
  ]);
  if (!row) return null;

  const [occRows, noteRows] = await Promise.all([
    db.queryAll<{
      id: string;
      issue_id: string;
      severity: string;
      http_method: string | null;
      http_path: string | null;
      http_status: number | null;
      sanitized_message: string;
      sanitized_stack: string | null;
      context_json: string;
      environment: string;
      release_version: string | null;
      created_at: string;
    }>(
      `SELECT * FROM maple_bug_occurrences WHERE issue_id = $1 ORDER BY created_at DESC LIMIT 25`,
      [issueId],
    ),
    db.queryAll<{
      id: string;
      issue_id: string;
      author_user_id: string | null;
      author_handle: string;
      body: string;
      note_type: string;
      created_at: string;
    }>(
      `SELECT * FROM maple_bug_notes WHERE issue_id = $1 ORDER BY created_at ASC`,
      [issueId],
    ),
  ]);

  return {
    issue: mapIssueRow(row),
    occurrences: occRows.map((o) => ({
      id: o.id,
      issueId: o.issue_id,
      severity: o.severity as BugSeverity,
      httpMethod: o.http_method ?? null,
      httpPath: o.http_path ?? null,
      httpStatus: typeof o.http_status === 'number' ? o.http_status : null,
      sanitizedMessage: o.sanitized_message,
      sanitizedStack: o.sanitized_stack ?? null,
      context: safeParseJsonObject(o.context_json),
      environment: o.environment,
      releaseVersion: o.release_version ?? null,
      createdAtIso: o.created_at,
    })),
    notes: noteRows.map((n) => ({
      id: n.id,
      issueId: n.issue_id,
      authorUserId: n.author_user_id ?? null,
      authorHandle: n.author_handle,
      body: n.body,
      noteType: n.note_type as BugNoteDto['noteType'],
      createdAtIso: n.created_at,
    })),
  };
}

export async function updateBugIssue(
  db: MapleDatabase,
  actor: {userId: string; handle: string},
  issueId: string,
  patch: {
    status?: BugStatus;
    severity?: BugSeverity;
    assignedToUserId?: string | null;
  },
): Promise<{ok: true; issue: BugIssueDto} | {ok: false; status: number; error: string}> {
  const existing = await db.queryOne<BugIssueRow>(`SELECT * FROM maple_bug_issues WHERE id = $1`, [
    issueId,
  ]);
  if (!existing) return {ok: false, status: 404, error: 'Bug issue not found.'};

  const nowIso = new Date().toISOString();
  const nextStatus = patch.status ?? (existing.status as BugStatus);
  const nextSeverity = patch.severity ?? (existing.severity as BugSeverity);
  let nextAssignedId = existing.assigned_to_user_id;
  let nextAssignedHandle = existing.assigned_to_handle;
  const auditLines: string[] = [];

  if (patch.assignedToUserId !== undefined) {
    if (patch.assignedToUserId === null || patch.assignedToUserId === '') {
      if (existing.assigned_to_user_id) {
        auditLines.push(`Unassigned from ${existing.assigned_to_handle ?? 'staff member'}.`);
      }
      nextAssignedId = null;
      nextAssignedHandle = null;
    } else {
      const targetUser = await db.queryOne<{id: string; handle: string; role: string}>(
        `SELECT id, handle, role FROM maple_users WHERE id = $1`,
        [patch.assignedToUserId],
      );
      if (!targetUser || !['admin', 'staff', 'moderator'].includes(targetUser.role)) {
        return {ok: false, status: 400, error: 'Selected assignee is not a valid staff member.'};
      }
      nextAssignedId = targetUser.id;
      nextAssignedHandle = targetUser.handle;
      if (targetUser.id !== existing.assigned_to_user_id) {
        auditLines.push(`Assigned to ${targetUser.handle}.`);
      }
    }
  }

  let nextResolvedAt = existing.resolved_at;
  if (patch.status && patch.status !== existing.status) {
    auditLines.push(`Status changed from ${existing.status} to ${patch.status}.`);
    if (patch.status === 'resolved') {
      nextResolvedAt = nowIso;
    } else if (existing.status === 'resolved') {
      nextResolvedAt = null;
    }
  }
  if (patch.severity && patch.severity !== existing.severity) {
    auditLines.push(`Severity updated from ${existing.severity} to ${patch.severity}.`);
  }

  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE maple_bug_issues
       SET status = $1,
           severity = $2,
           resolved_at = $3,
           assigned_to_user_id = $4,
           assigned_to_handle = $5,
           updated_at = $6
       WHERE id = $7`,
      [nextStatus, nextSeverity, nextResolvedAt, nextAssignedId, nextAssignedHandle, nowIso, issueId],
    );

    if (auditLines.length > 0) {
      const noteType =
        patch.assignedToUserId !== undefined && patch.status === undefined && patch.severity === undefined
          ? 'assignment'
          : 'status_change';
      await tx.execute(
        `INSERT INTO maple_bug_notes (id, issue_id, author_user_id, author_handle, body, note_type, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          `bnote_${crypto.randomUUID().replace(/-/g, '')}`,
          issueId,
          actor.userId,
          actor.handle,
          auditLines.join(' '),
          noteType,
          nowIso,
        ],
      );
    }
  });

  const updated = await db.queryOne<BugIssueRow>(`SELECT * FROM maple_bug_issues WHERE id = $1`, [
    issueId,
  ]);
  return {ok: true, issue: mapIssueRow(updated!)};
}

export async function addBugNote(
  db: MapleDatabase,
  actor: {userId: string; handle: string},
  issueId: string,
  body: string,
): Promise<{ok: true; note: BugNoteDto} | {ok: false; status: number; error: string}> {
  const trimmed = body.trim();
  if (!trimmed || trimmed.length > 2000) {
    return {ok: false, status: 400, error: 'Note must be between 1 and 2000 characters.'};
  }
  const existing = await db.queryOne<{id: string}>(`SELECT id FROM maple_bug_issues WHERE id = $1`, [
    issueId,
  ]);
  if (!existing) return {ok: false, status: 404, error: 'Bug issue not found.'};

  const id = `bnote_${crypto.randomUUID().replace(/-/g, '')}`;
  const nowIso = new Date().toISOString();
  await db.execute(
    `INSERT INTO maple_bug_notes (id, issue_id, author_user_id, author_handle, body, note_type, created_at)
     VALUES ($1, $2, $3, $4, $5, 'note', $6)`,
    [id, issueId, actor.userId, actor.handle, trimmed, nowIso],
  );
  return {
    ok: true,
    note: {
      id,
      issueId,
      authorUserId: actor.userId,
      authorHandle: actor.handle,
      body: trimmed,
      noteType: 'note',
      createdAtIso: nowIso,
    },
  };
}

export async function listBugAlertsForUser(
  db: MapleDatabase,
  recipientUserId: string,
  unreadOnly = false,
): Promise<BugAlertDto[]> {
  const rows = await db.queryAll<{
    id: string;
    issue_id: string;
    severity: string;
    title: string;
    message: string;
    is_read: number | boolean;
    created_at: string;
  }>(
    unreadOnly
      ? `SELECT * FROM maple_bug_alerts WHERE recipient_user_id = $1 AND is_read = 0 ORDER BY created_at DESC LIMIT 30`
      : `SELECT * FROM maple_bug_alerts WHERE recipient_user_id = $1 ORDER BY created_at DESC LIMIT 30`,
    [recipientUserId],
  );
  return rows.map((r) => ({
    id: r.id,
    issueId: r.issue_id,
    severity: r.severity as BugSeverity,
    title: r.title,
    message: r.message,
    isRead: r.is_read === true || r.is_read === 1,
    createdAtIso: r.created_at,
  }));
}

export async function markBugAlertsRead(
  db: MapleDatabase,
  recipientUserId: string,
  alertId?: string,
): Promise<void> {
  if (alertId) {
    await db.execute(
      `UPDATE maple_bug_alerts SET is_read = 1 WHERE id = $1 AND recipient_user_id = $2`,
      [alertId, recipientUserId],
    );
    return;
  }
  await db.execute(
    `UPDATE maple_bug_alerts SET is_read = 1 WHERE recipient_user_id = $1 AND is_read = 0`,
    [recipientUserId],
  );
}
