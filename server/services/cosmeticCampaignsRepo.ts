import crypto from 'node:crypto';
import type {MapleDatabase} from '../db/client.ts';
import type {AccountView} from './accountRepo.ts';
import {ensureMinecraftEntitlementRow} from './accountRepo.ts';
import {grantEntitlement} from './entitlementsRepo.ts';
import {normalizeMinecraftUuid} from './minecraftOAuth.ts';
import {invalidateStoreCosmeticCache, recordCosmeticChangeHistory} from './cosmeticsRepo.ts';
import {
  getPermissionErrorMessage,
  hasPanelPermission,
  type PanelActor,
} from './panelRbac.ts';
import {
  buildCosmeticChangeDiff,
  CLAIM_REJECTION_LABELS,
  computeEffectiveCampaignStatus,
  evaluateClaimEligibility,
  parseIsoDateOrNull,
  parsePositiveIntOrNull,
  validateSchedulePair,
  type CampaignStatus,
  type CampaignVisibility,
  type ClaimRejectionReason,
  type CosmeticAnalyticsSummaryDto,
  type CosmeticCampaignEligibilityRules,
  type CosmeticChangeDiffEntry,
  type CosmeticChangeHistoryDto,
  type CosmeticFieldErrorMap,
  type PublicCampaignSummaryDto,
  type StaffCampaignDto,
} from '../../shared/cosmeticManagement.ts';

interface RawCampaignRow extends Record<string, unknown> {
  id: string;
  cosmetic_id: string;
  name: string;
  description: string;
  status: string;
  visibility: string;
  max_total_claims: number | null;
  claims_count: number;
  per_account_limit: number;
  starts_at: string | null;
  ends_at: string | null;
  auto_close_at_limit: number | boolean;
  required_role: string | null;
  require_verified_minecraft: number | boolean;
  require_maple_plus: number | boolean;
  eligibility_rules_json: string | null;
  retain_after_end: number | boolean;
  emergency_paused: number | boolean;
  paused_reason: string | null;
  created_by_user_id: string | null;
  updated_by_user_id: string | null;
  created_at: string;
  updated_at: string;
  cosmetic_name?: string | null;
  cosmetic_slug?: string | null;
  cosmetic_category?: string | null;
  cosmetic_thumbnail_url?: string | null;
}

interface RawCosmeticCheckRow extends Record<string, unknown> {
  id: string;
  slug: string;
  name: string;
  category: string;
  is_published: number | boolean;
  is_archived?: number | boolean;
  manually_disabled?: number | boolean;
  store_listed?: number | boolean;
  max_total_claims?: number | null;
  claims_count?: number;
  claim_starts_at?: string | null;
  claim_ends_at?: string | null;
  ownership_duration_type?: string | null;
  ownership_duration_days?: number | null;
  retain_after_campaign_end?: number | boolean;
  primary_texture_url?: string | null;
}

function toBool(v: unknown): boolean {
  return v === true || v === 1 || v === '1';
}

function isMissingTableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /no such table|does not exist|no such column/i.test(msg);
}

function normalizeCampaignStatus(raw: unknown): CampaignStatus {
  const v = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (v === 'active' || v === 'paused' || v === 'closed' || v === 'ended' || v === 'draft') {
    return v;
  }
  return 'draft';
}

function normalizeCampaignVisibility(raw: unknown): CampaignVisibility {
  return raw === 'targeted' ? 'targeted' : 'public';
}

function parseEligibilityRules(raw: string | null | undefined): CosmeticCampaignEligibilityRules {
  if (!raw || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const obj = parsed as Record<string, unknown>;
    const allowedRoles = Array.isArray(obj.allowedRoles)
      ? Array.from(
          new Set(
            obj.allowedRoles
              .map((r) => String(r ?? '').trim().toLowerCase())
              .filter(Boolean)
              .slice(0, 30),
          ),
        )
      : undefined;
    const allowedMinecraftUuids = Array.isArray(obj.allowedMinecraftUuids)
      ? Array.from(
          new Set(
            obj.allowedMinecraftUuids
              .map((u) => normalizeMinecraftUuid(String(u ?? '')))
              .filter((u) => /^[0-9a-f]{32}$/.test(u))
              .slice(0, 500),
          ),
        )
      : undefined;
    return {
      ...(allowedRoles && allowedRoles.length > 0 ? {allowedRoles} : {}),
      ...(allowedMinecraftUuids && allowedMinecraftUuids.length > 0 ? {allowedMinecraftUuids} : {}),
    };
  } catch {
    return {};
  }
}

function sanitizeEligibilityRulesInput(raw: unknown): CosmeticCampaignEligibilityRules {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return parseEligibilityRules(JSON.stringify(raw));
}

function mapPublicCampaignRow(row: RawCampaignRow, nowMs = Date.now()): PublicCampaignSummaryDto {
  const status = normalizeCampaignStatus(row.status);
  const visibility = normalizeCampaignVisibility(row.visibility);
  const maxTotalClaims =
    row.max_total_claims === null || row.max_total_claims === undefined
      ? null
      : Math.max(1, Math.round(Number(row.max_total_claims)));
  const claimedCount = Math.max(0, Math.round(Number(row.claims_count ?? 0)));
  const remainingCount =
    maxTotalClaims === null ? null : Math.max(0, maxTotalClaims - claimedCount);
  const emergencyPaused = toBool(row.emergency_paused);
  const effectiveStatus = computeEffectiveCampaignStatus(
    {
      status,
      emergencyPaused,
      startsAtIso: row.starts_at,
      endsAtIso: row.ends_at,
      maxTotalClaims,
      claimedCount,
    },
    nowMs,
  );
  // Strictly aggregate/public fields ONLY — zero claimant PII, UUIDs, or allowlists.
  return {
    id: row.id,
    cosmeticId: row.cosmetic_id,
    name: row.name,
    description: row.description ?? '',
    status,
    effectiveStatus,
    visibility,
    maxTotalClaims,
    claimedCount,
    remainingCount,
    perAccountLimit: Math.max(1, Math.round(Number(row.per_account_limit ?? 1))),
    startsAtIso: row.starts_at ?? null,
    endsAtIso: row.ends_at ?? null,
    autoCloseAtLimit: toBool(row.auto_close_at_limit),
    requiredRole: row.required_role ?? null,
    requireVerifiedMinecraft: toBool(row.require_verified_minecraft),
    requireMaplePlus: toBool(row.require_maple_plus),
    retainAfterEnd: toBool(row.retain_after_end),
    emergencyPaused,
  };
}

