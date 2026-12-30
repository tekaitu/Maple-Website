import crypto from 'node:crypto';
import type {CosmeticAnimationMetadataDto} from '../../shared/bbmodel.ts';
import type {MapleDatabase, SqlExecutor} from '../db/client.ts';
import {
  resolveCatalogCosmeticAssetMap,
  resolveOwnedCosmeticTextureUrl,
} from './cosmeticAssets.ts';
import {normalizeMinecraftUuid} from './minecraftOAuth.ts';
import {
  isPlayerInVerifiedRegistry,
  resolveSocialPlayerCardsBatch,
  type SocialPlayerCardDto,
} from './socialRepo.ts';

export const MIN_LISTING_PRICE_SHARDS = 1;
export const MAX_LISTING_PRICE_SHARDS = 1_000_000;
export const MAX_TRADE_SHARDS = 1_000_000;
export const MAX_TRADE_ITEMS_PER_SIDE = 6;
export const MAX_TRADE_NOTE_LENGTH = 200;

export type MarketListingStatus = 'active' | 'sold' | 'cancelled';
export type TradeOfferStatus = 'pending' | 'accepted' | 'rejected' | 'cancelled';

export interface InventoryCosmeticItemDto {
  cosmeticId: string;
  cosmeticName: string;
  kind: string;
  equipped: boolean;
  textureUrl: string | null;
  isAnimated?: boolean;
  animationSpriteUrl?: string | null;
  animationMetadata?: CosmeticAnimationMetadataDto | null;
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

export interface MarketListingDto {
  id: string;
  sellerUuid: string;
  seller: SocialPlayerCardDto | null;
  cosmeticId: string;
  cosmeticName: string;
  kind: string;
  textureUrl: string | null;
  isAnimated?: boolean;
  animationSpriteUrl?: string | null;
  animationMetadata?: CosmeticAnimationMetadataDto | null;
  thumbnailUrl?: string | null;
  previewImageUrl?: string | null;
  priceShards: number;
  status: MarketListingStatus;
  buyerUuid: string | null;
  buyer: SocialPlayerCardDto | null;
  createdAtIso: string;
  updatedAtIso: string;
  soldAtIso: string | null;
}

export interface TradeCosmeticSummaryDto {
  cosmeticId: string;
  cosmeticName: string;
  kind: string;
  textureUrl: string | null;
  isAnimated?: boolean;
  animationSpriteUrl?: string | null;
  animationMetadata?: CosmeticAnimationMetadataDto | null;
  thumbnailUrl?: string | null;
  previewImageUrl?: string | null;
}

export interface TradeOfferDto {
  id: string;
  direction: 'incoming' | 'outgoing';
  senderUuid: string;
  recipientUuid: string;
  sender: SocialPlayerCardDto | null;
  recipient: SocialPlayerCardDto | null;
  offeredCosmeticIds: string[];
  requestedCosmeticIds: string[];
  offeredCosmetics: TradeCosmeticSummaryDto[];
  requestedCosmetics: TradeCosmeticSummaryDto[];
  offeredShards: number;
  requestedShards: number;
  note: string | null;
  status: TradeOfferStatus;
  createdAtIso: string;
  updatedAtIso: string;
  resolvedAtIso: string | null;
}

export type MarketErrorResult = {
  ok: false;
  status: number;
  code: string;
  error: string;
};

interface OwnedCosmeticRow extends Record<string, unknown> {
  id: string;
  minecraft_uuid: string;
  cosmetic_id: string;
  cosmetic_name: string;
  kind: string | null;
  equipped: number | boolean;
  texture_url: string | null;
  source_payment_id: string | null;
  tebex_transaction_id: string | null;
  status: string;
  granted_at: string;
  revoked_at: string | null;
}

interface MarketListingRow extends Record<string, unknown> {
  id: string;
  seller_uuid: string;
  cosmetic_id: string;
  cosmetic_name: string;
  kind: string;
  texture_url: string | null;
  price_shards: number;
  status: MarketListingStatus;
  buyer_uuid: string | null;
  created_at: string;
  updated_at: string;
  sold_at: string | null;
}

interface TradeOfferRow extends Record<string, unknown> {
  id: string;
  sender_uuid: string;
  recipient_uuid: string;
  offered_cosmetic_ids_json: string;
  requested_cosmetic_ids_json: string;
  offered_shards: number;
  requested_shards: number;
  note: string | null;
  status: TradeOfferStatus;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
}

function toBool(value: unknown): boolean {
  return value === true || value === 1 || value === '1';
}

export function sanitizeListingPriceShards(raw: unknown): number | null {
  const num = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
  if (!Number.isFinite(num) || !Number.isInteger(num)) return null;
  if (num < MIN_LISTING_PRICE_SHARDS || num > MAX_LISTING_PRICE_SHARDS) return null;
  return num;
}

export function sanitizeTradeShards(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return 0;
  const num = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
  if (!Number.isFinite(num) || !Number.isInteger(num)) return null;
  if (num < 0 || num > MAX_TRADE_SHARDS) return null;
  return num;
}

export function sanitizeTradeNote(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  if (!cleaned) return null;
  return cleaned.slice(0, MAX_TRADE_NOTE_LENGTH);
}

export function sanitizeCosmeticIdList(raw: unknown): string[] | null {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) return null;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') return null;
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (trimmed.length > 120) return null;
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  if (out.length > MAX_TRADE_ITEMS_PER_SIDE) return null;
  return out;
}

export function safeParseStringArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
  } catch {
    return [];
  }
}

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
}

async function resolveLinkedUserId(exec: SqlExecutor, minecraftUuid: string): Promise<string | null> {
  const row = await exec.queryOne<{user_id: string}>(
    `SELECT user_id FROM linked_minecraft_identities WHERE minecraft_uuid = $1 LIMIT 1`,
    [minecraftUuid],
  );
  return row?.user_id ?? null;
}

async function arePlayersBlocked(
  exec: SqlExecutor,
  uuidA: string,
  uuidB: string,
): Promise<boolean> {
  const row = await exec.queryOne<{blocker_uuid: string}>(
    `SELECT blocker_uuid FROM maple_player_blocks
     WHERE (blocker_uuid = $1 AND blocked_uuid = $2)
        OR (blocker_uuid = $2 AND blocked_uuid = $1)
     LIMIT 1`,
    [uuidA, uuidB],
  );
  return Boolean(row);
}

