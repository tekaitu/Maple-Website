import crypto from 'node:crypto';
import type {MapleDatabase} from '../db/client.ts';
import type {AccountView} from './accountRepo.ts';
import {ensureMinecraftEntitlementRow} from './accountRepo.ts';
import {grantEntitlement, revokeEntitlementById} from './entitlementsRepo.ts';
import {normalizeMinecraftUuid} from './minecraftOAuth.ts';
import {invalidateStoreCosmeticCache, recordCosmeticChangeHistory} from './cosmeticsRepo.ts';
import {claimFreeCosmeticFromCampaign} from './cosmeticCampaignsRepo.ts';
import {
  ADMIN_ONLY_BULK_COSMETIC_ACTIONS,
  canNonPricingAdminPublishCosmetic,
  getPermissionErrorMessage,
  hasPanelPermission,
  type PanelActor,
} from './panelRbac.ts';
import {
  CLAIM_REJECTION_LABELS,
  evaluateDirectClaimEligibility,
  parseIsoDateOrNull,
  type CampaignVisibility,
  type ClaimRejectionReason,
  type CosmeticManagementFields,
} from '../../shared/cosmeticManagement.ts';
import type {StoreCosmeticDto} from '../../shared/bbmodel.ts';

const PAID_SOURCES = new Set(['tebex', 'shards_purchase', 'gift']);

function toBool(v: unknown): boolean {
  return v === true || v === 1 || v === '1';
}

function parseJsonStringArray(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return Array.from(new Set(raw.map((x) => String(x ?? '').trim()).filter(Boolean)));
  }
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return Array.from(new Set(parsed.map((x) => String(x ?? '').trim()).filter(Boolean)));
  } catch {
    return [];
  }
}

function isMissingColumnOrTable(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /no such table|does not exist|no such column/i.test(msg);
}

interface DirectClaimCosmeticRow extends Record<string, unknown> {
  id: string;
  slug: string;
  name: string;
  category: string;
  is_published: number | boolean;
  is_archived?: number | boolean;
  is_free?: number | boolean;
  price_currency?: string | null;
  price_shards?: number;
  price_usd_cents?: number | null;
  tebex_package_id?: string | null;
  manually_disabled?: number | boolean;
  store_listed?: number | boolean;
  public_claim_enabled?: number | boolean;
  claim_visibility?: string | null;
  claim_allowed_roles_json?: string | null;
  claim_allowed_uuids_json?: string | null;
  claim_require_verified_mc?: number | boolean;
  claim_require_maple_plus?: number | boolean;
  auto_grant_on_eligible?: number | boolean;
  max_total_claims?: number | null;
  claims_count?: number;
  claim_starts_at?: string | null;
  claim_ends_at?: string | null;
  ownership_duration_type?: string | null;
  ownership_duration_days?: number | null;
  primary_texture_url?: string | null;
}

function mapDirectEligibilityCosmetic(row: DirectClaimCosmeticRow) {
  const isFree =
    toBool(row.is_free) ||
    row.price_currency === 'FREE' ||
    (Number(row.price_shards ?? 0) <= 0 &&
      (row.price_usd_cents === null || row.price_usd_cents === undefined || Number(row.price_usd_cents) <= 0) &&
      (!row.tebex_package_id || !String(row.tebex_package_id).trim()));
  const publicClaimEnabled =
    row.public_claim_enabled !== undefined && row.public_claim_enabled !== null
      ? toBool(row.public_claim_enabled)
      : isFree;
  return {
    isFree,
    publicClaimEnabled,
    isPublished: toBool(row.is_published),
    isArchived: toBool(row.is_archived),
    manuallyDisabled: toBool(row.manually_disabled),
    storeListed: row.store_listed === undefined || row.store_listed === null ? true : toBool(row.store_listed),
    maxTotalClaims:
      row.max_total_claims === null || row.max_total_claims === undefined
        ? null
        : Number(row.max_total_claims),
    claimsCount: Number(row.claims_count ?? 0),
    claimStartsAtIso: row.claim_starts_at ?? null,
    claimEndsAtIso: row.claim_ends_at ?? null,
    claimVisibility: (row.claim_visibility === 'targeted' ? 'targeted' : 'public') as CampaignVisibility,
    claimAllowedRoles: parseJsonStringArray(row.claim_allowed_roles_json).map((r) => r.toLowerCase()),
    claimAllowedUuids: parseJsonStringArray(row.claim_allowed_uuids_json).map((u) => normalizeMinecraftUuid(u)),
    claimRequireVerifiedMc:
      row.claim_require_verified_mc === undefined || row.claim_require_verified_mc === null
        ? true
        : toBool(row.claim_require_verified_mc),
    claimRequireMaplePlus: toBool(row.claim_require_maple_plus),
  };
}

/**
 * Claims a free cosmetic using EITHER an active claim campaign OR direct cosmetic-level free claim rules.
 * Completely independent of store listing (`store_listed`), pricing, checkout, or Tebex configuration.
 */
export async function claimFreeCosmetic(
  db: MapleDatabase,
  targetCosmeticOrId: string,
  account: AccountView | null,
  options: {campaignId?: string | null} = {},
): Promise<
  | {
      ok: true;
      cosmeticId: string;
      cosmeticName: string;
      campaignId: string | null;
      source: 'campaign' | 'direct_free';
      entitlementGrantId: string;
      remainingClaims: number | null;
      message: string;
    }
  | {
      ok: false;
      status: number;
      reason: ClaimRejectionReason;
      error: string;
    }
