> **Historical evidence only—not launch authority; see [PRODUCT-SPEC.md](./PRODUCT-SPEC.md).**

# Implementation log

**Purpose:** Changes actually made for the UI modernisation, and how they were checked.  
**Status hub:** `MYSKOLOS-PROJECT-HANDBOOK.md`. This log is not a test certificate for the whole product.  
**Recorded:** 2026-11-30.

## 2026-11-30 — Working records only

**Change:** Added `CODEBASE_AUDIT.md`, `UI_REFERENCE_ANALYSIS.md`, `FEATURE_GAP_REGISTER.md`, `IMPLEMENTATION_APPROVALS.md`, and `IMPLEMENTATION_LOG.md` at the repository root.

**Application code:** none.

**Tests:** not run. No page, API, or schema changed.

**Not claimed:** no screen was modernised, and no gap from a screenshot was closed.

## 2026-11-30 — Daily attendance reasons

**Change:** School migration `093_attendance_absence_reason.sql` adds `absence_reason` and `absence_authorised` to the existing daily register. Present and late clear both. Excused is always authorised. Absent is unauthorised unless the marker sets authorised. The mark screen shows the reason and the authorised checkbox only to the same admin or teacher who can already save that class.

**Security:** The save body is checked against an allowlist. An unknown reason is rejected. The register reader list is unchanged, so parents, students, and finance do not receive the reason. The subject-period register does not store a reason.

**Limitation:** Attendance charts and report tabs still do not count these reasons. Existing school databases pick up the columns the next time school migrations run. A register saved before that migration cannot store a reason.

**Tests:** `pnpm --filter @myskolos/db exec node --import tsx --test src/unit/attendance-rules.test.ts` — 3 pass, 0 fail. At the time of this entry the live register and the browser had not been checked. That check is recorded in the 2026-12-01 verification section.

## 2026-11-30 — Reverse a student import

**Change:** School migration `094_import_reversal.sql` allows an import job and its rows to be marked reversed. `POST /api/v1/imports/:jobId/reverse` withdraws each pupil that import created. It does not delete the pupil. The import page shows Reverse this import only for a committed student import.

**Security:** The same school-admin check as commit. The session is read again immediately before the write. A guardian or teacher import is refused. If any created pupil already has attendance, an invoice, a payment, an assessment mark, or a behaviour link, the whole reversal rolls back.

**Tests:** `pnpm --filter @myskolos/db exec node --import tsx --test src/unit/import-mapping.test.ts src/unit/attendance-rules.test.ts` — 6 pass, 0 fail. At the time of this entry that covered the reversal rule only. The live withdraw, rollback, and browser button are recorded in the 2026-12-01 verification section.

## 2026-11-30 — Audit log IP address

**Change:** School migration `095_school_audit_client_ip.sql` adds nullable `client_ip` to `school_audit_events`. A before-insert trigger writes the address from the database session, overwriting any address supplied in the insert. The API sets that session value from the socket, or from the last valid `X-Forwarded-For` hop when the socket is loopback and `HTTPS_TRUSTED_PROXY=1`. `GET /api/v1/school/control-centre/audit-events` returns the address only after a `school_admin` check. The existing Control Centre security page shows the column.

**Tests:** `pnpm --filter @myskolos/db exec node --import tsx --test src/unit/client-ip.test.ts src/integration/school-audit-ip.test.ts` — 4 pass, 0 fail. The database test used two temporary databases and dropped them.

**Applied:** `pnpm migrate:schools` on 2026-11-30. Both active local schools recorded `095_school_audit_client_ip` and are up to date. The same run also applied the pending `092`, `093`, and `094` migrations. `client_ip` is a nullable `inet` column and the insert trigger is present. Before any new request, School A had 287 audit rows and School B had 5, all with no address.