async function applyShardsBalanceChange(
  tx: SqlExecutor,
  options: {
    minecraftUuid: string;
    initiatedByUserId: string | null;
    deltaShards: number;
    entryType: string;
    referenceId: string;
    description: string;
    nowIso: string;
  },
): Promise<{ok: true; balanceAfter: number} | MarketErrorResult> {
  const lockClause = tx.dialect === 'postgres' ? ' FOR UPDATE' : '';
  const ent = await tx.queryOne<{shards_balance: number}>(
    `SELECT shards_balance FROM minecraft_entitlements WHERE minecraft_uuid = $1${lockClause}`,
    [options.minecraftUuid],
  );
  if (!ent) {
    return {
      ok: false,
      status: 404,
      code: 'PLAYER_NOT_FOUND',
      error: 'Player entitlement record was not found.',
    };
  }
  const currentBalance = Math.max(0, Number(ent.shards_balance ?? 0));
  const nextBalance = currentBalance + options.deltaShards;
  if (nextBalance < 0) {
    return {
      ok: false,
      status: 400,
      code: 'INSUFFICIENT_SHARDS',
      error: 'Insufficient Maple Shards balance for this transaction.',
    };
  }

  await tx.execute(
    `UPDATE minecraft_entitlements SET shards_balance = $1, updated_at = $2 WHERE minecraft_uuid = $3`,
    [nextBalance, options.nowIso, options.minecraftUuid],
  );

  const linkedUserId = await resolveLinkedUserId(tx, options.minecraftUuid);
  if (linkedUserId) {
    await tx.execute(
      `UPDATE maple_users SET shards_balance = $1, updated_at = $2 WHERE id = $3`,
      [nextBalance, options.nowIso, linkedUserId],
    );
  }

  await tx.execute(
    `INSERT INTO minecraft_shards_ledger (
       id, minecraft_uuid, initiated_by_user_id, payment_record_id, entry_type,
       delta_shards, balance_after, reference_id, description, created_at
     ) VALUES ($1, $2, $3, NULL, $4, $5, $6, $7, $8, $9)`,
    [
      makeId('mcled'),
      options.minecraftUuid,
      options.initiatedByUserId,
      options.entryType,
      options.deltaShards,
      nextBalance,
      options.referenceId,
      options.description,
      options.nowIso,
    ],
  );

  return {ok: true, balanceAfter: nextBalance};
}

/**
 * Transfers one owned cosmetic row cleanly from sourceUuid to targetUuid inside a transaction.
 * Clears equipped = 0 on transfer so the recipient chooses when to equip it, and handles
 * an existing revoked row for the same (targetUuid, cosmeticId) without hitting UNIQUE violations.
 */
/** The item left its owner (refund, revoke, other trade) between the check and the transfer. */
class ItemMovedError extends Error {}

const ITEM_MOVED_RESULT: MarketErrorResult = {
  ok: false,
  status: 409,
  code: 'ITEM_NO_LONGER_OWNED',
  error: 'This cosmetic is no longer available.',
};

async function transferCosmeticOwnership(
  tx: SqlExecutor,
  sourceRow: OwnedCosmeticRow,
  targetUuid: string,
  nowIso: string,
): Promise<void> {
  const existingTarget = await tx.queryOne<{id: string; status: string}>(
    `SELECT id, status FROM minecraft_owned_cosmetics
     WHERE minecraft_uuid = $1 AND cosmetic_id = $2
     LIMIT 1`,
    [targetUuid, sourceRow.cosmetic_id],
  );

  const removed = await tx.execute(
    `DELETE FROM minecraft_owned_cosmetics WHERE id = $1 AND status = 'active'`,
    [sourceRow.id],
  );
  if (removed.rowCount !== 1) throw new ItemMovedError();

  if (existingTarget) {
    await tx.execute(
      `UPDATE minecraft_owned_cosmetics
       SET cosmetic_name = $1,
           kind = $2,
           equipped = 0,
           texture_url = $3,
           status = 'active',
           granted_at = $4,
           revoked_at = NULL
       WHERE id = $5`,
      [
        sourceRow.cosmetic_name,
        sourceRow.kind || 'cosmetic',
        sourceRow.texture_url,
        nowIso,
        existingTarget.id,
      ],
    );
  } else {
    await tx.execute(
      `INSERT INTO minecraft_owned_cosmetics (
         id, minecraft_uuid, cosmetic_id, cosmetic_name, kind, equipped,
         texture_url, source_payment_id, tebex_transaction_id, status, granted_at, revoked_at
       ) VALUES ($1, $2, $3, $4, $5, 0, $6, NULL, NULL, 'active', $7, NULL)`,
      [
        makeId('mccos'),
        targetUuid,
        sourceRow.cosmetic_id,
        sourceRow.cosmetic_name,
        sourceRow.kind || 'cosmetic',
        sourceRow.texture_url,
        nowIso,
      ],
    );
  }
}

async function cancelConflictingPendingOffersForMovedItem(
  tx: SqlExecutor,
  ownerUuid: string,
  cosmeticId: string,
  excludeTradeId: string | null,
  excludeListingId: string | null,
  nowIso: string,
): Promise<void> {
  if (excludeListingId) {
    await tx.execute(
      `UPDATE cosmetic_market_listings
       SET status = 'cancelled', updated_at = $1
       WHERE seller_uuid = $2 AND cosmetic_id = $3 AND status = 'active' AND id <> $4`,
      [nowIso, ownerUuid, cosmeticId, excludeListingId],
    );
  } else {
    await tx.execute(
      `UPDATE cosmetic_market_listings
       SET status = 'cancelled', updated_at = $1
       WHERE seller_uuid = $2 AND cosmetic_id = $3 AND status = 'active'`,
      [nowIso, ownerUuid, cosmeticId],
    );
  }

  const pendingTrades = await tx.queryAll<{
    id: string;
    sender_uuid: string;
    recipient_uuid: string;
    offered_cosmetic_ids_json: string;
    requested_cosmetic_ids_json: string;
  }>(
    `SELECT id, sender_uuid, recipient_uuid, offered_cosmetic_ids_json, requested_cosmetic_ids_json
     FROM cosmetic_trade_offers
     WHERE status = 'pending' AND (sender_uuid = $1 OR recipient_uuid = $1)`,
    [ownerUuid],
  );

  for (const t of pendingTrades) {
    if (excludeTradeId && t.id === excludeTradeId) continue;
    const relevantIds =
      t.sender_uuid === ownerUuid
        ? safeParseStringArray(t.offered_cosmetic_ids_json)
        : safeParseStringArray(t.requested_cosmetic_ids_json);
    if (relevantIds.includes(cosmeticId)) {
      await tx.execute(
        `UPDATE cosmetic_trade_offers
         SET status = 'cancelled', updated_at = $1, resolved_at = $1
         WHERE id = $2 AND status = 'pending'`,
        [nowIso, t.id],
      );
    }
  }
}

async function resolveCosmeticSummaryMap(
  db: SqlExecutor,
  cosmeticIds: string[],
  assetBaseUrl = '',
): Promise<Map<string, TradeCosmeticSummaryDto>> {
  const uniqueIds = Array.from(new Set(cosmeticIds.filter(Boolean)));
  const map = new Map<string, TradeCosmeticSummaryDto>();
  if (uniqueIds.length === 0) return map;

  const assetMap = await resolveCatalogCosmeticAssetMap(db, assetBaseUrl);

  // Pull names/kinds/textures from owned rows first (fast batch query with parameterized placeholders)
  const placeholders = uniqueIds.map((_, idx) => `$${idx + 1}`).join(', ');
  const ownedRows = await db.queryAll<{
    cosmetic_id: string;
    cosmetic_name: string;
    kind: string | null;
    texture_url: string | null;
  }>(
    `SELECT cosmetic_id, cosmetic_name, kind, texture_url
     FROM minecraft_owned_cosmetics
     WHERE cosmetic_id IN (${placeholders})`,
    uniqueIds,
  );
  for (const row of ownedRows) {
    if (map.has(row.cosmetic_id)) continue;
    const asset = assetMap.get(row.cosmetic_id);
    map.set(row.cosmetic_id, {
      cosmeticId: row.cosmetic_id,
      cosmeticName: row.cosmetic_name,
      kind: row.kind || 'cosmetic',
      textureUrl: resolveOwnedCosmeticTextureUrl(row.texture_url, asset),
      isAnimated: Boolean(asset?.isAnimated),
      animationSpriteUrl: asset?.animationSpriteUrl ?? null,
      animationMetadata: asset?.animationMetadata ?? null,
      thumbnailUrl: asset?.thumbnailUrl ?? null,
      previewImageUrl: asset?.previewImageUrl ?? asset?.previewUrl ?? null,
    });
  }

  for (const cid of uniqueIds) {
    if (map.has(cid)) continue;
    const asset = assetMap.get(cid);
    map.set(cid, {
      cosmeticId: cid,
      cosmeticName: cid,
      kind: 'cosmetic',
      textureUrl: asset?.textureUrl ?? null,
      isAnimated: Boolean(asset?.isAnimated),
      animationSpriteUrl: asset?.animationSpriteUrl ?? null,
      animationMetadata: asset?.animationMetadata ?? null,
      thumbnailUrl: asset?.thumbnailUrl ?? null,
      previewImageUrl: asset?.previewImageUrl ?? asset?.previewUrl ?? null,
    });
  }
  return map;
}

