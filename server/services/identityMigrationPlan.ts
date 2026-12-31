import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {MapleDatabase, SqlExecutor} from '../db/client.ts';
import {normalizeMinecraftUuid} from './minecraftOAuth.ts';

export type AccountMigrationClassification =
  | 'eligible'
  | 'ineligible_discord_only'
  | 'ineligible_no_minecraft'
  | 'conflict';

export type MigrationConflictCode =
  | 'duplicate_minecraft_uuid'
  | 'multiple_minecraft_links'
  | 'unverified_minecraft_link'
  | 'malformed_minecraft_uuid'
  | 'conflicting_microsoft_subject'
  | 'orphaned_minecraft_link'
  | 'role_conflict_detected';

export interface IdentityMigrationBackupManifest {
  formatVersion: 1;
  exportedAtIso: string;
  dialect: 'sqlite' | 'postgres';
  tables: Record<string, {rowCount: number; sha256: string}>;
  manifestSha256: string;
}

export interface RawUserForMigration extends Record<string, unknown> {
  id: string;
  handle: string;
  primary_email: string | null;
  primary_email_lower: string | null;
  email_verified: number | boolean;
  role: string;
  account_status: string;
  shards_balance: number | string;
  pending_shards_balance: number | string;
  beta_access: number | boolean;
  maple_plus: number | boolean;
  maple_plus_plan_id: string | null;
  maple_plus_expires_at: string | null;
  created_at: string;
}

export interface RawMinecraftLinkForMigration extends Record<string, unknown> {
  id: string;
  user_id: string;
  microsoft_subject: string;
  minecraft_uuid: string;
  current_username: string;
  skin_url: string;
  skin_variant: string;
  ownership_verified: number | boolean;
  verified_at: string;
}

export interface RawDiscordLinkForMigration extends Record<string, unknown> {
  id: string;
  user_id: string;
  discord_user_id: string;
  username: string;
  guild_member_verified: number | boolean;
}

export interface ClassifiedAccountEntry {
  userId: string;
  handle: string;
  email: string | null;
  role: string;
  accountStatus: string;
  classification: AccountMigrationClassification;
  minecraftUuid: string | null;
  minecraftUsername: string | null;
  microsoftSubject: string | null;
  discordUserId: string | null;
  conflictCodes: MigrationConflictCode[];
  conflictDetails: string[];
  hasFinancialOrEntitlementRecords: boolean;
  hasStaffOrOrgRecords: boolean;
  requiresManualReview: boolean;
  manualReviewReasons: string[];
  legacyEntitlements: {
    shardsBalance: number;
    pendingShardsBalance: number;
    betaAccess: boolean;
    maplePlus: boolean;
    maplePlusExpiresAt: string | null;
    ownedCosmeticsCount: number;
    paymentRecordsCount: number;
  };
}

export interface MigrationConflictItem {
  code: MigrationConflictCode;
  userIds: string[];
  minecraftUuid: string | null;
  microsoftSubject: string | null;
  detail: string;
}

export interface IdentityMigrationDryRunReport {
  generatedAtIso: string;
  dialect: 'sqlite' | 'postgres';
  mode: 'dry_run';
  destructiveActionsExecuted: false;
  summary: {
    totalAccounts: number;
    eligibleCount: number;
    ineligibleCount: number;
    ineligibleDiscordOnlyCount: number;
    ineligibleNoMinecraftCount: number;
    conflictCount: number;
    orphanedMinecraftLinksCount: number;
    manualReviewWarningCount: number;
  };
  uuidMappings: {
    userId: string;
    minecraftUuid: string;
    minecraftUsername: string | null;
    microsoftSubject: string | null;
    role: string;
    accountStatus: string;
    hasDiscordLink: boolean;
  }[];
  adminPermissionsToMigrate: {
    platformRoles: {userId: string; minecraftUuid: string; role: string}[];
    supportStaffMembers: {userId: string; minecraftUuid: string; roleSlug: string; teamId: string | null}[];
    partnershipStaffPermissions: {userId: string; minecraftUuid: string; isOwner: boolean; permissionsCount: number}[];
    teamMembers: {id: string; userId: string; minecraftUuid: string; roleKey: string}[];
    minecraftPrimaryRolesCount: number;
    minecraftSecondaryRolesCount: number;
  };
  entitlementsAndPurchasesToPreserve: {
    eligibleShardsTotal: number;
    eligiblePendingShardsTotal: number;
    eligibleMaplePlusAccounts: number;
    eligibleBetaAccessAccounts: number;
    eligibleLegacyOwnedCosmeticsCount: number;
    canonicalOwnedCosmeticsCount: number;
    canonicalEquippedCosmeticsCount: number;
    canonicalOwnedBadgesCount: number;
    paymentRecordsCount: number;
    shardsLedgerCount: number;
    minecraftShardsLedgerCount: number;
    tebexCheckoutSessionsCount: number;
    tebexWebhookEventsCount: number;
    financialAuditLogsCount: number;
  };
  recordsScheduledForDeletion: {
    ineligibleUserIdsCount: number;
    byTable: Record<string, number>;
  };
  legallyRetainedOrSharedRecords: {
    byTable: Record<string, number>;
    note: string;
  };
  conflicts: MigrationConflictItem[];
  manualReviewWarnings: {
    userId: string;
    handle: string;
    classification: AccountMigrationClassification;
    reasons: string[];
  }[];
  emailBasedPrivilegeWarnings: {
    panelAccessEmailsCount: number;
    codeBlockers: string[];
  };
  accounts: ClassifiedAccountEntry[];
}

export const BACKUP_TABLES: readonly string[] = [
  'maple_users',
  'auth_identities',
  'linked_minecraft_identities',
  'linked_discord_identities',
  'sessions',
  'email_verifications',
  'password_resets',
  'oauth_states',
  'discord_link_codes',
  'discord_bot_link_sessions',
  'staff_accessibility_preferences',
  'panel_access_emails',
  'user_social_links',
  'maple_dashboard_notification_reads',
  'maple_custom_statuses',
  'maple_daily_streaks',
  'daily_reward_blacklist',
  'minecraft_entitlements',
  'minecraft_entitlement_grants',
  'minecraft_owned_cosmetics',
  'minecraft_owned_badges',
  'minecraft_primary_roles',
  'minecraft_secondary_roles',
  'minecraft_shards_ledger',
  'minecraft_maple_plus_subscriptions',
  'minecraft_maple_plus_tx_grants',
  'legacy_pending_entitlement_claims',
  'owned_cosmetics',
  'shards_ledger',
  'maple_plus_subscriptions',
  'maple_plus_tx_grants',
  'payment_records',
  'tebex_checkout_sessions',
  'tebex_webhook_events',
  'financial_audit_logs',
  'admin_audit_logs',
  'identity_ownership_audit_logs',
  'role_assignment_audit_logs',
  'cosmetic_gift_records',
  'cosmetic_claim_logs',
  'launcher_sessions',
  'client_pkce_codes',
  'maple_punishments',
  'maple_team_members',
  'support_staff_members',
  'support_tickets',
  'support_ticket_messages',
  'support_csat_feedback',
  'support_customer_notes',
  'support_customer_tags',
  'support_audit_logs',
  'maple_partnership_staff_permissions',
  'maple_partnership_organizations',
  'maple_partnership_agreements',
  'maple_partnership_agreement_acceptances',
  'maple_partnership_active',
  'maple_partnership_invitations',
  'maple_partnership_proposals',
  'maple_partnership_audit_logs',
  'moderation_cases',
  'moderation_case_notes',
  'moderation_appeals',
  'moderation_member_reports',
];

