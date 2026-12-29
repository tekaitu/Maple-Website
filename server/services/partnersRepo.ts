import crypto from 'node:crypto';
import type {MapleDatabase, SqlExecutor} from '../db/client.ts';
import {
  ensureMinecraftEntitlementRow,
} from './accountRepo.ts';
import {
  grantEntitlement,
  recordBadgeOwnershipHistory,
  revokeEntitlementById,
} from './entitlementsRepo.ts';
import {normalizeMinecraftUuid} from './minecraftOAuth.ts';
import {decryptSensitiveText, encryptSensitiveText} from '../utils/crypto.ts';

export type PartnerServerStatus = 'draft' | 'published' | 'archived';
export type PartnerBadgePolicy = 'none' | 'first_join' | 'min_visits' | 'only_while_active';
export type PartnerPluginEventType = 'player_join' | 'player_quit' | 'heartbeat' | 'badge_sync';

export interface PartnerServerDto {
  id: string;
  slug: string;
  name: string;
  logoUrl: string | null;
  description: string;
  minecraftAddress: string;
  category: string;
  websiteUrl: string | null;
  discordInvite: string | null;
  status: PartnerServerStatus;
  isFeatured: boolean;
  displayPriority: number;
  partnerBadgeId: string | null;
  partnerBadgeName?: string | null;
  badgePolicy: PartnerBadgePolicy;
  badgeMinVisits: number;
  revokeBadgeWhenInactive: boolean;
  createdByUserId: string | null;
  archivedAtIso: string | null;
  createdAtIso: string;
  updatedAtIso: string;
  address?: string;
  featured?: boolean;
  discordUrl?: string | null;
  tags?: string[];
  iconUrl?: string | null;
  bannerUrl?: string | null;
  partnerTag?: string | null;
  rewardBadgeId?: string | null;
}

