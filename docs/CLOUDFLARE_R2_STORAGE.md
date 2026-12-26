# Cloudflare R2 Storage & CDN Guide (Maple Client)

This document explains how Maple Client stores large binary cosmetic assets in **Cloudflare R2** while keeping **Neon PostgreSQL** as the primary relational source of truth.

## 1. Storage Architecture

| Data Category | Storage Location | Reason |
| --- | --- | --- |
| Accounts, UUIDs, friends, chat, roles, badges, entitlements, purchases, owned & equipped cosmetics | **Neon PostgreSQL** | Transactional integrity, auth/authz, relational joins |
| Cosmetic metadata, SHA-256 checksums, version tags, storage keys, animation metadata | **Neon PostgreSQL** (`store_cosmetic_catalog` columns added by migrations `0028_r2_cosmetic_asset_metadata` and `0029_r2_asset_lifecycle_and_cache_version`) | Fast catalog queries without loading multi-MB blobs |
| R2 object lifecycle history & catalog cache version | **Neon PostgreSQL** (`cosmetic_r2_objects`, `cosmetic_catalog_state` added by `0029_r2_asset_lifecycle_and_cache_version`) | Preserves historical keys across unpublish/archive/replace/delete and coordinates cross-instance cache invalidation |
| Published `.bbmodel` files, static cape PNGs, animated cape sprite sheets, cosmetic textures, previews, thumbnails | **Cloudflare R2** behind Cloudflare CDN custom domain | Zero egress fees, immutable edge caching, lower Neon storage/compute load |
| Unpublished / draft cosmetics | **Backend-only (Neon PostgreSQL)** | Never uploaded to public R2 until published; protected by `401`/`403` ownership checks and `Cache-Control: private, no-store` |
| Legacy `bbmodel_json` & `preview_image_data` columns | **Preserved in Neon PostgreSQL** | Safe rollback and graceful fallback if R2 is unreachable |

### Versioned Object Key Layout

```text
cosmetics/{cosmeticId}/models/{sha256[0..12]}.bbmodel
cosmetics/{cosmeticId}/textures/{index}-{sha256[0..12]}.{ext}
cosmetics/{cosmeticId}/sprites/{index}-{sha256[0..12]}.{ext}
cosmetics/{cosmeticId}/previews/{sha256[0..12]}.{ext}
cosmetics/{cosmeticId}/thumbnails/{sha256[0..12]}.{ext}
```

Because keys are content-addressed by the first 12 hex characters of the file's SHA-256 hash:
- Updating an asset writes a **new** immutable key instead of overwriting an active file.
- Existing Website, Launcher, and Mod clients keep functioning without broken caches.
- Objects are uploaded with `Cache-Control: public, max-age=31536000, immutable`.

---

## 2. Bucket Creation & Custom Domain CDN

1. In the **Cloudflare Dashboard**, navigate to **R2 Object Storage**.
2. Create separate buckets per environment:
   - Production: `maple-cosmetics-prod`
   - Preview / Staging: `maple-cosmetics-preview`
   - Local dev (optional): `maple-cosmetics-dev` (or leave unset to use local fallback)
3. Connect a **Custom Domain** to each bucket (do **not** rely on `r2.dev` for production):
   - Production: `https://assets.mapleclient.net`
   - Preview: `https://assets-preview.mapleclient.net`
4. Add a **Cloudflare Cache Rule** for the custom domain:
   - Match: `Hostname equals assets.mapleclient.net`
   - Cache eligibility: **Eligible for cache**
   - Edge TTL: **Respect origin** (respects `public, max-age=31536000, immutable`)
   - Browser TTL: **Respect origin**

---

## 3. Least-Privilege R2 API Token

1. Go to **R2 → Manage R2 API Tokens → Create API Token**.
2. Permissions: **Object Read & Write** scoped **only** to the target bucket (`maple-cosmetics-prod` or `maple-cosmetics-preview`).
3. Do not grant account-wide admin or billing permissions.
4. Record the generated values securely in Vercel Environment Variables (never commit secrets or expose them in `VITE_*` variables).

---

## 4. Environment Variables (Server-Side Only)

Set these variables in **Vercel → Project Settings → Environment Variables** (or use `.env.preview.example` / `.env.production.example` as templates — never commit real secrets or expose them in `VITE_*` variables):

```env
R2_ACCOUNT_ID=<cloudflare_account_id>
R2_ACCESS_KEY_ID=<r2_api_token_access_key_id>
R2_SECRET_ACCESS_KEY=<r2_api_token_secret_access_key>
R2_BUCKET_NAME=<bucket_name>
R2_PUBLIC_BASE_URL=https://assets.mapleclient.net
```

