import assert from 'node:assert/strict';
import { test } from 'node:test';
import pg from 'pg';
import { applyMigrations, newId } from '../migrate.js';
import { hashPassword } from '../password.js';
import { upsertConfigEntry } from '../platform-control-centre.js';
import { TenantAccessError } from '../errors.js';
import {
  getPlatformConfigChangeHistory,
  renderPlatformConfigHistoryCsv,
} from '../platform-config-history.js';

test('platform config history: previous/new public values, no secrets in csv', async () => {
  const url =
    process.env.CONTROL_DATABASE_URL ??
    'postgres://school_dev:local_dev_only_change_me@127.0.0.1:5432/school_control';
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  try {
    await applyMigrations(pool, 'control');
    const actorId = newId();
    const stamp = Date.now();
    await pool.query(
      `INSERT INTO platform_accounts (id, email_normalized, password_hash, status, mfa_enabled)
       VALUES ($1,$2,$3,'active',false)`,
      [actorId, `cfg.${stamp}@test.local`, await hashPassword('Cfg-Hist-99!')],
    );
    const key = `lab.banner_${stamp}`;
    await upsertConfigEntry(pool, { actorId, key, valuePublic: 'one', description: 'a' });
    await upsertConfigEntry(pool, { actorId, key, valuePublic: 'two', description: 'b' });

    const hist = await getPlatformConfigChangeHistory(pool, { key, limit: 10 });
    assert.ok(hist.total >= 2);
    assert.ok(hist.currentEntries.some((e) => e.key === key && e.valuePublic === 'two'));
    const latest = hist.events.find((e) => e.action === 'platform.config.upsert');
    assert.ok(latest);
    assert.equal(latest.meta.valuePublic, 'two');
    assert.equal(latest.meta.previousValuePublic, 'one');

    const csv = renderPlatformConfigHistoryCsv(hist);
    assert.ok(csv.includes(key));
    assert.ok(!csv.toLowerCase().includes('password'));

    await assert.rejects(
      () =>
        upsertConfigEntry(pool, {
          actorId,
          key: `lab.banner_secret_${stamp}`,
          valuePublic: 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.payload.sig',
        }),
      (err: unknown) => err instanceof TenantAccessError && err.code === 'CONFIG_SECRET_FORBIDDEN',
    );

    await pool.query(
      `INSERT INTO audit_events (id, actor_type, actor_id, tenant_id, action, outcome, meta)
       VALUES ($1,'platform',$2,null,'platform.config.upsert','ok',$3::jsonb)`,
      [
        newId(),
        actorId,
        JSON.stringify({
          key: `lab.banner_${stamp}`,
          valuePublic: 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.payload.sig',
          items: [{ password: 'hidden-value' }],
        }),
      ],
    );
    const leaked = await getPlatformConfigChangeHistory(pool, { key, limit: 20 });
    const poisoned = leaked.events.find((e) => Array.isArray(e.meta.items));
    assert.ok(poisoned);
    assert.equal(poisoned.meta.valuePublic, '[redacted]');
    assert.equal((poisoned.meta.items as Array<{ password: string }>)[0]?.password, '[redacted]');

    const formula = renderPlatformConfigHistoryCsv({
      ...hist,
      events: hist.events.map((e, i) => (i === 0 ? { ...e, actorEmail: '=cmd|" /C calc"!A0' } : e)),
    });
    assert.ok(formula.includes("'=cmd"));
    assert.ok(!formula.includes(',=cmd'));
  } finally {
    await pool.end();
  }
});