**Live check:** The API on `127.0.0.1:4000` stored `127.0.0.1` for a new audit row. A spoofed `X-Forwarded-For` was ignored. A school admin received the address. Teacher, bursar, parent, and student received `403 AUDIT_FORBIDDEN` with no address. School B’s admin list did not contain School A’s new row. The Security page in a headless browser showed the IP column, `127.0.0.1` on new rows, and “Not recorded” on older rows. A teacher opening that page was refused and did not see an address.

**Proxy:** `HTTPS_TRUSTED_PROXY` stays unset. The API listens on `127.0.0.1`, the public URL is HTTP, and the web proxy strips `X-Forwarded-For` without setting a replacement.

## 2026-12-01 — Attendance and student-import reversal verification

**Change:** none. The existing register and the existing student-import reversal were checked against the running API, School A’s PostgreSQL database, and a headless browser. School B was used only to confirm one school cannot read the other’s register or import.

**Attendance:** On JSS 1A for 2026-12-01, present, late, each allowed absence reason, an unauthorised absence, an authorised absence, and excused were saved and read back from `attendance_records`. Excused stayed authorised when the request tried to send unauthorised. A present mark with a reason was refused (`403 ATTENDANCE_REASON_INVALID`) and an unknown reason was refused (`400 ATTENDANCE_INVALID`); the stored row did not change. The test session was then deleted. `attendance_sessions` for that date was 0 afterwards.

**Permissions:** The form teacher could read and save a reason on that class (`200`) and was refused on another class (`403 REGISTER_SCOPE_REQUIRED`). Bursar, accounts, parent, and student were refused the register (`403 REGISTER_SCOPE_REQUIRED`) and the response did not contain a reason or an authorisation flag. A parent history request was the same refusal. School B’s admin received `403 CLASS_NOT_FOUND`.

**Reports and dashboard:** `GET /api/v1/reports/attendance` for that date returned present 0, absent 0, late 0, excused 1 while the only saved mark was excused, and the report body did not contain a reason. The bursar was refused the report (`403 REPORT_ROLE_REQUIRED`). `GET /api/v1/school/dashboard/overview` moved from 0 sessions to 1 when the test session existed and back to 0 after it was removed.

**Browser:** A school admin selected absent with Illness, left Authorised absence unchecked, saved, and saw the same values after reload. Excused was then saved; the request body carried `absenceAuthorised: null` and the reloaded summary showed Excused 1. A parent opening Attendance did not see Authorised absence. The form teacher saw Load register. The test mark was removed afterwards.

**Import reversal:** A committed two-pupil student import was reversed by the school admin. Both profiles remained and both were `withdrawn`. One `import.reverse` audit row was written. A second reverse returned the already-reversed job and did not add another audit row or change the pupils. An uncommitted student import returned `403 IMPORT_NOT_COMMITTED`. The teacher received `403 IMPORT_ADMIN_REQUIRED`. School B received `403 IMPORT_NOT_FOUND`. Guardian and teacher uploads returned `403 IMPORT_REVERSE_UNSUPPORTED`.

**Blockers:** Attendance, an invoice, a payment, an assessment mark, and a behaviour link were each placed on one pupil of a separate two-pupil import. Each reverse returned `403 IMPORT_REVERSE_BLOCKED` and both pupils stayed `active`. After the attendance, mark, and behaviour rows were removed, those imports reversed and the pupils were withdrawn. The invoice and payment rows cannot be deleted, so those four pupils remain active and those two imports remain committed.

**Browser imports:** Reverse this import withdrew a committed student import and the success text said the pupils remain and are withdrawn. A committed import with attendance showed the refusal text and did not show the success text while the pupils were still active. After that attendance row was removed, the same button reversed the import. A teacher opening Imports was told a school administrator is required.

**Unit tests the same day:** `pnpm --filter @myskolos/db exec node --import tsx --test src/unit/attendance-rules.test.ts src/unit/import-mapping.test.ts` — 6 pass, 0 fail.

**Not claimed:** charts were not changed. The audit IP behaviour was not retested. This is not a production or live-data result.

**Leftovers:** Recorded in `PROJECT_OUTSTANDING_ISSUES.md`. No confirmed defect. The four synthetic invoice and payment pupils stay active because those money rows cannot be deleted.

