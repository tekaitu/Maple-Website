import {useCallback, useEffect, useState} from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  Bug,
  CheckCircle2,
  ChevronRight,
  Clock,
  Info,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  BUG_SEVERITIES,
  BUG_SEVERITY_LABELS,
  BUG_SOURCE_LABELS,
  BUG_SOURCES,
  BUG_STATUS_LABELS,
  BUG_STATUSES,
  type BugAlertDto,
  type BugIssueDto,
  type BugNoteDto,
  type BugOccurrenceDto,
  type BugSeverity,
  type BugSource,
  type BugStatus,
} from '../../../shared/bugTracker';
import type {TodoAssigneeDto} from '../../../shared/todos';
import {mapleApiRequest} from '../../context/PlatformContext';

interface BugOverviewResponse {
  totals: {
    open: number;
    criticalOpen: number;
    highOpen: number;
    reopened: number;
    resolved: number;
    ignored: number;
    occurrences24h: number;
    unreadAlerts: number;
  };
  bySeverity: Record<BugSeverity, number>;
  byStatus: Record<BugStatus, number>;
  bySource: Record<string, number>;
  trend14d: {day: string; count: number}[];
  recentIssues: BugIssueDto[];
  instrumentedSources: {source: BugSource; status: 'active'; description: string}[];
  assignees: TodoAssigneeDto[];
}

function severityBadgeClass(sev: BugSeverity): string {
  switch (sev) {
    case 'critical':
      return 'border-red-500/40 bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300';
    case 'high':
      return 'border-orange-500/40 bg-orange-50 text-orange-700 dark:bg-orange-950/50 dark:text-orange-300';
    case 'medium':
      return 'border-amber-500/40 bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300';
    case 'low':
      return 'border-sky-500/35 bg-sky-50 text-sky-700 dark:bg-sky-950/45 dark:text-sky-300';
    default:
      return 'border-slate-300 bg-slate-100 text-slate-700 dark:border-white/15 dark:bg-white/5 dark:text-[#D2CCC6]';
  }
}

function statusBadgeClass(status: BugStatus): string {
  switch (status) {
    case 'resolved':
      return 'border-emerald-500/35 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/45 dark:text-emerald-300';
    case 'ignored':
      return 'border-slate-300 bg-slate-100 text-slate-600 dark:border-white/15 dark:bg-white/5 dark:text-[#A5A09B]';
    case 'reopened':
      return 'border-rose-500/40 bg-rose-50 text-rose-700 dark:bg-rose-950/55 dark:text-rose-300';
    case 'fix_in_progress':
      return 'border-indigo-500/35 bg-indigo-50 text-indigo-700 dark:bg-indigo-950/45 dark:text-indigo-300';
    case 'confirmed':
      return 'border-orange-500/35 bg-orange-50 text-orange-700 dark:bg-orange-950/45 dark:text-orange-300';
    default:
      return 'border-amber-500/35 bg-amber-50 text-amber-700 dark:bg-amber-950/45 dark:text-amber-300';
  }
}

function formatRelative(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return `${Math.floor(hr / 24)}d ago`;
}

