import crypto from 'node:crypto';
import {normalizeMinecraftUuid} from './minecraftOAuth.ts';

export type FriendRequestPolicy = 'everyone' | 'friends_of_friends' | 'nobody';
export type PresenceVisibilityPolicy = 'everyone' | 'friends' | 'nobody';
export type DmPrivacyPolicy = 'everyone' | 'friends' | 'nobody';
export type PresenceStatus = 'online' | 'away' | 'offline';
export type PresenceClientSurface = 'launcher' | 'mod' | 'web';
export type SocialReportCategory =
  | 'spam'
  | 'harassment'
  | 'impersonation'
  | 'scam'
  | 'inappropriate_content'
  | 'other';
export type SocialReportStatus = 'open' | 'reviewing' | 'resolved' | 'dismissed';

export const PRESENCE_HEARTBEAT_TTL_MS = 120 * 1000;
export const MAX_DM_BODY_LENGTH = 1000;
export const MAX_PRESENCE_SERVER_ADDRESS_LENGTH = 120;
export const MAX_REPORT_REASON_LENGTH = 1000;

let lastMessageTimestampMs = 0;
let messageSeqInMs = 0;

export function normalizeSocialUuid(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const normalized = normalizeMinecraftUuid(raw);
  return /^[0-9a-f]{32}$/.test(normalized) ? normalized : null;
}

export function canonicalUuidPair(uuidA: string, uuidB: string): [string, string] {
  return uuidA < uuidB ? [uuidA, uuidB] : [uuidB, uuidA];
}

export function createSortableMessageId(nowMs = Date.now()): string {
  if (nowMs === lastMessageTimestampMs) {
    messageSeqInMs = (messageSeqInMs + 1) & 0xffff;
  } else {
    lastMessageTimestampMs = nowMs;
    messageSeqInMs = 0;
  }
  const tsPart = String(Math.max(0, Math.floor(nowMs))).padStart(15, '0');
  const seqPart = messageSeqInMs.toString(16).padStart(4, '0');
  const randPart = crypto.randomBytes(4).toString('hex');
  return `msg_${tsPart}_${seqPart}_${randPart}`;
}

export interface DmMessageCursor {
  createdAtIso: string;
  id: string;
}

export function encodeDmCursor(cursor: DmMessageCursor): string {
  return Buffer.from(JSON.stringify({c: cursor.createdAtIso, i: cursor.id}), 'utf8').toString('base64url');
}

export function decodeDmCursor(raw: unknown): DmMessageCursor | null {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 256) return null;
  try {
    const decoded = JSON.parse(Buffer.from(raw.trim(), 'base64url').toString('utf8')) as {
      c?: unknown;
      i?: unknown;
    };
    if (typeof decoded?.c !== 'string' || typeof decoded?.i !== 'string') return null;
    const ts = Date.parse(decoded.c);
    if (!Number.isFinite(ts)) return null;
    if (!/^[A-Za-z0-9_-]{4,80}$/.test(decoded.i)) return null;
    return {createdAtIso: new Date(ts).toISOString(), id: decoded.i};
  } catch {
    return null;
  }
}

export function stripDisallowedControlChars(input: string, preserveNewlines = true): string {
  const normalizedLineEndings = input.replace(/\r\n?/g, '\n');
  let out = '';
  for (let i = 0; i < normalizedLineEndings.length; i++) {
    const code = normalizedLineEndings.charCodeAt(i);
    if (code === 0 || code === 127) continue;
    if (code < 32) {
      if (preserveNewlines && (code === 10 || code === 9)) {
        out += code === 9 ? ' ' : '\n';
      }
      continue;
    }
    out += normalizedLineEndings[i];
  }
  return out;
}

export function sanitizeChatMessageBody(
  raw: unknown,
): {ok: true; body: string; preview: string} | {ok: false; error: string} {
  if (typeof raw !== 'string') {
    return {ok: false, error: 'Message body must be a string.'};
  }
  if (raw.includes('\0')) {
    return {ok: false, error: 'Message body contains invalid control characters.'};
  }
  const cleaned = stripDisallowedControlChars(raw, true).trim();
  if (cleaned.length < 1) {
    return {ok: false, error: 'Message cannot be empty.'};
  }
  if (cleaned.length > MAX_DM_BODY_LENGTH) {
    return {ok: false, error: `Message cannot exceed ${MAX_DM_BODY_LENGTH} characters.`};
  }
  const collapsed = cleaned.replace(/\s+/g, ' ').trim();
  const preview = collapsed.length > 120 ? `${collapsed.slice(0, 117)}...` : collapsed;
  return {ok: true, body: cleaned, preview};
}

export function validateClientNonce(
  raw: unknown,
): {ok: true; nonce: string | null} | {ok: false; error: string} {
  if (raw === undefined || raw === null || raw === '') {
    return {ok: true, nonce: null};
  }
  if (typeof raw !== 'string') {
    return {ok: false, error: 'clientNonce must be a string.'};
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return {ok: true, nonce: null};
  }
  if (!/^[A-Za-z0-9._:-]{1,80}$/.test(trimmed)) {
    return {
      ok: false,
      error: 'clientNonce must be 1-80 characters using only letters, digits, ".", "_", ":", or "-".',
    };
  }
  return {ok: true, nonce: trimmed};
}

export function sanitizePresenceStatus(raw: unknown): PresenceStatus | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim().toLowerCase();
  if (v === 'online' || v === 'away' || v === 'offline') return v;
  return null;
}

export function sanitizePresenceSurface(raw: unknown): PresenceClientSurface | null {
  if (raw === undefined || raw === null || raw === '') return 'launcher';
  if (typeof raw !== 'string') return null;
  const v = raw.trim().toLowerCase();
  if (v === 'launcher' || v === 'mod' || v === 'web') return v;
  return null;
}

