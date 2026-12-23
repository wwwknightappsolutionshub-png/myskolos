# MySkolOS — Product specification (owner policy)

**Document status:** Canonical product and demo-launch policy for Split A/2 (2026-12-16).  
**Authority:** Owner-approved decisions in this file override conflicting informal notes until the owner publishes a **dated** change here.  
**Paired documents (2026-12-16):** `MYSKOLOS-PROJECT-HANDBOOK.md` (engineering evidence, supersession register when rows conflict) and `.cursor/rules/*.mdc` (agent constraints aligned to this spec).  
**This file does not:** implement features, assert legal compliance, or replace migrations/OpenAPI/tests as technical truth.

**Related engineering truth:** Handbook, migrations, OpenAPI, and tests remain evidence sources for what is built; **CODE-GAPS** maps policy vs repo.

---

## How to read this document

| Part | Audience | Purpose |
|------|----------|---------|
| **Owner sections** (below) | Product owner, operators, counsel | Plain-language policy for demo launch and behaviour |
| **Technical appendix** | Engineers, security reviewers | Precise rules mapped to familiar product terms |
| **Appendix — CODE-GAPS** | Engineering planning | Each policy line vs **current repository** facts only |

---

## 1. Launch and hosting (public demo)

**What we are doing**  
We will put a **public demo** on **one virtual private server (VPS)** — a single machine on the internet that runs the app — with **HTTPS** (encrypted browser traffic) **before** any public URL is shared.

**Demo content**  
Start with **one or two synthetic demo schools** only (test data, not real pupils or live school records).

**What we are not doing for this launch**  
- **Linux rehearsal:** Skip the isolated Linux deployment rehearsal (historically WP-19G / handbook §K5). Demo proof is the live single VPS, not a separate rehearsal gate.  
- **Formal Target B / OD-12 gate in policy:** There is **no** product policy that blocks the owner from choosing when real school data may enter the system. **OD-12** and Target B remain important **production** concepts; **timing of real data is owner-owned**, not an automatic software interlock in this spec.  
- **Three-host planning as mandatory for demo:** Prior planning assumed **three separate hosts** (handbook §H WP-19F, 2026-12-13). For this demo launch, the owner records a **single-VPS exception**: one VPS may host the public demo. That exception does **not** delete the historical three-host direction for later production scale-out.

**Engineering policy for launch**  
Fix **critical** publicly known security defects (**CVEs** — published vulnerability IDs) **before** demo. **Git commit and push** only when the owner asks.  
**Operator deploy path (single VPS):** `docs/runbooks/single-vps-demo-deploy.md` — HTTPS (Caddy), migrations, ClamAV, synthetic school seed, monitoring test before public URL. Runbook is **untested** until first owner VPS drill (handbook §O).

### 2026-12-23 — Production security pack (phase 1)

| Topic | Policy |
|-------|--------|
| Marketing CMS admin | Obscured path **`/wheretogo`**; legacy **`/admin`** must not serve the CMS UI (404). |
| Session idle | **`SESSION_IDLE_TIMEOUT_MINUTES`** default **5** on school + platform sessions; API slides idle on activity; signed-in web shells auto-logout after idle with server logout. |
| Marketing CMS session | CMS editor token lifetime aligned to **5 minutes** (Payload auth). |
| Demo VPS env | `infra/deploy/env.demo.example` documents session, marketing DB, mailboxes (`MAILBOX_*`), SMTP, and allowlist; operators use **`.env`** + optional `docker-compose.hybrid.yml` for aaPanel/OpenLiteSpeed. |

---

## 2. Tenancy and schools

**One school, one database**  
Each school’s operational data lives in **its own PostgreSQL database**. A separate **control-plane** database holds tenancy registry and platform metadata only.

**Fail-closed**  
If the system cannot confidently map a request to exactly one allowed school tenant, it **denies** the action rather than guessing.

**OD-02 (school-local identity)**  
Accounts and sessions are **per school**. The same email may exist in two schools as unrelated accounts. There is no global school-user directory or cross-school session.

**Multi-campus from day one**  
A single school tenant may operate **multiple campuses** (branches) inside that one database from demo onward.

**Abuse: IP-range blocking (document only in this spec)**  
After documented abuse, operators may **block IP ranges** at the edge. The repository today implements **single-IP** blocks (see CODE-GAPS). Range blocking is **policy intent** for ops/runbooks, not a claimed shipped feature unless CODE-GAPS shows otherwise.

---

## 3. Hostnames and sign-in (B6)

**School apps**  
`schoolname.yourdomain.com` pattern (per-school host under the operator domain).

