import crypto from 'node:crypto';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase, SqlExecutor} from '../db/client.ts';
import type {AccountView} from './accountRepo.ts';
import {
  ALL_MODERATION_PERMISSIONS,
  DEFAULT_MODERATION_ROLE_PERMISSIONS,
  MODERATION_ROLE_ORDER,
  MODERATION_ROLE_RANK,
  buildDefaultModerationConfig,
  evaluateWordFilter,
  getDefaultEscalationPolicies,
  getPredefinedFilterSeedTerms,
  isValidDiscordSnowflake,
  normalizeModerationTerm,
  type EscalationPolicyDto,
  type EscalationStepPolicy,
  type FilterCategory,
  type FilterMatchMode,
  type ModerationAutoAction,
  type ModerationCaseDto,
  type ModerationCaseNoteDto,
  type ModerationCaseSource,
  type ModerationCaseStatus,
  type ModerationFilterRuleDto,
  type ModerationFilterTestResult,
  type ModerationGuildConfig,
  type ModerationModuleKey,
  type ModerationPermission,
  type ModerationRaidState,
  type ModerationRoleKey,
  type ModerationSeverity,
} from '../../shared/moderation.ts';
import {
  buildReportPunishmentContextNote,
  canReviewDiscordReport,
  formatReportEvidenceSummary,
  isSafeHttpUrl,
  validateReportImageEvidence,
  type DiscordReportPunishmentPrefill,
  type ReportIdentityLinkStatus,
  type ReportResolutionType,
  type ReportSourceType,
} from '../../shared/discordReports.ts';

function toBool(value: unknown): boolean {
  return value === true || value === 1 || value === '1';
}

function toDbBool(value: boolean): number {
  return value ? 1 : 0;
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function sanitizeSnowflakeList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<string>();
  for (const item of raw) {
    if (typeof item === 'string' && isValidDiscordSnowflake(item.trim())) {
      out.add(item.trim());
    }
  }
  return Array.from(out).slice(0, 100);
}

function sanitizeStringList(raw: unknown, maxItems = 100, maxLen = 120): string[] {
  if (!Array.isArray(raw)) return [];
  const out = new Set<string>();
  for (const item of raw) {
    if (typeof item === 'string') {
      const t = item.trim();
      if (t) out.add(t.slice(0, maxLen));
    }
  }
  return Array.from(out).slice(0, maxItems);
}

const VALID_ACTIONS = new Set<ModerationAutoAction>([
  'delete_message',
  'dm_warning',
  'record_warning',
  'timeout',
  'kick',
  'ban',
  'staff_review',
]);

function sanitizeActions(raw: unknown, fallback: ModerationAutoAction[] = []): ModerationAutoAction[] {
  if (!Array.isArray(raw)) return fallback;
  const out = new Set<ModerationAutoAction>();
  for (const item of raw) {
    if (typeof item === 'string' && VALID_ACTIONS.has(item as ModerationAutoAction)) {
      out.add(item as ModerationAutoAction);
    }
  }
  return Array.from(out);
}

const VALID_FILTER_CATEGORIES = new Set<FilterCategory>([
  'inappropriate_language',
  'insults_harassment',
  'spam_expressions',
  'advertising',
  'suspicious_links',
  'custom_rules',
]);

const VALID_MATCH_MODES = new Set<FilterMatchMode>(['word', 'exact_phrase', 'obfuscated']);
const VALID_SEVERITIES = new Set<ModerationSeverity>(['low', 'medium', 'high', 'critical']);
const VALID_PERMISSIONS = new Set<ModerationPermission>(ALL_MODERATION_PERMISSIONS);

export function resolveEffectiveGuildId(config: ServerConfig, requested?: string | null): string {
  if (requested && isValidDiscordSnowflake(requested)) return requested.trim();
  if (config.discord.testGuildId && isValidDiscordSnowflake(config.discord.testGuildId)) {
    return config.discord.testGuildId.trim();
  }
  if (config.discord.guildId && isValidDiscordSnowflake(config.discord.guildId)) {
    return config.discord.guildId.trim();
  }
  return 'default';
}

export interface ModerationActorContext {
  userId: string;
  handle: string;
  discordUserId: string | null;
  roleKey: ModerationRoleKey;
  permissions: Set<ModerationPermission>;
  isOwner: boolean;
}

export async function resolveModerationActorContext(
  db: MapleDatabase,
  config: ServerConfig,
  account: AccountView,
): Promise<ModerationActorContext | null> {
  const emailLower = (account.email ?? '').trim().toLowerCase();
  const rootEmails = new Set((config.staff.emails ?? []).map((e) => e.trim().toLowerCase()));
  const isRootOwner = Boolean(emailLower && rootEmails.has(emailLower));

  let roleKey: ModerationRoleKey | null = null;
  if (isRootOwner) {
    roleKey = 'owner';
  } else if (account.role === 'admin') {
    roleKey = 'administrator';
  } else if (account.role === 'staff') {
    roleKey = 'senior_moderator';
  } else if (account.role === 'moderator') {
    roleKey = 'moderator';
  } else {
    // Check if the user has an active support_staff_profiles assignment
    const supportRow = await db
      .queryOne<{user_id: string}>(
        `SELECT user_id FROM support_staff_profiles WHERE user_id = $1 AND active = 1`,
        [account.id],
      )
      .catch(() => null);
    if (supportRow) {
      roleKey = 'support_staff';
    }
  }

  if (!roleKey) return null;

  const matrix = await getRolePermissionsMatrix(db);
  const perms = new Set<ModerationPermission>(matrix[roleKey] ?? DEFAULT_MODERATION_ROLE_PERMISSIONS[roleKey]);
  if (roleKey === 'owner') {
    for (const p of ALL_MODERATION_PERMISSIONS) perms.add(p);
  }

  return {
    userId: account.id,
    handle: account.handle,
    discordUserId: account.linkedDiscord?.discordUserId ?? null,
    roleKey,
    permissions: perms,
    isOwner: roleKey === 'owner',
  };
}

export async function resolveModerationActorByDiscordId(
  db: MapleDatabase,
  config: ServerConfig,
  discordUserId: string,
): Promise<ModerationActorContext | null> {
  if (!isValidDiscordSnowflake(discordUserId)) return null;
  const row = await db.queryOne<{
    id: string;
    handle: string;
    primary_email: string | null;
    role: string;
  }>(
    `SELECT u.id, u.handle, u.primary_email, u.role
     FROM maple_users u
     INNER JOIN linked_discord_identities d ON d.user_id = u.id
     WHERE d.discord_user_id = $1 AND u.account_status = 'active'
     LIMIT 1`,
    [discordUserId],
  );
  if (!row) return null;
  const emailLower = (row.primary_email ?? '').trim().toLowerCase();
  const rootEmails = new Set((config.staff.emails ?? []).map((e) => e.trim().toLowerCase()));
  let roleKey: ModerationRoleKey | null = null;
  if (emailLower && rootEmails.has(emailLower)) {
    roleKey = 'owner';
  } else if (row.role === 'admin') {
    roleKey = 'administrator';
  } else if (row.role === 'staff') {
    roleKey = 'senior_moderator';
  } else if (row.role === 'moderator') {
    roleKey = 'moderator';
  } else {
    const supportRow = await db
      .queryOne<{user_id: string}>(
        `SELECT user_id FROM support_staff_profiles WHERE user_id = $1 AND active = 1`,
        [row.id],
      )
      .catch(() => null);
    if (supportRow) roleKey = 'support_staff';
  }
  if (!roleKey) return null;

  const matrix = await getRolePermissionsMatrix(db);
  const perms = new Set<ModerationPermission>(matrix[roleKey] ?? DEFAULT_MODERATION_ROLE_PERMISSIONS[roleKey]);
  if (roleKey === 'owner') {
    for (const p of ALL_MODERATION_PERMISSIONS) perms.add(p);
  }
  return {
    userId: row.id,
    handle: row.handle,
    discordUserId,
    roleKey,
    permissions: perms,
    isOwner: roleKey === 'owner',
  };
}

export async function ensureModerationSeeded(db: MapleDatabase, guildId: string): Promise<void> {
  const now = new Date().toISOString();

  // 1. Seed default guild config
  const existingConfig = await db.queryOne<{guild_id: string}>(
    `SELECT guild_id FROM moderation_guild_configs WHERE guild_id = $1`,
    [guildId],
  );
  if (!existingConfig) {
    const defaults = buildDefaultModerationConfig(guildId);
    await db.execute(
      `INSERT INTO moderation_guild_configs (
        guild_id, version, modules_json, auto_role_json, spam_json, links_json,
        anti_raid_json, mentions_json, account_protection_json, workflows_json,
        raid_state_json, updated_by_user_id, updated_by_handle, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, NULL, 'system', $12, $12)
      ON CONFLICT (guild_id) DO NOTHING`,
      [
        guildId,
        1,
        JSON.stringify(defaults.modules),
        JSON.stringify(defaults.autoRole),
        JSON.stringify(defaults.spam),
        JSON.stringify(defaults.links),
        JSON.stringify(defaults.antiRaid),
        JSON.stringify(defaults.mentions),
        JSON.stringify(defaults.accountProtection),
        JSON.stringify(defaults.workflows),
        JSON.stringify(defaults.raidState),
        now,
      ],
    );
  }

  // 2. Seed role permissions matrix
  for (const roleKey of MODERATION_ROLE_ORDER) {
    await db.execute(
      `INSERT INTO moderation_role_permissions (role_key, permissions_json, updated_by_user_id, updated_by_handle, updated_at)
       VALUES ($1, $2, NULL, 'system', $3)
       ON CONFLICT (role_key) DO NOTHING`,
      [roleKey, JSON.stringify(DEFAULT_MODERATION_ROLE_PERMISSIONS[roleKey]), now],
    );
  }

  // 3. Seed case number sequence
  await db.execute(
    `INSERT INTO moderation_case_seq (seq_key, next_num)
     VALUES ($1, 1001)
     ON CONFLICT (seq_key) DO NOTHING`,
    [guildId],
  );

  // 4. Seed predefined editable filter rules if guild has none yet
  const filterCountRow = await db.queryOne<{cnt: number | string}>(
    `SELECT COUNT(*) AS cnt FROM moderation_filter_rules WHERE guild_id = $1`,
    [guildId],
  );
  if (Number(filterCountRow?.cnt ?? 0) === 0) {
    const seeds = getPredefinedFilterSeedTerms();
    for (const seed of seeds) {
      const id = `rule_${crypto.randomBytes(6).toString('hex')}`;
      await db.execute(
        `INSERT INTO moderation_filter_rules (
          id, guild_id, category, term, normalized_term, match_mode, case_sensitive,
          normalize_substitutions, normalize_repeated_chars, normalize_spacing,
          exceptions_json, excluded_channels_json, excluded_roles_json, actions_json,
          severity, notes, enabled, is_predefined, created_by_handle, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, 0, 1, 1, 1, $7, '[]', '[]', $8, $9, $10, 1, 1, 'system', $11, $11)`,
        [
          id,
          guildId,
          seed.category,
          seed.term,
          normalizeModerationTerm(seed.term),
          seed.matchMode,
          JSON.stringify(seed.exceptions),
          JSON.stringify(seed.actions),
          seed.severity,
          seed.notes,
          now,
        ],
      );
    }
  }

  // 5. Seed escalation policies
  const policySeeds = getDefaultEscalationPolicies(guildId);
  for (const p of policySeeds) {
    const id = `esc_${guildId}_${p.category}`;
    await db.execute(
      `INSERT INTO moderation_escalation_policies (
        id, guild_id, category, label, violation_window_hours, warning_expiry_days,
        reset_after_clean_days, steps_json, enabled, updated_by_handle, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'system', $10)
      ON CONFLICT (guild_id, category) DO NOTHING`,
      [
        id,
        guildId,
        p.category,
        p.label,
        p.violationWindowHours,
        p.warningExpiryDays,
        p.resetAfterCleanDays,
        JSON.stringify(p.steps),
        toDbBool(p.enabled),
        now,
      ],
    );
  }
}

