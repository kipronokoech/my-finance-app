import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';

// Production build, so the lazily loaded PDF.js chunk and its worker are what ships.
test.use({ baseURL: 'http://127.0.0.1:4174' });

const SAMPLE = 'test-results/sample-statement.pdf';
test.beforeAll(() => {
  execFileSync('node', ['scripts/make-sample-statement.mjs', SAMPLE]);
});

test('previews a password-protected M-PESA statement without saving it', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('/');
  await page.getByRole('button', { name: /Start fresh/ }).click();
  await page.getByRole('button', { name: 'Get started' }).click();
  await page.goto('/#/settings');
  await page.getByRole('link', { name: 'Preview' }).click();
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
  expect(errors).toEqual([]);
});
