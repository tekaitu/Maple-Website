import crypto from 'node:crypto';
import path from 'node:path';
import type {MapleDatabase, SqlExecutor} from '../db/client.ts';
import type {ServerConfig} from '../config/env.ts';
import type {R2StorageClient} from './r2Storage.ts';
import {
  ALL_PARTNERSHIP_PERMISSIONS,
  canActivatePartnership,
  DEFAULT_MAPLE_FIRST_TERMS,
  DEFAULT_ORG_TYPES,
  getOrgSizeLabel,
  getPartnershipLevelLabel,
  interpolateProposalText,
  isSafeHttpUrl,
  isSectionVisibleForContext,
  PARTNERSHIP_LEVELS,
  PARTNERSHIP_ORG_SIZES,
  sanitizeSingleLine,
  sanitizeText,
  SEED_FORM_TEMPLATES,
  SEED_PROPOSAL_TEMPLATES,
  selectDefaultFormTemplateId,
  selectDefaultProposalTemplateId,
  validateDynamicFormSubmission,
  type ActivePartnershipStatus,
  type AgreementStatus,
  type DeliverableOwnerSide,
  type DeliverableStatus,
  type DocumentVisibility,
  type MapleFirstTermsConfig,
  type PartnershipFormField,
  type PartnershipInvitationStatus,
  type PartnershipLevel,
  type PartnershipOrgSize,
  type PartnershipOrgTypeSpec,
  type PartnershipPermission,
  type PartnershipProposalSection,
  type ProposalStatus,
  type SigningWorkflowMode,
} from '../../shared/partnerships.ts';

const VALID_SIZES = new Set<string>(PARTNERSHIP_ORG_SIZES.map((s) => s.id));
const VALID_LEVELS = new Set<string>(PARTNERSHIP_LEVELS.map((l) => l.id));
const VALID_PERMS = new Set<string>(ALL_PARTNERSHIP_PERMISSIONS);

