import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type {AddressInfo} from 'node:net';
import test from 'node:test';
import {createMapleApiApp} from '../server/app.ts';
import type {ServerConfig} from '../server/config/env.ts';
import {ensureMinecraftEntitlementRow, type MapleUserRole} from '../server/services/accountRepo.ts';
import {
  createClaimCampaign,
  setCampaignPauseState,
  updateClaimCampaign,
} from '../server/services/cosmeticCampaignsRepo.ts';
import {
  bulkGrantCosmetic,
  bulkRevokeCosmetic,
  bulkUpdateStoreCosmetics,
  getBulkGrantGroupSummaries,
  makeCosmeticFreeForEveryone,
} from '../server/services/cosmeticDistributionRepo.ts';
import {
  createStoreCosmetic,
  deleteStoreCosmetic,
  updateStoreCosmetic,
} from '../server/services/cosmeticsRepo.ts';
import {
  blacklistUserFromDailyRewards,
  unblacklistUserFromDailyRewards,
} from '../server/services/featureFlagsRepo.ts';
import {hasPanelPermission} from '../server/services/panelRbac.ts';
import {upsertPunishmentReason} from '../server/services/punishmentsRepo.ts';
import {
  deleteShardPackage,
  setShardPackagePublished,
  upsertShardPackage,
} from '../server/services/shardPackagesRepo.ts';
import {
  checkMayChangeMinecraftValue,
  clearPlayerShardsByStaff,
  createPaymentRecordByStaff,
  updatePaymentStatusByStaff,
  updatePlayerByStaff,
} from '../server/services/staffRepo.ts';
import {encodePixelArtPngDataUri} from '../shared/bbmodel.ts';
import {createVerifiedMicrosoftUser} from './helpers/microsoftTestAuth.ts';

function buildTestConfig(): ServerConfig {
  return {
    port: 0,
    nodeEnv: 'test',
    isProduction: false,
    appUrl: 'http://127.0.0.1:3000',
    sessionSecret: 'test-session-secret-0123456789abcdef0123456789abcdef',
    sessionSecretEphemeral: false,
    databaseUrl: null,
    databaseSsl: false,
    sqlitePath: ':memory:',
    discord: {
      clientId: null,
      clientSecret: null,
      publicKey: null,
      redirectUri: 'http://127.0.0.1/api/auth/discord/callback',
      configured: false,
      botSecret: null,
      botToken: null,
      guildId: '1569124808476856412',
      discordLinkedRoleId: null,
      minecraftLinkedRoleId: null,
      maplePlusRoleId: null,
      guildJoinConfigured: false,
      botInteractionsConfigured: false,
    },
    microsoft: {
      clientId: null,
      clientSecret: null,
      redirectUri: 'http://127.0.0.1/api/auth/microsoft/callback',
      tenantId: 'consumers',
      scope: 'XboxLive.signin',
      configured: false,
      secretFormatLooksLikeId: false,
    },
    email: {
      from: 'Maple <support@mapleclient.net>',
      supportInbox: 'support@mapleclient.net',
      smtpHost: null,
      smtpPort: 587,
      smtpSecure: false,
      smtpUser: null,
      smtpPass: null,
      configured: false,
      provider: 'unconfigured',
      allowDevPreview: false,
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
  };
}

function makeUuid(): string {
  return crypto.randomBytes(16).toString('hex');
}

function makePngDataUri(): string {
  return encodePixelArtPngDataUri(64, 32, () => [226, 83, 3, 255]);
}

async function apiJson(
  baseUrl: string,
  cookie: string | null,
  method: string,
  path: string,
  body?: unknown,
): Promise<{status: number; json: Record<string, unknown>}> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'maple-web',
  };
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    ...(body !== undefined ? {body: JSON.stringify(body)} : {}),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return {status: res.status, json};
}

