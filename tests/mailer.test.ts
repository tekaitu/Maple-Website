import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildPasswordResetEmailPayload,
  buildSupportReplyEmailPayload,
  buildSupportTicketEmailPayloads,
  buildVerificationEmailPayload,
} from '../server/services/mailer.ts';

test('Support emails include Maple leaf logo, reply-above line, agent above reply, no gray boxes, and no automatic button/footer', () => {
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
    /https:\/\/mapleclient\.net\/assets\/aistudio\/image_2026-11-23_185242642-removebg-preview_0f413fb0\.webp/,
  );
  assert.ok(!confirmation.html.includes('>M<'), 'Must not use placeholder M square');
  assert.ok(
    confirmation.html.includes('##- Please type your reply above this line -##'),
    'Must include reply-above line above email card',
  );
  assert.ok(!confirmation.html.includes('background-color:#F8FAFC'), 'Must not wrap text in gray box');
  assert.ok(!confirmation.html.includes('View Support Center'), 'Must not auto-inject button');
  assert.ok(
    !confirmation.html.includes('Button not working?'),
    'Must not auto-inject copy-paste link box',
  );
  assert.ok(
    !confirmation.html.includes('Maple Client Account &amp; Security Team'),
    'Must not auto-inject account boilerplate footer',
  );

  // Greeting appears above template content
  const helloIdx = confirmation.html.indexOf('Hello <strong');
  const bodyIdx = confirmation.html.indexOf('Thank you for contacting Maple Support');
  assert.ok(helloIdx > 0 && bodyIdx > helloIdx, 'Recipient greeting must appear above body');

  // Inbox notification checks
  assert.ok(!inbox.html.includes('background-color:#F8FAFC'), 'Inbox email must not use gray box');
  assert.ok(!inbox.html.includes('Button not working?'));

  // Support reply email checks
  const reply = buildSupportReplyEmailPayload({
    ticketId: 'TKT-1042',
    toEmail: 'alex@example.com',
    recipientName: 'Alex',
    subject: 'Cannot link account',
    replyMessage: 'Hello,\nWe checked your ticket.',
    staffHandle: 'dreamy',
    baseUrl: 'https://mapleclient.net',
  });

  assert.ok(reply.html.includes('##- Please type your reply above this line -##'));
  assert.ok(!reply.html.includes('Open Support Center'), 'Must not auto-inject button in reply');
  assert.ok(!reply.html.includes('Button not working?'), 'Must not auto-inject link box in reply');
  assert.ok(!reply.html.includes('background-color:#FFF7F2'), 'Reply message must not sit inside tinted box');
  assert.ok(!reply.html.includes('background-color:#F8FAFC'), 'Reply message must not sit inside gray box');

  // Agent name is above reply message context, and recipient greeting is above both
  const replyGreetingIdx = reply.html.indexOf('Hello <strong style="color:#0F172A;">Alex</strong>');
  const agentIdx = reply.html.indexOf('dreamy <span');
  const messageIdx = reply.html.indexOf('We checked your ticket.');
  assert.ok(replyGreetingIdx > 0);
  assert.ok(agentIdx > replyGreetingIdx, 'Agent name must appear after recipient greeting');
  assert.ok(messageIdx > agentIdx, 'Agent name must appear above reply message context');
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
