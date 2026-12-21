# MySkolOS Project Handbook

**Role (2026-12-16):** Engineering reference — architecture, tenancy, migrations, module register, test evidence, and developer setup (section N).  
**Canonical owner product and launch policy:** [`PRODUCT-SPEC.md`](./PRODUCT-SPEC.md) (Split A/2, 2026-12-16). Policy changes only with a **dated entry in PRODUCT-SPEC**. This handbook records implementation facts and historical tests unless a row in the supersession register below says otherwise.

**Supersedes:** the former engineering Markdown bundle (`docs/00`–`docs/47`, phase ledgers, duplicate doc packs, and deployment checklists) **after** those facts were transferred here.  
**Does not supersede:** PostgreSQL migrations, application source, or dated owner entries in `PRODUCT-SPEC.md`.

Read **`PRODUCT-SPEC.md`** for launch phases, demo VPS, integrations behaviour, fee/results policy, and ops expectations. This handbook is not a production-readiness certificate and not a legal opinion.

A copy of the Markdown that existed before this consolidation is stored **outside** the repository at `C:\Users\Knight Hub\Desktop\MySkolOS-docs-backup-20261110` (564 Markdown files, taken 2026-11-10). That backup is for recovery of deleted documents. It is not a second status tracker.

Root-level closure/audit Markdown files are indexed in [`HISTORICAL.md`](./HISTORICAL.md) — historical evidence only, not launch authority.

---

## Owner launch policy — handbook supersession register (2026-12-16)

Owner launch authority is **`PRODUCT-SPEC.md`**. Rows below remain in this handbook as **engineering history**; agents and implementers follow **PRODUCT-SPEC** where they differ. Code may lag; gaps belong in PRODUCT-SPEC appendix CODE-GAPS.

| Topic | Handbook still shows (historical) | Owner policy (`PRODUCT-SPEC.md`) |
|---|---|---|
| Infrastructure | §H WP-19F (2026-12-13): three failure domains; **no** single-server exception | **Single-VPS exception** for phase-1 public demo; dedicated backup VPS/UI before real school data |
| Real school data | OD-12/OD-43; §A; §F; §K8: formal Target B before live pupil/finance data | **No formal Target B/OD-12 paperwork gate**; owner owns real-data timing and risk |
| Fee SoD | OD-40 Option A: `school_admin` fee breadth (§A, §F) | **Bursar only** creates invoices; **`accounts`** may record payments via settings matrix; **school_admin** voids unpaid invoices |
| Results | §F/D: released results via version/reversal, not silent edit | **More flexible edits** with permissions and audit (policy supersedes reversal-only wording here) |
| MFA | Broad privileged-MFA language in §F | Required: platform operator, admin, staff, parent; **relaxed for pupils** (no pupil TOTP mandate) |
| Malware scan | Fail-closed when scanner unavailable (§F, §G) | **Scanning ON from first deploy** — no `FILE_SCANNER=unavailable` on deployed hosts |
| Deploy rehearsal | WP-19G statutory Linux checklist | **Skip Linux rehearsal** for owner’s initial demo path (PRODUCT-SPEC) |
| Roadmap | §J–K 21-step sequence | Tables **retained as test evidence**; **not daily prioritisation** — use PRODUCT-SPEC launch phases |
| Payments UI | Strict fail-closed without `secret_ref` in §G | Paystack **test** when configured; **“Coming soon”** when not; **no fake success**; **pluggable gateways** (not Paystack-only hardcode) |
| Demo scope priority | §J–K daily queue | **K1–K15** (= roadmap Steps **1–15**) must be commercially demonstrable at public demo per PRODUCT-SPEC §14 |
| Backup before real data | WP-19H statutory off-host drill | Platform UI connects **backup VPS**; daily per-school incremental; interim weekly manual on one VPS until connected |
| File scanning | Fail-closed when scanner unavailable (lab) | **Scanning ON** on every deployed host (`orchestrated` / `clamav`) |
| Git / CVEs | Historical process scattered in rules | **Critical CVEs** before demo; **commit/push owner-only** (PRODUCT-SPEC) |

**Unchanged non-negotiables:** one PostgreSQL database per school; fail-closed unknown tenant/authz; OD-02 school-local identity; OD-13 grants for row-level school data; OD-13 **B4 aggregates only** (ADR-017); OD-14 public child self-registration off; OD-28 AI on pupil data off; OD-29 BVN off; secrets never in Git; tenant-isolation failures remain release blockers.

---

## A. Project overview

### Product name and purpose

**MySkolOS** is a multi-school software service for Nigerian education organisations, from kindergarten (KG) through senior secondary school (SSS). One organisation operates the platform. Each school’s operational records stay in that school’s own database so one school cannot read or change another school’s records.

Do not brand the product as “SchoolKit”.

### Target market and education levels

- Country context: Nigeria.
- Levels: KG through SSS.
- School years, terms, classes, arms, grading and age-appropriate workflows must be configurable per school.
- Initial currency default is NGN. Initial interface language is English. Neither is a reason to hard-code fiscal or academic rules.
- Planning figures of about 100 or 200 schools and about 500 accounts are **not** measured capacity. Peak concurrency remains an open planning item (OD-01).

### Business objectives

1. Run school operations: admissions, pupils, guardians, staff, classes, attendance, assessments, results, fees, documents and the family portal.
2. Run the platform business: school lifecycle, plans, support access and a public marketing site.
3. Keep tenant isolation and integrity controls even when a feature is convenient to shortcut. **Launch policy (PRODUCT-SPEC 2026-12-16):** flexible fee/result corrections with permissions and audit — not silent edits (supersession register).
4. Reach a commercially usable **local** product on synthetic data before any live school data or live vendor connection.

### Approved scope and deferred scope

The owner approved the catalogue on 2026-10-26 (ADR-015). Historical labels **P0** (first-pilot product language) and **P1** (later-phase product language) remain. On 2026-11-06 the owner required every **approved** catalogue module to be commercially functional **locally** before live vendors. A P1 label is not a reason to leave a local module as a stub.

**In the approved catalogue:** platform administration and school lifecycle; identity, roles, audit; school configuration and academic structure; admissions and student/guardian records; classes, attendance, assessments, report cards; fees, invoices, receipts and manual payments; staff directory and basic payroll; announcements; parent, student and staff portals; documents and imports; essential reporting; security operations; the public marketing site; and the later specialist modules named in section D (subscriptions, accounting depth, statutory payroll, CBT, library, transport, boarding, clinic, behaviour, store, assets, result PINs, per-school CMS, homework, calendar).

**Explicitly not approved as live behaviour:**

- A named ministry, exam board, bank, tax authority, SMS provider or payment gateway is not “on” because a screen exists.
- Public unauthenticated self-registration of children (OD-14).
- Artificial intelligence on school or pupil data (OD-28).
- Collection of Bank Verification Numbers (OD-29).
- **(Superseded for launch policy by PRODUCT-SPEC 2026-12-16 — see supersession register.)** Handbook OD-12/OD-43 text: live pupil, guardian, staff or finance data before an explicit Target B go.
- Treating a local test pass as a production launch.

### Confirmed owner decisions (do not reopen)

| Topic | Decision |
|---|---|
| Product name | MySkolOS |
| Screenshots | Inspiration only. Do not copy another product’s screens or branding. |
| Colours | `#00203F`, `#004E89`, `#007EA7` |
| Display type | Bricolage Grotesque only through the Next.js local font variable `--font-display`. Never a bare CSS family name `"Bricolage Grotesque"`. |
| UI/body type | Anek Latin, self-hosted |
| School login | School-local accounts and sessions. No global school-user index, no cross-school account linking, no “find my school by email” (OD-02, ADR-003). |
| Host pattern | Option A: school hosts under `*.myskolos.com` with host-only cookies (OD-07). DNS and certificates are **not** issued. |
| Support access | Time-limited grants with scope, reason, approval, expiry, revocation and audit (OD-13). Row-level school pupil/finance/staff records stay grant-gated. Platform fleet views may use **B4 aggregates only** (ADR-017). |
| Platform Control Centre build | Full vertical slices only: control-plane persistence, APIs, authz, UI, and recorded tests. No thin shell pages. Catalog `CONNECTED` only with evidence (`platform-control-centre.ts`). Owner 2026-12-03. |
| BVN (OD-29) | Collection stays **off**. Do not relax rules or product gates without a new owner decision. |
| Secrets policy | No production secrets in the repo. Managed store or a root-owned file outside the repo (OD-42, ADR-016). The product that will hold production secrets is still **open**. |
| Reference screenshots | Disposition recorded (OD-39). A sanitisation scan is still required before unsanitised images are shared or used as fixtures. |
| Data target | **(Launch policy: PRODUCT-SPEC 2026-12-16 — no formal Target B gate.)** Historical: synthetic (Target A) until Target B go (OD-43). |
| Local completion | Real APIs, real databases, real authorisation. No runtime stubs that pretend success (owner 2026-11-06). |
| Fee segregation | **(Superseded by PRODUCT-SPEC 2026-12-16 — bursar creates; role matrix for payments; admin delete allowed.)** Historical OD-40 Option A: `school_admin` fee breadth. |
| UK hosting | 2026-11-09 the owner accepts UK hosting of Nigerian school data as a planning direction. There is **no** counsel opinion in the repository. Do not claim NDPA compliance. |
| Payroll payout | Offline approve, then bank-export or a manual transfer mark, is in scope. A live Paystack payout stays fail-closed without a secret reference. |

**Still open (do not turn these into implemented facts):** exact Contabo storage SKU and purchased host sizes (WP-19F fixes planning direction and minimum three-host shape; quote at purchase), first-host OS distribution/version in runbook, DNS/TLS issuance, live email/SMS/WhatsApp/Paystack, statutory payroll formulas, public data-processing agreement. WP-19C dependency deferrals are **DONE-VERIFIED** (2026-12-13). WP-19F production **planning** decisions are **DONE-VERIFIED** (2026-12-13); no server purchased.

### Platform Control Centre (2026-12-03)

Full vertical slices only (control-plane DB/API/authz/UI/tests); OD-13 **B4 aggregates only** (ADR-017); OD-29 BVN stays off. Launch bar and operator rules: **`PRODUCT-SPEC.md`**. Evidence: `docs/evidence/platform-cc/`; catalog honesty in `apps/web/src/lib/platform-control-centre.ts`.