## 2026-12-02 — Home dashboard

**Change:** The existing `/app` home now includes one board for the school administrator and a smaller copy for a form teacher. No second home page and no new database migration. `GET /api/v1/school/dashboard/overview` and `GET /api/v1/school/dashboard/teacher` gained a `home` object. The first class query used a column that does not exist (`grade_levels.name`). It was corrected to `display_name` before the live check passed.

**Figures:** Pupils are enrolled rows for the current year. Today’s attendance and the five-week bars count saved marks: present, late, absent, and excused. Excused is included in the attending percentage and drawn separately from absent. Homework is published tasks due within seven days. Open behaviour is a count of open incidents, school-wide for an administrator and only incidents the teacher created or was assigned. Classes use the school’s own level and class names. Subject averages and class averages come only from issued report cards. Events are the next calendar rows, title and date only. Notifications are the existing list for the signed-in person.

**Security:** The overview route stays limited to `school_admin`. The teacher route stays limited to a teacher or a school administrator. The home payload does not select absence reasons. Parents and the bursar received `403 ROLE_REQUIRED`. School B’s administrator received a separate board with 0 pupils.

**Tests:** `pnpm --filter @myskolos/db exec node --import tsx --test src/unit/home-board.test.ts` — 1 pass, 0 fail. Live API against School A matched PostgreSQL for today’s marks (all zero) and open behaviour (0). The response had 5 weeks, 4 classes, 1 subject average, and 1 event. The teacher board reported 5 pupils. A headless browser then showed the administrator board, the same board at a 390-pixel width, the teacher wording “Enrolled in your form classes”, and no school attendance board for the bursar.

**Not claimed:** Shortcut destinations were not opened. The full API end-to-end folder was not run. A midnight date-boundary was not tested. This is not a production result.

## 2026-12-02 — Enrolment and students

**Change:** The existing students, admissions, academics, and import pages now show the enrolment overview, directory filters, class list, and the one import pipeline. No new pupil table and no second import. `GET /api/v1/students/board` counts stored pupils, classes, and the current term. The directory can filter by status, level, form, campus, and class. An enrolment photo sent with purpose `enrolment_photo` is limited to a JPG or PNG of 2MB. Bulk enrolment stays the existing import, including reversal. The directory no longer opens the older row-by-row CSV create.

**Not added:** Enrolment steps 2–5, because those screens were not supplied. SMS and parent notification stay not configured. A pupil with the same name and date of birth is still allowed when the admission number is different. That was already the rule.

**Tests:** `pnpm --filter @myskolos/db exec node --import tsx --test src/unit/enrolment-board.test.ts` — 2 pass, 0 fail. Live School A: the board returned 200 with 13 active pupils, matching a direct count of active pupil rows; 5 stage rows and 15 classes. School B returned 200 with 0 pupils. A bad campus id returned 403. A parent create returned 403 `ROLE_REQUIRED`. An enrolment photo that was not a JPG or PNG returned 403 `FILE_TYPE_REJECTED`. A JPG larger than 2MB returned 403 `FILE_TOO_LARGE`. A headless browser signed in as the school administrator and saw Active pupils, the KG–SSS heading, both Bulk enrolment links, the same pupils heading at 390 pixels wide, and the Classes heading on Academics.

**Not claimed:** Each directory filter was not clicked. Class reassignment was not submitted in the browser. Admissions was not opened in the browser. A new import was not committed. The full API end-to-end folder was not run.

## 2026-12-02 — Assessments, results, and academic performance

**Change:** The existing assessment form now includes the date the API already accepts, plus search and status on the list. Results and Reports show class and subject averages from issued report cards only. The same `GET /api/v1/performance/academic` query was extended with subject rows from the issued card payload. No second mark store, no new grading rule, and no migration.

**Not added:** Pass rate, rank, highest, lowest, grade bands, retakes, and a grading scale of A*–U. Those rules are not defined. Homework was not changed. Draft result snapshots are still drafts and are not drawn on the performance chart.

