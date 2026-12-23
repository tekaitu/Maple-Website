import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {AddressInfo} from 'node:net';
import test from 'node:test';
import type {Request, Response} from 'express';
import {createMapleApiApp} from '../server/app.ts';
import {loadServerConfig, type ServerConfig} from '../server/config/env.ts';
import type {MapleDatabase} from '../server/db/client.ts';
import {createSession} from '../server/services/accountRepo.ts';
import {
  clearAuthCookie,
  isOriginAllowed,
  OAUTH_BIND_COOKIE_NAME,
  resolveTrustedBaseUrl,
  SESSION_COOKIE_NAME,
  setAuthCookie,
} from '../server/utils/cookies.ts';
import {injectLinkPreviewIntoHtml} from '../server/utils/linkPreview.ts';
import {
  classifyPanelDomainPagePath,
  classifyStoreDomainPagePath,
  classifySupportDomainPagePath,
  isAllowedMapleHostname,
  isBlockedPanelApiPath,
  isBlockedStoreApiPath,
  isBlockedSupportApiPath,
  isPanelHostname,
  isStoreHostname,
  isSupportHostname,
  resolveMapleSurface,
  resolveOldPanelRedirectUrl,
  resolveOldStoreRedirectUrl,
  resolveOldSupportRedirectUrl,
} from '../shared/storeSurface.ts';
import {resolveLinkPreviewForPath} from '../src/config/linkPreview.ts';
import {buildPath, buildSupportPath, normalizeSafeReturnTo, parseLocation} from '../src/lib/router.ts';

