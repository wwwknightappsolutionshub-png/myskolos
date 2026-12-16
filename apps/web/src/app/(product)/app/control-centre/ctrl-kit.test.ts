import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const dir = dirname(fileURLToPath(import.meta.url));

test('Control Centre uses a centred setup-like frame', () => {
  const kit = readFileSync(join(dir, 'ctrl-kit.tsx'), 'utf8');
  assert.match(kit, /export function CtrlPage/);
  assert.match(kit, /ms-ctrl-frame/);
  const details = readFileSync(join(dir, 'school-details', 'school-details-client.tsx'), 'utf8');
  assert.match(details, /<CtrlPage /);
  assert.doesNotMatch(details, /className="ms-ctrl ms-ccpg"/);
});

test('Weekly parent updates page is the factual Monday digest, not the AI lock screen', () => {
  const weekly = readFileSync(join(dir, 'weekly-updates', 'weekly-updates-client.tsx'), 'utf8');
  assert.match(weekly, /Send weekly updates/);
  assert.match(weekly, /Nothing sent yet/);
  assert.match(weekly, /Refresh/);
  assert.match(weekly, /attendance and scores only/);
  assert.doesNotMatch(weekly, /AI for this school/);
  const security = readFileSync(join(dir, 'security', 'page.tsx'), 'utf8');
  assert.match(security, /Authenticator is on/);
  const home = readFileSync(join(dir, 'settings-catalogue.ts'), 'utf8');
  assert.match(home, /\/app\/control-centre\/security/);
  assert.doesNotMatch(home, /\/app\/security\/mfa/);
  assert.doesNotMatch(home, /href: '[^']*restore/);
});

test('Control Centre child pages use the split Users-style header', () => {
  const kit = readFileSync(join(dir, 'ctrl-kit.tsx'), 'utf8');
  assert.match(kit, /DashHero/);
  assert.match(kit, /kicker="Settings"/);
  assert.match(kit, /export function CtrlFlash/);
  const users = readFileSync(join(dir, 'users', 'users-client.tsx'), 'utf8');
  assert.match(users, /\+ Add Staff/);
  assert.match(users, /Congratulations, member is created/);
  assert.doesNotMatch(users, /Password-setup link/);
  assert.doesNotMatch(users, /email is off/);
  const css = readFileSync(join(dir, '../../dash.css'), 'utf8');
  assert.match(css, /ms-ctrl-head-split[\s\S]*justify-content: space-between/);
});
