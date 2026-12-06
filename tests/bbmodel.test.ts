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
  createMapleSampleCosmeticSeeds,
  encodePixelArtPngDataUri,
  parseAndValidateBbmodel,
} from '../shared/bbmodel.ts';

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

test('Pure .bbmodel parser validates samples, outliner hierarchy & rejects unsafe textures', () => {
  const samples = createMapleSampleCosmeticSeeds();
  assert.equal(samples.length, 3);
  for (const seed of samples) {
    const res = parseAndValidateBbmodel(seed.bbmodel);
    assert.equal(res.ok, true, `Sample ${seed.slug} must validate`);
    if (res.ok) {
      assert.ok(res.summary.cubeCount >= 3);
      assert.equal(res.summary.textureCount, 1);
      assert.ok(res.model.textures[0].source?.startsWith('data:image/png;base64,'));
    }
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
    // 8x4x8 box at [0,0]: north should be [dz, dz, dz+dx, dz+dy] = [8, 8, 16, 12]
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

test('Store .bbmodel catalog CRUD & atomic Maple Leaf cosmetic unlock flow', async () => {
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

    // 1. Public store returns seeded .bbmodel cosmetics with prices & descriptions
    const pubList = await apiFetch(baseUrl, null, '/api/v1/store/cosmetics');
    assert.equal(pubList.status, 200);
    const pubItems = pubList.json.cosmetics as Array<Record<string, unknown>>;
    assert.equal(pubItems.length, 3);
    assert.ok(pubItems.some((c) => c.slug === 'maple-autumn-cloak' && c.priceShards === 1200));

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

    // Non-staff player cannot upload .bbmodel cosmetics
    const forbiddenUpload = await apiFetch(baseUrl, playerJar, '/api/v1/staff/cosmetics', {
      method: 'POST',
      body: JSON.stringify({name: 'Hack', description: 'Nope', priceShards: 10}),
    });
    assert.equal(forbiddenUpload.status, 403);

    // 3. Staff uploads a new .bbmodel cosmetic with price & description
    const uploadedTex = encodePixelArtPngDataUri(8, 8, () => [245, 158, 11, 255]);
    const uploadRes = await apiFetch(baseUrl, staffJar, '/api/v1/staff/cosmetics', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Amber Pet Fox',
        category: 'pets',
        description: 'Adorable low-poly Blockbench fox companion that hovers beside your shoulder.',
        priceShards: 500,
        priceUsdCents: 499,
        bbmodelFilename: 'amber-pet-fox.bbmodel',
        compatibility: '1.20.4 – 1.21.4',
        isPublished: true,
        bbmodel: {
          meta: {format_version: '4.10', model_format: 'free'},
          name: 'Amber Pet Fox',
          resolution: {width: 8, height: 8},
          textures: [{id: '0', name: 'fox.png', source: uploadedTex}],
          elements: [
            {
              uuid: 'fox_body',
              name: 'body',
              type: 'cube',
              from: [-2, 0, -3],
              to: [2, 3, 3],
              origin: [0, 1.5, 0],
              faces: {north: {uv: [0, 0, 8, 8], texture: 0}},
            },
          ],
          outliner: ['fox_body'],
        },
      }),
    });
    assert.equal(uploadRes.status, 201);
    const createdCosmetic = uploadRes.json.cosmetic as {id: string; slug: string; priceShards: number};
    assert.equal(createdCosmetic.priceShards, 500);

    // 4. Staff lowers price to 350 Maple Leaf's and updates description
    const patchRes = await apiFetch(
      baseUrl,
      staffJar,
      `/api/v1/staff/cosmetics/${encodeURIComponent(createdCosmetic.id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          priceShards: 350,
          description: 'Updated description: Pocket amber fox companion modeled in Blockbench.',
        }),
      },
    );
    assert.equal(patchRes.status, 200);
    assert.equal((patchRes.json.cosmetic as {priceShards: number}).priceShards, 350);

    // 5. Link verified Minecraft UUID + credit 400 Maple Leaf's for player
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

    // Purchase Amber Pet Fox (350 Maple Leaf's -> 50 remaining)
    const buyOk = await apiFetch(
      baseUrl,
      playerJar,
      `/api/v1/store/cosmetics/${encodeURIComponent(createdCosmetic.id)}/purchase`,
      {method: 'POST', body: JSON.stringify({})},
    );
    assert.equal(buyOk.status, 200);
    assert.equal(buyOk.json.newBalance, 50);

    // Duplicate unlock returns 409
    const buyDup = await apiFetch(
      baseUrl,
      playerJar,
      `/api/v1/store/cosmetics/${encodeURIComponent(createdCosmetic.id)}/purchase`,
      {method: 'POST', body: JSON.stringify({})},
    );
    assert.equal(buyDup.status, 409);

    // Insufficient balance for Maple Autumn Cloak (1200 > 50) returns 400
    const buyPoor = await apiFetch(
      baseUrl,
      playerJar,
      '/api/v1/store/cosmetics/maple-autumn-cloak/purchase',
      {method: 'POST', body: JSON.stringify({})},
    );
    assert.equal(buyPoor.status, 400);

    // Verify /api/v1/auth/me reflects ownedCosmetics + deducted balance
    const meRes = await apiFetch(baseUrl, playerJar, '/api/v1/auth/me');
    assert.equal(meRes.status, 200);
    const meAccount = meRes.json.account as {
      shardsBalance: number;
      ownedCosmetics: Array<{cosmeticId: string; cosmeticName: string}>;
    };
    assert.equal(meAccount.shardsBalance, 50);
    assert.ok(meAccount.ownedCosmetics.some((c) => c.cosmeticId === createdCosmetic.id));

    // 6. Staff deletes uploaded cosmetic
    const delRes = await apiFetch(
      baseUrl,
      staffJar,
      `/api/v1/staff/cosmetics/${encodeURIComponent(createdCosmetic.id)}`,
      {method: 'DELETE', body: JSON.stringify({})},
    );
    assert.equal(delRes.status, 200);

    const pubAfter = await apiFetch(baseUrl, null, '/api/v1/store/cosmetics');
    assert.equal((pubAfter.json.cosmetics as unknown[]).length, 3);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.close();
  }
});
