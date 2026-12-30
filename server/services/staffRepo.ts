import crypto from 'node:crypto';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase, SqlExecutor, SqlParam} from '../db/client.ts';
import {
  canActOnRole,
  canGrantRole,
  cleanupUserReferencesBeforeDelete,
  ensureMinecraftEntitlementRow,
  getAccountViewByUserId,
  isMaplePlusActive,
  isStaffRole,
  isValidEmail,
  MAPLE_PLUS_PLAN_CONFIG,
  normalizeMaplePlusPlanId,
  type MapleAccountStatus,
  type MaplePlusPlanId,
  type MapleUserRole,
} from './accountRepo.ts';
import {
  grantEntitlement,
  recomputeMinecraftAggregateEntitlements,
  revokeAdminGrantsForMinecraftUuid,
} from './entitlementsRepo.ts';
import {normalizeMinecraftUuid} from './minecraftOAuth.ts';
import {
  buildStaffTicketScopeWhere,
  canStaffAccessTicket,
  generateNextTicketNumber,
} from './supportRepo.ts';
import type {ResolvedSupportStaffContext} from './supportRbac.ts';
import {
  buildMapleIconPresentation,
  resolveIdentityPresentationsBatch,
  type IdentityRoleDto,
  type MapleIconPresentationDto,
} from './rolesRepo.ts';
import {resolveBadgesForMinecraftUuid, type PlayerBadgeDto} from './badgesRepo.ts';
import {OFFICIAL_MAPLE_ICON_ASSETS} from '../../shared/mapleIcons.ts';

export type PaymentStatus = 'pending' | 'completed' | 'refunded' | 'disputed' | 'failed';
export type SupportTicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

export interface StaffOverviewStats {
  totalPlayers: number;
  activePlayers: number;
  suspendedPlayers: number;
  bannedPlayers: number;
  betaTesters: number;
  discordLinkedCount: number;
  minecraftLinkedCount: number;
  totalPaymentsCount: number;
  completedPaymentsCount: number;
  pendingPaymentsCount: number;
  completedRevenueCents: number;
  totalShardsIssued: number;
  openTicketsCount: number;
  inProgressTicketsCount: number;
  maplePlusSubscribersCount: number;
}

export interface StaffPlayerSummary {
  id: string;
  handle: string;
  email: string | null;
  emailVerified: boolean;
  role: MapleUserRole;
  accountStatus: MapleAccountStatus;
  betaAccess: boolean;
  maplePlus: boolean;
  maplePlusActive: boolean;
  maplePlusPlanId: MaplePlusPlanId | null;
  maplePlusExpiresAtIso: string | null;
  shardsBalance: number;
  pendingShardsBalance: number;
  createdAtIso: string;
  updatedAtIso: string;
  discordUsername: string | null;
  discordUserId: string | null;
  guildMemberVerified: boolean;
  minecraftUsername: string | null;
  minecraftUuid: string | null;
  activeSessionsCount: number;
  primaryRole?: IdentityRoleDto | null;
  mapleIcon?: MapleIconPresentationDto | null;
  equippedBadge?: PlayerBadgeDto | null;
}

export interface AdminAuditLogRecord {
  id: string;
  actorUserId: string;
  actorHandle: string;
  targetUserId: string;
  targetHandle: string;
  actionType: string;
  previousBalance: number;
  amountRemoved: number;
  newBalance: number;
  reason: string | null;
  createdAtIso: string;
}

export interface StaffPlayerDetail extends StaffPlayerSummary {
  staffNote: string | null;
  authProviders: {provider: string; label: string; verified: boolean; addedAtIso: string}[];
  recentPayments: StaffPaymentRecord[];
  supportTickets: SupportTicketRecord[];
  auditLogs: AdminAuditLogRecord[];
}

