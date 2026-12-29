export type CosmeticVisibilityMode = 'public' | 'unlisted' | 'hidden';
export type CosmeticClaimVisibility = 'public' | 'restricted' | 'disabled';
export type CosmeticClaimEligibilityMode = 'everyone' | 'restricted';
export type CosmeticAvailabilityMode = 'unlimited' | 'limited';
export type CosmeticOwnershipDurationType = 'permanent' | 'time_limited';
export type CosmeticPriceCurrency = 'LEAF' | 'USD' | 'FREE';

export type CosmeticClaimStatus =
  | 'eligible'
  | 'owned'
  | 'requires_auth'
  | 'requires_minecraft'
  | 'requires_maple_plus'
  | 'restricted'
  | 'not_started'
  | 'ended'
  | 'limit_reached'
  | 'disabled'
  | 'not_claimable';

export type CosmeticDisplayStatus =
  | 'equipped'
  | 'owned'
  | 'free_claim'
  | 'available'
  | 'upcoming'
  | 'ended'
  | 'limit_reached'
  | 'restricted'
  | 'unavailable';

export interface CosmeticDistributionConfig {
  // Pricing & Store Listing (independent of claimability & ownership)
  isFree: boolean;
  priceCurrency: CosmeticPriceCurrency;
  priceShards: number;
  priceUsdCents: number | null;
  purchaseEnabled: boolean;
  storeListed: boolean;
  giftable: boolean;
  tebexPackageId?: string | null;
  availabilityMode: CosmeticAvailabilityMode;
  maxTotalPurchases: number | null;
  purchasesCount: number;
  maxPurchasesPerAccount: number;

  // Visibility & Global Availability
  isPublished: boolean;
  isArchived: boolean;
  visibilityMode: CosmeticVisibilityMode;
  manuallyDisabled: boolean;
  publishStartsAtIso: string | null;
  publishEndsAtIso: string | null;

  // Direct Free Claim & Distribution Rules (independent of Store & Tebex)
  claimEnabled: boolean;
  claimVisibility: CosmeticClaimVisibility;
  claimEligibilityMode: CosmeticClaimEligibilityMode;
  claimRequireVerifiedMinecraft: boolean;
  claimRequireMaplePlus: boolean;
  claimAllowedRoles: string[];
  claimAllowedUserIds: string[];
  claimAllowedMinecraftUuids: string[];
  maxTotalClaims: number | null;
  claimsCount: number;
  maxClaimsPerAccount: number;
  autoCloseAtLimit: boolean;
  autoGrantEnabled: boolean;
  claimStartsAtIso: string | null;
  claimEndsAtIso: string | null;

  // Ownership & Equip State
  equippable: boolean;
  ownershipDurationType: CosmeticOwnershipDurationType;
  ownershipDurationDays: number | null;
  staffNotes: string;
}

export interface CosmeticCampaignLike {
  id: string;
  name?: string;
  status: 'draft' | 'active' | 'paused' | 'closed' | 'ended';
  emergencyPaused?: boolean;
  visibility: 'public' | 'targeted';
  startsAtIso?: string | null;
  endsAtIso?: string | null;
  maxTotalClaims?: number | null;
  claimedCount: number;
  perAccountLimit: number;
  requiredRole?: string | null;
  requireVerifiedMinecraft: boolean;
  requireMaplePlus: boolean;
  eligibilityRules?: {
    allowedRoles?: string[];
    allowedUserIds?: string[];
    allowedMinecraftUuids?: string[];
  };
}

export interface CosmeticViewerContext {
  authenticated: boolean;
  userId?: string | null;
  role?: string | null;
  roles?: string[];
  minecraftVerified: boolean;
  minecraftUuid?: string | null;
  maplePlusActive: boolean;
  owned: boolean;
  equipped: boolean;
  existingClaimsForCosmetic?: number;
  existingClaimsForCampaign?: number;
}

