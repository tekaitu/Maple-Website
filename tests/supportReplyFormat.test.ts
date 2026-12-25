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

test('{{button}}, {{Button}}, and {{action_button}} render inline across templates including explicit agent_public_reply', async () => {
  const cfg = buildTestConfig();
  const db = createDatabase(cfg);
  try {
    await runMigrations(db);
    await ensureSupportSeeded(db);

    // 1. ticket_solved with capitalized {{Button}} above closing paragraph
    await db.execute(
      `UPDATE support_email_templates
       SET body_template = $1
       WHERE template_key = 'ticket_solved'`,
      [
        'Hello {{customer_name}},\n\nTicket {{ticket_id}} is solved.\n\n{{Button}}\n\nClosing note stays below.',
      ],
    );

    const solvedRes = await sendSupportTemplateEmail(db, cfg, {
      templateKey: 'ticket_solved',
      ticketId: '#201',
      toEmail: 'player@example.com',
      recipientName: 'PlayerOne',
      variables: {
        ticket_id: '#201',
        ticket_subject: 'Launcher fix',
        customer_name: 'PlayerOne',
      },
      ctaLabel: 'Open Ticket',
      ctaUrl: 'http://127.0.0.1:3000/support/requests/201',
    });

    const btnIdx = solvedRes.html.indexOf('Open Ticket');
    const closingIdx = solvedRes.html.indexOf('Closing note stays below.');
    assert.ok(btnIdx > 0 && closingIdx > 0, 'Both button and closing note must render');
    assert.ok(btnIdx < closingIdx, '{{Button}} must render at its inline position above closing text');
    assert.equal(solvedRes.html.split('Open Ticket').length - 1, 1, 'Inline button must not duplicate at bottom');
    assert.ok(solvedRes.text.includes('Open Ticket: http://127.0.0.1:3000/support/requests/201'));
    assert.ok(
      solvedRes.text.indexOf('Open Ticket:') < solvedRes.text.indexOf('Closing note stays below.'),
      'Plain text button must keep inline position',
    );

    // 2. ticket_solved with {{action_button}}
    await db.execute(
      `UPDATE support_email_templates
       SET body_template = $1
       WHERE template_key = 'ticket_solved'`,
      ['Hello {{customer_name}},\n\n{{action_button}}\n\nAfter action button.'],
    );
    const actionRes = await sendSupportTemplateEmail(db, cfg, {
      templateKey: 'ticket_solved',
      ticketId: '#202',
      toEmail: 'player@example.com',
      recipientName: 'PlayerOne',
      variables: {ticket_id: '#202', customer_name: 'PlayerOne'},
      ctaLabel: 'Review Ticket',
      ctaUrl: 'http://127.0.0.1:3000/support/requests/202',
    });
    assert.ok(actionRes.html.indexOf('Review Ticket') > 0);
    assert.ok(actionRes.html.indexOf('Review Ticket') < actionRes.html.indexOf('After action button.'));
    assert.ok(actionRes.text.includes('Review Ticket: http://127.0.0.1:3000/support/requests/202'));

    // 3. Default agent_public_reply WITHOUT {{button}} has NO CTA button
    const defaultReplyRes = await sendSupportTemplateEmail(db, cfg, {
      templateKey: 'agent_public_reply',
      ticketId: '#203',
      toEmail: 'player@example.com',
      recipientName: 'PlayerOne',
      variables: {
        ticket_id: '#203',
        customer_name: 'PlayerOne',
        agent_name: 'AlexStaff',
        last_comment: 'Try restarting your client.',
      },
      ctaLabel: 'View Ticket in Maple Support',
      ctaUrl: 'http://127.0.0.1:3000/support/requests/203',
    });
    assert.ok(!defaultReplyRes.html.includes('View Ticket in Maple Support'), 'Default agent reply must omit CTA button');

    // 4. Explicit {{button}} inside agent_public_reply DOES render inline (and in plain text)
    await db.execute(
      `UPDATE support_email_templates
       SET body_template = $1
       WHERE template_key = 'agent_public_reply'`,
      ['Hello {{customer_name}},\n\n{{last_comment}}\n\n{{Button}}\n\nThanks for reaching out.'],
    );
    const explicitReplyRes = await sendSupportTemplateEmail(db, cfg, {
      templateKey: 'agent_public_reply',
      ticketId: '#204',
      toEmail: 'player@example.com',
      recipientName: 'PlayerOne',
      variables: {
        ticket_id: '#204',
        customer_name: 'PlayerOne',
        agent_name: 'AlexStaff',
        last_comment: 'Patch is live now.',
      },
      ctaLabel: 'Open Your Ticket',
      ctaUrl: 'http://127.0.0.1:3000/support/requests/204',
    });
    const replyBtnIdx = explicitReplyRes.html.indexOf('Open Your Ticket');
    const replyFooterIdx = explicitReplyRes.html.indexOf('Thanks for reaching out.');
    assert.ok(replyBtnIdx > 0 && replyFooterIdx > 0, 'Explicit {{Button}} in agent reply must render');
    assert.ok(replyBtnIdx < replyFooterIdx, 'Explicit {{Button}} must sit above closing line');
    assert.ok(explicitReplyRes.text.includes('Open Your Ticket: http://127.0.0.1:3000/support/requests/204'));
  } finally {
    await db.close();
  }
});