export function StaffBugTrackerSection({
  actorRole,
  onFeedback,
}: {
  actorRole: string;
  onFeedback: (msg: {ok: boolean; text: string}) => void;
}) {
  const [overview, setOverview] = useState<BugOverviewResponse | null>(null);
  const [issues, setIssues] = useState<BugIssueDto[]>([]);
  const [total, setTotal] = useState(0);
  const [alerts, setAlerts] = useState<BugAlertDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [showSources, setShowSources] = useState(false);

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [severityFilter, setSeverityFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [sortBy, setSortBy] = useState<'last_seen' | 'severity' | 'occurrences' | 'first_seen'>('last_seen');

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<{
    issue: BugIssueDto;
    occurrences: BugOccurrenceDto[];
    notes: BugNoteDto[];
  } | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [noteInput, setNoteInput] = useState('');
  const [saving, setSaving] = useState(false);

  const canAccess = actorRole === 'admin' || actorRole === 'staff';

  const loadAll = useCallback(async () => {
    if (!canAccess) return;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      if (statusFilter) params.set('status', statusFilter);
      if (severityFilter) params.set('severity', severityFilter);
      if (sourceFilter) params.set('source', sourceFilter);
      params.set('sort', sortBy);
      params.set('limit', '60');

      const [ovRes, listRes, alertRes] = await Promise.all([
        mapleApiRequest<BugOverviewResponse>('/api/v1/staff/bugs/overview'),
        mapleApiRequest<{issues: BugIssueDto[]; total: number}>(`/api/v1/staff/bugs?${params.toString()}`),
        mapleApiRequest<{alerts: BugAlertDto[]}>('/api/v1/staff/bugs/alerts?unreadOnly=true'),
      ]);
      if (ovRes.ok) setOverview(ovRes.data);
      if (listRes.ok) {
        setIssues(listRes.data.issues);
        setTotal(listRes.data.total);
      }
      if (alertRes.ok) setAlerts(alertRes.data.alerts);
    } finally {
      setLoading(false);
    }
  }, [canAccess, query, statusFilter, severityFilter, sourceFilter, sortBy]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const openDetail = useCallback(async (issueId: string) => {
    setSelectedId(issueId);
    setDetail(null);
    setNoteInput('');
    setDetailLoading(true);
    try {
      const res = await mapleApiRequest<{
        issue: BugIssueDto;
        occurrences: BugOccurrenceDto[];
        notes: BugNoteDto[];
      }>(`/api/v1/staff/bugs/${encodeURIComponent(issueId)}`);
      if (res.ok) {
        setDetail(res.data);
      } else {
        onFeedback({ok: false, text: res.data.error ?? 'Could not load issue details.'});
      }
    } finally {
      setDetailLoading(false);
    }
  }, [onFeedback]);

  const handlePatchIssue = async (patch: {
    status?: BugStatus;
    severity?: BugSeverity;
    assignedToUserId?: string | null;
  }) => {
    if (!selectedId) return;
    setSaving(true);
    try {
      const res = await mapleApiRequest<{issue: BugIssueDto}>(
        `/api/v1/staff/bugs/${encodeURIComponent(selectedId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(patch),
        },
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not update issue.'});
        return;
      }
      onFeedback({ok: true, text: 'Issue updated.'});
      await Promise.all([openDetail(selectedId), loadAll()]);
    } finally {
      setSaving(false);
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !noteInput.trim()) return;
    setSaving(true);
    try {
      const res = await mapleApiRequest<{note: BugNoteDto}>(
        `/api/v1/staff/bugs/${encodeURIComponent(selectedId)}/notes`,
        {method: 'POST', body: JSON.stringify({body: noteInput.trim()})},
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error ?? 'Could not save note.'});
        return;
      }
      setNoteInput('');
      await openDetail(selectedId);
    } finally {
      setSaving(false);
    }
  };

  const handleMarkAlertsRead = async () => {
    await mapleApiRequest('/api/v1/staff/bugs/alerts/read', {method: 'POST', body: '{}'});
    setAlerts([]);
    await loadAll();
  };

  if (!canAccess) {
    return (
      <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-8 text-center dark:border-white/12 dark:bg-[#19191D]/90">
        <ShieldAlert className="mx-auto h-8 w-8 text-amber-500" aria-hidden="true" />
        <h2 className="mt-3 font-display text-base font-bold text-slate-950 dark:text-white">
          Restricted Engineering View
        </h2>
        <p className="mt-1 text-xs text-slate-600 dark:text-[#A5A09B]">
          Only administrators and staff engineers can inspect automated diagnostic logs.
        </p>
      </div>
    );
  }

  const maxTrend = Math.max(1, ...(overview?.trend14d.map((t) => t.count) ?? [1]));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-extrabold text-slate-950 dark:text-white">
            Automated Bug Tracker
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-[#A5A09B]">
            Automatically detects, sanitizes, groups, and tracks infrastructure, API, frontend, and integration errors.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSources((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-900/12 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#202024] dark:text-[#D2CCC6] dark:hover:bg-[#2A2A31]"
          >
            <Info className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Monitored Sources ({overview?.instrumentedSources.length ?? 0})</span>
          </button>
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-3 py-2 text-xs font-semibold text-white hover:bg-[#c84902] disabled:opacity-60 dark:bg-white dark:text-black"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Unread Critical/High Alert Banner */}
      {alerts.length > 0 && (
        <div className="rounded-2xl border border-red-500/35 bg-red-50/90 p-4 dark:border-red-500/35 dark:bg-red-950/35">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-red-800 dark:text-red-200">
              <Bell className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{alerts.length} unread Critical / High alert{alerts.length === 1 ? '' : 's'}</span>
            </div>
            <button
              type="button"
              onClick={() => void handleMarkAlertsRead()}
              className="rounded-lg border border-red-500/30 bg-white px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50 dark:bg-red-950/60 dark:text-red-200"
            >
              Mark all read
            </button>
          </div>
          <ul className="mt-2.5 space-y-1.5">
            {alerts.slice(0, 3).map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-2 text-xs text-red-900 dark:text-red-100">
                <button
                  type="button"
                  onClick={() => void openDetail(a.issueId)}
                  className="text-left underline-offset-2 hover:underline"
                >
                  <span className="font-semibold">{a.title}</span> — {a.message}
                </button>
                <span className="shrink-0 text-[10px] opacity-75">{formatRelative(a.createdAtIso)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Instrumented Sources Transparency Panel */}
      {showSources && overview && (
        <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
          <h3 className="text-xs font-bold text-slate-950 dark:text-white">
            Active Instrumentation Coverage
          </h3>
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {overview.instrumentedSources.map((s) => (
              <div
                key={s.source}
                className="rounded-xl border border-slate-900/8 bg-slate-50/80 p-3 dark:border-white/10 dark:bg-[#141416]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900 dark:text-white">
                    {BUG_SOURCE_LABELS[s.source]}
                  </span>
                  <span className="rounded-full border border-emerald-500/30 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                    Active
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-[#A5A09B]">
                  {s.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Health Overview KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          {label: 'Open Issues', value: overview?.totals.open ?? 0, tone: 'text-slate-950 dark:text-white'},
          {label: 'Critical Open', value: overview?.totals.criticalOpen ?? 0, tone: 'text-red-600 dark:text-red-400'},
          {label: 'High Open', value: overview?.totals.highOpen ?? 0, tone: 'text-orange-600 dark:text-orange-400'},
          {label: 'Reopened', value: overview?.totals.reopened ?? 0, tone: 'text-rose-600 dark:text-rose-400'},
          {label: 'Events (24h)', value: overview?.totals.occurrences24h ?? 0, tone: 'text-sky-600 dark:text-sky-400'},
          {label: 'Resolved', value: overview?.totals.resolved ?? 0, tone: 'text-emerald-600 dark:text-emerald-400'},
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-2xl border border-slate-900/10 bg-white/95 p-3.5 dark:border-white/12 dark:bg-[#19191D]/90"
          >
            <p className="text-[11px] font-medium text-slate-500 dark:text-[#A5A09B]">{kpi.label}</p>
            <p className={`mt-1 font-display text-2xl font-extrabold ${kpi.tone}`}>{kpi.value}</p>
          </div>
        ))}
      </div>

      {/* 14-day Trend Bar Chart */}
      {overview && (
        <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-[#E25303] dark:text-orange-400" aria-hidden="true" />
              <h3 className="text-xs font-bold text-slate-950 dark:text-white">
                Error Occurrences — Last 14 Days
              </h3>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
              Peak: {maxTrend} / day
            </span>
          </div>
          <div className="mt-3 flex h-24 items-end gap-1.5" role="img" aria-label="14-day error occurrence chart">
            {overview.trend14d.map((d) => {
              const pct = d.count === 0 ? 3 : Math.max(8, Math.round((d.count / maxTrend) * 100));
              return (
                <div key={d.day} className="group flex flex-1 flex-col items-center gap-1" title={`${d.day}: ${d.count}`}>
                  <div className="flex h-20 w-full items-end">
                    <div
                      className={`w-full rounded-t-md transition-all ${
                        d.count === 0
                          ? 'bg-slate-200/80 dark:bg-white/10'
                          : 'bg-[#E25303] group-hover:bg-[#ff6d1f] dark:bg-orange-400'
                      }`}
                      style={{height: `${pct}%`}}
                    />
                  </div>
                  <span className="text-[9px] text-slate-400 dark:text-[#78716C]">{d.day.slice(5)}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Filters & Search */}
      <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search title, path, service, fingerprint..."
              className="w-full rounded-xl border border-slate-900/12 bg-slate-50 py-2 pr-3 pl-8 text-xs text-slate-950 focus:border-[#E25303] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#141416] dark:text-white"
            />
          </div>
          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-white/15 dark:bg-[#141416] dark:text-white"
          >
            <option value="">All statuses</option>
            {BUG_STATUSES.map((s) => (
              <option key={s} value={s}>{BUG_STATUS_LABELS[s]}</option>
            ))}
          </select>
          <select
            aria-label="Filter by severity"
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value)}
            className="rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-white/15 dark:bg-[#141416] dark:text-white"
          >
            <option value="">All severities</option>
            {BUG_SEVERITIES.map((s) => (
              <option key={s} value={s}>{BUG_SEVERITY_LABELS[s]}</option>
            ))}
          </select>
          <select
            aria-label="Filter by source"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-white/15 dark:bg-[#141416] dark:text-white"
          >
            <option value="">All sources</option>
            {BUG_SOURCES.map((s) => (
              <option key={s} value={s}>{BUG_SOURCE_LABELS[s]}</option>
            ))}
          </select>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-[#A5A09B]">
          <span>Showing {issues.length} of {total} grouped issues</span>
          <div className="flex items-center gap-2">
            <label htmlFor="bug-sort" className="font-semibold">Sort:</label>
            <select
              id="bug-sort"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              className="rounded-lg border border-slate-900/12 bg-slate-50 px-2 py-1 text-[11px] text-slate-900 dark:border-white/15 dark:bg-[#141416] dark:text-white"
            >
              <option value="last_seen">Last seen</option>
              <option value="severity">Severity</option>
              <option value="occurrences">Most frequent</option>
              <option value="first_seen">Newest</option>
            </select>
          </div>
        </div>

        {/* Issue List */}
        {loading && issues.length === 0 ? (
          <p className="py-10 text-center text-xs text-slate-500 dark:text-[#A5A09B]">
            Loading detected issues...
          </p>
        ) : issues.length === 0 ? (
          <div className="py-10 text-center">
            <CheckCircle2 className="mx-auto h-7 w-7 text-emerald-500" aria-hidden="true" />
            <p className="mt-2 text-xs font-semibold text-slate-800 dark:text-white">
              No matching issues detected
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#A5A09B]">
              Automated monitoring is active across backend, API, database, auth, payment, scheduler, and browser layers.
            </p>
          </div>
        ) : (
          <div className="mt-3 divide-y divide-slate-900/8 dark:divide-white/10">
            {issues.map((issue) => (
              <button
                key={issue.id}
                type="button"
                onClick={() => void openDetail(issue.id)}
                className="flex w-full items-start justify-between gap-3 py-3 text-left transition-colors hover:bg-slate-50/80 dark:hover:bg-white/[0.03]"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold uppercase ${severityBadgeClass(issue.severity)}`}>
                      {BUG_SEVERITY_LABELS[issue.severity]}
                    </span>
                    <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${statusBadgeClass(issue.status)}`}>
                      {BUG_STATUS_LABELS[issue.status]}
                    </span>
                    <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-white/8 dark:text-[#D2CCC6]">
                      {BUG_SOURCE_LABELS[issue.source]}
                    </span>
                    {issue.reopenedCount > 0 && (
                      <span className="rounded-md border border-rose-500/35 bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                        Reopened ×{issue.reopenedCount}
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 truncate text-xs font-bold text-slate-950 dark:text-white">
                    {issue.title}
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500 dark:text-[#A5A09B]">
                    <span>{issue.service}{issue.component ? ` / ${issue.component}` : ''}</span>
                    <span>{issue.environment}</span>
                    {issue.httpPath && <span className="font-mono">{issue.httpMethod ? `${issue.httpMethod} ` : ''}{issue.httpPath}</span>}
                    {issue.assignedToHandle && <span>Assigned: {issue.assignedToHandle}</span>}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3 text-right">
                  <div>
                    <p className="text-xs font-extrabold text-slate-900 dark:text-white">
                      {issue.occurrenceCount}×
                    </p>
                    <p className="flex items-center justify-end gap-1 text-[10px] text-slate-500 dark:text-[#A5A09B]">
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      {formatRelative(issue.lastSeenAtIso)}
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Issue Detail Modal */}
      {selectedId && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedId(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="bug-detail-title"
            className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-900/12 bg-white shadow-2xl dark:border-white/15 dark:bg-[#19191D]"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-900/10 p-5 dark:border-white/10">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Bug className="h-4 w-4 text-[#E25303] dark:text-orange-400" aria-hidden="true" />
                  <h3 id="bug-detail-title" className="truncate font-display text-sm font-extrabold text-slate-950 dark:text-white">
                    {detail?.issue.title ?? 'Loading issue...'}
                  </h3>
                </div>
                {detail && (
                  <p className="mt-1 font-mono text-[11px] text-slate-500 dark:text-[#A5A09B]">
                    fingerprint: {detail.issue.fingerprint} · first seen {formatRelative(detail.issue.firstSeenAtIso)} · {detail.issue.occurrenceCount} occurrences
                  </p>
                )}
              </div>
              <button
                type="button"
                aria-label="Close issue details"
                onClick={() => setSelectedId(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:text-[#A5A09B] dark:hover:bg-[#202024]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              {detailLoading || !detail ? (
                <p className="py-8 text-center text-xs text-slate-500">Loading diagnostics...</p>
              ) : (
                <>
                  {/* Triage Controls */}
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <div>
                      <label htmlFor="bug-status-select" className="block text-[11px] font-semibold text-slate-600 dark:text-[#A5A09B]">
                        Status
                      </label>
                      <select
                        id="bug-status-select"
                        disabled={saving}
                        value={detail.issue.status}
                        onChange={(e) => void handlePatchIssue({status: e.target.value as BugStatus})}
                        className="mt-1 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-white/15 dark:bg-[#141416] dark:text-white"
                      >
                        {BUG_STATUSES.map((s) => (
                          <option key={s} value={s}>{BUG_STATUS_LABELS[s]}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="bug-sev-select" className="block text-[11px] font-semibold text-slate-600 dark:text-[#A5A09B]">
                        Severity
                      </label>
                      <select
                        id="bug-sev-select"
                        disabled={saving}
                        value={detail.issue.severity}
                        onChange={(e) => void handlePatchIssue({severity: e.target.value as BugSeverity})}
                        className="mt-1 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-white/15 dark:bg-[#141416] dark:text-white"
                      >
                        {BUG_SEVERITIES.map((s) => (
                          <option key={s} value={s}>{BUG_SEVERITY_LABELS[s]}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="bug-assignee-select" className="block text-[11px] font-semibold text-slate-600 dark:text-[#A5A09B]">
                        Assignee
                      </label>
                      <select
                        id="bug-assignee-select"
                        disabled={saving}
                        value={detail.issue.assignedToUserId ?? ''}
                        onChange={(e) =>
                          void handlePatchIssue({assignedToUserId: e.target.value || null})
                        }
                        className="mt-1 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-white/15 dark:bg-[#141416] dark:text-white"
                      >
                        <option value="">Unassigned</option>
                        {(overview?.assignees ?? []).map((a) => (
                          <option key={a.userId} value={a.userId}>
                            {a.displayName} ({a.role})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Sanitized Message & Stack */}
                  <div className="rounded-xl border border-slate-900/10 bg-slate-50 p-3.5 dark:border-white/10 dark:bg-[#141416]">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-[#D2CCC6]">
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                      <span>Sanitized Error Message</span>
                    </div>
                    <p className="mt-1.5 whitespace-pre-wrap break-words font-mono text-[11px] text-slate-900 dark:text-white">
                      {detail.issue.sanitizedMessage}
                    </p>
                    {detail.issue.sanitizedStack && (
                      <>
                        <p className="mt-3 text-[11px] font-bold text-slate-700 dark:text-[#D2CCC6]">
                          Sanitized Stack Trace
                        </p>
                        <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-950 p-3 font-mono text-[10px] leading-relaxed text-slate-100">
                          {detail.issue.sanitizedStack}
                        </pre>
                      </>
                    )}
                    {Object.keys(detail.issue.context).length > 0 && (
                      <>
                        <p className="mt-3 text-[11px] font-bold text-slate-700 dark:text-[#D2CCC6]">
                          Sanitized Context
                        </p>
                        <pre className="mt-1 overflow-auto rounded-lg bg-slate-950/90 p-2.5 font-mono text-[10px] text-emerald-200">
                          {JSON.stringify(detail.issue.context, null, 2)}
                        </pre>
                      </>
                    )}
                  </div>

                  {/* Recent Occurrences */}
                  <div>
                    <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                      Recent Occurrences ({detail.occurrences.length})
                    </h4>
                    <div className="mt-2 max-h-36 space-y-1.5 overflow-y-auto">
                      {detail.occurrences.map((o) => (
                        <div
                          key={o.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-slate-900/8 bg-white px-3 py-1.5 text-[11px] dark:border-white/10 dark:bg-[#141416]"
                        >
                          <span className="truncate font-mono text-slate-700 dark:text-[#D2CCC6]">
                            {o.environment}{o.releaseVersion ? ` · ${o.releaseVersion}` : ''}{o.httpPath ? ` · ${o.httpMethod ?? ''} ${o.httpPath}` : ''}
                          </span>
                          <span className="shrink-0 text-[10px] text-slate-500">
                            {new Date(o.createdAtIso).toLocaleString()}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Notes & Audit History */}
                  <div>
                    <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                      Investigation Notes & Activity ({detail.notes.length})
                    </h4>
                    <div className="mt-2 space-y-2">
                      {detail.notes.map((n) => (
                        <div
                          key={n.id}
                          className="rounded-xl border border-slate-900/8 bg-slate-50/70 p-2.5 text-xs dark:border-white/10 dark:bg-[#141416]"
                        >
                          <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-[#A5A09B]">
                            <span className="font-bold text-slate-800 dark:text-white">{n.authorHandle}</span>
                            <span>{new Date(n.createdAtIso).toLocaleString()}</span>
                          </div>
                          <p className="mt-1 whitespace-pre-wrap text-slate-700 dark:text-[#D2CCC6]">{n.body}</p>
                        </div>
                      ))}
                    </div>
                    <form onSubmit={(e) => void handleAddNote(e)} className="mt-3 flex gap-2">
                      <input
                        type="text"
                        value={noteInput}
                        onChange={(e) => setNoteInput(e.target.value)}
                        placeholder="Add an internal investigation note..."
                        className="flex-1 rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs dark:border-white/15 dark:bg-[#141416] dark:text-white"
                      />
                      <button
                        type="submit"
                        disabled={saving || !noteInput.trim()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#c84902] disabled:opacity-50 dark:bg-white dark:text-black"
                      >
                        <Send className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Post</span>
                      </button>
                    </form>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
