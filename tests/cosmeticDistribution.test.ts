import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type {ServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {runMigrations} from '../server/db/migrations.ts';
import {
  ensureMinecraftEntitlementRow,
  getAccountViewByUserId,
  registerWithEmail,
} from '../server/services/accountRepo.ts';
import {
  bulkGrantCosmetic,
  bulkRevokeCosmetic,
  claimFreeCosmetic,
  makeCosmeticFreeForEveryone,
  sanitizeCosmeticForPublicViewer,
  syncAutoGrantedCosmeticsForPlayer,
} from '../server/services/cosmeticDistributionRepo.ts';
import {
  createStoreCosmetic,
  purchaseStoreCosmeticWithShards,
} from '../server/services/cosmeticsRepo.ts';
import {grantEntitlement} from '../server/services/entitlementsRepo.ts';
import {
  evaluateCosmeticDistributionState,
  evaluateDirectClaimEligibility,
} from '../shared/cosmeticManagement.ts';
import type {NormalizedBbmodel} from '../shared/bbmodel.ts';

function makeMinimalBbmodel(): NormalizedBbmodel {
  return {
    meta: {format_version: '4.10', model_format: 'free'},
    name: 'Test Cape',
    resolution: {width: 64, height: 32},
    elements: [
      {
        name: 'cape',
        from: [0, 0, 0],
        to: [10, 16, 1],
        faces: {
          north: {uv: [0, 0, 10, 16], texture: 0},
          east: {uv: [0, 0, 1, 16], texture: 0},
          south: {uv: [0, 0, 10, 16], texture: 0},
          west: {uv: [0, 0, 1, 16], texture: 0},
          up: {uv: [0, 0, 10, 1], texture: 0},
          down: {uv: [0, 0, 10, 1], texture: 0},
        },
      },
    ],
    outliner: [],
    textures: [
      {
        id: '0',
        name: 'cape.png',
        source:
          'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      },
    ],
  };
}

async function createTempTestDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maple-dist-test-'));
  const sqlitePath = path.join(dir, 'maple.sqlite');
  const config = {
    nodeEnv: 'test',
    port: 0,
    appUrl: 'http://localhost:3000',
    databaseUrl: '',
    sqlitePath,
    cookieSecret: 'test-cookie-secret-1234567890',
    corsOrigins: ['http://localhost:3000'],
  } as unknown as ServerConfig;
  const db = createDatabase(config);
  await runMigrations(db);
  return {
    db,
    cleanup: async () => {
      await db.close();
      fs.rmSync(dir, {recursive: true, force: true});
    },
  };
}

async function createVerifiedPlayer(
  db: ReturnType<typeof createDatabase>,
  email: string,
  handle: string,
  mcUuid: string,
  mcUsername: string,
  role: 'user' | 'staff' | 'admin' = 'user',
) {
  const reg = await registerWithEmail(db, {
    email,
    password: 'StrongTestPassword!99',
    handle,
  });
  assert.equal(reg.ok, true, `Failed to register ${email}`);
  if (!reg.ok) throw new Error('register failed');
  const userId = reg.account.id;
  await db.execute(`UPDATE maple_users SET role = $1 WHERE id = $2`, [role, userId]);
  const nowIso = new Date().toISOString();
  await ensureMinecraftEntitlementRow(db, {
    minecraftUuid: mcUuid,
    username: mcUsername,
    nowIso,
  });
  await db.execute(
    `INSERT INTO linked_minecraft_identities (
       id, user_id, microsoft_subject, minecraft_uuid, current_username,
       skin_url, skin_variant, ownership_verified, verified_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, 'classic', 1, $7, $7)`,
    [
      `lmc_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
      userId,
      `msa_${mcUuid}`,
      mcUuid,
      mcUsername,
      `https://crafatar.com/skins/${mcUuid}`,
      nowIso,
    ],
  );
  const account = await getAccountViewByUserId(db, userId);
  assert.ok(account);
  return account!;
}

test('pure logic: free non-store-listed cosmetic is claimable and never unavailable', () => {
  const elig = evaluateDirectClaimEligibility(
    {
      isFree: true,
      publicClaimEnabled: true,
      isPublished: false,
      storeListed: false,
      isArchived: false,
      manuallyDisabled: false,
      maxTotalClaims: null,
      claimsCount: 0,
      claimVisibility: 'public',
      claimRequireVerifiedMc: true,
      claimRequireMaplePlus: false,
    },
    {
      authenticated: true,
      role: 'user',
      minecraftVerified: true,
      minecraftUuid: '11111111111111111111111111111111',
      maplePlusActive: false,
      alreadyOwned: false,
    },
  );
  assert.equal(elig.eligible, true);

  const dist = evaluateCosmeticDistributionState(
    {
      isPublished: false,
      isArchived: false,
      storeListed: false,
      isFree: true,
      priceCurrency: 'FREE',
      publicClaimEnabled: true,
      priceShards: 0,
      priceUsdCents: null,
      tebexPackageId: null,
      claimRequireVerifiedMc: true,
    },
    {
      authenticated: true,
      role: 'user',
      minecraftVerified: true,
      minecraftUuid: '11111111111111111111111111111111',
      maplePlusActive: false,
      owned: false,
    },
  );
  assert.equal(dist.mode, 'free_claim');
  assert.equal(dist.canClaimFree, true);
  assert.equal(dist.requiresCheckout, false);
  assert.equal(dist.priceLabel, 'Free');
  assert.notEqual(dist.mode, 'unavailable');
});

test('pure logic: legacy zero-price cosmetic shows Free (never Unavailable)', () => {
  const dist = evaluateCosmeticDistributionState(
    {
      isPublished: true,
      isArchived: false,
      storeListed: true,
      priceShards: 0,
      priceUsdCents: null,
      tebexPackageId: null,
    },
    {
      authenticated: false,
      minecraftVerified: false,
      maplePlusActive: false,
      owned: false,
    },
  );
  assert.equal(dist.isFreeDisplay, true);
  assert.equal(dist.priceLabel, 'Free');
  assert.equal(dist.mode, 'free_claim');
  assert.equal(dist.requiresSignIn, true);
});

test('pure logic: targeted roles, UUIDs, Maple+, schedule, and capacity enforce rules', () => {
  const nowMs = Date.parse('2026-06-15T12:00:00.000Z');
  const targetedRole = evaluateDirectClaimEligibility(
    {
      isFree: true,
      publicClaimEnabled: true,
      isPublished: true,
      claimVisibility: 'targeted',
      claimAllowedRoles: ['staff'],
      claimRequireVerifiedMc: true,
    },
    {authenticated: true, role: 'user', minecraftVerified: true, maplePlusActive: false},
    nowMs,
  );
  assert.equal(targetedRole.eligible, false);
  if (!targetedRole.eligible) assert.equal(targetedRole.reason, 'targeted_ineligible');

  const maplePlusFail = evaluateDirectClaimEligibility(
    {
      isFree: true,
      publicClaimEnabled: true,
      isPublished: true,
      claimRequireMaplePlus: true,
    },
    {authenticated: true, role: 'user', minecraftVerified: true, maplePlusActive: false},
    nowMs,
  );
  assert.equal(maplePlusFail.eligible, false);
  if (!maplePlusFail.eligible) assert.equal(maplePlusFail.reason, 'maple_plus_required');

  const upcoming = evaluateDirectClaimEligibility(
    {
      isFree: true,
      publicClaimEnabled: true,
      isPublished: true,
      claimStartsAtIso: '2026-06-20T00:00:00.000Z',
    },
    {authenticated: true, role: 'user', minecraftVerified: true, maplePlusActive: false},
    nowMs,
  );
  assert.equal(upcoming.eligible, false);
  if (!upcoming.eligible) assert.equal(upcoming.reason, 'claim_window_closed');

  const capped = evaluateDirectClaimEligibility(
    {
      isFree: true,
      publicClaimEnabled: true,
      isPublished: true,
      maxTotalClaims: 5,
      claimsCount: 5,
    },
    {authenticated: true, role: 'user', minecraftVerified: true, maplePlusActive: false},
    nowMs,
  );
  assert.equal(capped.eligible, false);
  if (!capped.eligible) assert.equal(capped.reason, 'capacity_reached');
});

test('pure logic: sanitizeCosmeticForPublicViewer strips private allowlists and staff notes', () => {
  const sanitized = sanitizeCosmeticForPublicViewer({
    id: 'cos_1',
    name: 'Secret Cape',
    claimAllowedUuids: ['aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'],
    staffNotes: 'Internal launch note',
    publicClaimEnabled: true,
  });
  assert.equal('claimAllowedUuids' in sanitized, false);
  assert.equal('staffNotes' in sanitized, false);
  assert.equal(sanitized.name, 'Secret Cape');
});

test('E2E DB: direct free claim, duplicate protection, capacity limit, bulk grant & paid-safe revoke', async () => {
  const {db, cleanup} = await createTempTestDb();
  try {
    const admin = await createVerifiedPlayer(
      db,
      'admin@maple.test',
      'AdminOne',
      '00000000000000000000000000000001',
      'AdminOne',
      'admin',
    );
    const p1 = await createVerifiedPlayer(
      db,
      'p1@maple.test',
      'PlayerOne',
      '00000000000000000000000000000002',
      'PlayerOne',
    );
    const p2 = await createVerifiedPlayer(
      db,
      'p2@maple.test',
      'PlayerTwo',
      '00000000000000000000000000000003',
      'PlayerTwo',
    );

    // 1. Create a non-store-listed, free, public-claim cosmetic with cap = 1
    const created = await createStoreCosmetic(
      db,
      {userId: admin.id, handle: admin.handle, role: 'admin'},
      {
        name: 'Community Thank You Cape',
        category: 'cloaks',
        priceShards: 0,
        description: 'Free cape distributed outside the store.',
        bbmodelFilename: 'thankyou.bbmodel',
        bbmodel: makeMinimalBbmodel(),
        isPublished: false,
        management: {
          isFree: true,
          priceCurrency: 'FREE',
          publicClaimEnabled: true,
          storeListed: false,
          maxTotalClaims: 1,
          claimRequireVerifiedMc: true,
        },
      },
    );
    assert.equal(created.ok, true);
    if (!created.ok) return;
    const freeCosmeticId = created.cosmetic.id;

    // 2. Player 1 claims directly even though storeListed = false and isPublished = false
    const c1 = await claimFreeCosmetic(db, freeCosmeticId, p1);
    assert.equal(c1.ok, true);

    // 3. Duplicate claim by Player 1 is rejected
    const c1Dup = await claimFreeCosmetic(db, freeCosmeticId, p1);
    assert.equal(c1Dup.ok, false);
    if (!c1Dup.ok) assert.equal(c1Dup.reason, 'already_claimed');

    // 4. Capacity limit (maxTotalClaims=1) blocks Player 2
    const c2Cap = await claimFreeCosmetic(db, freeCosmeticId, p2);
    assert.equal(c2Cap.ok, false);
    if (!c2Cap.ok) assert.equal(c2Cap.reason, 'capacity_reached');

    // 5. One-click "Make Free for Everyone" clears cap and opens to all
    const opened = await makeCosmeticFreeForEveryone(
      db,
      {userId: admin.id, handle: admin.handle, role: 'admin'},
      freeCosmeticId,
    );
    assert.equal(opened.ok, true);

    // Shards purchase on a published free cosmetic rejects with clear Claim Free guidance
    const pubFree = await createStoreCosmetic(
      db,
      {userId: admin.id, handle: admin.handle, role: 'admin'},
      {
        name: 'Published Free Cape',
        category: 'cloaks',
        priceShards: 0,
        description: 'Free cape listed in store.',
        bbmodelFilename: 'pubfree.bbmodel',
        bbmodel: makeMinimalBbmodel(),
        isPublished: true,
        management: {
          isFree: true,
          priceCurrency: 'FREE',
          publicClaimEnabled: true,
          storeListed: true,
        },
      },
    );
    assert.equal(pubFree.ok, true);
    if (pubFree.ok) {
      const buyFree = await purchaseStoreCosmeticWithShards(db, p2, pubFree.cosmetic.id);
      assert.equal(buyFree.ok, false);
      if (!buyFree.ok) assert.match(buyFree.error, /free|claim/i);
    }

    // Now Player 2 can claim the non-store-listed free cape cleanly!
    const c2 = await claimFreeCosmetic(db, freeCosmeticId, p2);
    assert.equal(c2.ok, true);

    // 7. Create a second paid cosmetic and test bulk grant + paid-protected bulk revoke
    const paid = await createStoreCosmetic(
      db,
      {userId: admin.id, handle: admin.handle, role: 'admin'},
      {
        name: 'Ember Crown Cape',
        category: 'cloaks',
        priceShards: 500,
        description: 'Premium cape.',
        bbmodelFilename: 'ember.bbmodel',
        bbmodel: makeMinimalBbmodel(),
        isPublished: true,
      },
    );
    assert.equal(paid.ok, true);
    if (!paid.ok) return;

    // Give Player 1 a paid Tebex entitlement
    await grantEntitlement(db, {
      minecraftUuid: p1.linkedMinecraft!.minecraftUuid,
      entitlementType: 'cosmetic',
      itemKey: paid.cosmetic.id,
      source: 'tebex',
      tebexTransactionId: `tbx_${crypto.randomUUID().slice(0, 8)}`,
      metadata: {cosmeticName: paid.cosmetic.name, kind: 'cloaks'},
    });

    // Bulk grant to ALL players (skips p1 idempotently, grants admin & p2)
    const grantedAll = await bulkGrantCosmetic(
      db,
      {userId: admin.id, handle: admin.handle, role: 'admin'},
      {
        cosmeticId: paid.cosmetic.id,
        targetMode: 'all',
        reason: 'Festival drop',
      },
    );
    assert.equal(grantedAll.ok, true);
    if (grantedAll.ok) {
      assert.equal(grantedAll.skippedAlreadyOwnedCount >= 1, true);
      assert.equal(grantedAll.grantedCount >= 2, true);
    }

    // Bulk revoke with default allowPaidRevoke=false protects Player 1's Tebex grant
    const revokedSafe = await bulkRevokeCosmetic(
      db,
      {userId: admin.id, handle: admin.handle, role: 'admin'},
      {
        cosmeticId: paid.cosmetic.id,
        targetMode: 'all',
        reason: 'Rollback free festival grants',
        allowPaidRevoke: false,
      },
    );
    assert.equal(revokedSafe.ok, true);
    if (revokedSafe.ok) {
      assert.equal(revokedSafe.protectedPaidCount, 1);
      assert.equal(revokedSafe.revokedCount >= 2, true);
    }

    // Verify Player 1 still owns the paid Tebex cosmetic
    const p1StillOwns = await db.queryOne<{status: string}>(
      `SELECT status FROM minecraft_owned_cosmetics
       WHERE minecraft_uuid = $1 AND cosmetic_id = $2`,
      [p1.linkedMinecraft!.minecraftUuid, paid.cosmetic.id],
    );
    assert.equal(p1StillOwns?.status, 'active');

    // 8. Auto-grant sync automatically grants eligible players without manual click
    const autoCos = await createStoreCosmetic(
      db,
      {userId: admin.id, handle: admin.handle, role: 'admin'},
      {
        name: 'Auto Welcome Cape',
        category: 'cloaks',
        priceShards: 0,
        description: 'Auto-granted to everyone.',
        bbmodelFilename: 'welcome.bbmodel',
        bbmodel: makeMinimalBbmodel(),
        isPublished: false,
        management: {
          isFree: true,
          priceCurrency: 'FREE',
          publicClaimEnabled: true,
          autoGrantOnEligible: true,
          storeListed: false,
        },
      },
    );
    assert.equal(autoCos.ok, true);
    if (!autoCos.ok) return;
    const autoGranted = await syncAutoGrantedCosmeticsForPlayer(db, p2);
    assert.equal(autoGranted.includes(autoCos.cosmetic.id), true);
  } finally {
    await cleanup();
  }
});