**Tests:** Live School A `GET /api/v1/performance/academic` returned 200 with `releasedOnly: true`, source `issued_report_cards`, 2 classes and 1 subject. The report-card table had 5 issued cards and no other status. A parent received 403 `PERFORMANCE_FORBIDDEN`. School B had no academic term, so that school’s academic route was not called. A headless browser signed in as the school administrator, opened Add assessment, saw the date field, still saw Save assessment at 390 pixels wide, and saw “Issued report cards only” on Results.

**Not claimed:** A new score was not saved. A result snapshot was not generated or released. A teacher was not opened in the browser. The full API end-to-end folder was not run.

## 2026-12-02 — Behaviour

**Change:** The existing behaviour page now shows counts for the incidents that person may see: total, open, decided, and a month count. The list can be searched and paged. The narrative stays on the incident the person is allowed to open. No new table and no new status. Categories, severity, rewards, and a behaviour score were not added because they are not stored.

**Security:** The counts use the same rule as the list. A school administrator sees the school. A teacher or health officer sees incidents they created or were assigned. Parents, students, and finance staff are still refused the list.

**Tests:** School A and School B both had 0 incidents. The administrator summary matched that count: total 0, open 0, decided 0. Parent, student, bursar, and accounts received 403 `BEHAVIOUR_FORBIDDEN`. The teacher and health officer received 200 with 0 incidents. School B received 200 with 0. A headless browser signed in as the school administrator and saw “Incidents by month”, “Decided”, and the line that this is not a behaviour score, including at 390 pixels wide.

**Not claimed:** No incident was created, assigned, or decided in this check, so a teacher opening another person’s narrative was not retried against a live row. The full API end-to-end folder was not run. The home dashboard was not opened again.

## 2026-12-02 — Central Reports Hub

**Change:** `/app/reports` is now one catalogue of the reports this school already has. Each card opens an existing page: recording, academic averages, report cards, result snapshots, attendance, the class register, enrolment counts, the student directory, behaviour, fees, payments, payroll, the staff directory, and the library. The four performance tabs and their existing export stay on the same page for a school administrator or a teacher. Finance, a health officer, and a librarian can open the hub from their existing menus. A parent still sees a refusal.

**Not added:** No new report table, no new calculation, and no migration. A custom field picker was not built. Timetable, homework, and staff-satisfaction reports are not shown. Leave requests stay on the leave page because that page is not a report.

**Security:** The cards are chosen from the signed-in roles. The performance API still refuses a parent, bursar, health officer, and librarian. An export uses the existing download, which is private and not stored for later guessing. A School B session presented to School A was refused.

**Tests:** `node --import tsx --test "src/app/(product)/app/reports/reports-catalogue.test.ts"` — 5 pass, 0 fail. Live School A academic report returned 200 with `releasedOnly: true` and source `issued_report_cards`. The administrator attendance CSV export returned 200, `text/csv`, `private, no-store`. The teacher export returned 200 and was smaller. Parent, bursar, health officer, and librarian received 403 `PERFORMANCE_FORBIDDEN` on the report and on the export. School B had no academic term. School B’s session on School A’s host returned 401 `SESSION_INVALID`. A headless browser signed in as the school administrator, saw the 14 cards, searched “payroll” and opened Payroll, opened the academic tab and saw “issued report cards only”, filtered Finance, and still saw the search at 390 pixels wide. The bursar saw only Accounts and ledger, Payments, and Payroll. The parent saw the refusal and no cards.

**Not claimed:** The on-screen Excel and PDF buttons were not clicked. The teacher, health officer, librarian, and student were not opened in the browser. Every card was not opened. The full API end-to-end folder was not run.

## 2026-12-02 — Staff directory

