import crypto from 'node:crypto';
import type {MapleDatabase} from '../db/client.ts';
import {
  inspectBbmodelCompatibilityWarnings,
  normalizeCosmeticCategory,
  parseAndValidateBbmodel,
  type BbmodelCompatibilityWarning,
  type CosmeticCategory,
  type NormalizedBbmodel,
  type StoreCosmeticDto,
} from '../../shared/bbmodel.ts';
import {
  ensureMinecraftEntitlementRow,
  type AccountView,
} from './accountRepo.ts';
import {getCosmeticBundleById, grantEntitlement} from './entitlementsRepo.ts';
import {buildCosmeticAssetMetadata, decodeDataUriTexture} from './cosmeticAssets.ts';
import {normalizeMinecraftUuid} from './minecraftOAuth.ts';

interface StoreCosmeticRow extends Record<string, unknown> {
  id: string;
  slug: string;
  name: string;
  category: string;
  description: string;
  price_shards: number;
  price_usd_cents: number | null;
  bbmodel_json: string;
  bbmodel_filename: string;
  cube_count: number;
  texture_count: number;
  compatibility: string;
  compatibility_warnings_json?: string | null;
  tebex_package_id: string | null;
  is_published: number | boolean;
  is_archived?: number | boolean;
  archived_at?: string | null;
  preview_image_data?: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

function toBool(v: unknown): boolean {
  return v === true || v === 1 || v === '1';
}

function slugifyCosmeticName(raw: string): string {
  const base = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || 'maple-cosmetic';
}

function parseWarningsJson(
  rawJson: string | null | undefined,
  parsedModel: NormalizedBbmodel,
): BbmodelCompatibilityWarning[] {
  if (rawJson && rawJson.trim()) {
    try {
      const parsed = JSON.parse(rawJson) as unknown;
      if (Array.isArray(parsed)) {
        return parsed as BbmodelCompatibilityWarning[];
      }
    } catch {
      // fall through
    }
  }
  return inspectBbmodelCompatibilityWarnings(undefined, parsedModel);
}

function mapCosmeticRow(row: StoreCosmeticRow, assetBaseUrl = ''): StoreCosmeticDto | null {
  try {
    const parsed = parseAndValidateBbmodel(row.bbmodel_json);
    if (!parsed.ok) return null;
    const assetMeta = buildCosmeticAssetMetadata(
      {id: row.id, bbmodel: parsed.model, previewImageData: row.preview_image_data},
      assetBaseUrl,
    );
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      category: normalizeCosmeticCategory(row.category),
      description: row.description,
      priceShards: Math.max(0, Math.round(Number(row.price_shards ?? 0))),
      priceUsdCents:
        row.price_usd_cents === null || row.price_usd_cents === undefined
          ? null
          : Math.max(0, Math.round(Number(row.price_usd_cents))),
      bbmodel: parsed.model,
      bbmodelFilename: row.bbmodel_filename,
      cubeCount: Number(row.cube_count ?? parsed.summary.cubeCount),
      textureCount: Number(row.texture_count ?? parsed.summary.textureCount),
      compatibility: row.compatibility || '1.8.9 – 1.21.4+',
      compatibilityWarnings: parseWarningsJson(row.compatibility_warnings_json, parsed.model),
      tebexPackageId: row.tebex_package_id ?? null,
      isPublished: toBool(row.is_published),
      isArchived: toBool(row.is_archived),
      archivedAtIso: row.archived_at ?? null,
      sortOrder: Number(row.sort_order ?? 50),
      ...assetMeta,
      createdAtIso: row.created_at,
      updatedAtIso: row.updated_at,
    };
  } catch (error) {
    console.warn(`[Maple Cosmetics] Skipping malformed cosmetic row "${row.id}":`, error);
    return null;
  }
}

