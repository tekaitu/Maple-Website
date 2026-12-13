import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type {AddressInfo} from 'node:net';
import test from 'node:test';
import {createMapleApp} from '../server.ts';
import type {ServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {runMigrations} from '../server/db/migrations.ts';
import {grantEntitlement} from '../server/services/entitlementsRepo.ts';
import {ingestPartnerPluginEvent} from '../server/services/partnersRepo.ts';
import {encodePixelArtPngDataUri} from '../shared/bbmodel.ts';

function buildTestConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  return {
    port: 0,
    nodeEnv: 'test',
    isProduction: false,
    appUrl: 'http://127.0.0.1:3000',
    sessionSecret: 'ecosystem-upgrades-session-secret-0123456789abcdef0123456789abcdef',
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
      adminPasscode: 'ecosystem-staff-secret-01',
    },
    tebex: {
      publicToken: 'spk3-ecosystem-public',
      privateKey: 'priv-ecosystem-private',
      webhookSecret: 'whsec_ecosystem_secret_0123456789',
      apiBaseUrl: 'https://headless.tebex.io/api',
      verifyWebhookIp: false,
      packageMappings: {},
      configured: true,
      webhookConfigured: true,
    },
    ...overrides,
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

async function apiFetch(baseUrl: string, jar: CookieJar, path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  const cookieHeader = jar.header();
  if (cookieHeader) headers.set('Cookie', cookieHeader);
  headers.set('X-Requested-With', 'maple-web');
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${baseUrl}${path}`, {...init, headers, redirect: 'manual'});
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

function createSampleBbmodel(
  name: string,
  rgba: [number, number, number, number],
  cubeCount = 1,
) {
  const tex = encodePixelArtPngDataUri(8, 8, () => rgba);
  const elements = Array.from({length: cubeCount}, (_, i) => ({
    uuid: `cube_${i + 1}`,
    name: `part_${i + 1}`,
    type: 'cube',
    from: [-2, i, -2],
    to: [2, i + 4, 2],
    origin: [0, i + 2, 0],
    faces: {
      north: {uv: [0, 0, 8, 8], texture: 0},
      south: {uv: [0, 0, 8, 8], texture: 0},
    },
  }));
  return {
    meta: {format_version: '4.10', model_format: 'free'},
    name,
    resolution: {width: 8, height: 8},
    textures: [{id: '0', name: `${name.toLowerCase().replace(/\s+/g, '_')}.png`, source: tex}],
    elements,
    outliner: elements.map((e) => e.uuid),
  };
}

function signPartnerRequest(secret: string, timestamp: string, rawBody: string): string {
  const hex = crypto
    .createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`, 'utf8')
    .digest('hex');
  return `sha256=${hex}`;
}

