export type DiscordPanelPermissionRole = 'moderator' | 'staff' | 'admin';

export interface DiscordRoleDto {
  discordRoleId: string;
  guildId: string;
  name: string;
  colorInt: number;
  colorHex: string | null;
  iconHash: string | null;
  iconUrl: string | null;
  unicodeEmoji: string | null;
  position: number;
  hoist: boolean;
  managed: boolean;
  mentionable: boolean;
  permissionsBitfield: string | null;
  memberCount: number | null;
  isEveryone: boolean;
  mappedIdentityRoleId: string | null;
  mappedPanelRole: DiscordPanelPermissionRole | null;
  autoSyncEnabled: boolean;
  notes: string | null;
  missingOnLastSync: boolean;
  importedAt: string;
  lastSyncedAt: string;
  updatedAt: string;
}

export interface DiscordRoleStats {
  total: number;
  withIconOrEmoji: number;
  mapped: number;
  unmapped: number;
  hoisted: number;
  managed: number;
  missing: number;
}

export type DiscordRoleFilterKey =
  | 'all'
  | 'mapped'
  | 'unmapped'
  | 'has_icon'
  | 'hoisted'
  | 'managed';

export interface DiscordRoleMappingInput {
  mappedIdentityRoleId: string | null;
  mappedPanelRole: DiscordPanelPermissionRole | null;
  autoSyncEnabled: boolean;
  notes: string | null;
}

const DISCORD_SNOWFLAKE_RE = /^\d{15,22}$/;
const DISCORD_ICON_HASH_RE = /^[a-zA-Z0-9_]{8,64}$/;
const VALID_PANEL_ROLES = new Set<DiscordPanelPermissionRole>(['moderator', 'staff', 'admin']);

export function isValidDiscordSnowflake(value: unknown): value is string {
  return typeof value === 'string' && DISCORD_SNOWFLAKE_RE.test(value.trim());
}

export function discordIntColorToHex(colorInt: unknown): string | null {
  const num = Number(colorInt);
  if (!Number.isFinite(num) || num <= 0 || num > 0xffffff) {
    return null;
  }
  return `#${Math.trunc(num).toString(16).toUpperCase().padStart(6, '0')}`;
}

export function buildDiscordRoleIconUrl(
  roleId: string | null | undefined,
  iconHash: string | null | undefined,
): string | null {
  if (!roleId || !iconHash) return null;
  const cleanId = roleId.trim();
  const cleanHash = iconHash.trim();
  if (!DISCORD_SNOWFLAKE_RE.test(cleanId)) return null;
  if (!DISCORD_ICON_HASH_RE.test(cleanHash)) return null;
  return `https://cdn.discordapp.com/role-icons/${encodeURIComponent(cleanId)}/${encodeURIComponent(cleanHash)}.png?size=64`;
}

export function normalizeUnicodeEmoji(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!cleaned || cleaned.length > 32) return null;
  return cleaned;
}

export function sortDiscordRolesHierarchy(roles: readonly DiscordRoleDto[]): DiscordRoleDto[] {
  return [...roles].sort((a, b) => {
    if (a.isEveryone !== b.isEveryone) return a.isEveryone ? 1 : -1;
    if (a.position !== b.position) return b.position - a.position;
    try {
      const diff = BigInt(b.discordRoleId) - BigInt(a.discordRoleId);
      if (diff > 0n) return 1;
      if (diff < 0n) return -1;
      return 0;
    } catch {
      return a.name.localeCompare(b.name, undefined, {sensitivity: 'base'});
    }
  });
}

export function computeDiscordRoleStats(roles: readonly DiscordRoleDto[]): DiscordRoleStats {
  let withIconOrEmoji = 0;
  let mapped = 0;
  let hoisted = 0;
  let managed = 0;
  let missing = 0;
  for (const r of roles) {
    if (r.iconUrl || r.unicodeEmoji) withIconOrEmoji += 1;
    if (r.mappedIdentityRoleId || r.mappedPanelRole) mapped += 1;
    if (r.hoist) hoisted += 1;
    if (r.managed) managed += 1;
    if (r.missingOnLastSync) missing += 1;
  }
  return {
    total: roles.length,
    withIconOrEmoji,
    mapped,
    unmapped: roles.length - mapped,
    hoisted,
    managed,
    missing,
  };
}

