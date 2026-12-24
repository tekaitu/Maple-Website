import type {CosmeticAnimationMetadataDto} from './bbmodel.ts';

export type CosmeticAvailabilityMode = 'unlimited' | 'limited';
export type CosmeticOwnershipDurationType = 'permanent' | 'time_limited';
export type CosmeticPriceCurrency = 'LEAF' | 'USD' | 'FREE';
export type CosmeticLifecycleStatus = 'draft' | 'scheduled' | 'published' | 'ended' | 'archived';

export type CampaignStatus = 'draft' | 'active' | 'paused' | 'closed' | 'ended';
export type CampaignVisibility = 'public' | 'targeted';

export type ClaimRejectionReason =
  | 'not_authenticated'
  | 'minecraft_unverified'
  | 'campaign_not_found'
  | 'campaign_paused'
  | 'campaign_not_started'
  | 'campaign_ended'
  | 'campaign_closed'
  | 'capacity_reached'
  | 'already_claimed'
  | 'per_account_limit_reached'
  | 'role_required'
  | 'maple_plus_required'
  | 'targeted_ineligible'
  | 'cosmetic_unavailable'
  | 'cosmetic_disabled'
  | 'claim_window_closed';

export const CLAIM_REJECTION_LABELS: Record<ClaimRejectionReason, string> = {
  not_authenticated: 'Sign in required to claim this cosmetic.',
  minecraft_unverified: 'Link and verify your Minecraft account via Microsoft first.',
  campaign_not_found: 'No active free claim campaign exists for this cosmetic.',
  campaign_paused: 'This claim campaign is temporarily paused.',
  campaign_not_started: 'This claim campaign has not started yet.',
  campaign_ended: 'This claim campaign has ended.',
  campaign_closed: 'This claim campaign is closed.',
  capacity_reached: 'All free claims for this campaign have been claimed.',
  already_claimed: 'You have already claimed this cosmetic.',
  per_account_limit_reached: 'You have reached the claim limit for your account.',
  role_required: 'Your account does not have the required role for this claim.',
  maple_plus_required: 'An active Maple+ membership is required for this claim.',
  targeted_ineligible: 'This targeted campaign is not available for your account.',
  cosmetic_unavailable: 'This cosmetic is currently unavailable.',
  cosmetic_disabled: 'Claims are currently disabled for this cosmetic.',
  claim_window_closed: 'The claim window for this cosmetic is closed.',
};

export interface CosmeticManagementFields {
  isFree?: boolean;
  priceCurrency?: CosmeticPriceCurrency;
  promoPriceShards?: number | null;
  promoPriceUsdCents?: number | null;
  promoStartsAtIso?: string | null;
  promoEndsAtIso?: string | null;
  purchaseEnabled?: boolean;
  giftable?: boolean;
  availabilityMode?: CosmeticAvailabilityMode;
  maxTotalPurchases?: number | null;
  purchasesCount?: number;
  maxPurchasesPerAccount?: number;
  maxTotalClaims?: number | null;
  claimsCount?: number;
  autoCloseAtLimit?: boolean;
  manuallyDisabled?: boolean;
  publishStartsAtIso?: string | null;
  publishEndsAtIso?: string | null;
  claimStartsAtIso?: string | null;
  claimEndsAtIso?: string | null;
  equippable?: boolean;
  allowDuplicateOwnership?: boolean;
  ownershipDurationType?: CosmeticOwnershipDurationType;
  ownershipDurationDays?: number | null;
  retainAfterCampaignEnd?: boolean;
  staffNotes?: string;
}

export interface CosmeticCampaignEligibilityRules {
  allowedRoles?: string[];
  allowedMinecraftUuids?: string[];
}

export interface PublicCampaignSummaryDto {
  id: string;
  cosmeticId: string;
  name: string;
  description: string;
  status: CampaignStatus;
  effectiveStatus: 'upcoming' | 'active' | 'paused' | 'sold_out' | 'ended' | 'closed' | 'draft';
  visibility: CampaignVisibility;
  maxTotalClaims: number | null;
  claimedCount: number;
  remainingCount: number | null;
  perAccountLimit: number;
  startsAtIso: string | null;
  endsAtIso: string | null;
  autoCloseAtLimit: boolean;
  requiredRole: string | null;
  requireVerifiedMinecraft: boolean;
  requireMaplePlus: boolean;
  retainAfterEnd: boolean;
  emergencyPaused: boolean;
  userEligible?: boolean;
  userAlreadyClaimed?: boolean;
  userRejectionReason?: ClaimRejectionReason | null;
  userRejectionMessage?: string | null;
}

