import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyReplyFormat,
  renderRestrictedReplyEmailHtml,
} from '../shared/supportReplyFormat.ts';
import {buildSupportReplyGrayBoxHtml} from '../server/services/mailer.ts';
import {createDatabase} from '../server/db/client.ts';
import {runMigrations} from '../server/db/migrations.ts';
import {ensureSupportSeeded} from '../server/services/supportSeed.ts';
import {sendSupportTemplateEmail} from '../server/services/supportMailer.ts';
import type {ServerConfig} from '../server/config/env.ts';

function buildTestConfig(): ServerConfig {
  return {
    isProduction: false,
    nodeEnv: 'test',
    appUrl: 'http://127.0.0.1:3000',
    databaseUrl: null,
    databaseSsl: false,
    sqlitePath: ':memory:',
    email: {
      provider: 'smtp',
      from: 'Maple <support@mapleclient.net>',
      supportInbox: 'support@mapleclient.net',
      smtpHost: '',
      smtpPort: 587,
      smtpSecure: false,
      smtpUser: '',
      smtpPass: '',
      configured: false,
      allowDevPreview: false,
    },
  } as unknown as ServerConfig;
}

test('renderRestrictedReplyEmailHtml formats ONLY bold, italic, underline, lists, and code blocks with zero XSS', () => {
  const input = [
    'Please check **bold text**, *italic text*, _also italic_, and <u>underlined text</u>.',
    '',
    '- First bullet with **strong** item',
    '- Second bullet',
    '',
    '1. Step one with <u>underline</u>',
    '2. Step two',
    '',
    '```',
    '<script>alert(1)</script> **not bold inside code**',
    'maple-client --verify',
    '```',
    '',
    '# Not a heading',
    '[Not a link](https://evil.example)',
    '<img src=x onerror=alert(2)>',
    '<script>alert(3)</script>',
  ].join('\n');

  const html = renderRestrictedReplyEmailHtml(input);

  // Allowed formatting renders cleanly
  assert.ok(html.includes('<strong style="font-weight:700;color:#0F172A;">bold text</strong>'));
  assert.ok(html.includes('<em style="font-style:italic;">italic text</em>'));
  assert.ok(html.includes('<em style="font-style:italic;">also italic</em>'));
  assert.ok(html.includes('<u style="text-decoration:underline;text-underline-offset:2px;">underlined text</u>'));
  assert.ok(html.includes('<ul '));
  assert.ok(html.includes('<ol '));
  assert.ok(html.includes('<pre '));
  assert.ok(html.includes('maple-client --verify'));

  // Code block content is strictly escaped and does not apply bold
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt; **not bold inside code**'));

  // Disallowed constructs stay literal/escaped
  assert.ok(!html.includes('<h1'));
  assert.ok(html.includes('# Not a heading'));
  assert.ok(!html.includes('<a '));
  assert.ok(html.includes('[Not a link](https://evil.example)'));
  assert.ok(!html.includes('<img '));
  assert.ok(html.includes('&lt;img src=x onerror=alert(2)&gt;'));
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;alert(3)&lt;/script&gt;'));
});

test('applyReplyFormat handles bold, italic, underline, lists, and code blocks cleanly', () => {
  const b = applyReplyFormat('Hello world', 6, 11, 'bold');
  assert.equal(b.value, 'Hello **world**');

  // Toggle bold off when selection already includes delimiters
  const bOff = applyReplyFormat('Hello **world**', 6, 15, 'bold');
  assert.equal(bOff.value, 'Hello world');

  const it = applyReplyFormat('Hello world', 6, 11, 'italic');
  assert.equal(it.value, 'Hello *world*');

  const u = applyReplyFormat('Hello world', 6, 11, 'underline');
  assert.equal(u.value, 'Hello <u>world</u>');

  const ul = applyReplyFormat('Alpha\nBeta', 0, 10, 'bullet_list');
  assert.equal(ul.value, '- Alpha\n- Beta');

  const ol = applyReplyFormat('Alpha\nBeta', 0, 10, 'ordered_list');
  assert.equal(ol.value, '1. Alpha\n2. Beta');

  const cb = applyReplyFormat('echo hi', 0, 7, 'code_block');
  assert.equal(cb.value, '```\necho hi\n```');
});

test('buildSupportReplyGrayBoxHtml places agent header ABOVE formatted message with no nested div', () => {
  const box = buildSupportReplyGrayBoxHtml({
    agentName: 'AlexStaff',
    teamName: 'Technical Support',
    replyTime: 'Dec 24, 2026, 16:00 UTC',
    replyMessage: 'Check **these steps**:\n- Restart\n- Verify',
  });
  const headerIdx = box.indexOf('AlexStaff');
  const teamIdx = box.indexOf('Technical Support');
  const timeIdx = box.indexOf('Dec 24, 2026, 16:00 UTC');
  const msgIdx = box.indexOf('these steps');
  assert.ok(headerIdx > 0 && teamIdx > headerIdx && timeIdx > teamIdx);
  assert.ok(timeIdx < msgIdx, 'Timestamp must appear above reply message');
  assert.ok(box.includes('<ul '));
  // Ensure single outer div only so regex parsers match whole gray box
  assert.equal(box.split('<div ').length - 1, 1);
});

