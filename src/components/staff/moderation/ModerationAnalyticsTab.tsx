import {useCallback, useEffect, useState} from 'react';
import {mapleApiRequest} from '../../../context/PlatformContext';
import type {ModerationAnalyticsData} from './types';

export function ModerationAnalyticsTab() {
  const [range, setRange] = useState<'7d' | '30d' | '90d' | 'all'>('30d');
  const [data, setData] = useState<ModerationAnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (r: '7d' | '30d' | '90d' | 'all') => {
    setLoading(true);
    try {
      const res = await mapleApiRequest<{analytics?: ModerationAnalyticsData}>(
        `/api/v1/staff/moderation/analytics?range=${r}`,
      );
      if (res.ok && res.data.analytics) setData(res.data.analytics);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(range);
  }, [range, load]);

  const maxTrend = Math.max(1, ...(data?.trend.map((t) => t.total) ?? [1]));
  const maxRule = Math.max(1, ...(data?.topRules.map((r) => r.count) ?? [1]));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-[#A5A09B]">
          Moderation Analytics & Activity Breakdown
        </h3>
        <div className="flex gap-1 rounded-lg border border-slate-900/10 bg-white p-1 dark:border-white/12 dark:bg-[#19191D]">
          {(['7d', '30d', '90d', 'all'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRange(r)}
              className={`rounded px-2.5 py-1 text-[11px] font-semibold uppercase ${
                range === r
                  ? 'bg-[#E25303] text-white dark:bg-white dark:text-black'
                  : 'text-slate-600 dark:text-[#A5A09B]'
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {loading || !data ? (
        <div className="rounded-xl border border-slate-900/10 bg-white/95 p-8 text-center text-xs text-slate-500 dark:border-white/12 dark:bg-[#19191D]/90">
          Loading moderation analytics...
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
            {[
              ['Total', data.totals.totalCases],
              ['Warnings', data.totals.warnings],
              ['Timeouts', data.totals.timeouts],
              ['Kicks', data.totals.kicks],
              ['Bans', data.totals.bans],
              ['Auto-Deletes', data.totals.autoDeletes],
              ['Auto Actions', data.totals.autoActions],
              ['Manual Actions', data.totals.moderatorActions],
            ].map(([label, val]) => (
              <div
                key={label as string}
                className="rounded-xl border border-slate-900/10 bg-white/95 p-3 dark:border-white/12 dark:bg-[#19191D]/90"
              >
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-[#8E8780]">
                  {label}
                </p>
                <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                  {val}
                </p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Trend Chart (Auto vs Moderator) */}
            <div className="lg:col-span-7 rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
              <div className="mb-3 flex items-center justify-between">
                <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                  Incident Trend (Auto vs Moderator)
                </h4>
                <div className="flex items-center gap-3 text-[10.5px] text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-xs bg-[#E25303]" /> Auto
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2.5 w-2.5 rounded-xs bg-[#5865F2]" /> Moderator
                  </span>
                </div>
              </div>
              {data.trend.length === 0 ? (
                <p className="py-12 text-center text-xs text-slate-500">
                  No moderation events recorded in this date range.
                </p>
              ) : (
                <svg viewBox="0 0 600 180" className="h-48 w-full">
                  {data.trend.map((pt, idx) => {
                    const slot = 560 / Math.max(1, data.trend.length);
                    const barW = Math.min(34, Math.max(8, slot * 0.62));
                    const x = 24 + idx * slot + (slot - barW) / 2;
                    const autoH = (pt.auto / maxTrend) * 130;
                    const modH = (pt.moderator / maxTrend) * 130;
                    return (
                      <g key={pt.date}>
                        <rect
                          x={x}
                          y={150 - autoH}
                          width={barW}
                          height={autoH}
                          rx={2}
                          fill="#E25303"
                        />
                        <rect
                          x={x}
                          y={150 - autoH - modH}
                          width={barW}
                          height={modH}
                          rx={2}
                          fill="#5865F2"
                        />
                        <text
                          x={x + barW / 2}
                          y={168}
                          textAnchor="middle"
                          fontSize="9"
                          fill="#8E8780"
                        >
                          {pt.date.slice(5)}
                        </text>
                      </g>
                    );
                  })}
                  <line x1="20" y1="150" x2="590" y2="150" stroke="#94a3b8" strokeOpacity="0.3" />
                </svg>
              )}
            </div>

            {/* False-Positive / Dismissed Rate + Top Rules */}
            <div className="lg:col-span-5 space-y-4">
              <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
                <p className="text-[10.5px] font-bold uppercase tracking-wide text-slate-500">
                  Dismissed / Reversed Rate (False-Positive Indicator)
                </p>
                <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                  {data.totals.falsePositiveRate}%
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  {data.totals.dismissed} dismissed · {data.totals.reversed} reversed out of{' '}
                  {data.totals.totalCases} cases
                </p>
              </div>

              <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
                <h4 className="mb-2.5 text-xs font-bold text-slate-900 dark:text-white">
                  Most Triggered Rules
                </h4>
                {data.topRules.length === 0 ? (
                  <p className="text-xs text-slate-500">No rules triggered yet.</p>
                ) : (
                  <div className="space-y-2">
                    {data.topRules.map((r) => (
                      <div key={`${r.category}-${r.ruleLabel}`}>
                        <div className="flex justify-between text-[11px]">
                          <span className="truncate font-mono font-medium text-slate-800 dark:text-[#EAE5E0]">
                            {r.ruleLabel}
                          </span>
                          <span className="font-mono font-bold tabular-nums text-slate-600 dark:text-[#A5A09B]">
                            {r.count}
                          </span>
                        </div>
                        <div className="mt-1 h-1.5 rounded-full bg-slate-200 dark:bg-white/10">
                          <div
                            className="h-1.5 rounded-full bg-[#E25303] dark:bg-[#F09A5A]"
                            style={{width: `${Math.max(4, (r.count / maxRule) * 100)}%`}}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
              <h4 className="mb-2 text-xs font-bold text-slate-900 dark:text-white">
                Channel Activity Breakdown
              </h4>
              <table className="w-full text-left text-xs">
                <tbody className="divide-y divide-slate-900/6 dark:divide-white/6">
                  {data.channelActivity.length === 0 ? (
                    <tr>
                      <td className="py-3 text-slate-500">No channel data yet.</td>
                    </tr>
                  ) : (
                    data.channelActivity.map((c) => (
                      <tr key={c.channelId}>
                        <td className="py-1.5 font-medium text-slate-800 dark:text-[#EAE5E0]">
                          #{c.channelName}
                        </td>
                        <td className="py-1.5 text-right font-mono tabular-nums text-slate-600 dark:text-[#A5A09B]">
                          {c.count}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
              <h4 className="mb-2 text-xs font-bold text-slate-900 dark:text-white">
                Staff Moderation Activity
              </h4>
              <table className="w-full text-left text-xs">
                <tbody className="divide-y divide-slate-900/6 dark:divide-white/6">
                  {data.staffActivity.length === 0 ? (
                    <tr>
                      <td className="py-3 text-slate-500">No staff actions recorded yet.</td>
                    </tr>
                  ) : (
                    data.staffActivity.map((s) => (
                      <tr key={s.moderatorHandle}>
                        <td className="py-1.5 font-medium text-slate-800 dark:text-[#EAE5E0]">
                          {s.moderatorHandle}
                        </td>
                        <td className="py-1.5 text-right font-mono tabular-nums text-slate-600 dark:text-[#A5A09B]">
                          {s.actions} actions · {s.dismissed} dismissed
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
