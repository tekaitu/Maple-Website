import crypto from 'node:crypto';
import type {ServerConfig} from '../config/env.ts';
import type {MapleDatabase, SqlExecutor} from '../db/client.ts';
import {
  ensureMinecraftEntitlementRow,
  getAccountViewByUserId,
  MAPLE_PLUS_PLAN_CONFIG,
  type MaplePlusPlanId,
} from './accountRepo.ts';
import {normalizeMinecraftUuid} from './minecraftOAuth.ts';
import {
  grantEntitlement,
  recomputeMinecraftAggregateEntitlements,
  restoreTebexEntitlementsForTransaction,
  revokeTebexEntitlementsForTransaction,
} from './entitlementsRepo.ts';
import {sha256Hex} from '../utils/crypto.ts';
import {DEFAULT_STORE_URL, isLocalDevHostname} from '../../shared/storeSurface.ts';

export type MapleProductType =
  | 'shards_bundle'
  | 'maple_plus'
  | 'cosmetic'
  | 'cosmetic_bundle'
  | 'badge';

export interface MapleStoreProductDef {
  id: string;
  name: string;
  productType: MapleProductType;
  tebexAddType: 'single' | 'subscription';
  priceCents: number;
  shardsAmount: number;
  maplePlusPlanId?: MaplePlusPlanId;
  durationDays?: number;
  cosmeticId?: string;
  bundleId?: string;
  badgeId?: string;
}

export const PREVIEW_ONLY_COSMETIC_IDS = new Set([
  'autumn-cloak',
  'obsidian-cloak',
  'emberlight-wings',
  'aurora-halo',
  'founder-crest',
  'wave-emote',
]);

export const MAPLE_STORE_PRODUCTS: Record<string, MapleStoreProductDef> = {
  'bundle-1200': {
    id: 'bundle-1200',
    name: '1,200 Shards Pack',
    productType: 'shards_bundle',
    tebexAddType: 'single',
    priceCents: 700,
    shardsAmount: 1200,
  },
  'bundle-3000': {
    id: 'bundle-3000',
    name: '3,000 Shards Pack',
    productType: 'shards_bundle',
    tebexAddType: 'single',
    priceCents: 1750,
    shardsAmount: 3000,
  },
  'bundle-6000': {
    id: 'bundle-6000',
    name: '6,000 Shards Pack',
    productType: 'shards_bundle',
    tebexAddType: 'single',
    priceCents: 3400,
    shardsAmount: 6000,
  },
  'bundle-12000': {
    id: 'bundle-12000',
    name: '12,000 Shards Pack',
    productType: 'shards_bundle',
    tebexAddType: 'single',
    priceCents: 6550,
    shardsAmount: 12000,
  },
  'maple-plus-3m': {
    id: 'maple-plus-3m',
    name: MAPLE_PLUS_PLAN_CONFIG['3m'].bundleName,
    productType: 'maple_plus',
    tebexAddType: 'subscription',
    priceCents: MAPLE_PLUS_PLAN_CONFIG['3m'].totalPriceCents,
    shardsAmount: 0,
    maplePlusPlanId: '3m',
    durationDays: MAPLE_PLUS_PLAN_CONFIG['3m'].durationDays,
  },
  'maple-plus-6m': {
    id: 'maple-plus-6m',
    name: MAPLE_PLUS_PLAN_CONFIG['6m'].bundleName,
    productType: 'maple_plus',
    tebexAddType: 'subscription',
    priceCents: MAPLE_PLUS_PLAN_CONFIG['6m'].totalPriceCents,
    shardsAmount: 0,
    maplePlusPlanId: '6m',
    durationDays: MAPLE_PLUS_PLAN_CONFIG['6m'].durationDays,
  },
  'maple-plus-12m': {
    id: 'maple-plus-12m',
    name: MAPLE_PLUS_PLAN_CONFIG['12m'].bundleName,
    productType: 'maple_plus',
    tebexAddType: 'subscription',
    priceCents: MAPLE_PLUS_PLAN_CONFIG['12m'].totalPriceCents,
    shardsAmount: 0,
    maplePlusPlanId: '12m',
    durationDays: MAPLE_PLUS_PLAN_CONFIG['12m'].durationDays,
  },
};

export const TEBEX_OFFICIAL_WEBHOOK_IPS = new Set(['18.209.80.3', '54.87.231.232']);

function isValidPackageId(raw: string | null | undefined): raw is string {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (
    lower === '0' ||
    lower === 'todo' ||
    lower.includes('placeholder') ||
    lower.includes('your_') ||
    lower.includes('example') ||
    lower.includes('changeme')
  ) {
    return false;
  }
  return true;
}

async function resolveDynamicProductAndPackage(
  exec: SqlExecutor,
  productId: string,
): Promise<{product: MapleStoreProductDef; tebexPackageId?: string} | null> {
  const dbShardPkg = await exec
    .queryOne<{
      id: string;
      name: string;
      shards_amount: number | string;
      bonus_shards: number | string;
      price_cents: number | string;
      tebex_package_id: string | null;
      is_published: number | boolean;
    }>(
      `SELECT id, name, shards_amount, bonus_shards, price_cents, tebex_package_id, is_published
       FROM maple_shard_packages
       WHERE id = $1
       LIMIT 1`,
      [productId],
    )
    .catch(() => null);
  if (dbShardPkg) {
    if (dbShardPkg.is_published !== true && dbShardPkg.is_published !== 1) {
      return null;
    }
    const baseShards = Math.max(0, Math.trunc(Number(dbShardPkg.shards_amount) || 0));
    const bonusShards = Math.max(0, Math.trunc(Number(dbShardPkg.bonus_shards) || 0));
    return {
      product: {
        id: dbShardPkg.id,
        name: dbShardPkg.name,
        productType: 'shards_bundle',
        tebexAddType: 'single',
        priceCents: Math.max(0, Math.trunc(Number(dbShardPkg.price_cents) || 0)),
        shardsAmount: baseShards + bonusShards,
      },
      tebexPackageId: dbShardPkg.tebex_package_id ?? undefined,
    };
  }

  const staticProd = MAPLE_STORE_PRODUCTS[productId];
  if (staticProd) {
    return {product: staticProd};
  }

  const cosmetic = await exec
    .queryOne<{
      id: string;
      slug: string;
      name: string;
      price_usd_cents: number | null;
      tebex_package_id: string | null;
      is_published: number | boolean;
    }>(
      `SELECT id, slug, name, price_usd_cents, tebex_package_id, is_published
       FROM store_cosmetic_catalog
       WHERE id = $1 OR slug = $1
       LIMIT 1`,
      [productId],
    )
    .catch(() => null);
  if (cosmetic && (cosmetic.is_published === true || cosmetic.is_published === 1)) {
    return {
      product: {
        id: cosmetic.id,
        name: cosmetic.name,
        productType: 'cosmetic',
        tebexAddType: 'single',
        priceCents: Number(cosmetic.price_usd_cents ?? 0),
        shardsAmount: 0,
        cosmeticId: cosmetic.id,
      },
      tebexPackageId: cosmetic.tebex_package_id ?? undefined,
    };
  }

  const bundle = await exec
    .queryOne<{
      id: string;
      name: string;
      price_usd_cents: number | null;
      tebex_package_id: string | null;
      is_active: number | boolean;
    }>(
      `SELECT id, name, price_usd_cents, tebex_package_id, is_active
       FROM cosmetic_bundles
       WHERE id = $1
       LIMIT 1`,
      [productId],
    )
    .catch(() => null);
  if (bundle && (bundle.is_active === true || bundle.is_active === 1)) {
    return {
      product: {
        id: bundle.id,
        name: bundle.name,
        productType: 'cosmetic_bundle',
        tebexAddType: 'single',
        priceCents: Number(bundle.price_usd_cents ?? 0),
        shardsAmount: 0,
        bundleId: bundle.id,
      },
      tebexPackageId: bundle.tebex_package_id ?? undefined,
    };
  }

  const badge = await exec
    .queryOne<{
      id: string;
      name: string;
      price_usd_cents: number;
      tebex_package_id: string | null;
      is_purchasable: number | boolean;
      is_active: number | boolean;
    }>(
      `SELECT id, name, price_usd_cents, tebex_package_id, is_purchasable, is_active
       FROM maple_badge_catalog
       WHERE id = $1 OR id = REPLACE($1, 'badge-', '')
       LIMIT 1`,
      [productId],
    )
    .catch(() => null);
  if (
    badge &&
    (badge.is_active === true || badge.is_active === 1) &&
    (badge.is_purchasable === true || badge.is_purchasable === 1)
  ) {
    return {
      product: {
        id: badge.id,
        name: `${badge.name} Badge`,
        productType: 'badge',
        tebexAddType: 'single',
        priceCents: Number(badge.price_usd_cents ?? 0),
        shardsAmount: 0,
        badgeId: badge.id,
      },
      tebexPackageId: badge.tebex_package_id ?? undefined,
    };
  }

  return null;
}

const TEBEX_MAPPINGS_CACHE_TTL_MS = 30_000;
const tebexMappingsCacheByDb = new WeakMap<
  object,
  Map<string, {expiresAt: number; mappings: Record<string, string>}>
>();

export function invalidateTebexPackageMappingsCache(db?: object): void {
  if (db) tebexMappingsCacheByDb.delete(db);
}

