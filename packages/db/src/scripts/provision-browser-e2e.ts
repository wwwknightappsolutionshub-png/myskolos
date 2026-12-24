/**
 * Synthetic multi-host browser E2E fixture (OD-43). Writes gitignored credentials JSON.
 */
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { createTestEnv } from '../integration/test-harness.js';
import { createSchoolAccount } from '../school-auth.js';
import { activateMfaForTests } from '../mfa.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const outDir = join(root, '.playwright');
const outFile = join(outDir, 'credentials.json');

function loadDotEnv(): void {
  const file = join(root, '.env');
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i < 0) continue;
    const k = t.slice(0, i);
    const v = t.slice(i + 1);
    if (!(k in process.env)) process.env[k] = v;
  }
}

function synthPassword(label: string): string {
  return `Pw-${label}-${randomBytes(9).toString('base64url')}!`;
}

async function main(): Promise<void> {
  loadDotEnv();
  process.env.NODE_ENV = 'test';
  process.env.TRUSTED_HOST_SUFFIX = process.env.TRUSTED_HOST_SUFFIX || '.localhost';

  const webPort = process.env.PLAYWRIGHT_WEB_PORT || '3000';
  const schoolAHost = 'school-a.test.localhost';
  const schoolBHost = 'school-b.test.localhost';
  const schoolSuspendedHost = 'school-suspended.test.localhost';
  const sharedEmail = 'shared.admin@example.test';
  const passwordA = synthPassword('A');
  const passwordB = synthPassword('B');
  const passwordSuspended = synthPassword('S');
  const passwordTeacherA = synthPassword('TA');
  const teacherEmail = 'teacher.a@example.test';
  const passwordBursarA = synthPassword('BU');
  const bursarEmail = 'bursar.a@example.test';
  const passwordLibrarianA = synthPassword('LI');
  const librarianEmail = 'librarian.a@example.test';
  const passwordHealthA = synthPassword('HO');
  const healthEmail = 'health.a@example.test';
  const passwordParentA = synthPassword('PA');
  const parentEmail = 'parent.a@example.test';

  const env = await createTestEnv();
  try {
    // Remove leftover browser fixtures if any (createTestEnv already cleans %.test.localhost)
    const a = await env.provisioner.provision({
      displayName: 'Browser School A',
      slug: 'browser-school-a',
      primaryHost: schoolAHost,
    });
    const b = await env.provisioner.provision({
      displayName: 'Browser School B',
      slug: 'browser-school-b',
      primaryHost: schoolBHost,
    });
    const suspended = await env.provisioner.provision({
      displayName: 'Browser School Suspended',
      slug: 'browser-school-suspended',
      primaryHost: schoolSuspendedHost,
    });
    const encryptionKey =
      process.env.APP_ENCRYPTION_KEY ?? 'local_only_replace_with_32_byte_base64_key';

    const suspendedAdmin = await env.connections.withTenantClient(suspended, (client) =>
      createSchoolAccount(client, {
        email: sharedEmail,
        password: passwordSuspended,
        displayName: 'Admin Suspended',
        roleId: 'school_admin',
      }),
    );
    const mfaSuspended = await env.connections.withTenantClient(suspended, (client) =>
      activateMfaForTests(client, {
        accountId: suspendedAdmin.id,
        encryptionKey,
        emailLabel: sharedEmail,
      }),
    );
    await env.provisioner.suspend(suspended.id);

    const adminA = await env.connections.withTenantClient(a, (client) =>
      createSchoolAccount(client, {
        email: sharedEmail,
        password: passwordA,
        displayName: 'Admin A',
        roleId: 'school_admin',
      }),
    );
    const mfaA = await env.connections.withTenantClient(a, (client) =>
      activateMfaForTests(client, {
        accountId: adminA.id,
        encryptionKey,
        emailLabel: sharedEmail,
      }),
    );
    const teacherA = await env.connections.withTenantClient(a, (client) =>
      createSchoolAccount(client, {
        email: teacherEmail,
        password: passwordTeacherA,
        displayName: 'Teacher A',
        roleId: 'teacher',
      }),
    );
    const mfaTeacher = await env.connections.withTenantClient(a, (client) =>
      activateMfaForTests(client, {
        accountId: teacherA.id,
        encryptionKey,
        emailLabel: teacherEmail,
      }),
    );
    const bursarA = await env.connections.withTenantClient(a, (client) =>
      createSchoolAccount(client, {
        email: bursarEmail,
        password: passwordBursarA,
        displayName: 'Bursar A',
        roleId: 'bursar',
      }),
    );
    const mfaBursar = await env.connections.withTenantClient(a, (client) =>
      activateMfaForTests(client, {
        accountId: bursarA.id,
        encryptionKey,
        emailLabel: bursarEmail,
      }),
    );
    const librarianA = await env.connections.withTenantClient(a, (client) =>
      createSchoolAccount(client, {
        email: librarianEmail,
        password: passwordLibrarianA,
        displayName: 'Librarian A',
        roleId: 'librarian',
      }),
    );
    const mfaLibrarian = await env.connections.withTenantClient(a, (client) =>
      activateMfaForTests(client, {
        accountId: librarianA.id,
        encryptionKey,
        emailLabel: librarianEmail,
      }),
    );
    const healthA = await env.connections.withTenantClient(a, (client) =>
      createSchoolAccount(client, {
        email: healthEmail,
        password: passwordHealthA,
        displayName: 'Health Officer A',
        roleId: 'health_officer',
      }),
    );
    const mfaHealth = await env.connections.withTenantClient(a, (client) =>
      activateMfaForTests(client, {
        accountId: healthA.id,
        encryptionKey,
        emailLabel: healthEmail,
      }),
    );
    const parentA = await env.connections.withTenantClient(a, (client) =>
      createSchoolAccount(client, {
        email: parentEmail,
        password: passwordParentA,
        displayName: 'Parent A',
        roleId: 'parent',
      }),
    );
    const mfaParent = await env.connections.withTenantClient(a, (client) =>
      activateMfaForTests(client, {
        accountId: parentA.id,
        encryptionKey,
        emailLabel: parentEmail,
      }),
    );
    const adminB = await env.connections.withTenantClient(b, (client) =>
      createSchoolAccount(client, {
        email: sharedEmail,
        password: passwordB,
        displayName: 'Admin B',
        roleId: 'school_admin',
      }),
    );
    const mfaB = await env.connections.withTenantClient(b, (client) =>
      activateMfaForTests(client, {
        accountId: adminB.id,
        encryptionKey,
        emailLabel: sharedEmail,
      }),
    );

    mkdirSync(outDir, { recursive: true });
    const payload = {
      createdAt: new Date().toISOString(),
      webPort,
      sharedEmail,
      origins: [
        `http://${schoolAHost}:${webPort}`,
        `http://${schoolBHost}:${webPort}`,
        `http://${schoolSuspendedHost}:${webPort}`,
        `http://localhost:${webPort}`,
        `http://127.0.0.1:${webPort}`,
      ],
      schools: {
        a: {
          tenantId: a.id,
          host: schoolAHost,
          origin: `http://${schoolAHost}:${webPort}`,
          email: sharedEmail,
          password: passwordA,
          totpSecret: mfaA.secretBase32,
        },
        aTeacher: {
          tenantId: a.id,
          host: schoolAHost,
          origin: `http://${schoolAHost}:${webPort}`,
          email: teacherEmail,
          password: passwordTeacherA,
          totpSecret: mfaTeacher.secretBase32,
        },
        aBursar: {
          tenantId: a.id,
          host: schoolAHost,
          origin: `http://${schoolAHost}:${webPort}`,
          email: bursarEmail,
          password: passwordBursarA,
          totpSecret: mfaBursar.secretBase32,
        },
        aLibrarian: {
          tenantId: a.id,
          host: schoolAHost,
          origin: `http://${schoolAHost}:${webPort}`,
          email: librarianEmail,
          password: passwordLibrarianA,
          totpSecret: mfaLibrarian.secretBase32,
        },
        aHealthOfficer: {
          tenantId: a.id,
          host: schoolAHost,
          origin: `http://${schoolAHost}:${webPort}`,
          email: healthEmail,
          password: passwordHealthA,
          totpSecret: mfaHealth.secretBase32,
        },
        aParent: {
          tenantId: a.id,
          host: schoolAHost,
          origin: `http://${schoolAHost}:${webPort}`,
          email: parentEmail,
          password: passwordParentA,
          totpSecret: mfaParent.secretBase32,
        },
        b: {
          tenantId: b.id,
          host: schoolBHost,
          origin: `http://${schoolBHost}:${webPort}`,
          email: sharedEmail,
          password: passwordB,
          totpSecret: mfaB.secretBase32,
        },
        suspended: {
          tenantId: suspended.id,
          host: schoolSuspendedHost,
          origin: `http://${schoolSuspendedHost}:${webPort}`,
          email: sharedEmail,
          password: passwordSuspended,
          totpSecret: mfaSuspended.secretBase32,
        },
      },
    };
    writeFileSync(outFile, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
    // Do not print passwords
    console.log(
      JSON.stringify({
        ok: true,
        outFile,
        schools: { a: schoolAHost, b: schoolBHost, suspended: schoolSuspendedHost },
        tenantIds: { a: a.id, b: b.id, suspended: suspended.id },
      }),
    );
  } finally {
    // Keep DBs for the browser run; do not destroy here.
    await env.connections.closeAll();
    await env.controlPool.end();
  }
}

main().catch((err: unknown) => {
  console.error('browser-e2e provision FAILED:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
