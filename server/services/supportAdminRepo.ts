import crypto from 'node:crypto';
import type {MapleDatabase} from '../db/client.ts';
import {
  ALL_SUPPORT_PERMISSIONS,
  type ResolvedSupportStaffContext,
  type SupportPermission,
} from './supportRbac.ts';
import {getAllSupportSettings, logAdminAction} from './supportRepo.ts';

function parseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function toBool(v: unknown): boolean {
  return v === true || v === 1 || v === '1';
}

function slugify(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export interface AdminEmailConfigStatus {
  configured: boolean;
  provider: 'smtp' | 'resend' | 'none';
  supportInbox: string;
  fromAddress: string;
}

export async function getAdminBootstrapData(
  db: MapleDatabase,
  emailConfigStatus?: AdminEmailConfigStatus,
) {
  const [
    roles,
    teams,
    categories,
    subcategories,
    customFields,
    statuses,
    priorities,
    cannedMessages,
    automationRules,
    automationRuns,
    cronRuns,
    emailTemplates,
    emailLogs,
    kbCategories,
    kbArticles,
    kbArticleAttachments,
    tags,
    csatFeedback,
    auditLogs,
    settings,
  ] = await Promise.all([
    db.queryAll<Record<string, unknown>>(`SELECT * FROM support_roles ORDER BY priority_order ASC`),
    db.queryAll<Record<string, unknown>>(`SELECT * FROM support_teams ORDER BY name ASC`),
    db.queryAll<Record<string, unknown>>(`SELECT * FROM support_categories ORDER BY sort_order ASC`),
    db.queryAll<Record<string, unknown>>(`SELECT * FROM support_subcategories ORDER BY sort_order ASC`),
    db.queryAll<Record<string, unknown>>(`SELECT * FROM support_custom_fields ORDER BY sort_order ASC`),
    db.queryAll<Record<string, unknown>>(`SELECT * FROM support_ticket_statuses ORDER BY sort_order ASC`),
    db.queryAll<Record<string, unknown>>(`SELECT * FROM support_ticket_priorities ORDER BY sort_order ASC`),
    db.queryAll<Record<string, unknown>>(`SELECT * FROM support_canned_messages ORDER BY title ASC`),
    db.queryAll<Record<string, unknown>>(`SELECT * FROM support_automation_rules ORDER BY priority_order ASC`),
    db.queryAll<Record<string, unknown>>(`SELECT * FROM support_automation_runs ORDER BY executed_at DESC LIMIT 80`),
    db.queryAll<Record<string, unknown>>(`SELECT * FROM support_cron_runs ORDER BY started_at DESC LIMIT 40`),
    db.queryAll<Record<string, unknown>>(`SELECT * FROM support_email_templates ORDER BY name ASC`),
    db.queryAll<Record<string, unknown>>(`SELECT * FROM support_email_logs ORDER BY created_at DESC LIMIT 100`),
    db.queryAll<Record<string, unknown>>(`SELECT * FROM support_kb_categories ORDER BY sort_order ASC`),
    db.queryAll<Record<string, unknown>>(`SELECT * FROM support_kb_articles ORDER BY updated_at DESC`),
    db.queryAll<{
      id: string;
      article_id: string;
      original_name: string;
      mime_type: string;
      extension: string;
      size_bytes: number;
    }>(
      `SELECT id, article_id, original_name, mime_type, extension, size_bytes FROM support_attachments WHERE article_id IS NOT NULL ORDER BY created_at ASC`,
    ),
    db.queryAll<Record<string, unknown>>(`SELECT * FROM support_tags ORDER BY name ASC`),
    db.queryAll<Record<string, unknown>>(
      `SELECT f.*, t.ticket_code, t.subject AS ticket_subject, u.handle AS customer_handle, ag.handle AS agent_handle
       FROM support_csat_feedback f
       LEFT JOIN support_tickets t ON t.id = f.ticket_id
       LEFT JOIN maple_users u ON u.id = f.user_id
       LEFT JOIN maple_users ag ON ag.id = f.agent_user_id
       ORDER BY f.created_at DESC LIMIT 100`,
    ),
    db.queryAll<Record<string, unknown>>(`SELECT * FROM support_audit_logs ORDER BY created_at DESC LIMIT 120`),
    getAllSupportSettings(db),
  ]);

  const kbAttsByArticle = new Map<
    string,
    {
      id: string;
      originalName: string;
      mimeType: string;
      extension: string;
      sizeBytes: number;
      isImage: boolean;
      url: string;
      downloadUrl: string;
    }[]
  >();
  for (const att of kbArticleAttachments) {
    const list = kbAttsByArticle.get(att.article_id) ?? [];
    const url = `/api/v1/support/attachments/${att.id}`;
    list.push({
      id: att.id,
      originalName: att.original_name,
      mimeType: att.mime_type,
      extension: att.extension,
      sizeBytes: Number(att.size_bytes),
      isImage: att.mime_type.startsWith('image/'),
      url,
      downloadUrl: url,
    });
    kbAttsByArticle.set(att.article_id, list);
  }

  return {
    allPermissions: ALL_SUPPORT_PERMISSIONS,
    roles: roles.map((r) => ({
      slug: String(r.slug),
      name: String(r.name),
      description: String(r.description),
      permissions: parseJson<SupportPermission[]>(r.permissions_json, []),
      priorityOrder: Number(r.priority_order),
      isSystem: toBool(r.is_system),
    })),
    teams: teams.map((t) => ({
      id: String(t.id),
      slug: String(t.slug),
      name: String(t.name),
      description: String(t.description),
      defaultCategorySlug: t.default_category_slug ? String(t.default_category_slug) : null,
      isActive: toBool(t.is_active),
    })),
    categories: categories.map((c) => ({
      id: String(c.id),
      slug: String(c.slug),
      name: String(c.name),
      description: String(c.description),
      iconName: String(c.icon_name),
      defaultTeamId: c.default_team_id ? String(c.default_team_id) : null,
      sortOrder: Number(c.sort_order),
      isActive: toBool(c.is_active),
    })),
    subcategories: subcategories.map((s) => ({
      id: String(s.id),
      categoryId: String(s.category_id),
      slug: String(s.slug),
      name: String(s.name),
      description: String(s.description),
      defaultPriority: String(s.default_priority),
      defaultTeamId: s.default_team_id ? String(s.default_team_id) : null,
      requiredFields: parseJson<string[]>(s.required_fields_json, []),
      sortOrder: Number(s.sort_order),
      isActive: toBool(s.is_active),
    })),
    customFields: customFields.map((f) => ({
      id: String(f.id),
      fieldKey: String(f.field_key),
      label: String(f.label),
      fieldType: String(f.field_type),
      placeholder: f.placeholder ? String(f.placeholder) : '',
      helpText: f.help_text ? String(f.help_text) : '',
      options: parseJson<{value: string; label: string}[]>(f.options_json, []),
      categoryId: f.category_id ? String(f.category_id) : null,
      subcategoryId: f.subcategory_id ? String(f.subcategory_id) : null,
      required: toBool(f.required),
      sortOrder: Number(f.sort_order),
      isActive: toBool(f.is_active),
    })),
    statuses: statuses.map((s) => ({
      slug: String(s.slug),
      label: String(s.label),
      description: String(s.description),
      colorToken: String(s.color_token),
      sortOrder: Number(s.sort_order),
      isActive: toBool(s.is_active),
    })),
    priorities: priorities.map((p) => ({
      slug: String(p.slug),
      label: String(p.label),
      colorToken: String(p.color_token),
      slaFirstResponseHours: Number(p.sla_first_response_hours),
      sortOrder: Number(p.sort_order),
      isActive: toBool(p.is_active),
    })),
    cannedMessages: cannedMessages.map((c) => ({
      id: String(c.id),
      title: String(c.title),
      shortcut: String(c.shortcut),
      categorySlug: c.category_slug ? String(c.category_slug) : null,
      visibility: String(c.visibility) as 'public' | 'internal',
      body: String(c.body),
      tags: parseJson<string[]>(c.tags_json, []),
      usageCount: Number(c.usage_count),
      isActive: toBool(c.is_active),
    })),
    automationRules: automationRules.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      description: String(r.description),
      triggerEvent: String(r.trigger_event),
      conditions: parseJson<unknown[]>(r.conditions_json, []),
      actions: parseJson<unknown[]>(r.actions_json, []),
      priorityOrder: Number(r.priority_order),
      runOncePerTicket: toBool(r.run_once_per_ticket),
      isEnabled: toBool(r.is_enabled),
      lastRunAtIso: r.last_run_at ? String(r.last_run_at) : null,
      runCount: Number(r.run_count),
    })),
    automationRuns: automationRuns.map((r) => ({
      id: String(r.id),
      ruleId: String(r.rule_id),
      ruleName: String(r.rule_name),
      ticketId: String(r.ticket_id),
      status: String(r.status),
      details: parseJson<Record<string, unknown>>(r.details_json, {}),
      errorMessage: r.error_message ? String(r.error_message) : null,
      executedAtIso: String(r.executed_at),
    })),
    cronRuns: cronRuns.map((cr) => ({
      id: String(cr.id),
      triggerSource: String(cr.trigger_source),
      status: String(cr.status),
      startedAtIso: String(cr.started_at),
      finishedAtIso: cr.finished_at ? String(cr.finished_at) : null,
      durationMs: cr.duration_ms !== null && cr.duration_ms !== undefined ? Number(cr.duration_ms) : null,
      summary: parseJson<Record<string, unknown>>(cr.summary_json, {}),
      errors: parseJson<unknown[]>(cr.errors_json, []),
    })),
    emailTemplates: emailTemplates.map((t) => ({
      id: String(t.id),
      templateKey: String(t.template_key),
      name: String(t.name),
      description: String(t.description),
      subjectTemplate: String(t.subject_template),
      bodyTemplate: String(t.body_template),
      isEnabled: toBool(t.is_enabled),
      updatedAtIso: String(t.updated_at),
    })),
    emailLogs: emailLogs.map((l) => ({
      id: String(l.id),
      ticketId: l.ticket_id ? String(l.ticket_id) : null,
      templateKey: String(l.template_key),
      recipientEmail: String(l.recipient_email),
      subject: String(l.subject),
      status: String(l.status),
      provider: String(l.provider),
      errorMessage: l.error_message ? String(l.error_message) : null,
      createdAtIso: String(l.created_at),
    })),
    kbCategories: kbCategories.map((kc) => ({
      id: String(kc.id),
      slug: String(kc.slug),
      name: String(kc.name),
      description: String(kc.description),
      sortOrder: Number(kc.sort_order),
      isActive: toBool(kc.is_active),
    })),
    kbArticles: kbArticles.map((a) => ({
      id: String(a.id),
      slug: String(a.slug),
      title: String(a.title),
      excerpt: String(a.excerpt),
      content: String(a.content),
      categoryId: String(a.category_id),
      sectionName: String(a.section_name),
      tags: parseJson<string[]>(a.tags_json, []),
      attachments:
        kbAttsByArticle.get(String(a.id)) ??
        parseJson<
          {
            id: string;
            originalName: string;
            mimeType: string;
            extension: string;
            sizeBytes: number;
            isImage: boolean;
            url: string;
            downloadUrl: string;
          }[]
        >(a.attachments_json, []),
      relatedArticleIds: parseJson<string[]>(a.related_article_ids_json, []),
      status: String(a.status) as 'draft' | 'published',
      isPopular: toBool(a.is_popular),
      viewsCount: Number(a.views_count),
      helpfulYes: Number(a.helpful_yes),
      helpfulNo: Number(a.helpful_no),
      authorName: String(a.author_name),
      publishedAtIso: a.published_at ? String(a.published_at) : null,
      updatedAtIso: String(a.updated_at),
    })),
    tags: tags.map((tg) => ({
      id: String(tg.id),
      name: String(tg.name),
      colorToken: String(tg.color_token),
      description: String(tg.description ?? ''),
      isActive: toBool(tg.is_active),
    })),
    csatFeedback: csatFeedback.map((f) => ({
      id: String(f.id),
      ticketId: String(f.ticket_id),
      ticketCode: String(f.ticket_code ?? f.ticket_id),
      ticketSubject: String(f.ticket_subject ?? ''),
      customerHandle: f.customer_handle ? String(f.customer_handle) : null,
      agentHandle: f.agent_handle ? String(f.agent_handle) : null,
      rating: Number(f.rating),
      issueResolved: String(f.issue_resolved),
      agentRating: Number(f.agent_rating),
      feedbackText: f.feedback_text ? String(f.feedback_text) : null,
      suggestionsText: f.suggestions_text ? String(f.suggestions_text) : null,
      createdAtIso: String(f.created_at),
    })),
    auditLogs: auditLogs.map((l) => ({
      id: String(l.id),
      actorHandle: String(l.actor_handle),
      action: String(l.action),
      targetType: String(l.target_type),
      targetId: String(l.target_id),
      details: parseJson<Record<string, unknown>>(l.details_json, {}),
      createdAtIso: String(l.created_at),
    })),
    emailConfig: emailConfigStatus ?? null,
    settings,
  };
}

