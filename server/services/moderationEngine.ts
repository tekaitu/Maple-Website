import crypto from 'node:crypto';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {
  buildDestructiveConfirmComponents,
  buildIncidentActionComponents,
  buildIncidentEmbed,
  evaluateLinkProtection,
  evaluateMentionProtection,
  evaluateSpamProtection,
  evaluateWordFilter,
  formatDurationLabel,
  getDiscordAccountAgeHours,
  isValidDiscordSnowflake,
  resolveEscalationDecision,
  type IncidentActionKey,
  type ModerationAutoAction,
  type ModerationCaseDto,
  type ModerationPermission,
} from '../../shared/moderation.ts';
import {
  addModerationCaseNote,
  attachIncidentMessageRef,
  countPriorViolationsForMember,
  createMemberReport,
  createModerationCase,
  getEscalationPolicyByCategory,
  getIncidentActionByIdempotencyKey,
  getModerationCaseByIdOrCode,
  getModerationConfig,
  getRecentModerationEvents,
  listFilterRules,
  recordAutoRoleLog,
  recordIncidentActionAttempt,
  recordModerationEventState,
  setModerationRaidState,
  updateModerationCaseOptimistic,
  type ModerationActorContext,
} from './moderationRepo.ts';
import {
  assignDiscordMemberRole,
  banDiscordMember,
  deleteDiscordMessage,
  kickDiscordMember,
  postDiscordChannelMessage,
  postOrUpdateIncidentEmbed,
  removeTimeoutDiscordMember,
  sendDiscordDm,
  setChannelSlowmode,
  timeoutDiscordMember,
  unbanDiscordMember,
} from './moderationDiscord.ts';

function secureRandomInt(minInclusive: number, maxInclusive: number): number {
  const min = Math.ceil(Math.min(minInclusive, maxInclusive));
  const max = Math.floor(Math.max(minInclusive, maxInclusive));
  if (min >= max) return min;
  return crypto.randomInt(min, max + 1);
}

function hashMessageContent(content: string): string {
  const normalized = content.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!normalized) return '';
  return crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 24);
}

export interface IncomingMessageEvent {
  guildId: string;
  messageId?: string | null;
  channelId: string;
  channelName?: string | null;
  memberId: string;
  memberUsername: string;
  memberDisplayName?: string;
  memberAvatarUrl?: string | null;
  memberRoleIds?: string[];
  isBot?: boolean;
  content: string;
  timestampMs?: number;
  dryRun?: boolean;
  evidenceImageBase64?: string | null;
  evidenceImageMime?: string | null;
  evidenceImageName?: string | null;
  evidenceImageUrl?: string | null;
}

export interface ProcessMessageResult {
  triggered: boolean;
  exempt: boolean;
  category: string | null;
  reason: string | null;
  caseRecord: ModerationCaseDto | null;
  actionsAttempted: string[];
  discordFailures: string[];
  incidentEmbed: Record<string, unknown> | null;
  incidentComponents: Record<string, unknown>[];
}

