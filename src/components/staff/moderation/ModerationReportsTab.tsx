import {useCallback, useEffect, useMemo, useState} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Eye,
  Flag,
  Gavel,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import {mapleApiRequest} from '../../../context/PlatformContext';
import {
  REPORT_SOURCE_LABELS,
  canReviewDiscordReport,
  type DiscordReportPunishmentPrefill,
  type ReportSourceType,
} from '../../../../shared/discordReports';
import {
  hasModPerm,
  type ModerationActorSummary,
  type WorkflowsPayload,
} from './types';

type ReportFilter = 'pending' | 'all' | 'punished' | 'not_violation';

interface ModerationReportsTabProps {
  actor: ModerationActorSummary;
  onRefresh: () => Promise<void>;
  onOpenCases: (caseId?: string) => void;
  onFeedback: (fb: {ok: boolean; text: string} | null) => void;
  onIssuePunishmentFromReport?: (prefill: DiscordReportPunishmentPrefill) => void;
  onOpenPunishment?: (punishmentCode: string) => void;
  reportsRefreshTick?: number;
}

export function ModerationReportsTab({
  actor,
  onRefresh,
  onOpenCases,
  onFeedback,
  onIssuePunishmentFromReport,
  onOpenPunishment,
  reportsRefreshTick,
}: ModerationReportsTabProps) {
  const canReports = hasModPerm(actor, 'mod.manage_reports');
  const [reports, setReports] = useState<WorkflowsPayload['reports']>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<ReportFilter>('pending');
  const [reportBusyId, setReportBusyId] = useState<string | null>(null);
  const [dismissingReportId, setDismissingReportId] = useState<string | null>(null);
  const [dismissNote, setDismissNote] = useState('');
  const [evidenceLightbox, setEvidenceLightbox] = useState<{
    url: string;
    title: string;
    reportId: string;
    messageContent?: string | null;
  } | null>(null);

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const res = await mapleApiRequest<WorkflowsPayload>('/api/v1/staff/moderation/workflows');
      if (res.ok) {
        setReports(res.data.reports ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReports();
  }, [loadReports, reportsRefreshTick]);

  useEffect(() => {
    if (!evidenceLightbox) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEvidenceLightbox(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [evidenceLightbox]);

  const counts = useMemo(() => {
    let pending = 0;
    let punished = 0;
    let notViolation = 0;
    for (const r of reports) {
      if (canReviewDiscordReport(r.status, r.linkedPunishmentId)) pending += 1;
      else if (r.linkedPunishmentId || r.resolutionType === 'punishment') punished += 1;
      else if (r.resolutionType === 'not_a_violation') notViolation += 1;
    }
    return {pending, all: reports.length, punished, notViolation};
  }, [reports]);

  const visibleReports = useMemo(() => {
    return reports.filter((r) => {
      if (filter === 'all') return true;
      if (filter === 'pending') return canReviewDiscordReport(r.status, r.linkedPunishmentId);
      if (filter === 'punished') {
        return Boolean(r.linkedPunishmentId || r.resolutionType === 'punishment');
      }
      return r.resolutionType === 'not_a_violation';
    });
  }, [reports, filter]);

  const handleMarkNotViolation = async (id: string) => {
    setReportBusyId(id);
    try {
      const res = await mapleApiRequest<{error?: string}>(
        `/api/v1/staff/moderation/reports/${encodeURIComponent(id)}/not-violation`,
        {method: 'POST', body: JSON.stringify({resolutionNote: dismissNote.trim() || null})},
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error || 'Could not dismiss report.'});
      } else {
        setDismissingReportId(null);
        setDismissNote('');
        onFeedback({
          ok: true,
          text: `Report ${id} marked as Not a Violation. Evidence preserved for history.`,
        });
        await Promise.all([loadReports(), onRefresh()]);
      }
    } finally {
      setReportBusyId(null);
    }
  };

  const handleIssuePunishment = async (id: string) => {
    setReportBusyId(id);
    try {
      const res = await mapleApiRequest<{
        prefill?: DiscordReportPunishmentPrefill;
        error?: string;
      }>(`/api/v1/staff/moderation/reports/${encodeURIComponent(id)}/punishment-prefill`);
      if (!res.ok || !res.data.prefill) {
        onFeedback({
          ok: false,
          text: res.data.error || 'Could not prepare punishment window for this report.',
        });
        await loadReports();
        return;
      }
      if (onIssuePunishmentFromReport) {
        onIssuePunishmentFromReport(res.data.prefill);
      } else {
        onFeedback({ok: false, text: 'Punishment issuance window is unavailable in this view.'});
      }
    } finally {
      setReportBusyId(null);
    }
  };

  const handleConvertToCase = async (id: string) => {
    setReportBusyId(id);
    try {
      const res = await mapleApiRequest<{createdCaseId?: string; error?: string}>(
        `/api/v1/staff/moderation/reports/${encodeURIComponent(id)}`,
        {method: 'PATCH', body: JSON.stringify({status: 'actioned', convertToCase: true})},
      );
      if (!res.ok) {
        onFeedback({ok: false, text: res.data.error || 'Could not convert report.'});
      } else {
        onFeedback({
          ok: true,
          text: res.data.createdCaseId ? 'Converted report into moderation case.' : 'Report updated.',
        });
        await Promise.all([loadReports(), onRefresh()]);
        if (res.data.createdCaseId) onOpenCases(res.data.createdCaseId);
      }
    } finally {
      setReportBusyId(null);
    }
  };

  const filterOptions: ReadonlyArray<{id: ReportFilter; label: string; count: number}> = [
    {id: 'pending', label: 'Pending Review', count: counts.pending},
    {id: 'all', label: 'All Reports', count: counts.all},
    {id: 'punished', label: 'Punished', count: counts.punished},
    {id: 'not_violation', label: 'Not a Violation', count: counts.notViolation},
  ];

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#FFF3EC] text-[#E25303] dark:bg-[#2A1407] dark:text-[#F09A5A]">
              <Flag className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-950 dark:text-white">
                Discord Reports Review
              </h3>
              <p className="text-[11.5px] text-slate-500 dark:text-[#A5A09B]">
                Inspect flagged messages and Discord screenshots. Mark non-violations or click Issue Punishment to pick a reason only.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void Promise.all([loadReports(), onRefresh()])}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-white/15 dark:bg-[#141416] dark:text-[#D2CCC6]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {/* Status Filters */}
        <div className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-900/8 pt-3 dark:border-white/8">
          {filterOptions.map((opt) => {
            const active = filter === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(opt.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold transition-colors ${
                  active
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-black'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80 dark:bg-[#232328] dark:text-[#D2CCC6] dark:hover:bg-[#2C2C32]'
                }`}
              >
                <span>{opt.label}</span>
                <span
                  className={`font-mono text-[10.5px] tabular-nums ${
                    active ? 'opacity-80' : 'text-slate-500 dark:text-[#8E8780]'
                  }`}
                >
                  {opt.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-3 space-y-3">
          {loading && reports.length === 0 ? (
            <p className="rounded-lg border border-slate-900/10 bg-slate-50 p-6 text-center text-xs text-slate-500 dark:border-white/10 dark:bg-[#141416] dark:text-[#A5A09B]">
              Loading Discord reports...
            </p>
          ) : visibleReports.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-900/12 bg-slate-50 p-6 text-center text-xs text-slate-500 dark:border-white/12 dark:bg-[#141416] dark:text-[#A5A09B]">
              {filter === 'pending'
                ? 'All caught up — no Discord reports are waiting for review.'
                : 'No Discord reports match this filter.'}
            </p>
          ) : (
            visibleReports.map((r) => {
              const reviewable = canReviewDiscordReport(r.status, r.linkedPunishmentId);
              const busy = reportBusyId === r.id;
              const isDismissing = dismissingReportId === r.id;
              const sourceLabel =
                REPORT_SOURCE_LABELS[(r.source as ReportSourceType) ?? 'discord_report'] ??
                'Discord Report';
              const isNotViolation = r.resolutionType === 'not_a_violation';
              const isPunished = Boolean(r.linkedPunishmentId || r.resolutionType === 'punishment');

              return (
                <article
                  key={r.id}
                  data-testid={`discord-report-card-${r.id}`}
                  className="rounded-xl border border-slate-900/10 bg-slate-50/90 p-4 text-xs dark:border-white/10 dark:bg-[#141416]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded border border-[#E25303]/30 bg-[#FFF3EC] px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-[#C74602] dark:border-[#F09A5A]/30 dark:bg-[#2A1407] dark:text-[#F09A5A]">
                        {sourceLabel}
                      </span>
                      <span className="font-mono text-[10.5px] text-slate-500 dark:text-[#A5A09B]">
                        {r.id}
                      </span>
                      <span className="font-bold text-slate-950 dark:text-white">
                        {r.targetUsername}
                      </span>
                      <span className="font-mono text-[10.5px] text-slate-500 dark:text-[#A5A09B]">
                        DC: {r.targetDiscordId}
                      </span>
                      {r.linkedMinecraftUsername ? (
                        <span className="rounded border border-emerald-500/30 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-950/40 dark:text-emerald-300">
                          MC: {r.linkedMinecraftUsername}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded border border-amber-500/35 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:border-amber-400/30 dark:bg-amber-950/40 dark:text-amber-200">
                          <AlertTriangle className="h-3 w-3" />
                          MC not linked
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {isPunished ? (
                        <span className="inline-flex items-center gap-1 rounded border border-red-500/30 bg-red-50 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-red-700 dark:border-red-400/30 dark:bg-red-950/40 dark:text-red-300">
                          <Gavel className="h-3 w-3" />
                          Punished{r.linkedPunishmentCode ? ` · ${r.linkedPunishmentCode}` : ''}
                        </span>
                      ) : isNotViolation ? (
                        <span className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-950/40 dark:text-emerald-300">
                          <ShieldCheck className="h-3 w-3" />
                          Not a Violation
                        </span>
                      ) : (
                        <span className="rounded border border-slate-900/12 bg-white px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-slate-700 dark:border-white/15 dark:bg-[#19191D] dark:text-[#D2CCC6]">
                          Pending Review
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-3.5 md:grid-cols-[minmax(0,1fr)_auto]">
                    <div className="min-w-0 space-y-2">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-[#A5A09B]">
                        <span>
                          Flagged by:{' '}
                          <strong className="text-slate-700 dark:text-[#D2CCC6]">
                            {r.reporterUsername}
                          </strong>
                        </span>
                        {(r.channelName || r.channelId) && (
                          <span className="font-mono">
                            {r.channelName ? `#${r.channelName}` : `Channel ${r.channelId}`}
                            {r.channelName && r.channelId ? ` (${r.channelId})` : ''}
                          </span>
                        )}
                        {r.messageId && <span className="font-mono">Msg {r.messageId}</span>}
                        {r.linkedMinecraftUuid && (
                          <span className="font-mono">UUID: {r.linkedMinecraftUuid}</span>
                        )}
                        <span>{new Date(r.messageTimestampIso ?? r.createdAtIso).toLocaleString()}</span>
                      </div>

                      <p className="font-semibold text-slate-900 dark:text-white">
                        Flag reason:{' '}
                        <span className="font-normal text-slate-700 dark:text-[#D2CCC6]">
                          {r.reason}
                        </span>
                      </p>

                      {(r.messageContent || r.evidenceText) && (
                        <blockquote className="rounded-lg border border-slate-900/10 bg-white px-3 py-2 text-xs whitespace-pre-wrap text-slate-800 dark:border-white/10 dark:bg-[#0D0D0F] dark:text-[#EAE5E0]">
                          {r.messageContent ?? r.evidenceText}
                        </blockquote>
                      )}

                      {r.reviewedByHandle && (
                        <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-[#A5A09B]">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                          <span>
                            Reviewed by{' '}
                            <strong className="text-slate-800 dark:text-white">
                              {r.reviewedByHandle}
                            </strong>
                            {r.reviewedAtIso ? ` · ${new Date(r.reviewedAtIso).toLocaleString()}` : ''}
                            {r.resolutionNote ? ` — "${r.resolutionNote}"` : ''}
                          </span>
                        </p>
                      )}
                    </div>

                    {r.hasEvidenceImage && r.evidenceImageUrl ? (
                      <div className="shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setEvidenceLightbox({
                              url: r.evidenceImageUrl!,
                              title: r.evidenceImageName || `Discord Evidence (${r.id})`,
                              reportId: r.id,
                              messageContent: r.messageContent ?? r.evidenceText,
                            })
                          }
                          aria-label={`Inspect screenshot evidence for report ${r.id}`}
                          className="group relative block overflow-hidden rounded-lg border border-slate-900/15 bg-slate-950/5 transition-colors hover:border-[#E25303] dark:border-white/15"
                        >
                          <img
                            src={r.evidenceImageUrl}
                            alt={`Discord message screenshot for report ${r.id}`}
                            className="h-28 w-48 object-cover sm:h-28 sm:w-52"
                          />
                          <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-slate-950/75 py-1 text-[10px] font-semibold text-white">
                            <Eye className="h-3 w-3" />
                            Expand Screenshot
                          </span>
                        </button>
                      </div>
                    ) : (
                      <div className="flex h-24 w-44 shrink-0 items-center justify-center rounded-lg border border-dashed border-slate-900/15 bg-white/70 px-3 text-center text-[10.5px] text-slate-500 dark:border-white/15 dark:bg-[#0D0D0F]/60 dark:text-[#8E8780]">
                        No screenshot attached
                      </div>
                    )}
                  </div>

                  {/* Primary Staff Decision Actions */}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-900/8 pt-3 dark:border-white/8">
                    {canReports && reviewable && !isDismissing && (
                      <>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleIssuePunishment(r.id)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#c84902] disabled:opacity-50"
                          >
                            <Gavel className="h-3.5 w-3.5" />
                            Issue Punishment
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setDismissingReportId(r.id);
                              setDismissNote('');
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/15 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:border-white/15 dark:bg-[#19191D] dark:text-[#EAE5E0] dark:hover:bg-[#232328]"
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            Mark as Not a Violation
                          </button>
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleConvertToCase(r.id)}
                          className="rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-slate-500 hover:bg-slate-200/70 hover:text-slate-800 disabled:opacity-50 dark:text-[#A5A09B] dark:hover:bg-white/10 dark:hover:text-white"
                        >
                          Convert to Case
                        </button>
                      </>
                    )}

                    {canReports && reviewable && isDismissing && (
                      <div className="flex w-full flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={dismissNote}
                          onChange={(e) => setDismissNote(e.target.value)}
                          placeholder="Optional review note (e.g. context checked, not rule-breaking)..."
                          className="min-w-[200px] flex-1 rounded-lg border border-slate-900/15 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-white/15 dark:bg-[#0D0D0F] dark:text-white"
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleMarkNotViolation(r.id)}
                          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          Confirm Not a Violation
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setDismissingReportId(null);
                            setDismissNote('');
                          }}
                          className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-200/70 dark:text-[#A5A09B] dark:hover:bg-white/10"
                        >
                          Cancel
                        </button>
                      </div>
                    )}

                    {!canReports && reviewable && (
                      <span className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                        Read-only view — requires report review permission.
                      </span>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      {isPunished && r.linkedPunishmentCode && onOpenPunishment && (
                        <button
                          type="button"
                          onClick={() => onOpenPunishment(r.linkedPunishmentCode!)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#E25303]/35 bg-[#FFF3EC] px-2.5 py-1 text-[11px] font-semibold text-[#C74602] hover:bg-[#ffe7d9] dark:border-[#F09A5A]/35 dark:bg-[#2A1407] dark:text-[#F09A5A]"
                        >
                          <ExternalLink className="h-3 w-3" />
                          Open Punishment {r.linkedPunishmentCode}
                        </button>
                      )}
                      {r.linkedCaseId && (
                        <button
                          type="button"
                          onClick={() => onOpenCases(r.linkedCaseId!)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-900/12 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-white/12 dark:bg-[#19191D] dark:text-[#D2CCC6]"
                        >
                          Open Case {r.linkedCaseId}
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>
      </div>

      {/* Inline Evidence Screenshot Lightbox */}
      {evidenceLightbox && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-xs"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEvidenceLightbox(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Evidence preview for report ${evidenceLightbox.reportId}`}
            className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#141416] shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-white">{evidenceLightbox.title}</p>
                <p className="font-mono text-[11px] text-[#A5A09B]">
                  Report {evidenceLightbox.reportId}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close evidence preview"
                onClick={() => setEvidenceLightbox(null)}
                className="rounded-lg p-1.5 text-[#A5A09B] hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-auto p-4 text-center">
              <img
                src={evidenceLightbox.url}
                alt={`Full screenshot evidence for report ${evidenceLightbox.reportId}`}
                className="mx-auto max-h-[65vh] rounded-lg border border-white/10 object-contain"
              />
              {evidenceLightbox.messageContent && (
                <blockquote className="mx-auto mt-3 max-w-2xl rounded-lg border border-white/10 bg-[#0D0D0F] px-3 py-2 text-left text-xs whitespace-pre-wrap text-[#EAE5E0]">
                  {evidenceLightbox.messageContent}
                </blockquote>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
