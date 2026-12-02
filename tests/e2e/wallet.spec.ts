import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
const key = 'my-wallet:v1';
async function data(page: Page) { return page.evaluate(() => new Promise<any>((resolve, reject) => {
  const request = indexedDB.open('my-wallet', 1);
  request.onsuccess = () => { const db = request.result; const read = db.transaction('wallet').objectStore('wallet').get('current'); read.onsuccess = () => { db.close(); resolve(read.result); }; read.onerror = () => reject(read.error); };
  request.onerror = () => reject(request.error);
})); }
async function start(page: Page, demo = false) {
  await page.goto('/');
  await page.getByLabel('Main currency').selectOption('USD');
  if (!demo) await page.getByRole('button', { name: /Start fresh/ }).click();
  await page.getByRole('button', { name: 'Get started' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome to My Wallet' })).toHaveCount(0);
  await expect.poll(async () => (await data(page))?.settings.onboarded).toBe(true);
}
async function route(page: Page, path: string) { await page.goto('/#/' + path); }
async function addAccount(page: Page, name = 'Bank') {
  await route(page, 'accounts');
  await page.getByRole('button', { name: 'Add account', exact: true }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name', { exact: true }).fill(name);
  await dialog.getByLabel(/Starting balance/).fill('1000');
  await dialog.getByRole('button', { name: 'Add account', exact: true }).click();
  await expect(dialog).toHaveCount(0);
}
async function openTransaction(page: Page) {
  await route(page, 'transactions');
  await page.getByRole('button', { name: /Add transaction/ }).first().click();
  return page.getByRole('dialog');
}

test('fresh onboarding, accounts, expense edit/delete/undo, reload and CSV', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await start(page); await addAccount(page);
  let dialog = await openTransaction(page);
  await dialog.getByRole('textbox', { name: 'Amount', exact: true }).fill('12.34');
  await dialog.getByRole('button', { name: 'Groceries', exact: true }).click();
  await dialog.getByRole('combobox', { name: /^Account/ }).selectOption({ label: 'Bank' });
  await dialog.getByLabel('Note').fill('Regression groceries');
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => (await data(page)).transactions.length).toBe(1);
  await page.reload();
  await page.getByText('Regression groceries', { exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Amount', exact: true }).fill('15');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(async () => (await data(page)).transactions[0].amount).toBe(1500);
  await page.getByText('Regression groceries', { exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect.poll(async () => (await data(page)).transactions.length).toBe(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(async () => (await data(page)).transactions.length).toBe(1);
  await route(page, 'settings');
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'CSV', exact: true }).click();
  expect((await downloaded).suggestedFilename()).toMatch(/\.csv$/);
  expect(errors).toEqual([]);
});

test('all sample-data screens render and fit the viewport', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message));
  await start(page, true);
  for (const path of ['', 'transactions', 'accounts', 'budgets', 'goals', 'recurring', 'insights', 'templates', 'currencies', 'settings']) {
    await route(page, path);
    await expect(page.locator('main')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await expect(page.getByText('Change not saved.', { exact: true })).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

test('backup export, valid restore and malformed restore leave data intact', async ({ page }) => {
  await start(page, true); await route(page, 'settings');
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const download = await downloaded; const path = await download.path();
  expect(path).toBeTruthy();
  // Exporting records the backup time, both in the wallet and inside the file itself.
  await expect.poll(async () => (await data(page)).settings.lastBackupAt).toBeGreaterThan(0);
  const original = await data(page);
  expect(JSON.parse(readFileSync(path!, 'utf8')).settings.lastBackupAt).toBe(original.settings.lastBackupAt);
  await page.locator('input[type=file]').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...original, transactions: [{ ...original.transactions[0], amount: -1 }] })) });
  await expect(page.getByText('Restore this backup?', { exact: true })).toHaveCount(0);
  expect(await data(page)).toEqual(original);
  await page.locator('input[type=file]').setInputFiles(path!);
  await page.getByRole('button', { name: 'Replace my data', exact: true }).click();
  await expect(page.getByText('Backup restored', { exact: true })).toBeVisible();
  expect(await data(page)).toEqual(original);
});

