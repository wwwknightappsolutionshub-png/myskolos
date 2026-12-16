import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PLATFORM_MENU_GROUPS,
  PLATFORM_PRIMARY_TWELVE,
  PLATFORM_RAIL_SECTIONS,
  getPlatformRailSectionForGroup,
  isSecondaryPlatformNavGroup,
} from './platform-control-centre';

test('platform nav IA: twelve primary destinations', () => {
  assert.equal(PLATFORM_PRIMARY_TWELVE.length, 12);
  const ids = new Set(PLATFORM_PRIMARY_TWELVE.map((p) => p.groupId));
  assert.equal(ids.size, 12);
  for (const p of PLATFORM_PRIMARY_TWELVE) {
    assert.ok(
      PLATFORM_MENU_GROUPS.some((g) => g.id === p.groupId),
      `missing catalog group ${p.groupId}`,
    );
  }
});

test('platform nav IA: rail sections cover each primary exactly once', () => {
  const railIds = PLATFORM_RAIL_SECTIONS.flatMap((s) => s.groupIds);
  assert.equal(railIds.length, 12);
  assert.equal(new Set(railIds).size, 12);
  for (const p of PLATFORM_PRIMARY_TWELVE) {
    assert.ok(railIds.includes(p.groupId), `rail missing primary ${p.groupId}`);
  }
});

test('platform nav IA: secondary groups nest under a primary parent', () => {
  const secondary = PLATFORM_MENU_GROUPS.filter((g) => isSecondaryPlatformNavGroup(g.id));
  assert.ok(secondary.length >= 1);
  for (const g of secondary) {
    const section = getPlatformRailSectionForGroup(g.id);
    assert.ok(section, `secondary group ${g.id} has no rail parent`);
  }
});