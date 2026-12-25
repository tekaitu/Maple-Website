import {
  countryCodeToFlagEmoji as isoCountryCodeToFlagEmoji,
  normalizeIsoCountryCode,
} from './countries.ts';
import {
  OFFICIAL_MAPLE_ICON_ASSETS,
  type OfficialMapleRoleIconKey,
} from './mapleIcons.ts';

export type TeamDepartmentKey =
  | 'admin'
  | 'developer'
  | 'director'
  | 'supervision'
  | 'production';

export type TeamRoleKey =
  | 'founder'
  | 'owner'
  | 'manager'
  | 'client_developer'
  | 'web_developer'
  | 'creative_director'
  | 'department_head'
  | 'moderator'
  | 'helper'
  | 'qa'
  | 'artist'
  | 'translator';

export const TEAM_EMOTE_KEYS = [
  'wave',
  'cheer',
  'salute',
  'nod',
  'tilt',
  'shrug',
  'dance',
  'dab',
  'jump',
  'bow',
  'spin',
  'clap',
  'flex',
  'peace',
  'think',
] as const;

export type TeamEmoteKey = (typeof TEAM_EMOTE_KEYS)[number];
export type TeamEmotePreference = 'auto' | 'none' | TeamEmoteKey;

export interface TeamEmoteOptionSpec {
  key: TeamEmotePreference;
  label: string;
}

export const TEAM_EMOTE_OPTIONS: readonly TeamEmoteOptionSpec[] = [
  {key: 'auto', label: 'Random (All)'},
  {key: 'wave', label: 'Wave'},
  {key: 'cheer', label: 'Cheer'},
  {key: 'salute', label: 'Salute'},
  {key: 'nod', label: 'Nod'},
  {key: 'tilt', label: 'Head Tilt'},
  {key: 'shrug', label: 'Shrug'},
  {key: 'dance', label: 'Dance'},
  {key: 'dab', label: 'Dab'},
  {key: 'jump', label: 'Jump'},
  {key: 'bow', label: 'Bow'},
  {key: 'spin', label: 'Spin'},
  {key: 'clap', label: 'Clap'},
  {key: 'flex', label: 'Flex'},
  {key: 'peace', label: 'Peace'},
  {key: 'think', label: 'Think'},
  {key: 'none', label: 'Idle Only'},
] as const;

const TEAM_EMOTE_PREFERENCE_MAP = new Map<TeamEmotePreference, TeamEmoteOptionSpec>(
  TEAM_EMOTE_OPTIONS.map((opt) => [opt.key, opt]),
);

export function isValidTeamEmotePreference(raw: unknown): raw is TeamEmotePreference {
  if (typeof raw !== 'string') return false;
  return TEAM_EMOTE_PREFERENCE_MAP.has(raw.trim().toLowerCase() as TeamEmotePreference);
}

export function normalizeTeamEmotePreference(raw: unknown): TeamEmotePreference {
  if (typeof raw !== 'string') return 'auto';
  const clean = raw.trim().toLowerCase() as TeamEmotePreference;
  return TEAM_EMOTE_PREFERENCE_MAP.has(clean) ? clean : 'auto';
}

export function getTeamEmoteLabel(raw: string | null | undefined): string {
  const key = normalizeTeamEmotePreference(raw);
  return TEAM_EMOTE_PREFERENCE_MAP.get(key)?.label ?? 'Random (All)';
}

export interface TeamDepartmentSpec {
  key: TeamDepartmentKey;
  label: string;
  iconRoleKey: OfficialMapleRoleIconKey;
  iconAssetPath: string;
  colorHex: string;
  order: number;
}

export interface TeamRoleSpec {
  key: TeamRoleKey;
  departmentKey: TeamDepartmentKey;
  departmentLabel: string;
  label: string;
  singularLabel: string;
  iconRoleKey: OfficialMapleRoleIconKey;
  iconAssetPath: string;
  colorHex: string;
  order: number;
}