### Step 19 — WP-19F/G/H (2026-12-13, historical classification)

Statutory packages **F/G/H** do not block Step 19 exit (§K7). Owner 2026-12-16 demo path may **skip Linux rehearsal** per **`PRODUCT-SPEC.md`** while this handbook retains WP-19G/H checklists as reference.

### Branding and frontend requirements

- Original, uncommon, modern interface. Starter-template layouts are not acceptable.
- Marketing site: editorial layout, original graphics, truthful copy, no fabricated customers, no claim of ministry or exam-board approval.
- Signed-in app: task speed, legibility and low-bandwidth behaviour matter more than decoration.
- Colour must not be the only way a status is shown.
- Motion must respect reduced-motion preferences.
- Interim mark: navy rounded square with a pathway-node motif (`apps/web/public/pwa/mark.svg`). It is not the final legal wordmark (OD-20 logo artwork remains open).
- Public pages should be indexable. Signed-in school pages must not be indexed.
- Accessibility target for critical journeys is WCAG 2.2 AA. An automated scan alone does not meet that target.

---

## B. Technology and architecture

### Stack (versions recorded from this workspace on 2026-11-10)

| Layer | Choice |
|---|---|
| Language | TypeScript 5.9.3 |
| Package manager | pnpm 11.0.9. Workspace file: `pnpm-workspace.yaml`. |
| Node | Engines field `>=20`. The machine used for recent local checks reported Node v24.19.0. That version is **not** automatically the production image. |
| Web | Next.js 15.5.28 (`apps/web`) |
| API | NestJS 11.1.6 (`apps/api`) |
| Worker | Separate Node process (`apps/worker`) |
| Database access | `pg` against PostgreSQL. Not Prisma. |
| Local database | PostgreSQL 17.6 on `127.0.0.1:5432` during 2026-11-10 rehearsals |
| Content for marketing | Payload 3.92.1 is present as a dependency. It is not proof of a live CMS vendor. |
| Spreadsheets | ExcelJS 4.4.0 (MIT) for `.xlsx` import |
| Lint / format | ESLint 10.13.0, Prettier 3.6.2 |

Workspace dependency overrides recorded in `pnpm-workspace.yaml`: `dompurify` 3.4.17, `happy-dom` 21.0.4, `multer` 2.5.0, `postcss` 8.5.23, `sharp` 0.35.5. `.npmrc` sets `strict-peer-dependencies=false` and `auto-install-peers=true`.

**Known peer mismatch, not changed:** Payload 3.92.1 declares a Next.js range that does not include 15.5.28. Next 16 would be a major upgrade. Downgrading Next to 15.4 would be a downgrade. Left as an owner decision (section K).

### Application structure

Modular monolith. One codebase, three processes:

- `apps/web` — browser application and the public site.
- `apps/api` — versioned HTTP API under `/api/v1`.
- `apps/worker` — background jobs.
- `packages/db` — migrations, SQL, tenant routing helpers.
- `packages/contracts` — shared API types.
- `infra/` — local and production **templates**. Templates are not a running production system.
- `scripts/` — local setup, end-to-end harnesses, backup helpers.

Do not split this into microservices without a measured need.

### API architecture

- JSON API, prefix `/api/v1`.
- The browser calls that prefix through `apps/web/src/lib/browser-api.ts`. A page path such as `/platform/integrations` is not the API path. The list call is `GET /api/v1/platform/integrations?kind=…`.
- Request bodies are allow-listed. SQL is parameterised.
- Authorisation is enforced in the API services. Hiding a button is not authorisation.
- OpenAPI is generated (`pnpm openapi:generate`) and checked (`pnpm openapi:check`). Generated output is not a substitute for the Nest handlers.

### Background processing

The worker uses an in-process job queue. Redis and BullMQ are **not** the implemented queue (section G and WP-19E). Jobs must carry a trusted tenant context. Replaying a job must not post a second financial document.

### Configuration

- Local secrets live in `.env` at the repository root. That file exists on this machine. **Do not commit it. Do not print it.**
- `.env.example` is the safe template: names and placeholders only.
- `CONTROL_DATABASE_URL` points at the control-plane database. The local control database name used in rehearsals is `school_control`.
- `LOCAL_PG_ADMIN_URL` may be used for migration administration. Host must be loopback for scratch tools.
- `APP_ENCRYPTION_KEY` encrypts local backup envelopes. It is a secret. A key that exists only on the future production host cannot decrypt backups after that host is lost.
- `REDIS_URL` is optional. When it is unset, readiness reports Redis as disabled and **not required**.

### Deployment shape (planned, not running)

Production planning uses container images defined in `infra/deploy/production.compose.yml`: a reverse proxy, web, API, worker, and PostgreSQL. Public ports on that template are 80 and 443. **Redis was removed from the production template** (WP-19F, 2026-12-13); the application queue does not use Redis.

That file is a **single-host template**. The **2026-12-13** WP-19F register still records three failure domains for **scale-out production** (section H). For **phase-1 public demo**, the owner records a **single-VPS exception** in **`PRODUCT-SPEC.md` (2026-12-16)** with a dedicated backup VPS before real school data. The compose template does not implement three domains by itself.

### External providers

Internal workflows and fail-closed adapters may exist. A configuration screen, a sample provider row, or an outbox table does **not** mean the vendor is connected. Live keys stay out of the repo. Unknown tenant, unknown secret, or failed verification must deny the action (fail closed).

---

### Public marketing surface

Owner decision 2026-11-10: the only public marketing home that ships is the one served by `apps/web` at `/`.

`pnpm dev:web` listens on port **3000**. Production compose builds this image and Caddy publishes ports 80 and 443 to it. There is no `src/app/page.tsx`. `/` is `src/app/(cms)/page.tsx`: a published Payload page whose slug is `home`. Other public pages live under `src/app/(marketing)/` (`/about`, `/contact`, `/pricing`, `/privacy`, `/terms`, `/security`, `/resources`, `/modules`, `/data-processing`). Contact posts to `/api/marketing/contact`. The marketing code lives in `apps/web/src/marketing-cms/`.

School and platform routes stay in the same app: `/welcome`, `/engine/welcome`, `/onboarding`, and `/app` (legacy `/login`, `/sign-in`, and `/platform/sign-in` show a branded 404 with Return Home; credential APIs use `POST /api/v1/auth/session` and `POST /api/v1/platform/auth/session`). Middleware only redirects `/app/*` when the school session cookie is missing. School hosts such as `school-a.test.localhost` are allowed dev origins on this app. Per-school public pages are `/site`, which is WEB-01, not the platform marketing site.

The static folder `myskolos-landing/` and the second app `apps/marketing` (`@myskolos/marketing`, port 3010) were removed on 2026-11-10 so they would not be committed beside this home. Do not add either back.

## C. Multi-tenant database architecture

### Database per school

One school is one PostgreSQL database. There is no shared table of pupil or fee rows across schools, and no foreign key from one school database to another.

A separate **control-plane** database holds tenant lifecycle and platform metadata only: which school exists, how its host maps to a database, subscription state, and platform operator accounts. It does not hold the school’s pupils.

The same email address may exist as unrelated accounts in two school databases. Uniqueness is per database.

### Tenant resolution

1. Resolve the school from the verified host-to-tenant registry.
2. Then authenticate against that school’s own account table.
3. Never trust the Host header, a path, a query string, or a token **alone**.
4. Never accept a database name, URL, or password from the browser or from a queue payload.
5. If the mapping, membership, credential, permission, or record scope is unknown, deny the request. Do not fall back to a default school.

School session cookies are host-only. A session opened on one school host must fail on another school host. Platform operators use a separate control-plane login realm.

### Provisioning

Creating a school is a state machine: create the database and role, run school migrations, seed required reference data, verify the host, and only then mark the school usable. The client does not supply the database name. The operation must be safe to retry.

### Migrations

- School migrations: `packages/db/src/migrations/school/`. As of 2026-11-10 there are **92** files, `001` through `092`, applied in filename order. No numeric gap in that range.
- Control-plane migrations: **23** files under the control migration directory.
- History table `schema_migrations` stores `id`, `checksum`, and `applied_at`.
- A checksum mismatch throws **before** that migration runs. Applied files are not edited in place. A correction is a new migration.
- Each file runs in a transaction: begin, SQL, insert history, commit. On error the transaction rolls back.
- `packages/db/src/migrate.ts` pins the whole apply to **one** pooled connection. A pool otherwise checks out a different connection per query, so `BEGIN` and the following SQL would not be the same transaction (defect found and corrected in WP-19D, 2026-11-10). Do not revert that pin.
- School migration `001` creates `school_accounts` and the original roles. Later migrations add columns and further roles (including accounts, bursar, bus coordinator, driver, health officer, house master, librarian, storekeeper). Do not assume only the four original role names exist.
- `whatsapp_school_enabled` is added only by `092_channel_availability.sql`.

Commands (from the repository root, with local environment already configured):

- `pnpm db:setup`
- `pnpm migrate:schools` — applies school migrations to existing school databases. This is not a scratch-lab command. Do not point it at a database you cannot afford to change.
- `pnpm test:migrations`

### Runtime permissions

The application’s runtime database role may read and write data. It must not create databases, roles, or extensions. Migrations use a separate administrative credential and a controlled runner.

Connection pools are bounded per tenant. Do not open an unlimited pool per school.

### Isolation rules

Every route, job, cache key, file, export, notification and webhook includes the trusted tenant and checks it again. Collection queries filter by that tenant’s database, not by a client-supplied school id inside a shared table.

Platform staff do not automatically see school rows. They need an explicit, time-limited support grant, except a rare break-glass path that is logged and reviewed afterwards.

### Backup and restore (architecture only)

Design target: encrypted full backups plus continuous write-ahead log (WAL) archiving so the internal recovery-point objective can be met once off-host storage exists. See section I. Local scratch rehearsals are not that design.

---

## D. Complete module register

Status vocabulary:

- **Local** means the API, database and authorisation exist on synthetic data.
- **DONE-VERIFIED** for roadmap steps 1–18 means the step’s own recorded tests passed. It does not mean production.
- Limitations are remaining product boundaries, not permission to stub the module.

Frontend routes below are the signed-in app unless noted. APIs are under `/api/v1`.

