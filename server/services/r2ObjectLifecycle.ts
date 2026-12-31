import crypto from 'node:crypto';
import type {SqlExecutor} from '../db/client.ts';
import type {R2StorageClient} from './r2Storage.ts';

export type R2ObjectRole = 'model' | 'texture' | 'sprite' | 'preview' | 'thumbnail';
export type R2ObjectStatus =
  | 'active'
  | 'superseded'
  | 'pending_cleanup'
  | 'delete_failed'
  | 'deleted'
  | 'rollback_orphan';
export type R2CleanupReason =
  | 'unpublish'
  | 'archive'
  | 'delete'
  | 'replaced'
  | 'tx_rollback'
  | 'migration_conflict';

export interface R2ObjectRecordInput {
  cosmeticId: string;
  storageKey: string;
  objectRole: R2ObjectRole;
  publicUrl?: string | null;
  sha256?: string | null;
  byteLength?: number | null;
  contentType?: string | null;
  bucketName?: string | null;
  status?: R2ObjectStatus;
  cleanupReason?: R2CleanupReason | null;
  nowIso?: string;
}

export interface R2ObjectRecordRow extends Record<string, unknown> {
  id: string;
  cosmetic_id: string;
  storage_key: string;
  object_role: string;
  public_url: string | null;
  sha256: string | null;
  byte_length: number | null;
  content_type: string | null;
  bucket_name: string | null;
  status: string;
  cleanup_reason: string | null;
  attempts: number;
  last_error: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export function cosmeticR2ObjectId(storageKey: string): string {
  return `r2obj_${crypto.createHash('sha256').update(storageKey).digest('hex').slice(0, 20)}`;
}

export interface RetryR2CleanupReport {
  dryRun: boolean;
  scanned: number;
  deleted: number;
  failed: number;
  skipped: number;
  details: Array<{
    storageKey: string;
    cosmeticId: string;
    status:
      | 'would_delete'
      | 'deleted'
      | 'delete_failed'
      | 'skipped_max_attempts'
      | 'skipped_still_referenced';
    attempts: number;
    error?: string;
  }>;
}

export function isMissingSchemaObjectError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    msg.includes('no such table') ||
    msg.includes('no such column') ||
    msg.includes('does not exist') ||
    msg.includes('undefined_table') ||
    msg.includes('undefined_column')
  );
}

/**
 * Reads the shared DB-backed cosmetic catalog cache version so all serverless/Node
 * instances invalidate process-local Maps when another instance or the migration CLI
 * mutates store_cosmetic_catalog.
 */
export async function readCosmeticCatalogCacheVersion(exec: SqlExecutor): Promise<number | null> {
  try {
    const row = await exec.queryOne<{version: number | string}>(
      `SELECT version FROM cosmetic_catalog_state WHERE state_key = 'cosmetics' LIMIT 1`,
    );
    if (!row) return null;
    const parsed = Number(row.version);
    return Number.isFinite(parsed) ? parsed : null;
  } catch (err) {
    if (isMissingSchemaObjectError(err)) return null;
    return null;
  }
}

export async function bumpCosmeticCatalogCacheVersion(
  exec: SqlExecutor,
  nowIso = new Date().toISOString(),
): Promise<void> {
  try {
    await exec.execute(
      `INSERT INTO cosmetic_catalog_state (state_key, version, updated_at)
       VALUES ('cosmetics', 2, $1)
       ON CONFLICT (state_key) DO UPDATE SET
         version = cosmetic_catalog_state.version + 1,
         updated_at = EXCLUDED.updated_at`,
      [nowIso],
    );
  } catch (err) {
    if (isMissingSchemaObjectError(err)) return;
    throw err;
  }
}

export async function recordR2Objects(
  exec: SqlExecutor,
  items: R2ObjectRecordInput[],
): Promise<void> {
  if (items.length === 0) return;
  for (const item of items) {
    const nowIso = item.nowIso ?? new Date().toISOString();
    const status = item.status ?? 'active';
    const id = cosmeticR2ObjectId(item.storageKey);
    try {
      await exec.execute(
        `INSERT INTO cosmetic_r2_objects (
           id, cosmetic_id, storage_key, object_role, public_url, sha256,
           byte_length, content_type, bucket_name, status, cleanup_reason,
           attempts, last_error, created_at, updated_at, deleted_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 0, NULL, $12, $12, NULL)
         ON CONFLICT (storage_key) DO UPDATE SET
           public_url = COALESCE(EXCLUDED.public_url, cosmetic_r2_objects.public_url),
           sha256 = COALESCE(EXCLUDED.sha256, cosmetic_r2_objects.sha256),
           byte_length = COALESCE(EXCLUDED.byte_length, cosmetic_r2_objects.byte_length),
           content_type = COALESCE(EXCLUDED.content_type, cosmetic_r2_objects.content_type),
           bucket_name = COALESCE(EXCLUDED.bucket_name, cosmetic_r2_objects.bucket_name),
           status = EXCLUDED.status,
           cleanup_reason = EXCLUDED.cleanup_reason,
           updated_at = EXCLUDED.updated_at`,
        [
          id,
          item.cosmeticId,
          item.storageKey,
          item.objectRole,
          item.publicUrl ?? null,
          item.sha256 ?? null,
          item.byteLength ?? null,
          item.contentType ?? null,
          item.bucketName ?? null,
          status,
          item.cleanupReason ?? null,
          nowIso,
        ],
      );
    } catch (err) {
      if (isMissingSchemaObjectError(err)) return;
      throw err;
    }
  }
}