export async function upsertStaffAssignment(
  db: MapleDatabase,
  actor: ResolvedSupportStaffContext,
  input: {
    userIdentifier: string;
    roleSlug: string;
    teamId: string | null;
    availability?: 'online' | 'offline' | 'away';
    signatureText?: string | null;
    isActive?: boolean;
  },
) {
  const cleaned = input.userIdentifier.trim().replace(/^@+/, '').toLowerCase();
  const user = await db.queryOne<{id: string; handle: string}>(
    `SELECT id, handle FROM maple_users WHERE id = $1 OR handle_lower = $2 OR primary_email_lower = $2`,
    [input.userIdentifier.trim(), cleaned],
  );
  if (!user) return {ok: false as const, status: 404, error: 'Maple user not found.'};

  const roleExists = await db.queryOne<{slug: string}>(
    `SELECT slug FROM support_roles WHERE slug = $1`,
    [input.roleSlug],
  );
  if (!roleExists) return {ok: false as const, status: 400, error: 'Invalid support role.'};

  const nowIso = new Date().toISOString();
  const existing = await db.queryOne<{user_id: string}>(
    `SELECT user_id FROM support_staff_members WHERE user_id = $1`,
    [user.id],
  );

  if (existing) {
    await db.execute(
      `UPDATE support_staff_members
       SET role_slug = $1, team_id = $2, availability = $3, signature_text = $4, is_active = $5, updated_at = $6
       WHERE user_id = $7`,
      [
        input.roleSlug,
        input.teamId,
        input.availability ?? 'online',
        input.signatureText ?? null,
        input.isActive === false ? 0 : 1,
        nowIso,
        user.id,
      ],
    );
  } else {
    await db.execute(
      `INSERT INTO support_staff_members (user_id, role_slug, team_id, availability, max_concurrent_tickets, signature_text, is_active, assigned_at, updated_at)
       VALUES ($1, $2, $3, $4, 25, $5, $6, $7, $8)`,
      [
        user.id,
        input.roleSlug,
        input.teamId,
        input.availability ?? 'online',
        input.signatureText ?? null,
        input.isActive === false ? 0 : 1,
        nowIso,
        nowIso,
      ],
    );
  }

  await logAdminAction(db, actor, 'staff_member_updated', 'support_staff', user.id, {
    handle: user.handle,
    roleSlug: input.roleSlug,
    teamId: input.teamId,
    isActive: input.isActive !== false,
  });

  return {ok: true as const};
}

