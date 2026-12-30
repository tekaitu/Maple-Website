import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase} from '../db/client.ts';
import {normalizeNotifyPreference} from './accountRepo.ts';
import {
  deliverEmail,
  escapeHtml,
  renderOfficialMapleEmail,
  type EmailSendResult,
} from './mailer.ts';
import {
  PUNISHMENT_TYPE_LABELS,
  updatePunishmentNotificationStatuses,
  type PunishmentRecordDto,
} from './punishmentsRepo.ts';

export type PunishmentNotificationChannelStatus =
  | 'sent'
  | 'skipped_pref'
  | 'skipped_unlinked'
  | 'skipped_unconfigured'
  | 'failed';

export interface PunishmentNotificationResult {
  preference: 'both' | 'discord' | 'email' | 'none';
  discordStatus: PunishmentNotificationChannelStatus;
  emailStatus: PunishmentNotificationChannelStatus;
}

export interface PunishmentNotificationDeps {
  discordFetch?: typeof fetch;
  sendEmailFn?: (
    config: ServerConfig,
    payload: {to: string; subject: string; text: string; html: string},
  ) => Promise<EmailSendResult>;
}

const PLATFORM_LABELS: Record<PunishmentRecordDto['platform'], string> = {
  discord: 'Discord',
  account: 'Maple Account',
  support: 'Support Center',
};

