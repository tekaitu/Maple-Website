import 'dotenv/config';
import assert from 'node:assert/strict';
import {loadServerConfig} from '../server/config/env.ts';
import {createDatabase} from '../server/db/client.ts';
import {runMigrations} from '../server/db/migrations.ts';
import {
  addModerationCaseNote,
  createFilterRule,
  createModerationCase,
  deleteFilterRule,
  ensureModerationSeeded,
  getEscalationPolicyByCategory,
  getModerationAnalytics,
  getModerationCaseDetail,
  getModerationConfig,
  getRolePermissionsMatrix,
  listConfigAuditLogs,
  listEscalationPolicies,
  listFilterRules,
  recordConfigAuditLog,
  updateEscalationPolicy,
  updateFilterRule,
  updateModerationConfig,
  type ModerationActorContext,
} from '../server/services/moderationRepo.ts';
import {ALL_MODERATION_PERMISSIONS} from '../shared/moderation.ts';

/**
 * Self-cleaning end-to-end persistence verification for Maple Moderation.
 *
 * Uses an isolated synthetic guild ID (999999999999999999) and deletes every
 * row it creates inside `finally`. Safe to run against PostgreSQL or local SQLite.
 *
 * Usage:
 *   npm run mod:verify-db
 */

const TEST_GUILD_ID = '999999999999999999';

const SYNTHETIC_ACTOR: ModerationActorContext = {
  userId: null as unknown as string,
  handle: 'verify-moderation-db',
  discordUserId: null,
  roleKey: 'owner',
  permissions: new Set(ALL_MODERATION_PERMISSIONS),
  isOwner: true,
};

async function cleanupTestGuild(db: ReturnType<typeof createDatabase>): Promise<void> {
  const caseRows = await db.queryAll<{id: string}>(
    `SELECT id FROM moderation_cases WHERE guild_id = $1`,
    [TEST_GUILD_ID],
  );
  for (const row of caseRows) {
    await db.execute(`DELETE FROM moderation_case_notes WHERE case_id = $1`, [row.id]);
    await db.execute(`DELETE FROM moderation_incident_actions WHERE case_id = $1`, [row.id]);
  }

  const guildTables = [
    'moderation_cases',
    'moderation_filter_rules',
    'moderation_escalation_policies',
    'moderation_config_audit_logs',
    'moderation_autorole_logs',
    'moderation_event_state',
    'moderation_suggestions',
    'moderation_member_reports',
    'moderation_appeals',
    'moderation_scheduled_announcements',
    'moderation_channel_restrictions',
    'moderation_guild_configs',
  ];
  for (const table of guildTables) {
    await db.execute(`DELETE FROM ${table} WHERE guild_id = $1`, [TEST_GUILD_ID]);
  }
  await db.execute(`DELETE FROM moderation_case_seq WHERE seq_key LIKE $1`, [
    `%${TEST_GUILD_ID}%`,
  ]);
}

