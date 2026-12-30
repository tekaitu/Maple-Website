export const SUPPORT_KB_ICON_OPTIONS = [
  {value: 'BookOpen', label: 'Book'},
  {value: 'Rocket', label: 'Rocket'},
  {value: 'UserCheck', label: 'Account'},
  {value: 'Cpu', label: 'Performance'},
  {value: 'ShoppingBag', label: 'Store'},
  {value: 'Shield', label: 'Shield'},
  {value: 'ShieldCheck', label: 'Verified'},
  {value: 'Wrench', label: 'Tools'},
  {value: 'Sparkles', label: 'Cosmetics'},
  {value: 'LifeBuoy', label: 'Support'},
  {value: 'Download', label: 'Download'},
  {value: 'Gauge', label: 'FPS'},
  {value: 'Bug', label: 'Bug'},
  {value: 'Receipt', label: 'Billing'},
  {value: 'HelpCircle', label: 'Help'},
  {value: 'FileText', label: 'Guide'},
  {value: 'Settings', label: 'Settings'},
  {value: 'Layers', label: 'Mods'},
  {value: 'MessageSquare', label: 'Chat'},
  {value: 'Lock', label: 'Security'},
  {value: 'CreditCard', label: 'Payment'},
  {value: 'Gamepad2', label: 'Gameplay'},
  {value: 'KeyRound', label: 'Access'},
  {value: 'Zap', label: 'Quick Tip'},
] as const;

export type SupportKbIconName = (typeof SUPPORT_KB_ICON_OPTIONS)[number]['value'];

const VALID_KB_ICON_NAMES = new Set<string>(SUPPORT_KB_ICON_OPTIONS.map((option) => option.value));

export function normalizeKbIconName(raw: unknown): SupportKbIconName | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (VALID_KB_ICON_NAMES.has(trimmed)) {
    return trimmed as SupportKbIconName;
  }
  const lower = trimmed.toLowerCase();
  const match = SUPPORT_KB_ICON_OPTIONS.find((option) => option.value.toLowerCase() === lower);
  return match ? match.value : null;
}

export function sanitizeKbImageUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1000) return null;
  // Reject control characters, whitespace inside URLs, or quote/angle injection chars.
  if (/[\u0000-\u001F\u007F\s<>"'`\\]/.test(trimmed)) {
    return null;
  }
  if (trimmed.startsWith('/')) {
    // Reject protocol-relative URLs like //evil.example
    if (trimmed.startsWith('//')) return null;
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return trimmed;
  } catch {
    return null;
  }
}

export interface SortableKbArticle {
  viewsCount: number;
  helpfulYes?: number;
  updatedAtIso?: string | null;
  publishedAtIso?: string | null;
  isPopular?: boolean;
  title?: string;
}

export const SUPPORT_KB_SORT_OPTIONS = [
  {value: 'best_match', label: 'Best Match'},
  {value: 'most_views', label: 'Most Views'},
  {value: 'newest', label: 'Newest First'},
  {value: 'oldest', label: 'Oldest First'},
] as const;

export type KbArticleSortOrder = (typeof SUPPORT_KB_SORT_OPTIONS)[number]['value'];

const VALID_KB_SORT_ORDERS = new Set<string>(
  SUPPORT_KB_SORT_OPTIONS.map((option) => option.value),
);

export function normalizeKbSortOrder(raw: unknown): KbArticleSortOrder {
  if (typeof raw === 'string') {
    const trimmed = raw.trim().toLowerCase();
    if (VALID_KB_SORT_ORDERS.has(trimmed)) {
      return trimmed as KbArticleSortOrder;
    }
  }
  return 'best_match';
}

function getArticleTimestampMs(article: SortableKbArticle): number | null {
  const raw = article.updatedAtIso || article.publishedAtIso || null;
  if (!raw) return null;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

export function sortKbArticlesByViews<T extends SortableKbArticle>(articles: readonly T[]): T[] {
  return [...articles].sort((a, b) => {
    const viewDiff = (Number(b.viewsCount) || 0) - (Number(a.viewsCount) || 0);
    if (viewDiff !== 0) return viewDiff;
    const helpfulDiff = (Number(b.helpfulYes) || 0) - (Number(a.helpfulYes) || 0);
    if (helpfulDiff !== 0) return helpfulDiff;
    const timeA = getArticleTimestampMs(a) ?? 0;
    const timeB = getArticleTimestampMs(b) ?? 0;
    if (timeB !== timeA) return timeB - timeA;
    return (a.title ?? '').localeCompare(b.title ?? '');
  });
}

export function sortKbArticles<T extends SortableKbArticle>(
  articles: readonly T[],
  sortOrder: KbArticleSortOrder,
  hasSearchQuery = false,
): T[] {
  switch (sortOrder) {
    case 'most_views':
      return sortKbArticlesByViews(articles);
    case 'newest':
      return [...articles].sort((a, b) => {
        const timeA = getArticleTimestampMs(a);
        const timeB = getArticleTimestampMs(b);
        if (timeA === null && timeB !== null) return 1;
        if (timeA !== null && timeB === null) return -1;
        if (timeA !== null && timeB !== null && timeB !== timeA) return timeB - timeA;
        const viewDiff = (Number(b.viewsCount) || 0) - (Number(a.viewsCount) || 0);
        if (viewDiff !== 0) return viewDiff;
        return (a.title ?? '').localeCompare(b.title ?? '');
      });
    case 'oldest':
      return [...articles].sort((a, b) => {
        const timeA = getArticleTimestampMs(a);
        const timeB = getArticleTimestampMs(b);
        if (timeA === null && timeB !== null) return 1;
        if (timeA !== null && timeB === null) return -1;
        if (timeA !== null && timeB !== null && timeA !== timeB) return timeA - timeB;
        return (a.title ?? '').localeCompare(b.title ?? '');
      });
    case 'best_match':
    default:
      // Preserve server relevance order when searching; otherwise use default views/helpfulness ranking.
      return hasSearchQuery ? [...articles] : sortKbArticlesByViews(articles);
  }
}
