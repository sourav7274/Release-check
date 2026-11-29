const { test, expect } = require('@playwright/test');
const { randomUUID } = require('node:crypto');

test('create, open, update steps and notes, refresh, and delete on desktop/mobile', async ({ page }) => {
  const name = `E2E ${randomUUID()}`;
  await page.goto('/');
  await page.getByRole('button', { name: 'New release' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByLabel('Release Name').fill(name);
  await page.getByLabel('Due date and time').fill('2026-12-20T18:30');
  await page.getByLabel('Additional Info', { exact: true }).fill('E2E initial notes');
  await page.getByRole('button', { name: 'Create Release', exact: true }).click();
  await expect(page.getByText(name, { exact: true }).last()).toBeVisible();
  await expect(page.getByText('Planned', { exact: true })).toBeVisible();
  const checkboxes = page.getByRole('checkbox');
  await checkboxes.first().check();
  await expect(page.getByText('Ongoing', { exact: true })).toBeVisible();
  for (let i = 1; i < 7; i++) { await expect(checkboxes.nth(i)).toBeEnabled(); await checkboxes.nth(i).check(); }
  await expect(page.getByText('Done', { exact: true })).toBeVisible();
  await checkboxes.first().uncheck();
  await expect(page.getByText('Ongoing', { exact: true })).toBeVisible();
  await page.getByLabel('Additional remarks / tasks').fill('E2E updated notes');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Notes saved.' })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Additional remarks / tasks')).toHaveValue('E2E updated notes');
  await expect(checkboxes.first()).not.toBeChecked();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete Release', exact: true }).click();
  await expect(page.getByRole('button', { name: 'New release' })).toBeVisible();
  await expect(page.getByRole('link', { name, exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('modal supports escape and returns focus; failed mutation preserves form input', async ({ page }) => {
  await page.goto('/');
  const open = page.getByRole('button', { name: 'New release' });
  await open.click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(open).toBeFocused();
  await open.click();
  await page.getByLabel('Release Name').fill('Retain my input');
  await page.getByLabel('Due date and time').fill('2026-12-20T18:30');
  await page.route('**/api/graphql', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ errors: [{ message: 'Test database unavailable. Try again.' }] }) }));
  await page.getByRole('button', { name: 'Create Release', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Test database unavailable');
  await expect(page.getByLabel('Release Name')).toHaveValue('Retain my input');
  const dialog = await page.getByRole('dialog').boundingBox();
  expect(dialog.x).toBeGreaterThanOrEqual(0);
  expect(dialog.x + dialog.width).toBeLessThanOrEqual(page.viewportSize().width);
});
