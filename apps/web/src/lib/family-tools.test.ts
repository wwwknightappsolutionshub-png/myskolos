import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  FAMILY_TOOL_PAGES,
  FAMILY_TOOL_SLUGS,
  familyToolPage,
  relatedFamilyToolPages,
} from './family-tools';

describe('FAMILY_TOOL_PAGES', () => {
  it('lists each tool slug once with a Family menu page', () => {
    assert.equal(FAMILY_TOOL_PAGES.length, FAMILY_TOOL_SLUGS.length);
    assert.deepEqual(
      FAMILY_TOOL_PAGES.map((row) => row.slug),
      [...FAMILY_TOOL_SLUGS],
    );
  });

  it('pairs related modules for timetable, attendance, bills, and homework', () => {
    assert.deepEqual(
      relatedFamilyToolPages('timetable').map((row) => row.slug),
      ['calendar'],
    );
    assert.deepEqual(
      relatedFamilyToolPages('attendance').map((row) => row.slug),
      [],
    );
    assert.deepEqual(
      relatedFamilyToolPages('bills').map((row) => row.slug),
      ['uniform'],
    );
    assert.deepEqual(
      relatedFamilyToolPages('homework').map((row) => row.slug),
      ['learning'],
    );
    assert.equal(familyToolPage('not-a-tool'), null);
  });
});