export async function getPlayerInventory(
  db: MapleDatabase,
  minecraftUuid: string,
  assetBaseUrl = '',
): Promise<InventoryCosmeticItemDto[]> {
  const normUuid = normalizeMinecraftUuid(minecraftUuid);
  const [rows, activeListings, pendingTrades, assetMap] = await Promise.all([
    db.queryAll<OwnedCosmeticRow>(
      `SELECT id, minecraft_uuid, cosmetic_id, cosmetic_name, kind, equipped,
              texture_url, source_payment_id, tebex_transaction_id, status, granted_at, revoked_at
       FROM minecraft_owned_cosmetics
       WHERE minecraft_uuid = $1 AND status = 'active'
       ORDER BY equipped DESC, granted_at DESC`,
      [normUuid],
    ),
    db.queryAll<{id: string; cosmetic_id: string; price_shards: number; created_at: string}>(
      `SELECT id, cosmetic_id, price_shards, created_at
       FROM cosmetic_market_listings
       WHERE seller_uuid = $1 AND status = 'active'`,
      [normUuid],
    ),
    db.queryAll<{
      id: string;
      sender_uuid: string;
      offered_cosmetic_ids_json: string;
      requested_cosmetic_ids_json: string;
    }>(
      `SELECT id, sender_uuid, offered_cosmetic_ids_json, requested_cosmetic_ids_json
       FROM cosmetic_trade_offers
       WHERE status = 'pending' AND (sender_uuid = $1 OR recipient_uuid = $1)`,
      [normUuid],
    ),
    resolveCatalogCosmeticAssetMap(db, assetBaseUrl),
  ]);

  const listingByCosmetic = new Map<string, {id: string; priceShards: number; createdAtIso: string}>();
  for (const l of activeListings) {
    listingByCosmetic.set(l.cosmetic_id, {
      id: l.id,
      priceShards: Number(l.price_shards),
      createdAtIso: l.created_at,
    });
  }

  const tradesByCosmetic = new Map<string, string[]>();
  for (const t of pendingTrades) {
    const ids =
      t.sender_uuid === normUuid
        ? safeParseStringArray(t.offered_cosmetic_ids_json)
        : safeParseStringArray(t.requested_cosmetic_ids_json);
    for (const cid of ids) {
      const list = tradesByCosmetic.get(cid) ?? [];
      list.push(t.id);
      tradesByCosmetic.set(cid, list);
    }
  }

  return rows.map((row) => {
    const asset = assetMap.get(row.cosmetic_id);
    return {
      cosmeticId: row.cosmetic_id,
      cosmeticName: row.cosmetic_name,
      kind: row.kind || 'cosmetic',
      equipped: toBool(row.equipped),
      textureUrl: resolveOwnedCosmeticTextureUrl(row.texture_url, asset),
      isAnimated: Boolean(asset?.isAnimated),
      animationSpriteUrl: asset?.animationSpriteUrl ?? null,
      animationMetadata: asset?.animationMetadata ?? null,
      thumbnailUrl: asset?.thumbnailUrl ?? null,
      previewImageUrl: asset?.previewImageUrl ?? asset?.previewUrl ?? null,
      grantedAtIso: row.granted_at,
      activeListing: listingByCosmetic.get(row.cosmetic_id) ?? null,
      pendingTradeIds: tradesByCosmetic.get(row.cosmetic_id) ?? [],
    };
  });
}

export async function togglePlayerCosmeticEquip(
  db: MapleDatabase,
  minecraftUuid: string,
  cosmeticId: string,
  equipped: boolean,
): Promise<{ok: true; cosmeticId: string; equipped: boolean} | MarketErrorResult> {
  const normUuid = normalizeMinecraftUuid(minecraftUuid);
  const cleanId = cosmeticId.trim();
  if (!cleanId) {
    return {ok: false, status: 400, code: 'VALIDATION_ERROR', error: 'Cosmetic ID is required.'};
  }

  const owned = await db.queryOne<{id: string; cosmetic_id: string; kind: string | null}>(
    `SELECT id, cosmetic_id, kind
     FROM minecraft_owned_cosmetics
     WHERE minecraft_uuid = $1 AND cosmetic_id = $2 AND status = 'active'
     LIMIT 1`,
    [normUuid, cleanId],
  );
  if (!owned) {
    return {
      ok: false,
      status: 403,
      code: 'COSMETIC_NOT_OWNED',
      error: 'You do not own this cosmetic.',
    };
  }

  await db.transaction(async (tx) => {
    if (equipped) {
      const kindKey = (owned.kind || 'cosmetic').toLowerCase();
      await tx.execute(
        `UPDATE minecraft_owned_cosmetics
         SET equipped = 0
         WHERE minecraft_uuid = $1 AND status = 'active' AND LOWER(COALESCE(kind, 'cosmetic')) = $2`,
        [normUuid, kindKey],
      );
      await tx.execute(
        `UPDATE minecraft_owned_cosmetics
         SET equipped = 1
         WHERE id = $1 AND minecraft_uuid = $2`,
        [owned.id, normUuid],
      );
    } else {
      await tx.execute(
        `UPDATE minecraft_owned_cosmetics
         SET equipped = 0
         WHERE id = $1 AND minecraft_uuid = $2`,
        [owned.id, normUuid],
      );
    }
  });

  return {ok: true, cosmeticId: cleanId, equipped};
}