const PERSONAL_DELETION_TABLES: {table: string; userCol: string}[] = [
  {table: 'sessions', userCol: 'user_id'},
  {table: 'auth_identities', userCol: 'user_id'},
  {table: 'email_verifications', userCol: 'user_id'},
  {table: 'password_resets', userCol: 'user_id'},
  {table: 'oauth_states', userCol: 'user_id'},
  {table: 'discord_link_codes', userCol: 'user_id'},
  {table: 'linked_discord_identities', userCol: 'user_id'},
  {table: 'staff_accessibility_preferences', userCol: 'user_id'},
  {table: 'user_social_links', userCol: 'user_id'},
  {table: 'maple_dashboard_notification_reads', userCol: 'user_id'},
  {table: 'maple_custom_statuses', userCol: 'user_id'},
  {table: 'maple_daily_streaks', userCol: 'user_id'},
  {table: 'daily_reward_blacklist', userCol: 'user_id'},
  {table: 'support_customer_notes', userCol: 'customer_user_id'},
  {table: 'support_customer_tags', userCol: 'customer_user_id'},
  {table: 'support_staff_members', userCol: 'user_id'},
  {table: 'maple_partnership_staff_permissions', userCol: 'user_id'},
  {table: 'legacy_pending_entitlement_claims', userCol: 'source_user_id'},
];

const RETAINED_SHARED_TABLES: readonly string[] = [
  'payment_records',
  'financial_audit_logs',
  'tebex_checkout_sessions',
  'tebex_webhook_events',
  'shards_ledger',
  'minecraft_shards_ledger',
  'admin_audit_logs',
  'identity_ownership_audit_logs',
  'role_assignment_audit_logs',
  'support_tickets',
  'support_ticket_messages',
  'support_csat_feedback',
  'support_audit_logs',
  'maple_punishments',
  'maple_partnership_organizations',
  'maple_partnership_agreements',
  'maple_partnership_agreement_acceptances',
  'maple_partnership_active',
  'maple_partnership_audit_logs',
  'moderation_cases',
  'moderation_appeals',
  'moderation_member_reports',
];

const UUID_32_HEX = /^[0-9a-f]{32}$/;

function toBool(v: unknown): boolean {
  return v === true || v === 1 || v === '1';
}

function sha256Text(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function stableJsonStringify(value: unknown): string {
  return JSON.stringify(value, (_key, val) => {
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      const sorted: Record<string, unknown> = {};
      for (const k of Object.keys(val as Record<string, unknown>).sort()) {
        sorted[k] = (val as Record<string, unknown>)[k];
      }
      return sorted;
    }
    return val;
  });
}

function computeTableChecksum(rows: Record<string, unknown>[]): string {
  return sha256Text(stableJsonStringify(rows));
}

function buildPlaceholders(count: number): string {
  return Array.from({length: count}, (_, i) => `$${i + 1}`).join(', ');
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    out.push(arr.slice(i, i + size));
  }
  return out;
}

async function safeCount(db: SqlExecutor, sql: string, params: (string | number | boolean | null)[] = []): Promise<number> {
  try {
    const row = await db.queryOne<{cnt: number | string}>(sql, params);
    return Number(row?.cnt ?? 0);
  } catch {
    return 0;
  }
}

async function safeQueryAll<T extends Record<string, unknown>>(
  db: SqlExecutor,
  sql: string,
  params: (string | number | boolean | null)[] = [],
): Promise<T[]> {
  try {
    return await db.queryAll<T>(sql, params);
  } catch {
    return [];
  }
}

export function redactEmailForReport(email: string | null | undefined): string | null {
  if (!email) return null;
  const trimmed = email.trim();
  const atIdx = trimmed.indexOf('@');
  if (atIdx <= 0 || atIdx === trimmed.length - 1) return '[redacted]';
  const local = trimmed.slice(0, atIdx);
  const domain = trimmed.slice(atIdx + 1);
  const visible = local.length <= 2 ? local[0] : local.slice(0, 2);
  const hash = crypto.createHash('sha256').update(trimmed.toLowerCase(), 'utf8').digest('hex').slice(0, 6);
  return `${visible}***#${hash}@${domain}`;
}

async function countForUsers(
  db: SqlExecutor,
  table: string,
  userCol: string,
  userIds: string[],
): Promise<number> {
  if (userIds.length === 0) return 0;
  let total = 0;
  for (const batch of chunk(userIds, 200)) {
    total += await safeCount(
      db,
      `SELECT COUNT(*) AS cnt FROM ${table} WHERE ${userCol} IN (${buildPlaceholders(batch.length)})`,
      batch,
    );
  }
  return total;
}

async function countMapByUser(
  db: SqlExecutor,
  table: string,
  userCol: string,
  extraWhere = '',
): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  const rows = await safeQueryAll<{uid: string; cnt: number | string}>(
    db,
    `SELECT ${userCol} AS uid, COUNT(*) AS cnt FROM ${table} ${extraWhere} GROUP BY ${userCol}`,
  );
  for (const row of rows) {
    if (row.uid) {
      map.set(row.uid, Number(row.cnt ?? 0));
    }
  }
  return map;
}

