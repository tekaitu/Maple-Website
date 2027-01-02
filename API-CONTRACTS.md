# Maple API and integration contracts

## Authority

Maple-Website owns Maple identity, authorization, entitlements, account data, persistence, and the HTTP API. Verify behavior in server/routes and server/services. The runtime OpenAPI model is implemented in server/docs/openApiSpec.ts; docs/API_CONTRACT.md and docs/openapi.json are additional documentation surfaces that must be checked against route code before use.

Maple-Client and Maple-UI are consumers. A UI label, cached state, package manifest, or request body does not create authorization. Additive API changes should preserve existing clients. Breaking changes require a versioned or explicitly coordinated migration with all consumers identified.

## Authentication and identity

- Website account sessions use the Maple session cookie and server-side session resolution. Cookie-authenticated writes require the applicable CSRF/origin protections.
- Launcher bearer tokens use the launcher scope. Mod tokens are read-only and must remain least-privilege.
- Staff operations use server-verified staff authorization and permission checks.
- Minecraft UUIDs must come from verified token/session state; never accept a request-supplied UUID as the authorized subject.
- Microsoft/Minecraft identity and a completed Maple website account are separate concepts. Consult current route code for which workflows require either one.

## Data and asset contracts

- Validate request bodies at the server boundary and define stable error/status behavior.
- Keep entitlement, purchase, and grant-source semantics in Website services/database transactions.
- Cosmetic package schema, canonicalization, required capabilities, hashes, and asset length are cross-repository contracts. Compare Website shared validators, Maple-UI parser, Client launcher parser/adapter, and Java mod adapter whenever they change.
- Publish immutable package versions; do not mutate bytes beneath an existing digest/version.
- UI transport/FFI contracts are separate from HTTP: the Maple-UI header and Rust implementation define ABI versioning, byte encoding, limits, and buffer lifetime.

## Contract workflow

1. Locate the server route and service that own the behavior.
2. Inspect the runtime API schema and existing Website tests.
3. Locate all TypeScript, Rust, and Java consumers before changing fields or errors.
4. Add or update consumer and server tests for valid, malformed, unauthorized, unavailable, and compatibility cases.
5. Update OpenAPI, the hand-authored contract docs, fixtures, and generated/client types only through their documented workflow.
6. Run contract-sensitive tests in every touched repository and report unverified consumers.

## Known enforcement gap

The repos contain runtime schema/API documentation and independent client models, but the assessed CI workflows do not establish a single generated, cross-repository contract check. Do not infer synchronization from similarly named types or passing repository-local tests. A future deterministic contract artifact/check should be added only after its canonical source and generation ownership are agreed.

## Unresolved ownership decision

No cross-repository canonical contract representation has been selected. Before selecting Website runtime OpenAPI or another schema as canonical, record evidence for: route/request validation and response/error behavior; auth scopes and binary/R2 asset semantics that a schema may not express; TypeScript, Rust, and Java consumer models and serializers; compatibility/versioning rules for optional fields and enums; and whether the proposed source can be deterministically checked in CI without network access or silently rewriting consumers. The decision must name the owning repository, schema owner, update workflow, compatibility policy, and consumer checks. Preserve the current runtime OpenAPI, hand-authored documentation, and consumer models until that evidence is reviewed.

## References

Maple-Website: `server/routes`, `server/services`, `server/docs/openApiSpec.ts`, `shared`, `docs/API_CONTRACT.md`, and `docs/openapi.json`. Maple-Client: `src/api`, `src-tauri/src`, and `fabric-mod` service/client adapters. Maple-UI: `crates/maple-ui-ffi/include` and `crates/maple-ui-cosmetics`.
