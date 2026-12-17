> **Historical evidence only—not launch authority; see [PRODUCT-SPEC.md](./PRODUCT-SPEC.md).**

# Screenshot completion implementation plan

**Recorded:** 2026-12-02  
**Reference:** 54 PNGs (`docs/evidence/OD-39/restored-screenshot-inventory-table.md`). OD-39 **82** timestamped files remain unavailable.  
**Authority:** Owner message “Screenshot Completion, Functional Implementation…”  
**Excluded list:** `INTENTIONALLY_EXCLUDED_FEATURE_DECISIONS.md` — **no implementation without approval.**

---

## Stage 1 — Baseline (this document)

| Check | Status |
|---|---|
| 54 screenshots accessible | PASS |
| Audit classifications reconciled | PASS |
| Subject-period attendance in DB | **Yes** — `subject_attendance_sessions` / `subject_attendance_records` (migration 048) |
| Daily register separate | **Yes** — `attendance_sessions` / `attendance_records` |
| By-subject must not infer from class register | **Rule locked** — use subject-period tables only |

---

## Priority order

1. **Attendance** — register tabs (Summary, Trends, Notes), report sub-tabs, trends API, by-subject from subject-period data (SS-REF-001–019, 005, 054).  
2. **Reports hub** — visual alignment with card reference; keep single hub (SS-REF-038, 039).  
3. **Home** — layout polish without EX-01/02/03 (SS-REF-040, 041, 006).  
4. **Enrolment / students** — tab strip visual on existing routes (SS-REF-035, 048).  
5. **Staff directory** — campus filter if field exists; departments from profile text only unless EX-07 approved (SS-REF-046).  
6. **Homework / users** — layout pass (SS-REF-042, 052).  
7. **Settings** — card density vs reference without EX-12/13 (SS-REF-043, 044).  
8. **Export/print matrix** — inventory + browser tests (`EXPORT_PRINT_VERIFICATION_MATRIX.md`).

---

## Authorised — partial → complete

| SS-REF | Feature | Reuse | Work |
|---|---|---|---|
| 005, 014, 029 | Daily register chrome + tabs | `/app/attendance`, `attendance-client.tsx` | Tabs: Register, Summary, Trends, Notes; `attendance-board.css` |
| 002, 004, 013, 016–019, 036, 054 | Attendance report shell | `/app/reports?section=attendance`, `performanceAttendance` | Sub-views: Overview, By class, By student, Trends, By subject |
| 006, 040, 041 | Home layout | `/app`, `home-board.tsx` | Spacing/cards/quick actions grid; no excluded KPIs |
| 035, 048 | Enrolment overview | `/app/students`, `enrolment-board.tsx` | Sub-nav links; KG–SSS chart already live |
| 007, 026–030, 051 | Class desk | `/app/academics` | Toolbar polish |
| 003, 022–025, 049 | Imports | `/app/imports` | Step labels + preview chrome (no SMS — EX-17) |
| 038, 039 | Reports | `/app/reports` | Header/filters styling; no second generate engine |
| 046 | Staff | `/app/staff` | Table chrome; optional department filter from stored text |
| 042 | Homework | `/app/homework` | **DONE (partial visual)** — `homework-board.css`, KPI row, form/list split |
| 052 | Users | `/app/users` | **DONE (partial visual)** — KPI counts, role chips; no mock permission tabs |
| 038, 039 | Reports hub | `/app/reports` | **DONE (partial visual)** — hero + category tabs + card CTA; performance below hub |
| 043, 044 | Settings | `/app/control-centre` | Section spacing; honest integration labels |
| 009, 010 | Security | control-centre security | Audit list chrome |
| 011 | Assessment | `/app/assessments` | Form grid (no EX-14 fields) |
| 008, 050, 053 | Results | results/reports | Chart card chrome |
| 020, 021 | Behaviour | `/app/behaviour` | List/chart chrome (no EX-16) |

---

## Authorised — missing (not excluded)

| SS-REF | Feature | Implementation |
|---|---|---|
| 019 | Attendance trends UI | **DONE** — register Trends tab + reports **Trends** (school week bars, weekday profile, class comparison) |
| 002, 013 | By-subject attendance report | **DONE** — `attendanceBySubjectPeriod` + reports **By subject** tab |
| 015 | “On track” pills | **Not authorised** — treat as EX-03 unless owner approves; use attendance line only in reports |
| 032, 033, 045 | Dept/group/type catalogues | **Pending EX-07** — only distinct-department filter without new tables |

---

## Blocked — intentionally excluded

See `INTENTIONALLY_EXCLUDED_FEATURE_DECISIONS.md` (EX-01 … EX-18). Implementation **stops** on these until owner approval.

---

## Database / API work (authorised)

| Item | Migration? | Notes |
|---|---|---|
| Attendance analytics queries | **No** | Read aggregates from existing tables |
| Subject by-subject report | **No** | Join `subject_attendance_*` + offerings + subjects |
| Staff groups/types | **Yes if EX-07 approved** | Not started |

---

## Security (every change)

- Reuse `assertCanManageClassRegister` / `school_admin` / form-teacher scope.
- Subject aggregates: no `absence_reason` in subject-period data; daily reason fields never in parent/bursar exports.
- Tenant isolation tests on new endpoints.
- No new integration sends.

---

## Testing requirements

| Layer | Target |
|---|---|
| Unit | `attendance-analytics.test.ts` — denominators, empty days, no marks |
| API | Optional e2e slice on attendance analytics |
| Browser | After web server up — tabs, exports per matrix |
| Visual | Before/after captures in `docs/evidence/screenshot-completion/` (create when browser runs) |

---

## Traceability

Update `SCREENSHOT_IMPLEMENTATION_AUDIT.md` per SS-REF as items complete.  
Update `IMPLEMENTATION_LOG.md` per stage.  
Do not close OI-01–13 without evidence.