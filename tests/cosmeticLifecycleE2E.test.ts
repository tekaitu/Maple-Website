import assert from 'node:assert/strict';
import type {AddressInfo} from 'node:net';
import test from 'node:test';
import {createMapleApiApp} from '../server/app.ts';
import type {ServerConfig} from '../server/config/env.ts';
import {ensureMinecraftEntitlementRow} from '../server/services/accountRepo.ts';
import {getPublicPlayerProfile} from '../server/services/badgesRepo.ts';
import {
  getLauncherSnapshot,
  lookupVerifiedPlayersForMod,
} from '../server/services/launcherRepo.ts';
import {computeTebexWebhookSignature} from '../server/services/tebexService.ts';
import {computeCosmeticDiscountPercent, encodePixelArtPngDataUri} from '../shared/bbmodel.ts';
import {computeCapeFrameAtTime, resolveCapeFrameConfig} from '../src/lib/capeLoader.ts';

const WEBHOOK_SECRET = 'whsec_lifecycle_test_0123456789abcdef';
const SENDER_UUID = '11111111222233334444555566667777';
const RECIPIENT_UUID = 'aaaabbbbccccddddeeeeffff00001111';
const THIRD_UUID = '99998888777766665555444433332222';

function buildTestConfig(): ServerConfig {
  return {
    port: 0,
    nodeEnv: 'test',
    isProduction: false,
    appUrl: 'http://127.0.0.1:3000',
    sessionSecret: 'lifecycle-test-session-secret-0123456789abcdef012345',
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
      adminPasscode: 'staff-passcode-lifecycle',
    },
    tebex: {
      publicToken: 'pub_lifecycle_token',
      privateKey: 'priv_lifecycle_key',
      webhookSecret: WEBHOOK_SECRET,
      apiBaseUrl: 'https://headless.tebex.io/api',
      verifyWebhookIp: false,
      packageMappings: {},
      configured: true,
      webhookConfigured: true,
    },
  };
}

class CookieJar {
  private cookies = new Map<string, string>();
  capture(res: Response): void {
    const rawHeaders =
      typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const entry of rawHeaders) {
      const [pair] = entry.split(';');
      const eq = pair.indexOf('=');
      if (eq > 0) {
        this.cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
      }
    }
  }
  clear(): void {
    this.cookies.clear();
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
  routePath: string,
  init: RequestInit = {},
) {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'maple-web');
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (jar) {
    const cookieHeader = jar.header();
    if (cookieHeader) headers.set('Cookie', cookieHeader);
  }
  const res = await fetch(`${baseUrl}${routePath}`, {...init, headers});
  if (jar) jar.capture(res);
  const contentType = res.headers.get('content-type') || '';
  const json = contentType.includes('application/json')
    ? ((await res.json().catch(() => ({}))) as Record<string, unknown>)
    : {};
  return {status: res.status, res, json};
}

function makeBbmodel(name: string) {
  return {
    meta: {format_version: '4.10', model_format: 'free'},
    name,
    resolution: {width: 8, height: 8},
    textures: [
      {
        id: '0',
        name: 'hat_tex.png',
        source: encodePixelArtPngDataUri(8, 8, () => [226, 83, 3, 255]),
      },
    ],
    elements: [
      {
        uuid: 'cube_hat',
        name: 'hat',
        type: 'cube',
        from: [-4, 0, -4],
        to: [4, 4, 4],
        origin: [0, 2, 0],
        faces: {north: {uv: [0, 0, 8, 8], texture: 0}},
      },
    ],
    outliner: ['cube_hat'],
  };
}

function makeStaticCapePng() {
  return encodePixelArtPngDataUri(64, 32, (x, y) => [
    (x * 4) % 256,
    (y * 8) % 256,
    180,
    255,
  ]);
}

function makeAnimatedCapeSpritePng(frameCount = 4) {
  return encodePixelArtPngDataUri(64, 32 * frameCount, (x, y) => {
    const frame = Math.floor(y / 32);
    return [40 + frame * 55, (x * 3) % 256, 220 - frame * 40, 255];
  });
}