const ALLOWED_UPLOAD_MIMES = new Set<string>([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

function nowIso(): string {
  return new Date().toISOString();
}

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(10).toString('hex')}`;
}

function makeReferenceCode(): string {
  const raw = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `MPL-PRT-${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

function makeAgreementRef(): string {
  const raw = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `MPL-AGR-${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

export function generateInvitationToken(): {
  plaintextToken: string;
  tokenHash: string;
  tokenHint: string;
} {
  const plaintextToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashInvitationToken(plaintextToken);
  const tokenHint = `${plaintextToken.slice(0, 4)}…${plaintextToken.slice(-4)}`;
  return {plaintextToken, tokenHash, tokenHint};
}

export function hashInvitationToken(token: string): string {
  return crypto.createHash('sha256').update(token.trim()).digest('hex');
}

export function hashIpAddress(ip: string | null | undefined, salt: string): string | null {
  if (!ip) return null;
  return crypto.createHmac('sha256', salt).update(ip).digest('hex').slice(0, 24);
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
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

function sanitizeFileName(raw: string): string {
  const base = path.basename(raw.replace(/\\/g, '/'));
  const clean = base.replace(/[^a-zA-Z0-9._ -]/g, '_').replace(/\s+/g, '_').trim();
  return (clean || 'document.bin').slice(0, 140);
}

function parseSize(raw: unknown): PartnershipOrgSize | null {
  return typeof raw === 'string' && VALID_SIZES.has(raw) ? (raw as PartnershipOrgSize) : null;
}

function parseLevel(raw: unknown): PartnershipLevel | null {
  return typeof raw === 'string' && VALID_LEVELS.has(raw) ? (raw as PartnershipLevel) : null;
}

export async function ensurePartnershipsSeeded(db: MapleDatabase): Promise<void> {
  const now = nowIso();
  for (const ot of DEFAULT_ORG_TYPES) {
    await db.execute(
      `INSERT INTO maple_partnership_org_types
       (id, slug, name, description, is_enabled, is_system, sort_order, default_form_template_id, default_proposal_template_id, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (slug) DO NOTHING`,
      [
        ot.id,
        ot.slug,
        ot.name,
        ot.description,
        ot.isEnabled ? 1 : 0,
        ot.isSystem ? 1 : 0,
        ot.sortOrder,
        selectDefaultFormTemplateId(ot.slug),
        selectDefaultProposalTemplateId(ot.slug),
        now,
        now,
      ],
    );
  }

  for (const tpl of SEED_FORM_TEMPLATES) {
    await db.execute(
      `INSERT INTO maple_partnership_form_templates
       (id, name, description, org_types_json, org_sizes_json, fields_json, is_active, is_system, created_by_user_id, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, 1, 1, NULL, $7, $8)
       ON CONFLICT (id) DO NOTHING`,
      [
        tpl.id,
        tpl.name,
        tpl.description,
        JSON.stringify(tpl.orgTypes),
        JSON.stringify(tpl.orgSizes),
        JSON.stringify(tpl.fields),
        now,
        now,
      ],
    );
  }

  for (const tpl of SEED_PROPOSAL_TEMPLATES) {
    await db.execute(
      `INSERT INTO maple_partnership_proposal_templates
       (id, name, description, org_types_json, org_sizes_json, sections_json, is_active, is_system, created_by_user_id, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, 1, 1, NULL, $7, $8)
       ON CONFLICT (id) DO NOTHING`,
      [
        tpl.id,
        tpl.name,
        tpl.description,
        JSON.stringify(tpl.orgTypes),
        JSON.stringify(tpl.orgSizes),
        JSON.stringify(tpl.sections),
        now,
        now,
      ],
    );
  }

  await db.execute(
    `INSERT INTO maple_partnership_settings
     (id, default_expiry_days, exclusivity_default, brand_auth_required, default_signing_mode, portal_headline, portal_intro, brand_policy_text, updated_by_handle, updated_at)
     VALUES ('default', 14, 0, 1, 'formal_acceptance', $1, $2, $3, 'system', $4)
     ON CONFLICT (id) DO NOTHING`,
    [
      'An invitation to explore a partnership with Maple.',
      'Building Better Experiences, Together.',
      DEFAULT_MAPLE_FIRST_TERMS.customRestrictions,
      now,
    ],
  );
}

// ── Audit Logging (never stores plaintext invitation tokens) ────────────────
export async function recordPartnershipAudit(
  db: SqlExecutor,
  entry: {
    organizationId?: string | null;
    invitationId?: string | null;
    actorSide: 'maple' | 'partner' | 'system';
    actorUserId?: string | null;
    actorName: string;
    action: string;
    targetType: string;
    targetId?: string | null;
    summary: string;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  const safeMeta = {...(entry.metadata ?? {})};
  delete safeMeta.plaintextToken;
  delete safeMeta.token;
  delete safeMeta.tokenHash;

  await db.execute(
    `INSERT INTO maple_partnership_audit_logs
     (id, organization_id, invitation_id, actor_side, actor_user_id, actor_name, action, target_type, target_id, summary, metadata_json, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
    [
      makeId('mp_aud'),
      entry.organizationId ?? null,
      entry.invitationId ?? null,
      entry.actorSide,
      entry.actorUserId ?? null,
      sanitizeSingleLine(entry.actorName, 120) || 'System',
      sanitizeSingleLine(entry.action, 80),
      sanitizeSingleLine(entry.targetType, 60),
      entry.targetId ?? null,
      sanitizeSingleLine(entry.summary, 400),
      JSON.stringify(safeMeta),
      nowIso(),
    ],
  );
}

// ── Notifications ───────────────────────────────────────────────────────────
export async function createPartnershipNotification(
  db: SqlExecutor,
  entry: {
    organizationId?: string | null;
    recipientSide: 'maple' | 'partner';
    recipientUserId?: string | null;
    title: string;
    body: string;
    linkPath?: string | null;
  },
): Promise<void> {
  await db.execute(
    `INSERT INTO maple_partnership_notifications
     (id, organization_id, recipient_side, recipient_user_id, title, body, link_path, is_read, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 0, $8)`,
    [
      makeId('mp_ntf'),
      entry.organizationId ?? null,
      entry.recipientSide,
      entry.recipientUserId ?? null,
      sanitizeSingleLine(entry.title, 140),
      sanitizeText(entry.body, 500),
      entry.linkPath ?? null,
      nowIso(),
    ],
  );
}

// ── Granular RBAC Permissions ───────────────────────────────────────────────
export interface ResolvedPartnershipAccess {
  userId: string;
  handle: string;
  isOwner: boolean;
  permissions: Set<PartnershipPermission>;
}

export async function resolvePartnershipStaffAccess(
  db: MapleDatabase,
  config: ServerConfig,
  account: {id: string; handle: string; email?: string | null; role: string},
): Promise<ResolvedPartnershipAccess> {
  const emailLower = (account.email ?? '').trim().toLowerCase();
  const rootEmails = new Set((config.staff?.emails ?? []).map((e) => e.trim().toLowerCase()));
  const isRootOwner = emailLower !== '' && rootEmails.has(emailLower);

  const row = await db.queryOne<{
    permissions_json: string;
    is_owner: number | boolean;
  }>(
    `SELECT permissions_json, is_owner FROM maple_partnership_staff_permissions WHERE user_id = $1`,
    [account.id],
  );

  if (row) {
    const isOwner = isRootOwner || toBool(row.is_owner);
    const parsed = safeJsonParse<string[]>(row.permissions_json, []);
    const perms = new Set<PartnershipPermission>(
      isOwner
        ? ALL_PARTNERSHIP_PERMISSIONS
        : parsed.filter((p): p is PartnershipPermission => VALID_PERMS.has(p)),
    );
    return {userId: account.id, handle: account.handle, isOwner, permissions: perms};
  }

  // Root emails configured via STAFF_EMAILS are owners automatically.
  if (isRootOwner) {
    return {
      userId: account.id,
      handle: account.handle,
      isOwner: true,
      permissions: new Set(ALL_PARTNERSHIP_PERMISSIONS),
    };
  }

  // First-run bootstrap: if NO explicit partnership permission records exist at all,
  // allow the first authenticated 'admin' role to operate as owner and persist their row
  // so subsequent admins must be granted explicit permissions.
  if (account.role === 'admin') {
    const countRow = await db.queryOne<{cnt: number | string}>(
      `SELECT COUNT(*) AS cnt FROM maple_partnership_staff_permissions`,
    );
    if (Number(countRow?.cnt ?? 0) === 0) {
      await db.execute(
        `INSERT INTO maple_partnership_staff_permissions (user_id, handle, permissions_json, is_owner, granted_by_user_id, updated_at)
         VALUES ($1, $2, $3, 1, $1, $4)
         ON CONFLICT (user_id) DO NOTHING`,
        [account.id, account.handle, JSON.stringify(ALL_PARTNERSHIP_PERMISSIONS), nowIso()],
      );
      return {
        userId: account.id,
        handle: account.handle,
        isOwner: true,
        permissions: new Set(ALL_PARTNERSHIP_PERMISSIONS),
      };
    }
  }

  // Every other admin/staff/moderator receives NO implicit unrestricted access.
  return {
    userId: account.id,
    handle: account.handle,
    isOwner: false,
    permissions: new Set<PartnershipPermission>(),
  };
}

export async function listStaffPermissions(db: MapleDatabase) {
  const rows = await db.queryAll<{
    user_id: string;
    handle: string;
    permissions_json: string;
    is_owner: number | boolean;
    granted_by_user_id: string | null;
    updated_at: string;
  }>(`SELECT * FROM maple_partnership_staff_permissions ORDER BY is_owner DESC, handle ASC`);

  return rows.map((r) => ({
    userId: r.user_id,
    handle: r.handle,
    isOwner: toBool(r.is_owner),
    permissions: safeJsonParse<string[]>(r.permissions_json, []).filter((p): p is PartnershipPermission =>
      VALID_PERMS.has(p),
    ),
    grantedByUserId: r.granted_by_user_id,
    updatedAtIso: r.updated_at,
  }));
}

export async function setStaffPermissions(
  db: MapleDatabase,
  params: {
    targetUserId: string;
    permissions: string[];
    isOwner?: boolean;
    actorUserId: string;
    actorHandle: string;
  },
) {
  const targetUser = await db.queryOne<{id: string; handle: string; role: string}>(
    `SELECT id, handle, role FROM maple_users WHERE id = $1`,
    [params.targetUserId],
  );
  if (!targetUser) return {ok: false as const, status: 404, error: 'Target user account not found.'};

  const cleanPerms = Array.from(
    new Set(params.permissions.filter((p): p is PartnershipPermission => VALID_PERMS.has(p))),
  );
  const now = nowIso();
  const isOwner = Boolean(params.isOwner);
  await db.execute(
    `INSERT INTO maple_partnership_staff_permissions (user_id, handle, permissions_json, is_owner, granted_by_user_id, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (user_id) DO UPDATE SET
       handle = excluded.handle,
       permissions_json = excluded.permissions_json,
       is_owner = excluded.is_owner,
       granted_by_user_id = excluded.granted_by_user_id,
       updated_at = excluded.updated_at`,
    [
      targetUser.id,
      targetUser.handle,
      JSON.stringify(isOwner ? ALL_PARTNERSHIP_PERMISSIONS : cleanPerms),
      isOwner ? 1 : 0,
      params.actorUserId,
      now,
    ],
  );

  await recordPartnershipAudit(db, {
    actorSide: 'maple',
    actorUserId: params.actorUserId,
    actorName: params.actorHandle,
    action: 'staff_permissions_updated',
    targetType: 'staff_permission',
    targetId: targetUser.id,
    summary: `Updated Partnerships permissions for ${targetUser.handle} (${isOwner ? 'Owner' : `${cleanPerms.length} permissions`}).`,
    metadata: {isOwner, permissionCount: cleanPerms.length},
  });

  return {ok: true as const, userId: targetUser.id, handle: targetUser.handle, isOwner, permissions: isOwner ? [...ALL_PARTNERSHIP_PERMISSIONS] : cleanPerms};
}

// ── Settings ────────────────────────────────────────────────────────────────
export async function getPartnershipSettings(db: MapleDatabase) {
  await ensurePartnershipsSeeded(db);
  const row = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM maple_partnership_settings WHERE id = 'default'`,
  );
  return {
    defaultExpiryDays: Number(row?.default_expiry_days ?? 14),
    exclusivityDefault: toBool(row?.exclusivity_default),
    brandAuthRequired: row ? toBool(row?.brand_auth_required) : true,
    defaultSigningMode: (row?.default_signing_mode === 'document_execution'
      ? 'document_execution'
      : 'formal_acceptance') as SigningWorkflowMode,
    portalHeadline: String(row?.portal_headline ?? 'An invitation to explore a partnership with Maple.'),
    portalIntro: String(row?.portal_intro ?? 'Building Better Experiences, Together.'),
    brandPolicyText: String(row?.brand_policy_text ?? DEFAULT_MAPLE_FIRST_TERMS.customRestrictions),
    updatedByHandle: (row?.updated_by_handle as string | null) ?? null,
    updatedAtIso: String(row?.updated_at ?? nowIso()),
  };
}

export async function updatePartnershipSettings(
  db: MapleDatabase,
  input: Record<string, unknown>,
  actor: {id: string; handle: string},
) {
  const current = await getPartnershipSettings(db);
  const defaultExpiryDays = Math.min(
    180,
    Math.max(1, Number.isFinite(Number(input.defaultExpiryDays)) ? Math.floor(Number(input.defaultExpiryDays)) : current.defaultExpiryDays),
  );
  const exclusivityDefault =
    typeof input.exclusivityDefault === 'boolean' ? input.exclusivityDefault : current.exclusivityDefault;
  const brandAuthRequired =
    typeof input.brandAuthRequired === 'boolean' ? input.brandAuthRequired : current.brandAuthRequired;
  const defaultSigningMode: SigningWorkflowMode =
    input.defaultSigningMode === 'document_execution' || input.defaultSigningMode === 'formal_acceptance'
      ? input.defaultSigningMode
      : current.defaultSigningMode;
  const portalHeadline = sanitizeSingleLine(input.portalHeadline, 180) || current.portalHeadline;
  const portalIntro = sanitizeText(input.portalIntro, 600) || current.portalIntro;
  const brandPolicyText = sanitizeText(input.brandPolicyText, 1200) || current.brandPolicyText;
  const now = nowIso();

  await db.execute(
    `UPDATE maple_partnership_settings SET
       default_expiry_days = $1,
       exclusivity_default = $2,
       brand_auth_required = $3,
       default_signing_mode = $4,
       portal_headline = $5,
       portal_intro = $6,
       brand_policy_text = $7,
       updated_by_handle = $8,
       updated_at = $9
     WHERE id = 'default'`,
    [
      defaultExpiryDays,
      exclusivityDefault ? 1 : 0,
      brandAuthRequired ? 1 : 0,
      defaultSigningMode,
      portalHeadline,
      portalIntro,
      brandPolicyText,
      actor.handle,
      now,
    ],
  );

  await recordPartnershipAudit(db, {
    actorSide: 'maple',
    actorUserId: actor.id,
    actorName: actor.handle,
    action: 'settings_updated',
    targetType: 'settings',
    targetId: 'default',
    summary: 'Updated global Maple Partnerships settings and default policies.',
  });

  return getPartnershipSettings(db);
}

// ── Organization Types ──────────────────────────────────────────────────────
function mapOrgTypeRow(r: Record<string, unknown>): PartnershipOrgTypeSpec {
  return {
    id: String(r.id),
    slug: String(r.slug),
    name: String(r.name),
    description: String(r.description ?? ''),
    isEnabled: toBool(r.is_enabled),
    isSystem: toBool(r.is_system),
    sortOrder: Number(r.sort_order ?? 100),
    defaultFormTemplateId: (r.default_form_template_id as string | null) ?? null,
    defaultProposalTemplateId: (r.default_proposal_template_id as string | null) ?? null,
  };
}

export async function listOrgTypes(db: MapleDatabase, includeDisabled = true): Promise<PartnershipOrgTypeSpec[]> {
  const rows = await db.queryAll<Record<string, unknown>>(
    includeDisabled
      ? `SELECT * FROM maple_partnership_org_types ORDER BY sort_order ASC, name ASC`
      : `SELECT * FROM maple_partnership_org_types WHERE is_enabled = 1 ORDER BY sort_order ASC, name ASC`,
  );
  return rows.map(mapOrgTypeRow);
}

export async function upsertOrgType(
  db: MapleDatabase,
  input: {
    id?: string;
    slug?: string;
    name: string;
    description?: string;
    isEnabled?: boolean;
    sortOrder?: number;
    defaultFormTemplateId?: string | null;
    defaultProposalTemplateId?: string | null;
  },
  actor: {id: string; handle: string},
) {
  const name = sanitizeSingleLine(input.name, 80);
  if (!name) return {ok: false as const, status: 400, error: 'Category name is required.'};
  const now = nowIso();

  if (input.id) {
    const existing = await db.queryOne<Record<string, unknown>>(
      `SELECT * FROM maple_partnership_org_types WHERE id = $1`,
      [input.id],
    );
    if (!existing) return {ok: false as const, status: 404, error: 'Organization category not found.'};
    await db.execute(
      `UPDATE maple_partnership_org_types SET
         name = $1,
         description = $2,
         is_enabled = $3,
         sort_order = $4,
         default_form_template_id = $5,
         default_proposal_template_id = $6,
         updated_at = $7
       WHERE id = $8`,
      [
        name,
        sanitizeSingleLine(input.description ?? existing.description, 240),
        typeof input.isEnabled === 'boolean' ? (input.isEnabled ? 1 : 0) : existing.is_enabled ? 1 : 0,
        Number.isFinite(input.sortOrder) ? Number(input.sortOrder) : Number(existing.sort_order ?? 100),
        input.defaultFormTemplateId !== undefined
          ? input.defaultFormTemplateId
          : (existing.default_form_template_id as string | null),
        input.defaultProposalTemplateId !== undefined
          ? input.defaultProposalTemplateId
          : (existing.default_proposal_template_id as string | null),
        now,
        input.id,
      ],
    );
    await recordPartnershipAudit(db, {
      actorSide: 'maple',
      actorUserId: actor.id,
      actorName: actor.handle,
      action: 'org_type_updated',
      targetType: 'org_type',
      targetId: input.id,
      summary: `Updated organization category "${name}".`,
    });
    const updated = await db.queryOne<Record<string, unknown>>(
      `SELECT * FROM maple_partnership_org_types WHERE id = $1`,
      [input.id],
    );
    return {ok: true as const, orgType: mapOrgTypeRow(updated!)};
  }

  const slug = sanitizeSingleLine(input.slug || name, 60)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!slug) return {ok: false as const, status: 400, error: 'Valid slug is required.'};

  const id = makeId('org_type');
  await db.execute(
    `INSERT INTO maple_partnership_org_types
     (id, slug, name, description, is_enabled, is_system, sort_order, default_form_template_id, default_proposal_template_id, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, 0, $6, $7, $8, $9, $10)`,
    [
      id,
      slug,
      name,
      sanitizeSingleLine(input.description ?? '', 240),
      input.isEnabled === false ? 0 : 1,
      Number.isFinite(input.sortOrder) ? Number(input.sortOrder) : 200,
      input.defaultFormTemplateId ?? null,
      input.defaultProposalTemplateId ?? null,
      now,
      now,
    ],
  );
  await recordPartnershipAudit(db, {
    actorSide: 'maple',
    actorUserId: actor.id,
    actorName: actor.handle,
    action: 'org_type_created',
    targetType: 'org_type',
    targetId: id,
    summary: `Created organization category "${name}".`,
  });
  const created = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM maple_partnership_org_types WHERE id = $1`,
    [id],
  );
  return {ok: true as const, orgType: mapOrgTypeRow(created!)};
}

// ── Dynamic Form Templates ──────────────────────────────────────────────────
function mapFormTemplateRow(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    name: String(r.name),
    description: String(r.description ?? ''),
    orgTypes: safeJsonParse<string[]>(r.org_types_json, []),
    orgSizes: safeJsonParse<PartnershipOrgSize[]>(r.org_sizes_json, []),
    fields: safeJsonParse<PartnershipFormField[]>(r.fields_json, []),
    isActive: toBool(r.is_active),
    isSystem: toBool(r.is_system),
    createdAtIso: String(r.created_at),
    updatedAtIso: String(r.updated_at),
  };
}

export async function listFormTemplates(db: MapleDatabase) {
  const rows = await db.queryAll<Record<string, unknown>>(
    `SELECT * FROM maple_partnership_form_templates ORDER BY is_system DESC, name ASC`,
  );
  return rows.map(mapFormTemplateRow);
}

export async function upsertFormTemplate(
  db: MapleDatabase,
  input: {
    id?: string;
    name: string;
    description?: string;
    orgTypes?: string[];
    orgSizes?: PartnershipOrgSize[];
    fields: PartnershipFormField[];
    isActive?: boolean;
  },
  actor: {id: string; handle: string},
) {
  const name = sanitizeSingleLine(input.name, 120);
  if (!name) return {ok: false as const, status: 400, error: 'Template name is required.'};
  if (!Array.isArray(input.fields) || input.fields.length === 0) {
    return {ok: false as const, status: 400, error: 'At least one form field is required.'};
  }
  const cleanFields: PartnershipFormField[] = input.fields.slice(0, 60).map((f, idx) => ({
    id: sanitizeSingleLine(f.id || makeId('fld'), 64),
    key:
      sanitizeSingleLine(f.key || f.label, 64)
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, '_')
        .replace(/^_+|_+$/g, '') || `field_${idx + 1}`,
    label: sanitizeSingleLine(f.label, 180) || `Question ${idx + 1}`,
    type: f.type,
    required: Boolean(f.required),
    placeholder: f.placeholder ? sanitizeSingleLine(f.placeholder, 160) : undefined,
    helpText: f.helpText ? sanitizeSingleLine(f.helpText, 240) : undefined,
    options: Array.isArray(f.options)
      ? f.options.map((o) => sanitizeSingleLine(o, 120)).filter(Boolean).slice(0, 30)
      : undefined,
    condition: f.condition,
    sortOrder: Number.isFinite(f.sortOrder) ? Number(f.sortOrder) : (idx + 1) * 10,
  }));

  const orgTypes = Array.isArray(input.orgTypes) ? input.orgTypes.map((s) => sanitizeSingleLine(s, 60)).filter(Boolean) : [];
  const orgSizes = Array.isArray(input.orgSizes) ? input.orgSizes.filter((s): s is PartnershipOrgSize => VALID_SIZES.has(s)) : [];
  const now = nowIso();

  if (input.id) {
    const existing = await db.queryOne<{id: string}>(
      `SELECT id FROM maple_partnership_form_templates WHERE id = $1`,
      [input.id],
    );
    if (!existing) return {ok: false as const, status: 404, error: 'Form template not found.'};
    await db.execute(
      `UPDATE maple_partnership_form_templates SET
         name = $1, description = $2, org_types_json = $3, org_sizes_json = $4,
         fields_json = $5, is_active = $6, updated_at = $7
       WHERE id = $8`,
      [
        name,
        sanitizeSingleLine(input.description ?? '', 300),
        JSON.stringify(orgTypes),
        JSON.stringify(orgSizes),
        JSON.stringify(cleanFields),
        input.isActive === false ? 0 : 1,
        now,
        input.id,
      ],
    );
    await recordPartnershipAudit(db, {
      actorSide: 'maple',
      actorUserId: actor.id,
      actorName: actor.handle,
      action: 'form_template_updated',
      targetType: 'form_template',
      targetId: input.id,
      summary: `Updated form template "${name}".`,
    });
    const row = await db.queryOne<Record<string, unknown>>(
      `SELECT * FROM maple_partnership_form_templates WHERE id = $1`,
      [input.id],
    );
    return {ok: true as const, template: mapFormTemplateRow(row!)};
  }

  const id = makeId('tpl_form');
  await db.execute(
    `INSERT INTO maple_partnership_form_templates
     (id, name, description, org_types_json, org_sizes_json, fields_json, is_active, is_system, created_by_user_id, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, 1, 0, $7, $8, $9)`,
    [
      id,
      name,
      sanitizeSingleLine(input.description ?? '', 300),
      JSON.stringify(orgTypes),
      JSON.stringify(orgSizes),
      JSON.stringify(cleanFields),
      actor.id,
      now,
      now,
    ],
  );
  await recordPartnershipAudit(db, {
    actorSide: 'maple',
    actorUserId: actor.id,
    actorName: actor.handle,
    action: 'form_template_created',
    targetType: 'form_template',
    targetId: id,
    summary: `Created form template "${name}".`,
  });
  const row = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM maple_partnership_form_templates WHERE id = $1`,
    [id],
  );
  return {ok: true as const, template: mapFormTemplateRow(row!)};
}

// ── Proposal Templates ──────────────────────────────────────────────────────
function mapProposalTemplateRow(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    name: String(r.name),
    description: String(r.description ?? ''),
    orgTypes: safeJsonParse<string[]>(r.org_types_json, []),
    orgSizes: safeJsonParse<PartnershipOrgSize[]>(r.org_sizes_json, []),
    sections: safeJsonParse<PartnershipProposalSection[]>(r.sections_json, []),
    isActive: toBool(r.is_active),
    isSystem: toBool(r.is_system),
    createdAtIso: String(r.created_at),
    updatedAtIso: String(r.updated_at),
  };
}

export async function listProposalTemplates(db: MapleDatabase) {
  const rows = await db.queryAll<Record<string, unknown>>(
    `SELECT * FROM maple_partnership_proposal_templates ORDER BY is_system DESC, name ASC`,
  );
  return rows.map(mapProposalTemplateRow);
}

export async function upsertProposalTemplate(
  db: MapleDatabase,
  input: {
    id?: string;
    name: string;
    description?: string;
    orgTypes?: string[];
    orgSizes?: PartnershipOrgSize[];
    sections: PartnershipProposalSection[];
    isActive?: boolean;
  },
  actor: {id: string; handle: string},
) {
  const name = sanitizeSingleLine(input.name, 140);
  if (!name) return {ok: false as const, status: 400, error: 'Proposal template name is required.'};
  if (!Array.isArray(input.sections) || input.sections.length === 0) {
    return {ok: false as const, status: 400, error: 'At least one section is required.'};
  }
  const cleanSections = normalizeProposalSections(input.sections);
  const orgTypes = Array.isArray(input.orgTypes) ? input.orgTypes.map((s) => sanitizeSingleLine(s, 60)).filter(Boolean) : [];
  const orgSizes = Array.isArray(input.orgSizes) ? input.orgSizes.filter((s): s is PartnershipOrgSize => VALID_SIZES.has(s)) : [];
  const now = nowIso();

  if (input.id) {
    const existing = await db.queryOne<{id: string}>(
      `SELECT id FROM maple_partnership_proposal_templates WHERE id = $1`,
      [input.id],
    );
    if (!existing) return {ok: false as const, status: 404, error: 'Proposal template not found.'};
    await db.execute(
      `UPDATE maple_partnership_proposal_templates SET
         name = $1, description = $2, org_types_json = $3, org_sizes_json = $4,
         sections_json = $5, is_active = $6, updated_at = $7
       WHERE id = $8`,
      [
        name,
        sanitizeSingleLine(input.description ?? '', 300),
        JSON.stringify(orgTypes),
        JSON.stringify(orgSizes),
        JSON.stringify(cleanSections),
        input.isActive === false ? 0 : 1,
        now,
        input.id,
      ],
    );
    const row = await db.queryOne<Record<string, unknown>>(
      `SELECT * FROM maple_partnership_proposal_templates WHERE id = $1`,
      [input.id],
    );
    return {ok: true as const, template: mapProposalTemplateRow(row!)};
  }

  const id = makeId('tpl_prop');
  await db.execute(
    `INSERT INTO maple_partnership_proposal_templates
     (id, name, description, org_types_json, org_sizes_json, sections_json, is_active, is_system, created_by_user_id, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, 1, 0, $7, $8, $9)`,
    [
      id,
      name,
      sanitizeSingleLine(input.description ?? '', 300),
      JSON.stringify(orgTypes),
      JSON.stringify(orgSizes),
      JSON.stringify(cleanSections),
      actor.id,
      now,
      now,
    ],
  );
  const row = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM maple_partnership_proposal_templates WHERE id = $1`,
    [id],
  );
  return {ok: true as const, template: mapProposalTemplateRow(row!)};
}

