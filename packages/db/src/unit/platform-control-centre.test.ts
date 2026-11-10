import assert from 'node:assert/strict';
import { test } from 'node:test';
import pg from 'pg';
import { applyMigrations, newId } from '../migrate.js';
import { TenantAccessError } from '../errors.js';
import {
  createBackupSet,
  createIncident,
  createPrivacyRecord,
  getPlatformAnalyticsSummary,
  listPlatformAccountsDirectory,
  listPlatformAuditEvents,
  setPlatformAccountStatus,
  upsertConfigEntry,
  upsertOperatorPreferences,
} from '../platform-control-centre.js';
import { hashPassword } from '../password.js';

test('platform control centre: accounts, config, backup, incident, privacy, analytics', async () => {
  const url =
    process.env.CONTROL_DATABASE_URL ??
    'postgres://school_dev:local_dev_only_change_me@127.0.0.1:5432/school_control';
  const u = new URL(url);
  assert.ok(['127.0.0.1', 'localhost'].includes(u.hostname));
  assert.equal(decodeURIComponent(u.pathname.replace(/^\//, '')), 'school_control');

  const pool = new pg.Pool({ connectionString: url, max: 2 });
  try {
    await applyMigrations(pool, 'control');

    const actorId = newId();
    const otherId = newId();
    const stamp = Date.now();
    const passwordHash = await hashPassword('Cc-Test-Password-99!');
    await pool.query(
      `INSERT INTO platform_accounts (id, email_normalized, password_hash, status, mfa_enabled)
       VALUES ($1,$2,$3,'active',true), ($4,$5,$3,'active',false)`,
      [
        actorId,
        `cc.actor.${stamp}@test.local`,
        passwordHash,
        otherId,
        `cc.other.${stamp}@test.local`,
      ],
    );

    const accounts = await listPlatformAccountsDirectory(pool, { limit: 200 });
    assert.ok(accounts.length >= 1);

    await assert.rejects(
      () => setPlatformAccountStatus(pool, { actorId, accountId: actorId, status: 'suspended' }),
      (err: unknown) => err instanceof TenantAccessError && err.code === 'ACCOUNT_SELF_SUSPEND',
    );

    await assert.rejects(
      () =>
        upsertConfigEntry(pool, {
          actorId,
          key: 'smtp.password',
          valuePublic: 'nope',
        }),
      (err: unknown) => err instanceof TenantAccessError && err.code === 'CONFIG_SECRET_FORBIDDEN',
    );

    await upsertConfigEntry(pool, {
      actorId,
      key: 'lab.banner',
      valuePublic: 'synthetic',
      description: 'test',
    });

    const backup = await createBackupSet(pool, {
      actorId,
      scope: 'control_plane',
      label: `unit-backup-${Date.now()}`,
      notes: 'unit',
    });
    assert.ok(backup.id);
    assert.equal(backup.artifactStatus, 'metadata_only');
    assert.equal(backup.verified, false);
    assert.equal(backup.recoverable, false);

    const incident = await createIncident(pool, {
      actorId,
      title: `unit-incident-${Date.now()}`,
      severity: 'low',
      summary: 'test',
    });
    assert.ok(incident.id);

    const privacy = await createPrivacyRecord(pool, {
      actorId,
      title: `unit-privacy-${Date.now()}`,
      recordType: 'open_decision',
      evidenceRef: 'docs/47',
    });
    assert.ok(privacy.id);

    await upsertOperatorPreferences(pool, {
      accountId: actorId,
      notifyEmail: true,
      notifySecurity: false,
      notifyBilling: false,
    });

    const summary = await getPlatformAnalyticsSummary(pool);
    assert.ok(summary.tenants.registered >= 0);
    assert.ok(summary.platformAccounts.total >= 1);
    assert.ok(Array.isArray(summary.loginTrends7d));

    const events = await listPlatformAuditEvents(pool, { limit: 20, actionPrefix: 'platform.' });
    assert.ok(events.some((e) => e.action.startsWith('platform.')));
  } finally {
    await pool.end();
  }
});
