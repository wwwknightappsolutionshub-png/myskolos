import assert from 'node:assert/strict';
import { test } from 'node:test';
import pg from 'pg';
import { applyMigrations, newId } from '../migrate.js';
import { TenantAccessError } from '../errors.js';
import {
  assertPlatformFeatureFlag,
  listPlatformFeatureFlags,
  resolvePlatformFeatureFlag,
  setTenantFeatureFlagOverride,
  upsertPlatformFeatureFlag,
} from '../platform-feature-flags.js';
import { hashPassword } from '../password.js';

test('platform feature flags: seed, override, enforcement', async () => {
  const url =
    process.env.CONTROL_DATABASE_URL ??
    'postgres://school_dev:local_dev_only_change_me@127.0.0.1:5432/school_control';
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  try {
    await applyMigrations(pool, 'control');
    const flags = await listPlatformFeatureFlags(pool);
    assert.ok(flags.some((f) => f.code === 'platform_mrr_dashboard'));

    const actorId = newId();
    const stamp = Date.now();
    await pool.query(
      `INSERT INTO platform_accounts (id, email_normalized, password_hash, status, mfa_enabled)
       VALUES ($1,$2,$3,'active',false)`,
      [actorId, `flags.${stamp}@test.local`, await hashPassword('Flag-Test-99!')],
    );

    await upsertPlatformFeatureFlag(pool, {
      actorId,
      code: `lab_flag_${stamp}`,
      label: 'Lab flag',
      defaultEnabled: false,
      rolloutStatus: 'lab',
    });

    const off = await resolvePlatformFeatureFlag(pool, { code: `lab_flag_${stamp}` });
    assert.equal(off, false);

    await upsertPlatformFeatureFlag(pool, {
      actorId,
      code: `lab_flag_${stamp}`,
      label: 'Lab flag',
      defaultEnabled: true,
      rolloutStatus: 'on',
    });
    const on = await resolvePlatformFeatureFlag(pool, { code: `lab_flag_${stamp}` });
    assert.equal(on, true);

    const tenantId = newId();
    await pool.query(
      `INSERT INTO tenants (id, slug, display_name, lifecycle_state, primary_host, db_name, db_role, secret_ref)
       VALUES ($1,$2,'Flag Tenant','ACTIVE',$3,'t_flg','t_flg','local')`,
      [tenantId, `flg-${stamp}`, `flg-${stamp}.test.local`],
    );

    await upsertPlatformFeatureFlag(pool, {
      actorId,
      code: `tenant_flag_${stamp}`,
      label: 'Tenant scoped',
      defaultEnabled: false,
      rolloutStatus: 'off',
    });

    await setTenantFeatureFlagOverride(pool, {
      actorId,
      tenantId,
      flagCode: `tenant_flag_${stamp}`,
      enabled: true,
    });
    const tenantOn = await resolvePlatformFeatureFlag(pool, {
      code: `tenant_flag_${stamp}`,
      tenantId,
    });
    assert.equal(tenantOn, true);

    await upsertPlatformFeatureFlag(pool, {
      actorId,
      code: `assert_off_${stamp}`,
      label: 'Assert off',
      defaultEnabled: false,
      rolloutStatus: 'off',
    });
    await assert.rejects(
      () => assertPlatformFeatureFlag(pool, { code: `assert_off_${stamp}` }),
      (err: unknown) => err instanceof TenantAccessError && err.code === 'FEATURE_FLAG_DISABLED',
    );
  } finally {
    await pool.end();
  }
});