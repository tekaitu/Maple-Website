import {FormEvent, useCallback, useEffect, useMemo, useState} from 'react';
import {
  CheckSquare,
  Eye,
  EyeOff,
  Layers,
  Plus,
  Search,
  Sparkles,
  Tag,
  Trash2,
} from 'lucide-react';
import {mapleApiRequest, usePlatform} from '../../context/PlatformContext';
import type {
  FeatureFlagKind,
  MapleUserRole,
  PlatformFeatureFlagDto,
} from '../../types/platform';

interface StaffFeaturesSectionProps {
  actorRole: MapleUserRole;
  onFeedback: (feedback: {ok: boolean; text: string} | null) => void;
}

type KindFilter = 'all' | FeatureFlagKind;

export function StaffFeaturesSection({actorRole, onFeedback}: StaffFeaturesSectionProps) {
  const {refreshSession} = usePlatform();
  const [features, setFeatures] = useState<PlatformFeatureFlagDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);

  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);

  const [kindInput, setKindInput] = useState<FeatureFlagKind>('section');
  const [labelInput, setLabelInput] = useState('');
  const [targetPathInput, setTargetPathInput] = useState('/store');
  const [descriptionInput, setDescriptionInput] = useState('');
  const [isBetaInput, setIsBetaInput] = useState(true);
  const [isEnabledInput, setIsEnabledInput] = useState(true);

  const canManageFeatures = actorRole === 'admin' || actorRole === 'staff';

  const loadFeatures = useCallback(async () => {
    setLoading(true);
    try {
      const res = await mapleApiRequest<{features?: PlatformFeatureFlagDto[]}>(
        '/api/v1/staff/features',
      );
      if (res.ok && Array.isArray(res.data.features)) {
        setFeatures(res.data.features);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFeatures();
  }, [loadFeatures]);

  const filteredFeatures = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return features.filter((flag) => {
      if (kindFilter !== 'all' && flag.kind !== kindFilter) return false;
      if (!q) return true;
      return (
        flag.label.toLowerCase().includes(q) ||
        flag.description.toLowerCase().includes(q) ||
        flag.targetPath.toLowerCase().includes(q) ||
        flag.key.toLowerCase().includes(q)
      );
    });
  }, [features, kindFilter, searchQuery]);

  const sectionFlags = useMemo(
    () => filteredFeatures.filter((f) => f.kind === 'section'),
    [filteredFeatures],
  );

  const featureFlags = useMemo(
    () => filteredFeatures.filter((f) => f.kind === 'feature'),
    [filteredFeatures],
  );

  const betaCount = useMemo(() => features.filter((f) => f.isBeta).length, [features]);
  const activeCount = useMemo(() => features.filter((f) => f.isEnabled).length, [features]);

  const selectedSet = useMemo(() => new Set(selectedKeys), [selectedKeys]);
  const allVisibleSelected =
    filteredFeatures.length > 0 && filteredFeatures.every((f) => selectedSet.has(f.key));

  const toggleSelectKey = (key: string) => {
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      const visible = new Set(filteredFeatures.map((f) => f.key));
      setSelectedKeys((prev) => prev.filter((k) => !visible.has(k)));
    } else {
      const merged = new Set(selectedKeys);
      for (const flag of filteredFeatures) merged.add(flag.key);
      setSelectedKeys(Array.from(merged));
    }
  };

  const handleToggleEnabled = async (flag: PlatformFeatureFlagDto) => {
    if (!canManageFeatures) return;
    setBusyKey(flag.key);
    onFeedback(null);
    try {
      const nextEnabled = !flag.isEnabled;
      const res = await mapleApiRequest<{feature?: PlatformFeatureFlagDto}>(
        `/api/v1/staff/features/${encodeURIComponent(flag.key)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({isEnabled: nextEnabled}),
        },
      );
      if (!res.ok || !res.data.feature) {
        onFeedback({
          ok: false,
          text: res.data.error ?? `Unable to update ${flag.label}.`,
        });
        return;
      }
      await Promise.all([loadFeatures(), refreshSession()]);
      onFeedback({
        ok: true,
        text: nextEnabled
          ? `${res.data.feature.label} is now visible across the website.`
          : `${res.data.feature.label} is now hidden from the public website.`,
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleBetaBadge = async (flag: PlatformFeatureFlagDto) => {
    if (!canManageFeatures) return;
    setBusyKey(flag.key);
    onFeedback(null);
    try {
      const nextBeta = !flag.isBeta;
      const res = await mapleApiRequest<{feature?: PlatformFeatureFlagDto}>(
        `/api/v1/staff/features/${encodeURIComponent(flag.key)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({isBeta: nextBeta}),
        },
      );
      if (!res.ok || !res.data.feature) {
        onFeedback({ok: false, text: res.data.error ?? 'Unable to update Beta label.'});
        return;
      }
      await Promise.all([loadFeatures(), refreshSession()]);
      onFeedback({
        ok: true,
        text: nextBeta
          ? `${res.data.feature.label} is now marked as Beta.`
          : `Removed Beta badge from ${res.data.feature.label}.`,
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleBulkUpdate = async (patch: {isBeta?: boolean; isEnabled?: boolean}) => {
    if (!canManageFeatures || selectedKeys.length === 0) return;
    setBusyKey('__bulk__');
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
      const count = selectedKeys.length;
      setSelectedKeys([]);
      await Promise.all([loadFeatures(), refreshSession()]);
      const actionLabel =
        patch.isBeta === true
          ? 'marked as Beta'
          : patch.isBeta === false
            ? 'cleared from Beta'
            : patch.isEnabled === true
              ? 'set Active for visitors'
              : 'hidden from visitors';
      onFeedback({
        ok: true,
        text: `${count} selected ${count === 1 ? 'item' : 'items'} ${actionLabel}.`,
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleCreateFeature = async (event: FormEvent) => {
    event.preventDefault();
    if (!canManageFeatures) return;
    setBusyKey('__create__');
    onFeedback(null);
    try {
      const cleanLabel = labelInput.trim();
      const res = await mapleApiRequest<{feature?: PlatformFeatureFlagDto}>(
        '/api/v1/staff/features',
        {
          method: 'POST',
          body: JSON.stringify({
            kind: kindInput,
            label: cleanLabel,
            buttonLabel: cleanLabel,
            targetPath: targetPathInput.trim() || '/store',
            description: descriptionInput.trim(),
            isBeta: isBetaInput,
            isEnabled: isEnabledInput,
          }),
        },
      );
      if (!res.ok || !res.data.feature) {
        onFeedback({ok: false, text: res.data.error ?? 'Unable to create entry.'});
        return;
      }
      setKindInput('section');
      setLabelInput('');
      setTargetPathInput('/store');
      setDescriptionInput('');
      setIsBetaInput(true);
      setIsEnabledInput(true);
      setShowCreateForm(false);
      await Promise.all([loadFeatures(), refreshSession()]);
      onFeedback({
        ok: true,
        text: `Added "${res.data.feature.label}" to Sections & Beta.`,
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteFeature = async (flag: PlatformFeatureFlagDto) => {
    if (!canManageFeatures || flag.isSystem) return;
    setBusyKey(flag.key);
    onFeedback(null);
    try {
      const res = await mapleApiRequest<{ok?: boolean}>(
        `/api/v1/staff/features/${encodeURIComponent(flag.key)}`,
        {method: 'DELETE', body: JSON.stringify({})},
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Unable to delete entry.'});
        return;
      }
      setSelectedKeys((prev) => prev.filter((k) => k !== flag.key));
      await Promise.all([loadFeatures(), refreshSession()]);
      onFeedback({ok: true, text: `Deleted "${flag.label}".`});
    } finally {
      setBusyKey(null);
    }
  };

  const renderGroup = (title: string, subtitle: string, items: PlatformFeatureFlagDto[]) => {
    if (items.length === 0) return null;
    return (
      <div className="space-y-2.5">
        <div className="flex items-baseline justify-between gap-2 px-0.5">
          <div>
            <h3 className="font-display text-xs font-extrabold uppercase tracking-[0.14em] text-[#E25303] dark:text-[#F09A5A]">
              {title}
            </h3>
            <p className="text-[11px] text-slate-600 dark:text-[#C99B83]">{subtitle}</p>
          </div>
          <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-[#C99B83]">
            {items.length} {items.length === 1 ? 'item' : 'items'}
          </span>
        </div>

        <div className="divide-y divide-slate-900/8 overflow-hidden rounded-xl border border-slate-900/10 bg-white/95 dark:divide-white/10 dark:border-white/12 dark:bg-[#2E1001]/90">
          {items.map((flag) => {
            const busy = busyKey === flag.key || busyKey === '__bulk__';
            const checked = selectedSet.has(flag.key);
            return (
              <div
                key={flag.key}
                data-testid={`feature-flag-card-${flag.key}`}
                className={`flex flex-col justify-between gap-3 px-4 py-3.5 transition-colors sm:flex-row sm:items-center ${
                  checked ? 'bg-[#FFF3EC]/70 dark:bg-[#160701]/70' : ''
                }`}
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  {canManageFeatures && (
                    <input
                      type="checkbox"
                      checked={checked}
                      data-testid={`select-feature-${flag.key}`}
                      aria-label={`Select ${flag.label}`}
                      onChange={() => toggleSelectKey(flag.key)}
                      className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 accent-[#E25303]"
                    />
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-sm font-extrabold text-slate-950 dark:text-white">
                        {flag.label}
                      </span>

                      {flag.isBeta && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-[#E25303]/30 bg-[#FFF3EC] px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#C74602] dark:border-[#F09A5A]/35 dark:bg-[#160701] dark:text-[#F09A5A]">
                          Beta
                        </span>
                      )}

                      <span
                        className={`inline-flex items-center rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                          flag.isEnabled
                            ? 'bg-emerald-600/12 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                            : 'bg-slate-200/80 text-slate-600 dark:bg-white/10 dark:text-[#C99B83]'
                        }`}
                      >
                        {flag.isEnabled ? 'Visible' : 'Hidden'}
                      </span>

                      <span className="font-mono text-[11px] text-slate-400 dark:text-[#C99B83]/80">
                        {flag.targetPath}
                      </span>
                    </div>

                    <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-[#E8C5B3]">
                      {flag.description}
                      {flag.updatedByHandle ? (
                        <span className="ml-2 font-mono text-[10px] text-slate-400 dark:text-[#C99B83]/75">
                          · @{flag.updatedByHandle}
                        </span>
                      ) : null}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2 pl-7 sm:pl-0">
                  <button
                    type="button"
                    data-testid={`toggle-beta-${flag.key}`}
                    disabled={busy || !canManageFeatures}
                    onClick={() => void handleToggleBetaBadge(flag)}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                      flag.isBeta
                        ? 'border-[#E25303]/45 bg-[#FFF3EC] text-[#C74602] hover:bg-[#FFE6D8] dark:border-[#F09A5A]/45 dark:bg-[#160701] dark:text-[#F09A5A] dark:hover:bg-[#240D03]'
                        : 'border-slate-900/12 bg-white text-slate-700 hover:border-[#E25303]/40 hover:text-[#E25303] dark:border-white/15 dark:bg-[#160701] dark:text-[#F4D9CA]'
                    }`}
                  >
                    <Tag className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{flag.isBeta ? 'Beta: ON' : 'Mark Beta'}</span>
                  </button>

                  <button
                    type="button"
                    data-testid={`toggle-feature-${flag.key}`}
                    disabled={busy || !canManageFeatures}
                    onClick={() => void handleToggleEnabled(flag)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                      flag.isEnabled
                        ? 'border border-slate-900/12 bg-slate-50 text-slate-800 hover:border-red-500/40 hover:bg-red-50 hover:text-red-700 dark:border-white/15 dark:bg-[#160701] dark:text-white dark:hover:bg-red-950/50 dark:hover:text-red-300'
                        : 'bg-[#E25303] text-white hover:bg-[#C74602] dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]'
                    }`}
                  >
                    {flag.isEnabled ? (
                      <>
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{busy ? 'Saving…' : 'Active'}</span>
                      </>
                    ) : (
                      <>
                        <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{busy ? 'Saving…' : 'Hidden'}</span>
                      </>
                    )}
                  </button>

                  {!flag.isSystem && canManageFeatures && (
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Delete ${flag.label}`}
                      onClick={() => void handleDeleteFeature(flag)}
                      className="rounded-lg border border-red-500/30 bg-red-50 p-1.5 text-red-700 hover:bg-red-100 disabled:opacity-50 dark:bg-red-950/40 dark:text-red-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-extrabold text-slate-950 dark:text-white">
            Website Sections &amp; Beta Selector
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-[#E8C5B3]">
            Select which website sections or features carry a{' '}
            <span className="font-semibold text-[#E25303] dark:text-[#F09A5A]">Beta</span> badge or
            toggle their visibility across Maple Client without cluttering the navigation menu.
          </p>
        </div>

        {canManageFeatures && (
          <button
            type="button"
            onClick={() => setShowCreateForm((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#C74602] dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{showCreateForm ? 'Cancel' : 'Add Custom Entry'}</span>
          </button>
        )}
      </div>

      {/* Summary & Filters */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-900/10 bg-white/95 p-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-white/12 dark:bg-[#2E1001]/90">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              {id: 'all', label: `All (${features.length})`},
              {
                id: 'section',
                label: `Website Sections (${features.filter((f) => f.kind === 'section').length})`,
              },
              {
                id: 'feature',
                label: `Features (${features.filter((f) => f.kind === 'feature').length})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setKindFilter(tab.id)}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                kindFilter === tab.id
                  ? 'bg-[#E25303] text-white dark:bg-white dark:text-black'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-[#F4D9CA] dark:hover:bg-[#381402]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px] flex-1 sm:flex-initial">
            <Search
              className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter sections or routes..."
              className="w-full rounded-lg border border-slate-900/12 bg-slate-50 py-1.5 pr-3 pl-8 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-white/15 dark:bg-[#160701] dark:text-white"
            />
          </div>

          {canManageFeatures && filteredFeatures.length > 0 && (
            <button
              type="button"
              onClick={toggleSelectAllVisible}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/12 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-white/15 dark:bg-[#160701] dark:text-[#F4D9CA]"
            >
              <CheckSquare className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{allVisibleSelected ? 'Deselect All' : 'Select All'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Live Snapshot Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-900/10 bg-white/95 px-4 py-3 dark:border-white/12 dark:bg-[#2E1001]/90">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
            Marked as Beta
          </p>
          <p className="mt-0.5 font-mono text-lg font-extrabold tabular-nums text-[#E25303] dark:text-[#F09A5A]">
            {betaCount}
          </p>
        </div>
        <div className="rounded-xl border border-slate-900/10 bg-white/95 px-4 py-3 dark:border-white/12 dark:bg-[#2E1001]/90">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
            Visible Sections
          </p>
          <p className="mt-0.5 font-mono text-lg font-extrabold tabular-nums text-slate-950 dark:text-white">
            {activeCount} / {features.length}
          </p>
        </div>
        <div className="col-span-2 rounded-xl border border-slate-900/10 bg-white/95 px-4 py-3 sm:col-span-1 dark:border-white/12 dark:bg-[#2E1001]/90">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
            Selected
          </p>
          <p className="mt-0.5 font-mono text-lg font-extrabold tabular-nums text-slate-950 dark:text-white">
            {selectedKeys.length}
          </p>
        </div>
      </div>

      {/* Bulk Action Bar */}
      {canManageFeatures && selectedKeys.length > 0 && (
        <div
          data-testid="bulk-features-bar"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E25303]/35 bg-[#FFF3EC] px-4 py-3 dark:border-[#F09A5A]/40 dark:bg-[#2E1001]"
        >
          <div className="flex items-center gap-2 text-xs font-bold text-[#C74602] dark:text-[#FFB58A]">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            <span>
              {selectedKeys.length} {selectedKeys.length === 1 ? 'section' : 'sections'} selected
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyKey === '__bulk__'}
              onClick={() => void handleBulkUpdate({isBeta: true})}
              className="rounded-lg bg-[#E25303] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#C74602] disabled:opacity-50 dark:bg-white dark:text-black"
            >
              Mark Selected Beta
            </button>
            <button
              type="button"
              disabled={busyKey === '__bulk__'}
              onClick={() => void handleBulkUpdate({isBeta: false})}
              className="rounded-lg border border-slate-900/15 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-white/15 dark:bg-[#160701] dark:text-white"
            >
              Clear Beta Tag
            </button>
            <button
              type="button"
              disabled={busyKey === '__bulk__'}
              onClick={() => void handleBulkUpdate({isEnabled: true})}
              className="rounded-lg border border-emerald-600/35 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 dark:bg-emerald-950/50 dark:text-emerald-200"
            >
              Make Active
            </button>
            <button
              type="button"
              disabled={busyKey === '__bulk__'}
              onClick={() => void handleBulkUpdate({isEnabled: false})}
              className="rounded-lg border border-red-500/35 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50 dark:bg-red-950/50 dark:text-red-200"
            >
              Hide Selected
            </button>
            <button
              type="button"
              onClick={() => setSelectedKeys([])}
              className="px-2 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-950 dark:text-[#C99B83] dark:hover:text-white"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {!canManageFeatures && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-50 p-3 text-xs font-medium text-amber-800 dark:border-amber-400/30 dark:bg-amber-950/40 dark:text-amber-200">
          Only Admins or Staff can mark sections as Beta or adjust visibility.
        </div>
      )}

      {showCreateForm && canManageFeatures && (
        <form
          onSubmit={(e) => void handleCreateFeature(e)}
          className="space-y-3 rounded-xl border border-[#E25303]/30 bg-white p-5 dark:border-white/15 dark:bg-[#2E1001]"
        >
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
            <h3 className="font-display text-sm font-extrabold text-slate-950 dark:text-white">
              Add Website Section or Feature
            </h3>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
                Category
              </label>
              <select
                value={kindInput}
                onChange={(e) => setKindInput(e.target.value as FeatureFlagKind)}
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
              >
                <option value="section">Website Section</option>
                <option value="feature">Platform Feature</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
                Display Name
              </label>
              <input
                required
                value={labelInput}
                onChange={(e) => setLabelInput(e.target.value)}
                placeholder="e.g. Replay Studio"
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
                Target Page / Anchor
              </label>
              <select
                value={targetPathInput}
                onChange={(e) => setTargetPathInput(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
              >
                <option value="/store">/store</option>
                <option value="/account">/account</option>
                <option value="/support">/support</option>
                <option value="/#features">/#features</option>
                <option value="/#launcher">/#launcher</option>
                <option value="/#download">/#download</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
              Description
            </label>
            <input
              required
              value={descriptionInput}
              onChange={(e) => setDescriptionInput(e.target.value)}
              placeholder="Describe what this section or feature controls..."
              className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-[#F4D9CA]">
                <input
                  type="checkbox"
                  checked={isBetaInput}
                  onChange={(e) => setIsBetaInput(e.target.checked)}
                  className="accent-[#E25303]"
                />
                <span>Mark as Beta</span>
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-[#F4D9CA]">
                <input
                  type="checkbox"
                  checked={isEnabledInput}
                  onChange={(e) => setIsEnabledInput(e.target.checked)}
                  className="accent-[#E25303]"
                />
                <span>Visible on website</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={busyKey === '__create__'}
              className="rounded-xl bg-[#E25303] px-4 py-2 text-xs font-bold text-white hover:bg-[#C74602] disabled:opacity-50 dark:bg-white dark:text-black"
            >
              {busyKey === '__create__' ? 'Saving…' : 'Save Entry'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="rounded-xl border border-slate-900/10 bg-white/95 p-8 text-center text-xs text-slate-500 dark:border-white/12 dark:bg-[#2E1001]/90 dark:text-[#C99B83]">
          Loading website sections &amp; features…
        </div>
      ) : filteredFeatures.length === 0 ? (
        <div className="rounded-xl border border-slate-900/10 bg-white/95 p-8 text-center text-xs text-slate-500 dark:border-white/12 dark:bg-[#2E1001]/90 dark:text-[#C99B83]">
          No matching website sections or features.
        </div>
      ) : (
        <div className="space-y-6">
          {renderGroup(
            'Website Sections',
            'Choose which Store and Homepage sections show a Beta tag or stay hidden.',
            sectionFlags,
          )}
          {renderGroup(
            'Platform Features',
            'Control Beta labels and availability for core Maple platform experiences.',
            featureFlags,
          )}
        </div>
      )}
    </div>
  );
}
