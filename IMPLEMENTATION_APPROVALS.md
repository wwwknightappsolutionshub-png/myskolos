> **Historical evidence only—not launch authority; see [PRODUCT-SPEC.md](./PRODUCT-SPEC.md).**

# Implementation approvals

**Purpose:** Record of what may be built for the UI modernisation, and what was refused.  
**Status hub:** `MYSKOLOS-PROJECT-HANDBOOK.md`. An approval here is not a roadmap step and is not a production go-live.  
**Recorded:** 2026-11-30.

Silence, or a general request to modernise, is not approval to change schema, auth, or API contracts.

## Decisions

| Date | Item | Decision | Notes |
|---|---|---|---|
| 2026-11-30 | Working documents `CODEBASE_AUDIT.md`, `UI_REFERENCE_ANALYSIS.md`, `FEATURE_GAP_REGISTER.md`, `IMPLEMENTATION_APPROVALS.md`, `IMPLEMENTATION_LOG.md` | APPROVED | Requested explicitly. Documentation only. |
| 2026-11-30 | Any page, component, API, or schema change from the modernisation brief | NOT APPROVED | Phase 1 was inspection. Screenshots were not supplied. Implementation stops until a module is named and the open questions below are answered. |
| 2026-11-30 | Replace brand colours `#00203F`, `#004E89`, `#007EA7` | REJECTED | The brief says to keep the existing palette. The handbook already locks it. |
| 2026-11-30 | Pixel-copy of unsanitised reference screenshots, including screenshot 82 contact details | REJECTED | OD-39. Images are inspiration for an original layout after sanitisation. |
| 2026-11-30 | New database tables or endpoints for charts that are not on screen yet | NOT APPROVED | Data gap must be shown from a sanitised screenshot and approved on its own row. |
| 2026-11-30 | Six clarification decisions | APPROVED AS REQUIREMENTS | Follow the supplied screens. Class structure is KG–SSS. Email, SMS, WhatsApp, and Paystack stay unconfigured stubs. Sensitive fields follow existing role checks. Bulk enrolment must be reversible. Student logins, staff satisfaction, and an in-school campus switcher are in scope. This row does not authorise coding. |
| 2026-11-30 | Phase 3 gap register | RECORDED | `FEATURE_GAP_REGISTER.md`. |
| 2026-11-30 | Implementation of the approved screenshot features, including necessary tables and APIs | APPROVED | Owner message “Implementation Authorisation and Priority”. Attendance reasons are the first slice. Live providers, school-admin restore, and a second school session stay refused. |

## Still unanswered

1. Which sanitised images are the reference, and which school route each one matches.
2. Which single module is authorised first.
3. Whether a chart may use only figures the API already returns.

The owner later authorised the whole approved gap set and told the implementation order to be chosen from dependencies. Attendance reasons were started first because later dashboards read them.
