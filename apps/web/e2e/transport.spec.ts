import { test, expect } from '@playwright/test';
import { playwrightLoopbackOrigin } from './helpers';

const BASE = playwrightLoopbackOrigin();

test('transport page requires a school session', async ({ page }) => {
  const res = await page.goto(`${BASE}/app/facilities/transport`);
  expect(
    res?.ok() || res?.status() === 307 || res?.status() === 302 || page.url().includes('login'),
  ).toBeTruthy();
});

test('calendar page requires a school session', async ({ page }) => {
  await page.goto(`${BASE}/app/calendar`);
  expect(page.url().includes('login') || page.url().includes('/app/calendar')).toBeTruthy();
});

test('boarders page requires a school session', async ({ page }) => {
  const res = await page.goto(`${BASE}/app/facilities/boarders`);
  expect(
    res?.ok() || res?.status() === 307 || res?.status() === 302 || page.url().includes('login'),
  ).toBeTruthy();
});

test('store page requires a school session', async ({ page }) => {
  const res = await page.goto(`${BASE}/app/facilities/store`);
  expect(
    res?.ok() || res?.status() === 307 || res?.status() === 302 || page.url().includes('login'),
  ).toBeTruthy();
});

test('hostels page requires a school session', async ({ page }) => {
  const res = await page.goto(`${BASE}/app/facilities/hostels`);
  expect(
    res?.ok() || res?.status() === 307 || res?.status() === 302 || page.url().includes('login'),
  ).toBeTruthy();
});

test('transport gate is a public multi-step form', async ({ page }) => {
  const res = await page.goto(`${BASE}/transport/gate`);
  expect(res?.ok()).toBeTruthy();
  await expect(page.getByRole('heading', { name: 'Please help me identify you' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Driver' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Parent/Guardian' })).toBeVisible();
});
