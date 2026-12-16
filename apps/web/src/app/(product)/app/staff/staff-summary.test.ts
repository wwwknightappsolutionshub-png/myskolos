import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { staffDirectorySummary } from './staff-summary';

describe('staff directory summary', () => {
  it('counts the statuses the directory already stores', () => {
    const summary = staffDirectorySummary([
      { status: 'active', roleId: 'teacher' },
      { status: 'active', roleId: 'bursar' },
      { status: 'invited', roleId: 'teacher' },
      { status: 'inactive', roleId: 'librarian' },
      { status: 'suspended', roleId: 'teacher' },
      { status: 'hr_only', roleId: 'teacher' },
    ]);
    assert.equal(summary.total, 6);
    assert.equal(summary.active, 2);
    assert.equal(summary.invited, 1);
    assert.equal(summary.inactive, 1);
    assert.equal(summary.suspended, 1);
    assert.equal(summary.hrOnly, 1);
    assert.equal(summary.teaching, 3);
    assert.equal(summary.nonTeaching, 2);
  });
});