**Marketing vs school application**  
- **Marketing:** `myskolos.com` (public product site).  
- **School app entry example:** `solution.myskolos.com` or per-school hosts as above — marketing host is **not** the signed-in school application.

**Sign-in surface**  
- **Welcome-only** credential sign-in for schools (`/welcome` and platform engine welcome for operators).  
- Legacy paths such as **`/login`** return a **branded 404** with a path home — not a second login page.

---

## 4. Multi-factor authentication (MFA)

**Required for:** platform operators; school **admin**, **staff**, and **parent** roles (full sign-in must not stop at password alone).

**Relaxed for pupils**  
Pupil / **student** accounts must **not** be subject to a mandatory **TOTP** (authenticator app) mandate. The spec expects **documented alternative mechanisms** (for example device trust, school-issued step-up, or reduced scopes) — see CODE-GAPS for current code behaviour.

**Technical implementation (2026-12-17):** After verified password (or magic-link) sign-in, accounts whose roles are **only** `student` receive a normal **`full`** school session cookie with no `enrollment_required` or `mfa_required` step. Optional voluntary MFA for pupils is not blocked, but the product does not force TOTP enrolment before portal or announcement flows. Admin, staff, parent, and mixed-role accounts keep mandatory MFA unchanged (`packages/db/src/school-auth.ts`).

**Platform**  
Platform administrator login remains MFA-gated consistent with existing control-plane auth.

---

## 5. Fees, payments, results, payroll

**Invoices**  
Only the **bursar** role **creates** fee invoices and schedules. The **`accounts`** role may **record payments** when enabled in the settings matrix — not create invoices.

**Recording payments**  
Who may **record** payments is driven by the school **settings role matrix** (configurable permissions), not an implicit “admin can do everything” default.

**Deleting fees**  
School **admins** may **delete** fee-related records where business rules allow (owner policy). Posted-money integrity rules still apply where the product enforces reversals instead of silent deletes (see CODE-GAPS).

**Results**  
**Flexible result edits** are allowed by owner policy — editorial correction workflows for marks and report content without pretending released history was never wrong. Engineering must still avoid silent tampering with audit expectations (see CODE-GAPS).

**Payroll**  
**Offline payroll and payslips only** for demo — no live bank payout integration required for launch. Statutory tax formulas remain a separate, counsel-qualified concern where applicable.

---

## 6. Platform Control Centre

**Aggregates without grant**  
Platform operators may view **fleet-level counts and billing-style aggregates** (for example student counts, MRR-style metrics) **without** a per-school support grant.

**Detail with grant**  
Row-level school data (pupil rows, fee ledgers, searchable cross-tenant user lists) requires a **time-limited OD-13-style grant** with **audit**.

**Break-glass**  
Emergency access remains **audited** break-glass — rare, logged, reviewed.

**Build standard**  
**Full** Platform Control Centre modules: real persistence, APIs, authorisation, UI wired to endpoints, and tests. **No thin shells** and **no fake “Connected”** catalog labels without evidence.

---

## 7. Backup and rollback

**Before real school data**  
The **platform UI** must connect configuration to a **backup VPS** (second machine or backup role) before accepting **real** school data on the primary demo/production path.

**Cadence**  
- **Daily per-school incremental** backups.  
- **Skip** a school on a given day if **no changes** since the last successful backup for that school.

**Interim on one VPS**  
Until the backup VPS connection is live, **weekly manual** backup on the single VPS is acceptable as an **interim** measure only.

**Rollback**  
Rollback means **restore from backup** — not ad hoc database surgery. No claim of measured RPO/RTO until drills exist.

---

## 8. Public web, marketing, and PWA

**Search indexing**  
- **Index** the marketing site root and public marketing pages.  
- **Never index** `/app` signed-in application routes (and related private surfaces).

**Contact**  
Marketing **contact form** **stores inquiries** (operator inbox / persistence) — not a claim of external email delivery unless configured.

**Per-school public site**  
**Every** school gets a **per-school public site** (WEB-01-style `/site` or equivalent host routing).

**PWA**  
Progressive Web App support is a **high** priority for demo (installability, offline shells where designed).

---

## 9. Brand and accessibility

**Brand**  
Use handbook palette and fonts (`#00203F`, `#004E89`, `#007EA7`; Bricolage Grotesque via design tokens; Anek for UI/body). Reference screenshots are **inspiration only** — not pixel copies or competitor branding.

**Accessibility**  
Fix **serious** accessibility issues before public demo. WCAG level claims require test evidence; this spec does not assert certification.

---

## 10. Messaging and notifications