| ID | Purpose | Surfaces and data | Status and limits |
|---|---|---|---|
| PLAT-01 | Platform operator console: schools, plans, support, health | Platform host, control-plane tables | Local. MFA required for privileged operators. |
| PLAT-02 | Create, suspend, reactivate and offboard a school database | Control-plane tenant row plus a new PostgreSQL database | Local provisioning. No arbitrary SQL from the client. Export/offboard of a live school is not a completed production run. |
| PLAT-03 | Platform’s own subscription plans, distinct from a school’s fee ledger | Control plane | Catalogue module. Not a live billing provider. |
| PLAT-04 | School name, contacts, year, term, currency, branding | School settings | Local. Custom domain automation is not done. |
| IAM-01 | Login, logout, password reset, sessions, MFA | `school_accounts` in the school database; separate platform identities | Argon2id passwords. Reset responses stay generic. Reset tokens are not logged. |
| IAM-02 | Roles and invites inside one school | Role tables and assignments in that school database | Deny by default. No global identity. |
| IAM-03 | Audit search and privacy requests | Append-only audit | Audit rows are not silently deleted. |
| SCH-01 | Campuses, stages, classes, arms, years, terms, subjects | School structure tables | Local. Referenced rows are retired, not silently deleted. |
| ADM-01 | Enquiries and applications | Application documents stored as documents with `owner_type=application` | Local. No public guardian submission. |
| STD-01 | Pupil profile, enrolment, class, withdrawal, promotion, transfer | Student tables and history | Local, including same-year class transfer and an outgoing transfer status. Not a live send to another school’s database. |
| STD-02 | Admission numbers and pupil ID cards | Issuance ledger, `/app/pupils-id` | Local browser print. Not a government ID and not a print shop. |
| GUA-01 | Guardians, relationships, who may collect a child | Guardian link tables | Access comes from the link, not from a shared surname or email. |
| ACA-01 | Subjects, class assignments, teacher assignments | Academic tables | Local. Curriculum is not hard-coded to one national scheme. |
| ACA-02 | Scheme of work and teaching guide | `/app/teaching-scheme`, `/app/trainers-guide` | Local drafts. Not AI planning and not an official curriculum claim. |
| TIM-01 | Timetable, rooms, publish, dated cover teacher | Slot tables; `POST/GET` substitutions | Local. Cover may mark the matching subject-period register that day. Weekly grid is unchanged when a cover is added. |
| ATT-01 | Daily and subject-period attendance | Register tables | A teacher needs a teaching assignment **or** an active cover for that offering and date. Corrections are audited. |
| ASM-01 | Assessments, marks, moderation, release | Score tables | Released results are not silently edited. |
| ASM-02 | Question bank and paper shells | `/app/questions-archive`, `/app/exam-page` | Local MCQ drafts and papers. Not AI, not a PDF export product. |
| CBT-01 | Local computer-based test on a finalised paper | `/app/cbt`, `/api/v1/cbt/*`, migration `084` | One attempt, server clock, MCQ auto-score, resume. Not an exam board, not AI, not a write-back into the gradebook, not randomised questions. |
| REP-01 | Report cards and transcripts | Issued document versions | Issued records are versioned, not overwritten. |
| REP-02 | School-issued result PINs and checker | PIN tables; parent Paystack checkout is authenticated | Not a public catalogue. `GET /result-pins` as a public checker route stays 404. |
| HW-01 | Homework publish and family view | `/app/homework`, `/api/v1/homework` | Local. Not a file learning system, not AI, not CBT. |
| FEE-01 | Fee catalogue, invoices, waivers, receipts | Fee and invoice tables | Posted money rows are reversed, not deleted. Exact money arithmetic. |
| PAY-01 | Record cash, bank and (later) gateway payments | Payment and allocation tables | Manual recording is local. Card numbers are never stored. Live gateway is not connected. |
| PAY-02 / PAY-03 | Provider setup and Paystack merchant records | Secret **references**, not raw secrets in rows | Fail closed without a secret reference. A setup row is not a live charge. |
| ACC-01 | Chart of accounts, journals, periods, trial balance, cashbook | `chart_of_accounts` (`083`); `accounting_periods` (`090`) | Local. Not IFRS. Not a bank feed. Locking a period refuses new journals. Cashbook reviewer is not the preparer. Reversals are new journals. |
| HR-01 | Staff directory | Staff tables | Local. |
| HR-02 | Leave requests and yearly allowances | `/app/hr-leave`, migration `085` | Local approve/reject. `GET /hr/admin` is intentionally 404. Not statutory leave law and not payroll. |
| PAYR-01 | Basic payroll run, review, approval, payslips | Payroll tables | Maker/checker. Statutory formulas are **not** approved. |
| PAYR-02 | Statutory payroll | — | Not implemented as legal tax or pension. Needs a qualified local review before any formula is encoded. |
| COM-01 / COM-02 | Announcements and outbound adapters | Templates, delivery rows, quiet hours | In-app announcements are local. Quiet hours can defer in-app, push and family email. Named email, SMS and WhatsApp vendors are not live. |
| POR-01 | Parent, student and staff portals | Portal routes reading the same school database | Every child link is checked on the server. |
| LIB-01 / LIB-02 | Catalogue, loans, holds, fines | Library tables (`078`, `091`) | Local. A fine can post one pending student charge. Invoiced rows are not rewritten. |
| INV-01 / STO-01 | Stock, requisitions, stocktake | Store movement tables | Local. Requester is not the approver. Write-off stays with `school_admin`. |
| AST-01 | Fixed assets on the existing store asset register | `store_assets` events (`086`), `/app` asset flows | Dispose is not delete. No depreciation and no second register. |
| TRN-01 / TRN-02 | Routes, vehicles, riders, bus attendance | Transport tables | Local. Seat assignment fails closed when the vehicle is full. **No live GPS.** |
| HOS-01 / HOS-02 | Houses, rooms, beds, exeats | Hostel tables | Local. Assignment fails closed when the room is full. |
| HLTH-01 / HLTH-02 | Sickbay, limited health file, allergies, vaccinations | Health tables (`075`) | Need-to-know. Teachers see an emergency card, not the full file. Not a hospital record and not AI diagnosis. |
| DSC-01 / WEL-02 | Behaviour incidents, one decision, follow-ups | `/app/behaviour`, migration `087` | Parent and student APIs do not return incident detail. No automatic sanctions. |
| EVT-01 / EVT-02 | Calendar and events | Event tables | Audience controls are required. |
| DOC-01 | Uploads, certificates, private files | Private file store, malware scan | Scan failure denies the file (fail closed). Signed URLs expire. |
| RPT-01 / RPT-02 | Operational reports and recording completeness | `/app/reports`, `GET /api/v1/performance/recording` | Completeness reads live attendance, scores and report cards. Policy id `myskolos.recording-completeness.v1` is a local default, not a statute. Academic averages use issued results only. |
| IMP-01 / IMP-02 | CSV and XLSX import of students, guardians, teachers | Import jobs | `.xlsx` via ExcelJS. `.xls`, `.xlsm` and `.ods` return `IMPORT_XLSX_DEFERRED`. Preview before commit. No automatic portal linking. |
| INT-01 | Provider registry and webhooks | Platform integrations API | Sample and simulated adapters only where tests say so. Not live vendors. |
| SUP-01 | Support tickets and grants | Grant tables | No unrestricted impersonation. |
| SEC-01 | Sessions, MFA, break-glass | Security settings | Break-glass is rare, logged, and reviewed. |
| MKT-01 | Public marketing site | `apps/web` `/` and the public pages under `(marketing)`. Contact inbox is `/api/marketing/contact`. | This is the only marketing home that ships. Contact storage is not a live mailbox vendor. |
| WEB-01 | Per-school pages: home, about, leadership, admissions | Control Centre editor, public `/site` on the school host, migration `088` | Local. Cover images are JPEG/PNG through document storage. No pupil photos. No custom-domain automation. This is not the platform marketing site. |
| CFG-01 / CFG-02 | Feature flags and academic setup | Server-side entitlements | The browser must not be the only gate. |
| AI-01 / AI-02 | Insights, lesson drafting, marking | — | **Disabled.** Do not enable on pupil data. |
| PRIV-03 | Deletion requests | `account_deletion_requests` (`090`) | Request and review exist. **No automatic purge.** |
| UIA-01 | App shell navigation | School operations and finance in one shell | Labels are original. A visible menu is not a permission. |

Migrations cited above are school migrations. Table names in the “data” column are the ones the migrations and modules actually introduced. A full scratch database on 2026-11-10 had 213 public tables, 549 indexes and 544 foreign keys, including `schema_migrations`. Do not invent tables that are not created by those SQL files.

---

## E. Module-to-module relationships

The **school database** owns operational records. The **control database** owns the tenant registry and platform operators. Modules do not copy a pupil into the control database to make a query easier.

| Flow | Owner of the record | How others use it |
|---|---|---|
| Admissions to students | Application, then student row on acceptance | Enrolment creates the pupil. Documents stay in DOC-01 with the application as owner until acceptance. No public form creates a child account. |
| Student, guardian, staff | Student, guardian-link, and staff rows | Portals resolve the signed-in account to those links. Finance charges a student. Attendance and results use the enrolment, not a free-text name. |
| Academics | Class, subject, teaching assignment, timetable slot | Attendance and homework check the assignment. A dated substitution can authorise one subject-period register for that date only. Assessments stay on the assignment. |
| Results | Score, then an issued report card | The family portal shows released results. Result PINs bind to published results. CBT does not write the gradebook. |
| Fees | Fee catalogue, invoice, charge, receipt | Library fines may add one pending student charge. An invoiced charge is not rewritten. Accounting reads posted money; it does not silently edit it. |
| Payments and refunds | Payment and allocation rows | Manual methods record against an invoice. Gateway webhooks, when a provider is later approved, must be idempotent. Refunds are new rows. |
| Accounting | Journal lines and periods | Period lock blocks new journals. Cashbook review is a second person. Reversal is a new journal. |
| Payroll | Pay run and payslip | Uses the staff record. Does not invent statutory deductions. Offline bank export is not a live payout. |
| Communications | Announcement and delivery attempt | Recipients come from guardian and staff links. Quiet hours can defer delivery. Providers are adapters. |
| Portals | No private pupil table of their own | They read the school modules the account is allowed to see. |
| Per-school website | CMS page rows on the school host | Public `/site` only. It does not expose portal data. |
| Platform admin | Control-plane tenant and grant | Grant expiry or revocation removes school access. Platform login is not a school login. |

---

## F. Security and access control

### Authentication

