import {FormEvent, useCallback, useEffect, useState} from 'react';
import {
  Ban,
  CheckSquare,
  Edit3,
  Eye,
  EyeOff,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  UserX,
  X,
} from 'lucide-react';
import {ECOSYSTEM_FEATURE_KEY_SET} from '../../../shared/ecosystemFeatures';
import {mapleApiRequest, usePlatform} from '../../context/PlatformContext';
import type {
  FeatureFlagKind,
  MapleUserRole,
  PlatformFeatureFlagDto,
} from '../../types/platform';
import {MapleSelect} from '../MapleSelect';

interface DailyRewardBlacklistEntry {
  userId: string;
  mapleId: string | null;
  username: string;
  email: string | null;
  minecraftUsername: string | null;
  reason: string;
  createdByHandle: string | null;
  createdAtIso: string;
}

const FEATURE_KIND_OPTIONS: ReadonlyArray<{value: FeatureFlagKind; label: string; description: string}> = [
  {
    value: 'section',
    label: 'Website Section',
    description: 'Controls visibility of a page or navigation section.',
  },
  {
    value: 'feature',
    label: 'Platform Feature',
    description: 'Controls an interactive capability across Maple.',
  },
];

interface StaffFeaturesSectionProps {
  actorRole: MapleUserRole;
  onFeedback: (feedback: {ok: boolean; text: string} | null) => void;
}