function normalizeProposalSections(sections: PartnershipProposalSection[]): PartnershipProposalSection[] {
  return sections.slice(0, 40).map((s, idx) => ({
    id: sanitizeSingleLine(s.id || makeId('sec'), 64),
    key:
      sanitizeSingleLine(s.key || s.title, 64)
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, '_')
        .replace(/^_+|_+$/g, '') || `section_${idx + 1}`,
    title: sanitizeSingleLine(s.title, 160) || `Section ${idx + 1}`,
    category: s.category || 'custom',
    body: sanitizeText(s.body, 8000),
    enabled: s.enabled !== false,
    sortOrder: Number.isFinite(s.sortOrder) ? Number(s.sortOrder) : (idx + 1) * 10,
    orgTypes: Array.isArray(s.orgTypes) ? s.orgTypes.filter((t) => typeof t === 'string' && t.trim()) : undefined,
    orgSizes: Array.isArray(s.orgSizes) ? s.orgSizes.filter((sz): sz is PartnershipOrgSize => VALID_SIZES.has(sz)) : undefined,
  }));
}

function normalizeMapleFirstTerms(raw: unknown): MapleFirstTermsConfig {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    exclusivityEnabled: obj.exclusivityEnabled === true,
    brandAuthorizationRequired: obj.brandAuthorizationRequired !== false,
    mapleRetainsFinalApproval: true, // Always enforced by Maple-First business model
    partnerCannotModifyMapleBrand: true,
    customRestrictions:
      sanitizeText(obj.customRestrictions, 1200) || DEFAULT_MAPLE_FIRST_TERMS.customRestrictions,
  };
}

// ── Organizations ───────────────────────────────────────────────────────────
function mapOrgRow(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    name: String(r.name),
    orgTypeSlug: String(r.org_type_slug),
    orgSize: String(r.org_size) as PartnershipOrgSize,
    manualClassificationOverride: toBool(r.manual_classification_override),
    overrideNote: (r.override_note as string | null) ?? null,
    partnershipLevel: String(r.partnership_level) as PartnershipLevel,
    websiteUrl: (r.website_url as string | null) ?? null,
    representativeName: (r.representative_name as string | null) ?? null,
    representativeTitle: (r.representative_title as string | null) ?? null,
    representativeEmail: (r.representative_email as string | null) ?? null,
    country: (r.country as string | null) ?? null,
    summary: String(r.summary ?? ''),
    internalNotes: String(r.internal_notes ?? ''),
    assignedRepUserId: (r.assigned_rep_user_id as string | null) ?? null,
    assignedRepHandle: (r.assigned_rep_handle as string | null) ?? null,
    linkedPartnerUserId: (r.linked_partner_user_id as string | null) ?? null,
    status: String(r.status ?? 'prospect'),
    createdAtIso: String(r.created_at),
    updatedAtIso: String(r.updated_at),
  };
}

export async function listOrganizations(db: MapleDatabase) {
  const rows = await db.queryAll<Record<string, unknown>>(
    `SELECT * FROM maple_partnership_organizations ORDER BY updated_at DESC`,
  );
  return rows.map(mapOrgRow);
}

export async function updateOrganization(
  db: MapleDatabase,
  orgId: string,
  input: Record<string, unknown>,
  actor: {id: string; handle: string},
) {
  const existing = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM maple_partnership_organizations WHERE id = $1`,
    [orgId],
  );
  if (!existing) return {ok: false as const, status: 404, error: 'Organization not found.'};

  const orgSize = input.orgSize !== undefined ? parseSize(input.orgSize) : (existing.org_size as PartnershipOrgSize);
  if (!orgSize) return {ok: false as const, status: 400, error: 'Invalid organization size.'};
  const partnershipLevel =
    input.partnershipLevel !== undefined
      ? parseLevel(input.partnershipLevel)
      : (existing.partnership_level as PartnershipLevel);
  if (!partnershipLevel) return {ok: false as const, status: 400, error: 'Invalid partnership level.'};

  const websiteUrl =
    input.websiteUrl !== undefined
      ? input.websiteUrl && isSafeHttpUrl(String(input.websiteUrl))
        ? String(input.websiteUrl).trim()
        : input.websiteUrl === '' || input.websiteUrl === null
          ? null
          : (existing.website_url as string | null)
      : (existing.website_url as string | null);

  const now = nowIso();
  await db.execute(
    `UPDATE maple_partnership_organizations SET
       name = $1, org_type_slug = $2, org_size = $3, manual_classification_override = $4,
       override_note = $5, partnership_level = $6, website_url = $7,
       representative_name = $8, representative_title = $9, representative_email = $10,
       country = $11, summary = $12, internal_notes = $13,
       assigned_rep_user_id = $14, assigned_rep_handle = $15, status = $16, updated_at = $17
     WHERE id = $18`,
    [
      sanitizeSingleLine(input.name ?? existing.name, 140),
      sanitizeSingleLine(input.orgTypeSlug ?? existing.org_type_slug, 60),
      orgSize,
      typeof input.manualClassificationOverride === 'boolean'
        ? input.manualClassificationOverride ? 1 : 0
        : existing.manual_classification_override ? 1 : 0,
      input.overrideNote !== undefined ? sanitizeText(input.overrideNote, 500) || null : (existing.override_note as string | null),
      partnershipLevel,
      websiteUrl,
      input.representativeName !== undefined ? sanitizeSingleLine(input.representativeName, 120) || null : (existing.representative_name as string | null),
      input.representativeTitle !== undefined ? sanitizeSingleLine(input.representativeTitle, 120) || null : (existing.representative_title as string | null),
      input.representativeEmail !== undefined ? sanitizeSingleLine(input.representativeEmail, 160) || null : (existing.representative_email as string | null),
      input.country !== undefined ? sanitizeSingleLine(input.country, 80) || null : (existing.country as string | null),
      input.summary !== undefined ? sanitizeText(input.summary, 1500) : String(existing.summary ?? ''),
      input.internalNotes !== undefined ? sanitizeText(input.internalNotes, 3000) : String(existing.internal_notes ?? ''),
      input.assignedRepUserId !== undefined ? (input.assignedRepUserId ? sanitizeSingleLine(input.assignedRepUserId, 80) : null) : (existing.assigned_rep_user_id as string | null),
      input.assignedRepHandle !== undefined ? (input.assignedRepHandle ? sanitizeSingleLine(input.assignedRepHandle, 80) : null) : (existing.assigned_rep_handle as string | null),
      input.status !== undefined ? sanitizeSingleLine(input.status, 40) : String(existing.status ?? 'prospect'),
      now,
      orgId,
    ],
  );

  await recordPartnershipAudit(db, {
    organizationId: orgId,
    actorSide: 'maple',
    actorUserId: actor.id,
    actorName: actor.handle,
    action: 'organization_updated',
    targetType: 'organization',
    targetId: orgId,
    summary: `Updated organization classification/details for "${sanitizeSingleLine(input.name ?? existing.name, 140)}".`,
  });

  const updated = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM maple_partnership_organizations WHERE id = $1`,
    [orgId],
  );
  return {ok: true as const, organization: mapOrgRow(updated!)};
}