export async function listStoreCosmetics(
  db: MapleDatabase,
  options: {includeUnpublished?: boolean; includeArchived?: boolean; assetBaseUrl?: string} = {},
): Promise<StoreCosmeticDto[]> {
  const rows = await db.queryAll<StoreCosmeticRow>(
    `SELECT id, slug, name, category, description, price_shards, price_usd_cents,
            bbmodel_json, bbmodel_filename, cube_count, texture_count,
            compatibility, compatibility_warnings_json, tebex_package_id,
            is_published, is_archived, archived_at, preview_image_data, sort_order,
            created_at, updated_at
     FROM store_cosmetic_catalog
     ORDER BY is_archived ASC, sort_order ASC, created_at DESC`,
  );

  const items: StoreCosmeticDto[] = [];
  for (const row of rows) {
    const archived = toBool(row.is_archived);
    if (archived && !options.includeArchived) {
      continue;
    }
    if (!options.includeUnpublished && (!toBool(row.is_published) || archived)) {
      continue;
    }
    const mapped = mapCosmeticRow(row, options.assetBaseUrl ?? '');
    if (mapped) items.push(mapped);
  }
  return items;
}

export async function getStoreCosmeticById(
  db: MapleDatabase,
  idOrSlug: string,
  options: {includeUnpublished?: boolean; includeArchived?: boolean; assetBaseUrl?: string} = {},
): Promise<StoreCosmeticDto | null> {
  const key = idOrSlug.trim();
  if (!key) return null;
  const row = await db.queryOne<StoreCosmeticRow>(
    `SELECT id, slug, name, category, description, price_shards, price_usd_cents,
            bbmodel_json, bbmodel_filename, cube_count, texture_count,
            compatibility, compatibility_warnings_json, tebex_package_id,
            is_published, is_archived, archived_at, preview_image_data, sort_order,
            created_at, updated_at
     FROM store_cosmetic_catalog
     WHERE id = $1 OR slug = $1
     LIMIT 1`,
    [key],
  );
  if (!row) return null;
  const archived = toBool(row.is_archived);
  if (archived && !options.includeArchived && !options.includeUnpublished) return null;
  if (!options.includeUnpublished && (!toBool(row.is_published) || archived)) return null;
  return mapCosmeticRow(row, options.assetBaseUrl ?? '');
}

export async function getStoreCosmeticPreviewImage(
  db: MapleDatabase,
  idOrSlug: string,
): Promise<{cosmetic: StoreCosmeticDto; dataUri: string} | null> {
  const key = idOrSlug.trim();
  if (!key) return null;
  const row = await db.queryOne<StoreCosmeticRow>(
    `SELECT id, slug, name, category, description, price_shards, price_usd_cents,
            bbmodel_json, bbmodel_filename, cube_count, texture_count,
            compatibility, compatibility_warnings_json, tebex_package_id,
            is_published, is_archived, archived_at, preview_image_data, sort_order,
            created_at, updated_at
     FROM store_cosmetic_catalog
     WHERE id = $1 OR slug = $1
     LIMIT 1`,
    [key],
  );
  if (!row || !row.preview_image_data) return null;
  const cosmetic = mapCosmeticRow(row, '');
  if (!cosmetic) return null;
  return {cosmetic, dataUri: row.preview_image_data};
}

