import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { TenantAccessError } from '../errors.js';
import { namesFromDisplayName, resolveBehaviourPointsForRecord } from '../school-control.js';

describe('own profile names', () => {
  it('splits a display name without inventing extra people', () => {
    assert.deepEqual(namesFromDisplayName('Ada Okonkwo'), {
      givenName: 'Ada',
      familyName: 'Okonkwo',
    });
    assert.deepEqual(namesFromDisplayName('Admin'), {
      givenName: 'Admin',
      familyName: 'Staff',
    });
  });
});

describe('behaviour point categories', () => {
  const praise = {
    id: '11111111-1111-4111-8111-111111111111',
    kind: 'commendation' as const,
    name: 'Helpful',
    points: 2,
  };

  it('ignores categories when points are off', () => {
    assert.deepEqual(
      resolveBehaviourPointsForRecord({
        enabled: false,
        recordKind: 'commendation',
        category: praise,
      }),
      { categoryId: null, points: null, categoryName: null },
    );
  });

  it('requires a matching category when points are on', () => {
    assert.deepEqual(
      resolveBehaviourPointsForRecord({
        enabled: true,
        recordKind: 'commendation',
        category: praise,
      }),
      { categoryId: praise.id, points: 2, categoryName: 'Helpful' },
    );
    assert.throws(
      () =>
        resolveBehaviourPointsForRecord({
          enabled: true,
          recordKind: 'commendation',
          category: null,
        }),
      (err: unknown) => err instanceof TenantAccessError && err.code === 'BEHAVIOUR_CATEGORY',
    );
    assert.throws(
      () =>
        resolveBehaviourPointsForRecord({
          enabled: true,
          recordKind: 'concern',
          category: praise,
        }),
      (err: unknown) => err instanceof TenantAccessError && err.code === 'BEHAVIOUR_CATEGORY',
    );
  });
});