test('{{last_comment}} renders in ticket_created confirmation email while preserving CTA button', async () => {
  const cfg = buildTestConfig();
  const db = createDatabase(cfg);
  try {
    await runMigrations(db);
    await ensureSupportSeeded(db);

    await db.execute(
      `UPDATE support_email_templates
       SET body_template = $1
       WHERE template_key = 'ticket_created'`,
      [
        'Hello {{customer_name}},\n\nWe received your ticket {{ticket_id}}:\n\n{{last_comment}}\n\n{{button}}',
      ],
    );

    const res = await sendSupportTemplateEmail(db, cfg, {
      templateKey: 'ticket_created',
      ticketId: '#99',
      toEmail: 'player@example.com',
      recipientName: 'PlayerOne',
      variables: {
        ticket_id: '#99',
        ticket_subject: 'Need help',
        customer_name: 'PlayerOne',
        last_comment: 'My **launcher** fails with:\n- Error 42\n- Please help',
        reply_time: 'Dec 24, 2026, 16:05 UTC',
      },
      ctaLabel: 'View Ticket in Maple Support',
      ctaUrl: 'http://127.0.0.1:3000/support/requests/99',
    });

    const boxMatch = res.html.match(/<div data-maple-last-comment-box="true"[^>]*>([\s\S]*?)<\/div>/);
    assert.ok(boxMatch, 'Expected last comment box with single outer div');
    const boxHtml = boxMatch[1];
    assert.ok(boxHtml.includes('PlayerOne'));
    assert.ok(!boxHtml.includes('Last Comment'), 'Should omit wrapping · Last Comment suffix');
    assert.ok(!boxHtml.includes('(Maple Support)'), 'Customer comment should not append support team');
    assert.ok(boxHtml.includes('Dec 24, 2026, 16:05 UTC'));
    assert.ok(boxHtml.includes('>Comment</span>'), 'Customer comment should show Comment type');
    assert.ok(boxMatch[0].includes('background-color:#F3F4F6'), 'Comment box should use light gray background');
    assert.ok(boxHtml.includes('border-collapse:collapse'), 'Header divider should span continuously across avatar and text');
    assert.ok(boxHtml.includes('width:34px;height:34px;border-radius:9px'), 'Should include 34x34 rounded avatar');
    assert.ok(boxHtml.includes('<strong style="font-weight:700;color:#0F172A;">launcher</strong>'));
    assert.ok(boxHtml.includes('<ul '));
    assert.ok(res.html.includes('View Ticket in Maple Support'));
    assert.ok(!res.html.includes('Here is the latest update on your Maple Support ticket'), 'Must omit uneditable auto intro');
    assert.ok(!res.html.includes('Button not working? Copy and paste this link:'), 'Must omit uneditable fallback link box');
    assert.ok(!res.html.includes('You can reply directly in Maple Support or reply to this email thread'), 'Must omit uneditable reply hint');
    assert.equal(res.html.split('Hello <strong').length - 1, 1, 'Editable greeting must appear once with no auto-injected duplicate');

    const agentRes = await sendSupportTemplateEmail(db, cfg, {
      templateKey: 'ticket_created',
      ticketId: '#100',
      toEmail: 'player@example.com',
      recipientName: 'PlayerOne',
      variables: {
        ticket_id: '#100',
        ticket_subject: 'Sync status',
        customer_name: 'PlayerOne',
        agent_name: 'ItzDreamy',
        support_team: 'Management',
        agent_icon_url: 'https://mapleclient.net/avatar.png',
        last_comment: 'Confirmed **sync is back online**.',
        reply_time: 'Dec 25, 2026, 13:08 UTC',
      },
      ctaLabel: 'View Ticket in Maple Support',
      ctaUrl: 'http://127.0.0.1:3000/support/requests/100',
    });

    const agentBoxMatch = agentRes.html.match(/<div data-maple-last-comment-box="true"[^>]*>([\s\S]*?)<\/div>/);
    assert.ok(agentBoxMatch, 'Expected agent last comment box with single outer div');
    const agentBoxHtml = agentBoxMatch[1];
    assert.ok(agentBoxMatch[0].includes('background-color:#F3F4F6'), 'Agent comment box should always use light gray background');
    assert.ok(agentBoxHtml.includes('https://mapleclient.net/avatar.png'), 'Should render agent avatar image');
    assert.ok(agentBoxHtml.includes('>ItzDreamy</strong> <span style="font-weight:400;color:#57534E;">(Management)</span>'));
    assert.ok(agentBoxHtml.includes('Dec 25, 2026, 13:08 UTC'));
    assert.ok(agentBoxHtml.includes('>Reply</span>'), 'Agent comment should show Reply type');
    assert.ok(!agentBoxHtml.includes('Last Comment'));
    assert.ok(agentBoxHtml.indexOf('ItzDreamy') < agentBoxHtml.indexOf('sync is back online'), 'Agent header must sit above reply body');
    assert.ok(agentBoxHtml.includes('<strong style="font-weight:700;color:#0F172A;">sync is back online</strong>'));
  } finally {
    await db.close();
  }
});
