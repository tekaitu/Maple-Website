import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type {AddressInfo} from 'node:net';
import test from 'node:test';
import {createMapleApp} from '../server.ts';
import type {ServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {runMigrations} from '../server/db/migrations.ts';
import {ensureMinecraftEntitlementRow} from '../server/services/accountRepo.ts';
import {
  computeBoxUvFaces,
  encodePixelArtPngDataUri,
  inspectBbmodelCompatibilityWarnings,
  parseAndValidateBbmodel,
} from '../shared/bbmodel.ts';

function createLocalTestCubeModel(name: string, rgba: [number, number, number, number]) {
  const tex = encodePixelArtPngDataUri(8, 8, () => rgba);
  return {
    meta: {format_version: '4.10', model_format: 'free'},
    name,
    resolution: {width: 8, height: 8},
    textures: [{id: '0', name: 'tex.png', source: tex}],
    elements: [
      {
        uuid: 'cube_1',
        name: 'main',
        type: 'cube',
        from: [-2, 0, -2],
        to: [2, 4, 2],
        origin: [0, 2, 0],
        faces: {
          north: {uv: [0, 0, 8, 8], texture: 0},
          south: {uv: [0, 0, 8, 8], texture: 0},
        },
      },
    ],
    outliner: ['cube_1'],
  };
}

function buildBbmodelTestConfig(): ServerConfig {
  return {
    port: 0,
    nodeEnv: 'test',
    isProduction: false,
    appUrl: 'http://127.0.0.1:3000',
    sessionSecret: 'bbmodel-test-session-secret-0123456789abcdef0123456789abcdef',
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
      from: 'Maple Support <support@mapleclient.net>',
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
      emails: ['cosmeticadmin@mapleclient.net'],
      adminPasscode: 'maple-staff-secret-01',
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
    support: {
      cronSecret: 'test-support-cron-secret-99999999',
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

async function apiFetch(
  baseUrl: string,
  jar: CookieJar | null,
  urlPath: string,
  init: RequestInit = {},
) {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'maple-web');
  if (jar) {
    const cookieHeader = jar.header();
    if (cookieHeader) headers.set('Cookie', cookieHeader);
  }
  if (init.body && typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(`${baseUrl}${urlPath}`, {
    ...init,
    headers,
    redirect: 'manual',
  });
  if (jar) jar.capture(res);
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    json = {};
  }
  return {status: res.status, json};
}

test('Pure .bbmodel parser validates models, outliner hierarchy & rejects unsafe textures', () => {
  const fixture = createLocalTestCubeModel('Crimson Scarf', [220, 38, 38, 255]);
  const res = parseAndValidateBbmodel(fixture);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.summary.cubeCount, 1);
    assert.equal(res.summary.textureCount, 1);
    assert.ok(res.model.textures[0].source?.startsWith('data:image/png;base64,'));
  }

  // Outliner + rotation preservation
  const customTex = encodePixelArtPngDataUri(8, 8, () => [226, 83, 3, 255]);
  const validComplex = parseAndValidateBbmodel(
    JSON.stringify({
      meta: {format_version: '4.10', model_format: 'free'},
      name: 'Maple Halo',
      resolution: {width: 8, height: 8},
      textures: [{id: '0', name: 'halo.png', source: customTex}],
      elements: [
        {
          uuid: 'halo_cube_1',
          name: 'ring',
          type: 'cube',
          from: [-2, 10, -2],
          to: [2, 12, 2],
          origin: [0, 11, 0],
          rotation: [15, 30, 0],
          inflate: 0.25,
          faces: {
            north: {uv: [0, 0, 8, 8], texture: 0, rotation: 90},
          },
        },
      ],
      outliner: [
        {
          name: 'HaloGroup',
          origin: [0, 11, 0],
          rotation: [0, 45, 0],
          children: ['halo_cube_1'],
        },
      ],
    }),
  );
  assert.equal(validComplex.ok, true);
  if (validComplex.ok) {
    assert.equal(validComplex.model.elements[0].inflate, 0.25);
    assert.equal(validComplex.model.elements[0].faces?.north?.rotation, 90);
    assert.equal(validComplex.model.outliner.length, 1);
  }

  // Reject SVG XSS data URI in textures
  const svgBlocked = parseAndValidateBbmodel({
    elements: [{from: [0, 0, 0], to: [1, 1, 1]}],
    textures: [{source: 'data:image/svg+xml;base64,PHN2Zz48c2NyaXB0PmFsZXJ0KDEpPC9zY3JpcHQ+PC9zdmc+'}],
  });
  assert.equal(svgBlocked.ok, false);

  // Reject missing elements
  const emptyElements = parseAndValidateBbmodel({elements: []});
  assert.equal(emptyElements.ok, false);

  // Reject bad coordinates
  const badCoords = parseAndValidateBbmodel({
    elements: [{from: ['bad', 0, 0], to: [1, 1, 1]}],
  });
  assert.equal(badCoords.ok, false);
});

test('Pure .bbmodel parser supports box_uv/uv_offset, mesh elements, hex colors, BOM, and texture:false', () => {
  const blueTex = encodePixelArtPngDataUri(16, 16, () => [37, 99, 235, 255]).replace(
    'data:image/png;base64,',
    'data:image/png;name=blue.png;base64,',
  );

  // 1. UTF-8 BOM + box_uv + mirror_uv + texture:false
  const boxUvJson = `\uFEFF${JSON.stringify({
    meta: {format_version: '4.10', model_format: 'modded_entity', box_uv: true},
    name: 'Cobalt Box Cap',
    resolution: {width: 64, height: 64},
    textures: [{id: '0', name: 'cobalt.png', source: blueTex}],
    elements: [
      {
        uuid: 'cap_base',
        name: 'cap_base',
        from: [0, 0, 0],
        to: [8, 4, 8],
        uv_offset: [0, 0],
        mirror_uv: false,
        color: '#2563eb',
        faces: {
          down: {texture: false},
        },
      },
    ],
  })}`;

  const parsedBox = parseAndValidateBbmodel(boxUvJson);
  assert.equal(parsedBox.ok, true);
  if (parsedBox.ok) {
    assert.equal(parsedBox.model.meta.box_uv, true);
    assert.deepEqual(parsedBox.model.elements[0].uv_offset, [0, 0]);
    assert.equal(parsedBox.model.elements[0].color, '#2563eb');
    assert.equal(parsedBox.model.elements[0].faces?.down?.texture, null);

    const computed = computeBoxUvFaces(parsedBox.model.elements[0]);
    assert.deepEqual(computed.north?.uv, [8, 8, 16, 12]);
    assert.deepEqual(computed.up?.uv, [8, 0, 16, 8]);
  }

  // 2. Mesh element model (0 cubes, 1 mesh)
  const meshRes = parseAndValidateBbmodel({
    meta: {format_version: '4.10', model_format: 'free'},
    name: 'Emerald Prism',
    resolution: {width: 16, height: 16},
    textures: [{id: '0', name: 'emerald.png', source: blueTex}],
    elements: [
      {
        uuid: 'prism_1',
        name: 'prism_1',
        type: 'mesh',
        origin: [0, 8, 0],
        color: '#10b981',
        vertices: {
          a: [-4, -4, 0],
          b: [4, -4, 0],
          c: [0, 6, 0],
        },
        faces: {
          front: {
            vertices: ['a', 'b', 'c'],
            uv: {a: [0, 16], b: [16, 16], c: [8, 0]},
            texture: 0,
          },
        },
      },
    ],
  });
  assert.equal(meshRes.ok, true);
  if (meshRes.ok) {
    assert.equal(meshRes.summary.cubeCount, 1);
    assert.equal(meshRes.model.elements[0].type, 'mesh');
    assert.ok(meshRes.model.elements[0].meshFaces?.front);
    assert.ok(meshRes.summary.dimensions.width > 0);
    assert.ok(meshRes.summary.dimensions.height > 0);
  }
});

test('Pure .bbmodel parser preserves bounded Blockbench keyframes for capable clients', () => {
  const animation = {
    name: 'idle',
    length: 1,
    loop: 'loop',
    animators: {
      group_1: {
        keyframes: [
          {channel: 'rotation', time: 0, data_points: [{x: 0, y: 0, z: 0}]},
          {channel: 'rotation', time: 1, data_points: [{x: 0, y: 12, z: 0}]},
        ],
      },
    },
  };
  const parsed = parseAndValidateBbmodel({
    ...createLocalTestCubeModel('Animated pet', [120, 190, 120, 255]),
    animations: [animation],
  });
  assert.equal(parsed.ok, true);
  if (parsed.ok) assert.deepEqual(parsed.model.animations, [animation]);

  const warnings = inspectBbmodelCompatibilityWarnings({animations: [animation]}, parsed.ok ? parsed.model : undefined);
  assert.equal(warnings[0]?.code, 'animations_partial');
  assert.match(warnings[0]?.message ?? '', /pet model keyframes/);

  const tooMany = parseAndValidateBbmodel({
    ...createLocalTestCubeModel('Too many keyframes', [120, 190, 120, 255]),
    animations: [{animators: {group_1: {keyframes: new Array(20_001).fill({channel: 'position'})}}}],
  });
  assert.equal(tooMany.ok, false);

  const malformedTime = parseAndValidateBbmodel({
    ...createLocalTestCubeModel('Malformed keyframe', [120, 190, 120, 255]),
    animations: [{
      animators: {
        group_1: {
          keyframes: [{channel: 'rotation', time: 'not-a-time', data_points: [{x: 0, y: 0, z: 0}]}],
        },
      },
    }],
  });
  assert.equal(malformedTime.ok, false);
  if (!malformedTime.ok) assert.match(malformedTime.error, /invalid time/);

  const malformedKeyframes = parseAndValidateBbmodel({
    ...createLocalTestCubeModel('Malformed keyframes', [120, 190, 120, 255]),
    animations: [{animators: {group_1: {keyframes: {time: 0}}}}],
  });
  assert.equal(malformedKeyframes.ok, false);
  if (!malformedKeyframes.ok) assert.match(malformedKeyframes.error, /keyframes must be an array/);

  const malformedAnimator = parseAndValidateBbmodel({
    ...createLocalTestCubeModel('Malformed animator', [120, 190, 120, 255]),
    animations: [{animators: {group_1: null}}],
  });
  assert.equal(malformedAnimator.ok, false);
  if (!malformedAnimator.ok) assert.match(malformedAnimator.error, /animator entries must be objects/);

  const malformedAnimationList = parseAndValidateBbmodel({
    ...createLocalTestCubeModel('Malformed animation list', [120, 190, 120, 255]),
    animations: {idle: {}},
  });
  assert.equal(malformedAnimationList.ok, false);
  if (!malformedAnimationList.ok) assert.match(malformedAnimationList.error, /animations must be an array/);

  const tooDeep: Record<string, unknown> = {};
  let nested: Record<string, unknown> = tooDeep;
  for (let i = 0; i < 66; i += 1) {
    const child: Record<string, unknown> = {};
    nested.next = child;
    nested = child;
  }
  const deepAnimation = parseAndValidateBbmodel({
    ...createLocalTestCubeModel('Deep animation data', [120, 190, 120, 255]),
    animations: [{metadata: tooDeep}],
  });
  assert.equal(deepAnimation.ok, false);
  if (!deepAnimation.ok) assert.match(deepAnimation.error, /nested too deeply/);

  const oversizedObject = parseAndValidateBbmodel({
    ...createLocalTestCubeModel('Oversized animation data', [120, 190, 120, 255]),
    animations: [{metadata: 'x'.repeat(8_000_001)}],
  });
  assert.equal(oversizedObject.ok, false);
  if (!oversizedObject.ok) assert.match(oversizedObject.error, /8 MB/);
});

test('Admin-only cosmetics catalog, DB beta feature flag gating & atomic cosmetic unlock flow', async () => {
  const config = buildBbmodelTestConfig();
  const db = await createDatabase(config);
  await runMigrations(db);

  const {app} = await createMapleApp({config, db, skipFrontend: true});
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // 1. Database starts with ZERO AI-seeded cosmetics and Store Cosmetics visible by default (not Beta)
    const initialCatalogRows = await db.queryAll<{id: string}>(
      `SELECT id FROM store_cosmetic_catalog`,
    );
    assert.equal(initialCatalogRows.length, 0);

    const initialPubFeatures = await apiFetch(baseUrl, null, '/api/v1/features');
    assert.equal(initialPubFeatures.status, 200);
    const initFlags = initialPubFeatures.json.featureFlags as Record<
      string,
      {enabled: boolean; isBeta: boolean; kind?: string}
    >;
    assert.equal(initFlags.beta_cosmetics_showcase?.enabled, true);
    assert.equal(initFlags.beta_cosmetics_showcase?.isBeta, false);
    assert.equal(initFlags.section_downloads?.enabled, true);
    assert.equal(initFlags.section_downloads?.isBeta, true);

    const pubListEmpty = await apiFetch(baseUrl, null, '/api/v1/store/cosmetics');
    assert.equal(pubListEmpty.status, 200);
    assert.equal(pubListEmpty.json.enabled, true);
    assert.equal(pubListEmpty.json.betaEnabled, true);
    assert.deepEqual(pubListEmpty.json.cosmetics, []);

    // 2. Register staff admin and normal player
    const staffJar = new CookieJar();
    const staffReg = await apiFetch(baseUrl, staffJar, '/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        handle: 'CosmeticAdmin',
        email: 'cosmeticadmin@mapleclient.net',
        password: 'StaffPassword!234',
      }),
    });
    assert.equal(staffReg.status, 201);

    const playerJar = new CookieJar();
    const playerReg = await apiFetch(baseUrl, playerJar, '/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        handle: 'BuilderPlayer',
        email: 'player@example.com',
        password: 'PlayerPassword!234',
      }),
    });
    assert.equal(playerReg.status, 201);
    const playerId = (playerReg.json.account as {id: string}).id;

    // Non-staff player cannot upload cosmetics or toggle sections/features
    const forbiddenUpload = await apiFetch(baseUrl, playerJar, '/api/v1/staff/cosmetics', {
      method: 'POST',
      body: JSON.stringify({name: 'Hack', description: 'Nope', priceShards: 10}),
    });
    assert.equal(forbiddenUpload.status, 403);

    const forbiddenToggle = await apiFetch(
      baseUrl,
      playerJar,
      '/api/v1/staff/features/beta_cosmetics_showcase',
      {method: 'PATCH', body: JSON.stringify({isEnabled: false})},
    );
    assert.equal(forbiddenToggle.status, 403);

    const forbiddenBulk = await apiFetch(baseUrl, playerJar, '/api/v1/staff/features/bulk', {
      method: 'PATCH',
      body: JSON.stringify({keys: ['beta_cosmetics_showcase'], isBeta: true}),
    });
    assert.equal(forbiddenBulk.status, 403);

    // 3. Admin uploads two real-color cosmetics -> immediately visible inside Store cosmetics
    const uploadFoxRes = await apiFetch(baseUrl, staffJar, '/api/v1/staff/cosmetics', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Amber Pet Fox',
        category: 'pets',
        description: 'Adorable companion that hovers beside your shoulder.',
        priceShards: 500,
        priceUsdCents: 499,
        bbmodelFilename: 'amber-pet-fox.bbmodel',
        compatibility: '1.20.4 – 1.21.4',
        isPublished: true,
        bbmodel: createLocalTestCubeModel('Amber Pet Fox', [245, 158, 11, 255]),
      }),
    });
    assert.equal(uploadFoxRes.status, 201);
    const foxCosmetic = uploadFoxRes.json.cosmetic as {id: string; slug: string; priceShards: number};
    assert.equal(foxCosmetic.priceShards, 500);

    const uploadCapeRes = await apiFetch(baseUrl, staffJar, '/api/v1/staff/cosmetics', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Ruby Banner Cape',
        category: 'cloaks',
        description: 'Crisp ruby wool cloak woven by Maple administrators.',
        priceShards: 1200,
        isPublished: true,
        bbmodel: createLocalTestCubeModel('Ruby Banner Cape', [220, 38, 38, 255]),
      }),
    });
    assert.equal(uploadCapeRes.status, 201);
    const capeCosmetic = uploadCapeRes.json.cosmetic as {id: string; slug: string};

    // Link verified Minecraft UUID + credit 400 Maple Leaf's for player
    const mcUuid = '1234567890abcdef1234567890abcdef';
    const nowIso = new Date().toISOString();
    await ensureMinecraftEntitlementRow(db, {minecraftUuid: mcUuid, username: 'BuilderMC'});
    await db.execute(
      `INSERT INTO linked_minecraft_identities (
         id, user_id, microsoft_subject, minecraft_uuid, current_username,
         skin_url, skin_variant, ownership_verified, verified_at, updated_at
       ) VALUES ($1, $2, $3, $4, 'BuilderMC', '', 'classic', 1, $5, $5)`,
      [`mc_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`, playerId, 'msa_sub_1', mcUuid, nowIso],
    );
    await db.execute(
      `UPDATE minecraft_entitlements SET shards_balance = 400, updated_at = $1 WHERE minecraft_uuid = $2`,
      [nowIso, mcUuid],
    );

    const pubListVisible = await apiFetch(baseUrl, null, '/api/v1/store/cosmetics');
    assert.equal(pubListVisible.status, 200);
    assert.equal(pubListVisible.json.enabled, true);
    assert.equal((pubListVisible.json.cosmetics as unknown[]).length, 2);

    // 4. Admin selects multiple sections as Beta via bulk endpoint & hides/restores Store cosmetics
    const bulkMarkBeta = await apiFetch(baseUrl, staffJar, '/api/v1/staff/features/bulk', {
      method: 'PATCH',
      body: JSON.stringify({
        keys: ['beta_cosmetics_showcase', 'section_launcher'],
        isBeta: true,
      }),
    });
    assert.equal(bulkMarkBeta.status, 200);

    const disableCosmetics = await apiFetch(
      baseUrl,
      staffJar,
      '/api/v1/staff/features/beta_cosmetics_showcase',
      {method: 'PATCH', body: JSON.stringify({isEnabled: false})},
    );
    assert.equal(disableCosmetics.status, 200);

    const pubWhileHidden = await apiFetch(baseUrl, null, '/api/v1/store/cosmetics');
    assert.equal(pubWhileHidden.status, 200);
    assert.equal(pubWhileHidden.json.enabled, false);
    assert.deepEqual(pubWhileHidden.json.cosmetics, []);

    const buyBlockedHidden = await apiFetch(
      baseUrl,
      playerJar,
      `/api/v1/store/cosmetics/${encodeURIComponent(foxCosmetic.id)}/purchase`,
      {method: 'POST', body: JSON.stringify({})},
    );
    assert.equal(buyBlockedHidden.status, 403);

    // Restore Store Cosmetics visibility + lower fox price to 350
    const restoreCosmetics = await apiFetch(
      baseUrl,
      staffJar,
      '/api/v1/staff/features/beta_cosmetics_showcase',
      {method: 'PATCH', body: JSON.stringify({isEnabled: true})},
    );
    assert.equal(restoreCosmetics.status, 200);
    assert.equal((restoreCosmetics.json.feature as {isEnabled: boolean}).isEnabled, true);

    const patchRes = await apiFetch(
      baseUrl,
      staffJar,
      `/api/v1/staff/cosmetics/${encodeURIComponent(foxCosmetic.id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          priceShards: 350,
          description: 'Updated description: Pocket amber fox companion.',
        }),
      },
    );
    assert.equal(patchRes.status, 200);
    assert.equal((patchRes.json.cosmetic as {priceShards: number}).priceShards, 350);

    // Verify /api/v1/features reflects bulk Beta selections & emits zero main-menu CTA buttons
    const guestFeatures = await apiFetch(baseUrl, null, '/api/v1/features');
    assert.equal(guestFeatures.status, 200);
    assert.deepEqual(guestFeatures.json.publicFeatures, []);
    const guestMap = guestFeatures.json.featureFlags as Record<
      string,
      {enabled: boolean; isBeta: boolean; kind?: string}
    >;
    assert.equal(guestMap.beta_cosmetics_showcase?.enabled, true);
    assert.equal(guestMap.beta_cosmetics_showcase?.isBeta, true);
    assert.equal(guestMap.section_launcher?.isBeta, true);

    const pubListOn = await apiFetch(baseUrl, null, '/api/v1/store/cosmetics');
    assert.equal(pubListOn.status, 200);
    assert.equal(pubListOn.json.enabled, true);
    const pubItems = pubListOn.json.cosmetics as Array<Record<string, unknown>>;
    assert.equal(pubItems.length, 2);

    // 5. Player purchases Amber Pet Fox (350 Maple Leaf's -> 50 remaining)
    const buyOk = await apiFetch(
      baseUrl,
      playerJar,
      `/api/v1/store/cosmetics/${encodeURIComponent(foxCosmetic.id)}/purchase`,
      {method: 'POST', body: JSON.stringify({})},
    );
    assert.equal(buyOk.status, 200);
    assert.equal(buyOk.json.newBalance, 50);

    // Verify ledger description does not expose .bbmodel or redundant 3D label to player
    const ledgerRow = await db.queryOne<{description: string}>(
      `SELECT description FROM minecraft_shards_ledger WHERE minecraft_uuid = $1 AND reference_id = $2`,
      [mcUuid, foxCosmetic.id],
    );
    assert.ok(ledgerRow);
    assert.equal(ledgerRow.description.includes('.bbmodel'), false);
    assert.ok(ledgerRow.description.includes('(Store cosmetic)'));

    // Duplicate unlock returns 409
    const buyDup = await apiFetch(
      baseUrl,
      playerJar,
      `/api/v1/store/cosmetics/${encodeURIComponent(foxCosmetic.id)}/purchase`,
      {method: 'POST', body: JSON.stringify({})},
    );
    assert.equal(buyDup.status, 409);

    // Insufficient balance for Ruby Banner Cape (1200 > 50) returns 400
    const buyPoor = await apiFetch(
      baseUrl,
      playerJar,
      `/api/v1/store/cosmetics/${encodeURIComponent(capeCosmetic.id)}/purchase`,
      {method: 'POST', body: JSON.stringify({})},
    );
    assert.equal(buyPoor.status, 400);

    // Verify /api/v1/auth/me exposes ownedCosmetics + updated featureFlags and zero publicBetaFeatures buttons
    const meRes = await apiFetch(baseUrl, playerJar, '/api/v1/auth/me');
    assert.equal(meRes.status, 200);
    const meAccount = meRes.json.account as {
      shardsBalance: number;
      ownedCosmetics: Array<{cosmeticId: string; cosmeticName: string}>;
    };
    const meCaps = meRes.json.capabilities as {
      featureFlags: Record<string, {enabled: boolean; isBeta: boolean}>;
      publicBetaFeatures: Array<{key: string}>;
    };
    assert.equal(meAccount.shardsBalance, 50);
    assert.ok(meAccount.ownedCosmetics.some((c) => c.cosmeticId === foxCosmetic.id));
    assert.equal(meCaps.featureFlags.beta_cosmetics_showcase?.enabled, true);
    assert.equal(meCaps.featureFlags.beta_cosmetics_showcase?.isBeta, true);
    assert.deepEqual(meCaps.publicBetaFeatures, []);

    // 6. Custom section creation + system flag delete protection
    const createCustomFlag = await apiFetch(baseUrl, staffJar, '/api/v1/staff/features', {
      method: 'POST',
      body: JSON.stringify({
        kind: 'section',
        label: 'Replay Studio',
        targetPath: '/#features',
        description: 'Preview upcoming clip tools.',
        isBeta: true,
        isEnabled: true,
      }),
    });
    assert.equal(createCustomFlag.status, 201);
    const customFlag = createCustomFlag.json.feature as {key: string; kind: string};
    assert.equal(customFlag.kind, 'section');

    const delSystemBlocked = await apiFetch(
      baseUrl,
      staffJar,
      '/api/v1/staff/features/beta_cosmetics_showcase',
      {method: 'DELETE', body: JSON.stringify({})},
    );
    assert.equal(delSystemBlocked.status, 403);

    const delCustomOk = await apiFetch(
      baseUrl,
      staffJar,
      `/api/v1/staff/features/${encodeURIComponent(customFlag.key)}`,
      {method: 'DELETE', body: JSON.stringify({})},
    );
    assert.equal(delCustomOk.status, 200);

    // 7. Admin turns Store Cosmetics OFF -> immediately hidden again for everyone
    const disableBeta = await apiFetch(
      baseUrl,
      staffJar,
      '/api/v1/staff/features/beta_cosmetics_showcase',
      {method: 'PATCH', body: JSON.stringify({isEnabled: false})},
    );
    assert.equal(disableBeta.status, 200);

    const pubListAfterOff = await apiFetch(baseUrl, null, '/api/v1/store/cosmetics');
    assert.equal(pubListAfterOff.json.enabled, false);
    assert.deepEqual(pubListAfterOff.json.cosmetics, []);

    const delFox = await apiFetch(
      baseUrl,
      staffJar,
      `/api/v1/staff/cosmetics/${encodeURIComponent(foxCosmetic.id)}`,
      {method: 'DELETE', body: JSON.stringify({})},
    );
    assert.equal(delFox.status, 200);

    const delCape = await apiFetch(
      baseUrl,
      staffJar,
      `/api/v1/staff/cosmetics/${encodeURIComponent(capeCosmetic.id)}`,
      {method: 'DELETE', body: JSON.stringify({})},
    );
    assert.equal(delCape.status, 200);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.close();
  }
});
