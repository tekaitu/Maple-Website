/**
 * Shared Maple Bot Moderation & Server Management domain types, constants,
 * pure rule evaluators, escalation engine, and Discord incident embed builders.
 *
 * Pure module (zero Node-only imports) so backend services, Discord handlers,
 * tests, and the Staff Panel frontend share one authoritative contract.
 */

export const DISCORD_SNOWFLAKE_RE = /^\d{15,22}$/;
export const DISCORD_EPOCH_MS = 1420070400000n;

export type ModerationRoleKey =
  | 'owner'
  | 'administrator'
  | 'senior_moderator'
  | 'moderator'
  | 'support_staff';

export const MODERATION_ROLE_ORDER: readonly ModerationRoleKey[] = [
  'owner',
  'administrator',
  'senior_moderator',
  'moderator',
  'support_staff',
] as const;

export const MODERATION_ROLE_LABELS: Record<ModerationRoleKey, string> = {
  owner: 'Owner',
  administrator: 'Administrator',
  senior_moderator: 'Senior Moderator',
  moderator: 'Moderator',
  support_staff: 'Support Staff',
};

export const MODERATION_ROLE_RANK: Record<ModerationRoleKey, number> = {
  owner: 100,
  administrator: 80,
  senior_moderator: 60,
  moderator: 40,
  support_staff: 20,
};

export type ModerationPermission =
  | 'mod.view_dashboard'
  | 'mod.view_cases'
  | 'mod.view_member_pii'
  | 'mod.view_analytics'
  | 'mod.view_audit_logs'
  | 'mod.manage_modules'
  | 'mod.manage_filters'
  | 'mod.test_filters'
  | 'mod.manage_escalations'
  | 'mod.manage_autorole'
  | 'mod.manage_workflows'
  | 'mod.manage_permissions'
  | 'mod.toggle_raid_mode'
  | 'mod.action_warn'
  | 'mod.action_timeout'
  | 'mod.action_kick'
  | 'mod.action_ban'
  | 'mod.action_dismiss'
  | 'mod.action_escalate'
  | 'mod.action_reverse'
  | 'mod.add_notes'
  | 'mod.resolve_cases'
  | 'mod.review_appeals'
  | 'mod.manage_suggestions'
  | 'mod.manage_reports'
  | 'mod.manage_announcements'
  | 'mod.manage_restrictions';

export const ALL_MODERATION_PERMISSIONS: readonly ModerationPermission[] = [
  'mod.view_dashboard',
  'mod.view_cases',
  'mod.view_member_pii',
  'mod.view_analytics',
  'mod.view_audit_logs',
  'mod.manage_modules',
  'mod.manage_filters',
  'mod.test_filters',
  'mod.manage_escalations',
  'mod.manage_autorole',
  'mod.manage_workflows',
  'mod.manage_permissions',
  'mod.toggle_raid_mode',
  'mod.action_warn',
  'mod.action_timeout',
  'mod.action_kick',
  'mod.action_ban',
  'mod.action_dismiss',
  'mod.action_escalate',
  'mod.action_reverse',
  'mod.add_notes',
  'mod.resolve_cases',
  'mod.review_appeals',
  'mod.manage_suggestions',
  'mod.manage_reports',
  'mod.manage_announcements',
  'mod.manage_restrictions',
] as const;

export const DEFAULT_MODERATION_ROLE_PERMISSIONS: Record<ModerationRoleKey, ModerationPermission[]> = {
  owner: [...ALL_MODERATION_PERMISSIONS],
  administrator: ALL_MODERATION_PERMISSIONS.filter((p) => p !== 'mod.manage_permissions'),
  senior_moderator: [
    'mod.view_dashboard',
    'mod.view_cases',
    'mod.view_member_pii',
    'mod.view_analytics',
    'mod.view_audit_logs',
    'mod.test_filters',
    'mod.manage_filters',
    'mod.toggle_raid_mode',
    'mod.action_warn',
    'mod.action_timeout',
    'mod.action_kick',
    'mod.action_ban',
    'mod.action_dismiss',
    'mod.action_escalate',
    'mod.action_reverse',
    'mod.add_notes',
    'mod.resolve_cases',
    'mod.review_appeals',
    'mod.manage_suggestions',
    'mod.manage_reports',
    'mod.manage_announcements',
    'mod.manage_restrictions',
  ],
  moderator: [
    'mod.view_dashboard',
    'mod.view_cases',
    'mod.view_analytics',
    'mod.test_filters',
    'mod.action_warn',
    'mod.action_timeout',
    'mod.action_kick',
    'mod.action_dismiss',
    'mod.action_escalate',
    'mod.add_notes',
    'mod.resolve_cases',
    'mod.manage_reports',
    'mod.manage_suggestions',
    'mod.manage_restrictions',
  ],
  support_staff: [
    'mod.view_dashboard',
    'mod.view_cases',
    'mod.test_filters',
    'mod.add_notes',
    'mod.manage_suggestions',
    'mod.manage_reports',
  ],
};

export type ModerationModuleKey =
  | 'word_filter'
  | 'spam_protection'
  | 'link_protection'
  | 'anti_raid'
  | 'mention_protection'
  | 'account_protection'
  | 'auto_role'
  | 'welcome_messages'
  | 'leave_messages'
  | 'verification'
  | 'suggestions'
  | 'member_reports'
  | 'appeals'
  | 'slowmode_automation'
  | 'scheduled_announcements'
  | 'event_notifications'
  | 'mod_logs';

export const MODERATION_MODULES: ReadonlyArray<{
  key: ModerationModuleKey;
  label: string;
  group: 'protection' | 'automation' | 'community' | 'logging';
  description: string;
}> = [
  {
    key: 'word_filter',
    label: 'Word & Phrase Filter',
    group: 'protection',
    description: 'Context-aware filtering with obfuscation normalization, exceptions, and category rules.',
  },
  {
    key: 'spam_protection',
    label: 'Spam Protection',
    group: 'protection',
    description: 'Stops repeated messages, flood bursts, cross-channel duplicates, and spammy mentions.',
  },
  {
    key: 'link_protection',
    label: 'Link Protection',
    group: 'protection',
    description: 'Filters Discord invites, restricts external domains, and catches suspicious URLs.',
  },
  {
    key: 'anti_raid',
    label: 'Anti-Raid Protection',
    group: 'protection',
    description: 'Detects join spikes, enables temporary protection mode, alerts staff, and auto-recovers.',
  },
  {
    key: 'mention_protection',
    label: 'Mention Protection',
    group: 'protection',
    description: 'Limits mass mentions, repeated member pings, and excessive role mentions.',
  },
  {
    key: 'account_protection',
    label: 'Account & Join Protection',
    group: 'protection',
    description: 'Flags brand-new accounts for soft restrictions or verification without risky auto-bans.',
  },
  {
    key: 'auto_role',
    label: 'Auto Role Assignment',
    group: 'automation',
    description: 'Assigns configured primary and secondary roles on join or after verification with full logging.',
  },
  {
    key: 'slowmode_automation',
    label: 'Slowmode Automation',
    group: 'automation',
    description: 'Applies temporary channel slowmode or restrictions during spikes with automatic recovery.',
  },
  {
    key: 'verification',
    label: 'Verification Workflow',
    group: 'automation',
    description: 'Coordinates Discord verification role gates and Maple Account link requirements.',
  },
  {
    key: 'welcome_messages',
    label: 'Welcome Messages',
    group: 'community',
    description: 'Posts configurable welcome messages in a designated channel when new members join.',
  },
  {
    key: 'leave_messages',
    label: 'Leave Messages',
    group: 'community',
    description: 'Logs or announces when members leave the Discord server.',
  },
  {
    key: 'suggestions',
    label: 'Suggestion Management',
    group: 'community',
    description: 'Tracks member suggestions with voting channels and staff review statuses.',
  },
  {
    key: 'member_reports',
    label: 'Member Reporting',
    group: 'community',
    description: 'Routes member-submitted reports directly into the moderation review queue.',
  },
  {
    key: 'appeals',
    label: 'Appeals Workflow',
    group: 'community',
    description: 'Allows punished members to submit appeals reviewed by authorized staff.',
  },
  {
    key: 'scheduled_announcements',
    label: 'Scheduled Announcements',
    group: 'community',
    description: 'Publishes scheduled embeds and updates to configured Discord channels.',
  },
  {
    key: 'event_notifications',
    label: 'Server Event Notifications',
    group: 'logging',
    description: 'Notifies staff on raids, role failures, configuration updates, and escalated incidents.',
  },
  {
    key: 'mod_logs',
    label: 'Moderation Incident Logs',
    group: 'logging',
    description: 'Posts interactive incident embeds with one-click moderation buttons in the staff log channel.',
  },
] as const;

