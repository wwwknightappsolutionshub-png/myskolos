> **Historical evidence only—not launch authority; see [PRODUCT-SPEC.md](./PRODUCT-SPEC.md).**

# Project outstanding issues

**Purpose:** Hold verification leftovers until the final hardening review. This is not a second roadmap and not a defect list.  
**Status hub:** `MYSKOLOS-PROJECT-HANDBOOK.md`. Product gaps stay in `FEATURE_GAP_REGISTER.md`. What was checked stays in `IMPLEMENTATION_LOG.md`.  
**Recorded:** 2026-12-01, after attendance, student-import reversal, and audit-IP checks on the local lab (synthetic data only).

The rows below keep their original findings. The hardening review on 2026-12-02 is recorded under each row and in the review section at the end. Two items were confirmed defects and were corrected: the payments page called a submitted bank request “Successfully connected”, and the older home overview counted today’s sessions on the UTC date. No cross-school leak, corrupted money row, or broken reversal was found in this review.

## How to read a row

| Kind | Meaning |
|---|---|
| Confirmed defect | The running app broke an approved rule. None are open. |
| Incomplete verification | A check was not done, or was done once and not repeated. The feature is not known to be wrong. |
| Temporary test data | Synthetic rows created only so a check could run. |
| Deferred cleanup | Those rows stay because removing them would delete posted money records or weaken a database protection. |

Posted means the school has issued the invoice or recorded the payment. Those rows are kept on purpose. Cleanup must not delete them and must not turn that protection off.

## Open items

### OI-01 — Four synthetic pupils left active

| | |
|---|---|
| Kind | Temporary test data, and deferred cleanup |
| Where | Local acceptance School A, class JSS 1A, 2026/2027 Academic Year |
| Found | 2026-12-01 student-import reversal check |

These four pupils were created to prove that an invoice or a payment blocks reversal. The reversal was refused, which is the approved rule. Both pupils in each import stayed active. The invoice and payment rows cannot be deleted: the database rejects that delete. They were left in place.

| Pupil name (synthetic) | What is protecting them |
|---|---|
| Blkinvoice208950 Labrev | Issued test invoice, and the fee schedule created for that check |
| Blkinvoice208951 Labrev | Same import. The invoice sits on the other pupil; this pupil stayed active because a refused reversal does not withdraw anyone in the batch |
| Blkpayment210590 Labrev | Posted test payment, plus the issued invoice that payment check also created |
| Blkpayment210591 Labrev | Same import. The payment sits on the other pupil; this pupil stayed active for the same batch rule |

Other `Blk` pupils from the same day were withdrawn after their blockers were removed. Sixteen withdrawn `Blk` profiles may still be in the database. Withdrawn-and-kept is the approved reversal result, not a cleanup target.

**Accepted until hardening:** do not delete the invoices or payments. A later cleanup may withdraw the four pupils only if a normal withdrawal is still allowed with those money rows present. If it is not, record that and leave the pupils.

**Hardening 2026-12-02:** Read-only. All four are still active. The group has 2 issued invoices and 1 posted payment. School B has 0 pupils with these names. They were not withdrawn, edited, or deleted. **Status: deferred cleanup. Still open. Financial protection stays in force.**

### OI-02 — Browser checks that were not repeated

| | |
|---|---|
| Kind | Incomplete verification |
| Found | 2026-12-01 |

The API and the database already covered these. The browser did not click them again.

- The form teacher’s save of an absence reason was stored in PostgreSQL. In the browser the teacher only reached the register page.
- The accounts role was refused the register by the API (`403`, no reason and no authorisation flag). That role was not opened in the browser.
- Guardian and teacher import files were refused by the reversal API. The imports screen hides Reverse for those jobs, and that hidden state was not clicked through in the browser.
- The accounts role was not included in the earlier audit-log browser check. Teacher, bursar, parent, and student were refused that log.

**Hardening 2026-12-02:** These browser clicks were not repeated. **Final verification 2026-12-02:** Read-only navigation harness PASS for many routes; teacher absence-reason tab + bursar overview denial re-checked. Register save with reason, accounts-role register, import reverse UI — **not** repeated. **Status: incomplete verification. Still open.**

### OI-03 — Suites not run for these slices

| | |
|---|---|
| Kind | Incomplete verification |
| Found | 2026-12-01 |

- The full API end-to-end folder was not run. The targeted register, reversal, report, and dashboard calls were run.
- Unit tests that did run: `pnpm --filter @myskolos/db exec node --import tsx --test src/unit/attendance-rules.test.ts src/unit/import-mapping.test.ts` — 6 pass, 0 fail. Audit IP unit and database tests had already passed on 2026-11-30 (4 pass, 0 fail) and were not repeated.
- Audit IP was not exercised again during the attendance and reversal check. The 2026-11-30 live check still stands: new rows stored `127.0.0.1`, a spoofed forwarded address was ignored, a school admin could see it, and the other school’s admin could not.