test('RBAC matrix helper enforces least-privilege permissions for moderator, staff, and admin', () => {
  assert.equal(hasPanelPermission('player', 'panel.access'), false);
  assert.equal(hasPanelPermission('moderator', 'panel.access'), true);
  assert.equal(hasPanelPermission('moderator', 'players.moderate'), true);
  assert.equal(hasPanelPermission('moderator', 'payments.read'), false);
  assert.equal(hasPanelPermission('moderator', 'payments.manage'), false);
  assert.equal(hasPanelPermission('moderator', 'players.economy.adjust'), false);
  assert.equal(hasPanelPermission('moderator', 'players.economy.clear'), false);
  assert.equal(hasPanelPermission('moderator', 'players.entitlements.manage'), false);
  assert.equal(hasPanelPermission('moderator', 'store.packages.manage'), false);
  assert.equal(hasPanelPermission('moderator', 'cosmetics.manage'), false);
  assert.equal(hasPanelPermission('moderator', 'cosmetics.pricing.manage'), false);
  assert.equal(hasPanelPermission('moderator', 'cosmetics.campaigns.manage'), false);
  assert.equal(hasPanelPermission('moderator', 'cosmetics.grants.manage'), false);
  assert.equal(hasPanelPermission('moderator', 'cosmetics.delete'), false);
  assert.equal(hasPanelPermission('moderator', 'rewards.blacklist.manage'), false);
  assert.equal(hasPanelPermission('moderator', 'announcements.manage'), false);

  assert.equal(hasPanelPermission('staff', 'panel.access'), true);
  assert.equal(hasPanelPermission('staff', 'players.moderate'), true);
  assert.equal(hasPanelPermission('staff', 'payments.read'), true);
  assert.equal(hasPanelPermission('staff', 'cosmetics.manage'), true);
  assert.equal(hasPanelPermission('staff', 'rewards.blacklist.manage'), true);
  assert.equal(hasPanelPermission('staff', 'announcements.manage'), true);
  assert.equal(hasPanelPermission('staff', 'payments.manage'), false);
  assert.equal(hasPanelPermission('staff', 'players.economy.adjust'), false);
  assert.equal(hasPanelPermission('staff', 'players.economy.clear'), false);
  assert.equal(hasPanelPermission('staff', 'players.entitlements.manage'), false);
  assert.equal(hasPanelPermission('staff', 'store.packages.manage'), false);
  assert.equal(hasPanelPermission('staff', 'cosmetics.pricing.manage'), false);
  assert.equal(hasPanelPermission('staff', 'cosmetics.campaigns.manage'), false);
  assert.equal(hasPanelPermission('staff', 'cosmetics.grants.manage'), false);
  assert.equal(hasPanelPermission('staff', 'cosmetics.delete'), false);

  assert.equal(hasPanelPermission('admin', 'payments.manage'), true);
  assert.equal(hasPanelPermission('admin', 'players.economy.adjust'), true);
  assert.equal(hasPanelPermission('admin', 'players.economy.clear'), true);
  assert.equal(hasPanelPermission('admin', 'players.entitlements.manage'), true);
  assert.equal(hasPanelPermission('admin', 'store.packages.manage'), true);
  assert.equal(hasPanelPermission('admin', 'cosmetics.pricing.manage'), true);
  assert.equal(hasPanelPermission('admin', 'cosmetics.campaigns.manage'), true);
  assert.equal(hasPanelPermission('admin', 'cosmetics.grants.manage'), true);
  assert.equal(hasPanelPermission('admin', 'cosmetics.delete'), true);
  assert.equal(hasPanelPermission('admin', 'rewards.blacklist.manage'), true);
});

