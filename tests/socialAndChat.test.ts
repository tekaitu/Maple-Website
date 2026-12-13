import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type {AddressInfo} from 'node:net';
import test from 'node:test';
import {createMapleApp} from '../server.ts';
import type {ServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {runMigrations} from '../server/db/migrations.ts';
import {grantEntitlement} from '../server/services/entitlementsRepo.ts';
import {
  canSendDirectMessage,
  canViewPresence,
  canonicalUuidPair,
  computeEffectivePresence,
  createSortableMessageId,
  decodeDmCursor,
  encodeDmCursor,
  MAX_DM_BODY_LENGTH,
  normalizeSocialUuid,
  sanitizeChatMessageBody,
  sanitizePresenceServerAddress,
  validateClientNonce,
} from '../server/services/socialUtils.ts';
import {encodePixelArtPngDataUri} from '../shared/bbmodel.ts';

function buildSocialTestConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  return {
    port: 0,
    nodeEnv: 'test',
    isProduction: false,
    appUrl: 'https://mapleclient.net',
    sessionSecret: 'maple-social-chat-session-secret-0123456789abcdef0123456789abcdef',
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
      emails: ['socialadmin@mapleclient.net'],
      adminPasscode: 'social-staff-secret-01',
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

async function apiFetch(baseUrl: string, jar: CookieJar | null, routePath: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (jar) {
    const cookieHeader = jar.header();
    if (cookieHeader) headers.set('Cookie', cookieHeader);
    headers.set('X-Requested-With', 'maple-web');
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${baseUrl}${routePath}`, {...init, headers, redirect: 'manual'});
  jar?.capture(res);
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // non-json response
  }
  return {status: res.status, ok: res.ok, json, text, headers: res.headers};
}

function createMockMinecraftFetch(
  identities: Record<string, {uuid: string; name: string}>,
): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const authHeader = new Headers(init?.headers).get('Authorization') ?? '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    const match = identities[token];
    if (!match) {
      return new Response(JSON.stringify({error: 'Unauthorized'}), {status: 401});
    }
    if (url.includes('/entitlements/mcstore')) {
      return new Response(
        JSON.stringify({items: [{name: 'product_minecraft'}, {name: 'game_minecraft'}]}),
        {status: 200, headers: {'Content-Type': 'application/json'}},
      );
    }
    if (url.includes('/minecraft/profile')) {
      return new Response(
        JSON.stringify({
          id: match.uuid,
          name: match.name,
          skins: [{state: 'ACTIVE', url: `https://textures.minecraft.net/skin/${match.uuid}`, variant: 'CLASSIC'}],
        }),
        {status: 200, headers: {'Content-Type': 'application/json'}},
      );
    }
    return new Response(JSON.stringify({error: 'Not found'}), {status: 404});
  }) as typeof fetch;
}

function createSampleBbmodel(name: string) {
  const tex = encodePixelArtPngDataUri(8, 8, () => [226, 83, 3, 255]);
  return {
    meta: {format_version: '4.10', model_format: 'free'},
    name,
    resolution: {width: 8, height: 8},
    textures: [{id: '0', name: `${name.toLowerCase().replace(/\s+/g, '_')}.png`, source: tex}],
    elements: [
      {
        uuid: 'cube_1',
        name: 'part_1',
        type: 'cube',
        from: [-2, 0, -2],
        to: [2, 4, 2],
        faces: {
          north: {uv: [0, 0, 8, 8], texture: 0},
          east: {uv: [0, 0, 8, 8], texture: 0},
          south: {uv: [0, 0, 8, 8], texture: 0},
          west: {uv: [0, 0, 8, 8], texture: 0},
          up: {uv: [0, 0, 8, 8], texture: 0},
          down: {uv: [0, 0, 8, 8], texture: 0},
        },
      },
    ],
  };
}

async function createAuthedStaffJar(baseUrl: string, _cfg: ServerConfig, email = 'socialadmin@mapleclient.net') {
  const jar = new CookieJar();
  const reg = await apiFetch(baseUrl, jar, '/api/v1/auth/register', {
    method: 'POST',
    body: JSON.stringify({handle: 'SocialAdmin', email, password: 'AdminPassword!99'}),
  });
  assert.equal(reg.status, 201, `staff register failed: ${reg.text}`);
  return jar;
}

async function exchangeClientPlayer(
  baseUrl: string,
  mcToken: string,
): Promise<{accessToken: string; modToken: string; minecraftUuid: string}> {
  const ex = await apiFetch(baseUrl, null, '/api/v1/client/auth/exchange', {
    method: 'POST',
    body: JSON.stringify({minecraftAccessToken: mcToken, deviceLabel: 'Social Test Launcher'}),
  });
  assert.equal(ex.status, 200, `exchange failed: ${ex.text}`);
  const accessToken = String(ex.json.accessToken);
  const snapshot = ex.json.snapshot as {minecraftUuid: string};

  const modRes = await apiFetch(baseUrl, null, '/api/v1/client/auth/mod-token', {
    method: 'POST',
    headers: {Authorization: `Bearer ${accessToken}`},
    body: JSON.stringify({deviceLabel: 'Social Test Mod'}),
  });
  assert.equal(modRes.status, 200);
  return {
    accessToken,
    modToken: String(modRes.json.accessToken),
    minecraftUuid: snapshot.minecraftUuid,
  };
}