export interface CosmeticAvailabilitySnapshot {
  isFree: boolean;
  isStoreListed: boolean;
  isVisibleInStore: boolean;
  isClaimable: boolean;
  isPurchasable: boolean;
  isAutoGrant: boolean;
  isSoldOut: boolean;
  isClaimLimitReached: boolean;
  claimsRemaining: number | null;
  purchasesRemaining: number | null;
  claimStatus: CosmeticClaimStatus;
  claimMessage: string | null;
  claimSource: 'direct' | 'campaign' | null;
  claimCampaignId: string | null;
  displayStatus: CosmeticDisplayStatus;
  displayLabel: string;
  priceLabel: string | null;
  eligibilityLabel: string;
  durationLabel: string;
  canClaimNow: boolean;
  canBuyWithShards: boolean;
  canBuyWithCheckout: boolean;
}

export const CLAIM_STATUS_MESSAGES: Record<CosmeticClaimStatus, string> = {
  eligible: 'Eligible to claim for free.',
  owned: 'You already own this cosmetic.',
  requires_auth: 'Sign in to claim this free cosmetic.',
  requires_minecraft: 'Link and verify your Minecraft account to claim this cosmetic.',
  requires_maple_plus: 'An active Maple+ membership is required to claim this cosmetic.',
  restricted: 'This cosmetic is restricted to selected players or groups.',
  not_started: 'Claims for this cosmetic have not opened yet.',
  ended: 'The claim window for this cosmetic has ended.',
  limit_reached: 'All free claims for this cosmetic have been claimed.',
  disabled: 'Claims are currently disabled by Maple administrators.',
  not_claimable: 'This cosmetic is not open for direct claiming.',
};

export function normalizeUuidCompact(raw: string | null | undefined): string {
  return (raw ?? '').replace(/-/g, '').trim().toLowerCase();
}

export function normalizeStringList(raw: unknown, opts: {lowercase?: boolean; uuid?: boolean; max?: number} = {}): string[] {
  const max = opts.max ?? 500;
  let items: unknown[] = [];
  if (Array.isArray(raw)) {
    items = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) items = parsed;
      } catch {
        items = trimmed.split(/[\n,;]+/);
      }
    } else {
      items = trimmed.split(/[\n,;]+/);
    }
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of items) {
    if (typeof entry !== 'string') continue;
    let val = entry.trim();
    if (!val) continue;
    if (opts.uuid) val = normalizeUuidCompact(val);
    else if (opts.lowercase) val = val.toLowerCase();
    if (!val || seen.has(val)) continue;
    seen.add(val);
    out.push(val);
    if (out.length >= max) break;
  }
  return out;
}

export function buildViewerRoleSet(viewer: CosmeticViewerContext): Set<string> {
  const set = new Set<string>();
  if (viewer.role && viewer.role.trim()) {
    set.add(viewer.role.trim().toLowerCase());
  }
  if (Array.isArray(viewer.roles)) {
    for (const r of viewer.roles) {
      if (typeof r === 'string' && r.trim()) {
        set.add(r.trim().toLowerCase());
      }
    }
  }
  return set;
}

export function computeExpiryIsoForDuration(
  durationType: CosmeticOwnershipDurationType,
  durationDays: number | null | undefined,
  fromMs = Date.now(),
): string | null {
  if (durationType !== 'time_limited') return null;
  const days = Number(durationDays);
  if (!Number.isFinite(days) || days <= 0) return null;
  return new Date(fromMs + Math.round(days) * 86_400_000).toISOString();
}

