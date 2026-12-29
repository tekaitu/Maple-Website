export const HOMEPAGE_ASSET_SLOTS = ['heroBackdrop', 'hero', 'showcase', 'launcher'] as const;
export type HomepageAssetSlot = (typeof HOMEPAGE_ASSET_SLOTS)[number];

export type CompetitorLogoKey = 'lunar' | 'feather' | 'optifine' | 'generic';

export interface HomepageSectionVisibility {
  showHeroPreview: boolean;
  showModsMarquee: boolean;
  showFpsComparison: boolean;
  showReviews: boolean;
  showLauncher: boolean;
  showCoreFeatures: boolean;
  showShowcase: boolean;
  showCommunityStats: boolean;
  showDownload: boolean;
  showStorePreview: boolean;
  showDiscord: boolean;
  showFaq: boolean;
}

export interface HomepageCopy {
  heroTitlePrefix: string;
  heroTitleHighlight: string;
  heroSubtitle: string;
  heroNote: string;
  heroFrameLabel: string;
  fpsTitlePrefix: string;
  fpsTitleHighlight: string;
  fpsSubtitle: string;
  fpsFootnote: string;
  reviewsEyebrow: string;
  reviewsTitle: string;
  reviewsSubtitle: string;
  launcherTitlePrefix: string;
  launcherTitleHighlight: string;
  launcherSubtitle: string;
  showcaseEyebrow: string;
  showcaseTitle: string;
  showcaseSubtitle: string;
}

export interface FpsCompetitorEntry {
  id: string;
  name: string;
  mapleFps: number;
  competitorFps: number;
  logoKey: CompetitorLogoKey;
  feedbackRef?: string;
  sourceLabel?: string;
  verifiedFromFeedback?: boolean;
}

export interface FpsRigBenchmarkEntry {
  id: string;
  tierLabel: string;
  mapleFps: number;
  otherFps: number;
  maxFps: number;
  otherName: string;
  logoKey: CompetitorLogoKey;
  cpu: string;
  gpu: string;
  feedbackRef?: string;
  sourceLabel?: string;
  verifiedFromFeedback?: boolean;
}

export interface PlayerFeedbackReviewEntry {
  id: string;
  author: string;
  lines: string[];
  highlight: string;
  reactionCount?: number;
  avatarInitials: string;
  avatarUrl?: string | null;
  screenshotUrl?: string | null;
  feedbackRef?: string;
  sourceLabel?: string;
  verifiedFromFeedback?: boolean;
}

export interface HomepageAssetsDto {
  heroBackdropImageUrl: string | null;
  heroImageUrl: string | null;
  showcaseImageUrl: string | null;
  launcherImageUrl: string | null;
}

export interface HomepageConfigDto {
  visibility: HomepageSectionVisibility;
  copy: HomepageCopy;
  fpsCompetitors: FpsCompetitorEntry[];
  fpsRigBenchmarks: FpsRigBenchmarkEntry[];
  reviews: PlayerFeedbackReviewEntry[];
  assets: HomepageAssetsDto;
  updatedAtIso: string | null;
  updatedByHandle: string | null;
}

export interface HomepageConfigPatch {
  visibility?: Partial<HomepageSectionVisibility>;
  copy?: Partial<HomepageCopy>;
  fpsCompetitors?: FpsCompetitorEntry[];
  fpsRigBenchmarks?: FpsRigBenchmarkEntry[];
  reviews?: PlayerFeedbackReviewEntry[];
}

export const HOMEPAGE_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const HOMEPAGE_MAX_COMPETITORS = 12;
export const HOMEPAGE_MAX_RIG_BENCHMARKS = 24;
export const HOMEPAGE_MAX_REVIEWS = 40;

export const DEFAULT_HOMEPAGE_VISIBILITY: HomepageSectionVisibility = {
  showHeroPreview: true,
  showModsMarquee: true,
  showFpsComparison: false,
  showReviews: false,
  showLauncher: true,
  showCoreFeatures: false,
  showShowcase: true,
  showCommunityStats: true,
  showDownload: true,
  showStorePreview: true,
  showDiscord: true,
  showFaq: true,
};