export async function createStoreCosmetic(
  db: MapleDatabase,
  actor: {userId: string; handle: string},
  input: {
    name: string;
    category: unknown;
    description: string;
    priceShards: number;
    priceUsdCents: number | null;
    bbmodel: unknown;
    bbmodelFilename?: string;
    previewImageData?: string | null;
    compatibility?: string;
    tebexPackageId?: string | null;
    isPublished?: boolean;
    sortOrder?: number;
    assetBaseUrl?: string;
  },
): Promise<{ok: true; cosmetic: StoreCosmeticDto} | {ok: false; status: number; error: string}> {
  const name = input.name.trim();
  if (name.length < 2 || name.length > 80) {
    return {ok: false, status: 400, error: 'Cosmetic name must be between 2 and 80 characters.'};
  }
  const description = input.description.trim();
  if (description.length < 4 || description.length > 600) {
    return {
      ok: false,
      status: 400,
      error: 'Cosmetic description must be between 4 and 600 characters.',
    };
  }
  if (!Number.isFinite(input.priceShards) || input.priceShards < 0 || input.priceShards > 10_000_000) {
    return {ok: false, status: 400, error: "Price in Maple Leaf's must be a valid non-negative integer."};
  }
  const priceShards = Math.round(input.priceShards);
  let priceUsdCents: number | null = null;
  if (input.priceUsdCents !== null && input.priceUsdCents !== undefined) {
    if (!Number.isFinite(input.priceUsdCents) || input.priceUsdCents < 0 || input.priceUsdCents > 10_000_000) {
      return {ok: false, status: 400, error: 'Optional USD price in cents must be valid and non-negative.'};
    }
    priceUsdCents = Math.round(input.priceUsdCents);
  }

  const parsedModel = parseAndValidateBbmodel(input.bbmodel);
  if (!parsedModel.ok) {
    return {ok: false, status: 400, error: parsedModel.error};
  }
  const warnings = inspectBbmodelCompatibilityWarnings(input.bbmodel, parsedModel.model);

  let cleanPreviewData: string | null = null;
  if (typeof input.previewImageData === 'string' && input.previewImageData.trim()) {
    const trimmed = input.previewImageData.trim();
    if (trimmed.length > 4_000_000 || !decodeDataUriTexture(trimmed)) {
      return {ok: false, status: 400, error: 'Preview image must be a valid PNG/JPG/WEBP/GIF data URI under 4 MB.'};
    }
    cleanPreviewData = trimmed;
  }

  const category: CosmeticCategory = normalizeCosmeticCategory(input.category);
  const compatibility =
    (input.compatibility ?? '').trim().slice(0, 80) || '1.8.9 – 1.21.4+';
  const bbmodelFilename =
    (input.bbmodelFilename ?? '').trim().slice(0, 120) || `${slugifyCosmeticName(name)}.bbmodel`;
  const tebexPackageId =
    input.tebexPackageId && input.tebexPackageId.trim()
      ? input.tebexPackageId.trim().slice(0, 80)
      : null;
  const sortOrder =
    typeof input.sortOrder === 'number' && Number.isFinite(input.sortOrder)
      ? Math.max(0, Math.min(9999, Math.round(input.sortOrder)))
      : 50;
  const isPublished = input.isPublished !== false;

  const id = `cos_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const baseSlug = slugifyCosmeticName(name);
  const slugConflict = await db.queryOne<{id: string}>(
    `SELECT id FROM store_cosmetic_catalog WHERE slug = $1`,
    [baseSlug],
  );
  const slug = slugConflict
    ? `${baseSlug}-${crypto.randomBytes(3).toString('hex')}`
    : baseSlug;

  const nowIso = new Date().toISOString();

  await db.transaction(async (tx) => {
    await tx.execute(
      `INSERT INTO store_cosmetic_catalog (
         id, slug, name, category, description, price_shards, price_usd_cents,
         bbmodel_json, bbmodel_filename, cube_count, texture_count,
         compatibility, compatibility_warnings_json, tebex_package_id,
         is_published, is_archived, archived_at, preview_image_data, sort_order,
         created_by_user_id, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, 0, NULL, $16, $17, $18, $19, $19)`,
      [
        id,
        slug,
        name,
        category,
        description,
        priceShards,
        priceUsdCents,
        JSON.stringify(parsedModel.model),
        bbmodelFilename,
        parsedModel.summary.cubeCount,
        parsedModel.summary.textureCount,
        compatibility,
        JSON.stringify(warnings),
        tebexPackageId,
        isPublished ? 1 : 0,
        cleanPreviewData,
        sortOrder,
        actor.userId,
        nowIso,
      ],
    );

    await tx.execute(
      `INSERT INTO admin_audit_logs (
         id, actor_user_id, actor_handle, target_user_id, target_handle,
         action_type, previous_balance, amount_removed, new_balance, reason, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, 0, 0, $7, $8, $9)`,
      [
        `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
        actor.userId,
        actor.handle,
        id,
        name,
        'create_cosmetic',
        priceShards,
        `Uploaded .bbmodel (${bbmodelFilename}, ${parsedModel.summary.cubeCount} cubes)`,
        nowIso,
      ],
    );
  });

  const created = await getStoreCosmeticById(db, id, {
    includeUnpublished: true,
    includeArchived: true,
    assetBaseUrl: input.assetBaseUrl ?? '',
  });
  if (!created) {
    return {ok: false, status: 500, error: 'Cosmetic created but failed to reload.'};
  }
  return {ok: true, cosmetic: created};
}

