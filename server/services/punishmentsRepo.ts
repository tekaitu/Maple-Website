import crypto from 'node:crypto';
import type {MapleDatabase, SqlExecutor, SqlParam} from '../db/client.ts';
import {SEEDED_PUNISHMENT_REASONS} from '../db/migrations.ts';
import {canActOnRole, normalizeRole, type AccountView, type MapleUserRole} from './accountRepo.ts';
import {stripLeadingAt} from './mailer.ts';
import {
  APPEAL_SUBCATEGORY_BY_PLATFORM,
  buildPunishmentAppealSuggestedSubject,
  evaluatePunishmentAppealEligibility,
  formatPunishmentTypeLabel,
  isSupportBlacklistPunishment,
  PUNISHMENT_APPEALS_CATEGORY_SLUG,
  type PunishmentAppealEligibility,
  type PunishmentAppealSnapshot,
} from '../../shared/punishmentAppeals.ts';

export type PunishmentType =
  | 'warning'
  | 'mute'
  | 'kick'
  | 'temp_ban'
  | 'perm_ban'
  | 'block'
  | 'temp_block'
  | 'chat_block'
  | 'blacklist';
export type PunishmentPlatform = 'discord' | 'account' | 'support';
export type PunishmentStatus = 'active' | 'expired' | 'revoked' | 'appealed';
export type PunishmentNotifyPreference = 'both' | 'discord' | 'email' | 'none';

export const PLATFORM_ALLOWED_PUNISHMENT_TYPES: Record<PunishmentPlatform, PunishmentType[]> = {
  discord: ['warning', 'mute', 'temp_ban', 'perm_ban'],
  account: ['warning', 'temp_block', 'block'],
  support: ['blacklist'],
};

export const PUNISHMENT_TYPE_LABELS: Record<PunishmentType, string> = {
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
export type PunishmentEvidenceType =
  | 'file'
  | 'image'
  | 'text'
  | 'video'
  | 'link'
  | 'log'
  | 'url'
  | 'note';

export interface PunishmentEscalationStep {
  offenseNumber: number;
  punishmentType: PunishmentType;
  durationMinutes: number | null;
  label: string;
}

export type MaxOffenseMode = 'repeat_last' | 'custom' | 'multiply_duration' | 'reset_cycle';

export interface MaxOffensePolicy {
  mode: MaxOffenseMode;
  punishmentType?: PunishmentType | null;
  durationMinutes?: number | null;
  label?: string | null;
  durationMultiplier?: number | null;
  maxDurationMinutes?: number | null;
}

export const DEFAULT_MAX_OFFENSE_POLICY: MaxOffensePolicy = {mode: 'repeat_last'};

export interface PunishmentReasonDto {
  id: string;
  platform: PunishmentPlatform;
  label: string;
  description: string;
  escalationSteps: PunishmentEscalationStep[];
  maxOffensePolicy: MaxOffensePolicy;
  sortOrder: number;
  isActive: boolean;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface EscalationPreviewResult {
  reasonId: string;
  reasonLabel: string;
  platform: PunishmentPlatform;
  priorOffensesCount: number;
  nextOffenseNumber: number;
  recommendedPunishmentType: PunishmentType;
  recommendedDurationMinutes: number | null;
  recommendedLabel: string;
  matchedStep: PunishmentEscalationStep | null;
  overflowApplied: boolean;
  maxOffenseMode: MaxOffenseMode | null;
}

export interface PunishmentEvidenceDto {
  id: string;
  punishmentId: string;
  evidenceType: PunishmentEvidenceType;
  title: string;
  url: string | null;
  note: string | null;
  originalName: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  downloadUrl: string | null;
  addedByHandle: string;
  createdAtIso: string;
}

export interface PunishmentRecordDto {
  id: string;
  punishmentNumber: number | null;
  punishmentCode: string;
  linkGroupId: string;
  targetUserId: string | null;
  targetHandle: string | null;
  targetEmail: string | null;
  targetDiscordId: string | null;
  targetDiscordUsername: string | null;
  targetMinecraftUuid: string | null;
  targetMinecraftUsername: string | null;
  targetIp: string | null;
  punishmentType: PunishmentType;
  platform: PunishmentPlatform;
  reasonId: string | null;
  offenseNumber: number;
  reasons: string[];
  reasonText: string;
  durationMinutes: number | null;
  expiresAtIso: string | null;
  status: PunishmentStatus;
  notifyDiscordStatus: string | null;
  notifyEmailStatus: string | null;
  issuedByUserId: string | null;
  issuedByHandle: string;
  revokedByHandle: string | null;
  revokedReason: string | null;
  revokedAtIso: string | null;
  createdAtIso: string;
  updatedAtIso: string;
  evidences: PunishmentEvidenceDto[];
  linkedRecordsCount: number;
  sourceType: string | null;
  sourceReportId: string | null;
  appealEligibility?: PunishmentAppealEligibility;
}

export interface PunishmentTargetCandidate {
  userId: string | null;
  handle: string | null;
  email: string | null;
  accountStatus: string | null;
  discordId: string | null;
  discordUsername: string | null;
  minecraftUuid: string | null;
  minecraftUsername: string | null;
  existingLinkGroupId: string | null;
  priorPunishmentsCount: number;
}

export interface EvidenceInput {
  evidenceType: PunishmentEvidenceType;
  title?: string;
  url?: string;
  note?: string;
  originalName?: string;
  mimeType?: string;
  contentBase64?: string;
}

const VALID_TYPES = new Set<PunishmentType>([
  'warning',
  'mute',
  'kick',
  'temp_ban',
  'perm_ban',
  'block',
  'temp_block',
  'chat_block',
  'blacklist',
]);
const VALID_PLATFORMS = new Set<PunishmentPlatform>(['discord', 'account', 'support']);
const VALID_STATUSES = new Set<PunishmentStatus>(['active', 'expired', 'revoked', 'appealed']);
const VALID_EVIDENCE_TYPES = new Set<PunishmentEvidenceType>([
  'file',
  'image',
  'text',
  'video',
  'link',
  'log',
  'url',
  'note',
]);
const MAX_IMAGE_OR_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_VIDEO_BYTES = 8 * 1024 * 1024; // 8 MB

export const PUNISHMENT_PRESET_REASONS: string[] = Array.from(
  new Set(SEEDED_PUNISHMENT_REASONS.map((r) => r.label)),
);

const ENGLISH_UPPER_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function generateRandomPunishmentCode(): string {
  let letters = '';
  for (let i = 0; i < 3; i += 1) {
    letters += ENGLISH_UPPER_LETTERS[crypto.randomInt(0, ENGLISH_UPPER_LETTERS.length)];
  }
  const num = crypto.randomInt(0, 10000).toString().padStart(4, '0');
  return `${letters}${num}`;
}

export function normalizeIpAddress(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let clean = raw.trim();
  if (!clean) return null;
  if (clean.startsWith('::ffff:') && clean.includes('.')) {
    clean = clean.slice(7);
  }
  if (clean === '::1') return '127.0.0.1';
  if (clean.length > 64) return null;
  // Accept valid IPv4 or IPv6 literals only
  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(clean)) {
    const octets = clean.split('.').map(Number);
    if (octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) return null;
    return clean;
  }
  if (/^[0-9a-fA-F:]+$/.test(clean) && clean.includes(':')) {
    return clean.toLowerCase();
  }
  return null;
}

export function isPunishmentTypeAllowedForPlatform(
  platform: PunishmentPlatform,
  punishmentType: PunishmentType,
): boolean {
  return PLATFORM_ALLOWED_PUNISHMENT_TYPES[platform].includes(punishmentType);
}

const TIMED_REQUIRED_TYPES = new Set<PunishmentType>(['temp_ban', 'temp_block', 'blacklist']);
const TIMED_OPTIONAL_TYPES = new Set<PunishmentType>(['mute']);

export function normalizeEscalationSteps(
  rawSteps: unknown,
  platform?: PunishmentPlatform,
): PunishmentEscalationStep[] {
  if (!Array.isArray(rawSteps)) return [];
  const normalized: PunishmentEscalationStep[] = [];
  for (const item of rawSteps) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const pType = normalizePunishmentType(obj.punishmentType);
    if (!pType) continue;
    if (platform && !isPunishmentTypeAllowedForPlatform(platform, pType)) continue;
    const rawDuration =
      obj.durationMinutes === null || obj.durationMinutes === undefined || obj.durationMinutes === ''
        ? null
        : Math.round(Number(obj.durationMinutes));
    const supportsDuration = TIMED_REQUIRED_TYPES.has(pType) || TIMED_OPTIONAL_TYPES.has(pType);
    const durationMinutes =
      supportsDuration && rawDuration !== null && Number.isFinite(rawDuration) && rawDuration >= 1
        ? Math.min(rawDuration, 60 * 24 * 365 * 5)
        : TIMED_REQUIRED_TYPES.has(pType)
          ? 1440
          : null;
    const offenseNumberRaw = Math.round(Number(obj.offenseNumber));
    const offenseNumber =
      Number.isFinite(offenseNumberRaw) && offenseNumberRaw >= 1
        ? offenseNumberRaw
        : normalized.length + 1;
    const label =
      typeof obj.label === 'string' && obj.label.trim()
        ? obj.label.trim().slice(0, 120)
        : PUNISHMENT_TYPE_LABELS[pType];
    normalized.push({
      offenseNumber,
      punishmentType: pType,
      durationMinutes,
      label,
    });
  }
  normalized.sort((a, b) => a.offenseNumber - b.offenseNumber);
  return normalized.map((step, index) => ({
    ...step,
    offenseNumber: index + 1,
  }));
}

const MAX_PUNISHMENT_MINUTES = 60 * 24 * 365 * 5;
const VALID_MAX_OFFENSE_MODES = new Set<MaxOffenseMode>([
  'repeat_last',
  'custom',
  'multiply_duration',
  'reset_cycle',
]);

export function normalizeMaxOffensePolicy(
  raw: unknown,
  platform?: PunishmentPlatform,
): MaxOffensePolicy {
  if (!raw || typeof raw !== 'object') return {mode: 'repeat_last'};
  const obj = raw as Record<string, unknown>;
  const modeRaw = typeof obj.mode === 'string' ? obj.mode.trim() : 'repeat_last';
  const mode: MaxOffenseMode = VALID_MAX_OFFENSE_MODES.has(modeRaw as MaxOffenseMode)
    ? (modeRaw as MaxOffenseMode)
    : 'repeat_last';

  if (mode === 'repeat_last' || mode === 'reset_cycle') {
    return {mode};
  }

  if (mode === 'multiply_duration') {
    const multNum = Number(obj.durationMultiplier);
    const durationMultiplier =
      Number.isFinite(multNum) && multNum >= 1.1 && multNum <= 10
        ? Math.round(multNum * 100) / 100
        : 2;
    const rawCap =
      obj.maxDurationMinutes === null || obj.maxDurationMinutes === undefined || obj.maxDurationMinutes === ''
        ? null
        : Math.round(Number(obj.maxDurationMinutes));
    const maxDurationMinutes =
      rawCap !== null && Number.isFinite(rawCap) && rawCap >= 1
        ? Math.min(rawCap, MAX_PUNISHMENT_MINUTES)
        : MAX_PUNISHMENT_MINUTES;
    return {mode, durationMultiplier, maxDurationMinutes};
  }

  // mode === 'custom'
  const pType = normalizePunishmentType(obj.punishmentType);
  if (!pType || (platform && !isPunishmentTypeAllowedForPlatform(platform, pType))) {
    return {mode: 'repeat_last'};
  }
  const rawDur =
    obj.durationMinutes === null || obj.durationMinutes === undefined || obj.durationMinutes === ''
      ? null
      : Math.round(Number(obj.durationMinutes));
  const supportsDuration = TIMED_REQUIRED_TYPES.has(pType) || TIMED_OPTIONAL_TYPES.has(pType);
  const durationMinutes =
    supportsDuration && rawDur !== null && Number.isFinite(rawDur) && rawDur >= 1
      ? Math.min(rawDur, MAX_PUNISHMENT_MINUTES)
      : TIMED_REQUIRED_TYPES.has(pType)
        ? 1440
        : null;
  const label =
    typeof obj.label === 'string' && obj.label.trim()
      ? obj.label.trim().slice(0, 120)
      : PUNISHMENT_TYPE_LABELS[pType];
  return {
    mode: 'custom',
    punishmentType: pType,
    durationMinutes,
    label,
  };
}

