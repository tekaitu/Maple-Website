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
- Backfills legacy `maple_plus`, `beta_access`, `minecraft_maple_plus_subscriptions`, and `minecraft_owned_cosmetics` grants into `minecraft_entitlement_grants` (`source = 'tebex'` / `'shards_purchase'` / `'admin_grant'`) idempotently (`ON CONFLICT DO NOTHING`).

## 2b. Database Migration `0025_separate_maple_icons_and_empty_badges`

Migration `0025` cleanly separates **Official Maple Icons** (mandatory pre-username PNG role/tier indicators) from **Player Badges** (optional post-username custom Partner Server / Event emblems):

- Updates `maple_identity_roles` with canonical official PNG `icon_asset_path` mappings (including `booster`) and official role colors
- Adds 7-step manual badge workflow columns to `maple_badge_catalog` (`association_type`, `event_name`, `campaign_deadline_at`, `image_data_uri`, `image_mime_type`, `image_sha256`, `published_at`, `is_published`)
- Revokes and cleans up legacy auto-seeded synthetic role/`+Maple` badge entries while preserving any paid `tebex`/`shards_purchase`/campaign badge records as archived so existing Store purchase history is never lost.

## 2c. Database Migration `0026_friends_presence_chat`

Migration `0026` in `server/db/migrations.ts` is **purely additive and idempotent** across both **PostgreSQL** and **SQLite**, introducing persistence for Friends, Online Presence, 1-to-1 DMs, Privacy Settings, and Safety Moderation:

- `maple_social_privacy_settings` — per-UUID `friend_requests_policy`, `presence_policy`, and `dm_policy`
- `maple_friend_requests` — pending/accepted/rejected/cancelled friend requests with active-pair partial unique index `idx_friend_req_active_pair`
- `maple_friendships` — canonical ordered pairs (`user_a_uuid < user_b_uuid`) with unique constraint
- `maple_player_blocks` — `(blocker_uuid, blocked_uuid)` block list
- `maple_player_presence` — TTL-expiring online/away/offline heartbeats (`expires_at`, `client_surface`, `server_address`)
- `maple_dm_conversations`, `maple_dm_messages`, `maple_dm_read_states` — canonical 1-to-1 DM threads (`participant_a_uuid < participant_b_uuid`), cursor-indexed messages with `client_nonce` partial unique idempotency index, and per-participant read receipts
- `maple_social_reports` — player & DM abuse reports with optional immutable `message_excerpt` snapshot and staff review tracking

### Safe Rollout Rules
1. Always validate against Staging / Preview DB before Production (do **not** run ad-hoc migrations directly against Production).
2. PostgreSQL startup uses `pg_advisory_lock` inside `withStartupLock()` in `server/db/migrations.ts` to prevent concurrent cold starts from racing migrations.
3. No destructive `DROP`, `TRUNCATE`, or `ALTER COLUMN TYPE` operations exist in `0020`, `0025`, or `0026`.
4. After changing any code inside `server/`, rebuild the Vercel bundle before deploying to Preview:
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
