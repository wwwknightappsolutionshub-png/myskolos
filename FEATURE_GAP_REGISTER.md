> **Historical evidence only—not launch authority; see [PRODUCT-SPEC.md](./PRODUCT-SPEC.md).**

# Feature gap register

**Purpose:** Phase 3 comparison of the current application with `UI_REFERENCE_ANALYSIS.md`.  
**Status hub:** `MYSKOLOS-PROJECT-HANDBOOK.md`. This register does not authorise implementation.  
**Recorded:** 2026-11-30. No application file was changed.

## Reconciliation addendum (2026-12-02, read-only)

This section records **later delivery** without rewriting the 2026-11-30 analysis above.

| Original gap row | Status as of 2026-12-02 |
|---|---|
| Attendance charts and reports (§B UI) | **Partially addressed** — register Summary/Trends/Notes; reports five attendance sub-tabs; admin absence-reason bars (not SS-REF-001 mock page) |
| Take attendance / register (§B UI gap) | **Functional** register; visual chrome partial vs SS-REF-005 |
| Absence reason charts (§C) | **Partial** — register reasons **implemented**; school-wide **admin aggregates** implemented (EX-04); donut dashboard **not** replicated |
| Users (§B UI gap) | **Partial visual** — `/app/users` KPI chips and filters; not mock ACL shell |
| Custom report (§B) | **Implemented** with server allowlist (EX-05 owner-approved); free picker still excluded |
| On track / achieving target (§C uncertain) | **Implemented** on home per EX-03 owner approval (see `IMPLEMENTATION_LOG.md`) |
| Staff catalogues, absence counts CSV, attendance Group/Detail, class-assignment print, role list, student logins, homework priority/targets/file | **Implemented 2026-12-05** on existing auth and document rules (PDF/JPG/PNG, current size cap). Auto-create logins, parent notify, and Word/PowerPoint attachments were not added. |

Screenshot inventory: **54** restored PNGs (`SS-REF-001`–`054`); **0/82** OD-39 timestamped files on disk; **~46** distinct layouts (8 near-duplicate groups).

## Approved requirements used here

From the owner on 2026-11-30:

1. The supplied screens are the visual target.
2. Class structure is KG through SSS. Year 7–12 labels in the images are not a second structure.
3. Email, SMS, WhatsApp, and Paystack stay unavailable. The screens may show those settings as not yet configured.
4. Behaviour detail, medical fields, absence reasons, and IP addresses may appear, only to the roles the current code already allows.
5. Bulk enrolment must be reversible.
6. Student logins, a staff-satisfaction figure, and a school switcher are in scope, built in line with the current application. The switcher cannot jump into another school's database.

Where two supplied screens still disagree, the note below says which one matches KG–SSS and the current modules. Implementation is not approved.

## Role access for sensitive fields

Taken from the current permission checks, not from the mockups.

| Information | Who can see it | Source |
|---|---|---|
| Behaviour incident text | `school_admin` sees the school's incidents. A `teacher` or `health_officer` sees an incident they created or were assigned. `parent` and `student` do not receive incident detail. | `behaviourCaps` in `packages/db/src/behaviour.ts` |
| Medical condition, special needs, clinic file | Write and full read: `school_admin` and `health_officer`. A teacher does not get the full health file. A parent or student sees only their own linked health view. | `medicsCaps` and `parentHealthView` in `packages/db/src/medics.ts` |
| Absence reasons on a register | `school_admin` for every class. A teacher for classes they are assigned to teach or cover. Not parents, not students, not finance. | `packages/db/src/attendance.ts` admin versus assignment check |
| IP addresses on an access log | `school_admin` only, on the security log. Not on dashboards, reports, or teacher pages. | `school_audit_events.client_ip` from server socket (or trusted proxy hop). Migration `095_school_audit_client_ip`. Shown on Control Centre → Security audit list; older rows may be null. |
| Staff satisfaction | Nobody yet. No stored survey exists. | No table or API. |
| Another school's data | Nobody, including `school_admin`. | One session is bound to one school. |

Finance roles (`bursar`, `accounts`) keep fees, payments, and payroll. They do not gain behaviour text, medical files, or the security log.

## A. Preserve

These already exist and must not be replaced by a second copy.

