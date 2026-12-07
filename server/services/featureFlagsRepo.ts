import crypto from 'node:crypto';
import type {MapleDatabase} from '../db/client.ts';

export type FeatureFlagKind = 'section' | 'feature';

export interface PlatformFeatureFlagDto {
  key: string;
  label: string;
  description: string;
  buttonLabel: string;
  targetPath: string;
  kind: FeatureFlagKind;
  sortOrder: number;
  isBeta: boolean;
  isEnabled: boolean;
  isSystem: boolean;
  updatedByHandle: string | null;
  updatedAtIso: string;
}

export interface PublicFeatureButtonDto {
  key: string;
  label: string;
  buttonLabel: string;
  targetPath: string;
  kind: FeatureFlagKind;
  isBeta: boolean;
}

export interface PublicFeatureMapEntry {
  enabled: boolean;
  isBeta: boolean;
  kind: FeatureFlagKind;
}

interface FeatureFlagRow extends Record<string, unknown> {
  key: string;
  label: string;
  description: string;
  button_label: string;
  target_path: string;
  kind: string | null;
  sort_order: number | null;
  is_beta: number | boolean;
  is_enabled: number | boolean;
  is_system: number | boolean;
  updated_by_handle: string | null;
  created_at: string;
  updated_at: string;
}

export const COSMETICS_SHOWCASE_FLAG_KEY = 'beta_cosmetics_showcase';

function toBool(v: unknown): boolean {
  return v === true || v === 1 || v === '1';
}

function normalizeFlagKind(raw: unknown): FeatureFlagKind {
  return raw === 'feature' ? 'feature' : 'section';
}

export function sanitizeInternalTargetPath(raw: unknown): string {
  if (typeof raw !== 'string') return '/store';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return '/store';
  }
  if (/[\r\n\0]/.test(trimmed)) return '/store';
  return trimmed.slice(0, 120) || '/store';
}

function slugifyFlagKey(raw: string): string {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return clean || 'custom_feature';
}

function mapFlagRow(row: FeatureFlagRow): PlatformFeatureFlagDto {
  return {
    key: row.key,
    label: row.label,
    description: row.description,
    buttonLabel: row.button_label || row.label,
    targetPath: sanitizeInternalTargetPath(row.target_path),
    kind: normalizeFlagKind(row.kind),
    sortOrder: Number(row.sort_order ?? 50),
    isBeta: toBool(row.is_beta),
    isEnabled: toBool(row.is_enabled),
    isSystem: toBool(row.is_system),
    updatedByHandle: row.updated_by_handle ?? null,
    updatedAtIso: row.updated_at,
  };
}

export async function listFeatureFlags(db: MapleDatabase): Promise<PlatformFeatureFlagDto[]> {
  const rows = await db.queryAll<FeatureFlagRow>(
    `SELECT key, label, description, button_label, target_path, kind, sort_order,
            is_beta, is_enabled, is_system, updated_by_handle, created_at, updated_at
     FROM platform_feature_flags
     ORDER BY sort_order ASC, is_system DESC, created_at ASC`,
  );
  return rows.map(mapFlagRow);
}

export async function getFeatureFlagByKey(
  db: MapleDatabase,
  key: string,
): Promise<PlatformFeatureFlagDto | null> {
  const cleanKey = key.trim();
  if (!cleanKey) return null;
  const row = await db.queryOne<FeatureFlagRow>(
    `SELECT key, label, description, button_label, target_path, kind, sort_order,
            is_beta, is_enabled, is_system, updated_by_handle, created_at, updated_at
     FROM platform_feature_flags
     WHERE key = $1`,
    [cleanKey],
  );
  return row ? mapFlagRow(row) : null;
}

export async function isFeatureEnabled(db: MapleDatabase, key: string): Promise<boolean> {
  const flag = await getFeatureFlagByKey(db, key);
  return Boolean(flag?.isEnabled);
}

