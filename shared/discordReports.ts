export type ReportSourceType = 'discord_report' | 'auto_detection' | 'member_report';

export type ReportResolutionType =
  | 'not_a_violation'
  | 'punishment'
  | 'converted_to_case'
  | 'dismissed';

export type ReportIdentityLinkStatus = 'linked' | 'unlinked' | 'ambiguous';

export const REPORT_SOURCE_LABELS: Record<ReportSourceType, string> = {
  discord_report: 'Discord Report',
  auto_detection: 'Auto Detection',
  member_report: 'Member Report',
};

export const ALLOWED_REPORT_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

export const MAX_REPORT_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

export interface ReportEvidenceValidationInput {
  base64?: string | null;
  mimeType?: string | null;
  fileName?: string | null;
  imageUrl?: string | null;
}

export interface ValidatedReportImageEvidence {
  imageBase64: string | null;
  imageMime: string | null;
  imageName: string | null;
  imageUrl: string | null;
  sizeBytes: number | null;
}

export function isSafeHttpUrl(raw: string | null | undefined): boolean {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function sanitizeReportFileName(raw: string | null | undefined, fallback = 'discord-evidence.png'): string {
  if (!raw || typeof raw !== 'string') return fallback;
  const base = raw.trim().split(/[/\\]/).pop() ?? '';
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
  return cleaned || fallback;
}

function detectImageMimeFromMagicBytes(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // GIF: GIF87a / GIF89a
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
    return 'image/gif';
  }
  // WEBP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

function extForMime(mime: string): string {
  switch (mime) {
    case 'image/jpeg':
      return '.jpg';
    case 'image/webp':
      return '.webp';
    case 'image/gif':
      return '.gif';
    default:
      return '.png';
  }
}

export function validateReportImageEvidence(
  input: ReportEvidenceValidationInput,
): {ok: true; value: ValidatedReportImageEvidence} | {ok: false; error: string} {
  const rawBase64Input = typeof input.base64 === 'string' ? input.base64.trim() : '';
  const dataUrlMatch = rawBase64Input.match(/^data:([^;]+);base64,(.+)$/is);
  const declaredMimeRaw = dataUrlMatch
    ? dataUrlMatch[1].trim().toLowerCase()
    : typeof input.mimeType === 'string'
      ? input.mimeType.trim().toLowerCase()
      : '';
  const strippedBase64 = dataUrlMatch ? dataUrlMatch[2].replace(/\s+/g, '') : rawBase64Input.replace(/\s+/g, '');

  const rawUrl = typeof input.imageUrl === 'string' ? input.imageUrl.trim() : '';
  if (rawUrl && !isSafeHttpUrl(rawUrl)) {
    return {ok: false, error: 'Evidence image URL must use http:// or https://.'};
  }

  if (!strippedBase64) {
    return {
      ok: true,
      value: {
        imageBase64: null,
        imageMime: rawUrl ? (ALLOWED_REPORT_IMAGE_MIMES.has(declaredMimeRaw) ? declaredMimeRaw : null) : null,
        imageName: rawUrl ? sanitizeReportFileName(input.fileName, 'discord-evidence.png') : null,
        imageUrl: rawUrl ? rawUrl.slice(0, 600) : null,
        sizeBytes: null,
      },
    };
  }

  if (strippedBase64.length > Math.ceil((MAX_REPORT_IMAGE_BYTES * 4) / 3) + 128) {
    return {ok: false, error: 'Evidence screenshot must be 5 MB or smaller.'};
  }

  const buf = Buffer.from(strippedBase64, 'base64');
  if (buf.length === 0) {
    return {ok: false, error: 'Evidence screenshot data is empty or invalid base64.'};
  }
  if (buf.length > MAX_REPORT_IMAGE_BYTES) {
    return {ok: false, error: 'Evidence screenshot must be 5 MB or smaller.'};
  }

  const sniffedMime = detectImageMimeFromMagicBytes(buf);
  if (!sniffedMime || !ALLOWED_REPORT_IMAGE_MIMES.has(sniffedMime)) {
    return {
      ok: false,
      error: 'Evidence screenshot must be a valid PNG, JPEG, WEBP, or GIF image.',
    };
  }

  if (declaredMimeRaw && declaredMimeRaw !== sniffedMime && !(declaredMimeRaw === 'image/jpg' && sniffedMime === 'image/jpeg')) {
    return {
      ok: false,
      error: 'Evidence screenshot MIME type does not match the image contents.',
    };
  }

  return {
    ok: true,
    value: {
      imageBase64: buf.toString('base64'),
      imageMime: sniffedMime,
      imageName: sanitizeReportFileName(input.fileName, `discord-evidence${extForMime(sniffedMime)}`),
      imageUrl: rawUrl ? rawUrl.slice(0, 600) : null,
      sizeBytes: buf.length,
    },
  };
}

export function canReviewDiscordReport(
  status: string | null | undefined,
  linkedPunishmentId: string | null | undefined,
): boolean {
  if (linkedPunishmentId && linkedPunishmentId.trim()) return false;
  return status === 'open' || status === 'reviewing';
}

export interface ReportContextSummaryInput {
  id: string;
  source?: string | null;
  targetDiscordId: string;
  targetUsername: string;
  linkedMinecraftUsername?: string | null;
  linkedMinecraftUuid?: string | null;
  channelName?: string | null;
  channelId?: string | null;
  messageId?: string | null;
  messageTimestampIso?: string | null;
  messageContent?: string | null;
  evidenceText?: string | null;
  reason: string;
}

export function formatReportEvidenceSummary(report: ReportContextSummaryInput): string {
  const lines: string[] = [
    `Source: Discord Report (${report.id})`,
    `Discord User: ${report.targetUsername} (${report.targetDiscordId})`,
  ];
  if (report.linkedMinecraftUsername || report.linkedMinecraftUuid) {
    lines.push(
      `Linked Minecraft: ${report.linkedMinecraftUsername ?? 'Unknown'}${
        report.linkedMinecraftUuid ? ` (${report.linkedMinecraftUuid})` : ''
      }`,
    );
  } else {
    lines.push('Linked Minecraft: Not linked');
  }
  if (report.channelName || report.channelId) {
    const chLabel = report.channelName ? `#${report.channelName}` : 'Unknown channel';
    lines.push(`Channel: ${chLabel}${report.channelId ? ` (${report.channelId})` : ''}`);
  }
  if (report.messageId) {
    lines.push(`Message ID: ${report.messageId}`);
  }
  if (report.messageTimestampIso) {
    lines.push(`Message Timestamp: ${report.messageTimestampIso}`);
  }
  lines.push(`Report Reason: ${report.reason}`);
  const body = (report.messageContent ?? report.evidenceText ?? '').trim();
  if (body) {
    lines.push('', 'Original Message:', body);
  }
  return lines.join('\n').slice(0, 3900);
}

export function buildReportPunishmentContextNote(report: ReportContextSummaryInput): string {
  const ch = report.channelName ? `#${report.channelName}` : report.channelId ? `channel ${report.channelId}` : 'Discord';
  const snippet = (report.messageContent ?? report.evidenceText ?? '').trim().slice(0, 280);
  if (snippet) {
    return `[Discord Report ${report.id}] in ${ch}: "${snippet}"`;
  }
  return `[Discord Report ${report.id}] ${report.reason}`.slice(0, 400);
}

export interface DiscordReportPunishmentPrefill {
  reportId: string;
  source: 'Discord Report';
  sourceType: ReportSourceType;
  targetDiscordId: string;
  targetDiscordUsername: string;
  identityLinkStatus: ReportIdentityLinkStatus;
  identityWarning: string | null;
  candidate: {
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
  } | null;
  reason: string;
  channelId: string | null;
  channelName: string | null;
  messageId: string | null;
  messageContent: string | null;
  messageTimestampIso: string | null;
  evidenceText: string | null;
  hasEvidenceImage: boolean;
  evidenceImageUrl: string | null;
  evidenceImageName: string | null;
  suggestedNote: string;
  evidenceSummary: string;
}
