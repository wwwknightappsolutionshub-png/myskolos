import assert from 'node:assert/strict';
import { test } from 'node:test';
import pg from 'pg';
import { applyMigrations, newId } from '../migrate.js';
import { hashPassword } from '../password.js';
import { TenantAccessError } from '../errors.js';
import {
  getPlatformDpaTracker,
  renderPlatformDpaTrackerCsv,
  setPlatformDpaFollowUp,
} from '../platform-dpa-tracker.js';

test('platform DPA tracker: follow-up only, cannot mark legal acceptance', async () => {
  const url =
    process.env.CONTROL_DATABASE_URL ??
    'postgres://school_dev:local_dev_only_change_me@127.0.0.1:5432/school_control';
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  try {
    await applyMigrations(pool, 'control');
    const stamp = Date.now();
    const actorId = newId();
    await pool.query(
      `INSERT INTO platform_accounts (id, email_normalized, password_hash, status, mfa_enabled)
       VALUES ($1,$2,$3,'active',false)`,
      [actorId, `dpa.${stamp}@test.local`, await hashPassword('Dpa-Test-99!')],
    );
    const tenantId = newId();
    const slug = `dpa-${stamp}`;
    await pool.query(
      `INSERT INTO tenants (id, slug, display_name, lifecycle_state, primary_host, db_name, db_role, secret_ref)
       VALUES ($1,$2,'DPA School','ACTIVE',$3,$4,$5,'local')`,
      [tenantId, slug, `${slug}.test.local`, `t_dpa_${stamp}`, `r_dpa_${stamp}`],
    );

    const before = await getPlatformDpaTracker(pool, { q: slug });
    const row = before.schools.find((s) => s.tenantId === tenantId);
    assert.ok(row);
    assert.equal(row.followUp, 'not_started');
    assert.equal(before.artefact.legalClaim, 'not_claimed');
    assert.equal(before.artefact.artefactStatus, 'owner_draft_recorded');

    await setPlatformDpaFollowUp(pool, {
      actorId,
      tenantId,
      followUp: 'copy_requested',
      note: 'School asked for a file copy',
    });
    const after = await getPlatformDpaTracker(pool, { q: slug });
    const updated = after.schools.find((s) => s.tenantId === tenantId);
    assert.equal(updated?.followUp, 'copy_requested');
    assert.equal(updated?.note, 'School asked for a file copy');

    await assert.rejects(
      () => setPlatformDpaFollowUp(pool, { actorId, tenantId, followUp: 'accepted' }),
      (err: unknown) => err instanceof TenantAccessError && err.code === 'DPA_FOLLOW_UP_INVALID',
    );

    const csv = renderPlatformDpaTrackerCsv(after);
    assert.ok(csv.includes(slug));
    assert.ok(csv.includes('not_claimed'));
    assert.ok(csv.includes('owner_draft_recorded'));
    assert.ok(!csv.toLowerCase().includes('ndpa certified'));
  } finally {
    await pool.end();
  }
});