async function main(): Promise<void> {
  const config = loadServerConfig();
  const db = createDatabase(config);
  const results: Array<[string, string]> = [];

  console.info(`Maple Moderation DB Verification — dialect: ${db.dialect}`);

  try {
    await runMigrations(db);
    await ensureModerationSeeded(db, TEST_GUILD_ID);
    await cleanupTestGuild(db);
    await ensureModerationSeeded(db, TEST_GUILD_ID);

    // 1. Config save + reload
    await updateModerationConfig(
      db,
      TEST_GUILD_ID,
      {
        modules: {word_filter: true, auto_role: false},
        spam: {maxMessagesPerWindow: 7, windowSeconds: 9},
        autoRole: {delaySeconds: 15, assignAfterVerification: true},
      },
      {userId: null, handle: SYNTHETIC_ACTOR.handle},
      'DB round-trip verification config update',
    );
    const reloadedCfg = await getModerationConfig(db, TEST_GUILD_ID);
    assert.equal(reloadedCfg.modules.word_filter, true);
    assert.equal(reloadedCfg.modules.auto_role, false);
    assert.equal(reloadedCfg.spam.maxMessagesPerWindow, 7);
    assert.equal(reloadedCfg.spam.windowSeconds, 9);
    assert.equal(reloadedCfg.autoRole.delaySeconds, 15);
    assert.equal(reloadedCfg.autoRole.assignAfterVerification, true);
    results.push(['Guild Config', 'PASS']);

    // 2. Filter rule create + list + update + delete
    const createdRule = await createFilterRule(
      db,
      TEST_GUILD_ID,
      {
        category: 'custom_rules',
        term: 'maple_verify_token_phrase',
        matchMode: 'exact_phrase',
        severity: 'medium',
        actions: ['delete_message', 'record_warning'],
        notes: 'Temporary verification rule',
      },
      SYNTHETIC_ACTOR,
    );
    const rulesAfterCreate = await listFilterRules(db, TEST_GUILD_ID);
    assert.ok(rulesAfterCreate.some((r) => r.id === createdRule.id));

    const updatedRule = await updateFilterRule(
      db,
      TEST_GUILD_ID,
      createdRule.id,
      {severity: 'high', enabled: false},
      SYNTHETIC_ACTOR,
    );
    assert.ok(updatedRule);
    assert.equal(updatedRule.severity, 'high');
    assert.equal(updatedRule.enabled, false);

    const deleted = await deleteFilterRule(db, TEST_GUILD_ID, createdRule.id, SYNTHETIC_ACTOR);
    assert.equal(deleted, true);
    const rulesAfterDelete = await listFilterRules(db, TEST_GUILD_ID);
    assert.ok(!rulesAfterDelete.some((r) => r.id === createdRule.id));
    results.push(['Word Filters (CRUD)', 'PASS']);

    // 3. Escalation policy read + update + reload
    const policies = await listEscalationPolicies(db, TEST_GUILD_ID);
    assert.ok(policies.length > 0, 'Expected seeded escalation policies');
    const targetCat = policies[0].category;
    const updatedPolicy = await updateEscalationPolicy(
      db,
      TEST_GUILD_ID,
      targetCat,
      {violationWindowHours: 48, warningExpiryDays: 45, resetAfterCleanDays: 21},
      SYNTHETIC_ACTOR,
    );
    assert.ok(updatedPolicy);
    const reloadedPolicy = await getEscalationPolicyByCategory(db, TEST_GUILD_ID, targetCat);
    assert.ok(reloadedPolicy);
    assert.equal(reloadedPolicy.violationWindowHours, 48);
    assert.equal(reloadedPolicy.warningExpiryDays, 45);
    assert.equal(reloadedPolicy.resetAfterCleanDays, 21);
    results.push(['Escalation Policies', 'PASS']);

    // 4. Case + Case Note create + detail reload
    const {caseRecord, duplicate} = await createModerationCase(db, {
      guildId: TEST_GUILD_ID,
      memberId: '111111111111111111',
      memberUsername: 'verify_member',
      memberDisplayName: 'Verify Member',
      channelId: '222222222222222222',
      channelName: 'test-channel',
      category: 'custom_rules',
      source: 'manual',
      actionTaken: 'warning',
      actionsPerformed: ['Recorded simulated warning'],
      originalMessage: 'maple_verify_token_phrase',
      reason: 'DB round-trip verification case',
      moderatorHandle: SYNTHETIC_ACTOR.handle,
      idempotencyKey: `verify_case_${Date.now()}`,
    });
    assert.equal(duplicate, false);
    const note = await addModerationCaseNote(db, {
      caseId: caseRecord.id,
      authorUserId: null,
      authorHandle: SYNTHETIC_ACTOR.handle,
      content: 'Verification note saved and reloaded.',
    });
    const detail = await getModerationCaseDetail(db, TEST_GUILD_ID, caseRecord.id);
    assert.ok(detail);
    assert.equal(detail.caseRecord.caseCode, caseRecord.caseCode);
    assert.ok(detail.notes.some((n) => n.id === note.id));
    results.push(['Cases & Case Notes', 'PASS']);

    // 5. Audit log write + reload
    await recordConfigAuditLog(db, {
      guildId: TEST_GUILD_ID,
      actorUserId: null,
      actorHandle: SYNTHETIC_ACTOR.handle,
      entityType: 'verification',
      entityId: 'round_trip',
      changeSummary: 'Synthetic verification audit entry',
    });
    const logs = await listConfigAuditLogs(db, TEST_GUILD_ID, 20);
    assert.ok(logs.some((l) => l.entityType === 'verification' && l.entityId === 'round_trip'));
    results.push(['Config Audit Logs', 'PASS']);

    // 6. Role Permissions Matrix read
    const matrix = await getRolePermissionsMatrix(db, TEST_GUILD_ID);
    assert.ok(Object.keys(matrix).length > 0);
    results.push(['Permissions Matrix', 'PASS']);

    // 7. Analytics aggregation
    const analytics = await getModerationAnalytics(db, TEST_GUILD_ID, '7d');
    assert.ok(analytics.totals.totalCases >= 1);
    results.push(['Analytics Aggregation', 'PASS']);

    for (const [label, status] of results) {
      console.info(`  [${status}] ${label}`);
    }
    console.info(`All ${results.length}/${results.length} moderation DB checks passed on ${db.dialect}.`);
  } finally {
    await cleanupTestGuild(db);
    await db.close();
  }
}

main().catch((err) => {
  console.error('Maple Moderation DB verification failed:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
