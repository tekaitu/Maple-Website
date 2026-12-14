# Maple Ecosystem — Website / Client Integration Compatibility Audit

**Repository Audited (Backend/Website):** `tekaitu/Maple-Website` (workspace `/app/applet`)  
**Client Target Inspected (Read-Only):** `tekaitu/Maple-Client` (`main` branch — Desktop Tauri/Rust/React Launcher + Java Fabric Mod)  
**Deliverable Scope:** Compatibility & contract gap analysis only. No Website code, migrations, Production configuration, or `Maple-Client` files were modified.

> **Audit Caveat on Input Artifact:** The prompt referenced `docs/ECOSYSTEM_INTEGRATION_AUDIT.md` inside `tekaitu/Maple-Client`, which returned `404` across all pushed branches of `tekaitu/Maple-Client` on GitHub at audit time. Accordingly, every client expectation below was verified directly from `tekaitu/Maple-Client@main` source code (`src-tauri/src/*`, `src/*`, `fabric-mod/src/*`, `src-tauri/tauri.conf.json`) and Client specs (`docs/BACKEND_SPEC.md`, `docs/PLATFORM_INTEGRATION.md`, `docs/AUTH.md`), then compared line-by-line against `Maple-Website` runtime code (`server/app.ts`, `server/routes/*`, `server/services/*`, `shared/*`).

---

## 1. Executive Summary

`Maple-Website` has already implemented core server-side Mojang verification, rotating `mpl_la_*` / `mpl_lr_*` session management, PKCE browser handoff, read-only `mpl_md_*` mod tokens, atomic single-badge equip DB transactions, `.bbmodel` asset streaming with SHA-256 headers, and HMAC-verified Partner Server plugin ingestion.

However, **live end-to-end integration between `Maple-Client` and `Maple-Website` is currently blocked** by five structural incompatibilities:

1. **Asset Delivery Blocked by WebView CSP, Missing Website CORS, Unauthenticated `fetch()`, and Relative URLs:** `tauri.conf.json` blocks `mapleclient.net` / CDN hosts in both `img-src` and `connect-src`; `Maple-Website` emits **zero** `Access-Control-Allow-Origin` headers; `Skins.tsx` fetches `.bbmodel` JSON without Bearer tokens; Rust `fetch_verified_cosmetic_asset_err` is unwired in `lib.rs`; and `badgesRepo.ts` emits relative `/api/v1/badges/:id/image` paths without an HTTPS origin, which the Client URL sanitizer rejects.
2. **Partner Server Catalog & Participation Desync:** `GET /api/v1/client/servers/partners` and `POST /api/v1/client/partners/participation` do **not** exist on `Maple-Website`. Website instead serves `GET /api/v1/client/partners` (requiring strict auth, whereas the Launcher calls it optionally pre-auth) with `minecraftAddress` instead of `address`, causing `maple_auth.rs` to drop every server.
3. **Unwired Client Commands & Missing/Mismatched Endpoints:** Rust implements `fetch_cosmetics_catalog_err`, `fetch_launcher_settings_err`, and `fetch_verified_cosmetic_asset_err`, none of which are exposed via `tauri::generate_handler![]` or `src/api/client.ts`. Meanwhile Client calls `GET/PATCH /api/v1/client/badges/equipped`, which returns `404` because Website exposes `POST|PATCH|PUT /api/v1/client/badges/equip` and `POST /api/v1/client/badges/unequip`.
4. **Three-Way Drift & Identity Field Drop on Ranks, Colors, and Badges:** Website's authoritative identity payload (`primaryRole`, `mapleIcon`, `maplePlus: { active, ... }`, `playerBadges` with `iconAssetUrl`/`associatedPartnerId`) does not match what Client Rust/Java parsers read (`role`, `rank`, boolean `maplePlus`, flat `features` booleans, `iconUrl`/`partnerId`). Worse: `POST /api/v1/client/mod/players/lookup` omits `rank` and `role`, collapsing **all** multiplayer peers to `REGULAR` (or `+Maple`) in `MapleBridgeClient.java`, and Client code still synthesizes role entries into `badges` while Website strictly separates them.
5. **Unbacked / Legacy Mod UI Surfaces:** Mod Social screens (`SocialScreen.java`, `PlannedCatalog.java`) cleanly fail closed with `"The Maple platform is not online yet"` (`MISSING` platform APIs); `DashboardRepository.java` expects a separate static `DashboardConfig` JSON schema unserved by Website; and `AssetManager.java` still hardcodes a legacy `tekaitu/Cirrus-Client` raw GitHub prefix.

### Classification Legend

- **`IMPLEMENTED AND CONTRACT-MATCHED`** — Endpoint exists on Website, auth/UUID/security invariants hold, and request/response schemas align with Client expectations.
- **`IMPLEMENTED BUT CONTRACT-MISMATCHED`** — Endpoint exists on Website, but HTTP path, auth optionality, headers (`ETag`/CORS), or JSON field names/types break or degrade Client parsing.
- **`PARTIALLY IMPLEMENTED`** — Core backend or client logic exists, but end-to-end wiring or required sub-capabilities are incomplete.
- **`MISSING`** — Required endpoint or platform capability does not exist on Website (returns `404` or has no backend route).
- **`NOT VERIFIED`** — Could not be verified in static source inspection without a live Staging run (e.g., runtime `ASSET_CDN_URL` env values on deployed environments, native Windows TLS/WebView2 behavior).

---

## 2. Complete API Compatibility Matrix

### 2.1 Authentication, PKCE & Session Lifecycle

| Endpoint / Surface | Client Caller | Website Handler & Auth | Classification | Key Compatibility Notes |
| --- | --- | --- | --- | --- |
| `POST /api/v1/client/auth/exchange`<br>(alias `/api/v1/launcher/auth/exchange`) | `maple_auth.rs:2628` | `clientPlatformRoutes.ts:129`<br>`launcherRoutes.ts:97`<br>Public (verifies MC token via Mojang) | `IMPLEMENTED AND CONTRACT-MATCHED` *(envelope)* /<br>`IMPLEMENTED BUT CONTRACT-MISMATCHED` *(nested snapshot fields)* | Token exchange, server-side Mojang ownership verification (`401`/`403`), `mpl_la_*`/`mpl_lr_*` issuance match. Nested `snapshot` has identity/badge/cosmetic field drifts (§3.1). |
| `POST /api/v1/client/auth/pkce/authorize` | Website `/auth/launcher-handoff` | `clientPlatformRoutes.ts:182`<br>`csrfMiddleware` + `requireWebSession` | `IMPLEMENTED AND CONTRACT-MATCHED` | S256 PKCE + `maple://`, `mapleclient://`, `maplelauncher://`, or loopback redirect URI allowlist. |
| `POST /api/v1/client/auth/pkce/exchange` | `maple_auth.rs` | `clientPlatformRoutes.ts:224` | `IMPLEMENTED AND CONTRACT-MATCHED` | Single-use `mpl_pk_*` code + `codeVerifier` + `redirectUri` match; returns same `{ accessToken, refreshToken, ..., account, snapshot }` shape. |
| `POST /api/v1/client/auth/refresh`<br>(alias `/api/v1/launcher/auth/refresh`) | `maple_auth.rs` | `clientPlatformRoutes.ts:264`<br>`launcherRoutes.ts:157` | `IMPLEMENTED AND CONTRACT-MATCHED` | Atomic single-use `mpl_lr_*` rotation; reuse revokes session family with `401 REFRESH_TOKEN_REUSE_DETECTED`. |
| `POST /api/v1/client/auth/mod-token`<br>(alias `/api/v1/launcher/auth/mod-token`) | `maple_auth.rs` | `clientPlatformRoutes.ts:303`<br>`launcherRoutes.ts:242`<br>`requireLauncherAuth` + `requireFullLauncherScope` | `IMPLEMENTED AND CONTRACT-MATCHED` | Rejects `mpl_md_*` with `403 INSUFFICIENT_SCOPE`; issues 15m `mpl_md_*` (`scope: "mod"`, `scopes: ["mod:read"]`) tied to parent session. |
| `POST /api/v1/client/auth/revoke`<br>(alias `/api/v1/launcher/auth/revoke`) | `maple_auth.rs` | `clientPlatformRoutes.ts:328`<br>`launcherRoutes.ts:205` | `IMPLEMENTED AND CONTRACT-MATCHED` | Revokes by Bearer token or `refreshToken`, supports `revokeAll: true`. |
| `GET /api/v1/client/auth/sessions` | `maple_auth.rs` (`maple_sessions`) | `clientPlatformRoutes.ts:356`<br>`requireLauncherAuth` | `IMPLEMENTED AND CONTRACT-MATCHED` | Lists launcher + mod sessions with `current` boolean. |
| `DELETE /api/v1/client/auth/sessions/:sessionId` | `maple_auth.rs` (`maple_revoke_session`) | `clientPlatformRoutes.ts:375`<br>`requireLauncherAuth` + `requireFullLauncherScope` | `IMPLEMENTED AND CONTRACT-MATCHED` | Deleting parent launcher session also invalidates derived `mpl_md_*` tokens in `resolveLauncherAccessToken`. |