**Change:** The existing staff directory now shows counts for the statuses it already stores: total, active, invited, inactive, suspended, and HR only. Search includes the staff number. Filters cover role, status, and the department text already saved on a profile. The table shows name, staff number, department, role, email, and phone, 25 people at a time. A side summary counts teacher logins, other staff logins, and HR-only profiles. The profile form now includes the phone and address the API already accepts. The directory list no longer sends bank name or account number. Those stay on the individual profile, which remains school-administrator only.

**Not added:** No staff-group table, no employment-type catalogue, and no satisfaction score. Sex and campus are not stored on a staff profile, so they are not shown as filters. Leave was not turned into a staff status. Payroll, invitations, and role assignment were not redesigned.

**Security:** The directory and the profile stay limited to a school administrator. A teacher, parent, and bursar received 403 `ROLE_REQUIRED`. School B’s session on School A’s host received 401 `SESSION_INVALID`. A teacher opening one School A profile by its id also received 403.

**Tests:** `node --import tsx --test "src/app/(product)/app/staff/staff-summary.test.ts"` — 1 pass, 0 fail. Live School A directory returned 200 with 14 people (10 active, 4 invited) and no bank fields. One profile’s department was saved and then put back; the read-back matched the original. A headless browser signed in as the school administrator, saw Total, Department, the note that a satisfaction score is not stored, a search with no match, the profile phone and bank fields, and the search at 390 pixels wide. The teacher browser showed “The staff directory requires a school administrator.”

**Not claimed:** A new invitation and a new HR profile were not created. The compensation form was not saved. The department dropdown was not used on the one stored department. Next page was not clicked because the school has 14 people and the page size is 25. The full API end-to-end folder was not run.

## 2026-12-02 — Settings

**Change:** `/app/control-centre` is now the school Settings page. The cards that were already there are grouped: school profile, academic configuration, attendance, communication, finance, security, and the other existing controls. School setup, academics, fees, and the bell schedule stay on their current pages and are linked from here. Email, SMS, WhatsApp, and Web Push show Not configured unless the stored status is “Connected and active”. Paystack shows Not configured. A submitted school bank request is not treated as a live connection. Quiet hours remain the existing save. The menu label is Settings. The address is unchanged.

**Not added:** No database restore, no backup button, no theme, no new provider, and no new settings store. Platform controls were not moved onto the school page. MFA was not given an off switch.

**Security:** The page and the channel list stay limited to a school administrator. A teacher received 403 `ROLE_REQUIRED` on the channel list and, in the browser, the refusal on Settings. School B’s session on School A received 401 `SESSION_INVALID`. The channel response used for the page did not contain a payment secret. Invalid quiet hours (`99:99`) were refused with 403 `VALIDATION_ERROR` and the saved times stayed as they were.

**Tests:** `node --import tsx --test "src/app/(product)/app/control-centre/settings-catalogue.test.ts" "src/app/(product)/app/control-centre/ctrl-kit.test.ts"` — 5 pass, 0 fail. Live School A channels were all Not configured. Saving the current quiet hours returned 200 and the read-back matched. A headless browser signed in as the school administrator, saw Settings, saw “Live card payments stay off”, saw no Restore Database, opened School details, and still saw search at 390 pixels wide.

**Not claimed:** Every settings card was not opened. A school name was not edited. The quiet-hours form was not clicked in the browser; the save was the API call above. The full API end-to-end folder was not run.

## 2026-12-02 — Hardening review

**Scope:** Review of OI-01 through OI-13. Two confirmed wording and date defects were corrected. No new module, report, chart, or settings store.

**OI-01:** Read-only count on School A. The four named synthetic pupils are still active. Together they have 2 issued invoices and 1 posted payment. School B has none of those names. They were not withdrawn or deleted.

**Migrations:** School A and School B both have `093_attendance_absence_reason`, `094_import_reversal`, and `095_school_audit_client_ip` in `schema_migrations`. The control-plane `schema_version` column still reads `001_init`. The school databases use the migration table, not that column, for these files. No database was reset.

