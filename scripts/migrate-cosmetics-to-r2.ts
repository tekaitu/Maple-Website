import 'dotenv/config';
import {pathToFileURL} from 'node:url';
import {loadServerConfig} from '../server/config/env.ts';
import {createDatabase, type MapleDatabase} from '../server/db/client.ts';
import {parseAndValidateBbmodel} from '../shared/bbmodel.ts';
import {
  invalidateCosmeticAssetCache,
  uploadCosmeticAssetsToR2,
} from '../server/services/cosmeticAssets.ts';
import {invalidateStoreCosmeticCache} from '../server/services/cosmeticsRepo.ts';
import {getSharedR2Client, type R2StorageClient} from '../server/services/r2Storage.ts';

export interface MigrateCosmeticsOptions {
  execute?: boolean;
  verify?: boolean;
  limit?: number | null;
  assetBaseUrl?: string;
}

export interface MigrateCosmeticsReport {
  mode: 'dry-run' | 'execute' | 'verify';
  scanned: number;
  skippedUnpublished: number;
  skippedAlreadySynced: number;
  skippedMalformed: number;
  migrated: number;
  verifiedOk: number;
  verifyFailed: number;
  failed: number;
  details: Array<{
    id: string;
    slug: string;
    status: 'would_migrate' | 'migrated' | 'skipped_unpublished' | 'skipped_synced' | 'skipped_malformed' | 'verified' | 'verify_failed' | 'failed';
    storageBackend?: string;
    uploadedCount?: number;
    message?: string;
  }>;
}

interface CatalogMigrationRow {
  id: string;
  slug: string;
  category: string;
  is_published: number | boolean;
  is_archived: number | boolean | null;
  bbmodel_json: string;
  preview_image_data: string | null;
  storage_backend: string | null;
  model_storage_key: string | null;
  model_sha256: string | null;
  preview_storage_key: string | null;
  thumbnail_storage_key: string | null;
  animation_sprite_storage_key: string | null;
  textures_manifest_json: string | null;
}

function toBool(v: unknown): boolean {
  return v === true || v === 1 || v === '1';
}

/**
 * Safely migrates published cosmetic assets from Neon/SQLite columns into Cloudflare R2.
 * Never deletes or modifies bbmodel_json or preview_image_data so instant rollback and
 * Neon fallback remain intact.
 */
