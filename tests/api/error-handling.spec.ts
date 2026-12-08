import { test, expect } from '../support/fixtures';
import { knownBug } from '../support/known-bug';

test.describe('API-08 client errors get a 4xx status, not 500', () => {
  test('API-08 malformed JSON returns 400', { tag: '@known-bug' }, async ({ request }) => {
    const res = await request.post('/api/towers', {
      headers: { 'Content-Type': 'application/json' },
      data: '{bad json',
    });

    expect(res.headers()['content-type']).toContain('application/json');
    await knownBug('API-08', () => expect(res.status()).toBe(400));
  });

  test('API-08 a body over the 100 kB parser limit returns 413', { tag: '@known-bug' }, async ({ request }) => {
    const res = await request.post('/api/towers', {
      headers: { 'Content-Type': 'application/json' },
      data: JSON.stringify({ name: 'Big', height_m: 10, pad: 'x'.repeat(110 * 1024) }),
    });

    expect(res.headers()['content-type']).toContain('application/json');
    await knownBug('API-08', () => expect(res.status()).toBe(413));
  });

  test('API-08 a repeated status parameter returns 400', { tag: '@known-bug' }, async ({ request }) => {
    const res = await request.get('/api/towers?status=active&status=inactive');

    expect(res.headers()['content-type']).toContain('application/json');
    await knownBug('API-08', () => expect(res.status()).toBe(400));
  });
});
