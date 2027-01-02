# Maple security standards

## Trust boundaries

| Boundary | Security owner | Rule |
| --- | --- | --- |
| Browser, launcher, or mod to Maple API | Maple-Website server routes and services | Authenticate, authorize, validate, rate limit, and derive identity from verified session/token state. |
| Website session to staff operations | Maple-Website | Re-check role and permission at each server route/service boundary. UI visibility is not authorization. |
| Microsoft to launcher | Maple-Client native auth module | Use fixed provider endpoints, avoid redirect surprises, keep secrets/tokens out of UI and logs, and persist refresh tokens only through the platform credential store that is actually implemented. |
| Downloaded cosmetic/model bytes to clients | Website publication validation plus each consumer | Apply size/schema checks and verify exact hashes before parsing, caching, or rendering. |
| Native ABI/JNI calls | Maple-UI FFI and host adapter | Validate lengths, versions, enum/range values and ownership. Pair allocations with the documented free function. |

## Required practices

- Treat every network, file, environment, database, model, image, and IPC value as untrusted.
- Enforce authentication and authorization in server-side routes/services. Never accept a client UUID, role, price, entitlement, or staff flag as proof.
- Keep session cookies HttpOnly and apply CSRF/origin checks to cookie-authenticated mutations. Keep bearer token scopes narrow; read-only mod tokens must not reach mutation routes.
- Verify webhook signatures over the specified raw request bytes, timestamp/replay windows, and idempotency rules before effects.
- Validate redirects, URLs, asset hosts, package versions, content type, length, and SHA-256 at the boundary that consumes them.
- Use parameterized SQL and transactional/idempotent changes. Migrations must preserve data and be reviewed against both supported dialects.
- Secrets belong in runtime secret stores or ignored local environment files. Do not commit them, print them, place them in frontend bundles, or include them in diagnostics.
- Fail closed on invalid authorization, corrupt content, unsupported required capabilities, missing hashes, and ambiguous identity.
- Review Tauri commands, Java native methods, FFI pointers, process execution, archive extraction, file paths, and dynamically loaded libraries as privileged boundaries.

## Maple-specific inspection

For Website work, inspect server/routes, server/services, server/utils/cookies.ts, server/config/env.ts, server/db, and the exact route registration. For launcher work, inspect Tauri capabilities/CSP, native commands, credential storage, and frontend invoke call sites. For mod work, inspect the service/client adapter and the thread on which it runs. For Maple-UI, inspect the C header, FFI implementation, buffer limits, parser validation, and matching consumer code.

## Common failure patterns

- Treating frontend validation or hidden controls as access control.
- Trusting a UUID or entitlement in the request body instead of resolving the authenticated principal.
- Logging tokens, OAuth codes, signed URLs, raw secrets, or personal data in errors.
- Broadening CSP/CORS or asset host lists to silence a browser error.
- Loading downloaded models before package and asset hashes pass.
- Reusing a migration number for different SQL or assuming a ledger row proves schema state.
- Making a code path privileged because it is only used by staff UI.

## Security change report

State the affected trust boundary, attacker-controlled inputs, server-side enforcement, failure behavior, data/secret handling, tests run, and any remaining exposure. Link each finding to source paths and line numbers when possible.