**Hardening 2026-12-02:** Unit tests for attendance rules, import mapping, the home board, and client IP were run again: 10 pass, 0 fail. The client-IP cases still ignore a spoofed forwarded address unless the peer is loopback and the trusted-proxy flag is on. Payment-setup integration: 1 pass. HTTP end-to-end: school dashboard 1 pass, behaviour 1 pass, quiet hours 1 pass. **Final verification 2026-12-02:** Re-ran `attendance-analytics` + `client-ip` unit (4 pass); re-ran same three HTTP e2e files (3 pass). Full `apps/api/src/e2e/**/*.e2e.test.ts` glob **not** run — provisioned ephemeral schools; safe in isolation but not executed as full folder against owner clock. New live audit row **not** written. **Status: incomplete for full API e2e folder; targeted suites passed.**

### OI-04 — Local audit address is the API socket

| | |
|---|---|
| Kind | Accepted for this lab. Review again before any public hosting. Not a defect. |
| Found | 2026-11-30 audit IP check |

`HTTPS_TRUSTED_PROXY` stays off. The API is on this computer and the public address is plain HTTP. The web app does not pass the visitor’s address through. The log therefore stores `127.0.0.1` for browser actions. Turning the proxy flag on here would let any program on this computer invent an address. Older audit rows have no address and the screen shows “Not recorded”. Payroll views do not show the column. That is the current rule.

**Hardening 2026-12-02:** The rule was not changed. The client-IP unit tests passed again, including the case that ignores a spoofed forwarded address. A new live audit row was not written in this pass. The 2026-11-30 live result still stands. **Status: accepted lab limitation.**

### OI-05 — Reason charts are still a product gap

| | |
|---|---|
| Kind | Already listed in `FEATURE_GAP_REGISTER.md`. Not a defect in the register that was verified. |
| Found | Recorded with the absence-reason work, and left unchanged on 2026-12-01 |

The daily register stores the reason and whether an absence was authorised. **Update 2026-12-02 (EX-04):** school_admin-only absence-reason **aggregates** (bar list, no pupil-level leakage) on `/app/attendance` → **Absence reasons** tab via `absence-reason-analytics.ts`. Not a parent/finance chart; SS-REF-001 donut-style school dashboard still not replicated pixel-for-pixel.

**Status: partial — admin aggregates implemented; mock reason donut page not duplicated; no change to register privacy rules.**

### OI-06 — Dashboard day boundary was not stressed

| | |
|---|---|
| Kind | Incomplete verification. Not a confirmed defect. |
| Found | 2026-12-01 |

The older home overview still counts sessions on the UTC calendar date. The new attendance percentage on the same page uses the Africa/Lagos school day, which is the same day the register uses. On 1 December 2026 the UTC date and the Lagos date were the same. A check across local midnight was not run.

**Hardening 2026-12-02:** Confirmed defect in the older overview only. Both session-count queries in `packages/db/src/school-dashboard.ts` now use `(CURRENT_TIMESTAMP AT TIME ZONE 'Africa/Lagos')::date`, matching the register and the newer home board. At 03:34 Lagos on 2026-12-02 the UTC date was the same calendar day, so this clock did not cross midnight. A live midnight watch was not run. **Status: corrected in code. Live midnight still not observed.**

### OI-07 — Home dashboard checks still open

| | |
|---|---|
| Kind | Incomplete verification. Not a confirmed defect. |
| Found | 2026-12-02 |

The school administrator, form teacher, and bursar were opened in a browser. The administrator saw the new board, including at a phone-width window. The teacher saw “your form classes”. The bursar did not see the school attendance board. These were not repeated:

- Opening each shortcut and confirming the destination page.
- A parent or student in the browser. The server already sends them to the family portal, and both are refused the school overview API.
- The accounts role in the browser. The bursar was refused the same overview API.
- The full API end-to-end folder.

**Hardening 2026-12-02:** `school-dashboard.e2e.test.ts` passed: overview, teacher denial, and cross-tenant denial. **Final verification 2026-12-02:** Read-only admin `/app` render PASS; parent redirected to portal PASS; bursar overview API 403 PASS; API smoke `home_kpis` PASS (`screenshot-ex-smoke-api.mjs`). Shortcut link clicks and accounts role in browser — **not** repeated. **Status: API workflow verified. Partial browser; leftovers open.**

### OI-10 — Behaviour create and cross-staff narrative not retried

