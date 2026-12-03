import 'dotenv/config';
import path from 'node:path';
import {loadServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {backfillUuidEcosystemData, runMigrations} from '../server/db/migrations.ts';
import {
  exportMigrationBackupSnapshot,
  generateMigrationAuditReport,
} from '../server/services/migrationReconciliation.ts';

async function main() {
  const args = new Set(process.argv.slice(2));
  const shouldBackup = args.has('--backup');
  const shouldMigrate = args.has('--migrate') || args.has('--reconcile');
  const shouldBackfill = args.has('--backfill');

  const config = loadServerConfig();
  const db = createDatabase(config);

  try {
    if (shouldBackup) {
      const backupDir = path.resolve(process.cwd(), 'data', 'migration-backups');
      const file = await exportMigrationBackupSnapshot(db, backupDir);
      console.log(`[Maple Migration] Backup snapshot exported: ${file}`);
    }

    if (shouldMigrate) {
      const applied = await runMigrations(db);
      console.log(
        `[Maple Migration] Migrations checked. Newly applied: ${applied.length ? applied.join(', ') : 'none'}`,
      );
    }

    if (shouldBackfill) {
      await backfillUuidEcosystemData(db);
      console.log('[Maple Migration] Repeatable UUID backfill completed.');
    }

    const report = await generateMigrationAuditReport(db);
    console.log(JSON.stringify(report, null, 2));
    if (!report.reconciliationOk) {
      process.exitCode = 1;
    }
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error('[Maple Migration] Audit/reconciliation failed:', err);
  process.exit(1);
});
