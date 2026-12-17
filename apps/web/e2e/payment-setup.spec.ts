import http from 'node:http';
import { test, expect } from '@playwright/test';
import { loopbackRequest, apiLogin, loadCreds } from './helpers';
import {
  platformApiLogin,
  seedPlatformAdminWithMfa,
  type LocalAcceptanceCreds,
} from './platform-helpers';

test.describe.configure({ mode: 'serial' });

function harnessPlatformCreds(): LocalAcceptanceCreds {
  const webPort = process.env.PLAYWRIGHT_WEB_PORT ?? '3000';
  const api =
    process.env.API_INTERNAL_URL ||
    `http://127.0.0.1:${process.env.PLAYWRIGHT_API_PORT ?? '4000'}`;
  return {
    apiBaseUrl: api,
    frontendUrls: { platform: `http://localhost:${webPort}` },
    accounts: {
      platformAdmin: {
        email: '',
        password: '',
        totpSecret: '',
        loginUrl: `http://localhost:${webPort}/engine/welcome`,
      },
      schoolAAdmin: { tenantId: '', host: '' },
      schoolBAdmin: { tenantId: '', host: '' },
    },
  };
}

test('owner submits payment setup; dashboard kicker connects; platform can act', async ({
  browser,
}) => {
  const stamp = String(Date.now()).slice(-8);
  const school = loadCreds().schools.a;
  const session = await apiLogin(school);

  const getBefore = await loopbackRequest(school, 'GET', '/api/v1/school/payment-setup', {
    headers: { Cookie: session.cookie },
  });
  expect(getBefore.status).toBe(200);
  const beforeBody = JSON.parse(getBefore.body) as {
    setup: { gatewayStatus?: string; acceptOnlinePayments?: boolean };
  };
  expect(beforeBody.setup.acceptOnlinePayments).toBe(false);
  expect(beforeBody.setup.gatewayStatus).toBe('not_configured');

  const bank = await loopbackRequest(school, 'PUT', '/api/v1/school/payment-setup/bank', {
    headers: {
      Cookie: session.cookie,
      'x-csrf-token': session.csrf,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      bankName: 'Zenith Bank',
      accountName: `Accept A ${stamp}`,
      accountNumber: '0123456789',
      showToParents: false,
    }),
  });
  expect(bank.status).toBe(200);

  const req = await loopbackRequest(school, 'POST', '/api/v1/school/payment-setup/request', {
    headers: {
      Cookie: session.cookie,
      'x-csrf-token': session.csrf,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      bankName: 'Zenith Bank',
      accountName: `Accept A ${stamp}`,
      accountNumber: '0123456789',
      showToParents: false,
      businessName: `Accept A ${stamp}`,
      requestBank: 'GTBank',
      requestAccountNumber: '0123456789',
      requestAccountName: `Accept A ${stamp}`,
      financeContact: 'School Owner',
      contactEmail: school.email,
      contactPhone: '08123456789',
    }),
  });
  expect(req.status).toBe(200);
  const submitted = JSON.parse(req.body) as {
    setup: {
      connected: boolean;
      connectionLabel: string;
      gatewayStatus?: string;
      acceptOnlinePayments?: boolean;
      onlinePaymentsLabel?: string;
    };
    notifications: { email: string; whatsapp: string };
  };
  expect(submitted.setup.connected).toBe(true);
  expect(submitted.setup.connectionLabel).toBe('Bank request submitted. Card payments are not live.');
  expect(submitted.setup.acceptOnlinePayments).toBe(false);
  expect(submitted.setup.gatewayStatus).toBe('not_configured');
  expect(String(submitted.setup.onlinePaymentsLabel ?? '')).toMatch(/Coming soon/i);
  expect(submitted.notifications.email).toMatch(/outbox|smtp_sent|skipped/);
  expect(submitted.notifications.whatsapp).toMatch(/outbox|skipped/);

  const stillDeferred = await loopbackRequest(school, 'GET', '/api/v1/billing/paystack/setup');
  expect(stillDeferred.status).toBe(404);

  const ctx = await browser.newContext();
  await ctx.addCookies(
    session.cookie
      .split('; ')
      .map((pair) => pair.trim())
      .filter((pair) => pair.includes('='))
      .map((pair) => {
        const eq = pair.indexOf('=');
        return {
          name: pair.slice(0, eq),
          value: pair.slice(eq + 1),
          domain: school.host,
          path: '/',
        };
      }),
  );
  const page = await ctx.newPage();
  await page.goto(`${school.origin}/app/fees`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Bank request submitted. Card payments are not live.')).toBeVisible({
    timeout: 20_000,
  });
  await page.goto(`${school.origin}/app/payments`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Bank transfer details' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Request Paystack setup' })).toBeVisible();
  await ctx.close();

  const platformCreds = harnessPlatformCreds();
  const platformAccount = await seedPlatformAdminWithMfa(
    platformCreds,
    `pw.paysetup.${stamp}@local-accept.test`,
    'Pw-PaySetup-Fixture-9xK2mQp!7',
  );
  const platform = await platformApiLogin(platformCreds, platformAccount);
  const listed = await new Promise<{ status: number; body: string }>((resolve, reject) => {
    const base = new URL(platformCreds.apiBaseUrl);
    const reqHttp = http.request(
      {
        hostname: base.hostname,
        port: Number(base.port || 4000),
        path: '/api/v1/platform/cc/payment-setup-requests',
        method: 'GET',
        headers: {
          Host: `${base.hostname}:${base.port || 4000}`,
          Origin: platformCreds.frontendUrls.platform,
          Cookie: platform.cookies,
          Accept: 'application/json',
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () =>
          resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }),
        );
      },
    );
    reqHttp.on('error', reject);
    reqHttp.end();
  });
  expect(listed.status).toBe(200);
  const listBody = JSON.parse(listed.body) as {
    requests: Array<{ tenantId: string; status: string; id: string }>;
  };
  const mine = listBody.requests.find((r) => r.tenantId === school.tenantId);
  expect(mine).toBeTruthy();
  expect(mine?.status).toBe('submitted');

  const acted = await new Promise<{ status: number; body: string }>((resolve, reject) => {
    const base = new URL(platformCreds.apiBaseUrl);
    const payload = JSON.stringify({
      status: 'acknowledged',
      operatorNotes: `e2e ${stamp}`,
    });
    const reqHttp = http.request(
      {
        hostname: base.hostname,
        port: Number(base.port || 4000),
        path: `/api/v1/platform/cc/payment-setup-requests/${mine!.id}/act`,
        method: 'POST',
        headers: {
          Host: `${base.hostname}:${base.port || 4000}`,
          Origin: platformCreds.frontendUrls.platform,
          Cookie: platform.cookies,
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'x-csrf-token': platform.csrfToken,
          'Content-Length': Buffer.byteLength(payload),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () =>
          resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }),
        );
      },
    );
    reqHttp.on('error', reject);
    reqHttp.write(payload);
    reqHttp.end();
  });
  expect(acted.status).toBe(200);
  expect(JSON.parse(acted.body).request.status).toBe('acknowledged');
});