test('{{last_comment}} falls back to latest public DB message on ticket_solved and automated templates, excluding internal notes', async () => {
  const cfg = buildTestConfig();
  const db = createDatabase(cfg);
  try {
    await runMigrations(db);
    await ensureSupportSeeded(db);

    const now1 = '2026-12-25T10:00:00.000Z';
    const now2 = '2026-12-25T11:00:00.000Z';
    const now3 = '2026-12-25T12:00:00.000Z';

    await db.execute(
      `INSERT INTO maple_users (id, handle, handle_lower, primary_email, primary_email_lower, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      ['usr_agent_1', 'ItzDreamy', 'itzdreamy', 'dreamy@mapleclient.net', 'dreamy@mapleclient.net', now1, now1],
    );
    await db.execute(
      `INSERT INTO support_teams (id, slug, name, description, is_active, created_at, updated_at)
       VALUES ($1, $2, $3, $4, 1, $5, $6)`,
      ['team_mgmt_1', 'management-test', 'Management', 'Management team', now1, now1],
    );
    await db.execute(
      `INSERT INTO support_staff_members (user_id, role_slug, team_id, availability, max_concurrent_tickets, is_active, assigned_at, updated_at, avatar_icon_url)
       VALUES ($1, $2, $3, 'online', 25, 1, $4, $5, $6)`,
      ['usr_agent_1', 'admin', 'team_mgmt_1', now1, now1, 'https://mapleclient.net/dreamy.png'],
    );

    // Ticket A: latest public message is an AGENT reply; a newer INTERNAL note must be ignored
    await db.execute(
      `INSERT INTO support_tickets (id, ticket_code, sender_name, sender_email, category, subject, message, status, assigned_team_id, created_at, updated_at)
       VALUES ($1, $2, $3, $4, 'general', 'Crash help', 'Initial body', 'resolved', 'team_mgmt_1', $5, $6)`,
      ['tk_solved_agent', '#301', 'PlayerOne', 'player@example.com', now1, now3],
    );
    await db.execute(
      `INSERT INTO support_ticket_messages (id, ticket_id, author_user_id, author_name, author_type, visibility, body, created_at, updated_at)
       VALUES
         ('msg_a1', 'tk_solved_agent', NULL, 'PlayerOne', 'customer', 'public', 'Customer initial question', $1, $1),
         ('msg_a2', 'tk_solved_agent', 'usr_agent_1', 'ItzDreamy', 'agent', 'public', 'Public **agent solution** steps.', $2, $2),
         ('msg_a3', 'tk_solved_agent', 'usr_agent_1', 'ItzDreamy', 'agent', 'internal', 'TOP_SECRET_INTERNAL_NOTE_DO_NOT_LEAK', $3, $3)`,
      [now1, now2, now3],
    );

    await db.execute(
      `UPDATE support_email_templates
       SET body_template = $1
       WHERE template_key = 'ticket_solved'`,
      ['Hello {{customer_name}},\n\n{{Last_Comment}}\n\n{{button}}'],
    );

    const solvedAgentRes = await sendSupportTemplateEmail(db, cfg, {
      templateKey: 'ticket_solved',
      ticketId: '#301',
      toEmail: 'player@example.com',
      recipientName: 'PlayerOne',
      variables: {
        ticket_id: '#301',
        ticket_subject: 'Crash help',
        customer_name: 'PlayerOne',
        agent_name: 'OtherCloser',
      },
      ctaLabel: 'View Ticket',
      ctaUrl: 'http://127.0.0.1:3000/support/requests/301',
    });

    const agentBoxMatch = solvedAgentRes.html.match(/<div data-maple-last-comment-box="true"[^>]*>([\s\S]*?)<\/div>/);
    assert.ok(agentBoxMatch, 'ticket_solved should render DB fallback last comment box');
    const agentBox = agentBoxMatch[1];
    assert.ok(agentBox.includes('ItzDreamy'), 'Should credit actual author of last public reply');
    assert.ok(!agentBox.includes('OtherCloser'), 'Should not misattribute message to status updater');
    assert.ok(agentBox.includes('(Management)'), 'Agent reply should show agent team name');
    assert.ok(agentBox.includes('https://mapleclient.net/dreamy.png'), 'Agent reply should include avatar');
    assert.ok(agentBox.includes('>Reply</span>'), 'Agent public reply should show Reply badge');
    assert.ok(agentBox.includes('Dec 25, 2026, 11:00 UTC'), 'Should show actual message timestamp');
    assert.ok(agentBox.includes('<strong style="font-weight:700;color:#0F172A;">agent solution</strong>'));
    assert.ok(!solvedAgentRes.html.includes('TOP_SECRET_INTERNAL_NOTE_DO_NOT_LEAK'), 'Internal note must NEVER leak');
    assert.ok(!solvedAgentRes.text.includes('TOP_SECRET_INTERNAL_NOTE_DO_NOT_LEAK'), 'Internal note must NEVER leak in text');

    // Ticket B: latest public message is a CUSTOMER comment; verify automated template (ticket_closed) renders it as Comment
    await db.execute(
      `INSERT INTO support_tickets (id, ticket_code, sender_name, sender_email, category, subject, message, status, assigned_team_id, created_at, updated_at)
       VALUES ($1, $2, $3, $4, 'general', 'Billing q', 'Initial body', 'closed', 'team_mgmt_1', $5, $6)`,
      ['tk_closed_cust', '#302', 'CustomerTwo', 'cust2@example.com', now1, now3],
    );
    await db.execute(
      `INSERT INTO support_ticket_messages (id, ticket_id, author_user_id, author_name, author_type, visibility, body, created_at, updated_at)
       VALUES
         ('msg_b1', 'tk_closed_cust', 'usr_agent_1', 'ItzDreamy', 'agent', 'public', 'Earlier agent reply', $1, $1),
         ('msg_b2', 'tk_closed_cust', NULL, 'CustomerTwo', 'customer', 'public', 'All good now, thanks!', $2, $2),
         ('msg_b3', 'tk_closed_cust', 'usr_agent_1', 'ItzDreamy', 'agent', 'internal', 'PRIVATE_STAFF_ONLY_FLAG', $3, $3)`,
      [now1, now2, now3],
    );

    await db.execute(
      `UPDATE support_email_templates
       SET body_template = $1
       WHERE template_key = 'ticket_closed'`,
      ['Hello {{customer_name}},\n\n{{last_comment}}\n\n{{button}}'],
    );

    const closedCustRes = await sendSupportTemplateEmail(db, cfg, {
      templateKey: 'ticket_closed',
      ticketId: '#302',
      toEmail: 'cust2@example.com',
      recipientName: 'CustomerTwo',
      variables: {
        ticket_id: '#302',
        ticket_subject: 'Billing q',
        customer_name: 'CustomerTwo',
        agent_name: 'ItzDreamy',
      },
      ctaLabel: 'View Ticket',
      ctaUrl: 'http://127.0.0.1:3000/support/requests/302',
    });

    const custBoxMatch = closedCustRes.html.match(/<div data-maple-last-comment-box="true"[^>]*>([\s\S]*?)<\/div>/);
    assert.ok(custBoxMatch, 'ticket_closed should render DB fallback last comment box');
    const custBox = custBoxMatch[1];
    assert.ok(custBox.includes('CustomerTwo'), 'Should credit customer author');
    assert.ok(!custBox.includes('ItzDreamy'), 'Should not misattribute customer comment to agent who closed ticket');
    assert.ok(!custBox.includes('(Management)'), 'Customer comment should not append support team');
    assert.ok(custBox.includes('>Comment</span>'), 'Customer message should show Comment badge');
    assert.ok(custBox.includes('All good now, thanks!'));
    assert.ok(!closedCustRes.html.includes('PRIVATE_STAFF_ONLY_FLAG'), 'Internal note must NEVER leak');
    assert.ok(!closedCustRes.text.includes('PRIVATE_STAFF_ONLY_FLAG'), 'Internal note must NEVER leak in text');
  } finally {
    await db.close();
  }
});