export async function recordConfigAuditLog(
  exec: SqlExecutor,
  params: {
    guildId: string;
    actorUserId: string | null;
    actorHandle: string;
    entityType: string;
    entityId?: string | null;
    changeSummary: string;
    previousValue?: unknown;
    newValue?: unknown;
  },
): Promise<void> {
  const id = `maud_${crypto.randomBytes(8).toString('hex')}`;
  await exec.execute(
    `INSERT INTO moderation_config_audit_logs (
      id, guild_id, actor_user_id, actor_handle, entity_type, entity_id,
      change_summary, previous_value_json, new_value_json, created_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      id,
      params.guildId,
      params.actorUserId,
      params.actorHandle,
      params.entityType,
      params.entityId ?? null,
      params.changeSummary.slice(0, 500),
      params.previousValue !== undefined ? JSON.stringify(params.previousValue) : null,
      params.newValue !== undefined ? JSON.stringify(params.newValue) : null,
      new Date().toISOString(),
    ],
  );
}

// ---------- Guild Config ----------

interface GuildConfigRow extends Record<string, unknown> {
  guild_id: string;
  version: number | string;
  modules_json: string;
  auto_role_json: string;
  spam_json: string;
  links_json: string;
  anti_raid_json: string;
  mentions_json: string;
  account_protection_json: string;
  workflows_json: string;
  raid_state_json: string;
  updated_by_handle: string | null;
  updated_at: string;
}

function mapGuildConfigRow(row: GuildConfigRow): ModerationGuildConfig {
  const def = buildDefaultModerationConfig(row.guild_id);
  const raidState = {
    ...def.raidState,
    ...safeJsonParse<Partial<ModerationRaidState>>(row.raid_state_json, {}),
  };

  // Evaluate auto-recovery lazily when reading
  if (
    raidState.active &&
    raidState.expiresAtIso &&
    Date.parse(raidState.expiresAtIso) <= Date.now()
  ) {
    const antiRaid = {
      ...def.antiRaid,
      ...safeJsonParse<Partial<ModerationGuildConfig['antiRaid']>>(row.anti_raid_json, {}),
    };
    if (antiRaid.autoRecover) {
      raidState.active = false;
      raidState.reason = 'Auto-recovered after protection window elapsed.';
    }
  }

  return {
    guildId: row.guild_id,
    version: Number(row.version ?? 1),
    modules: {
      ...def.modules,
      ...safeJsonParse<Partial<Record<ModerationModuleKey, boolean>>>(row.modules_json, {}),
    },
    autoRole: {
      ...def.autoRole,
      ...safeJsonParse<Partial<ModerationGuildConfig['autoRole']>>(row.auto_role_json, {}),
    },
    spam: {
      ...def.spam,
      ...safeJsonParse<Partial<ModerationGuildConfig['spam']>>(row.spam_json, {}),
    },
    links: {
      ...def.links,
      ...safeJsonParse<Partial<ModerationGuildConfig['links']>>(row.links_json, {}),
    },
    antiRaid: {
      ...def.antiRaid,
      ...safeJsonParse<Partial<ModerationGuildConfig['antiRaid']>>(row.anti_raid_json, {}),
    },
    mentions: {
      ...def.mentions,
      ...safeJsonParse<Partial<ModerationGuildConfig['mentions']>>(row.mentions_json, {}),
    },
    accountProtection: {
      ...def.accountProtection,
      ...safeJsonParse<Partial<ModerationGuildConfig['accountProtection']>>(
        row.account_protection_json,
        {},
      ),
    },
    workflows: {
      ...def.workflows,
      ...safeJsonParse<Partial<ModerationGuildConfig['workflows']>>(row.workflows_json, {}),
    },
    raidState,
    updatedAtIso: row.updated_at,
    updatedByHandle: row.updated_by_handle,
  };
}

export async function getModerationConfig(
  db: MapleDatabase,
  guildId: string,
): Promise<ModerationGuildConfig> {
  await ensureModerationSeeded(db, guildId);
  const row = await db.queryOne<GuildConfigRow>(
    `SELECT * FROM moderation_guild_configs WHERE guild_id = $1`,
    [guildId],
  );
  if (!row) return buildDefaultModerationConfig(guildId);
  return mapGuildConfigRow(row);
}

export async function updateModerationConfig(
  db: MapleDatabase,
  guildId: string,
  patch: Partial<{
    modules: Partial<Record<ModerationModuleKey, boolean>>;
    autoRole: Partial<ModerationGuildConfig['autoRole']>;
    spam: Partial<ModerationGuildConfig['spam']>;
    links: Partial<ModerationGuildConfig['links']>;
    antiRaid: Partial<ModerationGuildConfig['antiRaid']>;
    mentions: Partial<ModerationGuildConfig['mentions']>;
    accountProtection: Partial<ModerationGuildConfig['accountProtection']>;
    workflows: Partial<ModerationGuildConfig['workflows']>;
  }>,
  actor: {userId: string | null; handle: string},
  changeSummary?: string,
): Promise<ModerationGuildConfig> {
  await ensureModerationSeeded(db, guildId);
  const current = await getModerationConfig(db, guildId);

  const nextModules = {...current.modules};
  if (patch.modules && typeof patch.modules === 'object') {
    for (const [k, v] of Object.entries(patch.modules)) {
      if (k in nextModules && typeof v === 'boolean') {
        nextModules[k as ModerationModuleKey] = v;
      }
    }
  }

  const nextAutoRole = patch.autoRole
    ? {
        defaultRoleId:
          typeof patch.autoRole.defaultRoleId === 'string' &&
          (patch.autoRole.defaultRoleId.trim() === '' || isValidDiscordSnowflake(patch.autoRole.defaultRoleId))
            ? patch.autoRole.defaultRoleId.trim()
            : current.autoRole.defaultRoleId,
        secondaryRoleIds:
          patch.autoRole.secondaryRoleIds !== undefined
            ? sanitizeSnowflakeList(patch.autoRole.secondaryRoleIds)
            : current.autoRole.secondaryRoleIds,
        delaySeconds:
          typeof patch.autoRole.delaySeconds === 'number'
            ? Math.max(0, Math.min(86400, Math.round(patch.autoRole.delaySeconds)))
            : current.autoRole.delaySeconds,
        assignAfterVerification:
          typeof patch.autoRole.assignAfterVerification === 'boolean'
            ? patch.autoRole.assignAfterVerification
            : current.autoRole.assignAfterVerification,
        skipBots:
          typeof patch.autoRole.skipBots === 'boolean'
            ? patch.autoRole.skipBots
            : current.autoRole.skipBots,
        minAccountAgeHoursForAutoRole:
          typeof patch.autoRole.minAccountAgeHoursForAutoRole === 'number'
            ? Math.max(0, Math.min(8760, Math.round(patch.autoRole.minAccountAgeHoursForAutoRole)))
            : current.autoRole.minAccountAgeHoursForAutoRole,
        excludedMemberIds:
          patch.autoRole.excludedMemberIds !== undefined
            ? sanitizeSnowflakeList(patch.autoRole.excludedMemberIds)
            : current.autoRole.excludedMemberIds,
      }
    : current.autoRole;

  const nextSpam = patch.spam
    ? {
        maxMessagesPerWindow: Math.max(2, Math.min(100, Math.round(Number(patch.spam.maxMessagesPerWindow ?? current.spam.maxMessagesPerWindow)))),
        windowSeconds: Math.max(2, Math.min(120, Math.round(Number(patch.spam.windowSeconds ?? current.spam.windowSeconds)))),
        maxRepeatedSameMessage: Math.max(2, Math.min(50, Math.round(Number(patch.spam.maxRepeatedSameMessage ?? current.spam.maxRepeatedSameMessage)))),
        maxDuplicateAcrossChannels: Math.max(2, Math.min(20, Math.round(Number(patch.spam.maxDuplicateAcrossChannels ?? current.spam.maxDuplicateAcrossChannels)))),
        maxMentionsPerMessage: Math.max(1, Math.min(50, Math.round(Number(patch.spam.maxMentionsPerMessage ?? current.spam.maxMentionsPerMessage)))),
        maxRepeatedSuspiciousContent: Math.max(1, Math.min(20, Math.round(Number(patch.spam.maxRepeatedSuspiciousContent ?? current.spam.maxRepeatedSuspiciousContent)))),
        actions: patch.spam.actions !== undefined ? sanitizeActions(patch.spam.actions, current.spam.actions) : current.spam.actions,
        timeoutMinutes: Math.max(1, Math.min(40320, Math.round(Number(patch.spam.timeoutMinutes ?? current.spam.timeoutMinutes)))),
        excludedChannelIds: patch.spam.excludedChannelIds !== undefined ? sanitizeSnowflakeList(patch.spam.excludedChannelIds) : current.spam.excludedChannelIds,
        excludedRoleIds: patch.spam.excludedRoleIds !== undefined ? sanitizeSnowflakeList(patch.spam.excludedRoleIds) : current.spam.excludedRoleIds,
      }
    : current.spam;

  const nextLinks = patch.links
    ? {
        blockDiscordInvites: typeof patch.links.blockDiscordInvites === 'boolean' ? patch.links.blockDiscordInvites : current.links.blockDiscordInvites,
        blockAllExternalLinks: typeof patch.links.blockAllExternalLinks === 'boolean' ? patch.links.blockAllExternalLinks : current.links.blockAllExternalLinks,
        blockSuspiciousLinks: typeof patch.links.blockSuspiciousLinks === 'boolean' ? patch.links.blockSuspiciousLinks : current.links.blockSuspiciousLinks,
        allowedDomains: patch.links.allowedDomains !== undefined ? sanitizeStringList(patch.links.allowedDomains, 200, 120).map((d) => d.toLowerCase()) : current.links.allowedDomains,
        trustedRoleIds: patch.links.trustedRoleIds !== undefined ? sanitizeSnowflakeList(patch.links.trustedRoleIds) : current.links.trustedRoleIds,
        excludedChannelIds: patch.links.excludedChannelIds !== undefined ? sanitizeSnowflakeList(patch.links.excludedChannelIds) : current.links.excludedChannelIds,
        actions: patch.links.actions !== undefined ? sanitizeActions(patch.links.actions, current.links.actions) : current.links.actions,
        trustedRoleActions: patch.links.trustedRoleActions !== undefined ? sanitizeActions(patch.links.trustedRoleActions, current.links.trustedRoleActions) : current.links.trustedRoleActions,
        timeoutMinutes: Math.max(1, Math.min(40320, Math.round(Number(patch.links.timeoutMinutes ?? current.links.timeoutMinutes)))),
      }
    : current.links;

  const cleanOptSnowflake = (val: unknown, fallback: string): string => {
    if (typeof val !== 'string') return fallback;
    const t = val.trim();
    if (t === '') return '';
    return isValidDiscordSnowflake(t) ? t : fallback;
  };

  const nextAntiRaid = patch.antiRaid
    ? {
        joinThreshold: Math.max(2, Math.min(200, Math.round(Number(patch.antiRaid.joinThreshold ?? current.antiRaid.joinThreshold)))),
        windowSeconds: Math.max(5, Math.min(600, Math.round(Number(patch.antiRaid.windowSeconds ?? current.antiRaid.windowSeconds)))),
        protectionDurationMinutes: Math.max(1, Math.min(1440, Math.round(Number(patch.antiRaid.protectionDurationMinutes ?? current.antiRaid.protectionDurationMinutes)))),
        autoRecover: typeof patch.antiRaid.autoRecover === 'boolean' ? patch.antiRaid.autoRecover : current.antiRaid.autoRecover,
        enableSlowmodeSeconds: Math.max(0, Math.min(21600, Math.round(Number(patch.antiRaid.enableSlowmodeSeconds ?? current.antiRaid.enableSlowmodeSeconds)))),
        pauseInvites: typeof patch.antiRaid.pauseInvites === 'boolean' ? patch.antiRaid.pauseInvites : current.antiRaid.pauseInvites,
        lockdownChannelIds: patch.antiRaid.lockdownChannelIds !== undefined ? sanitizeSnowflakeList(patch.antiRaid.lockdownChannelIds) : current.antiRaid.lockdownChannelIds,
        requireVerificationDuringRaid: typeof patch.antiRaid.requireVerificationDuringRaid === 'boolean' ? patch.antiRaid.requireVerificationDuringRaid : current.antiRaid.requireVerificationDuringRaid,
        flagNewAccountsUnderHours: Math.max(1, Math.min(8760, Math.round(Number(patch.antiRaid.flagNewAccountsUnderHours ?? current.antiRaid.flagNewAccountsUnderHours)))),
        notifyChannelId: cleanOptSnowflake(patch.antiRaid.notifyChannelId, current.antiRaid.notifyChannelId),
        notifyRoleId: cleanOptSnowflake(patch.antiRaid.notifyRoleId, current.antiRaid.notifyRoleId),
      }
    : current.antiRaid;

  const nextMentions = patch.mentions
    ? {
        maxTotalMentions: Math.max(1, Math.min(50, Math.round(Number(patch.mentions.maxTotalMentions ?? current.mentions.maxTotalMentions)))),
        maxRepeatedMemberMentions: Math.max(1, Math.min(30, Math.round(Number(patch.mentions.maxRepeatedMemberMentions ?? current.mentions.maxRepeatedMemberMentions)))),
        maxRoleMentions: Math.max(0, Math.min(30, Math.round(Number(patch.mentions.maxRoleMentions ?? current.mentions.maxRoleMentions)))),
        blockEveryoneHere: typeof patch.mentions.blockEveryoneHere === 'boolean' ? patch.mentions.blockEveryoneHere : current.mentions.blockEveryoneHere,
        actions: patch.mentions.actions !== undefined ? sanitizeActions(patch.mentions.actions, current.mentions.actions) : current.mentions.actions,
        timeoutMinutes: Math.max(1, Math.min(40320, Math.round(Number(patch.mentions.timeoutMinutes ?? current.mentions.timeoutMinutes)))),
        excludedChannelIds: patch.mentions.excludedChannelIds !== undefined ? sanitizeSnowflakeList(patch.mentions.excludedChannelIds) : current.mentions.excludedChannelIds,
        excludedRoleIds: patch.mentions.excludedRoleIds !== undefined ? sanitizeSnowflakeList(patch.mentions.excludedRoleIds) : current.mentions.excludedRoleIds,
      }
    : current.mentions;

  const validAcctActions = new Set(['flag_staff_review', 'apply_quarantine_role', 'require_verification']);
  const nextAccountProtection = patch.accountProtection
    ? {
        minAccountAgeHours: Math.max(1, Math.min(8760, Math.round(Number(patch.accountProtection.minAccountAgeHours ?? current.accountProtection.minAccountAgeHours)))),
        requireVerification: typeof patch.accountProtection.requireVerification === 'boolean' ? patch.accountProtection.requireVerification : current.accountProtection.requireVerification,
        restrictLinksForNewAccounts: typeof patch.accountProtection.restrictLinksForNewAccounts === 'boolean' ? patch.accountProtection.restrictLinksForNewAccounts : current.accountProtection.restrictLinksForNewAccounts,
        restrictMediaForNewAccounts: typeof patch.accountProtection.restrictMediaForNewAccounts === 'boolean' ? patch.accountProtection.restrictMediaForNewAccounts : current.accountProtection.restrictMediaForNewAccounts,
        monitorSuspiciousJoins: typeof patch.accountProtection.monitorSuspiciousJoins === 'boolean' ? patch.accountProtection.monitorSuspiciousJoins : current.accountProtection.monitorSuspiciousJoins,
        quarantineRoleId: cleanOptSnowflake(patch.accountProtection.quarantineRoleId, current.accountProtection.quarantineRoleId),
        action:
          typeof patch.accountProtection.action === 'string' && validAcctActions.has(patch.accountProtection.action)
            ? (patch.accountProtection.action as ModerationGuildConfig['accountProtection']['action'])
            : current.accountProtection.action,
      }
    : current.accountProtection;

  const wf = patch.workflows;
  const nextWorkflows = wf
    ? {
        welcomeChannelId: cleanOptSnowflake(wf.welcomeChannelId, current.workflows.welcomeChannelId),
        welcomeTemplate: typeof wf.welcomeTemplate === 'string' ? wf.welcomeTemplate.slice(0, 1500) : current.workflows.welcomeTemplate,
        welcomeUseEmbed: typeof wf.welcomeUseEmbed === 'boolean' ? wf.welcomeUseEmbed : current.workflows.welcomeUseEmbed,
        leaveChannelId: cleanOptSnowflake(wf.leaveChannelId, current.workflows.leaveChannelId),
        leaveTemplate: typeof wf.leaveTemplate === 'string' ? wf.leaveTemplate.slice(0, 1500) : current.workflows.leaveTemplate,
        verificationChannelId: cleanOptSnowflake(wf.verificationChannelId, current.workflows.verificationChannelId),
        verifiedRoleId: cleanOptSnowflake(wf.verifiedRoleId, current.workflows.verifiedRoleId),
        requireMapleLinkForVerify: typeof wf.requireMapleLinkForVerify === 'boolean' ? wf.requireMapleLinkForVerify : current.workflows.requireMapleLinkForVerify,
        suggestionsChannelId: cleanOptSnowflake(wf.suggestionsChannelId, current.workflows.suggestionsChannelId),
        suggestionsArchiveChannelId: cleanOptSnowflake(wf.suggestionsArchiveChannelId, current.workflows.suggestionsArchiveChannelId),
        reportsChannelId: cleanOptSnowflake(wf.reportsChannelId, current.workflows.reportsChannelId),
        appealsChannelId: cleanOptSnowflake(wf.appealsChannelId, current.workflows.appealsChannelId),
        modLogChannelId: cleanOptSnowflake(wf.modLogChannelId, current.workflows.modLogChannelId),
        eventLogChannelId: cleanOptSnowflake(wf.eventLogChannelId, current.workflows.eventLogChannelId),
        auditLogChannelId: cleanOptSnowflake(wf.auditLogChannelId, current.workflows.auditLogChannelId),
        staffAlertRoleId: cleanOptSnowflake(wf.staffAlertRoleId, current.workflows.staffAlertRoleId),
        exemptRoleIds: wf.exemptRoleIds !== undefined ? sanitizeSnowflakeList(wf.exemptRoleIds) : current.workflows.exemptRoleIds,
        exemptChannelIds: wf.exemptChannelIds !== undefined ? sanitizeSnowflakeList(wf.exemptChannelIds) : current.workflows.exemptChannelIds,
        defaultSlowmodeSeconds: Math.max(0, Math.min(21600, Math.round(Number(wf.defaultSlowmodeSeconds ?? current.workflows.defaultSlowmodeSeconds)))),
        slowmodeAutoThresholdPerMin: Math.max(5, Math.min(1000, Math.round(Number(wf.slowmodeAutoThresholdPerMin ?? current.workflows.slowmodeAutoThresholdPerMin)))),
        notifyOnConfigChange: typeof wf.notifyOnConfigChange === 'boolean' ? wf.notifyOnConfigChange : current.workflows.notifyOnConfigChange,
        notifyOnAutoRoleFailure: typeof wf.notifyOnAutoRoleFailure === 'boolean' ? wf.notifyOnAutoRoleFailure : current.workflows.notifyOnAutoRoleFailure,
        notifyOnRaidActivation: typeof wf.notifyOnRaidActivation === 'boolean' ? wf.notifyOnRaidActivation : current.workflows.notifyOnRaidActivation,
        notifyOnEscalation: typeof wf.notifyOnEscalation === 'boolean' ? wf.notifyOnEscalation : current.workflows.notifyOnEscalation,
      }
    : current.workflows;

  const now = new Date().toISOString();
  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE moderation_guild_configs
       SET version = version + 1,
           modules_json = $2,
           auto_role_json = $3,
           spam_json = $4,
           links_json = $5,
           anti_raid_json = $6,
           mentions_json = $7,
           account_protection_json = $8,
           workflows_json = $9,
           updated_by_user_id = $10,
           updated_by_handle = $11,
           updated_at = $12
       WHERE guild_id = $1`,
      [
        guildId,
        JSON.stringify(nextModules),
        JSON.stringify(nextAutoRole),
        JSON.stringify(nextSpam),
        JSON.stringify(nextLinks),
        JSON.stringify(nextAntiRaid),
        JSON.stringify(nextMentions),
        JSON.stringify(nextAccountProtection),
        JSON.stringify(nextWorkflows),
        actor.userId,
        actor.handle,
        now,
      ],
    );

    const changedSections = Object.keys(patch).filter((k) => patch[k as keyof typeof patch] !== undefined);
    await recordConfigAuditLog(tx, {
      guildId,
      actorUserId: actor.userId,
      actorHandle: actor.handle,
      entityType: 'guild_config',
      entityId: guildId,
      changeSummary: changeSummary || `Updated moderation config sections: ${changedSections.join(', ') || 'none'}`,
      previousValue: {
        version: current.version,
        modules: patch.modules ? current.modules : undefined,
        autoRole: patch.autoRole ? current.autoRole : undefined,
        spam: patch.spam ? current.spam : undefined,
        links: patch.links ? current.links : undefined,
        antiRaid: patch.antiRaid ? current.antiRaid : undefined,
        mentions: patch.mentions ? current.mentions : undefined,
        accountProtection: patch.accountProtection ? current.accountProtection : undefined,
        workflows: patch.workflows ? current.workflows : undefined,
      },
      newValue: patch,
    });
  });

  return getModerationConfig(db, guildId);
}

