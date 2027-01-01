import {AlertCircle, ArrowUpRight, ChevronRight, RefreshCw} from 'lucide-react';
import {
  computeSharePercent,
  formatAuditActionLabel,
  formatBalanceDelta,
  formatPanelMoney,
  formatRelativeTimestamp,
  summarizeFinancialLogs,
  summarizePanelAccess,
  summarizePunishments,
  summarizeWebhookEvents,
} from '../../lib/panelDashboardMetrics';
import type {
  AdminAuditLogRecord,
  FinancialAuditLogRecord,
  PanelAccessEmailRecord,
  PunishmentRecordDto,
  StaffOverviewStats,
  StaffPaymentRecord,
} from '../../types/platform';
import {BentoGrid, PanelSectionHeader, PanelSurface} from '../panel/PanelBentoGrid';
import type {StaffNavSection} from './StaffSidebarNav';

interface StaffOverviewBentoProps {
  overview: StaffOverviewStats | null;
  payments: readonly StaffPaymentRecord[];
  punishments: readonly PunishmentRecordDto[];
  webhookEvents: readonly Parameters<typeof summarizeWebhookEvents>[0][number][];
  auditLogs: readonly AdminAuditLogRecord[];
  financialLogs: readonly FinancialAuditLogRecord[];
  panelAccessEntries: readonly PanelAccessEmailRecord[];
  rootAccessEmails: readonly string[];
  canAccessSupportAgent: boolean;
  canAccessSupportAdmin: boolean;
  isLoading: boolean;
  loadError: string | null;
  lastRefreshedAt: Date | null;
  onSelectSection: (section: StaffNavSection) => void;
  onRefresh: () => void;
  onOpenSupportAgent: () => void;
  onOpenSupportAdmin: () => void;
  onOpenPartnershipsAdmin: () => void;
  formatPaymentLabel: (payment: StaffPaymentRecord) => string;
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6" aria-label="Loading dashboard metrics">
      <div className="h-[108px] animate-pulse rounded-xl border border-slate-900/[0.08] bg-white motion-reduce:animate-none dark:border-white/[0.09] dark:bg-[#141417]" />
      <BentoGrid>
        <div className="h-[340px] animate-pulse rounded-xl border border-slate-900/[0.08] bg-white motion-reduce:animate-none xl:col-span-7 dark:border-white/[0.09] dark:bg-[#141417]" />
        <div className="h-[340px] animate-pulse rounded-xl border border-slate-900/[0.08] bg-white motion-reduce:animate-none xl:col-span-5 dark:border-white/[0.09] dark:bg-[#141417]" />
      </BentoGrid>
      <div className="h-[240px] animate-pulse rounded-xl border border-slate-900/[0.08] bg-white motion-reduce:animate-none dark:border-white/[0.09] dark:bg-[#141417]" />
    </div>
  );
}

function getPaymentStatusClass(status: string): string {
  const normalized = status.trim().toLowerCase();
  if (normalized === 'completed') return 'text-emerald-700 dark:text-emerald-400';
  if (normalized === 'pending') return 'text-amber-700 dark:text-amber-400';
  if (normalized === 'refunded' || normalized === 'disputed' || normalized === 'failed') {
    return 'text-red-700 dark:text-red-400';
  }
  return 'text-slate-600 dark:text-[#A5A09B]';
}

function formatStatusLabel(status: string): string {
  if (!status) return 'Unknown';
  return status.charAt(0).toUpperCase() + status.slice(1).toLowerCase();
}

