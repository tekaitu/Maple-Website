# Maple Launcher & Fabric Mod — Integration Guide (`tekaitu/Maple-Client`)

This document describes how the separate **Maple Launcher** (Tauri 2 / Rust / React+TS) and **Maple Fabric Mod** (Java 21) integrate with the authoritative backend at `https://mapleclient.net` (or staging URL).

---

## 1. Launcher Authentication Flows

### Option A: Direct Mojang Token Exchange (Recommended when Launcher already holds Microsoft/Mojang MC token)
1. Launcher obtains a valid Minecraft Java access token from Mojang (`POST https://api.minecraftservices.com/authentication/login_with_xbox`).
2. Launcher sends:
   ```http
   POST /api/v1/client/auth/exchange
   Content-Type: application/json

   {
     "minecraftAccessToken": "<mojang_mc_access_token>",
     "deviceLabel": "Maple Launcher Windows"
   }
   ```
3. Backend verifies Minecraft Java ownership directly with Mojang Services (`entitlements/mcstore` + `minecraft/profile`) — never trusting any client-submitted UUID — and returns:
   - `accessToken` (`mpl_la_...`, 15m TTL)
   - `refreshToken` (`mpl_lr_...`, 30d TTL)
   - `player` (`minecraftUuid`, `username`, `skinUrl`, `skinVariant`)
   - `entitlements`, `badges`, `maplePlus`, `cosmetics`

### Option B: Website Browser Handshake via PKCE (`S256`)
Use when the user signs in via the browser (`mapleclient.net`) instead of pasting/re-authing in-app:
1. Launcher generates a 64-byte random `code_verifier`, computes `code_challenge = BASE64URL(SHA256(code_verifier))`, starts a temporary loopback HTTP server (`http://127.0.0.1:<port>/callback`) or registers `maplelauncher://auth/callback`, and opens:
   `https://mapleclient.net/auth/launcher-handoff?redirect_uri=...&code_challenge=...&code_challenge_method=S256`
2. Website calls `POST /api/v1/client/auth/pkce/authorize` using the user's `maple_session` cookie + `X-Requested-With: maple-web`.
3. Browser redirects back with `?code=mpl_pk_...`.
4. Launcher immediately exchanges the single-use code:
   ```http
   POST /api/v1/client/auth/pkce/exchange
   Content-Type: application/json

   {
     "code": "mpl_pk_...",
     "codeVerifier": "<raw_code_verifier>",
     "redirectUri": "http://127.0.0.1:41234/callback",
     "deviceLabel": "Maple Launcher"
   }
   ```

---

## 2. Token Lifecycle, Storage & Reuse Protection

- Store `refreshToken` (`mpl_lr_...`) in OS keychain / encrypted credential store (Windows DPAPI / macOS Keychain / libsecret). Keep `accessToken` (`mpl_la_...`) in memory or encrypted store.
- **Rotation:** Before launching Minecraft or whenever an API call returns `401`, call `POST /api/v1/client/auth/refresh` with `{ "refreshToken": "..." }`. Replace both `accessToken` and `refreshToken` atomically — every refresh token is **single-use**.
- **Reuse Detection:** If `POST /api/v1/client/auth/refresh` returns `401` with `"code": "REFRESH_TOKEN_REUSE_DETECTED"`, the entire session family has been compromised/invalidated; clear local credentials and prompt re-authentication.
- **Multi-device control:** Render `GET /api/v1/client/auth/sessions` and allow revoking sessions via `DELETE /api/v1/client/auth/sessions/:sessionId` or `POST /api/v1/client/auth/revoke`.

---

## 3. Spawning the Maple Fabric Mod Safely (`mpl_md_...`)

Never pass the full `mpl_la_` access token or `mpl_lr_` refresh token to the Minecraft JVM process!
Before launching the game:
1. Launcher sends an authenticated request using its `mpl_la_` token:
   ```http
   POST /api/v1/client/auth/mod-token
   Authorization: Bearer mpl_la_...
   ```
2. Backend mints a read-only **Mod Token**:
   - `accessToken`: `mpl_md_...` (15m TTL, `scopes: ["mod:read"]`)
   - Cannot equip/modify cosmetics, launcher settings, or mint more tokens (`403 INSUFFICIENT_SCOPE`).