export interface StaffPaymentRecord {
  id: string;
  userId: string | null;
  minecraftUuid: string | null;
  initiatedByUserId: string | null;
  playerHandle: string;
  playerEmail: string | null;
  bundleId: string;
  bundleName: string;
  shardsAmount: number;
  amountCents: number;
  currency: string;
  provider: string;
  providerTxId: string | null;
  payerEmail: string | null;
  paymentMethod: string | null;
  status: PaymentStatus;
  shardsCredited: boolean;
  verificationSource: string;
  deliveryStatus: string;
  tebexBasketIdent: string | null;
  tebexPackageId: string | null;
  tebexRecurringReference: string | null;
  notes: string | null;
  reviewedByUserId: string | null;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface TebexWebhookEventRecord {
  id: string;
  tebexWebhookId: string | null;
  eventType: string;
  tebexTransactionId: string | null;
  tebexRecurringReference?: string | null;
  tebexBasketIdent: string | null;
  signatureValid: boolean;
  processingStatus: string;
  errorMessage: string | null;
  paymentRecordId: string | null;
  userId: string | null;
  receivedAtIso: string;
  processedAtIso: string | null;
}

export interface FinancialAuditLogRecord {
  id: string;
  eventType: string;
  source: string;
  actorType: string;
  actorId: string | null;
  userId: string | null;
  paymentRecordId: string | null;
  tebexTransactionId: string | null;
  tebexWebhookId: string | null;
  productId: string | null;
  tebexPackageId: string | null;
  amountCents: number;
  currency: string;
  details: Record<string, unknown> | null;
  createdAtIso: string;
}

export interface SupportTicketRecord {
  id: string;
  ticketCode?: string;
  ticketNumber?: number | null;
  userId: string | null;
  senderName: string;
  senderEmail: string;
  category: string;
  subject: string;
  message: string;
  status: SupportTicketStatus;
  emailDelivered: boolean;
  assignedStaffId: string | null;
  staffReplyNote: string | null;
  createdAtIso: string;
  updatedAtIso: string;
}

function toBool(v: unknown): boolean {
  return v === true || v === 1 || v === '1';
}

function normalizeRole(raw: unknown): MapleUserRole {
  if (raw === 'admin' || raw === 'staff' || raw === 'moderator') return raw;
  return 'player';
}

function normalizeAccountStatus(raw: unknown): MapleAccountStatus {
  if (raw === 'suspended' || raw === 'banned') return raw;
  return 'active';
}

function normalizePaymentStatus(raw: unknown): PaymentStatus {
  if (
    raw === 'pending' ||
    raw === 'completed' ||
    raw === 'refunded' ||
    raw === 'disputed' ||
    raw === 'failed'
  ) {
    return raw;
  }
  return 'pending';
}

function normalizeTicketStatus(raw: unknown): SupportTicketStatus {
  if (raw === 'open' || raw === 'in_progress' || raw === 'resolved' || raw === 'closed') {
    return raw;
  }
  return 'open';
}

function timingSafeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function getStaffBootstrapStatus(
  db: MapleDatabase,
  config: ServerConfig,
): Promise<{hasExistingStaff: boolean; passcodeConfigured: boolean}> {
  const row = await db.queryOne<{cnt: number | string}>(
    `SELECT COUNT(*) AS cnt FROM maple_users WHERE role IN ('admin', 'staff')`,
  );
  return {
    hasExistingStaff: Number(row?.cnt ?? 0) > 0,
    passcodeConfigured: Boolean(config.staff.adminPasscode),
  };
}

export async function claimStaffAccess(
  db: MapleDatabase,
  config: ServerConfig,
  params: {userId: string; passcode?: string},
): Promise<{ok: true; account: NonNullable<Awaited<ReturnType<typeof getAccountViewByUserId>>>} | {ok: false; status: number; error: string}> {
  const user = await db.queryOne<{id: string; role: string; account_status: string; primary_email_lower: string | null}>(
    `SELECT id, role, account_status, primary_email_lower FROM maple_users WHERE id = $1`,
    [params.userId],
  );
  if (!user || user.account_status !== 'active') {
    return {ok: false, status: 403, error: 'Active Maple Account required.'};
  }

  const currentRole = normalizeRole(user.role);
  if (isStaffRole(currentRole)) {
    const account = await getAccountViewByUserId(db, user.id);
    if (!account) return {ok: false, status: 404, error: 'Account not found.'};
    return {ok: true, account};
  }

  const isDesignatedEmail = Boolean(
    user.primary_email_lower && config.staff.emails.includes(user.primary_email_lower),
  );

  if (isDesignatedEmail) {
    await db.execute(`UPDATE maple_users SET role = 'admin', updated_at = $1 WHERE id = $2`, [
      new Date().toISOString(),
      user.id,
    ]);
    const account = await getAccountViewByUserId(db, user.id);
    if (!account) return {ok: false, status: 404, error: 'Account not found.'};
    return {ok: true, account};
  }

  if (config.staff.adminPasscode) {
    const submitted = (params.passcode ?? '').trim();
    if (!submitted || !timingSafeEqualString(submitted, config.staff.adminPasscode)) {
      return {ok: false, status: 403, error: 'Invalid staff authorization passcode.'};
    }
    await db.execute(`UPDATE maple_users SET role = 'admin', updated_at = $1 WHERE id = $2`, [
      new Date().toISOString(),
      user.id,
    ]);
    const account = await getAccountViewByUserId(db, user.id);
    if (!account) return {ok: false, status: 404, error: 'Account not found.'};
    return {ok: true, account};
  }

  // First-run atomic admin claim when zero staff exist and ADMIN_STAFF_PASSCODE is unset
  const claimed = await db.transaction(async (tx) => {
    const row = await tx.queryOne<{cnt: number | string}>(
      `SELECT COUNT(*) AS cnt FROM maple_users WHERE role IN ('admin', 'staff')`,
    );
    if (Number(row?.cnt ?? 0) > 0) {
      return false;
    }
    const upd = await tx.execute(
      `UPDATE maple_users SET role = 'admin', updated_at = $1 WHERE id = $2 AND role = 'player'`,
      [new Date().toISOString(), user.id],
    );
    return upd.rowCount === 1;
  });

  if (!claimed) {
    return {
      ok: false,
      status: 403,
      error: 'Staff bootstrap already claimed. Ask an existing administrator to promote your account.',
    };
  }

  const account = await getAccountViewByUserId(db, user.id);
  if (!account) return {ok: false, status: 404, error: 'Account not found.'};
  return {ok: true, account};
}

export async function getStaffOverview(db: MapleDatabase): Promise<StaffOverviewStats> {
  const userCounts = await db.queryOne<{
    total_players: number | string;
    active_players: number | string;
    suspended_players: number | string;
    banned_players: number | string;
  }>(
    `SELECT
       COUNT(*) AS total_players,
       SUM(CASE WHEN account_status = 'active' THEN 1 ELSE 0 END) AS active_players,
       SUM(CASE WHEN account_status = 'suspended' THEN 1 ELSE 0 END) AS suspended_players,
       SUM(CASE WHEN account_status = 'banned' THEN 1 ELSE 0 END) AS banned_players
     FROM maple_users`,
  );

  const mcEntAgg = await db.queryOne<{
    beta_testers: number | string;
    total_shards: number | string;
    maple_plus_count: number | string;
  }>(
    `SELECT
       SUM(CASE WHEN beta_access = 1 THEN 1 ELSE 0 END) AS beta_testers,
       COALESCE(SUM(shards_balance), 0) AS total_shards,
       SUM(CASE WHEN maple_plus = 1 AND (maple_plus_expires_at IS NULL OR maple_plus_expires_at > $1) THEN 1 ELSE 0 END) AS maple_plus_count
     FROM minecraft_entitlements`,
    [new Date().toISOString()],
  );

  const discordCount = await db.queryOne<{cnt: number | string}>(
    `SELECT COUNT(*) AS cnt FROM linked_discord_identities`,
  );
  const mcCount = await db.queryOne<{cnt: number | string}>(
    `SELECT COUNT(*) AS cnt FROM linked_minecraft_identities WHERE ownership_verified = 1`,
  );

  const paymentAgg = await db.queryOne<{
    total_count: number | string;
    completed_count: number | string;
    pending_count: number | string;
    revenue_cents: number | string;
  }>(
    `SELECT
       COUNT(*) AS total_count,
       SUM(
         CASE
           WHEN status = 'completed'
             AND verification_source = 'tebex_webhook'
           THEN 1 ELSE 0
         END
       ) AS completed_count,
       SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_count,
       COALESCE(
         SUM(
           CASE
             WHEN status = 'completed'
               AND verification_source = 'tebex_webhook'
             THEN amount_cents ELSE 0
           END
         ),
         0
       ) AS revenue_cents
     FROM payment_records`,
  );

  const ticketAgg = await db.queryOne<{
    open_count: number | string;
    in_progress_count: number | string;
  }>(
    `SELECT
       SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) AS open_count,
       SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END) AS in_progress_count
     FROM support_tickets`,
  );

  return {
    totalPlayers: Number(userCounts?.total_players ?? 0),
    activePlayers: Number(userCounts?.active_players ?? 0),
    suspendedPlayers: Number(userCounts?.suspended_players ?? 0),
    bannedPlayers: Number(userCounts?.banned_players ?? 0),
    betaTesters: Number(mcEntAgg?.beta_testers ?? 0),
    discordLinkedCount: Number(discordCount?.cnt ?? 0),
    minecraftLinkedCount: Number(mcCount?.cnt ?? 0),
    totalPaymentsCount: Number(paymentAgg?.total_count ?? 0),
    completedPaymentsCount: Number(paymentAgg?.completed_count ?? 0),
    pendingPaymentsCount: Number(paymentAgg?.pending_count ?? 0),
    completedRevenueCents: Number(paymentAgg?.revenue_cents ?? 0),
    totalShardsIssued: Number(mcEntAgg?.total_shards ?? 0),
    openTicketsCount: Number(ticketAgg?.open_count ?? 0),
    inProgressTicketsCount: Number(ticketAgg?.in_progress_count ?? 0),
    maplePlusSubscribersCount: Number(mcEntAgg?.maple_plus_count ?? 0),
  };
}

interface PlayerSummaryRow extends Record<string, unknown> {
  id: string;
  handle: string;
  primary_email: string | null;
  email_verified: number | boolean;
  role: string;
  account_status: string;
  beta_access: number | boolean;
  maple_plus: number | boolean;
  maple_plus_plan_id: string | null;
  maple_plus_expires_at: string | null;
  shards_balance: number;
  pending_shards_balance: number;
  created_at: string;
  updated_at: string;
  staff_note: string | null;
  discord_username: string | null;
  discord_user_id: string | null;
  guild_member_verified: number | boolean | null;
  minecraft_username: string | null;
  minecraft_uuid: string | null;
  active_sessions_count: number | string;
}

function mapPlayerSummary(row: PlayerSummaryRow): StaffPlayerSummary {
  const maplePlusActive = isMaplePlusActive(row.maple_plus_expires_at, row.maple_plus);
  return {
    id: row.id,
    handle: row.handle,
    email: row.primary_email,
    emailVerified: toBool(row.email_verified),
    role: normalizeRole(row.role),
    accountStatus: normalizeAccountStatus(row.account_status),
    betaAccess: toBool(row.beta_access),
    maplePlus: maplePlusActive,
    maplePlusActive,
    maplePlusPlanId: maplePlusActive ? normalizeMaplePlusPlanId(row.maple_plus_plan_id) : null,
    maplePlusExpiresAtIso: maplePlusActive ? row.maple_plus_expires_at : null,
    shardsBalance: Number(row.shards_balance ?? 0),
    pendingShardsBalance: Number(row.pending_shards_balance ?? 0),
    createdAtIso: row.created_at,
    updatedAtIso: row.updated_at,
    discordUsername: row.discord_username,
    discordUserId: row.discord_user_id,
    guildMemberVerified: toBool(row.guild_member_verified),
    minecraftUsername: row.minecraft_username,
    minecraftUuid: row.minecraft_uuid,
    activeSessionsCount: Number(row.active_sessions_count ?? 0),
  };
}

function fallbackMapleIconForPanelRole(
  panelRole: MapleUserRole,
  maplePlusActive: boolean,
): MapleIconPresentationDto {
  if (panelRole === 'admin') {
    return {
      permanent: true,
      unequippable: true,
      colorHex: '#EF4444',
      colorName: 'Red',
      iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.administration,
      iconAssetUrl: OFFICIAL_MAPLE_ICON_ASSETS.administration,
      source: 'primary_role',
      roleId: 'admin',
      roleName: 'Admin',
    };
  }
  if (panelRole === 'moderator') {
    return {
      permanent: true,
      unequippable: true,
      colorHex: '#06B6D4',
      colorName: 'Cyan',
      iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.moderation,
      iconAssetUrl: OFFICIAL_MAPLE_ICON_ASSETS.moderation,
      source: 'primary_role',
      roleId: 'moderation',
      roleName: 'Moderation',
    };
  }
  if (panelRole === 'staff') {
    return {
      permanent: true,
      unequippable: true,
      colorHex: '#22C55E',
      colorName: 'Green',
      iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.production,
      iconAssetUrl: OFFICIAL_MAPLE_ICON_ASSETS.production,
      source: 'primary_role',
      roleId: 'production',
      roleName: 'Production',
    };
  }
  return buildMapleIconPresentation(
    {
      id: 'player',
      slug: 'player',
      name: 'Player',
      iconColorHex: '#F4F4F5',
      iconColorName: 'Silver',
      iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.regular_user,
      iconAssetUrl: OFFICIAL_MAPLE_ICON_ASSETS.regular_user,
      displayOrder: 999,
      isStaffRole: false,
      staffPanelRole: null,
      description: 'Player',
    },
    maplePlusActive,
  );
}

export async function listPlayersForStaff(
  db: MapleDatabase,
  filters: {search?: string; role?: string; status?: string},
): Promise<StaffPlayerSummary[]> {
  const nowIso = new Date().toISOString();
  const rows = await db.queryAll<PlayerSummaryRow>(
    `SELECT
       u.id, u.handle, u.primary_email, u.email_verified, u.role, u.account_status,
       COALESCE(me.beta_access, 0) AS beta_access,
       COALESCE(me.maple_plus, 0) AS maple_plus,
       me.maple_plus_plan_id AS maple_plus_plan_id,
       me.maple_plus_expires_at AS maple_plus_expires_at,
       COALESCE(me.shards_balance, 0) AS shards_balance,
       COALESCE(me.pending_shards_balance, 0) AS pending_shards_balance,
       u.created_at, u.updated_at, u.staff_note,
       d.username AS discord_username, d.discord_user_id, d.guild_member_verified,
       m.current_username AS minecraft_username, m.minecraft_uuid,
       (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND s.revoked_at IS NULL AND s.expires_at > $1) AS active_sessions_count
     FROM maple_users u
     LEFT JOIN linked_discord_identities d ON d.user_id = u.id
     LEFT JOIN linked_minecraft_identities m ON m.user_id = u.id AND m.ownership_verified = 1
     LEFT JOIN minecraft_entitlements me ON me.minecraft_uuid = m.minecraft_uuid
     ORDER BY u.created_at DESC
     LIMIT 250`,
    [nowIso],
  );

  const search = filters.search?.trim().toLowerCase() ?? '';
  const roleFilter = filters.role && filters.role !== 'all' ? filters.role : null;
  const statusFilter = filters.status && filters.status !== 'all' ? filters.status : null;

  const filtered = rows.filter((r) => {
    if (roleFilter && normalizeRole(r.role) !== roleFilter) return false;
    if (statusFilter && normalizeAccountStatus(r.account_status) !== statusFilter) return false;
    if (!search) return true;
    return (
      r.handle.toLowerCase().includes(search) ||
      (r.primary_email?.toLowerCase().includes(search) ?? false) ||
      (r.minecraft_username?.toLowerCase().includes(search) ?? false) ||
      (r.discord_username?.toLowerCase().includes(search) ?? false) ||
      r.id.toLowerCase().includes(search)
    );
  });

  const mcItems = filtered
    .filter((r) => r.minecraft_uuid)
    .map((r) => ({
      minecraftUuid: r.minecraft_uuid!,
      linkedAdminRole: normalizeRole(r.role),
      maplePlusActive: isMaplePlusActive(r.maple_plus_expires_at, r.maple_plus),
    }));

  const presentations = await resolveIdentityPresentationsBatch(db, mcItems).catch(
    () => new Map(),
  );

  const badgeByUuid = new Map<string, PlayerBadgeDto>();
  await Promise.all(
    mcItems.map(async (item) => {
      const badges = await resolveBadgesForMinecraftUuid(db, item.minecraftUuid).catch(() => []);
      const eq = badges.find((b) => b.equipped);
      if (eq) {
        badgeByUuid.set(normalizeMinecraftUuid(item.minecraftUuid), eq);
      }
    }),
  );

  return filtered.map((r) => {
    const base = mapPlayerSummary(r);
    const normUuid = r.minecraft_uuid ? normalizeMinecraftUuid(r.minecraft_uuid) : null;
    const pres = normUuid ? presentations.get(normUuid) : undefined;
    return {
      ...base,
      primaryRole: pres?.primaryRole ?? null,
      mapleIcon: pres?.mapleIcon ?? fallbackMapleIconForPanelRole(base.role, base.maplePlusActive),
      equippedBadge: normUuid ? badgeByUuid.get(normUuid) ?? null : null,
    };
  });
}

export async function getPlayerDetailForStaff(
  db: MapleDatabase,
  userId: string,
): Promise<StaffPlayerDetail | null> {
  const nowIso = new Date().toISOString();
  const row = await db.queryOne<PlayerSummaryRow>(
    `SELECT
       u.id, u.handle, u.primary_email, u.email_verified, u.role, u.account_status,
       COALESCE(me.beta_access, 0) AS beta_access,
       COALESCE(me.maple_plus, 0) AS maple_plus,
       me.maple_plus_plan_id AS maple_plus_plan_id,
       me.maple_plus_expires_at AS maple_plus_expires_at,
       COALESCE(me.shards_balance, 0) AS shards_balance,
       COALESCE(me.pending_shards_balance, 0) AS pending_shards_balance,
       u.created_at, u.updated_at, u.staff_note,
       d.username AS discord_username, d.discord_user_id, d.guild_member_verified,
       m.current_username AS minecraft_username, m.minecraft_uuid,
       (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id AND s.revoked_at IS NULL AND s.expires_at > $1) AS active_sessions_count
     FROM maple_users u
     LEFT JOIN linked_discord_identities d ON d.user_id = u.id
     LEFT JOIN linked_minecraft_identities m ON m.user_id = u.id AND m.ownership_verified = 1
     LEFT JOIN minecraft_entitlements me ON me.minecraft_uuid = m.minecraft_uuid
     WHERE u.id = $2`,
    [nowIso, userId],
  );
  if (!row) return null;

  const authRows = await db.queryAll<{
    provider: string;
    provider_label: string;
    verified: number | boolean;
    created_at: string;
  }>(
    `SELECT provider, provider_label, verified, created_at
     FROM auth_identities WHERE user_id = $1 ORDER BY created_at ASC`,
    [userId],
  );

  const verifiedUuid = row.minecraft_uuid ? normalizeMinecraftUuid(row.minecraft_uuid) : null;
  const paymentRows = verifiedUuid
    ? await db.queryAll<PaymentRecordRow>(
        `SELECT * FROM payment_records
         WHERE minecraft_uuid = $1 OR user_id = $2 OR initiated_by_user_id = $2
         ORDER BY created_at DESC LIMIT 25`,
        [verifiedUuid, userId],
      )
    : await db.queryAll<PaymentRecordRow>(
        `SELECT * FROM payment_records
         WHERE user_id = $1 OR initiated_by_user_id = $1
         ORDER BY created_at DESC LIMIT 25`,
        [userId],
      );

  const ticketRows = await db.queryAll<SupportTicketRow>(
    `SELECT * FROM support_tickets WHERE user_id = $1 ORDER BY created_at DESC LIMIT 25`,
    [userId],
  );

  const auditLogRows = await db.queryAll<AdminAuditLogRow>(
    `SELECT * FROM admin_audit_logs WHERE target_user_id = $1 ORDER BY created_at DESC LIMIT 25`,
    [userId],
  );

  const baseSummary = mapPlayerSummary(row);
  let primaryRole: IdentityRoleDto | null = null;
  let mapleIcon: MapleIconPresentationDto = fallbackMapleIconForPanelRole(
    baseSummary.role,
    baseSummary.maplePlusActive,
  );
  let equippedBadge: PlayerBadgeDto | null = null;
  if (verifiedUuid) {
    const [presMap, badges] = await Promise.all([
      resolveIdentityPresentationsBatch(db, [
        {
          minecraftUuid: verifiedUuid,
          linkedAdminRole: baseSummary.role,
          maplePlusActive: baseSummary.maplePlusActive,
        },
      ]).catch(() => new Map()),
      resolveBadgesForMinecraftUuid(db, verifiedUuid).catch(() => [] as PlayerBadgeDto[]),
    ]);
    const pres = presMap.get(verifiedUuid);
    if (pres) {
      primaryRole = pres.primaryRole;
      mapleIcon = pres.mapleIcon;
    }
    equippedBadge = badges.find((b) => b.equipped) ?? null;
  }

  return {
    ...baseSummary,
    primaryRole,
    mapleIcon,
    equippedBadge,
    staffNote: row.staff_note,
    authProviders: authRows.map((a) => ({
      provider: a.provider,
      label: a.provider_label,
      verified: toBool(a.verified),
      addedAtIso: a.created_at,
    })),
    recentPayments: paymentRows.map(mapPaymentRecord),
    supportTickets: ticketRows.map(mapSupportTicket),
    auditLogs: auditLogRows.map(mapAdminAuditLog),
  };
}

async function writeAccountAuditLog(
  exec: SqlExecutor,
  entry: {
    actorUserId: string;
    actorHandle?: string | null;
    targetUserId: string;
    targetHandle: string;
    actionType: string;
    reason: string;
    nowIso: string;
  },
): Promise<void> {
  let actorHandle = entry.actorHandle ?? null;
  if (!actorHandle) {
    const actor = await exec.queryOne<{handle: string}>(
      `SELECT handle FROM maple_users WHERE id = $1`,
      [entry.actorUserId],
    );
    actorHandle = actor?.handle ?? entry.actorUserId;
  }
  await exec.execute(
    `INSERT INTO admin_audit_logs (
       id, actor_user_id, actor_handle, target_user_id, target_handle,
       action_type, previous_balance, amount_removed, new_balance, reason, created_at
     ) VALUES ($1, $2, $3, $4, $5, $6, 0, 0, 0, $7, $8)`,
    [
      `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
      entry.actorUserId,
      actorHandle,
      entry.targetUserId,
      entry.targetHandle,
      entry.actionType,
      entry.reason.slice(0, 500),
      entry.nowIso,
    ],
  );
}

const HIGHER_ROLE_ERROR = 'You can only do this for accounts below your own staff role.';
const OWN_BENEFIT_ERROR = 'Ask an admin to change Shards, Maple+ or beta access on your own account.';

/** Non-admin staff may not give value to themselves, or to accounts at or above their own role. */
async function checkMayChangeMinecraftValue(
  exec: SqlExecutor,
  actor: {userId: string; role: MapleUserRole},
  minecraftUuid: string | null,
): Promise<{ok: true} | {ok: false; status: number; error: string}> {
  if (actor.role === 'admin' || !minecraftUuid) return {ok: true};
  const owner = await exec.queryOne<{id: string; role: string}>(
    `SELECT u.id, u.role
     FROM linked_minecraft_identities m
     INNER JOIN maple_users u ON u.id = m.user_id
     WHERE m.minecraft_uuid = $1`,
    [minecraftUuid],
  );
  if (!owner) return {ok: true};
  if (owner.id === actor.userId) return {ok: false, status: 403, error: OWN_BENEFIT_ERROR};
  if (!canActOnRole(actor.role, normalizeRole(owner.role))) {
    return {ok: false, status: 403, error: HIGHER_ROLE_ERROR};
  }
  return {ok: true};
}

export async function updatePlayerByStaff(
  db: MapleDatabase,
  params: {
    actorUserId: string;
    actorRole: MapleUserRole;
    targetUserId: string;
    targetMinecraftUuid?: string;
    role?: MapleUserRole;
    accountStatus?: MapleAccountStatus;
    betaAccess?: boolean;
    maplePlusAction?: 'grant_3m' | 'grant_6m' | 'grant_12m' | 'revoke';
    staffNote?: string | null;
    shardsDelta?: number;
    shardsReason?: string;
  },
): Promise<{ok: true; player: StaffPlayerDetail} | {ok: false; status: number; error: string}> {
  const target = await db.queryOne<{
    id: string;
    handle: string;
    primary_email: string | null;
    role: string;
    account_status: string;
    staff_note: string | null;
  }>(
    `SELECT id, handle, primary_email, role, account_status, staff_note
     FROM maple_users WHERE id = $1`,
    [params.targetUserId],
  );
  if (!target) {
    return {ok: false, status: 404, error: 'Player not found.'};
  }

  const isSelf = target.id === params.actorUserId;
  if (!isSelf && !canActOnRole(params.actorRole, normalizeRole(target.role))) {
    return {ok: false, status: 403, error: HIGHER_ROLE_ERROR};
  }

  if (params.role !== undefined) {
    if (params.actorRole !== 'admin') {
      return {ok: false, status: 403, error: 'Only admins can change player staff roles.'};
    }
    if (params.targetUserId === params.actorUserId && params.role !== 'admin') {
      return {ok: false, status: 400, error: 'You cannot demote your own admin role.'};
    }
  }

  if (
    params.accountStatus !== undefined &&
    params.targetUserId === params.actorUserId &&
    params.accountStatus !== 'active'
  ) {
    return {ok: false, status: 400, error: 'You cannot suspend or ban your own account.'};
  }

  const delta = typeof params.shardsDelta === 'number' && Number.isFinite(params.shardsDelta)
    ? Math.trunc(params.shardsDelta)
    : 0;
  if (Math.abs(delta) > 1_000_000) {
    return {ok: false, status: 400, error: "Maple Shards adjustment cannot exceed 1,000,000 per action."};
  }

  const touchesMcEntitlements =
    params.betaAccess !== undefined || params.maplePlusAction !== undefined || delta !== 0;

  let targetMcUuid: string | null = null;
  if (params.targetMinecraftUuid?.trim()) {
    const candidate = normalizeMinecraftUuid(params.targetMinecraftUuid);
    if (!/^[0-9a-f]{32}$/.test(candidate)) {
      return {ok: false, status: 400, error: 'Invalid target Minecraft UUID format.'};
    }
    targetMcUuid = candidate;
  } else {
    const linkedMc = await db.queryOne<{minecraft_uuid: string; ownership_verified: number | boolean}>(
      `SELECT minecraft_uuid, ownership_verified FROM linked_minecraft_identities WHERE user_id = $1`,
      [target.id],
    );
    if (linkedMc && toBool(linkedMc.ownership_verified)) {
      targetMcUuid = normalizeMinecraftUuid(linkedMc.minecraft_uuid);
    }
  }

  if (touchesMcEntitlements && !targetMcUuid) {
    return {
      ok: false,
      status: 400,
      error:
        'A verified Minecraft UUID is required before modifying Shards, Maple+, or Beta Access.',
    };
  }
  if (touchesMcEntitlements) {
    if (isSelf && params.actorRole !== 'admin') {
      return {ok: false, status: 403, error: OWN_BENEFIT_ERROR};
    }
    const allowed = await checkMayChangeMinecraftValue(
      db,
      {userId: params.actorUserId, role: params.actorRole},
      targetMcUuid,
    );
    if (!allowed.ok) return allowed;
  }

  const nextRole = params.role ?? normalizeRole(target.role);
  const nextStatus = params.accountStatus ?? normalizeAccountStatus(target.account_status);
  const nextNote =
    params.staffNote !== undefined
      ? (params.staffNote ? params.staffNote.trim().slice(0, 1000) : null)
      : target.staff_note;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const lockClause = db.dialect === 'postgres' ? ' FOR UPDATE' : '';

  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE maple_users
       SET role = $1, account_status = $2, staff_note = $3, updated_at = $4
       WHERE id = $5`,
      [nextRole, nextStatus, nextNote, nowIso, target.id],
    );

    const previousRole = normalizeRole(target.role);
    if (nextRole !== previousRole) {
      await writeAccountAuditLog(tx, {
        actorUserId: params.actorUserId,
        targetUserId: target.id,
        targetHandle: target.handle,
        actionType: 'account_role_changed',
        reason: `Role changed from ${previousRole} to ${nextRole}`,
        nowIso,
      });
    }
    const previousStatus = normalizeAccountStatus(target.account_status);
    if (nextStatus !== previousStatus) {
      await writeAccountAuditLog(tx, {
        actorUserId: params.actorUserId,
        targetUserId: target.id,
        targetHandle: target.handle,
        actionType: 'account_status_changed',
        reason: `Account status changed from ${previousStatus} to ${nextStatus}`,
        nowIso,
      });
    }

    if (nextStatus !== 'active') {
      await tx.execute(
        `UPDATE sessions SET revoked_at = $1 WHERE user_id = $2 AND revoked_at IS NULL`,
        [nowIso, target.id],
      );
      await tx.execute(
        `UPDATE launcher_sessions
         SET revoked_at = $1, revoke_reason = 'account_status_changed'
         WHERE user_id = $2 AND revoked_at IS NULL`,
        [nowIso, target.id],
      );
    }

    if (touchesMcEntitlements && targetMcUuid) {
      await ensureMinecraftEntitlementRow(tx, {minecraftUuid: targetMcUuid});
      const ent = await tx.queryOne<{
        beta_access: number | boolean;
        maple_plus: number | boolean;
        maple_plus_plan_id: string | null;
        maple_plus_expires_at: string | null;
        shards_balance: number;
      }>(
        `SELECT beta_access, maple_plus, maple_plus_plan_id, maple_plus_expires_at, shards_balance
         FROM minecraft_entitlements
         WHERE minecraft_uuid = $1${lockClause}`,
        [targetMcUuid],
      );

      const prevBalance = Number(ent?.shards_balance ?? 0);
      const nextBalance = Math.max(0, prevBalance + delta);

      await tx.execute(
        `UPDATE minecraft_entitlements
         SET shards_balance = $1, updated_at = $2
         WHERE minecraft_uuid = $3`,
        [nextBalance, nowIso, targetMcUuid],
      );

      if (params.betaAccess === true) {
        await grantEntitlement(tx, {
          id: `ent_beta_${targetMcUuid}`,
          minecraftUuid: targetMcUuid,
          entitlementType: 'beta_access',
          itemKey: 'beta_access',
          source: 'admin_grant',
          grantedByUserId: params.actorUserId,
          metadata: {grantedByStaff: params.actorUserId},
          nowIso,
        });
      } else if (params.betaAccess === false) {
        await revokeAdminGrantsForMinecraftUuid(tx, {
          minecraftUuid: targetMcUuid,
          entitlementType: 'beta_access',
          itemKey: 'beta_access',
          revokedByUserId: params.actorUserId,
          reason: 'Beta access revoked by staff',
          nowIso,
        });
      }

      if (params.maplePlusAction === 'revoke') {
        await revokeAdminGrantsForMinecraftUuid(tx, {
          minecraftUuid: targetMcUuid,
          entitlementType: 'maple_plus',
          revokedByUserId: params.actorUserId,
          reason: 'Admin Maple+ grant revoked by staff',
          nowIso,
        });
      } else if (
        params.maplePlusAction === 'grant_3m' ||
        params.maplePlusAction === 'grant_6m' ||
        params.maplePlusAction === 'grant_12m'
      ) {
        const planKey = params.maplePlusAction.replace('grant_', '') as MaplePlusPlanId;
        const plan = MAPLE_PLUS_PLAN_CONFIG[planKey];
        const currentExpiryMs = ent?.maple_plus_expires_at ? Date.parse(ent.maple_plus_expires_at) : 0;
        const baseMs = Number.isFinite(currentExpiryMs) && currentExpiryMs > nowMs ? currentExpiryMs : nowMs;
        const grantedExpiresIso = new Date(baseMs + plan.durationDays * 86_400_000).toISOString();
        await grantEntitlement(tx, {
          id: `ent_mpadm_${targetMcUuid}`,
          minecraftUuid: targetMcUuid,
          entitlementType: 'maple_plus',
          itemKey: `maple-plus-${plan.id}`,
          source: 'admin_grant',
          grantedByUserId: params.actorUserId,
          expiresAtIso: grantedExpiresIso,
          metadata: {planId: plan.id, grantedByStaff: params.actorUserId},
          nowIso,
        });
      }

      const recomputed = await recomputeMinecraftAggregateEntitlements(tx, targetMcUuid, nowIso);
      const nextMaplePlus = recomputed.maplePlusActive ? 1 : 0;
      const nextMaplePlusPlanId = recomputed.maplePlusPlanId;
      const nextMaplePlusExpiresAt = recomputed.maplePlusExpiresAtIso;

      if (delta !== 0) {
        const paymentId = `pay_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
        const cleanReason =
          (params.shardsReason ?? '').trim().slice(0, 300) || 'Manual staff balance adjustment';
        await tx.execute(
          `INSERT INTO payment_records (
             id, user_id, minecraft_uuid, initiated_by_user_id, player_handle, player_email,
             bundle_id, bundle_name, shards_amount, amount_cents, currency, provider, provider_tx_id,
             payer_email, payment_method, status, shards_credited,
             verification_source, delivery_status, delivered_at,
             notes, reviewed_by_user_id, created_at, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 0, 'NONE', 'staff_adjustment', NULL, NULL, 'staff_panel', 'completed', 1, 'staff_manual', 'delivered', $10, $11, $12, $13, $14)`,
          [
            paymentId,
            target.id,
            targetMcUuid,
            target.id,
            target.handle,
            target.primary_email,
            delta >= 0 ? 'staff-grant' : 'staff-deduct',
            delta >= 0 ? "Staff Maple Shards Grant" : "Staff Maple Shards Adjustment",
            delta,
            nowIso,
            cleanReason,
            params.actorUserId,
            nowIso,
            nowIso,
          ],
        );
        const actualDelta = nextBalance - prevBalance;
        await tx.execute(
          `INSERT INTO minecraft_shards_ledger (
             id, minecraft_uuid, initiated_by_user_id, payment_record_id, entry_type,
             delta_shards, balance_after, reference_id, description, created_at
           ) VALUES ($1, $2, $3, $4, 'staff_adjustment', $5, $6, $7, $8, $9)`,
          [
            `mcled_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
            targetMcUuid,
            params.actorUserId,
            paymentId,
            actualDelta,
            nextBalance,
            paymentId,
            cleanReason,
            nowIso,
          ],
        );
        await tx.execute(
          `INSERT INTO financial_audit_logs (
             id, event_type, source, actor_type, actor_id, user_id, minecraft_uuid, payment_record_id,
             product_id, amount_cents, currency, details_json, created_at
           ) VALUES ($1, 'staff_shards_adjusted', 'staff_manual', 'staff', $2, $3, $4, $5, $6, 0, 'NONE', $7, $8)`,
          [
            `faud_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`,
            params.actorUserId,
            target.id,
            targetMcUuid,
            paymentId,
            delta >= 0 ? 'staff-grant' : 'staff-deduct',
            JSON.stringify({requestedDelta: delta, actualDelta, balanceAfter: nextBalance, reason: cleanReason, minecraftUuid: targetMcUuid}),
            nowIso,
          ],
        );
      }

      if (params.maplePlusAction) {
        await tx.execute(
          `INSERT INTO financial_audit_logs (
             id, event_type, source, actor_type, actor_id, user_id, minecraft_uuid,
             product_id, amount_cents, currency, details_json, created_at
           ) VALUES ($1, $2, 'staff_manual', 'staff', $3, $4, $5, $6, 0, 'NONE', $7, $8)`,
          [
            `faud_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`,
            params.maplePlusAction === 'revoke' ? 'staff_maple_plus_revoked' : 'staff_maple_plus_granted',
            params.actorUserId,
            target.id,
            targetMcUuid,
            nextMaplePlusPlanId ? `maple-plus-${nextMaplePlusPlanId}` : 'maple-plus',
            JSON.stringify({
              action: params.maplePlusAction,
              maplePlusActive: nextMaplePlus === 1,
              planId: nextMaplePlusPlanId,
              expiresAtIso: nextMaplePlusExpiresAt,
              minecraftUuid: targetMcUuid,
            }),
            nowIso,
          ],
        );
      }
    }
  });

  const detail = await getPlayerDetailForStaff(db, target.id);
  if (!detail) return {ok: false, status: 404, error: 'Player not found after update.'};
  return {ok: true, player: detail};
}