export async function updateStoreCosmetic(
  db: MapleDatabase,
  actor: {userId: string; handle: string},
  idOrSlug: string,
  patch: {
    name?: string;
    category?: unknown;
    description?: string;
    priceShards?: number;
    priceUsdCents?: number | null;
    bbmodel?: unknown;
    bbmodelFilename?: string;
    previewImageData?: string | null;
    compatibility?: string;
    tebexPackageId?: string | null;
    isPublished?: boolean;
    isArchived?: boolean;
    sortOrder?: number;
    assetBaseUrl?: string;
  },
): Promise<{ok: true; cosmetic: StoreCosmeticDto} | {ok: false; status: number; error: string}> {
  const existingRow = await db.queryOne<StoreCosmeticRow>(
    `SELECT * FROM store_cosmetic_catalog WHERE id = $1 OR slug = $1 LIMIT 1`,
    [idOrSlug.trim()],
  );
  if (!existingRow) {
    return {ok: false, status: 404, error: 'Cosmetic not found.'};
  }
  const existing = mapCosmeticRow(existingRow);
  if (!existing) {
    return {ok: false, status: 404, error: 'Cosmetic not found.'};
  }

  const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
  if (nextName.length < 2 || nextName.length > 80) {
    return {ok: false, status: 400, error: 'Cosmetic name must be between 2 and 80 characters.'};
  }
  const nextDescription =
    patch.description !== undefined ? patch.description.trim() : existing.description;
  if (nextDescription.length < 4 || nextDescription.length > 600) {
    return {
      ok: false,
      status: 400,
      error: 'Cosmetic description must be between 4 and 600 characters.',
    };
  }

  let nextPriceShards = existing.priceShards;
  if (patch.priceShards !== undefined) {
    if (!Number.isFinite(patch.priceShards) || patch.priceShards < 0 || patch.priceShards > 10_000_000) {
      return {ok: false, status: 400, error: "Price in Maple Leaf's must be a non-negative integer."};
    }
    nextPriceShards = Math.round(patch.priceShards);
  }

  let nextPriceUsdCents = existing.priceUsdCents;
  if (patch.priceUsdCents !== undefined) {
    if (patch.priceUsdCents === null) {
      nextPriceUsdCents = null;
    } else if (
      !Number.isFinite(patch.priceUsdCents) ||
      patch.priceUsdCents < 0 ||
      patch.priceUsdCents > 10_000_000
    ) {
      return {ok: false, status: 400, error: 'Optional USD price must be non-negative.'};
    } else {
      nextPriceUsdCents = Math.round(patch.priceUsdCents);
    }
  }

  let nextModel: NormalizedBbmodel = existing.bbmodel;
  let nextCubeCount = existing.cubeCount;
  let nextTextureCount = existing.textureCount;
  let nextWarnings = existing.compatibilityWarnings ?? [];
  if (patch.bbmodel !== undefined) {
    const parsed = parseAndValidateBbmodel(patch.bbmodel);
    if (!parsed.ok) return {ok: false, status: 400, error: parsed.error};
    nextModel = parsed.model;
    nextCubeCount = parsed.summary.cubeCount;
    nextTextureCount = parsed.summary.textureCount;
    nextWarnings = inspectBbmodelCompatibilityWarnings(patch.bbmodel, parsed.model);
  }

  let nextPreviewData = existingRow.preview_image_data ?? null;
  if (patch.previewImageData !== undefined) {
    if (patch.previewImageData === null || patch.previewImageData === '') {
      nextPreviewData = null;
    } else {
      const trimmed = patch.previewImageData.trim();
      if (trimmed.length > 4_000_000 || !decodeDataUriTexture(trimmed)) {
        return {ok: false, status: 400, error: 'Preview image must be a valid PNG/JPG/WEBP/GIF data URI under 4 MB.'};
      }
      nextPreviewData = trimmed;
    }
  }

  const nextCategory =
    patch.category !== undefined ? normalizeCosmeticCategory(patch.category) : existing.category;
  const nextFilename =
    patch.bbmodelFilename !== undefined
      ? patch.bbmodelFilename.trim().slice(0, 120) || existing.bbmodelFilename
      : existing.bbmodelFilename;
  const nextCompatibility =
    patch.compatibility !== undefined
      ? patch.compatibility.trim().slice(0, 80) || existing.compatibility
      : existing.compatibility;
  const nextTebexId =
    patch.tebexPackageId !== undefined
      ? patch.tebexPackageId && patch.tebexPackageId.trim()
        ? patch.tebexPackageId.trim().slice(0, 80)
        : null
      : existing.tebexPackageId;
  const nowIso = new Date().toISOString();
  const nextArchived = patch.isArchived !== undefined ? patch.isArchived : Boolean(existing.isArchived);
  const nextPublished = nextArchived
    ? false
    : patch.isPublished !== undefined
      ? patch.isPublished
      : existing.isPublished;
  const nextArchivedAt = nextArchived ? (existing.archivedAtIso ?? nowIso) : null;
  const nextSortOrder =
    patch.sortOrder !== undefined && Number.isFinite(patch.sortOrder)
      ? Math.max(0, Math.min(9999, Math.round(patch.sortOrder)))
      : existing.sortOrder;

  await db.transaction(async (tx) => {
    await tx.execute(
      `UPDATE store_cosmetic_catalog
       SET name = $1,
           category = $2,
           description = $3,
           price_shards = $4,
           price_usd_cents = $5,
           bbmodel_json = $6,
           bbmodel_filename = $7,
           cube_count = $8,
           texture_count = $9,
           compatibility = $10,
           compatibility_warnings_json = $11,
           tebex_package_id = $12,
           is_published = $13,
           is_archived = $14,
           archived_at = $15,
           preview_image_data = $16,
           sort_order = $17,
           updated_at = $18
       WHERE id = $19`,
      [
        nextName,
        nextCategory,
        nextDescription,
        nextPriceShards,
        nextPriceUsdCents,
        JSON.stringify(nextModel),
        nextFilename,
        nextCubeCount,
        nextTextureCount,
        nextCompatibility,
        JSON.stringify(nextWarnings),
        nextTebexId,
        nextPublished ? 1 : 0,
        nextArchived ? 1 : 0,
        nextArchivedAt,
        nextPreviewData,
        nextSortOrder,
        nowIso,
        existing.id,
      ],
    );

    await tx.execute(
      `INSERT INTO admin_audit_logs (
         id, actor_user_id, actor_handle, target_user_id, target_handle,
         action_type, previous_balance, amount_removed, new_balance, reason, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, 0, $8, $9, $10)`,
      [
        `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
        actor.userId,
        actor.handle,
        existing.id,
        nextName,
        'update_cosmetic',
        existing.priceShards,
        nextPriceShards,
        `Updated cosmetic (published=${nextPublished ? 'true' : 'false'}, archived=${nextArchived ? 'true' : 'false'})`,
        nowIso,
      ],
    );
  });

  const updated = await getStoreCosmeticById(db, existing.id, {
    includeUnpublished: true,
    includeArchived: true,
    assetBaseUrl: patch.assetBaseUrl ?? '',
  });
  if (!updated) {
    return {ok: false, status: 500, error: 'Cosmetic updated but failed to reload.'};
  }
  return {ok: true, cosmetic: updated};
}

export async function archiveStoreCosmetic(
  db: MapleDatabase,
  actor: {userId: string; handle: string},
  idOrSlug: string,
  archived: boolean,
  assetBaseUrl = '',
): Promise<{ok: true; cosmetic: StoreCosmeticDto} | {ok: false; status: number; error: string}> {
  return updateStoreCosmetic(db, actor, idOrSlug, {
    isArchived: archived,
    ...(archived ? {isPublished: false} : {}),
    assetBaseUrl,
  });
}

export async function updateStoreCosmeticTexture(
  db: MapleDatabase,
  actor: {userId: string; handle: string},
  idOrSlug: string,
  input: {textureIndex?: number; name?: string; dataUri: string; assetBaseUrl?: string},
): Promise<{ok: true; cosmetic: StoreCosmeticDto} | {ok: false; status: number; error: string}> {
  const existing = await getStoreCosmeticById(db, idOrSlug, {
    includeUnpublished: true,
    includeArchived: true,
  });
  if (!existing) {
    return {ok: false, status: 404, error: 'Cosmetic not found.'};
  }
  const cleanUri = input.dataUri.trim();
  const decoded = decodeDataUriTexture(cleanUri);
  if (!decoded || cleanUri.length > 4_000_000) {
    return {
      ok: false,
      status: 400,
      error: 'Texture must be a valid base64 PNG/JPG/WEBP/GIF data URI under 4 MB.',
    };
  }

  const nextModel: NormalizedBbmodel = {
    ...existing.bbmodel,
    textures: existing.bbmodel.textures.map((t) => ({...t})),
  };
  const idx =
    typeof input.textureIndex === 'number' && Number.isInteger(input.textureIndex) && input.textureIndex >= 0
      ? input.textureIndex
      : 0;
  const texName = input.name?.trim().slice(0, 120) || `texture_${idx}.png`;

  if (idx < nextModel.textures.length) {
    nextModel.textures[idx] = {
      ...nextModel.textures[idx],
      name: input.name?.trim() ? texName : nextModel.textures[idx].name || texName,
      source: cleanUri.replace(/\s+/g, ''),
    };
  } else {
    nextModel.textures.push({
      id: String(nextModel.textures.length),
      name: texName,
      source: cleanUri.replace(/\s+/g, ''),
      visible: true,
    });
  }

  return updateStoreCosmetic(db, actor, existing.id, {
    bbmodel: nextModel,
    assetBaseUrl: input.assetBaseUrl,
  });
}

export async function updateStoreCosmeticPreviewImage(
  db: MapleDatabase,
  actor: {userId: string; handle: string},
  idOrSlug: string,
  input: {dataUri: string | null; assetBaseUrl?: string},
): Promise<{ok: true; cosmetic: StoreCosmeticDto} | {ok: false; status: number; error: string}> {
  return updateStoreCosmetic(db, actor, idOrSlug, {
    previewImageData: input.dataUri,
    assetBaseUrl: input.assetBaseUrl,
  });
}

export async function deleteStoreCosmetic(
  db: MapleDatabase,
  actor: {userId: string; handle: string},
  idOrSlug: string,
): Promise<{ok: true} | {ok: false; status: number; error: string}> {
  const existing = await getStoreCosmeticById(db, idOrSlug, {
    includeUnpublished: true,
    includeArchived: true,
  });
  if (!existing) {
    return {ok: false, status: 404, error: 'Cosmetic not found.'};
  }

  const nowIso = new Date().toISOString();
  await db.transaction(async (tx) => {
    await tx.execute(`DELETE FROM store_cosmetic_catalog WHERE id = $1`, [existing.id]);
    await tx.execute(
      `INSERT INTO admin_audit_logs (
         id, actor_user_id, actor_handle, target_user_id, target_handle,
         action_type, previous_balance, amount_removed, new_balance, reason, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, 0, 0, $8, $9)`,
      [
        `aud_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
        actor.userId,
        actor.handle,
        existing.id,
        existing.name,
        'delete_cosmetic',
        existing.priceShards,
        `Deleted cosmetic ${existing.slug}`,
        nowIso,
      ],
    );
  });

  return {ok: true};
}