- School users and platform operators are different realms.
- Passwords are hashed with Argon2id.
- Privileged users require MFA (time-based one-time passwords). **Launch policy (PRODUCT-SPEC 2026-12-16):** MFA for platform operator, admin, staff, and parents; **relaxed for pupils.** Local seed helpers: `pnpm totp:platform` and `pnpm totp:school-a`. Lab only, not production enrolment.
- Password reset responses do not reveal whether the email exists. Reset tokens are not written to logs.
- Sessions are server-side and bound to one tenant and one local account. They are stored in PostgreSQL, not in Redis.

### Roles

Permissions are checked on the server for the specific record. The historical matrix lived in `docs/18-role-permission-matrix.md` and is now this rule: deny by default; scope to the signed-in person’s classes, children, or duties. **Launch policy (PRODUCT-SPEC 2026-12-16):** fee **invoice create** is bursar/finance; **payment recording** follows the school settings role matrix; `school_admin` remains powerful outside those finance gates. Historical OD-40 Option A fee breadth is superseded for launch (supersession register).

Known role names created by migrations include `school_admin`, `teacher`, `parent`, `student`, `accounts`, `bursar`, `bus_coordinator`, `driver`, `health_officer`, `house_master`, `librarian`, and `storekeeper`. A role name in the database is not by itself a new product surface. `GET /hr/admin` stays 404.

### Tenant isolation

See section C. Negative tests must try a foreign host, a forged tenant id, and a session from school A presented to school B. A failure of those tests is a release blocker.

### Audit

Security-sensitive reads and writes append an audit event. Audit events are not silently deleted. **Launch policy (PRODUCT-SPEC 2026-12-16):** more **flexible released-result edits** and **admin fee deletes** when permitted, with permissions and audit — not silent tampering. Historical reversal-only wording in this handbook is superseded for launch policy; tenant isolation and fail-closed remain mandatory.

### Platform administrators and support

Platform staff need a grant: who, which school, which scope, why, who approved, when it expires, and how it is revoked. Break-glass is an emergency override. It must be rare, logged, and reviewed. Body-field self-approval is not dual control.

### Financial duties

- Fee payments: **PRODUCT-SPEC 2026-12-16** (bursar creates invoices; accounts records via matrix; admin void) supersedes historical Option A (`school_admin` breadth) in this section.
- Cashbook: the reviewer is not the preparer.
- Payroll: maker/checker before a bank export or a manual “transfer marked” step.
- Store write-off and asset disposal: `school_admin`.
- Journals in a locked period: refused.

### Secrets

- No production passwords, API keys, session tokens, or backup keys in source, fixtures, logs, or this handbook.
- `.env` is local and must stay untracked.
- Provider secrets are references resolved on the server. If the reference is missing, the call fails closed.
- The production secret store product is **not chosen**.

### API security

- Rate limiting on authentication and on uploads (in-process map keyed by tenant and account, not Redis).
- Private files are scanned. If the scanner cannot run, the upload is denied.
- Webhooks must verify signatures and ignore duplicates.
- Do not log raw sessions, reset tokens, signed URLs, or child financial detail.

### Data protection

- Target A (synthetic) remains the demo default; PRODUCT-SPEC 2026-12-16 removes a formal Target B paperwork gate for real data timing.
- Child data is minimised. Behaviour detail is not returned to parent or student APIs.
- Health data is need-to-know.
- Account deletion can be requested and reviewed. Nothing is automatically purged.
- Do not claim NDPA, PCI, or SOC compliance from this repository.
- Reference screenshots that contain contact details or identifiable pupils are not fixtures. Screenshot 82’s contact details must not be reproduced.

---

## G. Integrations

| Channel | What exists locally | What is not true |
|---|---|---|
| Email | School and platform configuration, templates, outbox or fail-closed adapter, quiet hours | No live email vendor is connected. Reset mail for production is not switched on. |
| SMS | Configuration and sample rows; tests can open the SMS sample | No live SMS aggregator. |
| WhatsApp | Simulated adapter covered by a browser test; column `whatsapp_school_enabled` from migration 092 | No live WhatsApp Business account. |
| Web Push | Configuration surface and sample | No production push credentials. |
| School fees via a gateway | Manual payment recording; authenticated result-PIN checkout path prepared for Paystack | Live Paystack charges and payouts stay fail-closed without `secret_ref`. |
| Payroll payout | Approve, then export or mark a transfer | No live bank or Paystack payout. |
| Ministry / exam board | None approved | Do not invent an integration. |
| AI providers | Disabled | OD-28. |
| Malware scan | Local scanner contract; fail closed | A missing scanner is a denial, not a pass. |
| Redis | Optional TCP probe in readiness; unused by the queue | See WP-19E. Not a live workload. |

Platform provider credentials entered in the control centre are stored with authenticated encryption (AES-256-GCM). The stored text starts with `v1$` and is produced by `sealSecret` in `packages/db/src/crypto-secret.ts`. The key is the environment variable `APP_ENCRYPTION_KEY`. It is not written into the database, the handbook, source code, or API responses. A missing or too-short key fails closed and does not save a plaintext credential.

Covered stores are platform email (`smtp_password_secret_ref`), Paystack (`secret_ref`, `webhook_secret_ref`, `public_key_ref`), SMS, WhatsApp and Web Push private references on `platform_messaging_settings`, and provider-centre `secret_ref_sealed` / `webhook_secret_ref_sealed`. Education registrations have no provider credential. Live Web Push delivery is not implemented, so the private key is sealed at rest and is not decrypted for a device send. Infrastructure settings use the same cipher for their own secrets; they are not provider credentials.

Settings-page reads return a configured yes/no flag and do not decrypt. Email delivery, Paystack checkout, SMS, WhatsApp, and the provider test action open the stored value immediately before use. The opened value is an `env:` or `file:` reference. The runtime then resolves that reference. Ciphertext is not sent to a provider. A missing environment variable or file fails closed with a message that does not include the reference or the secret.

An older email or Paystack value that is still exactly `env:` or `file:` text is rewritten to `v1$` when that delivery or payment path opens it. The update matches the old text, so a newer value is not overwritten. Two overlapping rewrites of the same old text leave one `v1$` value. A failed rewrite leaves the old text in place and does not report success. Any other plaintext is rejected. Messaging and provider-centre rows were already sealed on save, so they do not keep a plaintext `env:` path. No bulk rewrite and no schema change were added.

An omitted Paystack secret field leaves the stored value in place. An explicit null clears that Paystack field. A blank email password does not clear the stored password reference.

Credential creates, replacements, clears, tests, enable or disable changes, failed saves, and denied access attempts write an `audit_events` row, except provider-centre success events, which stay in `platform_provider_events` (`provider.created`, `provider.updated`, `provider.test`, `provider.suspended`, `provider.reactivated`). The row stores the platform actor id when one is known, the action, the target, the outcome, and the database timestamp. `actor_type` is `platform_account`. Platform accounts do not have a separate credential role. `correlation_id` exists on `audit_events` and is left null because existing audit writers do not receive a request correlation id. The row does not store the credential, the ciphertext, or the encryption key. The credential change and its success audit are committed together. If the audit insert fails, the credential change is rolled back and the caller receives `CREDENTIAL_AUDIT_FAILED`.

`APP_ENCRYPTION_KEY` must be 32 random bytes, base64-encoded, or a longer passphrase that the process derives with scrypt. Generate it on a trusted machine and put it only in the process environment. The local lab keeps it in the uncommitted `.env`. Production must inject it when the process starts, from a holder outside the database and outside the application image. No production secret-store product is selected. The key must be backed up separately from database backups. Losing the key makes stored credentials unreadable; the application cannot recover them. Rotation is a controlled read-with-the-old-key and write-with-the-new-key of each sealed value, then retirement of the old key. That rotation has not been run, and key recovery has not been verified on a production host. A missing key on that host must stop credential saves rather than store plaintext.

Local evidence on 2026-11-11. Secret values were not printed. The lab control database had no plaintext provider credential. A disposable control database proved ciphertext at rest, runtime resolution, legacy rewrite, a failed rewrite, overlapping rewrite, audit rows without secrets, audit-failure rollback, Paystack clear and omit, and a simulated provider test. Commands that passed: credential unit plus disposable-database test, 17 passed and 0 failed, exit 0; database `tsc --noEmit`, exit 0; Wave 9 Paystack API test, 1 passed and 0 failed, exit 0. Wave 9 still prints the existing node-pg deprecation warning. This is not a production deployment.

Sample provider names in tests are fixtures. They are not commercial contracts.

---

## H. Infrastructure and deployment

**Planning provider:** Contabo.  
**Planning region:** United Kingdom. Contabo’s own pages, read 2026-11-10, say UK and Ireland are served from Portsmouth, England. Marketing claims on those pages (including PCI or SOC) are the vendor’s statements. They were not independently verified. A help-article URL checked the same day returned 404. Euro prices on the vendor page are **not** a quote and **not** a selected plan.

**Three failure domains (2026-12-13 WP-19F planning record — superseded for launch by PRODUCT-SPEC 2026-12-16 single-VPS demo exception):**

1. Edge and application.
2. Database server.
3. Off-host backups.

Owner **2026-12-16** records a **written single-VPS phase-1 demo** in **`PRODUCT-SPEC.md`** (backup VPS before real school data). The compose file remains a single-host template. Do not describe one VPS as the retired three-domain **planning** design without citing both dates.

**Network:** public 80 and 443 only, plus a narrow administrative path. SSH keys, not password login, not root SSH. School databases are not reachable from the public internet.

**DNS and TLS:** Option A host pattern is decided. Names and certificates are **not** issued.

**Secrets:** injected at deploy time from outside the image. Nothing secret is baked into the repository.

**Database placement:** PostgreSQL on the database domain, one database per school, runtime role limited to data changes.

**Redis:** **OWNER DECISION 2026-12-13 (WP-19F):** remove the unused Redis service from the production compose template. The worker uses an in-process queue, not Redis. The local development compose file may still publish Redis on `127.0.0.1:6379` with the placeholder password `local_redis_only_change_me` for optional local experiments; that placeholder is not a production secret. Reintroducing Redis in production would require a new owner decision and would reopen WP-19E-style runtime evidence.

**Logging and monitoring:** logs must omit secrets and child data. Health checks exist. A monitoring checklist is not evidence that alerts are running.

