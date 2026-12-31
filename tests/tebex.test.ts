import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type {AddressInfo} from 'node:net';
import test from 'node:test';
import {createMapleApiApp} from '../server/app.ts';
import type {ServerConfig} from '../server/config/env.ts';
import {createSession, ensureMinecraftEntitlementRow} from '../server/services/accountRepo.ts';
import {computeTebexWebhookSignature} from '../server/services/tebexService.ts';
import {SESSION_COOKIE_NAME} from '../server/utils/cookies.ts';
import {encodePixelArtPngDataUri} from '../shared/bbmodel.ts';
import {createVerifiedMicrosoftUser} from './helpers/microsoftTestAuth.ts';

function buildTebexTestConfig(): ServerConfig {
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
      adminPasscode: 'staff-passcode-999',
    },
    tebex: {
      publicToken: 'pub_test_token',
      privateKey: 'priv_test_key',
      webhookSecret: 'whsec_test_secret_0123456789abcdef',
      apiBaseUrl: 'https://headless.tebex.io/api',
      verifyWebhookIp: false,
      packageMappings: {
        'bundle-1200': '700001',
        'maple-plus-3m': '700101',
      },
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
  header(): string {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }
}

async function apiFetch(baseUrl: string, jar: CookieJar | null, path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'maple-web');
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (jar) {
    const cookieHeader = jar.header();
    if (cookieHeader) headers.set('Cookie', cookieHeader);
  }
  const res = await fetch(`${baseUrl}${path}`, {...init, headers});
  if (jar) jar.capture(res);
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return {status: res.status, json};
}

