import crypto from 'node:crypto';
import {detectAllowedImageMimeFromBytes} from '../../shared/homepageConfig.ts';
import type {SqlExecutor} from '../db/client.ts';
import type {MapleUserRole} from './accountRepo.ts';
import {getPermissionErrorMessage, hasPanelPermission} from './panelRbac.ts';

export interface ShardPackageActor {
  userId: string | null;
  role: MapleUserRole;
}

export interface ShardPackageDto {
  id: string;
  name: string;
  description: string;
  shardsAmount: number;
  bonusShards: number;
  totalShards: number;
  priceCents: number;
  imageUrl: string | null;
  isFeatured: boolean;
  isPublished: boolean;
  sortOrder: number;
  tebexPackageId: string | null;
  updatedByUserId: string | null;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface ShardPackageUpsertInput {
  id?: string;
  name: string;
  description?: string;
  shardsAmount: number;
  bonusShards?: number;
  priceCents: number;
  imageUrl?: string | null;
  isFeatured?: boolean;
  isPublished?: boolean;
  sortOrder?: number;
  tebexPackageId?: string | null;
}

interface RawShardPackageRow extends Record<string, unknown> {
  id: string;
  name: string;
  description: string;
  shards_amount: number | string;
  bonus_shards: number | string;
  price_cents: number | string;
  image_url: string | null;
  is_featured: number | boolean;
  is_published: number | boolean;
  sort_order: number | string;
  tebex_package_id: string | null;
  updated_by_user_id: string | null;
  created_at: string;
  updated_at: string;
}

const DEFAULT_SHARD_PACKAGES: Array<{
  id: string;
  name: string;
  description: string;
  shardsAmount: number;
  bonusShards: number;
  priceCents: number;
  isFeatured: boolean;
  sortOrder: number;
}> = [
  {
    id: 'bundle-1200',
    name: '1,200 Shards Pack',
    description: 'Entry Shards pack for cloaks, badges, and starter cosmetics.',
    shardsAmount: 1200,
    bonusShards: 0,
    priceCents: 700,
    isFeatured: false,
    sortOrder: 10,
  },
  {
    id: 'bundle-3000',
    name: '3,000 Shards Pack',
    description: 'Balanced pack for animated capes, wings, and custom nametags.',
    shardsAmount: 3000,
    bonusShards: 0,
    priceCents: 1750,
    isFeatured: false,
    sortOrder: 20,
  },
  {
    id: 'bundle-6000',
    name: '6,000 Shards Pack',
    description: 'Popular tier built for full cosmetic sets and seasonal drops.',
    shardsAmount: 6000,
    bonusShards: 0,
    priceCents: 3400,
    isFeatured: true,
    sortOrder: 30,
  },
  {
    id: 'bundle-12000',
    name: '12,000 Shards Pack',
    description: 'Largest pack for collectors and future store drops.',
    shardsAmount: 12000,
    bonusShards: 0,
    priceCents: 6550,
    isFeatured: false,
    sortOrder: 40,
  },
];

const PACKAGE_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{1,62}[a-z0-9]$/;
const DATA_URL_IMAGE_PATTERN =
  /^data:image\/(png|jpeg|jpg|webp)(?:;[a-z0-9.+-]+=[^;,]+)*;base64,([\s\S]+)$/i;
const PUBLIC_PACKAGE_IMAGE_PATH_PATTERN =
  /^\/api\/v1\/public\/shard-packages\/([^/]+)\/image\/?$/i;
export const MAX_SHARD_PACKAGE_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB binary

function toBool(v: unknown): boolean {
  return v === true || v === 1 || v === '1';
}

export function buildShardPackageImageUrl(id: string, version: string): string {
  return `/api/v1/public/shard-packages/${encodeURIComponent(id)}/image?v=${encodeURIComponent(version)}`;
}

export function isShardPackageDataUrl(raw: string | null | undefined): boolean {
  return typeof raw === 'string' && raw.trim().toLowerCase().startsWith('data:');
}

export function parseOwnShardPackageImageId(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/')) return null;
  const qIdx = trimmed.indexOf('?');
  const hIdx = trimmed.indexOf('#');
  const cutIdx =
    qIdx >= 0 && hIdx >= 0 ? Math.min(qIdx, hIdx) : qIdx >= 0 ? qIdx : hIdx;
  const pathname = cutIdx >= 0 ? trimmed.slice(0, cutIdx) : trimmed;
  const match = PUBLIC_PACKAGE_IMAGE_PATH_PATTERN.exec(pathname);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]).trim().toLowerCase();
  } catch {
    return null;
  }
}

export function isOwnShardPackageImageUrl(raw: string, packageId?: string): boolean {
  const parsedId = parseOwnShardPackageImageId(raw);
  if (!parsedId) return false;
  if (packageId === undefined) return true;
  return parsedId === packageId.trim().toLowerCase();
}

