> **Historical evidence only—not launch authority; see [PRODUCT-SPEC.md](./PRODUCT-SPEC.md).**

# Intentionally excluded feature decisions

**Purpose:** Owner decisions required before implementing features the audit marked as intentionally excluded.  
**Reference set:** 54 PNGs (`SS-REF-001` … `SS-REF-054`). Original 82 OD-39 timestamped files are **not** on disk.  
**Recorded:** 2026-12-02. **Owner approvals (same date):** EX-02, EX-03, EX-04 (admin-only), EX-05, EX-06, EX-07 (new tables), EX-08, EX-12–13 (real connected / not connected; school backup read-only, no restore). **Do not implement** other rows below without explicit owner approval.

---

## EX-01 — KPI week-on-week / month percentage change chips

| | |
|---|---|
| **Screenshots** | SS-REF-040, 041, 035, 038, 039, 006 |
| **Reference shows** | “↑ 2%” style deltas on Total Pupils, Attendance, Homework, Pass Rate, etc. |
| **Why excluded** | No stored prior-period baseline or approved definition of comparison window (vs last week, term, or month). |
| **Conflicts** | Would require new metrics queries and business rules; mock numbers are not product rules. |
| **To implement properly** | Define comparison period, persistence/cache, and whether finance/attendance use same calendar. |
| **Requires** | New business rule + API fields. |
| **If left excluded** | Home and reports show current counts only (honest). |
| **Recommendation** | **Stay excluded** until owner defines comparison rules. |
| **Decision needed** | Approve a written rule for each KPI delta, or confirm exclusion permanent. |

---

## EX-02 — Behaviour score percentage on home (e.g. 92%)

| | |
|---|---|
| **Screenshots** | SS-REF-040, 041, 031 (custom report preview) |
| **Reference shows** | A single “Behaviour Score” KPI as a percentage. |
| **Why excluded** | No behaviour score model; product uses **open incident count** for staff who may see behaviour. |
| **Conflicts** | Would invent a normative judgement score parents/staff might misread. |
| **To implement properly** | Define formula, roles who see it, and data sources (or a survey/score store). |
| **Requires** | New business rule; possibly new tables. |
| **If left excluded** | Home shows open incidents with explicit copy that it is not a score. |
| **Recommendation** | ~~Stay excluded.~~ **IMPLEMENTED** (owner approved). |
| **Decision needed** | ~~Approve…~~ **Recorded:** conduct % = enrolled pupils with no open behaviour incident (school-wide; admin home). |

---

## EX-03 — “On Track” and “Achieving Target” KPIs

| | |
|---|---|
| **Screenshots** | SS-REF-006, 015, 031, 054 |
| **Reference shows** | Attendance/status pills “On Track”, “Excellent”, “Needs Attention”, KPI cards. |
| **Why excluded** | FEATURE_GAP: no product definition; mock uses arbitrary thresholds. |
| **Conflicts** | Attendance line % exists for reports but is not the same as “on track” for every module. |
| **To implement properly** | Map each label to existing `attendance_line_percent` and/or academic rules. |
| **Requires** | Owner-approved mapping document. |
| **Recommendation** | **IMPLEMENTED** (owner approved threshold). |
| **Decision needed** | **Recorded:** `attendance_line_percent` (default 90); home shows on-track %, achieving-target %, today label. |

---

## EX-04 — Absence-reason analytics (charts and reason tables)

| | |
|---|---|
| **Screenshots** | SS-REF-001 |
| **Reference shows** | School-wide donut and trends by illness, transport, etc. |
| **Why excluded** | OI-05 product gap; privacy: reasons are restricted on the register API. |
| **Conflicts** | Aggregate reason charts could expose patterns; parents/finance must not receive reasons. |
| **To implement properly** | Admin-only aggregates; no export of pupil-level reasons to unauthorised roles; audit. |
| **Requires** | Product decision + privacy review (not just UI). |
| **Recommendation** | **IMPLEMENTED** admin-only school aggregates. |
| **Decision needed** | **Recorded:** school_admin only; attendance tab “Absence reasons”. |

---

## EX-05 — Custom report builder (free field picker)

