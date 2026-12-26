import assert from 'node:assert/strict';
import test from 'node:test';
import {
  filterAndSortTransactions,
  getTransactionTypeLabel,
  summarizeTransactions,
} from '../src/lib/transactions.ts';
import type {ShardsTransaction} from '../src/types/platform.ts';

const SAMPLE: ShardsTransaction[] = [
  {
    id: 'tx-1',
    type: 'shards_bundle_purchase',
    amountShards: 1200,
    status: 'completed',
    description: '1,200 Maple Shards Bundle',
    referenceId: 'TBX-1001',
    amountCents: 999,
    currency: 'USD',
    verificationSource: 'tebex_webhook',
    createdAtIso: '2026-12-20T12:00:00.000Z',
  },
  {
    id: 'tx-2',
    type: 'cosmetic_purchase',
    amountShards: -450,
    status: 'completed',
    description: 'Frost Cloak',
    referenceId: 'ORD-2002',
    createdAtIso: '2026-12-22T15:30:00.000Z',
  },
  {
    id: 'tx-3',
    type: 'maple_plus_subscription',
    amountShards: 0,
    status: 'completed',
    description: 'Maple+ Monthly',
    referenceId: 'SUB-3003',
    amountCents: 499,
    currency: 'USD',
    createdAtIso: '2026-12-24T09:00:00.000Z',
  },
  {
    id: 'tx-4',
    type: 'reward_grant',
    amountShards: 100,
    status: 'pending',
    description: 'Daily Login Streak Bonus',
    referenceId: 'STRK-4004',
    createdAtIso: '2026-12-25T10:00:00.000Z',
  },
  {
    id: 'tx-5',
    type: 'shards_reversal',
    amountShards: -300,
    status: 'refunded',
    description: 'Refunded Bundle Portion',
    referenceId: 'REV-5005',
    createdAtIso: '2026-12-26T08:00:00.000Z',
  },
];

test('summarizeTransactions totals only completed transactions', () => {
  const stats = summarizeTransactions(SAMPLE);
  assert.equal(stats.totalCount, 5);
  assert.equal(stats.completedCount, 3);
  assert.equal(stats.shardsEarned, 1200);
  assert.equal(stats.shardsSpent, 450);
  assert.equal(stats.totalCashCents, 1498);
  assert.equal(stats.primaryCurrency, 'USD');
});

test('filterAndSortTransactions sorts newest first and filters by type, status, and search', () => {
  const allSorted = filterAndSortTransactions(SAMPLE, {});
  assert.deepEqual(
    allSorted.map((t) => t.id),
    ['tx-5', 'tx-4', 'tx-3', 'tx-2', 'tx-1'],
  );

  const purchases = filterAndSortTransactions(SAMPLE, {typeFilter: 'purchases'});
  assert.deepEqual(
    purchases.map((t) => t.id),
    ['tx-2', 'tx-1'],
  );

  const maplePlus = filterAndSortTransactions(SAMPLE, {typeFilter: 'maple_plus'});
  assert.deepEqual(maplePlus.map((t) => t.id), ['tx-3']);

  const searched = filterAndSortTransactions(SAMPLE, {search: 'tbx-1001'});
  assert.deepEqual(searched.map((t) => t.id), ['tx-1']);

  const refunded = filterAndSortTransactions(SAMPLE, {statusFilter: 'refunded'});
  assert.deepEqual(refunded.map((t) => t.id), ['tx-5']);
});

test('getTransactionTypeLabel returns concise readable labels', () => {
  assert.equal(getTransactionTypeLabel('shards_bundle_purchase'), 'Shards Pack');
  assert.equal(getTransactionTypeLabel('maple_plus_subscription'), 'Maple+');
  assert.equal(getTransactionTypeLabel('cosmetic_purchase'), 'Cosmetic');
  assert.equal(getTransactionTypeLabel('reward_grant'), 'Reward');
});