### 2.2 Launcher Profile, Settings, Config & Legacy Endpoints

| Endpoint / Surface | Client Caller | Website Handler & Auth | Classification | Key Compatibility Notes |
| --- | --- | --- | --- | --- |
| `GET /api/v1/launcher/me` | `maple_auth.rs` (`maple_sync_account`) | `launcherRoutes.ts:268`<br>`requireLauncherAuth` | `IMPLEMENTED BUT CONTRACT-MISMATCHED` | Returns `{ account: snapshot, snapshot }`. Website `snapshot.role` is web-panel role (`user`/`staff`/`moderator`/`admin`/`null`) and omits `rank`; Client ignores `primaryRole`/`mapleIcon` and misreads `role` (§3.1, §4.4). |
| `GET /api/v1/launcher/settings` | `maple_auth.rs:3524` (`fetch_launcher_settings_err` **unwired**) | `launcherRoutes.ts:370`<br>`requireLauncherAuth` | `PARTIALLY IMPLEMENTED` | Backend route is complete and matches `{ settings: { reduceMotion, performancePackChoice, updatedAtIso } }`, but Rust command is not registered in `lib.rs:3543-3662` and TS has no caller. |
| `PUT /api/v1/launcher/settings` | `maple_auth.rs` (`maple_sync_settings`) | `launcherRoutes.ts:396`<br>`requireLauncherAuth` + `requireFullLauncherScope` | `IMPLEMENTED AND CONTRACT-MATCHED` | Persists `{ reduceMotion, performancePackChoice }` and returns `{ ok, settings, account, snapshot }`. |
| `GET /api/v1/launcher/transactions` | `maple_auth.rs` (`maple_transactions`) | `launcherRoutes.ts:302`<br>`requireLauncherAuth` + `requireFullLauncherScope` | `IMPLEMENTED AND CONTRACT-MATCHED` | Strips `playerEmail` / `payerEmail` before response. |
| `GET /api/v1/launcher/punishments` | Website `launcherRoutes.ts:438` (no active Client UI caller) | `launcherRoutes.ts:438`<br>`requireLauncherAuth` + `requireFullLauncherScope` | `IMPLEMENTED AND CONTRACT-MATCHED` | Scoped to `minecraftUuid`. |
| `GET /api/v1/launcher/auth/discord-link-url` | `maple_auth.rs` (`maple_start_discord_link`) | `launcherRoutes.ts:460`<br>`requireLauncherAuth` + `requireFullLauncherScope` | `IMPLEMENTED AND CONTRACT-MATCHED` | Returns `409 MAPLE_ACCOUNT_LINK_REQUIRED` if unlinked; `{ authorizeUrl, url }` if linked. |
| `GET /api/v1/client/identity`<br>`GET /api/v1/client/player`<br>`GET /api/v1/client/entitlements`<br>`GET /api/v1/client/maple-plus` | Documented in `API_CONTRACT.md` (not directly called by `Maple-Client` Rust today; Client uses `/launcher/me`) | `clientPlatformRoutes.ts:412,447,494,513`<br>`requireLauncherAuth` | `IMPLEMENTED AND CONTRACT-MATCHED` *(backend spec)* | Note `/client/player` returns `role` (`'user'|'staff'|...`) without exposing `primaryRole`/`mapleIcon` top-level (only nested in `.snapshot`). |
| `GET /api/v1/client/launcher/config` | None in `Maple-Client` (Mod uses `DashboardRepository`) | `clientPlatformRoutes.ts:1150` (Public + `ETag`) | `IMPLEMENTED AND CONTRACT-MATCHED` *(backend spec)* | Advertises `supportedMinecraftVersions` (`1.8.9`–`1.21.4`) whereas `tauri.conf.json:34` & Mod target `1.21.11`. Unused by Client. |
| `GET /api/v1/players/:uuidOrUsername/profile`<br>(alias `/api/v1/client/players/:uuidOrUsername/profile`) | Public web/external lookup | `clientPlatformRoutes.ts:1293` (Public + `ETag`) | `IMPLEMENTED AND CONTRACT-MATCHED` | PII-free public profile with `primaryRole`, `secondaryRoles`, `mapleIcon`, `equippedBadge`, `maplePlus`. |

### 2.3 Cosmetics Catalog & `.bbmodel` Asset Delivery

| Endpoint / Surface | Client Caller | Website Handler & Auth | Classification | Key Compatibility Notes |
| --- | --- | --- | --- | --- |
| `GET /api/v1/client/cosmetics` | `maple_auth.rs:3464` (`fetch_cosmetics_catalog_err` **unwired**) | `clientPlatformRoutes.ts:596`<br>Optional `Bearer` (`ETag` on unauthed only) | `IMPLEMENTED BUT CONTRACT-MISMATCHED` & `PARTIALLY IMPLEMENTED` | 1) **Unwired** in `lib.rs` & `client.ts`. 2) Schema diffs: Website `StoreCosmeticDto` (`cosmeticsRepo.ts:75`) returns `previewImageUrl` instead of Client's `previewUrl`, omits `owned`, `equipped`, `rarity` on catalog items; authenticated responses omit `ETag` (`clientPlatformRoutes.ts:653`). |
| `GET /api/v1/client/cosmetics/:id/model` | `Skins.tsx:310` (`fetch`), `maple_auth.rs:3539` (**unwired**), `MapleBridgeClient.java:696` | `clientPlatformRoutes.ts:669`<br>Public if published; Bearer/cookie + ownership if unpublished | `IMPLEMENTED BUT CONTRACT-MISMATCHED` | Backend emits `ETag` + `X-Maple-Asset-Sha256`, but **no CORS headers**, WebView CSP blocks cross-origin `fetch()`, `Skins.tsx` omits Bearer auth, and `MapleBridgeClient.fetchVerifiedAsset` sends **no** `Authorization` header (fails `401` on unpublished items). |
| `GET /api/v1/client/cosmetics/:id/textures/:textureIndex` | `<img src>` / `Three.js` / `MapleBridgeClient.java` | `clientPlatformRoutes.ts:719` | `IMPLEMENTED BUT CONTRACT-MISMATCHED` | Same CSP / zero-CORS / unauthenticated `<img>` and Java fetch restriction for unpublished items; relative URLs emitted if `ASSET_CDN_URL` & `APP_URL` are unset. |
| `GET /api/v1/client/cosmetics/:id/preview` | Catalog thumbnails (intended) | `clientPlatformRoutes.ts:793` | `IMPLEMENTED BUT CONTRACT-MISMATCHED` | Served with `previewImageUrl` key (not `previewUrl`), blocked by WebView `img-src` CSP (`tauri.conf.json:27`), zero CORS headers. |
| `PATCH /api/v1/client/cosmetics/equipped`<br>`PUT /api/v1/client/cosmetics/equipped`<br>(+ `/api/v1/launcher/cosmetics/equip`) | `maple_auth.rs` (`maple_equip_cosmetic`) | `clientPlatformRoutes.ts:961,968`<br>`launcherRoutes.ts:367`<br>`requireLauncherAuth` + `requireFullLauncherScope` | `IMPLEMENTED AND CONTRACT-MATCHED` | Supports single `{ cosmeticId, equipped }` and batch `{ cosmeticIds }`. Note `Client` expects `CosmeticsRefreshResponse` (`snapshot`/`account`/`cosmetics`); Website returns `{ ok, equippedCosmetics, cosmetics }`. |
| `POST /api/v1/client/cosmetics/refresh` | `maple_auth.rs` (`maple_refresh_cosmetics`) | `clientPlatformRoutes.ts:857`<br>`requireLauncherAuth` | `IMPLEMENTED AND CONTRACT-MATCHED` | Re-reads authoritative DB inventory/grants for `minecraftUuid`; returns `{ minecraftUuid, ownedCosmetics, equippedCosmetics, ownedCosmeticIds, refreshedAtIso }`. |

### 2.4 Badges Endpoints

