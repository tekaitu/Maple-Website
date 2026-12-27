import type {CustomStatusDto} from '../types/platform';

export function buildClientHeaders(hasBody = false): HeadersInit {
  const headers: Record<string, string> = {
    'X-Requested-With': 'maple-web',
  };
  if (hasBody) {
    headers['Content-Type'] = 'application/json';
  }
  try {
    if (typeof window !== 'undefined' && window.self !== window.top) {
      headers['X-Maple-Embedded'] = '1';
    }
  } catch {
    headers['X-Maple-Embedded'] = '1';
  }
  return headers;
}

export async function dashboardApiFetch<T>(
  url: string,
  options: RequestInit = {},
): Promise<{ok: boolean; status: number; data: T & {error?: string; code?: string}}> {
  const headers = new Headers(options.headers);
  const defaults = buildClientHeaders(Boolean(options.body)) as Record<string, string>;
  for (const [k, v] of Object.entries(defaults)) {
    if (!headers.has(k)) headers.set(k, v);
  }
  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });
  const data = (await res.json().catch(() => ({}))) as T & {error?: string; code?: string};
  return {ok: res.ok, status: res.status, data};
}

export interface DashboardPlayerCard {
  minecraftUuid: string;
  username: string;
  skinUrl: string;
  skinVariant: 'classic' | 'slim';
  mapleVerified: boolean;
  rank?: string;
  primaryRole?: {
    id?: string;
    name?: string;
    colorHex?: string;
  } | null;
  maplePlusActive?: boolean;
  customStatus?: CustomStatusDto | null;
}

export interface DashboardPresence {
  minecraftUuid: string;
  status: 'online' | 'idle' | 'in_game' | 'offline' | string;
  clientSurface: string | null;
  serverAddress: string | null;
  lastSeenAtIso: string | null;
  hidden: boolean;
  customStatus?: CustomStatusDto | null;
  doNotDisturb?: boolean;
}

export interface DashboardFriendEntry {
  friendshipId: string;
  sinceIso: string;
  player: DashboardPlayerCard;
  presence: DashboardPresence;
}

export interface DashboardFriendRequestEntry {
  id: string;
  direction: 'incoming' | 'outgoing';
  status: string;
  senderUuid: string;
  recipientUuid: string;
  createdAtIso: string;
  player: DashboardPlayerCard;
}

export interface DashboardDmConversation {
  id: string;
  peerUuid: string;
  peer: DashboardPlayerCard;
  peerPresence: DashboardPresence;
  lastMessageId: string | null;
  lastMessagePreview: string | null;
  lastMessageAtIso: string | null;
  unreadCount: number;
  canSendDirectMessage: boolean;
  dmDisabledReason: string | null;
}

export interface DashboardDmMessage {
  id: string;
  conversationId: string;
  senderUuid: string;
  recipientUuid: string;
  body: string;
  clientNonce: string | null;
  createdAtIso: string;
}

export interface InventoryCosmeticItem {
  cosmeticId: string;
  slug?: string | null;
  cosmeticName: string;
  kind: string;
  equipped: boolean;
  textureUrl: string | null;
  isAnimated?: boolean;
  animationSpriteUrl?: string | null;
  animationMetadata?: import('../../shared/bbmodel').CosmeticAnimationMetadataDto | null;
  thumbnailUrl?: string | null;
  previewImageUrl?: string | null;
  grantedAtIso: string;
  activeListing: {
    id: string;
    priceShards: number;
    createdAtIso: string;
  } | null;
  pendingTradeIds: string[];
}

export interface MarketListingItem {
  id: string;
  sellerUuid: string;
  seller: DashboardPlayerCard | null;
  cosmeticId: string;
  slug?: string | null;
  cosmeticName: string;
  kind: string;
  textureUrl: string | null;
  isAnimated?: boolean;
  animationSpriteUrl?: string | null;
  animationMetadata?: import('../../shared/bbmodel').CosmeticAnimationMetadataDto | null;
  thumbnailUrl?: string | null;
  previewImageUrl?: string | null;
  priceShards: number;
  status: 'active' | 'sold' | 'cancelled';
  buyerUuid: string | null;
  buyer: DashboardPlayerCard | null;
  createdAtIso: string;
  updatedAtIso: string;
  soldAtIso: string | null;
}

export interface TradeCosmeticSummary {
  cosmeticId: string;
  slug?: string | null;
  cosmeticName: string;
  kind: string;
  textureUrl: string | null;
  isAnimated?: boolean;
  animationSpriteUrl?: string | null;
  animationMetadata?: import('../../shared/bbmodel').CosmeticAnimationMetadataDto | null;
  thumbnailUrl?: string | null;
  previewImageUrl?: string | null;
}

export interface TradeOfferItem {
  id: string;
  direction: 'incoming' | 'outgoing';
  senderUuid: string;
  recipientUuid: string;
  sender: DashboardPlayerCard | null;
  recipient: DashboardPlayerCard | null;
  offeredCosmeticIds: string[];
  requestedCosmeticIds: string[];
  offeredCosmetics: TradeCosmeticSummary[];
  requestedCosmetics: TradeCosmeticSummary[];
  offeredShards: number;
  requestedShards: number;
  note: string | null;
  status: 'pending' | 'accepted' | 'rejected' | 'cancelled';
  createdAtIso: string;
  updatedAtIso: string;
  resolvedAtIso: string | null;
}

export function formatCosmeticKindLabel(kind: string): string {
  const clean = (kind || 'cosmetic').toLowerCase().replace(/[_-]+/g, ' ').trim();
  if (!clean) return 'Cosmetic';
  return clean.replace(/\b\w/g, (c) => c.toUpperCase());
}

export function getPlayerAvatarUrl(player: {minecraftUuid?: string; username?: string; skinUrl?: string} | null | undefined): string {
  const raw = player?.username?.trim();
  if (raw) {
    return `https://mc-heads.net/avatar/${encodeURIComponent(raw)}/64`;
  }
  const uuid = player?.minecraftUuid?.replace(/-/g, '').trim();
  if (uuid) {
    return `https://mc-heads.net/avatar/${encodeURIComponent(uuid)}/64`;
  }
  return 'https://mc-heads.net/avatar/Steve/64';
}