function mapStaffCampaignRow(row: RawCampaignRow, nowMs = Date.now()): StaffCampaignDto {
  const base = mapPublicCampaignRow(row, nowMs);
  return {
    ...base,
    eligibilityRules: parseEligibilityRules(row.eligibility_rules_json),
    pausedReason: row.paused_reason ?? null,
    createdByUserId: row.created_by_user_id ?? null,
    updatedByUserId: row.updated_by_user_id ?? null,
    createdAtIso: row.created_at,
    updatedAtIso: row.updated_at,
    cosmeticName: row.cosmetic_name ?? undefined,
    cosmeticSlug: row.cosmetic_slug ?? undefined,
    cosmeticCategory: row.cosmetic_category ?? undefined,
    cosmeticThumbnailUrl: row.cosmetic_thumbnail_url ?? null,
  };
}

export interface CampaignInput {
  cosmeticId?: string;
  name?: string;
  description?: string;
  status?: unknown;
  visibility?: unknown;
  maxTotalClaims?: unknown;
  perAccountLimit?: unknown;
  startsAtIso?: unknown;
  endsAtIso?: unknown;
  autoCloseAtLimit?: boolean;
  requiredRole?: string | null;
  requireVerifiedMinecraft?: boolean;
  requireMaplePlus?: boolean;
  eligibilityRules?: unknown;
  retainAfterEnd?: boolean;
}

const CAMPAIGN_DIFF_FIELDS = [
  'name',
  'description',
  'status',
  'visibility',
  'maxTotalClaims',
  'perAccountLimit',
  'startsAtIso',
  'endsAtIso',
  'autoCloseAtLimit',
  'requiredRole',
  'requireVerifiedMinecraft',
  'requireMaplePlus',
  'retainAfterEnd',
  'emergencyPaused',
  'pausedReason',
];

export async function listStaffCampaigns(db: MapleDatabase): Promise<StaffCampaignDto[]> {
  try {
    const rows = await db.queryAll<RawCampaignRow>(
      `SELECT c.*,
              s.name AS cosmetic_name,
              s.slug AS cosmetic_slug,
              s.category AS cosmetic_category,
              s.thumbnail_url AS cosmetic_thumbnail_url
       FROM cosmetic_claim_campaigns c
       LEFT JOIN store_cosmetic_catalog s ON s.id = c.cosmetic_id
       ORDER BY c.updated_at DESC, c.created_at DESC`,
    );
    const nowMs = Date.now();
    return rows.map((r) => mapStaffCampaignRow(r, nowMs));
  } catch (err) {
    if (isMissingTableError(err)) return [];
    throw err;
  }
}

export async function getStaffCampaignById(
  db: MapleDatabase,
  id: string,
): Promise<StaffCampaignDto | null> {
  const row = await db.queryOne<RawCampaignRow>(
    `SELECT c.*,
            s.name AS cosmetic_name,
            s.slug AS cosmetic_slug,
            s.category AS cosmetic_category,
            s.thumbnail_url AS cosmetic_thumbnail_url
     FROM cosmetic_claim_campaigns c
     LEFT JOIN store_cosmetic_catalog s ON s.id = c.cosmetic_id
     WHERE c.id = $1
     LIMIT 1`,
    [id.trim()],
  );
  return row ? mapStaffCampaignRow(row) : null;
}

export async function createClaimCampaign(
  db: MapleDatabase,
  actor: PanelActor,
  input: CampaignInput,
): Promise<
  | {ok: true; campaign: StaffCampaignDto}
  | {ok: false; status: number; error: string; fieldErrors?: CosmeticFieldErrorMap}