export function parseShardPackageDataUrl(
  raw: string,
):
  | {ok: true; mimeType: 'image/png' | 'image/jpeg' | 'image/webp'; buffer: Buffer; normalizedDataUrl: string}
  | {ok: false; error: string} {
  const trimmed = raw.trim();
  const match = DATA_URL_IMAGE_PATTERN.exec(trimmed);
  if (!match) {
    return {
      ok: false,
      error: 'Only PNG, JPEG, or WEBP image uploads are supported.',
    };
  }
  const compactBase64 = match[2].replace(/\s+/g, '');
  if (!compactBase64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(compactBase64)) {
    return {ok: false, error: 'Uploaded image data is invalid or corrupted.'};
  }
  const buffer = Buffer.from(compactBase64, 'base64');
  if (buffer.length < 12) {
    return {ok: false, error: 'Uploaded image file is empty or corrupted.'};
  }
  if (buffer.length > MAX_SHARD_PACKAGE_IMAGE_BYTES) {
    return {ok: false, error: 'Uploaded image must be 5 MB or smaller.'};
  }
  const mimeType = detectAllowedImageMimeFromBytes(buffer);
  if (!mimeType) {
    return {
      ok: false,
      error: 'Uploaded file is not a valid PNG, JPEG, or WEBP image.',
    };
  }
  return {
    ok: true,
    mimeType,
    buffer,
    normalizedDataUrl: `data:${mimeType};base64,${buffer.toString('base64')}`,
  };
}

function resolvePublicImageUrl(row: Pick<RawShardPackageRow, 'id' | 'image_url' | 'updated_at'>): string | null {
  const raw = row.image_url;
  if (!raw || !raw.trim()) return null;
  if (isShardPackageDataUrl(raw)) {
    const hash = crypto.createHash('sha256').update(raw.trim()).digest('hex').slice(0, 16);
    return buildShardPackageImageUrl(row.id, hash);
  }
  return raw.trim();
}

function mapRow(row: RawShardPackageRow): ShardPackageDto {
  const shardsAmount = Math.max(0, Math.trunc(Number(row.shards_amount) || 0));
  const bonusShards = Math.max(0, Math.trunc(Number(row.bonus_shards) || 0));
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? '',
    shardsAmount,
    bonusShards,
    totalShards: shardsAmount + bonusShards,
    priceCents: Math.max(0, Math.trunc(Number(row.price_cents) || 0)),
    imageUrl: resolvePublicImageUrl(row),
    isFeatured: toBool(row.is_featured),
    isPublished: toBool(row.is_published),
    sortOrder: Math.trunc(Number(row.sort_order) || 0),
    tebexPackageId: row.tebex_package_id ?? null,
    updatedByUserId: row.updated_by_user_id ?? null,
    createdAtIso: row.created_at,
    updatedAtIso: row.updated_at,
  };
}

export function validateShardPackageImageUrl(raw: unknown): {ok: true; value: string | null} | {ok: false; error: string} {
  if (raw === null || raw === undefined) return {ok: true, value: null};
  if (typeof raw !== 'string') return {ok: false, error: 'Image URL must be a string.'};
  const trimmed = raw.trim();
  if (!trimmed) return {ok: true, value: null};

  if (isShardPackageDataUrl(trimmed)) {
    const parsed = parseShardPackageDataUrl(trimmed);
    if (!parsed.ok) return parsed;
    return {ok: true, value: parsed.normalizedDataUrl};
  }

  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return {ok: true, value: trimmed};
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return {ok: false, error: 'Image URL must use https://, http://, a relative / path, or a PNG/JPEG/WEBP upload.'};
    }
    return {ok: true, value: parsed.toString()};
  } catch {
    return {ok: false, error: 'Image URL is invalid.'};
  }
}

export async function getShardPackageImageBlob(
  exec: SqlExecutor,
  id: string,
): Promise<{mimeType: 'image/png' | 'image/jpeg' | 'image/webp'; buffer: Buffer; updatedAtIso: string} | null> {
  const cleanId = id.trim().toLowerCase();
  if (!cleanId) return null;
  const row = await exec.queryOne<{image_url: string | null; updated_at: string}>(
    `SELECT image_url, updated_at FROM maple_shard_packages WHERE id = $1 LIMIT 1`,
    [cleanId],
  );
  if (!row || !row.image_url || !isShardPackageDataUrl(row.image_url)) return null;
  const parsed = parseShardPackageDataUrl(row.image_url);
  if (!parsed.ok) return null;
  return {
    mimeType: parsed.mimeType,
    buffer: parsed.buffer,
    updatedAtIso: row.updated_at,
  };
}