| | |
|---|---|
| **Screenshots** | SS-REF-031 |
| **Reference shows** | Arbitrary column checkboxes including behaviour score. |
| **Why excluded** | Privacy: behaviour narrative and sensitive columns not approved for ad-hoc export. |
| **To implement properly** | Role-scoped field catalogue, server-side column allowlist, no narrative leakage. |
| **Requires** | Permission map per field + new export engine or constrained templates. |
| **Recommendation** | **IMPLEMENTED** with server allowlist (`custom-reports.ts`). |
| **Decision needed** | **Recorded:** admin-only; no behaviour narrative. |

---

## EX-06 — Staff satisfaction KPI and survey

| | |
|---|---|
| **Screenshots** | SS-REF-047, 031 |
| **Reference shows** | “4.6 / 5” staff satisfaction. |
| **Why excluded** | No survey instrument or stored responses. |
| **To implement properly** | Survey schema, anonymity rules, aggregation API. |
| **Requires** | New tables + HR policy. |
| **Recommendation** | **IMPLEMENTED** — `staff_satisfaction_*` tables; average from real responses only. |
| **Decision needed** | **Recorded:** admin sees aggregate; staff submit 1–5 when survey open. |

---

## EX-07 — Staff Groups and Employment Types catalogues (as separate modules)

| | |
|---|---|
| **Screenshots** | SS-REF-032, 033, 045 |
| **Reference shows** | Full CRUD catalogues with member counts. |
| **Why excluded** | Only free-text `department` on staff profile exists; groups/types not in schema. |
| **Conflicts** | Would duplicate roles/departments without approved HR model. |
| **To implement properly** | New tables, migrations, APIs, link to payroll if required. |
| **Requires** | Schema approval + DATA model. |
| **Recommendation** | **IMPLEMENTED** migration `096_*` catalogues + API lists. |
| **Decision needed** | **Recorded:** owner approved new tables. |

---

## EX-08 — Enrolment wizard steps 2–5

| | |
|---|---|
| **Screenshots** | SS-REF-037 |
| **Reference shows** | Five-step wizard; only step 1 supplied in reference set. |
| **Why excluded** | Designs for steps 2–5 never supplied; existing admissions/create flow is canonical. |
| **Recommendation** | **IMPLEMENTED** `/app/students/enrol` five-step wizard (single save). |
| **Decision needed** | **Recorded:** owner approved steps 2–5. |

---

## EX-09 — New enrolment steps using Year 7–12 labels

| | |
|---|---|
| **Screenshots** | SS-REF-026, 005, 011, 016–054 (class headers) |
| **Reference shows** | “Year 7”, “7A” in mock copy. |
| **Why excluded** | KG–SSS is canonical (owner 2026-11-30). |
| **Recommendation** | **Stay excluded**; use KG, Primary, JSS, SSS in UI. |
| **Decision needed** | None unless structure changes. |

---

## EX-10 — Super Admin role and cross-school user table

**Owner 2026-12-02:** Platform **owner (Super admin)** is implemented on the **control plane** (`/platform`, role label `Platform owner (Super admin)`). School user grids remain school-local (OD-02).

| | |
|---|---|
| **Screenshots** | SS-REF-052, 009 |
| **Reference shows** | Super Admin role in user grid. |
| **Why excluded** | OD-02: school-local accounts; platform admin is separate control plane. |
| **Recommendation** | **Stay excluded.** |
| **Decision needed** | None unless ADR reverses OD-02. |

---

## EX-11 — School switcher (another school’s database)

**Owner 2026-12-02:** **Multi-branch campus switcher** implemented in the school app (same tenant). Cross-school DB switching remains excluded.

| | |
|---|---|
| **Screenshots** | SS-REF-040+ (Riverside dropdown) |
| **Reference shows** | School name dropdown in header. |
| **Why excluded** | One school per host/session. Campus list inside tenant may be future UI gap only. |
| **Recommendation** | **Stay excluded** for cross-school; campus switcher is separate (UI GAP, not exclusion). |
| **Decision needed** | Approve campus-only dropdown if desired. |

---

## EX-12 — Live integration “Connected” badges (email, SMS, WhatsApp, Paystack)

