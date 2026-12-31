import assert from 'node:assert/strict';
import fs from 'node:fs';
import type {AddressInfo} from 'node:net';
import path from 'node:path';
import test from 'node:test';
import {createMapleApp} from '../server.ts';
import type {ServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {MIGRATION_REGISTRY, runMigrations} from '../server/db/migrations.ts';
import {createSession} from '../server/services/accountRepo.ts';
import {SESSION_COOKIE_NAME} from '../server/utils/cookies.ts';
import {encodePixelArtPngDataUri} from '../shared/bbmodel.ts';
import {
  BADGE_ALLOWED_CATEGORIES,
  LEGACY_SYNTHETIC_ROLE_BADGE_IDS,
  MAPLE_ICON_SPECS,
  OFFICIAL_MAPLE_ICON_ASSETS,
  resolveOfficialMapleIcon,
} from '../shared/mapleIcons.ts';
import {createVerifiedMicrosoftUser} from './helpers/microsoftTestAuth.ts';

function buildIdentityTestConfig(): ServerConfig {
  return {
    port: 0,
    nodeEnv: 'test',
    isProduction: false,
    appUrl: 'http://127.0.0.1:3000',
    sessionSecret: 'maple-identity-badges-session-secret-0123456789abcdef0123456789abcdef',
    sessionSecretEphemeral: false,
    databaseUrl: null,
    databaseSsl: false,
    sqlitePath: ':memory:',
    discord: {
      clientId: 'test-discord-client-id',
      clientSecret: 'test-discord-client-secret',
      publicKey: null,
      redirectUri: 'http://127.0.0.1/api/auth/discord/callback',
      configured: true,
      botSecret: null,
      botToken: 'test-discord-bot-token',
      guildId: '1569124808476856412',
      discordLinkedRoleId: 'role-discord',
      minecraftLinkedRoleId: 'role-mc',
      maplePlusRoleId: 'role-plus',
      guildJoinConfigured: true,
      botInteractionsConfigured: false,
    },
    microsoft: {
      clientId: 'eacfd73b-93b5-4f1c-81ec-889620103c1f',
      clientSecret: 'test~ms.secret_value_placeholder',
      redirectUri: 'http://127.0.0.1/api/auth/microsoft/callback',
      tenantId: 'consumers',
      scope: 'XboxLive.signin',
      configured: true,
      secretFormatLooksLikeId: false,
    },
    email: {
      from: 'Maple Test <no-reply@mapleclient.net>',
      supportInbox: 'support@mapleclient.net',
      smtpHost: null,
      smtpPort: 587,
      smtpSecure: false,
      smtpUser: null,
      smtpPass: null,
      configured: true,
      provider: 'smtp',
      allowDevPreview: false,
    },
    staff: {
      emails: ['rootadmin@mapleclient.net'],
      adminPasscode: 'identity-staff-secret-01',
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

class CookieJar {
  private cookies = new Map<string, string>();

  capture(res: Response): void {
    const rawHeaders =
      typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : res.headers.get('set-cookie')
          ? [res.headers.get('set-cookie')!]
          : [];
    for (const header of rawHeaders) {
      const [pair] = header.split(';');
      const eqIdx = pair.indexOf('=');
      if (eqIdx === -1) continue;
      const name = pair.slice(0, eqIdx).trim();
      const val = pair.slice(eqIdx + 1).trim();
      if (!val || header.toLowerCase().includes('max-age=0')) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, val);
      }
    }
  }

  header(): string {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }
}

async function apiFetch(baseUrl: string, jar: CookieJar, routePath: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  const cookieHeader = jar.header();
  if (cookieHeader) headers.set('Cookie', cookieHeader);
  headers.set('X-Requested-With', 'maple-web');
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${baseUrl}${routePath}`, {...init, headers, redirect: 'manual'});
  jar.capture(res);
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // non-json response
  }
  return {status: res.status, ok: res.ok, json, text, headers: res.headers};
}

test('Maple Identity & Badges Separation: Official PNGs, Empty Catalog, Migration 0025 & 7-Step Publish Flow', async (t) => {
  await t.test('1. All 10 supplied Maple Icon PNG assets exist on disk with PNG magic bytes & exact role mappings', () => {
    const assetEntries = Object.entries(OFFICIAL_MAPLE_ICON_ASSETS);
    assert.equal(assetEntries.length, 10);

    for (const [key, publicUrl] of assetEntries) {
      assert.ok(publicUrl.startsWith('/assets/aistudio/'), `${key} must live under /assets/aistudio/`);
      const diskPath = path.resolve(process.cwd(), 'public', publicUrl.slice(1));
      assert.ok(fs.existsSync(diskPath), `Missing official Maple Icon PNG on disk: ${diskPath}`);
      const bytes = fs.readFileSync(diskPath);
      assert.equal(
        bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47,
        true,
        `${diskPath} must be a valid PNG file`,
      );
    }

    assert.equal(MAPLE_ICON_SPECS.owner.assetPath, OFFICIAL_MAPLE_ICON_ASSETS.administration);
    assert.equal(MAPLE_ICON_SPECS.owner.colorHex, '#EF4444');
    assert.equal(MAPLE_ICON_SPECS.manager.assetPath, OFFICIAL_MAPLE_ICON_ASSETS.administration);
    assert.equal(MAPLE_ICON_SPECS.admin.assetPath, OFFICIAL_MAPLE_ICON_ASSETS.administration);
    assert.equal(MAPLE_ICON_SPECS.development.assetPath, OFFICIAL_MAPLE_ICON_ASSETS.development);
    assert.equal(MAPLE_ICON_SPECS.development.colorHex, '#3B82F6');
    assert.equal(MAPLE_ICON_SPECS.head.assetPath, OFFICIAL_MAPLE_ICON_ASSETS.head);
    assert.equal(MAPLE_ICON_SPECS.head.colorHex, '#EAB308');
    assert.equal(MAPLE_ICON_SPECS.moderation.assetPath, OFFICIAL_MAPLE_ICON_ASSETS.moderation);
    assert.equal(MAPLE_ICON_SPECS.moderation.colorHex, '#06B6D4');
    assert.equal(MAPLE_ICON_SPECS.production.assetPath, OFFICIAL_MAPLE_ICON_ASSETS.production);
    assert.equal(MAPLE_ICON_SPECS.production.colorHex, '#22C55E');
    assert.equal(MAPLE_ICON_SPECS.creator.assetPath, OFFICIAL_MAPLE_ICON_ASSETS.creator);
    assert.equal(MAPLE_ICON_SPECS.creator.colorHex, '#A855F7');
    assert.equal(MAPLE_ICON_SPECS.partner.assetPath, OFFICIAL_MAPLE_ICON_ASSETS.partner);
    assert.equal(MAPLE_ICON_SPECS.partner.colorHex, '#D946EF');
    assert.equal(MAPLE_ICON_SPECS.booster.assetPath, OFFICIAL_MAPLE_ICON_ASSETS.booster);
    assert.equal(MAPLE_ICON_SPECS.booster.colorHex, '#EC4899');
    assert.equal(MAPLE_ICON_SPECS.maple_plus.assetPath, OFFICIAL_MAPLE_ICON_ASSETS.maple_plus);
    assert.equal(MAPLE_ICON_SPECS.maple_plus.colorHex, '#EAB308');
    assert.equal(MAPLE_ICON_SPECS.player.assetPath, OFFICIAL_MAPLE_ICON_ASSETS.regular_user);
    assert.equal(MAPLE_ICON_SPECS.player.colorHex, '#F4F4F5');

    // Primary Role always beats +Maple Gold
    const devWithPlus = resolveOfficialMapleIcon({primaryRoleId: 'development', isMaplePlus: true});
    assert.equal(devWithPlus.assetPath, OFFICIAL_MAPLE_ICON_ASSETS.development);
    assert.equal(devWithPlus.source, 'primary_role');

    // +Maple Gold activates only when primaryRole is player
    const playerWithPlus = resolveOfficialMapleIcon({primaryRoleId: 'player', isMaplePlus: true});
    assert.equal(playerWithPlus.assetPath, OFFICIAL_MAPLE_ICON_ASSETS.maple_plus);
    assert.equal(playerWithPlus.source, 'maple_plus');

    // Default regular user
    const plainPlayer = resolveOfficialMapleIcon({primaryRoleId: 'player', isMaplePlus: false});
    assert.equal(plainPlayer.assetPath, OFFICIAL_MAPLE_ICON_ASSETS.regular_user);
    assert.equal(plainPlayer.source, 'default');
  });

  await t.test('2. Migration 0025 cleans legacy synthetic role/+Maple badges while preserving paid Tebex history', async () => {
    const cfg = buildIdentityTestConfig();
    const db = createDatabase(cfg);
    try {
      await db.execute(
        `CREATE TABLE IF NOT EXISTS schema_migrations (
          version TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          applied_at TEXT NOT NULL
        )`,
      );
      // Run migrations 0001..0024 only
      for (const m of MIGRATION_REGISTRY) {
        if (m.version === '0025') break;
        if (m.run) await m.run(db);
        else if (m.statements) {
          for (const sql of m.statements(db.dialect)) await db.execute(sql);
        }
        await db.execute(
          `INSERT INTO schema_migrations (version, name, applied_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
          [m.version, m.name, new Date().toISOString()],
        );
      }

      const nowIso = new Date().toISOString();
      // Simulate legacy seeded synthetic badges in maple_badge_catalog before 0025
      for (const legacyId of ['owner', 'developer', 'maple_plus']) {
        await db.execute(
          `INSERT INTO maple_badge_catalog (id, name, category, color_hex, color_token, icon_key, description, priority, is_active, created_at, updated_at)
           VALUES ($1, $2, 'staff', '#EF4444', 'red', 'maple', 'Legacy', 100, 1, $3, $3)
           ON CONFLICT (id) DO NOTHING`,
          [legacyId, legacyId, nowIso],
        );
      }
      // Synthetic role grant -> must be revoked/cleaned by 0025
      await db.execute(
        `INSERT INTO minecraft_owned_badges (id, minecraft_uuid, badge_id, source, status, equipped, granted_at)
         VALUES ('ob_leg_role', 'aaaa1111bbbb2222cccc3333dddd4444', 'owner', 'system_role', 'active', 1, $1)`,
        [nowIso],
      );
      // Paid Tebex grant referencing 'maple_plus' -> must be archived (never deleted) so history survives
      await db.execute(
        `INSERT INTO minecraft_owned_badges (id, minecraft_uuid, badge_id, source, status, equipped, granted_at)
         VALUES ('ob_leg_paid', 'eeee5555ffff66660000111122223333', 'maple_plus', 'tebex', 'active', 0, $1)`,
        [nowIso],
      );

      // Apply 0025+ via runMigrations
      const applied = await runMigrations(db);
      assert.deepEqual(applied, [
        '0025_separate_maple_icons_and_empty_badges',
        '0026_friends_presence_chat',
        '0027_uninstall_feedback',
        '0028_r2_cosmetic_asset_metadata',
        '0029_r2_asset_lifecycle_and_cache_version',
      ]);

      // Synthetic 'owner' & 'developer' have zero paid refs -> removed completely
      for (const removedId of ['owner', 'developer']) {
        const row = await db.queryOne<{id: string}>(
          `SELECT id FROM maple_badge_catalog WHERE id = $1`,
          [removedId],
        );
        assert.equal(row, null, `Legacy synthetic badge ${removedId} should be removed`);
      }

      // Paid Tebex ref kept archived & inactive so historical joins don't break
      const paidCatalogRow = await db.queryOne<{is_active: number; is_published: number; is_archived: number}>(
        `SELECT is_active, is_published, is_archived FROM maple_badge_catalog WHERE id = 'maple_plus'`,
      );
      assert.ok(paidCatalogRow);
      assert.equal(Number(paidCatalogRow.is_active), 0);
      assert.equal(Number(paidCatalogRow.is_published), 0);
      assert.equal(Number(paidCatalogRow.is_archived), 1);

      const paidOwnedRow = await db.queryOne<{status: string}>(
        `SELECT status FROM minecraft_owned_badges WHERE id = 'ob_leg_paid'`,
      );
      assert.equal(paidOwnedRow?.status, 'active');

      // Ensure canonical LEGACY_SYNTHETIC_ROLE_BADGE_IDS does not pollute BADGE_ALLOWED_CATEGORIES
      assert.equal((BADGE_ALLOWED_CATEGORIES as readonly string[]).includes('staff'), false);
      assert.equal((BADGE_ALLOWED_CATEGORIES as readonly string[]).includes('subscription'), false);
      assert.ok(LEGACY_SYNTHETIC_ROLE_BADGE_IDS.includes('maple_plus'));
    } finally {
      await db.close();
    }
  });

  await t.test('3. Fresh DB starts with 0 badges, enforces 7-step Staff creation + Publish lifecycle, and exposes Booster Maple Icon', async () => {
    const cfg = buildIdentityTestConfig();
    const db = createDatabase(cfg);
    await runMigrations(db);

    const playerUuid = '12123434565678789090ababcdcdefef';
    const playerMcToken = 'mc-token-identity-1';
    const {app} = await createMapleApp({
      config: cfg,
      db,
      skipFrontend: true,
      minecraftFetch: async (_input, init) => {
        const auth = new Headers(init?.headers).get('Authorization') ?? '';
        if (auth === `Bearer ${playerMcToken}`) {
          return new Response(
            JSON.stringify({id: playerUuid, name: 'MapleTester', skins: []}),
            {status: 200, headers: {'Content-Type': 'application/json'}},
          );
        }
        return new Response(JSON.stringify({error: 'Unauthorized'}), {status: 401});
      },
      oauthOverrides: {
        authenticateMicrosoft: async () => ({
          microsoftSubject: 'ms-sub-identity-1',
          microsoftLabel: 'MapleTester',
          minecraft: {
            ok: true,
            profile: {
              minecraftUuid: playerUuid,
              username: 'MapleTester',
              skinUrl: `https://mc-heads.net/avatar/${playerUuid}/96`,
              skinVariant: 'classic',
            },
          },
        }),
      },
    });
    const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

    try {
      // Fresh DB must have 0 badges on client API, store catalog, and staff list
      const [clientBadges0, storeCat0] = await Promise.all([
        fetch(`${url}/api/v1/client/badges`).then((r) => r.json() as Promise<{catalog: unknown[]; purchasableBadges: unknown[]}>),
        fetch(`${url}/api/v1/store/catalog`).then((r) => r.json() as Promise<{purchasableBadges: unknown[]}>),
      ]);
      assert.equal(clientBadges0.catalog.length, 0);
      assert.equal(clientBadges0.purchasableBadges.length, 0);
      assert.equal(storeCat0.purchasableBadges.length, 0);

      // Register admin + link player Minecraft
      const adminJar = new CookieJar();
      const adminUser = await createVerifiedMicrosoftUser(db, {
        handle: 'RootAdmin',
        email: 'rootadmin@mapleclient.net',
        role: 'admin',
      });
      adminJar.capture(new Response(null, {headers: {'set-cookie': adminUser.cookieHeader!}}));

      const playerJar = new CookieJar();
      const tNow = new Date().toISOString();
      await db.execute(
        `INSERT INTO maple_users (id, maple_short_id, handle, handle_lower, primary_email, primary_email_lower, email_verified, maple_account_completed, role, account_status, created_at, updated_at)
         VALUES ('usr_badge_player', 'MP-BDG01', 'TesterWeb', 'testerweb', 'tester@mapleclient.net', 'tester@mapleclient.net', 1, 1, 'player', 'active', $1, $1)`,
        [tNow],
      );
      const pSess = await createSession(db, 'usr_badge_player', {userAgent: 'test', ipAddress: '127.0.0.1'});
      playerJar.capture(new Response(null, {headers: {'set-cookie': `${SESSION_COOKIE_NAME}=${pSess.token}`}}));
      const msPlayerStart = await apiFetch(url, playerJar, '/api/v1/oauth/microsoft/start', {
        method: 'POST',
        body: JSON.stringify({mode: 'link'}),
      });
      assert.equal(msPlayerStart.status, 200);
      const msPlayerState = new URL(msPlayerStart.json.authorizationUrl as string).searchParams.get('state')!;
      assert.equal(
        (
          await apiFetch(
            url,
            playerJar,
            `/api/auth/microsoft/callback?code=player&state=${encodeURIComponent(msPlayerState)}`,
          )
        ).status,
        200,
      );

      // Roles catalog includes Booster + canonical asset paths
      const rolesCat = await apiFetch(url, adminJar, '/api/v1/roles/catalog');
      assert.equal(rolesCat.status, 200);
      const roles = rolesCat.json.roles as Array<{id: string; iconColorHex: string; iconAssetPath: string}>;
      const boosterRole = roles.find((r) => r.id === 'booster');
      assert.ok(boosterRole);
      assert.equal(boosterRole.iconColorHex, '#EC4899');
      assert.equal(boosterRole.iconAssetPath, OFFICIAL_MAPLE_ICON_ASSETS.booster);

      // Assign Booster primary role and check Mod Bootstrap + Public Profile
      const assignBooster = await apiFetch(url, adminJar, `/api/v1/staff/roles/players/${playerUuid}/primary`, {
        method: 'PUT',
        body: JSON.stringify({roleId: 'booster', reason: 'Server Booster'}),
      });
      assert.equal(assignBooster.status, 200);

      const pubProfile = (await (await fetch(`${url}/api/v1/players/${playerUuid}/profile`)).json()) as {
        mapleIcon: {roleId: string; colorHex: string; iconAssetPath: string; source: string};
        equippedBadge: unknown;
      };
      assert.equal(pubProfile.mapleIcon.roleId, 'booster');
      assert.equal(pubProfile.mapleIcon.colorHex, '#EC4899');
      assert.equal(pubProfile.mapleIcon.iconAssetPath, OFFICIAL_MAPLE_ICON_ASSETS.booster);
      assert.equal(pubProfile.mapleIcon.source, 'primary_role');
      assert.equal(pubProfile.equippedBadge, null);

      // 7-Step Badge Validation Rejections:
      // a) Forbidden category 'staff'
      const rejStaffCat = await apiFetch(url, adminJar, '/api/v1/staff/badges/catalog', {
        method: 'POST',
        body: JSON.stringify({
          id: 'bad_staff_badge',
          name: 'Staff Badge',
          category: 'staff',
          imageDataUri: encodePixelArtPngDataUri(8, 8, () => [239, 68, 68, 255]),
          description: 'Invalid role badge',
          associationType: 'event',
          eventName: 'Launch',
          availabilityCondition: 'Staff only',
        }),
      });
      assert.equal(rejStaffCat.status, 400);

      // b) Rejects SVG upload
      const rejSvg = await apiFetch(url, adminJar, '/api/v1/staff/badges/catalog', {
        method: 'POST',
        body: JSON.stringify({
          id: 'bad_svg_badge',
          name: 'SVG Badge',
          category: 'event',
          imageDataUri: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
          description: 'Invalid SVG artwork',
          associationType: 'event',
          eventName: 'Launch',
          availabilityCondition: 'Event participation',
        }),
      });
      assert.equal(rejSvg.status, 400);

      // c) Rejects reusing an official Maple Icon asset URL
      const rejIconReuse = await apiFetch(url, adminJar, '/api/v1/staff/badges/catalog', {
        method: 'POST',
        body: JSON.stringify({
          id: 'bad_reuse_badge',
          name: 'Fake Maple Icon',
          category: 'special',
          iconAssetUrl: OFFICIAL_MAPLE_ICON_ASSETS.administration,
          description: 'Should not allow official Maple Icon path',
          associationType: 'event',
          eventName: 'Launch',
          availabilityCondition: 'Special event',
        }),
      });
      assert.equal(rejIconReuse.status, 400);

      // d) Rejects missing partner/event association
      const rejNoAssoc = await apiFetch(url, adminJar, '/api/v1/staff/badges/catalog', {
        method: 'POST',
        body: JSON.stringify({
          id: 'bad_no_assoc',
          name: 'Orphan Badge',
          category: 'event',
          imageDataUri: encodePixelArtPngDataUri(8, 8, () => [34, 197, 94, 255]),
          description: 'Missing event or partner',
          availabilityCondition: 'Play in event',
        }),
      });
      assert.equal(rejNoAssoc.status, 400);

      // e) Create valid custom badge as Draft first (default isPublished = false)
      const validPng = encodePixelArtPngDataUri(8, 8, () => [16, 185, 129, 255]);
      const draftCreate = await apiFetch(url, adminJar, '/api/v1/staff/badges/catalog', {
        method: 'POST',
        body: JSON.stringify({
          id: 'winter_crest_26',
          name: 'Winter Crest',
          category: 'event',
          colorHex: '#10B981',
          colorToken: 'emerald',
          imageDataUri: validPng,
          description: 'Earned during Winter Crest showcase event.',
          associationType: 'event',
          eventName: 'Winter Crest 2026',
          availabilityCondition: 'Complete 3 showcase matches.',
          campaignDeadlineIso: new Date(Date.now() + 30 * 86400_000).toISOString(),
          isPublic: true,
          isActive: true,
        }),
      });
      assert.equal(draftCreate.status, 201);
      const draftBadge = draftCreate.json.badge as {isPublished: boolean; hasUploadedImage: boolean};
      assert.equal(draftBadge.isPublished, false);
      assert.equal(draftBadge.hasUploadedImage, true);

      // Draft badge stays hidden from public APIs and cannot be granted until published
      const clientDuringDraft = (await (await fetch(`${url}/api/v1/client/badges`)).json()) as {
        catalog: Array<{id: string}>;
      };
      assert.equal(clientDuringDraft.catalog.length, 0);

      const unauthedImgDuringDraft = await fetch(`${url}/api/v1/badges/winter_crest_26/image`);
      assert.equal(unauthedImgDuringDraft.status, 404);
      const clientImgDuringDraft = await fetch(`${url}/api/v1/client/badges/winter_crest_26/image`);
      assert.equal(clientImgDuringDraft.status, 404);

      const grantDraftAttempt = await apiFetch(url, adminJar, '/api/v1/staff/badges/grant', {
        method: 'POST',
        body: JSON.stringify({minecraftUuid: playerUuid, badgeId: 'winter_crest_26'}),
      });
      assert.equal(grantDraftAttempt.status, 400);

      // Staff session CAN preview draft image
      const staffDraftPreview = await fetch(`${url}/api/v1/badges/winter_crest_26/image`, {
        headers: {Cookie: adminJar.header()},
      });
      assert.equal(staffDraftPreview.status, 200);
      assert.equal(staffDraftPreview.headers.get('content-type'), 'image/png');
      assert.equal(staffDraftPreview.headers.get('x-content-type-options'), 'nosniff');

      // Step 7: Explicitly publish via POST /api/v1/staff/badges/:id/publish
      const pubRes = await apiFetch(url, adminJar, '/api/v1/staff/badges/winter_crest_26/publish', {
        method: 'POST',
        body: JSON.stringify({publish: true}),
      });
      assert.equal(pubRes.status, 200);
      assert.equal((pubRes.json.badge as {isPublished: boolean}).isPublished, true);

      // Now public client image + catalog expose Winter Crest with ETag / 304 support
      const clientBadgesPub = (await (await fetch(`${url}/api/v1/client/badges`)).json()) as {
        catalog: Array<{id: string; iconAssetUrl: string; eventName: string}>;
      };
      assert.equal(clientBadgesPub.catalog.length, 1);
      assert.equal(clientBadgesPub.catalog[0].id, 'winter_crest_26');
      assert.equal(clientBadgesPub.catalog[0].eventName, 'Winter Crest 2026');
      assert.ok(clientBadgesPub.catalog[0].iconAssetUrl.includes('/api/v1/badges/winter_crest_26/image'));

      const webImgPub = await fetch(`${url}${clientBadgesPub.catalog[0].iconAssetUrl}`);
      assert.equal(webImgPub.status, 200);
      assert.equal(webImgPub.headers.get('content-type'), 'image/png');

      const clientImgPub = await fetch(`${url}/api/v1/client/badges/winter_crest_26/image`);
      assert.equal(clientImgPub.status, 200);
      assert.equal(clientImgPub.headers.get('content-type'), 'image/png');
      assert.equal(clientImgPub.headers.get('x-content-type-options'), 'nosniff');
      const etag = clientImgPub.headers.get('etag');
      assert.ok(etag);
      const clientImg304 = await fetch(`${url}/api/v1/client/badges/winter_crest_26/image`, {
        headers: {'If-None-Match': etag},
      });
      assert.equal(clientImg304.status, 304);

      // Grant published badge -> Player equips it -> Public Profile returns both Booster Maple Icon & Winter Crest Equipped Badge
      const grantPub = await apiFetch(url, adminJar, '/api/v1/staff/badges/grant', {
        method: 'POST',
        body: JSON.stringify({minecraftUuid: playerUuid, badgeId: 'winter_crest_26'}),
      });
      assert.equal(grantPub.status, 201);

      const equipPub = await apiFetch(url, playerJar, '/api/v1/account/badges/equip', {
        method: 'POST',
        body: JSON.stringify({badgeId: 'winter_crest_26'}),
      });
      assert.equal(equipPub.status, 200);

      const finalProfile = (await (await fetch(`${url}/api/v1/players/${playerUuid}/profile`)).json()) as {
        mapleIcon: {roleId: string; iconAssetPath: string};
        equippedBadge: {id: string; name: string} | null;
      };
      assert.equal(finalProfile.mapleIcon.roleId, 'booster');
      assert.equal(finalProfile.mapleIcon.iconAssetPath, OFFICIAL_MAPLE_ICON_ASSETS.booster);
      assert.equal(finalProfile.equippedBadge?.id, 'winter_crest_26');
      assert.equal(finalProfile.equippedBadge?.name, 'Winter Crest');
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      await db.close();
    }
  });
});
