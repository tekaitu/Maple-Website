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
  title?: string;
}

export function sortKbArticlesByViews<T extends SortableKbArticle>(articles: readonly T[]): T[] {
  return [...articles].sort((a, b) => {
    const viewDiff = (Number(b.viewsCount) || 0) - (Number(a.viewsCount) || 0);
    if (viewDiff !== 0) return viewDiff;
    const helpfulDiff = (Number(b.helpfulYes) || 0) - (Number(a.helpfulYes) || 0);
    if (helpfulDiff !== 0) return helpfulDiff;
    const timeA = a.updatedAtIso ? Date.parse(a.updatedAtIso) || 0 : 0;
    const timeB = b.updatedAtIso ? Date.parse(b.updatedAtIso) || 0 : 0;
    if (timeB !== timeA) return timeB - timeA;
    return (a.title ?? '').localeCompare(b.title ?? '');
  });
}
