import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createTestEnv, destroyTestEnv, type TestEnv } from './test-harness.js';
import { createSchoolAccount } from '../school-auth.js';
import { createCampus, listCampuses } from '../campuses.js';
import { getSchoolWorkspace, setSchoolWorkspaceCampus } from '../workspace-campus.js';
import { TenantAccessError } from '../errors.js';

let env: TestEnv;

before(async () => {
  env = await createTestEnv();
});

after(async () => {
  if (env) await destroyTestEnv(env);
});

test('workspace campus PATCH rejects another tenant’s exclusive campus id (DB boundary)', async () => {
  const stamp = Date.now();
  const schoolA = await env.provisioner.provision({
    displayName: 'Workspace Iso A',
    slug: `ws-iso-a-${stamp}`,
    primaryHost: `ws-iso-a-${stamp}.test.localhost`,
  });
  const schoolB = await env.provisioner.provision({
    displayName: 'Workspace Iso B',
    slug: `ws-iso-b-${stamp}`,
    primaryHost: `ws-iso-b-${stamp}.test.localhost`,
  });
  const password = 'Workspace-Iso-99!';
  const adminA = await env.connections.withTenantClient(schoolA, (client) =>
    createSchoolAccount(client, {
      email: `ws-iso-a-${stamp}@example.test`,
      password,
      displayName: 'Iso Admin A',
    }),
  );
  const adminB = await env.connections.withTenantClient(schoolB, (client) =>
    createSchoolAccount(client, {
      email: `ws-iso-b-${stamp}@example.test`,
      password,
      displayName: 'Iso Admin B',
    }),
  );

  const onlyA = await env.connections.withTenantClient(schoolA, (client) =>
    createCampus(client, adminA.id, {
      code: `WSISO${String(stamp).slice(-6)}`,
      name: `Iso branch ${stamp}`,
    }),
  );

  const bCampuses = await env.connections.withTenantClient(schoolB, (client) => listCampuses(client));
  assert.ok(!bCampuses.some((c) => c.id === onlyA.id), 'foreign campus id must not exist in tenant B');

  const beforeB = await env.connections.withTenantClient(schoolB, (client) =>
    getSchoolWorkspace(client, adminB.id, 'School B'),
  );

  await assert.rejects(
    () =>
      env.connections.withTenantClient(schoolB, (client) =>
        setSchoolWorkspaceCampus(client, adminB.id, onlyA.id),
      ),
    (err: unknown) => err instanceof TenantAccessError && err.code === 'CAMPUS_NOT_FOUND',
  );

  const afterB = await env.connections.withTenantClient(schoolB, (client) =>
    getSchoolWorkspace(client, adminB.id, 'School B'),
  );
  assert.equal(afterB.workspaceCampusId, beforeB.workspaceCampusId);
  assert.equal(afterB.workspaceCampusId, null);

  const afterA = await env.connections.withTenantClient(schoolA, (client) =>
    getSchoolWorkspace(client, adminA.id, 'School A'),
  );
  assert.ok(afterA.campuses.some((c) => c.id === onlyA.id));
});