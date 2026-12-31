import {
  AlertCircle,
  CheckCircle2,
  Download,
  Lock,
  Paperclip,
  RotateCcw,
  Send,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import {FormEvent, useCallback, useEffect, useRef, useState} from 'react';
import {mapleApiRequest, usePlatform} from '../../context/PlatformContext';
import {getSupportAccountSignInUrl} from '../../lib/surface';
import type {SupportAttachmentDto, SupportTicketDetailDto} from '../../types/support';
import {LinkedPunishmentAppealCard} from './LinkedPunishmentAppealCard';
import {SafeArticleContent} from './SafeArticleContent';
import {
  AgentIconAvatar,
  formatBytes,
  formatShortDateTime,
  MAPLE_SUPPORT_LOGO_URL,
  PriorityBadge,
  uploadSupportAttachment,
  WorkflowStatusBadge,
} from './SupportBadges';
import {SupportBreadcrumbs} from './SupportBreadcrumbs';

export function CustomerTicketDetail({ticketId}: {ticketId: string}) {
  const {account, isLoadingAuth, navigateSupport} = usePlatform();
  const [ticket, setTicket] = useState<SupportTicketDetailDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestSeqRef = useRef(0);

  const [replyBody, setReplyBody] = useState('');
  const [replyAttachments, setReplyAttachments] = useState<SupportAttachmentDto[]>([]);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [reopening, setReopening] = useState(false);

  // CSAT State
  const [csatRating, setCsatRating] = useState<number>(5);
  const [csatIssueResolved, setCsatIssueResolved] = useState<'yes' | 'partial' | 'no'>('yes');
  const [csatAgentRating, setCsatAgentRating] = useState<number>(5);
  const [csatFeedback, setCsatFeedback] = useState('');
  const [csatSuggestions, setCsatSuggestions] = useState('');
  const [submittingCsat, setSubmittingCsat] = useState(false);
  const [csatNotice, setCsatNotice] = useState<string | null>(null);

  const loadTicket = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    setLoading(true);
    setError(null);
    const res = await mapleApiRequest<{ticket?: SupportTicketDetailDto}>(
      `/api/v1/support/requests/${encodeURIComponent(ticketId.replace(/^#/, ''))}`,
    );
    if (seq !== requestSeqRef.current) return;
    if (!res.ok || !res.data.ticket) {
      setError(res.data.error ?? 'Support ticket not found.');
      setTicket(null);
    } else {
      setTicket(res.data.ticket);
    }
    setLoading(false);
  }, [ticketId]);

  useEffect(() => {
    requestSeqRef.current += 1;
    setTicket(null);
    setError(null);
    setReplyBody('');
    setReplyAttachments([]);
    setCsatNotice(null);
    setCsatFeedback('');
    setCsatSuggestions('');
    if (account) {
      void loadTicket();
    } else {
      setLoading(false);
    }
  }, [account?.id, ticketId, loadTicket]);

  if (isLoadingAuth || loading) {
    return (
      <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-10 text-center text-sm text-slate-500 dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#A5A09B]">
        Loading support conversation…
      </div>
    );
  }

  if (!account) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-slate-900/10 bg-white/95 p-8 text-center dark:border-[#302A27] dark:bg-[#19191D]">
        <Lock className="mx-auto h-8 w-8 text-[#E25303] dark:text-[#F09A5A]" />
        <h1 className="mt-3 font-display text-xl font-bold text-slate-950 dark:text-[#F5F3F1]">
          Sign in to view ticket {ticketId}
        </h1>
        <button
          type="button"
          onClick={() =>
            window.location.assign(
              getSupportAccountSignInUrl(`/requests/${encodeURIComponent(ticketId)}`),
            )
          }
          className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white dark:bg-[#C65A24]"
        >
          <span>Sign In</span>
        </button>
      </div>
    );
  }

  if (error || !ticket) {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <SupportBreadcrumbs
          items={[
            {label: 'Support Home', onClick: () => navigateSupport('', '')},
            {label: 'My Requests', onClick: () => navigateSupport('requests')},
            {label: ticketId},
          ]}
        />
        <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-8 text-center dark:border-[#302A27] dark:bg-[#19191D]">
          <AlertCircle className="mx-auto h-8 w-8 text-red-500" />
          <p className="mt-2 text-sm font-semibold text-slate-950 dark:text-[#F5F3F1]">
            {error ?? 'Support ticket not found.'}
          </p>
          <button
            type="button"
            onClick={() => navigateSupport('requests')}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white dark:bg-[#C65A24]"
          >
            <span>Browse My Requests</span>
          </button>
        </div>
      </div>
    );
  }

  const handleUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    setUploading(true);
    for (const f of Array.from(files).slice(0, 5 - replyAttachments.length)) {
      const uploaded = await uploadSupportAttachment(f);
      if (!uploaded.ok) {
        setError(uploaded.error);
        break;
      }
      setReplyAttachments((prev) => [...prev, uploaded.attachment]);
    }
    setUploading(false);
  };

  const handleSendReply = async (e: FormEvent) => {
    e.preventDefault();
    if (!replyBody.trim()) return;
    setSending(true);
    setError(null);
    const res = await mapleApiRequest<{ticket?: SupportTicketDetailDto}>(
      `/api/v1/support/requests/${encodeURIComponent(ticket.ticketCode.replace(/^#/, ''))}/reply`,
      {
        method: 'POST',
        body: JSON.stringify({
          body: replyBody.trim(),
          attachmentIds: replyAttachments.map((a) => a.id),
        }),
      },
    );
    setSending(false);
    if (!res.ok || !res.data.ticket) {
      setError(res.data.error ?? 'Unable to send reply.');
      return;
    }
    setReplyBody('');
    setReplyAttachments([]);
    setTicket(res.data.ticket);
  };

  const handleReopen = async () => {
    setReopening(true);
    const res = await mapleApiRequest<{ticket?: SupportTicketDetailDto}>(
      `/api/v1/support/requests/${encodeURIComponent(ticket.ticketCode.replace(/^#/, ''))}/reopen`,
      {method: 'POST'},
    );
    setReopening(false);
    if (!res.ok || !res.data.ticket) {
      setError(res.data.error ?? 'Unable to reopen ticket.');
      return;
    }
    setTicket(res.data.ticket);
  };

  const handleCsatSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmittingCsat(true);
    setCsatNotice(null);
    const res = await mapleApiRequest<{ok: boolean; message?: string}>(
      `/api/v1/support/requests/${encodeURIComponent(ticket.ticketCode.replace(/^#/, ''))}/csat`,
      {
        method: 'POST',
        body: JSON.stringify({
          rating: csatRating,
          issueResolved: csatIssueResolved,
          agentRating: csatAgentRating,
          feedbackText: csatFeedback,
          suggestionsText: csatSuggestions,
        }),
      },
    );
    setSubmittingCsat(false);
    if (!res.ok) {
      setError(res.data.error ?? 'Unable to save feedback.');
      return;
    }
    setCsatNotice(res.data.message ?? 'Thank you for rating Maple Support.');
    await loadTicket();
  };

  const dynamicEntries = Object.entries(ticket.dynamicFields ?? {}).filter(
    ([, val]) => val !== '' && val !== null && val !== undefined,
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SupportBreadcrumbs
          items={[
            {label: 'Support Home', onClick: () => navigateSupport('', '')},
            {label: 'My Requests', onClick: () => navigateSupport('requests')},
            {label: ticket.ticketCode},
          ]}
        />

        {ticket.canReopen && (
          <button
            type="button"
            disabled={reopening}
            onClick={() => void handleReopen()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E25303]/40 bg-[#FFF3EC] px-3.5 py-2 text-xs font-semibold text-[#B44100] hover:bg-[#FFE5D6] dark:border-[#E47735]/45 dark:bg-[#19191D] dark:text-[#F09A5A] dark:hover:bg-[#202024]"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{reopening ? 'Reopening…' : 'Reopen Ticket'}</span>
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/35 bg-red-50 px-4 py-3 text-xs font-medium text-red-700 dark:bg-red-950/45 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Conversation Column */}
        <div className="space-y-5 lg:col-span-8">
          <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-6 dark:border-[#302A27] dark:bg-[#19191D]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="font-mono text-xs font-bold text-[#E25303] dark:text-[#F09A5A]">
                {ticket.ticketCode}
              </span>
              <div className="flex items-center gap-2">
                <WorkflowStatusBadge status={ticket.workflowStatus} />
                <PriorityBadge priority={ticket.priority} />
              </div>
            </div>
            <h1 className="mt-2 font-display text-xl font-extrabold text-slate-950 sm:text-2xl dark:text-[#F5F3F1]">
              {ticket.subject}
            </h1>
            <p className="mt-1 text-xs text-slate-500 dark:text-[#A5A09B]">
              {ticket.categoryName}
              {ticket.subcategoryName ? ` · ${ticket.subcategoryName}` : ''} · Opened{' '}
              {formatShortDateTime(ticket.createdAtIso)}
            </p>
          </div>

          {ticket.appealPunishment && (
            <LinkedPunishmentAppealCard
              punishment={ticket.appealPunishment}
              heading="Appealed Punishment Record"
            />
          )}

          {/* Public Message Thread */}
          <div className="space-y-4">
            {ticket.messages.map((msg) => {
              const isAgent = msg.authorRole === 'agent';
              const isSystem = msg.authorRole === 'system';
              return (
                <article
                  key={msg.id}
                  className={`rounded-2xl border p-5 ${
                    isSystem
                      ? 'border-slate-900/10 bg-slate-50/90 dark:border-[#302A27] dark:bg-[#141416]'
                      : isAgent
                        ? 'border-[#E25303]/25 bg-white dark:border-[#C65A24]/35 dark:bg-[#19191D]'
                        : 'border-slate-900/10 bg-white/95 dark:border-[#302A27] dark:bg-[#19191D]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {(isAgent || isSystem) && (
                        <AgentIconAvatar
                          iconUrl={
                            isAgent
                              ? (msg.authorIconUrl ?? MAPLE_SUPPORT_LOGO_URL)
                              : MAPLE_SUPPORT_LOGO_URL
                          }
                          name={msg.authorFirstName || msg.authorName}
                          size="sm"
                        />
                      )}
                      <span className="text-xs font-bold text-slate-950 dark:text-[#F5F3F1]">
                        {isAgent
                          ? (msg.authorFirstName || msg.authorName).replace(/^@+/, '')
                          : msg.authorName.replace(/^@+/, '')}
                      </span>
                      {isAgent && msg.authorTeamName && (
                        <span className="text-[11px] font-medium text-slate-500 dark:text-[#A5A09B]">
                          ({msg.authorTeamName})
                        </span>
                      )}
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                          isAgent
                            ? 'bg-[#FFF0E6] text-[#B44100] dark:bg-[#C65A24]/20 dark:text-[#F09A5A]'
                            : isSystem
                              ? 'bg-slate-200 text-slate-700 dark:bg-[#202024] dark:text-[#A5A09B]'
                              : 'bg-slate-100 text-slate-600 dark:bg-[#202024] dark:text-[#D2CCC6]'
                        }`}
                      >
                        {isAgent ? 'Maple Support' : isSystem ? 'Automated Update' : 'You'}
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-500 tabular-nums dark:text-[#A5A09B]">
                      {formatShortDateTime(msg.createdAtIso)}
                    </span>
                  </div>

                  <div className="mt-3">
                    <SafeArticleContent content={msg.body} />
                  </div>

                  {msg.attachments.length > 0 && (
                    <div className="mt-4 grid gap-2 sm:grid-cols-2">
                      {msg.attachments.map((att) => (
                        <a
                          key={att.id}
                          href={att.downloadUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center justify-between gap-2 rounded-xl border border-slate-900/10 bg-slate-50 p-2.5 text-xs hover:border-[#E25303]/40 dark:border-[#302A27] dark:bg-[#141416]"
                        >
                          <div className="min-w-0">
                            {att.isImage && (
                              <img
                                src={att.downloadUrl}
                                alt={att.originalName}
                                className="mb-2 max-h-36 rounded-lg object-cover"
                              />
                            )}
                            <p className="truncate font-semibold text-slate-900 dark:text-[#F5F3F1]">
                              {att.originalName}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-[#A5A09B]">
                              {formatBytes(att.sizeBytes)}
                            </p>
                          </div>
                          <Download className="h-4 w-4 shrink-0 text-slate-400" />
                        </a>
                      ))}
                    </div>
                  )}
                </article>
              );
            })}
          </div>

          {/* Reply Form or Closed Notice */}
          {ticket.workflowStatus === 'closed' ? (
            <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-6 text-center dark:border-[#302A27] dark:bg-[#19191D]">
              <p className="text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                This ticket is closed.
              </p>
              <p className="mt-1 text-xs text-slate-600 dark:text-[#A5A09B]">
                Need additional help on this issue? Open a new follow-up ticket and reference{' '}
                <span className="font-mono font-semibold">{ticket.ticketCode}</span>.
              </p>
              <button
                type="button"
                onClick={() => navigateSupport('requests/new')}
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white dark:bg-[#C65A24]"
              >
                <span>Open Follow-up Request</span>
              </button>
            </div>
          ) : (
            <form
              onSubmit={handleSendReply}
              className="space-y-4 rounded-2xl border border-slate-900/10 bg-white/95 p-5 dark:border-[#302A27] dark:bg-[#19191D]"
            >
              <label className="block text-xs font-bold text-slate-900 dark:text-[#F5F3F1]">
                Add a Reply
                {ticket.workflowStatus === 'solved' && (
                  <span className="ml-2 font-normal text-[#E25303] dark:text-[#F09A5A]">
                    (Sending a reply will reopen this ticket)
                  </span>
                )}
              </label>
              <textarea
                rows={4}
                required
                minLength={2}
                value={replyBody}
                onChange={(e) => setReplyBody(e.target.value)}
                placeholder="Write your reply to Maple Support…"
                className="w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2.5 text-sm text-slate-950 focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1] dark:focus:border-[#E47735]"
              />

              {replyAttachments.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {replyAttachments.map((att) => (
                    <span
                      key={att.id}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-900/10 bg-slate-50 px-2.5 py-1 text-xs dark:border-[#302A27] dark:bg-[#141416]"
                    >
                      <Paperclip className="h-3 w-3 text-[#E25303] dark:text-[#F09A5A]" />
                      <span className="max-w-[160px] truncate">{att.originalName}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setReplyAttachments((prev) => prev.filter((item) => item.id !== att.id))
                        }
                        className="text-slate-400 hover:text-red-500"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#D2CCC6] dark:hover:bg-[#202024]">
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{uploading ? 'Uploading…' : 'Attach Files'}</span>
                  <input
                    type="file"
                    multiple
                    disabled={uploading}
                    onChange={(e) => {
                      void handleUpload(e.target.files);
                      e.currentTarget.value = '';
                    }}
                    className="hidden"
                  />
                </label>

                <button
                  type="submit"
                  disabled={sending || uploading || !replyBody.trim()}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C74602] disabled:opacity-60 dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{sending ? 'Sending…' : 'Send Reply'}</span>
                </button>
              </div>
            </form>
          )}

          {/* Customer Satisfaction Survey (CSAT) */}
          {(ticket.workflowStatus === 'solved' || ticket.workflowStatus === 'closed') && (
            <section
              id="csat"
              className="rounded-2xl border border-[#E25303]/20 bg-white/95 p-6 dark:border-[#302A27] dark:bg-[#19191D]"
            >
              {ticket.csat ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    <span>Satisfaction Feedback Submitted</span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-[#A5A09B]">
                    Overall Rating: <strong className="text-slate-950 dark:text-[#F5F3F1]">{ticket.csat.rating}/5</strong> ·
                    Agent Helpfulness: <strong className="text-slate-950 dark:text-[#F5F3F1]">{ticket.csat.agentRating}/5</strong> ·
                    Issue Resolved: <strong className="capitalize text-slate-950 dark:text-[#F5F3F1]">{ticket.csat.issueResolved}</strong>
                  </p>
                  {ticket.csat.feedbackText && (
                    <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-700 dark:bg-[#141416] dark:text-[#D2CCC6]">
                      &ldquo;{ticket.csat.feedbackText}&rdquo;
                    </p>
                  )}
                </div>
              ) : (
                <form onSubmit={handleCsatSubmit} className="space-y-4">
                  <div>
                    <h2 className="font-display text-lg font-bold text-slate-950 dark:text-[#F5F3F1]">
                      How was your Maple Support experience?
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-600 dark:text-[#A5A09B]">
                      Your rating helps our team improve response quality and automation.
                    </p>
                  </div>

                  {csatNotice && (
                    <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      {csatNotice}
                    </p>
                  )}

                  <div className="grid gap-4 sm:grid-cols-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                        Overall Experience
                      </label>
                      <div className="mt-1.5 flex items-center gap-1">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => setCsatRating(n)}
                            aria-label={`Rate ${n} stars`}
                            className="p-1"
                          >
                            <Star
                              className={`h-5 w-5 ${
                                n <= csatRating
                                  ? 'fill-[#E25303] text-[#E25303] dark:fill-[#E47735] dark:text-[#E47735]'
                                  : 'text-slate-300 dark:text-[#302A27]'
                              }`}
                            />
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                        Agent Helpfulness
                      </label>
                      <div className="mt-1.5 flex items-center gap-1">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => setCsatAgentRating(n)}
                            aria-label={`Rate agent ${n} stars`}
                            className="p-1"
                          >
                            <Star
                              className={`h-5 w-5 ${
                                n <= csatAgentRating
                                  ? 'fill-[#E25303] text-[#E25303] dark:fill-[#E47735] dark:text-[#E47735]'
                                  : 'text-slate-300 dark:text-[#302A27]'
                              }`}
                            />
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-[#D2CCC6]">
                        Was your issue resolved?
                      </label>
                      <div className="mt-1.5 flex gap-1.5">
                        {(['yes', 'partial', 'no'] as const).map((opt) => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setCsatIssueResolved(opt)}
                            className={`rounded-lg border px-2.5 py-1 text-xs font-semibold capitalize ${
                              csatIssueResolved === opt
                                ? 'border-[#E25303] bg-[#E25303] text-white dark:border-[#C65A24] dark:bg-[#C65A24]'
                                : 'border-slate-900/12 bg-slate-50 text-slate-700 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#D2CCC6]'
                            }`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <textarea
                      rows={2}
                      value={csatFeedback}
                      onChange={(e) => setCsatFeedback(e.target.value)}
                      placeholder="Optional comments about our support…"
                      className="w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                    />
                    <textarea
                      rows={2}
                      value={csatSuggestions}
                      onChange={(e) => setCsatSuggestions(e.target.value)}
                      placeholder="Any suggestions for Maple Support?"
                      className="w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-xs text-slate-950 focus:border-[#E25303] focus:outline-none dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submittingCsat}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
                  >
                    <span>{submittingCsat ? 'Submitting…' : 'Submit Satisfaction Rating'}</span>
                  </button>
                </form>
              )}
            </section>
          )}
        </div>

        {/* Ticket Summary Sidebar */}
        <aside className="space-y-4 lg:col-span-4">
          <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-5 dark:border-[#302A27] dark:bg-[#19191D]">
            <h2 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
              Request Details
            </h2>
            <dl className="mt-3 space-y-2.5 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500 dark:text-[#A5A09B]">Ticket ID</dt>
                <dd className="font-mono font-bold text-[#E25303] dark:text-[#F09A5A]">
                  {ticket.ticketCode}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500 dark:text-[#A5A09B]">Assigned Team</dt>
                <dd className="font-semibold text-slate-900 dark:text-[#F5F3F1]">
                  {ticket.assignedTeamName ?? 'Triage Queue'}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-500 dark:text-[#A5A09B]">Assigned Agent</dt>
                <dd className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-[#F5F3F1]">
                  {ticket.assignedAgentHandle ? (
                    <>
                      <AgentIconAvatar
                        iconUrl={ticket.assignedAgentIconUrl}
                        name={(ticket.assignedAgentDisplayName || ticket.assignedAgentHandle).replace(/^@+/, '')}
                        size="sm"
                      />
                      <span>
                        {(ticket.assignedAgentDisplayName || ticket.assignedAgentHandle).replace(/^@+/, '')}
                      </span>
                    </>
                  ) : (
                    'Pending assignment'
                  )}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500 dark:text-[#A5A09B]">Minecraft IGN</dt>
                <dd className="font-mono text-slate-900 dark:text-[#F5F3F1]">
                  {ticket.customerMinecraftUsername ?? 'Not linked'}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500 dark:text-[#A5A09B]">Last Updated</dt>
                <dd className="tabular-nums text-slate-700 dark:text-[#D2CCC6]">
                  {formatShortDateTime(ticket.updatedAtIso)}
                </dd>
              </div>
            </dl>
          </div>

          {dynamicEntries.length > 0 && (
            <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-5 dark:border-[#302A27] dark:bg-[#19191D]">
              <h2 className="font-display text-sm font-bold text-slate-950 dark:text-[#F5F3F1]">
                Submitted Diagnostics
              </h2>
              <dl className="mt-3 space-y-2.5 text-xs">
                {dynamicEntries.map(([key, val]) => (
                  <div key={key}>
                    <dt className="font-mono text-[11px] text-slate-500 uppercase dark:text-[#A5A09B]">
                      {key.replaceAll('_', ' ')}
                    </dt>
                    <dd className="mt-0.5 break-words text-slate-900 dark:text-[#F5F3F1]">
                      {String(val)}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
