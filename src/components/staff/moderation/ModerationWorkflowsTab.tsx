import {FormEvent, useCallback, useEffect, useState} from 'react';
import {AlertTriangle, CheckCircle2, ExternalLink, Eye, Gavel, Save, ShieldCheck, Trash2, X} from 'lucide-react';
import {mapleApiRequest} from '../../../context/PlatformContext';
import {MapleSelect} from '../../MapleSelect';
import {
  REPORT_SOURCE_LABELS,
  canReviewDiscordReport,
  type DiscordReportPunishmentPrefill,
  type ReportSourceType,
} from '../../../../shared/discordReports';
import {
  ModToggle,
  hasModPerm,
  type ModerationActorSummary,
  type ModerationGuildConfig,
  type WorkflowsPayload,
} from './types';

interface Props {
  config: ModerationGuildConfig;
  actor: ModerationActorSummary;
  onRefresh: () => Promise<void>;
  onOpenCases: (caseId?: string) => void;
  onFeedback: (fb: {ok: boolean; text: string} | null) => void;
  onIssuePunishmentFromReport?: (prefill: DiscordReportPunishmentPrefill) => void;
  onOpenPunishment?: (punishmentCode: string) => void;
  reportsRefreshTick?: number;
}

export function ModerationWorkflowsTab({
  config,
  actor,
  onRefresh,
  onOpenCases,
  onFeedback,
  onIssuePunishmentFromReport,
  onOpenPunishment,
  reportsRefreshTick,
}: Props) {
  const canWorkflows = hasModPerm(actor, 'mod.manage_workflows');
  const canAppeals = hasModPerm(actor, 'mod.review_appeals');
  const canReports = hasModPerm(actor, 'mod.manage_reports');
  const canSuggestions = hasModPerm(actor, 'mod.manage_suggestions');
  const canAnnouncements = hasModPerm(actor, 'mod.manage_announcements');
  const canRestrictions = hasModPerm(actor, 'mod.manage_restrictions');

  const [wfConfig, setWfConfig] = useState(config.workflows);
  const [data, setData] = useState<WorkflowsPayload | null>(null);
  const [saving, setSaving] = useState(false);

  // Announcement form
  const [annTitle, setAnnTitle] = useState('');
  const [annChannel, setAnnChannel] = useState('');
  const [annBody, setAnnBody] = useState('');

  // Restriction form
  const [resChannel, setResChannel] = useState('');
  const [resSeconds, setResSeconds] = useState('15');
  const [resReason, setResReason] = useState('');

  const [reportBusyId, setReportBusyId] = useState<string | null>(null);
  const [dismissingReportId, setDismissingReportId] = useState<string | null>(null);
  const [dismissNote, setDismissNote] = useState('');
  const [evidenceLightbox, setEvidenceLightbox] = useState<{
    url: string;
    title: string;
    reportId: string;
    messageContent?: string | null;
  } | null>(null);

  const loadData = useCallback(async () => {
    const res = await mapleApiRequest<WorkflowsPayload>('/api/v1/staff/moderation/workflows');
    if (res.ok) setData(res.data);
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData, reportsRefreshTick]);

  useEffect(() => {
    if (!evidenceLightbox) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setEvidenceLightbox(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [evidenceLightbox]);

  const saveWorkflowConfig = async () => {
    setSaving(true);
    try {
      const res = await mapleApiRequest('/api/v1/staff/moderation/config', {
        method: 'PUT',
        body: JSON.stringify({workflows: wfConfig, changeSummary: 'Updated workflow channels & templates'}),
      });
      if (!res.ok) onFeedback({ok: false, text: res.data.error || 'Could not save workflow config.'});
      else {
        onFeedback({ok: true, text: 'Workflow channel & message settings saved.'});
        await onRefresh();
      }
    } finally {
      setSaving(false);
    }
  };

  const reviewAppealItem = async (id: string, status: 'approved' | 'denied') => {
    const res = await mapleApiRequest<{error?: string}>(
      `/api/v1/staff/moderation/appeals/${encodeURIComponent(id)}/review`,
      {method: 'POST', body: JSON.stringify({status})},
    );
    if (!res.ok) onFeedback({ok: false, text: res.data.error || 'Appeal review blocked.'});
    else {
      onFeedback({ok: true, text: `Appeal ${status}.`});
      await loadData();
    }
  };

  const updateReport = async (id: string, status: string, convertToCase?: boolean) => {
    setReportBusyId(id);
    try {
      const res = await mapleApiRequest<{createdCaseId?: string; error?: string}>(
        `/api/v1/staff/moderation/reports/${encodeURIComponent(id)}`,
        {method: 'PATCH', body: JSON.stringify({status, convertToCase})},
      );
      if (!res.ok) onFeedback({ok: false, text: res.data.error || 'Could not update report.'});
      else {
        onFeedback({
          ok: true,
          text: convertToCase && res.data.createdCaseId ? 'Converted report into moderation case.' : 'Report updated.',
        });
        await loadData();
        if (convertToCase && res.data.createdCaseId) onOpenCases(res.data.createdCaseId);
      }
    } finally {
      setReportBusyId(null);
    }
  };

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
        onFeedback({ok: true, text: `Report ${id} marked as Not a Violation. Evidence preserved for history.`});
        await loadData();
      }
    } finally {
      setReportBusyId(null);
    }
  };

  const handleIssuePunishment = async (id: string) => {
    setReportBusyId(id);
    try {
      const res = await mapleApiRequest<{prefill?: DiscordReportPunishmentPrefill; error?: string}>(
        `/api/v1/staff/moderation/reports/${encodeURIComponent(id)}/punishment-prefill`,
      );
      if (!res.ok || !res.data.prefill) {
        onFeedback({ok: false, text: res.data.error || 'Could not prepare punishment window for this report.'});
        await loadData();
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

  const updateSuggestion = async (id: string, status: string) => {
    const res = await mapleApiRequest(`/api/v1/staff/moderation/suggestions/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({status}),
    });
    if (!res.ok) onFeedback({ok: false, text: res.data.error || 'Could not update suggestion.'});
    else {
      onFeedback({ok: true, text: `Suggestion marked ${status}.`});
      await loadData();
    }
  };

  const createAnn = async (e: FormEvent) => {
    e.preventDefault();
    const res = await mapleApiRequest('/api/v1/staff/moderation/announcements', {
      method: 'POST',
      body: JSON.stringify({title: annTitle, channelId: annChannel, messageContent: annBody}),
    });
    if (!res.ok) onFeedback({ok: false, text: res.data.error || 'Failed to schedule announcement.'});
    else {
      setAnnTitle('');
      setAnnChannel('');
      setAnnBody('');
      onFeedback({ok: true, text: 'Scheduled announcement saved.'});
      await loadData();
    }
  };

  const deleteAnn = async (id: string) => {
    await mapleApiRequest(`/api/v1/staff/moderation/announcements/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    await loadData();
  };

  const addRestriction = async (e: FormEvent) => {
    e.preventDefault();
    const res = await mapleApiRequest('/api/v1/staff/moderation/restrictions', {
      method: 'POST',
      body: JSON.stringify({
        channelId: resChannel,
        slowmodeSeconds: Number(resSeconds) || 10,
        reason: resReason || 'Temporary slowmode restriction',
        durationMinutes: 60,
      }),
    });
    if (!res.ok) onFeedback({ok: false, text: res.data.error || 'Failed to apply restriction.'});
    else {
      setResChannel('');
      setResReason('');
      onFeedback({ok: true, text: 'Temporary channel slowmode applied.'});
      await loadData();
    }
  };

  const liftRestriction = async (id: string) => {
    await mapleApiRequest(`/api/v1/staff/moderation/restrictions/${encodeURIComponent(id)}/lift`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
    await loadData();
  };

  const inputCls =
    'mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 dark:border-white/12 dark:bg-[#141416] dark:text-white';
  const labelCls = 'block text-[11px] font-semibold text-slate-700 dark:text-[#D2CCC6]';

  return (
    <div className="space-y-5">
      {/* Welcome / Leave / Verification / Notifications */}
      <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-900 dark:text-white">
            Welcome, Leave, Verification & Event Notification Channels
          </h3>
          {canWorkflows && (
            <button
              type="button"
              disabled={saving}
              onClick={saveWorkflowConfig}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#c84902] disabled:opacity-50 dark:bg-white dark:text-black"
            >
              <Save className="h-3.5 w-3.5" />
              Save Settings
            </button>
          )}
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
          <div>
            <label className={labelCls}>Welcome Channel ID</label>
            <input
              type="text"
              value={wfConfig.welcomeChannelId}
              onChange={(e) => setWfConfig({...wfConfig, welcomeChannelId: e.target.value})}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Leave Channel ID</label>
            <input
              type="text"
              value={wfConfig.leaveChannelId}
              onChange={(e) => setWfConfig({...wfConfig, leaveChannelId: e.target.value})}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Verified Role ID</label>
            <input
              type="text"
              value={wfConfig.verifiedRoleId}
              onChange={(e) => setWfConfig({...wfConfig, verifiedRoleId: e.target.value})}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Moderation Incident Log Channel ID</label>
            <input
              type="text"
              value={wfConfig.modLogChannelId}
              onChange={(e) => setWfConfig({...wfConfig, modLogChannelId: e.target.value})}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Server Event Log Channel ID</label>
            <input
              type="text"
              value={wfConfig.eventLogChannelId}
              onChange={(e) => setWfConfig({...wfConfig, eventLogChannelId: e.target.value})}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>Staff Alert Role ID</label>
            <input
              type="text"
              value={wfConfig.staffAlertRoleId}
              onChange={(e) => setWfConfig({...wfConfig, staffAlertRoleId: e.target.value})}
              className={inputCls}
            />
          </div>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
          <div>
            <label className={labelCls}>Welcome Template ({`{user}`}, {`{username}`})</label>
            <textarea
              rows={2}
              value={wfConfig.welcomeTemplate}
              onChange={(e) => setWfConfig({...wfConfig, welcomeTemplate: e.target.value})}
              className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-white/12 dark:bg-[#141416] dark:text-white"
            />
          </div>
          <div>
            <label className={labelCls}>Leave Template</label>
            <textarea
              rows={2}
              value={wfConfig.leaveTemplate}
              onChange={(e) => setWfConfig({...wfConfig, leaveTemplate: e.target.value})}
              className="mt-1 w-full rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-white/12 dark:bg-[#141416] dark:text-white"
            />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-4 text-xs">
          <label className="flex items-center gap-2">
            <ModToggle
              label="Welcome embed"
              checked={wfConfig.welcomeUseEmbed}
              disabled={!canWorkflows}
              onChange={(v) => setWfConfig({...wfConfig, welcomeUseEmbed: v})}
            />
            Welcome as Embed
          </label>
          <label className="flex items-center gap-2">
            <ModToggle
              label="Require Maple link for verification"
              checked={wfConfig.requireMapleLinkForVerify}
              disabled={!canWorkflows}
              onChange={(v) => setWfConfig({...wfConfig, requireMapleLinkForVerify: v})}
            />
            Require Maple Account Link for Verification
          </label>
        </div>
      </div>

      {/* Discord Reports Review Queue (Full Width for Evidence & Actions) */}
      <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wide text-slate-900 dark:text-white">
              Discord Reports Queue ({data?.reports.length ?? 0})
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
              Review suspicious messages, inspect attached screenshot evidence inline, dismiss non-violations, or launch the pre-filled punishment window.
            </p>
          </div>
          <span className="font-mono text-[10.5px] font-semibold text-slate-500 dark:text-[#A5A09B]">
            {(data?.reports ?? []).filter((r) => canReviewDiscordReport(r.status, r.linkedPunishmentId)).length} pending review
          </span>
        </div>

        <div className="mt-3 space-y-3">
          {(data?.reports ?? []).length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-900/12 bg-slate-50 p-4 text-center text-xs text-slate-500 dark:border-white/12 dark:bg-[#141416] dark:text-[#A5A09B]">
              No Discord reports queued.
            </p>
          ) : (
            data!.reports.map((r) => {
              const reviewable = canReviewDiscordReport(r.status, r.linkedPunishmentId);
              const busy = reportBusyId === r.id;
              const isDismissing = dismissingReportId === r.id;
              const sourceLabel =
                REPORT_SOURCE_LABELS[(r.source as ReportSourceType) ?? 'discord_report'] ?? 'Discord Report';
              const isNotViolation = r.resolutionType === 'not_a_violation';
              const isPunished = Boolean(r.linkedPunishmentId || r.resolutionType === 'punishment');

              return (
                <article
                  key={r.id}
                  data-testid={`discord-report-card-${r.id}`}
                  className="rounded-xl border border-slate-900/10 bg-slate-50/90 p-3.5 text-xs dark:border-white/10 dark:bg-[#141416]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded border border-[#E25303]/30 bg-[#FFF3EC] px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-[#C74602] dark:border-[#F09A5A]/30 dark:bg-[#2A1407] dark:text-[#F09A5A]">
                        {sourceLabel}
                      </span>
                      <span className="font-mono text-[10.5px] text-slate-500 dark:text-[#A5A09B]">
                        {r.id}
                      </span>
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {r.targetUsername}
                      </span>
                      <span className="font-mono text-[10.5px] text-slate-500 dark:text-[#A5A09B]">
                        (DC: {r.targetDiscordId})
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
                          Punishment Issued{r.linkedPunishmentCode ? ` · ${r.linkedPunishmentCode}` : ''}
                        </span>
                      ) : isNotViolation ? (
                        <span className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-950/40 dark:text-emerald-300">
                          <ShieldCheck className="h-3 w-3" />
                          Not a Violation
                        </span>
                      ) : (
                        <span className="rounded border border-slate-900/12 bg-white px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-slate-600 dark:border-white/15 dark:bg-[#19191D] dark:text-[#D2CCC6]">
                          {r.status}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_auto]">
                    <div className="min-w-0 space-y-2">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-[#A5A09B]">
                        <span>
                          Reporter: <strong className="text-slate-700 dark:text-[#D2CCC6]">{r.reporterUsername}</strong>
                        </span>
                        {(r.channelName || r.channelId) && (
                          <span className="font-mono">
                            Channel: {r.channelName ? `#${r.channelName}` : r.channelId}
                            {r.channelName && r.channelId ? ` (${r.channelId})` : ''}
                          </span>
                        )}
                        {r.messageId && <span className="font-mono">Msg ID: {r.messageId}</span>}
                        {r.linkedMinecraftUuid && (
                          <span className="font-mono">UUID: {r.linkedMinecraftUuid}</span>
                        )}
                        <span>
                          {new Date(r.messageTimestampIso ?? r.createdAtIso).toLocaleString()}
                        </span>
                      </div>

                      <p className="font-semibold text-slate-900 dark:text-white">
                        Reason: <span className="font-normal text-slate-700 dark:text-[#D2CCC6]">{r.reason}</span>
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
                            Reviewed by <strong className="text-slate-800 dark:text-white">{r.reviewedByHandle}</strong>
                            {r.reviewedAtIso ? ` · ${new Date(r.reviewedAtIso).toLocaleString()}` : ''}
                            {r.resolutionNote ? ` — "${r.resolutionNote}"` : ''}
                          </span>
                        </p>
                      )}
                    </div>

                    {r.hasEvidenceImage && r.evidenceImageUrl && (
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
                            className="h-24 w-40 object-cover sm:h-24 sm:w-44"
                          />
                          <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-slate-950/70 py-1 text-[10px] font-semibold text-white">
                            <Eye className="h-3 w-3" />
                            View Evidence
                          </span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Action Controls */}
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-900/8 pt-2.5 dark:border-white/8">
                    {canReports && reviewable && !isDismissing && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleIssuePunishment(r.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#E25303] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#c84902] disabled:opacity-50"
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
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/15 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:border-white/15 dark:bg-[#19191D] dark:text-[#EAE5E0] dark:hover:bg-[#232328]"
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                          Mark as Not a Violation
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void updateReport(r.id, 'actioned', true)}
                          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-slate-600 hover:bg-slate-200/70 disabled:opacity-50 dark:text-[#A5A09B] dark:hover:bg-white/10"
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
                          placeholder="Optional review note (e.g. sarcasm/context checked)..."
                          className="min-w-[200px] flex-1 rounded-lg border border-slate-900/15 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-white/15 dark:bg-[#0D0D0F] dark:text-white"
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleMarkNotViolation(r.id)}
                          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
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
                          className="rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-200/70 dark:text-[#A5A09B] dark:hover:bg-white/10"
                        >
                          Cancel
                        </button>
                      </div>
                    )}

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
                </article>
              );
            })
          )}
        </div>
      </div>

      {/* Appeals Queue */}
      <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
        <h3 className="text-xs font-bold uppercase tracking-wide text-slate-900 dark:text-white">
          Appeals Queue ({data?.appeals.length ?? 0})
        </h3>
        <p className="text-[10.5px] text-slate-500">
          Self-approval is strictly blocked server-side by Discord/Maple identity.
        </p>
        <div className="mt-3 max-h-64 space-y-2 overflow-y-auto">
          {(data?.appeals ?? []).length === 0 ? (
            <p className="text-xs text-slate-500">No appeals submitted.</p>
          ) : (
            data!.appeals.map((a) => (
              <div key={a.id} className="rounded-lg border border-slate-900/8 bg-slate-50 p-3 text-xs dark:border-white/8 dark:bg-[#141416]">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900 dark:text-white">
                    @{a.memberUsername} {a.caseId ? `· ${a.caseId}` : ''}
                  </span>
                  <span className="font-mono text-[10.5px] uppercase text-slate-500">{a.status}</span>
                </div>
                <p className="mt-1 text-slate-600 dark:text-[#A5A09B]">{a.appealText}</p>
                {canAppeals && a.status === 'pending' && (
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      onClick={() => void reviewAppealItem(a.id, 'approved')}
                      className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                    >
                      Approve & Reverse
                    </button>
                    <button
                      type="button"
                      onClick={() => void reviewAppealItem(a.id, 'denied')}
                      className="rounded bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                    >
                      Deny
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Inline Evidence Lightbox */}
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
                <p className="font-mono text-[11px] text-[#A5A09B]">Report {evidenceLightbox.reportId}</p>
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
                alt={evidenceLightbox.title}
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

      {/* Suggestions */}
      <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
        <h3 className="text-xs font-bold uppercase tracking-wide text-slate-900 dark:text-white">
          Community Suggestions ({data?.suggestions.length ?? 0})
        </h3>
        <div className="mt-3 space-y-2">
          {(data?.suggestions ?? []).length === 0 ? (
            <p className="text-xs text-slate-500">No suggestions yet.</p>
          ) : (
            data!.suggestions.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-900/8 bg-slate-50 p-3 text-xs dark:border-white/8 dark:bg-[#141416]">
                <div>
                  <p className="font-semibold text-slate-900 dark:text-white">{s.title}</p>
                  <p className="text-[11px] text-slate-500">{s.content} — by @{s.authorUsername}</p>
                </div>
                {canSuggestions && (
                  <MapleSelect
                    size="sm"
                    className="w-36"
                    value={s.status}
                    onChange={(v) => void updateSuggestion(s.id, v)}
                    options={[
                      {value: 'pending', label: 'Pending'},
                      {value: 'under_review', label: 'Under Review'},
                      {value: 'approved', label: 'Approved'},
                      {value: 'implemented', label: 'Implemented'},
                      {value: 'declined', label: 'Declined'},
                    ]}
                  />
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Scheduled Announcements & Temp Channel Restrictions */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-900 dark:text-white">
            Scheduled Announcements
          </h3>
          {canAnnouncements && (
            <form onSubmit={createAnn} className="mt-3 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  value={annTitle}
                  onChange={(e) => setAnnTitle(e.target.value)}
                  placeholder="Title"
                  className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs dark:border-white/12 dark:bg-[#141416] dark:text-white"
                />
                <input
                  type="text"
                  required
                  value={annChannel}
                  onChange={(e) => setAnnChannel(e.target.value)}
                  placeholder="Channel ID"
                  className="rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-white/12 dark:bg-[#141416] dark:text-white"
                />
              </div>
              <textarea
                rows={2}
                required
                value={annBody}
                onChange={(e) => setAnnBody(e.target.value)}
                placeholder="Announcement message..."
                className="w-full rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs dark:border-white/12 dark:bg-[#141416] dark:text-white"
              />
              <button type="submit" className="rounded-lg bg-[#E25303] px-3 py-1.5 text-xs font-semibold text-white">
                Schedule
              </button>
            </form>
          )}
          <div className="mt-3 space-y-1.5">
            {(data?.announcements ?? []).map((a) => (
              <div key={a.id} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-[#141416]">
                <span className="truncate font-medium">{a.title} (#{a.channelId})</span>
                {canAnnouncements && (
                  <button type="button" onClick={() => void deleteAnn(a.id)} className="text-slate-400 hover:text-red-600">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-900/10 bg-white/95 p-4 dark:border-white/12 dark:bg-[#19191D]/90">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-900 dark:text-white">
            Temporary Channel Restrictions (Slowmode)
          </h3>
          {canRestrictions && (
            <form onSubmit={addRestriction} className="mt-3 grid grid-cols-12 gap-2">
              <input
                type="text"
                required
                value={resChannel}
                onChange={(e) => setResChannel(e.target.value)}
                placeholder="Channel ID"
                className="col-span-5 rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-white/12 dark:bg-[#141416] dark:text-white"
              />
              <input
                type="number"
                min={0}
                max={21600}
                value={resSeconds}
                onChange={(e) => setResSeconds(e.target.value)}
                placeholder="Secs"
                className="col-span-2 rounded-lg border border-slate-900/12 bg-white px-2 py-1.5 font-mono text-xs dark:border-white/12 dark:bg-[#141416] dark:text-white"
              />
              <input
                type="text"
                value={resReason}
                onChange={(e) => setResReason(e.target.value)}
                placeholder="Reason"
                className="col-span-3 rounded-lg border border-slate-900/12 bg-white px-2.5 py-1.5 text-xs dark:border-white/12 dark:bg-[#141416] dark:text-white"
              />
              <button type="submit" className="col-span-2 rounded-lg bg-[#E25303] px-2 py-1.5 text-xs font-semibold text-white">
                Apply
              </button>
            </form>
          )}
          <div className="mt-3 space-y-1.5">
            {(data?.restrictions ?? []).map((r) => (
              <div key={r.id} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs dark:bg-[#141416]">
                <span className="font-mono text-[11px]">
                  #{r.channelId} · {r.slowmodeSeconds}s · {r.status}
                </span>
                {canRestrictions && r.status === 'active' && (
                  <button
                    type="button"
                    onClick={() => void liftRestriction(r.id)}
                    className="rounded bg-emerald-600 px-2 py-0.5 text-[10.5px] font-semibold text-white"
                  >
                    Lift
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
