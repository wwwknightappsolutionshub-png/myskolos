import { expect, test } from '@playwright/test';
import { loadCreds, loopbackRequest, playwrightLoopbackOrigin } from './helpers';

function pwaSchools(): {
  a: { host: string; origin: string };
  b: { host: string; origin: string };
} {
  if (process.env.PLAYWRIGHT_CREDENTIALS_FILE) {
    const creds = loadCreds();
    return {
      a: { host: creds.schools.a.host, origin: creds.schools.a.origin },
      b: { host: creds.schools.b.host, origin: creds.schools.b.origin },
    };
  }
  const port = new URL(playwrightLoopbackOrigin()).port || '3000';
  return {
    a: { host: 'accept-a.lab.localhost', origin: `http://accept-a.lab.localhost:${port}` },
    b: { host: 'accept-b.lab.localhost', origin: `http://accept-b.lab.localhost:${port}` },
  };
}

const schoolA = pwaSchools().a;
const schoolB = pwaSchools().b;

test.describe('Slice 3 PWA — host-scoped manifest, fail-closed worker', () => {
  test('school A and school B manifests use different ids and start URLs', async () => {
    const a = await loopbackRequest(schoolA, 'GET', '/manifest.webmanifest');
    const b = await loopbackRequest(schoolB, 'GET', '/manifest.webmanifest');
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    const manA = JSON.parse(a.body) as { id: string; start_url: string; scope: string };
    const manB = JSON.parse(b.body) as { id: string; start_url: string; scope: string };
    expect(manA.id).toBe(`${schoolA.origin}/`);
    expect(manB.id).toBe(`${schoolB.origin}/`);
    expect(manA.start_url).toBe(`${schoolA.origin}/login`);
    expect(manB.start_url).toBe(`${schoolB.origin}/login`);
    expect(manA.start_url).not.toBe(manB.start_url);
    expect(manA.scope).toBe(`${schoolA.origin}/`);
  });

  test('service worker source never caches /app or /api', async () => {
    const res = await loopbackRequest(schoolA, 'GET', '/sw.js');
    expect(res.status).toBe(200);
    expect(res.headers['content-type'] ?? '').toMatch(/javascript/);
    expect(res.headers['service-worker-allowed']).toBe('/');
    expect(res.body).toContain('/app/');
    expect(res.body).toContain('/api/');
    expect(res.body).toContain('neverCache');
    expect(res.body).not.toContain('localStorage');
  });

  test('offline page does not mention pupil or fee records as stored', async ({ browser }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto(`${schoolA.origin}/offline`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: /not stored on this device/i })).toBeVisible();
    await expect(page.getByText(/Reconnect/i)).toBeVisible();
    await ctx.close();
  });

  test('icons exist as PNG marks (logo artwork still OD-20 OPEN)', async () => {
    const icon = await loopbackRequest(schoolA, 'GET', '/pwa/icon-192.png');
    expect(icon.status).toBe(200);
    expect(icon.body.length).toBeGreaterThan(80);
  });
});
