import fs from 'node:fs';
import path from 'node:path';
import type {MapleDatabase} from '../db/client.ts';

export interface MigrationAuditReport {
  generatedAtIso: string;
  dialect: 'sqlite' | 'postgres';
  totalUsers: number;
  verifiedMinecraftUsersCount: number;
  unverifiedOrUnlinkedUsersWithEntitlements: {
    userId: string;
    handle: string;
    shardsBalance: number;
    pendingShardsBalance: number;
    maplePlus: boolean;
    maplePlusExpiresAt: string | null;
    betaAccess: boolean;
    activeCosmeticsCount: number;
  }[];
  activeSubscriptionsWithoutUuidCount: number;
  openDisputesOrRefundsCount: number;
  legacyTotals: {
    shardsBalance: number;
    pendingShardsBalance: number;
    activeMaplePlusUsers: number;
    betaAccessUsers: number;
    activeOwnedCosmetics: number;
  };
  canonicalUuidTotals: {
    entitlementRecordsCount: number;
    shardsBalance: number;
    pendingShardsBalance: number;
    activeMaplePlusUuids: number;
    betaAccessUuids: number;
    activeOwnedCosmetics: number;
  };
  pendingClaimsTotals: {
    pendingCount: number;
    claimedCount: number;
    pendingShardsAmount: number;
    pendingPendingShardsAmount: number;
    pendingMaplePlusCount: number;
    pendingBetaAccessCount: number;
    pendingCosmeticsCount: number;
  };
  reconciliationOk: boolean;
  reconciliationMismatches: string[];
}