// ── Invitations & Initial Tailored Proposal Creation ────────────────────────
export async function createInvitation(
  db: MapleDatabase,
  input: {
    organizationName: string;
    orgTypeSlug: string;
    orgSize: PartnershipOrgSize;
    partnershipLevel: PartnershipLevel;
    manualClassificationOverride?: boolean;
    overrideNote?: string;
    websiteUrl?: string;
    representativeName?: string;
    representativeTitle?: string;
    representativeEmail?: string;
    country?: string;
    summary?: string;
    formTemplateId?: string;
    proposalTemplateId?: string;
    proposalTitle?: string;
    proposalSubtitle?: string;
    customSections?: PartnershipProposalSection[];
    mapleFirstTerms?: Partial<MapleFirstTermsConfig>;
    expiresInDays?: number;
    requireIdentityVerification?: boolean;
  },
  actor: {id: string; handle: string},
) {
  await ensurePartnershipsSeeded(db);

  const organizationName = sanitizeSingleLine(input.organizationName, 140);
  if (!organizationName) {
    return {ok: false as const, status: 400, error: 'Organization name is required.'};
  }
  const orgSize = parseSize(input.orgSize);
  if (!orgSize) return {ok: false as const, status: 400, error: 'Valid organization size is required.'};
  const partnershipLevel = parseLevel(input.partnershipLevel);
  if (!partnershipLevel) {
    return {ok: false as const, status: 400, error: 'Valid partnership level is required.'};
  }

  const orgTypeRow = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM maple_partnership_org_types WHERE slug = $1`,
    [sanitizeSingleLine(input.orgTypeSlug, 60)],
  );
  if (!orgTypeRow) {
    return {ok: false as const, status: 400, error: 'Selected organization category does not exist.'};
  }

  const settings = await getPartnershipSettings(db);
  const orgTypeSlug = String(orgTypeRow.slug);
  const orgTypeName = String(orgTypeRow.name);

  const formTemplateId =
    input.formTemplateId?.trim() ||
    (orgTypeRow.default_form_template_id as string | null) ||
    selectDefaultFormTemplateId(orgTypeSlug);
  const formTpl = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM maple_partnership_form_templates WHERE id = $1`,
    [formTemplateId],
  );
  if (!formTpl) {
    return {ok: false as const, status: 400, error: 'Selected form template does not exist.'};
  }

  const proposalTemplateId =
    input.proposalTemplateId?.trim() ||
    (orgTypeRow.default_proposal_template_id as string | null) ||
    selectDefaultProposalTemplateId(orgTypeSlug);
  const propTpl = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM maple_partnership_proposal_templates WHERE id = $1`,
    [proposalTemplateId],
  );

  const expiryDays = Math.min(
    180,
    Math.max(1, Number.isFinite(Number(input.expiresInDays)) ? Math.floor(Number(input.expiresInDays)) : settings.defaultExpiryDays),
  );
  const now = nowIso();
  const expiresAt = new Date(Date.now() + expiryDays * 24 * 60 * 60 * 1000).toISOString();

  const orgId = makeId('mp_org');
  const invitationId = makeId('mp_inv');
  const proposalId = makeId('mp_prop');
  const referenceCode = makeReferenceCode();
  const {plaintextToken, tokenHash, tokenHint} = generateInvitationToken();

  const rawSections =
    Array.isArray(input.customSections) && input.customSections.length > 0
      ? normalizeProposalSections(input.customSections)
      : normalizeProposalSections(safeJsonParse<PartnershipProposalSection[]>(propTpl?.sections_json, []));

  const interpolatedSections = rawSections.map((s) => ({
    ...s,
    body: interpolateProposalText(s.body, {
      organizationName,
      representativeName: input.representativeName,
      orgTypeName,
      orgSizeLabel: getOrgSizeLabel(orgSize),
      partnershipLevelLabel: getPartnershipLevelLabel(partnershipLevel),
      referenceCode,
    }),
  }));

  const terms = normalizeMapleFirstTerms({
    exclusivityEnabled: settings.exclusivityDefault,
    brandAuthorizationRequired: settings.brandAuthRequired,
    customRestrictions: settings.brandPolicyText,
    ...(input.mapleFirstTerms ?? {}),
  });

  const websiteUrl =
    input.websiteUrl && isSafeHttpUrl(input.websiteUrl) ? input.websiteUrl.trim() : null;
  const proposalTitle =
    sanitizeSingleLine(input.proposalTitle, 180) ||
    `Maple × ${organizationName} — Partnership Proposal`;
  const proposalSubtitle =
    sanitizeSingleLine(input.proposalSubtitle, 240) ||
    `${orgTypeName} · ${getOrgSizeLabel(orgSize)} · ${getPartnershipLevelLabel(partnershipLevel)}`;

  await db.transaction(async (tx) => {
    await tx.execute(
      `INSERT INTO maple_partnership_organizations
       (id, name, org_type_slug, org_size, manual_classification_override, override_note, partnership_level, website_url, representative_name, representative_title, representative_email, country, summary, internal_notes, assigned_rep_user_id, assigned_rep_handle, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, '', $14, $15, 'invited', $16, $17)`,
      [
        orgId,
        organizationName,
        orgTypeSlug,
        orgSize,
        input.manualClassificationOverride ? 1 : 0,
        input.overrideNote ? sanitizeText(input.overrideNote, 500) : null,
        partnershipLevel,
        websiteUrl,
        input.representativeName ? sanitizeSingleLine(input.representativeName, 120) : null,
        input.representativeTitle ? sanitizeSingleLine(input.representativeTitle, 120) : null,
        input.representativeEmail ? sanitizeSingleLine(input.representativeEmail, 160) : null,
        input.country ? sanitizeSingleLine(input.country, 80) : null,
        sanitizeText(input.summary ?? '', 1200),
        actor.id,
        actor.handle,
        now,
        now,
      ],
    );

    await tx.execute(
      `INSERT INTO maple_partnership_invitations
       (id, reference_code, organization_id, token_hash, token_hint, org_type_slug, org_size, partnership_level, form_template_id, proposal_template_id, require_identity_verification, status, expires_at, created_by_user_id, created_by_handle, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'pending', $12, $13, $14, $15, $16)`,
      [
        invitationId,
        referenceCode,
        orgId,
        tokenHash,
        tokenHint,
        orgTypeSlug,
        orgSize,
        partnershipLevel,
        formTemplateId,
        propTpl ? String(propTpl.id) : null,
        input.requireIdentityVerification ? 1 : 0,
        expiresAt,
        actor.id,
        actor.handle,
        now,
        now,
      ],
    );

    await tx.execute(
      `INSERT INTO maple_partnership_proposals
       (id, invitation_id, organization_id, title, subtitle, current_version, status, maple_first_terms_json, sections_json, created_by_user_id, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, 1, 'sent', $6, $7, $8, $9, $10)`,
      [
        proposalId,
        invitationId,
        orgId,
        proposalTitle,
        proposalSubtitle,
        JSON.stringify(terms),
        JSON.stringify(interpolatedSections),
        actor.id,
        now,
        now,
      ],
    );

    await tx.execute(
      `INSERT INTO maple_partnership_proposal_versions
       (id, proposal_id, version_number, title, sections_json, maple_first_terms_json, change_summary, author_side, author_user_id, author_name, created_at)
       VALUES ($1, $2, 1, $3, $4, $5, 'Initial tailored proposal issued with invitation.', 'maple', $6, $7, $8)`,
      [
        makeId('mp_pv'),
        proposalId,
        proposalTitle,
        JSON.stringify(interpolatedSections),
        JSON.stringify(terms),
        actor.id,
        actor.handle,
        now,
      ],
    );

    await recordPartnershipAudit(tx, {
      organizationId: orgId,
      invitationId,
      actorSide: 'maple',
      actorUserId: actor.id,
      actorName: actor.handle,
      action: 'invitation_created',
      targetType: 'invitation',
      targetId: invitationId,
      summary: `Created private invitation ${referenceCode} for "${organizationName}" (${orgTypeName}, ${getOrgSizeLabel(orgSize)}).`,
      metadata: {orgTypeSlug, orgSize, partnershipLevel, expiresAt},
    });
  });

  return {
    ok: true as const,
    invitation: {
      id: invitationId,
      referenceCode,
      organizationId: orgId,
      organizationName,
      orgTypeSlug,
      orgTypeName,
      orgSize,
      partnershipLevel,
      formTemplateId,
      proposalTemplateId: propTpl ? String(propTpl.id) : null,
      proposalId,
      tokenHint,
      status: 'pending' as PartnershipInvitationStatus,
      expiresAtIso: expiresAt,
      invitePath: `/partnerships/invite/${plaintextToken}`,
    },
    plaintextToken,
  };
}

export async function listInvitations(db: MapleDatabase) {
  const rows = await db.queryAll<Record<string, unknown>>(
    `SELECT i.*, o.name AS organization_name, o.representative_name, o.representative_email,
            ot.name AS org_type_name, p.id AS proposal_id, p.status AS proposal_status,
            p.current_version AS proposal_version,
            ap.id AS active_partnership_id, ap.status AS active_status
     FROM maple_partnership_invitations i
     JOIN maple_partnership_organizations o ON o.id = i.organization_id
     LEFT JOIN maple_partnership_org_types ot ON ot.slug = i.org_type_slug
     LEFT JOIN maple_partnership_proposals p ON p.invitation_id = i.id
     LEFT JOIN maple_partnership_active ap ON ap.organization_id = i.organization_id
     ORDER BY i.created_at DESC`,
  );

  const nowMs = Date.now();
  return rows.map((r) => {
    const rawStatus = String(r.status) as PartnershipInvitationStatus;
    const expiresAt = String(r.expires_at);
    const effectiveStatus: PartnershipInvitationStatus =
      rawStatus !== 'revoked' &&
      rawStatus !== 'accepted' &&
      rawStatus !== 'rejected' &&
      Date.parse(expiresAt) < nowMs
        ? 'expired'
        : rawStatus;

    return {
      id: String(r.id),
      referenceCode: String(r.reference_code),
      organizationId: String(r.organization_id),
      organizationName: String(r.organization_name),
      representativeName: (r.representative_name as string | null) ?? null,
      representativeEmail: (r.representative_email as string | null) ?? null,
      orgTypeSlug: String(r.org_type_slug),
      orgTypeName: String(r.org_type_name ?? r.org_type_slug),
      orgSize: String(r.org_size) as PartnershipOrgSize,
      partnershipLevel: String(r.partnership_level) as PartnershipLevel,
      formTemplateId: String(r.form_template_id),
      proposalTemplateId: (r.proposal_template_id as string | null) ?? null,
      proposalId: (r.proposal_id as string | null) ?? null,
      proposalStatus: (r.proposal_status as ProposalStatus | null) ?? null,
      proposalVersion: Number(r.proposal_version ?? 1),
      activePartnershipId: (r.active_partnership_id as string | null) ?? null,
      activeStatus: (r.active_status as ActivePartnershipStatus | null) ?? null,
      tokenHint: String(r.token_hint),
      requireIdentityVerification: toBool(r.require_identity_verification),
      status: effectiveStatus,
      expiresAtIso: expiresAt,
      firstViewedAtIso: (r.first_viewed_at as string | null) ?? null,
      lastViewedAtIso: (r.last_viewed_at as string | null) ?? null,
      viewCount: Number(r.view_count ?? 0),
      formSubmittedAtIso: (r.form_submitted_at as string | null) ?? null,
      partnerAcceptedAtIso: (r.partner_accepted_at as string | null) ?? null,
      mapleApprovedAtIso: (r.maple_approved_at as string | null) ?? null,
      mapleApprovedByHandle: (r.maple_approved_by_handle as string | null) ?? null,
      revokedAtIso: (r.revoked_at as string | null) ?? null,
      revokedReason: (r.revoked_reason as string | null) ?? null,
      createdByHandle: String(r.created_by_handle),
      createdAtIso: String(r.created_at),
      updatedAtIso: String(r.updated_at),
    };
  });
}

export async function revokeOrExtendInvitation(
  db: MapleDatabase,
  invitationId: string,
  action: {type: 'revoke'; reason?: string} | {type: 'extend'; addDays: number} | {type: 'regenerate'},
  actor: {id: string; handle: string},
) {
  const inv = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM maple_partnership_invitations WHERE id = $1`,
    [invitationId],
  );
  if (!inv) return {ok: false as const, status: 404, error: 'Invitation not found.'};

  const now = nowIso();
  if (action.type === 'revoke') {
    await db.execute(
      `UPDATE maple_partnership_invitations SET status = 'revoked', revoked_at = $1, revoked_reason = $2, updated_at = $3 WHERE id = $4`,
      [now, sanitizeSingleLine(action.reason ?? 'Revoked by administrator.', 240), now, invitationId],
    );
    await recordPartnershipAudit(db, {
      organizationId: String(inv.organization_id),
      invitationId,
      actorSide: 'maple',
      actorUserId: actor.id,
      actorName: actor.handle,
      action: 'invitation_revoked',
      targetType: 'invitation',
      targetId: invitationId,
      summary: `Revoked invitation ${String(inv.reference_code)}.`,
    });
    return {ok: true as const, status: 'revoked' as const};
  }

  if (action.type === 'extend') {
    const days = Math.min(180, Math.max(1, Math.floor(action.addDays || 14)));
    const baseMs = Math.max(Date.now(), Date.parse(String(inv.expires_at)) || Date.now());
    const nextExpiry = new Date(baseMs + days * 24 * 60 * 60 * 1000).toISOString();
    const nextStatus = inv.status === 'expired' ? 'pending' : String(inv.status);
    await db.execute(
      `UPDATE maple_partnership_invitations SET expires_at = $1, status = $2, updated_at = $3 WHERE id = $4`,
      [nextExpiry, nextStatus, now, invitationId],
    );
    await recordPartnershipAudit(db, {
      organizationId: String(inv.organization_id),
      invitationId,
      actorSide: 'maple',
      actorUserId: actor.id,
      actorName: actor.handle,
      action: 'invitation_extended',
      targetType: 'invitation',
      targetId: invitationId,
      summary: `Extended invitation ${String(inv.reference_code)} expiration by ${days} days.`,
    });
    return {ok: true as const, expiresAtIso: nextExpiry};
  }

  const {plaintextToken, tokenHash, tokenHint} = generateInvitationToken();
  await db.execute(
    `UPDATE maple_partnership_invitations SET token_hash = $1, token_hint = $2, status = CASE WHEN status = 'revoked' THEN 'pending' ELSE status END, revoked_at = NULL, updated_at = $3 WHERE id = $4`,
    [tokenHash, tokenHint, now, invitationId],
  );
  await recordPartnershipAudit(db, {
    organizationId: String(inv.organization_id),
    invitationId,
    actorSide: 'maple',
    actorUserId: actor.id,
    actorName: actor.handle,
    action: 'invitation_token_rotated',
    targetType: 'invitation',
    targetId: invitationId,
    summary: `Regenerated secure access link for ${String(inv.reference_code)}.`,
  });
  return {
    ok: true as const,
    plaintextToken,
    tokenHint,
    invitePath: `/partnerships/invite/${plaintextToken}`,
  };
}