test('corrupt saved data is never replaced and can be downloaded', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(k => localStorage.setItem(k, '{damaged wallet'), key);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Your saved wallet needs attention' })).toBeVisible();
  expect(await page.evaluate(k => localStorage.getItem(k), key)).toBe('{damaged wallet');
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download original data' }).click();
  expect((await downloaded).suggestedFilename()).toBe('wallet-recovery.json');
});

test('storage quota failure keeps the account form and saved wallet unchanged', async ({ page }) => {
  await start(page); await route(page, 'accounts');
  const before = await data(page);
  await page.evaluate(() => { IDBObjectStore.prototype.put = () => { throw new DOMException('Storage full', 'QuotaExceededError'); }; });
  await page.getByRole('button', { name: 'Add account', exact: true }).first().click();
  await page.getByRole('dialog').getByLabel('Name', { exact: true }).fill('Unsaved bank');
  await page.getByRole('dialog').getByRole('button', { name: 'Add account', exact: true }).click();
  await expect(page.getByText('Change not saved.', { exact: true })).toBeVisible();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await data(page)).toEqual(before);
});

test('simultaneous tabs retain independent account additions', async ({ page, context }) => {
  await start(page);
  const other = await context.newPage();
  await Promise.all([page.goto('/#/accounts'), other.goto('/#/accounts')]);
  for (const [p, name] of [[page, 'Tab A'], [other, 'Tab B']] as const) {
    await p.getByRole('button', { name: 'Add account', exact: true }).first().click();
    await p.getByRole('dialog').getByLabel('Name', { exact: true }).fill(name);
  }
  await Promise.all([page, other].map(p => p.getByRole('dialog').getByRole('button', { name: 'Add account', exact: true }).click()));
  await expect.poll(async () => (await data(page)).accounts.length).toBe(3);
  await expect.poll(async () => (await data(other)).accounts.length).toBe(3);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(other.getByRole('dialog')).toHaveCount(0);
});

test('stale account editor cannot overwrite a change from another tab', async ({ page, context }) => {
  await start(page); await addAccount(page);
  const other = await context.newPage(); await other.goto('/#/accounts');
  for (const p of [page, other]) {
    await p.getByRole('button').filter({ has: p.getByText('Bank', { exact: true }) }).first().click();
  }
  await page.getByRole('dialog').getByLabel('Name', { exact: true }).fill('First edit');
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(async () => (await data(page)).accounts[1].name).toBe('First edit');
  await other.getByRole('dialog').getByLabel('Name', { exact: true }).fill('Stale edit');
  await other.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click();
  await expect(other.getByText('Change not saved.', { exact: true })).toBeVisible();
  expect((await data(other)).accounts[1].name).toBe('First edit');
});

test('income, transfer and overdraft cancellation preserve balances', async ({ page }) => {
  await start(page); await addAccount(page);
  let dialog = await openTransaction(page);
  await dialog.getByRole('button', { name: 'Income', exact: true }).click();
  await dialog.getByRole('textbox', { name: 'Amount', exact: true }).fill('100');
  await dialog.getByRole('button', { name: 'Salary', exact: true }).click();
  await dialog.getByRole('combobox', { name: /^Account/ }).selectOption({ label: 'Cash' });
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  dialog = await openTransaction(page);
  await dialog.getByRole('button', { name: 'Transfer', exact: true }).click();
  await dialog.getByRole('textbox', { name: 'Amount', exact: true }).fill('25');
  await dialog.getByRole('combobox', { name: /^From account/ }).selectOption({ label: 'Cash' });
  await dialog.getByRole('combobox', { name: /^To account/ }).selectOption({ label: 'Bank' });
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect((await data(page)).transactions.map((t: any) => t.amount)).toEqual([10000, 2500]);
  dialog = await openTransaction(page);
  await dialog.getByRole('textbox', { name: 'Amount', exact: true }).fill('200');
  await dialog.getByRole('button', { name: 'Groceries', exact: true }).click();
  await dialog.getByRole('combobox', { name: /^Account/ }).selectOption({ label: 'Cash' });
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('dialog', { name: 'Overdraw Cash?' }).getByRole('button', { name: 'Cancel', exact: true }).click();
  expect((await data(page)).transactions.length).toBe(2);
  await expect(page.getByRole('dialog', { name: 'New transaction' })).toBeVisible();
});

