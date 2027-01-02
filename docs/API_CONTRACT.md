# Maple Client Platform — API Contract

> This is a maintained API reference, not generated proof of current behavior. For changes, verify route and service implementation plus the runtime schema in server/docs/openApiSpec.ts; see the repository-root [API-CONTRACTS.md](../API-CONTRACTS.md) for the contract workflow.

**Machine-readable OpenAPI 3.1.0 spec:**
- Static file: `docs/openapi.json`
- Live endpoints: `GET /api/v1/openapi.json` and `GET /api/v1/client/openapi.json`

All responses are JSON (`application/json`). Standard error responses use:
```json
{
  "error": "Human-readable explanation",
  "code": "MACHINE_READABLE_CODE",
  "status": 403
}
```
Rate-limited endpoints emit `X-RateLimit-Limit`, `X-RateLimit-Remaining`, and (on HTTP `429`) `Retry-After` headers with `"code": "RATE_LIMITED"`.

---

## 1. Token Types & Auth Mechanisms

| Token Prefix | Purpose | TTL | Scopes / Restrictions |
|---|---|---|---|
| `mpl_la_...` | Launcher Access Token | 15 minutes | `launcher:read`, `launcher:write`, `mod:read` |
| `mpl_lr_...` | Launcher Refresh Token | 30 days | Rotating single-use; reuse revokes the entire session family (`401 REFRESH_TOKEN_REUSE_DETECTED`) |
| `mpl_md_...` | Fabric Mod Access Token | 15 minutes | `mod:read` ONLY; no refresh token; rejected (`403 INSUFFICIENT_SCOPE`) on writes/settings/punishments |
| `mpl_pk_...` | PKCE Browser Handoff Code | 5 minutes | Single-use `S256` code exchanged via `POST /api/v1/client/auth/pkce/exchange` |
| `maple_session` cookie | Website Account Session | 14 days | Requires `X-Requested-With: maple-web` CSRF header on state-changing website calls |

---

## 2. Client & Mod Platform Endpoints (`/api/v1/client/*` & `/api/v1/players/*`)

### Authentication & Session Lifecycle
- `POST /api/v1/client/auth/exchange` — Exchange Mojang MC access token (`{ minecraftAccessToken, deviceLabel? }`) for `mpl_la_` + `mpl_lr_`. Works with zero Maple Account.
- `POST /api/v1/client/auth/pkce/authorize` — Authenticated Website user (`maple_session` + `X-Requested-With: maple-web`) with linked `minecraftUuid` issues a single-use PKCE `code` (`S256`) from website consent route `/auth/launcher-handoff`.
- `POST /api/v1/client/auth/pkce/exchange` — Desktop Launcher swaps `{ code, codeVerifier, redirectUri, deviceLabel? }` for `mpl_la_` + `mpl_lr_`.
- `POST /api/v1/client/auth/refresh` — Rotate `{ refreshToken }` -> new `accessToken` + new `refreshToken`.
- `POST /api/v1/client/auth/mod-token` — Full Launcher token (`mpl_la_`) mints a scoped Mod token (`mpl_md_`, 15m TTL): reads, plus the player's own in-game presence.
- `POST /api/v1/client/auth/revoke` — Revoke current session or submitted `{ refreshToken }`.
- `GET /api/v1/client/auth/sessions` — List active launcher/mod sessions for the current `minecraftUuid`.
- `DELETE /api/v1/client/auth/sessions/:sessionId` — Revoke a specific device session.

