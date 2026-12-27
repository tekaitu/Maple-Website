import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type {AddressInfo} from 'node:net';
import test from 'node:test';
import {createMapleApiApp} from '../server/app.ts';
import type {ServerConfig} from '../server/config/env.ts';
import {createSession} from '../server/services/accountRepo.ts';
import {SESSION_COOKIE_NAME} from '../server/utils/cookies.ts';
import {isFieldVisibleForContext, type PartnershipFormField, type PartnershipOrgSize} from '../shared/partnerships.ts';

function buildTestConfig(): ServerConfig {
  return {
    port: 0,
    nodeEnv: 'test',
    isProduction: false,
    appUrl: 'https://mapleclient.net',
    sessionSecret: 'partnerships-e2e-session-secret-0123456789abcdef0123456789',
    sessionSecretEphemeral: false,
    databaseUrl: null,
    databaseSsl: false,
    sqlitePath: ':memory:',
    discord: {
      clientId: 'test-discord',
      clientSecret: 'test-discord-secret',
      publicKey: null,
      redirectUri: 'https://mapleclient.net/api/auth/discord/callback',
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
      clientId: 'eacfd73b-93b5-4f1c-81ec-889620103c1f',
      clientSecret: 'test-ms-secret',
      redirectUri: 'https://mapleclient.net/api/auth/microsoft/callback',
      tenantId: 'consumers',
      scope: 'XboxLive.signin',
      configured: false,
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
      configured: false,
      provider: 'smtp',
      allowDevPreview: false,
    },
    staff: {
      emails: ['owner@mapleclient.net'],
      adminPasscode: 'partnerships-test-passcode',
    },
    tebex: {
      publicToken: null,
      privateKey: null,
      webhookSecret: null,
      apiBaseUrl: 'https://headless.tebex.io/api',
      verifyWebhookIp: true,
      packageMappings: {},
      configured: false,
      webhookConfigured: false,
    },
  };
}