test('1. socialUtils pure helpers enforce canonical ordering, sanitization, cursors, presence TTL & privacy matrix', () => {
  assert.equal(
    normalizeSocialUuid('AAAA1111-2222-3333-4444-555566667777'),
    'aaaa1111222233334444555566667777',
  );
  assert.equal(normalizeSocialUuid('not-a-uuid'), null);

  assert.deepEqual(
    canonicalUuidPair('bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'),
    ['aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'],
  );

  const id1 = createSortableMessageId(1700000000000);
  const id2 = createSortableMessageId(1700000000000);
  assert.ok(id1 < id2, 'Sortable message IDs within the same millisecond must increment monotonically');

  const cursor = encodeDmCursor({createdAtIso: '2026-12-13T12:00:00.000Z', id: id1});
  assert.deepEqual(decodeDmCursor(cursor), {
    createdAtIso: '2026-12-13T12:00:00.000Z',
    id: id1,
  });
  assert.equal(decodeDmCursor('!!!invalid!!!'), null);

  assert.equal(sanitizeChatMessageBody('   ').ok, false);
  assert.equal(sanitizeChatMessageBody('hello\x00world').ok, false);
  assert.equal(sanitizeChatMessageBody('a'.repeat(MAX_DM_BODY_LENGTH + 1)).ok, false);
  const cleaned = sanitizeChatMessageBody('  hello\x07\r\n\tworld  ');
  assert.equal(cleaned.ok, true);
  if (cleaned.ok) {
    assert.equal(cleaned.body, 'hello\n world');
  }

  assert.equal(validateClientNonce('nonce_123-abc:xyz.1').ok, true);
  assert.equal(validateClientNonce('bad space!').ok, false);

  assert.equal(sanitizePresenceServerAddress('play.mapleclient.net:25565').ok, true);
  assert.equal(sanitizePresenceServerAddress('https://evil.example/path').ok, false);
  assert.equal(sanitizePresenceServerAddress('mc.example.com:99999').ok, false);

  const nowMs = Date.parse('2026-12-13T12:05:00.000Z');
  assert.deepEqual(
    computeEffectivePresence({
      status: 'online',
      expiresAtIso: '2026-12-13T12:04:59.000Z',
      serverAddress: 'play.mapleclient.net',
      nowMs,
    }),
    {effectiveStatus: 'offline', active: false, serverAddress: null},
  );
  assert.deepEqual(
    computeEffectivePresence({
      status: 'away',
      expiresAtIso: '2026-12-13T12:06:00.000Z',
      serverAddress: 'play.mapleclient.net',
      nowMs,
    }),
    {effectiveStatus: 'away', active: true, serverAddress: 'play.mapleclient.net'},
  );

  assert.equal(canViewPresence({policy: 'everyone', isSelf: false, isFriend: false, isBlocked: true}), false);
  assert.equal(canViewPresence({policy: 'friends', isSelf: false, isFriend: false, isBlocked: false}), false);
  assert.equal(canViewPresence({policy: 'friends', isSelf: false, isFriend: true, isBlocked: false}), true);
  assert.equal(canViewPresence({policy: 'nobody', isSelf: true, isFriend: false, isBlocked: false}), true);

  assert.equal(canSendDirectMessage({dmPolicy: 'everyone', isFriend: false, isBlocked: true}).ok, false);
  assert.equal(canSendDirectMessage({dmPolicy: 'friends', isFriend: false, isBlocked: false}).ok, false);
  assert.equal(canSendDirectMessage({dmPolicy: 'friends', isFriend: true, isBlocked: false}).ok, true);
});