export interface StaffCampaignDto extends PublicCampaignSummaryDto {
  eligibilityRules: CosmeticCampaignEligibilityRules;
  pausedReason: string | null;
  createdByUserId: string | null;
  updatedByUserId: string | null;
  createdAtIso: string;
  updatedAtIso: string;
  cosmeticName?: string;
  cosmeticSlug?: string;
  cosmeticCategory?: string;
  cosmeticThumbnailUrl?: string | null;
}

export interface CosmeticChangeDiffEntry {
  field: string;
  before: unknown;
  after: unknown;
}

export interface CosmeticChangeHistoryDto {
  id: string;
  cosmeticId: string | null;
  cosmeticName?: string | null;
  campaignId: string | null;
  campaignName?: string | null;
  actorUserId: string | null;
  actorHandle: string;
  actionType: string;
  summary: string;
  changes: CosmeticChangeDiffEntry[];
  createdAtIso: string;
}

export interface CosmeticAnalyticsSummaryDto {
  totals: {
    totalCosmetics: number;
    publishedCosmetics: number;
    draftCosmetics: number;
    archivedCosmetics: number;
    activeCampaigns: number;
    pausedCampaigns: number;
    totalSuccessfulClaims: number;
    totalRejectedClaims: number;
    uniqueClaimRecipients: number;
    totalOwnedRecords: number;
  };
  claimsOverTime: {date: string; claimed: number; rejected: number}[];
  rejectionReasons: {reason: string; label: string; count: number}[];
  campaignPerformance: {
    campaignId: string;
    name: string;
    cosmeticId: string;
    cosmeticName: string;
    status: CampaignStatus;
    effectiveStatus: PublicCampaignSummaryDto['effectiveStatus'];
    maxTotalClaims: number | null;
    claimedCount: number;
    remainingCount: number | null;
    uniqueRecipients: number;
    rejectedCount: number;
    startsAtIso: string | null;
    endsAtIso: string | null;
    fillRatePercent: number | null;
  }[];
  cosmeticOwnership: {
    cosmeticId: string;
    name: string;
    category: string;
    isPublished: boolean;
    isArchived: boolean;
    ownedCount: number;
    purchasesCount: number;
    claimsCount: number;
    maxTotalPurchases: number | null;
    maxTotalClaims: number | null;
  }[];
}

export type CosmeticFieldErrorMap = Record<string, string>;

export function parseIsoDateOrNull(raw: unknown): {ok: true; value: string | null} | {ok: false; error: string} {
  if (raw === undefined || raw === null || raw === '') {
    return {ok: true, value: null};
  }
  if (typeof raw !== 'string') {
    return {ok: false, error: 'Must be a valid date/time string.'};
  }
  const trimmed = raw.trim();
  if (!trimmed) return {ok: true, value: null};
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) {
    return {ok: false, error: 'Invalid date/time format.'};
  }
  return {ok: true, value: new Date(ms).toISOString()};
}

export function parseNonNegativeInt(
  raw: unknown,
  label: string,
  options: {max?: number; allowNull?: boolean} = {},
): {ok: true; value: number | null} | {ok: false; error: string} {
  const max = options.max ?? 10_000_000;
  if (raw === null || raw === undefined || raw === '') {
    if (options.allowNull) return {ok: true, value: null};
    return {ok: false, error: `${label} must be a whole number.`};
  }
  const num = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 0 || num > max) {
    return {ok: false, error: `${label} must be a whole number between 0 and ${max.toLocaleString()}.`};
  }
  return {ok: true, value: num};
}

export function parsePositiveIntOrNull(
  raw: unknown,
  label: string,
  max = 10_000_000,
): {ok: true; value: number | null} | {ok: false; error: string} {
  if (raw === null || raw === undefined || raw === '') {
    return {ok: true, value: null};
  }
  const num = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 1 || num > max) {
    return {ok: false, error: `${label} must be a whole number between 1 and ${max.toLocaleString()}.`};
  }
  return {ok: true, value: num};
}