test('Tebex Headless checkout, HMAC webhook verification, idempotent delivery, Maple+, and refunds', async () => {
  const cfg = buildTebexTestConfig();
  let lastCreatedCustom: Record<string, unknown> | null = null;
  let basketCounter = 0;

  const mockTebexFetch: typeof fetch = async (input, init) => {
    const urlStr = typeof input === 'string' ? input : input.toString();
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};

    if (urlStr.endsWith('/baskets')) {
      basketCounter += 1;
      lastCreatedCustom = (body.custom as Record<string, unknown>) ?? null;
      return new Response(
        JSON.stringify({
          data: {
            ident: `basket_ident_${basketCounter}`,
            links: {checkout: `https://checkout.tebex.io/checkout/basket_ident_${basketCounter}`},
          },
        }),
        {status: 200, headers: {'Content-Type': 'application/json'}},
      );
    }

    if (urlStr.includes('/baskets/') && urlStr.endsWith('/packages')) {
      return new Response(
        JSON.stringify({
          data: {
            ident: `basket_ident_${basketCounter}`,
            links: {checkout: `https://checkout.tebex.io/checkout/basket_ident_${basketCounter}`},
          },
        }),
        {status: 200, headers: {'Content-Type': 'application/json'}},
      );
    }

    return new Response(JSON.stringify({error: 'Unexpected Tebex mock URL'}), {status: 404});
  };

  const {app, db} = await createMapleApiApp({config: cfg, tebexFetch: mockTebexFetch});
  const srv = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

  try {
    // 1. Seed unlinked Microsoft user first so we verify checkout rejects unlinked accounts (403)
    const jar = new CookieJar();
    const userId = 'usr_tebex_buyer_1';
    const buyerNow = new Date().toISOString();
    await db.execute(
      `INSERT INTO maple_users (id, maple_short_id, handle, handle_lower, primary_email, primary_email_lower, email_verified, maple_account_completed, role, account_status, created_at, updated_at)
       VALUES ($1, 'MP-TBX01', 'TebexBuyer', 'tebexbuyer', 'buyer@mapleclient.net', 'buyer@mapleclient.net', 1, 1, 'player', 'active', $2, $2)`,
      [userId, buyerNow],
    );
    const buyerSess = await createSession(db, userId, {userAgent: 'test', ipAddress: '127.0.0.1'});
    jar.capture(new Response(null, {headers: {'set-cookie': `${SESSION_COOKIE_NAME}=${buyerSess.token}`}}));

    // 2. Store catalog shows configured packages
    const cat = await apiFetch(url, null, '/api/v1/store/catalog');
    assert.equal(cat.status, 200);
    assert.equal(cat.json.tebexCheckoutConfigured, true);
    assert.equal(
      (cat.json.productAvailability as Record<string, boolean>)['bundle-1200'],
      true,
    );
    assert.equal(
      (cat.json.productAvailability as Record<string, boolean>)['bundle-3000'],
      false,
    );

    // 3. Guest checkout denied (401); cross-user spoof denied (403)
    const guestChk = await apiFetch(url, null, '/api/v1/store/checkout', {
      method: 'POST',
      body: JSON.stringify({productId: 'bundle-1200'}),
    });
    assert.equal(guestChk.status, 401);

    const spoofChk = await apiFetch(url, jar, '/api/v1/store/checkout', {
      method: 'POST',
      body: JSON.stringify({productId: 'bundle-1200', userId: 'usr_someone_else'}),
    });
    assert.equal(spoofChk.status, 403);

    // Unlinked account checkout denied (403) until Minecraft Java Edition is verified
    const unlinkedChk = await apiFetch(url, jar, '/api/v1/store/checkout', {
      method: 'POST',
      body: JSON.stringify({productId: 'bundle-1200'}),
    });
    assert.equal(unlinkedChk.status, 403);

    // Link verified Minecraft UUID for TebexBuyer
    const mcUuid = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    const nowIso = new Date().toISOString();
    await ensureMinecraftEntitlementRow(db, {minecraftUuid: mcUuid, username: 'TebexBuyerMC'});
    await db.execute(
      `INSERT INTO linked_minecraft_identities (
         id, user_id, microsoft_subject, minecraft_uuid, current_username,
         skin_url, skin_variant, ownership_verified, verified_at, updated_at
       ) VALUES ($1, $2, $3, $4, 'TebexBuyerMC', '', 'classic', 1, $5, $5)`,
      ['mc_tebex_buyer', userId, 'msa_tebex_buyer', mcUuid, nowIso],
    );

    // 4. Valid Leaf's checkout creates Tebex session without crediting before webhook
    const chk = await apiFetch(url, jar, '/api/v1/store/checkout', {
      method: 'POST',
      body: JSON.stringify({productId: 'bundle-1200'}),
    });
    assert.equal(chk.status, 201);
    assert.match(String(chk.json.checkoutUrl), /^https:\/\/checkout\.tebex\.io\/checkout\//);
    assert.ok(lastCreatedCustom);

    const meBefore = await apiFetch(url, jar, '/api/v1/auth/me');
    assert.equal((meBefore.json.account as {shardsBalance: number}).shardsBalance, 0);

    // 5. Validation webhook responds with id
    const validationPayload = JSON.stringify({
      id: 'wh_val_1',
      type: 'validation.webhook',
      subject: {},
    });
    const valSig = computeTebexWebhookSignature(validationPayload, cfg.tebex.webhookSecret!);
    const valRes = await fetch(`${url}/api/webhooks/tebex`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'X-Signature': valSig},
      body: validationPayload,
    });
    assert.equal(valRes.status, 200);
    assert.deepEqual(await valRes.json(), {id: 'wh_val_1'});

    // 6. Invalid signature rejected (403)
    const completeBody = JSON.stringify({
      id: 'wh_pay_1',
      type: 'payment.completed',
      subject: {
        transaction_id: 'tbx-tx-1001',
        price: {amount: 7.0, currency: 'USD'},
        customer: {email: 'buyer@mapleclient.net'},
        payment_method: {name: 'Card'},
        custom: lastCreatedCustom,
        products: [{id: 700001, custom: lastCreatedCustom}],
      },
    });
    const badSigRes = await fetch(`${url}/api/webhooks/tebex`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'X-Signature': '0'.repeat(64)},
      body: completeBody,
    });
    assert.equal(badSigRes.status, 403);

    // 7. Valid payment.completed delivers 1200 Maple Leaf's once; duplicate replay ignored
    const validSig = computeTebexWebhookSignature(completeBody, cfg.tebex.webhookSecret!);
    const wh1 = await fetch(`${url}/api/webhooks/tebex`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'X-Signature': validSig},
      body: completeBody,
    });
    assert.equal(wh1.status, 200);

    const meAfterPay = await apiFetch(url, jar, '/api/v1/auth/me');
    assert.equal((meAfterPay.json.account as {shardsBalance: number}).shardsBalance, 1200);

    const whDup = await fetch(`${url}/api/webhooks/tebex`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'X-Signature': validSig},
      body: completeBody,
    });
    assert.equal(whDup.status, 200);

    // Replay with new webhook ID but same transaction ID also idempotent
    const dupTxBody = JSON.stringify({
      id: 'wh_pay_1_retry',
      type: 'payment.completed',
      subject: {
        transaction_id: 'tbx-tx-1001',
        price: {amount: 7.0, currency: 'USD'},
        custom: lastCreatedCustom,
        products: [{id: 700001, custom: lastCreatedCustom}],
      },
    });
    const whDupTx = await fetch(`${url}/api/webhooks/tebex`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Signature': computeTebexWebhookSignature(dupTxBody, cfg.tebex.webhookSecret!),
      },
      body: dupTxBody,
    });
    assert.equal(whDupTx.status, 200);
    const meAfterDup = await apiFetch(url, jar, '/api/v1/auth/me');
    assert.equal((meAfterDup.json.account as {shardsBalance: number}).shardsBalance, 1200);

    // 8. Refund reverses Leaf's cleanly
    const refundBody = JSON.stringify({
      id: 'wh_refund_1',
      type: 'payment.refunded',
      subject: {
        transaction_id: 'tbx-tx-1001',
        price: {amount: 7.0, currency: 'USD'},
      },
    });
    const whRefund = await fetch(`${url}/api/webhooks/tebex`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Signature': computeTebexWebhookSignature(refundBody, cfg.tebex.webhookSecret!),
      },
      body: refundBody,
    });
    assert.equal(whRefund.status, 200);
    const meAfterRefund = await apiFetch(url, jar, '/api/v1/auth/me');
    assert.equal((meAfterRefund.json.account as {shardsBalance: number}).shardsBalance, 0);

    // 9. Maple+ checkout + recurring-payment.started + ended revokes cleanly
    const plusChk = await apiFetch(url, jar, '/api/v1/store/checkout', {
      method: 'POST',
      body: JSON.stringify({productId: 'maple-plus-3m'}),
    });
    assert.equal(plusChk.status, 201);
    const plusCustom = lastCreatedCustom;
    assert.equal(plusCustom?.maple_user_id, userId);

    const recStartBody = JSON.stringify({
      id: 'wh_rec_start_1',
      type: 'recurring-payment.started',
      subject: {
        reference: 'tbx-rec-900',
        initial_payment: {
          transaction_id: 'tbx-tx-rec-1',
          price: {amount: 17.97, currency: 'USD'},
          customer: {email: 'buyer@mapleclient.net'},
          custom: plusCustom,
          products: [{id: 700101, custom: plusCustom}],
        },
      },
    });
    const recStartRes = await fetch(`${url}/api/webhooks/tebex`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Signature': computeTebexWebhookSignature(recStartBody, cfg.tebex.webhookSecret!),
      },
      body: recStartBody,
    });
    assert.equal(recStartRes.status, 200);

    const mePlus = await apiFetch(url, jar, '/api/v1/auth/me');
    const acctPlus = mePlus.json.account as {
      maplePlus: boolean;
      maplePlusActive: boolean;
      maplePlusPlanId: string | null;
    };
    assert.equal(acctPlus.maplePlus, true);
    assert.equal(acctPlus.maplePlusActive, true);
    assert.equal(acctPlus.maplePlusPlanId, '3m');

    const recEndBody = JSON.stringify({
      id: 'wh_rec_end_1',
      type: 'recurring-payment.ended',
      subject: {
        reference: 'tbx-rec-900',
      },
    });
    const recEndRes = await fetch(`${url}/api/webhooks/tebex`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Signature': computeTebexWebhookSignature(recEndBody, cfg.tebex.webhookSecret!),
      },
      body: recEndBody,
    });
    assert.equal(recEndRes.status, 200);

    const meEnded = await apiFetch(url, jar, '/api/v1/auth/me');
    const acctEnded = meEnded.json.account as {maplePlus: boolean; maplePlusActive: boolean};
    assert.equal(acctEnded.maplePlus, false);
    assert.equal(acctEnded.maplePlusActive, false);
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    await db.close();
  }
});