> {
  const key = targetCosmeticOrId.trim();
  if (!key) {
    return {
      ok: false,
      status: 404,
      reason: 'cosmetic_unavailable',
      error: CLAIM_REJECTION_LABELS.cosmetic_unavailable,
    };
  }

  const cosmeticRow = await db.queryOne<DirectClaimCosmeticRow>(
    `SELECT * FROM store_cosmetic_catalog WHERE id = $1 OR slug = $1 LIMIT 1`,
    [key],
  );
  if (!cosmeticRow) {
    return {
      ok: false,
      status: 404,
      reason: 'cosmetic_unavailable',
      error: CLAIM_REJECTION_LABELS.cosmetic_unavailable,
    };
  }

  // If caller specified a campaign or an active non-draft campaign exists, run campaign flow first.
  let hasActiveCampaign = false;
  if (options.campaignId?.trim()) {
    hasActiveCampaign = true;
  } else {
    try {
      const camp = await db.queryOne<{id: string}>(
        `SELECT id FROM cosmetic_claim_campaigns
         WHERE cosmetic_id = $1 AND status = 'active' AND emergency_paused = 0
         ORDER BY updated_at DESC LIMIT 1`,
        [cosmeticRow.id],
      );
      hasActiveCampaign = Boolean(camp?.id);
    } catch (err) {
      if (!isMissingColumnOrTable(err)) throw err;
    }
  }

  if (hasActiveCampaign) {
    const campResult = await claimFreeCosmeticFromCampaign(db, cosmeticRow.id, account, {
      campaignId: options.campaignId ?? null,
    });
    if (campResult.ok) {
      return {
        ok: true,
        cosmeticId: campResult.cosmeticId,
        cosmeticName: cosmeticRow.name,
        campaignId: campResult.campaignId,
        source: 'campaign',
        entitlementGrantId: campResult.entitlementGrantId,
        remainingClaims: campResult.remainingClaims,
        message: `${cosmeticRow.name} claimed permanently for free!`,
      };
    }
    // If campaign specifically failed because none matched, fall through to direct free claim.
    if (options.campaignId?.trim() || campResult.reason !== 'campaign_not_found') {
      return campResult;
    }
  }

  // Direct cosmetic-level free claim (works even with NO campaign and NO store_listed).
  const mcUuid = account?.linkedMinecraft?.minecraftUuid
    ? normalizeMinecraftUuid(account.linkedMinecraft.minecraftUuid)
    : null;
  const mcVerified = Boolean(account?.linkedMinecraft?.ownershipVerifiedViaMicrosoft && mcUuid);
  const lockClause = db.dialect === 'postgres' ? ' FOR UPDATE' : '';

  const logOutcome = async (
    outcome: 'rejected',
    reason: ClaimRejectionReason,
  ): Promise<void> => {
    try {
      await db.execute(
        `INSERT INTO cosmetic_claim_logs (
           id, campaign_id, cosmetic_id, user_id, minecraft_uuid,
           outcome, rejection_reason, entitlement_grant_id, created_at
         ) VALUES ($1, NULL, $2, $3, $4, $5, $6, NULL, $7)`,
        [
          `clm_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`,
          cosmeticRow.id,
          account?.id ?? null,
          mcUuid,
          outcome,
          reason,
          new Date().toISOString(),
        ],
      );
    } catch (err) {
      if (!isMissingColumnOrTable(err)) {
        console.warn('[Maple Cosmetics] Failed to log direct free claim rejection:', err);
      }
    }
  };

  const txResult = await db.transaction(async (tx) => {
    const lockedCosmetic = await tx.queryOne<DirectClaimCosmeticRow>(
      `SELECT * FROM store_cosmetic_catalog WHERE id = $1${lockClause}`,
      [cosmeticRow.id],
    );
    if (!lockedCosmetic) {
      return {
        ok: false as const,
        status: 404,
        reason: 'cosmetic_unavailable' as ClaimRejectionReason,
      };
    }

    let alreadyOwned = false;
    if (mcUuid) {
      const owned = await tx.queryOne<{id: string}>(
        `SELECT id FROM minecraft_owned_cosmetics
         WHERE minecraft_uuid = $1 AND (cosmetic_id = $2 OR cosmetic_id = $3) AND status = 'active'
         LIMIT 1`,
        [mcUuid, lockedCosmetic.id, lockedCosmetic.slug],
      );
      alreadyOwned = Boolean(owned?.id);
    }

    const mapped = mapDirectEligibilityCosmetic(lockedCosmetic);
    const elig = evaluateDirectClaimEligibility(mapped, {
      authenticated: Boolean(account),
      role: account?.role ?? null,
      minecraftVerified: mcVerified,
      minecraftUuid: mcUuid,
      maplePlusActive: Boolean(account?.maplePlusActive),
      alreadyOwned,
    });

    if (!elig.eligible) {
      const status =
        elig.reason === 'not_authenticated'
          ? 401
          : elig.reason === 'minecraft_unverified' ||
              elig.reason === 'role_required' ||
              elig.reason === 'maple_plus_required' ||
              elig.reason === 'targeted_ineligible'
            ? 403
            : 409;
      return {ok: false as const, status, reason: elig.reason};
    }

    const nowIso = new Date().toISOString();

    // Atomic conditional slot reservation prevents races on limited free cosmetics.
    const reserve = await tx.execute(
      `UPDATE store_cosmetic_catalog
       SET claims_count = COALESCE(claims_count, 0) + 1,
           updated_at = $2
       WHERE id = $1
         AND (manually_disabled IS NULL OR manually_disabled = 0)
         AND (is_archived IS NULL OR is_archived = 0)
         AND (max_total_claims IS NULL OR COALESCE(claims_count, 0) < max_total_claims)`,
      [lockedCosmetic.id, nowIso],
    );
    if (reserve.rowCount === 0) {
      return {
        ok: false as const,
        status: 409,
        reason: 'capacity_reached' as ClaimRejectionReason,
      };
    }

    const claimerAccount = account!;
    const verifiedUuid = mcUuid!;
    await ensureMinecraftEntitlementRow(tx, {
      minecraftUuid: verifiedUuid,
      username: claimerAccount.linkedMinecraft?.currentUsername,
      skinUrl: claimerAccount.linkedMinecraft?.skinPreviewUrl,
      skinVariant: claimerAccount.linkedMinecraft?.skinVariant,
    });

    const isTimeLimited =
      lockedCosmetic.ownership_duration_type === 'time_limited' &&
      Number(lockedCosmetic.ownership_duration_days ?? 0) > 0;
    const expiresAtIso = isTimeLimited
      ? new Date(Date.now() + Number(lockedCosmetic.ownership_duration_days) * 86_400_000).toISOString()
      : null;

    const grantId = `ent_free_${lockedCosmetic.id}_${verifiedUuid}`;
    const grant = await grantEntitlement(tx, {
      id: grantId,
      minecraftUuid: verifiedUuid,
      entitlementType: 'cosmetic',
      itemKey: lockedCosmetic.id,
      source: 'free_campaign_claim',
      grantedByUserId: claimerAccount.id,
      expiresAtIso,
      metadata: {
        directFreeClaim: true,
        permanent: !isTimeLimited,
      },
      nowIso,
    });

    try {
      await tx.execute(
        `INSERT INTO cosmetic_claim_logs (
           id, campaign_id, cosmetic_id, user_id, minecraft_uuid,
           outcome, rejection_reason, entitlement_grant_id, created_at
         ) VALUES ($1, NULL, $2, $3, $4, 'claimed', NULL, $5, $6)`,
        [
          `clm_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`,
          lockedCosmetic.id,
          claimerAccount.id,
          verifiedUuid,
          grant.id,
          nowIso,
        ],
      );
    } catch (err) {
      if (!isMissingColumnOrTable(err)) throw err;
    }

    const updatedMax = mapped.maxTotalClaims;
    const updatedClaimed = mapped.claimsCount + 1;

    return {
      ok: true as const,
      cosmeticId: lockedCosmetic.id,
      cosmeticName: lockedCosmetic.name,
      campaignId: null,
      source: 'direct_free' as const,
      entitlementGrantId: grant.id,
      remainingClaims: updatedMax === null ? null : Math.max(0, updatedMax - updatedClaimed),
      message: `${lockedCosmetic.name} claimed for free!`,
    };
  });

  if (!txResult.ok) {
    await logOutcome('rejected', txResult.reason);
    return {
      ok: false,
      status: txResult.status,
      reason: txResult.reason,
      error: CLAIM_REJECTION_LABELS[txResult.reason],
    };
  }

  invalidateStoreCosmeticCache(db);
  return txResult;
}

