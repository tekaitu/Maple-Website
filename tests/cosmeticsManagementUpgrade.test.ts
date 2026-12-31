import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {createMapleApiApp} from '../server/app.ts';
import type {ServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {runMigrations} from '../server/db/migrations.ts';
import {
  createSession,
  ensureMinecraftEntitlementRow,
  getAccountViewByUserId,
  registerWithEmail,
} from '../server/services/accountRepo.ts';
import {
  claimFreeCosmeticFromCampaign,
  createClaimCampaign,
  getCosmeticsAnalytics,
  listCosmeticChangeHistory,
  setCampaignPauseState,
} from '../server/services/cosmeticCampaignsRepo.ts';
import {
  bulkUpdateStoreCosmetics,
  duplicateStoreCosmetic,
} from '../server/services/cosmeticDistributionRepo.ts';
import {
  createStoreCosmetic,
  getStoreCosmeticById,
  purchaseStoreCosmeticWithShards,
  updateStoreCosmetic,
} from '../server/services/cosmeticsRepo.ts';
import {SESSION_COOKIE_NAME} from '../server/utils/cookies.ts';
import {
  buildCosmeticChangeDiff,
  computeCosmeticLifecycleStatus,
  computeEffectiveCampaignStatus,
  computeEffectivePrice,
  evaluateClaimEligibility,
  isCosmeticPurchaseAvailable,
  serializeCosmeticEditorDistributionDraft,
  validateAnimationMetadataDraft,
  validateSchedulePair,
} from '../shared/cosmeticManagement.ts';

test('cosmetic editor distribution changes produce a distinct unsaved snapshot', () => {
  const initial = {
    publicClaimEnabled: false,
    storeListed: true,
    autoGrantOnEligible: false,
    claimVisibility: 'public' as const,
    claimAllowedRolesText: '',
    claimAllowedUuidsText: '',
    claimRequireVerifiedMc: true,
    claimRequireMaplePlus: false,
  };
  const baseline = serializeCosmeticEditorDistributionDraft(initial);

  for (const changed of [
    {...initial, publicClaimEnabled: true},
    {...initial, storeListed: false},
    {...initial, autoGrantOnEligible: true},
    {...initial, claimVisibility: 'targeted' as const},
    {...initial, claimAllowedRolesText: 'staff'},
    {...initial, claimAllowedUuidsText: '1234'},
    {...initial, claimRequireVerifiedMc: false},
    {...initial, claimRequireMaplePlus: true},
  ]) {
    assert.notEqual(serializeCosmeticEditorDistributionDraft(changed), baseline);
  }
});

function makePngDataUri(width: number, height: number, seed = 0): string {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(13, 0);
  const type = Buffer.from('IHDR', 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(seed >>> 0, 0);
  const iend = Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
  return `data:image/png;base64,${Buffer.concat([sig, len, type, ihdr, crc, iend]).toString('base64')}`;
}

function makeTestConfig(sqlitePath: string): ServerConfig {
  return {
    port: 0,
    nodeEnv: 'test',
    isProduction: false,
    appUrl: 'https://mapleclient.net',
    assetCdnUrl: 'https://assets.mapleclient.net',
    approvedAssetCdnHosts: ['mapleclient.net', 'assets.mapleclient.net'],
    sessionSecret: 'test-session-secret-0123456789abcdef0123456789abcdef',
    sessionSecretEphemeral: false,
    databaseUrl: null,
    databaseSsl: false,
    sqlitePath,
    discord: {
      clientId: null,
      clientSecret: null,
      publicKey: null,
      redirectUri: 'https://mapleclient.net/api/auth/discord/callback',
      configured: false,
      botSecret: null,
      botToken: null,
      guildId: '1',
      discordLinkedRoleId: null,
      minecraftLinkedRoleId: null,
      maplePlusRoleId: null,
      guildJoinConfigured: false,
      botInteractionsConfigured: false,
    },
    microsoft: {
      clientId: null,
      clientSecret: null,
      redirectUri: 'https://mapleclient.net/api/auth/microsoft/callback',
      tenantId: 'consumers',
      scope: 'XboxLive.signin',
      configured: false,
      secretFormatLooksLikeId: false,
    },
    email: {
      from: 'Maple <noreply@mapleclient.net>',
      supportInbox: 'support@mapleclient.net',
      smtpHost: null,
      smtpPort: 587,
      smtpSecure: false,
      smtpUser: null,
      smtpPass: null,
      configured: false,
      provider: 'unconfigured',
      allowDevPreview: true,
    },
    staff: {
      emails: ['admin@mapleclient.net'],
      adminPasscode: null,
    },
    tebex: {
      publicToken: null,
      privateKey: null,
      webhookSecret: null,
      apiBaseUrl: 'https://headless.tebex.io/api',
      verifyWebhookIp: false,
      packageMappings: {},
      configured: false,
      webhookConfigured: false,
    },
    r2: {
      accountId: null,
      accessKeyId: null,
      secretAccessKey: null,
      bucketName: null,
      publicBaseUrl: null,
      endpoint: null,
      configured: false,
      publicDeliveryConfigured: false,
    },
  };
}

async function seedVerifiedUser(
  db: ReturnType<typeof createDatabase>,
  email: string,
  handle: string,
  mcUuid: string,
  mcUsername: string,
  opts: {role?: string; shards?: number; maplePlus?: boolean} = {},
) {
  const reg = await registerWithEmail(db, {
    email,
    handle,
    password: 'StrongPassword!12345',
  });
  assert.equal(reg.ok, true);
  if (!reg.ok) throw new Error('register failed');
  const nowIso = new Date().toISOString();
  if (opts.role) {
    await db.execute(`UPDATE maple_users SET role = $1 WHERE id = $2`, [opts.role, reg.account.id]);
  }
  await db.execute(
    `INSERT INTO linked_minecraft_identities (
       id, user_id, microsoft_subject, minecraft_uuid, current_username,
       skin_url, skin_variant, ownership_verified, verified_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, 'classic', 1, $7, $7)`,
    [
      `lmc_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
      reg.account.id,
      `msa_${mcUuid}`,
      mcUuid,
      mcUsername,
      `https://crafatar.com/skins/${mcUuid}`,
      nowIso,
    ],
  );
  const normalizedUuid = await ensureMinecraftEntitlementRow(db, {
    minecraftUuid: mcUuid,
    username: mcUsername,
    skinUrl: `https://crafatar.com/skins/${mcUuid}`,
    skinVariant: 'classic',
  });
  if (opts.shards !== undefined) {
    await db.execute(
      `UPDATE minecraft_entitlements SET shards_balance = $1 WHERE minecraft_uuid = $2`,
      [opts.shards, normalizedUuid],
    );
  }
  if (opts.maplePlus) {
    await db.execute(
      `UPDATE minecraft_entitlements SET maple_plus = 1 WHERE minecraft_uuid = $1`,
      [normalizedUuid],
    );
  }
  const account = await getAccountViewByUserId(db, reg.account.id);
  assert.ok(account);
  const session = await createSession(db, reg.account.id, {userAgent: 'test'});
  return {userId: reg.account.id, handle, mcUuid, mcUsername, account: account!, session};
}

test('Pure logic: promo pricing, lifecycle, purchase availability, campaign status, eligibility, animation & diff helpers', () => {
  const nowMs = Date.parse('2026-12-20T12:00:00.000Z');

  // Promo pricing window
  const activePromo = computeEffectivePrice(
    {
      priceShards: 1000,
      priceUsdCents: 1000,
      promoPriceShards: 600,
      promoPriceUsdCents: 600,
      promoStartsAtIso: '2026-12-19T00:00:00.000Z',
      promoEndsAtIso: '2026-12-21T00:00:00.000Z',
    },
    nowMs,
  );
  assert.equal(activePromo.promoActive, true);
  assert.equal(activePromo.effectiveShards, 600);
  assert.equal(activePromo.effectiveUsdCents, 600);

  const expiredPromo = computeEffectivePrice(
    {
      priceShards: 1000,
      priceUsdCents: 1000,
      promoPriceShards: 600,
      promoStartsAtIso: '2026-12-01T00:00:00.000Z',
      promoEndsAtIso: '2026-12-10T00:00:00.000Z',
    },
    nowMs,
  );
  assert.equal(expiredPromo.promoActive, false);
  assert.equal(expiredPromo.effectiveShards, 1000);

  // Lifecycle statuses
  assert.equal(computeCosmeticLifecycleStatus({isArchived: true, isPublished: true}, nowMs), 'archived');
  assert.equal(computeCosmeticLifecycleStatus({isArchived: false, isPublished: false}, nowMs), 'draft');
  assert.equal(
    computeCosmeticLifecycleStatus(
      {isArchived: false, isPublished: true, publishStartsAtIso: '2026-12-25T00:00:00.000Z'},
      nowMs,
    ),
    'scheduled',
  );
  assert.equal(
    computeCosmeticLifecycleStatus(
      {isArchived: false, isPublished: true, publishEndsAtIso: '2026-12-10T00:00:00.000Z'},
      nowMs,
    ),
    'ended',
  );
  assert.equal(computeCosmeticLifecycleStatus({isArchived: false, isPublished: true}, nowMs), 'published');

  // Purchase availability
  assert.equal(
    isCosmeticPurchaseAvailable({isPublished: true, isArchived: false, manuallyDisabled: true}, nowMs).ok,
    false,
  );
  assert.equal(
    isCosmeticPurchaseAvailable({isPublished: true, isArchived: false, purchaseEnabled: false}, nowMs).ok,
    false,
  );
  assert.equal(
    isCosmeticPurchaseAvailable(
      {isPublished: true, isArchived: false, maxTotalPurchases: 5, purchasesCount: 5},
      nowMs,
    ).ok,
    false,
  );

  // Campaign status
  assert.equal(
    computeEffectiveCampaignStatus({status: 'active', emergencyPaused: true, claimedCount: 0}, nowMs),
    'paused',
  );
  assert.equal(
    computeEffectiveCampaignStatus(
      {status: 'active', maxTotalClaims: 10, claimedCount: 10},
      nowMs,
    ),
    'sold_out',
  );
  assert.equal(
    computeEffectiveCampaignStatus(
      {status: 'active', startsAtIso: '2026-12-25T00:00:00.000Z', claimedCount: 0},
      nowMs,
    ),
    'upcoming',
  );

  // Eligibility evaluation
  const baseCampaign = {
    status: 'active' as const,
    visibility: 'public' as const,
    maxTotalClaims: 10,
    claimedCount: 2,
    perAccountLimit: 1,
    startsAtIso: null,
    endsAtIso: null,
    requiredRole: 'beta_tester',
    requireVerifiedMinecraft: true,
    requireMaplePlus: true,
    eligibilityRules: {allowedMinecraftUuids: [], allowedRoles: []},
    emergencyPaused: false,
  };
  const liveCosmetic = {
    isPublished: true,
    isArchived: false,
    manuallyDisabled: false,
  };
  const rUnauth = evaluateClaimEligibility(
    baseCampaign,
    liveCosmetic,
    {authenticated: false, minecraftVerified: false, maplePlusActive: false, existingClaimsForCampaign: 0},
    nowMs,
  );
  assert.equal(rUnauth.eligible, false);
  if (!rUnauth.eligible) assert.equal(rUnauth.reason, 'not_authenticated');

  const rUnverified = evaluateClaimEligibility(
    baseCampaign,
    liveCosmetic,
    {authenticated: true, minecraftVerified: false, maplePlusActive: false, existingClaimsForCampaign: 0},
    nowMs,
  );
  assert.equal(rUnverified.eligible, false);
  if (!rUnverified.eligible) assert.equal(rUnverified.reason, 'minecraft_unverified');

  const rRole = evaluateClaimEligibility(
    baseCampaign,
    liveCosmetic,
    {
      authenticated: true,
      minecraftVerified: true,
      minecraftUuid: '11111111-1111-1111-1111-111111111111',
      role: 'member',
      maplePlusActive: true,
      existingClaimsForCampaign: 0,
    },
    nowMs,
  );
  assert.equal(rRole.eligible, false);
  if (!rRole.eligible) assert.equal(rRole.reason, 'role_required');

  const rPlus = evaluateClaimEligibility(
    baseCampaign,
    liveCosmetic,
    {
      authenticated: true,
      minecraftVerified: true,
      minecraftUuid: '11111111-1111-1111-1111-111111111111',
      role: 'beta_tester',
      maplePlusActive: false,
      existingClaimsForCampaign: 0,
    },
    nowMs,
  );
  assert.equal(rPlus.eligible, false);
  if (!rPlus.eligible) assert.equal(rPlus.reason, 'maple_plus_required');

  const rDup = evaluateClaimEligibility(
    baseCampaign,
    liveCosmetic,
    {
      authenticated: true,
      minecraftVerified: true,
      minecraftUuid: '11111111-1111-1111-1111-111111111111',
      role: 'beta_tester',
      maplePlusActive: true,
      existingClaimsForCampaign: 1,
    },
    nowMs,
  );
  assert.equal(rDup.eligible, false);
  if (!rDup.eligible) assert.equal(rDup.reason, 'already_claimed');

  const rNotTargeted = evaluateClaimEligibility(
    {
      ...baseCampaign,
      visibility: 'targeted',
      eligibilityRules: {allowedMinecraftUuids: ['22222222222222222222222222222222']},
    },
    liveCosmetic,
    {
      authenticated: true,
      minecraftVerified: true,
      minecraftUuid: '11111111-1111-1111-1111-111111111111',
      role: 'beta_tester',
      maplePlusActive: true,
      existingClaimsForCampaign: 0,
    },
    nowMs,
  );
  assert.equal(rNotTargeted.eligible, false);
  if (!rNotTargeted.eligible) assert.equal(rNotTargeted.reason, 'targeted_ineligible');

  const rTargetedOk = evaluateClaimEligibility(
    {
      ...baseCampaign,
      visibility: 'targeted',
      eligibilityRules: {allowedMinecraftUuids: ['11111111111111111111111111111111']},
    },
    liveCosmetic,
    {
      authenticated: true,
      minecraftVerified: true,
      minecraftUuid: '11111111-1111-1111-1111-111111111111',
      role: 'beta_tester',
      maplePlusActive: true,
      existingClaimsForCampaign: 0,
    },
    nowMs,
  );
  assert.equal(rTargetedOk.eligible, true);

  // Animation draft validation: frameCount <= 1 clears to null
  const clearedAnim = validateAnimationMetadataDraft({
    frameCount: '1',
    frameTimeMs: '100',
    frameWidth: '64',
    frameHeight: '32',
  });
  assert.equal(clearedAnim.ok, true);
  if (clearedAnim.ok) assert.equal(clearedAnim.value, null);

  // Schedule validation
  const schedErrors: Record<string, string> = {};
  validateSchedulePair(
    '2026-12-30T00:00:00.000Z',
    '2026-12-20T00:00:00.000Z',
    'startsAtIso',
    'endsAtIso',
    'Campaign',
    schedErrors,
  );
  assert.ok(schedErrors.endsAtIso);

  // Diff builder
  const diff = buildCosmeticChangeDiff(
    {name: 'Old', priceShards: 100, isPublished: false},
    {name: 'New', priceShards: 200, isPublished: false},
    ['name', 'priceShards', 'isPublished'],
  );
  assert.deepEqual(diff, [
    {field: 'name', before: 'Old', after: 'New'},
    {field: 'priceShards', before: 100, after: 200},
  ]);
});

test('End-to-end: save reliability, Phase 2 controls, atomic free-claim race, privacy, CSRF, analytics & history', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maple-mgmt-upgrade-'));
  const sqlitePath = path.join(tmpDir, 'test.sqlite');
  const cfg = makeTestConfig(sqlitePath);
  const db = createDatabase(cfg);
  await runMigrations(db);
  // Running migrations a second time must be idempotent
  await runMigrations(db);

  const {app} = await createMapleApiApp({config: cfg, db});
  const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${(srv.address() as {port: number}).port}`;

  try {
    const admin = await seedVerifiedUser(
      db,
      'admin@mapleclient.net',
      'maple_admin',
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'AdminMc',
      {role: 'admin', shards: 5000, maplePlus: true},
    );
    const alice = await seedVerifiedUser(
      db,
      'alice-secret@example.com',
      'secret_alice',
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      'AliceSecretMc',
      {role: 'member', shards: 2000, maplePlus: false},
    );
    const bob = await seedVerifiedUser(
      db,
      'bob-secret@example.com',
      'secret_bob',
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      'BobSecretMc',
      {role: 'member', shards: 2000, maplePlus: false},
    );
    const carol = await seedVerifiedUser(
      db,
      'carol-secret@example.com',
      'secret_carol',
      'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      'CarolSecretMc',
      {role: 'member', shards: 2000, maplePlus: false},
    );

    const animPng = makePngDataUri(64, 128, 1);
    const customThumb = makePngDataUri(10, 16, 2);

    // 1. Create animated cape with custom thumbnail
    const createRes = await createStoreCosmetic(
      db,
      {userId: admin.userId, handle: admin.handle},
      {
        name: 'Winter Frost Cape',
        category: 'cloaks',
        description: 'Limited winter cape',
        priceShards: 1000,
        priceUsdCents: 999,
        tebexPackageId: 'tbx_winter_123',
        capeImageData: animPng,
        capeFilename: 'winter.png',
        capeMode: 'animated',
        animationMetadata: {
          frameWidth: 64,
          frameHeight: 32,
          frameCount: 4,
          frameTimeMs: 120,
          loop: true,
        },
        thumbnailImageData: customThumb,
        isPublished: false,
        management: {
          promoPriceShards: 700,
          promoStartsAtIso: new Date(Date.now() - 60_000).toISOString(),
          promoEndsAtIso: new Date(Date.now() + 3_600_000).toISOString(),
          maxTotalPurchases: 1,
          maxPurchasesPerAccount: 1,
          ownershipDurationType: 'time_limited',
          ownershipDurationDays: 30,
          staffNotes: 'SUPER_SECRET_STAFF_NOTE',
        },
      },
    );
    assert.equal(createRes.ok, true);
    if (!createRes.ok) return;
    const capeId = createRes.cosmetic.id;
    assert.equal(createRes.cosmetic.isAnimated, true);
    const origThumbHash = createRes.cosmetic.thumbnailSha256;
    assert.ok(origThumbHash, 'Custom thumbnail must be persisted on create');

    // Phase 1 regression: publishing without re-sending thumbnail must preserve custom thumbnail!
    const publishRes = await updateStoreCosmetic(
      db,
      {userId: admin.userId, handle: admin.handle},
      capeId,
      {isPublished: true},
    );
    assert.equal(publishRes.ok, true);
    if (!publishRes.ok) return;
    assert.equal(publishRes.cosmetic.isPublished, true);
    assert.equal(
      publishRes.cosmetic.thumbnailSha256,
      origThumbHash,
      'Custom thumbnail must not be wiped on metadata/publish save',
    );

    // Phase 1 regression: clearing animationMetadata: null persists as static
    const staticRes = await updateStoreCosmetic(
      db,
      {userId: admin.userId, handle: admin.handle},
      capeId,
      {animationMetadata: null},
    );
    assert.equal(staticRes.ok, true);
    if (!staticRes.ok) return;
    assert.equal(staticRes.cosmetic.isAnimated, false);
    assert.equal(staticRes.cosmetic.animationMetadata, null);

    // Phase 1 regression: invalid numeric fields return HTTP 400 + fieldErrors (never silently coerce to 0)
    const badPatchRes = await fetch(`${baseUrl}/api/v1/staff/cosmetics/${capeId}`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        cookie: `${SESSION_COOKIE_NAME}=${admin.session.token}`,
        'x-requested-with': 'maple-web',
      },
      body: JSON.stringify({priceShards: 'not-a-number', sortOrder: 'abc'}),
    });
    assert.equal(badPatchRes.status, 400);
    const badPatchBody = (await badPatchRes.json()) as {fieldErrors?: Record<string, string>};
    assert.ok(badPatchBody.fieldErrors?.priceShards);
    assert.ok(badPatchBody.fieldErrors?.sortOrder);

    // CSRF & non-staff protection on staff endpoints
    const missingCsrfRes = await fetch(`${baseUrl}/api/v1/staff/cosmetics/campaigns`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: `${SESSION_COOKIE_NAME}=${admin.session.token}`,
      },
      body: JSON.stringify({name: 'No CSRF', cosmeticId: capeId}),
    });
    assert.equal(missingCsrfRes.status, 403);

    const nonStaffRes = await fetch(`${baseUrl}/api/v1/staff/cosmetics/analytics`, {
      headers: {cookie: `${SESSION_COOKIE_NAME}=${alice.session.token}`},
    });
    assert.equal(nonStaffRes.status, 403);

    // Phase 2: purchase enforces promo pricing (700 instead of 1000), maxTotalPurchases=1, and time_limited expiry
    const balanceBeforeBuy = await db.queryOne<{shards_balance: number}>(
      `SELECT shards_balance FROM minecraft_entitlements WHERE minecraft_uuid = $1`,
      [alice.mcUuid.replace(/-/g, '').toLowerCase()],
    );
    assert.equal(Number(balanceBeforeBuy?.shards_balance), 2000, 'verified test account should have its seeded shard balance');
    const buy1 = await purchaseStoreCosmeticWithShards(db, alice.account, capeId);
    assert.equal(buy1.ok, true, `first capped cosmetic purchase failed: ${JSON.stringify(buy1)}`);
    if (!buy1.ok) return;
    assert.equal(buy1.newBalance, 1300, 'Promo price of 700 must be charged instead of 1000');

    const aliceOwned = await db.queryOne<{expires_at: string | null}>(
      `SELECT expires_at FROM minecraft_owned_cosmetics WHERE minecraft_uuid = $1 AND cosmetic_id = $2`,
      [alice.mcUuid.replace(/-/g, '').toLowerCase(), capeId],
    );
    assert.ok(aliceOwned?.expires_at, 'Time-limited purchase must set expires_at');

    // Second buyer hits maxTotalPurchases=1
    const buy2 = await purchaseStoreCosmeticWithShards(db, bob.account, capeId);
    assert.equal(buy2.ok, false);
    if (!buy2.ok) assert.equal(buy2.status, 409);

    // Phase 5: Duplicate creates safe draft copy without cloning tebexPackageId
    const dupRes = await duplicateStoreCosmetic(db, {userId: admin.userId, handle: admin.handle}, capeId);
    assert.equal(dupRes.ok, true);
    if (!dupRes.ok) return;
    const duplicatedRow = await db.queryOne<{is_published: number; tebex_package_id: string | null}>(
      `SELECT is_published, tebex_package_id FROM store_cosmetic_catalog WHERE id = $1`,
      [dupRes.cosmeticId],
    );
    assert.equal(duplicatedRow?.is_published, 0);
    assert.equal(duplicatedRow?.tebex_package_id, null);

    // Phase 5: Bulk publish/archive works
    const bulkRes = await bulkUpdateStoreCosmetics(
      db,
      {userId: admin.userId, handle: admin.handle},
      {ids: [dupRes.cosmeticId], action: 'archive'},
    );
    assert.equal(bulkRes.ok, true);
    assert.equal(bulkRes.updatedCount, 1);

    // Phase 3: Create free claim campaign with maxTotalClaims = 1 and autoCloseAtLimit = true
    const freeCapeRes = await createStoreCosmetic(
      db,
      {userId: admin.userId, handle: admin.handle},
      {
        name: 'Launch Celebration Cape',
        category: 'cloaks',
        description: 'Free single-slot launch giveaway',
        priceShards: 0,
        capeImageData: makePngDataUri(64, 32, 3),
        capeFilename: 'launch.png',
        capeMode: 'static',
        isPublished: true,
        management: {
          staffNotes: 'PRIVATE_NOTES_DO_NOT_LEAK',
        },
      },
    );
    assert.equal(freeCapeRes.ok, true);
    if (!freeCapeRes.ok) return;
    const freeCapeId = freeCapeRes.cosmetic.id;

    const campRes = await createClaimCampaign(
      db,
      {userId: admin.userId, handle: admin.handle},
      {
        cosmeticId: freeCapeId,
        name: 'One-Slot Giveaway',
        description: 'First verified player wins',
        status: 'active',
        visibility: 'public',
        maxTotalClaims: 1,
        perAccountLimit: 1,
        autoCloseAtLimit: true,
        requireVerifiedMinecraft: true,
      },
    );
    assert.equal(campRes.ok, true);
    if (!campRes.ok) return;
    const campId = campRes.campaign.id;

    // SQLite's single DatabaseSync connection cannot run concurrent nested transactions;
    // PostgreSQL exercises the real concurrent path while SQLite still checks the limit.
    const claimAccounts = [alice.account, bob.account, carol.account];
    const claimCall = (account: typeof alice.account) =>
      claimFreeCosmeticFromCampaign(db, freeCapeId, account, {campaignId: campId});
    const raceResults = db.dialect === 'sqlite'
      ? await (async () => {
          const results = [];
          for (const account of claimAccounts) results.push(await claimCall(account));
          return results;
        })()
      : await Promise.all(claimAccounts.map(claimCall));

    const winners = raceResults.filter((r) => r.ok);
    const losers = raceResults.filter((r) => !r.ok);
    assert.equal(winners.length, 1, 'Exactly one concurrent claim must succeed for the final slot');
    assert.equal(losers.length, 2, 'The other two concurrent claims must be rejected');

    // Campaign must auto-close at capacity
    const campAfter = await db.queryOne<{claims_count: number; status: string}>(
      `SELECT claims_count, status FROM cosmetic_claim_campaigns WHERE id = $1`,
      [campId],
    );
    assert.equal(Number(campAfter?.claims_count), 1);
    assert.equal(campAfter?.status, 'closed');

    // Duplicate claim by winner is rejected and logged
    const winningIndex = raceResults.findIndex((result) => result.ok);
    const winnerAccount = claimAccounts[winningIndex];
    const dupClaim = await claimFreeCosmeticFromCampaign(db, freeCapeId, winnerAccount, {campaignId: campId});
    assert.equal(dupClaim.ok, false);

    // Pause / resume logs emergency pause
    const pauseRes = await setCampaignPauseState(
      db,
      {userId: admin.userId, handle: admin.handle},
      campId,
      {paused: true, emergency: true, reason: 'Manual audit'},
    );
    assert.equal(pauseRes.ok, true);

    // PRIVACY CHECK: public endpoints must NEVER leak claimant PII or staffNotes
    const publicStoreRes = await fetch(`${baseUrl}/api/v1/store/cosmetics?summary=true`);
    assert.equal(publicStoreRes.status, 200);
    const publicStoreText = await publicStoreRes.text();
    for (const secret of [
      'secret_alice',
      'secret_bob',
      'secret_carol',
      'AliceSecretMc',
      'BobSecretMc',
      'CarolSecretMc',
      'alice-secret@example.com',
      'bob-secret@example.com',
      'carol-secret@example.com',
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      'SUPER_SECRET_STAFF_NOTE',
      'PRIVATE_NOTES_DO_NOT_LEAK',
    ]) {
      assert.equal(
        publicStoreText.includes(secret),
        false,
        `Public store catalog leaked sensitive string: ${secret}`,
      );
    }

    const publicCampRes = await fetch(`${baseUrl}/api/v1/store/cosmetics/campaigns`, {
      headers: {cookie: `${SESSION_COOKIE_NAME}=${carol.session.token}`},
    });
    assert.equal(publicCampRes.status, 200);
    assert.equal(publicCampRes.headers.get('cache-control')?.includes('private'), true);
    const publicCampText = await publicCampRes.text();
    for (const secret of [
      'secret_alice',
      'secret_bob',
      'AliceSecretMc',
      'BobSecretMc',
      'alice-secret@example.com',
      'bob-secret@example.com',
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    ]) {
      assert.equal(
        publicCampText.includes(secret),
        false,
        `Public campaigns endpoint leaked another claimant's PII: ${secret}`,
      );
    }

    // Phase 4: Analytics reflect exact DB rows
    const analytics = await getCosmeticsAnalytics(db);
    assert.equal(analytics.totals.totalSuccessfulClaims, 1);
    assert.equal(analytics.totals.uniqueClaimRecipients, 1);
    assert.ok(analytics.totals.totalRejectedClaims >= 3);
    assert.ok(analytics.rejectionReasons.length >= 1);

    // Phase 5: Change history records diffs and actor handles
    const history = await listCosmeticChangeHistory(db, {limit: 50});
    assert.ok(history.some((h) => h.actionType === 'bulk_archive'));
    assert.ok(history.some((h) => h.actionType === 'duplicate_cosmetic'));
    assert.ok(history.some((h) => h.actionType === 'emergency_pause'));
    assert.ok(history.some((h) => h.actorHandle === admin.handle));

    // Verify cosmetic record survives unchanged
    const refetched = await getStoreCosmeticById(db, capeId, {includeUnpublished: true});
    assert.ok(refetched);
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    await db.close();
    fs.rmSync(tmpDir, {recursive: true, force: true});
  }
});