### Player, Entitlements & Cosmetics
- `GET /api/v1/client/identity` — Verified Mojang identity (`minecraftUuid`, `username`, `skinUrl`, `skinVariant`, `accountLinked`, `tokenScope`, `scopes`). Allows `mpl_la_` and `mpl_md_`.
- `GET /api/v1/client/player` — Private owner player snapshot (identity, `shards`, `maplePlus`, `entitlements`, `badges`, `cosmetics`, `settings`, `hasActivePunishments`).
- `GET /api/v1/client/entitlements` — Full active & historical grant ledger (`grants[]`) + aggregate summary (`maplePlusActive`, `betaAccess`, `ownedCosmetics`, `ownedBadges`, `sources`).
- `GET /api/v1/client/maple-plus` — Maple+ subscription state, active sources (`tebex` / `admin_grant`), plan ID, and `expiresAtIso`.
- `GET /api/v1/client/cosmetics` — Published cosmetic catalog (with `modelFormat: 'bbmodel'`, `assetVersion`, `modelUrl`, `modelSha256`, HTTP `textureUrl`, `textureSha256`, `textures[]`), `assetDelivery` descriptor (`supportedModelFormats`, `approvedCdnHosts`), active cosmetic bundles, `ownedCosmetics`, `equippedCosmetics`. (`ETag` + `Cache-Control`)
- `GET /api/v1/client/cosmetics/:id/model` — Blockbench `.bbmodel` JSON asset (`X-Maple-Asset-Sha256`, `X-Maple-Asset-Version`, `X-Maple-Model-Format`, `ETag`, `Cache-Control`). Public for published items; requires ownership/staff (`401`/`403 ASSET_OWNERSHIP_REQUIRED`, `Cache-Control: private, no-store`) for unpublished items.
- `GET /api/v1/client/cosmetics/:id/textures/:textureIndex` — Binary cosmetic texture image (`X-Maple-Asset-Sha256`, `X-Maple-Asset-Version`, `ETag`, `Cache-Control`). Same ownership/caching rules.
- `POST /api/v1/client/cosmetics/refresh` — Re-reads authoritative cosmetic inventory/equip state (`mpl_la_` required).
- `PATCH /api/v1/client/cosmetics/equipped` — Update equipped cosmetics (`{ cosmeticId, equipped? }` or `{ cosmeticIds: string[] }`). (`mpl_la_` required)
- `PUT /api/v1/client/cosmetics/equipped` — Full replacement (`{ cosmeticIds: string[] }`) with ownership enforcement (`403 COSMETIC_NOT_OWNED`). (`mpl_la_` required)
- `GET /api/v1/client/cosmetics/:id/preview` — Custom cosmetic preview image PNG/WebP/JPEG (falls back to texture index 0) with `X-Maple-Asset-Sha256`, `ETag`, and ownership rules for unpublished items.
- `GET /api/v1/client/badges` — Published `catalog` (with `iconUrl`, `previewUrl`, `partnerId` aliases and `assetBaseUrl`), `purchasableBadges`, `equippedBadgeId`, and (when authenticated) `equippedBadge`, `badges`, `playerBadges`. (`ETag` + `Vary: Authorization`)
- `GET /api/v1/client/badges/equipped` — Currently equipped single badge (`badgeId`, `equippedBadgeId`, `badge`, `equippedBadge`, `playerBadges`, `badges`; `mpl_la_` or `mpl_md_` allowed).
- `PATCH /api/v1/client/badges/equipped` — Atomically equip (`{ badgeId: "<id>" }`) or clear (`{ badgeId: null }`) active badge (`mpl_la_` required; returns `badgeId`, `equippedBadgeId`, `badge`, `equippedBadge`, `playerBadges`, `badges`, `snapshot`, `account`).
- `GET /api/v1/client/badges/:id/image` & `GET /api/v1/badges/:id/image` — Binary raster image (`PNG`, `WEBP`, `JPEG`, `GIF`) for a custom-uploaded badge with `X-Content-Type-Options: nosniff`, `ETag`, and narrow public read-only CORS headers on published assets (unpublished draft previews require signed-in Staff on `/api/v1/badges/:id/image`).
- `POST|PATCH|PUT /api/v1/client/badges/equip` — Atomically equip a single owned badge (`{ badgeId }`, unequipping any previous active badge; `mpl_la_` required).
- `POST /api/v1/client/badges/unequip` — Clear the active equipped badge (`mpl_la_` required).
- `GET /api/v1/client/servers/partners` — Optional-auth published partner server catalog (`ETag` when unauthenticated, `playerProgress` when authenticated, with client-aligned `address`/`featured`/`discordUrl`/`tags`/`iconUrl`/`partnerTag`/`rewardBadgeId` fields). `servers` holds verified partners only, and each has `bannerUrl` (or `null`). `banners` holds `{ address, bannerUrl }` of servers that the team gave a banner without making them partners. Banner files are PNG or JPEG, at most 2 MB, and every new picture gets a new URL.
- `GET /api/v1/public/server-banners/:id/:file` — Banner picture, cacheable for good. Staff manage banners with `GET|POST /api/v1/staff/server-banners` and `PATCH|DELETE /api/v1/staff/server-banners/:id` (Staff → Partner Servers).
- `GET /api/v1/client/dashboard` — Public document (schema 1) for the dashboard in the game: `store` button, up to 12 published `partners`, and up to 8 active announcements as `news`. Texts are one line and shortened to what the game shows, and links are absolute `https` addresses.
- `GET /api/v1/client/partners` & `GET /api/v1/client/partners/progress` — Authenticated partner servers and player playtime campaign progress.