async function seedUser(
  db: import('../server/db/client.ts').MapleDatabase,
  opts: {id: string; handle: string; email: string; role: 'player' | 'admin' | 'staff'},
) {
  const now = new Date().toISOString();
  await db.execute(
    `INSERT INTO maple_users (id, handle, handle_lower, primary_email, primary_email_lower, role, account_status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'active', $7, $7)`,
    [opts.id, opts.handle, opts.handle.toLowerCase(), opts.email, opts.email.toLowerCase(), opts.role, now],
  );
  const sess = await createSession(db, opts.id, {userAgent: 'node-test'});
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(sess.token)}`;
}

async function apiJson(
  baseUrl: string,
  path: string,
  opts: {
    method?: string;
    cookie?: string;
    partnerToken?: string;
    body?: unknown;
  } = {},
) {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Requested-With': 'maple-web',
  };
  if (opts.cookie) headers.Cookie = opts.cookie;
  if (opts.partnerToken) headers['X-Partnership-Token'] = opts.partnerToken;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    json = {};
  }
  return {status: res.status, headers: res.headers, json};
}

test('Maple Partnerships Hub E2E: lifecycle, 5 org types, negotiation, RBAC, isolation, privacy headers, and token hygiene', async () => {
  const cfg = buildTestConfig();
  const {app, db} = await createMapleApiApp({config: cfg});
  const srv = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;

  try {
    const ownerCookie = await seedUser(db, {
      id: 'usr_owner',
      handle: 'MapleOwner',
      email: 'owner@mapleclient.net',
      role: 'admin',
    });
    const reviewerCookie = await seedUser(db, {
      id: 'usr_reviewer',
      handle: 'MapleReviewer',
      email: 'reviewer@mapleclient.net',
      role: 'staff',
    });
    const regularUserCookie = await seedUser(db, {
      id: 'usr_player',
      handle: 'RegularPlayer',
      email: 'player@example.com',
      role: 'player',
    });

    // 1. Unauthorized regular users cannot access admin portal or endpoints.
    const unauthMe = await apiJson(baseUrl, '/api/v1/partnerships/admin/me');
    assert.equal(unauthMe.status, 401);
    const userMe = await apiJson(baseUrl, '/api/v1/partnerships/admin/me', {cookie: regularUserCookie});
    assert.equal(userMe.status, 403);

    // Privacy headers must be present on all partnership routes.
    assert.equal(unauthMe.headers.get('referrer-policy'), 'no-referrer');
    assert.match(unauthMe.headers.get('x-robots-tag') ?? '', /noindex/i);
    assert.match(unauthMe.headers.get('cache-control') ?? '', /no-store/i);

    // 2. Owner bootstraps access and assigns limited RBAC (view + submissions.review, NO approve).
    const ownerMe = await apiJson(baseUrl, '/api/v1/partnerships/admin/me', {cookie: ownerCookie});
    assert.equal(ownerMe.status, 200);
    assert.equal(ownerMe.json.isOwner, true);

    const assignRes = await apiJson(baseUrl, '/api/v1/partnerships/admin/permissions', {
      method: 'POST',
      cookie: ownerCookie,
      body: {
        userId: 'usr_reviewer',
        isOwner: false,
        permissions: ['partnerships.view', 'partnerships.submissions.review'],
      },
    });
    assert.equal(assignRes.status, 200);

    // 3. Create 5 distinct organization invitations (server, client, community, business, enterprise).
    const specs = [
      {organizationName: 'Small Horizon Server', orgTypeSlug: 'minecraft_server', orgSize: 'small', partnershipLevel: 'community_partner'},
      {organizationName: 'Velocity Client Suite', orgTypeSlug: 'minecraft_client', orgSize: 'large', partnershipLevel: 'strategic_partner'},
      {organizationName: 'Emerald Gaming Community', orgTypeSlug: 'gaming_community', orgSize: 'medium', partnershipLevel: 'community_partner'},
      {organizationName: 'CraftHost Studio', orgTypeSlug: 'small_business', orgSize: 'small', partnershipLevel: 'business_partner'},
      {organizationName: 'Apex Cloud Corp', orgTypeSlug: 'large_company', orgSize: 'enterprise', partnershipLevel: 'enterprise_partner'},
    ];

    const created: Array<{
      id: string;
      organizationId: string;
      proposalId: string;
      plaintextToken: string;
      orgTypeSlug: string;
    }> = [];

    for (const spec of specs) {
      const res = await apiJson(baseUrl, '/api/v1/partnerships/admin/invitations', {
        method: 'POST',
        cookie: ownerCookie,
        body: {
          ...spec,
          representativeName: 'Alex Rep',
          representativeEmail: 'rep@example.org',
          expiresInDays: 14,
        },
      });
      assert.equal(res.status, 201, `Failed creating ${spec.organizationName}: ${JSON.stringify(res.json)}`);
      const inv = res.json.invitation as Record<string, string>;
      created.push({
        id: inv.id,
        organizationId: inv.organizationId,
        proposalId: inv.proposalId,
        plaintextToken: String(res.json.plaintextToken),
        orgTypeSlug: spec.orgTypeSlug,
      });
    }

    const serverInv = created[0];
    const clientInv = created[1];
    const businessInv = created[3];
    const enterpriseInv = created[4];

    const getVisibleKeys = (portalJson: Record<string, unknown>, orgTypeSlug: string, orgSize: PartnershipOrgSize) =>
      ((portalJson.formTemplate as {fields: PartnershipFormField[]}).fields)
        .filter((f) => isFieldVisibleForContext(f, {orgTypeSlug, orgSize}))
        .map((f) => f.key);

    // 4. Verify tailored forms and proposals per org type & size.
    const serverPortal = await apiJson(baseUrl, `/api/v1/partnerships/invite/${serverInv.plaintextToken}`);
    assert.equal(serverPortal.status, 200);
    const serverFields = getVisibleKeys(serverPortal.json, 'minecraft_server', 'small');
    assert.ok(serverFields.includes('server_name'));
    assert.ok(!serverFields.includes('business_name'));
    assert.ok(!serverFields.includes('dedicated_infra_notes')); // hidden for small server

    const clientPortal = await apiJson(baseUrl, `/api/v1/partnerships/invite/${clientInv.plaintextToken}`);
    assert.equal(clientPortal.status, 200);
    const clientFields = getVisibleKeys(clientPortal.json, 'minecraft_client', 'large');
    assert.ok(clientFields.includes('client_name'));
    assert.ok(clientFields.includes('security_compliance_doc')); // visible for large client

    const bizPortal = await apiJson(baseUrl, `/api/v1/partnerships/invite/${businessInv.plaintextToken}`);
    assert.equal(bizPortal.status, 200);
    const bizFields = getVisibleKeys(bizPortal.json, 'small_business', 'small');
    assert.ok(bizFields.includes('business_name'));
    assert.ok(!bizFields.includes('company_deck')); // hidden for small business

    const entPortal = await apiJson(baseUrl, `/api/v1/partnerships/invite/${enterpriseInv.plaintextToken}`);
    assert.equal(entPortal.status, 200);
    const entFields = getVisibleKeys(entPortal.json, 'large_company', 'enterprise');
    assert.ok(entFields.includes('company_deck')); // visible for enterprise

    // 5. Partner saves draft then submits complete tailored form.
    const draftRes = await apiJson(baseUrl, '/api/v1/partnerships/invite/form', {
      method: 'POST',
      partnerToken: serverInv.plaintextToken,
      body: {isDraft: true, answers: {server_name: 'Small Horizon Draft'}},
    });
    assert.equal(draftRes.status, 200);

    const submitRes = await apiJson(baseUrl, '/api/v1/partnerships/invite/form', {
      method: 'POST',
      partnerToken: serverInv.plaintextToken,
      body: {
        isDraft: false,
        answers: {
          server_name: 'Small Horizon Server',
          supported_versions: ['1.21+'],
          active_player_range: '50–250',
          server_offer: 'Event hosting and feedback.',
          server_expectations: 'Listing placement review.',
          accuracy_confirm: true,
        },
      },
    });
    assert.equal(submitRes.status, 200);

    // 6. Partner requests proposal modification -> Reviewer responds -> Owner saves v2 revision.
    const reqChangeRes = await apiJson(baseUrl, '/api/v1/partnerships/invite/respond', {
      method: 'POST',
      partnerToken: serverInv.plaintextToken,
      body: {
        response: 'request_changes',
        sectionKey: 'deliverables',
        subject: 'Launch window adjustment',
        note: 'Can we shift launch check-in by two weeks?',
      },
    });
    assert.equal(reqChangeRes.status, 200);

    const negList = await apiJson(baseUrl, '/api/v1/partnerships/admin/negotiations', {cookie: reviewerCookie});
    assert.equal(negList.status, 200);
    const firstNeg = (negList.json.negotiations as Array<{id: string}>)[0];
    assert.ok(firstNeg);

    const negReply = await apiJson(baseUrl, '/api/v1/partnerships/admin/negotiations/respond', {
      method: 'POST',
      cookie: reviewerCookie,
      body: {
        invitationId: serverInv.id,
        negotiationId: firstNeg.id,
        resolutionStatus: 'accepted',
        body: 'Agreed — updating deliverables section in version 2.',
      },
    });
    assert.equal(negReply.status, 201);

    const propUpdate = await apiJson(baseUrl, `/api/v1/partnerships/admin/proposals/${serverInv.proposalId}`, {
      method: 'PUT',
      cookie: ownerCookie,
      body: {
        title: 'Small Horizon Collaboration Proposal',
        subtitle: 'Revised launch schedule',
        sections: (serverPortal.json.proposal as {sections: unknown[]}).sections,
        changeSummary: 'Shifted launch milestone by two weeks per partner request.',
      },
    });
    assert.equal(propUpdate.status, 200);
    assert.equal(propUpdate.json.currentVersion, 2);

    // 7. Partner accepts proposal -> MUST NOT activate partnership yet!
    const partnerAccept = await apiJson(baseUrl, '/api/v1/partnerships/invite/respond', {
      method: 'POST',
      partnerToken: serverInv.plaintextToken,
      body: {response: 'accept_for_review', note: 'Ready for Maple final approval.'},
    });
    assert.equal(partnerAccept.status, 200);

    const earlyWorkspace = await apiJson(baseUrl, '/api/v1/partnerships/workspace', {
      partnerToken: serverInv.plaintextToken,
    });
    assert.equal(earlyWorkspace.status, 403);
    assert.equal(earlyWorkspace.json.code, 'WORKSPACE_NOT_ACTIVE');

    // 8. Reviewer WITHOUT `partnerships.approve` MUST be denied approval.
    const deniedApprove = await apiJson(baseUrl, `/api/v1/partnerships/admin/invitations/${serverInv.id}/approve`, {
      method: 'POST',
      cookie: reviewerCookie,
      body: {},
    });
    assert.equal(deniedApprove.status, 403);

    // 9. Owner approves -> prepares agreement -> Partner accepts -> Maple accepts -> ACTIVE!
    const approveRes = await apiJson(baseUrl, `/api/v1/partnerships/admin/invitations/${serverInv.id}/approve`, {
      method: 'POST',
      cookie: ownerCookie,
      body: {signingMode: 'formal_acceptance'},
    });
    assert.equal(approveRes.status, 200);
    const agreementId = String(approveRes.json.agreementId);

    const partnerSign = await apiJson(baseUrl, '/api/v1/partnerships/invite/agreement/accept', {
      method: 'POST',
      partnerToken: serverInv.plaintextToken,
      body: {
        agreementId,
        signerName: 'Alex Rep',
        signerTitle: 'Owner',
        signerEmail: 'rep@example.org',
      },
    });
    assert.equal(partnerSign.status, 200);
    assert.equal(partnerSign.json.agreementCompleted, false);
    assert.equal(partnerSign.json.activePartnershipId, null);

    // Still not active until Maple counter-accepts
    const midWorkspace = await apiJson(baseUrl, '/api/v1/partnerships/workspace', {
      partnerToken: serverInv.plaintextToken,
    });
    assert.equal(midWorkspace.status, 403);

    const mapleSign = await apiJson(baseUrl, `/api/v1/partnerships/admin/agreements/${agreementId}/accept`, {
      method: 'POST',
      cookie: ownerCookie,
      body: {signerName: 'MapleOwner', signerTitle: 'Founder'},
    });
    assert.equal(mapleSign.status, 200);
    assert.equal(mapleSign.json.agreementCompleted, true);
    assert.ok(mapleSign.json.activePartnershipId);

    const liveWorkspace = await apiJson(baseUrl, '/api/v1/partnerships/workspace', {
      partnerToken: serverInv.plaintextToken,
    });
    assert.equal(liveWorkspace.status, 200);

    // 10. Cross-partner isolation: upload a confidential doc on clientInv; serverInv CANNOT download it.
    const confUpload = await apiJson(baseUrl, '/api/v1/partnerships/admin/documents', {
      method: 'POST',
      cookie: ownerCookie,
      body: {
        organizationId: clientInv.organizationId,
        title: 'Internal Risk Brief',
        fileName: 'brief.txt',
        mimeType: 'text/plain',
        contentBase64: Buffer.from('confidential internal notes').toString('base64'),
        visibility: 'confidential',
      },
    });
    assert.equal(confUpload.status, 201);
    const confDocId = String((confUpload.json.document as {id: string}).id);

    const crossDownload = await apiJson(baseUrl, `/api/v1/partnerships/documents/${confDocId}/download`, {
      partnerToken: serverInv.plaintextToken,
    });
    assert.equal(crossDownload.status, 403);

    // Reviewer without confidential document permission cannot download it either.
    const reviewerDownload = await apiJson(baseUrl, `/api/v1/partnerships/documents/${confDocId}/download`, {
      cookie: reviewerCookie,
    });
    assert.equal(reviewerDownload.status, 403);

    // 11. Revoked and expired tokens are strictly rejected.
    const revokeRes = await apiJson(baseUrl, `/api/v1/partnerships/admin/invitations/${businessInv.id}/revoke`, {
      method: 'POST',
      cookie: ownerCookie,
      body: {reason: 'Test revocation'},
    });
    assert.equal(revokeRes.status, 200);
    const revokedAccess = await apiJson(baseUrl, `/api/v1/partnerships/invite/${businessInv.plaintextToken}`);
    assert.equal(revokedAccess.status, 403);
    assert.equal(revokedAccess.json.code, 'INVITE_REVOKED');

    // Force-expire enterpriseInv
    await db.execute(
      `UPDATE maple_partnership_invitations SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = $1`,
      [enterpriseInv.id],
    );
    const expiredAccess = await apiJson(baseUrl, `/api/v1/partnerships/invite/${enterpriseInv.plaintextToken}`);
    assert.equal(expiredAccess.status, 410);
    assert.equal(expiredAccess.json.code, 'INVITE_EXPIRED');

    // 12. Audit logs and DB rows never contain plaintext invitation tokens.
    const logsRes = await apiJson(baseUrl, '/api/v1/partnerships/admin/audit-logs', {cookie: ownerCookie});
    assert.equal(logsRes.status, 200);
    const logsText = JSON.stringify(logsRes.json);
    for (const inv of created) {
      assert.equal(logsText.includes(inv.plaintextToken), false, 'Plaintext token leaked into audit log!');
      const stored = await db.queryOne<{token_hash: string}>(
        `SELECT token_hash FROM maple_partnership_invitations WHERE id = $1`,
        [inv.id],
      );
      const expectedHash = crypto.createHash('sha256').update(inv.plaintextToken).digest('hex');
      assert.equal(stored?.token_hash, expectedHash);
    }

    // 13. Real DB metrics reflect exact created counts (zero fabricated data).
    const ovRes = await apiJson(baseUrl, '/api/v1/partnerships/admin/overview', {cookie: ownerCookie});
    assert.equal(ovRes.status, 200);
    const metrics = ovRes.json.metrics as Record<string, number>;
    assert.equal(metrics.totalInvitations, 5);
    assert.equal(metrics.activePartnerships, 1);
    assert.equal(metrics.revokedInvitations, 1);
    assert.equal(metrics.expiredInvitations, 1);
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    await db.close();
  }
});
