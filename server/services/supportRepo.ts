import crypto from 'node:crypto';
import type {MapleDatabase, SqlExecutor, SqlParam} from '../db/client.ts';
import type {ServerConfig} from '../config/env.ts';
import {getAccountViewByUserId} from './accountRepo.ts';
import {
  DEFAULT_SUPPORT_ROLES,
  hasSupportPermission,
  recordSupportAuditLog,
  type ResolvedSupportStaffContext,
} from './supportRbac.ts';
import {
  extractFirstName,
  formatEmailReplyTimestamp,
  stripLeadingAt,
} from './mailer.ts';
import {
  sendSupportTemplateEmail,
  type SupportTemplateHook,
  type SupportTemplateKey,
} from './supportMailer.ts';
import {resolveSupportAgentDisplayName} from '../../shared/supportAgentName.ts';
import {sortKbArticlesByViews} from '../../shared/supportKbVisuals.ts';
import {
  evaluatePunishmentAppealEligibility,
  isSupportBlacklistPunishment,
  type PunishmentAppealSnapshot,
} from '../../shared/punishmentAppeals.ts';
import {
  checkSupportBlacklist,
  listOpenAppealsByPunishmentIds,
  listPunishmentsForAccount,
  toPunishmentAppealSnapshot,
} from './punishmentsRepo.ts';

export type TicketWorkflowStatus = 'new' | 'open' | 'pending' | 'on_hold' | 'solved' | 'closed';
export type TicketPriority = 'low' | 'normal' | 'high' | 'urgent';

export interface SupportMailerDispatchHooks {
  onTemplateEmail?: SupportTemplateHook;
}

export function mapWorkflowToLegacyStatus(
  status: TicketWorkflowStatus,
): 'open' | 'in_progress' | 'resolved' | 'closed' {
  switch (status) {
    case 'new':
    case 'open':
      return 'open';
    case 'pending':
    case 'on_hold':
      return 'in_progress';
    case 'solved':
      return 'resolved';
    case 'closed':
      return 'closed';
  }
}

export function normalizeWorkflowStatus(raw: unknown): TicketWorkflowStatus {
  if (
    raw === 'new' ||
    raw === 'open' ||
    raw === 'pending' ||
    raw === 'on_hold' ||
    raw === 'solved' ||
    raw === 'closed'
  ) {
    return raw;
  }
  if (raw === 'in_progress') return 'pending';
  if (raw === 'resolved') return 'solved';
  return 'new';
}

export function normalizePriority(raw: unknown): TicketPriority {
  if (raw === 'low' || raw === 'normal' || raw === 'high' || raw === 'urgent') return raw;
  return 'normal';
}

const ALLOWED_TRANSITIONS: Record<TicketWorkflowStatus, TicketWorkflowStatus[]> = {
  new: ['open', 'pending', 'on_hold', 'solved', 'closed'],
  open: ['open', 'pending', 'on_hold', 'solved', 'closed'],
  pending: ['open', 'pending', 'on_hold', 'solved', 'closed'],
  on_hold: ['open', 'pending', 'on_hold', 'solved', 'closed'],
  solved: ['open', 'pending', 'solved', 'closed'],
  closed: ['closed', 'open'],
};