export function computeEffectivePrice(
  item: {
    isFree?: boolean;
    priceShards: number;
    priceUsdCents: number | null;
    promoPriceShards?: number | null;
    promoPriceUsdCents?: number | null;
    promoStartsAtIso?: string | null;
    promoEndsAtIso?: string | null;
  },
  nowMs = Date.now(),
): {
  effectiveShards: number;
  effectiveUsdCents: number | null;
  promoActive: boolean;
} {
  if (item.isFree) {
    return {effectiveShards: 0, effectiveUsdCents: null, promoActive: false};
  }
  const startOk = !item.promoStartsAtIso || Date.parse(item.promoStartsAtIso) <= nowMs;
  const endOk = !item.promoEndsAtIso || Date.parse(item.promoEndsAtIso) > nowMs;
  const hasPromoPrice =
    (item.promoPriceShards !== null && item.promoPriceShards !== undefined) ||
    (item.promoPriceUsdCents !== null && item.promoPriceUsdCents !== undefined);
  const promoActive = Boolean(hasPromoPrice && startOk && endOk);

  return {
    effectiveShards:
      promoActive && item.promoPriceShards !== null && item.promoPriceShards !== undefined
        ? Math.max(0, Math.round(item.promoPriceShards))
        : Math.max(0, Math.round(item.priceShards)),
    effectiveUsdCents:
      promoActive && item.promoPriceUsdCents !== null && item.promoPriceUsdCents !== undefined
        ? Math.max(0, Math.round(item.promoPriceUsdCents))
        : item.priceUsdCents,
    promoActive,
  };
}

export function computeCosmeticLifecycleStatus(
  item: {
    isPublished: boolean;
    isArchived?: boolean;
    publishStartsAtIso?: string | null;
    publishEndsAtIso?: string | null;
  },
  nowMs = Date.now(),
): CosmeticLifecycleStatus {
  if (item.isArchived) return 'archived';
  if (!item.isPublished) return 'draft';
  if (item.publishStartsAtIso && Date.parse(item.publishStartsAtIso) > nowMs) {
    return 'scheduled';
  }
  if (item.publishEndsAtIso && Date.parse(item.publishEndsAtIso) <= nowMs) {
    return 'ended';
  }
  return 'published';
}

export function isCosmeticPurchaseAvailable(
  item: {
    isPublished: boolean;
    isArchived?: boolean;
    manuallyDisabled?: boolean;
    purchaseEnabled?: boolean;
    availabilityMode?: CosmeticAvailabilityMode;
    maxTotalPurchases?: number | null;
    purchasesCount?: number;
    publishStartsAtIso?: string | null;
    publishEndsAtIso?: string | null;
  },
  nowMs = Date.now(),
): {ok: true} | {ok: false; reason: string} {
  if (item.isArchived) return {ok: false, reason: 'This cosmetic has been archived.'};
  if (!item.isPublished) return {ok: false, reason: 'This cosmetic is not published yet.'};
  if (item.manuallyDisabled) return {ok: false, reason: 'This cosmetic is temporarily unavailable.'};
  if (item.purchaseEnabled === false) return {ok: false, reason: 'Purchases are currently disabled for this item.'};
  if (item.publishStartsAtIso && Date.parse(item.publishStartsAtIso) > nowMs) {
    return {ok: false, reason: 'This cosmetic is scheduled to release soon.'};
  }
  if (item.publishEndsAtIso && Date.parse(item.publishEndsAtIso) <= nowMs) {
    return {ok: false, reason: 'The availability window for this cosmetic has ended.'};
  }
  if (
    item.maxTotalPurchases !== null &&
    item.maxTotalPurchases !== undefined &&
    (item.purchasesCount ?? 0) >= item.maxTotalPurchases
  ) {
    return {ok: false, reason: 'This limited cosmetic is sold out.'};
  }
  return {ok: true};
}