**Channels**  
Email (SMTP), SMS, and WhatsApp send when **keys** are configured; otherwise fail-closed or honestly deferred — **no fake sent**.

**Quiet hours**  
**School-configurable** quiet hours; configuration available at **school** and **platform** levels where the product already separates those planes.

---

## 11. Payments and gateways

**Owner decision (2026-12-17) — Payment gateway Phase A**

| Rule | Policy |
|------|--------|
| Secrets | **Platform-only**; paste in Platform → Payment gateways; **encrypt at rest** on control plane (`v1$`); **audit** writes; **GET never returns plaintext** secrets |
| Catalog v1 | **bachs**, **flutterwave**, **stripe**, **nomba**. **Paystack legacy** code may remain but is **not** the Phase A default path |
| Default | **One** active platform default provider at a time; **schools do not choose** provider |
| Bachs Phase A | **Full** adapter (test + live): platform UI, school connector, parent fee checkout, SaaS checkout, webhooks, fail-closed when misconfigured |
| Flutterwave v1.1+ | **Full** adapter (A.11.2): subaccount split, post-webhook transaction verify |
| Stripe v1.2 (2026-12-17) | **Full** adapter (A.11.3): Connect destination Checkout Session, `checkout.session.completed`, session retrieve verify |
| Nomba v1.2 (2026-12-17) | **Full** adapter (A.11.4): checkout order, `payment_success`, HMAC headers + transaction verify |
| School UI | Provider-specific connector on `/app/payments` when that provider is platform default; enable online payments; bank transfers unchanged |
| Rows | **Separate test and live** credential rows per provider |
| Compliance | Full public compliance statement allowed only with **counsel review before publish** (unchanged) |

**School fee checkout (behaviour)**  
- When default is **Bachs** and school connector is ready: hosted checkout via Bachs (`POST /v1/checkout-sessions`, webhooks `collection.succeeded` / `checkout.completed`).  
- When default is **Flutterwave** and school connector is ready: `POST https://api.flutterwave.com/v3/payments`; webhook **`charge.completed`**; **`verif-hash`**; optional **`GET /v3/transactions/{id}/verify`**.  
- When default is **Stripe** and school connector is ready: Checkout Session NGN + Connect `payment_intent_data.transfer_data.destination`; webhook **`checkout.session.completed`**; **`Stripe-Signature`**.  
- When default is **Nomba** and school connector is ready: `POST …/checkout/order`; webhook **`payment_success`**; **`nomba-signature`** + **`GET /v1/transactions/accounts/single`**.  
- When default is **not ready** or school connector incomplete: **“Coming soon”** / honest not-configured copy — **no fake success**.  
- **Paystack legacy** remains for environments with **no** `platform_payment_gateways` default (historical lab path only).

**SaaS billing**  
Subscription checkout uses the **same platform default** (any catalog provider when default). Control-plane ledger only — never mixed into school fee invoices.

**Operator sandbox drills:** `docs/runbooks/payment-gateway-sandbox-checklist.md` (live HTTP **NOT RUN** without owner keys).

**Public result PIN checker**  
Unchanged — public with rate limits.

---

## 12. Security and compliance statement

**Secrets**  
Never commit secrets to Git. Tenant provisioning uses either a **full platform MFA session** or **`TENANT_PROVISIONING_SECRET`** (minimum length enforced in env schema) — not open onboarding in production.

**Malware scanning**  
**File scanning ON** from first deploy: `orchestrated` or `clamav` modes per env — uploads fail closed when scanning is unavailable in production-shaped config.

**IP blocks**  
Keep existing **client IP block** behaviour for route probing and auth abuse; extend operationally per §2 range policy when infra supports it.

**Sessions**  
**Shorter school session timeout** than today’s defaults where owner configures — idle and absolute bounds set for demo hardening.

**Compliance statement**  
A **full compliance statement** may be drafted for marketing or counsel packets, with a **mandatory note**: **counsel review required before publish** — no agent or engineer certifies legal adequacy.

---

## 13. Engineering and quality policy

| Rule | Meaning |
|------|---------|
| No fake Connected UI | Status labels must match real endpoints and tests |
| Tests required | Features are not “done” until relevant automated tests exist and have been run for the change |
| 21-step roadmap | **Historical sequencing reference only** for this spec; demo scope is §14, not a parallel tracker |
| Critical CVEs | Address before demo |
| Git | Commit/push **owner request only** |

---

## 14. Demo scope (K1–K15)

**Owner decision:** Scope **K1 through K15** — interpreted as **master-roadmap Steps 1–15** (Phase 1 local modules L0–L11 plus Phase 2 local application completion including Platform CC and local acceptance) — must **all** be **commercially demonstrable** at public demo.