export function StaffFeaturesSection({actorRole, onFeedback}: StaffFeaturesSectionProps) {
  const {refreshSession} = usePlatform();
  const [activeTab, setActiveTab] = useState<'features' | 'blacklist'>('features');
  const [features, setFeatures] = useState<PlatformFeatureFlagDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  // Daily rewards blacklist state
  const [blacklist, setBlacklist] = useState<DailyRewardBlacklistEntry[]>([]);
  const [blacklistLoading, setBlacklistLoading] = useState(true);
  const [blacklistQuery, setBlacklistQuery] = useState('');
  const [blacklistReason, setBlacklistReason] = useState('');
  const [blacklistSubmitting, setBlacklistSubmitting] = useState(false);
  const [blacklistBusyUserId, setBlacklistBusyUserId] = useState<string | null>(null);

  const [kindFilter, setKindFilter] = useState<'all' | FeatureFlagKind>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);

  // Create / Edit modal state
  const [showForm, setShowForm] = useState(false);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [keyInput, setKeyInput] = useState('');
  const [labelInput, setLabelInput] = useState('');
  const [buttonLabelInput, setButtonLabelInput] = useState('');
  const [descriptionInput, setDescriptionInput] = useState('');
  const [targetPathInput, setTargetPathInput] = useState('/store');
  const [kindInput, setKindInput] = useState<FeatureFlagKind>('section');
  const [sortOrderInput, setSortOrderInput] = useState('50');
  const [isBetaInput, setIsBetaInput] = useState(true);
  const [isEnabledInput, setIsEnabledInput] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const canEdit = actorRole === 'admin' || actorRole === 'staff';

  const loadFeatures = useCallback(async () => {
    setLoading(true);
    try {
      const res = await mapleApiRequest<{features?: PlatformFeatureFlagDto[]}>(
        '/api/v1/staff/features',
      );
      if (res.ok && Array.isArray(res.data.features)) {
        setFeatures(res.data.features);
      } else {
        onFeedback({
          ok: false,
          text: res.data.error ?? 'Unable to load website sections and feature flags.',
        });
      }
    } finally {
      setLoading(false);
    }
  }, [onFeedback]);

  const loadBlacklist = useCallback(async () => {
    setBlacklistLoading(true);
    try {
      const res = await mapleApiRequest<{entries?: DailyRewardBlacklistEntry[]}>(
        '/api/v1/staff/rewards/blacklist',
      );
      if (res.ok && Array.isArray(res.data.entries)) {
        setBlacklist(res.data.entries);
      } else {
        onFeedback({
          ok: false,
          text: res.data.error ?? 'Unable to load daily rewards blacklist.',
        });
      }
    } finally {
      setBlacklistLoading(false);
    }
  }, [onFeedback]);

  useEffect(() => {
    void loadFeatures();
    void loadBlacklist();
  }, [loadFeatures, loadBlacklist]);

  const handleAddBlacklist = async (event: FormEvent) => {
    event.preventDefault();
    if (!canEdit || !blacklistQuery.trim()) return;
    setBlacklistSubmitting(true);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{entry?: DailyRewardBlacklistEntry}>(
        '/api/v1/staff/rewards/blacklist',
        {
          method: 'POST',
          body: JSON.stringify({
            query: blacklistQuery.trim(),
            reason: blacklistReason.trim(),
          }),
        },
      );
      if (!res.ok || !res.data.entry) {
        onFeedback({
          ok: false,
          text: res.data.error ?? 'Unable to blacklist player from daily rewards.',
        });
        return;
      }
      const entry = res.data.entry;
      setBlacklist((prev) => [entry, ...prev.filter((item) => item.userId !== entry.userId)]);
      setBlacklistQuery('');
      setBlacklistReason('');
      onFeedback({
        ok: true,
        text: `Blacklisted ${entry.username}${entry.mapleId ? ` (${entry.mapleId})` : ''} from daily rewards.`,
      });
    } finally {
      setBlacklistSubmitting(false);
    }
  };

  const handleRemoveBlacklist = async (entry: DailyRewardBlacklistEntry) => {
    if (!canEdit) return;
    setBlacklistBusyUserId(entry.userId);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{ok?: boolean}>(
        `/api/v1/staff/rewards/blacklist/${encodeURIComponent(entry.userId)}`,
        {method: 'DELETE'},
      );
      if (!res.ok) {
        onFeedback({
          ok: false,
          text: res.data.error ?? 'Unable to remove player from daily rewards blacklist.',
        });
        return;
      }
      setBlacklist((prev) => prev.filter((item) => item.userId !== entry.userId));
      onFeedback({
        ok: true,
        text: `Removed ${entry.username} from the daily rewards blacklist.`,
      });
    } finally {
      setBlacklistBusyUserId(null);
    }
  };

  const resetForm = () => {
    setEditingKey(null);
    setKeyInput('');
    setLabelInput('');
    setButtonLabelInput('');
    setDescriptionInput('');
    setTargetPathInput('/store');
    setKindInput('section');
    setSortOrderInput('50');
    setIsBetaInput(true);
    setIsEnabledInput(false);
  };

  const startCreate = () => {
    resetForm();
    setShowForm(true);
  };

  const startEdit = (flag: PlatformFeatureFlagDto) => {
    setEditingKey(flag.key);
    setKeyInput(flag.key);
    setLabelInput(flag.label);
    setButtonLabelInput(flag.buttonLabel);
    setDescriptionInput(flag.description);
    setTargetPathInput(flag.targetPath);
    setKindInput(flag.kind);
    setSortOrderInput(String(flag.sortOrder));
    setIsBetaInput(flag.isBeta);
    setIsEnabledInput(flag.isEnabled);
    setShowForm(true);
  };

  const handleSubmitForm = async (event: FormEvent) => {
    event.preventDefault();
    if (!canEdit) return;
    setSubmitting(true);
    onFeedback(null);
    try {
      const sortOrderNum = Number.parseInt(sortOrderInput, 10);
      const payload = {
        ...(editingKey ? {} : {key: keyInput.trim() || undefined}),
        label: labelInput.trim(),
        buttonLabel: buttonLabelInput.trim() || labelInput.trim(),
        description: descriptionInput.trim(),
        targetPath: targetPathInput.trim() || '/store',
        kind: kindInput,
        sortOrder: Number.isFinite(sortOrderNum) ? sortOrderNum : 50,
        isBeta: isBetaInput,
        isEnabled: isEnabledInput,
      };

      const res = editingKey
        ? await mapleApiRequest<{feature?: PlatformFeatureFlagDto}>(
            `/api/v1/staff/features/${encodeURIComponent(editingKey)}`,
            {method: 'PATCH', body: JSON.stringify(payload)},
          )
        : await mapleApiRequest<{feature?: PlatformFeatureFlagDto}>('/api/v1/staff/features', {
            method: 'POST',
            body: JSON.stringify(payload),
          });

      if (!res.ok || !res.data.feature) {
        onFeedback({
          ok: false,
          text: res.data.error ?? 'Could not save feature flag.',
        });
        return;
      }

      onFeedback({
        ok: true,
        text: editingKey
          ? `Updated "${res.data.feature.label}".`
          : `Created feature flag "${res.data.feature.label}".`,
      });
      setShowForm(false);
      resetForm();
      await Promise.all([loadFeatures(), refreshSession()]);
    } finally {
      setSubmitting(false);
    }
  };

  const handlePatchFlag = async (
    flag: PlatformFeatureFlagDto,
    patch: {isEnabled?: boolean; isBeta?: boolean},
  ) => {
    if (!canEdit) return;
    setBusyKey(flag.key);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{feature?: PlatformFeatureFlagDto}>(
        `/api/v1/staff/features/${encodeURIComponent(flag.key)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(patch),
        },
      );
      if (!res.ok || !res.data.feature) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not update feature state.'});
        return;
      }
      setFeatures((prev) =>
        prev.map((item) => (item.key === flag.key ? res.data.feature! : item)),
      );
      onFeedback({
        ok: true,
        text: `Updated "${res.data.feature.label}" (${res.data.feature.isEnabled ? 'Enabled' : 'Disabled'}${res.data.feature.isBeta ? ' · Beta' : ''}).`,
      });
      await refreshSession();
    } finally {
      setBusyKey(null);
    }
  };

  const handleBulkPatch = async (patch: {isEnabled?: boolean; isBeta?: boolean}) => {
    if (!canEdit || selectedKeys.length === 0) return;
    setBulkBusy(true);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{features?: PlatformFeatureFlagDto[]}>(
        '/api/v1/staff/features/bulk',
        {
          method: 'PATCH',
          body: JSON.stringify({keys: selectedKeys, ...patch}),
        },
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Bulk update failed.'});
        return;
      }
      onFeedback({
        ok: true,
        text: `Updated ${selectedKeys.length} selected feature flag(s).`,
      });
      setSelectedKeys([]);
      await Promise.all([loadFeatures(), refreshSession()]);
    } finally {
      setBulkBusy(false);
    }
  };

  const handleDeleteFlag = async (flag: PlatformFeatureFlagDto) => {
    if (!canEdit || flag.isSystem) return;
    setBusyKey(flag.key);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{ok?: boolean}>(
        `/api/v1/staff/features/${encodeURIComponent(flag.key)}`,
        {method: 'DELETE'},
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Unable to delete feature flag.'});
        return;
      }
      setSelectedKeys((prev) => prev.filter((k) => k !== flag.key));
      onFeedback({ok: true, text: `Deleted feature flag "${flag.label}".`});
      await Promise.all([loadFeatures(), refreshSession()]);
    } finally {
      setBusyKey(null);
    }
  };

  const toggleSelectKey = (key: string) => {
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key],
    );
  };

  const q = searchQuery.trim().toLowerCase();
  const visibleFeatures = features.filter((item) => {
    if (kindFilter !== 'all' && item.kind !== kindFilter) return false;
    if (!q) return true;
    return (
      item.key.toLowerCase().includes(q) ||
      item.label.toLowerCase().includes(q) ||
      item.description.toLowerCase().includes(q) ||
      item.targetPath.toLowerCase().includes(q)
    );
  });

  const enabledCount = features.filter((f) => f.isEnabled).length;
  const betaCount = features.filter((f) => f.isBeta).length;
  const ecosystemFeatures = features.filter((f) => ECOSYSTEM_FEATURE_KEY_SET.has(f.key));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-900/10 bg-white/95 p-5 dark:border-white/12 dark:bg-[#19191D]/90">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-950 dark:text-white">
            Platform Features &amp; Controls
          </h2>
          <p className="mt-1 text-xs text-slate-600 dark:text-[#A5A09B]">
            Toggle live platform features, website sections, and daily reward eligibility across
            Maple. {enabledCount} enabled · {betaCount} marked beta · {features.length} total.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              void loadFeatures();
              void loadBlacklist();
            }}
            disabled={loading || blacklistLoading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:border-slate-900/25 dark:border-white/12 dark:bg-[#141416] dark:text-[#D2CCC6] dark:hover:border-white/25"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading || blacklistLoading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Refresh</span>
          </button>
          {canEdit && activeTab === 'features' && (
            <button
              type="button"
              onClick={startCreate}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3.5 py-2 text-xs font-bold text-white transition-colors hover:bg-[#c84702]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>New Feature Flag</span>
            </button>
          )}
        </div>
      </div>

      {/* Section tabs */}
      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Feature controls tabs">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'features'}
          onClick={() => setActiveTab('features')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors ${
            activeTab === 'features'
              ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-950'
              : 'border border-slate-900/12 bg-white text-slate-600 hover:border-slate-900/22 hover:text-slate-900 dark:border-white/12 dark:bg-[#19191D] dark:text-[#A5A09B] dark:hover:border-white/22 dark:hover:text-white'
          }`}
        >
          <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Features &amp; Sections</span>
          <span className="rounded bg-current/12 px-1.5 py-0.5 font-mono text-[10px] tabular-nums">
            {features.length}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'blacklist'}
          onClick={() => setActiveTab('blacklist')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold transition-colors ${
            activeTab === 'blacklist'
              ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-950'
              : 'border border-slate-900/12 bg-white text-slate-600 hover:border-slate-900/22 hover:text-slate-900 dark:border-white/12 dark:bg-[#19191D] dark:text-[#A5A09B] dark:hover:border-white/22 dark:hover:text-white'
          }`}
        >
          <Ban className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Daily Rewards Blacklist</span>
          <span className="rounded bg-current/12 px-1.5 py-0.5 font-mono text-[10px] tabular-nums">
            {blacklist.length}
          </span>
        </button>
      </div>

      {!canEdit && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-50/90 p-3.5 text-xs text-amber-950 dark:border-amber-400/30 dark:bg-amber-950/30 dark:text-amber-200">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            Moderators have read-only visibility into feature toggles and the daily rewards
            blacklist. Staff or Admin access is required to make changes.
          </p>
        </div>
      )}

      {activeTab === 'blacklist' ? (
        <div className="space-y-5">
          {canEdit && (
            <form
              onSubmit={handleAddBlacklist}
              className="space-y-4 rounded-xl border border-slate-900/10 bg-white/95 p-5 dark:border-white/12 dark:bg-[#19191D]/90"
            >
              <div>
                <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white">
                  Blacklist Player from Daily Rewards
                </h3>
                <p className="mt-1 text-xs text-slate-600 dark:text-[#A5A09B]">
                  Blocked players cannot claim daily Maple Shards or streak milestone rewards until
                  removed from this list.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <div>
                  <label
                    htmlFor="blacklist-player-query"
                    className="mb-1 block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
                  >
                    Player (Maple ID, username, email, or MC name) *
                  </label>
                  <input
                    id="blacklist-player-query"
                    type="text"
                    required
                    minLength={2}
                    maxLength={120}
                    value={blacklistQuery}
                    onChange={(e) => setBlacklistQuery(e.target.value)}
                    placeholder="M-7K9P2X or username"
                    className="w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900/35 focus:outline-none dark:border-white/12 dark:bg-[#141416] dark:text-white dark:focus:border-white/35"
                  />
                </div>
                <div>
                  <label
                    htmlFor="blacklist-reason"
                    className="mb-1 block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
                  >
                    Reason (optional)
                  </label>
                  <input
                    id="blacklist-reason"
                    type="text"
                    maxLength={240}
                    value={blacklistReason}
                    onChange={(e) => setBlacklistReason(e.target.value)}
                    placeholder="Abuse of streak rewards, alt farming…"
                    className="w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs text-slate-900 focus:border-slate-900/35 focus:outline-none dark:border-white/12 dark:bg-[#141416] dark:text-white dark:focus:border-white/35"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={blacklistSubmitting || !blacklistQuery.trim()}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#E25303] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#c84702] disabled:opacity-50 md:w-auto"
                  >
                    <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{blacklistSubmitting ? 'Adding…' : 'Add to Blacklist'}</span>
                  </button>
                </div>
              </div>
            </form>
          )}

          {blacklistLoading ? (
            <div className="rounded-xl border border-slate-900/10 bg-white/95 p-8 text-center text-xs text-slate-500 dark:border-white/12 dark:bg-[#19191D]/90 dark:text-[#A5A09B]">
              Loading daily rewards blacklist…
            </div>
          ) : blacklist.length === 0 ? (
            <div className="rounded-xl border border-slate-900/10 bg-white/95 p-8 text-center text-xs text-slate-500 dark:border-white/12 dark:bg-[#19191D]/90 dark:text-[#A5A09B]">
              No players are currently blacklisted from daily rewards.
            </div>
          ) : (
            <div className="space-y-3">
              {blacklist.map((entry) => {
                const isBusy = blacklistBusyUserId === entry.userId;
                return (
                  <div
                    key={entry.userId}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-slate-900/10 bg-white/95 p-4 transition-colors hover:border-slate-900/20 sm:flex-row sm:items-center dark:border-white/12 dark:bg-[#19191D]/90 dark:hover:border-white/22"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-sm font-bold text-slate-950 dark:text-white">
                          {entry.username}
                        </span>
                        {entry.mapleId && (
                          <span className="rounded border border-slate-900/10 bg-slate-100 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-slate-700 dark:border-white/12 dark:bg-white/[0.06] dark:text-[#D2CCC6]">
                            {entry.mapleId}
                          </span>
                        )}
                        {entry.minecraftUsername && (
                          <span className="text-[11px] font-medium text-slate-500 dark:text-[#A5A09B]">
                            MC: {entry.minecraftUsername}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-600 dark:text-[#A5A09B]">
                        {entry.reason || 'No reason provided.'}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500 dark:text-[#9A948E]">
                        {entry.createdByHandle ? `Added by ${entry.createdByHandle} · ` : ''}
                        {new Date(entry.createdAtIso).toLocaleString()}
                      </p>
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleRemoveBlacklist(entry)}
                        className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:border-red-500/35 hover:bg-red-50 hover:text-red-700 disabled:opacity-50 dark:border-white/12 dark:bg-[#141416] dark:text-[#D2CCC6] dark:hover:border-red-400/35 dark:hover:bg-red-950/35 dark:hover:text-red-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{isBusy ? 'Removing…' : 'Remove'}</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Quick Ecosystem Controls */}
          {ecosystemFeatures.length > 0 && (
            <div className="rounded-xl border border-slate-900/10 bg-white/95 p-5 dark:border-white/12 dark:bg-[#19191D]/90">
              <div className="mb-3.5 flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white">
                    Ecosystem Controls
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-[#A5A09B]">
                    Instantly enable or disable core player features across the website and client.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {ecosystemFeatures.map((flag) => {
                  const isBusy = busyKey === flag.key;
                  return (
                    <div
                      key={flag.key}
                      className="flex items-start justify-between gap-3 rounded-xl border border-slate-900/10 bg-slate-50/70 p-3.5 transition-colors hover:border-slate-900/20 dark:border-white/10 dark:bg-[#141416]/80 dark:hover:border-white/20"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-display text-xs font-bold text-slate-950 dark:text-white">
                          {flag.label}
                        </p>
                        <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                          {flag.description}
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={flag.isEnabled}
                        aria-label={`Toggle ${flag.label}`}
                        disabled={!canEdit || isBusy}
                        onClick={() => void handlePatchFlag(flag, {isEnabled: !flag.isEnabled})}
                        className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
                          flag.isEnabled
                            ? 'bg-emerald-600 dark:bg-emerald-500'
                            : 'bg-slate-300 dark:bg-white/20'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                            flag.isEnabled ? 'translate-x-4.5' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

      {/* Create / Edit Form */}
      {showForm && canEdit && (
        <form
          onSubmit={handleSubmitForm}
          className="space-y-4 rounded-xl border border-[#E25303]/30 bg-white p-5 shadow-sm dark:border-[#F09A5A]/30 dark:bg-[#19191D]"
        >
          <div className="flex items-center justify-between border-b border-slate-900/10 pb-3 dark:border-white/10">
            <h3 className="font-display text-base font-bold text-slate-950 dark:text-white">
              {editingKey ? `Edit Flag: ${editingKey}` : 'Create Section or Feature Flag'}
            </h3>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                resetForm();
              }}
              aria-label="Close feature flag form"
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div>
              <label
                htmlFor="feature-flag-label"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
              >
                Label *
              </label>
              <input
                id="feature-flag-label"
                type="text"
                required
                minLength={2}
                maxLength={80}
                value={labelInput}
                onChange={(e) => setLabelInput(e.target.value)}
                placeholder="Cosmetics Showcase"
                className="w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs text-slate-900 dark:border-white/12 dark:bg-[#141416] dark:text-white"
              />
            </div>
            <div>
              <label
                htmlFor="feature-flag-key"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
              >
                Key {editingKey ? '(immutable)' : '(optional slug)'}
              </label>
              <input
                id="feature-flag-key"
                type="text"
                disabled={Boolean(editingKey)}
                value={keyInput}
                onChange={(e) => setKeyInput(e.target.value)}
                placeholder="auto-generated if blank"
                className="w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 font-mono text-xs text-slate-900 disabled:opacity-60 dark:border-white/12 dark:bg-[#141416] dark:text-white"
              />
            </div>
            <div>
              <label
                htmlFor="feature-flag-kind"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
              >
                Kind
              </label>
              <MapleSelect
                id="feature-flag-kind"
                value={kindInput}
                onChange={(next) => setKindInput(next)}
                options={FEATURE_KIND_OPTIONS}
              />
            </div>
            <div>
              <label
                htmlFor="feature-flag-button"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
              >
                Button Label
              </label>
              <input
                id="feature-flag-button"
                type="text"
                maxLength={48}
                value={buttonLabelInput}
                onChange={(e) => setButtonLabelInput(e.target.value)}
                placeholder="Explore Store"
                className="w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs text-slate-900 dark:border-white/12 dark:bg-[#141416] dark:text-white"
              />
            </div>
            <div>
              <label
                htmlFor="feature-flag-path"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
              >
                Target Route Path
              </label>
              <input
                id="feature-flag-path"
                type="text"
                value={targetPathInput}
                onChange={(e) => setTargetPathInput(e.target.value)}
                placeholder="/store"
                className="w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 font-mono text-xs text-slate-900 dark:border-white/12 dark:bg-[#141416] dark:text-white"
              />
            </div>
            <div>
              <label
                htmlFor="feature-flag-sort"
                className="mb-1 block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
              >
                Sort Order
              </label>
              <input
                id="feature-flag-sort"
                type="number"
                min={0}
                max={9999}
                value={sortOrderInput}
                onChange={(e) => setSortOrderInput(e.target.value)}
                className="w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 font-mono text-xs tabular-nums text-slate-900 dark:border-white/12 dark:bg-[#141416] dark:text-white"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="feature-flag-desc"
              className="mb-1 block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]"
            >
              Description
            </label>
            <textarea
              id="feature-flag-desc"
              rows={2}
              maxLength={300}
              value={descriptionInput}
              onChange={(e) => setDescriptionInput(e.target.value)}
              placeholder="Explain what this section or feature controls across the platform."
              className="w-full rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs text-slate-900 dark:border-white/12 dark:bg-[#141416] dark:text-white"
            />
          </div>

          <div className="flex flex-wrap items-center gap-6">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800 dark:text-[#E8E2DC]">
              <input
                type="checkbox"
                checked={isEnabledInput}
                onChange={(e) => setIsEnabledInput(e.target.checked)}
                className="h-4 w-4 rounded accent-[#E25303]"
              />
              <span>Enabled on Live Site</span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800 dark:text-[#E8E2DC]">
              <input
                type="checkbox"
                checked={isBetaInput}
                onChange={(e) => setIsBetaInput(e.target.checked)}
                className="h-4 w-4 rounded accent-[#E25303]"
              />
              <span>Mark as Beta</span>
            </label>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                resetForm();
              }}
              className="rounded-lg border border-slate-900/12 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 dark:border-white/12 dark:bg-[#141416] dark:text-[#D2CCC6]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-[#E25303] px-4 py-2 text-xs font-bold text-white hover:bg-[#c84702] disabled:opacity-50"
            >
              {submitting ? 'Saving…' : editingKey ? 'Save Changes' : 'Create Flag'}
            </button>
          </div>
        </form>
      )}

      {/* Filter & Bulk Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(['all', 'section', 'feature'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKindFilter(k)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold capitalize transition-colors ${
                kindFilter === k
                  ? 'bg-[#E25303] text-white'
                  : 'border border-slate-900/12 bg-white text-slate-600 hover:text-slate-900 dark:border-white/12 dark:bg-[#19191D] dark:text-[#A5A09B] dark:hover:text-white'
              }`}
            >
              {k === 'all' ? 'All Entries' : k === 'section' ? 'Sections' : 'Features'}
            </button>
          ))}

          <div className="relative ml-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search key, label, or route…"
              aria-label="Search website sections and feature flags"
              className="w-56 rounded-lg border border-slate-900/12 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 dark:border-white/12 dark:bg-[#19191D] dark:text-white"
            />
          </div>
        </div>

        {canEdit && selectedKeys.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#E25303]/30 bg-[#FFF7F2] px-3 py-1.5 dark:border-[#F09A5A]/30 dark:bg-[#19191D]">
            <span className="text-xs font-bold text-[#E25303] dark:text-[#F09A5A]">
              {selectedKeys.length} selected
            </span>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void handleBulkPatch({isEnabled: true})}
              className="rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              Enable
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => void handleBulkPatch({isEnabled: false})}
              className="rounded-md bg-slate-700 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              Disable
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => setSelectedKeys([])}
              className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 dark:text-[#A5A09B] dark:hover:text-white"
            >
              Clear
            </button>
          </div>
        )}
      </div>

      {/* Feature List */}
      {loading ? (
        <div className="rounded-xl border border-slate-900/10 bg-white/95 p-8 text-center text-xs text-slate-500 dark:border-white/12 dark:bg-[#19191D]/90 dark:text-[#A5A09B]">
          Loading website sections and feature flags…
        </div>
      ) : visibleFeatures.length === 0 ? (
        <div className="rounded-xl border border-slate-900/10 bg-white/95 p-8 text-center text-xs text-slate-500 dark:border-white/12 dark:bg-[#19191D]/90 dark:text-[#A5A09B]">
          No sections or feature flags match the current filter.
        </div>
      ) : (
        <div className="space-y-3">
          {visibleFeatures.map((flag) => {
            const isBusy = busyKey === flag.key;
            const isSelected = selectedKeys.includes(flag.key);
            return (
              <div
                key={flag.key}
                className="flex flex-col justify-between gap-4 rounded-xl border border-slate-900/10 bg-white/95 p-4 transition-colors hover:border-slate-900/20 sm:flex-row sm:items-center dark:border-white/12 dark:bg-[#19191D]/90 dark:hover:border-white/20"
              >
                <div className="flex items-start gap-3">
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => toggleSelectKey(flag.key)}
                      aria-label={`Select ${flag.label}`}
                      className="mt-0.5 text-slate-400 hover:text-[#E25303] dark:hover:text-[#F09A5A]"
                    >
                      {isSelected ? (
                        <CheckSquare className="h-4 w-4 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
                      ) : (
                        <Square className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  )}

                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-sm font-bold text-slate-950 dark:text-white">
                        {flag.label}
                      </span>
                      <span className="text-[11px] font-medium text-slate-500 dark:text-[#A5A09B]">
                        {flag.kind === 'section' ? 'Section' : 'Feature'}
                        {flag.isSystem ? ' · System' : ''}
                        {flag.isBeta ? ' · Beta' : ''}
                      </span>
                    </div>

                    <p className="text-xs text-slate-600 dark:text-[#A5A09B]">
                      {flag.description || 'No description provided.'}
                    </p>

                    <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-500 dark:text-[#9A948E]">
                      <span>{flag.key}</span>
                      <span aria-hidden="true">·</span>
                      <span>{flag.targetPath}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">Order {flag.sortOrder}</span>
                      {flag.updatedByHandle && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Updated by {flag.updatedByHandle}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                  <button
                    type="button"
                    disabled={!canEdit || isBusy}
                    onClick={() => void handlePatchFlag(flag, {isEnabled: !flag.isEnabled})}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors disabled:opacity-50 ${
                      flag.isEnabled
                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                        : 'border border-slate-900/12 bg-slate-100 text-slate-700 hover:bg-slate-200 dark:border-white/12 dark:bg-[#141416] dark:text-[#D2CCC6] dark:hover:bg-white/10'
                    }`}
                  >
                    {flag.isEnabled ? (
                      <>
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Enabled</span>
                      </>
                    ) : (
                      <>
                        <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Disabled</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={!canEdit || isBusy}
                    onClick={() => void handlePatchFlag(flag, {isBeta: !flag.isBeta})}
                    title="Toggle Beta label"
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                      flag.isBeta
                        ? 'border border-amber-500/40 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-400/35 dark:bg-amber-950/30 dark:text-amber-300'
                        : 'border border-slate-900/12 bg-white text-slate-600 hover:text-slate-900 dark:border-white/12 dark:bg-[#141416] dark:text-[#A5A09B] dark:hover:text-white'
                    }`}
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{flag.isBeta ? 'Beta On' : 'Beta Off'}</span>
                  </button>

                  {canEdit && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => startEdit(flag)}
                      aria-label={`Edit ${flag.label}`}
                      className="rounded-lg border border-slate-900/12 bg-white p-1.5 text-slate-600 transition-colors hover:border-slate-900/25 hover:text-slate-950 dark:border-white/12 dark:bg-[#141416] dark:text-[#D2CCC6] dark:hover:border-white/25 dark:hover:text-white"
                    >
                      <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}

                  {canEdit && !flag.isSystem && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleDeleteFlag(flag)}
                      aria-label={`Delete ${flag.label}`}
                      className="rounded-lg border border-red-500/25 bg-red-50/80 p-1.5 text-red-700 hover:bg-red-100 disabled:opacity-50 dark:border-red-400/25 dark:bg-red-950/30 dark:text-red-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
        </>
      )}
    </div>
  );
}
