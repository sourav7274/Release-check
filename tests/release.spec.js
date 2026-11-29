const { test, expect } = require('@playwright/test');
const { randomUUID } = require('node:crypto');

test('create, open, update steps and notes, refresh, and delete on desktop/mobile', async ({ page }) => {
  const name = `E2E ${randomUUID()}`;
  // Latest-first with a far-future date keeps the new row on page one regardless of existing data.
  await page.goto('/?sort=DATE_DESC');
  await page.getByRole('button', { name: 'New release' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByLabel('Release Name').fill(name);
  await page.getByLabel('Due date and time').fill('2099-12-20T18:30');
  await page.getByLabel('Additional Info', { exact: true }).fill('E2E initial notes');
  await page.getByRole('button', { name: 'Create Release', exact: true }).click();
  // Creating stays on the list (no panel), confirms with a toast and shows the new row.
  const panel = page.getByRole('complementary', { name: 'Release details' });
  await expect(page.getByRole('status').filter({ hasText: 'created.' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(panel).toHaveCount(0);
  await expect(page).not.toHaveURL(/\/releases\//);
  await page.getByRole('link', { name, exact: true }).click();
  // Opens in the side panel; the list stays on screen next to it.
  await expect(panel.getByRole('heading', { name })).toBeVisible();
  await expect(page).toHaveURL(/\/releases\//);
  await expect(panel.getByText('Planned', { exact: true })).toBeVisible();
  const checkboxes = panel.getByRole('checkbox');
  await checkboxes.first().check();
  await expect(panel.getByText('Ongoing', { exact: true })).toBeVisible();
  for (let i = 1; i < 7; i++) { await expect(checkboxes.nth(i)).toBeEnabled(); await checkboxes.nth(i).check(); }
  await expect(panel.getByText('Done', { exact: true })).toBeVisible();
  // The list row badge follows the panel while it is open.
  await expect(page.getByRole('row', { name: new RegExp(name) }).getByText('Done', { exact: true })).toBeVisible();
  await checkboxes.first().uncheck();
  await expect(panel.getByText('Ongoing', { exact: true })).toBeVisible();
  await panel.getByLabel('Additional remarks / tasks').fill('E2E updated notes');
  await panel.getByRole('button', { name: 'Save' }).click();
  // Saving slides the panel away and returns to the plain list.
  await expect(page.getByRole('status').filter({ hasText: 'Notes saved.' })).toBeVisible();
  await expect(panel).toHaveCount(0);
  await expect(page).toHaveURL(/\/\?sort=DATE_DESC$/); // panel closed, sort kept
  await page.getByRole('link', { name, exact: true }).click();
  await expect(panel.getByLabel('Additional remarks / tasks')).toHaveValue('E2E updated notes');
  await page.reload(); // deep link reopens the panel
  await expect(panel.getByLabel('Additional remarks / tasks')).toHaveValue('E2E updated notes');
  await expect(checkboxes.first()).not.toBeChecked();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await page.getByRole('link', { name, exact: true }).click();
  await panel.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete Release', exact: true }).click();
  await expect(panel).toHaveCount(0);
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
