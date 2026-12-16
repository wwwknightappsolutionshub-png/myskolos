# Platform CC owner directive + F1.1 rollup schema

**Date:** 2026-12-03  
**Scope:** G0.1–G0.3 governance; F1.1–F1.4 rollup schema, worker job type, APIs, tests.

## Owner decisions recorded

- Comprehensive Platform CC modules (no thin shells).
- OD-13 **B4 aggregates only** — ADR-017.
- OD-29 **not** relaxed.

## Files

| Artifact | Path |
|---|---|
| Handbook | `MYSKOLOS-PROJECT-HANDBOOK.md` — Platform CC § 2026-12-03; confirmed decisions table |
| ADR | `docs/adr/ADR-017-od13-platform-aggregates-b4.md` |
| Rules | `.cursor/rules/00-core.mdc`, `85-local-completion.mdc` |
| Migration | `packages/db/src/migrations/control/025_tenant_usage_rollups.sql` |
| Rollup module | `packages/db/src/tenant-usage-rollups.ts` |
| Worker job | `apps/worker/src/job-processor.ts` type `tenant_usage_rollup` |
| APIs | `GET/POST …/platform/cc/tenants/usage`, `…/:id/usage`, `…/refresh` |
| CLI | `packages/db/src/scripts/run-tenant-usage-rollups.ts` |

## Test commands (PASS)

```text
cd packages/db
node --import tsx --test src/unit/tenant-usage-rollups.test.ts
node --import tsx --test src/integration/tenant-usage-rollups.integration.test.ts

cd apps/worker
node --import tsx --test src/job-processor.test.ts

cd apps/api
node --import tsx --test --test-concurrency=1 src/e2e/platform-cc.e2e.test.ts
```

Results (2026-12-04 local): through restore-drill history; platform-cc e2e **21/21**. Unit includes `platform-restore-drills.test.ts` 1/1.

## G0.5 navigation IA (same date)

- `PLATFORM_PRIMARY_TWELVE` + `PLATFORM_RAIL_SECTIONS` in `apps/web/src/lib/platform-control-centre.ts`
- `platform-nav.tsx` consumes rail sections; secondary modules nest under primary `navItems`
- Test: `apps/web/src/lib/platform-control-centre.nav.test.ts` (3 pass)

## P2.1 MRR dashboard (2026-12-03)

| Layer | Path |
|---|---|
| Service | `packages/db/src/platform-mrr.ts` |
| API | `GET /api/v1/platform/cc/billing/mrr` |
| UI | `/platform/billing/mrr` |
| Test | `packages/db/src/unit/platform-mrr.test.ts`; e2e in `platform-cc.e2e.test.ts` |

## P2.2 Feature flags (2026-12-03)

| Layer | Path |
|---|---|
| Migration | `026_platform_feature_flags.sql` |
| Service | `packages/db/src/platform-feature-flags.ts` |
| APIs | `GET/POST /platform/cc/feature-flags`, overrides, `…/:code/evaluate` |
| UI | `/platform/services/flags` |
| Enforcement | `platform_tenant_broadcasts`, `platform_usage_rollups`, `platform_mrr_dashboard` |
| Test | `platform-feature-flags.test.ts`; e2e `platform-cc` |

## P2.3 Support & Help (2026-12-03)

| Layer | Path |
|---|---|
| Migration | `027_platform_support_help.sql` |
| Service | `packages/db/src/platform-support-help.ts` |
| Platform APIs | `GET/POST /platform/cc/support/tickets`, messages, status; `…/kb`, `…/faqs` |
| School APIs | `GET/POST /api/v1/support/tickets` (+ kb/faqs published); `school_admin` |
| UI | `/platform/support` (Help desk; distinct from `/platform/support-grants`) |
| Test | `platform-support-help.test.ts`; e2e `platform-cc` |

## P2.4 School user fleet (2026-12-03)

| Layer | Path |
|---|---|
| Service | `getPlatformSchoolUsersFleet` in `tenant-usage-rollups.ts` |
| API | `GET /platform/cc/users/fleet` (+ existing `tenants/usage` with `platform_usage_rollups` flag) |
| UI | `/platform/users/fleet` |
| Test | e2e `platform-cc` school users fleet |

## P2.5 Schools registry + B4 (2026-12-03)

