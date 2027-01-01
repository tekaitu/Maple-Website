import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeSharePercent,
  formatAuditActionLabel,
  formatBalanceDelta,
  formatPanelMoney,
  formatRelativeTimestamp,
  summarizeFinancialLogs,
  summarizePanelAccess,
  summarizePlayerDirectory,
  summarizePunishments,
  summarizeWebhookEvents,
} from './panelDashboardMetrics.ts';
import type {
  FinancialAuditLogRecord,
  PanelAccessEmailRecord,
  PunishmentRecordDto,
  StaffPlayerSummary,
  TebexWebhookEventRecord,
} from '../types/platform.ts';

test('formatPanelMoney formats USD and non-finite or manual grants safely', () => {
  assert.equal(formatPanelMoney(12550, 'usd'), 'USD 125.50');
  assert.equal(formatPanelMoney(0, 'EUR'), 'EUR 0.00');
  assert.equal(formatPanelMoney(500, 'NONE'), 'Manual Grant');
  assert.equal(formatPanelMoney(Number.NaN, 'USD'), 'USD 0.00');
});

test('summarizeWebhookEvents counts processed, failed, and invalid signatures', () => {
  const events: TebexWebhookEventRecord[] = [
    {
      id: 'w1',
      tebexWebhookId: 'tbx-1',
      eventType: 'payment.completed',
      tebexTransactionId: 'tx-1',
      tebexBasketIdent: null,
      signatureValid: true,
      processingStatus: 'processed',
      errorMessage: null,
      paymentRecordId: 'p1',
      userId: 'u1',
      receivedAtIso: '2027-01-01T10:00:00.000Z',
      processedAtIso: '2027-01-01T10:00:01.000Z',
    },
    {
      id: 'w2',
      tebexWebhookId: 'tbx-2',
      eventType: 'payment.completed',
      tebexTransactionId: null,
      tebexBasketIdent: null,
      signatureValid: false,
      processingStatus: 'failed',
      errorMessage: 'Invalid signature',
      paymentRecordId: null,
      userId: null,
      receivedAtIso: '2027-01-01T10:05:00.000Z',
      processedAtIso: null,
    },
    {
      id: 'w3',
      tebexWebhookId: 'tbx-3',
      eventType: 'validation.webhook',
      tebexTransactionId: null,
      tebexBasketIdent: null,
      signatureValid: true,
      processingStatus: 'duplicate',
      errorMessage: null,
      paymentRecordId: null,
      userId: null,
      receivedAtIso: '2027-01-01T10:10:00.000Z',
      processedAtIso: '2027-01-01T10:10:01.000Z',
    },
  ];

  assert.deepEqual(summarizeWebhookEvents(events), {
    total: 3,
    processed: 2,
    failed: 1,
    invalidSignature: 1,
  });
  assert.deepEqual(summarizeWebhookEvents([]), {
    total: 0,
    processed: 0,
    failed: 0,
    invalidSignature: 0,
  });
});

test('summarizePunishments groups by status and platform', () => {
  const rows = [
    {status: 'active', platform: 'discord'},
    {status: 'active', platform: 'minecraft'},
    {status: 'revoked', platform: 'account'},
    {status: 'expired', platform: 'discord'},
  ] as unknown as PunishmentRecordDto[];

  assert.deepEqual(summarizePunishments(rows), {
    total: 4,
    active: 2,
    revoked: 1,
    discord: 2,
    minecraft: 1,
    account: 1,
  });
});

test('summarizeFinancialLogs finds latest valid ISO timestamp', () => {
  const logs = [
    {createdAtIso: '2027-01-01T08:00:00.000Z'},
    {createdAtIso: '2027-01-01T12:30:00.000Z'},
    {createdAtIso: 'not-a-date'},
  ] as unknown as FinancialAuditLogRecord[];

  assert.deepEqual(summarizeFinancialLogs(logs), {
    total: 3,
    latestCreatedAtIso: '2027-01-01T12:30:00.000Z',
  });
  assert.deepEqual(summarizeFinancialLogs([]), {
    total: 0,
    latestCreatedAtIso: null,
  });
});

test('summarizePanelAccess totals entries, root emails, and role breakdown', () => {
  const entries = [
    {role: 'admin'},
    {role: 'staff'},
    {role: 'staff'},
    {role: 'moderator'},
  ] as unknown as PanelAccessEmailRecord[];

  assert.deepEqual(summarizePanelAccess(entries, ['root@example.com']), {
    entryCount: 4,
    rootCount: 1,
    total: 5,
    adminCount: 1,
    staffCount: 2,
    moderatorCount: 1,
  });
});

test('summarizePlayerDirectory counts links and restricted accounts', () => {
  const players = [
    {discordUserId: '123', minecraftUuid: 'abc', accountStatus: 'active'},
    {discordUserId: null, minecraftUuid: 'def', accountStatus: 'suspended'},
    {discordUserId: '456', minecraftUuid: null, accountStatus: 'banned'},
  ] as unknown as StaffPlayerSummary[];

  assert.deepEqual(summarizePlayerDirectory(players), {
    totalLoaded: 3,
    discordLinked: 2,
    minecraftLinked: 2,
    restricted: 2,
  });
});

test('formatRelativeTimestamp and formatAuditActionLabel handle edge cases', () => {
  const now = Date.parse('2027-01-01T12:00:00.000Z');
  assert.equal(formatRelativeTimestamp(null, now), '—');
  assert.equal(formatRelativeTimestamp('bad', now), '—');
  assert.equal(formatRelativeTimestamp('2027-01-01T11:59:30.000Z', now), '30s ago');
  assert.equal(formatRelativeTimestamp('2027-01-01T11:45:00.000Z', now), '15m ago');
  assert.equal(formatRelativeTimestamp('2027-01-01T09:00:00.000Z', now), '3h ago');
  assert.equal(formatRelativeTimestamp('2026-12-29T12:00:00.000Z', now), '3d ago');
  assert.equal(formatRelativeTimestamp('2027-01-01T12:05:00.000Z', now), 'Just now');
  assert.equal(formatAuditActionLabel('clear_player_shards'), 'Clear Player Shards');
});

test('computeSharePercent and formatBalanceDelta clamp and format accurately', () => {
  assert.equal(computeSharePercent(4296, 4820), 89);
  assert.equal(computeSharePercent(0, 100), 0);
  assert.equal(computeSharePercent(50, 0), 0);
  assert.equal(computeSharePercent(150, 100), 100);
  assert.deepEqual(formatBalanceDelta(1200, 1700), {label: '+500', direction: 'up'});
  assert.deepEqual(formatBalanceDelta(650, 150), {label: '-500', direction: 'down'});
  assert.deepEqual(formatBalanceDelta(400, 400), {label: '0', direction: 'flat'});
});