test('Maple Ecosystem Upgrades: Roles, Maple Icon, Single-Badge Rule, Cosmetics Pipeline & Partner Campaigns', async (t) => {
  const cfg = buildTestConfig();
  const db = createDatabase(cfg);
  await runMigrations(db);

  const playerUuid = 'aaaa1111bbbb2222cccc3333dddd4444';
  const modUuid = 'eeee5555ffff66660000111122223333';
  const adminUuid = '99990000aaaa1111bbbb2222cccc3333';
  const playerMcToken = 'mc-token-hero-1';

  let oauthUser: 'player' | 'mod' | 'admin' = 'player';
  const {app} = await createMapleApp({
    config: cfg,
    db,
    skipFrontend: true,
    minecraftFetch: async (_input, init) => {
      const auth = new Headers(init?.headers).get('Authorization') ?? '';
      if (auth === `Bearer ${playerMcToken}`) {
        return new Response(
          JSON.stringify({id: playerUuid, name: 'MapleHero', skins: []}),
          {status: 200, headers: {'Content-Type': 'application/json'}},
        );
      }
      return new Response(JSON.stringify({error: 'Unauthorized'}), {status: 401});
    },
    oauthOverrides: {
      authenticateMicrosoft: async () => {
        if (oauthUser === 'mod') {
          return {
            microsoftSubject: 'ms-sub-mod',
            microsoftLabel: 'ModOperator',
            minecraft: {
              ok: true,
              profile: {
                minecraftUuid: modUuid,
                username: 'ModOperator',
                skinUrl: `https://mc-heads.net/avatar/${modUuid}/96`,
                skinVariant: 'classic',
              },
            },
          };
        }
        if (oauthUser === 'admin') {
          return {
            microsoftSubject: 'ms-sub-admin',
            microsoftLabel: 'RootOwner',
            minecraft: {
              ok: true,
              profile: {
                minecraftUuid: adminUuid,
                username: 'RootOwner',
                skinUrl: `https://mc-heads.net/avatar/${adminUuid}/96`,
                skinVariant: 'classic',
              },
            },
          };
        }
        return {
          microsoftSubject: 'ms-sub-player',
          microsoftLabel: 'MapleHero',
          minecraft: {
            ok: true,
            profile: {
              minecraftUuid: playerUuid,
              username: 'MapleHero',
              skinUrl: `https://mc-heads.net/avatar/${playerUuid}/96`,
              skinVariant: 'slim',
            },
          },
        };
      },
    },
  });

  const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

  try {
    // Seed users via web registration + Microsoft linking
    const adminJar = new CookieJar();
    const regAdmin = await apiFetch(url, adminJar, '/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        handle: 'RootOwner',
        email: 'rootadmin@mapleclient.net',
        password: 'AdminPassword!123',
      }),
    });
    assert.equal(regAdmin.status, 201);

    oauthUser = 'admin';
    const msAdminStart = await apiFetch(url, adminJar, '/api/v1/oauth/microsoft/start', {
      method: 'POST',
      body: JSON.stringify({mode: 'link'}),
    });
    const msAdminState = new URL(msAdminStart.json.authorizationUrl as string).searchParams.get('state')!;
    const msAdminCb = await apiFetch(
      url,
      adminJar,
      `/api/auth/microsoft/callback?code=admin&state=${encodeURIComponent(msAdminState)}`,
    );
    assert.equal(msAdminCb.status, 200);

    // Register a non-admin Staff user to test role hierarchy boundaries
    const staffJar = new CookieJar();
    const regStaff = await apiFetch(url, staffJar, '/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        handle: 'StaffHelper',
        email: 'staffhelper@mapleclient.net',
        password: 'StaffPassword!123',
      }),
    });
    assert.equal(regStaff.status, 201);
    const staffUserId = (regStaff.json.account as {id: string}).id;
    await db.execute(`UPDATE maple_users SET role = 'staff' WHERE id = $1`, [staffUserId]);

    // Link player via Microsoft OAuth
    oauthUser = 'player';
    const playerJar = new CookieJar();
    const msPlayerStart = await apiFetch(url, playerJar, '/api/v1/oauth/microsoft/start', {
      method: 'POST',
      body: JSON.stringify({mode: 'login'}),
    });
    const msPlayerState = new URL(msPlayerStart.json.authorizationUrl as string).searchParams.get('state')!;
    const msPlayerCb = await apiFetch(
      url,
      playerJar,
      `/api/auth/microsoft/callback?code=player&state=${encodeURIComponent(msPlayerState)}`,
    );
    assert.equal(msPlayerCb.status, 200);

    // Exchange Launcher + Mod tokens for the verified player
    const launcherExRes = await fetch(`${url}/api/v1/launcher/auth/exchange`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({minecraftAccessToken: playerMcToken}),
    });
    assert.equal(launcherExRes.status, 200);
    const launcherToken = ((await launcherExRes.json()) as {accessToken: string}).accessToken;

    const modMintRes = await fetch(`${url}/api/v1/client/auth/mod-token`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${launcherToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({deviceLabel: 'Fabric Test'}),
    });
    assert.equal(modMintRes.status, 200);
    const modToken = ((await modMintRes.json()) as {accessToken: string}).accessToken;

    await t.test('1. Identity Roles, Permanent Maple Icon, +Maple Cosmetic Rule & Role Hierarchy', async () => {
      const catRes = await fetch(`${url}/api/v1/roles/catalog`);
      assert.equal(catRes.status, 200);
      const {roles} = (await catRes.json()) as {
        roles: Array<{id: string; iconColorHex: string}>;
      };
      const colorById = new Map(roles.map((r) => [r.id, r.iconColorHex]));
      assert.equal(colorById.get('owner'), '#EF4444');
      assert.equal(colorById.get('manager'), '#EF4444');
      assert.equal(colorById.get('admin'), '#EF4444');
      assert.equal(colorById.get('development'), '#3B82F6');
      assert.equal(colorById.get('head'), '#EAB308');
      assert.equal(colorById.get('moderation'), '#06B6D4');
      assert.equal(colorById.get('production'), '#22C55E');
      assert.equal(colorById.get('creator'), '#A855F7');
      assert.equal(colorById.get('partner'), '#D946EF');

      // Grant Maple+ to player -> Gold #EAB308 icon & +Maple tag, ZERO admin permissions
      const grantPlus = await apiFetch(url, adminJar, '/api/v1/staff/entitlements/grant', {
        method: 'POST',
        body: JSON.stringify({
          minecraftUuid: playerUuid,
          entitlementType: 'maple_plus',
          itemKey: 'maple_plus',
          reason: 'Verify +Maple Gold icon without admin perms',
        }),
      });
      assert.equal(grantPlus.status, 201);

      const mePlus = await apiFetch(url, playerJar, '/api/v1/auth/me');
      assert.equal(mePlus.status, 200);
      const acctPlus = mePlus.json.account as {
        role: string;
        maplePlus: boolean;
        maplePlusActive: boolean;
        mapleIcon: {permanent: boolean; unequippable: boolean; colorHex: string; source: string};
      };
      assert.equal(acctPlus.role, 'player');
      assert.equal(acctPlus.maplePlus, true);
      assert.equal(acctPlus.maplePlusActive, true);
      assert.equal(acctPlus.mapleIcon.permanent, true);
      assert.equal(acctPlus.mapleIcon.unequippable, true);
      assert.equal(acctPlus.mapleIcon.colorHex, '#EAB308');
      assert.equal(acctPlus.mapleIcon.source, 'maple_plus');

      const idPlusRes = await fetch(`${url}/api/v1/client/mod/bootstrap`, {
        headers: {Authorization: `Bearer ${modToken}`},
      });
      assert.equal(idPlusRes.status, 200);
      const idPlus = (await idPlusRes.json()) as {
        mapleIcon: {colorHex: string; source: string};
        maplePlus: {active: boolean; indicator: string | null; grantsAdminPermissions: boolean};
      };
      assert.equal(idPlus.mapleIcon.colorHex, '#EAB308');
      assert.equal(idPlus.mapleIcon.source, 'maple_plus');
      assert.equal(idPlus.maplePlus.active, true);
      assert.equal(idPlus.maplePlus.indicator, '+Maple');
      assert.equal(idPlus.maplePlus.grantsAdminPermissions, false);

      const playerSnapRes = await fetch(`${url}/api/v1/client/player`, {
        headers: {Authorization: `Bearer ${launcherToken}`},
      });
      assert.equal(playerSnapRes.status, 200);
      const playerSnapJson = (await playerSnapRes.json()) as {
        snapshot: {mapleIcon: {colorHex: string; source: string}};
      };
      assert.equal(playerSnapJson.snapshot.mapleIcon.colorHex, '#EAB308');
      assert.equal(playerSnapJson.snapshot.mapleIcon.source, 'maple_plus');

      // +Maple player still blocked from staff endpoints
      const forbiddenSearch = await apiFetch(url, playerJar, '/api/v1/staff/roles/search');
      assert.equal(forbiddenSearch.status, 403);

      // Non-admin staff cannot assign Admin or Owner role (403)
      const staffAssignAdmin = await apiFetch(
        url,
        staffJar,
        `/api/v1/staff/roles/players/${playerUuid}/primary`,
        {
          method: 'PUT',
          body: JSON.stringify({roleId: 'admin', reason: 'Attempt escalation'}),
        },
      );
      assert.equal(staffAssignAdmin.status, 403);

      // Admin assigns Primary Role 'creator' (#A855F7) -> overrides Maple+ gold icon while preserving +Maple tag
      const assignCreator = await apiFetch(
        url,
        adminJar,
        `/api/v1/staff/roles/players/${playerUuid}/primary`,
        {
          method: 'PUT',
          body: JSON.stringify({roleId: 'creator', reason: 'Verified Maple Creator'}),
        },
      );
      assert.equal(assignCreator.status, 200);
      const presAfterCreator = assignCreator.json.presentation as {
        primaryRole: {id: string; iconColorHex: string};
        mapleIcon: {colorHex: string; source: string};
        maplePlus: {active: boolean; indicator: string | null};
      };
      assert.equal(presAfterCreator.primaryRole.id, 'creator');
      assert.equal(presAfterCreator.mapleIcon.colorHex, '#A855F7');
      assert.equal(presAfterCreator.mapleIcon.source, 'primary_role');
      assert.equal(presAfterCreator.maplePlus.active, true);
      assert.equal(presAfterCreator.maplePlus.indicator, '+Maple');

      // Assign Secondary Role 'partner' with future expiry & check audit logs
      const futureIso = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
      const assignSec = await apiFetch(
        url,
        adminJar,
        `/api/v1/staff/roles/players/${playerUuid}/secondary`,
        {
          method: 'POST',
          body: JSON.stringify({
            roleId: 'partner',
            reason: 'Partner spotlight week',
            expiresAtIso: futureIso,
          }),
        },
      );
      assert.equal(assignSec.status, 201);
      const secRoles = (assignSec.json.presentation as {secondaryRoles: Array<{roleId: string}>}).secondaryRoles;
      assert.equal(secRoles.some((r) => r.roleId === 'partner'), true);

      // Verify Mod Bootstrap carries full primaryRole, secondaryRoles, mapleIcon & maplePlus
      const modBootRes = await fetch(`${url}/api/v1/client/mod/bootstrap`, {
        headers: {Authorization: `Bearer ${modToken}`},
      });
      assert.equal(modBootRes.status, 200);
      const modBoot = (await modBootRes.json()) as {
        primaryRole: {id: string};
        secondaryRoles: Array<{roleId: string}>;
        mapleIcon: {colorHex: string; source: string};
        maplePlus: {active: boolean; indicator: string};
      };
      assert.equal(modBoot.primaryRole.id, 'creator');
      assert.equal(modBoot.secondaryRoles.some((r) => r.roleId === 'partner'), true);
      assert.equal(modBoot.mapleIcon.colorHex, '#A855F7');
      assert.equal(modBoot.maplePlus.indicator, '+Maple');

      // Revoke secondary role cleanly & check audit logs
      const revokeSec = await apiFetch(
        url,
        adminJar,
        `/api/v1/staff/roles/players/${playerUuid}/secondary/partner`,
        {method: 'DELETE', body: JSON.stringify({reason: 'Spotlight ended'})},
      );
      assert.equal(revokeSec.status, 200);

      const auditRes = await apiFetch(
        url,
        adminJar,
        `/api/v1/staff/roles/audit-logs?uuid=${playerUuid}`,
      );
      assert.equal(auditRes.status, 200);
      const logs = auditRes.json.logs as Array<{actionType: string; roleId: string}>;
      assert.equal(logs.some((l) => l.actionType === 'assign_primary' && l.roleId === 'creator'), true);
      assert.equal(logs.some((l) => l.actionType === 'assign_secondary' && l.roleId === 'partner'), true);
      assert.equal(logs.some((l) => l.actionType === 'revoke_secondary' && l.roleId === 'partner'), true);
    });

    await t.test('2. Atomic Single-Badge Rule across Website, Launcher, Mod Bootstrap & Public Profile', async () => {
      for (const [id, name, hex] of [
        ['alpha_star', 'Alpha Star', '#38BDF8'],
        ['beta_crown', 'Beta Crown', '#F59E0B'],
      ] as const) {
        const res = await apiFetch(url, adminJar, '/api/v1/staff/badges/catalog', {
          method: 'POST',
          body: JSON.stringify({
            id,
            name,
            category: 'community',
            colorHex: hex,
            colorToken: 'sky',
            iconKey: 'star',
            imageDataUri: encodePixelArtPngDataUri(8, 8, () => [56, 189, 248, 255]),
            description: `${name} test badge`,
            associationType: 'event',
            eventName: `${name} Event`,
            availabilityCondition: `Earned during ${name} showcase.`,
            isPublic: true,
            isPublished: true,
            isActive: true,
          }),
        });
        assert.equal(res.status, 201);

        const grantRes = await apiFetch(url, adminJar, '/api/v1/staff/badges/grant', {
          method: 'POST',
          body: JSON.stringify({
            minecraftUuid: playerUuid,
            badgeId: id,
            reason: 'Single-badge rule test',
          }),
        });
        assert.equal(grantRes.status, 201);
      }

      const unownedCreate = await apiFetch(url, adminJar, '/api/v1/staff/badges/catalog', {
        method: 'POST',
        body: JSON.stringify({
          id: 'gamma_unowned',
          name: 'Gamma Unowned',
          category: 'community',
          colorHex: '#6366F1',
          colorToken: 'indigo',
          iconKey: 'shield',
          imageDataUri: encodePixelArtPngDataUri(8, 8, () => [99, 102, 241, 255]),
          description: 'Unowned badge for 403 check',
          associationType: 'event',
          eventName: 'Gamma Showcase',
          availabilityCondition: 'Granted to Gamma winners.',
          isPublic: true,
          isPublished: true,
          isActive: true,
        }),
      });
      assert.equal(unownedCreate.status, 201);

      // Equip non-owned badge returns 403
      const unownedEquip = await apiFetch(url, playerJar, '/api/v1/account/badges/equip', {
        method: 'POST',
        body: JSON.stringify({badgeId: 'gamma_unowned'}),
      });
      assert.equal(unownedEquip.status, 403);

      // Web equips alpha_star -> strictly 1 equipped badge
      const equipA = await apiFetch(url, playerJar, '/api/v1/account/badges/equip', {
        method: 'POST',
        body: JSON.stringify({badgeId: 'alpha_star'}),
      });
      assert.equal(equipA.status, 200);
      const webBadgesA = equipA.json.badges as Array<{id: string; equipped: boolean}>;
      assert.equal(webBadgesA.filter((b) => b.equipped).length, 1);
      assert.equal(webBadgesA.find((b) => b.equipped)?.id, 'alpha_star');

      // Launcher equips beta_crown -> atomically unequips alpha_star
      const equipBRes = await fetch(`${url}/api/v1/client/badges/equip`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${launcherToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({badgeId: 'beta_crown'}),
      });
      assert.equal(equipBRes.status, 200);
      const equipBJson = (await equipBRes.json()) as {
        equippedBadge: {id: string; equipped: boolean};
        playerBadges: Array<{id: string; equipped: boolean}>;
      };
      assert.equal(equipBJson.equippedBadge.id, 'beta_crown');
      assert.equal(equipBJson.playerBadges.filter((b) => b.equipped).length, 1);
      assert.equal(equipBJson.playerBadges.find((b) => b.id === 'alpha_star')?.equipped, false);

      // Verify Mod Bootstrap & Public Profile reflect ONLY beta_crown
      const modBootRes = await fetch(`${url}/api/v1/client/mod/bootstrap`, {
        headers: {Authorization: `Bearer ${modToken}`},
      });
      const modBoot = (await modBootRes.json()) as {
        equippedBadge: {id: string} | null;
        badges: Array<{id: string; equipped: boolean}>;
      };
      assert.equal(modBoot.equippedBadge?.id, 'beta_crown');
      assert.equal(modBoot.badges.length, 1);

      const pubRes = await fetch(`${url}/api/v1/players/${playerUuid}/profile`);
      assert.equal(pubRes.status, 200);
      const pubJson = (await pubRes.json()) as {
        equippedBadge: {id: string} | null;
        badges: Array<{id: string}>;
      };
      assert.equal(pubJson.equippedBadge?.id, 'beta_crown');
      assert.equal(pubJson.badges.length, 1);

      // Unequip via web -> equippedBadge === null
      const unequipRes = await apiFetch(url, playerJar, '/api/v1/account/badges/unequip', {
        method: 'POST',
      });
      assert.equal(unequipRes.status, 200);
      assert.equal(unequipRes.json.equippedBadge, null);
    });

    await t.test('3. Cosmetics Pipeline: Back Items, Preview/Texture Replace, ETag/304 & Archive', async () => {
      const createRes = await apiFetch(url, adminJar, '/api/v1/staff/cosmetics', {
        method: 'POST',
        body: JSON.stringify({
          name: 'Maple Backpack Wings',
          category: 'back_items',
          description: 'Back item cosmetic with compatibility checks.',
          priceShards: 120,
          priceUsdCents: 599,
          bbmodel: createSampleBbmodel('Maple Backpack Wings', [234, 88, 12, 255], 2),
          bbmodelFilename: 'backpack_wings.bbmodel',
          isPublished: true,
        }),
      });
      assert.equal(createRes.status, 201);
      const cos = createRes.json.cosmetic as {
        id: string;
        category: string;
        previewImageUrl: string;
        textureUrl: string;
        compatibilityWarnings: unknown[];
      };
      assert.equal(cos.category, 'back_items');
      assert.ok(Array.isArray(cos.compatibilityWarnings));

      // Upload custom PNG preview image & replace texture
      const customPreviewUri = encodePixelArtPngDataUri(8, 8, () => [16, 185, 129, 255]);
      const prevUpRes = await apiFetch(url, adminJar, `/api/v1/staff/cosmetics/${cos.id}/preview`, {
        method: 'POST',
        body: JSON.stringify({dataUri: customPreviewUri}),
      });
      assert.equal(prevUpRes.status, 200);
      const updatedPreviewUrl = (prevUpRes.json.cosmetic as {previewImageUrl: string}).previewImageUrl;
      assert.ok(updatedPreviewUrl.includes(`/api/v1/client/cosmetics/${cos.id}/preview`));

      const newTexUri = encodePixelArtPngDataUri(8, 8, () => [37, 99, 235, 255]);
      const texUpRes = await apiFetch(url, adminJar, `/api/v1/staff/cosmetics/${cos.id}/texture`, {
        method: 'POST',
        body: JSON.stringify({textureIndex: 0, dataUri: newTexUri}),
      });
      assert.equal(texUpRes.status, 200);

      // Verify /api/v1/client/cosmetics/:id/preview ETag + 304 + SHA-256
      const prevPath = updatedPreviewUrl.replace('http://127.0.0.1:3000', '');
      const prevRes = await fetch(`${url}${prevPath}`);
      assert.equal(prevRes.status, 200);
      assert.equal(prevRes.headers.get('content-type')?.includes('image/png'), true);
      const prevSha = prevRes.headers.get('x-maple-asset-sha256')!;
      const prevBuf = Buffer.from(await prevRes.arrayBuffer());
      assert.equal(crypto.createHash('sha256').update(prevBuf).digest('hex'), prevSha);
      const prevEtag = prevRes.headers.get('etag')!;
      const prev304 = await fetch(`${url}${prevPath}`, {
        headers: {'If-None-Match': prevEtag},
      });
      assert.equal(prev304.status, 304);

      // Archive cosmetic -> hidden from public store, visible with includeArchived=true
      const archRes = await apiFetch(url, adminJar, `/api/v1/staff/cosmetics/${cos.id}/archive`, {
        method: 'POST',
        body: JSON.stringify({archive: true}),
      });
      assert.equal(archRes.status, 200);
      assert.equal((archRes.json.cosmetic as {isArchived: boolean}).isArchived, true);

      const storeRes = await fetch(`${url}/api/v1/store/cosmetics`);
      const storeCos = ((await storeRes.json()) as {cosmetics: Array<{id: string}>}).cosmetics;
      assert.equal(storeCos.some((c) => c.id === cos.id), false);

      const staffListArch = await apiFetch(url, adminJar, '/api/v1/staff/cosmetics?includeArchived=true');
      assert.equal(
        (staffListArch.json.cosmetics as Array<{id: string; isArchived: boolean}>).some(
          (c) => c.id === cos.id && c.isArchived,
        ),
        true,
      );
    });

    await t.test('4. Partner Servers, HMAC Plugin Events, Key Rotation & Time-Limited Campaigns', async () => {
      // Create partner badge & temporary campaign badge
      for (const [id, name] of [
        ['partner_skyblock', 'Skyblock Explorer'],
        ['camp_winter_26', 'Winter Blitz 2026'],
      ] as const) {
        const bRes = await apiFetch(url, adminJar, '/api/v1/staff/badges/catalog', {
          method: 'POST',
          body: JSON.stringify({
            id,
            name,
            category: id.startsWith('camp') ? 'event' : 'partner',
            colorHex: '#F97316',
            colorToken: 'orange',
            iconKey: 'globe',
            imageDataUri: encodePixelArtPngDataUri(8, 8, () => [249, 115, 22, 255]),
            description: `${name} reward badge`,
            associationType: 'event',
            eventName: name,
            availabilityCondition: `Unlockable on ${name}.`,
            isPublic: true,
            isPublished: true,
            isActive: true,
          }),
        });
        assert.equal(bRes.status, 201);
      }

      // Create & publish partner server
      const psRes = await apiFetch(url, adminJar, '/api/v1/staff/partners', {
        method: 'POST',
        body: JSON.stringify({
          name: 'Maple Sky Realms',
          slug: 'maple-sky-realms',
          minecraftAddress: 'play.maplesky.net',
          category: 'skyblock',
          description: 'Official Skyblock partner network.',
          status: 'published',
          isFeatured: true,
          partnerBadgeId: 'partner_skyblock',
          badgePolicy: 'first_join',
        }),
      });
      assert.equal(psRes.status, 201);
      const partnerServer = psRes.json.server as {id: string; status: string};
      assert.equal(partnerServer.status, 'published');

      // Mint integration key & inspect masked secret preview on GET
      const keyCreateRes = await apiFetch(
        url,
        adminJar,
        `/api/v1/staff/partners/${partnerServer.id}/integrations`,
        {
          method: 'POST',
          body: JSON.stringify({label: 'Velocity Production Proxy'}),
        },
      );
      assert.equal(keyCreateRes.status, 201);
      const integration = keyCreateRes.json.integration as {id: string; keyId: string; secretPreview: string};
      const secret1 = keyCreateRes.json.plaintextSecret as string;
      assert.ok(secret1.startsWith('mpsk_'));

      const keyListRes = await apiFetch(
        url,
        adminJar,
        `/api/v1/staff/partners/${partnerServer.id}/integrations`,
      );
      const listedKeys = keyListRes.json.integrations as Array<Record<string, unknown>>;
      assert.equal(listedKeys.length, 1);
      assert.equal('plaintextSecret' in listedKeys[0], false);
      assert.equal(listedKeys[0].secretPreview, integration.secretPreview);

      // Bad signature -> 401
      const tsNow = String(Math.floor(Date.now() / 1000));
      const badBody = JSON.stringify({
        eventId: 'evt_bad_sig_001',
        eventType: 'player_join',
        minecraftUuid: playerUuid,
        minecraftUsername: 'MapleHero',
      });
      const badSigRes = await fetch(`${url}/api/v1/partner/events`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Maple-Partner-Key': integration.keyId,
          'X-Maple-Timestamp': tsNow,
          'X-Maple-Signature': 'sha256=' + '0'.repeat(64),
        },
        body: badBody,
      });
      assert.equal(badSigRes.status, 401);

      // Stale timestamp (>5 min) -> 401
      const staleTs = String(Math.floor(Date.now() / 1000) - 600);
      const staleRes = await fetch(`${url}/api/v1/partner/events`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Maple-Partner-Key': integration.keyId,
          'X-Maple-Timestamp': staleTs,
          'X-Maple-Signature': signPartnerRequest(secret1, staleTs, badBody),
        },
        body: badBody,
      });
      assert.equal(staleRes.status, 401);

      // Valid signed player_join via HTTP -> grants partner_skyblock badge (202)
      const joinPayload = JSON.stringify({
        eventId: 'evt_join_http_001',
        eventType: 'player_join',
        minecraftUuid: playerUuid,
        minecraftUsername: 'MapleHero',
      });
      const joinRes = await fetch(`${url}/api/v1/partner/events`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Maple-Partner-Key': integration.keyId,
          'X-Maple-Timestamp': tsNow,
          'X-Maple-Signature': signPartnerRequest(secret1, tsNow, joinPayload),
        },
        body: joinPayload,
      });
      assert.equal(joinRes.status, 202);
      const joinJson = (await joinRes.json()) as {badgeGrantedId: string; duplicate: boolean};
      assert.equal(joinJson.badgeGrantedId, 'partner_skyblock');
      assert.equal(joinJson.duplicate, false);

      // Duplicate eventId -> 200 duplicate: true (idempotent)
      const dupRes = await fetch(`${url}/api/v1/partner/events`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Maple-Partner-Key': integration.keyId,
          'X-Maple-Timestamp': tsNow,
          'X-Maple-Signature': signPartnerRequest(secret1, tsNow, joinPayload),
        },
        body: joinPayload,
      });
      assert.equal(dupRes.status, 200);
      assert.equal(((await dupRes.json()) as {duplicate: boolean}).duplicate, true);

      // Rotate key -> old secret fails 401, new secret works 202
      const rotRes = await apiFetch(
        url,
        adminJar,
        `/api/v1/staff/partners/${partnerServer.id}/integrations/${integration.id}/rotate`,
        {method: 'POST'},
      );
      assert.equal(rotRes.status, 200);
      const secret2 = rotRes.json.plaintextSecret as string;
      assert.notEqual(secret2, secret1);

      const hbBody = JSON.stringify({eventId: 'evt_hb_after_rot', eventType: 'heartbeat'});
      const oldSecRes = await fetch(`${url}/api/v1/partner/events`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Maple-Partner-Key': integration.keyId,
          'X-Maple-Timestamp': tsNow,
          'X-Maple-Signature': signPartnerRequest(secret1, tsNow, hbBody),
        },
        body: hbBody,
      });
      assert.equal(oldSecRes.status, 401);

      const newSecRes = await fetch(`${url}/api/v1/partner/events`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Maple-Partner-Key': integration.keyId,
          'X-Maple-Timestamp': tsNow,
          'X-Maple-Signature': signPartnerRequest(secret2, tsNow, hbBody),
        },
        body: hbBody,
      });
      assert.equal(newSecRes.status, 202);

      // Disable integration -> 403, then re-enable -> works
      const disableRes = await apiFetch(
        url,
        adminJar,
        `/api/v1/staff/partners/${partnerServer.id}/integrations/${integration.id}/toggle`,
        {method: 'PATCH', body: JSON.stringify({isEnabled: false})},
      );
      assert.equal(disableRes.status, 200);
      const hbDisabledBody = JSON.stringify({eventId: 'evt_hb_disabled', eventType: 'heartbeat'});
      const disabledCall = await fetch(`${url}/api/v1/partner/events`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Maple-Partner-Key': integration.keyId,
          'X-Maple-Timestamp': tsNow,
          'X-Maple-Signature': signPartnerRequest(secret2, tsNow, hbDisabledBody),
        },
        body: hbDisabledBody,
      });
      assert.equal(disabledCall.status, 403);

      await apiFetch(
        url,
        adminJar,
        `/api/v1/staff/partners/${partnerServer.id}/integrations/${integration.id}/toggle`,
        {method: 'PATCH', body: JSON.stringify({isEnabled: true})},
      );

      // Create Time-Limited Campaign (2m cumulative playtime across 2 separate visits, retainAfterEnd=false)
      const baseMs = Date.now();
      const campRes = await apiFetch(
        url,
        adminJar,
        `/api/v1/staff/partners/${partnerServer.id}/campaigns`,
        {
          method: 'POST',
          body: JSON.stringify({
            badgeId: 'camp_winter_26',
            name: 'Winter Blitz 2026',
            description: 'Play 2 minutes across 2 separate visits.',
            startsAtIso: new Date(baseMs - 60_000).toISOString(),
            endsAtIso: new Date(baseMs + 7 * 24 * 3600_000).toISOString(),
            requiredPlaytimeMinutes: 2,
            playtimeMode: 'cumulative',
            minSeparateVisits: 2,
            retainAfterEnd: false,
          }),
        },
      );
      assert.equal(campRes.status, 201);
      const campaign = campRes.json.campaign as {id: string; isLive: boolean};
      assert.equal(campaign.isLive, true);

      // Visit 1: join at t0, heartbeat at t0 + 130s (enough playtime, only 1 visit so not yet unlocked)
      const sendSimulatedEvent = async (
        eventId: string,
        eventType: 'player_join' | 'heartbeat' | 'player_quit',
        atMs: number,
      ) => {
        const tsStr = String(Math.floor(atMs / 1000));
        const raw = JSON.stringify({
          eventId,
          eventType,
          minecraftUuid: playerUuid,
          minecraftUsername: 'MapleHero',
        });
        return ingestPartnerPluginEvent(db, {
          encryptionSecret: cfg.sessionSecret,
          keyId: integration.keyId,
          timestampHeader: tsStr,
          signatureHeader: signPartnerRequest(secret2, tsStr, raw),
          rawBody: raw,
          sourceIp: '127.0.0.1',
          nowMs: atMs,
        });
      };

      const v1Join = await sendSimulatedEvent('camp_v1_join', 'player_join', baseMs);
      assert.equal(v1Join.ok, true);
      const v1Hb = await sendSimulatedEvent('camp_v1_hb', 'heartbeat', baseMs + 130_000);
      assert.equal(v1Hb.ok, true);
      if (v1Hb.ok) {
        assert.deepEqual(v1Hb.grantedCampaignBadgeIds ?? [], []);
      }
      const v1Quit = await sendSimulatedEvent('camp_v1_quit', 'player_quit', baseMs + 140_000);
      assert.equal(v1Quit.ok, true);

      // Pause & resume campaign mid-flight
      const pauseRes = await apiFetch(
        url,
        adminJar,
        `/api/v1/staff/partners/${partnerServer.id}/campaigns/${campaign.id}/pause`,
        {method: 'POST'},
      );
      assert.equal(pauseRes.status, 200);
      assert.equal((pauseRes.json.campaign as {status: string}).status, 'paused');

      const resumeRes = await apiFetch(
        url,
        adminJar,
        `/api/v1/staff/partners/${partnerServer.id}/campaigns/${campaign.id}/resume`,
        {method: 'POST'},
      );
      assert.equal(resumeRes.status, 200);
      assert.equal((resumeRes.json.campaign as {status: string}).status, 'active');

      // Visit 2 (>30m later) unlocks camp_winter_26 campaign badge!
      const v2Join = await sendSimulatedEvent('camp_v2_join', 'player_join', baseMs + 40 * 60_000);
      assert.equal(v2Join.ok, true);
      if (v2Join.ok) {
        assert.equal(v2Join.grantedCampaignBadgeIds?.includes('camp_winter_26'), true);
      }

      // Verify /api/v1/account/partners & /api/v1/client/partners/progress report 100% campaign completion
      const acctPartnersRes = await apiFetch(url, playerJar, '/api/v1/account/partners');
      assert.equal(acctPartnersRes.status, 200);
      const progressList = acctPartnersRes.json.campaignProgress as Array<{
        campaignId: string;
        separateVisitCount: number;
        percentComplete: number;
        badgeGrantedAtIso: string | null;
      }>;
      const campProg = progressList.find((p) => p.campaignId === campaign.id);
      assert.ok(campProg);
      assert.equal(campProg.separateVisitCount, 2);
      assert.equal(campProg.percentComplete, 100);
      assert.ok(campProg.badgeGrantedAtIso);

      const clientProgRes = await fetch(`${url}/api/v1/client/partners/progress`, {
        headers: {Authorization: `Bearer ${launcherToken}`},
      });
      assert.equal(clientProgRes.status, 200);

      // Extend & End temporary campaign (retainAfterEnd: false) -> revokes camp_winter_26 badge
      const extendRes = await apiFetch(
        url,
        adminJar,
        `/api/v1/staff/partners/${partnerServer.id}/campaigns/${campaign.id}/extend`,
        {method: 'POST', body: JSON.stringify({extendMinutes: 60})},
      );
      assert.equal(extendRes.status, 200);
      assert.equal((extendRes.json.campaign as {status: string}).status, 'extended');

      const endRes = await apiFetch(
        url,
        adminJar,
        `/api/v1/staff/partners/${partnerServer.id}/campaigns/${campaign.id}/end`,
        {method: 'POST'},
      );
      assert.equal(endRes.status, 200);
      assert.equal((endRes.json.campaign as {status: string}).status, 'ended');

      const badgesAfterEndRes = await fetch(`${url}/api/v1/client/badges`, {
        headers: {Authorization: `Bearer ${launcherToken}`},
      });
      const badgesAfterEnd = (await badgesAfterEndRes.json()) as {
        playerBadges: Array<{id: string}>;
      };
      assert.equal(
        badgesAfterEnd.playerBadges.some((b) => b.id === 'camp_winter_26'),
        false,
        'Non-retained campaign badge must be revoked when campaign ends',
      );
      assert.equal(
        badgesAfterEnd.playerBadges.some((b) => b.id === 'partner_skyblock'),
        true,
        'Permanent partner first-join badge must remain owned',
      );

      // Revoke integration key -> returns 403
      const revKeyRes = await apiFetch(
        url,
        adminJar,
        `/api/v1/staff/partners/${partnerServer.id}/integrations/${integration.id}/revoke`,
        {method: 'POST'},
      );
      assert.equal(revKeyRes.status, 200);

      const revokedPayload = JSON.stringify({eventId: 'evt_after_revoke', eventType: 'heartbeat'});
      const afterRevoke = await fetch(`${url}/api/v1/partner/events`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Maple-Partner-Key': integration.keyId,
          'X-Maple-Timestamp': tsNow,
          'X-Maple-Signature': signPartnerRequest(secret2, tsNow, revokedPayload),
        },
        body: revokedPayload,
      });
      assert.equal(afterRevoke.status, 403);
    });

    // Silence unused warning if grantEntitlement import wasn't directly invoked (keep clean)
    assert.equal(typeof grantEntitlement, 'function');
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    await db.close();
  }
});
