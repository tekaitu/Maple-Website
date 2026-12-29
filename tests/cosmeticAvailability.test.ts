import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeExpiryIsoForDuration,
  evaluateCosmeticAvailability,
  isCosmeticVisibleInPublicStore,
  type CosmeticDistributionConfig,
  type CosmeticViewerContext,
} from '../shared/cosmeticAvailability';

function makeCosmetic(overrides: Partial<CosmeticDistributionConfig> = {}): CosmeticDistributionConfig {
  return {
    isFree: true,
    priceCurrency: 'FREE',
    priceShards: 0,
    priceUsdCents: null,
    purchaseEnabled: false,
    storeListed: true,
    giftable: false,
    tebexPackageId: null,
    availabilityMode: 'unlimited',
    maxTotalPurchases: null,
    purchasesCount: 0,
    maxPurchasesPerAccount: 1,
    isPublished: true,
    isArchived: false,
    visibilityMode: 'public',
    manuallyDisabled: false,
    publishStartsAtIso: null,
    publishEndsAtIso: null,
    claimEnabled: true,
    claimVisibility: 'public',
    claimEligibilityMode: 'everyone',
    claimRequireVerifiedMinecraft: true,
    claimRequireMaplePlus: false,
    claimAllowedRoles: [],
    claimAllowedUserIds: [],
    claimAllowedMinecraftUuids: [],
    maxTotalClaims: null,
    claimsCount: 0,
    maxClaimsPerAccount: 1,
    autoCloseAtLimit: true,
    autoGrantEnabled: false,
    claimStartsAtIso: null,
    claimEndsAtIso: null,
    equippable: true,
    ownershipDurationType: 'permanent',
    ownershipDurationDays: null,
    staffNotes: '',
    ...overrides,
  };
}

function makeViewer(overrides: Partial<CosmeticViewerContext> = {}): CosmeticViewerContext {
  return {
    authenticated: true,
    userId: 'usr_player_1',
    role: 'player',
    roles: ['player'],
    minecraftVerified: true,
    minecraftUuid: '069a79f444e94726a5befca90e38aaf5',
    maplePlusActive: false,
    owned: false,
    equipped: false,
    existingClaimsForCosmetic: 0,
    ...overrides,
  };
}

test('Free cosmetic with Public Claim and Unlimited quantity is directly claimable without store or Tebex', () => {
  const cosmetic = makeCosmetic({
    storeListed: false,
    visibilityMode: 'unlisted',
    isPublished: false,
    tebexPackageId: null,
    priceShards: 0,
    priceUsdCents: null,
  });
  const res = evaluateCosmeticAvailability(cosmetic, makeViewer(), {
    tebexCheckoutConfigured: false,
    tebexProductAvailable: false,
  });
  assert.equal(res.isFree, true);
  assert.equal(res.isClaimable, true);
  assert.equal(res.canClaimNow, true);
  assert.equal(res.displayStatus, 'free_claim');
  assert.equal(res.displayLabel, 'Free');
  assert.equal(res.priceLabel, 'FREE');
  assert.equal(res.isVisibleInStore, false);
});

test('Guest and unlinked Minecraft players see actionable free_claim status, never Unavailable', () => {
  const cosmetic = makeCosmetic();
  const guest = evaluateCosmeticAvailability(cosmetic, makeViewer({authenticated: false, minecraftVerified: false}));
  assert.equal(guest.claimStatus, 'requires_auth');
  assert.equal(guest.displayStatus, 'free_claim');
  assert.equal(guest.canClaimNow, false);

  const unlinked = evaluateCosmeticAvailability(cosmetic, makeViewer({minecraftVerified: false}));
  assert.equal(unlinked.claimStatus, 'requires_minecraft');
  assert.equal(unlinked.displayStatus, 'free_claim');
  assert.equal(unlinked.canClaimNow, false);
});

test('Free cosmetic with claimEnabled=false is Grant Only, not silently claimable', () => {
  const cosmetic = makeCosmetic({claimEnabled: false, claimVisibility: 'disabled'});
  const res = evaluateCosmeticAvailability(cosmetic, makeViewer());
  assert.equal(res.isClaimable, false);
  assert.equal(res.canClaimNow, false);
  assert.equal(res.displayStatus, 'restricted');
  assert.equal(res.displayLabel, 'Grant Only');
});