export async function createMarketListing(
  db: MapleDatabase,
  sellerUuid: string,
  input: {cosmeticId: unknown; priceShards: unknown},
  assetBaseUrl = '',
): Promise<{ok: true; listing: MarketListingDto} | MarketErrorResult> {
  const normSeller = normalizeMinecraftUuid(sellerUuid);
  const cosmeticId = typeof input.cosmeticId === 'string' ? input.cosmeticId.trim() : '';
  if (!cosmeticId) {
    return {ok: false, status: 400, code: 'VALIDATION_ERROR', error: 'Cosmetic ID is required.'};
  }
  const priceShards = sanitizeListingPriceShards(input.priceShards);
  if (priceShards === null) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_PRICE',
      error: `Sale price must be a whole number between ${MIN_LISTING_PRICE_SHARDS.toLocaleString()} and ${MAX_LISTING_PRICE_SHARDS.toLocaleString()} Shards.`,
    };
  }

  const nowIso = new Date().toISOString();
  const txResult = await db.transaction(async (tx) => {
    const owned = await tx.queryOne<OwnedCosmeticRow>(
      `SELECT id, minecraft_uuid, cosmetic_id, cosmetic_name, kind, equipped,
              texture_url, source_payment_id, tebex_transaction_id, status, granted_at, revoked_at
       FROM minecraft_owned_cosmetics
       WHERE minecraft_uuid = $1 AND cosmetic_id = $2 AND status = 'active'
       LIMIT 1`,
      [normSeller, cosmeticId],
    );
    if (!owned) {
      return {
        ok: false as const,
        status: 403,
        code: 'COSMETIC_NOT_OWNED',
        error: 'You can only list cosmetics you currently own.',
      };
    }

    const existing = await tx.queryOne<{id: string}>(
      `SELECT id FROM cosmetic_market_listings
       WHERE seller_uuid = $1 AND cosmetic_id = $2 AND status = 'active'
       LIMIT 1`,
      [normSeller, cosmeticId],
    );
    if (existing) {
      return {
        ok: false as const,
        status: 409,
        code: 'ALREADY_LISTED',
        error: 'This cosmetic is already listed for sale.',
      };
    }

    const listingId = makeId('mkt');
    await tx.execute(
      `INSERT INTO cosmetic_market_listings (
         id, seller_uuid, cosmetic_id, cosmetic_name, kind, texture_url,
         price_shards, status, buyer_uuid, created_at, updated_at, sold_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'active', NULL, $8, $8, NULL)`,
      [
        listingId,
        normSeller,
        owned.cosmetic_id,
        owned.cosmetic_name,
        owned.kind || 'cosmetic',
        owned.texture_url,
        priceShards,
        nowIso,
      ],
    );

    const row = await tx.queryOne<MarketListingRow>(
      `SELECT id, seller_uuid, cosmetic_id, cosmetic_name, kind, texture_url,
              price_shards, status, buyer_uuid, created_at, updated_at, sold_at
       FROM cosmetic_market_listings
       WHERE id = $1`,
      [listingId],
    );
    return {ok: true as const, row: row!};
  });

  if (!txResult.ok) return txResult;
  const [dto] = await hydrateMarketListings(db, [txResult.row], assetBaseUrl);
  return {ok: true, listing: dto};
}

async function hydrateMarketListings(
  db: MapleDatabase,
  rows: MarketListingRow[],
  assetBaseUrl = '',
): Promise<MarketListingDto[]> {
  if (rows.length === 0) return [];
  const uuids = new Set<string>();
  for (const r of rows) {
    uuids.add(r.seller_uuid);
    if (r.buyer_uuid) uuids.add(r.buyer_uuid);
  }
  const [cards, assetMap] = await Promise.all([
    resolveSocialPlayerCardsBatch(db, Array.from(uuids), assetBaseUrl),
    resolveCatalogCosmeticAssetMap(db, assetBaseUrl),
  ]);
  return rows.map((r) => {
    const asset = assetMap.get(r.cosmetic_id);
    return {
      id: r.id,
      sellerUuid: r.seller_uuid,
      seller: cards.get(r.seller_uuid) ?? null,
      cosmeticId: r.cosmetic_id,
      cosmeticName: r.cosmetic_name,
      kind: r.kind || 'cosmetic',
      textureUrl: resolveOwnedCosmeticTextureUrl(r.texture_url, asset),
      isAnimated: Boolean(asset?.isAnimated),
      animationSpriteUrl: asset?.animationSpriteUrl ?? null,
      animationMetadata: asset?.animationMetadata ?? null,
      thumbnailUrl: asset?.thumbnailUrl ?? null,
      previewImageUrl: asset?.previewImageUrl ?? asset?.previewUrl ?? null,
      priceShards: Number(r.price_shards),
      status: r.status,
      buyerUuid: r.buyer_uuid,
      buyer: r.buyer_uuid ? cards.get(r.buyer_uuid) ?? null : null,
      createdAtIso: r.created_at,
      updatedAtIso: r.updated_at,
      soldAtIso: r.sold_at,
    };
  });
}

export async function listMyMarketListings(
  db: MapleDatabase,
  sellerUuid: string,
  assetBaseUrl = '',
): Promise<MarketListingDto[]> {
  const normSeller = normalizeMinecraftUuid(sellerUuid);
  const rows = await db.queryAll<MarketListingRow>(
    `SELECT id, seller_uuid, cosmetic_id, cosmetic_name, kind, texture_url,
            price_shards, status, buyer_uuid, created_at, updated_at, sold_at
     FROM cosmetic_market_listings
     WHERE seller_uuid = $1
     ORDER BY CASE status WHEN 'active' THEN 0 WHEN 'sold' THEN 1 ELSE 2 END, created_at DESC`,
    [normSeller],
  );
  return hydrateMarketListings(db, rows, assetBaseUrl);
}

export async function listActiveMarketListings(
  db: MapleDatabase,
  limit = 60,
  assetBaseUrl = '',
): Promise<MarketListingDto[]> {
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
  const rows = await db.queryAll<MarketListingRow>(
    `SELECT id, seller_uuid, cosmetic_id, cosmetic_name, kind, texture_url,
            price_shards, status, buyer_uuid, created_at, updated_at, sold_at
     FROM cosmetic_market_listings
     WHERE status = 'active'
     ORDER BY created_at DESC
     LIMIT $1`,
    [safeLimit],
  );
  return hydrateMarketListings(db, rows, assetBaseUrl);
}

export async function cancelMarketListing(
  db: MapleDatabase,
  sellerUuid: string,
  listingId: string,
): Promise<{ok: true; listingId: string; status: 'cancelled'} | MarketErrorResult> {
  const normSeller = normalizeMinecraftUuid(sellerUuid);
  const cleanId = listingId.trim();
  const existing = await db.queryOne<{id: string; seller_uuid: string; status: MarketListingStatus}>(
    `SELECT id, seller_uuid, status FROM cosmetic_market_listings WHERE id = $1 LIMIT 1`,
    [cleanId],
  );
  if (!existing) {
    return {ok: false, status: 404, code: 'LISTING_NOT_FOUND', error: 'Listing not found.'};
  }
  if (existing.seller_uuid !== normSeller) {
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN',
      error: 'You can only cancel your own listings.',
    };
  }
  if (existing.status !== 'active') {
    return {
      ok: false,
      status: 409,
      code: 'LISTING_NOT_ACTIVE',
      error: `This listing is already ${existing.status}.`,
    };
  }
  const nowIso = new Date().toISOString();
  await db.execute(
    `UPDATE cosmetic_market_listings
     SET status = 'cancelled', updated_at = $1
     WHERE id = $2 AND seller_uuid = $3 AND status = 'active'`,
    [nowIso, cleanId, normSeller],
  );
  return {ok: true, listingId: cleanId, status: 'cancelled'};
}