export async function removeStaffAssignment(
  db: MapleDatabase,
  actor: ResolvedSupportStaffContext,
  targetUserId: string,
) {
  if (targetUserId === actor.userId) {
    return {ok: false as const, status: 400, error: 'You cannot remove your own Support Staff assignment.'};
  }
  const target = await db.queryOne<{user_id: string; role_slug: string}>(
    `SELECT user_id, role_slug FROM support_staff_members WHERE user_id = $1`,
    [targetUserId],
  );
  if (!target) {
    return {ok: false as const, status: 404, error: 'Staff assignment not found (system account admins remain authorized via Maple role).'};
  }
  if (target.role_slug === 'owner') {
    const owners = await db.queryAll<{user_id: string}>(
      `SELECT user_id FROM support_staff_members WHERE role_slug = 'owner' AND is_active = 1`,
    );
    const adminUsers = await db.queryAll<{id: string}>(
      `SELECT id FROM maple_users WHERE role = 'admin'`,
    );
    const totalOwnerLike = new Set([...owners.map((o) => o.user_id), ...adminUsers.map((a) => a.id)]);
    if (totalOwnerLike.size <= 1) {
      return {ok: false as const, status: 400, error: 'Cannot remove the sole active Support Owner.'};
    }
  }
  await db.execute(`DELETE FROM support_staff_members WHERE user_id = $1`, [targetUserId]);
  await logAdminAction(db, actor, 'staff_member_removed', 'support_staff', targetUserId);
  return {ok: true as const};
}