export async function revokePlayerSessionsByStaff(
  db: MapleDatabase,
  targetUserId: string,
  actor: {userId: string; handle: string; role: MapleUserRole},
): Promise<{ok: true} | {ok: false; status: number; error: string}> {
  const target = await db.queryOne<{id: string; handle: string; role: string}>(
    `SELECT id, handle, role FROM maple_users WHERE id = $1`,
    [targetUserId],
  );
  if (!target) return {ok: false, status: 404, error: 'Player not found.'};
  if (target.id !== actor.userId && !canActOnRole(actor.role, normalizeRole(target.role))) {
    return {ok: false, status: 403, error: HIGHER_ROLE_ERROR};
  }

  const nowIso = new Date().toISOString();
  await db.execute(
    `UPDATE sessions SET revoked_at = $1 WHERE user_id = $2 AND revoked_at IS NULL`,
    [nowIso, targetUserId],
  );
  await db.execute(
    `UPDATE launcher_sessions
     SET revoked_at = $1, revoke_reason = 'staff_revoked'
     WHERE user_id = $2 AND revoked_at IS NULL`,
    [nowIso, targetUserId],
  );
  await writeAccountAuditLog(db, {
    actorUserId: actor.userId,
    actorHandle: actor.handle,
    targetUserId: target.id,
    targetHandle: target.handle,
    actionType: 'sessions_revoked',
    reason: 'All website and launcher sessions revoked',
    nowIso,
  });
  return {ok: true};
}