| Endpoint / Surface | Client Caller | Website Handler & Auth | Classification | Key Compatibility Notes |
| --- | --- | --- | --- | --- |
| `GET /api/v1/client/badges` | `BACKEND_SPEC.md` / Client badge catalog | `clientPlatformRoutes.ts:1000`<br>Optional `Bearer` | `IMPLEMENTED BUT CONTRACT-MISMATCHED` | `PlayerBadgeDto` / `BadgeCatalogDto` emit `iconAssetUrl` & `associatedPartnerId` instead of `iconUrl` & `partnerId`, and `iconAssetUrl` is a **relative** `/api/v1/badges/...` URL rejected by Client HTTPS checks. |
| `GET /api/v1/client/badges/:id/image` | Badge icon rendering | `clientPlatformRoutes.ts:976` (Public + `ETag`) | `IMPLEMENTED BUT CONTRACT-MISMATCHED` | Route works properly, but `badgesRepo.ts:203` points URLs at `/api/v1/badges/:id/image` (relative, web path) rather than `${assetBaseUrl}/api/v1/client/badges/:id/image`, and WebView CSP blocks `<img src>` to `mapleclient.net`. |
| `GET /api/v1/client/badges/equipped` | `BACKEND_SPEC.md:63` | *None* | **`MISSING`** | Route does not exist on Website (`404`). |
| `PATCH /api/v1/client/badges/equipped` | `maple_auth.rs:3843` (`maple_equip_badge`), `BACKEND_SPEC.md:64` | *None* | **`MISSING`** | Client calls `PATCH /api/v1/client/badges/equipped` (`{ badgeId: string \| null }`) and receives **`404`**. Website instead mounted `POST\|PATCH\|PUT /api/v1/client/badges/equip` (`:1097`) and `POST /api/v1/client/badges/unequip` (`:1119`), which reject `badgeId: null` unless `equipped: false` is passed. |

### 2.5 Partner Servers & Participation Endpoints

| Endpoint / Surface | Client Caller | Website Handler & Auth | Classification | Key Compatibility Notes |
| --- | --- | --- | --- | --- |
| `GET /api/v1/client/servers/partners` | `maple_auth.rs:4000` (`fetch_partner_servers_err`), `BACKEND_SPEC.md:72` | *None* (Website mounts `GET /api/v1/client/partners` at `partnerRoutes.ts:168`) | **`MISSING`** *(at expected path)* /<br>`IMPLEMENTED BUT CONTRACT-MISMATCHED` *(via `/client/partners`)* | 1) Wrong path (`/client/servers/partners` -> `404`; Website has `/client/partners`). 2) `partnerRoutes.ts:170` enforces `requireLauncherAuth` (`401` if guest), whereas Client calls with `Option<&str>`. 3) `PartnerServerDto` sends `minecraftAddress`, `category`, `discordInvite`, `isFeatured`, `partnerBadgeId` instead of Client's `address`, `tags`, `discordUrl`, `featured`, `partnerTag` — Rust drops every row with empty `address`. |
| `GET /api/v1/client/partners/progress` | Public Website / API spec | `partnerRoutes.ts:182`<br>`requireLauncherAuth` | `IMPLEMENTED AND CONTRACT-MATCHED` *(backend spec)* | Unused by `Maple-Client` today. |
| `POST /api/v1/client/partners/participation` | `maple_auth.rs:3911` (`report_partner_participation_err`), `BACKEND_SPEC.md:65` | *None* | **`MISSING`** | Launcher gets **`404`** when joining a partner server. Website only accepts HMAC-signed server-plugin telemetry on `POST /api/v1/partner/events` (`partnerRoutes.ts:96`). |
| `POST /api/v1/partner/events` | Partner Server Spigot/Paper/Velocity plugins | `partnerRoutes.ts:96`<br>HMAC-SHA256 (`X-Maple-Partner-Key`, `X-Maple-Timestamp`, `X-Maple-Signature`) | `IMPLEMENTED AND CONTRACT-MATCHED` | Authoritative server-plugin ingestion; not intended for untrusted client calls. |

### 2.6 Fabric Mod Bootstrap, Multiplayer Lookup & Mod UI Endpoints

| Endpoint / Surface | Client Caller | Website Handler & Auth | Classification | Key Compatibility Notes |
| --- | --- | --- | --- | --- |
| `GET /api/v1/client/mod/bootstrap` | `maple_auth.rs:3331` (`fetch_mod_bootstrap_with_etag_err`) -> `bridge.rs:501` | `clientPlatformRoutes.ts:1196`<br>`requireLauncherAuth` (`mpl_la_*` or `mpl_md_*`) | `IMPLEMENTED BUT CONTRACT-MISMATCHED` | 1) Website omits `ETag` & `304` handling (only sets `Cache-Control: private, max-age=15`), breaking conditional polling. 2) Omits `rank` and `role` strings (`primaryRole` is an object ignored by `WireModBootstrap`). 3) Sends `features` as `{ featureFlags: { ... }, publicFeatures: [] }` instead of flat `Record<string, boolean>` (Java `parseFeaturesMap` drops every flag). 4) Returns `equippedBadge` with `iconAssetUrl` instead of `iconUrl`, and `approvedCdnHosts` only inside `assetDelivery` (not top-level, though Rust falls back to `asset_delivery.approved_cdn_hosts`). |
| `POST /api/v1/client/mod/players/lookup`<br>(alias `POST /api/v1/mod/verified-players`) | `bridge.rs:545` -> `MapleBridgeClient.java` | `clientPlatformRoutes.ts:1260`<br>`launcherRoutes.ts:495`<br>`mpl_la_*`, `mpl_md_*`, or `maple_session` | `IMPLEMENTED BUT CONTRACT-MISMATCHED` | Batches `<= 50` UUIDs cleanly. **Critical defect:** omits `rank` & `role` strings on `players[uuid]`, returning only `primaryRole` object (`launcherRepo.ts:1752-1764`). `MapleBridgeClient.java:601` reads `strField(pObj, "rank")` (`null`), causing all other players' nametags/tab icons to degrade to `REGULAR` or `+Maple`. |
| Mod Social / Friends / DMs / Voice API | `SocialScreen.java`, `SocialData.java`, `PlannedCatalog.java` | *None* | **`MISSING`** | No backend endpoints exist; Mod UI explicitly fails closed (`"The Maple platform is not online yet"`). |
| Mod In-Game Dashboard JSON Feed | `DashboardRepository.java` (`dashboard.url`) | *None* matching `DashboardConfig` v1 | **`MISSING`** | Website has `/api/v1/client/launcher/config` + `/api/v1/client/partners`, not `DashboardConfig` (`banners`, `giveaways`, `news`, `storePromos`, `featured`, `socials`, `updates`). |
| Mod External Asset Manifest | `AssetManager.java:259` | External GitHub `tekaitu/Cirrus-Client` | `IMPLEMENTED BUT CONTRACT-MISMATCHED` | Hardcodes legacy `Cirrus-Client` raw GitHub branch URL (`cirrus-fabric-foundation`); incompatible with Maple domain/branding. |

---

## 3. Side-by-Side Contract Mismatches (Request & Response Diffs)

### 3.1 Auth Exchange & `/api/v1/launcher/me` Snapshot (`LauncherSnapshotDto` vs `WireLauncherSnapshot`)

| Field / Area | Website Emits (`launcherRepo.ts:394-464`) | Client Expects (`maple_auth.rs:565-690`, `MapleBridgeClient.java:302-327`) | Failure / Impact |
| --- | --- | --- | --- |
| Role / Rank | `role: 'user' \| 'staff' \| 'moderator' \| 'admin' \| null`, plus `primaryRole: IdentityRoleDto`, `secondaryRoles[]`, `mapleIcon` | `rank` (`"owner"`, `"development"`, etc.) and/or string `role` | Rust/Java ignore `primaryRole` and `mapleIcon`. Web-panel `'user'` fails rank lookup and drops non-staff roles (`owner`, `development`, `head`, `creator`, `partner`, `booster`) or mis-maps `'staff'` -> `PRODUCTION` even when `primaryRole` is `player` or `owner`. Unlinked players (`role: null`) lose `primaryRole` completely. |
| Badge fields | `badges: PlayerBadgeDto[]` with **`iconAssetUrl`**, **`associatedPartnerId`**, `associationType` | `WireBadge::Object` with **`iconUrl`**, **`partnerId`** | Custom badge icon URLs and partner server IDs silently deserialize as `None` in Rust and `null` in Java. |
| Badge / Role separation | `badges` contains only real player badges (`0..N`, `equipped: boolean`) | `WireLauncherSnapshot::into_snapshot` (`:668`) runs `canonical_badge_entry(self.role)` and appends synthetic role badges; `MapleBadge.fromId` classifies `creator`/`partner`/`booster` as non-rank post-name badges | Client re-injects synthetic role badges that Website migration `0025` explicitly purged! |
| Cosmetics item fields | `{ id, cosmeticId, kind, name, cosmeticName, equipped, textureUrl, modelFormat?, assetVersion?, modelUrl?, modelSha256?, textureSha256?, grantedAtIso }` | `MapleCosmeticItem`: also expects optional `description`, `rarity`, `previewUrl`, `owned`, `source`, `expiresAtIso` | Missing `previewUrl`/`description` fallback when owned item isn't joined cleanly in UI; `modelUrl`/`textureUrl` become relative `/api/v1/client/...` if `assetCdnUrl` and `appUrl` are unset/localhost. |

