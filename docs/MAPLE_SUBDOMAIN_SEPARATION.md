# Maple Subdomain Separation Guide

This document describes how the Maple Website (`tekaitu/Maple-Website`) separates its four customer- and staff-facing surfaces onto dedicated subdomains while preserving shared authentication, backend security, and single-project Vercel hosting.

## Target Domains

| Domain | Surface | Purpose |
| --- | --- | --- |
| `https://mapleclient.net` (and `www.mapleclient.net`) | `main` | Main marketing website, launcher handoff, Maple Account hub |
| `https://store.mapleclient.net` | `store` | Dedicated Maple Store (cosmetics, 3D previews, Shards, checkout) |
| `https://panel.mapleclient.net` | `panel` | Dedicated Staff Panel (dashboard, users, servers, moderation, admin tools) |
| `https://support.mapleclient.net` | `support` | Dedicated Support Center (Help Center, KB, tickets, agent/admin consoles) |

## Architecture Decision

All four subdomains are served from the **same existing Vercel project** (`framework: "vite"`, output `dist`, serverless entry `api/index.js` bundling `api/_server.cjs`), matching the architecture already used for `store.mapleclient.net`.

Why this approach:
- Zero duplicated code, build pipelines, or database connection pools.
- Host-based surface resolution in `shared/storeSurface.ts`, `server/utils/cookies.ts`, `src/lib/surface.ts`, and `src/lib/router.ts`.
- Strict API namespace isolation per subdomain in `server/app.ts`.
- Shared `HttpOnly`, `Secure`, `SameSite=Lax` session cookie (`maple_session`) scoped to `Domain=mapleclient.net`, while `maple_oauth_bind` remains strictly host-only.
- Single deployment keeps `Maple-Client`, Neon PostgreSQL, R2 storage, and Tebex unchanged.

## Routing, API Isolation & Legacy Redirects

### Legacy Permanent Redirects (`vercel.json` + `server.ts` + `src/App.tsx`)
Scoped strictly to `(www.)?mapleclient.net` so subdomains never loop:
- `/store`, `/store/:path*`, `/shop`, `/shop/:path*` → `https://store.mapleclient.net/...` (permanent)
- `/panel`, `/panel/:path*`, `/staff`, `/staff/:path*`, `/admin`, `/admin/:path*` → `https://panel.mapleclient.net/...` (permanent)
- `/support`, `/support/:path*` → `https://support.mapleclient.net/...` (permanent)
- Query parameters and deep-link paths (e.g. `/support/requests/new?category=billing`, `/support/requests/MPL-1234`) are preserved.
- `/api/*`, `/.well-known/*`, and `/auth-response` are never redirected.

### API Isolation by Host (`server/app.ts`)
- **`store.mapleclient.net`** blocks (404): `/api/v1/staff/*`, `/api/v1/support/agent/*`, `/api/v1/support/admin/*`, `/api/v1/discord/bot/*`, `/api/v1/feedback/*`, `/api/v1/client/*`, `/api/v1/launcher/*`, `/api/webhooks/tebex/*`.
- **`panel.mapleclient.net`** blocks (404): `/api/v1/discord/bot/*`, `/api/v1/client/*`, `/api/v1/launcher/*`, `/api/webhooks/tebex/*`. Preserves `/api/v1/staff/*`, `/api/v1/support/*`, `/api/v1/store/*`, `/api/v1/auth/*`, `/api/v1/feedback/*`.
- **`support.mapleclient.net`** blocks (404): `/api/v1/staff/*`, `/api/v1/discord/bot/*`, `/api/v1/feedback/*`, `/api/v1/client/*`, `/api/v1/launcher/*`, `/api/webhooks/tebex/*`. Preserves `/api/v1/support/*`, `/api/v1/auth/*`.

All backend RBAC (`requireSession`, `requireStaff`, `requireAdminOnly`, ticket ownership) and CSRF (`X-Requested-With: maple-web` + Origin allowlist) remain enforced on every request regardless of hostname.

## Authentication & Security