export async function ensureDefaultShardPackagesSeeded(exec: SqlExecutor): Promise<void> {
  const countRow = await exec.queryOne<{cnt: number | string}>(
    `SELECT COUNT(*) AS cnt FROM maple_shard_packages`,
  );
  if (Number(countRow?.cnt ?? 0) > 0) return;

  const nowIso = new Date().toISOString();
  for (const pkg of DEFAULT_SHARD_PACKAGES) {
    await exec.execute(
      `INSERT INTO maple_shard_packages (
         id, name, description, shards_amount, bonus_shards, price_cents,
         image_url, is_featured, is_published, sort_order, tebex_package_id,
         updated_by_user_id, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, NULL, $7, 1, $8, NULL, NULL, $9, $10)
       ON CONFLICT (id) DO NOTHING`,
      [
        pkg.id,
        pkg.name,
        pkg.description,
        pkg.shardsAmount,
        pkg.bonusShards,
        pkg.priceCents,
        pkg.isFeatured ? 1 : 0,
        pkg.sortOrder,
        nowIso,
        nowIso,
      ],
    );
  }
}

export async function listShardPackages(
  exec: SqlExecutor,
  options: {includeUnpublished?: boolean} = {},
): Promise<ShardPackageDto[]> {
  await ensureDefaultShardPackagesSeeded(exec);
  const rows = options.includeUnpublished
    ? await exec.queryAll<RawShardPackageRow>(
        `SELECT * FROM maple_shard_packages ORDER BY sort_order ASC, shards_amount ASC, name ASC`,
      )
    : await exec.queryAll<RawShardPackageRow>(
        `SELECT * FROM maple_shard_packages WHERE is_published = 1 ORDER BY sort_order ASC, shards_amount ASC, name ASC`,
      );
  return rows.map(mapRow);
}

export async function getShardPackageById(
  exec: SqlExecutor,
  id: string,
): Promise<ShardPackageDto | null> {
  await ensureDefaultShardPackagesSeeded(exec);
  const row = await exec.queryOne<RawShardPackageRow>(
    `SELECT * FROM maple_shard_packages WHERE id = $1 LIMIT 1`,
    [id.trim().toLowerCase()],
  );
  return row ? mapRow(row) : null;
}