export async function resolveEffectivePackageMappings(
  exec: SqlExecutor,
  config: ServerConfig,
): Promise<Record<string, string>> {
  const sig = JSON.stringify(config.tebex.packageMappings ?? {});
  let dbMap = tebexMappingsCacheByDb.get(exec);
  if (!dbMap) {
    dbMap = new Map();
    tebexMappingsCacheByDb.set(exec, dbMap);
  }
  const cached = dbMap.get(sig);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.mappings;
  }

  const merged: Record<string, string> = {};
  for (const [productId, pkgId] of Object.entries(config.tebex.packageMappings)) {
    if (!PREVIEW_ONLY_COSMETIC_IDS.has(productId) && isValidPackageId(pkgId)) {
      merged[productId] = pkgId.trim();
    }
  }

  const isTrue = (v: unknown) => v === true || v === 1 || v === '1';

  // Split into two pairs to reduce concurrent connection pressure on the serverless pg pool.
  const [dbRows, dynamicCosmetics] = await Promise.all([
    exec
      .queryAll<{product_id: string; tebex_package_id: string | null; active: number | boolean}>(
        `SELECT product_id, tebex_package_id, active FROM tebex_product_mappings`,
      )
      .catch(() => []),
    exec
      .queryAll<{id: string; tebex_package_id: string | null; is_published: number | boolean}>(
        `SELECT id, tebex_package_id, is_published FROM store_cosmetic_catalog WHERE tebex_package_id IS NOT NULL`,
      )
      .catch(() => []),
  ]);
  const [dynamicBundles, dynamicBadges] = await Promise.all([
    exec
      .queryAll<{id: string; tebex_package_id: string | null; is_active: number | boolean}>(
        `SELECT id, tebex_package_id, is_active FROM cosmetic_bundles WHERE tebex_package_id IS NOT NULL`,
      )
      .catch(() => []),
    exec
      .queryAll<{
        id: string;
        tebex_package_id: string | null;
        is_active: number | boolean;
        is_purchasable: number | boolean;
      }>(
        `SELECT id, tebex_package_id, is_active, is_purchasable FROM maple_badge_catalog WHERE tebex_package_id IS NOT NULL`,
      )
      .catch(() => []),
  ]);

  for (const row of dbRows) {
    if (isTrue(row.active) && isValidPackageId(row.tebex_package_id)) {
      merged[row.product_id] = row.tebex_package_id.trim();
    }
  }
  for (const row of dynamicCosmetics) {
    if (isTrue(row.is_published) && isValidPackageId(row.tebex_package_id) && !merged[row.id]) {
      merged[row.id] = row.tebex_package_id.trim();
    }
  }
  for (const row of dynamicBundles) {
    if (isTrue(row.is_active) && isValidPackageId(row.tebex_package_id) && !merged[row.id]) {
      merged[row.id] = row.tebex_package_id.trim();
    }
  }
  for (const row of dynamicBadges) {
    if (
      isTrue(row.is_active) &&
      isTrue(row.is_purchasable) &&
      isValidPackageId(row.tebex_package_id) &&
      !merged[row.id]
    ) {
      merged[row.id] = row.tebex_package_id.trim();
    }
  }

  const dynamicShardPackages = await exec
    .queryAll<{id: string; tebex_package_id: string | null; is_published: number | boolean}>(
      `SELECT id, tebex_package_id, is_published FROM maple_shard_packages WHERE tebex_package_id IS NOT NULL`,
    )
    .catch(() => []);
  for (const row of dynamicShardPackages) {
    if (isTrue(row.is_published) && isValidPackageId(row.tebex_package_id)) {
      merged[row.id] = row.tebex_package_id.trim();
    }
  }

  dbMap.set(sig, {
    expiresAt: Date.now() + TEBEX_MAPPINGS_CACHE_TTL_MS,
    mappings: merged,
  });
  return merged;
}

export async function getStoreCatalogCapabilities(
  exec: SqlExecutor,
  config: ServerConfig,
): Promise<{
  tebexCheckoutConfigured: boolean;
  tebexWebhookConfigured: boolean;
  productAvailability: Record<string, boolean>;
}> {
  const mappings = await resolveEffectivePackageMappings(exec, config);
  const productAvailability: Record<string, boolean> = {};
  for (const productId of new Set([...Object.keys(MAPLE_STORE_PRODUCTS), ...Object.keys(mappings)])) {
    productAvailability[productId] = Boolean(config.tebex.configured && mappings[productId]);
  }
  return {
    tebexCheckoutConfigured: config.tebex.configured,
    tebexWebhookConfigured: config.tebex.webhookConfigured,
    productAvailability,
  };
}

export function computeCheckoutAssocSignature(
  sessionSecret: string,
  params: {
    checkoutSessionId: string;
    userId: string;
    minecraftUuid: string;
    productId: string;
    tebexPackageId: string;
  },
): string {
  const normUuid = normalizeMinecraftUuid(params.minecraftUuid);
  const payload = `${params.checkoutSessionId}:${params.userId}:${normUuid}:${params.productId}:${params.tebexPackageId}`;
  return crypto.createHmac('sha256', sessionSecret).update(payload, 'utf8').digest('hex');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  const normA = a.trim().toLowerCase();
  const normB = b.trim().toLowerCase();
  if (!normA || !normB || normA.length !== normB.length) return false;
  if (!/^[0-9a-f]+$/.test(normA) || !/^[0-9a-f]+$/.test(normB)) return false;
  return crypto.timingSafeEqual(Buffer.from(normA, 'utf8'), Buffer.from(normB, 'utf8'));
}

function isSafeExternalCheckoutUrl(rawUrl: unknown, apiBaseUrl: string): rawUrl is string {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === 'https:') {
      return true;
    }
    if (parsed.protocol === 'http:') {
      const apiOrigin = new URL(apiBaseUrl);
      const isLocalTest =
        (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') &&
        parsed.hostname === apiOrigin.hostname;
      return isLocalTest;
    }
    return false;
  } catch {
    return false;
  }
}

