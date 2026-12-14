import assert from 'node:assert/strict';
import fs from 'node:fs';
import type {AddressInfo} from 'node:net';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import {createMapleApp} from '../server.ts';
import type {ServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {runMigrations} from '../server/db/migrations.ts';
import {registerFeedbackRoutes} from '../server/routes/feedbackRoutes.ts';
import {resolveOfficialMapleIcon} from '../shared/mapleIcons.ts';
import {UNINSTALL_FEEDBACK_REASONS} from '../shared/uninstallFeedback.ts';
import {resolveLinkPreviewForPath} from '../src/config/linkPreview.ts';
import {buildPath, parseLocation} from '../src/lib/router.ts';

function buildTestConfig(): ServerConfig {
  return {
    port: 0,
    nodeEnv: 'test',
    isProduction: false,
    appUrl: 'http://127.0.0.1:3000',
    sessionSecret: 'maple-uninstall-identity-session-secret-0123456789abcdef0123456789ab',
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
      adminPasscode: 'uninstall-staff-secret-01',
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
  const res = await fetch(`${baseUrl}${pathJoin(routePath)}`, {...init, headers, redirect: 'manual'});
  jar.capture(res);
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    // non-json
  }
  return {status: res.status, ok: res.ok, json, text, headers: res.headers};
}

function pathJoin(routePath: string): string {
  return routePath.startsWith('/') ? routePath : `/${routePath}`;
}

test('Maple Unified Identity, Role Presentation, UUID Auth & Uninstall Feedback', async (t) => {
  await t.test('1. Primary Role uniquely controls Maple Icon color and +Maple Gold applies only to regular player', () => {
    const expectedColors: Record<string, string> = {
      owner: '#EF4444',
      manager: '#EF4444',
      admin: '#EF4444',
      development: '#3B82F6',
      head: '#EAB308',
      moderation: '#06B6D4',
      production: '#22C55E',
      creator: '#A855F7',
      partner: '#D946EF',
      booster: '#EC4899',
      player: '#F4F4F5',
    };

    for (const [roleId, colorHex] of Object.entries(expectedColors)) {
      const withoutPlus = resolveOfficialMapleIcon({primaryRoleId: roleId, isMaplePlus: false});
      assert.equal(withoutPlus.colorHex, colorHex, `Expected ${roleId} color ${colorHex}`);

      const withPlus = resolveOfficialMapleIcon({primaryRoleId: roleId, isMaplePlus: true});
      if (roleId === 'player') {
        assert.equal(withPlus.colorHex, '#EAB308');
        assert.equal(withPlus.source, 'maple_plus');
      } else {
        assert.equal(withPlus.colorHex, colorHex, `+Maple must never override ${roleId}`);
        assert.equal(withPlus.source, 'primary_role');
      }
    }
  });

  await t.test('2. Player-facing components hide internal role labels, remove __4p, and coordinate overlays', () => {
    const readSrc = (rel: string) => fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');

    const teamSrc = readSrc('src/components/TeamSection.tsx');
    assert.equal(teamSrc.includes('__4p'), false, '__4p must be completely removed from TeamSection.tsx');
    assert.equal(/\b(Owner|Manager|Admin)\b/.test(teamSrc), false, 'Public TeamSection must not render Owner/Manager/Admin labels');
    assert.ok(teamSrc.includes('<MapleAccountIcon'), 'TeamSection must show MapleAccountIcon before member names');

    const mapleBadgeSrc = readSrc('src/components/MaplePlusBadge.tsx');
    assert.ok(mapleBadgeSrc.includes('showRoleLabel = false'), 'MapleAccountIcon must default showRoleLabel to false');

    for (const playerFacingFile of [
      'src/pages/AccountPage.tsx',
      'src/pages/StorePage.tsx',
      'src/pages/LauncherHandoffPage.tsx',
      'src/components/Navbar.tsx',
    ]) {
      const content = readSrc(playerFacingFile);
      assert.equal(
        content.includes('roleTitle='),
        false,
        `${playerFacingFile} must not pass roleTitle in player-facing UI`,
      );
      assert.equal(
        content.includes('secondaryRoles'),
        false,
        `${playerFacingFile} must not expose secondaryRoles in player-facing UI`,
      );
    }

    // Staff interfaces explicitly opt into role labels for operational workflows
    const staffPageSrc = readSrc('src/pages/StaffPage.tsx');
    const staffRolesSrc = readSrc('src/components/staff/StaffRolesSection.tsx');
    assert.ok(staffPageSrc.includes('showRoleLabel'));
    assert.ok(staffRolesSrc.includes('roleTitle='));

    // Overlay coordination & non-overlapping z-index hierarchy
    const overlaySrc = readSrc('src/lib/overlayCoordination.ts');
    assert.ok(overlaySrc.includes('announceOverlayOpen'));
    assert.ok(overlaySrc.includes('subscribeOverlayClose'));
    for (const modalFile of [
      'src/components/MaplePlusModal.tsx',
      'src/components/ShardsModal.tsx',
      'src/components/ActionNoticeModal.tsx',
      'src/components/BackendActionModal.tsx',
    ]) {
      const modalSrc = readSrc(modalFile);
      assert.ok(modalSrc.includes('z-[90]'), `${modalFile} should use modal layer z-[90]`);
      assert.ok(modalSrc.includes("announceOverlayOpen('modal')"), `${modalFile} must announce modal open`);
    }
    const selectSrc = readSrc('src/components/MapleSelect.tsx');
    assert.ok(selectSrc.includes('z-[95]'));
    assert.ok(selectSrc.includes('openUpward'));
    const contextSrc = readSrc('src/components/MapleContextMenu.tsx');
    assert.ok(contextSrc.includes('z-[110]'));
  });

  await t.test('3. /feedback/uninstall router, metadata, and page UI contract', () => {
    const parsed = parseLocation('/feedback/uninstall', '');
    assert.equal(parsed.page, 'uninstall_feedback');
    assert.equal(buildPath('uninstall_feedback'), '/feedback/uninstall');

    const preview = resolveLinkPreviewForPath('/feedback/uninstall');
    assert.equal(preview.routeKey, 'uninstall_feedback');
    assert.equal(preview.canonicalPath, '/feedback/uninstall');
    assert.equal(preview.robots, 'noindex, nofollow');

    assert.equal(UNINSTALL_FEEDBACK_REASONS.length, 9);
    const expectedLabels = [
      'Performance issues',
      'Bugs or crashes',
      'Installation or update problems',
      'UI/design problems',
      'Missing features',
      'Social features not working as expected',
      'Compatibility problems',
      'I found another client',
      'Other',
    ];
    assert.deepEqual(
      UNINSTALL_FEEDBACK_REASONS.map((r) => r.label),
      expectedLabels,
    );

    const pageSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/pages/UninstallFeedbackPage.tsx'), 'utf8');
    assert.ok(pageSrc.includes("We're sorry to see you go."));
    assert.ok(pageSrc.includes('UNINSTALL_FEEDBACK_REASONS'));
    assert.ok(pageSrc.includes('Submit Feedback'));
    assert.ok(pageSrc.includes('Skip'));
    assert.ok(pageSrc.includes('sm:grid-cols-2'));
    assert.ok(pageSrc.includes('/api/v1/feedback/uninstall'));
  });

  await t.test('4. Minecraft UUID primary identity works without completed Maple Account while RBAC & spoofing protection hold', async () => {
    const cfg = buildTestConfig();
    const db = createDatabase(cfg);
    await runMigrations(db);

    const uuidOnlyPlayerUuid = '9999aaaabbbbccccddddeeeeffff0001';
    const uuidOnlyMcToken = 'mc-token-no-maple-account';
    const {app} = await createMapleApp({
      config: cfg,
      db,
      skipFrontend: true,
      minecraftFetch: async (_input, init) => {
        const auth = new Headers(init?.headers).get('Authorization') ?? '';
        if (auth === `Bearer ${uuidOnlyMcToken}`) {
          return new Response(
            JSON.stringify({id: uuidOnlyPlayerUuid, name: 'UuidOnlyPlayer', skins: []}),
            {status: 200, headers: {'Content-Type': 'application/json'}},
          );
        }
        return new Response(JSON.stringify({error: 'Unauthorized'}), {status: 401});
      },
    });

    const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

    try {
      // Unauthenticated spoofed UUID request must be rejected 401
      const unauthedIdentity = await fetch(`${url}/api/v1/client/identity?minecraftUuid=${uuidOnlyPlayerUuid}`);
      assert.equal(unauthedIdentity.status, 401);

      // Register regular player account and admin account on website for RBAC verification
      const adminJar = new CookieJar();
      assert.equal(
        (
          await apiFetch(url, adminJar, '/api/v1/auth/register', {
            method: 'POST',
            body: JSON.stringify({
              handle: 'RootAdmin',
              email: 'rootadmin@mapleclient.net',
              password: 'AdminPassword!123',
            }),
          })
        ).status,
        201,
      );

      const playerJar = new CookieJar();
      assert.equal(
        (
          await apiFetch(url, playerJar, '/api/v1/auth/register', {
            method: 'POST',
            body: JSON.stringify({
              handle: 'OrdinaryUser',
              email: 'ordinary@example.com',
              password: 'PlayerPassword!123',
            }),
          })
        ).status,
        201,
      );

      // Staff endpoints enforce 401/403 RBAC server-side
      assert.equal((await fetch(`${url}/api/v1/staff/feedback/uninstall`)).status, 401);
      assert.equal((await apiFetch(url, playerJar, '/api/v1/staff/feedback/uninstall')).status, 403);
      assert.equal((await apiFetch(url, playerJar, '/api/v1/staff/roles/search?q=a')).status, 403);
      assert.equal((await apiFetch(url, adminJar, '/api/v1/staff/feedback/uninstall')).status, 200);

      // Exchange Mojang MC token with ZERO Maple Website account
      const exchangeRes = await fetch(`${url}/api/v1/client/auth/exchange`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({minecraftAccessToken: uuidOnlyMcToken, deviceLabel: 'TestLauncher'}),
      });
      assert.equal(exchangeRes.status, 200);
      const exchangeBody = (await exchangeRes.json()) as {
        accessToken: string;
        snapshot: {minecraftUuid: string; accountId: string | null};
      };
      assert.equal(exchangeBody.snapshot.minecraftUuid, uuidOnlyPlayerUuid);
      assert.equal(exchangeBody.snapshot.accountId, null);

      // Admin grants Primary Role 'creator' AND Secondary Role 'booster' + Maple+ entitlement
      const setPrimary = await apiFetch(url, adminJar, `/api/v1/staff/roles/players/${uuidOnlyPlayerUuid}/primary`, {
        method: 'PUT',
        body: JSON.stringify({roleId: 'creator', reason: 'Creator tier'}),
      });
      assert.equal(setPrimary.status, 200);

      const addSecondary = await apiFetch(url, adminJar, `/api/v1/staff/roles/players/${uuidOnlyPlayerUuid}/secondary`, {
        method: 'POST',
        body: JSON.stringify({roleId: 'booster', reason: 'Booster secondary'}),
      });
      assert.equal(addSecondary.status, 201);

      // Game-related endpoints resolve from authenticated minecraftUuid WITHOUT requiring Maple Account
      const identityRes = await fetch(`${url}/api/v1/client/identity`, {
        headers: {Authorization: `Bearer ${exchangeBody.accessToken}`},
      });
      assert.equal(identityRes.status, 200);
      const identityJson = (await identityRes.json()) as {
        minecraftUuid: string;
        mapleIcon: {roleId: string; colorHex: string; source: string};
        primaryRole: {id: string};
        secondaryRoles: Array<{id: string; roleId: string}>;
      };
      assert.equal(identityJson.minecraftUuid, uuidOnlyPlayerUuid);
      assert.equal(identityJson.primaryRole.id, 'creator');
      assert.equal(identityJson.secondaryRoles.length, 1);
      assert.equal(identityJson.secondaryRoles[0].roleId, 'booster');
      // Secondary role MUST NOT override Maple Icon color (stays creator #A855F7)
      assert.equal(identityJson.mapleIcon.roleId, 'creator');
      assert.equal(identityJson.mapleIcon.colorHex, '#A855F7');
      assert.equal(identityJson.mapleIcon.source, 'primary_role');

      const playerRes = await fetch(`${url}/api/v1/client/player`, {
        headers: {Authorization: `Bearer ${exchangeBody.accessToken}`},
      });
      assert.equal(playerRes.status, 200);

      const socialFriendsRes = await fetch(`${url}/api/v1/client/social/friends`, {
        headers: {Authorization: `Bearer ${exchangeBody.accessToken}`},
      });
      assert.equal(socialFriendsRes.status, 200);

      // Scoped read-only mod token (mpl_md_*) also authenticates UUID-centric game reads
      const modMintRes = await fetch(`${url}/api/v1/client/auth/mod-token`, {
        method: 'POST',
        headers: {Authorization: `Bearer ${exchangeBody.accessToken}`},
      });
      assert.equal(modMintRes.status, 200);
      const modMintJson = (await modMintRes.json()) as {accessToken: string};
      assert.ok(modMintJson.accessToken.startsWith('mpl_md_'));

      const modIdentityRes = await fetch(`${url}/api/v1/client/identity`, {
        headers: {Authorization: `Bearer ${modMintJson.accessToken}`},
      });
      assert.equal(modIdentityRes.status, 200);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      await db.close();
    }
  });

  await t.test('5. Uninstall Feedback API: anonymous multi-select, skip, validation, zero-PII & rate limiting', async () => {
    const cfg = buildTestConfig();
    const db = createDatabase(cfg);
    await runMigrations(db);
    const {app} = await createMapleApp({config: cfg, db, skipFrontend: true});
    const srv = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const url = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

    try {
      // 1. Reasons endpoint matches shared source
      const reasonsRes = await fetch(`${url}/api/v1/feedback/uninstall/reasons`);
      assert.equal(reasonsRes.status, 200);
      const reasonsBody = (await reasonsRes.json()) as {reasons: typeof UNINSTALL_FEEDBACK_REASONS};
      assert.deepEqual(reasonsBody.reasons, UNINSTALL_FEEDBACK_REASONS);

      // 2. Reject invalid inputs cleanly
      const emptyReasons = await fetch(`${url}/api/v1/feedback/uninstall`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({reasons: [], skipped: false}),
      });
      assert.equal(emptyReasons.status, 400);

      const unknownReason = await fetch(`${url}/api/v1/feedback/uninstall`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({reasons: ['not_a_real_reason']}),
      });
      assert.equal(unknownReason.status, 400);

      const honeypotBlocked = await fetch(`${url}/api/v1/feedback/uninstall`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({reasons: ['other'], website: 'https://spam.example'}),
      });
      assert.equal(honeypotBlocked.status, 400);

      const tooLongDetails = await fetch(`${url}/api/v1/feedback/uninstall`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({reasons: ['other'], details: 'x'.repeat(1501)}),
      });
      assert.equal(tooLongDetails.status, 400);

      // 3. Anonymous submission (no cookie, no CSRF header, no auth token)
      const submitRes = await fetch(`${url}/api/v1/feedback/uninstall`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          reasons: ['performance_issues', 'bugs_or_crashes', 'performance_issues'],
          details: 'Frequent stutter in 1.21.11 lobby.',
          clientVersion: '1.21.11',
          launcherVersion: '2.4.0',
          osPlatform: 'Windows',
          source: 'uninstaller',
        }),
      });
      assert.equal(submitRes.status, 201);
      const submitJson = (await submitRes.json()) as {
        ok: boolean;
        id: string;
        skipped: boolean;
        reasons: string[];
        primaryReason: string;
      };
      assert.equal(submitJson.ok, true);
      assert.ok(submitJson.id.startsWith('ufb_'));
      assert.equal(submitJson.skipped, false);
      assert.deepEqual(submitJson.reasons, ['performance_issues', 'bugs_or_crashes']);
      assert.equal(submitJson.primaryReason, 'performance_issues');

      // 4. Skip submission succeeds cleanly
      const skipRes = await fetch(`${url}/api/v1/feedback/uninstall`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({skipped: true, source: 'uninstaller', osPlatform: 'macOS'}),
      });
      assert.equal(skipRes.status, 201);
      const skipJson = (await skipRes.json()) as {ok: boolean; skipped: boolean; reasons: string[]; primaryReason: string};
      assert.equal(skipJson.ok, true);
      assert.equal(skipJson.skipped, true);
      assert.deepEqual(skipJson.reasons, []);
      assert.equal(skipJson.primaryReason, 'skipped');

      // 5. Register Admin & verify analytics payload contains counts and zero PII
      const adminJar = new CookieJar();
      assert.equal(
        (
          await apiFetch(url, adminJar, '/api/v1/auth/register', {
            method: 'POST',
            body: JSON.stringify({
              handle: 'RootAdmin',
              email: 'rootadmin@mapleclient.net',
              password: 'AdminPassword!123',
            }),
          })
        ).status,
        201,
      );

      const analytics = await apiFetch(url, adminJar, '/api/v1/staff/feedback/uninstall');
      assert.equal(analytics.status, 200);
      const aJson = analytics.json as {
        totalResponses: number;
        submittedCount: number;
        skippedCount: number;
        reasonCounts: Array<{code: string; count: number}>;
        recentEntries: Array<Record<string, unknown>>;
      };
      assert.equal(aJson.totalResponses, 2);
      assert.equal(aJson.submittedCount, 1);
      assert.equal(aJson.skippedCount, 1);
      assert.equal(aJson.reasonCounts.find((r) => r.code === 'performance_issues')?.count, 1);
      assert.equal(aJson.reasonCounts.find((r) => r.code === 'bugs_or_crashes')?.count, 1);

      const entryKeys = new Set(Object.keys(aJson.recentEntries[0] ?? {}));
      for (const piiKey of ['email', 'ip', 'ipAddress', 'userId', 'minecraftUuid', 'username', 'handle']) {
        assert.equal(entryKeys.has(piiKey), false, `Feedback analytics must not store/expose PII field ${piiKey}`);
      }
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      await db.close();
    }

    // 6. Rate limiter enforcement (429 + Retry-After + X-RateLimit-*)
    const rlDb = createDatabase(cfg);
    await runMigrations(rlDb);
    const rlApp = express();
    rlApp.use(express.json());
    registerFeedbackRoutes(rlApp, {
      config: cfg,
      db: rlDb,
      csrfMiddleware: (_req, _res, next) => next(),
      rateLimitMaxRequests: 2,
      rateLimitWindowMs: 60_000,
    });
    const rlSrv = await new Promise<ReturnType<typeof rlApp.listen>>((resolve) => {
      const s = rlApp.listen(0, '127.0.0.1', () => resolve(s));
    });
    const rlUrl = `http://127.0.0.1:${(rlSrv.address() as AddressInfo).port}`;

    try {
      for (let i = 0; i < 2; i++) {
        const okRes = await fetch(`${rlUrl}/api/v1/feedback/uninstall`, {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({reasons: ['other']}),
        });
        assert.equal(okRes.status, 201);
        assert.equal(okRes.headers.get('x-ratelimit-limit'), '2');
      }

      const limitedRes = await fetch(`${rlUrl}/api/v1/feedback/uninstall`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({reasons: ['other']}),
      });
      assert.equal(limitedRes.status, 429);
      assert.ok(limitedRes.headers.get('retry-after'));
      assert.equal(limitedRes.headers.get('x-ratelimit-remaining'), '0');
      const limitedBody = (await limitedRes.json()) as {code: string};
      assert.equal(limitedBody.code, 'RATE_LIMITED');
    } finally {
      await new Promise<void>((resolve) => rlSrv.close(() => resolve()));
      await rlDb.close();
    }
  });
});