export async function generateMigrationAuditReport(
  db: MapleDatabase,
): Promise<MigrationAuditReport> {
  const nowIso = new Date().toISOString();

  const totalUsersRow = await db.queryOne<{cnt: number | string}>(
    `SELECT COUNT(*) AS cnt FROM maple_users`,
  );
  const verifiedMcRow = await db.queryOne<{cnt: number | string}>(
    `SELECT COUNT(*) AS cnt FROM linked_minecraft_identities WHERE ownership_verified = 1`,
  );

  const unlinkedRows = await db.queryAll<{
    id: string;
    handle: string;
    shards_balance: number | string;
    pending_shards_balance: number | string;
    maple_plus: number | boolean;
    maple_plus_expires_at: string | null;
    beta_access: number | boolean;
    cosmetics_cnt: number | string;
  }>(
    `SELECT
       u.id,
       u.handle,
       u.shards_balance,
       u.pending_shards_balance,
       u.maple_plus,
       u.maple_plus_expires_at,
       u.beta_access,
       (
         SELECT COUNT(*) FROM owned_cosmetics c
         WHERE c.user_id = u.id AND c.status = 'active'
       ) AS cosmetics_cnt
     FROM maple_users u
     WHERE NOT EXISTS (
       SELECT 1 FROM linked_minecraft_identities m
       WHERE m.user_id = u.id AND m.ownership_verified = 1
     )
     AND (
       u.shards_balance > 0
       OR u.pending_shards_balance > 0
       OR u.beta_access = 1
       OR u.maple_plus = 1
       OR (u.maple_plus_expires_at IS NOT NULL AND u.maple_plus_expires_at > $1)
       OR EXISTS (SELECT 1 FROM owned_cosmetics c2 WHERE c2.user_id = u.id AND c2.status = 'active')
     )`,
    [nowIso],
  );

  const activeSubsNoUuidRow = await db
    .queryOne<{cnt: number | string}>(
      `SELECT COUNT(*) AS cnt
       FROM maple_plus_subscriptions s
       WHERE s.status IN ('active', 'cancellation_requested')
         AND NOT EXISTS (
           SELECT 1 FROM linked_minecraft_identities m
           WHERE m.user_id = s.user_id AND m.ownership_verified = 1
         )`,
    )
    .catch(() => ({cnt: 0}));

  const disputesRefundsRow = await db
    .queryOne<{cnt: number | string}>(
      `SELECT COUNT(*) AS cnt FROM payment_records WHERE status IN ('refunded', 'disputed')`,
    )
    .catch(() => ({cnt: 0}));

  const legacyUsersAgg = await db.queryOne<{
    shards_sum: number | string | null;
    pending_sum: number | string | null;
    plus_cnt: number | string;
    beta_cnt: number | string;
  }>(
    `SELECT
       COALESCE(SUM(shards_balance), 0) AS shards_sum,
       COALESCE(SUM(pending_shards_balance), 0) AS pending_sum,
       COALESCE(SUM(CASE WHEN maple_plus = 1 OR (maple_plus_expires_at IS NOT NULL AND maple_plus_expires_at > $1) THEN 1 ELSE 0 END), 0) AS plus_cnt,
       COALESCE(SUM(CASE WHEN beta_access = 1 THEN 1 ELSE 0 END), 0) AS beta_cnt
     FROM maple_users`,
    [nowIso],
  );

  const legacyCosAgg = await db
    .queryOne<{cnt: number | string}>(
      `SELECT COUNT(*) AS cnt FROM owned_cosmetics WHERE status = 'active'`,
    )
    .catch(() => ({cnt: 0}));

  const uuidAgg = await db
    .queryOne<{
      cnt: number | string;
      shards_sum: number | string | null;
      pending_sum: number | string | null;
      plus_cnt: number | string;
      beta_cnt: number | string;
    }>(
      `SELECT
         COUNT(*) AS cnt,
         COALESCE(SUM(shards_balance), 0) AS shards_sum,
         COALESCE(SUM(pending_shards_balance), 0) AS pending_sum,
         COALESCE(SUM(CASE WHEN maple_plus = 1 OR (maple_plus_expires_at IS NOT NULL AND maple_plus_expires_at > $1) THEN 1 ELSE 0 END), 0) AS plus_cnt,
         COALESCE(SUM(CASE WHEN beta_access = 1 THEN 1 ELSE 0 END), 0) AS beta_cnt
       FROM minecraft_entitlements`,
      [nowIso],
    )
    .catch(() => null);

  const uuidCosAgg = await db
    .queryOne<{cnt: number | string}>(
      `SELECT COUNT(*) AS cnt FROM minecraft_owned_cosmetics WHERE status = 'active'`,
    )
    .catch(() => ({cnt: 0}));

  const claimsAgg = await db
    .queryOne<{
      pending_cnt: number | string;
      claimed_cnt: number | string;
      pending_shards: number | string | null;
      pending_pending_shards: number | string | null;
      pending_plus: number | string;
      pending_beta: number | string;
      pending_cos: number | string;
    }>(
      `SELECT
         COALESCE(SUM(CASE WHEN status = 'pending_claim' THEN 1 ELSE 0 END), 0) AS pending_cnt,
         COALESCE(SUM(CASE WHEN status = 'claimed' THEN 1 ELSE 0 END), 0) AS claimed_cnt,
         COALESCE(SUM(CASE WHEN status = 'pending_claim' AND claim_type = 'shards' THEN shards_amount ELSE 0 END), 0) AS pending_shards,
         COALESCE(SUM(CASE WHEN status = 'pending_claim' AND claim_type = 'shards' THEN pending_shards_amount ELSE 0 END), 0) AS pending_pending_shards,
         COALESCE(SUM(CASE WHEN status = 'pending_claim' AND claim_type = 'maple_plus' THEN 1 ELSE 0 END), 0) AS pending_plus,
         COALESCE(SUM(CASE WHEN status = 'pending_claim' AND claim_type = 'beta_access' THEN 1 ELSE 0 END), 0) AS pending_beta,
         COALESCE(SUM(CASE WHEN status = 'pending_claim' AND claim_type = 'cosmetic' THEN 1 ELSE 0 END), 0) AS pending_cos
       FROM legacy_pending_entitlement_claims`,
    )
    .catch(() => null);

  const legacyTotals = {
    shardsBalance: Number(legacyUsersAgg?.shards_sum ?? 0),
    pendingShardsBalance: Number(legacyUsersAgg?.pending_sum ?? 0),
    activeMaplePlusUsers: Number(legacyUsersAgg?.plus_cnt ?? 0),
    betaAccessUsers: Number(legacyUsersAgg?.beta_cnt ?? 0),
    activeOwnedCosmetics: Number(legacyCosAgg?.cnt ?? 0),
  };

  const canonicalUuidTotals = {
    entitlementRecordsCount: Number(uuidAgg?.cnt ?? 0),
    shardsBalance: Number(uuidAgg?.shards_sum ?? 0),
    pendingShardsBalance: Number(uuidAgg?.pending_sum ?? 0),
    activeMaplePlusUuids: Number(uuidAgg?.plus_cnt ?? 0),
    betaAccessUuids: Number(uuidAgg?.beta_cnt ?? 0),
    activeOwnedCosmetics: Number(uuidCosAgg?.cnt ?? 0),
  };

  const pendingClaimsTotals = {
    pendingCount: Number(claimsAgg?.pending_cnt ?? 0),
    claimedCount: Number(claimsAgg?.claimed_cnt ?? 0),
    pendingShardsAmount: Number(claimsAgg?.pending_shards ?? 0),
    pendingPendingShardsAmount: Number(claimsAgg?.pending_pending_shards ?? 0),
    pendingMaplePlusCount: Number(claimsAgg?.pending_plus ?? 0),
    pendingBetaAccessCount: Number(claimsAgg?.pending_beta ?? 0),
    pendingCosmeticsCount: Number(claimsAgg?.pending_cos ?? 0),
  };

  const mismatches: string[] = [];
  if (
    canonicalUuidTotals.shardsBalance + pendingClaimsTotals.pendingShardsAmount <
    legacyTotals.shardsBalance
  ) {
    mismatches.push(
      `Shards accounting shortfall: uuid(${canonicalUuidTotals.shardsBalance}) + pending(${pendingClaimsTotals.pendingShardsAmount}) < legacy(${legacyTotals.shardsBalance})`,
    );
  }
  if (
    canonicalUuidTotals.pendingShardsBalance + pendingClaimsTotals.pendingPendingShardsAmount <
    legacyTotals.pendingShardsBalance
  ) {
    mismatches.push(
      `Pending shards shortfall: uuid(${canonicalUuidTotals.pendingShardsBalance}) + pending(${pendingClaimsTotals.pendingPendingShardsAmount}) < legacy(${legacyTotals.pendingShardsBalance})`,
    );
  }
  if (
    canonicalUuidTotals.activeMaplePlusUuids + pendingClaimsTotals.pendingMaplePlusCount <
    legacyTotals.activeMaplePlusUsers
  ) {
    mismatches.push(
      `Maple+ accounting shortfall: uuid(${canonicalUuidTotals.activeMaplePlusUuids}) + pending(${pendingClaimsTotals.pendingMaplePlusCount}) < legacy(${legacyTotals.activeMaplePlusUsers})`,
    );
  }
  if (
    canonicalUuidTotals.activeOwnedCosmetics + pendingClaimsTotals.pendingCosmeticsCount <
    legacyTotals.activeOwnedCosmetics
  ) {
    mismatches.push(
      `Cosmetics accounting shortfall: uuid(${canonicalUuidTotals.activeOwnedCosmetics}) + pending(${pendingClaimsTotals.pendingCosmeticsCount}) < legacy(${legacyTotals.activeOwnedCosmetics})`,
    );
  }

  return {
    generatedAtIso: nowIso,
    dialect: db.dialect,
    totalUsers: Number(totalUsersRow?.cnt ?? 0),
    verifiedMinecraftUsersCount: Number(verifiedMcRow?.cnt ?? 0),
    unverifiedOrUnlinkedUsersWithEntitlements: unlinkedRows.map((r) => ({
      userId: r.id,
      handle: r.handle,
      shardsBalance: Number(r.shards_balance ?? 0),
      pendingShardsBalance: Number(r.pending_shards_balance ?? 0),
      maplePlus: r.maple_plus === true || r.maple_plus === 1,
      maplePlusExpiresAt: r.maple_plus_expires_at ?? null,
      betaAccess: r.beta_access === true || r.beta_access === 1,
      activeCosmeticsCount: Number(r.cosmetics_cnt ?? 0),
    })),
    activeSubscriptionsWithoutUuidCount: Number(activeSubsNoUuidRow?.cnt ?? 0),
    openDisputesOrRefundsCount: Number(disputesRefundsRow?.cnt ?? 0),
    legacyTotals,
    canonicalUuidTotals,
    pendingClaimsTotals,
    reconciliationOk: mismatches.length === 0,
    reconciliationMismatches: mismatches,
  };
}