export const DEFAULT_HOMEPAGE_COPY: HomepageCopy = {
  heroTitlePrefix: 'Maple',
  heroTitleHighlight: 'BORN FROM DISCONTENT.',
  heroSubtitle:
    'Maple Client ships maximum FPS optimizations and clean HUD modules across all Minecraft versions, built open source and community driven.',
  heroNote: 'Supports all Minecraft versions (1.8.9 – 1.21.4+) · Windows, macOS & Linux in Beta Access.',
  heroFrameLabel: 'v0.4.0 · All Minecraft Versions',
  fpsTitlePrefix: 'Real Player',
  fpsTitleHighlight: 'Performance',
  fpsSubtitle:
    'Client comparisons and hardware benchmarks compiled directly from verified player feedback submissions.',
  fpsFootnote:
    'Benchmarks are sourced from verified player feedback submissions across real hardware configurations.',
  reviewsEyebrow: 'Player Reviews',
  reviewsTitle: 'Real feedback from Maple Client players.',
  reviewsSubtitle:
    'Verified feedback submitted by players running Maple Client on everyday hardware and high-refresh setups.',
  launcherTitlePrefix: 'The Perfect',
  launcherTitleHighlight: 'Launcher',
  launcherSubtitle:
    'With zero unnecessary bloat, the Maple Launcher supports all Minecraft versions from 1.8.9 to 1.21.4+ so managing profiles and launches stays instant.',
  showcaseEyebrow: 'HUD & Client Interface',
  showcaseTitle: 'Clean HUD and interface from the moment you launch.',
  showcaseSubtitle:
    'Maple Client keeps every screen clean and responsive with quick-pin servers, account switching, cosmetics, and screenshots right at your fingertips.',
};

export const DEFAULT_HOMEPAGE_CONFIG: HomepageConfigDto = {
  visibility: {...DEFAULT_HOMEPAGE_VISIBILITY},
  copy: {...DEFAULT_HOMEPAGE_COPY},
  fpsCompetitors: [],
  fpsRigBenchmarks: [],
  reviews: [],
  assets: {
    heroBackdropImageUrl: null,
    heroImageUrl: null,
    showcaseImageUrl: null,
    launcherImageUrl: null,
  },
  updatedAtIso: null,
  updatedByHandle: null,
};

const VALID_LOGO_KEYS = new Set<string>(['lunar', 'feather', 'optifine', 'generic']);
const VALID_SLOT_SET = new Set<string>(HOMEPAGE_ASSET_SLOTS);

export function isHomepageAssetSlot(value: string | null | undefined): value is HomepageAssetSlot {
  return typeof value === 'string' && VALID_SLOT_SET.has(value);
}

/**
 * Computes percentage FPS gain of Maple over another client.
 * Returns null when inputs are invalid or otherFps <= 0 to prevent NaN / Infinity.
 */
export function computeFpsGainPercent(mapleFps: number, otherFps: number): number | null {
  if (!Number.isFinite(mapleFps) || !Number.isFinite(otherFps)) return null;
  if (mapleFps < 0 || otherFps <= 0) return null;
  return Math.round(((mapleFps - otherFps) / otherFps) * 100);
}

/**
 * Computes a clamped 0-100 progress bar percentage safely.
 */
export function computeBarPercent(value: number, maxValue: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(maxValue) || maxValue <= 0 || value <= 0) {
    return 0;
  }
  return Math.min(100, Math.max(0, Math.round((value / maxValue) * 100)));
}

export function isValidSafeAssetUrl(raw: string | null | undefined): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 512) return false;
  if (/[\r\n\0\\]/.test(trimmed)) return false;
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

export function deriveAuthorInitials(author: string): string {
  const cleaned = author
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (cleaned.length === 0) return 'MP';
  if (cleaned.length === 1) return cleaned[0].slice(0, 2).toUpperCase();
  return `${cleaned[0][0] ?? ''}${cleaned[1][0] ?? ''}`.toUpperCase() || 'MP';
}

function cleanText(raw: unknown, maxLen: number, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  return raw.replace(/\r\n/g, '\n').trim().slice(0, maxLen);
}

function cleanOptionalText(raw: unknown, maxLen: number): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim().slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : undefined;
}

function cleanId(raw: unknown, fallbackPrefix: string, index: number): string {
  if (typeof raw === 'string') {
    const slug = raw
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64);
    if (slug.length >= 2) return slug;
  }
  return `${fallbackPrefix}-${index + 1}`;
}

function cleanPositiveInt(raw: unknown, maxVal: number): number | null {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return null;
  const rounded = Math.round(n);
  if (rounded <= 0 || rounded > maxVal) return null;
  return rounded;
}