| | |
|---|---|
| **Screenshots** | SS-REF-043, 044 |
| **Reference shows** | Green “Connected” on all channels. |
| **Why excluded** | Target A: fail-closed until `secret_ref` configured and validated. |
| **Recommendation** | **IMPLEMENTED** — Connected only when `channelUiStatus` / Paystack secret + school subaccount is real. |
| **Decision needed** | **Recorded:** Settings hub shows Connected and active vs Not configured honestly. |

---

## EX-13 — School-admin Run Backup / Restore Database

| | |
|---|---|
| **Screenshots** | SS-REF-043, 044 |
| **Reference shows** | Run Backup, Restore on settings. |
| **Why excluded** | Platform operator responsibility (Steps 16–21 / docs/33). |
| **Recommendation** | **PARTIAL — read-only status only** (no Run backup / Restore). |
| **Decision needed** | **Recorded:** `platform_backup_sets` per tenant; restore stays platform. |

---

## EX-14 — Assessment grading scale A*–U, retakes, show-results toggles as drawn

| | |
|---|---|
| **Screenshots** | SS-REF-011 |
| **Reference shows** | Full exam-board style options. |
| **Why excluded** | Not in stored assessment model; would change results integrity rules. |
| **Recommendation** | **Stay excluded** until grading policy ADR. |
| **Decision needed** | Approve grading/retake rules. |

---

## EX-15 — Pass rate, rank, highest/lowest on performance screens

| | |
|---|--- |
| **Screenshots** | SS-REF-008, 038, 039, 050, 053 |
| **Reference shows** | Pass rate KPI, top-five lists. |
| **Why excluded** | Not defined for issued report cards; implemented averages only. |
| **Recommendation** | **Stay excluded.** |
| **Decision needed** | Define pass rule and ranking scope. |

---

## EX-16 — Behaviour categories, rewards, severity, good-conduct %

| | |
|---|---|
| **Screenshots** | SS-REF-020, 021 |
| **Reference shows** | Category bars, Rewards tab, good conduct donut. |
| **Why excluded** | Incident narrative model only; no category/score storage. |
| **Recommendation** | **Stay excluded.** |
| **Decision needed** | Approve behaviour taxonomy before UI. |

---

## EX-17 — Bulk import SMS / welcome notifications toggles

| | |
|---|---|
| **Screenshots** | SS-REF-022–025, 003 |
| **Reference shows** | Send Welcome SMS, notify parents on confirm. |
| **Why excluded** | Channels not configured; no send without integration. |
| **Recommendation** | **Stay excluded** until EX-12 resolved. |
| **Decision needed** | Tie to messaging go-live. |

---

## EX-18 — Mock brand elements

| | |
|---|---|
| **Screenshots** | All (sidebar “Learn. Grow. Excel.”, Riverside school name) |
| **Why excluded** | OD-39 / brand: MySkolOS palette and school-local names only. |
| **Recommendation** | **Stay excluded.** |
| **Decision needed** | None. |

---

## Summary for owner

| ID | Feature | Default recommendation |
|---|---|---|
| EX-01 | KPI % deltas | Exclude until rules defined |
| EX-02 | Behaviour score % | **Approved — implemented** |
| EX-03 | On Track / Achieving Target | **Approved — implemented** |
| EX-04 | Absence-reason analytics | **Approved — admin only** |
| EX-05 | Custom report picker | **Approved — allowlist** |
| EX-06 | Staff satisfaction | **Approved — implemented** |
| EX-07 | Staff groups / employment catalogues | **Approved — migration 096** |
| EX-08 | Enrolment steps 2–5 | **Approved — wizard route** |
| EX-09 | Year 7–12 labels | Exclude |
| EX-10 | Super Admin | **Platform owner on /platform** |
| EX-11 | Cross-school switcher | **Campus branch switcher only** |
| EX-12 | Fake “Connected” integrations | **Approved — real status** |
| EX-13 | School backup/restore | **Approved — read-only backup status** |
| EX-14 | Assessment A*–U / retakes | Exclude |
| EX-15 | Pass rate / rank | Exclude |
| EX-16 | Behaviour categories/rewards | Exclude |
| EX-17 | Import SMS toggles | Exclude |
| EX-18 | Mock branding | Exclude |

**Authorised without approval:** All **Partial** and **Missing (not excluded)** items in `SCREENSHOT_COMPLETION_IMPLEMENTATION_PLAN.md`.