**Deploy and rollback:** images must be built from a known revision, migrations run before traffic, and a rollback must be possible without deleting school databases. None of that has been executed on a production host.

**WP-19F owner decisions (2026-12-13) — planning only, no purchase:**

| # | Topic | Decision |
|---|---|---|
| 1 | Off-host storage | Contabo, **UK planning region (Portsmouth)**. Product/tier at **purchase**; no SKU in repo. |
| 2 | Backup-key holder | **Platform operator (product owner)**; offline custody **not** only on production hosts. |
| 3 | Failure domains | **Three domains**; **no** single-server exception. *(Launch: PRODUCT-SPEC 2026-12-16 single-VPS demo exception.)* |
| 4 | Hosts and sizing | **Minimum three** Linux servers (role-aligned); CPU/RAM/disk from **quote at purchase**. |
| 5 | OS image | **Linux amd64**, Docker-capable; exact distro/version at **first host build** → runbook. |
| 6 | Redis | **Removed** from production template (see above). |
| 7 | Key rotation | Annual January review; **7 days** after suspected exposure; **30 days** after privileged access ends. |

Evidence: `docs/evidence/wp-19f-production-planning-2026-12-13.md`. Compose validator and Redis template tests after removal.

---

## I. Backup and disaster recovery

| Item | Recorded target | Evidence |
|---|---|---|
| Retention | 30 days | Design requirement. Local backup script enforces it by deleting older successful local sets. |
| RPO | No more than 1 hour of data loss | Internal engineering target, not a contractual service level. **Not measured.** |
| RTO | No more than 4 hours to restore service | Internal engineering target. **Not measured.** |
| Method | Encrypted full backup plus continuous WAL archiving | Design. WAL shipping off-host is **not** running. |
| Encryption | AES-256-GCM envelope (`scripts/backup-envelope.mjs`, header `MSBK`) | Used for local files. |
| Key custody | Key stored apart from database passwords and apart from the backup files | **WP-19F (2026-12-13):** platform operator offline holder, not only on production hosts. Rotation calendar recorded in section H. **Not verified** on a production host. |
| Off-host copy | Required for platform recovery | **Not built** — WP-19H **statutory NOT RUN** (not a Step 19 stopper; owner 2026-12-13). A copy on a school PC does not meet the target. |
| Restore test | Required on a disposable database before any production claim | See WP-19D below. |

**WP-19D is accepted only as a local scratch rehearsal (2026-11-10):**

- Disposable databases named `wp19d_scratch_*` and one restore target `myskolos_restore_test_wp19d_*`.
- Fresh apply of 92 school migrations, then a second run that applied 0.
- An existing database migrated the remaining files without losing a planted account.
- A forced failure on migration 092 left `whatsapp_school_enabled` absent and history at 91; after the block was removed, only 092 applied. A tampered checksum was rejected; restoring the real checksum applied 0 further files.
- Control-plane scratch received 23 migrations. The real `school_control` database was not a target.
- A plain `pg_dump` was encrypted, decrypted, and restored with `scripts/local-pg-restore-isolated.mjs` into an isolated database. Schema fingerprint matched. A change on the restored copy did not change the source.
- Scratch databases were dropped afterwards. Ordinary tenant counts stayed 2 control rows and 0 test-school rows.

**Not claimed:** production recovery, RPO, RTO, or off-host restore.

`scripts/local-pg-backup.mjs` writes encrypted `.msbk` sets under `.data/local-backups` and **deletes successful sets older than 30 days**. Do not run it as a casual check. Existing local sets (including dates in October and November 2026) must be left alone. The restore helper refuses targets that do not start with `myskolos_restore_test_`, and it refuses `postgres`, `template0`, `template1`, and `school_control`.

---

## J. Roadmap and current project status

**Daily prioritisation:** **`PRODUCT-SPEC.md`** launch phases (owner 2026-12-16). **This section is historical engineering evidence** from the 21-step register — retain for test status; do not treat it as the only open-work list.

The sequence is locked as a historical record. Do not add, remove, or reorder steps in this table without owner approval.

**Phase 1 — local modules**

| Step | Scope | Status |
|---|---|---|
| 1 | L0 Playwright locator repair | DONE-VERIFIED |
| 2 | L1 Timetable substitutions | DONE-VERIFIED |
| 3 | L2 Chart of accounts | DONE-VERIFIED |
| 4 | L3 Staff homework authoring | DONE-VERIFIED |
| 5 | L4 Local CBT runtime | DONE-VERIFIED |
| 6 | L5 HR leave | DONE-VERIFIED |
| 7 | L6 Fixed assets | DONE-VERIFIED |
| 8 | L7 Behaviour | DONE-VERIFIED |
| 9 | L8 Per-school CMS | DONE-VERIFIED |
| 10 | L9 Completeness reports | DONE-VERIFIED |
| 11 | L10 Configurable quiet hours | DONE-VERIFIED |
| 12 | L11 XLSX imports | DONE-VERIFIED |

**Phase 2 — local application**

| Step | Scope | Status |
|---|---|---|
| 13 | Remaining approved functionality, including Platform Control Centre | DONE-VERIFIED (local) |
| 14 | Cross-module integration | DONE-VERIFIED (local) |
| 15 | Local acceptance: security, browser, API, database, tenant isolation, recovery | DONE-VERIFIED (local) |

**Phase 3 — live integrations and production preparation**

| Step | Scope | Status |
|---|---|---|
| 16 | Approved live-provider **internal** workflows and fail-closed adapters | DONE-VERIFIED as local engineering. Vendors are not live. |
| 17 | Production business, legal, privacy and residency decisions | DONE-VERIFIED as the recorded decision set. Counsel opinion and several production choices remain open (section F and H). |
| 18 | Production infrastructure **design**: DNS, TLS, secrets, monitoring | DONE-VERIFIED as engineering design. DNS, TLS, hosts and monitors are not in service. |

**Phase 4 — verification and deployment**

| Step | Scope | Status |
|---|---|---|
| 19 | Rehearsal, migration, backup, restore, rollback | **DONE-VERIFIED** (local Target A, 2026-12-13 §K7). Statutory F/G/H not run on production infra. Not a production launch. |
| 20 | Controlled production pilot | **NOT STARTED** |
| 21 | Full production deploy and handover | **NOT STARTED** |

Waves 1–9 are accepted complete. Do not rebuild them without a demonstrated defect.

### Step 19 packages (2026-11-10)

| Package | Status | Meaning |
|---|---|---|
| WP-19A | **PASS — ACCEPTED** | API end-to-end: 73 passed, 73 run. |
| WP-19B | **DONE-VERIFIED** | Browser end-to-end. **2026-12-13:** `pnpm test:e2e:browser:phased` — **105 passed** (phases 39+20+8+6+8+24), 0 failed, 0 skipped, 0 not run, harness exit **0**, ~26 minutes, ports 3000/4000, `PLAYWRIGHT_BROWSERS_PATH=.cache/ms-playwright`. API/web trees terminated; `browser-e2e cleanup complete`; no `HARNESS CLEANUP FAILED`. Synthetic tenants only; no live providers. Prior full run same date failed 31/3/71 not run (a11y, announcements, assessments). |
| WP-19C | **DONE-VERIFIED** | **2026-12-13:** Owner **defers all five** handbook items (keep current pins; no lockfile change). `pnpm audit --prod`: **13** findings (1 critical, 5 high, 7 moderate). `pnpm audit` (full tree): **15** (1 critical, 5 high, 9 moderate). `pnpm install --frozen-lockfile --offline --ignore-scripts`: exit **0**, already up to date. WP-19C closes the five recorded decisions only — not a claim of zero advisories or prod security sign-off. |
| WP-19D | **PASS — ACCEPTED** | Local scratch migration, controlled failure, and isolated restore only. Not production recovery. |
| WP-19E | **DONE-N/A** | **2026-12-13:** Owner removed unused Redis from production template (WP-19F). No production Redis runtime proof required unless Redis is reintroduced. |
| WP-19F | **STATUTORY — DONE** | **2026-12-13:** Seven planning decisions recorded (§H + K4). **Not a Step 19 stopper.** Informs purchase before Steps 16–21; no host bought. |
| WP-19G | **STATUTORY — NOT RUN** | Deploy-rehearsal checklist when an isolated Linux environment exists. **Not a Step 19 stopper** (owner 2026-12-13). Not run on this PC (2026-11-10 recheck). |
| WP-19H | **STATUTORY — NOT RUN** | Off-host encrypted backup and restore drill when storage exists. **Not a Step 19 stopper** (owner 2026-12-13). Run before production recovery claims (Steps 16–21). |

One green package does not close another. Step 19 exit (§K7): **blocking** packages only; WP-19F, WP-19G, and WP-19H are statutory and do not hold exit open.

### Integrations browser failure (why WP-19B stayed open)

On the full run, test 79 waited 30 seconds for `GET /api/v1/platform/integrations?kind=…`. The trace showed Chromium report `net::ERR_NETWORK_IO_SUSPENDED` on the first list request (about 74 ms, HTTP status -1). The Email tab was already selected, and clicking it does not send a second request. The correction is only in the test helper `openSample`: if the sample option is missing, wait for the real list request, reload when that tab is already selected, require HTTP success, then require the option. Timeouts were not increased. Application code was not changed. The suspension was **not** reproduced on the 3/3 rerun, so the reload branch is not proven. A separate child-portal stall (announcements click, same class of browser error, a later server log of HTTP 200 after about 78 seconds) did not recur on the 102/1/2 run and remains unexplained. Do not hide either stall by raising timeouts.

### Dependency advisories (WP-19C register)

**Audit rerun 2026-12-13:** `pnpm audit --prod` → 13 vulnerabilities (1 critical, 5 high, 7 moderate). `pnpm audit` → 15 (1 critical, 5 high, 9 moderate). `pnpm install --frozen-lockfile --offline --ignore-scripts` → exit 0. No lockfile edit.

**Historical 2026-11-10:** prod critical 0, high 0, moderate 2, low 1; dev added one moderate (four advisory lines in the old register).

**Owner decisions recorded 2026-12-13 (WP-19C DONE-VERIFIED) — defer until upstream pin moves:**