export const TEAM_DEPARTMENTS: readonly TeamDepartmentSpec[] = [
  {
    key: 'admin',
    label: 'Admin',
    iconRoleKey: 'admin',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.administration,
    colorHex: '#EF4444',
    order: 0,
  },
  {
    key: 'developer',
    label: 'Developer',
    iconRoleKey: 'development',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.development,
    colorHex: '#3B82F6',
    order: 10,
  },
  {
    key: 'director',
    label: 'Director',
    iconRoleKey: 'head',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.head,
    colorHex: '#EAB308',
    order: 20,
  },
  {
    key: 'supervision',
    label: 'Supervision',
    iconRoleKey: 'moderation',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.moderation,
    colorHex: '#06B6D4',
    order: 30,
  },
  {
    key: 'production',
    label: 'Production',
    iconRoleKey: 'production',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.production,
    colorHex: '#22C55E',
    order: 40,
  },
] as const;

export const TEAM_ROLES: readonly TeamRoleSpec[] = [
  // Admin (@Administration)
  {
    key: 'founder',
    departmentKey: 'admin',
    departmentLabel: 'Admin',
    label: 'Founder',
    singularLabel: 'Founder',
    iconRoleKey: 'owner',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.administration,
    colorHex: '#EF4444',
    order: 0,
  },
  {
    key: 'owner',
    departmentKey: 'admin',
    departmentLabel: 'Admin',
    label: 'Owner',
    singularLabel: 'Owner',
    iconRoleKey: 'owner',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.administration,
    colorHex: '#EF4444',
    order: 10,
  },
  {
    key: 'manager',
    departmentKey: 'admin',
    departmentLabel: 'Admin',
    label: 'Manager',
    singularLabel: 'Manager',
    iconRoleKey: 'manager',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.administration,
    colorHex: '#EF4444',
    order: 20,
  },

  // Developer (@Development)
  {
    key: 'client_developer',
    departmentKey: 'developer',
    departmentLabel: 'Developer',
    label: 'Client Developer',
    singularLabel: 'Client Developer',
    iconRoleKey: 'development',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.development,
    colorHex: '#3B82F6',
    order: 30,
  },
  {
    key: 'web_developer',
    departmentKey: 'developer',
    departmentLabel: 'Developer',
    label: 'Web Developer',
    singularLabel: 'Web Developer',
    iconRoleKey: 'development',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.development,
    colorHex: '#3B82F6',
    order: 40,
  },

  // Director (@Department Head)
  {
    key: 'creative_director',
    departmentKey: 'director',
    departmentLabel: 'Director',
    label: 'Creative Director',
    singularLabel: 'Creative Director',
    iconRoleKey: 'head',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.head,
    colorHex: '#EAB308',
    order: 50,
  },
  {
    key: 'department_head',
    departmentKey: 'director',
    departmentLabel: 'Director',
    label: 'Department Head',
    singularLabel: 'Department Head',
    iconRoleKey: 'head',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.head,
    colorHex: '#EAB308',
    order: 60,
  },

  // Supervision (@Supervision Department)
  {
    key: 'moderator',
    departmentKey: 'supervision',
    departmentLabel: 'Supervision',
    label: 'Moderator',
    singularLabel: 'Moderator',
    iconRoleKey: 'moderation',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.moderation,
    colorHex: '#06B6D4',
    order: 70,
  },
  {
    key: 'helper',
    departmentKey: 'supervision',
    departmentLabel: 'Supervision',
    label: 'Helper',
    singularLabel: 'Helper',
    iconRoleKey: 'moderation',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.moderation,
    colorHex: '#06B6D4',
    order: 80,
  },

  // Production (@Production Department)
  {
    key: 'qa',
    departmentKey: 'production',
    departmentLabel: 'Production',
    label: 'QA Team',
    singularLabel: 'QA Team',
    iconRoleKey: 'production',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.production,
    colorHex: '#22C55E',
    order: 90,
  },
  {
    key: 'artist',
    departmentKey: 'production',
    departmentLabel: 'Production',
    label: 'Artist',
    singularLabel: 'Artist',
    iconRoleKey: 'production',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.production,
    colorHex: '#22C55E',
    order: 100,
  },
  {
    key: 'translator',
    departmentKey: 'production',
    departmentLabel: 'Production',
    label: 'Translator',
    singularLabel: 'Translator',
    iconRoleKey: 'production',
    iconAssetPath: OFFICIAL_MAPLE_ICON_ASSETS.production,
    colorHex: '#22C55E',
    order: 110,
  },
] as const;