function formatDurationLabel(minutes: number | null): string {
  if (!minutes || minutes <= 0) return 'Permanent';
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  if (minutes % (60 * 24) === 0) {
    const days = minutes / (60 * 24);
    return `${days} day${days === 1 ? '' : 's'}`;
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return `${hours} hour${hours === 1 ? '' : 's'}`;
  }
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}h ${m}m`;
}

function getSupportPortalUrl(config: ServerConfig): string {
  const raw = (config.supportUrl || config.appUrl || 'https://support.mapleclient.net').trim();
  if (/support\./i.test(raw)) return raw.replace(/\/+$/, '');
  if (raw.includes('mapleclient.net')) return 'https://support.mapleclient.net';
  return `${raw.replace(/\/+$/, '')}/support`;
}

function buildNotificationNote(punishment: PunishmentRecordDto): string | null {
  if (
    punishment.platform === 'account' &&
    (punishment.punishmentType === 'block' || punishment.punishmentType === 'temp_block')
  ) {
    return 'Your access to Maple Account (website, store, and client), including your IP address, is blocked. You can still sign in to Maple Support to contact our team or submit an appeal.';
  }
  if (punishment.platform === 'account' && punishment.punishmentType === 'warning') {
    return 'This is an official warning on your Maple Account. Repeated violations may result in a temporary or permanent block.';
  }
  if (punishment.platform === 'support' && punishment.punishmentType === 'blacklist') {
    return 'You are temporarily blacklisted from submitting new Maple Support requests until this restriction expires.';
  }
  return null;
}

export async function sendDiscordPunishmentDm(
  config: ServerConfig,
  discordUserId: string,
  punishment: PunishmentRecordDto,
  fetchImpl: typeof fetch = fetch,
): Promise<PunishmentNotificationChannelStatus> {
  const botToken = config.discord.botToken?.trim();
  if (!botToken) return 'skipped_unconfigured';
  if (!discordUserId || !/^\d{10,25}$/.test(discordUserId.trim())) {
    return 'skipped_unlinked';
  }

  const supportUrl = getSupportPortalUrl(config);
  const platformLabel = PLATFORM_LABELS[punishment.platform] ?? punishment.platform;
  const actionLabel = PUNISHMENT_TYPE_LABELS[punishment.punishmentType] ?? punishment.punishmentType;
  const durationLabel =
    punishment.punishmentType === 'warning' || punishment.punishmentType === 'kick'
      ? 'Immediate'
      : formatDurationLabel(punishment.durationMinutes);
  const reasonLabel = punishment.reasons.length > 0 ? punishment.reasons.join(', ') : punishment.reasonText;
  const extraNote = buildNotificationNote(punishment);

  try {
    const channelRes = await fetchImpl('https://discord.com/api/v10/users/@me/channels', {
      method: 'POST',
      headers: {
        Authorization: `Bot ${botToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({recipient_id: discordUserId.trim()}),
    });
    if (!channelRes.ok) {
      return 'failed';
    }
    const channelData = (await channelRes.json()) as {id?: string};
    if (!channelData?.id) {
      return 'failed';
    }

    const fields = [
      {name: 'Case Code', value: punishment.punishmentCode, inline: true},
      {name: 'Platform', value: platformLabel, inline: true},
      {name: 'Action', value: actionLabel, inline: true},
      {name: 'Offense', value: `#${punishment.offenseNumber}`, inline: true},
      {name: 'Duration', value: durationLabel, inline: true},
      {name: 'Reason', value: reasonLabel.slice(0, 1000) || 'Policy violation', inline: false},
    ];
    if (punishment.expiresAtIso) {
      const ts = Math.floor(Date.parse(punishment.expiresAtIso) / 1000);
      if (Number.isFinite(ts)) {
        fields.push({name: 'Expires', value: `<t:${ts}:F>`, inline: true});
      }
    }
    if (extraNote) {
      fields.push({name: 'Important', value: extraNote, inline: false});
    }

    const msgRes = await fetchImpl(`https://discord.com/api/v10/channels/${channelData.id}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bot ${botToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        embeds: [
          {
            title: `Maple Moderation Notice — ${actionLabel}`,
            description: `A moderation action has been recorded on your account (${platformLabel}).${
              punishment.platform !== 'support' ? ` If you believe this was a mistake, visit ${supportUrl}.` : ''
            }`,
            color: 0xe25303,
            fields,
            timestamp: punishment.createdAtIso,
            footer: {text: 'Maple Client Moderation'},
          },
        ],
      }),
    });

    return msgRes.ok ? 'sent' : 'failed';
  } catch (err) {
    console.warn('[Maple Punishments] Discord DM notification failed:', err);
    return 'failed';
  }
}

export async function sendEmailPunishmentNotification(
  config: ServerConfig,
  toEmail: string,
  punishment: PunishmentRecordDto,
  sendEmailFn?: PunishmentNotificationDeps['sendEmailFn'],
): Promise<PunishmentNotificationChannelStatus> {
  const email = toEmail.trim();
  if (!email || !email.includes('@')) return 'skipped_unlinked';

  const platformLabel = PLATFORM_LABELS[punishment.platform] ?? punishment.platform;
  const actionLabel = PUNISHMENT_TYPE_LABELS[punishment.punishmentType] ?? punishment.punishmentType;
  const durationLabel =
    punishment.punishmentType === 'warning' || punishment.punishmentType === 'kick'
      ? 'Immediate'
      : formatDurationLabel(punishment.durationMinutes);
  const reasonLabel = punishment.reasons.length > 0 ? punishment.reasons.join(', ') : punishment.reasonText;
  const supportUrl = getSupportPortalUrl(config);
  const extraNote = buildNotificationNote(punishment);
  const subject = `[Maple] Moderation Notice (${punishment.punishmentCode}): ${actionLabel}`;

  const textLines = [
    `Hello ${punishment.targetHandle || 'Player'},`,
    '',
    `A moderation action has been issued on your account for ${platformLabel}.`,
    '',
    `Case Code: ${punishment.punishmentCode}`,
    `Platform: ${platformLabel}`,
    `Action: ${actionLabel}`,
    `Offense #: ${punishment.offenseNumber}`,
    `Duration: ${durationLabel}`,
    punishment.expiresAtIso ? `Expires: ${punishment.expiresAtIso}` : null,
    `Reason: ${reasonLabel}`,
    punishment.reasonText && punishment.reasonText !== reasonLabel
      ? `Details: ${punishment.reasonText}`
      : null,
    extraNote ? `\nNote: ${extraNote}` : null,
    '',
    punishment.platform !== 'support'
      ? `If you believe this was issued in error, you can contact Maple Support at ${supportUrl}`
      : 'This restriction is temporary and will lift automatically when it expires.',
  ].filter((line): line is string => line !== null);

  const appBase = (config.appUrl || 'https://mapleclient.net').replace(/\/+$/, '');
  const detailsHtml = `
    <table role="presentation" style="width:100%;border-collapse:separate;border-spacing:0;margin:18px 0 22px 0;background:#FAF8F6;border:1px solid #EAE3DC;border-radius:12px;overflow:hidden;">
      <tr><td style="padding:11px 16px;font-size:12px;text-transform:uppercase;letter-spacing:0.06em;font-weight:700;color:#78716C;border-bottom:1px solid #EAE3DC;">Case Code</td><td style="padding:11px 16px;font-size:13px;font-weight:700;font-family:'SFMono-Regular',Consolas,monospace;color:#0F172A;border-bottom:1px solid #EAE3DC;text-align:right;">${escapeHtml(punishment.punishmentCode)}</td></tr>
      <tr><td style="padding:11px 16px;font-size:12px;text-transform:uppercase;letter-spacing:0.06em;font-weight:700;color:#78716C;border-bottom:1px solid #EAE3DC;">Platform</td><td style="padding:11px 16px;font-size:13px;font-weight:600;color:#1C1917;border-bottom:1px solid #EAE3DC;text-align:right;">${escapeHtml(platformLabel)}</td></tr>
      <tr><td style="padding:11px 16px;font-size:12px;text-transform:uppercase;letter-spacing:0.06em;font-weight:700;color:#78716C;border-bottom:1px solid #EAE3DC;">Action</td><td style="padding:11px 16px;font-size:13px;font-weight:700;color:#E25303;border-bottom:1px solid #EAE3DC;text-align:right;">${escapeHtml(actionLabel)}</td></tr>
      <tr><td style="padding:11px 16px;font-size:12px;text-transform:uppercase;letter-spacing:0.06em;font-weight:700;color:#78716C;border-bottom:1px solid #EAE3DC;">Offense #</td><td style="padding:11px 16px;font-size:13px;font-weight:600;color:#1C1917;border-bottom:1px solid #EAE3DC;text-align:right;">#${punishment.offenseNumber}</td></tr>
      <tr><td style="padding:11px 16px;font-size:12px;text-transform:uppercase;letter-spacing:0.06em;font-weight:700;color:#78716C;border-bottom:1px solid #EAE3DC;">Duration</td><td style="padding:11px 16px;font-size:13px;font-weight:600;color:#1C1917;border-bottom:1px solid #EAE3DC;text-align:right;">${escapeHtml(durationLabel)}</td></tr>
      <tr><td style="padding:11px 16px;font-size:12px;text-transform:uppercase;letter-spacing:0.06em;font-weight:700;color:#78716C;">Reason</td><td style="padding:11px 16px;font-size:13px;color:#1C1917;text-align:right;">${escapeHtml(reasonLabel)}</td></tr>
    </table>
  `;

  const html = renderOfficialMapleEmail({
    logoUrl: `${appBase}/apple-touch-icon.png`,
    categoryLabel: 'Moderation Notice',
    headline: `${actionLabel} (${platformLabel})`,
    greetingName: punishment.targetHandle || 'Player',
    introParagraph: `A moderation action has been recorded on your Maple account for ${platformLabel}.`,
    detailBlockHtml: detailsHtml,
    afterDetailHtml: extraNote
      ? `<p style="font-size:13px;line-height:1.6;color:#44403C;margin:0 0 18px 0;">${escapeHtml(extraNote)}</p>`
      : undefined,
    ctaLabel: punishment.platform !== 'support' ? 'Visit Help Center' : undefined,
    ctaUrl: punishment.platform !== 'support' ? supportUrl : undefined,
    omitBottomCta: punishment.platform === 'support',
    securityNotice: 'You can choose whether to receive moderation notices via Discord DM, Email, or both in your Maple Account Settings.',
  });

  try {
    const sender = sendEmailFn ?? deliverEmail;
    const result = await sender(config, {
      to: email,
      subject,
      text: textLines.join('\n'),
      html,
      previewUrl: supportUrl,
    });
    if (result.sent) return 'sent';
    return result.provider === 'unconfigured' ? 'skipped_unconfigured' : 'failed';
  } catch (err) {
    console.warn('[Maple Punishments] Email notification failed:', err);
    return 'failed';
  }
}