export async function buyMarketListing(
  db: MapleDatabase,
  buyerUuid: string,
  buyerUserId: string | null,
  listingId: string,
  assetBaseUrl = '',
): Promise<{ok: true; listing: MarketListingDto; buyerShardsBalance: number} | MarketErrorResult> {
  const normBuyer = normalizeMinecraftUuid(buyerUuid);
  const cleanId = listingId.trim();
  const nowIso = new Date().toISOString();

  const runTransaction = () => db.transaction(async (tx) => {
    const lockClause = tx.dialect === 'postgres' ? ' FOR UPDATE' : '';
    const listing = await tx.queryOne<MarketListingRow>(
      `SELECT id, seller_uuid, cosmetic_id, cosmetic_name, kind, texture_url,
              price_shards, status, buyer_uuid, created_at, updated_at, sold_at
       FROM cosmetic_market_listings
       WHERE id = $1${lockClause}`,
      [cleanId],
    );
    if (!listing) {
      return {ok: false as const, status: 404, code: 'LISTING_NOT_FOUND', error: 'Listing not found.'};
    }
    if (listing.status !== 'active') {
      return {
        ok: false as const,
        status: 409,
        code: 'LISTING_NOT_ACTIVE',
        error: 'This listing is no longer available.',
      };
    }
    if (listing.seller_uuid === normBuyer) {
      return {
        ok: false as const,
        status: 400,
        code: 'SELF_PURCHASE_NOT_ALLOWED',
        error: 'You cannot buy your own listing.',
      };
    }
    if (await arePlayersBlocked(tx, listing.seller_uuid, normBuyer)) {
      return {
        ok: false as const,
        status: 403,
        code: 'PLAYER_BLOCKED',
        error: 'Unable to complete this purchase.',
      };
    }

    const sellerOwned = await tx.queryOne<OwnedCosmeticRow>(
      `SELECT id, minecraft_uuid, cosmetic_id, cosmetic_name, kind, equipped,
              texture_url, source_payment_id, tebex_transaction_id, status, granted_at, revoked_at
       FROM minecraft_owned_cosmetics
       WHERE minecraft_uuid = $1 AND cosmetic_id = $2 AND status = 'active'
       LIMIT 1`,
      [listing.seller_uuid, listing.cosmetic_id],
    );
    if (!sellerOwned) {
      await tx.execute(
        `UPDATE cosmetic_market_listings SET status = 'cancelled', updated_at = $1 WHERE id = $2`,
        [nowIso, listing.id],
      );
      return {
        ok: false as const,
        status: 409,
        code: 'ITEM_NO_LONGER_OWNED',
        error: 'The seller no longer owns this cosmetic.',
      };
    }

    const buyerAlreadyOwns = await tx.queryOne<{id: string}>(
      `SELECT id FROM minecraft_owned_cosmetics
       WHERE minecraft_uuid = $1 AND cosmetic_id = $2 AND status = 'active'
       LIMIT 1`,
      [normBuyer, listing.cosmetic_id],
    );
    if (buyerAlreadyOwns) {
      return {
        ok: false as const,
        status: 409,
        code: 'ALREADY_OWNED',
        error: 'You already own this cosmetic.',
      };
    }

    const price = Number(listing.price_shards);
    const debitRes = await applyShardsBalanceChange(tx, {
      minecraftUuid: normBuyer,
      initiatedByUserId: buyerUserId,
      deltaShards: -price,
      entryType: 'market_purchase',
      referenceId: listing.id,
      description: `Purchased ${listing.cosmetic_name} from player market`,
      nowIso,
    });
    if (!debitRes.ok) return debitRes;

    const creditRes = await applyShardsBalanceChange(tx, {
      minecraftUuid: listing.seller_uuid,
      initiatedByUserId: buyerUserId,
      deltaShards: price,
      entryType: 'market_sale',
      referenceId: listing.id,
      description: `Sold ${listing.cosmetic_name} on player market`,
      nowIso,
    });
    if (!creditRes.ok) return creditRes;

    await transferCosmeticOwnership(tx, sellerOwned, normBuyer, nowIso);

    await tx.execute(
      `UPDATE cosmetic_market_listings
       SET status = 'sold', buyer_uuid = $1, updated_at = $2, sold_at = $2
       WHERE id = $3 AND status = 'active'`,
      [normBuyer, nowIso, listing.id],
    );

    await cancelConflictingPendingOffersForMovedItem(
      tx,
      listing.seller_uuid,
      listing.cosmetic_id,
      null,
      listing.id,
      nowIso,
    );

    const updated = await tx.queryOne<MarketListingRow>(
      `SELECT id, seller_uuid, cosmetic_id, cosmetic_name, kind, texture_url,
              price_shards, status, buyer_uuid, created_at, updated_at, sold_at
       FROM cosmetic_market_listings WHERE id = $1`,
      [listing.id],
    );

    return {
      ok: true as const,
      row: updated!,
      buyerShardsBalance: debitRes.balanceAfter,
    };
  });

  let txResult: Awaited<ReturnType<typeof runTransaction>>;
  try {
    txResult = await runTransaction();
  } catch (err) {
    if (err instanceof ItemMovedError) return ITEM_MOVED_RESULT;
    throw err;
  }

  if (!txResult.ok) return txResult;
  const [dto] = await hydrateMarketListings(db, [txResult.row], assetBaseUrl);
  return {
    ok: true,
    listing: dto,
    buyerShardsBalance: txResult.buyerShardsBalance,
  };
}

export async function listPlayerTradableInventory(
  db: MapleDatabase,
  callerUuid: string,
  rawTargetUuid: string,
  assetBaseUrl = '',
): Promise<{ok: true; items: TradeCosmeticSummaryDto[]} | MarketErrorResult> {
  const normCaller = normalizeMinecraftUuid(callerUuid);
  let targetUuid: string;
  try {
    targetUuid = normalizeMinecraftUuid(rawTargetUuid);
  } catch {
    return {ok: false, status: 400, code: 'INVALID_UUID', error: 'Invalid player UUID.'};
  }
  if (!targetUuid || targetUuid.length < 32) {
    return {ok: false, status: 400, code: 'INVALID_UUID', error: 'Invalid player UUID.'};
  }
  if (!(await isPlayerInVerifiedRegistry(db, targetUuid))) {
    return {ok: false, status: 404, code: 'PLAYER_NOT_FOUND', error: 'Player not found.'};
  }
  if (normCaller !== targetUuid && (await arePlayersBlocked(db, normCaller, targetUuid))) {
    return {ok: false, status: 403, code: 'PLAYER_BLOCKED', error: 'Cannot view this player inventory.'};
  }

  const [rows, activeListings, assetMap] = await Promise.all([
    db.queryAll<OwnedCosmeticRow>(
      `SELECT id, minecraft_uuid, cosmetic_id, cosmetic_name, kind, equipped,
              texture_url, source_payment_id, tebex_transaction_id, status, granted_at, revoked_at
       FROM minecraft_owned_cosmetics
       WHERE minecraft_uuid = $1 AND status = 'active'
       ORDER BY granted_at DESC`,
      [targetUuid],
    ),
    db.queryAll<{cosmetic_id: string}>(
      `SELECT cosmetic_id FROM cosmetic_market_listings WHERE seller_uuid = $1 AND status = 'active'`,
      [targetUuid],
    ),
    resolveCatalogCosmeticAssetMap(db, assetBaseUrl),
  ]);

  const listedIds = new Set(activeListings.map((l) => l.cosmetic_id));
  const items = rows
    .filter((r) => !listedIds.has(r.cosmetic_id))
    .map((r) => {
      const asset = assetMap.get(r.cosmetic_id);
      return {
        cosmeticId: r.cosmetic_id,
        cosmeticName: r.cosmetic_name,
        kind: r.kind || 'cosmetic',
        textureUrl: resolveOwnedCosmeticTextureUrl(r.texture_url, asset),
        isAnimated: Boolean(asset?.isAnimated),
        animationSpriteUrl: asset?.animationSpriteUrl ?? null,
        animationMetadata: asset?.animationMetadata ?? null,
        thumbnailUrl: asset?.thumbnailUrl ?? null,
        previewImageUrl: asset?.previewImageUrl ?? asset?.previewUrl ?? null,
      };
    });

  return {ok: true, items};
}

export async function countPendingIncomingTrades(
  db: MapleDatabase,
  minecraftUuid: string,
): Promise<number> {
  const normUuid = normalizeMinecraftUuid(minecraftUuid);
  const row = await db.queryOne<{cnt: number | string}>(
    `SELECT COUNT(*) AS cnt
     FROM cosmetic_trade_offers
     WHERE recipient_uuid = $1 AND status = 'pending'`,
    [normUuid],
  );
  return Math.max(0, Number(row?.cnt ?? 0));
}

