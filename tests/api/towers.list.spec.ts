import { test, expect } from '../support/fixtures';
import { knownBug } from '../support/known-bug';
import { SEED } from '../support/db';

type Tower = { id: number; name: string; height_m: number; status: string };

test.describe('GET /api/towers', () => {
  test('lists every tower with the expected fields', async ({ request }) => {
    const res = await request.get('/api/towers');

    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toContain('application/json');
    expect(await res.json()).toEqual(SEED.map((tower, i) => ({ id: i + 1, ...tower })));
  });

  const filters = [
    { status: 'active', expected: ['Alpha', 'Gamma'] },
    { status: 'inactive', expected: ['Beta'] },
    { status: 'decommissioned', expected: [] },
  ];

  for (const { status, expected } of filters) {
    test(`API-01 status=${status} returns only matching towers`, { tag: '@known-bug' }, async ({ request }) => {
      const res = await request.get('/api/towers', { params: { status } });
      expect(res.status()).toBe(200);
      const names = ((await res.json()) as Tower[]).map((t) => t.name).sort();

      await knownBug('API-01', () => expect(names).toEqual(expected));
    });
  }
});
