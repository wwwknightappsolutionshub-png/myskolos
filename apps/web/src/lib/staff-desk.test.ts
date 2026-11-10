import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isStorekeeperDesk, storekeeperOffFacility } from './staff-desk';

describe('storekeeper desk', () => {
  it('treats a storekeeper-only account as the store desk', () => {
    assert.equal(isStorekeeperDesk(['storekeeper']), true);
    assert.equal(isStorekeeperDesk(['storekeeper', 'school_admin']), false);
    assert.equal(isStorekeeperDesk(['teacher']), false);
  });

  it('keeps Transport, Hostels, Boarders, Library and Medics off storekeeper', () => {
    assert.equal(storekeeperOffFacility(['storekeeper']), true);
    assert.equal(storekeeperOffFacility(['storekeeper', 'school_admin']), false);
    assert.equal(storekeeperOffFacility(['house_master']), false);
  });
});
