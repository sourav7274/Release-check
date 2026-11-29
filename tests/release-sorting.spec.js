const { test, expect } = require('@playwright/test');

const rows = [
  { id: '1', name: 'Latest ongoing', status: 'ongoing', releaseDate: '2027-01-01T00:00:00Z' },
  { id: '2', name: 'Middle planned', status: 'planned', releaseDate: '2026-12-01T00:00:00Z' },
  { id: '3', name: 'Earliest done', status: 'done', releaseDate: '2026-11-01T00:00:00Z' },
];

// Fake API that honours sort + statuses so the UI can be checked without a database.
async function mockReleases(page, { delayFirstAscending = false } = {}) {
  const requests = [];
  const state = { release: null };
  let delayAscending = delayFirstAscending;
  await page.route('**/api/graphql', async route => {
    const { variables } = route.request().postDataJSON();
    requests.push(variables);
    let nodes = variables.offset ? [{ ...rows[0], name: 'Second page release' }]
      : variables.sort === 'DATE_ASC' ? [...rows].reverse() : rows;
    if (variables.statuses) nodes = nodes.filter(row => variables.statuses.includes(row.status));
    const respond = () => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: { releases: { nodes, pageInfo: { hasNextPage: !variables.offset, nextOffset: variables.offset ? null : 20 } } } }) });
    if (variables.sort === 'DATE_ASC' && delayAscending) {
      delayAscending = false;
      await new Promise(resolve => { state.release = async () => { await respond(); resolve(); }; });
    } else await respond();
  });
  return { requests, state };
}

test('date header arrow cycles sort, resets pagination, survives reload and ignores stale responses', async ({ page }) => {
  const { requests, state } = await mockReleases(page, { delayFirstAscending: true });
  await page.goto('/');
  const names = page.locator('.release-name a');
  const dateHeader = page.getByRole('columnheader', { name: /date/i });
  const dateButton = dateHeader.getByRole('button');
  await expect(page.getByRole('combobox')).toHaveCount(0);
  await expect(names).toHaveText(rows.map(row => row.name));
  await expect(dateHeader).toHaveAttribute('aria-sort', 'none');

  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(names).toHaveText(['Second page release']);

  await dateButton.click(); // -> earliest first (held back by the mock)
  await expect.poll(() => Boolean(state.release)).toBe(true);
  expect(requests.at(-1)).toMatchObject({ offset: 0, sort: 'DATE_ASC' });
  await dateButton.click(); // -> latest first, answered before the stale ascending reply
  await expect(dateHeader).toHaveAttribute('aria-sort', 'descending');
  await expect(names).toHaveText(rows.map(row => row.name));
  await state.release();
  await expect(names).toHaveText(rows.map(row => row.name));
  await expect(page.getByText('Page 1', { exact: true })).toBeVisible();

  await page.reload();
  await expect(dateHeader).toHaveAttribute('aria-sort', 'descending');
  await dateButton.click(); // -> back to default status order
  await expect(dateHeader).toHaveAttribute('aria-sort', 'none');
  expect(requests.at(-1)).toMatchObject({ offset: 0, sort: 'STATUS' });
  await dateButton.click();
  await expect(dateHeader).toHaveAttribute('aria-sort', 'ascending');
  await expect(names).toHaveText([...rows].reverse().map(row => row.name));

  // The wide table must scroll inside its container, never widen the page.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});

test('status checkboxes filter on the server, combine with sort and persist in the URL', async ({ page }) => {
  const { requests } = await mockReleases(page);
  await page.goto('/');
  const names = page.locator('.release-name a');
  const filters = page.getByRole('group', { name: 'Status' });
  const box = name => filters.getByRole('checkbox', { name });
  for (const name of ['Planned', 'Ongoing', 'Done']) await expect(box(name)).toBeChecked();
  expect(requests.at(-1).statuses).toBeNull();

  await box('Done').uncheck();
  await expect(names).toHaveText(['Latest ongoing', 'Middle planned']);
  expect(requests.at(-1)).toMatchObject({ offset: 0, statuses: ['planned', 'ongoing'] });

  await page.getByRole('columnheader', { name: /date/i }).getByRole('button').click();
  await expect(names).toHaveText(['Middle planned', 'Latest ongoing']);
  expect(requests.at(-1)).toMatchObject({ sort: 'DATE_ASC', statuses: ['planned', 'ongoing'] });

  await page.reload();
  await expect(box('Done')).not.toBeChecked();
  await expect(names).toHaveText(['Middle planned', 'Latest ongoing']);

  await box('Planned').uncheck();
  await box('Ongoing').uncheck();
  await expect(page.getByText('Select at least one status to see releases.')).toBeVisible();

  await filters.getByRole('button', { name: 'Reset' }).click();
  for (const name of ['Planned', 'Ongoing', 'Done']) await expect(box(name)).toBeChecked();
  await expect(filters.getByRole('button', { name: 'Reset' })).toHaveCount(0);
  expect(requests.at(-1).statuses).toBeNull();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});
