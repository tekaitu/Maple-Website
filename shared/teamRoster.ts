import {
  countryCodeToFlagEmoji as isoCountryCodeToFlagEmoji,
  normalizeIsoCountryCode,
} from './countries.ts';
import {
  OFFICIAL_MAPLE_ICON_ASSETS,
  type OfficialMapleRoleIconKey,
} from './mapleIcons.ts';

export type TeamRoleKey =
  | 'founder'
  | 'owner'
  | 'manager'
  | 'admin'
  | 'developer'
  | 'qa'
  | 'staff'
  | 'agent'
  | 'artist'
  | 'creator'
  | 'partner';

export interface TeamRoleSpec {
  key: TeamRoleKey;
  label: string;
  singularLabel: string;
  iconRoleKey: OfficialMapleRoleIconKey;
  iconAssetPath: string;
  colorHex: string;
  order: number;
}

export const TEAM_ROLES: readonly TeamRoleSpec[] = [
  {
    key: 'founder',
    label: 'Founders',
    singularLabel: 'Founder',
    iconRoleKey: 'owner',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.administration,
    colorHex: '#EF4444',
    order: 0,
  },
  {
    key: 'owner',
    label: 'Owners',
    singularLabel: 'Owner',
    iconRoleKey: 'owner',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.administration,
    colorHex: '#EF4444',
    order: 10,
  },
  {
    key: 'manager',
    label: 'Managers',
    singularLabel: 'Manager',
    iconRoleKey: 'manager',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.administration,
    colorHex: '#EF4444',
    order: 20,
  },
  {
    key: 'admin',
    label: 'Admins',
    singularLabel: 'Admin',
    iconRoleKey: 'admin',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.administration,
    colorHex: '#EF4444',
    order: 30,
  },
  {
    key: 'developer',
    label: 'Developers',
    singularLabel: 'Developer',
    iconRoleKey: 'development',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.development,
    colorHex: '#3B82F6',
    order: 40,
  },
  {
    key: 'qa',
    label: 'QA Team',
    singularLabel: 'QA Tester',
    iconRoleKey: 'head',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.head,
    colorHex: '#EAB308',
    order: 50,
  },
  {
    key: 'staff',
    label: 'Staff',
    singularLabel: 'Staff',
    iconRoleKey: 'moderation',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.moderation,
    colorHex: '#06B6D4',
    order: 60,
  },
  {
    key: 'agent',
    label: 'Agents',
    singularLabel: 'Agent',
    iconRoleKey: 'moderation',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.moderation,
    colorHex: '#06B6D4',
    order: 70,
  },
  {
    key: 'artist',
    label: 'Artists',
    singularLabel: 'Artist',
    iconRoleKey: 'production',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.production,
    colorHex: '#22C55E',
    order: 80,
  },
  {
    key: 'creator',
    label: 'Creators',
    singularLabel: 'Creator',
    iconRoleKey: 'creator',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.creator,
    colorHex: '#A855F7',
    order: 90,
  },
  {
    key: 'partner',
    label: 'Partners',
    singularLabel: 'Partner',
    iconRoleKey: 'partner',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.partner,
    colorHex: '#D946EF',
    order: 100,
  },
] as const;

const TEAM_ROLE_MAP = new Map<TeamRoleKey, TeamRoleSpec>(
  TEAM_ROLES.map((spec) => [spec.key, spec]),
);

export function getTeamRoleSpec(roleKey: string | null | undefined): TeamRoleSpec {
  const clean = (roleKey ?? '').trim().toLowerCase() as TeamRoleKey;
  return TEAM_ROLE_MAP.get(clean) ?? TEAM_ROLE_MAP.get('staff')!;
}

export function isValidTeamRoleKey(raw: unknown): raw is TeamRoleKey {
  if (typeof raw !== 'string') return false;
  return TEAM_ROLE_MAP.has(raw.trim().toLowerCase() as TeamRoleKey);
}

export interface TeamMemberDto {
  id: string;
  userId?: string | null;
  displayName: string;
  minecraftUsername: string;
  minecraftUuid: string | null;
  roleKey: TeamRoleKey;
  title: string | null;
  countryCode: string | null;
  showCountryFlag?: boolean;
  socialUrl: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface TeamMemberInput {
  userId?: string | null;
  displayName: string;
  minecraftUsername: string;
  minecraftUuid?: string | null;
  roleKey: TeamRoleKey;
  title?: string | null;
  countryCode?: string | null;
  showCountryFlag?: boolean;
  socialUrl?: string | null;
  sortOrder?: number;
}

export interface ValidatedTeamMemberInput {
  userId?: string | null;
  displayName: string;
  minecraftUsername: string;
  minecraftUuid: string | null;
  roleKey: TeamRoleKey;
  title: string | null;
  countryCode: string | null;
  showCountryFlag: boolean;
  socialUrl: string | null;
  sortOrder: number;
}

export interface TeamRoleGroup {
  role: TeamRoleSpec;
  members: TeamMemberDto[];
}

export function normalizeTeamUuid(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase().replace(/-/g, '');
  if (!/^[0-9a-f]{32}$/.test(cleaned)) return null;
  return cleaned;
}

export function normalizeSafeExternalUrl(raw: unknown): {ok: true; url: string | null} | {ok: false; error: string} {
  if (raw === undefined || raw === null) return {ok: true, url: null};
  if (typeof raw !== 'string') return {ok: false, error: 'Social link must be a valid URL.'};
  const trimmed = raw.trim();
  if (!trimmed) return {ok: true, url: null};
  if (trimmed.length > 300) {
    return {ok: false, error: 'Social link must be 300 characters or fewer.'};
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {ok: false, error: 'Social link must be a valid https:// or http:// URL.'};
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {ok: false, error: 'Social link must start with https:// or http://.'};
  }
  if (parsed.username || parsed.password) {
    return {ok: false, error: 'Social link cannot contain embedded credentials.'};
  }
  return {ok: true, url: parsed.toString()};
}

export function normalizeCountryCode(raw: unknown): {ok: true; code: string | null} | {ok: false; error: string} {
  return normalizeIsoCountryCode(raw);
}

export function countryCodeToFlagEmoji(code: string | null | undefined): string | null {
  return isoCountryCodeToFlagEmoji(code);
}

export function detectSocialKind(url: string | null | undefined): 'x' | 'github' | 'discord' | 'link' | null {
  if (!url) return null;
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (host === 'x.com' || host.endsWith('.x.com') || host === 'twitter.com' || host.endsWith('.twitter.com')) {
      return 'x';
    }
    if (host === 'github.com' || host.endsWith('.github.com')) return 'github';
    if (host === 'discord.gg' || host === 'discord.com' || host.endsWith('.discord.com')) return 'discord';
    return 'link';
  } catch {
    return null;
  }
}

