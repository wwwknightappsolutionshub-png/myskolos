# MySkolOS security audit — 2026-12-02

**Scope:** Local Target A codebase review + automated security test execution (no production changes, no acceptance School A/B data mutation).

**Verdict:** Core multi-tenant controls are **production-grade for local lab** with documented lab limits (audit client IP behind non-trusted proxy, in-process rate limits). **No critical cross-tenant bypass found** in executed tests. One **stale e2e expectation** corrected (invalid attendance enum → 400, still fail-closed).

---

## 1. Threat model (SaaS multi-school)

| Control | Implementation | Evidence |
|---|---|---|
| Tenant resolution | Host registry only; `X-Tenant-Id` ignored for authority | `apps/api/src/host.ts`, e2e `unknown host and forged DB selectors fail closed` |
| Session binding | Cookie resolved against host’s tenant DB; cross-host cookie rejected | e2e `School A session rejected by School B` |
| MFA gate | Business APIs require `authLevel: full` + `mfaEnabled` | `session.service.ts` `requirePrincipal` |
| CSRF | Double-submit + Origin allowlist on unsafe methods | e2e `CSRF rejects missing token and invalid Origin` |
| Client DB override | `databaseUrl` / `connectionString` in body → 403 | `rejectClientDbSelectors`, e2e forged login body |
| BFF proxy | Strips client `X-Forwarded-*`; sets trusted forward from browser Host | `apps/web/src/app/api/v1/[...path]/route.ts` |
| Paystack webhook | Raw body HMAC; invalid signature rejected | `paystack-dispatch.ts`, `paystack-dispatch.test.ts` |
| Platform header auth | `x-platform-session` disabled | platform/paystack controllers + e2e |
| Dev bootstrap | `dev/bootstrap-admin` blocked when `NODE_ENV=production` | `auth.controller.ts` |
| Absence reason privacy | Aggregates admin-only | `absence-reason-analytics.ts`, new unit test |

---

## 2. Commands run (this audit)

| Command | Result |
|---|---|
| `cd apps/api && pnpm exec node --import tsx --test --test-concurrency=1 src/host.test.ts src/security-headers.test.ts src/transfer-security.test.ts src/cookie-flags.test.ts` | **15 pass** |
| `pnpm test:tenant-isolation` | **14 pass** |
| `cd apps/api && pnpm exec node --import tsx --test --test-concurrency=1 src/e2e/wave5-isolation.e2e.test.ts src/e2e/workspace-campus-isolation.e2e.test.ts` | **2 pass** |
| Filtered `http-tenant-auth.e2e.test.ts` (CSRF, cross-tenant, lockout, host forgery) | **8 pass / 1 fail** → fixed (see §4) |
| `cd packages/db && pnpm exec node --import tsx --test src/unit/provider-credential-security.test.ts src/unit/client-ip.test.ts` | **16 pass** |
| `cd apps/web && pnpm exec node --import tsx --test src/lib/trusted-browser-host.test.ts` | **4 pass** |

**Not run:** Full `apps/api/src/e2e/**/*.e2e.test.ts` glob (long-running).

| `node scripts/security-check.mjs` (gitleaks 8.24.3) | **PASS** — no leaks in default scope |

---

## 3. Findings

### 3.1 Critical / high

**None confirmed** in executed tests.

### 3.2 Medium (accepted or environmental)

| ID | Finding | Status |
|---|---|---|
| SEC-M01 | Audit client IP uses trusted loopback proxy only; spoofed `X-Forwarded-For` from WAN ignored | Accepted lab limit (OI-04) |
| SEC-M02 | Upload / PIN rate limits are in-process per API worker (not shared Redis) | Documented in `transfer-security.ts` |
| SEC-M03 | CORS allows no-Origin requests (non-browser clients) | By design; mutations still need CSRF + session |

### 3.3 Low / hygiene

| ID | Finding | Action |
|---|---|---|
| SEC-L01 | E2e expected 403 for deprecated `half-day` attendance status | **Fixed** — expect **400** `ATTENDANCE_INVALID` (schema fail-closed before authz) |
| SEC-L02 | Absence-reason analytics admin gate had no dedicated unit test | **Added** `absence-reason-analytics.test.ts` |

---

## 4. Fix applied

- `apps/api/src/e2e/http-tenant-auth.e2e.test.ts` — invalid status `half-day` now expects **400** (matches `AttendanceStatusSchema` in `packages/contracts/src/attendance.ts`).
- `packages/db/src/unit/absence-reason-analytics.test.ts` — teacher receives `ROLE_REQUIRED` on analytics API.

---

## 5. Re-verify after fix (executed)

| Command | Result |
|---|---|
| `--test-name-pattern="attendance registers" src/e2e/http-tenant-auth.e2e.test.ts` | **1 pass** |
| `packages/db … src/unit/absence-reason-analytics.test.ts` | **1 pass** |

---

## 6. Non-claims

- This audit does **not** certify production GA, Contabo hardening, or 100% API route coverage.
- Penetration testing against live acceptance hosts was **not** in scope.
- Screenshot / UI XSS review limited to known patterns (CMS HTML sanitized server-side in `website.ts`).