> {
  if (!hasPanelPermission(actor.role, 'cosmetics.campaigns.manage')) {
    return {ok: false, status: 403, error: getPermissionErrorMessage('cosmetics.campaigns.manage')};
  }
  const fieldErrors: CosmeticFieldErrorMap = {};
  const cosmeticId = (input.cosmeticId ?? '').trim();
  if (!cosmeticId) {
    fieldErrors.cosmeticId = 'Select a cosmetic for this campaign.';
  }
  const name = (input.name ?? '').trim();
  if (name.length < 2 || name.length > 100) {
    fieldErrors.name = 'Campaign name must be between 2 and 100 characters.';
  }
  const description = (input.description ?? '').trim().slice(0, 600);
  const status = normalizeCampaignStatus(input.status ?? 'draft');
  const visibility = normalizeCampaignVisibility(input.visibility);

  const maxCheck = parsePositiveIntOrNull(input.maxTotalClaims, 'Max eligible claims');
  if (!maxCheck.ok) fieldErrors.maxTotalClaims = maxCheck.error;

  const perAcctCheck = parsePositiveIntOrNull(
    input.perAccountLimit === undefined || input.perAccountLimit === '' ? 1 : input.perAccountLimit,
    'Per-account claim limit',
    100,
  );
  if (!perAcctCheck.ok || perAcctCheck.value === null) {
    fieldErrors.perAccountLimit = perAcctCheck.ok ? 'Must be at least 1.' : perAcctCheck.error;
  }

  const startCheck = parseIsoDateOrNull(input.startsAtIso);
  if (!startCheck.ok) fieldErrors.startsAtIso = startCheck.error;
  const endCheck = parseIsoDateOrNull(input.endsAtIso);
  if (!endCheck.ok) fieldErrors.endsAtIso = endCheck.error;
  if (startCheck.ok && endCheck.ok) {
    validateSchedulePair(startCheck.value, endCheck.value, 'startsAtIso', 'endsAtIso', 'Campaign', fieldErrors);
  }

  if (Object.keys(fieldErrors).length > 0) {
    return {
      ok: false,
      status: 400,
      error: Object.values(fieldErrors)[0] ?? 'Please fix the highlighted fields.',
      fieldErrors,
    };
  }

  const cosmetic = await db.queryOne<{id: string; name: string}>(
    `SELECT id, name FROM store_cosmetic_catalog WHERE id = $1 OR slug = $1 LIMIT 1`,
    [cosmeticId],
  );
  if (!cosmetic) {
    return {
      ok: false,
      status: 404,
      error: 'Selected cosmetic was not found.',
      fieldErrors: {cosmeticId: 'Selected cosmetic was not found.'},
    };
  }

  const id = `cmp_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const nowIso = new Date().toISOString();
  const requiredRole = input.requiredRole?.trim().toLowerCase().slice(0, 48) || null;
  const eligibilityRules = sanitizeEligibilityRulesInput(input.eligibilityRules);

  await db.transaction(async (tx) => {
    await tx.execute(
      `INSERT INTO cosmetic_claim_campaigns (
         id, cosmetic_id, name, description, status, visibility,
         max_total_claims, claims_count, per_account_limit,
         starts_at, ends_at, auto_close_at_limit, required_role,
         require_verified_minecraft, require_maple_plus, eligibility_rules_json,
         retain_after_end, emergency_paused, paused_reason,
         created_by_user_id, updated_by_user_id, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, 0, $8, $9, $10, $11, $12, $13, $14, $15, $16, 0, NULL, $17, $17, $18, $18)`,
      [
        id,
        cosmetic.id,
        name,
        description,
        status,
        visibility,
        maxCheck.ok ? maxCheck.value : null,
        perAcctCheck.ok && perAcctCheck.value ? perAcctCheck.value : 1,
        startCheck.ok ? startCheck.value : null,
        endCheck.ok ? endCheck.value : null,
        input.autoCloseAtLimit === false ? 0 : 1,
        requiredRole,
        input.requireVerifiedMinecraft === false ? 0 : 1,
        input.requireMaplePlus === true ? 1 : 0,
        JSON.stringify(eligibilityRules),
        input.retainAfterEnd === false ? 0 : 1,
        actor.userId,
        nowIso,
      ],
    );

    await recordCosmeticChangeHistory(tx, {
      cosmeticId: cosmetic.id,
      campaignId: id,
      actorUserId: actor.userId,
      actorHandle: actor.handle,
      actionType: 'campaign_create',
      summary: `Created campaign "${name}" for "${cosmetic.name}" (${status})`,
      changes: [
        {field: 'name', before: null, after: name},
        {field: 'status', before: null, after: status},
        {field: 'maxTotalClaims', before: null, after: maxCheck.ok ? maxCheck.value : null},
      ],
      nowIso,
    });
  });

  invalidateStoreCosmeticCache(db);
  const saved = await getStaffCampaignById(db, id);
  return {ok: true, campaign: saved!};
}

export async function updateClaimCampaign(
  db: MapleDatabase,
  actor: PanelActor,
  campaignId: string,
  input: CampaignInput,
): Promise<
  | {ok: true; campaign: StaffCampaignDto}
  | {ok: false; status: number; error: string; fieldErrors?: CosmeticFieldErrorMap}
> {
  if (!hasPanelPermission(actor.role, 'cosmetics.campaigns.manage')) {
    return {ok: false, status: 403, error: getPermissionErrorMessage('cosmetics.campaigns.manage')};
  }
  const existing = await getStaffCampaignById(db, campaignId);
  if (!existing) {
    return {ok: false, status: 404, error: 'Campaign not found.'};
  }

  const fieldErrors: CosmeticFieldErrorMap = {};
  const nextName = input.name !== undefined ? input.name.trim() : existing.name;
  if (nextName.length < 2 || nextName.length > 100) {
    fieldErrors.name = 'Campaign name must be between 2 and 100 characters.';
  }
  const nextDescription =
    input.description !== undefined ? input.description.trim().slice(0, 600) : existing.description;
  const nextStatus = input.status !== undefined ? normalizeCampaignStatus(input.status) : existing.status;
  const nextVisibility =
    input.visibility !== undefined ? normalizeCampaignVisibility(input.visibility) : existing.visibility;

  let nextMaxTotal = existing.maxTotalClaims;
  if (input.maxTotalClaims !== undefined) {
    const maxCheck = parsePositiveIntOrNull(input.maxTotalClaims, 'Max eligible claims');
    if (!maxCheck.ok) {
      fieldErrors.maxTotalClaims = maxCheck.error;
    } else if (maxCheck.value !== null && maxCheck.value < existing.claimedCount) {
      fieldErrors.maxTotalClaims = `Cannot set max claims (${maxCheck.value}) below already claimed count (${existing.claimedCount}).`;
    } else {
      nextMaxTotal = maxCheck.value;
    }
  }

  let nextPerAcct = existing.perAccountLimit;
  if (input.perAccountLimit !== undefined) {
    const perCheck = parsePositiveIntOrNull(input.perAccountLimit, 'Per-account claim limit', 100);
    if (!perCheck.ok || perCheck.value === null) {
      fieldErrors.perAccountLimit = perCheck.ok ? 'Must be at least 1.' : perCheck.error;
    } else {
      nextPerAcct = perCheck.value;
    }
  }

  let nextStartsAt = existing.startsAtIso;
  if (input.startsAtIso !== undefined) {
    const sc = parseIsoDateOrNull(input.startsAtIso);
    if (!sc.ok) fieldErrors.startsAtIso = sc.error;
    else nextStartsAt = sc.value;
  }
  let nextEndsAt = existing.endsAtIso;
  if (input.endsAtIso !== undefined) {
    const ec = parseIsoDateOrNull(input.endsAtIso);
    if (!ec.ok) fieldErrors.endsAtIso = ec.error;
    else nextEndsAt = ec.value;
  }
  validateSchedulePair(nextStartsAt, nextEndsAt, 'startsAtIso', 'endsAtIso', 'Campaign', fieldErrors);

  if (Object.keys(fieldErrors).length > 0) {
    return {
      ok: false,
      status: 400,
      error: Object.values(fieldErrors)[0] ?? 'Please fix the highlighted fields.',
      fieldErrors,
    };
  }

  const nextAutoClose =
    input.autoCloseAtLimit !== undefined ? Boolean(input.autoCloseAtLimit) : existing.autoCloseAtLimit;
  const nextRequiredRole =
    input.requiredRole !== undefined
      ? input.requiredRole?.trim().toLowerCase().slice(0, 48) || null
      : existing.requiredRole;
  const nextRequireMc =
    input.requireVerifiedMinecraft !== undefined
      ? Boolean(input.requireVerifiedMinecraft)
      : existing.requireVerifiedMinecraft;
  const nextRequirePlus =
    input.requireMaplePlus !== undefined ? Boolean(input.requireMaplePlus) : existing.requireMaplePlus;
  const nextRules =
    input.eligibilityRules !== undefined
      ? sanitizeEligibilityRulesInput(input.eligibilityRules)
      : existing.eligibilityRules;
  const nextRetain =
    input.retainAfterEnd !== undefined ? Boolean(input.retainAfterEnd) : existing.retainAfterEnd;

  const nowIso = new Date().toISOString();
  const nextEmergencyPaused = nextStatus === 'active' ? false : existing.emergencyPaused;
  const diff = buildCosmeticChangeDiff(
    existing as unknown as Record<string, unknown>,
    {
      name: nextName,
      description: nextDescription,
      status: nextStatus,
      visibility: nextVisibility,
      maxTotalClaims: nextMaxTotal,
      perAccountLimit: nextPerAcct,
      startsAtIso: nextStartsAt,
      endsAtIso: nextEndsAt,
      autoCloseAtLimit: nextAutoClose,
      requiredRole: nextRequiredRole,
      requireVerifiedMinecraft: nextRequireMc,
      requireMaplePlus: nextRequirePlus,
      retainAfterEnd: nextRetain,
      emergencyPaused: nextEmergencyPaused,
      pausedReason: nextEmergencyPaused ? existing.pausedReason : null,
    },
    CAMPAIGN_DIFF_FIELDS,
  );

  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE cosmetic_claim_campaigns
       SET name = $1,
           description = $2,
           status = $3,
           visibility = $4,
           max_total_claims = $5,
           per_account_limit = $6,
           starts_at = $7,
           ends_at = $8,
           auto_close_at_limit = $9,
           required_role = $10,
           require_verified_minecraft = $11,
           require_maple_plus = $12,
           eligibility_rules_json = $13,
           retain_after_end = $14,
           emergency_paused = $15,
           paused_reason = $16,
           updated_by_user_id = $17,
           updated_at = $18
       WHERE id = $19`,
      [
        nextName,
        nextDescription,
        nextStatus,
        nextVisibility,
        nextMaxTotal,
        nextPerAcct,
        nextStartsAt,
        nextEndsAt,
        nextAutoClose ? 1 : 0,
        nextRequiredRole,
        nextRequireMc ? 1 : 0,
        nextRequirePlus ? 1 : 0,
        JSON.stringify(nextRules),
        nextRetain ? 1 : 0,
        nextEmergencyPaused ? 1 : 0,
        nextEmergencyPaused ? existing.pausedReason : null,
        actor.userId,
        nowIso,
        existing.id,
      ],
    );

    await recordCosmeticChangeHistory(tx, {
      cosmeticId: existing.cosmeticId,
      campaignId: existing.id,
      actorUserId: actor.userId,
      actorHandle: actor.handle,
      actionType: 'campaign_update',
      summary:
        diff.length > 0
          ? `Updated campaign "${nextName}" (${diff.map((d) => d.field).slice(0, 5).join(', ')})`
          : `Saved campaign "${nextName}"`,
      changes: diff,
      nowIso,
    });
  });

  invalidateStoreCosmeticCache(db);
  const updated = await getStaffCampaignById(db, existing.id);
  return {ok: true, campaign: updated!};
}