export function classifyAccountsForIdentityMigration(input: {
  users: RawUserForMigration[];
  minecraftLinks: RawMinecraftLinkForMigration[];
  discordLinks: RawDiscordLinkForMigration[];
  authIdentities: {user_id: string; provider: string; provider_subject: string}[];
  ownedCosmeticsCountByUser?: Map<string, number>;
  paymentRecordsCountByUser?: Map<string, number>;
  supportStaffUserIds?: Set<string>;
  partnershipStaffUserIds?: Set<string>;
  teamMemberUserIds?: Set<string>;
}): {
  accounts: ClassifiedAccountEntry[];
  conflicts: MigrationConflictItem[];
  orphanedMinecraftLinksCount: number;
} {
  const userIds = new Set(input.users.map((u) => u.id));
  const mcByUser = new Map<string, RawMinecraftLinkForMigration[]>();
  const usersByUuid = new Map<string, Set<string>>();
  const usersByMsSubject = new Map<string, Set<string>>();
  const msAuthSubjectsByUser = new Map<string, Set<string>>();
  const discordByUser = new Map<string, RawDiscordLinkForMigration>();

  let orphanedMinecraftLinksCount = 0;
  const conflicts: MigrationConflictItem[] = [];

  for (const dc of input.discordLinks) {
    if (userIds.has(dc.user_id)) {
      discordByUser.set(dc.user_id, dc);
    }
  }

  for (const ai of input.authIdentities) {
    if (ai.provider === 'microsoft' && ai.provider_subject) {
      if (!msAuthSubjectsByUser.has(ai.user_id)) {
        msAuthSubjectsByUser.set(ai.user_id, new Set());
      }
      msAuthSubjectsByUser.get(ai.user_id)!.add(ai.provider_subject);
    }
  }

  for (const mc of input.minecraftLinks) {
    if (!userIds.has(mc.user_id)) {
      orphanedMinecraftLinksCount += 1;
      conflicts.push({
        code: 'orphaned_minecraft_link',
        userIds: [mc.user_id],
        minecraftUuid: normalizeMinecraftUuid(mc.minecraft_uuid || ''),
        microsoftSubject: mc.microsoft_subject || null,
        detail: `linked_minecraft_identities row ${mc.id} references missing user_id ${mc.user_id}.`,
      });
      continue;
    }

    if (!mcByUser.has(mc.user_id)) {
      mcByUser.set(mc.user_id, []);
    }
    mcByUser.get(mc.user_id)!.push(mc);

    const normUuid = normalizeMinecraftUuid(mc.minecraft_uuid || '');
    if (UUID_32_HEX.test(normUuid)) {
      if (!usersByUuid.has(normUuid)) {
        usersByUuid.set(normUuid, new Set());
      }
      usersByUuid.get(normUuid)!.add(mc.user_id);
    }

    if (mc.microsoft_subject && mc.microsoft_subject.trim()) {
      const subj = mc.microsoft_subject.trim();
      if (!usersByMsSubject.has(subj)) {
        usersByMsSubject.set(subj, new Set());
      }
      usersByMsSubject.get(subj)!.add(mc.user_id);
    }
  }

  const duplicateUuids = new Set<string>();
  for (const [uuid, uids] of usersByUuid.entries()) {
    if (uids.size > 1) {
      duplicateUuids.add(uuid);
      conflicts.push({
        code: 'duplicate_minecraft_uuid',
        userIds: Array.from(uids).sort(),
        minecraftUuid: uuid,
        microsoftSubject: null,
        detail: `Minecraft UUID ${uuid} is linked to ${uids.size} different Maple accounts.`,
      });
    }
  }

  const duplicateMsSubjects = new Set<string>();
  for (const [subj, uids] of usersByMsSubject.entries()) {
    if (uids.size > 1) {
      duplicateMsSubjects.add(subj);
      conflicts.push({
        code: 'conflicting_microsoft_subject',
        userIds: Array.from(uids).sort(),
        minecraftUuid: null,
        microsoftSubject: subj,
        detail: `Microsoft subject ${subj} is linked to ${uids.size} different Maple accounts.`,
      });
    }
  }

  const nowMs = Date.now();
  const accounts: ClassifiedAccountEntry[] = input.users.map((user) => {
    const mcLinks = mcByUser.get(user.id) ?? [];
    const dcLink = discordByUser.get(user.id) ?? null;
    const conflictCodes: MigrationConflictCode[] = [];
    const conflictDetails: string[] = [];

    const shardsBalance = Number(user.shards_balance ?? 0);
    const pendingShardsBalance = Number(user.pending_shards_balance ?? 0);
    const betaAccess = toBool(user.beta_access);
    const maplePlusExpMs = user.maple_plus_expires_at ? Date.parse(user.maple_plus_expires_at) : NaN;
    const maplePlus =
      toBool(user.maple_plus) || (Number.isFinite(maplePlusExpMs) && maplePlusExpMs > nowMs);
    const ownedCosmeticsCount = input.ownedCosmeticsCountByUser?.get(user.id) ?? 0;
    const paymentRecordsCount = input.paymentRecordsCountByUser?.get(user.id) ?? 0;

    const hasFinancialOrEntitlementRecords =
      shardsBalance > 0 ||
      pendingShardsBalance > 0 ||
      betaAccess ||
      maplePlus ||
      ownedCosmeticsCount > 0 ||
      paymentRecordsCount > 0;

    const isPlatformStaff = user.role !== 'player';
    const isSupportStaff = Boolean(input.supportStaffUserIds?.has(user.id));
    const isPartnershipStaff = Boolean(input.partnershipStaffUserIds?.has(user.id));
    const isTeamMember = Boolean(input.teamMemberUserIds?.has(user.id));
    const hasStaffOrOrgRecords =
      isPlatformStaff || isSupportStaff || isPartnershipStaff || isTeamMember;

    let classification: AccountMigrationClassification;
    let resolvedUuid: string | null = null;
    let resolvedMcUsername: string | null = null;
    let resolvedMsSubject: string | null = null;

    if (mcLinks.length === 0) {
      // Strictly exclude non-Minecraft-linked accounts. Discord never grants eligibility.
      classification = dcLink ? 'ineligible_discord_only' : 'ineligible_no_minecraft';
    } else if (mcLinks.length > 1) {
      conflictCodes.push('multiple_minecraft_links');
      conflictDetails.push(`Account has ${mcLinks.length} linked_minecraft_identities rows.`);
      classification = 'conflict';
      conflicts.push({
        code: 'multiple_minecraft_links',
        userIds: [user.id],
        minecraftUuid: null,
        microsoftSubject: null,
        detail: `Account ${user.id} (${user.handle}) has ${mcLinks.length} linked Minecraft records.`,
      });
    } else {
      const link = mcLinks[0];
      const normUuid = normalizeMinecraftUuid(link.minecraft_uuid || '');
      const msSubj = (link.microsoft_subject || '').trim();
      resolvedUuid = UUID_32_HEX.test(normUuid) ? normUuid : null;
      resolvedMcUsername = link.current_username || null;
      resolvedMsSubject = msSubj || null;

      if (!toBool(link.ownership_verified)) {
        conflictCodes.push('unverified_minecraft_link');
        conflictDetails.push('Minecraft link exists but ownership_verified is false.');
        conflicts.push({
          code: 'unverified_minecraft_link',
          userIds: [user.id],
          minecraftUuid: resolvedUuid,
          microsoftSubject: resolvedMsSubject,
          detail: `Account ${user.id} has an unverified Minecraft link (${link.minecraft_uuid}).`,
        });
      }

      if (!UUID_32_HEX.test(normUuid)) {
        conflictCodes.push('malformed_minecraft_uuid');
        conflictDetails.push(`Malformed Minecraft UUID: "${link.minecraft_uuid}".`);
        conflicts.push({
          code: 'malformed_minecraft_uuid',
          userIds: [user.id],
          minecraftUuid: null,
          microsoftSubject: resolvedMsSubject,
          detail: `Account ${user.id} has malformed Minecraft UUID "${link.minecraft_uuid}".`,
        });
      } else if (duplicateUuids.has(normUuid)) {
        conflictCodes.push('duplicate_minecraft_uuid');
        conflictDetails.push(`Minecraft UUID ${normUuid} is claimed by multiple accounts.`);
      }

      if (msSubj && duplicateMsSubjects.has(msSubj)) {
        conflictCodes.push('conflicting_microsoft_subject');
        conflictDetails.push(`Microsoft subject ${msSubj} is claimed by multiple accounts.`);
      }

      const authMsSubjects = msAuthSubjectsByUser.get(user.id);
      if (authMsSubjects && authMsSubjects.size > 0 && msSubj && !authMsSubjects.has(msSubj)) {
        conflictCodes.push('conflicting_microsoft_subject');
        conflictDetails.push(
          `auth_identities Microsoft subject does not match linked_minecraft_identities.microsoft_subject.`,
        );
        conflicts.push({
          code: 'conflicting_microsoft_subject',
          userIds: [user.id],
          minecraftUuid: resolvedUuid,
          microsoftSubject: msSubj,
          detail: `Account ${user.id} has mismatched Microsoft subject between auth_identities and linked_minecraft_identities.`,
        });
      }

      classification = conflictCodes.length > 0 ? 'conflict' : 'eligible';
    }

    const manualReviewReasons: string[] = [];
    if (classification === 'conflict') {
      manualReviewReasons.push(...conflictDetails);
    }
    if (
      classification === 'ineligible_discord_only' ||
      classification === 'ineligible_no_minecraft'
    ) {
      if (shardsBalance > 0 || pendingShardsBalance > 0) {
        manualReviewReasons.push(`Holds ${shardsBalance} shards (${pendingShardsBalance} pending) without a linked Minecraft UUID.`);
      }
      if (maplePlus) {
        manualReviewReasons.push('Holds active Maple+ flag/expiry without a linked Minecraft UUID.');
      }
      if (betaAccess) {
        manualReviewReasons.push('Holds beta access without a linked Minecraft UUID.');
      }
      if (ownedCosmeticsCount > 0) {
        manualReviewReasons.push(`Holds ${ownedCosmeticsCount} legacy owned cosmetic record(s) without a linked Minecraft UUID.`);
      }
      if (paymentRecordsCount > 0) {
        manualReviewReasons.push(`Has ${paymentRecordsCount} payment record(s) retained for financial/legal compliance.`);
      }
      if (isPlatformStaff) {
        manualReviewReasons.push(`Holds platform staff role "${user.role}" without a linked Minecraft UUID.`);
      }
      if (isSupportStaff) {
        manualReviewReasons.push('Assigned in support_staff_members without a linked Minecraft UUID.');
      }
      if (isPartnershipStaff) {
        manualReviewReasons.push('Assigned in maple_partnership_staff_permissions without a linked Minecraft UUID.');
      }
      if (isTeamMember) {
        manualReviewReasons.push('Linked to maple_team_members without a linked Minecraft UUID.');
      }
    }

    return {
      userId: user.id,
      handle: user.handle,
      email: redactEmailForReport(user.primary_email ?? null),
      role: user.role,
      accountStatus: user.account_status,
      classification,
      minecraftUuid: resolvedUuid,
      minecraftUsername: resolvedMcUsername,
      microsoftSubject: resolvedMsSubject,
      discordUserId: dcLink?.discord_user_id ?? null,
      conflictCodes,
      conflictDetails,
      hasFinancialOrEntitlementRecords,
      hasStaffOrOrgRecords,
      requiresManualReview: manualReviewReasons.length > 0,
      manualReviewReasons,
      legacyEntitlements: {
        shardsBalance,
        pendingShardsBalance,
        betaAccess,
        maplePlus,
        maplePlusExpiresAt: user.maple_plus_expires_at ?? null,
        ownedCosmeticsCount,
        paymentRecordsCount,
      },
    };
  });

  return {accounts, conflicts, orphanedMinecraftLinksCount};
}

