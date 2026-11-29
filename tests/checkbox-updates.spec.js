const { test, expect } = require('@playwright/test');
const STEPS = require('../server/src/constants/steps');

test('checkbox saves leave other steps enabled and preserve independent optimistic updates', async ({ page }) => {
  const release = {
    id: 'b79e7285-de39-44a7-9ed1-809a4f574a71', name: 'Checkbox regression',
    releaseDate: '2026-12-20T12:00:00Z', status: 'planned', additionalInfo: '',
    steps: STEPS.map(step => ({ ...step, completed: false })),
  };
  const pending = new Map();
  await page.route('**/api/graphql', async route => {
    const request = route.request().postDataJSON();
    if (request.query.includes('mutation Step')) {
      await new Promise(resolve => pending.set(request.variables.key, async body => {
        await route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
        resolve();
      }));
    } else {
      const data = request.query.includes('releases(') ? { releases: { nodes: [release], pageInfo: { hasNextPage: false, nextOffset: null } } } : { release };
      await route.fulfill({ contentType: 'application/json', body: JSON.stringify({ data }) });
    }
  });
  await page.goto(`/releases/${release.id}`);
  const panel = page.getByRole('complementary', { name: 'Release details' });
  const boxes = panel.getByRole('checkbox');
  await expect(boxes).toHaveCount(7);
  await boxes.nth(0).check();
  await expect.poll(() => pending.has(STEPS[0].key)).toBe(true);
  await expect(boxes.nth(0)).toBeDisabled();
  for (let i = 1; i < 7; i++) await expect(boxes.nth(i)).toBeEnabled();
  await boxes.nth(1).check();
  await expect.poll(() => pending.has(STEPS[1].key)).toBe(true);
  await expect(boxes.nth(1)).toBeDisabled();

  // The second response arrives first and its snapshot lacks the first optimistic tick.
  const secondResponse = { ...release, status: 'ongoing', steps: release.steps.map((s, i) => ({ ...s, completed: i === 1 })) };
  await pending.get(STEPS[1].key)({ data: { setReleaseStep: secondResponse } });
  await expect(boxes.nth(1)).toBeEnabled();
  await expect(boxes.nth(0)).toBeChecked();
  await expect(boxes.nth(1)).toBeChecked();

  // A failed first write rolls back only that checkbox, preserving the successful second.
  await pending.get(STEPS[0].key)({ errors: [{ message: 'Step could not be saved. Try again.' }] });
  await expect(boxes.nth(0)).toBeEnabled();
  await expect(boxes.nth(0)).not.toBeChecked();
  await expect(boxes.nth(1)).toBeChecked();
  await expect(page.getByRole('alert')).toContainText('Step could not be saved');
  await expect(panel.getByText('Ongoing', { exact: true })).toBeVisible();

  // Unticking has the same independent pending behavior.
  pending.delete(STEPS[1].key);
  await boxes.nth(1).uncheck();
  await expect.poll(() => pending.has(STEPS[1].key)).toBe(true);
  for (let i = 0; i < 7; i++) if (i !== 1) await expect(boxes.nth(i)).toBeEnabled();
  await pending.get(STEPS[1].key)({ data: { setReleaseStep: release } });
  await expect(boxes.nth(1)).toBeEnabled();
  await expect(boxes.nth(1)).not.toBeChecked();
  await expect(panel.getByText('Planned', { exact: true })).toBeVisible();
});
