import crypto from 'node:crypto';
import type {MapleDatabase} from '../db/client.ts';
import {
  ALL_SUPPORT_PERMISSIONS,
  type ResolvedSupportStaffContext,
  type SupportPermission,
} from './supportRbac.ts';
import {getAllSupportSettings, logAdminAction} from './supportRepo.ts';
import {normalizeSupportAgentDisplayName} from '../../shared/supportAgentName.ts';
import {normalizeKbIconName, sanitizeKbImageUrl} from '../../shared/supportKbVisuals.ts';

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
    agentIcons,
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
    listAgentIcons(db),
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
      requireAuth: toBool(c.require_auth),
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
      requireAuth: toBool(s.require_auth),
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
      validation: parseJson<{minLength?: number; maxLength?: number; pattern?: string}>(
        f.validation_json,
        {},
      ),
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
      iconName: kc.icon_name ? String(kc.icon_name) : 'BookOpen',
      imageUrl: kc.image_url ? String(kc.image_url) : null,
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
      iconName: a.icon_name ? String(a.icon_name) : null,
      imageUrl: a.image_url ? String(a.image_url) : null,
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
    agentIcons,
  };
}

const SUPPORT_RANK_ERROR = 'You cannot give or change support permissions that you do not have yourself.';

async function loadSupportRolePermissions(
  db: MapleDatabase,
  slug: string,
): Promise<SupportPermission[]> {
  const row = await db.queryOne<{permissions_json: string}>(
    `SELECT permissions_json FROM support_roles WHERE slug = $1`,
    [slug],
  );
  if (!row) return [];
  try {
    const parsed: unknown = JSON.parse(row.permissions_json);
    return Array.isArray(parsed)
      ? ALL_SUPPORT_PERMISSIONS.filter((permission) => parsed.includes(permission))
      : [];
  } catch {
    return [];
  }
}

function holdsAllPermissions(
  actor: ResolvedSupportStaffContext,
  permissions: SupportPermission[],
): boolean {
  return permissions.every((permission) => actor.permissions.has(permission));
}