| # | Item | Owner decision | Rationale (unchanged) |
|---|---|---|---|
| 1 | `deepmerge` 4.3.1 | **Defer** | Payload pins 4.3.1 exactly; no patched 4.x on npm. |
| 2 | `esbuild` 0.18.20 (drizzle-kit loader) | **Defer** | Dev-tool path; advisory targets esbuild dev server, not MySkolOS runtime. |
| 3 | `uuid` 8.3.2 via ExcelJS | **Defer** | ExcelJS 4.4.0; fix is major-line only. |
| 4 | `minimatch` 10 (ESLint dev) | **Defer** | Fix requires minimatch 11 outside declared range. |
| 5 | Next.js 15.5.28 vs Payload peer | **Defer** | No separate Next 16 upgrade approved. |

Other 2026-12-13 audit lines (e.g. `cross-spawn` via `cross-env`, `ws` via Payload, DOMPurify, Zip/unzipper paths, additional Next moderates) are **not** retagged as accepted by WP-19C; no upgrade was attempted in this package. Revisit on a future dependency pass or when a compatible in-range fix exists.

`pnpm peers check` still exits non-zero (Next range; ESLint 10 plugin peers). Dev-only peer metadata — not changed.

### Redis (WP-19E)

**2026-12-13:** Closed **DONE-N/A** — production template no longer includes Redis (WP-19F). Historical note (2026-11-10): no disposable Redis runtime was available when Redis was still in the template.

### Deployment rehearsal (WP-19G)

**Statutory, not a stopper (owner 2026-12-13).** Run the §K5 checklist when an isolated Linux environment already exists; do not install Docker/WSL solely to clear a gate.

Rechecked 2026-11-10. No Docker Desktop, no Podman, no VirtualBox, no VMware. Hyper-V listing was denied on this PC. No Linux host, container, rehearsal database, or public address was created. **NOT RUN** — acceptable for Step 19 exit under the owner classification above.

---

## K. Outstanding work register

Do not insert extra roadmap steps. Work in this order.

### K1. WP-19B — full browser suite

- **Objective:** Close the browser gate.
- **Prerequisites:** local PostgreSQL, `.env` for the lab, ports free (the harness has used 3740 and 4740).
- **Work:** `pnpm test:e2e:browser` for the full serial set of 105 tests, or `pnpm test:e2e:browser:phased` for the same coverage in six labeled phases (one provision, one API/web lifecycle, one cleanup — same Playwright config, no relaxed authz or timeouts). The harness preflight: refuses busy web/API ports, installs Chromium to `.cache/ms-playwright` when missing (stable path, not Cursor sandbox temp), retries provision once on PostgreSQL drop, and gives the API child a 4GB heap budget. Fix only a demonstrated product or test defect. Do not raise the 30 second timeout to absorb `ERR_NETWORK_IO_SUSPENDED`.
- **Acceptance:** 105 passed, 0 failed, 0 skipped, 0 not run, exit 0, both server trees stopped, ports released, no `HARNESS CLEANUP FAILED`, ordinary schools preserved, test schools removed, no live providers.
- **Owner decision:** No, unless a product change is architectural.
- **Status:** **DONE-VERIFIED** (2026-12-13 phased run; evidence above).
- **Test evidence:** `pnpm test:e2e:browser:phased` exit 0; phases 1–6 PASS; 105 tests total; cleanup OK.

### K2. WP-19C — dependency decisions

- **Objective:** Record whether each residual advisory stays until the upstream pin moves.
- **Work:** No upgrade unless it is a compatible release that exists and stays inside the declared range. No `--force`, no new dependencies, no major upgrades without approval.
- **Acceptance:** Owner decision recorded for each item below, or a lockfile change plus a targeted install check.
- **Owner decision (recorded 2026-12-13):** **Defer all five** — keep current pins; no lockfile change in WP-19C.
  1. **Defer** `deepmerge` 4.3.1 until Payload publishes a fix or CMS stack changes.
  2. **Defer** esbuild 0.18.20 loader pin; revisit with drizzle-kit / `@esbuild-kit` replacement later.
  3. **Defer** ExcelJS on `uuid` 8.3.2 until an approved ExcelJS upgrade.
  4. **Defer** `minimatch` 10 until ESLint ecosystem depends on 11.
  5. **Defer** Next.js 15.5.28 beside Payload peer; Next 16 needs a separate approved project.
- **Status:** **DONE-VERIFIED** (2026-12-13). Audit + frozen install evidence in §J dependency register. Does not close Step 19 or claim zero advisories.
- **Test evidence:** `pnpm audit --prod`; `pnpm audit`; `pnpm install --frozen-lockfile --offline --ignore-scripts` (exit 0, 2026-12-13).

### K3. WP-19E — Redis runtime

- **Objective:** If Redis remains in the production template, prove a disposable Redis 7 process honours the password, is not published publicly, and is not required for API readiness.
- **Prerequisites:** An existing disposable runtime. Do not install Docker, Podman, WSL distributions, or Redis in order to pass.
- **Work:** Run only against that disposable instance. Do not change the compose password into a real secret. Do not point the lab at production.
- **Acceptance:** Runtime evidence, or a continued BLOCKED record. Static review is not a pass.
- **Owner decision (2026-12-13, WP-19F):** **Remove** unused Redis from the production template. Digest, memory cap, TLS, and command restrictions apply only if Redis is reintroduced.
- **Status:** **DONE-N/A** (2026-12-13). Redis removed from `infra/deploy/production.compose.yml`.

### K4. WP-19F — production planning register (statutory)

- **Classification (owner 2026-12-13):** **Informational / statutory.** Records decisions needed before Contabo purchase (Steps 16–21). **Does not block** local work or Step 19 exit (§K7).
- **Objective:** Turn planning inputs into owner decisions. Do not buy or provision during documentation work.
- **Owner decisions (recorded 2026-12-13):**
  1. **Off-host storage:** Contabo, UK planning region (Portsmouth); product/tier at purchase — no SKU in repo.
  2. **Backup-key holder:** platform operator (product owner); offline custody not only on production hosts.
  3. **Architecture:** three failure domains; no single-server exception. *(Superseded for **phase-1 demo** by PRODUCT-SPEC 2026-12-16 single-VPS exception — retained for scale-out production planning.)*
  4. **Sizing:** minimum three Linux hosts; CPU/RAM/disk from Contabo quote at purchase.
  5. **OS:** Linux amd64, Docker-capable; exact distro/version at first host build → deployment runbook.
  6. **Redis:** remove from production template (implemented).
  7. **Key rotation:** annual January review; within 7 days of suspected exposure; within 30 days after privileged key access ends.
- **Work (2026-12-13):** Handbook §H register; `docs/evidence/wp-19f-production-planning-2026-12-13.md`; production compose Redis removed; `validate-production-compose.mjs` and `redis-startup-args.test.mjs` updated.
- **Acceptance:** All seven decisions recorded; no purchase or provision.
- **Status:** **STATUTORY — DONE** (2026-12-13). Register complete; **not a roadmap stopper**. Purchase and live infra evidence remain Steps 16–21 / WP-19H — not a launch claim.
- **Test evidence:** `node scripts/validate-production-compose.mjs`; `node --test scripts/redis-startup-args.test.mjs` (results in evidence file).

### K5. WP-19G — synthetic deployment rehearsal (statutory)

- **Classification (owner 2026-12-13):** **Informational / statutory.** Rehearsal checklist for when a host exists. **Does not block** local work or Step 19 exit (§K7).
- **Objective:** Boot the production-shaped stack on an **already isolated** Linux environment using synthetic data only.
- **Prerequisites:** That environment must already exist. Do not install Docker or WSL to create it.
- **Work:** Build images, start services, confirm PostgreSQL is not public, exercise two schools, restart the worker, then destroy the rehearsal. **PRODUCT-SPEC 2026-12-16:** owner may **skip** this checklist for the initial public demo path; run when widening beyond demo or before production-scale claims.
- **Acceptance:** Smoke evidence from that environment when run. A local Windows build is not that evidence. **Absence of a host is not BLOCKED** for Step 19 under owner 2026-12-13.
- **Status:** **STATUTORY — NOT RUN** (2026-11-10 environment recheck). Not a stopper.

### K6. WP-19H — off-host backup and restore (statutory)

- **Classification (owner 2026-12-13):** **Informational / statutory.** Off-host backup and restore drill when storage exists. **Does not block** local work or Step 19 exit (§K7).
- **Objective:** Encrypted backup to storage that is not the database host, then restore onto a disposable database.
- **Prerequisites:** WP-19F storage direction and key holder (recorded). Actual off-host storage at purchase or lab equivalent.
- **Work:** Full backup plus enough WAL to support the one-hour target. Restore with the official isolated restore tool or its production equivalent. Never restore over `school_control` or a live school database.
- **Acceptance:** Timed restore notes when run. Until then, do not claim RPO or RTO on a production host.
- **Status:** **STATUTORY — NOT RUN**. Not a stopper.

### K7. Step 19 exit

- **Objective:** **Blocking** gates accepted for local Target A. **Statutory** packages K4 (WP-19F), K5 (WP-19G), and K6 (WP-19H), plus **production** rollback runbook notes, do **not** hold exit open (owner 2026-12-13). Local migration/restore rollback: **WP-19D** (accepted).
- **Blocking for exit (all satisfied 2026-12-13):** WP-19A (**PASS — ACCEPTED**), WP-19D (**PASS — ACCEPTED**), K1 WP-19B (**DONE-VERIFIED**), K2 WP-19C (**DONE-VERIFIED**), K3 WP-19E (**DONE-N/A**).
- **Statutory (non-blocking):** K4 WP-19F (**DONE**), K5 WP-19G (**NOT RUN**), K6 WP-19H (**NOT RUN**). Run G/H (and record production rollback notes) before production deploy and before RPO/RTO claims — Steps 16–21.
- **Acceptance:** Each **blocking** gate has evidence. Step 19 is **DONE-VERIFIED** for **local Target A rehearsal**, still not a production launch.
- **Status:** **DONE-VERIFIED** (2026-12-13). Statutory F/G/H remain **NOT RUN** on production infra.

### K8. Step 20 — controlled pilot

- **Objective:** Historical handbook text: controlled pilot with real data after Target B go (OD-12). **Launch policy (PRODUCT-SPEC 2026-12-16): no formal Target B paperwork gate.**
- **Prerequisites:** Step 19 complete, privacy and residency decisions the owner still owes, no live child self-registration, no AI on pupil data, no BVN.
- **Status:** NOT STARTED.

### K9. Step 21 — production handover

- **Objective:** Full deploy, operator handover, monitored running system.
- **Prerequisites:** Step 20 accepted. Local tests alone never satisfy this step.
- **Status:** NOT STARTED.