export function filterDiscordRoles(
  roles: readonly DiscordRoleDto[],
  options: {search?: string; filter?: DiscordRoleFilterKey},
): DiscordRoleDto[] {
  const q = (options.search ?? '').trim().toLowerCase();
  const filter = options.filter ?? 'all';
  return roles.filter((role) => {
    if (filter === 'mapped' && !role.mappedIdentityRoleId && !role.mappedPanelRole) return false;
    if (filter === 'unmapped' && (role.mappedIdentityRoleId || role.mappedPanelRole)) return false;
    if (filter === 'has_icon' && !role.iconUrl && !role.unicodeEmoji) return false;
    if (filter === 'hoisted' && !role.hoist) return false;
    if (filter === 'managed' && !role.managed) return false;
    if (!q) return true;
    return (
      role.name.toLowerCase().includes(q) ||
      role.discordRoleId.toLowerCase().includes(q) ||
      (role.unicodeEmoji ?? '').toLowerCase().includes(q) ||
      (role.mappedIdentityRoleId ?? '').toLowerCase().includes(q) ||
      (role.mappedPanelRole ?? '').toLowerCase().includes(q)
    );
  });
}

export function validateDiscordRoleMappingInput(
  raw: Record<string, unknown>,
  allowedIdentityRoleIds: ReadonlySet<string>,
): {ok: true; value: DiscordRoleMappingInput} | {ok: false; error: string} {
  let mappedIdentityRoleId: string | null = null;
  if (raw.mappedIdentityRoleId !== undefined && raw.mappedIdentityRoleId !== null && raw.mappedIdentityRoleId !== '') {
    if (typeof raw.mappedIdentityRoleId !== 'string') {
      return {ok: false, error: 'Mapped Maple identity role must be a valid role ID.'};
    }
    const clean = raw.mappedIdentityRoleId.trim().toLowerCase();
    if (!allowedIdentityRoleIds.has(clean)) {
      return {ok: false, error: `Unknown Maple identity role "${clean}".`};
    }
    mappedIdentityRoleId = clean;
  }

  let mappedPanelRole: DiscordPanelPermissionRole | null = null;
  if (raw.mappedPanelRole !== undefined && raw.mappedPanelRole !== null && raw.mappedPanelRole !== '') {
    if (typeof raw.mappedPanelRole !== 'string') {
      return {ok: false, error: 'Mapped Staff Panel permission role must be moderator, staff, or admin.'};
    }
    const clean = raw.mappedPanelRole.trim().toLowerCase() as DiscordPanelPermissionRole;
    if (!VALID_PANEL_ROLES.has(clean)) {
      return {ok: false, error: 'Mapped Staff Panel permission role must be moderator, staff, or admin.'};
    }
    mappedPanelRole = clean;
  }

  const autoSyncEnabled = raw.autoSyncEnabled === true;

  let notes: string | null = null;
  if (raw.notes !== undefined && raw.notes !== null && raw.notes !== '') {
    if (typeof raw.notes !== 'string') {
      return {ok: false, error: 'Notes must be plain text.'};
    }
    const trimmed = raw.notes.trim();
    if (trimmed.length > 240) {
      return {ok: false, error: 'Notes must be 240 characters or fewer.'};
    }
    notes = trimmed || null;
  }

  return {
    ok: true,
    value: {
      mappedIdentityRoleId,
      mappedPanelRole,
      autoSyncEnabled,
      notes,
    },
  };
}

/**
 * Returns a readable display color for a role name against light or dark surfaces,
 * while keeping the original Discord hex intact for swatches and metadata.
 */
