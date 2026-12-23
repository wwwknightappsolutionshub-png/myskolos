import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MARKETING_CMS_ADMIN_PATH, marketingCmsAdminPath } from './marketing-cms-admin-path.js';

test('marketing CMS admin path is obscured', () => {
  assert.equal(MARKETING_CMS_ADMIN_PATH, '/wheretogo');
  assert.equal(marketingCmsAdminPath(), '/wheretogo');
  assert.equal(marketingCmsAdminPath('/login'), '/wheretogo/login');
});