export async function upsertShardPackage(
  exec: SqlExecutor,
  actor: ShardPackageActor,
  input: ShardPackageUpsertInput,
  explicitId?: string,
): Promise<{ok: true; pkg: ShardPackageDto} | {ok: false; status: number; error: string}> {
  if (!hasPanelPermission(actor.role, 'store.packages.manage')) {
    return {ok: false, status: 403, error: getPermissionErrorMessage('store.packages.manage')};
  }
  const actorUserId = actor.userId;
  await ensureDefaultShardPackagesSeeded(exec);
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name || name.length > 80) {
    return {ok: false, status: 400, error: 'Package name is required (max 80 characters).'};
  }

  const rawId = (explicitId ?? input.id ?? '').trim().toLowerCase();
  const id =
    rawId ||
    `bundle-${Math.max(1, Math.trunc(Number(input.shardsAmount) || 0))}-${Date.now().toString(36).slice(-4)}`;
  if (!PACKAGE_ID_PATTERN.test(id)) {
    return {
      ok: false,
      status: 400,
      error: 'Package ID must be 3–64 characters using lowercase letters, numbers, hyphens, or underscores.',
    };
  }

  const description = typeof input.description === 'string' ? input.description.trim().slice(0, 320) : '';
  const shardsAmount = Math.trunc(Number(input.shardsAmount));
  if (!Number.isFinite(shardsAmount) || shardsAmount <= 0 || shardsAmount > 10_000_000) {
    return {ok: false, status: 400, error: 'Shard amount must be a positive whole number.'};
  }

  const bonusShards =
    input.bonusShards === undefined || input.bonusShards === null
      ? 0
      : Math.trunc(Number(input.bonusShards));
  if (!Number.isFinite(bonusShards) || bonusShards < 0 || bonusShards > 10_000_000) {
    return {ok: false, status: 400, error: 'Bonus shards must be 0 or greater.'};
  }

  const priceCents = Math.trunc(Number(input.priceCents));
  if (!Number.isFinite(priceCents) || priceCents < 1 || priceCents > 10_000_000) {
    return {ok: false, status: 400, error: 'Price must be at least $0.01.'};
  }

  const existing = await exec.queryOne<RawShardPackageRow>(
    `SELECT * FROM maple_shard_packages WHERE id = $1 LIMIT 1`,
    [id],
  );

  const rawImageUrl = typeof input.imageUrl === 'string' ? input.imageUrl.trim() : input.imageUrl;
  const keepsExistingUploadedImage =
    typeof rawImageUrl === 'string' &&
    Boolean(existing && existing.image_url && isShardPackageDataUrl(existing.image_url)) &&
    isOwnShardPackageImageUrl(rawImageUrl, id);

  if (
    typeof rawImageUrl === 'string' &&
    !keepsExistingUploadedImage &&
    isOwnShardPackageImageUrl(rawImageUrl)
  ) {
    return {
      ok: false,
      status: 400,
      error: 'Please upload a PNG, JPEG, or WEBP image or paste an external image URL.',
    };
  }

  const imageCheck = keepsExistingUploadedImage
    ? {ok: true as const, value: existing!.image_url}
    : validateShardPackageImageUrl(rawImageUrl);
  if (!imageCheck.ok) {
    return {ok: false, status: 400, error: imageCheck.error};
  }

  const sortOrder =
    input.sortOrder === undefined || input.sortOrder === null
      ? 50
      : Math.trunc(Number(input.sortOrder));
  const safeSortOrder = Number.isFinite(sortOrder) ? Math.max(-999, Math.min(9999, sortOrder)) : 50;

  const tebexPackageId =
    typeof input.tebexPackageId === 'string' && input.tebexPackageId.trim()
      ? input.tebexPackageId.trim().slice(0, 80)
      : null;

  const nowIso = new Date().toISOString();
  const isFeatured = Boolean(input.isFeatured);
  const isPublished = input.isPublished === undefined ? (existing ? toBool(existing.is_published) : true) : Boolean(input.isPublished);

  if (existing) {
    const nextImageUrl =
      input.imageUrl === undefined ? existing.image_url : imageCheck.value;
    await exec.execute(
      `UPDATE maple_shard_packages
       SET name = $1,
           description = $2,
           shards_amount = $3,
           bonus_shards = $4,
           price_cents = $5,
           image_url = $6,
           is_featured = $7,
           is_published = $8,
           sort_order = $9,
           tebex_package_id = $10,
           updated_by_user_id = $11,
           updated_at = $12
       WHERE id = $13`,
      [
        name,
        description,
        shardsAmount,
        bonusShards,
        priceCents,
        nextImageUrl,
        isFeatured ? 1 : 0,
        isPublished ? 1 : 0,
        safeSortOrder,
        tebexPackageId,
        actorUserId,
        nowIso,
        id,
      ],
    );
  } else {
    await exec.execute(
      `INSERT INTO maple_shard_packages (
         id, name, description, shards_amount, bonus_shards, price_cents,
         image_url, is_featured, is_published, sort_order, tebex_package_id,
         updated_by_user_id, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [
        id,
        name,
        description,
        shardsAmount,
        bonusShards,
        priceCents,
        imageCheck.value,
        isFeatured ? 1 : 0,
        isPublished ? 1 : 0,
        safeSortOrder,
        tebexPackageId,
        actorUserId,
        nowIso,
        nowIso,
      ],
    );
  }

  const saved = await getShardPackageById(exec, id);
  return {ok: true, pkg: saved!};
}

export async function setShardPackagePublished(
  exec: SqlExecutor,
  id: string,
  isPublished: boolean,
  actor: ShardPackageActor,
): Promise<{ok: true; pkg: ShardPackageDto} | {ok: false; status: number; error: string}> {
  if (!hasPanelPermission(actor.role, 'store.packages.manage')) {
    return {ok: false, status: 403, error: getPermissionErrorMessage('store.packages.manage')};
  }
  await ensureDefaultShardPackagesSeeded(exec);
  const cleanId = id.trim().toLowerCase();
  const existing = await getShardPackageById(exec, cleanId);
  if (!existing) {
    return {ok: false, status: 404, error: 'Shard package not found.'};
  }
  await exec.execute(
    `UPDATE maple_shard_packages
     SET is_published = $1,
         updated_by_user_id = $2,
         updated_at = $3
     WHERE id = $4`,
    [isPublished ? 1 : 0, actor.userId, new Date().toISOString(), cleanId],
  );
  const saved = await getShardPackageById(exec, cleanId);
  return {ok: true, pkg: saved!};
}

export async function deleteShardPackage(
  exec: SqlExecutor,
  actor: ShardPackageActor,
  id: string,
): Promise<{ok: true} | {ok: false; status: number; error: string}> {
  if (!hasPanelPermission(actor.role, 'store.packages.manage')) {
    return {ok: false, status: 403, error: getPermissionErrorMessage('store.packages.manage')};
  }
  await ensureDefaultShardPackagesSeeded(exec);
  const cleanId = id.trim().toLowerCase();
  const res = await exec.execute(`DELETE FROM maple_shard_packages WHERE id = $1`, [cleanId]);
  if (res.rowCount === 0) {
    return {ok: false, status: 404, error: 'Shard package not found.'};
  }
  return {ok: true};
}