export async function generateIdentityMigrationDryRunReport(
  db: MapleDatabase,
): Promise<IdentityMigrationDryRunReport> {
  const [
    users,
    minecraftLinks,
    discordLinks,
    authIdentities,
    ownedCosmeticsCountByUser,
    paymentRecordsCountByUser,
    supportStaffRows,
    partnershipStaffRows,
    teamMemberRows,
    panelAccessEmailsCount,
  ] = await Promise.all([
    safeQueryAll<RawUserForMigration>(
      db,
      `SELECT id, handle, primary_email, primary_email_lower, email_verified, role, account_status,
              shards_balance, pending_shards_balance, beta_access, maple_plus, maple_plus_plan_id,
              maple_plus_expires_at, created_at
       FROM maple_users
       ORDER BY created_at ASC, id ASC`,
    ),
    safeQueryAll<RawMinecraftLinkForMigration>(
      db,
      `SELECT id, user_id, microsoft_subject, minecraft_uuid, current_username, skin_url,
              skin_variant, ownership_verified, verified_at
       FROM linked_minecraft_identities
       ORDER BY user_id ASC, id ASC`,
    ),
    safeQueryAll<RawDiscordLinkForMigration>(
      db,
      `SELECT id, user_id, discord_user_id, username, guild_member_verified
       FROM linked_discord_identities
       ORDER BY user_id ASC`,
    ),
    safeQueryAll<{user_id: string; provider: string; provider_subject: string}>(
      db,
      `SELECT user_id, provider, provider_subject FROM auth_identities`,
    ),
    countMapByUser(db, 'owned_cosmetics', 'user_id', `WHERE status = 'active'`),
    countMapByUser(db, 'payment_records', 'user_id', `WHERE user_id IS NOT NULL`),
    safeQueryAll<{user_id: string; role_slug: string; team_id: string | null; is_active: number | boolean}>(
      db,
      `SELECT user_id, role_slug, team_id, is_active FROM support_staff_members`,
    ),
    safeQueryAll<{user_id: string; is_owner: number | boolean; permissions_json: string}>(
      db,
      `SELECT user_id, is_owner, permissions_json FROM maple_partnership_staff_permissions`,
    ),
    safeQueryAll<{id: string; user_id: string | null; minecraft_uuid: string | null; role_key: string}>(
      db,
      `SELECT id, user_id, minecraft_uuid, role_key FROM maple_team_members`,
    ),
    safeCount(db, `SELECT COUNT(*) AS cnt FROM panel_access_emails`),
  ]);

  const supportStaffUserIds = new Set(supportStaffRows.map((r) => r.user_id));
  const partnershipStaffUserIds = new Set(partnershipStaffRows.map((r) => r.user_id));
  const teamMemberUserIds = new Set(
    teamMemberRows.map((r) => r.user_id).filter((id): id is string => Boolean(id)),
  );

  const {accounts, conflicts, orphanedMinecraftLinksCount} =
    classifyAccountsForIdentityMigration({
      users,
      minecraftLinks,
      discordLinks,
      authIdentities,
      ownedCosmeticsCountByUser,
      paymentRecordsCountByUser,
      supportStaffUserIds,
      partnershipStaffUserIds,
      teamMemberUserIds,
    });

  const eligibleAccounts = accounts.filter((a) => a.classification === 'eligible');
  const ineligibleDiscordOnly = accounts.filter(
    (a) => a.classification === 'ineligible_discord_only',
  );
  const ineligibleNoMinecraft = accounts.filter(
    (a) => a.classification === 'ineligible_no_minecraft',
  );
  const conflictAccounts = accounts.filter((a) => a.classification === 'conflict');
  const ineligibleAccounts = [...ineligibleDiscordOnly, ...ineligibleNoMinecraft];
  const ineligibleUserIds = ineligibleAccounts.map((a) => a.userId);

  const eligibleByUserId = new Map(eligibleAccounts.map((a) => [a.userId, a]));

  const deletionByTable: Record<string, number> = {
    maple_users: ineligibleUserIds.length,
  };
  for (const spec of PERSONAL_DELETION_TABLES) {
    deletionByTable[spec.table] = await countForUsers(db, spec.table, spec.userCol, ineligibleUserIds);
  }

  const retainedByTable: Record<string, number> = {};
  for (const tbl of RETAINED_SHARED_TABLES) {
    retainedByTable[tbl] = await safeCount(db, `SELECT COUNT(*) AS cnt FROM ${tbl}`);
  }

  const [
    mcPrimaryRolesCount,
    mcSecondaryRolesCount,
    canonicalOwnedCosmeticsCount,
    canonicalEquippedCosmeticsCount,
    canonicalOwnedBadgesCount,
  ] = await Promise.all([
    safeCount(db, `SELECT COUNT(*) AS cnt FROM minecraft_primary_roles`),
    safeCount(db, `SELECT COUNT(*) AS cnt FROM minecraft_secondary_roles WHERE status = 'active'`),
    safeCount(db, `SELECT COUNT(*) AS cnt FROM minecraft_owned_cosmetics WHERE status = 'active'`),
    safeCount(
      db,
      `SELECT COUNT(*) AS cnt FROM minecraft_owned_cosmetics WHERE status = 'active' AND equipped = 1`,
    ),
    safeCount(db, `SELECT COUNT(*) AS cnt FROM minecraft_owned_badges WHERE status = 'active'`),
  ]);

  const manualReviewWarnings = accounts
    .filter((a) => a.requiresManualReview)
    .map((a) => ({
      userId: a.userId,
      handle: a.handle,
      classification: a.classification,
      reasons: a.manualReviewReasons,
    }));

  return {
    generatedAtIso: new Date().toISOString(),
    dialect: db.dialect,
    mode: 'dry_run',
    destructiveActionsExecuted: false,
    summary: {
      totalAccounts: accounts.length,
      eligibleCount: eligibleAccounts.length,
      ineligibleCount: ineligibleAccounts.length,
      ineligibleDiscordOnlyCount: ineligibleDiscordOnly.length,
      ineligibleNoMinecraftCount: ineligibleNoMinecraft.length,
      conflictCount: conflictAccounts.length,
      orphanedMinecraftLinksCount,
      manualReviewWarningCount: manualReviewWarnings.length,
    },
    uuidMappings: eligibleAccounts.map((a) => ({
      userId: a.userId,
      minecraftUuid: a.minecraftUuid!,
      minecraftUsername: a.minecraftUsername,
      microsoftSubject: a.microsoftSubject,
      role: a.role,
      accountStatus: a.accountStatus,
      hasDiscordLink: Boolean(a.discordUserId),
    })),
    adminPermissionsToMigrate: {
      platformRoles: eligibleAccounts
        .filter((a) => a.role !== 'player')
        .map((a) => ({
          userId: a.userId,
          minecraftUuid: a.minecraftUuid!,
          role: a.role,
        })),
      supportStaffMembers: supportStaffRows
        .filter((r) => eligibleByUserId.has(r.user_id) && toBool(r.is_active))
        .map((r) => ({
          userId: r.user_id,
          minecraftUuid: eligibleByUserId.get(r.user_id)!.minecraftUuid!,
          roleSlug: r.role_slug,
          teamId: r.team_id ?? null,
        })),
      partnershipStaffPermissions: partnershipStaffRows
        .filter((r) => eligibleByUserId.has(r.user_id))
        .map((r) => {
          let permissionsCount = 0;
          try {
            const parsed = JSON.parse(r.permissions_json);
            if (Array.isArray(parsed)) permissionsCount = parsed.length;
          } catch {
            permissionsCount = 0;
          }
          return {
            userId: r.user_id,
            minecraftUuid: eligibleByUserId.get(r.user_id)!.minecraftUuid!,
            isOwner: toBool(r.is_owner),
            permissionsCount,
          };
        }),
      teamMembers: teamMemberRows
        .filter((r) => r.user_id && eligibleByUserId.has(r.user_id))
        .map((r) => ({
          id: r.id,
          userId: r.user_id!,
          minecraftUuid: eligibleByUserId.get(r.user_id!)!.minecraftUuid!,
          roleKey: r.role_key,
        })),
      minecraftPrimaryRolesCount: mcPrimaryRolesCount,
      minecraftSecondaryRolesCount: mcSecondaryRolesCount,
    },
    entitlementsAndPurchasesToPreserve: {
      eligibleShardsTotal: eligibleAccounts.reduce((s, a) => s + a.legacyEntitlements.shardsBalance, 0),
      eligiblePendingShardsTotal: eligibleAccounts.reduce(
        (s, a) => s + a.legacyEntitlements.pendingShardsBalance,
        0,
      ),
      eligibleMaplePlusAccounts: eligibleAccounts.filter((a) => a.legacyEntitlements.maplePlus).length,
      eligibleBetaAccessAccounts: eligibleAccounts.filter((a) => a.legacyEntitlements.betaAccess).length,
      eligibleLegacyOwnedCosmeticsCount: eligibleAccounts.reduce(
        (s, a) => s + a.legacyEntitlements.ownedCosmeticsCount,
        0,
      ),
      canonicalOwnedCosmeticsCount,
      canonicalEquippedCosmeticsCount,
      canonicalOwnedBadgesCount,
      paymentRecordsCount: retainedByTable.payment_records ?? 0,
      shardsLedgerCount: retainedByTable.shards_ledger ?? 0,
      minecraftShardsLedgerCount: retainedByTable.minecraft_shards_ledger ?? 0,
      tebexCheckoutSessionsCount: retainedByTable.tebex_checkout_sessions ?? 0,
      tebexWebhookEventsCount: retainedByTable.tebex_webhook_events ?? 0,
      financialAuditLogsCount: retainedByTable.financial_audit_logs ?? 0,
    },
    recordsScheduledForDeletion: {
      ineligibleUserIdsCount: ineligibleUserIds.length,
      byTable: deletionByTable,
    },
    legallyRetainedOrSharedRecords: {
      byTable: retainedByTable,
      note: 'Financial, audit, moderation, punishment, partnership, and historical support records are retained with nullable user references nulled out (or NOT NULL audit references anonymized to a deterministic deleted: tombstone).',
    },
    conflicts,
    manualReviewWarnings,
    emailBasedPrivilegeWarnings: {
      panelAccessEmailsCount,
      codeBlockers: [
        'RESOLVED (code): server/services/minecraftOAuth.ts now verifies Microsoft ID tokens via trusted JWKS, RS256 signature, iss, aud, exp, nbf, iat, and constant-time nonce validation (migration 0054 adds oauth_states.nonce_hash).',
        'RESOLVED (code): server/services/accountRepo.ts & server/services/partnershipsRepo.ts no longer grant admin/staff/owner privileges from STAFF_EMAILS or panel_access_emails; staff hierarchy resolves strictly from verified Minecraft UUID primary roles and existing DB roles.',
        'RESOLVED (code): server/routes/authRoutes.ts returns 410 Gone (MICROSOFT_AUTH_ONLY) on legacy password/registration endpoints by default unless MAPLE_ENABLE_LEGACY_PASSWORD_AUTH=true is explicitly set.',
        'RESOLVED (code): server/routes/supportPlatformRoutes.ts accepts unauthenticated email-based guest support submissions with HMAC-SHA256 signed lookup/reply tokens.',
        'RESOLVED (code): server/services/accountRepo.ts cleanupUserReferencesBeforeDelete() preserves Minecraft UUID playtime by default and cleans up migration 0026–0053 user references.',
        'OPEN (external/infra): Production PostgreSQL read-only audit requires DATABASE_URL credentials; Maple-Client and Maple-UI repositories must be verified for Microsoft-only OIDC compatibility before live cutover.',
      ],
    },
    accounts,
  };
}