export async function purchaseStoreCosmeticWithShards(
  db: MapleDatabase,
  account: AccountView,
  idOrSlug: string,
  assetBaseUrl = '',
): Promise<
  | {ok: true; cosmeticId: string; newBalance: number; message: string}
  | {ok: false; status: number; error: string}
> {
  if (
    !account.linkedMinecraft?.minecraftUuid ||
    !account.linkedMinecraft.ownershipVerifiedViaMicrosoft
  ) {
    return {
      ok: false,
      status: 403,
      error:
        'Link and verify your Minecraft: Java Edition account via Microsoft before unlocking store cosmetics.',
    };
  }

  const cosmetic = await getStoreCosmeticById(db, idOrSlug, {includeUnpublished: false});
  if (!cosmetic) {
    return {ok: false, status: 404, error: 'Cosmetic not found or unavailable.'};
  }

  const normalizedUuid = normalizeMinecraftUuid(account.linkedMinecraft.minecraftUuid);
  const lockClause = db.dialect === 'postgres' ? ' FOR UPDATE' : '';

  const outcome = await db.transaction(async (tx) => {
    const mcUuid = await ensureMinecraftEntitlementRow(tx, {
      minecraftUuid: normalizedUuid,
      username: account.linkedMinecraft?.currentUsername,
      skinUrl: account.linkedMinecraft?.skinPreviewUrl,
      skinVariant: account.linkedMinecraft?.skinVariant,
    });

    const owned = await tx.queryOne<{id: string}>(
      `SELECT id FROM minecraft_owned_cosmetics
       WHERE minecraft_uuid = $1
         AND (cosmetic_id = $2 OR cosmetic_id = $3)
         AND status = 'active'`,
      [mcUuid, cosmetic.id, cosmetic.slug],
    );
    if (owned) {
      return {
        ok: false as const,
        status: 409,
        error: `You already own ${cosmetic.name}.`,
      };
    }

    const ent = await tx.queryOne<{shards_balance: number}>(
      `SELECT shards_balance FROM minecraft_entitlements WHERE minecraft_uuid = $1${lockClause}`,
      [mcUuid],
    );
    const currentBalance = Math.max(0, Number(ent?.shards_balance ?? 0));
    if (currentBalance < cosmetic.priceShards) {
      return {
        ok: false as const,
        status: 400,
        error: `You need ${cosmetic.priceShards.toLocaleString()} Maple Leaf's to unlock ${cosmetic.name} (current balance: ${currentBalance.toLocaleString()}).`,
      };
    }

    const newBalance = currentBalance - cosmetic.priceShards;
    const nowIso = new Date().toISOString();

    await tx.execute(
      `UPDATE minecraft_entitlements
       SET shards_balance = $1, updated_at = $2
       WHERE minecraft_uuid = $3`,
      [newBalance, nowIso, mcUuid],
    );

    await tx.execute(
      `UPDATE maple_users
       SET shards_balance = $1, updated_at = $2
       WHERE id = $3`,
      [newBalance, nowIso, account.id],
    );

    const ledgerId = `mcled_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`;
    await tx.execute(
      `INSERT INTO minecraft_shards_ledger (
         id, minecraft_uuid, initiated_by_user_id, payment_record_id, entry_type,
         delta_shards, balance_after, reference_id, description, created_at
       ) VALUES ($1, $2, $3, NULL, 'cosmetic_purchase', $4, $5, $6, $7, $8)`,
      [
        ledgerId,
        mcUuid,
        account.id,
        -cosmetic.priceShards,
        newBalance,
        cosmetic.id,
        `Unlocked ${cosmetic.name} (Store cosmetic)`,
        nowIso,
      ],
    );

    const assetMeta = buildCosmeticAssetMetadata(
      {id: cosmetic.id, bbmodel: cosmetic.bbmodel},
      assetBaseUrl,
    );
    const httpTextureUrl = assetMeta.textureUrl;
    const ownedRowId = `mcos_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`;
    await tx.execute(
      `INSERT INTO minecraft_owned_cosmetics (
         id, minecraft_uuid, cosmetic_id, cosmetic_name, kind, equipped,
         texture_url, source_payment_id, tebex_transaction_id, status,
         granted_at, revoked_at
       ) VALUES ($1, $2, $3, $4, $5, 0, $6, NULL, NULL, 'active', $7, NULL)
       ON CONFLICT (minecraft_uuid, cosmetic_id) DO UPDATE SET
         cosmetic_name = EXCLUDED.cosmetic_name,
         kind = EXCLUDED.kind,
         texture_url = COALESCE(EXCLUDED.texture_url, minecraft_owned_cosmetics.texture_url),
         status = 'active',
         revoked_at = NULL`,
      [
        ownedRowId,
        mcUuid,
        cosmetic.id,
        cosmetic.name,
        cosmetic.category,
        httpTextureUrl,
        nowIso,
      ],
    );

    await grantEntitlement(tx, {
      id: `ent_shards_${mcUuid}_${cosmetic.id}`,
      minecraftUuid: mcUuid,
      entitlementType: 'cosmetic',
      itemKey: cosmetic.id,
      source: 'shards_purchase',
      grantedByUserId: account.id,
      metadata: {
        priceShards: cosmetic.priceShards,
        ledgerId,
      },
      nowIso,
    });

    if (httpTextureUrl) {
      await tx.execute(
        `UPDATE minecraft_owned_cosmetics
         SET texture_url = $1
         WHERE minecraft_uuid = $2 AND cosmetic_id = $3`,
        [httpTextureUrl, mcUuid, cosmetic.id],
      );
    }

    return {
      ok: true as const,
      cosmeticId: cosmetic.id,
      newBalance,
      message: `${cosmetic.name} unlocked and synced to ${account.linkedMinecraft?.currentUsername ?? 'your Minecraft UUID'}!`,
    };
  });

  return outcome;
}