export async function markCosmeticR2ObjectsForCleanup(
  exec: SqlExecutor,
  params: {
    cosmeticId: string;
    reason: R2CleanupReason;
    keepKeys?: Iterable<string>;
    nowIso?: string;
  },
): Promise<string[]> {
  const nowIso = params.nowIso ?? new Date().toISOString();
  const keepSet = new Set(params.keepKeys ?? []);
  try {
    const existing = await exec.queryAll<{storage_key: string; status: string}>(
      `SELECT storage_key, status
       FROM cosmetic_r2_objects
       WHERE cosmetic_id = $1 AND status IN ('active', 'superseded')`,
      [params.cosmeticId],
    );
    const marked: string[] = [];
    for (const row of existing) {
      if (keepSet.has(row.storage_key)) continue;
      await exec.execute(
        `UPDATE cosmetic_r2_objects
         SET status = 'pending_cleanup',
             cleanup_reason = $1,
             updated_at = $2
         WHERE storage_key = $3`,
        [params.reason, nowIso, row.storage_key],
      );
      marked.push(row.storage_key);
    }
    return marked;
  } catch (err) {
    if (isMissingSchemaObjectError(err)) return [];
    throw err;
  }
}

export async function listCosmeticR2Objects(
  exec: SqlExecutor,
  cosmeticId: string,
): Promise<R2ObjectRecordRow[]> {
  try {
    return await exec.queryAll<R2ObjectRecordRow>(
      `SELECT * FROM cosmetic_r2_objects WHERE cosmetic_id = $1 ORDER BY created_at ASC`,
      [cosmeticId],
    );
  } catch (err) {
    if (isMissingSchemaObjectError(err)) return [];
    throw err;
  }
}

export async function isR2KeyReferencedByCatalog(
  exec: SqlExecutor,
  storageKey: string,
): Promise<boolean> {
  const key = storageKey.trim();
  if (!key) return false;
  try {
    const direct = await exec.queryOne<{id: string}>(
      `SELECT id FROM store_cosmetic_catalog
       WHERE model_storage_key = $1
          OR primary_texture_storage_key = $1
          OR preview_storage_key = $1
          OR thumbnail_storage_key = $1
          OR animation_sprite_storage_key = $1
       LIMIT 1`,
      [key],
    );
    if (direct) return true;
    const manifestRows = await exec.queryAll<{id: string; textures_manifest_json: string | null}>(
      `SELECT id, textures_manifest_json
       FROM store_cosmetic_catalog
       WHERE textures_manifest_json LIKE $1`,
      [`%${key}%`],
    );
    for (const row of manifestRows) {
      if (!row.textures_manifest_json) continue;
      try {
        const parsed = JSON.parse(row.textures_manifest_json) as Array<{storageKey?: string | null}>;
        if (Array.isArray(parsed) && parsed.some((entry) => entry?.storageKey === key)) {
          return true;
        }
      } catch {
        // If a manifest mentioning this key is malformed, fail closed and treat as referenced.
        return true;
      }
    }
    const assetId = cosmeticR2ObjectId(key);
    const runtimePackages = await exec.queryAll<{package_json: string}>(
      `SELECT package_json FROM store_cosmetic_runtime_packages WHERE package_json LIKE $1`,
      [`%${assetId}%`],
    );
    for (const row of runtimePackages) {
      // Historical package versions are immutable references. Keep their R2 objects alive even
      // after a catalog replacement until a separate version-retention policy removes the package.
      if (typeof row.package_json === 'string' && row.package_json.includes(JSON.stringify(assetId))) return true;
    }
    return false;
  } catch (err) {
    if (isMissingSchemaObjectError(err)) return false;
    // Fail closed on unexpected DB errors so cleanup never deletes an object we couldn't verify is unreferenced.
    return true;
  }
}