Steps **16–21** (live providers as live, production infra in service, pilot, GA) are **not** required to **open** the public demo per §1, though individual features may still show “not configured” honestly.

---

## 15. Privacy and forbidden features

**Marketing**  
Plain-language **privacy policy** on the marketing site.

**In-app**  
Deletion / correction **request** flows in the application (school review queue).

**Audit logs**  
Retain **one year** (policy target; engineering retention enforcement — see CODE-GAPS).

**Data location**  
“Host anywhere” documented; legal **data-residency** claims may move to a later dated policy — no invented residency certainty here.

**Off by policy (unchanged)**  
- **OD-14:** no public unauthenticated child self-registration.  
- **OD-28:** no AI on school/pupil data.  
- **OD-29:** no BVN collection; any future BVN use requires a **new dated owner decision**.

---

## 16. Operations

**Patching**  
**Manual VPS patches** by the operator for demo.

**Monitoring**  
**Monitoring plus email alerts** must be in place **before** public demo URL.

**Redis job queue**  
**Phase 2** — document now; **ADR** (architecture decision record) later before production-scale queue change. Current worker uses in-process queue per handbook evidence.

---

## 17. Documentation governance

| Document | Role |
|----------|------|
| **PRODUCT-SPEC.md** (this file) | **Canonical** owner product and demo policy |
| MYSKOLOS-PROJECT-HANDBOOK.md | Engineering status, ADRs, OD register, test evidence — supersession register points here when handbook rows lag policy |
| `.cursor/rules` | Agent constraints — aligned 2026-12-16 to this spec (`00`, `10`, `70`, `75`, `80`, `85`, `86`, `60`) |

**Policy changes:** Owner-only, **dated** entry in §18 changelog (or new dated section) — no silent drift.

---

## 18. Changelog

| Date | Change |
|------|--------|
| 2026-12-16 | Split A/2: Initial PRODUCT-SPEC from owner-approved launch, tenancy, security, and demo scope decisions. |
| 2026-12-16 | Split B: Recorded in handbook (supersession register, §F/H/K clarifications, changelog); `.cursor/rules` and `README.md`/`HISTORICAL.md` aligned. |
| 2026-12-17 | Payment gateway Phase A: platform `platform_payment_gateways`, Bachs adapter, stub providers, default-provider dispatch (owner decisions in §11). |

---

# Technical appendix

## A.1 Launch topology

| Item | Policy value |
|------|----------------|
| Demo hosts | 1 VPS (owner exception to prior three-host WP-19F planning) |
| TLS | Required before public URL |
| Data class at demo open | Synthetic demo schools (1–2); real data timing owner-owned |
| WP-19G Linux rehearsal | Skipped for demo policy |
| OD-12 interlock | Not a formal policy gate in PRODUCT-SPEC |

## A.2 Tenancy resolution

- Registry maps host → tenant id → dedicated DB URL (server-side only).  
- Reject client-supplied DB identifiers.  
- `CLIENT_IP_BLOCKED` and related probes remain enabled; CIDR range blocking is ops documentation until implemented (CODE-GAPS).

## A.3 Host routing (B6)

| Surface | Host pattern |
|---------|----------------|
| Marketing | `myskolos.com` |
| Example school platform host | `solution.myskolos.com` or `*.yourdomain.com` |
| School tenant | `schoolname.yourdomain.com` |
| Auth UI | `/welcome`, `/engine/welcome`; `/login` → 404 + home link |

## A.4 MFA matrix (target)

| Principal | Password-only session | TOTP / second factor |
|-----------|----------------------|----------------------|
| Platform admin | Denied | Required |
| school_admin, staff roles, parent | Denied at full auth | Required |
| student (pupil) | Policy: relaxed TOTP mandate | Alternatives per product design |

## A.5 Finance and results (target RBAC)

| Action | Intended role gate |
|--------|-------------------|
| Create invoice | **bursar** only |
| Record payment | Settings role matrix (`bursar`, `accounts`, `school_admin` toggles) |
| Delete fee rows | `school_admin` where allowed |
| Edit released results | Flexible correction workflows (owner) vs immutable audit rows (engineering rules) |

## A.6 Platform OD-13 B4

- Aggregates: `tenant_usage_rollups`, subscription/MRR control-plane tables.  
- Detail: support grant + audit + expiry.  
- Break-glass: explicit audited path.

## A.7 Backup architecture (target)

```text
[Primary VPS] --daily incremental per school--> [Backup VPS / destination]
                     |
                     +-- skip if no delta since last backup
Interim: weekly manual on single VPS until destination connected
Rollback: restore backup only
```