export function isValidStatusTransition(
  from: TicketWorkflowStatus,
  to: TicketWorkflowStatus,
): boolean {
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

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

const FORBIDDEN_FIELD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function buildStaffTicketScopeWhere(
  staff: ResolvedSupportStaffContext,
  tableAlias = '',
): {blocked: boolean; whereSql: string; params: SqlParam[]} {
  if (!staff.isSupportStaff) {
    return {blocked: true, whereSql: '1 = 0', params: []};
  }
  if (hasSupportPermission(staff, 'tickets.view_all')) {
    return {blocked: false, whereSql: '', params: []};
  }
  if (!hasSupportPermission(staff, 'tickets.view_team')) {
    return {blocked: true, whereSql: '1 = 0', params: []};
  }
  const pfx = tableAlias ? `${tableAlias}.` : '';
  if (staff.teamId) {
    return {
      blocked: false,
      whereSql: `(${pfx}assigned_agent_id = $1 OR ${pfx}assigned_team_id IS NULL OR ${pfx}assigned_team_id = $2)`,
      params: [staff.userId, staff.teamId],
    };
  }
  return {
    blocked: false,
    whereSql: `(${pfx}assigned_agent_id = $1 OR ${pfx}assigned_team_id IS NULL)`,
    params: [staff.userId],
  };
}

async function resolveSupportTeamLabel(
  db: MapleDatabase,
  ...candidateTeamIds: (string | null | undefined)[]
): Promise<string> {
  for (const teamId of candidateTeamIds) {
    if (!teamId || !teamId.trim()) continue;
    const row = await db.queryOne<{name: string}>(
      `SELECT name FROM support_teams WHERE id = $1`,
      [teamId.trim()],
    );
    if (row?.name?.trim()) return row.name.trim();
  }
  return 'Maple Support';
}

export interface AttachmentSettings {
  maxFilesPerUpload: number;
  maxFileSizeBytes: number;
  allowedExtensions: string[];
}

export interface InactivitySettings {
  enabled: boolean;
  reminder1AfterHours: number;
  reminder2AfterHours: number;
  autoSolveAfterHours: number;
  autoCloseAfterHours: number;
}

export interface CsatSettings {
  enabled: boolean;
  sendDelayHours: number;
}

export interface TicketSystemSettings {
  allowReopenDays: number;
  supportInboxEmail: string;
  brandName: string;
}

export async function getAllSupportSettings(db: MapleDatabase): Promise<{
  attachments: AttachmentSettings;
  inactivity: InactivitySettings;
  csat: CsatSettings;
  tickets: TicketSystemSettings;
}> {
  const rows = await db.queryAll<{setting_key: string; value_json: string}>(
    `SELECT setting_key, value_json FROM support_settings`,
  );
  const map = new Map<string, unknown>();
  for (const r of rows) {
    map.set(r.setting_key, parseJson<unknown>(r.value_json, {}));
  }

  const rawAtt = (map.get('attachments') ?? {}) as Partial<AttachmentSettings>;
  const rawInact = (map.get('inactivity') ?? {}) as Partial<InactivitySettings>;
  const rawCsat = (map.get('csat') ?? {}) as Partial<CsatSettings>;
  const rawTkt = (map.get('tickets') ?? {}) as Partial<TicketSystemSettings>;

  return {
    attachments: {
      maxFilesPerUpload: Math.min(10, Math.max(1, Number(rawAtt.maxFilesPerUpload ?? 5))),
      maxFileSizeBytes: Math.min(5_242_880, Math.max(102_400, Number(rawAtt.maxFileSizeBytes ?? 2_621_440))),
      allowedExtensions: Array.isArray(rawAtt.allowedExtensions) && rawAtt.allowedExtensions.length > 0
        ? rawAtt.allowedExtensions.map((e) => String(e).toLowerCase().replace(/^\./, ''))
        : ['png', 'jpg', 'jpeg', 'webp', 'gif', 'txt', 'log', 'json', 'zip'],
    },
    inactivity: {
      enabled: rawInact.enabled !== false,
      reminder1AfterHours: Math.max(1, Number(rawInact.reminder1AfterHours ?? 48)),
      reminder2AfterHours: Math.max(1, Number(rawInact.reminder2AfterHours ?? 24)),
      autoSolveAfterHours: Math.max(1, Number(rawInact.autoSolveAfterHours ?? 24)),
      autoCloseAfterHours: Math.max(1, Number(rawInact.autoCloseAfterHours ?? 72)),
    },
    csat: {
      enabled: rawCsat.enabled !== false,
      sendDelayHours: Math.max(1, Number(rawCsat.sendDelayHours ?? 24)),
    },
    tickets: {
      allowReopenDays: Math.max(1, Number(rawTkt.allowReopenDays ?? 14)),
      supportInboxEmail: typeof rawTkt.supportInboxEmail === 'string' ? rawTkt.supportInboxEmail : 'support@mapleclient.net',
      brandName: typeof rawTkt.brandName === 'string' ? rawTkt.brandName : 'Maple Support',
    },
  };
}

export function toTicketUrlSlug(ticketCodeOrId: string): string {
  const trimmed = ticketCodeOrId.trim();
  const hashMatch = /^#([1-9]\d*)$/.exec(trimmed);
  if (hashMatch) return hashMatch[1];
  return encodeURIComponent(trimmed);
}

export async function generateNextTicketNumber(
  exec: SqlExecutor,
): Promise<{ticketNumber: number; ticketCode: string}> {
  await exec.execute(
    `INSERT INTO support_ticket_seq (seq_key, next_num) VALUES ('default', 1) ON CONFLICT DO NOTHING`,
  );
  const updated = await exec.queryOne<{next_num: number}>(
    `UPDATE support_ticket_seq
     SET next_num = next_num + 1
     WHERE seq_key = 'default'
     RETURNING next_num`,
  );
  const ticketNumber = Math.max(1, Number(updated?.next_num ?? 2) - 1);
  return {
    ticketNumber,
    ticketCode: `#${ticketNumber}`,
  };
}

export async function generateNextTicketCode(exec: SqlExecutor): Promise<string> {
  const allocated = await generateNextTicketNumber(exec);
  return allocated.ticketCode;
}

export async function getPublicSupportConfig(db: MapleDatabase) {
  const [categories, subcategories, customFields, statuses, priorities, teams, settings] = await Promise.all([
    db.queryAll<{
      id: string;
      slug: string;
      name: string;
      description: string;
      icon_name: string;
      default_team_id: string | null;
      sort_order: number;
      require_auth?: number | boolean;
      is_active: number | boolean;
    }>(`SELECT * FROM support_categories WHERE is_active = 1 ORDER BY sort_order ASC, name ASC`),
    db.queryAll<{
      id: string;
      category_id: string;
      slug: string;
      name: string;
      description: string;
      default_priority: string;
      default_team_id: string | null;
      required_fields_json: string;
      sort_order: number;
      require_auth?: number | boolean;
      is_active: number | boolean;
    }>(`SELECT * FROM support_subcategories WHERE is_active = 1 ORDER BY sort_order ASC, name ASC`),
    db.queryAll<{
      id: string;
      field_key: string;
      label: string;
      field_type: string;
      placeholder: string | null;
      help_text: string | null;
      options_json: string;
      category_id: string | null;
      subcategory_id: string | null;
      required: number | boolean;
      validation_json: string | null;
      sort_order: number;
      is_active: number | boolean;
    }>(`SELECT * FROM support_custom_fields WHERE is_active = 1 ORDER BY sort_order ASC, label ASC`),
    db.queryAll<{
      slug: string;
      label: string;
      description: string;
      color_token: string;
      sort_order: number;
    }>(`SELECT * FROM support_ticket_statuses WHERE is_active = 1 ORDER BY sort_order ASC`),
    db.queryAll<{
      slug: string;
      label: string;
      color_token: string;
      sla_first_response_hours: number;
      sort_order: number;
    }>(`SELECT * FROM support_ticket_priorities WHERE is_active = 1 ORDER BY sort_order ASC`),
    db.queryAll<{
      id: string;
      slug: string;
      name: string;
      description: string;
      default_category_slug: string | null;
      is_active: number | boolean;
    }>(`SELECT * FROM support_teams WHERE is_active = 1 ORDER BY name ASC`),
    getAllSupportSettings(db),
  ]);

  const mappedSubcategories = subcategories.map((s) => ({
    id: s.id,
    categoryId: s.category_id,
    slug: s.slug,
    name: s.name,
    description: s.description,
    defaultPriority: normalizePriority(s.default_priority),
    defaultTeamId: s.default_team_id,
    requiredFields: parseJson<string[]>(s.required_fields_json, []),
    sortOrder: Number(s.sort_order),
    requireAuth: toBool(s.require_auth),
  }));

  return {
    categories: categories.map((c) => ({
      id: c.id,
      slug: c.slug,
      name: c.name,
      description: c.description,
      iconName: c.icon_name,
      defaultTeamId: c.default_team_id,
      sortOrder: Number(c.sort_order),
      requireAuth: toBool(c.require_auth),
      subcategories: mappedSubcategories.filter((s) => s.categoryId === c.id),
    })),
    subcategories: mappedSubcategories,
    customFields: customFields.map((f) => ({
      id: f.id,
      fieldKey: f.field_key,
      label: f.label,
      fieldType: f.field_type,
      placeholder: f.placeholder ?? '',
      helpText: f.help_text ?? '',
      options: parseJson<{value: string; label: string}[]>(f.options_json, []),
      categoryId: f.category_id,
      subcategoryId: f.subcategory_id,
      required: toBool(f.required),
      validation: parseJson<{minLength?: number; maxLength?: number; pattern?: string}>(
        f.validation_json,
        {},
      ),
      sortOrder: Number(f.sort_order),
    })),
    statuses: statuses.map((s) => ({
      slug: s.slug,
      label: s.label,
      description: s.description,
      colorToken: s.color_token,
    })),
    priorities: priorities.map((p) => ({
      slug: p.slug,
      label: p.label,
      colorToken: p.color_token,
      slaFirstResponseHours: Number(p.sla_first_response_hours),
    })),
    teams: teams.map((t) => ({
      id: t.id,
      slug: t.slug,
      name: t.name,
      description: t.description,
      defaultCategorySlug: t.default_category_slug,
      isActive: toBool(t.is_active),
    })),
    settings: {
      attachments: {
        maxFileSizeBytes: settings.attachments.maxFileSizeBytes,
        maxFilesPerMessage: settings.attachments.maxFilesPerUpload,
        allowedExtensions: settings.attachments.allowedExtensions,
      },
      inactivity: {
        firstReminderHours: settings.inactivity.reminder1AfterHours,
        secondReminderHours: settings.inactivity.reminder2AfterHours,
        autoSolveHours: settings.inactivity.autoSolveAfterHours,
        autoCloseHours: settings.inactivity.autoCloseAfterHours,
      },
      csat: {
        delayHours: settings.csat.sendDelayHours,
        enabled: settings.csat.enabled,
      },
      tickets: {
        reopenWindowDays: settings.tickets.allowReopenDays,
        defaultPriority: 'normal' as const,
      },
    },
    attachmentLimits: settings.attachments,
  };
}

// ============================================================================
// Secure Attachments (Magic-byte + extension + size validation)
// ============================================================================

const EXTENSION_MIME_MAP: Record<string, string[]> = {
  png: ['image/png'],
  jpg: ['image/jpeg'],
  jpeg: ['image/jpeg'],
  webp: ['image/webp'],
  gif: ['image/gif'],
  txt: ['text/plain'],
  log: ['text/plain', 'application/octet-stream'],
  json: ['application/json', 'text/plain'],
  zip: ['application/zip', 'application/x-zip-compressed'],
};

function verifyMagicBytes(ext: string, buf: Buffer): boolean {
  if (ext === 'png') {
    return buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (ext === 'jpg' || ext === 'jpeg') {
    return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (ext === 'gif') {
    return buf.length >= 6 && (buf.subarray(0, 6).toString('ascii') === 'GIF89a' || buf.subarray(0, 6).toString('ascii') === 'GIF87a');
  }
  if (ext === 'webp') {
    return buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
  }
  if (ext === 'zip') {
    return buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b;
  }
  // txt / log / json: reject binary null bytes
  if (ext === 'txt' || ext === 'log' || ext === 'json') {
    const sample = buf.subarray(0, Math.min(buf.length, 4096));
    if (sample.includes(0x00)) return false;
    if (ext === 'json') {
      try {
        JSON.parse(buf.toString('utf8'));
      } catch {
        return false;
      }
    }
    return true;
  }
  return false;
}

export async function saveValidatedAttachment(
  db: MapleDatabase,
  input: {
    uploaderUserId: string;
    originalName: string;
    mimeType: string;
    contentBase64: string;
    ticketId?: string | null;
    articleId?: string | null;
  },
): Promise<
  | {
      ok: true;
      attachment: {
        id: string;
        ticketId: string | null;
        messageId: string | null;
        articleId: string | null;
        originalName: string;
        mimeType: string;
        extension: string;
        sizeBytes: number;
        isImage: boolean;
        url: string;
        downloadUrl: string;
        createdAtIso: string;
      };
    }
  | {ok: false; status: number; error: string}
> {
  const settings = await getAllSupportSettings(db);
  const rawName = input.originalName.trim();
  const baseName = rawName.split(/[/\\]/).pop() ?? 'attachment';
  const extMatch = /\.([a-zA-Z0-9]+)$/.exec(baseName);
  const ext = extMatch ? extMatch[1].toLowerCase() : '';

  if (!ext || !settings.attachments.allowedExtensions.includes(ext)) {
    return {
      ok: false,
      status: 400,
      error: `File extension .${ext || 'unknown'} is not permitted. Allowed: ${settings.attachments.allowedExtensions.join(', ')}.`,
    };
  }

  const cleanedBase64 = input.contentBase64.replace(/^data:[^;]+;base64,/i, '').trim();
  if (!cleanedBase64) {
    return {ok: false, status: 400, error: 'Attachment file data is empty.'};
  }

  let buf: Buffer;
  try {
    buf = Buffer.from(cleanedBase64, 'base64');
  } catch {
    return {ok: false, status: 400, error: 'Invalid base64 file encoding.'};
  }

  if (buf.length === 0) {
    return {ok: false, status: 400, error: 'Attachment file is empty.'};
  }
  if (buf.length > settings.attachments.maxFileSizeBytes) {
    const maxMb = (settings.attachments.maxFileSizeBytes / (1024 * 1024)).toFixed(1);
    return {
      ok: false,
      status: 413,
      error: `File "${baseName}" exceeds the ${maxMb} MB attachment limit.`,
    };
  }

  if (!verifyMagicBytes(ext, buf)) {
    return {
      ok: false,
      status: 400,
      error: `File "${baseName}" content does not match a valid .${ext} file.`,
    };
  }

  const normalizedMime =
    EXTENSION_MIME_MAP[ext]?.[0] ||
    (typeof input.mimeType === 'string' && input.mimeType.trim() ? input.mimeType.trim() : 'application/octet-stream');

  const safeFilename = baseName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
  const id = `att_${crypto.randomUUID().replace(/-/g, '')}`;
  const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
  const nowIso = new Date().toISOString();

  await db.execute(
    `INSERT INTO support_attachments (
      id, ticket_id, message_id, article_id, uploader_user_id, original_name,
      safe_filename, mime_type, extension, size_bytes, sha256, content_base64, created_at
    ) VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      id,
      input.ticketId ?? null,
      input.articleId ?? null,
      input.uploaderUserId,
      baseName.slice(0, 160),
      safeFilename,
      normalizedMime,
      ext,
      buf.length,
      sha256,
      buf.toString('base64'),
      nowIso,
    ],
  );

  return {
    ok: true,
    attachment: {
      id,
      ticketId: input.ticketId ?? null,
      messageId: null,
      articleId: input.articleId ?? null,
      originalName: baseName.slice(0, 160),
      mimeType: normalizedMime,
      extension: ext,
      sizeBytes: buf.length,
      isImage: normalizedMime.startsWith('image/'),
      url: `/api/v1/support/attachments/${id}`,
      downloadUrl: `/api/v1/support/attachments/${id}`,
      createdAtIso: nowIso,
    },
  };
}

export async function getAttachmentForDownload(
  db: MapleDatabase,
  attachmentId: string,
  requester: {userId: string; isStaff: boolean; staff?: ResolvedSupportStaffContext | null} | null,
): Promise<
  | {ok: true; safeFilename: string; mimeType: string; content: Buffer}
  | {ok: false; status: number; error: string}
> {
  const row = await db.queryOne<{
    id: string;
    ticket_id: string | null;
    article_id: string | null;
    uploader_user_id: string | null;
    safe_filename: string;
    mime_type: string;
    content_base64: string;
  }>(`SELECT * FROM support_attachments WHERE id = $1`, [attachmentId]);

  if (!row) {
    return {ok: false, status: 404, error: 'Attachment not found.'};
  }

  // KB article attachments on published articles can be read publicly; ticket attachments strictly enforced
  if (row.article_id && !row.ticket_id) {
    const art = await db.queryOne<{status: string}>(
      `SELECT status FROM support_kb_articles WHERE id = $1`,
      [row.article_id],
    );
    const canReadDraft = Boolean(
      requester?.isStaff &&
        (!requester.staff ||
          requester.staff.isAdminPanelEligible ||
          hasSupportPermission(requester.staff, 'kb.manage')),
    );
    if (art?.status === 'published' || canReadDraft) {
      return {
        ok: true,
        safeFilename: row.safe_filename,
        mimeType: row.mime_type,
        content: Buffer.from(row.content_base64, 'base64'),
      };
    }
    return {ok: false, status: 403, error: 'Access denied.'};
  }

  // Images selected as Help Center category/article visuals are readable publicly when active/published.
  if (!row.ticket_id && row.mime_type.startsWith('image/')) {
    const attachmentUrl = `/api/v1/support/attachments/${row.id}`;
    const canReadHidden = Boolean(
      requester?.isStaff &&
        (!requester.staff ||
          requester.staff.isAdminPanelEligible ||
          hasSupportPermission(requester.staff, 'kb.manage')),
    );
    const catRef = await db.queryOne<{is_active: number | boolean}>(
      `SELECT is_active FROM support_kb_categories WHERE image_url = $1 LIMIT 1`,
      [attachmentUrl],
    );
    if (catRef && (toBool(catRef.is_active) || canReadHidden)) {
      return {
        ok: true,
        safeFilename: row.safe_filename,
        mimeType: row.mime_type,
        content: Buffer.from(row.content_base64, 'base64'),
      };
    }
    const artRef = await db.queryOne<{status: string}>(
      `SELECT status FROM support_kb_articles WHERE image_url = $1 LIMIT 1`,
      [attachmentUrl],
    );
    if (artRef && (artRef.status === 'published' || canReadHidden)) {
      return {
        ok: true,
        safeFilename: row.safe_filename,
        mimeType: row.mime_type,
        content: Buffer.from(row.content_base64, 'base64'),
      };
    }
  }

  if (!requester) {
    return {ok: false, status: 401, error: 'Authentication required.'};
  }

  if (row.ticket_id) {
    const ticket = await db.queryOne<{
      user_id: string | null;
      assigned_team_id: string | null;
      assigned_agent_id: string | null;
    }>(
      `SELECT user_id, assigned_team_id, assigned_agent_id FROM support_tickets WHERE id = $1`,
      [row.ticket_id],
    );
    if (!ticket) {
      return {ok: false, status: 404, error: 'Attachment not found.'};
    }
    if (requester.isStaff && requester.staff) {
      if (!canStaffAccessTicket(requester.staff, ticket)) {
        return {ok: false, status: 403, error: 'You do not have access to this attachment.'};
      }
    } else if (!requester.isStaff) {
      if (ticket.user_id !== requester.userId) {
        return {ok: false, status: 403, error: 'You do not have access to this attachment.'};
      }
    }
  } else {
    const isUploader = row.uploader_user_id === requester.userId;
    const canViewAll = Boolean(
      requester.isStaff &&
        (!requester.staff || hasSupportPermission(requester.staff, 'tickets.view_all')),
    );
    if (!isUploader && !canViewAll) {
      return {ok: false, status: 403, error: 'You do not have access to this attachment.'};
    }
  }

  return {
    ok: true,
    safeFilename: row.safe_filename,
    mimeType: row.mime_type,
    content: Buffer.from(row.content_base64, 'base64'),
  };
}

// ============================================================================
// Knowledge Base
// ============================================================================

export async function listKbPublic(
  db: MapleDatabase,
  filters: {search?: string; categorySlug?: string; tag?: string},
) {
  const categories = await db.queryAll<{
    id: string;
    slug: string;
    name: string;
    description: string;
    icon_name: string;
    image_url?: string | null;
    sort_order: number;
  }>(`SELECT * FROM support_kb_categories WHERE is_active = 1 ORDER BY sort_order ASC`);

  const articles = await db.queryAll<{
    id: string;
    slug: string;
    title: string;
    excerpt: string;
    content: string;
    category_id: string;
    section_name: string;
    icon_name?: string | null;
    image_url?: string | null;
    tags_json: string;
    attachments_json: string;
    related_article_ids_json: string;
    status: string;
    is_popular: number | boolean;
    views_count: number;
    helpful_yes: number;
    helpful_no: number;
    author_name: string;
    published_at: string | null;
    updated_at: string;
  }>(
    `SELECT * FROM support_kb_articles WHERE status = 'published' ORDER BY views_count DESC, helpful_yes DESC, updated_at DESC`,
  );

  const catById = new Map(categories.map((c) => [c.id, c]));
  const search = filters.search?.trim().toLowerCase() ?? '';
  const catSlug = filters.categorySlug?.trim().toLowerCase() ?? '';
  const tagFilter = filters.tag?.trim().toLowerCase() ?? '';

  const mapped = articles.map((a) => {
    const cat = catById.get(a.category_id);
    const tags = parseJson<string[]>(a.tags_json, []);
    let score = 0;
    if (search) {
      if (a.title.toLowerCase().includes(search)) score += 10;
      if (a.excerpt.toLowerCase().includes(search)) score += 5;
      if (tags.some((t) => t.toLowerCase().includes(search))) score += 6;
      if (a.content.toLowerCase().includes(search)) score += 3;
      if (cat?.name.toLowerCase().includes(search)) score += 4;
    }
    return {
      id: a.id,
      slug: a.slug,
      title: a.title,
      excerpt: a.excerpt,
      categoryId: a.category_id,
      categorySlug: cat?.slug ?? '',
      categoryName: cat?.name ?? 'General',
      sectionName: a.section_name,
      iconName: a.icon_name ? String(a.icon_name) : null,
      imageUrl: a.image_url ? String(a.image_url) : null,
      tags,
      isPopular: toBool(a.is_popular),
      viewsCount: Number(a.views_count),
      helpfulYes: Number(a.helpful_yes),
      helpfulNo: Number(a.helpful_no),
      authorName: a.author_name,
      publishedAtIso: a.published_at,
      updatedAtIso: a.updated_at,
      _score: score,
    };
  });

  const filtered = mapped.filter((a) => {
    if (catSlug && a.categorySlug.toLowerCase() !== catSlug) return false;
    if (tagFilter && !a.tags.some((t) => t.toLowerCase() === tagFilter)) return false;
    if (search && a._score === 0) return false;
    return true;
  });

  const sorted = search
    ? [...filtered].sort((a, b) => b._score - a._score || b.viewsCount - a.viewsCount)
    : sortKbArticlesByViews(filtered);

  const clean = sorted.map(({_score: _s, ...rest}) => rest);
  const popular = sortKbArticlesByViews(
    mapped.filter((a) => a.isPopular || a.viewsCount > 0 || a.helpfulYes > 0),
  )
    .slice(0, 6)
    .map(({_score: _s, ...rest}) => rest);

  const recent = [...mapped]
    .sort((a, b) => Date.parse(b.updatedAtIso) - Date.parse(a.updatedAtIso))
    .slice(0, 6)
    .map(({_score: _s, ...rest}) => rest);

  const countsByCat = new Map<string, number>();
  for (const a of mapped) {
    countsByCat.set(a.categoryId, (countsByCat.get(a.categoryId) ?? 0) + 1);
  }

  return {
    categories: categories.map((c) => ({
      id: c.id,
      slug: c.slug,
      name: c.name,
      description: c.description,
      iconName: c.icon_name,
      imageUrl: c.image_url ? String(c.image_url) : null,
      articleCount: countsByCat.get(c.id) ?? 0,
    })),
    articles: clean,
    popularArticles: popular,
    recentArticles: recent,
  };
}

export async function getKbArticleBySlug(
  db: MapleDatabase,
  slug: string,
  options: {includeDraft?: boolean; voterKey?: string; incrementView?: boolean} = {},
) {
  const row = await db.queryOne<{
    id: string;
    slug: string;
    title: string;
    excerpt: string;
    content: string;
    category_id: string;
    section_name: string;
    icon_name?: string | null;
    image_url?: string | null;
    tags_json: string;
    attachments_json: string;
    related_article_ids_json: string;
    status: string;
    is_popular: number | boolean;
    views_count: number;
    helpful_yes: number;
    helpful_no: number;
    author_name: string;
    published_at: string | null;
    created_at: string;
    updated_at: string;
  }>(`SELECT * FROM support_kb_articles WHERE slug = $1`, [slug]);

  if (!row || (row.status !== 'published' && !options.includeDraft)) {
    return null;
  }

  if (options.incrementView && row.status === 'published') {
    await db.execute(
      `UPDATE support_kb_articles SET views_count = views_count + 1 WHERE id = $1`,
      [row.id],
    );
    row.views_count = Number(row.views_count) + 1;
  }

  const [attRows, cat] = await Promise.all([
    db.queryAll<{
      id: string;
      original_name: string;
      mime_type: string;
      extension: string;
      size_bytes: number;
      created_at: string;
    }>(
      `SELECT id, original_name, mime_type, extension, size_bytes, created_at FROM support_attachments WHERE article_id = $1 ORDER BY created_at ASC`,
      [row.id],
    ),
    db.queryOne<{slug: string; name: string}>(
      `SELECT slug, name FROM support_kb_categories WHERE id = $1`,
      [row.category_id],
    ),
  ]);

  const jsonAtts = parseJson<
    {
      id?: string;
      originalName?: string;
      mimeType?: string;
      extension?: string;
      sizeBytes?: number;
      isImage?: boolean;
      url?: string;
      downloadUrl?: string;
    }[]
  >(row.attachments_json, []);
  const attMap = new Map<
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
    }
  >();
  for (const a of jsonAtts) {
    if (!a.id) continue;
    const mime = String(a.mimeType ?? 'application/octet-stream');
    const url = a.url || a.downloadUrl || `/api/v1/support/attachments/${a.id}`;
    attMap.set(a.id, {
      id: a.id,
      originalName: String(a.originalName ?? 'attachment'),
      mimeType: mime,
      extension: String(a.extension ?? ''),
      sizeBytes: Number(a.sizeBytes ?? 0),
      isImage: typeof a.isImage === 'boolean' ? a.isImage : mime.startsWith('image/'),
      url,
      downloadUrl: a.downloadUrl || url,
    });
  }
  for (const a of attRows) {
    const url = `/api/v1/support/attachments/${a.id}`;
    attMap.set(a.id, {
      id: a.id,
      originalName: a.original_name,
      mimeType: a.mime_type,
      extension: a.extension,
      sizeBytes: Number(a.size_bytes),
      isImage: a.mime_type.startsWith('image/'),
      url,
      downloadUrl: url,
    });
  }

  const relatedIds = parseJson<string[]>(row.related_article_ids_json, []);
  const relatedArticles: {id: string; slug: string; title: string; excerpt: string; categoryName: string}[] = [];
  if (relatedIds.length > 0) {
    const allPublished = await db.queryAll<{
      id: string;
      slug: string;
      title: string;
      excerpt: string;
      category_id: string;
    }>(`SELECT id, slug, title, excerpt, category_id FROM support_kb_articles WHERE status = 'published'`);
    const cats = await db.queryAll<{id: string; name: string}>(`SELECT id, name FROM support_kb_categories`);
    const catMap = new Map(cats.map((c) => [c.id, c.name]));
    for (const rId of relatedIds) {
      const match = allPublished.find((p) => p.id === rId || p.slug === rId);
      if (match) {
        relatedArticles.push({
          id: match.id,
          slug: match.slug,
          title: match.title,
          excerpt: match.excerpt,
          categoryName: catMap.get(match.category_id) ?? 'General',
        });
      }
    }
  }

  let userVote: 'yes' | 'no' | null = null;
  if (options.voterKey) {
    const v = await db.queryOne<{vote: 'yes' | 'no'}>(
      `SELECT vote FROM support_kb_votes WHERE article_id = $1 AND voter_key = $2`,
      [row.id, options.voterKey],
    );
    userVote = v?.vote ?? null;
  }

  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    excerpt: row.excerpt,
    content: row.content,
    categoryId: row.category_id,
    categorySlug: cat?.slug ?? '',
    categoryName: cat?.name ?? 'General',
    sectionName: row.section_name,
    iconName: row.icon_name ? String(row.icon_name) : null,
    imageUrl: row.image_url ? String(row.image_url) : null,
    tags: parseJson<string[]>(row.tags_json, []),
    attachments: Array.from(attMap.values()),
    relatedArticleIds: relatedIds,
    relatedArticles,
    status: row.status as 'draft' | 'published',
    isPopular: toBool(row.is_popular),
    viewsCount: Number(row.views_count),
    helpfulYes: Number(row.helpful_yes),
    helpfulNo: Number(row.helpful_no),
    userVote,
    viewerVote: userVote,
    authorName: row.author_name,
    publishedAtIso: row.published_at,
    createdAtIso: row.created_at,
    updatedAtIso: row.updated_at,
  };
}

export async function voteOnKbArticle(
  db: MapleDatabase,
  slug: string,
  voterKey: string,
  vote: 'yes' | 'no',
) {
  const article = await db.queryOne<{id: string; status: string}>(
    `SELECT id, status FROM support_kb_articles WHERE slug = $1`,
    [slug],
  );
  if (!article || article.status !== 'published') {
    return null;
  }

  const existing = await db.queryOne<{id: string; vote: 'yes' | 'no'}>(
    `SELECT id, vote FROM support_kb_votes WHERE article_id = $1 AND voter_key = $2`,
    [article.id, voterKey],
  );

  const nowIso = new Date().toISOString();
  await db.transaction(async (tx) => {
    if (!existing) {
      await tx.execute(
        `INSERT INTO support_kb_votes (id, article_id, voter_key, vote, created_at) VALUES ($1, $2, $3, $4, $5)`,
        [`kbv_${crypto.randomUUID().replace(/-/g, '')}`, article.id, voterKey, vote, nowIso],
      );
      await tx.execute(
        vote === 'yes'
          ? `UPDATE support_kb_articles SET helpful_yes = helpful_yes + 1 WHERE id = $1`
          : `UPDATE support_kb_articles SET helpful_no = helpful_no + 1 WHERE id = $1`,
        [article.id],
      );
    } else if (existing.vote !== vote) {
      await tx.execute(`UPDATE support_kb_votes SET vote = $1 WHERE id = $2`, [vote, existing.id]);
      if (vote === 'yes') {
        await tx.execute(
          `UPDATE support_kb_articles SET helpful_yes = helpful_yes + 1, helpful_no = CASE WHEN helpful_no > 0 THEN helpful_no - 1 ELSE 0 END WHERE id = $1`,
          [article.id],
        );
      } else {
        await tx.execute(
          `UPDATE support_kb_articles SET helpful_no = helpful_no + 1, helpful_yes = CASE WHEN helpful_yes > 0 THEN helpful_yes - 1 ELSE 0 END WHERE id = $1`,
          [article.id],
        );
      }
    }
  });

  const updated = await db.queryOne<{helpful_yes: number; helpful_no: number}>(
    `SELECT helpful_yes, helpful_no FROM support_kb_articles WHERE id = $1`,
    [article.id],
  );
  return {
    helpfulYes: Number(updated?.helpful_yes ?? 0),
    helpfulNo: Number(updated?.helpful_no ?? 0),
    userVote: vote,
    viewerVote: vote,
  };
}

// ============================================================================
// Tickets: Creation, Customer Views, Agent Workspace Views, & Transitions
// ============================================================================

interface TicketRow extends Record<string, unknown> {
  id: string;
  ticket_code: string | null;
  ticket_number: number | null;
  user_id: string | null;
  sender_name: string;
  sender_email: string;
  category: string;
  category_slug: string | null;
  subcategory_id: string | null;
  subcategory_name: string | null;
  subject: string;
  message: string;
  status: string;
  workflow_status: string | null;
  priority: string | null;
  email_delivered: number | boolean;
  assigned_staff_id: string | null;
  assigned_team_id: string | null;
  assigned_agent_id: string | null;
  staff_reply_note: string | null;
  customer_minecraft_username: string | null;
  customer_maple_handle: string | null;
  dynamic_fields_json: string | null;
  appeal_punishment_id: string | null;
  appeal_punishment_code: string | null;
  appeal_snapshot_json: string | null;
  tags_json: string | null;
  escalated: number | boolean;
  escalated_at: string | null;
  escalation_reason: string | null;
  merged_into_ticket_id: string | null;
  first_response_at: string | null;
  last_customer_reply_at: string | null;
  last_agent_reply_at: string | null;
  last_public_activity_at: string | null;
  solved_at: string | null;
  solved_reason: string | null;
  closed_at: string | null;
  inactivity_stage: number;
  inactivity_next_run_at: string | null;
  inactivity_stopped_reason: string | null;
  csat_due_at: string | null;
  csat_sent_at: string | null;
  csat_cancelled: number | boolean;
  created_at: string;
  updated_at: string;
}

export interface AttachmentRef {
  id: string;
  ticketId?: string | null;
  messageId?: string | null;
  articleId?: string | null;
  originalName: string;
  mimeType: string;
  extension: string;
  sizeBytes: number;
  isImage: boolean;
  url: string;
  downloadUrl: string;
  createdAtIso?: string;
}

export interface TicketMessageView {
  id: string;
  ticketId: string;
  authorUserId: string | null;
  authorName: string;
  authorHandle: string | null;
  authorFirstName?: string;
  authorTeamName?: string | null;
  authorIconUrl?: string | null;
  authorType: 'customer' | 'agent' | 'system';
  authorRole: 'customer' | 'agent' | 'system';
  visibility: 'public' | 'internal';
  body: string;
  attachments: AttachmentRef[];
  isAutomated: boolean;
  createdAtIso: string;
}

export async function findTicketRowByIdOrCode(
  db: MapleDatabase,
  idOrCode: string,
): Promise<TicketRow | null> {
  const cleaned = idOrCode.trim();
  if (!cleaned) return null;
  const numMatch = /^#?([1-9]\d*)$/.exec(cleaned);
  if (numMatch) {
    const ticketNum = Number(numMatch[1]);
    const canonicalCode = `#${ticketNum}`;
    return db.queryOne<TicketRow>(
      `SELECT * FROM support_tickets
       WHERE id = $1 OR ticket_number = $2 OR UPPER(ticket_code) = UPPER($3)
       LIMIT 1`,
      [cleaned, ticketNum, canonicalCode],
    );
  }
  return db.queryOne<TicketRow>(
    `SELECT * FROM support_tickets WHERE id = $1 OR UPPER(ticket_code) = UPPER($1) LIMIT 1`,
    [cleaned],
  );
}

export async function appendTicketActivity(
  exec: SqlExecutor,
  params: {
    ticketId: string;
    actorUserId: string | null;
    actorName: string;
    activityType: string;
    visibility: 'public' | 'internal';
    summary: string;
    metadata?: Record<string, unknown>;
    createdAtIso?: string;
  },
): Promise<void> {
  await exec.execute(
    `INSERT INTO support_ticket_activities (
      id, ticket_id, actor_user_id, actor_name, activity_type, visibility, summary, metadata_json, created_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      `act_${crypto.randomUUID().replace(/-/g, '')}`,
      params.ticketId,
      params.actorUserId,
      params.actorName,
      params.activityType,
      params.visibility,
      params.summary.slice(0, 400),
      JSON.stringify(params.metadata ?? {}),
      params.createdAtIso ?? new Date().toISOString(),
    ],
  );
}

export const GUEST_TICKET_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
const MAX_GUEST_TICKET_TOKEN_TTL_SECONDS = 365 * 24 * 60 * 60;

/**
 * Creates a cryptographically random, expiring HMAC-SHA256 access token scoped
 * to a single guest ticket ID and normalized sender email.
 * Format: v2.<expEpochSeconds>.<nonceHex>.<hmacBase64Url>
 */
export function createGuestTicketAccessToken(
  sessionSecret: string,
  ticketId: string,
  senderEmail: string,
  options?: {ttlSeconds?: number; nowEpochSeconds?: number},
): string {
  const emailLower = senderEmail.trim().toLowerCase();
  const nowEpoch = options?.nowEpochSeconds ?? Math.floor(Date.now() / 1000);
  const ttl = Math.max(
    1,
    Math.min(
      MAX_GUEST_TICKET_TOKEN_TTL_SECONDS,
      Math.floor(options?.ttlSeconds ?? GUEST_TICKET_TOKEN_TTL_SECONDS),
    ),
  );
  const expEpoch = nowEpoch + ttl;
  const nonce = crypto.randomBytes(16).toString('hex');
  const mac = crypto
    .createHmac('sha256', sessionSecret)
    .update(`maple-guest-support:v2:${ticketId}:${emailLower}:${expEpoch}:${nonce}`, 'utf8')
    .digest('base64url');
  return `v2.${expEpoch}.${nonce}.${mac}`;
}

export function verifyGuestTicketAccessToken(
  sessionSecret: string,
  ticketId: string,
  senderEmail: string,
  candidateToken: string | null | undefined,
  options?: {nowEpochSeconds?: number},
): boolean {
  if (!candidateToken || typeof candidateToken !== 'string') return false;
  const trimmed = candidateToken.trim();
  if (!trimmed || trimmed.length > 256) return false;
  const parts = trimmed.split('.');
  if (parts.length !== 4 || parts[0] !== 'v2') return false;
  const expStr = parts[1] ?? '';
  const nonce = parts[2] ?? '';
  const providedSig = parts[3] ?? '';
  if (!/^\d{1,12}$/.test(expStr) || !/^[0-9a-f]{32}$/.test(nonce) || !providedSig) {
    return false;
  }
  const expEpoch = Number(expStr);
  const nowEpoch = options?.nowEpochSeconds ?? Math.floor(Date.now() / 1000);
  if (
    !Number.isSafeInteger(expEpoch) ||
    expEpoch <= nowEpoch ||
    expEpoch > nowEpoch + MAX_GUEST_TICKET_TOKEN_TTL_SECONDS
  ) {
    return false;
  }
  const emailLower = senderEmail.trim().toLowerCase();
  const expectedSig = crypto
    .createHmac('sha256', sessionSecret)
    .update(`maple-guest-support:v2:${ticketId}:${emailLower}:${expEpoch}:${nonce}`, 'utf8')
    .digest('base64url');
  const a = Buffer.from(expectedSig, 'utf8');
  const b = Buffer.from(providedSig, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function createFullSupportTicket(
  db: MapleDatabase,
  config: ServerConfig,
  input: {
    userId: string | null;
    senderName: string;
    senderEmail: string;
    categoryIdOrSlug: string;
    subcategoryId?: string | null;
    subject: string;
    description: string;
    priority?: TicketPriority;
    dynamicFields?: Record<string, unknown>;
    attachmentIds?: string[];
    appealPunishmentId?: string | null;
    appealPunishmentCode?: string | null;
  },
  mailerHooks?: SupportMailerDispatchHooks,
): Promise<
  | {ok: true; ticket: Awaited<ReturnType<typeof getTicketDetailForViewer>>; guestAccessToken?: string | null}
  | {
      ok: false;
      status: number;
      error: string;
      code?: string;
      existingTicketId?: string | null;
      existingTicketCode?: string | null;
    }
> {
  const account = input.userId ? await getAccountViewByUserId(db, input.userId) : null;
  if (input.userId && !account) {
    return {ok: false, status: 401, error: 'Authenticated Maple Account not found.'};
  }

  // Independently verify linked punishment appeal (never trust client-submitted punishment details)
  const rawAppealRef =
    (typeof input.appealPunishmentId === 'string' && input.appealPunishmentId.trim()) ||
    (typeof input.appealPunishmentCode === 'string' && input.appealPunishmentCode.trim()) ||
    '';
  let verifiedAppealSnapshot: PunishmentAppealSnapshot | null = null;
  if (rawAppealRef) {
    if (!account) {
      return {
        ok: false,
        status: 401,
        code: 'AUTH_REQUIRED_FOR_APPEAL',
        error: 'Sign in with Microsoft before submitting a linked punishment appeal.',
      };
    }
    const ownedPunishments = await listPunishmentsForAccount(db, account);
    const lowerRef = rawAppealRef.toLowerCase();
    const matchedPunishment = ownedPunishments.find(
      (p) => p.id === rawAppealRef || p.punishmentCode.toLowerCase() === lowerRef,
    );
    if (!matchedPunishment) {
      return {
        ok: false,
        status: 404,
        code: 'PUNISHMENT_NOT_FOUND',
        error: 'The punishment you are trying to appeal was not found on your account.',
      };
    }
    if (isSupportBlacklistPunishment(matchedPunishment)) {
      return {
        ok: false,
        status: 403,
        code: 'SUPPORT_BLACKLIST_NOT_APPEALABLE',
        error: 'Support Blacklist punishments cannot be appealed through the Support Center.',
      };
    }
    const openMap = await listOpenAppealsByPunishmentIds(db, [matchedPunishment.id]);
    const eligibility = evaluatePunishmentAppealEligibility(
      matchedPunishment,
      openMap.get(matchedPunishment.id) ?? null,
    );
    if (!eligibility.eligible) {
      if (eligibility.code === 'DUPLICATE_APPEAL') {
        return {
          ok: false,
          status: 409,
          code: 'DUPLICATE_APPEAL',
          error: eligibility.reason ?? 'An open appeal already exists for this punishment.',
          existingTicketId: eligibility.existingTicketId,
          existingTicketCode: eligibility.existingTicketCode,
        };
      }
      return {
        ok: false,
        status: 400,
        code: 'PUNISHMENT_NOT_ELIGIBLE',
        error: eligibility.reason ?? 'This punishment is not eligible for appeal.',
      };
    }
    verifiedAppealSnapshot = toPunishmentAppealSnapshot(matchedPunishment);
  }

  const catRow = await db.queryOne<{
    id: string;
    slug: string;
    name: string;
    default_team_id: string | null;
    require_auth?: number | boolean;
  }>(
    `SELECT id, slug, name, default_team_id, require_auth FROM support_categories WHERE (id = $1 OR slug = $1) AND is_active = 1`,
    [input.categoryIdOrSlug],
  );
  if (!catRow) {
    return {ok: false, status: 400, error: 'Selected support category is invalid or inactive.'};
  }

  const trimmedSubcategoryId = typeof input.subcategoryId === 'string' ? input.subcategoryId.trim() : '';
  const subRow = trimmedSubcategoryId
    ? await db.queryOne<{
        id: string;
        category_id: string;
        slug: string;
        name: string;
        default_priority: string;
        default_team_id: string | null;
        required_fields_json: string;
        require_auth?: number | boolean;
      }>(
        `SELECT * FROM support_subcategories WHERE (id = $1 OR slug = $1) AND category_id = $2 AND is_active = 1`,
        [trimmedSubcategoryId, catRow.id],
      )
    : null;
  if (trimmedSubcategoryId && !subRow) {
    return {
      ok: false,
      status: 400,
      error: 'Selected issue type (subcategory) does not belong to the chosen category.',
    };
  }

  if (!input.userId && (toBool(catRow.require_auth) || (subRow && toBool(subRow.require_auth)))) {
    return {
      ok: false,
      status: 401,
      code: 'SUPPORT_AUTH_REQUIRED',
      error: 'Please sign in with Microsoft to submit a request in this category.',
    };
  }

  const categoryName = catRow.name;
  const categorySlug = catRow.slug;
  const assignedTeamId = subRow?.default_team_id ?? catRow.default_team_id ?? 'team_general';
  // Customer priority selection is disabled; derive solely from subcategory default / automations
  const priority = normalizePriority(subRow?.default_priority);

  // Validate required & custom dynamic fields strictly for selected category/subcategory
  const customFieldRows = await db.queryAll<{
    field_key: string;
    label: string;
    field_type: string;
    options_json: string;
    category_id: string | null;
    subcategory_id: string | null;
    required: number | boolean;
    validation_json: string | null;
  }>(
    `SELECT field_key, label, field_type, options_json, category_id, subcategory_id, required, validation_json
     FROM support_custom_fields
     WHERE is_active = 1`,
  );

  const isFieldApplicable = (cf: (typeof customFieldRows)[number]) => {
    if (cf.subcategory_id && subRow) return cf.subcategory_id === subRow.id;
    if (cf.category_id && !cf.subcategory_id) return cf.category_id === catRow.id;
    return !cf.category_id && !cf.subcategory_id;
  };

  const applicableFields = customFieldRows.filter(isFieldApplicable);
  const fieldByKey = new Map(applicableFields.map((cf) => [cf.field_key, cf]));

  const requiredSet = new Set<string>(parseJson<string[]>(subRow?.required_fields_json, []));
  for (const cf of applicableFields) {
    if (toBool(cf.required)) {
      requiredSet.add(cf.field_key);
    }
  }

  const dynamicFields: Record<string, string> = {};
  if (input.dynamicFields !== undefined) {
    if (!isPlainRecord(input.dynamicFields)) {
      return {ok: false, status: 400, error: 'Dynamic form fields must be a JSON object.'};
    }
    for (const [rawKey, v] of Object.entries(input.dynamicFields)) {
      if (FORBIDDEN_FIELD_KEYS.has(rawKey)) {
        return {ok: false, status: 400, error: 'Invalid form field key submitted.'};
      }
      const meta = fieldByKey.get(rawKey);
      if (!meta) {
        return {
          ok: false,
          status: 400,
          error: `Field "${rawKey}" is not valid for the selected category.`,
        };
      }
      if (v === undefined || v === null) continue;
      if (meta.field_type === 'checkbox') {
        if (
          v === true ||
          (typeof v === 'string' && ['true', 'yes'].includes(v.trim().toLowerCase()))
        ) {
          dynamicFields[rawKey] = 'true';
        } else if (
          v !== false &&
          !(typeof v === 'string' && ['', 'false', 'no'].includes(v.trim().toLowerCase()))
        ) {
          return {ok: false, status: 400, error: `Invalid value for checkbox "${meta.label}".`};
        }
        continue;
      }
      if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') {
        return {ok: false, status: 400, error: `Invalid value for "${meta.label}".`};
      }
      const strVal = String(v).trim();
      if (strVal) {
        dynamicFields[rawKey] = strVal.slice(0, 8000);
      }
    }
  }

  // Validate attachment ownership & bind them to ticket
  const settings = await getAllSupportSettings(db);
  const requestedAttIds = Array.isArray(input.attachmentIds)
    ? input.attachmentIds.slice(0, settings.attachments.maxFilesPerUpload)
    : [];

  const verifiedAttachments: AttachmentRef[] = [];
  for (const attId of requestedAttIds) {
    const attRow = await db.queryOne<{
      id: string;
      uploader_user_id: string | null;
      ticket_id: string | null;
      original_name: string;
      mime_type: string;
      extension: string;
      size_bytes: number;
    }>(
      `SELECT id, uploader_user_id, ticket_id, original_name, mime_type, extension, size_bytes FROM support_attachments WHERE id = $1`,
      [attId],
    );
    if (input.userId && attRow && attRow.uploader_user_id === input.userId && !attRow.ticket_id) {
      verifiedAttachments.push({
        id: attRow.id,
        originalName: attRow.original_name,
        mimeType: attRow.mime_type,
        extension: attRow.extension,
        sizeBytes: Number(attRow.size_bytes),
        isImage: attRow.mime_type.startsWith('image/'),
        url: `/api/v1/support/attachments/${attRow.id}`,
        downloadUrl: `/api/v1/support/attachments/${attRow.id}`,
      });
    }
  }

  const hasCrashAttachment = verifiedAttachments.length > 0;
  for (const reqKey of requiredSet) {
    if (reqKey === 'crash_logs') {
      if (!dynamicFields.crash_logs && !hasCrashAttachment) {
        return {
          ok: false,
          status: 400,
          error: 'Please paste crash log details or attach a .log / screenshot file.',
        };
      }
      continue;
    }
    if (!dynamicFields[reqKey]) {
      const label = customFieldRows.find((f) => f.field_key === reqKey)?.label ?? reqKey;
      return {ok: false, status: 400, error: `Please complete the required field: ${label}.`};
    }
  }

  for (const cf of applicableFields) {
    const val = dynamicFields[cf.field_key];
    if (!val) continue;

    if (cf.field_type === 'select') {
      const opts = parseJson<{value: string; label: string}[]>(cf.options_json, []);
      if (opts.length > 0 && !opts.some((o) => o.value === val)) {
        return {ok: false, status: 400, error: `Invalid selection for "${cf.label}".`};
      }
    }

    if (cf.field_type === 'url') {
      try {
        const parsed = new URL(val);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          return {ok: false, status: 400, error: `"${cf.label}" must be a valid http(s) URL.`};
        }
      } catch {
        return {ok: false, status: 400, error: `"${cf.label}" must be a valid http(s) URL.`};
      }
    }

    const rules = parseJson<{minLength?: number; maxLength?: number; pattern?: string}>(
      cf.validation_json,
      {},
    );
    if (typeof rules.minLength === 'number' && val.length < rules.minLength) {
      return {
        ok: false,
        status: 400,
        error: `"${cf.label}" must be at least ${rules.minLength} characters.`,
      };
    }
    if (typeof rules.maxLength === 'number' && val.length > rules.maxLength) {
      return {
        ok: false,
        status: 400,
        error: `"${cf.label}" must be ${rules.maxLength} characters or fewer.`,
      };
    }
    if (typeof rules.pattern === 'string' && rules.pattern.trim()) {
      try {
        const regex = new RegExp(rules.pattern.trim());
        if (!regex.test(val)) {
          return {
            ok: false,
            status: 400,
            error: `"${cf.label}" does not match the required format.`,
          };
        }
      } catch {
        // Ignore malformed legacy regex safely
      }
    }
  }

  const nowIso = new Date().toISOString();
  const ticketId = `TKT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  let ticketCode = ticketId;

  let duplicateConflict: {id: string; ticketCode: string} | null = null;
  await db.transaction(async (tx) => {
    if (verifiedAppealSnapshot) {
      const openInsideTx = await listOpenAppealsByPunishmentIds(tx, [verifiedAppealSnapshot.id]);
      const existing = openInsideTx.get(verifiedAppealSnapshot.id) ?? null;
      if (existing) {
        duplicateConflict = existing;
        return;
      }
    }

    const allocated = await generateNextTicketNumber(tx);
    ticketCode = allocated.ticketCode;

    const verifiedMcUuid =
      account?.linkedMinecraft?.ownershipVerifiedViaMicrosoft ? account.linkedMinecraft.minecraftUuid : null;
    const customerMinecraftUsername =
      account?.linkedMinecraft?.currentUsername ?? verifiedAppealSnapshot?.targetMinecraftUsername ?? null;
    const customerDisplayHandle = account?.handle ?? null;
    const cleanSenderName = input.senderName.trim().slice(0, 80);

    await tx.execute(
      `INSERT INTO support_tickets (
        id, ticket_code, ticket_number, user_id, sender_name, sender_email, category, category_slug,
        subcategory_id, subcategory_name, subject, message, status, workflow_status,
        priority, email_delivered, assigned_staff_id, assigned_team_id, assigned_agent_id,
        customer_minecraft_username, customer_minecraft_uuid, customer_maple_handle, dynamic_fields_json,
        appeal_punishment_id, appeal_punishment_code, appeal_snapshot_json, tags_json,
        escalated, inactivity_stage, csat_cancelled, last_customer_reply_at, last_public_activity_at,
        created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8,
        $9, $10, $11, $12, 'open', 'new',
        $13, 0, NULL, $14, NULL,
        $15, $16, $17, $18,
        $19, $20, $21, '[]',
        0, 0, 0, $22, $23,
        $24, $25
      )`,
      [
        ticketId,
        ticketCode,
        allocated.ticketNumber,
        account?.id ?? null,
        cleanSenderName,
        input.senderEmail.trim().slice(0, 200),
        categoryName,
        categorySlug,
        subRow?.id ?? null,
        subRow?.name ?? null,
        input.subject.trim().slice(0, 140),
        input.description.trim().slice(0, 8000),
        priority,
        assignedTeamId,
        customerMinecraftUsername,
        verifiedMcUuid,
        customerDisplayHandle,
        JSON.stringify(dynamicFields),
        verifiedAppealSnapshot?.id ?? null,
        verifiedAppealSnapshot?.punishmentCode ?? null,
        verifiedAppealSnapshot ? JSON.stringify(verifiedAppealSnapshot) : null,
        nowIso,
        nowIso,
        nowIso,
        nowIso,
      ],
    );

    const msgId = `msg_${crypto.randomUUID().replace(/-/g, '')}`;
    await tx.execute(
      `INSERT INTO support_ticket_messages (
        id, ticket_id, author_user_id, author_name, author_handle, author_type,
        visibility, body, formatting, attachments_json, is_automated, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, 'customer', 'public', $6, 'plain', $7, 0, $8, $9)`,
      [
        msgId,
        ticketId,
        account?.id ?? null,
        cleanSenderName,
        customerDisplayHandle,
        input.description.trim().slice(0, 8000),
        JSON.stringify(verifiedAttachments),
        nowIso,
        nowIso,
      ],
    );

    for (const att of verifiedAttachments) {
      await tx.execute(
        `UPDATE support_attachments SET ticket_id = $1, message_id = $2 WHERE id = $3`,
        [ticketId, msgId, att.id],
      );
    }

    const appealSuffix = verifiedAppealSnapshot
      ? ` for punishment ${verifiedAppealSnapshot.punishmentCode}`
      : '';
    await appendTicketActivity(tx, {
      ticketId,
      actorUserId: account?.id ?? null,
      actorName: stripLeadingAt(account?.handle ?? cleanSenderName),
      activityType: 'ticket_created',
      visibility: 'public',
      summary: `Ticket ${ticketCode} created under ${categoryName}${subRow ? ` · ${subRow.name}` : ''}${appealSuffix}`,
      metadata: {
        priority,
        assignedTeamId,
        guestSubmission: !account,
        ...(verifiedAppealSnapshot ? {appealPunishmentCode: verifiedAppealSnapshot.punishmentCode} : {}),
      },
      createdAtIso: nowIso,
    });
  });

  if (duplicateConflict) {
    const conflict: {id: string; ticketCode: string} = duplicateConflict;
    return {
      ok: false,
      status: 409,
      code: 'DUPLICATE_APPEAL',
      error: `An appeal (${conflict.ticketCode}) is already open for this punishment.`,
      existingTicketId: conflict.id,
      existingTicketCode: conflict.ticketCode,
    };
  }

  // Send New Ticket Confirmation email (non-blocking if SMTP unconfigured)
  const guestAccessToken = !account
    ? createGuestTicketAccessToken(config.sessionSecret, ticketId, input.senderEmail)
    : null;
  const assignedTeamName = await resolveSupportTeamLabel(db, assignedTeamId);
  const mailRes = await sendSupportTemplateEmail(db, config, {
    templateKey: 'ticket_created',
    ticketId: ticketCode,
    toEmail: input.senderEmail.trim(),
    recipientName: input.senderName.trim(),
    variables: {
      ticket_id: ticketCode,
      ticket_subject: input.subject.trim(),
      customer_name: input.senderName.trim(),
      category_name: categoryName,
      support_team: assignedTeamName,
      priority,
      reply_time: formatEmailReplyTimestamp(nowIso),
      last_comment: input.description.trim().slice(0, 8000),
      reply_message: input.description.trim().slice(0, 8000),
      ticket_url: account
        ? `${config.appUrl}/support/requests/${toTicketUrlSlug(ticketCode)}`
        : `${config.appUrl}/support/guest/requests/${toTicketUrlSlug(ticketCode)}?token=${encodeURIComponent(
            guestAccessToken!,
          )}`,
    },
    dedupeKey: `created_${ticketId}`,
    hook: mailerHooks?.onTemplateEmail,
  });

  if (mailRes.status === 'sent') {
    await db.execute(`UPDATE support_tickets SET email_delivered = 1 WHERE id = $1`, [ticketId]);
  }

  const detail = account
    ? await getTicketDetailForViewer(db, ticketId, {viewerType: 'customer', userId: account.id})
    : await getTicketDetailForViewer(db, ticketId, {
        viewerType: 'guest',
        senderEmail: input.senderEmail,
      });
  return {ok: true, ticket: detail, guestAccessToken};
}

export function canStaffAccessTicket(
  staff: ResolvedSupportStaffContext,
  row: {assigned_team_id: string | null; assigned_agent_id: string | null},
): boolean {
  if (hasSupportPermission(staff, 'tickets.view_all')) return true;
  if (!hasSupportPermission(staff, 'tickets.view_team')) return false;
  if (row.assigned_agent_id === staff.userId) return true;
  if (!row.assigned_team_id) return true;
  return Boolean(staff.teamId && row.assigned_team_id === staff.teamId);
}

export async function getTicketDetailForViewer(
  db: MapleDatabase,
  idOrCode: string,
  viewer:
    | {viewerType: 'customer'; userId: string}
    | {viewerType: 'guest'; senderEmail: string}
    | {viewerType: 'agent'; staff: ResolvedSupportStaffContext},
) {
  const row = await findTicketRowByIdOrCode(db, idOrCode);
  if (!row) return null;

  if (viewer.viewerType === 'customer' && row.user_id !== viewer.userId) {
    return null;
  }
  if (
    viewer.viewerType === 'guest' &&
    row.sender_email.trim().toLowerCase() !== viewer.senderEmail.trim().toLowerCase()
  ) {
    return null;
  }
  if (viewer.viewerType === 'agent' && !canStaffAccessTicket(viewer.staff, row)) {
    return null;
  }

  const includeInternal = viewer.viewerType === 'agent';

  const msgRows = await db.queryAll<{
    id: string;
    ticket_id: string;
    author_user_id: string | null;
    author_name: string;
    author_handle: string | null;
    author_type: 'customer' | 'agent' | 'system';
    visibility: 'public' | 'internal';
    body: string;
    attachments_json: string;
    is_automated: number | boolean;
    created_at: string;
  }>(
    includeInternal
      ? `SELECT * FROM support_ticket_messages WHERE ticket_id = $1 ORDER BY created_at ASC`
      : `SELECT * FROM support_ticket_messages WHERE ticket_id = $1 AND visibility = 'public' ORDER BY created_at ASC`,
    [row.id],
  );

  const normalizeAttRef = (a: Partial<AttachmentRef>): AttachmentRef => {
    const mime = String(a.mimeType ?? 'application/octet-stream');
    const id = String(a.id ?? '');
    const url = a.url ?? a.downloadUrl ?? `/api/v1/support/attachments/${id}`;
    return {
      id,
      ticketId: a.ticketId ?? row.id,
      messageId: a.messageId ?? null,
      articleId: a.articleId ?? null,
      originalName: String(a.originalName ?? 'attachment'),
      mimeType: mime,
      extension: String(a.extension ?? ''),
      sizeBytes: Number(a.sizeBytes ?? 0),
      isImage: typeof a.isImage === 'boolean' ? a.isImage : mime.startsWith('image/'),
      url,
      downloadUrl: a.downloadUrl ?? url,
      createdAtIso: a.createdAtIso ?? row.created_at,
    };
  };

  const [staffMemberRows, supportTeamRows] = await Promise.all([
    db
      .queryAll<{
        user_id: string;
        team_id: string | null;
        display_name?: string | null;
        avatar_icon_url?: string | null;
      }>(
        `SELECT m.user_id, m.team_id, m.display_name, COALESCE(m.avatar_icon_url, ic.image_url) AS avatar_icon_url
         FROM support_staff_members m
         LEFT JOIN support_agent_icons ic ON ic.id = m.avatar_icon_id`,
      )
      .catch(() => []),
    db.queryAll<{id: string; name: string}>(`SELECT id, name FROM support_teams`).catch(() => []),
  ]);
  const teamNameById = new Map(supportTeamRows.map((t) => [t.id, t.name]));
  const staffMetaByUserId = new Map(
    staffMemberRows.map((m) => [
      m.user_id,
      {
        teamName: m.team_id ? teamNameById.get(m.team_id) ?? null : null,
        displayName: m.display_name ? stripLeadingAt(m.display_name) : null,
        avatarIconUrl: m.avatar_icon_url ?? null,
      },
    ]),
  );

  // Backfill legacy ticket initial message if ticket was created via legacy /api/v1/support/tickets
  const messages: TicketMessageView[] =
    msgRows.length > 0
      ? msgRows.map((m) => {
          const cleanName = stripLeadingAt(m.author_name);
          const cleanHandle = m.author_handle ? stripLeadingAt(m.author_handle) : null;
          const staffMeta =
            m.author_type === 'agent' && m.author_user_id
              ? staffMetaByUserId.get(m.author_user_id)
              : undefined;
          const customDisplayName = staffMeta?.displayName ?? null;
          const effectiveAgentName =
            m.author_type === 'agent' && customDisplayName
              ? resolveSupportAgentDisplayName(customDisplayName, cleanHandle || cleanName)
              : cleanName;
          return {
            id: m.id,
            ticketId: m.ticket_id,
            authorUserId: m.author_user_id,
            authorName: effectiveAgentName,
            authorHandle: cleanHandle,
            authorFirstName:
              m.author_type === 'agent' && customDisplayName
                ? effectiveAgentName
                : extractFirstName(cleanHandle || cleanName),
            authorTeamName:
              m.author_type === 'agent' ? staffMeta?.teamName ?? 'Maple Support' : null,
            authorIconUrl: m.author_type === 'agent' ? staffMeta?.avatarIconUrl ?? null : null,
            authorType: m.author_type,
            authorRole: m.author_type,
            visibility: m.visibility,
            body: m.body,
            attachments: parseJson<Partial<AttachmentRef>[]>(m.attachments_json, []).map(normalizeAttRef),
            isAutomated: toBool(m.is_automated),
            createdAtIso: m.created_at,
          };
        })
      : [
          {
            id: `legacy_${row.id}`,
            ticketId: row.id,
            authorUserId: row.user_id,
            authorName: stripLeadingAt(row.sender_name),
            authorHandle: row.customer_maple_handle ? stripLeadingAt(row.customer_maple_handle) : null,
            authorFirstName: extractFirstName(row.customer_maple_handle || row.sender_name),
            authorTeamName: null,
            authorIconUrl: null,
            authorType: 'customer',
            authorRole: 'customer',
            visibility: 'public',
            body: row.message,
            attachments: [],
            isAutomated: false,
            createdAtIso: row.created_at,
          },
        ];

  if (msgRows.length === 0 && row.staff_reply_note) {
    messages.push({
      id: `legacy_reply_${row.id}`,
      ticketId: row.id,
      authorUserId: row.assigned_staff_id,
      authorName: 'Maple Support',
      authorHandle: null,
      authorFirstName: 'Maple',
      authorTeamName: 'Maple Support',
      authorIconUrl: null,
      authorType: 'agent',
      authorRole: 'agent',
      visibility: 'public',
      body: row.staff_reply_note,
      attachments: [],
      isAutomated: false,
      createdAtIso: row.updated_at,
    });
  }

  const activityRows = await db.queryAll<{
    id: string;
    actor_name: string;
    activity_type: string;
    visibility: 'public' | 'internal';
    summary: string;
    created_at: string;
  }>(
    includeInternal
      ? `SELECT id, actor_name, activity_type, visibility, summary, created_at FROM support_ticket_activities WHERE ticket_id = $1 ORDER BY created_at ASC`
      : `SELECT id, actor_name, activity_type, visibility, summary, created_at FROM support_ticket_activities WHERE ticket_id = $1 AND visibility = 'public' ORDER BY created_at ASC`,
    [row.id],
  );

  const [teamRow, agentRow, csatRow, linkRows, customerAccount] = await Promise.all([
    row.assigned_team_id
      ? db.queryOne<{id: string; name: string}>(`SELECT id, name FROM support_teams WHERE id = $1`, [row.assigned_team_id])
      : Promise.resolve(null),
    row.assigned_agent_id
      ? db.queryOne<{id: string; handle: string}>(`SELECT id, handle FROM maple_users WHERE id = $1`, [row.assigned_agent_id])
      : Promise.resolve(null),
    db.queryOne<{
      id: string;
      rating: number;
      issue_resolved: string;
      agent_rating: number;
      feedback_text: string | null;
      suggestions_text: string | null;
      created_at: string;
    }>(`SELECT * FROM support_csat_feedback WHERE ticket_id = $1`, [row.id]),
    db.queryAll<{
      id: string;
      source_ticket_id: string;
      target_ticket_id: string;
      link_type: string;
      created_at: string;
    }>(
      `SELECT * FROM support_ticket_links WHERE source_ticket_id = $1 OR target_ticket_id = $1`,
      [row.id],
    ),
    row.user_id ? getAccountViewByUserId(db, row.user_id) : Promise.resolve(null),
  ]);

  const linkedTickets: {id: string; ticketCode: string; subject: string; workflowStatus: TicketWorkflowStatus; linkType: string}[] = [];
  const links: {id: string; targetTicketId: string; targetTicketCode: string; targetSubject: string; linkType: string; createdAtIso: string}[] = [];
  for (const lnk of linkRows) {
    const otherId = lnk.source_ticket_id === row.id ? lnk.target_ticket_id : lnk.source_ticket_id;
    const other = await db.queryOne<{
      id: string;
      user_id: string | null;
      assigned_team_id: string | null;
      assigned_agent_id: string | null;
      ticket_code: string | null;
      subject: string;
      workflow_status: string | null;
    }>(
      `SELECT id, user_id, assigned_team_id, assigned_agent_id, ticket_code, subject, workflow_status
       FROM support_tickets WHERE id = $1`,
      [otherId],
    );
    if (!other) continue;
    if (viewer.viewerType === 'customer' && other.user_id !== viewer.userId) continue;
    if (viewer.viewerType === 'agent' && !canStaffAccessTicket(viewer.staff, other)) continue;
    const code = other.ticket_code ?? other.id;
    linkedTickets.push({
      id: other.id,
      ticketCode: code,
      subject: other.subject,
      workflowStatus: normalizeWorkflowStatus(other.workflow_status),
      linkType: lnk.link_type,
    });
    links.push({
      id: lnk.id,
      targetTicketId: other.id,
      targetTicketCode: code,
      targetSubject: other.subject,
      linkType: lnk.link_type,
      createdAtIso: lnk.created_at,
    });
  }

  const workflowStatus = normalizeWorkflowStatus(row.workflow_status ?? row.status);
  const settings = await getAllSupportSettings(db);
  const solvedAtMs = row.solved_at ? Date.parse(row.solved_at) : null;
  const reopenWindowMs = settings.tickets.allowReopenDays * 24 * 60 * 60 * 1000;
  const canReopen =
    workflowStatus === 'solved' &&
    (!solvedAtMs || Date.now() - solvedAtMs <= reopenWindowMs);
  const canSubmitCsat =
    (workflowStatus === 'solved' || workflowStatus === 'closed') && !csatRow;

  const baseTicket = {
    id: row.id,
    ticketCode: row.ticket_code ?? row.id,
    ticketNumber:
      row.ticket_number !== null && row.ticket_number !== undefined
        ? Number(row.ticket_number)
        : null,
    userId: row.user_id,
    senderName: row.sender_name,
    senderEmail: row.sender_email,
    category: row.category,
    categoryName: row.category,
    categorySlug: row.category_slug ?? '',
    subcategoryId: row.subcategory_id,
    subcategoryName: row.subcategory_name,
    subject: row.subject,
    description: row.message,
    workflowStatus,
    priority: normalizePriority(row.priority),
    assignedTeamId: row.assigned_team_id,
    assignedTeamName: teamRow?.name ?? null,
    assignedAgentId: row.assigned_agent_id,
    assignedAgentHandle: agentRow?.handle ?? null,
    assignedAgentDisplayName: row.assigned_agent_id
      ? staffMetaByUserId.get(row.assigned_agent_id)?.displayName ?? null
      : null,
    assignedAgentIconUrl: row.assigned_agent_id
      ? staffMetaByUserId.get(row.assigned_agent_id)?.avatarIconUrl ?? null
      : null,
    customerMinecraftUsername: row.customer_minecraft_username,
    customerMinecraftUuid: customerAccount?.linkedMinecraft?.minecraftUuid ?? null,
    customerDiscordUsername: customerAccount?.linkedDiscord?.username ?? null,
    customerMaplePlus: customerAccount?.maplePlus ?? false,
    customerMapleHandle: row.customer_maple_handle,
    dynamicFields: parseJson<Record<string, string>>(row.dynamic_fields_json, {}),
    appealPunishmentId: row.appeal_punishment_id ?? null,
    appealPunishmentCode: row.appeal_punishment_code ?? null,
    appealPunishment: row.appeal_snapshot_json
      ? parseJson<PunishmentAppealSnapshot | null>(row.appeal_snapshot_json, null)
      : null,
    mergedIntoTicketId: row.merged_into_ticket_id,
    tags: [] as string[],
    escalated: toBool(row.escalated),
    escalationReason: null as string | null,
    inactivityReminderStage: Number(row.inactivity_stage ?? 0),
    solvedByMode: row.solved_reason,
    replyCount: messages.length,
    canReopen,
    canSubmitCsat,
    firstResponseAtIso: row.first_response_at,
    solvedAtIso: row.solved_at,
    closedAtIso: row.closed_at,
    createdAtIso: row.created_at,
    updatedAtIso: row.updated_at,
    messages,
    activities: activityRows.map((a) => ({
      id: a.id,
      ticketId: row.id,
      actorUserId: null,
      actorName: a.actor_name,
      activityType: a.activity_type,
      actionType: a.activity_type,
      visibility: a.visibility,
      summary: a.summary,
      createdAtIso: a.created_at,
    })),
    csat: csatRow
      ? {
          id: csatRow.id,
          rating: Number(csatRow.rating),
          issueResolved: csatRow.issue_resolved as 'yes' | 'partial' | 'no',
          agentRating: Number(csatRow.agent_rating),
          feedbackText: csatRow.feedback_text,
          suggestionsText: csatRow.suggestions_text,
          createdAtIso: csatRow.created_at,
        }
      : null,
    linkedTickets,
    links,
  };

  if (viewer.viewerType === 'customer') {
    const safeMergedIntoTicketId =
      row.merged_into_ticket_id &&
      linkedTickets.some((lt) => lt.id === row.merged_into_ticket_id)
        ? row.merged_into_ticket_id
        : null;
    const safeActivities = baseTicket.activities.map((a) => {
      if (a.activityType === 'ticket_merged' && !safeMergedIntoTicketId) {
        return {...a, summary: 'Merged by support'};
      }
      return a;
    });
    return {
      ...baseTicket,
      activities: safeActivities,
      assignedTeamId: null,
      assignedAgentId: null,
      mergedIntoTicketId: safeMergedIntoTicketId,
      inactivityReminderStage: 0,
      solvedByMode: null,
    };
  }

  const visibleCodes = new Set(linkedTickets.flatMap((lt) => [lt.ticketCode, lt.id]));
  const safeAgentMergedInto =
    row.merged_into_ticket_id && visibleCodes.has(row.merged_into_ticket_id)
      ? row.merged_into_ticket_id
      : null;
  const safeAgentActivities = baseTicket.activities.map((a) => {
    if (
      (a.activityType === 'ticket_merged' ||
        a.activityType === 'ticket_merged_in' ||
        a.activityType === 'ticket_linked') &&
      !Array.from(visibleCodes).some((code) => a.summary.includes(code))
    ) {
      return {...a, summary: 'Ticket linked with a restricted request'};
    }
    return a;
  });

  return {
    ...baseTicket,
    activities: safeAgentActivities,
    mergedIntoTicketId: safeAgentMergedInto,
    tags: parseJson<string[]>(row.tags_json, []),
    escalated: toBool(row.escalated),
    escalatedAtIso: row.escalated_at,
    escalationReason: row.escalation_reason,
    inactivityStage: Number(row.inactivity_stage ?? 0),
    inactivityNextRunAtIso: row.inactivity_next_run_at,
    inactivityStoppedReason: row.inactivity_stopped_reason,
    csatDueAtIso: row.csat_due_at,
    csatSentAtIso: row.csat_sent_at,
    csatCancelled: toBool(row.csat_cancelled),
  };
}

export async function listCustomerRequests(
  db: MapleDatabase,
  userId: string,
  filters: {status?: string; search?: string} = {},
) {
  const rows = await db.queryAll<TicketRow>(
    `SELECT * FROM support_tickets WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 100`,
    [userId],
  );
  const search = filters.search?.trim().toLowerCase() ?? '';
  const statusFilter = filters.status && filters.status !== 'all' ? filters.status : null;

  return rows
    .map((r) => ({
      id: r.id,
      ticketCode: r.ticket_code ?? r.id,
      ticketNumber:
        r.ticket_number !== null && r.ticket_number !== undefined
          ? Number(r.ticket_number)
          : null,
      subject: r.subject,
      category: r.category,
      categoryName: r.category,
      categorySlug: r.category_slug ?? '',
      subcategoryId: r.subcategory_id,
      subcategoryName: r.subcategory_name,
      workflowStatus: normalizeWorkflowStatus(r.workflow_status ?? r.status),
      priority: normalizePriority(r.priority),
      updatedAtIso: r.updated_at,
      createdAtIso: r.created_at,
      solvedAtIso: r.solved_at,
    }))
    .filter((t) => {
      if (statusFilter && t.workflowStatus !== statusFilter) return false;
      if (search) {
        return (
          t.ticketCode.toLowerCase().includes(search) ||
          t.subject.toLowerCase().includes(search) ||
          t.category.toLowerCase().includes(search)
        );
      }
      return true;
    });
}

export async function postCustomerReply(
  db: MapleDatabase,
  config: ServerConfig,
  input: {
    idOrCode: string;
    userId: string;
    body: string;
    attachmentIds?: string[];
  },
  mailerHooks?: SupportMailerDispatchHooks,
): Promise<
  | {ok: true; ticket: Awaited<ReturnType<typeof getTicketDetailForViewer>>}
  | {ok: false; status: number; error: string}
> {
  const row = await findTicketRowByIdOrCode(db, input.idOrCode);
  if (!row || row.user_id !== input.userId) {
    return {ok: false, status: 404, error: 'Support ticket not found.'};
  }

  const currentStatus = normalizeWorkflowStatus(row.workflow_status ?? row.status);
  if (currentStatus === 'closed') {
    return {
      ok: false,
      status: 409,
      error: 'Closed tickets cannot receive replies. Please open a new support request.',
    };
  }

  const account = await getAccountViewByUserId(db, input.userId);
  if (!account) return {ok: false, status: 401, error: 'Account not found.'};

  const settings = await getAllSupportSettings(db);
  const verifiedAttachments: AttachmentRef[] = [];
  for (const attId of (input.attachmentIds ?? []).slice(0, settings.attachments.maxFilesPerUpload)) {
    const attRow = await db.queryOne<{
      id: string;
      uploader_user_id: string | null;
      ticket_id: string | null;
      original_name: string;
      mime_type: string;
      extension: string;
      size_bytes: number;
    }>(`SELECT * FROM support_attachments WHERE id = $1`, [attId]);
    if (attRow && attRow.uploader_user_id === input.userId && (!attRow.ticket_id || attRow.ticket_id === row.id)) {
      verifiedAttachments.push({
        id: attRow.id,
        originalName: attRow.original_name,
        mimeType: attRow.mime_type,
        extension: attRow.extension,
        sizeBytes: Number(attRow.size_bytes),
        isImage: attRow.mime_type.startsWith('image/'),
        url: `/api/v1/support/attachments/${attRow.id}`,
        downloadUrl: `/api/v1/support/attachments/${attRow.id}`,
      });
    }
  }

  const nowIso = new Date().toISOString();
  const wasSolved = currentStatus === 'solved';
  const nextStatus: TicketWorkflowStatus =
    currentStatus === 'pending' || currentStatus === 'solved' || currentStatus === 'new'
      ? 'open'
      : currentStatus;

  await db.transaction(async (tx) => {
    const msgId = `msg_${crypto.randomUUID().replace(/-/g, '')}`;
    await tx.execute(
      `INSERT INTO support_ticket_messages (
        id, ticket_id, author_user_id, author_name, author_handle, author_type,
        visibility, body, formatting, attachments_json, is_automated, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, 'customer', 'public', $6, 'plain', $7, 0, $8, $9)`,
      [
        msgId,
        row.id,
        account.id,
        row.sender_name,
        account.handle,
        input.body.trim().slice(0, 8000),
        JSON.stringify(verifiedAttachments),
        nowIso,
        nowIso,
      ],
    );

    for (const att of verifiedAttachments) {
      await tx.execute(`UPDATE support_attachments SET ticket_id = $1, message_id = $2 WHERE id = $3`, [
        row.id,
        msgId,
        att.id,
      ]);
    }

    await tx.execute(
      `UPDATE support_tickets
       SET workflow_status = $1,
           status = $2,
           last_customer_reply_at = $3,
           last_public_activity_at = $3,
           inactivity_stage = 0,
           inactivity_next_run_at = NULL,
           inactivity_stopped_reason = 'customer_replied',
           csat_due_at = CASE WHEN $4 = 1 THEN NULL ELSE csat_due_at END,
           csat_cancelled = CASE WHEN $4 = 1 THEN 1 ELSE csat_cancelled END,
           updated_at = $3
       WHERE id = $5`,
      [nextStatus, mapWorkflowToLegacyStatus(nextStatus), nowIso, wasSolved ? 1 : 0, row.id],
    );

    await appendTicketActivity(tx, {
      ticketId: row.id,
      actorUserId: account.id,
      actorName: stripLeadingAt(account.handle),
      activityType: wasSolved ? 'ticket_reopened' : 'customer_replied',
      visibility: 'public',
      summary: wasSolved
        ? `${stripLeadingAt(account.handle)} replied and reopened the ticket`
        : `${stripLeadingAt(account.handle)} added a customer reply`,
      createdAtIso: nowIso,
    });
  });

  if (wasSolved) {
    const ticketCode = row.ticket_code ?? row.id;
    await sendSupportTemplateEmail(db, config, {
      templateKey: 'ticket_reopened',
      ticketId: ticketCode,
      toEmail: row.sender_email,
      recipientName: row.sender_name,
      variables: {
        ticket_id: ticketCode,
        ticket_subject: row.subject,
        customer_name: row.sender_name,
        reply_time: formatEmailReplyTimestamp(nowIso),
        last_comment: input.body.trim().slice(0, 8000),
        reply_message: input.body.trim().slice(0, 8000),
        ticket_url: `${config.appUrl}/support/requests/${toTicketUrlSlug(ticketCode)}`,
      },
      hook: mailerHooks?.onTemplateEmail,
    });
  }

  const detail = await getTicketDetailForViewer(db, row.id, {viewerType: 'customer', userId: input.userId});
  return {ok: true, ticket: detail};
}

export async function getTicketDetailForGuestToken(
  db: MapleDatabase,
  sessionSecret: string,
  idOrCode: string,
  guestToken: string | null | undefined,
) {
  const row = await findTicketRowByIdOrCode(db, idOrCode);
  if (!row) return null;
  if (!verifyGuestTicketAccessToken(sessionSecret, row.id, row.sender_email, guestToken)) {
    return null;
  }
  return getTicketDetailForViewer(db, row.id, {
    viewerType: 'guest',
    senderEmail: row.sender_email,
  });
}

export async function postGuestReply(
  db: MapleDatabase,
  config: ServerConfig,
  input: {
    idOrCode: string;
    guestToken: string | null | undefined;
    body: string;
  },
  mailerHooks?: SupportMailerDispatchHooks,
): Promise<
  | {ok: true; ticket: Awaited<ReturnType<typeof getTicketDetailForViewer>>}
  | {ok: false; status: number; error: string}
> {
  const row = await findTicketRowByIdOrCode(db, input.idOrCode);
  if (
    !row ||
    !verifyGuestTicketAccessToken(config.sessionSecret, row.id, row.sender_email, input.guestToken)
  ) {
    return {ok: false, status: 404, error: 'Support ticket not found.'};
  }

  const blacklisted = await checkSupportBlacklist(db, {
    email: row.sender_email,
  });
  if (blacklisted) {
    return {
      ok: false,
      status: 403,
      error: blacklisted.expiresAtIso
        ? `You are temporarily blacklisted from submitting support replies until ${blacklisted.expiresAtIso}.`
        : 'You are temporarily blacklisted from submitting support replies.',
    };
  }

  const currentStatus = normalizeWorkflowStatus(row.workflow_status ?? row.status);
  if (currentStatus === 'closed') {
    return {
      ok: false,
      status: 409,
      error: 'Closed tickets cannot receive replies. Please open a new support request.',
    };
  }

  const nowIso = new Date().toISOString();
  const wasSolved = currentStatus === 'solved';
  const nextStatus: TicketWorkflowStatus =
    currentStatus === 'pending' || currentStatus === 'solved' || currentStatus === 'new'
      ? 'open'
      : currentStatus;
  const senderLabel = stripLeadingAt(row.sender_name);

  await db.transaction(async (tx) => {
    const msgId = `msg_${crypto.randomUUID().replace(/-/g, '')}`;
    await tx.execute(
      `INSERT INTO support_ticket_messages (
        id, ticket_id, author_user_id, author_name, author_handle, author_type,
        visibility, body, formatting, attachments_json, is_automated, created_at, updated_at
      ) VALUES ($1, $2, NULL, $3, NULL, 'customer', 'public', $4, 'plain', '[]', 0, $5, $6)`,
      [msgId, row.id, row.sender_name, input.body.trim().slice(0, 8000), nowIso, nowIso],
    );

    await tx.execute(
      `UPDATE support_tickets
       SET workflow_status = $1,
           status = $2,
           last_customer_reply_at = $3,
           last_public_activity_at = $3,
           inactivity_stage = 0,
           inactivity_next_run_at = NULL,
           inactivity_stopped_reason = 'customer_replied',
           csat_due_at = CASE WHEN $4 = 1 THEN NULL ELSE csat_due_at END,
           csat_cancelled = CASE WHEN $4 = 1 THEN 1 ELSE csat_cancelled END,
           updated_at = $3
       WHERE id = $5`,
      [nextStatus, mapWorkflowToLegacyStatus(nextStatus), nowIso, wasSolved ? 1 : 0, row.id],
    );

    await appendTicketActivity(tx, {
      ticketId: row.id,
      actorUserId: null,
      actorName: senderLabel,
      activityType: wasSolved ? 'ticket_reopened' : 'customer_replied',
      visibility: 'public',
      summary: wasSolved
        ? `${senderLabel} replied via email link and reopened the ticket`
        : `${senderLabel} added a reply via email link`,
      createdAtIso: nowIso,
    });
  });

  if (wasSolved) {
    const ticketCode = row.ticket_code ?? row.id;
    const token = createGuestTicketAccessToken(config.sessionSecret, row.id, row.sender_email);
    await sendSupportTemplateEmail(db, config, {
      templateKey: 'ticket_reopened',
      ticketId: ticketCode,
      toEmail: row.sender_email,
      recipientName: row.sender_name,
      variables: {
        ticket_id: ticketCode,
        ticket_subject: row.subject,
        customer_name: row.sender_name,
        reply_time: formatEmailReplyTimestamp(nowIso),
        last_comment: input.body.trim().slice(0, 8000),
        reply_message: input.body.trim().slice(0, 8000),
        ticket_url: `${config.appUrl}/support/guest/requests/${toTicketUrlSlug(ticketCode)}?token=${encodeURIComponent(token)}`,
      },
      hook: mailerHooks?.onTemplateEmail,
    });
  }

  const detail = await getTicketDetailForViewer(db, row.id, {
    viewerType: 'guest',
    senderEmail: row.sender_email,
  });
  return {ok: true, ticket: detail};
}

export async function reopenTicketByCustomer(
  db: MapleDatabase,
  config: ServerConfig,
  idOrCode: string,
  userId: string,
  mailerHooks?: SupportMailerDispatchHooks,
): Promise<
  | {ok: true; ticket: Awaited<ReturnType<typeof getTicketDetailForViewer>>}
  | {ok: false; status: number; error: string}
> {
  const row = await findTicketRowByIdOrCode(db, idOrCode);
  if (!row || row.user_id !== userId) {
    return {ok: false, status: 404, error: 'Support ticket not found.'};
  }
  const current = normalizeWorkflowStatus(row.workflow_status ?? row.status);
  if (current !== 'solved') {
    return {ok: false, status: 409, error: 'Only Solved tickets can be reopened.'};
  }

  const settings = await getAllSupportSettings(db);
  if (row.solved_at) {
    const reopenWindowMs = settings.tickets.allowReopenDays * 24 * 60 * 60 * 1000;
    if (Date.now() - Date.parse(row.solved_at) > reopenWindowMs) {
      return {
        ok: false,
        status: 409,
        error: `This ticket passed the ${settings.tickets.allowReopenDays}-day reopen window. Please submit a follow-up ticket.`,
      };
    }
  }

  const nowIso = new Date().toISOString();
  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE support_tickets
       SET workflow_status = 'open',
           status = 'open',
           inactivity_stage = 0,
           inactivity_next_run_at = NULL,
           inactivity_stopped_reason = 'customer_reopened',
           csat_due_at = NULL,
           csat_cancelled = 1,
           updated_at = $1
       WHERE id = $2`,
      [nowIso, row.id],
    );
    await appendTicketActivity(tx, {
      ticketId: row.id,
      actorUserId: userId,
      actorName: row.customer_maple_handle ? stripLeadingAt(row.customer_maple_handle) : stripLeadingAt(row.sender_name),
      activityType: 'ticket_reopened',
      visibility: 'public',
      summary: 'Ticket reopened by customer',
      createdAtIso: nowIso,
    });
  });

  const lastPublicMsg = await db.queryOne<{body: string}>(
    `SELECT body FROM support_ticket_messages
     WHERE ticket_id = $1 AND visibility = 'public'
     ORDER BY created_at DESC
     LIMIT 1`,
    [row.id],
  );
  const ticketCode = row.ticket_code ?? row.id;
  await sendSupportTemplateEmail(db, config, {
    templateKey: 'ticket_reopened',
    ticketId: ticketCode,
    toEmail: row.sender_email,
    recipientName: row.sender_name,
    variables: {
      ticket_id: ticketCode,
      ticket_subject: row.subject,
      customer_name: row.sender_name,
      reply_time: formatEmailReplyTimestamp(nowIso),
      last_comment: (lastPublicMsg?.body ?? '').trim(),
      reply_message: (lastPublicMsg?.body ?? '').trim(),
      ticket_url: `${config.appUrl}/support/requests/${toTicketUrlSlug(ticketCode)}`,
    },
    hook: mailerHooks?.onTemplateEmail,
  });

  const detail = await getTicketDetailForViewer(db, row.id, {viewerType: 'customer', userId});
  return {ok: true, ticket: detail};
}

export async function submitCsatFeedback(
  db: MapleDatabase,
  input: {
    idOrCode: string;
    userId: string;
    rating: number;
    issueResolved: 'yes' | 'partial' | 'no';
    agentRating: number;
    feedbackText?: string;
    suggestionsText?: string;
  },
): Promise<{ok: true; csatId: string} | {ok: false; status: number; error: string}> {
  const row = await findTicketRowByIdOrCode(db, input.idOrCode);
  if (!row || row.user_id !== input.userId) {
    return {ok: false, status: 404, error: 'Support ticket not found.'};
  }
  const status = normalizeWorkflowStatus(row.workflow_status ?? row.status);
  if (status !== 'solved' && status !== 'closed') {
    return {
      ok: false,
      status: 409,
      error: 'Customer satisfaction feedback is available once a ticket is Solved or Closed.',
    };
  }
  const existing = await db.queryOne<{id: string}>(
    `SELECT id FROM support_csat_feedback WHERE ticket_id = $1`,
    [row.id],
  );
  if (existing) {
    return {ok: false, status: 409, error: 'Feedback has already been submitted for this ticket.'};
  }

  const rating = Math.min(5, Math.max(1, Math.round(input.rating)));
  const agentRating = Math.min(5, Math.max(1, Math.round(input.agentRating)));
  const csatId = `csat_${crypto.randomUUID().replace(/-/g, '')}`;
  const nowIso = new Date().toISOString();

  await db.transaction(async (tx) => {
    await tx.execute(
      `INSERT INTO support_csat_feedback (
        id, ticket_id, user_id, agent_user_id, rating, issue_resolved, agent_rating,
        feedback_text, suggestions_text, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        csatId,
        row.id,
        input.userId,
        row.assigned_agent_id,
        rating,
        input.issueResolved,
        agentRating,
        input.feedbackText?.trim().slice(0, 2000) || null,
        input.suggestionsText?.trim().slice(0, 2000) || null,
        nowIso,
      ],
    );
    await appendTicketActivity(tx, {
      ticketId: row.id,
      actorUserId: input.userId,
      actorName: row.customer_maple_handle ? stripLeadingAt(row.customer_maple_handle) : stripLeadingAt(row.sender_name),
      activityType: 'csat_submitted',
      visibility: 'public',
      summary: `Customer submitted ${rating}/5 satisfaction feedback`,
      createdAtIso: nowIso,
    });
  });

  return {ok: true, csatId};
}

// ============================================================================
// Agent Workspace Operations
// ============================================================================

export type AgentTicketView =
  | 'all'
  | 'new'
  | 'unassigned'
  | 'my_tickets'
  | 'open'
  | 'pending'
  | 'on_hold'
  | 'recently_solved'
  | 'high_priority'
  | 'urgent'
  | 'escalated';

export async function listTicketsForAgentWorkspace(
  db: MapleDatabase,
  staff: ResolvedSupportStaffContext,
  filters: {
    view?: AgentTicketView;
    search?: string;
    categorySlug?: string;
    teamId?: string;
    priority?: string;
    tag?: string;
  },
) {
  const scope = buildStaffTicketScopeWhere(staff);
  if (scope.blocked) {
    return [];
  }
  const rows = await db.queryAll<TicketRow>(
    scope.whereSql
      ? `SELECT * FROM support_tickets WHERE ${scope.whereSql} ORDER BY updated_at DESC LIMIT 400`
      : `SELECT * FROM support_tickets ORDER BY updated_at DESC LIMIT 400`,
    scope.params,
  );
  const [teams, users, staffMembers] = await Promise.all([
    db.queryAll<{id: string; name: string}>(`SELECT id, name FROM support_teams`),
    db.queryAll<{id: string; handle: string}>(`SELECT id, handle FROM maple_users`),
    db
      .queryAll<{user_id: string; display_name?: string | null}>(
        `SELECT user_id, display_name FROM support_staff_members`,
      )
      .catch(() => []),
  ]);
  const teamMap = new Map(teams.map((t) => [t.id, t.name]));
  const userMap = new Map(users.map((u) => [u.id, u.handle]));
  const staffDisplayNameMap = new Map(
    staffMembers.map((m) => [m.user_id, m.display_name ? stripLeadingAt(m.display_name) : null]),
  );

  const search = filters.search?.trim().toLowerCase() ?? '';
  const view = filters.view ?? 'all';
  const catFilter = filters.categorySlug && filters.categorySlug !== 'all' ? filters.categorySlug : null;
  const teamFilter = filters.teamId && filters.teamId !== 'all' ? filters.teamId : null;
  const prioFilter = filters.priority && filters.priority !== 'all' ? filters.priority : null;
  const tagFilter = filters.tag?.trim().toLowerCase() || null;

  const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;

  return rows
    .filter((r) => canStaffAccessTicket(staff, r))
    .map((r) => {
      const wf = normalizeWorkflowStatus(r.workflow_status ?? r.status);
      const prio = normalizePriority(r.priority);
      const tags = parseJson<string[]>(r.tags_json, []);
      return {
        id: r.id,
        ticketCode: r.ticket_code ?? r.id,
        ticketNumber:
          r.ticket_number !== null && r.ticket_number !== undefined
            ? Number(r.ticket_number)
            : null,
        userId: r.user_id,
        senderName: r.sender_name,
        senderEmail: r.sender_email,
        customerMapleHandle: r.customer_maple_handle,
        customerMinecraftUsername: r.customer_minecraft_username,
        category: r.category,
        categoryName: r.category,
        categorySlug: r.category_slug ?? '',
        subcategoryId: r.subcategory_id,
        subcategoryName: r.subcategory_name,
        subject: r.subject,
        workflowStatus: wf,
        priority: prio,
        assignedTeamId: r.assigned_team_id,
        assignedTeamName: r.assigned_team_id ? teamMap.get(r.assigned_team_id) ?? null : null,
        assignedAgentId: r.assigned_agent_id,
        assignedAgentHandle: r.assigned_agent_id ? userMap.get(r.assigned_agent_id) ?? null : null,
        assignedAgentDisplayName: r.assigned_agent_id
          ? staffDisplayNameMap.get(r.assigned_agent_id) ?? null
          : null,
        tags,
        escalated: toBool(r.escalated),
        createdAtIso: r.created_at,
        updatedAtIso: r.updated_at,
        solvedAtIso: r.solved_at,
      };
    })
    .filter((t) => {
      if (view === 'new' && t.workflowStatus !== 'new') return false;
      if (view === 'unassigned' && (t.assignedAgentId !== null || t.workflowStatus === 'closed')) return false;
      if (view === 'my_tickets' && t.assignedAgentId !== staff.userId) return false;
      if (view === 'open' && t.workflowStatus !== 'open') return false;
      if (view === 'pending' && t.workflowStatus !== 'pending') return false;
      if (view === 'on_hold' && t.workflowStatus !== 'on_hold') return false;
      if (view === 'recently_solved') {
        if (t.workflowStatus !== 'solved') return false;
        if (t.solvedAtIso && Date.parse(t.solvedAtIso) < sevenDaysAgo) return false;
      }
      if (view === 'high_priority' && t.priority !== 'high') return false;
      if (view === 'urgent' && t.priority !== 'urgent') return false;
      if (view === 'escalated' && !t.escalated) return false;

      if (catFilter && t.categorySlug !== catFilter) return false;
      if (teamFilter && t.assignedTeamId !== teamFilter) return false;
      if (prioFilter && t.priority !== prioFilter) return false;
      if (tagFilter && !t.tags.some((tg) => tg.toLowerCase() === tagFilter)) return false;

      if (search) {
        return (
          t.ticketCode.toLowerCase().includes(search) ||
          t.id.toLowerCase().includes(search) ||
          t.subject.toLowerCase().includes(search) ||
          t.senderName.toLowerCase().includes(search) ||
          t.senderEmail.toLowerCase().includes(search) ||
          (t.customerMapleHandle ?? '').toLowerCase().includes(search) ||
          (t.customerMinecraftUsername ?? '').toLowerCase().includes(search)
        );
      }
      return true;
    });
}

export async function postAgentMessage(
  db: MapleDatabase,
  config: ServerConfig,
  input: {
    idOrCode: string;
    staff: ResolvedSupportStaffContext;
    visibility: 'public' | 'internal';
    body: string;
    targetStatus?: TicketWorkflowStatus;
    attachmentIds?: string[];
    cannedMessageId?: string;
  },
  mailerHooks?: SupportMailerDispatchHooks,
): Promise<
  | {ok: true; ticket: Awaited<ReturnType<typeof getTicketDetailForViewer>>}
  | {ok: false; status: number; error: string}
> {
  const row = await findTicketRowByIdOrCode(db, input.idOrCode);
  if (!row) return {ok: false, status: 404, error: 'Support ticket not found.'};
  if (!canStaffAccessTicket(input.staff, row)) {
    return {ok: false, status: 403, error: 'Ticket belongs to another support team.'};
  }

  const currentStatus = normalizeWorkflowStatus(row.workflow_status ?? row.status);
  const nextStatus =
    input.visibility === 'internal'
      ? currentStatus
      : input.targetStatus ?? (currentStatus === 'new' ? 'pending' : currentStatus);

  if (input.visibility === 'public' && !isValidStatusTransition(currentStatus, nextStatus)) {
    return {
      ok: false,
      status: 400,
      error: `Invalid ticket status transition from ${currentStatus} to ${nextStatus}.`,
    };
  }

  const settings = await getAllSupportSettings(db);
  const verifiedAttachments: AttachmentRef[] = [];
  for (const attId of (input.attachmentIds ?? []).slice(0, settings.attachments.maxFilesPerUpload)) {
    const attRow = await db.queryOne<{
      id: string;
      uploader_user_id: string | null;
      ticket_id: string | null;
      original_name: string;
      mime_type: string;
      extension: string;
      size_bytes: number;
    }>(`SELECT * FROM support_attachments WHERE id = $1`, [attId]);
    if (
      attRow &&
      attRow.uploader_user_id === input.staff.userId &&
      (!attRow.ticket_id || attRow.ticket_id === row.id)
    ) {
      verifiedAttachments.push({
        id: attRow.id,
        originalName: attRow.original_name,
        mimeType: attRow.mime_type,
        extension: attRow.extension,
        sizeBytes: Number(attRow.size_bytes),
        isImage: attRow.mime_type.startsWith('image/'),
        url: `/api/v1/support/attachments/${attRow.id}`,
        downloadUrl: `/api/v1/support/attachments/${attRow.id}`,
      });
    }
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const isPublic = input.visibility === 'public';

  // Compute inactivity / CSAT scheduling strictly on PUBLIC agent actions (internal notes NEVER alter timers!)
  let inactivityStage = Number(row.inactivity_stage ?? 0);
  let inactivityNextRunAt = row.inactivity_next_run_at;
  let inactivityStoppedReason = row.inactivity_stopped_reason;
  let solvedAt = row.solved_at;
  let solvedReason = row.solved_reason;
  let closedAt = row.closed_at;
  let csatDueAt = row.csat_due_at;
  let csatCancelled = toBool(row.csat_cancelled) ? 1 : 0;

  if (isPublic) {
    if (nextStatus === 'pending') {
      inactivityStage = 0;
      inactivityNextRunAt = new Date(
        now.getTime() + settings.inactivity.reminder1AfterHours * 3600 * 1000,
      ).toISOString();
      inactivityStoppedReason = null;
    } else if (nextStatus === 'solved') {
      solvedAt = nowIso;
      solvedReason = 'agent_manual';
      inactivityStage = 0;
      inactivityNextRunAt = null;
      inactivityStoppedReason = 'solved_manually';
      if (settings.csat.enabled) {
        csatDueAt = new Date(now.getTime() + settings.csat.sendDelayHours * 3600 * 1000).toISOString();
        csatCancelled = 0;
      }
    } else if (nextStatus === 'closed') {
      closedAt = nowIso;
      inactivityStage = 0;
      inactivityNextRunAt = null;
      inactivityStoppedReason = 'closed_manually';
    } else {
      inactivityStage = 0;
      inactivityNextRunAt = null;
    }
  }

  const cleanAgentHandle = stripLeadingAt(input.staff.handle);
  const effectiveAgentName = resolveSupportAgentDisplayName(
    input.staff.displayName,
    cleanAgentHandle,
  );
  const rawTrimmedBody = input.body.trim().slice(0, 7900);
  const autoSignature = `Maple Support,\n${effectiveAgentName}`;
  const finalBody =
    isPublic && !rawTrimmedBody.endsWith(autoSignature)
      ? `${rawTrimmedBody}\n\n${autoSignature}`.slice(0, 8000)
      : rawTrimmedBody;

  await db.transaction(async (tx) => {
    const msgId = `msg_${crypto.randomUUID().replace(/-/g, '')}`;
    await tx.execute(
      `INSERT INTO support_ticket_messages (
        id, ticket_id, author_user_id, author_name, author_handle, author_type,
        visibility, body, formatting, attachments_json, is_automated, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, 'agent', $6, $7, 'plain', $8, 0, $9, $10)`,
      [
        msgId,
        row.id,
        input.staff.userId,
        effectiveAgentName,
        cleanAgentHandle,
        input.visibility,
        finalBody,
        JSON.stringify(verifiedAttachments),
        nowIso,
        nowIso,
      ],
    );

    for (const att of verifiedAttachments) {
      await tx.execute(`UPDATE support_attachments SET ticket_id = $1, message_id = $2 WHERE id = $3`, [
        row.id,
        msgId,
        att.id,
      ]);
    }

    if (input.cannedMessageId) {
      await tx.execute(
        `UPDATE support_canned_messages SET usage_count = usage_count + 1 WHERE id = $1`,
        [input.cannedMessageId],
      );
    }

    if (isPublic) {
      await tx.execute(
        `UPDATE support_tickets
         SET workflow_status = $1,
             status = $2,
             assigned_staff_id = COALESCE(assigned_staff_id, $3),
             assigned_agent_id = COALESCE(assigned_agent_id, $3),
             staff_reply_note = $4,
             first_response_at = COALESCE(first_response_at, $5),
             last_agent_reply_at = $5,
             last_public_activity_at = $5,
             solved_at = $6,
             solved_reason = $7,
             closed_at = $8,
             inactivity_stage = $9,
             inactivity_next_run_at = $10,
             inactivity_stopped_reason = $11,
             csat_due_at = $12,
             csat_cancelled = $13,
             updated_at = $5
         WHERE id = $14`,
        [
          nextStatus,
          mapWorkflowToLegacyStatus(nextStatus),
          input.staff.userId,
          finalBody.slice(0, 2000),
          nowIso,
          solvedAt,
          solvedReason,
          closedAt,
          inactivityStage,
          inactivityNextRunAt,
          inactivityStoppedReason,
          csatDueAt,
          csatCancelled,
          row.id,
        ],
      );
    } else {
      await tx.execute(`UPDATE support_tickets SET updated_at = $1 WHERE id = $2`, [nowIso, row.id]);
    }

    await appendTicketActivity(tx, {
      ticketId: row.id,
      actorUserId: input.staff.userId,
      actorName: effectiveAgentName,
      activityType: isPublic ? 'agent_public_reply' : 'internal_note_added',
      visibility: isPublic ? 'public' : 'internal',
      summary: isPublic
        ? `${effectiveAgentName} replied (${nextStatus})`
        : `${effectiveAgentName} added an internal note`,
      createdAtIso: nowIso,
    });
  });

  // CRITICAL SECURITY RULE: Internal notes NEVER trigger customer emails.
  if (isPublic) {
    const ticketCode = row.ticket_code ?? row.id;
    const tplKey: SupportTemplateKey =
      nextStatus === 'solved' ? 'ticket_solved' : 'agent_public_reply';
    const replyTeamName = await resolveSupportTeamLabel(db, input.staff.teamId, row.assigned_team_id);
    const agentFirstName = input.staff.displayName
      ? effectiveAgentName
      : extractFirstName(effectiveAgentName);
    await sendSupportTemplateEmail(db, config, {
      templateKey: tplKey,
      ticketId: ticketCode,
      toEmail: row.sender_email,
      recipientName: row.sender_name,
      variables: {
        ticket_id: ticketCode,
        ticket_subject: row.subject,
        customer_name: stripLeadingAt(row.sender_name),
        agent_name: effectiveAgentName,
        agent_first_name: agentFirstName,
        agent_icon_id: input.staff.avatarIconId ?? '',
        agent_icon_url: input.staff.avatarIconUrl ?? '',
        reply_time: formatEmailReplyTimestamp(nowIso),
        support_team: replyTeamName,
        last_comment: finalBody,
        reply_message: finalBody,
        ticket_url: `${config.appUrl}/support/requests/${toTicketUrlSlug(ticketCode)}`,
      },
      hook: mailerHooks?.onTemplateEmail,
    });
  }

  const detail = await getTicketDetailForViewer(db, row.id, {viewerType: 'agent', staff: input.staff});
  return {ok: true, ticket: detail};
}

export async function updateTicketMetaByAgent(
  db: MapleDatabase,
  config: ServerConfig,
  input: {
    idOrCode: string;
    staff: ResolvedSupportStaffContext;
    workflowStatus?: TicketWorkflowStatus;
    priority?: TicketPriority;
    assignedAgentId?: string | null;
    assignedTeamId?: string | null;
    tags?: string[];
    escalated?: boolean;
    escalationReason?: string | null;
  },
  mailerHooks?: SupportMailerDispatchHooks,
): Promise<
  | {ok: true; ticket: Awaited<ReturnType<typeof getTicketDetailForViewer>>}
  | {ok: false; status: number; error: string}
> {
  const row = await findTicketRowByIdOrCode(db, input.idOrCode);
  if (!row) return {ok: false, status: 404, error: 'Support ticket not found.'};
  if (!canStaffAccessTicket(input.staff, row)) {
    return {ok: false, status: 403, error: 'Ticket belongs to another support team.'};
  }

  const currentStatus = normalizeWorkflowStatus(row.workflow_status ?? row.status);
  const nextStatus = input.workflowStatus ?? currentStatus;
  if (input.workflowStatus && !isValidStatusTransition(currentStatus, nextStatus)) {
    return {
      ok: false,
      status: 400,
      error: `Invalid transition from ${currentStatus} to ${nextStatus}.`,
    };
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const settings = await getAllSupportSettings(db);
  const nextPriority = input.priority ?? normalizePriority(row.priority);
  const nextAgentId =
    input.assignedAgentId !== undefined ? input.assignedAgentId : row.assigned_agent_id;
  const nextTeamId =
    input.assignedTeamId !== undefined ? input.assignedTeamId : row.assigned_team_id;
  const nextTags =
    input.tags !== undefined
      ? Array.from(new Set(input.tags.map((t) => t.trim().toLowerCase()).filter(Boolean))).slice(0, 20)
      : parseJson<string[]>(row.tags_json, []);

  const nextEscalated = input.escalated !== undefined ? input.escalated : toBool(row.escalated);
  const nextEscalatedAt =
    input.escalated === true && !toBool(row.escalated)
      ? nowIso
      : input.escalated === false
        ? null
        : row.escalated_at;
  const nextEscalationReason =
    input.escalationReason !== undefined ? input.escalationReason : row.escalation_reason;

  let solvedAt = row.solved_at;
  let solvedReason = row.solved_reason;
  let closedAt = row.closed_at;
  let inactivityStage = Number(row.inactivity_stage ?? 0);
  let inactivityNextRunAt = row.inactivity_next_run_at;
  let inactivityStoppedReason = row.inactivity_stopped_reason;
  let csatDueAt = row.csat_due_at;
  let csatCancelled = toBool(row.csat_cancelled) ? 1 : 0;

  if (input.workflowStatus && input.workflowStatus !== currentStatus) {
    if (nextStatus === 'pending') {
      inactivityStage = 0;
      inactivityNextRunAt = new Date(
        now.getTime() + settings.inactivity.reminder1AfterHours * 3600 * 1000,
      ).toISOString();
      inactivityStoppedReason = null;
    } else if (nextStatus === 'solved') {
      solvedAt = nowIso;
      solvedReason = 'agent_manual';
      inactivityStage = 0;
      inactivityNextRunAt = null;
      inactivityStoppedReason = 'solved_manually';
      if (settings.csat.enabled) {
        csatDueAt = new Date(now.getTime() + settings.csat.sendDelayHours * 3600 * 1000).toISOString();
        csatCancelled = 0;
      }
    } else if (nextStatus === 'closed') {
      closedAt = nowIso;
      inactivityStage = 0;
      inactivityNextRunAt = null;
      inactivityStoppedReason = 'closed_manually';
    } else {
      inactivityStage = 0;
      inactivityNextRunAt = null;
    }
  }

  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE support_tickets
       SET workflow_status = $1,
           status = $2,
           priority = $3,
           assigned_agent_id = $4,
           assigned_staff_id = COALESCE($4, assigned_staff_id),
           assigned_team_id = $5,
           tags_json = $6,
           escalated = $7,
           escalated_at = $8,
           escalation_reason = $9,
           solved_at = $10,
           solved_reason = $11,
           closed_at = $12,
           inactivity_stage = $13,
           inactivity_next_run_at = $14,
           inactivity_stopped_reason = $15,
           csat_due_at = $16,
           csat_cancelled = $17,
           updated_at = $18
       WHERE id = $19`,
      [
        nextStatus,
        mapWorkflowToLegacyStatus(nextStatus),
        nextPriority,
        nextAgentId,
        nextTeamId,
        JSON.stringify(nextTags),
        nextEscalated ? 1 : 0,
        nextEscalatedAt,
        nextEscalationReason,
        solvedAt,
        solvedReason,
        closedAt,
        inactivityStage,
        inactivityNextRunAt,
        inactivityStoppedReason,
        csatDueAt,
        csatCancelled,
        nowIso,
        row.id,
      ],
    );

    const changes: string[] = [];
    if (nextStatus !== currentStatus) changes.push(`status -> ${nextStatus}`);
    if (nextPriority !== normalizePriority(row.priority)) changes.push(`priority -> ${nextPriority}`);
    if (nextAgentId !== row.assigned_agent_id) changes.push(nextAgentId ? 'reassigned agent' : 'unassigned agent');
    if (nextTeamId !== row.assigned_team_id) changes.push('updated team');
    if (nextEscalated !== toBool(row.escalated)) changes.push(nextEscalated ? 'escalated' : 'cleared escalation');

    if (changes.length > 0) {
      const cleanActorHandle = stripLeadingAt(input.staff.handle);
      await appendTicketActivity(tx, {
        ticketId: row.id,
        actorUserId: input.staff.userId,
        actorName: cleanActorHandle,
        activityType: 'ticket_updated',
        visibility: input.escalated !== undefined ? 'internal' : 'public',
        summary: `${cleanActorHandle}: ${changes.join(', ')}`,
        createdAtIso: nowIso,
      });
    }
  });

  const ticketCode = row.ticket_code ?? row.id;
  const effectiveTeamName = await resolveSupportTeamLabel(db, nextTeamId, input.staff.teamId);
  const cleanStaffHandle = stripLeadingAt(input.staff.handle);
  if (input.workflowStatus && input.workflowStatus !== currentStatus) {
    if (nextStatus === 'solved' || nextStatus === 'closed') {
      await sendSupportTemplateEmail(db, config, {
        templateKey: nextStatus === 'solved' ? 'ticket_solved' : 'ticket_closed',
        ticketId: ticketCode,
        toEmail: row.sender_email,
        recipientName: row.sender_name,
        variables: {
          ticket_id: ticketCode,
          ticket_subject: row.subject,
          customer_name: stripLeadingAt(row.sender_name),
          agent_name: cleanStaffHandle,
          agent_first_name: extractFirstName(cleanStaffHandle),
          support_team: effectiveTeamName,
          ticket_url: `${config.appUrl}/support/requests/${toTicketUrlSlug(ticketCode)}`,
        },
        hook: mailerHooks?.onTemplateEmail,
      });
    }
  }

  if (nextAgentId && nextAgentId !== row.assigned_agent_id) {
    const assignee = await db.queryOne<{handle: string; primary_email: string | null}>(
      `SELECT handle, primary_email FROM maple_users WHERE id = $1`,
      [nextAgentId],
    );
    if (assignee?.primary_email) {
      const cleanAssigneeHandle = stripLeadingAt(assignee.handle);
      await sendSupportTemplateEmail(db, config, {
        templateKey: 'ticket_assigned',
        ticketId: ticketCode,
        toEmail: assignee.primary_email,
        recipientName: cleanAssigneeHandle,
        variables: {
          ticket_id: ticketCode,
          ticket_subject: row.subject,
          customer_name: stripLeadingAt(row.sender_name),
          agent_name: cleanAssigneeHandle,
          agent_first_name: extractFirstName(cleanAssigneeHandle),
          support_team: effectiveTeamName,
          priority: nextPriority,
          ticket_url: `${config.appUrl}/support/agent`,
        },
        hook: mailerHooks?.onTemplateEmail,
      });
    }
  }

  const detail = await getTicketDetailForViewer(db, row.id, {viewerType: 'agent', staff: input.staff});
  return {ok: true, ticket: detail};
}

export async function linkOrMergeTickets(
  db: MapleDatabase,
  input: {
    sourceIdOrCode: string;
    targetIdOrCode: string;
    linkType: 'related' | 'duplicate' | 'merged';
    staff: ResolvedSupportStaffContext;
  },
): Promise<{ok: true} | {ok: false; status: number; error: string}> {
  const source = await findTicketRowByIdOrCode(db, input.sourceIdOrCode);
  const target = await findTicketRowByIdOrCode(db, input.targetIdOrCode);
  if (!source || !target) {
    return {ok: false, status: 404, error: 'Source or target ticket not found.'};
  }
  if (!canStaffAccessTicket(input.staff, source) || !canStaffAccessTicket(input.staff, target)) {
    return {ok: false, status: 403, error: 'Cannot link or merge tickets outside your team scope.'};
  }
  if (source.id === target.id) {
    return {ok: false, status: 400, error: 'Cannot link or merge a ticket with itself.'};
  }

  const nowIso = new Date().toISOString();
  await db.transaction(async (tx) => {
    await tx.execute(
      `INSERT INTO support_ticket_links (id, source_ticket_id, target_ticket_id, link_type, created_by_user_id, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        `lnk_${crypto.randomUUID().replace(/-/g, '')}`,
        source.id,
        target.id,
        input.linkType,
        input.staff.userId,
        nowIso,
      ],
    );

    if (input.linkType === 'merged') {
      await tx.execute(
        `UPDATE support_tickets
         SET workflow_status = 'closed',
             status = 'closed',
             merged_into_ticket_id = $1,
             closed_at = $2,
             inactivity_next_run_at = NULL,
             updated_at = $2
         WHERE id = $3`,
        [target.id, nowIso, source.id],
      );
      const sameOwner = Boolean(source.user_id && target.user_id && source.user_id === target.user_id);
      await appendTicketActivity(tx, {
        ticketId: source.id,
        actorUserId: input.staff.userId,
        actorName: stripLeadingAt(input.staff.handle),
        activityType: 'ticket_merged',
        visibility: sameOwner ? 'public' : 'internal',
        summary: `Merged into ${target.ticket_code ?? target.id}`,
        createdAtIso: nowIso,
      });
      await appendTicketActivity(tx, {
        ticketId: target.id,
        actorUserId: input.staff.userId,
        actorName: stripLeadingAt(input.staff.handle),
        activityType: 'ticket_merged_in',
        visibility: 'internal',
        summary: `Ticket ${source.ticket_code ?? source.id} merged into this ticket`,
        createdAtIso: nowIso,
      });
    } else {
      await appendTicketActivity(tx, {
        ticketId: source.id,
        actorUserId: input.staff.userId,
        actorName: stripLeadingAt(input.staff.handle),
        activityType: 'ticket_linked',
        visibility: 'internal',
        summary: `Linked ${input.linkType} ticket ${target.ticket_code ?? target.id}`,
        createdAtIso: nowIso,
      });
    }
  });

  return {ok: true};
}