export function validateMaxOffensePolicy(
  raw: unknown,
  platform: PunishmentPlatform,
): {ok: true; policy: MaxOffensePolicy} | {ok: false; error: string} {
  if (raw === undefined || raw === null) {
    return {ok: true, policy: {mode: 'repeat_last'}};
  }
  if (typeof raw !== 'object') {
    return {ok: false, error: 'Invalid max-offense rule configuration.'};
  }
  const obj = raw as Record<string, unknown>;
  const modeRaw = typeof obj.mode === 'string' ? obj.mode.trim() : 'repeat_last';
  if (!VALID_MAX_OFFENSE_MODES.has(modeRaw as MaxOffenseMode)) {
    return {ok: false, error: 'Select a valid max-offense action.'};
  }
  const mode = modeRaw as MaxOffenseMode;
  if (mode === 'repeat_last' || mode === 'reset_cycle') {
    return {ok: true, policy: {mode}};
  }
  if (mode === 'multiply_duration') {
    const mult = Number(obj.durationMultiplier);
    if (!Number.isFinite(mult) || mult < 1.1 || mult > 10) {
      return {
        ok: false,
        error: 'Duration multiplier must be between 1.1x and 10x.',
      };
    }
    const rawCap =
      obj.maxDurationMinutes === null || obj.maxDurationMinutes === undefined || obj.maxDurationMinutes === ''
        ? null
        : Math.round(Number(obj.maxDurationMinutes));
    if (rawCap !== null && (!Number.isFinite(rawCap) || rawCap < 1 || rawCap > MAX_PUNISHMENT_MINUTES)) {
      return {
        ok: false,
        error: 'Max duration cap must be between 1 minute and 5 years.',
      };
    }
    return {
      ok: true,
      policy: {
        mode,
        durationMultiplier: Math.round(mult * 100) / 100,
        maxDurationMinutes: rawCap ?? MAX_PUNISHMENT_MINUTES,
      },
    };
  }

  // mode === 'custom'
  const allowedList = PLATFORM_ALLOWED_PUNISHMENT_TYPES[platform];
  const pType = normalizePunishmentType(obj.punishmentType);
  if (!pType || !isPunishmentTypeAllowedForPlatform(platform, pType)) {
    return {
      ok: false,
      error: `Max-offense punishment type "${String(obj.punishmentType ?? '')}" is not allowed on ${platform}. Allowed: ${allowedList.map((t) => PUNISHMENT_TYPE_LABELS[t]).join(', ')}.`,
    };
  }
  if (platform === 'support' || pType === 'blacklist') {
    const dur =
      obj.durationMinutes === null || obj.durationMinutes === undefined || obj.durationMinutes === ''
        ? NaN
        : Math.round(Number(obj.durationMinutes));
    if (!Number.isFinite(dur) || dur < 1 || dur > MAX_PUNISHMENT_MINUTES) {
      return {
        ok: false,
        error: 'Max-offense Support blacklists must be temporary (1 minute to 5 years). Permanent blacklists are not allowed.',
      };
    }
  }
  if (pType === 'temp_ban' || pType === 'temp_block') {
    const dur =
      obj.durationMinutes === null || obj.durationMinutes === undefined || obj.durationMinutes === ''
        ? NaN
        : Math.round(Number(obj.durationMinutes));
    if (!Number.isFinite(dur) || dur < 1 || dur > MAX_PUNISHMENT_MINUTES) {
      return {
        ok: false,
        error: `Max-offense ${PUNISHMENT_TYPE_LABELS[pType]} requires a duration between 1 minute and 5 years.`,
      };
    }
  }
  const supportsDuration = TIMED_REQUIRED_TYPES.has(pType) || TIMED_OPTIONAL_TYPES.has(pType);
  const rawDur =
    obj.durationMinutes === null || obj.durationMinutes === undefined || obj.durationMinutes === ''
      ? null
      : Math.round(Number(obj.durationMinutes));
  const durationMinutes =
    supportsDuration && rawDur !== null && Number.isFinite(rawDur) && rawDur >= 1
      ? Math.min(rawDur, MAX_PUNISHMENT_MINUTES)
      : null;
  const label =
    typeof obj.label === 'string' && obj.label.trim()
      ? obj.label.trim().slice(0, 120)
      : PUNISHMENT_TYPE_LABELS[pType];
  return {
    ok: true,
    policy: {
      mode: 'custom',
      punishmentType: pType,
      durationMinutes,
      label,
    },
  };
}

export function computeEscalationForReason(
  steps: PunishmentEscalationStep[],
  priorOffensesCount: number,
  maxOffensePolicy?: MaxOffensePolicy | null,
): {
  priorOffensesCount: number;
  nextOffenseNumber: number;
  recommendedPunishmentType: PunishmentType;
  recommendedDurationMinutes: number | null;
  recommendedLabel: string;
  matchedStep: PunishmentEscalationStep | null;
  overflowApplied: boolean;
  maxOffenseMode: MaxOffenseMode | null;
} {
  const cleanPrior = Math.max(0, Math.floor(Number(priorOffensesCount) || 0));
  const nextOffenseNumber = cleanPrior + 1;
  if (!steps || steps.length === 0) {
    return {
      priorOffensesCount: cleanPrior,
      nextOffenseNumber,
      recommendedPunishmentType: 'warning',
      recommendedDurationMinutes: null,
      recommendedLabel: 'Warning',
      matchedStep: null,
      overflowApplied: false,
      maxOffenseMode: null,
    };
  }
  const sorted = [...steps].sort((a, b) => a.offenseNumber - b.offenseNumber);
  const maxStep = sorted[sorted.length - 1];
  const overflowApplied = nextOffenseNumber > sorted.length;

  if (!overflowApplied) {
    const exact = sorted.find((s) => s.offenseNumber === nextOffenseNumber);
    const matched =
      exact ??
      sorted.filter((s) => s.offenseNumber <= nextOffenseNumber).pop() ??
      sorted[0];
    return {
      priorOffensesCount: cleanPrior,
      nextOffenseNumber,
      recommendedPunishmentType: matched.punishmentType,
      recommendedDurationMinutes: matched.durationMinutes,
      recommendedLabel: matched.label,
      matchedStep: matched,
      overflowApplied: false,
      maxOffenseMode: null,
    };
  }

  const policy = maxOffensePolicy ?? DEFAULT_MAX_OFFENSE_POLICY;

  if (policy.mode === 'custom' && policy.punishmentType) {
    return {
      priorOffensesCount: cleanPrior,
      nextOffenseNumber,
      recommendedPunishmentType: policy.punishmentType,
      recommendedDurationMinutes: policy.durationMinutes ?? null,
      recommendedLabel: policy.label?.trim() || PUNISHMENT_TYPE_LABELS[policy.punishmentType],
      matchedStep: null,
      overflowApplied: true,
      maxOffenseMode: 'custom',
    };
  }

  if (policy.mode === 'multiply_duration') {
    const extraCount = nextOffenseNumber - sorted.length;
    const multiplier =
      policy.durationMultiplier && policy.durationMultiplier >= 1.1 ? policy.durationMultiplier : 2;
    const cap =
      policy.maxDurationMinutes && policy.maxDurationMinutes >= 1
        ? Math.min(policy.maxDurationMinutes, MAX_PUNISHMENT_MINUTES)
        : MAX_PUNISHMENT_MINUTES;
    if (maxStep.durationMinutes && maxStep.durationMinutes > 0) {
      const scaled = Math.min(
        cap,
        Math.max(1, Math.round(maxStep.durationMinutes * Math.pow(multiplier, extraCount))),
      );
      return {
        priorOffensesCount: cleanPrior,
        nextOffenseNumber,
        recommendedPunishmentType: maxStep.punishmentType,
        recommendedDurationMinutes: scaled,
        recommendedLabel: `${PUNISHMENT_TYPE_LABELS[maxStep.punishmentType]} (Extended ×${multiplier})`,
        matchedStep: maxStep,
        overflowApplied: true,
        maxOffenseMode: 'multiply_duration',
      };
    }
  }

  if (policy.mode === 'reset_cycle') {
    const cycleIdx = (nextOffenseNumber - 1) % sorted.length;
    const cycled = sorted[cycleIdx];
    return {
      priorOffensesCount: cleanPrior,
      nextOffenseNumber,
      recommendedPunishmentType: cycled.punishmentType,
      recommendedDurationMinutes: cycled.durationMinutes,
      recommendedLabel: `${cycled.label} (Cycle Reset)`,
      matchedStep: cycled,
      overflowApplied: true,
      maxOffenseMode: 'reset_cycle',
    };
  }

  // Default: repeat_last
  return {
    priorOffensesCount: cleanPrior,
    nextOffenseNumber,
    recommendedPunishmentType: maxStep.punishmentType,
    recommendedDurationMinutes: maxStep.durationMinutes,
    recommendedLabel: maxStep.label,
    matchedStep: maxStep,
    overflowApplied: true,
    maxOffenseMode: 'repeat_last',
  };
}

function parseJson<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function normalizePunishmentType(raw: unknown): PunishmentType | null {
  return typeof raw === 'string' && VALID_TYPES.has(raw as PunishmentType)
    ? (raw as PunishmentType)
    : null;
}

export function normalizePunishmentPlatform(raw: unknown): PunishmentPlatform | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === 'client' || trimmed === 'website') return 'account';
  return VALID_PLATFORMS.has(trimmed as PunishmentPlatform)
    ? (trimmed as PunishmentPlatform)
    : null;
}

export function normalizePunishmentStatus(raw: unknown): PunishmentStatus | null {
  return typeof raw === 'string' && VALID_STATUSES.has(raw as PunishmentStatus)
    ? (raw as PunishmentStatus)
    : null;
}

export function normalizePunishmentEvidenceType(raw: unknown): PunishmentEvidenceType | null {
  return typeof raw === 'string' && VALID_EVIDENCE_TYPES.has(raw as PunishmentEvidenceType)
    ? (raw as PunishmentEvidenceType)
    : null;
}

