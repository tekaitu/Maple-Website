import {FormEvent, useEffect, useState} from 'react';
import {AlertTriangle, Check, Eye, Gavel, Lock, User, X} from 'lucide-react';
import type {DiscordReportPunishmentPrefill} from '../../../../shared/discordReports';
import {formatDurationLabel} from '../../../../shared/moderation';
import {
  MAX_OFFENSE_MODE_LABELS,
  PUNISHMENT_TYPE_LABELS,
  type EscalationPreviewResult,
  type PunishmentReasonDto,
} from '../../../types/platform';

interface ReportPunishmentModalProps {
  report: DiscordReportPunishmentPrefill;
  reasons: PunishmentReasonDto[];
  reasonsLoading: boolean;
  selectedReasonId: string | null;
  escalationPreview: EscalationPreviewResult | null;
  error: string | null;
  busy: boolean;
  onSelectReason: (reasonId: string) => void;
  onSubmit: (e: FormEvent) => void;
  onClose: () => void;
}

export function ReportPunishmentModal({
  report,
  reasons,
  reasonsLoading,
  selectedReasonId,
  escalationPreview,
  error,
  busy,
  onSelectReason,
  onSubmit,
  onClose,
}: ReportPunishmentModalProps) {
  const [expandedImage, setExpandedImage] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (expandedImage) {
        setExpandedImage(false);
        return;
      }
      if (!busy) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busy, expandedImage, onClose]);

  const linked = report.identityLinkStatus === 'linked' ? report.candidate : null;
  const activeReasons = reasons.filter((r) => r.platform === 'discord' && r.isActive);

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-punishment-dialog-title"
        className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-900/15 bg-white shadow-2xl dark:border-white/15 dark:bg-[#19191D]"
      >
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-900/10 px-6 pt-5 pb-3.5 dark:border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FFF3EC] text-[#E25303] dark:bg-[#2A1407] dark:text-[#F09A5A]">
              <Gavel className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="report-punishment-dialog-title"
                className="font-display text-base font-extrabold text-slate-950 dark:text-white"
              >
                Issue Punishment from Discord Report
              </h2>
              <p className="text-xs text-slate-500 dark:text-[#A5A09B]">
                User and evidence are locked from{' '}
                <span className="font-mono font-semibold text-slate-700 dark:text-[#D2CCC6]">
                  {report.reportId}
                </span>
                . Choose a reason only.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            aria-label="Close issue punishment modal"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-[#A5A09B] dark:hover:bg-[#202024] dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="mx-6 mt-3 shrink-0 rounded-xl border border-red-500/30 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:bg-red-950/45 dark:text-red-300">
            {error}
          </div>
        )}

        <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
            {/* Locked Player Summary */}
            <section
              aria-label="Reported user"
              className="rounded-xl border border-slate-900/10 bg-slate-50 p-3.5 dark:border-white/10 dark:bg-[#141416]"
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-600 dark:text-[#A5A09B]">
                  <User className="h-3.5 w-3.5" />
                  Reported User
                </span>
                <span className="inline-flex items-center gap-1 font-mono text-[10.5px] font-semibold text-slate-500 dark:text-[#8E8780]">
                  <Lock className="h-3 w-3" />
                  Locked from report
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                <span className="font-bold text-slate-950 dark:text-white">
                  {report.targetDiscordUsername}
                </span>
                <span className="font-mono text-[11px] text-slate-500 dark:text-[#A5A09B]">
                  DC: {report.targetDiscordId}
                </span>
                {linked?.minecraftUsername && (
                  <span className="rounded border border-emerald-500/30 bg-emerald-50 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-950/40 dark:text-emerald-300">
                    MC: {linked.minecraftUsername}
                  </span>
                )}
                {linked && (
                  <span className="font-mono text-[10.5px] text-slate-500 dark:text-[#A5A09B]">
                    {linked.priorPunishmentsCount} prior punishment(s)
                  </span>
                )}
              </div>
              {linked?.minecraftUuid && (
                <p className="mt-1 font-mono text-[10.5px] text-slate-500 dark:text-[#8E8780]">
                  UUID: {linked.minecraftUuid}
                </p>
              )}
              {report.identityLinkStatus !== 'linked' && report.identityWarning && (
                <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-amber-500/40 bg-amber-50 px-2.5 py-2 text-[11px] font-medium text-amber-900 dark:border-amber-400/30 dark:bg-amber-950/50 dark:text-amber-100">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{report.identityWarning}</span>
                </p>
              )}
            </section>

            {/* Locked Evidence Summary */}
            <section
              aria-label="Report evidence"
              className="rounded-xl border border-slate-900/10 bg-slate-50 p-3.5 dark:border-white/10 dark:bg-[#141416]"
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-600 dark:text-[#A5A09B]">
                  Attached Evidence
                </span>
                <span className="font-mono text-[10.5px] text-slate-500 dark:text-[#8E8780]">
                  Auto-attached on submit
                </span>
              </div>

              {report.hasEvidenceImage && report.evidenceImageUrl && (
                <button
                  type="button"
                  onClick={() => setExpandedImage(true)}
                  aria-label="Expand Discord evidence screenshot"
                  className="group relative mb-3 block w-full overflow-hidden rounded-lg border border-slate-900/15 bg-black/5 text-left transition-colors hover:border-[#E25303] dark:border-white/15"
                >
                  <img
                    src={report.evidenceImageUrl}
                    alt={`Screenshot evidence for report ${report.reportId}`}
                    className="max-h-56 w-full bg-slate-950/5 object-contain dark:bg-black/40"
                  />
                  <span className="inline-flex w-full items-center justify-center gap-1.5 bg-slate-900/80 py-1.5 text-[11px] font-semibold text-white">
                    <Eye className="h-3.5 w-3.5" />
                    Click to inspect full screenshot
                  </span>
                </button>
              )}

              <div className="space-y-1.5 text-xs">
                <p className="font-semibold text-slate-900 dark:text-white">
                  Flag reason:{' '}
                  <span className="font-normal text-slate-700 dark:text-[#D2CCC6]">
                    {report.reason}
                  </span>
                </p>
                {(report.channelName || report.channelId || report.messageId) && (
                  <p className="font-mono text-[10.5px] text-slate-500 dark:text-[#A5A09B]">
                    {report.channelName
                      ? `#${report.channelName}`
                      : report.channelId
                        ? `Channel ${report.channelId}`
                        : ''}
                    {report.messageId ? ` · Msg ${report.messageId}` : ''}
                    {report.messageTimestampIso
                      ? ` · ${new Date(report.messageTimestampIso).toLocaleString()}`
                      : ''}
                  </p>
                )}
                {(report.messageContent || report.evidenceText) && (
                  <blockquote className="rounded-lg border border-slate-900/10 bg-white px-3 py-2 text-xs whitespace-pre-wrap text-slate-800 dark:border-white/10 dark:bg-[#0D0D0F] dark:text-[#EAE5E0]">
                    {report.messageContent ?? report.evidenceText}
                  </blockquote>
                )}
              </div>
            </section>

            {/* ONLY Editable Input: Violation Reason */}
            <fieldset className="space-y-2.5">
              <legend className="text-xs font-bold text-slate-950 dark:text-white">
                Choose Violation Reason <span className="text-[#E25303]">*</span>
              </legend>

              {reasonsLoading ? (
                <p className="rounded-lg border border-slate-900/10 bg-slate-50 p-3 text-xs text-slate-500 dark:border-white/10 dark:bg-[#141416] dark:text-[#A5A09B]">
                  Loading Discord punishment reasons...
                </p>
              ) : activeReasons.length === 0 ? (
                <p className="rounded-lg border border-red-500/30 bg-red-50 p-3 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
                  No active Discord punishment reasons are configured yet. Ask an administrator to add them in Punishments.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {activeReasons.map((reason) => {
                    const active = selectedReasonId === reason.id;
                    return (
                      <button
                        key={reason.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onSelectReason(reason.id)}
                        className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition-colors ${
                          active
                            ? 'border-[#E25303] bg-[#E25303] text-white dark:border-white dark:bg-white dark:text-black'
                            : 'border-slate-900/12 bg-white text-slate-800 hover:border-[#E25303]/60 hover:bg-slate-50 dark:border-white/15 dark:bg-[#141416] dark:text-[#EAE5E0] dark:hover:bg-[#1F1F25]'
                        }`}
                      >
                        <span className="truncate">{reason.label}</span>
                        {active && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              )}

              {escalationPreview ? (
                <div className="rounded-xl border border-amber-500/35 bg-amber-50/90 px-3.5 py-2.5 text-[11.5px] text-amber-950 dark:border-amber-400/30 dark:bg-amber-950/35 dark:text-amber-100">
                  <p className="font-bold">
                    Automatic action:{' '}
                    <span className="text-[#C74602] dark:text-[#F09A5A]">
                      {PUNISHMENT_TYPE_LABELS[escalationPreview.recommendedPunishmentType]}
                      {escalationPreview.recommendedDurationMinutes
                        ? ` · ${formatDurationLabel(escalationPreview.recommendedDurationMinutes)}`
                        : escalationPreview.recommendedPunishmentType === 'perm_ban' ||
                            escalationPreview.recommendedPunishmentType === 'block'
                          ? ' · Permanent'
                          : ' · Immediate'}
                    </span>
                  </p>
                  <p className="mt-0.5 text-[11px] opacity-85">
                    {escalationPreview.priorOffensesCount} prior offense(s) for{' '}
                    {escalationPreview.reasonLabel} → Offense #{escalationPreview.nextOffenseNumber}
                    {escalationPreview.overflowApplied && escalationPreview.maxOffenseMode
                      ? ` (${MAX_OFFENSE_MODE_LABELS[escalationPreview.maxOffenseMode]})`
                      : ''}
                    . Action and duration follow admin escalation rules automatically.
                  </p>
                </div>
              ) : (
                <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                  Pick a reason above to preview the automatic action and duration from this player&apos;s offense history.
                </p>
              )}
            </fieldset>
          </div>

          {/* Footer */}
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-900/10 bg-slate-50/90 px-6 py-3.5 dark:border-white/10 dark:bg-[#141416]">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="rounded-xl border border-slate-900/15 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#202024] dark:text-[#D2CCC6] dark:hover:bg-[#2A2A31]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || !selectedReasonId}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C74602] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white dark:text-black"
            >
              <Gavel className="h-3.5 w-3.5" />
              <span>{busy ? 'Issuing Punishment...' : 'Confirm & Issue Punishment'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Full Screenshot Lightbox */}
      {expandedImage && report.evidenceImageUrl && (
        <div
          className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-xs"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setExpandedImage(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Full screenshot for report ${report.reportId}`}
            className="relative max-h-[90vh] max-w-4xl overflow-hidden rounded-2xl border border-white/15 bg-[#141416] p-3 shadow-2xl"
          >
            <button
              type="button"
              aria-label="Close full screenshot"
              onClick={() => setExpandedImage(false)}
              className="absolute top-4 right-4 rounded-lg bg-slate-950/80 p-1.5 text-white hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
            <img
              src={report.evidenceImageUrl}
              alt={`Full screenshot evidence for report ${report.reportId}`}
              className="max-h-[82vh] rounded-lg object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
}
