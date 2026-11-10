import assert from 'node:assert/strict';
import { test } from 'node:test';
import { teacherHasActiveFormClass } from '../school-dashboard.js';

test('teacherHasActiveFormClass is true only with active assignment', () => {
  assert.equal(teacherHasActiveFormClass({ formClassAssignments: [] }), false);
  assert.equal(
    teacherHasActiveFormClass({
      formClassAssignments: [
        {
          id: '1',
          classGroupId: 'c',
          className: 'JSS1A',
          academicYearId: 'y',
          academicYearName: '2026',
          status: 'ended',
        },
      ],
    }),
    false,
  );
  assert.equal(
    teacherHasActiveFormClass({
      formClassAssignments: [
        {
          id: '1',
          classGroupId: 'c',
          className: 'JSS1A',
          academicYearId: 'y',
          academicYearName: '2026',
          status: 'active',
        },
      ],
    }),
    true,
  );
});
