import {FormEvent, useCallback, useEffect, useState} from 'react';
import {History, Pause, Play, Plus, Trash2, Zap} from 'lucide-react';
import type {StoreCosmeticDto} from '../../../../shared/bbmodel';
import {mapleApiRequest} from '../../../context/PlatformContext';

interface CampaignRow {
  id: string;
  cosmeticId: string;
  cosmeticName?: string;
  name: string;
  description: string;
  status: string;
  effectiveStatus: string;
  visibility: string;
  maxTotalClaims: number | null;
  claimedCount: number;
  perAccountLimit: number;
  startsAtIso: string | null;
  endsAtIso: string | null;
  requireMaplePlus: boolean;
  emergencyPaused: boolean;
}

interface AuditLogRow {
  id: string;
  cosmeticId: string | null;
  campaignId: string | null;
  actorHandle: string;
  actionType: string;
  summary: string;
  createdAtIso: string;
}

export function StaffCosmeticCampaignsPanel({
  cosmetics,
  canEdit,
  mode,
  onFeedback,
}: {
  cosmetics: StoreCosmeticDto[];
  canEdit: boolean;
  mode: 'campaigns' | 'audit';
  onFeedback: (feedback: {ok: boolean; text: string}) => void;
}) {
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [showCreate, setShowCreate] = useState(false);
  const [cosmeticId, setCosmeticId] = useState(cosmetics[0]?.id ?? '');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [maxTotalClaims, setMaxTotalClaims] = useState('');
  const [perAccountLimit, setPerAccountLimit] = useState('1');
  const [endsAt, setEndsAt] = useState('');
  const [requireMaplePlus, setRequireMaplePlus] = useState(false);

  useEffect(() => {
    if (!cosmeticId && cosmetics[0]?.id) setCosmeticId(cosmetics[0].id);
  }, [cosmetics, cosmeticId]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      if (mode === 'campaigns') {
        const res = await mapleApiRequest<{campaigns: CampaignRow[]}>(
          '/api/v1/staff/cosmetics/campaigns',
        );
        if (res.ok) setCampaigns(res.data.campaigns ?? []);
      } else {
        const res = await mapleApiRequest<{logs: AuditLogRow[]}>(
          '/api/v1/staff/cosmetics/distribution-logs?limit=100',
        );
        if (res.ok) setLogs(res.data.logs ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit || !cosmeticId || !name.trim()) return;
    setBusy(true);
    try {
      const res = await mapleApiRequest<{campaign: CampaignRow; error?: string}>(
        '/api/v1/staff/cosmetics/campaigns',
        {
          method: 'POST',
          body: JSON.stringify({
            cosmeticId,
            name: name.trim(),
            description: description.trim(),
            status: 'active',
            visibility: 'public',
            maxTotalClaims: maxTotalClaims.trim()
              ? Math.max(1, Math.round(Number(maxTotalClaims) || 1))
              : null,
            perAccountLimit: Math.max(1, Math.round(Number(perAccountLimit) || 1)),
            endsAtIso: endsAt.trim() ? new Date(endsAt).toISOString() : null,
            requireVerifiedMinecraft: true,
            requireMaplePlus,
            autoCloseAtLimit: true,
            retainAfterEnd: true,
          }),
        },
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not create campaign.'});
        return;
      }
      onFeedback({ok: true, text: `Created free claim campaign "${res.data.campaign.name}".`});
      setName('');
      setDescription('');
      setMaxTotalClaims('');
      setEndsAt('');
      setRequireMaplePlus(false);
      setShowCreate(false);
      await loadData();
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePause = async (c: CampaignRow) => {
    if (!canEdit) return;
    setBusy(true);
    try {
      const nextPaused = !c.emergencyPaused && c.status !== 'paused';
      const res = await mapleApiRequest<{campaign: CampaignRow; error?: string}>(
        `/api/v1/staff/cosmetics/campaigns/${encodeURIComponent(c.id)}/pause`,
        {
          method: 'POST',
          body: JSON.stringify({paused: nextPaused}),
        },
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not update campaign.'});
        return;
      }
      onFeedback({
        ok: true,
        text: `${nextPaused ? 'Paused' : 'Resumed'} campaign "${c.name}".`,
      });
      await loadData();
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (c: CampaignRow) => {
    if (!canEdit) return;
    setBusy(true);
    try {
      const res = await mapleApiRequest<{ok?: boolean; error?: string}>(
        `/api/v1/staff/cosmetics/campaigns/${encodeURIComponent(c.id)}`,
        {method: 'DELETE'},
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not delete campaign.'});
        return;
      }
      onFeedback({ok: true, text: `Deleted campaign "${c.name}".`});
      await loadData();
    } finally {
      setBusy(false);
    }
  };

  if (mode === 'audit') {
    return (
      <div className="rounded-xl border border-slate-900/10 bg-white/95 p-5 dark:border-white/12 dark:bg-[#19191D]/90">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-[#E25303]" />
          <div>
            <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white">
              Distribution Audit Logs
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
              Every availability update, free-for-everyone unlock, bulk grant, revocation, and campaign action is recorded here.
            </p>
          </div>
        </div>
        {loading ? (
          <p className="mt-4 text-xs text-slate-500 dark:text-[#A5A09B]">Loading audit logs…</p>
        ) : logs.length === 0 ? (
          <p className="mt-4 text-xs text-slate-500 dark:text-[#A5A09B]">
            No distribution events recorded yet.
          </p>
        ) : (
          <div className="mt-3 divide-y divide-slate-900/[0.06] dark:divide-white/[0.06]">
            {logs.map((log) => (
              <div key={log.id} className="flex flex-wrap items-start justify-between gap-2 py-2.5 text-xs">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-slate-900/[0.06] px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-slate-700 dark:bg-white/10 dark:text-[#D2CCC6]">
                      {log.actionType}
                    </span>
                    <span className="font-semibold text-slate-950 dark:text-white">
                      {log.actorHandle}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600 dark:text-[#B5AFA9]">{log.summary}</p>
                </div>
                <span className="shrink-0 font-mono text-[10px] text-slate-500 dark:text-[#9A948E]">
                  {log.createdAtIso.replace('T', ' ').slice(0, 19)} UTC
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-900/10 bg-white/95 p-5 dark:border-white/12 dark:bg-[#19191D]/90">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Zap className="h-4 w-4 text-[#E25303]" />
            <div>
              <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white">
                Global Free Claim Campaigns
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                Launch optional limited-time or capped giveaway campaigns. Direct free claims also work without creating a campaign.
              </p>
            </div>
          </div>
          {canEdit && (
            <button
              type="button"
              onClick={() => setShowCreate((p) => !p)}
              className="inline-flex items-center gap-1 rounded-lg bg-[#E25303] px-3 py-2 text-xs font-bold text-white hover:bg-[#C74602]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{showCreate ? 'Cancel' : 'New Campaign'}</span>
            </button>
          )}
        </div>

        {showCreate && canEdit && (
          <form onSubmit={(e) => void handleCreate(e)} className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-900/10 pt-4 sm:grid-cols-2 dark:border-white/10">
            <div>
              <label className="block text-[10px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                Cosmetic
              </label>
              <select
                required
                value={cosmeticId}
                onChange={(e) => setCosmeticId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-2.5 py-2 text-xs font-semibold text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              >
                {cosmetics.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                Campaign Name
              </label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Winter Launch Drop"
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                Global Claim Cap (blank = unlimited)
              </label>
              <input
                type="number"
                min={1}
                value={maxTotalClaims}
                onChange={(e) => setMaxTotalClaims(e.target.value)}
                placeholder="Unlimited"
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                End Date (optional UTC)
              </label>
              <input
                type="datetime-local"
                value={endsAt}
                onChange={(e) => setEndsAt(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase text-slate-500 dark:text-[#A5A09B]">
                Per Account Limit
              </label>
              <input
                type="number"
                min={1}
                value={perAccountLimit}
                onChange={(e) => setPerAccountLimit(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
            </div>
            <label className="mt-5 inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
              <input
                type="checkbox"
                checked={requireMaplePlus}
                onChange={(e) => setRequireMaplePlus(e.target.checked)}
              />
              <span>Require Maple+</span>
            </label>
            <div className="sm:col-span-2">
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Campaign description…"
                className="w-full rounded-lg border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 dark:border-white/15 dark:bg-[#141416] dark:text-white"
              />
            </div>
            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                Create &amp; Activate Campaign
              </button>
            </div>
          </form>
        )}

        {loading ? (
          <p className="mt-4 text-xs text-slate-500 dark:text-[#A5A09B]">Loading campaigns…</p>
        ) : campaigns.length === 0 ? (
          <p className="mt-4 text-xs text-slate-500 dark:text-[#A5A09B]">
            No campaigns configured yet.
          </p>
        ) : (
          <div className="mt-4 space-y-2.5">
            {campaigns.map((c) => {
              const paused = c.emergencyPaused || c.status === 'paused';
              return (
                <div
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-900/10 bg-slate-50 p-3.5 text-xs dark:border-white/10 dark:bg-[#141416]"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-bold text-slate-950 dark:text-white">{c.name}</p>
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                          paused
                            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                            : c.effectiveStatus === 'active'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-slate-200 text-slate-700 dark:bg-white/10 dark:text-[#A5A09B]'
                        }`}
                      >
                        {paused ? 'Paused' : c.effectiveStatus}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-600 dark:text-[#A5A09B]">
                      {c.cosmeticName ?? c.cosmeticId} · Claimed{' '}
                      <span className="font-mono font-semibold">
                        {c.claimedCount}
                        {c.maxTotalClaims ? ` / ${c.maxTotalClaims}` : ' / ∞'}
                      </span>
                      {c.requireMaplePlus ? ' · Maple+ Only' : ''}
                      {c.endsAtIso ? ` · Ends ${c.endsAtIso.slice(0, 10)}` : ''}
                    </p>
                  </div>
                  {canEdit && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleTogglePause(c)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-white/15 dark:bg-[#1E1E24] dark:text-white"
                      >
                        {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                        <span>{paused ? 'Resume' : 'Pause'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        aria-label={`Delete campaign ${c.name}`}
                        onClick={() => void handleDelete(c)}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 bg-red-50 px-2 py-1.5 text-[11px] font-semibold text-red-700 hover:bg-red-100 dark:bg-red-950/35 dark:text-red-300"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
