# Maple Client Platform — API Contract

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
- `POST /api/v1/client/auth/mod-token` — Full Launcher token (`mpl_la_`) mints a scoped read-only Mod token (`mpl_md_`, 15m TTL).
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
- `GET /api/v1/client/badges` — Public `catalog`, `purchasableBadges`, and (when authenticated) the caller's resolved `playerBadges`.

### Launcher Config, Mod Endpoints & Public Profiles
- `GET /api/v1/client/launcher/config` — Public Launcher bootstrap config, `auth.pkceHandoffPath` (`/auth/launcher-handoff`), `assetDelivery`, feature flags (`betaFeatures`), announcements, auth endpoints, and store info (`ETag`, `Cache-Control: public, max-age=60`).
- `GET /api/v1/client/mod/bootstrap` — Authenticated (`mpl_la_` or `mpl_md_`) Mod bootstrap payload: verified caller identity, active entitlements, badges, equipped cosmetics (with 3D asset metadata), and feature flags.
- `POST /api/v1/client/mod/players/lookup` — Batch lookup up to `50` UUIDs (`{ uuids: string[] }`) returning only public cosmetics (with `modelUrl`/`modelSha256`/`textureUrl`/`textureSha256`), badges, Maple+ status, and username for verified Maple players (never PII).
- `GET /api/v1/players/:uuidOrUsername/profile` & `GET /api/v1/client/players/:uuidOrUsername/profile` — Public PII-free player profile (`ETag`, `Cache-Control: public, max-age=60`). Never exposes email, Maple account ID, staff notes, tickets, payments, or punishments.

---

## 3. Store, Legacy Launcher Compatibility & Admin Authority

- **Website & Store (Preserved):**
  - `GET /api/v1/features` — Public website section visibility and beta feature flags (`flags`, `betaFeatures`).
  - `GET /api/v1/store/catalog` — Static products (`maple-plus-*`, `bundle-1200`, `bundle-3000`, `bundle-6000`, `bundle-12000`) + `cosmeticBundles` + `purchasableBadges`.
  - `GET /api/v1/store/cosmetics`, `POST /api/v1/store/cosmetics/:id/purchase`, `POST /api/v1/store/cosmetics/bundles/:id/purchase`
  - `POST /api/v1/store/checkout`, `GET /api/v1/store/checkout/:sessionId`, `POST /api/webhooks/tebex`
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
  - `GET /api/v1/staff/entitlements/:uuid`, `POST /api/v1/staff/entitlements/grant`, `POST /api/v1/staff/entitlements/:grantId/revoke` (`409 PAID_ENTITLEMENT_PROTECTED` if attempting to revoke a paid `tebex`/`shards_purchase` grant without `forcePaidRevoke: true`)
  - `GET /api/v1/staff/badges`, `POST /api/v1/staff/badges/catalog`, `POST /api/v1/staff/badges/grant`, `POST /api/v1/staff/badges/revoke`
  - `GET|POST /api/v1/staff/cosmetics`, `PATCH|DELETE /api/v1/staff/cosmetics/:id`
  - `GET/POST /api/v1/staff/cosmetic-bundles`
  - `GET/POST /api/v1/staff/launcher-announcements`

---

## 4. Badge Taxonomy & Canonical Colors

| Badge ID | Display Name | Color Hex | Source |
|---|---|---|---|
| `owner`, `manager`, `admin` | Owner / Manager / Admin | `#EF4444` (Red) | `system_role` / `admin_grant` |
| `developer` | Developer | `#3B82F6` (Blue) | `system_role` / `admin_grant` |
| `maple_team` | Maple Team | `#22C55E` (Green) | `system_role` / `admin_grant` |
| `creator_partner` | Creator Partner | `#A855F7` (Purple) | `admin_grant` |
| `server_partner` | Server Partner | `#F59E0B` (Amber) | `admin_grant` |
| `maple_plus` | Maple+ | `#E25303` (Orange) | `tebex` / `admin_grant` |
| Custom purchasable badges | Admin defined | Configured hex | `tebex` / `shards_purchase` / `admin_grant` |