export async function exportMigrationBackupSnapshot(
  db: MapleDatabase,
  outputDir: string,
): Promise<string> {
  fs.mkdirSync(outputDir, {recursive: true});
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outPath = path.join(outputDir, `maple-migration-backup-${stamp}.json`);

  const tables = [
    'maple_users',
    'auth_identities',
    'linked_minecraft_identities',
    'linked_discord_identities',
    'shards_ledger',
    'maple_plus_subscriptions',
    'maple_plus_tx_grants',
    'owned_cosmetics',
    'payment_records',
    'tebex_checkout_sessions',
    'tebex_webhook_events',
    'financial_audit_logs',
    'support_tickets',
  ];

  const snapshot: Record<string, unknown> = {
    exportedAtIso: new Date().toISOString(),
    dialect: db.dialect,
    tables: {} as Record<string, unknown[]>,
  };
  const tableDump = snapshot.tables as Record<string, unknown[]>;

  for (const tbl of tables) {
    try {
      tableDump[tbl] = await db.queryAll<Record<string, unknown>>(`SELECT * FROM ${tbl}`);
    } catch {
      tableDump[tbl] = [];
    }
  }

  fs.writeFileSync(outPath, JSON.stringify(snapshot, null, 2), 'utf8');
  return outPath;
}