function normalizeLogoKey(raw: unknown): CompetitorLogoKey {
  if (typeof raw === 'string' && VALID_LOGO_KEYS.has(raw.trim().toLowerCase())) {
    return raw.trim().toLowerCase() as CompetitorLogoKey;
  }
  return 'generic';
}

function ensureUniqueIds<T extends {id: string}>(items: T[]): T[] {
  const used = new Set<string>();
  return items.map((item, idx) => {
    let id = item.id || `item-${idx + 1}`;
    let counter = 2;
    while (used.has(id)) {
      id = `${item.id}-${counter}`.slice(0, 64);
      counter += 1;
    }
    used.add(id);
    return {...item, id};
  });
}

function sanitizeCompetitors(raw: unknown): {ok: true; items: FpsCompetitorEntry[]} | {ok: false; error: string} {
  if (!Array.isArray(raw)) {
    return {ok: false, error: 'FPS competitors must be a list.'};
  }
  if (raw.length > HOMEPAGE_MAX_COMPETITORS) {
    return {ok: false, error: `You can add up to ${HOMEPAGE_MAX_COMPETITORS} client comparisons.`};
  }
  const parsed: FpsCompetitorEntry[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const entry = raw[i];
    if (!entry || typeof entry !== 'object') {
      return {ok: false, error: `Competitor entry #${i + 1} is invalid.`};
    }
    const obj = entry as Record<string, unknown>;
    const name = cleanText(obj.name, 60);
    if (!name) {
      return {ok: false, error: `Competitor entry #${i + 1} needs a client name.`};
    }
    const mapleFps = cleanPositiveInt(obj.mapleFps, 10000);
    const competitorFps = cleanPositiveInt(obj.competitorFps, 10000);
    if (mapleFps === null || competitorFps === null) {
      return {ok: false, error: `Competitor "${name}" needs valid positive FPS numbers.`};
    }
    parsed.push({
      id: cleanId(obj.id, 'comp', i),
      name,
      mapleFps,
      competitorFps,
      logoKey: normalizeLogoKey(obj.logoKey),
      feedbackRef: cleanOptionalText(obj.feedbackRef, 80),
      sourceLabel: cleanOptionalText(obj.sourceLabel, 80),
      verifiedFromFeedback: obj.verifiedFromFeedback === true,
    });
  }
  return {ok: true, items: ensureUniqueIds(parsed)};
}

function sanitizeRigBenchmarks(raw: unknown): {ok: true; items: FpsRigBenchmarkEntry[]} | {ok: false; error: string} {
  if (!Array.isArray(raw)) {
    return {ok: false, error: 'Hardware benchmarks must be a list.'};
  }
  if (raw.length > HOMEPAGE_MAX_RIG_BENCHMARKS) {
    return {ok: false, error: `You can add up to ${HOMEPAGE_MAX_RIG_BENCHMARKS} hardware benchmarks.`};
  }
  const parsed: FpsRigBenchmarkEntry[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const entry = raw[i];
    if (!entry || typeof entry !== 'object') {
      return {ok: false, error: `Benchmark entry #${i + 1} is invalid.`};
    }
    const obj = entry as Record<string, unknown>;
    const tierLabel = cleanText(obj.tierLabel, 60);
    const otherName = cleanText(obj.otherName, 60);
    const cpu = cleanText(obj.cpu, 80);
    const gpu = cleanText(obj.gpu, 80);
    if (!tierLabel || !otherName) {
      return {ok: false, error: `Benchmark entry #${i + 1} needs a rig label and compared client.`};
    }
    const mapleFps = cleanPositiveInt(obj.mapleFps, 10000);
    const otherFps = cleanPositiveInt(obj.otherFps, 10000);
    if (mapleFps === null || otherFps === null) {
      return {ok: false, error: `Benchmark "${tierLabel}" needs valid positive FPS numbers.`};
    }
    const requestedMax = cleanPositiveInt(obj.maxFps, 12000);
    const maxFps = Math.max(mapleFps, otherFps, requestedMax ?? 0);
    parsed.push({
      id: cleanId(obj.id, 'rig', i),
      tierLabel,
      mapleFps,
      otherFps,
      maxFps,
      otherName,
      logoKey: normalizeLogoKey(obj.logoKey),
      cpu: cpu || 'Unspecified CPU',
      gpu: gpu || 'Unspecified GPU',
      feedbackRef: cleanOptionalText(obj.feedbackRef, 80),
      sourceLabel: cleanOptionalText(obj.sourceLabel, 80),
      verifiedFromFeedback: obj.verifiedFromFeedback === true,
    });
  }
  return {ok: true, items: ensureUniqueIds(parsed)};
}