// ============================================================================
// Customer Profiles, Agents, Teams & Analytics (Real DB Queries)
// ============================================================================

export async function getCustomerProfileForAgent(
  db: MapleDatabase,
  customerUserId: string,
  staff?: ResolvedSupportStaffContext,
) {
  const account = await getAccountViewByUserId(db, customerUserId);
  if (!account) return null;

  const verifiedMcUuid =
    account.linkedMinecraft?.ownershipVerifiedViaMicrosoft ? account.linkedMinecraft.minecraftUuid : null;

  const scope = staff ? buildStaffTicketScopeWhere(staff) : {blocked: false, whereSql: '', params: [] as SqlParam[]};
  const ticketParams: SqlParam[] = [customerUserId, ...scope.params];
  // Re-index safely for positional params ($1 = customerUserId)
  const safeTicketWhere =
    scope.whereSql && scope.params.length === 2
      ? `(assigned_agent_id = $2 OR assigned_team_id IS NULL OR assigned_team_id = $3)`
      : scope.whereSql && scope.params.length === 1
        ? `(assigned_agent_id = $2 OR assigned_team_id IS NULL)`
        : '';

  const [ticketsRaw, notes, tagRow, csatRows, purchases, uuidCosmetics, legacyCosmetics] = await Promise.all([
    scope.blocked
      ? Promise.resolve([] as TicketRow[])
      : db.queryAll<TicketRow>(
          safeTicketWhere
            ? `SELECT * FROM support_tickets WHERE user_id = $1 AND ${safeTicketWhere} ORDER BY created_at DESC LIMIT 50`
            : `SELECT * FROM support_tickets WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
          ticketParams,
        ),
    db.queryAll<{
      id: string;
      author_handle: string;
      note: string;
      created_at: string;
    }>(`SELECT id, author_handle, note, created_at FROM support_customer_notes WHERE customer_user_id = $1 ORDER BY created_at DESC`, [customerUserId]),
    db.queryOne<{tags_json: string}>(
      `SELECT tags_json FROM support_customer_tags WHERE customer_user_id = $1`,
      [customerUserId],
    ),
    db.queryAll<{
      id: string;
      ticket_id: string;
      ticket_code: string | null;
      rating: number;
      issue_resolved: string;
      feedback_text: string | null;
      created_at: string;
    }>(
      `SELECT f.id, f.ticket_id, t.ticket_code, f.rating, f.issue_resolved, f.feedback_text, f.created_at
       FROM support_csat_feedback f
       LEFT JOIN support_tickets t ON t.id = f.ticket_id
       WHERE f.user_id = $1
       ORDER BY f.created_at DESC`,
      [customerUserId],
    ),
    db.queryAll<{
      id: string;
      bundle_id: string | null;
      bundle_name: string;
      shards_amount: number;
      amount_cents: number;
      currency: string;
      provider: string;
      provider_tx_id: string | null;
      status: string;
      delivery_status: string;
      created_at: string;
    }>(
      verifiedMcUuid
        ? `SELECT id, bundle_id, bundle_name, shards_amount, amount_cents, currency, provider, provider_tx_id, status, delivery_status, created_at
           FROM payment_records
           WHERE minecraft_uuid = $1 OR user_id = $2 OR initiated_by_user_id = $2
           ORDER BY created_at DESC LIMIT 25`
        : `SELECT id, bundle_id, bundle_name, shards_amount, amount_cents, currency, provider, provider_tx_id, status, delivery_status, created_at
           FROM payment_records
           WHERE user_id = $1 OR initiated_by_user_id = $1
           ORDER BY created_at DESC LIMIT 25`,
      verifiedMcUuid ? [verifiedMcUuid, customerUserId] : [customerUserId],
    ),
    verifiedMcUuid
      ? db.queryAll<{
          id: string;
          cosmetic_id: string;
          cosmetic_name: string;
          source_payment_id: string | null;
          granted_at: string;
        }>(
          `SELECT id, cosmetic_id, cosmetic_name, source_payment_id, granted_at
           FROM minecraft_owned_cosmetics
           WHERE minecraft_uuid = $1
           ORDER BY granted_at DESC LIMIT 50`,
          [verifiedMcUuid],
        )
      : Promise.resolve([]),
    db.queryAll<{
      id: string;
      cosmetic_id: string;
      cosmetic_name: string;
      source_payment_id: string | null;
      granted_at: string;
    }>(
      `SELECT id, cosmetic_id, cosmetic_name, source_payment_id, granted_at
       FROM owned_cosmetics
       WHERE user_id = $1
       ORDER BY granted_at DESC LIMIT 50`,
      [customerUserId],
    ),
  ]);

  const seenCosmeticIds = new Set<string>();
  const cosmetics = [...uuidCosmetics, ...legacyCosmetics].filter((cos) => {
    if (seenCosmeticIds.has(cos.cosmetic_id)) return false;
    seenCosmeticIds.add(cos.cosmetic_id);
    return true;
  });

  const tickets = staff ? ticketsRaw.filter((t) => canStaffAccessTicket(staff, t)) : ticketsRaw;
  const visibleTicketIds = new Set(tickets.map((t) => t.id));
  const scopedCsatRows =
    staff && !hasSupportPermission(staff, 'tickets.view_all')
      ? csatRows.filter((c) => visibleTicketIds.has(c.ticket_id))
      : csatRows;

  const mappedTickets = tickets.map((t) => ({
    id: t.id,
    ticketCode: t.ticket_code ?? t.id,
    subject: t.subject,
    category: t.category,
    categoryName: t.category,
    categorySlug: t.category_slug ?? '',
    workflowStatus: normalizeWorkflowStatus(t.workflow_status ?? t.status),
    priority: normalizePriority(t.priority),
    createdAtIso: t.created_at,
    updatedAtIso: t.updated_at,
  }));

  return {
    userId: account.id,
    handle: account.handle,
    email: account.email,
    emailVerified: account.emailVerified,
    role: account.role,
    accountStatus: account.accountStatus,
    maplePlus: account.maplePlus,
    maplePlusPlanId: account.maplePlusPlanId,
    maplePlusExpiresAtIso: account.maplePlusExpiresAtIso,
    shardsBalance: account.shardsBalance,
    createdAtIso: account.createdAtIso,
    minecraftUsername: account.linkedMinecraft?.currentUsername ?? null,
    minecraftUuid: account.linkedMinecraft?.minecraftUuid ?? null,
    discordUsername: account.linkedDiscord?.username ?? null,
    discordUserId: account.linkedDiscord?.discordUserId ?? null,
    account,
    tags: parseJson<string[]>(tagRow?.tags_json, []),
    notes: notes.map((n) => ({
      id: n.id,
      authorHandle: n.author_handle,
      note: n.note,
      createdAtIso: n.created_at,
    })),
    tickets: mappedTickets,
    pastTickets: mappedTickets,
    csatHistory: scopedCsatRows.map((c) => ({
      id: c.id,
      ticketId: c.ticket_id,
      ticketCode: c.ticket_code ?? c.ticket_id,
      rating: Number(c.rating),
      issueResolved: c.issue_resolved,
      feedbackText: c.feedback_text,
      createdAtIso: c.created_at,
    })),
    purchases: purchases.map((p) => ({
      id: p.id,
      productId: p.bundle_id,
      bundleName: p.bundle_name,
      shardsAmount: Number(p.shards_amount ?? 0),
      amountCents: Number(p.amount_cents ?? 0),
      currency: p.currency,
      provider: p.provider,
      providerTxId: p.provider_tx_id,
      status: p.status,
      deliveryStatus: p.delivery_status,
      createdAtIso: p.created_at,
    })),
    ownedCosmetics: cosmetics.map((cos) => ({
      id: cos.id,
      itemId: cos.cosmetic_name || cos.cosmetic_id,
      source: cos.source_payment_id ? 'purchase' : 'grant',
      createdAtIso: cos.granted_at,
    })),
  };
}

export async function listAgentsWithStats(db: MapleDatabase) {
  const [users, memberRows, teams, roles, tickets, csatRows] = await Promise.all([
    db.queryAll<{
      id: string;
      handle: string;
      primary_email: string | null;
      role: string;
      created_at: string;
    }>(`SELECT id, handle, primary_email, role, created_at FROM maple_users`),
    db.queryAll<{
      user_id: string;
      role_slug: string;
      team_id: string | null;
      availability: string;
      max_concurrent_tickets: number;
      display_name?: string | null;
      signature_text: string | null;
      avatar_icon_id?: string | null;
      avatar_icon_url?: string | null;
      is_active: number | boolean;
    }>(`SELECT * FROM support_staff_members`),
    db.queryAll<{id: string; name: string}>(`SELECT id, name FROM support_teams`),
    db.queryAll<{slug: string; name: string}>(`SELECT slug, name FROM support_roles`),
    db.queryAll<{
      assigned_agent_id: string | null;
      workflow_status: string | null;
      status: string;
      created_at: string;
      solved_at: string | null;
      first_response_at: string | null;
    }>(`SELECT assigned_agent_id, workflow_status, status, created_at, solved_at, first_response_at FROM support_tickets WHERE assigned_agent_id IS NOT NULL`),
    db.queryAll<{agent_user_id: string | null; agent_rating: number}>(
      `SELECT agent_user_id, agent_rating FROM support_csat_feedback WHERE agent_user_id IS NOT NULL`,
    ),
  ]);

  const memberMap = new Map(memberRows.map((m) => [m.user_id, m]));
  const teamMap = new Map(teams.map((t) => [t.id, t.name]));
  const roleMap = new Map(roles.map((r) => [r.slug, r.name]));

  const staffUsers = users.filter((u) => {
    const member = memberMap.get(u.id);
    if (member && toBool(member.is_active)) return true;
    return u.role === 'admin' || u.role === 'staff' || u.role === 'moderator';
  });

  const results = [];
  for (const u of staffUsers) {
    const member = memberMap.get(u.id);
    const roleSlug =
      member?.role_slug ??
      (u.role === 'admin' ? 'owner' : u.role === 'staff' ? 'administrator' : 'support_agent');
    const assignedTickets = tickets.filter((t) => t.assigned_agent_id === u.id);
    const activeCount = assignedTickets.filter((t) => {
      const wf = normalizeWorkflowStatus(t.workflow_status ?? t.status);
      return wf === 'new' || wf === 'open' || wf === 'pending' || wf === 'on_hold';
    }).length;
    const resolvedTickets = assignedTickets.filter((t) => {
      const wf = normalizeWorkflowStatus(t.workflow_status ?? t.status);
      return wf === 'solved' || wf === 'closed';
    });

    let totalHandlingMs = 0;
    let handlingSamples = 0;
    for (const t of resolvedTickets) {
      if (t.solved_at) {
        const diff = Date.parse(t.solved_at) - Date.parse(t.created_at);
        if (diff >= 0) {
          totalHandlingMs += diff;
          handlingSamples++;
        }
      }
    }

    const agentCsat = csatRows.filter((c) => c.agent_user_id === u.id);
    const csatAverage =
      agentCsat.length > 0
        ? Number((agentCsat.reduce((sum, c) => sum + Number(c.agent_rating), 0) / agentCsat.length).toFixed(2))
        : null;

    const workload: 'Low' | 'Medium' | 'High' =
      activeCount >= 10 ? 'High' : activeCount >= 4 ? 'Medium' : 'Low';

    const openCount = assignedTickets.filter((t) => {
      const wf = normalizeWorkflowStatus(t.workflow_status ?? t.status);
      return wf === 'new' || wf === 'open';
    }).length;
    const pendingCount = assignedTickets.filter((t) => {
      const wf = normalizeWorkflowStatus(t.workflow_status ?? t.status);
      return wf === 'pending' || wf === 'on_hold';
    }).length;

    const account = await getAccountViewByUserId(db, u.id);
    const resolvedRoleName =
      roleMap.get(roleSlug) ?? DEFAULT_SUPPORT_ROLES.find((r) => r.slug === roleSlug)?.name ?? roleSlug;
    const avgHours = handlingSamples > 0 ? Number((totalHandlingMs / handlingSamples / 3_600_000).toFixed(1)) : 0;

    results.push({
      userId: u.id,
      handle: u.handle,
      email: u.primary_email,
      mapleRole: u.role,
      avatarUrl:
        account?.linkedMinecraft?.currentUsername
          ? `https://mc-heads.net/avatar/${encodeURIComponent(account.linkedMinecraft.currentUsername)}/64`
          : account?.linkedDiscord?.avatarUrl ?? null,
      minecraftUsername: account?.linkedMinecraft?.currentUsername ?? null,
      discordUsername: account?.linkedDiscord?.username ?? null,
      roleSlug,
      roleName: resolvedRoleName,
      supportRoleSlug: roleSlug,
      supportRoleName: resolvedRoleName,
      teamId: member?.team_id ?? null,
      teamName: member?.team_id ? teamMap.get(member.team_id) ?? null : null,
      availability:
        member?.availability === 'away' || member?.availability === 'offline'
          ? member.availability
          : 'online',
      isActive: member ? toBool(member.is_active) : true,
      activeTicketsCount: activeCount,
      openCount,
      pendingCount,
      resolvedTicketsCount: resolvedTickets.length,
      solvedCount: resolvedTickets.length,
      avgHandlingHours: avgHours,
      csatAverage,
      csatCount: agentCsat.length,
      workload,
      workloadLevel: workload,
      displayName: member?.display_name ?? null,
      signatureText: member?.signature_text ?? null,
      avatarIconId: member?.avatar_icon_id ?? null,
      avatarIconUrl: member?.avatar_icon_url ?? null,
    });
  }

  return results;
}

