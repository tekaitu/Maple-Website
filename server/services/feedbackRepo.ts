import crypto from 'node:crypto';
import type {MapleDatabase} from '../db/client.ts';
import {
  UNINSTALL_FEEDBACK_DETAILS_MAX_LENGTH,
  UNINSTALL_FEEDBACK_REASONS,
  UNINSTALL_REASON_CODE_SET,
  type UninstallFeedbackReasonCode,
  type UninstallFeedbackSource,
} from '../../shared/uninstallFeedback.ts';

export interface ValidatedUninstallFeedbackInput {
  reasons: UninstallFeedbackReasonCode[];
  primaryReason: string;
  details: string | null;
  skipped: boolean;
  clientVersion: string | null;
  launcherVersion: string | null;
  osPlatform: string | null;
  source: UninstallFeedbackSource;
}

export interface UninstallFeedbackSubmissionResult {
  id: string;
  skipped: boolean;
  reasons: UninstallFeedbackReasonCode[];
  primaryReason: string;
  recordedAtIso: string;
}

export interface UninstallFeedbackAnalytics {
  totalResponses: number;
  submittedCount: number;
  skippedCount: number;
  reasonCounts: {code: UninstallFeedbackReasonCode; label: string; count: number}[];
  recentEntries: {
    id: string;
    reasons: UninstallFeedbackReasonCode[];
    primaryReason: string;
    details: string | null;
    skipped: boolean;
    clientVersion: string | null;
    launcherVersion: string | null;
    osPlatform: string | null;
    source: UninstallFeedbackSource;
    createdAtIso: string;
  }[];
}

function sanitizeOptionalToken(raw: unknown, maxLen = 40): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[\x00-\x1F\x7F]/g, '').trim();
  if (!cleaned || cleaned.length > maxLen) return null;
  // Disallow email-like or path-like strings to avoid inadvertently persisting PII/paths
  if (cleaned.includes('@') || cleaned.includes('/') || cleaned.includes('\\')) return null;
  if (!/^[A-Za-z0-9._+\- ]+$/.test(cleaned)) return null;
  return cleaned;
}

function normalizeSource(raw: unknown): UninstallFeedbackSource {
  if (raw === 'uninstaller' || raw === 'launcher' || raw === 'web') {
    return raw;
  }
  return 'web';
}

function sanitizeDetailsText(raw: string): string {
  return raw
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .trim();
}

export function validateUninstallFeedbackInput(
  body: unknown,
): {ok: true; value: ValidatedUninstallFeedbackInput} | {ok: false; error: string} {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return {ok: false, error: 'Request payload must be a JSON object.'};
  }
  const payload = body as Record<string, unknown>;

  // Honeypot anti-spam trap: silently reject automated form fillers
  for (const hpKey of ['website', 'company', '_hp', 'honeypot']) {
    const val = payload[hpKey];
    if (typeof val === 'string' && val.trim().length > 0) {
      return {ok: false, error: 'Invalid feedback submission.'};
    }
  }

  if (payload.skipped !== undefined && typeof payload.skipped !== 'boolean') {
    return {ok: false, error: 'skipped must be a boolean when provided.'};
  }
  const skipped = payload.skipped === true;

  const rawReasonsInput: unknown[] = Array.isArray(payload.reasons)
    ? payload.reasons
    : typeof payload.reason === 'string' && payload.reason.trim().length > 0
      ? [payload.reason]
      : [];

  if (payload.reasons !== undefined && !Array.isArray(payload.reasons)) {
    return {ok: false, error: 'reasons must be an array of reason codes.'};
  }

  if (rawReasonsInput.length > UNINSTALL_FEEDBACK_REASONS.length) {
    return {ok: false, error: 'Too many uninstall reasons selected.'};
  }

  const dedupedReasons: UninstallFeedbackReasonCode[] = [];
  const seen = new Set<string>();
  for (const item of rawReasonsInput) {
    if (typeof item !== 'string') {
      return {ok: false, error: 'Each selected reason must be a valid string code.'};
    }
    const normalized = item.trim().toLowerCase();
    if (!UNINSTALL_REASON_CODE_SET.has(normalized)) {
      return {ok: false, error: `Unsupported uninstall feedback reason: ${item}`};
    }
    if (!seen.has(normalized)) {
      seen.add(normalized);
      dedupedReasons.push(normalized as UninstallFeedbackReasonCode);
    }
  }

  let details: string | null = null;
  if (payload.details !== undefined && payload.details !== null) {
    if (typeof payload.details !== 'string') {
      return {ok: false, error: 'details must be a string.'};
    }
    const cleaned = sanitizeDetailsText(payload.details);
    if (cleaned.length > UNINSTALL_FEEDBACK_DETAILS_MAX_LENGTH) {
      return {
        ok: false,
        error: `Additional feedback must be ${UNINSTALL_FEEDBACK_DETAILS_MAX_LENGTH} characters or fewer.`,
      };
    }
    details = cleaned.length > 0 ? cleaned : null;
  }

  if (!skipped && dedupedReasons.length === 0) {
    return {ok: false, error: 'Please select at least one reason or choose Skip.'};
  }

  const primaryReason = skipped
    ? (dedupedReasons[0] ?? 'skipped')
    : dedupedReasons[0];

  return {
    ok: true,
    value: {
      reasons: dedupedReasons,
      primaryReason,
      details,
      skipped,
      clientVersion: sanitizeOptionalToken(payload.clientVersion, 40),
      launcherVersion: sanitizeOptionalToken(payload.launcherVersion, 40),
      osPlatform: sanitizeOptionalToken(payload.osPlatform, 32)?.toLowerCase() ?? null,
      source: normalizeSource(payload.source),
    },
  };
}