Platform UI: `backup_destination` infra settings + backup inventory modules (see CODE-GAPS).

## A.8 Public SEO / robots policy

- `allow: /` for marketing crawlers  
- `disallow: /app/`, `/welcome`, `/platform/`, `/api/`, etc.  
- Per-tenant `/site` public.

## A.9 Env and security knobs (reference)

| Knob | Purpose |
|------|---------|
| `TENANT_PROVISIONING_SECRET` | Provisioning API when no platform session |
| `FILE_SCANNER=orchestrated\|clamav` | Production-shaped scanning |
| `SESSION_IDLE_TIMEOUT_MINUTES` | Idle timeout minutes (default **5** — 2026-12-23 security pack) |
| `RESULT_PIN_CHECK_RATE_PER_MINUTE` | Public PIN checker rate limit |

## A.10 Messaging

- SMTP / SMS / WhatsApp: configured via secrets references; quiet hours APIs at school and control-centre paths.  
- No synthetic delivery success.

## A.11 Payments

- Platform default from `platform_payment_gateways.is_default` (Phase A 2026-12-17).  
- Bachs sandbox base `https://sandbox-api.bachs.io`, live `https://api.bachs.io`.  
- Checkout: `POST /v1/checkout-sessions` with **`pricing`** (`unit_amount` decimal NGN string, `currency` NGN) for dynamic school fees; optional **`transfer_data`** for school destination account (field name `account` per API reference — verify against live sandbox).  
- Webhooks: verify **`X-Bachs-Signature-V2`** / **`X-Bachs-Timestamp`** HMAC-SHA256 over `{timestamp}.{raw_body}`; fulfil on **`collection.succeeded`** or **`checkout.completed`** only after **`GET /v1/checkout-sessions/{checkout_id}`** shows paid (`status` **completed**, `payment_status` **succeeded** when present) and amount/reference match the control-plane checkout row.  
- Fixture key `test_fixture` skips HTTP in tests/lab.  
- Paystack legacy: `platform_paystack_settings` when **no** default gateway row.

### A.11.1 Catalog provider status (v1.2 — 2026-12-17)

| Provider | Status |
|----------|--------|
| bachs | **Done** — A.11 Bachs rows + `transfer_data.account` tests |
| flutterwave | **Done** — A.11.2 |
| stripe | **Done** — A.11.3 |
| nomba | **Done** — A.11.4 |
| Paystack | Legacy only — **not** migrated into `platform_payment_gateways` |

### A.11.2 Flutterwave (developer.flutterwave.com v3 — 2026-12-17)

| Topic | Assumption |
|-------|------------|
| API base | `https://api.flutterwave.com/v3` for both sandbox and live; **mode is implied by secret key** (`FLUTTERWAVE_PUBLIC_KEY` optional in UI; not required for server init) |
| Init | `POST /v3/payments`, `Authorization: Bearer {SECRET_KEY}`, body `amount` (NGN major units string), `tx_ref`, `currency` `NGN`, `redirect_url`, `customer.email` → response `data.link` hosted URL |
| School split | `subaccounts: [{ id: "<subaccount_id>", transaction_charge_type: "flat_subaccount", transaction_charge: <NGN major> }]` when optional platform fee (kobo) set on school connector |
| Webhook URL | `POST /api/v1/flutterwave/webhook` (CSRF-exempt; raw body preserved) |
| Webhook verify | HTTP header **`verif-hash`** must equal dashboard **secret hash** stored in platform `webhookSecret` (constant-time compare; **not** body HMAC in v3) |
| Fulfil event | **`charge.completed`** only; require `data.status === successful`, `data.tx_ref`, amount/currency check against control-plane checkout row |
| Fixture | API secret `test_fixture` skips outbound HTTP (lab/tests) |
| Post-webhook verify | **`GET /v3/transactions/{id}/verify`** when `data.id` present; amount must match checkout row |
| Sandbox e2e | Owner keys only — see runbook; not claimed from repo tests |

### A.11.3 Stripe (docs.stripe.com — 2026-12-17, NGN-first)

