import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';

// Production build, so the lazily loaded PDF.js chunk and its worker are what ships.
test.use({ baseURL: 'http://127.0.0.1:4174' });

const SAMPLE = 'test-results/sample-statement.pdf';
test.beforeAll(() => {
  execFileSync('node', ['scripts/make-sample-statement.mjs', SAMPLE]);
});

test('reads a password-protected M-PESA statement and imports it once', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('button', { name: /Start fresh/ }).click();
  await page.getByLabel('Main currency').selectOption('KES');
  await page.getByRole('button', { name: 'Get started' }).click();
  await page.goto('/#/settings');
  await page.getByRole('link', { name: 'Open' }).click();
  await expect(page.getByRole('heading', { name: 'M-PESA statement' })).toBeVisible();

  await page.getByLabel('Statement (PDF)').setInputFiles({ name: 'statement.pdf', mimeType: 'application/pdf', buffer: readFileSync(SAMPLE) });
  await expect(page.getByRole('alert')).toContainText('password-protected');
  await page.getByLabel('Password').fill('wrong');
  await page.getByRole('button', { name: 'Read statement' }).click();
  await expect(page.getByRole('alert')).toContainText('did not open');
  await page.getByLabel('Password').fill('1234');
  await page.getByRole('button', { name: 'Read statement' }).click();

  const checks = page.getByRole('region', { name: 'Checks' });
  await expect(checks).toContainText('121 lines read');
  await expect(checks).toContainText('The balance follows on every line');
  await expect(checks).toContainText("Totals match the statement's SUMMARY");
  await expect(checks).toContainText('Every line understood');
  await expect(page.getByLabel('Password')).toHaveCount(0);

  await page.getByRole('button', { name: 'Insights' }).click();
  const months = page.getByRole('region', { name: 'Month by month' });
  await expect(months.locator('.statement-grid tbody tr')).toHaveCount(2); // Oct, Nov
  await expect(page.getByRole('region', { name: 'Fees' })).toContainText('22 charges');
  await expect(page.getByRole('region', { name: 'Fuliza' })).toContainText('1 (1 repaid)');
  await expect(page.getByRole('region', { name: 'Balance and payday' })).toContainText('0 of 61');
  await expect(page.getByRole('region', { name: 'Spending by weekday' }).getByRole('row')).toHaveCount(7);

  await page.getByLabel('Filter by kind').selectOption({ label: 'Fees' });
  await expect(page.getByRole('listitem')).toHaveCount(22);
  await page.getByLabel('Search lines').fill('withdrawal');
  await expect(page.getByRole('listitem')).toHaveCount(2);
  await page.getByLabel('Search lines').fill('');
  await page.getByLabel('Filter by kind').selectOption({ label: 'All kinds' });

  // Import: new M-PESA, cash, unit trust and Fuliza accounts; the M-PESA balance ends where the statement does.
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  const card = page.getByRole('region', { name: 'Import' });
  await expect(card).toContainText('121 lines to add');
  await expect(card).toContainText('as the statement does');
  await page.getByLabel('Category for CORNER SHOP LTD').selectOption('groceries');
  await page.getByRole('checkbox').first().uncheck();
  await expect(card).toContainText('120 lines to add, 1 left out');
  await page.getByRole('checkbox').first().check();
  await card.getByRole('button', { name: 'Import 121 lines' }).click();
  await expect(card).toContainText('Everything in this statement is already in your wallet');
  await expect(page.locator('.toast').getByText('Imported 121 lines')).toBeVisible();

  await card.getByRole('link', { name: 'See them in Activity' }).click();
  await expect(page.getByText('122 transactions')).toBeVisible(); // a Fuliza repayment splits into repaid + charges
  await page.goto('/#/accounts');
  for (const name of ['M-PESA', 'Cash', 'Unit trust', 'Fuliza']) await expect(page.getByText(name, { exact: true }).first()).toBeVisible();

  // Reading the same statement again adds nothing.
  await page.goto('/#/mpesa');
  await page.getByLabel('Statement (PDF)').setInputFiles({ name: 'statement.pdf', mimeType: 'application/pdf', buffer: readFileSync(SAMPLE) });
  await page.getByLabel('Password').fill('1234');
  await page.getByRole('button', { name: 'Read statement' }).click();
  await expect(page.getByRole('region', { name: 'Import' })).toContainText('Everything in this statement is already in your wallet');
  expect(errors).toEqual([]);
});

test('imports into a wallet with another main currency, and undo removes the import and its accounts', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Start fresh/ }).click();
  await page.getByLabel('Main currency').selectOption('USD');
  await page.getByRole('button', { name: 'Get started' }).click();
  await page.goto('/#/mpesa');
  await page.getByLabel('Statement (PDF)').setInputFiles({ name: 'statement.pdf', mimeType: 'application/pdf', buffer: readFileSync(SAMPLE) });
  await page.getByLabel('Password').fill('1234');
  await page.getByRole('button', { name: 'Read statement' }).click();
  const card = page.getByRole('region', { name: 'Import' });
  await expect(card).toContainText('Add KES on the Currencies page');
  await card.getByRole('link', { name: 'Currencies' }).click();
  await page.getByRole('button', { name: 'Add currency', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox').selectOption('KES');
  await dialog.getByRole('textbox').first().fill('0.0077');
  await dialog.getByRole('button', { name: 'Add currency', exact: true }).click();
  await page.goto('/#/mpesa');
  await page.getByLabel('Statement (PDF)').setInputFiles({ name: 'statement.pdf', mimeType: 'application/pdf', buffer: readFileSync(SAMPLE) });
  await page.getByLabel('Password').fill('1234');
  await page.getByRole('button', { name: 'Read statement' }).click();
  await card.getByRole('button', { name: 'Import 121 lines' }).click();
  await expect(card).toContainText('Imported 121 lines');
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await expect(card).toContainText('121 lines to add');
  await page.goto('/#/accounts');
  await expect(page.getByText('M-PESA', { exact: true })).toHaveCount(0);
  const saved = await page.evaluate(() => new Promise<{ accounts: unknown[]; transactions: unknown[] }>((resolve) => {
    const open = indexedDB.open('my-wallet');
    open.onsuccess = () => { const q = open.result.transaction('wallet').objectStore('wallet').get('current'); q.onsuccess = () => resolve(q.result); };
  }));
  expect([saved.accounts.length, saved.transactions.length]).toEqual([1, 0]);
});