**Day boundary:** The older home overview counted today’s sessions with the UTC date. The register and the newer home board already use Africa/Lagos. Both overview counts now use Africa/Lagos. At the check, Lagos wall time was 2026-12-02 03:34, so the UTC calendar date and the Lagos calendar date were the same day. A live crossing of local midnight was not watched.

**Payments wording:** `connected` still means a bank request was submitted. The label is now “Bank request submitted. Card payments are not live.” The green connected style follows `acceptPaystack`, which was false on School A. Live `GET /api/v1/school/payment-setup` returned that label and `acceptPaystack: false`. A headless browser on `/app/payments` showed the new sentence, showed “Successfully connected” zero times, and still showed the sentence at 390 pixels wide. Paystack was not turned on.

**Tests actually run:**
- `node --import tsx --test src/unit/client-ip.test.ts src/unit/attendance-rules.test.ts src/unit/home-board.test.ts src/unit/import-mapping.test.ts` from `packages/db` — 10 pass, 0 fail.
- `node --import tsx --test src/integration/payment-setup.test.ts` from `packages/db` — 1 pass, 0 fail.
- `pnpm exec node --import tsx --test --test-concurrency=1 src/e2e/school-dashboard.e2e.test.ts` from `apps/api` — 1 pass, 0 fail.
- `pnpm exec node --import tsx --test --test-concurrency=1 src/e2e/behaviour.e2e.test.ts` from `apps/api` — 1 pass, 0 fail. The log printed one invalid CSRF error during startup; the test still passed.
- `pnpm exec node --import tsx --test --test-concurrency=1 src/e2e/quiet-hours.e2e.test.ts` from `apps/api` — 1 pass, 0 fail.

**Not run:** The full 40-file API end-to-end folder. The Playwright payment-setup spec was updated and not executed; the live browser check above is separate. Browser clicks still listed as open under OI-02, OI-07, OI-08, OI-09, OI-11, OI-12, and OI-13 were not repeated in this pass.

## 2026-12-02 — Screenshot implementation audit (read-only)

**Scope:** Compare delivered UI to original reference PNGs. No code changes.

**Screenshots:** `reference-screenshots/` exists but holds **0** PNG files. OD-39 inventory lists **82** expected filenames. **0** images could be opened. A pixel-level audit is **not complete**.

**Work performed:** Read `UI_REFERENCE_ANALYSIS.md`, `FEATURE_GAP_REGISTER.md`, routes and modernised components; wrote `SCREENSHOT_IMPLEMENTATION_AUDIT.md` with inventory, logical-screen comparison, feature matrix, exclusions, and duplicate-system check.

**Not claimed:** Screenshot-by-screenshot visual sign-off, full multi-role browser re-walk, or that every mock control is matched.

## 2026-12-02 — Screenshot audit pass 2 (read-only)

**Screenshots:** **54** PNGs in `reference-screenshots/` (descriptive filenames). All 54 opened. The OD-39 **82** timestamped files are still absent.

**Browser:** Not run — `127.0.0.1:3000` timed out.

**Output:** `SCREENSHOT_IMPLEMENTATION_AUDIT.md` updated; `docs/evidence/OD-39/restored-screenshot-inventory-table.md` (SS-REF-001 … 054).

**Conclusion:** Partial visual match; approved functional scope largely delivered; exclusions and UI gaps documented. Not a claim of pixel-perfect completeness.

## 2026-12-02 — Screenshot completion (in progress — historical heading)

*The items below were logged during the implementation wave. Later sections on the same date record completion, verification, and closure.*

**Stage 1:** `SCREENSHOT_COMPLETION_IMPLEMENTATION_PLAN.md`, `INTENTIONALLY_EXCLUDED_FEATURE_DECISIONS.md` (EX-01–18), `EXPORT_PRINT_VERIFICATION_MATRIX.md` (inventory; browser NOT RUN).

**Subject attendance:** Real subject-period tables exist (migration 048). By-subject reporting uses `subject_attendance_sessions` / `subject_attendance_records`, not daily class marks.