Optional environment-scoped overrides are supported when running commands locally against multiple environments (all-or-nothing — if **any** scoped variable is set, **all four** required scoped variables `ACCOUNT_ID`, `ACCESS_KEY_ID`, `SECRET_ACCESS_KEY`, and `BUCKET_NAME` must be provided, with no fallback to base `R2_*`):
- When `VERCEL_ENV=preview`, `R2_PREVIEW_*` overrides `R2_*` (see `.env.preview.example`).
- When `VERCEL_ENV=production`, `R2_PRODUCTION_*` overrides `R2_*` (see `.env.production.example`).

Environment behavior:
- **Production**: `R2_PUBLIC_BASE_URL` **must** use `https://`. Placeholder values are rejected.
- **Preview / Production Isolation (Fail-Closed)**: If `VERCEL_ENV=preview` references a prod-looking bucket (e.g. `-prod`, `-production`, `-live`) or matches `R2_PRODUCTION_BUCKET_NAME`, or if `VERCEL_ENV=production` references a preview/staging/dev/test bucket or matches `R2_PREVIEW_BUCKET_NAME`, or if scoped overrides are incomplete, Maple sets `r2.configError`, disables R2 (`configured: false`), and safely falls back to database storage. The migration CLI refuses to run whenever `r2.configError` is set.
- **Partial config safety**: If only some `R2_*` variables are set or invalid, Maple logs a warning and gracefully falls back to database storage.
- **Local Development**: If omitted, Maple operates with `storageBackend: 'database'` and serves assets from `/api/v1/client/cosmetics/:id/*` without crashing.
- The hostname of `R2_PUBLIC_BASE_URL` is automatically added to `approvedAssetCdnHosts` advertised to Launcher and Mod clients. `?redirect=1` responses validate the target URL against `approvedAssetCdnHosts` and require `https://`.

---

## 5. Upload, Delivery & Caching Flow

1. **Staff Upload (Authorized Backend Only)**:
   - Staff submits cosmetic via `POST /api/v1/staff/cosmetics`, `PATCH /api/v1/staff/cosmetics/:id`, `/texture`, `/preview`, or `/thumbnail`.
   - The backend validates CSRF, session role, `.bbmodel` JSON, and image data URIs.
   - If `isPublished === true` and R2 is configured, the backend signs S3-compatible AWS SigV4 requests using Node's built-in `crypto` module and uploads outside any DB transaction.
   - Secrets never reach browsers, the Launcher, or the Minecraft Mod.
   - If R2 is unavailable, the DB record still saves cleanly with `storageBackend: 'database'` (or `'hybrid'`) and returns `assetWarnings`.
2. **Storefront Grid (Website)**:
   - Calls `GET /api/v1/store/cosmetics?summary=true` (omits full `.bbmodel` JSON payloads).
   - Serves `thumbnailUrl` with `loading="lazy" decoding="async"`.
   - Animated cosmetics display a static thumbnail and only load the sprite sheet after the user clicks the **Animated** button.
3. **Launcher & Mod Delivery**:
   - `GET /api/v1/client/cosmetics` supports `?summary=true` / `?includeModel=false` and advertises versioned R2 URLs when available.
   - `GET /api/v1/client/cosmetics/:id/{model,textures/:index,preview,thumbnail,sprite}`:
     - Sets `X-Maple-Storage-Backend` (`r2` or `database`), `X-Maple-Asset-Sha256`, `ETag`, and immutable `Cache-Control` when `?v=<hash>` matches.
     - Denied (`401`/`403`) responses for unpublished/draft cosmetics always include `Cache-Control: private, no-store` so browsers and proxies never cache private assets.
     - Supports `?redirect=1` for published R2 objects (`302` straight to CDN).
     - Defaults to proxying from R2 with automatic fallback to Neon if R2 returns an error.
4. **Catalog Caching & Cross-Instance Invalidation**:
   - `publicListCache` and `assetMapCache` are process-local in-memory caches (30-second TTL). Every instance checks the shared `cosmetic_catalog_state.version` counter in PostgreSQL and refreshes immediately when another instance or the migration CLI bumps the version.
   - Public storefront responses send `Cache-Control: public, max-age=30, stale-while-revalidate=60`, and `?redirect=1` responses use `max-age=60`.
   - **Limitation**: In-memory caches on separate instances only converge on the next DB version check, and CDN/browser edge caches obey their HTTP `Cache-Control` TTLs (immutable objects already cached at Cloudflare Edge require an explicit CDN purge if revoked immediately).