/**
 * Grants any cosmetics marked `auto_grant_on_eligible = 1` that the authenticated player is eligible for
 * and does not yet own. Runs safely and idempotently during launcher/account sync.
 */
export async function syncAutoGrantedCosmeticsForPlayer(
  db: MapleDatabase,
  account: AccountView,
): Promise<string[]> {
  const mcUuid = account.linkedMinecraft?.minecraftUuid
    ? normalizeMinecraftUuid(account.linkedMinecraft.minecraftUuid)
    : null;
  if (!mcUuid || !account.linkedMinecraft?.ownershipVerifiedViaMicrosoft) {
    return [];
  }

  let rows: DirectClaimCosmeticRow[] = [];
  try {
    rows = await db.queryAll<DirectClaimCosmeticRow>(
      `SELECT * FROM store_cosmetic_catalog
       WHERE auto_grant_on_eligible = 1
         AND (is_archived IS NULL OR is_archived = 0)
         AND (manually_disabled IS NULL OR manually_disabled = 0)`,
    );
  } catch (err) {
    if (isMissingColumnOrTable(err)) return [];
    throw err;
  }

  if (rows.length === 0) return [];

  const ownedRows = await db.queryAll<{cosmetic_id: string}>(
    `SELECT cosmetic_id FROM minecraft_owned_cosmetics WHERE minecraft_uuid = $1 AND status = 'active'`,
    [mcUuid],
  );
  const ownedSet = new Set(ownedRows.map((r) => r.cosmetic_id));
  const grantedIds: string[] = [];

  for (const row of rows) {
    if (ownedSet.has(row.id) || ownedSet.has(row.slug)) continue;
    const mapped = mapDirectEligibilityCosmetic(row);
    const elig = evaluateDirectClaimEligibility(
      {...mapped, publicClaimEnabled: true},
      {
        authenticated: true,
        role: account.role ?? null,
        minecraftVerified: true,
        minecraftUuid: mcUuid,
        maplePlusActive: Boolean(account.maplePlusActive),
        alreadyOwned: false,
      },
    );
    if (!elig.eligible) continue;

    const nowIso = new Date().toISOString();
    try {
      await db.transaction(async (tx) => {
        const reserve = await tx.execute(
          `UPDATE store_cosmetic_catalog
           SET claims_count = COALESCE(claims_count, 0) + 1, updated_at = $2
           WHERE id = $1
             AND (max_total_claims IS NULL OR COALESCE(claims_count, 0) < max_total_claims)`,
          [row.id, nowIso],
        );
        if (reserve.rowCount === 0) return;

        await ensureMinecraftEntitlementRow(tx, {
          minecraftUuid: mcUuid,
          username: account.linkedMinecraft?.currentUsername,
          skinUrl: account.linkedMinecraft?.skinPreviewUrl,
          skinVariant: account.linkedMinecraft?.skinVariant,
        });
        const isTimeLimited =
          row.ownership_duration_type === 'time_limited' && Number(row.ownership_duration_days ?? 0) > 0;
        const expiresAtIso = isTimeLimited
          ? new Date(Date.now() + Number(row.ownership_duration_days) * 86_400_000).toISOString()
          : null;
        await grantEntitlement(tx, {
          id: `ent_auto_${row.id}_${mcUuid}`,
          minecraftUuid: mcUuid,
          entitlementType: 'cosmetic',
          itemKey: row.id,
          source: 'free_campaign_claim',
          grantedByUserId: account.id,
          expiresAtIso,
          metadata: {autoGranted: true},
          nowIso,
        });
        grantedIds.push(row.id);
      });
    } catch (err) {
      console.warn(`[Maple Cosmetics] Auto-grant failed for "${row.id}":`, err);
    }
  }

  return grantedIds;
}

/**
 * One-click admin action: sets a cosmetic to free, publicly claimable, unlimited, with all restrictions cleared.
 */