export function computeEffectiveCampaignStatus(
  campaign: {
    status: CampaignStatus;
    emergencyPaused?: boolean;
    startsAtIso?: string | null;
    endsAtIso?: string | null;
    maxTotalClaims?: number | null;
    claimedCount: number;
  },
  nowMs = Date.now(),
): PublicCampaignSummaryDto['effectiveStatus'] {
  if (campaign.emergencyPaused || campaign.status === 'paused') return 'paused';
  if (campaign.status === 'draft') return 'draft';
  if (campaign.status === 'closed') return 'closed';
  if (campaign.status === 'ended') return 'ended';
  if (campaign.endsAtIso && Date.parse(campaign.endsAtIso) <= nowMs) return 'ended';
  if (
    campaign.maxTotalClaims !== null &&
    campaign.maxTotalClaims !== undefined &&
    campaign.claimedCount >= campaign.maxTotalClaims
  ) {
    return 'sold_out';
  }
  if (campaign.startsAtIso && Date.parse(campaign.startsAtIso) > nowMs) return 'upcoming';
  return 'active';
}

export function evaluateClaimEligibility(
  campaign: {
    status: CampaignStatus;
    emergencyPaused?: boolean;
    visibility: CampaignVisibility;
    startsAtIso?: string | null;
    endsAtIso?: string | null;
    maxTotalClaims?: number | null;
    claimedCount: number;
    perAccountLimit: number;
    requiredRole?: string | null;
    requireVerifiedMinecraft: boolean;
    requireMaplePlus: boolean;
    eligibilityRules?: CosmeticCampaignEligibilityRules;
  },
  cosmetic: {
    isPublished: boolean;
    isArchived?: boolean;
    manuallyDisabled?: boolean;
    maxTotalClaims?: number | null;
    claimsCount?: number;
    claimStartsAtIso?: string | null;
    claimEndsAtIso?: string | null;
  },
  viewer: {
    authenticated: boolean;
    role?: string | null;
    minecraftVerified: boolean;
    minecraftUuid?: string | null;
    maplePlusActive: boolean;
    existingClaimsForCampaign: number;
  },
  nowMs = Date.now(),
): {eligible: true} | {eligible: false; reason: ClaimRejectionReason; message: string} {
  const reject = (reason: ClaimRejectionReason) => ({
    eligible: false as const,
    reason,
    message: CLAIM_REJECTION_LABELS[reason],
  });

  if (cosmetic.isArchived || !cosmetic.isPublished) return reject('cosmetic_unavailable');
  if (cosmetic.manuallyDisabled) return reject('cosmetic_disabled');
  if (cosmetic.claimStartsAtIso && Date.parse(cosmetic.claimStartsAtIso) > nowMs) {
    return reject('claim_window_closed');
  }
  if (cosmetic.claimEndsAtIso && Date.parse(cosmetic.claimEndsAtIso) <= nowMs) {
    return reject('claim_window_closed');
  }
  if (
    cosmetic.maxTotalClaims !== null &&
    cosmetic.maxTotalClaims !== undefined &&
    (cosmetic.claimsCount ?? 0) >= cosmetic.maxTotalClaims
  ) {
    return reject('capacity_reached');
  }

  if (campaign.emergencyPaused || campaign.status === 'paused') return reject('campaign_paused');
  if (campaign.status === 'draft') return reject('campaign_not_started');
  if (campaign.status === 'closed') return reject('campaign_closed');
  if (campaign.status === 'ended') return reject('campaign_ended');
  if (campaign.startsAtIso && Date.parse(campaign.startsAtIso) > nowMs) {
    return reject('campaign_not_started');
  }
  if (campaign.endsAtIso && Date.parse(campaign.endsAtIso) <= nowMs) {
    return reject('campaign_ended');
  }
  if (
    campaign.maxTotalClaims !== null &&
    campaign.maxTotalClaims !== undefined &&
    campaign.claimedCount >= campaign.maxTotalClaims
  ) {
    return reject('capacity_reached');
  }

  if (!viewer.authenticated) return reject('not_authenticated');
  if (campaign.requireVerifiedMinecraft && !viewer.minecraftVerified) {
    return reject('minecraft_unverified');
  }
  if (viewer.existingClaimsForCampaign >= Math.max(1, campaign.perAccountLimit)) {
    return reject(viewer.existingClaimsForCampaign > 0 ? 'already_claimed' : 'per_account_limit_reached');
  }

  const requiredRole = campaign.requiredRole?.trim().toLowerCase() || null;
  const viewerRole = viewer.role?.trim().toLowerCase() || '';
  if (requiredRole && viewerRole !== requiredRole) {
    const allowedRoles = (campaign.eligibilityRules?.allowedRoles ?? []).map((r) => r.trim().toLowerCase());
    if (!allowedRoles.includes(viewerRole)) {
      return reject('role_required');
    }
  }
  if (campaign.requireMaplePlus && !viewer.maplePlusActive) {
    return reject('maple_plus_required');
  }

  if (campaign.visibility === 'targeted') {
    const allowedUuids = new Set(
      (campaign.eligibilityRules?.allowedMinecraftUuids ?? []).map((u) =>
        u.replace(/-/g, '').trim().toLowerCase(),
      ),
    );
    const allowedRoles = new Set(
      (campaign.eligibilityRules?.allowedRoles ?? []).map((r) => r.trim().toLowerCase()),
    );
    const normUuid = (viewer.minecraftUuid ?? '').replace(/-/g, '').trim().toLowerCase();
    const matchesUuid = normUuid.length > 0 && allowedUuids.has(normUuid);
    const matchesRole = viewerRole.length > 0 && allowedRoles.has(viewerRole);
    if (!matchesUuid && !matchesRole) {
      return reject('targeted_ineligible');
    }
  }

  return {eligible: true};
}