export function sanitizePresenceServerAddress(
  raw: unknown,
): {ok: true; serverAddress: string | null} | {ok: false; error: string} {
  if (raw === undefined || raw === null) {
    return {ok: true, serverAddress: null};
  }
  if (typeof raw !== 'string') {
    return {ok: false, error: 'serverAddress must be a string or null.'};
  }
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) {
    return {ok: true, serverAddress: null};
  }
  if (trimmed.length > MAX_PRESENCE_SERVER_ADDRESS_LENGTH) {
    return {
      ok: false,
      error: `serverAddress cannot exceed ${MAX_PRESENCE_SERVER_ADDRESS_LENGTH} characters.`,
    };
  }
  const match = /^([a-z0-9-]+(?:\.[a-z0-9-]+)*)(?::(\d{1,5}))?$/.exec(trimmed);
  if (!match) {
    return {ok: false, error: 'serverAddress must be a valid hostname or IPv4 with optional port.'};
  }
  if (match[2]) {
    const port = Number.parseInt(match[2], 10);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return {ok: false, error: 'serverAddress port must be between 1 and 65535.'};
    }
  }
  return {ok: true, serverAddress: trimmed};
}

export function computeEffectivePresence(input: {
  status: string | null | undefined;
  expiresAtIso: string | null | undefined;
  serverAddress: string | null | undefined;
  nowMs?: number;
}): {effectiveStatus: PresenceStatus; active: boolean; serverAddress: string | null} {
  const nowMs = input.nowMs ?? Date.now();
  const normalizedStatus: PresenceStatus =
    input.status === 'online' || input.status === 'away' ? input.status : 'offline';
  if (normalizedStatus === 'offline' || !input.expiresAtIso) {
    return {effectiveStatus: 'offline', active: false, serverAddress: null};
  }
  const expiresMs = Date.parse(input.expiresAtIso);
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
    return {effectiveStatus: 'offline', active: false, serverAddress: null};
  }
  return {
    effectiveStatus: normalizedStatus,
    active: true,
    serverAddress: input.serverAddress ?? null,
  };
}

export function canViewPresence(params: {
  policy: PresenceVisibilityPolicy;
  isSelf: boolean;
  isFriend: boolean;
  isBlocked: boolean;
}): boolean {
  if (params.isSelf) return true;
  if (params.isBlocked) return false;
  if (params.policy === 'everyone') return true;
  if (params.policy === 'friends') return params.isFriend;
  return false;
}

export function canSendDirectMessage(params: {
  dmPolicy: DmPrivacyPolicy;
  isFriend: boolean;
  isBlocked: boolean;
}):
  | {ok: true}
  | {ok: false; status: 403; code: 'USER_BLOCKED' | 'DM_DISABLED' | 'FRIENDS_ONLY_DM'; error: string} {
  if (params.isBlocked) {
    return {
      ok: false,
      status: 403,
      code: 'USER_BLOCKED',
      error: 'Direct messages cannot be sent when a block exists between players.',
    };
  }
  if (params.dmPolicy === 'nobody') {
    return {
      ok: false,
      status: 403,
      code: 'DM_DISABLED',
      error: 'This player has disabled direct messages.',
    };
  }
  if (params.dmPolicy === 'friends' && !params.isFriend) {
    return {
      ok: false,
      status: 403,
      code: 'FRIENDS_ONLY_DM',
      error: 'You must be friends with this player to send them direct messages.',
    };
  }
  return {ok: true};
}

export function sanitizeFriendRequestPolicy(raw: unknown): FriendRequestPolicy | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim().toLowerCase();
  if (v === 'everyone' || v === 'friends_of_friends' || v === 'nobody') return v;
  return null;
}

export function sanitizePresencePolicy(raw: unknown): PresenceVisibilityPolicy | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim().toLowerCase();
  if (v === 'everyone' || v === 'friends' || v === 'nobody') return v;
  return null;
}

export function sanitizeDmPolicy(raw: unknown): DmPrivacyPolicy | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim().toLowerCase();
  if (v === 'everyone' || v === 'friends' || v === 'nobody') return v;
  return null;
}

export function sanitizeReportCategory(raw: unknown): SocialReportCategory | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim().toLowerCase();
  if (
    v === 'spam' ||
    v === 'harassment' ||
    v === 'impersonation' ||
    v === 'scam' ||
    v === 'inappropriate_content' ||
    v === 'other'
  ) {
    return v;
  }
  return null;
}

export function sanitizeReportStatus(raw: unknown): SocialReportStatus | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim().toLowerCase();
  if (v === 'open' || v === 'reviewing' || v === 'resolved' || v === 'dismissed') return v;
  return null;
}

export function sanitizeReportReason(
  raw: unknown,
): {ok: true; reason: string} | {ok: false; error: string} {
  if (typeof raw !== 'string' || raw.includes('\0')) {
    return {ok: false, error: 'Provide a clear report reason (4-1000 characters).'};
  }
  const cleaned = stripDisallowedControlChars(raw, true).trim();
  if (cleaned.length < 4 || cleaned.length > MAX_REPORT_REASON_LENGTH) {
    return {
      ok: false,
      error: `Report reason must be between 4 and ${MAX_REPORT_REASON_LENGTH} characters.`,
    };
  }
  return {ok: true, reason: cleaned};
}

export function sanitizeOptionalNote(raw: unknown, maxLen = 500): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = stripDisallowedControlChars(raw, true).trim();
  if (!cleaned) return null;
  return cleaned.slice(0, maxLen);
}