test('2. Phase 1 compatibility fixes: rank/role normalization, badge equip/fetch, partner catalog, mod bootstrap ETag/features & published CORS', async () => {
  const cfg = buildSocialTestConfig();
  const db = createDatabase(cfg);
  await runMigrations(db);

  const aliceUuid = '11111111111111111111111111111111';
  const mcFetch = createMockMinecraftFetch({
    mc_alice: {uuid: aliceUuid, name: 'MapleAlice'},
  });

  const {app} = await createMapleApp({config: cfg, db, skipFrontend: true, minecraftFetch: mcFetch});
  const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

  try {
    const staffJar = await createAuthedStaffJar(url, cfg);
    const alice = await exchangeClientPlayer(url, 'mc_alice');

    // Create a published Partner Server, custom published Badge, and published + draft Cosmetics
    const partnerRes = await apiFetch(url, staffJar, '/api/v1/staff/partners', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Maple Realms',
        slug: 'maple-realms',
        minecraftAddress: 'play.maplerealms.net',
        description: 'Official SMP partner',
        category: 'smp',
        discordInvite: 'https://discord.gg/maplerealms',
        websiteUrl: 'https://maplerealms.net',
        status: 'published',
        isFeatured: true,
      }),
    });
    assert.equal(partnerRes.status, 201);
    const partnerId = String((partnerRes.json.server as {id: string}).id);

    const badgeDataUri = encodePixelArtPngDataUri(8, 8, () => [255, 160, 0, 255]);
    const badgeCreate = await apiFetch(url, staffJar, '/api/v1/staff/badges/catalog', {
      method: 'POST',
      body: JSON.stringify({
        id: 'realms_champ_26',
        name: 'Realms Champ',
        category: 'partner',
        colorHex: '#F97316',
        colorToken: 'orange',
        description: 'Partner badge for Maple Realms',
        availabilityCondition: 'Play 30 minutes on Maple Realms',
        associationType: 'partner_server',
        associatedPartnerId: partnerId,
        imageDataUri: badgeDataUri,
        priority: 85,
      }),
    });
    assert.equal(badgeCreate.status, 201);
    const badgePub = await apiFetch(url, staffJar, '/api/v1/staff/badges/realms_champ_26/publish', {
      method: 'POST',
      body: JSON.stringify({publish: true}),
    });
    assert.equal(badgePub.status, 200);

    const cosPubRes = await apiFetch(url, staffJar, '/api/v1/staff/cosmetics', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Sunset Wings',
        category: 'wings',
        description: 'Published wings',
        priceShards: 400,
        isPublished: true,
        bbmodel: createSampleBbmodel('Sunset Wings'),
        previewImageData: badgeDataUri,
      }),
    });
    assert.equal(cosPubRes.status, 201);
    const sunsetId = String((cosPubRes.json.cosmetic as {id: string}).id);

    const cosDraftRes = await apiFetch(url, staffJar, '/api/v1/staff/cosmetics', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Secret Draft Cape',
        category: 'cloaks',
        description: 'Unpublished draft',
        priceShards: 100,
        isPublished: false,
        bbmodel: createSampleBbmodel('Secret Draft Cape'),
      }),
    });
    assert.equal(cosDraftRes.status, 201);
    const draftId = String((cosDraftRes.json.cosmetic as {id: string}).id);

    // Assign Primary Role 'development' AND grant Maple+ — verify +Maple never overrides rank/role!
    const roleAssign = await apiFetch(url, staffJar, `/api/v1/staff/roles/players/${aliceUuid}/primary`, {
      method: 'PUT',
      body: JSON.stringify({roleId: 'development', reason: 'Core dev'}),
    });
    assert.equal(roleAssign.status, 200);

    await grantEntitlement(db, {
      minecraftUuid: aliceUuid,
      entitlementType: 'maple_plus',
      itemKey: 'maple_plus',
      planId: '3m',
      expiresAtIso: new Date(Date.now() + 90 * 86400_000).toISOString(),
      source: 'tebex',
      grantedByUserId: 'staff_1',
    });
    await apiFetch(url, staffJar, '/api/v1/staff/badges/grant', {
      method: 'POST',
      body: JSON.stringify({
        minecraftUuid: aliceUuid,
        badgeId: 'realms_champ_26',
        reason: 'Earned partner badge',
      }),
    });

    // Enable a feature flag and inspect /client/mod/bootstrap
    const featRes = await apiFetch(url, staffJar, '/api/v1/staff/features', {
      method: 'POST',
      body: JSON.stringify({
        key: 'mod_friends_panel',
        label: 'Mod Friends Panel',
        description: 'Enable in-game friends panel',
        kind: 'feature',
        isBeta: true,
        isEnabled: true,
      }),
    });
    assert.equal(featRes.status, 201);

    // 2a. Badge GET/PATCH /api/v1/client/badges/equipped + aliases
    const eqGetBefore = await apiFetch(url, null, '/api/v1/client/badges/equipped', {
      headers: {Authorization: `Bearer ${alice.modToken}`},
    });
    assert.equal(eqGetBefore.status, 200);
    assert.equal(eqGetBefore.json.equippedBadgeId, null);

    // Mod token cannot equip badge (403 INSUFFICIENT_SCOPE)
    const eqPatchMod = await apiFetch(url, null, '/api/v1/client/badges/equipped', {
      method: 'PATCH',
      headers: {Authorization: `Bearer ${alice.modToken}`},
      body: JSON.stringify({badgeId: 'realms_champ_26'}),
    });
    assert.equal(eqPatchMod.status, 403);

    // Launcher token CAN equip badge
    const eqPatchLa = await apiFetch(url, null, '/api/v1/client/badges/equipped', {
      method: 'PATCH',
      headers: {Authorization: `Bearer ${alice.accessToken}`},
      body: JSON.stringify({badgeId: 'realms_champ_26'}),
    });
    assert.equal(eqPatchLa.status, 200);
    assert.equal(eqPatchLa.json.equippedBadgeId, 'realms_champ_26');
    const equippedBadgeObj = eqPatchLa.json.equippedBadge as {
      iconUrl?: string;
      previewUrl?: string;
      partnerId?: string;
    };
    assert.ok(equippedBadgeObj.iconUrl?.startsWith('https://mapleclient.net/api/v1/client/badges/realms_champ_26/image'));
    assert.equal(equippedBadgeObj.previewUrl, equippedBadgeObj.iconUrl);
    assert.equal(equippedBadgeObj.partnerId, partnerId);
    assert.ok(eqPatchLa.json.snapshot && eqPatchLa.json.account);

    // 2b. Check identity/launcher/mod bootstrap/mod lookup normalization & ETag
    const modBoot1 = await apiFetch(url, null, '/api/v1/client/mod/bootstrap', {
      headers: {Authorization: `Bearer ${alice.modToken}`},
    });
    assert.equal(modBoot1.status, 200);
    assert.equal(modBoot1.json.rank, 'development');
    assert.equal(modBoot1.json.role, 'development');
    assert.equal((modBoot1.json.mapleIcon as {roleId: string}).roleId, 'development');
    assert.equal(modBoot1.json.maplePlusActive, true);
    assert.equal(modBoot1.json.equippedBadgeId, 'realms_champ_26');
    assert.ok(Array.isArray(modBoot1.json.approvedCdnHosts));
    assert.equal((modBoot1.json.features as Record<string, boolean>).mod_friends_panel, true);
    const bootEtag = modBoot1.headers.get('etag');
    assert.ok(bootEtag);
    const modBoot304 = await apiFetch(url, null, '/api/v1/client/mod/bootstrap', {
      headers: {Authorization: `Bearer ${alice.modToken}`, 'If-None-Match': bootEtag},
    });
    assert.equal(modBoot304.status, 304);

    // Batch lookup must expose rank & role = 'development' and equippedBadge with iconUrl
    const lookupRes = await apiFetch(url, null, '/api/v1/client/mod/players/lookup', {
      method: 'POST',
      headers: {Authorization: `Bearer ${alice.modToken}`},
      body: JSON.stringify({uuids: [aliceUuid]}),
    });
    assert.equal(lookupRes.status, 200);
    const aliceLookup = (lookupRes.json.players as Record<string, Record<string, unknown>>)[aliceUuid];
    assert.equal(aliceLookup.rank, 'development');
    assert.equal(aliceLookup.role, 'development');
    assert.equal(aliceLookup.equippedBadgeId, 'realms_champ_26');

    // Clear active badge via PATCH { badgeId: null }
    const eqClear = await apiFetch(url, null, '/api/v1/client/badges/equipped', {
      method: 'PATCH',
      headers: {Authorization: `Bearer ${alice.accessToken}`},
      body: JSON.stringify({badgeId: null}),
    });
    assert.equal(eqClear.status, 200);
    assert.equal(eqClear.json.equippedBadgeId, null);

    // 2c. Cosmetics catalog authed ETag + previewUrl + owned/equipped + narrow CORS
    const cosAuthed1 = await apiFetch(url, null, '/api/v1/client/cosmetics', {
      headers: {Authorization: `Bearer ${alice.accessToken}`},
    });
    assert.equal(cosAuthed1.status, 200);
    const cosEtag = cosAuthed1.headers.get('etag');
    assert.ok(cosEtag);
    assert.equal(cosAuthed1.headers.get('vary'), 'Authorization');
    const catalogArr = cosAuthed1.json.catalog as Array<Record<string, unknown>>;
    const sunsetItem = catalogArr.find((c) => c.id === sunsetId);
    assert.ok(sunsetItem);
    assert.equal(sunsetItem.owned, false);
    assert.equal(sunsetItem.equipped, false);
    assert.ok(
      String(sunsetItem.previewUrl).startsWith(
        `https://mapleclient.net/api/v1/client/cosmetics/${sunsetId}/preview`,
      ),
    );

    const cosAuthed304 = await apiFetch(url, null, '/api/v1/client/cosmetics', {
      headers: {Authorization: `Bearer ${alice.accessToken}`, 'If-None-Match': cosEtag},
    });
    assert.equal(cosAuthed304.status, 304);

    // Narrow public read-only CORS only on published assets, NOT unpublished drafts
    const pubModelRes = await fetch(`${url}/api/v1/client/cosmetics/${sunsetId}/model`);
    assert.equal(pubModelRes.status, 200);
    assert.equal(pubModelRes.headers.get('access-control-allow-origin'), '*');
    const draftModelRes = await fetch(`${url}/api/v1/client/cosmetics/${draftId}/model`);
    assert.equal(draftModelRes.status, 401);
    assert.equal(draftModelRes.headers.get('access-control-allow-origin'), null);

    // 2d. Partner server catalog GET /api/v1/client/servers/partners (optional auth + ETag + aliases)
    const partnerPub1 = await apiFetch(url, null, '/api/v1/client/servers/partners');
    assert.equal(partnerPub1.status, 200);
    assert.equal(partnerPub1.json.authenticated, false);
    const servers = partnerPub1.json.servers as Array<Record<string, unknown>>;
    assert.equal(servers.length, 1);
    assert.equal(servers[0].address, 'play.maplerealms.net');
    assert.equal(servers[0].featured, true);
    assert.equal(servers[0].discordUrl, 'https://discord.gg/maplerealms');
    assert.deepEqual(servers[0].tags, ['smp']);
    const pEtag = partnerPub1.headers.get('etag');
    assert.ok(pEtag);
    const partner304 = await apiFetch(url, null, '/api/v1/client/servers/partners', {
      headers: {'If-None-Match': pEtag},
    });
    assert.equal(partner304.status, 304);

    // 2e. Launcher config includes 1.21.11
    const cfgRes = await apiFetch(url, null, '/api/v1/client/launcher/config');
    assert.equal(cfgRes.status, 200);
    assert.ok((cfgRes.json.supportedMinecraftVersions as string[]).includes('1.21.11'));
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    await db.close();
  }
});

