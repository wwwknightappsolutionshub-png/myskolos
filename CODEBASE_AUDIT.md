> **Historical evidence only—not launch authority; see [PRODUCT-SPEC.md](./PRODUCT-SPEC.md).**

# Codebase audit

**Purpose:** UI modernisation working record of the existing application.  
**Status hub:** `MYSKOLOS-PROJECT-HANDBOOK.md`. This file does not change roadmap steps, implementation status, or test status.  
**Recorded:** 2026-11-30. Inspection only. No application code was changed for this audit.

## Stack

| Part | Location | Technology |
|---|---|---|
| Web | `apps/web` | Next.js 15, React 19. School product routes under `src/app/(product)/app`. Marketing and per-school site are separate route groups. |
| API | `apps/api` | NestJS. HTTP prefix `api/v1`. About 57 controllers. |
| Database | `packages/db` | PostgreSQL 17. One database per school. Control-plane database is separate. School migrations run through `092`. |
| Contracts | `packages/contracts` | Environment schema, shared types, OpenAPI document. |
| UI tokens | `packages/ui/src/styles.css` | Brand colours, type, radius, shadow. |
| Worker | `apps/worker` | Separate Node process. |
| Tests | API e2e `apps/api/src/e2e`; browser e2e `apps/web/e2e` | Real local databases in API e2e. Playwright for the browser. |

Node is `>=20`. The package manager is pnpm.

## Authentication and access

- School users and platform operators use different login realms.
- A school session is bound to one school. Another school's host must reject it.
- MFA is required for a full session.
- CSRF is required on mutating school requests.
- The menu in `apps/web/src/app/(product)/app/layout.tsx` changes by role (school admin, finance, teacher, parent, and specialist desks). The API still enforces the permission. A visible link is not authority.
- Unknown school host, unknown membership, and unknown permission fail closed.

## Colour and type (do not replace)

From `packages/ui/src/styles.css`:

| Token | Value |
|---|---|
| `--ms-navy` | `#00203F` |
| `--ms-blue` | `#004E89` |
| `--ms-cyan` | `#007EA7` |
| `--ms-ink` | `#102A43` |
| `--ms-muted` | `#52697D` |
| `--ms-paper` | `#F4F8FB` |
| `--ms-surface` | `#FFFFFF` |
| `--ms-surface-subtle` | `#EAF2F7` |
| `--ms-line` | `#D4E2EA` |
| `--ms-danger` | `#9B1C1C` |
| `--ms-ok` | `#0F6B4C` |
| `--ms-radius` | `12px` |

Display face is Bricolage Grotesque via `--font-display` (`apps/web/src/app/fonts.ts`). Body face is Anek Latin via `--font-ui`. School dashboard layout styles are in `apps/web/src/app/(product)/dash.css` and already consume these tokens.

## School navigation that already exists

Admin shell links include: School setup, Admissions, Students, Academics, Guardians, Pupils ID, Staff ID, Attendance, Assignments, Assessments, Timesheet, Homework, Teaching Scheme, Teaching Guide, Questions Archive, Exam Page, CBT, Results, Grades Logbook, Report Cards, Result Checker, Staff, Leave, Behaviour, Accounts & Ledger, Payments, Payroll, School users, Calendar, Announcements, Messages, Notifications, Documents, Imports, Reports & Performance, My account, Control Centre.

Facilities (role-filtered) include library, store, hostels and boarders, transport, and clinic. Parents land on `/app/portal`. Teachers get a reduced learning menu plus form class when they hold one.

## Data and business rules that must stay

- Posted finance and released results are corrected by reversal or a new version, not by silent edit.
- Fee segregation of duties stays on the recorded Option A. Do not invent a bursar maker-checker.
- File upload acceptance in production requires a real ClamAV clean result. The test scanner is refused when `NODE_ENV` is production.
- No public child self-registration, no AI on pupil data, and no BVN collection.
- Live payment and notification providers stay fail-closed without a sealed secret reference.

## What this audit did not do

Routes were identified from the App Router and controllers. Each page's inner widgets were not re-tested in a browser for this document. Screenshot comparison is in `UI_REFERENCE_ANALYSIS.md`.