// ── Secure Token Resolution (for Invited Partners) ──────────────────────────
export async function resolveInvitationByToken(
  db: MapleDatabase,
  rawToken: string | undefined | null,
  options: {trackView?: boolean; requireUnexpired?: boolean} = {trackView: false, requireUnexpired: true},
) {
  const token = typeof rawToken === 'string' ? rawToken.trim() : '';
  if (!token || token.length < 24 || token.length > 160) {
    return {ok: false as const, status: 404, code: 'INVITE_INVALID', error: 'This private partnership link is invalid.'};
  }

  const candidateHash = hashInvitationToken(token);
  const inv = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM maple_partnership_invitations WHERE token_hash = $1`,
    [candidateHash],
  );
  if (!inv) {
    return {ok: false as const, status: 404, code: 'INVITE_INVALID', error: 'This private partnership link is invalid.'};
  }

  // Constant-time hash comparison verification
  const storedBuf = Buffer.from(String(inv.token_hash), 'utf8');
  const candBuf = Buffer.from(candidateHash, 'utf8');
  if (storedBuf.length !== candBuf.length || !crypto.timingSafeEqual(storedBuf, candBuf)) {
    return {ok: false as const, status: 404, code: 'INVITE_INVALID', error: 'This private partnership link is invalid.'};
  }

  if (inv.status === 'revoked') {
    return {
      ok: false as const,
      status: 403,
      code: 'INVITE_REVOKED',
      error: 'This partnership invitation has been revoked by Maple.',
    };
  }

  const expiresMs = Date.parse(String(inv.expires_at));
  if (options.requireUnexpired !== false && Number.isFinite(expiresMs) && expiresMs < Date.now()) {
    if (inv.status !== 'expired' && inv.status !== 'accepted') {
      await db.execute(
        `UPDATE maple_partnership_invitations SET status = 'expired', updated_at = $1 WHERE id = $2`,
        [nowIso(), String(inv.id)],
      );
    }
    return {
      ok: false as const,
      status: 410,
      code: 'INVITE_EXPIRED',
      error: 'This partnership invitation has expired. Please contact your Maple representative for a new link.',
    };
  }

  if (options.trackView) {
    const now = nowIso();
    const isFirstView = !inv.first_viewed_at;
    await db.execute(
      `UPDATE maple_partnership_invitations SET
         first_viewed_at = COALESCE(first_viewed_at, $1),
         last_viewed_at = $1,
         view_count = view_count + 1,
         status = CASE WHEN status = 'pending' THEN 'viewed' ELSE status END,
         updated_at = $1
       WHERE id = $2`,
      [now, String(inv.id)],
    );
    if (isFirstView) {
      await recordPartnershipAudit(db, {
        organizationId: String(inv.organization_id),
        invitationId: String(inv.id),
        actorSide: 'partner',
        actorName: 'Invited Partner',
        action: 'invitation_viewed',
        targetType: 'invitation',
        targetId: String(inv.id),
        summary: `Partner opened private invitation ${String(inv.reference_code)} for the first time.`,
      });
    }
  }

  return {ok: true as const, invitation: inv};
}

// ── Full Portal Payload for an Invited Partner ──────────────────────────────
export async function getPartnerPortalPayload(
  db: MapleDatabase,
  invitationRow: Record<string, unknown>,
  options: {isAuthenticatedPartner?: boolean} = {},
) {
  const invitationId = String(invitationRow.id);
  const orgId = String(invitationRow.organization_id);

  const [org, orgType, formTpl, submission, proposal, negotiations, agreement, active, settings] =
    await Promise.all([
      db.queryOne<Record<string, unknown>>(`SELECT * FROM maple_partnership_organizations WHERE id = $1`, [orgId]),
      db.queryOne<Record<string, unknown>>(`SELECT * FROM maple_partnership_org_types WHERE slug = $1`, [String(invitationRow.org_type_slug)]),
      db.queryOne<Record<string, unknown>>(`SELECT * FROM maple_partnership_form_templates WHERE id = $1`, [String(invitationRow.form_template_id)]),
      db.queryOne<Record<string, unknown>>(`SELECT * FROM maple_partnership_form_submissions WHERE invitation_id = $1`, [invitationId]),
      db.queryOne<Record<string, unknown>>(`SELECT * FROM maple_partnership_proposals WHERE invitation_id = $1`, [invitationId]),
      db.queryAll<Record<string, unknown>>(
        `SELECT id, section_key, entry_type, sender_side, sender_name, subject, body, resolution_status, resolved_by_handle, resolved_at, created_at
         FROM maple_partnership_negotiations WHERE invitation_id = $1 ORDER BY created_at ASC`,
        [invitationId],
      ),
      db.queryOne<Record<string, unknown>>(
        `SELECT * FROM maple_partnership_agreements WHERE invitation_id = $1 ORDER BY created_at DESC LIMIT 1`,
        [invitationId],
      ),
      db.queryOne<Record<string, unknown>>(
        `SELECT * FROM maple_partnership_active WHERE organization_id = $1`,
        [orgId],
      ),
      getPartnershipSettings(db),
    ]);

  const orgSize = String(invitationRow.org_size) as PartnershipOrgSize;
  const orgTypeSlug = String(invitationRow.org_type_slug);

  const proposalVersions = proposal
    ? await db.queryAll<Record<string, unknown>>(
        `SELECT id, version_number, title, change_summary, author_side, author_name, sections_json, created_at
         FROM maple_partnership_proposal_versions WHERE proposal_id = $1 ORDER BY version_number DESC`,
        [String(proposal.id)],
      )
    : [];

  const acceptances = agreement
    ? await db.queryAll<Record<string, unknown>>(
        `SELECT id, party_role, signer_name, signer_title, signer_email, signature_method, agreement_version, accepted_at
         FROM maple_partnership_agreement_acceptances WHERE agreement_id = $1 ORDER BY accepted_at ASC`,
        [String(agreement.id)],
      )
    : [];

  const allSections = safeJsonParse<PartnershipProposalSection[]>(proposal?.sections_json, []);
  const visibleSections = allSections
    .filter((s) => isSectionVisibleForContext(s, {orgTypeSlug, orgSize}))
    .sort((a, b) => a.sortOrder - b.sortOrder);

  return {
    settings: {
      portalHeadline: settings.portalHeadline,
      portalIntro: settings.portalIntro,
      brandPolicyText: settings.brandPolicyText,
    },
    invitation: {
      id: invitationId,
      referenceCode: String(invitationRow.reference_code),
      orgTypeSlug,
      orgTypeName: String(orgType?.name ?? orgTypeSlug),
      orgSize,
      orgSizeLabel: getOrgSizeLabel(orgSize),
      partnershipLevel: String(invitationRow.partnership_level) as PartnershipLevel,
      partnershipLevelLabel: getPartnershipLevelLabel(String(invitationRow.partnership_level)),
      status: String(invitationRow.status) as PartnershipInvitationStatus,
      expiresAtIso: String(invitationRow.expires_at),
      requireIdentityVerification: toBool(invitationRow.require_identity_verification),
      isIdentityVerified: Boolean(options.isAuthenticatedPartner),
      formSubmittedAtIso: (invitationRow.form_submitted_at as string | null) ?? null,
      partnerAcceptedAtIso: (invitationRow.partner_accepted_at as string | null) ?? null,
      mapleApprovedAtIso: (invitationRow.maple_approved_at as string | null) ?? null,
    },
    organization: org
      ? {
          id: String(org.id),
          name: String(org.name),
          websiteUrl: (org.website_url as string | null) ?? null,
          representativeName: (org.representative_name as string | null) ?? null,
          representativeTitle: (org.representative_title as string | null) ?? null,
          country: (org.country as string | null) ?? null,
          assignedRepHandle: (org.assigned_rep_handle as string | null) ?? null,
        }
      : null,
    formTemplate: formTpl
      ? {
          id: String(formTpl.id),
          name: String(formTpl.name),
          description: String(formTpl.description ?? ''),
          fields: safeJsonParse<PartnershipFormField[]>(formTpl.fields_json, []).sort(
            (a, b) => a.sortOrder - b.sortOrder,
          ),
        }
      : null,
    submission: submission
      ? {
          id: String(submission.id),
          answers: safeJsonParse<Record<string, unknown>>(submission.answers_json, {}),
          isDraft: toBool(submission.is_draft),
          submittedAtIso: (submission.submitted_at as string | null) ?? null,
          reviewStatus: String(submission.review_status ?? 'pending'),
          updatedAtIso: String(submission.updated_at),
        }
      : null,
    proposal: proposal
      ? {
          id: String(proposal.id),
          title: String(proposal.title),
          subtitle: String(proposal.subtitle ?? ''),
          currentVersion: Number(proposal.current_version ?? 1),
          status: String(proposal.status) as ProposalStatus,
          mapleFirstTerms: normalizeMapleFirstTerms(safeJsonParse(proposal.maple_first_terms_json, {})),
          sections: visibleSections,
          partnerResponseNote: (proposal.partner_response_note as string | null) ?? null,
          partnerAcceptedAtIso: (proposal.partner_accepted_at as string | null) ?? null,
          mapleApprovedAtIso: (proposal.maple_approved_at as string | null) ?? null,
          updatedAtIso: String(proposal.updated_at),
          versions: proposalVersions.map((v) => ({
            id: String(v.id),
            versionNumber: Number(v.version_number),
            title: String(v.title),
            changeSummary: String(v.change_summary ?? ''),
            authorSide: String(v.author_side),
            authorName: String(v.author_name),
            createdAtIso: String(v.created_at),
          })),
        }
      : null,
    negotiations: negotiations.map((n) => ({
      id: String(n.id),
      sectionKey: (n.section_key as string | null) ?? null,
      entryType: String(n.entry_type),
      senderSide: String(n.sender_side),
      senderName: String(n.sender_name),
      subject: String(n.subject ?? ''),
      body: String(n.body),
      resolutionStatus: String(n.resolution_status ?? 'open'),
      resolvedByHandle: (n.resolved_by_handle as string | null) ?? null,
      resolvedAtIso: (n.resolved_at as string | null) ?? null,
      createdAtIso: String(n.created_at),
    })),
    agreement: agreement
      ? {
          id: String(agreement.id),
          referenceCode: String(agreement.reference_code),
          proposalVersion: Number(agreement.proposal_version),
          title: String(agreement.title),
          termsBody: String(agreement.terms_body),
          signingMode: String(agreement.signing_mode) as SigningWorkflowMode,
          status: String(agreement.status) as AgreementStatus,
          effectiveDate: (agreement.effective_date as string | null) ?? null,
          renewalDate: (agreement.renewal_date as string | null) ?? null,
          terminationNoticeDays: Number(agreement.termination_notice_days ?? 30),
          mapleApprovedAtIso: (agreement.maple_approved_at as string | null) ?? null,
          completedAtIso: (agreement.completed_at as string | null) ?? null,
          acceptances: acceptances.map((a) => ({
            id: String(a.id),
            partyRole: String(a.party_role),
            signerName: String(a.signer_name),
            signerTitle: String(a.signer_title),
            signerEmail: String(a.signer_email),
            signatureMethod: String(a.signature_method),
            agreementVersion: Number(a.agreement_version),
            acceptedAtIso: String(a.accepted_at),
          })),
        }
      : null,
    activePartnership: active
      ? {
          id: String(active.id),
          status: String(active.status) as ActivePartnershipStatus,
          startDate: String(active.start_date),
          renewalDate: (active.renewal_date as string | null) ?? null,
          responsibleRepHandle: (active.responsible_rep_handle as string | null) ?? null,
        }
      : null,
  };
}

// ── Partner Form Draft Save & Submit ────────────────────────────────────────
export async function savePartnerFormSubmission(
  db: MapleDatabase,
  invitationRow: Record<string, unknown>,
  answers: Record<string, unknown>,
  isDraft: boolean,
  actorName: string,
) {
  const invitationId = String(invitationRow.id);
  const orgId = String(invitationRow.organization_id);
  const formTpl = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM maple_partnership_form_templates WHERE id = $1`,
    [String(invitationRow.form_template_id)],
  );
  if (!formTpl) return {ok: false as const, status: 404, error: 'Form template not found.'};

  const fields = safeJsonParse<PartnershipFormField[]>(formTpl.fields_json, []);
  const validation = validateDynamicFormSubmission(
    fields,
    answers,
    {
      orgTypeSlug: String(invitationRow.org_type_slug),
      orgSize: String(invitationRow.org_size) as PartnershipOrgSize,
    },
    {requireAll: !isDraft},
  );
  if (!validation.ok) {
    return {ok: false as const, status: 400, error: 'Please complete the required fields.', fieldErrors: validation.errors};
  }

  const now = nowIso();
  const existing = await db.queryOne<{id: string}>(
    `SELECT id FROM maple_partnership_form_submissions WHERE invitation_id = $1`,
    [invitationId],
  );
  const submissionId = existing?.id ?? makeId('mp_sub');

  await db.execute(
    `INSERT INTO maple_partnership_form_submissions
     (id, invitation_id, organization_id, form_template_id, answers_json, is_draft, submitted_at, review_status, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending', $8)
     ON CONFLICT (invitation_id) DO UPDATE SET
       answers_json = excluded.answers_json,
       is_draft = excluded.is_draft,
       submitted_at = CASE WHEN excluded.is_draft = 0 THEN excluded.submitted_at ELSE maple_partnership_form_submissions.submitted_at END,
       updated_at = excluded.updated_at`,
    [
      submissionId,
      invitationId,
      orgId,
      String(formTpl.id),
      JSON.stringify(validation.cleaned),
      isDraft ? 1 : 0,
      isDraft ? null : now,
      now,
    ],
  );

  if (!isDraft) {
    await db.execute(
      `UPDATE maple_partnership_invitations SET
         form_submitted_at = COALESCE(form_submitted_at, $1),
         status = CASE WHEN status IN ('pending', 'viewed') THEN 'form_submitted' ELSE status END,
         updated_at = $1
       WHERE id = $2`,
      [now, invitationId],
    );
    await recordPartnershipAudit(db, {
      organizationId: orgId,
      invitationId,
      actorSide: 'partner',
      actorName,
      action: 'form_submitted',
      targetType: 'submission',
      targetId: submissionId,
      summary: `Partner submitted intake form for invitation ${String(invitationRow.reference_code)}.`,
    });
    await createPartnershipNotification(db, {
      organizationId: orgId,
      recipientSide: 'maple',
      title: 'Partner intake submitted',
      body: `Invitation ${String(invitationRow.reference_code)} has a new completed intake submission ready for review.`,
      linkPath: '/partnerships/admin/invitations',
    });
  }

  return {ok: true as const, submissionId, isDraft, answers: validation.cleaned, updatedAtIso: now};
}