### 3.2 `GET /api/v1/client/mod/bootstrap`

| Field / Header | Website Emits (`clientPlatformRoutes.ts:1196-1257`) | Client Expects (`maple_auth.rs:2418-2457, 3319-3459`, `MapleBridgeClient.java:302-327`) | Failure / Impact |
| --- | --- | --- | --- |
| `ETag` / `304` | **Not emitted** (`res.setHeader('Cache-Control', 'private, max-age=15'); res.json(...)`) | Sends `If-None-Match` (`maple_auth.rs:3337`) and expects `304 Not Modified` | Every bridge poll downloads and reparses the full bootstrap JSON instead of receiving `304`. |
| `rank` / `role` | **Omitted**; emits `primaryRole` object + `mapleIcon` object (`:1218-1220`) | `rank: Option<String>`, `role: Option<String>` (`maple_auth.rs:2438-2440`) | Launcher bridge passes `rank: "regular"` (or `"maple_plus"`) to Fabric Mod, **erasing `owner`/`admin`/`development`/`head`/`moderation`/`production`/`creator`/`partner`/`booster` in-game**. |
| `maplePlus` | Object `{ active, indicator, colorHex, grantsAdminPermissions, tier, planId, expiresAtIso }` (`:1221-1229`) | Rust `WireMaplePlusField` handles bool OR object (`:2404`); Java `MapleBridgeClient.java:306` checks `boolField(root, "maplePlus") \|\| boolField(root, "maplePlusActive")` | Works through Rust bridge only if Rust converts object -> boolean (`bridge.rs`), fails if Java hits Website JSON directly because `JsonObject.isJsonPrimitive()` is `false`. |
| `features` | `{ featureFlags: Record<string, { enabled, isBeta, kind }>, publicFeatures: [...] }` (`featureFlagsRepo.ts`) | `features: HashMap<String, Value>` checking `v.as_bool()` (`maple_auth.rs:3420`) and `MapleBridgeClient.parseFeaturesMap` checking `entry.getValue().isJsonPrimitive() && isBoolean()` (`:813`) | **100% of feature flags are silently dropped** on both Rust and Java because `featureFlags` is a nested object, not a top-level boolean map. |
| `equippedBadge` / `badges` | `iconAssetUrl`, `associatedPartnerId` | `iconUrl`, `partnerId` | Badge image URL and partner ID stripped to `null`. |

### 3.3 `POST /api/v1/client/mod/players/lookup` (and `/api/v1/mod/verified-players`)

| Field | Website Emits (`launcherRepo.ts:1752-1764`) | Client Expects (`MapleBridgeClient.java:587-616`, `BACKEND_SPEC.md:83`) | Failure / Impact |
| --- | --- | --- | --- |
| `rank` / `role` | **Omitted** (only emits `primaryRole`, `secondaryRoles`, `mapleIcon`) | `strField(pObj, "rank")` (`MapleBridgeClient.java:601`) and `role` | **Severe visual bug:** All other Maple players in multiplayer lose their Primary Role leaf and display as Regular (`#DF4D0E`) or `+Maple`. |
| `badges` / `equippedBadge` | `iconAssetUrl`, `associatedPartnerId` | `iconUrl`, `partnerId` | Remote players' equipped custom badge icons fail to resolve `iconUrl`. |

### 3.4 `GET /api/v1/client/cosmetics`

| Field | Website Emits (`clientPlatformRoutes.ts:596-666`, `cosmeticsRepo.ts:75-108`) | Client Expects (`maple_auth.rs:2379-2388`, `BACKEND_SPEC.md:88`) | Failure / Impact |
| --- | --- | --- | --- |
| `ETag` (authenticated) | Emits `ETag` **only** when `!auth` (`:630`); omits `ETag` when `auth` is present (`:653`) | `fetch_cosmetics_catalog_err` sends `If-None-Match` **with** Bearer token (`:3474-3477`) | Conditional `304 Not Modified` caching never triggers for signed-in users. |
| `catalog[]` field names | **`previewImageUrl`**, `priceShards`, `priceUsdCents`, `bbmodel`, `bbmodelFilename`, `cubeCount`, `textureCount` | `MapleCosmeticItem`: expects **`previewUrl`**, `owned`, `equipped`, `rarity`, `source` | Catalog items lack `previewUrl` (parsed as `None`) and `owned`/`equipped` booleans; Website also ships full embedded `bbmodel` JSON inside every catalog item, bloating the catalog response instead of relying purely on `modelUrl`. |
| `ownedCosmetics` / `catalogCosmetics` key | Top-level keys `catalog`, `ownedCosmetics`, `equippedCosmetics`, `bundles` | `WireCosmeticsCatalogResponse` accepts `catalog_cosmetics` with `alias = "catalog"` (`:2386`) | `catalog` alias works, `ownedCosmetics` / `equippedCosmetics` match, but catalog items lack `previewUrl`. |

### 3.5 `GET / PATCH / POST /api/v1/client/badges/*`

| Operation | Website Endpoint & Shape | Client Endpoint & Shape (`maple_auth.rs:3843-3885`, `BACKEND_SPEC.md:63-64`) | Failure / Impact |
| --- | --- | --- | --- |
| Get equipped badge | *Not implemented* | `GET /api/v1/client/badges/equipped` -> `{ badgeId, badge }` | **`404 Not Found`** |
| Equip / Unequip badge | `POST\|PATCH\|PUT /api/v1/client/badges/equip` (`{ badgeId, equipped? }`) -> `{ ok, equippedBadge, playerBadges }`<br>`POST /api/v1/client/badges/unequip` -> `{ ok, equippedBadge: null, playerBadges }` | `PATCH /api/v1/client/badges/equipped` (`{ badgeId: string \| null }`) -> expects `{ snapshot \| account }` or `{ badges, equippedBadgeId }` | **`404 Not Found`** on equip/unequip from Launcher! Even if path matched, Website sends `playerBadges` & `equippedBadge`, whereas Rust expects `badges` & `equippedBadgeId` (or `snapshot`/`account`). |
| Badge image URL | `badgesRepo.ts:203`: `/api/v1/badges/${id}/image?v=...` | Must be `https://<host>/api/v1/client/badges/${id}/image?v=...` (`sanitize_https_url` / `safeHttpsIconUrl`) | Relative path fails `Url::parse` in Rust and `https:` check in TS/Java -> badge icons never display. |

### 3.6 `GET /api/v1/client/servers/partners` & `POST /api/v1/client/partners/participation`

| Operation | Website Endpoint & Shape (`partnerRoutes.ts:168`, `partnersRepo.ts:18`) | Client Endpoint & Shape (`maple_auth.rs:3898-4045`, `BACKEND_SPEC.md:65,72`) | Failure / Impact |
| --- | --- | --- | --- |
| List partner servers | `GET /api/v1/client/partners` (strict `requireLauncherAuth`) returning `{ servers: [{ id, slug, name, logoUrl, description, minecraftAddress, category, websiteUrl, discordInvite, status, isFeatured, displayPriority, partnerBadgeId, partnerBadgeName, badgePolicy, badgeMinVisits, revokeBadgeWhenInactive }] }` | `GET /api/v1/client/servers/partners` (optional auth) returning `{ servers: [{ id, name, address \| ip \| host, description, logoUrl \| iconUrl, bannerUrl, tags, websiteUrl, discordUrl, featured, partnerTag }] }` | **`404`** at `/client/servers/partners`; **`401`** if unauthenticated; and if called at `/client/partners`, **`minecraftAddress` != `address|ip|host`** causes `maple_auth.rs:4023` (`!valid_address(&item.address)`) to discard **100% of partner servers**! Also `discordInvite` != `discordUrl`, `isFeatured` != `featured`, `category` != `tags[]`. |
| Report participation | *Not implemented* (`POST /api/v1/partner/events` is plugin HMAC only) | `POST /api/v1/client/partners/participation` with `{ partnerIdOrAddress }` | **`404 Not Found`** whenever user joins a partner server from Launcher. |

---

## 4. Deep Dive on the Five Reported Blockers