| Topic | Assumption |
|-------|------------|
| API | `https://api.stripe.com/v1`; secret key in platform `apiSecret`; webhook signing secret `whsec_` in `webhookSecret` |
| Init | `POST /v1/checkout/sessions`, `mode=payment`, `line_items[0][price_data][currency]=ngn`, `unit_amount` = kobo, `customer_email`, `success_url` / `cancel_url` |
| Connect | School `stripe_connected_account_id` (`acct_…`) → `payment_intent_data[transfer_data][destination]`; optional `application_fee_amount` (kobo) from school connector |
| Metadata | `metadata[myskolos_reference]` + `client_reference_id` for webhook mapping |
| Webhook | `POST /api/v1/stripe/webhook`; event **`checkout.session.completed`**; verify **`Stripe-Signature`** on raw body |
| Post-webhook verify | `GET /v1/checkout/sessions/{id}`; require `payment_status=paid` and amount_total match |
| Fixture | `apiSecret=test_fixture` skips HTTP in unit tests |

### A.11.4 Nomba (developer.nomba.com — 2026-12-17, NGN-first)

| Topic | Assumption |
|-------|------------|
| Base URL | Live `https://api.nomba.com`; sandbox `https://sandbox.nomba.com` (pairs with gateway `mode`) |
| Platform credentials | `publicKey` = parent **accountId** header; `apiSecret` = `clientId:clientSecret` (encrypted); `webhookSecret` = dashboard signature key |
| Auth | `POST /v1/auth/token/issue` with `grant_type=client_credentials` + `accountId` header |
| Init | Live `POST /v1/checkout/order`; sandbox `POST /sandbox/checkout/order`; body `order.amount` NGN major string, `orderReference`, `callbackUrl`, `customerEmail`, optional `order.accountId` (school sub-account UUID), `orderMetaData.myskolos_reference` |
| Webhook | `POST /api/v1/nomba/webhook`; event **`payment_success`**; verify **`nomba-signature`** using colon-delimited HMAC payload per Nomba docs + **`nomba-timestamp`** |
| Post-webhook verify | `GET /v1/transactions/accounts/single?transactionRef={transactionId}`; require `status=SUCCESS` |
| Split | Optional `splitRequest.platformFee` major NGN string when school `nomba_platform_fee_kobo` set — confirm against live sandbox |
| Fixture | `apiSecret=test_fixture` skips HTTP in unit tests |

## A.12 Demo scope mapping (K1–K15 → roadmap Steps 1–15)

| K label | Roadmap step | Summary |
|---------|--------------|---------|
| K1–K12 | Steps 1–12 | L0–L11 local modules |
| K13 | Step 13 | Remaining approved functionality + Platform CC |
| K14 | Step 14 | Cross-module integration |
| K15 | Step 15 | Local acceptance (security, browser, API, DB, tenant isolation, recovery) |

Handbook §J lists DONE-VERIFIED for local Target A; demo still requires owner acceptance that behaviour matches **this** spec (CODE-GAPS).

---

# Appendix — CODE-GAPS (repository facts only)

**Method:** Static repository review 2026-12-16. No test run claimed in this appendix.  
**Legend:** **Met** = evidence of implementation; **Gap** = spec policy not met or only partial; **Policy-only** = spec documents intent without code requirement yet.

