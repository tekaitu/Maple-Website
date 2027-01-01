import {useState} from 'react';
import {
  formatDurationLabel,
  type EscalationPolicyDto,
  type IncidentActionKey,
  type ModerationCaseDto,
  type ModerationCaseNoteDto,
  type ModerationFilterRuleDto,
  type ModerationGuildConfig,
  type ModerationPermission,
  type ModerationRoleKey,
} from '../../../../shared/moderation';

export interface ModerationActorSummary {
  userId: string;
  handle: string;
  roleKey: ModerationRoleKey;
  discordUserId: string | null;
  isOwner: boolean;
  permissions: ModerationPermission[];
}

export interface ModerationBotStatus {
  botTokenConfigured: boolean;
  publicKeyConfigured: boolean;
  botSecretConfigured: boolean;
  guildIdConfigured: boolean;
  testGuildIdConfigured?: boolean;
  moderationDryRun?: boolean;
  interactionsConfigured: boolean;
}

export interface ModerationAnalyticsData {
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

export interface ModerationOverviewResponse {
  guildId: string;
  actor: ModerationActorSummary;
  botStatus: ModerationBotStatus;
  config: ModerationGuildConfig;
  analytics7d: ModerationAnalyticsData;
  recentCases: ModerationCaseDto[];
  queueCounts: {
    openCases: number;
    escalatedCases: number;
    openReports: number;
    pendingAppeals: number;
    pendingSuggestions: number;
    autoRoleFailures: number;
  };
}

export interface AutoRoleLogItem {
  id: string;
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

export interface ConfigAuditLogItem {
  id: string;
  actorHandle: string;
  entityType: string;
  entityId: string | null;
  changeSummary: string;
  previousValue: unknown;
  newValue: unknown;
  createdAtIso: string;
}

export interface WorkflowsPayload {
  suggestions: Array<{
    id: string;
    authorDiscordId: string;
    authorUsername: string;
    title: string;
    content: string;
    status: string;
    staffResponse: string | null;
    reviewedByHandle: string | null;
    createdAtIso: string;
  }>;
  reports: Array<{
    id: string;
    source?: string;
    reporterDiscordId: string;
    reporterUsername: string;
    targetDiscordId: string;
    targetUsername: string;
    channelId: string | null;
    channelName?: string | null;
    messageId?: string | null;
    messageContent?: string | null;
    messageTimestampIso?: string | null;
    linkedUserId?: string | null;
    linkedMinecraftUuid?: string | null;
    linkedMinecraftUsername?: string | null;
    reason: string;
    evidenceText: string | null;
    hasEvidenceImage?: boolean;
    evidenceImageUrl?: string | null;
    evidenceImageName?: string | null;
    evidenceImageMime?: string | null;
    status: string;
    resolutionType?: string | null;
    linkedCaseId: string | null;
    linkedPunishmentId?: string | null;
    linkedPunishmentCode?: string | null;
    reviewedByHandle: string | null;
    reviewedAtIso?: string | null;
    resolutionNote: string | null;
    createdAtIso: string;
  }>;
  appeals: Array<{
    id: string;
    caseId: string | null;
    memberDiscordId: string;
    memberUsername: string;
    appealText: string;
    status: string;
    reviewedByHandle: string | null;
    decisionNote: string | null;
    createdAtIso: string;
  }>;
  announcements: Array<{
    id: string;
    title: string;
    channelId: string;
    messageContent: string;
    useEmbed: boolean;
    embedColor: string;
    scheduledForIso: string | null;
    repeatIntervalMinutes: number | null;
    enabled: boolean;
    status: string;
    createdByHandle: string | null;
    createdAtIso: string;
  }>;
  restrictions: Array<{
    id: string;
    channelId: string;
    channelName: string | null;
    restrictionType: string;
    slowmodeSeconds: number;
    reason: string;
    appliedByHandle: string;
    expiresAtIso: string | null;
    status: string;
    createdAtIso: string;
  }>;
}

export type ModerationTabId =
  | 'overview'
  | 'reports'
  | 'filters'
  | 'escalations'
  | 'protections'
  | 'cases'
  | 'analytics'
  | 'workflows'
  | 'permissions';

export function hasModPerm(actor: ModerationActorSummary | null, perm: ModerationPermission): boolean {
  if (!actor) return false;
  return actor.isOwner || actor.permissions.includes(perm);
}

export function ModToggle({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus:outline-none disabled:cursor-not-allowed disabled:opacity-50 ${
        checked
          ? 'border-[#E25303] bg-[#E25303] dark:border-[#F09A5A] dark:bg-[#F09A5A]'
          : 'border-slate-300 bg-slate-200 dark:border-white/20 dark:bg-white/10'
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform dark:bg-[#111114] ${
          checked ? 'translate-x-4.5' : 'translate-x-0.5'
        }`}
      />
    </button>
  );
}

export function CsvListInput({
  label,
  value,
  onChange,
  placeholder,
  helpText,
}: {
  label: string;
  value: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  helpText?: string;
}) {
  const [draft, setDraft] = useState(value.join(', '));
  return (
    <div className="space-y-1">
      <label className="block text-[11px] font-semibold text-slate-700 dark:text-[#D2CCC6]">
        {label}
      </label>
      <input
        type="text"
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          onChange(
            e.target.value
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
          );
        }}
        placeholder={placeholder}
        className="w-full rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 font-mono text-[11.5px] text-slate-900 focus:border-[#E25303] focus:outline-none dark:border-white/12 dark:bg-[#141416] dark:text-white"
      />
      {helpText && <p className="text-[10.5px] text-slate-500 dark:text-[#8E8780]">{helpText}</p>}
    </div>
  );
}

export function caseStatusBadgeClass(status: string): string {
  switch (status) {
    case 'open':
      return 'bg-orange-500/12 text-[#B84100] border-orange-500/25 dark:text-[#F09A5A]';
    case 'escalated':
      return 'bg-amber-500/12 text-amber-800 border-amber-500/30 dark:text-amber-300';
    case 'actioned':
      return 'bg-red-500/12 text-red-700 border-red-500/25 dark:text-red-300';
    case 'resolved':
      return 'bg-emerald-500/12 text-emerald-700 border-emerald-500/25 dark:text-emerald-300';
    case 'reversed':
      return 'bg-sky-500/12 text-sky-700 border-sky-500/25 dark:text-sky-300';
    case 'appealed':
      return 'bg-indigo-500/12 text-indigo-700 border-indigo-500/25 dark:text-indigo-300';
    default:
      return 'bg-slate-500/10 text-slate-700 border-slate-500/20 dark:text-slate-300';
  }
}

export function DiscordIncidentEmbedPreview({
  caseRecord,
  busy,
  onAction,
  canTimeout,
  canKick,
  canBan,
  canEscalate,
  canDismiss,
}: {
  caseRecord: ModerationCaseDto;
  busy?: boolean;
  onAction?: (action: IncidentActionKey, customMinutes?: number) => void;
  canTimeout?: boolean;
  canKick?: boolean;
  canBan?: boolean;
  canEscalate?: boolean;
  canDismiss?: boolean;
}) {
  const [customMins, setCustomMins] = useState('30');
  const [showCustom, setShowCustom] = useState(false);
  const [confirmDestructive, setConfirmDestructive] = useState<'confirm_kick' | 'confirm_ban' | null>(null);

  const isClosed =
    caseRecord.status === 'resolved' ||
    caseRecord.status === 'dismissed' ||
    caseRecord.status === 'reversed';

  const borderHex =
    caseRecord.status === 'resolved'
      ? '#10B981'
      : caseRecord.status === 'actioned'
        ? '#EF4444'
        : caseRecord.status === 'escalated'
          ? '#F59E0B'
          : caseRecord.status === 'dismissed'
            ? '#64748B'
            : '#E25303';

  return (
    <div className="rounded-xl bg-[#2B2D31] p-4 text-[#DBDEE1] shadow-sm">
      <div className="mb-2 flex items-center gap-2 text-[11px] text-[#949BA4]">
        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#E25303] text-[10px] font-bold text-white">
          M
        </span>
        <span className="font-semibold text-white">Maple Bot</span>
        <span className="rounded bg-[#5865F2] px-1 py-0.5 text-[9px] font-bold uppercase text-white">
          App
        </span>
        <span className="font-mono text-[10px]">
          {new Date(caseRecord.createdAtIso).toLocaleString()}
        </span>
      </div>

      <div
        className="rounded-md bg-[#313338] p-3.5"
        style={{borderLeft: `4px solid ${borderHex}`}}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[13px] font-bold text-white">
              Maple Moderation · {caseRecord.category.replace(/_/g, ' ')} ({caseRecord.caseCode})
            </p>
            <div className="mt-2.5 grid grid-cols-1 gap-2.5 text-[11.5px] sm:grid-cols-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-[#949BA4]">Member</p>
                <p className="font-medium text-[#F2F3F5]">{caseRecord.memberDisplayName}</p>
                <p className="font-mono text-[10.5px] text-[#B5BAC1]">
                  @{caseRecord.memberUsername} · {caseRecord.memberId}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-[#949BA4]">Channel</p>
                <p className="text-[#00A8FC]">
                  #{caseRecord.channelName || caseRecord.channelId || 'unknown'}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-[#949BA4]">Status</p>
                <p className="font-bold uppercase text-white">{caseRecord.status}</p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-[#949BA4]">
                  Category / Rule
                </p>
                <p className="font-mono text-[11px] text-[#F2F3F5]">
                  {caseRecord.category}
                  {caseRecord.ruleLabel ? ` · ${caseRecord.ruleLabel}` : ''}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-[#949BA4]">Case Ref</p>
                <p className="font-mono text-[11px] text-[#F2F3F5]">{caseRecord.caseCode}</p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-[#949BA4]">
                  Moderator / Source
                </p>
                <p className="text-[#F2F3F5]">
                  {caseRecord.moderatorHandle}{' '}
                  <span className="text-[#949BA4]">({caseRecord.source})</span>
                </p>
              </div>
            </div>
          </div>
          {caseRecord.memberAvatarUrl ? (
            <img
              src={caseRecord.memberAvatarUrl}
              alt={caseRecord.memberUsername}
              className="h-11 w-11 shrink-0 rounded-full object-cover"
            />
          ) : (
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#4E5058] text-sm font-bold text-white">
              {(caseRecord.memberDisplayName || 'M').slice(0, 1).toUpperCase()}
            </div>
          )}
        </div>

        <div className="mt-3">
          <p className="text-[10px] font-bold uppercase tracking-wide text-[#949BA4]">
            Detection Reason
          </p>
          <p className="mt-0.5 text-[12px] text-[#F2F3F5]">
            {caseRecord.reason}
            {caseRecord.timeoutDurationMinutes ? (
              <span className="ml-1.5 text-[#F09A5A]">
                ({formatDurationLabel(caseRecord.timeoutDurationMinutes)}
                {caseRecord.timeoutRandomizedMin && caseRecord.timeoutRandomizedMax
                  ? ` selected in ${formatDurationLabel(caseRecord.timeoutRandomizedMin)}–${formatDurationLabel(caseRecord.timeoutRandomizedMax)}`
                  : ''}
                )
              </span>
            ) : null}
          </p>
        </div>

        {caseRecord.originalMessage && (
          <div className="mt-2.5">
            <p className="text-[10px] font-bold uppercase tracking-wide text-[#949BA4]">
              Original Message / Event
            </p>
            <pre className="mt-1 overflow-x-auto whitespace-pre-wrap rounded bg-[#1E1F22] p-2.5 font-mono text-[11px] text-[#DBDEE1]">
              {caseRecord.originalMessage}
            </pre>
          </div>
        )}

        <div className="mt-2.5">
          <p className="text-[10px] font-bold uppercase tracking-wide text-[#949BA4]">
            Actions Performed
          </p>
          <ul className="mt-1 space-y-0.5 text-[11.5px] text-[#DBDEE1]">
            {(caseRecord.actionsPerformed.length > 0
              ? caseRecord.actionsPerformed
              : [caseRecord.actionTaken]
            ).map((a, i) => (
              <li key={i}>• {a}</li>
            ))}
          </ul>
        </div>

        <p className="mt-3 border-t border-white/10 pt-2 text-[10px] text-[#949BA4]">
          Maple Bot Moderation · Case {caseRecord.caseCode} · v{caseRecord.version}
        </p>
      </div>

      {onAction && !isClosed && (
        <div className="mt-3 space-y-2">
          {confirmDestructive ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-500/40 bg-red-950/50 px-3 py-2">
              <span className="text-xs font-semibold text-red-200">
                Confirm permanent{' '}
                {confirmDestructive === 'confirm_ban' ? 'Ban' : 'Kick'} for{' '}
                {caseRecord.memberDisplayName}?
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    onAction(confirmDestructive);
                    setConfirmDestructive(null);
                  }}
                  className="rounded bg-[#DA373C] px-3 py-1 text-xs font-semibold text-white hover:bg-[#A12828] disabled:opacity-50"
                >
                  {confirmDestructive === 'confirm_ban' ? 'Confirm Ban' : 'Confirm Kick'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDestructive(null)}
                  className="rounded bg-[#4E5058] px-3 py-1 text-xs font-semibold text-white hover:bg-[#6D6F78]"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={busy || !canTimeout}
                  onClick={() => onAction('timeout_5m')}
                  className="rounded bg-[#4E5058] px-2.5 py-1.5 text-[11.5px] font-semibold text-white hover:bg-[#6D6F78] disabled:opacity-40"
                >
                  Timeout 5m
                </button>
                <button
                  type="button"
                  disabled={busy || !canTimeout}
                  onClick={() => onAction('timeout_1h')}
                  className="rounded bg-[#4E5058] px-2.5 py-1.5 text-[11.5px] font-semibold text-white hover:bg-[#6D6F78] disabled:opacity-40"
                >
                  Timeout 1h
                </button>
                <button
                  type="button"
                  disabled={busy || !canTimeout}
                  onClick={() => onAction('timeout_24h')}
                  className="rounded bg-[#4E5058] px-2.5 py-1.5 text-[11.5px] font-semibold text-white hover:bg-[#6D6F78] disabled:opacity-40"
                >
                  Timeout 24h
                </button>
                <button
                  type="button"
                  disabled={busy || !canTimeout}
                  onClick={() => setShowCustom((v) => !v)}
                  className="rounded bg-[#4E5058] px-2.5 py-1.5 text-[11.5px] font-semibold text-white hover:bg-[#6D6F78] disabled:opacity-40"
                >
                  Custom Timeout
                </button>
              </div>
              {showCustom && (
                <div className="flex items-center gap-2 rounded bg-[#1E1F22] p-2">
                  <input
                    type="number"
                    min={1}
                    max={40320}
                    value={customMins}
                    onChange={(e) => setCustomMins(e.target.value)}
                    className="w-24 rounded border border-white/15 bg-[#313338] px-2 py-1 font-mono text-xs text-white"
                  />
                  <span className="text-[11px] text-[#949BA4]">minutes</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      const mins = Number.parseInt(customMins, 10);
                      if (Number.isFinite(mins) && mins >= 1) {
                        onAction('timeout_custom', mins);
                        setShowCustom(false);
                      }
                    }}
                    className="rounded bg-[#5865F2] px-2.5 py-1 text-[11px] font-semibold text-white"
                  >
                    Apply
                  </button>
                </div>
              )}
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={busy || !canKick}
                  onClick={() => setConfirmDestructive('confirm_kick')}
                  className="rounded bg-[#DA373C] px-2.5 py-1.5 text-[11.5px] font-semibold text-white hover:bg-[#A12828] disabled:opacity-40"
                >
                  Kick
                </button>
                <button
                  type="button"
                  disabled={busy || !canBan}
                  onClick={() => setConfirmDestructive('confirm_ban')}
                  className="rounded bg-[#DA373C] px-2.5 py-1.5 text-[11.5px] font-semibold text-white hover:bg-[#A12828] disabled:opacity-40"
                >
                  Ban
                </button>
                <button
                  type="button"
                  disabled={busy || !canEscalate}
                  onClick={() => onAction('escalate')}
                  className="rounded bg-[#5865F2] px-2.5 py-1.5 text-[11.5px] font-semibold text-white hover:bg-[#4752C4] disabled:opacity-40"
                >
                  Escalate
                </button>
                <button
                  type="button"
                  disabled={busy || !canDismiss}
                  onClick={() => onAction('dismiss')}
                  className="rounded bg-[#248046] px-2.5 py-1.5 text-[11.5px] font-semibold text-white hover:bg-[#1A6334] disabled:opacity-40"
                >
                  Dismiss
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export type {
  EscalationPolicyDto,
  ModerationCaseDto,
  ModerationCaseNoteDto,
  ModerationFilterRuleDto,
  ModerationGuildConfig,
};