### Blocker 1: WebView CSP, Missing Website CORS, and Asset Auth Restrictions

**Root Causes Verified:**
1. **Restrictive Tauri WebView CSP (`src-tauri/tauri.conf.json:27`):**
   ```text
   default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://cdn.modrinth.com https://*.forgecdn.net; connect-src 'self' ipc: http://ipc.localhost
   ```
   - Blocks `<img>` loads from `https://mapleclient.net`, `https://cdn.mapleclient.net`, `https://mc-heads.net`, and `https://textures.minecraft.net`.
   - Blocks `fetch()` in `src/pages/Skins.tsx:310` (`void fetch(url)`) to download `.bbmodel` JSON for Three.js previews.
2. **Zero CORS Headers on `Maple-Website` (`server/app.ts`):**
   - `Maple-Website` has no `cors` middleware and emits no `Access-Control-Allow-Origin` / `Access-Control-Allow-Headers: Authorization` headers anywhere in `server/`. Even if Tauri CSP allows `connect-src`, cross-origin WebView `fetch()` calls from `tauri://localhost` or `http://tauri.localhost` to `https://mapleclient.net/api/v1/client/cosmetics/:id/model` will fail Chromium/WebView2 CORS preflight & response checks.
3. **Auth Header Missing on Browser/WebView & Mod Asset Fetches:**
   - Website `authorizeCosmeticAssetAccess` (`clientPlatformRoutes.ts:532-593`) allows anonymous GETs when `isPublished === true`, **but strictly requires `Authorization: Bearer mpl_la_*|mpl_md_*` or `maple_session` cookie + ownership/staff** for unpublished cosmetics (`401 UNAUTHORIZED` / `403 ASSET_OWNERSHIP_REQUIRED`).
   - `Skins.tsx:310` executes unauthenticated `fetch(url)`, and `<img src>` tags cannot attach `Authorization: Bearer` headers — breaking unpublished / QA cosmetic previews.
   - `MapleBridgeClient.java:736-742` (`fetchVerifiedAssetInternal`) likewise sends **no `Authorization` header**, so unpublished cosmetics granted to QA/testers fail with `HTTP 401` in-game.
4. **Rust Verified Asset Downloader Unwired:**
   - `maple_auth.rs:3539` (`fetch_verified_cosmetic_asset_err`) already performs approved-host validation, `Authorization: Bearer`, `If-None-Match` (`304`), `X-Maple-Asset-Sha256` verification, and size caps, **but is never exposed as a `#[tauri::command]` in `lib.rs`**.
5. **Relative / Mis-Routed Image URLs on Website:**
   - `badgesRepo.ts:203` produces `/api/v1/badges/<id>/image?v=...` (relative URL, missing `assetBaseUrl` host, pointing to web route `/api/v1/badges/*` instead of `/api/v1/client/badges/*`). Client's HTTPS sanitizers drop relative URLs.
   - `cosmeticAssets.ts:59-67,108` falls back to `assetBaseUrl = ''` if neither `ASSET_CDN_URL` nor `APP_URL` is configured, emitting relative `/api/v1/client/cosmetics/...` URLs.

**Security Note:** Opening WebView `connect-src`/`img-src` blindly is unnecessary if cosmetic `.bbmodel`/textures/previews/badges are proxied through a verified Tauri command (`fetch_verified_cosmetic_asset_err`) invoking native Rust HTTP (bypassing CORS & CSP while enforcing `approvedCdnHosts` + `Authorization: Bearer` + SHA-256 verification). If WebView direct `<img>` loading is kept for public skin/badge/cosmetic URLs, `tauri.conf.json` must allow only explicit `https://` hosts (`mapleclient.net`, `*.mapleclient.net`, `mc-heads.net`, `textures.minecraft.net`), and Website should serve CORS `Access-Control-Allow-Origin: *` strictly on public read-only GET asset endpoints (not credentialed cookie routes).

---

### Blocker 2: Partner Server Participation Endpoint & Schema Mismatches

**Root Causes Verified:**
1. **`POST /api/v1/client/partners/participation` is `MISSING`:** `maple_auth.rs:3911` sends `{ partnerIdOrAddress }` authenticated with `Bearer mpl_la_*`. No route exists in `partnerRoutes.ts` or `clientPlatformRoutes.ts` -> `404`.
2. **Design Tension with Anti-Spoofing (`partnerRoutes.ts:96`):** Website's existing badge-granting path (`POST /api/v1/partner/events`) requires a Partner Server plugin HMAC-SHA256 signature (`X-Maple-Partner-Key`, `X-Maple-Timestamp`, `X-Maple-Signature`) so players cannot forge partner visits via raw HTTP calls. A Launcher-submitted `POST /api/v1/client/partners/participation` **cannot** directly grant playtime-gated or plugin-verified badges (`first_join` / `min_visits` / `cumulative` playtime campaigns) unless Website distinguishes between *telemetry join intent* (audit/redirect tracking, returning `{ accepted: true, granted: false, verificationSource: 'server_plugin', badgeGranted: null }`) vs plugin-verified grants, OR limits instant client-side badge unlocks to explicit opt-in servers without plugin integrations.
3. **Catalog Route Path, Auth, and Schema Mismatch (`partnerRoutes.ts:168` vs `maple_auth.rs:3936-4025`):**
   - Client requests `GET /api/v1/client/servers/partners` with optional token. Website serves `GET /api/v1/client/partners` with mandatory `requireLauncherAuth` (`401`).
   - Website omits `address` (uses `minecraftAddress`), omits `featured` (uses `isFeatured`), omits `discordUrl` (uses `discordInvite`), omits `tags` (uses single `category` string), and omits `bannerUrl`/`partnerTag`. Because `maple_auth.rs:4023` enforces `!crate::servers::valid_address(&item.address)`, **every single Website partner server is filtered out**.

---

### Blocker 3: Client Cosmetics & Launcher Settings GET Commands & Badge Routes Unwired/Mismatched

**Root Causes Verified:**
1. **Unwired Rust Commands in `Maple-Client`:**
   - `maple_auth.rs:3464` defines `fetch_cosmetics_catalog_err` (`GET /api/v1/client/cosmetics` with `If-None-Match`),
   - `maple_auth.rs:3524` defines `fetch_launcher_settings_err` (`GET /api/v1/launcher/settings`),
   - `maple_auth.rs:3539` defines `fetch_verified_cosmetic_asset_err` (`GET` model/texture with SHA-256 verification).
   - **None of these three functions have `#[tauri::command]` wrappers registered in `src-tauri/src/lib.rs:3543-3662`**, nor wrappers in `src/api/client.ts`. Consequently, the React UI never calls `GET /api/v1/client/cosmetics` or `GET /api/v1/launcher/settings` directly — it relies only on `maple_refresh_cosmetics` (`POST /api/v1/client/cosmetics/refresh`) / `maple_sync_account` (`GET /api/v1/launcher/me`), and `Skins.tsx` misses full catalog fields (`previewUrl`, `rarity`, `description`).
2. **Badge Equip / Fetch Path Mismatch:**
   - `maple_auth.rs:3843` calls `PATCH /api/v1/client/badges/equipped` (`{ badgeId: clean_id }`), and `BACKEND_SPEC.md:63` documents `GET /api/v1/client/badges/equipped`.
   - `clientPlatformRoutes.ts:1097-1147` implements `POST|PATCH|PUT /api/v1/client/badges/equip` and `POST /api/v1/client/badges/unequip`, and **does not register `/api/v1/client/badges/equipped` at all** -> `404`.

---

### Blocker 4: Rank, Accent Color & Badge Normalization Differences

#### 4.1 Three-Way Color & ID Drift (Website vs Client Code vs Client Docs)