async function hydrateTrades(
  db: MapleDatabase,
  callerUuid: string,
  rows: TradeOfferRow[],
  assetBaseUrl = '',
): Promise<TradeOfferDto[]> {
  if (rows.length === 0) return [];
  const uuids = new Set<string>();
  const cosmeticIds = new Set<string>();
  const parsed = rows.map((r) => {
    uuids.add(r.sender_uuid);
    uuids.add(r.recipient_uuid);
    const offeredIds = safeParseStringArray(r.offered_cosmetic_ids_json);
    const requestedIds = safeParseStringArray(r.requested_cosmetic_ids_json);
    for (const id of offeredIds) cosmeticIds.add(id);
    for (const id of requestedIds) cosmeticIds.add(id);
    return {row: r, offeredIds, requestedIds};
  });

  const [cards, summaries] = await Promise.all([
    resolveSocialPlayerCardsBatch(db, Array.from(uuids), assetBaseUrl),
    resolveCosmeticSummaryMap(db, Array.from(cosmeticIds), assetBaseUrl),
  ]);

  return parsed.map(({row, offeredIds, requestedIds}) => ({
    id: row.id,
    direction: row.recipient_uuid === callerUuid ? 'incoming' : 'outgoing',
    senderUuid: row.sender_uuid,
    recipientUuid: row.recipient_uuid,
    sender: cards.get(row.sender_uuid) ?? null,
    recipient: cards.get(row.recipient_uuid) ?? null,
    offeredCosmeticIds: offeredIds,
    requestedCosmeticIds: requestedIds,
    offeredCosmetics: offeredIds.map(
      (cid) =>
        summaries.get(cid) ?? {cosmeticId: cid, cosmeticName: cid, kind: 'cosmetic', textureUrl: null},
    ),
    requestedCosmetics: requestedIds.map(
      (cid) =>
        summaries.get(cid) ?? {cosmeticId: cid, cosmeticName: cid, kind: 'cosmetic', textureUrl: null},
    ),
    offeredShards: Number(row.offered_shards ?? 0),
    requestedShards: Number(row.requested_shards ?? 0),
    note: row.note,
    status: row.status,
    createdAtIso: row.created_at,
    updatedAtIso: row.updated_at,
    resolvedAtIso: row.resolved_at,
  }));
}

export async function listMyTrades(
  db: MapleDatabase,
  minecraftUuid: string,
  assetBaseUrl = '',
): Promise<{
  incoming: TradeOfferDto[];
  outgoing: TradeOfferDto[];
  history: TradeOfferDto[];
  pendingIncomingCount: number;
}> {
  const normUuid = normalizeMinecraftUuid(minecraftUuid);
  const rows = await db.queryAll<TradeOfferRow>(
    `SELECT id, sender_uuid, recipient_uuid, offered_cosmetic_ids_json,
            requested_cosmetic_ids_json, offered_shards, requested_shards,
            note, status, created_at, updated_at, resolved_at
     FROM cosmetic_trade_offers
     WHERE sender_uuid = $1 OR recipient_uuid = $1
     ORDER BY created_at DESC
     LIMIT 100`,
    [normUuid],
  );
  const hydrated = await hydrateTrades(db, normUuid, rows, assetBaseUrl);
  const incoming = hydrated.filter((t) => t.status === 'pending' && t.direction === 'incoming');
  const outgoing = hydrated.filter((t) => t.status === 'pending' && t.direction === 'outgoing');
  const history = hydrated.filter((t) => t.status !== 'pending');
  return {
    incoming,
    outgoing,
    history,
    pendingIncomingCount: incoming.length,
  };
}

export async function createTradeOffer(
  db: MapleDatabase,
  senderUuid: string,
  input: {
    recipientUuid: unknown;
    offeredCosmeticIds?: unknown;
    requestedCosmeticIds?: unknown;
    offeredShards?: unknown;
    requestedShards?: unknown;
    note?: unknown;
  },
  assetBaseUrl = '',
): Promise<{ok: true; trade: TradeOfferDto} | MarketErrorResult> {
  const normSender = normalizeMinecraftUuid(senderUuid);
  if (typeof input.recipientUuid !== 'string' || !input.recipientUuid.trim()) {
    return {ok: false, status: 400, code: 'VALIDATION_ERROR', error: 'Recipient player is required.'};
  }
  let normRecipient: string;
  try {
    normRecipient = normalizeMinecraftUuid(input.recipientUuid);
  } catch {
    return {ok: false, status: 400, code: 'INVALID_UUID', error: 'Invalid recipient UUID.'};
  }
  if (!normRecipient || normRecipient.length < 32) {
    return {ok: false, status: 400, code: 'INVALID_UUID', error: 'Invalid recipient UUID.'};
  }
  if (normRecipient === normSender) {
    return {
      ok: false,
      status: 400,
      code: 'SELF_TRADE_NOT_ALLOWED',
      error: 'You cannot send a trade offer to yourself.',
    };
  }

  const offeredIds = sanitizeCosmeticIdList(input.offeredCosmeticIds);
  const requestedIds = sanitizeCosmeticIdList(input.requestedCosmeticIds);
  if (!offeredIds || !requestedIds) {
    return {
      ok: false,
      status: 400,
      code: 'VALIDATION_ERROR',
      error: `Cosmetic lists must be arrays of up to ${MAX_TRADE_ITEMS_PER_SIDE} items per side.`,
    };
  }
  const offeredShards = sanitizeTradeShards(input.offeredShards);
  const requestedShards = sanitizeTradeShards(input.requestedShards);
  if (offeredShards === null || requestedShards === null) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_SHARDS',
      error: `Shards amount must be a whole number between 0 and ${MAX_TRADE_SHARDS.toLocaleString()}.`,
    };
  }
  if (
    offeredIds.length === 0 &&
    requestedIds.length === 0 &&
    offeredShards === 0 &&
    requestedShards === 0
  ) {
    return {
      ok: false,
      status: 400,
      code: 'EMPTY_TRADE',
      error: 'Add at least one cosmetic or Shards amount to create a trade.',
    };
  }

  const note = sanitizeTradeNote(input.note);
  const nowIso = new Date().toISOString();

  const txResult = await db.transaction(async (tx) => {
    if (!(await isPlayerInVerifiedRegistry(tx, normRecipient))) {
      return {
        ok: false as const,
        status: 404,
        code: 'PLAYER_NOT_FOUND',
        error: 'Recipient player was not found in Maple.',
      };
    }
    if (await arePlayersBlocked(tx, normSender, normRecipient)) {
      return {
        ok: false as const,
        status: 403,
        code: 'PLAYER_BLOCKED',
        error: 'You cannot trade with this player.',
      };
    }

    if (offeredIds.length > 0) {
      const ph = offeredIds.map((_, i) => `$${i + 2}`).join(', ');
      const owned = await tx.queryAll<{cosmetic_id: string}>(
        `SELECT cosmetic_id FROM minecraft_owned_cosmetics
         WHERE minecraft_uuid = $1 AND status = 'active' AND cosmetic_id IN (${ph})`,
        [normSender, ...offeredIds],
      );
      if (owned.length !== offeredIds.length) {
        return {
          ok: false as const,
          status: 403,
          code: 'COSMETIC_NOT_OWNED',
          error: 'One or more offered cosmetics are not in your inventory.',
        };
      }
      const listed = await tx.queryAll<{cosmetic_id: string}>(
        `SELECT cosmetic_id FROM cosmetic_market_listings
         WHERE seller_uuid = $1 AND status = 'active' AND cosmetic_id IN (${ph})`,
        [normSender, ...offeredIds],
      );
      if (listed.length > 0) {
        return {
          ok: false as const,
          status: 409,
          code: 'ITEM_LISTED_FOR_SALE',
          error: 'Cancel the active sale listing before offering a cosmetic in a trade.',
        };
      }
    }

    if (requestedIds.length > 0) {
      const ph = requestedIds.map((_, i) => `$${i + 2}`).join(', ');
      const targetOwned = await tx.queryAll<{cosmetic_id: string}>(
        `SELECT cosmetic_id FROM minecraft_owned_cosmetics
         WHERE minecraft_uuid = $1 AND status = 'active' AND cosmetic_id IN (${ph})`,
        [normRecipient, ...requestedIds],
      );
      if (targetOwned.length !== requestedIds.length) {
        return {
          ok: false as const,
          status: 400,
          code: 'REQUESTED_COSMETIC_NOT_OWNED',
          error: 'One or more requested cosmetics are no longer owned by that player.',
        };
      }
    }

    if (offeredShards > 0) {
      const ent = await tx.queryOne<{shards_balance: number}>(
        `SELECT shards_balance FROM minecraft_entitlements WHERE minecraft_uuid = $1`,
        [normSender],
      );
      const balance = Math.max(0, Number(ent?.shards_balance ?? 0));
      if (balance < offeredShards) {
        return {
          ok: false as const,
          status: 400,
          code: 'INSUFFICIENT_SHARDS',
          error: `You only have ${balance.toLocaleString()} Shards available.`,
        };
      }
    }

    const tradeId = makeId('trd');
    await tx.execute(
      `INSERT INTO cosmetic_trade_offers (
         id, sender_uuid, recipient_uuid, offered_cosmetic_ids_json,
         requested_cosmetic_ids_json, offered_shards, requested_shards,
         note, status, created_at, updated_at, resolved_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending', $9, $9, NULL)`,
      [
        tradeId,
        normSender,
        normRecipient,
        JSON.stringify(offeredIds),
        JSON.stringify(requestedIds),
        offeredShards,
        requestedShards,
        note,
        nowIso,
      ],
    );

    const row = await tx.queryOne<TradeOfferRow>(
      `SELECT id, sender_uuid, recipient_uuid, offered_cosmetic_ids_json,
              requested_cosmetic_ids_json, offered_shards, requested_shards,
              note, status, created_at, updated_at, resolved_at
       FROM cosmetic_trade_offers WHERE id = $1`,
      [tradeId],
    );
    return {ok: true as const, row: row!};
  });

  if (!txResult.ok) return txResult;
  const [dto] = await hydrateTrades(db, normSender, [txResult.row], assetBaseUrl);
  return {ok: true, trade: dto};
}