export type FilterCategory =
  | 'inappropriate_language'
  | 'insults_harassment'
  | 'spam_expressions'
  | 'advertising'
  | 'suspicious_links'
  | 'custom_rules';

export const FILTER_CATEGORIES: ReadonlyArray<{
  key: FilterCategory;
  label: string;
  description: string;
}> = [
  {
    key: 'inappropriate_language',
    label: 'Inappropriate Language',
    description: 'Profanity and explicit terms with whole-word and obfuscation safeguards.',
  },
  {
    key: 'insults_harassment',
    label: 'Insults and Harassment',
    description: 'Targeted abuse, hostile phrases, and repeated harassment patterns.',
  },
  {
    key: 'spam_expressions',
    label: 'Spam Expressions',
    description: 'Scam hooks, fake giveaway spam, and repetitive promo triggers.',
  },
  {
    key: 'advertising',
    label: 'Advertising',
    description: 'Unauthorized server invites, channel plugs, and self-promotion.',
  },
  {
    key: 'suspicious_links',
    label: 'Suspicious Links',
    description: 'Phishing patterns, fake nitro lures, and deceptive redirect domains.',
  },
  {
    key: 'custom_rules',
    label: 'Custom Community Rules',
    description: 'Server-specific terms and phrases defined by Maple administrators.',
  },
] as const;

export type FilterMatchMode = 'word' | 'exact_phrase' | 'obfuscated';
export type ModerationSeverity = 'low' | 'medium' | 'high' | 'critical';

export type ModerationAutoAction =
  | 'delete_message'
  | 'dm_warning'
  | 'record_warning'
  | 'timeout'
  | 'kick'
  | 'ban'
  | 'staff_review';

export const MODERATION_AUTO_ACTION_LABELS: Record<ModerationAutoAction, string> = {
  delete_message: 'Delete Message',
  dm_warning: 'Send DM Warning',
  record_warning: 'Record Formal Warning',
  timeout: 'Apply Timeout',
  kick: 'Kick Member',
  ban: 'Ban Member',
  staff_review: 'Escalate to Staff Review',
};