test('budgets and goals can be created and contributions persist', async ({ page }) => {
  await start(page);
  await route(page, 'budgets');
  await page.getByRole('button', { name: 'New budget' }).first().click();
  let dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', { name: /^Category/ }).selectOption('groceries');
  await dialog.getByRole('textbox', { name: 'Amount', exact: true }).fill('200');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(async () => (await data(page)).budgets[0]?.amount).toBe(20000);
  await route(page, 'goals');
  await page.getByRole('button', { name: /New goal|Add goal/ }).first().click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('What are you saving for?').fill('Emergency');
  await dialog.getByRole('textbox', { name: 'Amount', exact: true }).fill('1000');
  await dialog.getByRole('button', { name: 'Create goal', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: 'Add money', exact: true }).first().click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox', { name: 'Amount', exact: true }).fill('100');
  await dialog.getByRole('button', { name: 'Add money', exact: true }).last().click();
  await expect.poll(async () => (await data(page)).goals[0]?.entries[0]?.amount).toBe(10000);
  await page.reload();
  expect((await data(page)).goals[0].target).toBe(100000);
});

test('recurring bill payment advances month-end once and undo restores it', async ({ page }) => {
  await start(page); await addAccount(page);
  await route(page, 'recurring');
  await page.getByRole('button', { name: /Add a bill/ }).first().click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name', { exact: true }).fill('Test rent');
  await dialog.getByRole('textbox', { name: 'Amount', exact: true }).fill('100');
  await dialog.getByRole('combobox', { name: /^Account/ }).selectOption({ label: 'Bank' });
  await dialog.getByLabel('Next due').fill('2026-01-31');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: /Pay|Mark paid/ }).first().click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Record payment', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => (await data(page)).recurring[0]?.nextDate).toBe('2026-02-28');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(async () => (await data(page)).transactions.length).toBe(0);
  expect((await data(page)).recurring[0].nextDate).toBe('2026-01-31');
});