export async function saveRolePermissions(
  db: MapleDatabase,
  actor: ResolvedSupportStaffContext,
  input: {slug: string; name: string; description: string; permissions: SupportPermission[]},
) {
  const safePerms = input.permissions.filter((p) => ALL_SUPPORT_PERMISSIONS.includes(p));
  const finalSlug = slugify(input.slug || input.name) || 'custom_role';
  const nowIso = new Date().toISOString();
  const existing = await db.queryOne<{slug: string}>(
    `SELECT slug FROM support_roles WHERE slug = $1`,
    [finalSlug],
  );
  if (existing) {
    await db.execute(
      `UPDATE support_roles SET name = $1, description = $2, permissions_json = $3, updated_at = $4 WHERE slug = $5`,
      [input.name.trim(), input.description.trim(), JSON.stringify(safePerms), nowIso, finalSlug],
    );
  } else {
    await db.execute(
      `INSERT INTO support_roles (slug, name, description, permissions_json, priority_order, is_system, created_at, updated_at)
       VALUES ($1, $2, $3, $4, 15, 0, $5, $6)`,
      [finalSlug, input.name.trim(), input.description.trim(), JSON.stringify(safePerms), nowIso, nowIso],
    );
  }
  await logAdminAction(db, actor, 'support_role_saved', 'support_role', finalSlug, {
    permissionsCount: safePerms.length,
  });
  return finalSlug;
}

export async function deleteSupportRole(
  db: MapleDatabase,
  actor: ResolvedSupportStaffContext,
  slug: string,
) {
  const existing = await db.queryOne<{slug: string; is_system: number | boolean}>(
    `SELECT slug, is_system FROM support_roles WHERE slug = $1`,
    [slug],
  );
  if (!existing) {
    return {ok: false as const, status: 404, error: 'Role not found.'};
  }
  if (toBool(existing.is_system)) {
    return {ok: false as const, status: 400, error: 'Built-in system roles cannot be deleted.'};
  }
  const assigned = await db.queryOne<{user_id: string}>(
    `SELECT user_id FROM support_staff_members WHERE role_slug = $1`,
    [slug],
  );
  if (assigned) {
    return {ok: false as const, status: 409, error: 'Reassign staff members away from this role before deleting it.'};
  }
  await db.execute(`DELETE FROM support_roles WHERE slug = $1`, [slug]);
  await logAdminAction(db, actor, 'support_role_deleted', 'support_role', slug);
  return {ok: true as const};
}

export async function upsertTeam(
  db: MapleDatabase,
  actor: ResolvedSupportStaffContext,
  input: {id?: string; name: string; description: string; defaultCategorySlug?: string | null; isActive?: boolean},
) {
  const nowIso = new Date().toISOString();
  const id = input.id || `team_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const slug = slugify(input.name) || id;
  if (input.id) {
    await db.execute(
      `UPDATE support_teams SET slug = $1, name = $2, description = $3, default_category_slug = $4, is_active = $5, updated_at = $6 WHERE id = $7`,
      [slug, input.name.trim(), input.description.trim(), input.defaultCategorySlug ?? null, input.isActive === false ? 0 : 1, nowIso, input.id],
    );
  } else {
    await db.execute(
      `INSERT INTO support_teams (id, slug, name, description, default_category_slug, is_active, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [id, slug, input.name.trim(), input.description.trim(), input.defaultCategorySlug ?? null, input.isActive === false ? 0 : 1, nowIso, nowIso],
    );
  }
  await logAdminAction(db, actor, 'support_team_saved', 'support_team', id, {name: input.name});
  return id;
}

