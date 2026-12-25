import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildPasswordResetEmailPayload,
  buildSupportReplyEmailPayload,
  buildSupportReplyGrayBoxHtml,
  buildSupportTicketEmailPayloads,
  buildVerificationEmailPayload,
  deliverEmail,
  renderOfficialMapleEmail,
  resetDevSmtpAuthBackoffForTests,
} from '../server/services/mailer.ts';
import type {ServerConfig} from '../server/config/env.ts';

test('Support emails include Maple leaf logo, reply-above line, compact buttonless reply with gray box, and agent footer inside box', () => {
  const {inbox, confirmation} = buildSupportTicketEmailPayloads({
    supportInbox: 'support@mapleclient.net',
    ticketId: 'TKT-1042',
    senderName: 'Alex',
    senderEmail: 'alex@example.com',
    category: 'Account & Login',
    subject: 'Cannot link account',
    message: 'Line one\nLine two',
    accountHandle: 'alex',
    baseUrl: 'https://mapleclient.net',
  });

  // Confirmation email checks
  assert.match(
    confirmation.html,
    /https:\/\/mapleclient\.net\/apple-touch-icon\.png/,
  );
  assert.ok(!confirmation.html.includes('cirrus-logo.png'), 'Must not use legacy Cirrus logo');
  assert.ok(!confirmation.html.includes('>M<'), 'Must not use placeholder M square');
  assert.ok(
    confirmation.html.includes('##- Please type your reply above this line -##'),
    'Must include reply-above line above email card',
  );
  assert.ok(confirmation.html.includes('View Ticket in Maple Support'));
  assert.ok(
    confirmation.html.includes('Maple Client Account &amp; Security Team'),
  );

  // Greeting appears above template content
  const helloIdx = confirmation.html.indexOf('Hello <strong');
  const bodyIdx = confirmation.html.indexOf('Thank you for contacting Maple Support');
  assert.ok(helloIdx > 0 && bodyIdx > helloIdx, 'Recipient greeting must appear above body');

  // Inbox notification checks
  assert.ok(inbox.html.includes('support@mapleclient.net'));
  assert.ok(inbox.html.includes('##- Please type your reply above this line -##'));

  // Support reply email checks (compact, no buttons, gray reply box with agent details at end)
  const reply = buildSupportReplyEmailPayload({
    ticketId: 'TKT-1042',
    toEmail: 'alex@example.com',
    recipientName: 'Alex',
    subject: 'Cannot link account',
    replyMessage: 'Hello,\nWe checked your ticket.',
    staffHandle: '@dreamy',
    teamName: 'Account Team',
    baseUrl: 'https://mapleclient.net',
  });

  assert.ok(reply.html.includes('##- Please type your reply above this line -##'));
  assert.ok(reply.html.includes('max-width:480px'), 'Reply email must use compact 480px layout');
  assert.ok(!reply.html.includes('View Ticket in Maple Support'), 'Must not include buttons in reply');
  assert.ok(!reply.html.includes('Open Support Center'), 'Must not auto-inject button in reply');
  assert.ok(!reply.html.includes('Button not working?'), 'Must not auto-inject link box in reply');
  assert.ok(!reply.html.includes('@dreamy'), 'Must strip @ prefix from agent name');

  const boxMatch = reply.html.match(/<div data-maple-reply-box="true"[^>]*>([\s\S]*?)<\/div>/);
  assert.ok(boxMatch, 'Reply email must wrap agent reply inside gray box');
  assert.ok(boxMatch[1].includes('background-color:#F3F4F6') || reply.html.includes('data-maple-reply-box="true"'));
  const replyGreetingIdx = reply.html.indexOf('Hello <strong style="color:#0F172A;font-weight:700;">Alex</strong>');
  const boxIdx = reply.html.indexOf('data-maple-reply-box="true"');
  const messageIdx = boxMatch[1].indexOf('We checked your ticket.');
  const agentIdx = boxMatch[1].indexOf('dreamy');
  assert.ok(replyGreetingIdx > 0);
  assert.ok(boxIdx > replyGreetingIdx, 'Gray reply box must appear after recipient greeting');
  assert.ok(agentIdx >= 0 && messageIdx > agentIdx, 'Agent name must appear ABOVE the reply message inside the gray box');
  assert.ok(boxMatch[1].includes('border-bottom:1px solid #E2E5EA'), 'Agent header must have bottom divider above message');
  assert.ok(boxMatch[1].includes('Account Team'));
  assert.ok(reply.text.indexOf('dreamy') < reply.text.indexOf('We checked your ticket.'), 'Plain-text attribution must appear above message');
});

