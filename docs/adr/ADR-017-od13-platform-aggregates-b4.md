# ADR-017: OD-13 platform access — B4 aggregates only

**Status:** Accepted (owner 2026-12-03)  
**Deciders:** Product owner  
**Supersedes:** None (narrows platform console behaviour under existing OD-13 / ADR-008 grants)  
**Related:** OD-02, OD-13, OD-29 (unchanged), ADR-003, ADR-008

## Context

The Platform Owner Control Centre needs fleet visibility (growth, MRR, operational health) without creating a global school-user index or weakening database-per-school isolation. Prior guidance allowed only control-plane registry fields and grant-scoped school record access.

The owner chose **full production-ready modules** for platform areas (not thin nav shells) while keeping sensitive school records behind OD-13 grants.

## Decision

Adopt **OD-13 option B4 — aggregates only** for platform-operator views that span tenants:

1. **Allowed on the control plane (no grant):**
   - Per-tenant and fleet **counts** (students, teachers, guardians, staff, active school accounts) stored in `tenant_usage_rollups`.
   - SaaS billing aggregates (MRR, plan mix, subscription status) from control-plane tables only.
   - Support ticket metadata on the control plane (tenant id, subject, status) without pupil row payloads.
   - Auth/session **summaries** already persisted on the control plane.

2. **Still requires an approved OD-13 support grant:**
   - Row-level pupil, guardian, staff, or finance records in any tenant database.
   - School-admin PII profiles beyond non-identifying registry metadata.
   - Cross-tenant search by email, name, admission number, or similar identifiers.

3. **Forbidden:**
   - A global cross-tenant school-user table or search index (conflicts with OD-02 / ADR-003).
   - Relaxing OD-29 (BVN collection).

4. **Rollup mechanics:**
   - A worker reads each ACTIVE tenant database using registry-mapped credentials.
   - Only aggregate counts are written to the control plane; no pupil rows are copied.
   - Each run records `last_job_status`, optional error code, and timestamps; job history in `tenant_usage_rollup_jobs`.
   - Failed rollups do not fabricate stale counts as fresh success.

5. **Platform CC build standard:**
   - Modules ship with DB + API + UI + tests; catalog statuses reflect evidence.

## Consequences

- **Positive:** Honest fleet dashboards, MRR, and school growth metrics without grant friction for counts-only views.
- **Negative:** Rollup latency; operator must understand counts are as-of `last_refreshed_at`.
- **Security:** Negative tests must prove tenant A aggregates are not returned under tenant B context and that detail APIs remain grant-gated.
- **Follow-up:** F1.2 worker, F1.3 HTTP APIs, platform UI surfaces, e2e (see handbook § Platform CC 2026-12-03).

## Compliance notes

Aggregates reduce exposure but do not replace privacy review for Target B. No claim of NDPA compliance from this ADR alone.