### Other open decisions that are not new steps

- OD-14 public child self-registration: stays blocked.
- OD-28 AI on pupil data: stays off.
- OD-29 BVN: stays off.
- OD-33 / OD-16 automatic deletion: not implemented.
- OD-20 final logo, domain purchase, pricing and customer proof: open.
- OD-39 unsanitised screenshots: do not publish. Evidence note retained at `docs/evidence/OD-39/SCAN-RECORD.md`.
- Production data-processing agreement: owner draft retained at `docs/44-od12-dpa-owner-draft.md`. It is not legal advice and not a signed contract.
- Public marketing home: decided 2026-11-10. Only `apps/web` `/` ships. The static site and `apps/marketing` were removed.

---

## L. Testing and quality assurance

### Commands

| Gate | Command |
|---|---|
| Unit tests | `pnpm test:unit` |
| Migrations | `pnpm test:migrations` |
| Tenant isolation | `pnpm test:tenant-isolation` |
| Contracts | `pnpm test:contracts` |
| API end-to-end harness | `pnpm test:e2e` |
| Browser end-to-end | `pnpm test:e2e:browser` |
| OpenAPI coverage | `pnpm openapi:check` |
| Security check script | `pnpm security:check` |
| ClamAV engine contract | `pnpm test:clamav-engine` |
| Local acceptance script | `pnpm verify:local-acceptance` |
| Typecheck | `pnpm typecheck` |
| Production build | `pnpm build` |
| Lint | `pnpm lint` |

Browser runs go through `scripts/browser-e2e.mjs`. On this Windows machine the harness stops child trees with `%SystemRoot%\System32\taskkill.exe` because `taskkill` is not on the Node process PATH. Playwright credentials are generated under `.playwright/credentials.json` (gitignored). Traces and HTML reports are gitignored.

### Results to keep distinct

| When | What | Result |
|---|---|---|
| Step 19 gate WP-19A | API end-to-end | **73/73 PASS**, accepted |
| Latest **full** browser run before the integrations test fix | `pnpm test:e2e:browser` | **102 passed, 1 failed, 2 did not run, exit 1** |
| 2026-11-10 targeted file only | `PLAYWRIGHT_WEB_PORT=3740 PLAYWRIGHT_API_PORT=4740 pnpm test:e2e:browser -- --workers=1 --max-failures=0 e2e/platform-integrations.spec.ts` | **3 passed, exit 0**, about 1.2 minutes. Ports free afterwards. Ordinary tenants 2 / test tenants 0 before and after. **Does not close WP-19B.** |
| 2026-11-10 WP-19C | `pnpm audit` | 4 residual advisories, no upgrade |
| 2026-11-10 WP-19C | frozen lockfile install | Already up to date, exit 0 |
| 2026-12-13 WP-19C | `pnpm audit --prod` / `pnpm audit` / frozen lockfile install | Prod **13** (1 critical, 5 high, 7 moderate); full **15**; install exit **0**. Owner **defer all five** handbook items — **WP-19C DONE-VERIFIED**. |
| 2026-11-10 WP-19D | scratch migrate / fail / restore | **PASS** for that lab only |
| 2026-11-10 | `pnpm --filter @myskolos/db exec tsc -p tsconfig.json --noEmit --pretty false` and `pnpm --filter @myskolos/db build` | Exit 0 after the migration connection pin |
| WP-19E runtime | Redis | **NOT RUN** (no runtime) |
| WP-19G | Live deploy smoke | **NOT RUN** — statutory; not a Step 19 stopper (owner 2026-12-13) |
| WP-19H | Off-host restore | **NOT RUN** — statutory; not a Step 19 stopper (owner 2026-12-13) |
| Historical Gitleaks 8.24.3 local scan 2026-11-09 | Secret scan | A past local scan is not a claim that the tree is free of secrets, and CI has not run it |

Required cases that must stay in the suites: school A versus school B; role and record-scope denial; guardian-child links; grant expiry and revocation; duplicate payment events; migration retry; private files; queue replay; finance and result integrity.

Do not use `.only`, empty `catch`, or a handler that returns success without doing the work. Test doubles stay inside tests.

This documentation task did **not** re-run the 105 browser tests or the API end-to-end suite.

---

## M. Development and Cursor operating rules

1. No stubs and no fake success in runtime code. Mocks belong only in tests.
2. No cutting an approved module down to a demo.
3. No new modules outside the catalogue and the locked 21 steps.
4. No weakening of tenant isolation, authorisation, posted finance, or released results.
5. No rewriting of an accepted module without a demonstrated defect.
6. One bounded task at a time. Finish it and record evidence before the next package.
7. After a correction, run the targeted test that proves that correction. A green file does not close a suite that was not run.
8. Status claims must match commands that were actually run. Use PASS, PARTIAL, FAIL, BLOCKED, or NOT RUN.
9. After relevant work, update **this handbook** (facts/evidence) and **`PRODUCT-SPEC.md`** (owner policy). Do not create a parallel tracker.
10. Follow **`PRODUCT-SPEC.md`** launch phases for demo/deploy priorities. Handbook Steps 16–21 and `docs/33` phases remain reference checklists — not automatic daily blockers after Step 19 local evidence. Do not start live vendors or purchase production hosts without owner direction in PRODUCT-SPEC.
11. Material architecture and security decisions need the owner. Do not invent a vendor, a price, a region, a legal role, or a compliance claim.
12. One school, one database. Fail closed.
13. Launch policy (**PRODUCT-SPEC** 2026-12-16): owner owns real-data timing; no formal Target B gate. Prefer synthetic data for demo schools until owner directs otherwise.
14. Do not initialise Git, add a remote, commit, or push unless the same owner message authorises that exact Git action.
15. Do not print `.env`, session cookies, reset tokens, or backup keys into chat, logs, or docs.

---

## N. Environment and developer instructions

### Prerequisites

- Node.js 20 or newer.
- pnpm 11.0.9 (`packageManager` field).
- PostgreSQL 17 on the local machine for database work. The 2026-11-10 lab used 17.6 at `127.0.0.1:5432`.
- A `.env` copied from `.env.example` and filled with **local** values. Never commit the filled file.

### Install

```text
pnpm install --frozen-lockfile
```

`--offline` is appropriate only when the store is already complete. The 2026-11-10 frozen offline install reported “Already up to date”.

### Local processes

```text
pnpm dev:api
pnpm dev:web
pnpm dev:worker
```

`pnpm dev:marketing` starts the same web app as `pnpm dev:web`. `pnpm seed:marketing` seeds that app’s marketing content. The public home is `http://127.0.0.1:3000/`.

### Database

```text
pnpm db:setup
pnpm seed:local-acceptance
pnpm migrate:schools
```

`pnpm seed:accounts-hub` seeds the accounts hub. Use synthetic identities only.

Scratch migration experiments must use disposable database names. Never drop a database whose name is not an explicit scratch or `myskolos_restore_test_` target. Never drop `school_control` as a test.

### Build and check

```text
pnpm typecheck
pnpm lint
pnpm build
pnpm openapi:generate
pnpm openapi:check
```

Filter examples that were actually used:

```text
pnpm --filter @myskolos/db exec tsc -p tsconfig.json --noEmit --pretty false
pnpm --filter @myskolos/db build
pnpm --filter @myskolos/web exec tsc -p tsconfig.json --noEmit --pretty false
```

### Tests

Use the table in section L. A single browser file:

```text
pnpm test:e2e:browser -- --workers=1 --max-failures=0 e2e/platform-integrations.spec.ts
```

Set `PLAYWRIGHT_WEB_PORT` and `PLAYWRIGHT_API_PORT` when the default ports are busy.

### Deployment commands

`infra/deploy/production.compose.yml` is a template. Do not start it against the developer’s real `.env` or against `school_control` as a production rehearsal. WP-19G live smoke is **statutory** and has **not** been run; that is **not** a Step 19 stopper (owner 2026-12-13). Run §K5 before production deploy.

### Cleanup that is safe

- Stop the API and web dev servers when a browser run finishes. The harness is responsible for its own trees.
- Remove only databases whose names match the scratch prefix you created.
- Do not delete `.data/local-backups` to “tidy up”. Those are encrypted local backups.
- Do not run `scripts/local-pg-backup.mjs` unless you intend its 30-day deletion of older successful sets.
- Playwright output under `apps/web/test-results/` and `apps/web/playwright-report/` may be deleted locally; it must not be uploaded.

### Secret values

This handbook intentionally contains **no** live connection strings, passwords, or keys. Local compose placeholders such as `local_dev_only_change_me`, `local_redis_only_change_me`, and `local_minio_secret_change_me` are published development defaults. They must be replaced before any shared or production use. They are not production credentials, and they are not safe to reuse outside the local compose file.

---

## O. Change history and evidence register