async function createTestUserSession(
  db: MapleDatabase,
  input: {handle: string; email: string; role: 'user' | 'moderator' | 'staff' | 'admin'},
): Promise<{userId: string; sessionToken: string}> {
  const userId = `usr_${input.handle}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const now = new Date().toISOString();
  await db.execute(
    `INSERT INTO maple_users (id, handle, handle_lower, primary_email, primary_email_lower, email_verified, maple_account_completed, maple_account_completed_at, role, account_status, beta_access, shards_balance, pending_shards_balance, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, 1, 1, $6, $7, 'active', 0, 0, 0, $6, $6)`,
    [
      userId,
      input.handle,
      input.handle.toLowerCase(),
      input.email,
      input.email.toLowerCase(),
      now,
      input.role,
    ],
  );
  const {token} = await createSession(db, userId, {userAgent: 'test-suite', ipAddress: '127.0.0.1'});
  return {userId, sessionToken: token};
}

function makeTempDbPath(): {dir: string; sqlitePath: string} {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maple-subdomain-sep-'));
  return {dir, sqlitePath: path.join(dir, 'test.sqlite')};
}

function makeTestConfig(sqlitePath: string, overrides: Partial<ServerConfig> = {}): ServerConfig {
  const base = loadServerConfig();
  return {
    ...base,
    port: 0,
    nodeEnv: 'test',
    isProduction: true,
    isVercel: false,
    vercelEnv: null,
    databaseRequired: false,
    appUrl: 'https://mapleclient.net',
    storeUrl: 'https://store.mapleclient.net',
    storeHosts: ['store.mapleclient.net'],
    panelUrl: 'https://panel.mapleclient.net',
    panelHosts: ['panel.mapleclient.net'],
    supportUrl: 'https://support.mapleclient.net',
    supportHosts: ['support.mapleclient.net'],
    allowedOriginHosts: [
      'mapleclient.net',
      'www.mapleclient.net',
      'store.mapleclient.net',
      'panel.mapleclient.net',
      'support.mapleclient.net',
    ],
    sessionSecret: 'maple-subdomain-separation-secret-0123456789abcdef0123456789',
    sessionSecretEphemeral: false,
    databaseUrl: null,
    databaseSsl: false,
    sqlitePath,
    ...overrides,
  };
}

function makeMockReq(
  headers: Record<string, string>,
  opts: {secure?: boolean; path?: string} = {},
): Request {
  return {
    headers,
    secure: opts.secure ?? true,
    path: opts.path ?? '/',
    protocol: opts.secure === false ? 'http' : 'https',
    get(name: string) {
      return headers[name.toLowerCase()];
    },
  } as unknown as Request;
}

function makeMockRes(): {res: Response; getCookies: () => string[]} {
  const headerMap = new Map<string, string | string[]>();
  const res = {
    getHeader(name: string) {
      return headerMap.get(name.toLowerCase());
    },
    setHeader(name: string, value: string | string[]) {
      headerMap.set(name.toLowerCase(), value);
    },
  } as unknown as Response;
  return {
    res,
    getCookies() {
      const val = headerMap.get('set-cookie');
      if (!val) return [];
      return Array.isArray(val) ? val : [val];
    },
  };
}

test('resolveMapleSurface detects all 4 Maple domains and rejects spoofing', () => {
  assert.equal(resolveMapleSurface('mapleclient.net'), 'main');
  assert.equal(resolveMapleSurface('www.mapleclient.net'), 'main');
  assert.equal(resolveMapleSurface('store.mapleclient.net'), 'store');
  assert.equal(resolveMapleSurface('panel.mapleclient.net'), 'panel');
  assert.equal(resolveMapleSurface('support.mapleclient.net'), 'support');
  assert.equal(resolveMapleSurface('PANEL.MAPLECLIENT.NET:443'), 'panel');
  assert.equal(resolveMapleSurface('SUPPORT.MAPLECLIENT.NET'), 'support');

  // Local dev hosts only when includeLocalDev is true
  assert.equal(resolveMapleSurface('panel.localhost', {includeLocalDev: false}), 'main');
  assert.equal(resolveMapleSurface('panel.localhost', {includeLocalDev: true}), 'panel');
  assert.equal(resolveMapleSurface('support.localhost', {includeLocalDev: true}), 'support');
  assert.equal(resolveMapleSurface('store.localhost', {includeLocalDev: true}), 'store');
  assert.equal(
    resolveMapleSurface('localhost', {includeLocalDev: true, surfaceHint: 'panel'}),
    'panel',
  );
  assert.equal(
    resolveMapleSurface('localhost', {includeLocalDev: true, surfaceHint: 'support'}),
    'support',
  );

  // Spoofed hosts must never match
  assert.equal(isPanelHostname('panel.mapleclient.net.evil.example'), false);
  assert.equal(isSupportHostname('support.mapleclient.net.evil.example'), false);
  assert.equal(isStoreHostname('store.mapleclient.net.evil.example'), false);
  assert.equal(isAllowedMapleHostname('panel.mapleclient.net', {isProduction: true}), true);
  assert.equal(isAllowedMapleHostname('support.mapleclient.net', {isProduction: true}), true);
  assert.equal(isAllowedMapleHostname('store.mapleclient.net', {isProduction: true}), true);
  assert.equal(isAllowedMapleHostname('evil.example', {isProduction: true}), false);
  assert.equal(isAllowedMapleHostname('panel.mapleclient.net.evil.example', {isProduction: true}), false);
});

test('legacy redirect helpers preserve deep links, query params, and reject unsafe input', () => {
  // Panel / Staff / Admin
  assert.equal(resolveOldPanelRedirectUrl('/panel'), 'https://panel.mapleclient.net/');
  assert.equal(resolveOldPanelRedirectUrl('/staff'), 'https://panel.mapleclient.net/');
  assert.equal(resolveOldPanelRedirectUrl('/admin'), 'https://panel.mapleclient.net/');
  assert.equal(
    resolveOldPanelRedirectUrl('/panel/users', '?tab=security&q=test'),
    'https://panel.mapleclient.net/users?tab=security&q=test',
  );
  assert.equal(
    resolveOldPanelRedirectUrl('/staff/moderation'),
    'https://panel.mapleclient.net/moderation',
  );
  assert.equal(resolveOldPanelRedirectUrl('/support'), null);
  assert.equal(resolveOldPanelRedirectUrl('/panel\r\nInjected: 1'), null);

  // Support
  assert.equal(resolveOldSupportRedirectUrl('/support'), 'https://support.mapleclient.net/');
  assert.equal(
    resolveOldSupportRedirectUrl('/support/requests/new', '?category=billing'),
    'https://support.mapleclient.net/requests/new?category=billing',
  );
  assert.equal(
    resolveOldSupportRedirectUrl('/support/requests/MPL-1234'),
    'https://support.mapleclient.net/requests/MPL-1234',
  );
  assert.equal(
    resolveOldSupportRedirectUrl('/support/articles/install-guide'),
    'https://support.mapleclient.net/articles/install-guide',
  );
  assert.equal(resolveOldSupportRedirectUrl('/support/agent'), 'https://support.mapleclient.net/agent');
  assert.equal(resolveOldSupportRedirectUrl('/support/admin'), 'https://support.mapleclient.net/admin');
  assert.equal(resolveOldSupportRedirectUrl('/store'), null);
  assert.equal(resolveOldSupportRedirectUrl('/support\\evil'), null);

  // Store regression
  assert.equal(resolveOldStoreRedirectUrl('/store'), 'https://store.mapleclient.net/');
  assert.equal(
    resolveOldStoreRedirectUrl('/store/item/winter-cloak', '?ref=home'),
    'https://store.mapleclient.net/item/winter-cloak?ref=home',
  );
  assert.equal(
    resolveOldStoreRedirectUrl('/store', '?checkout=returned&session=abc'),
    'https://store.mapleclient.net/checkout/return?session=abc',
  );
});

test('surface route parsing, building, classifiers, and returnTo validation work across all 4 surfaces', () => {
  // Panel surface
  assert.equal(parseLocation('/', '', {isPanelSurface: true}).page, 'staff');
  assert.equal(parseLocation('/staff', '', {isPanelSurface: true}).page, 'staff');
  assert.equal(parseLocation('/store', '', {isPanelSurface: true}).panelBlocked, 'redirect_store');
  assert.equal(parseLocation('/support', '', {isPanelSurface: true}).panelBlocked, 'redirect_support');
  assert.equal(parseLocation('/unknown-xyz', '', {isPanelSurface: true}).panelBlocked, 'not_found');
  assert.equal(buildPath('staff', 'overview', '', {isPanelSurface: true}), '/');
  assert.equal(classifyPanelDomainPagePath('/account'), 'allow');
  assert.equal(classifyPanelDomainPagePath('/feedback/uninstall'), 'redirect_main');

  // Support surface
  assert.equal(parseLocation('/', '', {isSupportSurface: true}).supportView, 'home');
  assert.equal(parseLocation('/requests/new', '', {isSupportSurface: true}).supportView, 'new_request');
  assert.equal(parseLocation('/requests', '', {isSupportSurface: true}).supportView, 'my_requests');
  assert.deepEqual(
    {
      view: parseLocation('/requests/MPL-42', '', {isSupportSurface: true}).supportView,
      id: parseLocation('/requests/MPL-42', '', {isSupportSurface: true}).supportTicketId,
    },
    {view: 'request_detail', id: 'MPL-42'},
  );
  assert.equal(
    parseLocation('/support/requests/MPL-99', '', {isSupportSurface: true}).supportTicketId,
    'MPL-99',
  );
  assert.equal(
    parseLocation('/articles/getting-started', '', {isSupportSurface: true}).supportArticleSlug,
    'getting-started',
  );
  assert.equal(parseLocation('/agent', '', {isSupportSurface: true}).supportView, 'agent');
  assert.equal(parseLocation('/admin', '', {isSupportSurface: true}).supportView, 'admin');
  assert.equal(parseLocation('/staff', '', {isSupportSurface: true}).supportBlocked, 'not_found');
  assert.equal(parseLocation('/panel', '', {isSupportSurface: true}).supportBlocked, 'not_found');
  assert.equal(parseLocation('/store', '', {isSupportSurface: true}).supportBlocked, 'redirect_store');
  assert.equal(buildSupportPath('requests/new', true), '/requests/new');
  assert.equal(buildSupportPath('', true), '/');
  assert.equal(classifySupportDomainPagePath('/requests'), 'allow');
  assert.equal(classifySupportDomainPagePath('/staff'), 'not_found');

  // Store surface regression
  assert.equal(classifyStoreDomainPagePath('/staff'), 'not_found');
  assert.equal(classifyStoreDomainPagePath('/support/agent'), 'not_found');
  assert.equal(classifyStoreDomainPagePath('/support'), 'redirect_main');

  // returnTo validation
  assert.equal(normalizeSafeReturnTo('https://panel.mapleclient.net/'), 'https://panel.mapleclient.net/');
  assert.equal(
    normalizeSafeReturnTo('https://support.mapleclient.net/requests/new'),
    'https://support.mapleclient.net/requests/new',
  );
  assert.equal(
    normalizeSafeReturnTo('https://store.mapleclient.net/shards'),
    'https://store.mapleclient.net/shards',
  );
  assert.equal(normalizeSafeReturnTo('https://evil.example/steal'), null);
  assert.equal(normalizeSafeReturnTo('//evil.example/steal'), null);
  assert.equal(normalizeSafeReturnTo('/requests/new'), '/requests/new');
  assert.equal(normalizeSafeReturnTo('/panel'), '/panel');
});

test('cookies, trusted base URL, and origin allowlist work across all 4 subdomains while keeping OAuth bind host-only', () => {
  const {dir, sqlitePath} = makeTempDbPath();
  try {
    const config = makeTestConfig(sqlitePath);
    for (const host of [
      'mapleclient.net',
      'store.mapleclient.net',
      'panel.mapleclient.net',
      'support.mapleclient.net',
    ]) {
      const req = makeMockReq({host, 'x-forwarded-proto': 'https'});
      const {res, getCookies} = makeMockRes();
      setAuthCookie(req, res, config, SESSION_COOKIE_NAME, 'tok_abc', 3600);
      const sessionCookie = getCookies().find((c) => c.includes('Domain=mapleclient.net'));
      assert.ok(sessionCookie, `Expected shared Domain=mapleclient.net cookie on ${host}`);
      assert.match(sessionCookie, /HttpOnly/i);
      assert.match(sessionCookie, /Secure/i);
      assert.match(sessionCookie, /SameSite=Lax/i);

      const oauthRes = makeMockRes();
      setAuthCookie(req, oauthRes.res, config, OAUTH_BIND_COOKIE_NAME, 'bind_123', 600);
      for (const cookie of oauthRes.getCookies()) {
        assert.doesNotMatch(cookie, /Domain=/i, `OAuth bind cookie must stay host-only on ${host}`);
      }

      const clearRes = makeMockRes();
      clearAuthCookie(req, clearRes.res, config, SESSION_COOKIE_NAME);
      assert.ok(clearRes.getCookies().some((c) => c.includes('Domain=mapleclient.net') && c.includes('Max-Age=0')));

      assert.equal(resolveTrustedBaseUrl(req, config), `https://${host}`);
      assert.equal(isOriginAllowed(`https://${host}`, req, config), true);
    }

    const req = makeMockReq({host: 'panel.mapleclient.net', 'x-forwarded-proto': 'https'});
    assert.equal(isOriginAllowed('https://evil.example', req, config), false);
    assert.equal(isOriginAllowed('http://support.mapleclient.net', req, config), false);
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
});

