import { test, expect } from '../support/fixtures';
import { knownBug } from '../support/known-bug';

test.describe('Towers page', () => {
  test('shows every tower', async ({ towersPage }) => {
    expect(await towersPage.names()).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(await towersPage.heights()).toEqual(['80', '120', '100']);
    expect(await towersPage.statuses()).toEqual(['active', 'inactive', 'active']);
  });

  test('adds a valid tower', async ({ towersPage, db }) => {
    const result = await towersPage.addTower({ name: 'Delta', height: '90', status: 'active' });

    expect(result.status).toBe(201);
    await expect(towersPage.message).toHaveText('Added');
    expect(await towersPage.names()).toContain('Delta');
    // The page sends height as a string; check it was stored as a number.
    expect(db.findById(result.body.id)).toMatchObject({ name: 'Delta', height_m: 90, height_type: 'integer', status: 'active' });
  });

  test('UI-01 a tower name is shown as text, not run as HTML', { tag: '@known-bug' }, async ({ towersPage }) => {
    // Sets a flag instead of calling alert(), so nothing blocks the test.
    const payload = '<img src=x onerror="window.__xss = true">';
    await towersPage.addTower({ name: payload, height: '10' });

    const cell = towersPage.nameCell(towersPage.rows.last());
    const elementsInCell = await cell.evaluate((td) => td.children.length);
    const text = await cell.textContent();

    await knownBug('UI-01', () => {
      expect(elementsInCell).toBe(0);
      expect(text).toBe(payload);
    });
  });

  test('UI-02 a create that saves nothing does not show "Added"', { tag: '@known-bug' }, async ({ towersPage, db }) => {
    await towersPage.addTower({ name: 'Alpha', height: '50' });

    expect(db.count()).toBe(3);
    const message = await towersPage.message.textContent();
    await knownBug('UI-02', () => expect(message).not.toBe('Added'));
  });

  test('UI-03 sort by height puts the tallest tower first', { tag: '@known-bug' }, async ({ towersPage, request }) => {
    // On the seed data the wrong order (80, 120, 100) equals the starting order, so add a
    // 90 m tower to make the sort move rows.
    await request.post('/api/towers', { data: { name: 'Delta', height_m: 90, status: 'active' } });
    await towersPage.refresh();

    await towersPage.sortByHeight();
    const heights = (await towersPage.heights()).map(Number);

    await knownBug('UI-03', () => expect(heights).toEqual([120, 100, 90, 80]));
  });

  test('UI-04 "Show Active Only" hides inactive towers', { tag: '@known-bug' }, async ({ towersPage }) => {
    const requested = await towersPage.showActiveOnly();

    // The page asks for the right thing; the wrong rows come from the API (API-01).
    expect(requested.searchParams.get('status')).toBe('active');
    const statuses = await towersPage.statuses();
    await knownBug('UI-04', () => expect(statuses).not.toContain('inactive'));
  });

  const invalidForms = [
    { label: 'an empty name and height', name: '', height: '' },
    { label: 'a negative height', name: 'Negative', height: '-15' },
  ];

  for (const { label, name, height } of invalidForms) {
    test(`UI-05 the form does not submit ${label}`, { tag: '@known-bug' }, async ({ towersPage }) => {
      await towersPage.fillForm({ name, height });
      const sent = await towersPage.submitAndReportIfSent();

      await knownBug('UI-05', () => expect(sent).toBe(false));
    });
  }

  test('UI-06 a failed list request is reported and does not empty the table', { tag: '@known-bug' }, async ({ towersPage, page }) => {
    // The UI never sends the one request that makes the real API fail, so simulate a 500.
    await page.route('**/api/towers', (route) => route.fulfill({ status: 500, json: { error: 'unexpected' } }));
    await towersPage.clickRefresh();

    await knownBug('UI-06', async () => {
      await expect(towersPage.message).not.toBeEmpty({ timeout: 1_000 });
      await expect(towersPage.rows).toHaveCount(3);
    });
  });
});
