import type {ShardsTransaction, TransactionStatus, TransactionType} from '../types/platform';

export type TransactionTypeFilter = 'all' | 'purchases' | 'shards' | 'maple_plus' | 'rewards';
export type TransactionStatusFilter = 'all' | TransactionStatus;

export interface TransactionSummaryStats {
  totalCount: number;
  completedCount: number;
  shardsEarned: number;
  shardsSpent: number;
  totalCashCents: number;
  primaryCurrency: string;
}

export function getTransactionTypeLabel(type: TransactionType): string {
  switch (type) {
    case 'shards_bundle_purchase':
      return 'Shards Pack';
    case 'maple_plus_subscription':
      return 'Maple+';
    case 'cosmetic_purchase':
      return 'Cosmetic';
    case 'shards_reversal':
      return 'Reversal';
    case 'shards_gift_sent':
      return 'Gift Sent';
    case 'shards_gift_received':
      return 'Gift Received';
    case 'promo_code_redemption':
      return 'Promo Code';
    case 'reward_grant':
      return 'Reward';
    default:
      return 'Transaction';
  }
}

export function matchesTransactionTypeFilter(
  tx: ShardsTransaction,
  filter: TransactionTypeFilter,
): boolean {
  if (filter === 'all') return true;
  if (filter === 'purchases') {
    return tx.type === 'cosmetic_purchase' || tx.type === 'shards_bundle_purchase';
  }
  if (filter === 'shards') {
    return tx.amountShards !== 0;
  }
  if (filter === 'maple_plus') {
    return tx.type === 'maple_plus_subscription';
  }
  if (filter === 'rewards') {
    return (
      tx.type === 'reward_grant' ||
      tx.type === 'promo_code_redemption' ||
      tx.type === 'shards_gift_received' ||
      tx.type === 'shards_gift_sent'
    );
  }
  return true;
}

export function filterAndSortTransactions(
  transactions: ReadonlyArray<ShardsTransaction>,
  options: {
    search?: string;
    typeFilter?: TransactionTypeFilter;
    statusFilter?: TransactionStatusFilter;
  },
): ShardsTransaction[] {
  const query = (options.search ?? '').trim().toLowerCase();
  const typeFilter = options.typeFilter ?? 'all';
  const statusFilter = options.statusFilter ?? 'all';

  return [...transactions]
    .filter((tx) => {
      if (!matchesTransactionTypeFilter(tx, typeFilter)) return false;
      if (statusFilter !== 'all' && tx.status !== statusFilter) return false;
      if (query) {
        const haystack = [
          tx.description,
          tx.referenceId,
          tx.productId ?? '',
          tx.counterpartyLabel ?? '',
          getTransactionTypeLabel(tx.type),
          tx.status,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const ta = Date.parse(a.createdAtIso) || 0;
      const tb = Date.parse(b.createdAtIso) || 0;
      return tb - ta;
    });
}

export function summarizeTransactions(
  transactions: ReadonlyArray<ShardsTransaction>,
): TransactionSummaryStats {
  let completedCount = 0;
  let shardsEarned = 0;
  let shardsSpent = 0;
  let totalCashCents = 0;
  let primaryCurrency = 'USD';

  for (const tx of transactions) {
    if (tx.status === 'completed') {
      completedCount += 1;
      if (tx.amountShards > 0) {
        shardsEarned += tx.amountShards;
      } else if (tx.amountShards < 0) {
        shardsSpent += Math.abs(tx.amountShards);
      }
      if (typeof tx.amountCents === 'number' && tx.amountCents > 0) {
        totalCashCents += tx.amountCents;
        if (tx.currency) primaryCurrency = tx.currency.toUpperCase();
      }
    }
  }

  return {
    totalCount: transactions.length,
    completedCount,
    shardsEarned,
    shardsSpent,
    totalCashCents,
    primaryCurrency,
  };
}