export async function setModerationRaidState(
  db: MapleDatabase,
  guildId: string,
  state: ModerationRaidState,
  actor: {userId: string | null; handle: string},
): Promise<ModerationGuildConfig> {
  await ensureModerationSeeded(db, guildId);
  const current = await getModerationConfig(db, guildId);
  const now = new Date().toISOString();
  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE moderation_guild_configs
       SET version = version + 1, raid_state_json = $2, updated_by_user_id = $3, updated_by_handle = $4, updated_at = $5
       WHERE guild_id = $1`,
      [guildId, JSON.stringify(state), actor.userId, actor.handle, now],
    );
    await recordConfigAuditLog(tx, {
      guildId,
      actorUserId: actor.userId,
      actorHandle: actor.handle,
      entityType: 'raid_mode',
      entityId: guildId,
      changeSummary: state.active
        ? `Activated raid protection mode: ${state.reason || 'manual trigger'}`
        : `Deactivated raid protection mode: ${state.reason || 'resolved'}`,
      previousValue: current.raidState,
      newValue: state,
    });
  });
  return getModerationConfig(db, guildId);
}

// ---------- Role Permissions Matrix ----------

export async function getRolePermissionsMatrix(
  db: MapleDatabase,
): Promise<Record<ModerationRoleKey, ModerationPermission[]>> {
  const rows = await db
    .queryAll<{role_key: string; permissions_json: string}>(
      `SELECT role_key, permissions_json FROM moderation_role_permissions`,
    )
    .catch(() => []);

  const result: Record<ModerationRoleKey, ModerationPermission[]> = {
    owner: [...ALL_MODERATION_PERMISSIONS],
    administrator: [...DEFAULT_MODERATION_ROLE_PERMISSIONS.administrator],
    senior_moderator: [...DEFAULT_MODERATION_ROLE_PERMISSIONS.senior_moderator],
    moderator: [...DEFAULT_MODERATION_ROLE_PERMISSIONS.moderator],
    support_staff: [...DEFAULT_MODERATION_ROLE_PERMISSIONS.support_staff],
  };

  for (const row of rows) {
    const k = row.role_key as ModerationRoleKey;
    if (!(k in result)) continue;
    if (k === 'owner') {
      result.owner = [...ALL_MODERATION_PERMISSIONS];
      continue;
    }
    const parsed = safeJsonParse<string[]>(row.permissions_json, []);
    result[k] = parsed.filter((p): p is ModerationPermission => VALID_PERMISSIONS.has(p as ModerationPermission));
  }
  return result;
}

export async function updateRolePermissionsMatrix(
  db: MapleDatabase,
  guildId: string,
  updates: Partial<Record<ModerationRoleKey, ModerationPermission[]>>,
  actor: ModerationActorContext,
): Promise<Record<ModerationRoleKey, ModerationPermission[]>> {
  const prev = await getRolePermissionsMatrix(db);
  const now = new Date().toISOString();

  await db.transaction(async (tx) => {
    for (const roleKey of MODERATION_ROLE_ORDER) {
      if (roleKey === 'owner') continue; // Owner always retains all permissions
      const incoming = updates[roleKey];
      if (!Array.isArray(incoming)) continue;
      const sanitized = Array.from(
        new Set(incoming.filter((p): p is ModerationPermission => VALID_PERMISSIONS.has(p))),
      );
      await tx.execute(
        `INSERT INTO moderation_role_permissions (role_key, permissions_json, updated_by_user_id, updated_by_handle, updated_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (role_key) DO UPDATE SET
           permissions_json = EXCLUDED.permissions_json,
           updated_by_user_id = EXCLUDED.updated_by_user_id,
           updated_by_handle = EXCLUDED.updated_by_handle,
           updated_at = EXCLUDED.updated_at`,
        [roleKey, JSON.stringify(sanitized), actor.userId, actor.handle, now],
      );
    }

    await recordConfigAuditLog(tx, {
      guildId,
      actorUserId: actor.userId,
      actorHandle: actor.handle,
      entityType: 'role_permissions',
      entityId: guildId,
      changeSummary: `Updated moderation role permission matrix (${Object.keys(updates).join(', ')})`,
      previousValue: prev,
      newValue: updates,
    });
  });

  return getRolePermissionsMatrix(db);
}

// ---------- Filter Rules ----------

interface FilterRuleRow extends Record<string, unknown> {
  id: string;
  guild_id: string;
  category: string;
  term: string;
  normalized_term: string;
  match_mode: string;
  case_sensitive: number | string | boolean;
  normalize_substitutions: number | string | boolean;
  normalize_repeated_chars: number | string | boolean;
  normalize_spacing: number | string | boolean;
  exceptions_json: string;
  excluded_channels_json: string;
  excluded_roles_json: string;
  actions_json: string;
  severity: string;
  notes: string;
  enabled: number | string | boolean;
  is_predefined: number | string | boolean;
  created_by_handle: string | null;
  created_at: string;
  updated_at: string;
}

function mapFilterRuleRow(row: FilterRuleRow): ModerationFilterRuleDto {
  return {
    id: row.id,
    guildId: row.guild_id,
    category: VALID_FILTER_CATEGORIES.has(row.category as FilterCategory)
      ? (row.category as FilterCategory)
      : 'custom_rules',
    term: row.term,
    matchMode: VALID_MATCH_MODES.has(row.match_mode as FilterMatchMode)
      ? (row.match_mode as FilterMatchMode)
      : 'word',
    caseSensitive: toBool(row.case_sensitive),
    normalizeSubstitutions: toBool(row.normalize_substitutions),
    normalizeRepeatedChars: toBool(row.normalize_repeated_chars),
    normalizeSpacing: toBool(row.normalize_spacing),
    exceptions: safeJsonParse<string[]>(row.exceptions_json, []),
    excludedChannelIds: safeJsonParse<string[]>(row.excluded_channels_json, []),
    excludedRoleIds: safeJsonParse<string[]>(row.excluded_roles_json, []),
    actions: sanitizeActions(safeJsonParse<string[]>(row.actions_json, []), ['delete_message', 'record_warning']),
    severity: VALID_SEVERITIES.has(row.severity as ModerationSeverity)
      ? (row.severity as ModerationSeverity)
      : 'medium',
    notes: row.notes || '',
    enabled: toBool(row.enabled),
    isPredefined: toBool(row.is_predefined),
    createdByHandle: row.created_by_handle,
    createdAtIso: row.created_at,
    updatedAtIso: row.updated_at,
  };
}

export async function listFilterRules(
  db: MapleDatabase,
  guildId: string,
  category?: string | null,
): Promise<ModerationFilterRuleDto[]> {
  await ensureModerationSeeded(db, guildId);
  const rows =
    category && VALID_FILTER_CATEGORIES.has(category as FilterCategory)
      ? await db.queryAll<FilterRuleRow>(
          `SELECT * FROM moderation_filter_rules WHERE guild_id = $1 AND category = $2 ORDER BY created_at DESC`,
          [guildId, category],
        )
      : await db.queryAll<FilterRuleRow>(
          `SELECT * FROM moderation_filter_rules WHERE guild_id = $1 ORDER BY category ASC, created_at DESC`,
          [guildId],
        );
  return rows.map(mapFilterRuleRow);
}

export async function createFilterRule(
  db: MapleDatabase,
  guildId: string,
  input: {
    category: string;
    term: string;
    matchMode?: string;
    caseSensitive?: boolean;
    normalizeSubstitutions?: boolean;
    normalizeRepeatedChars?: boolean;
    normalizeSpacing?: boolean;
    exceptions?: string[];
    excludedChannelIds?: string[];
    excludedRoleIds?: string[];
    actions?: string[];
    severity?: string;
    notes?: string;
    enabled?: boolean;
  },
  actor: ModerationActorContext,
): Promise<ModerationFilterRuleDto> {
  await ensureModerationSeeded(db, guildId);
  const term = String(input.term ?? '').trim();
  if (!term || term.length > 160) {
    throw new Error('Filter term must be between 1 and 160 characters.');
  }
  const category: FilterCategory = VALID_FILTER_CATEGORIES.has(input.category as FilterCategory)
    ? (input.category as FilterCategory)
    : 'custom_rules';
  const matchMode: FilterMatchMode = VALID_MATCH_MODES.has(input.matchMode as FilterMatchMode)
    ? (input.matchMode as FilterMatchMode)
    : 'word';
  const severity: ModerationSeverity = VALID_SEVERITIES.has(input.severity as ModerationSeverity)
    ? (input.severity as ModerationSeverity)
    : 'medium';
  const actions = sanitizeActions(input.actions, ['delete_message', 'record_warning']);
  if (actions.length === 0) actions.push('record_warning');

  const id = `rule_${crypto.randomBytes(6).toString('hex')}`;
  const now = new Date().toISOString();
  const normalized = normalizeModerationTerm(term, {
    caseSensitive: Boolean(input.caseSensitive),
    normalizeSubstitutions: input.normalizeSubstitutions !== false,
    normalizeRepeatedChars: input.normalizeRepeatedChars !== false,
    normalizeSpacing: input.normalizeSpacing !== false,
  });

  await db.transaction(async (tx) => {
    await tx.execute(
      `INSERT INTO moderation_filter_rules (
        id, guild_id, category, term, normalized_term, match_mode, case_sensitive,
        normalize_substitutions, normalize_repeated_chars, normalize_spacing,
        exceptions_json, excluded_channels_json, excluded_roles_json, actions_json,
        severity, notes, enabled, is_predefined, created_by_handle, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, 0, $18, $19, $19)`,
      [
        id,
        guildId,
        category,
        term,
        normalized,
        matchMode,
        toDbBool(Boolean(input.caseSensitive)),
        toDbBool(input.normalizeSubstitutions !== false),
        toDbBool(input.normalizeRepeatedChars !== false),
        toDbBool(input.normalizeSpacing !== false),
        JSON.stringify(sanitizeStringList(input.exceptions, 50, 120)),
        JSON.stringify(sanitizeSnowflakeList(input.excludedChannelIds)),
        JSON.stringify(sanitizeSnowflakeList(input.excludedRoleIds)),
        JSON.stringify(actions),
        severity,
        String(input.notes ?? '').slice(0, 500),
        toDbBool(input.enabled !== false),
        actor.handle,
        now,
      ],
    );
    await recordConfigAuditLog(tx, {
      guildId,
      actorUserId: actor.userId,
      actorHandle: actor.handle,
      entityType: 'filter_rule',
      entityId: id,
      changeSummary: `Created filter rule (${category}, ${matchMode}, ${severity})`,
      newValue: {id, category, matchMode, severity, actions, enabled: input.enabled !== false},
    });
  });

  const row = await db.queryOne<FilterRuleRow>(
    `SELECT * FROM moderation_filter_rules WHERE id = $1`,
    [id],
  );
  return mapFilterRuleRow(row!);
}

export async function updateFilterRule(
  db: MapleDatabase,
  guildId: string,
  ruleId: string,
  patch: Partial<{
    category: string;
    term: string;
    matchMode: string;
    caseSensitive: boolean;
    normalizeSubstitutions: boolean;
    normalizeRepeatedChars: boolean;
    normalizeSpacing: boolean;
    exceptions: string[];
    excludedChannelIds: string[];
    excludedRoleIds: string[];
    actions: string[];
    severity: string;
    notes: string;
    enabled: boolean;
  }>,
  actor: ModerationActorContext,
): Promise<ModerationFilterRuleDto | null> {
  const existingRow = await db.queryOne<FilterRuleRow>(
    `SELECT * FROM moderation_filter_rules WHERE id = $1 AND guild_id = $2`,
    [ruleId, guildId],
  );
  if (!existingRow) return null;
  const existing = mapFilterRuleRow(existingRow);

  const term = patch.term !== undefined ? String(patch.term).trim() : existing.term;
  if (!term || term.length > 160) {
    throw new Error('Filter term must be between 1 and 160 characters.');
  }
  const category =
    patch.category && VALID_FILTER_CATEGORIES.has(patch.category as FilterCategory)
      ? (patch.category as FilterCategory)
      : existing.category;
  const matchMode =
    patch.matchMode && VALID_MATCH_MODES.has(patch.matchMode as FilterMatchMode)
      ? (patch.matchMode as FilterMatchMode)
      : existing.matchMode;
  const severity =
    patch.severity && VALID_SEVERITIES.has(patch.severity as ModerationSeverity)
      ? (patch.severity as ModerationSeverity)
      : existing.severity;
  const caseSensitive = patch.caseSensitive ?? existing.caseSensitive;
  const normalizeSubstitutions = patch.normalizeSubstitutions ?? existing.normalizeSubstitutions;
  const normalizeRepeatedChars = patch.normalizeRepeatedChars ?? existing.normalizeRepeatedChars;
  const normalizeSpacing = patch.normalizeSpacing ?? existing.normalizeSpacing;
  const exceptions = patch.exceptions !== undefined ? sanitizeStringList(patch.exceptions, 50, 120) : existing.exceptions;
  const excludedChannelIds = patch.excludedChannelIds !== undefined ? sanitizeSnowflakeList(patch.excludedChannelIds) : existing.excludedChannelIds;
  const excludedRoleIds = patch.excludedRoleIds !== undefined ? sanitizeSnowflakeList(patch.excludedRoleIds) : existing.excludedRoleIds;
  const actions = patch.actions !== undefined ? sanitizeActions(patch.actions, existing.actions) : existing.actions;
  const notes = patch.notes !== undefined ? String(patch.notes).slice(0, 500) : existing.notes;
  const enabled = patch.enabled ?? existing.enabled;
  const normalized = normalizeModerationTerm(term, {
    caseSensitive,
    normalizeSubstitutions,
    normalizeRepeatedChars,
    normalizeSpacing,
  });
  const now = new Date().toISOString();

  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE moderation_filter_rules
       SET category = $3, term = $4, normalized_term = $5, match_mode = $6,
           case_sensitive = $7, normalize_substitutions = $8, normalize_repeated_chars = $9,
           normalize_spacing = $10, exceptions_json = $11, excluded_channels_json = $12,
           excluded_roles_json = $13, actions_json = $14, severity = $15, notes = $16,
           enabled = $17, updated_at = $18
       WHERE id = $1 AND guild_id = $2`,
      [
        ruleId,
        guildId,
        category,
        term,
        normalized,
        matchMode,
        toDbBool(caseSensitive),
        toDbBool(normalizeSubstitutions),
        toDbBool(normalizeRepeatedChars),
        toDbBool(normalizeSpacing),
        JSON.stringify(exceptions),
        JSON.stringify(excludedChannelIds),
        JSON.stringify(excludedRoleIds),
        JSON.stringify(actions),
        severity,
        notes,
        toDbBool(enabled),
        now,
      ],
    );
    await recordConfigAuditLog(tx, {
      guildId,
      actorUserId: actor.userId,
      actorHandle: actor.handle,
      entityType: 'filter_rule',
      entityId: ruleId,
      changeSummary: `Updated filter rule ${ruleId} (${category}, enabled=${enabled})`,
      previousValue: {category: existing.category, matchMode: existing.matchMode, severity: existing.severity, enabled: existing.enabled},
      newValue: {category, matchMode, severity, actions, enabled},
    });
  });

  const updated = await db.queryOne<FilterRuleRow>(
    `SELECT * FROM moderation_filter_rules WHERE id = $1`,
    [ruleId],
  );
  return updated ? mapFilterRuleRow(updated) : null;
}

export async function deleteFilterRule(
  db: MapleDatabase,
  guildId: string,
  ruleId: string,
  actor: ModerationActorContext,
): Promise<boolean> {
  const existing = await db.queryOne<FilterRuleRow>(
    `SELECT * FROM moderation_filter_rules WHERE id = $1 AND guild_id = $2`,
    [ruleId, guildId],
  );
  if (!existing) return false;
  await db.transaction(async (tx) => {
    await tx.execute(
      `DELETE FROM moderation_filter_rules WHERE id = $1 AND guild_id = $2`,
      [ruleId, guildId],
    );
    await recordConfigAuditLog(tx, {
      guildId,
      actorUserId: actor.userId,
      actorHandle: actor.handle,
      entityType: 'filter_rule',
      entityId: ruleId,
      changeSummary: `Deleted filter rule ${ruleId} (${existing.category})`,
      previousValue: {id: existing.id, category: existing.category, severity: existing.severity},
    });
  });
  return true;
}