function detectAllowedImageMime(
  buf: Buffer,
): 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif' | null {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return 'image/png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buf.length >= 6 &&
    (buf.subarray(0, 6).toString('ascii') === 'GIF89a' ||
      buf.subarray(0, 6).toString('ascii') === 'GIF87a')
  ) {
    return 'image/gif';
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

function detectAllowedVideoMime(buf: Buffer): 'video/mp4' | 'video/webm' | 'video/quicktime' | null {
  // WebM / Matroska EBML header: 1A 45 DF A3
  if (
    buf.length >= 4 &&
    buf[0] === 0x1a &&
    buf[1] === 0x45 &&
    buf[2] === 0xdf &&
    buf[3] === 0xa3
  ) {
    return 'video/webm';
  }
  // ISO Base Media File Format (MP4 / MOV): 'ftyp' at bytes 4..7
  if (buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii');
    if (brand === 'qt  ') return 'video/quicktime';
    return 'video/mp4';
  }
  return null;
}

function isCleanTextLog(buf: Buffer): boolean {
  const sample = buf.subarray(0, Math.min(buf.length, 4096));
  return !sample.includes(0x00);
}

interface ValidatedEvidence {
  evidenceType: PunishmentEvidenceType;
  title: string;
  url: string | null;
  note: string | null;
  originalName: string | null;
  mimeType: string | null;
  contentBase64: string | null;
  sizeBytes: number | null;
}

export function validateEvidenceInput(
  raw: EvidenceInput,
): {ok: true; value: ValidatedEvidence} | {ok: false; error: string} {
  const kind = raw.evidenceType;

  if (kind === 'url' || kind === 'link') {
    const rawUrl = (raw.url ?? '').trim();
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return {ok: false, error: 'Evidence links must use http:// or https://.'};
      }
    } catch {
      return {ok: false, error: 'Enter a valid http(s) URL for link evidence.'};
    }
    const title = (raw.title ?? '').trim().slice(0, 120) || 'External Evidence Link';
    return {
      ok: true,
      value: {
        evidenceType: kind,
        title,
        url: rawUrl.slice(0, 600),
        note: (raw.note ?? '').trim().slice(0, 1000) || null,
        originalName: null,
        mimeType: null,
        contentBase64: null,
        sizeBytes: null,
      },
    };
  }

  if (kind === 'note' || kind === 'text') {
    const noteText = (raw.note ?? '').trim().slice(0, 4000);
    if (noteText.length < 2) {
      return {ok: false, error: 'Evidence text must be at least 2 characters.'};
    }
    const title =
      (raw.title ?? '').trim().slice(0, 120) || (kind === 'text' ? 'Text Evidence' : 'Staff Observation');
    return {
      ok: true,
      value: {
        evidenceType: kind,
        title,
        url: null,
        note: noteText,
        originalName: null,
        mimeType: null,
        contentBase64: null,
        sizeBytes: null,
      },
    };
  }

  if (kind === 'video') {
    const rawUrl = (raw.url ?? '').trim();
    const rawBase64 = (raw.contentBase64 ?? '').replace(/^data:[^;]+;base64,/i, '').trim();
    if (!rawBase64 && rawUrl) {
      try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          return {ok: false, error: 'Video evidence URLs must use http:// or https://.'};
        }
      } catch {
        return {ok: false, error: 'Enter a valid http(s) video URL or upload a video file.'};
      }
      return {
        ok: true,
        value: {
          evidenceType: 'video',
          title: (raw.title ?? '').trim().slice(0, 120) || 'Video Evidence Link',
          url: rawUrl.slice(0, 600),
          note: (raw.note ?? '').trim().slice(0, 1000) || null,
          originalName: null,
          mimeType: null,
          contentBase64: null,
          sizeBytes: null,
        },
      };
    }
    if (!rawBase64) {
      return {ok: false, error: 'Upload a video file (MP4, WebM, MOV) or enter a video URL.'};
    }
    const buf = Buffer.from(rawBase64, 'base64');
    if (buf.length === 0) {
      return {ok: false, error: 'Uploaded video file is empty.'};
    }
    if (buf.length > MAX_VIDEO_BYTES) {
      return {ok: false, error: 'Video evidence file must be 8 MB or smaller.'};
    }
    const rawName = (raw.originalName ?? '').trim().split(/[/\\]/).pop() || 'evidence.mp4';
    const safeOrigName = rawName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
    const detectedVideoMime = detectAllowedVideoMime(buf);
    if (!detectedVideoMime) {
      return {
        ok: false,
        error: `Video evidence "${safeOrigName}" must be a valid MP4, WebM, or MOV video file.`,
      };
    }
    return {
      ok: true,
      value: {
        evidenceType: 'video',
        title: (raw.title ?? '').trim().slice(0, 120) || safeOrigName,
        url: null,
        note: (raw.note ?? '').trim().slice(0, 1000) || null,
        originalName: safeOrigName,
        mimeType: detectedVideoMime,
        contentBase64: buf.toString('base64'),
        sizeBytes: buf.length,
      },
    };
  }

  if (kind === 'image' || kind === 'log' || kind === 'file') {
    const rawBase64 = (raw.contentBase64 ?? '').replace(/^data:[^;]+;base64,/i, '').trim();
    if (!rawBase64) {
      return {ok: false, error: 'Evidence file upload content is empty.'};
    }
    const buf = Buffer.from(rawBase64, 'base64');
    if (buf.length === 0) {
      return {ok: false, error: 'Evidence file is empty.'};
    }
    if (buf.length > MAX_IMAGE_OR_FILE_BYTES) {
      return {ok: false, error: 'Evidence file must be 5 MB or smaller.'};
    }

    const fallbackName =
      kind === 'image' ? 'evidence.png' : kind === 'log' ? 'evidence.log' : 'evidence.bin';
    const rawName = (raw.originalName ?? '').trim().split(/[/\\]/).pop() || fallbackName;
    const safeOrigName = rawName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);

    if (kind === 'image') {
      const detectedMime = detectAllowedImageMime(buf);
      if (!detectedMime) {
        return {
          ok: false,
          error: `Image evidence "${safeOrigName}" must be a valid PNG, JPG, WEBP, or GIF file.`,
        };
      }
      return {
        ok: true,
        value: {
          evidenceType: 'image',
          title: (raw.title ?? '').trim().slice(0, 120) || safeOrigName,
          url: null,
          note: (raw.note ?? '').trim().slice(0, 1000) || null,
          originalName: safeOrigName,
          mimeType: detectedMime,
          contentBase64: buf.toString('base64'),
          sizeBytes: buf.length,
        },
      };
    }

    if (kind === 'log') {
      if (!isCleanTextLog(buf)) {
        return {ok: false, error: `Log file "${safeOrigName}" must be valid plain UTF-8 text.`};
      }
      return {
        ok: true,
        value: {
          evidenceType: 'log',
          title: (raw.title ?? '').trim().slice(0, 120) || safeOrigName,
          url: null,
          note: (raw.note ?? '').trim().slice(0, 1000) || null,
          originalName: safeOrigName,
          mimeType: 'text/plain',
          contentBase64: buf.toString('base64'),
          sizeBytes: buf.length,
        },
      };
    }

    const declaredMime =
      typeof raw.mimeType === 'string' && /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(raw.mimeType.trim())
        ? raw.mimeType.trim().slice(0, 120)
        : 'application/octet-stream';
    const sanitizedMime = /html|javascript|svg/i.test(declaredMime)
      ? 'application/octet-stream'
      : declaredMime;
    return {
      ok: true,
      value: {
        evidenceType: 'file',
        title: (raw.title ?? '').trim().slice(0, 120) || safeOrigName,
        url: null,
        note: (raw.note ?? '').trim().slice(0, 1000) || null,
        originalName: safeOrigName,
        mimeType: sanitizedMime,
        contentBase64: buf.toString('base64'),
        sizeBytes: buf.length,
      },
    };
  }

  return {ok: false, error: 'Unsupported evidence type.'};
}

async function generateUniquePunishmentCode(
  exec: SqlExecutor,
): Promise<{punishmentNumber: number; punishmentCode: string}> {
  await exec.execute(
    `INSERT INTO maple_punishment_seq (seq_key, next_num) VALUES ('default', 1) ON CONFLICT DO NOTHING`,
  );
  const updated = await exec.queryOne<{next_num: number}>(
    `UPDATE maple_punishment_seq
     SET next_num = next_num + 1
     WHERE seq_key = 'default'
     RETURNING next_num`,
  );
  const punishmentNumber = Math.max(1, Number(updated?.next_num ?? 2) - 1);

  for (let attempt = 0; attempt < 30; attempt += 1) {
    const code = generateRandomPunishmentCode();
    const conflict = await exec.queryOne<{id: string}>(
      `SELECT id FROM maple_punishments WHERE punishment_code = $1 LIMIT 1`,
      [code],
    );
    if (!conflict) {
      return {punishmentNumber, punishmentCode: code};
    }
  }
  throw new Error('Unable to allocate unique ABC1234 punishment code.');
}

interface ResolvedTargetIdentities {
  targetUserId: string | null;
  targetHandle: string | null;
  targetEmail: string | null;
  targetDiscordId: string | null;
  targetDiscordUsername: string | null;
  targetMinecraftUuid: string | null;
  targetMinecraftUsername: string | null;
  linkGroupId: string;
}

async function resolveTargetIdentities(
  exec: SqlExecutor,
  input: {
    targetIdentifier?: string;
    targetUserId?: string | null;
    targetEmail?: string | null;
    targetDiscordId?: string | null;
    targetDiscordUsername?: string | null;
    targetMinecraftUuid?: string | null;
    targetMinecraftUsername?: string | null;
  },
): Promise<Omit<ResolvedTargetIdentities, 'linkGroupId'>> {
  const rawIdent = (input.targetIdentifier ?? '').trim();
  const cleanIdent = stripLeadingAt(rawIdent);
  const lowerIdent = cleanIdent.toLowerCase();

  let userId = input.targetUserId?.trim() || null;
  let discordId = input.targetDiscordId?.trim() || null;
  let minecraftUuid = input.targetMinecraftUuid?.trim() || null;
  let minecraftUsername = input.targetMinecraftUsername?.trim() || null;
  let discordUsername = input.targetDiscordUsername ? stripLeadingAt(input.targetDiscordUsername) : null;
  let handle: string | null = null;
  let email = input.targetEmail?.trim().toLowerCase() || null;

  if (userId) {
    const u = await exec.queryOne<{id: string; handle: string; primary_email: string | null}>(
      `SELECT id, handle, primary_email FROM maple_users WHERE id = $1`,
      [userId],
    );
    if (u) {
      userId = u.id;
      handle = stripLeadingAt(u.handle);
      email = email ?? u.primary_email;
    } else {
      userId = null;
    }
  }

  if (!userId && (cleanIdent || email)) {
    const lookupEmail = email || lowerIdent;
    const u = await exec.queryOne<{id: string; handle: string; primary_email: string | null}>(
      `SELECT id, handle, primary_email FROM maple_users
       WHERE id = $1 OR handle_lower = $2 OR primary_email_lower = $3`,
      [rawIdent || email || '', lowerIdent || email || '', lookupEmail],
    );
    if (u) {
      userId = u.id;
      handle = stripLeadingAt(u.handle);
      email = u.primary_email ?? email;
    }
  }

  if (!userId && (discordId || (/^\d{15,22}$/.test(cleanIdent) && cleanIdent))) {
    const dLookup = discordId || cleanIdent;
    const dRow = await exec.queryOne<{
      user_id: string;
      discord_user_id: string;
      username: string;
    }>(
      `SELECT user_id, discord_user_id, username FROM linked_discord_identities WHERE discord_user_id = $1`,
      [dLookup],
    );
    if (dRow) {
      userId = dRow.user_id;
      discordId = dRow.discord_user_id;
      discordUsername = discordUsername ?? stripLeadingAt(dRow.username);
    }
  }

  if (!userId && (minecraftUuid || minecraftUsername || cleanIdent)) {
    const rawMcUuid = (minecraftUuid || rawIdent).toLowerCase().replace(/-/g, '');
    const mcRow = await exec.queryOne<{
      user_id: string;
      minecraft_uuid: string;
      current_username: string;
    }>(
      `SELECT user_id, minecraft_uuid, current_username
       FROM linked_minecraft_identities
       WHERE LOWER(REPLACE(minecraft_uuid, '-', '')) = $1 OR LOWER(current_username) = $2`,
      [rawMcUuid, (minecraftUsername || cleanIdent).toLowerCase()],
    );
    if (mcRow) {
      userId = mcRow.user_id;
      minecraftUuid = mcRow.minecraft_uuid;
      minecraftUsername = minecraftUsername ?? mcRow.current_username;
    }
  }

  if (userId) {
    const [u, dRow, mcRow] = await Promise.all([
      exec.queryOne<{id: string; handle: string; primary_email: string | null}>(
        `SELECT id, handle, primary_email FROM maple_users WHERE id = $1`,
        [userId],
      ),
      exec.queryOne<{discord_user_id: string; username: string}>(
        `SELECT discord_user_id, username FROM linked_discord_identities WHERE user_id = $1`,
        [userId],
      ),
      exec.queryOne<{minecraft_uuid: string; current_username: string}>(
        `SELECT minecraft_uuid, current_username FROM linked_minecraft_identities WHERE user_id = $1`,
        [userId],
      ),
    ]);
    if (u) {
      handle = stripLeadingAt(u.handle);
      email = u.primary_email ?? email;
    }
    if (dRow) {
      discordId = discordId ?? dRow.discord_user_id;
      discordUsername = discordUsername ?? stripLeadingAt(dRow.username);
    }
    if (mcRow) {
      minecraftUuid = minecraftUuid ?? mcRow.minecraft_uuid;
      minecraftUsername = minecraftUsername ?? mcRow.current_username;
    }
  }

  if (!userId && cleanIdent) {
    if (/^\d{15,22}$/.test(cleanIdent) && !discordId) {
      discordId = cleanIdent;
    } else if (/^[0-9a-f-]{32,36}$/i.test(cleanIdent) && !minecraftUuid) {
      minecraftUuid = cleanIdent;
    } else if (cleanIdent.includes('@') && !email) {
      email = cleanIdent.toLowerCase();
    } else if (!handle && !discordUsername && !minecraftUsername) {
      handle = cleanIdent;
    }
  }

  return {
    targetUserId: userId,
    targetHandle: handle,
    targetEmail: email,
    targetDiscordId: discordId,
    targetDiscordUsername: discordUsername,
    targetMinecraftUuid: minecraftUuid,
    targetMinecraftUsername: minecraftUsername,
  };
}