// ── Admin Proposal Revision & Versioning ────────────────────────────────────
export async function updateProposalAndVersion(
  db: MapleDatabase,
  proposalId: string,
  input: {
    title?: string;
    subtitle?: string;
    sections: PartnershipProposalSection[];
    mapleFirstTerms?: Partial<MapleFirstTermsConfig>;
    changeSummary: string;
    status?: ProposalStatus;
  },
  actor: {id: string; handle: string},
) {
  const proposal = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM maple_partnership_proposals WHERE id = $1`,
    [proposalId],
  );
  if (!proposal) return {ok: false as const, status: 404, error: 'Proposal not found.'};

  const cleanSections = normalizeProposalSections(input.sections);
  const currentTerms = normalizeMapleFirstTerms(safeJsonParse(proposal.maple_first_terms_json, {}));
  const nextTerms = normalizeMapleFirstTerms({...currentTerms, ...(input.mapleFirstTerms ?? {})});
  const nextVersion = Number(proposal.current_version ?? 1) + 1;
  const nextTitle = sanitizeSingleLine(input.title ?? proposal.title, 180) || String(proposal.title);
  const nextSubtitle = sanitizeSingleLine(input.subtitle ?? proposal.subtitle, 240);
  const changeSummary = sanitizeSingleLine(input.changeSummary, 400) || `Revision v${nextVersion}`;
  const now = nowIso();

  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE maple_partnership_proposals SET
         title = $1, subtitle = $2, current_version = $3, sections_json = $4,
         maple_first_terms_json = $5, status = $6, updated_at = $7
       WHERE id = $8`,
      [
        nextTitle,
        nextSubtitle,
        nextVersion,
        JSON.stringify(cleanSections),
        JSON.stringify(nextTerms),
        input.status ?? (proposal.status === 'changes_requested' ? 'sent' : String(proposal.status)),
        now,
        proposalId,
      ],
    );

    await tx.execute(
      `INSERT INTO maple_partnership_proposal_versions
       (id, proposal_id, version_number, title, sections_json, maple_first_terms_json, change_summary, author_side, author_user_id, author_name, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'maple', $8, $9, $10)`,
      [
        makeId('mp_pv'),
        proposalId,
        nextVersion,
        nextTitle,
        JSON.stringify(cleanSections),
        JSON.stringify(nextTerms),
        changeSummary,
        actor.id,
        actor.handle,
        now,
      ],
    );

    await recordPartnershipAudit(tx, {
      organizationId: String(proposal.organization_id),
      invitationId: String(proposal.invitation_id),
      actorSide: 'maple',
      actorUserId: actor.id,
      actorName: actor.handle,
      action: 'proposal_revised',
      targetType: 'proposal',
      targetId: proposalId,
      summary: `Issued proposal version v${nextVersion}: ${changeSummary}`,
      metadata: {version: nextVersion},
    });
  });

  return {ok: true as const, proposalId, currentVersion: nextVersion, updatedAtIso: now};
}

// ── Partner Response & Negotiation Workflow ─────────────────────────────────
export async function submitPartnerProposalResponse(
  db: MapleDatabase,
  invitationRow: Record<string, unknown>,
  input: {
    response: 'accept_for_review' | 'decline' | 'request_changes' | 'question';
    note: string;
    sectionKey?: string;
    subject?: string;
    senderName?: string;
  },
) {
  const invitationId = String(invitationRow.id);
  const orgId = String(invitationRow.organization_id);
  const proposal = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM maple_partnership_proposals WHERE invitation_id = $1`,
    [invitationId],
  );
  if (!proposal) return {ok: false as const, status: 404, error: 'Proposal not found.'};

  const note = sanitizeText(input.note, 3000);
  if (!note && input.response !== 'accept_for_review') {
    return {ok: false as const, status: 400, error: 'Please include a message or explanation.'};
  }
  const senderName = sanitizeSingleLine(input.senderName || 'Partner Representative', 120);
  const now = nowIso();

  if (input.response === 'accept_for_review') {
    // CRITICAL MAPLE-FIRST RULE: Partner acceptance moves to Maple's review queue ONLY.
    // It NEVER activates the partnership automatically!
    await db.execute(
      `UPDATE maple_partnership_proposals SET status = 'partner_accepted', partner_accepted_at = $1, partner_response_note = $2, updated_at = $1 WHERE id = $3`,
      [now, note || 'Partner accepted proposal terms for final Maple review.', String(proposal.id)],
    );
    await db.execute(
      `UPDATE maple_partnership_invitations SET status = 'pending_approval', partner_accepted_at = $1, updated_at = $1 WHERE id = $2`,
      [now, invitationId],
    );
    await db.execute(
      `INSERT INTO maple_partnership_negotiations
       (id, invitation_id, organization_id, proposal_id, section_key, entry_type, sender_side, sender_name, subject, body, resolution_status, created_at)
       VALUES ($1, $2, $3, $4, NULL, 'partner_accepted', 'partner', $5, 'Proposal Accepted for Review', $6, 'acknowledged', $7)`,
      [
        makeId('mp_neg'),
        invitationId,
        orgId,
        String(proposal.id),
        senderName,
        note || 'Accepted current proposal version for final Maple review and approval.',
        now,
      ],
    );
    await recordPartnershipAudit(db, {
      organizationId: orgId,
      invitationId,
      actorSide: 'partner',
      actorName: senderName,
      action: 'proposal_partner_accepted_for_review',
      targetType: 'proposal',
      targetId: String(proposal.id),
      summary: `Partner accepted proposal v${Number(proposal.current_version)} for Maple review (not yet active).`,
    });
    return {ok: true as const, status: 'pending_approval' as PartnershipInvitationStatus, active: false};
  }

  if (input.response === 'decline') {
    await db.execute(
      `UPDATE maple_partnership_proposals SET status = 'rejected', rejected_at = $1, rejection_reason = $2, updated_at = $1 WHERE id = $3`,
      [now, note, String(proposal.id)],
    );
    await db.execute(
      `UPDATE maple_partnership_invitations SET status = 'rejected', updated_at = $1 WHERE id = $2`,
      [now, invitationId],
    );
    await recordPartnershipAudit(db, {
      organizationId: orgId,
      invitationId,
      actorSide: 'partner',
      actorName: senderName,
      action: 'proposal_declined_by_partner',
      targetType: 'proposal',
      targetId: String(proposal.id),
      summary: `Partner declined invitation ${String(invitationRow.reference_code)}.`,
    });
    return {ok: true as const, status: 'rejected' as PartnershipInvitationStatus};
  }

  const entryType = input.response === 'request_changes' ? 'change_request' : 'question';
  await db.execute(
    `INSERT INTO maple_partnership_negotiations
     (id, invitation_id, organization_id, proposal_id, section_key, entry_type, sender_side, sender_name, subject, body, resolution_status, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'partner', $7, $8, $9, 'open', $10)`,
    [
      makeId('mp_neg'),
      invitationId,
      orgId,
      String(proposal.id),
      input.sectionKey ? sanitizeSingleLine(input.sectionKey, 64) : null,
      entryType,
      senderName,
      sanitizeSingleLine(input.subject || (entryType === 'change_request' ? 'Requested Modification' : 'Question'), 140),
      note,
      now,
    ],
  );

  if (entryType === 'change_request') {
    await db.execute(
      `UPDATE maple_partnership_proposals SET status = 'changes_requested', partner_response_note = $1, updated_at = $2 WHERE id = $3`,
      [note, now, String(proposal.id)],
    );
    await db.execute(
      `UPDATE maple_partnership_invitations SET status = 'negotiating', updated_at = $1 WHERE id = $2`,
      [now, invitationId],
    );
  }

  await recordPartnershipAudit(db, {
    organizationId: orgId,
    invitationId,
    actorSide: 'partner',
    actorName: senderName,
    action: entryType === 'change_request' ? 'negotiation_change_requested' : 'negotiation_question_asked',
    targetType: 'proposal',
    targetId: String(proposal.id),
    summary: `Partner submitted ${entryType === 'change_request' ? 'a modification request' : 'a question'} on ${String(invitationRow.reference_code)}.`,
  });

  await createPartnershipNotification(db, {
    organizationId: orgId,
    recipientSide: 'maple',
    title: entryType === 'change_request' ? 'Proposal modification requested' : 'New partner question',
    body: `${String(invitationRow.reference_code)}: ${note.slice(0, 140)}`,
    linkPath: '/partnerships/admin/negotiations',
  });

  return {ok: true as const, status: entryType === 'change_request' ? 'negotiating' : String(invitationRow.status)};
}

export async function respondToNegotiation(
  db: MapleDatabase,
  input: {
    invitationId: string;
    negotiationId?: string;
    resolutionStatus?: 'accepted' | 'rejected' | 'clarified';
    body: string;
    subject?: string;
    sectionKey?: string;
  },
  actor: {id: string; handle: string},
) {
  const inv = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM maple_partnership_invitations WHERE id = $1`,
    [input.invitationId],
  );
  if (!inv) return {ok: false as const, status: 404, error: 'Invitation not found.'};
  const proposal = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM maple_partnership_proposals WHERE invitation_id = $1`,
    [input.invitationId],
  );
  if (!proposal) return {ok: false as const, status: 404, error: 'Proposal not found.'};

  const now = nowIso();
  if (input.negotiationId && input.resolutionStatus) {
    await db.execute(
      `UPDATE maple_partnership_negotiations SET resolution_status = $1, resolved_by_handle = $2, resolved_at = $3 WHERE id = $4 AND invitation_id = $5`,
      [input.resolutionStatus, actor.handle, now, input.negotiationId, input.invitationId],
    );
  }

  const body = sanitizeText(input.body, 3000);
  if (!body) return {ok: false as const, status: 400, error: 'Response text is required.'};

  const id = makeId('mp_neg');
  await db.execute(
    `INSERT INTO maple_partnership_negotiations
     (id, invitation_id, organization_id, proposal_id, section_key, entry_type, sender_side, sender_user_id, sender_name, subject, body, resolution_status, created_at)
     VALUES ($1, $2, $3, $4, $5, 'maple_response', 'maple', $6, $7, $8, $9, $10, $11)`,
    [
      id,
      input.invitationId,
      String(inv.organization_id),
      String(proposal.id),
      input.sectionKey ? sanitizeSingleLine(input.sectionKey, 64) : null,
      actor.id,
      actor.handle,
      sanitizeSingleLine(input.subject || 'Maple Response', 140),
      body,
      input.resolutionStatus ?? 'clarified',
      now,
    ],
  );

  await recordPartnershipAudit(db, {
    organizationId: String(inv.organization_id),
    invitationId: input.invitationId,
    actorSide: 'maple',
    actorUserId: actor.id,
    actorName: actor.handle,
    action: 'negotiation_responded',
    targetType: 'negotiation',
    targetId: id,
    summary: `Responded to negotiation on ${String(inv.reference_code)} (${input.resolutionStatus ?? 'clarified'}).`,
  });

  return {ok: true as const, id};
}

// ── Approval, Formal Agreement & Activation Gating ──────────────────────────
export async function approveProposalAndPrepareAgreement(
  db: MapleDatabase,
  invitationId: string,
  input: {
    signingMode?: SigningWorkflowMode;
    effectiveDate?: string;
    renewalDate?: string;
    terminationNoticeDays?: number;
    additionalTerms?: string;
  },
  actor: {id: string; handle: string},
) {
  const inv = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM maple_partnership_invitations WHERE id = $1`,
    [invitationId],
  );
  if (!inv) return {ok: false as const, status: 404, error: 'Invitation not found.'};
  if (inv.status === 'revoked' || inv.status === 'rejected') {
    return {ok: false as const, status: 400, error: 'Revoked or rejected invitations cannot be approved.'};
  }
  const proposal = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM maple_partnership_proposals WHERE invitation_id = $1`,
    [invitationId],
  );
  if (!proposal) return {ok: false as const, status: 404, error: 'Proposal not found.'};
  const org = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM maple_partnership_organizations WHERE id = $1`,
    [String(inv.organization_id)],
  );

  const settings = await getPartnershipSettings(db);
  const now = nowIso();
  const sections = safeJsonParse<PartnershipProposalSection[]>(proposal.sections_json, []);
  const enabledSections = sections
    .filter((s) => isSectionVisibleForContext(s, {
      orgTypeSlug: String(inv.org_type_slug),
      orgSize: String(inv.org_size) as PartnershipOrgSize,
    }))
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const termsBody = [
    ...enabledSections.map((s, idx) => `${idx + 1}. ${s.title}\n${s.body}`),
    input.additionalTerms ? `Additional Conditions\n${sanitizeText(input.additionalTerms, 4000)}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const agreementId = makeId('mp_agr');
  const referenceCode = makeAgreementRef();
  const signingMode: SigningWorkflowMode =
    input.signingMode === 'document_execution' || input.signingMode === 'formal_acceptance'
      ? input.signingMode
      : settings.defaultSigningMode;
  const effectiveDate =
    input.effectiveDate && /^\d{4}-\d{2}-\d{2}$/.test(input.effectiveDate)
      ? input.effectiveDate
      : now.slice(0, 10);
  const renewalDate =
    input.renewalDate && /^\d{4}-\d{2}-\d{2}$/.test(input.renewalDate)
      ? input.renewalDate
      : null;

  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE maple_partnership_proposals SET
         status = 'maple_approved', maple_approved_at = $1, maple_approved_by_user_id = $2,
         maple_approved_by_handle = $3, updated_at = $1
       WHERE id = $4`,
      [now, actor.id, actor.handle, String(proposal.id)],
    );
    await tx.execute(
      `UPDATE maple_partnership_invitations SET
         maple_approved_at = $1, maple_approved_by_user_id = $2, maple_approved_by_handle = $3,
         status = 'pending_approval', updated_at = $1
       WHERE id = $4`,
      [now, actor.id, actor.handle, invitationId],
    );
    await tx.execute(
      `UPDATE maple_partnership_agreements SET status = 'superseded', updated_at = $1 WHERE invitation_id = $2 AND status IN ('draft', 'pending_review', 'pending_signatures')`,
      [now, invitationId],
    );
    await tx.execute(
      `INSERT INTO maple_partnership_agreements
       (id, reference_code, invitation_id, organization_id, proposal_id, proposal_version, title, terms_body, signing_mode, status, effective_date, renewal_date, termination_notice_days, maple_approved_at, maple_approved_by_user_id, maple_approved_by_handle, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending_signatures', $10, $11, $12, $13, $14, $15, $16, $17)`,
      [
        agreementId,
        referenceCode,
        invitationId,
        String(inv.organization_id),
        String(proposal.id),
        Number(proposal.current_version ?? 1),
        `${String(org?.name ?? 'Partner')} — Maple Partnership Agreement`,
        termsBody,
        signingMode,
        effectiveDate,
        renewalDate,
        Math.max(0, Math.min(365, Math.floor(Number(input.terminationNoticeDays ?? 30)))),
        now,
        actor.id,
        actor.handle,
        now,
        now,
      ],
    );

    await recordPartnershipAudit(tx, {
      organizationId: String(inv.organization_id),
      invitationId,
      actorSide: 'maple',
      actorUserId: actor.id,
      actorName: actor.handle,
      action: 'proposal_maple_approved',
      targetType: 'agreement',
      targetId: agreementId,
      summary: `Maple approved proposal v${Number(proposal.current_version)} and prepared agreement ${referenceCode}.`,
    });
  });

  return {ok: true as const, agreementId, referenceCode, status: 'pending_signatures' as AgreementStatus};
}