const TEAM_DEPARTMENT_MAP = new Map<TeamDepartmentKey, TeamDepartmentSpec>(
  TEAM_DEPARTMENTS.map((dept) => [dept.key, dept]),
);

const TEAM_ROLE_MAP = new Map<TeamRoleKey, TeamRoleSpec>(
  TEAM_ROLES.map((spec) => [spec.key, spec]),
);

// Preserve backwards compatibility for any older stored role_key values in existing databases
const LEGACY_TEAM_ROLE_ALIASES: Record<string, TeamRoleKey> = {
  admin: 'manager',
  developer: 'client_developer',
  staff: 'moderator',
  agent: 'helper',
  creator: 'creative_director',
  partner: 'department_head',
};

export function getTeamDepartmentSpec(deptKey: string | null | undefined): TeamDepartmentSpec {
  const clean = (deptKey ?? '').trim().toLowerCase() as TeamDepartmentKey;
  return TEAM_DEPARTMENT_MAP.get(clean) ?? TEAM_DEPARTMENT_MAP.get('supervision')!;
}

export function getTeamRoleSpec(roleKey: string | null | undefined): TeamRoleSpec {
  const clean = (roleKey ?? '').trim().toLowerCase();
  const resolved = (TEAM_ROLE_MAP.has(clean as TeamRoleKey)
    ? clean
    : LEGACY_TEAM_ROLE_ALIASES[clean]) as TeamRoleKey | undefined;
  return (resolved ? TEAM_ROLE_MAP.get(resolved) : undefined) ?? TEAM_ROLE_MAP.get('moderator')!;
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
  emoteKey?: TeamEmotePreference;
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
  emoteKey?: TeamEmotePreference;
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
  emoteKey: TeamEmotePreference;
}

export interface TeamRoleGroup {
  role: TeamRoleSpec;
  members: TeamMemberDto[];
}

export interface TeamDepartmentGroup {
  department: TeamDepartmentSpec;
  members: TeamMemberDto[];
  roles: TeamRoleGroup[];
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

  let emoteKey: TeamEmotePreference = 'auto';
  if (raw.emoteKey !== undefined && raw.emoteKey !== null && raw.emoteKey !== '') {
    if (!isValidTeamEmotePreference(raw.emoteKey)) {
      return {ok: false, error: 'Select a valid emote option.'};
    }
    emoteKey = normalizeTeamEmotePreference(raw.emoteKey);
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
      emoteKey,
    },
  };
}

export function groupTeamMembersByRole(members: readonly TeamMemberDto[]): TeamRoleGroup[] {
  const buckets = new Map<TeamRoleKey, TeamMemberDto[]>();
  for (const member of members) {
    const key = getTeamRoleSpec(member.roleKey).key;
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

export function groupTeamMembersByDepartment(
  members: readonly TeamMemberDto[],
): TeamDepartmentGroup[] {
  const roleGroups = groupTeamMembersByRole(members);
  const byDept = new Map<TeamDepartmentKey, TeamRoleGroup[]>();

  for (const group of roleGroups) {
    const list = byDept.get(group.role.departmentKey) ?? [];
    list.push(group);
    byDept.set(group.role.departmentKey, list);
  }

  const departments: TeamDepartmentGroup[] = [];
  for (const department of TEAM_DEPARTMENTS) {
    const deptRoles = byDept.get(department.key);
    if (!deptRoles || deptRoles.length === 0) continue;
    const deptMembers = deptRoles.flatMap((g) => g.members);
    departments.push({department, members: deptMembers, roles: deptRoles});
  }
  return departments;
}