3. Launcher passes the short-lived `mpl_md_` token to the Fabric Mod via JVM argument/env or local IPC.

---

## 4. Fabric Mod API Usage & Caching

1. **Startup Bootstrap:**
   ```http
   GET /api/v1/client/mod/bootstrap
   Authorization: Bearer mpl_md_...
   If-None-Match: "<previous-etag>"
   ```
   Returns the player's verified identity (`rank`, `role`, `primaryRole`, `secondaryRoles`, `mapleIcon`), `maplePlus` + `maplePlusActive`, `equippedBadgeId`, `equippedBadge`, `badges` [single equipped], `equippedCosmetics` (including `previewUrl` and 3D `.bbmodel` asset metadata), `approvedCdnHosts` + `assetDelivery`, and flattened boolean `features` (`featureDetails` retains full metadata). Send `If-None-Match` to receive `304 Not Modified` when unchanged.

2. **Rendering Other Maple Players in Multiplayer:**
   Batch up to 50 visible player UUIDs per request:
   ```http
   POST /api/v1/client/mod/players/lookup
   Authorization: Bearer mpl_md_...
   Content-Type: application/json

   {
     "uuids": ["069a79f444e94726a5befca90e38aaf5", "..."]
   }
   ```
   Returns verified Maple players with:
   - `rank`, `role`, `primaryRole`, `secondaryRoles`, `mapleIcon`
   - `equippedCosmetics` (including `.bbmodel` / texture / `previewUrl` asset URLs)
   - `equippedBadgeId`, `equippedBadge`, `badges` (single equipped badge with `iconUrl`, `previewUrl`, `partnerId`, `colorHex`, `iconKey`)
   - `maplePlusActive`
   - `username`, `skinUrl`, `skinVariant`

3. **Respect Rate-Limit & Cache Headers:**
   - Honor `X-RateLimit-Remaining` and `Retry-After` on HTTP `429`.
   - Maintain a local TTL cache (~60s) keyed by `minecraftUuid` inside the Mod; avoid hammering `/mod/players/lookup` every tick or chunk reload.
   - Public fallback profile endpoint (`GET /api/v1/players/:uuidOrUsername/profile`) supports `ETag` + `If-None-Match` (`Cache-Control: public, max-age=60`).

4. **Cosmetic & Badge Equipping (Launcher UI Only):**
   - Cosmetics: `PATCH /api/v1/client/cosmetics/equipped` (`{ "cosmeticId": "autumn-cloak", "equipped": true }` or `{ "cosmeticIds": ["autumn-cloak"] }`) or `PUT /api/v1/client/cosmetics/equipped` (`{ "cosmeticIds": ["autumn-cloak"] }`) with `mpl_la_`, then call `POST /api/v1/client/cosmetics/refresh` after browser purchases.
   - Badges: `GET /api/v1/client/badges/equipped` reads the active badge; `PATCH /api/v1/client/badges/equipped` (`{ "badgeId": "winter_launch_26" }` or `{ "badgeId": null }`) equips or clears the single active badge.
   - Partner Servers: `GET /api/v1/client/servers/partners` (optional `Bearer` token; supports `ETag` when unauthenticated).

---

## 5. Friends, Presence & 1-to-1 Direct Messages

Both Launcher (`mpl_la_*`) and Fabric Mod (`mpl_md_*`) tokens are accepted across `/api/v1/client/social/*`:
- **Presence Heartbeats:** Send `POST /api/v1/client/social/presence/heartbeat` (`{ status: "online" | "away" | "offline", clientSurface: "launcher" | "mod", serverAddress? }`) every 45–60 seconds (server TTL is `120s`).
- **Incremental Updates:** Poll `GET /api/v1/client/social/events?after=<cursorIso>` and persist `cursorIso` between polls for new `dm_message`, `friend_request`, `friendship_created`, and `presence_update` deltas.
- See [`docs/FRIENDS_CHAT_API_CONTRACT.md`](FRIENDS_CHAT_API_CONTRACT.md) for complete schemas, privacy settings, cursor pagination, and `clientNonce` idempotency.