export async function deleteTeam(
  db: MapleDatabase,
  actor: ResolvedSupportStaffContext,
  id: string,
) {
  await db.transaction(async (tx) => {
    await tx.execute(`UPDATE support_staff_members SET team_id = NULL WHERE team_id = $1`, [id]);
    await tx.execute(`UPDATE support_categories SET default_team_id = NULL WHERE default_team_id = $1`, [id]);
    await tx.execute(`UPDATE support_subcategories SET default_team_id = NULL WHERE default_team_id = $1`, [id]);
    await tx.execute(`UPDATE support_tickets SET assigned_team_id = NULL WHERE assigned_team_id = $1`, [id]);
    await tx.execute(`DELETE FROM support_teams WHERE id = $1`, [id]);
  });
  await logAdminAction(db, actor, 'support_team_deleted', 'support_team', id);
}

export async function upsertCategory(
  db: MapleDatabase,
  actor: ResolvedSupportStaffContext,
  input: {
    id?: string;
    slug?: string;
    name: string;
    description: string;
    iconName?: string;
    defaultTeamId?: string | null;
    sortOrder?: number;
    isActive?: boolean;
  },
) {
  const nowIso = new Date().toISOString();
  const id = input.id || `cat_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const slug = slugify(input.slug || input.name) || id;
  const iconName = (input.iconName || 'LifeBuoy').trim().slice(0, 48) || 'LifeBuoy';
  if (input.id) {
    await db.execute(
      `UPDATE support_categories
       SET slug = $1, name = $2, description = $3, icon_name = $4, default_team_id = $5, sort_order = $6, is_active = $7, updated_at = $8
       WHERE id = $9`,
      [slug, input.name.trim(), input.description.trim(), iconName, input.defaultTeamId ?? null, Number(input.sortOrder ?? 10), input.isActive === false ? 0 : 1, nowIso, input.id],
    );
  } else {
    await db.execute(
      `INSERT INTO support_categories (id, slug, name, description, icon_name, default_team_id, sort_order, is_active, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [id, slug, input.name.trim(), input.description.trim(), iconName, input.defaultTeamId ?? null, Number(input.sortOrder ?? 10), input.isActive === false ? 0 : 1, nowIso, nowIso],
    );
  }
  await logAdminAction(db, actor, 'support_category_saved', 'support_category', id, {name: input.name, slug});
  return id;
}

export async function deleteCategory(
  db: MapleDatabase,
  actor: ResolvedSupportStaffContext,
  id: string,
) {
  await db.transaction(async (tx) => {
    await tx.execute(`DELETE FROM support_subcategories WHERE category_id = $1`, [id]);
    await tx.execute(`UPDATE support_custom_fields SET category_id = NULL WHERE category_id = $1`, [id]);
    await tx.execute(`DELETE FROM support_categories WHERE id = $1`, [id]);
  });
  await logAdminAction(db, actor, 'support_category_deleted', 'support_category', id);
}

export async function upsertSubcategory(
  db: MapleDatabase,
  actor: ResolvedSupportStaffContext,
  input: {
    id?: string;
    categoryId: string;
    name: string;
    description: string;
    defaultPriority?: string;
    defaultTeamId?: string | null;
    requiredFields?: string[];
    sortOrder?: number;
    isActive?: boolean;
  },
) {
  const nowIso = new Date().toISOString();
  const id = input.id || `sub_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const slug = slugify(input.name) || id;
  if (input.id) {
    await db.execute(
      `UPDATE support_subcategories
       SET category_id = $1, name = $2, description = $3, default_priority = $4, default_team_id = $5,
           required_fields_json = $6, sort_order = $7, is_active = $8, updated_at = $9
       WHERE id = $10`,
      [
        input.categoryId,
        input.name.trim(),
        input.description.trim(),
        input.defaultPriority ?? 'normal',
        input.defaultTeamId ?? null,
        JSON.stringify(input.requiredFields ?? []),
        Number(input.sortOrder ?? 10),
        input.isActive === false ? 0 : 1,
        nowIso,
        input.id,
      ],
    );
  } else {
    await db.execute(
      `INSERT INTO support_subcategories (id, category_id, slug, name, description, default_priority, default_team_id, required_fields_json, sort_order, is_active, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        id,
        input.categoryId,
        slug,
        input.name.trim(),
        input.description.trim(),
        input.defaultPriority ?? 'normal',
        input.defaultTeamId ?? null,
        JSON.stringify(input.requiredFields ?? []),
        Number(input.sortOrder ?? 10),
        input.isActive === false ? 0 : 1,
        nowIso,
        nowIso,
      ],
    );
  }
  await logAdminAction(db, actor, 'support_subcategory_saved', 'support_subcategory', id, {name: input.name});
  return id;
}