| Area | Where it lives | Classification |
|---|---|---|
| School home | `/app` | EXISTING |
| Admissions and enrolment | `/app/admissions`, student profile | EXISTING |
| Students and class groups | `/app/students`, `/app/academics` | EXISTING |
| KG–SSS years, terms, arms | academics setup | EXISTING |
| Campuses inside one school | `campuses` | EXISTING |
| Attendance register, including subject period | `/app/attendance` | EXISTING |
| Assessments, results, report cards | `/app/assessments`, `/app/results`, `/app/report-cards` | EXISTING |
| Homework | `/app/homework` | EXISTING |
| Behaviour incidents and decisions | `/app/behaviour` | EXISTING |
| Fees, ledger, payments | `/app/fees`, `/app/payments` | EXISTING |
| Payroll | `/app/payroll` | EXISTING |
| Staff, leave, invites | `/app/staff`, `/app/hr-leave` | EXISTING |
| Student and parent portals | `/app/portal` | EXISTING |
| Reports and recording completeness | `/app/reports` | EXISTING |
| Messages, notifications, quiet hours | `/app/messages`, `/app/notifications` | EXISTING |
| Documents, imports, malware scan | `/app/documents`, `/app/imports` | EXISTING |
| Library, store, hostels, transport, clinic | facilities routes | EXISTING |
| Calendar | `/app/calendar` | EXISTING |
| Users and roles | `/app/users` | EXISTING |
| Audit events | `school_audit_events` | EXISTING |
| Control Centre, including channel stubs | `/app/control-centre` | EXISTING |
| MFA, CSRF, tenant isolation, posted finance, released results | API and database | EXISTING |

## B. UI changes

Match the supplied layout with the existing palette. Do not add the pastel colours.

| Screen | Current page | Gap | Classification |
|---|---|---|---|
| Welcome dashboard | `/app` | KPI row, five-week attendance marks, events, quick actions, and notifications use live counts. Open behaviour incidents are a count, for admin (school-wide) or the teacher’s own incidents. | IMPLEMENTED on the existing home. Issued report-card averages only. No second score. |
| Compact analytics dashboard | `/app` | The teacher home uses the same board, limited to that teacher’s form classes for attendance and enrolment. | IMPLEMENTED as the teacher view of `/app`, not a second page. |
| Enrolment overview | `/app/admissions` and `/app/students` | Live counts: active pupils, new this term, capacity, KG–SSS, classes. | IMPLEMENTED on the existing pages. No second enrolment module. |
| New enrolment step 1 | student create | Existing direct enrolment: pupil, required guardian, class, optional admission number, JPG/PNG photo up to 2MB. Steps 2–5 were not drawn and were not added. | IMPLEMENTED as the existing create form. |
| Student directory | `/app/students` | Search, status, level, form, campus, class, pagination. | IMPLEMENTED on the existing directory. |
| Class list, class details, assign, reassign | `/app/academics` | Class table and reassignment through the existing class transfer. Labels stay KG–SSS. | IMPLEMENTED on the existing academics page. |
| Take attendance and daily register | `/app/attendance` | Present, absent, late, not marked, mark-all, export. | UI GAP |
| Attendance charts and reports | `/app/attendance`, `/app/reports` | One report with overview, class, student, group, subject, and detail. Numbers must come from registers. | UI GAP |
| Add assessment, homework, performance | existing learning pages | Assessment form uses the existing fields, including date. Performance charts use issued report cards only. Homework layout is unchanged. | IMPLEMENTED for assessments and released performance. Homework stays as it is. |
| Behaviour class view and report | `/app/behaviour` | Counts of incidents the person may see: total, open, decided, and by month. No category, severity, or behaviour score, because those are not stored. | IMPLEMENTED on the existing behaviour page. |
| Reports hubs | `/app/reports` | One hub. Cards open the reports that already exist. Search and category sit on that page. | IMPLEMENTED on the existing reports page. No second report store. |
| Custom report | `/app/reports` | A field picker was not added. It is not established which columns a role may pick, and a free picker could show a behaviour narrative. | UI GAP. Not built. |
| Staff directory, departments, groups, employment types | `/app/staff` | Counts, search, department, role, status, and a role summary on the existing directory. A department is the text already stored on the profile. | IMPLEMENTED for the directory. Groups and employment types are not stored, so they were not added. |
| Users | `/app/users` | Include student accounts that already have the `student` role. | UI GAP |
| Access control and activity | `/app/control-centre/security` | School admin audit list with IP when stored. Multi-tab “activity log” mock shell not fully reproduced. | Partial — functional log present; full mock layout UI GAP |
| Settings | `/app/control-centre` and `/app/setup` | One Settings page groups the existing school controls. Email, SMS, WhatsApp, and Paystack show "Not configured". Quiet hours stay the existing control. Database restore stays off this page. A submitted bank request on the payments page is labelled as a request, not as a live card connection. | IMPLEMENTED on the existing Control Centre route. School setup remains the onboarding wizard. |
| School switcher | host session plus campuses | The dropdown lists campuses of this school. It does not open another school. | UI GAP |

## C. Missing, and what must be added later

These are not on the current API. Each one that needs a new table stays blocked until a separate schema approval.