export async function makeCosmeticFreeForEveryone(
  db: MapleDatabase,
  actor: PanelActor,
  idOrSlug: string,
): Promise<{ok: true; cosmeticId: string; name: string} | {ok: false; status: number; error: string}> {
  if (!hasPanelPermission(actor.role, 'cosmetics.pricing.manage')) {
    return {ok: false, status: 403, error: getPermissionErrorMessage('cosmetics.pricing.manage')};
  }
  const row = await db.queryOne<{id: string; name: string}>(
    `SELECT id, name FROM store_cosmetic_catalog WHERE id = $1 OR slug = $1 LIMIT 1`,
    [idOrSlug.trim()],
  );
  if (!row) {
    return {ok: false, status: 404, error: 'Cosmetic not found.'};
  }
  const nowIso = new Date().toISOString();
  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE store_cosmetic_catalog
       SET is_free = 1,
           price_currency = 'FREE',
           price_shards = 0,
           price_usd_cents = NULL,
           public_claim_enabled = 1,
           claim_visibility = 'public',
           claim_allowed_roles_json = '[]',
           claim_allowed_uuids_json = '[]',
           claim_require_maple_plus = 0,
           max_total_claims = NULL,
           claim_starts_at = NULL,
           claim_ends_at = NULL,
           manually_disabled = 0,
           is_archived = 0,
           archived_at = NULL,
           availability_mode = 'unlimited',
           ownership_duration_type = 'permanent',
           ownership_duration_days = NULL,
           updated_at = $2
       WHERE id = $1`,
      [row.id, nowIso],
    );
    await recordCosmeticChangeHistory(tx, {
      cosmeticId: row.id,
      actorUserId: actor.userId,
      actorHandle: actor.handle,
      actionType: 'make_free_public',
      summary: `Made "${row.name}" free and publicly claimable for everyone (restrictions removed).`,
      changes: [
        {field: 'isFree', before: null, after: true},
        {field: 'publicClaimEnabled', before: null, after: true},
        {field: 'claimVisibility', before: null, after: 'public'},
        {field: 'maxTotalClaims', before: null, after: null},
      ],
      nowIso,
    });
    await tx.execute(
      `INSERT INTO admin_audit_logs (
         id, actor_user_id, actor_handle, target_user_id, target_handle,
         action_type, previous_balance, amount_removed, new_balance, reason, created_at
       ) VALUES ($1, $2, $3, $4, $5, 'cosmetic_make_free_public', 0, 0, 0, $6, $7)`,
      [
        `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
        actor.userId,
        actor.handle,
        row.id,
        row.name,
        'One-click make free and unlimited for everyone',
        nowIso,
      ],
    );
  });
  invalidateStoreCosmeticCache(db);
  return {ok: true, cosmeticId: row.id, name: row.name};
}

export async function bulkUpdateStoreCosmetics(
  db: MapleDatabase,
  actor: PanelActor,
  input: {
    ids: string[];
    action:
      | 'publish'
      | 'unpublish'
      | 'archive'
      | 'restore'
      | 'disable'
      | 'enable'
      | 'list_in_store'
      | 'unlist_from_store'
      | 'make_free_public'
      | 'enable_public_claim'
      | 'disable_public_claim';
    management?: Partial<CosmeticManagementFields>;
  },
): Promise<{ok: true; updatedCount: number; updatedIds: string[]} | {ok: false; status: number; error: string}> {
  if (!hasPanelPermission(actor.role, 'cosmetics.manage')) {
    return {ok: false, status: 403, error: getPermissionErrorMessage('cosmetics.manage')};
  }
  const canManagePricing = hasPanelPermission(actor.role, 'cosmetics.pricing.manage');
  if (ADMIN_ONLY_BULK_COSMETIC_ACTIONS.has(input.action) && !canManagePricing) {
    return {ok: false, status: 403, error: getPermissionErrorMessage('cosmetics.pricing.manage')};
  }
  const uniqueIds = Array.from(new Set(input.ids.map((i) => String(i ?? '').trim()).filter(Boolean))).slice(0, 100);
  if (uniqueIds.length === 0) {
    return {ok: false, status: 400, error: 'Select at least one cosmetic.'};
  }
  // Atomically validate the persisted state of every target cosmetic before a non-pricing-admin may bulk publish.
  if (input.action === 'publish' && !canManagePricing) {
    for (const id of uniqueIds) {
      const row = await db.queryOne<{
        id: string;
        price_shards: number | string | null;
        price_usd_cents: number | string | null;
        tebex_package_id: string | null;
        is_free: number | boolean | null;
        public_claim_enabled: number | boolean | null;
        auto_grant_on_eligible: number | boolean | null;
        store_listed: number | boolean | null;
        purchase_enabled: number | boolean | null;
        manually_disabled: number | boolean | null;
      }>(
        `SELECT id, price_shards, price_usd_cents, tebex_package_id, is_free,
                public_claim_enabled, auto_grant_on_eligible, store_listed,
                purchase_enabled, manually_disabled
         FROM store_cosmetic_catalog
         WHERE id = $1
         LIMIT 1`,
        [id],
      );
      if (!row) continue;
      const check = canNonPricingAdminPublishCosmetic({
        priceShards: Number(row.price_shards ?? 0),
        priceUsdCents: row.price_usd_cents == null ? null : Number(row.price_usd_cents),
        tebexPackageId: row.tebex_package_id ?? null,
        isFree: toBool(row.is_free),
        publicClaimEnabled: toBool(row.public_claim_enabled),
        autoGrantOnEligible: toBool(row.auto_grant_on_eligible),
        storeListed: toBool(row.store_listed),
        purchaseEnabled: toBool(row.purchase_enabled),
        manuallyDisabled: toBool(row.manually_disabled),
      });
      if (!check.ok) {
        return {ok: false, status: 403, error: check.error};
      }
    }
  }
  const nowIso = new Date().toISOString();
  const updatedIds: string[] = [];

  await db.transaction(async (tx) => {
    for (const id of uniqueIds) {
      let res = {rowCount: 0};
      switch (input.action) {
        case 'publish':
          res = await tx.execute(
            `UPDATE store_cosmetic_catalog SET is_published = 1, is_archived = 0, archived_at = NULL, updated_at = $2 WHERE id = $1`,
            [id, nowIso],
          );
          break;
        case 'unpublish':
          res = await tx.execute(
            `UPDATE store_cosmetic_catalog SET is_published = 0, updated_at = $2 WHERE id = $1`,
            [id, nowIso],
          );
          break;
        case 'archive':
          res = await tx.execute(
            `UPDATE store_cosmetic_catalog SET is_archived = 1, is_published = 0, archived_at = $2, updated_at = $2 WHERE id = $1`,
            [id, nowIso],
          );
          break;
        case 'restore':
          res = await tx.execute(
            `UPDATE store_cosmetic_catalog SET is_archived = 0, archived_at = NULL, updated_at = $2 WHERE id = $1`,
            [id, nowIso],
          );
          break;
        case 'disable':
          res = await tx.execute(
            `UPDATE store_cosmetic_catalog SET manually_disabled = 1, updated_at = $2 WHERE id = $1`,
            [id, nowIso],
          );
          break;
        case 'enable':
          res = await tx.execute(
            `UPDATE store_cosmetic_catalog SET manually_disabled = 0, updated_at = $2 WHERE id = $1`,
            [id, nowIso],
          );
          break;
        case 'list_in_store':
          res = await tx.execute(
            `UPDATE store_cosmetic_catalog SET store_listed = 1, updated_at = $2 WHERE id = $1`,
            [id, nowIso],
          );
          break;
        case 'unlist_from_store':
          res = await tx.execute(
            `UPDATE store_cosmetic_catalog SET store_listed = 0, updated_at = $2 WHERE id = $1`,
            [id, nowIso],
          );
          break;
        case 'enable_public_claim':
          res = await tx.execute(
            `UPDATE store_cosmetic_catalog SET public_claim_enabled = 1, manually_disabled = 0, updated_at = $2 WHERE id = $1`,
            [id, nowIso],
          );
          break;
        case 'disable_public_claim':
          res = await tx.execute(
            `UPDATE store_cosmetic_catalog SET public_claim_enabled = 0, updated_at = $2 WHERE id = $1`,
            [id, nowIso],
          );
          break;
        case 'make_free_public':
          res = await tx.execute(
            `UPDATE store_cosmetic_catalog
             SET is_free = 1, price_currency = 'FREE', price_shards = 0, price_usd_cents = NULL,
                 public_claim_enabled = 1, claim_visibility = 'public',
                 claim_allowed_roles_json = '[]', claim_allowed_uuids_json = '[]',
                 claim_require_maple_plus = 0, max_total_claims = NULL,
                 claim_starts_at = NULL, claim_ends_at = NULL,
                 manually_disabled = 0, availability_mode = 'unlimited',
                 ownership_duration_type = 'permanent', ownership_duration_days = NULL,
                 updated_at = $2
             WHERE id = $1`,
            [id, nowIso],
          );
          break;
      }
      if (res.rowCount > 0) {
        updatedIds.push(id);
        await recordCosmeticChangeHistory(tx, {
          cosmeticId: id,
          actorUserId: actor.userId,
          actorHandle: actor.handle,
          actionType: `bulk_${input.action}`,
          summary: `Bulk action "${input.action}" applied.`,
          changes: [{field: 'bulkAction', before: null, after: input.action}],
          nowIso,
        });
      }
    }
  });

  invalidateStoreCosmeticCache(db);
  return {ok: true, updatedCount: updatedIds.length, updatedIds};
}