| Layer | Path |
|---|---|
| Service | `packages/db/src/platform-schools-registry.ts` |
| API | `GET /platform/cc/schools/registry` |
| UI | `/platform/schools` directory + detail modal rollups |
| Test | `platform-schools-registry.test.ts`; e2e `platform-cc` |

## N3.12 Usage aggregates report (2026-12-03)

| Layer | Path |
|---|---|
| Service | `packages/db/src/platform-usage-report.ts` |
| API | `GET /platform/cc/reports/usage`, `GET /platform/cc/reports/usage.csv` |
| UI | `/platform/reports` (B4 section + CSV download) |
| Test | `platform-usage-report.test.ts`; e2e `platform-cc` |

## N3.1 Webhooks registry (2026-12-03)

| Layer | Path |
|---|---|
| Migration | `028_platform_webhooks.sql` |
| Service | `packages/db/src/platform-webhooks.ts` |
| APIs | `GET/POST /platform/cc/webhooks/endpoints`, `GET /platform/cc/webhooks/deliveries`, `POST …/endpoints/:id/test` |
| UI | `/platform/services/webhooks` |
| Target A | Lab URL guard; optional sealed signing secret; delivery log (payload meta only) |
| Test | `platform-webhooks.test.ts`; e2e `platform-cc` (HTTP 204 stub listener) |

## N3.2 Import / export job monitor (2026-12-03)

| Layer | Path |
|---|---|
| Service | `packages/db/src/platform-import-export-jobs.ts` |
| API | `GET /platform/cc/jobs/import-export` (`tenantId`, `q` filters) |
| UI | `/platform/services/imports` |
| Privacy | Import job metadata and counts only; no row payloads; export jobs honestly deferred (CR-12) |
| Test | `platform-import-export-jobs.integration.test.ts`; e2e `platform-cc` |

## N3.6 Administrative audit history (2026-12-03)

| Layer | Path |
|---|---|
| Service | `packages/db/src/platform-admin-audit.ts` |
| APIs | `GET /platform/cc/audit/history`, `GET /platform/cc/audit/history.csv` |
| UI | `/platform/security-audit/history` |
| Privacy | Sensitive meta keys redacted; CSV has no meta column |
| Test | `platform-admin-audit.test.ts`; e2e `platform-cc` |

## N3.10 Operations health (2026-12-03)

| Layer | Path |
|---|---|
| Migration | `029_platform_maintenance_windows.sql` |
| Service | `packages/db/src/platform-operations-health.ts` |
| APIs | `GET /platform/cc/operations/health`, `GET/POST /platform/cc/operations/maintenance` |
| UI | `/platform/operations/health` |
| Honest scope | Sampled tenant `SELECT 1`, local private-file root, heartbeat/receipts, incidents, 7-day internal failure counts — not Contabo/APM/GA |
| Test | `platform-operations-health.test.ts`; integration; e2e `platform-cc` |

## N3.7 Security denials & grant audit (2026-12-03)

| Layer | Path |
|---|---|
| Service | `packages/db/src/platform-security-denials.ts` |
| API | `GET /platform/cc/security/denials` |
| UI | `/platform/security-audit/denials` |
| Honest scope | Platform IP failures + `support_grant*` audit + 15-minute burst flags; not SIEM; school denials stay school-scoped |
| Test | `platform-security-denials.test.ts`; e2e `platform-cc` |

## N3.4 API activity trends (2026-12-03)

| Layer | Path |
|---|---|
| Service | `packages/db/src/platform-api-activity.ts` |
| API | `GET /platform/cc/analytics/api-activity` |
| UI | `/platform/analytics/api-usage` |
| Honest scope | 7-day counts from audit/sessions/workers/webhooks — not HTTP logs or APM |
| Test | `platform-api-activity.test.ts`; e2e `platform-cc` |

## N3.8 Privileged-access review (2026-12-03)

| Layer | Path |
|---|---|
| Service | `packages/db/src/platform-privileged-review.ts` |
| API | `GET /platform/cc/users/privileged-review` |
| UI | `/platform/users/privileged-review` |
| Honest scope | Operator emails + privileged audit + session rows (no tokens, no school-user directory) |
| Test | `platform-privileged-review.test.ts`; e2e `platform-cc` |

## N3.9 Configuration-change history (2026-12-04)

