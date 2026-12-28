export type OfficialMapleRoleIconKey =
  | 'owner'
  | 'manager'
  | 'admin'
  | 'development'
  | 'head'
  | 'moderation'
  | 'production'
  | 'creator'
  | 'partner'
  | 'booster'
  | 'player';

export type MapleBadgeAssociationType = 'partner_server' | 'event';

export type AllowedBadgeCategory =
  | 'partner'
  | 'event'
  | 'special'
  | 'creator'
  | 'community'
  | 'purchasable'
  | 'earned';

export const BADGE_ALLOWED_CATEGORIES: readonly AllowedBadgeCategory[] = [
  'partner',
  'event',
  'special',
  'creator',
  'community',
  'purchasable',
  'earned',
] as const;

export const LEGACY_SYNTHETIC_ROLE_BADGE_IDS = [
  'owner',
  'manager',
  'admin',
  'developer',
  'maple_team',
  'creator_partner',
  'server_partner',
  'maple_plus',
] as const;

export const OFFICIAL_MAPLE_ICON_ASSETS = {
  administration: '/assets/aistudio/image_8_547653ac.png',
  development: '/assets/aistudio/development_leaf_277.png',
  head: '/assets/aistudio/image_19_3fe4df5e.png',
  moderation: '/assets/aistudio/image_14_c532ebdf.png',
  production: '/assets/aistudio/image_20_11624ea4.png',
  creator: '/assets/aistudio/image_58_59d24a94.png',
  partner: '/assets/aistudio/image_59_5fa281ef.png',
  booster: '/assets/aistudio/image_61_af0f3e6c.png',
  maple_plus: '/assets/aistudio/image_60_95b7d123.png',
  regular_user: '/assets/aistudio/image_63_1b9dad53.png',
} as const;

export interface OfficialMapleIconSpec {
  roleId: OfficialMapleRoleIconKey | 'maple_plus';
  label: string;
  assetPath: string;
  colorHex: string;
  colorName: string;
}

export const MAPLE_ICON_SPECS: Record<OfficialMapleRoleIconKey | 'maple_plus', OfficialMapleIconSpec> = {
  owner: {
    roleId: 'owner',
    label: 'Owner',
    assetPath: OFFICIAL_MAPLE_ICON_ASSETS.administration,
    colorHex: '#EF4444',
    colorName: 'Red',
  },
  manager: {
    roleId: 'manager',
    label: 'Manager',
    assetPath: OFFICIAL_MAPLE_ICON_ASSETS.administration,
    colorHex: '#EF4444',
    colorName: 'Red',
  },
  admin: {
    roleId: 'admin',
    label: 'Admin',
    assetPath: OFFICIAL_MAPLE_ICON_ASSETS.administration,
    colorHex: '#EF4444',
    colorName: 'Red',
  },
  development: {
    roleId: 'development',
    label: 'Development',
    assetPath: OFFICIAL_MAPLE_ICON_ASSETS.development,
    colorHex: '#3B82F6',
    colorName: 'Blue',
  },
  head: {
    roleId: 'head',
    label: 'Head',
    assetPath: OFFICIAL_MAPLE_ICON_ASSETS.head,
    colorHex: '#EAB308',
    colorName: 'Yellow',
  },
  moderation: {
    roleId: 'moderation',
    label: 'Moderation',
    assetPath: OFFICIAL_MAPLE_ICON_ASSETS.moderation,
    colorHex: '#06B6D4',
    colorName: 'Cyan',
  },
  production: {
    roleId: 'production',
    label: 'Production',
    assetPath: OFFICIAL_MAPLE_ICON_ASSETS.production,
    colorHex: '#22C55E',
    colorName: 'Green',
  },
  creator: {
    roleId: 'creator',
    label: 'Creator',
    assetPath: OFFICIAL_MAPLE_ICON_ASSETS.creator,
    colorHex: '#A855F7',
    colorName: 'Purple',
  },
  partner: {
    roleId: 'partner',
    label: 'Partner',
    assetPath: OFFICIAL_MAPLE_ICON_ASSETS.partner,
    colorHex: '#D946EF',
    colorName: 'Magenta',
  },
  booster: {
    roleId: 'booster',
    label: 'Booster',
    assetPath: OFFICIAL_MAPLE_ICON_ASSETS.booster,
    colorHex: '#EC4899',
    colorName: 'Pink',
  },
  maple_plus: {
    roleId: 'maple_plus',
    label: '+Maple',
    assetPath: OFFICIAL_MAPLE_ICON_ASSETS.maple_plus,
    colorHex: '#EAB308',
    colorName: 'Gold',
  },
  player: {
    roleId: 'player',
    label: 'Regular User',
    assetPath: OFFICIAL_MAPLE_ICON_ASSETS.regular_user,
    colorHex: '#F4F4F5',
    colorName: 'Silver',
  },
};

