import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { iconForHref } from './destination-icon';

describe('iconForHref', () => {
  it('maps common school routes to original line icons', () => {
    assert.equal(iconForHref('/app/attendance'), 'attendance');
    assert.equal(iconForHref('/app/fees'), 'fees');
    assert.equal(iconForHref('/app/account'), 'shield');
    assert.equal(iconForHref('/app/messages'), 'chat');
    assert.equal(iconForHref('/app/family/transport?studentId=abc'), 'vehicle');
    assert.equal(iconForHref('/app/unknown-place'), 'layers');
  });
});