| | |
|---|---|
| Kind | Incomplete verification |
| Where | `/app/behaviour` |
| Found | 2026-12-02 |

Both lab schools had no behaviour incidents. The overview counts matched that empty table, and parents, students, and finance staff were refused. Creating an incident, deciding it, and opening another staff member’s narrative were not repeated against a live row. No confirmed defect.

**Hardening 2026-12-02:** `behaviour.e2e.test.ts` passed on its own test school: create, need-to-know, decision, follow-up, and isolation. **Final verification 2026-12-02:** `behaviour.e2e.test.ts` re-run (isolated tenant) **3 pass**; read-only `/app/behaviour` render PASS on acceptance. Lab incident create in browser — **not** done. **Status: API workflow verified. Live lab browser create still not done.**

### OI-09 — Academic workflows not exercised in this pass

| | |
|---|---|
| Kind | Incomplete verification |
| Where | Assessments, results, reports |
| Found | 2026-12-02 |

The released-results chart and the assessment date field were checked. These were not done:

- Saving a new score.
- Generating or releasing a result snapshot.
- Opening the pages as a teacher.
- Calling the academic report for School B, because that school had no academic term.

No confirmed defect. The parent was refused the academic report.

**Hardening 2026-12-02:** These academic clicks were not repeated. **Final verification 2026-12-02:** Read-only render PASS for `/app/assessments`, `/app/results`. No save/release actions. **Status: incomplete verification. Still open.**

### OI-08 — Enrolment checks not repeated in the browser

| | |
|---|---|
| Kind | Incomplete verification |
| Where | Students, admissions, academics, imports |
| Found | 2026-12-02 |

The live board count matched the database, and the administrator browser showed the pupils heading, the level chart, the bulk-enrolment link, a phone-width layout, and the class heading. These were not done:

- Clicking every directory filter.
- Submitting a class reassignment.
- Opening Admissions in the browser.
- Committing a new student import.

No confirmed defect.

**Hardening 2026-12-02:** These enrolment clicks were not repeated. **Final verification 2026-12-02:** Read-only PASS for `/app/students`, `/app/admissions`, `/app/imports`; client-side directory search only. Reassign, commit import, all filters — **not** repeated. **Status: incomplete verification. Still open.**

### OI-11 — Reports Hub checks not repeated

| | |
|---|---|
| Kind | Incomplete verification |
| Where | `/app/reports` and the pages its cards open |
| Found | 2026-12-02 |

The catalogue, the academic source, the attendance CSV export, and the administrator, bursar, and parent browser views were checked. These were not done:

- Clicking the on-screen Excel or PDF export.
- Opening the hub as a teacher, health officer, librarian, or student.
- Opening every card.
- Calling School B’s academic report, because that school had no academic term.
- The full API end-to-end folder.

No confirmed defect.

**Hardening 2026-12-02:** These report clicks were not repeated. **Final verification 2026-12-02:** Hub render + one card deep-link PASS (`final-verification-readonly.mjs`); attendance sub-tabs PASS (`screenshot-completion-verify.mjs` 2026-12-02, prior evidence). **2026-12-14:** `apps/web/e2e/reports.spec.ts` — admin hub card matrix (14 cards), attendance sub-tabs, CSV/Excel/PDF exports, custom builder preview, tenant isolation; teacher/bursar/librarian/health/parent hub scoping; `apps/api/src/e2e/performance.e2e.test.ts` — custom report allowlist + admin build + teacher `ROLE_REQUIRED`. Report-card PDF remains **BLOCKED** (unrelated). **Status: hub/performance E2E matrix closed in browser harness; re-run via `pnpm test:e2e:browser` for PASS evidence.**

### OI-12 — Staff directory checks not repeated

| | |
|---|---|
| Kind | Incomplete verification |
| Where | `/app/staff` and `/app/staff/[staffId]` |
| Found | 2026-12-02 |

The directory counts, the empty search, a profile opened from the directory, a department save that was put back, and the teacher refusal were checked. These were not done:

- Sending a new invitation or creating a new HR-only profile.
- Saving a compensation item.
- Choosing the one stored department in the filter.
- Clicking Next, because School A has 14 people and the page shows 25.
- Opening School B’s own staff list. School B’s session was only checked against School A, where it was refused.
- The full API end-to-end folder.

No confirmed defect. The department used for the save was restored.

**Hardening 2026-12-02:** These staff clicks were not repeated. **Final verification 2026-12-02:** Read-only `/app/staff` render PASS. Invite, compensation, School B list — **not** repeated. **Status: incomplete verification. Still open.**

### OI-13 — Settings checks not repeated