| Role ID | Website Authoritative (`shared/mapleIcons.ts:67-152`) | Client Code (`MapleRank.java:13-22` / `maple_auth.rs`) | Client Docs (`PLATFORM_INTEGRATION.md:75-84`) | Notes |
| --- | --- | --- | --- | --- |
| `owner` / `manager` / `admin` | `#EF4444` (Red, shared `Administration` PNG) | `admin` `#B70000` (Dark Red) | `admin` `#DC2626` | 3 different reds; `owner`/`manager` map to `admin` in Java/TS |
| `development` | `#3B82F6` (Blue) | `#617AEB` (Periwinkle) | `#2563EB` | Typo `"developement"` in PNG asset filename handled in Java `:86` |
| `head` | `#EAB308` (Yellow) | `#E3DF74` (Pale Yellow) | `#9333EA` (Purple!) | Docs diverge completely |
| `moderation` | `#06B6D4` (Cyan) | `#73E6CF` (Mint) | `#16A34A` (Green!) | Docs diverge completely |
| `production` | `#22C55E` (Green) | `#5EF072` (Neon Green) | `#0D9488` (Teal) | `staff` / `maple_team` collapse to `production` on Client |
| `creator` | `#A855F7` (Purple) | `#8F5BBD` (Muted Purple) | `#F97316` (Orange!) | Docs diverge completely |
| `partner` | `#D946EF` (Magenta) | `#7A00B6` (Deep Violet) | `#EC4899` (Pink) | Incompatible hexes |
| `booster` | `#EC4899` (Pink) | `#FF74DC` (Hot Pink) | `#A855F7` (Purple) | Incompatible hexes |
| `maple_plus` (`+Maple`) | `#EAB308` (Gold) | `#956D00` (Dark Amber) | `#956D00` | Visual contrast mismatch |
| `player` / `regular` | `#F4F4F5` (Silver) | `regular` `#DF4D0E` (Orange) | `regular` `#6366F1` (Indigo!) | Website uses `player` (`Silver`); Client uses `regular` (`Orange`) |

*(Note: `src/core/maplePlatform.ts` in the Launcher React app uses `#EF4444`, `#3B82F6`, `#22C55E`, `#A855F7` for `owner`/`developer`/`maple_team`/`creator_partner`, creating a fourth partial variant inside the same Client repo.)*

#### 4.2 Authoritative Field Name Drift (`primaryRole` / `mapleIcon` vs `role` / `rank`)

- Website (`rolesRepo.ts`, `launcherRepo.ts:447-449`, `clientPlatformRoutes.ts:1218-1220`, `launcherRepo.ts:1756-1758`) computes authoritative identity in:
  - `primaryRole: { id, slug, name, iconColorHex, iconColorName, iconAssetPath, iconAssetUrl, isStaffRole, ... }`
  - `mapleIcon: { permanent: true, unequippable: true, source: 'primary_role' | 'maple_plus' | 'default', roleId, roleName, colorHex, iconAssetPath, iconAssetUrl }`
  - Meanwhile, `snapshot.role` holds `maple_users.role` (`'user' | 'staff' | 'moderator' | 'admin' | null`), which is the **Website Admin/Support panel permission**, **not** the player's Maple Primary Role!
- Client (`WireLauncherSnapshot`, `WireModBootstrap`, `MapleBridgeClient.java`):
  - **Never reads `primaryRole` or `mapleIcon`.**
  - On `/launcher/me`: reads `snapshot.role`, causing:
    - Web-panel `'user'` -> unrecognized -> falls back to `REGULAR` or `MAPLE_PLUS` even if `primaryRole` is `creator`, `partner`, `booster`, `head`, `development`, or `owner`!
    - Web-panel `'staff'` -> mapped to `PRODUCTION` even if `primaryRole` is `development`, `head`, or `player`!
    - Unlinked MC accounts (`linkedRow === null`, `role: null`) -> lose assigned `primaryRole`!
  - On `/mod/bootstrap` & `/mod/players/lookup`: Website **omits both `rank` and `role`** (`clientPlatformRoutes.ts:1212-1252`, `launcherRepo.ts:1752-1764`). `MapleBridgeClient.java:317-320` and `:601` read `rank` / `role` (`null`), stripping **all** players' Primary Roles in-game.

#### 4.3 Ranks / Roles Leaking Into Player Badges on Client

- On Website (`rolesRepo.ts` + `badgesRepo.ts` + migration `0025`): Primary Roles, Maple Icons, `+Maple`, and Player Badges are strictly disjoint; `LEGACY_SYNTHETIC_ROLE_BADGE_IDS` (`owner`, `manager`, `admin`, `developer`, `maple_team`, `creator_partner`, `server_partner`, `maple_plus`) were purged from `maple_badge_catalog`.
- On Client (`maple_auth.rs:668-674` & `MapleBadge.java:127-139`):
  - `WireLauncherSnapshot::into_snapshot` synthesizes a `MapleBadgeInfo` from `self.role` via `canonical_badge_entry(r)` and injects it into `badge_details`.
  - `MapleBadge.fromId` (`MapleBadge.java:127-135`) classifies `creator` / `creator_partner` / `partner` / `server_partner` as `Category.PARTNER` and `booster` as `Category.EARNED`. Because `MapleBadge.isRankOnly()` (`:94-96`) only excludes `Category.ROLE` and `Category.SUBSCRIPTION`, **`creator`, `partner`, and `booster` Primary Roles leak into `equippedBadge` as post-name badges!**

---

### Blocker 5: Mod UI Features Expecting Backend Endpoints

Inspection of all `fabric-mod/src/{client,core}` files confirms four Mod UI integrations with backend/external dependencies:

| Mod UI Feature | Source Files | Current Runtime Behavior | Backend Compatibility Status |
| --- | --- | --- | --- |
| **Social / Friends / DMs / Voice** | `SocialScreen.java:37-65`, `SocialData.java`, `PlannedCatalog.java:51-53`, `FriendsListMod.java` | Safely fails closed: `SocialData.friends()` returns empty, renders `"The Maple platform is not online yet"` banner + planned features list (`private_chats`, `voice_chat`, `proximity_voice`). **Makes zero failing network calls.** | `MISSING` — Website intentionally has no friends, presence, DM, or voice endpoints. |
| **Mod Home Dashboard Feed** | `DashboardRepository.java:20-70`, `DashboardConfig.java`, `MapleDashboard.java`, `MapleDashboardScreen.java` | Loads bundled `default-dashboard.json`; only performs HTTP GET if `dashboard.url` / `-Dmaple.dashboard.url` is configured. Expects v1 JSON schema (`store`, `partners`, `advertised`, `banners`, `discord`, `giveaways`, `news`, `storePromos`, `featured`, `socials`, `updates`). | `MISSING` *(exact schema)* — Website serves `/api/v1/client/launcher/config` + `/api/v1/client/partners` with different schemas; no `DashboardConfig`-formatted endpoint exists. |
| **In-Game Wardrobe & 3D Cosmetics** | `WardrobeScreen.java:186-235`, `MapleCosmeticManager.java`, `MapleBridgeClient.java:696-765` | Reads `mapleState.cosmetics()` populated via Launcher Bridge `/v1/session` (`mod/bootstrap`), then calls `MapleBridgeClient.fetchVerifiedAsset` directly to Website `modelUrl` / `textureUrl` **without `Authorization` headers**. Validates HTTPS, `approvedCdnHosts`, SHA-256, and 4–8 MiB limit. | `IMPLEMENTED BUT CONTRACT-MISMATCHED` — Works for published cosmetics **only if** `APP_URL`/`ASSET_CDN_URL` produce valid `https://` URLs; fails `401` on unpublished/owned QA cosmetics because `fetchVerifiedAsset` sends no Bearer token; Wardrobe has no in-game equip mutation (intentionally Launcher/Web-only). |
| **Mod External Asset Manifest (`Cirrus-Client` Legacy URL)** | `AssetManager.java:259-263` | `isTrustedUri` restricts external UI asset downloads to `https://raw.githubusercontent.com/tekaitu/Cirrus-Client/codex/cirrus-fabric-foundation/assets/cirrus-client/v1/`. Falls back to bundled classpath assets if offline/404. | `IMPLEMENTED BUT CONTRACT-MISMATCHED` — Legacy `Cirrus-Client` repo/branch reference remains in trusted URI prefix instead of `mapleclient.net` / CDN. |

*(Minor version metadata note: `MapleDashboardScreen.java` & `tauri.conf.json:34-35` target Minecraft `1.21.11`, whereas `clientPlatformRoutes.ts:1160-1171` lists `supportedMinecraftVersions` up to `1.21.4`.)*

---

## 5. Business Rules Compliance Verification