async function resolveTargetAndLinkGroup(
  exec: SqlExecutor,
  input: {
    targetIdentifier?: string;
    targetUserId?: string | null;
    targetEmail?: string | null;
    targetDiscordId?: string | null;
    targetDiscordUsername?: string | null;
    targetMinecraftUuid?: string | null;
    targetMinecraftUsername?: string | null;
  },
): Promise<ResolvedTargetIdentities> {
  const base = await resolveTargetIdentities(exec, input);

  const matchingExisting = await findPunishmentsByAnyIdentifier(exec, {
    userId: base.targetUserId,
    discordId: base.targetDiscordId,
    minecraftUuid: base.targetMinecraftUuid,
    handle: base.targetHandle,
    email: base.targetEmail,
    discordUsername: base.targetDiscordUsername,
    minecraftUsername: base.targetMinecraftUsername,
  });

  const existingGroups = Array.from(new Set(matchingExisting.map((r) => r.link_group_id)));
  const linkGroupId = existingGroups[0] || `pgrp_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;

  if (existingGroups.length > 1) {
    for (const extraGroupId of existingGroups.slice(1)) {
      await exec.execute(
        `UPDATE maple_punishments SET link_group_id = $1 WHERE link_group_id = $2`,
        [linkGroupId, extraGroupId],
      );
    }
  }

  return {
    ...base,
    linkGroupId,
  };
}

async function findPunishmentsByAnyIdentifier(
  exec: SqlExecutor,
  ids: {
    userId?: string | null;
    discordId?: string | null;
    minecraftUuid?: string | null;
    handle?: string | null;
    email?: string | null;
    discordUsername?: string | null;
    minecraftUsername?: string | null;
  },
): Promise<{
  id: string;
  link_group_id: string;
  status: string;
  reason_id: string | null;
  reasons_json: string;
  reason_text: string;
}[]> {
  const clauses: string[] = [];
  const params: SqlParam[] = [];

  if (ids.userId) {
    params.push(ids.userId);
    clauses.push(`target_user_id = $${params.length}`);
  }
  if (ids.discordId) {
    params.push(ids.discordId);
    clauses.push(`target_discord_id = $${params.length}`);
  }
  if (ids.minecraftUuid) {
    const normalizedMc = ids.minecraftUuid.toLowerCase().replace(/-/g, '');
    params.push(normalizedMc);
    clauses.push(`LOWER(REPLACE(COALESCE(target_minecraft_uuid, ''), '-', '')) = $${params.length}`);
  }
  if (ids.handle) {
    params.push(ids.handle.toLowerCase());
    clauses.push(`LOWER(target_handle) = $${params.length}`);
  }
  if (ids.email) {
    params.push(ids.email.toLowerCase());
    clauses.push(`LOWER(target_email) = $${params.length}`);
  }
  if (ids.minecraftUsername) {
    params.push(ids.minecraftUsername.toLowerCase());
    clauses.push(`LOWER(target_minecraft_username) = $${params.length}`);
  }

  if (clauses.length === 0) return [];
  return exec.queryAll<{
    id: string;
    link_group_id: string;
    status: string;
    reason_id: string | null;
    reasons_json: string;
    reason_text: string;
  }>(
    `SELECT id, link_group_id, status, reason_id, reasons_json, reason_text
     FROM maple_punishments
     WHERE ${clauses.join(' OR ')}`,
    params,
  );
}

interface RawReasonRow extends Record<string, unknown> {
  id: string;
  platform: PunishmentPlatform;
  label: string;
  description: string | null;
  escalation_steps_json: string;
  max_offense_policy_json?: string | null;
  sort_order: number;
  is_active: number | boolean;
  created_at: string;
  updated_at: string;
}

function mapReasonRow(row: RawReasonRow): PunishmentReasonDto {
  const parsedSteps = parseJson<PunishmentEscalationStep[]>(row.escalation_steps_json, []);
  const parsedOverflow = parseJson<MaxOffensePolicy | null>(row.max_offense_policy_json, null);
  return {
    id: row.id,
    platform: row.platform,
    label: row.label,
    description: row.description ?? '',
    escalationSteps: normalizeEscalationSteps(parsedSteps),
    maxOffensePolicy: normalizeMaxOffensePolicy(parsedOverflow, row.platform),
    sortOrder: Number(row.sort_order ?? 10),
    isActive: row.is_active === 1 || row.is_active === true,
    createdAtIso: row.created_at,
    updatedAtIso: row.updated_at,
  };
}

export async function listPunishmentReasons(
  db: MapleDatabase,
  options: {platform?: PunishmentPlatform; includeInactive?: boolean} = {},
): Promise<PunishmentReasonDto[]> {
  const clauses: string[] = [];
  const params: SqlParam[] = [];
  if (options.platform) {
    params.push(options.platform);
    clauses.push(`platform = $${params.length}`);
  }
  if (!options.includeInactive) {
    clauses.push(`is_active = 1`);
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = await db.queryAll<RawReasonRow>(
    `SELECT * FROM maple_punishment_reasons ${where} ORDER BY platform ASC, sort_order ASC, label ASC`,
    params,
  );
  return rows.map(mapReasonRow);
}

export async function upsertPunishmentReason(
  db: MapleDatabase,
  actor: {userId: string | null; handle: string},
  input: {
    id?: string | null;
    platform: PunishmentPlatform;
    label: string;
    description?: string;
    escalationSteps: unknown;
    maxOffensePolicy?: unknown;
    sortOrder?: number;
    isActive?: boolean;
  },
): Promise<{ok: true; reason: PunishmentReasonDto} | {ok: false; status: number; error: string}> {
  const label = input.label.trim().slice(0, 120);
  if (label.length < 2) {
    return {ok: false, status: 400, error: 'Reason label must be at least 2 characters.'};
  }
  const rawStepList = Array.isArray(input.escalationSteps) ? input.escalationSteps : [];
  if (rawStepList.length === 0) {
    return {
      ok: false,
      status: 400,
      error: 'Add at least 1 punishment escalation step for this reason.',
    };
  }
  const allowedList = PLATFORM_ALLOWED_PUNISHMENT_TYPES[input.platform];
  for (const rawItem of rawStepList) {
    if (!rawItem || typeof rawItem !== 'object') continue;
    const obj = rawItem as Record<string, unknown>;
    const pType = normalizePunishmentType(obj.punishmentType);
    if (!pType || !isPunishmentTypeAllowedForPlatform(input.platform, pType)) {
      return {
        ok: false,
        status: 400,
        error: `Punishment type "${String(obj.punishmentType ?? '')}" is not allowed on ${input.platform}. Allowed: ${allowedList.map((t) => PUNISHMENT_TYPE_LABELS[t]).join(', ')}.`,
      };
    }
    if (input.platform === 'support' || pType === 'blacklist') {
      const dur =
        obj.durationMinutes === null || obj.durationMinutes === undefined || obj.durationMinutes === ''
          ? NaN
          : Math.round(Number(obj.durationMinutes));
      if (!Number.isFinite(dur) || dur < 1 || dur > 60 * 24 * 365 * 5) {
        return {
          ok: false,
          status: 400,
          error: 'Support blacklists must be temporary (1 minute to 5 years). Permanent blacklists are not allowed.',
        };
      }
    }
    if (pType === 'temp_block' || pType === 'temp_ban') {
      const dur =
        obj.durationMinutes === null || obj.durationMinutes === undefined || obj.durationMinutes === ''
          ? NaN
          : Math.round(Number(obj.durationMinutes));
      if (!Number.isFinite(dur) || dur < 1 || dur > 60 * 24 * 365 * 5) {
        return {
          ok: false,
          status: 400,
          error: `${PUNISHMENT_TYPE_LABELS[pType]} requires a duration between 1 minute and 5 years.`,
        };
      }
    }
  }
  const steps = normalizeEscalationSteps(rawStepList, input.platform);
  if (steps.length === 0) {
    return {
      ok: false,
      status: 400,
      error: 'Add at least 1 valid punishment escalation step for this reason.',
    };
  }

  const description = (input.description ?? '').trim().slice(0, 400);
  const sortOrderNum = Number(input.sortOrder);
  const sortOrder = Number.isFinite(sortOrderNum)
    ? Math.max(0, Math.min(9999, Math.round(sortOrderNum)))
    : 10;
  const isActive = input.isActive !== false ? 1 : 0;
  const nowIso = new Date().toISOString();
  const cleanId = input.id?.trim() || `pr_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;

  const existingById = input.id?.trim()
    ? await db.queryOne<RawReasonRow>(`SELECT * FROM maple_punishment_reasons WHERE id = $1`, [cleanId])
    : null;

  if (input.id?.trim() && !existingById) {
    return {ok: false, status: 404, error: 'Punishment reason not found.'};
  }

  // If updating without specifying maxOffensePolicy, preserve the existing policy instead of resetting it.
  const effectiveOverflowInput =
    existingById && input.maxOffensePolicy === undefined
      ? parseJson<MaxOffensePolicy | null>(existingById.max_offense_policy_json, null) ?? {mode: 'repeat_last'}
      : input.maxOffensePolicy;
  const overflowCheckResolved = validateMaxOffensePolicy(effectiveOverflowInput, input.platform);
  if (!overflowCheckResolved.ok) {
    return {ok: false, status: 400, error: overflowCheckResolved.error};
  }
  const effectiveMaxOffensePolicy = overflowCheckResolved.policy;

  const dup = await db.queryOne<{id: string}>(
    `SELECT id FROM maple_punishment_reasons WHERE platform = $1 AND LOWER(label) = LOWER($2) AND id <> $3`,
    [input.platform, label, cleanId],
  );
  if (dup) {
    return {
      ok: false,
      status: 409,
      error: `A reason named "${label}" already exists for ${input.platform}.`,
    };
  }

  try {
    const updateMissing = await db.transaction(async (tx) => {
      if (existingById) {
        const updateRes = await tx.execute(
          `UPDATE maple_punishment_reasons
           SET platform = $1,
               label = $2,
               description = $3,
               escalation_steps_json = $4,
               max_offense_policy_json = $5,
               sort_order = $6,
               is_active = $7,
               updated_at = $8
           WHERE id = $9`,
          [
            input.platform,
            label,
            description,
            JSON.stringify(steps),
            JSON.stringify(effectiveMaxOffensePolicy),
            sortOrder,
            isActive,
            nowIso,
            cleanId,
          ],
        );
        if (updateRes.rowCount === 0) {
          return true;
        }
      } else {
        await tx.execute(
          `INSERT INTO maple_punishment_reasons (
             id, platform, label, description, escalation_steps_json, max_offense_policy_json, sort_order, is_active, created_at, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
          [
            cleanId,
            input.platform,
            label,
            description,
            JSON.stringify(steps),
            JSON.stringify(effectiveMaxOffensePolicy),
            sortOrder,
            isActive,
            nowIso,
            nowIso,
          ],
        );
      }

      await tx.execute(
        `INSERT INTO admin_audit_logs (
           id, actor_user_id, actor_handle, target_user_id, target_handle,
           action_type, previous_balance, amount_removed, new_balance, reason, created_at
         ) VALUES ($1, $2, $3, $4, $5, $6, 0, 0, 0, $7, $8)`,
        [
          `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
          actor.userId ?? 'system',
          stripLeadingAt(actor.handle || 'MapleAdmin'),
          cleanId,
          `${input.platform}:${label}`,
          existingById ? 'punishment_reason_updated' : 'punishment_reason_created',
          `${steps.length} escalation tier(s) · overflow: ${effectiveMaxOffensePolicy.mode}`.slice(0, 500),
          nowIso,
        ],
      );
      return false;
    });
    if (updateMissing) {
      return {ok: false, status: 404, error: 'Punishment reason not found or was deleted.'};
    }
  } catch (err) {
    const code =
      err && typeof err === 'object' && typeof (err as {code?: unknown}).code === 'string'
        ? (err as {code: string}).code
        : '';
    const msg = err instanceof Error ? err.message : String(err);
    if (code === '23505' || /unique constraint/i.test(msg)) {
      return {
        ok: false,
        status: 409,
        error: `A reason named "${label}" already exists for ${input.platform}.`,
      };
    }
    throw err;
  }

  const saved = await db.queryOne<RawReasonRow>(`SELECT * FROM maple_punishment_reasons WHERE id = $1`, [
    cleanId,
  ]);
  if (!saved) {
    return {ok: false, status: 500, error: 'Unable to load saved punishment reason.'};
  }
  return {ok: true, reason: mapReasonRow(saved)};
}

