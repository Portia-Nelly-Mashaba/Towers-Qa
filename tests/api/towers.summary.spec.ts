import { test, expect } from '../support/fixtures';
import { knownBug } from '../support/known-bug';

test.describe('GET /api/towers/summary', () => {
  test('total, activeCount and avgHeight match the seed data', async ({ request }) => {
    const res = await request.get('/api/towers/summary');

    expect(res.status()).toBe(200);
    // 3 towers, 2 of them active, heights 80 + 120 + 100 = 300, so the average is 100.
    expect(await res.json()).toMatchObject({ total: 3, activeCount: 2, avgHeight: 100 });
  });

  test('API-06 tallCount counts only towers taller than 100 m', { tag: '@known-bug' }, async ({ request }) => {
    const summary = await (await request.get('/api/towers/summary')).json();

    // Only Beta (120 m) is taller than 100 m.
    await knownBug('API-06', () => expect(summary.tallCount).toBe(1));
  });

  test('API-06 a tower of exactly 100 m is not counted as tall', { tag: '@known-bug' }, async ({ request }) => {
    for (const [name, height_m] of [['Edge100', 100], ['Edge101', 101]] as const) {
      const res = await request.post('/api/towers', { data: { name, height_m, status: 'active' } });
      expect(res.status()).toBe(201);
    }
    const summary = await (await request.get('/api/towers/summary')).json();

    // Beta (120) and Edge101 are tall. Gamma and Edge100 are exactly 100, the boundary, so they are not.
    await knownBug('API-06', () => expect(summary.tallCount).toBe(2));
  });
});
