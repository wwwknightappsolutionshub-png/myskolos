# Screenshot completion evidence — 2026-12-02

**Harness:** `cd apps/web && pnpm exec node --import tsx ../../scripts/screenshot-completion-verify.mjs`  
**Viewport:** 1440×900 Chromium (headless)  
**Tenant:** local acceptance School A admin; teacher scope check on School A teacher.

## Structure

| Folder | Contents |
|---|---|
| `reference/` | Copies of SS-REF-042, 052, 038 reference PNGs from `reference-screenshots/` |
| `after/` | Full-page captures of live app after this pass |
| `verify-log.json` | Structured PASS/FAIL rows |

## Attendance (`SS-REF-005`, `016–019`)

- Register: Summary, Trends (incl. Monthly granularity), Notes.
- Reports → attendance: Overview, By class, By student, Trends, By subject.
- API cross-check: Summary attending % and mark count match `GET /api/v1/attendance/analytics/summary`.
- Teacher: no Absence reasons tab; absence-reason analytics API **403**.

## Visual comparison (honest)

| SS-REF | Remaining vs reference |
|---|---|
| 042 | No per-student assignment grid, priority, attachments, or mock class header chips |
| 052 | Single directory page; no Roles/ACL/activity sidebar; no KPI % deltas (EX-01) |
| 038–039 | Card hub + live performance block; no fake pass-rate/attendance KPI row or PDF generate strip |

99% similarity **not** claimed — side nav and mock KPI chips intentionally omitted.