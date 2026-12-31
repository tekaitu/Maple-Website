import crypto from 'node:crypto';
import type {MapleDatabase, SqlExecutor, SqlParam} from '../db/client.ts';
import {
  ensureMinecraftEntitlementRow,
  isMaplePlusActive,
  MAPLE_PLUS_PLAN_CONFIG,
  normalizeMaplePlusPlanId,
  type MaplePlusPlanId,
} from './accountRepo.ts';
import {normalizeMinecraftUuid} from './minecraftOAuth.ts';
import {parseAndValidateBbmodel} from '../../shared/bbmodel.ts';
import {buildCosmeticAssetMetadata} from './cosmeticAssets.ts';

export type EntitlementType =
  | 'maple_plus'
  | 'cosmetic'
  | 'cosmetic_bundle'
  | 'badge'
  | 'beta_access'
  | 'creator_perk'
  | 'partner_perk';

export type EntitlementSource =
  | 'tebex'
  | 'admin_grant'
  | 'shards_purchase'
  | 'gift'
  | 'system_role'
  | 'migration'
  | 'partner_plugin'
  | 'free_campaign_claim';

export type EntitlementStatus = 'active' | 'expired' | 'revoked';

export interface UnifiedEntitlementDto {
  id: string;
  minecraftUuid: string;
  entitlementType: EntitlementType;
  itemKey: string;
  source: EntitlementSource;
  status: EntitlementStatus;
  tebexTransactionId: string | null;
  tebexPackageId: string | null;
  paymentRecordId: string | null;
  grantedByUserId: string | null;
  grantedAtIso: string;
  expiresAtIso: string | null;
  revokedAtIso: string | null;
  revokedByUserId: string | null;
  revokedReason: string | null;
  metadata: Record<string, unknown>;
}

export interface MaplePlusComputedDto {
  active: boolean;
  tier: 'maple_plus' | 'free';
  planId: MaplePlusPlanId | null;
  expiresAtIso: string | null;
  sources: EntitlementSource[];
  benefits: string[];
}

export interface PlayerEntitlementSummaryDto {
  minecraftUuid: string;
  maplePlus: MaplePlusComputedDto;
  betaAccess: boolean;
  creatorPartner: boolean;
  serverPartner: boolean;
  ownedCosmeticIds: string[];
  ownedBadgeIds: string[];
  entitlements: UnifiedEntitlementDto[];
}

export interface CosmeticBundleDto {
  id: string;
  name: string;
  description: string;
  tebexPackageId: string | null;
  priceShards: number;
  priceUsdCents: number | null;
  isActive: boolean;
  cosmeticIds: string[];
  createdAtIso: string;
  updatedAtIso: string;
}

export interface LauncherAnnouncementDto {
  id: string;
  title: string;
  body: string;
  severity: 'info' | 'warning' | 'maintenance' | 'release';
  ctaLabel: string | null;
  ctaUrl: string | null;
  minVersion: string | null;
  isActive: boolean;
  startsAtIso: string | null;
  endsAtIso: string | null;
  createdAtIso: string;
  updatedAtIso: string;
}

export const MAPLE_PLUS_BENEFITS = [
  'maple_plus_badge',
  'store_discount',
  'weekly_special_emotes',
  'discord_role_sync',
  'maple_plus_exclusive_cosmetics',
  'early_feature_access',
] as const;

interface RawEntitlementRow extends Record<string, unknown> {
  id: string;
  minecraft_uuid: string;
  entitlement_type: EntitlementType;
  item_key: string;
  source: EntitlementSource;
  status: EntitlementStatus;
  tebex_transaction_id: string | null;
  tebex_package_id: string | null;
  payment_record_id: string | null;
  granted_by_user_id: string | null;
  granted_at: string;
  expires_at: string | null;
  revoked_at: string | null;
  revoked_by_user_id: string | null;
  revoked_reason: string | null;
  metadata_json: string | null;
}

function toBool(v: unknown): boolean {
  return v === true || v === 1 || v === '1';
}

