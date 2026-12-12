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

export interface PlayerPartnerParticipationDto {
  partnerServerId: string;
  partnerServerName: string;
  partnerServerSlug: string;
  visitCount: number;
  firstJoinedAtIso: string;
  lastJoinedAtIso: string;
  badgeGrantedAtIso: string | null;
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
    const badgeExists = await db.queryOne<{id: string}>(
      `SELECT id FROM maple_badge_catalog WHERE id = $1`,
      [partnerBadgeId],
    );
    if (!badgeExists) {
      return {ok: false, status: 404, error: `Partner badge "${partnerBadgeId}" does not exist.`};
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
    const badgeExists = await db.queryOne<{id: string}>(
      `SELECT id FROM maple_badge_catalog WHERE id = $1`,
      [partnerBadgeId],
    );
    if (!badgeExists) {
      return {ok: false, status: 404, error: `Partner badge "${partnerBadgeId}" does not exist.`};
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
  return {ok: true, server: updated!};
}

export async function archivePartnerServer(
  db: MapleDatabase,
  serverId: string,
  archive: boolean,
): Promise<{ok: true; server: PartnerServerDto} | {ok: false; status: number; error: string}> {
  return updatePartnerServer(db, serverId, {
    status: archive ? 'archived' : 'draft',
  });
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
  return {ok: true, integration: mapPartnerIntegrationRow(updated!)};
}

export async function revokePartnerIntegration(
  db: MapleDatabase,
  partnerServerId: string,
  integrationId: string,
  actorUserId: string | null,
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

export async function ingestPartnerPluginEvent(
  db: MapleDatabase,
  params: {
    encryptionSecret: string;
    keyId: string | undefined;
    timestampHeader: string | undefined;
    signatureHeader: string | undefined;
    rawBody: string;
    sourceIp: string | null;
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
    }
  | {ok: false; status: number; code: string; error: string}
> {
  const keyId = params.keyId?.trim();
  const timestampHeader = params.timestampHeader?.trim();
  const signatureHeader = params.signatureHeader?.trim();

  if (!keyId || !timestampHeader || !signatureHeader) {
    return {
      ok: false,
      status: 401,
      code: 'PARTNER_AUTH_MISSING',
      error: 'Missing X-Maple-Partner-Key, X-Maple-Timestamp, or X-Maple-Signature headers.',
    };
  }

  const tsMs = parseTimestampMs(timestampHeader);
  if (tsMs === null || Math.abs(Date.now() - tsMs) > MAX_PARTNER_CLOCK_SKEW_MS) {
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

  if (eventType !== 'heartbeat' && !/^[0-9a-f]{32}$/.test(normUuid)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_MINECRAFT_UUID',
      error: 'Valid canonical minecraftUuid is required for player events.',
    };
  }

  const nowIso = new Date().toISOString();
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
    let processingResult = 'accepted';

    if (eventType !== 'heartbeat' && /^[0-9a-f]{32}$/.test(normUuid)) {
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

      if (server.partnerBadgeId) {
        const badgeRow = await tx.queryOne<{id: string; is_active: number | boolean; is_archived?: number | boolean}>(
          `SELECT id, is_active, is_archived FROM maple_badge_catalog WHERE id = $1`,
          [server.partnerBadgeId],
        );
        const badgeAvailable =
          Boolean(badgeRow) &&
          toBool(badgeRow!.is_active) &&
          !toBool(badgeRow!.is_archived);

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
    };
  });
}