export function StaffOverviewBento({
  overview,
  payments,
  punishments,
  webhookEvents,
  auditLogs,
  financialLogs,
  panelAccessEntries,
  rootAccessEmails,
  canAccessSupportAgent,
  isLoading,
  loadError,
  onSelectSection,
  onRefresh,
  onOpenSupportAgent,
  onOpenPartnershipsAdmin,
  formatPaymentLabel,
}: StaffOverviewBentoProps) {
  if (isLoading && !overview) {
    return <DashboardSkeleton />;
  }

  const webhookSummary = summarizeWebhookEvents(webhookEvents);
  const punishmentSummary = summarizePunishments(punishments);
  const financialSummary = summarizeFinancialLogs(financialLogs);
  const accessSummary = summarizePanelAccess(panelAccessEntries, rootAccessEmails);

  const recentPayments = payments.slice(0, 5);
  const recentAuditLogs = auditLogs.slice(0, 5);
  const restrictedCount = overview ? overview.suspendedPlayers + overview.bannedPlayers : 0;

  const coverageRows = overview
    ? [
        {
          label: 'Minecraft linked',
          count: overview.minecraftLinkedCount,
          pct: computeSharePercent(overview.minecraftLinkedCount, overview.totalPlayers),
          accent: false,
        },
        {
          label: 'Discord linked',
          count: overview.discordLinkedCount,
          pct: computeSharePercent(overview.discordLinkedCount, overview.totalPlayers),
          accent: false,
        },
        {
          label: 'Maple+ subscribers',
          count: overview.maplePlusSubscribersCount,
          pct: computeSharePercent(overview.maplePlusSubscribersCount, overview.totalPlayers),
          accent: true,
        },
        {
          label: 'Beta testers',
          count: overview.betaTesters,
          pct: computeSharePercent(overview.betaTesters, overview.totalPlayers),
          accent: false,
        },
      ]
    : [];

  return (
    <div className="space-y-6" aria-label="Maple Panel overview dashboard">
      {loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/25 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-400/25 dark:bg-red-950/35 dark:text-red-200"
        >
          <span className="flex items-center gap-2 font-medium">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{loadError}</span>
          </span>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/25 bg-white px-2.5 py-1 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40 motion-reduce:transition-none dark:bg-[#141417] dark:text-red-200 dark:hover:bg-red-950/50"
          >
            <RefreshCw className="h-3 w-3" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Band 1: Unified single-surface KPI ledger */}
      <PanelSurface aria-label="Key platform metrics" className="overflow-hidden">
        <div className="grid grid-cols-1 divide-y divide-slate-900/[0.07] sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 dark:divide-white/[0.08]">
          <button
            type="button"
            onClick={() => onSelectSection('payments')}
            className="group flex flex-col justify-between p-5 text-left transition-colors hover:bg-slate-50/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#E25303]/45 motion-reduce:transition-none sm:border-r sm:border-b sm:border-slate-900/[0.07] lg:border-b-0 dark:hover:bg-white/[0.025] dark:sm:border-white/[0.08]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-[#9A948E]">
                Completed revenue
              </span>
              <ArrowUpRight
                className="h-3.5 w-3.5 text-slate-300 transition-colors group-hover:text-slate-600 motion-reduce:transition-none dark:text-[#4F4A45] dark:group-hover:text-[#D2CCC6]"
                aria-hidden="true"
              />
            </div>
            <p className="mt-2 font-mono text-2xl font-bold tracking-tight tabular-nums text-slate-950 dark:text-[#F5F3F1]">
              {overview ? formatPanelMoney(overview.completedRevenueCents, 'USD') : '—'}
            </p>
            <p className="mt-1 font-mono text-[11px] tabular-nums text-slate-500 dark:text-[#9A948E]">
              {overview
                ? `${overview.completedPaymentsCount.toLocaleString()} completed · ${overview.pendingPaymentsCount.toLocaleString()} pending`
                : 'Unavailable'}
            </p>
          </button>

          <button
            type="button"
            onClick={() => onSelectSection('players')}
            className="group flex flex-col justify-between p-5 text-left transition-colors hover:bg-slate-50/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#E25303]/45 motion-reduce:transition-none sm:border-b sm:border-slate-900/[0.07] lg:border-r lg:border-b-0 dark:hover:bg-white/[0.025] dark:sm:border-white/[0.08]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-[#9A948E]">
                Total players
              </span>
              <ArrowUpRight
                className="h-3.5 w-3.5 text-slate-300 transition-colors group-hover:text-slate-600 motion-reduce:transition-none dark:text-[#4F4A45] dark:group-hover:text-[#D2CCC6]"
                aria-hidden="true"
              />
            </div>
            <p className="mt-2 font-mono text-2xl font-bold tracking-tight tabular-nums text-slate-950 dark:text-[#F5F3F1]">
              {overview ? overview.totalPlayers.toLocaleString() : '—'}
            </p>
            <p className="mt-1 font-mono text-[11px] tabular-nums text-slate-500 dark:text-[#9A948E]">
              {overview
                ? `${overview.activePlayers.toLocaleString()} active · ${restrictedCount.toLocaleString()} restricted`
                : 'Unavailable'}
            </p>
          </button>

          <button
            type="button"
            onClick={() => onSelectSection('financial')}
            className="group flex flex-col justify-between p-5 text-left transition-colors hover:bg-slate-50/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#E25303]/45 motion-reduce:transition-none sm:border-r sm:border-slate-900/[0.07] dark:hover:bg-white/[0.025] dark:sm:border-white/[0.08]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-[#9A948E]">
                Shards issued
              </span>
              <ArrowUpRight
                className="h-3.5 w-3.5 text-slate-300 transition-colors group-hover:text-slate-600 motion-reduce:transition-none dark:text-[#4F4A45] dark:group-hover:text-[#D2CCC6]"
                aria-hidden="true"
              />
            </div>
            <p className="mt-2 font-mono text-2xl font-bold tracking-tight tabular-nums text-slate-950 dark:text-[#F5F3F1]">
              {overview ? overview.totalShardsIssued.toLocaleString() : '—'}
            </p>
            <p className="mt-1 font-mono text-[11px] tabular-nums text-slate-500 dark:text-[#9A948E]">
              {overview
                ? `${overview.totalPaymentsCount.toLocaleString()} total orders`
                : 'Unavailable'}
            </p>
          </button>

          {canAccessSupportAgent ? (
            <button
              type="button"
              onClick={onOpenSupportAgent}
              className="group flex flex-col justify-between p-5 text-left transition-colors hover:bg-slate-50/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#E25303]/45 motion-reduce:transition-none dark:hover:bg-white/[0.025]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500 dark:text-[#9A948E]">
                  Support queue
                </span>
                <ArrowUpRight
                  className="h-3.5 w-3.5 text-slate-300 transition-colors group-hover:text-slate-600 motion-reduce:transition-none dark:text-[#4F4A45] dark:group-hover:text-[#D2CCC6]"
                  aria-hidden="true"
                />
              </div>
              <p className="mt-2 font-mono text-2xl font-bold tracking-tight tabular-nums text-slate-950 dark:text-[#F5F3F1]">
                {overview ? `${overview.openTicketsCount.toLocaleString()} open` : '—'}
              </p>
              <p className="mt-1 font-mono text-[11px] tabular-nums text-slate-500 dark:text-[#9A948E]">
                {overview
                  ? `${overview.inProgressTicketsCount.toLocaleString()} in progress`
                  : 'Unavailable'}
              </p>
            </button>
          ) : (
            <div className="flex flex-col justify-between p-5">
              <span className="text-xs font-medium text-slate-500 dark:text-[#9A948E]">
                Support queue
              </span>
              <p className="mt-2 font-mono text-2xl font-bold tracking-tight tabular-nums text-slate-950 dark:text-[#F5F3F1]">
                {overview ? `${overview.openTicketsCount.toLocaleString()} open` : '—'}
              </p>
              <p className="mt-1 font-mono text-[11px] tabular-nums text-slate-500 dark:text-[#9A948E]">
                {overview
                  ? `${overview.inProgressTicketsCount.toLocaleString()} in progress`
                  : 'Unavailable'}
              </p>
            </div>
          )}
        </div>
      </PanelSurface>

      {/* Band 2: Asymmetric primary split — Data Table (7) + Real Coverage & Health (5) */}
      <BentoGrid aria-label="Operational summary">
        <PanelSurface
          aria-label="Recent payments"
          className="flex flex-col overflow-hidden xl:col-span-7"
        >
          <div className="border-b border-slate-900/[0.07] px-5 py-4 dark:border-white/[0.08]">
            <PanelSectionHeader
              title="Recent payments"
              description={
                financialSummary.latestCreatedAtIso
                  ? `Latest ledger entry ${formatRelativeTimestamp(financialSummary.latestCreatedAtIso)}`
                  : 'Store orders and manual grants'
              }
              actionLabel="View all"
              onAction={() => onSelectSection('payments')}
            />
          </div>

          {recentPayments.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center px-5 py-12 text-center">
              <p className="text-sm font-medium text-slate-700 dark:text-[#D2CCC6]">
                No payments recorded yet
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-[#9A948E]">
                Completed Tebex checkouts and manual grants will appear here.
              </p>
            </div>
          ) : (
            <>
              {/* Mobile stacked list (zero horizontal scroll at 390px) */}
              <ul className="divide-y divide-slate-900/[0.06] sm:hidden dark:divide-white/[0.06]">
                {recentPayments.map((payment) => (
                  <li key={payment.id}>
                    <button
                      type="button"
                      onClick={() => onSelectSection('payments')}
                      className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50/90 motion-reduce:transition-none dark:hover:bg-white/[0.025]"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-medium text-slate-950 dark:text-[#F5F3F1]">
                          {payment.bundleName}
                        </p>
                        <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-[#9A948E]">
                          {payment.playerHandle} · {formatRelativeTimestamp(payment.createdAtIso)}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-mono text-xs font-medium tabular-nums text-slate-900 dark:text-[#F5F3F1]">
                          {formatPaymentLabel(payment)}
                        </p>
                        <p className={`mt-0.5 text-[11px] font-medium ${getPaymentStatusClass(payment.status)}`}>
                          {formatStatusLabel(payment.status)}
                        </p>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>

              {/* Tablet / Desktop crisp data table */}
              <div className="hidden flex-1 overflow-x-auto sm:block">
                <table className="w-full min-w-[460px] border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-slate-900/[0.07] text-[11px] font-medium text-slate-500 dark:border-white/[0.08] dark:text-[#8E8882]">
                      <th className="py-2.5 pl-5 pr-3 font-medium">Order</th>
                      <th className="py-2.5 px-3 text-right font-medium">Amount</th>
                      <th className="py-2.5 px-3 font-medium">Status</th>
                      <th className="py-2.5 pl-3 pr-5 text-right font-medium">When</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-900/[0.06] dark:divide-white/[0.06]">
                    {recentPayments.map((payment) => (
                      <tr
                        key={payment.id}
                        onClick={() => onSelectSection('payments')}
                        className="cursor-pointer transition-colors hover:bg-slate-50/90 motion-reduce:transition-none dark:hover:bg-white/[0.025]"
                      >
                        <td className="py-3.5 pl-5 pr-3">
                          <p className="font-medium text-slate-950 dark:text-[#F5F3F1]">
                            {payment.bundleName}
                          </p>
                          <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-[#9A948E]">
                            {payment.playerHandle}
                          </p>
                        </td>
                        <td className="whitespace-nowrap py-3.5 px-3 text-right font-mono text-xs font-medium tabular-nums text-slate-900 dark:text-[#F5F3F1]">
                          {formatPaymentLabel(payment)}
                        </td>
                        <td className="whitespace-nowrap py-3.5 px-3">
                          <span
                            className={`text-xs font-medium ${getPaymentStatusClass(payment.status)}`}
                          >
                            {formatStatusLabel(payment.status)}
                          </span>
                        </td>
                        <td className="whitespace-nowrap py-3.5 pl-3 pr-5 text-right font-mono text-[11px] tabular-nums text-slate-500 dark:text-[#9A948E]">
                          {formatRelativeTimestamp(payment.createdAtIso)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between border-t border-slate-900/[0.06] px-5 py-2.5 text-[11px] text-slate-500 dark:border-white/[0.06] dark:text-[#8E8882]">
                <span className="font-mono tabular-nums">
                  Showing {recentPayments.length} of{' '}
                  {overview ? overview.totalPaymentsCount.toLocaleString() : payments.length} orders
                </span>
                <button
                  type="button"
                  onClick={() => onSelectSection('payments')}
                  className="font-medium text-slate-600 transition-colors hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303]/45 motion-reduce:transition-none dark:text-[#A5A09B] dark:hover:text-[#F5F3F1]"
                >
                  Open ledger
                </button>
              </div>
            </>
          )}
        </PanelSurface>

        <div className="flex flex-col gap-5 xl:col-span-5">
          {/* Visually distinct proportional bar module built from real overview ratios */}
          <PanelSurface aria-label="Account coverage" className="p-5">
            <PanelSectionHeader
              title="Account coverage"
              description={
                overview
                  ? `Share of ${overview.totalPlayers.toLocaleString()} total players`
                  : 'Waiting for overview metrics'
              }
              actionLabel="Players"
              onAction={() => onSelectSection('players')}
            />

            {coverageRows.length === 0 ? (
              <p className="mt-6 text-xs text-slate-500 dark:text-[#9A948E]">
                Coverage breakdown unavailable.
              </p>
            ) : (
              <div className="mt-4 space-y-3.5">
                {coverageRows.map((row) => (
                  <div key={row.label} className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="font-medium text-slate-700 dark:text-[#D2CCC6]">
                        {row.label}
                      </span>
                      <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-[#9A948E]">
                        <span className="font-semibold text-slate-900 dark:text-[#F5F3F1]">
                          {row.count.toLocaleString()}
                        </span>
                        <span className="mx-1" aria-hidden="true">
                          ·
                        </span>
                        <span>{row.pct}%</span>
                      </span>
                    </div>
                    <div
                      role="progressbar"
                      aria-valuenow={row.pct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={`${row.label}: ${row.pct}%`}
                      className="h-1.5 w-full overflow-hidden rounded-full bg-slate-900/[0.06] dark:bg-white/[0.08]"
                    >
                      <div
                        className={`h-full rounded-full ${
                          row.accent
                            ? 'bg-[#E25303] dark:bg-[#E47735]'
                            : 'bg-slate-800/80 dark:bg-[#D2CCC6]'
                        }`}
                        style={{width: `${row.pct}%`}}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </PanelSurface>

          {/* Compact borderless 3-row operational summary */}
          <PanelSurface aria-label="Operational summary" className="overflow-hidden">
            <div className="border-b border-slate-900/[0.07] px-5 py-3.5 dark:border-white/[0.08]">
              <PanelSectionHeader title="Operational summary" />
            </div>
            <div className="divide-y divide-slate-900/[0.06] dark:divide-white/[0.06]">
              <button
                type="button"
                onClick={() => onSelectSection('webhooks')}
                className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition-colors hover:bg-slate-50/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#E25303]/45 motion-reduce:transition-none dark:hover:bg-white/[0.025]"
              >
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-slate-900 dark:text-[#F5F3F1]">
                    Tebex webhooks
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-[#9A948E]">
                    {webhookSummary.processed} processed ·{' '}
                    <span
                      className={
                        webhookSummary.failed > 0 || webhookSummary.invalidSignature > 0
                          ? 'font-medium text-red-700 dark:text-red-400'
                          : ''
                      }
                    >
                      {webhookSummary.failed} failed
                    </span>
                    {webhookSummary.invalidSignature > 0
                      ? ` · ${webhookSummary.invalidSignature} invalid sig`
                      : ''}
                  </p>
                </div>
                <ChevronRight
                  className="h-4 w-4 shrink-0 text-slate-400 dark:text-[#6E6862]"
                  aria-hidden="true"
                />
              </button>

              <button
                type="button"
                onClick={() => onSelectSection('punishments')}
                className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition-colors hover:bg-slate-50/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#E25303]/45 motion-reduce:transition-none dark:hover:bg-white/[0.025]"
              >
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-slate-900 dark:text-[#F5F3F1]">
                    Moderation &amp; safety
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-[#9A948E]">
                    {punishmentSummary.active} active · DC {punishmentSummary.discord} · MC{' '}
                    {punishmentSummary.minecraft} · Acct {punishmentSummary.account}
                  </p>
                </div>
                <ChevronRight
                  className="h-4 w-4 shrink-0 text-slate-400 dark:text-[#6E6862]"
                  aria-hidden="true"
                />
              </button>

              <button
                type="button"
                onClick={() => onSelectSection('access')}
                className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition-colors hover:bg-slate-50/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#E25303]/45 motion-reduce:transition-none dark:hover:bg-white/[0.025]"
              >
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-slate-900 dark:text-[#F5F3F1]">
                    Panel access
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-[#9A948E]">
                    {accessSummary.entryCount} staff · {accessSummary.rootCount} root ·{' '}
                    {accessSummary.adminCount}A / {accessSummary.staffCount}S /{' '}
                    {accessSummary.moderatorCount}M
                  </p>
                </div>
                <ChevronRight
                  className="h-4 w-4 shrink-0 text-slate-400 dark:text-[#6E6862]"
                  aria-hidden="true"
                />
              </button>
            </div>
          </PanelSurface>
        </div>
      </BentoGrid>

      {/* Band 3: Full-width administrative balance audit table */}
      <PanelSurface aria-label="Recent administrative activity" className="overflow-hidden">
        <div className="border-b border-slate-900/[0.07] px-5 py-4 dark:border-white/[0.08]">
          <PanelSectionHeader
            title="Recent balance audit"
            description="Latest shard adjustments and automated reversals"
            actionLabel="Full audit"
            onAction={() => onSelectSection('audit')}
          />
        </div>

        {recentAuditLogs.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-[#D2CCC6]">
              No audit entries yet
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-[#9A948E]">
              Administrative shard grants, removals, and chargeback reversals are logged here.
            </p>
          </div>
        ) : (
          <>
            {/* Mobile stacked audit feed */}
            <ul className="divide-y divide-slate-900/[0.06] sm:hidden dark:divide-white/[0.06]">
              {recentAuditLogs.map((log) => {
                const delta = formatBalanceDelta(log.previousBalance, log.newBalance);
                return (
                  <li key={log.id}>
                    <button
                      type="button"
                      onClick={() => onSelectSection('audit')}
                      className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50/90 motion-reduce:transition-none dark:hover:bg-white/[0.025]"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-medium text-slate-950 dark:text-[#F5F3F1]">
                          {formatAuditActionLabel(log.actionType)}
                        </p>
                        <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-[#9A948E]">
                          {log.actorHandle} → {log.targetHandle} ·{' '}
                          {formatRelativeTimestamp(log.createdAtIso)}
                        </p>
                        {log.reason && (
                          <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-[#9A948E]">
                            {log.reason}
                          </p>
                        )}
                      </div>
                      <div className="shrink-0 text-right">
                        <p
                          className={`font-mono text-xs font-semibold tabular-nums ${
                            delta.direction === 'up'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : delta.direction === 'down'
                                ? 'text-red-700 dark:text-red-400'
                                : 'text-slate-500 dark:text-[#9A948E]'
                          }`}
                        >
                          {delta.label}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-[#9A948E]">
                          {log.newBalance.toLocaleString()}
                        </p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>

            {/* Tablet / Desktop crisp table */}
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full min-w-[600px] border-collapse text-left text-[13px]">
                <thead>
                  <tr className="border-b border-slate-900/[0.07] text-[11px] font-medium text-slate-500 dark:border-white/[0.08] dark:text-[#8E8882]">
                    <th className="py-2.5 pl-5 pr-3 font-medium">Action</th>
                    <th className="py-2.5 px-3 font-medium">Actor</th>
                    <th className="py-2.5 px-3 font-medium">Target</th>
                    <th className="py-2.5 px-3 text-right font-medium">Delta</th>
                    <th className="py-2.5 px-3 text-right font-medium">Balance</th>
                    <th className="py-2.5 pl-3 pr-5 text-right font-medium">When</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-900/[0.06] dark:divide-white/[0.06]">
                  {recentAuditLogs.map((log) => {
                    const delta = formatBalanceDelta(log.previousBalance, log.newBalance);
                    return (
                      <tr
                        key={log.id}
                        onClick={() => onSelectSection('audit')}
                        className="cursor-pointer transition-colors hover:bg-slate-50/90 motion-reduce:transition-none dark:hover:bg-white/[0.025]"
                      >
                        <td className="py-3 pl-5 pr-3">
                          <p className="font-medium text-slate-950 dark:text-[#F5F3F1]">
                            {formatAuditActionLabel(log.actionType)}
                          </p>
                          {log.reason && (
                            <p className="mt-0.5 max-w-[300px] truncate text-[11px] text-slate-500 dark:text-[#9A948E]">
                              {log.reason}
                            </p>
                          )}
                        </td>
                        <td className="whitespace-nowrap py-3 px-3 font-mono text-xs text-slate-600 dark:text-[#D2CCC6]">
                          {log.actorHandle}
                        </td>
                        <td className="whitespace-nowrap py-3 px-3 font-mono text-xs text-slate-900 dark:text-[#F5F3F1]">
                          {log.targetHandle}
                        </td>
                        <td
                          className={`whitespace-nowrap py-3 px-3 text-right font-mono text-xs font-semibold tabular-nums ${
                            delta.direction === 'up'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : delta.direction === 'down'
                                ? 'text-red-700 dark:text-red-400'
                                : 'text-slate-500 dark:text-[#9A948E]'
                          }`}
                        >
                          {delta.label}
                        </td>
                        <td className="whitespace-nowrap py-3 px-3 text-right font-mono text-[11px] tabular-nums text-slate-500 dark:text-[#9A948E]">
                          {log.previousBalance.toLocaleString()} → {log.newBalance.toLocaleString()}
                        </td>
                        <td className="whitespace-nowrap py-3 pl-3 pr-5 text-right font-mono text-[11px] tabular-nums text-slate-500 dark:text-[#9A948E]">
                          {formatRelativeTimestamp(log.createdAtIso)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </PanelSurface>

      {/* Band 4: Quiet unboxed directory strip (one honest link per section, no icon soup) */}
      <div
        aria-label="Additional panel sections"
        className="grid grid-cols-1 gap-6 border-t border-slate-900/[0.08] pt-6 sm:grid-cols-3 dark:border-white/[0.08]"
      >
        <div>
          <h3 className="text-xs font-semibold text-slate-950 dark:text-[#F5F3F1]">
            Store &amp; catalog
          </h3>
          <ul className="mt-2.5 space-y-1.5 text-[13px]">
            <li>
              <button
                type="button"
                onClick={() => onSelectSection('shards')}
                className="text-slate-600 transition-colors hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303]/45 motion-reduce:transition-none dark:text-[#A5A09B] dark:hover:text-[#F5F3F1]"
              >
                Shard packages
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onSelectSection('cosmetics')}
                className="text-slate-600 transition-colors hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303]/45 motion-reduce:transition-none dark:text-[#A5A09B] dark:hover:text-[#F5F3F1]"
              >
                Cosmetics catalog
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onSelectSection('financial')}
                className="text-slate-600 transition-colors hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303]/45 motion-reduce:transition-none dark:text-[#A5A09B] dark:hover:text-[#F5F3F1]"
              >
                Financial audit ({financialSummary.total})
              </button>
            </li>
          </ul>
        </div>

        <div>
          <h3 className="text-xs font-semibold text-slate-950 dark:text-[#F5F3F1]">
            Community &amp; identity
          </h3>
          <ul className="mt-2.5 space-y-1.5 text-[13px]">
            <li>
              <button
                type="button"
                onClick={() => onSelectSection('roles')}
                className="text-slate-600 transition-colors hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303]/45 motion-reduce:transition-none dark:text-[#A5A09B] dark:hover:text-[#F5F3F1]"
              >
                Roles &amp; icons
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onSelectSection('badges')}
                className="text-slate-600 transition-colors hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303]/45 motion-reduce:transition-none dark:text-[#A5A09B] dark:hover:text-[#F5F3F1]"
              >
                Badges
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onSelectSection('team')}
                className="text-slate-600 transition-colors hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303]/45 motion-reduce:transition-none dark:text-[#A5A09B] dark:hover:text-[#F5F3F1]"
              >
                Team page
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onSelectSection('announcements')}
                className="text-slate-600 transition-colors hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303]/45 motion-reduce:transition-none dark:text-[#A5A09B] dark:hover:text-[#F5F3F1]"
              >
                Notifications
              </button>
            </li>
          </ul>
        </div>

        <div>
          <h3 className="text-xs font-semibold text-slate-950 dark:text-[#F5F3F1]">
            Site &amp; partnerships
          </h3>
          <ul className="mt-2.5 space-y-1.5 text-[13px]">
            <li>
              <button
                type="button"
                onClick={() => onSelectSection('homepage')}
                className="text-slate-600 transition-colors hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303]/45 motion-reduce:transition-none dark:text-[#A5A09B] dark:hover:text-[#F5F3F1]"
              >
                Homepage
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onSelectSection('features')}
                className="text-slate-600 transition-colors hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303]/45 motion-reduce:transition-none dark:text-[#A5A09B] dark:hover:text-[#F5F3F1]"
              >
                Sections &amp; beta
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onSelectSection('partners')}
                className="text-slate-600 transition-colors hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303]/45 motion-reduce:transition-none dark:text-[#A5A09B] dark:hover:text-[#F5F3F1]"
              >
                Partner servers
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={onOpenPartnershipsAdmin}
                className="inline-flex items-center gap-1 text-slate-600 transition-colors hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303]/45 motion-reduce:transition-none dark:text-[#A5A09B] dark:hover:text-[#F5F3F1]"
              >
                <span>Partnerships admin</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}