function parseJsonRecord(raw: string | null | undefined): Record<string, unknown> {
  if (!raw || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function effectiveEntitlementStatus(row: RawEntitlementRow, nowMs = Date.now()): EntitlementStatus {
  if (row.status === 'revoked') return 'revoked';
  if (row.status === 'expired') return 'expired';
  if (row.expires_at) {
    const expMs = Date.parse(row.expires_at);
    if (Number.isFinite(expMs) && expMs <= nowMs) {
      return 'expired';
    }
  }
  return 'active';
}

function mapEntitlementRow(row: RawEntitlementRow): UnifiedEntitlementDto {
  return {
    id: row.id,
    minecraftUuid: normalizeMinecraftUuid(row.minecraft_uuid),
    entitlementType: row.entitlement_type,
    itemKey: row.item_key,
    source: row.source,
    status: effectiveEntitlementStatus(row),
    tebexTransactionId: row.tebex_transaction_id ?? null,
    tebexPackageId: row.tebex_package_id ?? null,
    paymentRecordId: row.payment_record_id ?? null,
    grantedByUserId: row.granted_by_user_id ?? null,
    grantedAtIso: row.granted_at,
    expiresAtIso: row.expires_at ?? null,
    revokedAtIso: row.revoked_at ?? null,
    revokedByUserId: row.revoked_by_user_id ?? null,
    revokedReason: row.revoked_reason ?? null,
    metadata: parseJsonRecord(row.metadata_json),
  };
}

function extractPlanIdFromItemKey(itemKey: string): MaplePlusPlanId | null {
  if (itemKey.endsWith('12m') || itemKey === '12m') return '12m';
  if (itemKey.endsWith('6m') || itemKey === '6m') return '6m';
  if (itemKey.endsWith('3m') || itemKey === '3m') return '3m';
  return normalizeMaplePlusPlanId(itemKey);
}

/**
 * Recomputes aggregate flags in `minecraft_entitlements` from all authoritative
 * active Tebex subscriptions and unified `minecraft_entitlement_grants`.
 * Ensures paid Tebex entitlements and manual admin grants NEVER overwrite each other.
 */
export async function recomputeMinecraftAggregateEntitlements(
  exec: SqlExecutor,
  minecraftUuid: string,
  nowIso: string = new Date().toISOString(),
): Promise<{
  maplePlusActive: boolean;
  maplePlusPlanId: MaplePlusPlanId | null;
  maplePlusExpiresAtIso: string | null;
  betaAccess: boolean;
}> {
  const normUuid = normalizeMinecraftUuid(minecraftUuid);
  if (!/^[0-9a-f]{32}$/.test(normUuid)) {
    return {
      maplePlusActive: false,
      maplePlusPlanId: null,
      maplePlusExpiresAtIso: null,
      betaAccess: false,
    };
  }

  const nowMs = Date.now();
  const [subs, grants, legacyEnt] = await Promise.all([
    exec.queryAll<{
      plan_id: string;
      status: string;
      current_period_end: string;
    }>(
      `SELECT plan_id, status, current_period_end
       FROM minecraft_maple_plus_subscriptions
       WHERE minecraft_uuid = $1 AND status IN ('active', 'cancel_pending')
       ORDER BY current_period_end DESC`,
      [normUuid],
    ),
    exec.queryAll<RawEntitlementRow>(
      `SELECT * FROM minecraft_entitlement_grants
       WHERE minecraft_uuid = $1 AND status = 'active'`,
      [normUuid],
    ),
    exec.queryOne<{
      beta_access: number | boolean;
      maple_plus: number | boolean;
      maple_plus_plan_id: string | null;
      maple_plus_expires_at: string | null;
    }>(
      `SELECT beta_access, maple_plus, maple_plus_plan_id, maple_plus_expires_at
       FROM minecraft_entitlements
       WHERE minecraft_uuid = $1`,
      [normUuid],
    ),
  ]);

  let bestExpiryMs = 0;
  let bestExpiryIso: string | null = null;
  let bestPlanId: MaplePlusPlanId | null = null;
  let hasActiveMaplePlus = false;

  for (const sub of subs) {
    const endMs = Date.parse(sub.current_period_end);
    if (Number.isFinite(endMs) && endMs > nowMs) {
      hasActiveMaplePlus = true;
      if (endMs > bestExpiryMs) {
        bestExpiryMs = endMs;
        bestExpiryIso = sub.current_period_end;
        bestPlanId = normalizeMaplePlusPlanId(sub.plan_id) ?? '3m';
      }
    }
  }

  const activeGrants = grants.filter((g) => effectiveEntitlementStatus(g, nowMs) === 'active');
  for (const g of activeGrants) {
    if (g.entitlement_type !== 'maple_plus') continue;
    hasActiveMaplePlus = true;
    if (!g.expires_at) {
      if (!bestExpiryIso) {
        bestPlanId = bestPlanId ?? extractPlanIdFromItemKey(g.item_key) ?? '12m';
      }
      continue;
    }
    const expMs = Date.parse(g.expires_at);
    if (Number.isFinite(expMs) && expMs > bestExpiryMs) {
      bestExpiryMs = expMs;
      bestExpiryIso = g.expires_at;
      bestPlanId = extractPlanIdFromItemKey(g.item_key) ?? bestPlanId ?? '3m';
    }
  }

  // Respect non-grant legacy rows only when no maple_plus grant record exists at all
  const anyMaplePlusGrantExists = await exec.queryOne<{id: string}>(
    `SELECT id FROM minecraft_entitlement_grants WHERE minecraft_uuid = $1 AND entitlement_type = 'maple_plus' LIMIT 1`,
    [normUuid],
  );
  if (!hasActiveMaplePlus && !anyMaplePlusGrantExists && legacyEnt) {
    if (isMaplePlusActive(legacyEnt.maple_plus_expires_at, legacyEnt.maple_plus)) {
      hasActiveMaplePlus = true;
      bestPlanId = normalizeMaplePlusPlanId(legacyEnt.maple_plus_plan_id);
      bestExpiryIso = legacyEnt.maple_plus_expires_at ?? null;
    }
  }

  const anyBetaGrantExists = await exec.queryOne<{id: string}>(
    `SELECT id FROM minecraft_entitlement_grants WHERE minecraft_uuid = $1 AND entitlement_type = 'beta_access' LIMIT 1`,
    [normUuid],
  );
  const betaAccess = activeGrants.some((g) => g.entitlement_type === 'beta_access')
    ? true
    : !anyBetaGrantExists && toBool(legacyEnt?.beta_access);

  await ensureMinecraftEntitlementRow(exec, {minecraftUuid: normUuid});
  await exec.execute(
    `UPDATE minecraft_entitlements
     SET maple_plus = $1,
         maple_plus_plan_id = $2,
         maple_plus_expires_at = $3,
         beta_access = $4,
         updated_at = $5
     WHERE minecraft_uuid = $6`,
    [
      hasActiveMaplePlus ? 1 : 0,
      hasActiveMaplePlus ? bestPlanId : null,
      hasActiveMaplePlus ? bestExpiryIso : null,
      betaAccess ? 1 : 0,
      nowIso,
      normUuid,
    ],
  );

  return {
    maplePlusActive: hasActiveMaplePlus,
    maplePlusPlanId: hasActiveMaplePlus ? bestPlanId : null,
    maplePlusExpiresAtIso: hasActiveMaplePlus ? bestExpiryIso : null,
    betaAccess,
  };
}

export async function grantEntitlement(
  exec: SqlExecutor,
  input: {
    id?: string;
    minecraftUuid: string;
    entitlementType: EntitlementType;
    itemKey: string;
    source: EntitlementSource;
    tebexTransactionId?: string | null;
    tebexPackageId?: string | null;
    paymentRecordId?: string | null;
    grantedByUserId?: string | null;
    expiresAtIso?: string | null;
    metadata?: Record<string, unknown>;
    nowIso?: string;
  },
): Promise<UnifiedEntitlementDto> {
  const normUuid = normalizeMinecraftUuid(input.minecraftUuid);
  if (!/^[0-9a-f]{32}$/.test(normUuid)) {
    throw new Error('Invalid canonical Minecraft UUID.');
  }

  const nowIso = input.nowIso ?? new Date().toISOString();
  await ensureMinecraftEntitlementRow(exec, {minecraftUuid: normUuid});

  const grantId = input.id?.trim() || `ent_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`;
  const itemKey = input.itemKey.trim().slice(0, 120);
  const metadataJson = JSON.stringify(input.metadata ?? {});

  await exec.execute(
    `INSERT INTO minecraft_entitlement_grants (
       id, minecraft_uuid, entitlement_type, item_key, source, status,
       tebex_transaction_id, tebex_package_id, payment_record_id,
       granted_by_user_id, granted_at, expires_at, revoked_at, revoked_by_user_id,
       revoked_reason, metadata_json, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, 'active', $6, $7, $8, $9, $10, $11, NULL, NULL, NULL, $12, $10, $10)
     ON CONFLICT (id) DO UPDATE SET
       status = 'active',
       expires_at = EXCLUDED.expires_at,
       tebex_transaction_id = COALESCE(EXCLUDED.tebex_transaction_id, minecraft_entitlement_grants.tebex_transaction_id),
       tebex_package_id = COALESCE(EXCLUDED.tebex_package_id, minecraft_entitlement_grants.tebex_package_id),
       payment_record_id = COALESCE(EXCLUDED.payment_record_id, minecraft_entitlement_grants.payment_record_id),
       revoked_at = NULL,
       revoked_by_user_id = NULL,
       revoked_reason = NULL,
       metadata_json = EXCLUDED.metadata_json,
       updated_at = EXCLUDED.updated_at`,
    [
      grantId,
      normUuid,
      input.entitlementType,
      itemKey,
      input.source,
      input.tebexTransactionId ?? null,
      input.tebexPackageId ?? null,
      input.paymentRecordId ?? null,
      input.grantedByUserId ?? null,
      nowIso,
      input.expiresAtIso ?? null,
      metadataJson,
    ],
  );

  // Sync materialized domain tables according to entitlementType
  if (input.entitlementType === 'cosmetic') {
    await activateOwnedCosmeticRow(exec, {
      minecraftUuid: normUuid,
      cosmeticKey: itemKey,
      paymentRecordId: input.paymentRecordId ?? null,
      tebexTransactionId: input.tebexTransactionId ?? null,
      expiresAtIso: input.expiresAtIso ?? null,
      nowIso,
    });
  } else if (input.entitlementType === 'cosmetic_bundle') {
    const bundleItems = await exec.queryAll<{cosmetic_id: string}>(
      `SELECT cosmetic_id FROM cosmetic_bundle_items WHERE bundle_id = $1`,
      [itemKey],
    );
    for (const item of bundleItems) {
      await exec.execute(
        `INSERT INTO minecraft_entitlement_grants (
           id, minecraft_uuid, entitlement_type, item_key, source, status,
           tebex_transaction_id, tebex_package_id, payment_record_id,
           granted_by_user_id, granted_at, expires_at, metadata_json, created_at, updated_at
         ) VALUES ($1, $2, 'cosmetic', $3, $4, 'active', $5, $6, $7, $8, $9, $10, $11, $9, $9)
         ON CONFLICT (id) DO UPDATE SET
           status = 'active',
           revoked_at = NULL,
           revoked_reason = NULL,
           updated_at = EXCLUDED.updated_at`,
        [
          `${grantId}_${item.cosmetic_id}`,
          normUuid,
          item.cosmetic_id,
          input.source,
          input.tebexTransactionId ?? null,
          input.tebexPackageId ?? null,
          input.paymentRecordId ?? null,
          input.grantedByUserId ?? null,
          nowIso,
          input.expiresAtIso ?? null,
          JSON.stringify({fromBundleId: itemKey, parentGrantId: grantId}),
        ],
      );
      await activateOwnedCosmeticRow(exec, {
        minecraftUuid: normUuid,
        cosmeticKey: item.cosmetic_id,
        paymentRecordId: input.paymentRecordId ?? null,
        tebexTransactionId: input.tebexTransactionId ?? null,
        expiresAtIso: input.expiresAtIso ?? null,
        nowIso,
      });
    }
  } else if (input.entitlementType === 'badge') {
    await activateOwnedBadgeRow(exec, {
      minecraftUuid: normUuid,
      badgeId: itemKey,
      source: input.source,
      grantedByUserId: input.grantedByUserId ?? null,
      expiresAtIso: input.expiresAtIso ?? null,
      metadataJson,
      nowIso,
    });
  }

  await recomputeMinecraftAggregateEntitlements(exec, normUuid, nowIso);

  const row = await exec.queryOne<RawEntitlementRow>(
    `SELECT * FROM minecraft_entitlement_grants WHERE id = $1`,
    [grantId],
  );
  return mapEntitlementRow(row!);
}

async function activateOwnedCosmeticRow(
  exec: SqlExecutor,
  params: {
    minecraftUuid: string;
    cosmeticKey: string;
    paymentRecordId: string | null;
    tebexTransactionId: string | null;
    expiresAtIso: string | null;
    nowIso: string;
  },
): Promise<void> {
  let catalogRow: {
    id: string;
    slug: string;
    name: string;
    category: string;
    is_published?: number | boolean | null;
    is_archived?: number | boolean | null;
    primary_texture_url?: string | null;
    bbmodel_json: string | null;
  } | null = null;
  try {
    catalogRow = await exec.queryOne<{
      id: string;
      slug: string;
      name: string;
      category: string;
      is_published: number | boolean;
      is_archived: number | boolean | null;
      primary_texture_url: string | null;
      bbmodel_json: string | null;
    }>(
      `SELECT id, slug, name, category, is_published, is_archived, primary_texture_url,
              CASE WHEN primary_texture_url IS NOT NULL THEN NULL ELSE bbmodel_json END AS bbmodel_json
       FROM store_cosmetic_catalog WHERE id = $1 OR slug = $1 LIMIT 1`,
      [params.cosmeticKey],
    );
  } catch {
    catalogRow = await exec
      .queryOne<{
        id: string;
        slug: string;
        name: string;
        category: string;
        is_published?: number | boolean;
        is_archived?: number | boolean | null;
        bbmodel_json: string | null;
      }>(
        `SELECT id, slug, name, category, is_published, is_archived, bbmodel_json
         FROM store_cosmetic_catalog WHERE id = $1 OR slug = $1 LIMIT 1`,
        [params.cosmeticKey],
      )
      .catch(() => null);
  }

  const resolvedId = catalogRow?.id ?? params.cosmeticKey;
  const resolvedName = catalogRow?.name ?? params.cosmeticKey;
  const resolvedKind = catalogRow?.category ?? 'cosmetic';
  const catalogIsPublic = Boolean(
    catalogRow &&
      (catalogRow.is_published === true || catalogRow.is_published === 1) &&
      !(catalogRow.is_archived === true || catalogRow.is_archived === 1),
  );
  const requireHttps = process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
  let resolvedTextureUrl: string | null = null;
  if (
    catalogIsPublic &&
    catalogRow?.primary_texture_url &&
    (requireHttps
      ? /^https:\/\//i.test(catalogRow.primary_texture_url)
      : /^https?:\/\//i.test(catalogRow.primary_texture_url))
  ) {
    resolvedTextureUrl = catalogRow.primary_texture_url;
  }
  if (!resolvedTextureUrl && catalogRow?.bbmodel_json) {
    try {
      const parsed = parseAndValidateBbmodel(catalogRow.bbmodel_json);
      if (parsed.ok) {
        resolvedTextureUrl = buildCosmeticAssetMetadata(
          {
            id: resolvedId,
            isPublished: catalogIsPublic,
            bbmodel: parsed.model,
          },
          '',
        ).textureUrl;
      }
    } catch {
      resolvedTextureUrl = null;
    }
  }

  await exec.execute(
    `INSERT INTO minecraft_owned_cosmetics (
       id, minecraft_uuid, cosmetic_id, cosmetic_name, kind, equipped,
       texture_url, source_payment_id, tebex_transaction_id, status, granted_at, revoked_at, expires_at
     ) VALUES ($1, $2, $3, $4, $5, 0, $6, $7, $8, 'active', $9, NULL, $10)
     ON CONFLICT (minecraft_uuid, cosmetic_id) DO UPDATE SET
       cosmetic_name = EXCLUDED.cosmetic_name,
       kind = EXCLUDED.kind,
       texture_url = COALESCE(EXCLUDED.texture_url, minecraft_owned_cosmetics.texture_url),
       source_payment_id = COALESCE(EXCLUDED.source_payment_id, minecraft_owned_cosmetics.source_payment_id),
       tebex_transaction_id = COALESCE(EXCLUDED.tebex_transaction_id, minecraft_owned_cosmetics.tebex_transaction_id),
       status = 'active',
       revoked_at = NULL,
       expires_at = EXCLUDED.expires_at`,
    [
      `mcos_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
      params.minecraftUuid,
      resolvedId,
      resolvedName,
      resolvedKind,
      resolvedTextureUrl,
      params.paymentRecordId,
      params.tebexTransactionId,
      params.nowIso,
      params.expiresAtIso,
    ],
  );
}

export type BadgeHistoryActionType =
  | 'granted'
  | 'revoked'
  | 'equipped'
  | 'unequipped'
  | 'expired'
  | 'partner_granted'
  | 'partner_revoked'
  | 'tebex_granted'
  | 'tebex_revoked';

export async function recordBadgeOwnershipHistory(
  exec: SqlExecutor,
  input: {
    minecraftUuid: string;
    badgeId: string;
    actionType: BadgeHistoryActionType;
    source?: string | null;
    actorUserId?: string | null;
    actorHandle?: string | null;
    partnerServerId?: string | null;
    reason?: string | null;
    metadata?: Record<string, unknown>;
    nowIso?: string;
  },
): Promise<void> {
  const nowIso = input.nowIso ?? new Date().toISOString();
  await exec.execute(
    `INSERT INTO badge_ownership_history (
       id, minecraft_uuid, badge_id, action_type, source,
       actor_user_id, actor_handle, partner_server_id, reason, metadata_json, created_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      `bhist_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
      normalizeMinecraftUuid(input.minecraftUuid),
      input.badgeId,
      input.actionType,
      input.source ?? null,
      input.actorUserId ?? null,
      input.actorHandle ?? null,
      input.partnerServerId ?? null,
      input.reason ? input.reason.slice(0, 300) : null,
      JSON.stringify(input.metadata ?? {}),
      nowIso,
    ],
  );
}

async function activateOwnedBadgeRow(
  exec: SqlExecutor,
  params: {
    minecraftUuid: string;
    badgeId: string;
    source: EntitlementSource;
    grantedByUserId: string | null;
    expiresAtIso: string | null;
    metadataJson: string;
    nowIso: string;
  },
): Promise<void> {
  const badgeExists = await exec.queryOne<{id: string}>(
    `SELECT id FROM maple_badge_catalog WHERE id = $1`,
    [params.badgeId],
  );
  if (!badgeExists) return;

  await exec.execute(
    `INSERT INTO minecraft_owned_badges (
       id, minecraft_uuid, badge_id, source, status, equipped,
       granted_by_user_id, granted_at, expires_at, revoked_at, revoked_by_user_id, revoked_reason, metadata_json
     ) VALUES ($1, $2, $3, $4, 'active', 0, $5, $6, $7, NULL, NULL, NULL, $8)
     ON CONFLICT (minecraft_uuid, badge_id, source) DO UPDATE SET
       status = 'active',
       equipped = CASE
         WHEN minecraft_owned_badges.status = 'active' AND minecraft_owned_badges.equipped = 1 THEN 1
         ELSE 0
       END,
       expires_at = EXCLUDED.expires_at,
       revoked_at = NULL,
       revoked_by_user_id = NULL,
       revoked_reason = NULL,
       metadata_json = EXCLUDED.metadata_json`,
    [
      `mbdg_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
      params.minecraftUuid,
      params.badgeId,
      params.source,
      params.grantedByUserId,
      params.nowIso,
      params.expiresAtIso,
      params.metadataJson,
    ],
  );

  const parsedMeta = parseJsonRecord(params.metadataJson);
  const actionType: BadgeHistoryActionType =
    params.source === 'partner_plugin'
      ? 'partner_granted'
      : params.source === 'tebex'
        ? 'tebex_granted'
        : 'granted';

  await recordBadgeOwnershipHistory(exec, {
    minecraftUuid: params.minecraftUuid,
    badgeId: params.badgeId,
    actionType,
    source: params.source,
    actorUserId: params.grantedByUserId,
    partnerServerId:
      typeof parsedMeta.partnerServerId === 'string' ? parsedMeta.partnerServerId : null,
    reason: typeof parsedMeta.reason === 'string' ? parsedMeta.reason : null,
    metadata: parsedMeta,
    nowIso: params.nowIso,
  });
}

async function syncCosmeticOwnershipAfterGrantChange(
  exec: SqlExecutor,
  minecraftUuid: string,
  cosmeticKey: string,
  nowIso: string,
): Promise<void> {
  const remaining = await exec.queryOne<{id: string}>(
    `SELECT id FROM minecraft_entitlement_grants
     WHERE minecraft_uuid = $1 AND entitlement_type = 'cosmetic' AND item_key = $2 AND status = 'active'
     LIMIT 1`,
    [minecraftUuid, cosmeticKey],
  );
  if (!remaining) {
    await exec.execute(
      `UPDATE minecraft_owned_cosmetics
       SET status = 'revoked', equipped = 0, revoked_at = COALESCE(revoked_at, $1)
       WHERE minecraft_uuid = $2 AND cosmetic_id = $3 AND status = 'active'`,
      [nowIso, minecraftUuid, cosmeticKey],
    );
  }
}

export async function revokeEntitlementById(
  exec: SqlExecutor,
  params: {
    grantId: string;
    revokedByUserId: string | null;
    reason?: string | null;
    allowPaidRevoke?: boolean;
    nowIso?: string;
  },
): Promise<{ok: true; entitlement: UnifiedEntitlementDto} | {ok: false; status: number; code: string; error: string}> {
  const existing = await exec.queryOne<RawEntitlementRow>(
    `SELECT * FROM minecraft_entitlement_grants WHERE id = $1`,
    [params.grantId.trim()],
  );
  if (!existing) {
    return {ok: false, status: 404, code: 'NOT_FOUND', error: 'Entitlement grant not found.'};
  }

  if (
    !params.allowPaidRevoke &&
    (existing.source === 'tebex' ||
      existing.source === 'shards_purchase' ||
      existing.source === 'gift')
  ) {
    return {
      ok: false,
      status: 409,
      code: 'PAID_ENTITLEMENT_PROTECTED',
      error:
        'Paid Tebex, Shards, or gift entitlements cannot be manually revoked via admin grant revocation; only Tebex refunds or chargebacks can reverse paid purchases.',
    };
  }

  const nowIso = params.nowIso ?? new Date().toISOString();
  const reason = (params.reason ?? '').trim().slice(0, 300) || 'Revoked by administrator';

  await exec.execute(
    `UPDATE minecraft_entitlement_grants
     SET status = 'revoked',
         revoked_at = COALESCE(revoked_at, $1),
         revoked_by_user_id = COALESCE(revoked_by_user_id, $2),
         revoked_reason = COALESCE(revoked_reason, $3),
         updated_at = $1
     WHERE id = $4`,
    [nowIso, params.revokedByUserId, reason, existing.id],
  );

  if (existing.entitlement_type === 'cosmetic') {
    await syncCosmeticOwnershipAfterGrantChange(exec, existing.minecraft_uuid, existing.item_key, nowIso);
  } else if (existing.entitlement_type === 'cosmetic_bundle') {
    const escapedParentId = existing.id.replace(/([!%_])/g, '!$1');
    const childGrants = await exec.queryAll<RawEntitlementRow>(
      `SELECT * FROM minecraft_entitlement_grants
       WHERE id LIKE $1 ESCAPE '!' AND minecraft_uuid = $2 AND entitlement_type = 'cosmetic' AND status = 'active'`,
      [`${escapedParentId}_%`, existing.minecraft_uuid],
    );
    for (const cg of childGrants) {
      if (!cg.id.startsWith(`${existing.id}_`)) continue;
      await exec.execute(
        `UPDATE minecraft_entitlement_grants
         SET status = 'revoked', revoked_at = COALESCE(revoked_at, $1),
             revoked_by_user_id = COALESCE(revoked_by_user_id, $2),
             revoked_reason = COALESCE(revoked_reason, $3), updated_at = $1
         WHERE id = $4`,
        [nowIso, params.revokedByUserId, reason, cg.id],
      );
      await syncCosmeticOwnershipAfterGrantChange(exec, cg.minecraft_uuid, cg.item_key, nowIso);
    }
  } else if (existing.entitlement_type === 'badge') {
    await exec.execute(
      `UPDATE minecraft_owned_badges
       SET status = 'revoked', equipped = 0, revoked_at = COALESCE(revoked_at, $1),
           revoked_by_user_id = COALESCE(revoked_by_user_id, $2),
           revoked_reason = COALESCE(revoked_reason, $3)
       WHERE minecraft_uuid = $4 AND badge_id = $5 AND source = $6`,
      [nowIso, params.revokedByUserId, reason, existing.minecraft_uuid, existing.item_key, existing.source],
    );
    const revokeAction: BadgeHistoryActionType =
      existing.source === 'partner_plugin'
        ? 'partner_revoked'
        : existing.source === 'tebex'
          ? 'tebex_revoked'
          : 'revoked';
    await recordBadgeOwnershipHistory(exec, {
      minecraftUuid: existing.minecraft_uuid,
      badgeId: existing.item_key,
      actionType: revokeAction,
      source: existing.source,
      actorUserId: params.revokedByUserId,
      reason,
      nowIso,
    });
  }

  await recomputeMinecraftAggregateEntitlements(exec, existing.minecraft_uuid, nowIso);

  const updated = await exec.queryOne<RawEntitlementRow>(
    `SELECT * FROM minecraft_entitlement_grants WHERE id = $1`,
    [existing.id],
  );
  return {ok: true, entitlement: mapEntitlementRow(updated!)};
}

/**
 * Revokes ONLY `admin_grant` entitlements matching (uuid, type, itemKey?),
 * leaving legitimate paid `tebex` / `shards_purchase` entitlements completely untouched.
 */
export async function revokeAdminGrantsForMinecraftUuid(
  exec: SqlExecutor,
  params: {
    minecraftUuid: string;
    entitlementType: EntitlementType;
    itemKey?: string | null;
    revokedByUserId: string | null;
    reason?: string | null;
    nowIso?: string;
  },
): Promise<{revokedCount: number; preservedPaidCount: number}> {
  const normUuid = normalizeMinecraftUuid(params.minecraftUuid);
  const nowIso = params.nowIso ?? new Date().toISOString();
  const reason = (params.reason ?? '').trim().slice(0, 300) || 'Admin grant revoked';

  const clauses = [
    `minecraft_uuid = $1`,
    `entitlement_type = $2`,
    `status = 'active'`,
  ];
  const queryParams: SqlParam[] = [normUuid, params.entitlementType];
  if (params.itemKey) {
    queryParams.push(params.itemKey.trim());
    clauses.push(`item_key = $${queryParams.length}`);
  }

  const activeRows = await exec.queryAll<RawEntitlementRow>(
    `SELECT * FROM minecraft_entitlement_grants WHERE ${clauses.join(' AND ')}`,
    queryParams,
  );

  let revokedCount = 0;
  let preservedPaidCount = 0;
  for (const row of activeRows) {
    if (
      row.source === 'tebex' ||
      row.source === 'shards_purchase' ||
      row.source === 'gift'
    ) {
      preservedPaidCount += 1;
      continue;
    }
    const res = await revokeEntitlementById(exec, {
      grantId: row.id,
      revokedByUserId: params.revokedByUserId,
      reason,
      allowPaidRevoke: false,
      nowIso,
    });
    if (res.ok) {
      revokedCount += 1;
    }
  }

  await recomputeMinecraftAggregateEntitlements(exec, normUuid, nowIso);
  return {revokedCount, preservedPaidCount};
}

/**
 * Revokes ONLY `tebex` entitlements tied to a refunded/disputed Tebex transaction,
 * leaving any separate `admin_grant` entitlements intact.
 */
export async function revokeTebexEntitlementsForTransaction(
  exec: SqlExecutor,
  params: {
    minecraftUuid: string;
    tebexTransactionId: string;
    paymentRecordId?: string | null;
    reason: string;
    nowIso?: string;
  },
): Promise<number> {
  const normUuid = normalizeMinecraftUuid(params.minecraftUuid);
  const nowIso = params.nowIso ?? new Date().toISOString();
  const rows = await exec.queryAll<RawEntitlementRow>(
    params.paymentRecordId
      ? `SELECT * FROM minecraft_entitlement_grants
         WHERE minecraft_uuid = $1
           AND source = 'tebex'
           AND status = 'active'
           AND (tebex_transaction_id = $2 OR payment_record_id = $3)`
      : `SELECT * FROM minecraft_entitlement_grants
         WHERE minecraft_uuid = $1
           AND source = 'tebex'
           AND status = 'active'
           AND tebex_transaction_id = $2`,
    params.paymentRecordId
      ? [normUuid, params.tebexTransactionId, params.paymentRecordId]
      : [normUuid, params.tebexTransactionId],
  );

  let count = 0;
  for (const r of rows) {
    const res = await revokeEntitlementById(exec, {
      grantId: r.id,
      revokedByUserId: null,
      reason: params.reason,
      allowPaidRevoke: true,
      nowIso,
    });
    if (res.ok) count += 1;
  }
  await recomputeMinecraftAggregateEntitlements(exec, normUuid, nowIso);
  return count;
}

export async function restoreTebexEntitlementsForTransaction(
  exec: SqlExecutor,
  params: {
    minecraftUuid: string;
    tebexTransactionId: string;
    paymentRecordId?: string | null;
    nowIso?: string;
  },
): Promise<number> {
  const normUuid = normalizeMinecraftUuid(params.minecraftUuid);
  const nowIso = params.nowIso ?? new Date().toISOString();
  const rows = await exec.queryAll<RawEntitlementRow>(
    params.paymentRecordId
      ? `SELECT * FROM minecraft_entitlement_grants
         WHERE minecraft_uuid = $1
           AND source = 'tebex'
           AND status = 'revoked'
           AND (tebex_transaction_id = $2 OR payment_record_id = $3)`
      : `SELECT * FROM minecraft_entitlement_grants
         WHERE minecraft_uuid = $1
           AND source = 'tebex'
           AND status = 'revoked'
           AND tebex_transaction_id = $2`,
    params.paymentRecordId
      ? [normUuid, params.tebexTransactionId, params.paymentRecordId]
      : [normUuid, params.tebexTransactionId],
  );

  let count = 0;
  for (const r of rows) {
    await exec.execute(
      `UPDATE minecraft_entitlement_grants
       SET status = 'active', revoked_at = NULL, revoked_by_user_id = NULL, revoked_reason = NULL, updated_at = $1
       WHERE id = $2`,
      [nowIso, r.id],
    );
    if (r.entitlement_type === 'cosmetic') {
      await activateOwnedCosmeticRow(exec, {
        minecraftUuid: normUuid,
        cosmeticKey: r.item_key,
        paymentRecordId: r.payment_record_id,
        tebexTransactionId: r.tebex_transaction_id,
        expiresAtIso: r.expires_at,
        nowIso,
      });
    } else if (r.entitlement_type === 'badge') {
      await activateOwnedBadgeRow(exec, {
        minecraftUuid: normUuid,
        badgeId: r.item_key,
        source: 'tebex',
        grantedByUserId: null,
        expiresAtIso: r.expires_at,
        metadataJson: r.metadata_json ?? '{}',
        nowIso,
      });
    }
    count += 1;
  }

  await recomputeMinecraftAggregateEntitlements(exec, normUuid, nowIso);
  return count;
}

export async function getPlayerEntitlementSummary(
  db: MapleDatabase,
  minecraftUuid: string,
): Promise<PlayerEntitlementSummaryDto | null> {
  const normUuid = normalizeMinecraftUuid(minecraftUuid);
  if (!/^[0-9a-f]{32}$/.test(normUuid)) return null;

  const [grantRows, ownedCosmeticRows, ownedBadgeRows, aggregate] = await Promise.all([
    db.queryAll<RawEntitlementRow>(
      `SELECT * FROM minecraft_entitlement_grants
       WHERE minecraft_uuid = $1
       ORDER BY granted_at DESC`,
      [normUuid],
    ),
    db.queryAll<{cosmetic_id: string}>(
      `SELECT cosmetic_id FROM minecraft_owned_cosmetics WHERE minecraft_uuid = $1 AND status = 'active'`,
      [normUuid],
    ),
    db.queryAll<{badge_id: string; expires_at: string | null}>(
      `SELECT badge_id, expires_at FROM minecraft_owned_badges WHERE minecraft_uuid = $1 AND status = 'active'`,
      [normUuid],
    ),
    recomputeMinecraftAggregateEntitlements(db, normUuid),
  ]);

  const mappedGrants = grantRows.map(mapEntitlementRow);
  const activeGrants = mappedGrants.filter((g) => g.status === 'active');
  const maplePlusSources = Array.from(
    new Set(activeGrants.filter((g) => g.entitlementType === 'maple_plus').map((g) => g.source)),
  );
  if (aggregate.maplePlusActive && maplePlusSources.length === 0) {
    maplePlusSources.push('tebex');
  }

  const nowMs = Date.now();
  const ownedBadgeIds = Array.from(
    new Set(
      ownedBadgeRows
        .filter((b) => !b.expires_at || Date.parse(b.expires_at) > nowMs)
        .map((b) => b.badge_id),
    ),
  );

  return {
    minecraftUuid: normUuid,
    maplePlus: {
      active: aggregate.maplePlusActive,
      tier: aggregate.maplePlusActive ? 'maple_plus' : 'free',
      planId: aggregate.maplePlusPlanId,
      expiresAtIso: aggregate.maplePlusExpiresAtIso,
      sources: maplePlusSources,
      benefits: aggregate.maplePlusActive ? [...MAPLE_PLUS_BENEFITS] : [],
    },
    betaAccess: aggregate.betaAccess,
    creatorPartner: activeGrants.some((g) => g.entitlementType === 'creator_perk'),
    serverPartner: activeGrants.some((g) => g.entitlementType === 'partner_perk'),
    ownedCosmeticIds: Array.from(new Set(ownedCosmeticRows.map((c) => c.cosmetic_id))),
    ownedBadgeIds,
    entitlements: mappedGrants,
  };
}

const COSMETIC_BUNDLES_CACHE_TTL_MS = 30_000;
const cosmeticBundlesCacheByDb = new WeakMap<
  object,
  {expiresAt: number; items: CosmeticBundleDto[]}
>();

export function invalidateCosmeticBundlesCache(db?: object): void {
  if (db) cosmeticBundlesCacheByDb.delete(db);
}

export async function listCosmeticBundles(
  db: MapleDatabase,
  options: {includeInactive?: boolean} = {},
): Promise<CosmeticBundleDto[]> {
  if (!options.includeInactive) {
    const cached = cosmeticBundlesCacheByDb.get(db);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.items;
    }
  }
  const [allBundles, items] = await Promise.all([
    db.queryAll<{
      id: string;
      name: string;
      description: string;
      tebex_package_id: string | null;
      price_shards: number;
      price_usd_cents: number | null;
      is_active: number | boolean;
      created_at: string;
      updated_at: string;
    }>(`SELECT * FROM cosmetic_bundles ORDER BY created_at DESC`),
    db.queryAll<{bundle_id: string; cosmetic_id: string}>(
      `SELECT bundle_id, cosmetic_id FROM cosmetic_bundle_items`,
    ),
  ]);
  const bundles = options.includeInactive
    ? allBundles
    : allBundles.filter((b) => toBool(b.is_active));

  const itemMap = new Map<string, string[]>();
  for (const it of items) {
    const arr = itemMap.get(it.bundle_id) ?? [];
    arr.push(it.cosmetic_id);
    itemMap.set(it.bundle_id, arr);
  }

  const mapped = bundles.map((b) => ({
    id: b.id,
    name: b.name,
    description: b.description,
    tebexPackageId: b.tebex_package_id ?? null,
    priceShards: Number(b.price_shards ?? 0),
    priceUsdCents:
      b.price_usd_cents === null || b.price_usd_cents === undefined
        ? null
        : Number(b.price_usd_cents),
    isActive: toBool(b.is_active),
    cosmeticIds: itemMap.get(b.id) ?? [],
    createdAtIso: b.created_at,
    updatedAtIso: b.updated_at,
  }));
  if (!options.includeInactive) {
    cosmeticBundlesCacheByDb.set(db, {
      expiresAt: Date.now() + COSMETIC_BUNDLES_CACHE_TTL_MS,
      items: mapped,
    });
  }
  return mapped;
}

export async function getCosmeticBundleById(
  db: MapleDatabase,
  bundleId: string,
): Promise<CosmeticBundleDto | null> {
  const all = await listCosmeticBundles(db, {includeInactive: true});
  return all.find((b) => b.id === bundleId.trim()) ?? null;
}

export async function upsertCosmeticBundle(
  db: MapleDatabase,
  input: {
    id?: string;
    name: string;
    description?: string;
    tebexPackageId?: string | null;
    priceShards?: number;
    priceUsdCents?: number | null;
    cosmeticIds: string[];
    isActive?: boolean;
  },
): Promise<{ok: true; bundle: CosmeticBundleDto} | {ok: false; status: number; error: string}> {
  const name = input.name.trim().slice(0, 80);
  if (name.length < 2) {
    return {ok: false, status: 400, error: 'Bundle name must be at least 2 characters.'};
  }
  const cosmeticIds = Array.from(
    new Set(input.cosmeticIds.map((c) => c.trim()).filter((c) => c.length > 0)),
  );
  if (cosmeticIds.length === 0) {
    return {ok: false, status: 400, error: 'Include at least 1 cosmeticId in the bundle.'};
  }

  const id = input.id?.trim() || `bnd_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const nowIso = new Date().toISOString();
  const priceShards = Math.max(0, Math.round(Number(input.priceShards ?? 0)));
  const priceUsdCents =
    input.priceUsdCents === null || input.priceUsdCents === undefined
      ? null
      : Math.max(0, Math.round(Number(input.priceUsdCents)));

  await db.transaction(async (tx) => {
    await tx.execute(
      `INSERT INTO cosmetic_bundles (
         id, name, description, tebex_package_id, price_shards, price_usd_cents,
         is_active, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         description = EXCLUDED.description,
         tebex_package_id = EXCLUDED.tebex_package_id,
         price_shards = EXCLUDED.price_shards,
         price_usd_cents = EXCLUDED.price_usd_cents,
         is_active = EXCLUDED.is_active,
         updated_at = EXCLUDED.updated_at`,
      [
        id,
        name,
        (input.description ?? '').trim().slice(0, 400),
        input.tebexPackageId?.trim() || null,
        priceShards,
        priceUsdCents,
        input.isActive !== false ? 1 : 0,
        nowIso,
      ],
    );
    await tx.execute(`DELETE FROM cosmetic_bundle_items WHERE bundle_id = $1`, [id]);
    for (const cid of cosmeticIds) {
      await tx.execute(
        `INSERT INTO cosmetic_bundle_items (bundle_id, cosmetic_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [id, cid],
      );
    }
  });

  invalidateCosmeticBundlesCache(db);
  const saved = await getCosmeticBundleById(db, id);
  return {ok: true, bundle: saved!};
}

export async function listLauncherAnnouncements(
  db: MapleDatabase,
  options: {includeInactive?: boolean} = {},
): Promise<LauncherAnnouncementDto[]> {
  const rows = await db.queryAll<{
    id: string;
    title: string;
    body: string;
    severity: 'info' | 'warning' | 'maintenance' | 'release';
    cta_label: string | null;
    cta_url: string | null;
    min_version: string | null;
    is_active: number | boolean;
    starts_at: string | null;
    ends_at: string | null;
    created_at: string;
    updated_at: string;
  }>(`SELECT * FROM launcher_announcements ORDER BY created_at DESC`);

  const nowMs = Date.now();
  return rows
    .filter((r) => {
      if (options.includeInactive) return true;
      if (!toBool(r.is_active)) return false;
      if (r.starts_at && Date.parse(r.starts_at) > nowMs) return false;
      if (r.ends_at && Date.parse(r.ends_at) <= nowMs) return false;
      return true;
    })
    .map((r) => ({
      id: r.id,
      title: r.title,
      body: r.body,
      severity: r.severity,
      ctaLabel: r.cta_label ?? null,
      ctaUrl: r.cta_url ?? null,
      minVersion: r.min_version ?? null,
      isActive: toBool(r.is_active),
      startsAtIso: r.starts_at ?? null,
      endsAtIso: r.ends_at ?? null,
      createdAtIso: r.created_at,
      updatedAtIso: r.updated_at,
    }));
}

export async function upsertLauncherAnnouncement(
  db: MapleDatabase,
  input: {
    id?: string;
    title: string;
    body: string;
    severity?: 'info' | 'warning' | 'maintenance' | 'release';
    ctaLabel?: string | null;
    ctaUrl?: string | null;
    minVersion?: string | null;
    isActive?: boolean;
    startsAtIso?: string | null;
    endsAtIso?: string | null;
  },
): Promise<{ok: true; announcement: LauncherAnnouncementDto} | {ok: false; status: number; error: string}> {
  const title = input.title.trim().slice(0, 120);
  const body = input.body.trim().slice(0, 1000);
  if (title.length < 2 || body.length < 2) {
    return {ok: false, status: 400, error: 'Announcement title and body are required.'};
  }
  let safeCtaUrl: string | null = null;
  if (input.ctaUrl && input.ctaUrl.trim()) {
    const rawUrl = input.ctaUrl.trim();
    try {
      const parsed = new URL(rawUrl, 'https://mapleclient.net');
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        safeCtaUrl = rawUrl.slice(0, 400);
      }
    } catch {
      return {ok: false, status: 400, error: 'Invalid CTA URL.'};
    }
  }
  const severity =
    input.severity === 'warning' || input.severity === 'maintenance' || input.severity === 'release'
      ? input.severity
      : 'info';
  const id = input.id?.trim() || `ann_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
  const nowIso = new Date().toISOString();

  await db.execute(
    `INSERT INTO launcher_announcements (
       id, title, body, severity, cta_label, cta_url, min_version,
       is_active, starts_at, ends_at, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $11)
     ON CONFLICT (id) DO UPDATE SET
       title = EXCLUDED.title,
       body = EXCLUDED.body,
       severity = EXCLUDED.severity,
       cta_label = EXCLUDED.cta_label,
       cta_url = EXCLUDED.cta_url,
       min_version = EXCLUDED.min_version,
       is_active = EXCLUDED.is_active,
       starts_at = EXCLUDED.starts_at,
       ends_at = EXCLUDED.ends_at,
       updated_at = EXCLUDED.updated_at`,
    [
      id,
      title,
      body,
      severity,
      input.ctaLabel?.trim().slice(0, 60) || null,
      safeCtaUrl,
      input.minVersion?.trim().slice(0, 32) || null,
      input.isActive !== false ? 1 : 0,
      input.startsAtIso ?? null,
      input.endsAtIso ?? null,
      nowIso,
    ],
  );

  const all = await listLauncherAnnouncements(db, {includeInactive: true});
  const saved = all.find((a) => a.id === id)!;
  return {ok: true, announcement: saved};
}

export {MAPLE_PLUS_PLAN_CONFIG};