export function isCosmeticVisibleInPublicStore(
  cosmetic: Pick<
    CosmeticDistributionConfig,
    'isArchived' | 'isPublished' | 'storeListed' | 'visibilityMode' | 'publishStartsAtIso' | 'publishEndsAtIso'
  >,
  nowMs = Date.now(),
): boolean {
  if (cosmetic.isArchived) return false;
  if (!cosmetic.isPublished) return false;
  if (!cosmetic.storeListed) return false;
  if (cosmetic.visibilityMode !== 'public') return false;
  if (cosmetic.publishStartsAtIso) {
    const startMs = Date.parse(cosmetic.publishStartsAtIso);
    if (Number.isFinite(startMs) && startMs > nowMs) return false;
  }
  if (cosmetic.publishEndsAtIso) {
    const endMs = Date.parse(cosmetic.publishEndsAtIso);
    if (Number.isFinite(endMs) && endMs <= nowMs) return false;
  }
  return true;
}

export function formatCosmeticEligibilityLabel(
  cosmetic: Pick<
    CosmeticDistributionConfig,
    | 'claimEnabled'
    | 'claimVisibility'
    | 'claimEligibilityMode'
    | 'claimRequireVerifiedMinecraft'
    | 'claimRequireMaplePlus'
    | 'claimAllowedRoles'
    | 'claimAllowedUserIds'
    | 'claimAllowedMinecraftUuids'
  >,
): string {
  if (!cosmetic.claimEnabled || cosmetic.claimVisibility === 'disabled') {
    return 'Not claimable';
  }
  const parts: string[] = [];
  if (cosmetic.claimEligibilityMode === 'restricted' || cosmetic.claimVisibility === 'restricted') {
    const roleCount = cosmetic.claimAllowedRoles.length;
    const playerCount = cosmetic.claimAllowedUserIds.length + cosmetic.claimAllowedMinecraftUuids.length;
    if (roleCount > 0 && playerCount > 0) parts.push('Selected groups & players');
    else if (roleCount > 0) parts.push(`Roles: ${cosmetic.claimAllowedRoles.join(', ')}`);
    else if (playerCount > 0) parts.push('Selected players only');
    else parts.push('Restricted audience');
  } else {
    parts.push('Everyone');
  }
  if (cosmetic.claimRequireMaplePlus) parts.push('Maple+ required');
  if (cosmetic.claimRequireVerifiedMinecraft) parts.push('Verified Minecraft');
  return parts.join(' · ');
}

/**
 * Evaluates all 6 independent concerns (catalog, availability, pricing/store,
 * claim eligibility, ownership, and equip state) without letting store listing
 * or Tebex configuration block free distribution or claims.
 */