| | |
|---|---|
| Kind | Incomplete verification |
| Where | `/app/control-centre` and the pages it links to |
| Found | 2026-12-02 |

The Settings page, the integration labels, a quiet-hours save of the current times, an invalid time refusal, and School details were checked. These were not done:

- Opening every settings card.
- Editing the school name or another profile field.
- Using the quiet-hours form in the browser. The save was an API call that wrote the times already stored.
- The full API end-to-end folder.
- The payments page still shows “Successfully connected” when a bank request has been submitted. Settings does not. Whether that older label should change is a decision for hardening. It was not changed here.

No confirmed defect at the time of the Settings pass. The quiet-hours times were not changed to a new window.

**Hardening 2026-12-02:** The payments sentence was a confirmed defect. The stored flag means a bank request was submitted, not that a live Paystack secret is configured. The label is now “Bank request submitted. Card payments are not live.” The green style follows `acceptPaystack`. Live School A returned that label with `acceptPaystack` false. The payments page showed the new sentence and “Successfully connected” zero times, including at 390 pixels. `payment-setup.test.ts` passed. `quiet-hours.e2e.test.ts` passed. **Final verification 2026-12-02:** Read-only PASS for `/app/control-centre` and `/app/payments`; `quiet-hours.e2e.test.ts` re-run **pass**. Every settings card, school-name edit, quiet-hours form save — **not** repeated. **Status: wording corrected. Remaining settings clicks open.**

## Closed by the same checks

These were suspected only because they had not been tried on the live database. They passed. They are not open.

- Present and late store no reason and no authorisation.
- Each allowed absence reason can be stored. Absent stays unauthorised unless the marker chooses authorised.
- Excused stays authorised even when a request tries to send unauthorised.
- Invalid combinations are refused and do not change the stored row.
- Parents, students, bursar, and accounts do not receive reasons from the register API.
- A teacher is limited to a class they teach or cover.
- School B cannot read School A’s register or reverse School A’s import.
- A committed student import withdraws every pupil it created, keeps the rows, writes one audit event, and a second reverse does not withdraw them again.
- Attendance, invoice, payment, mark, and behaviour each block the whole batch. Nobody in that batch is withdrawn.
- The imports screen shows success only after the reversal succeeds, and shows the refusal when attendance blocks it.

## Before calling the project complete

Review every open row above. Close it with evidence, or write an accepted reason for leaving it. Do not call the project complete while a critical security, data integrity, or operational issue is still open. OI-01 must not be “fixed” by deleting posted invoices or payments.

## Hardening review — 2026-12-02

| ID | Classification now | Outcome |
|---|---|---|
| OI-01 | Deferred cleanup | Four pupils still active, with 2 issued invoices and 1 posted payment. Not deleted. |
| OI-02 | Incomplete verification | Listed browser clicks not repeated. |
| OI-03 | Incomplete verification | Targeted unit, payment, dashboard, behaviour, and quiet-hours tests passed. The full API folder was not run. |
| OI-04 | Accepted lab limitation | Proxy flag stays off. Spoofed address still ignored in unit tests. Live row not rewritten this pass. |
| OI-05 | Product gap (partial) | Admin absence-reason **bar aggregates** on `/app/attendance` (EX-04). SS-REF-001 **mock donut page** not replicated. |
| OI-06 | Corrected defect | Overview “today” now uses Africa/Lagos. Live midnight was not watched. |
| OI-07 | API verified; browser leftovers open | School-dashboard HTTP test passed. Shortcut and extra role browsers were not repeated. |
| OI-08 | Incomplete verification | Enrolment clicks not repeated. |
| OI-09 | Incomplete verification | Academic save and release not repeated. |
| OI-10 | API verified; lab browser not repeated | Behaviour HTTP test passed on its own test school. |
| OI-11 | Incomplete verification | Report card clicks not repeated. |
| OI-12 | Incomplete verification | Staff invitation and compensation not repeated. |
| OI-13 | Wording corrected; other clicks open | Payments label rechecked live. Remaining settings clicks not repeated. |

No new issue ID was required. The two defects are recorded on OI-06 and OI-13.

## Cross-reference — screenshot audit 2026-12-02

`SCREENSHOT_IMPLEMENTATION_AUDIT.md` records a read-only comparison. **Pass 2 (2026-12-02):** **54** descriptive PNGs were inspected (`SS-REF-001` … `SS-REF-054` in `docs/evidence/OD-39/restored-screenshot-inventory-table.md`). The OD-39 **82** timestamped filenames are still not on disk. This does not close any OI row. Incomplete browser verification (OI-02, OI-07–OI-13) remains open except where pass 2 used code and prior logs only.
