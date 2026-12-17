> **Historical evidence only—not launch authority; see [PRODUCT-SPEC.md](./PRODUCT-SPEC.md).**

# Export and print verification matrix

**Recorded:** 2026-12-02 (completed pass).  
**Harness:** `pnpm --filter @myskolos/web exec node --import tsx ../../scripts/export-print-matrix-verify.mjs`  
**Evidence (Target A, local acceptance School A):** `.playwright/export-matrix-evidence/2026-12-02/` (CSVs, PDFs, `results.json`).  
**Legend:** NOT RUN | PASS | FAIL | BLOCKED | N/A

| Module | Page | SS-REF | Control | Format | Role | Server route | Test performed | Result | Evidence / limitation |
|---|---|---|---|---|---|---|---|---|---|
| Attendance | `/app/attendance` | 005 | Print register | print CSS + PDF capture | school_admin | client `window.print` | Opened class register (`JSS 1A`, 5 pupils); clicked Print; `@media print` hid `.ms-att-no-print`; footer `school-local data`; Playwright PDF 124KB | **PASS** | `attendance-register-print.pdf` |
| Attendance | `/app/attendance` | 005 | Print register | print CSS | teacher | client `window.print` | Teacher session: same class/date; Print control enabled after register load (no separate PDF captured) | **PASS** | `attendance_print_register_teacher` in `results.json` |
| Reports | `/app/reports` attendance tab | 016–054 | Export → CSV | CSV | school_admin / teacher | `GET /api/v1/performance/export?tab=attendance` | Downloaded CSV 16 lines; headers week columns; parent `403`; School B session on School A host `401` | **PASS** | `attendance-export.csv`; Cache-Control private |
| Reports | `/app/reports` | 038 | Export recording tab | CSV | school_admin / teacher | `…tab=recording&format=csv` | 16 data lines; class/missing-register columns; parent denied; cross-tenant denied | **PASS** | `recording-export.csv` |
| Reports | `/app/reports` | 038 | Export academic tab | CSV | school_admin / teacher | `…tab=academic&format=csv` | 3 lines (`Class,Issued cards,Average %`); parent denied | **PASS** | `academic-export.csv` |
| Reports | `/app/reports` | 038 | Export enrolment tab | CSV | school_admin / teacher | `…tab=enrolment&format=csv` | 6 lines; level roll counts; parent denied | **PASS** | `enrolment-export.csv` |
| Reports | RPT-01 legacy | 016–054 | Attendance report CSV | CSV | school_admin | `GET /api/v1/reports/attendance.csv` | `from=2026-09-01` `to=today`; 7 rows; bursar `403 REPORT_ROLE_REQUIRED` | **PASS** | `reports-attendance-legacy.csv` |
| Staff | `/app/staff` | 046 | Export directory | CSV | school_admin | client from list API | 14 table rows ↔ 14 CSV data rows; quoted fields; headers Name…Status | **PASS** | `staff-directory.csv` |
| Students | `/app/students` | 048 | Export directory | CSV | school_admin | client from filtered list | 25 visible ↔ 25 CSV rows; schema `admissionNumber,…,status` | **PASS** | `myskolos-students-2026-12-02.csv` |
| Fees | `/app/fees` expenses | — | Export + Print | CSV / print PDF | bursar | `GET /api/v1/ledger/expenses.csv` | CSV 200 (3 lines incl. header); expenses print PDF 106KB; parent CSV `403` | **PASS** | `ledger-expenses.csv`, `fees-expenses-print.pdf` |
| Behaviour | `/app/behaviour` | 020 | — | — | — | — | No export/print control in product (screenshot mock only) | **N/A** | — |
| Imports | `/app/imports` | 022 | Template download | CSV | school_admin | `GET /api/v1/imports/*-template.csv` | Students + teachers templates; UTF-8 BOM; comma-separated (not binary XLSX) | **PASS** | `students-import-template.csv`, `teachers-import-template.csv` |
| Report cards | `/app/report-cards` | — | PDF download | PDF | school_admin | `GET /api/v1/report-cards/…/pdf` | Acceptance tenant: no class board / no issued PDF links | **BLOCKED** | Need issued cards in Target A data; rerun after gradebook release (no seed change without approval) |

## Checks applied (all applicable rows)

- **Output inspected:** file bytes/CSV parsed, not button visibility alone.  
- **Permissions:** parent denied on performance exports; bursar denied legacy attendance report; parent denied ledger CSV.  
- **Tenant isolation:** School B cookies on School A host → `401` on performance export (not School A CSV body).  
- **Sensitive data:** exports are school-local synthetic (OD-43); staff/student CSVs contain directory fields only (no TOTP/passwords).

## Multi-campus branch switcher (screenshot scope) — **PASS 2026-12-02** (fixture rolled back same day)

| Item | Result |
|---|---|
| **Applicability** | In-school branch switcher (EX-11); same tenant DB only. |
| **Fixture (School A only)** | `packages/db/src/scripts/local-acceptance-second-campus-fixture.ts` — adds `ACCEPT-FIX-B` (active) + `ACCEPT-FIX-INACT` (inactive). State: `%LOCALAPPDATA%\MySkolOS\local-acceptance\campus-fixture-state.json`. Rollback: `node --env-file=.env --import tsx packages/db/src/scripts/local-acceptance-second-campus-fixture.ts rollback` (from `packages/db` cwd with absolute `.env` path). **Rollback 2026-12-02:** `operationalCountsMatchBefore: true`; live snapshot = single `MAIN`. |
| **API** | While fixture applied: `multiBranch: true`, campuses `Main campus` + `Local Accept Branch B`; `PATCH` valid/invalid/inactive/nonexistent; operational counts unchanged (41 pupils, 8 invoices, 5 posted payments). Post-rollback: `node scripts/screenshot-ex-smoke-api.mjs` → `workspace_api` `multiBranch: false`, `campusCount: 1`. |
| **Cross-tenant campus ID** | **PASS** — School B session (`accept-b.lab.localhost`) `PATCH /api/v1/school/workspace/campus` with School A–only UUID `4435db0a-4a7a-4765-99d2-6a9cc13967da` (`ACCEPT-FIX-B`) → `403` / `CAMPUS_NOT_FOUND` / message `Unknown campus`; no foreign name/code in body; School A & B workspace selection unchanged. Evidence: `.playwright/campus-switcher-evidence/2026-12-02-cross-tenant/cross-tenant-evidence.json`; also `patch_foreign_tenant_campus_id` in `campus-switcher-verify.mjs`. |
| **Regression (repeatable)** | `packages/db/src/integration/workspace-campus-isolation.test.ts` (tenant DB); `apps/api/src/e2e/workspace-campus-isolation.e2e.test.ts` (HTTP, provisioned tenants + exclusive campus). Focused local harness (requires fixture re-apply): `node scripts/campus-cross-tenant-verify.mjs`. |
| **School B** | `GET /api/v1/school/campuses` → one active `MAIN`; no fixture codes (before and after rollback). |
| **Browser** | Branch dropdown visible while fixture applied; options *All branches*, *Main campus*, *Local Accept Branch B*; selection persists via `PATCH`. Evidence: `.playwright/campus-switcher-evidence/2026-12-02/`. |
| **Harness** | `pnpm --filter @myskolos/web exec node --import tsx ../../scripts/campus-switcher-verify.mjs` (needs fixture **applied** for full matrix). |

## Re-run

```text
pnpm --filter @myskolos/web exec node --import tsx ../../scripts/export-print-matrix-verify.mjs
```