export async function duplicateStoreCosmetic(
  db: MapleDatabase,
  actor: PanelActor,
  idOrSlug: string,
): Promise<{ok: true; cosmeticId: string; name: string} | {ok: false; status: number; error: string}> {
  if (!hasPanelPermission(actor.role, 'cosmetics.manage')) {
    return {ok: false, status: 403, error: getPermissionErrorMessage('cosmetics.manage')};
  }
  const canManagePricing = hasPanelPermission(actor.role, 'cosmetics.pricing.manage');
  const row = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM store_cosmetic_catalog WHERE id = $1 OR slug = $1 LIMIT 1`,
    [idOrSlug.trim()],
  );
  if (!row) {
    return {ok: false, status: 404, error: 'Cosmetic not found.'};
  }
  const newId = `cos_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const copyName = `${String(row.name ?? 'Cosmetic').slice(0, 70)} (Copy)`;
  const copySlug = `${String(row.slug ?? 'cosmetic').slice(0, 40)}-copy-${crypto.randomBytes(2).toString('hex')}`;
  const nowIso = new Date().toISOString();

  await db.transaction(async (tx) => {
    await tx.execute(
      `INSERT INTO store_cosmetic_catalog (
         id, slug, name, category, description, price_shards, original_price_shards,
         price_usd_cents, original_price_usd_cents, bbmodel_json, bbmodel_filename,
         cube_count, texture_count, compatibility, compatibility_warnings_json,
         tebex_package_id, is_published, is_archived, archived_at, preview_image_data,
         sort_order, created_by_user_id, created_at, updated_at,
         is_free, price_currency, purchase_enabled, giftable, availability_mode,
         public_claim_enabled, claim_visibility, store_listed, equippable
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7,
         $8, $9, $10, $11,
         $12, $13, $14, $15,
         NULL, 0, 0, NULL, $16,
         $17, $18, $19, $19,
         $20, $21, $22, $23, $24,
         0, 'public', 0, $25
       )`,
      [
        newId,
        copySlug,
        copyName,
        String(row.category ?? 'other'),
        String(row.description ?? ''),
        Number(row.price_shards ?? 0),
        row.original_price_shards == null ? null : Number(row.original_price_shards),
        row.price_usd_cents == null ? null : Number(row.price_usd_cents),
        row.original_price_usd_cents == null ? null : Number(row.original_price_usd_cents),
        String(row.bbmodel_json ?? '{}'),
        String(row.bbmodel_filename ?? 'model.bbmodel'),
        Number(row.cube_count ?? 0),
        Number(row.texture_count ?? 0),
        String(row.compatibility ?? '1.8.9 – 1.21.4+'),
        String(row.compatibility_warnings_json ?? '[]'),
        row.preview_image_data == null ? null : String(row.preview_image_data),
        Number(row.sort_order ?? 50) + 1,
        actor.userId,
        nowIso,
        canManagePricing ? (toBool(row.is_free) ? 1 : 0) : 0,
        String(row.price_currency ?? 'LEAF'),
        canManagePricing
          ? row.purchase_enabled === undefined
            ? 1
            : toBool(row.purchase_enabled)
              ? 1
              : 0
          : 0,
        row.giftable === undefined ? 1 : toBool(row.giftable) ? 1 : 0,
        String(row.availability_mode ?? 'unlimited'),
        row.equippable === undefined ? 1 : toBool(row.equippable) ? 1 : 0,
      ],
    );
    await recordCosmeticChangeHistory(tx, {
      cosmeticId: newId,
      actorUserId: actor.userId,
      actorHandle: actor.handle,
      actionType: 'duplicate_cosmetic',
      summary: `Duplicated "${String(row.name ?? '')}" as draft "${copyName}".`,
      changes: [{field: 'sourceCosmeticId', before: null, after: row.id}],
      nowIso,
    });
  });

  invalidateStoreCosmeticCache(db);
  return {ok: true, cosmeticId: newId, name: copyName};
}