test('Store catalog exposes published cosmetics, bundles, purchasable badges, Tebex fulfillment, admin_grant separation, and zero secret leakage', async () => {
  const cfg = buildTebexTestConfig();
  let lastCreatedCustom: Record<string, unknown> | null = null;
  let basketCounter = 0;
  const mcUuid = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
  const buyerMcToken = 'mojang-buyer-token-2';

  const mockTebexFetch: typeof fetch = async (input, init) => {
    const urlStr = typeof input === 'string' ? input : input.toString();
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    if (urlStr.endsWith('/baskets')) {
      basketCounter += 1;
      lastCreatedCustom = (body.custom as Record<string, unknown>) ?? null;
      return new Response(
        JSON.stringify({
          data: {
            ident: `dyn_basket_${basketCounter}`,
            links: {checkout: `https://checkout.tebex.io/checkout/dyn_basket_${basketCounter}`},
          },
        }),
        {status: 200, headers: {'Content-Type': 'application/json'}},
      );
    }
    if (urlStr.includes('/baskets/') && urlStr.endsWith('/packages')) {
      return new Response(
        JSON.stringify({
          data: {
            ident: `dyn_basket_${basketCounter}`,
            links: {checkout: `https://checkout.tebex.io/checkout/dyn_basket_${basketCounter}`},
          },
        }),
        {status: 200, headers: {'Content-Type': 'application/json'}},
      );
    }
    return new Response(JSON.stringify({error: 'Unexpected Tebex URL'}), {status: 404});
  };

  const mockMinecraftFetch: typeof fetch = async (_input, init) => {
    const auth = new Headers(init?.headers).get('Authorization') ?? '';
    if (auth === `Bearer ${buyerMcToken}`) {
      return new Response(JSON.stringify({id: mcUuid, name: 'DynBuyerMC', skins: []}), {
        status: 200,
        headers: {'Content-Type': 'application/json'},
      });
    }
    return new Response(JSON.stringify({error: 'Unauthorized'}), {status: 401});
  };

  const {app, db} = await createMapleApiApp({
    config: cfg,
    tebexFetch: mockTebexFetch,
    minecraftFetch: mockMinecraftFetch,
  });
  const srv = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

  try {
    // Admin & Player setup via verified Microsoft/UUID fixtures
    const adminJar = new CookieJar();
    const adminUser = await createVerifiedMicrosoftUser(db, {
      handle: 'StoreAdmin',
      email: 'admin@mapleclient.net',
      role: 'admin',
    });
    adminJar.capture(new Response(null, {headers: {'set-cookie': adminUser.cookieHeader!}}));
    assert.equal(adminUser.role, 'admin');

    const playerJar = new CookieJar();
    const playerUser = await createVerifiedMicrosoftUser(db, {
      handle: 'DynBuyer',
      email: 'dynbuyer@mapleclient.net',
      minecraftUuid: mcUuid,
      minecraftUsername: 'DynBuyerMC',
      microsoftSubject: 'msa_dyn_buyer',
      role: 'player',
    });
    playerJar.capture(new Response(null, {headers: {'set-cookie': playerUser.cookieHeader!}}));
    const playerUserId = playerUser.userId;

    // 1. Staff creates a published .bbmodel cosmetic, an active cosmetic bundle, and a purchasable badge
    const bbmodel = {
      meta: {format_version: '4.10', model_format: 'free'},
      name: 'Sunset Cape',
      resolution: {width: 8, height: 8},
      textures: [
        {
          id: '0',
          name: 'sunset_cape.png',
          source: encodePixelArtPngDataUri(8, 8, () => [226, 83, 3, 255]),
        },
      ],
      elements: [
        {
          uuid: 'cube_cape',
          name: 'cape',
          type: 'cube',
          from: [-4, 0, -1],
          to: [4, 10, 1],
          origin: [0, 5, 0],
          faces: {north: {uv: [0, 0, 8, 8], texture: 0}},
        },
      ],
      outliner: ['cube_cape'],
    };
    const cosCreate = await apiFetch(url, adminJar, '/api/v1/staff/cosmetics', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Sunset Cape',
        category: 'cloaks',
        description: 'Warm sunset gradient cape.',
        priceShards: 1200,
        priceUsdCents: 699,
        tebexPackageId: '700201',
        bbmodel,
        isPublished: true,
      }),
    });
    assert.equal(cosCreate.status, 201);
    const createdCos = cosCreate.json.cosmetic as {
      id: string;
      textureUrl: string | null;
      modelUrl: string;
      modelSha256: string;
    };
    assert.ok(createdCos.textureUrl?.startsWith('http://127.0.0.1:3000/api/v1/client/cosmetics/'));

    const bundleCreate = await apiFetch(url, adminJar, '/api/v1/staff/cosmetic-bundles', {
      method: 'POST',
      body: JSON.stringify({
        id: 'sunset-bundle',
        name: 'Sunset Bundle',
        description: 'Includes Sunset Cape.',
        tebexPackageId: '700202',
        priceShards: 1500,
        priceUsdCents: 999,
        cosmeticIds: [createdCos.id],
        isActive: true,
      }),
    });
    assert.equal(bundleCreate.status, 201);

    const badgeCreate = await apiFetch(url, adminJar, '/api/v1/staff/badges/catalog', {
      method: 'POST',
      body: JSON.stringify({
        id: 'supporter_ember',
        name: 'Ember Supporter',
        category: 'purchasable',
        colorHex: '#E25303',
        colorToken: 'orange',
        iconKey: 'flame',
        imageDataUri: encodePixelArtPngDataUri(8, 8, () => [226, 83, 3, 255]),
        description: 'Purchasable supporter badge.',
        associationType: 'event',
        eventName: 'Ember Store Drop',
        availabilityCondition: 'Unlockable via Maple Store Tebex checkout.',
        tebexPackageId: '700203',
        priceShards: 0,
        priceUsdCents: 499,
        isPurchasable: true,
        isPublic: true,
        isPublished: true,
        priority: 85,
        isActive: true,
      }),
    });
    assert.equal(badgeCreate.status, 201);

    const eventBadgeCreate = await apiFetch(url, adminJar, '/api/v1/staff/badges/catalog', {
      method: 'POST',
      body: JSON.stringify({
        id: 'event_star_vip',
        name: 'Star Event VIP',
        category: 'event',
        colorHex: '#A855F7',
        colorToken: 'purple',
        iconKey: 'star',
        imageDataUri: encodePixelArtPngDataUri(8, 8, () => [168, 85, 247, 255]),
        description: 'Limited creator showcase event badge.',
        associationType: 'event',
        eventName: 'Creator Showcase 2026',
        availabilityCondition: 'Granted manually to Showcase participants.',
        isPurchasable: false,
        isPublic: true,
        isPublished: true,
        priority: 90,
        isActive: true,
      }),
    });
    assert.equal(eventBadgeCreate.status, 201);

    // 2. Verify /api/v1/store/catalog exposes bundles, purchasableBadges, and checkout availability
    const catRes = await apiFetch(url, null, '/api/v1/store/catalog');
    assert.equal(catRes.status, 200);
    const catBundles = catRes.json.cosmeticBundles as Array<{id: string; checkoutEnabled: boolean}>;
    const catBadges = catRes.json.purchasableBadges as Array<{id: string; checkoutEnabled: boolean}>;
    const avail = catRes.json.productAvailability as Record<string, boolean>;
    assert.equal(catBundles.find((b) => b.id === 'sunset-bundle')?.checkoutEnabled, true);
    assert.equal(catBadges.find((b) => b.id === 'supporter_ember')?.checkoutEnabled, true);
    assert.equal(avail[createdCos.id], true);
    assert.equal(avail['sunset-bundle'], true);
    assert.equal(avail['supporter_ember'], true);

    // 3. Verify Tebex checkout + webhook fulfills cosmetic bundle & purchasable badge
    const bundleChk = await apiFetch(url, playerJar, '/api/v1/store/checkout', {
      method: 'POST',
      body: JSON.stringify({productId: 'sunset-bundle'}),
    });
    assert.equal(bundleChk.status, 201);
    const bundleWhBody = JSON.stringify({
      id: 'wh_dyn_bundle_1',
      type: 'payment.completed',
      subject: {
        transaction_id: 'tbx-dyn-bundle-1',
        price: {amount: 9.99, currency: 'USD'},
        custom: lastCreatedCustom,
        products: [{id: 700202, custom: lastCreatedCustom}],
      },
    });
    const bundleWh = await fetch(`${url}/api/webhooks/tebex`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Signature': computeTebexWebhookSignature(bundleWhBody, cfg.tebex.webhookSecret!),
      },
      body: bundleWhBody,
    });
    assert.equal(bundleWh.status, 200);

    const badgeChk = await apiFetch(url, playerJar, '/api/v1/store/checkout', {
      method: 'POST',
      body: JSON.stringify({productId: 'supporter_ember'}),
    });
    assert.equal(badgeChk.status, 201);
    const badgeWhBody = JSON.stringify({
      id: 'wh_dyn_badge_1',
      type: 'payment.completed',
      subject: {
        transaction_id: 'tbx-dyn-badge-1',
        price: {amount: 4.99, currency: 'USD'},
        custom: lastCreatedCustom,
        products: [{id: 700203, custom: lastCreatedCustom}],
      },
    });
    const badgeWh = await fetch(`${url}/api/webhooks/tebex`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Signature': computeTebexWebhookSignature(badgeWhBody, cfg.tebex.webhookSecret!),
      },
      body: badgeWhBody,
    });
    assert.equal(badgeWh.status, 200);

    // 4. Grant an admin badge separately, refund Tebex bundle tx, and confirm admin grant survives
    const adminGrant = await apiFetch(url, adminJar, '/api/v1/staff/badges/grant', {
      method: 'POST',
      body: JSON.stringify({minecraftUuid: mcUuid, badgeId: 'event_star_vip'}),
    });
    assert.equal(adminGrant.status, 201);

    const refundBundleBody = JSON.stringify({
      id: 'wh_dyn_bundle_refund_1',
      type: 'payment.refunded',
      subject: {
        transaction_id: 'tbx-dyn-bundle-1',
        price: {amount: 9.99, currency: 'USD'},
      },
    });
    const refundBundleRes = await fetch(`${url}/api/webhooks/tebex`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Signature': computeTebexWebhookSignature(refundBundleBody, cfg.tebex.webhookSecret!),
      },
      body: refundBundleBody,
    });
    assert.equal(refundBundleRes.status, 200);

    const launcherLogin = await fetch(`${url}/api/v1/client/auth/exchange`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({minecraftAccessToken: buyerMcToken, deviceLabel: 'Test'}),
    });
    assert.equal(launcherLogin.status, 200);
    const accessToken = ((await launcherLogin.json()) as {accessToken: string}).accessToken;

    const badgesAuthRes = await fetch(`${url}/api/v1/client/badges`, {
      headers: {Authorization: `Bearer ${accessToken}`},
    });
    assert.equal(badgesAuthRes.status, 200);
    const badgesAuthJson = (await badgesAuthRes.json()) as {
      playerBadges: Array<{id: string; source: string}>;
    };
    assert.ok(
      badgesAuthJson.playerBadges.some(
        (b) => b.id === 'supporter_ember' && b.source === 'tebex',
      ),
    );
    assert.ok(
      badgesAuthJson.playerBadges.some(
        (b) => b.id === 'event_star_vip' && b.source === 'admin_grant',
      ),
    );

    const cosmeticsAuthRes = await fetch(`${url}/api/v1/client/cosmetics`, {
      headers: {Authorization: `Bearer ${accessToken}`},
    });
    const cosmeticsAuthJson = (await cosmeticsAuthRes.json()) as {
      ownedCosmetics: Array<{cosmeticId: string}>;
    };
    assert.equal(
      cosmeticsAuthJson.ownedCosmetics.some((c) => c.cosmeticId === createdCos.id),
      false,
    );

    // 5. Verify zero Tebex secrets leak in any public/launcher endpoint
    const txHistoryRes = await fetch(`${url}/api/v1/launcher/transactions`, {
      headers: {Authorization: `Bearer ${accessToken}`},
    });
    const configRes = await fetch(`${url}/api/v1/client/launcher/config`);
    const leakSample = JSON.stringify({
      catalog: catRes.json,
      cosmetics: cosmeticsAuthJson,
      badges: badgesAuthJson,
      config: await configRes.json(),
      tx: await txHistoryRes.json(),
    });
    assert.equal(leakSample.includes(cfg.tebex.privateKey!), false);
    assert.equal(leakSample.includes(cfg.tebex.webhookSecret!), false);
    assert.equal(leakSample.includes(cfg.tebex.publicToken!), false);
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    await db.close();
  }
});