test('API path blocking helpers and HTML link preview injection isolate surfaces properly', () => {
  // Store
  assert.equal(isBlockedStoreApiPath('/api/v1/staff/overview'), true);
  assert.equal(isBlockedStoreApiPath('/api/v1/support/agent/tickets'), true);
  assert.equal(isBlockedStoreApiPath('/api/v1/store/catalog'), false);

  // Panel
  assert.equal(isBlockedPanelApiPath('/api/v1/staff/overview'), false);
  assert.equal(isBlockedPanelApiPath('/api/v1/support/admin/settings'), false);
  assert.equal(isBlockedPanelApiPath('/api/v1/discord/bot/ping'), true);
  assert.equal(isBlockedPanelApiPath('/api/v1/launcher/status'), true);
  assert.equal(isBlockedPanelApiPath('/api/v1/client/status'), true);
  assert.equal(isBlockedPanelApiPath('/api/webhooks/tebex'), true);

  // Support
  assert.equal(isBlockedSupportApiPath('/api/v1/support/config'), false);
  assert.equal(isBlockedSupportApiPath('/api/v1/support/requests'), false);
  assert.equal(isBlockedSupportApiPath('/api/v1/staff/overview'), true);
  assert.equal(isBlockedSupportApiPath('/api/v1/launcher/status'), true);
  assert.equal(isBlockedSupportApiPath('/api/v1/client/status'), true);
  assert.equal(isBlockedSupportApiPath('/api/webhooks/tebex'), true);

  const baseHtml = '<html><head><title>Old</title></head><body></body></html>';
  const panelHtml = injectLinkPreviewIntoHtml(
    baseHtml,
    makeMockReq({host: 'panel.mapleclient.net', 'x-forwarded-proto': 'https'}, {path: '/'}),
  );
  assert.match(panelHtml, /Maple Panel — Staff Console/);
  assert.match(panelHtml, /content="noindex, nofollow"/);
  assert.match(panelHtml, /property="og:site_name" content="Maple Panel"/);

  const supportHtml = injectLinkPreviewIntoHtml(
    baseHtml,
    makeMockReq({host: 'support.mapleclient.net', 'x-forwarded-proto': 'https'}, {path: '/requests/new'}),
  );
  assert.match(supportHtml, /Submit a Request — Maple Support/);
  assert.match(supportHtml, /property="og:site_name" content="Maple Support"/);
  assert.equal(resolveLinkPreviewForPath('/requests', {isSupportSurface: true}).robots, 'noindex, nofollow');
});

