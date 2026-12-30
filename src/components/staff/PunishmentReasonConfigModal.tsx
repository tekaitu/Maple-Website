import {useMemo, useState} from 'react';
import {
  ArrowDown,
  ArrowUp,
  Infinity as InfinityIcon,
  Plus,
  Repeat,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import {MapleSelect} from '../MapleSelect';
import {
  PLATFORM_ALLOWED_PUNISHMENT_TYPES,
  PUNISHMENT_PLATFORM_LABELS,
  PUNISHMENT_PLATFORM_ORDER,
  PUNISHMENT_TYPE_LABELS,
  type MaxOffenseMode,
  type MaxOffensePolicy,
  type PunishmentEscalationStep,
  type PunishmentPlatform,
  type PunishmentReasonDto,
  type PunishmentType,
} from '../../types/platform';

const TIMED_REQUIRED_TYPES = new Set<PunishmentType>(['temp_ban', 'temp_block', 'blacklist']);
const TIMED_OPTIONAL_TYPES = new Set<PunishmentType>(['mute']);
const MAX_MINUTES = 60 * 24 * 365 * 5;

const DURATION_PRESETS: {label: string; minutes: number}[] = [
  {label: '15m', minutes: 15},
  {label: '1h', minutes: 60},
  {label: '6h', minutes: 360},
  {label: '1d', minutes: 1440},
  {label: '7d', minutes: 10080},
  {label: '30d', minutes: 43200},
  {label: '90d', minutes: 129600},
];

const CAP_PRESETS: {label: string; minutes: number}[] = [
  {label: '7d', minutes: 10080},
  {label: '30d', minutes: 43200},
  {label: '90d', minutes: 129600},
  {label: '1y', minutes: 525600},
  {label: '5y', minutes: MAX_MINUTES},
];

const PLATFORM_SUBTITLES: Record<PunishmentPlatform, string> = {
  discord: 'Warn · Mute · Ban',
  account: 'Warn · Block',
  support: 'Temporary Blacklist',
};

const MODE_META: {
  mode: MaxOffenseMode;
  title: string;
  desc: string;
  icon: typeof Repeat;
}[] = [
  {
    mode: 'repeat_last',
    title: 'Repeat last tier',
    desc: 'Keep applying the final step for every extra offense.',
    icon: Repeat,
  },
  {
    mode: 'custom',
    title: 'Custom punishment',
    desc: 'Apply a specific action and duration once max is hit.',
    icon: SlidersHorizontal,
  },
  {
    mode: 'multiply_duration',
    title: 'Extend duration',
    desc: 'Multiply the final timed punishment each extra offense.',
    icon: TrendingUp,
  },
  {
    mode: 'reset_cycle',
    title: 'Reset to Offense #1',
    desc: 'Start the escalation ladder again from the first tier.',
    icon: RotateCcw,
  },
];

function formatDurationShort(mins: number | null | undefined): string {
  if (!mins || mins <= 0) return '';
  if (mins % 525600 === 0) return `${mins / 525600}y`;
  if (mins % 43200 === 0) return `${mins / 43200}mo`;
  if (mins % 1440 === 0) return `${mins / 1440}d`;
  if (mins % 60 === 0) return `${mins / 60}h`;
  return `${mins}m`;
}

function summarizeOverflowBadge(
  policy: MaxOffensePolicy | undefined,
  stepCount: number,
  steps: PunishmentEscalationStep[],
): string {
  const mode = policy?.mode ?? 'repeat_last';
  const lastStep = steps[steps.length - 1];
  if (mode === 'custom' && policy?.punishmentType) {
    const dur = formatDurationShort(policy.durationMinutes);
    return `After #${stepCount}: ${PUNISHMENT_TYPE_LABELS[policy.punishmentType]}${dur ? ` (${dur})` : ''}`;
  }
  if (mode === 'multiply_duration') {
    const mult = policy?.durationMultiplier ?? 2;
    const cap = formatDurationShort(policy?.maxDurationMinutes);
    return `After #${stepCount}: ×${mult}${cap ? ` cap ${cap}` : ''}`;
  }
  if (mode === 'reset_cycle') {
    return `After #${stepCount}: Reset to #1`;
  }
  if (!lastStep) return `After #${stepCount}: Repeat`;
  const lastDur = formatDurationShort(lastStep.durationMinutes);
  return `After #${stepCount}: Repeat ${PUNISHMENT_TYPE_LABELS[lastStep.punishmentType]}${lastDur ? ` (${lastDur})` : ''}`;
}

function previewOverflowOutcome(
  offenseNum: number,
  steps: PunishmentEscalationStep[],
  policy: MaxOffensePolicy,
): string {
  if (steps.length === 0) return '—';
  const last = steps[steps.length - 1];
  const extra = offenseNum - steps.length;
  if (policy.mode === 'custom' && policy.punishmentType) {
    const label = PUNISHMENT_TYPE_LABELS[policy.punishmentType];
    if (policy.durationMinutes && policy.durationMinutes > 0) {
      return `${label} (${formatDurationShort(policy.durationMinutes)})`;
    }
    if (policy.punishmentType === 'perm_ban' || policy.punishmentType === 'block') {
      return `${label} (Permanent)`;
    }
    return label;
  }
  if (policy.mode === 'multiply_duration') {
    if (last.durationMinutes && last.durationMinutes > 0) {
      const mult = policy.durationMultiplier && policy.durationMultiplier >= 1.1 ? policy.durationMultiplier : 2;
      const cap =
        policy.maxDurationMinutes && policy.maxDurationMinutes >= 1
          ? Math.min(policy.maxDurationMinutes, MAX_MINUTES)
          : MAX_MINUTES;
      const scaled = Math.min(cap, Math.max(1, Math.round(last.durationMinutes * Math.pow(mult, extra))));
      return `${PUNISHMENT_TYPE_LABELS[last.punishmentType]} (${formatDurationShort(scaled)})`;
    }
    return `${PUNISHMENT_TYPE_LABELS[last.punishmentType]} (no duration to extend)`;
  }
  if (policy.mode === 'reset_cycle') {
    const cycled = steps[(offenseNum - 1) % steps.length];
    const dur = formatDurationShort(cycled.durationMinutes);
    return `${PUNISHMENT_TYPE_LABELS[cycled.punishmentType]}${dur ? ` (${dur})` : ''} · Tier #${((offenseNum - 1) % steps.length) + 1}`;
  }
  const lastDur = formatDurationShort(last.durationMinutes);
  return `${PUNISHMENT_TYPE_LABELS[last.punishmentType]}${lastDur ? ` (${lastDur})` : ''}`;
}

export interface PunishmentReasonConfigModalProps {
  open: boolean;
  busy: boolean;
  platform: PunishmentPlatform;
  allReasons: PunishmentReasonDto[];
  editingReasonId: string | null;
  label: string;
  description: string;
  sortOrder: string;
  isActive: boolean;
  steps: PunishmentEscalationStep[];
  maxOffensePolicy: MaxOffensePolicy;
  error: string | null;
  onClose: () => void;
  onSelectPlatform: (platform: PunishmentPlatform) => void;
  onStartNew: (platform: PunishmentPlatform) => void;
  onEditReason: (reason: PunishmentReasonDto) => void;
  onDeleteReason: (reasonId: string) => void;
  onChangeLabel: (val: string) => void;
  onChangeDescription: (val: string) => void;
  onChangeSortOrder: (val: string) => void;
  onChangeActive: (val: boolean) => void;
  onChangeSteps: (updater: (prev: PunishmentEscalationStep[]) => PunishmentEscalationStep[]) => void;
  onChangeMaxOffensePolicy: (policy: MaxOffensePolicy) => void;
  onSubmit: (event: React.FormEvent) => void;
}

export function PunishmentReasonConfigModal({
  open,
  busy,
  platform,
  allReasons,
  editingReasonId,
  label,
  description,
  sortOrder,
  isActive,
  steps,
  maxOffensePolicy,
  error,
  onClose,
  onSelectPlatform,
  onStartNew,
  onEditReason,
  onDeleteReason,
  onChangeLabel,
  onChangeDescription,
  onChangeSortOrder,
  onChangeActive,
  onChangeSteps,
  onChangeMaxOffensePolicy,
  onSubmit,
}: PunishmentReasonConfigModalProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const platformCounts = useMemo(() => {
    const counts: Record<PunishmentPlatform, number> = {discord: 0, account: 0, support: 0};
    for (const r of allReasons) {
      if (r.platform in counts) counts[r.platform] += 1;
    }
    return counts;
  }, [allReasons]);

  const filteredReasons = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allReasons
      .filter((r) => r.platform === platform)
      .filter((r) => !q || r.label.toLowerCase().includes(q) || r.description.toLowerCase().includes(q));
  }, [allReasons, platform, searchQuery]);

  if (!open) return null;

  const allowedTypes = PLATFORM_ALLOWED_PUNISHMENT_TYPES[platform];
  const lastStep = steps[steps.length - 1];
  const lastStepIsTimed = Boolean(lastStep && lastStep.durationMinutes && lastStep.durationMinutes > 0);
  const customType: PunishmentType =
    maxOffensePolicy.punishmentType && allowedTypes.includes(maxOffensePolicy.punishmentType)
      ? maxOffensePolicy.punishmentType
      : allowedTypes[allowedTypes.length - 1] ?? allowedTypes[0];

  const handleModeChange = (nextMode: MaxOffenseMode) => {
    if (nextMode === 'repeat_last' || nextMode === 'reset_cycle') {
      onChangeMaxOffensePolicy({mode: nextMode});
      return;
    }
    if (nextMode === 'multiply_duration') {
      onChangeMaxOffensePolicy({
        mode: 'multiply_duration',
        durationMultiplier: maxOffensePolicy.durationMultiplier ?? 2,
        maxDurationMinutes: maxOffensePolicy.maxDurationMinutes ?? 129600,
      });
      return;
    }
    const defaultType = allowedTypes[allowedTypes.length - 1] ?? allowedTypes[0];
    onChangeMaxOffensePolicy({
      mode: 'custom',
      punishmentType: defaultType,
      durationMinutes: TIMED_REQUIRED_TYPES.has(defaultType)
        ? 43200
        : TIMED_OPTIONAL_TYPES.has(defaultType)
          ? 1440
          : null,
      label: maxOffensePolicy.label ?? '',
    });
  };

  const moveStep = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= steps.length) return;
    onChangeSteps((prev) => {
      const copy = [...prev];
      const temp = copy[index];
      copy[index] = copy[target];
      copy[target] = temp;
      return copy.map((s, idx) => ({...s, offenseNumber: idx + 1}));
    });
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/70 p-3 backdrop-blur-xs sm:p-5"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="reason-manager-dialog-title"
        className="flex h-[90vh] max-h-[880px] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-900/15 bg-white shadow-2xl dark:border-white/15 dark:bg-[#16161A]"
      >
        {/* Fixed Header */}
        <div className="flex shrink-0 items-center justify-between gap-4 border-b border-slate-900/10 bg-white px-6 py-4 dark:border-white/10 dark:bg-[#16161A]">
          <div>
            <h2
              id="reason-manager-dialog-title"
              className="font-display text-lg font-extrabold tracking-tight text-slate-950 dark:text-white"
            >
              Punishment Rules &amp; Escalation Board
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-[#A5A09B]">
              Define selectable reasons, step-by-step offense tiers, and what happens when a member reaches the max offense.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close reason manager"
            onClick={onClose}
            className="rounded-lg border border-slate-900/10 p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-white/10 dark:text-[#A5A09B] dark:hover:bg-[#232329] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Fixed Platform Switcher */}
        <div className="grid shrink-0 grid-cols-1 gap-2.5 border-b border-slate-900/10 bg-slate-50/70 px-6 py-3 sm:grid-cols-3 dark:border-white/10 dark:bg-[#111114]">
          {PUNISHMENT_PLATFORM_ORDER.map((plat) => {
            const active = platform === plat;
            return (
              <button
                key={plat}
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setConfirmDeleteId(null);
                  onSelectPlatform(plat);
                }}
                className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-left transition-colors ${
                  active
                    ? 'border-[#E25303] bg-[#E25303] text-white shadow-xs dark:border-white dark:bg-white dark:text-black'
                    : 'border-slate-900/10 bg-white text-slate-700 hover:border-slate-900/20 dark:border-white/10 dark:bg-[#19191D] dark:text-[#D2CCC6] dark:hover:border-white/25'
                }`}
              >
                <div>
                  <p className="text-xs font-bold leading-tight">{PUNISHMENT_PLATFORM_LABELS[plat]}</p>
                  <p
                    className={`mt-0.5 text-[11px] ${
                      active ? 'text-white/80 dark:text-black/65' : 'text-slate-500 dark:text-[#8E8983]'
                    }`}
                  >
                    {PLATFORM_SUBTITLES[plat]}
                  </p>
                </div>
                <span
                  className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-bold ${
                    active
                      ? 'bg-black/15 text-white dark:bg-black/10 dark:text-black'
                      : 'bg-slate-100 text-slate-600 dark:bg-[#232329] dark:text-[#A5A09B]'
                  }`}
                >
                  {platformCounts[plat]}
                </span>
              </button>
            );
          })}
        </div>

        {/* Main Split Body */}
        <form
          id="punishment-reason-config-form"
          onSubmit={onSubmit}
          className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12"
        >
          {/* Left Sidebar: Existing Reasons */}
          <div className="flex min-h-0 flex-col border-b border-slate-900/10 bg-slate-50/40 lg:col-span-4 lg:border-r lg:border-b-0 dark:border-white/10 dark:bg-[#121216]">
            <div className="shrink-0 space-y-2.5 border-b border-slate-900/10 p-4 dark:border-white/10">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-slate-950 dark:text-white">
                  {PUNISHMENT_PLATFORM_LABELS[platform]} Reasons
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDeleteId(null);
                    onStartNew(platform);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#E25303] px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#C74602] dark:bg-white dark:text-black dark:hover:bg-slate-200"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>New Reason</span>
                </button>
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter reasons..."
                  className="w-full rounded-lg border border-slate-900/12 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-950 placeholder:text-slate-400 focus:border-[#E25303] focus:outline-none dark:border-white/12 dark:bg-[#19191D] dark:text-white"
                />
              </div>
            </div>

            <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-4">
              {filteredReasons.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-900/15 px-4 py-8 text-center text-xs text-slate-500 dark:border-white/15 dark:text-[#8E8983]">
                  No reasons match your filter for {PUNISHMENT_PLATFORM_LABELS[platform]}.
                </div>
              ) : (
                filteredReasons.map((r) => {
                  const selected = editingReasonId === r.id;
                  const isConfirmingDelete = confirmDeleteId === r.id;
                  return (
                    <div
                      key={r.id}
                      className={`rounded-xl border p-3.5 transition-colors ${
                        selected
                          ? 'border-[#E25303] bg-[#FFF4EE] dark:border-[#F09A5A] dark:bg-[#28160C]'
                          : 'border-slate-900/10 bg-white hover:border-slate-900/20 dark:border-white/10 dark:bg-[#19191D] dark:hover:border-white/20'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteId(null);
                            onEditReason(r);
                          }}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="flex items-center gap-2">
                            <span
                              className={`h-2 w-2 shrink-0 rounded-full ${
                                r.isActive ? 'bg-emerald-500' : 'bg-slate-400'
                              }`}
                              title={r.isActive ? 'Active' : 'Inactive'}
                            />
                            <p className="truncate text-xs font-bold text-slate-950 dark:text-white">
                              {r.label}
                            </p>
                          </div>
                          {r.description && (
                            <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-slate-500 dark:text-[#9E9993]">
                              {r.description}
                            </p>
                          )}
                        </button>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteId(null);
                              onEditReason(r);
                            }}
                            className="rounded-md border border-slate-900/12 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-white/15 dark:bg-[#232329] dark:text-white dark:hover:bg-[#2C2C34]"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmDeleteId(isConfirmingDelete ? null : r.id)}
                            aria-label={`Delete ${r.label}`}
                            className="rounded-md border border-red-500/25 bg-red-50 p-1 text-red-600 hover:bg-red-100 dark:bg-red-950/40 dark:text-red-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {isConfirmingDelete && (
                        <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg border border-red-500/30 bg-red-50 px-2.5 py-2 text-[11px] dark:bg-red-950/45">
                          <span className="font-medium text-red-800 dark:text-red-200">Delete this reason?</span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded px-2 py-0.5 text-slate-700 hover:bg-white/70 dark:text-slate-200 dark:hover:bg-white/10"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setConfirmDeleteId(null);
                                onDeleteReason(r.id);
                              }}
                              className="rounded bg-red-600 px-2 py-0.5 font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="mt-2.5 flex flex-wrap gap-1">
                        {r.escalationSteps.map((st) => (
                          <span
                            key={st.offenseNumber}
                            className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-700 dark:bg-[#0E0E11] dark:text-[#D2CCC6]"
                          >
                            #{st.offenseNumber} {PUNISHMENT_TYPE_LABELS[st.punishmentType]}
                            {st.durationMinutes ? ` ${formatDurationShort(st.durationMinutes)}` : ''}
                          </span>
                        ))}
                      </div>
                      <p className="mt-2 inline-flex items-center gap-1 text-[10px] font-semibold text-[#C74602] dark:text-[#F09A5A]">
                        <InfinityIcon className="h-3 w-3" />
                        <span>
                          {summarizeOverflowBadge(r.maxOffensePolicy, r.escalationSteps.length, r.escalationSteps)}
                        </span>
                      </p>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Pane: Spacious Editor */}
          <div className="min-h-0 flex-1 overflow-y-auto bg-white p-6 lg:col-span-8 dark:bg-[#16161A]">
            <div className="mx-auto max-w-3xl space-y-6">
              {/* Banner */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-extrabold text-slate-950 dark:text-white">
                    {editingReasonId ? `Editing: ${label || 'Reason'}` : `New ${PUNISHMENT_PLATFORM_LABELS[platform]} Reason`}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-[#9E9993]">
                    Staff pick this reason and the server automatically calculates the matching tier.
                  </p>
                </div>
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 dark:border-white/12 dark:bg-[#1E1E24] dark:text-[#E5E0DA]">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => onChangeActive(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#E25303]"
                  />
                  <span>Active in staff form</span>
                </label>
              </div>

              {/* Section 1: Reason Details */}
              <div className="space-y-4 rounded-xl border border-slate-900/10 bg-slate-50/70 p-4 dark:border-white/10 dark:bg-[#1B1B20]">
                <p className="text-xs font-bold text-slate-950 dark:text-white">1. Reason Details</p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C5C0BA]">
                      Reason Name *
                    </label>
                    <input
                      required
                      type="text"
                      value={label}
                      onChange={(e) => onChangeLabel(e.target.value)}
                      placeholder="e.g. Spamming / Flooding"
                      className="w-full rounded-lg border border-slate-900/15 bg-white px-3 py-2 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#111114] dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C5C0BA]">
                      Sort Order
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={9999}
                      value={sortOrder}
                      onChange={(e) => onChangeSortOrder(e.target.value)}
                      className="w-full rounded-lg border border-slate-900/15 bg-white px-3 py-2 font-mono text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#111114] dark:text-white"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-700 dark:text-[#C5C0BA]">
                    Staff Guideline Description
                  </label>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => onChangeDescription(e.target.value)}
                    placeholder="Short note explaining when moderators should pick this reason..."
                    className="w-full rounded-lg border border-slate-900/15 bg-white px-3 py-2 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#111114] dark:text-white"
                  />
                </div>
              </div>

              {/* Section 2: Escalation Ladder */}
              <div className="space-y-3 rounded-xl border border-slate-900/10 bg-slate-50/70 p-4 dark:border-white/10 dark:bg-[#1B1B20]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-slate-950 dark:text-white">
                      2. Escalation Ladder ({steps.length} tier{steps.length === 1 ? '' : 's'})
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-[#9E9993]">
                      Each repeated offense for this reason advances one tier down the list.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const defaultType = allowedTypes[allowedTypes.length - 1] ?? allowedTypes[0];
                      onChangeSteps((prev) => [
                        ...prev,
                        {
                          offenseNumber: prev.length + 1,
                          punishmentType: defaultType,
                          durationMinutes: TIMED_REQUIRED_TYPES.has(defaultType) ? 1440 : null,
                          label: `Offense #${prev.length + 1}`,
                        },
                      ]);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-slate-800 dark:bg-white dark:text-black dark:hover:bg-slate-200"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add Tier</span>
                  </button>
                </div>

                <div className="space-y-2.5">
                  {steps.map((step, idx) => {
                    const isTimedReq = TIMED_REQUIRED_TYPES.has(step.punishmentType);
                    const isTimedOpt = TIMED_OPTIONAL_TYPES.has(step.punishmentType);
                    const showDuration = isTimedReq || isTimedOpt;
                    const isMaxStep = idx === steps.length - 1;
                    return (
                      <div
                        key={idx}
                        className="rounded-xl border border-slate-900/10 bg-white p-3.5 dark:border-white/10 dark:bg-[#111114]"
                      >
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
                          <div className="flex items-center gap-2 sm:col-span-2 sm:flex-col sm:items-start sm:gap-1">
                            <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                              Offense
                            </span>
                            <div className="flex items-center gap-1.5">
                              <span className="inline-flex h-8 min-w-[44px] items-center justify-center rounded-lg bg-[#FFF0E6] px-2 font-mono text-xs font-extrabold text-[#C74602] dark:bg-[#2E170B] dark:text-[#F09A5A]">
                                #{idx + 1}
                              </span>
                              {isMaxStep && (
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-slate-600 dark:bg-[#232329] dark:text-[#C5C0BA]">
                                  Max
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="sm:col-span-4">
                            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#9E9993]">
                              Punishment Action
                            </label>
                            <MapleSelect
                              size="sm"
                              aria-label={`Step ${idx + 1} punishment type`}
                              value={step.punishmentType}
                              onChange={(val) => {
                                const nextType = val as PunishmentType;
                                onChangeSteps((prev) =>
                                  prev.map((s, sIdx) =>
                                    sIdx === idx
                                      ? {
                                          ...s,
                                          punishmentType: nextType,
                                          durationMinutes: TIMED_REQUIRED_TYPES.has(nextType)
                                            ? s.durationMinutes && s.durationMinutes > 0
                                              ? s.durationMinutes
                                              : 1440
                                            : TIMED_OPTIONAL_TYPES.has(nextType)
                                              ? s.durationMinutes && s.durationMinutes > 0
                                                ? s.durationMinutes
                                                : 60
                                              : null,
                                        }
                                      : s,
                                  ),
                                );
                              }}
                              options={allowedTypes.map((t) => ({
                                value: t,
                                label: PUNISHMENT_TYPE_LABELS[t],
                              }))}
                            />
                          </div>

                          <div className="sm:col-span-4">
                            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#9E9993]">
                              Staff Label
                            </label>
                            <input
                              type="text"
                              value={step.label}
                              onChange={(e) => {
                                const lbl = e.target.value;
                                onChangeSteps((prev) =>
                                  prev.map((s, sIdx) => (sIdx === idx ? {...s, label: lbl} : s)),
                                );
                              }}
                              placeholder={`Offense #${idx + 1} label`}
                              className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                            />
                          </div>

                          <div className="flex items-center justify-end gap-1 sm:col-span-2">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveStep(idx, -1)}
                              aria-label={`Move tier ${idx + 1} up`}
                              className="rounded-lg border border-slate-900/10 p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:border-white/10 dark:text-[#A5A09B] dark:hover:bg-[#232329]"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === steps.length - 1}
                              onClick={() => moveStep(idx, 1)}
                              aria-label={`Move tier ${idx + 1} down`}
                              className="rounded-lg border border-slate-900/10 p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-30 dark:border-white/10 dark:text-[#A5A09B] dark:hover:bg-[#232329]"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                            {steps.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  onChangeSteps((prev) =>
                                    prev
                                      .filter((_, sIdx) => sIdx !== idx)
                                      .map((s, sIdx) => ({...s, offenseNumber: sIdx + 1})),
                                  )
                                }
                                aria-label={`Remove tier ${idx + 1}`}
                                className="rounded-lg border border-red-500/20 bg-red-50 p-1.5 text-red-600 hover:bg-red-100 dark:bg-red-950/40 dark:text-red-300"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {showDuration && (
                          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-900/8 pt-2.5 dark:border-white/8">
                            <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#9E9993]">
                              Duration (mins){isTimedReq ? ' *' : ''}
                            </span>
                            <input
                              type="number"
                              min={1}
                              max={MAX_MINUTES}
                              required={isTimedReq}
                              value={step.durationMinutes ?? (isTimedReq ? 1440 : 60)}
                              onChange={(e) => {
                                const mins = Math.max(
                                  1,
                                  Math.min(MAX_MINUTES, Number.parseInt(e.target.value || '60', 10) || 60),
                                );
                                onChangeSteps((prev) =>
                                  prev.map((s, sIdx) => (sIdx === idx ? {...s, durationMinutes: mins} : s)),
                                );
                              }}
                              className="w-24 rounded-lg border border-slate-900/12 bg-slate-50 px-2.5 py-1 font-mono text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                            />
                            <span className="font-mono text-[11px] font-semibold text-[#C74602] dark:text-[#F09A5A]">
                              = {formatDurationShort(step.durationMinutes ?? (isTimedReq ? 1440 : 60))}
                            </span>
                            <div className="flex flex-wrap items-center gap-1">
                              {DURATION_PRESETS.map((preset) => (
                                <button
                                  key={preset.label}
                                  type="button"
                                  onClick={() =>
                                    onChangeSteps((prev) =>
                                      prev.map((s, sIdx) =>
                                        sIdx === idx ? {...s, durationMinutes: preset.minutes} : s,
                                      ),
                                    )
                                  }
                                  className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold transition-colors ${
                                    step.durationMinutes === preset.minutes
                                      ? 'border-[#E25303] bg-[#E25303] text-white dark:border-white dark:bg-white dark:text-black'
                                      : 'border-slate-900/10 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-white/12 dark:bg-[#19191D] dark:text-[#BDB8B2] dark:hover:bg-[#232329]'
                                  }`}
                                >
                                  {preset.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Section 3: Max Offense Overflow Policy */}
              <div className="space-y-4 rounded-xl border border-amber-500/35 bg-amber-50/55 p-4 dark:border-amber-400/25 dark:bg-amber-950/20">
                <div>
                  <p className="text-xs font-bold text-slate-950 dark:text-white">
                    3. When Member Hits Max Offenses (Offense #{steps.length + 1} &amp; beyond)
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-600 dark:text-[#BDB8B2]">
                    Choose what happens automatically if a member already has {steps.length} offense{steps.length === 1 ? '' : 's'} for this exact reason and gets punished again.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {MODE_META.map(({mode, title, desc, icon: Icon}) => {
                    const selected = maxOffensePolicy.mode === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => handleModeChange(mode)}
                        className={`flex items-start gap-3 rounded-xl border p-3 text-left transition-colors ${
                          selected
                            ? 'border-[#E25303] bg-white shadow-xs ring-1 ring-[#E25303]/30 dark:border-[#F09A5A] dark:bg-[#1A1614] dark:ring-[#F09A5A]/30'
                            : 'border-slate-900/10 bg-white/75 hover:bg-white dark:border-white/10 dark:bg-[#141418]/80 dark:hover:bg-[#1A1A20]'
                        }`}
                      >
                        <span
                          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                            selected
                              ? 'bg-[#E25303] text-white dark:bg-[#F09A5A] dark:text-black'
                              : 'bg-slate-100 text-slate-600 dark:bg-[#232329] dark:text-[#A5A09B]'
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-950 dark:text-white">{title}</p>
                          <p className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-[#9E9993]">
                            {desc}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Custom Overflow Controls */}
                {maxOffensePolicy.mode === 'custom' && (
                  <div className="space-y-3 rounded-xl border border-slate-900/10 bg-white p-3.5 dark:border-white/10 dark:bg-[#111114]">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#9E9993]">
                          Overflow Punishment Action
                        </label>
                        <MapleSelect
                          size="sm"
                          aria-label="Max offense custom punishment type"
                          value={customType}
                          onChange={(val) => {
                            const nextType = val as PunishmentType;
                            onChangeMaxOffensePolicy({
                              ...maxOffensePolicy,
                              mode: 'custom',
                              punishmentType: nextType,
                              durationMinutes: TIMED_REQUIRED_TYPES.has(nextType)
                                ? maxOffensePolicy.durationMinutes && maxOffensePolicy.durationMinutes > 0
                                  ? maxOffensePolicy.durationMinutes
                                  : 43200
                                : TIMED_OPTIONAL_TYPES.has(nextType)
                                  ? maxOffensePolicy.durationMinutes && maxOffensePolicy.durationMinutes > 0
                                    ? maxOffensePolicy.durationMinutes
                                    : 1440
                                  : null,
                            });
                          }}
                          options={allowedTypes.map((t) => ({
                            value: t,
                            label: PUNISHMENT_TYPE_LABELS[t],
                          }))}
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#9E9993]">
                          Custom Overflow Label
                        </label>
                        <input
                          type="text"
                          value={maxOffensePolicy.label ?? ''}
                          onChange={(e) =>
                            onChangeMaxOffensePolicy({
                              ...maxOffensePolicy,
                              mode: 'custom',
                              punishmentType: customType,
                              label: e.target.value,
                            })
                          }
                          placeholder="e.g. Repeat Offender Permanent Ban"
                          className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                        />
                      </div>
                    </div>

                    {(TIMED_REQUIRED_TYPES.has(customType) || TIMED_OPTIONAL_TYPES.has(customType)) && (
                      <div className="flex flex-wrap items-center gap-2 border-t border-slate-900/8 pt-2.5 dark:border-white/8">
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#9E9993]">
                          Duration (mins){TIMED_REQUIRED_TYPES.has(customType) ? ' *' : ''}
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={MAX_MINUTES}
                          required={TIMED_REQUIRED_TYPES.has(customType)}
                          value={maxOffensePolicy.durationMinutes ?? (TIMED_REQUIRED_TYPES.has(customType) ? 43200 : 1440)}
                          onChange={(e) => {
                            const mins = Math.max(
                              1,
                              Math.min(MAX_MINUTES, Number.parseInt(e.target.value || '1440', 10) || 1440),
                            );
                            onChangeMaxOffensePolicy({
                              ...maxOffensePolicy,
                              mode: 'custom',
                              punishmentType: customType,
                              durationMinutes: mins,
                            });
                          }}
                          className="w-24 rounded-lg border border-slate-900/12 bg-slate-50 px-2.5 py-1 font-mono text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                        />
                        <span className="font-mono text-[11px] font-semibold text-[#C74602] dark:text-[#F09A5A]">
                          = {formatDurationShort(maxOffensePolicy.durationMinutes ?? 43200)}
                        </span>
                        <div className="flex flex-wrap items-center gap-1">
                          {CAP_PRESETS.map((preset) => (
                            <button
                              key={preset.label}
                              type="button"
                              onClick={() =>
                                onChangeMaxOffensePolicy({
                                  ...maxOffensePolicy,
                                  mode: 'custom',
                                  punishmentType: customType,
                                  durationMinutes: preset.minutes,
                                })
                              }
                              className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold transition-colors ${
                                maxOffensePolicy.durationMinutes === preset.minutes
                                  ? 'border-[#E25303] bg-[#E25303] text-white dark:border-white dark:bg-white dark:text-black'
                                  : 'border-slate-900/10 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-white/12 dark:bg-[#19191D] dark:text-[#BDB8B2]'
                              }`}
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {platform === 'support' && (
                      <p className="text-[11px] text-amber-800 dark:text-amber-300">
                        Support Center blacklists must always remain temporary (1 minute to 5 years).
                      </p>
                    )}
                  </div>
                )}

                {/* Multiply Duration Controls */}
                {maxOffensePolicy.mode === 'multiply_duration' && (
                  <div className="space-y-3 rounded-xl border border-slate-900/10 bg-white p-3.5 dark:border-white/10 dark:bg-[#111114]">
                    {!lastStepIsTimed && (
                      <div className="rounded-lg border border-amber-500/35 bg-amber-50 px-3 py-2 text-[11px] text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                        Your final tier ({lastStep ? PUNISHMENT_TYPE_LABELS[lastStep.punishmentType] : 'none'}) does not have a duration, so it will simply repeat. Choose a timed final tier to multiply duration.
                      </div>
                    )}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#9E9993]">
                          Duration Multiplier per Extra Offense
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            step="0.5"
                            min={1.1}
                            max={10}
                            value={maxOffensePolicy.durationMultiplier ?? 2}
                            onChange={(e) => {
                              const raw = Number.parseFloat(e.target.value || '2');
                              const mult = Number.isFinite(raw) ? Math.min(10, Math.max(1.1, raw)) : 2;
                              onChangeMaxOffensePolicy({
                                ...maxOffensePolicy,
                                mode: 'multiply_duration',
                                durationMultiplier: mult,
                              });
                            }}
                            className="w-24 rounded-lg border border-slate-900/12 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                          />
                          {[1.5, 2, 3].map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() =>
                                onChangeMaxOffensePolicy({
                                  ...maxOffensePolicy,
                                  mode: 'multiply_duration',
                                  durationMultiplier: m,
                                })
                              }
                              className={`rounded-md border px-2 py-1 font-mono text-[10px] font-bold ${
                                (maxOffensePolicy.durationMultiplier ?? 2) === m
                                  ? 'border-[#E25303] bg-[#E25303] text-white dark:border-white dark:bg-white dark:text-black'
                                  : 'border-slate-900/10 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-white/12 dark:bg-[#19191D] dark:text-[#BDB8B2]'
                              }`}
                            >
                              {m}×
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#9E9993]">
                          Maximum Duration Cap (mins)
                        </label>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <input
                            type="number"
                            min={1}
                            max={MAX_MINUTES}
                            value={maxOffensePolicy.maxDurationMinutes ?? 129600}
                            onChange={(e) => {
                              const mins = Math.max(
                                1,
                                Math.min(MAX_MINUTES, Number.parseInt(e.target.value || '129600', 10) || 129600),
                              );
                              onChangeMaxOffensePolicy({
                                ...maxOffensePolicy,
                                mode: 'multiply_duration',
                                maxDurationMinutes: mins,
                              });
                            }}
                            className="w-24 rounded-lg border border-slate-900/12 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#19191D] dark:text-white"
                          />
                          {CAP_PRESETS.map((preset) => (
                            <button
                              key={preset.label}
                              type="button"
                              onClick={() =>
                                onChangeMaxOffensePolicy({
                                  ...maxOffensePolicy,
                                  mode: 'multiply_duration',
                                  maxDurationMinutes: preset.minutes,
                                })
                              }
                              className={`rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                                maxOffensePolicy.maxDurationMinutes === preset.minutes
                                  ? 'border-[#E25303] bg-[#E25303] text-white dark:border-white dark:bg-white dark:text-black'
                                  : 'border-slate-900/10 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-white/12 dark:bg-[#19191D] dark:text-[#BDB8B2]'
                              }`}
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Live Beyond-Max Preview */}
                <div className="rounded-lg border border-slate-900/10 bg-white/90 px-3.5 py-2.5 dark:border-white/10 dark:bg-[#111114]">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-[#9E9993]">
                    Preview Past Max Offenses
                  </p>
                  <div className="mt-1.5 flex flex-wrap gap-2">
                    {[steps.length + 1, steps.length + 2, steps.length + 3].map((num) => (
                      <span
                        key={num}
                        className="rounded-md bg-slate-100 px-2 py-1 font-mono text-[11px] text-slate-800 dark:bg-[#1B1B22] dark:text-[#E5E0DA]"
                      >
                        <strong className="text-[#C74602] dark:text-[#F09A5A]">#{num}:</strong>{' '}
                        {previewOverflowOutcome(num, steps, maxOffensePolicy)}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </form>

        {/* Fixed Sticky Footer */}
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-900/10 bg-slate-50/90 px-6 py-3.5 dark:border-white/10 dark:bg-[#121216]">
          <div className="min-w-0 flex-1">
            {error ? (
              <p className="rounded-lg border border-red-500/30 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 dark:bg-red-950/45 dark:text-red-300">
                {error}
              </p>
            ) : (
              <p className="text-[11px] text-slate-500 dark:text-[#9E9993]">
                Changes take effect immediately for all moderators issuing punishments on {PUNISHMENT_PLATFORM_LABELS[platform]}.
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {editingReasonId && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onStartNew(platform)}
                className="rounded-lg border border-slate-900/15 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-white/15 dark:bg-[#1E1E24] dark:text-white dark:hover:bg-[#282830]"
              >
                New Reason
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="rounded-lg border border-slate-900/15 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-white/15 dark:bg-[#1E1E24] dark:text-white dark:hover:bg-[#282830]"
            >
              Close
            </button>
            <button
              type="submit"
              form="punishment-reason-config-form"
              disabled={busy}
              className="rounded-lg bg-[#E25303] px-5 py-2 text-xs font-bold text-white transition-colors hover:bg-[#C74602] disabled:opacity-50 dark:bg-white dark:text-black dark:hover:bg-slate-200"
            >
              {busy ? 'Saving...' : editingReasonId ? 'Save Changes' : 'Create Reason'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
