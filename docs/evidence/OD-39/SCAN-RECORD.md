# OD-39 Reference Asset Scan Record

**Status:** INCOMPLETE — inventory present; named scan owner UNASSIGNED; OCR unavailable; OD-39 not closed.  
**Phase 5 (2026-10-27):** Sharing, fixtures, demos and AI prompts using these originals are **explicitly out of Target A pilot scope** until scan owner + manual/OCR review + verified derivatives exist.  
**Prepared:** 2026-10-26  
**Policy:** Disposition policy owner-approved 2026-10-26 (`docs/26`); evidence and owner assignment still required.

## 1. Scope

| Item | Value |
|---|---|
| Source directory | `reference-screenshots/` (repository-local) |
| PNG count | **82** (verified) |
| Inventory | `reference-screenshot-inventory.csv`, `reference-screenshot-inventory.json` |
| Heuristic scan | `automated-heuristic-scan.json` |
| External upload / remote OCR / external AI | **Not used** |
| Originals modified/deleted | **No** |

## 2. Scan owner

**Scan owner:** UNASSIGNED  

Product owner must name a responsible person before OD-39 can be accepted. Do not invent an assignee.

## 3. Methods

| Method | Result |
|---|---|
| File inventory + SHA-256 | **DONE** — 82/82 |
| Local PNG binary ASCII regex heuristic (email/phone-like patterns) | **EXECUTED** — 0 files with plain-ASCII heuristic hits (see limitation) |
| OCR (tesseract / equivalent) | **NOT AVAILABLE** in this environment → treat visual text as **NOT RUN** |
| Manual visual review of all 82 | **PENDING** |
| Redacted derivatives | **NONE CREATED** |

**Limitation:** Compressed PNG pixel data usually does not expose readable ASCII email/phone strings to byte regex. A zero-hit heuristic is **not** proof that images are clean. Manual visual review (and preferably local OCR when installed) remains mandatory.

## 4. Screenshot #82 candidate

Per `docs/21` inventory row 82 (“Payment settings”; contact/email/phone reportedly prefilled) and filename sort order matching index **82**:

| Field | Value |
|---|---|
| Candidate file | `reference-screenshots/Screenshot 2026-10-25 220153.png` |
| SHA-256 | `356f9e0084ccba6a1a3d49b3108034d537c3f343079618d32b9ab60bd44651f7` |
| Manual status | **REQUIRES_MANUAL_REVIEW** |
| Contact literals in this record | **Intentionally omitted** |
| Sanitised derivative | **Not created** — redaction region could not be reliably established without OCR/manual markup; creating a guessed black-box overlay risks incomplete redaction |

Do not use this original as a fixture, prompt input, or public asset until review and (if needed) a verified derivative exist.

## 5. Restrictions in force

- Do not upload, publish, commit (when Git exists — see `.gitignore`), fixture, or AI-prompt unsanitised screenshots.  
- Preserve originals; do not silently delete.  
- Restricted backup of originals outside the shared tree remains an owner/ops action before sanitisation completes.

## 6. Closure checklist

| Requirement | Status |
|---|---|
| 82-file inventory with hashes | DONE |
| Named scan owner | **UNASSIGNED** |
| Automated OCR or equivalent text extraction | **NOT RUN** (tool missing) |
| Manual visual review evidence for all 82 | **PENDING** |
| Derivative for flagged #82 (if PII confirmed) | **PENDING** |
| Owner acceptance of evidence | **PENDING** |
| OD-39 closed | **NO — remains OPEN for evidence/owner** |

## 7. Untested / incomplete label

This record is evidence **preparation**, not completion. OD-39 disposition policy is approved; scan evidence and owner sign-off are incomplete.
