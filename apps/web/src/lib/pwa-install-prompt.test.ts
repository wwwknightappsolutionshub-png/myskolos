import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import {
  pwaInstallDialogBody,
  pwaInstallPromptSurface,
  pwaLooksLikeIos,
  pwaShouldAutoPrompt,
} from './pwa-install-prompt';

describe('pwa install prompt gates', () => {
  it('only auto-opens on the public home, school login, and post-login /app', () => {
    assert.equal(pwaInstallPromptSurface('/'), true);
    assert.equal(pwaInstallPromptSurface('/welcome'), true);
    assert.equal(pwaInstallPromptSurface('/welcome/'), true);
    assert.equal(pwaInstallPromptSurface('/app'), true);
    assert.equal(pwaInstallPromptSurface('/app/'), true);
    assert.equal(pwaInstallPromptSurface('/app/fees'), false);
    assert.equal(pwaInstallPromptSurface('/engine/welcome'), false);
    assert.equal(pwaInstallPromptSurface('/wheretogo'), false);
  });

  it('never auto-opens when already installed, dismissed, automated, or insecure', () => {
    const base = {
      pathname: '/',
      dismissedThisSession: false,
      standalone: false,
      automatedBrowser: false,
      secureContext: true,
    };
    assert.equal(pwaShouldAutoPrompt(base), true);
    assert.equal(pwaShouldAutoPrompt({ ...base, standalone: true }), false);
    assert.equal(pwaShouldAutoPrompt({ ...base, dismissedThisSession: true }), false);
    assert.equal(pwaShouldAutoPrompt({ ...base, automatedBrowser: true }), false);
    assert.equal(pwaShouldAutoPrompt({ ...base, secureContext: false }), false);
  });

  it('shows Install now beside Not now and wires beforeinstallprompt prompt()', () => {
    const src = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), '../components/pwa/PwaInstallPrompt.tsx'),
      'utf8',
    );
    assert.match(src, /Install now/);
    assert.match(src, /Not now/);
    assert.match(src, /pwaInstallDialogBody/);
    assert.match(src, /event\.prompt\(\)/);
    assert.doesNotMatch(src, /Add a home-screen icon for quicker return visits/);
  });

  it('uses school vs marketing install copy from manifest audience', () => {
    assert.match(pwaInstallDialogBody('school'), /school app/);
    assert.match(pwaInstallDialogBody('marketing'), /public site/);
  });

  it('detects iOS Safari-style devices for Add to Home Screen copy', () => {
    assert.equal(pwaLooksLikeIos('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)', 5), true);
    assert.equal(pwaLooksLikeIos('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5), true);
    assert.equal(pwaLooksLikeIos('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 0), false);
  });
});
