---
name: maple-security
description: Use when implementing or changing authentication, authorization, session/token handling, validation, storage, downloads, native commands, secrets, or other Maple trust boundaries.
---

# Maple security

## Scope and responsibilities
Implement security controls at the boundary that owns the decision. Preserve least privilege and fail safely.

## Maple context
Website resolves Maple sessions, launcher/mod token scopes, staff authorization, entitlements, webhook authenticity, and data access. Client native code handles Microsoft/Minecraft auth and local credentials. Maple-UI parses bounded untrusted bytes and exposes a versioned native boundary; it does not authorize a player.

## Required inspection
Read SECURITY-STANDARDS.md. Trace the request from UI/host to server route/service or native command. Inspect cookies/CSRF, token scope, config parsing, rate limits, database transaction, URL/host allowlists, asset checksums, thread ownership, and current negative tests.

## Workflow
Name the attacker-controlled inputs and authenticated principal. Enforce authorization before side effects. Validate type, length, range, scheme, host, format, and hash as relevant. Avoid secrets in frontend bundles, logs, diagnostics, error strings, fixtures, and artifacts. Add tests for unauthenticated, wrong-scope, malformed, replayed, expired, unavailable, and corrupt inputs as relevant.

## Quality and verification
The trusted owner makes the final decision. Failure is bounded, observable without leaking data, and does not fall back to a weaker authority. Verify tests and inspect the diff for secret or validation regressions.

## Common failure patterns
Relying on hidden UI, trusting request UUIDs, broadening CSP/CORS, accepting redirects implicitly, logging token-bearing errors, parsing before hash validation, or weakening a check to make a test pass.

## Required report
Boundary, input/principal, enforcement location, failure behavior, sensitive data handling, tests, and remaining risks.

## References
SECURITY-STANDARDS.md, API-CONTRACTS.md, TESTING-STANDARDS.md.