export interface ModerationFilterRuleDto {
  id: string;
  guildId: string;
  category: FilterCategory;
  term: string;
  matchMode: FilterMatchMode;
  caseSensitive: boolean;
  normalizeSubstitutions: boolean;
  normalizeRepeatedChars: boolean;
  normalizeSpacing: boolean;
  exceptions: string[];
  excludedChannelIds: string[];
  excludedRoleIds: string[];
  actions: ModerationAutoAction[];
  severity: ModerationSeverity;
  notes: string;
  enabled: boolean;
  isPredefined: boolean;
  createdByHandle: string | null;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface EscalationStepPolicy {
  violationNumber: number;
  actions: ModerationAutoAction[];
  timeoutMinutes: number | null;
  randomTimeoutEnabled: boolean;
  randomTimeoutMinMinutes: number | null;
  randomTimeoutMaxMinutes: number | null;
  requireStaffReview: boolean;
  label: string;
}

export interface EscalationPolicyDto {
  id: string;
  guildId: string;
  category: FilterCategory | 'spam' | 'links' | 'mentions' | 'raid' | 'account';
  label: string;
  violationWindowHours: number;
  warningExpiryDays: number;
  resetAfterCleanDays: number;
  steps: EscalationStepPolicy[];
  enabled: boolean;
  updatedAtIso: string;
}

export interface ModerationAutoRoleConfig {
  defaultRoleId: string;
  secondaryRoleIds: string[];
  delaySeconds: number;
  assignAfterVerification: boolean;
  skipBots: boolean;
  minAccountAgeHoursForAutoRole: number;
  excludedMemberIds: string[];
}

export interface ModerationSpamConfig {
  maxMessagesPerWindow: number;
  windowSeconds: number;
  maxRepeatedSameMessage: number;
  maxDuplicateAcrossChannels: number;
  maxMentionsPerMessage: number;
  maxRepeatedSuspiciousContent: number;
  actions: ModerationAutoAction[];
  timeoutMinutes: number;
  excludedChannelIds: string[];
  excludedRoleIds: string[];
}

export interface ModerationLinkConfig {
  blockDiscordInvites: boolean;
  blockAllExternalLinks: boolean;
  blockSuspiciousLinks: boolean;
  allowedDomains: string[];
  trustedRoleIds: string[];
  excludedChannelIds: string[];
  actions: ModerationAutoAction[];
  trustedRoleActions: ModerationAutoAction[];
  timeoutMinutes: number;
}

export interface ModerationAntiRaidConfig {
  joinThreshold: number;
  windowSeconds: number;
  protectionDurationMinutes: number;
  autoRecover: boolean;
  enableSlowmodeSeconds: number;
  pauseInvites: boolean;
  lockdownChannelIds: string[];
  requireVerificationDuringRaid: boolean;
  flagNewAccountsUnderHours: number;
  notifyChannelId: string;
  notifyRoleId: string;
}

export interface ModerationMentionConfig {
  maxTotalMentions: number;
  maxRepeatedMemberMentions: number;
  maxRoleMentions: number;
  blockEveryoneHere: boolean;
  actions: ModerationAutoAction[];
  timeoutMinutes: number;
  excludedChannelIds: string[];
  excludedRoleIds: string[];
}

export interface ModerationAccountProtectionConfig {
  minAccountAgeHours: number;
  requireVerification: boolean;
  restrictLinksForNewAccounts: boolean;
  restrictMediaForNewAccounts: boolean;
  monitorSuspiciousJoins: boolean;
  quarantineRoleId: string;
  action: 'flag_staff_review' | 'apply_quarantine_role' | 'require_verification';
}

export interface ModerationWorkflowConfig {
  welcomeChannelId: string;
  welcomeTemplate: string;
  welcomeUseEmbed: boolean;
  leaveChannelId: string;
  leaveTemplate: string;
  verificationChannelId: string;
  verifiedRoleId: string;
  requireMapleLinkForVerify: boolean;
  suggestionsChannelId: string;
  suggestionsArchiveChannelId: string;
  reportsChannelId: string;
  appealsChannelId: string;
  modLogChannelId: string;
  eventLogChannelId: string;
  auditLogChannelId: string;
  staffAlertRoleId: string;
  exemptRoleIds: string[];
  exemptChannelIds: string[];
  defaultSlowmodeSeconds: number;
  slowmodeAutoThresholdPerMin: number;
  notifyOnConfigChange: boolean;
  notifyOnAutoRoleFailure: boolean;
  notifyOnRaidActivation: boolean;
  notifyOnEscalation: boolean;
}

export interface ModerationRaidState {
  active: boolean;
  activatedAtIso: string | null;
  expiresAtIso: string | null;
  reason: string | null;
  activatedBy: string | null;
  joinsDetected: number;
}

export interface ModerationGuildConfig {
  guildId: string;
  version: number;
  modules: Record<ModerationModuleKey, boolean>;
  autoRole: ModerationAutoRoleConfig;
  spam: ModerationSpamConfig;
  links: ModerationLinkConfig;
  antiRaid: ModerationAntiRaidConfig;
  mentions: ModerationMentionConfig;
  accountProtection: ModerationAccountProtectionConfig;
  workflows: ModerationWorkflowConfig;
  raidState: ModerationRaidState;
  updatedAtIso: string;
  updatedByHandle: string | null;
}

export type ModerationCaseStatus =
  | 'open'
  | 'actioned'
  | 'resolved'
  | 'dismissed'
  | 'appealed'
  | 'escalated'
  | 'reversed';

export type ModerationCaseSource = 'auto' | 'manual' | 'discord_button' | 'report' | 'appeal';

export interface ModerationCaseNoteDto {
  id: string;
  caseId: string;
  authorUserId: string | null;
  authorHandle: string;
  noteType: 'note' | 'action' | 'status_change' | 'reversal' | 'system';
  content: string;
  createdAtIso: string;
}

export interface ModerationCaseDto {
  id: string;
  caseNumber: number;
  caseCode: string;
  guildId: string;
  memberId: string;
  memberUsername: string;
  memberDisplayName: string;
  memberAvatarUrl: string | null;
  channelId: string | null;
  channelName: string | null;
  category: string;
  ruleId: string | null;
  ruleLabel: string | null;
  source: ModerationCaseSource;
  actionTaken: string;
  actionsPerformed: string[];
  timeoutDurationMinutes: number | null;
  timeoutRandomizedMin: number | null;
  timeoutRandomizedMax: number | null;
  originalMessage: string | null;
  reason: string;
  detectionDetails: Record<string, unknown>;
  moderatorUserId: string | null;
  moderatorDiscordId: string | null;
  moderatorHandle: string;
  status: ModerationCaseStatus;
  relatedCaseId: string | null;
  discordMessageId: string | null;
  discordChannelId: string | null;
  linkedPunishmentId: string | null;
  expiresAtIso: string | null;
  resolvedAtIso: string | null;
  resolvedByHandle: string | null;
  version: number;
  createdAtIso: string;
  updatedAtIso: string;
  notes?: ModerationCaseNoteDto[];
}

export interface ModerationRuleMatch {
  ruleId: string;
  category: FilterCategory;
  term: string;
  label: string;
  matchMode: FilterMatchMode;
  severity: ModerationSeverity;
  actions: ModerationAutoAction[];
  matchedFragment: string;
  reason: string;
  normalizationApplied: string[];
}

export interface ModerationFilterTestResult {
  matched: boolean;
  excluded: boolean;
  excludedReason: string | null;
  normalizedPreview: string;
  matches: ModerationRuleMatch[];
  suppressedByExceptions: Array<{ruleId: string; term: string; exception: string}>;
  recommendedActions: ModerationAutoAction[];
  highestSeverity: ModerationSeverity | null;
  primaryCategory: FilterCategory | null;
}

export function isValidDiscordSnowflake(raw: unknown): raw is string {
  return typeof raw === 'string' && DISCORD_SNOWFLAKE_RE.test(raw.trim());
}

export function getDiscordAccountCreatedAtMs(discordUserId: string): number | null {
  if (!isValidDiscordSnowflake(discordUserId)) return null;
  try {
    const id = BigInt(discordUserId.trim());
    const ms = (id >> 22n) + DISCORD_EPOCH_MS;
    const num = Number(ms);
    if (!Number.isFinite(num) || num <= 0) return null;
    return num;
  } catch {
    return null;
  }
}

export function getDiscordAccountAgeHours(discordUserId: string, nowMs: number = Date.now()): number | null {
  const createdMs = getDiscordAccountCreatedAtMs(discordUserId);
  if (createdMs === null) return null;
  return Math.max(0, (nowMs - createdMs) / (1000 * 60 * 60));
}

export function buildDefaultModerationConfig(guildId: string): ModerationGuildConfig {
  const modules: Record<ModerationModuleKey, boolean> = {
    word_filter: true,
    spam_protection: true,
    link_protection: true,
    anti_raid: true,
    mention_protection: true,
    account_protection: true,
    auto_role: false,
    welcome_messages: false,
    leave_messages: false,
    verification: false,
    suggestions: false,
    member_reports: true,
    appeals: true,
    slowmode_automation: false,
    scheduled_announcements: false,
    event_notifications: true,
    mod_logs: true,
  };

  return {
    guildId,
    version: 1,
    modules,
    autoRole: {
      defaultRoleId: '',
      secondaryRoleIds: [],
      delaySeconds: 0,
      assignAfterVerification: false,
      skipBots: true,
      minAccountAgeHoursForAutoRole: 0,
      excludedMemberIds: [],
    },
    spam: {
      maxMessagesPerWindow: 6,
      windowSeconds: 8,
      maxRepeatedSameMessage: 3,
      maxDuplicateAcrossChannels: 2,
      maxMentionsPerMessage: 5,
      maxRepeatedSuspiciousContent: 2,
      actions: ['delete_message', 'dm_warning', 'record_warning', 'timeout'],
      timeoutMinutes: 5,
      excludedChannelIds: [],
      excludedRoleIds: [],
    },
    links: {
      blockDiscordInvites: true,
      blockAllExternalLinks: false,
      blockSuspiciousLinks: true,
      allowedDomains: ['mapleclient.net', 'store.mapleclient.net', 'support.mapleclient.net', 'modrinth.com', 'minecraft.net', 'github.com', 'youtube.com', 'youtu.be'],
      trustedRoleIds: [],
      excludedChannelIds: [],
      actions: ['delete_message', 'dm_warning', 'record_warning'],
      trustedRoleActions: [],
      timeoutMinutes: 10,
    },
    antiRaid: {
      joinThreshold: 8,
      windowSeconds: 30,
      protectionDurationMinutes: 15,
      autoRecover: true,
      enableSlowmodeSeconds: 15,
      pauseInvites: true,
      lockdownChannelIds: [],
      requireVerificationDuringRaid: true,
      flagNewAccountsUnderHours: 24,
      notifyChannelId: '',
      notifyRoleId: '',
    },
    mentions: {
      maxTotalMentions: 6,
      maxRepeatedMemberMentions: 3,
      maxRoleMentions: 3,
      blockEveryoneHere: true,
      actions: ['delete_message', 'record_warning', 'timeout'],
      timeoutMinutes: 10,
      excludedChannelIds: [],
      excludedRoleIds: [],
    },
    accountProtection: {
      minAccountAgeHours: 24,
      requireVerification: true,
      restrictLinksForNewAccounts: true,
      restrictMediaForNewAccounts: true,
      monitorSuspiciousJoins: true,
      quarantineRoleId: '',
      action: 'flag_staff_review',
    },
    workflows: {
      welcomeChannelId: '',
      welcomeTemplate: 'Welcome to Maple Client, {user}! Please read the rules and link your account with `/link`.',
      welcomeUseEmbed: true,
      leaveChannelId: '',
      leaveTemplate: '{username} has left the server.',
      verificationChannelId: '',
      verifiedRoleId: '',
      requireMapleLinkForVerify: false,
      suggestionsChannelId: '',
      suggestionsArchiveChannelId: '',
      reportsChannelId: '',
      appealsChannelId: '',
      modLogChannelId: '',
      eventLogChannelId: '',
      auditLogChannelId: '',
      staffAlertRoleId: '',
      exemptRoleIds: [],
      exemptChannelIds: [],
      defaultSlowmodeSeconds: 0,
      slowmodeAutoThresholdPerMin: 30,
      notifyOnConfigChange: true,
      notifyOnAutoRoleFailure: true,
      notifyOnRaidActivation: true,
      notifyOnEscalation: true,
    },
    raidState: {
      active: false,
      activatedAtIso: null,
      expiresAtIso: null,
      reason: null,
      activatedBy: null,
      joinsDetected: 0,
    },
    updatedAtIso: new Date().toISOString(),
    updatedByHandle: null,
  };
}

// ---------- Text Normalization & Context-Aware Filter Engine ----------

const ZERO_WIDTH_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const LEET_MAP: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '2': 'z',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '6': 'g',
  '7': 't',
  '8': 'b',
  '9': 'g',
  '@': 'a',
  '$': 's',
  '!': 'i',
  '|': 'l',
  '+': 't',
  '€': 'e',
  '£': 'l',
  '¥': 'y',
  '¢': 'c',
  'α': 'a',
  'а': 'a',
  'е': 'e',
  'о': 'o',
  'р': 'p',
  'с': 'c',
  'х': 'x',
  'і': 'i',
  'ѕ': 's',
  'у': 'y',
};

