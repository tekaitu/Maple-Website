import type {MapleDatabase, SqlExecutor} from '../db/client.ts';
import {SEEDED_AGENT_PFP_ICONS} from '../db/migrations.ts';
import {
  APPEAL_SUBCATEGORY_BY_PLATFORM,
  PUNISHMENT_APPEALS_CATEGORY_ID,
  PUNISHMENT_APPEALS_CATEGORY_SLUG,
} from '../../shared/punishmentAppeals.ts';
import {DEFAULT_SUPPORT_ROLES} from './supportRbac.ts';

const SUPPORT_SEED_VERSION = '1';

export async function ensurePunishmentAppealsCategorySeeded(outerDb: MapleDatabase): Promise<void> {
  const nowIso = new Date().toISOString();
  const teamExists = await outerDb.queryOne<{id: string}>(
    `SELECT id FROM support_teams WHERE id = 'team_senior' LIMIT 1`,
  );
  const fallbackTeam = teamExists
    ? 'team_senior'
    : (await outerDb.queryOne<{id: string}>(`SELECT id FROM support_teams LIMIT 1`))?.id ?? null;

  const existingCategory = await outerDb.queryOne<{id: string}>(
    `SELECT id FROM support_categories WHERE slug = $1 LIMIT 1`,
    [PUNISHMENT_APPEALS_CATEGORY_SLUG],
  );
  if (!existingCategory) {
    await outerDb.execute(
      `INSERT INTO support_categories (id, slug, name, description, icon_name, default_team_id, sort_order, is_active, created_at, updated_at)
       VALUES ($1, $2, 'Punishment Appeals', 'Appeal eligible Discord or Maple Account punishments directly from your Punishment History.', 'ShieldAlert', $3, 6, 1, $4, $4)
       ON CONFLICT (id) DO NOTHING`,
      [PUNISHMENT_APPEALS_CATEGORY_ID, PUNISHMENT_APPEALS_CATEGORY_SLUG, fallbackTeam, nowIso],
    );
  }

  const catRow =
    existingCategory ??
    (await outerDb.queryOne<{id: string}>(
      `SELECT id FROM support_categories WHERE slug = $1 LIMIT 1`,
      [PUNISHMENT_APPEALS_CATEGORY_SLUG],
    ));
  if (!catRow) return;

  const subDefs = [
    {
      ...APPEAL_SUBCATEGORY_BY_PLATFORM.discord,
      description: 'Appeal an active Discord warning, mute, or ban.',
      priority: 'normal',
      sortOrder: 1,
    },
    {
      ...APPEAL_SUBCATEGORY_BY_PLATFORM.account,
      description: 'Appeal an active Maple Account warning or block.',
      priority: 'high',
      sortOrder: 2,
    },
  ];
  for (const sub of subDefs) {
    const existingSubcategory = await outerDb.queryOne<{id: string}>(
      `SELECT id FROM support_subcategories WHERE id = $1 LIMIT 1`,
      [sub.id],
    );
    if (existingSubcategory) continue;
    await outerDb.execute(
      `INSERT INTO support_subcategories (id, category_id, slug, name, description, default_priority, default_team_id, required_fields_json, sort_order, is_active, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, '[]', $8, 1, $9, $9)
       ON CONFLICT (id) DO NOTHING`,
      [sub.id, catRow.id, sub.slug, sub.name, sub.description, sub.priority, fallbackTeam, sub.sortOrder, nowIso],
    );
  }
}

export async function isSupportSeeded(exec: SqlExecutor): Promise<boolean> {
  const status = await exec.queryOne<{
    seed_version: string | null;
    roles_cnt: number | string;
    statuses_cnt: number | string;
    priorities_cnt: number | string;
    categories_cnt: number | string;
    seq_cnt: number | string;
  }>(
    `SELECT
       (SELECT value_json FROM support_settings WHERE setting_key = '__support_seed_version') AS seed_version,
       (SELECT COUNT(*) FROM support_roles) AS roles_cnt,
       (SELECT COUNT(*) FROM support_ticket_statuses) AS statuses_cnt,
       (SELECT COUNT(*) FROM support_ticket_priorities) AS priorities_cnt,
       (SELECT COUNT(*) FROM support_categories) AS categories_cnt,
       (SELECT COUNT(*) FROM support_ticket_seq WHERE seq_key = 'default') AS seq_cnt`,
  );

  return (
    status?.seed_version === JSON.stringify({version: 1}) &&
    Number(status.roles_cnt) > 0 &&
    Number(status.statuses_cnt) > 0 &&
    Number(status.priorities_cnt) > 0 &&
    Number(status.categories_cnt) > 0 &&
    Number(status.seq_cnt) > 0
  );
}