export function resolveAccessibleRoleColor(
  colorHex: string | null | undefined,
  theme: 'light' | 'dark',
): string | undefined {
  if (!colorHex) return undefined;
  const clean = colorHex.trim().toUpperCase();
  if (!/^#[0-9A-F]{6}$/.test(clean)) return undefined;
  const r = parseInt(clean.slice(1, 3), 16);
  const g = parseInt(clean.slice(3, 5), 16);
  const b = parseInt(clean.slice(5, 7), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  if (theme === 'dark' && luminance < 0.18) return undefined;
  if (theme === 'light' && luminance > 0.85) return undefined;
  return clean;
}

export type DiscordMaplePanelRole = 'player' | DiscordPanelPermissionRole;

export interface DiscordMemberRoleDto {
  discordRoleId: string;
  name: string;
  colorHex: string | null;
  iconUrl: string | null;
  unicodeEmoji: string | null;
  position: number;
  hoist: boolean;
  managed: boolean;
  isEveryone: boolean;
  mappedIdentityRoleId: string | null;
  mappedPanelRole: DiscordPanelPermissionRole | null;
  imported: boolean;
}

export interface DiscordMemberLinkedAccountDto {
  userId: string;
  handle: string;
  panelRole: DiscordMaplePanelRole;
  minecraftUuid: string | null;
  minecraftUsername: string | null;
  ownershipVerified: boolean;
  primaryIdentityRoleId: string | null;
  primaryIdentityRoleName: string | null;
  secondaryIdentityRoleIds: string[];
}

export interface DiscordMemberInspectionDto {
  discordUserId: string;
  username: string;
  globalName: string | null;
  nickname: string | null;
  displayName: string;
  avatarHash: string | null;
  avatarUrl: string;
  isBot: boolean;
  joinedAt: string | null;
  roleIds: string[];
  roles: DiscordMemberRoleDto[];
  missingRoleIds: string[];
  liveInspection: boolean;
  linkedAccount: DiscordMemberLinkedAccountDto | null;
}

export interface DiscordMemberRoleAssignmentInput {
  panelRole: DiscordMaplePanelRole;
  primaryIdentityRoleId: string | null;
  selectedDiscordRoleId: string | null;
  reason: string | null;
}

export type DiscordMemberSearchMode = 'id' | 'username' | 'linked';

const DISCORD_AVATAR_HASH_RE = /^(?:a_)?[a-zA-Z0-9_]{8,64}$/;
const VALID_MAPLE_PANEL_ROLES = new Set<DiscordMaplePanelRole>([
  'player',
  'moderator',
  'staff',
  'admin',
]);

export function buildDiscordAvatarUrl(
  userId: string | null | undefined,
  avatarHash: string | null | undefined,
  size = 128,
): string {
  const safeSize = Number.isFinite(size) && size >= 16 && size <= 512 ? Math.trunc(size) : 128;
  const cleanId = typeof userId === 'string' ? userId.trim() : '';
  const cleanHash = typeof avatarHash === 'string' ? avatarHash.trim() : '';
  if (DISCORD_SNOWFLAKE_RE.test(cleanId) && DISCORD_AVATAR_HASH_RE.test(cleanHash)) {
    const ext = cleanHash.startsWith('a_') ? 'gif' : 'png';
    return `https://cdn.discordapp.com/avatars/${encodeURIComponent(cleanId)}/${encodeURIComponent(cleanHash)}.${ext}?size=${safeSize}`;
  }
  if (DISCORD_SNOWFLAKE_RE.test(cleanId)) {
    try {
      const idx = Number((BigInt(cleanId) >> 22n) % 6n);
      return `https://cdn.discordapp.com/embed/avatars/${idx}.png`;
    } catch {
      return 'https://cdn.discordapp.com/embed/avatars/0.png';
    }
  }
  return 'https://cdn.discordapp.com/embed/avatars/0.png';
}

export function parseDiscordMemberSearchQuery(raw: unknown): {
  query: string;
  mode: DiscordMemberSearchMode;
} {
  if (typeof raw !== 'string') {
    return {query: '', mode: 'linked'};
  }
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .replace(/^@+/, '')
    .slice(0, 64);
  if (!cleaned) {
    return {query: '', mode: 'linked'};
  }
  if (DISCORD_SNOWFLAKE_RE.test(cleaned)) {
    return {query: cleaned, mode: 'id'};
  }
  return {query: cleaned, mode: 'username'};
}

export function sortDiscordMemberRolesHierarchy(
  roles: readonly DiscordMemberRoleDto[],
): DiscordMemberRoleDto[] {
  return [...roles].sort((a, b) => {
    if (a.isEveryone !== b.isEveryone) return a.isEveryone ? 1 : -1;
    if (a.imported !== b.imported) return a.imported ? -1 : 1;
    if (a.position !== b.position) return b.position - a.position;
    try {
      const diff = BigInt(b.discordRoleId) - BigInt(a.discordRoleId);
      if (diff > 0n) return 1;
      if (diff < 0n) return -1;
      return 0;
    } catch {
      return a.name.localeCompare(b.name, undefined, {sensitivity: 'base'});
    }
  });
}

export function filterDiscordMembersByRole(
  members: readonly DiscordMemberInspectionDto[],
  roleId: string | null | undefined,
): DiscordMemberInspectionDto[] {
  const cleanRoleId = typeof roleId === 'string' ? roleId.trim() : '';
  if (!cleanRoleId) return [...members];
  return members.filter(
    (m) =>
      m.roleIds.includes(cleanRoleId) ||
      m.roles.some((r) => r.discordRoleId === cleanRoleId),
  );
}

export function parseDiscordRetryAfterSeconds(headers: Headers | null | undefined): number {
  if (!headers) return 2;
  const raw = headers.get('retry-after') ?? headers.get('x-ratelimit-reset-after');
  if (raw === null || raw.trim() === '') return 2;
  const candidate = Number(raw);
  if (!Number.isFinite(candidate) || candidate < 0) return 2;
  return Math.min(60, Math.ceil(candidate));
}

export function validateDiscordMemberRoleAssignmentInput(
  raw: Record<string, unknown>,
  allowedIdentityRoleIds: ReadonlySet<string>,
): {ok: true; value: DiscordMemberRoleAssignmentInput} | {ok: false; error: string} {
  if (typeof raw.panelRole !== 'string') {
    return {
      ok: false,
      error: 'Select a valid Maple website role (player, moderator, staff, or admin).',
    };
  }
  const panelRole = raw.panelRole.trim().toLowerCase() as DiscordMaplePanelRole;
  if (!VALID_MAPLE_PANEL_ROLES.has(panelRole)) {
    return {
      ok: false,
      error: 'Maple website role must be player, moderator, staff, or admin.',
    };
  }

  let primaryIdentityRoleId: string | null = null;
  if (
    raw.primaryIdentityRoleId !== undefined &&
    raw.primaryIdentityRoleId !== null &&
    raw.primaryIdentityRoleId !== ''
  ) {
    if (typeof raw.primaryIdentityRoleId !== 'string') {
      return {ok: false, error: 'Maple identity role must be a valid role ID.'};
    }
    const clean = raw.primaryIdentityRoleId.trim().toLowerCase();
    if (!allowedIdentityRoleIds.has(clean)) {
      return {ok: false, error: `Unknown Maple identity role "${clean}".`};
    }
    primaryIdentityRoleId = clean;
  }

  let selectedDiscordRoleId: string | null = null;
  if (
    raw.selectedDiscordRoleId !== undefined &&
    raw.selectedDiscordRoleId !== null &&
    raw.selectedDiscordRoleId !== ''
  ) {
    if (!isValidDiscordSnowflake(raw.selectedDiscordRoleId)) {
      return {ok: false, error: 'Selected Discord role ID is invalid.'};
    }
    selectedDiscordRoleId = raw.selectedDiscordRoleId.trim();
  }

  let reason: string | null = null;
  if (raw.reason !== undefined && raw.reason !== null && raw.reason !== '') {
    if (typeof raw.reason !== 'string') {
      return {ok: false, error: 'Reason must be plain text.'};
    }
    const trimmed = raw.reason.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
    if (trimmed.length > 240) {
      return {ok: false, error: 'Reason must be 240 characters or fewer.'};
    }
    reason = trimmed || null;
  }

  return {
    ok: true,
    value: {
      panelRole,
      primaryIdentityRoleId,
      selectedDiscordRoleId,
      reason,
    },
  };
}