export async function deleteTrackedR2Key(
  exec: SqlExecutor,
  r2Client: R2StorageClient,
  storageKey: string,
  nowIso = new Date().toISOString(),
): Promise<{ok: true} | {ok: false; skippedReferenced?: boolean; error: string}> {
  if (await isR2KeyReferencedByCatalog(exec, storageKey)) {
    try {
      await exec.execute(
        `UPDATE cosmetic_r2_objects
         SET status = 'active',
             cleanup_reason = NULL,
             last_error = 'Skipped deletion: still referenced by a catalog row or immutable runtime package.',
             updated_at = $1
         WHERE storage_key = $2`,
        [nowIso, storageKey],
      );
    } catch (err) {
      if (!isMissingSchemaObjectError(err)) throw err;
    }
    return {
      ok: false,
      skippedReferenced: true,
      error: 'Refused to delete R2 object still referenced by the catalog or an immutable runtime package.',
    };
  }

  const res = await r2Client.deleteObject(storageKey);
  if (res.ok) {
    try {
      await exec.execute(
        `UPDATE cosmetic_r2_objects
         SET status = 'deleted',
             deleted_at = $1,
             attempts = attempts + 1,
             last_error = NULL,
             updated_at = $1
         WHERE storage_key = $2`,
        [nowIso, storageKey],
      );
    } catch (err) {
      if (!isMissingSchemaObjectError(err)) throw err;
    }
    return {ok: true};
  }

  try {
    await exec.execute(
      `UPDATE cosmetic_r2_objects
       SET status = 'delete_failed',
           attempts = attempts + 1,
           last_error = $1,
           updated_at = $2
       WHERE storage_key = $3`,
      [res.error.slice(0, 500), nowIso, storageKey],
    );
  } catch (err) {
    if (!isMissingSchemaObjectError(err)) throw err;
  }
  return {ok: false, error: res.error};
}

/**
 * Safely retries R2 object cleanup ONLY for explicitly queued rows
 * (pending_cleanup, delete_failed, or rollback_orphan). Defaults to dryRun=true
 * so callers never delete objects accidentally without explicit opt-in.
 */
export async function retryFailedR2Cleanups(
  exec: SqlExecutor,
  r2Client: R2StorageClient,
  options: {
    dryRun?: boolean;
    limit?: number;
    maxAttempts?: number;
    includePendingCleanup?: boolean;
    includeRollbackOrphans?: boolean;
  } = {},
): Promise<RetryR2CleanupReport> {
  const dryRun = options.dryRun !== false;
  const limit = Math.max(1, Math.min(500, Math.floor(options.limit ?? 50)));
  const maxAttempts = Math.max(1, Math.min(20, Math.floor(options.maxAttempts ?? 5)));
  const statuses: R2ObjectStatus[] = ['delete_failed'];
  if (options.includePendingCleanup) statuses.push('pending_cleanup');
  if (options.includeRollbackOrphans) statuses.push('rollback_orphan');

  const placeholders = statuses.map((_, i) => `$${i + 1}`).join(', ');
  const rows = await exec.queryAll<R2ObjectRecordRow>(
    `SELECT * FROM cosmetic_r2_objects
     WHERE status IN (${placeholders})
     ORDER BY updated_at ASC
     LIMIT $${statuses.length + 1}`,
    [...statuses, limit],
  );

  const report: RetryR2CleanupReport = {
    dryRun,
    scanned: rows.length,
    deleted: 0,
    failed: 0,
    skipped: 0,
    details: [],
  };

  if (!dryRun && !r2Client.configured) {
    throw new Error('Cloudflare R2 is not configured; cannot execute cleanup retries.');
  }

  for (const row of rows) {
    if (Number(row.attempts ?? 0) >= maxAttempts) {
      report.skipped += 1;
      report.details.push({
        storageKey: row.storage_key,
        cosmeticId: row.cosmetic_id,
        status: 'skipped_max_attempts',
        attempts: Number(row.attempts ?? 0),
        error: row.last_error ?? undefined,
      });
      continue;
    }

    if (await isR2KeyReferencedByCatalog(exec, row.storage_key)) {
      report.skipped += 1;
      report.details.push({
        storageKey: row.storage_key,
        cosmeticId: row.cosmetic_id,
        status: 'skipped_still_referenced',
        attempts: Number(row.attempts ?? 0),
        error: 'Object is still referenced by store_cosmetic_catalog.',
      });
      continue;
    }

    if (dryRun) {
      report.details.push({
        storageKey: row.storage_key,
        cosmeticId: row.cosmetic_id,
        status: 'would_delete',
        attempts: Number(row.attempts ?? 0),
      });
      continue;
    }

    const del = await deleteTrackedR2Key(exec, r2Client, row.storage_key);
    if (del.ok) {
      report.deleted += 1;
      report.details.push({
        storageKey: row.storage_key,
        cosmeticId: row.cosmetic_id,
        status: 'deleted',
        attempts: Number(row.attempts ?? 0) + 1,
      });
    } else if (del.skippedReferenced) {
      report.skipped += 1;
      report.details.push({
        storageKey: row.storage_key,
        cosmeticId: row.cosmetic_id,
        status: 'skipped_still_referenced',
        attempts: Number(row.attempts ?? 0),
        error: del.error,
      });
    } else {
      report.failed += 1;
      report.details.push({
        storageKey: row.storage_key,
        cosmeticId: row.cosmetic_id,
        status: 'delete_failed',
        attempts: Number(row.attempts ?? 0) + 1,
        error: del.error,
      });
    }
  }

  return report;
}
