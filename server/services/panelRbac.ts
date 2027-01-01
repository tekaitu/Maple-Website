import type {NextFunction, Response} from 'express';
import type {MapleUserRole} from './accountRepo.ts';
import type {AuthedRequest} from '../routes/authRoutes.ts';

export interface PanelActor {
  userId: string;
  handle: string;
  role: MapleUserRole;
}

export type PanelPermission =
  | 'panel.access'
  | 'players.moderate'
  | 'players.economy.adjust'
  | 'players.economy.clear'
  | 'players.entitlements.manage'
  | 'players.role.manage'
  | 'players.delete'
  | 'payments.read'
  | 'payments.manage'
  | 'store.packages.manage'
  | 'cosmetics.manage'
  | 'cosmetics.pricing.manage'
  | 'cosmetics.campaigns.manage'
  | 'cosmetics.grants.manage'
  | 'cosmetics.delete'
  | 'rewards.blacklist.manage'
  | 'announcements.manage';

const PERMISSION_ROLES: Readonly<Record<PanelPermission, readonly MapleUserRole[]>> = {
  'panel.access': ['moderator', 'staff', 'admin'],
  'players.moderate': ['moderator', 'staff', 'admin'],
  'players.economy.adjust': ['admin'],
  'players.economy.clear': ['admin'],
  'players.entitlements.manage': ['admin'],
  'players.role.manage': ['admin'],
  'players.delete': ['admin'],
  'payments.read': ['staff', 'admin'],
  'payments.manage': ['admin'],
  'store.packages.manage': ['admin'],
  'cosmetics.manage': ['staff', 'admin'],
  'cosmetics.pricing.manage': ['admin'],
  'cosmetics.campaigns.manage': ['admin'],
  'cosmetics.grants.manage': ['admin'],
  'cosmetics.delete': ['admin'],
  'rewards.blacklist.manage': ['staff', 'admin'],
  'announcements.manage': ['staff', 'admin'],
};

const PERMISSION_ERROR_MESSAGES: Readonly<Record<PanelPermission, string>> = {
  'panel.access': 'Staff authorization is required.',
  'players.moderate': 'Moderation authorization is required.',
  'players.economy.adjust': 'Only administrators can adjust player Maple Shards balances.',
  'players.economy.clear': 'Only administrators can clear player Maple Shards balances.',
  'players.entitlements.manage': 'Only administrators can grant or revoke Maple+ or beta access.',
  'players.role.manage': 'Only administrators can change player staff roles.',
  'players.delete': 'Only administrators can delete user accounts.',
  'payments.read': 'Staff or administrator authorization is required to view financial records.',
  'payments.manage': 'Only administrators can create or modify manual payment records.',
  'store.packages.manage': 'Only administrators can manage store shard packages and pricing.',
  'cosmetics.manage': 'Staff or administrator authorization is required to manage catalog cosmetics.',
  'cosmetics.pricing.manage':
    'Only administrators can modify cosmetic pricing, free availability, entitlement rules, publication windows, Tebex mappings, or public claim settings.',
  'cosmetics.campaigns.manage': 'Only administrators can manage cosmetic claim campaigns.',
  'cosmetics.grants.manage': 'Only administrators can bulk-grant or bulk-revoke cosmetic entitlements.',
  'cosmetics.delete': 'Only administrators can permanently delete cosmetics.',
  'rewards.blacklist.manage':
    'Staff or administrator authorization is required to manage the daily rewards blacklist.',
  'announcements.manage': 'Staff or administrator authorization is required to manage announcements.',
};

export function hasPanelPermission(
  role: MapleUserRole | null | undefined,
  permission: PanelPermission,
): boolean {
  if (!role) return false;
  return PERMISSION_ROLES[permission].includes(role);
}

export function getPermissionErrorMessage(permission: PanelPermission): string {
  return PERMISSION_ERROR_MESSAGES[permission];
}

export function createRequirePanelPermission(permission: PanelPermission, customError?: string) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const role = req.mapleSession?.account.role;
    if (!hasPanelPermission(role, permission)) {
      res.status(403).json({error: customError ?? PERMISSION_ERROR_MESSAGES[permission]});
      return;
    }
    next();
  };
}

/**
 * Top-level cosmetic fields requiring `cosmetics.pricing.manage` (admin only).
 */
const RESTRICTED_COSMETIC_TOP_LEVEL_FIELDS = [
  'priceShards',
  'originalPriceShards',
  'priceUsdCents',
  'originalPriceUsdCents',
  'tebexPackageId',
] as const;

