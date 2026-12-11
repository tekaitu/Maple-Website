import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type {AddressInfo} from 'node:net';
import test from 'node:test';
import {createMapleApiApp} from '../server/app.ts';
import type {ServerConfig} from '../server/config/env.ts';
import {ensureMinecraftEntitlementRow} from '../server/services/accountRepo.ts';
import {computeTebexWebhookSignature} from '../server/services/tebexService.ts';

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
    // 1. Register user
    const jar = new CookieJar();
    const reg = await apiFetch(url, jar, '/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        handle: 'TebexBuyer',
        email: 'buyer@mapleclient.net',
        password: 'BuyerPass!23',
      }),
    });
    assert.equal(reg.status, 201);
    const userId = (reg.json.account as {id: string}).id;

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
