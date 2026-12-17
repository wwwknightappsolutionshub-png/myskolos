> **Historical evidence only—not launch authority; see [PRODUCT-SPEC.md](./PRODUCT-SPEC.md).**

# Project closure — evidence index

**As of:** 2026-12-02  
**Purpose:** Single map of verification artifacts (no secrets). Re-run commands are in `FINAL_VERIFICATION_REPORT.md`.

---

## Screenshot reference set

| Artifact | Location |
|---|---|
| SS-REF-001 … 054 inventory table | `docs/evidence/OD-39/restored-screenshot-inventory-table.md` |
| Reference PNGs (54) | `reference-screenshots/` |
| Visual audit | `SCREENSHOT_IMPLEMENTATION_AUDIT.md` |

---

## Browser evidence

| Pass | Path | Contents |
|---|---|---|
| Screenshot completion (2026-12-02) | `docs/evidence/screenshot-completion/2026-12-02/` | `verify-log.json`; `after/*.png`; `reference/` copies for 042, 052, 038 |
| Final read-only navigation (2026-12-02) | `docs/evidence/final-verification/2026-12-02/` | `verify-log.json` |
| Export/print matrix | `.playwright/export-matrix-evidence/2026-12-02/` | CSV/PDF samples, `results.json` |
| Campus switcher | `.playwright/campus-switcher-evidence/2026-12-02/` | Harness JSON output |
| Cross-tenant campus | `.playwright/campus-switcher-evidence/2026-12-02-cross-tenant/` | `cross-tenant-evidence.json` |

---

## Harness commands (documented results; re-run optional)

| Harness | Typical command |
|---|---|
| API smoke | `node scripts/screenshot-ex-smoke-api.mjs` |
| Browser smoke (subset) | `cd apps/web && pnpm exec node --import tsx ../../scripts/screenshot-ex-smoke-browser.mjs` |
| Screenshot completion | `cd apps/web && pnpm exec node --import tsx ../../scripts/screenshot-completion-verify.mjs` |
| Export matrix | `cd apps/web && pnpm exec node --import tsx ../../scripts/export-print-matrix-verify.mjs` |
| Final read-only OI pass | `cd apps/web && pnpm exec node --import tsx ../../scripts/final-verification-readonly.mjs` |

---

## Automated test evidence (isolated / unit)

| Suite | Last recorded (2026-12-02 final pass) |
|---|---|
| `attendance-analytics.test.ts` + `client-ip.test.ts` | 4 pass |
| `school-dashboard.e2e.test.ts` | 1 pass (provisioned school) |
| `behaviour.e2e.test.ts` | 1 pass (provisioned school) |
| `quiet-hours.e2e.test.ts` | 1 pass (provisioned school) |
| `workspace-campus-isolation` (db + api) | Logged earlier in `IMPLEMENTATION_LOG.md` |
| Full `apps/api/src/e2e/**/*.e2e.test.ts` | **Not run** as full folder |

---

## Acceptance environment state

| Fact | Source |
|---|---|
| Single-campus School A and B | Export matrix post-rollback; API smoke `workspace_api` |
| Second-campus fixture | **Rolled back** — do not reapply without authorisation |
| OI-01 synthetic pupils | **Unchanged** — four active with posted finance protections |

---

## Blocked verification

| Item | Reason |
|---|---|
| Report-card PDF | No issued report cards in acceptance (`EXPORT_PRINT_VERIFICATION_MATRIX.md` BLOCKED row) |