**Implemented (attendance slice):**
- `packages/db/src/attendance-analytics.ts` — summary, trends, by-subject aggregates (no absence_reason in subject data).
- API `GET /api/v1/attendance/analytics/summary|trends|by-subject`.
- `/app/attendance` tabs: Register, Summary, Trends, Notes (`attendance-board.css`, `attendance-analytics-panels.tsx`).
- `/app/reports` attendance sub-tabs: Overview, By class, By subject.

**Test:** `pnpm --filter @myskolos/db exec node --import tsx --test src/unit/attendance-analytics.test.ts` — 1 pass, 0 fail.

**Owner-approved EX batch (2026-12-02):** EX-02–08, EX-12–13 documented in `INTENTIONALLY_EXCLUDED_FEATURE_DECISIONS.md`.

**Implemented:**
- Home KPIs: behaviour conduct %, on-track / achieving-target %, attendance today label (`home-kpi-metrics.ts`, `home-board.tsx`).
- Admin absence-reason aggregates (`absence-reason-analytics.ts`, attendance tab).
- Custom report builder allowlist (`custom-reports.ts`, reports UI).
- Staff catalogues + satisfaction (migration `096_staff_catalogues_satisfaction.sql`, staff APIs/UI).
- Enrolment wizard `/app/students/enrol` (5 steps).
- Settings integrations: real channel/Paystack/backup connected vs not connected (`integration-status`, `tenant-backup-status.ts`).

**Tests (ran):** `home-kpi-metrics.test.ts`, `attendance-analytics.test.ts` — pass; `settings-catalogue.test.ts` — pass.

**2026-12-02 local acceptance smokes (after dev clean restart):**
- `node scripts/screenshot-ex-smoke-api.mjs` — PASS (`home_kpis` 200, workspace, integrations, staff 096 routes, custom fields, platform `roleLabel`).
- `pnpm --filter @myskolos/web exec node --import tsx ../../scripts/screenshot-ex-smoke-browser.mjs` — PASS (home, control-centre integrations, enrol wizard, attendance absence-reason tab).
- **Fix:** dashboard 500 on acceptance — `home-kpi-metrics.ts` term start used `String(Date).slice(0,10)` (`Tue Sep 01`); hardened `sqlDateIso` + `school-dashboard.ts` `isoDate`.
- **Dev note:** `pnpm dev:api` now loads repo root `.env` via `node --env-file=../../.env` (previously failed env validation when env vars were not injected).

**Export/print matrix (2026-12-02):** `scripts/export-print-matrix-verify.mjs` — PASS (1 BLOCKED: report-card PDF without issued cards). Evidence: `.playwright/export-matrix-evidence/2026-12-02/`. Matrix updated in `EXPORT_PRINT_VERIFICATION_MATRIX.md`.

**Multi-campus + cross-tenant campus switch (2026-12-02):** Temporary second campus on **local-accept-a only** (`local-acceptance-second-campus-fixture.ts`). While applied: `campus-switcher-verify.mjs` **PASS** (`.playwright/campus-switcher-evidence/2026-12-02/`). **Cross-tenant:** School B `PATCH` with School A–only `4435db0a-4a7a-4765-99d2-6a9cc13967da` → `403 CAMPUS_NOT_FOUND`; evidence `.playwright/campus-switcher-evidence/2026-12-02-cross-tenant/`. **Regression:** `workspace-campus-isolation.test.ts` (db) + `workspace-campus-isolation.e2e.test.ts` (api) — PASS. **Rollback:** same fixture script `rollback` → counts match before (41 / 8 / 5); post smoke `workspace_api` `multiBranch: false`. **Defect fix:** `GET /school/workspace` null-safe `getSchoolProfile` in `school.controller.ts` (fresh provisioned tenants). School B unchanged.

**Not claimed:** 99% visual match, catalogue CRUD UI editors.

## 2026-12-02 — Homework, users, reports hub + attendance browser verify