| Business Rule | Website Status | Client Status | Verdict & Gaps |
| --- | --- | --- | --- |
| **1. `+Maple` NEVER overrides Primary Role** | **COMPLIANT** (`shared/mapleIcons.ts:171-206`, `rolesRepo.ts:219-244,808`). Non-`player` Primary Roles always govern `mapleIcon`; `+Maple` Gold (`#EAB308`) only activates when `primaryRole.id === 'player'`; `assignPrimaryRole` explicitly rejects `'maple_plus'` (`400 MAPLE_PLUS_NOT_A_ROLE`). | **PARTIALLY VIOLATED** (`MapleRank.java:74-114`, `MapleBridgeClient.java:317,601`). Code prioritizes `rawRole` over `maplePlusActive`, **but** because Website emits `primaryRole` (which Client ignores) and omits `rank`/`role` on `/mod/bootstrap` and `/mod/players/lookup`, `MapleRank.fromWire` receives `null` `rawRole` and promotes `+Maple` over players' actual Primary Roles (`creator`, `partner`, `booster`, `admin`, `development`, etc.). | **Broken in integration** due to `primaryRole` vs `rank`/`role` wire mismatch. |
| **2. Badges strictly separate from Ranks / Maple Icons** | **COMPLIANT** (`shared/mapleIcons.ts:16-44,282-292`, `badgesRepo.ts:355-373`, migration `0025`). Allowed categories are strictly `partner`, `event`, `special`, `creator`, `community`, `purchasable`, `earned`. Official Maple Icon filenames and SVG data URIs are blocked as badge images; synthetic role badges were purged. | **VIOLATED** (`maple_auth.rs:668-674`, `MapleBadge.java:127-139`). Rust `into_snapshot` synthesizes role badges from `self.role`; Java `MapleBadge.fromId` exposes `creator`, `creator_partner`, `partner`, `server_partner`, and `booster` as equippable non-rank badges (`isRankOnly() == false`). | Client must remove synthetic `canonical_badge_entry(role)` injection and classify `creator`/`partner`/`booster` as rank-only or reject them from `MapleBadge`. |
| **3. Players own multiple Badges, equip at most ONE** | **COMPLIANT** (`badgesRepo.ts:813-924`). `equipBadgeForMinecraftUuid` / `unequipBadgeForMinecraftUuid` clear all `equipped = 1` rows and set at most one inside `db.transaction(...)`; `badgesRepo.ts:703` enforces unique active ownership and published/non-archived checks. | **COMPLIANT IN STRUCTURE, BROKEN ON WIRE** (`maple_auth.rs:676,3843`, `MaplePlatformState.java:138`). Client enforces `0..1` equipped badge locally, but `PATCH /api/v1/client/badges/equipped` returns `404` on Website. | Add compatible `/client/badges/equipped` GET/PATCH routes & fields. |
| **4. No placeholder Badges; manual admin-uploaded Badges only** | **COMPLIANT** (`shared/mapleIcons.ts:357-466`, `badgesRepo.ts`, migration `0025`). Catalog starts at 0 rows; creation requires uploaded raster image (`PNG`/`WEBP`/`JPEG`/`GIF`, <= 2 MB, magic-byte checked), partner/event association, and publish workflow. | **COMPLIANT** in `MapleBridgeClient` (no hardcoded fake catalog), except for `MapleBadge.fromId` role-badge fallback mentioned above. | Remove legacy `MapleBadge.fromId` hardcoded role entries. |
| **5. Tebex remains source of truth for paid entitlements; no Shards expansion** | **COMPLIANT** (`tebexRoutes.ts`, `entitlementsRepo.ts`, `staffAndSupportRoutes.ts` `409 PAID_ENTITLEMENT_PROTECTED`). No new Shards functionality added; Tebex purchases bind to `minecraftUuid` with webhook signature verification. | **COMPLIANT** — Client treats backend as sole authority for `maplePlus`, cosmetics, and badges. | Compliant on both sides. |
| **6. Server-side Mojang Minecraft UUID authority** | **COMPLIANT** (`launcherRepo.ts:467-515`, `minecraftOAuth.ts`). `/client/auth/exchange` verifies `minecraftAccessToken` directly with Mojang Services (`entitlements/mcstore` + `minecraft/profile`), rejects non-owners (`403`), and never accepts client-supplied UUIDs. | **COMPLIANT** — Client sends Mojang token or PKCE code only; bridge loops back verified UUIDs. | Compliant on both sides. |

---

## 6. Prioritized Remediation & Compatibility Rollout Plan

To restore full Website <-> Launcher <-> Fabric Mod compatibility **without breaking existing callers during rollout**, apply additive backwards-compatible aliases on Website first (`P0`), followed by Client wiring & normalization fixes (`P1`), then cleanup (`P2`).

### P0 — Critical Integration Unblockers (Required for Functional End-to-End Flow)

#### P0.1 Fix Rank, Role & Badge Serialization on Website (`Maple-Website`)
- **Files:** `server/services/launcherRepo.ts`, `server/routes/clientPlatformRoutes.ts`, `server/services/badgesRepo.ts`
- **Changes (Additive / Non-Breaking):**
  1. In `getLauncherSnapshot`, `GET /api/v1/client/mod/bootstrap`, and `lookupVerifiedPlayersForMod`:
     - Keep `primaryRole`, `secondaryRoles`, and `mapleIcon` intact.
     - Add canonical string **`rank: identityPresentation.primaryRole.id`** (e.g. `'owner'`, `'admin'`, `'development'`, `'head'`, `'moderation'`, `'production'`, `'creator'`, `'partner'`, `'booster'`, `'player'`), so `MapleRank.fromWire` never loses non-staff or unlinked Primary Roles and `+Maple` never overrides `primaryRole`.
     - Ensure `role` in Launcher/Mod client snapshots also reflects `primaryRole.id` (or keep `adminPanelRole` separate) so Client fallback `rawRole` never mis-maps web `'staff'` -> `'production'` or `'user'` -> `'regular'`.
  2. In `GET /api/v1/client/mod/bootstrap`:
     - Use `sendJsonWithEtag(req, res, payload, 'private, max-age=15')` so `If-None-Match` returns `304 Not Modified`.
     - Include top-level `approvedCdnHosts` alongside `assetDelivery.approvedCdnHosts`, `equippedBadgeId: snapshot.equippedBadge?.id ?? null`, and a flattened boolean map on `features` (or `featureFlagsBool: Record<string, boolean>`) while preserving `featureFlags`/`publicFeatures` if needed by other consumers (note: verify Client `WireModBootstrap.features` `HashMap<String, Value>` reads booleans directly at top level).
  3. In `badgesRepo.ts` (`mapBadgeCatalogRow` & `resolveBadgesForMinecraftUuid`):
     - Accept `assetBaseUrl` when formatting `iconAssetUrl` / `previewImageUrl` and target `/api/v1/client/badges/${encodeURIComponent(id)}/image?v=...` so Client HTTPS sanitizers keep badge icons.
     - Include additive aliases **`iconUrl: resolvedImageUrl`** and **`partnerId: row.associated_partner_id ?? null`** on `PlayerBadgeDto` / `BadgeCatalogDto`.

#### P0.2 Add Missing Badge Equip/Fetch Endpoints (`Maple-Website`)
- **File:** `server/routes/clientPlatformRoutes.ts`
- **Changes:**
  - Add `GET /api/v1/client/badges/equipped` (`requireLauncherAuth`) returning `{ badgeId: equippedBadge?.id ?? null, badge: equippedBadge, equippedBadge, playerBadges, badges: playerBadges }`.
  - Add `PATCH /api/v1/client/badges/equipped` (`requireLauncherAuth` + `requireFullLauncherScope`) accepting `{ badgeId: string | null }` (unequipping when `badgeId === null || badgeId === ''`, equipping atomically otherwise) and returning `{ ok: true, badgeId, badge, equippedBadge, equippedBadgeId: badgeId, badges: playerBadges, playerBadges }` (or full `snapshot`). Keep `/client/badges/equip` and `/client/badges/unequip` intact as aliases.

#### P0.3 Align Partner Server Catalog & Participation Endpoints (`Maple-Website` + `Maple-Client`)
- **Files (`Maple-Website`):** `server/routes/partnerRoutes.ts`, `server/services/partnersRepo.ts`
- **Changes:**
  1. Register `GET /api/v1/client/servers/partners` (making Launcher auth **optional** via `resolveLauncherAccessToken`, identical to `/api/v1/client/cosmetics`, with `ETag` caching when unauthenticated) alongside existing `/api/v1/client/partners`.
  2. Emit Client-expected aliases on client-facing server DTOs (keeping existing keys for Web UI):
     - `address: server.minecraftAddress`
     - `featured: server.isFeatured`
     - `discordUrl: server.discordInvite`
     - `tags: server.category ? [server.category] : []`
     - `iconUrl: server.logoUrl`, `bannerUrl: null`, `partnerTag: server.partnerBadgeName ?? null`, `rewardBadgeId: server.partnerBadgeId`
     - Ensure `logoUrl`, `websiteUrl`, `discordUrl` are absolute `https://` when present.
  3. Register `POST /api/v1/client/partners/participation` (`requireLauncherAuth` + `requireFullLauncherScope`):
     - Resolve `partnerIdOrAddress` (or `partnerId` / `serverAddress`) against published `partner_servers` (`id`, `slug`, or normalized `minecraft_address`).
     - **Preserve security invariant:** Do **not** blindly auto-grant plugin-verified or playtime-gated badges from a Launcher join claim. Record audited client join telemetry if desired and return `{ ok: true, accepted: true, granted: false, alreadyOwned, verificationSource: 'server_plugin', badgeGranted: null, message: 'Server participation verified via partner server plugin.' }` + `snapshot`, or apply server-side rules only where explicitly configured for client-only servers.