### Launcher Config, Mod Endpoints & Public Profiles
- `GET /api/v1/client/launcher/config` — Public Launcher bootstrap config, `auth.pkceHandoffPath` (`/auth/launcher-handoff`), `supportedMinecraftVersions` (including `1.21.11`), `assetDelivery`, feature flags (`betaFeatures`), announcements, auth endpoints, and store info (`ETag`, `Cache-Control: public, max-age=60`).
- `GET /api/v1/client/mod/bootstrap` — Authenticated (`mpl_la_` or `mpl_md_`) Mod bootstrap payload with `ETag`/`304` (`Vary: Authorization`): verified caller identity (`rank`, `role = primaryRole.id`, `primaryRole`, `secondaryRoles`, `mapleIcon`, `equippedBadgeId`, `equippedBadge`, `badges`), active entitlements, equipped cosmetics (with 3D asset metadata and `previewUrl`), top-level `approvedCdnHosts` + `assetDelivery`, and flat `features: Record<string, boolean>` (plus `featureDetails`).
- `POST /api/v1/client/mod/players/lookup` — Batch lookup up to `50` UUIDs (`{ uuids: string[] }`) returning only public cosmetics (with `modelUrl`/`modelSha256`/`textureUrl`/`previewUrl`/`textureSha256`), `rank`, `role`, `primaryRole`, `secondaryRoles`, `mapleIcon`, `equippedBadgeId`, `equippedBadge`, Maple+ status (`+Maple`), and username for verified Maple players (never PII). With a Bearer token the answer also has `activeUuids`: the players of the batch who are in game with Maple Client now. Only those may get the Maple leaf in the TAB list and on nametags.
- `POST /api/v1/client/mod/presence` — `{ sessionId }`, Mod token only. Says that the token's player is in game with Maple Client. Repeat every 40 seconds; it expires after 100. One `sessionId` (32 hexadecimal characters, random) per running game, so several games of one player don't end each other. The player comes from the token, which was issued after Mojang confirmed the Minecraft account; no Maple account is needed. No server address, name or time last seen is stored.
- `POST /api/v1/client/mod/presence/end` — `{ sessionId }`, Mod token only. Ends that session at once.
- `GET /api/v1/players/:uuidOrUsername/profile` & `GET /api/v1/client/players/:uuidOrUsername/profile` — Public PII-free player profile (`ETag`, `Cache-Control: public, max-age=60`). Never exposes email, Maple account ID, staff notes, tickets, payments, or punishments.

