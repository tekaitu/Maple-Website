# Maple Platform — Architecture Audit (`tekaitu/Maple-Website`)

> This file is an integration audit snapshot. Use the repository-root [ARCHITECTURE.md](../ARCHITECTURE.md) for current verified boundaries, and re-check every historical status claim against source and CI before relying on it.

**Role of this repository:** Single authoritative backend for Maple identity, Minecraft Java ownership verification, purchases (Tebex Headless & Shards), Maple+ subscriptions, unified entitlements, 3D cosmetics & bundles, staff/partner/player badges, and player profiles across:
1. Maple Website (`tekaitu/Maple-Website`)
2. Maple Launcher (`tekaitu/Maple-Client` — separate repository)
3. Maple Fabric Mod (`tekaitu/Maple-Client` — separate repository)

---

## 1. Existing Subsystems Inspected & Retained

| Subsystem | Key Files | Status |
|---|---|---|
| Express App & Middleware | `server/app.ts`, `server/config/env.ts`, `server/utils/cookies.ts`, `server/utils/rateLimit.ts` | Preserved; extended with structured rate-limit headers (`X-RateLimit-*`, `Retry-After`) & client v1 route registration. |
| Dual-Dialect DB Layer | `server/db/client.ts`, `server/db/migrations.ts`, `server/services/migrationReconciliation.ts` | Preserved; additive Postgres + SQLite migration `0020_unified_entitlements_badges_client_api` added. |
| Website Account & Auth | `server/services/accountRepo.ts`, `server/routes/authRoutes.ts`, `server/routes/oauthRoutes.ts` | Preserved; email/password + Maple Account sessions (`maple_session`) remain strictly separated from Minecraft UUIDs. |
| Minecraft / Mojang Verification | `server/services/minecraftOAuth.ts` | Preserved; launcher tokens are minted only after verifying Mojang Services MC token ownership (`entitlements/mcstore` + `minecraft/profile`). |
| Tebex Headless Store & Webhooks | `server/services/tebexService.ts`, `server/routes/tebexRoutes.ts` | Preserved; HMAC-SHA256 `X-Signature` verification, idempotent checkout & transaction claims, and IP allowlisting intact. |
| Cosmetics Catalog & 3D Assets | `server/services/cosmeticsRepo.ts`, `server/routes/cosmeticsRoutes.ts`, `shared/bbmodel.ts` | Preserved; Shards purchases and ownership checks intact; extended with bundles. |
| Support & Punishments | `server/services/supportRepo.ts`, `server/services/punishmentsRepo.ts`, `server/routes/staffAndSupportRoutes.ts` | Preserved; Support tickets continue requiring a completed Maple Account (`requireCompletedMapleAccount`); `/api/v1/client/punishments` bot route preserved untouched. |
| Discord OAuth & Role Sync | `server/services/discordOAuth.ts`, `server/services/discordBotRepo.ts` | Preserved; Discord role sync runs after Tebex purchases/refunds and links. |

---

## 2. Gaps Identified & Fixed in This Integration

1. **Grant Source Isolation (Critical Billing Integrity)**
   - **Before:** Boolean flags (`minecraft_accounts.maple_plus_active`, `beta_access`, `unlocked_cosmetics`) did not track grant origin. An admin revoking `maple_plus` or `beta_access` could erase a paying customer's Tebex subscription; conversely, a Tebex refund could wipe out a separate admin grant.
   - **After:** `minecraft_entitlement_grants` tracks every entitlement by `source` (`tebex`, `shards_purchase`, `admin_grant`, `system_role`, `migration`).
   - Admin revocations only deactivate `admin_grant` rows (and `/api/v1/staff/entitlements/:grantId/revoke` returns `409 PAID_ENTITLEMENT_PROTECTED` for paid `tebex`/`shards_purchase` grants unless an explicit force override is given).
   - Tebex refunds/disputes only revoke `tebex` rows for that specific `source_ref` (`tebex_tx_...`) and recompute aggregate state via `recomputeMinecraftAggregateEntitlements`, preserving active `admin_grant` or `shards_purchase` grants.

2. **Mod Token Principle of Least Privilege**
   - **Before:** Launcher issued only full `mpl_la_*` access tokens (which also allowed writing cosmetics, launcher settings, and inspecting transactions).
   - **After:** Launcher can mint a short-lived read-only **Mod token** (`mpl_md_*`, `token_scope = 'mod'`, 15m TTL, no refresh token). Mod tokens pass read/lookup routes (`/api/v1/client/identity`, `/player`, `/entitlements`, `/maple-plus`, `/cosmetics`, `/mod/bootstrap`, `/mod/players/lookup`, `/api/v1/mod/verified-players`) and fail with `403 INSUFFICIENT_SCOPE` on any mutation or launcher-private route.

3. **PKCE Browser Handoff Flow**
   - Added `client_pkce_codes` and `POST /api/v1/client/auth/pkce/authorize` + `POST /api/v1/client/auth/pkce/exchange` with `S256` verification, strict loopback/custom-scheme redirect URI allowlisting (`http://127.0.0.1`, `http://localhost`, `maplelauncher://`, `maple://`), 5-minute TTL, and single-use consumption.

4. **Dynamic Tebex Catalog Resolution**
   - `resolveDynamicProductAndPackage()` and `resolveEffectivePackageMappings()` now resolve dynamic `store_cosmetic_catalog` items, `cosmetic_bundles`, and purchasable `maple_badge_catalog` entries in addition to `MAPLE_STORE_PRODUCTS` (`maple-plus-*`, `shards-*`).

5. **Role, Partner & Purchasable Badges + PII-Free Public Profiles**
   - Added `maple_badge_catalog` and `minecraft_owned_badges` with deterministic badge resolution (`resolveBadgesForMinecraftUuid`), seeded role/partner/Maple+ badges, and `GET /api/v1/players/:uuidOrUsername/profile` with `ETag` caching and strict exclusion of all PII (no email, Maple account ID, staff notes, support tickets, punishments, or payment metadata).

---

## 3. Identity Architecture Invariant

```text
Minecraft Account (minecraft_uuid — Mojang verified)
   ├── Owned cosmetics, bundles, badges, entitlements (`minecraft_entitlement_grants`)
   ├── Launcher & Mod sessions (`launcher_sessions`, `client_pkce_codes`)
   ├── Shards balance & launcher settings
   └── Optional link (1:0..1) ──▶ Maple Account (`accounts.id`, `maple_session`)
                                     ├── Email / password login & Discord link
                                     └── Support tickets & account-level audit history
```

- **Launcher & Mod never require a Maple Account (`accounts` row).**
- **Support tickets continue to require a verified, completed Maple Account.**
- **Client-supplied UUIDs are never trusted for authorization or checkout attribution** — UUIDs are derived solely from Mojang API responses or verified bearer/cookie session state.