export async function processDiscordMessageEvent(deps: {
  config: ServerConfig;
  db: MapleDatabase;
  event: IncomingMessageEvent;
  fetchImpl?: typeof fetch;
}): Promise<ProcessMessageResult> {
  const {config, db, event, fetchImpl} = deps;
  const empty: ProcessMessageResult = {
    triggered: false,
    exempt: false,
    category: null,
    reason: null,
    caseRecord: null,
    actionsAttempted: [],
    discordFailures: [],
    incidentEmbed: null,
    incidentComponents: [],
  };

  if (event.isBot) return {...empty, exempt: true};

  const modConfig = await getModerationConfig(db, event.guildId);
  const memberRoles = event.memberRoleIds ?? [];
  if (modConfig.workflows.exemptChannelIds.includes(event.channelId)) {
    return {...empty, exempt: true};
  }
  if (modConfig.workflows.exemptRoleIds.some((r) => memberRoles.includes(r))) {
    return {...empty, exempt: true};
  }

  const nowMs = event.timestampMs ?? Date.now();
  const contentHash = hashMessageContent(event.content);

  // Persist message event for sliding-window spam detection (skipped during dry-run)
  let recentMessages: Array<{channelId: string; contentHash: string; timestampMs: number}> = [];
  if (modConfig.modules.spam_protection && !event.dryRun) {
    const sinceMs = nowMs - Math.max(5, modConfig.spam.windowSeconds) * 1000;
    recentMessages = await getRecentModerationEvents(db, {
      guildId: event.guildId,
      eventKind: 'message',
      subjectId: event.memberId,
      sinceMs,
      limit: 60,
    });
    await recordModerationEventState(db, {
      guildId: event.guildId,
      eventKind: 'message',
      subjectId: event.memberId,
      channelId: event.channelId,
      contentHash,
      eventTsMs: nowMs,
    });
  }

  let matchedCategory: string | null = null;
  let matchedRuleId: string | null = null;
  let matchedRuleLabel: string | null = null;
  let matchedReason = '';
  let candidateActions: ModerationAutoAction[] = [];
  let fixedTimeoutMinutes: number | null = null;
  let detectionDetails: Record<string, unknown> = {};

  // 1. Word & Phrase Filter
  if (modConfig.modules.word_filter) {
    const rules = await listFilterRules(db, event.guildId);
    const filterResult = evaluateWordFilter({
      content: event.content,
      rules,
      channelId: event.channelId,
      memberRoleIds: memberRoles,
      globalExemptChannelIds: modConfig.workflows.exemptChannelIds,
      globalExemptRoleIds: modConfig.workflows.exemptRoleIds,
    });
    if (filterResult.matched && filterResult.matches.length > 0) {
      const top = filterResult.matches[0];
      matchedCategory = top.category;
      matchedRuleId = top.ruleId;
      matchedRuleLabel = top.label;
      matchedReason = top.reason;
      candidateActions = filterResult.recommendedActions;
      detectionDetails = {
        detector: 'word_filter',
        matchCount: filterResult.matches.length,
        matches: filterResult.matches.map((m) => ({
          ruleId: m.ruleId,
          category: m.category,
          matchMode: m.matchMode,
          severity: m.severity,
          normalizationApplied: m.normalizationApplied,
        })),
      };
    }
  }

  // 2. Link Protection
  if (!matchedCategory && modConfig.modules.link_protection) {
    const linkRes = evaluateLinkProtection({
      content: event.content,
      config: modConfig.links,
      channelId: event.channelId,
      memberRoleIds: memberRoles,
    });
    if (linkRes.triggered && linkRes.reason) {
      matchedCategory = 'links';
      matchedRuleLabel = linkRes.kind || 'link_protection';
      matchedReason = linkRes.reason;
      candidateActions = linkRes.actions;
      fixedTimeoutMinutes = linkRes.timeoutMinutes;
      detectionDetails = {
        detector: 'link_protection',
        kind: linkRes.kind,
        flaggedCount: linkRes.flaggedUrls.length,
      };
    }
  }

  // 3. Mention Protection
  if (!matchedCategory && modConfig.modules.mention_protection) {
    const mentionRes = evaluateMentionProtection({
      content: event.content,
      config: modConfig.mentions,
      channelId: event.channelId,
      memberRoleIds: memberRoles,
    });
    if (mentionRes.triggered && mentionRes.reason) {
      matchedCategory = 'mentions';
      matchedRuleLabel = 'mention_protection';
      matchedReason = mentionRes.reason;
      candidateActions = mentionRes.actions;
      fixedTimeoutMinutes = mentionRes.timeoutMinutes;
      detectionDetails = {
        detector: 'mention_protection',
        totalMentions: mentionRes.totalMentions,
        roleMentions: mentionRes.roleMentions,
        hasEveryoneOrHere: mentionRes.hasEveryoneOrHere,
      };
    }
  }

  // 4. Spam Protection
  if (!matchedCategory && modConfig.modules.spam_protection) {
    const spamRes = evaluateSpamProtection({
      content: event.content,
      channelId: event.channelId,
      recentMessages,
      currentContentHash: contentHash,
      nowMs,
      config: modConfig.spam,
      memberRoleIds: memberRoles,
    });
    if (spamRes.triggered && spamRes.reason) {
      matchedCategory = 'spam';
      matchedRuleLabel = spamRes.kind || 'spam_protection';
      matchedReason = spamRes.reason;
      candidateActions = spamRes.actions;
      fixedTimeoutMinutes = spamRes.timeoutMinutes;
      detectionDetails = {
        detector: 'spam_protection',
        kind: spamRes.kind,
        recentCountInWindow: recentMessages.length,
      };
    }
  }

  if (!matchedCategory) {
    return empty;
  }

  // Resolve escalation policy
  const policy = await getEscalationPolicyByCategory(db, event.guildId, matchedCategory);
  let priorViolations = 0;
  let effectiveActions: ModerationAutoAction[] = candidateActions;
  let timeoutMinutes: number | null = fixedTimeoutMinutes;
  let randomRangeUsed: {min: number; max: number} | null = null;
  let requireStaffReview = candidateActions.includes('staff_review');
  let expiresAtIso: string | null = null;

  if (policy && policy.enabled) {
    priorViolations = await countPriorViolationsForMember(
      db,
      event.guildId,
      event.memberId,
      matchedCategory,
      policy.violationWindowHours,
      policy.resetAfterCleanDays,
    );
    const esc = resolveEscalationDecision(policy, priorViolations, secureRandomInt);
    // Combine rule actions with escalation step actions
    effectiveActions = Array.from(new Set([...candidateActions, ...esc.actions]));
    if (esc.timeoutMinutes !== null) {
      timeoutMinutes = esc.timeoutMinutes;
      randomRangeUsed = esc.randomRangeUsed;
    }
    requireStaffReview = requireStaffReview || esc.requireStaffReview;
    expiresAtIso = new Date(nowMs + policy.warningExpiryDays * 86400000).toISOString();
    detectionDetails.escalation = {
      violationNumber: esc.violationNumber,
      priorViolations,
      stepLabel: esc.label,
      randomRangeUsed,
    };
  }

  const actionsAttempted: string[] = [];
  const discordFailures: string[] = [];
  const skipDiscord = Boolean(event.dryRun);

  if (!skipDiscord) {
    if (effectiveActions.includes('delete_message') && event.messageId) {
      const del = await deleteDiscordMessage({
        config,
        channelId: event.channelId,
        messageId: event.messageId,
        reason: matchedReason,
        fetchImpl,
      });
      if (del.ok) actionsAttempted.push('Message deleted');
      else {
        actionsAttempted.push('Message delete failed');
        discordFailures.push(`delete_message: ${del.error || del.status}`);
      }
    }

    if (effectiveActions.includes('dm_warning')) {
      const dm = await sendDiscordDm({
        config,
        userId: event.memberId,
        embeds: [
          {
            title: 'Maple Client Moderation Notice',
            description: `Your recent message in <#${event.channelId}> triggered our automated moderation rules.\n\n**Reason:** ${matchedReason}`,
            color: 0xe25303,
            footer: {text: 'Maple Bot Moderation'},
          },
        ],
        fetchImpl,
      });
      if (dm.ok) actionsAttempted.push('DM warning sent');
      else {
        actionsAttempted.push('DM warning could not be delivered');
        discordFailures.push(`dm_warning: ${dm.error || dm.status}`);
      }
    }

    if (effectiveActions.includes('record_warning')) {
      actionsAttempted.push('Formal warning recorded');
    }

    if (effectiveActions.includes('timeout') && timeoutMinutes) {
      const toRes = await timeoutDiscordMember({
        config,
        guildId: event.guildId,
        userId: event.memberId,
        durationMinutes: timeoutMinutes,
        reason: matchedReason,
        fetchImpl,
      });
      const label = formatDurationLabel(timeoutMinutes);
      if (toRes.ok) {
        actionsAttempted.push(
          randomRangeUsed
            ? `Timeout applied (${label}, randomly selected from ${formatDurationLabel(randomRangeUsed.min)}–${formatDurationLabel(randomRangeUsed.max)})`
            : `Timeout applied (${label})`,
        );
      } else {
        actionsAttempted.push(`Timeout (${label}) failed`);
        discordFailures.push(`timeout: ${toRes.error || toRes.status}`);
      }
    }

    if (effectiveActions.includes('kick')) {
      const kRes = await kickDiscordMember({
        config,
        guildId: event.guildId,
        userId: event.memberId,
        reason: matchedReason,
        fetchImpl,
      });
      if (kRes.ok) actionsAttempted.push('Member kicked');
      else {
        actionsAttempted.push('Kick failed');
        discordFailures.push(`kick: ${kRes.error || kRes.status}`);
      }
    }

    if (effectiveActions.includes('ban')) {
      const bRes = await banDiscordMember({
        config,
        guildId: event.guildId,
        userId: event.memberId,
        reason: matchedReason,
        fetchImpl,
      });
      if (bRes.ok) actionsAttempted.push('Member banned');
      else {
        actionsAttempted.push('Ban failed');
        discordFailures.push(`ban: ${bRes.error || bRes.status}`);
      }
    }
  } else {
    actionsAttempted.push(
      `[Simulated] Actions: ${effectiveActions.join(', ')}${timeoutMinutes ? ` (${formatDurationLabel(timeoutMinutes)})` : ''}`,
    );
  }

  if (requireStaffReview) {
    actionsAttempted.push('Escalated to staff review queue');
  }

  const primaryAction = effectiveActions.includes('ban')
    ? 'ban'
    : effectiveActions.includes('kick')
      ? 'kick'
      : effectiveActions.includes('timeout')
        ? `timeout_${timeoutMinutes ?? 5}m`
        : effectiveActions.includes('record_warning')
          ? 'warning'
          : 'auto_flag';

  const idempotencyKey = event.messageId
    ? `msg:${event.guildId}:${event.messageId}`
    : null;

  const {caseRecord} = await createModerationCase(db, {
    guildId: event.guildId,
    memberId: event.memberId,
    memberUsername: event.memberUsername,
    memberDisplayName: event.memberDisplayName,
    memberAvatarUrl: event.memberAvatarUrl,
    channelId: event.channelId,
    channelName: event.channelName,
    category: matchedCategory,
    ruleId: matchedRuleId,
    ruleLabel: matchedRuleLabel,
    source: 'auto',
    actionTaken: primaryAction,
    actionsPerformed: actionsAttempted,
    timeoutDurationMinutes: effectiveActions.includes('timeout') ? timeoutMinutes : null,
    timeoutRandomizedMin: randomRangeUsed?.min ?? null,
    timeoutRandomizedMax: randomRangeUsed?.max ?? null,
    originalMessage: event.content,
    reason: matchedReason,
    detectionDetails: {
      ...detectionDetails,
      discordFailures,
      dryRun: skipDiscord,
    },
    moderatorHandle: 'Maple Bot (Auto)',
    status: requireStaffReview ? 'escalated' : 'open',
    expiresAtIso,
    idempotencyKey,
  });

  const incidentEmbed = buildIncidentEmbed(caseRecord);
  const incidentComponents = buildIncidentActionComponents(caseRecord.id, caseRecord.status);

  if (
    !skipDiscord &&
    modConfig.modules.mod_logs &&
    isValidDiscordSnowflake(modConfig.workflows.modLogChannelId)
  ) {
    const postRes = await postOrUpdateIncidentEmbed({
      config,
      channelId: modConfig.workflows.modLogChannelId,
      embed: incidentEmbed,
      components: incidentComponents,
      fetchImpl,
    });
    if (postRes.ok && postRes.data?.id) {
      await attachIncidentMessageRef(db, caseRecord.id, modConfig.workflows.modLogChannelId, postRes.data.id);
    } else if (!postRes.ok) {
      discordFailures.push(`mod_log_embed: ${postRes.error || postRes.status}`);
    }
  }

  if (!skipDiscord) {
    try {
      await createMemberReport(db, {
        guildId: event.guildId,
        source: 'auto_detection',
        reporterDiscordId: 'auto-detector',
        reporterUsername: 'Maple Bot (Auto)',
        targetDiscordId: event.memberId,
        targetUsername: event.memberUsername,
        channelId: event.channelId,
        channelName: event.channelName ?? null,
        messageId: event.messageId ?? null,
        messageContent: event.content,
        messageTimestampIso: new Date(nowMs).toISOString(),
        reason: matchedReason,
        evidenceText: event.content,
        evidenceImageBase64: event.evidenceImageBase64 ?? null,
        evidenceImageMime: event.evidenceImageMime ?? null,
        evidenceImageName: event.evidenceImageName ?? null,
        evidenceImageUrl: event.evidenceImageUrl ?? null,
      });
    } catch (reportErr) {
      console.error('Auto-detection report creation failed:', reportErr);
    }
  }

  return {
    triggered: true,
    exempt: false,
    category: matchedCategory,
    reason: matchedReason,
    caseRecord,
    actionsAttempted,
    discordFailures,
    incidentEmbed,
    incidentComponents,
  };
}