export function evaluateCosmeticAvailability(
  cosmetic: CosmeticDistributionConfig,
  viewer: CosmeticViewerContext,
  options: {
    activeCampaign?: CosmeticCampaignLike | null;
    tebexCheckoutConfigured?: boolean;
    tebexProductAvailable?: boolean;
    nowMs?: number;
  } = {},
): CosmeticAvailabilitySnapshot {
  const nowMs = options.nowMs ?? Date.now();
  const campaign = options.activeCampaign ?? null;

  const isFree = Boolean(cosmetic.isFree || cosmetic.priceCurrency === 'FREE');
  const isStoreListed = Boolean(cosmetic.storeListed && cosmetic.visibilityMode === 'public');
  const isVisibleInStore = isCosmeticVisibleInPublicStore(cosmetic, nowMs);

  const claimsRemaining =
    cosmetic.maxTotalClaims === null || cosmetic.maxTotalClaims === undefined
      ? null
      : Math.max(0, cosmetic.maxTotalClaims - Math.max(0, cosmetic.claimsCount));
  const isClaimLimitReached = claimsRemaining === 0;

  const purchasesRemaining =
    cosmetic.maxTotalPurchases === null || cosmetic.maxTotalPurchases === undefined
      ? null
      : Math.max(0, cosmetic.maxTotalPurchases - Math.max(0, cosmetic.purchasesCount));
  const isSoldOut = purchasesRemaining === 0;

  const durationLabel =
    cosmetic.ownershipDurationType === 'time_limited' &&
    cosmetic.ownershipDurationDays &&
    cosmetic.ownershipDurationDays > 0
      ? `${Math.round(cosmetic.ownershipDurationDays)} days`
      : 'Permanent';

  const eligibilityLabel = formatCosmeticEligibilityLabel(cosmetic);

  // Price label (strictly separates free items from missing prices!)
  const hasShards = !isFree && cosmetic.priceShards > 0;
  const hasUsd = !isFree && Boolean(cosmetic.priceUsdCents && cosmetic.priceUsdCents > 0);
  let priceLabel: string | null = null;
  if (isFree) {
    priceLabel = 'FREE';
  } else if (hasUsd && hasShards) {
    priceLabel = `$${((cosmetic.priceUsdCents ?? 0) / 100).toFixed(2)} / ${cosmetic.priceShards.toLocaleString()} Shards`;
  } else if (hasUsd) {
    priceLabel = `$${((cosmetic.priceUsdCents ?? 0) / 100).toFixed(2)}`;
  } else if (hasShards) {
    priceLabel = `${cosmetic.priceShards.toLocaleString()} Shards`;
  }

  // Evaluate direct claimability (completely independent of storeListed / Tebex!)
  let claimStatus: CosmeticClaimStatus = 'not_claimable';
  let claimSource: 'direct' | 'campaign' | null = null;
  let claimCampaignId: string | null = null;
  let claimMessage: string | null = null;

  const directClaimConfigured = Boolean(
    cosmetic.claimEnabled && cosmetic.claimVisibility !== 'disabled',
  );

  const checkAudienceMatch = (opts: {
    restricted: boolean;
    allowedRoles: string[];
    allowedUserIds: string[];
    allowedUuids: string[];
    requiredRole?: string | null;
    requireVerifiedMinecraft: boolean;
    requireMaplePlus: boolean;
    existingClaims: number;
    perAccountLimit: number;
  }): CosmeticClaimStatus | null => {
    if (!viewer.authenticated) return 'requires_auth';
    if (opts.requireVerifiedMinecraft && !viewer.minecraftVerified) return 'requires_minecraft';
    if (opts.existingClaims >= Math.max(1, opts.perAccountLimit)) return 'owned';
    if (opts.requireMaplePlus && !viewer.maplePlusActive) return 'requires_maple_plus';

    const roleSet = buildViewerRoleSet(viewer);
    const normUuid = normalizeUuidCompact(viewer.minecraftUuid);
    const userId = (viewer.userId ?? '').trim();
    const allowedRoles = opts.allowedRoles.map((r) => r.trim().toLowerCase()).filter(Boolean);
    const allowedUserIds = opts.allowedUserIds.map((id) => id.trim()).filter(Boolean);
    const allowedUuids = opts.allowedUuids.map((u) => normalizeUuidCompact(u)).filter(Boolean);

    if (opts.requiredRole && opts.requiredRole.trim()) {
      const reqRole = opts.requiredRole.trim().toLowerCase();
      if (!roleSet.has(reqRole) && !allowedRoles.some((r) => roleSet.has(r))) {
        return 'restricted';
      }
    }

    if (opts.restricted) {
      const matchesRole = allowedRoles.some((r) => roleSet.has(r));
      const matchesUser = userId.length > 0 && allowedUserIds.includes(userId);
      const matchesUuid = normUuid.length > 0 && allowedUuids.includes(normUuid);
      if (!matchesRole && !matchesUser && !matchesUuid) {
        return 'restricted';
      }
    }

    return null;
  };

  if (viewer.owned) {
    claimStatus = 'owned';
    claimMessage = CLAIM_STATUS_MESSAGES.owned;
  } else if (cosmetic.isArchived) {
    claimStatus = 'disabled';
    claimMessage = 'This cosmetic has been archived.';
  } else if (cosmetic.manuallyDisabled) {
    claimStatus = 'disabled';
    claimMessage = CLAIM_STATUS_MESSAGES.disabled;
  } else if (directClaimConfigured && isFree) {
    claimSource = 'direct';
    const startMs = cosmetic.claimStartsAtIso ? Date.parse(cosmetic.claimStartsAtIso) : NaN;
    const endMs = cosmetic.claimEndsAtIso ? Date.parse(cosmetic.claimEndsAtIso) : NaN;
    if (Number.isFinite(startMs) && startMs > nowMs) {
      claimStatus = 'not_started';
      claimMessage = CLAIM_STATUS_MESSAGES.not_started;
    } else if (Number.isFinite(endMs) && endMs <= nowMs) {
      claimStatus = 'ended';
      claimMessage = CLAIM_STATUS_MESSAGES.ended;
    } else if (isClaimLimitReached) {
      claimStatus = 'limit_reached';
      claimMessage = CLAIM_STATUS_MESSAGES.limit_reached;
    } else {
      const restriction = checkAudienceMatch({
        restricted:
          cosmetic.claimEligibilityMode === 'restricted' ||
          cosmetic.claimVisibility === 'restricted',
        allowedRoles: cosmetic.claimAllowedRoles,
        allowedUserIds: cosmetic.claimAllowedUserIds,
        allowedUuids: cosmetic.claimAllowedMinecraftUuids,
        requireVerifiedMinecraft: cosmetic.claimRequireVerifiedMinecraft,
        requireMaplePlus: cosmetic.claimRequireMaplePlus,
        existingClaims: viewer.existingClaimsForCosmetic ?? 0,
        perAccountLimit: Math.max(1, cosmetic.maxClaimsPerAccount || 1),
      });
      if (restriction) {
        claimStatus = restriction;
        claimMessage = CLAIM_STATUS_MESSAGES[restriction];
      } else {
        claimStatus = 'eligible';
        claimMessage = null;
      }
    }
  } else if (campaign) {
    claimSource = 'campaign';
    claimCampaignId = campaign.id;
    const startMs = campaign.startsAtIso ? Date.parse(campaign.startsAtIso) : NaN;
    const endMs = campaign.endsAtIso ? Date.parse(campaign.endsAtIso) : NaN;
    const campRemaining =
      campaign.maxTotalClaims === null || campaign.maxTotalClaims === undefined
        ? null
        : Math.max(0, campaign.maxTotalClaims - Math.max(0, campaign.claimedCount));
    if (campaign.emergencyPaused || campaign.status === 'paused' || campaign.status === 'closed') {
      claimStatus = 'disabled';
      claimMessage = 'This free claim campaign is paused or closed.';
    } else if (campaign.status === 'draft' || (Number.isFinite(startMs) && startMs > nowMs)) {
      claimStatus = 'not_started';
      claimMessage = CLAIM_STATUS_MESSAGES.not_started;
    } else if (campaign.status === 'ended' || (Number.isFinite(endMs) && endMs <= nowMs)) {
      claimStatus = 'ended';
      claimMessage = CLAIM_STATUS_MESSAGES.ended;
    } else if (campRemaining === 0 || isClaimLimitReached) {
      claimStatus = 'limit_reached';
      claimMessage = CLAIM_STATUS_MESSAGES.limit_reached;
    } else {
      const restriction = checkAudienceMatch({
        restricted: campaign.visibility === 'targeted',
        allowedRoles: campaign.eligibilityRules?.allowedRoles ?? [],
        allowedUserIds: campaign.eligibilityRules?.allowedUserIds ?? [],
        allowedUuids: campaign.eligibilityRules?.allowedMinecraftUuids ?? [],
        requiredRole: campaign.requiredRole,
        requireVerifiedMinecraft: campaign.requireVerifiedMinecraft,
        requireMaplePlus: campaign.requireMaplePlus,
        existingClaims: viewer.existingClaimsForCampaign ?? 0,
        perAccountLimit: Math.max(1, campaign.perAccountLimit || 1),
      });
      if (restriction) {
        claimStatus = restriction;
        claimMessage = CLAIM_STATUS_MESSAGES[restriction];
      } else {
        claimStatus = 'eligible';
        claimMessage = null;
      }
    }
  } else {
    claimStatus = 'not_claimable';
    claimMessage = isFree
      ? 'This free cosmetic is distributed by administrators only (direct claiming is turned off).'
      : null;
  }

  const isClaimable =
    !viewer.owned &&
    !cosmetic.isArchived &&
    !cosmetic.manuallyDisabled &&
    ((directClaimConfigured && isFree) || Boolean(campaign && campaign.status === 'active' && !campaign.emergencyPaused)) &&
    claimStatus !== 'ended' &&
    claimStatus !== 'not_started' &&
    claimStatus !== 'limit_reached' &&
    claimStatus !== 'disabled' &&
    claimStatus !== 'not_claimable';

  const canClaimNow = isClaimable && claimStatus === 'eligible';

  // Evaluate paid purchase eligibility independently of free claiming
  const publishWindowOpen =
    (!cosmetic.publishStartsAtIso || Date.parse(cosmetic.publishStartsAtIso) <= nowMs) &&
    (!cosmetic.publishEndsAtIso || Date.parse(cosmetic.publishEndsAtIso) > nowMs);

  const isPurchasable = Boolean(
    !isFree &&
      !viewer.owned &&
      !cosmetic.isArchived &&
      !cosmetic.manuallyDisabled &&
      cosmetic.purchaseEnabled &&
      publishWindowOpen &&
      !isSoldOut,
  );

  const canBuyWithShards = isPurchasable && hasShards;
  const canBuyWithCheckout = Boolean(
    isPurchasable &&
      options.tebexCheckoutConfigured &&
      (options.tebexProductAvailable ?? Boolean(cosmetic.tebexPackageId)),
  );

  // Unified display status — NEVER labels a free claimable cosmetic as "Unavailable"!
  let displayStatus: CosmeticDisplayStatus = 'unavailable';
  let displayLabel = 'Unavailable';

  if (viewer.owned) {
    displayStatus = viewer.equipped ? 'equipped' : 'owned';
    displayLabel = viewer.equipped ? 'Equipped' : 'Owned';
  } else if (isClaimable && (claimStatus === 'eligible' || claimStatus === 'requires_auth' || claimStatus === 'requires_minecraft')) {
    displayStatus = 'free_claim';
    displayLabel = 'Free';
  } else if (canBuyWithShards || canBuyWithCheckout) {
    displayStatus = 'available';
    displayLabel = 'Available';
  } else if (claimStatus === 'requires_maple_plus' || claimStatus === 'restricted') {
    displayStatus = 'restricted';
    displayLabel = claimStatus === 'requires_maple_plus' ? 'Maple+ Only' : 'Restricted';
  } else if (claimStatus === 'not_started') {
    displayStatus = 'upcoming';
    displayLabel = 'Starts Soon';
  } else if (claimStatus === 'ended') {
    displayStatus = 'ended';
    displayLabel = 'Ended';
  } else if (claimStatus === 'limit_reached' || isSoldOut) {
    displayStatus = 'limit_reached';
    displayLabel = isSoldOut && !isFree ? 'Sold Out' : 'Limit Reached';
  } else if (isFree && !directClaimConfigured && !campaign) {
    displayStatus = 'restricted';
    displayLabel = 'Grant Only';
  }

  return {
    isFree,
    isStoreListed,
    isVisibleInStore,
    isClaimable,
    isPurchasable,
    isAutoGrant: Boolean(isFree && cosmetic.autoGrantEnabled && !cosmetic.isArchived && !cosmetic.manuallyDisabled),
    isSoldOut,
    isClaimLimitReached,
    claimsRemaining,
    purchasesRemaining,
    claimStatus,
    claimMessage,
    claimSource,
    claimCampaignId,
    displayStatus,
    displayLabel,
    priceLabel,
    eligibilityLabel,
    durationLabel,
    canClaimNow,
    canBuyWithShards,
    canBuyWithCheckout,
  };
}