export async function acceptTradeOffer(
  db: MapleDatabase,
  recipientUuid: string,
  recipientUserId: string | null,
  tradeId: string,
  assetBaseUrl = '',
): Promise<{ok: true; trade: TradeOfferDto} | MarketErrorResult> {
  const normRecipient = normalizeMinecraftUuid(recipientUuid);
  const cleanId = tradeId.trim();
  const nowIso = new Date().toISOString();

  const runTransaction = () => db.transaction(async (tx) => {
    const lockClause = tx.dialect === 'postgres' ? ' FOR UPDATE' : '';
    const trade = await tx.queryOne<TradeOfferRow>(
      `SELECT id, sender_uuid, recipient_uuid, offered_cosmetic_ids_json,
              requested_cosmetic_ids_json, offered_shards, requested_shards,
              note, status, created_at, updated_at, resolved_at
       FROM cosmetic_trade_offers
       WHERE id = $1${lockClause}`,
      [cleanId],
    );
    if (!trade) {
      return {ok: false as const, status: 404, code: 'TRADE_NOT_FOUND', error: 'Trade offer not found.'};
    }
    if (trade.recipient_uuid !== normRecipient) {
      return {
        ok: false as const,
        status: 403,
        code: 'FORBIDDEN',
        error: 'Only the recipient can accept this trade offer.',
      };
    }
    if (trade.status !== 'pending') {
      return {
        ok: false as const,
        status: 409,
        code: 'TRADE_NOT_PENDING',
        error: `This trade is already ${trade.status}.`,
      };
    }
    if (await arePlayersBlocked(tx, trade.sender_uuid, trade.recipient_uuid)) {
      return {
        ok: false as const,
        status: 403,
        code: 'PLAYER_BLOCKED',
        error: 'Cannot accept a trade with a blocked player.',
      };
    }

    const offeredIds = safeParseStringArray(trade.offered_cosmetic_ids_json);
    const requestedIds = safeParseStringArray(trade.requested_cosmetic_ids_json);
    const offeredShards = Math.max(0, Number(trade.offered_shards ?? 0));
    const requestedShards = Math.max(0, Number(trade.requested_shards ?? 0));

    const senderRows: OwnedCosmeticRow[] = [];
    for (const cid of offeredIds) {
      const row = await tx.queryOne<OwnedCosmeticRow>(
        `SELECT id, minecraft_uuid, cosmetic_id, cosmetic_name, kind, equipped,
                texture_url, source_payment_id, tebex_transaction_id, status, granted_at, revoked_at
         FROM minecraft_owned_cosmetics
         WHERE minecraft_uuid = $1 AND cosmetic_id = $2 AND status = 'active'
         LIMIT 1`,
        [trade.sender_uuid, cid],
      );
      if (!row) {
        await tx.execute(
          `UPDATE cosmetic_trade_offers SET status = 'cancelled', updated_at = $1, resolved_at = $1 WHERE id = $2`,
          [nowIso, trade.id],
        );
        return {
          ok: false as const,
          status: 409,
          code: 'ITEM_NO_LONGER_OWNED',
          error: 'The sender no longer owns one of the offered cosmetics.',
        };
      }
      senderRows.push(row);
    }

    const recipientRows: OwnedCosmeticRow[] = [];
    for (const cid of requestedIds) {
      const row = await tx.queryOne<OwnedCosmeticRow>(
        `SELECT id, minecraft_uuid, cosmetic_id, cosmetic_name, kind, equipped,
                texture_url, source_payment_id, tebex_transaction_id, status, granted_at, revoked_at
         FROM minecraft_owned_cosmetics
         WHERE minecraft_uuid = $1 AND cosmetic_id = $2 AND status = 'active'
         LIMIT 1`,
        [trade.recipient_uuid, cid],
      );
      if (!row) {
        await tx.execute(
          `UPDATE cosmetic_trade_offers SET status = 'cancelled', updated_at = $1, resolved_at = $1 WHERE id = $2`,
          [nowIso, trade.id],
        );
        return {
          ok: false as const,
          status: 409,
          code: 'ITEM_NO_LONGER_OWNED',
          error: 'You no longer own one of the requested cosmetics.',
        };
      }
      recipientRows.push(row);
    }

    // Check duplicate ownership collisions (if swapping same item ID, treat as no-op conflict)
    const senderReceivingSet = new Set(requestedIds);
    for (const cid of offeredIds) {
      if (senderReceivingSet.has(cid)) continue;
      const alreadyOwned = await tx.queryOne<{id: string}>(
        `SELECT id FROM minecraft_owned_cosmetics
         WHERE minecraft_uuid = $1 AND cosmetic_id = $2 AND status = 'active' LIMIT 1`,
        [trade.recipient_uuid, cid],
      );
      if (alreadyOwned) {
        return {
          ok: false as const,
          status: 409,
          code: 'ALREADY_OWNED',
          error: 'You already own one of the offered cosmetics.',
        };
      }
    }
    const recipientReceivingSet = new Set(offeredIds);
    for (const cid of requestedIds) {
      if (recipientReceivingSet.has(cid)) continue;
      const alreadyOwned = await tx.queryOne<{id: string}>(
        `SELECT id FROM minecraft_owned_cosmetics
         WHERE minecraft_uuid = $1 AND cosmetic_id = $2 AND status = 'active' LIMIT 1`,
        [trade.sender_uuid, cid],
      );
      if (alreadyOwned) {
        return {
          ok: false as const,
          status: 409,
          code: 'ALREADY_OWNED',
          error: 'The sender already owns one of the requested cosmetics.',
        };
      }
    }

    // Transfer net Shards difference atomically so both sides stay consistent
    const netSenderToRecipient = offeredShards - requestedShards;
    if (netSenderToRecipient > 0) {
      const debit = await applyShardsBalanceChange(tx, {
        minecraftUuid: trade.sender_uuid,
        initiatedByUserId: recipientUserId,
        deltaShards: -netSenderToRecipient,
        entryType: 'trade_send',
        referenceId: trade.id,
        description: 'Sent Shards in cosmetic trade',
        nowIso,
      });
      if (!debit.ok) return debit;
      const credit = await applyShardsBalanceChange(tx, {
        minecraftUuid: trade.recipient_uuid,
        initiatedByUserId: recipientUserId,
        deltaShards: netSenderToRecipient,
        entryType: 'trade_receive',
        referenceId: trade.id,
        description: 'Received Shards in cosmetic trade',
        nowIso,
      });
      if (!credit.ok) return credit;
    } else if (netSenderToRecipient < 0) {
      const amount = Math.abs(netSenderToRecipient);
      const debit = await applyShardsBalanceChange(tx, {
        minecraftUuid: trade.recipient_uuid,
        initiatedByUserId: recipientUserId,
        deltaShards: -amount,
        entryType: 'trade_send',
        referenceId: trade.id,
        description: 'Sent Shards in cosmetic trade',
        nowIso,
      });
      if (!debit.ok) return debit;
      const credit = await applyShardsBalanceChange(tx, {
        minecraftUuid: trade.sender_uuid,
        initiatedByUserId: recipientUserId,
        deltaShards: amount,
        entryType: 'trade_receive',
        referenceId: trade.id,
        description: 'Received Shards in cosmetic trade',
        nowIso,
      });
      if (!credit.ok) return credit;
    }

    for (const row of senderRows) {
      if (senderReceivingSet.has(row.cosmetic_id)) continue;
      await transferCosmeticOwnership(tx, row, trade.recipient_uuid, nowIso);
      await cancelConflictingPendingOffersForMovedItem(
        tx,
        trade.sender_uuid,
        row.cosmetic_id,
        trade.id,
        null,
        nowIso,
      );
    }

    for (const row of recipientRows) {
      if (recipientReceivingSet.has(row.cosmetic_id)) continue;
      await transferCosmeticOwnership(tx, row, trade.sender_uuid, nowIso);
      await cancelConflictingPendingOffersForMovedItem(
        tx,
        trade.recipient_uuid,
        row.cosmetic_id,
        trade.id,
        null,
        nowIso,
      );
    }

    await tx.execute(
      `UPDATE cosmetic_trade_offers
       SET status = 'accepted', updated_at = $1, resolved_at = $1
       WHERE id = $2 AND status = 'pending'`,
      [nowIso, trade.id],
    );

    const updated = await tx.queryOne<TradeOfferRow>(
      `SELECT id, sender_uuid, recipient_uuid, offered_cosmetic_ids_json,
              requested_cosmetic_ids_json, offered_shards, requested_shards,
              note, status, created_at, updated_at, resolved_at
       FROM cosmetic_trade_offers WHERE id = $1`,
      [trade.id],
    );
    return {ok: true as const, row: updated!};
  });

  let txResult: Awaited<ReturnType<typeof runTransaction>>;
  try {
    txResult = await runTransaction();
  } catch (err) {
    if (err instanceof ItemMovedError) return ITEM_MOVED_RESULT;
    throw err;
  }

  if (!txResult.ok) return txResult;
  const [dto] = await hydrateTrades(db, normRecipient, [txResult.row], assetBaseUrl);
  return {ok: true, trade: dto};
}