test('HTTP RBAC regression: moderator, staff, admin, player, unauthenticated, and alt-account scenarios', async () => {
  const {app, db} = await createMapleApiApp({config: buildTestConfig()});
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const {port} = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  async function seedActor(role: MapleUserRole, label: string, shards = 0) {
    const uuid = makeUuid();
    const user = await createVerifiedMicrosoftUser(db, {
      email: `${label}@mapleclient.net`,
      handle: `rbac_${label}`,
      minecraftUuid: uuid,
      minecraftUsername: `Mc_${label}`.slice(0, 16),
      role,
      createSession: true,
    });
    await ensureMinecraftEntitlementRow(db, {minecraftUuid: uuid, username: `Mc_${label}`});
    if (shards > 0) {
      await db.execute(
        `UPDATE minecraft_entitlements SET shards_balance = $1 WHERE minecraft_uuid = $2`,
        [shards, uuid],
      );
    }
    assert.ok(user.cookieHeader, `Expected cookieHeader for ${label}`);
    return {
      userId: user.userId,
      handle: user.handle,
      email: `${label}@mapleclient.net`,
      uuid,
      cookie: user.cookieHeader,
    };
  }

  try {
    const admin = await seedActor('admin', 'admin');
    const staff = await seedActor('staff', 'staff');
    const mod = await seedActor('moderator', 'mod');
    const player = await seedActor('player', 'player', 250);
    const altPlayer = await seedActor('player', 'altplayer', 0);

    // Seed a valid punishment reason for legitimate moderator workflow
    const reasonRes = await upsertPunishmentReason(
      db,
      {userId: admin.userId, handle: admin.handle},
      {
        platform: 'account',
        label: 'RBAC Test Warn',
        description: 'Test warning reason',
        escalationSteps: [{punishmentType: 'warning', durationMinutes: null}],
        maxOffensePolicy: {mode: 'repeat_last'},
        isActive: true,
      },
    );
    assert.equal(reasonRes.ok, true);
    if (!reasonRes.ok) return;

    // Seed one cosmetic, one shard package, and one manual payment as admin
    const adminCosCreate = await apiJson(baseUrl, admin.cookie, 'POST', '/api/v1/staff/cosmetics', {
      name: 'RBAC Admin Cape',
      category: 'cloaks',
      description: 'Paid cape',
      priceShards: 500,
      capeImageData: makePngDataUri(),
      isPublished: true,
    });
    assert.equal(adminCosCreate.status, 201);
    const cosmeticId = String((adminCosCreate.json.cosmetic as {id: string}).id);

    const adminPkgCreate = await apiJson(baseUrl, admin.cookie, 'POST', '/api/v1/staff/shards-packages', {
      name: 'RBAC Test Pack',
      description: 'Test pack',
      shardsAmount: 500,
      bonusShards: 50,
      priceCents: 499,
      isPublished: true,
    });
    assert.equal(adminPkgCreate.status, 201);
    const packageId = String((adminPkgCreate.json.package as {id: string}).id);

    const adminPayCreate = await apiJson(baseUrl, admin.cookie, 'POST', '/api/v1/staff/payments', {
      playerIdentifier: player.handle,
      bundleId: 'custom',
      bundleName: 'Admin Grant',
      shardsAmount: 100,
      amountCents: 0,
      currency: 'USD',
      provider: 'manual_grant',
      status: 'completed',
    });
    assert.equal(adminPayCreate.status, 201);
    const paymentId = String((adminPayCreate.json.payment as {id: string}).id);

    const adminCampaignCreate = await apiJson(
      baseUrl,
      admin.cookie,
      'POST',
      '/api/v1/staff/cosmetics/campaigns',
      {
        cosmeticId,
        name: 'RBAC Launch Campaign',
        status: 'draft',
        visibility: 'public',
      },
    );
    assert.equal(adminCampaignCreate.status, 201);
    const campaignId = String((adminCampaignCreate.json.campaign as {id: string}).id);

    // 1. Unauthenticated -> 401; regular player -> 403
    assert.equal((await apiJson(baseUrl, null, 'GET', '/api/v1/staff/overview')).status, 401);
    assert.equal((await apiJson(baseUrl, null, 'POST', '/api/v1/staff/payments', {})).status, 401);
    assert.equal((await apiJson(baseUrl, player.cookie, 'GET', '/api/v1/staff/overview')).status, 403);
    assert.equal(
      (await apiJson(baseUrl, player.cookie, 'POST', '/api/v1/staff/payments', {})).status,
      403,
    );

    // 2. Moderator DENIED (403) on all financial, economy, store-package, pricing, campaign, delete & announcement mutations
    const modDeniedChecks: Array<[string, string, unknown?]> = [
      ['GET', '/api/v1/staff/payments'],
      ['GET', `/api/v1/staff/payments/${paymentId}`],
      ['GET', '/api/v1/staff/tebex/webhooks'],
      ['GET', '/api/v1/staff/financial-audit'],
      [
        'POST',
        '/api/v1/staff/payments',
        {playerIdentifier: altPlayer.handle, shardsAmount: 10000, status: 'completed'},
      ],
      ['PATCH', `/api/v1/staff/payments/${paymentId}`, {status: 'refunded'}],
      ['PATCH', `/api/v1/staff/players/${player.userId}`, {shardsDelta: 1000}],
      ['PATCH', `/api/v1/staff/players/${altPlayer.userId}`, {shardsDelta: 50000}],
      ['PATCH', `/api/v1/staff/players/${player.userId}`, {maplePlusAction: 'grant_12m'}],
      ['PATCH', `/api/v1/staff/players/${player.userId}`, {betaAccess: true}],
      ['PATCH', `/api/v1/staff/players/${player.userId}`, {role: 'admin'}],
      ['POST', `/api/v1/staff/players/${player.userId}/clear-shards`, {reason: 'nope'}],
      [
        'POST',
        '/api/v1/staff/shards-packages',
        {name: 'Free Pack', description: 'bad', shardsAmount: 99999, priceCents: 1},
      ],
      [
        'PUT',
        `/api/v1/staff/shards-packages/${packageId}`,
        {name: 'Tampered', description: 'bad', shardsAmount: 99999, priceCents: 1},
      ],
      ['PATCH', `/api/v1/staff/shards-packages/${packageId}/publish`, {isPublished: false}],
      ['DELETE', `/api/v1/staff/shards-packages/${packageId}`],
      [
        'POST',
        '/api/v1/staff/cosmetics',
        {name: 'Mod Cape', category: 'cloaks', priceShards: 0, capeImageData: makePngDataUri()},
      ],
      ['PATCH', `/api/v1/staff/cosmetics/${cosmeticId}`, {priceShards: 0}],
      ['POST', `/api/v1/staff/cosmetics/${cosmeticId}/make-free-public`],
      ['POST', `/api/v1/staff/cosmetics/${cosmeticId}/duplicate`],
      ['POST', `/api/v1/staff/cosmetics/${cosmeticId}/archive`, {archive: true}],
      ['POST', '/api/v1/staff/cosmetics/bulk', {ids: [cosmeticId], action: 'make_free_public'}],
      ['GET', '/api/v1/staff/cosmetics/grants/groups'],
      ['POST', '/api/v1/staff/cosmetics/grants/bulk', {cosmeticId, targetMode: 'all'}],
      ['POST', '/api/v1/staff/cosmetics/grants/bulk', {cosmeticId, targetMode: 'users', userQueries: [altPlayer.handle]}],
      ['POST', '/api/v1/staff/cosmetics/grants/bulk', {cosmeticId, targetMode: 'groups', groups: ['verified_mc']}],
      ['POST', '/api/v1/staff/cosmetics/grants/revoke-bulk', {cosmeticId, targetMode: 'all_grants', allowPaidRevoke: true}],
      [
        'POST',
        '/api/v1/staff/cosmetics/campaigns',
        {cosmeticId, name: 'Mod Free', status: 'active', visibility: 'public'},
      ],
      ['PATCH', `/api/v1/staff/cosmetics/campaigns/${campaignId}`, {status: 'active'}],
      ['POST', `/api/v1/staff/cosmetics/campaigns/${campaignId}/pause`, {paused: true}],
      ['DELETE', `/api/v1/staff/cosmetics/${cosmeticId}`],
      ['POST', '/api/v1/staff/rewards/blacklist', {query: player.handle, reason: 'nope'}],
      ['DELETE', `/api/v1/staff/rewards/blacklist/${player.userId}`],
      ['PATCH', `/api/v1/staff/players/${player.userId}`, {shardsDelta: 0}],
      ['PATCH', `/api/v1/staff/players/${player.userId}`, {shardsDelta: 0.5}],
      ['PATCH', `/api/v1/staff/players/${player.userId}`, {shardsDelta: '100'}],
      [
        'POST',
        '/api/v1/staff/announcements',
        {title: 'Fake', body: 'Test body', severity: 'info', isActive: true},
      ],
    ];
    for (const [method, path, body] of modDeniedChecks) {
      const res = await apiJson(baseUrl, mod.cookie, method, path, body);
      assert.equal(res.status, 403, `Expected moderator to get 403 on ${method} ${path}, got ${res.status}`);
    }

    // Alternate-account attempt via explicit targetMinecraftUuid on another player's record
    const altUuidRes = await apiJson(
      baseUrl,
      mod.cookie,
      'PATCH',
      `/api/v1/staff/players/${player.userId}`,
      {shardsDelta: 500, targetMinecraftUuid: mod.uuid},
    );
    assert.equal(altUuidRes.status, 403);

    // Confirm player & alt balances untouched (player started 250 + admin 100 = 350; alt = 0)
    const pBal = await db.queryOne<{shards_balance: number}>(
      `SELECT shards_balance FROM minecraft_entitlements WHERE minecraft_uuid = $1`,
      [player.uuid],
    );
    const altBal = await db.queryOne<{shards_balance: number}>(
      `SELECT shards_balance FROM minecraft_entitlements WHERE minecraft_uuid = $1`,
      [altPlayer.uuid],
    );
    assert.equal(Number(pBal?.shards_balance ?? 0), 350);
    assert.equal(Number(altBal?.shards_balance ?? 0), 0);

    // 3. Moderator ALLOWED on legitimate moderation workflows
    assert.equal((await apiJson(baseUrl, mod.cookie, 'GET', '/api/v1/staff/overview')).status, 200);
    assert.equal((await apiJson(baseUrl, mod.cookie, 'GET', '/api/v1/staff/players')).status, 200);
    assert.equal((await apiJson(baseUrl, mod.cookie, 'GET', '/api/v1/staff/audit-logs')).status, 200);
    assert.equal((await apiJson(baseUrl, mod.cookie, 'GET', '/api/v1/staff/shards-packages')).status, 200);
    assert.equal((await apiJson(baseUrl, mod.cookie, 'GET', '/api/v1/staff/cosmetics')).status, 200);
    assert.equal((await apiJson(baseUrl, mod.cookie, 'GET', '/api/v1/staff/announcements')).status, 200);
    assert.equal((await apiJson(baseUrl, mod.cookie, 'GET', '/api/v1/staff/punishments')).status, 200);
    assert.equal(
      (await apiJson(baseUrl, mod.cookie, 'GET', '/api/v1/staff/punishments/reasons')).status,
      200,
    );

    // Moderator can suspend/note a lower-role player, revoke their sessions, and issue a configured punishment
    const modSuspend = await apiJson(
      baseUrl,
      mod.cookie,
      'PATCH',
      `/api/v1/staff/players/${player.userId}`,
      {accountStatus: 'suspended', staffNote: 'Spam warning review'},
    );
    assert.equal(modSuspend.status, 200);
    assert.equal(
      (await apiJson(baseUrl, mod.cookie, 'POST', `/api/v1/staff/players/${player.userId}/revoke-sessions`))
        .status,
      200,
    );
    // Moderator still cannot suspend/ban an admin or staff
    assert.equal(
      (
        await apiJson(baseUrl, mod.cookie, 'PATCH', `/api/v1/staff/players/${admin.userId}`, {
          accountStatus: 'banned',
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await apiJson(baseUrl, mod.cookie, 'PATCH', `/api/v1/staff/players/${staff.userId}`, {
          accountStatus: 'banned',
        })
      ).status,
      403,
    );
    const modPunish = await apiJson(baseUrl, mod.cookie, 'POST', '/api/v1/staff/punishments', {
      targetUserId: altPlayer.userId,
      platform: 'account',
      reasonId: reasonRes.reason.id,
      reasonNotes: 'Verified report',
    });
    assert.equal(modPunish.status, 201);

    // 4. Staff ALLOWED on legitimate read & editorial workflows
    assert.equal((await apiJson(baseUrl, staff.cookie, 'GET', '/api/v1/staff/payments')).status, 200);
    assert.equal((await apiJson(baseUrl, staff.cookie, 'GET', '/api/v1/staff/tebex/webhooks')).status, 200);
    assert.equal((await apiJson(baseUrl, staff.cookie, 'GET', '/api/v1/staff/financial-audit')).status, 200);

    const staffDraft = await apiJson(baseUrl, staff.cookie, 'POST', '/api/v1/staff/cosmetics', {
      name: 'Staff Draft Cape',
      category: 'cloaks',
      description: 'Draft editorial asset',
      capeImageData: makePngDataUri(),
      isPublished: false,
    });
    assert.equal(staffDraft.status, 201);
    const staffDraftId = String((staffDraft.json.cosmetic as {id: string}).id);

    // Default-free draft fix: staff-created draft must NOT implicitly become free, public-claim, or store-listed.
    const staffDraftRow = await db.queryOne<{
      is_published: number;
      is_free: number;
      public_claim_enabled: number;
      store_listed: number;
      purchase_enabled: number;
    }>(
      `SELECT is_published, is_free, public_claim_enabled, store_listed, purchase_enabled
       FROM store_cosmetic_catalog WHERE id = $1`,
      [staffDraftId],
    );
    assert.equal(Number(staffDraftRow?.is_published), 0);
    assert.equal(Number(staffDraftRow?.is_free), 0);
    assert.equal(Number(staffDraftRow?.public_claim_enabled), 0);
    assert.equal(Number(staffDraftRow?.store_listed), 0);
    assert.equal(Number(staffDraftRow?.purchase_enabled), 0);

    // Staff can update editorial description and staffNotes
    assert.equal(
      (
        await apiJson(baseUrl, staff.cookie, 'PATCH', `/api/v1/staff/cosmetics/${staffDraftId}`, {
          description: 'Updated editorial description',
          management: {staffNotes: 'Ready for admin pricing review'},
        })
      ).status,
      200,
    );

    // Staff cannot publish unpriced draft via PATCH or bulk publish
    assert.equal(
      (
        await apiJson(baseUrl, staff.cookie, 'PATCH', `/api/v1/staff/cosmetics/${staffDraftId}`, {
          isPublished: true,
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await apiJson(baseUrl, staff.cookie, 'POST', '/api/v1/staff/cosmetics/bulk', {
          ids: [staffDraftId],
          action: 'publish',
        })
      ).status,
      403,
    );

    // Admin creates a free draft & a priced draft to test final-state publish enforcement
    const adminFreeDraft = await apiJson(baseUrl, admin.cookie, 'POST', '/api/v1/staff/cosmetics', {
      name: 'Admin Free Draft',
      category: 'cloaks',
      description: 'Admin-only free item',
      priceShards: 0,
      capeImageData: makePngDataUri(),
      isPublished: false,
      management: {isFree: true, publicClaimEnabled: true},
    });
    assert.equal(adminFreeDraft.status, 201);
    const adminFreeDraftId = String((adminFreeDraft.json.cosmetic as {id: string}).id);

    const adminPaidDraft = await apiJson(baseUrl, admin.cookie, 'POST', '/api/v1/staff/cosmetics', {
      name: 'Admin Priced Draft',
      category: 'cloaks',
      description: 'Admin-priced item ready for publish',
      priceShards: 350,
      capeImageData: makePngDataUri(),
      isPublished: false,
    });
    assert.equal(adminPaidDraft.status, 201);
    const adminPaidDraftId = String((adminPaidDraft.json.cosmetic as {id: string}).id);

    // Staff CANNOT publish admin free draft individually or in bulk
    assert.equal(
      (
        await apiJson(baseUrl, staff.cookie, 'PATCH', `/api/v1/staff/cosmetics/${adminFreeDraftId}`, {
          isPublished: true,
        })
      ).status,
      403,
    );
    // Mixed bulk publish (one valid paid draft + one invalid free draft) must reject atomically
    assert.equal(
      (
        await apiJson(baseUrl, staff.cookie, 'POST', '/api/v1/staff/cosmetics/bulk', {
          ids: [adminPaidDraftId, adminFreeDraftId],
          action: 'publish',
        })
      ).status,
      403,
    );
    const stillUnpub = await db.queryOne<{is_published: number}>(
      `SELECT is_published FROM store_cosmetic_catalog WHERE id = $1`,
      [adminPaidDraftId],
    );
    assert.equal(Number(stillUnpub?.is_published), 0, 'Mixed bulk publish must not partially publish');

    // Staff CAN publish an already admin-priced draft (non-free, no public claim, non-zero price)
    assert.equal(
      (
        await apiJson(baseUrl, staff.cookie, 'PATCH', `/api/v1/staff/cosmetics/${adminPaidDraftId}`, {
          isPublished: true,
        })
      ).status,
      200,
    );

    assert.equal(
      (
        await apiJson(baseUrl, staff.cookie, 'POST', '/api/v1/staff/cosmetics/bulk', {
          ids: [staffDraftId],
          action: 'archive',
        })
      ).status,
      200,
    );

    // Staff retains rewards blacklist workflow
    const staffBlAdd = await apiJson(baseUrl, staff.cookie, 'POST', '/api/v1/staff/rewards/blacklist', {
      query: player.handle,
      reason: 'Alt farming review',
    });
    assert.equal(staffBlAdd.status, 201);
    const staffBlDel = await apiJson(
      baseUrl,
      staff.cookie,
      'DELETE',
      `/api/v1/staff/rewards/blacklist/${player.userId}`,
    );
    assert.equal(staffBlDel.status, 200);

    const staffAnn = await apiJson(baseUrl, staff.cookie, 'POST', '/api/v1/staff/announcements', {
      title: 'Maintenance',
      body: 'Scheduled maintenance window.',
      severity: 'info',
      isActive: false,
    });
    assert.equal(staffAnn.status, 201);
    const annId = String((staffAnn.json.announcement as {id: string}).id);
    assert.equal(
      (await apiJson(baseUrl, staff.cookie, 'DELETE', `/api/v1/staff/announcements/${annId}`)).status,
      200,
    );

    // 5. Staff DENIED (403) on restricted financial, store-package, pricing, free-claim, campaign, and delete actions
    const staffDeniedChecks: Array<[string, string, unknown?]> = [
      [
        'POST',
        '/api/v1/staff/payments',
        {playerIdentifier: altPlayer.handle, shardsAmount: 1000, status: 'completed'},
      ],
      ['PATCH', `/api/v1/staff/payments/${paymentId}`, {status: 'refunded'}],
      ['PATCH', `/api/v1/staff/players/${altPlayer.userId}`, {shardsDelta: 100}],
      ['PATCH', `/api/v1/staff/players/${altPlayer.userId}`, {maplePlusAction: 'grant_3m'}],
      ['PATCH', `/api/v1/staff/players/${altPlayer.userId}`, {betaAccess: true}],
      ['POST', `/api/v1/staff/players/${player.userId}/clear-shards`, {reason: 'nope'}],
      [
        'POST',
        '/api/v1/staff/shards-packages',
        {name: 'Staff Pack', description: 'bad', shardsAmount: 1000, priceCents: 1},
      ],
      [
        'PUT',
        `/api/v1/staff/shards-packages/${packageId}`,
        {name: 'Edited', description: 'bad', shardsAmount: 500, priceCents: 1},
      ],
      ['PATCH', `/api/v1/staff/shards-packages/${packageId}/publish`, {isPublished: false}],
      ['DELETE', `/api/v1/staff/shards-packages/${packageId}`],
      [
        'POST',
        '/api/v1/staff/cosmetics',
        {name: 'Auto Free', category: 'cloaks', priceShards: 0, isPublished: false, capeImageData: makePngDataUri()},
      ],
      [
        'POST',
        '/api/v1/staff/cosmetics',
        {name: 'Auto Published', category: 'cloaks', isPublished: true, capeImageData: makePngDataUri()},
      ],
      ['PATCH', `/api/v1/staff/cosmetics/${cosmeticId}`, {priceShards: 0}],
      ['PATCH', `/api/v1/staff/cosmetics/${cosmeticId}`, {priceShards: null}],
      ['PATCH', `/api/v1/staff/cosmetics/${cosmeticId}`, {originalPriceShards: 0}],
      ['PATCH', `/api/v1/staff/cosmetics/${cosmeticId}`, {priceUsdCents: 0}],
      ['PATCH', `/api/v1/staff/cosmetics/${cosmeticId}`, {priceUsdCents: ''}],
      ['PATCH', `/api/v1/staff/cosmetics/${cosmeticId}`, {tebexPackageId: '999999'}],
      ['PATCH', `/api/v1/staff/cosmetics/${cosmeticId}`, {tebexPackageId: ''}],
      ['PATCH', `/api/v1/staff/cosmetics/${cosmeticId}`, {management: {isFree: true}}],
      ['PATCH', `/api/v1/staff/cosmetics/${cosmeticId}`, {management: {isFree: false}}],
      ['PATCH', `/api/v1/staff/cosmetics/${cosmeticId}`, {management: {promoPriceShards: null}}],
      ['PATCH', `/api/v1/staff/cosmetics/${cosmeticId}`, {management: {claimAllowedRoles: []}}],
      ['PATCH', `/api/v1/staff/cosmetics/${cosmeticId}`, {management: {publicClaimEnabled: true}}],
      ['PATCH', `/api/v1/staff/cosmetics/${cosmeticId}`, {management: {ownershipDurationType: 'permanent'}}],
      ['PATCH', `/api/v1/staff/cosmetics/${cosmeticId}`, {management: {ownershipDurationDays: null}}],
      ['PATCH', `/api/v1/staff/cosmetics/${cosmeticId}`, {management: {equippable: false}}],
      ['PATCH', `/api/v1/staff/cosmetics/${cosmeticId}`, {management: {allowDuplicateOwnership: false}}],
      ['PATCH', `/api/v1/staff/cosmetics/${cosmeticId}`, {management: {manuallyDisabled: false}}],
      ['PATCH', `/api/v1/staff/cosmetics/${cosmeticId}`, {management: {publishStartsAtIso: null}}],
      ['PATCH', `/api/v1/staff/cosmetics/${cosmeticId}`, {management: {publishEndsAtIso: ''}}],
      ['PATCH', `/api/v1/staff/cosmetics/${cosmeticId}`, {management: {purchasesCount: 0}}],
      ['PATCH', `/api/v1/staff/cosmetics/${cosmeticId}`, {management: {claimsCount: 0}}],
      ['POST', '/api/v1/staff/cosmetics/bulk', {ids: [cosmeticId], action: 'enable'}],
      ['POST', '/api/v1/staff/cosmetics/bulk', {ids: [cosmeticId], action: 'disable'}],
      ['POST', '/api/v1/staff/cosmetics/bulk', {ids: [cosmeticId], action: 'make_free_public'}],
      ['POST', '/api/v1/staff/cosmetics/bulk', {ids: [cosmeticId], action: 'enable_public_claim'}],
      ['POST', '/api/v1/staff/cosmetics/bulk', {ids: [cosmeticId], action: 'unlist_from_store'}],
      ['GET', '/api/v1/staff/cosmetics/grants/groups'],
      ['POST', '/api/v1/staff/cosmetics/grants/bulk', {cosmeticId, targetMode: 'all'}],
      ['POST', '/api/v1/staff/cosmetics/grants/bulk', {cosmeticId, targetMode: 'users', userQueries: [altPlayer.handle]}],
      ['POST', '/api/v1/staff/cosmetics/grants/bulk', {cosmeticId, targetMode: 'groups', groups: ['verified_mc']}],
      ['POST', '/api/v1/staff/cosmetics/grants/revoke-bulk', {cosmeticId, targetMode: 'all_grants', allowPaidRevoke: true}],
      ['POST', '/api/v1/staff/cosmetics/grants/revoke-bulk', {cosmeticId, targetMode: 'selected', minecraftUuids: [player.uuid], allowPaidRevoke: false}],
      ['POST', `/api/v1/staff/cosmetics/${cosmeticId}/make-free-public`],
      ['POST', '/api/v1/staff/cosmetics/campaigns', {cosmeticId, name: 'Bad', status: 'active'}],
      ['PATCH', `/api/v1/staff/cosmetics/campaigns/${campaignId}`, {status: 'active'}],
      ['POST', `/api/v1/staff/cosmetics/campaigns/${campaignId}/pause`, {paused: true}],
      ['DELETE', `/api/v1/staff/cosmetics/${cosmeticId}`],
      ['PATCH', `/api/v1/staff/players/${altPlayer.userId}`, {shardsDelta: 0}],
      ['PATCH', `/api/v1/staff/players/${altPlayer.userId}`, {shardsDelta: 0.5}],
      ['PATCH', `/api/v1/staff/players/${altPlayer.userId}`, {shardsDelta: '100'}],
    ];
    for (const [method, path, body] of staffDeniedChecks) {
      const res = await apiJson(baseUrl, staff.cookie, method, path, body);
      assert.equal(res.status, 403, `Expected staff to get 403 on ${method} ${path}, got ${res.status}`);
    }

    // 6. Direct service-layer checks & shared email/Discord alternate-account defense-in-depth
    const directModClear = await clearPlayerShardsByStaff(db, {
      actorUserId: mod.userId,
      actorHandle: mod.handle,
      actorRole: 'moderator',
      targetUserId: player.userId,
    });
    assert.equal(directModClear.ok, false);
    if (!directModClear.ok) assert.equal(directModClear.status, 403);

    const directStaffPay = await createPaymentRecordByStaff(db, {
      actorUserId: staff.userId,
      actorRole: 'staff',
      playerIdentifier: altPlayer.handle,
      bundleId: 'custom',
      bundleName: 'Bypass',
      shardsAmount: 500,
      amountCents: 0,
      currency: 'USD',
      provider: 'manual_grant',
      status: 'completed',
    });
    assert.equal(directStaffPay.ok, false);
    if (!directStaffPay.ok) assert.equal(directStaffPay.status, 403);

    const directModPayUpdate = await updatePaymentStatusByStaff(db, {
      actorUserId: mod.userId,
      actorRole: 'moderator',
      paymentId,
      status: 'refunded',
    });
    assert.equal(directModPayUpdate.ok, false);
    if (!directModPayUpdate.ok) assert.equal(directModPayUpdate.status, 403);

    const directStaffCrossUuid = await updatePlayerByStaff(db, {
      actorUserId: staff.userId,
      actorRole: 'staff',
      targetUserId: player.userId,
      targetMinecraftUuid: altPlayer.uuid,
      staffNote: 'Cross UUID',
    });
    assert.equal(directStaffCrossUuid.ok, false);
    if (!directStaffCrossUuid.ok) assert.equal(directStaffCrossUuid.status, 403);

    // Direct service-layer RBAC checks for cosmetics, distribution, campaigns, packages, and rewards blacklist
    const modActor = {userId: mod.userId, handle: mod.handle, role: 'moderator' as const};
    const staffActor = {userId: staff.userId, handle: staff.handle, role: 'staff' as const};

    const directCosChecks = [
      await createStoreCosmetic(db, modActor, {
        name: 'Mod Blocked',
        category: 'cloaks',
        description: 'Should fail',
        capeImageData: makePngDataUri(),
        isPublished: false,
      }),
      await createStoreCosmetic(db, staffActor, {
        name: 'Staff Priced',
        category: 'cloaks',
        description: 'Should fail',
        priceShards: 0,
        capeImageData: makePngDataUri(),
        isPublished: false,
      }),
      await updateStoreCosmetic(db, modActor, cosmeticId, {description: 'Mod edit'}),
      await updateStoreCosmetic(db, staffActor, adminFreeDraftId, {isPublished: true}),
      await updateStoreCosmetic(db, staffActor, cosmeticId, {management: {ownershipDurationDays: 30}}),
      await deleteStoreCosmetic(db, staffActor, cosmeticId),
      await makeCosmeticFreeForEveryone(db, staffActor, cosmeticId),
      await bulkUpdateStoreCosmetics(db, staffActor, {ids: [adminFreeDraftId], action: 'publish'}),
      await bulkUpdateStoreCosmetics(db, staffActor, {ids: [cosmeticId], action: 'enable'}),
      await getBulkGrantGroupSummaries(db, staffActor),
      await bulkGrantCosmetic(db, staffActor, {cosmeticId, targetMode: 'all'}),
      await bulkRevokeCosmetic(db, staffActor, {cosmeticId, targetMode: 'all_grants', allowPaidRevoke: true}),
      await createClaimCampaign(db, staffActor, {cosmeticId, name: 'Bypass', status: 'active'}),
      await updateClaimCampaign(db, staffActor, campaignId, {status: 'active'}),
      await setCampaignPauseState(db, staffActor, campaignId, {paused: true}),
      await upsertShardPackage(db, {userId: staff.userId, role: 'staff'}, {
        name: 'Bypass Pack',
        shardsAmount: 1000,
        priceCents: 100,
      }),
      await setShardPackagePublished(db, packageId, false, {userId: staff.userId, role: 'staff'}),
      await deleteShardPackage(db, {userId: staff.userId, role: 'staff'}, packageId),
      await blacklistUserFromDailyRewards(db, modActor, {query: player.handle, reason: 'nope'}),
      await unblacklistUserFromDailyRewards(db, modActor, player.userId),
    ];
    for (const res of directCosChecks) {
      assert.equal(res.ok, false, `Expected direct service call to reject: ${JSON.stringify(res)}`);
      if (!res.ok) assert.equal(res.status, 403);
    }

    // Shared-email, shared-Discord, and unlinked-UUID alternate-account defense checks
    // (mocked queryOne exercises branches normally prevented by UNIQUE indexes in production).
    const unlinkedUuidCheck = await checkMayChangeMinecraftValue(
      db,
      {userId: staff.userId, role: 'staff'},
      makeUuid(),
    );
    assert.equal(unlinkedUuidCheck.ok, false);
    if (!unlinkedUuidCheck.ok) assert.equal(unlinkedUuidCheck.status, 403);

    const sharedEmailDb = Object.create(db) as typeof db;
    const origQueryOne = db.queryOne.bind(db);
    sharedEmailDb.queryOne = async (sql, params) => {
      if (typeof sql === 'string' && sql.includes('LEFT JOIN linked_discord_identities')) {
        if (sql.includes('WHERE m.minecraft_uuid = $1')) {
          return {id: player.userId, role: 'player', primary_email_lower: 'shared@mapleclient.net', discord_user_id: null} as never;
        }
        return {primary_email_lower: 'shared@mapleclient.net', discord_user_id: null} as never;
      }
      return origQueryOne(sql, params);
    };
    const sharedEmailRes = await checkMayChangeMinecraftValue(
      sharedEmailDb,
      {userId: staff.userId, role: 'staff'},
      player.uuid,
    );
    assert.equal(sharedEmailRes.ok, false);
    if (!sharedEmailRes.ok) {
      assert.equal(sharedEmailRes.status, 403);
      assert.match(sharedEmailRes.error, /own account/i);
    }

    const sharedDiscordDb = Object.create(db) as typeof db;
    sharedDiscordDb.queryOne = async (sql, params) => {
      if (typeof sql === 'string' && sql.includes('LEFT JOIN linked_discord_identities')) {
        if (sql.includes('WHERE m.minecraft_uuid = $1')) {
          return {id: player.userId, role: 'player', primary_email_lower: 'p@mapleclient.net', discord_user_id: '999888777'} as never;
        }
        return {primary_email_lower: 's@mapleclient.net', discord_user_id: '999888777'} as never;
      }
      return origQueryOne(sql, params);
    };
    const sharedDiscordRes = await checkMayChangeMinecraftValue(
      sharedDiscordDb,
      {userId: staff.userId, role: 'staff'},
      player.uuid,
    );
    assert.equal(sharedDiscordRes.ok, false);
    if (!sharedDiscordRes.ok) {
      assert.equal(sharedDiscordRes.status, 403);
      assert.match(sharedDiscordRes.error, /own account/i);
    }

    // Malformed shardsDelta rejected explicitly for admin (400 instead of silently ignored)
    assert.equal(
      (
        await apiJson(baseUrl, admin.cookie, 'PATCH', `/api/v1/staff/players/${player.userId}`, {
          shardsDelta: 0.5,
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await apiJson(baseUrl, admin.cookie, 'PATCH', `/api/v1/staff/players/${player.userId}`, {
          shardsDelta: '100',
        })
      ).status,
      400,
    );

    // 7. Admin retains full access to all restricted operations (including bulk grants/revokes & blacklist)
    assert.equal(
      (await apiJson(baseUrl, admin.cookie, 'GET', '/api/v1/staff/cosmetics/grants/groups')).status,
      200,
    );
    assert.equal(
      (
        await apiJson(baseUrl, admin.cookie, 'POST', '/api/v1/staff/cosmetics/grants/bulk', {
          cosmeticId,
          targetMode: 'users',
          userQueries: [altPlayer.handle],
          reason: 'Admin grant test',
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await apiJson(baseUrl, admin.cookie, 'POST', '/api/v1/staff/cosmetics/grants/revoke-bulk', {
          cosmeticId,
          targetMode: 'selected',
          minecraftUuids: [altPlayer.uuid],
          allowPaidRevoke: true,
          reason: 'Admin revoke test',
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await apiJson(baseUrl, admin.cookie, 'POST', '/api/v1/staff/rewards/blacklist', {
          query: altPlayer.handle,
          reason: 'Admin blacklist test',
        })
      ).status,
      201,
    );
    assert.equal(
      (
        await apiJson(
          baseUrl,
          admin.cookie,
          'DELETE',
          `/api/v1/staff/rewards/blacklist/${altPlayer.userId}`,
        )
      ).status,
      200,
    );
    assert.equal(
      (await apiJson(baseUrl, admin.cookie, 'POST', `/api/v1/staff/cosmetics/${cosmeticId}/make-free-public`))
        .status,
      200,
    );
    assert.equal(
      (await apiJson(baseUrl, admin.cookie, 'DELETE', `/api/v1/staff/cosmetics/${staffDraftId}`)).status,
      200,
    );
    assert.equal(
      (await apiJson(baseUrl, admin.cookie, 'DELETE', `/api/v1/staff/cosmetics/${adminFreeDraftId}`)).status,
      200,
    );
    assert.equal(
      (await apiJson(baseUrl, admin.cookie, 'DELETE', `/api/v1/staff/cosmetics/${adminPaidDraftId}`)).status,
      200,
    );
    assert.equal(
      (await apiJson(baseUrl, admin.cookie, 'POST', `/api/v1/staff/players/${player.userId}/clear-shards`, {reason: 'admin clear'}))
        .status,
      200,
    );
    assert.equal(
      (await apiJson(baseUrl, admin.cookie, 'DELETE', `/api/v1/staff/shards-packages/${packageId}`)).status,
      200,
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.close();
  }
});