export async function testFilterRulesAgainstGuild(
  db: MapleDatabase,
  guildId: string,
  params: {
    content: string;
    channelId?: string | null;
    memberRoleIds?: string[];
  },
): Promise<ModerationFilterTestResult> {
  const [config, rules] = await Promise.all([
    getModerationConfig(db, guildId),
    listFilterRules(db, guildId),
  ]);
  return evaluateWordFilter({
    content: params.content,
    rules,
    channelId: params.channelId,
    memberRoleIds: params.memberRoleIds,
    globalExemptChannelIds: config.workflows.exemptChannelIds,
    globalExemptRoleIds: config.workflows.exemptRoleIds,
  });
}

// ---------- Escalation Policies ----------

interface EscalationPolicyRow extends Record<string, unknown> {
  id: string;
  guild_id: string;
  category: string;
  label: string;
  violation_window_hours: number | string;
  warning_expiry_days: number | string;
  reset_after_clean_days: number | string;
  steps_json: string;
  enabled: number | string | boolean;
  updated_at: string;
}

function mapEscalationPolicyRow(row: EscalationPolicyRow): EscalationPolicyDto {
  return {
    id: row.id,
    guildId: row.guild_id,
    category: row.category as EscalationPolicyDto['category'],
    label: row.label,
    violationWindowHours: Number(row.violation_window_hours ?? 48),
    warningExpiryDays: Number(row.warning_expiry_days ?? 30),
    resetAfterCleanDays: Number(row.reset_after_clean_days ?? 30),
    steps: safeJsonParse<EscalationStepPolicy[]>(row.steps_json, []),
    enabled: toBool(row.enabled),
    updatedAtIso: row.updated_at,
  };
}

export async function listEscalationPolicies(
  db: MapleDatabase,
  guildId: string,
): Promise<EscalationPolicyDto[]> {
  await ensureModerationSeeded(db, guildId);
  const rows = await db.queryAll<EscalationPolicyRow>(
    `SELECT * FROM moderation_escalation_policies WHERE guild_id = $1 ORDER BY category ASC`,
    [guildId],
  );
  return rows.map(mapEscalationPolicyRow);
}

export async function getEscalationPolicyByCategory(
  db: MapleDatabase,
  guildId: string,
  category: string,
): Promise<EscalationPolicyDto | null> {
  await ensureModerationSeeded(db, guildId);
  const row = await db.queryOne<EscalationPolicyRow>(
    `SELECT * FROM moderation_escalation_policies WHERE guild_id = $1 AND category = $2`,
    [guildId, category],
  );
  return row ? mapEscalationPolicyRow(row) : null;
}

export async function updateEscalationPolicy(
  db: MapleDatabase,
  guildId: string,
  category: string,
  input: {
    violationWindowHours?: number;
    warningExpiryDays?: number;
    resetAfterCleanDays?: number;
    enabled?: boolean;
    steps?: EscalationStepPolicy[];
  },
  actor: ModerationActorContext,
): Promise<EscalationPolicyDto | null> {
  const existing = await getEscalationPolicyByCategory(db, guildId, category);
  if (!existing) return null;

  const violationWindowHours = Math.max(
    1,
    Math.min(720, Math.round(Number(input.violationWindowHours ?? existing.violationWindowHours))),
  );
  const warningExpiryDays = Math.max(
    1,
    Math.min(365, Math.round(Number(input.warningExpiryDays ?? existing.warningExpiryDays))),
  );
  const resetAfterCleanDays = Math.max(
    1,
    Math.min(365, Math.round(Number(input.resetAfterCleanDays ?? existing.resetAfterCleanDays))),
  );
  const enabled = input.enabled ?? existing.enabled;

  let steps = existing.steps;
  if (Array.isArray(input.steps)) {
    if (input.steps.length === 0 || input.steps.length > 10) {
      throw new Error('Escalation policy must define between 1 and 10 steps.');
    }
    steps = input.steps.map((s, idx) => {
      const violationNumber = Math.max(1, Math.min(20, Math.round(Number(s.violationNumber ?? idx + 1))));
      const actions = sanitizeActions(s.actions, ['record_warning']);
      const randomTimeoutEnabled = Boolean(s.randomTimeoutEnabled);
      const rawMin = s.randomTimeoutMinMinutes !== null && s.randomTimeoutMinMinutes !== undefined ? Math.round(Number(s.randomTimeoutMinMinutes)) : null;
      const rawMax = s.randomTimeoutMaxMinutes !== null && s.randomTimeoutMaxMinutes !== undefined ? Math.round(Number(s.randomTimeoutMaxMinutes)) : null;
      let randomTimeoutMinMinutes: number | null = rawMin;
      let randomTimeoutMaxMinutes: number | null = rawMax;
      if (randomTimeoutEnabled) {
        if (rawMin === null || rawMax === null || rawMin < 1 || rawMax > 40320 || rawMin > rawMax) {
          throw new Error(
            `Step #${violationNumber} random timeout range must satisfy 1 <= min <= max <= 40320 minutes.`,
          );
        }
        randomTimeoutMinMinutes = rawMin;
        randomTimeoutMaxMinutes = rawMax;
      }
      const timeoutMinutes =
        s.timeoutMinutes !== null && s.timeoutMinutes !== undefined
          ? Math.max(1, Math.min(40320, Math.round(Number(s.timeoutMinutes))))
          : null;
      return {
        violationNumber,
        actions,
        timeoutMinutes,
        randomTimeoutEnabled,
        randomTimeoutMinMinutes,
        randomTimeoutMaxMinutes,
        requireStaffReview: Boolean(s.requireStaffReview),
        label: String(s.label || `Violation #${violationNumber}`).slice(0, 200),
      };
    });
    steps.sort((a, b) => a.violationNumber - b.violationNumber);
  }

  const now = new Date().toISOString();
  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE moderation_escalation_policies
       SET violation_window_hours = $3, warning_expiry_days = $4, reset_after_clean_days = $5,
           steps_json = $6, enabled = $7, updated_by_handle = $8, updated_at = $9
       WHERE guild_id = $1 AND category = $2`,
      [
        guildId,
        category,
        violationWindowHours,
        warningExpiryDays,
        resetAfterCleanDays,
        JSON.stringify(steps),
        toDbBool(enabled),
        actor.handle,
        now,
      ],
    );
    await recordConfigAuditLog(tx, {
      guildId,
      actorUserId: actor.userId,
      actorHandle: actor.handle,
      entityType: 'escalation_policy',
      entityId: category,
      changeSummary: `Updated escalation policy for ${category} (${steps.length} steps, enabled=${enabled})`,
      previousValue: existing,
      newValue: {violationWindowHours, warningExpiryDays, resetAfterCleanDays, enabled, steps},
    });
  });

  return getEscalationPolicyByCategory(db, guildId, category);
}

// ---------- Moderation Cases & Notes ----------

interface CaseRow extends Record<string, unknown> {
  id: string;
  case_number: number | string;
  case_code: string;
  guild_id: string;
  member_id: string;
  member_username: string;
  member_display_name: string;
  member_avatar_url: string | null;
  channel_id: string | null;
  channel_name: string | null;
  category: string;
  rule_id: string | null;
  rule_label: string | null;
  source: string;
  action_taken: string;
  actions_performed_json: string;
  timeout_duration_minutes: number | string | null;
  timeout_randomized_min: number | string | null;
  timeout_randomized_max: number | string | null;
  original_message: string | null;
  reason: string;
  detection_details_json: string;
  moderator_user_id: string | null;
  moderator_discord_id: string | null;
  moderator_handle: string;
  status: string;
  related_case_id: string | null;
  discord_message_id: string | null;
  discord_channel_id: string | null;
  linked_punishment_id: string | null;
  expires_at: string | null;
  resolved_at: string | null;
  resolved_by_handle: string | null;
  version: number | string;
  created_at: string;
  updated_at: string;
}

function mapCaseRow(row: CaseRow): ModerationCaseDto {
  return {
    id: row.id,
    caseNumber: Number(row.case_number),
    caseCode: row.case_code,
    guildId: row.guild_id,
    memberId: row.member_id,
    memberUsername: row.member_username,
    memberDisplayName: row.member_display_name,
    memberAvatarUrl: row.member_avatar_url,
    channelId: row.channel_id,
    channelName: row.channel_name,
    category: row.category,
    ruleId: row.rule_id,
    ruleLabel: row.rule_label,
    source: row.source as ModerationCaseSource,
    actionTaken: row.action_taken,
    actionsPerformed: safeJsonParse<string[]>(row.actions_performed_json, []),
    timeoutDurationMinutes: row.timeout_duration_minutes !== null ? Number(row.timeout_duration_minutes) : null,
    timeoutRandomizedMin: row.timeout_randomized_min !== null ? Number(row.timeout_randomized_min) : null,
    timeoutRandomizedMax: row.timeout_randomized_max !== null ? Number(row.timeout_randomized_max) : null,
    originalMessage: row.original_message,
    reason: row.reason,
    detectionDetails: safeJsonParse<Record<string, unknown>>(row.detection_details_json, {}),
    moderatorUserId: row.moderator_user_id,
    moderatorDiscordId: row.moderator_discord_id,
    moderatorHandle: row.moderator_handle,
    status: row.status as ModerationCaseStatus,
    relatedCaseId: row.related_case_id,
    discordMessageId: row.discord_message_id,
    discordChannelId: row.discord_channel_id,
    linkedPunishmentId: row.linked_punishment_id,
    expiresAtIso: row.expires_at,
    resolvedAtIso: row.resolved_at,
    resolvedByHandle: row.resolved_by_handle,
    version: Number(row.version ?? 1),
    createdAtIso: row.created_at,
    updatedAtIso: row.updated_at,
  };
}

export async function createModerationCase(
  db: MapleDatabase,
  input: {
    guildId: string;
    memberId: string;
    memberUsername: string;
    memberDisplayName?: string;
    memberAvatarUrl?: string | null;
    channelId?: string | null;
    channelName?: string | null;
    category: string;
    ruleId?: string | null;
    ruleLabel?: string | null;
    source: ModerationCaseSource;
    actionTaken: string;
    actionsPerformed?: string[];
    timeoutDurationMinutes?: number | null;
    timeoutRandomizedMin?: number | null;
    timeoutRandomizedMax?: number | null;
    originalMessage?: string | null;
    reason: string;
    detectionDetails?: Record<string, unknown>;
    moderatorUserId?: string | null;
    moderatorDiscordId?: string | null;
    moderatorHandle: string;
    status?: ModerationCaseStatus;
    relatedCaseId?: string | null;
    discordMessageId?: string | null;
    discordChannelId?: string | null;
    linkedPunishmentId?: string | null;
    expiresAtIso?: string | null;
    idempotencyKey?: string | null;
  },
): Promise<{caseRecord: ModerationCaseDto; duplicate: boolean}> {
  await ensureModerationSeeded(db, input.guildId);
  const idemKey = input.idempotencyKey?.trim() || null;
  if (idemKey) {
    const existing = await db.queryOne<CaseRow>(
      `SELECT * FROM moderation_cases WHERE idempotency_key = $1`,
      [idemKey],
    );
    if (existing) {
      return {caseRecord: mapCaseRow(existing), duplicate: true};
    }
  }

  const now = new Date().toISOString();
  const id = `mcase_${crypto.randomBytes(8).toString('hex')}`;

  const created = await db.transaction(async (tx) => {
    const seqRow = await tx.queryOne<{next_num: number | string}>(
      `SELECT next_num FROM moderation_case_seq WHERE seq_key = $1`,
      [input.guildId],
    );
    const caseNumber = seqRow ? Number(seqRow.next_num) : 1001;
    await tx.execute(
      `INSERT INTO moderation_case_seq (seq_key, next_num) VALUES ($1, $2)
       ON CONFLICT (seq_key) DO UPDATE SET next_num = $2`,
      [input.guildId, caseNumber + 1],
    );
    const caseCode = `MOD-${caseNumber}`;

    await tx.execute(
      `INSERT INTO moderation_cases (
        id, case_number, case_code, guild_id, member_id, member_username, member_display_name,
        member_avatar_url, channel_id, channel_name, category, rule_id, rule_label, source,
        action_taken, actions_performed_json, timeout_duration_minutes, timeout_randomized_min,
        timeout_randomized_max, original_message, reason, detection_details_json,
        moderator_user_id, moderator_discord_id, moderator_handle, status, related_case_id,
        discord_message_id, discord_channel_id, linked_punishment_id, expires_at, resolved_at,
        resolved_by_handle, idempotency_key, version, created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
        $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27,
        $28, $29, $30, $31, NULL, NULL, $32, 1, $33, $33
      )`,
      [
        id,
        caseNumber,
        caseCode,
        input.guildId,
        input.memberId,
        input.memberUsername.slice(0, 120),
        (input.memberDisplayName || input.memberUsername).slice(0, 120),
        input.memberAvatarUrl ?? null,
        input.channelId ?? null,
        input.channelName ?? null,
        input.category.slice(0, 80),
        input.ruleId ?? null,
        input.ruleLabel ? input.ruleLabel.slice(0, 160) : null,
        input.source,
        input.actionTaken.slice(0, 120),
        JSON.stringify(input.actionsPerformed ?? []),
        input.timeoutDurationMinutes ?? null,
        input.timeoutRandomizedMin ?? null,
        input.timeoutRandomizedMax ?? null,
        input.originalMessage ? input.originalMessage.slice(0, 2000) : null,
        input.reason.slice(0, 1000),
        JSON.stringify(input.detectionDetails ?? {}),
        input.moderatorUserId ?? null,
        input.moderatorDiscordId ?? null,
        input.moderatorHandle.slice(0, 120),
        input.status ?? 'open',
        input.relatedCaseId ?? null,
        input.discordMessageId ?? null,
        input.discordChannelId ?? null,
        input.linkedPunishmentId ?? null,
        input.expiresAtIso ?? null,
        idemKey,
        now,
      ],
    );

    const row = await tx.queryOne<CaseRow>(`SELECT * FROM moderation_cases WHERE id = $1`, [id]);
    return mapCaseRow(row!);
  });

  return {caseRecord: created, duplicate: false};
}

export async function listModerationCases(
  db: MapleDatabase,
  guildId: string,
  filters: {
    search?: string;
    memberId?: string;
    category?: string;
    status?: string;
    action?: string;
    source?: string;
    limit?: number;
    offset?: number;
  } = {},
  options: {redactPii?: boolean} = {},
): Promise<{cases: ModerationCaseDto[]; total: number}> {
  await ensureModerationSeeded(db, guildId);
  const where: string[] = ['guild_id = $1'];
  const params: Array<string | number | null> = [guildId];

  if (filters.memberId?.trim()) {
    params.push(filters.memberId.trim());
    where.push(`member_id = $${params.length}`);
  }
  if (filters.category?.trim() && filters.category !== 'all') {
    params.push(filters.category.trim());
    where.push(`category = $${params.length}`);
  }
  if (filters.status?.trim() && filters.status !== 'all') {
    params.push(filters.status.trim());
    where.push(`status = $${params.length}`);
  }
  if (filters.action?.trim() && filters.action !== 'all') {
    params.push(`%${filters.action.trim().toLowerCase()}%`);
    where.push(`LOWER(action_taken) LIKE $${params.length}`);
  }
  if (filters.source?.trim() && filters.source !== 'all') {
    params.push(filters.source.trim());
    where.push(`source = $${params.length}`);
  }
  if (filters.search?.trim()) {
    const q = `%${filters.search.trim().toLowerCase()}%`;
    params.push(q);
    const idx = params.length;
    where.push(
      `(LOWER(case_code) LIKE $${idx} OR LOWER(member_id) LIKE $${idx} OR LOWER(member_username) LIKE $${idx} OR LOWER(reason) LIKE $${idx})`,
    );
  }

  const whereSql = where.join(' AND ');
  const countRow = await db.queryOne<{cnt: number | string}>(
    `SELECT COUNT(*) AS cnt FROM moderation_cases WHERE ${whereSql}`,
    params,
  );
  const limit = Math.max(1, Math.min(200, Math.round(filters.limit ?? 50)));
  const offset = Math.max(0, Math.round(filters.offset ?? 0));
  const rows = await db.queryAll<CaseRow>(
    `SELECT * FROM moderation_cases WHERE ${whereSql} ORDER BY created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, offset],
  );

  const mapped = rows.map((r) => {
    const dto = mapCaseRow(r);
    if (options.redactPii) {
      dto.memberId = `••••${dto.memberId.slice(-4)}`;
      dto.memberUsername = 'redacted';
      dto.memberDisplayName = 'Protected Member';
      dto.memberAvatarUrl = null;
      dto.originalMessage = dto.originalMessage ? '[Redacted — requires member PII permission]' : null;
    }
    return dto;
  });

  return {cases: mapped, total: Number(countRow?.cnt ?? 0)};
}

