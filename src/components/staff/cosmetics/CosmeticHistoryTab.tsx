import {History, Loader2, RefreshCw} from 'lucide-react';
import {useCallback, useEffect, useState} from 'react';
import type {CosmeticChangeHistoryDto} from '../../../../shared/cosmeticManagement';
import {mapleApiRequest} from '../../../context/PlatformContext';

export function CosmeticHistoryTab() {
  const [items, setItems] = useState<CosmeticChangeHistoryDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await mapleApiRequest<{history?: CosmeticChangeHistoryDto[]}>(
      '/api/v1/staff/cosmetics/history?limit=150',
    );
    setLoading(false);
    if (!res.ok) {
      setError(res.data.error ?? 'Could not load change history.');
      return;
    }
    setItems(Array.isArray(res.data.history) ? res.data.history : []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = query.trim()
    ? items.filter((h) => {
        const q = query.trim().toLowerCase();
        return (
          h.summary.toLowerCase().includes(q) ||
          h.actorHandle.toLowerCase().includes(q) ||
          h.actionType.toLowerCase().includes(q) ||
          (h.cosmeticName ?? '').toLowerCase().includes(q) ||
          (h.campaignName ?? '').toLowerCase().includes(q)
        );
      })
    : items;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter by actor, cosmetic, campaign, or action…"
          className="w-full max-w-sm rounded-xl border border-slate-900/15 bg-white px-3 py-2 text-xs text-slate-900 dark:border-white/15 dark:bg-[#19191D] dark:text-white"
        />
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-900/15 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:hover:bg-[#232329] dark:border-white/15 dark:bg-[#19191D] dark:text-[#D2CCC6]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/35 bg-rose-50 px-4 py-3 text-xs text-rose-700 dark:bg-rose-950/45 dark:text-rose-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-14 text-xs text-slate-500">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          Loading change history…
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-900/10 bg-white py-14 text-center dark:border-white/10 dark:bg-[#19191D]">
          <History className="h-6 w-6 text-slate-400" />
          <p className="mt-2 text-xs text-slate-500 dark:text-[#9A948E]">No change history recorded yet.</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((entry) => (
            <article
              key={entry.id}
              className="rounded-xl border border-slate-900/10 bg-white p-4 text-xs dark:border-white/10 dark:bg-[#19191D]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md bg-[#E25303]/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#E25303] dark:text-[#F09A5A]">
                    {entry.actionType.replace(/_/g, ' ')}
                  </span>
                  <span className="font-semibold text-slate-900 dark:text-white">{entry.actorHandle}</span>
                  {entry.cosmeticName && (
                    <span className="text-slate-500 dark:text-[#9A948E]">· {entry.cosmeticName}</span>
                  )}
                </div>
                <span className="font-mono text-[11px] text-slate-500 dark:text-[#9A948E]">
                  {new Date(entry.createdAtIso).toLocaleString()}
                </span>
              </div>
              <p className="mt-1.5 text-slate-700 dark:text-[#D2CCC6]">{entry.summary}</p>
              {entry.changes.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {entry.changes.slice(0, 8).map((c, idx) => (
                    <span
                      key={`${entry.id}-${c.field}-${idx}`}
                      className="rounded-md border border-slate-900/10 bg-slate-50 px-2 py-0.5 font-mono text-[10px] text-slate-600 dark:border-white/10 dark:bg-[#121216] dark:text-[#A5A09B]"
                    >
                      {c.field}: {JSON.stringify(c.before)} → {JSON.stringify(c.after)}
                    </span>
                  ))}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