test('3. Phase 2 Friends, Presence, 1-to-1 DMs, Delta Events, Privacy, Blocks, Unified Auth & Abuse Reporting', async () => {
  const cfg = buildSocialTestConfig();
  const db = createDatabase(cfg);
  await runMigrations(db);

  const aliceUuid = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  const bobUuid = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
  const carolUuid = 'cccccccccccccccccccccccccccccccc';

  const mcFetch = createMockMinecraftFetch({
    mc_alice: {uuid: aliceUuid, name: 'Alice_MC'},
    mc_bob: {uuid: bobUuid, name: 'Bob_Builder'},
    mc_carol: {uuid: carolUuid, name: 'CarolX'},
  });

  const {app} = await createMapleApp({
    config: cfg,
    db,
    skipFrontend: true,
    minecraftFetch: mcFetch,
    oauthOverrides: {
      authenticateMicrosoft: async (_cfg, {code}) => {
        if (code !== 'ms_alice_web') {
          return {
            microsoftSubject: '',
            microsoftLabel: '',
            minecraft: {ok: false, reason: 'Bad code'},
          };
        }
        return {
          microsoftSubject: 'ms-acct-alice-001',
          microsoftLabel: 'AliceWeb',
          minecraft: {
            ok: true,
            profile: {
              minecraftUuid: aliceUuid,
              username: 'Alice_MC',
              skinUrl: `https://mc-heads.net/avatar/${aliceUuid}/96`,
              skinVariant: 'classic',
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
    const staffJar = await createAuthedStaffJar(url, cfg);
    const alice = await exchangeClientPlayer(url, 'mc_alice');
    const bob = await exchangeClientPlayer(url, 'mc_bob');
    const carol = await exchangeClientPlayer(url, 'mc_carol');

    // Website session WITHOUT linked MC UUID is rejected with 403 MINECRAFT_VERIFICATION_REQUIRED
    const unverifiedWebJar = new CookieJar();
    const unverifiedReg = await apiFetch(url, unverifiedWebJar, '/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        handle: 'NoMcPlayer',
        email: 'nomc@mapleclient.net',
        password: 'Password!123',
      }),
    });
    assert.equal(unverifiedReg.status, 201, `unverified register failed: ${unverifiedReg.text}`);
    const unverifiedSocial = await apiFetch(url, unverifiedWebJar, '/api/v1/client/social/friends');
    assert.equal(unverifiedSocial.status, 403);
    assert.equal(unverifiedSocial.json.code, 'MINECRAFT_VERIFICATION_REQUIRED');

    // Website session WITH linked verified MC UUID succeeds AND enforces CSRF on mutations
    const verifiedWebJar = new CookieJar();
    const verifiedReg = await apiFetch(url, verifiedWebJar, '/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        handle: 'AliceWeb',
        email: 'aliceweb@mapleclient.net',
        password: 'Password!123',
      }),
    });
    assert.equal(verifiedReg.status, 201);
    const msStart = await apiFetch(url, verifiedWebJar, '/api/v1/oauth/microsoft/start', {
      method: 'POST',
      body: JSON.stringify({mode: 'link'}),
    });
    assert.equal(msStart.status, 200);
    const msState = new URL(String(msStart.json.authorizationUrl)).searchParams.get('state')!;
    const msCb = await apiFetch(
      url,
      verifiedWebJar,
      `/api/auth/microsoft/callback?code=ms_alice_web&state=${encodeURIComponent(msState)}`,
    );
    assert.equal(msCb.status, 200);
    const webSocialRead = await apiFetch(url, verifiedWebJar, '/api/v1/client/social/friends');
    assert.equal(webSocialRead.status, 200);
    const noCsrfRaw = await fetch(`${url}/api/v1/client/social/privacy`, {
      method: 'PATCH',
      headers: {
        Cookie: verifiedWebJar.header(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({presencePolicy: 'friends'}),
    });
    assert.equal(noCsrfRaw.status, 403);
    const withCsrf = await apiFetch(url, verifiedWebJar, '/api/v1/client/social/privacy', {
      method: 'PATCH',
      body: JSON.stringify({presencePolicy: 'friends'}),
    });
    assert.equal(withCsrf.status, 200);

    // Search verified players: escaping '_' prevents AliceX matching 'Alice_MC', self excluded
    const searchMiss = await apiFetch(
      url,
      null,
      '/api/v1/client/social/players/search?q=AliceX',
      {headers: {Authorization: `Bearer ${bob.accessToken}`}},
    );
    assert.equal(searchMiss.status, 200);
    assert.equal((searchMiss.json.players as unknown[]).length, 0);

    const searchHit = await apiFetch(
      url,
      null,
      '/api/v1/client/social/players/search?q=Alice_M',
      {headers: {Authorization: `Bearer ${bob.modToken}`}}, // Mod token works too!
    );
    assert.equal(searchHit.status, 200);
    const hits = searchHit.json.players as Array<Record<string, unknown>>;
    assert.equal(hits.length, 1);
    assert.equal(hits[0].minecraftUuid, aliceUuid);
    assert.equal('email' in hits[0], false);
    assert.equal('accountId' in hits[0], false);

    // Friends & privacy: Alice sets friendRequestsPolicy = 'friends_of_friends'
    const privPatch = await apiFetch(url, null, '/api/v1/client/social/privacy', {
      method: 'PATCH',
      headers: {Authorization: `Bearer ${alice.accessToken}`},
      body: JSON.stringify({friendRequestsPolicy: 'friends_of_friends', dmPolicy: 'friends'}),
    });
    assert.equal(privPatch.status, 200);

    // Carol (no mutual friends with Alice) is blocked by friends_of_friends policy
    const carolReqBlocked = await apiFetch(url, null, '/api/v1/client/social/friends/requests', {
      method: 'POST',
      headers: {Authorization: `Bearer ${carol.accessToken}`},
      body: JSON.stringify({targetUuid: aliceUuid}),
    });
    assert.equal(carolReqBlocked.status, 403);
    assert.equal(carolReqBlocked.json.code, 'FRIEND_REQUESTS_RESTRICTED');

    // Mutual friend request auto-accept: Alice sends to Bob (everyone policy), then Bob sends to Alice -> accepted_mutual!
    const aliceToBob = await apiFetch(url, null, '/api/v1/client/social/friends/requests', {
      method: 'POST',
      headers: {Authorization: `Bearer ${alice.accessToken}`},
      body: JSON.stringify({targetUsername: 'Bob_Builder'}),
    });
    assert.equal(aliceToBob.status, 201);
    assert.equal(aliceToBob.json.action, 'request_sent');

    // Duplicate outgoing rejected (409) & self rejected (400)
    const dupReq = await apiFetch(url, null, '/api/v1/client/social/friends/requests', {
      method: 'POST',
      headers: {Authorization: `Bearer ${alice.accessToken}`},
      body: JSON.stringify({targetUuid: bobUuid}),
    });
    assert.equal(dupReq.status, 409);

    const selfReq = await apiFetch(url, null, '/api/v1/client/social/friends/requests', {
      method: 'POST',
      headers: {Authorization: `Bearer ${alice.accessToken}`},
      body: JSON.stringify({targetUuid: aliceUuid}),
    });
    assert.equal(selfReq.status, 400);

    const bobToAlice = await apiFetch(url, null, '/api/v1/client/social/friends/requests', {
      method: 'POST',
      headers: {Authorization: `Bearer ${bob.modToken}`},
      body: JSON.stringify({targetUuid: aliceUuid}),
    });
    assert.equal(bobToAlice.status, 200);
    assert.equal(bobToAlice.json.action, 'accepted_mutual');

    // Now Bob becomes friends with Carol too -> Carol now shares mutual friend Bob with Alice!
    const bobToCarol = await apiFetch(url, null, '/api/v1/client/social/friends/requests', {
      method: 'POST',
      headers: {Authorization: `Bearer ${bob.accessToken}`},
      body: JSON.stringify({targetUuid: carolUuid}),
    });
    assert.equal(bobToCarol.status, 201);
    const reqIdBobCarol = (bobToCarol.json.request as {id: string}).id;
    const carolAccepts = await apiFetch(
      url,
      null,
      `/api/v1/client/social/friends/requests/${reqIdBobCarol}/accept`,
      {method: 'POST', headers: {Authorization: `Bearer ${carol.accessToken}`}},
    );
    assert.equal(carolAccepts.status, 200);

    // Carol can now send friend request to Alice via mutual friend Bob
    const carolToAliceNow = await apiFetch(url, null, '/api/v1/client/social/friends/requests', {
      method: 'POST',
      headers: {Authorization: `Bearer ${carol.accessToken}`},
      body: JSON.stringify({targetUuid: aliceUuid}),
    });
    assert.equal(carolToAliceNow.status, 201);
    const reqIdCarolAlice = (carolToAliceNow.json.request as {id: string}).id;

    // Presence heartbeat + privacy gating + TTL expiry
    const aliceHb = await apiFetch(url, null, '/api/v1/client/social/presence/heartbeat', {
      method: 'POST',
      headers: {Authorization: `Bearer ${alice.modToken}`},
      body: JSON.stringify({status: 'online', clientSurface: 'mod', serverAddress: 'play.mapleclient.net:25565'}),
    });
    assert.equal(aliceHb.status, 200);

    // Bob (friend) sees Alice online on server; Carol (not friend yet) sees Alice hidden/offline
    const presBob = await apiFetch(
      url,
      null,
      `/api/v1/client/social/presence?uuids=${aliceUuid}`,
      {headers: {Authorization: `Bearer ${bob.accessToken}`}},
    );
    assert.equal(presBob.status, 200);
    const bobViewAlice = (presBob.json.presences as Record<string, Record<string, unknown>>)[aliceUuid];
    assert.equal(bobViewAlice.status, 'online');
    assert.equal(bobViewAlice.serverAddress, 'play.mapleclient.net:25565');
    assert.equal(bobViewAlice.hidden, false);

    const presCarol = await apiFetch(
      url,
      null,
      `/api/v1/client/social/presence?uuids=${aliceUuid}`,
      {headers: {Authorization: `Bearer ${carol.accessToken}`}},
    );
    const carolViewAlice = (presCarol.json.presences as Record<string, Record<string, unknown>>)[aliceUuid];
    assert.equal(carolViewAlice.status, 'offline');
    assert.equal(carolViewAlice.hidden, true);
    assert.equal(carolViewAlice.serverAddress, null);

    // Force presence row expired in DB -> Bob sees Alice offline
    await db.execute(
      `UPDATE maple_player_presence SET expires_at = '2020-01-01T00:00:00.000Z' WHERE minecraft_uuid = $1`,
      [aliceUuid],
    );
    const presBobExpired = await apiFetch(
      url,
      null,
      `/api/v1/client/social/presence?uuids=${aliceUuid}`,
      {headers: {Authorization: `Bearer ${bob.accessToken}`}},
    );
    assert.equal(
      (presBobExpired.json.presences as Record<string, Record<string, unknown>>)[aliceUuid].status,
      'offline',
    );

    // 1-to-1 DMs: Carol (not friends with Alice) is blocked by Alice's dmPolicy='friends'
    const carolOpenBlocked = await apiFetch(url, null, '/api/v1/client/social/conversations', {
      method: 'POST',
      headers: {Authorization: `Bearer ${carol.accessToken}`},
      body: JSON.stringify({peerUuid: aliceUuid}),
    });
    assert.equal(carolOpenBlocked.status, 403);
    assert.equal(carolOpenBlocked.json.code, 'FRIENDS_ONLY_DM');

    // Bob opens canonical 1-to-1 DM conversation with Alice
    const openConv = await apiFetch(url, null, '/api/v1/client/social/conversations', {
      method: 'POST',
      headers: {Authorization: `Bearer ${bob.accessToken}`},
      body: JSON.stringify({peerUuid: aliceUuid}),
    });
    assert.equal(openConv.status, 201);
    const convId = (openConv.json.conversation as {id: string}).id;

    // Opening again from Alice's side returns the exact same conversation id (200)
    const openConvAlice = await apiFetch(url, null, '/api/v1/client/social/conversations', {
      method: 'POST',
      headers: {Authorization: `Bearer ${alice.accessToken}`},
      body: JSON.stringify({peerUuid: bobUuid}),
    });
    assert.equal(openConvAlice.status, 200);
    assert.equal((openConvAlice.json.conversation as {id: string}).id, convId);

    const pollBefore = new Date(Date.now() - 5000).toISOString();

    // Send messages + clientNonce idempotency
    const send1 = await apiFetch(url, null, `/api/v1/client/social/conversations/${convId}/messages`, {
      method: 'POST',
      headers: {Authorization: `Bearer ${bob.accessToken}`},
      body: JSON.stringify({body: '  Hey Alice, wanna queue duos?  ', clientNonce: 'msg-nonce-1'}),
    });
    assert.equal(send1.status, 201);
    assert.equal(send1.json.deduplicated, false);
    const msg1 = send1.json.message as {id: string; body: string};
    assert.equal(msg1.body, 'Hey Alice, wanna queue duos?');

    const send1Retry = await apiFetch(url, null, `/api/v1/client/social/conversations/${convId}/messages`, {
      method: 'POST',
      headers: {Authorization: `Bearer ${bob.accessToken}`},
      body: JSON.stringify({body: '  Hey Alice, wanna queue duos?  ', clientNonce: 'msg-nonce-1'}),
    });
    assert.equal(send1Retry.status, 200);
    assert.equal(send1Retry.json.deduplicated, true);
    assert.equal((send1Retry.json.message as {id: string}).id, msg1.id);

    const send2 = await apiFetch(url, null, `/api/v1/client/social/conversations/${convId}/messages`, {
      method: 'POST',
      headers: {Authorization: `Bearer ${bob.modToken}`},
      body: JSON.stringify({body: 'Message two from Mod!'}),
    });
    assert.equal(send2.status, 201);

    // Carol (outsider) cannot read or post to Alice<->Bob DM
    const carolReadDm = await apiFetch(
      url,
      null,
      `/api/v1/client/social/conversations/${convId}/messages`,
      {headers: {Authorization: `Bearer ${carol.accessToken}`}},
    );
    assert.equal(carolReadDm.status, 403);

    // Alice lists conversations -> unreadCount is 2, then marks read -> unreadCount becomes 0
    const aliceConvs1 = await apiFetch(url, null, '/api/v1/client/social/conversations', {
      headers: {Authorization: `Bearer ${alice.accessToken}`},
    });
    assert.equal(aliceConvs1.status, 200);
    const aliceConvList1 = aliceConvs1.json.conversations as Array<{id: string; unreadCount: number}>;
    assert.equal(aliceConvList1.length, 1);
    assert.equal(aliceConvList1[0].unreadCount, 2);

    // Cursor pagination: limit=1 returns latest message + prevCursor -> fetch before returns older message
    const page1 = await apiFetch(
      url,
      null,
      `/api/v1/client/social/conversations/${convId}/messages?limit=1`,
      {headers: {Authorization: `Bearer ${alice.accessToken}`}},
    );
    assert.equal(page1.status, 200);
    assert.equal(page1.json.hasMore, true);
    assert.equal((page1.json.messages as Array<{body: string}>)[0].body, 'Message two from Mod!');
    const prevCursor = String(page1.json.prevCursor);
    const page2 = await apiFetch(
      url,
      null,
      `/api/v1/client/social/conversations/${convId}/messages?before=${encodeURIComponent(prevCursor)}&limit=10`,
      {headers: {Authorization: `Bearer ${alice.accessToken}`}},
    );
    assert.equal(page2.status, 200);
    assert.equal(page2.json.hasMore, false);
    assert.equal((page2.json.messages as Array<{id: string}>)[0].id, msg1.id);

    const markRead = await apiFetch(url, null, `/api/v1/client/social/conversations/${convId}/read`, {
      method: 'POST',
      headers: {Authorization: `Bearer ${alice.accessToken}`},
      body: JSON.stringify({}),
    });
    assert.equal(markRead.status, 200);
    assert.equal(markRead.json.unreadCount, 0);

    // Delta polling returns dm_message, friend_request, friendship_created
    const eventsRes = await apiFetch(
      url,
      null,
      `/api/v1/client/social/events?after=${encodeURIComponent(pollBefore)}`,
      {headers: {Authorization: `Bearer ${alice.modToken}`}},
    );
    assert.equal(eventsRes.status, 200);
    const eventTypes = new Set((eventsRes.json.events as Array<{type: string}>).map((e) => e.type));
    assert.ok(eventTypes.has('dm_message'));
    assert.ok(eventTypes.has('friend_request'));
    assert.ok(eventTypes.has('friendship_created'));

    // Abuse Reporting & Staff Moderation
    const reportRes = await apiFetch(url, null, '/api/v1/client/social/reports', {
      method: 'POST',
      headers: {Authorization: `Bearer ${alice.accessToken}`},
      body: JSON.stringify({
        reportedUuid: bobUuid,
        category: 'spam',
        reason: 'Repeated message spam test',
        conversationId: convId,
        messageId: msg1.id,
      }),
    });
    assert.equal(reportRes.status, 201);
    const reportObj = reportRes.json.report as {id: string; messageExcerpt: string; status: string};
    assert.equal(reportObj.messageExcerpt, 'Hey Alice, wanna queue duos?');
    assert.equal(reportObj.status, 'open');

    // Players cannot view staff social reports
    const playerStaffAttempt = await apiFetch(url, unverifiedWebJar, '/api/v1/staff/social/reports');
    assert.equal(playerStaffAttempt.status, 403);

    const staffListReports = await apiFetch(url, staffJar, '/api/v1/staff/social/reports?status=open');
    assert.equal(staffListReports.status, 200);
    assert.equal((staffListReports.json.reports as unknown[]).length, 1);

    const staffReview = await apiFetch(url, staffJar, `/api/v1/staff/social/reports/${reportObj.id}`, {
      method: 'PATCH',
      body: JSON.stringify({status: 'resolved', reviewNote: 'Warned player cleanly.'}),
    });
    assert.equal(staffReview.status, 200);
    assert.equal((staffReview.json.report as {status: string}).status, 'resolved');

    // Blocking clears friendship + pending requests & blocks future DMs
    const blockBob = await apiFetch(url, null, '/api/v1/client/social/blocks', {
      method: 'POST',
      headers: {Authorization: `Bearer ${alice.accessToken}`},
      body: JSON.stringify({targetUuid: bobUuid, reason: 'Muted'}),
    });
    assert.equal(blockBob.status, 201);

    const aliceFriendsAfterBlock = await apiFetch(url, null, '/api/v1/client/social/friends', {
      headers: {Authorization: `Bearer ${alice.accessToken}`},
    });
    assert.equal((aliceFriendsAfterBlock.json.friends as unknown[]).length, 0);

    const bobDmAfterBlock = await apiFetch(
      url,
      null,
      `/api/v1/client/social/conversations/${convId}/messages`,
      {
        method: 'POST',
        headers: {Authorization: `Bearer ${bob.accessToken}`},
        body: JSON.stringify({body: 'Blocked attempt'}),
      },
    );
    assert.equal(bobDmAfterBlock.status, 403);
    assert.equal(bobDmAfterBlock.json.code, 'USER_BLOCKED');

    // Also block Carol -> pending Carol->Alice friend request is automatically cancelled
    await apiFetch(url, null, '/api/v1/client/social/blocks', {
      method: 'POST',
      headers: {Authorization: `Bearer ${alice.accessToken}`},
      body: JSON.stringify({targetUuid: carolUuid}),
    });
    const reqRowAfterBlock = await db.queryOne<{status: string}>(
      `SELECT status FROM maple_friend_requests WHERE id = $1`,
      [reqIdCarolAlice],
    );
    assert.equal(reqRowAfterBlock?.status, 'cancelled');
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    await db.close();
  }
});