async function appendFinancialAuditLog(
  exec: SqlExecutor,
  params: {
    eventType: string;
    source: string;
    actorType: 'user' | 'tebex_webhook' | 'staff' | 'system';
    actorId?: string | null;
    userId?: string | null;
    minecraftUuid?: string | null;
    paymentRecordId?: string | null;
    tebexTransactionId?: string | null;
    tebexWebhookId?: string | null;
    productId?: string | null;
    tebexPackageId?: string | null;
    amountCents?: number;
    currency?: string;
    details?: Record<string, unknown>;
    createdAt?: string;
  },
): Promise<void> {
  const id = `faud_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`;
  const normMcUuid = params.minecraftUuid ? normalizeMinecraftUuid(params.minecraftUuid) : null;
  await exec.execute(
    `INSERT INTO financial_audit_logs (
       id, event_type, source, actor_type, actor_id, user_id, minecraft_uuid, payment_record_id,
       tebex_transaction_id, tebex_webhook_id, product_id, tebex_package_id,
       amount_cents, currency, details_json, created_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
    [
      id,
      params.eventType,
      params.source,
      params.actorType,
      params.actorId ?? null,
      params.userId ?? null,
      normMcUuid && /^[0-9a-f]{32}$/.test(normMcUuid) ? normMcUuid : null,
      params.paymentRecordId ?? null,
      params.tebexTransactionId ?? null,
      params.tebexWebhookId ?? null,
      params.productId ?? null,
      params.tebexPackageId ?? null,
      Math.trunc(params.amountCents ?? 0),
      (params.currency ?? 'USD').toUpperCase().slice(0, 8),
      params.details ? JSON.stringify(params.details) : null,
      params.createdAt ?? new Date().toISOString(),
    ],
  );
}

export async function createTebexCheckoutSession(
  db: MapleDatabase,
  config: ServerConfig,
  params: {
    userId: string;
    productId: string;
    returnBaseUrl: string;
    returnSurface?: 'main_site' | 'store_domain';
    fetchImpl?: typeof fetch;
  },
): Promise<
  | {
      ok: true;
      checkoutUrl: string;
      sessionId: string;
      basketIdent: string;
      productId: string;
    }
  | {ok: false; status: number; error: string}
> {
  if (!config.tebex.configured || !config.tebex.publicToken || !config.tebex.privateKey) {
    return {
      ok: false,
      status: 503,
      error: 'Tebex checkout is not configured on the server yet.',
    };
  }

  const normalizedProductId = params.productId.trim();
  if (PREVIEW_ONLY_COSMETIC_IDS.has(normalizedProductId)) {
    return {
      ok: false,
      status: 400,
      error: 'Cosmetic items are currently preview-only and cannot be purchased yet.',
    };
  }

  const resolvedProd = await resolveDynamicProductAndPackage(db, normalizedProductId);
  if (!resolvedProd) {
    return {
      ok: false,
      status: 400,
      error: 'Unknown store product selected.',
    };
  }
  const product = resolvedProd.product;

  const mappings = await resolveEffectivePackageMappings(db, config);
  const tebexPackageId = mappings[product.id] ?? resolvedProd.tebexPackageId ?? '';
  if (!isValidPackageId(tebexPackageId)) {
    return {
      ok: false,
      status: 503,
      error: `Checkout is not active for ${product.name} yet (missing Tebex package mapping).`,
    };
  }

  const account = await getAccountViewByUserId(db, params.userId);
  if (!account || account.accountStatus !== 'active') {
    return {
      ok: false,
      status: 403,
      error: 'An active Maple Account is required to start checkout.',
    };
  }

  const verifiedMcUuid = account.linkedMinecraft?.ownershipVerifiedViaMicrosoft
    ? normalizeMinecraftUuid(account.linkedMinecraft.minecraftUuid)
    : '';
  if (!/^[0-9a-f]{32}$/.test(verifiedMcUuid)) {
    return {
      ok: false,
      status: 403,
      error:
        'Link and verify your Minecraft: Java Edition account via Microsoft before purchasing Minecraft entitlements or subscriptions.',
    };
  }

  const checkoutSessionId = `chk_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  const assocSig = computeCheckoutAssocSignature(config.sessionSecret, {
    checkoutSessionId,
    userId: account.id,
    minecraftUuid: verifiedMcUuid,
    productId: product.id,
    tebexPackageId,
  });

  const cleanBaseUrl = params.returnBaseUrl.replace(/\/+$/, '');
  const encodedSession = encodeURIComponent(checkoutSessionId);
  let completeUrl: string;
  let cancelUrl: string;
  if (product.productType === 'shards_bundle') {
    const shardsBase =
      params.returnSurface === 'store_domain' || isLocalDevHostname(cleanBaseUrl)
        ? cleanBaseUrl
        : (config.storeUrl || DEFAULT_STORE_URL).replace(/\/+$/, '');
    completeUrl = `${shardsBase}/shards?checkout=returned&session=${encodedSession}`;
    cancelUrl = `${shardsBase}/shards?checkout=cancelled&session=${encodedSession}`;
  } else if (params.returnSurface === 'store_domain') {
    completeUrl = `${cleanBaseUrl}/checkout/return?session=${encodedSession}`;
    cancelUrl = `${cleanBaseUrl}/checkout/cancelled?session=${encodedSession}`;
  } else {
    completeUrl = `${cleanBaseUrl}/store?checkout=returned&session=${encodedSession}`;
    cancelUrl = `${cleanBaseUrl}/store?checkout=cancelled&session=${encodedSession}`;
  }

  const basicAuth = Buffer.from(
    `${config.tebex.publicToken}:${config.tebex.privateKey}`,
    'utf8',
  ).toString('base64');
  const fetchFn = params.fetchImpl ?? fetch;

  const basketPayload: Record<string, unknown> = {
    complete_url: completeUrl,
    cancel_url: cancelUrl,
    complete_auto_redirect: true,
    custom: {
      maple_checkout_id: checkoutSessionId,
      maple_user_id: account.id,
      maple_minecraft_uuid: verifiedMcUuid,
      maple_product_id: product.id,
      maple_assoc_sig: assocSig,
    },
  };

  if (account.linkedMinecraft?.currentUsername) {
    basketPayload.username = account.linkedMinecraft.currentUsername;
  }

  let basketIdent = '';
  let checkoutUrl = '';

  try {
    const createBasketRes = await fetchFn(
      `${config.tebex.apiBaseUrl}/accounts/${encodeURIComponent(config.tebex.publicToken)}/baskets`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basicAuth}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(basketPayload),
        signal: AbortSignal.timeout(15000),
      },
    );

    const createJson = (await createBasketRes.json().catch(() => null)) as {
      data?: {ident?: string; links?: {checkout?: string}};
      detail?: string;
      message?: string;
    } | null;

    if (!createBasketRes.ok || !createJson?.data?.ident) {
      const detail = createJson?.detail ?? createJson?.message ?? `HTTP ${createBasketRes.status}`;
      console.error('[Maple Tebex] Basket creation failed:', detail);
      return {
        ok: false,
        status: 502,
        error: 'Unable to create Tebex checkout basket right now. Please try again shortly.',
      };
    }

    basketIdent = createJson.data.ident.trim();

    const addPackageRes = await fetchFn(
      `${config.tebex.apiBaseUrl}/baskets/${encodeURIComponent(basketIdent)}/packages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basicAuth}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          package_id: tebexPackageId,
          quantity: 1,
          type: product.tebexAddType,
        }),
        signal: AbortSignal.timeout(15000),
      },
    );

    const addJson = (await addPackageRes.json().catch(() => null)) as {
      data?: {ident?: string; links?: {checkout?: string}};
      detail?: string;
      message?: string;
    } | null;

    if (!addPackageRes.ok) {
      const detail = addJson?.detail ?? addJson?.message ?? `HTTP ${addPackageRes.status}`;
      console.error('[Maple Tebex] Add package to basket failed:', detail);
      return {
        ok: false,
        status: 502,
        error: 'Unable to add selected Maple item to Tebex basket. Verify Tebex package configuration.',
      };
    }

    const candidateUrl = addJson?.data?.links?.checkout ?? createJson.data.links?.checkout;
    if (!isSafeExternalCheckoutUrl(candidateUrl, config.tebex.apiBaseUrl)) {
      console.error('[Maple Tebex] Invalid or missing checkout link in basket response.');
      return {
        ok: false,
        status: 502,
        error: 'Tebex did not return a valid checkout URL.',
      };
    }
    checkoutUrl = candidateUrl.trim();
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Network error';
    console.error('[Maple Tebex] Headless API communication error:', msg);
    return {
      ok: false,
      status: 503,
      error: 'Payment service is temporarily unavailable. Please try again in a moment.',
    };
  }

  const nowIso = new Date().toISOString();
  await db.transaction(async (tx) => {
    await ensureMinecraftEntitlementRow(tx, {
      minecraftUuid: verifiedMcUuid,
      username: account.linkedMinecraft?.currentUsername ?? null,
      skinUrl: account.linkedMinecraft?.skinPreviewUrl ?? null,
      skinVariant: account.linkedMinecraft?.skinVariant ?? 'classic',
    });

    await tx.execute(
      `INSERT INTO tebex_checkout_sessions (
         id, user_id, minecraft_uuid, initiated_by_user_id, product_id, product_type,
         tebex_package_id, tebex_basket_ident, checkout_url, expected_amount_cents,
         currency, verification_token_hash, status, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'USD', $11, 'created', $12, $13)`,
      [
        checkoutSessionId,
        account.id,
        verifiedMcUuid,
        account.id,
        product.id,
        product.productType,
        tebexPackageId,
        basketIdent,
        checkoutUrl,
        product.priceCents,
        sha256Hex(assocSig),
        nowIso,
        nowIso,
      ],
    );

    await appendFinancialAuditLog(tx, {
      eventType: 'checkout_created',
      source: 'tebex_headless',
      actorType: 'user',
      actorId: account.id,
      userId: account.id,
      minecraftUuid: verifiedMcUuid,
      productId: product.id,
      tebexPackageId,
      amountCents: product.priceCents,
      currency: 'USD',
      details: {
        checkoutSessionId,
        basketIdent,
        minecraftUuid: verifiedMcUuid,
        minecraftUsername: account.linkedMinecraft?.currentUsername ?? null,
      },
      createdAt: nowIso,
    });
  });

  return {
    ok: true,
    checkoutUrl,
    sessionId: checkoutSessionId,
    basketIdent,
    productId: product.id,
  };
}

export async function getCheckoutSessionStatusForUser(
  db: MapleDatabase,
  userId: string,
  checkoutSessionId: string,
): Promise<
  | {
      ok: true;
      session: {
        id: string;
        productId: string;
        productType: MapleProductType;
        status: string;
        tebexTransactionId: string | null;
        createdAtIso: string;
        completedAtIso: string | null;
      };
    }
  | {ok: false; status: number; error: string}
> {
  const row = await db.queryOne<{
    id: string;
    user_id: string;
    product_id: string;
    product_type: MapleProductType;
    status: string;
    tebex_transaction_id: string | null;
    created_at: string;
    completed_at: string | null;
  }>(
    `SELECT id, user_id, product_id, product_type, status, tebex_transaction_id, created_at, completed_at
     FROM tebex_checkout_sessions
     WHERE id = $1`,
    [checkoutSessionId],
  );

  if (!row) {
    return {ok: false, status: 404, error: 'Checkout session not found.'};
  }
  if (row.user_id !== userId) {
    return {ok: false, status: 403, error: 'You are not authorized to inspect this checkout session.'};
  }

  return {
    ok: true,
    session: {
      id: row.id,
      productId: row.product_id,
      productType: row.product_type,
      status: row.status,
      tebexTransactionId: row.tebex_transaction_id,
      createdAtIso: row.created_at,
      completedAtIso: row.completed_at,
    },
  };
}

/**
 * Official Tebex two-step webhook signature verification:
 * 1. SHA-256 hex digest of raw request body
 * 2. HMAC-SHA256 hex digest of that SHA-256 hex string using TEBEX_WEBHOOK_SECRET
 * 3. Constant-time comparison against X-Signature header
 */
export function computeTebexWebhookSignature(rawBody: Buffer | string, webhookSecret: string): string {
  const bodyHash = crypto.createHash('sha256').update(rawBody).digest('hex');
  return crypto.createHmac('sha256', webhookSecret).update(bodyHash, 'utf8').digest('hex');
}

export function verifyTebexWebhookSignature(params: {
  rawBody: Buffer | string | null | undefined;
  signatureHeader: string | undefined;
  webhookSecret: string | null | undefined;
}): boolean {
  if (!params.webhookSecret || !params.signatureHeader || !params.rawBody) {
    return false;
  }
  const provided = params.signatureHeader.trim().toLowerCase();
  if (provided.length !== 64 || !/^[0-9a-f]{64}$/.test(provided)) {
    return false;
  }
  const expected = computeTebexWebhookSignature(params.rawBody, params.webhookSecret);
  return timingSafeHexEqual(provided, expected);
}

interface TebexWebhookEnvelope {
  id?: unknown;
  type?: unknown;
  date?: unknown;
  subject?: Record<string, unknown>;
}

interface ParsedPaymentDetails {
  transactionId: string | null;
  recurringReference: string | null;
  basketIdent: string | null;
  amountCents: number;
  currency: string;
  payerEmail: string | null;
  paymentMethod: string;
  productPackageIds: string[];
  custom: Record<string, unknown>;
}

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function asString(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

function extractPaymentDetails(subject: Record<string, unknown>, fallbackId: string): ParsedPaymentDetails {
  const initialPayment = asRecord(subject.initial_payment);
  const lastPayment = asRecord(subject.last_payment);
  const effectivePayment =
    Object.keys(lastPayment).length > 0
      ? lastPayment
      : Object.keys(initialPayment).length > 0
        ? initialPayment
        : subject;

  const transactionId =
    asString(effectivePayment.transaction_id) ??
    asString(effectivePayment.transaction) ??
    asString(subject.transaction_id) ??
    asString(subject.transaction) ??
    null;

  const recurringReference =
    asString(subject.reference) ??
    asString(asRecord(subject['recurring-payment']).reference) ??
    asString(asRecord(effectivePayment['recurring-payment']).reference) ??
    null;

  const priceObj = asRecord(effectivePayment.price ?? subject.price);
  const rawAmount = Number(priceObj.amount ?? 0);
  const amountCents = Number.isFinite(rawAmount) ? Math.max(0, Math.round(rawAmount * 100)) : 0;
  const currency = (asString(priceObj.currency) ?? 'USD').toUpperCase().slice(0, 8);

  const customerObj = asRecord(effectivePayment.customer ?? subject.customer);
  const payerEmail = asString(customerObj.email);
  const paymentMethodObj = asRecord(effectivePayment.payment_method ?? subject.payment_method);
  const paymentMethod = asString(paymentMethodObj.name) ?? 'tebex';

  const productsRaw = Array.isArray(effectivePayment.products)
    ? effectivePayment.products
    : Array.isArray(subject.products)
      ? subject.products
      : [];

  const productPackageIds: string[] = [];
  let mergedCustom: Record<string, unknown> = {
    ...asRecord(initialPayment.custom),
    ...asRecord(subject.custom),
    ...asRecord(effectivePayment.custom),
  };
  let productRecurringRef = recurringReference;

  for (const item of productsRaw) {
    const prod = asRecord(item);
    const pkgId = asString(prod.id ?? prod.package_id);
    if (pkgId) productPackageIds.push(pkgId);
    const prodCustom = asRecord(prod.custom);
    if (Object.keys(prodCustom).length > 0) {
      mergedCustom = {...prodCustom, ...mergedCustom};
    }
    const prodRecRef = asString(asRecord(prod['recurring-payment']).reference);
    if (!productRecurringRef && prodRecRef) {
      productRecurringRef = prodRecRef;
    }
  }

  const basketIdent =
    asString(subject.basket_ident) ??
    asString(asRecord(subject.basket).ident) ??
    asString(effectivePayment.basket_ident) ??
    asString(asRecord(effectivePayment.basket).ident) ??
    asString(mergedCustom.maple_basket_ident) ??
    null;

  return {
    transactionId: transactionId ?? (recurringReference ? null : fallbackId),
    recurringReference: productRecurringRef,
    basketIdent,
    amountCents,
    currency,
    payerEmail,
    paymentMethod,
    productPackageIds,
    custom: mergedCustom,
  };
}

interface VerifiedSessionMatch {
  userId: string;
  initiatedByUserId: string;
  minecraftUuid: string;
  product: MapleStoreProductDef;
  checkoutSessionId: string;
  tebexPackageId: string;
  basketIdent: string;
}

async function resolveVerifiedCheckoutSession(
  exec: SqlExecutor,
  config: ServerConfig,
  details: ParsedPaymentDetails,
): Promise<{ok: true; match: VerifiedSessionMatch} | {ok: false; reason: string}> {
  const customCheckoutId = asString(details.custom.maple_checkout_id);
  const customUserId = asString(details.custom.maple_user_id);
  const customMcUuidRaw = asString(details.custom.maple_minecraft_uuid);
  const customMcUuid = customMcUuidRaw ? normalizeMinecraftUuid(customMcUuidRaw) : '';
  const customSig = asString(details.custom.maple_assoc_sig);

  if (!customCheckoutId || !customUserId || !customSig || !/^[0-9a-f]{32}$/.test(customMcUuid)) {
    return {
      ok: false,
      reason:
        'Missing or invalid Maple checkout association metadata (maple_checkout_id, maple_user_id, maple_minecraft_uuid, or signature).',
    };
  }

  const sessionRow = await exec.queryOne<{
    id: string;
    user_id: string;
    minecraft_uuid: string | null;
    initiated_by_user_id: string | null;
    product_id: string;
    product_type: MapleProductType;
    tebex_package_id: string;
    tebex_basket_ident: string;
    verification_token_hash: string;
  }>(
    `SELECT id, user_id, minecraft_uuid, initiated_by_user_id, product_id, product_type,
            tebex_package_id, tebex_basket_ident, verification_token_hash
     FROM tebex_checkout_sessions
     WHERE id = $1`,
    [customCheckoutId],
  );

  if (!sessionRow) {
    return {ok: false, reason: `Checkout session ${customCheckoutId} not found.`};
  }

  if (sessionRow.user_id !== customUserId) {
    return {
      ok: false,
      reason: `Account mismatch on checkout session ${customCheckoutId}.`,
    };
  }

  const sessionMcUuid = sessionRow.minecraft_uuid ? normalizeMinecraftUuid(sessionRow.minecraft_uuid) : '';
  if (!/^[0-9a-f]{32}$/.test(sessionMcUuid) || sessionMcUuid !== customMcUuid) {
    return {
      ok: false,
      reason: `Minecraft UUID mismatch on checkout session ${customCheckoutId}.`,
    };
  }

  const expectedSig = computeCheckoutAssocSignature(config.sessionSecret, {
    checkoutSessionId: sessionRow.id,
    userId: sessionRow.user_id,
    minecraftUuid: sessionMcUuid,
    productId: sessionRow.product_id,
    tebexPackageId: sessionRow.tebex_package_id,
  });

  if (
    !timingSafeHexEqual(customSig, expectedSig) ||
    !timingSafeHexEqual(sha256Hex(customSig), sessionRow.verification_token_hash)
  ) {
    return {
      ok: false,
      reason: `Cryptographic Minecraft UUID association check failed for session ${customCheckoutId}.`,
    };
  }

  if (details.basketIdent && details.basketIdent !== sessionRow.tebex_basket_ident) {
    return {
      ok: false,
      reason: `Basket identifier mismatch for session ${customCheckoutId}.`,
    };
  }

  if (
    details.productPackageIds.length > 0 &&
    !details.productPackageIds.includes(sessionRow.tebex_package_id)
  ) {
    return {
      ok: false,
      reason: `Purchased Tebex package (${details.productPackageIds.join(',')}) does not match session package (${sessionRow.tebex_package_id}).`,
    };
  }

  if (PREVIEW_ONLY_COSMETIC_IDS.has(sessionRow.product_id)) {
    return {ok: false, reason: 'Preview-only cosmetics cannot be delivered.'};
  }

  const resolvedProd = await resolveDynamicProductAndPackage(exec, sessionRow.product_id);
  if (!resolvedProd) {
    return {ok: false, reason: `Unknown Maple product ${sessionRow.product_id}.`};
  }
  const product = resolvedProd.product;

  return {
    ok: true,
    match: {
      userId: sessionRow.user_id,
      initiatedByUserId: sessionRow.initiated_by_user_id ?? sessionRow.user_id,
      minecraftUuid: sessionMcUuid,
      product,
      checkoutSessionId: sessionRow.id,
      tebexPackageId: sessionRow.tebex_package_id,
      basketIdent: sessionRow.tebex_basket_ident,
    },
  };
}

async function syncMinecraftMaplePlusAggregate(
  exec: SqlExecutor,
  minecraftUuid: string,
  nowIso: string,
): Promise<void> {
  await recomputeMinecraftAggregateEntitlements(exec, minecraftUuid, nowIso);
}

async function applyMaplePlusGrantOnce(
  exec: SqlExecutor,
  params: {
    minecraftUuid: string;
    initiatedByUserId: string | null;
    planId: MaplePlusPlanId;
    durationDays: number;
    transactionId: string;
    recurringReference: string | null;
    paymentRecordId: string;
    grantType: 'initial' | 'renewal';
    nowIso: string;
  },
): Promise<{applied: boolean; periodEndIso: string}> {
  const normUuid = await ensureMinecraftEntitlementRow(exec, {
    minecraftUuid: params.minecraftUuid,
  });

  const existingGrant = await exec.queryOne<{
    transaction_id: string;
    subscription_id: string;
  }>(
    `SELECT transaction_id, subscription_id FROM minecraft_maple_plus_tx_grants WHERE transaction_id = $1`,
    [params.transactionId],
  );

  if (existingGrant) {
    if (params.recurringReference) {
      await exec.execute(
        `UPDATE minecraft_maple_plus_subscriptions
         SET tebex_recurring_reference = COALESCE(tebex_recurring_reference, $1), updated_at = $2
         WHERE id = $3`,
        [params.recurringReference, params.nowIso, existingGrant.subscription_id],
      );
      await exec.execute(
        `UPDATE payment_records
         SET tebex_recurring_reference = COALESCE(tebex_recurring_reference, $1), updated_at = $2
         WHERE id = $3`,
        [params.recurringReference, params.nowIso, params.paymentRecordId],
      );
    }
    const entRow = await exec.queryOne<{maple_plus_expires_at: string | null}>(
      `SELECT maple_plus_expires_at FROM minecraft_entitlements WHERE minecraft_uuid = $1`,
      [normUuid],
    );
    return {applied: false, periodEndIso: entRow?.maple_plus_expires_at ?? params.nowIso};
  }

  const entRow = await exec.queryOne<{
    maple_plus: number | boolean;
    maple_plus_expires_at: string | null;
  }>(
    `SELECT maple_plus, maple_plus_expires_at FROM minecraft_entitlements WHERE minecraft_uuid = $1`,
    [normUuid],
  );

  const nowMs = Date.now();
  const currentExpiryMs =
    entRow?.maple_plus && entRow.maple_plus_expires_at
      ? Date.parse(entRow.maple_plus_expires_at)
      : 0;
  const baseMs = Number.isFinite(currentExpiryMs) && currentExpiryMs > nowMs ? currentExpiryMs : nowMs;
  const nextExpiryIso = new Date(baseMs + params.durationDays * 86_400_000).toISOString();

  let subId: string | null = null;
  if (params.recurringReference) {
    const existingSub = await exec.queryOne<{id: string}>(
      `SELECT id FROM minecraft_maple_plus_subscriptions WHERE tebex_recurring_reference = $1`,
      [params.recurringReference],
    );
    if (existingSub) {
      subId = existingSub.id;
      await exec.execute(
        `UPDATE minecraft_maple_plus_subscriptions
         SET status = 'active', latest_transaction_id = $1, current_period_end = $2,
             cancelled_at = NULL, ended_at = NULL, updated_at = $3
         WHERE id = $4`,
        [params.transactionId, nextExpiryIso, params.nowIso, subId],
      );
    }
  }

  if (!subId && params.grantType === 'initial') {
    const existingInitialSub = await exec.queryOne<{id: string}>(
      `SELECT id FROM minecraft_maple_plus_subscriptions WHERE initial_transaction_id = $1`,
      [params.transactionId],
    );
    if (existingInitialSub) {
      subId = existingInitialSub.id;
    }
  }

  if (!subId) {
    subId = `mpsub_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`;
    await exec.execute(
      `INSERT INTO minecraft_maple_plus_subscriptions (
         id, minecraft_uuid, initiated_by_user_id, plan_id, tebex_recurring_reference,
         initial_transaction_id, latest_transaction_id, payment_record_id, status,
         started_at, current_period_end, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'active', $9, $10, $11, $12)`,
      [
        subId,
        normUuid,
        params.initiatedByUserId,
        params.planId,
        params.recurringReference,
        params.transactionId,
        params.transactionId,
        params.paymentRecordId,
        params.nowIso,
        nextExpiryIso,
        params.nowIso,
        params.nowIso,
      ],
    );
  }

  await exec.execute(
    `INSERT INTO minecraft_maple_plus_tx_grants (
       transaction_id, subscription_id, minecraft_uuid, plan_id, duration_days, grant_type, revoked, created_at
     ) VALUES ($1, $2, $3, $4, $5, $6, 0, $7)`,
    [
      params.transactionId,
      subId,
      normUuid,
      params.planId,
      params.durationDays,
      params.grantType,
      params.nowIso,
    ],
  );

  await grantEntitlement(exec, {
    id: `ent_tebex_${params.transactionId}_maple_plus`,
    minecraftUuid: normUuid,
    entitlementType: 'maple_plus',
    itemKey: `maple-plus-${params.planId}`,
    source: 'tebex',
    tebexTransactionId: params.transactionId,
    paymentRecordId: params.paymentRecordId,
    grantedByUserId: params.initiatedByUserId,
    expiresAtIso: nextExpiryIso,
    metadata: {
      grantType: params.grantType,
      subscriptionId: subId,
      recurringReference: params.recurringReference,
    },
    nowIso: params.nowIso,
  });

  return {applied: true, periodEndIso: nextExpiryIso};
}

/** A delivery still marked "processing" after this long belongs to a request that died. */
const STALE_WEBHOOK_CLAIM_MS = 5 * 60_000;

// Anyone can call the webhook address with a wrong signature, so only a few refusals per
// minute are written to the audit log. Every refusal is still answered with 403.
const MAX_REJECTED_SIGNATURE_LOGS_PER_MINUTE = 5;
let rejectedSignatureWindow = {startedAtMs: 0, count: 0};

function shouldLogRejectedSignature(nowMs = Date.now()): boolean {
  if (nowMs - rejectedSignatureWindow.startedAtMs >= 60_000) {
    rejectedSignatureWindow = {startedAtMs: nowMs, count: 0};
  }
  rejectedSignatureWindow.count += 1;
  return rejectedSignatureWindow.count <= MAX_REJECTED_SIGNATURE_LOGS_PER_MINUTE;
}

export async function processTebexWebhook(
  db: MapleDatabase,
  config: ServerConfig,
  params: {
    rawBody: Buffer | string;
    signatureHeader: string | undefined;
    sourceIp?: string | null;
  },
): Promise<{
  status: number;
  body: Record<string, unknown>;
  affectedUserId?: string | null;
  affectedMinecraftUuid?: string | null;
}> {
  if (config.tebex.verifyWebhookIp) {
    const ip = (params.sourceIp ?? '').trim();
    if (!TEBEX_OFFICIAL_WEBHOOK_IPS.has(ip)) {
      return {status: 404, body: {error: 'Not found.'}};
    }
  }

  if (
    !verifyTebexWebhookSignature({
      rawBody: params.rawBody,
      signatureHeader: params.signatureHeader,
      webhookSecret: config.tebex.webhookSecret,
    })
  ) {
    const rawStr = Buffer.isBuffer(params.rawBody)
      ? params.rawBody.toString('utf8')
      : params.rawBody;
    if (shouldLogRejectedSignature()) {
      await appendFinancialAuditLog(db, {
        eventType: 'webhook_rejected_invalid_signature',
        source: 'tebex_webhook',
        actorType: 'tebex_webhook',
        details: {
          bodyPreviewLength: rawStr.length,
          hasSignatureHeader: Boolean(params.signatureHeader),
        },
      }).catch(() => null);
    }
    return {status: 403, body: {error: 'Invalid Tebex webhook signature.'}};
  }

  const rawText = Buffer.isBuffer(params.rawBody)
    ? params.rawBody.toString('utf8')
    : params.rawBody;

  let envelope: TebexWebhookEnvelope;
  try {
    envelope = JSON.parse(rawText) as TebexWebhookEnvelope;
  } catch {
    return {status: 400, body: {error: 'Malformed webhook JSON payload.'}};
  }

  const webhookId = asString(envelope.id);
  const eventType = asString(envelope.type);
  const subject = asRecord(envelope.subject);

  if (!webhookId || !eventType) {
    return {status: 400, body: {error: 'Webhook payload missing id or type.'}};
  }

  if (eventType === 'validation.webhook') {
    return {status: 200, body: {id: webhookId}};
  }

  const nowIso = new Date().toISOString();

  // Claim idempotency slot before executing delivery
  const claim = await db.transaction(async (tx) => {
    const existing = await tx.queryOne<{
      webhook_id: string;
      processing_status: string;
      user_id: string | null;
      received_at: string;
    }>(
      `SELECT webhook_id, processing_status, user_id, received_at FROM tebex_webhook_events WHERE webhook_id = $1`,
      [webhookId],
    );

    if (existing) {
      if (
        existing.processing_status === 'processed' ||
        existing.processing_status === 'ignored_duplicate' ||
        existing.processing_status === 'unmatched_account'
      ) {
        return {state: 'already_done' as const, existingStatus: existing.processing_status};
      }
      if (existing.processing_status === 'processing') {
        const claimAgeMs = Date.now() - Date.parse(existing.received_at);
        if (!(claimAgeMs > STALE_WEBHOOK_CLAIM_MS)) {
          return {state: 'in_flight' as const};
        }
      }
      // received_at doubles as the time of the claim, so only one retry can take it over.
      const claimed = await tx.execute(
        `UPDATE tebex_webhook_events
         SET processing_status = 'processing', error_message = NULL, received_at = $1
         WHERE webhook_id = $2 AND processing_status = $3 AND received_at = $4`,
        [nowIso, webhookId, existing.processing_status, existing.received_at],
      );
      return claimed.rowCount === 1
        ? {state: 'claimed' as const}
        : {state: 'in_flight' as const};
    }

    await tx.execute(
      `INSERT INTO tebex_webhook_events (
         webhook_id, event_type, signature_valid, processing_status, raw_payload_json, received_at
       ) VALUES ($1, $2, 1, 'processing', $3, $4)`,
      [webhookId, eventType, rawText.slice(0, 64000), nowIso],
    );
    return {state: 'claimed' as const};
  });

  if (claim.state === 'already_done') {
    return {
      status: 200,
      body: {ok: true, duplicate: true, status: claim.existingStatus},
    };
  }
  if (claim.state === 'in_flight') {
    return {
      status: 409,
      body: {error: 'Webhook event is currently being processed.'},
    };
  }

  const lockClause = db.dialect === 'postgres' ? ' FOR UPDATE' : '';

  try {
    const details = extractPaymentDetails(subject, webhookId);
    let affectedUserId: string | null = null;
    let affectedMinecraftUuid: string | null = null;
    let finalStatus: 'processed' | 'ignored_duplicate' | 'unmatched_account' = 'processed';
    let paymentRecordId: string | null = null;
    let errorMessage: string | null = null;

    await db.transaction(async (tx) => {
      if (eventType === 'payment.completed' || eventType === 'recurring-payment.started') {
        const assoc = await resolveVerifiedCheckoutSession(tx, config, details);
        if (!assoc.ok) {
          finalStatus = 'unmatched_account';
          errorMessage = assoc.reason;
          await appendFinancialAuditLog(tx, {
            eventType: 'webhook_unmatched_account',
            source: 'tebex_webhook',
            actorType: 'tebex_webhook',
            tebexTransactionId: details.transactionId,
            tebexWebhookId: webhookId,
            details: {eventType, reason: assoc.reason},
            createdAt: nowIso,
          });
          return;
        }

        const {
          userId,
          initiatedByUserId,
          minecraftUuid,
          product,
          checkoutSessionId,
          tebexPackageId,
          basketIdent,
        } = assoc.match;
        affectedMinecraftUuid = minecraftUuid;
        const txId = details.transactionId ?? webhookId;

        await ensureMinecraftEntitlementRow(tx, {minecraftUuid});

        // Initiating Maple user may have unlinked or deleted their web account after checkout started;
        // entitlements MUST still be credited to the canonical Minecraft UUID!
        const initiatorRow = await tx.queryOne<{
          id: string;
          handle: string;
          primary_email: string | null;
        }>(`SELECT id, handle, primary_email FROM maple_users WHERE id = $1`, [initiatedByUserId]);

        const linkedUserRow = await tx.queryOne<{user_id: string}>(
          `SELECT user_id FROM linked_minecraft_identities WHERE minecraft_uuid = $1 AND ownership_verified = 1`,
          [minecraftUuid],
        );
        affectedUserId = linkedUserRow?.user_id ?? initiatorRow?.id ?? null;

        const mcEntRow = await tx.queryOne<{
          minecraft_uuid: string;
          current_username: string | null;
          shards_balance: number;
        }>(
          `SELECT minecraft_uuid, current_username, shards_balance
           FROM minecraft_entitlements
           WHERE minecraft_uuid = $1${lockClause}`,
          [minecraftUuid],
        );

        const existingPayment = await tx.queryOne<{
          id: string;
          status: string;
          shards_credited: number | boolean;
          delivery_status: string;
        }>(
          `SELECT id, status, shards_credited, delivery_status
           FROM payment_records
           WHERE provider = 'tebex' AND provider_tx_id = $1 AND bundle_id = $2`,
          [txId, product.id],
        );

        if (existingPayment) {
          paymentRecordId = existingPayment.id;

          if (
            product.productType === 'maple_plus' &&
            product.maplePlusPlanId &&
            product.durationDays
          ) {
            const grantRes = await applyMaplePlusGrantOnce(tx, {
              minecraftUuid,
              initiatedByUserId: initiatorRow?.id ?? null,
              planId: product.maplePlusPlanId,
              durationDays: product.durationDays,
              transactionId: txId,
              recurringReference: details.recurringReference,
              paymentRecordId: existingPayment.id,
              grantType: 'initial',
              nowIso,
            });
            if (!grantRes.applied) {
              finalStatus = 'ignored_duplicate';
            }
          } else {
            finalStatus = 'ignored_duplicate';
          }

          await tx.execute(
            `UPDATE tebex_checkout_sessions
             SET status = 'completed', tebex_transaction_id = COALESCE(tebex_transaction_id, $1),
                 tebex_recurring_reference = COALESCE(tebex_recurring_reference, $2),
                 completed_at = COALESCE(completed_at, $3), updated_at = $4
             WHERE id = $5`,
            [txId, details.recurringReference, nowIso, nowIso, checkoutSessionId],
          );
          return;
        }

        const newPaymentId = `pay_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
        paymentRecordId = newPaymentId;
        const effectiveAmountCents = details.amountCents > 0 ? details.amountCents : product.priceCents;
        const recordHandle =
          mcEntRow?.current_username ?? initiatorRow?.handle ?? minecraftUuid.slice(0, 12);
        const recordEmail = details.payerEmail ?? initiatorRow?.primary_email ?? null;

        await tx.execute(
          `INSERT INTO payment_records (
             id, user_id, minecraft_uuid, initiated_by_user_id, player_handle, player_email,
             bundle_id, bundle_name, shards_amount, amount_cents, currency, provider, provider_tx_id,
             payer_email, payment_method, status, shards_credited, notes,
             reviewed_by_user_id, verification_source, delivery_status,
             tebex_basket_ident, tebex_package_id, tebex_recurring_reference,
             delivered_at, created_at, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'tebex', $12, $13, $14, 'completed', $15, $16, NULL, 'tebex_webhook', 'delivered', $17, $18, $19, $20, $21, $22)`,
          [
            newPaymentId,
            initiatorRow?.id ?? null,
            minecraftUuid,
            initiatorRow?.id ?? null,
            recordHandle,
            initiatorRow?.primary_email ?? null,
            product.id,
            product.name,
            product.shardsAmount,
            effectiveAmountCents,
            details.currency,
            txId,
            recordEmail,
            details.paymentMethod,
            product.productType === 'shards_bundle' ? 1 : 0,
            `Verified via Tebex webhook (${eventType})`,
            basketIdent,
            tebexPackageId,
            details.recurringReference,
            nowIso,
            nowIso,
            nowIso,
          ],
        );

        await tx.execute(
          `UPDATE tebex_checkout_sessions
           SET status = 'completed', tebex_transaction_id = $1, tebex_recurring_reference = $2,
               completed_at = $3, updated_at = $4
           WHERE id = $5`,
          [txId, details.recurringReference, nowIso, nowIso, checkoutSessionId],
        );

        if (product.productType === 'shards_bundle') {
          const nextBalance = Number(mcEntRow?.shards_balance ?? 0) + product.shardsAmount;
          await tx.execute(
            `UPDATE minecraft_entitlements SET shards_balance = $1, updated_at = $2 WHERE minecraft_uuid = $3`,
            [nextBalance, nowIso, minecraftUuid],
          );

          await tx.execute(
            `INSERT INTO minecraft_shards_ledger (
               id, minecraft_uuid, initiated_by_user_id, payment_record_id, entry_type,
               delta_shards, balance_after, reference_id, description, created_at
             ) VALUES ($1, $2, $3, $4, 'tebex_purchase', $5, $6, $7, $8, $9)`,
            [
              `mcled_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
              minecraftUuid,
              initiatorRow?.id ?? null,
              newPaymentId,
              product.shardsAmount,
              nextBalance,
              txId,
              `Tebex purchase: ${product.name}`,
              nowIso,
            ],
          );

          await appendFinancialAuditLog(tx, {
            eventType: 'shards_credited',
            source: 'tebex_webhook',
            actorType: 'tebex_webhook',
            userId: initiatorRow?.id ?? userId,
            minecraftUuid,
            paymentRecordId: newPaymentId,
            tebexTransactionId: txId,
            tebexWebhookId: webhookId,
            productId: product.id,
            tebexPackageId,
            amountCents: effectiveAmountCents,
            currency: details.currency,
            details: {shardsCredited: product.shardsAmount, balanceAfter: nextBalance, minecraftUuid},
            createdAt: nowIso,
          });
        } else if (
          product.productType === 'maple_plus' &&
          product.maplePlusPlanId &&
          product.durationDays
        ) {
          const grantRes = await applyMaplePlusGrantOnce(tx, {
            minecraftUuid,
            initiatedByUserId: initiatorRow?.id ?? null,
            planId: product.maplePlusPlanId,
            durationDays: product.durationDays,
            transactionId: txId,
            recurringReference: details.recurringReference,
            paymentRecordId: newPaymentId,
            grantType: 'initial',
            nowIso,
          });

          await appendFinancialAuditLog(tx, {
            eventType: 'maple_plus_activated',
            source: 'tebex_webhook',
            actorType: 'tebex_webhook',
            userId: initiatorRow?.id ?? userId,
            minecraftUuid,
            paymentRecordId: newPaymentId,
            tebexTransactionId: txId,
            tebexWebhookId: webhookId,
            productId: product.id,
            tebexPackageId,
            amountCents: effectiveAmountCents,
            currency: details.currency,
            details: {
              planId: product.maplePlusPlanId,
              recurringReference: details.recurringReference,
              periodEndIso: grantRes.periodEndIso,
              minecraftUuid,
            },
            createdAt: nowIso,
          });
        } else if (product.productType === 'cosmetic' && product.cosmeticId) {
          await grantEntitlement(tx, {
            id: `ent_tebex_${txId}_${product.cosmeticId}`,
            minecraftUuid,
            entitlementType: 'cosmetic',
            itemKey: product.cosmeticId,
            source: 'tebex',
            tebexTransactionId: txId,
            tebexPackageId,
            paymentRecordId: newPaymentId,
            grantedByUserId: initiatorRow?.id ?? null,
            nowIso,
          });

          await appendFinancialAuditLog(tx, {
            eventType: 'cosmetic_granted',
            source: 'tebex_webhook',
            actorType: 'tebex_webhook',
            userId: initiatorRow?.id ?? userId,
            minecraftUuid,
            paymentRecordId: newPaymentId,
            tebexTransactionId: txId,
            tebexWebhookId: webhookId,
            productId: product.id,
            tebexPackageId,
            amountCents: effectiveAmountCents,
            currency: details.currency,
            details: {cosmeticId: product.cosmeticId, minecraftUuid},
            createdAt: nowIso,
          });
        } else if (product.productType === 'cosmetic_bundle' && product.bundleId) {
          await grantEntitlement(tx, {
            id: `ent_tebex_${txId}_${product.bundleId}`,
            minecraftUuid,
            entitlementType: 'cosmetic_bundle',
            itemKey: product.bundleId,
            source: 'tebex',
            tebexTransactionId: txId,
            tebexPackageId,
            paymentRecordId: newPaymentId,
            grantedByUserId: initiatorRow?.id ?? null,
            nowIso,
          });

          await appendFinancialAuditLog(tx, {
            eventType: 'cosmetic_bundle_granted',
            source: 'tebex_webhook',
            actorType: 'tebex_webhook',
            userId: initiatorRow?.id ?? userId,
            minecraftUuid,
            paymentRecordId: newPaymentId,
            tebexTransactionId: txId,
            tebexWebhookId: webhookId,
            productId: product.id,
            tebexPackageId,
            amountCents: effectiveAmountCents,
            currency: details.currency,
            details: {bundleId: product.bundleId, minecraftUuid},
            createdAt: nowIso,
          });
        } else if (product.productType === 'badge' && product.badgeId) {
          await grantEntitlement(tx, {
            id: `ent_tebex_${txId}_${product.badgeId}`,
            minecraftUuid,
            entitlementType: 'badge',
            itemKey: product.badgeId,
            source: 'tebex',
            tebexTransactionId: txId,
            tebexPackageId,
            paymentRecordId: newPaymentId,
            grantedByUserId: initiatorRow?.id ?? null,
            nowIso,
          });

          await appendFinancialAuditLog(tx, {
            eventType: 'badge_granted',
            source: 'tebex_webhook',
            actorType: 'tebex_webhook',
            userId: initiatorRow?.id ?? userId,
            minecraftUuid,
            paymentRecordId: newPaymentId,
            tebexTransactionId: txId,
            tebexWebhookId: webhookId,
            productId: product.id,
            tebexPackageId,
            amountCents: effectiveAmountCents,
            currency: details.currency,
            details: {badgeId: product.badgeId, minecraftUuid},
            createdAt: nowIso,
          });
        }
      } else if (eventType === 'recurring-payment.renewed') {
        const recurringRef = details.recurringReference;
        if (!recurringRef) {
          finalStatus = 'unmatched_account';
          errorMessage = 'Missing recurring payment reference on renewal webhook.';
          return;
        }

        const sub = await tx.queryOne<{
          id: string;
          minecraft_uuid: string;
          initiated_by_user_id: string | null;
          plan_id: MaplePlusPlanId;
          payment_record_id: string | null;
        }>(
          `SELECT id, minecraft_uuid, initiated_by_user_id, plan_id, payment_record_id
           FROM minecraft_maple_plus_subscriptions
           WHERE tebex_recurring_reference = $1`,
          [recurringRef],
        );

        if (!sub) {
          finalStatus = 'unmatched_account';
          errorMessage = `No subscription found for recurring reference ${recurringRef}.`;
          return;
        }

        const mcUuid = normalizeMinecraftUuid(sub.minecraft_uuid);
        affectedMinecraftUuid = mcUuid;

        const linkedUserRow = await tx.queryOne<{user_id: string}>(
          `SELECT user_id FROM linked_minecraft_identities WHERE minecraft_uuid = $1 AND ownership_verified = 1`,
          [mcUuid],
        );
        affectedUserId = linkedUserRow?.user_id ?? sub.initiated_by_user_id;

        const plan = MAPLE_PLUS_PLAN_CONFIG[sub.plan_id];
        const renewalTxId = details.transactionId ?? `ren_${webhookId}`;

        const mcEntRow = await tx.queryOne<{current_username: string | null}>(
          `SELECT current_username FROM minecraft_entitlements WHERE minecraft_uuid = $1`,
          [mcUuid],
        );
        const userRow = sub.initiated_by_user_id
          ? await tx.queryOne<{id: string; handle: string; primary_email: string | null}>(
              `SELECT id, handle, primary_email FROM maple_users WHERE id = $1`,
              [sub.initiated_by_user_id],
            )
          : null;

        const existingGrant = await tx.queryOne<{transaction_id: string}>(
          `SELECT transaction_id FROM minecraft_maple_plus_tx_grants WHERE transaction_id = $1`,
          [renewalTxId],
        );
        if (existingGrant) {
          finalStatus = 'ignored_duplicate';
          return;
        }

        const renewPayId = `pay_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
        paymentRecordId = renewPayId;
        const amountCents = details.amountCents > 0 ? details.amountCents : plan.totalPriceCents;

        await tx.execute(
          `INSERT INTO payment_records (
             id, user_id, minecraft_uuid, initiated_by_user_id, player_handle, player_email,
             bundle_id, bundle_name, shards_amount, amount_cents, currency, provider, provider_tx_id,
             payer_email, payment_method, status, shards_credited, notes,
             reviewed_by_user_id, verification_source, delivery_status,
             tebex_recurring_reference, delivered_at, created_at, updated_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0, $9, $10, 'tebex', $11, $12, $13, 'completed', 0, $14, NULL, 'tebex_webhook', 'delivered', $15, $16, $17, $18)`,
          [
            renewPayId,
            userRow?.id ?? null,
            mcUuid,
            userRow?.id ?? null,
            mcEntRow?.current_username ?? userRow?.handle ?? mcUuid.slice(0, 12),
            userRow?.primary_email ?? null,
            `maple-plus-${plan.id}`,
            plan.bundleName,
            amountCents,
            details.currency,
            renewalTxId,
            details.payerEmail ?? userRow?.primary_email ?? null,
            details.paymentMethod,
            `Maple+ renewal (${recurringRef})`,
            recurringRef,
            nowIso,
            nowIso,
            nowIso,
          ],
        );

        const grantRes = await applyMaplePlusGrantOnce(tx, {
          minecraftUuid: mcUuid,
          initiatedByUserId: userRow?.id ?? null,
          planId: plan.id,
          durationDays: plan.durationDays,
          transactionId: renewalTxId,
          recurringReference: recurringRef,
          paymentRecordId: renewPayId,
          grantType: 'renewal',
          nowIso,
        });

        await appendFinancialAuditLog(tx, {
          eventType: 'maple_plus_renewed',
          source: 'tebex_webhook',
          actorType: 'tebex_webhook',
          userId: userRow?.id ?? null,
          minecraftUuid: mcUuid,
          paymentRecordId: renewPayId,
          tebexTransactionId: renewalTxId,
          tebexWebhookId: webhookId,
          productId: `maple-plus-${plan.id}`,
          amountCents,
          currency: details.currency,
          details: {recurringReference: recurringRef, periodEndIso: grantRes.periodEndIso, minecraftUuid: mcUuid},
          createdAt: nowIso,
        });
      } else if (eventType === 'recurring-payment.cancellation.requested') {
        const recurringRef = details.recurringReference;
        if (!recurringRef) {
          finalStatus = 'unmatched_account';
          errorMessage = 'Missing recurring payment reference.';
          return;
        }
        const sub = await tx.queryOne<{
          id: string;
          minecraft_uuid: string;
          initiated_by_user_id: string | null;
          payment_record_id: string | null;
        }>(
          `SELECT id, minecraft_uuid, initiated_by_user_id, payment_record_id
           FROM minecraft_maple_plus_subscriptions
           WHERE tebex_recurring_reference = $1`,
          [recurringRef],
        );
        if (!sub) {
          finalStatus = 'unmatched_account';
          errorMessage = `No subscription found for recurring reference ${recurringRef}.`;
          return;
        }
        affectedMinecraftUuid = sub.minecraft_uuid;
        affectedUserId = sub.initiated_by_user_id;
        paymentRecordId = sub.payment_record_id;
        await tx.execute(
          `UPDATE minecraft_maple_plus_subscriptions
           SET status = 'cancel_pending', cancelled_at = COALESCE(cancelled_at, $1), updated_at = $2
           WHERE id = $3 AND status = 'active'`,
          [nowIso, nowIso, sub.id],
        );
        await appendFinancialAuditLog(tx, {
          eventType: 'maple_plus_cancel_requested',
          source: 'tebex_webhook',
          actorType: 'tebex_webhook',
          userId: sub.initiated_by_user_id,
          minecraftUuid: sub.minecraft_uuid,
          paymentRecordId: sub.payment_record_id,
          tebexWebhookId: webhookId,
          details: {recurringReference: recurringRef},
          createdAt: nowIso,
        });
      } else if (eventType === 'recurring-payment.cancellation.aborted') {
        const recurringRef = details.recurringReference;
        if (!recurringRef) {
          finalStatus = 'unmatched_account';
          errorMessage = 'Missing recurring payment reference.';
          return;
        }
        const sub = await tx.queryOne<{
          id: string;
          minecraft_uuid: string;
          initiated_by_user_id: string | null;
          payment_record_id: string | null;
        }>(
          `SELECT id, minecraft_uuid, initiated_by_user_id, payment_record_id
           FROM minecraft_maple_plus_subscriptions
           WHERE tebex_recurring_reference = $1`,
          [recurringRef],
        );
        if (!sub) {
          finalStatus = 'unmatched_account';
          errorMessage = `No subscription found for recurring reference ${recurringRef}.`;
          return;
        }
        affectedMinecraftUuid = sub.minecraft_uuid;
        affectedUserId = sub.initiated_by_user_id;
        paymentRecordId = sub.payment_record_id;
        await tx.execute(
          `UPDATE minecraft_maple_plus_subscriptions
           SET status = 'active', cancelled_at = NULL, updated_at = $1
           WHERE id = $2 AND status = 'cancel_pending'`,
          [nowIso, sub.id],
        );
        await appendFinancialAuditLog(tx, {
          eventType: 'maple_plus_cancel_aborted',
          source: 'tebex_webhook',
          actorType: 'tebex_webhook',
          userId: sub.initiated_by_user_id,
          minecraftUuid: sub.minecraft_uuid,
          paymentRecordId: sub.payment_record_id,
          tebexWebhookId: webhookId,
          details: {recurringReference: recurringRef},
          createdAt: nowIso,
        });
      } else if (eventType === 'recurring-payment.ended') {
        const recurringRef = details.recurringReference;
        if (!recurringRef) {
          finalStatus = 'unmatched_account';
          errorMessage = 'Missing recurring payment reference.';
          return;
        }
        const sub = await tx.queryOne<{
          id: string;
          minecraft_uuid: string;
          initiated_by_user_id: string | null;
          payment_record_id: string | null;
        }>(
          `SELECT id, minecraft_uuid, initiated_by_user_id, payment_record_id
           FROM minecraft_maple_plus_subscriptions
           WHERE tebex_recurring_reference = $1`,
          [recurringRef],
        );
        if (!sub) {
          finalStatus = 'unmatched_account';
          errorMessage = `No subscription found for recurring reference ${recurringRef}.`;
          return;
        }
        affectedMinecraftUuid = sub.minecraft_uuid;
        affectedUserId = sub.initiated_by_user_id;
        paymentRecordId = sub.payment_record_id;
        await tx.execute(
          `UPDATE minecraft_maple_plus_subscriptions
           SET status = 'ended', ended_at = COALESCE(ended_at, $1), updated_at = $2
           WHERE id = $3`,
          [nowIso, nowIso, sub.id],
        );
        await tx.execute(
          `UPDATE minecraft_entitlement_grants
           SET status = 'expired', updated_at = $1
           WHERE minecraft_uuid = $2
             AND entitlement_type = 'maple_plus'
             AND source = 'tebex'
             AND status = 'active'
             AND (
               id = $3
               OR tebex_transaction_id IN (
                 SELECT transaction_id FROM minecraft_maple_plus_tx_grants WHERE subscription_id = $4
               )
             )`,
          [nowIso, sub.minecraft_uuid, `ent_mpsub_${sub.id}`, sub.id],
        );
        await syncMinecraftMaplePlusAggregate(tx, sub.minecraft_uuid, nowIso);
        await appendFinancialAuditLog(tx, {
          eventType: 'maple_plus_ended',
          source: 'tebex_webhook',
          actorType: 'tebex_webhook',
          userId: sub.initiated_by_user_id,
          minecraftUuid: sub.minecraft_uuid,
          paymentRecordId: sub.payment_record_id,
          tebexWebhookId: webhookId,
          details: {recurringReference: recurringRef},
          createdAt: nowIso,
        });
      } else if (
        eventType === 'payment.refunded' ||
        eventType === 'payment.dispute.opened' ||
        eventType === 'payment.dispute.won' ||
        eventType === 'payment.dispute.lost' ||
        eventType === 'payment.dispute.closed'
      ) {
        const txId = details.transactionId;
        if (!txId) {
          finalStatus = 'unmatched_account';
          errorMessage = 'Missing transaction_id on refund/dispute webhook.';
          return;
        }

        const payments = await tx.queryAll<{
          id: string;
          user_id: string | null;
          minecraft_uuid: string | null;
          initiated_by_user_id: string | null;
          bundle_id: string;
          shards_amount: number;
          amount_cents: number;
          currency: string;
          status: string;
          shards_credited: number | boolean;
          delivery_status: string;
          tebex_recurring_reference: string | null;
        }>(
          `SELECT id, user_id, minecraft_uuid, initiated_by_user_id, bundle_id, shards_amount, amount_cents, currency,
                  status, shards_credited, delivery_status, tebex_recurring_reference
           FROM payment_records
           WHERE provider = 'tebex' AND provider_tx_id = $1
           ORDER BY id${lockClause}`,
          [txId],
        );

        if (payments.length === 0) {
          finalStatus = 'unmatched_account';
          errorMessage = `No Tebex payment record found for transaction ${txId}.`;
          return;
        }

        for (const pay of payments) {
          paymentRecordId = pay.id;
          let targetMcUuid = pay.minecraft_uuid ? normalizeMinecraftUuid(pay.minecraft_uuid) : null;
          if (!targetMcUuid && (pay.user_id || pay.initiated_by_user_id)) {
            const linked = await tx.queryOne<{minecraft_uuid: string}>(
              `SELECT minecraft_uuid FROM linked_minecraft_identities WHERE user_id = $1 AND ownership_verified = 1`,
              [pay.user_id ?? pay.initiated_by_user_id],
            );
            if (linked?.minecraft_uuid) {
              targetMcUuid = normalizeMinecraftUuid(linked.minecraft_uuid);
            }
          }
          affectedMinecraftUuid = targetMcUuid;
          affectedUserId = pay.user_id ?? pay.initiated_by_user_id;

          if (eventType === 'payment.dispute.closed') {
            await appendFinancialAuditLog(tx, {
              eventType: 'dispute_closed',
              source: 'tebex_webhook',
              actorType: 'tebex_webhook',
              userId: affectedUserId,
              minecraftUuid: targetMcUuid,
              paymentRecordId: pay.id,
              tebexTransactionId: txId,
              tebexWebhookId: webhookId,
              productId: pay.bundle_id,
              amountCents: pay.amount_cents,
              currency: pay.currency,
              details: {currentStatus: pay.status},
              createdAt: nowIso,
            });
            continue;
          }

          if (eventType === 'payment.dispute.won') {
            if (pay.status !== 'disputed') {
              continue;
            }
            await tx.execute(
              `UPDATE payment_records
               SET status = 'completed', delivery_status = 'delivered', updated_at = $1
               WHERE id = $2`,
              [nowIso, pay.id],
            );
            await tx.execute(
              `UPDATE tebex_checkout_sessions SET status = 'completed', updated_at = $1 WHERE tebex_transaction_id = $2`,
              [nowIso, txId],
            );

            if (targetMcUuid && pay.shards_amount > 0 && !pay.shards_credited) {
              await ensureMinecraftEntitlementRow(tx, {minecraftUuid: targetMcUuid});
              const mcRow = await tx.queryOne<{shards_balance: number}>(
                `SELECT shards_balance FROM minecraft_entitlements WHERE minecraft_uuid = $1${lockClause}`,
                [targetMcUuid],
              );
              if (mcRow) {
                // The balance may have been lower than the purchase when the Shards were taken
                // back, so return what was really taken and not the whole purchase.
                const reversal = await tx.queryOne<{delta_shards: number}>(
                  `SELECT delta_shards FROM minecraft_shards_ledger
                   WHERE payment_record_id = $1
                     AND entry_type IN ('dispute_hold', 'dispute_lost_reversal', 'refund_reversal')
                   ORDER BY created_at DESC
                   LIMIT 1`,
                  [pay.id],
                );
                const restoredShards = reversal
                  ? Math.min(pay.shards_amount, Math.max(0, -Number(reversal.delta_shards)))
                  : pay.shards_amount;
                const restoredBalance = Number(mcRow.shards_balance ?? 0) + restoredShards;
                await tx.execute(
                  `UPDATE minecraft_entitlements SET shards_balance = $1, updated_at = $2 WHERE minecraft_uuid = $3`,
                  [restoredBalance, nowIso, targetMcUuid],
                );
                await tx.execute(
                  `UPDATE payment_records SET shards_credited = 1, updated_at = $1 WHERE id = $2`,
                  [nowIso, pay.id],
                );
                await tx.execute(
                  `INSERT INTO minecraft_shards_ledger (
                     id, minecraft_uuid, initiated_by_user_id, payment_record_id, entry_type,
                     delta_shards, balance_after, reference_id, description, created_at
                   ) VALUES ($1, $2, $3, $4, 'dispute_won_restore', $5, $6, $7, $8, $9)`,
                  [
                    `mcled_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
                    targetMcUuid,
                    affectedUserId,
                    pay.id,
                    restoredShards,
                    restoredBalance,
                    txId,
                    `Tebex dispute won: restored ${pay.bundle_id}`,
                    nowIso,
                  ],
                );
              }
            }

            if (targetMcUuid) {
              if (pay.bundle_id.startsWith('maple-plus-')) {
                await tx.execute(
                  `UPDATE minecraft_maple_plus_subscriptions
                   SET status = 'active', ended_at = NULL, updated_at = $1
                   WHERE (payment_record_id = $2 OR initial_transaction_id = $3) AND status = 'disputed'`,
                  [nowIso, pay.id, txId],
                );
                await tx.execute(
                  `UPDATE minecraft_maple_plus_tx_grants SET revoked = 0, revoked_at = NULL WHERE transaction_id = $1`,
                  [txId],
                );
              }
              await tx.execute(
                `UPDATE minecraft_owned_cosmetics
                 SET status = 'active', revoked_at = NULL
                 WHERE source_payment_id = $1 AND status = 'revoked'`,
                [pay.id],
              );
              await restoreTebexEntitlementsForTransaction(tx, {
                minecraftUuid: targetMcUuid,
                tebexTransactionId: txId,
                paymentRecordId: pay.id,
                nowIso,
              });
            }

            await appendFinancialAuditLog(tx, {
              eventType: 'dispute_won',
              source: 'tebex_webhook',
              actorType: 'tebex_webhook',
              userId: affectedUserId,
              minecraftUuid: targetMcUuid,
              paymentRecordId: pay.id,
              tebexTransactionId: txId,
              tebexWebhookId: webhookId,
              productId: pay.bundle_id,
              amountCents: pay.amount_cents,
              currency: pay.currency,
              createdAt: nowIso,
            });
            continue;
          }

          // Refund or Dispute Opened / Lost
          const targetStatus = eventType === 'payment.refunded' ? 'refunded' : 'disputed';
          const wasCredited = pay.shards_credited === true || pay.shards_credited === 1;
          if (pay.status === targetStatus && pay.delivery_status === 'revoked' && !wasCredited) {
            finalStatus = 'ignored_duplicate';
            continue;
          }
          const ledgerType =
            eventType === 'payment.refunded'
              ? 'refund_reversal'
              : eventType === 'payment.dispute.opened'
                ? 'dispute_hold'
                : 'dispute_lost_reversal';
          const auditEventType =
            eventType === 'payment.refunded'
              ? 'payment_refunded'
              : eventType === 'payment.dispute.opened'
                ? 'dispute_opened'
                : 'dispute_lost';

          await tx.execute(
            `UPDATE payment_records
             SET status = $1,
                 delivery_status = 'revoked',
                 refunded_at = CASE WHEN $1 = 'refunded' THEN COALESCE(refunded_at, $2) ELSE refunded_at END,
                 disputed_at = CASE WHEN $1 = 'disputed' THEN COALESCE(disputed_at, $2) ELSE disputed_at END,
                 updated_at = $2
             WHERE id = $3`,
            [targetStatus, nowIso, pay.id],
          );

          await tx.execute(
            `UPDATE tebex_checkout_sessions
             SET status = $1, updated_at = $2
             WHERE tebex_transaction_id = $3`,
            [targetStatus, nowIso, txId],
          );

          if (targetMcUuid && pay.shards_amount > 0 && wasCredited) {
            const mcRow = await tx.queryOne<{shards_balance: number}>(
              `SELECT shards_balance FROM minecraft_entitlements WHERE minecraft_uuid = $1${lockClause}`,
              [targetMcUuid],
            );
            if (mcRow) {
              const currentBal = Number(mcRow.shards_balance ?? 0);
              const nextBal = Math.max(0, currentBal - pay.shards_amount);
              const actualDelta = nextBal - currentBal;
              await tx.execute(
                `UPDATE minecraft_entitlements SET shards_balance = $1, updated_at = $2 WHERE minecraft_uuid = $3`,
                [nextBal, nowIso, targetMcUuid],
              );
              await tx.execute(
                `UPDATE payment_records SET shards_credited = 0, updated_at = $1 WHERE id = $2`,
                [nowIso, pay.id],
              );
              await tx.execute(
                `INSERT INTO minecraft_shards_ledger (
                   id, minecraft_uuid, initiated_by_user_id, payment_record_id, entry_type,
                   delta_shards, balance_after, reference_id, description, created_at
                 ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
                [
                  `mcled_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
                  targetMcUuid,
                  affectedUserId,
                  pay.id,
                  ledgerType,
                  actualDelta,
                  nextBal,
                  txId,
                  `Tebex ${eventType}: reversed ${pay.bundle_id}`,
                  nowIso,
                ],
              );
            }
          }

          if (targetMcUuid) {
            if (pay.bundle_id.startsWith('maple-plus-')) {
              await tx.execute(
                `UPDATE minecraft_maple_plus_subscriptions
                 SET status = $1, ended_at = COALESCE(ended_at, $2), updated_at = $2
                 WHERE payment_record_id = $3 OR initial_transaction_id = $4 OR latest_transaction_id = $4`,
                [targetStatus, nowIso, pay.id, txId],
              );
              await tx.execute(
                `UPDATE minecraft_maple_plus_tx_grants SET revoked = 1, revoked_at = COALESCE(revoked_at, $1) WHERE transaction_id = $2`,
                [nowIso, txId],
              );
            }
            await tx.execute(
              `UPDATE minecraft_owned_cosmetics
               SET status = 'revoked', equipped = 0, revoked_at = COALESCE(revoked_at, $1)
               WHERE source_payment_id = $2 AND status = 'active'`,
              [nowIso, pay.id],
            );
            await revokeTebexEntitlementsForTransaction(tx, {
              minecraftUuid: targetMcUuid,
              tebexTransactionId: txId,
              paymentRecordId: pay.id,
              reason: `Tebex ${eventType}`,
              nowIso,
            });
          }

          await appendFinancialAuditLog(tx, {
            eventType: auditEventType,
            source: 'tebex_webhook',
            actorType: 'tebex_webhook',
            userId: affectedUserId,
            minecraftUuid: targetMcUuid,
            paymentRecordId: pay.id,
            tebexTransactionId: txId,
            tebexWebhookId: webhookId,
            productId: pay.bundle_id,
            amountCents: pay.amount_cents,
            currency: pay.currency,
            details: {shardsReversed: wasCredited ? pay.shards_amount : 0, minecraftUuid: targetMcUuid},
            createdAt: nowIso,
          });
        }
      } else {
        // Unsupported/informational webhook event recorded safely
        await appendFinancialAuditLog(tx, {
          eventType: `webhook_unhandled_${eventType}`,
          source: 'tebex_webhook',
          actorType: 'tebex_webhook',
          tebexTransactionId: details.transactionId,
          tebexWebhookId: webhookId,
          details: {eventType},
          createdAt: nowIso,
        });
      }

      await tx.execute(
        `UPDATE tebex_webhook_events
         SET processing_status = $1,
             tebex_transaction_id = $2,
             tebex_recurring_reference = $3,
             tebex_basket_ident = $4,
             user_id = $5,
             minecraft_uuid = $6,
             payment_record_id = $7,
             error_message = $8,
             processed_at = $9
         WHERE webhook_id = $10`,
        [
          finalStatus,
          details.transactionId,
          details.recurringReference,
          details.basketIdent,
          affectedUserId,
          affectedMinecraftUuid,
          paymentRecordId,
          errorMessage,
          nowIso,
          webhookId,
        ],
      );
    });

    return {
      status: 200,
      body: {
        ok: (finalStatus as 'processed' | 'ignored_duplicate' | 'unmatched_account') !== 'unmatched_account',
        status: finalStatus,
        webhookId,
      },
      affectedUserId,
      affectedMinecraftUuid,
    };
  } catch (error) {
    const errMsg = error instanceof Error ? error.message : 'Unexpected webhook processing error';
    console.error('[Maple Tebex] Webhook processing failed:', errMsg);
    await db
      .execute(
        `UPDATE tebex_webhook_events
         SET processing_status = 'failed', error_message = $1, processed_at = $2
         WHERE webhook_id = $3`,
        [errMsg.slice(0, 500), new Date().toISOString(), webhookId],
      )
      .catch(() => null);
    return {
      status: 500,
      body: {error: 'Temporary failure processing Tebex webhook; retry expected.'},
    };
  }
}