export async function deletePunishmentReason(
  db: MapleDatabase,
  actor: {userId: string | null; handle: string},
  reasonId: string,
): Promise<{ok: true} | {ok: false; status: number; error: string}> {
  const existing = await db.queryOne<RawReasonRow>(
    `SELECT * FROM maple_punishment_reasons WHERE id = $1`,
    [reasonId.trim()],
  );
  if (!existing) {
    return {ok: false, status: 404, error: 'Punishment reason not found.'};
  }
  const nowIso = new Date().toISOString();
  await db.transaction(async (tx) => {
    await tx.execute(`DELETE FROM maple_punishment_reasons WHERE id = $1`, [existing.id]);
    await tx.execute(
      `INSERT INTO admin_audit_logs (
         id, actor_user_id, actor_handle, target_user_id, target_handle,
         action_type, previous_balance, amount_removed, new_balance, reason, created_at
       ) VALUES ($1, $2, $3, $4, $5, 'punishment_reason_deleted', 0, 0, 0, $6, $7)`,
      [
        `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
        actor.userId ?? 'system',
        stripLeadingAt(actor.handle || 'MapleAdmin'),
        existing.id,
        `${existing.platform}:${existing.label}`,
        'Removed platform punishment reason',
        nowIso,
      ],
    );
  });
  return {ok: true};
}

async function countPriorReasonOffenses(
  exec: SqlExecutor,
  resolved: Omit<ResolvedTargetIdentities, 'linkGroupId'>,
  reasonId: string,
  reasonLabel: string,
): Promise<number> {
  const rows = await findPunishmentsByAnyIdentifier(exec, {
    userId: resolved.targetUserId,
    discordId: resolved.targetDiscordId,
    minecraftUuid: resolved.targetMinecraftUuid,
    handle: resolved.targetHandle,
    email: resolved.targetEmail,
    discordUsername: resolved.targetDiscordUsername,
    minecraftUsername: resolved.targetMinecraftUsername,
  });

  if (rows.length === 0) return 0;

  // Include all active/expired records sharing the same link groups too
  const groupIds = Array.from(new Set(rows.map((r) => r.link_group_id)));
  const groupRows =
    groupIds.length > 0
      ? await exec.queryAll<{
          id: string;
          status: string;
          reason_id: string | null;
          reasons_json: string;
          reason_text: string;
        }>(
          `SELECT id, status, reason_id, reasons_json, reason_text
           FROM maple_punishments
           WHERE link_group_id IN (${groupIds.map((_, idx) => `$${idx + 1}`).join(', ')})`,
          groupIds,
        )
      : rows;

  const lowerLabel = reasonLabel.trim().toLowerCase();
  const seenIds = new Set<string>();
  let count = 0;
  for (const r of [...rows, ...groupRows]) {
    if (seenIds.has(r.id)) continue;
    seenIds.add(r.id);
    if (r.status === 'revoked' || r.status === 'appealed') continue;
    if (r.reason_id && r.reason_id === reasonId) {
      count += 1;
      continue;
    }
    const parsedReasons = parseJson<string[]>(r.reasons_json, []);
    if (
      parsedReasons.some((label) => label.trim().toLowerCase() === lowerLabel) ||
      r.reason_text.trim().toLowerCase() === lowerLabel
    ) {
      count += 1;
    }
  }
  return count;
}

export async function previewReasonEscalation(
  db: MapleDatabase,
  input: {
    reasonId: string;
    targetIdentifier?: string;
    targetUserId?: string | null;
    targetEmail?: string | null;
    targetDiscordId?: string | null;
    targetDiscordUsername?: string | null;
    targetMinecraftUuid?: string | null;
    targetMinecraftUsername?: string | null;
  },
): Promise<{ok: true; preview: EscalationPreviewResult} | {ok: false; status: number; error: string}> {
  const reasonRow = await db.queryOne<RawReasonRow>(
    `SELECT * FROM maple_punishment_reasons WHERE id = $1`,
    [input.reasonId.trim()],
  );
  if (!reasonRow) {
    return {ok: false, status: 404, error: 'Punishment reason not found.'};
  }
  const reason = mapReasonRow(reasonRow);

  const hasAnyTarget =
    Boolean(input.targetIdentifier?.trim()) ||
    Boolean(input.targetUserId?.trim()) ||
    Boolean(input.targetEmail?.trim()) ||
    Boolean(input.targetDiscordId?.trim()) ||
    Boolean(input.targetMinecraftUuid?.trim()) ||
    Boolean(input.targetMinecraftUsername?.trim());

  const resolved = hasAnyTarget
    ? await resolveTargetIdentities(db, input)
    : {
        targetUserId: null,
        targetHandle: null,
        targetEmail: null,
        targetDiscordId: null,
        targetDiscordUsername: null,
        targetMinecraftUuid: null,
        targetMinecraftUsername: null,
      };

  const priorCount = hasAnyTarget
    ? await countPriorReasonOffenses(db, resolved, reason.id, reason.label)
    : 0;
  const escalated = computeEscalationForReason(
    reason.escalationSteps,
    priorCount,
    reason.maxOffensePolicy,
  );

  return {
    ok: true,
    preview: {
      reasonId: reason.id,
      reasonLabel: reason.label,
      platform: reason.platform,
      ...escalated,
    },
  };
}

interface RawPunishmentRow extends Record<string, unknown> {
  id: string;
  punishment_number: number | null;
  punishment_code: string;
  link_group_id: string;
  target_user_id: string | null;
  target_handle: string | null;
  target_email: string | null;
  target_discord_id: string | null;
  target_discord_username: string | null;
  target_minecraft_uuid: string | null;
  target_minecraft_username: string | null;
  target_ip?: string | null;
  punishment_type: PunishmentType;
  platform: PunishmentPlatform;
  reason_id: string | null;
  offense_number: number | null;
  reasons_json: string;
  reason_text: string;
  duration_minutes: number | null;
  expires_at: string | null;
  status: PunishmentStatus;
  notify_discord_status?: string | null;
  notify_email_status?: string | null;
  issued_by_user_id: string | null;
  issued_by_handle: string;
  revoked_by_user_id: string | null;
  revoked_by_handle: string | null;
  revoked_reason: string | null;
  revoked_at: string | null;
  source_type?: string | null;
  source_report_id?: string | null;
  created_at: string;
  updated_at: string;
}

interface RawEvidenceRow extends Record<string, unknown> {
  id: string;
  punishment_id: string;
  evidence_type: PunishmentEvidenceType;
  title: string;
  url: string | null;
  note: string | null;
  original_name: string | null;
  mime_type: string | null;
  content_base64?: string | null;
  size_bytes: number | null;
  added_by_handle: string;
  created_at: string;
}

function mapEvidenceRow(row: RawEvidenceRow, hasBinaryContent: boolean): PunishmentEvidenceDto {
  const hasFile =
    hasBinaryContent ||
    row.evidence_type === 'image' ||
    row.evidence_type === 'log' ||
    row.evidence_type === 'file' ||
    (row.evidence_type === 'video' && !row.url);
  return {
    id: row.id,
    punishmentId: row.punishment_id,
    evidenceType: row.evidence_type,
    title: row.title,
    url: row.url ?? null,
    note: row.note ?? null,
    originalName: row.original_name ?? null,
    mimeType: row.mime_type ?? null,
    sizeBytes:
      row.size_bytes !== null && row.size_bytes !== undefined ? Number(row.size_bytes) : null,
    downloadUrl: hasFile ? `/api/v1/punishments/evidences/${row.id}/file` : null,
    addedByHandle: stripLeadingAt(row.added_by_handle),
    createdAtIso: row.created_at,
  };
}

function effectiveStatus(row: RawPunishmentRow): PunishmentStatus {
  if (
    row.status === 'active' &&
    row.expires_at &&
    Number.isFinite(Date.parse(row.expires_at)) &&
    Date.parse(row.expires_at) <= Date.now()
  ) {
    return 'expired';
  }
  return row.status;
}

async function hydratePunishmentRows(
  db: MapleDatabase,
  rows: RawPunishmentRow[],
): Promise<PunishmentRecordDto[]> {
  if (rows.length === 0) return [];
  const allEvidences = await db.queryAll<RawEvidenceRow & {has_binary: number | boolean}>(
    `SELECT id, punishment_id, evidence_type, title, url, note, original_name, mime_type, size_bytes,
            added_by_handle, created_at,
            CASE WHEN content_base64 IS NOT NULL THEN 1 ELSE 0 END AS has_binary
     FROM maple_punishment_evidences
     ORDER BY created_at ASC`,
  );
  const allGroupCounts = await db.queryAll<{link_group_id: string; cnt: number | string}>(
    `SELECT link_group_id, COUNT(*) AS cnt FROM maple_punishments GROUP BY link_group_id`,
  );
  const groupCountMap = new Map(allGroupCounts.map((g) => [g.link_group_id, Number(g.cnt)]));
  const evByPunishment = new Map<string, PunishmentEvidenceDto[]>();
  for (const ev of allEvidences) {
    const list = evByPunishment.get(ev.punishment_id) ?? [];
    list.push(mapEvidenceRow(ev, ev.has_binary === 1 || ev.has_binary === true));
    evByPunishment.set(ev.punishment_id, list);
  }

  return rows.map((r) => ({
    id: r.id,
    punishmentNumber:
      r.punishment_number !== null && r.punishment_number !== undefined
        ? Number(r.punishment_number)
        : null,
    punishmentCode: r.punishment_code,
    linkGroupId: r.link_group_id,
    targetUserId: r.target_user_id,
    targetHandle: r.target_handle ? stripLeadingAt(r.target_handle) : null,
    targetEmail: r.target_email,
    targetDiscordId: r.target_discord_id,
    targetDiscordUsername: r.target_discord_username
      ? stripLeadingAt(r.target_discord_username)
      : null,
    targetMinecraftUuid: r.target_minecraft_uuid,
    targetMinecraftUsername: r.target_minecraft_username,
    targetIp: r.target_ip ?? null,
    punishmentType: r.punishment_type,
    platform: normalizePunishmentPlatform(r.platform) ?? 'account',
    reasonId: r.reason_id ?? null,
    offenseNumber: Number(r.offense_number ?? 1),
    reasons: parseJson<string[]>(r.reasons_json, []),
    reasonText: r.reason_text,
    durationMinutes:
      r.duration_minutes !== null && r.duration_minutes !== undefined
        ? Number(r.duration_minutes)
        : null,
    expiresAtIso: r.expires_at,
    status: effectiveStatus(r),
    notifyDiscordStatus: r.notify_discord_status ?? null,
    notifyEmailStatus: r.notify_email_status ?? null,
    issuedByUserId: r.issued_by_user_id,
    issuedByHandle: stripLeadingAt(r.issued_by_handle),
    revokedByHandle: r.revoked_by_handle ? stripLeadingAt(r.revoked_by_handle) : null,
    revokedReason: r.revoked_reason,
    revokedAtIso: r.revoked_at,
    createdAtIso: r.created_at,
    updatedAtIso: r.updated_at,
    evidences: evByPunishment.get(r.id) ?? [],
    linkedRecordsCount: groupCountMap.get(r.link_group_id) ?? 1,
    sourceType: r.source_type ?? null,
    sourceReportId: r.source_report_id ?? null,
  }));
}

async function syncTargetAccountStatusFromPunishments(
  exec: SqlExecutor,
  targetUserId: string,
  nowIso: string,
): Promise<void> {
  const userRow = await exec.queryOne<{id: string; account_status: string}>(
    `SELECT id, account_status FROM maple_users WHERE id = $1`,
    [targetUserId],
  );
  if (!userRow) return;

  const activeRows = await exec.queryAll<{
    punishment_type: PunishmentType;
    platform: string;
    expires_at: string | null;
  }>(
    `SELECT punishment_type, platform, expires_at
     FROM maple_punishments
     WHERE target_user_id = $1 AND status = 'active' AND platform IN ('account', 'website', 'client')`,
    [targetUserId],
  );

  const nowMs = Date.now();
  const stillActive = activeRows.filter(
    (r) => !r.expires_at || !Number.isFinite(Date.parse(r.expires_at)) || Date.parse(r.expires_at) > nowMs,
  );

  const hasPermBlock = stillActive.some(
    (r) => r.punishment_type === 'perm_ban' || r.punishment_type === 'block',
  );
  const hasTempBlock = stillActive.some(
    (r) => r.punishment_type === 'temp_ban' || r.punishment_type === 'temp_block',
  );

  const nextStatus = hasPermBlock ? 'banned' : hasTempBlock ? 'suspended' : 'active';
  if (userRow.account_status !== nextStatus) {
    await exec.execute(`UPDATE maple_users SET account_status = $1, updated_at = $2 WHERE id = $3`, [
      nextStatus,
      nowIso,
      targetUserId,
    ]);
    // Keep Support Center session accessible so Maple Account-blocked players can submit appeals.
  }
}

export async function resolveTargetCandidates(
  db: MapleDatabase,
  query: string,
  platform?: PunishmentPlatform,
): Promise<PunishmentTargetCandidate[]> {
  const clean = stripLeadingAt(query.trim());
  const escapedClean = clean.toLowerCase().replace(/([!%_])/g, '!$1');
  const pattern = clean ? `%${escapedClean}%` : '%';

  const [users, discords, minecrafts, allPunishments] = await Promise.all([
    clean
      ? db.queryAll<{id: string; handle: string; primary_email: string | null; account_status: string}>(
          `SELECT id, handle, primary_email, account_status
           FROM maple_users
           WHERE id = $1 OR handle_lower LIKE $2 ESCAPE '!' OR COALESCE(primary_email_lower, '') LIKE $2 ESCAPE '!'
           LIMIT 15`,
          [clean, pattern],
        )
      : db.queryAll<{id: string; handle: string; primary_email: string | null; account_status: string}>(
          `SELECT id, handle, primary_email, account_status
           FROM maple_users
           ORDER BY updated_at DESC
           LIMIT 15`,
        ),
    clean
      ? db.queryAll<{user_id: string; discord_user_id: string; username: string}>(
          `SELECT user_id, discord_user_id, username
           FROM linked_discord_identities
           WHERE discord_user_id = $1 OR LOWER(username) LIKE $2 ESCAPE '!' OR LOWER(global_name) LIKE $2 ESCAPE '!'
           LIMIT 15`,
          [clean, pattern],
        )
      : db.queryAll<{user_id: string; discord_user_id: string; username: string}>(
          `SELECT user_id, discord_user_id, username
           FROM linked_discord_identities
           ORDER BY linked_at DESC
           LIMIT 15`,
        ),
    clean
      ? db.queryAll<{user_id: string; minecraft_uuid: string; current_username: string}>(
          `SELECT user_id, minecraft_uuid, current_username
           FROM linked_minecraft_identities
           WHERE LOWER(REPLACE(minecraft_uuid, '-', '')) = $1 OR LOWER(current_username) LIKE $2 ESCAPE '!'
           LIMIT 15`,
          [clean.toLowerCase().replace(/-/g, ''), pattern],
        )
      : db.queryAll<{user_id: string; minecraft_uuid: string; current_username: string}>(
          `SELECT user_id, minecraft_uuid, current_username
           FROM linked_minecraft_identities
           ORDER BY verified_at DESC
           LIMIT 15`,
        ),
    db.queryAll<{
      link_group_id: string;
      target_user_id: string | null;
      target_handle: string | null;
      target_email: string | null;
      target_discord_id: string | null;
      target_discord_username: string | null;
      target_minecraft_uuid: string | null;
      target_minecraft_username: string | null;
    }>(
      `SELECT link_group_id, target_user_id, target_handle, target_email, target_discord_id,
              target_discord_username, target_minecraft_uuid, target_minecraft_username
       FROM maple_punishments`,
    ),
  ]);

  const userIds = Array.from(
    new Set([
      ...discords.map((d) => d.user_id),
      ...minecrafts.map((m) => m.user_id),
      ...users.map((u) => u.id),
    ]),
  ).slice(0, 15);

  const results: PunishmentTargetCandidate[] = [];
  for (const uid of userIds) {
    const [u, d, m] = await Promise.all([
      db.queryOne<{id: string; handle: string; primary_email: string | null; account_status: string}>(
        `SELECT id, handle, primary_email, account_status FROM maple_users WHERE id = $1`,
        [uid],
      ),
      db.queryOne<{discord_user_id: string; username: string}>(
        `SELECT discord_user_id, username FROM linked_discord_identities WHERE user_id = $1`,
        [uid],
      ),
      db.queryOne<{minecraft_uuid: string; current_username: string}>(
        `SELECT minecraft_uuid, current_username FROM linked_minecraft_identities WHERE user_id = $1`,
        [uid],
      ),
    ]);
    if (!u) continue;
    const relatedPuns = allPunishments.filter(
      (p) =>
        p.target_user_id === u.id ||
        (d && p.target_discord_id === d.discord_user_id) ||
        (m && p.target_minecraft_uuid === m.minecraft_uuid) ||
        (u.primary_email && p.target_email?.toLowerCase() === u.primary_email.toLowerCase()),
    );
    results.push({
      userId: u.id,
      handle: stripLeadingAt(u.handle),
      email: u.primary_email,
      accountStatus: u.account_status,
      discordId: d?.discord_user_id ?? null,
      discordUsername: d ? stripLeadingAt(d.username) : null,
      minecraftUuid: m?.minecraft_uuid ?? null,
      minecraftUsername: m?.current_username ?? null,
      existingLinkGroupId: relatedPuns[0]?.link_group_id ?? null,
      priorPunishmentsCount: relatedPuns.length,
    });
  }

  // Also include unlinked external targets that already appear in punishment history
  if (clean) {
    const seenExternalKeys = new Set<string>();
    for (const p of allPunishments) {
      if (p.target_user_id) continue;
      const matches = [
        p.target_email ?? '',
        p.target_discord_id ?? '',
        p.target_discord_username ?? '',
        p.target_minecraft_uuid ?? '',
        p.target_minecraft_username ?? '',
        p.target_handle ?? '',
      ].some((f) => f.toLowerCase().includes(clean.toLowerCase()));
      if (!matches) continue;
      const key = `${p.target_discord_id ?? ''}|${p.target_minecraft_uuid ?? ''}|${(p.target_email ?? '').toLowerCase()}`;
      if (seenExternalKeys.has(key)) continue;
      seenExternalKeys.add(key);
      const count = allPunishments.filter(
        (x) =>
          (p.target_discord_id && x.target_discord_id === p.target_discord_id) ||
          (p.target_minecraft_uuid && x.target_minecraft_uuid === p.target_minecraft_uuid) ||
          (p.target_email && x.target_email?.toLowerCase() === p.target_email.toLowerCase()),
      ).length;
      results.push({
        userId: null,
        handle: p.target_handle ? stripLeadingAt(p.target_handle) : null,
        email: p.target_email,
        accountStatus: null,
        discordId: p.target_discord_id,
        discordUsername: p.target_discord_username ? stripLeadingAt(p.target_discord_username) : null,
        minecraftUuid: p.target_minecraft_uuid,
        minecraftUsername: p.target_minecraft_username,
        existingLinkGroupId: p.link_group_id,
        priorPunishmentsCount: count,
      });
    }
  }

  // Sort candidates so targets that actually have the platform's primary identifier appear first
  if (platform === 'discord') {
    results.sort((a, b) => Number(Boolean(b.discordId)) - Number(Boolean(a.discordId)));
  } else if (platform === 'account') {
    results.sort(
      (a, b) =>
        Number(Boolean(b.userId || b.minecraftUuid || b.email)) -
        Number(Boolean(a.userId || a.minecraftUuid || a.email)),
    );
  } else if (platform === 'support') {
    results.sort((a, b) => Number(Boolean(b.email)) - Number(Boolean(a.email)));
  }

  return results.slice(0, 12);
}

export async function listPunishments(
  db: MapleDatabase,
  filters: {
    platform?: string;
    punishmentType?: string;
    status?: string;
    search?: string;
    targetUserId?: string;
    discordId?: string;
    minecraftUuid?: string;
    linkGroupId?: string;
  } = {},
): Promise<PunishmentRecordDto[]> {
  const rows = await db.queryAll<RawPunishmentRow>(
    `SELECT * FROM maple_punishments ORDER BY created_at DESC LIMIT 400`,
  );
  const hydrated = await hydratePunishmentRows(db, rows);

  const search = filters.search?.trim().toLowerCase().replace(/^@+/, '') ?? '';
  const platform =
    filters.platform && filters.platform !== 'all'
      ? normalizePunishmentPlatform(filters.platform)
      : null;
  const pType =
    filters.punishmentType && filters.punishmentType !== 'all'
      ? normalizePunishmentType(filters.punishmentType)
      : null;
  const status =
    filters.status && filters.status !== 'all' ? normalizePunishmentStatus(filters.status) : null;

  return hydrated.filter((item) => {
    if (platform && item.platform !== platform) return false;
    if (pType && item.punishmentType !== pType) return false;
    if (status && item.status !== status) return false;
    if (filters.targetUserId && item.targetUserId !== filters.targetUserId) return false;
    if (filters.discordId && item.targetDiscordId !== filters.discordId) return false;
    if (filters.minecraftUuid && item.targetMinecraftUuid !== filters.minecraftUuid) return false;
    if (filters.linkGroupId && item.linkGroupId !== filters.linkGroupId) return false;
    if (search) {
      const fields = [
        item.punishmentCode,
        item.targetHandle ?? '',
        item.targetEmail ?? '',
        item.targetDiscordId ?? '',
        item.targetDiscordUsername ?? '',
        item.targetMinecraftUuid ?? '',
        item.targetMinecraftUsername ?? '',
        item.reasonText,
        ...item.reasons,
        item.issuedByHandle,
      ];
      if (!fields.some((f) => f.toLowerCase().includes(search))) return false;
    }
    return true;
  });
}

export async function getPunishmentDetail(
  db: MapleDatabase,
  idOrCode: string,
): Promise<{
  punishment: PunishmentRecordDto;
  linkedPunishments: PunishmentRecordDto[];
} | null> {
  const cleaned = idOrCode.trim();
  const row = await db.queryOne<RawPunishmentRow>(
    `SELECT * FROM maple_punishments WHERE id = $1 OR UPPER(punishment_code) = UPPER($1) LIMIT 1`,
    [cleaned],
  );
  if (!row) return null;

  const groupRows = await db.queryAll<RawPunishmentRow>(
    `SELECT * FROM maple_punishments WHERE link_group_id = $1 ORDER BY created_at DESC`,
    [row.link_group_id],
  );
  const hydrated = await hydratePunishmentRows(db, groupRows);
  const current = hydrated.find((p) => p.id === row.id) ?? hydrated[0];
  if (!current) return null;

  return {
    punishment: current,
    linkedPunishments: hydrated,
  };
}

export async function createPunishment(
  db: MapleDatabase,
  /** `role` is set for staff in the panel and limits them to accounts below their own role. */
  actor: {userId: string | null; handle: string; role?: MapleUserRole},
  input: {
    targetIdentifier?: string;
    targetUserId?: string | null;
    targetEmail?: string | null;
    targetDiscordId?: string | null;
    targetDiscordUsername?: string | null;
    targetMinecraftUuid?: string | null;
    targetMinecraftUsername?: string | null;
    targetIp?: string | null;
    punishmentType?: PunishmentType | null;
    platform: PunishmentPlatform;
    reasonId?: string | null;
    useEscalation?: boolean;
    enforceEscalationOnly?: boolean;
    reasons?: string[];
    reasonText?: string;
    durationMinutes?: number | null;
    evidences?: EvidenceInput[];
    sourceType?: string | null;
    sourceReportId?: string | null;
  },
): Promise<
  | {ok: true; punishment: PunishmentRecordDto; linkedPunishments: PunishmentRecordDto[]}
  | {ok: false; status: number; error: string}
> {
  if (input.enforceEscalationOnly && !input.reasonId?.trim()) {
    return {
      ok: false,
      status: 400,
      error: 'Select a punishment reason. The punishment action is applied automatically from admin rules.',
    };
  }

  const reasonRow = input.reasonId?.trim()
    ? await db.queryOne<RawReasonRow>(`SELECT * FROM maple_punishment_reasons WHERE id = $1`, [
        input.reasonId.trim(),
      ])
    : null;

  if (input.reasonId?.trim() && !reasonRow) {
    return {ok: false, status: 404, error: 'Selected punishment reason was not found.'};
  }
  const matchedReason = reasonRow ? mapReasonRow(reasonRow) : null;
  if (matchedReason && matchedReason.platform !== input.platform) {
    return {
      ok: false,
      status: 400,
      error: `Reason "${matchedReason.label}" belongs to ${matchedReason.platform}, not ${input.platform}.`,
    };
  }

  const cleanReasons = Array.from(
    new Set(
      [
        ...(matchedReason ? [matchedReason.label] : []),
        ...(input.reasons ?? []).map((r) => String(r).trim().slice(0, 120)),
      ].filter(Boolean),
    ),
  );
  const cleanReasonText = (input.reasonText ?? '').trim().slice(0, 2000);
  if (cleanReasons.length === 0 && cleanReasonText.length < 3) {
    return {
      ok: false,
      status: 400,
      error: 'Select a reason or enter a reason description (3+ characters).',
    };
  }
  const finalReasonText = cleanReasonText || cleanReasons.join(', ');

  const explicitIp = normalizeIpAddress(input.targetIp);
  if (
    !input.targetIdentifier?.trim() &&
    !input.targetUserId?.trim() &&
    !input.targetEmail?.trim() &&
    !input.targetDiscordId?.trim() &&
    !input.targetMinecraftUuid?.trim() &&
    !input.targetMinecraftUsername?.trim() &&
    !explicitIp
  ) {
    return {
      ok: false,
      status: 400,
      error: 'Specify a target player (Discord ID, Minecraft UUID/IGN, Email, Maple handle, or IP).',
    };
  }

  const validatedEvidences: ValidatedEvidence[] = [];
  for (const rawEv of (input.evidences ?? []).slice(0, 10)) {
    const check = validateEvidenceInput(rawEv);
    if (!check.ok) {
      return {ok: false, status: 400, error: check.error};
    }
    validatedEvidences.push(check.value);
  }

  const cleanActorHandle = stripLeadingAt(actor.handle || 'MapleStaff');
  const now = new Date();
  const nowIso = now.toISOString();
  let createdId = '';
  let validationFailure: {status: number; error: string} | null = null;

  await db.transaction(async (tx) => {
    const resolved = await resolveTargetAndLinkGroup(tx, input);

    if (actor.role && resolved.targetUserId) {
      const targetRow = await tx.queryOne<{role: string}>(
        `SELECT role FROM maple_users WHERE id = $1`,
        [resolved.targetUserId],
      );
      if (targetRow && !canActOnRole(actor.role, normalizeRole(targetRow.role))) {
        validationFailure = {
          status: 403,
          error: 'You can only punish accounts below your own staff role.',
        };
        return;
      }
    }

    let effectiveType: PunishmentType | null = input.enforceEscalationOnly
      ? null
      : (input.punishmentType ?? null);
    let requestedDuration = input.enforceEscalationOnly ? null : input.durationMinutes;
    let offenseNumber = 1;

    if (matchedReason) {
      const priorCount = await countPriorReasonOffenses(
        tx,
        resolved,
        matchedReason.id,
        matchedReason.label,
      );
      const escalated = computeEscalationForReason(
        matchedReason.escalationSteps,
        priorCount,
        matchedReason.maxOffensePolicy,
      );
      offenseNumber = escalated.nextOffenseNumber;

      if (input.enforceEscalationOnly || input.useEscalation !== false) {
        effectiveType = escalated.recommendedPunishmentType;
        requestedDuration = escalated.recommendedDurationMinutes;
      }
    }

    if (!effectiveType) {
      validationFailure = {status: 400, error: 'Select a valid punishment type or reason.'};
      return;
    }

    if (!isPunishmentTypeAllowedForPlatform(input.platform, effectiveType)) {
      const allowed = PLATFORM_ALLOWED_PUNISHMENT_TYPES[input.platform]
        .map((t) => PUNISHMENT_TYPE_LABELS[t])
        .join(', ');
      validationFailure = {
        status: 400,
        error: `${PUNISHMENT_TYPE_LABELS[effectiveType]} is not allowed on ${input.platform}. Allowed types: ${allowed}.`,
      };
      return;
    }

    let durationMinutes: number | null = null;
    let expiresAtIso: string | null = null;
    const isTimedRequired = TIMED_REQUIRED_TYPES.has(effectiveType);
    const isTimedOptional = TIMED_OPTIONAL_TYPES.has(effectiveType);

    if (
      (isTimedRequired || isTimedOptional) &&
      requestedDuration !== undefined &&
      requestedDuration !== null &&
      String(requestedDuration).trim() !== ''
    ) {
      const mins = Math.round(Number(requestedDuration));
      if (!Number.isFinite(mins) || mins < 1 || mins > 60 * 24 * 365 * 5) {
        validationFailure = {status: 400, error: 'Duration must be between 1 minute and 5 years.'};
        return;
      }
      durationMinutes = mins;
      expiresAtIso = new Date(now.getTime() + mins * 60_000).toISOString();
    } else if (isTimedRequired) {
      validationFailure = {
        status: 400,
        error:
          effectiveType === 'blacklist'
            ? 'Support blacklists must be temporary. Permanent blacklists are not allowed.'
            : `${PUNISHMENT_TYPE_LABELS[effectiveType]} requires a valid duration.`,
      };
      return;
    }

    let resolvedTargetIp = explicitIp;
    if (!resolvedTargetIp && resolved.targetUserId && (input.platform === 'account' || input.platform === 'support')) {
      const latestSession = await tx.queryOne<{ip_address: string | null}>(
        `SELECT ip_address FROM sessions
         WHERE user_id = $1 AND ip_address IS NOT NULL AND ip_address <> ''
         ORDER BY last_seen_at DESC
         LIMIT 1`,
        [resolved.targetUserId],
      );
      resolvedTargetIp = normalizeIpAddress(latestSession?.ip_address);
    }

    const seq = await generateUniquePunishmentCode(tx);
    createdId = `pun_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;

    await tx.execute(
      `INSERT INTO maple_punishments (
        id, punishment_number, punishment_code, link_group_id,
        target_user_id, target_handle, target_email,
        target_discord_id, target_discord_username,
        target_minecraft_uuid, target_minecraft_username,
        target_ip,
        punishment_type, platform, reason_id, offense_number, reasons_json, reason_text,
        duration_minutes, expires_at, status,
        issued_by_user_id, issued_by_handle,
        revoked_by_user_id, revoked_by_handle, revoked_reason, revoked_at,
        source_type, source_report_id,
        created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4,
        $5, $6, $7,
        $8, $9,
        $10, $11,
        $12,
        $13, $14, $15, $16, $17, $18,
        $19, $20, 'active',
        $21, $22,
        NULL, NULL, NULL, NULL,
        $23, $24,
        $25, $26
      )`,
      [
        createdId,
        seq.punishmentNumber,
        seq.punishmentCode,
        resolved.linkGroupId,
        resolved.targetUserId,
        resolved.targetHandle,
        resolved.targetEmail,
        resolved.targetDiscordId,
        resolved.targetDiscordUsername,
        resolved.targetMinecraftUuid,
        resolved.targetMinecraftUsername,
        resolvedTargetIp,
        effectiveType,
        input.platform,
        matchedReason?.id ?? null,
        offenseNumber,
        JSON.stringify(cleanReasons),
        finalReasonText,
        durationMinutes,
        expiresAtIso,
        actor.userId,
        cleanActorHandle,
        input.sourceType?.trim() ? input.sourceType.trim().slice(0, 60) : null,
        input.sourceReportId?.trim() ? input.sourceReportId.trim().slice(0, 80) : null,
        nowIso,
        nowIso,
      ],
    );

    for (const ev of validatedEvidences) {
      const evId = `pev_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
      await tx.execute(
        `INSERT INTO maple_punishment_evidences (
          id, punishment_id, evidence_type, title, url, note,
          original_name, mime_type, content_base64, size_bytes,
          added_by_user_id, added_by_handle, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [
          evId,
          createdId,
          ev.evidenceType,
          ev.title,
          ev.url,
          ev.note,
          ev.originalName,
          ev.mimeType,
          ev.contentBase64,
          ev.sizeBytes,
          actor.userId,
          cleanActorHandle,
          nowIso,
        ],
      );
    }

    if (resolved.targetUserId && input.platform === 'account') {
      await syncTargetAccountStatusFromPunishments(tx, resolved.targetUserId, nowIso);
    }

    const targetLabel =
      resolved.targetHandle ||
      resolved.targetMinecraftUsername ||
      resolved.targetDiscordUsername ||
      resolved.targetDiscordId ||
      resolved.targetEmail ||
      seq.punishmentCode;

    await tx.execute(
      `INSERT INTO admin_audit_logs (
         id, actor_user_id, actor_handle, target_user_id, target_handle,
         action_type, previous_balance, amount_removed, new_balance, reason, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, 0, 0, 0, $7, $8)`,
      [
        `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
        actor.userId ?? 'system',
        cleanActorHandle,
        resolved.targetUserId ?? resolved.linkGroupId,
        targetLabel,
        'punishment_issued',
        `${seq.punishmentCode} [${input.platform}/${effectiveType}] (offense #${offenseNumber}) ${finalReasonText}`.slice(
          0,
          500,
        ),
        nowIso,
      ],
    );
  });

  const failure = validationFailure as {status: number; error: string} | null;
  if (failure) {
    return {ok: false, status: failure.status, error: failure.error};
  }

  const detail = await getPunishmentDetail(db, createdId);
  if (!detail) {
    return {ok: false, status: 500, error: 'Failed to load created punishment.'};
  }
  return {
    ok: true,
    punishment: detail.punishment,
    linkedPunishments: detail.linkedPunishments,
  };
}

export async function addPunishmentEvidence(
  db: MapleDatabase,
  actor: {userId: string | null; handle: string},
  punishmentIdOrCode: string,
  evidence: EvidenceInput,
): Promise<{ok: true; punishment: PunishmentRecordDto} | {ok: false; status: number; error: string}> {
  const existing = await db.queryOne<RawPunishmentRow>(
    `SELECT * FROM maple_punishments WHERE id = $1 OR UPPER(punishment_code) = UPPER($1) LIMIT 1`,
    [punishmentIdOrCode.trim()],
  );
  if (!existing) {
    return {ok: false, status: 404, error: 'Punishment record not found.'};
  }

  const check = validateEvidenceInput(evidence);
  if (!check.ok) {
    return {ok: false, status: 400, error: check.error};
  }
  const ev = check.value;
  const nowIso = new Date().toISOString();
  const cleanActor = stripLeadingAt(actor.handle || 'MapleStaff');

  await db.transaction(async (tx) => {
    await tx.execute(
      `INSERT INTO maple_punishment_evidences (
        id, punishment_id, evidence_type, title, url, note,
        original_name, mime_type, content_base64, size_bytes,
        added_by_user_id, added_by_handle, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        `pev_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`,
        existing.id,
        ev.evidenceType,
        ev.title,
        ev.url,
        ev.note,
        ev.originalName,
        ev.mimeType,
        ev.contentBase64,
        ev.sizeBytes,
        actor.userId,
        cleanActor,
        nowIso,
      ],
    );
    await tx.execute(`UPDATE maple_punishments SET updated_at = $1 WHERE id = $2`, [
      nowIso,
      existing.id,
    ]);
  });

  const detail = await getPunishmentDetail(db, existing.id);
  if (!detail) {
    return {ok: false, status: 404, error: 'Punishment record not found.'};
  }
  return {ok: true, punishment: detail.punishment};
}

export async function updatePunishmentStatus(
  db: MapleDatabase,
  actor: {userId: string | null; handle: string},
  punishmentIdOrCode: string,
  input: {status: PunishmentStatus; reason?: string},
): Promise<{ok: true; punishment: PunishmentRecordDto} | {ok: false; status: number; error: string}> {
  const existing = await db.queryOne<RawPunishmentRow>(
    `SELECT * FROM maple_punishments WHERE id = $1 OR UPPER(punishment_code) = UPPER($1) LIMIT 1`,
    [punishmentIdOrCode.trim()],
  );
  if (!existing) {
    return {ok: false, status: 404, error: 'Punishment record not found.'};
  }

  const nowIso = new Date().toISOString();
  const cleanActor = stripLeadingAt(actor.handle || 'MapleStaff');
  const isClearing = input.status === 'revoked' || input.status === 'appealed' || input.status === 'expired';
  const cleanReason = input.reason?.trim().slice(0, 500) || null;

  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE maple_punishments
       SET status = $1,
           revoked_by_user_id = CASE WHEN $2 = 1 THEN $3 ELSE NULL END,
           revoked_by_handle = CASE WHEN $2 = 1 THEN $4 ELSE NULL END,
           revoked_reason = CASE WHEN $2 = 1 THEN $5 ELSE NULL END,
           revoked_at = CASE WHEN $2 = 1 THEN $6 ELSE NULL END,
           updated_at = $6
       WHERE id = $7`,
      [
        input.status,
        isClearing ? 1 : 0,
        actor.userId,
        cleanActor,
        cleanReason,
        nowIso,
        existing.id,
      ],
    );

    const normalizedExistingPlatform = normalizePunishmentPlatform(existing.platform);
    if (existing.target_user_id && normalizedExistingPlatform === 'account') {
      await syncTargetAccountStatusFromPunishments(tx, existing.target_user_id, nowIso);
    }

    const targetLabel =
      existing.target_handle ||
      existing.target_minecraft_username ||
      existing.target_discord_username ||
      existing.target_discord_id ||
      existing.punishment_code;

    await tx.execute(
      `INSERT INTO admin_audit_logs (
         id, actor_user_id, actor_handle, target_user_id, target_handle,
         action_type, previous_balance, amount_removed, new_balance, reason, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, 0, 0, 0, $7, $8)`,
      [
        `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
        actor.userId ?? 'system',
        cleanActor,
        existing.target_user_id ?? existing.link_group_id,
        targetLabel,
        isClearing ? 'punishment_revoked' : 'punishment_reactivated',
        `${existing.punishment_code} -> ${input.status}${cleanReason ? ` (${cleanReason})` : ''}`.slice(0, 500),
        nowIso,
      ],
    );
  });

  const detail = await getPunishmentDetail(db, existing.id);
  if (!detail) {
    return {ok: false, status: 404, error: 'Punishment record not found.'};
  }
  return {ok: true, punishment: detail.punishment};
}

export async function getPunishmentEvidenceBinary(
  db: MapleDatabase,
  evidenceId: string,
  requester: {userId: string; isStaff: boolean; account?: AccountView} | null,
): Promise<
  | {ok: true; evidenceType: string; originalName: string; mimeType: string; content: Buffer}
  | {ok: false; status: number; error: string}
> {
  if (!requester) {
    return {ok: false, status: 401, error: 'Authentication required.'};
  }
  const row = await db.queryOne<{
    id: string;
    punishment_id: string;
    evidence_type: string;
    original_name: string | null;
    mime_type: string | null;
    content_base64: string | null;
    target_user_id: string | null;
    target_discord_id: string | null;
    target_minecraft_uuid: string | null;
  }>(
    `SELECT ev.id, ev.punishment_id, ev.evidence_type, ev.original_name, ev.mime_type, ev.content_base64,
            p.target_user_id, p.target_discord_id, p.target_minecraft_uuid
     FROM maple_punishment_evidences ev
     JOIN maple_punishments p ON p.id = ev.punishment_id
     WHERE ev.id = $1`,
    [evidenceId],
  );
  if (!row || !row.content_base64) {
    return {ok: false, status: 404, error: 'Evidence file not found.'};
  }

  if (!requester.isStaff) {
    const ownsRecord =
      row.target_user_id === requester.userId ||
      (requester.account?.linkedDiscord?.discordUserId &&
        row.target_discord_id === requester.account.linkedDiscord.discordUserId) ||
      (requester.account?.linkedMinecraft?.minecraftUuid &&
        row.target_minecraft_uuid === requester.account.linkedMinecraft.minecraftUuid);
    if (!ownsRecord) {
      return {ok: false, status: 403, error: 'You do not have access to this evidence file.'};
    }
  }

  const content = Buffer.from(row.content_base64, 'base64');
  return {
    ok: true,
    evidenceType: row.evidence_type,
    originalName: (row.original_name || 'evidence').replace(/[^a-zA-Z0-9._-]/g, '_'),
    mimeType: row.mime_type || 'application/octet-stream',
    content,
  };
}

export async function listPunishmentsForAccount(
  db: MapleDatabase,
  account: AccountView,
): Promise<PunishmentRecordDto[]> {
  const matched = await findPunishmentsByAnyIdentifier(db, {
    userId: account.id,
    discordId: account.linkedDiscord?.discordUserId ?? null,
    minecraftUuid: account.linkedMinecraft?.minecraftUuid ?? null,
    handle: stripLeadingAt(account.handle),
    email: account.email,
  });
  if (matched.length === 0) return [];
  const groupIds = new Set(matched.map((m) => m.link_group_id));
  const rows = await db.queryAll<RawPunishmentRow>(
    `SELECT * FROM maple_punishments ORDER BY created_at DESC LIMIT 400`,
  );
  const filtered = rows.filter((r) => groupIds.has(r.link_group_id));
  const hydrated = await hydratePunishmentRows(db, filtered);
  return hydrated.map((item) => ({
    ...item,
    targetIp: null,
  }));
}

export function toPunishmentAppealSnapshot(pun: PunishmentRecordDto): PunishmentAppealSnapshot {
  return {
    id: pun.id,
    punishmentCode: pun.punishmentCode,
    platform: pun.platform,
    punishmentType: pun.punishmentType,
    punishmentTypeLabel: formatPunishmentTypeLabel(pun.punishmentType),
    offenseNumber: pun.offenseNumber,
    reasons: [...pun.reasons],
    reasonText: pun.reasonText,
    status: pun.status,
    issuedAtIso: pun.createdAtIso,
    expiresAtIso: pun.expiresAtIso,
    durationMinutes: pun.durationMinutes,
    issuedByHandle: pun.issuedByHandle ?? null,
    targetMinecraftUsername: pun.targetMinecraftUsername ?? null,
    targetDiscordUsername: pun.targetDiscordUsername ?? null,
  };
}

export async function listOpenAppealsByPunishmentIds(
  exec: SqlExecutor,
  punishmentIds: string[],
): Promise<Map<string, {id: string; ticketCode: string}>> {
  const result = new Map<string, {id: string; ticketCode: string}>();
  const uniqueIds = Array.from(new Set(punishmentIds.filter((id) => typeof id === 'string' && id.trim())));
  if (uniqueIds.length === 0) return result;
  const placeholders = uniqueIds.map((_, idx) => `$${idx + 1}`).join(', ');
  const rows = await exec.queryAll<{
    id: string;
    ticket_code: string;
    appeal_punishment_id: string;
  }>(
    `SELECT id, ticket_code, appeal_punishment_id
     FROM support_tickets
     WHERE appeal_punishment_id IN (${placeholders})
       AND COALESCE(workflow_status, 'new') NOT IN ('solved', 'closed')
     ORDER BY created_at DESC`,
    uniqueIds,
  );
  for (const row of rows) {
    if (row.appeal_punishment_id && !result.has(row.appeal_punishment_id)) {
      result.set(row.appeal_punishment_id, {
        id: row.id,
        ticketCode: row.ticket_code,
      });
    }
  }
  return result;
}

export async function enrichPunishmentsWithAppealEligibility(
  db: MapleDatabase,
  punishments: PunishmentRecordDto[],
): Promise<PunishmentRecordDto[]> {
  if (punishments.length === 0) return [];
  const openMap = await listOpenAppealsByPunishmentIds(
    db,
    punishments.map((p) => p.id),
  );
  return punishments.map((pun) => ({
    ...pun,
    appealEligibility: evaluatePunishmentAppealEligibility(pun, openMap.get(pun.id) ?? null),
  }));
}

export type PunishmentAppealContextResult =
  | {
      ok: true;
      punishment: PunishmentAppealSnapshot;
      recommendedCategorySlug: string;
      recommendedSubcategoryId: string | null;
      recommendedSubcategorySlug: string | null;
      suggestedSubject: string;
      eligibility: PunishmentAppealEligibility;
    }
  | {
      ok: false;
      status: number;
      code: 'PUNISHMENT_NOT_FOUND' | 'SUPPORT_BLACKLIST_NOT_APPEALABLE' | 'DUPLICATE_APPEAL' | 'PUNISHMENT_NOT_ELIGIBLE';
      error: string;
      existingTicketId?: string | null;
      existingTicketCode?: string | null;
    };

export async function getAccountPunishmentAppealContext(
  db: MapleDatabase,
  account: AccountView,
  punishmentRef: string,
): Promise<PunishmentAppealContextResult> {
  const ref = punishmentRef.trim();
  if (!ref) {
    return {
      ok: false,
      status: 404,
      code: 'PUNISHMENT_NOT_FOUND',
      error: 'Punishment record not found.',
    };
  }
  const owned = await listPunishmentsForAccount(db, account);
  const lowerRef = ref.toLowerCase();
  const match = owned.find(
    (p) => p.id === ref || p.punishmentCode.toLowerCase() === lowerRef,
  );
  if (!match) {
    return {
      ok: false,
      status: 404,
      code: 'PUNISHMENT_NOT_FOUND',
      error: 'Punishment record not found on your account.',
    };
  }

  if (isSupportBlacklistPunishment(match)) {
    return {
      ok: false,
      status: 403,
      code: 'SUPPORT_BLACKLIST_NOT_APPEALABLE',
      error: 'Support Blacklist punishments cannot be appealed through the Support Center.',
    };
  }

  const openMap = await listOpenAppealsByPunishmentIds(db, [match.id]);
  const existing = openMap.get(match.id) ?? null;
  const eligibility = evaluatePunishmentAppealEligibility(match, existing);

  if (!eligibility.eligible) {
    if (eligibility.code === 'DUPLICATE_APPEAL') {
      return {
        ok: false,
        status: 409,
        code: 'DUPLICATE_APPEAL',
        error: eligibility.reason ?? 'An open appeal already exists for this punishment.',
        existingTicketId: eligibility.existingTicketId,
        existingTicketCode: eligibility.existingTicketCode,
      };
    }
    return {
      ok: false,
      status: 400,
      code: 'PUNISHMENT_NOT_ELIGIBLE',
      error: eligibility.reason ?? 'This punishment is not eligible for appeal.',
    };
  }

  const sub = APPEAL_SUBCATEGORY_BY_PLATFORM[match.platform];
  return {
    ok: true,
    punishment: toPunishmentAppealSnapshot(match),
    recommendedCategorySlug: PUNISHMENT_APPEALS_CATEGORY_SLUG,
    recommendedSubcategoryId: sub?.id ?? null,
    recommendedSubcategorySlug: sub?.slug ?? null,
    suggestedSubject: buildPunishmentAppealSuggestedSubject(match),
    eligibility,
  };
}

export async function listPunishmentsByMinecraftUuid(
  db: MapleDatabase,
  rawMinecraftUuid: string,
): Promise<PunishmentRecordDto[]> {
  const normalized = rawMinecraftUuid.trim().toLowerCase().replace(/-/g, '');
  if (!/^[0-9a-f]{32}$/.test(normalized)) {
    return [];
  }
  const rows = await db.queryAll<RawPunishmentRow>(
    `SELECT * FROM maple_punishments
     WHERE LOWER(REPLACE(COALESCE(target_minecraft_uuid, ''), '-', '')) = $1
     ORDER BY created_at DESC
     LIMIT 100`,
    [normalized],
  );
  const hydrated = await hydratePunishmentRows(db, rows);
  return hydrated.map((item) => ({
    ...item,
    targetEmail: null,
    targetIp: null,
  }));
}

export async function findActiveIpBlock(
  db: MapleDatabase,
  rawIp: string | null | undefined,
  scope: 'account' | 'support',
): Promise<PunishmentRecordDto | null> {
  const ip = normalizeIpAddress(rawIp);
  if (!ip) return null;
  const rows =
    scope === 'account'
      ? await db.queryAll<RawPunishmentRow>(
          `SELECT * FROM maple_punishments
           WHERE target_ip = $1
             AND platform IN ('account', 'website')
             AND status = 'active'
             AND punishment_type IN ('block', 'temp_block', 'perm_ban', 'temp_ban')
           ORDER BY created_at DESC
           LIMIT 10`,
          [ip],
        )
      : await db.queryAll<RawPunishmentRow>(
          `SELECT * FROM maple_punishments
           WHERE target_ip = $1
             AND platform = 'support'
             AND status = 'active'
             AND punishment_type = 'blacklist'
           ORDER BY created_at DESC
           LIMIT 10`,
          [ip],
        );
  const active = rows.find((r) => effectiveStatus(r) === 'active');
  if (!active) return null;
  const hydrated = await hydratePunishmentRows(db, [active]);
  return hydrated[0] ?? null;
}

export async function checkSupportBlacklist(
  db: MapleDatabase,
  ids: {
    userId?: string | null;
    discordId?: string | null;
    minecraftUuid?: string | null;
    email?: string | null;
    ip?: string | null;
  },
): Promise<PunishmentRecordDto | null> {
  const clauses: string[] = [];
  const params: SqlParam[] = [];
  const normalizedIp = normalizeIpAddress(ids.ip);

  if (ids.userId) {
    params.push(ids.userId);
    clauses.push(`target_user_id = $${params.length}`);
  }
  if (ids.discordId) {
    params.push(ids.discordId);
    clauses.push(`target_discord_id = $${params.length}`);
  }
  if (ids.minecraftUuid) {
    params.push(ids.minecraftUuid.toLowerCase().replace(/-/g, ''));
    clauses.push(`LOWER(REPLACE(COALESCE(target_minecraft_uuid, ''), '-', '')) = $${params.length}`);
  }
  if (ids.email) {
    params.push(ids.email.trim().toLowerCase());
    clauses.push(`LOWER(COALESCE(target_email, '')) = $${params.length}`);
  }
  if (normalizedIp) {
    params.push(normalizedIp);
    clauses.push(`target_ip = $${params.length}`);
  }
  if (clauses.length === 0) return null;

  const rows = await db.queryAll<RawPunishmentRow>(
    `SELECT * FROM maple_punishments
     WHERE platform = 'support'
       AND status = 'active'
       AND punishment_type = 'blacklist'
       AND (${clauses.join(' OR ')})
     ORDER BY created_at DESC
     LIMIT 15`,
    params,
  );
  const active = rows.find((r) => effectiveStatus(r) === 'active');
  if (!active) return null;
  const hydrated = await hydratePunishmentRows(db, [active]);
  return hydrated[0] ?? null;
}

export async function listSupportBlacklist(db: MapleDatabase): Promise<PunishmentRecordDto[]> {
  const rows = await db.queryAll<RawPunishmentRow>(
    `SELECT * FROM maple_punishments
     WHERE platform = 'support'
       AND punishment_type = 'blacklist'
       AND status = 'active'
     ORDER BY expires_at ASC, created_at DESC
     LIMIT 200`,
  );
  const active = rows.filter((r) => effectiveStatus(r) === 'active');
  return hydratePunishmentRows(db, active);
}

export async function updatePunishmentNotificationStatuses(
  db: MapleDatabase,
  punishmentId: string,
  statuses: {discord?: string | null; email?: string | null},
): Promise<void> {
  await db.execute(
    `UPDATE maple_punishments
     SET notify_discord_status = COALESCE($1, notify_discord_status),
         notify_email_status = COALESCE($2, notify_email_status),
         updated_at = $3
     WHERE id = $4`,
    [statuses.discord ?? null, statuses.email ?? null, new Date().toISOString(), punishmentId],
  );
}
