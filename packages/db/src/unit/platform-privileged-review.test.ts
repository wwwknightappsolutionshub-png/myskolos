import assert from 'node:assert/strict';
import { test } from 'node:test';
import pg from 'pg';
import { applyMigrations, newId } from '../migrate.js';
import { hashPassword } from '../password.js';
import { setPlatformAccountStatus } from '../platform-control-centre.js';
import { getPlatformPrivilegedAccessReview } from '../platform-privileged-review.js';

test('platform privileged review: account status audit and sessions', async () => {
  const url =
    process.env.CONTROL_DATABASE_URL ??
    'postgres://school_dev:local_dev_only_change_me@127.0.0.1:5432/school_control';
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  try {
    await applyMigrations(pool, 'control');
    const actorId = newId();
    const targetId = newId();
    const stamp = Date.now();
    const hash = await hashPassword('Priv-Review-99!');
    await pool.query(
      `INSERT INTO platform_accounts (id, email_normalized, password_hash, status, mfa_enabled)
       VALUES ($1,$2,$3,'active',false), ($4,$5,$3,'active',false)`,
      [
        actorId,
        `priv.actor.${stamp}@test.local`,
        hash,
        targetId,
        `priv.target.${stamp}@test.local`,
      ],
    );

    await setPlatformAccountStatus(pool, {
      actorId,
      accountId: targetId,
      status: 'suspended',
    });

    const review = await getPlatformPrivilegedAccessReview(pool, { actorId, limit: 20 });
    assert.ok(review.totalEvents >= 1);
    assert.ok(review.events.some((e) => e.action === 'platform.account.status'));
    assert.ok(review.events.some((e) => e.actorEmail?.includes('priv.actor')));
    assert.ok(review.scopeNote.includes('No pupil'));
  } finally {
    await pool.end();
  }
});