/**
 * `management.*` fields requiring `cosmetics.pricing.manage` (admin only):
 * - Pricing & purchase: isFree, priceCurrency, promoPriceShards, promoPriceUsdCents,
 *   promoStartsAtIso, promoEndsAtIso, purchaseEnabled, giftable
 * - Availability, quotas & schedule windows: availabilityMode, maxTotalPurchases,
 *   maxPurchasesPerAccount, maxTotalClaims, autoCloseAtLimit, manuallyDisabled,
 *   publishStartsAtIso, publishEndsAtIso, claimStartsAtIso, claimEndsAtIso
 * - Entitlement & ownership value: equippable, allowDuplicateOwnership,
 *   ownershipDurationType, ownershipDurationDays, retainAfterCampaignEnd
 * - Distribution & public claims: publicClaimEnabled, claimVisibility,
 *   claimAllowedRoles, claimAllowedUuids, claimRequireVerifiedMc,
 *   claimRequireMaplePlus, autoGrantOnEligible, storeListed
 * - Server-maintained counters (never writable by non-admins): purchasesCount, claimsCount
 *
 * Intentionally left under `cosmetics.manage` (staff + admin):
 * - `staffNotes`: internal editorial notes only; cannot alter price, claims, or entitlements.
 */
const RESTRICTED_COSMETIC_MANAGEMENT_FIELDS = [
  'isFree',
  'priceCurrency',
  'promoPriceShards',
  'promoPriceUsdCents',
  'promoStartsAtIso',
  'promoEndsAtIso',
  'purchaseEnabled',
  'giftable',
  'availabilityMode',
  'maxTotalPurchases',
  'purchasesCount',
  'maxPurchasesPerAccount',
  'maxTotalClaims',
  'claimsCount',
  'autoCloseAtLimit',
  'manuallyDisabled',
  'publishStartsAtIso',
  'publishEndsAtIso',
  'claimStartsAtIso',
  'claimEndsAtIso',
  'equippable',
  'allowDuplicateOwnership',
  'ownershipDurationType',
  'ownershipDurationDays',
  'retainAfterCampaignEnd',
  'publicClaimEnabled',
  'claimVisibility',
  'claimAllowedRoles',
  'claimAllowedUuids',
  'claimRequireVerifiedMc',
  'claimRequireMaplePlus',
  'autoGrantOnEligible',
  'storeListed',
] as const;

/**
 * Returns the first pricing, free-availability, entitlement, publication-window,
 * Tebex, or public-claim field present in a cosmetic create/update payload
 * (regardless of falsy values such as null, false, "", 0, or []), or null when
 * only editorial fields are provided.
 */
export function findRestrictedCosmeticPricingField(
  body: Record<string, unknown>,
  options?: {requireDraftOnCreate?: boolean},
): string | null {
  for (const field of RESTRICTED_COSMETIC_TOP_LEVEL_FIELDS) {
    if (body[field] !== undefined) {
      return field;
    }
  }
  if (options?.requireDraftOnCreate && body.isPublished !== false) {
    return 'isPublished';
  }
  const mgmt = body.management;
  if (mgmt && typeof mgmt === 'object' && !Array.isArray(mgmt)) {
    const mgmtObj = mgmt as Record<string, unknown>;
    for (const field of RESTRICTED_COSMETIC_MANAGEMENT_FIELDS) {
      if (mgmtObj[field] !== undefined) {
        return `management.${field}`;
      }
    }
  }
  return null;
}

/**
 * Validates the final persisted state of a cosmetic before a role without
 * `cosmetics.pricing.manage` (i.e. staff) may publish it via PATCH or bulk publish.
 *
 * Non-pricing admins may only re-publish cosmetics whose pricing/distribution state
 * was already configured as paid by an admin (not free, not publicly claimable,
 * not auto-granted, and carrying a non-zero price or Tebex package mapping).
 */
export function canNonPricingAdminPublishCosmetic(state: {
  priceShards: number;
  priceUsdCents: number | null;
  tebexPackageId: string | null;
  isFree: boolean;
  publicClaimEnabled: boolean;
  autoGrantOnEligible: boolean;
  storeListed: boolean;
  purchaseEnabled: boolean;
  manuallyDisabled: boolean;
}): {ok: true} | {ok: false; error: string} {
  if (state.isFree) {
    return {
      ok: false,
      error: 'Only administrators can publish free cosmetics.',
    };
  }
  if (state.publicClaimEnabled) {
    return {
      ok: false,
      error: 'Only administrators can publish cosmetics with public claim enabled.',
    };
  }
  if (state.autoGrantOnEligible) {
    return {
      ok: false,
      error: 'Only administrators can publish cosmetics with auto-grant enabled.',
    };
  }
  if (state.manuallyDisabled) {
    return {
      ok: false,
      error: 'Only administrators can publish a cosmetic that is manually disabled.',
    };
  }
  const hasPaidPrice =
    state.priceShards > 0 ||
    (state.priceUsdCents !== null && state.priceUsdCents > 0) ||
    Boolean(state.tebexPackageId && state.tebexPackageId.trim());
  if (!hasPaidPrice) {
    return {
      ok: false,
      error:
        'Only administrators can publish unpriced or zero-priced cosmetics. An administrator must configure pricing first.',
    };
  }
  return {ok: true};
}

export const ADMIN_ONLY_BULK_COSMETIC_ACTIONS = new Set([
  'enable',
  'disable',
  'make_free_public',
  'enable_public_claim',
  'disable_public_claim',
  'list_in_store',
  'unlist_from_store',
]);