export interface BulkGrantGroupSummary {
  key: string;
  label: string;
  count: number;
  kind: 'special' | 'role';
}

export async function getBulkGrantGroupSummaries(
  db: MapleDatabase,
  actor: PanelActor,
): Promise<
  | {ok: true; totalVerifiedPlayers: number; groups: BulkGrantGroupSummary[]}
  | {ok: false; status: number; error: string}
> {
  if (!hasPanelPermission(actor.role, 'cosmetics.grants.manage')) {
    return {ok: false, status: 403, error: getPermissionErrorMessage('cosmetics.grants.manage')};
  }
  const verifiedRow = await db.queryOne<{cnt: number | string}>(
    `SELECT COUNT(*) AS cnt FROM minecraft_entitlements`,
  );
  const maplePlusRow = await db.queryOne<{cnt: number | string}>(
    `SELECT COUNT(DISTINCT minecraft_uuid) AS cnt
     FROM maple_users
     WHERE maple_plus_active = 1 AND minecraft_uuid IS NOT NULL AND minecraft_uuid <> ''`,
  ).catch(() => ({cnt: 0}));
  const roleRows = await db.queryAll<{role: string; cnt: number | string}>(
    `SELECT LOWER(role) AS role, COUNT(DISTINCT minecraft_uuid) AS cnt
     FROM maple_users
     WHERE minecraft_uuid IS NOT NULL AND minecraft_uuid <> ''
     GROUP BY LOWER(role)
     ORDER BY cnt DESC`,
  ).catch(() => []);

  const groups: BulkGrantGroupSummary[] = [
    {
      key: 'verified_mc',
      label: 'All Verified Minecraft Players',
      count: Number(verifiedRow?.cnt ?? 0),
      kind: 'special',
    },
    {
      key: 'maple_plus',
      label: 'Active Maple+ Members',
      count: Number(maplePlusRow?.cnt ?? 0),
      kind: 'special',
    },
  ];
  for (const r of roleRows) {
    if (!r.role) continue;
    groups.push({
      key: `role:${r.role}`,
      label: `Role: ${r.role.charAt(0).toUpperCase()}${r.role.slice(1)}`,
      count: Number(r.cnt ?? 0),
      kind: 'role',
    });
  }
  return {
    ok: true,
    totalVerifiedPlayers: Number(verifiedRow?.cnt ?? 0),
    groups,
  };
}

export async function bulkGrantCosmetic(
  db: MapleDatabase,
  actor: PanelActor,
  input: {
    cosmeticId: string;
    targetMode: 'all' | 'users' | 'groups';
    userQueries?: string[];
    groups?: string[];
    expiresAtIso?: string | null;
    reason?: string;
  },
): Promise<
  | {
      ok: true;
      cosmeticId: string;
      cosmeticName: string;
      targetCount: number;
      grantedCount: number;
      skippedAlreadyOwnedCount: number;
      notFoundTargets: string[];
    }
  | {ok: false; status: number; error: string}