export interface ResolvedMapleIcon {
  roleId: string;
  label: string;
  assetPath: string;
  colorHex: string;
  colorName: string;
  source: 'primary_role' | 'maple_plus' | 'default';
}

export function getOfficialMapleIconPathForRole(roleId: string | null | undefined): string {
  const clean = (roleId ?? 'player').trim().toLowerCase();
  if (clean in MAPLE_ICON_SPECS) {
    return MAPLE_ICON_SPECS[clean as OfficialMapleRoleIconKey | 'maple_plus'].assetPath;
  }
  return OFFICIAL_MAPLE_ICON_ASSETS.regular_user;
}

/**
 * Resolves the mandatory pre-username Official Maple Icon PNG.
 * Primary Role always wins over +Maple and never gets overridden by secondary roles.
 * +Maple Gold only activates when Primary Role is "player" (or unset).
 */
export function resolveOfficialMapleIcon(input: {
  primaryRoleId?: string | null;
  colorHex?: string | null;
  isMaplePlus?: boolean | null;
  source?: 'primary_role' | 'maple_plus' | 'default' | null;
  iconAssetPath?: string | null;
} = {}): ResolvedMapleIcon {
  const rawRole = input.primaryRoleId?.trim().toLowerCase() ?? '';
  if (rawRole && rawRole !== 'player' && rawRole !== 'maple_plus' && rawRole in MAPLE_ICON_SPECS) {
    const spec = MAPLE_ICON_SPECS[rawRole as OfficialMapleRoleIconKey];
    return {
      roleId: spec.roleId,
      label: spec.label,
      assetPath: spec.assetPath,
      colorHex: spec.colorHex,
      colorName: spec.colorName,
      source: 'primary_role',
    };
  }

  if (input.source === 'maple_plus' || (Boolean(input.isMaplePlus) && (!rawRole || rawRole === 'player'))) {
    const plus = MAPLE_ICON_SPECS.maple_plus;
    return {
      roleId: 'player',
      label: '+Maple',
      assetPath: plus.assetPath,
      colorHex: plus.colorHex,
      colorName: plus.colorName,
      source: 'maple_plus',
    };
  }

  // Safe explicit official asset override if supplied cleanly
  if (
    input.iconAssetPath &&
    (Object.values(OFFICIAL_MAPLE_ICON_ASSETS) as readonly string[]).includes(input.iconAssetPath.trim())
  ) {
    const cleanPath = input.iconAssetPath.trim();
    const matched = Object.values(MAPLE_ICON_SPECS).find((s) => s.assetPath === cleanPath);
    if (matched) {
      return {
        roleId: matched.roleId === 'maple_plus' ? 'player' : matched.roleId,
        label: matched.label,
        assetPath: matched.assetPath,
        colorHex: matched.colorHex,
        colorName: matched.colorName,
        source:
          matched.roleId === 'maple_plus'
            ? 'maple_plus'
            : matched.roleId === 'player'
              ? 'default'
              : 'primary_role',
      };
    }
  }

  // Match by colorHex only as fallback for callers with legacy shape
  const hex = input.colorHex?.trim().toUpperCase();
  if (hex) {
    if (hex === '#EF4444') return {...MAPLE_ICON_SPECS.admin, source: 'primary_role'};
    if (hex === '#3B82F6') return {...MAPLE_ICON_SPECS.development, source: 'primary_role'};
    if (hex === '#06B6D4') return {...MAPLE_ICON_SPECS.moderation, source: 'primary_role'};
    if (hex === '#22C55E') return {...MAPLE_ICON_SPECS.production, source: 'primary_role'};
    if (hex === '#A855F7') return {...MAPLE_ICON_SPECS.creator, source: 'primary_role'};
    if (hex === '#D946EF') return {...MAPLE_ICON_SPECS.partner, source: 'primary_role'};
    if (hex === '#EC4899' || hex === '#F472B6') return {...MAPLE_ICON_SPECS.booster, source: 'primary_role'};
    if (hex === '#EAB308') {
      if (input.source === 'primary_role') {
        return {...MAPLE_ICON_SPECS.head, source: 'primary_role'};
      }
      return {
        roleId: 'player',
        label: '+Maple',
        assetPath: MAPLE_ICON_SPECS.maple_plus.assetPath,
        colorHex: '#EAB308',
        colorName: 'Gold',
        source: 'maple_plus',
      };
    }
  }

  const def = MAPLE_ICON_SPECS.player;
  return {
    roleId: 'player',
    label: def.label,
    assetPath: def.assetPath,
    colorHex: def.colorHex,
    colorName: def.colorName,
    source: 'default',
  };
}

