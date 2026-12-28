import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ReceiptText,
  RotateCcw,
  Search,
  ShoppingBag,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {useMemo, useState} from 'react';
import {usePlatform} from '../../context/PlatformContext';
import {getStoreAbsoluteUrl} from '../../lib/surface';
import {
  filterAndSortTransactions,
  getTransactionTypeLabel,
  summarizeTransactions,
  type TransactionStatusFilter,
  type TransactionTypeFilter,
} from '../../lib/transactions';
import type {ShardsTransaction, TransactionStatus} from '../../types/platform';
import {MapleShardIcon} from '../MapleShardIcon';

const TYPE_FILTERS: ReadonlyArray<{id: TransactionTypeFilter; label: string}> = [
  {id: 'all', label: 'All'},
  {id: 'purchases', label: 'Purchases'},
  {id: 'shards', label: 'Shards'},
  {id: 'maple_plus', label: 'Maple+'},
  {id: 'rewards', label: 'Gifts & Rewards'},
];

const STATUS_BADGE: Record<
  TransactionStatus,
  {label: string; className: string; icon: typeof CheckCircle2}
> = {
  completed: {
    label: 'Completed',
    className:
      'border-emerald-500/25 bg-emerald-500/12 text-emerald-700 dark:border-emerald-400/25 dark:bg-emerald-500/15 dark:text-emerald-300',
    icon: CheckCircle2,
  },
  pending: {
    label: 'Pending',
    className:
      'border-amber-500/25 bg-amber-500/12 text-amber-800 dark:border-amber-400/25 dark:bg-amber-500/15 dark:text-amber-300',
    icon: Clock,
  },
  refunded: {
    label: 'Refunded',
    className:
      'border-rose-500/25 bg-rose-500/12 text-rose-700 dark:border-rose-400/25 dark:bg-rose-500/15 dark:text-rose-300',
    icon: RotateCcw,
  },
  disputed: {
    label: 'Disputed',
    className:
      'border-rose-500/25 bg-rose-500/12 text-rose-700 dark:border-rose-400/25 dark:bg-rose-500/15 dark:text-rose-300',
    icon: RotateCcw,
  },
  failed: {
    label: 'Failed',
    className:
      'border-slate-500/25 bg-slate-500/10 text-slate-700 dark:border-white/15 dark:bg-white/[0.06] dark:text-zinc-300',
    icon: XCircle,
  },
};

function formatCashAmount(amountCents: number, currency?: string): string {
  const code = (currency || 'USD').toUpperCase();
  const value = amountCents / 100;
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: code,
    }).format(value);
  } catch {
    return `${code} ${value.toFixed(2)}`;
  }
}

function formatTxDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function formatTxTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function renderAmount(tx: ShardsTransaction) {
  const isReversed = tx.status === 'refunded' || tx.status === 'disputed' || tx.status === 'failed';
  if (tx.amountShards !== 0) {
    const isPositive = tx.amountShards > 0;
    return (
      <div className="flex flex-col items-end">
        <span
          className={`inline-flex items-center gap-1 font-mono text-sm font-bold tabular-nums ${
            isReversed
              ? 'text-rose-600 line-through dark:text-rose-300'
              : isPositive
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-slate-900 dark:text-zinc-100'
          }`}
        >
          <MapleShardIcon className="h-3.5 w-3.5 shrink-0" />
          <span>
            {isPositive ? '+' : ''}
            {tx.amountShards.toLocaleString()}
          </span>
        </span>
        {typeof tx.amountCents === 'number' && tx.amountCents > 0 && (
          <span className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-zinc-400">
            {formatCashAmount(tx.amountCents, tx.currency)}
          </span>
        )}
      </div>
    );
  }

  return (
    <span
      className={`font-mono text-sm font-bold tabular-nums ${
        isReversed
          ? 'text-rose-600 line-through dark:text-rose-300'
          : 'text-slate-900 dark:text-zinc-100'
      }`}
    >
      {typeof tx.amountCents === 'number' && tx.amountCents > 0
        ? formatCashAmount(tx.amountCents, tx.currency)
        : tx.type === 'maple_plus_subscription'
          ? 'Maple+'
          : 'Entitlement'}
    </span>
  );
}