function sanitizeReviews(raw: unknown): {ok: true; items: PlayerFeedbackReviewEntry[]} | {ok: false; error: string} {
  if (!Array.isArray(raw)) {
    return {ok: false, error: 'Reviews must be a list.'};
  }
  if (raw.length > HOMEPAGE_MAX_REVIEWS) {
    return {ok: false, error: `You can add up to ${HOMEPAGE_MAX_REVIEWS} reviews.`};
  }
  const parsed: PlayerFeedbackReviewEntry[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const entry = raw[i];
    if (!entry || typeof entry !== 'object') {
      return {ok: false, error: `Review entry #${i + 1} is invalid.`};
    }
    const obj = entry as Record<string, unknown>;
    const author = cleanText(obj.author, 50);
    if (!author) {
      return {ok: false, error: `Review entry #${i + 1} needs an author name.`};
    }
    const rawLines = Array.isArray(obj.lines)
      ? obj.lines
      : typeof obj.lines === 'string'
        ? obj.lines.split('\n')
        : [];
    const lines = rawLines
      .map((line) => cleanText(line, 260))
      .filter((line) => line.length > 0)
      .slice(0, 6);
    if (lines.length === 0) {
      return {ok: false, error: `Review by "${author}" needs message text.`};
    }
    const avatarUrl =
      typeof obj.avatarUrl === 'string' && obj.avatarUrl.trim().length > 0
        ? isValidSafeAssetUrl(obj.avatarUrl)
          ? obj.avatarUrl.trim()
          : null
        : null;
    if (typeof obj.avatarUrl === 'string' && obj.avatarUrl.trim().length > 0 && avatarUrl === null) {
      return {ok: false, error: `Review by "${author}" has an invalid avatar URL.`};
    }
    const screenshotUrl =
      typeof obj.screenshotUrl === 'string' && obj.screenshotUrl.trim().length > 0
        ? isValidSafeAssetUrl(obj.screenshotUrl)
          ? obj.screenshotUrl.trim()
          : null
        : null;
    if (typeof obj.screenshotUrl === 'string' && obj.screenshotUrl.trim().length > 0 && screenshotUrl === null) {
      return {ok: false, error: `Review by "${author}" has an invalid screenshot URL.`};
    }
    const reactionCount =
      obj.reactionCount !== undefined && obj.reactionCount !== null && obj.reactionCount !== ''
        ? cleanPositiveInt(obj.reactionCount, 99999) ?? undefined
        : undefined;
    const rawInitials = cleanText(obj.avatarInitials, 3).toUpperCase();
    parsed.push({
      id: cleanId(obj.id, 'review', i),
      author,
      lines,
      highlight: cleanText(obj.highlight, 60, 'Verified Feedback'),
      reactionCount,
      avatarInitials: rawInitials || deriveAuthorInitials(author),
      avatarUrl,
      screenshotUrl,
      feedbackRef: cleanOptionalText(obj.feedbackRef, 80),
      sourceLabel: cleanOptionalText(obj.sourceLabel, 80),
      verifiedFromFeedback: obj.verifiedFromFeedback === true,
    });
  }
  return {ok: true, items: ensureUniqueIds(parsed)};
}