> {
  if (!hasPanelPermission(actor.role, 'cosmetics.grants.manage')) {
    return {ok: false, status: 403, error: getPermissionErrorMessage('cosmetics.grants.manage')};
  }
  const cosmetic = await db.queryOne<{id: string; slug: string; name: string; primary_texture_url?: string | null}>(
    `SELECT id, slug, name, primary_texture_url FROM store_cosmetic_catalog WHERE id = $1 OR slug = $1 LIMIT 1`,
    [input.cosmeticId.trim()],
  );
  if (!cosmetic) {
    return {ok: false, status: 404, error: 'Cosmetic not found.'};
  }

  let expiresAtIso: string | null = null;
  if (input.expiresAtIso) {
    const parsed = parseIsoDateOrNull(input.expiresAtIso);
    if (!parsed.ok) return {ok: false, status: 400, error: parsed.error};
    expiresAtIso = parsed.value;
  }

  const reason = (input.reason ?? '').trim().slice(0, 300) || `Bulk admin grant (${input.targetMode})`;
  const targets = new Map<string, {minecraftUuid: string; username?: string | null}>();
  const notFoundTargets: string[] = [];

  if (input.targetMode === 'all') {
    const allRows = await db.queryAll<{minecraft_uuid: string; current_username: string | null}>(
      `SELECT minecraft_uuid, current_username FROM minecraft_entitlements`,
    );
    for (const r of allRows) {
      const norm = normalizeMinecraftUuid(r.minecraft_uuid);
      if (/^[0-9a-f]{32}$/.test(norm)) {
        targets.set(norm, {minecraftUuid: norm, username: r.current_username});
      }
    }
  } else if (input.targetMode === 'users') {
    const queries = Array.from(
      new Set((input.userQueries ?? []).map((q) => String(q ?? '').trim()).filter(Boolean)),
    ).slice(0, 500);
    if (queries.length === 0) {
      return {ok: false, status: 400, error: 'Enter at least one player username, UUID, handle, or email.'};
    }
    for (const q of queries) {
      const normUuid = normalizeMinecraftUuid(q);
      let found: {minecraft_uuid: string; username: string | null} | null = null;
      if (/^[0-9a-f]{32}$/.test(normUuid)) {
        const ent = await db.queryOne<{minecraft_uuid: string; current_username: string | null}>(
          `SELECT minecraft_uuid, current_username FROM minecraft_entitlements WHERE minecraft_uuid = $1 LIMIT 1`,
          [normUuid],
        );
        if (ent) {
          found = {minecraft_uuid: ent.minecraft_uuid, username: ent.current_username};
        } else {
          const usr = await db.queryOne<{minecraft_uuid: string; minecraft_username: string | null}>(
            `SELECT lmi.minecraft_uuid, lmi.current_username AS minecraft_username
             FROM linked_minecraft_identities lmi
             WHERE lmi.minecraft_uuid = $1 AND lmi.ownership_verified = 1
             LIMIT 1`,
            [normUuid],
          );
          if (usr?.minecraft_uuid) {
            found = {minecraft_uuid: usr.minecraft_uuid, username: usr.minecraft_username};
          }
        }
      }
      if (!found) {
        const lower = q.toLowerCase();
        const entByName = await db.queryOne<{minecraft_uuid: string; current_username: string | null}>(
          `SELECT minecraft_uuid, current_username FROM minecraft_entitlements WHERE LOWER(current_username) = $1 LIMIT 1`,
          [lower],
        );
        if (entByName) {
          found = {minecraft_uuid: entByName.minecraft_uuid, username: entByName.current_username};
        } else {
          const usrByIdentity = await db.queryOne<{minecraft_uuid: string; minecraft_username: string | null}>(
            `SELECT lmi.minecraft_uuid, lmi.current_username AS minecraft_username
             FROM maple_users u
             INNER JOIN linked_minecraft_identities lmi ON lmi.user_id = u.id
             WHERE lmi.ownership_verified = 1
               AND (u.handle_lower = $1 OR LOWER(COALESCE(u.primary_email_lower, '')) = $1 OR LOWER(COALESCE(lmi.current_username, '')) = $1)
             LIMIT 1`,
            [lower],
          );
          if (usrByIdentity?.minecraft_uuid) {
            found = {
              minecraft_uuid: usrByIdentity.minecraft_uuid,
              username: usrByIdentity.minecraft_username,
            };
          }
        }
      }
      if (found) {
        const norm = normalizeMinecraftUuid(found.minecraft_uuid);
        targets.set(norm, {minecraftUuid: norm, username: found.username});
      } else {
        notFoundTargets.push(q);
      }
    }
  } else if (input.targetMode === 'groups') {
    const groups = Array.from(new Set((input.groups ?? []).map((g) => String(g ?? '').trim().toLowerCase()).filter(Boolean)));
    if (groups.length === 0) {
      return {ok: false, status: 400, error: 'Select at least one group or role.'};
    }
    for (const g of groups) {
      if (g === 'verified_mc') {
        const rows = await db.queryAll<{minecraft_uuid: string; current_username: string | null}>(
          `SELECT minecraft_uuid, current_username FROM minecraft_entitlements`,
        );
        for (const r of rows) {
          const norm = normalizeMinecraftUuid(r.minecraft_uuid);
          if (/^[0-9a-f]{32}$/.test(norm)) targets.set(norm, {minecraftUuid: norm, username: r.current_username});
        }
      } else if (g === 'maple_plus') {
        const rows = await db.queryAll<{minecraft_uuid: string; current_username: string | null}>(
          `SELECT lmi.minecraft_uuid, lmi.current_username
           FROM linked_minecraft_identities lmi
           JOIN maple_users u ON u.id = lmi.user_id
           WHERE lmi.ownership_verified = 1
             AND COALESCE(u.maple_plus_active, 0) = 1`,
        );
        for (const r of rows) {
          const norm = normalizeMinecraftUuid(r.minecraft_uuid);
          if (/^[0-9a-f]{32}$/.test(norm)) targets.set(norm, {minecraftUuid: norm, username: r.current_username});
        }
      } else if (g.startsWith('role:')) {
        const roleName = g.slice(5);
        const rows = await db.queryAll<{minecraft_uuid: string; current_username: string | null}>(
          `SELECT lmi.minecraft_uuid, lmi.current_username
           FROM linked_minecraft_identities lmi
           JOIN maple_users u ON u.id = lmi.user_id
           WHERE lmi.ownership_verified = 1
             AND LOWER(u.role) = $1`,
          [roleName],
        );
        for (const r of rows) {
          const norm = normalizeMinecraftUuid(r.minecraft_uuid);
          if (/^[0-9a-f]{32}$/.test(norm)) targets.set(norm, {minecraftUuid: norm, username: r.current_username});
        }
      }
    }
  } else {
    return {ok: false, status: 400, error: 'Invalid target mode.'};
  }

  let grantedCount = 0;
  let skippedAlreadyOwnedCount = 0;
  const nowIso = new Date().toISOString();

  await db.transaction(async (tx) => {
    for (const target of targets.values()) {
      const existing = await tx.queryOne<{id: string}>(
        `SELECT id FROM minecraft_owned_cosmetics
         WHERE minecraft_uuid = $1 AND (cosmetic_id = $2 OR cosmetic_id = $3) AND status = 'active'
         LIMIT 1`,
        [target.minecraftUuid, cosmetic.id, cosmetic.slug],
      );
      if (existing) {
        skippedAlreadyOwnedCount += 1;
        continue;
      }
      await ensureMinecraftEntitlementRow(tx, {
        minecraftUuid: target.minecraftUuid,
        username: target.username ?? undefined,
      });
      await grantEntitlement(tx, {
        id: `ent_bulk_${cosmetic.id}_${target.minecraftUuid}`,
        minecraftUuid: target.minecraftUuid,
        entitlementType: 'cosmetic',
        itemKey: cosmetic.id,
        source: 'admin_grant',
        grantedByUserId: actor.userId,
        expiresAtIso,
        metadata: {
          bulkGrantMode: input.targetMode,
          reason,
        },
        nowIso,
      });
      grantedCount += 1;
    }

    await recordCosmeticChangeHistory(tx, {
      cosmeticId: cosmetic.id,
      actorUserId: actor.userId,
      actorHandle: actor.handle,
      actionType: 'bulk_grant',
      summary: `Bulk granted "${cosmetic.name}" (${input.targetMode}): ${grantedCount} granted, ${skippedAlreadyOwnedCount} already owned.`,
      changes: [
        {field: 'targetMode', before: null, after: input.targetMode},
        {field: 'grantedCount', before: null, after: grantedCount},
        {field: 'skippedAlreadyOwnedCount', before: null, after: skippedAlreadyOwnedCount},
        {field: 'reason', before: null, after: reason},
      ],
      nowIso,
    });

    await tx.execute(
      `INSERT INTO admin_audit_logs (
         id, actor_user_id, actor_handle, target_user_id, target_handle,
         action_type, previous_balance, amount_removed, new_balance, reason, created_at
       ) VALUES ($1, $2, $3, $4, $5, 'cosmetic_bulk_grant', 0, 0, $6, $7, $8)`,
      [
        `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
        actor.userId,
        actor.handle,
        cosmetic.id,
        cosmetic.name,
        grantedCount,
        `${reason} (mode=${input.targetMode}, granted=${grantedCount}, skipped=${skippedAlreadyOwnedCount})`,
        nowIso,
      ],
    );
  });

  invalidateStoreCosmeticCache(db);
  return {
    ok: true,
    cosmeticId: cosmetic.id,
    cosmeticName: cosmetic.name,
    targetCount: targets.size,
    grantedCount,
    skippedAlreadyOwnedCount,
    notFoundTargets,
  };
}

export async function bulkRevokeCosmetic(
  db: MapleDatabase,
  actor: PanelActor,
  input: {
    cosmeticId: string;
    targetMode: 'selected' | 'all_grants';
    minecraftUuids?: string[];
    allowPaidRevoke?: boolean;
    reason?: string;
  },
): Promise<
  | {
      ok: true;
      cosmeticId: string;
      cosmeticName: string;
      revokedCount: number;
      protectedPaidCount: number;
    }
  | {ok: false; status: number; error: string}
> {
  if (!hasPanelPermission(actor.role, 'cosmetics.grants.manage')) {
    return {ok: false, status: 403, error: getPermissionErrorMessage('cosmetics.grants.manage')};
  }
  const cosmetic = await db.queryOne<{id: string; name: string}>(
    `SELECT id, name FROM store_cosmetic_catalog WHERE id = $1 OR slug = $1 LIMIT 1`,
    [input.cosmeticId.trim()],
  );
  if (!cosmetic) {
    return {ok: false, status: 404, error: 'Cosmetic not found.'};
  }
  const allowPaidRevoke = Boolean(input.allowPaidRevoke);
  const reason = (input.reason ?? '').trim().slice(0, 300) || `Admin bulk revoke (${input.targetMode})`;

  const normalizedFilterUuids =
    input.targetMode === 'selected'
      ? Array.from(
          new Set(
            (input.minecraftUuids ?? [])
              .map((u) => normalizeMinecraftUuid(String(u ?? '')))
              .filter((u) => /^[0-9a-f]{32}$/.test(u)),
          ),
        )
      : [];

  if (input.targetMode === 'selected' && normalizedFilterUuids.length === 0) {
    return {ok: false, status: 400, error: 'Provide at least one valid Minecraft UUID to revoke.'};
  }

  const grantRows = await db.queryAll<{id: string; minecraft_uuid: string; source: string}>(
    `SELECT id, minecraft_uuid, source
     FROM minecraft_entitlement_grants
     WHERE entitlement_type = 'cosmetic'
       AND item_key = $1
       AND status = 'active'`,
    [cosmetic.id],
  );

  const filterSet = new Set(normalizedFilterUuids);
  let revokedCount = 0;
  let protectedPaidCount = 0;
  const nowIso = new Date().toISOString();

  await db.transaction(async (tx) => {
    for (const grant of grantRows) {
      if (input.targetMode === 'selected' && !filterSet.has(normalizeMinecraftUuid(grant.minecraft_uuid))) {
        continue;
      }
      if (PAID_SOURCES.has(grant.source) && !allowPaidRevoke) {
        protectedPaidCount += 1;
        continue;
      }
      const revRes = await revokeEntitlementById(tx, {
        grantId: grant.id,
        revokedByUserId: actor.userId,
        reason,
        allowPaidRevoke,
        nowIso,
      });
      if (revRes.ok) {
        revokedCount += 1;
      } else if (PAID_SOURCES.has(grant.source)) {
        protectedPaidCount += 1;
      }
    }

    await recordCosmeticChangeHistory(tx, {
      cosmeticId: cosmetic.id,
      actorUserId: actor.userId,
      actorHandle: actor.handle,
      actionType: 'bulk_revoke',
      summary: `Revoked "${cosmetic.name}" (${input.targetMode}): ${revokedCount} revoked, ${protectedPaidCount} paid grants protected.`,
      changes: [
        {field: 'targetMode', before: null, after: input.targetMode},
        {field: 'revokedCount', before: null, after: revokedCount},
        {field: 'protectedPaidCount', before: null, after: protectedPaidCount},
        {field: 'allowPaidRevoke', before: null, after: allowPaidRevoke},
      ],
      nowIso,
    });

    await tx.execute(
      `INSERT INTO admin_audit_logs (
         id, actor_user_id, actor_handle, target_user_id, target_handle,
         action_type, previous_balance, amount_removed, new_balance, reason, created_at
       ) VALUES ($1, $2, $3, $4, $5, 'cosmetic_bulk_revoke', 0, $6, 0, $7, $8)`,
      [
        `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
        actor.userId,
        actor.handle,
        cosmetic.id,
        cosmetic.name,
        revokedCount,
        `${reason} (mode=${input.targetMode}, revoked=${revokedCount}, protectedPaid=${protectedPaidCount}, allowPaid=${allowPaidRevoke})`,
        nowIso,
      ],
    );
  });

  invalidateStoreCosmeticCache(db);
  return {
    ok: true,
    cosmeticId: cosmetic.id,
    cosmeticName: cosmetic.name,
    revokedCount,
    protectedPaidCount,
  };
}

/**
 * Strips private targeted allowlist UUIDs before returning a cosmetic DTO to public/player endpoints.
 */
export function sanitizeCosmeticForPublicViewer<
  T extends Partial<Pick<StoreCosmeticDto, 'claimAllowedUuids' | 'staffNotes'>>,
>(item: T): Omit<T, 'claimAllowedUuids' | 'staffNotes'> {
  const {claimAllowedUuids: _uuids, staffNotes: _notes, ...safe} = item;
  return safe;
}
