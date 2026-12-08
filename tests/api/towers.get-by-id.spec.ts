import { test, expect } from '../support/fixtures';
import { knownBug } from '../support/known-bug';

test.describe('GET /api/towers/:id', () => {
  test('returns the tower for an existing id', async ({ request }) => {
    const res = await request.get('/api/towers/1');

    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual({ id: 1, name: 'Alpha', height_m: 80, status: 'active' });
  });

  // 9999 does not exist; 0 and -1 can never exist; abc and 1.5 are not ids at all.
  for (const id of ['9999', '0', '-1', 'abc', '1.5']) {
    test(`API-07 returns 404 for id "${id}"`, { tag: '@known-bug' }, async ({ request }) => {
      const res = await request.get(`/api/towers/${id}`);

      await knownBug('API-07', () => expect(res.status()).toBe(404));
    });
  }
});