export async function upsertCustomField(
  db: MapleDatabase,
  actor: ResolvedSupportStaffContext,
  input: {
    id?: string;
    fieldKey: string;
    label: string;
    fieldType: 'text' | 'textarea' | 'select' | 'checkbox' | 'url' | 'version';
    placeholder?: string;
    helpText?: string;
    options?: {value: string; label: string}[];
    categoryId?: string | null;
    subcategoryId?: string | null;
    required?: boolean;
    sortOrder?: number;
    isActive?: boolean;
  },
) {
  const nowIso = new Date().toISOString();
  const id = input.id || `fld_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const key = input.fieldKey.trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_');

  if (input.id) {
    await db.execute(
      `UPDATE support_custom_fields
       SET label = $1, field_type = $2, placeholder = $3, help_text = $4, options_json = $5,
           category_id = $6, subcategory_id = $7, required = $8, sort_order = $9, is_active = $10, updated_at = $11
       WHERE id = $12`,
      [
        input.label.trim(),
        input.fieldType,
        input.placeholder ?? '',
        input.helpText ?? '',
        JSON.stringify(input.options ?? []),
        input.categoryId || null,
        input.subcategoryId || null,
        input.required ? 1 : 0,
        Number(input.sortOrder ?? 10),
        input.isActive === false ? 0 : 1,
        nowIso,
        input.id,
      ],
    );
  } else {
    await db.execute(
      `INSERT INTO support_custom_fields (id, field_key, label, field_type, placeholder, help_text, options_json, category_id, subcategory_id, required, sort_order, is_active, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [
        id,
        key,
        input.label.trim(),
        input.fieldType,
        input.placeholder ?? '',
        input.helpText ?? '',
        JSON.stringify(input.options ?? []),
        input.categoryId || null,
        input.subcategoryId || null,
        input.required ? 1 : 0,
        Number(input.sortOrder ?? 10),
        input.isActive === false ? 0 : 1,
        nowIso,
        nowIso,
      ],
    );
  }
  await logAdminAction(db, actor, 'support_custom_field_saved', 'support_custom_field', id, {
    fieldKey: key,
    label: input.label,
  });
  return id;
}

export async function upsertCannedMessage(
  db: MapleDatabase,
  actor: ResolvedSupportStaffContext,
  input: {
    id?: string;
    title: string;
    shortcut: string;
    categorySlug?: string | null;
    visibility?: 'public' | 'internal';
    body: string;
    tags?: string[];
    isActive?: boolean;
  },
) {
  const nowIso = new Date().toISOString();
  const id = input.id || `can_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  if (input.id) {
    await db.execute(
      `UPDATE support_canned_messages
       SET title = $1, shortcut = $2, category_slug = $3, visibility = $4, body = $5, tags_json = $6, is_active = $7, updated_at = $8
       WHERE id = $9`,
      [
        input.title.trim(),
        input.shortcut.trim(),
        input.categorySlug ?? null,
        input.visibility ?? 'public',
        input.body.trim(),
        JSON.stringify(input.tags ?? []),
        input.isActive === false ? 0 : 1,
        nowIso,
        input.id,
      ],
    );
  } else {
    await db.execute(
      `INSERT INTO support_canned_messages (id, title, shortcut, category_slug, visibility, body, tags_json, usage_count, is_active, created_by_user_id, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 0, $8, $9, $10, $11)`,
      [
        id,
        input.title.trim(),
        input.shortcut.trim(),
        input.categorySlug ?? null,
        input.visibility ?? 'public',
        input.body.trim(),
        JSON.stringify(input.tags ?? []),
        input.isActive === false ? 0 : 1,
        actor.userId,
        nowIso,
        nowIso,
      ],
    );
  }
  await logAdminAction(db, actor, 'canned_message_saved', 'support_canned_message', id, {title: input.title});
  return id;
}

export async function upsertAutomationRule(
  db: MapleDatabase,
  actor: ResolvedSupportStaffContext,
  input: {
    id?: string;
    name: string;
    description: string;
    triggerEvent: 'ticket_created' | 'customer_reply' | 'agent_reply' | 'schedule_tick';
    conditions: unknown[];
    actions: unknown[];
    priorityOrder?: number;
    runOncePerTicket?: boolean;
    isEnabled?: boolean;
  },
) {
  const nowIso = new Date().toISOString();
  const id = input.id || `rule_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  if (input.id) {
    await db.execute(
      `UPDATE support_automation_rules
       SET name = $1, description = $2, trigger_event = $3, conditions_json = $4, actions_json = $5,
           priority_order = $6, run_once_per_ticket = $7, is_enabled = $8, updated_at = $9
       WHERE id = $10`,
      [
        input.name.trim(),
        input.description.trim(),
        input.triggerEvent,
        JSON.stringify(input.conditions ?? []),
        JSON.stringify(input.actions ?? []),
        Number(input.priorityOrder ?? 10),
        input.runOncePerTicket === false ? 0 : 1,
        input.isEnabled === false ? 0 : 1,
        nowIso,
        input.id,
      ],
    );
  } else {
    await db.execute(
      `INSERT INTO support_automation_rules (id, name, description, trigger_event, conditions_json, actions_json, priority_order, run_once_per_ticket, is_enabled, run_count, created_by_user_id, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 0, $10, $11, $12)`,
      [
        id,
        input.name.trim(),
        input.description.trim(),
        input.triggerEvent,
        JSON.stringify(input.conditions ?? []),
        JSON.stringify(input.actions ?? []),
        Number(input.priorityOrder ?? 10),
        input.runOncePerTicket === false ? 0 : 1,
        input.isEnabled === false ? 0 : 1,
        actor.userId,
        nowIso,
        nowIso,
      ],
    );
  }
  await logAdminAction(db, actor, 'automation_rule_saved', 'support_automation_rule', id, {name: input.name});
  return id;
}