export interface PartnerIntegrationDto {
  id: string;
  partnerServerId: string;
  label: string;
  keyId: string;
  secretPreview: string;
  allowedScopes: string[];
  isEnabled: boolean;
  lastUsedAtIso: string | null;
  lastEventId: string | null;
  createdByUserId: string | null;
  createdByHandle: string | null;
  revokedAtIso: string | null;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface PartnerIntegrationEventDto {
  id: string;
  partnerServerId: string;
  integrationId: string | null;
  eventId: string;
  eventType: PartnerPluginEventType;
  minecraftUuid: string | null;
  minecraftUsername: string | null;
  eventTimestampIso: string;
  processingResult: string;
  badgeGrantedId: string | null;
  sourceIp: string | null;
  createdAtIso: string;
}

export type PartnerCampaignMode = 'cumulative' | 'continuous';
export type PartnerCampaignStatus = 'active' | 'paused' | 'extended' | 'ended';

export interface PlayerPartnerParticipationDto {
  partnerServerId: string;
  partnerServerName: string;
  partnerServerSlug: string;
  visitCount: number;
  firstJoinedAtIso: string;
  lastJoinedAtIso: string;
  badgeGrantedAtIso: string | null;
}

export interface PartnerCampaignDto {
  id: string;
  partnerServerId: string;
  partnerServerName?: string | null;
  badgeId: string;
  badgeName?: string | null;
  badgeColorHex?: string | null;
  badgeIconKey?: string | null;
  name: string;
  description: string;
  startsAtIso: string;
  endsAtIso: string;
  requiredPlaytimeMinutes: number;
  playtimeMode: PartnerCampaignMode;
  minSeparateVisits: number;
  status: PartnerCampaignStatus;
  effectiveStatus: 'scheduled' | PartnerCampaignStatus;
  isLive: boolean;
  retainAfterEnd: boolean;
  createdByUserId: string | null;
  updatedByUserId: string | null;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface PartnerCampaignProgressDto {
  partnerServerId: string;
  partnerServerName?: string | null;
  campaignId: string;
  campaignName?: string | null;
  badgeId?: string | null;
  badgeName?: string | null;
  minecraftUuid: string;
  lastUsername: string | null;
  eligibleSecondsTotal: number;
  maxContinuousSeconds: number;
  requiredSeconds: number;
  playtimeMode: PartnerCampaignMode;
  separateVisitCount: number;
  minSeparateVisits: number;
  visitDates: string[];
  eligibleUnlocked: boolean;
  badgeGrantedAtIso: string | null;
  entitlementGrantId: string | null;
  percentComplete: number;
  updatedAtIso: string;
}

interface RawPartnerServerRow extends Record<string, unknown> {
  id: string;
  slug: string;
  name: string;
  logo_url: string | null;
  description: string;
  minecraft_address: string;
  category: string;
  website_url: string | null;
  discord_invite: string | null;
  status: PartnerServerStatus;
  is_featured: number | boolean;
  display_priority: number;
  partner_badge_id: string | null;
  partner_badge_name?: string | null;
  badge_policy: PartnerBadgePolicy;
  badge_min_visits: number;
  revoke_badge_when_inactive: number | boolean;
  created_by_user_id: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

interface RawPartnerIntegrationRow extends Record<string, unknown> {
  id: string;
  partner_server_id: string;
  label: string;
  key_id: string;
  secret_ciphertext: string;
  secret_preview: string;
  allowed_scopes_json: string;
  is_enabled: number | boolean;
  last_used_at: string | null;
  last_event_id: string | null;
  created_by_user_id: string | null;
  created_by_handle: string | null;
  revoked_at: string | null;
  revoked_by_user_id: string | null;
  created_at: string;
  updated_at: string;
}

function toBool(v: unknown): boolean {
  return v === true || v === 1 || v === '1';
}

function sanitizeOptionalUrl(raw: string | null | undefined, allowRelative = false): string | null | 'INVALID' {
  if (raw === undefined || raw === null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (allowRelative && trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed.slice(0, 500);
  }
  try {
    const u = new URL(trimmed);
    if (u.protocol === 'https:' || u.protocol === 'http:') {
      return trimmed.slice(0, 500);
    }
    return 'INVALID';
  } catch {
    return 'INVALID';
  }
}

function slugifyPartnerName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function mapPartnerServerRow(row: RawPartnerServerRow): PartnerServerDto {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    logoUrl: row.logo_url ?? null,
    description: row.description ?? '',
    minecraftAddress: row.minecraft_address,
    category: row.category || 'community',
    websiteUrl: row.website_url ?? null,
    discordInvite: row.discord_invite ?? null,
    status: row.status,
    isFeatured: toBool(row.is_featured),
    displayPriority: Number(row.display_priority ?? 100),
    partnerBadgeId: row.partner_badge_id ?? null,
    ...(row.partner_badge_name !== undefined ? {partnerBadgeName: row.partner_badge_name ?? null} : {}),
    badgePolicy: row.badge_policy ?? 'first_join',
    badgeMinVisits: Number(row.badge_min_visits ?? 1),
    revokeBadgeWhenInactive: toBool(row.revoke_badge_when_inactive),
    createdByUserId: row.created_by_user_id ?? null,
    archivedAtIso: row.archived_at ?? null,
    createdAtIso: row.created_at,
    updatedAtIso: row.updated_at,
  };
}

function parseScopes(rawJson: string): string[] {
  try {
    const parsed = JSON.parse(rawJson) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
    }
  } catch {
    // ignore
  }
  return ['join_event', 'badge_eligibility'];
}

function mapPartnerIntegrationRow(row: RawPartnerIntegrationRow): PartnerIntegrationDto {
  return {
    id: row.id,
    partnerServerId: row.partner_server_id,
    label: row.label,
    keyId: row.key_id,
    secretPreview: row.secret_preview,
    allowedScopes: parseScopes(row.allowed_scopes_json),
    isEnabled: toBool(row.is_enabled),
    lastUsedAtIso: row.last_used_at ?? null,
    lastEventId: row.last_event_id ?? null,
    createdByUserId: row.created_by_user_id ?? null,
    createdByHandle: row.created_by_handle ?? null,
    revokedAtIso: row.revoked_at ?? null,
    createdAtIso: row.created_at,
    updatedAtIso: row.updated_at,
  };
}

export async function listPartnerServers(
  db: SqlExecutor,
  options: {
    status?: PartnerServerStatus | 'all';
    includeArchived?: boolean;
    featuredOnly?: boolean;
    category?: string;
  } = {},
): Promise<PartnerServerDto[]> {
  const rows = await db.queryAll<RawPartnerServerRow>(
    `SELECT ps.*, bc.name AS partner_badge_name
     FROM partner_servers ps
     LEFT JOIN maple_badge_catalog bc ON bc.id = ps.partner_badge_id
     ORDER BY ps.is_featured DESC, ps.display_priority ASC, ps.name ASC`,
  );

  return rows
    .map(mapPartnerServerRow)
    .filter((s) => {
      if (options.status && options.status !== 'all' && s.status !== options.status) return false;
      if (!options.includeArchived && options.status !== 'archived' && s.status === 'archived') {
        return false;
      }
      if (options.featuredOnly && !s.isFeatured) return false;
      if (options.category && options.category !== 'all' && s.category !== options.category) {
        return false;
      }
      return true;
    });
}

export async function getPartnerServerById(
  db: SqlExecutor,
  idOrSlug: string,
): Promise<PartnerServerDto | null> {
  const clean = idOrSlug.trim();
  if (!clean) return null;
  const row = await db.queryOne<RawPartnerServerRow>(
    `SELECT ps.*, bc.name AS partner_badge_name
     FROM partner_servers ps
     LEFT JOIN maple_badge_catalog bc ON bc.id = ps.partner_badge_id
     WHERE ps.id = $1 OR ps.slug = $2
     LIMIT 1`,
    [clean, clean.toLowerCase()],
  );
  return row ? mapPartnerServerRow(row) : null;
}

export async function insertPartnerAdminAuditLog(
  exec: SqlExecutor,
  params: {
    actorUserId: string | null;
    actorHandle: string | null;
    targetId: string;
    targetLabel: string;
    actionType: string;
    reason: string;
    nowIso?: string;
  },
): Promise<void> {
  const nowIso = params.nowIso ?? new Date().toISOString();
  await exec.execute(
    `INSERT INTO admin_audit_logs (
       id, actor_user_id, actor_handle, target_user_id, target_handle,
       action_type, previous_balance, amount_removed, new_balance, reason, created_at
     ) VALUES ($1, $2, $3, $4, $5, $6, 0, 0, 0, $7, $8)`,
    [
      `paud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
      params.actorUserId ?? 'system',
      params.actorHandle ?? 'Staff',
      params.targetId,
      params.targetLabel.slice(0, 120),
      params.actionType,
      params.reason.slice(0, 400),
      nowIso,
    ],
  );
}

export async function createPartnerServer(
  db: MapleDatabase,
  input: {
    name: string;
    slug?: string;
    logoUrl?: string | null;
    description?: string;
    minecraftAddress: string;
    category?: string;
    websiteUrl?: string | null;
    discordInvite?: string | null;
    status?: PartnerServerStatus;
    isFeatured?: boolean;
    displayPriority?: number;
    partnerBadgeId?: string | null;
    badgePolicy?: PartnerBadgePolicy;
    badgeMinVisits?: number;
    revokeBadgeWhenInactive?: boolean;
  },
  actorUserId: string | null,
  actorHandle: string | null = null,
): Promise<{ok: true; server: PartnerServerDto} | {ok: false; status: number; error: string}> {
  const name = input.name.trim().slice(0, 80);
  if (name.length < 2) {
    return {ok: false, status: 400, error: 'Partner server name must be at least 2 characters.'};
  }
  const minecraftAddress = input.minecraftAddress.trim().slice(0, 120);
  if (minecraftAddress.length < 3 || /\s/.test(minecraftAddress)) {
    return {ok: false, status: 400, error: 'Valid Minecraft server address / hostname is required.'};
  }
  const slug = slugifyPartnerName(input.slug || name);
  if (slug.length < 2) {
    return {ok: false, status: 400, error: 'Valid partner server slug is required.'};
  }

  const logoUrl = sanitizeOptionalUrl(input.logoUrl, true);
  if (logoUrl === 'INVALID') return {ok: false, status: 400, error: 'Invalid logoUrl.'};
  const websiteUrl = sanitizeOptionalUrl(input.websiteUrl, false);
  if (websiteUrl === 'INVALID') return {ok: false, status: 400, error: 'Invalid websiteUrl.'};
  const discordInvite = sanitizeOptionalUrl(input.discordInvite, false);
  if (discordInvite === 'INVALID') return {ok: false, status: 400, error: 'Invalid discordInvite URL.'};

  const partnerBadgeId = input.partnerBadgeId?.trim() || null;
  if (partnerBadgeId) {
    const badgeExists = await db.queryOne<{
      id: string;
      is_active?: number | boolean;
      is_archived?: number | boolean;
      is_published?: number | boolean;
    }>(
      `SELECT id, is_active, is_archived, is_published FROM maple_badge_catalog WHERE id = $1`,
      [partnerBadgeId],
    );
    if (
      !badgeExists ||
      !toBool(badgeExists.is_active) ||
      toBool(badgeExists.is_archived) ||
      !toBool(badgeExists.is_published ?? true)
    ) {
      return {
        ok: false,
        status: 400,
        error: `Partner badge "${partnerBadgeId}" must exist, be published, and be active.`,
      };
    }
  }

  const existingSlug = await db.queryOne<{id: string}>(
    `SELECT id FROM partner_servers WHERE slug = $1 LIMIT 1`,
    [slug],
  );
  if (existingSlug) {
    return {ok: false, status: 409, error: `A partner server with slug "${slug}" already exists.`};
  }

  const status: PartnerServerStatus =
    input.status === 'published' || input.status === 'archived' ? input.status : 'draft';
  const badgePolicy: PartnerBadgePolicy =
    input.badgePolicy === 'none' ||
    input.badgePolicy === 'first_join' ||
    input.badgePolicy === 'min_visits' ||
    input.badgePolicy === 'only_while_active'
      ? input.badgePolicy
      : 'first_join';

  const id = `psrv_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const nowIso = new Date().toISOString();

  await db.execute(
    `INSERT INTO partner_servers (
       id, slug, name, logo_url, description, minecraft_address, category,
       website_url, discord_invite, status, is_featured, display_priority,
       partner_badge_id, badge_policy, badge_min_visits, revoke_badge_when_inactive,
       created_by_user_id, archived_at, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $19)`,
    [
      id,
      slug,
      name,
      logoUrl,
      (input.description ?? '').trim().slice(0, 600),
      minecraftAddress,
      (input.category ?? 'community').trim().toLowerCase().slice(0, 40) || 'community',
      websiteUrl,
      discordInvite,
      status,
      input.isFeatured ? 1 : 0,
      Math.max(1, Math.min(9999, Math.round(Number(input.displayPriority ?? 100)))),
      partnerBadgeId,
      badgePolicy,
      Math.max(1, Math.min(1000, Math.round(Number(input.badgeMinVisits ?? 1)))),
      input.revokeBadgeWhenInactive ? 1 : 0,
      actorUserId,
      status === 'archived' ? nowIso : null,
      nowIso,
    ],
  );

  const created = await getPartnerServerById(db, id);
  await insertPartnerAdminAuditLog(db, {
    actorUserId,
    actorHandle,
    targetId: id,
    targetLabel: name,
    actionType: 'partner_server_created',
    reason: `Created partner server ${name} (${slug}) with status=${status}`,
    nowIso,
  }).catch(() => null);
  return {ok: true, server: created!};
}

export async function updatePartnerServer(
  db: MapleDatabase,
  serverId: string,
  patch: {
    name?: string;
    logoUrl?: string | null;
    description?: string;
    minecraftAddress?: string;
    category?: string;
    websiteUrl?: string | null;
    discordInvite?: string | null;
    status?: PartnerServerStatus;
    isFeatured?: boolean;
    displayPriority?: number;
    partnerBadgeId?: string | null;
    badgePolicy?: PartnerBadgePolicy;
    badgeMinVisits?: number;
    revokeBadgeWhenInactive?: boolean;
  },
  actor: {actorUserId?: string | null; actorHandle?: string | null} = {},
): Promise<{ok: true; server: PartnerServerDto} | {ok: false; status: number; error: string}> {
  const existing = await getPartnerServerById(db, serverId);
  if (!existing) {
    return {ok: false, status: 404, error: 'Partner server not found.'};
  }

  const name = patch.name !== undefined ? patch.name.trim().slice(0, 80) : existing.name;
  if (name.length < 2) {
    return {ok: false, status: 400, error: 'Partner server name must be at least 2 characters.'};
  }
  const minecraftAddress =
    patch.minecraftAddress !== undefined
      ? patch.minecraftAddress.trim().slice(0, 120)
      : existing.minecraftAddress;
  if (minecraftAddress.length < 3 || /\s/.test(minecraftAddress)) {
    return {ok: false, status: 400, error: 'Invalid Minecraft server address.'};
  }

  const logoUrl =
    patch.logoUrl !== undefined ? sanitizeOptionalUrl(patch.logoUrl, true) : existing.logoUrl;
  if (logoUrl === 'INVALID') return {ok: false, status: 400, error: 'Invalid logoUrl.'};
  const websiteUrl =
    patch.websiteUrl !== undefined
      ? sanitizeOptionalUrl(patch.websiteUrl, false)
      : existing.websiteUrl;
  if (websiteUrl === 'INVALID') return {ok: false, status: 400, error: 'Invalid websiteUrl.'};
  const discordInvite =
    patch.discordInvite !== undefined
      ? sanitizeOptionalUrl(patch.discordInvite, false)
      : existing.discordInvite;
  if (discordInvite === 'INVALID') return {ok: false, status: 400, error: 'Invalid discordInvite URL.'};

  const partnerBadgeId =
    patch.partnerBadgeId !== undefined
      ? patch.partnerBadgeId?.trim() || null
      : existing.partnerBadgeId;
  if (partnerBadgeId) {
    const badgeExists = await db.queryOne<{
      id: string;
      is_active?: number | boolean;
      is_archived?: number | boolean;
      is_published?: number | boolean;
    }>(
      `SELECT id, is_active, is_archived, is_published FROM maple_badge_catalog WHERE id = $1`,
      [partnerBadgeId],
    );
    if (
      !badgeExists ||
      !toBool(badgeExists.is_active) ||
      toBool(badgeExists.is_archived) ||
      !toBool(badgeExists.is_published ?? true)
    ) {
      return {
        ok: false,
        status: 400,
        error: `Partner badge "${partnerBadgeId}" must exist, be published, and be active.`,
      };
    }
  }

  const status: PartnerServerStatus =
    patch.status === 'draft' || patch.status === 'published' || patch.status === 'archived'
      ? patch.status
      : existing.status;
  const badgePolicy: PartnerBadgePolicy =
    patch.badgePolicy === 'none' ||
    patch.badgePolicy === 'first_join' ||
    patch.badgePolicy === 'min_visits' ||
    patch.badgePolicy === 'only_while_active'
      ? patch.badgePolicy
      : existing.badgePolicy;

  const nowIso = new Date().toISOString();
  const archivedAt =
    status === 'archived' ? existing.archivedAtIso ?? nowIso : null;

  await db.execute(
    `UPDATE partner_servers
     SET name = $1,
         logo_url = $2,
         description = $3,
         minecraft_address = $4,
         category = $5,
         website_url = $6,
         discord_invite = $7,
         status = $8,
         is_featured = $9,
         display_priority = $10,
         partner_badge_id = $11,
         badge_policy = $12,
         badge_min_visits = $13,
         revoke_badge_when_inactive = $14,
         archived_at = $15,
         updated_at = $16
     WHERE id = $17`,
    [
      name,
      logoUrl,
      patch.description !== undefined
        ? patch.description.trim().slice(0, 600)
        : existing.description,
      minecraftAddress,
      patch.category !== undefined
        ? patch.category.trim().toLowerCase().slice(0, 40) || 'community'
        : existing.category,
      websiteUrl,
      discordInvite,
      status,
      (patch.isFeatured ?? existing.isFeatured) ? 1 : 0,
      Math.max(1, Math.min(9999, Math.round(Number(patch.displayPriority ?? existing.displayPriority)))),
      partnerBadgeId,
      badgePolicy,
      Math.max(1, Math.min(1000, Math.round(Number(patch.badgeMinVisits ?? existing.badgeMinVisits)))),
      (patch.revokeBadgeWhenInactive ?? existing.revokeBadgeWhenInactive) ? 1 : 0,
      archivedAt,
      nowIso,
      existing.id,
    ],
  );

  const updated = await getPartnerServerById(db, existing.id);
  await insertPartnerAdminAuditLog(db, {
    actorUserId: actor.actorUserId ?? null,
    actorHandle: actor.actorHandle ?? null,
    targetId: existing.id,
    targetLabel: updated?.name ?? existing.name,
    actionType: 'partner_server_updated',
    reason: `Updated partner server ${existing.slug} (status=${status})`,
    nowIso,
  }).catch(() => null);
  return {ok: true, server: updated!};
}

export async function archivePartnerServer(
  db: MapleDatabase,
  serverId: string,
  archive: boolean,
  actor: {actorUserId?: string | null; actorHandle?: string | null} = {},
): Promise<{ok: true; server: PartnerServerDto} | {ok: false; status: number; error: string}> {
  return updatePartnerServer(
    db,
    serverId,
    {
      status: archive ? 'archived' : 'draft',
    },
    actor,
  );
}

export async function deletePartnerServer(
  db: MapleDatabase,
  serverId: string,
): Promise<{ok: true} | {ok: false; status: number; error: string}> {
  const existing = await getPartnerServerById(db, serverId);
  if (!existing) {
    return {ok: false, status: 404, error: 'Partner server not found.'};
  }
  await db.execute(`DELETE FROM partner_servers WHERE id = $1`, [existing.id]);
  return {ok: true};
}

export async function listPartnerIntegrations(
  db: MapleDatabase,
  partnerServerId: string,
): Promise<PartnerIntegrationDto[]> {
  const rows = await db.queryAll<RawPartnerIntegrationRow>(
    `SELECT * FROM partner_server_integrations
     WHERE partner_server_id = $1
     ORDER BY created_at DESC`,
    [partnerServerId.trim()],
  );
  return rows.map(mapPartnerIntegrationRow);
}

export async function createPartnerIntegration(
  db: MapleDatabase,
  encryptionSecret: string,
  input: {
    partnerServerId: string;
    label?: string;
    allowedScopes?: string[];
    actorUserId: string | null;
    actorHandle: string | null;
  },
): Promise<
  | {ok: true; integration: PartnerIntegrationDto; plaintextSecret: string}
  | {ok: false; status: number; error: string}
> {
  const server = await getPartnerServerById(db, input.partnerServerId);
  if (!server) {
    return {ok: false, status: 404, error: 'Partner server not found.'};
  }

  const id = `psint_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const keyId = `mpsi_${crypto.randomBytes(10).toString('hex')}`;
  const plaintextSecret = `mpsk_${crypto.randomBytes(24).toString('hex')}`;
  const secretCiphertext = encryptSensitiveText(plaintextSecret, encryptionSecret);
  const secretPreview = `••••••••${plaintextSecret.slice(-4)}`;
  const label = (input.label ?? 'Primary Plugin Key').trim().slice(0, 80) || 'Primary Plugin Key';
  const scopes =
    input.allowedScopes && input.allowedScopes.length > 0
      ? input.allowedScopes.slice(0, 10)
      : ['join_event', 'badge_eligibility'];
  const nowIso = new Date().toISOString();

  await db.execute(
    `INSERT INTO partner_server_integrations (
       id, partner_server_id, label, key_id, secret_ciphertext, secret_preview,
       allowed_scopes_json, is_enabled, last_used_at, last_event_id,
       created_by_user_id, created_by_handle, revoked_at, revoked_by_user_id, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, 1, NULL, NULL, $8, $9, NULL, NULL, $10, $10)`,
    [
      id,
      server.id,
      label,
      keyId,
      secretCiphertext,
      secretPreview,
      JSON.stringify(scopes),
      input.actorUserId,
      input.actorHandle,
      nowIso,
    ],
  );

  const row = await db.queryOne<RawPartnerIntegrationRow>(
    `SELECT * FROM partner_server_integrations WHERE id = $1`,
    [id],
  );
  await insertPartnerAdminAuditLog(db, {
    actorUserId: input.actorUserId,
    actorHandle: input.actorHandle,
    targetId: server.id,
    targetLabel: server.name,
    actionType: 'partner_integration_created',
    reason: `Created integration key ${keyId} (${label})`,
    nowIso,
  }).catch(() => null);
  return {
    ok: true,
    integration: mapPartnerIntegrationRow(row!),
    plaintextSecret,
  };
}

export async function rotatePartnerIntegrationSecret(
  db: MapleDatabase,
  encryptionSecret: string,
  partnerServerId: string,
  integrationId: string,
  actor: {actorUserId?: string | null; actorHandle?: string | null} = {},
): Promise<
  | {ok: true; integration: PartnerIntegrationDto; plaintextSecret: string}
  | {ok: false; status: number; error: string}
> {
  const existing = await db.queryOne<RawPartnerIntegrationRow>(
    `SELECT * FROM partner_server_integrations WHERE id = $1 AND partner_server_id = $2 LIMIT 1`,
    [integrationId.trim(), partnerServerId.trim()],
  );
  if (!existing) {
    return {ok: false, status: 404, error: 'Partner integration not found.'};
  }
  if (existing.revoked_at) {
    return {ok: false, status: 409, error: 'Revoked integration credentials cannot be rotated; create a new key.'};
  }

  const plaintextSecret = `mpsk_${crypto.randomBytes(24).toString('hex')}`;
  const secretCiphertext = encryptSensitiveText(plaintextSecret, encryptionSecret);
  const secretPreview = `••••••••${plaintextSecret.slice(-4)}`;
  const nowIso = new Date().toISOString();

  await db.execute(
    `UPDATE partner_server_integrations
     SET secret_ciphertext = $1,
         secret_preview = $2,
         updated_at = $3
     WHERE id = $4`,
    [secretCiphertext, secretPreview, nowIso, existing.id],
  );

  const updated = await db.queryOne<RawPartnerIntegrationRow>(
    `SELECT * FROM partner_server_integrations WHERE id = $1`,
    [existing.id],
  );
  await insertPartnerAdminAuditLog(db, {
    actorUserId: actor.actorUserId ?? null,
    actorHandle: actor.actorHandle ?? null,
    targetId: partnerServerId,
    targetLabel: existing.key_id,
    actionType: 'partner_integration_rotated',
    reason: `Rotated integration secret for key ${existing.key_id}`,
    nowIso,
  }).catch(() => null);
  return {
    ok: true,
    integration: mapPartnerIntegrationRow(updated!),
    plaintextSecret,
  };
}

export async function setPartnerIntegrationEnabled(
  db: MapleDatabase,
  partnerServerId: string,
  integrationId: string,
  isEnabled: boolean,
  actor: {actorUserId?: string | null; actorHandle?: string | null} = {},
): Promise<{ok: true; integration: PartnerIntegrationDto} | {ok: false; status: number; error: string}> {
  const existing = await db.queryOne<RawPartnerIntegrationRow>(
    `SELECT * FROM partner_server_integrations WHERE id = $1 AND partner_server_id = $2 LIMIT 1`,
    [integrationId.trim(), partnerServerId.trim()],
  );
  if (!existing) {
    return {ok: false, status: 404, error: 'Partner integration not found.'};
  }
  if (existing.revoked_at && isEnabled) {
    return {ok: false, status: 409, error: 'Revoked integration cannot be re-enabled.'};
  }
  const nowIso = new Date().toISOString();
  await db.execute(
    `UPDATE partner_server_integrations SET is_enabled = $1, updated_at = $2 WHERE id = $3`,
    [isEnabled ? 1 : 0, nowIso, existing.id],
  );
  const updated = await db.queryOne<RawPartnerIntegrationRow>(
    `SELECT * FROM partner_server_integrations WHERE id = $1`,
    [existing.id],
  );
  await insertPartnerAdminAuditLog(db, {
    actorUserId: actor.actorUserId ?? null,
    actorHandle: actor.actorHandle ?? null,
    targetId: partnerServerId,
    targetLabel: existing.key_id,
    actionType: isEnabled ? 'partner_integration_enabled' : 'partner_integration_disabled',
    reason: `${isEnabled ? 'Enabled' : 'Disabled'} integration key ${existing.key_id}`,
    nowIso,
  }).catch(() => null);
  return {ok: true, integration: mapPartnerIntegrationRow(updated!)};
}

export async function revokePartnerIntegration(
  db: MapleDatabase,
  partnerServerId: string,
  integrationId: string,
  actorUserId: string | null,
  actorHandle: string | null = null,
): Promise<{ok: true; integration: PartnerIntegrationDto} | {ok: false; status: number; error: string}> {
  const existing = await db.queryOne<RawPartnerIntegrationRow>(
    `SELECT * FROM partner_server_integrations WHERE id = $1 AND partner_server_id = $2 LIMIT 1`,
    [integrationId.trim(), partnerServerId.trim()],
  );
  if (!existing) {
    return {ok: false, status: 404, error: 'Partner integration not found.'};
  }
  const nowIso = new Date().toISOString();
  await db.execute(
    `UPDATE partner_server_integrations
     SET is_enabled = 0,
         revoked_at = COALESCE(revoked_at, $1),
         revoked_by_user_id = COALESCE(revoked_by_user_id, $2),
         updated_at = $1
     WHERE id = $3`,
    [nowIso, actorUserId, existing.id],
  );
  const updated = await db.queryOne<RawPartnerIntegrationRow>(
    `SELECT * FROM partner_server_integrations WHERE id = $1`,
    [existing.id],
  );
  await insertPartnerAdminAuditLog(db, {
    actorUserId,
    actorHandle,
    targetId: partnerServerId,
    targetLabel: existing.key_id,
    actionType: 'partner_integration_revoked',
    reason: `Revoked integration key ${existing.key_id}`,
    nowIso,
  }).catch(() => null);
  return {ok: true, integration: mapPartnerIntegrationRow(updated!)};
}

export async function listPartnerIntegrationEvents(
  db: MapleDatabase,
  partnerServerId: string,
  limit = 60,
): Promise<PartnerIntegrationEventDto[]> {
  const rows = await db.queryAll<{
    id: string;
    partner_server_id: string;
    integration_id: string | null;
    event_id: string;
    event_type: PartnerPluginEventType;
    minecraft_uuid: string | null;
    minecraft_username: string | null;
    event_timestamp: string;
    processing_result: string;
    badge_granted_id: string | null;
    source_ip: string | null;
    created_at: string;
  }>(
    `SELECT id, partner_server_id, integration_id, event_id, event_type,
            minecraft_uuid, minecraft_username, event_timestamp,
            processing_result, badge_granted_id, source_ip, created_at
     FROM partner_integration_events
     WHERE partner_server_id = $1
     ORDER BY created_at DESC
     LIMIT $2`,
    [partnerServerId.trim(), Math.max(1, Math.min(200, limit))],
  );
  return rows.map((r) => ({
    id: r.id,
    partnerServerId: r.partner_server_id,
    integrationId: r.integration_id ?? null,
    eventId: r.event_id,
    eventType: r.event_type,
    minecraftUuid: r.minecraft_uuid ?? null,
    minecraftUsername: r.minecraft_username ?? null,
    eventTimestampIso: r.event_timestamp,
    processingResult: r.processing_result,
    badgeGrantedId: r.badge_granted_id ?? null,
    sourceIp: r.source_ip ?? null,
    createdAtIso: r.created_at,
  }));
}

export async function listPartnerParticipationForPlayer(
  db: MapleDatabase,
  minecraftUuid: string,
): Promise<PlayerPartnerParticipationDto[]> {
  const normUuid = normalizeMinecraftUuid(minecraftUuid);
  if (!/^[0-9a-f]{32}$/.test(normUuid)) return [];
  const rows = await db.queryAll<{
    partner_server_id: string;
    name: string;
    slug: string;
    visit_count: number;
    first_joined_at: string;
    last_joined_at: string;
    badge_granted_at: string | null;
  }>(
    `SELECT v.partner_server_id, ps.name, ps.slug, v.visit_count,
            v.first_joined_at, v.last_joined_at, v.badge_granted_at
     FROM partner_player_visits v
     JOIN partner_servers ps ON ps.id = v.partner_server_id
     WHERE v.minecraft_uuid = $1
     ORDER BY v.last_joined_at DESC`,
    [normUuid],
  );
  return rows.map((r) => ({
    partnerServerId: r.partner_server_id,
    partnerServerName: r.name,
    partnerServerSlug: r.slug,
    visitCount: Number(r.visit_count ?? 0),
    firstJoinedAtIso: r.first_joined_at,
    lastJoinedAtIso: r.last_joined_at,
    badgeGrantedAtIso: r.badge_granted_at ?? null,
  }));
}

function parseTimestampMs(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{10}$/.test(trimmed)) {
    return Number(trimmed) * 1000;
  }
  if (/^\d{13}$/.test(trimmed)) {
    return Number(trimmed);
  }
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function verifyPartnerHmacSignature(
  secret: string,
  timestampHeader: string,
  rawBody: string,
  signatureHeader: string,
): boolean {
  const cleanedSig = signatureHeader.trim().replace(/^sha256=/i, '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(cleanedSig)) return false;

  const expectedHex = crypto
    .createHmac('sha256', secret)
    .update(`${timestampHeader}.${rawBody}`, 'utf8')
    .digest('hex')
    .toLowerCase();

  const a = Buffer.from(cleanedSig, 'hex');
  const b = Buffer.from(expectedHex, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const MAX_PARTNER_CLOCK_SKEW_MS = 5 * 60 * 1000;
const MAX_HEARTBEAT_STEP_SECONDS = 300;
const SEPARATE_VISIT_GAP_MS = 30 * 60 * 1000;

interface RawPartnerCampaignRow extends Record<string, unknown> {
  id: string;
  partner_server_id: string;
  partner_server_name?: string | null;
  badge_id: string;
  badge_name?: string | null;
  badge_color_hex?: string | null;
  badge_icon_key?: string | null;
  name: string;
  description: string;
  starts_at: string;
  ends_at: string;
  required_playtime_minutes: number;
  playtime_mode: PartnerCampaignMode;
  min_separate_visits: number;
  status: PartnerCampaignStatus;
  retain_after_end: number | boolean;
  created_by_user_id: string | null;
  updated_by_user_id: string | null;
  created_at: string;
  updated_at: string;
}

function mapPartnerCampaignRow(row: RawPartnerCampaignRow, nowMs = Date.now()): PartnerCampaignDto {
  const startsMs = Date.parse(row.starts_at);
  const endsMs = Date.parse(row.ends_at);
  let effectiveStatus: 'scheduled' | PartnerCampaignStatus = row.status;
  let isLive = false;
  if (row.status === 'active' || row.status === 'extended') {
    if (Number.isFinite(startsMs) && nowMs < startsMs) {
      effectiveStatus = 'scheduled';
    } else if (Number.isFinite(endsMs) && nowMs > endsMs) {
      effectiveStatus = 'ended';
    } else {
      isLive = true;
    }
  }
  return {
    id: row.id,
    partnerServerId: row.partner_server_id,
    ...(row.partner_server_name !== undefined ? {partnerServerName: row.partner_server_name ?? null} : {}),
    badgeId: row.badge_id,
    ...(row.badge_name !== undefined ? {badgeName: row.badge_name ?? null} : {}),
    ...(row.badge_color_hex !== undefined ? {badgeColorHex: row.badge_color_hex ?? null} : {}),
    ...(row.badge_icon_key !== undefined ? {badgeIconKey: row.badge_icon_key ?? null} : {}),
    name: row.name,
    description: row.description ?? '',
    startsAtIso: row.starts_at,
    endsAtIso: row.ends_at,
    requiredPlaytimeMinutes: Number(row.required_playtime_minutes ?? 0),
    playtimeMode: row.playtime_mode === 'continuous' ? 'continuous' : 'cumulative',
    minSeparateVisits: Math.max(1, Number(row.min_separate_visits ?? 1)),
    status: row.status,
    effectiveStatus,
    isLive,
    retainAfterEnd: toBool(row.retain_after_end),
    createdByUserId: row.created_by_user_id ?? null,
    updatedByUserId: row.updated_by_user_id ?? null,
    createdAtIso: row.created_at,
    updatedAtIso: row.updated_at,
  };
}

function parseVisitTokens(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
    }
  } catch {
    // ignore
  }
  return [];
}

function computeCampaignPercent(params: {
  eligibleSecondsTotal: number;
  maxContinuousSeconds: number;
  requiredSeconds: number;
  playtimeMode: PartnerCampaignMode;
  separateVisitCount: number;
  minSeparateVisits: number;
  badgeGrantedAtIso: string | null;
}): number {
  if (params.badgeGrantedAtIso) return 100;
  const playProgress =
    params.requiredSeconds <= 0
      ? 1
      : Math.min(
          1,
          (params.playtimeMode === 'continuous'
            ? params.maxContinuousSeconds
            : params.eligibleSecondsTotal) / params.requiredSeconds,
        );
  const visitProgress =
    params.minSeparateVisits <= 0
      ? 1
      : Math.min(1, params.separateVisitCount / params.minSeparateVisits);
  return Math.round(((playProgress + visitProgress) / 2) * 100);
}

export async function listPartnerCampaigns(
  db: SqlExecutor,
  partnerServerId: string,
  options: {includeEnded?: boolean; nowMs?: number} = {},
): Promise<PartnerCampaignDto[]> {
  const rows = await db.queryAll<RawPartnerCampaignRow>(
    `SELECT c.*, ps.name AS partner_server_name,
            bc.name AS badge_name, bc.color_hex AS badge_color_hex, bc.icon_key AS badge_icon_key
     FROM partner_badge_campaigns c
     JOIN partner_servers ps ON ps.id = c.partner_server_id
     LEFT JOIN maple_badge_catalog bc ON bc.id = c.badge_id
     WHERE c.partner_server_id = $1
     ORDER BY c.starts_at DESC, c.created_at DESC`,
    [partnerServerId.trim()],
  );
  const mapped = rows.map((r) => mapPartnerCampaignRow(r, options.nowMs ?? Date.now()));
  if (options.includeEnded === false) {
    return mapped.filter((c) => c.effectiveStatus !== 'ended');
  }
  return mapped;
}

export async function getPartnerCampaignById(
  db: SqlExecutor,
  campaignId: string,
  nowMs = Date.now(),
): Promise<PartnerCampaignDto | null> {
  const row = await db.queryOne<RawPartnerCampaignRow>(
    `SELECT c.*, ps.name AS partner_server_name,
            bc.name AS badge_name, bc.color_hex AS badge_color_hex, bc.icon_key AS badge_icon_key
     FROM partner_badge_campaigns c
     JOIN partner_servers ps ON ps.id = c.partner_server_id
     LEFT JOIN maple_badge_catalog bc ON bc.id = c.badge_id
     WHERE c.id = $1
     LIMIT 1`,
    [campaignId.trim()],
  );
  return row ? mapPartnerCampaignRow(row, nowMs) : null;
}

export async function createPartnerCampaign(
  db: MapleDatabase,
  input: {
    partnerServerId: string;
    badgeId: string;
    name: string;
    description?: string;
    startsAtIso: string;
    endsAtIso: string;
    requiredPlaytimeMinutes?: number;
    playtimeMode?: PartnerCampaignMode;
    minSeparateVisits?: number;
    retainAfterEnd?: boolean;
    actorUserId: string | null;
    actorHandle?: string | null;
  },
): Promise<{ok: true; campaign: PartnerCampaignDto} | {ok: false; status: number; error: string}> {
  const server = await getPartnerServerById(db, input.partnerServerId);
  if (!server) {
    return {ok: false, status: 404, error: 'Partner server not found.'};
  }
  const badgeId = input.badgeId.trim();
  const badgeRow = await db.queryOne<{
    id: string;
    name: string;
    is_active?: number | boolean;
    is_archived?: number | boolean;
    is_published?: number | boolean;
  }>(
    `SELECT id, name, is_active, is_archived, is_published FROM maple_badge_catalog WHERE id = $1 LIMIT 1`,
    [badgeId],
  );
  if (
    !badgeRow ||
    !toBool(badgeRow.is_active) ||
    toBool(badgeRow.is_archived) ||
    !toBool(badgeRow.is_published ?? true)
  ) {
    return {
      ok: false,
      status: 400,
      error: 'Published, active campaign badge was not found in badge catalog.',
    };
  }

  const name = input.name.trim().slice(0, 100);
  if (name.length < 2) {
    return {ok: false, status: 400, error: 'Campaign name must be at least 2 characters.'};
  }
  const startsMs = Date.parse(input.startsAtIso);
  const endsMs = Date.parse(input.endsAtIso);
  if (!Number.isFinite(startsMs) || !Number.isFinite(endsMs) || endsMs <= startsMs) {
    return {ok: false, status: 400, error: 'Valid startsAtIso and endsAtIso (endsAt > startsAt) are required.'};
  }
  const requiredPlaytimeMinutes = Math.max(
    0,
    Math.min(43200, Math.round(Number(input.requiredPlaytimeMinutes ?? 0))),
  );
  const playtimeMode: PartnerCampaignMode =
    input.playtimeMode === 'continuous' ? 'continuous' : 'cumulative';
  const minSeparateVisits = Math.max(1, Math.min(365, Math.round(Number(input.minSeparateVisits ?? 1))));
  const retainAfterEnd = input.retainAfterEnd !== false;

  const id = `pcmp_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const nowIso = new Date().toISOString();

  await db.execute(
    `INSERT INTO partner_badge_campaigns (
       id, partner_server_id, badge_id, name, description,
       starts_at, ends_at, required_playtime_minutes, playtime_mode,
       min_separate_visits, status, retain_after_end,
       created_by_user_id, updated_by_user_id, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'active', $11, $12, $12, $13, $13)`,
    [
      id,
      server.id,
      badgeRow.id,
      name,
      (input.description ?? '').trim().slice(0, 600),
      new Date(startsMs).toISOString(),
      new Date(endsMs).toISOString(),
      requiredPlaytimeMinutes,
      playtimeMode,
      minSeparateVisits,
      retainAfterEnd ? 1 : 0,
      input.actorUserId,
      nowIso,
    ],
  );

  await insertPartnerAdminAuditLog(db, {
    actorUserId: input.actorUserId,
    actorHandle: input.actorHandle ?? null,
    targetId: server.id,
    targetLabel: `${server.name} · ${name}`,
    actionType: 'partner_campaign_created',
    reason: `Created campaign "${name}" (${playtimeMode}, ${requiredPlaytimeMinutes}m, ${minSeparateVisits} visits) for badge ${badgeRow.id}`,
    nowIso,
  }).catch(() => null);

  const created = await getPartnerCampaignById(db, id);
  return {ok: true, campaign: created!};
}

export async function updatePartnerCampaign(
  db: MapleDatabase,
  partnerServerId: string,
  campaignId: string,
  patch: {
    name?: string;
    description?: string;
    startsAtIso?: string;
    endsAtIso?: string;
    requiredPlaytimeMinutes?: number;
    playtimeMode?: PartnerCampaignMode;
    minSeparateVisits?: number;
    retainAfterEnd?: boolean;
    actorUserId?: string | null;
    actorHandle?: string | null;
  },
): Promise<{ok: true; campaign: PartnerCampaignDto} | {ok: false; status: number; error: string}> {
  const existing = await getPartnerCampaignById(db, campaignId);
  if (!existing || existing.partnerServerId !== partnerServerId.trim()) {
    return {ok: false, status: 404, error: 'Partner campaign not found.'};
  }
  const name = patch.name !== undefined ? patch.name.trim().slice(0, 100) : existing.name;
  if (name.length < 2) {
    return {ok: false, status: 400, error: 'Campaign name must be at least 2 characters.'};
  }
  const startsMs = Date.parse(patch.startsAtIso ?? existing.startsAtIso);
  const endsMs = Date.parse(patch.endsAtIso ?? existing.endsAtIso);
  if (!Number.isFinite(startsMs) || !Number.isFinite(endsMs) || endsMs <= startsMs) {
    return {ok: false, status: 400, error: 'Valid startsAtIso and endsAtIso (endsAt > startsAt) are required.'};
  }
  const requiredPlaytimeMinutes =
    patch.requiredPlaytimeMinutes !== undefined
      ? Math.max(0, Math.min(43200, Math.round(Number(patch.requiredPlaytimeMinutes))))
      : existing.requiredPlaytimeMinutes;
  const playtimeMode: PartnerCampaignMode =
    patch.playtimeMode === 'continuous' || patch.playtimeMode === 'cumulative'
      ? patch.playtimeMode
      : existing.playtimeMode;
  const minSeparateVisits =
    patch.minSeparateVisits !== undefined
      ? Math.max(1, Math.min(365, Math.round(Number(patch.minSeparateVisits))))
      : existing.minSeparateVisits;
  const retainAfterEnd = patch.retainAfterEnd ?? existing.retainAfterEnd;
  const nowIso = new Date().toISOString();

  await db.execute(
    `UPDATE partner_badge_campaigns
     SET name = $1,
         description = $2,
         starts_at = $3,
         ends_at = $4,
         required_playtime_minutes = $5,
         playtime_mode = $6,
         min_separate_visits = $7,
         retain_after_end = $8,
         updated_by_user_id = $9,
         updated_at = $10
     WHERE id = $11`,
    [
      name,
      patch.description !== undefined ? patch.description.trim().slice(0, 600) : existing.description,
      new Date(startsMs).toISOString(),
      new Date(endsMs).toISOString(),
      requiredPlaytimeMinutes,
      playtimeMode,
      minSeparateVisits,
      retainAfterEnd ? 1 : 0,
      patch.actorUserId ?? null,
      nowIso,
      existing.id,
    ],
  );

  await insertPartnerAdminAuditLog(db, {
    actorUserId: patch.actorUserId ?? null,
    actorHandle: patch.actorHandle ?? null,
    targetId: existing.partnerServerId,
    targetLabel: name,
    actionType: 'partner_campaign_updated',
    reason: `Updated partner campaign ${existing.id}`,
    nowIso,
  }).catch(() => null);

  const updated = await getPartnerCampaignById(db, existing.id);
  return {ok: true, campaign: updated!};
}

export async function setPartnerCampaignStatus(
  db: MapleDatabase,
  input: {
    partnerServerId: string;
    campaignId: string;
    status: PartnerCampaignStatus;
    endsAtIso?: string;
    extendMinutes?: number;
    actorUserId: string | null;
    actorHandle?: string | null;
    reason?: string;
  },
): Promise<{ok: true; campaign: PartnerCampaignDto} | {ok: false; status: number; error: string}> {
  const existing = await getPartnerCampaignById(db, input.campaignId);
  if (!existing || existing.partnerServerId !== input.partnerServerId.trim()) {
    return {ok: false, status: 404, error: 'Partner campaign not found.'};
  }

  let nextEndsAtIso = existing.endsAtIso;
  if (input.endsAtIso) {
    const parsedEnd = Date.parse(input.endsAtIso);
    const parsedStart = Date.parse(existing.startsAtIso);
    if (!Number.isFinite(parsedEnd) || parsedEnd <= parsedStart) {
      return {ok: false, status: 400, error: 'Extended endsAtIso must be valid and after startsAtIso.'};
    }
    nextEndsAtIso = new Date(parsedEnd).toISOString();
  } else if (typeof input.extendMinutes === 'number' && Number.isFinite(input.extendMinutes) && input.extendMinutes > 0) {
    const baseMs = Math.max(Date.now(), Date.parse(existing.endsAtIso));
    nextEndsAtIso = new Date(baseMs + Math.round(input.extendMinutes) * 60 * 1000).toISOString();
  }

  const nowIso = new Date().toISOString();
  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE partner_badge_campaigns
       SET status = $1,
           ends_at = $2,
           updated_by_user_id = $3,
           updated_at = $4
       WHERE id = $5`,
      [input.status, nextEndsAtIso, input.actorUserId, nowIso, existing.id],
    );
    if (input.status === 'paused' || input.status === 'ended') {
      await tx.execute(
        `UPDATE partner_player_sessions
         SET status = 'closed',
             ended_at = COALESCE(ended_at, $1),
             updated_at = $1
         WHERE campaign_id = $2 AND status = 'open'`,
        [nowIso, existing.id],
      );
    }
    if (input.status === 'ended' && !existing.retainAfterEnd) {
      const grantedRows = await tx.queryAll<{entitlement_grant_id: string}>(
        `SELECT entitlement_grant_id
         FROM partner_campaign_progress
         WHERE campaign_id = $1 AND entitlement_grant_id IS NOT NULL`,
        [existing.id],
      );
      for (const row of grantedRows) {
        await revokeEntitlementById(tx, {
          grantId: row.entitlement_grant_id,
          revokedByUserId: input.actorUserId,
          reason: `Temporary campaign "${existing.name}" ended`,
          nowIso,
        });
      }
    }
    await insertPartnerAdminAuditLog(tx, {
      actorUserId: input.actorUserId,
      actorHandle: input.actorHandle ?? null,
      targetId: existing.partnerServerId,
      targetLabel: existing.name,
      actionType: `partner_campaign_${input.status}`,
      reason: input.reason?.trim() || `Set campaign ${existing.name} status=${input.status} (ends=${nextEndsAtIso})`,
      nowIso,
    }).catch(() => null);
  });

  const updated = await getPartnerCampaignById(db, existing.id);
  return {ok: true, campaign: updated!};
}

export async function listCampaignProgress(
  db: SqlExecutor,
  partnerServerId: string,
  campaignId: string,
  limit = 100,
): Promise<PartnerCampaignProgressDto[]> {
  const campaign = await getPartnerCampaignById(db, campaignId);
  if (!campaign || campaign.partnerServerId !== partnerServerId.trim()) return [];
  const requiredSeconds = campaign.requiredPlaytimeMinutes * 60;
  const rows = await db.queryAll<{
    partner_server_id: string;
    campaign_id: string;
    minecraft_uuid: string;
    last_username: string | null;
    eligible_seconds_total: number;
    max_continuous_seconds: number;
    separate_visit_count: number;
    visit_dates_json: string;
    eligible_unlocked: number | boolean;
    badge_granted_at: string | null;
    entitlement_grant_id: string | null;
    updated_at: string;
  }>(
    `SELECT *
     FROM partner_campaign_progress
     WHERE partner_server_id = $1 AND campaign_id = $2
     ORDER BY CASE WHEN badge_granted_at IS NULL THEN 1 ELSE 0 END ASC,
              badge_granted_at DESC,
              eligible_seconds_total DESC
     LIMIT $3`,
    [partnerServerId.trim(), campaign.id, Math.max(1, Math.min(250, limit))],
  );
  return rows.map((r) => {
    const eligibleSecondsTotal = Number(r.eligible_seconds_total ?? 0);
    const maxContinuousSeconds = Number(r.max_continuous_seconds ?? 0);
    const separateVisitCount = Number(r.separate_visit_count ?? 0);
    const badgeGrantedAtIso = r.badge_granted_at ?? null;
    return {
      partnerServerId: r.partner_server_id,
      campaignId: r.campaign_id,
      campaignName: campaign.name,
      badgeId: campaign.badgeId,
      badgeName: campaign.badgeName ?? null,
      minecraftUuid: r.minecraft_uuid,
      lastUsername: r.last_username ?? null,
      eligibleSecondsTotal,
      maxContinuousSeconds,
      requiredSeconds,
      playtimeMode: campaign.playtimeMode,
      separateVisitCount,
      minSeparateVisits: campaign.minSeparateVisits,
      visitDates: parseVisitTokens(r.visit_dates_json),
      eligibleUnlocked: toBool(r.eligible_unlocked),
      badgeGrantedAtIso,
      entitlementGrantId: r.entitlement_grant_id ?? null,
      percentComplete: computeCampaignPercent({
        eligibleSecondsTotal,
        maxContinuousSeconds,
        requiredSeconds,
        playtimeMode: campaign.playtimeMode,
        separateVisitCount,
        minSeparateVisits: campaign.minSeparateVisits,
        badgeGrantedAtIso,
      }),
      updatedAtIso: r.updated_at,
    };
  });
}

export async function listCampaignGrants(
  db: SqlExecutor,
  partnerServerId: string,
  campaignId: string,
  limit = 100,
): Promise<PartnerCampaignProgressDto[]> {
  const all = await listCampaignProgress(db, partnerServerId, campaignId, limit);
  return all.filter((p) => Boolean(p.badgeGrantedAtIso));
}

export async function getPlayerPartnerOverview(
  db: MapleDatabase,
  minecraftUuid: string | null,
): Promise<{
  servers: Array<PartnerServerDto & {activeCampaigns: PartnerCampaignDto[]}>;
  participations: PlayerPartnerParticipationDto[];
  campaignProgress: PartnerCampaignProgressDto[];
}> {
  const [servers, allCampaignRows] = await Promise.all([
    listPartnerServers(db, {status: 'published', includeArchived: false}),
    db.queryAll<RawPartnerCampaignRow>(
      `SELECT c.*, ps.name AS partner_server_name,
              bc.name AS badge_name, bc.color_hex AS badge_color_hex, bc.icon_key AS badge_icon_key
       FROM partner_badge_campaigns c
       JOIN partner_servers ps ON ps.id = c.partner_server_id
       LEFT JOIN maple_badge_catalog bc ON bc.id = c.badge_id
       WHERE ps.status = 'published'
       ORDER BY c.starts_at DESC`,
    ),
  ]);
  const nowMs = Date.now();
  const campaignsByServer = new Map<string, PartnerCampaignDto[]>();
  for (const row of allCampaignRows) {
    const mapped = mapPartnerCampaignRow(row, nowMs);
    if (mapped.status === 'ended' && !mapped.retainAfterEnd) continue;
    if (!mapped.isLive && mapped.effectiveStatus !== 'scheduled') continue;
    const arr = campaignsByServer.get(mapped.partnerServerId) ?? [];
    arr.push(mapped);
    campaignsByServer.set(mapped.partnerServerId, arr);
  }

  const enrichedServers = servers.map((s) => ({
    ...s,
    address: s.minecraftAddress,
    featured: s.isFeatured,
    discordUrl: s.discordInvite,
    tags: s.category ? [s.category] : [],
    iconUrl: s.logoUrl,
    bannerUrl: null as string | null,
    partnerTag: s.partnerBadgeName ?? null,
    rewardBadgeId: s.partnerBadgeId,
    activeCampaigns: campaignsByServer.get(s.id) ?? [],
  }));

  const normUuid = minecraftUuid ? normalizeMinecraftUuid(minecraftUuid) : '';
  if (!/^[0-9a-f]{32}$/.test(normUuid)) {
    return {
      servers: enrichedServers,
      participations: [],
      campaignProgress: [],
    };
  }

  const [participations, progressRows] = await Promise.all([
    listPartnerParticipationForPlayer(db, normUuid),
    db.queryAll<{
      partner_server_id: string;
      partner_server_name: string;
      campaign_id: string;
      campaign_name: string;
      badge_id: string;
      badge_name: string | null;
      required_playtime_minutes: number;
      playtime_mode: PartnerCampaignMode;
      min_separate_visits: number;
      minecraft_uuid: string;
      last_username: string | null;
      eligible_seconds_total: number;
      max_continuous_seconds: number;
      separate_visit_count: number;
      visit_dates_json: string;
      eligible_unlocked: number | boolean;
      badge_granted_at: string | null;
      entitlement_grant_id: string | null;
      updated_at: string;
    }>(
      `SELECT p.*, ps.name AS partner_server_name,
              c.name AS campaign_name, c.badge_id, bc.name AS badge_name,
              c.required_playtime_minutes, c.playtime_mode, c.min_separate_visits
       FROM partner_campaign_progress p
       JOIN partner_servers ps ON ps.id = p.partner_server_id
       JOIN partner_badge_campaigns c ON c.id = p.campaign_id
       LEFT JOIN maple_badge_catalog bc ON bc.id = c.badge_id
       WHERE p.minecraft_uuid = $1
       ORDER BY p.updated_at DESC`,
      [normUuid],
    ),
  ]);

  const campaignProgress: PartnerCampaignProgressDto[] = progressRows.map((r) => {
    const requiredSeconds = Number(r.required_playtime_minutes ?? 0) * 60;
    const eligibleSecondsTotal = Number(r.eligible_seconds_total ?? 0);
    const maxContinuousSeconds = Number(r.max_continuous_seconds ?? 0);
    const separateVisitCount = Number(r.separate_visit_count ?? 0);
    const minSeparateVisits = Math.max(1, Number(r.min_separate_visits ?? 1));
    const playtimeMode: PartnerCampaignMode =
      r.playtime_mode === 'continuous' ? 'continuous' : 'cumulative';
    return {
      partnerServerId: r.partner_server_id,
      partnerServerName: r.partner_server_name,
      campaignId: r.campaign_id,
      campaignName: r.campaign_name,
      badgeId: r.badge_id,
      badgeName: r.badge_name ?? null,
      minecraftUuid: r.minecraft_uuid,
      lastUsername: r.last_username ?? null,
      eligibleSecondsTotal,
      maxContinuousSeconds,
      requiredSeconds,
      playtimeMode,
      separateVisitCount,
      minSeparateVisits,
      visitDates: parseVisitTokens(r.visit_dates_json),
      eligibleUnlocked: toBool(r.eligible_unlocked),
      badgeGrantedAtIso: r.badge_granted_at ?? null,
      entitlementGrantId: r.entitlement_grant_id ?? null,
      percentComplete: computeCampaignPercent({
        eligibleSecondsTotal,
        maxContinuousSeconds,
        requiredSeconds,
        playtimeMode,
        separateVisitCount,
        minSeparateVisits,
        badgeGrantedAtIso: r.badge_granted_at ?? null,
      }),
      updatedAtIso: r.updated_at,
    };
  });

  return {
    servers: enrichedServers,
    participations,
    campaignProgress,
  };
}

export async function ingestPartnerPluginEvent(
  db: MapleDatabase,
  params: {
    encryptionSecret: string;
    keyId: string | undefined;
    timestampHeader: string | undefined;
    signatureHeader: string | undefined;
    rawBody: string;
    sourceIp: string | null;
    nowMs?: number;
  },
): Promise<
  | {
      ok: true;
      duplicate: boolean;
      eventId: string;
      partnerServerId: string;
      processingResult: string;
      badgeGrantedId: string | null;
      visitCount: number | null;
      grantedCampaignBadgeIds?: string[];
    }
  | {ok: false; status: number; code: string; error: string}
> {
  const keyId = params.keyId?.trim();
  const timestampHeader = params.timestampHeader?.trim();
  const signatureHeader = params.signatureHeader?.trim();
  const referenceNowMs = typeof params.nowMs === 'number' && Number.isFinite(params.nowMs) ? params.nowMs : Date.now();

  if (!keyId || !timestampHeader || !signatureHeader) {
    return {
      ok: false,
      status: 401,
      code: 'PARTNER_AUTH_MISSING',
      error: 'Missing X-Maple-Partner-Key, X-Maple-Timestamp, or X-Maple-Signature headers.',
    };
  }

  const tsMs = parseTimestampMs(timestampHeader);
  if (tsMs === null || Math.abs(referenceNowMs - tsMs) > MAX_PARTNER_CLOCK_SKEW_MS) {
    return {
      ok: false,
      status: 401,
      code: 'PARTNER_TIMESTAMP_INVALID',
      error: 'Partner plugin timestamp is outside the 5-minute replay window.',
    };
  }

  const integration = await db.queryOne<RawPartnerIntegrationRow>(
    `SELECT * FROM partner_server_integrations WHERE key_id = $1 LIMIT 1`,
    [keyId],
  );
  if (!integration) {
    return {ok: false, status: 401, code: 'PARTNER_KEY_INVALID', error: 'Unknown partner keyId.'};
  }
  if (integration.revoked_at) {
    return {
      ok: false,
      status: 403,
      code: 'PARTNER_KEY_REVOKED',
      error: 'This partner integration credential has been revoked.',
    };
  }
  if (!toBool(integration.is_enabled)) {
    return {
      ok: false,
      status: 403,
      code: 'PARTNER_INTEGRATION_DISABLED',
      error: 'This partner integration is currently disabled.',
    };
  }

  const server = await getPartnerServerById(db, integration.partner_server_id);
  if (!server || server.status !== 'published') {
    return {
      ok: false,
      status: 403,
      code: 'PARTNER_SERVER_INACTIVE',
      error: 'Partner server is unpublished or archived.',
    };
  }

  const plaintextSecret = decryptSensitiveText(integration.secret_ciphertext, params.encryptionSecret);
  if (!plaintextSecret) {
    return {
      ok: false,
      status: 500,
      code: 'PARTNER_SECRET_UNAVAILABLE',
      error: 'Unable to verify partner integration secret.',
    };
  }

  if (!verifyPartnerHmacSignature(plaintextSecret, timestampHeader, params.rawBody, signatureHeader)) {
    return {
      ok: false,
      status: 401,
      code: 'PARTNER_SIGNATURE_INVALID',
      error: 'Invalid HMAC-SHA256 partner plugin signature.',
    };
  }

  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(params.rawBody) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Invalid JSON object');
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return {ok: false, status: 400, code: 'INVALID_PAYLOAD', error: 'Invalid JSON payload.'};
  }

  const eventId = typeof body.eventId === 'string' ? body.eventId.trim().slice(0, 120) : '';
  const eventType = typeof body.eventType === 'string' ? body.eventType.trim() : '';
  if (eventId.length < 4) {
    return {ok: false, status: 400, code: 'INVALID_EVENT_ID', error: 'eventId must be at least 4 characters.'};
  }
  if (
    eventType !== 'player_join' &&
    eventType !== 'player_quit' &&
    eventType !== 'heartbeat' &&
    eventType !== 'badge_sync'
  ) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_EVENT_TYPE',
      error: 'eventType must be player_join, player_quit, heartbeat, or badge_sync.',
    };
  }

  const rawUuid = typeof body.minecraftUuid === 'string' ? body.minecraftUuid : '';
  const normUuid = rawUuid ? normalizeMinecraftUuid(rawUuid) : '';
  const username =
    typeof body.minecraftUsername === 'string'
      ? body.minecraftUsername.trim().slice(0, 32)
      : null;
  const serverSessionId =
    typeof body.sessionId === 'string' && body.sessionId.trim()
      ? body.sessionId.trim().slice(0, 100)
      : null;

  if (eventType !== 'heartbeat' && !/^[0-9a-f]{32}$/.test(normUuid)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_MINECRAFT_UUID',
      error: 'Valid canonical minecraftUuid is required for player events.',
    };
  }

  const nowIso = new Date(referenceNowMs).toISOString();
  const eventTimestampIso = new Date(tsMs).toISOString();

  return db.transaction(async (tx) => {
    const existingEvent = await tx.queryOne<{
      id: string;
      processing_result: string;
      badge_granted_id: string | null;
    }>(
      `SELECT id, processing_result, badge_granted_id
       FROM partner_integration_events
       WHERE partner_server_id = $1 AND event_id = $2
       LIMIT 1`,
      [server.id, eventId],
    );
    if (existingEvent) {
      return {
        ok: true as const,
        duplicate: true,
        eventId,
        partnerServerId: server.id,
        processingResult: existingEvent.processing_result,
        badgeGrantedId: existingEvent.badge_granted_id ?? null,
        visitCount: null,
      };
    }

    let visitCount: number | null = null;
    let badgeGrantedId: string | null = null;
    const grantedCampaignBadgeIds: string[] = [];
    let processingResult = eventType === 'heartbeat' && !normUuid ? 'server_heartbeat' : 'accepted';

    if (/^[0-9a-f]{32}$/.test(normUuid)) {
      await ensureMinecraftEntitlementRow(tx, {
        minecraftUuid: normUuid,
        username,
      });

      const existingVisit = await tx.queryOne<{visit_count: number; badge_granted_at: string | null}>(
        `SELECT visit_count, badge_granted_at
         FROM partner_player_visits
         WHERE partner_server_id = $1 AND minecraft_uuid = $2`,
        [server.id, normUuid],
      );

      if (eventType === 'player_join') {
        const nextCount = (existingVisit ? Number(existingVisit.visit_count) : 0) + 1;
        visitCount = nextCount;
        await tx.execute(
          `INSERT INTO partner_player_visits (
             partner_server_id, minecraft_uuid, last_username, visit_count,
             first_joined_at, last_joined_at, badge_granted_at
           ) VALUES ($1, $2, $3, $4, $5, $5, NULL)
           ON CONFLICT (partner_server_id, minecraft_uuid) DO UPDATE SET
             last_username = COALESCE(EXCLUDED.last_username, partner_player_visits.last_username),
             visit_count = partner_player_visits.visit_count + 1,
             last_joined_at = EXCLUDED.last_joined_at`,
          [server.id, normUuid, username, nextCount, nowIso],
        );
      } else {
        visitCount = existingVisit ? Number(existingVisit.visit_count) : 0;
        if (!existingVisit) {
          await tx.execute(
            `INSERT INTO partner_player_visits (
               partner_server_id, minecraft_uuid, last_username, visit_count,
               first_joined_at, last_joined_at, badge_granted_at
             ) VALUES ($1, $2, $3, 0, $4, $4, NULL)
             ON CONFLICT (partner_server_id, minecraft_uuid) DO NOTHING`,
            [server.id, normUuid, username, nowIso],
          );
        }
      }

      if (eventType !== 'heartbeat' && server.partnerBadgeId) {
        const badgeRow = await tx.queryOne<{
          id: string;
          is_active: number | boolean;
          is_archived?: number | boolean;
          is_published?: number | boolean;
        }>(
          `SELECT id, is_active, is_archived, is_published FROM maple_badge_catalog WHERE id = $1`,
          [server.partnerBadgeId],
        );
        const badgeAvailable =
          Boolean(badgeRow) &&
          toBool(badgeRow!.is_active) &&
          !toBool(badgeRow!.is_archived) &&
          toBool(badgeRow!.is_published ?? true);

        const isEligibleJoin =
          badgeAvailable &&
          ((server.badgePolicy === 'first_join' && eventType === 'player_join' && (visitCount ?? 0) >= 1) ||
            (server.badgePolicy === 'min_visits' &&
              (eventType === 'player_join' || eventType === 'badge_sync') &&
              (visitCount ?? 0) >= server.badgeMinVisits) ||
            (server.badgePolicy === 'only_while_active' &&
              (eventType === 'player_join' ||
                (eventType === 'badge_sync' && body.eligible !== false))));

        const shouldRevokeInactive =
          server.badgePolicy === 'only_while_active' &&
          server.revokeBadgeWhenInactive &&
          (eventType === 'player_quit' ||
            (eventType === 'badge_sync' && body.eligible === false));

        if (isEligibleJoin) {
          const existingGrant = await tx.queryOne<{id: string}>(
            `SELECT id FROM minecraft_entitlement_grants
             WHERE minecraft_uuid = $1
               AND entitlement_type = 'badge'
               AND item_key = $2
               AND source = 'partner_plugin'
               AND status = 'active'
             LIMIT 1`,
            [normUuid, server.partnerBadgeId],
          );
          if (!existingGrant) {
            await grantEntitlement(tx, {
              minecraftUuid: normUuid,
              entitlementType: 'badge',
              itemKey: server.partnerBadgeId,
              source: 'partner_plugin',
              grantedByUserId: null,
              metadata: {
                partnerServerId: server.id,
                partnerServerName: server.name,
                eventId,
                policy: server.badgePolicy,
                reason: `Earned via verified partner server ${server.name}`,
              },
              nowIso,
            });
            await tx.execute(
              `UPDATE partner_player_visits
               SET badge_granted_at = COALESCE(badge_granted_at, $1)
               WHERE partner_server_id = $2 AND minecraft_uuid = $3`,
              [nowIso, server.id, normUuid],
            );
            badgeGrantedId = server.partnerBadgeId;
            processingResult = 'badge_granted';
          } else {
            badgeGrantedId = server.partnerBadgeId;
            processingResult = 'already_owned';
          }
        } else if (shouldRevokeInactive) {
          const activePartnerGrants = await tx.queryAll<{id: string}>(
            `SELECT id FROM minecraft_entitlement_grants
             WHERE minecraft_uuid = $1
               AND entitlement_type = 'badge'
               AND item_key = $2
               AND source = 'partner_plugin'
               AND status = 'active'`,
            [normUuid, server.partnerBadgeId],
          );
          for (const g of activePartnerGrants) {
            await revokeEntitlementById(tx, {
              grantId: g.id,
              revokedByUserId: null,
              reason: `Partner server ${server.name} session ended`,
              nowIso,
            });
          }
          if (activePartnerGrants.length > 0) {
            await recordBadgeOwnershipHistory(tx, {
              minecraftUuid: normUuid,
              badgeId: server.partnerBadgeId,
              actionType: 'partner_revoked',
              source: 'partner_plugin',
              partnerServerId: server.id,
              reason: `Only-while-active policy ended on ${server.name}`,
              nowIso,
            }).catch(() => null);
            processingResult = 'badge_revoked_inactive';
          }
        }
      }

      // Time-limited partner badge campaigns (server-authoritative playtime + separate visits)
      const campaignRows = await tx.queryAll<RawPartnerCampaignRow>(
        `SELECT * FROM partner_badge_campaigns
         WHERE partner_server_id = $1 AND status IN ('active', 'extended')`,
        [server.id],
      );

      for (const campRow of campaignRows) {
        const startsMs = Date.parse(campRow.starts_at);
        const endsMs = Date.parse(campRow.ends_at);
        if (!Number.isFinite(startsMs) || !Number.isFinite(endsMs)) continue;

        if (referenceNowMs < startsMs || referenceNowMs > endsMs) {
          // Close any lingering open session outside campaign window without crediting out-of-window time
          if (eventType === 'player_quit') {
            await tx.execute(
              `UPDATE partner_player_sessions
               SET status = 'closed', ended_at = COALESCE(ended_at, $1), quit_event_id = $2, updated_at = $1
               WHERE partner_server_id = $3 AND campaign_id = $4 AND minecraft_uuid = $5 AND status = 'open'`,
              [nowIso, eventId, server.id, campRow.id, normUuid],
            );
          }
          continue;
        }

        const effectiveMs = Math.min(referenceNowMs, endsMs);
        const effectiveIso = new Date(effectiveMs).toISOString();
        const eventDay = effectiveIso.slice(0, 10);

        let progressRow = await tx.queryOne<{
          eligible_seconds_total: number;
          max_continuous_seconds: number;
          separate_visit_count: number;
          visit_dates_json: string;
          eligible_unlocked: number | boolean;
          badge_granted_at: string | null;
          entitlement_grant_id: string | null;
          updated_at: string;
        }>(
          `SELECT * FROM partner_campaign_progress
           WHERE campaign_id = $1 AND minecraft_uuid = $2
           LIMIT 1`,
          [campRow.id, normUuid],
        );

        let eligibleSecondsTotal = progressRow ? Number(progressRow.eligible_seconds_total ?? 0) : 0;
        let maxContinuousSeconds = progressRow ? Number(progressRow.max_continuous_seconds ?? 0) : 0;
        let visitTokens = parseVisitTokens(progressRow?.visit_dates_json);
        let separateVisitCount = progressRow ? Number(progressRow.separate_visit_count ?? 0) : 0;
        let eligibleUnlocked = progressRow ? toBool(progressRow.eligible_unlocked) : false;
        let campaignBadgeGrantedAt = progressRow?.badge_granted_at ?? null;
        let campaignGrantId = progressRow?.entitlement_grant_id ?? null;

        if (eventType === 'player_join') {
          const prevClosed = await tx.queryOne<{ended_at: string | null; last_heartbeat_at: string}>(
            `SELECT ended_at, last_heartbeat_at
             FROM partner_player_sessions
             WHERE partner_server_id = $1 AND campaign_id = $2 AND minecraft_uuid = $3
             ORDER BY created_at DESC
             LIMIT 1`,
            [server.id, campRow.id, normUuid],
          );

          // Anti-overlap: close any existing open session before creating a new one
          await tx.execute(
            `UPDATE partner_player_sessions
             SET status = 'closed',
                 ended_at = COALESCE(ended_at, $1),
                 updated_at = $1
             WHERE partner_server_id = $2 AND campaign_id = $3 AND minecraft_uuid = $4 AND status = 'open'`,
            [effectiveIso, server.id, campRow.id, normUuid],
          );

          await tx.execute(
            `INSERT INTO partner_player_sessions (
               id, partner_server_id, integration_id, campaign_id, minecraft_uuid,
               minecraft_username, server_session_id, started_at, last_heartbeat_at,
               ended_at, eligible_seconds, status, join_event_id, quit_event_id, created_at, updated_at
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, NULL, 0, 'open', $9, NULL, $8, $8)`,
            [
              `psess_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
              server.id,
              integration.id,
              campRow.id,
              normUuid,
              username,
              serverSessionId,
              effectiveIso,
              eventId,
            ],
          );

          // Separate visit check: count when new calendar day OR >= 30m elapsed since prior session ended
          const prevRefMs = prevClosed
            ? Date.parse(prevClosed.ended_at || prevClosed.last_heartbeat_at)
            : NaN;
          const isNewCalendarDay = !visitTokens.some((tok) => tok.startsWith(eventDay));
          const isEnoughGapSinceLastSession =
            Number.isFinite(prevRefMs) && effectiveMs - prevRefMs >= SEPARATE_VISIT_GAP_MS;

          if (visitTokens.length === 0 || isNewCalendarDay || isEnoughGapSinceLastSession) {
            const visitToken = isNewCalendarDay ? eventDay : `${eventDay}@${Math.floor(effectiveMs / 1000)}`;
            visitTokens = [...visitTokens, visitToken];
            separateVisitCount = visitTokens.length;
          }
        } else if (eventType === 'heartbeat' || eventType === 'player_quit') {
          const openSession = await tx.queryOne<{
            id: string;
            last_heartbeat_at: string;
            eligible_seconds: number;
          }>(
            `SELECT id, last_heartbeat_at, eligible_seconds
             FROM partner_player_sessions
             WHERE partner_server_id = $1 AND campaign_id = $2 AND minecraft_uuid = $3 AND status = 'open'
             LIMIT 1`,
            [server.id, campRow.id, normUuid],
          );

          if (openSession) {
            const lastHbMs = Math.max(startsMs, Date.parse(openSession.last_heartbeat_at));
            const rawDelta = Math.floor((effectiveMs - lastHbMs) / 1000);
            const deltaSeconds = Math.max(0, Math.min(MAX_HEARTBEAT_STEP_SECONDS, rawDelta));
            const nextSessionSeconds = Number(openSession.eligible_seconds ?? 0) + deltaSeconds;
            eligibleSecondsTotal += deltaSeconds;
            if (nextSessionSeconds > maxContinuousSeconds) {
              maxContinuousSeconds = nextSessionSeconds;
            }
            await tx.execute(
              `UPDATE partner_player_sessions
               SET eligible_seconds = $1,
                   last_heartbeat_at = $2,
                   ended_at = $3,
                   status = $4,
                   quit_event_id = COALESCE($5, quit_event_id),
                   updated_at = $2
               WHERE id = $6`,
              [
                nextSessionSeconds,
                effectiveIso,
                eventType === 'player_quit' ? effectiveIso : null,
                eventType === 'player_quit' ? 'closed' : 'open',
                eventType === 'player_quit' ? eventId : null,
                openSession.id,
              ],
            );
          }
        }