export function validateTeamMemberInput(
  raw: Record<string, unknown>,
): {ok: true; value: ValidatedTeamMemberInput} | {ok: false; error: string} {
  const displayName = typeof raw.displayName === 'string' ? raw.displayName.trim() : '';
  if (displayName.length < 1 || displayName.length > 40) {
    return {ok: false, error: 'Display name must be between 1 and 40 characters.'};
  }

  const minecraftUsername =
    typeof raw.minecraftUsername === 'string' ? raw.minecraftUsername.trim() : '';
  if (!/^[a-zA-Z0-9_]{1,16}$/.test(minecraftUsername)) {
    return {
      ok: false,
      error: 'Minecraft username must be 1–16 characters (letters, numbers, and underscores only).',
    };
  }

  const rawRole = typeof raw.roleKey === 'string' ? raw.roleKey.trim().toLowerCase() : '';
  if (!isValidTeamRoleKey(rawRole)) {
    return {ok: false, error: 'Select a valid team role.'};
  }

  let title: string | null = null;
  if (raw.title !== undefined && raw.title !== null && typeof raw.title === 'string') {
    const trimmedTitle = raw.title.trim();
    if (trimmedTitle.length > 60) {
      return {ok: false, error: 'Role title must be 60 characters or fewer.'};
    }
    title = trimmedTitle || null;
  }

  const country = normalizeCountryCode(raw.countryCode);
  if (!country.ok) return country;

  const social = normalizeSafeExternalUrl(raw.socialUrl);
  if (!social.ok) return social;

  let sortOrder = 0;
  if (raw.sortOrder !== undefined && raw.sortOrder !== null && raw.sortOrder !== '') {
    const num = Number(raw.sortOrder);
    if (!Number.isFinite(num) || !Number.isInteger(num) || num < 0 || num > 9999) {
      return {ok: false, error: 'Sort order must be a whole number between 0 and 9999.'};
    }
    sortOrder = num;
  }

  let minecraftUuid: string | null = null;
  if (raw.minecraftUuid !== undefined && raw.minecraftUuid !== null && raw.minecraftUuid !== '') {
    const normalized = normalizeTeamUuid(raw.minecraftUuid);
    if (!normalized) {
      return {ok: false, error: 'Minecraft UUID must be a valid 32-character hex UUID.'};
    }
    minecraftUuid = normalized;
  }

  const showCountryFlag =
    typeof raw.showCountryFlag === 'boolean'
      ? raw.showCountryFlag
      : raw.showCountryFlag === 1 || raw.showCountryFlag === '1' || raw.showCountryFlag === 'true'
        ? true
        : false;

  let userId: string | null | undefined = undefined;
  if (raw.userId !== undefined) {
    if (raw.userId === null || raw.userId === '') {
      userId = null;
    } else if (typeof raw.userId === 'string' && raw.userId.trim().length <= 120) {
      userId = raw.userId.trim();
    } else {
      return {ok: false, error: 'Invalid user ID link.'};
    }
  }

  return {
    ok: true,
    value: {
      ...(userId !== undefined ? {userId} : {}),
      displayName,
      minecraftUsername,
      minecraftUuid,
      roleKey: rawRole,
      title,
      countryCode: country.code,
      showCountryFlag,
      socialUrl: social.url,
      sortOrder,
    },
  };
}

export function groupTeamMembersByRole(members: readonly TeamMemberDto[]): TeamRoleGroup[] {
  const buckets = new Map<TeamRoleKey, TeamMemberDto[]>();
  for (const member of members) {
    const key = isValidTeamRoleKey(member.roleKey) ? member.roleKey : 'staff';
    const list = buckets.get(key) ?? [];
    list.push(member);
    buckets.set(key, list);
  }

  const groups: TeamRoleGroup[] = [];
  for (const role of TEAM_ROLES) {
    const list = buckets.get(role.key);
    if (!list || list.length === 0) continue;
    const sorted = [...list].sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      return a.displayName.localeCompare(b.displayName, undefined, {sensitivity: 'base'});
    });
    groups.push({role, members: sorted});
  }
  return groups;
}