const OFFICIAL_ICON_FILENAME_FRAGMENTS = [
  'Administration_2de08661.png',
  'Developement_640050af.png',
  'Head_e21a74e2.png',
  'Moderation_b18e433e.png',
  'Production_9da0fc9e.png',
  'Creator_71e9543f.png',
  'Partner_c781c951.png',
  'Booster_5330eb9d.png',
  'Maple__56d156cb.png',
  'Regular_User_541ec906.png',
  'image_7_592b277a.png',
  'development_leaf_277.png',
  'image_64_3ddd22b0.png',
  'image_63_1b9dad53.png',
  'image_62_b179fc5b.png',
  'image_61_af0f3e6c.png',
  'image_60_95b7d123.png',
  'image_59_5fa281ef.png',
  'image_58_59d24a94.png',
  'image_57_ba59ae9d.png',
  'image_21_58f67411.png',
  'image_20_11624ea4.png',
  'image_19_3fe4df5e.png',
  'image_14_c532ebdf.png',
  'image_8_547653ac.png',
];

export function isLegacyForbiddenBadgeAssetUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl) return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('data:image/svg')) return true;
  if (lower.endsWith('.svg')) return true;
  return OFFICIAL_ICON_FILENAME_FRAGMENTS.some((frag) =>
    lower.includes(frag.toLowerCase()),
  );
}

const MAX_BADGE_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB

function normalizeImageMime(rawMime: string): 'image/png' | 'image/webp' | 'image/jpeg' | 'image/gif' | null {
  const lower = rawMime.toLowerCase();
  if (lower === 'image/png') return 'image/png';
  if (lower === 'image/webp') return 'image/webp';
  if (lower === 'image/jpeg' || lower === 'image/jpg') return 'image/jpeg';
  if (lower === 'image/gif') return 'image/gif';
  return null;
}

function base64ToBytes(b64: string): Uint8Array | null {
  try {
    if (typeof Buffer !== 'undefined') {
      return new Uint8Array(Buffer.from(b64, 'base64'));
    }
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      arr[i] = bin.charCodeAt(i);
    }
    return arr;
  } catch {
    return null;
  }
}