### Security Note: Unpublishing, Archiving, Deleting & Retryable Cleanup
Draft cosmetics that have never been published are never uploaded to public R2. When a published cosmetic is unpublished, archived, replaced, or deleted:
- Its historical R2 object keys remain recorded in `cosmetic_r2_objects` (no FK cascade on `cosmetic_id`, so history survives deletion of `store_cosmetic_catalog` rows) with statuses `pending_cleanup`, `rollback_orphan`, `delete_failed`, or `deleted`.
- Unpublishing or archiving stops advertising and proxying public R2 URLs immediately (all five routes return `401` with `Cache-Control: private, no-store` when unauthenticated), and **does not automatically delete live R2 objects**.
- Deletion explicitly inspects every `deleteObject` response, records failures (`delete_failed`, `attempts`, `last_error`), logs `r2_cleanup_failed` to `admin_audit_logs`, and returns structured `r2Cleanup` counts without touching `minecraft_owned_cosmetics`.
- Operators can safely inspect and retry queued cleanups with `retryFailedR2Cleanups(db, r2Client, options)` (defaults to **`dryRun: true`** so no object is deleted without explicit opt-in).

---

## 6. Safe Migration of Existing Cosmetics

Always test in **Preview first** and run a baseline measurement and dry run before executing any writes:

```bash
# 0. Measure baseline Neon PostgreSQL logical & physical table/TOAST storage (read-only)
npm run r2:migrate -- --env=preview --measure

# 1. Inspect what would be uploaded (no writes)
npm run r2:migrate -- --env=preview

# 2. Migrate published cosmetics to R2 (preserves bbmodel_json, preview_image_data,
#    dedicated thumbnail pointers, and explicit animation_metadata_json)
npm run r2:migrate -- --env=preview --expected-db=<preview_db_name> --execute

# Optional batching
npm run r2:migrate -- --env=preview --expected-db=<preview_db_name> --execute --limit=25

# 3. Verify uploaded objects exist in R2 with matching Content-Length and Cache-Control (HEAD requests)
npm run r2:migrate -- --env=preview --verify

# 4. Optional deep integrity check (downloads every object and validates SHA-256 checksums)
npm run r2:migrate -- --env=preview --verify --deep-verify
```

Safety guards enforced by `scripts/migrate-cosmetics-to-r2.ts`:
- Unpublished and archived cosmetics are intentionally skipped so draft assets never appear in a public bucket.
- Refuses to run if `r2.configError` is set (incomplete scoped overrides or cross-environment bucket mismatch).
- `--env=preview` aborts if the configured bucket looks like a production bucket or if `DATABASE_URL === PRODUCTION_DATABASE_URL`.
- `--execute` requires explicit `--expected-db=<database_name>` identity verification against `current_database()` (PostgreSQL) or the SQLite filename, and `--execute` against `VERCEL_ENV=production` or a prod-looking bucket additionally requires `--confirm-production`.
- Conditional DB updates check `updated_at`, `is_published`, and `is_archived` so concurrent staff edits/unpublishes never get overwritten; conflicting uploads are queued as `rollback_orphan` (`migration_conflict`).
- `--verify` fails (`verifyFailed > 0`, exit code `1`) on missing objects (`404`), network errors, URL/manifest inconsistencies, stale `model_sha256`, missing/mismatched `Content-Length` across all asset types, wrong `Cache-Control`, or (with `--deep-verify`) SHA-256 mismatches.

---

## 7. Storage Measurement, Monitoring & Cost Hygiene

- **Why Neon Storage Does Not Decrease Yet**: During migration, `bbmodel_json` and `preview_image_data` are intentionally preserved for zero-downtime fallback and rollback. Because `0028_r2_cosmetic_asset_metadata` adds small pointer/checksum columns, `store_cosmetic_catalog` logical and physical size will **slightly increase** until legacy blobs are explicitly cleared in a future approved cleanup phase. Even after legacy columns are nulled out, PostgreSQL requires `VACUUM FULL` (or Neon storage compaction) to reclaim physical disk/TOAST pages.
- **Cloudflare R2 Metrics**: Watch Class A operations (writes on upload/migration) and Class B operations (reads on cache misses). With immutable custom-domain caching, most client reads hit Cloudflare Edge instead of R2.
- **Health Check**: `GET /api/health` exposes non-secret booleans `r2StorageConfigured` and `r2PublicDeliveryConfigured`.
- **Staff Status Endpoint**: `GET /api/v1/staff/cosmetics/storage-status` returns counts of cosmetics on `r2`, `hybrid`, and `database` backends plus the public host name.
- **Rollback**: Because `bbmodel_json` and `preview_image_data` remain untouched, unsetting R2 environment variables immediately falls back to Neon-backed serving with no data loss.

