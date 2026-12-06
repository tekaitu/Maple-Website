import {FormEvent, useCallback, useEffect, useState} from 'react';
import {CheckCircle2, Plus, Power, Sparkles, Trash2} from 'lucide-react';
import {mapleApiRequest, usePlatform} from '../../context/PlatformContext';
import type {MapleUserRole, PlatformFeatureFlagDto} from '../../types/platform';

interface StaffFeaturesSectionProps {
  actorRole: MapleUserRole;
  onFeedback: (feedback: {ok: boolean; text: string} | null) => void;
}

export function StaffFeaturesSection({actorRole, onFeedback}: StaffFeaturesSectionProps) {
  const {refreshSession} = usePlatform();
  const [features, setFeatures] = useState<PlatformFeatureFlagDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);

  const [labelInput, setLabelInput] = useState('');
  const [buttonLabelInput, setButtonLabelInput] = useState('');
  const [targetPathInput, setTargetPathInput] = useState('/store');
  const [descriptionInput, setDescriptionInput] = useState('');
  const [isBetaInput, setIsBetaInput] = useState(true);
  const [isEnabledInput, setIsEnabledInput] = useState(false);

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
          ? `${res.data.feature.label} is now ACTIVE — every visitor can see and use it.`
          : `${res.data.feature.label} has been turned OFF and hidden from the public website.`,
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
      const res = await mapleApiRequest<{feature?: PlatformFeatureFlagDto}>(
        `/api/v1/staff/features/${encodeURIComponent(flag.key)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({isBeta: !flag.isBeta}),
        },
      );
      if (!res.ok || !res.data.feature) {
        onFeedback({ok: false, text: res.data.error ?? 'Unable to update beta label.'});
        return;
      }
      await Promise.all([loadFeatures(), refreshSession()]);
      onFeedback({
        ok: true,
        text: `${res.data.feature.label} marked as ${res.data.feature.isBeta ? 'Beta Feature' : 'Full Release'}.`,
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
      const res = await mapleApiRequest<{feature?: PlatformFeatureFlagDto}>(
        '/api/v1/staff/features',
        {
          method: 'POST',
          body: JSON.stringify({
            label: labelInput.trim(),
            buttonLabel: buttonLabelInput.trim() || labelInput.trim(),
            targetPath: targetPathInput.trim() || '/store',
            description: descriptionInput.trim(),
            isBeta: isBetaInput,
            isEnabled: isEnabledInput,
          }),
        },
      );
      if (!res.ok || !res.data.feature) {
        onFeedback({ok: false, text: res.data.error ?? 'Unable to create feature toggle.'});
        return;
      }
      setLabelInput('');
      setButtonLabelInput('');
      setTargetPathInput('/store');
      setDescriptionInput('');
      setIsBetaInput(true);
      setIsEnabledInput(false);
      setShowCreateForm(false);
      await Promise.all([loadFeatures(), refreshSession()]);
      onFeedback({
        ok: true,
        text: `Added feature toggle "${res.data.feature.label}" (${res.data.feature.isEnabled ? 'Active for Everyone' : 'Turned Off'}).`,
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
        onFeedback({ok: false, text: res.data.error ?? 'Unable to delete feature toggle.'});
        return;
      }
      await Promise.all([loadFeatures(), refreshSession()]);
      onFeedback({ok: true, text: `Deleted feature "${flag.label}".`});
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-extrabold text-slate-950 dark:text-white">
            New Features &amp; Beta Rollout
          </h2>
          <p className="text-xs text-slate-600 dark:text-[#E8C5B3]">
            Activate or turn off beta features across the entire website. When enabled, every visitor
            sees the feature button and experience live from the database.
          </p>
        </div>

        {canManageFeatures && (
          <button
            type="button"
            onClick={() => setShowCreateForm((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#C74602] dark:bg-white dark:text-black"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{showCreateForm ? 'Cancel' : 'Add Feature Button'}</span>
          </button>
        )}
      </div>

      {!canManageFeatures && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-50 p-3 text-xs font-medium text-amber-800 dark:border-amber-400/30 dark:bg-amber-950/40 dark:text-amber-200">
          Only Admins or Staff can turn site-wide beta features ON or OFF.
        </div>
      )}

      {showCreateForm && canManageFeatures && (
        <form
          onSubmit={(e) => void handleCreateFeature(e)}
          className="space-y-3 rounded-xl border border-[#E25303]/30 bg-white p-5 dark:border-white/15 dark:bg-[#2E1001]"
        >
          <h3 className="font-display text-sm font-extrabold text-slate-950 dark:text-white">
            Create New Feature Toggle
          </h3>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
                Feature Name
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
                Public Button Label
              </label>
              <input
                value={buttonLabelInput}
                onChange={(e) => setButtonLabelInput(e.target.value)}
                placeholder="e.g. Try Replay Studio"
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#160701] dark:text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-[#C99B83]">
                Destination Page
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
              placeholder="Explain what this feature enables when turned on for everyone..."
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
                />
                <span>Show BETA badge</span>
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-[#F4D9CA]">
                <input
                  type="checkbox"
                  checked={isEnabledInput}
                  onChange={(e) => setIsEnabledInput(e.target.checked)}
                />
                <span>Activate immediately for everyone</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={busyKey === '__create__'}
              className="rounded-xl bg-[#E25303] px-4 py-2 text-xs font-bold text-white hover:bg-[#C74602] disabled:opacity-50 dark:bg-white dark:text-black"
            >
              {busyKey === '__create__' ? 'Saving…' : 'Save Feature Toggle'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="rounded-xl border border-slate-900/10 bg-white/95 p-8 text-center text-xs text-slate-500 dark:border-white/12 dark:bg-[#2E1001]/90 dark:text-[#C99B83]">
          Loading platform feature toggles…
        </div>
      ) : features.length === 0 ? (
        <div className="rounded-xl border border-slate-900/10 bg-white/95 p-8 text-center text-xs text-slate-500 dark:border-white/12 dark:bg-[#2E1001]/90 dark:text-[#C99B83]">
          No platform features configured yet.
        </div>
      ) : (
        <div className="space-y-3">
          {features.map((flag) => {
            const busy = busyKey === flag.key;
            return (
              <div
                key={flag.key}
                data-testid={`feature-flag-card-${flag.key}`}
                className="flex flex-col justify-between gap-4 rounded-xl border border-slate-900/10 bg-white/95 p-5 sm:flex-row sm:items-center dark:border-white/12 dark:bg-[#2E1001]/90"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Sparkles className="h-4 w-4 text-[#E25303] dark:text-[#FFB58A]" aria-hidden="true" />
                    <h3 className="font-display text-sm font-extrabold text-slate-950 dark:text-white">
                      {flag.label}
                    </h3>
                    {flag.isBeta && (
                      <span className="rounded-md bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-amber-800 dark:bg-amber-400/20 dark:text-amber-300">
                        Beta
                      </span>
                    )}
                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                        flag.isEnabled
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-200 text-slate-700 dark:bg-white/10 dark:text-[#C99B83]'
                      }`}
                    >
                      {flag.isEnabled ? (
                        <>
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          <span>Active for Everyone</span>
                        </>
                      ) : (
                        <span>Off · Hidden</span>
                      )}
                    </span>
                  </div>

                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-[#E8C5B3]">
                    {flag.description}
                  </p>

                  <p className="mt-2 font-mono text-[11px] text-slate-500 dark:text-[#C99B83]">
                    Public Button: &ldquo;{flag.buttonLabel}&rdquo; → {flag.targetPath}
                    {flag.updatedByHandle ? ` · Updated by @${flag.updatedByHandle}` : ''}
                  </p>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy || !canManageFeatures}
                    onClick={() => void handleToggleBetaBadge(flag)}
                    className="rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-white/15 dark:bg-[#160701] dark:text-[#F4D9CA]"
                  >
                    {flag.isBeta ? 'Mark Full Release' : 'Mark Beta'}
                  </button>

                  <button
                    type="button"
                    data-testid={`toggle-feature-${flag.key}`}
                    disabled={busy || !canManageFeatures}
                    onClick={() => void handleToggleEnabled(flag)}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-bold transition-colors disabled:opacity-50 ${
                      flag.isEnabled
                        ? 'border border-red-500/35 bg-red-50 text-red-700 hover:bg-red-100 dark:bg-red-950/45 dark:text-red-300 dark:hover:bg-red-950/70'
                        : 'bg-[#E25303] text-white shadow-xs hover:bg-[#C74602] dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]'
                    }`}
                  >
                    <Power className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {busy
                        ? 'Saving…'
                        : flag.isEnabled
                          ? 'Turn Off Feature'
                          : 'Activate for Everyone'}
                    </span>
                  </button>

                  {!flag.isSystem && canManageFeatures && (
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`Delete ${flag.label}`}
                      onClick={() => void handleDeleteFeature(flag)}
                      className="rounded-lg border border-red-500/30 bg-red-50 p-2 text-red-700 hover:bg-red-100 disabled:opacity-50 dark:bg-red-950/40 dark:text-red-300"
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
    </div>
  );
}