export async function setAgentAvatarIcon(
  db: MapleDatabase,
  staff: ResolvedSupportStaffContext,
  iconId: string | null,
): Promise<
  | {ok: true; avatarIconId: string | null; avatarIconUrl: string | null}
  | {ok: false; status: number; error: string}
> {
  let resolvedIconId: string | null = null;
  let resolvedIconUrl: string | null = null;

  if (iconId && iconId.trim()) {
    const iconRow = await db.queryOne<{
      id: string;
      content_base64: string | null;
      image_url: string | null;
      is_active: number | boolean;
    }>(
      `SELECT id, content_base64, image_url, is_active FROM support_agent_icons WHERE id = $1`,
      [iconId.trim()],
    );
    if (!iconRow) {
      return {ok: false, status: 404, error: 'Selected icon was not found.'};
    }
    if (!toBool(iconRow.is_active)) {
      return {ok: false, status: 400, error: 'Selected icon is currently disabled.'};
    }
    resolvedIconId = iconRow.id;
    resolvedIconUrl = iconRow.content_base64
      ? `/api/v1/support/icons/${iconRow.id}/image`
      : iconRow.image_url || '/apple-touch-icon.png';
  }

  const nowIso = new Date().toISOString();
  const existing = await db.queryOne<{user_id: string}>(
    `SELECT user_id FROM support_staff_members WHERE user_id = $1`,
    [staff.userId],
  );
  if (existing) {
    await db.execute(
      `UPDATE support_staff_members
       SET avatar_icon_id = $1, avatar_icon_url = $2, updated_at = $3
       WHERE user_id = $4`,
      [resolvedIconId, resolvedIconUrl, nowIso, staff.userId],
    );
  } else {
    await db.execute(
      `INSERT INTO support_staff_members (user_id, role_slug, team_id, availability, max_concurrent_tickets, signature_text, avatar_icon_id, avatar_icon_url, is_active, assigned_at, updated_at)
       VALUES ($1, $2, $3, $4, 25, $5, $6, $7, 1, $8, $9)`,
      [
        staff.userId,
        staff.roleSlug ?? 'support_agent',
        staff.teamId,
        staff.availability ?? 'online',
        staff.signatureText ?? null,
        resolvedIconId,
        resolvedIconUrl,
        nowIso,
        nowIso,
      ],
    );
  }

  await logAdminAction(db, staff, 'agent_profile_icon_updated', 'support_staff', staff.userId, {
    avatarIconId: resolvedIconId,
  });

  return {
    ok: true,
    avatarIconId: resolvedIconId,
    avatarIconUrl: resolvedIconUrl,
  };
}