| Layer | Path |
|---|---|
| Service | `packages/db/src/platform-config-history.ts`; upsert now records previous/new public values |
| APIs | `GET /platform/cc/config/history`, `GET /platform/cc/config/history.csv` |
| UI | `/platform/configuration/history` |
| Honest scope | Public keys only; secret keys still `CONFIG_SECRET_FORBIDDEN`; CSV has no value column |
| Test | `platform-config-history.test.ts`; e2e `platform-cc` |

## N3.12 leftover — lifecycle export and security trends (2026-12-04)

| Layer | Path |
|---|---|
| Service | `packages/db/src/platform-lifecycle-report.ts`, `packages/db/src/platform-security-trends.ts` |
| APIs | `GET /platform/cc/reports/lifecycle` (+ `.csv`); `GET /platform/cc/reports/security-trends` (+ `.csv`) |
| UI | `/platform/reports/lifecycle`, `/platform/reports/security-trends`; reports pack download buttons |
| Honest scope | Lifecycle CSV: slug/host/state/timestamps only (no `db_name` / `secret_ref`). Trends from control-plane auth attempts, denied audits, grants, break-glass, incidents — not SIEM |
| Test | `platform-lifecycle-report.test.ts`, `platform-security-trends.test.ts`; e2e `platform-cc` |

## N3.14 Unified action queue (2026-12-04)

| Layer | Path |
|---|---|
| Service | `packages/db/src/platform-action-queue.ts` |
| APIs | `GET /platform/cc/overview/action-queue`, `GET /platform/cc/overview/action-queue.csv` |
| UI | `/platform/action-queue` |
| Honest scope | Live rows: open incidents, open tickets, pending grants, break-glass without retrospective, schools in failure/offboarding states. Not a second task database. No pupil/finance rows. CSV omits ticket bodies and database credentials. |
| Test | `platform-action-queue.test.ts`; e2e `platform-cc` |

## N3.15 DPA follow-up tracker (2026-12-04)

| Layer | Path |
|---|---|
| Migration | `packages/db/src/migrations/control/030_platform_dpa_school_status.sql` |
| Service | `packages/db/src/platform-dpa-tracker.ts` |
| APIs | `GET /platform/cc/privacy/dpa`, `GET …/dpa.csv`, `POST …/dpa` |
| UI | `/platform/privacy/dpa` |
| Honest scope | Owner draft `docs/44` stays `owner_draft_recorded` / `not_claimed`. Per-school values are `not_started`, `copy_requested`, `copy_sent`, `blocked`. `accepted` is rejected. Not NDPA certification, not a published web agreement, not Target B. |
| Test | `platform-dpa-tracker.test.ts`; e2e `platform-cc` |

## Restore-drill history (2026-12-04)

The numbered N3 list was already recorded. Next catalog gap was Backup → Restore-drill history (`NOT_CONNECTED` while the API existed and the screen did not).

| Layer | Path |
|---|---|
| Service | `recordRestoreDrill` / `listRestoreDrills` in `packages/db/src/platform-control-centre.ts` |
| APIs | `GET/POST /platform/cc/restore-drills`; `POST /platform/cc/restore/execute` stays 403 |
| UI | `/platform/backup/drills` |
| Honest scope | Lab notes only. RPO/RTO minutes are the operator’s recorded figures, not a production recovery promise and not Contabo proof. Result `production_met` is rejected. |
| Test | `platform-restore-drills.test.ts`; e2e `platform-cc` |

## Phase 3 next

Numbered N3.1–N3.15 items on this schedule are recorded. Further catalog gaps remain (for example tenant export orchestration, retention engine, migration status). Do not treat those as production deploy work.

## Security pass on the new Control Centre slices (2026-12-04)

Fixes, not a production sign-off:

- Webhook test delivery no longer skips the address check when live targets are allowed. Metadata, private, and link-local addresses stay blocked. Redirects are not followed. URLs with embedded passwords are rejected.
- Operator CSV downloads prefix cells that start with `=`, `+`, `-`, or `@` so a spreadsheet does not treat them as formulas.
- Public configuration rejects bearer tokens, private keys, and database URLs. Audit screens redact those shapes, including values nested in lists.
- Page size and day-count query values that are not numbers fall back to a safe default.

Anonymous checks after the fix: the five new read routes returned **401**. Browser opens of `/platform/backup/drills`, `/platform/privacy/dpa`, and `/platform/action-queue` landed on platform sign-in. A signed-in click-through of the forms was not completed. Unit tests for the touched modules: **8/8**.

## Not claimed

- Production GA, Target B, or Contabo deploy.