        const requiredSeconds = Math.max(0, Number(campRow.required_playtime_minutes ?? 0)) * 60;
        const minSeparateVisits = Math.max(1, Number(campRow.min_separate_visits ?? 1));
        const mode: PartnerCampaignMode = campRow.playtime_mode === 'continuous' ? 'continuous' : 'cumulative';
        const playtimeQualified =
          mode === 'continuous'
            ? maxContinuousSeconds >= requiredSeconds
            : eligibleSecondsTotal >= requiredSeconds;
        const visitsQualified = separateVisitCount >= minSeparateVisits;

        if (playtimeQualified && visitsQualified) {
          eligibleUnlocked = true;
          if (!campaignBadgeGrantedAt) {
            const campBadgeRow = await tx.queryOne<{
              id: string;
              is_active: number | boolean;
              is_archived?: number | boolean;
              is_published?: number | boolean;
            }>(
              `SELECT id, is_active, is_archived, is_published FROM maple_badge_catalog WHERE id = $1 LIMIT 1`,
              [campRow.badge_id],
            );
            const campBadgeAvailable =
              Boolean(campBadgeRow) &&
              toBool(campBadgeRow!.is_active) &&
              !toBool(campBadgeRow!.is_archived) &&
              toBool(campBadgeRow!.is_published ?? true);
            if (campBadgeAvailable) {
              const grantRes = await grantEntitlement(tx, {
                minecraftUuid: normUuid,
                entitlementType: 'badge',
                itemKey: campRow.badge_id,
                source: 'partner_plugin',
                grantedByUserId: null,
                metadata: {
                  partnerServerId: server.id,
                  partnerServerName: server.name,
                  campaignId: campRow.id,
                  campaignName: campRow.name,
                  eventId,
                  reason: `Completed partner campaign "${campRow.name}" on ${server.name}`,
                },
                nowIso: effectiveIso,
              });
              campaignBadgeGrantedAt = effectiveIso;
              campaignGrantId = grantRes.id ?? campaignGrantId;
              grantedCampaignBadgeIds.push(campRow.badge_id);
              if (!badgeGrantedId) {
                badgeGrantedId = campRow.badge_id;
              }
              processingResult = 'campaign_badge_granted';
            }
          }
        }

