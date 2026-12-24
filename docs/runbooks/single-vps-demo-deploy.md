# Single-VPS public demo deploy (PRODUCT-SPEC §1)

**Status:** Untested — no production host drill recorded from this repository (2026-12-21).  
**Scope:** One Linux VPS, HTTPS via Caddy (or **aaPanel/OpenLiteSpeed** on 80/443 — see [aapanel-openlitespeed-security-headers.md](./aapanel-openlitespeed-security-headers.md) and merge `docker-compose.hybrid.yml`), synthetic demo schools only, ClamAV fail-closed uploads, platform monitoring email before sharing the URL.

## Prerequisites (operator)

| Item | Notes |
|------|--------|
| VPS | Linux amd64, Docker + Compose v2, ports **80/443** open |
| DNS | `A` records: apex domain and `demo-a.<domain>` → VPS public IP (single showcase tenant) |
| Git | Clone `main` at a known commit SHA; record SHA in handbook §O after drill |
| Secrets | Generate on a trusted machine; store only in server env file (never Git) |

## 1. Server bootstrap

```bash
sudo apt-get update && sudo apt-get install -y docker.io docker-compose-plugin git
sudo usermod -aG docker "$USER"
# Re-login, then:
git clone https://github.com/wwwknightappsolutionshub-png/myskolos.git
cd myskolos
git checkout <COMMIT_SHA>
```

Record OS version in this runbook’s footer when first provisioned (handbook: first-host OS at build time).

## 2. Environment file

```bash
cd infra/deploy
cp env.demo.example .env
# Edit .env: passwords, APP_ENCRYPTION_KEY (32-byte base64), CSRF/TENANT/PLATFORM secrets,
# SESSION_IDLE_TIMEOUT_MINUTES (default 5), MARKETING_DATABASE_URL, PAYLOAD_SECRET,
# real domain, DEMO_SCHOOL_* hosts, MARKETING_CONTACT_INGEST_SECRET (≥32 chars, same on api+web),
# ALLOW_PROD_PROVISIONING=1 for CC school creation, ACME_EMAIL.
chmod 600 .env
```

Validate template (on any machine with the repo):

```bash
node scripts/validate-production-compose.mjs
```

## 3. Build application image

On the VPS (from repo root):

```bash
node scripts/build-demo-images.mjs
```

Default tag: `myskolos/demo-app:local` (must match `APP_IMAGE` in `.env`).

**NOT RUN** in CI from this doc — first successful build must be recorded in handbook §O.

## 4. Start data plane

```bash
cd infra/deploy
docker compose --env-file .env -f production.compose.yml -f docker-compose.hybrid.yml up -d postgres clamav
# Wait until clamav healthy (first start may take several minutes for signature download).
docker compose --env-file .env -f production.compose.yml ps
```

## 5. Migrations

```bash
docker compose --env-file .env -f production.compose.yml --profile tools run --rm migrate
```

## 6. Seed synthetic showcase school

With `DEMO_SCHOOL_B_PRIMARY_HOST` left empty in `.env`, seed creates **demo A only**.

```bash
export DEMO_SEED_SYNTHETIC_ACK=I_ACCEPT_SYNTHETIC_DEMO_ONLY
docker compose --env-file .env -f production.compose.yml --profile tools run --rm seed-demo
```

**Remove legacy demo B** (if it existed from an earlier deploy):

```bash
export DROP_TENANT_ACK=I_CONFIRM_DROP_SYNTHETIC_TENANT
docker compose --env-file .env -f production.compose.yml --profile tools run --rm drop-tenant -- --host demo-b.myskolos.com
```

Credentials volume: `demo_credentials` → read with:

```bash
docker compose --env-file .env -f production.compose.yml --profile tools run --rm \
  --entrypoint cat seed-demo /data/demo-credentials/credentials.json
```

Copy credentials to the operator workstation securely; **never** commit.

## 7. Start application stack

```bash
docker compose --env-file .env -f production.compose.yml -f docker-compose.hybrid.yml up -d api worker web
docker compose --env-file .env -f production.compose.yml ps
```

Confirm HTTPS:

- `https://<apex>/` marketing/cms home  
- `https://demo-a.<domain>/welcome` school sign-in  
- Marketing contact form on apex → Platform CC **Marketing leads** + welcome autoresponse (24h per email)  
- `https://<apex>/api/v1/health/live` via browser or `curl -fsS`

## 8. File scanning (mandatory)

`FILE_SCANNER=orchestrated` and `clamav` service must be **healthy** before accepting uploads. API refuses production boot without orchestrated/clamav.

Optional local engine test (on server with clamd reachable):

```bash
CLAMAV_DAEMON_HOST=127.0.0.1 CLAMAV_ALLOW_NON_LOOPBACK=1 pnpm test:clamav-engine
```

## 9. Monitoring + email (before public URL — PRODUCT-SPEC §16)

1. Sign in to **Platform Control Centre** (platform admin from seed credentials).  
2. Configure **email/SMTP** (or documented fail-closed outbox) under infrastructure settings.  
3. Run **monitoring test delivery**: `POST /api/v1/platform/cc/infrastructure/monitoring/test-delivery` (UI panel).  
4. Do **not** share the demo URL until a test alert is received or documented as blocked with honest catalog copy.

## 10. Payment gateways (optional for demo)

If showing card checkout: set platform default in `/platform/payment-gateways`, school connectors, register webhooks per `docs/runbooks/payment-gateway-sandbox-checklist.md`. Otherwise leave honest “not configured” copy.

## 11. Security before announce

- `pnpm security:check` on the deployed commit (or CI artifact)  
- Fix **critical** CVEs per PRODUCT-SPEC §1  
- Weekly manual backup on single VPS until backup destination UI is connected (§7 backup policy)

## 12. Rollback

- Stop stack: `docker compose ... down` (does not remove `pgdata` volume)  
- Restore = postgres volume restore from backup only (no in-app destructive rollback)

---

**Evidence checklist (handbook §O):** commit SHA, OS version, migrate + seed commands exit 0, HTTPS URLs checked, monitoring test outcome, ClamAV healthy, public URL share date.