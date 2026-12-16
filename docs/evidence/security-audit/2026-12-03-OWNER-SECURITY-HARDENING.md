# Owner security hardening — 2026-12-03

Implements owner-requested controls on top of existing MySkolOS security baseline.

## Already in place (unchanged behaviour)

| Requirement | Evidence |
|---|---|
| Server-side logout | `logoutSession` sets `revoked_at` on `school_sessions` |
| Hashed session/reset/magic tokens | `hashToken()` in DB — never plaintext |
| Magic link single-use | `used_at` set on consume; second use fails |
| Password reset revokes all sessions | `consumePasswordResetToken` → `revokeAllSchoolSessions` |
| Login email lockout | 3 failures / 5 minutes → `AUTH_LOGIN_LOCKED` for **12 hours** (auto clears) |
| IP block (404 probing + auth endpoints) | 5 route 404s / 30 min or 5 auth failures / 15 min → **12h** `CLIENT_IP_BLOCKED` |
| Authenticated password change | `POST /api/v1/auth/password` + **My account** UI (`ChangePasswordForm`) revokes **all** sessions + owner alert |
| File magic-byte validation + opaque storage keys | `file-validation.ts`, `file-storage.ts` |
| Production debug logging blocked | `loadEnv` + `resolveLogLevel` |

## Implemented / tightened this pass

| Item | Change |
|---|---|
| Magic link TTL | **5 minutes** (`MAGIC_LINK_TTL_MINUTES`) |
| Session lifetime cap | Idle ≤ **60** min, absolute ≤ **8** h (env max + runtime cap) |
| Auth endpoint IP rate limit | `auth_endpoint_ip_attempts` + `platform_auth_ip_attempts` |
| Security audit + owner email alert | `recordSchoolSecurityAudit` + `dispatchTransactionalEmail` on auth/finance events |
| `X-Powered-By` | Disabled on Express API; `poweredByHeader: false` on Next.js |
| Dot-path blocking | Web middleware returns 404 for `/.env` and `/*/.`* segments |
| `NODE_DEBUG` | Rejected at env load |

## Pentest follow-up (2026-12-16)

| Finding | Severity | Fix |
|---|---|---|
| Unauthenticated `/api/v1/onboarding/*` could provision/suspend/enumerate tenants in non-production | Critical | `assertProvisioningAuthorized` — full platform MFA session **or** `X-MySkolOS-Provisioning-Key` (`TENANT_PROVISIONING_SECRET`, ≥32 chars); production still gated by `ALLOW_PROD_PROVISIONING=1` |
| Web `/onboarding` called API without secret / CSRF | High | Server action `provisionSchoolAction` — key stays server-side only |
| Loose PIN batch / void / public checker bodies | Medium | Zod: `ResultPinBatchGenerateSchema`, `ResultPinVoidSchema`, `ResultCheckerCheckSchema` |
| Public result-checker brute force | Medium (residual) | Default rate **12/min** per tenant host + IP (`RESULT_PIN_CHECK_RATE_PER_MINUTE`); still in-process only |

**Residual (not closed by this pass):** upload/PIN/cluster rate limits are not Redis-backed; `/health/ready` may expose dependency posture; full route inventory pentest ≠ production WAF/Contabo sign-off.

## Migrations

| Scope | SQL | Apply |
|---|---|---|
| School (per tenant) | `098_auth_endpoint_ip_attempts.sql` | `pnpm migrate:schools` |
| Control plane | `024_platform_auth_ip_attempts.sql`, `025_client_ip_security.sql` | `pnpm migrate:control` |

The API also runs `applyMigrations(pool, 'control')` on boot via `TenantModule` (idempotent).

## Tests

```text
cd packages/db && pnpm exec node --import tsx --test src/unit/auth-endpoint-ip.test.ts src/unit/ip-access-block.test.ts
cd apps/api && pnpm exec node --import tsx --test --test-concurrency=1 --test-name-pattern="magic link|logout" src/e2e/http-tenant-auth.e2e.test.ts
```

## Limits (honest) — what these controls do **not** claim

| Topic | What is true locally | What is **not** claimed |
|---|---|---|
| **Email sign-in suspension** | 3 bad passwords in 5 minutes → `login_locked_at` blocks that email for **12 hours** (school DB + platform control DB). Clears automatically after 12 h or via password reset / successful password change. | Not a permanent ban; not “forever until admin unlock” unless the account is separately suspended. |
| **Auth IP counting** | Failed attempts on session, reset, and magic-link routes are counted in the **school tenant database** (`auth_endpoint_ip_attempts`) or **control plane** (`platform_auth_ip_attempts`). After **5** failures in **15 minutes**, the client IP gets a **12-hour** block row in **control plane** `client_ip_blocks`. | Counts are **not shared across tenants** for school auth rows (each school DB is isolated). Multiple API processes on one host still share one Postgres — but **multiple API VMs** each have separate in-memory upload/PIN limiters unless you add a shared store. |
| **Route probing (404)** | Any API response with status **404** increments **control plane** `client_ip_route_probe_attempts`; **5** in **30 minutes** → **12-hour** `CLIENT_IP_BLOCKED` on that IP for **all** tenants on that deployment. | Legitimate mistyped API URLs by a real user can contribute to the counter; this is intentional noise rejection, not a WAF replacement. |
| **Upload / result-PIN bursts** | `transfer-security.ts` rate limits are **in-process per API worker** (documented in API startup logs). | Not cluster-wide Redis rate limiting; tuning for multi-replica production needs an owner-approved shared limiter. |
| **Owner security email** | Alerts go to school profile email, else earliest active `school_admin`. Lab uses **email outbox files** when `EMAIL_PROVIDER` is not live. | Delivery is only as trustworthy as your configured mail provider; failed email does **not** roll back the security event (audit row remains). |
| **Password change UI** | Browser calls same-origin `POST /api/v1/auth/password` with CSRF; server revokes all sessions and clears cookies; user must sign in again. | Does not change passwords on other schools where the same email exists (OD-02 school-local identity). |
| **Target A** | Evidence above is from local / synthetic configurations. | Not a production penetration test, not Contabo/WAF/GA readiness, not multi-region DR. |

Tune thresholds in `packages/db/src/auth-endpoint-ip.ts`, `ip-access-block.ts`, and `school-auth.ts` constants — not via undocumented env flags.