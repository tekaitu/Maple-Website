import type {
  FinancialAuditLogRecord,
  PanelAccessEmailRecord,
  PunishmentRecordDto,
  StaffPlayerSummary,
  TebexWebhookEventRecord,
} from '../types/platform';

export interface WebhookSummary {
  total: number;
  processed: number;
  failed: number;
  invalidSignature: number;
}

export interface PunishmentSummary {
  total: number;
  active: number;
  revoked: number;
  discord: number;
  minecraft: number;
  account: number;
}

export interface FinancialLogSummary {
  total: number;
  latestCreatedAtIso: string | null;
}

export interface PanelAccessSummary {
  entryCount: number;
  rootCount: number;
  total: number;
  adminCount: number;
  staffCount: number;
  moderatorCount: number;
}

export interface PlayerDirectorySummary {
  totalLoaded: number;
  discordLinked: number;
  minecraftLinked: number;
  restricted: number;
}

export function formatPanelMoney(cents: number, currency = 'USD'): string {
  const safeCents = Number.isFinite(cents) ? cents : 0;
  const amount = safeCents / 100;
  const code = (currency || 'USD').trim().toUpperCase();
  if (code === 'NONE') return 'Manual Grant';
  return `${code} ${amount.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function summarizeWebhookEvents(events: readonly TebexWebhookEventRecord[]): WebhookSummary {
  let processed = 0;
  let failed = 0;
  let invalidSignature = 0;

  for (const event of events) {
    const status = (event.processingStatus || '').trim().toLowerCase();
    if (!event.signatureValid) invalidSignature += 1;
    if (status === 'failed' || status === 'error' || Boolean(event.errorMessage)) {
      failed += 1;
    } else if (status === 'processed' || status === 'completed' || status === 'ignored' || status === 'duplicate') {
      processed += 1;
    }
  }

  return {
    total: events.length,
    processed,
    failed,
    invalidSignature,
  };
}

export function summarizePunishments(punishments: readonly PunishmentRecordDto[]): PunishmentSummary {
  let active = 0;
  let revoked = 0;
  let discord = 0;
  let minecraft = 0;
  let account = 0;

  for (const item of punishments) {
    const status = (item.status || '').trim().toLowerCase();
    if (status === 'active') active += 1;
    if (status === 'revoked' || status === 'lifted' || status === 'appealed') revoked += 1;

    const platform = (item.platform || '').trim().toLowerCase();
    if (platform === 'discord') discord += 1;
    else if (platform === 'minecraft') minecraft += 1;
    else if (platform === 'account') account += 1;
  }

  return {
    total: punishments.length,
    active,
    revoked,
    discord,
    minecraft,
    account,
  };
}

export function summarizeFinancialLogs(
  logs: readonly FinancialAuditLogRecord[],
): FinancialLogSummary {
  let latestCreatedAtIso: string | null = null;
  let latestMs = -Infinity;

  for (const log of logs) {
    const ms = Date.parse(log.createdAtIso);
    if (Number.isFinite(ms) && ms > latestMs) {
      latestMs = ms;
      latestCreatedAtIso = log.createdAtIso;
    }
  }

  return {
    total: logs.length,
    latestCreatedAtIso,
  };
}

export function summarizePanelAccess(
  entries: readonly PanelAccessEmailRecord[],
  rootEmails: readonly string[],
): PanelAccessSummary {
  let adminCount = 0;
  let staffCount = 0;
  let moderatorCount = 0;

  for (const entry of entries) {
    if (entry.role === 'admin') adminCount += 1;
    else if (entry.role === 'staff') staffCount += 1;
    else if (entry.role === 'moderator') moderatorCount += 1;
  }

  return {
    entryCount: entries.length,
    rootCount: rootEmails.length,
    total: entries.length + rootEmails.length,
    adminCount,
    staffCount,
    moderatorCount,
  };
}

export function summarizePlayerDirectory(
  players: readonly StaffPlayerSummary[],
): PlayerDirectorySummary {
  let discordLinked = 0;
  let minecraftLinked = 0;
  let restricted = 0;

  for (const player of players) {
    if (player.discordUserId) discordLinked += 1;
    if (player.minecraftUuid) minecraftLinked += 1;
    if (player.accountStatus === 'suspended' || player.accountStatus === 'banned') {
      restricted += 1;
    }
  }

  return {
    totalLoaded: players.length,
    discordLinked,
    minecraftLinked,
    restricted,
  };
}

export function formatRelativeTimestamp(iso: string | null | undefined, nowMs = Date.now()): string {
  if (!iso) return '—';
  const targetMs = Date.parse(iso);
  if (!Number.isFinite(targetMs)) return '—';

  const diffSeconds = Math.floor((nowMs - targetMs) / 1000);
  if (diffSeconds < 0) return 'Just now';
  if (diffSeconds < 60) return `${diffSeconds}s ago`;

  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `${diffMinutes}m ago`;

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return `${diffDays}d ago`;

  return new Date(targetMs).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

export function formatAuditActionLabel(actionType: string): string {
  return (actionType || 'update')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export function computeSharePercent(part: number, total: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0 || part <= 0) {
    return 0;
  }
  return Math.min(100, Math.round((part / total) * 100));
}

export function formatBalanceDelta(previousBalance: number, newBalance: number): {
  label: string;
  direction: 'up' | 'down' | 'flat';
} {
  const safePrev = Number.isFinite(previousBalance) ? previousBalance : 0;
  const safeNext = Number.isFinite(newBalance) ? newBalance : 0;
  const delta = safeNext - safePrev;
  if (delta > 0) return {label: `+${delta.toLocaleString()}`, direction: 'up'};
  if (delta < 0) return {label: delta.toLocaleString(), direction: 'down'};
  return {label: '0', direction: 'flat'};
}