const cardShell =
  'maple-dash-surface maple-widget-snow-cap rounded-2xl border border-white/80 bg-white/[0.97] ring-1 ring-slate-900/[0.08] dark:border-white/[0.11] dark:bg-[#141418]/[0.98] dark:ring-white/[0.04]';

export function TransactionsTab() {
  const {account, transactions} = usePlatform();
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<TransactionTypeFilter>('all');
  const [statusFilter, setStatusFilter] = useState<TransactionStatusFilter>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const summary = useMemo(() => summarizeTransactions(transactions), [transactions]);
  const filtered = useMemo(
    () => filterAndSortTransactions(transactions, {search, typeFilter, statusFilter}),
    [transactions, search, typeFilter, statusFilter],
  );

  const hasActiveFilters =
    search.trim().length > 0 || typeFilter !== 'all' || statusFilter !== 'all';

  return (
    <div className="flex flex-col gap-5">
      {/* Top KPI Row */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className={`${cardShell} p-4 sm:p-5`}>
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10.5px] font-bold tracking-wider text-slate-500 uppercase dark:text-zinc-400">
              Current Balance
            </span>
            <MapleShardIcon className="h-4 w-4 shrink-0" />
          </div>
          <p className="mt-2 font-display text-2xl font-extrabold tabular-nums text-slate-950 sm:text-3xl dark:text-white">
            {(account?.shardsBalance ?? 0).toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-zinc-400">
            Maple Shards
          </p>
        </div>

        <div className={`${cardShell} p-4 sm:p-5`}>
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10.5px] font-bold tracking-wider text-slate-500 uppercase dark:text-zinc-400">
              Completed
            </span>
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-2xl font-extrabold tabular-nums text-slate-950 sm:text-3xl dark:text-white">
            {summary.completedCount.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-zinc-400">
            of {summary.totalCount.toLocaleString()} total records
          </p>
        </div>

        <div className={`${cardShell} p-4 sm:p-5`}>
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10.5px] font-bold tracking-wider text-slate-500 uppercase dark:text-zinc-400">
              Shards Received
            </span>
            <ArrowDownLeft className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-2xl font-extrabold tabular-nums text-emerald-700 sm:text-3xl dark:text-emerald-400">
            +{summary.shardsEarned.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-zinc-400">
            Bundles, gifts &amp; rewards
          </p>
        </div>

        <div className={`${cardShell} p-4 sm:p-5`}>
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10.5px] font-bold tracking-wider text-slate-500 uppercase dark:text-zinc-400">
              Shards Spent
            </span>
            <ArrowUpRight className="h-4 w-4 shrink-0 text-[#E25303] dark:text-[#FF9B5A]" aria-hidden="true" />
          </div>
          <p className="mt-2 font-display text-2xl font-extrabold tabular-nums text-slate-950 sm:text-3xl dark:text-white">
            {summary.shardsSpent.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-zinc-400">
            {summary.totalCashCents > 0
              ? `${formatCashAmount(summary.totalCashCents, summary.primaryCurrency)} billed`
              : 'Cosmetics & items'}
          </p>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className={`${cardShell} flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between`}>
        <div className="flex flex-wrap items-center gap-1.5">
          {TYPE_FILTERS.map((chip) => {
            const active = typeFilter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                aria-pressed={active}
                onClick={() => setTypeFilter(chip.id)}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#E25303] text-white shadow-[0_4px_12px_rgba(226,83,3,0.3)] dark:bg-[#E25303] dark:text-white'
                    : 'border border-slate-900/[0.08] bg-slate-100/80 text-slate-700 hover:bg-slate-200/80 dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-zinc-300 dark:hover:bg-white/[0.09] dark:hover:text-white'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative w-full sm:w-64">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 dark:text-zinc-500"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search description or ref..."
              aria-label="Search transactions"
              className="h-9 w-full rounded-xl border border-slate-900/[0.1] bg-slate-50 pr-3 pl-9 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:border-[#E25303] focus:bg-white dark:focus:bg-[#19191D] focus:outline-none dark:border-white/[0.1] dark:bg-[#0E0E12] dark:text-white dark:placeholder:text-zinc-500 dark:focus:border-[#E25303]"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as TransactionStatusFilter)}
            aria-label="Filter by status"
            className="h-9 rounded-xl border border-slate-900/[0.1] bg-slate-50 px-3 text-xs font-semibold text-slate-800 focus:border-[#E25303] focus:outline-none dark:border-white/[0.1] dark:bg-[#0E0E12] dark:text-zinc-200 dark:focus:border-[#E25303]"
          >
            <option value="all">All statuses</option>
            <option value="completed">Completed</option>
            <option value="pending">Pending</option>
            <option value="refunded">Refunded</option>
            <option value="disputed">Disputed</option>
            <option value="failed">Failed</option>
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setTypeFilter('all');
                setStatusFilter('all');
              }}
              className="h-9 rounded-xl border border-slate-900/[0.08] px-3 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-white/[0.08] dark:text-zinc-400 dark:hover:bg-white/[0.07] dark:hover:text-white"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Transactions Table / List */}
      <div className={cardShell}>
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-900/[0.08] bg-slate-100 dark:border-white/[0.1] dark:bg-white/[0.05]">
              <ReceiptText className="h-6 w-6 text-slate-400 dark:text-zinc-400" aria-hidden="true" />
            </div>
            <h3 className="mt-4 font-display text-base font-bold text-slate-950 dark:text-white">
              {hasActiveFilters ? 'No matching transactions' : 'No transactions yet'}
            </h3>
            <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-zinc-400">
              {hasActiveFilters
                ? 'Try clearing your search query or switching to a different filter.'
                : 'Your Maple Shards packs, cosmetic purchases, Maple+ renewals, and gifts will show up here.'}
            </p>
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setTypeFilter('all');
                  setStatusFilter('all');
                }}
                className="mt-5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C74602]"
              >
                Clear filters
              </button>
            ) : (
              <a
                href={getStoreAbsoluteUrl('/')}
                className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-[#E25303] px-4 py-2 text-xs font-semibold text-white shadow-[0_4px_14px_rgba(226,83,3,0.3)] hover:bg-[#C74602]"
              >
                <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Browse Store</span>
              </a>
            )}
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl">
            {/* Desktop Column Header */}
            <div className="hidden grid-cols-[minmax(0,2.2fr)_minmax(110px,0.8fr)_minmax(120px,0.9fr)_minmax(120px,0.8fr)_minmax(120px,0.9fr)_32px] items-center gap-3 border-b border-slate-900/[0.08] bg-slate-50/90 px-5 py-3 font-mono text-[10.5px] font-bold tracking-wider text-slate-500 uppercase md:grid dark:border-white/[0.08] dark:bg-[#19191E] dark:text-zinc-400">
              <span>Description</span>
              <span>Type</span>
              <span>Date</span>
              <span>Status</span>
              <span className="text-right">Amount</span>
              <span className="sr-only">Details</span>
            </div>

            <div className="divide-y divide-slate-900/[0.07] dark:divide-white/[0.07]">
              {filtered.map((tx) => {
                const badge = STATUS_BADGE[tx.status] ?? STATUS_BADGE.completed;
                const StatusIcon = badge.icon;
                const isExpanded = expandedId === tx.id;
                const typeLabel = getTransactionTypeLabel(tx.type);

                return (
                  <div key={tx.id} className="transition-colors hover:bg-slate-50/80 dark:hover:bg-white/[0.025]">
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => setExpandedId(isExpanded ? null : tx.id)}
                      className="grid w-full grid-cols-1 items-center gap-2.5 px-5 py-3.5 text-left md:grid-cols-[minmax(0,2.2fr)_minmax(110px,0.8fr)_minmax(120px,0.9fr)_minmax(120px,0.8fr)_minmax(120px,0.9fr)_32px] md:gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-semibold text-slate-950 dark:text-zinc-100">
                            {tx.description}
                          </span>
                          {tx.verificationSource === 'tebex_webhook' && (
                            <span
                              title="Verified via Tebex"
                              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-sky-500/25 bg-sky-500/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-700 dark:border-sky-400/25 dark:bg-sky-500/15 dark:text-sky-300"
                            >
                              <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                              <span>Tebex</span>
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-zinc-500">
                          {tx.referenceId}
                        </p>
                      </div>

                      <div className="flex items-center justify-between md:block">
                        <span className="font-mono text-[10px] font-bold text-slate-400 uppercase md:hidden dark:text-zinc-500">
                          Type
                        </span>
                        <span className="inline-flex rounded-md border border-slate-900/[0.08] bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:border-white/[0.1] dark:bg-white/[0.06] dark:text-zinc-200">
                          {typeLabel}
                        </span>
                      </div>

                      <div className="flex items-center justify-between md:block">
                        <span className="font-mono text-[10px] font-bold text-slate-400 uppercase md:hidden dark:text-zinc-500">
                          Date
                        </span>
                        <div>
                          <p className="text-xs font-medium text-slate-800 dark:text-zinc-200">
                            {formatTxDate(tx.createdAtIso)}
                          </p>
                          <p className="font-mono text-[10.5px] text-slate-400 dark:text-zinc-500">
                            {formatTxTime(tx.createdAtIso)}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between md:block">
                        <span className="font-mono text-[10px] font-bold text-slate-400 uppercase md:hidden dark:text-zinc-500">
                          Status
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${badge.className}`}
                        >
                          <StatusIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>{badge.label}</span>
                        </span>
                      </div>

                      <div className="flex items-center justify-between md:justify-end">
                        <span className="font-mono text-[10px] font-bold text-slate-400 uppercase md:hidden dark:text-zinc-500">
                          Amount
                        </span>
                        {renderAmount(tx)}
                      </div>

                      <div className="hidden justify-end md:flex">
                        {isExpanded ? (
                          <ChevronUp className="h-4 w-4 text-slate-400 dark:text-zinc-500" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-slate-400 dark:text-zinc-500" aria-hidden="true" />
                        )}
                      </div>
                    </button>

                    {isExpanded && (
                      <div className="border-t border-slate-900/[0.06] bg-slate-50/70 px-5 py-3.5 text-xs dark:border-white/[0.06] dark:bg-[#0F0F13]">
                        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                          <div>
                            <dt className="font-mono text-[10px] font-bold tracking-wider text-slate-400 uppercase dark:text-zinc-500">
                              Reference ID
                            </dt>
                            <dd className="mt-0.5 font-mono text-[11.5px] font-medium text-slate-800 dark:text-zinc-200">
                              {tx.referenceId}
                            </dd>
                          </div>
                          <div>
                            <dt className="font-mono text-[10px] font-bold tracking-wider text-slate-400 uppercase dark:text-zinc-500">
                              Transaction ID
                            </dt>
                            <dd className="mt-0.5 truncate font-mono text-[11.5px] font-medium text-slate-800 dark:text-zinc-200">
                              {tx.id}
                            </dd>
                          </div>
                          <div>
                            <dt className="font-mono text-[10px] font-bold tracking-wider text-slate-400 uppercase dark:text-zinc-500">
                              Verification
                            </dt>
                            <dd className="mt-0.5 font-medium text-slate-800 dark:text-zinc-200">
                              {tx.verificationSource === 'tebex_webhook'
                                ? 'Tebex Webhook Verified'
                                : tx.verificationSource
                                  ? tx.verificationSource.replace(/_/g, ' ')
                                  : 'Maple Ledger'}
                            </dd>
                          </div>
                          <div>
                            <dt className="font-mono text-[10px] font-bold tracking-wider text-slate-400 uppercase dark:text-zinc-500">
                              {tx.counterpartyLabel ? 'Counterparty' : 'Product'}
                            </dt>
                            <dd className="mt-0.5 font-medium text-slate-800 dark:text-zinc-200">
                              {tx.counterpartyLabel || tx.productId || '—'}
                            </dd>
                          </div>
                        </dl>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