export async function getSupportAnalytics(
  db: MapleDatabase,
  filters: {
    fromIso?: string;
    toIso?: string;
    agentId?: string;
    teamId?: string;
    categorySlug?: string;
  } = {},
  staff?: ResolvedSupportStaffContext,
) {
  const scope = staff ? buildStaffTicketScopeWhere(staff) : {blocked: false, whereSql: '', params: [] as SqlParam[]};
  const [ticketRowsRaw, csatRows, teams, users, emailLogs] = await Promise.all([
    scope.blocked
      ? Promise.resolve([] as TicketRow[])
      : db.queryAll<TicketRow>(
          scope.whereSql
            ? `SELECT * FROM support_tickets WHERE ${scope.whereSql} ORDER BY created_at DESC`
            : `SELECT * FROM support_tickets ORDER BY created_at DESC`,
          scope.params,
        ),
    db.queryAll<{
      ticket_id: string;
      agent_user_id: string | null;
      rating: number;
      issue_resolved: string;
      agent_rating: number;
      created_at: string;
    }>(`SELECT * FROM support_csat_feedback`),
    db.queryAll<{id: string; name: string}>(`SELECT id, name FROM support_teams`),
    db.queryAll<{id: string; handle: string}>(`SELECT id, handle FROM maple_users`),
    db.queryAll<{status: string}>(`SELECT status FROM support_email_logs`),
  ]);

  const fromMs = filters.fromIso ? Date.parse(filters.fromIso) : null;
  const toMs = filters.toIso ? Date.parse(filters.toIso) : null;

  const ticketRows = staff ? ticketRowsRaw.filter((t) => canStaffAccessTicket(staff, t)) : ticketRowsRaw;

  const filtered = ticketRows.filter((t) => {
    const createdMs = Date.parse(t.created_at);
    if (fromMs && Number.isFinite(fromMs) && createdMs < fromMs) return false;
    if (toMs && Number.isFinite(toMs) && createdMs > toMs) return false;
    if (filters.agentId && filters.agentId !== 'all' && t.assigned_agent_id !== filters.agentId) return false;
    if (filters.teamId && filters.teamId !== 'all' && t.assigned_team_id !== filters.teamId) return false;
    if (filters.categorySlug && filters.categorySlug !== 'all' && t.category_slug !== filters.categorySlug) return false;
    return true;
  });

  const ticketIds = new Set(filtered.map((t) => t.id));
  const filteredCsat = csatRows.filter((c) => ticketIds.has(c.ticket_id));

  const statusCounts: Record<TicketWorkflowStatus, number> = {
    new: 0,
    open: 0,
    pending: 0,
    on_hold: 0,
    solved: 0,
    closed: 0,
  };
  const priorityCounts: Record<TicketPriority, number> = {
    low: 0,
    normal: 0,
    high: 0,
    urgent: 0,
  };
  const categoryMap = new Map<string, {name: string; count: number}>();
  const teamCounts = new Map<string, number>();
  const agentCounts = new Map<string, {assigned: number; solved: number}>();
  const dailyMap = new Map<string, {date: string; created: number; solved: number}>();

  let firstRespSumMs = 0;
  let firstRespCount = 0;
  let resolutionSumMs = 0;
  let resolutionCount = 0;
  let escalatedCount = 0;
  let unassignedCount = 0;

  for (const t of filtered) {
    const wf = normalizeWorkflowStatus(t.workflow_status ?? t.status);
    const pr = normalizePriority(t.priority);
    statusCounts[wf]++;
    priorityCounts[pr]++;
    if (toBool(t.escalated)) escalatedCount++;
    if (!t.assigned_agent_id && wf !== 'closed') unassignedCount++;

    const catKey = t.category_slug || t.category;
    const curCat = categoryMap.get(catKey) ?? {name: t.category, count: 0};
    curCat.count++;
    categoryMap.set(catKey, curCat);

    if (t.assigned_team_id) {
      teamCounts.set(t.assigned_team_id, (teamCounts.get(t.assigned_team_id) ?? 0) + 1);
    }
    if (t.assigned_agent_id) {
      const a = agentCounts.get(t.assigned_agent_id) ?? {assigned: 0, solved: 0};
      a.assigned++;
      if (wf === 'solved' || wf === 'closed') a.solved++;
      agentCounts.set(t.assigned_agent_id, a);
    }

    if (t.first_response_at) {
      const diff = Date.parse(t.first_response_at) - Date.parse(t.created_at);
      if (diff >= 0) {
        firstRespSumMs += diff;
        firstRespCount++;
      }
    }
    if (t.solved_at) {
      const diff = Date.parse(t.solved_at) - Date.parse(t.created_at);
      if (diff >= 0) {
        resolutionSumMs += diff;
        resolutionCount++;
      }
    }

    const dayKey = t.created_at.slice(0, 10);
    const dEntry = dailyMap.get(dayKey) ?? {date: dayKey, created: 0, solved: 0};
    dEntry.created++;
    dailyMap.set(dayKey, dEntry);

    if (t.solved_at) {
      const sDay = t.solved_at.slice(0, 10);
      const sEntry = dailyMap.get(sDay) ?? {date: sDay, created: 0, solved: 0};
      sEntry.solved++;
      dailyMap.set(sDay, sEntry);
    }
  }

  const teamNameMap = new Map(teams.map((t) => [t.id, t.name]));
  const userHandleMap = new Map(users.map((u) => [u.id, u.handle]));

  const csatAvg =
    filteredCsat.length > 0
      ? Number((filteredCsat.reduce((s, c) => s + Number(c.rating), 0) / filteredCsat.length).toFixed(2))
      : null;

  const emailsSentCount = emailLogs.filter((e) => e.status === 'sent').length;
  const emailsFailedCount = emailLogs.filter((e) => e.status === 'failed').length;

  const closedOrSolvedCount = statusCounts.solved + statusCounts.closed;
  const csatResponseRatePercent =
    closedOrSolvedCount > 0
      ? Number(((filteredCsat.length / closedOrSolvedCount) * 100).toFixed(1))
      : null;
  const autoSolvedCount = filtered.filter(
    (t) => t.solved_reason === 'inactivity_auto' || t.solved_reason === 'inactivity_auto_solve',
  ).length;
  const reopenedCount = filtered.filter((t) => t.inactivity_stopped_reason === 'customer_reopened' || t.inactivity_stopped_reason === 'customer_replied').length;
  const dailyTrend = Array.from(dailyMap.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-30)
    .map((d) => ({
      ...d,
      count: d.created,
    }));
  const byAgentMapped = Array.from(agentCounts.entries()).map(([agentId, v]) => ({
    agentId,
    handle: userHandleMap.get(agentId) ?? agentId,
    assigned: v.assigned,
    solved: v.solved,
    count: v.assigned,
  }));

  return {
    totalTickets: filtered.length,
    newTicketsCount: statusCounts.new,
    openTicketsCount: statusCounts.open,
    pendingTicketsCount: statusCounts.pending,
    onHoldTicketsCount: statusCounts.on_hold,
    solvedTicketsCount: statusCounts.solved,
    closedTicketsCount: statusCounts.closed,
    escalatedCount,
    unassignedCount,
    avgFirstResponseHours:
      firstRespCount > 0 ? Number((firstRespSumMs / firstRespCount / 3_600_000).toFixed(1)) : null,
    avgResolutionHours:
      resolutionCount > 0 ? Number((resolutionSumMs / resolutionCount / 3_600_000).toFixed(1)) : null,
    csatAverage: csatAvg,
    csatResponseCount: filteredCsat.length,
    csatResponseRatePercent,
    reopenedCount,
    autoSolvedCount,
    totals: {
      totalTickets: filtered.length,
      openQueueCount: statusCounts.new + statusCounts.open + statusCounts.pending + statusCounts.on_hold,
      solvedCount: statusCounts.solved,
      closedCount: statusCounts.closed,
      unassignedCount,
      escalatedCount,
      avgFirstResponseHours:
        firstRespCount > 0 ? Number((firstRespSumMs / firstRespCount / 3_600_000).toFixed(1)) : null,
      avgResolutionHours:
        resolutionCount > 0 ? Number((resolutionSumMs / resolutionCount / 3_600_000).toFixed(1)) : null,
      csatAverage: csatAvg,
      csatResponses: filteredCsat.length,
      emailsSentCount,
      emailsFailedCount,
    },
    byStatus: Object.entries(statusCounts).map(([status, count]) => ({status, count})),
    byPriority: Object.entries(priorityCounts).map(([priority, count]) => ({priority, count})),
    byCategory: Array.from(categoryMap.entries()).map(([slug, v]) => ({
      slug,
      name: v.name,
      category: v.name,
      count: v.count,
    })),
    byTeam: Array.from(teamCounts.entries()).map(([teamId, count]) => ({
      teamId,
      teamName: teamNameMap.get(teamId) ?? teamId,
      count,
    })),
    byAgent: byAgentMapped,
    agentWorkload: byAgentMapped,
    volumeByDay: dailyTrend,
    dailyTrend,
  };
}

export async function logAdminAction(
  db: MapleDatabase,
  staff: ResolvedSupportStaffContext,
  action: string,
  targetType: string,
  targetId: string,
  details?: Record<string, unknown>,
  ipAddress?: string | null,
) {
  await recordSupportAuditLog(db, {
    actorUserId: staff.userId,
    actorHandle: staff.handle,
    action,
    targetType,
    targetId,
    details,
    ipAddress,
  });
}