### Playtime
One session is one start of the game. `maple_play_sessions` is the only source for playtime on the website and in the launcher; partner campaigns keep counting on their own from the partner server's events. The numbers come from the player's computer, so they must never unlock rewards.
- `POST /api/v1/client/playtime/sessions` — Launcher token (`mpl_la_`) only. `{ sentAtMs, sessions: [{ sessionId, minecraftVersion, loader, startedAtMs, playedSeconds, ended, serverAddress? }] }`, up to 25 sessions. Sent at the start, every `reportSeconds` (300) and at the end, or later if the website was not reachable (up to 60 days). Each entry is the whole state of a session, never a difference, so sending it again changes nothing. The player comes from the token. `sentAtMs` corrects a wrong clock. `playedSeconds` is cut to the time since the start and to 24 hours; when sessions overlap, each minute counts once. Answers `{ accepted, rejected }`: the launcher may forget both, and sends the rest again. `serverAddress` is not stored when the player's presence is visible to nobody.
- `GET /api/v1/client/playtime` (launcher) & `GET /api/v1/account/playtime` (website session, verified linked Minecraft account) — The same `{ playtime }`: totals, last 7 days, per version, days, the last 10 sessions, last version and last server. Only for the player, never public.
- `DELETE` on both — Deletes the player's playtime. Deleting the Maple account does so too.

### Friends, Online Presence, 1-to-1 Private DMs & Safety (`/api/v1/client/social/*`)
See **[`docs/FRIENDS_CHAT_API_CONTRACT.md`](FRIENDS_CHAT_API_CONTRACT.md)** for full schemas, privacy rules, rate limits, and error codes. Summary:
- Accepts Launcher `mpl_la_*`, Fabric Mod `mpl_md_*`, or Website `maple_session` (when linked to a Microsoft-verified Minecraft UUID).
- **Discovery & Safety:** `GET /api/v1/client/social/players/search`, `GET /api/v1/client/social/relationship/:minecraftUuid`, `GET|PATCH /api/v1/client/social/privacy`, `POST /api/v1/client/social/reports`
- **Friends & Blocks:** `GET /api/v1/client/social/friends`, `GET|POST /api/v1/client/social/friends/requests`, `POST /api/v1/client/social/friends/requests/:requestId/(accept|reject)`, `DELETE /api/v1/client/social/friends/requests/:requestId`, `DELETE /api/v1/client/social/friends/:minecraftUuid`, `GET|POST /api/v1/client/social/blocks`, `DELETE /api/v1/client/social/blocks/:minecraftUuid`
- **Presence & Events:** `POST /api/v1/client/social/presence/heartbeat` (120s TTL), `GET /api/v1/client/social/presence?uuids=...`, `GET /api/v1/client/social/events?after=...`
- **1-to-1 DMs:** `GET|POST /api/v1/client/social/conversations`, `GET|POST /api/v1/client/social/conversations/:conversationId/messages` (cursor pagination + `clientNonce` idempotency), `POST /api/v1/client/social/conversations/:conversationId/read`
- **Staff Moderation:** `GET /api/v1/staff/social/reports`, `PATCH /api/v1/staff/social/reports/:id`

---

## 3. Store, Partner Integrations & Admin Authority

- **Website & Store (Preserved):**
  - `GET /api/v1/features` — Public website section visibility and beta feature flags (`flags`, `betaFeatures`).
  - `GET /api/v1/roles/catalog` — Public list of Maple identity roles and permanent Maple Icon colors.
  - `GET /api/v1/account/badges`, `POST|PATCH /api/v1/account/badges/equip`, `POST /api/v1/account/badges/unequip` — Website account atomic single-badge equip/unequip.
  - `GET /api/v1/partners` & `GET /api/v1/account/partners` — Public partner server directory and authenticated player campaign progress.
  - `GET /api/v1/store/catalog` — Static products (`maple-plus-*`, `bundle-1200`, `bundle-3000`, `bundle-6000`, `bundle-12000`) + `cosmeticBundles` + `purchasableBadges`.
  - `GET /api/v1/store/cosmetics`, `POST /api/v1/store/cosmetics/:id/purchase`, `POST /api/v1/store/cosmetics/bundles/:id/purchase`
  - `POST /api/v1/store/checkout`, `GET /api/v1/store/checkout/:sessionId`, `POST /api/webhooks/tebex`