export async function rejectInvitationProposal(
  db: MapleDatabase,
  invitationId: string,
  reason: string,
  actor: {id: string; handle: string},
) {
  const inv = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM maple_partnership_invitations WHERE id = $1`,
    [invitationId],
  );
  if (!inv) return {ok: false as const, status: 404, error: 'Invitation not found.'};
  const now = nowIso();
  const cleanReason = sanitizeText(reason, 1000) || 'Declined after Maple review.';
  await db.execute(
    `UPDATE maple_partnership_invitations SET status = 'rejected', updated_at = $1 WHERE id = $2`,
    [now, invitationId],
  );
  await db.execute(
    `UPDATE maple_partnership_proposals SET status = 'rejected', rejected_at = $1, rejection_reason = $2, updated_at = $1 WHERE invitation_id = $3`,
    [now, cleanReason, invitationId],
  );
  await recordPartnershipAudit(db, {
    organizationId: String(inv.organization_id),
    invitationId,
    actorSide: 'maple',
    actorUserId: actor.id,
    actorName: actor.handle,
    action: 'proposal_rejected_by_maple',
    targetType: 'invitation',
    targetId: invitationId,
    summary: `Maple rejected invitation ${String(inv.reference_code)}.`,
  });
  return {ok: true as const, status: 'rejected' as const};
}

export async function recordAgreementAcceptanceAndMaybeActivate(
  db: MapleDatabase,
  config: ServerConfig,
  params: {
    agreementId: string;
    partyRole: 'maple' | 'partner';
    signerName: string;
    signerTitle: string;
    signerEmail: string;
    signatureMethod: 'formal_acceptance' | 'executed_document';
    acknowledgementText: string;
    actorUserId?: string | null;
    ip?: string | null;
    expectedOrganizationId?: string;
  },
) {
  const agreement = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM maple_partnership_agreements WHERE id = $1`,
    [params.agreementId],
  );
  if (!agreement) return {ok: false as const, status: 404, error: 'Agreement not found.'};
  if (
    params.expectedOrganizationId &&
    String(agreement.organization_id) !== params.expectedOrganizationId
  ) {
    return {ok: false as const, status: 403, error: 'Forbidden: agreement does not belong to this organization.'};
  }
  if (agreement.status === 'superseded' || agreement.status === 'terminated') {
    return {ok: false as const, status: 400, error: 'This agreement is no longer active for acceptance.'};
  }

  const signerName = sanitizeSingleLine(params.signerName, 120);
  const signerTitle = sanitizeSingleLine(params.signerTitle, 120);
  const signerEmail = sanitizeSingleLine(params.signerEmail, 160);
  if (!signerName || !signerTitle || !signerEmail || !signerEmail.includes('@')) {
    return {ok: false as const, status: 400, error: 'Signer name, title, and valid email are required.'};
  }

  const now = nowIso();
  const orgId = String(agreement.organization_id);
  const invitationId = String(agreement.invitation_id);

  await db.execute(
    `INSERT INTO maple_partnership_agreement_acceptances
     (id, agreement_id, organization_id, party_role, accepted_by_user_id, signer_name, signer_title, signer_email, signature_method, agreement_version, acknowledgement_text, ip_hash, accepted_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     ON CONFLICT (agreement_id, party_role) DO UPDATE SET
       signer_name = excluded.signer_name,
       signer_title = excluded.signer_title,
       signer_email = excluded.signer_email,
       signature_method = excluded.signature_method,
       acknowledgement_text = excluded.acknowledgement_text,
       ip_hash = excluded.ip_hash,
       accepted_at = excluded.accepted_at`,
    [
      makeId('mp_acc'),
      params.agreementId,
      orgId,
      params.partyRole,
      params.actorUserId ?? null,
      signerName,
      signerTitle,
      signerEmail,
      params.signatureMethod,
      Number(agreement.proposal_version ?? 1),
      sanitizeText(params.acknowledgementText, 800) ||
        'I acknowledge this agreement version and confirm authority to accept on behalf of my party.',
      hashIpAddress(params.ip, config.sessionSecret),
      now,
    ],
  );

  const acceptances = await db.queryAll<{party_role: string}>(
    `SELECT party_role FROM maple_partnership_agreement_acceptances WHERE agreement_id = $1`,
    [params.agreementId],
  );
  const roles = new Set(acceptances.map((a) => a.party_role));
  const bothComplete = roles.has('maple') && roles.has('partner');

  let activatedPartnershipId: string | null = null;
  if (bothComplete) {
    const inv = await db.queryOne<Record<string, unknown>>(
      `SELECT * FROM maple_partnership_invitations WHERE id = $1`,
      [invitationId],
    );
    const gate = canActivatePartnership({
      proposalAcceptedByPartner: Boolean(inv?.partner_accepted_at || roles.has('partner')),
      mapleApproved: Boolean(agreement.maple_approved_at),
      agreementCompleted: true,
      invitationStatus: String(inv?.status ?? 'pending') as PartnershipInvitationStatus,
    });

    await db.execute(
      `UPDATE maple_partnership_agreements SET status = 'completed', completed_at = $1, updated_at = $1 WHERE id = $2`,
      [now, params.agreementId],
    );

    if (gate.allowed && inv) {
      await db.execute(
        `UPDATE maple_partnership_invitations SET status = 'accepted', partner_accepted_at = COALESCE(partner_accepted_at, $1), updated_at = $1 WHERE id = $2`,
        [now, invitationId],
      );
      await db.execute(
        `UPDATE maple_partnership_organizations SET status = 'active', updated_at = $1 WHERE id = $2`,
        [now, orgId],
      );

      const existingActive = await db.queryOne<{id: string}>(
        `SELECT id FROM maple_partnership_active WHERE organization_id = $1`,
        [orgId],
      );
      activatedPartnershipId = existingActive?.id ?? makeId('mp_act');
      const org = await db.queryOne<{assigned_rep_user_id: string | null; assigned_rep_handle: string | null; summary: string}>(
        `SELECT assigned_rep_user_id, assigned_rep_handle, summary FROM maple_partnership_organizations WHERE id = $1`,
        [orgId],
      );
      await db.execute(
        `INSERT INTO maple_partnership_active
         (id, organization_id, invitation_id, agreement_id, partnership_level, status, start_date, renewal_date, responsible_rep_user_id, responsible_rep_handle, summary, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, 'active', $6, $7, $8, $9, $10, $11, $12)
         ON CONFLICT (organization_id) DO UPDATE SET
           agreement_id = excluded.agreement_id,
           partnership_level = excluded.partnership_level,
           status = 'active',
           renewal_date = excluded.renewal_date,
           updated_at = excluded.updated_at`,
        [
          activatedPartnershipId,
          orgId,
          invitationId,
          params.agreementId,
          String(inv.partnership_level),
          String(agreement.effective_date || now.slice(0, 10)),
          (agreement.renewal_date as string | null) ?? null,
          org?.assigned_rep_user_id ?? null,
          org?.assigned_rep_handle ?? null,
          org?.summary ?? '',
          now,
          now,
        ],
      );
      await createPartnershipNotification(db, {
        organizationId: orgId,
        recipientSide: 'partner',
        title: 'Partnership Activated',
        body: 'Both parties have completed the agreement. Your private Partner Workspace is now active.',
        linkPath: '/partnerships/workspace',
      });
    }
  }

  await recordPartnershipAudit(db, {
    organizationId: orgId,
    invitationId,
    actorSide: params.partyRole,
    actorUserId: params.actorUserId ?? null,
    actorName: signerName,
    action: bothComplete ? 'agreement_completed_and_activated' : 'agreement_party_accepted',
    targetType: 'agreement',
    targetId: params.agreementId,
    summary: bothComplete
      ? `Both parties completed agreement ${String(agreement.reference_code)}. Partnership activated.`
      : `${params.partyRole === 'maple' ? 'Maple' : 'Partner'} recorded formal acceptance for agreement ${String(agreement.reference_code)}.`,
  });

  return {
    ok: true as const,
    agreementCompleted: bothComplete,
    activePartnershipId: activatedPartnershipId,
  };
}