export async function upsertStaffAssignment(
  db: MapleDatabase,
  actor: ResolvedSupportStaffContext,
  input: {
    userIdentifier: string;
    roleSlug: string;
    teamId: string | null;
    availability?: 'online' | 'offline' | 'away';
    displayName?: string | null;
    signatureText?: string | null;
    isActive?: boolean;
  },
) {
  const cleaned = input.userIdentifier.trim().replace(/^@+/, '').toLowerCase();
  const user = await db.queryOne<{id: string; handle: string; role: string}>(
    `SELECT id, handle, role FROM maple_users WHERE id = $1 OR handle_lower = $2 OR primary_email_lower = $2`,
    [input.userIdentifier.trim(), cleaned],
  );
  if (!user) return {ok: false as const, status: 404, error: 'Maple user not found.'};

  const roleExists = await db.queryOne<{slug: string}>(
    `SELECT slug FROM support_roles WHERE slug = $1`,
    [input.roleSlug],
  );
  if (!roleExists) return {ok: false as const, status: 400, error: 'Invalid support role.'};

  const currentAssignment = await db.queryOne<{role_slug: string}>(
    `SELECT role_slug FROM support_staff_members WHERE user_id = $1`,
    [user.id],
  );
  const affectedPermissions = [
    ...(await loadSupportRolePermissions(db, input.roleSlug)),
    ...(currentAssignment
      ? await loadSupportRolePermissions(db, currentAssignment.role_slug)
      : []),
    ...(user.role === 'admin' ? ALL_SUPPORT_PERMISSIONS : []),
  ];
  if (!holdsAllPermissions(actor, affectedPermissions)) {
    return {ok: false as const, status: 403, error: SUPPORT_RANK_ERROR};
  }

  const normalizedDisplayName =
    input.displayName !== undefined
      ? normalizeSupportAgentDisplayName(input.displayName)
      : null;
  if (normalizedDisplayName && !normalizedDisplayName.ok) {
    return {ok: false as const, status: 400, error: normalizedDisplayName.error};
  }

  const nowIso = new Date().toISOString();
  const existing = await db.queryOne<{user_id: string; display_name?: string | null}>(
    `SELECT user_id, display_name FROM support_staff_members WHERE user_id = $1`,
    [user.id],
  );

  const nextDisplayName = normalizedDisplayName
    ? normalizedDisplayName.displayName
    : (existing?.display_name ?? null);

  if (existing) {
    await db.execute(
      `UPDATE support_staff_members
       SET role_slug = $1, team_id = $2, availability = $3, display_name = $4, signature_text = $5, is_active = $6, updated_at = $7
       WHERE user_id = $8`,
      [
        input.roleSlug,
        input.teamId,
        input.availability ?? 'online',
        nextDisplayName,
        input.signatureText ?? null,
        input.isActive === false ? 0 : 1,
        nowIso,
        user.id,
      ],
    );
  } else {
    await db.execute(
      `INSERT INTO support_staff_members (user_id, role_slug, team_id, availability, max_concurrent_tickets, display_name, signature_text, is_active, assigned_at, updated_at)
       VALUES ($1, $2, $3, $4, 25, $5, $6, $7, $8, $9)`,
      [
        user.id,
        input.roleSlug,
        input.teamId,
        input.availability ?? 'online',
        nextDisplayName,
        input.signatureText ?? null,
        input.isActive === false ? 0 : 1,
        nowIso,
        nowIso,
      ],
    );
  }

  await logAdminAction(db, actor, 'staff_member_updated', 'support_staff', user.id, {
    handle: user.handle,
    displayName: nextDisplayName,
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
  if (!holdsAllPermissions(actor, await loadSupportRolePermissions(db, target.role_slug))) {
    return {ok: false as const, status: 403, error: SUPPORT_RANK_ERROR};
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
  if (
    !holdsAllPermissions(actor, [
      ...safePerms,
      ...(await loadSupportRolePermissions(db, finalSlug)),
    ])
  ) {
    return {ok: false as const, status: 403, error: SUPPORT_RANK_ERROR};
  }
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
  return {ok: true as const, slug: finalSlug};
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
  input: {
    id?: string;
    slug?: string;
    name: string;
    description: string;
    defaultCategorySlug?: string | null;
    isActive?: boolean;
  },
) {
  const cleanName = input.name.trim();
  if (cleanName.length < 2 || cleanName.length > 80) {
    return {ok: false as const, status: 400, error: 'Team name must be between 2 and 80 characters.'};
  }
  const nowIso = new Date().toISOString();
  const id = input.id?.trim() || `team_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const slug = slugify(input.slug || cleanName) || id;

  if (input.id) {
    const existing = await db.queryOne<{id: string}>(
      `SELECT id FROM support_teams WHERE id = $1`,
      [id],
    );
    if (!existing) {
      return {ok: false as const, status: 404, error: 'Support team not found.'};
    }
  }

  const slugOwner = await db.queryOne<{id: string}>(
    `SELECT id FROM support_teams WHERE slug = $1`,
    [slug],
  );
  if (slugOwner && slugOwner.id !== id) {
    return {ok: false as const, status: 409, error: `A support team with slug "${slug}" already exists.`};
  }

  const defaultCatSlug = input.defaultCategorySlug?.trim() || null;
  if (defaultCatSlug) {
    const catExists = await db.queryOne<{id: string}>(
      `SELECT id FROM support_categories WHERE slug = $1`,
      [defaultCatSlug],
    );
    if (!catExists) {
      return {ok: false as const, status: 400, error: 'Selected default category does not exist.'};
    }
  }

  if (input.id) {
    await db.execute(
      `UPDATE support_teams SET slug = $1, name = $2, description = $3, default_category_slug = $4, is_active = $5, updated_at = $6 WHERE id = $7`,
      [slug, cleanName, input.description.trim().slice(0, 300), defaultCatSlug, input.isActive === false ? 0 : 1, nowIso, id],
    );
  } else {
    await db.execute(
      `INSERT INTO support_teams (id, slug, name, description, default_category_slug, is_active, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [id, slug, cleanName, input.description.trim().slice(0, 300), defaultCatSlug, input.isActive === false ? 0 : 1, nowIso, nowIso],
    );
  }
  await logAdminAction(db, actor, 'support_team_saved', 'support_team', id, {name: cleanName, slug});
  return {ok: true as const, id};
}

export async function deleteTeam(
  db: MapleDatabase,
  actor: ResolvedSupportStaffContext,
  id: string,
  options?: {reassignTeamId?: string | null; unassignAgents?: boolean},
) {
  const existing = await db.queryOne<{id: string; name: string}>(
    `SELECT id, name FROM support_teams WHERE id = $1`,
    [id],
  );
  if (!existing) {
    return {ok: false as const, status: 404, error: 'Support team not found.'};
  }

  const [agentRow, totalTicketRow, openTicketRow, catRow, subRow] = await Promise.all([
    db.queryOne<{cnt: number | string}>(
      `SELECT COUNT(*) AS cnt FROM support_staff_members WHERE team_id = $1`,
      [id],
    ),
    db.queryOne<{cnt: number | string}>(
      `SELECT COUNT(*) AS cnt FROM support_tickets WHERE assigned_team_id = $1`,
      [id],
    ),
    db.queryOne<{cnt: number | string}>(
      `SELECT COUNT(*) AS cnt FROM support_tickets WHERE assigned_team_id = $1 AND workflow_status NOT IN ('solved', 'closed')`,
      [id],
    ),
    db.queryOne<{cnt: number | string}>(
      `SELECT COUNT(*) AS cnt FROM support_categories WHERE default_team_id = $1`,
      [id],
    ),
    db.queryOne<{cnt: number | string}>(
      `SELECT COUNT(*) AS cnt FROM support_subcategories WHERE default_team_id = $1`,
      [id],
    ),
  ]);

  const dependencies = {
    assignedAgents: Number(agentRow?.cnt ?? 0),
    totalTickets: Number(totalTicketRow?.cnt ?? 0),
    openTickets: Number(openTicketRow?.cnt ?? 0),
    defaultCategories: Number(catRow?.cnt ?? 0),
    defaultSubcategories: Number(subRow?.cnt ?? 0),
  };

  const reassignTeamId = options?.reassignTeamId?.trim() || null;
  if (reassignTeamId) {
    if (reassignTeamId === id) {
      return {ok: false as const, status: 400, error: 'Cannot reassign members to the same team being removed.'};
    }
    const targetTeam = await db.queryOne<{id: string; is_active: number | boolean}>(
      `SELECT id, is_active FROM support_teams WHERE id = $1`,
      [reassignTeamId],
    );
    if (!targetTeam || !toBool(targetTeam.is_active)) {
      return {ok: false as const, status: 400, error: 'Selected replacement support team must exist and be active.'};
    }
  }

  if (dependencies.assignedAgents > 0 && !reassignTeamId && options?.unassignAgents !== true) {
    return {
      ok: false as const,
      status: 409,
      code: 'TEAM_HAS_AGENTS',
      error: `Team "${existing.name}" has ${dependencies.assignedAgents} assigned agent(s). Reassign them to another team or choose to unassign them first.`,
      dependencies,
    };
  }

  const nowIso = new Date().toISOString();
  const mode = dependencies.totalTickets > 0 ? ('archived' as const) : ('deleted' as const);

  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE support_staff_members SET team_id = $1, updated_at = $2 WHERE team_id = $3`,
      [reassignTeamId, nowIso, id],
    );
    await tx.execute(
      `UPDATE support_categories SET default_team_id = $1, updated_at = $2 WHERE default_team_id = $3`,
      [reassignTeamId, nowIso, id],
    );
    await tx.execute(
      `UPDATE support_subcategories SET default_team_id = $1, updated_at = $2 WHERE default_team_id = $3`,
      [reassignTeamId, nowIso, id],
    );
    if (reassignTeamId && dependencies.openTickets > 0) {
      await tx.execute(
        `UPDATE support_tickets SET assigned_team_id = $1, updated_at = $2 WHERE assigned_team_id = $3 AND workflow_status NOT IN ('solved', 'closed')`,
        [reassignTeamId, nowIso, id],
      );
    }
    if (mode === 'archived') {
      await tx.execute(
        `UPDATE support_teams SET is_active = 0, updated_at = $1 WHERE id = $2`,
        [nowIso, id],
      );
    } else {
      await tx.execute(`DELETE FROM support_teams WHERE id = $1`, [id]);
    }
  });

  await logAdminAction(db, actor, mode === 'archived' ? 'support_team_archived' : 'support_team_deleted', 'support_team', id, {
    teamName: existing.name,
    reassignTeamId,
    unassignAgents: Boolean(options?.unassignAgents),
    dependencies,
  });

  return {
    ok: true as const,
    mode,
    dependencies,
    message:
      mode === 'archived'
        ? `Team "${existing.name}" was archived because ${dependencies.totalTickets} ticket(s) reference its history.`
        : `Team "${existing.name}" permanently deleted.`,
  };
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
    requireAuth?: boolean;
    isActive?: boolean;
  },
) {
  const cleanName = input.name.trim();
  if (cleanName.length < 2 || cleanName.length > 80) {
    return {ok: false as const, status: 400, error: 'Category name must be between 2 and 80 characters.'};
  }
  const nowIso = new Date().toISOString();
  const id = input.id?.trim() || `cat_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const slug = slugify(input.slug || cleanName) || id;
  const iconName = (input.iconName || 'LifeBuoy').trim().slice(0, 48) || 'LifeBuoy';

  if (input.id) {
    const existing = await db.queryOne<{id: string}>(
      `SELECT id FROM support_categories WHERE id = $1`,
      [id],
    );
    if (!existing) {
      return {ok: false as const, status: 404, error: 'Support category not found.'};
    }
  }

  const slugOwner = await db.queryOne<{id: string}>(
    `SELECT id FROM support_categories WHERE slug = $1`,
    [slug],
  );
  if (slugOwner && slugOwner.id !== id) {
    return {ok: false as const, status: 409, error: `A category with slug "${slug}" already exists.`};
  }

  const defaultTeamId = input.defaultTeamId?.trim() || null;
  if (defaultTeamId) {
    const teamExists = await db.queryOne<{id: string}>(
      `SELECT id FROM support_teams WHERE id = $1`,
      [defaultTeamId],
    );
    if (!teamExists) {
      return {ok: false as const, status: 400, error: 'Selected default team does not exist.'};
    }
  }

  const requireAuthInt = input.requireAuth === true ? 1 : 0;
  if (input.id) {
    await db.execute(
      `UPDATE support_categories
       SET slug = $1, name = $2, description = $3, icon_name = $4, default_team_id = $5, sort_order = $6, require_auth = $7, is_active = $8, updated_at = $9
       WHERE id = $10`,
      [slug, cleanName, input.description.trim().slice(0, 300), iconName, defaultTeamId, Number(input.sortOrder ?? 10), requireAuthInt, input.isActive === false ? 0 : 1, nowIso, id],
    );
  } else {
    await db.execute(
      `INSERT INTO support_categories (id, slug, name, description, icon_name, default_team_id, sort_order, require_auth, is_active, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [id, slug, cleanName, input.description.trim().slice(0, 300), iconName, defaultTeamId, Number(input.sortOrder ?? 10), requireAuthInt, input.isActive === false ? 0 : 1, nowIso, nowIso],
    );
  }
  await logAdminAction(db, actor, 'support_category_saved', 'support_category', id, {name: cleanName, slug, requireAuth: input.requireAuth === true});
  return {ok: true as const, id};
}

export async function deleteCategory(
  db: MapleDatabase,
  actor: ResolvedSupportStaffContext,
  id: string,
) {
  const existing = await db.queryOne<{id: string; slug: string; name: string}>(
    `SELECT id, slug, name FROM support_categories WHERE id = $1`,
    [id],
  );
  if (!existing) {
    return {ok: false as const, status: 404, error: 'Support category not found.'};
  }

  const [ticketRow, subRow] = await Promise.all([
    db.queryOne<{cnt: number | string}>(
      `SELECT COUNT(*) AS cnt
       FROM support_tickets
       WHERE category_slug = $1
          OR category = $2
          OR subcategory_id IN (SELECT id FROM support_subcategories WHERE category_id = $3)`,
      [existing.slug, existing.name, id],
    ),
    db.queryOne<{cnt: number | string}>(
      `SELECT COUNT(*) AS cnt FROM support_subcategories WHERE category_id = $1`,
      [id],
    ),
  ]);

  const ticketCount = Number(ticketRow?.cnt ?? 0);
  const subcategoryCount = Number(subRow?.cnt ?? 0);
  const nowIso = new Date().toISOString();
  const mode = ticketCount > 0 ? ('archived' as const) : ('deleted' as const);

  if (mode === 'archived') {
    await db.transaction(async (tx) => {
      await tx.execute(
        `UPDATE support_categories SET is_active = 0, updated_at = $1 WHERE id = $2`,
        [nowIso, id],
      );
      await tx.execute(
        `UPDATE support_subcategories SET is_active = 0, updated_at = $1 WHERE category_id = $2`,
        [nowIso, id],
      );
    });
  } else {
    await db.transaction(async (tx) => {
      await tx.execute(
        `UPDATE support_custom_fields
         SET category_id = NULL, subcategory_id = NULL, updated_at = $1
         WHERE category_id = $2
            OR subcategory_id IN (SELECT id FROM support_subcategories WHERE category_id = $2)`,
        [nowIso, id],
      );
      await tx.execute(`DELETE FROM support_subcategories WHERE category_id = $1`, [id]);
      await tx.execute(`DELETE FROM support_categories WHERE id = $1`, [id]);
    });
  }

  await logAdminAction(
    db,
    actor,
    mode === 'archived' ? 'support_category_archived' : 'support_category_deleted',
    'support_category',
    id,
    {name: existing.name, ticketCount, subcategoryCount},
  );

  return {
    ok: true as const,
    mode,
    ticketCount,
    subcategoryCount,
    message:
      mode === 'archived'
        ? `Category "${existing.name}" is referenced by ${ticketCount} ticket(s), so it and its subcategories were archived to preserve ticket history.`
        : `Category "${existing.name}" permanently deleted.`,
  };
}

export async function upsertSubcategory(
  db: MapleDatabase,
  actor: ResolvedSupportStaffContext,
  input: {
    id?: string;
    categoryId: string;
    slug?: string;
    name: string;
    description: string;
    defaultPriority?: string;
    defaultTeamId?: string | null;
    requiredFields?: string[];
    sortOrder?: number;
    requireAuth?: boolean;
    isActive?: boolean;
  },
) {
  const cleanName = input.name.trim();
  if (cleanName.length < 2 || cleanName.length > 80) {
    return {ok: false as const, status: 400, error: 'Subcategory name must be between 2 and 80 characters.'};
  }
  const parentCat = await db.queryOne<{id: string}>(
    `SELECT id FROM support_categories WHERE id = $1`,
    [input.categoryId],
  );
  if (!parentCat) {
    return {ok: false as const, status: 404, error: 'Parent support category not found.'};
  }

  const nowIso = new Date().toISOString();
  const id = input.id?.trim() || `sub_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const slug = slugify(input.slug || cleanName) || id;

  if (input.id) {
    const existing = await db.queryOne<{id: string}>(
      `SELECT id FROM support_subcategories WHERE id = $1`,
      [id],
    );
    if (!existing) {
      return {ok: false as const, status: 404, error: 'Subcategory not found.'};
    }
  }

  const slugOwner = await db.queryOne<{id: string}>(
    `SELECT id FROM support_subcategories WHERE category_id = $1 AND slug = $2`,
    [input.categoryId, slug],
  );
  if (slugOwner && slugOwner.id !== id) {
    return {ok: false as const, status: 409, error: `A subcategory with slug "${slug}" already exists in this category.`};
  }

  const validPriorities = new Set(['low', 'normal', 'high', 'urgent']);
  const defaultPriority = validPriorities.has(String(input.defaultPriority))
    ? String(input.defaultPriority)
    : 'normal';

  const defaultTeamId = input.defaultTeamId?.trim() || null;
  if (defaultTeamId) {
    const teamExists = await db.queryOne<{id: string}>(
      `SELECT id FROM support_teams WHERE id = $1`,
      [defaultTeamId],
    );
    if (!teamExists) {
      return {ok: false as const, status: 400, error: 'Selected default team does not exist.'};
    }
  }

  const cleanRequiredFields = Array.from(
    new Set(
      (input.requiredFields ?? [])
        .map((k) => k.trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_'))
        .filter(Boolean),
    ),
  );

  const requireAuthInt = input.requireAuth === true ? 1 : 0;
  if (input.id) {
    await db.execute(
      `UPDATE support_subcategories
       SET category_id = $1, slug = $2, name = $3, description = $4, default_priority = $5, default_team_id = $6,
           required_fields_json = $7, sort_order = $8, require_auth = $9, is_active = $10, updated_at = $11
       WHERE id = $12`,
      [
        input.categoryId,
        slug,
        cleanName,
        input.description.trim().slice(0, 300),
        defaultPriority,
        defaultTeamId,
        JSON.stringify(cleanRequiredFields),
        Number(input.sortOrder ?? 10),
        requireAuthInt,
        input.isActive === false ? 0 : 1,
        nowIso,
        id,
      ],
    );
  } else {
    await db.execute(
      `INSERT INTO support_subcategories (id, category_id, slug, name, description, default_priority, default_team_id, required_fields_json, sort_order, require_auth, is_active, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        id,
        input.categoryId,
        slug,
        cleanName,
        input.description.trim().slice(0, 300),
        defaultPriority,
        defaultTeamId,
        JSON.stringify(cleanRequiredFields),
        Number(input.sortOrder ?? 10),
        requireAuthInt,
        input.isActive === false ? 0 : 1,
        nowIso,
        nowIso,
      ],
    );
  }
  await logAdminAction(db, actor, 'support_subcategory_saved', 'support_subcategory', id, {
    name: cleanName,
    categoryId: input.categoryId,
    slug,
    requireAuth: input.requireAuth === true,
  });
  return {ok: true as const, id};
}

function normalizeFieldValidation(raw: unknown): {
  ok: true;
  value: {minLength?: number; maxLength?: number; pattern?: string};
} | {ok: false; error: string} {
  if (!raw || typeof raw !== 'object') return {ok: true, value: {}};
  const v = raw as {minLength?: unknown; maxLength?: unknown; pattern?: unknown};
  const out: {minLength?: number; maxLength?: number; pattern?: string} = {};

  if (v.minLength !== undefined && v.minLength !== null && v.minLength !== '') {
    const num = Number(v.minLength);
    if (!Number.isFinite(num) || num < 0 || num > 8000) {
      return {ok: false, error: 'Minimum length must be between 0 and 8000.'};
    }
    out.minLength = Math.floor(num);
  }

  if (v.maxLength !== undefined && v.maxLength !== null && v.maxLength !== '') {
    const num = Number(v.maxLength);
    if (!Number.isFinite(num) || num < 1 || num > 8000) {
      return {ok: false, error: 'Maximum length must be between 1 and 8000.'};
    }
    out.maxLength = Math.floor(num);
  }

  if (out.minLength !== undefined && out.maxLength !== undefined && out.minLength > out.maxLength) {
    return {ok: false, error: 'Minimum length cannot exceed maximum length.'};
  }

  if (typeof v.pattern === 'string' && v.pattern.trim()) {
    const pattern = v.pattern.trim();
    if (pattern.length > 200) {
      return {ok: false, error: 'Validation pattern must be 200 characters or fewer.'};
    }
    try {
      new RegExp(pattern);
    } catch {
      return {ok: false, error: 'Validation pattern is not a valid regular expression.'};
    }
    out.pattern = pattern;
  }

  return {ok: true, value: out};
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
    validation?: {minLength?: number; maxLength?: number; pattern?: string};
    sortOrder?: number;
    isActive?: boolean;
  },
) {
  const cleanLabel = input.label.trim();
  if (cleanLabel.length < 1 || cleanLabel.length > 80) {
    return {ok: false as const, status: 400, error: 'Field label must be between 1 and 80 characters.'};
  }
  const rawKey = input.fieldKey.trim().toLowerCase();
  if (rawKey === '__proto__' || rawKey === 'constructor' || rawKey === 'prototype') {
    return {ok: false as const, status: 400, error: 'Field key uses a reserved name.'};
  }
  const key = rawKey
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  if (key.length < 2) {
    return {ok: false as const, status: 400, error: 'Field key must contain at least 2 letters or numbers.'};
  }
  if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
    return {ok: false as const, status: 400, error: 'Field key uses a reserved name.'};
  }

  const nowIso = new Date().toISOString();
  const id = input.id?.trim() || `fld_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;

  let previousFieldKey: string | null = null;
  if (input.id) {
    const existing = await db.queryOne<{id: string; field_key: string}>(
      `SELECT id, field_key FROM support_custom_fields WHERE id = $1`,
      [id],
    );
    if (!existing) {
      return {ok: false as const, status: 404, error: 'Custom field not found.'};
    }
    previousFieldKey = existing.field_key;
  }

  const keyOwner = await db.queryOne<{id: string}>(
    `SELECT id FROM support_custom_fields WHERE field_key = $1`,
    [key],
  );
  if (keyOwner && keyOwner.id !== id) {
    return {ok: false as const, status: 409, error: `A custom field with key "${key}" already exists.`};
  }

  const cleanOptions = (input.options ?? [])
    .map((opt) => ({
      value: String(opt?.value ?? '').trim().slice(0, 80),
      label: String(opt?.label ?? opt?.value ?? '').trim().slice(0, 100),
    }))
    .filter((opt) => opt.value.length > 0 && opt.label.length > 0);

  if (input.fieldType === 'select' && cleanOptions.length === 0) {
    return {ok: false as const, status: 400, error: 'Select dropdown fields must define at least one option.'};
  }

  const categoryId = input.categoryId?.trim() || null;
  if (categoryId) {
    const catExists = await db.queryOne<{id: string}>(
      `SELECT id FROM support_categories WHERE id = $1`,
      [categoryId],
    );
    if (!catExists) {
      return {ok: false as const, status: 400, error: 'Selected category does not exist.'};
    }
  }

  const subcategoryId = input.subcategoryId?.trim() || null;
  if (subcategoryId) {
    const subExists = await db.queryOne<{id: string; category_id: string}>(
      `SELECT id, category_id FROM support_subcategories WHERE id = $1`,
      [subcategoryId],
    );
    if (!subExists) {
      return {ok: false as const, status: 400, error: 'Selected subcategory does not exist.'};
    }
    if (categoryId && subExists.category_id !== categoryId) {
      return {ok: false as const, status: 400, error: 'Selected subcategory does not belong to the selected category.'};
    }
  }

  const validationRes = normalizeFieldValidation(input.validation);
  if (!validationRes.ok) {
    return {ok: false as const, status: 400, error: validationRes.error};
  }

  await db.transaction(async (tx) => {
    if (input.id) {
      await tx.execute(
        `UPDATE support_custom_fields
         SET field_key = $1, label = $2, field_type = $3, placeholder = $4, help_text = $5, options_json = $6,
             category_id = $7, subcategory_id = $8, required = $9, validation_json = $10, sort_order = $11, is_active = $12, updated_at = $13
         WHERE id = $14`,
        [
          key,
          cleanLabel,
          input.fieldType,
          (input.placeholder ?? '').slice(0, 160),
          (input.helpText ?? '').slice(0, 300),
          JSON.stringify(cleanOptions),
          categoryId,
          subcategoryId,
          input.required ? 1 : 0,
          JSON.stringify(validationRes.value),
          Number(input.sortOrder ?? 10),
          input.isActive === false ? 0 : 1,
          nowIso,
          id,
        ],
      );

      if (previousFieldKey && previousFieldKey !== key) {
        const subRows = await tx.queryAll<{id: string; required_fields_json: string}>(
          `SELECT id, required_fields_json FROM support_subcategories`,
        );
        for (const sr of subRows) {
          const arr = parseJson<string[]>(sr.required_fields_json, []);
          if (arr.includes(previousFieldKey)) {
            const nextArr = Array.from(new Set(arr.map((item) => (item === previousFieldKey ? key : item))));
            await tx.execute(
              `UPDATE support_subcategories SET required_fields_json = $1, updated_at = $2 WHERE id = $3`,
              [JSON.stringify(nextArr), nowIso, sr.id],
            );
          }
        }
      }
    } else {
      await tx.execute(
        `INSERT INTO support_custom_fields (id, field_key, label, field_type, placeholder, help_text, options_json, category_id, subcategory_id, required, validation_json, sort_order, is_active, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
        [
          id,
          key,
          cleanLabel,
          input.fieldType,
          (input.placeholder ?? '').slice(0, 160),
          (input.helpText ?? '').slice(0, 300),
          JSON.stringify(cleanOptions),
          categoryId,
          subcategoryId,
          input.required ? 1 : 0,
          JSON.stringify(validationRes.value),
          Number(input.sortOrder ?? 10),
          input.isActive === false ? 0 : 1,
          nowIso,
          nowIso,
        ],
      );
    }
  });

  await logAdminAction(db, actor, 'support_custom_field_saved', 'support_custom_field', id, {
    fieldKey: key,
    label: cleanLabel,
  });
  return {ok: true as const, id};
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
  const existing = await db.queryOne<{id: string; name: string}>(
    `SELECT id, name FROM support_subcategories WHERE id = $1`,
    [id],
  );
  if (!existing) {
    return {ok: false as const, status: 404, error: 'Subcategory not found.'};
  }

  const ticketRow = await db.queryOne<{cnt: number | string}>(
    `SELECT COUNT(*) AS cnt FROM support_tickets WHERE subcategory_id = $1`,
    [id],
  );
  const ticketCount = Number(ticketRow?.cnt ?? 0);
  const nowIso = new Date().toISOString();
  const mode = ticketCount > 0 ? ('archived' as const) : ('deleted' as const);

  if (mode === 'archived') {
    await db.execute(
      `UPDATE support_subcategories SET is_active = 0, updated_at = $1 WHERE id = $2`,
      [nowIso, id],
    );
  } else {
    await db.transaction(async (tx) => {
      await tx.execute(
        `UPDATE support_custom_fields SET subcategory_id = NULL, updated_at = $1 WHERE subcategory_id = $2`,
        [nowIso, id],
      );
      await tx.execute(`DELETE FROM support_subcategories WHERE id = $1`, [id]);
    });
  }

  await logAdminAction(
    db,
    actor,
    mode === 'archived' ? 'support_subcategory_archived' : 'support_subcategory_deleted',
    'support_subcategory',
    id,
    {name: existing.name, ticketCount},
  );
  return {
    ok: true as const,
    mode,
    ticketCount,
    message:
      mode === 'archived'
        ? `Subcategory "${existing.name}" is referenced by ${ticketCount} ticket(s), so it was archived to preserve ticket history.`
        : `Subcategory "${existing.name}" permanently deleted.`,
  };
}

export async function deleteCustomField(
  db: MapleDatabase,
  actor: ResolvedSupportStaffContext,
  id: string,
) {
  const existing = await db.queryOne<{id: string; field_key: string; label: string}>(
    `SELECT id, field_key, label FROM support_custom_fields WHERE id = $1`,
    [id],
  );
  if (!existing) {
    return {ok: false as const, status: 404, error: 'Custom field not found.'};
  }

  const ticketRows = await db.queryAll<{dynamic_fields_json: string}>(
    `SELECT dynamic_fields_json FROM support_tickets WHERE dynamic_fields_json IS NOT NULL AND dynamic_fields_json != '{}'`,
  );
  let ticketRefCount = 0;
  for (const row of ticketRows) {
    const parsed = parseJson<Record<string, unknown>>(row.dynamic_fields_json, {});
    if (
      Object.prototype.hasOwnProperty.call(parsed, existing.field_key) &&
      parsed[existing.field_key] !== null &&
      parsed[existing.field_key] !== undefined &&
      String(parsed[existing.field_key]).trim() !== ''
    ) {
      ticketRefCount += 1;
    }
  }

  const nowIso = new Date().toISOString();
  const mode = ticketRefCount > 0 ? ('archived' as const) : ('deleted' as const);

  await db.transaction(async (tx) => {
    const subRows = await tx.queryAll<{id: string; required_fields_json: string}>(
      `SELECT id, required_fields_json FROM support_subcategories`,
    );
    for (const sr of subRows) {
      const arr = parseJson<string[]>(sr.required_fields_json, []);
      if (arr.includes(existing.field_key)) {
        const nextArr = arr.filter((k) => k !== existing.field_key);
        await tx.execute(
          `UPDATE support_subcategories SET required_fields_json = $1, updated_at = $2 WHERE id = $3`,
          [JSON.stringify(nextArr), nowIso, sr.id],
        );
      }
    }

    if (mode === 'archived') {
      await tx.execute(
        `UPDATE support_custom_fields SET is_active = 0, required = 0, updated_at = $1 WHERE id = $2`,
        [nowIso, id],
      );
    } else {
      await tx.execute(`DELETE FROM support_custom_fields WHERE id = $1`, [id]);
    }
  });

  await logAdminAction(
    db,
    actor,
    mode === 'archived' ? 'support_custom_field_archived' : 'support_custom_field_deleted',
    'support_custom_field',
    id,
    {fieldKey: existing.field_key, label: existing.label, ticketRefCount},
  );

  return {
    ok: true as const,
    mode,
    ticketRefCount,
    message:
      mode === 'archived'
        ? `Custom field "${existing.label}" has been submitted on ${ticketRefCount} ticket(s), so it was archived instead of permanently deleted.`
        : `Custom field "${existing.label}" permanently deleted.`,
  };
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
    iconName?: string | null;
    imageUrl?: string | null;
    sortOrder?: number;
    isActive?: boolean;
  },
) {
  const cleanName = input.name.trim().slice(0, 120);
  if (!cleanName) {
    return {ok: false as const, status: 400, error: 'Knowledge Base category name is required.'};
  }
  const nowIso = new Date().toISOString();
  const id = input.id || `kbc_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const explicitSlug = typeof input.slug === 'string' && input.slug.trim() ? slugify(input.slug) : '';
  if (typeof input.slug === 'string' && input.slug.trim() && !explicitSlug) {
    return {ok: false as const, status: 400, error: 'Category slug must contain letters or numbers.'};
  }
  let slug = explicitSlug || slugify(cleanName) || id;

  const existingBySlug = await db.queryOne<{id: string}>(
    `SELECT id FROM support_kb_categories WHERE slug = $1`,
    [slug],
  );
  if (existingBySlug && existingBySlug.id !== id) {
    if (explicitSlug) {
      return {
        ok: false as const,
        status: 409,
        error: `A Knowledge Base category with slug "${slug}" already exists.`,
      };
    }
    slug = `${slug}-${id.slice(-4)}`;
  }

  const sanitizedImageUrl =
    input.imageUrl === undefined ? undefined : sanitizeKbImageUrl(input.imageUrl);
  if (typeof input.imageUrl === 'string' && input.imageUrl.trim() && !sanitizedImageUrl) {
    return {
      ok: false as const,
      status: 400,
      error: 'Category image URL must be a valid https://, http://, or relative / path.',
    };
  }
  const normalizedIconName =
    input.iconName === undefined ? undefined : normalizeKbIconName(input.iconName) ?? 'BookOpen';

  if (input.id) {
    const existing = await db.queryOne<{id: string; icon_name: string; image_url: string | null}>(
      `SELECT id, icon_name, image_url FROM support_kb_categories WHERE id = $1`,
      [input.id],
    );
    if (!existing) {
      return {ok: false as const, status: 404, error: 'Knowledge Base category not found.'};
    }
    const finalIconName = normalizedIconName ?? existing.icon_name ?? 'BookOpen';
    const finalImageUrl = sanitizedImageUrl === undefined ? existing.image_url ?? null : sanitizedImageUrl;
    await db.execute(
      `UPDATE support_kb_categories
       SET slug = $1, name = $2, description = $3, icon_name = $4, image_url = $5, sort_order = $6, is_active = $7, updated_at = $8
       WHERE id = $9`,
      [
        slug,
        cleanName,
        input.description.trim().slice(0, 400),
        finalIconName,
        finalImageUrl,
        Number(input.sortOrder ?? 10),
        input.isActive === false ? 0 : 1,
        nowIso,
        input.id,
      ],
    );
  } else {
    await db.execute(
      `INSERT INTO support_kb_categories (id, slug, name, description, icon_name, image_url, sort_order, is_active, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        id,
        slug,
        cleanName,
        input.description.trim().slice(0, 400),
        normalizedIconName ?? 'BookOpen',
        sanitizedImageUrl ?? null,
        Number(input.sortOrder ?? 10),
        input.isActive === false ? 0 : 1,
        nowIso,
        nowIso,
      ],
    );
  }
  await logAdminAction(db, actor, 'kb_category_saved', 'support_kb_category', id, {name: cleanName, slug});
  return {ok: true as const, id, slug};
}

export async function deleteKbCategory(
  db: MapleDatabase,
  actor: ResolvedSupportStaffContext,
  id: string,
) {
  const existing = await db.queryOne<{id: string; name: string}>(
    `SELECT id, name FROM support_kb_categories WHERE id = $1`,
    [id],
  );
  if (!existing) {
    return {ok: false as const, status: 404, error: 'Knowledge Base category not found.'};
  }

  const countRow = await db.queryOne<{cnt: number | string}>(
    `SELECT COUNT(*) AS cnt FROM support_kb_articles WHERE category_id = $1`,
    [id],
  );
  const articleCount = Number(countRow?.cnt ?? 0);
  if (articleCount > 0) {
    return {
      ok: false as const,
      status: 409,
      error: `Category "${existing.name}" contains ${articleCount} article(s). Reassign or delete those articles before removing it, or mark the category hidden instead.`,
    };
  }

  await db.execute(`DELETE FROM support_kb_categories WHERE id = $1`, [id]);
  await logAdminAction(db, actor, 'kb_category_deleted', 'support_kb_category', id, {name: existing.name});
  return {ok: true as const, message: `Knowledge Base category "${existing.name}" deleted.`};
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
    iconName?: string | null;
    imageUrl?: string | null;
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
  const sanitizedImageUrl =
    input.imageUrl === undefined ? undefined : sanitizeKbImageUrl(input.imageUrl);
  const normalizedIconName =
    input.iconName === undefined ? undefined : normalizeKbIconName(input.iconName);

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
    const existing = await db.queryOne<{
      published_at: string | null;
      attachments_json: string;
      icon_name: string | null;
      image_url: string | null;
    }>(
      `SELECT published_at, attachments_json, icon_name, image_url FROM support_kb_articles WHERE id = $1`,
      [input.id],
    );
    const pubAt =
      input.status === 'published' ? existing?.published_at ?? nowIso : null;
    const finalAttachmentsJson =
      input.attachmentIds !== undefined
        ? JSON.stringify(attachmentRefs)
        : existing?.attachments_json ?? '[]';
    const finalIconName =
      normalizedIconName === undefined ? existing?.icon_name ?? null : normalizedIconName;
    const finalImageUrl =
      sanitizedImageUrl === undefined ? existing?.image_url ?? null : sanitizedImageUrl;

    await db.execute(
      `UPDATE support_kb_articles
       SET slug = $1, title = $2, excerpt = $3, content = $4, category_id = $5, section_name = $6,
           icon_name = $7, image_url = $8, tags_json = $9, attachments_json = $10, related_article_ids_json = $11,
           status = $12, is_popular = $13, published_at = $14, updated_at = $15
       WHERE id = $16`,
      [
        finalSlug,
        input.title.trim(),
        input.excerpt.trim(),
        input.content.trim(),
        input.categoryId,
        (input.sectionName ?? 'General').trim(),
        finalIconName,
        finalImageUrl,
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
        id, slug, title, excerpt, content, category_id, section_name, icon_name, image_url, tags_json,
        attachments_json, related_article_ids_json, status, is_popular, views_count,
        helpful_yes, helpful_no, author_user_id, author_name, published_at, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 0, 0, 0, $15, $16, $17, $18, $19)`,
      [
        id,
        finalSlug,
        input.title.trim(),
        input.excerpt.trim(),
        input.content.trim(),
        input.categoryId,
        (input.sectionName ?? 'General').trim(),
        normalizedIconName ?? null,
        sanitizedImageUrl ?? null,
        JSON.stringify(input.tags ?? []),
        JSON.stringify(attachmentRefs),
        JSON.stringify(input.relatedArticleIds ?? []),
        input.status,
        input.isPopular ? 1 : 0,
        actor.userId,
        actor.handle.replace(/^@+/, ''),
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

// ============================================================================
// Support Agent Profile Icon Gallery
// ============================================================================

export interface SupportAgentIconRecord {
  id: string;
  name: string;
  mimeType: string;
  imageUrl: string;
  isActive: boolean;
  createdAtIso: string;
}

const ALLOWED_ICON_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
const MAX_ICON_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB

function detectImageMagicMime(buf: Buffer): 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif' | null {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return 'image/png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buf.length >= 6 &&
    (buf.subarray(0, 6).toString('ascii') === 'GIF89a' ||
      buf.subarray(0, 6).toString('ascii') === 'GIF87a')
  ) {
    return 'image/gif';
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

export async function listAgentIcons(
  db: MapleDatabase,
  options: {activeOnly?: boolean} = {},
): Promise<SupportAgentIconRecord[]> {
  const rows = await db
    .queryAll<{
      id: string;
      name: string;
      mime_type: string;
      content_base64: string | null;
      image_url: string | null;
      is_active: number | boolean;
      created_at: string;
    }>(
      options.activeOnly
        ? `SELECT id, name, mime_type, content_base64, image_url, is_active, created_at
           FROM support_agent_icons
           WHERE is_active = 1
           ORDER BY created_at ASC`
        : `SELECT id, name, mime_type, content_base64, image_url, is_active, created_at
           FROM support_agent_icons
           ORDER BY created_at ASC`,
    )
    .catch(() => []);

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    mimeType: row.mime_type || 'image/png',
    imageUrl: row.content_base64
      ? `/api/v1/support/icons/${row.id}/image`
      : row.image_url || '/apple-touch-icon.png',
    isActive: toBool(row.is_active),
    createdAtIso: row.created_at,
  }));
}

export async function createAgentIcon(
  db: MapleDatabase,
  actor: ResolvedSupportStaffContext,
  input: {
    name: string;
    mimeType?: string;
    contentBase64?: string;
    imageUrl?: string;
    isActive?: boolean;
  },
): Promise<{ok: true; icon: SupportAgentIconRecord} | {ok: false; status: number; error: string}> {
  const cleanName = input.name.trim().slice(0, 64);
  if (cleanName.length < 2) {
    return {ok: false, status: 400, error: 'Icon name must be at least 2 characters.'};
  }

  let storedBase64: string | null = null;
  let storedMime = 'image/png';
  let storedUrl: string | null = null;

  if (typeof input.contentBase64 === 'string' && input.contentBase64.trim()) {
    const cleaned = input.contentBase64.replace(/^data:[^;]+;base64,/i, '').trim();
    const buf = Buffer.from(cleaned, 'base64');
    if (buf.length === 0) {
      return {ok: false, status: 400, error: 'Uploaded icon image is empty.'};
    }
    if (buf.length > MAX_ICON_SIZE_BYTES) {
      return {ok: false, status: 413, error: 'Agent icon image must be 2 MB or smaller.'};
    }
    const detectedMime = detectImageMagicMime(buf);
    if (!detectedMime || !ALLOWED_ICON_MIMES.has(detectedMime)) {
      return {
        ok: false,
        status: 400,
        error: 'Only valid PNG, JPG, WEBP, or GIF images are allowed for agent icons.',
      };
    }
    storedMime = detectedMime;
    storedBase64 = buf.toString('base64');
  } else if (typeof input.imageUrl === 'string' && input.imageUrl.trim()) {
    const rawUrl = input.imageUrl.trim();
    if (/[\s<>"'`]/.test(rawUrl)) {
      return {ok: false, status: 400, error: 'Invalid icon image URL.'};
    }
    if (!rawUrl.startsWith('/assets/') && !/^https:\/\//i.test(rawUrl)) {
      return {
        ok: false,
        status: 400,
        error: 'Icon URL must start with https:// or /assets/.',
      };
    }
    storedUrl = rawUrl.slice(0, 500);
  } else {
    return {ok: false, status: 400, error: 'Upload an image file or provide an https:// image URL.'};
  }

  const id = `icon_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const nowIso = new Date().toISOString();
  const isActive = input.isActive === false ? 0 : 1;

  await db.execute(
    `INSERT INTO support_agent_icons (
      id, name, mime_type, content_base64, image_url, is_active, created_by_user_id, created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [id, cleanName, storedMime, storedBase64, storedUrl, isActive, actor.userId, nowIso, nowIso],
  );

  const imageUrl = storedBase64 ? `/api/v1/support/icons/${id}/image` : storedUrl!;
  await logAdminAction(db, actor, 'agent_icon_created', 'support_agent_icon', id, {
    name: cleanName,
    source: storedBase64 ? 'upload' : 'url',
  });

  return {
    ok: true,
    icon: {
      id,
      name: cleanName,
      mimeType: storedMime,
      imageUrl,
      isActive: isActive === 1,
      createdAtIso: nowIso,
    },
  };
}

export async function updateAgentIcon(
  db: MapleDatabase,
  actor: ResolvedSupportStaffContext,
  iconId: string,
  input: {name?: string; isActive?: boolean},
): Promise<{ok: true} | {ok: false; status: number; error: string}> {
  const existing = await db.queryOne<{id: string; name: string; is_active: number | boolean}>(
    `SELECT id, name, is_active FROM support_agent_icons WHERE id = $1`,
    [iconId],
  );
  if (!existing) {
    return {ok: false, status: 404, error: 'Agent icon not found.'};
  }

  const nextName =
    typeof input.name === 'string' && input.name.trim().length >= 2
      ? input.name.trim().slice(0, 64)
      : existing.name;
  const nextActive =
    typeof input.isActive === 'boolean' ? (input.isActive ? 1 : 0) : toBool(existing.is_active) ? 1 : 0;

  await db.execute(
    `UPDATE support_agent_icons SET name = $1, is_active = $2, updated_at = $3 WHERE id = $4`,
    [nextName, nextActive, new Date().toISOString(), iconId],
  );

  await logAdminAction(db, actor, 'agent_icon_updated', 'support_agent_icon', iconId, {
    name: nextName,
    isActive: nextActive === 1,
  });

  return {ok: true};
}

export async function deleteAgentIcon(
  db: MapleDatabase,
  actor: ResolvedSupportStaffContext,
  iconId: string,
): Promise<{ok: true} | {ok: false; status: number; error: string}> {
  const existing = await db.queryOne<{id: string; name: string}>(
    `SELECT id, name FROM support_agent_icons WHERE id = $1`,
    [iconId],
  );
  if (!existing) {
    return {ok: false, status: 404, error: 'Agent icon not found.'};
  }

  const nowIso = new Date().toISOString();
  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE support_staff_members
       SET avatar_icon_id = NULL, avatar_icon_url = NULL, updated_at = $1
       WHERE avatar_icon_id = $2`,
      [nowIso, iconId],
    );
    await tx.execute(`DELETE FROM support_agent_icons WHERE id = $1`, [iconId]);
  });

  await logAdminAction(db, actor, 'agent_icon_deleted', 'support_agent_icon', iconId, {
    name: existing.name,
  });

  return {ok: true};
}

export async function getAgentIconBinary(
  db: MapleDatabase,
  iconId: string,
): Promise<{mimeType: string; content: Buffer} | null> {
  const row = await db.queryOne<{mime_type: string; content_base64: string | null}>(
    `SELECT mime_type, content_base64 FROM support_agent_icons WHERE id = $1`,
    [iconId],
  );
  if (!row || !row.content_base64) return null;
  const content = Buffer.from(row.content_base64, 'base64');
  if (!content.length) return null;
  return {
    mimeType: row.mime_type || 'image/png',
    content,
  };
}