export async function processDiscordMemberJoinEvent(deps: {
  config: ServerConfig;
  db: MapleDatabase;
  event: {
    guildId: string;
    memberId: string;
    memberUsername: string;
    memberDisplayName?: string;
    memberAvatarUrl?: string | null;
    isBot?: boolean;
    isVerified?: boolean;
    timestampMs?: number;
  };
  fetchImpl?: typeof fetch;
}): Promise<{
  raidTriggered: boolean;
  accountFlagged: boolean;
  accountAgeHours: number | null;
  autoRoleResults: Array<{roleId: string; status: string; error?: string}>;
  caseRecord: ModerationCaseDto | null;
}> {
  const {config, db, event, fetchImpl} = deps;
  const modConfig = await getModerationConfig(db, event.guildId);
  const nowMs = event.timestampMs ?? Date.now();
  const accountAgeHours = getDiscordAccountAgeHours(event.memberId, nowMs);
  const autoRoleResults: Array<{roleId: string; status: string; error?: string}> = [];
  let raidTriggered = false;
  let accountFlagged = false;
  let caseRecord: ModerationCaseDto | null = null;

  // 1. Anti-Raid join burst tracking
  if (modConfig.modules.anti_raid) {
    await recordModerationEventState(db, {
      guildId: event.guildId,
      eventKind: 'join',
      subjectId: event.memberId,
      eventTsMs: nowMs,
    });
    const recentJoins = await getRecentModerationEvents(db, {
      guildId: event.guildId,
      eventKind: 'join',
      sinceMs: nowMs - modConfig.antiRaid.windowSeconds * 1000,
      limit: 200,
    });

    if (recentJoins.length >= modConfig.antiRaid.joinThreshold) {
      raidTriggered = true;
      const expiresAtIso = new Date(
        nowMs + modConfig.antiRaid.protectionDurationMinutes * 60000,
      ).toISOString();
      await setModerationRaidState(
        db,
        event.guildId,
        {
          active: true,
          activatedAtIso: new Date(nowMs).toISOString(),
          expiresAtIso,
          reason: `Join spike detected (${recentJoins.length} joins in ${modConfig.antiRaid.windowSeconds}s).`,
          activatedBy: 'Maple Bot (Anti-Raid)',
          joinsDetected: recentJoins.length,
        },
        {userId: null, handle: 'Maple Bot (Anti-Raid)'},
      );

      if (modConfig.antiRaid.enableSlowmodeSeconds > 0) {
        for (const chId of modConfig.antiRaid.lockdownChannelIds) {
          await setChannelSlowmode({
            config,
            channelId: chId,
            slowmodeSeconds: modConfig.antiRaid.enableSlowmodeSeconds,
            reason: 'Anti-Raid temporary slowmode protection',
            fetchImpl,
          });
        }
      }

      const alertChannel = modConfig.antiRaid.notifyChannelId || modConfig.workflows.eventLogChannelId;
      if (isValidDiscordSnowflake(alertChannel)) {
        const mention = isValidDiscordSnowflake(modConfig.antiRaid.notifyRoleId)
          ? `<@&${modConfig.antiRaid.notifyRoleId}> `
          : '';
        await postDiscordChannelMessage({
          config,
          channelId: alertChannel,
          content: `${mention}**Anti-Raid Protection Activated** — ${recentJoins.length} joins detected in ${modConfig.antiRaid.windowSeconds}s. Protection mode active until ${expiresAtIso}.`,
          fetchImpl,
        });
      }
    }
  }

  // 2. Account Age & Join Protection (safe soft actions — never irreversible auto-ban)
  if (
    modConfig.modules.account_protection &&
    !event.isBot &&
    accountAgeHours !== null &&
    accountAgeHours < modConfig.accountProtection.minAccountAgeHours
  ) {
    accountFlagged = true;
    const actionsPerformed: string[] = [
      `Account age check flagged (${accountAgeHours.toFixed(1)}h < ${modConfig.accountProtection.minAccountAgeHours}h threshold)`,
    ];
    if (
      modConfig.accountProtection.action === 'apply_quarantine_role' &&
      isValidDiscordSnowflake(modConfig.accountProtection.quarantineRoleId)
    ) {
      const qRes = await assignDiscordMemberRole({
        config,
        guildId: event.guildId,
        userId: event.memberId,
        roleId: modConfig.accountProtection.quarantineRoleId,
        reason: 'Account age protection quarantine role',
        fetchImpl,
        skipDelay: true,
      });
      actionsPerformed.push(
        qRes.ok
          ? 'Quarantine role applied'
          : `Quarantine role failed: ${qRes.error || qRes.status}`,
      );
    }

    const created = await createModerationCase(db, {
      guildId: event.guildId,
      memberId: event.memberId,
      memberUsername: event.memberUsername,
      memberDisplayName: event.memberDisplayName,
      memberAvatarUrl: event.memberAvatarUrl,
      category: 'account',
      ruleLabel: 'new_account_protection',
      source: 'auto',
      actionTaken: modConfig.accountProtection.action,
      actionsPerformed,
      reason: `Newly created Discord account (${accountAgeHours.toFixed(1)} hours old) joined below the ${modConfig.accountProtection.minAccountAgeHours}h threshold.`,
      detectionDetails: {
        detector: 'account_protection',
        accountAgeHours: Number(accountAgeHours.toFixed(2)),
        raidActive: raidTriggered || modConfig.raidState.active,
      },
      moderatorHandle: 'Maple Bot (Auto)',
      status: 'open',
      idempotencyKey: `join:${event.guildId}:${event.memberId}:${Math.floor(nowMs / 60000)}`,
    });
    caseRecord = created.caseRecord;
  }

  // 3. Auto Role Assignment
  if (modConfig.modules.auto_role) {
    const ar = modConfig.autoRole;
    const roleIds = Array.from(
      new Set([ar.defaultRoleId, ...ar.secondaryRoleIds].filter(isValidDiscordSnowflake)),
    );
    const shouldSkip =
      (ar.skipBots && event.isBot) ||
      ar.excludedMemberIds.includes(event.memberId) ||
      (ar.assignAfterVerification && !event.isVerified) ||
      (ar.minAccountAgeHoursForAutoRole > 0 &&
        accountAgeHours !== null &&
        accountAgeHours < ar.minAccountAgeHoursForAutoRole);

    for (const roleId of roleIds) {
      if (shouldSkip) {
        const reason = event.isBot
          ? 'Skipped bot account.'
          : ar.excludedMemberIds.includes(event.memberId)
            ? 'Member is excluded from auto-role.'
            : ar.assignAfterVerification && !event.isVerified
              ? 'Waiting for member verification.'
              : 'Account age below auto-role minimum.';
        await recordAutoRoleLog(db, {
          guildId: event.guildId,
          memberId: event.memberId,
          memberUsername: event.memberUsername,
          roleId,
          status: 'skipped',
          errorMessage: reason,
          triggerType: event.isVerified ? 'verification' : 'join',
          delaySeconds: ar.delaySeconds,
        });
        autoRoleResults.push({roleId, status: 'skipped', error: reason});
        continue;
      }

      if (ar.delaySeconds > 0) {
        await recordAutoRoleLog(db, {
          guildId: event.guildId,
          memberId: event.memberId,
          memberUsername: event.memberUsername,
          roleId,
          status: 'delayed',
          errorMessage: `Scheduled for assignment after ${ar.delaySeconds}s delay by bot worker.`,
          triggerType: event.isVerified ? 'verification' : 'join',
          delaySeconds: ar.delaySeconds,
        });
        autoRoleResults.push({roleId, status: 'delayed'});
        continue;
      }

      const res = await assignDiscordMemberRole({
        config,
        guildId: event.guildId,
        userId: event.memberId,
        roleId,
        fetchImpl,
        skipDelay: true,
      });
      await recordAutoRoleLog(db, {
        guildId: event.guildId,
        memberId: event.memberId,
        memberUsername: event.memberUsername,
        roleId,
        status: res.ok ? 'assigned' : 'failed',
        httpStatus: res.status || null,
        errorMessage: res.ok ? null : res.error || `Discord HTTP ${res.status}`,
        triggerType: event.isVerified ? 'verification' : 'join',
      });
      autoRoleResults.push({
        roleId,
        status: res.ok ? 'assigned' : 'failed',
        error: res.ok ? undefined : res.error,
      });
    }
  }

  // 4. Welcome message
  if (
    modConfig.modules.welcome_messages &&
    isValidDiscordSnowflake(modConfig.workflows.welcomeChannelId) &&
    modConfig.workflows.welcomeTemplate.trim()
  ) {
    const rendered = modConfig.workflows.welcomeTemplate
      .replace(/\{user\}/g, `<@${event.memberId}>`)
      .replace(/\{username\}/g, event.memberUsername);
    await postDiscordChannelMessage({
      config,
      channelId: modConfig.workflows.welcomeChannelId,
      ...(modConfig.workflows.welcomeUseEmbed
        ? {
            embeds: [
              {
                title: `Welcome, ${event.memberDisplayName || event.memberUsername}!`,
                description: rendered,
                color: 0xe25303,
              },
            ],
          }
        : {content: rendered}),
      fetchImpl,
    });
  }

  return {raidTriggered, accountFlagged, accountAgeHours, autoRoleResults, caseRecord};
}