test('Restricted audience enforces allowed roles, user IDs, UUIDs, and Maple+', () => {
  const roleRestricted = makeCosmetic({
    claimEligibilityMode: 'restricted',
    claimVisibility: 'restricted',
    claimAllowedRoles: ['beta_tester'],
  });
  assert.equal(evaluateCosmeticAvailability(roleRestricted, makeViewer()).claimStatus, 'restricted');
  assert.equal(
    evaluateCosmeticAvailability(roleRestricted, makeViewer({roles: ['player', 'beta_tester']})).claimStatus,
    'eligible',
  );

  const uuidRestricted = makeCosmetic({
    claimEligibilityMode: 'restricted',
    claimVisibility: 'restricted',
    claimAllowedMinecraftUuids: ['069a79f4-44e9-4726-a5be-fca90e38aaf5'],
  });
  assert.equal(evaluateCosmeticAvailability(uuidRestricted, makeViewer()).claimStatus, 'eligible');
  assert.equal(
    evaluateCosmeticAvailability(uuidRestricted, makeViewer({minecraftUuid: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'})).claimStatus,
    'restricted',
  );

  const plusRestricted = makeCosmetic({claimRequireMaplePlus: true});
  assert.equal(evaluateCosmeticAvailability(plusRestricted, makeViewer({maplePlusActive: false})).claimStatus, 'requires_maple_plus');
  assert.equal(evaluateCosmeticAvailability(plusRestricted, makeViewer({maplePlusActive: true})).claimStatus, 'eligible');
});

test('Limited claim quantity and schedule windows gate claiming accurately', () => {
  const now = Date.parse('2026-06-15T12:00:00.000Z');
  const future = evaluateCosmeticAvailability(
    makeCosmetic({claimStartsAtIso: '2026-06-20T00:00:00.000Z'}),
    makeViewer(),
    {nowMs: now},
  );
  assert.equal(future.claimStatus, 'not_started');
  assert.equal(future.displayStatus, 'upcoming');

  const ended = evaluateCosmeticAvailability(
    makeCosmetic({claimEndsAtIso: '2026-06-10T00:00:00.000Z'}),
    makeViewer(),
    {nowMs: now},
  );
  assert.equal(ended.claimStatus, 'ended');
  assert.equal(ended.displayStatus, 'ended');

  const capped = evaluateCosmeticAvailability(
    makeCosmetic({maxTotalClaims: 100, claimsCount: 100}),
    makeViewer(),
    {nowMs: now},
  );
  assert.equal(capped.claimStatus, 'limit_reached');
  assert.equal(capped.claimsRemaining, 0);
  assert.equal(capped.displayStatus, 'limit_reached');
});

test('Owned and equipped states override claimability and purchase actions', () => {
  const cosmetic = makeCosmetic();
  const owned = evaluateCosmeticAvailability(cosmetic, makeViewer({owned: true, equipped: false}));
  assert.equal(owned.displayStatus, 'owned');
  assert.equal(owned.canClaimNow, false);

  const equipped = evaluateCosmeticAvailability(cosmetic, makeViewer({owned: true, equipped: true}));
  assert.equal(equipped.displayStatus, 'equipped');
  assert.equal(equipped.displayLabel, 'Equipped');
});

test('Paid cosmetic remains purchasable via Shards independently of Tebex', () => {
  const paid = makeCosmetic({
    isFree: false,
    priceCurrency: 'LEAF',
    priceShards: 1200,
    priceUsdCents: null,
    purchaseEnabled: true,
    claimEnabled: false,
    claimVisibility: 'disabled',
  });
  const res = evaluateCosmeticAvailability(paid, makeViewer(), {
    tebexCheckoutConfigured: false,
    tebexProductAvailable: false,
  });
  assert.equal(res.isFree, false);
  assert.equal(res.canBuyWithShards, true);
  assert.equal(res.canBuyWithCheckout, false);
  assert.equal(res.displayStatus, 'available');
});

test('Store visibility respects storeListed, visibilityMode, and publish schedule', () => {
  const now = Date.parse('2026-06-15T12:00:00.000Z');
  assert.equal(isCosmeticVisibleInPublicStore(makeCosmetic(), now), true);
  assert.equal(isCosmeticVisibleInPublicStore(makeCosmetic({storeListed: false}), now), false);
  assert.equal(isCosmeticVisibleInPublicStore(makeCosmetic({visibilityMode: 'hidden'}), now), false);
  assert.equal(isCosmeticVisibleInPublicStore(makeCosmetic({publishStartsAtIso: '2026-07-01T00:00:00.000Z'}), now), false);
});

test('Time-limited ownership computes exact expiry ISO while permanent returns null', () => {
  const base = Date.parse('2026-06-01T00:00:00.000Z');
  assert.equal(computeExpiryIsoForDuration('permanent', 7, base), null);
  assert.equal(computeExpiryIsoForDuration('time_limited', 7, base), '2026-06-08T00:00:00.000Z');
});
