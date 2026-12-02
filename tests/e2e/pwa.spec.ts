import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';

// Runs against the production build (port 4174). Service worker control is
// only reliable to automate in Chromium; WebKit uses the same code path.
test.use({ baseURL: 'http://127.0.0.1:4174' });
test.describe.configure({ mode: 'serial' });
test.skip(({ browserName }) => browserName !== 'chromium', 'service worker tests run in Chromium');

async function controlled(page: Page) {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  // The first visit installs the worker; the next load is served by it.
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
}

test('opens and keeps data with no network', async ({ page, context }) => {
  await controlled(page);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Welcome to My Wallet' })).toBeVisible();
  await page.getByRole('button', { name: /Start fresh/ }).click();
  await page.getByRole('button', { name: 'Get started' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome to My Wallet' })).toHaveCount(0);
  // Navigating to another screen and reloading still works offline, with the wallet intact.
  await page.goto('/#/accounts');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Accounts', exact: true })).toBeVisible();
  await expect(page.getByText('Cash', { exact: true }).first()).toBeVisible();
});

test('offers a new version and switches to it only when asked', async ({ page }) => {
  await controlled(page);
  const sw = 'dist/sw.js';
  const original = readFileSync(sw, 'utf8');
  try {
    // Any byte change to sw.js is a new deployment as far as the browser is concerned.
    appendFileSync(sw, `\n// test deployment ${Date.now()}\n`);
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())!.update());
    const banner = page.getByText('A new version of My Wallet is ready.');
    await expect(banner).toBeVisible();
    const before = await page.evaluate(() => navigator.serviceWorker.controller!.scriptURL);
    const reloaded = page.waitForEvent('load');
    await page.getByRole('button', { name: 'Reload', exact: true }).click();
    await reloaded;
    await expect(banner).toHaveCount(0);
    expect(await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toBe(before);
    expect(await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting)).toBe(false);
  } finally {
    writeFileSync(sw, original);
  }
});