export async function getModerationCaseByIdOrCode(
  db: MapleDatabase,
  guildId: string,
  caseIdOrCode: string,
): Promise<ModerationCaseDto | null> {
  const row = await db.queryOne<CaseRow>(
    `SELECT * FROM moderation_cases WHERE guild_id = $1 AND (id = $2 OR LOWER(case_code) = LOWER($2)) LIMIT 1`,
    [guildId, caseIdOrCode.trim()],
  );
  return row ? mapCaseRow(row) : null;
}

export async function getModerationCaseDetail(
  db: MapleDatabase,
  guildId: string,
  caseIdOrCode: string,
  options: {redactPii?: boolean} = {},
): Promise<{
  caseRecord: ModerationCaseDto;
  notes: ModerationCaseNoteDto[];
  relatedCases: ModerationCaseDto[];
} | null> {
  const caseRecord = await getModerationCaseByIdOrCode(db, guildId, caseIdOrCode);
  if (!caseRecord) return null;

  const noteRows = await db.queryAll<{
    id: string;
    case_id: string;
    author_user_id: string | null;
    author_handle: string;
    note_type: string;
    content: string;
    created_at: string;
  }>(
    `SELECT * FROM moderation_case_notes WHERE case_id = $1 ORDER BY created_at ASC`,
    [caseRecord.id],
  );

  const relatedRows = await db.queryAll<CaseRow>(
    `SELECT * FROM moderation_cases
     WHERE guild_id = $1 AND member_id = $2 AND id <> $3
     ORDER BY created_at DESC LIMIT 10`,
    [guildId, caseRecord.memberId, caseRecord.id],
  );

  if (options.redactPii) {
    caseRecord.memberId = `••••${caseRecord.memberId.slice(-4)}`;
    caseRecord.memberUsername = 'redacted';
    caseRecord.memberDisplayName = 'Protected Member';
    caseRecord.memberAvatarUrl = null;
    caseRecord.originalMessage = caseRecord.originalMessage
      ? '[Redacted — requires member PII permission]'
      : null;
  }

  return {
    caseRecord,
    notes: noteRows.map((n) => ({
      id: n.id,
      caseId: n.case_id,
      authorUserId: n.author_user_id,
      authorHandle: n.author_handle,
      noteType: n.note_type as ModerationCaseNoteDto['noteType'],
      content: n.content,
      createdAtIso: n.created_at,
    })),
    relatedCases: relatedRows.map(mapCaseRow),
  };
}

export async function addModerationCaseNote(
  db: MapleDatabase,
  params: {
    caseId: string;
    authorUserId: string | null;
    authorHandle: string;
    noteType?: ModerationCaseNoteDto['noteType'];
    content: string;
  },
): Promise<ModerationCaseNoteDto> {
  const clean = params.content.trim();
  if (!clean || clean.length > 2000) {
    throw new Error('Note content must be between 1 and 2000 characters.');
  }
  const id = `mnote_${crypto.randomBytes(6).toString('hex')}`;
  const now = new Date().toISOString();
  await db.execute(
    `INSERT INTO moderation_case_notes (id, case_id, author_user_id, author_handle, note_type, content, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      id,
      params.caseId,
      params.authorUserId,
      params.authorHandle.slice(0, 120),
      params.noteType ?? 'note',
      clean,
      now,
    ],
  );
  return {
    id,
    caseId: params.caseId,
    authorUserId: params.authorUserId,
    authorHandle: params.authorHandle,
    noteType: params.noteType ?? 'note',
    content: clean,
    createdAtIso: now,
  };
}

export async function updateModerationCaseOptimistic(
  db: MapleDatabase,
  params: {
    caseId: string;
    expectedVersion: number;
    status: ModerationCaseStatus;
    actionTaken?: string;
    actionsPerformed?: string[];
    timeoutDurationMinutes?: number | null;
    moderatorUserId?: string | null;
    moderatorDiscordId?: string | null;
    moderatorHandle?: string;
    resolvedAtIso?: string | null;
    resolvedByHandle?: string | null;
    discordMessageId?: string | null;
    discordChannelId?: string | null;
  },
): Promise<ModerationCaseDto | null> {
  const now = new Date().toISOString();
  const sets: string[] = ['version = version + 1', 'status = $3', 'updated_at = $4'];
  const values: Array<string | number | null> = [
    params.caseId,
    params.expectedVersion,
    params.status,
    now,
  ];
  const push = (col: string, val: string | number | null) => {
    values.push(val);
    sets.push(`${col} = $${values.length}`);
  };
  if (params.actionTaken !== undefined) push('action_taken', params.actionTaken.slice(0, 120));
  if (params.actionsPerformed !== undefined) push('actions_performed_json', JSON.stringify(params.actionsPerformed));
  if (params.timeoutDurationMinutes !== undefined) push('timeout_duration_minutes', params.timeoutDurationMinutes);
  if (params.moderatorUserId !== undefined) push('moderator_user_id', params.moderatorUserId);
  if (params.moderatorDiscordId !== undefined) push('moderator_discord_id', params.moderatorDiscordId);
  if (params.moderatorHandle !== undefined) push('moderator_handle', params.moderatorHandle.slice(0, 120));
  if (params.resolvedAtIso !== undefined) push('resolved_at', params.resolvedAtIso);
  if (params.resolvedByHandle !== undefined) push('resolved_by_handle', params.resolvedByHandle);
  if (params.discordMessageId !== undefined) push('discord_message_id', params.discordMessageId);
  if (params.discordChannelId !== undefined) push('discord_channel_id', params.discordChannelId);

  const result = await db.execute(
    `UPDATE moderation_cases SET ${sets.join(', ')} WHERE id = $1 AND version = $2`,
    values,
  );
  if (result.rowCount === 0) return null;
  const row = await db.queryOne<CaseRow>(`SELECT * FROM moderation_cases WHERE id = $1`, [params.caseId]);
  return row ? mapCaseRow(row) : null;
}

export async function attachIncidentMessageRef(
  db: MapleDatabase,
  caseId: string,
  discordChannelId: string,
  discordMessageId: string,
): Promise<void> {
  await db.execute(
    `UPDATE moderation_cases SET discord_channel_id = $2, discord_message_id = $3, updated_at = $4 WHERE id = $1`,
    [caseId, discordChannelId, discordMessageId, new Date().toISOString()],
  );
}

export async function countPriorViolationsForMember(
  db: MapleDatabase,
  guildId: string,
  memberId: string,
  category: string,
  windowHours: number,
  resetAfterCleanDays: number,
): Promise<number> {
  const nowMs = Date.now();
  const windowCutoffIso = new Date(nowMs - Math.max(1, windowHours) * 3600 * 1000).toISOString();
  const cleanCutoffIso = new Date(nowMs - Math.max(1, resetAfterCleanDays) * 86400 * 1000).toISOString();

  // Check if member had zero active violations during the clean reset period
  const recentAny = await db.queryOne<{cnt: number | string}>(
    `SELECT COUNT(*) AS cnt FROM moderation_cases
     WHERE guild_id = $1 AND member_id = $2
       AND status NOT IN ('dismissed', 'reversed')
       AND created_at >= $3`,
    [guildId, memberId, cleanCutoffIso],
  );
  if (Number(recentAny?.cnt ?? 0) === 0) {
    return 0;
  }

  const row = await db.queryOne<{cnt: number | string}>(
    `SELECT COUNT(*) AS cnt FROM moderation_cases
     WHERE guild_id = $1 AND member_id = $2 AND category = $3
       AND status NOT IN ('dismissed', 'reversed')
       AND created_at >= $4
       AND (expires_at IS NULL OR expires_at > $5)`,
    [guildId, memberId, category, windowCutoffIso, new Date(nowMs).toISOString()],
  );
  return Number(row?.cnt ?? 0);
}

export async function recordIncidentActionAttempt(
  db: MapleDatabase,
  params: {
    caseId: string;
    idempotencyKey: string;
    actionKey: string;
    actorUserId: string | null;
    actorDiscordId: string | null;
    actorHandle: string;
    status: 'completed' | 'failed';
    discordResult?: Record<string, unknown>;
    errorMessage?: string | null;
  },
): Promise<{recorded: boolean}> {
  const id = `mact_${crypto.randomBytes(6).toString('hex')}`;
  try {
    await db.execute(
      `INSERT INTO moderation_incident_actions (
        id, case_id, idempotency_key, action_key, actor_user_id, actor_discord_id,
        actor_handle, status, discord_result_json, error_message, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        id,
        params.caseId,
        params.idempotencyKey,
        params.actionKey,
        params.actorUserId,
        params.actorDiscordId,
        params.actorHandle,
        params.status,
        JSON.stringify(params.discordResult ?? {}),
        params.errorMessage ?? null,
        new Date().toISOString(),
      ],
    );
    return {recorded: true};
  } catch {
    return {recorded: false};
  }
}

export async function getIncidentActionByIdempotencyKey(
  db: MapleDatabase,
  idempotencyKey: string,
): Promise<{id: string; caseId: string; actionKey: string; status: string; actorHandle: string; createdAtIso: string} | null> {
  const row = await db.queryOne<{
    id: string;
    case_id: string;
    action_key: string;
    status: string;
    actor_handle: string;
    created_at: string;
  }>(
    `SELECT id, case_id, action_key, status, actor_handle, created_at
     FROM moderation_incident_actions WHERE idempotency_key = $1`,
    [idempotencyKey],
  );
  if (!row) return null;
  return {
    id: row.id,
    caseId: row.case_id,
    actionKey: row.action_key,
    status: row.status,
    actorHandle: row.actor_handle,
    createdAtIso: row.created_at,
  };
}

// ---------- Persistent Event State (Spam & Anti-Raid) ----------

export async function recordModerationEventState(
  db: MapleDatabase,
  params: {
    guildId: string;
    eventKind: 'message' | 'join' | 'raid_alert';
    subjectId: string;
    channelId?: string | null;
    contentHash?: string | null;
    metadata?: Record<string, unknown>;
    eventTsMs?: number;
  },
): Promise<void> {
  const ts = params.eventTsMs ?? Date.now();
  await db.execute(
    `INSERT INTO moderation_event_state (
      id, guild_id, event_kind, subject_id, channel_id, content_hash, metadata_json, event_ts_ms, created_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      `mevt_${crypto.randomBytes(6).toString('hex')}`,
      params.guildId,
      params.eventKind,
      params.subjectId,
      params.channelId ?? null,
      params.contentHash ?? null,
      JSON.stringify(params.metadata ?? {}),
      ts,
      new Date(ts).toISOString(),
    ],
  );
}

export async function getRecentModerationEvents(
  db: MapleDatabase,
  params: {
    guildId: string;
    eventKind: 'message' | 'join' | 'raid_alert';
    subjectId?: string;
    sinceMs: number;
    limit?: number;
  },
): Promise<Array<{subjectId: string; channelId: string; contentHash: string; timestampMs: number}>> {
  const limit = Math.max(1, Math.min(500, params.limit ?? 200));
  const rows = params.subjectId
    ? await db.queryAll<{
        subject_id: string;
        channel_id: string | null;
        content_hash: string | null;
        event_ts_ms: number | string;
      }>(
        `SELECT subject_id, channel_id, content_hash, event_ts_ms FROM moderation_event_state
         WHERE guild_id = $1 AND event_kind = $2 AND subject_id = $3 AND event_ts_ms >= $4
         ORDER BY event_ts_ms DESC LIMIT $5`,
        [params.guildId, params.eventKind, params.subjectId, params.sinceMs, limit],
      )
    : await db.queryAll<{
        subject_id: string;
        channel_id: string | null;
        content_hash: string | null;
        event_ts_ms: number | string;
      }>(
        `SELECT subject_id, channel_id, content_hash, event_ts_ms FROM moderation_event_state
         WHERE guild_id = $1 AND event_kind = $2 AND event_ts_ms >= $3
         ORDER BY event_ts_ms DESC LIMIT $4`,
        [params.guildId, params.eventKind, params.sinceMs, limit],
      );

  return rows.map((r) => ({
    subjectId: r.subject_id,
    channelId: r.channel_id ?? '',
    contentHash: r.content_hash ?? '',
    timestampMs: Number(r.event_ts_ms),
  }));
}

export async function pruneOldEventState(db: MapleDatabase, olderThanMs: number): Promise<void> {
  await db.execute(`DELETE FROM moderation_event_state WHERE event_ts_ms < $1`, [olderThanMs]);
}

// ---------- Auto-Role Logs ----------

export interface AutoRoleLogDto {
  id: string;
  guildId: string;
  memberId: string;
  memberUsername: string | null;
  roleId: string;
  status: string;
  httpStatus: number | null;
  errorMessage: string | null;
  triggerType: string;
  delaySeconds: number;
  createdAtIso: string;
}

export async function recordAutoRoleLog(
  db: MapleDatabase,
  input: {
    guildId: string;
    memberId: string;
    memberUsername?: string | null;
    roleId: string;
    status: 'assigned' | 'failed' | 'skipped' | 'delayed';
    httpStatus?: number | null;
    errorMessage?: string | null;
    triggerType?: 'join' | 'verification' | 'manual';
    delaySeconds?: number;
  },
): Promise<AutoRoleLogDto> {
  const id = `marl_${crypto.randomBytes(6).toString('hex')}`;
  const now = new Date().toISOString();
  await db.execute(
    `INSERT INTO moderation_autorole_logs (
      id, guild_id, member_id, member_username, role_id, status, http_status,
      error_message, trigger_type, delay_seconds, created_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      id,
      input.guildId,
      input.memberId,
      input.memberUsername ?? null,
      input.roleId,
      input.status,
      input.httpStatus ?? null,
      input.errorMessage ? input.errorMessage.slice(0, 500) : null,
      input.triggerType ?? 'join',
      Math.max(0, Math.round(input.delaySeconds ?? 0)),
      now,
    ],
  );
  return {
    id,
    guildId: input.guildId,
    memberId: input.memberId,
    memberUsername: input.memberUsername ?? null,
    roleId: input.roleId,
    status: input.status,
    httpStatus: input.httpStatus ?? null,
    errorMessage: input.errorMessage ?? null,
    triggerType: input.triggerType ?? 'join',
    delaySeconds: Math.max(0, Math.round(input.delaySeconds ?? 0)),
    createdAtIso: now,
  };
}

export async function listAutoRoleLogs(
  db: MapleDatabase,
  guildId: string,
  limit = 50,
): Promise<AutoRoleLogDto[]> {
  const rows = await db.queryAll<{
    id: string;
    guild_id: string;
    member_id: string;
    member_username: string | null;
    role_id: string;
    status: string;
    http_status: number | string | null;
    error_message: string | null;
    trigger_type: string;
    delay_seconds: number | string;
    created_at: string;
  }>(
    `SELECT * FROM moderation_autorole_logs WHERE guild_id = $1 ORDER BY created_at DESC LIMIT $2`,
    [guildId, Math.max(1, Math.min(200, limit))],
  );
  return rows.map((r) => ({
    id: r.id,
    guildId: r.guild_id,
    memberId: r.member_id,
    memberUsername: r.member_username,
    roleId: r.role_id,
    status: r.status,
    httpStatus: r.http_status !== null ? Number(r.http_status) : null,
    errorMessage: r.error_message,
    triggerType: r.trigger_type,
    delaySeconds: Number(r.delay_seconds ?? 0),
    createdAtIso: r.created_at,
  }));
}

// ---------- Audit Logs ----------

export interface ConfigAuditLogDto {
  id: string;
  guildId: string;
  actorUserId: string | null;
  actorHandle: string;
  entityType: string;
  entityId: string | null;
  changeSummary: string;
  previousValue: unknown;
  newValue: unknown;
  createdAtIso: string;
}

export async function listConfigAuditLogs(
  db: MapleDatabase,
  guildId: string,
  limit = 100,
): Promise<ConfigAuditLogDto[]> {
  const rows = await db.queryAll<{
    id: string;
    guild_id: string;
    actor_user_id: string | null;
    actor_handle: string;
    entity_type: string;
    entity_id: string | null;
    change_summary: string;
    previous_value_json: string | null;
    new_value_json: string | null;
    created_at: string;
  }>(
    `SELECT * FROM moderation_config_audit_logs WHERE guild_id = $1 ORDER BY created_at DESC LIMIT $2`,
    [guildId, Math.max(1, Math.min(250, limit))],
  );
  return rows.map((r) => ({
    id: r.id,
    guildId: r.guild_id,
    actorUserId: r.actor_user_id,
    actorHandle: r.actor_handle,
    entityType: r.entity_type,
    entityId: r.entity_id,
    changeSummary: r.change_summary,
    previousValue: r.previous_value_json ? safeJsonParse(r.previous_value_json, r.previous_value_json) : null,
    newValue: r.new_value_json ? safeJsonParse(r.new_value_json, r.new_value_json) : null,
    createdAtIso: r.created_at,
  }));
}