#### P0.4 Fix Asset Delivery Across WebView CSP, CORS, Auth & Rust Proxy (`Maple-Website` + `Maple-Client`)
- **Files (`Maple-Website`):** `server/app.ts` / `server/routes/clientPlatformRoutes.ts`, `server/services/cosmeticAssets.ts`, `server/config/env.ts`
  - Ensure production/staging `APP_URL` or `ASSET_CDN_URL` is always populated so `resolveAssetBaseUrl` emits full `https://` URLs (never bare `/api/v1/...` paths in client APIs).
  - Add narrow CORS headers (`Access-Control-Allow-Origin: *`, `Access-Control-Allow-Methods: GET, OPTIONS`, `Access-Control-Allow-Headers: Authorization, If-None-Match`, `Access-Control-Expose-Headers: ETag, X-Maple-Asset-Sha256, X-Maple-Asset-Version`) on public-capable asset routes (`/api/v1/client/cosmetics/:id/{model,textures/:textureIndex,preview}`, `/api/v1/client/badges/:id/image`) if WebView direct fetches are used.
- **Files (`Maple-Client`):**
  1. Expose `fetch_verified_cosmetic_asset_err` as a `#[tauri::command]` in `src-tauri/src/lib.rs` (passing active `session.access_token` as Bearer auth + `approved_cdn_hosts` + SHA-256 verification) and route `Skins.tsx` `.bbmodel` / texture loading through it instead of direct WebView `fetch(url)` (`Skins.tsx:310`) — eliminating both CORS issues and unauthenticated `401` failures on unpublished QA cosmetics.
  2. Update `src-tauri/tauri.conf.json:27` CSP (`img-src` / `connect-src`) to allow `https://mapleclient.net`, `https://*.mapleclient.net`, `https://mc-heads.net`, `https://textures.minecraft.net` (or serve binary/data blobs via Tauri asset protocol / IPC).
  3. Update `MapleBridgeClient.java:736` (and `bridge.rs` asset proxy or `/v1/session` bearer forwarding) if Mod needs to preview unpublished QA cosmetics, or restrict unpublished cosmetic tests to authenticated Tauri proxy.

---

### P1 — End-to-End Completeness & Normalization Alignment

1. **Wire Remaining Rust Commands (`Maple-Client`):**
   - Expose `fetch_cosmetics_catalog_err` and `fetch_launcher_settings_err` in `src-tauri/src/lib.rs:3543-3662` and `src/api/client.ts`.
   - On `Maple-Website` (`clientPlatformRoutes.ts:596-666` & `cosmeticsRepo.ts:75`), add `ETag` support to authenticated `GET /api/v1/client/cosmetics`, and include additive `previewUrl: previewImageUrl` + `owned` / `equipped` booleans on `catalog[]` items (without forcing full inline `bbmodel` blobs into summary catalog items if payload size becomes large).
2. **Unify Canonical Rank Colors & Stop Client Badge Injection (`Maple-Client` + `Maple-Website`):**
   - Adopt `shared/mapleIcons.ts` (`#EF4444`, `#3B82F6`, `#EAB308`, `#06B6D4`, `#22C55E`, `#A855F7`, `#D946EF`, `#EC4899`, `#F4F4F5`, `+Maple #EAB308`) as the **single source of truth** across `MapleRank.java`, `src/core/maplePlatform.ts`, and `docs/PLATFORM_INTEGRATION.md`.
   - Remove `canonical_badge_entry(r)` synthetic role-badge injection in `maple_auth.rs:668-674` and reclassify `creator`, `creator_partner`, `partner`, `server_partner`, `booster` as rank-only (or remove from `MapleBadge.fromId`) in `MapleBadge.java:127-139`.
   - Parse `primaryRole`, `mapleIcon`, and `features.featureFlags` properly in `maple_auth.rs` & `MapleBridgeClient.java`.

---

### P2 — Cleanup & Deferred Mod UI Integrations

1. **Remove Legacy `Cirrus-Client` URL (`Maple-Client`):** Update `AssetManager.java:259-263` `isTrustedUri` prefix from `tekaitu/Cirrus-Client/codex/cirrus-fabric-foundation/...` to official Maple asset hosting (`mapleclient.net` / `cdn.mapleclient.net`).
2. **Minecraft Version Metadata Alignment (`Maple-Website`):** Confirm whether `1.21.11` (targeted by `Maple-Client` `tauri.conf.json:34` & `MapleDashboardScreen.java`) should be added to `supportedMinecraftVersions` in `clientPlatformRoutes.ts:1160-1171` and `cosmeticsRepo.ts` compatibility defaults.
3. **Optional Mod Dashboard Feed (`Maple-Website` / `Maple-Client`):** Either expose a `DashboardConfig`-compatible JSON endpoint (if Mod Home Dashboard should go live dynamically from Website announcements/partners/store promos) or keep bundled fallback intentionally until Phase 2.
4. **Mod Social Features (`Maple-Client`):** Wire Launcher & Mod social UI to the newly implemented `/api/v1/client/social/*` APIs documented in `docs/FRIENDS_CHAT_API_CONTRACT.md` (voice remains out of scope).

---

## 7. Backend Implementation Status (`Maple-Website`)

All Website/Backend items from **P0.1**, **P0.2**, **P0.3 (catalog)**, **P0.4 (CORS/HTTPS URLs)**, **P1.1 (authenticated cosmetics `ETag` + `previewUrl`/`owned`/`equipped`)**, **P2.2 (`1.21.11` version list)**, **Friends, Presence & 1-to-1 Private DMs** (`0026_friends_presence_chat`), and **Unified Role Presentation & Anonymous Uninstall Feedback** (`0027_uninstall_feedback`) have been implemented in `Maple-Website`:

- **Implemented on Website:**
  - `rank` and `role = primaryRole.id` (plus separate `adminPanelRole`), `maplePlusActive`, `equippedBadgeId`, `previewUrl`, `iconUrl`, and `partnerId` aliases across `/api/v1/launcher/me`, `/api/v1/client/identity`, `/api/v1/client/player`, `/api/v1/client/mod/bootstrap`, and `/api/v1/client/mod/players/lookup` (`+Maple` never overrides `primaryRole`).
  - Game/player APIs (`/client/identity`, `/client/player`, cosmetics, badges, entitlements, `/client/social/*`) authenticate verified `minecraftUuid` sessions/tokens without requiring a completed Maple Account (`handle`/email/password); completed Maple Account registration remains scoped strictly to Support ticket flows.
  - Player-facing Website UI hides internal administrative role labels (`Admin`, `Manager`, `Owner`, `Player`, etc.) and represents Primary Role purely through the pre-username Maple Icon color (`MapleAccountIcon`), with optional equipped badges shown strictly post-username.
  - `GET /api/v1/client/badges/equipped` and `PATCH /api/v1/client/badges/equipped` (`{ badgeId: string | null }`).
  - `GET /api/v1/client/servers/partners` (optional auth, `ETag`, client-aligned `address`/`featured`/`discordUrl`/`tags`/`iconUrl`/`partnerTag`/`rewardBadgeId` aliases).
  - `GET /api/v1/client/mod/bootstrap` `ETag`/`304` caching + flattened boolean `features` map + top-level `approvedCdnHosts`.
  - Authenticated `ETag`/`304` + `previewUrl`/`owned`/`equipped` flags on `GET /api/v1/client/cosmetics`, plus `cosmetics`/`snapshot`/`account` on `/refresh` & `/equipped`.
  - Narrow read-only CORS (`Access-Control-Allow-Origin: *`, `GET, HEAD, OPTIONS`) strictly on published cosmetic model/texture/preview and badge image routes.
  - Full `/api/v1/client/social/*` & `/api/v1/staff/social/reports*` APIs (`docs/FRIENDS_CHAT_API_CONTRACT.md`).
  - Dedicated `/feedback/uninstall` webpage + anonymous `GET /api/v1/feedback/uninstall/reasons`, `POST /api/v1/feedback/uninstall`, and staff-only `GET /api/v1/staff/feedback/uninstall` analytics endpoints (`client_uninstall_feedback` table, zero PII).
- **Deferred by Scope:**
  - Partner Server Plugin & `POST /api/v1/client/partners/participation` (deferred to final Partner Plugin phase).
  - Client-side Rust/TS/Java wiring inside `tekaitu/Maple-Client`.

