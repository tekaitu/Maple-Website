import {ArrowLeft, ArrowRight, FilePlus2, Inbox, Lock, Search} from 'lucide-react';
import {useEffect, useState} from 'react';
import {mapleApiRequest, usePlatform} from '../../context/PlatformContext';
import {getSupportAccountSignInUrl} from '../../lib/surface';
import type {SupportTicketSummaryDto} from '../../types/support';
import {formatShortDateTime, PriorityBadge, WorkflowStatusBadge} from './SupportBadges';

export function CustomerRequestsList() {
  const {account, isLoadingAuth, navigateSupport} = usePlatform();
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [tickets, setTickets] = useState<SupportTicketSummaryDto[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!account) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams();
    if (statusFilter !== 'all') params.set('status', statusFilter);
    if (search.trim()) params.set('search', search.trim());
    const qs = params.toString();

    void mapleApiRequest<{tickets?: SupportTicketSummaryDto[]}>(
      `/api/v1/support/requests${qs ? `?${qs}` : ''}`,
    )
      .then((res) => {
        if (cancelled) return;
        setTickets(res.ok ? res.data.tickets ?? [] : []);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [account, statusFilter, search]);

  if (isLoadingAuth) {
    return (
      <div className="rounded-2xl border border-slate-900/10 bg-white/95 p-10 text-center text-sm text-slate-500 dark:border-[#302A27] dark:bg-[#19191D] dark:text-[#A5A09B]">
        Loading your support requests…
      </div>
    );
  }

  if (!account) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-slate-900/10 bg-white/95 p-8 text-center dark:border-[#302A27] dark:bg-[#19191D]">
        <Lock className="mx-auto h-8 w-8 text-[#E25303] dark:text-[#F09A5A]" aria-hidden="true" />
        <h1 className="mt-3 font-display text-xl font-bold text-slate-950 dark:text-[#F5F3F1]">
          Sign in to view your support requests
        </h1>
        <p className="mt-2 text-xs text-slate-600 dark:text-[#A5A09B]">
          Only the signed-in Maple Account owner can access ticket history and replies.
        </p>
        <button
          type="button"
          onClick={() => window.location.assign(getSupportAccountSignInUrl('/requests'))}
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#E25303] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
        >
          <span>Sign In</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <button
            type="button"
            onClick={() => navigateSupport()}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#E25303] dark:text-[#A5A09B] dark:hover:text-[#F09A5A]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Help Center</span>
          </button>
          <h1 className="mt-2 font-display text-2xl font-extrabold text-slate-950 dark:text-[#F5F3F1]">
            My Support Requests
          </h1>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-[#A5A09B]">
            Track conversations, download replies, reopen solved issues, or submit feedback.
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigateSupport('requests/new')}
          className="inline-flex items-center gap-2 rounded-xl bg-[#E25303] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#C74602] dark:bg-[#C65A24] dark:hover:bg-[#8F3518]"
        >
          <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>New Request</span>
        </button>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-900/10 bg-white/95 p-4 dark:border-[#302A27] dark:bg-[#19191D]">
        <div className="flex flex-wrap items-center gap-1.5">
          {['all', 'new', 'open', 'pending', 'on_hold', 'solved', 'closed'].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-lg border px-2.5 py-1 text-xs font-semibold capitalize transition-colors ${
                statusFilter === st
                  ? 'border-[#E25303] bg-[#E25303] text-white dark:border-[#C65A24] dark:bg-[#C65A24]'
                  : 'border-slate-900/10 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-[#302A27] dark:bg-[#141416] dark:text-[#D2CCC6] dark:hover:bg-[#202024]'
              }`}
            >
              {st.replace('_', ' ')}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ticket ID or subject…"
            className="w-full rounded-xl border border-slate-900/12 bg-slate-50 py-1.5 pr-3 pl-8 text-xs text-slate-950 focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-[#302A27] dark:bg-[#141416] dark:text-[#F5F3F1] dark:focus:border-[#E47735]"
          />
        </div>
      </div>

      {/* Requests Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-900/10 bg-white/95 dark:border-[#302A27] dark:bg-[#19191D]">
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-[#A5A09B]">
            Loading your requests…
          </div>
        ) : tickets.length === 0 ? (
          <div className="p-10 text-center">
            <Inbox className="mx-auto h-7 w-7 text-slate-400 dark:text-[#A5A09B]" aria-hidden="true" />
            <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-[#F5F3F1]">
              No matching support tickets found.
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-[#A5A09B]">
              Create a new support request whenever you need help from our team.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-900/8 text-left text-xs dark:divide-[#302A27]">
              <thead className="bg-slate-50/90 text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:bg-[#141416] dark:text-[#A5A09B]">
                <tr>
                  <th className="px-4 py-3">ID</th>
                  <th className="px-4 py-3">Subject</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Priority</th>
                  <th className="px-4 py-3">Last Updated</th>
                  <th className="px-4 py-3 text-right">Open</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/6 dark:divide-[#302A27]">
                {tickets.map((t) => (
                  <tr
                    key={t.id}
                    onClick={() =>
                      navigateSupport(`requests/${encodeURIComponent(t.ticketCode.replace(/^#/, ''))}`)
                    }
                    className="cursor-pointer transition-colors hover:bg-slate-50/90 dark:hover:bg-[#202024]"
                  >
                    <td className="px-4 py-3 font-mono font-bold whitespace-nowrap text-[#E25303] dark:text-[#F09A5A]">
                      {t.ticketCode}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-950 dark:text-[#F5F3F1]">
                        {t.subject}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-[#D2CCC6]">
                      <span>{t.categoryName}</span>
                      {t.subcategoryName && (
                        <span className="block text-[11px] text-slate-500 dark:text-[#A5A09B]">
                          {t.subcategoryName}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <WorkflowStatusBadge status={t.workflowStatus} />
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <PriorityBadge priority={t.priority} />
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-slate-500 tabular-nums dark:text-[#A5A09B]">
                      {formatShortDateTime(t.updatedAtIso)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <ArrowRight className="ml-auto h-3.5 w-3.5 text-slate-400" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
