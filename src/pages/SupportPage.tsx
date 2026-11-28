import {FormEvent, useEffect, useState} from 'react';
import {CheckCircle2, Clock, Inbox, Lock, Mail, Send, UserPlus} from 'lucide-react';
import {mapleApiRequest, usePlatform} from '../context/PlatformContext';
import type {SupportTicketRecord} from '../types/platform';

const SUPPORT_CATEGORIES = [
  'Account & Login',
  'Discord Linking',
  "Payments & Maple Leaf's",
  'Beta Tester Application',
  'Launcher & Client Bug',
  'Other',
];

const STATUS_LABEL: Record<SupportTicketRecord['status'], string> = {
  open: 'Open',
  in_progress: 'In Progress',
  resolved: 'Resolved',
  closed: 'Closed',
};

export function SupportPage() {
  const {account, isLoadingAuth, navigate, submitSupportTicket} = usePlatform();

  const [senderName, setSenderName] = useState(account?.handle ?? '');
  const [senderEmail, setSenderEmail] = useState(account?.email ?? '');
  const [category, setCategory] = useState(SUPPORT_CATEGORIES[0]);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ok: boolean; text: string} | null>(null);

  const [myTickets, setMyTickets] = useState<SupportTicketRecord[]>([]);
  const [loadingMine, setLoadingMine] = useState(false);

  useEffect(() => {
    if (!isLoadingAuth && !account) {
      navigate('account', 'overview', '', '?returnTo=/support');
    }
  }, [isLoadingAuth, account, navigate]);

  useEffect(() => {
    if (account) {
      if (!senderName) setSenderName(account.handle);
      if (!senderEmail && account.email) setSenderEmail(account.email);
    }
  }, [account, senderName, senderEmail]);

  const loadMyTickets = async () => {
    if (!account) {
      setMyTickets([]);
      return;
    }
    setLoadingMine(true);
    try {
      const res = await mapleApiRequest<{tickets: SupportTicketRecord[]}>(
        '/api/v1/support/tickets/mine',
      );
      if (res.ok && Array.isArray(res.data.tickets)) {
        setMyTickets(res.data.tickets);
      }
    } finally {
      setLoadingMine(false);
    }
  };

  useEffect(() => {
    void loadMyTickets();
  }, [account?.id]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!account) {
      navigate('account', 'overview', '', '?returnTo=/support');
      return;
    }
    setFeedback(null);
    setSubmitting(true);
    try {
      const res = await submitSupportTicket({
        senderName,
        senderEmail,
        category,
        subject,
        message,
      });
      if (!res.ok) {
        setFeedback({ok: false, text: res.error ?? 'Could not submit your support request.'});
        return;
      }
      setFeedback({
        ok: true,
        text: res.message ?? 'Support ticket received. Check your email for confirmation.',
      });
      setSubject('');
      setMessage('');
      await loadMyTickets();
    } finally {
      setSubmitting(false);
    }
  };

  if (isLoadingAuth) {
    return (
      <section className="py-16">
        <div className="mx-auto max-w-4xl px-4 text-center text-sm text-slate-600 dark:text-[#E8C5B3]">
          Checking your Maple Account session...
        </div>
      </section>
    );
  }

  if (!account) {
    return (
      <section className="py-16">
        <div className="mx-auto max-w-md px-4">
          <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-6 text-center shadow-sm dark:border-white/15 dark:bg-[#2E1001]/90">
            <Lock className="mx-auto h-7 w-7 text-[#E25303] dark:text-[#FFB58A]" aria-hidden="true" />
            <h1 className="mt-3 font-display text-xl font-extrabold text-slate-950 dark:text-white">
              Sign in required for Support
            </h1>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-[#E8C5B3]">
              A registered Maple Account is required before opening a support ticket. Sign in or
              create an account to continue directly to ticket creation.
            </p>
            <div className="mt-5 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
              <button
                type="button"
                onClick={() => navigate('account', 'overview', '', '?returnTo=/support')}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]"
              >
                <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sign In to Continue</span>
              </button>
              <button
                type="button"
                onClick={() => navigate('account', 'overview', '', '?returnTo=/support&mode=register')}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-900/12 bg-slate-100 px-4 py-2.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-200 dark:border-white/15 dark:bg-[#381402] dark:text-[#F4D9CA]"
              >
                <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Create Account</span>
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="py-12 sm:py-16">
      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
        <div className="border-b border-slate-900/10 pb-6 dark:border-white/10">
          <p className="inline-flex items-center gap-1.5 text-xs font-bold tracking-wider text-[#E25303] uppercase dark:text-[#FFB58A]">
            <Mail className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Maple Email Support</span>
          </p>
          <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl dark:text-white">
            Contact Maple Support.
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-[#E8C5B3]">
            Submit a support ticket directly by email. Requests are logged to the Maple Support queue
            and delivered to <span className="font-mono font-semibold">support@mapleclient.net</span>{' '}
            with direct reply-to your address.
          </p>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="space-y-4 rounded-2xl border border-slate-900/10 bg-white/95 p-6 shadow-xs lg:col-span-7 dark:border-white/[0.12] dark:bg-[#2E1001]/90"
          >
            {feedback && (
              <div
                role="status"
                className={`rounded-xl border p-3.5 text-xs font-medium ${
                  feedback.ok
                    ? 'border-emerald-500/30 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/40 dark:text-emerald-200'
                    : 'border-red-500/30 bg-red-50 text-red-700 dark:border-red-500/35 dark:bg-red-950/45 dark:text-red-300'
                }`}
              >
                {feedback.text}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="support-name"
                  className="block text-xs font-semibold text-slate-700 dark:text-[#F4D9CA]"
                >
                  Name or Maple Handle
                </label>
                <input
                  id="support-name"
                  type="text"
                  required
                  value={senderName}
                  onChange={(e) => setSenderName(e.target.value)}
                  placeholder="Your name or @handle"
                  className="mt-1.5 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-sm text-slate-950 focus:border-[#E25303] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#160701] dark:text-white"
                />
              </div>

              <div>
                <label
                  htmlFor="support-email"
                  className="block text-xs font-semibold text-slate-700 dark:text-[#F4D9CA]"
                >
                  Reply Email Address
                </label>
                <input
                  id="support-email"
                  type="email"
                  required
                  value={senderEmail}
                  onChange={(e) => setSenderEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="mt-1.5 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-sm text-slate-950 focus:border-[#E25303] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#160701] dark:text-white"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="support-category"
                className="block text-xs font-semibold text-slate-700 dark:text-[#F4D9CA]"
              >
                Category
              </label>
              <select
                id="support-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-sm text-slate-950 focus:border-[#E25303] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#160701] dark:text-white"
              >
                {SUPPORT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="support-subject"
                className="block text-xs font-semibold text-slate-700 dark:text-[#F4D9CA]"
              >
                Subject
              </label>
              <input
                id="support-subject"
                type="text"
                required
                minLength={4}
                maxLength={140}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Brief summary of your question or issue"
                className="mt-1.5 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-sm text-slate-950 focus:border-[#E25303] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#160701] dark:text-white"
              />
            </div>

            <div>
              <label
                htmlFor="support-message"
                className="block text-xs font-semibold text-slate-700 dark:text-[#F4D9CA]"
              >
                Details
              </label>
              <textarea
                id="support-message"
                required
                minLength={10}
                maxLength={4000}
                rows={5}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Include any payment transaction IDs, Discord username, or launcher logs..."
                className="mt-1.5 w-full rounded-xl border border-slate-900/12 bg-slate-50 px-3 py-2 text-sm text-slate-950 focus:border-[#E25303] focus:bg-white focus:outline-none dark:border-white/15 dark:bg-[#160701] dark:text-white"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-900/10 pt-4 dark:border-white/10">
              <span className="text-xs text-slate-500 dark:text-[#C99B83]">
                Confirmation email sent immediately after submission
              </span>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 rounded-xl bg-[#E25303] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#C74602] disabled:opacity-60 dark:bg-white dark:text-black dark:hover:bg-[#FFE6D8]"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{submitting ? 'Sending Ticket...' : 'Send Support Request'}</span>
              </button>
            </div>
          </form>

          <div className="space-y-4 lg:col-span-5">
            <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-5 dark:border-white/[0.12] dark:bg-[#2E1001]/90">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 font-display text-base font-bold text-slate-950 dark:text-white">
                  <Inbox className="h-4 w-4 text-[#E25303] dark:text-[#FFB58A]" aria-hidden="true" />
                  <span>Your Support Tickets</span>
                </h2>
                {account && (
                  <span className="font-mono text-[11px] text-slate-500 dark:text-[#C99B83]">
                    @{account.handle}
                  </span>
                )}
              </div>

              {!account ? (
                <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-[#E8C5B3]">
                  Sign in to track ticket replies here, or check your email inbox for direct
                  responses from Maple Support.
                </p>
              ) : loadingMine ? (
                <p className="mt-3 text-xs text-slate-500 dark:text-[#C99B83]">
                  Loading your tickets...
                </p>
              ) : myTickets.length === 0 ? (
                <p className="mt-3 text-xs text-slate-500 dark:text-[#C99B83]">
                  No support tickets submitted from @{account.handle} yet.
                </p>
              ) : (
                <div className="mt-3 divide-y divide-slate-900/10 dark:divide-white/10">
                  {myTickets.map((ticket) => (
                    <div key={ticket.id} className="py-3 first:pt-1 last:pb-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold text-[#E25303] dark:text-[#FFB58A]">
                          {ticket.id}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-[#E8C5B3]">
                          {ticket.status === 'resolved' || ticket.status === 'closed' ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <Clock className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                          )}
                          <span>{STATUS_LABEL[ticket.status]}</span>
                        </span>
                      </div>
                      <p className="mt-1 text-xs font-bold text-slate-950 dark:text-white">
                        {ticket.subject}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-[#C99B83]">
                        {ticket.category} ·{' '}
                        {new Date(ticket.createdAtIso).toLocaleDateString()}
                      </p>
                      {ticket.staffReplyNote && (
                        <div className="mt-2 rounded-lg border border-emerald-500/20 bg-emerald-50/70 p-2.5 text-xs text-slate-800 dark:border-emerald-500/20 dark:bg-emerald-950/25 dark:text-[#F4D9CA]">
                          <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                            Latest Staff Reply
                          </p>
                          <p className="mt-0.5 whitespace-pre-wrap">{ticket.staffReplyNote}</p>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