export async function createVerifiedMigrationBackup(
  db: MapleDatabase,
  outputDir: string,
): Promise<{filePath: string; manifest: IdentityMigrationBackupManifest}> {
  fs.mkdirSync(outputDir, {recursive: true});
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filePath = path.join(outputDir, `maple-identity-backup-${stamp}.json`);

  const tablesData: Record<string, Record<string, unknown>[]> = {};
  const tablesManifest: Record<string, {rowCount: number; sha256: string}> = {};

  for (const tbl of BACKUP_TABLES) {
    const rows = await safeQueryAll<Record<string, unknown>>(db, `SELECT * FROM ${tbl}`);
    tablesData[tbl] = rows;
    tablesManifest[tbl] = {
      rowCount: rows.length,
      sha256: computeTableChecksum(rows),
    };
  }

  const manifestSha256 = sha256Text(stableJsonStringify(tablesManifest));
  const manifest: IdentityMigrationBackupManifest = {
    formatVersion: 1,
    exportedAtIso: new Date().toISOString(),
    dialect: db.dialect,
    tables: tablesManifest,
    manifestSha256,
  };

  fs.writeFileSync(filePath, JSON.stringify({manifest, data: tablesData}, null, 2), 'utf8');

  const verified = verifyMigrationBackupFile(filePath);
  if (!verified.ok) {
    throw new Error(`Backup verification failed immediately after export: ${verified.error}`);
  }

  return {filePath, manifest};
}