export async function setCampaignPauseState(
  db: MapleDatabase,
  actor: PanelActor,
  campaignId: string,
  options: {paused: boolean; emergency?: boolean; reason?: string | null},
): Promise<{ok: true; campaign: StaffCampaignDto} | {ok: false; status: number; error: string}> {
  if (!hasPanelPermission(actor.role, 'cosmetics.campaigns.manage')) {
    return {ok: false, status: 403, error: getPermissionErrorMessage('cosmetics.campaigns.manage')};
  }
  const existing = await getStaffCampaignById(db, campaignId);
  if (!existing) {
    return {ok: false, status: 404, error: 'Campaign not found.'};
  }
  const nowIso = new Date().toISOString();
  const nextStatus: CampaignStatus = options.paused ? 'paused' : 'active';
  const nextEmergency = options.paused ? Boolean(options.emergency) : false;
  const reason = options.paused ? (options.reason ?? '').trim().slice(0, 240) || null : null;

  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE cosmetic_claim_campaigns
       SET status = $1,
           emergency_paused = $2,
           paused_reason = $3,
           updated_by_user_id = $4,
           updated_at = $5
       WHERE id = $6`,
      [nextStatus, nextEmergency ? 1 : 0, reason, actor.userId, nowIso, existing.id],
    );
    await recordCosmeticChangeHistory(tx, {
      cosmeticId: existing.cosmeticId,
      campaignId: existing.id,
      actorUserId: actor.userId,
      actorHandle: actor.handle,
      actionType: nextEmergency
        ? 'emergency_pause'
        : options.paused
          ? 'campaign_pause'
          : 'campaign_resume',
      summary: options.paused
        ? `${nextEmergency ? 'Emergency paused' : 'Paused'} campaign "${existing.name}"${reason ? `: ${reason}` : ''}`
        : `Resumed campaign "${existing.name}"`,
      changes: [
        {field: 'status', before: existing.status, after: nextStatus},
        {field: 'emergencyPaused', before: existing.emergencyPaused, after: nextEmergency},
      ],
      nowIso,
    });
  });

  invalidateStoreCosmeticCache(db);
  const updated = await getStaffCampaignById(db, existing.id);
  return {ok: true, campaign: updated!};
}

export async function listPublicClaimCampaignsByCosmetic(
  db: MapleDatabase,
  viewer?: AccountView | null,
): Promise<Map<string, PublicCampaignSummaryDto>> {
  const map = new Map<string, PublicCampaignSummaryDto>();
  let rows: RawCampaignRow[] = [];
  try {
    rows = await db.queryAll<RawCampaignRow>(
      `SELECT c.*,
              s.is_published AS cos_published,
              s.is_archived AS cos_archived,
              s.manually_disabled AS cos_disabled,
              s.store_listed AS cos_store_listed,
              s.max_total_claims AS cos_max_claims,
              s.claims_count AS cos_claims_count,
              s.claim_starts_at AS cos_claim_starts_at,
              s.claim_ends_at AS cos_claim_ends_at
       FROM cosmetic_claim_campaigns c
       INNER JOIN store_cosmetic_catalog s ON s.id = c.cosmetic_id
       WHERE c.status IN ('active', 'paused', 'closed', 'ended')
         AND (s.is_archived IS NULL OR s.is_archived = 0)
         AND (s.is_published = 1 OR s.store_listed = 0)
       ORDER BY
         CASE c.status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 WHEN 'closed' THEN 2 ELSE 3 END ASC,
         c.updated_at DESC`,
    );
  } catch (err) {
    if (isMissingTableError(err)) return map;
    throw err;
  }

  const nowMs = Date.now();
  const viewerClaimsByCampaign = new Map<string, number>();
  const mcUuid = viewer?.linkedMinecraft?.minecraftUuid
    ? normalizeMinecraftUuid(viewer.linkedMinecraft.minecraftUuid)
    : null;

  if (viewer && rows.length > 0) {
    try {
      const claimRows = mcUuid
        ? await db.queryAll<{campaign_id: string; cnt: number | string}>(
            `SELECT campaign_id, COUNT(*) AS cnt
             FROM cosmetic_claim_logs
             WHERE outcome = 'claimed' AND (user_id = $1 OR minecraft_uuid = $2)
             GROUP BY campaign_id`,
            [viewer.id, mcUuid],
          )
        : await db.queryAll<{campaign_id: string; cnt: number | string}>(
            `SELECT campaign_id, COUNT(*) AS cnt
             FROM cosmetic_claim_logs
             WHERE outcome = 'claimed' AND user_id = $1
             GROUP BY campaign_id`,
            [viewer.id],
          );
      for (const cr of claimRows) {
        viewerClaimsByCampaign.set(cr.campaign_id, Number(cr.cnt ?? 0));
      }
    } catch {
      // ignore if logs unavailable
    }
  }

  for (const row of rows) {
    if (map.has(row.cosmetic_id)) continue;
    const summary = mapPublicCampaignRow(row, nowMs);
    const rules = parseEligibilityRules(row.eligibility_rules_json);

    // For targeted campaigns, never expose eligibility allowlists — just tell the viewer if eligible.
    const viewerExisting = viewerClaimsByCampaign.get(row.id) ?? 0;
    const elig = evaluateClaimEligibility(
      {
        status: summary.status,
        emergencyPaused: summary.emergencyPaused,
        visibility: summary.visibility,
        startsAtIso: summary.startsAtIso,
        endsAtIso: summary.endsAtIso,
        maxTotalClaims: summary.maxTotalClaims,
        claimedCount: summary.claimedCount,
        perAccountLimit: summary.perAccountLimit,
        requiredRole: summary.requiredRole,
        requireVerifiedMinecraft: summary.requireVerifiedMinecraft,
        requireMaplePlus: summary.requireMaplePlus,
        eligibilityRules: rules,
      },
      {
        isPublished: toBool(row.cos_published),
        isArchived: toBool(row.cos_archived),
        manuallyDisabled: toBool(row.cos_disabled),
        storeListed: row.cos_store_listed === undefined || row.cos_store_listed === null ? true : toBool(row.cos_store_listed),
        maxTotalClaims:
          row.cos_max_claims === null || row.cos_max_claims === undefined
            ? null
            : Number(row.cos_max_claims),
        claimsCount: Number(row.cos_claims_count ?? 0),
        claimStartsAtIso: (row.cos_claim_starts_at as string | null) ?? null,
        claimEndsAtIso: (row.cos_claim_ends_at as string | null) ?? null,
      },
      {
        authenticated: Boolean(viewer),
        role: viewer?.role ?? null,
        minecraftVerified: Boolean(viewer?.linkedMinecraft?.ownershipVerifiedViaMicrosoft),
        minecraftUuid: mcUuid,
        maplePlusActive: Boolean(viewer?.maplePlusActive),
        existingClaimsForCampaign: viewerExisting,
      },
      nowMs,
    );

    summary.userAlreadyClaimed = viewerExisting > 0;
    summary.userEligible = elig.eligible;
    summary.userRejectionReason = elig.eligible ? null : elig.reason;
    summary.userRejectionMessage = elig.eligible ? null : elig.message;

    map.set(row.cosmetic_id, summary);
  }

  return map;
}

async function logRejectedClaim(
  db: MapleDatabase,
  params: {
    campaignId: string;
    cosmeticId: string;
    userId: string | null;
    minecraftUuid: string | null;
    reason: ClaimRejectionReason;
  },
): Promise<void> {
  try {
    await db.execute(
      `INSERT INTO cosmetic_claim_logs (
         id, campaign_id, cosmetic_id, user_id, minecraft_uuid,
         outcome, rejection_reason, entitlement_grant_id, created_at
       ) VALUES ($1, $2, $3, $4, $5, 'rejected', $6, NULL, $7)`,
      [
        `clm_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`,
        params.campaignId,
        params.cosmeticId,
        params.userId,
        params.minecraftUuid,
        params.reason,
        new Date().toISOString(),
      ],
    );
  } catch (err) {
    if (!isMissingTableError(err)) {
      console.warn('[Maple Cosmetics] Failed to log rejected claim:', err);
    }
  }
}

export async function claimFreeCosmeticFromCampaign(
  db: MapleDatabase,
  targetCosmeticOrId: string,
  account: AccountView | null,
  options: {campaignId?: string | null} = {},
): Promise<
  | {
      ok: true;
      cosmeticId: string;
      campaignId: string;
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
  const cosmeticRow = await db.queryOne<RawCosmeticCheckRow>(
    `SELECT id, slug, name, category, is_published, is_archived, manually_disabled,
            max_total_claims, claims_count, claim_starts_at, claim_ends_at,
            ownership_duration_type, ownership_duration_days, retain_after_campaign_end,
            primary_texture_url
     FROM store_cosmetic_catalog
     WHERE id = $1 OR slug = $1
     LIMIT 1`,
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

  let campaignRow: RawCampaignRow | null = null;
  if (options.campaignId && options.campaignId.trim()) {
    campaignRow = await db.queryOne<RawCampaignRow>(
      `SELECT * FROM cosmetic_claim_campaigns WHERE id = $1 AND cosmetic_id = $2 LIMIT 1`,
      [options.campaignId.trim(), cosmeticRow.id],
    );
  } else {
    campaignRow = await db.queryOne<RawCampaignRow>(
      `SELECT * FROM cosmetic_claim_campaigns
       WHERE cosmetic_id = $1 AND status IN ('active', 'paused', 'closed', 'ended')
       ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 WHEN 'closed' THEN 2 ELSE 3 END ASC, updated_at DESC
       LIMIT 1`,
      [cosmeticRow.id],
    );
  }

  if (!campaignRow) {
    return {
      ok: false,
      status: 404,
      reason: 'campaign_not_found',
      error: CLAIM_REJECTION_LABELS.campaign_not_found,
    };
  }

  const mcUuid = account?.linkedMinecraft?.minecraftUuid
    ? normalizeMinecraftUuid(account.linkedMinecraft.minecraftUuid)
    : null;

  const lockClause = db.dialect === 'postgres' ? ' FOR UPDATE' : '';

  const txResult = await db.transaction(async (tx) => {
    const lockedCampaign = await tx.queryOne<RawCampaignRow>(
      `SELECT * FROM cosmetic_claim_campaigns WHERE id = $1${lockClause}`,
      [campaignRow!.id],
    );
    const lockedCosmetic = await tx.queryOne<RawCosmeticCheckRow>(
      `SELECT id, slug, name, category, is_published, is_archived, manually_disabled,
              store_listed, max_total_claims, claims_count, claim_starts_at, claim_ends_at,
              ownership_duration_type, ownership_duration_days, retain_after_campaign_end,
              primary_texture_url
       FROM store_cosmetic_catalog WHERE id = $1${lockClause}`,
      [cosmeticRow.id],
    );

    if (!lockedCampaign || !lockedCosmetic) {
      return {
        ok: false as const,
        status: 404,
        reason: 'campaign_not_found' as ClaimRejectionReason,
      };
    }

    let existingClaims = 0;
    if (account) {
      const cntRow = mcUuid
        ? await tx.queryOne<{cnt: number | string}>(
            `SELECT COUNT(*) AS cnt FROM cosmetic_claim_logs
             WHERE campaign_id = $1 AND outcome = 'claimed' AND (user_id = $2 OR minecraft_uuid = $3)`,
            [lockedCampaign.id, account.id, mcUuid],
          )
        : await tx.queryOne<{cnt: number | string}>(
            `SELECT COUNT(*) AS cnt FROM cosmetic_claim_logs
             WHERE campaign_id = $1 AND outcome = 'claimed' AND user_id = $2`,
            [lockedCampaign.id, account.id],
          );
      existingClaims = Number(cntRow?.cnt ?? 0);
    }

    const eligibility = evaluateClaimEligibility(
      {
        status: normalizeCampaignStatus(lockedCampaign.status),
        emergencyPaused: toBool(lockedCampaign.emergency_paused),
        visibility: normalizeCampaignVisibility(lockedCampaign.visibility),
        startsAtIso: lockedCampaign.starts_at,
        endsAtIso: lockedCampaign.ends_at,
        maxTotalClaims:
          lockedCampaign.max_total_claims === null || lockedCampaign.max_total_claims === undefined
            ? null
            : Number(lockedCampaign.max_total_claims),
        claimedCount: Number(lockedCampaign.claims_count ?? 0),
        perAccountLimit: Math.max(1, Number(lockedCampaign.per_account_limit ?? 1)),
        requiredRole: lockedCampaign.required_role ?? null,
        requireVerifiedMinecraft: toBool(lockedCampaign.require_verified_minecraft),
        requireMaplePlus: toBool(lockedCampaign.require_maple_plus),
        eligibilityRules: parseEligibilityRules(lockedCampaign.eligibility_rules_json),
      },
      {
        isPublished: toBool(lockedCosmetic.is_published),
        isArchived: toBool(lockedCosmetic.is_archived),
        manuallyDisabled: toBool(lockedCosmetic.manually_disabled),
        storeListed:
          lockedCosmetic.store_listed === undefined || lockedCosmetic.store_listed === null
            ? true
            : toBool(lockedCosmetic.store_listed),
        maxTotalClaims:
          lockedCosmetic.max_total_claims === null || lockedCosmetic.max_total_claims === undefined
            ? null
            : Number(lockedCosmetic.max_total_claims),
        claimsCount: Number(lockedCosmetic.claims_count ?? 0),
        claimStartsAtIso: lockedCosmetic.claim_starts_at ?? null,
        claimEndsAtIso: lockedCosmetic.claim_ends_at ?? null,
      },
      {
        authenticated: Boolean(account),
        role: account?.role ?? null,
        minecraftVerified: Boolean(account?.linkedMinecraft?.ownershipVerifiedViaMicrosoft && mcUuid),
        minecraftUuid: mcUuid,
        maplePlusActive: Boolean(account?.maplePlusActive),
        existingClaimsForCampaign: existingClaims,
      },
    );

    if (!eligibility.eligible) {
      const status =
        eligibility.reason === 'not_authenticated'
          ? 401
          : eligibility.reason === 'minecraft_unverified' ||
              eligibility.reason === 'role_required' ||
              eligibility.reason === 'maple_plus_required' ||
              eligibility.reason === 'targeted_ineligible'
            ? 403
            : 409;
      return {ok: false as const, status, reason: eligibility.reason};
    }

    const nowIso = new Date().toISOString();

    // Atomic conditional slot reservation on campaign — prevents race over final slot!
    const reserveCampaign = await tx.execute(
      `UPDATE cosmetic_claim_campaigns
       SET claims_count = claims_count + 1,
           status = CASE
             WHEN auto_close_at_limit = 1
                  AND max_total_claims IS NOT NULL
                  AND claims_count + 1 >= max_total_claims
             THEN 'closed'
             ELSE status
           END,
           updated_at = $2
       WHERE id = $1
         AND status = 'active'
         AND emergency_paused = 0
         AND (max_total_claims IS NULL OR claims_count < max_total_claims)`,
      [lockedCampaign.id, nowIso],
    );
    if (reserveCampaign.rowCount === 0) {
      return {
        ok: false as const,
        status: 409,
        reason: 'capacity_reached' as ClaimRejectionReason,
      };
    }

    // Atomic conditional reservation on cosmetic-level claim cap.
    const reserveCosmetic = await tx.execute(
      `UPDATE store_cosmetic_catalog
       SET claims_count = claims_count + 1,
           updated_at = $2
       WHERE id = $1
         AND manually_disabled = 0
         AND (max_total_claims IS NULL OR claims_count < max_total_claims)`,
      [lockedCosmetic.id, nowIso],
    );
    if (reserveCosmetic.rowCount === 0) {
      throw new Error('COSMETIC_CLAIM_CAP_RACE');
    }

    // Safe to assert account & mcUuid when eligibility passed (also double-guarded).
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

    const grantId = `ent_claim_${lockedCampaign.id}_${verifiedUuid}`;
    const grant = await grantEntitlement(tx, {
      id: grantId,
      minecraftUuid: verifiedUuid,
      entitlementType: 'cosmetic',
      itemKey: lockedCosmetic.id,
      source: 'free_campaign_claim',
      grantedByUserId: claimerAccount.id,
      expiresAtIso,
      metadata: {
        campaignId: lockedCampaign.id,
        campaignName: lockedCampaign.name,
        retainAfterCampaignEnd: toBool(lockedCampaign.retain_after_end),
      },
      nowIso,
    });

    await tx.execute(
      `INSERT INTO cosmetic_claim_logs (
         id, campaign_id, cosmetic_id, user_id, minecraft_uuid,
         outcome, rejection_reason, entitlement_grant_id, created_at
       ) VALUES ($1, $2, $3, $4, $5, 'claimed', NULL, $6, $7)`,
      [
        `clm_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`,
        lockedCampaign.id,
        lockedCosmetic.id,
        claimerAccount.id,
        verifiedUuid,
        grant.id,
        nowIso,
      ],
    );

    const updatedMax =
      lockedCampaign.max_total_claims === null || lockedCampaign.max_total_claims === undefined
        ? null
        : Number(lockedCampaign.max_total_claims);
    const updatedClaimed = Number(lockedCampaign.claims_count ?? 0) + 1;
    return {
      ok: true as const,
      cosmeticId: lockedCosmetic.id,
      cosmeticName: lockedCosmetic.name,
      campaignId: lockedCampaign.id,
      entitlementGrantId: grant.id,
      remainingClaims: updatedMax === null ? null : Math.max(0, updatedMax - updatedClaimed),
    };
  }).catch((err) => {
    if (err instanceof Error && err.message === 'COSMETIC_CLAIM_CAP_RACE') {
      return {
        ok: false as const,
        status: 409,
        reason: 'capacity_reached' as ClaimRejectionReason,
      };
    }
    throw err;
  });

  if (!txResult.ok) {
    // Log EVERY rejected claim outside the rolled-back transaction so rejection analytics stay accurate.
    await logRejectedClaim(db, {
      campaignId: campaignRow.id,
      cosmeticId: cosmeticRow.id,
      userId: account?.id ?? null,
      minecraftUuid: mcUuid,
      reason: txResult.reason,
    });
    return {
      ok: false,
      status: txResult.status,
      reason: txResult.reason,
      error: CLAIM_REJECTION_LABELS[txResult.reason],
    };
  }

  invalidateStoreCosmeticCache(db);
  return {
    ok: true,
    cosmeticId: txResult.cosmeticId,
    campaignId: txResult.campaignId,
    entitlementGrantId: txResult.entitlementGrantId,
    remainingClaims: txResult.remainingClaims,
    message: `${txResult.cosmeticName} claimed and added to your locker!`,
  };
}

export async function getCosmeticsAnalytics(db: MapleDatabase): Promise<CosmeticAnalyticsSummaryDto> {
  const empty: CosmeticAnalyticsSummaryDto = {
    totals: {
      totalCosmetics: 0,
      publishedCosmetics: 0,
      draftCosmetics: 0,
      archivedCosmetics: 0,
      activeCampaigns: 0,
      pausedCampaigns: 0,
      totalSuccessfulClaims: 0,
      totalRejectedClaims: 0,
      uniqueClaimRecipients: 0,
      totalOwnedRecords: 0,
    },
    claimsOverTime: [],
    rejectionReasons: [],
    campaignPerformance: [],
    cosmeticOwnership: [],
  };

  try {
    const [cosmetics, campaigns, ownedRows, claimLogs] = await Promise.all([
      db.queryAll<{
        id: string;
        name: string;
        category: string;
        is_published: number | boolean;
        is_archived?: number | boolean;
        purchases_count?: number;
        claims_count?: number;
        max_total_purchases?: number | null;
        max_total_claims?: number | null;
      }>(
        `SELECT id, name, category, is_published, is_archived,
                purchases_count, claims_count, max_total_purchases, max_total_claims
         FROM store_cosmetic_catalog`,
      ),
      db.queryAll<RawCampaignRow>(
        `SELECT c.*, s.name AS cosmetic_name
         FROM cosmetic_claim_campaigns c
         LEFT JOIN store_cosmetic_catalog s ON s.id = c.cosmetic_id
         ORDER BY c.created_at DESC`,
      ),
      db.queryAll<{cosmetic_id: string; cnt: number | string}>(
        `SELECT cosmetic_id, COUNT(*) AS cnt
         FROM minecraft_owned_cosmetics
         WHERE status = 'active'
         GROUP BY cosmetic_id`,
      ),
      db.queryAll<{
        campaign_id: string;
        minecraft_uuid: string | null;
        outcome: string;
        rejection_reason: string | null;
        created_at: string;
      }>(
        `SELECT campaign_id, minecraft_uuid, outcome, rejection_reason, created_at
         FROM cosmetic_claim_logs`,
      ),
    ]);

    const ownedMap = new Map<string, number>();
    let totalOwnedRecords = 0;
    for (const r of ownedRows) {
      const cnt = Number(r.cnt ?? 0);
      ownedMap.set(r.cosmetic_id, cnt);
      totalOwnedRecords += cnt;
    }

    let publishedCosmetics = 0;
    let draftCosmetics = 0;
    let archivedCosmetics = 0;
    for (const c of cosmetics) {
      if (toBool(c.is_archived)) archivedCosmetics += 1;
      else if (toBool(c.is_published)) publishedCosmetics += 1;
      else draftCosmetics += 1;
    }

    const nowMs = Date.now();
    let activeCampaigns = 0;
    let pausedCampaigns = 0;
    for (const cmp of campaigns) {
      const eff = computeEffectiveCampaignStatus(
        {
          status: normalizeCampaignStatus(cmp.status),
          emergencyPaused: toBool(cmp.emergency_paused),
          startsAtIso: cmp.starts_at,
          endsAtIso: cmp.ends_at,
          maxTotalClaims: cmp.max_total_claims === null ? null : Number(cmp.max_total_claims),
          claimedCount: Number(cmp.claims_count ?? 0),
        },
        nowMs,
      );
      if (eff === 'active') activeCampaigns += 1;
      if (eff === 'paused') pausedCampaigns += 1;
    }

    let totalSuccessfulClaims = 0;
    let totalRejectedClaims = 0;
    const uniqueRecipientsAll = new Set<string>();
    const reasonCounts = new Map<string, number>();
    const timeBuckets = new Map<string, {claimed: number; rejected: number}>();
    const cmpRecipients = new Map<string, Set<string>>();
    const cmpRejections = new Map<string, number>();

    for (const log of claimLogs) {
      const dayKey = (log.created_at ?? '').slice(0, 10) || 'unknown';
      const bucket = timeBuckets.get(dayKey) ?? {claimed: 0, rejected: 0};
      if (log.outcome === 'claimed') {
        totalSuccessfulClaims += 1;
        bucket.claimed += 1;
        if (log.minecraft_uuid) {
          uniqueRecipientsAll.add(log.minecraft_uuid);
          const s = cmpRecipients.get(log.campaign_id) ?? new Set<string>();
          s.add(log.minecraft_uuid);
          cmpRecipients.set(log.campaign_id, s);
        }
      } else {
        totalRejectedClaims += 1;
        bucket.rejected += 1;
        const rKey = log.rejection_reason || 'unknown';
        reasonCounts.set(rKey, (reasonCounts.get(rKey) ?? 0) + 1);
        cmpRejections.set(log.campaign_id, (cmpRejections.get(log.campaign_id) ?? 0) + 1);
      }
      timeBuckets.set(dayKey, bucket);
    }

    const claimsOverTime = Array.from(timeBuckets.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(-30)
      .map(([date, vals]) => ({date, claimed: vals.claimed, rejected: vals.rejected}));

    const rejectionReasons = Array.from(reasonCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([reason, count]) => ({
        reason,
        label:
          CLAIM_REJECTION_LABELS[reason as ClaimRejectionReason] ??
          reason.replace(/_/g, ' '),
        count,
      }));

    const campaignPerformance = campaigns.map((cmp) => {
      const mapped = mapStaffCampaignRow(cmp, nowMs);
      const fillRatePercent =
        mapped.maxTotalClaims && mapped.maxTotalClaims > 0
          ? Math.min(100, Math.round((mapped.claimedCount / mapped.maxTotalClaims) * 100))
          : null;
      return {
        campaignId: mapped.id,
        name: mapped.name,
        cosmeticId: mapped.cosmeticId,
        cosmeticName: mapped.cosmeticName ?? mapped.cosmeticId,
        status: mapped.status,
        effectiveStatus: mapped.effectiveStatus,
        maxTotalClaims: mapped.maxTotalClaims,
        claimedCount: mapped.claimedCount,
        remainingCount: mapped.remainingCount,
        uniqueRecipients: cmpRecipients.get(mapped.id)?.size ?? 0,
        rejectedCount: cmpRejections.get(mapped.id) ?? 0,
        startsAtIso: mapped.startsAtIso,
        endsAtIso: mapped.endsAtIso,
        fillRatePercent,
      };
    });

    const cosmeticOwnership = cosmetics
      .map((c) => ({
        cosmeticId: c.id,
        name: c.name,
        category: c.category,
        isPublished: toBool(c.is_published),
        isArchived: toBool(c.is_archived),
        ownedCount: ownedMap.get(c.id) ?? 0,
        purchasesCount: Math.max(0, Number(c.purchases_count ?? 0)),
        claimsCount: Math.max(0, Number(c.claims_count ?? 0)),
        maxTotalPurchases:
          c.max_total_purchases === null || c.max_total_purchases === undefined
            ? null
            : Number(c.max_total_purchases),
        maxTotalClaims:
          c.max_total_claims === null || c.max_total_claims === undefined
            ? null
            : Number(c.max_total_claims),
      }))
      .sort((a, b) => b.ownedCount - a.ownedCount || a.name.localeCompare(b.name));

    return {
      totals: {
        totalCosmetics: cosmetics.length,
        publishedCosmetics,
        draftCosmetics,
        archivedCosmetics,
        activeCampaigns,
        pausedCampaigns,
        totalSuccessfulClaims,
        totalRejectedClaims,
        uniqueClaimRecipients: uniqueRecipientsAll.size,
        totalOwnedRecords,
      },
      claimsOverTime,
      rejectionReasons,
      campaignPerformance,
      cosmeticOwnership,
    };
  } catch (err) {
    if (isMissingTableError(err)) return empty;
    throw err;
  }
}

export async function listCosmeticChangeHistory(
  db: MapleDatabase,
  options: {cosmeticId?: string; campaignId?: string; limit?: number} = {},
): Promise<CosmeticChangeHistoryDto[]> {
  const limit = Math.max(1, Math.min(200, Math.round(options.limit ?? 100)));
  const clauses: string[] = [];
  const params: (string | number)[] = [];
  if (options.cosmeticId?.trim()) {
    params.push(options.cosmeticId.trim());
    clauses.push(`h.cosmetic_id = $${params.length}`);
  }
  if (options.campaignId?.trim()) {
    params.push(options.campaignId.trim());
    clauses.push(`h.campaign_id = $${params.length}`);
  }
  params.push(limit);
  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  try {
    const rows = await db.queryAll<{
      id: string;
      cosmetic_id: string | null;
      cosmetic_name: string | null;
      campaign_id: string | null;
      campaign_name: string | null;
      actor_user_id: string | null;
      actor_handle: string;
      action_type: string;
      summary: string;
      changes_json: string | null;
      created_at: string;
    }>(
      `SELECT h.*,
              s.name AS cosmetic_name,
              c.name AS campaign_name
       FROM cosmetic_change_history h
       LEFT JOIN store_cosmetic_catalog s ON s.id = h.cosmetic_id
       LEFT JOIN cosmetic_claim_campaigns c ON c.id = h.campaign_id
       ${where}
       ORDER BY h.created_at DESC
       LIMIT $${params.length}`,
      params,
    );
    return rows.map((r) => {
      let changes: CosmeticChangeDiffEntry[] = [];
      if (r.changes_json) {
        try {
          const parsed = JSON.parse(r.changes_json) as unknown;
          if (Array.isArray(parsed)) changes = parsed as CosmeticChangeDiffEntry[];
        } catch {
          changes = [];
        }
      }
      return {
        id: r.id,
        cosmeticId: r.cosmetic_id,
        cosmeticName: r.cosmetic_name,
        campaignId: r.campaign_id,
        campaignName: r.campaign_name,
        actorUserId: r.actor_user_id,
        actorHandle: r.actor_handle,
        actionType: r.action_type,
        summary: r.summary,
        changes,
        createdAtIso: r.created_at,
      };
    });
  } catch (err) {
    if (isMissingTableError(err)) return [];
    throw err;
  }
}
