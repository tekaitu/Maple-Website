---
name: maple-security-audit
description: Use for a read-only Maple security review, threat assessment, authorization audit, secret exposure check, or trust-boundary assessment.
---

# Maple security audit

## Scope and responsibilities
Review existing code and configuration for exploitable trust-boundary weaknesses. Do not silently remediate during an audit; provide evidence and scoped fixes as a follow-up.

## Maple context
Prioritize Website server authorization and identity derivation, cookie CSRF protections, bearer scopes, staff routes, HMAC webhooks, database input, R2/object URL validation, Tauri commands/CSP, launcher credential handling, downloaded cosmetic validation, and JNI/C ABI memory limits.

## Required inspection
Read SECURITY-STANDARDS.md. Inspect route registration and service implementation, not only API docs or frontend controls. Trace each finding from input to sink and inspect tests, configs, CI, and relevant consumers. Check repository history only when it establishes a current invariant.

## Workflow
Build a short threat model: asset, attacker, entry point, trust boundary, impact. Test authorization predicates and negative paths by reading implementation and existing tests. Confirm alleged issues against current code. Rank findings by impact and exploitability; separate confirmed findings from questions.

## Quality and verification
Every finding includes exact file/line evidence, preconditions, concrete impact, and a reproducible scenario. State what you inspected and what could not be verified. Avoid speculative claims and broad rewrites.

## Common failure patterns
Reporting stale audit documents as current truth; confusing a missing scan workflow with a confirmed vulnerability; assuming a route is insecure without tracing middleware; including secrets or real personal data in evidence.

## Required report
Summary; findings sorted Critical/High/Medium/Low/Info; each with evidence, impact, preconditions, remediation direction; checked areas; and limitations.

## References
SECURITY-STANDARDS.md, ARCHITECTURE.md, API-CONTRACTS.md.