test('Express app enforces subdomain API isolation, staff RBAC, ticket ownership, CORS, and CSRF', async () => {
  const {dir, sqlitePath} = makeTempDbPath();
  const config = makeTestConfig(sqlitePath);
  const {app, db} = await createMapleApiApp({config});
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const {port} = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const userA = await createTestUserSession(db, {
      handle: 'usera',
      email: 'usera@example.com',
      role: 'user',
    });
    const userB = await createTestUserSession(db, {
      handle: 'userb',
      email: 'userb@example.com',
      role: 'user',
    });
    const staffUser = await createTestUserSession(db, {
      handle: 'staffop',
      email: 'staffop@example.com',
      role: 'admin',
    });

    // Health check exposes all 3 subdomain surfaces
    const healthRes = await fetch(`${baseUrl}/api/health`, {
      headers: {'x-forwarded-host': 'mapleclient.net', 'x-forwarded-proto': 'https'},
    });
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as Record<string, unknown>;
    assert.equal(health.storeSurfaceConfigured, true);
    assert.equal(health.panelSurfaceConfigured, true);
    assert.equal(health.supportSurfaceConfigured, true);

    // CORS allows Maple subdomains with credentials and blocks evil origins
    const corsOk = await fetch(`${baseUrl}/api/health`, {
      method: 'OPTIONS',
      headers: {
        'x-forwarded-host': 'panel.mapleclient.net',
        'x-forwarded-proto': 'https',
        origin: 'https://support.mapleclient.net',
      },
    });
    assert.equal(corsOk.status, 204);
    assert.equal(corsOk.headers.get('access-control-allow-origin'), 'https://support.mapleclient.net');
    assert.equal(corsOk.headers.get('access-control-allow-credentials'), 'true');

    const corsBad = await fetch(`${baseUrl}/api/health`, {
      method: 'OPTIONS',
      headers: {
        'x-forwarded-host': 'panel.mapleclient.net',
        'x-forwarded-proto': 'https',
        origin: 'https://evil.example',
      },
    });
    assert.equal(corsBad.status, 403);

    // Store isolation remains intact
    const storeStaff = await fetch(`${baseUrl}/api/v1/staff/overview`, {
      headers: {'x-forwarded-host': 'store.mapleclient.net', 'x-forwarded-proto': 'https'},
    });
    assert.equal(storeStaff.status, 404);
    const storeCatalog = await fetch(`${baseUrl}/api/v1/store/catalog`, {
      headers: {'x-forwarded-host': 'store.mapleclient.net', 'x-forwarded-proto': 'https'},
    });
    assert.equal(storeCatalog.status, 200);

    // Panel isolation blocks launcher/bot/client/webhook endpoints
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/launcher/status`, {
          headers: {'x-forwarded-host': 'panel.mapleclient.net', 'x-forwarded-proto': 'https'},
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/discord/bot/ping`, {
          headers: {'x-forwarded-host': 'panel.mapleclient.net', 'x-forwarded-proto': 'https'},
        })
      ).status,
      404,
    );

    // Panel RBAC: unauth -> 401, normal user -> 403, admin -> 200
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/staff/overview`, {
          headers: {'x-forwarded-host': 'panel.mapleclient.net', 'x-forwarded-proto': 'https'},
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/staff/overview`, {
          headers: {
            'x-forwarded-host': 'panel.mapleclient.net',
            'x-forwarded-proto': 'https',
            cookie: `${SESSION_COOKIE_NAME}=${userA.sessionToken}`,
          },
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/staff/overview`, {
          headers: {
            'x-forwarded-host': 'panel.mapleclient.net',
            'x-forwarded-proto': 'https',
            cookie: `${SESSION_COOKIE_NAME}=${staffUser.sessionToken}`,
          },
        })
      ).status,
      200,
    );

    // Support isolation blocks staff endpoints and exposes support config
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/staff/overview`, {
          headers: {'x-forwarded-host': 'support.mapleclient.net', 'x-forwarded-proto': 'https'},
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/support/config`, {
          headers: {'x-forwarded-host': 'support.mapleclient.net', 'x-forwarded-proto': 'https'},
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/support/requests`, {
          headers: {'x-forwarded-host': 'support.mapleclient.net', 'x-forwarded-proto': 'https'},
        })
      ).status,
      401,
    );

    // Support CSRF check rejects POST without X-Requested-With
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/support/requests`, {
          method: 'POST',
          headers: {
            'x-forwarded-host': 'support.mapleclient.net',
            'x-forwarded-proto': 'https',
            'content-type': 'application/json',
            origin: 'https://support.mapleclient.net',
            cookie: `${SESSION_COOKIE_NAME}=${userA.sessionToken}`,
          },
          body: JSON.stringify({subject: 'Test', description: 'Body'}),
        })
      ).status,
      403,
    );

    // Ticket ownership: User A creates a ticket, User B cannot view it
    const supportCfgRes = await fetch(`${baseUrl}/api/v1/support/config`, {
      headers: {'x-forwarded-host': 'support.mapleclient.net', 'x-forwarded-proto': 'https'},
    });
    const supportCfg = (await supportCfgRes.json()) as {
      categories?: Array<{id: string}>;
    };
    const categoryId = supportCfg.categories?.[0]?.id;
    const createRes = await fetch(`${baseUrl}/api/v1/support/requests`, {
      method: 'POST',
      headers: {
        'x-forwarded-host': 'support.mapleclient.net',
        'x-forwarded-proto': 'https',
        'content-type': 'application/json',
        origin: 'https://support.mapleclient.net',
        'x-requested-with': 'maple-web',
        cookie: `${SESSION_COOKIE_NAME}=${userA.sessionToken}`,
      },
      body: JSON.stringify({
        categoryId,
        subject: 'Subdomain separation test ticket',
        message: 'Testing ticket ownership enforcement across subdomains.',
      }),
    });
    if (createRes.status === 201) {
      const created = (await createRes.json()) as {ticket?: {ticketCode?: string}};
      const ticketCode = created.ticket?.ticketCode?.replace(/^#/, '');
      assert.ok(ticketCode);
      const userBGet = await fetch(`${baseUrl}/api/v1/support/requests/${encodeURIComponent(ticketCode)}`, {
        headers: {
          'x-forwarded-host': 'support.mapleclient.net',
          'x-forwarded-proto': 'https',
          cookie: `${SESSION_COOKIE_NAME}=${userB.sessionToken}`,
        },
      });
      assert.ok(userBGet.status === 403 || userBGet.status === 404);
      const userAGet = await fetch(`${baseUrl}/api/v1/support/requests/${encodeURIComponent(ticketCode)}`, {
        headers: {
          'x-forwarded-host': 'support.mapleclient.net',
          'x-forwarded-proto': 'https',
          cookie: `${SESSION_COOKIE_NAME}=${userA.sessionToken}`,
        },
      });
      assert.equal(userAGet.status, 200);
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.close();
    fs.rmSync(dir, {recursive: true, force: true});
  }
});
