# WP-19F — production planning decisions (2026-12-13)

**Objective:** Record owner decisions for production purchase planning. No Contabo purchase, no host provision, no DNS/TLS.

**Authority:** Owner message *Implement WP-19F* (2026-12-13), aligned with handbook section H planning inputs.

## Decisions recorded

| # | Topic | Owner decision |
|---|---|---|
| 1 | Storage product and region | Off-host backup and WAL archive on **Contabo, UK planning region (Portsmouth per vendor pages read 2026-11-10)**. Exact storage product/tier **chosen at purchase** from the vendor catalogue; no SKU or quote is recorded in the repository. |
| 2 | Backup-key holder | **Platform operator (product owner)** maintains offline custody of backup decryption material and `APP_ENCRYPTION_KEY` escrow **separate from production application and database hosts**. Keys must **not** live only on the production server. |
| 3 | Failure domains | **Three domains** (edge/application; database server; off-host backups). **No** written time-bounded single-server exception. |
| 4 | Server count and sizing | **Minimum three** Linux hosts, role-aligned to the three failure domains. CPU, RAM, and disk from **Contabo quote at purchase**; handbook figures are planning only, not measurements. |
| 5 | Operating system image | **Maintained Linux amd64** with a Docker-capable kernel at provision time. Exact distribution and version **chosen at first host build** and recorded in the deployment runbook; not fixed as a SKU in the handbook. |
| 6 | Redis in production template | **Remove** unused Redis from `infra/deploy/production.compose.yml`. Local development Redis is unchanged. |
| 7 | Key-rotation calendar | **Annual** review each January; **within 7 days** of suspected key material exposure; **within 30 days** when someone with backup-key or `APP_ENCRYPTION_KEY` access leaves that role. Rotation procedure per handbook section G (read-old / write-new). |

## Engineering evidence (no purchase)

| Command | Result |
|---|---|
| `node scripts/validate-production-compose.mjs` | **PASS** — exit 0 |
| `node --test scripts/redis-startup-args.test.mjs` | **PASS** — 3/3, exit 0 |

## Non-claims

- No production host, disk order, TLS, or live data.
- Storage product name and euro pricing are not selected here.
- WP-19H off-host restore is not started by WP-19F.

## Classification (owner 2026-12-13)

WP-19F, WP-19G, and WP-19H are **informational / statutory**. They do **not** block local engineering or Step 19 exit (handbook §K7, **DONE-VERIFIED** 2026-12-13 for blocking gates). Contabo purchase, Linux rehearsal, and off-host restore proof remain Steps 16–21 / statutory checklists.