export function sanitizeHomepageConfigPatch(
  current: HomepageConfigDto,
  patch: unknown,
): {ok: true; next: Omit<HomepageConfigDto, 'assets' | 'updatedAtIso' | 'updatedByHandle'>} | {ok: false; error: string} {
  if (!patch || typeof patch !== 'object') {
    return {ok: false, error: 'Homepage configuration update must be an object.'};
  }
  const obj = patch as Record<string, unknown>;

  const nextVisibility: HomepageSectionVisibility = {...current.visibility};
  if (obj.visibility !== undefined) {
    if (!obj.visibility || typeof obj.visibility !== 'object') {
      return {ok: false, error: 'Visibility settings must be an object.'};
    }
    const v = obj.visibility as Record<string, unknown>;
    (Object.keys(DEFAULT_HOMEPAGE_VISIBILITY) as Array<keyof HomepageSectionVisibility>).forEach((key) => {
      if (typeof v[key] === 'boolean') {
        nextVisibility[key] = v[key];
      }
    });
  }

  const nextCopy: HomepageCopy = {...current.copy};
  if (obj.copy !== undefined) {
    if (!obj.copy || typeof obj.copy !== 'object') {
      return {ok: false, error: 'Copy settings must be an object.'};
    }
    const c = obj.copy as Record<string, unknown>;
    const limits: Record<keyof HomepageCopy, number> = {
      heroTitlePrefix: 60,
      heroTitleHighlight: 80,
      heroSubtitle: 260,
      heroNote: 180,
      heroFrameLabel: 80,
      fpsTitlePrefix: 60,
      fpsTitleHighlight: 60,
      fpsSubtitle: 260,
      fpsFootnote: 240,
      reviewsEyebrow: 50,
      reviewsTitle: 100,
      reviewsSubtitle: 240,
      launcherTitlePrefix: 60,
      launcherTitleHighlight: 60,
      launcherSubtitle: 260,
      showcaseEyebrow: 60,
      showcaseTitle: 120,
      showcaseSubtitle: 260,
    };
    (Object.keys(limits) as Array<keyof HomepageCopy>).forEach((key) => {
      if (typeof c[key] === 'string') {
        const cleaned = cleanText(c[key], limits[key], DEFAULT_HOMEPAGE_COPY[key]);
        nextCopy[key] = cleaned || DEFAULT_HOMEPAGE_COPY[key];
      }
    });
  }

  let nextCompetitors = current.fpsCompetitors;
  if (obj.fpsCompetitors !== undefined) {
    const res = sanitizeCompetitors(obj.fpsCompetitors);
    if (!res.ok) return res;
    nextCompetitors = res.items;
  }

  let nextRigBenchmarks = current.fpsRigBenchmarks;
  if (obj.fpsRigBenchmarks !== undefined) {
    const res = sanitizeRigBenchmarks(obj.fpsRigBenchmarks);
    if (!res.ok) return res;
    nextRigBenchmarks = res.items;
  }

  let nextReviews = current.reviews;
  if (obj.reviews !== undefined) {
    const res = sanitizeReviews(obj.reviews);
    if (!res.ok) return res;
    nextReviews = res.items;
  }

  return {
    ok: true,
    next: {
      visibility: nextVisibility,
      copy: nextCopy,
      fpsCompetitors: nextCompetitors,
      fpsRigBenchmarks: nextRigBenchmarks,
      reviews: nextReviews,
    },
  };
}

export function parseHomepageConfigFromJson(
  rawJson: string | null | undefined,
  assets: HomepageAssetsDto,
  meta: {updatedAtIso: string | null; updatedByHandle: string | null} = {
    updatedAtIso: null,
    updatedByHandle: null,
  },
): HomepageConfigDto {
  const base: HomepageConfigDto = {
    visibility: {...DEFAULT_HOMEPAGE_VISIBILITY},
    copy: {...DEFAULT_HOMEPAGE_COPY},
    fpsCompetitors: [],
    fpsRigBenchmarks: [],
    reviews: [],
    assets: {...assets},
    updatedAtIso: meta.updatedAtIso,
    updatedByHandle: meta.updatedByHandle,
  };
  if (!rawJson) return base;
  try {
    const parsed = JSON.parse(rawJson) as unknown;
    const result = sanitizeHomepageConfigPatch(base, parsed);
    if (!result.ok) return base;
    const parsedCopy = {...result.next.copy};
    if (parsedCopy.heroTitleHighlight.trim().toLowerCase() === 'built for pure fps.' || parsedCopy.heroTitleHighlight.trim().toLowerCase() === 'built for pure fps') {
      parsedCopy.heroTitleHighlight = DEFAULT_HOMEPAGE_COPY.heroTitleHighlight;
      if (parsedCopy.heroTitlePrefix.trim() === 'Maple —' || parsedCopy.heroTitlePrefix.trim() === 'Maple -') {
        parsedCopy.heroTitlePrefix = DEFAULT_HOMEPAGE_COPY.heroTitlePrefix;
      }
    }
    return {
      ...result.next,
      copy: parsedCopy,
      assets: {...assets},
      updatedAtIso: meta.updatedAtIso,
      updatedByHandle: meta.updatedByHandle,
    };
  } catch {
    return base;
  }
}

export function detectAllowedImageMimeFromBytes(bytes: Uint8Array): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (bytes.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}
