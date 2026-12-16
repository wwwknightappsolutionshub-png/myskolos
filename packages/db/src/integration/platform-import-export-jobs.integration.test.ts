import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTestEnv, destroyTestEnv } from './test-harness.js';
import { getPlatformImportExportJobMonitor } from '../platform-import-export-jobs.js';
import { hashPassword } from '../password.js';
import { newId } from '../migrate.js';

test('platform import job monitor: aggregates tenant import_jobs without row payloads', async () => {
  const env = await createTestEnv();
  try {
    const stamp = Date.now();
    const tenant = await env.provisioner.provision({
      displayName: `Import Mon ${stamp}`,
      slug: `imp-mon-${stamp}`,
      primaryHost: `imp-mon-${stamp}.test.localhost`,
    });

    await env.connections.withTenantClient(tenant, async (client) => {
      const adminId = newId();
      const hash = await hashPassword('Admin-Pass-99!');
      await client.query(
        `INSERT INTO school_accounts (id, email_normalized, password_hash, display_name, status)
         VALUES ($1, $2, $3, 'Import Admin', 'active')`,
        [adminId, `admin.imp.${stamp}@school.test`, hash],
      );
      await client.query(`INSERT INTO account_roles (account_id, role_id) VALUES ($1, 'school_admin')`, [
        adminId,
      ]);
      const jobId = newId();
      const importNumber = `IMP-${stamp}`;
      await client.query(
        `INSERT INTO import_jobs (
           id, import_number, entity_type, status, original_filename, detected_mime,
           byte_size, checksum_sha256, storage_key, uploaded_by, row_count, valid_count, invalid_count
         ) VALUES ($1,$2,'students','preview_ready',$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          jobId,
          importNumber,
          `lab-${stamp}.csv`,
          'text/csv',
          128,
          'a'.repeat(64),
          `imports/${tenant.id}/${jobId}`,
          adminId,
          10,
          8,
          2,
        ],
      );
    });

    const monitor = await getPlatformImportExportJobMonitor(env.controlPool, env.connections, {
      tenantId: tenant.id,
    });
    assert.equal(monitor.exportJobs.implemented, false);
    assert.ok(monitor.fleet.importJobsTotal >= 1);
    assert.ok(monitor.recentImports.some((j) => j.importNumber.includes(String(stamp))));
    assert.ok(monitor.tenantSummaries.some((t) => t.tenantId === tenant.id && t.reachable));
    assert.ok(!JSON.stringify(monitor).includes('@'));
  } finally {
    await destroyTestEnv(env);
  }
});