// ---------- Suggestions, Reports, Appeals, Announcements, Restrictions ----------

export interface SuggestionDto {
  id: string;
  guildId: string;
  authorDiscordId: string;
  authorUsername: string;
  title: string;
  content: string;
  status: string;
  staffResponse: string | null;
  reviewedByHandle: string | null;
  upvotes: number;
  downvotes: number;
  createdAtIso: string;
  updatedAtIso: string;
}

export async function listSuggestions(db: MapleDatabase, guildId: string): Promise<SuggestionDto[]> {
  const rows = await db.queryAll<Record<string, unknown>>(
    `SELECT * FROM moderation_suggestions WHERE guild_id = $1 ORDER BY created_at DESC LIMIT 100`,
    [guildId],
  );
  return rows.map((r) => ({
    id: String(r.id),
    guildId: String(r.guild_id),
    authorDiscordId: String(r.author_discord_id),
    authorUsername: String(r.author_username),
    title: String(r.title),
    content: String(r.content),
    status: String(r.status),
    staffResponse: r.staff_response ? String(r.staff_response) : null,
    reviewedByHandle: r.reviewed_by_handle ? String(r.reviewed_by_handle) : null,
    upvotes: Number(r.upvotes ?? 0),
    downvotes: Number(r.downvotes ?? 0),
    createdAtIso: String(r.created_at),
    updatedAtIso: String(r.updated_at),
  }));
}

export async function createSuggestion(
  db: MapleDatabase,
  input: {
    guildId: string;
    authorDiscordId: string;
    authorUsername: string;
    title: string;
    content: string;
  },
): Promise<SuggestionDto> {
  const id = `msug_${crypto.randomBytes(6).toString('hex')}`;
  const now = new Date().toISOString();
  await db.execute(
    `INSERT INTO moderation_suggestions (
      id, guild_id, author_discord_id, author_username, title, content, status, upvotes, downvotes, created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, 'pending', 0, 0, $7, $7)`,
    [id, input.guildId, input.authorDiscordId, input.authorUsername.slice(0, 120), input.title.slice(0, 160), input.content.slice(0, 2000), now],
  );
  return {
    id,
    guildId: input.guildId,
    authorDiscordId: input.authorDiscordId,
    authorUsername: input.authorUsername,
    title: input.title,
    content: input.content,
    status: 'pending',
    staffResponse: null,
    reviewedByHandle: null,
    upvotes: 0,
    downvotes: 0,
    createdAtIso: now,
    updatedAtIso: now,
  };
}

export async function updateSuggestionStatus(
  db: MapleDatabase,
  guildId: string,
  id: string,
  patch: {status: string; staffResponse?: string | null},
  actor: ModerationActorContext,
): Promise<SuggestionDto | null> {
  const allowed = new Set(['pending', 'under_review', 'approved', 'implemented', 'declined']);
  const nextStatus = allowed.has(patch.status) ? patch.status : 'under_review';
  const now = new Date().toISOString();
  const result = await db.execute(
    `UPDATE moderation_suggestions SET status = $3, staff_response = $4, reviewed_by_handle = $5, updated_at = $6
     WHERE id = $1 AND guild_id = $2`,
    [id, guildId, nextStatus, patch.staffResponse ? patch.staffResponse.slice(0, 1000) : null, actor.handle, now],
  );
  if (result.rowCount === 0) return null;
  const rows = await db.queryAll<Record<string, unknown>>(`SELECT * FROM moderation_suggestions WHERE id = $1`, [id]);
  if (!rows[0]) return null;
  const r = rows[0];
  return {
    id: String(r.id),
    guildId: String(r.guild_id),
    authorDiscordId: String(r.author_discord_id),
    authorUsername: String(r.author_username),
    title: String(r.title),
    content: String(r.content),
    status: String(r.status),
    staffResponse: r.staff_response ? String(r.staff_response) : null,
    reviewedByHandle: r.reviewed_by_handle ? String(r.reviewed_by_handle) : null,
    upvotes: Number(r.upvotes ?? 0),
    downvotes: Number(r.downvotes ?? 0),
    createdAtIso: String(r.created_at),
    updatedAtIso: String(r.updated_at),
  };
}

export interface MemberReportDto {
  id: string;
  guildId: string;
  source: ReportSourceType;
  reporterDiscordId: string;
  reporterUsername: string;
  targetDiscordId: string;
  targetUsername: string;
  channelId: string | null;
  channelName: string | null;
  messageId: string | null;
  messageContent: string | null;
  messageTimestampIso: string | null;
  linkedUserId: string | null;
  linkedMinecraftUuid: string | null;
  linkedMinecraftUsername: string | null;
  reason: string;
  evidenceText: string | null;
  hasEvidenceImage: boolean;
  evidenceImageUrl: string | null;
  evidenceImageName: string | null;
  evidenceImageMime: string | null;
  status: string;
  resolutionType: ReportResolutionType | null;
  linkedCaseId: string | null;
  linkedPunishmentId: string | null;
  linkedPunishmentCode: string | null;
  reviewedByHandle: string | null;
  reviewedAtIso: string | null;
  resolutionNote: string | null;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ResolvedDiscordIdentityForReport {
  status: ReportIdentityLinkStatus;
  warning: string | null;
  userId: string | null;
  handle: string | null;
  email: string | null;
  accountStatus: string | null;
  discordId: string | null;
  discordUsername: string | null;
  minecraftUuid: string | null;
  minecraftUsername: string | null;
  existingLinkGroupId: string | null;
  priorPunishmentsCount: number;
}

const VALID_REPORT_SOURCES = new Set<ReportSourceType>([
  'discord_report',
  'auto_detection',
  'member_report',
]);

function normalizeReportSource(raw: unknown): ReportSourceType {
  if (typeof raw === 'string' && VALID_REPORT_SOURCES.has(raw as ReportSourceType)) {
    return raw as ReportSourceType;
  }
  return 'discord_report';
}

function mapMemberReportRow(r: Record<string, unknown>): MemberReportDto {
  const id = String(r.id);
  const hasStoredImage = Boolean(r.has_stored_image === 1 || r.has_stored_image === true || r.evidence_image_base64);
  const externalUrl = r.evidence_image_url && isSafeHttpUrl(String(r.evidence_image_url))
    ? String(r.evidence_image_url)
    : null;
  const rawLinkedPunId = r.linked_punishment_id ? String(r.linked_punishment_id) : null;
  const publicLinkedPunId = rawLinkedPunId && !rawLinkedPunId.startsWith('PENDING:') ? rawLinkedPunId : null;
  return {
    id,
    guildId: String(r.guild_id),
    source: normalizeReportSource(r.source),
    reporterDiscordId: String(r.reporter_discord_id),
    reporterUsername: String(r.reporter_username),
    targetDiscordId: String(r.target_discord_id),
    targetUsername: String(r.target_username),
    channelId: r.channel_id ? String(r.channel_id) : null,
    channelName: r.channel_name ? String(r.channel_name) : null,
    messageId: r.message_id ? String(r.message_id) : null,
    messageContent: r.message_content ? String(r.message_content) : null,
    messageTimestampIso: r.message_timestamp_iso ? String(r.message_timestamp_iso) : null,
    linkedUserId: r.linked_user_id ? String(r.linked_user_id) : null,
    linkedMinecraftUuid: r.linked_minecraft_uuid ? String(r.linked_minecraft_uuid) : null,
    linkedMinecraftUsername: r.linked_minecraft_username ? String(r.linked_minecraft_username) : null,
    reason: String(r.reason),
    evidenceText: r.evidence_text ? String(r.evidence_text) : null,
    hasEvidenceImage: hasStoredImage || Boolean(externalUrl),
    evidenceImageUrl: hasStoredImage
      ? `/api/v1/staff/moderation/reports/${encodeURIComponent(id)}/evidence/image`
      : externalUrl,
    evidenceImageName: r.evidence_image_name ? String(r.evidence_image_name) : null,
    evidenceImageMime: r.evidence_image_mime ? String(r.evidence_image_mime) : null,
    status: String(r.status),
    resolutionType: r.resolution_type ? (String(r.resolution_type) as ReportResolutionType) : null,
    linkedCaseId: r.linked_case_id ? String(r.linked_case_id) : null,
    linkedPunishmentId: publicLinkedPunId,
    linkedPunishmentCode: r.linked_punishment_code ? String(r.linked_punishment_code) : null,
    reviewedByHandle: r.reviewed_by_handle ? String(r.reviewed_by_handle) : null,
    reviewedAtIso: r.reviewed_at ? String(r.reviewed_at) : null,
    resolutionNote: r.resolution_note ? String(r.resolution_note) : null,
    createdAtIso: String(r.created_at),
    updatedAtIso: String(r.updated_at),
  };
}

const REPORT_LIST_SELECT_SQL = `
  id, guild_id, source, reporter_discord_id, reporter_username,
  target_discord_id, target_username, channel_id, channel_name,
  message_id, message_content, message_timestamp_iso,
  linked_user_id, linked_minecraft_uuid, linked_minecraft_username,
  reason, evidence_text,
  evidence_image_name, evidence_image_mime, evidence_image_url,
  CASE WHEN evidence_image_base64 IS NOT NULL AND evidence_image_base64 <> '' THEN 1 ELSE 0 END AS has_stored_image,
  status, resolution_type, linked_case_id, linked_punishment_id, linked_punishment_code,
  reviewed_by_user_id, reviewed_by_handle, reviewed_at, resolution_note,
  created_at, updated_at
`;

export async function resolveDiscordIdentityForReport(
  db: MapleDatabase,
  discordUserId: string,
): Promise<ResolvedDiscordIdentityForReport> {
  const cleanId = discordUserId.trim();
  if (!cleanId) {
    return {
      status: 'unlinked',
      warning: 'No Discord user ID was recorded on this report. Verify the target manually before punishing.',
      userId: null,
      handle: null,
      email: null,
      accountStatus: null,
      discordId: null,
      discordUsername: null,
      minecraftUuid: null,
      minecraftUsername: null,
      existingLinkGroupId: null,
      priorPunishmentsCount: 0,
    };
  }

  const discordRows = await db.queryAll<{
    user_id: string;
    discord_user_id: string;
    username: string;
  }>(
    `SELECT user_id, discord_user_id, username
     FROM linked_discord_identities
     WHERE discord_user_id = $1`,
    [cleanId],
  );

  if (discordRows.length === 0) {
    const prior = await db.queryOne<{cnt: number | string; link_group_id: string | null}>(
      `SELECT COUNT(*) AS cnt, MAX(link_group_id) AS link_group_id
       FROM maple_punishments
       WHERE target_discord_id = $1`,
      [cleanId],
    );
    return {
      status: 'unlinked',
      warning: 'This Discord account is not linked to a Maple or Minecraft account. Review carefully and verify before issuing a punishment.',
      userId: null,
      handle: null,
      email: null,
      accountStatus: null,
      discordId: cleanId,
      discordUsername: null,
      minecraftUuid: null,
      minecraftUsername: null,
      existingLinkGroupId: prior?.link_group_id ?? null,
      priorPunishmentsCount: Number(prior?.cnt ?? 0),
    };
  }

  if (discordRows.length > 1) {
    return {
      status: 'ambiguous',
      warning: 'Multiple Maple accounts match this Discord user ID. Do not guess — manually select and verify the intended player.',
      userId: null,
      handle: null,
      email: null,
      accountStatus: null,
      discordId: cleanId,
      discordUsername: discordRows[0]?.username ?? null,
      minecraftUuid: null,
      minecraftUsername: null,
      existingLinkGroupId: null,
      priorPunishmentsCount: 0,
    };
  }

  const dRow = discordRows[0];
  const [userRow, mcRows] = await Promise.all([
    db.queryOne<{
      id: string;
      handle: string;
      primary_email: string | null;
      account_status: string | null;
    }>(
      `SELECT id, handle, primary_email, account_status FROM maple_users WHERE id = $1`,
      [dRow.user_id],
    ),
    db.queryAll<{minecraft_uuid: string; current_username: string}>(
      `SELECT minecraft_uuid, current_username
       FROM linked_minecraft_identities
       WHERE user_id = $1`,
      [dRow.user_id],
    ),
  ]);

  if (!userRow) {
    return {
      status: 'unlinked',
      warning: 'Linked Maple account could not be found. Verify the target manually before issuing a punishment.',
      userId: null,
      handle: null,
      email: null,
      accountStatus: null,
      discordId: dRow.discord_user_id,
      discordUsername: dRow.username,
      minecraftUuid: null,
      minecraftUsername: null,
      existingLinkGroupId: null,
      priorPunishmentsCount: 0,
    };
  }

  if (mcRows.length > 1) {
    return {
      status: 'ambiguous',
      warning: 'Multiple Minecraft accounts are linked to this Maple account. Verify the exact Minecraft profile before issuing a punishment.',
      userId: userRow.id,
      handle: userRow.handle,
      email: userRow.primary_email ?? null,
      accountStatus: userRow.account_status ?? null,
      discordId: dRow.discord_user_id,
      discordUsername: dRow.username,
      minecraftUuid: null,
      minecraftUsername: null,
      existingLinkGroupId: null,
      priorPunishmentsCount: 0,
    };
  }

  const mcRow = mcRows[0] ?? null;
  const prior = await db.queryOne<{cnt: number | string; link_group_id: string | null}>(
    `SELECT COUNT(*) AS cnt, MAX(link_group_id) AS link_group_id
     FROM maple_punishments
     WHERE target_user_id = $1 OR target_discord_id = $2`,
    [userRow.id, dRow.discord_user_id],
  );

  if (!mcRow) {
    return {
      status: 'unlinked',
      warning: 'This Discord user is linked to a Maple account, but no Minecraft account is linked yet.',
      userId: userRow.id,
      handle: userRow.handle,
      email: userRow.primary_email ?? null,
      accountStatus: userRow.account_status ?? null,
      discordId: dRow.discord_user_id,
      discordUsername: dRow.username,
      minecraftUuid: null,
      minecraftUsername: null,
      existingLinkGroupId: prior?.link_group_id ?? null,
      priorPunishmentsCount: Number(prior?.cnt ?? 0),
    };
  }

  return {
    status: 'linked',
    warning: null,
    userId: userRow.id,
    handle: userRow.handle,
    email: userRow.primary_email ?? null,
    accountStatus: userRow.account_status ?? null,
    discordId: dRow.discord_user_id,
    discordUsername: dRow.username,
    minecraftUuid: mcRow.minecraft_uuid,
    minecraftUsername: mcRow.current_username,
    existingLinkGroupId: prior?.link_group_id ?? null,
    priorPunishmentsCount: Number(prior?.cnt ?? 0),
  };
}

export async function listMemberReports(db: MapleDatabase, guildId: string): Promise<MemberReportDto[]> {
  const rows = await db.queryAll<Record<string, unknown>>(
    `SELECT ${REPORT_LIST_SELECT_SQL}
     FROM moderation_member_reports
     WHERE guild_id = $1
     ORDER BY created_at DESC
     LIMIT 100`,
    [guildId],
  );
  return rows.map(mapMemberReportRow);
}

export async function getMemberReportById(
  db: MapleDatabase,
  guildId: string,
  id: string,
): Promise<MemberReportDto | null> {
  const row = await db.queryOne<Record<string, unknown>>(
    `SELECT ${REPORT_LIST_SELECT_SQL}
     FROM moderation_member_reports
     WHERE id = $1 AND guild_id = $2
     LIMIT 1`,
    [id, guildId],
  );
  return row ? mapMemberReportRow(row) : null;
}

export async function getMemberReportEvidenceRecord(
  db: MapleDatabase,
  guildId: string,
  id: string,
): Promise<{
  report: MemberReportDto;
  imageBase64: string | null;
  imageMime: string | null;
  imageName: string | null;
  imageUrl: string | null;
} | null> {
  const row = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM moderation_member_reports WHERE id = $1 AND guild_id = $2 LIMIT 1`,
    [id, guildId],
  );
  if (!row) return null;
  return {
    report: mapMemberReportRow(row),
    imageBase64: row.evidence_image_base64 ? String(row.evidence_image_base64) : null,
    imageMime: row.evidence_image_mime ? String(row.evidence_image_mime) : null,
    imageName: row.evidence_image_name ? String(row.evidence_image_name) : null,
    imageUrl: row.evidence_image_url && isSafeHttpUrl(String(row.evidence_image_url))
      ? String(row.evidence_image_url)
      : null,
  };
}

export async function createMemberReport(
  db: MapleDatabase,
  input: {
    guildId: string;
    source?: ReportSourceType | string | null;
    reporterDiscordId: string;
    reporterUsername: string;
    targetDiscordId: string;
    targetUsername: string;
    channelId?: string | null;
    channelName?: string | null;
    messageId?: string | null;
    messageContent?: string | null;
    messageTimestampIso?: string | null;
    reason: string;
    evidenceText?: string | null;
    evidenceImageBase64?: string | null;
    evidenceImageMime?: string | null;
    evidenceImageName?: string | null;
    evidenceImageUrl?: string | null;
  },
): Promise<MemberReportDto> {
  const imageCheck = validateReportImageEvidence({
    base64: input.evidenceImageBase64,
    mimeType: input.evidenceImageMime,
    fileName: input.evidenceImageName,
    imageUrl: input.evidenceImageUrl,
  });
  if (!imageCheck.ok) {
    throw new Error(imageCheck.error);
  }

  const identity = await resolveDiscordIdentityForReport(db, input.targetDiscordId);
  const id = `mrep_${crypto.randomBytes(6).toString('hex')}`;
  const now = new Date().toISOString();
  const source = normalizeReportSource(input.source);
  const cleanMsgTs =
    input.messageTimestampIso && Number.isFinite(Date.parse(input.messageTimestampIso))
      ? new Date(Date.parse(input.messageTimestampIso)).toISOString()
      : null;

  await db.execute(
    `INSERT INTO moderation_member_reports (
      id, guild_id, source, reporter_discord_id, reporter_username, target_discord_id, target_username,
      channel_id, channel_name, message_id, message_content, message_timestamp_iso,
      linked_user_id, linked_minecraft_uuid, linked_minecraft_username,
      reason, evidence_text,
      evidence_image_name, evidence_image_mime, evidence_image_base64, evidence_image_url,
      status, created_at, updated_at
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7,
      $8, $9, $10, $11, $12,
      $13, $14, $15,
      $16, $17,
      $18, $19, $20, $21,
      'open', $22, $22
    )`,
    [
      id,
      input.guildId,
      source,
      input.reporterDiscordId.trim().slice(0, 80),
      input.reporterUsername.trim().slice(0, 120) || 'unknown',
      input.targetDiscordId.trim().slice(0, 80),
      input.targetUsername.trim().slice(0, 120) || 'unknown',
      input.channelId ? input.channelId.trim().slice(0, 80) : null,
      input.channelName ? input.channelName.trim().slice(0, 120) : null,
      input.messageId ? input.messageId.trim().slice(0, 80) : null,
      input.messageContent ? input.messageContent.slice(0, 4000) : null,
      cleanMsgTs,
      identity.status === 'linked' ? identity.userId : null,
      identity.status === 'linked' ? identity.minecraftUuid : null,
      identity.status === 'linked' ? identity.minecraftUsername : null,
      input.reason.trim().slice(0, 1000) || 'Suspicious activity reported from Discord',
      input.evidenceText ? input.evidenceText.slice(0, 4000) : null,
      imageCheck.value.imageName,
      imageCheck.value.imageMime,
      imageCheck.value.imageBase64,
      imageCheck.value.imageUrl,
      now,
    ],
  );

  const created = await getMemberReportById(db, input.guildId, id);
  if (created) return created;
  throw new Error('Failed to load created Discord report.');
}

export async function updateMemberReport(
  db: MapleDatabase,
  guildId: string,
  id: string,
  patch: {status: string; resolutionNote?: string | null; linkedCaseId?: string | null},
  actor: ModerationActorContext,
): Promise<MemberReportDto | null> {
  const existing = await getMemberReportById(db, guildId, id);
  if (!existing) return null;
  if (existing.linkedPunishmentId) {
    return existing;
  }
  const allowed = new Set(['open', 'reviewing', 'actioned', 'dismissed']);
  const nextStatus = allowed.has(patch.status) ? patch.status : 'reviewing';
  const resolutionType: ReportResolutionType | null = patch.linkedCaseId
    ? 'converted_to_case'
    : nextStatus === 'dismissed'
      ? 'dismissed'
      : existing.resolutionType;
  const now = new Date().toISOString();
  const result = await db.execute(
    `UPDATE moderation_member_reports
     SET status = $3, resolution_type = $4, resolution_note = $5,
         linked_case_id = COALESCE($6, linked_case_id),
         reviewed_by_user_id = $7, reviewed_by_handle = $8, reviewed_at = $9, updated_at = $9
     WHERE id = $1 AND guild_id = $2 AND linked_punishment_id IS NULL`,
    [
      id,
      guildId,
      nextStatus,
      resolutionType,
      patch.resolutionNote ?? null,
      patch.linkedCaseId ?? null,
      actor.userId,
      actor.handle,
      now,
    ],
  );
  if (result.rowCount === 0) return null;
  return getMemberReportById(db, guildId, id);
}

export async function markMemberReportNotViolation(
  db: MapleDatabase,
  guildId: string,
  id: string,
  actor: ModerationActorContext,
  note?: string | null,
): Promise<
  | {ok: true; report: MemberReportDto}
  | {ok: false; status: number; code: string; error: string}
> {
  const existing = await getMemberReportById(db, guildId, id);
  if (!existing) {
    return {ok: false, status: 404, code: 'REPORT_NOT_FOUND', error: 'Discord report not found.'};
  }
  if (!canReviewDiscordReport(existing.status, existing.linkedPunishmentId)) {
    return {
      ok: false,
      status: 409,
      code: 'REPORT_ALREADY_RESOLVED',
      error: existing.linkedPunishmentCode
        ? `This report was already resolved by punishment ${existing.linkedPunishmentCode}.`
        : 'This report has already been reviewed and resolved.',
    };
  }

  const now = new Date().toISOString();
  const cleanNote = typeof note === 'string' && note.trim() ? note.trim().slice(0, 1000) : null;

  const updatedRows = await db.execute(
    `UPDATE moderation_member_reports
     SET status = 'dismissed',
         resolution_type = 'not_a_violation',
         resolution_note = COALESCE($3, resolution_note),
         reviewed_by_user_id = $4,
         reviewed_by_handle = $5,
         reviewed_at = $6,
         updated_at = $6
     WHERE id = $1 AND guild_id = $2
       AND status IN ('open', 'reviewing')
       AND linked_punishment_id IS NULL`,
    [id, guildId, cleanNote, actor.userId, actor.handle, now],
  );

  if (updatedRows.rowCount === 0) {
    return {
      ok: false,
      status: 409,
      code: 'REPORT_ALREADY_RESOLVED',
      error: 'This report was already resolved by another staff member.',
    };
  }

  await recordConfigAuditLog(db, {
    guildId,
    actorUserId: actor.userId,
    actorHandle: actor.handle,
    entityType: 'member_report',
    entityId: id,
    changeSummary: `Marked Discord report ${id} as Not a Violation${cleanNote ? `: ${cleanNote}` : ''}`,
    previousValue: {status: existing.status, resolutionType: existing.resolutionType},
    newValue: {status: 'dismissed', resolutionType: 'not_a_violation', reviewedByHandle: actor.handle, reviewedAtIso: now},
  });

  const refreshed = await getMemberReportById(db, guildId, id);
  if (!refreshed) {
    return {ok: false, status: 404, code: 'REPORT_NOT_FOUND', error: 'Discord report not found.'};
  }
  return {ok: true, report: refreshed};
}

export async function getMemberReportPunishmentPrefill(
  db: MapleDatabase,
  guildId: string,
  id: string,
): Promise<
  | {ok: true; prefill: DiscordReportPunishmentPrefill}
  | {ok: false; status: number; code: string; error: string}
> {
  const report = await getMemberReportById(db, guildId, id);
  if (!report) {
    return {ok: false, status: 404, code: 'REPORT_NOT_FOUND', error: 'Discord report not found.'};
  }
  if (!canReviewDiscordReport(report.status, report.linkedPunishmentId)) {
    return {
      ok: false,
      status: 409,
      code: 'REPORT_ALREADY_RESOLVED',
      error: report.linkedPunishmentCode
        ? `This report already has punishment ${report.linkedPunishmentCode} issued.`
        : 'This report has already been reviewed and resolved.',
    };
  }

  const identity = await resolveDiscordIdentityForReport(db, report.targetDiscordId);
  const candidate =
    identity.status === 'linked'
      ? {
          userId: identity.userId,
          handle: identity.handle,
          email: identity.email,
          accountStatus: identity.accountStatus,
          discordId: identity.discordId,
          discordUsername: identity.discordUsername ?? report.targetUsername,
          minecraftUuid: identity.minecraftUuid,
          minecraftUsername: identity.minecraftUsername,
          existingLinkGroupId: identity.existingLinkGroupId,
          priorPunishmentsCount: identity.priorPunishmentsCount,
        }
      : null;

  const summaryInput = {
    id: report.id,
    source: report.source,
    targetDiscordId: report.targetDiscordId,
    targetUsername: report.targetUsername,
    linkedMinecraftUsername: identity.status === 'linked' ? identity.minecraftUsername : null,
    linkedMinecraftUuid: identity.status === 'linked' ? identity.minecraftUuid : null,
    channelName: report.channelName,
    channelId: report.channelId,
    messageId: report.messageId,
    messageTimestampIso: report.messageTimestampIso,
    messageContent: report.messageContent,
    evidenceText: report.evidenceText,
    reason: report.reason,
  };

  return {
    ok: true,
    prefill: {
      reportId: report.id,
      source: 'Discord Report',
      sourceType: report.source,
      targetDiscordId: report.targetDiscordId,
      targetDiscordUsername: report.targetUsername,
      identityLinkStatus: identity.status,
      identityWarning: identity.warning,
      candidate,
      reason: report.reason,
      channelId: report.channelId,
      channelName: report.channelName,
      messageId: report.messageId,
      messageContent: report.messageContent,
      messageTimestampIso: report.messageTimestampIso,
      evidenceText: report.evidenceText,
      hasEvidenceImage: report.hasEvidenceImage,
      evidenceImageUrl: report.evidenceImageUrl,
      evidenceImageName: report.evidenceImageName,
      suggestedNote: buildReportPunishmentContextNote(summaryInput),
      evidenceSummary: formatReportEvidenceSummary(summaryInput),
    },
  };
}

export interface ClaimedReportHandle {
  reportId: string;
  guildId: string;
  previousStatus: string;
  claimToken: string;
  evidenceRecord: {
    report: MemberReportDto;
    imageBase64: string | null;
    imageMime: string | null;
    imageName: string | null;
    imageUrl: string | null;
  };
}

export async function claimMemberReportForPunishment(
  db: MapleDatabase,
  guildId: string,
  id: string,
): Promise<
  | {ok: true; claim: ClaimedReportHandle}
  | {ok: false; status: number; code: string; error: string}
> {
  const existingRow = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM moderation_member_reports WHERE id = $1 AND guild_id = $2 LIMIT 1`,
    [id, guildId],
  );
  if (!existingRow) {
    return {ok: false, status: 404, code: 'REPORT_NOT_FOUND', error: 'Discord report not found.'};
  }
  const currentStatus = String(existingRow.status);
  const currentPunId = existingRow.linked_punishment_id ? String(existingRow.linked_punishment_id) : null;
  const currentPunCode = existingRow.linked_punishment_code ? String(existingRow.linked_punishment_code) : null;

