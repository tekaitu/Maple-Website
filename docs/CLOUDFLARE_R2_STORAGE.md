# Cloudflare R2 Storage & CDN Guide (Maple Client)

This document explains how Maple Client stores large binary cosmetic assets in **Cloudflare R2** while keeping **Neon PostgreSQL** as the primary relational source of truth.

## 1. Storage Architecture

| Data Category | Storage Location | Reason |
| --- | --- | --- |
| Accounts, UUIDs, friends, chat, roles, badges, entitlements, purchases, owned & equipped cosmetics | **Neon PostgreSQL** | Transactional integrity, auth/authz, relational joins |
| Cosmetic metadata, SHA-256 checksums, version tags, storage keys, animation metadata | **Neon PostgreSQL** (`store_cosmetic_catalog` columns added by migration `0028_r2_cosmetic_asset_metadata`) | Fast catalog queries without loading multi-MB blobs |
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

Set these variables in **Vercel → Project Settings → Environment Variables** (or local `.env` for dev):

```env
R2_ACCOUNT_ID=<cloudflare_account_id>
R2_ACCESS_KEY_ID=<r2_api_token_access_key_id>
R2_SECRET_ACCESS_KEY=<r2_api_token_secret_access_key>
R2_BUCKET_NAME=<bucket_name>
R2_PUBLIC_BASE_URL=https://assets.mapleclient.net
```

Environment behavior:
- **Production**: `R2_PUBLIC_BASE_URL` **must** use `https://`. Placeholder values are rejected.
- **Preview**: Point to a dedicated preview bucket and preview custom domain so preview uploads never affect production assets.
- **Local Development**: If omitted, Maple gracefully operates with `storageBackend: 'database'` and serves assets from `/api/v1/client/cosmetics/:id/*` without crashing.
- The hostname of `R2_PUBLIC_BASE_URL` is automatically added to `approvedAssetCdnHosts` advertised to Launcher and Mod clients.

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
     - Supports `?redirect=1` for published R2 objects (`302` straight to CDN).
     - Defaults to proxying from R2 with automatic fallback to Neon if R2 returns an error.
4. **Catalog Caching**:
   - `publicListCache` and `assetMapCache` keep lightweight catalog/asset metadata in-process for 30 seconds and invalidate immediately on any staff cosmetic mutation.
   - Public storefront responses send `Cache-Control: public, max-age=60, stale-while-revalidate=300`.

---

## 6. Safe Migration of Existing Cosmetics

Always run a dry run first:

```bash
# 1. Inspect what would be uploaded (no writes)
npm run r2:migrate

# 2. Migrate published cosmetics to R2 (preserves bbmodel_json & preview_image_data)
npm run r2:migrate -- --execute

# Optional batching
npm run r2:migrate -- --execute --limit=25

# 3. Verify uploaded objects exist in R2 via HEAD requests
npm run r2:migrate -- --verify
```

Unpublished and archived cosmetics are intentionally skipped so draft assets never appear in a public bucket.

---

## 7. Monitoring & Cost Hygiene

- **Cloudflare R2 Metrics**: Watch Class A operations (writes on upload/migration) and Class B operations (reads on cache misses). With immutable custom-domain caching, most client reads hit Cloudflare Edge instead of R2.
- **Health Check**: `GET /api/health` exposes non-secret booleans `r2StorageConfigured` and `r2PublicDeliveryConfigured`.
- **Staff Status Endpoint**: `GET /api/v1/staff/cosmetics/storage-status` returns counts of cosmetics on `r2`, `hybrid`, and `database` backends plus the public host name.
- **Rollback**: Because `bbmodel_json` and `preview_image_data` remain untouched, unsetting R2 environment variables immediately falls back to Neon-backed serving with no data loss.
