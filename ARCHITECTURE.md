# Maple Website architecture

## Scope and current implementation

Maple-Website is both the Maple web application and the authoritative HTTP backend.

| Area | Owns | Key locations |
| --- | --- | --- |
| Web application | React 19, TypeScript, Vite, Tailwind, page composition and browser state | src |
| API composition | Express 5 middleware and route assembly | server.ts, server/app.ts |
| API behavior | Authentication, authorization, validation, business rules and response models | server/routes, server/services |
| Shared domain code | API and browser schemas, validators, formatting and ecosystem models | shared |
| Persistence | Database interface, PostgreSQL/SQLite adapters, migrations, transactions and startup locks | server/db |
| Asset storage | S3-compatible Cloudflare R2 access, asset URL policy and cosmetic package records | server/services/r2Storage.ts, cosmetic services |
| Vercel adapter | Node function entry, API bundling and build orchestration | api/index.js, scripts, vercel.json |

The browser does not own account authority. Route handlers compose middleware and call services; services resolve the principal, enforce policy, and perform database/provider work. Keep domain behavior out of duplicated frontend-only rules.

## Identity, authorization and data

Website account sessions are cookie based and resolved server side. Cookie mutations use CSRF/origin controls. Launcher and mod bearer tokens are separate scopes; the mod scope is read-only. Staff access is verified server-side. Minecraft identities are derived from verified session/token state rather than trusted request body identifiers.

PostgreSQL and SQLite are supported through MapleDatabase. Migration execution uses database-specific locking/transaction behavior; SQLite in-process serialization is not a cross-process lock. Migration changes must inspect both dialects and realistic pre-existing history.

The Website talks to providers including Microsoft/Discord, Tebex, SMTP, Minecraft services, and R2. Keep provider secrets in runtime configuration and isolate external I/O behind existing services/injection points. Cosmetic publication validates source and immutable runtime package assets; consumers still verify package and asset hashes.

## API and documentation

Runtime endpoint schema code is in server/docs/openApiSpec.ts. Route implementation is in server/routes; business behavior is in server/services; shared domain validators live in shared. docs/API_CONTRACT.md and docs/openapi.json are useful references but are not proof of current route behavior. Verify contract changes against implementation and all Client consumers.

## CI and unresolved decisions

The current Website workflow runs Bun/TypeScript checks, tests with PostgreSQL service coverage, build, API bundling, and pinned Maple-UI compiler artifact validation. Check the workflow itself for current job conditions and exact environment.

Known gaps:
- The assessed CI does not enforce synchronization between runtime OpenAPI, docs/openapi.json, hand-written API docs, and all Client schemas.
- Website owns the shared token source. The generator updates only marked shared-token regions in Website CSS, Client CSS/Java, and Maple-UI Rust outputs, preserving declarations outside those markers. Run the cross-repository token check after shared-token changes; it proves source synchronization, not visual parity across hosts.
- PostgreSQL and SQLite behavior must remain separately evidenced for migrations and SQL semantics.
- Vercel Preview or local build success does not prove staging integrations or production readiness.

Older docs include audits and endpoint inventories. Re-check each claim against current code before using it as an invariant.