export async function updateEmailTemplate(
  db: MapleDatabase,
  actor: ResolvedSupportStaffContext,
  input: {
    templateKey: string;
    subjectTemplate: string;
    bodyTemplate: string;
    isEnabled: boolean;
  },
) {
  const nowIso = new Date().toISOString();
  await db.execute(
    `UPDATE support_email_templates
     SET subject_template = $1, body_template = $2, is_enabled = $3, updated_by_user_id = $4, updated_at = $5
     WHERE template_key = $6`,
    [
      input.subjectTemplate.trim(),
      input.bodyTemplate.trim(),
      input.isEnabled ? 1 : 0,
      actor.userId,
      nowIso,
      input.templateKey,
    ],
  );
  await logAdminAction(db, actor, 'email_template_updated', 'support_email_template', input.templateKey);
}

export async function deleteSubcategory(
  db: MapleDatabase,
  actor: ResolvedSupportStaffContext,
  id: string,
) {
  await db.transaction(async (tx) => {
    await tx.execute(`UPDATE support_custom_fields SET subcategory_id = NULL WHERE subcategory_id = $1`, [id]);
    await tx.execute(`DELETE FROM support_subcategories WHERE id = $1`, [id]);
  });
  await logAdminAction(db, actor, 'support_subcategory_deleted', 'support_subcategory', id);
}

export async function deleteCustomField(
  db: MapleDatabase,
  actor: ResolvedSupportStaffContext,
  id: string,
) {
  await db.execute(`DELETE FROM support_custom_fields WHERE id = $1`, [id]);
  await logAdminAction(db, actor, 'support_custom_field_deleted', 'support_custom_field', id);
}

export async function deleteTag(
  db: MapleDatabase,
  actor: ResolvedSupportStaffContext,
  id: string,
) {
  await db.execute(`DELETE FROM support_tags WHERE id = $1`, [id]);
  await logAdminAction(db, actor, 'support_tag_deleted', 'support_tag', id);
}

export async function upsertKbCategory(
  db: MapleDatabase,
  actor: ResolvedSupportStaffContext,
  input: {
    id?: string;
    slug?: string;
    name: string;
    description: string;
    sortOrder?: number;
    isActive?: boolean;
  },
) {
  const nowIso = new Date().toISOString();
  const id = input.id || `kbc_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const slug = slugify(input.slug || input.name) || id;
  if (input.id) {
    await db.execute(
      `UPDATE support_kb_categories SET slug = $1, name = $2, description = $3, sort_order = $4, is_active = $5 WHERE id = $6`,
      [slug, input.name.trim(), input.description.trim(), Number(input.sortOrder ?? 10), input.isActive === false ? 0 : 1, input.id],
    );
  } else {
    await db.execute(
      `INSERT INTO support_kb_categories (id, slug, name, description, sort_order, is_active, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, slug, input.name.trim(), input.description.trim(), Number(input.sortOrder ?? 10), input.isActive === false ? 0 : 1, nowIso],
    );
  }
  await logAdminAction(db, actor, 'kb_category_saved', 'support_kb_category', id, {name: input.name, slug});
  return id;
}

export async function deleteKbCategory(
  db: MapleDatabase,
  actor: ResolvedSupportStaffContext,
  id: string,
) {
  const inUse = await db.queryOne<{id: string}>(
    `SELECT id FROM support_kb_articles WHERE category_id = $1`,
    [id],
  );
  if (inUse) {
    return {ok: false as const, status: 409, error: 'Move or delete Knowledge Base articles in this category before removing it.'};
  }
  await db.execute(`DELETE FROM support_kb_categories WHERE id = $1`, [id]);
  await logAdminAction(db, actor, 'kb_category_deleted', 'support_kb_category', id);
  return {ok: true as const};
}