export async function submitUninstallFeedback(
  db: MapleDatabase,
  input: ValidatedUninstallFeedbackInput,
): Promise<UninstallFeedbackSubmissionResult> {
  const id = `ufb_${crypto.randomUUID().replace(/-/g, '')}`;
  const createdAt = new Date().toISOString();

  await db.execute(
    `INSERT INTO client_uninstall_feedback (
      id,
      reasons_json,
      primary_reason,
      details,
      skipped,
      client_version,
      launcher_version,
      os_platform,
      source,
      created_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      id,
      JSON.stringify(input.reasons),
      input.primaryReason,
      input.details,
      input.skipped ? 1 : 0,
      input.clientVersion,
      input.launcherVersion,
      input.osPlatform,
      input.source,
      createdAt,
    ],
  );

  return {
    id,
    skipped: input.skipped,
    reasons: input.reasons,
    primaryReason: input.primaryReason,
    recordedAtIso: createdAt,
  };
}

export async function getUninstallFeedbackAnalytics(
  db: MapleDatabase,
  limit = 50,
): Promise<UninstallFeedbackAnalytics> {
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
  const rows = await db.queryAll<{
    id: string;
    reasons_json: string;
    primary_reason: string;
    details: string | null;
    skipped: number | boolean;
    client_version: string | null;
    launcher_version: string | null;
    os_platform: string | null;
    source: string;
    created_at: string;
  }>(
    `SELECT id, reasons_json, primary_reason, details, skipped, client_version, launcher_version, os_platform, source, created_at
     FROM client_uninstall_feedback
     ORDER BY created_at DESC`,
  );

  const countsMap = new Map<UninstallFeedbackReasonCode, number>(
    UNINSTALL_FEEDBACK_REASONS.map((r) => [r.code, 0]),
  );
  let submittedCount = 0;
  let skippedCount = 0;

  const recentEntries: UninstallFeedbackAnalytics['recentEntries'] = [];

  for (const row of rows) {
    const isSkipped = row.skipped === 1 || row.skipped === true;
    if (isSkipped) {
      skippedCount += 1;
    } else {
      submittedCount += 1;
    }

    let parsedReasons: UninstallFeedbackReasonCode[] = [];
    try {
      const rawArr = JSON.parse(row.reasons_json);
      if (Array.isArray(rawArr)) {
        parsedReasons = rawArr.filter(
          (code): code is UninstallFeedbackReasonCode =>
            typeof code === 'string' && UNINSTALL_REASON_CODE_SET.has(code),
        );
      }
    } catch {
      parsedReasons = [];
    }

    for (const reason of parsedReasons) {
      countsMap.set(reason, (countsMap.get(reason) ?? 0) + 1);
    }

    if (recentEntries.length < safeLimit) {
      recentEntries.push({
        id: row.id,
        reasons: parsedReasons,
        primaryReason: row.primary_reason,
        details: row.details,
        skipped: isSkipped,
        clientVersion: row.client_version,
        launcherVersion: row.launcher_version,
        osPlatform: row.os_platform,
        source: normalizeSource(row.source),
        createdAtIso: row.created_at,
      });
    }
  }

  return {
    totalResponses: rows.length,
    submittedCount,
    skippedCount,
    reasonCounts: UNINSTALL_FEEDBACK_REASONS.map((r) => ({
      code: r.code,
      label: r.label,
      count: countsMap.get(r.code) ?? 0,
    })),
    recentEntries,
  };
}
