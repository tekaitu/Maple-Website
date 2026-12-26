export type AnnouncementSeverity = 'info' | 'update' | 'warning' | 'event';

export interface CommunityAnnouncementDto {
  id: string;
  title: string;
  body: string;
  severity: AnnouncementSeverity;
  linkLabel: string | null;
  linkUrl: string | null;
  isActive: boolean;
  expiresAt: string | null;
  createdByUserId: string | null;
  createdByHandle: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ValidatedAnnouncementInput {
  title: string;
  body: string;
  severity: AnnouncementSeverity;
  linkLabel: string | null;
  linkUrl: string | null;
  isActive: boolean;
  expiresAt: string | null;
}

export interface AnnouncementValidationResult {
  ok: boolean;
  error?: string;
  data?: ValidatedAnnouncementInput;
}

export const ANNOUNCEMENT_SEVERITIES: ReadonlyArray<{
  value: AnnouncementSeverity;
  label: string;
  description: string;
}> = [
  {value: 'info', label: 'Info', description: 'General news & announcements'},
  {value: 'update', label: 'Update', description: 'Client, store, or patch updates'},
  {value: 'event', label: 'Event', description: 'Community events & drops'},
  {value: 'warning', label: 'Alert', description: 'Maintenance or urgent notices'},
];

const ALLOWED_SEVERITIES = new Set<AnnouncementSeverity>([
  'info',
  'update',
  'warning',
  'event',
]);

export const MAX_ANNOUNCEMENT_TITLE_LENGTH = 100;
export const MAX_ANNOUNCEMENT_BODY_LENGTH = 600;
export const MAX_ANNOUNCEMENT_LINK_LABEL_LENGTH = 48;
export const MAX_ANNOUNCEMENT_LINK_URL_LENGTH = 300;

export function normalizeAnnouncementSeverity(raw: unknown): AnnouncementSeverity {
  if (typeof raw !== 'string') return 'info';
  const lowered = raw.trim().toLowerCase() as AnnouncementSeverity;
  return ALLOWED_SEVERITIES.has(lowered) ? lowered : 'info';
}

/**
 * Allows only safe http(s) URLs or single-slash site-relative paths.
 * Rejects javascript:, data:, vbscript:, protocol-relative //evil.com, etc.
 */
export function isSafeAnnouncementUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_ANNOUNCEMENT_LINK_URL_LENGTH) return false;
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return false;

  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//');
  }

  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function isExternalAnnouncementUrl(raw: string | null | undefined): boolean {
  if (!raw) return false;
  return /^https?:\/\//i.test(raw.trim());
}

export function isAnnouncementActiveAt(
  announcement: Pick<CommunityAnnouncementDto, 'isActive' | 'expiresAt'>,
  nowMs: number = Date.now(),
): boolean {
  if (!announcement.isActive) return false;
  if (!announcement.expiresAt) return true;
  const expiresMs = Date.parse(announcement.expiresAt);
  if (!Number.isFinite(expiresMs)) return true;
  return expiresMs > nowMs;
}

export function getUnreadAnnouncementIds(
  activeAnnouncements: ReadonlyArray<Pick<CommunityAnnouncementDto, 'id'>>,
  readIds: ReadonlySet<string>,
): string[] {
  const unread: string[] = [];
  for (const item of activeAnnouncements) {
    if (item.id && !readIds.has(item.id)) {
      unread.push(item.id);
    }
  }
  return unread;
}

export function formatAnnouncementExpiry(
  expiresAt: string | null | undefined,
  nowMs: number = Date.now(),
): string | null {
  if (!expiresAt) return null;
  const expiresMs = Date.parse(expiresAt);
  if (!Number.isFinite(expiresMs)) return null;
  const diffMs = expiresMs - nowMs;
  if (diffMs <= 0) return 'Expired';
  const hours = Math.ceil(diffMs / 3_600_000);
  if (hours < 24) {
    return `Ends in ${hours}h`;
  }
  const days = Math.ceil(diffMs / 86_400_000);
  return `Ends in ${days} ${days === 1 ? 'day' : 'days'}`;
}

export function validateAnnouncementInput(raw: unknown): AnnouncementValidationResult {
  if (!raw || typeof raw !== 'object') {
    return {ok: false, error: 'Invalid announcement payload.'};
  }
  const input = raw as Record<string, unknown>;

  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title) {
    return {ok: false, error: 'Title is required.'};
  }
  if (title.length > MAX_ANNOUNCEMENT_TITLE_LENGTH) {
    return {
      ok: false,
      error: `Title must be ${MAX_ANNOUNCEMENT_TITLE_LENGTH} characters or fewer.`,
    };
  }

  const body = typeof input.body === 'string' ? input.body.trim() : '';
  if (!body) {
    return {ok: false, error: 'Message body is required.'};
  }
  if (body.length > MAX_ANNOUNCEMENT_BODY_LENGTH) {
    return {
      ok: false,
      error: `Message must be ${MAX_ANNOUNCEMENT_BODY_LENGTH} characters or fewer.`,
    };
  }

  const severityRaw = typeof input.severity === 'string' ? input.severity.trim().toLowerCase() : 'info';
  if (!ALLOWED_SEVERITIES.has(severityRaw as AnnouncementSeverity)) {
    return {ok: false, error: 'Choose a valid notification type (info, update, event, or alert).'};
  }
  const severity = severityRaw as AnnouncementSeverity;

  const rawLinkUrl = typeof input.linkUrl === 'string' ? input.linkUrl.trim() : '';
  const rawLinkLabel = typeof input.linkLabel === 'string' ? input.linkLabel.trim() : '';

  let linkUrl: string | null = null;
  let linkLabel: string | null = null;

  if (rawLinkUrl) {
    if (!isSafeAnnouncementUrl(rawLinkUrl)) {
      return {
        ok: false,
        error: 'Button link must start with https://, http://, or / (relative path).',
      };
    }
    linkUrl = rawLinkUrl;
    if (rawLinkLabel.length > MAX_ANNOUNCEMENT_LINK_LABEL_LENGTH) {
      return {
        ok: false,
        error: `Button label must be ${MAX_ANNOUNCEMENT_LINK_LABEL_LENGTH} characters or fewer.`,
      };
    }
    linkLabel = rawLinkLabel || 'Learn more';
  } else if (rawLinkLabel) {
    return {ok: false, error: 'Add a link URL when providing a button label.'};
  }

  let expiresAt: string | null = null;
  if (input.expiresAt !== undefined && input.expiresAt !== null && input.expiresAt !== '') {
    if (typeof input.expiresAt !== 'string') {
      return {ok: false, error: 'Invalid expiration date.'};
    }
    const parsedMs = Date.parse(input.expiresAt.trim());
    if (!Number.isFinite(parsedMs)) {
      return {ok: false, error: 'Invalid expiration date format.'};
    }
    expiresAt = new Date(parsedMs).toISOString();
  }

  const isActive =
    typeof input.isActive === 'boolean' ? input.isActive : true;

  return {
    ok: true,
    data: {
      title,
      body,
      severity,
      linkLabel,
      linkUrl,
      isActive,
      expiresAt,
    },
  };
}
