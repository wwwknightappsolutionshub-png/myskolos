import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PLATFORM_MENU_GROUPS,
  countToolsByStatus,
  getPlatformMenuGroupByHref,
  platformNavPathIsActive,
} from './platform-control-centre.js';

test('catalog exposes 19 menu groups with unique routes', () => {
  assert.equal(PLATFORM_MENU_GROUPS.length, 19);
  const hrefs = PLATFORM_MENU_GROUPS.map((g) => g.href);
  assert.equal(new Set(hrefs).size, 19);
  assert.deepEqual(
    PLATFORM_MENU_GROUPS.map((g) => g.number),
    [1, 2, 3, 4, 5, 6, 7, 7.5, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18],
  );
  for (const g of PLATFORM_MENU_GROUPS) {
    assert.ok(g.navLabel.length > 0, g.id);
    assert.ok(g.tools.length > 0, g.id);
    for (const t of g.tools) {
      assert.ok(t.title.length > 0, `${g.id}/${t.id}`);
      if (t.status !== 'CONNECTED') {
        assert.ok(
          t.dependency || t.status === 'PARTIALLY_CONNECTED',
          `${g.id}/${t.id} should document dependency when not fully connected`,
        );
      }
    }
  }
});

test('path matching keeps overview exact and nested email under services', () => {
  assert.equal(getPlatformMenuGroupByHref('/platform')?.id, 'overview');
  assert.equal(getPlatformMenuGroupByHref('/platform/schools')?.id, 'schools');
  assert.equal(getPlatformMenuGroupByHref('/platform/email')?.id, 'services');
  assert.equal(getPlatformMenuGroupByHref('/platform/health')?.id, 'operations');
  assert.equal(getPlatformMenuGroupByHref('/platform/support-grants')?.id, 'grants');
  assert.equal(platformNavPathIsActive('/platform', '/platform', 'exact'), true);
  assert.equal(platformNavPathIsActive('/platform/schools', '/platform', 'exact'), false);
});

test('support grants group reports connected tools', () => {
  const grants = PLATFORM_MENU_GROUPS.find((g) => g.id === 'grants')!;
  const counts = countToolsByStatus(grants);
  assert.ok(counts.CONNECTED >= 4);
});

test('§6 build standard: maintenance windows and data-lifecycle export catalog match APIs', () => {
  const releases = PLATFORM_MENU_GROUPS.find((g) => g.id === 'releases')!;
  const windows = releases.tools.find((t) => t.id === 'windows');
  assert.equal(windows?.status, 'CONNECTED');
  assert.match(String(windows?.dependency ?? ''), /operations\/maintenance/);

  const lifecycle = PLATFORM_MENU_GROUPS.find((g) => g.id === 'data-lifecycle')!;
  const exportReq = lifecycle.tools.find((t) => t.id === 'export-requests');
  assert.equal(exportReq?.status, 'PARTIALLY_CONNECTED');
  assert.match(String(exportReq?.dependency ?? ''), /data-lifecycle/);
});

test('non-connected tools never claim empty success without dependency text', () => {
  for (const g of PLATFORM_MENU_GROUPS) {
    for (const t of g.tools) {
      if (t.status === 'NOT_CONNECTED' || t.status === 'RESTRICTED' || t.status === 'DEFERRED') {
        assert.ok(t.dependency && t.dependency.length > 8, `${g.id}/${t.id}`);
      }
    }
  }
});