export async function ensureSupportSeeded(outerDb: MapleDatabase): Promise<void> {
  if (await isSupportSeeded(outerDb)) {
    await ensurePunishmentAppealsCategorySeeded(outerDb);
    return;
  }

  const nowIso = new Date().toISOString();

  await outerDb.transaction(async (db) => {
    await db.execute(
      `INSERT INTO support_ticket_seq (seq_key, next_num) VALUES ('default', 1) ON CONFLICT DO NOTHING`,
    );

    for (const role of DEFAULT_SUPPORT_ROLES) {
    await db.execute(
      `INSERT INTO support_roles (slug, name, description, permissions_json, priority_order, is_system, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (slug) DO NOTHING`,
      [
        role.slug,
        role.name,
        role.description,
        JSON.stringify(role.permissions),
        role.priorityOrder,
        role.isSystem ? 1 : 0,
        nowIso,
        nowIso,
      ],
    );
  }

  const teams = [
    {
      id: 'team_general',
      slug: 'general-support',
      name: 'General Support',
      description: 'Frontline triage for general questions, feedback, and events.',
      defaultCategorySlug: 'events-promotions',
    },
    {
      id: 'team_technical',
      slug: 'technical-support',
      name: 'Technical Support',
      description: 'Crashes, FPS optimization, launcher diagnostics, and compatibility.',
      defaultCategorySlug: 'technical-support',
    },
    {
      id: 'team_account',
      slug: 'account-support',
      name: 'Account Support',
      description: 'Maple Account recovery, Microsoft/Minecraft linking, and Discord verification.',
      defaultCategorySlug: 'account-support',
    },
    {
      id: 'team_store',
      slug: 'store-support',
      name: 'Store Support',
      description: 'Tebex purchases, Maple+ memberships, Maple Shards, and refunds.',
      defaultCategorySlug: 'store-support',
    },
    {
      id: 'team_senior',
      slug: 'senior-support',
      name: 'Senior Support',
      description: 'Escalated complex tickets, dispute investigations, and technical edge cases.',
      defaultCategorySlug: null,
    },
    {
      id: 'team_management',
      slug: 'management',
      name: 'Management',
      description: 'Support operations leadership, policy reviews, and team escalations.',
      defaultCategorySlug: null,
    },
  ];

  for (const team of teams) {
    await db.execute(
      `INSERT INTO support_teams (id, slug, name, description, default_category_slug, is_active, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, 1, $6, $7)
       ON CONFLICT (id) DO NOTHING`,
      [team.id, team.slug, team.name, team.description, team.defaultCategorySlug, nowIso, nowIso],
    );
  }

  const statuses = [
    {
      slug: 'new',
      label: 'New',
      description: 'Ticket created and awaiting initial agent triage.',
      colorToken: 'orange',
      sortOrder: 1,
    },
    {
      slug: 'open',
      label: 'Open',
      description: 'Active ticket assigned or awaiting agent action.',
      colorToken: 'amber',
      sortOrder: 2,
    },
    {
      slug: 'pending',
      label: 'Pending',
      description: 'Waiting on customer reply or additional details.',
      colorToken: 'sky',
      sortOrder: 3,
    },
    {
      slug: 'on_hold',
      label: 'On Hold',
      description: 'Paused while investigating with engineering or external billing.',
      colorToken: 'violet',
      sortOrder: 4,
    },
    {
      slug: 'solved',
      label: 'Solved',
      description: 'Issue resolved; customer may reopen within the reopen window.',
      colorToken: 'emerald',
      sortOrder: 5,
    },
    {
      slug: 'closed',
      label: 'Closed',
      description: 'Archived and locked after resolution or inactivity.',
      colorToken: 'neutral',
      sortOrder: 6,
    },
  ];

  for (const s of statuses) {
    await db.execute(
      `INSERT INTO support_ticket_statuses (slug, label, description, color_token, sort_order, is_customer_visible, is_active)
       VALUES ($1, $2, $3, $4, $5, 1, 1)
       ON CONFLICT (slug) DO NOTHING`,
      [s.slug, s.label, s.description, s.colorToken, s.sortOrder],
    );
  }

  const priorities = [
    {slug: 'low', label: 'Low', colorToken: 'neutral', slaHours: 48, sortOrder: 1},
    {slug: 'normal', label: 'Normal', colorToken: 'sky', slaHours: 24, sortOrder: 2},
    {slug: 'high', label: 'High', colorToken: 'amber', slaHours: 8, sortOrder: 3},
    {slug: 'urgent', label: 'Urgent', colorToken: 'red', slaHours: 2, sortOrder: 4},
  ];

  for (const p of priorities) {
    await db.execute(
      `INSERT INTO support_ticket_priorities (slug, label, color_token, sla_first_response_hours, sort_order, is_active)
       VALUES ($1, $2, $3, $4, $5, 1)
       ON CONFLICT (slug) DO NOTHING`,
      [p.slug, p.label, p.colorToken, p.slaHours, p.sortOrder],
    );
  }

  const categories = [
    {
      id: 'cat_account',
      slug: 'account-support',
      name: 'Account Support',
      description: 'Maple Account login, recovery, Microsoft/Minecraft linking, and Discord sync.',
      iconName: 'UserCheck',
      defaultTeamId: 'team_account',
      sortOrder: 1,
      subcategories: [
        {
          id: 'sub_acc_recovery',
          slug: 'account-recovery',
          name: 'Account Access & Recovery',
          description: 'Locked out, password reset issues, or suspicious login alerts.',
          defaultPriority: 'high',
          requiredFields: [],
        },
        {
          id: 'sub_acc_linking',
          slug: 'minecraft-discord-linking',
          name: 'Minecraft & Discord Linking',
          description: 'Microsoft Java verification, role sync, or account unlinking.',
          defaultPriority: 'normal',
          requiredFields: [],
        },
        {
          id: 'sub_acc_security',
          slug: 'email-security-settings',
          name: 'Email & Security Settings',
          description: 'Verification emails, handle updates, and session security.',
          defaultPriority: 'normal',
          requiredFields: [],
        },
      ],
    },
    {
      id: 'cat_technical',
      slug: 'technical-support',
      name: 'Technical Support',
      description: 'Client crashes, launcher errors, FPS tuning, and Minecraft mod compatibility.',
      iconName: 'Cpu',
      defaultTeamId: 'team_technical',
      sortOrder: 2,
      subcategories: [
        {
          id: 'sub_tech_crash',
          slug: 'crashes-and-errors',
          name: 'Crashes & Startup Errors',
          description: 'Game freezes, JVM crashes, or exit codes on launch.',
          defaultPriority: 'high',
          requiredFields: ['os', 'product', 'mc_version', 'error_message', 'crash_logs'],
        },
        {
          id: 'sub_tech_fps',
          slug: 'fps-and-performance',
          name: 'Performance & FPS Drops',
          description: 'Frame pacing, memory allocation, or chunk rendering issues.',
          defaultPriority: 'normal',
          requiredFields: ['os', 'product', 'mc_version'],
        },
        {
          id: 'sub_tech_launcher',
          slug: 'launcher-issues',
          name: 'Maple Launcher Issues',
          description: 'Installer updates, Java runtime downloads, or launcher login.',
          defaultPriority: 'normal',
          requiredFields: ['os', 'product', 'error_message'],
        },
        {
          id: 'sub_tech_mods',
          slug: 'mods-and-compatibility',
          name: 'Mods & HUD Compatibility',
          description: 'Third-party Fabric mod conflicts or HUD layout glitches.',
          defaultPriority: 'normal',
          requiredFields: ['os', 'product', 'mc_version'],
        },
      ],
    },
    {
      id: 'cat_store',
      slug: 'store-support',
      name: 'Store Support',
      description: 'Maple+ plans, Maple Shards bundles, cosmetics delivery, and Tebex billing.',
      iconName: 'ShoppingBag',
      defaultTeamId: 'team_store',
      sortOrder: 3,
      subcategories: [
        {
          id: 'sub_store_maple_plus',
          slug: 'maple-plus-billing',
          name: 'Maple+ Subscription & Billing',
          description: 'Activation, renewal timing, or cancellation inquiries.',
          defaultPriority: 'high',
          requiredFields: ['transaction_id'],
        },
        {
          id: 'sub_store_shards',
          slug: 'shards-and-cosmetics',
          name: 'Maple Shards & Cosmetics',
          description: "Missing Maple Shards balance, cosmetic unlocks, or synced items.",
          defaultPriority: 'high',
          requiredFields: ['transaction_id'],
        },
        {
          id: 'sub_store_refund',
          slug: 'tebex-refund-dispute',
          name: 'Tebex Receipts & Refunds',
          description: 'Payment receipts, failed checkouts, or refund requests.',
          defaultPriority: 'high',
          requiredFields: ['transaction_id'],
        },
      ],
    },
    {
      id: 'cat_events',
      slug: 'events-promotions',
      name: 'Events & Promotions',
      description: 'Community events, Beta Tester applications, giveaways, and promo codes.',
      iconName: 'Sparkles',
      defaultTeamId: 'team_general',
      sortOrder: 4,
      subcategories: [
        {
          id: 'sub_events_beta',
          slug: 'beta-tester-access',
          name: 'Beta Tester Program',
          description: 'Questions about Beta access eligibility or early testing feedback.',
          defaultPriority: 'normal',
          requiredFields: [],
        },
        {
          id: 'sub_events_promo',
          slug: 'promotions-giveaways',
          name: 'Giveaways & Partner Rewards',
          description: 'Claiming creator codes or Discord event prizes.',
          defaultPriority: 'normal',
          requiredFields: [],
        },
      ],
    },
    {
      id: 'cat_suggestions',
      slug: 'suggestions-feedback',
      name: 'Suggestions & Feedback',
      description: 'Feature ideas for Maple Client, Launcher, Cosmetics, or the website.',
      iconName: 'MessageSquarePlus',
      defaultTeamId: 'team_general',
      sortOrder: 5,
      subcategories: [
        {
          id: 'sub_sug_client',
          slug: 'client-feature-idea',
          name: 'Client & Launcher Feature Idea',
          description: 'Suggest new HUD modules, performance tweaks, or launcher tools.',
          defaultPriority: 'low',
          requiredFields: ['product'],
        },
        {
          id: 'sub_sug_cosmetics',
          slug: 'cosmetics-and-store-idea',
          name: 'Cosmetics & Store Idea',
          description: 'Share concepts for capes, wings, pets, or seasonal drops.',
          defaultPriority: 'low',
          requiredFields: [],
        },
      ],
    },
  ];

  for (const cat of categories) {
    await db.execute(
      `INSERT INTO support_categories (id, slug, name, description, icon_name, default_team_id, sort_order, is_active, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 1, $8, $9)
       ON CONFLICT (id) DO NOTHING`,
      [
        cat.id,
        cat.slug,
        cat.name,
        cat.description,
        cat.iconName,
        cat.defaultTeamId,
        cat.sortOrder,
        nowIso,
        nowIso,
      ],
    );

    let subOrder = 1;
    for (const sub of cat.subcategories) {
      await db.execute(
        `INSERT INTO support_subcategories (id, category_id, slug, name, description, default_priority, default_team_id, required_fields_json, sort_order, is_active, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 1, $10, $11)
         ON CONFLICT (id) DO NOTHING`,
        [
          sub.id,
          cat.id,
          sub.slug,
          sub.name,
          sub.description,
          sub.defaultPriority,
          cat.defaultTeamId,
          JSON.stringify(sub.requiredFields),
          subOrder++,
          nowIso,
          nowIso,
        ],
      );
    }
  }

  const customFields = [
    {
      id: 'fld_os',
      fieldKey: 'os',
      label: 'Operating System',
      fieldType: 'select',
      placeholder: 'Select your OS',
      helpText: 'Which operating system are you running Maple on?',
      options: [
        {value: 'Windows', label: 'Windows (10 / 11)'},
        {value: 'Linux', label: 'Linux'},
        {value: 'macOS', label: 'macOS'},
      ],
      categoryId: 'cat_technical',
      subcategoryId: null,
      required: true,
      sortOrder: 1,
    },
    {
      id: 'fld_product',
      fieldKey: 'product',
      label: 'Maple Product',
      fieldType: 'select',
      placeholder: 'Select product',
      helpText: 'Choose the Maple software where the issue occurred.',
      options: [
        {value: 'Maple Client', label: 'Maple Client'},
        {value: 'Maple Launcher', label: 'Maple Launcher'},
      ],
      categoryId: 'cat_technical',
      subcategoryId: null,
      required: true,
      sortOrder: 2,
    },
    {
      id: 'fld_mc_version',
      fieldKey: 'mc_version',
      label: 'Minecraft Version',
      fieldType: 'version',
      placeholder: 'e.g. 1.21.4 or 1.20.4',
      helpText: 'Enter the exact Minecraft Java version selected in Maple.',
      options: [],
      categoryId: 'cat_technical',
      subcategoryId: null,
      required: false,
      sortOrder: 3,
    },
    {
      id: 'fld_error_message',
      fieldKey: 'error_message',
      label: 'Error Message / Exit Code',
      fieldType: 'text',
      placeholder: 'e.g. Exit Code -1 / GLFW error 65542',
      helpText: 'Copy the exact error text or exit code shown.',
      options: [],
      categoryId: 'cat_technical',
      subcategoryId: null,
      required: false,
      sortOrder: 4,
    },
    {
      id: 'fld_crash_logs',
      fieldKey: 'crash_logs',
      label: 'Crash Logs / Latest Log Summary',
      fieldType: 'textarea',
      placeholder: 'Paste relevant crash log lines or attach latest.log below...',
      helpText: 'Logs speed up technical diagnosis significantly.',
      options: [],
      categoryId: 'cat_technical',
      subcategoryId: null,
      required: false,
      sortOrder: 5,
    },
    {
      id: 'fld_transaction_id',
      fieldKey: 'transaction_id',
      label: 'Tebex Transaction ID (tbx-...)',
      fieldType: 'text',
      placeholder: 'e.g. tbx-1234567a890',
      helpText: 'Optional — found on your Tebex email receipt.',
      options: [],
      categoryId: 'cat_store',
      subcategoryId: null,
      required: false,
      sortOrder: 6,
    },
  ];

  for (const f of customFields) {
    await db.execute(
      `INSERT INTO support_custom_fields (id, field_key, label, field_type, placeholder, help_text, options_json, category_id, subcategory_id, required, sort_order, is_active, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 1, $12, $13)
       ON CONFLICT (id) DO NOTHING`,
      [
        f.id,
        f.fieldKey,
        f.label,
        f.fieldType,
        f.placeholder,
        f.helpText,
        JSON.stringify(f.options),
        f.categoryId,
        f.subcategoryId,
        f.required ? 1 : 0,
        f.sortOrder,
        nowIso,
        nowIso,
      ],
    );
  }

  const cannedMessages = [
    {
      id: 'can_welcome_triage',
      title: 'Initial Investigation Started',
      shortcut: '/triage',
      categorySlug: null,
      visibility: 'public',
      body: 'Hi {{customer_name}},\n\nThanks for reaching out to Maple Support regarding "{{ticket_subject}}" ({{ticket_id}}). I am {{agent_name}} and I am looking into this for you now.\n\nCould you confirm if you are using the latest Maple Launcher build? We will update you right away once checked.',
      tags: ['triage'],
    },
    {
      id: 'can_send_crash_log',
      title: 'Request Crash Log & Minecraft Version',
      shortcut: '/logs',
      categorySlug: 'technical-support',
      visibility: 'public',
      body: 'Hi {{customer_name}},\n\nTo pinpoint what caused the crash on {{ticket_id}}, please attach your `latest.log` or crash report from `.minecraft/logs/` along with your Minecraft version and operating system.\n\nOnce attached, reply here and our Technical Support team will inspect it immediately.',
      tags: ['crash', 'logs'],
    },
    {
      id: 'can_tebex_check',
      title: 'Tebex Receipt Verification',
      shortcut: '/tebex',
      categorySlug: 'store-support',
      visibility: 'public',
      body: 'Hi {{customer_name}},\n\nWe are verifying your Tebex checkout status for {{ticket_id}}. Please double-check that you are signed in with the exact Maple Account used at checkout, and reply with your `tbx-` transaction ID if you have it handy.',
      tags: ['tebex', 'billing'],
    },
    {
      id: 'can_solved_closing',
      title: 'Issue Resolved Confirmation',
      shortcut: '/solved',
      categorySlug: null,
      visibility: 'public',
      body: 'Hi {{customer_name}},\n\nEverything on ticket {{ticket_id}} ("{{ticket_subject}}") has now been resolved! If anything else comes up, just reply to reopen this ticket.\n\nThanks for using Maple Client — {{agent_name}}',
      tags: ['resolved'],
    },
  ];

  for (const c of cannedMessages) {
    await db.execute(
      `INSERT INTO support_canned_messages (id, title, shortcut, category_slug, visibility, body, tags_json, usage_count, is_active, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 0, 1, $8, $9)
       ON CONFLICT (id) DO NOTHING`,
      [c.id, c.title, c.shortcut, c.categorySlug, c.visibility, c.body, JSON.stringify(c.tags), nowIso, nowIso],
    );
  }

  const emailTemplates = [
    {
      id: 'tpl_ticket_created',
      key: 'ticket_created',
      name: 'New Ticket Confirmation',
      description: 'Sent to the customer when a new support ticket is created.',
      subject: '[Maple Support · {{ticket_id}}] We received your request: {{ticket_subject}}',
      body: 'Hello {{customer_name}},\n\nWe have received your support request {{ticket_id}} under {{category_name}}.\nSubject: {{ticket_subject}}\n\nOur support team will review your ticket and reply here and by email shortly.\n\n{{button}}',
    },
    {
      id: 'tpl_agent_public_reply',
      key: 'agent_public_reply',
      name: 'Public Agent Reply',
      description: 'Compact reply email without buttons. Text above {{last_comment}} renders above the gray reply box, and {{last_comment}} renders inside the gray box with the agent PFP, name, team, and UTC time at the top.',
      subject: 'Re: [Maple Support · {{ticket_id}}] {{ticket_subject}}',
      body: 'Hello {{customer_name}},\n\nYou have a new reply on your ticket ({{ticket_id}}):\n\n{{last_comment}}\n\nReply directly to this email if you need anything else.',
    },
    {
      id: 'tpl_ticket_solved',
      key: 'ticket_solved',
      name: 'Ticket Marked Solved',
      description: 'Sent when an agent marks a ticket as Solved.',
      subject: '[Maple Support · {{ticket_id}}] Your ticket has been marked Solved',
      body: 'Hello {{customer_name}},\n\nYour Maple Support ticket {{ticket_id}} ("{{ticket_subject}}") has been marked as Solved by {{agent_name}}.\n\nIf you still need help, simply reply to reopen the ticket.\n\n{{button}}',
    },
    {
      id: 'tpl_ticket_reopened',
      key: 'ticket_reopened',
      name: 'Ticket Reopened',
      description: 'Sent when a solved ticket is reopened by the customer.',
      subject: '[Maple Support · {{ticket_id}}] Ticket reopened',
      body: 'Hello {{customer_name}},\n\nYour support ticket {{ticket_id}} ("{{ticket_subject}}") has been reopened and returned to our support queue.\n\n{{button}}',
    },
    {
      id: 'tpl_ticket_closed',
      key: 'ticket_closed',
      name: 'Ticket Closed',
      description: 'Sent when a ticket transitions to Closed.',
      subject: '[Maple Support · {{ticket_id}}] Ticket closed',
      body: 'Hello {{customer_name}},\n\nYour support ticket {{ticket_id}} ("{{ticket_subject}}") is now Closed. Feel free to open a new request anytime if a new issue comes up.\n\n{{button}}',
    },
    {
      id: 'tpl_ticket_assigned',
      key: 'ticket_assigned',
      name: 'Agent Assignment Notification',
      description: 'Sent to an assigned agent when a ticket is routed to them.',
      subject: '[Maple Support · {{ticket_id}}] Ticket assigned to you ({{priority}})',
      body: 'Hello {{agent_name}},\n\nTicket {{ticket_id}} ("{{ticket_subject}}") from {{customer_name}} has been assigned to you.\n\n{{button}}',
    },
    {
      id: 'tpl_inactivity_1',
      key: 'inactivity_reminder_1',
      name: 'Pending Inactivity Reminder #1 (48h)',
      description: 'Sent 48 hours after a ticket enters Pending with no customer reply.',
      subject: '[Maple Support · {{ticket_id}}] Reminder: Waiting on your reply',
      body: 'Hello {{customer_name}},\n\nWe are checking in on your Maple Support ticket {{ticket_id}} ("{{ticket_subject}}"). Our team requested an update 48 hours ago and is waiting on your reply so we can continue helping you.\n\n{{button}}',
    },
    {
      id: 'tpl_inactivity_2',
      key: 'inactivity_reminder_2',
      name: 'Pending Inactivity Reminder #2 (72h)',
      description: 'Sent 24 hours after the first inactivity reminder.',
      subject: '[Maple Support · {{ticket_id}}] Final reminder before auto-solve',
      body: 'Hello {{customer_name}},\n\nThis is a follow-up reminder for your pending ticket {{ticket_id}} ("{{ticket_subject}}"). If we do not hear back within 24 hours, the ticket will automatically be marked as Solved.\n\n{{button}}',
    },
    {
      id: 'tpl_inactivity_solved',
      key: 'inactivity_auto_solved',
      name: 'Pending Auto-Solved Notice (96h)',
      description: 'Sent when a pending ticket is automatically solved due to customer inactivity.',
      subject: '[Maple Support · {{ticket_id}}] Automatically marked Solved due to inactivity',
      body: 'Hello {{customer_name}},\n\nBecause we did not receive a reply on {{ticket_id}} ("{{ticket_subject}}"), we have marked it as Solved for now. If you still need assistance, open the ticket to reopen it.\n\n{{button}}',
    },
    {
      id: 'tpl_csat_request',
      key: 'csat_request',
      name: 'Customer Satisfaction Feedback (CSAT)',
      description: 'Sent 24 hours after a ticket is marked Solved unless reopened.',
      subject: '[Maple Support · {{ticket_id}}] How did we do?',
      body: 'Hello {{customer_name}},\n\nThank you for contacting Maple Support about "{{ticket_subject}}" ({{ticket_id}}). We would love a quick rating on how your support experience went.\n\n{{button}}',
    },
  ];

  for (const t of emailTemplates) {
    await db.execute(
      `INSERT INTO support_email_templates (id, template_key, name, description, subject_template, body_template, is_enabled, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, 1, $7)
       ON CONFLICT (template_key) DO NOTHING`,
      [t.id, t.key, t.name, t.description, t.subject, t.body, nowIso],
    );
  }

  for (const icon of SEEDED_AGENT_PFP_ICONS) {
    await db.execute(
      `INSERT INTO support_agent_icons (id, name, mime_type, content_base64, image_url, is_active, created_by_user_id, created_at, updated_at)
       VALUES ($1, $2, 'image/png', NULL, $3, 1, NULL, $4, $4)
       ON CONFLICT (id) DO NOTHING`,
      [icon.id, icon.name, icon.imageUrl, nowIso],
    );
  }

  const kbCategories = [
    {
      id: 'kbc_getting_started',
      slug: 'getting-started',
      name: 'Getting Started & Launcher',
      description: 'Installing Maple Launcher, choosing Minecraft versions, and initial setup.',
      iconName: 'Rocket',
      sortOrder: 1,
    },
    {
      id: 'kbc_account',
      slug: 'accounts-and-linking',
      name: 'Maple Account & Linking',
      description: 'Microsoft Java verification, Discord link sync, and account security.',
      iconName: 'UserCheck',
      sortOrder: 2,
    },
    {
      id: 'kbc_performance',
      slug: 'fps-and-troubleshooting',
      name: 'FPS Optimization & Crashes',
      description: 'Recommended JVM settings, diagnosing crash logs, and mod compatibility.',
      iconName: 'Cpu',
      sortOrder: 3,
    },
    {
      id: 'kbc_store',
      slug: 'store-maple-plus-shards',
      name: 'Store, Maple+ & Maple Shards',
      description: "How Tebex checkout, Maple+ memberships, cosmetics, and Maple Shards work.",
      iconName: 'ShoppingBag',
      sortOrder: 4,
    },
  ];

  for (const kc of kbCategories) {
    await db.execute(
      `INSERT INTO support_kb_categories (id, slug, name, description, icon_name, sort_order, is_active, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, 1, $7, $8)
       ON CONFLICT (id) DO NOTHING`,
      [kc.id, kc.slug, kc.name, kc.description, kc.iconName, kc.sortOrder, nowIso, nowIso],
    );
  }

  const kbArticles = [
    {
      id: 'kba_link_minecraft',
      slug: 'link-microsoft-minecraft-account',
      title: 'How to Link Your Microsoft & Minecraft Java Account',
      excerpt: 'Connect your official Minecraft Java profile to your Maple Account for verified cosmetics, launcher login, and Discord roles.',
      sectionName: 'Verification',
      categoryId: 'kbc_account',
      tags: ['microsoft', 'minecraft', 'verification', 'account'],
      isPopular: false,
      viewsCount: 0,
      helpfulYes: 0,
      helpfulNo: 0,
      relatedIds: ['kba_discord_sync', 'kba_store_tebex'],
      content: `# Linking Microsoft & Minecraft Java\n\nMaple uses official Microsoft OAuth with Xbox Live and Minecraft Services verification to confirm Java Edition ownership.\n\n## Steps to Link\n1. Sign in to your Maple Account on the website or click **Sign in with Microsoft**.\n2. Open **Account > Minecraft** and click **Connect Microsoft Account**.\n3. Authorize the official Microsoft prompt using the account that owns Minecraft: Java Edition.\n4. Once completed, your Minecraft username, UUID, and skin avatar sync automatically across the Website, Launcher, and Client.\n\n## Common Issues\n- **No Java profile found:** Ensure you signed into the Microsoft account that actually owns Minecraft Java Edition (Game Pass PC requires launching Minecraft once to initialize the Java profile).\n- **Already linked elsewhere:** A Minecraft UUID can only belong to one Maple Account at a time. Unlink it from the old account first or open an Account Support ticket.`,
    },
    {
      id: 'kba_fps_tuning',
      slug: 'maple-client-fps-optimization-guide',
      title: 'Recommended Settings for Maximum FPS in Maple Client',
      excerpt: 'Tune memory allocation, render thread settings, and HUD modules for smooth, consistent frame times.',
      sectionName: 'Performance',
      categoryId: 'kbc_performance',
      tags: ['fps', 'performance', 'ram', 'jvm', 'settings'],
      isPopular: false,
      viewsCount: 0,
      helpfulYes: 0,
      helpfulNo: 0,
      relatedIds: ['kba_crash_logs'],
      content: `# Maximizing FPS with Maple Client\n\nMaple Client comes pre-configured with low-overhead HUD rendering and chunk optimizations, but allocating too much or too little RAM can still hurt frame pacing.\n\n## Recommended RAM Allocation\n- **Vanilla / PvP Packs:** 2 GB – 4 GB\n- **Heavy Modpacks / Shaders:** 4 GB – 6 GB\n- Avoid allocating more than half of your system RAM, as oversized heaps cause long garbage-collection stutters.\n\n## Graphics Checklist\n- Set **Entity Shadows** to Off if playing high-density mini-games.\n- Keep **Mipmap Levels** at 2–4 depending on GPU VRAM.\n- Toggle unused HUD widgets off in the Maple Mod Menu (\`Right Shift\`).`,
    },
    {
      id: 'kba_crash_logs',
      slug: 'where-to-find-crash-logs',
      title: 'How to Find & Upload Crash Logs for Technical Support',
      excerpt: 'Locate your latest.log and crash-reports files on Windows, macOS, and Linux before submitting a bug ticket.',
      sectionName: 'Diagnostics',
      categoryId: 'kbc_performance',
      tags: ['crash', 'logs', 'windows', 'linux', 'macos'],
      isPopular: false,
      viewsCount: 0,
      helpfulYes: 0,
      helpfulNo: 0,
      relatedIds: ['kba_fps_tuning'],
      content: `# Finding Your Maple Crash Logs\n\nAttaching your \`latest.log\` or crash report lets our Technical Support engineers diagnose startup failures immediately.\n\n## Log Locations\n- **Windows:** \`%appdata%\\.maple\\logs\\latest.log\` or \`%appdata%\\.minecraft\\crash-reports\\\`\n- **macOS:** \`~/Library/Application Support/maple/logs/latest.log\`\n- **Linux:** \`~/.local/share/maple/logs/latest.log\`\n\n## Uploading Safely\nYou can attach up to 5 \`.log\`, \`.txt\`, or screenshot files directly on the **Report an Issue** form. Maple automatically strips sensitive environment info where possible, and attachments are only visible to you and assigned Support staff.`,
    },
    {
      id: 'kba_store_tebex',
      slug: 'maple-plus-tebex-billing-and-shards',
      title: "Maple+, Tebex Checkout & Maple Shards Delivery",
      excerpt: 'Understand how Tebex verification delivers Maple+ subscriptions, cosmetics, and Maple Shards across website and launcher.',
      sectionName: 'Billing',
      categoryId: 'kbc_store',
      tags: ['maple+', 'tebex', 'shards', 'billing', 'cosmetics'],
      isPopular: false,
      viewsCount: 0,
      helpfulYes: 0,
      helpfulNo: 0,
      relatedIds: ['kba_link_minecraft'],
      content: `# How Maple Store & Tebex Fulfillment Work\n\nAll Maple+, Maple Shards, and cosmetic purchases go through official **Tebex** checkout.\n\n## Delivery Guarantee\n- Purchases are credited to your unified Maple Account **immediately after Tebex webhook confirmation**.\n- Your Maple+ status, Maple Shards balance, and owned cosmetics sync automatically between the Website, Launcher, and Fabric Client.\n\n## Missing Items?\nIf your Tebex receipt arrived more than 5 minutes ago and items are missing, open a **Store Support** ticket and include your \`tbx-\` Transaction ID.`,
    },
    {
      id: 'kba_discord_sync',
      slug: 'discord-account-linking-and-roles',
      title: 'Syncing Discord Roles & Using /link Commands',
      excerpt: 'Connect your Discord account cleanly via OAuth or the official Maple Discord bot to receive linked and Maple+ roles.',
      sectionName: 'Discord',
      categoryId: 'kbc_account',
      tags: ['discord', 'roles', 'oauth', 'link'],
      isPopular: false,
      viewsCount: 0,
      helpfulYes: 0,
      helpfulNo: 0,
      relatedIds: ['kba_link_minecraft'],
      content: `# Linking Discord to Maple\n\nYou can link Discord from **Account > Discord** using browser OAuth or by running \`/link\` in our Discord server.\n\n## Automatic Role Sync\n- **Discord Linked Role:** Granted immediately upon connecting Discord.\n- **Minecraft Linked Role:** Granted once both Discord and Microsoft/Minecraft Java are connected.\n- **Maple+ Role:** Automatically synced when your Maple+ subscription is active.`,
    },
    {
      id: 'kba_launcher_install',
      slug: 'installing-maple-launcher',
      title: 'Installing Maple Launcher & Getting Beta Tester Access',
      excerpt: 'System requirements, Beta Tester program eligibility, and first-launch instructions for Maple Launcher.',
      sectionName: 'Installation',
      categoryId: 'kbc_getting_started',
      tags: ['launcher', 'install', 'beta', 'windows'],
      isPopular: false,
      viewsCount: 0,
      helpfulYes: 0,
      helpfulNo: 0,
      relatedIds: ['kba_fps_tuning', 'kba_link_minecraft'],
      content: `# Installing Maple Launcher\n\nMaple Launcher manages game profiles, automatic updates, cosmetic previews, and Maple+ access in one desktop application.\n\n## Beta Tester Access\nDuring our early rollout, installer downloads are gated to approved Beta Testers. Apply via Discord \`#support\` or submit an **Events & Promotions > Beta Tester Program** ticket here.`,
    },
  ];

  for (const a of kbArticles) {
    await db.execute(
      `INSERT INTO support_kb_articles (
        id, slug, title, excerpt, content, category_id, section_name, tags_json,
        attachments_json, related_article_ids_json, status, is_popular, views_count,
        helpful_yes, helpful_no, author_user_id, author_name, published_at, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, '[]', $9, 'published', $10, $11, $12, $13, NULL, 'Maple Team', $14, $15, $16)
      ON CONFLICT (id) DO NOTHING`,
      [
        a.id,
        a.slug,
        a.title,
        a.excerpt,
        a.content,
        a.categoryId,
        a.sectionName,
        JSON.stringify(a.tags),
        JSON.stringify(a.relatedIds),
        a.isPopular ? 1 : 0,
        a.viewsCount,
        a.helpfulYes,
        a.helpfulNo,
        nowIso,
        nowIso,
        nowIso,
      ],
    );
  }

  const tags = [
    {id: 'tag_crash', name: 'crash', colorToken: 'red', description: 'Client or JVM crash reports'},
    {id: 'tag_fps', name: 'fps', colorToken: 'orange', description: 'Performance and frame pacing'},
    {id: 'tag_tebex', name: 'tebex', colorToken: 'amber', description: 'Tebex payment & checkout'},
    {id: 'tag_maple_plus', name: 'maple-plus', colorToken: 'orange', description: 'Maple+ membership inquiry'},
    {id: 'tag_launcher', name: 'launcher', colorToken: 'sky', description: 'Maple Launcher desktop app'},
    {id: 'tag_escalated', name: 'escalated', colorToken: 'violet', description: 'Escalated to Senior/Management'},
    {id: 'tag_verified', name: 'verified-mc', colorToken: 'emerald', description: 'Minecraft Java verified owner'},
  ];

  for (const tag of tags) {
    await db.execute(
      `INSERT INTO support_tags (id, name, color_token, description, is_active, created_at)
       VALUES ($1, $2, $3, $4, 1, $5)
       ON CONFLICT (name) DO NOTHING`,
      [tag.id, tag.name, tag.colorToken, tag.description, nowIso],
    );
  }

  const defaultRules = [
    {
      id: 'rule_tech_crash_route',
      name: 'Route Technical Crashes to Technical Team & High Priority',
      description: 'Automatically assigns Crash tickets to Technical Support, sets High priority, and adds crash tag.',
      triggerEvent: 'ticket_created',
      conditions: [
        {field: 'category_slug', operator: 'equals', value: 'technical-support'},
        {field: 'keywords', operator: 'contains_any', value: 'crash,freeze,exit code,exception'},
      ],
      actions: [
        {type: 'assign_team', value: 'team_technical'},
        {type: 'set_priority', value: 'high'},
        {type: 'add_tag', value: 'crash'},
      ],
      priorityOrder: 1,
    },
    {
      id: 'rule_store_billing_route',
      name: 'Route Store & Tebex Tickets to Store Support',
      description: 'Automatically routes Store Support tickets to Store Support team and adds tebex tag if keywords match.',
      triggerEvent: 'ticket_created',
      conditions: [{field: 'category_slug', operator: 'equals', value: 'store-support'}],
      actions: [
        {type: 'assign_team', value: 'team_store'},
        {type: 'add_tag', value: 'tebex'},
      ],
      priorityOrder: 2,
    },
  ];

  for (const rule of defaultRules) {
    await db.execute(
      `INSERT INTO support_automation_rules (
        id, name, description, trigger_event, conditions_json, actions_json,
        priority_order, run_once_per_ticket, is_enabled, run_count, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, 1, 1, 0, $8, $9)
      ON CONFLICT (id) DO NOTHING`,
      [
        rule.id,
        rule.name,
        rule.description,
        rule.triggerEvent,
        JSON.stringify(rule.conditions),
        JSON.stringify(rule.actions),
        rule.priorityOrder,
        nowIso,
        nowIso,
      ],
    );
  }

  const defaultSettings: Record<string, unknown> = {
    attachments: {
      maxFilesPerUpload: 5,
      maxFileSizeBytes: 2_621_440,
      allowedExtensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'txt', 'log', 'json', 'zip'],
    },
    inactivity: {
      enabled: true,
      reminder1AfterHours: 48,
      reminder2AfterHours: 24,
      autoSolveAfterHours: 24,
      autoCloseAfterHours: 72,
    },
    csat: {
      enabled: true,
      sendDelayHours: 24,
    },
    tickets: {
      allowReopenDays: 14,
      supportInboxEmail: 'support@mapleclient.net',
      brandName: 'Maple Support',
    },
  };

  for (const [key, val] of Object.entries(defaultSettings)) {
    await db.execute(
      `INSERT INTO support_settings (setting_key, value_json, updated_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (setting_key) DO NOTHING`,
      [key, JSON.stringify(val), nowIso],
    );
  }

  await db.execute(
    `INSERT INTO support_settings (setting_key, value_json, updated_at)
     VALUES ('__support_seed_version', $1, $2)
     ON CONFLICT (setting_key) DO UPDATE SET value_json = $1, updated_at = $2`,
    [JSON.stringify({version: Number(SUPPORT_SEED_VERSION)}), nowIso],
  );
  });
  await ensurePunishmentAppealsCategorySeeded(outerDb);
}
