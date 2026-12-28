import {BarChart3, Loader2, RefreshCw} from 'lucide-react';
import {useCallback, useEffect, useState} from 'react';
import type {CosmeticAnalyticsSummaryDto} from '../../../../shared/cosmeticManagement';
import {mapleApiRequest} from '../../../context/PlatformContext';

export function CosmeticAnalyticsTab() {
  const [data, setData] = useState<CosmeticAnalyticsSummaryDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await mapleApiRequest<{analytics?: CosmeticAnalyticsSummaryDto}>(
      '/api/v1/staff/cosmetics/analytics',
    );
    setLoading(false);
    if (!res.ok || !res.data.analytics) {
      setError(res.data.error ?? 'Could not load analytics.');
      return;
    }
    setData(res.data.analytics);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-xs text-slate-500">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        Loading real database analytics…
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-xl border border-rose-500/35 bg-rose-50 px-4 py-3 text-xs text-rose-700 dark:bg-rose-950/45 dark:text-rose-200">
        {error ?? 'Analytics unavailable.'}
      </div>
    );
  }

  const maxDayTotal = Math.max(
    1,
    ...data.claimsOverTime.map((d) => d.claimed + d.rejected),
  );

  const statCards = [
    {label: 'Total Cosmetics', value: data.totals.totalCosmetics, sub: `${data.totals.publishedCosmetics} published · ${data.totals.draftCosmetics} draft`},
    {label: 'Total Claims', value: data.totals.totalSuccessfulClaims, sub: `${data.totals.uniqueClaimRecipients} unique recipients`},
    {label: 'Rejected Claims', value: data.totals.totalRejectedClaims, sub: 'Logged server-side'},
    {label: 'Active Campaigns', value: data.totals.activeCampaigns, sub: `${data.totals.pausedCampaigns} paused`},
    {label: 'Total Owned Records', value: data.totals.totalOwnedRecords, sub: 'Active player ownerships'},
  ];

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white">
            Cosmetics &amp; Campaign Analytics
          </h3>
          <p className="text-xs text-slate-500 dark:text-[#9A948E]">
            Live database totals — no simulated data, no private claimant identities exposed.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-900/15 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:hover:bg-[#232329] dark:border-white/15 dark:bg-[#19191D] dark:text-[#D2CCC6]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {statCards.map((card) => (
          <div
            key={card.label}
            className="rounded-2xl border border-slate-900/10 bg-white p-4 dark:border-white/10 dark:bg-[#19191D]"
          >
            <p className="text-[11px] font-medium text-slate-500 dark:text-[#9A948E]">{card.label}</p>
            <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-950 dark:text-white">
              {card.value.toLocaleString()}
            </p>
            <p className="mt-0.5 text-[10px] text-slate-500 dark:text-[#8C8680]">{card.sub}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Claims Over Time */}
        <div className="rounded-2xl border border-slate-900/10 bg-white p-5 dark:border-white/10 dark:bg-[#19191D]">
          <h4 className="flex items-center gap-2 font-display text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-[#C7C2BC]">
            <BarChart3 className="h-4 w-4 text-[#E25303]" />
            <span>Claims Over Time (Last 30 Days)</span>
          </h4>
          {data.claimsOverTime.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500 dark:text-[#9A948E]">
              No claim activity recorded yet.
            </p>
          ) : (
            <div className="mt-4 space-y-2">
              {data.claimsOverTime.map((d) => (
                <div key={d.date} className="grid grid-cols-[88px_1fr_76px] items-center gap-2 text-[11px]">
                  <span className="font-mono text-slate-500 dark:text-[#9A948E]">{d.date}</span>
                  <div className="flex h-3 overflow-hidden rounded-full bg-slate-100 dark:bg-white/10">
                    <div
                      className="bg-emerald-500"
                      style={{width: `${(d.claimed / maxDayTotal) * 100}%`}}
                    />
                    <div
                      className="bg-rose-400"
                      style={{width: `${(d.rejected / maxDayTotal) * 100}%`}}
                    />
                  </div>
                  <span className="text-right font-mono tabular-nums text-slate-700 dark:text-[#D2CCC6]">
                    {d.claimed} / {d.rejected}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Rejection Reasons */}
        <div className="rounded-2xl border border-slate-900/10 bg-white p-5 dark:border-white/10 dark:bg-[#19191D]">
          <h4 className="font-display text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-[#C7C2BC]">
            Rejected Claim Reasons
          </h4>
          {data.rejectionReasons.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500 dark:text-[#9A948E]">
              No rejected claims recorded.
            </p>
          ) : (
            <ul className="mt-4 space-y-2">
              {data.rejectionReasons.map((r) => (
                <li
                  key={r.reason}
                  className="flex items-center justify-between gap-3 rounded-lg border border-slate-900/5 bg-slate-50/70 px-3 py-2 text-xs dark:border-white/5 dark:bg-[#121216]"
                >
                  <span className="text-slate-700 dark:text-[#D2CCC6]">{r.label}</span>
                  <span className="font-mono font-bold tabular-nums text-slate-950 dark:text-white">
                    {r.count}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Campaign Performance */}
      <div className="overflow-x-auto rounded-2xl border border-slate-900/10 bg-white dark:border-white/10 dark:bg-[#19191D]">
        <div className="border-b border-slate-900/10 px-5 py-3 dark:border-white/10">
          <h4 className="font-display text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-[#C7C2BC]">
            Campaign Performance
          </h4>
        </div>
        <table className="w-full min-w-[720px] text-left text-xs">
          <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500 dark:bg-[#121216] dark:text-[#9A948E]">
            <tr>
              <th className="px-4 py-2.5">Campaign</th>
              <th className="px-4 py-2.5">Cosmetic</th>
              <th className="px-4 py-2.5">Status</th>
              <th className="px-4 py-2.5">Claimed / Max</th>
              <th className="px-4 py-2.5">Unique</th>
              <th className="px-4 py-2.5">Rejected</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-900/5 dark:divide-white/5">
            {data.campaignPerformance.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-500 dark:text-[#9A948E]">
                  No campaigns yet.
                </td>
              </tr>
            ) : (
              data.campaignPerformance.map((cp) => (
                <tr key={cp.campaignId}>
                  <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-white">{cp.name}</td>
                  <td className="px-4 py-2.5 text-slate-600 dark:text-[#A5A09B]">{cp.cosmeticName}</td>
                  <td className="px-4 py-2.5 capitalize text-slate-700 dark:text-[#D2CCC6]">
                    {cp.effectiveStatus.replace('_', ' ')}
                  </td>
                  <td className="px-4 py-2.5 font-mono tabular-nums text-slate-800 dark:text-[#D2CCC6]">
                    {cp.claimedCount} / {cp.maxTotalClaims ?? '∞'}
                    {cp.fillRatePercent !== null ? ` (${cp.fillRatePercent}%)` : ''}
                  </td>
                  <td className="px-4 py-2.5 font-mono tabular-nums">{cp.uniqueRecipients}</td>
                  <td className="px-4 py-2.5 font-mono tabular-nums text-rose-600 dark:text-rose-300">
                    {cp.rejectedCount}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Ownership Totals */}
      <div className="overflow-x-auto rounded-2xl border border-slate-900/10 bg-white dark:border-white/10 dark:bg-[#19191D]">
        <div className="border-b border-slate-900/10 px-5 py-3 dark:border-white/10">
          <h4 className="font-display text-xs font-bold uppercase tracking-wide text-slate-700 dark:text-[#C7C2BC]">
            Cosmetic Ownership Totals
          </h4>
        </div>
        <table className="w-full min-w-[600px] text-left text-xs">
          <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500 dark:bg-[#121216] dark:text-[#9A948E]">
            <tr>
              <th className="px-4 py-2.5">Cosmetic</th>
              <th className="px-4 py-2.5">Category</th>
              <th className="px-4 py-2.5">Owned</th>
              <th className="px-4 py-2.5">Purchases</th>
              <th className="px-4 py-2.5">Free Claims</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-900/5 dark:divide-white/5">
            {data.cosmeticOwnership.map((co) => (
              <tr key={co.cosmeticId}>
                <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-white">{co.name}</td>
                <td className="px-4 py-2.5 text-slate-600 dark:text-[#A5A09B]">{co.category}</td>
                <td className="px-4 py-2.5 font-mono font-bold tabular-nums">{co.ownedCount}</td>
                <td className="px-4 py-2.5 font-mono tabular-nums">{co.purchasesCount}</td>
                <td className="px-4 py-2.5 font-mono tabular-nums">{co.claimsCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