**Visual (authorised, no new business rules):**
- SS-REF-042 — `homework-board.css`, split form/list layout, draft/published KPIs and status pills.
- SS-REF-052 — `users-board.css`, role count KPIs (no EX-01 deltas), role chips; no Super Admin / permission matrix tabs (excluded).
- SS-REF-038–039 — `reports-hub` hero, category tab strip, primary **Open report** buttons; honest copy (no mock pass-rate KPIs).

**Browser (Playwright, local acceptance):** `cd apps/web && pnpm exec node --import tsx ../../scripts/screenshot-completion-verify.mjs` — **PASS** (0 fail). Evidence: `docs/evidence/screenshot-completion/2026-12-02/` (`after/` screenshots + `reference/` copies + `verify-log.json`).

**Attendance E2E:** Register Summary/Trends/Notes; reports attendance five sub-tabs; summary **API vs UI** percent/mark match; teacher **403** on absence-reason API and no Absence reasons tab.

**Not claimed:** 99% pixel match to Riverside mock (side nav, student picker homework, multi-tab users shell, generate-first KPI row).

## 2026-12-02 — Final verification and sign-off preparation

**Documentation:** Reconciled `SCREENSHOT_IMPLEMENTATION_AUDIT.md`, `PROJECT_OUTSTANDING_ISSUES.md`, `FEATURE_GAP_REGISTER.md` (addendum); created `PROJECT_CLOSURE_REPORT.md`, `PROJECT_CLOSURE_EVIDENCE_INDEX.md`, `FINAL_VERIFICATION_REPORT.md`.

**This phase — tests actually run (no acceptance data mutation):**
- `node scripts/screenshot-ex-smoke-api.mjs` — **PASS**
- `cd apps/web && pnpm exec node --import tsx ../../scripts/final-verification-readonly.mjs` — **20/21 PASS** (harness used wrong KPI path once; smoke covers dashboard overview)
- `pnpm --filter @myskolos/db exec node --import tsx --test src/unit/attendance-analytics.test.ts src/unit/client-ip.test.ts` — **4 pass**
- `cd apps/api && pnpm exec node --import tsx --test --test-concurrency=1 src/e2e/school-dashboard.e2e.test.ts src/e2e/behaviour.e2e.test.ts src/e2e/quiet-hours.e2e.test.ts` — **3 pass** (provisioned test schools only)

**Not re-run this phase:** Full `apps/api` e2e glob; `export-print-matrix-verify.mjs`; `screenshot-completion-verify.mjs`; campus fixture tests.

**Sign-off posture:** Conditionally ready — authorised screenshot scope substantially complete; OI register partially closed; report-card PDF **BLOCKED**.

## 2026-12-02 — Attendance trends and reporting (screenshot phase)

**Subject-attendance gate:** **No new relationship required.** Daily register (`attendance_sessions` / `attendance_records`) and subject-period register (`subject_attendance_sessions` / `subject_attendance_records`, migration 048) already exist. By-subject reporting uses subject-period tables only (not inferred from class register).

**Implemented / extended:**
- `attendance-analytics.ts` — monthly trend buckets; `attendanceSchoolTrends`, `attendanceWeekdayProfile`, `attendanceClassComparisons`; denominator notes on all aggregates.
- API — `GET /attendance/analytics/school-trends`, `weekday-profile`, `class-comparison`; `trends` accepts `granularity=month`.
- Register UI — Summary/Trends/Notes; Trends granularity **Daily / Weekly / Monthly** (`attendance-analytics-panels.tsx`, `attendance-board.css`).
- Reports attendance — sub-tabs **Overview, By class, By student, Trends, By subject** (`reports-client.tsx`); `studentSummaries` on `performanceAttendance` (excused included in attended share).
- **Fix:** `performanceAttendance` student % now treats **excused** as attending (aligned with `attendedShare` / home KPIs).

**Tests (ran):**
- `pnpm --filter @myskolos/db exec node --import tsx --test src/unit/attendance-analytics.test.ts` — PASS (2).
- `pnpm --filter @myskolos/db exec node --import tsx --test src/integration/attendance-analytics.integration.test.ts` — PASS (1).
