import {useCallback, useEffect, useState} from 'react';
import {
  BarChart3,
  FileWarning,
  Filter,
  Flag,
  GitBranch,
  KeyRound,
  LayoutDashboard,
  RefreshCw,
  Shield,
  Workflow,
} from 'lucide-react';
import {mapleApiRequest} from '../../context/PlatformContext';
import {ModerationOverviewTab} from './moderation/ModerationOverviewTab';
import {ModerationFiltersTab} from './moderation/ModerationFiltersTab';
import {ModerationEscalationsTab} from './moderation/ModerationEscalationsTab';
import {ModerationProtectionsTab} from './moderation/ModerationProtectionsTab';
import {ModerationCasesTab} from './moderation/ModerationCasesTab';
import {ModerationAnalyticsTab} from './moderation/ModerationAnalyticsTab';
import {ModerationWorkflowsTab} from './moderation/ModerationWorkflowsTab';
import {ModerationReportsTab} from './moderation/ModerationReportsTab';
import {ModerationPermissionsTab} from './moderation/ModerationPermissionsTab';
import type {DiscordReportPunishmentPrefill} from '../../../shared/discordReports';
import type {ModerationOverviewResponse, ModerationTabId} from './moderation/types';

interface StaffModerationSectionProps {
  onFeedback: (feedback: {ok: boolean; text: string} | null) => void;
  onIssuePunishmentFromReport?: (prefill: DiscordReportPunishmentPrefill) => void;
  onOpenPunishment?: (punishmentCode: string) => void;
  reportsRefreshTick?: number;
}

const TABS: ReadonlyArray<{id: ModerationTabId; label: string; icon: typeof LayoutDashboard}> = [
  {id: 'overview', label: 'Overview', icon: LayoutDashboard},
  {id: 'reports', label: 'Reports', icon: Flag},
  {id: 'filters', label: 'Word Filters', icon: Filter},
  {id: 'escalations', label: 'Escalations', icon: GitBranch},
  {id: 'protections', label: 'Protections & Auto Role', icon: Shield},
  {id: 'cases', label: 'Cases & Embeds', icon: FileWarning},
  {id: 'analytics', label: 'Analytics', icon: BarChart3},
  {id: 'workflows', label: 'Workflows', icon: Workflow},
  {id: 'permissions', label: 'Permissions & Audit', icon: KeyRound},
];

export function StaffModerationSection({
  onFeedback,
  onIssuePunishmentFromReport,
  onOpenPunishment,
  reportsRefreshTick,
}: StaffModerationSectionProps) {
  const [activeTab, setActiveTab] = useState<ModerationTabId>('overview');
  const [overview, setOverview] = useState<ModerationOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedCaseId, setSelectedCaseId] = useState<string | undefined>(undefined);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await mapleApiRequest<ModerationOverviewResponse & {error?: string}>(
        '/api/v1/staff/moderation/overview',
      );
      if (!res.ok) {
        setError(res.data.error || 'Could not load Maple Moderation dashboard.');
        return;
      }
      setOverview(res.data);
    } catch {
      setError('Network error loading Maple Moderation.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const openCases = (caseId?: string) => {
    setSelectedCaseId(caseId);
    setActiveTab('cases');
  };

  if (loading && !overview) {
    return (
      <div className="rounded-xl border border-slate-900/10 bg-white/95 p-10 text-center text-xs text-slate-500 dark:border-white/12 dark:bg-[#19191D]/90">
        Loading Maple Moderation platform...
      </div>
    );
  }

  if (error || !overview) {
    return (
      <div className="rounded-xl border border-red-500/30 bg-red-50 p-6 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
        <p className="font-semibold">{error || 'Unable to load Maple Moderation.'}</p>
        <button
          type="button"
          onClick={() => void loadOverview()}
          className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 font-semibold text-white"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Retry
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold tracking-tight text-slate-950 dark:text-white">
            Maple Moderation
          </h2>
          <p className="text-xs text-slate-500 dark:text-[#A5A09B]">
            Centralized Discord moderation, filtering, escalation, auto-role, case management & analytics · Role:{' '}
            <span className="font-mono font-semibold text-slate-800 dark:text-[#EAE5E0]">
              {overview.actor.roleKey}
            </span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/12 dark:bg-[#19191D] dark:text-[#D2CCC6]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-1 rounded-xl border border-slate-900/10 bg-white/95 p-1.5 dark:border-white/12 dark:bg-[#19191D]/90">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-[#E25303] text-white dark:bg-white dark:text-black'
                  : 'text-slate-700 hover:bg-slate-100 dark:text-[#D2CCC6] dark:hover:bg-[#232328]'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{tab.label}</span>
              {tab.id === 'reports' && overview.queueCounts.openReports > 0 && (
                <span
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none tabular-nums ${
                    active
                      ? 'bg-white/25 text-white dark:bg-black/15 dark:text-black'
                      : 'bg-[#E25303] text-white'
                  }`}
                >
                  {overview.queueCounts.openReports}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Active Tab */}
      {activeTab === 'overview' && (
        <ModerationOverviewTab
          overview={overview}
          onRefresh={loadOverview}
          onOpenCases={openCases}
          onOpenReports={() => setActiveTab('reports')}
          onFeedback={onFeedback}
        />
      )}
      {activeTab === 'reports' && (
        <ModerationReportsTab
          actor={overview.actor}
          onRefresh={loadOverview}
          onOpenCases={openCases}
          onFeedback={onFeedback}
          onIssuePunishmentFromReport={onIssuePunishmentFromReport}
          onOpenPunishment={onOpenPunishment}
          reportsRefreshTick={reportsRefreshTick}
        />
      )}
      {activeTab === 'filters' && (
        <ModerationFiltersTab actor={overview.actor} onFeedback={onFeedback} />
      )}
      {activeTab === 'escalations' && (
        <ModerationEscalationsTab actor={overview.actor} onFeedback={onFeedback} />
      )}
      {activeTab === 'protections' && (
        <ModerationProtectionsTab
          config={overview.config}
          actor={overview.actor}
          onRefresh={loadOverview}
          onFeedback={onFeedback}
        />
      )}
      {activeTab === 'cases' && (
        <ModerationCasesTab
          actor={overview.actor}
          initialCaseId={selectedCaseId}
          onFeedback={onFeedback}
        />
      )}
      {activeTab === 'analytics' && <ModerationAnalyticsTab />}
      {activeTab === 'workflows' && (
        <ModerationWorkflowsTab
          config={overview.config}
          actor={overview.actor}
          onRefresh={loadOverview}
          onFeedback={onFeedback}
        />
      )}
      {activeTab === 'permissions' && (
        <ModerationPermissionsTab
          config={overview.config}
          actor={overview.actor}
          onRefresh={loadOverview}
          onFeedback={onFeedback}
        />
      )}
    </div>
  );
}