function matchesImageMagicBytes(mime: 'image/png' | 'image/webp' | 'image/jpeg' | 'image/gif', bytes: Uint8Array): boolean {
  if (bytes.length < 8) return false;
  if (mime === 'image/png') {
    return (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (mime === 'image/jpeg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mime === 'image/gif') {
    return bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38;
  }
  if (mime === 'image/webp') {
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  return false;
}

export function validateUploadedBadgeImageDataUri(raw: string | null | undefined):
  | {ok: true; mimeType: 'image/png' | 'image/webp' | 'image/jpeg' | 'image/gif'; normalizedDataUri: string; byteLength: number}
  | {ok: false; error: string} {
  if (!raw || typeof raw !== 'string') {
    return {ok: false, error: 'Upload a custom badge image file (PNG, WEBP, JPEG, or GIF).'};
  }
  const trimmed = raw.trim();
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i.exec(trimmed);
  if (!match) {
    return {
      ok: false,
      error: 'Badge image must be a valid base64-encoded PNG, WEBP, JPEG, or GIF image upload.',
    };
  }
  const mime = normalizeImageMime(match[1]);
  if (!mime) {
    return {
      ok: false,
      error: 'Only PNG, WEBP, JPEG, or GIF raster badge image uploads are supported (SVG is not allowed).',
    };
  }
  const b64 = match[2];
  if (b64.length === 0) {
    return {ok: false, error: 'Uploaded badge image is empty.'};
  }
  const bytes = base64ToBytes(b64);
  if (!bytes || bytes.byteLength === 0) {
    return {ok: false, error: 'Unable to decode uploaded badge image.'};
  }
  if (bytes.byteLength > MAX_BADGE_IMAGE_BYTES) {
    return {ok: false, error: 'Badge image upload must be 2 MB or smaller.'};
  }
  if (!matchesImageMagicBytes(mime, bytes)) {
    return {ok: false, error: 'Uploaded file header does not match its declared image format.'};
  }
  return {
    ok: true,
    mimeType: mime,
    normalizedDataUri: `data:${mime};base64,${b64}`,
    byteLength: bytes.byteLength,
  };
}

export function validateBadgeAssociationInput(input: {
  associationType?: unknown;
  associatedPartnerId?: unknown;
  eventName?: unknown;
}):
  | {
      ok: true;
      associationType: MapleBadgeAssociationType;
      associatedPartnerId: string | null;
      eventName: string | null;
    }
  | {ok: false; error: string} {
  const assocType =
    input.associationType === 'partner_server' || input.associationType === 'event'
      ? input.associationType
      : typeof input.associatedPartnerId === 'string' && input.associatedPartnerId.trim().length > 0
        ? 'partner_server'
        : 'event';

  if (assocType === 'partner_server') {
    const partnerId =
      typeof input.associatedPartnerId === 'string' ? input.associatedPartnerId.trim().slice(0, 80) : '';
    if (!partnerId) {
      return {
        ok: false,
        error: 'Partner Server association requires selecting a Partner Server.',
      };
    }
    return {
      ok: true,
      associationType: 'partner_server',
      associatedPartnerId: partnerId,
      eventName: null,
    };
  }

  const eventName =
    typeof input.eventName === 'string' ? input.eventName.trim().slice(0, 100) : '';
  if (eventName.length < 2) {
    return {
      ok: false,
      error: 'Event / Campaign association requires an Event Name (at least 2 characters).',
    };
  }
  return {
    ok: true,
    associationType: 'event',
    associatedPartnerId: null,
    eventName,
  };
}

export function validateBadgeCampaignDeadline(raw: unknown):
  | {ok: true; deadlineIso: string | null}
  | {ok: false; error: string} {
  if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) {
    return {ok: true, deadlineIso: null};
  }
  if (typeof raw !== 'string') {
    return {ok: false, error: 'Invalid campaign deadline timestamp.'};
  }
  const ms = Date.parse(raw.trim());
  if (!Number.isFinite(ms)) {
    return {ok: false, error: 'Campaign deadline must be a valid date/time.'};
  }
  return {ok: true, deadlineIso: new Date(ms).toISOString()};
}