export function stripZeroWidthAndDiacritics(input: string): string {
  return input
    .replace(ZERO_WIDTH_RE, '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function applySubstitutions(input: string): string {
  let out = '';
  for (const ch of input) {
    out += LEET_MAP[ch] ?? ch;
  }
  return out;
}

export function collapseRepeatedChars(input: string, maxRepeat: number = 1): string {
  if (!input) return '';
  let out = '';
  let prev = '';
  let count = 0;
  for (const ch of input) {
    if (ch === prev && /[a-z0-9]/.test(ch)) {
      count += 1;
      if (count <= maxRepeat) {
        out += ch;
      }
    } else {
      prev = ch;
      count = 1;
      out += ch;
    }
  }
  return out;
}

export function collapseObfuscatedSpacing(input: string): string {
  // Collapse sequences of single-letter/digit tokens separated by spaces or punctuation
  // e.g. "f u c k" -> "fuck", "s.p.a.m" -> "spam", "d-i-s-c-o-r-d" -> "discord"
  return input.replace(
    /(?:^|(?<=\s))([a-z0-9](?:[\s._\-*~\\/|]+[a-z0-9]){2,})(?=\s|$|[^a-z0-9])/g,
    (seq) => seq.replace(/[\s._\-*~\\/|]+/g, ''),
  );
}

export function normalizeModerationTerm(term: string, opts?: {
  caseSensitive?: boolean;
  normalizeSubstitutions?: boolean;
  normalizeRepeatedChars?: boolean;
  normalizeSpacing?: boolean;
}): string {
  let s = stripZeroWidthAndDiacritics(term.trim());
  if (!opts?.caseSensitive) {
    s = s.toLowerCase();
  }
  if (opts?.normalizeSubstitutions !== false) {
    s = applySubstitutions(s);
  }
  if (opts?.normalizeSpacing !== false) {
    s = s.replace(/[._\-*~`]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
  if (opts?.normalizeRepeatedChars !== false) {
    s = collapseRepeatedChars(s, 2);
  }
  return s;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasWordBoundaryMatch(haystack: string, needle: string, caseSensitive: boolean): RegExpMatchArray | null {
  if (!needle) return null;
  const escaped = escapeRegExp(needle);
  const flags = caseSensitive ? '' : 'i';
  // Use unicode-aware alphanumeric boundaries so "classic" does not match "ass"
  const re = new RegExp(`(?<![a-zA-Z0-9])${escaped}(?![a-zA-Z0-9])`, flags);
  return haystack.match(re);
}

const SEVERITY_RANK: Record<ModerationSeverity, number> = {
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

export function evaluateWordFilter(params: {
  content: string;
  rules: readonly ModerationFilterRuleDto[];
  channelId?: string | null;
  memberRoleIds?: readonly string[];
  globalExemptChannelIds?: readonly string[];
  globalExemptRoleIds?: readonly string[];
}): ModerationFilterTestResult {
  const rawContent = String(params.content ?? '');
  const memberRoles = new Set(params.memberRoleIds ?? []);
  const channelId = params.channelId?.trim() || '';

  if (channelId && (params.globalExemptChannelIds ?? []).includes(channelId)) {
    return {
      matched: false,
      excluded: true,
      excludedReason: `Channel ${channelId} is globally exempt from automatic filtering.`,
      normalizedPreview: rawContent.toLowerCase(),
      matches: [],
      suppressedByExceptions: [],
      recommendedActions: [],
      highestSeverity: null,
      primaryCategory: null,
    };
  }

  for (const exemptRole of params.globalExemptRoleIds ?? []) {
    if (memberRoles.has(exemptRole)) {
      return {
        matched: false,
        excluded: true,
        excludedReason: `Member holds globally exempt role ${exemptRole}.`,
        normalizedPreview: rawContent.toLowerCase(),
        matches: [],
        suppressedByExceptions: [],
        recommendedActions: [],
        highestSeverity: null,
        primaryCategory: null,
      };
    }
  }

  const baseStripped = stripZeroWidthAndDiacritics(rawContent);
  const lowerStripped = baseStripped.toLowerCase();
  const subLower = applySubstitutions(lowerStripped);
  const spacingCollapsed = collapseObfuscatedSpacing(subLower);
  const repeatedCollapsed2 = collapseRepeatedChars(spacingCollapsed, 2);
  const repeatedCollapsed1 = collapseRepeatedChars(spacingCollapsed, 1);
  // Fully compacted (only letters/digits) for obfuscated single-word evasion like "s_p.a m" inside text
  const punctualTight = subLower.replace(/[._\-*~`'\u2019]+/g, '');

  const matches: ModerationRuleMatch[] = [];
  const suppressedByExceptions: Array<{ruleId: string; term: string; exception: string}> = [];
  const actionSet = new Set<ModerationAutoAction>();
  let highestSeverity: ModerationSeverity | null = null;
  let primaryCategory: FilterCategory | null = null;

  for (const rule of params.rules) {
    if (!rule.enabled) continue;
    const rawTerm = rule.term.trim();
    if (!rawTerm) continue;

    if (channelId && rule.excludedChannelIds.includes(channelId)) {
      continue;
    }
    if (rule.excludedRoleIds.some((rid) => memberRoles.has(rid))) {
      continue;
    }

    // Check configured exceptions first (context-aware false-positive safeguard)
    let suppressedException: string | null = null;
    for (const ex of rule.exceptions) {
      const cleanEx = ex.trim();
      if (!cleanEx) continue;
      if (hasWordBoundaryMatch(lowerStripped, cleanEx.toLowerCase(), false)) {
        suppressedException = cleanEx;
        break;
      }
    }

    const termStripped = stripZeroWidthAndDiacritics(rawTerm);
    const termCmp = rule.caseSensitive ? termStripped : termStripped.toLowerCase();
    const termSub = rule.normalizeSubstitutions ? applySubstitutions(termCmp) : termCmp;
    const termRep2 = rule.normalizeRepeatedChars ? collapseRepeatedChars(termSub, 2) : termSub;
    const termRep1 = rule.normalizeRepeatedChars ? collapseRepeatedChars(termSub, 1) : termSub;

    let hitFragment: string | null = null;
    const normalizationApplied: string[] = [];
    let reason = '';

    // 1. Direct word / exact phrase boundary match
    const directHaystack = rule.caseSensitive ? baseStripped : lowerStripped;
    const directHit = hasWordBoundaryMatch(directHaystack, termCmp, rule.caseSensitive);
    if (directHit) {
      hitFragment = directHit[0];
      reason =
        rule.matchMode === 'exact_phrase'
          ? `Exact phrase match for "${rule.term}".`
          : `Word boundary match for "${rule.term}".`;
    }

    // 2. Character substitution (leetspeak / homoglyph) check with word boundaries
    if (!hitFragment && rule.normalizeSubstitutions) {
      const subHit = hasWordBoundaryMatch(subLower, termSub, false);
      if (subHit) {
        hitFragment = subHit[0];
        normalizationApplied.push('character_substitution');
        reason = `Matched "${rule.term}" after normalizing character substitutions.`;
      }
    }

    // 3. Obfuscated spacing / punctuation check (e.g. "f u c k", "s.p.a.m")
    if (!hitFragment && rule.normalizeSpacing && rule.matchMode !== 'exact_phrase') {
      const spacedHit = hasWordBoundaryMatch(spacingCollapsed, termSub, false);
      if (spacedHit) {
        hitFragment = spacedHit[0];
        normalizationApplied.push('spacing_punctuation');
        reason = `Matched "${rule.term}" after collapsing unusual spacing/punctuation.`;
      } else {
        const tightTerm = termSub.replace(/[\s._\-*~]+/g, '');
        if (tightTerm.length >= 4) {
          // Check only punctuation-joined tokens inside word boundaries so benign adjacent words don't falsely merge
          const tokens = lowerStripped.split(/\s+/);
          for (const tok of tokens) {
            const cleanTok = applySubstitutions(tok).replace(/[._\-*~`'\u2019]+/g, '');
            const cleanTokRep = rule.normalizeRepeatedChars ? collapseRepeatedChars(cleanTok, 1) : cleanTok;
            if (cleanTok === tightTerm || cleanTokRep === collapseRepeatedChars(tightTerm, 1)) {
              hitFragment = tok;
              normalizationApplied.push('punctuation_obfuscation');
              reason = `Matched "${rule.term}" inside obfuscated token "${tok}".`;
              break;
            }
          }
        }
      }
    }

    // 4. Repeated-character normalization (e.g. "spaaaam" -> "spam")
    if (!hitFragment && rule.normalizeRepeatedChars) {
      const repHit2 = hasWordBoundaryMatch(repeatedCollapsed2, termRep2, false);
      const repHit1 = !repHit2 ? hasWordBoundaryMatch(repeatedCollapsed1, termRep1, false) : null;
      const repHit = repHit2 ?? repHit1;
      if (repHit && termRep1.length >= 3) {
        hitFragment = repHit[0];
        normalizationApplied.push('repeated_characters');
        reason = `Matched "${rule.term}" after collapsing repeated characters.`;
      }
    }

    // 5. Explicit obfuscated mode fallback: allow flexible separator regex ONLY across non-alnum chars
    if (!hitFragment && rule.matchMode === 'obfuscated') {
      const compactTerm = termSub.replace(/\s+/g, '');
      if (compactTerm.length >= 3 && compactTerm.length <= 32) {
        const pattern = compactTerm
          .split('')
          .map((c) => escapeRegExp(c))
          .join('[\\s._\\-*~]{0,2}');
        const obfRe = new RegExp(`(?<![a-z0-9])${pattern}(?![a-z0-9])`, 'i');
        const obfHit = punctualTight.match(obfRe) ?? subLower.match(obfRe);
        if (obfHit) {
          hitFragment = obfHit[0];
          normalizationApplied.push('obfuscation_pattern');
          reason = `Matched obfuscated rule "${rule.term}".`;
        }
      }
    }

    if (!hitFragment) continue;

    if (suppressedException) {
      suppressedByExceptions.push({
        ruleId: rule.id,
        term: rule.term,
        exception: suppressedException,
      });
      continue;
    }

    matches.push({
      ruleId: rule.id,
      category: rule.category,
      term: rule.term,
      label: rule.term,
      matchMode: rule.matchMode,
      severity: rule.severity,
      actions: rule.actions,
      matchedFragment: hitFragment.slice(0, 80),
      reason,
      normalizationApplied,
    });

    for (const a of rule.actions) actionSet.add(a);
    if (!highestSeverity || SEVERITY_RANK[rule.severity] > SEVERITY_RANK[highestSeverity]) {
      highestSeverity = rule.severity;
      primaryCategory = rule.category;
    }
  }

  return {
    matched: matches.length > 0,
    excluded: false,
    excludedReason: null,
    normalizedPreview: repeatedCollapsed2.slice(0, 500),
    matches,
    suppressedByExceptions,
    recommendedActions: Array.from(actionSet),
    highestSeverity,
    primaryCategory,
  };
}

// ---------- Link, Spam, Mention & Anti-Raid Pure Evaluators ----------

const DISCORD_INVITE_RE =
  /(?:https?:\/\/)?(?:www\.)?(?:discord\.gg|discord(?:app)?\.com\/invite|dsc\.gg)\/[a-zA-Z0-9-]{2,32}/gi;
const URL_RE = /https?:\/\/[^\s<>()]+/gi;
const SUSPICIOUS_TLDS = new Set([
  'zip',
  'mov',
  'click',
  'top',
  'xyz',
  'ru',
  'tk',
  'ml',
  'ga',
  'cf',
  'gq',
  'buzz',
  'loan',
]);
const URL_SHORTENERS = new Set([
  'bit.ly',
  'tinyurl.com',
  't.co',
  'is.gd',
  'rb.gy',
  'cutt.ly',
  'shorturl.at',
]);

export interface LinkProtectionResult {
  triggered: boolean;
  reason: string | null;
  kind: 'discord_invite' | 'suspicious_link' | 'external_link' | null;
  flaggedUrls: string[];
  actions: ModerationAutoAction[];
  timeoutMinutes: number | null;
}

export function evaluateLinkProtection(params: {
  content: string;
  config: ModerationLinkConfig;
  channelId?: string | null;
  memberRoleIds?: readonly string[];
}): LinkProtectionResult {
  const {content, config} = params;
  const channelId = params.channelId?.trim() || '';
  if (channelId && config.excludedChannelIds.includes(channelId)) {
    return {triggered: false, reason: null, kind: null, flaggedUrls: [], actions: [], timeoutMinutes: null};
  }
  const memberRoles = new Set(params.memberRoleIds ?? []);
  const isTrusted = config.trustedRoleIds.some((rid) => memberRoles.has(rid));
  const actionList = isTrusted ? config.trustedRoleActions : config.actions;
  if (isTrusted && actionList.length === 0) {
    return {triggered: false, reason: null, kind: null, flaggedUrls: [], actions: [], timeoutMinutes: null};
  }

  const invites = content.match(DISCORD_INVITE_RE) ?? [];
  if (config.blockDiscordInvites && invites.length > 0) {
    const firstInvite = invites[0] ?? 'discord.gg';
    return {
      triggered: true,
      kind: 'discord_invite',
      reason: `Unauthorized Discord invite link detected (${firstInvite.slice(0, 64)}).`,
      flaggedUrls: invites.slice(0, 5),
      actions: actionList,
      timeoutMinutes: actionList.includes('timeout') ? config.timeoutMinutes : null,
    };
  }

  const rawUrls = content.match(URL_RE) ?? [];
  const allowed = config.allowedDomains.map((d) => d.trim().toLowerCase()).filter(Boolean);
  const suspicious: string[] = [];
  const external: string[] = [];

  for (const raw of rawUrls) {
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      suspicious.push(raw);
      continue;
    }
    const host = parsed.hostname.toLowerCase();
    const isAllowed = allowed.some((dom) => host === dom || host.endsWith(`.${dom}`));
    if (isAllowed) continue;

    external.push(raw);

    const hasUserInfo = Boolean(parsed.username || parsed.password);
    const isIpHost = /^(?:\d{1,3}\.){3}\d{1,3}$/.test(host) || host.startsWith('[');
    const isPunycode = host.includes('xn--');
    const isShortener = URL_SHORTENERS.has(host);
    const tld = host.split('.').pop() ?? '';
    const isSuspiciousTld = SUSPICIOUS_TLDS.has(tld);
    const isLookalike =
      /(?:d1sc0rd|dlscord|discorcl|disc0rd|stearnc|steamcommunlty|free[-_.]?nitro|gift[-_.]?nitro)/i.test(
        host + parsed.pathname,
      );

    if (config.blockSuspiciousLinks && (hasUserInfo || isIpHost || isPunycode || isShortener || isSuspiciousTld || isLookalike)) {
      suspicious.push(raw);
    }
  }

  if (suspicious.length > 0) {
    return {
      triggered: true,
      kind: 'suspicious_link',
      reason: `Suspicious or deceptive link detected (${suspicious[0].slice(0, 64)}).`,
      flaggedUrls: suspicious.slice(0, 5),
      actions: actionList,
      timeoutMinutes: actionList.includes('timeout') ? config.timeoutMinutes : null,
    };
  }

  if (config.blockAllExternalLinks && external.length > 0) {
    return {
      triggered: true,
      kind: 'external_link',
      reason: `External link outside allowed domains (${external[0].slice(0, 64)}).`,
      flaggedUrls: external.slice(0, 5),
      actions: actionList,
      timeoutMinutes: actionList.includes('timeout') ? config.timeoutMinutes : null,
    };
  }

  return {triggered: false, reason: null, kind: null, flaggedUrls: [], actions: [], timeoutMinutes: null};
}

export interface MentionProtectionResult {
  triggered: boolean;
  reason: string | null;
  totalMentions: number;
  maxRepeatedMemberMentions: number;
  roleMentions: number;
  hasEveryoneOrHere: boolean;
  actions: ModerationAutoAction[];
  timeoutMinutes: number | null;
}

export function evaluateMentionProtection(params: {
  content: string;
  config: ModerationMentionConfig;
  channelId?: string | null;
  memberRoleIds?: readonly string[];
}): MentionProtectionResult {
  const {content, config} = params;
  const empty: MentionProtectionResult = {
    triggered: false,
    reason: null,
    totalMentions: 0,
    maxRepeatedMemberMentions: 0,
    roleMentions: 0,
    hasEveryoneOrHere: false,
    actions: [],
    timeoutMinutes: null,
  };
  const channelId = params.channelId?.trim() || '';
  if (channelId && config.excludedChannelIds.includes(channelId)) return empty;
  const memberRoles = new Set(params.memberRoleIds ?? []);
  if (config.excludedRoleIds.some((rid) => memberRoles.has(rid))) return empty;

  const userMentions = content.match(/<@!?\d{15,22}>/g) ?? [];
  const roleMentions = content.match(/<@&\d{15,22}>/g) ?? [];
  const hasEveryoneOrHere = /@(?:everyone|here)\b/.test(content);

  const perUserCounts = new Map<string, number>();
  for (const m of userMentions) {
    const id = m.replace(/\D/g, '');
    perUserCounts.set(id, (perUserCounts.get(id) ?? 0) + 1);
  }
  let maxRepeated = 0;
  for (const c of perUserCounts.values()) {
    if (c > maxRepeated) maxRepeated = c;
  }
  const totalMentions = userMentions.length + roleMentions.length;

  const base = {
    totalMentions,
    maxRepeatedMemberMentions: maxRepeated,
    roleMentions: roleMentions.length,
    hasEveryoneOrHere,
  };

  if (config.blockEveryoneHere && hasEveryoneOrHere) {
    return {
      ...base,
      triggered: true,
      reason: 'Unauthorized @everyone or @here mention.',
      actions: config.actions,
      timeoutMinutes: config.actions.includes('timeout') ? config.timeoutMinutes : null,
    };
  }
  if (totalMentions > config.maxTotalMentions) {
    return {
      ...base,
      triggered: true,
      reason: `Excessive mentions (${totalMentions} exceeds limit of ${config.maxTotalMentions}).`,
      actions: config.actions,
      timeoutMinutes: config.actions.includes('timeout') ? config.timeoutMinutes : null,
    };
  }
  if (maxRepeated > config.maxRepeatedMemberMentions) {
    return {
      ...base,
      triggered: true,
      reason: `Repeated mention of the same member (${maxRepeated} exceeds limit of ${config.maxRepeatedMemberMentions}).`,
      actions: config.actions,
      timeoutMinutes: config.actions.includes('timeout') ? config.timeoutMinutes : null,
    };
  }
  if (roleMentions.length > config.maxRoleMentions) {
    return {
      ...base,
      triggered: true,
      reason: `Excessive role mentions (${roleMentions.length} exceeds limit of ${config.maxRoleMentions}).`,
      actions: config.actions,
      timeoutMinutes: config.actions.includes('timeout') ? config.timeoutMinutes : null,
    };
  }

  return {...empty, ...base};
}

export interface SpamEvaluationResult {
  triggered: boolean;
  kind:
    | 'message_frequency'
    | 'repeated_message'
    | 'cross_channel_duplicate'
    | 'excessive_mentions'
    | null;
  reason: string | null;
  actions: ModerationAutoAction[];
  timeoutMinutes: number | null;
}

export function evaluateSpamProtection(params: {
  content: string;
  channelId: string;
  recentMessages: ReadonlyArray<{channelId: string; contentHash: string; timestampMs: number}>;
  currentContentHash: string;
  nowMs: number;
  config: ModerationSpamConfig;
  memberRoleIds?: readonly string[];
}): SpamEvaluationResult {
  const {config, recentMessages, currentContentHash, channelId, nowMs, content} = params;
  const empty: SpamEvaluationResult = {
    triggered: false,
    kind: null,
    reason: null,
    actions: [],
    timeoutMinutes: null,
  };
  if (config.excludedChannelIds.includes(channelId)) return empty;
  const memberRoles = new Set(params.memberRoleIds ?? []);
  if (config.excludedRoleIds.some((rid) => memberRoles.has(rid))) return empty;

  const windowStart = nowMs - Math.max(1, config.windowSeconds) * 1000;
  const inWindow = recentMessages.filter((m) => m.timestampMs >= windowStart);

  // Include current message in counts
  const totalInWindow = inWindow.length + 1;
  if (totalInWindow > config.maxMessagesPerWindow) {
    return {
      triggered: true,
      kind: 'message_frequency',
      reason: `Message flood detected (${totalInWindow} messages in ${config.windowSeconds}s; limit ${config.maxMessagesPerWindow}).`,
      actions: config.actions,
      timeoutMinutes: config.actions.includes('timeout') ? config.timeoutMinutes : null,
    };
  }

  if (currentContentHash) {
    const sameCount = inWindow.filter((m) => m.contentHash === currentContentHash).length + 1;
    if (sameCount > config.maxRepeatedSameMessage) {
      return {
        triggered: true,
        kind: 'repeated_message',
        reason: `Repeated identical message detected (${sameCount} times in ${config.windowSeconds}s).`,
        actions: config.actions,
        timeoutMinutes: config.actions.includes('timeout') ? config.timeoutMinutes : null,
      };
    }

    const distinctChannels = new Set(
      inWindow.filter((m) => m.contentHash === currentContentHash).map((m) => m.channelId),
    );
    distinctChannels.add(channelId);
    if (distinctChannels.size > config.maxDuplicateAcrossChannels) {
      return {
        triggered: true,
        kind: 'cross_channel_duplicate',
        reason: `Duplicate message posted across ${distinctChannels.size} channels within ${config.windowSeconds}s.`,
        actions: config.actions,
        timeoutMinutes: config.actions.includes('timeout') ? config.timeoutMinutes : null,
      };
    }
  }

  const mentionCount = (content.match(/<@!?\d{15,22}>|<@&\d{15,22}>/g) ?? []).length;
  if (mentionCount > config.maxMentionsPerMessage) {
    return {
      triggered: true,
      kind: 'excessive_mentions',
      reason: `Spammy mention burst (${mentionCount} mentions; limit ${config.maxMentionsPerMessage}).`,
      actions: config.actions,
      timeoutMinutes: config.actions.includes('timeout') ? config.timeoutMinutes : null,
    };
  }

  return empty;
}

export interface EscalationDecision {
  violationNumber: number;
  actions: ModerationAutoAction[];
  timeoutMinutes: number | null;
  randomRangeUsed: {min: number; max: number} | null;
  requireStaffReview: boolean;
  label: string;
}

/**
 * Resolves the escalation decision for a violation count and safely bounds
 * randomized timeout durations strictly inside [minMinutes, maxMinutes].
 */
export function resolveEscalationDecision(
  policy: Pick<EscalationPolicyDto, 'steps'>,
  priorViolationsCount: number,
  randomIntFn: (minInclusive: number, maxInclusive: number) => number = (min, max) =>
    min + Math.floor(Math.random() * (max - min + 1)),
): EscalationDecision {
  const violationNumber = Math.max(1, Math.floor(priorViolationsCount) + 1);
  const sorted = [...policy.steps].sort((a, b) => a.violationNumber - b.violationNumber);
  if (sorted.length === 0) {
    return {
      violationNumber,
      actions: ['delete_message', 'record_warning'],
      timeoutMinutes: null,
      randomRangeUsed: null,
      requireStaffReview: false,
      label: `Violation #${violationNumber}: Warning`,
    };
  }
  const exact = sorted.find((s) => s.violationNumber === violationNumber);
  const matched =
    exact ??
    sorted.filter((s) => s.violationNumber <= violationNumber).pop() ??
    sorted[sorted.length - 1];

  let timeoutMinutes = matched.timeoutMinutes;
  let randomRangeUsed: {min: number; max: number} | null = null;
  const includesTimeout = matched.actions.includes('timeout');
  if (
    includesTimeout &&
    matched.randomTimeoutEnabled &&
    matched.randomTimeoutMinMinutes !== null &&
    matched.randomTimeoutMaxMinutes !== null
  ) {
    const safeMin = Math.max(1, Math.min(40320, Math.round(matched.randomTimeoutMinMinutes)));
    const safeMax = Math.max(safeMin, Math.min(40320, Math.round(matched.randomTimeoutMaxMinutes)));
    const picked = randomIntFn(safeMin, safeMax);
    timeoutMinutes = Math.max(safeMin, Math.min(safeMax, Math.round(picked)));
    randomRangeUsed = {min: safeMin, max: safeMax};
  } else if (includesTimeout) {
    timeoutMinutes = Math.max(1, Math.min(40320, Math.round(timeoutMinutes ?? 5)));
  } else {
    timeoutMinutes = null;
  }

  return {
    violationNumber,
    actions: matched.actions,
    timeoutMinutes,
    randomRangeUsed,
    requireStaffReview: matched.requireStaffReview || matched.actions.includes('staff_review'),
    label: matched.label,
  };
}

// ---------- Interactive Discord Incident Embeds & Button IDs ----------

export type IncidentActionKey =
  | 'timeout_5m'
  | 'timeout_1h'
  | 'timeout_24h'
  | 'timeout_custom'
  | 'kick'
  | 'ban'
  | 'dismiss'
  | 'escalate'
  | 'confirm_ban'
  | 'confirm_kick'
  | 'cancel';

export function buildIncidentCustomId(action: IncidentActionKey, caseId: string): string {
  return `maple_mod:${action}:${caseId}`;
}

export function parseIncidentCustomId(
  customId: string,
): {action: IncidentActionKey; caseId: string} | null {
  if (!customId || !customId.startsWith('maple_mod:')) return null;
  const parts = customId.split(':');
  if (parts.length !== 3) return null;
  const action = parts[1] as IncidentActionKey;
  const caseId = parts[2]?.trim() ?? '';
  const validActions = new Set<IncidentActionKey>([
    'timeout_5m',
    'timeout_1h',
    'timeout_24h',
    'timeout_custom',
    'kick',
    'ban',
    'dismiss',
    'escalate',
    'confirm_ban',
    'confirm_kick',
    'cancel',
  ]);
  if (!validActions.has(action) || !/^[a-zA-Z0-9_-]{4,64}$/.test(caseId)) {
    return null;
  }
  return {action, caseId};
}

const INCIDENT_STATUS_COLORS: Record<ModerationCaseStatus, number> = {
  open: 0xe25303,
  escalated: 0xd97706,
  actioned: 0xef4444,
  resolved: 0x10b981,
  dismissed: 0x64748b,
  appealed: 0x6366f1,
  reversed: 0x0ea5e9,
};

export function formatDurationLabel(minutes: number | null | undefined): string {
  if (!minutes || minutes <= 0) return '—';
  if (minutes % 1440 === 0) return `${minutes / 1440}d`;
  if (minutes % 60 === 0) return `${minutes / 60}h`;
  return `${minutes}m`;
}

export function buildIncidentEmbed(c: ModerationCaseDto): Record<string, unknown> {
  const safeMsg = c.originalMessage
    ? c.originalMessage.length > 900
      ? `${c.originalMessage.slice(0, 897)}…`
      : c.originalMessage
    : null;
  const actionsText =
    c.actionsPerformed.length > 0
      ? c.actionsPerformed.map((a) => `• ${a}`).join('\n')
      : `• ${c.actionTaken}`;
  const timeoutSuffix = c.timeoutDurationMinutes
    ? c.timeoutRandomizedMin && c.timeoutRandomizedMax
      ? ` (${formatDurationLabel(c.timeoutDurationMinutes)} selected within ${formatDurationLabel(c.timeoutRandomizedMin)}–${formatDurationLabel(c.timeoutRandomizedMax)})`
      : ` (${formatDurationLabel(c.timeoutDurationMinutes)})`
    : '';

  const fields: Array<{name: string; value: string; inline?: boolean}> = [
    {
      name: 'Member',
      value: `${c.memberDisplayName} (\`@${c.memberUsername}\`)\nID: \`${c.memberId}\``,
      inline: true,
    },
    {
      name: 'Channel',
      value: c.channelId ? `<#${c.channelId}>${c.channelName ? ` (#${c.channelName})` : ''}` : c.channelName || 'Unknown',
      inline: true,
    },
    {
      name: 'Status',
      value: `**${c.status.toUpperCase()}**`,
      inline: true,
    },
    {
      name: 'Category / Matched Rule',
      value: `${c.category}${c.ruleLabel ? ` · \`${c.ruleLabel}\`` : ''}${c.ruleId ? ` (\`${c.ruleId}\`)` : ''}`,
      inline: true,
    },
    {
      name: 'Case Reference',
      value: `\`${c.caseCode}\`${c.relatedCaseId ? ` · Related: \`${c.relatedCaseId}\`` : ''}`,
      inline: true,
    },
    {
      name: 'Moderator / Source',
      value: `${c.moderatorHandle} (${c.source})`,
      inline: true,
    },
    {
      name: 'Detection Reason',
      value: `${c.reason}${timeoutSuffix}`.slice(0, 1024),
      inline: false,
    },
  ];

  if (safeMsg) {
    fields.push({
      name: 'Original Message / Event',
      value: `\`\`\`\n${safeMsg.replace(/```/g, "'''")}\n\`\`\``,
      inline: false,
    });
  }

  fields.push({
    name: 'Actions Performed',
    value: actionsText.slice(0, 1024),
    inline: false,
  });

  const embed: Record<string, unknown> = {
    title: `Maple Moderation · ${c.category.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase())} (${c.caseCode})`,
    color: INCIDENT_STATUS_COLORS[c.status] ?? 0xe25303,
    fields,
    timestamp: c.createdAtIso,
    footer: {
      text: `Maple Bot Moderation · Case ${c.caseCode} · ${c.source === 'auto' ? 'Automated Detection' : 'Staff Action'}`,
    },
  };
  if (c.memberAvatarUrl) {
    embed.thumbnail = {url: c.memberAvatarUrl};
  }
  return embed;
}

export function buildIncidentActionComponents(
  caseId: string,
  status: ModerationCaseStatus,
): Record<string, unknown>[] {
  const isClosed = status === 'resolved' || status === 'dismissed' || status === 'reversed';
  if (isClosed) {
    return [];
  }
  return [
    {
      type: 1,
      components: [
        {type: 2, style: 2, label: 'Timeout 5m', custom_id: buildIncidentCustomId('timeout_5m', caseId)},
        {type: 2, style: 2, label: 'Timeout 1h', custom_id: buildIncidentCustomId('timeout_1h', caseId)},
        {type: 2, style: 2, label: 'Timeout 24h', custom_id: buildIncidentCustomId('timeout_24h', caseId)},
        {type: 2, style: 2, label: 'Custom Timeout', custom_id: buildIncidentCustomId('timeout_custom', caseId)},
      ],
    },
    {
      type: 1,
      components: [
        {type: 2, style: 4, label: 'Kick', custom_id: buildIncidentCustomId('kick', caseId)},
        {type: 2, style: 4, label: 'Ban', custom_id: buildIncidentCustomId('ban', caseId)},
        {type: 2, style: 1, label: 'Escalate', custom_id: buildIncidentCustomId('escalate', caseId)},
        {type: 2, style: 3, label: 'Dismiss', custom_id: buildIncidentCustomId('dismiss', caseId)},
      ],
    },
  ];
}

export function buildDestructiveConfirmComponents(
  action: 'confirm_ban' | 'confirm_kick',
  caseId: string,
): Record<string, unknown>[] {
  return [
    {
      type: 1,
      components: [
        {
          type: 2,
          style: 4,
          label: action === 'confirm_ban' ? 'Confirm Permanent Ban' : 'Confirm Kick',
          custom_id: buildIncidentCustomId(action, caseId),
        },
        {
          type: 2,
          style: 2,
          label: 'Cancel',
          custom_id: buildIncidentCustomId('cancel', caseId),
        },
      ],
    },
  ];
}

export function getPredefinedFilterSeedTerms(): Array<{
  category: FilterCategory;
  term: string;
  matchMode: FilterMatchMode;
  severity: ModerationSeverity;
  actions: ModerationAutoAction[];
  exceptions: string[];
  notes: string;
}> {
  return [
    // Inappropriate language (representative editable examples)
    {
      category: 'inappropriate_language',
      term: 'badword_example',
      matchMode: 'word',
      severity: 'medium',
      actions: ['delete_message', 'dm_warning', 'record_warning'],
      exceptions: ['badword_example_discussion'],
      notes: 'Editable starter rule demonstrating whole-word matching and obfuscation safeguards.',
    },
    {
      category: 'inappropriate_language',
      term: 'damn',
      matchMode: 'word',
      severity: 'low',
      actions: ['record_warning'],
      exceptions: ['goddamn'],
      notes: 'Starter mild-language rule (edit or disable to fit server tone).',
    },
    // Insults & Harassment
    {
      category: 'insults_harassment',
      term: 'kill yourself',
      matchMode: 'exact_phrase',
      severity: 'critical',
      actions: ['delete_message', 'timeout', 'staff_review'],
      exceptions: [],
      notes: 'High-severity self-harm harassment phrase.',
    },
    {
      category: 'insults_harassment',
      term: 'you are trash',
      matchMode: 'exact_phrase',
      severity: 'low',
      actions: ['dm_warning', 'record_warning'],
      exceptions: [],
      notes: 'Starter harassment phrase.',
    },
    // Spam Expressions
    {
      category: 'spam_expressions',
      term: 'free nitro',
      matchMode: 'obfuscated',
      severity: 'high',
      actions: ['delete_message', 'timeout', 'staff_review'],
      exceptions: ['free nitro scam warning'],
      notes: 'Detects common Nitro scam phrasing including leetspeak and spacing.',
    },
    {
      category: 'spam_expressions',
      term: 'claim your reward now',
      matchMode: 'exact_phrase',
      severity: 'high',
      actions: ['delete_message', 'record_warning', 'staff_review'],
      exceptions: [],
      notes: 'Common phishing/spam CTA.',
    },
    // Advertising
    {
      category: 'advertising',
      term: 'join my server',
      matchMode: 'exact_phrase',
      severity: 'medium',
      actions: ['delete_message', 'dm_warning', 'record_warning'],
      exceptions: [],
      notes: 'Blocks unsolicited Discord server promotion.',
    },
    {
      category: 'advertising',
      term: 'sub4sub',
      matchMode: 'obfuscated',
      severity: 'low',
      actions: ['delete_message', 'dm_warning'],
      exceptions: [],
      notes: 'Self-promotion exchange phrase.',
    },
    // Suspicious Links
    {
      category: 'suspicious_links',
      term: 'steamcommunity-gift',
      matchMode: 'obfuscated',
      severity: 'critical',
      actions: ['delete_message', 'timeout', 'staff_review'],
      exceptions: [],
      notes: 'Fake Steam gift phishing domain fragment.',
    },
    {
      category: 'suspicious_links',
      term: 'discord-nitro-free',
      matchMode: 'obfuscated',
      severity: 'critical',
      actions: ['delete_message', 'timeout', 'staff_review'],
      exceptions: [],
      notes: 'Fake Discord Nitro phishing domain fragment.',
    },
    // Custom Community Rules
    {
      category: 'custom_rules',
      term: 'leak ip',
      matchMode: 'exact_phrase',
      severity: 'critical',
      actions: ['delete_message', 'staff_review'],
      exceptions: [],
      notes: 'Custom privacy/doxxing prevention starter rule.',
    },
  ];
}

export function getDefaultEscalationPolicies(guildId: string): Array<Omit<EscalationPolicyDto, 'id' | 'updatedAtIso'>> {
  const categories: Array<{
    category: EscalationPolicyDto['category'];
    label: string;
    windowHours: number;
    expiryDays: number;
  }> = [
    {category: 'inappropriate_language', label: 'Inappropriate Language', windowHours: 48, expiryDays: 30},
    {category: 'insults_harassment', label: 'Insults and Harassment', windowHours: 72, expiryDays: 60},
    {category: 'spam_expressions', label: 'Spam Expressions', windowHours: 24, expiryDays: 14},
    {category: 'advertising', label: 'Advertising', windowHours: 48, expiryDays: 30},
    {category: 'suspicious_links', label: 'Suspicious Links', windowHours: 72, expiryDays: 90},
    {category: 'custom_rules', label: 'Custom Community Rules', windowHours: 48, expiryDays: 30},
    {category: 'spam', label: 'Spam Protection', windowHours: 12, expiryDays: 14},
    {category: 'links', label: 'Link Protection', windowHours: 24, expiryDays: 30},
    {category: 'mentions', label: 'Mention Protection', windowHours: 24, expiryDays: 30},
    {category: 'raid', label: 'Anti-Raid Protection', windowHours: 6, expiryDays: 30},
    {category: 'account', label: 'Account & Join Protection', windowHours: 24, expiryDays: 30},
  ];

  return categories.map((c) => ({
    guildId,
    category: c.category,
    label: c.label,
    violationWindowHours: c.windowHours,
    warningExpiryDays: c.expiryDays,
    resetAfterCleanDays: 30,
    enabled: true,
    steps: [
      {
        violationNumber: 1,
        actions: ['delete_message', 'dm_warning', 'record_warning'],
        timeoutMinutes: null,
        randomTimeoutEnabled: false,
        randomTimeoutMinMinutes: null,
        randomTimeoutMaxMinutes: null,
        requireStaffReview: false,
        label: '1st violation: Delete message, DM warning & record warning',
      },
      {
        violationNumber: 2,
        actions: ['delete_message', 'timeout'],
        timeoutMinutes: 5,
        randomTimeoutEnabled: false,
        randomTimeoutMinMinutes: 5,
        randomTimeoutMaxMinutes: 10,
        requireStaffReview: false,
        label: '2nd violation: Delete message & 5m timeout',
      },
      {
        violationNumber: 3,
        actions: ['delete_message', 'timeout'],
        timeoutMinutes: 30,
        randomTimeoutEnabled: false,
        randomTimeoutMinMinutes: 20,
        randomTimeoutMaxMinutes: 45,
        requireStaffReview: false,
        label: '3rd violation: 30m timeout',
      },
      {
        violationNumber: 4,
        actions: ['delete_message', 'timeout', 'staff_review'],
        timeoutMinutes: 60,
        randomTimeoutEnabled: false,
        randomTimeoutMinMinutes: 60,
        randomTimeoutMaxMinutes: 180,
        requireStaffReview: true,
        label: '4th+ violation: 1h timeout & escalate to staff review',
      },
    ],
  }));
}
