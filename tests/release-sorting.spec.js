const { test, expect } = require('@playwright/test');

test('sort selection resets pagination, remembers the URL and ignores stale responses', async ({ page }) => {
  const rows = [
    { id: '1', name: 'Latest ongoing', status: 'ongoing', releaseDate: '2027-01-01T00:00:00Z' },
    { id: '2', name: 'Middle planned', status: 'planned', releaseDate: '2026-12-01T00:00:00Z' },
    { id: '3', name: 'Earliest done', status: 'done', releaseDate: '2026-11-01T00:00:00Z' },
  ];
  let delayedAscending, delayAscending = true;
  const requests = [];
  await page.route('**/api/graphql', async route => {
    const { variables } = route.request().postDataJSON();
    requests.push(variables);
    const nodes = variables.offset ? [{ ...rows[0], name: 'Second page release' }] : variables.sort === 'DATE_ASC' ? [...rows].reverse() : rows;
    const respond = () => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data: { releases: { nodes, pageInfo: { hasNextPage: !variables.offset, nextOffset: variables.offset ? null : 20 } } } }) });
    if (variables.sort === 'DATE_ASC' && delayAscending) {
      delayAscending = false;
      await new Promise(resolve => { delayedAscending = async () => { await respond(); resolve(); }; });
    } else await respond();
  });
  await page.goto('/');
  const names = page.locator('.release-name a');
  const selector = page.getByLabel('Sort by');
  await expect(names).toHaveText(rows.map(row => row.name));
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(names).toHaveText(['Second page release']);
  await expect(page.getByText('Page 2', { exact: true })).toBeVisible();
  await selector.selectOption('DATE_ASC');
  await expect.poll(() => Boolean(delayedAscending)).toBe(true);
  expect(requests.at(-1)).toMatchObject({ offset: 0, sort: 'DATE_ASC' });
  await selector.selectOption('DATE_DESC');
  await expect(names).toHaveText(rows.map(row => row.name));
  await delayedAscending();
  await expect(selector).toHaveValue('DATE_DESC');
  await expect(names).toHaveText(rows.map(row => row.name));
  await expect(page.getByText('Page 1', { exact: true })).toBeVisible();
  await page.reload();
  await expect(selector).toHaveValue('DATE_DESC');
  await expect(names).toHaveText(rows.map(row => row.name));
  await selector.selectOption('DATE_ASC');
  await expect(names).toHaveText([...rows].reverse().map(row => row.name));
  await selector.selectOption('STATUS');
  await expect(names).toHaveText(rows.map(row => row.name));
  expect(requests.at(-1)).toMatchObject({ offset: 0, sort: 'STATUS' });
  // The wide table must scroll inside its container, never widen the page.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
});