// ── Active Partner Workspace ────────────────────────────────────────────────
export async function getActiveWorkspaceData(
  db: MapleDatabase,
  organizationId: string,
  options: {includeConfidential?: boolean} = {includeConfidential: false},
) {
  const [org, active, agreements, deliverables, docs, updates, messages, supportRequests, auditLogs] =
    await Promise.all([
      db.queryOne<Record<string, unknown>>(`SELECT * FROM maple_partnership_organizations WHERE id = $1`, [organizationId]),
      db.queryOne<Record<string, unknown>>(`SELECT * FROM maple_partnership_active WHERE organization_id = $1`, [organizationId]),
      db.queryAll<Record<string, unknown>>(
        `SELECT * FROM maple_partnership_agreements WHERE organization_id = $1 ORDER BY created_at DESC`,
        [organizationId],
      ),
      db.queryAll<Record<string, unknown>>(
        `SELECT * FROM maple_partnership_deliverables WHERE organization_id = $1 ORDER BY due_date ASC, created_at DESC`,
        [organizationId],
      ),
      db.queryAll<Record<string, unknown>>(
        options.includeConfidential
          ? `SELECT id, organization_id, title, file_name, mime_type, size_bytes, visibility, uploaded_by_side, uploaded_by_name, created_at FROM maple_partnership_documents WHERE organization_id = $1 ORDER BY created_at DESC`
          : `SELECT id, organization_id, title, file_name, mime_type, size_bytes, visibility, uploaded_by_side, uploaded_by_name, created_at FROM maple_partnership_documents WHERE organization_id = $1 AND visibility = 'shared' ORDER BY created_at DESC`,
        [organizationId],
      ),
      db.queryAll<Record<string, unknown>>(
        `SELECT * FROM maple_partnership_updates WHERE organization_id = $1 ORDER BY created_at DESC`,
        [organizationId],
      ),
      db.queryAll<Record<string, unknown>>(
        `SELECT * FROM maple_partnership_messages WHERE organization_id = $1 ORDER BY created_at ASC`,
        [organizationId],
      ),
      db.queryAll<Record<string, unknown>>(
        `SELECT * FROM maple_partnership_support_requests WHERE organization_id = $1 ORDER BY created_at DESC`,
        [organizationId],
      ),
      db.queryAll<Record<string, unknown>>(
        `SELECT id, actor_side, actor_name, action, target_type, summary, created_at FROM maple_partnership_audit_logs WHERE organization_id = $1 ORDER BY created_at DESC LIMIT 80`,
        [organizationId],
      ),
    ]);

  if (!org) return null;

  return {
    organization: mapOrgRow(org),
    activePartnership: active
      ? {
          id: String(active.id),
          organizationId: String(active.organization_id),
          agreementId: String(active.agreement_id),
          partnershipLevel: String(active.partnership_level) as PartnershipLevel,
          partnershipLevelLabel: getPartnershipLevelLabel(String(active.partnership_level)),
          status: String(active.status) as ActivePartnershipStatus,
          startDate: String(active.start_date),
          renewalDate: (active.renewal_date as string | null) ?? null,
          responsibleRepHandle: (active.responsible_rep_handle as string | null) ?? null,
          summary: String(active.summary ?? ''),
          createdAtIso: String(active.created_at),
        }
      : null,
    agreements: agreements.map((a) => ({
      id: String(a.id),
      referenceCode: String(a.reference_code),
      proposalVersion: Number(a.proposal_version),
      title: String(a.title),
      termsBody: String(a.terms_body),
      signingMode: String(a.signing_mode),
      status: String(a.status),
      effectiveDate: (a.effective_date as string | null) ?? null,
      renewalDate: (a.renewal_date as string | null) ?? null,
      terminationNoticeDays: Number(a.termination_notice_days ?? 30),
      completedAtIso: (a.completed_at as string | null) ?? null,
    })),
    deliverables: deliverables.map((d) => ({
      id: String(d.id),
      organizationId: String(d.organization_id),
      ownerSide: String(d.owner_side) as DeliverableOwnerSide,
      title: String(d.title),
      description: String(d.description ?? ''),
      status: String(d.status) as DeliverableStatus,
      dueDate: (d.due_date as string | null) ?? null,
      completionNote: (d.completion_note as string | null) ?? null,
      completedAtIso: (d.completed_at as string | null) ?? null,
      completedByName: (d.completed_by_name as string | null) ?? null,
      createdAtIso: String(d.created_at),
    })),
    documents: docs.map((d) => ({
      id: String(d.id),
      organizationId: String(d.organization_id),
      title: String(d.title),
      fileName: String(d.file_name),
      mimeType: String(d.mime_type),
      sizeBytes: Number(d.size_bytes ?? 0),
      visibility: String(d.visibility) as DocumentVisibility,
      uploadedBySide: String(d.uploaded_by_side),
      uploadedByName: String(d.uploaded_by_name),
      createdAtIso: String(d.created_at),
    })),
    updates: updates.map((u) => ({
      id: String(u.id),
      title: String(u.title),
      body: String(u.body),
      category: String(u.category ?? 'update'),
      authorName: String(u.author_name),
      createdAtIso: String(u.created_at),
    })),
    messages: messages.map((m) => ({
      id: String(m.id),
      senderSide: String(m.sender_side),
      senderName: String(m.sender_name),
      body: String(m.body),
      createdAtIso: String(m.created_at),
    })),
    supportRequests: supportRequests.map((s) => ({
      id: String(s.id),
      subject: String(s.subject),
      category: String(s.category ?? 'general'),
      body: String(s.body),
      status: String(s.status ?? 'open'),
      createdByName: String(s.created_by_name),
      resolutionNote: (s.resolution_note as string | null) ?? null,
      createdAtIso: String(s.created_at),
    })),
    activity: auditLogs.map((a) => ({
      id: String(a.id),
      actorSide: String(a.actor_side),
      actorName: String(a.actor_name),
      action: String(a.action),
      targetType: String(a.target_type),
      summary: String(a.summary),
      createdAtIso: String(a.created_at),
    })),
  };
}

// ── Secure Document Storage (R2 with DB fallback, never arbitrary fs writes) ─
export async function savePartnershipDocument(
  db: MapleDatabase,
  r2Client: R2StorageClient | undefined,
  params: {
    organizationId: string;
    invitationId?: string | null;
    title: string;
    fileName: string;
    mimeType: string;
    contentBase64: string;
    visibility: DocumentVisibility;
    uploadedBySide: 'maple' | 'partner';
    uploadedByUserId?: string | null;
    uploadedByName: string;
  },
) {
  const mime = params.mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (!ALLOWED_UPLOAD_MIMES.has(mime)) {
    return {
      ok: false as const,
      status: 400,
      error: 'Unsupported file type. Allowed: PDF, PNG, JPEG, WebP, TXT, MD, CSV, DOCX.',
    };
  }
  const cleanBase64 = params.contentBase64.replace(/^data:[^;]+;base64,/, '').trim();
  const buf = Buffer.from(cleanBase64, 'base64');
  if (buf.length === 0 || buf.length > MAX_UPLOAD_BYTES) {
    return {ok: false as const, status: 400, error: 'File must be between 1 byte and 5 MB.'};
  }

  const safeName = sanitizeFileName(params.fileName);
  const sha256Hex = crypto.createHash('sha256').update(buf).digest('hex');
  const docId = makeId('mp_doc');
  const now = nowIso();
  const visibility: DocumentVisibility =
    params.uploadedBySide === 'partner' ? 'shared' : params.visibility === 'confidential' ? 'confidential' : 'shared';

  let storageProvider = 'db_inline';
  let storageKey: string | null = null;
  let inlineBase64: string | null = buf.toString('base64');

  if (r2Client?.configured) {
    const candidateKey = `partnerships/${params.organizationId}/${docId}-${safeName}`;
    const putRes = await r2Client.putObject({
      key: candidateKey,
      body: buf,
      contentType: mime,
      cacheControl: 'private, max-age=0, no-store',
      sha256Hex,
    });
    if (putRes.ok) {
      storageProvider = 'r2_private';
      storageKey = candidateKey;
      inlineBase64 = null;
    }
  }

  await db.execute(
    `INSERT INTO maple_partnership_documents
     (id, organization_id, invitation_id, title, file_name, mime_type, size_bytes, visibility, storage_provider, storage_key, inline_base64, sha256_hex, uploaded_by_side, uploaded_by_user_id, uploaded_by_name, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
    [
      docId,
      params.organizationId,
      params.invitationId ?? null,
      sanitizeSingleLine(params.title || safeName, 140),
      safeName,
      mime,
      buf.length,
      visibility,
      storageProvider,
      storageKey,
      inlineBase64,
      sha256Hex,
      params.uploadedBySide,
      params.uploadedByUserId ?? null,
      sanitizeSingleLine(params.uploadedByName, 120),
      now,
    ],
  );

  await recordPartnershipAudit(db, {
    organizationId: params.organizationId,
    invitationId: params.invitationId ?? null,
    actorSide: params.uploadedBySide,
    actorUserId: params.uploadedByUserId ?? null,
    actorName: params.uploadedByName,
    action: 'document_uploaded',
    targetType: 'document',
    targetId: docId,
    summary: `Uploaded ${visibility} document "${safeName}" (${buf.length} bytes).`,
  });

  return {
    ok: true as const,
    document: {
      id: docId,
      title: sanitizeSingleLine(params.title || safeName, 140),
      fileName: safeName,
      mimeType: mime,
      sizeBytes: buf.length,
      visibility,
      createdAtIso: now,
    },
  };
}

export async function readPartnershipDocumentBinary(
  db: MapleDatabase,
  r2Client: R2StorageClient | undefined,
  docId: string,
) {
  const doc = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM maple_partnership_documents WHERE id = $1`,
    [docId],
  );
  if (!doc) return null;

  let body: Buffer | null = null;
  if (doc.storage_provider === 'r2_private' && doc.storage_key && r2Client?.configured) {
    const res = await r2Client.getObject(String(doc.storage_key));
    if (res.ok) body = res.body;
  } else if (typeof doc.inline_base64 === 'string') {
    body = Buffer.from(doc.inline_base64, 'base64');
  }
  if (!body) return null;

  return {
    id: String(doc.id),
    organizationId: String(doc.organization_id),
    fileName: sanitizeFileName(String(doc.file_name)),
    mimeType: String(doc.mime_type),
    visibility: String(doc.visibility) as DocumentVisibility,
    body,
  };
}

// ── Real Database-Backed Admin Overview Metrics (zero fake stats) ───────────
export async function getPartnershipsAdminOverview(db: MapleDatabase) {
  const [invitations, orgs, orgTypes, negotiations, agreements, deliverables, active] =
    await Promise.all([
      listInvitations(db),
      db.queryAll<{org_type_slug: string; org_size: string; partnership_level: string}>(
        `SELECT org_type_slug, org_size, partnership_level FROM maple_partnership_organizations`,
      ),
      listOrgTypes(db, true),
      db.queryOne<{cnt: number | string}>(
        `SELECT COUNT(*) AS cnt FROM maple_partnership_negotiations WHERE resolution_status = 'open'`,
      ),
      db.queryOne<{cnt: number | string}>(
        `SELECT COUNT(*) AS cnt FROM maple_partnership_agreements WHERE status IN ('pending_review', 'pending_signatures')`,
      ),
      db.queryAll<{status: string}>(`SELECT status FROM maple_partnership_deliverables`),
      db.queryAll<{status: string}>(`SELECT status FROM maple_partnership_active`),
    ]);

  const byOrgTypeMap = new Map<string, number>();
  const byOrgSizeMap = new Map<string, number>();
  const byLevelMap = new Map<string, number>();
  for (const o of orgs) {
    byOrgTypeMap.set(o.org_type_slug, (byOrgTypeMap.get(o.org_type_slug) ?? 0) + 1);
    byOrgSizeMap.set(o.org_size, (byOrgSizeMap.get(o.org_size) ?? 0) + 1);
    byLevelMap.set(o.partnership_level, (byLevelMap.get(o.partnership_level) ?? 0) + 1);
  }

  const orgTypeNameMap = new Map(orgTypes.map((t) => [t.slug, t.name]));
  const delivCounts = {pending: 0, in_progress: 0, submitted: 0, completed: 0, blocked: 0};
  for (const d of deliverables) {
    if (d.status in delivCounts) {
      delivCounts[d.status as keyof typeof delivCounts] += 1;
    }
  }

  return {
    metrics: {
      totalInvitations: invitations.length,
      activePartnerships: active.filter((a) => a.status === 'active').length,
      pendingReviews: invitations.filter((i) => i.status === 'form_submitted' || i.status === 'under_review' || i.status === 'pending_approval').length,
      ongoingNegotiations: invitations.filter((i) => i.status === 'negotiating').length,
      openNegotiationItems: Number(negotiations?.cnt ?? 0),
      pendingAgreements: Number(agreements?.cnt ?? 0),
      expiredInvitations: invitations.filter((i) => i.status === 'expired').length,
      revokedInvitations: invitations.filter((i) => i.status === 'revoked').length,
      totalOrganizations: orgs.length,
    },
    byOrgType: Array.from(byOrgTypeMap.entries()).map(([slug, count]) => ({
      slug,
      name: orgTypeNameMap.get(slug) ?? slug,
      count,
    })),
    byOrgSize: PARTNERSHIP_ORG_SIZES.map((s) => ({
      size: s.id,
      label: s.label,
      count: byOrgSizeMap.get(s.id) ?? 0,
    })),
    byLevel: PARTNERSHIP_LEVELS.map((l) => ({
      level: l.id,
      label: l.label,
      count: byLevelMap.get(l.id) ?? 0,
    })),
    deliverableStatus: delivCounts,
  };
}