export async function rejectTradeOffer(
  db: MapleDatabase,
  recipientUuid: string,
  tradeId: string,
): Promise<{ok: true; tradeId: string; status: 'rejected'} | MarketErrorResult> {
  const normRecipient = normalizeMinecraftUuid(recipientUuid);
  const cleanId = tradeId.trim();
  const trade = await db.queryOne<{id: string; recipient_uuid: string; status: TradeOfferStatus}>(
    `SELECT id, recipient_uuid, status FROM cosmetic_trade_offers WHERE id = $1 LIMIT 1`,
    [cleanId],
  );
  if (!trade) {
    return {ok: false, status: 404, code: 'TRADE_NOT_FOUND', error: 'Trade offer not found.'};
  }
  if (trade.recipient_uuid !== normRecipient) {
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN',
      error: 'Only the recipient can reject this trade offer.',
    };
  }
  if (trade.status !== 'pending') {
    return {
      ok: false,
      status: 409,
      code: 'TRADE_NOT_PENDING',
      error: `This trade is already ${trade.status}.`,
    };
  }
  const nowIso = new Date().toISOString();
  await db.execute(
    `UPDATE cosmetic_trade_offers
     SET status = 'rejected', updated_at = $1, resolved_at = $1
     WHERE id = $2 AND recipient_uuid = $3 AND status = 'pending'`,
    [nowIso, cleanId, normRecipient],
  );
  return {ok: true, tradeId: cleanId, status: 'rejected'};
}

export async function cancelTradeOffer(
  db: MapleDatabase,
  senderUuid: string,
  tradeId: string,
): Promise<{ok: true; tradeId: string; status: 'cancelled'} | MarketErrorResult> {
  const normSender = normalizeMinecraftUuid(senderUuid);
  const cleanId = tradeId.trim();
  const trade = await db.queryOne<{id: string; sender_uuid: string; status: TradeOfferStatus}>(
    `SELECT id, sender_uuid, status FROM cosmetic_trade_offers WHERE id = $1 LIMIT 1`,
    [cleanId],
  );
  if (!trade) {
    return {ok: false, status: 404, code: 'TRADE_NOT_FOUND', error: 'Trade offer not found.'};
  }
  if (trade.sender_uuid !== normSender) {
    return {
      ok: false,
      status: 403,
      code: 'FORBIDDEN',
      error: 'Only the sender can cancel this trade offer.',
    };
  }
  if (trade.status !== 'pending') {
    return {
      ok: false,
      status: 409,
      code: 'TRADE_NOT_PENDING',
      error: `This trade is already ${trade.status}.`,
    };
  }
  const nowIso = new Date().toISOString();
  await db.execute(
    `UPDATE cosmetic_trade_offers
     SET status = 'cancelled', updated_at = $1, resolved_at = $1
     WHERE id = $2 AND sender_uuid = $3 AND status = 'pending'`,
    [nowIso, cleanId, normSender],
  );
  return {ok: true, tradeId: cleanId, status: 'cancelled'};
}
