export type StoreCartItemKind = 'cosmetic' | 'bundle' | 'badge' | 'shards_bundle';

export interface StoreCartItem {
  id: string;
  slug?: string;
  name: string;
  kind: StoreCartItemKind;
  categoryLabel?: string;
  priceUsdCents: number | null;
  priceShards: number;
  thumbnailUrl?: string | null;
  quantity: number;
  tebexReady: boolean;
}

export interface AddStoreCartItemInput {
  id: string;
  slug?: string;
  name: string;
  kind: StoreCartItemKind;
  categoryLabel?: string;
  priceUsdCents: number | null;
  priceShards: number;
  thumbnailUrl?: string | null;
  tebexReady?: boolean;
  quantity?: number;
}

export const STORE_CART_STORAGE_KEY = 'maple_store_cart_v1';
const MAX_ITEM_QUANTITY = 10;

export function normalizeCartQuantity(raw: unknown): number {
  const n = typeof raw === 'number' ? Math.floor(raw) : Number.parseInt(String(raw ?? ''), 10);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(n, MAX_ITEM_QUANTITY);
}

export function normalizeStoredCart(raw: unknown): StoreCartItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const items: StoreCartItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id.trim() : '';
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);

    const kindRaw = obj.kind;
    const kind: StoreCartItemKind =
      kindRaw === 'bundle' || kindRaw === 'badge' || kindRaw === 'shards_bundle'
        ? kindRaw
        : 'cosmetic';

    const priceUsdCents =
      typeof obj.priceUsdCents === 'number' &&
      Number.isFinite(obj.priceUsdCents) &&
      obj.priceUsdCents > 0
        ? Math.round(obj.priceUsdCents)
        : null;

    const priceShards =
      typeof obj.priceShards === 'number' &&
      Number.isFinite(obj.priceShards) &&
      obj.priceShards > 0
        ? Math.round(obj.priceShards)
        : 0;

    items.push({
      id,
      slug: typeof obj.slug === 'string' && obj.slug.trim() ? obj.slug.trim() : undefined,
      name,
      kind,
      categoryLabel:
        typeof obj.categoryLabel === 'string' && obj.categoryLabel.trim()
          ? obj.categoryLabel.trim()
          : undefined,
      priceUsdCents,
      priceShards,
      thumbnailUrl:
        typeof obj.thumbnailUrl === 'string' && obj.thumbnailUrl.trim()
          ? obj.thumbnailUrl.trim()
          : null,
      quantity: normalizeCartQuantity(obj.quantity),
      tebexReady: Boolean(obj.tebexReady),
    });
  }
  return items;
}

export function addCartItem(
  items: StoreCartItem[],
  input: AddStoreCartItemInput,
): StoreCartItem[] {
  const id = input.id.trim();
  const name = input.name.trim();
  if (!id || !name) return items;

  const qtyToAdd = normalizeCartQuantity(input.quantity ?? 1);
  const priceUsdCents =
    typeof input.priceUsdCents === 'number' &&
    Number.isFinite(input.priceUsdCents) &&
    input.priceUsdCents > 0
      ? Math.round(input.priceUsdCents)
      : null;
  const priceShards =
    typeof input.priceShards === 'number' &&
    Number.isFinite(input.priceShards) &&
    input.priceShards > 0
      ? Math.round(input.priceShards)
      : 0;

  const existingIdx = items.findIndex((item) => item.id === id);
  if (existingIdx >= 0) {
    return items.map((item, idx) =>
      idx === existingIdx
        ? {
            ...item,
            name,
            priceUsdCents: priceUsdCents ?? item.priceUsdCents,
            priceShards: priceShards > 0 ? priceShards : item.priceShards,
            thumbnailUrl: input.thumbnailUrl ?? item.thumbnailUrl,
            tebexReady: input.tebexReady ?? item.tebexReady,
            quantity:
              item.kind === 'shards_bundle'
                ? normalizeCartQuantity(item.quantity + qtyToAdd)
                : 1,
          }
        : item,
    );
  }

  return [
    ...items,
    {
      id,
      slug: input.slug?.trim() || undefined,
      name,
      kind: input.kind,
      categoryLabel: input.categoryLabel?.trim() || undefined,
      priceUsdCents,
      priceShards,
      thumbnailUrl: input.thumbnailUrl ?? null,
      quantity: input.kind === 'shards_bundle' ? qtyToAdd : 1,
      tebexReady: Boolean(input.tebexReady),
    },
  ];
}

export function updateCartItemQuantity(
  items: StoreCartItem[],
  id: string,
  quantity: number,
): StoreCartItem[] {
  if (quantity < 1) {
    return items.filter((item) => item.id !== id);
  }
  const clamped = normalizeCartQuantity(quantity);
  return items.map((item) =>
    item.id === id
      ? {...item, quantity: item.kind === 'shards_bundle' ? clamped : 1}
      : item,
  );
}

export function removeCartItem(items: StoreCartItem[], id: string): StoreCartItem[] {
  return items.filter((item) => item.id !== id);
}

export function computeCartTotals(items: StoreCartItem[]): {
  totalCount: number;
  totalUsdCents: number;
  totalShards: number;
  hasUsdItems: boolean;
  hasShardItems: boolean;
} {
  let totalCount = 0;
  let totalUsdCents = 0;
  let totalShards = 0;
  let hasUsdItems = false;
  let hasShardItems = false;

  for (const item of items) {
    totalCount += item.quantity;
    if (item.priceUsdCents !== null && item.priceUsdCents > 0) {
      totalUsdCents += item.priceUsdCents * item.quantity;
      hasUsdItems = true;
    }
    if (item.priceShards > 0) {
      totalShards += item.priceShards * item.quantity;
      hasShardItems = true;
    }
  }

  return {
    totalCount,
    totalUsdCents,
    totalShards,
    hasUsdItems,
    hasShardItems,
  };
}