| Spec topic | Policy (short) | Repository fact | Gap? |
|------------|----------------|-----------------|------|
| Single VPS demo | Owner exception vs handbook §H three-host minimum | `MYSKOLOS-PROJECT-HANDBOOK.md` §H still records three failure domains / min three hosts (2026-12-13). PRODUCT-SPEC records demo exception; handbook not updated in Split A/2. | **Policy-only** (docs diverge until owner merges) |
| Skip Linux rehearsal | WP-19G not a demo gate | Handbook §K5 WP-19G **STATUTORY — NOT RUN** | **Met** (not required for demo per this spec) |
| OD-12 policy gate | Owner owns real-data timing | OD-12 remains in handbook; no software “Target B interlock” file found | **Policy-only** |
| One DB per school | Tenancy | Migrations, tenant resolver, e2e isolation tests | **Met** |
| Fail-closed tenant | Unknown tenant denied | `TenantAccessError`, registry resolution in API | **Met** |
| IP-range block after abuse | Document CIDR blocking | `client_ip_blocks` stores **single** `client_ip` (`packages/db/src/ip-access-block.ts`); no CIDR range table located | **Gap** (range policy only) |
| OD-02 | School-local identity | `school-auth.ts`, separate sessions per host | **Met** |
| Multi-campus day one | Campuses in one tenant | `packages/db/src/campuses.ts`, `campus-switcher-verify.mjs` evidence; UI campus setup in `setup-client.tsx` | **Mostly met** (verify UX on all flows) |
| B6 hosts | `schoolname.yourdomain.com`, marketing split | Dev fixtures use `*.test.localhost`; marketing routes under `(marketing)`; handbook describes pattern | **Gap** (production DNS/TLS not in repo) |
| Welcome-only; `/login` 404 | Auth surface | `legacy-auth-paths.ts`, `multi-host-auth.spec.ts` redirects `/app` → `/welcome` | **Met** |
| MFA platform + staff + parent | Required | `school-auth.ts` line 185+: mandatory MFA; platform MFA e2e | **Met** for mandatory MFA generally |
| Pupil MFA relaxed (no TOTP mandate) | Students exempt from TOTP mandate | `schoolAccountRolesRequireMandatoryMfa` — student-only → `full` session; staff/parent unchanged; e2e pupil portal password-only | **Met** |
| Bursar-only creates invoices | **Bursar** only (not `accounts`) | `FEE_INVOICE_CREATOR_ROLES = ['bursar']` in `fee-sod.ts`; tests `fee-sod.integration.test.ts` | **Met** |
| Payment recording via settings matrix | Configurable | `school_control_settings.fee_payment_record_roles` migration `100_fee_sod_settings.sql`; Control Centre `/app/control-centre/fee-access`; `requireFeePaymentRecorder` | **Met** |
| Admins may delete fees | Owner allows delete | `voidInvoice` requires `school_admin` (`FEE_VOID_ADMIN_REQUIRED`); SQL triggers on posted money unchanged — void without allocations, not silent DELETE | **Partial** (void admin-only; hard DELETE still blocked by triggers) |
| Flexible result edits | Owner allows correction | `updateReportCardFormComment` updates issued card payload; broader mark immutability rules in rules/docs (`released results` not silently edited) | **Partial** |
| Payroll offline / payslips only | No live payout | Paystack payout fail-closed; payroll tables and payslip flows exist; statutory formulas not approved in handbook | **Mostly met** (statutory formulas still open) |
| Platform aggregates without grant | B4 rollups | `tenant_usage_rollups`, platform analytics dashboards | **Met** |
| Grant for row detail | OD-13 | Grant approve/revoke/enforce paths in API e2e | **Met** |
| Full Platform CC, no thin shells | All modules real | Console routes use live `ccGet`/`ccPost` panels or honest restricted copy; catalog tracks **NOT_CONNECTED**/**DEFERRED** (migrations UI, tenant export delivery OD-12, deploy buttons); `PlatformModuleShell` is layout only | **Partial** |
| Fake Connected UI forbidden | Honest status | Catalog explicitly marks PARTIALLY_CONNECTED with notes; some CONNECTED entries may lack demo-grade tests — requires per-module test audit | **Partial** |
| Backup VPS before real data | UI connects destination | `infrastructure-settings.ts` key `backup_destination`; backup page copy says **lab metadata** / Contabo deferred; WP-19H **NOT RUN** | **Gap** |
| Daily incremental per school; skip if unchanged | Backup policy | No job locating per-tenant incremental with change detection found | **Gap** |
| Weekly manual interim on one VPS | Interim | Manual ops only; not automated in repo | **Policy-only** |
| Rollback = restore only | | Restore drills UI records notes only (`restore-drills-panel.tsx`); WP-19D local evidence elsewhere | **Partial** |
| Index marketing; not `/app` | SEO | `apps/web/src/app/robots.ts` disallows `/app/` | **Met** |
| Contact form stores inquiries | | Marketing `ContactForm`, e2e `marketing.spec.ts`, local inbox env | **Met** |
| Per-school public site | | `/site` CMS routes per handbook WEB-01 | **Met** |
| PWA high priority | | `pwa-cache-policy.ts`, manifest/service worker tests | **Met** (priority is policy; implementation exists) |
| Brand palette/fonts | | Design tokens documented in handbook | **Met** |
| Serious a11y before demo | | `accessibility.spec.ts` and partial fixes; not a full audit certificate | **Partial** |
| SMTP/SMS/WhatsApp when keys | | Adapters fail-closed; COM-02 deferred parts in platform catalog | **Partial** |
| Quiet hours school + platform | | `quiet-hours.ts`, control-centre PATCH routes | **Met** |
| Platform payment gateways catalog (2026-12-17) | Bachs, Flutterwave, Stripe, Nomba full checkout | `gateway-dispatch.ts`, four webhook routes, school PUT connectors, unit tests + runbook | **Met** (code + tests); live sandbox drill **NOT RUN** without keys (handbook §O) |
| Platform secrets encrypted; GET no plaintext | | `platform-payment-gateways.ts` `v1$` sealing; list DTO masks secrets | **Met** |
| Paystack test when configured | | Legacy `platform_paystack_settings` when no default row; Paystack UI on school payments | **Met** (legacy path) |
| “Coming soon” when not configured | | `gatewayStatus` / `onlinePaymentsLabel` on GET `/school/payment-setup`; payments + finance dashboard copy | **Met** |
| No fake payment success | | Webhook-only gateway posts in `fees.ts`; fail-closed when platform/school connector incomplete | **Met** |
| Pluggable gateways (not Paystack-only) | | Default from `platform_payment_gateways.is_default`; Bachs adapter; Paystack fallback without default row | **Met** (Phase A) |
| SaaS billing default gateway | | `initializeOnlineCheckout` for all four catalog defaults; ledger control-plane | **Met**; legacy Paystack naming in some status fields |
| Public result PIN + rate limits | | `transfer-security.ts`, `RESULT_PIN_CHECK_RATE_PER_MINUTE` | **Met** (in-process limiter; Redis cluster gap in security audit doc) |
| Secrets not in Git | | `.env.example` placeholders; gitleaks evidence in handbook | **Met** (process) |
| Provisioning secret or platform session | | `provisioning-auth.ts`, onboarding `actions.ts` | **Met** |
| File scanning ON first deploy | | `FILE_SCANNER` prod boot rules in `env.ts` / API | **Met** (when env set) |
| Keep IP blocks | | `ip-security-middleware.ts` | **Met** |
| Shorter school session timeout | | Default `SESSION_IDLE_TIMEOUT_MINUTES` **5** (2026-12-23); idle slide + web idle monitor; absolute cap via env | **Met** (default); tune via env |
| Compliance statement + counsel note | | No compliance statement file in repo | **Gap** (content) |
| Tests required before done | | Suites exist; individual features vary | **Process** |
| K1–K15 demo scope | Steps 1–15 demonstrable | Handbook §J marks Steps 1–15 DONE-VERIFIED locally; CODE-GAPS rows show demo-vs-spec deltas | **Partial** |
| Privacy policy on marketing | | Marketing CMS pages; confirm live copy on deploy | **Verify at deploy** |
| In-app deletion requests | | `deletion-request-form.tsx`, control-centre queue | **Met** |
| Audit logs 1y retention | | Infra retention up to 3650 days for backup setting; **no** `school_audit_events` 1-year purge policy located | **Gap** |
| Host anywhere / residency doc later | | Handbook deferrals | **Policy-only** |
| OD-14 / 28 / 29 off | | Rules and handbook | **Met** (policy) |
| Manual VPS patches | | Not in repo | **Ops** |
| Monitoring + email alerts before demo | | No monitoring stack committed under `infra/` for demo | **Gap** |
| Redis queue Phase 2 + ADR later | | In-process `platform-action-queue`; Redis removed from production compose (WP-19F) | **Met** (current); **Gap** for future Redis queue spec |

---

## CODE-GAPS — engineering pointers (non-exhaustive file list)

| Area | Starting paths |
|------|----------------|
| Fee SoD / roles | `packages/db/src/fees.ts` (`requireFeeStaff`), handbook OD-40 |
| Invoice void vs delete | `packages/db/src/fees.ts` (`voidInvoice`), `migrations/school/010_fees.sql` triggers |
| Results flexibility | `packages/db/src/grade-logbook.ts` (`updateReportCardFormComment`) |
| Paystack vs gateway abstraction | `packages/contracts/src/paystack.js`, `apps/api/src/create-app.ts` webhook paths |
| Platform payment gateways | `packages/db/src/platform-payment-gateways.ts`, `bachs-gateway.ts`, `flutterwave-gateway.ts`, `apps/api/src/platform-payment-gateways.controller.ts`, `apps/web/.../platform/payment-gateways/` |
| Platform CC completeness | `apps/web/src/lib/platform-control-centre.ts`, `apps/web/src/app/(product)/platform/(console)/` |
| Backup / incremental | `apps/web/src/app/(product)/platform/(console)/backup/`, `packages/db/src/infrastructure-settings.ts` |
| IP blocks | `packages/db/src/ip-access-block.ts`, `migrations/control/025_client_ip_security.sql` |
| Pupil MFA | `packages/db/src/school-auth.ts`, `apps/web/e2e/announcements-portals.spec.ts` |
| Multi-campus | `packages/db/src/campuses.ts`, `scripts/campus-switcher-verify.mjs` |
| MFA / sessions | `packages/contracts/src/env.ts` session timeouts |
| PWA / robots | `apps/web/src/lib/pwa-cache-policy.ts`, `apps/web/src/app/robots.ts` |
| Rate limits | `apps/api/src/transfer-security.ts`, `docs/evidence/security-audit/2026-12-03-OWNER-SECURITY-HARDENING.md` |

---

*End of PRODUCT-SPEC.md*