export async function migrateCosmeticsToR2(
  db: MapleDatabase,
  r2Client: R2StorageClient,
  options: MigrateCosmeticsOptions = {},
): Promise<MigrateCosmeticsReport> {
  const mode: MigrateCosmeticsReport['mode'] = options.verify
    ? 'verify'
    : options.execute
      ? 'execute'
      : 'dry-run';

  const report: MigrateCosmeticsReport = {
    mode,
    scanned: 0,
    skippedUnpublished: 0,
    skippedAlreadySynced: 0,
    skippedMalformed: 0,
    migrated: 0,
    verifiedOk: 0,
    verifyFailed: 0,
    failed: 0,
    details: [],
  };

  if ((mode === 'execute' || mode === 'verify') && !r2Client.configured) {
    throw new Error(
      'Cloudflare R2 is not configured. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME, and R2_PUBLIC_BASE_URL before running --execute or --verify.',
    );
  }

  const rows = await db.queryAll<CatalogMigrationRow>(
    `SELECT id, slug, category, is_published, is_archived, bbmodel_json, preview_image_data,
            storage_backend, model_storage_key, model_sha256, preview_storage_key,
            thumbnail_storage_key, animation_sprite_storage_key, textures_manifest_json
     FROM store_cosmetic_catalog
     ORDER BY sort_order ASC, created_at ASC`,
  );

  const limitedRows =
    typeof options.limit === 'number' && Number.isFinite(options.limit) && options.limit > 0
      ? rows.slice(0, Math.floor(options.limit))
      : rows;

  for (const row of limitedRows) {
    report.scanned += 1;
    const isPublished = toBool(row.is_published) && !toBool(row.is_archived);
    if (!isPublished) {
      report.skippedUnpublished += 1;
      report.details.push({
        id: row.id,
        slug: row.slug,
        status: 'skipped_unpublished',
        message: 'Unpublished/archived cosmetics are kept private and never uploaded to public R2.',
      });
      continue;
    }

    if (mode === 'verify') {
      const keysToCheck: Array<{key: string; expectedSha?: string | null}> = [];
      if (row.model_storage_key) {
        keysToCheck.push({key: row.model_storage_key, expectedSha: row.model_sha256});
      }
      if (row.preview_storage_key) {
        keysToCheck.push({key: row.preview_storage_key});
      }
      if (row.thumbnail_storage_key) {
        keysToCheck.push({key: row.thumbnail_storage_key});
      }
      if (row.animation_sprite_storage_key) {
        keysToCheck.push({key: row.animation_sprite_storage_key});
      }
      if (row.textures_manifest_json) {
        try {
          const manifest = JSON.parse(row.textures_manifest_json) as Array<{
            storageKey?: string | null;
            sha256?: string | null;
          }>;
          for (const entry of manifest) {
            if (entry?.storageKey) {
              keysToCheck.push({key: entry.storageKey, expectedSha: entry.sha256});
            }
          }
        } catch {
          // ignore malformed manifest
        }
      }

      if (keysToCheck.length === 0) {
        report.verifyFailed += 1;
        report.details.push({
          id: row.id,
          slug: row.slug,
          status: 'verify_failed',
          message: 'No R2 storage keys recorded.',
        });
        continue;
      }

      let allOk = true;
      let errMsg = '';
      for (const item of keysToCheck) {
        const head = await r2Client.headObject(item.key);
        if (!head.ok) {
          allOk = false;
          errMsg = `Missing or unreadable object: ${item.key}`;
          break;
        }
      }

      if (allOk) {
        report.verifiedOk += 1;
        report.details.push({
          id: row.id,
          slug: row.slug,
          status: 'verified',
          message: `Verified ${keysToCheck.length} R2 object(s).`,
        });
      } else {
        report.verifyFailed += 1;
        report.details.push({
          id: row.id,
          slug: row.slug,
          status: 'verify_failed',
          message: errMsg,
        });
      }
      continue;
    }

    if (row.storage_backend === 'r2' && row.model_storage_key) {
      report.skippedAlreadySynced += 1;
      report.details.push({
        id: row.id,
        slug: row.slug,
        status: 'skipped_synced',
        storageBackend: row.storage_backend,
      });
      continue;
    }

    const parsed = parseAndValidateBbmodel(row.bbmodel_json);
    if (!parsed.ok) {
      report.skippedMalformed += 1;
      report.details.push({
        id: row.id,
        slug: row.slug,
        status: 'skipped_malformed',
        message: parsed.error,
      });
      continue;
    }

    if (mode === 'dry-run') {
      report.details.push({
        id: row.id,
        slug: row.slug,
        status: 'would_migrate',
        storageBackend: row.storage_backend || 'database',
        message: `Would upload model + ${parsed.model.textures.length} texture(s)${row.preview_image_data ? ' + preview' : ''}.`,
      });
      continue;
    }

    const uploaded = await uploadCosmeticAssetsToR2(r2Client, {
      cosmeticId: row.id,
      category: row.category,
      isPublished: true,
      bbmodel: parsed.model,
      previewImageData: row.preview_image_data,
      assetBaseUrl: options.assetBaseUrl ?? '',
    });

    if (uploaded.failedKeys.length > 0 && uploaded.uploadedCount === 0) {
      report.failed += 1;
      report.details.push({
        id: row.id,
        slug: row.slug,
        status: 'failed',
        storageBackend: uploaded.storageBackend,
        message: uploaded.warnings[0] ?? 'R2 upload failed.',
      });
      continue;
    }

    await db.execute(
      `UPDATE store_cosmetic_catalog
       SET storage_backend = $1,
           model_storage_key = $2,
           model_url = $3,
           model_sha256 = $4,
           model_byte_length = $5,
           asset_version = $6,
           primary_texture_storage_key = $7,
           primary_texture_url = $8,
           primary_texture_sha256 = $9,
           primary_texture_content_type = $10,
           primary_texture_byte_length = $11,
           textures_manifest_json = $12,
           preview_storage_key = $13,
           preview_url = $14,
           preview_sha256 = $15,
           thumbnail_storage_key = $16,
           thumbnail_url = $17,
           thumbnail_sha256 = $18,
           is_animated = $19,
           animation_sprite_storage_key = $20,
           animation_sprite_url = $21,
           animation_sprite_sha256 = $22,
           animation_metadata_json = $23,
           r2_synced_at = $24
       WHERE id = $25`,
      [
        uploaded.storageBackend,
        uploaded.modelStorageKey,
        uploaded.modelUrl,
        uploaded.modelSha256,
        uploaded.modelByteLength,
        uploaded.assetVersion,
        uploaded.primaryTextureStorageKey,
        uploaded.primaryTextureUrl,
        uploaded.primaryTextureSha256,
        uploaded.primaryTextureContentType,
        uploaded.primaryTextureByteLength,
        uploaded.texturesManifestJson,
        uploaded.previewStorageKey,
        uploaded.previewUrl,
        uploaded.previewSha256,
        uploaded.thumbnailStorageKey,
        uploaded.thumbnailUrl,
        uploaded.thumbnailSha256,
        uploaded.isAnimated ? 1 : 0,
        uploaded.animationSpriteStorageKey,
        uploaded.animationSpriteUrl,
        uploaded.animationSpriteSha256,
        uploaded.animationMetadataJson,
        uploaded.r2SyncedAt,
        row.id,
      ],
    );

    report.migrated += 1;
    report.details.push({
      id: row.id,
      slug: row.slug,
      status: 'migrated',
      storageBackend: uploaded.storageBackend,
      uploadedCount: uploaded.uploadedCount,
      message: uploaded.warnings.length > 0 ? uploaded.warnings.join('; ') : undefined,
    });
  }

  if (mode === 'execute' && report.migrated > 0) {
    invalidateStoreCosmeticCache();
    invalidateCosmeticAssetCache();
  }

  return report;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const execute = args.includes('--execute');
  const verify = args.includes('--verify');
  const limitArg = args.find((a) => a.startsWith('--limit='));
  const limit = limitArg ? Number.parseInt(limitArg.slice('--limit='.length), 10) : null;

  const config = loadServerConfig();
  const db = createDatabase(config);
  const r2Client = getSharedR2Client(config);

  try {
    const report = await migrateCosmeticsToR2(db, r2Client, {
      execute,
      verify,
      limit: Number.isFinite(limit) && limit && limit > 0 ? limit : null,
      assetBaseUrl: config.assetCdnUrl || config.appUrl,
    });

    console.log(JSON.stringify(report, null, 2));
    if (report.failed > 0 || report.verifyFailed > 0) {
      process.exitCode = 1;
    }
  } finally {
    await db.close();
  }
}

const isDirectRun =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  main().catch((err) => {
    console.error('[R2 Migration] Failed:', err instanceof Error ? err.message : 'Unknown error');
    process.exit(1);
  });
}