export async function processDiscordMemberLeaveEvent(deps: {
  config: ServerConfig;
  db: MapleDatabase;
  event: {guildId: string; memberId: string; memberUsername: string};
  fetchImpl?: typeof fetch;
}): Promise<{sent: boolean}> {
  const {config, db, event, fetchImpl} = deps;
  const modConfig = await getModerationConfig(db, event.guildId);
  if (
    !modConfig.modules.leave_messages ||
    !isValidDiscordSnowflake(modConfig.workflows.leaveChannelId) ||
    !modConfig.workflows.leaveTemplate.trim()
  ) {
    return {sent: false};
  }
  const rendered = modConfig.workflows.leaveTemplate
    .replace(/\{user\}/g, `<@${event.memberId}>`)
    .replace(/\{username\}/g, event.memberUsername);
  const res = await postDiscordChannelMessage({
    config,
    channelId: modConfig.workflows.leaveChannelId,
    content: rendered,
    fetchImpl,
  });
  return {sent: res.ok};
}

export interface IncidentButtonActionResult {
  ok: boolean;
  code:
    | 'OK'
    | 'CONFIRM_REQUIRED'
    | 'CANCELLED'
    | 'NOT_FOUND'
    | 'PERMISSION_DENIED'
    | 'SELF_ACTION_BLOCKED'
    | 'ALREADY_CLOSED'
    | 'DUPLICATE'
    | 'CONFLICT'
    | 'DISCORD_FAILED';
  message: string;
  caseRecord?: ModerationCaseDto;
  embed?: Record<string, unknown>;
  components?: Record<string, unknown>[];
  requiresConfirmation?: 'confirm_ban' | 'confirm_kick';
}