export async function getPublicFeatureState(db: MapleDatabase): Promise<{
  featureFlags: Record<string, PublicFeatureMapEntry>;
  publicFeatures: PublicFeatureButtonDto[];
}> {
  const all = await listFeatureFlags(db);
  const featureFlags: Record<string, PublicFeatureMapEntry> = {};

  for (const flag of all) {
    featureFlags[flag.key] = {
      enabled: flag.isEnabled,
      isBeta: flag.isBeta,
      kind: flag.kind,
    };
  }

  return {featureFlags, publicFeatures: []};
}

export async function createFeatureFlag(
  db: MapleDatabase,
  actor: {userId: string; handle: string},
  input: {
    key?: string;
    label: string;
    description: string;
    buttonLabel?: string;
    targetPath?: string;
    kind?: FeatureFlagKind;
    sortOrder?: number;
    isBeta?: boolean;
    isEnabled?: boolean;
  },
): Promise<{ok: true; flag: PlatformFeatureFlagDto} | {ok: false; status: number; error: string}> {
  const label = input.label.trim();
  if (label.length < 2 || label.length > 64) {
    return {ok: false, status: 400, error: 'Section or feature name must be between 2 and 64 characters.'};
  }
  const description = input.description.trim();
  if (description.length < 4 || description.length > 400) {
    return {
      ok: false,
      status: 400,
      error: 'Description must be between 4 and 400 characters.',
    };
  }

  const baseKey = slugifyFlagKey(input.key?.trim() || label);
  const existing = await getFeatureFlagByKey(db, baseKey);
  const finalKey = existing ? `${baseKey}_${crypto.randomBytes(2).toString('hex')}` : baseKey;
  const buttonLabel = (input.buttonLabel?.trim() || label).slice(0, 40);
  const targetPath = sanitizeInternalTargetPath(input.targetPath ?? '/store');
  const kind = normalizeFlagKind(input.kind);
  const sortOrder =
    typeof input.sortOrder === 'number' && Number.isFinite(input.sortOrder)
      ? Math.max(0, Math.min(9999, Math.round(input.sortOrder)))
      : 200;
  const isBeta = input.isBeta !== false;
  const isEnabled = input.isEnabled === true;
  const nowIso = new Date().toISOString();

  await db.transaction(async (tx) => {
    await tx.execute(
      `INSERT INTO platform_feature_flags (
         key, label, description, button_label, target_path, kind, sort_order,
         is_beta, is_enabled, is_system, updated_by_user_id, updated_by_handle,
         created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 0, $10, $11, $12, $12)`,
      [
        finalKey,
        label,
        description,
        buttonLabel,
        targetPath,
        kind,
        sortOrder,
        isBeta ? 1 : 0,
        isEnabled ? 1 : 0,
        actor.userId,
        actor.handle,
        nowIso,
      ],
    );

    await tx.execute(
      `INSERT INTO admin_audit_logs (
         id, actor_user_id, actor_handle, target_user_id, target_handle,
         action_type, previous_balance, amount_removed, new_balance, reason, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, 0, 0, $7, $8, $9)`,
      [
        `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
        actor.userId,
        actor.handle,
        finalKey,
        label,
        'create_feature_flag',
        isEnabled ? 1 : 0,
        `Created ${kind} entry (${isBeta ? 'Beta' : 'Standard'}, ${isEnabled ? 'Active' : 'Hidden'})`,
        nowIso,
      ],
    );
  });

  const created = await getFeatureFlagByKey(db, finalKey);
  if (!created) {
    return {ok: false, status: 500, error: 'Entry created but failed to reload.'};
  }
  return {ok: true, flag: created};
}

export async function updateFeatureFlag(
  db: MapleDatabase,
  actor: {userId: string; handle: string},
  key: string,
  patch: {
    label?: string;
    description?: string;
    buttonLabel?: string;
    targetPath?: string;
    kind?: FeatureFlagKind;
    isBeta?: boolean;
    isEnabled?: boolean;
  },
): Promise<{ok: true; flag: PlatformFeatureFlagDto} | {ok: false; status: number; error: string}> {
  const existing = await getFeatureFlagByKey(db, key);
  if (!existing) {
    return {ok: false, status: 404, error: 'Section or feature entry not found.'};
  }

  const nextLabel = patch.label !== undefined ? patch.label.trim() : existing.label;
  if (nextLabel.length < 2 || nextLabel.length > 64) {
    return {ok: false, status: 400, error: 'Name must be between 2 and 64 characters.'};
  }
  const nextDescription =
    patch.description !== undefined ? patch.description.trim() : existing.description;
  if (nextDescription.length < 4 || nextDescription.length > 400) {
    return {
      ok: false,
      status: 400,
      error: 'Description must be between 4 and 400 characters.',
    };
  }
  const nextButtonLabel =
    patch.buttonLabel !== undefined
      ? (patch.buttonLabel.trim() || nextLabel).slice(0, 40)
      : existing.buttonLabel;
  const nextTargetPath =
    patch.targetPath !== undefined ? sanitizeInternalTargetPath(patch.targetPath) : existing.targetPath;
  const nextKind = patch.kind !== undefined ? normalizeFlagKind(patch.kind) : existing.kind;
  const nextIsBeta = patch.isBeta !== undefined ? patch.isBeta : existing.isBeta;
  const nextIsEnabled = patch.isEnabled !== undefined ? patch.isEnabled : existing.isEnabled;
  const nowIso = new Date().toISOString();

  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE platform_feature_flags
       SET label = $1,
           description = $2,
           button_label = $3,
           target_path = $4,
           kind = $5,
           is_beta = $6,
           is_enabled = $7,
           updated_by_user_id = $8,
           updated_by_handle = $9,
           updated_at = $10
       WHERE key = $11`,
      [
        nextLabel,
        nextDescription,
        nextButtonLabel,
        nextTargetPath,
        nextKind,
        nextIsBeta ? 1 : 0,
        nextIsEnabled ? 1 : 0,
        actor.userId,
        actor.handle,
        nowIso,
        existing.key,
      ],
    );

    await tx.execute(
      `INSERT INTO admin_audit_logs (
         id, actor_user_id, actor_handle, target_user_id, target_handle,
         action_type, previous_balance, amount_removed, new_balance, reason, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, 0, $8, $9, $10)`,
      [
        `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
        actor.userId,
        actor.handle,
        existing.key,
        nextLabel,
        'toggle_feature_flag',
        existing.isEnabled ? 1 : 0,
        nextIsEnabled ? 1 : 0,
        `${existing.kind === 'section' ? 'Section' : 'Feature'} ${existing.key} set to ${nextIsEnabled ? 'Active' : 'Hidden'} (${nextIsBeta ? 'Beta' : 'Standard'})`,
        nowIso,
      ],
    );
  });

  const updated = await getFeatureFlagByKey(db, existing.key);
  if (!updated) {
    return {ok: false, status: 500, error: 'Entry updated but failed to reload.'};
  }
  return {ok: true, flag: updated};
}

export async function bulkUpdateFeatureFlags(
  db: MapleDatabase,
  actor: {userId: string; handle: string},
  keys: string[],
  patch: {
    isBeta?: boolean;
    isEnabled?: boolean;
  },
): Promise<{ok: true; updated: PlatformFeatureFlagDto[]} | {ok: false; status: number; error: string}> {
  const cleanKeys = Array.from(
    new Set(
      keys
        .map((k) => (typeof k === 'string' ? k.trim() : ''))
        .filter((k) => k.length > 0),
    ),
  );
  if (cleanKeys.length === 0) {
    return {ok: false, status: 400, error: 'Select at least one section or feature first.'};
  }
  if (patch.isBeta === undefined && patch.isEnabled === undefined) {
    return {ok: false, status: 400, error: 'Specify Beta or visibility change to apply.'};
  }

  const nowIso = new Date().toISOString();
  const updatedList: PlatformFeatureFlagDto[] = [];

  await db.transaction(async (tx) => {
    for (const key of cleanKeys) {
      const existing = await tx.queryOne<FeatureFlagRow>(
        `SELECT key, label, description, button_label, target_path, kind, sort_order,
                is_beta, is_enabled, is_system, updated_by_handle, created_at, updated_at
         FROM platform_feature_flags
         WHERE key = $1`,
        [key],
      );
      if (!existing) continue;

      const nextBeta = patch.isBeta !== undefined ? patch.isBeta : toBool(existing.is_beta);
      const nextEnabled = patch.isEnabled !== undefined ? patch.isEnabled : toBool(existing.is_enabled);

      await tx.execute(
        `UPDATE platform_feature_flags
         SET is_beta = $1,
             is_enabled = $2,
             updated_by_user_id = $3,
             updated_by_handle = $4,
             updated_at = $5
         WHERE key = $6`,
        [nextBeta ? 1 : 0, nextEnabled ? 1 : 0, actor.userId, actor.handle, nowIso, existing.key],
      );

      updatedList.push({
        ...mapFlagRow(existing),
        isBeta: nextBeta,
        isEnabled: nextEnabled,
        updatedByHandle: actor.handle,
        updatedAtIso: nowIso,
      });
    }

    if (updatedList.length > 0) {
      await tx.execute(
        `INSERT INTO admin_audit_logs (
           id, actor_user_id, actor_handle, target_user_id, target_handle,
           action_type, previous_balance, amount_removed, new_balance, reason, created_at
         ) VALUES ($1, $2, $3, $4, $5, $6, 0, 0, $7, $8, $9)`,
        [
          `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
          actor.userId,
          actor.handle,
          updatedList.map((u) => u.key).join(',').slice(0, 64),
          `${updatedList.length} section/feature entries`,
          'bulk_toggle_feature_flags',
          updatedList.length,
          `Bulk updated ${updatedList.length} items (${patch.isBeta !== undefined ? `beta=${String(patch.isBeta)}` : ''}${patch.isEnabled !== undefined ? ` enabled=${String(patch.isEnabled)}` : ''})`.trim(),
          nowIso,
        ],
      );
    }
  });

  if (updatedList.length === 0) {
    return {ok: false, status: 404, error: 'No matching sections or features found.'};
  }
  return {ok: true, updated: updatedList};
}

export async function deleteFeatureFlag(
  db: MapleDatabase,
  actor: {userId: string; handle: string},
  key: string,
): Promise<{ok: true} | {ok: false; status: number; error: string}> {
  const existing = await getFeatureFlagByKey(db, key);
  if (!existing) {
    return {ok: false, status: 404, error: 'Section or feature entry not found.'};
  }
  if (existing.isSystem) {
    return {
      ok: false,
      status: 400,
      error: 'Core website sections and features cannot be deleted; hide or turn off instead.',
    };
  }

  const nowIso = new Date().toISOString();
  await db.transaction(async (tx) => {
    await tx.execute(`DELETE FROM platform_feature_flags WHERE key = $1`, [existing.key]);
    await tx.execute(
      `INSERT INTO admin_audit_logs (
         id, actor_user_id, actor_handle, target_user_id, target_handle,
         action_type, previous_balance, amount_removed, new_balance, reason, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, 0, 0, $8, $9)`,
      [
        `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
        actor.userId,
        actor.handle,
        existing.key,
        existing.label,
        'delete_feature_flag',
        existing.isEnabled ? 1 : 0,
        `Deleted custom entry ${existing.key}`,
        nowIso,
      ],
    );
  });

  return {ok: true};
}