  if (currentPunId?.startsWith('PENDING:')) {
    return {
      ok: false,
      status: 409,
      code: 'REPORT_PUNISHMENT_IN_PROGRESS',
      error: 'A punishment is already being issued for this report. Please wait and refresh.',
    };
  }
  if (!canReviewDiscordReport(currentStatus, currentPunId)) {
    return {
      ok: false,
      status: 409,
      code: 'REPORT_ALREADY_RESOLVED',
      error: currentPunCode
        ? `This report already has punishment ${currentPunCode} issued.`
        : 'This report has already been reviewed and resolved.',
    };
  }

  const claimToken = `PENDING:${crypto.randomUUID()}`;
  const now = new Date().toISOString();
  const claimed = await db.execute(
    `UPDATE moderation_member_reports
     SET linked_punishment_id = $3, updated_at = $4
     WHERE id = $1 AND guild_id = $2
       AND status IN ('open', 'reviewing')
       AND linked_punishment_id IS NULL`,
    [id, guildId, claimToken, now],
  );
  if (claimed.rowCount === 0) {
    return {
      ok: false,
      status: 409,
      code: 'REPORT_PUNISHMENT_CONFLICT',
      error: 'This report was already claimed or resolved by another staff member.',
    };
  }

  return {
    ok: true,
    claim: {
      reportId: id,
      guildId,
      previousStatus: currentStatus,
      claimToken,
      evidenceRecord: {
        report: mapMemberReportRow(existingRow),
        imageBase64: existingRow.evidence_image_base64 ? String(existingRow.evidence_image_base64) : null,
        imageMime: existingRow.evidence_image_mime ? String(existingRow.evidence_image_mime) : null,
        imageName: existingRow.evidence_image_name ? String(existingRow.evidence_image_name) : null,
        imageUrl:
          existingRow.evidence_image_url && isSafeHttpUrl(String(existingRow.evidence_image_url))
            ? String(existingRow.evidence_image_url)
            : null,
      },
    },
  };
}

export async function releaseMemberReportPunishmentClaim(
  db: MapleDatabase,
  claim: ClaimedReportHandle,
): Promise<void> {
  await db.execute(
    `UPDATE moderation_member_reports
     SET linked_punishment_id = NULL,
         status = $3,
         updated_at = $4
     WHERE id = $1 AND guild_id = $2 AND linked_punishment_id = $5`,
    [claim.reportId, claim.guildId, claim.previousStatus, new Date().toISOString(), claim.claimToken],
  );
}

export async function finalizeMemberReportPunishmentLink(
  db: MapleDatabase,
  claim: ClaimedReportHandle,
  params: {
    punishmentId: string;
    punishmentCode: string;
    actorUserId: string | null;
    actorHandle: string;
    resolutionNote?: string | null;
  },
): Promise<MemberReportDto | null> {
  const now = new Date().toISOString();
  const note = params.resolutionNote?.trim()
    ? params.resolutionNote.trim().slice(0, 1000)
    : `Punishment issued: ${params.punishmentCode}`;
  await db.execute(
    `UPDATE moderation_member_reports
     SET status = 'actioned',
         resolution_type = 'punishment',
         resolution_note = $3,
         linked_punishment_id = $4,
         linked_punishment_code = $5,
         reviewed_by_user_id = $6,
         reviewed_by_handle = $7,
         reviewed_at = $8,
         updated_at = $8
     WHERE id = $1 AND guild_id = $2 AND linked_punishment_id = $9`,
    [
      claim.reportId,
      claim.guildId,
      note,
      params.punishmentId,
      params.punishmentCode,
      params.actorUserId,
      params.actorHandle,
      now,
      claim.claimToken,
    ],
  );

  await recordConfigAuditLog(db, {
    guildId: claim.guildId,
    actorUserId: params.actorUserId,
    actorHandle: params.actorHandle,
    entityType: 'member_report',
    entityId: claim.reportId,
    changeSummary: `Issued punishment ${params.punishmentCode} from Discord report ${claim.reportId}`,
    previousValue: {status: claim.previousStatus},
    newValue: {
      status: 'actioned',
      resolutionType: 'punishment',
      linkedPunishmentId: params.punishmentId,
      linkedPunishmentCode: params.punishmentCode,
      reviewedByHandle: params.actorHandle,
      reviewedAtIso: now,
    },
  });

  return getMemberReportById(db, claim.guildId, claim.reportId);
}

export interface AppealDto {
  id: string;
  guildId: string;
  caseId: string | null;
  memberDiscordId: string;
  memberUsername: string;
  appealText: string;
  status: string;
  reviewedByHandle: string | null;
  decisionNote: string | null;
  createdAtIso: string;
  updatedAtIso: string;
}

export async function listAppeals(db: MapleDatabase, guildId: string): Promise<AppealDto[]> {
  const rows = await db.queryAll<Record<string, unknown>>(
    `SELECT * FROM moderation_appeals WHERE guild_id = $1 ORDER BY created_at DESC LIMIT 100`,
    [guildId],
  );
  return rows.map((r) => ({
    id: String(r.id),
    guildId: String(r.guild_id),
    caseId: r.case_id ? String(r.case_id) : null,
    memberDiscordId: String(r.member_discord_id),
    memberUsername: String(r.member_username),
    appealText: String(r.appeal_text),
    status: String(r.status),
    reviewedByHandle: r.reviewed_by_handle ? String(r.reviewed_by_handle) : null,
    decisionNote: r.decision_note ? String(r.decision_note) : null,
    createdAtIso: String(r.created_at),
    updatedAtIso: String(r.updated_at),
  }));
}