const ACTION_REQUIRED_PERMISSION: Record<IncidentActionKey, ModerationPermission | null> = {
  timeout_5m: 'mod.action_timeout',
  timeout_1h: 'mod.action_timeout',
  timeout_24h: 'mod.action_timeout',
  timeout_custom: 'mod.action_timeout',
  kick: 'mod.action_kick',
  confirm_kick: 'mod.action_kick',
  ban: 'mod.action_ban',
  confirm_ban: 'mod.action_ban',
  dismiss: 'mod.action_dismiss',
  escalate: 'mod.action_escalate',
  cancel: null,
};

export async function executeIncidentButtonAction(deps: {
  config: ServerConfig;
  db: MapleDatabase;
  guildId: string;
  caseId: string;
  action: IncidentActionKey;
  actor: ModerationActorContext;
  customTimeoutMinutes?: number;
  note?: string;
  idempotencyKey?: string;
  skipDiscord?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<IncidentButtonActionResult> {
  const {config, db, guildId, caseId, action, actor, fetchImpl} = deps;

  const caseRecord = await getModerationCaseByIdOrCode(db, guildId, caseId);
  if (!caseRecord) {
    return {ok: false, code: 'NOT_FOUND', message: 'Moderation case no longer exists.'};
  }

  if (action === 'cancel') {
    return {
      ok: true,
      code: 'CANCELLED',
      message: `Cancelled destructive action on case ${caseRecord.caseCode}.`,
      caseRecord,
      embed: buildIncidentEmbed(caseRecord),
      components: buildIncidentActionComponents(caseRecord.id, caseRecord.status),
    };
  }

  // Permission enforcement
  const requiredPerm = ACTION_REQUIRED_PERMISSION[action];
  if (requiredPerm && !actor.permissions.has(requiredPerm)) {
    return {
      ok: false,
      code: 'PERMISSION_DENIED',
      message: `Your role (${actor.roleKey}) lacks permission "${requiredPerm}" for this action.`,
    };
  }

  // Self-action safeguard
  if (
    actor.discordUserId &&
    actor.discordUserId === caseRecord.memberId &&
    action !== 'dismiss'
  ) {
    return {
      ok: false,
      code: 'SELF_ACTION_BLOCKED',
      message: 'You cannot take punitive moderation actions against your own Discord account.',
    };
  }

  // Stale/closed case protection
  if (
    caseRecord.status === 'resolved' ||
    caseRecord.status === 'dismissed' ||
    caseRecord.status === 'reversed'
  ) {
    return {
      ok: false,
      code: 'ALREADY_CLOSED',
      message: `Case ${caseRecord.caseCode} is already ${caseRecord.status} and cannot be actioned again.`,
      caseRecord,
      embed: buildIncidentEmbed(caseRecord),
      components: [],
    };
  }

  // Mandatory confirmation step for destructive actions
  if (action === 'kick') {
    return {
      ok: true,
      code: 'CONFIRM_REQUIRED',
      requiresConfirmation: 'confirm_kick',
      message: `Please confirm kicking ${caseRecord.memberDisplayName} (${caseRecord.caseCode}).`,
      caseRecord,
      embed: {
        ...buildIncidentEmbed(caseRecord),
        title: `Confirm Kick · ${caseRecord.caseCode}`,
        color: 0xd97706,
      },
      components: buildDestructiveConfirmComponents('confirm_kick', caseRecord.id),
    };
  }

  if (action === 'ban') {
    return {
      ok: true,
      code: 'CONFIRM_REQUIRED',
      requiresConfirmation: 'confirm_ban',
      message: `Please confirm banning ${caseRecord.memberDisplayName} (${caseRecord.caseCode}).`,
      caseRecord,
      embed: {
        ...buildIncidentEmbed(caseRecord),
        title: `Confirm Ban · ${caseRecord.caseCode}`,
        color: 0xef4444,
      },
      components: buildDestructiveConfirmComponents('confirm_ban', caseRecord.id),
    };
  }

  // Idempotency check
  const idemKey =
    deps.idempotencyKey?.trim() ||
    `act:${caseRecord.id}:${action}:v${caseRecord.version}:${actor.userId}`;
  const prior = await getIncidentActionByIdempotencyKey(db, idemKey);
  if (prior) {
    return {
      ok: false,
      code: 'DUPLICATE',
      message: `Action "${action}" was already processed for case ${caseRecord.caseCode} by ${prior.actorHandle}.`,
      caseRecord,
      embed: buildIncidentEmbed(caseRecord),
      components: buildIncidentActionComponents(caseRecord.id, caseRecord.status),
    };
  }

  // Execute action against Discord API (unless dry-run/dashboard simulated case)
  const isSimulated = Boolean(caseRecord.detectionDetails?.dryRun) || Boolean(deps.skipDiscord);
  let nextStatus: ModerationCaseDto['status'] = 'actioned';
  let actionLabel = '';
  let timeoutMinutes: number | null = caseRecord.timeoutDurationMinutes;
  let discordOk = true;
  let discordErr: string | undefined;

  if (action === 'timeout_5m' || action === 'timeout_1h' || action === 'timeout_24h' || action === 'timeout_custom') {
    const mins =
      action === 'timeout_5m'
        ? 5
        : action === 'timeout_1h'
          ? 60
          : action === 'timeout_24h'
            ? 1440
            : Math.max(1, Math.min(40320, Math.round(deps.customTimeoutMinutes ?? 15)));
    timeoutMinutes = mins;
    actionLabel = `Timeout ${formatDurationLabel(mins)} by ${actor.handle}`;
    if (!isSimulated) {
      const r = await timeoutDiscordMember({
        config,
        guildId,
        userId: caseRecord.memberId,
        durationMinutes: mins,
        reason: deps.note || `Case ${caseRecord.caseCode} actioned by ${actor.handle}`,
        fetchImpl,
      });
      discordOk = r.ok;
      discordErr = r.error;
    }
  } else if (action === 'confirm_kick') {
    actionLabel = `Kicked by ${actor.handle}`;
    nextStatus = 'resolved';
    if (!isSimulated) {
      const r = await kickDiscordMember({
        config,
        guildId,
        userId: caseRecord.memberId,
        reason: deps.note || `Case ${caseRecord.caseCode} kicked by ${actor.handle}`,
        fetchImpl,
      });
      discordOk = r.ok;
      discordErr = r.error;
    }
  } else if (action === 'confirm_ban') {
    actionLabel = `Banned by ${actor.handle}`;
    nextStatus = 'resolved';
    if (!isSimulated) {
      const r = await banDiscordMember({
        config,
        guildId,
        userId: caseRecord.memberId,
        reason: deps.note || `Case ${caseRecord.caseCode} banned by ${actor.handle}`,
        fetchImpl,
      });
      discordOk = r.ok;
      discordErr = r.error;
    }
  } else if (action === 'escalate') {
    actionLabel = `Escalated by ${actor.handle}`;
    nextStatus = 'escalated';
  } else if (action === 'dismiss') {
    actionLabel = `Dismissed by ${actor.handle}`;
    nextStatus = 'dismissed';
  }

  // Record idempotency attempt before mutating case (prevents duplicate concurrent execution)
  const recorded = await recordIncidentActionAttempt(db, {
    caseId: caseRecord.id,
    idempotencyKey: idemKey,
    actionKey: action,
    actorUserId: actor.userId,
    actorDiscordId: actor.discordUserId,
    actorHandle: actor.handle,
    status: discordOk ? 'completed' : 'failed',
    errorMessage: discordErr ?? null,
  });
  if (!recorded.recorded) {
    return {
      ok: false,
      code: 'DUPLICATE',
      message: 'A concurrent identical action was already submitted.',
    };
  }

  if (!discordOk) {
    await addModerationCaseNote(db, {
      caseId: caseRecord.id,
      authorUserId: actor.userId,
      authorHandle: actor.handle,
      noteType: 'system',
      content: `Discord API action "${action}" failed honestly: ${discordErr || 'unknown error'}. Case status was NOT marked resolved.`,
    });
    return {
      ok: false,
      code: 'DISCORD_FAILED',
      message: `Discord API rejected "${action}": ${discordErr || 'unknown error'}.`,
      caseRecord,
    };
  }

  const nextActions = [...caseRecord.actionsPerformed, actionLabel + (isSimulated ? ' (simulated)' : '')];
  const isResolvedNow = nextStatus === 'resolved' || nextStatus === 'dismissed';
  const updated = await updateModerationCaseOptimistic(db, {
    caseId: caseRecord.id,
    expectedVersion: caseRecord.version,
    status: nextStatus,
    actionTaken: action,
    actionsPerformed: nextActions,
    timeoutDurationMinutes: timeoutMinutes,
    moderatorUserId: actor.userId,
    moderatorDiscordId: actor.discordUserId,
    moderatorHandle: actor.handle,
    resolvedAtIso: isResolvedNow ? new Date().toISOString() : null,
    resolvedByHandle: isResolvedNow ? actor.handle : null,
  });

  if (!updated) {
    return {
      ok: false,
      code: 'CONFLICT',
      message: `Case ${caseRecord.caseCode} was updated concurrently by another moderator. Refresh and try again.`,
    };
  }

  await addModerationCaseNote(db, {
    caseId: updated.id,
    authorUserId: actor.userId,
    authorHandle: actor.handle,
    noteType: 'action',
    content: `${actionLabel}${deps.note ? ` — ${deps.note}` : ''}`,
  });

  const embed = buildIncidentEmbed(updated);
  const components = buildIncidentActionComponents(updated.id, updated.status);

  if (
    !isSimulated &&
    updated.discordChannelId &&
    updated.discordMessageId
  ) {
    await postOrUpdateIncidentEmbed({
      config,
      channelId: updated.discordChannelId,
      messageId: updated.discordMessageId,
      embed,
      components,
      fetchImpl,
    });
  }

  return {
    ok: true,
    code: 'OK',
    message: `${actionLabel} (${updated.caseCode}).`,
    caseRecord: updated,
    embed,
    components,
  };
}

export async function reverseModerationCaseAction(deps: {
  config: ServerConfig;
  db: MapleDatabase;
  guildId: string;
  caseId: string;
  actor: ModerationActorContext;
  reason?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ok: boolean; message: string; caseRecord?: ModerationCaseDto}> {
  const {config, db, guildId, caseId, actor, fetchImpl} = deps;
  const caseRecord = await getModerationCaseByIdOrCode(db, guildId, caseId);
  if (!caseRecord) return {ok: false, message: 'Case not found.'};

  const isSimulated = Boolean(caseRecord.detectionDetails?.dryRun);
  let reversalNote = `Reversed by ${actor.handle}${deps.reason ? `: ${deps.reason}` : ''}`;

  if (!isSimulated) {
    const act = caseRecord.actionTaken.toLowerCase();
    if (act.includes('timeout')) {
      const res = await removeTimeoutDiscordMember({
        config,
        guildId,
        userId: caseRecord.memberId,
        reason: deps.reason || `Reversal of ${caseRecord.caseCode}`,
        fetchImpl,
      });
      if (!res.ok) reversalNote += ` (Discord timeout clear failed: ${res.error})`;
      else reversalNote += ' (Discord timeout removed)';
    } else if (act.includes('ban')) {
      const res = await unbanDiscordMember({
        config,
        guildId,
        userId: caseRecord.memberId,
        reason: deps.reason || `Reversal of ${caseRecord.caseCode}`,
        fetchImpl,
      });
      if (!res.ok) reversalNote += ` (Discord unban failed: ${res.error})`;
      else reversalNote += ' (Discord ban lifted)';
    }
  }

  const updated = await updateModerationCaseOptimistic(db, {
    caseId: caseRecord.id,
    expectedVersion: caseRecord.version,
    status: 'reversed',
    actionsPerformed: [...caseRecord.actionsPerformed, reversalNote],
    resolvedAtIso: new Date().toISOString(),
    resolvedByHandle: actor.handle,
  });
  if (!updated) return {ok: false, message: 'Concurrent update conflict; refresh and retry.'};

  await addModerationCaseNote(db, {
    caseId: updated.id,
    authorUserId: actor.userId,
    authorHandle: actor.handle,
    noteType: 'reversal',
    content: reversalNote,
  });

  return {ok: true, message: `Case ${updated.caseCode} reversed.`, caseRecord: updated};
}