export async function upsertKbArticle(
  db: MapleDatabase,
  actor: ResolvedSupportStaffContext,
  input: {
    id?: string;
    title: string;
    slug?: string;
    excerpt: string;
    content: string;
    categoryId: string;
    sectionName?: string;
    tags?: string[];
    attachmentIds?: string[];
    relatedArticleIds?: string[];
    status: 'draft' | 'published';
    isPopular?: boolean;
  },
) {
  const nowIso = new Date().toISOString();
  const id = input.id || `kba_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const finalSlug = slugify(input.slug || input.title) || id;

  // Verify attachments belong to no ticket (either uploaded for this article or unlinked uploader owned)
  const attachmentRefs: {
    id: string;
    originalName: string;
    mimeType: string;
    extension: string;
    sizeBytes: number;
    isImage: boolean;
    url: string;
    downloadUrl: string;
  }[] = [];

  if (Array.isArray(input.attachmentIds)) {
    for (const attId of input.attachmentIds) {
      const attRow = await db.queryOne<{
        id: string;
        ticket_id: string | null;
        article_id: string | null;
        uploader_user_id: string | null;
        original_name: string;
        mime_type: string;
        extension: string;
        size_bytes: number;
      }>(
        `SELECT id, ticket_id, article_id, uploader_user_id, original_name, mime_type, extension, size_bytes
         FROM support_attachments WHERE id = $1`,
        [attId],
      );
      if (!attRow || attRow.ticket_id) continue;
      if (attRow.article_id && attRow.article_id !== id) continue;
      const url = `/api/v1/support/attachments/${attRow.id}`;
      attachmentRefs.push({
        id: attRow.id,
        originalName: attRow.original_name,
        mimeType: attRow.mime_type,
        extension: attRow.extension,
        sizeBytes: Number(attRow.size_bytes),
        isImage: attRow.mime_type.startsWith('image/'),
        url,
        downloadUrl: url,
      });
    }
  }

  if (input.id) {
    const existing = await db.queryOne<{published_at: string | null; attachments_json: string}>(
      `SELECT published_at, attachments_json FROM support_kb_articles WHERE id = $1`,
      [input.id],
    );
    const pubAt =
      input.status === 'published' ? existing?.published_at ?? nowIso : null;
    const finalAttachmentsJson =
      input.attachmentIds !== undefined
        ? JSON.stringify(attachmentRefs)
        : existing?.attachments_json ?? '[]';

    await db.execute(
      `UPDATE support_kb_articles
       SET slug = $1, title = $2, excerpt = $3, content = $4, category_id = $5, section_name = $6,
           tags_json = $7, attachments_json = $8, related_article_ids_json = $9, status = $10, is_popular = $11,
           published_at = $12, updated_at = $13
       WHERE id = $14`,
      [
        finalSlug,
        input.title.trim(),
        input.excerpt.trim(),
        input.content.trim(),
        input.categoryId,
        (input.sectionName ?? 'General').trim(),
        JSON.stringify(input.tags ?? []),
        finalAttachmentsJson,
        JSON.stringify(input.relatedArticleIds ?? []),
        input.status,
        input.isPopular ? 1 : 0,
        pubAt,
        nowIso,
        input.id,
      ],
    );
  } else {
    await db.execute(
      `INSERT INTO support_kb_articles (
        id, slug, title, excerpt, content, category_id, section_name, tags_json,
        attachments_json, related_article_ids_json, status, is_popular, views_count,
        helpful_yes, helpful_no, author_user_id, author_name, published_at, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 0, 0, 0, $13, $14, $15, $16, $17)`,
      [
        id,
        finalSlug,
        input.title.trim(),
        input.excerpt.trim(),
        input.content.trim(),
        input.categoryId,
        (input.sectionName ?? 'General').trim(),
        JSON.stringify(input.tags ?? []),
        JSON.stringify(attachmentRefs),
        JSON.stringify(input.relatedArticleIds ?? []),
        input.status,
        input.isPopular ? 1 : 0,
        actor.userId,
        `@${actor.handle}`,
        input.status === 'published' ? nowIso : null,
        nowIso,
        nowIso,
      ],
    );
  }

  if (input.attachmentIds !== undefined) {
    const keepIds = new Set(attachmentRefs.map((a) => a.id));
    const currentLinked = await db.queryAll<{id: string}>(
      `SELECT id FROM support_attachments WHERE article_id = $1`,
      [id],
    );
    for (const row of currentLinked) {
      if (!keepIds.has(row.id)) {
        await db.execute(`UPDATE support_attachments SET article_id = NULL WHERE id = $1`, [row.id]);
      }
    }
    for (const att of attachmentRefs) {
      await db.execute(`UPDATE support_attachments SET article_id = $1 WHERE id = $2`, [id, att.id]);
    }
  }

  await logAdminAction(db, actor, 'kb_article_saved', 'support_kb_article', id, {
    slug: finalSlug,
    status: input.status,
    attachmentsCount: attachmentRefs.length,
  });
  return {id, slug: finalSlug};
}

export async function updateSupportSettingsGroup(
  db: MapleDatabase,
  actor: ResolvedSupportStaffContext,
  settingKey: 'attachments' | 'inactivity' | 'csat' | 'tickets',
  value: Record<string, unknown>,
) {
  const nowIso = new Date().toISOString();
  await db.execute(
    `INSERT INTO support_settings (setting_key, value_json, updated_by_user_id, updated_at)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (setting_key) DO UPDATE SET value_json = $2, updated_by_user_id = $3, updated_at = $4`,
    [settingKey, JSON.stringify(value), actor.userId, nowIso],
  );
  await logAdminAction(db, actor, 'support_settings_updated', 'support_settings', settingKey, value);
}
