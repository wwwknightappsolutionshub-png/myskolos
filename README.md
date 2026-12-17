# MySkolOS

**Owner product and launch policy:** [`PRODUCT-SPEC.md`](./PRODUCT-SPEC.md) — canonical for demo VPS, integrations, fees, MFA, privacy, and launch phases. Policy changes only with a dated owner entry there.

**Engineering reference:** [`MYSKOLOS-PROJECT-HANDBOOK.md`](./MYSKOLOS-PROJECT-HANDBOOK.md) — architecture, tenancy, module register, migration/test evidence, and section N developer setup. Historical audit/closure files are listed in [`HISTORICAL.md`](./HISTORICAL.md).

Local setup and commands: handbook section N. Public marketing home is `apps/web` at `/` (`pnpm dev:web`, port 3000). `myskolos-landing/` and `apps/marketing/` were removed and must not be restored.

The Git branch is `main` on `https://github.com/wwwknightappsolutionshub-png/myskolos.git`. Do not commit `.env`, `.data/`, Playwright output, or database dumps.