- **Partner Server Official Plugin Ingestion (`POST /api/v1/partner/events`):**
  - Authenticates with `X-Maple-Partner-Key`, `X-Maple-Timestamp` (epoch seconds, ±300s replay window), and `X-Maple-Signature: sha256=<HMAC_SHA256(secret, "${timestamp}.${rawBody}")>`.
  - Supports idempotent `eventId` ingestion (`join`, `session_start`, `heartbeat`, `session_end`, `leave`) with anti-overlap session accounting across `cumulative` and `continuous` playtime campaigns, `minSeparateVisits`, and campaign lifecycle states (`active`, `paused`, `extended`, `ended`).
- **Legacy Launcher Endpoints (Preserved 100% compatible):**
  - `POST /api/v1/launcher/auth/exchange`, `/refresh`, `/revoke`, `/mod-token`
  - `GET /api/v1/launcher/auth/discord-link-url` (`mpl_la_` required; `409 MAPLE_ACCOUNT_LINK_REQUIRED` when unlinked)
  - `GET /api/v1/launcher/me`
  - `POST|PATCH /api/v1/launcher/cosmetics/equip` (`mpl_la_` required)
  - `GET/PUT /api/v1/launcher/settings` (`mpl_la_` required)
  - `GET /api/v1/launcher/transactions`, `GET /api/v1/launcher/punishments` (`mpl_la_` required)
  - `POST /api/v1/mod/verified-players` (accepts `mpl_la_` or `mpl_md_`)
- **Staff & Admin Authority (`manage_users` / `manage_cosmetics`):**
  - `GET /api/v1/staff/features`, `POST /api/v1/staff/features`, `PATCH /api/v1/staff/features/bulk`, `PATCH|DELETE /api/v1/staff/features/:key`
  - `GET /api/v1/staff/roles/search`, `GET /api/v1/staff/roles/players/:uuid`, `PUT /api/v1/staff/roles/players/:uuid/primary`, `POST /api/v1/staff/roles/players/:uuid/secondary`, `DELETE /api/v1/staff/roles/players/:uuid/secondary/:roleId`, `GET /api/v1/staff/roles/audit-logs`
  - `GET /api/v1/staff/entitlements/:uuid`, `GET /api/v1/staff/entitlements/player/:uuid`, `POST /api/v1/staff/entitlements/grant`, `POST /api/v1/staff/entitlements/:grantId/revoke` (`409 PAID_ENTITLEMENT_PROTECTED` if attempting to revoke a paid `tebex`/`shards_purchase` grant)
  - `GET /api/v1/staff/badges`, `POST /api/v1/staff/badges/catalog`, `POST /api/v1/staff/badges/:id/publish`, `POST /api/v1/staff/badges/:id/archive`, `GET /api/v1/staff/badges/history`, `POST /api/v1/staff/badges/grant`, `POST /api/v1/staff/badges/revoke`
  - `GET|POST /api/v1/staff/cosmetics`, `PATCH|DELETE /api/v1/staff/cosmetics/:id`, `POST /api/v1/staff/cosmetics/:id/archive`, `POST /api/v1/staff/cosmetics/:id/texture`, `POST /api/v1/staff/cosmetics/:id/preview`
  - `GET|POST /api/v1/staff/partners`, `PATCH|DELETE /api/v1/staff/partners/:id`, `POST /api/v1/staff/partners/:id/archive`, `GET|POST /api/v1/staff/partners/:id/integrations`, `POST .../rotate`, `PATCH .../toggle`, `POST .../revoke`, `GET .../events`, `GET|POST /api/v1/staff/partners/:id/campaigns`, `POST .../(pause|resume|extend|end)`, `GET .../(progress|grants)`
  - `GET/POST /api/v1/staff/cosmetic-bundles`, `GET/POST /api/v1/staff/launcher-announcements`
  - `GET /api/v1/staff/social/reports`, `PATCH /api/v1/staff/social/reports/:id`