export async function dispatchPunishmentNotifications(
  db: MapleDatabase,
  config: ServerConfig,
  punishment: PunishmentRecordDto,
  deps: PunishmentNotificationDeps = {},
): Promise<PunishmentNotificationResult> {
  let preference: 'both' | 'discord' | 'email' | 'none' = 'both';
  let discordUserId = punishment.targetDiscordId;
  let email = punishment.targetEmail;

  if (punishment.targetUserId) {
    const userRow = await db.queryOne<{
      primary_email: string | null;
      punishment_notify_preference?: string | null;
    }>(
      `SELECT primary_email, punishment_notify_preference FROM maple_users WHERE id = $1`,
      [punishment.targetUserId],
    );
    if (userRow) {
      preference = normalizeNotifyPreference(userRow.punishment_notify_preference);
      if (!email && userRow.primary_email) email = userRow.primary_email;
    }
    if (!discordUserId) {
      const linkRow = await db.queryOne<{discord_user_id: string}>(
        `SELECT discord_user_id FROM linked_discord_identities WHERE user_id = $1`,
        [punishment.targetUserId],
      );
      if (linkRow?.discord_user_id) discordUserId = linkRow.discord_user_id;
    }
  }

  const wantDiscord = preference === 'both' || preference === 'discord';
  const wantEmail = preference === 'both' || preference === 'email';

  const discordStatus: PunishmentNotificationChannelStatus = !wantDiscord
    ? 'skipped_pref'
    : !discordUserId
      ? 'skipped_unlinked'
      : await sendDiscordPunishmentDm(config, discordUserId, punishment, deps.discordFetch);

  const emailStatus: PunishmentNotificationChannelStatus = !wantEmail
    ? 'skipped_pref'
    : !email
      ? 'skipped_unlinked'
      : await sendEmailPunishmentNotification(config, email, punishment, deps.sendEmailFn);

  await updatePunishmentNotificationStatuses(db, punishment.id, {
    discord: discordStatus,
    email: emailStatus,
  }).catch(() => {});

  return {preference, discordStatus, emailStatus};
}