export function verifyMigrationBackupFile(
  filePath: string,
): {ok: true; manifest: IdentityMigrationBackupManifest} | {ok: false; error: string} {
  try {
    if (!fs.existsSync(filePath)) {
      return {ok: false, error: `Backup file does not exist: ${filePath}`};
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as {
      manifest?: IdentityMigrationBackupManifest;
      data?: Record<string, Record<string, unknown>[]>;
    };
    if (!parsed.manifest || !parsed.data || parsed.manifest.formatVersion !== 1) {
      return {ok: false, error: 'Invalid backup file format or unsupported formatVersion.'};
    }

    const expectedManifestSha = sha256Text(stableJsonStringify(parsed.manifest.tables));
    if (expectedManifestSha !== parsed.manifest.manifestSha256) {
      return {ok: false, error: 'Backup manifest checksum mismatch.'};
    }

    for (const [tbl, meta] of Object.entries(parsed.manifest.tables)) {
      const rows = parsed.data[tbl];
      if (!Array.isArray(rows)) {
        return {ok: false, error: `Backup is missing table array for "${tbl}".`};
      }
      if (rows.length !== meta.rowCount) {
        return {ok: false, error: `Row count mismatch for table "${tbl}".`};
      }
      const actualSha = computeTableChecksum(rows);
      if (actualSha !== meta.sha256) {
        return {ok: false, error: `Checksum mismatch for table "${tbl}".`};
      }
    }

    return {ok: true, manifest: parsed.manifest};
  } catch (err) {
    return {ok: false, error: err instanceof Error ? err.message : 'Backup verification failed.'};
  }
}

export async function ensureIdentityMigrationTables(exec: SqlExecutor): Promise<void> {
  await exec.execute(
    `CREATE TABLE IF NOT EXISTS identity_migration_runs (
      run_id TEXT PRIMARY KEY,
      run_type TEXT NOT NULL CHECK (run_type IN ('eligible_migration', 'ineligible_deletion')),
      status TEXT NOT NULL CHECK (status IN ('completed', 'rolled_back')),
      summary_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      rolled_back_at TEXT
    )`,
  );
  await exec.execute(
    `CREATE TABLE IF NOT EXISTS identity_uuid_migration_map (
      legacy_user_id TEXT PRIMARY KEY,
      minecraft_uuid TEXT NOT NULL UNIQUE,
      microsoft_subject TEXT,
      migrated_role TEXT NOT NULL,
      support_role_slug TEXT,
      partnership_is_owner INTEGER NOT NULL DEFAULT 0,
      migration_run_id TEXT NOT NULL,
      migrated_at TEXT NOT NULL
    )`,
  );
  await exec.execute(
    `CREATE TABLE IF NOT EXISTS identity_migration_rollback_snapshots (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      table_name TEXT NOT NULL,
      row_pk TEXT NOT NULL,
      operation TEXT NOT NULL CHECK (operation IN ('insert', 'update', 'delete')),
      before_json TEXT,
      created_at TEXT NOT NULL
    )`,
  );
}

async function saveRollbackRow(
  tx: SqlExecutor,
  params: {
    runId: string;
    tableName: string;
    rowPk: string;
    operation: 'insert' | 'update' | 'delete';
    beforeRow: Record<string, unknown> | null;
    nowIso: string;
  },
): Promise<void> {
  await tx.execute(
    `INSERT INTO identity_migration_rollback_snapshots (
      id, run_id, table_name, row_pk, operation, before_json, created_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      `imrb_${crypto.randomUUID().replace(/-/g, '')}`,
      params.runId,
      params.tableName,
      params.rowPk,
      params.operation,
      params.beforeRow ? JSON.stringify(params.beforeRow) : null,
      params.nowIso,
    ],
  );
}

function mapPlatformRoleToIdentityRoleId(role: string): string | null {
  switch (role) {
    case 'admin':
      return 'admin';
    case 'staff':
      return 'staff';
    case 'moderator':
      return 'moderator';
    default:
      return null;
  }
}

export async function executeEligibleIdentityMigration(
  db: MapleDatabase,
  options: {
    approved: boolean;
    confirmDryRunApproved: boolean;
  },
): Promise<{
  ok: true;
  runId: string;
  migratedCount: number;
  skippedAlreadyMigratedCount: number;
  transferredRolesCount: number;
  transferredCosmeticsCount: number;
}> {
  if (!options.approved || !options.confirmDryRunApproved) {
    throw new Error(
      'Migration aborted: explicit approval (approved: true, confirmDryRunApproved: true) is required.',
    );
  }

  const report = await generateIdentityMigrationDryRunReport(db);
  if (report.summary.conflictCount > 0 || report.conflicts.length > 0) {
    throw new Error(
      `Migration aborted: ${report.conflicts.length} unresolved conflict(s) require manual resolution before migrating.`,
    );
  }

  const nowIso = new Date().toISOString();
  const runId = `imrun_${crypto.randomUUID().replace(/-/g, '')}`;
  let migratedCount = 0;
  let skippedAlreadyMigratedCount = 0;
  let transferredRolesCount = 0;
  let transferredCosmeticsCount = 0;

  await ensureIdentityMigrationTables(db);

  await db.transaction(async (tx) => {
    const eligible = report.accounts.filter((a) => a.classification === 'eligible');

    for (const acct of eligible) {
      const mcUuid = acct.minecraftUuid!;
      const existingMap = await tx.queryOne<{legacy_user_id: string; minecraft_uuid: string}>(
        `SELECT legacy_user_id, minecraft_uuid FROM identity_uuid_migration_map WHERE legacy_user_id = $1`,
        [acct.userId],
      );
      if (existingMap) {
        skippedAlreadyMigratedCount += 1;
        continue;
      }

      const existingEnt = await tx.queryOne<Record<string, unknown>>(
        `SELECT * FROM minecraft_entitlements WHERE minecraft_uuid = $1`,
        [mcUuid],
      );
      const userRow = await tx.queryOne<RawUserForMigration>(
        `SELECT * FROM maple_users WHERE id = $1`,
        [acct.userId],
      );
      if (!userRow) continue;

      if (!existingEnt) {
        await tx.execute(
          `INSERT INTO minecraft_entitlements (
            minecraft_uuid, current_username, skin_url, skin_variant,
            beta_access, maple_plus, maple_plus_plan_id, maple_plus_expires_at,
            shards_balance, pending_shards_balance, created_at, updated_at
          ) VALUES ($1, $2, $3, 'classic', $4, $5, $6, $7, $8, $9, $10, $10)`,
          [
            mcUuid,
            acct.minecraftUsername ?? acct.handle,
            `https://mc-heads.net/avatar/${encodeURIComponent(mcUuid)}/96`,
            toBool(userRow.beta_access) ? 1 : 0,
            toBool(userRow.maple_plus) ? 1 : 0,
            userRow.maple_plus_plan_id ?? null,
            userRow.maple_plus_expires_at ?? null,
            Number(userRow.shards_balance ?? 0),
            Number(userRow.pending_shards_balance ?? 0),
            nowIso,
          ],
        );
        await saveRollbackRow(tx, {
          runId,
          tableName: 'minecraft_entitlements',
          rowPk: mcUuid,
          operation: 'insert',
          beforeRow: null,
          nowIso,
        });
      } else {
        await saveRollbackRow(tx, {
          runId,
          tableName: 'minecraft_entitlements',
          rowPk: mcUuid,
          operation: 'update',
          beforeRow: existingEnt,
          nowIso,
        });
        // Preserve canonical values without double-counting on idempotent migrations.
        const nextShards = Math.max(
          Number(existingEnt.shards_balance ?? 0),
          Number(userRow.shards_balance ?? 0),
        );
        const nextPending = Math.max(
          Number(existingEnt.pending_shards_balance ?? 0),
          Number(userRow.pending_shards_balance ?? 0),
        );
        const nextBeta = toBool(existingEnt.beta_access) || toBool(userRow.beta_access) ? 1 : 0;
        const nextPlus = toBool(existingEnt.maple_plus) || toBool(userRow.maple_plus) ? 1 : 0;
        const existingExp =
          typeof existingEnt.maple_plus_expires_at === 'string'
            ? existingEnt.maple_plus_expires_at
            : null;
        const nextExp =
          userRow.maple_plus_expires_at &&
          (!existingExp || Date.parse(userRow.maple_plus_expires_at) > Date.parse(existingExp))
            ? userRow.maple_plus_expires_at
            : existingExp;

        await tx.execute(
          `UPDATE minecraft_entitlements
           SET shards_balance = $1,
               pending_shards_balance = $2,
               beta_access = $3,
               maple_plus = $4,
               maple_plus_expires_at = $5,
               updated_at = $6
           WHERE minecraft_uuid = $7`,
          [nextShards, nextPending, nextBeta, nextPlus, nextExp, nowIso, mcUuid],
        );
      }

      // Preserve legacy active cosmetics onto canonical minecraft_owned_cosmetics without duplicates.
      const legacyCos = await safeQueryAll<{
        id: string;
        cosmetic_id: string;
        cosmetic_name: string;
        source_payment_id: string | null;
        tebex_transaction_id: string | null;
        granted_at: string;
      }>(
        tx,
        `SELECT id, cosmetic_id, cosmetic_name, source_payment_id, tebex_transaction_id, granted_at
         FROM owned_cosmetics
         WHERE user_id = $1 AND status = 'active'`,
        [acct.userId],
      );
      for (const cos of legacyCos) {
        const exists = await tx.queryOne<{id: string}>(
          `SELECT id FROM minecraft_owned_cosmetics WHERE minecraft_uuid = $1 AND cosmetic_id = $2`,
          [mcUuid, cos.cosmetic_id],
        );
        if (!exists) {
          const newId = `mcos_${crypto.randomUUID().replace(/-/g, '')}`;
          await tx.execute(
            `INSERT INTO minecraft_owned_cosmetics (
              id, minecraft_uuid, cosmetic_id, cosmetic_name, kind,
              source_payment_id, tebex_transaction_id, status, equipped, granted_at
            ) VALUES ($1, $2, $3, $4, 'cosmetic', $5, $6, 'active', 0, $7)`,
            [
              newId,
              mcUuid,
              cos.cosmetic_id,
              cos.cosmetic_name,
              cos.source_payment_id ?? null,
              cos.tebex_transaction_id ?? null,
              cos.granted_at,
            ],
          );
          await saveRollbackRow(tx, {
            runId,
            tableName: 'minecraft_owned_cosmetics',
            rowPk: newId,
            operation: 'insert',
            beforeRow: null,
            nowIso,
          });
          transferredCosmeticsCount += 1;
        }
      }

      // Transfer platform administrative role to minecraft_primary_roles (canonical UUID).
      const mappedRoleId = mapPlatformRoleToIdentityRoleId(acct.role);
      if (mappedRoleId) {
        const existingRole = await tx.queryOne<Record<string, unknown>>(
          `SELECT * FROM minecraft_primary_roles WHERE minecraft_uuid = $1`,
          [mcUuid],
        );
        if (!existingRole) {
          await tx.execute(
            `INSERT INTO minecraft_primary_roles (
              minecraft_uuid, user_id, role_id, assigned_by_user_id, assigned_by_handle, reason, assigned_at, updated_at
            ) VALUES ($1, $2, $3, NULL, 'identity_migration', 'identity_migration_from_maple_account', $4, $4)`,
            [mcUuid, acct.userId, mappedRoleId, nowIso],
          );
          await saveRollbackRow(tx, {
            runId,
            tableName: 'minecraft_primary_roles',
            rowPk: mcUuid,
            operation: 'insert',
            beforeRow: null,
            nowIso,
          });
          transferredRolesCount += 1;
        }
      }

      // Ensure maple_team_members rows linked to this user carry the canonical minecraft_uuid.
      const teamRows = await safeQueryAll<Record<string, unknown>>(
        tx,
        `SELECT * FROM maple_team_members WHERE user_id = $1 AND (minecraft_uuid IS NULL OR minecraft_uuid = '')`,
        [acct.userId],
      );
      for (const tr of teamRows) {
        await saveRollbackRow(tx, {
          runId,
          tableName: 'maple_team_members',
          rowPk: String(tr.id),
          operation: 'update',
          beforeRow: tr,
          nowIso,
        });
        await tx.execute(
          `UPDATE maple_team_members SET minecraft_uuid = $1 WHERE id = $2`,
          [mcUuid, String(tr.id)],
        );
      }

      const supportRow = await tx
        .queryOne<{role_slug: string}>(
          `SELECT role_slug FROM support_staff_members WHERE user_id = $1 AND is_active = 1`,
          [acct.userId],
        )
        .catch(() => null);
      const partnershipRow = await tx
        .queryOne<{is_owner: number | boolean}>(
          `SELECT is_owner FROM maple_partnership_staff_permissions WHERE user_id = $1`,
          [acct.userId],
        )
        .catch(() => null);

      await tx.execute(
        `INSERT INTO identity_uuid_migration_map (
          legacy_user_id, minecraft_uuid, microsoft_subject, migrated_role,
          support_role_slug, partnership_is_owner, migration_run_id, migrated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          acct.userId,
          mcUuid,
          acct.microsoftSubject,
          acct.role,
          supportRow?.role_slug ?? null,
          partnershipRow && toBool(partnershipRow.is_owner) ? 1 : 0,
          runId,
          nowIso,
        ],
      );
      await saveRollbackRow(tx, {
        runId,
        tableName: 'identity_uuid_migration_map',
        rowPk: acct.userId,
        operation: 'insert',
        beforeRow: null,
        nowIso,
      });

      migratedCount += 1;
    }

    await tx.execute(
      `INSERT INTO identity_migration_runs (run_id, run_type, status, summary_json, created_at)
       VALUES ($1, 'eligible_migration', 'completed', $2, $3)`,
      [
        runId,
        JSON.stringify({
          migratedCount,
          skippedAlreadyMigratedCount,
          transferredRolesCount,
          transferredCosmeticsCount,
        }),
        nowIso,
      ],
    );
  });

  return {
    ok: true,
    runId,
    migratedCount,
    skippedAlreadyMigratedCount,
    transferredRolesCount,
    transferredCosmeticsCount,
  };
}

export async function executeIneligibleAccountDeletion(
  db: MapleDatabase,
  options: {
    approved: boolean;
    confirmDryRunApproved: boolean;
    backupFilePath: string;
    allowIneligibleWithRetainedRecords?: boolean;
  },
): Promise<{
  ok: true;
  runId: string;
  deletedUsersCount: number;
  deletedPersonalRowsCount: number;
  retainedFinancialOrAuditRowsCount: number;
}> {
  if (!options.approved || !options.confirmDryRunApproved) {
    throw new Error('Deletion aborted: explicit approval is required.');
  }

  const backupCheck = verifyMigrationBackupFile(options.backupFilePath);
  if (!backupCheck.ok) {
    throw new Error(`Deletion aborted: backup verification failed (${backupCheck.error}).`);
  }

  const report = await generateIdentityMigrationDryRunReport(db);
  if (report.summary.conflictCount > 0 || report.conflicts.length > 0) {
    throw new Error(
      `Deletion aborted: ${report.conflicts.length} unresolved conflict(s) require manual resolution.`,
    );
  }

  const warnings = report.manualReviewWarnings.filter(
    (w) =>
      w.classification === 'ineligible_discord_only' ||
      w.classification === 'ineligible_no_minecraft',
  );
  if (warnings.length > 0 && !options.allowIneligibleWithRetainedRecords) {
    throw new Error(
      `Deletion aborted: ${warnings.length} ineligible account(s) have financial/staff/entitlement records requiring manual review.`,
    );
  }

  const ineligibleUserIds = report.accounts
    .filter(
      (a) =>
        a.classification === 'ineligible_discord_only' ||
        a.classification === 'ineligible_no_minecraft',
    )
    .map((a) => a.userId);

  const nowIso = new Date().toISOString();
  const runId = `imdel_${crypto.randomUUID().replace(/-/g, '')}`;
  let deletedPersonalRowsCount = 0;

  await ensureIdentityMigrationTables(db);

  await db.transaction(async (tx) => {
    const nullableUnlinks: {table: string; col: string}[] = [
      {table: 'payment_records', col: 'user_id'},
      {table: 'payment_records', col: 'reviewed_by_user_id'},
      {table: 'payment_records', col: 'initiated_by_user_id'},
      {table: 'financial_audit_logs', col: 'user_id'},
      {table: 'tebex_webhook_events', col: 'user_id'},
      {table: 'identity_ownership_audit_logs', col: 'user_id'},
      {table: 'identity_ownership_audit_logs', col: 'actor_user_id'},
      {table: 'role_assignment_audit_logs', col: 'target_user_id'},
      {table: 'support_tickets', col: 'user_id'},
      {table: 'support_tickets', col: 'assigned_staff_id'},
      {table: 'support_tickets', col: 'assigned_agent_id'},
      {table: 'support_ticket_messages', col: 'author_user_id'},
      {table: 'support_attachments', col: 'uploader_user_id'},
      {table: 'support_csat_feedback', col: 'user_id'},
      {table: 'support_csat_feedback', col: 'agent_user_id'},
      {table: 'support_customer_notes', col: 'author_user_id'},
      {table: 'support_audit_logs', col: 'actor_user_id'},
      {table: 'support_kb_articles', col: 'author_user_id'},
      {table: 'maple_punishments', col: 'target_user_id'},
      {table: 'maple_punishments', col: 'issued_by_user_id'},
      {table: 'maple_punishments', col: 'revoked_by_user_id'},
      {table: 'maple_partnership_organizations', col: 'assigned_rep_user_id'},
      {table: 'maple_partnership_organizations', col: 'linked_partner_user_id'},
      {table: 'maple_partnership_active', col: 'responsible_rep_user_id'},
      {table: 'maple_partnership_agreement_acceptances', col: 'accepted_by_user_id'},
      {table: 'maple_partnership_audit_logs', col: 'actor_user_id'},
      {table: 'moderation_appeals', col: 'reviewed_by_user_id'},
      {table: 'moderation_case_notes', col: 'author_user_id'},
      {table: 'moderation_cases', col: 'moderator_user_id'},
      {table: 'moderation_member_reports', col: 'linked_user_id'},
      {table: 'moderation_member_reports', col: 'reviewed_by_user_id'},
      {table: 'launcher_sessions', col: 'user_id'},
      {table: 'client_pkce_codes', col: 'user_id'},
      {table: 'discord_bot_link_sessions', col: 'consumed_by_user_id'},
      {table: 'maple_team_members', col: 'user_id'},
      {table: 'maple_team_members', col: 'created_by_user_id'},
      {table: 'cosmetic_claim_logs', col: 'user_id'},
      {table: 'cosmetic_gift_records', col: 'recipient_user_id'},
    ];

    for (const userId of ineligibleUserIds) {
      const tombstone = `deleted:${sha256Text(userId).slice(0, 16)}`;

      // Snapshot user row for rollback BEFORE deleting.
      const userRow = await tx.queryOne<Record<string, unknown>>(
        `SELECT * FROM maple_users WHERE id = $1`,
        [userId],
      );
      if (!userRow) continue;

      // Remove email-based panel access rows for deleted ineligible accounts.
      if (typeof userRow.primary_email_lower === 'string' && userRow.primary_email_lower) {
        await tx
          .execute(`DELETE FROM panel_access_emails WHERE email_lower = $1`, [
            userRow.primary_email_lower,
          ])
          .catch(() => null);
      }

      // Preserve NOT NULL audit rows using deterministic tombstone IDs.
      await tx
        .execute(`UPDATE admin_audit_logs SET actor_user_id = $1 WHERE actor_user_id = $2`, [
          tombstone,
          userId,
        ])
        .catch(() => null);
      await tx
        .execute(`UPDATE admin_audit_logs SET target_user_id = $1 WHERE target_user_id = $2`, [
          tombstone,
          userId,
        ])
        .catch(() => null);
      await tx
        .execute(
          `UPDATE role_assignment_audit_logs SET actor_user_id = $1 WHERE actor_user_id = $2`,
          [tombstone, userId],
        )
        .catch(() => null);

      // Preserve shared/legal/financial/support/org/moderation rows by nulling nullable user refs.
      for (const ref of nullableUnlinks) {
        await tx
          .execute(`UPDATE ${ref.table} SET ${ref.col} = NULL WHERE ${ref.col} = $1`, [userId])
          .catch(() => null);
      }

      // Snapshot and delete personal rows.
      for (const spec of PERSONAL_DELETION_TABLES) {
        const rows = await safeQueryAll<Record<string, unknown>>(
          tx,
          `SELECT * FROM ${spec.table} WHERE ${spec.userCol} = $1`,
          [userId],
        );
        for (const r of rows) {
          await saveRollbackRow(tx, {
            runId,
            tableName: spec.table,
            rowPk: String(r.id ?? r.user_id ?? r.customer_user_id ?? r.state_hash ?? r.code ?? crypto.randomUUID()),
            operation: 'delete',
            beforeRow: r,
            nowIso,
          });
        }
        const del = await tx
          .execute(`DELETE FROM ${spec.table} WHERE ${spec.userCol} = $1`, [userId])
          .catch(() => ({rowCount: 0}));
        deletedPersonalRowsCount += del.rowCount;
      }

      await saveRollbackRow(tx, {
        runId,
        tableName: 'maple_users',
        rowPk: userId,
        operation: 'delete',
        beforeRow: userRow,
        nowIso,
      });

      await tx.execute(`DELETE FROM maple_users WHERE id = $1`, [userId]);
    }

    await tx.execute(
      `INSERT INTO identity_migration_runs (run_id, run_type, status, summary_json, created_at)
       VALUES ($1, 'ineligible_deletion', 'completed', $2, $3)`,
      [
        runId,
        JSON.stringify({
          deletedUsersCount: ineligibleUserIds.length,
          deletedPersonalRowsCount,
          backupFilePath: path.basename(options.backupFilePath),
        }),
        nowIso,
      ],
    );
  });

  const retainedFinancialOrAuditRowsCount = Object.values(
    report.legallyRetainedOrSharedRecords.byTable,
  ).reduce((a, b) => a + b, 0);

  return {
    ok: true,
    runId,
    deletedUsersCount: ineligibleUserIds.length,
    deletedPersonalRowsCount,
    retainedFinancialOrAuditRowsCount,
  };
}

const TABLE_PRIMARY_KEYS: Record<string, string> = {
  maple_users: 'id',
  minecraft_entitlements: 'minecraft_uuid',
  minecraft_owned_cosmetics: 'id',
  minecraft_primary_roles: 'minecraft_uuid',
  maple_team_members: 'id',
  identity_uuid_migration_map: 'legacy_user_id',
  auth_identities: 'id',
  linked_discord_identities: 'id',
  sessions: 'id',
  email_verifications: 'id',
  password_resets: 'id',
  oauth_states: 'state_hash',
  discord_link_codes: 'code',
  staff_accessibility_preferences: 'user_id',
  user_social_links: 'id',
  maple_dashboard_notification_reads: 'id',
  maple_custom_statuses: 'minecraft_uuid',
  maple_daily_streaks: 'minecraft_uuid',
  daily_reward_blacklist: 'id',
  support_customer_notes: 'id',
  support_customer_tags: 'customer_user_id',
  support_staff_members: 'user_id',
  maple_partnership_staff_permissions: 'user_id',
  legacy_pending_entitlement_claims: 'id',
};

export async function rollbackIdentityMigrationRun(
  db: MapleDatabase,
  runId: string,
): Promise<{ok: true; restoredCount: number; alreadyRolledBack: boolean}> {
  await ensureIdentityMigrationTables(db);
  const run = await db.queryOne<{run_id: string; status: string}>(
    `SELECT run_id, status FROM identity_migration_runs WHERE run_id = $1`,
    [runId],
  );
  if (!run) {
    throw new Error(`Migration run "${runId}" not found.`);
  }
  if (run.status === 'rolled_back') {
    return {ok: true, restoredCount: 0, alreadyRolledBack: true};
  }

  const snapshots = await db.queryAll<{
    id: string;
    table_name: string;
    row_pk: string;
    operation: 'insert' | 'update' | 'delete';
    before_json: string | null;
  }>(
    `SELECT id, table_name, row_pk, operation, before_json
     FROM identity_migration_rollback_snapshots
     WHERE run_id = $1
     ORDER BY rowid DESC`,
    [runId],
  ).catch(async () =>
    db.queryAll<{
      id: string;
      table_name: string;
      row_pk: string;
      operation: 'insert' | 'update' | 'delete';
      before_json: string | null;
    }>(
      `SELECT id, table_name, row_pk, operation, before_json
       FROM identity_migration_rollback_snapshots
       WHERE run_id = $1
       ORDER BY created_at DESC, id DESC`,
      [runId],
    ),
  );

  let restoredCount = 0;
  const nowIso = new Date().toISOString();

  await db.transaction(async (tx) => {
    for (const snap of snapshots) {
      const pkCol = TABLE_PRIMARY_KEYS[snap.table_name];
      if (!pkCol) continue;

      if (snap.operation === 'insert') {
        await tx.execute(`DELETE FROM ${snap.table_name} WHERE ${pkCol} = $1`, [snap.row_pk]);
        restoredCount += 1;
      } else if ((snap.operation === 'update' || snap.operation === 'delete') && snap.before_json) {
        const beforeRow = JSON.parse(snap.before_json) as Record<string, unknown>;
        const cols = Object.keys(beforeRow);
        const vals = cols.map((c) => {
          const v = beforeRow[c];
          return typeof v === 'boolean' ? (v ? 1 : 0) : ((v as string | number | null) ?? null);
        });
        if (snap.operation === 'update') {
          const setSql = cols.map((c, i) => `${c} = $${i + 1}`).join(', ');
          await tx.execute(
            `UPDATE ${snap.table_name} SET ${setSql} WHERE ${pkCol} = $${cols.length + 1}`,
            [...vals, snap.row_pk],
          );
          restoredCount += 1;
        } else {
          const colList = cols.join(', ');
          const ph = buildPlaceholders(cols.length);
          await tx.execute(
            `INSERT INTO ${snap.table_name} (${colList}) VALUES (${ph}) ON CONFLICT (${pkCol}) DO NOTHING`,
            vals,
          );
          restoredCount += 1;
        }
      }
    }

    await tx.execute(
      `UPDATE identity_migration_runs SET status = 'rolled_back', rolled_back_at = $1 WHERE run_id = $2`,
      [nowIso, runId],
    );
  });

  return {ok: true, restoredCount, alreadyRolledBack: false};
}