---

## 4. Official Maple Icons, `+Maple`, and Player Badges (Strictly Separated)

- **Official Maple Icon (`mapleIcon` — Mandatory, Unequippable, Pre-Username):** Every verified IGN is preceded by its official supplied PNG Maple Icon based strictly on **Primary Role** (`#EF4444` Red Owner/Manager/Admin, `#3B82F6` Blue Development, `#EAB308` Yellow Head, `#06B6D4` Cyan Moderation, `#22C55E` Green Production, `#A855F7` Purple Creator, `#D946EF` Magenta Partner, `#EC4899` Pink Booster, `#EAB308` Gold `+Maple` only when Primary Role is `player`, `#F4F4F5` Silver Regular User). Secondary roles never override the Maple Icon color or asset.
- **Player-Facing UI Rule:** Player-facing interfaces represent role identity solely through the pre-username Maple Icon color and never expose internal administrative role labels (`Admin`, `Manager`, `Owner`, `Player`, etc.) outside authorized staff/support-admin workspaces.
- **Minecraft UUID Primary Identity Scope:** Launcher tokens (`mpl_la_*`), Fabric Mod tokens (`mpl_md_*`), and Microsoft-linked Web sessions authenticate game-related endpoints (Cosmetics, Badges, Entitlements, Friends/Presence/DMs, Player Profiles) directly via the verified `minecraftUuid` without requiring a completed Maple Account (`handle`/email/password). Full Maple Account registration is only enforced on Support ticket/customer portal workflows.
- **Maple+ (`+Maple` Gold Indicator):** Purely cosmetic supporter tier shown optionally after the username; never grants administrative or moderation privileges.
- **Player Badges (Optional, Equippable, Post-Username):** Initial badge catalog starts **empty (`0` rows)** until staff manually creates and publishes custom-uploaded Partner Server or Event badges across 7 allowed categories (`partner`, `event`, `special`, `creator`, `community`, `purchasable`, `earned`). Staff/role/subscription badges are prohibited. Players may keep at most **one** equipped badge (`equippedBadge`) at a time across Website, Launcher, and Mod (`[Maple Icon] Username [Optional +Maple] [Optional Equipped Badge]`).

---

## 5. Uninstall Feedback Webpage & Anonymous API

- **Webpage Route:** `GET /feedback/uninstall` (`noindex, nofollow`, supports optional non-PII query context: `?version=...`, `?clientVersion=...`, `?launcherVersion=...`, `?os=...`, `?source=uninstaller`).
- **`GET /api/v1/feedback/uninstall/reasons`** — Public canonical list of multi-select uninstall reasons (`performance_issues`, `bugs_or_crashes`, `installation_or_update_problems`, `ui_design_problems`, `missing_features`, `social_features_not_working`, `compatibility_problems`, `found_another_client`, `other`).
- **`POST /api/v1/feedback/uninstall`** — Public, anonymous, rate-limited (`10` req / `15m`) submission endpoint accepting `{ reasons: string[], details?: string, skipped?: boolean, clientVersion?: string, launcherVersion?: string, osPlatform?: string, source?: 'uninstaller' | 'launcher' | 'web' }`. Stores zero PII and supports explicit `{ skipped: true }` telemetry.
- **`GET /api/v1/staff/feedback/uninstall`** — Staff-only (`maple_session` + staff role) aggregated analytics and recent PII-free entries (`401`/`403` for non-staff).