| When | What | Why it still matters |
|---|---|---|
| 2026-10-26 | ADR-015 scope split; charter; brand colours; database-per-school; school-local identity | Still the product boundary. |
| 2026-10-26 onward | Waves 1–9 and local modules through quiet hours, XLSX, CBT, leave, assets, behaviour, CMS | Accepted. Reopen only with a defect. |
| 2026-11-06 | Local-completion rule: P1 modules must work locally; live vendors stay deferred | Stops “MVP stubs”. |
| 2026-11-07 | Steps 13–15 local acceptance; migration `090` periods, cashbook, deletion requests; `091` library charges; `092` channel flags | Latest school migration is 092. |
| 2026-11-09 | Owner accepts UK hosting as planning direction; Gitleaks local scan recorded | Not a compliance opinion. Not a CI result. |
| 2026-11-10 | WP-19A API end-to-end 73/73 accepted | API gate only. |
| 2026-11-10 | Full browser run 102/1/2, exit 1 | WP-19B remains open. |
| 2026-12-13 | Full browser run `pnpm test:e2e:browser`: 31/3/71 not run, exit 1 (~48 min). Cleanup OK. Failures: a11y timeout, announcements publish loopback timeout, assessments create 500 | WP-19B remained open. |
| 2026-12-13 | Phased browser `pnpm test:e2e:browser:phased`: **105/105 PASS**, exit 0 (~26 min). Phases 1–6 green. `browser-e2e cleanup complete`. Harness terminal evidence 978388. | **WP-19B DONE-VERIFIED.** Step 19 still open (WP-19C/E/F/G/H). |
| 2026-12-13 | WP-19C: owner defer all five dependency items; `pnpm audit --prod` (13), `pnpm audit` (15), frozen lockfile install exit 0; no lockfile change | **WP-19C DONE-VERIFIED.** Step 19 still open (WP-19E/F/G/H). |
| 2026-12-13 | WP-19F: seven production planning decisions; Redis removed from production compose; compose validator + redis template tests | **WP-19F statutory DONE.** WP-19E **DONE-N/A.** Step 19 still open (WP-19H, §K7). No purchase. |
| 2026-12-13 | Owner: WP-19F and WP-19G are **informational/statutory**, not Step 19 stoppers | §K7 exit excludes F/G; purchase and Linux rehearsal deferred to Steps 16–21 / optional §K5 run. |
| 2026-12-13 | Owner: WP-19H **informational/statutory**, not a Step 19 stopper; §K7 **DONE-VERIFIED** (local Target A) | Step 19 closed for blocking gates. F/G/H NOT RUN on prod infra. Steps 20–21 still gated (OD-12, etc.). |
| 2026-11-10 | `openSample` reloads or changes tab once, then requires the list HTTP 200. File retest 3/3. Typecheck of `apps/web` exit 0 | Test-only. Suspension not reproduced. Application integrations client unchanged. |
| 2026-11-10 | WP-19C audit, no lockfile edit | Four advisories and five decisions open. |
| 2026-11-10 | `applyMigrations` reserves one pool client. Scratch migrate, forced 092 failure, checksum rejection, encrypted dump, isolated restore all passed on disposable databases | Local rehearsal only. `packages/db/dist` was rebuilt. School SQL files were not edited. |
| 2026-11-10 | WP-19E and WP-19G blocked for missing runtimes. WP-19F recorded Contabo UK inputs without a purchase. WP-19H not started | Step 19 not complete. Steps 20 and 21 not started. |
| 2026-11-10 | This handbook replaced the engineering Markdown bundle as the status source | Recover deleted Markdown from the external backup named at the top. |
| 2026-11-10 | Owner chose `apps/web` `/` as the only marketing home. `myskolos-landing/` and `apps/marketing` were removed. | Do not restore those copies. |
| 2026-11-10 | Current-tree Gitleaks scan (`--no-git --redact`) found 0 leaks (about 9.79 MB in 1.26s, exit 0). Public `/` and the login, onboarding, site, and school-host checks were recorded. Local Git was initialised on `main` with one baseline commit. | Repository preparation only. Do not treat it as Step 19 or a deployment. |
| 2026-11-11 | Baseline `bc506e40689b398dd9417cf4fe6f17d960a096fa` pushed to `https://github.com/wwwknightappsolutionshub-png/myskolos.git` on `main`. | A GitHub push is not a production deploy. Step 19 stays open. |
| 2026-11-11 | **v0.0.2.** Email, Paystack, messaging, and provider-centre credentials are sealed with the existing `v1$` AES-256-GCM format. Credential create, replace, clear, test, enable/disable, failure, and denied access write audit records without the secret. | Local control-centre credential protection. Not a production deployment. |
| 2026-11-11 | **v0.0.2 follow-up.** Omitted Paystack secret fields no longer clear a stored reference. A disposable database confirmed ciphertext, runtime resolution, legacy rewrite, and audit rollback. | Local credential hardening. Production key provisioning and rotation are not verified. |
| 2026-11-11 | **v0.0.3.** The public homepage headline is “Fees, results, families. One school record.” Small uppercase labels above marketing headlines are removed, and em dashes are removed from marketing copy. The small-screen menu button is a three-line hamburger. | Public marketing copy. Not a production deployment. |
| 2026-12-03 | Owner directive: Platform CC full vertical slices; OD-13 **B4 aggregates only** (ADR-017); OD-29 not relaxed. Control migration `025_tenant_usage_rollups`. | Governs platform dashboard work and rollup pipeline. |
| 2026-12-03 | Platform CC sidebar IA (G0.5): twelve primary destinations, six rail accordions in `platform-control-centre.ts` + `platform-nav.tsx`. | Navigation-only; module depth unchanged. |
| 2026-12-16 | **`PRODUCT-SPEC.md`** recorded (Split A/2): canonical owner launch policy; CODE-GAPS appendix; handbook supersession register; `.cursor/rules` aligned (`00`, `70`, `75`, `80`, `85`, `86`, `10`); `README.md` + `HISTORICAL.md` index | Launch authority moves to PRODUCT-SPEC. Handbook §J–K = historical test evidence. Implement gaps per CODE-GAPS. |
| 2026-12-17 | Payment gateway Phase A: control migrations `031_platform_payment_gateways`, `032_platform_bachs_checkouts`; school `101_bachs_school_connector`; Nest `/api/v1/platform/payment-gateways`, `/api/v1/bachs/webhook`; Platform UI `/platform/payment-gateways` | Policy: PRODUCT-SPEC §11 (2026-12-17). Tests: `packages/db` unit `payment-gateway-phase-a.test.ts`, `payment-gateway.test.ts`; `apps/api` `gateway-dispatch.test.ts`. |
| 2026-12-17 | PRODUCT-SPEC **§5** fee SoD implemented: migration `100_fee_sod_settings.sql`, `packages/db/src/fee-sod.ts`, Control Centre fee-access matrix UI | Tests: `pnpm --filter @myskolos/db exec node --import tsx --test src/unit/fee-sod.test.ts src/integration/fee-sod.integration.test.ts` → **3/3 PASS** (2026-12-17). |
| 2026-12-17 | PRODUCT-SPEC **§4** pupil MFA relaxed: `school-auth.ts` student-only password/magic-link → full session; `auth.controller.ts` authenticated response; seed/e2e pupil without TOTP | Tests: `pnpm --filter @myskolos/db exec node --import tsx --test src/unit/school-auth-mfa-policy.test.ts src/integration/school-auth-mfa-policy.integration.test.ts` → **3/3 PASS** (2026-12-17). |
| 2026-12-17 | PRODUCT-SPEC **§6** Platform CC slice: `MaintenanceWindowsPanel` on `/platform/operations` + `/platform/releases`; catalog `releases/windows` CONNECTED, `data-lifecycle/export-requests` PARTIALLY_CONNECTED | Tests: `platform-cc.e2e.test.ts` (maintenance GET list), `platform-control-centre.test.ts` (see session report). |
| 2026-12-17 | PRODUCT-SPEC **§11** payment gateway abstraction: `packages/contracts/src/payment-gateway.ts`, `packages/db/src/payment-gateway.ts`, `apps/api/src/payment-gateway-registry.ts`; school GET additive fields; Coming soon UX | Tests: `payment-gateway.test.ts` unit (db + contracts); e2e `payment-setup.spec.ts` if harness available. |
| 2026-12-17 | PRODUCT-SPEC **§11 v1.1** Flutterwave full adapter: control `033_platform_flutterwave_checkouts.sql`, school `102_flutterwave_school_connector.sql`, `flutterwave-gateway.ts`, `POST /api/v1/flutterwave/webhook`, school `PUT /school/payment-setup/flutterwave`, `gateway-dispatch.ts` Flutterwave branch | Tests: `payment-gateway-phase-a.test.ts` (verify + resolver), `gateway-dispatch.test.ts`; live sandbox HTTP **NOT RUN** unless `FLUTTERWAVE_SANDBOX_SECRET` set. |
| 2026-12-17 | PRODUCT-SPEC **§11 v1.2** catalog gateway parity: control `034`/`035`, school `104`–`106`; `stripe-gateway.ts`, `nomba-gateway.ts`; webhooks `/stripe`, `/nomba`; runbook `docs/runbooks/payment-gateway-sandbox-checklist.md` | Tests: `stripe-nomba-gateway.test.ts`, `payment-gateway-phase-a.test.ts`, `gateway-dispatch.test.ts`, `payment-gateway.test.ts` (contracts); live sandbox **NOT RUN** without owner keys. |
| 2026-12-21 | PRODUCT-SPEC **§1** single-VPS demo deploy kit: `infra/deploy/production.compose.yml` (Caddy TLS, ClamAV, unified `APP_IMAGE`), `infra/docker/Dockerfile`, `scripts/build-demo-images.mjs`, `docs/runbooks/single-vps-demo-deploy.md`; demo seed via `DEMO_VPS_SEED` in `seed-local-acceptance.ts` | `node scripts/validate-production-compose.mjs` → **PASS**. Live VPS drill **NOT RUN** (no host purchased / no operator SSH in repo). |

### Defect corrections worth keeping

- **Migration transactions (WP-19D).** `Pool.query` is not one session. The apply path now holds a single client for begin, SQL, history insert, and commit. Callers that already passed a `PoolClient` are unchanged.
- **Integrations browser helper (WP-19B).** The helper must not click an already-selected Email tab and then wait for a second list request that the UI will never send.

### Risks the owner still carries

- Browser stalls classified as `ERR_NETWORK_IO_SUSPENDED` are unexplained. They are not closed by a single green file.
- No production host purchased; exact storage SKU and host sizes come from a future Contabo quote.
- No off-host restore, so RPO and RTO are unmeasured.
- First-host OS distro/version must be written in the deployment runbook at provision time.
- Four transitive advisories have no safe in-range patch.
- Local Git is on branch `main`. The baseline commit is `bc506e40689b398dd9417cf4fe6f17d960a096fa`, message `Initial MySkolOS repository baseline`. It was pushed to `origin` (`https://github.com/wwwknightappsolutionshub-png/myskolos.git`) on 2026-11-11. The commit excludes `.env`, `.data/`, Playwright credentials, test output, keys, dumps, and build output. The 59 historical snapshot folders stay outside the tree at `C:\Users\Knight Hub\Desktop\MySkolOS-historical-snapshots-20261110`. A GitHub push is not a server deployment and does not complete Step 19.
- `.cursor/rules/*.mdc` must align with **`PRODUCT-SPEC.md`** for owner policy and this handbook for engineering evidence. Tenant isolation, secrets-not-in-Git, and fail-closed defaults are not weakened unless **PRODUCT-SPEC** records a dated supersession.

---

*End of handbook. **Owner launch policy:** `PRODUCT-SPEC.md`. Step 19 **DONE-VERIFIED** for local Target A (§K7, 2026-12-13) remains historical test evidence. WP-19F/G/H statutory items retained for production hardening when owner extends beyond demo VPS.*