| Item | Why it is missing | Classification | Dependency |
|---|---|---|---|
| Bulk enrolment reversal | A committed student import can be reversed. The pupils stay in the database and are marked withdrawn. | IMPLEMENTED for student imports. Guardian and teacher imports stay as committed. | Refused when any imported pupil already has attendance, an invoice, a payment, a mark, or a behaviour link. School admin only. |
| Staff satisfaction score | No questions, answers, or aggregate. | FUNCTIONAL GAP | Do not show a fake 4.7. Either omit the card until a survey exists, or add a stored response later. |
| IP address on the audit row | `school_audit_events.client_ip` is filled from the server connection when a new row is written. Older rows stay null. | IMPLEMENTED on the existing log. The Control Centre security page shows it to `school_admin`. | The address is not taken from the browser. A forwarded header is used only when the peer is the loopback proxy and `HTTPS_TRUSTED_PROXY=1`. Payroll and other role views do not select the column. |
| Absence reason codes | Stored on the existing daily register (`attendance_records.absence_reason`). Allowed values: illness, medical appointment, family matter, transport, other. Cleared when the mark is present or late. | IMPLEMENTED on the register. Charts that count reasons are still outstanding. | School admin and the assigned or covering teacher only. Parents, students, and finance do not receive the reason. |
| Authorised versus unauthorised absence | `excused` is authorised. `absent` is unauthorised unless `absence_authorised` is true. | IMPLEMENTED on the register. Summary charts are still outstanding. | Same readers as the reason. |
| Staff groups and employment-type catalogue as drawn | Staff have roles and departments through existing staff records. The mock catalogues are richer. | IMPROVEMENT | Prefer fields on the staff profile. A new table needs approval. |
| New-enrolment steps 2–5 | Not in the screenshots. | UNCERTAIN | Do not design unseen steps. |
| Timetable, library, and help pages in the new rail | Those modules exist. This upload did not include their new layouts. | UI GAP | Restyle only when a screen is supplied. Do not invent one. |
| "On track" and "achieving target" | No definition in the product. | UNCERTAIN | Map "on track" to attendance at or above the existing completeness threshold only after that mapping is confirmed. Do not invent a second score. |

## D. Improvements to existing behaviour

| Item | Change | Classification |
|---|---|---|
| Import preview | The bulk screens show valid and invalid rows before commit. The current import already has preview and commit. Show the row status on that existing job. | IMPROVEMENT |
| Dashboard counts | Home should use the same queries as students, attendance, homework, and calendar. | IMPROVEMENT |
| Performance charts | Issued report-card averages by class and subject. Draft marks stay off the chart. | IMPLEMENTED on Results and Reports. Pass rate, rank, and highest or lowest are not shown. |
| Provider cards | Keep the fail-closed adapters. The label is "Not configured" until a secret is saved. | IMPROVEMENT |
| Export and print | Use the CSV and PDF exports that already exist for that module. | IMPROVEMENT |
| Pagination and search | Directory pages gain the table pattern from the screens without a second list API. | IMPROVEMENT |

## E. Duplication to avoid

| Risk | Rule |
|---|---|
| Two home pages | Welcome dashboard for admin. The compact analytics block is the teacher view of the same page. |
| Two import wizards | One import: the existing student import, with preview. The "map fields" step is that same preview, not a second pipeline. |
| Two settings pages | Control Centre plus school setup. Backup and restore stay platform-admin operations. A school admin does not get Restore Database. |
| Two report hubs | One `/app/reports` page. |
| Two access logs | One `school_audit_events` view for `school_admin`. |
| Student accounts versus students | The directory is the pupil list. A login is the existing `student` role, not a new account type. |
| Staff groups versus roles | Roles stay `school_admin`, `teacher`, `bursar`, `accounts`, `parent`, `student`, `health_officer`, `librarian`, `house_master`, `storekeeper`, `driver`, `bus_coordinator`. Do not add Super Admin. |
| Behaviour score on the home page | A count of open incidents for staff who may view behaviour. Not a new 92% score and not visible to parents or students. |
| Year 7 classes | Display KG, Primary, JSS, and SSS. Ignore Year 7–12 sample labels. |

## F. Data and integration dependencies

| Need | Rule |
|---|---|
| Charts | Compute from current tables. No sample numbers. |
| Email, SMS, WhatsApp, push, Paystack | Settings stubs only. Sending and charging stay off until the existing secret reference is configured. |
| Quiet hours | Existing school policy. The clock on the settings screen edits that policy. |
| Photos and homework files | Existing private store and ClamAV rule. The 2MB and 10MB captions are not new limits until approved. |
| Bulk reversal | Audit row plus a reversing action. Not a hard delete. |
| School switcher | `campuses` for this tenant only. |
| Student login | Existing student portal and MFA rules. |
| Restore Database, as drawn for a school admin | Out of scope. Restore stays a platform operation. |
| Empty, loading, and denied states | Not in the images. Each new layout still needs them. |

## G. Authorisation

The owner authorised implementation of this register on 2026-11-30, including the extra fields needed for reversible bulk enrolment, absence reasons, and authorised or unauthorised absence. Timetable, library, and help layouts still wait for screens. A school admin still does not get Restore Database. Providers stay unavailable until configured. Do not invent unseen enrolment steps, a second score, or a second school session.