export async function createAppeal(
  db: MapleDatabase,
  input: {
    guildId: string;
    caseId?: string | null;
    memberDiscordId: string;
    memberUsername: string;
    appealText: string;
  },
): Promise<AppealDto> {
  const id = `mapl_${crypto.randomBytes(6).toString('hex')}`;
  const now = new Date().toISOString();
  await db.execute(
    `INSERT INTO moderation_appeals (
      id, guild_id, case_id, member_discord_id, member_username, appeal_text, status, created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7, $7)`,
    [id, input.guildId, input.caseId ?? null, input.memberDiscordId, input.memberUsername.slice(0, 120), input.appealText.slice(0, 2000), now],
  );
  return {
    id,
    guildId: input.guildId,
    caseId: input.caseId ?? null,
    memberDiscordId: input.memberDiscordId,
    memberUsername: input.memberUsername,
    appealText: input.appealText,
    status: 'pending',
    reviewedByHandle: null,
    decisionNote: null,
    createdAtIso: now,
    updatedAtIso: now,
  };
}

export async function reviewAppeal(
  db: MapleDatabase,
  guildId: string,
  id: string,
  decision: {status: 'approved' | 'denied'; decisionNote?: string | null},
  actor: ModerationActorContext,
): Promise<{ok: true; appeal: AppealDto} | {ok: false; code: 'NOT_FOUND' | 'SELF_APPROVAL_BLOCKED'; error: string}> {
  const row = await db.queryOne<Record<string, unknown>>(
    `SELECT * FROM moderation_appeals WHERE id = $1 AND guild_id = $2`,
    [id, guildId],
  );
  if (!row) {
    return {ok: false, code: 'NOT_FOUND', error: 'Appeal not found.'};
  }
  const memberDiscordId = String(row.member_discord_id);
  if (actor.discordUserId && actor.discordUserId === memberDiscordId) {
    return {
      ok: false,
      code: 'SELF_APPROVAL_BLOCKED',
      error: 'Staff members cannot approve or deny their own appeal.',
    };
  }
  // Also block if reviewer is linked to the same Discord ID via maple_users check
  if (row.case_id) {
    const linkedCase = await db.queryOne<{member_id: string}>(
      `SELECT member_id FROM moderation_cases WHERE id = $1`,
      [String(row.case_id)],
    );
    if (linkedCase && actor.discordUserId && linkedCase.member_id === actor.discordUserId) {
      return {
        ok: false,
        code: 'SELF_APPROVAL_BLOCKED',
        error: 'Staff members cannot review appeals for their own moderation cases.',
      };
    }
  }

  const now = new Date().toISOString();
  await db.execute(
    `UPDATE moderation_appeals
     SET status = $3, decision_note = $4, reviewed_by_user_id = $5,
         reviewed_by_discord_id = $6, reviewed_by_handle = $7, updated_at = $8
     WHERE id = $1 AND guild_id = $2`,
    [id, guildId, decision.status, decision.decisionNote ?? null, actor.userId, actor.discordUserId, actor.handle, now],
  );

  if (decision.status === 'approved' && row.case_id) {
    await db.execute(
      `UPDATE moderation_cases SET status = 'reversed', resolved_at = $2, resolved_by_handle = $3, updated_at = $2 WHERE id = $1`,
      [String(row.case_id), now, actor.handle],
    );
    await addModerationCaseNote(db, {
      caseId: String(row.case_id),
      authorUserId: actor.userId,
      authorHandle: actor.handle,
      noteType: 'reversal',
      content: `Appeal ${id} approved. ${decision.decisionNote || ''}`.trim(),
    });
  }

  const list = await listAppeals(db, guildId);
  return {ok: true, appeal: list.find((a) => a.id === id)!};
}

export interface ScheduledAnnouncementDto {
  id: string;
  guildId: string;
  title: string;
  channelId: string;
  messageContent: string;
  useEmbed: boolean;
  embedColor: string;
  scheduledForIso: string | null;
  repeatIntervalMinutes: number | null;
  enabled: boolean;
  status: string;
  lastSentAtIso: string | null;
  lastError: string | null;
  createdByHandle: string | null;
  createdAtIso: string;
  updatedAtIso: string;
}

export async function listAnnouncements(db: MapleDatabase, guildId: string): Promise<ScheduledAnnouncementDto[]> {
  const rows = await db.queryAll<Record<string, unknown>>(
    `SELECT * FROM moderation_scheduled_announcements WHERE guild_id = $1 ORDER BY created_at DESC LIMIT 100`,
    [guildId],
  );
  return rows.map((r) => ({
    id: String(r.id),
    guildId: String(r.guild_id),
    title: String(r.title),
    channelId: String(r.channel_id),
    messageContent: String(r.message_content),
    useEmbed: toBool(r.use_embed),
    embedColor: String(r.embed_color || '#E25303'),
    scheduledForIso: r.scheduled_for ? String(r.scheduled_for) : null,
    repeatIntervalMinutes: r.repeat_interval_minutes !== null && r.repeat_interval_minutes !== undefined ? Number(r.repeat_interval_minutes) : null,
    enabled: toBool(r.enabled),
    status: String(r.status),
    lastSentAtIso: r.last_sent_at ? String(r.last_sent_at) : null,
    lastError: r.last_error ? String(r.last_error) : null,
    createdByHandle: r.created_by_handle ? String(r.created_by_handle) : null,
    createdAtIso: String(r.created_at),
    updatedAtIso: String(r.updated_at),
  }));
}

export async function createAnnouncement(
  db: MapleDatabase,
  guildId: string,
  input: {
    title: string;
    channelId: string;
    messageContent: string;
    useEmbed?: boolean;
    embedColor?: string;
    scheduledForIso?: string | null;
    repeatIntervalMinutes?: number | null;
    enabled?: boolean;
  },
  actor: ModerationActorContext,
): Promise<ScheduledAnnouncementDto> {
  if (!isValidDiscordSnowflake(input.channelId)) {
    throw new Error('A valid Discord channel ID is required.');
  }
  const id = `mann_${crypto.randomBytes(6).toString('hex')}`;
  const now = new Date().toISOString();
  const safeColor = /^#[0-9a-fA-F]{6}$/.test(input.embedColor || '') ? input.embedColor! : '#E25303';
  await db.execute(
    `INSERT INTO moderation_scheduled_announcements (
      id, guild_id, title, channel_id, message_content, use_embed, embed_color,
      scheduled_for, repeat_interval_minutes, enabled, status, created_by_handle, created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'scheduled', $11, $12, $12)`,
    [
      id,
      guildId,
      input.title.trim().slice(0, 140),
      input.channelId.trim(),
      input.messageContent.trim().slice(0, 2000),
      toDbBool(input.useEmbed !== false),
      safeColor,
      input.scheduledForIso ?? null,
      input.repeatIntervalMinutes ? Math.max(5, Math.min(43200, Math.round(input.repeatIntervalMinutes))) : null,
      toDbBool(input.enabled !== false),
      actor.handle,
      now,
    ],
  );
  const all = await listAnnouncements(db, guildId);
  return all.find((a) => a.id === id)!;
}

export async function deleteAnnouncement(
  db: MapleDatabase,
  guildId: string,
  id: string,
): Promise<boolean> {
  const result = await db.execute(
    `DELETE FROM moderation_scheduled_announcements WHERE id = $1 AND guild_id = $2`,
    [id, guildId],
  );
  return result.rowCount > 0;
}

export interface ChannelRestrictionDto {
  id: string;
  guildId: string;
  channelId: string;
  channelName: string | null;
  restrictionType: string;
  slowmodeSeconds: number;
  reason: string;
  appliedByHandle: string;
  expiresAtIso: string | null;
  status: string;
  createdAtIso: string;
  updatedAtIso: string;
}

export async function listChannelRestrictions(db: MapleDatabase, guildId: string): Promise<ChannelRestrictionDto[]> {
  const rows = await db.queryAll<Record<string, unknown>>(
    `SELECT * FROM moderation_channel_restrictions WHERE guild_id = $1 ORDER BY created_at DESC LIMIT 100`,
    [guildId],
  );
  return rows.map((r) => ({
    id: String(r.id),
    guildId: String(r.guild_id),
    channelId: String(r.channel_id),
    channelName: r.channel_name ? String(r.channel_name) : null,
    restrictionType: String(r.restriction_type),
    slowmodeSeconds: Number(r.slowmode_seconds ?? 0),
    reason: String(r.reason),
    appliedByHandle: String(r.applied_by_handle),
    expiresAtIso: r.expires_at ? String(r.expires_at) : null,
    status: String(r.status),
    createdAtIso: String(r.created_at),
    updatedAtIso: String(r.updated_at),
  }));
}

export async function createChannelRestriction(
  db: MapleDatabase,
  guildId: string,
  input: {
    channelId: string;
    channelName?: string | null;
    restrictionType?: 'slowmode' | 'lockdown' | 'media_off';
    slowmodeSeconds?: number;
    reason: string;
    durationMinutes?: number | null;
  },
  actor: ModerationActorContext,
): Promise<ChannelRestrictionDto> {
  if (!isValidDiscordSnowflake(input.channelId)) {
    throw new Error('A valid Discord channel ID is required.');
  }
  const id = `mres_${crypto.randomBytes(6).toString('hex')}`;
  const now = new Date().toISOString();
  const expiresAtIso = input.durationMinutes
    ? new Date(Date.now() + Math.max(1, Math.min(10080, input.durationMinutes)) * 60000).toISOString()
    : null;
  await db.execute(
    `INSERT INTO moderation_channel_restrictions (
      id, guild_id, channel_id, channel_name, restriction_type, slowmode_seconds,
      reason, applied_by_handle, expires_at, status, created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'active', $10, $10)`,
    [
      id,
      guildId,
      input.channelId.trim(),
      input.channelName ? input.channelName.slice(0, 100) : null,
      input.restrictionType ?? 'slowmode',
      Math.max(0, Math.min(21600, Math.round(input.slowmodeSeconds ?? 10))),
      input.reason.slice(0, 400),
      actor.handle,
      expiresAtIso,
      now,
    ],
  );
  const all = await listChannelRestrictions(db, guildId);
  return all.find((r) => r.id === id)!;
}

export async function liftChannelRestriction(
  db: MapleDatabase,
  guildId: string,
  id: string,
): Promise<ChannelRestrictionDto | null> {
  const now = new Date().toISOString();
  const result = await db.execute(
    `UPDATE moderation_channel_restrictions SET status = 'lifted', updated_at = $3 WHERE id = $1 AND guild_id = $2`,
    [id, guildId, now],
  );
  if (result.rowCount === 0) return null;
  const all = await listChannelRestrictions(db, guildId);
  return all.find((r) => r.id === id) ?? null;
}

// ---------- Analytics ----------

export interface ModerationAnalyticsDto {
  range: '7d' | '30d' | '90d' | 'all';
  totals: {
    totalCases: number;
    warnings: number;
    timeouts: number;
    kicks: number;
    bans: number;
    autoDeletes: number;
    dismissed: number;
    reversed: number;
    openCases: number;
    escalatedCases: number;
    autoActions: number;
    moderatorActions: number;
    falsePositiveRate: number;
  };
  trend: Array<{date: string; auto: number; moderator: number; total: number}>;
  topRules: Array<{ruleLabel: string; category: string; count: number}>;
  channelActivity: Array<{channelId: string; channelName: string; count: number}>;
  staffActivity: Array<{moderatorHandle: string; actions: number; dismissed: number}>;
}

export async function getModerationAnalytics(
  db: MapleDatabase,
  guildId: string,
  range: '7d' | '30d' | '90d' | 'all' = '30d',
): Promise<ModerationAnalyticsDto> {
  await ensureModerationSeeded(db, guildId);
  let sinceIso: string | null = null;
  if (range === '7d') sinceIso = new Date(Date.now() - 7 * 86400000).toISOString();
  else if (range === '30d') sinceIso = new Date(Date.now() - 30 * 86400000).toISOString();
  else if (range === '90d') sinceIso = new Date(Date.now() - 90 * 86400000).toISOString();

  const rows = sinceIso
    ? await db.queryAll<CaseRow>(
        `SELECT * FROM moderation_cases WHERE guild_id = $1 AND created_at >= $2 ORDER BY created_at ASC`,
        [guildId, sinceIso],
      )
    : await db.queryAll<CaseRow>(
        `SELECT * FROM moderation_cases WHERE guild_id = $1 ORDER BY created_at ASC`,
        [guildId],
      );

  const totals = {
    totalCases: rows.length,
    warnings: 0,
    timeouts: 0,
    kicks: 0,
    bans: 0,
    autoDeletes: 0,
    dismissed: 0,
    reversed: 0,
    openCases: 0,
    escalatedCases: 0,
    autoActions: 0,
    moderatorActions: 0,
    falsePositiveRate: 0,
  };

  const trendMap = new Map<string, {auto: number; moderator: number; total: number}>();
  const ruleMap = new Map<string, {ruleLabel: string; category: string; count: number}>();
  const channelMap = new Map<string, {channelId: string; channelName: string; count: number}>();
  const staffMap = new Map<string, {moderatorHandle: string; actions: number; dismissed: number}>();

  for (const r of rows) {
    const actionsPerformed = safeJsonParse<string[]>(r.actions_performed_json, []);
    const actLower = (r.action_taken || '').toLowerCase();
    const allJoined = `${actLower} ${actionsPerformed.join(' ').toLowerCase()}`;
    if (allJoined.includes('warn')) totals.warnings += 1;
    if (allJoined.includes('timeout')) totals.timeouts += 1;
    if (allJoined.includes('kick')) totals.kicks += 1;
    if (allJoined.includes('ban')) totals.bans += 1;
    if (allJoined.includes('delete')) totals.autoDeletes += 1;

    if (r.status === 'dismissed') totals.dismissed += 1;
    if (r.status === 'reversed') totals.reversed += 1;
    if (r.status === 'open') totals.openCases += 1;
    if (r.status === 'escalated') totals.escalatedCases += 1;

    const isAuto = r.source === 'auto';
    if (isAuto) totals.autoActions += 1;
    else totals.moderatorActions += 1;

    const day = (r.created_at || '').slice(0, 10) || 'unknown';
    const dayEntry = trendMap.get(day) ?? {auto: 0, moderator: 0, total: 0};
    if (isAuto) dayEntry.auto += 1;
    else dayEntry.moderator += 1;
    dayEntry.total += 1;
    trendMap.set(day, dayEntry);

    if (r.rule_label || r.category) {
      const key = `${r.category}::${r.rule_label || 'module_rule'}`;
      const re = ruleMap.get(key) ?? {
        ruleLabel: r.rule_label || r.category,
        category: r.category,
        count: 0,
      };
      re.count += 1;
      ruleMap.set(key, re);
    }

    if (r.channel_id || r.channel_name) {
      const cKey = r.channel_id || r.channel_name || 'unknown';
      const ce = channelMap.get(cKey) ?? {
        channelId: r.channel_id || '—',
        channelName: r.channel_name || (r.channel_id ? `#${r.channel_id}` : 'Unknown'),
        count: 0,
      };
      ce.count += 1;
      channelMap.set(cKey, ce);
    }

    if (!isAuto && r.moderator_handle) {
      const se = staffMap.get(r.moderator_handle) ?? {
        moderatorHandle: r.moderator_handle,
        actions: 0,
        dismissed: 0,
      };
      se.actions += 1;
      if (r.status === 'dismissed') se.dismissed += 1;
      staffMap.set(r.moderator_handle, se);
    }
  }

  totals.falsePositiveRate =
    totals.totalCases > 0
      ? Number((((totals.dismissed + totals.reversed) / totals.totalCases) * 100).toFixed(1))
      : 0;

  return {
    range,
    totals,
    trend: Array.from(trendMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, vals]) => ({date, ...vals})),
    topRules: Array.from(ruleMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 8),
    channelActivity: Array.from(channelMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 8),
    staffActivity: Array.from(staffMap.values())
      .sort((a, b) => b.actions - a.actions)
      .slice(0, 10),
  };
}

export function canActorOutrank(actorRole: ModerationRoleKey, targetRole: ModerationRoleKey): boolean {
  return MODERATION_ROLE_RANK[actorRole] > MODERATION_ROLE_RANK[targetRole];
}