test('full cosmetic lifecycle E2E: publish, animated capes, discounts, Leaf\'s, Tebex, gifting, grants, equip, launcher & multiplayer sync', async () => {
  const cfg = buildTestConfig();
  let lastCheckoutCustom: Record<string, unknown> | null = null;
  let basketCounter = 0;

  const mockTebexFetch: typeof fetch = async (input, init) => {
    const urlStr = typeof input === 'string' ? input : input.toString();
    const method = (init?.method ?? 'GET').toUpperCase();

    if (method === 'POST' && urlStr.includes('/accounts/') && urlStr.endsWith('/baskets')) {
      basketCounter += 1;
      const body = JSON.parse(String(init?.body ?? '{}')) as {custom?: Record<string, unknown>};
      lastCheckoutCustom = body.custom ?? null;
      return new Response(
        JSON.stringify({
          data: {
            ident: `basket_life_${basketCounter}`,
            links: {checkout: `https://checkout.tebex.io/b/basket_life_${basketCounter}`},
          },
        }),
        {status: 200, headers: {'Content-Type': 'application/json'}},
      );
    }
    if (method === 'POST' && urlStr.includes('/baskets/') && urlStr.endsWith('/packages')) {
      return new Response(JSON.stringify({data: {ident: `basket_life_${basketCounter}`}}), {
        status: 200,
        headers: {'Content-Type': 'application/json'},
      });
    }
    if (method === 'GET' && urlStr.includes('/baskets/')) {
      return new Response(
        JSON.stringify({
          data: {ident: `basket_life_${basketCounter}`, complete: true, packages: []},
        }),
        {status: 200, headers: {'Content-Type': 'application/json'}},
      );
    }
    return new Response(JSON.stringify({error: `Unexpected Tebex call: ${method} ${urlStr}`}), {
      status: 500,
    });
  };

  const {app, db} = await createMapleApiApp({config: cfg, tebexFetch: mockTebexFetch});
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // Seed admin + 3 accounts with verified Minecraft identities
    const adminJar = new CookieJar();
    const regAdmin = await apiFetch(baseUrl, adminJar, '/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        handle: 'LifecycleAdmin',
        email: 'admin@mapleclient.net',
        password: 'AdminPassword!1',
      }),
    });
    assert.equal(regAdmin.status, 201, `admin registration failed: ${JSON.stringify(regAdmin.json)}`);

    const senderJar = new CookieJar();
    const regSender = await apiFetch(baseUrl, senderJar, '/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        handle: 'SenderMaple',
        email: 'sender-secret@mapleclient.net',
        password: 'SenderPassword!1',
      }),
    });
    assert.equal(regSender.status, 201, `sender registration failed: ${JSON.stringify(regSender.json)}`);
    const senderUserId = (regSender.json.account as {id: string}).id;

    const recipientJar = new CookieJar();
    const regRecipient = await apiFetch(baseUrl, recipientJar, '/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        handle: 'FriendMaple',
        email: 'friend-private@mapleclient.net',
        password: 'FriendPassword!1',
      }),
    });
    assert.equal(regRecipient.status, 201);
    const recipientUserId = (regRecipient.json.account as {id: string}).id;

    const thirdJar = new CookieJar();
    const regThird = await apiFetch(baseUrl, thirdJar, '/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        handle: 'ObserverMaple',
        email: 'observer@mapleclient.net',
        password: 'ObserverPassword!1',
      }),
    });
    assert.equal(regThird.status, 201);
    const thirdUserId = (regThird.json.account as {id: string}).id;

    const nowIso = new Date().toISOString();
    for (const [id, userId, sub, uuid, username, balance] of [
      ['mc_sender', senderUserId, 'msa_sender', SENDER_UUID, 'SenderMC', 2500],
      ['mc_recip', recipientUserId, 'msa_recip', RECIPIENT_UUID, 'FriendMC', 100],
      ['mc_third', thirdUserId, 'msa_third', THIRD_UUID, 'ObserverMC', 0],
    ] as const) {
      await ensureMinecraftEntitlementRow(db, {minecraftUuid: uuid, username});
      await db.execute(
        `UPDATE minecraft_entitlements SET shards_balance = $1, updated_at = $2 WHERE minecraft_uuid = $3`,
        [balance, nowIso, uuid],
      );
      await db.execute(
        `INSERT INTO linked_minecraft_identities (
           id, user_id, microsoft_subject, minecraft_uuid, current_username,
           skin_url, skin_variant, ownership_verified, verified_at, updated_at
         ) VALUES ($1, $2, $3, $4, $5, '', 'classic', 1, $6, $6)`,
        [id, userId, sub, uuid, username, nowIso],
      );
    }

    // ------------------------------------------------------------------
    // Scenario 1: Normal .bbmodel cosmetic create, publish, list, detail, asset delivery
    // ------------------------------------------------------------------
    const hatCreate = await apiFetch(baseUrl, adminJar, '/api/v1/staff/cosmetics', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Autumn Crown Hat',
        category: 'hats',
        description: 'Classic Blockbench hat cosmetic.',
        priceShards: 400,
        priceUsdCents: 399,
        bbmodel: makeBbmodel('Autumn Crown Hat'),
        isPublished: true,
      }),
    });
    assert.equal(hatCreate.status, 201);
    const hat = hatCreate.json.cosmetic as {id: string; slug: string; modelUrl: string};

    const hatDetail = await apiFetch(baseUrl, null, `/api/v1/store/cosmetics/${hat.slug}`);
    assert.equal(hatDetail.status, 200);
    const hatModelProxy = await fetch(`${baseUrl}/api/v1/store/cosmetics/${hat.id}/assets/model`);
    assert.equal(hatModelProxy.status, 200);

    // ------------------------------------------------------------------
    // Scenario 2: Static cape create, publish, metadata & proxy asset delivery
    // ------------------------------------------------------------------
    const staticCapeCreate = await apiFetch(baseUrl, adminJar, '/api/v1/staff/cosmetics', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Cedar Static Cape',
        category: 'cloaks',
        description: 'Crisp static 64x32 cape.',
        priceShards: 300,
        priceUsdCents: 499,
        tebexPackageId: '880001',
        capeImageData: makeStaticCapePng(),
        isPublished: true,
      }),
    });
    assert.equal(staticCapeCreate.status, 201, `static cape create failed: ${JSON.stringify(staticCapeCreate.json)}`);
    const staticCape = staticCapeCreate.json.cosmetic as {id: string; slug: string};
    const staticTexRes = await fetch(
      `${baseUrl}/api/v1/store/cosmetics/${staticCape.id}/assets/textures/0`,
    );
    assert.equal(staticTexRes.status, 200);
    assert.match(staticTexRes.headers.get('content-type') || '', /image\/png/i);

    // ------------------------------------------------------------------
    // Scenario 3: Animated cape create (vertical sprite sheet + metadata), publish, slicing, proxy
    // ------------------------------------------------------------------
    const animCapeCreate = await apiFetch(baseUrl, adminJar, '/api/v1/staff/cosmetics', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Ember Pulse Cloak',
        category: 'cloaks',
        description: 'Animated vertical sprite cloak.',
        priceShards: 700,
        originalPriceShards: 1000,
        priceUsdCents: 875,
        originalPriceUsdCents: 1250,
        tebexPackageId: '880002',
        capeImageData: makeAnimatedCapeSpritePng(4),
        animationMetadata: {
          frameWidth: 64,
          frameHeight: 32,
          frameCount: 4,
          frameTimeMs: 120,
          loop: true,
        },
        isPublished: true,
      }),
    });
    assert.equal(animCapeCreate.status, 201);
    const animCape = animCapeCreate.json.cosmetic as {
      id: string;
      slug: string;
      isAnimated: boolean;
      discountPercent: number | null;
      originalPriceShards: number | null;
      originalPriceUsdCents: number | null;
      animationMetadata: {frameCount: number; frameTimeMs: number} | null;
    };
    assert.equal(animCape.isAnimated, true);
    assert.equal(animCape.animationMetadata?.frameCount, 4, `animation metadata missing: ${JSON.stringify(animCape)}`);

    // Frame slicing helper verification
    const frameCfg = resolveCapeFrameConfig(64, 128, animCape.animationMetadata as never);
    assert.equal(frameCfg.isAnimated, true);
    assert.equal(frameCfg.frameCount, 4);
    assert.equal(computeCapeFrameAtTime(frameCfg, 125).idx, 1);
    assert.equal(computeCapeFrameAtTime(frameCfg, 490).idx, 0);

    const animSpriteRes = await fetch(
      `${baseUrl}/api/v1/store/cosmetics/${animCape.id}/assets/sprite`,
    );
    assert.equal(animSpriteRes.status, 200);
    assert.match(animSpriteRes.headers.get('content-type') || '', /image\/png/i);

    // ------------------------------------------------------------------
    // Scenario 4: Discounted product pricing & computed discountPercent
    // ------------------------------------------------------------------
    assert.equal(animCape.originalPriceUsdCents, 1250);
    assert.equal(animCape.originalPriceShards, 1000);
    assert.equal(animCape.discountPercent, 30);
    assert.equal(computeCosmeticDiscountPercent({priceUsdCents: 875, originalPriceUsdCents: 1250, priceShards: 700, originalPriceShards: 1000}), 30);

    const catalogList = await apiFetch(baseUrl, null, '/api/v1/store/cosmetics?summary=1');
    assert.equal(catalogList.status, 200);
    const summaryItems = catalogList.json.cosmetics as Array<{
      id: string;
      discountPercent: number | null;
      originalPriceUsdCents: number | null;
      originalPriceShards: number | null;
    }>;
    const summaryAnim = summaryItems.find((i) => i.id === animCape.id);
    assert.ok(summaryAnim);
    assert.equal(summaryAnim.discountPercent, 30);
    assert.equal(summaryAnim.originalPriceUsdCents, 1250);
    assert.equal(summaryAnim.originalPriceShards, 1000);

    // ------------------------------------------------------------------
    // Scenario 5: USD-only product CANNOT be claimed for 0 Leaf's; Leaf's purchase works & deducts
    // ------------------------------------------------------------------
    const usdOnlyCreate = await apiFetch(baseUrl, adminJar, '/api/v1/staff/cosmetics', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Cash Only Cloak',
        category: 'cloaks',
        description: 'Direct checkout only.',
        priceShards: 0,
        priceUsdCents: 699,
        tebexPackageId: '880003',
        capeImageData: makeStaticCapePng(),
        isPublished: true,
      }),
    });
    assert.equal(usdOnlyCreate.status, 201);
    const usdOnly = usdOnlyCreate.json.cosmetic as {id: string};

    const freeClaimAttempt = await apiFetch(
      baseUrl,
      senderJar,
      `/api/v1/store/cosmetics/${usdOnly.id}/purchase`,
      {method: 'POST'},
    );
    assert.equal(freeClaimAttempt.status, 400);

    const shardsBuy = await apiFetch(
      baseUrl,
      senderJar,
      `/api/v1/store/cosmetics/${hat.id}/purchase`,
      {method: 'POST'},
    );
    assert.equal(shardsBuy.status, 200);
    assert.equal(shardsBuy.json.newBalance, 2100); // 2500 - 400

    // Duplicate Leaf's purchase rejected
    const dupShardsBuy = await apiFetch(
      baseUrl,
      senderJar,
      `/api/v1/store/cosmetics/${hat.id}/purchase`,
      {method: 'POST'},
    );
    assert.equal(dupShardsBuy.status, 409);

    // ------------------------------------------------------------------
    // Scenario 6: Mocked Tebex checkout + HMAC webhook + strict idempotency
    // ------------------------------------------------------------------
    const chk = await apiFetch(baseUrl, senderJar, '/api/v1/store/checkout', {
      method: 'POST',
      body: JSON.stringify({productId: usdOnly.id}),
    });
    assert.equal(chk.status, 201);
    assert.ok(lastCheckoutCustom?.maple_checkout_id, 'Tebex must receive the signed Maple checkout association');

    const whPayload = JSON.stringify({
      id: 'wh_life_tebex_1',
      type: 'payment.completed',
      subject: {
        transaction_id: 'tbx-life-tx-001',
        status: {id: 1, description: 'Complete'},
        price: {amount: 6.99, currency: 'USD'},
        customer: {email: 'sender-secret@mapleclient.net'},
        custom: lastCheckoutCustom,
        products: [{id: 880003, name: 'Cash Only Cloak', quantity: 1}],
      },
    });
    const sig = computeTebexWebhookSignature(whPayload, WEBHOOK_SECRET);
    const wh1 = await fetch(`${baseUrl}/api/webhooks/tebex`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'X-Signature': sig},
      body: whPayload,
    });
    assert.equal(wh1.status, 200);

    // Replay same webhook -> idempotent, zero duplicate rows
    const wh2 = await fetch(`${baseUrl}/api/webhooks/tebex`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'X-Signature': sig},
      body: whPayload,
    });
    assert.equal(wh2.status, 200);
    const ownedRows = await db.queryAll<{id: string}>(
      `SELECT id FROM minecraft_owned_cosmetics WHERE minecraft_uuid = $1 AND cosmetic_id = $2`,
      [SENDER_UUID, usdOnly.id],
    );
    assert.equal(ownedRows.length, 1);

    // ------------------------------------------------------------------
    // Scenario 7: Failed/invalid webhook & insufficient Leaf's balance grant ZERO ownership
    // ------------------------------------------------------------------
    const badSigRes = await fetch(`${baseUrl}/api/v1/webhooks/tebex`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'X-Signature': 'deadbeef'},
      body: whPayload,
    });
    assert.ok(badSigRes.status >= 400);

    const brokeAttempt = await apiFetch(
      baseUrl,
      recipientJar,
      `/api/v1/store/cosmetics/${animCape.id}/purchase`,
      {method: 'POST'},
    );
    assert.equal(brokeAttempt.status, 400);
    const recipOwnedCheck = await db.queryAll<{id: string}>(
      `SELECT id FROM minecraft_owned_cosmetics WHERE minecraft_uuid = $1`,
      [RECIPIENT_UUID],
    );
    assert.equal(recipOwnedCheck.length, 0);

    // ------------------------------------------------------------------
    // Scenario 8: Gifting — lookup (no PII), self-gift blocked, idempotency, ownership ONLY on recipient
    // ------------------------------------------------------------------
    const lookupRes = await apiFetch(
      baseUrl,
      senderJar,
      `/api/v1/store/gift/recipient?query=FriendMC&cosmeticId=${encodeURIComponent(animCape.id)}`,
    );
    assert.equal(lookupRes.status, 200);
    const rec = lookupRes.json.recipient as Record<string, unknown>;
    assert.equal(rec.username, 'FriendMC');
    assert.equal(rec.alreadyOwnsCosmetic, false);
    assert.equal(rec.isSelf, false);
    assert.equal('email' in rec, false);
    assert.equal('shardsBalance' in rec, false);

    // Self-gift rejected
    const selfGift = await apiFetch(
      baseUrl,
      senderJar,
      `/api/v1/store/cosmetics/${animCape.id}/gift`,
      {
        method: 'POST',
        body: JSON.stringify({recipient: 'SenderMC', idempotencyKey: 'gift_self_1'}),
      },
    );
    assert.equal(selfGift.status, 400);

    // Successful gift with idempotency key
    const giftRes = await apiFetch(
      baseUrl,
      senderJar,
      `/api/v1/store/cosmetics/${animCape.id}/gift`,
      {
        method: 'POST',
        body: JSON.stringify({
          recipient: 'FriendMC',
          message: 'Happy launch!',
          idempotencyKey: 'gift_idem_001',
        }),
      },
    );
    // A newly created gift returns 201; an idempotent replay returns 200.
    assert.equal(giftRes.status, 201);
    assert.equal(giftRes.json.newBalance, 1400); // 2100 - 700

    // Replay same idempotency key -> zero double debit
    const giftReplay = await apiFetch(
      baseUrl,
      senderJar,
      `/api/v1/store/cosmetics/${animCape.id}/gift`,
      {
        method: 'POST',
        body: JSON.stringify({
          recipient: 'FriendMC',
          message: 'Happy launch!',
          idempotencyKey: 'gift_idem_001',
        }),
      },
    );
    assert.equal(giftReplay.status, 200);
    assert.equal(giftReplay.json.duplicate, true);
    assert.equal(giftReplay.json.newBalance, 1400);

    // Already-owned gift rejected
    const giftDup = await apiFetch(
      baseUrl,
      senderJar,
      `/api/v1/store/cosmetics/${animCape.id}/gift`,
      {
        method: 'POST',
        body: JSON.stringify({recipient: 'FriendMC', idempotencyKey: 'gift_dup_002'}),
      },
    );
    assert.equal(giftDup.status, 409);

    // Verify ownership strictly on recipient, NOT sender
    const senderOwnsAnim = await db.queryOne<{id: string}>(
      `SELECT id FROM minecraft_owned_cosmetics WHERE minecraft_uuid = $1 AND cosmetic_id = $2`,
      [SENDER_UUID, animCape.id],
    );
    const recipientOwnsAnim = await db.queryOne<{id: string}>(
      `SELECT id FROM minecraft_owned_cosmetics WHERE minecraft_uuid = $1 AND cosmetic_id = $2`,
      [RECIPIENT_UUID, animCape.id],
    );
    assert.equal(senderOwnsAnim, null);
    assert.ok(recipientOwnsAnim);

    const senderGifts = await apiFetch(baseUrl, senderJar, '/api/v1/account/gifts');
    assert.equal(senderGifts.status, 200);
    const senderGiftHistory = senderGifts.json.gifts as Array<{direction: string}>;
    assert.equal(senderGiftHistory.filter((gift) => gift.direction === 'sent').length, 1);

    const recipGifts = await apiFetch(baseUrl, recipientJar, '/api/v1/account/gifts');
    assert.equal(recipGifts.status, 200);
    const recipientGiftHistory = recipGifts.json.gifts as Array<{direction: string}>;
    assert.equal(recipientGiftHistory.filter((gift) => gift.direction === 'received').length, 1);

    // ------------------------------------------------------------------
    // Scenario 9: Free staff grants (RBAC, catalog validation, duplicate block, audit, paid/gift protection)
    // ------------------------------------------------------------------
    const nonAdminGrant = await apiFetch(baseUrl, senderJar, '/api/v1/staff/entitlements/grant', {
      method: 'POST',
      body: JSON.stringify({
        minecraftUuid: THIRD_UUID,
        entitlementType: 'cosmetic',
        itemKey: staticCape.id,
      }),
    });
    assert.equal(nonAdminGrant.status, 403);

    const missingItemGrant = await apiFetch(
      baseUrl,
      adminJar,
      '/api/v1/staff/entitlements/grant',
      {
        method: 'POST',
        body: JSON.stringify({
          minecraftUuid: THIRD_UUID,
          entitlementType: 'cosmetic',
          itemKey: 'does-not-exist-id',
        }),
      },
    );
    assert.equal(missingItemGrant.status, 404);

    const validGrant = await apiFetch(baseUrl, adminJar, '/api/v1/staff/entitlements/grant', {
      method: 'POST',
      body: JSON.stringify({
        minecraftUuid: THIRD_UUID,
        entitlementType: 'cosmetic',
        itemKey: staticCape.id,
        reason: 'Creator test grant',
      }),
    });
    assert.equal(validGrant.status, 201);
    const grantId = (validGrant.json.entitlement as {id: string}).id;

    // Duplicate active admin grant rejected
    const dupGrant = await apiFetch(baseUrl, adminJar, '/api/v1/staff/entitlements/grant', {
      method: 'POST',
      body: JSON.stringify({
        minecraftUuid: THIRD_UUID,
        entitlementType: 'cosmetic',
        itemKey: staticCape.id,
      }),
    });
    assert.equal(dupGrant.status, 409);

    // Revoking admin_grant succeeds and logs audit record
    const revokeAdmin = await apiFetch(
      baseUrl,
      adminJar,
      `/api/v1/staff/entitlements/${grantId}/revoke`,
      {method: 'POST', body: JSON.stringify({reason: 'End of test'})},
    );
    assert.equal(revokeAdmin.status, 200);

    const auditLogs = await db.queryAll<{action: string}>(
      `SELECT action_type AS action FROM admin_audit_logs WHERE action_type IN ('grant_cosmetic', 'revoke_cosmetic')`,
    );
    assert.equal(auditLogs.length, 2);

    // Attempting to revoke a paid gift entitlement MUST fail with 409
    const giftEntRow = await db.queryOne<{id: string}>(
      `SELECT id FROM minecraft_entitlement_grants WHERE minecraft_uuid = $1 AND item_key = $2 AND source = 'gift'`,
      [RECIPIENT_UUID, animCape.id],
    );
    assert.ok(giftEntRow);
    const revokeGift = await apiFetch(
      baseUrl,
      adminJar,
      `/api/v1/staff/entitlements/${giftEntRow.id}/revoke`,
      {method: 'POST', body: JSON.stringify({reason: 'Should fail'})},
    );
    assert.equal(revokeGift.status, 409);

    // Attempting to revoke a Tebex-purchased entitlement MUST fail with 409
    const tebexEntRow = await db.queryOne<{id: string}>(
      `SELECT id FROM minecraft_entitlement_grants WHERE minecraft_uuid = $1 AND item_key = $2 AND source = 'tebex'`,
      [SENDER_UUID, usdOnly.id],
    );
    assert.ok(tebexEntRow);
    const revokeTebex = await apiFetch(
      baseUrl,
      adminJar,
      `/api/v1/staff/entitlements/${tebexEntRow.id}/revoke`,
      {method: 'POST', body: JSON.stringify({reason: 'Should fail'})},
    );
    assert.equal(revokeTebex.status, 409);

    // ------------------------------------------------------------------
    // Scenario 10: Equip & unequip (owned works, unowned rejected)
    // ------------------------------------------------------------------
    const unownedEquip = await apiFetch(baseUrl, thirdJar, '/api/v1/account/cosmetics/equip', {
      method: 'PATCH',
      body: JSON.stringify({cosmeticId: animCape.id, equipped: true}),
    });
    assert.equal(unownedEquip.status, 404);

    const equipAnim = await apiFetch(baseUrl, recipientJar, '/api/v1/account/cosmetics/equip', {
      method: 'PATCH',
      body: JSON.stringify({cosmeticId: animCape.id, equipped: true}),
    });
    assert.equal(equipAnim.status, 200);

    // ------------------------------------------------------------------
    // Scenario 11: Relog / Launcher restart persistence
    // ------------------------------------------------------------------
    const relogJar = new CookieJar();
    const loginRes = await apiFetch(baseUrl, relogJar, '/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: 'friend-private@mapleclient.net',
        password: 'FriendPassword!1',
      }),
    });
    assert.equal(loginRes.status, 200);
    const relogOwned = (
      loginRes.json.account as {ownedCosmetics: Array<{cosmeticId: string; equipped: boolean}>}
    ).ownedCosmetics;
    const relogAnim = relogOwned.find((c) => c.cosmeticId === animCape.id);
    assert.ok(relogAnim);
    assert.equal(relogAnim.equipped, true);

    const snapshot = await getLauncherSnapshot(db, RECIPIENT_UUID, baseUrl, null, baseUrl);
    assert.ok(snapshot);
    const snapEquipped = snapshot.cosmetics.find((c) => c.cosmeticId === animCape.id && c.equipped);
    assert.ok(snapEquipped);
    assert.equal(snapEquipped.isAnimated, true);

    // ------------------------------------------------------------------
    // Scenario 12: In-game multiplayer lookup & public player profile expose animated cape metadata
    // ------------------------------------------------------------------
    const lookupMod = await lookupVerifiedPlayersForMod(db, [RECIPIENT_UUID], baseUrl);
    const modPlayer = lookupMod.players[RECIPIENT_UUID];
    assert.ok(modPlayer);
    const modCape = modPlayer.equippedCosmetics.find((c) => c.id === animCape.id);
    assert.ok(modCape);
    assert.equal(modCape.isAnimated, true);
    assert.ok(modCape.animationSpriteUrl || modCape.textureUrl);

    const publicProfile = await getPublicPlayerProfile(db, RECIPIENT_UUID, baseUrl);
    assert.ok(publicProfile);
    const pubCape = publicProfile.equippedCosmetics.find((c) => c.id === animCape.id);
    assert.ok(pubCape);
    assert.equal(pubCape.isAnimated, true);
    assert.ok(pubCape.animationSpriteUrl || pubCape.textureUrl);
    assert.equal(pubCape.animationMetadata?.frameCount, 4);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.close();
  }
});