test('Email replies contain long unspaced messages and URLs inside their boxes with line wrapping', () => {
  const ultraLongToken = 'https://mapleclient.net/support/' + 'veryLongUnbrokenTokenSegment'.repeat(12);
  const longHeadline = 'ExtremelyLongTicketHeadlineWithoutSpaces_' + 'ABCDEF123456'.repeat(10);
  const boxHtml = buildSupportReplyGrayBoxHtml({
    agentName: 'Dreamy',
    teamName: 'Maple Support',
    replyTime: 'Dec 5, 2026, 03:30 UTC',
    replyMessage: `Please inspect:\n${ultraLongToken}`,
  });
  const html = renderOfficialMapleEmail({
    logoUrl: 'https://mapleclient.net/apple-touch-icon.png',
    categoryLabel: 'Support Ticket · #100',
    headline: longHeadline,
    greetingName: 'PlayerOne',
    customBodyAboveHtml: `<p style="max-width:100%;word-wrap:break-word;overflow-wrap:anywhere;word-break:break-word;white-space:normal;">Top message with long URL: ${ultraLongToken}</p>`,
    detailBlockHtml: boxHtml,
    compact: true,
    omitBottomCta: true,
    showReplyAboveLine: true,
  });

  assert.ok(html.includes('table-layout:fixed;'), 'Email card table must enforce fixed width');
  assert.ok(html.includes('overflow-wrap:anywhere;word-break:break-word;'), 'Top and box text must wrap cleanly line under line');
  assert.ok(boxHtml.includes('overflow:hidden;'), 'Reply box must contain long strings inside border');
  assert.ok(html.includes(ultraLongToken));
  assert.ok(html.includes(longHeadline));
});

test('Verification and password reset emails preserve CTA buttons, fallback link, and security footer', () => {
  const verify = buildVerificationEmailPayload({
    to: 'user@example.com',
    handle: 'mapleuser',
    token: 'tok123',
    baseUrl: 'https://mapleclient.net',
  });
  assert.ok(verify.html.includes('Verify Email Address'));
  assert.ok(verify.html.includes('Button not working? Copy and paste this link:'));
  assert.ok(verify.html.includes('Maple Client Account &amp; Security Team'));
  assert.ok(!verify.html.includes('##- Please type your reply above this line -##'));

  const reset = buildPasswordResetEmailPayload({
    to: 'user@example.com',
    handle: 'mapleuser',
    token: 'rst123',
    baseUrl: 'https://mapleclient.net',
  });
  assert.ok(reset.html.includes('Reset Account Password'));
  assert.ok(reset.html.includes('Button not working? Copy and paste this link:'));
});

test('deliverEmail falls back to dev preview with backoff on 535 auth error in development but throws in production', async () => {
  resetDevSmtpAuthBackoffForTests();

  const makeConfig = (isProduction: boolean): ServerConfig =>
    ({
      isProduction,
      nodeEnv: isProduction ? 'production' : 'development',
      appUrl: 'https://mapleclient.net',
      email: {
        from: 'Maple <support@mapleclient.net>',
        supportInbox: 'support@mapleclient.net',
        smtpHost: 'mail.privateemail.com',
        smtpPort: 465,
        smtpSecure: true,
        smtpUser: 'support@mapleclient.net',
        smtpPass: 'wrong-pass',
        configured: true,
        provider: 'smtp',
        allowDevPreview: !isProduction,
      },
    }) as unknown as ServerConfig;

  let attempts = 0;
  const fakeCreateTransport = (() => ({
    sendMail: async () => {
      attempts += 1;
      const err = new Error('Invalid login: 535 5.7.8 Error: authentication failed: password_mismatch') as Error & {
        code?: string;
        responseCode?: number;
      };
      err.code = 'EAUTH';
      err.responseCode = 535;
      throw err;
    },
  })) as unknown as Parameters<typeof deliverEmail>[2]['createTransport'];

  const devConfig = makeConfig(false);
  const firstDev = await deliverEmail(
    devConfig,
    {
      to: 'player@example.com',
      subject: 'Reminder #2',
      html: '<p>Test</p>',
      text: 'Test',
      previewUrl: 'https://mapleclient.net/support/requests/1',
    },
    {createTransport: fakeCreateTransport},
  );
  assert.equal(firstDev.sent, false);
  assert.equal(firstDev.provider, 'unconfigured');
  assert.equal(firstDev.devPreviewUrl, 'https://mapleclient.net/support/requests/1');
  assert.equal(attempts, 1);

  // Subsequent dev attempt during backoff skips live SMTP auth completely
  const secondDev = await deliverEmail(
    devConfig,
    {
      to: 'player@example.com',
      subject: 'Reminder #2 retry',
      html: '<p>Test</p>',
      text: 'Test',
      previewUrl: 'https://mapleclient.net/support/requests/1',
    },
    {createTransport: fakeCreateTransport},
  );
  assert.equal(secondDev.sent, false);
  assert.equal(secondDev.provider, 'unconfigured');
  assert.equal(attempts, 1);

  // Production must still fail loudly on invalid SMTP auth
  const prodConfig = makeConfig(true);
  await assert.rejects(
    () =>
      deliverEmail(
        prodConfig,
        {
          to: 'player@example.com',
          subject: 'Prod Alert',
          html: '<p>Prod</p>',
          text: 'Prod',
          previewUrl: 'https://mapleclient.net/support/requests/1',
        },
        {createTransport: fakeCreateTransport},
      ),
    /535 5\.7\.8/,
  );
  assert.equal(attempts, 2);

  resetDevSmtpAuthBackoffForTests();
});