test('skip, pause and delete on a bill can each be undone', async ({ page }) => {
  await start(page); await addAccount(page);
  await route(page, 'recurring');
  await page.getByRole('button', { name: /Add a bill/ }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name', { exact: true }).fill('Test rent');
  await dialog.getByRole('textbox', { name: 'Amount', exact: true }).fill('100');
  await dialog.getByRole('combobox', { name: /^Account/ }).selectOption({ label: 'Bank' });
  await dialog.getByLabel('Next due').fill('2026-01-31');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const original = (await data(page)).recurring[0];
  const menu = async (item: string) => {
    await page.getByRole('button', { name: 'More actions for Test rent' }).click();
    await page.getByRole('menuitem', { name: item }).click();
  };
  const undo = async () => {
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(async () => (await data(page)).recurring).toEqual([original]);
    await expect(page.getByRole('alert')).toHaveCount(0);
  };

  await menu('Skip this one');
  await expect.poll(async () => (await data(page)).recurring[0].nextDate).toBe('2026-02-28');
  await undo();

  await menu('Pause');
  await expect.poll(async () => (await data(page)).recurring[0].active).toBe(false);
  await undo();

  await menu('Delete');
  await expect.poll(async () => (await data(page)).recurring.length).toBe(0);
  await undo();
});

test('currency exchanges keep sent and received amounts and base changes work', async ({ page }) => {
  await start(page); await addAccount(page);
  await route(page, 'currencies');
  await page.getByRole('button', { name: 'Add currency', exact: true }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox').selectOption('EUR');
  await dialog.getByRole('textbox').first().fill('2');
  await dialog.getByRole('button', { name: 'Add currency', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await route(page, 'accounts');
  await page.getByRole('button', { name: 'Add account', exact: true }).first().click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name', { exact: true }).fill('Euro');
  await dialog.getByRole('combobox', { name: /^Currency/ }).selectOption('EUR');
  await dialog.getByRole('button', { name: 'Add account', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  dialog = await openTransaction(page);
  await dialog.getByRole('button', { name: 'Transfer', exact: true }).click();
  await dialog.getByRole('textbox', { name: 'Amount', exact: true }).first().fill('100');
  await dialog.getByRole('combobox', { name: /^From account/ }).selectOption({ label: 'Bank' });
  await dialog.getByRole('combobox', { name: /^To account/ }).selectOption({ label: 'Euro (EUR)' });
  await dialog.getByRole('textbox', { name: 'Amount', exact: true }).last().fill('48');
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect((await data(page)).transactions[0]).toMatchObject({ amount: 10000, toAmount: 4800 });
  await route(page, 'currencies');
  await page.getByRole('button', { name: 'Make base', exact: true }).click();
  await page.getByRole('button', { name: 'Switch to EUR', exact: true }).click();
  await expect.poll(async () => (await data(page)).settings.baseCurrency).toBe('EUR');
  expect((await data(page)).transactions[0]).toMatchObject({ amount: 10000, toAmount: 4800 });
});

test('fixed template posts once and can be undone', async ({ page }) => {
  await start(page); await addAccount(page); await route(page, 'templates');
  await page.getByRole('button', { name: 'New template', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name', { exact: true }).fill('Coffee');
  await dialog.getByRole('textbox', { name: 'Amount', exact: true }).fill('5');
  await dialog.getByRole('button', { name: 'Dining out', exact: true }).click();
  await dialog.getByRole('combobox', { name: /^Account/ }).selectOption({ label: 'Bank' });
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: 'Add now', exact: true }).click();
  await expect.poll(async () => (await data(page)).transactions.length).toBe(1);
  expect((await data(page)).transactions[0].amount).toBe(500);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(async () => (await data(page)).transactions.length).toBe(0);
});

test('privacy and theme persist; online rate errors do not change the wallet', async ({ page }) => {
  await start(page, true); await route(page, 'settings');
  await page.getByRole('switch', { name: 'Hide amounts', exact: true }).click();
  await page.getByRole('button', { name: 'Dark', exact: true }).click();
  await expect.poll(async () => (await data(page)).settings.theme).toBe('dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-privacy', 'on');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await route(page, 'currencies');
  const before = await data(page);
  await page.route('https://open.er-api.com/**', route => route.fulfill({ status: 503, body: 'Unavailable' }));
  await page.getByRole('button', { name: /Update rates/ }).click();
  await expect(page.getByText(/Couldn't update rates/)).toBeVisible();
  expect(await data(page)).toEqual(before);
});

test('legacy wallet migrates without modifying the original snapshot', async ({ page }) => {
  await start(page, true);
  const saved = await data(page);
  await page.evaluate(async ({ key, saved }) => {
    localStorage.setItem(key, JSON.stringify(saved));
    await new Promise<void>((resolve, reject) => { const request = indexedDB.deleteDatabase('my-wallet'); request.onsuccess = () => resolve(); request.onerror = () => reject(request.error); });
  }, { key, saved });
  await page.reload(); await route(page, 'settings');
  await page.getByRole('button', { name: 'Dark', exact: true }).click();
  await expect.poll(async () => (await data(page))?.settings.theme).toBe('dark');
  expect((await data(page)).transactions).toEqual(saved.transactions);
  expect(await page.evaluate(k => JSON.parse(localStorage.getItem(k)!), key)).toEqual(saved);
});