interface AdminAuditLogRow extends Record<string, unknown> {
  id: string;
  actor_user_id: string;
  actor_handle: string;
  target_user_id: string;
  target_handle: string;
  action_type: string;
  previous_balance: number;
  amount_removed: number;
  new_balance: number;
  reason: string | null;
  created_at: string;
}

function mapAdminAuditLog(row: AdminAuditLogRow): AdminAuditLogRecord {
  return {
    id: row.id,
    actorUserId: row.actor_user_id,
    actorHandle: row.actor_handle,
    targetUserId: row.target_user_id,
    targetHandle: row.target_handle,
    actionType: row.action_type,
    previousBalance: Number(row.previous_balance ?? 0),
    amountRemoved: Number(row.amount_removed ?? 0),
    newBalance: Number(row.new_balance ?? 0),
    reason: row.reason ?? null,
    createdAtIso: row.created_at,
  };
}

export async function clearPlayerShardsByStaff(
  db: MapleDatabase,
  params: {
    actorUserId: string;
    actorHandle: string;
    actorRole: MapleUserRole;
    targetUserId: string;
    reason?: string;
  },
): Promise<
  | {ok: true; player: StaffPlayerDetail; auditLog: AdminAuditLogRecord}
  | {ok: false; status: number; error: string}
> {
  if (!isStaffRole(params.actorRole)) {
    return {ok: false, status: 403, error: 'Staff permissions are required for this action.'};
  }

  const lockClause = db.dialect === 'postgres' ? ' FOR UPDATE' : '';
  const txResult = await db.transaction(async (tx) => {
    const target = await tx.queryOne<{
      id: string;
      handle: string;
      role: string;
    }>(
      `SELECT id, handle, role FROM maple_users WHERE id = $1${lockClause}`,
      [params.targetUserId],
    );
    if (!target) {
      return {ok: false as const, status: 404, error: 'Player not found.'};
    }
    if (
      target.id !== params.actorUserId &&
      !canActOnRole(params.actorRole, normalizeRole(target.role))
    ) {
      return {ok: false as const, status: 403, error: HIGHER_ROLE_ERROR};
    }

    const linkedMc = await tx.queryOne<{
      minecraft_uuid: string;
      ownership_verified: number | boolean;
    }>(
      `SELECT minecraft_uuid, ownership_verified FROM linked_minecraft_identities WHERE user_id = $1`,
      [target.id],
    );
    if (!linkedMc || !toBool(linkedMc.ownership_verified)) {
      return {
        ok: false as const,
        status: 400,
        error: 'Player does not have a verified Minecraft account linked.',
      };
    }

    const mcUuid = await ensureMinecraftEntitlementRow(tx, {
      minecraftUuid: linkedMc.minecraft_uuid,
    });
    const mcEnt = await tx.queryOne<{shards_balance: number}>(
      `SELECT shards_balance FROM minecraft_entitlements WHERE minecraft_uuid = $1${lockClause}`,
      [mcUuid],
    );

    const previousBalance = Math.max(0, Number(mcEnt?.shards_balance ?? 0));
    const amountRemoved = previousBalance;
    const newBalance = 0;
    const nowIso = new Date().toISOString();
    const cleanReason =
      typeof params.reason === 'string' && params.reason.trim()
        ? params.reason.trim().slice(0, 500)
        : null;
    const auditId = `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

    await tx.execute(
      `UPDATE minecraft_entitlements SET shards_balance = 0, updated_at = $1 WHERE minecraft_uuid = $2`,
      [nowIso, mcUuid],
    );

    if (amountRemoved > 0) {
      await tx.execute(
        `INSERT INTO minecraft_shards_ledger (
           id, minecraft_uuid, initiated_by_user_id, payment_record_id, entry_type,
           delta_shards, balance_after, reference_id, description, created_at
         ) VALUES ($1, $2, $3, NULL, 'staff_adjustment', $4, 0, $5, $6, $7)`,
        [
          `mcled_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
          mcUuid,
          params.actorUserId,
          -amountRemoved,
          auditId,
          cleanReason ?? 'Staff cleared Maple Shards balance',
          nowIso,
        ],
      );
    }

    await tx.execute(
      `INSERT INTO admin_audit_logs (
         id, actor_user_id, actor_handle, target_user_id, target_handle,
         action_type, previous_balance, amount_removed, new_balance, reason, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        auditId,
        params.actorUserId,
        params.actorHandle,
        target.id,
        target.handle,
        'clear_shards_balance',
        previousBalance,
        amountRemoved,
        newBalance,
        cleanReason,
        nowIso,
      ],
    );

    const auditLog: AdminAuditLogRecord = {
      id: auditId,
      actorUserId: params.actorUserId,
      actorHandle: params.actorHandle,
      targetUserId: target.id,
      targetHandle: target.handle,
      actionType: 'clear_shards_balance',
      previousBalance,
      amountRemoved,
      newBalance,
      reason: cleanReason,
      createdAtIso: nowIso,
    };

    return {ok: true as const, targetId: target.id, auditLog};
  });

  if (!txResult.ok) {
    return txResult;
  }

  const detail = await getPlayerDetailForStaff(db, txResult.targetId);
  if (!detail) {
    return {ok: false, status: 404, error: "Player not found after clearing Maple Shards balance."};
  }

  return {ok: true, player: detail, auditLog: txResult.auditLog};
}

export async function deletePlayerByAdmin(
  db: MapleDatabase,
  params: {
    actorUserId: string;
    actorHandle: string;
    actorRole: MapleUserRole;
    targetUserId: string;
    reason?: string;
  },
): Promise<
  | {
      ok: true;
      deletedUserId: string;
      deletedHandle: string;
      discordUserId: string | null;
      auditLog: AdminAuditLogRecord;
    }
  | {ok: false; status: number; error: string}
> {
  if (params.actorRole !== 'admin') {
    return {ok: false, status: 403, error: 'Only administrators can delete user accounts.'};
  }
  if (params.targetUserId === params.actorUserId) {
    return {
      ok: false,
      status: 400,
      error: 'You cannot delete your own account from the admin panel.',
    };
  }

  const lockClause = db.dialect === 'postgres' ? ' FOR UPDATE' : '';
  return db.transaction(async (tx) => {
    const target = await tx.queryOne<{
      id: string;
      handle: string;
      primary_email_lower: string | null;
      role: string;
    }>(
      `SELECT id, handle, primary_email_lower, role
       FROM maple_users
       WHERE id = $1${lockClause}`,
      [params.targetUserId],
    );
    if (!target) {
      return {ok: false as const, status: 404, error: 'Player not found.'};
    }

    if (normalizeRole(target.role) === 'admin') {
      const otherAdmins = await tx.queryOne<{cnt: number | string}>(
        `SELECT COUNT(*) AS cnt FROM maple_users WHERE role = 'admin' AND id <> $1`,
        [target.id],
      );
      if (Number(otherAdmins?.cnt ?? 0) === 0) {
        return {
          ok: false as const,
          status: 400,
          error: 'Cannot delete the last remaining administrator account.',
        };
      }
    }

    const discordRow = await tx.queryOne<{discord_user_id: string}>(
      `SELECT discord_user_id FROM linked_discord_identities WHERE user_id = $1`,
      [target.id],
    );

    const mcEntRow = await tx.queryOne<{shards_balance: number}>(
      `SELECT me.shards_balance
       FROM linked_minecraft_identities m
       INNER JOIN minecraft_entitlements me ON me.minecraft_uuid = m.minecraft_uuid
       WHERE m.user_id = $1 AND m.ownership_verified = 1`,
      [target.id],
    );

    const previousBalance = Math.max(0, Number(mcEntRow?.shards_balance ?? 0));
    const cleanReason =
      typeof params.reason === 'string' && params.reason.trim()
        ? params.reason.trim().slice(0, 500)
        : 'Account deleted by administrator';
    const nowIso = new Date().toISOString();
    const auditId = `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

    await cleanupUserReferencesBeforeDelete(tx, {
      userId: target.id,
      primaryEmailLower: target.primary_email_lower,
    });

    await tx.execute(`DELETE FROM maple_users WHERE id = $1`, [target.id]);

    await tx.execute(
      `INSERT INTO admin_audit_logs (
         id, actor_user_id, actor_handle, target_user_id, target_handle,
         action_type, previous_balance, amount_removed, new_balance, reason, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        auditId,
        params.actorUserId,
        params.actorHandle,
        target.id,
        target.handle,
        'delete_account',
        previousBalance,
        0,
        previousBalance,
        cleanReason,
        nowIso,
      ],
    );

    const auditLog: AdminAuditLogRecord = {
      id: auditId,
      actorUserId: params.actorUserId,
      actorHandle: params.actorHandle,
      targetUserId: target.id,
      targetHandle: target.handle,
      actionType: 'delete_account',
      previousBalance,
      amountRemoved: 0,
      newBalance: previousBalance,
      reason: cleanReason,
      createdAtIso: nowIso,
    };

    return {
      ok: true as const,
      deletedUserId: target.id,
      deletedHandle: target.handle,
      discordUserId: discordRow?.discord_user_id ?? null,
      auditLog,
    };
  });
}

export async function listAdminAuditLogsForStaff(
  db: MapleDatabase,
  filters: {targetUserId?: string; search?: string; limit?: number} = {},
): Promise<AdminAuditLogRecord[]> {
  const limit = Math.min(250, Math.max(1, Math.trunc(filters.limit ?? 150)));
  const rows = filters.targetUserId
    ? await db.queryAll<AdminAuditLogRow>(
        `SELECT * FROM admin_audit_logs WHERE target_user_id = $1 ORDER BY created_at DESC LIMIT $2`,
        [filters.targetUserId, limit],
      )
    : await db.queryAll<AdminAuditLogRow>(
        `SELECT * FROM admin_audit_logs ORDER BY created_at DESC LIMIT $1`,
        [limit],
      );

  const search = filters.search?.trim().toLowerCase() ?? '';
  return rows
    .filter((r) => {
      if (!search) return true;
      return (
        r.id.toLowerCase().includes(search) ||
        r.actor_handle.toLowerCase().includes(search) ||
        r.target_handle.toLowerCase().includes(search) ||
        r.target_user_id.toLowerCase().includes(search) ||
        r.action_type.toLowerCase().includes(search) ||
        (r.reason?.toLowerCase().includes(search) ?? false)
      );
    })
    .map(mapAdminAuditLog);
}

interface PaymentRecordRow extends Record<string, unknown> {
  id: string;
  user_id: string | null;
  minecraft_uuid?: string | null;
  initiated_by_user_id?: string | null;
  player_handle: string;
  player_email: string | null;
  bundle_id: string;
  bundle_name: string;
  shards_amount: number;
  amount_cents: number;
  currency: string;
  provider: string;
  provider_tx_id: string | null;
  payer_email: string | null;
  payment_method: string | null;
  status: string;
  shards_credited: number | boolean;
  verification_source?: string | null;
  delivery_status?: string | null;
  tebex_basket_ident?: string | null;
  tebex_package_id?: string | null;
  tebex_recurring_reference?: string | null;
  delivered_at?: string | null;
  refunded_at?: string | null;
  disputed_at?: string | null;
  notes: string | null;
  reviewed_by_user_id: string | null;
  created_at: string;
  updated_at: string;
}

function mapPaymentRecord(row: PaymentRecordRow): StaffPaymentRecord {
  const credited = toBool(row.shards_credited);
  return {
    id: row.id,
    userId: row.user_id,
    minecraftUuid: row.minecraft_uuid ?? null,
    initiatedByUserId: row.initiated_by_user_id ?? row.user_id ?? null,
    playerHandle: row.player_handle,
    playerEmail: row.player_email,
    bundleId: row.bundle_id,
    bundleName: row.bundle_name,
    shardsAmount: Number(row.shards_amount ?? 0),
    amountCents: Number(row.amount_cents ?? 0),
    currency: row.currency,
    provider: row.provider,
    providerTxId: row.provider_tx_id,
    payerEmail: row.payer_email,
    paymentMethod: row.payment_method,
    status: normalizePaymentStatus(row.status),
    shardsCredited: credited,
    verificationSource: row.verification_source ?? 'staff_manual',
    deliveryStatus: row.delivery_status ?? (credited ? 'delivered' : 'pending'),
    tebexBasketIdent: row.tebex_basket_ident ?? null,
    tebexPackageId: row.tebex_package_id ?? null,
    tebexRecurringReference: row.tebex_recurring_reference ?? null,
    notes: row.notes,
    reviewedByUserId: row.reviewed_by_user_id,
    createdAtIso: row.created_at,
    updatedAtIso: row.updated_at,
  };
}

export async function listPaymentsForStaff(
  db: MapleDatabase,
  filters: {search?: string; status?: string},
): Promise<StaffPaymentRecord[]> {
  const rows = await db.queryAll<PaymentRecordRow>(
    `SELECT * FROM payment_records ORDER BY created_at DESC LIMIT 250`,
  );
  const search = filters.search?.trim().toLowerCase() ?? '';
  const statusFilter = filters.status && filters.status !== 'all' ? filters.status : null;

  return rows
    .filter((r) => {
      if (statusFilter && normalizePaymentStatus(r.status) !== statusFilter) return false;
      if (!search) return true;
      return (
        r.id.toLowerCase().includes(search) ||
        r.player_handle.toLowerCase().includes(search) ||
        (r.player_email?.toLowerCase().includes(search) ?? false) ||
        (r.payer_email?.toLowerCase().includes(search) ?? false) ||
        (r.provider_tx_id?.toLowerCase().includes(search) ?? false) ||
        (r.tebex_basket_ident?.toLowerCase().includes(search) ?? false) ||
        (r.tebex_package_id?.toLowerCase().includes(search) ?? false) ||
        r.bundle_name.toLowerCase().includes(search)
      );
    })
    .map(mapPaymentRecord);
}

export async function getPaymentDetailForStaff(
  db: MapleDatabase,
  paymentId: string,
): Promise<StaffPaymentRecord | null> {
  const row = await db.queryOne<PaymentRecordRow>(
    `SELECT * FROM payment_records WHERE id = $1`,
    [paymentId],
  );
  return row ? mapPaymentRecord(row) : null;
}

export async function createPaymentRecordByStaff(
  db: MapleDatabase,
  params: {
    actorUserId: string;
    actorRole: MapleUserRole;
    playerIdentifier: string;
    bundleId: string;
    bundleName: string;
    shardsAmount: number;
    amountCents: number;
    currency: string;
    provider: string;
    providerTxId?: string;
    payerEmail?: string;
    paymentMethod?: string;
    status: PaymentStatus;
    notes?: string;
  },
): Promise<{ok: true; payment: StaffPaymentRecord} | {ok: false; status: number; error: string}> {
  const rawIdent = params.playerIdentifier.trim();
  const ident = rawIdent.replace(/^@+/, '').toLowerCase();
  if (!ident) {
    return {ok: false, status: 400, error: 'Enter the player handle, email, user ID, or Minecraft UUID.'};
  }

  const normalizedProvider = (params.provider || 'manual_grant').trim().toLowerCase();
  const normalizedMethod = (params.paymentMethod || 'manual').trim().toLowerCase();

  if (
    normalizedProvider === 'tebex' ||
    normalizedProvider === 'tebex_webhook' ||
    normalizedMethod === 'tebex'
  ) {
    return {
      ok: false,
      status: 400,
      error:
        'Tebex payments are verified exclusively via signed Tebex webhooks and cannot be manually logged as Tebex-verified.',
    };
  }

  let user = await db.queryOne<{
    id: string;
    handle: string;
    primary_email: string | null;
  }>(
    `SELECT id, handle, primary_email
     FROM maple_users
     WHERE id = $1 OR handle_lower = $2 OR primary_email_lower = $2`,
    [rawIdent, ident],
  );

  let targetMcUuid: string | null = null;
  const candidateUuid = normalizeMinecraftUuid(rawIdent);
  if (/^[0-9a-f]{32}$/.test(candidateUuid)) {
    const mcEnt = await db.queryOne<{minecraft_uuid: string; current_username: string | null}>(
      `SELECT minecraft_uuid, current_username FROM minecraft_entitlements WHERE minecraft_uuid = $1`,
      [candidateUuid],
    );
    const linked = await db.queryOne<{user_id: string}>(
      `SELECT user_id FROM linked_minecraft_identities WHERE minecraft_uuid = $1 AND ownership_verified = 1`,
      [candidateUuid],
    );
    if (linked) {
      user = await db.queryOne<{id: string; handle: string; primary_email: string | null}>(
        `SELECT id, handle, primary_email FROM maple_users WHERE id = $1`,
        [linked.user_id],
      );
    }
    if (mcEnt || linked) {
      targetMcUuid = candidateUuid;
    }
  }

  if (!user && !targetMcUuid) {
    return {ok: false, status: 404, error: 'Player account not found for that handle, email, or Minecraft UUID.'};
  }

  if (!targetMcUuid && user) {
    const linked = await db.queryOne<{minecraft_uuid: string; ownership_verified: number | boolean}>(
      `SELECT minecraft_uuid, ownership_verified FROM linked_minecraft_identities WHERE user_id = $1`,
      [user.id],
    );
    if (linked && toBool(linked.ownership_verified)) {
      targetMcUuid = normalizeMinecraftUuid(linked.minecraft_uuid);
    }
  }

  if (!targetMcUuid) {
    return {
      ok: false,
      status: 400,
      error: 'A verified Minecraft UUID is required before recording Minecraft Shards payments.',
    };
  }

  const shardsAmount = Math.trunc(params.shardsAmount);
  const isManualGrant =
    ['manual', 'manual_grant', 'staff_adjustment', 'staff_grant', 'staff_manual', 'grant'].includes(
      normalizedProvider,
    ) || ['manual', 'staff_panel', 'staff_grant', 'grant'].includes(normalizedMethod);
  const amountCents = isManualGrant ? 0 : Math.max(0, Math.trunc(params.amountCents));
  const currency = isManualGrant ? 'NONE' : (params.currency || 'USD').trim().toUpperCase().slice(0, 8);
  if (!Number.isFinite(shardsAmount) || shardsAmount === 0) {
    return {ok: false, status: 400, error: "Maple Shards amount must be a non-zero integer."};
  }
  const maxShards = params.actorRole === 'admin' ? 10_000_000 : 1_000_000;
  if (Math.abs(shardsAmount) > maxShards) {
    return {
      ok: false,
      status: 400,
      error: `Maple Shards amount cannot exceed ${maxShards.toLocaleString('en-US')} per record.`,
    };
  }
  const allowed = await checkMayChangeMinecraftValue(
    db,
    {userId: params.actorUserId, role: params.actorRole},
    targetMcUuid,
  );
  if (!allowed.ok) return allowed;

  const nowIso = new Date().toISOString();
  const id = `pay_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const shouldCredit = params.status === 'completed' ? 1 : 0;
  const deliveryStatus =
    shouldCredit === 1
      ? 'delivered'
      : params.status === 'refunded' || params.status === 'disputed'
        ? 'revoked'
        : 'pending';
  const cleanBundleId = params.bundleId.trim().slice(0, 64) || 'custom-bundle';
  const cleanBundleName = params.bundleName.trim().slice(0, 80) || "Maple Shards Bundle";
  const lockClause = db.dialect === 'postgres' ? ' FOR UPDATE' : '';

  await db.transaction(async (tx) => {
    const normUuid = await ensureMinecraftEntitlementRow(tx, {minecraftUuid: targetMcUuid!});
    const mcEnt = await tx.queryOne<{
      minecraft_uuid: string;
      current_username: string | null;
      shards_balance: number;
    }>(
      `SELECT minecraft_uuid, current_username, shards_balance
       FROM minecraft_entitlements
       WHERE minecraft_uuid = $1${lockClause}`,
      [normUuid],
    );

    await tx.execute(
      `INSERT INTO payment_records (
         id, user_id, minecraft_uuid, initiated_by_user_id, player_handle, player_email,
         bundle_id, bundle_name, shards_amount, amount_cents, currency, provider, provider_tx_id,
         payer_email, payment_method, status, shards_credited,
         verification_source, delivery_status, delivered_at,
         notes, reviewed_by_user_id, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, 'staff_manual', $18, $19, $20, $21, $22, $23)`,
      [
        id,
        user?.id ?? null,
        normUuid,
        user?.id ?? params.actorUserId,
        mcEnt?.current_username ?? user?.handle ?? normUuid.slice(0, 12),
        user?.primary_email ?? null,
        cleanBundleId,
        cleanBundleName,
        shardsAmount,
        amountCents,
        currency,
        (params.provider || 'manual_grant').trim().slice(0, 48),
        params.providerTxId?.trim().slice(0, 120) || null,
        params.payerEmail?.trim().slice(0, 160) || null,
        params.paymentMethod?.trim().slice(0, 64) || 'manual',
        params.status,
        shouldCredit,
        deliveryStatus,
        shouldCredit === 1 ? nowIso : null,
        params.notes?.trim().slice(0, 500) || null,
        params.actorUserId,
        nowIso,
        nowIso,
      ],
    );

    if (shouldCredit) {
      const currentBal = Number(mcEnt?.shards_balance ?? 0);
      const nextBalance = Math.max(0, currentBal + shardsAmount);
      const actualDelta = nextBalance - currentBal;
      await tx.execute(
        `UPDATE minecraft_entitlements SET shards_balance = $1, updated_at = $2 WHERE minecraft_uuid = $3`,
        [nextBalance, nowIso, normUuid],
      );
      await tx.execute(
        `INSERT INTO minecraft_shards_ledger (
           id, minecraft_uuid, initiated_by_user_id, payment_record_id, entry_type,
           delta_shards, balance_after, reference_id, description, created_at
         ) VALUES ($1, $2, $3, $4, 'staff_adjustment', $5, $6, $7, $8, $9)`,
        [
          `mcled_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
          normUuid,
          user?.id ?? params.actorUserId,
          id,
          actualDelta,
          nextBalance,
          params.providerTxId?.trim().slice(0, 120) || id,
          `Staff manual record: ${cleanBundleName}`,
          nowIso,
        ],
      );
    }

    await tx.execute(
      `INSERT INTO financial_audit_logs (
         id, event_type, source, actor_type, actor_id, user_id, minecraft_uuid, payment_record_id,
         tebex_transaction_id, product_id, amount_cents, currency, details_json, created_at
       ) VALUES ($1, 'staff_manual_payment_created', 'staff_manual', 'staff', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        `faud_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`,
        params.actorUserId,
        user?.id ?? null,
        normUuid,
        id,
        params.providerTxId?.trim().slice(0, 120) || null,
        cleanBundleId,
        amountCents,
        currency,
        JSON.stringify({
          provider: (params.provider || 'manual_grant').trim().slice(0, 48),
          status: params.status,
          shardsAmount,
          credited: shouldCredit === 1,
          minecraftUuid: normUuid,
        }),
        nowIso,
      ],
    );
  });

  const payment = await getPaymentDetailForStaff(db, id);
  if (!payment) return {ok: false, status: 500, error: 'Failed to create payment record.'};
  return {ok: true, payment};
}

export async function updatePaymentStatusByStaff(
  db: MapleDatabase,
  params: {
    actorUserId: string;
    actorRole: MapleUserRole;
    paymentId: string;
    status: PaymentStatus;
    notes?: string;
  },
): Promise<{ok: true; payment: StaffPaymentRecord} | {ok: false; status: number; error: string}> {
  const existing = await db.queryOne<PaymentRecordRow>(
    `SELECT * FROM payment_records WHERE id = $1`,
    [params.paymentId],
  );
  if (!existing) {
    return {ok: false, status: 404, error: 'Payment record not found.'};
  }

  if (existing.verification_source === 'tebex_webhook' && params.status !== existing.status) {
    return {
      ok: false,
      status: 403,
      error:
        'Tebex-verified payment statuses are controlled exclusively by signed Tebex webhooks and cannot be manually altered by staff.',
    };
  }

  let targetMcUuid = existing.minecraft_uuid ? normalizeMinecraftUuid(existing.minecraft_uuid) : null;
  if (!targetMcUuid && existing.user_id) {
    const linked = await db.queryOne<{minecraft_uuid: string; ownership_verified: number | boolean}>(
      `SELECT minecraft_uuid, ownership_verified FROM linked_minecraft_identities WHERE user_id = $1`,
      [existing.user_id],
    );
    if (linked && toBool(linked.ownership_verified)) {
      targetMcUuid = normalizeMinecraftUuid(linked.minecraft_uuid);
    }
  }

  const allowed = await checkMayChangeMinecraftValue(
    db,
    {userId: params.actorUserId, role: params.actorRole},
    targetMcUuid,
  );
  if (!allowed.ok) return allowed;

  const nowIso = new Date().toISOString();
  const shardsAmount = Number(existing.shards_amount ?? 0);
  const nextCredited = params.status === 'completed';
  const lockClause = db.dialect === 'postgres' ? ' FOR UPDATE' : '';

  if (shardsAmount > 0 && !toBool(existing.shards_credited) && nextCredited && !targetMcUuid) {
    return {
      ok: false,
      status: 400,
      error: 'A verified Minecraft UUID is required to deliver Shards for this payment.',
    };
  }

  await db.transaction(async (tx) => {
    // Read again under a lock: two requests at once must not both credit this payment.
    const locked = await tx.queryOne<{shards_credited: number | boolean}>(
      `SELECT shards_credited FROM payment_records WHERE id = $1${lockClause}`,
      [existing.id],
    );
    const wasCredited = toBool(locked?.shards_credited ?? existing.shards_credited);
    let updatedCreditFlag = wasCredited ? 1 : 0;

    if (targetMcUuid && shardsAmount > 0) {
      await ensureMinecraftEntitlementRow(tx, {minecraftUuid: targetMcUuid});
      const mcRow = await tx.queryOne<{shards_balance: number}>(
        `SELECT shards_balance FROM minecraft_entitlements WHERE minecraft_uuid = $1${lockClause}`,
        [targetMcUuid],
      );
      if (mcRow) {
        const currentBal = Number(mcRow.shards_balance ?? 0);
        if (!wasCredited && nextCredited) {
          const nextBal = Math.max(0, currentBal + shardsAmount);
          await tx.execute(
            `UPDATE minecraft_entitlements SET shards_balance = $1, updated_at = $2 WHERE minecraft_uuid = $3`,
            [nextBal, nowIso, targetMcUuid],
          );
          await tx.execute(
            `INSERT INTO minecraft_shards_ledger (
               id, minecraft_uuid, initiated_by_user_id, payment_record_id, entry_type,
               delta_shards, balance_after, reference_id, description, created_at
             ) VALUES ($1, $2, $3, $4, 'staff_adjustment', $5, $6, $7, $8, $9)`,
            [
              `mcled_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
              targetMcUuid,
              params.actorUserId,
              existing.id,
              nextBal - currentBal,
              nextBal,
              existing.provider_tx_id ?? existing.id,
              `Staff marked payment ${existing.id} completed`,
              nowIso,
            ],
          );
          updatedCreditFlag = 1;
        } else if (
          wasCredited &&
          (params.status === 'refunded' || params.status === 'disputed' || params.status === 'failed')
        ) {
          const nextBal = Math.max(0, currentBal - shardsAmount);
          await tx.execute(
            `UPDATE minecraft_entitlements SET shards_balance = $1, updated_at = $2 WHERE minecraft_uuid = $3`,
            [nextBal, nowIso, targetMcUuid],
          );
          await tx.execute(
            `INSERT INTO minecraft_shards_ledger (
               id, minecraft_uuid, initiated_by_user_id, payment_record_id, entry_type,
               delta_shards, balance_after, reference_id, description, created_at
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
            [
              `mcled_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
              targetMcUuid,
              params.actorUserId,
              existing.id,
              params.status === 'refunded' ? 'refund_reversal' : 'dispute_hold',
              nextBal - currentBal,
              nextBal,
              existing.provider_tx_id ?? existing.id,
              `Staff marked payment ${existing.id} ${params.status}`,
              nowIso,
            ],
          );
          updatedCreditFlag = 0;
        }
      }
    }

    const nextDeliveryStatus =
      updatedCreditFlag === 1 || params.status === 'completed'
        ? 'delivered'
        : params.status === 'refunded' || params.status === 'disputed' || params.status === 'failed'
          ? 'revoked'
          : 'pending';

    await tx.execute(
      `UPDATE payment_records
       SET status = $1,
           shards_credited = $2,
           delivery_status = $3,
           minecraft_uuid = COALESCE(minecraft_uuid, $4),
           delivered_at = CASE WHEN $1 = 'completed' THEN COALESCE(delivered_at, $5) ELSE delivered_at END,
           refunded_at = CASE WHEN $1 = 'refunded' THEN COALESCE(refunded_at, $5) ELSE refunded_at END,
           disputed_at = CASE WHEN $1 = 'disputed' THEN COALESCE(disputed_at, $5) ELSE disputed_at END,
           notes = $6,
           reviewed_by_user_id = $7,
           updated_at = $5
       WHERE id = $8`,
      [
        params.status,
        updatedCreditFlag,
        nextDeliveryStatus,
        targetMcUuid,
        nowIso,
        params.notes !== undefined ? (params.notes.trim().slice(0, 500) || null) : existing.notes,
        params.actorUserId,
        existing.id,
      ],
    );

    await tx.execute(
      `INSERT INTO financial_audit_logs (
         id, event_type, source, actor_type, actor_id, user_id, minecraft_uuid, payment_record_id,
         tebex_transaction_id, product_id, tebex_package_id, amount_cents, currency, details_json, created_at
       ) VALUES ($1, 'staff_payment_status_changed', 'staff_panel', 'staff', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [
        `faud_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`,
        params.actorUserId,
        existing.user_id,
        targetMcUuid,
        existing.id,
        existing.provider_tx_id,
        existing.bundle_id,
        existing.tebex_package_id ?? null,
        Number(existing.amount_cents ?? 0),
        existing.currency,
        JSON.stringify({
          previousStatus: existing.status,
          nextStatus: params.status,
          verificationSource: existing.verification_source ?? 'staff_manual',
          minecraftUuid: targetMcUuid,
        }),
        nowIso,
      ],
    );
  });

  const payment = await getPaymentDetailForStaff(db, existing.id);
  if (!payment) return {ok: false, status: 500, error: 'Payment not found after update.'};
  return {ok: true, payment};
}

export async function listTebexWebhookEventsForStaff(
  db: MapleDatabase,
  filters: {search?: string; limit?: number} = {},
): Promise<TebexWebhookEventRecord[]> {
  const limit = Math.min(200, Math.max(1, Math.trunc(filters.limit ?? 100)));
  const rows = await db.queryAll<{
    webhook_id: string;
    event_type: string;
    tebex_transaction_id: string | null;
    tebex_recurring_reference: string | null;
    tebex_basket_ident: string | null;
    signature_valid: number | boolean;
    processing_status: string;
    error_message: string | null;
    payment_record_id: string | null;
    user_id: string | null;
    received_at: string;
    processed_at: string | null;
  }>(
    `SELECT webhook_id, event_type, tebex_transaction_id, tebex_recurring_reference,
            tebex_basket_ident, signature_valid, processing_status, error_message,
            payment_record_id, user_id, received_at, processed_at
     FROM tebex_webhook_events
     ORDER BY received_at DESC
     LIMIT $1`,
    [limit],
  );

  const search = filters.search?.trim().toLowerCase() ?? '';
  return rows
    .filter((r) => {
      if (!search) return true;
      return (
        r.webhook_id.toLowerCase().includes(search) ||
        r.event_type.toLowerCase().includes(search) ||
        (r.tebex_transaction_id?.toLowerCase().includes(search) ?? false) ||
        (r.tebex_recurring_reference?.toLowerCase().includes(search) ?? false) ||
        (r.tebex_basket_ident?.toLowerCase().includes(search) ?? false) ||
        r.processing_status.toLowerCase().includes(search)
      );
    })
    .map((r) => ({
      id: r.webhook_id,
      tebexWebhookId: r.webhook_id,
      eventType: r.event_type,
      tebexTransactionId: r.tebex_transaction_id,
      tebexRecurringReference: r.tebex_recurring_reference,
      tebexBasketIdent: r.tebex_basket_ident,
      signatureValid: toBool(r.signature_valid),
      processingStatus: r.processing_status,
      errorMessage: r.error_message,
      paymentRecordId: r.payment_record_id,
      userId: r.user_id,
      receivedAtIso: r.received_at,
      processedAtIso: r.processed_at,
    }));
}

export async function listFinancialAuditLogsForStaff(
  db: MapleDatabase,
  filters: {search?: string; limit?: number} = {},
): Promise<FinancialAuditLogRecord[]> {
  const limit = Math.min(200, Math.max(1, Math.trunc(filters.limit ?? 100)));
  const rows = await db.queryAll<{
    id: string;
    event_type: string;
    source: string;
    actor_type: string;
    actor_id: string | null;
    user_id: string | null;
    payment_record_id: string | null;
    tebex_transaction_id: string | null;
    tebex_webhook_id: string | null;
    product_id: string | null;
    tebex_package_id: string | null;
    amount_cents: number;
    currency: string;
    details_json: string | null;
    created_at: string;
  }>(
    `SELECT * FROM financial_audit_logs ORDER BY created_at DESC LIMIT $1`,
    [limit],
  );

  const search = filters.search?.trim().toLowerCase() ?? '';
  return rows
    .filter((r) => {
      if (!search) return true;
      return (
        r.id.toLowerCase().includes(search) ||
        r.event_type.toLowerCase().includes(search) ||
        r.source.toLowerCase().includes(search) ||
        (r.user_id?.toLowerCase().includes(search) ?? false) ||
        (r.payment_record_id?.toLowerCase().includes(search) ?? false) ||
        (r.tebex_transaction_id?.toLowerCase().includes(search) ?? false) ||
        (r.product_id?.toLowerCase().includes(search) ?? false)
      );
    })
    .map((r) => {
      let parsedDetails: Record<string, unknown> | null = null;
      if (r.details_json) {
        try {
          parsedDetails = JSON.parse(r.details_json) as Record<string, unknown>;
        } catch {
          parsedDetails = null;
        }
      }
      return {
        id: r.id,
        eventType: r.event_type,
        source: r.source,
        actorType: r.actor_type,
        actorId: r.actor_id,
        userId: r.user_id,
        paymentRecordId: r.payment_record_id,
        tebexTransactionId: r.tebex_transaction_id,
        tebexWebhookId: r.tebex_webhook_id,
        productId: r.product_id,
        tebexPackageId: r.tebex_package_id,
        amountCents: Number(r.amount_cents ?? 0),
        currency: r.currency,
        details: parsedDetails,
        createdAtIso: r.created_at,
      };
    });
}

export async function listOwnPaymentRecords(
  db: MapleDatabase,
  userId: string,
  verifiedMinecraftUuid?: string | null,
): Promise<StaffPaymentRecord[]> {
  const normUuid = verifiedMinecraftUuid ? normalizeMinecraftUuid(verifiedMinecraftUuid) : null;
  const rows =
    normUuid && /^[0-9a-f]{32}$/.test(normUuid)
      ? await db.queryAll<PaymentRecordRow>(
          `SELECT * FROM payment_records
           WHERE minecraft_uuid = $1
           ORDER BY created_at DESC LIMIT 50`,
          [normUuid],
        )
      : await db.queryAll<PaymentRecordRow>(
          `SELECT * FROM payment_records
           WHERE (user_id = $1 OR initiated_by_user_id = $1) AND minecraft_uuid IS NULL
           ORDER BY created_at DESC LIMIT 50`,
          [userId],
        );
  return rows.map(mapPaymentRecord);
}

interface SupportTicketRow extends Record<string, unknown> {
  id: string;
  ticket_code?: string | null;
  ticket_number?: number | null;
  user_id: string | null;
  sender_name: string;
  sender_email: string;
  category: string;
  subject: string;
  message: string;
  status: string;
  email_delivered: number | boolean;
  assigned_staff_id: string | null;
  staff_reply_note: string | null;
  created_at: string;
  updated_at: string;
}

function mapSupportTicket(row: SupportTicketRow): SupportTicketRecord {
  return {
    id: row.id,
    ticketCode: row.ticket_code ?? row.id,
    ticketNumber: row.ticket_number !== undefined && row.ticket_number !== null ? Number(row.ticket_number) : null,
    userId: row.user_id,
    senderName: row.sender_name,
    senderEmail: row.sender_email,
    category: row.category,
    subject: row.subject,
    message: row.message,
    status: normalizeTicketStatus(row.status),
    emailDelivered: toBool(row.email_delivered),
    assignedStaffId: row.assigned_staff_id,
    staffReplyNote: row.staff_reply_note,
    createdAtIso: row.created_at,
    updatedAtIso: row.updated_at,
  };
}

export async function createSupportTicketRecord(
  db: MapleDatabase,
  input: {
    userId: string | null;
    senderName: string;
    senderEmail: string;
    category: string;
    subject: string;
    message: string;
    emailDelivered: boolean;
  },
): Promise<SupportTicketRecord> {
  const id = `TKT-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const nowIso = new Date().toISOString();

  await db.transaction(async (tx) => {
    const allocated = await generateNextTicketNumber(tx);
    let verifiedMcUuid: string | null = null;
    let verifiedMcUsername: string | null = null;
    if (input.userId) {
      const mcLink = await tx.queryOne<{
        minecraft_uuid: string;
        current_username: string;
        ownership_verified: number | boolean;
      }>(
        `SELECT minecraft_uuid, current_username, ownership_verified
         FROM linked_minecraft_identities
         WHERE user_id = $1`,
        [input.userId],
      );
      if (mcLink && toBool(mcLink.ownership_verified)) {
        verifiedMcUuid = normalizeMinecraftUuid(mcLink.minecraft_uuid);
        verifiedMcUsername = mcLink.current_username;
      }
    }

    await tx.execute(
      `INSERT INTO support_tickets (
         id, ticket_code, ticket_number, user_id, sender_name, sender_email, category, category_slug, subject, message,
         status, workflow_status, priority, email_delivered, assigned_staff_id, staff_reply_note,
         customer_minecraft_uuid, customer_minecraft_username, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'open', 'new', 'normal', $11, NULL, NULL, $12, $13, $14, $15)`,
      [
        id,
        allocated.ticketCode,
        allocated.ticketNumber,
        input.userId,
        input.senderName.trim().slice(0, 80),
        input.senderEmail.trim().slice(0, 200),
        input.category.trim().slice(0, 48),
        input.category.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64),
        input.subject.trim().slice(0, 140),
        input.message.trim().slice(0, 4000),
        input.emailDelivered ? 1 : 0,
        verifiedMcUuid,
        verifiedMcUsername,
        nowIso,
        nowIso,
      ],
    );
  });

  const row = await db.queryOne<SupportTicketRow>(`SELECT * FROM support_tickets WHERE id = $1`, [
    id,
  ]);
  return mapSupportTicket(row!);
}

export async function markSupportTicketDelivered(
  db: MapleDatabase,
  ticketId: string,
  delivered: boolean,
): Promise<void> {
  await db.execute(`UPDATE support_tickets SET email_delivered = $1, updated_at = $2 WHERE id = $3`, [
    delivered ? 1 : 0,
    new Date().toISOString(),
    ticketId,
  ]);
}

export async function listSupportTicketsForUser(
  db: MapleDatabase,
  userId: string,
): Promise<SupportTicketRecord[]> {
  const rows = await db.queryAll<SupportTicketRow>(
    `SELECT * FROM support_tickets WHERE user_id = $1 ORDER BY created_at DESC LIMIT 30`,
    [userId],
  );
  return rows.map(mapSupportTicket);
}

export async function listSupportTicketsForStaff(
  db: MapleDatabase,
  filters: {status?: string; search?: string},
  staff?: ResolvedSupportStaffContext,
): Promise<SupportTicketRecord[]> {
  const scope = staff ? buildStaffTicketScopeWhere(staff) : {blocked: false, whereSql: '', params: [] as SqlParam[]};
  if (scope.blocked) return [];
  const rows = await db.queryAll<
    SupportTicketRow & {assigned_agent_id?: string | null; assigned_team_id?: string | null}
  >(
    scope.whereSql
      ? `SELECT * FROM support_tickets WHERE ${scope.whereSql} ORDER BY created_at DESC LIMIT 250`
      : `SELECT * FROM support_tickets ORDER BY created_at DESC LIMIT 250`,
    scope.params,
  );
  const search = filters.search?.trim().toLowerCase() ?? '';
  const statusFilter = filters.status && filters.status !== 'all' ? filters.status : null;

  return rows
    .filter((r) => {
      if (staff && !canStaffAccessTicket(staff, {
        assigned_agent_id: r.assigned_agent_id ?? null,
        assigned_team_id: r.assigned_team_id ?? null,
      })) {
        return false;
      }
      if (statusFilter && normalizeTicketStatus(r.status) !== statusFilter) return false;
      if (!search) return true;
      return (
        (r.ticket_code ?? '').toLowerCase().includes(search) ||
        r.id.toLowerCase().includes(search) ||
        r.sender_email.toLowerCase().includes(search) ||
        r.sender_name.toLowerCase().includes(search) ||
        r.subject.toLowerCase().includes(search) ||
        r.category.toLowerCase().includes(search)
      );
    })
    .map(mapSupportTicket);
}

export async function getSupportTicketById(
  db: MapleDatabase,
  ticketId: string,
): Promise<SupportTicketRecord | null> {
  const row = await db.queryOne<SupportTicketRow>(`SELECT * FROM support_tickets WHERE id = $1`, [
    ticketId,
  ]);
  return row ? mapSupportTicket(row) : null;
}

export async function updateSupportTicketByStaff(
  db: MapleDatabase,
  params: {
    ticketId: string;
    status?: SupportTicketStatus;
    staffReplyNote?: string | null;
    assignedStaffId?: string | null;
  },
): Promise<{ok: true; ticket: SupportTicketRecord} | {ok: false; status: number; error: string}> {
  const existing = await db.queryOne<
    SupportTicketRow & {resolved_at?: string | null; closed_at?: string | null}
  >(`SELECT * FROM support_tickets WHERE id = $1`, [params.ticketId]);
  if (!existing) {
    return {ok: false, status: 404, error: 'Support ticket not found.'};
  }

  const nowIso = new Date().toISOString();
  const nextStatus = params.status ?? normalizeTicketStatus(existing.status);
  const nextNote =
    params.staffReplyNote !== undefined
      ? (params.staffReplyNote ? params.staffReplyNote.trim().slice(0, 2000) : null)
      : existing.staff_reply_note;
  const nextStaff =
    params.assignedStaffId !== undefined ? params.assignedStaffId : existing.assigned_staff_id;
  const nextResolvedAt =
    nextStatus === 'resolved'
      ? existing.resolved_at ?? nowIso
      : nextStatus === 'open' || nextStatus === 'in_progress'
        ? null
        : (existing.resolved_at ?? null);
  const nextClosedAt =
    nextStatus === 'closed'
      ? existing.closed_at ?? nowIso
      : nextStatus === 'open' || nextStatus === 'in_progress' || nextStatus === 'resolved'
        ? null
        : (existing.closed_at ?? null);

  await db.execute(
    `UPDATE support_tickets
     SET status = $1, staff_reply_note = $2, assigned_staff_id = $3,
         resolved_at = $4, closed_at = $5, updated_at = $6
     WHERE id = $7`,
    [nextStatus, nextNote, nextStaff, nextResolvedAt, nextClosedAt, nowIso, existing.id],
  );

  const updated = await getSupportTicketById(db, existing.id);
  return {ok: true, ticket: updated!};
}

export async function createDiscordLinkCode(
  db: MapleDatabase,
  userId: string,
): Promise<{code: string; expiresAtIso: string}> {
  const now = new Date();
  const nowIso = now.toISOString();
  const expiresAtIso = new Date(now.getTime() + 10 * 60 * 1000).toISOString();
  const token = crypto.randomBytes(3).toString('hex').toUpperCase();
  const code = `MPL-${token}`;

  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE discord_link_codes SET consumed_at = $1 WHERE user_id = $2 AND consumed_at IS NULL`,
      [nowIso, userId],
    );
    await tx.execute(
      `INSERT INTO discord_link_codes (code, user_id, expires_at, consumed_at, created_at)
       VALUES ($1, $2, $3, NULL, $4)`,
      [code, userId, expiresAtIso, nowIso],
    );
  });

  return {code, expiresAtIso};
}

export function normalizeDiscordLinkCodeInput(raw: string): string | null {
  const withoutInvisible = raw.replace(/[\u200B-\u200D\u2060\uFEFF]/g, '').replace(/\u00A0/g, ' ');
  let cleaned = withoutInvisible
    .trim()
    .replace(/^[`'"<>\s]+|[`'"<>\s]+$/g, '')
    .trim();

  // Accept users pasting the full "/link code:MPL-1A2B3C", "/link MPL-1A2B3C", or "code:MPL-1A2B3C"
  cleaned = cleaned.replace(/^\/?link\s+/i, '').trim();
  cleaned = cleaned.replace(/^code\s*[:=]\s*/i, '').trim();
  cleaned = cleaned
    .replace(/^[`'"<>\s]+|[`'"<>\s]+$/g, '')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .toUpperCase();

  const match = cleaned.match(/^(?:MPL[\s\-_]+|MPL)?([A-F0-9]{6})$/);
  if (!match) return null;
  return `MPL-${match[1]}`;
}

export async function verifyDiscordBotLinkCode(
  db: MapleDatabase,
  params: {
    code: string;
    discordUserId: string;
    username: string;
    globalName?: string;
    avatarUrl?: string | null;
    guildMemberVerified?: boolean;
  },
): Promise<{ok: true; userId: string; handle: string; guildMemberVerified: boolean} | {ok: false; status: number; error: string}> {
  const cleanCode = normalizeDiscordLinkCodeInput(params.code);
  if (!cleanCode) {
    return {ok: false, status: 400, error: 'Invalid link code format. Expected MPL-XXXXXX.'};
  }

  const row = await db.queryOne<{
    code: string;
    user_id: string;
    expires_at: string;
    consumed_at: string | null;
  }>(`SELECT code, user_id, expires_at, consumed_at FROM discord_link_codes WHERE code = $1`, [
    cleanCode,
  ]);

  if (!row) {
    return {
      ok: false,
      status: 404,
      error: 'Discord link code not found. Double-check the code or generate a new one on mapleclient.net.',
    };
  }
  if (row.consumed_at) {
    return {
      ok: false,
      status: 404,
      error: 'This Discord link code has already been used. Generate a new code on mapleclient.net.',
    };
  }
  if (Date.parse(row.expires_at) <= Date.now()) {
    return {ok: false, status: 410, error: 'Discord link code expired. Generate a new code on mapleclient.net.'};
  }

  const targetUser = await db.queryOne<{id: string; handle: string; account_status: string}>(
    `SELECT id, handle, account_status FROM maple_users WHERE id = $1`,
    [row.user_id],
  );
  if (!targetUser) {
    return {ok: false, status: 404, error: 'Maple Account not found.'};
  }
  if (targetUser.account_status !== 'active') {
    return {
      ok: false,
      status: 403,
      error: `Account linking is disabled because this Maple Account is ${targetUser.account_status}.`,
    };
  }

  const conflict = await db.queryOne<{user_id: string}>(
    `SELECT user_id FROM linked_discord_identities WHERE discord_user_id = $1`,
    [params.discordUserId],
  );
  const authConflict = await db.queryOne<{user_id: string}>(
    `SELECT user_id FROM auth_identities WHERE provider = 'discord' AND provider_subject = $1`,
    [params.discordUserId],
  );
  const existingDiscordOwnerId = conflict?.user_id ?? authConflict?.user_id ?? null;
  if (existingDiscordOwnerId && existingDiscordOwnerId !== row.user_id) {
    return {
      ok: false,
      status: 409,
      error: 'This Discord user is already linked to a different Maple Account.',
    };
  }

  const existingForUser = await db.queryOne<{
    id: string;
    discord_user_id: string;
    guild_member_verified: number | boolean;
    guild_join_status: string;
  }>(
    `SELECT id, discord_user_id, guild_member_verified, guild_join_status
     FROM linked_discord_identities
     WHERE user_id = $1`,
    [row.user_id],
  );
  if (existingForUser && existingForUser.discord_user_id !== params.discordUserId) {
    return {
      ok: false,
      status: 409,
      error:
        'This Maple Account already has a different Discord account linked. Unlink it first before linking another.',
    };
  }

  const nowIso = new Date().toISOString();
  const alreadyGuildVerified =
    existingForUser?.guild_member_verified === true || existingForUser?.guild_member_verified === 1;
  const guildVerified = params.guildMemberVerified !== false || alreadyGuildVerified ? 1 : 0;
  const botJoinStatus =
    guildVerified === 1
      ? existingForUser?.guild_join_status === 'joined'
        ? 'joined'
        : 'already_member'
      : 'authorization_required';

  try {
    await db.transaction(async (tx) => {
      const updCode = await tx.execute(
        `UPDATE discord_link_codes
         SET consumed_at = $1
         WHERE code = $2 AND consumed_at IS NULL AND expires_at > $1`,
        [nowIso, cleanCode],
      );
      if (updCode.rowCount !== 1) {
        throw new Error('CODE_ALREADY_CONSUMED');
      }

      if (existingForUser) {
        await tx.execute(
          `UPDATE linked_discord_identities
           SET discord_user_id = $1, username = $2, global_name = $3, avatar_url = $4,
               guild_member_verified = $5, guild_join_status = $6, guild_join_updated_at = $7, updated_at = $8
           WHERE user_id = $9`,
          [
            params.discordUserId,
            params.username,
            params.globalName?.trim() || params.username,
            params.avatarUrl ?? null,
            guildVerified,
            botJoinStatus,
            nowIso,
            nowIso,
            row.user_id,
          ],
        );
      } else {
        await tx.execute(
          `INSERT INTO linked_discord_identities (id, user_id, discord_user_id, username, global_name, avatar_url, guild_member_verified, guild_join_status, guild_join_updated_at, linked_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
          [
            `dsc_${crypto.randomUUID().replace(/-/g, '')}`,
            row.user_id,
            params.discordUserId,
            params.username,
            params.globalName?.trim() || params.username,
            params.avatarUrl ?? null,
            guildVerified,
            botJoinStatus,
            nowIso,
            nowIso,
            nowIso,
          ],
        );
      }
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'CODE_ALREADY_CONSUMED') {
      return {
        ok: false,
        status: 410,
        error: 'This Discord link code expired or was already used. Generate a new code on mapleclient.net.',
      };
    }
    throw err;
  }

  return {
    ok: true,
    userId: row.user_id,
    handle: targetUser.handle ?? 'MaplePlayer',
    guildMemberVerified: guildVerified === 1,
  };
}

export interface StaffAccessibilityPreferences {
  textScale: number;
  highContrast: boolean;
  reducedMotion: boolean;
  updatedAtIso: string | null;
}

function sanitizeStaffTextScale(value: unknown): number {
  const num = typeof value === 'number' && Number.isFinite(value) ? value : 100;
  return Math.min(200, Math.max(80, Math.round(num / 10) * 10));
}

export async function getStaffAccessibilityPreferences(
  db: MapleDatabase,
  userId: string,
): Promise<StaffAccessibilityPreferences> {
  const row = await db.queryOne<{
    text_scale: number;
    high_contrast: number | boolean;
    reduced_motion: number | boolean;
    updated_at: string;
  }>(
    `SELECT text_scale, high_contrast, reduced_motion, updated_at
     FROM staff_accessibility_preferences
     WHERE user_id = $1`,
    [userId],
  );

  if (!row) {
    return {
      textScale: 100,
      highContrast: false,
      reducedMotion: false,
      updatedAtIso: null,
    };
  }

  return {
    textScale: sanitizeStaffTextScale(Number(row.text_scale ?? 100)),
    highContrast: toBool(row.high_contrast),
    reducedMotion: toBool(row.reduced_motion),
    updatedAtIso: row.updated_at,
  };
}

export async function saveStaffAccessibilityPreferences(
  db: MapleDatabase,
  params: {
    userId: string;
    textScale: unknown;
    highContrast: unknown;
    reducedMotion: unknown;
  },
): Promise<StaffAccessibilityPreferences> {
  const textScale = sanitizeStaffTextScale(params.textScale);
  const highContrast = params.highContrast === true;
  const reducedMotion = params.reducedMotion === true;
  const nowIso = new Date().toISOString();

  await db.execute(
    `INSERT INTO staff_accessibility_preferences (
       user_id, text_scale, high_contrast, reduced_motion, updated_at
     ) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (user_id) DO UPDATE SET
       text_scale = EXCLUDED.text_scale,
       high_contrast = EXCLUDED.high_contrast,
       reduced_motion = EXCLUDED.reduced_motion,
       updated_at = EXCLUDED.updated_at`,
    [params.userId, textScale, highContrast ? 1 : 0, reducedMotion ? 1 : 0, nowIso],
  );

  return {
    textScale,
    highContrast,
    reducedMotion,
    updatedAtIso: nowIso,
  };
}

export interface PanelAccessEmailRecord {
  email: string;
  role: MapleUserRole;
  grantedByHandle: string | null;
  createdAtIso: string;
  linkedUserId: string | null;
  linkedHandle: string | null;
  linkedMinecraftUsername: string | null;
}

export async function listPanelAccessEmails(db: MapleDatabase): Promise<PanelAccessEmailRecord[]> {
  const rows = await db.queryAll<{
    email_lower: string;
    role: string;
    granted_by_handle: string | null;
    created_at: string;
    linked_user_id: string | null;
    linked_handle: string | null;
    linked_minecraft_username: string | null;
  }>(
    `SELECT p.email_lower, p.role, p.granted_by_handle, p.created_at,
            u.id AS linked_user_id, u.handle AS linked_handle,
            m.current_username AS linked_minecraft_username
     FROM panel_access_emails p
     LEFT JOIN maple_users u ON u.primary_email_lower = p.email_lower
     LEFT JOIN linked_minecraft_identities m ON m.user_id = u.id
     ORDER BY p.created_at DESC`,
  );

  return rows.map((row) => ({
    email: row.email_lower,
    role: normalizeRole(row.role),
    grantedByHandle: row.granted_by_handle ?? null,
    createdAtIso: row.created_at,
    linkedUserId: row.linked_user_id ?? null,
    linkedHandle: row.linked_handle ?? null,
    linkedMinecraftUsername: row.linked_minecraft_username ?? null,
  }));
}

export async function grantPanelAccessByEmail(
  db: MapleDatabase,
  config: ServerConfig,
  params: {
    actorUserId: string;
    actorHandle: string;
    actorRole: MapleUserRole;
    email: string;
    role: 'moderator' | 'staff' | 'admin';
  },
): Promise<{ok: true; entries: PanelAccessEmailRecord[]} | {ok: false; status: number; error: string}> {
  if (!isStaffRole(params.actorRole)) {
    return {ok: false, status: 403, error: 'Panel permissions are required.'};
  }
  const emailLower = params.email.trim().toLowerCase();
  if (!isValidEmail(emailLower)) {
    return {ok: false, status: 400, error: 'Enter a valid email address.'};
  }
  if (params.role === 'admin' && params.actorRole !== 'admin') {
    return {ok: false, status: 403, error: 'Only admins can grant admin Panel access.'};
  }
  if (config.staff.emails.includes(emailLower) && params.role !== 'admin') {
    return {ok: false, status: 400, error: 'This root admin email is managed via server configuration.'};
  }
  if (!canGrantRole(params.actorRole, params.role)) {
    return {ok: false, status: 403, error: 'You cannot give a role above your own.'};
  }

  const targetUser = await db.queryOne<{id: string; handle: string; role: string}>(
    `SELECT id, handle, role FROM maple_users WHERE primary_email_lower = $1`,
    [emailLower],
  );
  const existingGrant = await db.queryOne<{role: string}>(
    `SELECT role FROM panel_access_emails WHERE email_lower = $1`,
    [emailLower],
  );
  if (params.actorRole !== 'admin') {
    if (targetUser && targetUser.id === params.actorUserId) {
      return {ok: false, status: 403, error: 'You cannot change your own Panel access.'};
    }
    for (const current of [targetUser?.role, existingGrant?.role]) {
      if (current && !canActOnRole(params.actorRole, normalizeRole(current))) {
        return {ok: false, status: 403, error: HIGHER_ROLE_ERROR};
      }
    }
  }

  const nowIso = new Date().toISOString();
  await db.transaction(async (tx) => {
    await tx.execute(
      `INSERT INTO panel_access_emails (email_lower, role, granted_by_user_id, granted_by_handle, created_at)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (email_lower) DO UPDATE SET
         role = EXCLUDED.role,
         granted_by_user_id = EXCLUDED.granted_by_user_id,
         granted_by_handle = EXCLUDED.granted_by_handle,
         created_at = EXCLUDED.created_at`,
      [emailLower, params.role, params.actorUserId, params.actorHandle, nowIso],
    );

    await tx.execute(
      // In production an unverified address gets the role once it is verified (verifyEmailToken).
      `UPDATE maple_users
       SET role = $1, updated_at = $2
       WHERE primary_email_lower = $3${
         config.isProduction ? ` AND (email_verified = 1 OR role <> 'player')` : ''
       }`,
      [params.role, nowIso, emailLower],
    );

    await writeAccountAuditLog(tx, {
      actorUserId: params.actorUserId,
      actorHandle: params.actorHandle,
      targetUserId: targetUser?.id ?? emailLower,
      targetHandle: targetUser?.handle ?? emailLower,
      actionType: 'panel_access_granted',
      reason: `Panel access ${params.role} granted to ${emailLower}`,
      nowIso,
    });
  });

  const entries = await listPanelAccessEmails(db);
  return {ok: true, entries};
}

export async function revokePanelAccessByEmail(
  db: MapleDatabase,
  config: ServerConfig,
  params: {
    actorUserId: string;
    actorRole: MapleUserRole;
    email: string;
  },
): Promise<{ok: true; entries: PanelAccessEmailRecord[]} | {ok: false; status: number; error: string}> {
  if (!isStaffRole(params.actorRole)) {
    return {ok: false, status: 403, error: 'Panel permissions are required.'};
  }
  const emailLower = params.email.trim().toLowerCase();
  if (!isValidEmail(emailLower)) {
    return {ok: false, status: 400, error: 'Enter a valid email address.'};
  }
  if (config.staff.emails.includes(emailLower)) {
    return {ok: false, status: 400, error: 'Root server administrator emails cannot be revoked here.'};
  }

  const targetUser = await db.queryOne<{id: string; handle: string; role: string}>(
    `SELECT id, handle, role FROM maple_users WHERE primary_email_lower = $1`,
    [emailLower],
  );
  if (targetUser && targetUser.id === params.actorUserId) {
    return {ok: false, status: 400, error: 'You cannot revoke your own Panel access.'};
  }
  if (targetUser && normalizeRole(targetUser.role) === 'admin' && params.actorRole !== 'admin') {
    return {ok: false, status: 403, error: 'Only admins can revoke admin Panel access.'};
  }

  const existingGrant = await db.queryOne<{role: string}>(
    `SELECT role FROM panel_access_emails WHERE email_lower = $1`,
    [emailLower],
  );
  if (existingGrant && normalizeRole(existingGrant.role) === 'admin' && params.actorRole !== 'admin') {
    return {ok: false, status: 403, error: 'Only admins can revoke admin Panel access.'};
  }
  for (const current of [targetUser?.role, existingGrant?.role]) {
    if (current && !canActOnRole(params.actorRole, normalizeRole(current))) {
      return {ok: false, status: 403, error: HIGHER_ROLE_ERROR};
    }
  }

  const nowIso = new Date().toISOString();
  await db.transaction(async (tx) => {
    await tx.execute(`DELETE FROM panel_access_emails WHERE email_lower = $1`, [emailLower]);
    if (targetUser) {
      await tx.execute(
        `UPDATE maple_users SET role = 'player', updated_at = $1 WHERE id = $2`,
        [nowIso, targetUser.id],
      );
    }
    await writeAccountAuditLog(tx, {
      actorUserId: params.actorUserId,
      targetUserId: targetUser?.id ?? emailLower,
      targetHandle: targetUser?.handle ?? emailLower,
      actionType: 'panel_access_revoked',
      reason: `Panel access revoked for ${emailLower}`,
      nowIso,
    });
  });

  const entries = await listPanelAccessEmails(db);
  return {ok: true, entries};
}