export async function purchaseCosmeticBundleWithShards(
  db: MapleDatabase,
  account: AccountView,
  bundleId: string,
): Promise<
  | {ok: true; bundleId: string; cosmeticIds: string[]; newBalance: number; message: string}
  | {ok: false; status: number; error: string}
> {
  if (
    !account.linkedMinecraft?.minecraftUuid ||
    !account.linkedMinecraft.ownershipVerifiedViaMicrosoft
  ) {
    return {
      ok: false,
      status: 403,
      error:
        'Link and verify your Minecraft: Java Edition account via Microsoft before unlocking store bundles.',
    };
  }

  const bundle = await getCosmeticBundleById(db, bundleId);
  if (!bundle || !bundle.isActive || bundle.priceShards <= 0) {
    return {ok: false, status: 404, error: 'Cosmetic bundle not found or unavailable for Maple Leaf purchase.'};
  }

  const normalizedUuid = normalizeMinecraftUuid(account.linkedMinecraft.minecraftUuid);
  const lockClause = db.dialect === 'postgres' ? ' FOR UPDATE' : '';

  return db.transaction(async (tx) => {
    const mcUuid = await ensureMinecraftEntitlementRow(tx, {
      minecraftUuid: normalizedUuid,
      username: account.linkedMinecraft?.currentUsername,
      skinUrl: account.linkedMinecraft?.skinPreviewUrl,
      skinVariant: account.linkedMinecraft?.skinVariant,
    });

    const existingGrant = await tx.queryOne<{id: string}>(
      `SELECT id FROM minecraft_entitlement_grants
       WHERE minecraft_uuid = $1 AND entitlement_type = 'cosmetic_bundle' AND item_key = $2 AND status = 'active'
       LIMIT 1`,
      [mcUuid, bundle.id],
    );
    if (existingGrant) {
      return {ok: false as const, status: 409, error: `You already own ${bundle.name}.`};
    }

    const ent = await tx.queryOne<{shards_balance: number}>(
      `SELECT shards_balance FROM minecraft_entitlements WHERE minecraft_uuid = $1${lockClause}`,
      [mcUuid],
    );
    const currentBalance = Math.max(0, Number(ent?.shards_balance ?? 0));
    if (currentBalance < bundle.priceShards) {
      return {
        ok: false as const,
        status: 400,
        error: `You need ${bundle.priceShards.toLocaleString()} Maple Leaf's to unlock ${bundle.name} (current balance: ${currentBalance.toLocaleString()}).`,
      };
    }

    const newBalance = currentBalance - bundle.priceShards;
    const nowIso = new Date().toISOString();

    await tx.execute(
      `UPDATE minecraft_entitlements SET shards_balance = $1, updated_at = $2 WHERE minecraft_uuid = $3`,
      [newBalance, nowIso, mcUuid],
    );
    await tx.execute(
      `UPDATE maple_users SET shards_balance = $1, updated_at = $2 WHERE id = $3`,
      [newBalance, nowIso, account.id],
    );

    const ledgerId = `mcled_${crypto.randomUUID().replace(/-/g, '').slice(0, 18)}`;
    await tx.execute(
      `INSERT INTO minecraft_shards_ledger (
         id, minecraft_uuid, initiated_by_user_id, payment_record_id, entry_type,
         delta_shards, balance_after, reference_id, description, created_at
       ) VALUES ($1, $2, $3, NULL, 'cosmetic_bundle_purchase', $4, $5, $6, $7, $8)`,
      [
        ledgerId,
        mcUuid,
        account.id,
        -bundle.priceShards,
        newBalance,
        bundle.id,
        `Unlocked ${bundle.name} (Cosmetic bundle)`,
        nowIso,
      ],
    );

    await grantEntitlement(tx, {
      id: `ent_shards_${mcUuid}_${bundle.id}`,
      minecraftUuid: mcUuid,
      entitlementType: 'cosmetic_bundle',
      itemKey: bundle.id,
      source: 'shards_purchase',
      grantedByUserId: account.id,
      metadata: {
        priceShards: bundle.priceShards,
        ledgerId,
        cosmeticIds: bundle.cosmeticIds,
      },
      nowIso,
    });

    return {
      ok: true as const,
      bundleId: bundle.id,
      cosmeticIds: bundle.cosmeticIds,
      newBalance,
      message: `${bundle.name} (${bundle.cosmeticIds.length} cosmetics) unlocked and synced!`,
    };
  });
}
