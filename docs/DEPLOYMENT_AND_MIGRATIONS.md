# Maple Backend — Deployment & Migration Runbook

## 1. Environment Variables (Reference Only — Never Commit Secrets)

Configure these environment variables in Vercel / hosting secrets manager (see `.env.example` for template):

| Variable | Purpose | Required in Prod |
|---|---|---|
| `DATABASE_URL` | PostgreSQL connection string (`pg` driver) | Yes |
| `APP_URL` | Public origin URL (e.g. `https://mapleclient.net`) | Yes |
| `MAPLE_SESSION_SECRET` | HMAC secret for sessions & Tebex checkout integrity | Yes |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN`, `DISCORD_GUILD_ID` | Discord OAuth, guild join & role sync | Recommended |
| `DISCORD_BOT_INTERNAL_SECRET` | Bearer secret for Discord bot -> `/api/v1/client/punishments` & `/api/v1/discord/bot/*` | Recommended |
| `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` | Website Microsoft/Minecraft OAuth linking | Optional (Launcher uses Mojang MC token exchange directly) |
| `TEBEX_PUBLIC_TOKEN`, `TEBEX_PRIVATE_KEY`, `TEBEX_WEBHOOK_SECRET` | Tebex Headless Store checkout & webhook verification | Store checkout |
| `TEBEX_PACKAGE_MAPLE_PLUS_1M` / `_3M` / `_12M` / `TEBEX_PACKAGE_SHARDS_*` | Static fallback Tebex package IDs (dynamic cosmetics/bundles/badges also read `tebex_package_id` from DB) | Store checkout |
| `RESEND_API_KEY` / `SMTP_*` | Transactional auth & support email delivery | Auth & Support |
| `SUPPORT_CRON_SECRET` | Auth token for scheduled support automation runs | Support cron |

---

## 2. Database Migration `0020_unified_entitlements_badges_client_api`

Migration `0020` in `server/db/migrations.ts` is **purely additive and idempotent** across both **PostgreSQL** and local **SQLite**:

- Creates `minecraft_entitlement_grants` with indexes on `(minecraft_uuid, status, entitlement_type)`, `tebex_transaction_id`, and `payment_record_id`
- Creates `maple_badge_catalog` + `minecraft_owned_badges` (`minecraft_entitlements` holds aggregate player flags & settings)
- Creates `cosmetic_bundles`, `cosmetic_bundle_items`, `launcher_announcements`, `client_pkce_codes`
- Adds `token_scope` and `parent_session_id` to `launcher_sessions`
- Seeds `SEEDED_MAPLE_BADGES` (`owner`, `manager`, `admin`, `developer`, `maple_team`, `creator_partner`, `server_partner`, `maple_plus`) idempotently (`ON CONFLICT DO NOTHING`)
- Backfills legacy `maple_plus`, `beta_access`, `minecraft_maple_plus_subscriptions`, and `minecraft_owned_cosmetics` grants into `minecraft_entitlement_grants` (`source = 'tebex'` / `'shards_purchase'` / `'admin_grant'`) idempotently (`ON CONFLICT DO NOTHING`).

### Safe Rollout Rules
1. Always validate against Staging / Preview DB before Production.
2. PostgreSQL startup uses `pg_advisory_lock` inside `withStartupLock()` in `server/db/migrations.ts` to prevent concurrent cold starts from racing migrations.
3. No destructive `DROP`, `TRUNCATE`, or `ALTER COLUMN TYPE` operations exist in `0020`.
4. After changing any code inside `server/`, rebuild the Vercel bundle before deploying:
   ```bash
   node scripts/build-vercel-api.mjs
   ```

---

## 3. Pre-Release Verification Checklist

1. Run full test suite (all tests use isolated temporary SQLite databases — never Production):
   ```bash
   npx tsx --test tests/*.test.ts
   ```
   including `tests/migrations.test.ts`, `tests/tebex.test.ts`, and `tests/platformContract.test.ts`.
2. Run TypeScript + Vite build verification:
   ```bash
   npm run lint
   npm run build
   node scripts/build-vercel-api.mjs
   ```
3. Verify live OpenAPI contract endpoints respond cleanly (`200 OK`):
   - `GET /api/health`
   - `GET /api/v1/openapi.json`
   - `GET /api/v1/client/launcher/config`
   - `GET /api/v1/client/badges`