        await tx.execute(
          `INSERT INTO partner_campaign_progress (
             partner_server_id, campaign_id, minecraft_uuid, last_username,
             eligible_seconds_total, max_continuous_seconds, separate_visit_count,
             visit_dates_json, eligible_unlocked, badge_granted_at, entitlement_grant_id, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           ON CONFLICT (campaign_id, minecraft_uuid) DO UPDATE SET
             last_username = COALESCE(EXCLUDED.last_username, partner_campaign_progress.last_username),
             eligible_seconds_total = EXCLUDED.eligible_seconds_total,
             max_continuous_seconds = EXCLUDED.max_continuous_seconds,
             separate_visit_count = EXCLUDED.separate_visit_count,
             visit_dates_json = EXCLUDED.visit_dates_json,
             eligible_unlocked = EXCLUDED.eligible_unlocked,
             badge_granted_at = COALESCE(partner_campaign_progress.badge_granted_at, EXCLUDED.badge_granted_at),
             entitlement_grant_id = COALESCE(partner_campaign_progress.entitlement_grant_id, EXCLUDED.entitlement_grant_id),
             updated_at = EXCLUDED.updated_at`,
          [
            server.id,
            campRow.id,
            normUuid,
            username,
            eligibleSecondsTotal,
            maxContinuousSeconds,
            separateVisitCount,
            JSON.stringify(visitTokens),
            eligibleUnlocked ? 1 : 0,
            campaignBadgeGrantedAt,
            campaignGrantId,
            effectiveIso,
          ],
        );
      }
    }

    await tx.execute(
      `INSERT INTO partner_integration_events (
         id, partner_server_id, integration_id, event_id, event_type,
         minecraft_uuid, minecraft_username, event_timestamp, payload_json,
         processing_result, badge_granted_id, source_ip, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        `piev_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
        server.id,
        integration.id,
        eventId,
        eventType,
        normUuid || null,
        username,
        eventTimestampIso,
        params.rawBody.slice(0, 8000),
        processingResult,
        badgeGrantedId,
        params.sourceIp,
        nowIso,
      ],
    );

    await tx.execute(
      `UPDATE partner_server_integrations
       SET last_used_at = $1, last_event_id = $2, updated_at = $1
       WHERE id = $3`,
      [nowIso, eventId, integration.id],
    );

    return {
      ok: true as const,
      duplicate: false,
      eventId,
      partnerServerId: server.id,
      processingResult,
      badgeGrantedId,
      visitCount,
      grantedCampaignBadgeIds,
    };
  });
}