- **Session Cookie (`maple_session`)**: Issued with `Domain=mapleclient.net; HttpOnly; SameSite=Lax; Secure` across `mapleclient.net`, `www.mapleclient.net`, `store.mapleclient.net`, `panel.mapleclient.net`, and `support.mapleclient.net`.
- **OAuth Binding Cookie (`maple_oauth_bind`)**: Strictly host-only (no `Domain` attribute).
- **No tokens in URLs**: Cross-domain sign-in uses `?returnTo=<validated https://*.mapleclient.net/... URL>` only. `normalizeSafeReturnTo` rejects non-HTTPS origins, attacker hosts, credentials-in-URL, and protocol-relative URLs.
- **CORS**: Reflects only allowlisted Maple origins with `Access-Control-Allow-Credentials: true` and `Vary: Origin`. Never uses `*` with credentials.
- **Local Development**: Supports `panel.localhost`, `support.localhost`, `store.localhost`, or `?surface=panel` / `?surface=support` / `?surface=store` on `localhost` only.
- **Search Indexing**: `panel.mapleclient.net` and private support routes (`/requests`, `/agent`, `/admin`) emit `robots: noindex, nofollow`.

## Vercel & DNS Setup Instructions

> **Do not invent DNS record values.** Always copy the exact records Vercel displays after adding each domain.

1. Open the existing **Maple-Website** project in Vercel → **Settings → Domains**.
2. Add the two new domains to the **same** project (do not create separate projects):
   - `panel.mapleclient.net`
   - `support.mapleclient.net`
3. In **Cloudflare DNS** for `mapleclient.net`, create the exact DNS record (`CNAME` or `A`) shown by Vercel for each subdomain:
   - Name: `panel` → Target: *(copy exact value from Vercel Domains)*
   - Name: `support` → Target: *(copy exact value from Vercel Domains)*
   - Note: Keep proxy mode consistent with how `store.mapleclient.net` is configured (typically DNS-only / grey cloud during initial Vercel SSL issuance).
4. Wait until Vercel shows **Valid Configuration** and active TLS certificates for both domains.

## Environment Variables

Add these optional variables in Vercel (**Production** and **Preview** if using preview custom hosts) — the code already defaults to the canonical production URLs if unset:

| Variable | Recommended Production Value | Scope |
| --- | --- | --- |
| `MAPLE_PANEL_URL` | `https://panel.mapleclient.net` | Server |
| `MAPLE_PANEL_HOSTS` | `panel.mapleclient.net` | Server |
| `MAPLE_SUPPORT_URL` | `https://support.mapleclient.net` | Server |
| `MAPLE_SUPPORT_HOSTS` | `support.mapleclient.net` | Server |
| `VITE_PANEL_URL` | `https://panel.mapleclient.net` | Client (Vite) |
| `VITE_PANEL_HOSTS` | `panel.mapleclient.net` | Client (Vite) |
| `VITE_SUPPORT_URL` | `https://support.mapleclient.net` | Client (Vite) |
| `VITE_SUPPORT_HOSTS` | `support.mapleclient.net` | Client (Vite) |

Keep all existing `APP_URL`, `MAPLE_STORE_*`, `VITE_STORE_*`, `SESSION_SECRET`, `DATABASE_URL`, `DISCORD_*`, `MICROSOFT_*`, `R2_*`, and `TEBEX_*` variables unchanged.

## OAuth Callback URLs

No changes to existing OAuth callback URLs are required:
- Microsoft OAuth callback stays on `APP_URL`: `https://mapleclient.net/api/auth/microsoft/callback`
- Discord OAuth callback stays on `APP_URL`: `https://mapleclient.net/api/auth/discord/callback`

Sign-in flows initiated from `panel.mapleclient.net` or `support.mapleclient.net` send users to `https://mapleclient.net/account?returnTo=...`, establish the shared `Domain=mapleclient.net` session cookie on `mapleclient.net`, and return the user cleanly to the requesting subdomain.

## Post-Deployment Verification Checklist

After deploying a Preview/Production build and configuring Vercel Domains + Cloudflare DNS:

1. `GET https://mapleclient.net/api/health` returns `storeSurfaceConfigured: true`, `panelSurfaceConfigured: true`, and `supportSurfaceConfigured: true`.
2. `https://panel.mapleclient.net/` renders **Maple Panel** (404/access gate when signed out, full dashboard when signed in as staff).
3. `https://support.mapleclient.net/` renders **Maple Support** (Help Center, KB, Submit Request, My Tickets).
4. `https://mapleclient.net/panel`, `/staff`, `/admin` permanently redirect to `https://panel.mapleclient.net/`.
5. `https://mapleclient.net/support` and `/support/requests/new?category=billing` permanently redirect to `https://support.mapleclient.net/...` preserving path and query parameters.
6. `https://store.mapleclient.net/` continues serving the Store with 404 on `/api/v1/staff/overview`.
7. `https://support.mapleclient.net/api/v1/staff/overview` returns 404.
8. Signing in once on `mapleclient.net` stays signed in on `store.`, `panel.`, and `support.` subdomains.
