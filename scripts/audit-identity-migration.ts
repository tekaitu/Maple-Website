import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import {loadServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {
  createVerifiedMigrationBackup,
  executeEligibleIdentityMigration,
  executeIneligibleAccountDeletion,
  generateIdentityMigrationDryRunReport,
  rollbackIdentityMigrationRun,
  verifyMigrationBackupFile,
} from '../server/services/identityMigrationPlan.ts';

function getArgValue(args: string[], prefix: string): string | null {
  const match = args.find((a) => a.startsWith(`${prefix}=`));
  return match ? match.slice(prefix.length + 1).trim() : null;
}

async function main() {
  const args = process.argv.slice(2);
  const flags = new Set(args);
  const outputPath = getArgValue(args, '--output');
  const backupPathArg = getArgValue(args, '--verified-backup');
  const rollbackRunId = getArgValue(args, '--rollback');

  const config = loadServerConfig();
  const db = createDatabase(config);

  try {
    if (rollbackRunId) {
      const res = await rollbackIdentityMigrationRun(db, rollbackRunId);
      console.log(JSON.stringify({action: 'rollback', ...res}, null, 2));
      return;
    }

    let exportedBackupPath: string | null = backupPathArg;
    if (flags.has('--backup')) {
      const backupDir = path.resolve(process.cwd(), 'data', 'migration-backups');
      const backup = await createVerifiedMigrationBackup(db, backupDir);
      exportedBackupPath = backup.filePath;
      console.log(
        `[Maple Identity Migration] Verified backup exported: ${backup.filePath} (sha256=${backup.manifest.manifestSha256})`,
      );
    }

    if (backupPathArg) {
      const verified = verifyMigrationBackupFile(backupPathArg);
      if (!verified.ok) {
        throw new Error(`Backup verification failed: ${verified.error}`);
      }
      console.log(
        `[Maple Identity Migration] Backup verified OK: ${backupPathArg} (sha256=${verified.manifest.manifestSha256})`,
      );
    }

    // Default behavior is always a strictly read-only dry-run report.
    const report = await generateIdentityMigrationDryRunReport(db);
    if (outputPath) {
      fs.mkdirSync(path.dirname(path.resolve(outputPath)), {recursive: true});
      fs.writeFileSync(path.resolve(outputPath), JSON.stringify(report, null, 2), 'utf8');
      console.log(`[Maple Identity Migration] Dry-run report saved: ${path.resolve(outputPath)}`);
    } else {
      console.log(JSON.stringify(report, null, 2));
    }

    if (flags.has('--execute-migration')) {
      if (!flags.has('--approved-dry-run')) {
        throw new Error(
          'Refusing to execute migration without explicit --approved-dry-run flag.',
        );
      }
      const res = await executeEligibleIdentityMigration(db, {
        approved: true,
        confirmDryRunApproved: true,
      });
      console.log(JSON.stringify({action: 'eligible_migration', ...res}, null, 2));
    }

    if (flags.has('--execute-deletions')) {
      if (!flags.has('--approved-dry-run') || !exportedBackupPath) {
        throw new Error(
          'Refusing to execute deletions without BOTH --approved-dry-run AND --verified-backup=<path> (or --backup).',
        );
      }
      const res = await executeIneligibleAccountDeletion(db, {
        approved: true,
        confirmDryRunApproved: true,
        backupFilePath: exportedBackupPath,
        allowIneligibleWithRetainedRecords: flags.has('--allow-retained-warnings'),
      });
      console.log(JSON.stringify({action: 'ineligible_deletion', ...res}, null, 2));
    }
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error('[Maple Identity Migration] Failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
