export const PUNISHMENT_APPEALS_CATEGORY_ID = 'cat_appeals';
export const PUNISHMENT_APPEALS_CATEGORY_SLUG = 'punishment-appeals';

export const APPEAL_SUBCATEGORY_BY_PLATFORM = {
  discord: {
    id: 'sub_appeal_discord',
    slug: 'discord-punishment-appeal',
    name: 'Discord Punishment Appeal',
  },
  account: {
    id: 'sub_appeal_account',
    slug: 'maple-account-appeal',
    name: 'Maple Account Punishment Appeal',
  },
  support: null,
} as const;

export type PunishmentAppealIneligibilityCode =
  | 'SUPPORT_BLACKLIST'
  | 'DUPLICATE_APPEAL'
  | 'NOT_ACTIVE';

export interface PunishmentAppealEligibility {
  eligible: boolean;
  code: PunishmentAppealIneligibilityCode | null;
  reason: string | null;
  existingTicketId: string | null;
  existingTicketCode: string | null;
}

export interface PunishmentAppealSnapshot {
  id: string;
  punishmentCode: string;
  platform: 'discord' | 'account' | 'support';
  punishmentType: string;
  punishmentTypeLabel: string;
  offenseNumber: number;
  reasons: string[];
  reasonText: string;
  status: string;
  issuedAtIso: string;
  expiresAtIso: string | null;
  durationMinutes: number | null;
  issuedByHandle: string | null;
  targetMinecraftUsername: string | null;
  targetDiscordUsername: string | null;
}

const APPEAL_TYPE_LABELS: Record<string, string> = {
  warning: 'Warning',
  mute: 'Mute / Timeout',
  kick: 'Kick',
  temp_ban: 'Temporary Ban',
  perm_ban: 'Permanent Ban',
  block: 'Permanent Block',
  temp_block: 'Temporary Block',
  chat_block: 'In-Client Chat Block',
  blacklist: 'Temporary Blacklist',
};

const APPEAL_PLATFORM_LABELS: Record<string, string> = {
  discord: 'Discord',
  account: 'Maple Account',
  support: 'Support Center',
};

export function normalizeAppealPlatform(raw: string): 'discord' | 'account' | 'support' {
  if (raw === 'support') return 'support';
  if (raw === 'account' || raw === 'client' || raw === 'website') return 'account';
  return 'discord';
}

export function isSupportBlacklistPunishment(input: {
  platform: string;
  punishmentType: string;
}): boolean {
  const platform = normalizeAppealPlatform(input.platform);
  return platform === 'support' && input.punishmentType === 'blacklist';
}

export function evaluatePunishmentAppealEligibility(
  punishment: {
    platform: string;
    punishmentType: string;
    status: string;
  },
  existingOpenAppeal?: {id: string; ticketCode: string} | null,
): PunishmentAppealEligibility {
  if (isSupportBlacklistPunishment(punishment)) {
    return {
      eligible: false,
      code: 'SUPPORT_BLACKLIST',
      reason: 'Support Blacklist punishments cannot be appealed through the Support Center.',
      existingTicketId: null,
      existingTicketCode: null,
    };
  }

  if (existingOpenAppeal) {
    return {
      eligible: false,
      code: 'DUPLICATE_APPEAL',
      reason: `An appeal (${existingOpenAppeal.ticketCode}) is already open for this punishment.`,
      existingTicketId: existingOpenAppeal.id,
      existingTicketCode: existingOpenAppeal.ticketCode,
    };
  }

  if (punishment.status !== 'active') {
    const label =
      punishment.status === 'expired'
        ? 'This punishment has already expired and cannot be appealed.'
        : punishment.status === 'revoked'
          ? 'This punishment has already been revoked.'
          : punishment.status === 'appealed'
            ? 'This punishment has already been resolved by appeal.'
            : 'This punishment is not eligible for appeal.';
    return {
      eligible: false,
      code: 'NOT_ACTIVE',
      reason: label,
      existingTicketId: null,
      existingTicketCode: null,
    };
  }

  return {
    eligible: true,
    code: null,
    reason: null,
    existingTicketId: null,
    existingTicketCode: null,
  };
}

export function buildPunishmentAppealSuggestedSubject(punishment: {
  platform: string;
  punishmentType: string;
  punishmentCode: string;
}): string {
  const platform = normalizeAppealPlatform(punishment.platform);
  const platLabel = APPEAL_PLATFORM_LABELS[platform] ?? 'Maple';
  const typeLabel = APPEAL_TYPE_LABELS[punishment.punishmentType] ?? punishment.punishmentType;
  return `Appeal for ${platLabel} ${typeLabel} (${punishment.punishmentCode})`.slice(0, 140);
}

export function buildPunishmentAppealUrlPath(punishmentCode: string): string {
  const params = new URLSearchParams({
    category: PUNISHMENT_APPEALS_CATEGORY_SLUG,
    punishment: punishmentCode,
  });
  return `/requests/new?${params.toString()}`;
}

export function formatPunishmentTypeLabel(punishmentType: string): string {
  return APPEAL_TYPE_LABELS[punishmentType] ?? punishmentType.replace(/_/g, ' ');
}

export function formatPunishmentPlatformLabel(platform: string): string {
  return APPEAL_PLATFORM_LABELS[normalizeAppealPlatform(platform)] ?? 'Maple';
}