export function buildCosmeticChangeDiff(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  trackedFields: string[],
): CosmeticChangeDiffEntry[] {
  const diff: CosmeticChangeDiffEntry[] = [];
  for (const field of trackedFields) {
    const bVal = before[field] ?? null;
    const aVal = after[field] ?? null;
    const bKey = JSON.stringify(bVal);
    const aKey = JSON.stringify(aVal);
    if (bKey !== aKey) {
      diff.push({field, before: bVal, after: aVal});
    }
  }
  return diff;
}

export function validateSchedulePair(
  startsAtIso: string | null | undefined,
  endsAtIso: string | null | undefined,
  startFieldKey: string,
  endFieldKey: string,
  label: string,
  errors: CosmeticFieldErrorMap,
): void {
  if (startsAtIso && endsAtIso) {
    const s = Date.parse(startsAtIso);
    const e = Date.parse(endsAtIso);
    if (Number.isFinite(s) && Number.isFinite(e) && e <= s) {
      errors[endFieldKey] = `${label} end date must be after the start date.`;
      if (!errors[startFieldKey]) {
        errors[startFieldKey] = `${label} start date must be before the end date.`;
      }
    }
  }
}

export function validateAnimationMetadataDraft(raw: {
  frameWidth?: string;
  frameHeight?: string;
  frameCount?: string;
  frameTimeMs?: string;
}):
  | {ok: true; value: CosmeticAnimationMetadataDto | null}
  | {ok: false; fieldErrors: CosmeticFieldErrorMap} {
  const fwRaw = (raw.frameWidth ?? '').trim();
  const fhRaw = (raw.frameHeight ?? '').trim();
  const fcRaw = (raw.frameCount ?? '').trim();
  const ftRaw = (raw.frameTimeMs ?? '').trim();

  if (!fwRaw && !fhRaw && !fcRaw && !ftRaw) {
    return {ok: true, value: null};
  }

  const errors: CosmeticFieldErrorMap = {};
  const fw = Number(fwRaw);
  const fh = Number(fhRaw);
  const fc = Number(fcRaw);
  const ft = ftRaw ? Number(ftRaw) : 120;

  if (!Number.isInteger(fw) || fw < 1 || fw > 4096) {
    errors.frameWidth = 'Frame width must be a whole number (1–4096).';
  }
  if (!Number.isInteger(fh) || fh < 1 || fh > 4096) {
    errors.frameHeight = 'Frame height must be a whole number (1–4096).';
  }
  if (!Number.isInteger(fc) || fc < 1 || fc > 256) {
    errors.frameCount = 'Frame count must be a whole number (1–256).';
  }
  if (!Number.isInteger(ft) || ft < 16 || ft > 5000) {
    errors.frameTimeMs = 'Frame time must be between 16 and 5000 ms.';
  }

  if (Object.keys(errors).length > 0) {
    return {ok: false, fieldErrors: errors};
  }

  if (fc <= 1) {
    // Explicitly clearing animation back to static.
    return {ok: true, value: null};
  }

  return {
    ok: true,
    value: {
      frameWidth: fw,
      frameHeight: fh,
      frameCount: fc,
      frameTimeMs: ft,
      loop: true,
    },
  };
}
