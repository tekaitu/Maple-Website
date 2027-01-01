import {
  Activity,
  AlertCircle,
  ArrowUpRight,
  Bell,
  ClipboardList,
  Coins,
  CreditCard,
  Crown,
  ExternalLink,
  FolderKanban,
  Gavel,
  LayoutTemplate,
  LifeBuoy,
  RefreshCw,
  Server,
  Settings2,
  Shield,
  ShieldAlert,
  Sliders,
  Sparkles,
  Tag,
  UserPlus,
  Users,
  Zap,
} from 'lucide-react';
import {
  formatAuditActionLabel,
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
import {
  BentoCard,
  BentoCardHeader,
  BentoGrid,
  BentoKeyValueRow,
  BentoLinkRow,
  BentoMetric,
} from '../panel/PanelBentoGrid';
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

function BentoSkeleton() {
  return (
    <BentoGrid aria-label="Loading dashboard metrics">
      <div className="h-56 animate-pulse rounded-[var(--maple-web-radius-panel)] border border-[color:var(--maple-web-light-border)] bg-white/75 motion-reduce:animate-none md:col-span-12 xl:col-span-6 dark:border-[color:var(--maple-web-dark-border)] dark:bg-[#19191D]/75" />
      <div className="h-56 animate-pulse rounded-[var(--maple-web-radius-panel)] border border-[color:var(--maple-web-light-border)] bg-white/75 motion-reduce:animate-none md:col-span-6 xl:col-span-3 dark:border-[color:var(--maple-web-dark-border)] dark:bg-[#19191D]/75" />
      <div className="h-56 animate-pulse rounded-[var(--maple-web-radius-panel)] border border-[color:var(--maple-web-light-border)] bg-white/75 motion-reduce:animate-none md:col-span-6 xl:col-span-3 dark:border-[color:var(--maple-web-dark-border)] dark:bg-[#19191D]/75" />
      <div className="h-64 animate-pulse rounded-[var(--maple-web-radius-panel)] border border-[color:var(--maple-web-light-border)] bg-white/75 motion-reduce:animate-none md:col-span-6 xl:col-span-4 dark:border-[color:var(--maple-web-dark-border)] dark:bg-[#19191D]/75" />
      <div className="h-64 animate-pulse rounded-[var(--maple-web-radius-panel)] border border-[color:var(--maple-web-light-border)] bg-white/75 motion-reduce:animate-none md:col-span-6 xl:col-span-4 dark:border-[color:var(--maple-web-dark-border)] dark:bg-[#19191D]/75" />
      <div className="h-64 animate-pulse rounded-[var(--maple-web-radius-panel)] border border-[color:var(--maple-web-light-border)] bg-white/75 motion-reduce:animate-none md:col-span-12 xl:col-span-4 dark:border-[color:var(--maple-web-dark-border)] dark:bg-[#19191D]/75" />
      <div className="h-52 animate-pulse rounded-[var(--maple-web-radius-panel)] border border-[color:var(--maple-web-light-border)] bg-white/75 motion-reduce:animate-none md:col-span-12 xl:col-span-8 dark:border-[color:var(--maple-web-dark-border)] dark:bg-[#19191D]/75" />
      <div className="h-52 animate-pulse rounded-[var(--maple-web-radius-panel)] border border-[color:var(--maple-web-light-border)] bg-white/75 motion-reduce:animate-none md:col-span-12 xl:col-span-4 dark:border-[color:var(--maple-web-dark-border)] dark:bg-[#19191D]/75" />
    </BentoGrid>
  );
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
  canAccessSupportAdmin,
  isLoading,
  loadError,
  lastRefreshedAt,
  onSelectSection,
  onRefresh,
  onOpenSupportAgent,
  onOpenSupportAdmin,
  onOpenPartnershipsAdmin,
  formatPaymentLabel,
}: StaffOverviewBentoProps) {
  if (isLoading && !overview) {
    return <BentoSkeleton />;
  }

  const webhookSummary = summarizeWebhookEvents(webhookEvents);
  const punishmentSummary = summarizePunishments(punishments);
  const financialSummary = summarizeFinancialLogs(financialLogs);
  const accessSummary = summarizePanelAccess(panelAccessEntries, rootAccessEmails);

  const recentPayments = payments.slice(0, 3);
  const recentAuditLogs = auditLogs.slice(0, 5);
  const restrictedPlayersCount = overview
    ? overview.suspendedPlayers + overview.bannedPlayers
    : 0;

  return (
    <div className="space-y-4">
      {loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--maple-web-radius-card)] border border-red-500/30 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-400/30 dark:bg-red-950/40 dark:text-red-200"
        >
          <span className="flex items-center gap-2 font-medium">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{loadError}</span>
          </span>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-white px-2.5 py-1 text-xs font-semibold text-red-700 transition-colors hover:bg-red-50 dark:bg-[#19191D] dark:text-red-200 dark:hover:bg-red-950/60"
          >
            <RefreshCw className="h-3 w-3" />
            <span>Retry</span>
          </button>
        </div>
      )}

      <BentoGrid aria-label="Maple Panel Bento Grid Dashboard">
        {/* ROW 1 — Focal Overview Band */}
        <BentoCard
          accentTop
          aria-label="Store Revenue Overview"
          className="md:col-span-12 xl:col-span-6"
        >
          <BentoCardHeader
            icon={CreditCard}
            category="Overview"
            title="Store Revenue & Payments"
            actionLabel="All Payments"
            onAction={() => onSelectSection('payments')}
          />

          <div className="mt-4 flex flex-wrap items-end justify-between gap-4 border-b border-slate-900/8 pb-4 dark:border-white/8">
            <BentoMetric
              size="hero"
              label="Completed Tebex Revenue"
              value={overview ? formatPanelMoney(overview.completedRevenueCents, 'USD') : '—'}
              sublabel={
                overview
                  ? `${overview.completedPaymentsCount.toLocaleString()} completed · ${overview.pendingPaymentsCount.toLocaleString()} pending · ${overview.totalPaymentsCount.toLocaleString()} total`
                  : 'Overview stats unavailable'
              }
            />
            {overview && (
              <div className="text-left sm:text-right">
                <p className="text-[11px] font-medium text-slate-500 dark:text-[#A5A09B]">
                  Shards in Circulation
                </p>
                <p className="mt-0.5 font-mono text-lg font-extrabold tabular-nums text-[#E25303] dark:text-[#F09A5A]">
                  {overview.totalShardsIssued.toLocaleString()}
                </p>
              </div>
            )}
          </div>

          <div className="mt-3 flex-1">
            <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.08em] text-slate-500 dark:text-[#9A948E]">
              Recent Payments
            </p>
            {recentPayments.length === 0 ? (
              <p className="py-4 text-xs text-slate-500 dark:text-[#A5A09B]">
                No payment records loaded yet.
              </p>
            ) : (
              <ul className="divide-y divide-slate-900/8 dark:divide-white/8">
                {recentPayments.map((payment) => (
                  <li
                    key={payment.id}
                    className="flex items-center justify-between gap-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900 dark:text-[#F5F3F1]">
                        {payment.bundleName}
                      </p>
                      <p className="truncate font-mono text-[11px] text-slate-500 dark:text-[#A5A09B]">
                        {payment.playerHandle} · {formatRelativeTimestamp(payment.createdAtIso)}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-mono font-bold tabular-nums text-slate-900 dark:text-[#F5F3F1]">
                        {formatPaymentLabel(payment)}
                      </p>
                      <p className="font-mono text-[10px] uppercase tracking-wide text-slate-500 dark:text-[#A5A09B]">
                        {payment.status}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </BentoCard>

        <BentoCard
          aria-label="Support Queue Overview"
          className="md:col-span-6 xl:col-span-3"
        >
          <BentoCardHeader
            icon={LifeBuoy}
            category="Operations"
            title="Support Queue"
          />

          <div className="mt-4 flex-1 space-y-4">
            <BentoMetric
              size="hero"
              label="Open Tickets"
              value={overview ? overview.openTicketsCount.toLocaleString() : '—'}
              sublabel={
                overview
                  ? `${overview.inProgressTicketsCount.toLocaleString()} in progress`
                  : 'Ticket stats unavailable'
              }
            />

            <div className="space-y-1 border-t border-slate-900/8 pt-3 dark:border-white/8">
              <BentoKeyValueRow
                label="In progress"
                value={overview ? overview.inProgressTicketsCount.toLocaleString() : '—'}
              />
              <BentoKeyValueRow
                label="Active queue"
                value={
                  overview
                    ? (overview.openTicketsCount + overview.inProgressTicketsCount).toLocaleString()
                    : '—'
                }
                tone={overview && overview.openTicketsCount > 0 ? 'accent' : 'default'}
              />
            </div>
          </div>

          <div className="mt-4 space-y-1.5 border-t border-slate-900/8 pt-3 dark:border-white/8">
            {canAccessSupportAgent && (
              <button
                type="button"
                onClick={onOpenSupportAgent}
                className="flex w-full items-center justify-between rounded-[10px] bg-[#E25303] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303]/45 motion-reduce:transition-none dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
              >
                <span className="flex items-center gap-1.5">
                  <FolderKanban className="h-3.5 w-3.5" />
                  <span>Agent Workspace</span>
                </span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
            {canAccessSupportAdmin && (
              <button
                type="button"
                onClick={onOpenSupportAdmin}
                className="flex w-full items-center justify-between rounded-[10px] border border-[color:var(--maple-web-light-border)] bg-[color:var(--maple-web-light-surface-elevated)] px-3 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-[#E25303]/35 hover:text-[#E25303] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E25303]/45 motion-reduce:transition-none dark:border-[color:var(--maple-web-dark-border)] dark:bg-[color:var(--maple-web-dark-surface-elevated)] dark:text-[#F5F3F1] dark:hover:border-[#E47735]/45 dark:hover:text-[#F09A5A]"
              >
                <span className="flex items-center gap-1.5">
                  <Settings2 className="h-3.5 w-3.5" />
                  <span>Support Admin</span>
                </span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </BentoCard>

        <BentoCard
          aria-label="Quick Actions"
          className="md:col-span-6 xl:col-span-3"
        >
          <BentoCardHeader
            icon={Zap}
            category="Quick Actions"
            title="Shortcuts"
          />

          <div className="mt-3 flex-1 space-y-0.5">
            <BentoLinkRow
              icon={RefreshCw}
              label={isLoading ? 'Refreshing data…' : 'Refresh Data'}
              meta={
                lastRefreshedAt
                  ? lastRefreshedAt.toLocaleTimeString(undefined, {
                      hour: '2-digit',
                      minute: '2-digit',
                    })
                  : undefined
              }
              onClick={onRefresh}
            />
            <BentoLinkRow
              icon={Users}
              label="Manage Players"
              onClick={() => onSelectSection('players')}
            />
            <BentoLinkRow
              icon={Gavel}
              label="Punishments"
              onClick={() => onSelectSection('punishments')}
            />
            <BentoLinkRow
              icon={Sparkles}
              label="Cosmetics Catalog"
              onClick={() => onSelectSection('cosmetics')}
            />
            <BentoLinkRow
              icon={Coins}
              label="Shard Packages"
              onClick={() => onSelectSection('shards')}
            />
            <BentoLinkRow
              icon={ExternalLink}
              label="Partnerships Admin"
              onClick={onOpenPartnershipsAdmin}
            />
          </div>
        </BentoCard>

        {/* ROW 2 — Domain Category Cards */}
        <BentoCard
          aria-label="Users and Community"
          className="md:col-span-6 xl:col-span-4"
        >
          <BentoCardHeader
            icon={Users}
            category="Users & Community"
            title="Players & Identity"
            actionLabel="Open"
            onAction={() => onSelectSection('players')}
          />

          <div className="mt-4 border-b border-slate-900/8 pb-3 dark:border-white/8">
            <BentoMetric
              label="Total Players"
              value={overview ? overview.totalPlayers.toLocaleString() : '—'}
              sublabel={
                overview
                  ? `${overview.activePlayers.toLocaleString()} active · ${restrictedPlayersCount.toLocaleString()} restricted`
                  : undefined
              }
            />
          </div>

          <div className="mt-2 divide-y divide-slate-900/6 dark:divide-white/6">
            <BentoKeyValueRow
              label="Beta testers"
              value={overview ? overview.betaTesters.toLocaleString() : '—'}
            />
            <BentoKeyValueRow
              label="Maple+ subscribers"
              value={overview ? overview.maplePlusSubscribersCount.toLocaleString() : '—'}
              tone="accent"
            />
            <BentoKeyValueRow
              label="Discord linked"
              value={overview ? overview.discordLinkedCount.toLocaleString() : '—'}
            />
            <BentoKeyValueRow
              label="Minecraft linked"
              value={overview ? overview.minecraftLinkedCount.toLocaleString() : '—'}
            />
          </div>

          <div className="mt-3 grid grid-cols-2 gap-1 border-t border-slate-900/8 pt-3 dark:border-white/8">
            <BentoLinkRow
              icon={Crown}
              label="Roles & Icons"
              onClick={() => onSelectSection('roles')}
            />
            <BentoLinkRow
              icon={Tag}
              label="Badges"
              onClick={() => onSelectSection('badges')}
            />
            <BentoLinkRow
              icon={Users}
              label="Team Page"
              onClick={() => onSelectSection('team')}
            />
            <BentoLinkRow
              icon={Bell}
              label="Notifications"
              onClick={() => onSelectSection('announcements')}
            />
          </div>
        </BentoCard>

        <BentoCard
          aria-label="Store and Economy"
          className="md:col-span-6 xl:col-span-4"
        >
          <BentoCardHeader
            icon={Coins}
            category="Store & Economy"
            title="Economy & Tebex"
            actionLabel="Audit"
            onAction={() => onSelectSection('financial')}
          />

          <div className="mt-4 border-b border-slate-900/8 pb-3 dark:border-white/8">
            <BentoMetric
              accent
              label="Maple Shards Issued"
              value={overview ? overview.totalShardsIssued.toLocaleString() : '—'}
              sublabel={
                financialSummary.latestCreatedAtIso
                  ? `Latest ledger entry ${formatRelativeTimestamp(financialSummary.latestCreatedAtIso)}`
                  : 'Financial ledger ready'
              }
            />
          </div>

          <div className="mt-2 divide-y divide-slate-900/6 dark:divide-white/6">
            <BentoKeyValueRow
              label="Webhook events"
              value={webhookSummary.total.toLocaleString()}
            />
            <BentoKeyValueRow
              label="Processed webhooks"
              value={webhookSummary.processed.toLocaleString()}
              tone={webhookSummary.processed > 0 ? 'success' : 'default'}
            />
            <BentoKeyValueRow
              label="Webhook failures / bad sig"
              value={`${webhookSummary.failed} / ${webhookSummary.invalidSignature}`}
              tone={
                webhookSummary.failed > 0 || webhookSummary.invalidSignature > 0
                  ? 'danger'
                  : 'default'
              }
            />
            <BentoKeyValueRow
              label="Financial log entries"
              value={financialSummary.total.toLocaleString()}
            />
          </div>

          <div className="mt-3 grid grid-cols-2 gap-1 border-t border-slate-900/8 pt-3 dark:border-white/8">
            <BentoLinkRow
              icon={RefreshCw}
              label="Webhooks"
              onClick={() => onSelectSection('webhooks')}
            />
            <BentoLinkRow
              icon={CreditCard}
              label="Payments"
              onClick={() => onSelectSection('payments')}
            />
            <BentoLinkRow
              icon={Coins}
              label="Packages"
              onClick={() => onSelectSection('shards')}
            />
            <BentoLinkRow
              icon={Sparkles}
              label="Cosmetics"
              onClick={() => onSelectSection('cosmetics')}
            />
          </div>
        </BentoCard>

        <BentoCard
          aria-label="Moderation and Security"
          className="md:col-span-12 xl:col-span-4"
        >
          <BentoCardHeader
            icon={Shield}
            category="Moderation & Security"
            title="Safety & Access"
            actionLabel="Moderation"
            onAction={() => onSelectSection('moderation')}
          />

          <div className="mt-4 border-b border-slate-900/8 pb-3 dark:border-white/8">
            <BentoMetric
              label="Active Punishments"
              value={punishmentSummary.active.toLocaleString()}
              sublabel={`${punishmentSummary.total.toLocaleString()} total loaded · ${restrictedPlayersCount.toLocaleString()} restricted accounts`}
            />
          </div>

          <div className="mt-2 divide-y divide-slate-900/6 dark:divide-white/6">
            <BentoKeyValueRow
              label="By platform (DC · MC · Acct)"
              value={`${punishmentSummary.discord} · ${punishmentSummary.minecraft} · ${punishmentSummary.account}`}
            />
            <BentoKeyValueRow
              label="Suspended / banned"
              value={
                overview
                  ? `${overview.suspendedPlayers} / ${overview.bannedPlayers}`
                  : '—'
              }
              tone={restrictedPlayersCount > 0 ? 'danger' : 'default'}
            />
            <BentoKeyValueRow
              label="Panel access accounts"
              value={`${accessSummary.entryCount} (+${accessSummary.rootCount} root)`}
            />
            <BentoKeyValueRow
              label="Roles (Admin · Staff · Mod)"
              value={`${accessSummary.adminCount} · ${accessSummary.staffCount} · ${accessSummary.moderatorCount}`}
            />
          </div>

          <div className="mt-3 grid grid-cols-2 gap-1 border-t border-slate-900/8 pt-3 dark:border-white/8">
            <BentoLinkRow
              icon={Gavel}
              label="Punishments"
              onClick={() => onSelectSection('punishments')}
            />
            <BentoLinkRow
              icon={ShieldAlert}
              label="Reports"
              onClick={() => onSelectSection('moderation')}
            />
            <BentoLinkRow
              icon={ClipboardList}
              label="Balance Audit"
              onClick={() => onSelectSection('audit')}
            />
            <BentoLinkRow
              icon={UserPlus}
              label="Panel Access"
              onClick={() => onSelectSection('access')}
            />
          </div>
        </BentoCard>

        {/* ROW 3 — Activity Feed + Operations & Partnerships */}
        <BentoCard
          aria-label="Recent Administrative Activity"
          className="md:col-span-12 xl:col-span-8"
        >
          <BentoCardHeader
            icon={Activity}
            category="Audit Trail"
            title="Recent Administrative Activity"
            actionLabel="Full Audit"
            onAction={() => onSelectSection('audit')}
          />

          <div className="mt-3 flex-1">
            {recentAuditLogs.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500 dark:text-[#A5A09B]">
                No administrative balance audit entries recorded yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-900/10 text-[10px] font-bold uppercase tracking-[0.08em] text-slate-500 dark:border-white/10 dark:text-[#9A948E]">
                      <th className="py-2 pr-3">Action</th>
                      <th className="py-2 pr-3">Actor</th>
                      <th className="py-2 pr-3">Target</th>
                      <th className="py-2 pr-3 text-right">Balance</th>
                      <th className="py-2 text-right">When</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-900/6 dark:divide-white/6">
                    {recentAuditLogs.map((log) => (
                      <tr key={log.id} className="align-middle">
                        <td className="py-2.5 pr-3">
                          <p className="font-semibold text-slate-900 dark:text-[#F5F3F1]">
                            {formatAuditActionLabel(log.actionType)}
                          </p>
                          {log.reason && (
                            <p className="max-w-[240px] truncate text-[11px] text-slate-500 dark:text-[#A5A09B]">
                              {log.reason}
                            </p>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-600 dark:text-[#D2CCC6]">
                          {log.actorHandle}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-[11px] text-slate-900 dark:text-[#F5F3F1]">
                          {log.targetHandle}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono text-[11px] tabular-nums text-slate-600 dark:text-[#A5A09B]">
                          {log.previousBalance.toLocaleString()} → {log.newBalance.toLocaleString()}
                        </td>
                        <td className="py-2.5 text-right font-mono text-[11px] tabular-nums text-slate-500 dark:text-[#A5A09B]">
                          {formatRelativeTimestamp(log.createdAtIso)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </BentoCard>

        <div className="flex flex-col gap-4 md:col-span-12 xl:col-span-4">
          <BentoCard aria-label="Platform Operations" className="flex-1">
            <BentoCardHeader
              icon={Sliders}
              category="Operations"
              title="Site & Feature Controls"
            />
            <div className="mt-3 space-y-0.5">
              <BentoLinkRow
                icon={LayoutTemplate}
                label="Homepage"
                onClick={() => onSelectSection('homepage')}
              />
              <BentoLinkRow
                icon={Sliders}
                label="Sections & Beta"
                onClick={() => onSelectSection('features')}
              />
              <BentoLinkRow
                icon={RefreshCw}
                label="Tebex Webhooks"
                meta={webhookSummary.failed > 0 ? `${webhookSummary.failed} fail` : `${webhookSummary.total}`}
                onClick={() => onSelectSection('webhooks')}
              />
            </div>
          </BentoCard>

          <BentoCard aria-label="Partnerships" className="flex-1">
            <BentoCardHeader
              icon={Server}
              category="Partnerships"
              title="Partner Servers"
            />
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-[#A5A09B]">
              Manage partner server listings, badges, and partnership applications.
            </p>
            <div className="mt-3 space-y-0.5 border-t border-slate-900/8 pt-2.5 dark:border-white/8">
              <BentoLinkRow
                icon={Server}
                label="Partner Servers"
                onClick={() => onSelectSection('partners')}
              />
              <BentoLinkRow
                icon={ExternalLink}
                label="Open Partnerships Admin"
                onClick={onOpenPartnershipsAdmin}
              />
            </div>
          </BentoCard>
        </div>
      </BentoGrid>
    </div>
  );
}
