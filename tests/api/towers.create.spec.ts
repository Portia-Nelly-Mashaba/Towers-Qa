import type { APIRequestContext } from '@playwright/test';
import { test, expect } from '../support/fixtures';
import { knownBug } from '../support/known-bug';

type PostOptions = Parameters<APIRequestContext['post']>[1];

// Sends a body exactly as written. Needed for JSON that JavaScript cannot produce, such as 1e309.
const rawJson = (body: string): PostOptions => ({ headers: { 'Content-Type': 'application/json' }, data: body });

test.describe('POST /api/towers', () => {
  test('creates a valid tower and stores it with the right types', async ({ request, db }) => {
    const res = await request.post('/api/towers', { data: { name: 'Delta', height_m: 90, status: 'active' } });

    expect(res.status()).toBe(201);
    const { id } = await res.json();
    expect(id).toBe(4);
    expect(await (await request.get(`/api/towers/${id}`)).json()).toEqual({ id, name: 'Delta', height_m: 90, status: 'active' });
    expect(db.findById(id)).toMatchObject({ height_m: 90, height_type: 'integer' });
  });

  test.describe('API-02 a request that saves nothing must not get 201 Created', () => {
    const rejected: { label: string; expected: number; options?: PostOptions }[] = [
      { label: 'duplicate name', expected: 409, options: { data: { name: 'Alpha', height_m: 50, status: 'active' } } },
      { label: 'empty object', expected: 400, options: { data: {} } },
      { label: 'missing name', expected: 400, options: { data: { height_m: 50, status: 'active' } } },
      { label: 'missing height_m', expected: 400, options: { data: { name: 'NoHeight', status: 'active' } } },
      { label: 'height_m is null', expected: 400, options: { data: { name: 'NullHeight', height_m: null } } },
      { label: 'name is an object', expected: 400, options: { data: { name: { a: 1 }, height_m: 10 } } },
      { label: 'height_m is a boolean', expected: 400, options: { data: { name: 'BoolHeight', height_m: true } } },
      { label: 'no body', expected: 400 },
      {
        label: 'JSON sent as text/plain',
        expected: 415,
        options: { headers: { 'Content-Type': 'text/plain' }, data: '{"name":"PlainText","height_m":10}' },
      },
    ];

    for (const { label, expected, options } of rejected) {
      test(`API-02 ${label} returns ${expected}`, { tag: '@known-bug' }, async ({ request, db }) => {
        const res = await request.post('/api/towers', options);

        // Nothing is written today, and nothing should be written after the fix either.
        expect(db.count()).toBe(3);
        await knownBug('API-02', () => expect(res.status()).toBe(expected));
      });
    }
  });

  test.describe('API-03 invalid values are rejected with 400 and not stored', () => {
    // Assumed rules (there is no spec): name is a non-empty trimmed string of at most 100
    // characters; height_m is a whole number from 1 to 1000; status is "active" or "inactive".
    const invalid: { label: string; options: PostOptions }[] = [
      { label: 'negative height', options: { data: { name: 'Neg', height_m: -50, status: 'active' } } },
      { label: 'zero height', options: { data: { name: 'Zero', height_m: 0, status: 'active' } } },
      { label: 'decimal height', options: { data: { name: 'Decimal', height_m: 12.5, status: 'active' } } },
      { label: 'text height', options: { data: { name: 'TextHeight', height_m: 'abc', status: 'active' } } },
      { label: 'empty-string height', options: { data: { name: 'EmptyHeight', height_m: '', status: 'active' } } },
      { label: 'height beyond double range (1e309)', options: rawJson('{"name":"Infinite","height_m":1e309,"status":"active"}') },
      { label: 'unrealistic height', options: { data: { name: 'Huge', height_m: 2147483648000, status: 'active' } } },
      { label: 'unknown status', options: { data: { name: 'Banana', height_m: 10, status: 'banana' } } },
      { label: 'status in the wrong case', options: { data: { name: 'CaseStatus', height_m: 10, status: 'Active' } } },
      { label: 'empty status', options: { data: { name: 'EmptyStatus', height_m: 10, status: '' } } },
      { label: 'empty name', options: { data: { name: '', height_m: 10, status: 'active' } } },
      { label: 'whitespace-only name', options: { data: { name: '   ', height_m: 10, status: 'active' } } },
      { label: '1000-character name', options: { data: { name: 'N'.repeat(1000), height_m: 10, status: 'active' } } },
    ];

    for (const { label, options } of invalid) {
      test(`API-03 ${label}`, { tag: '@known-bug' }, async ({ request, db }) => {
        const res = await request.post('/api/towers', options);

        await knownBug('API-03', () => {
          expect(res.status()).toBe(400);
          expect(db.count()).toBe(3);
        });
      });
    }
  });

  test.describe('API-04 a name sent as another type is rejected, not converted', () => {
    test('API-04 a numeric name is rejected or stored exactly as sent', { tag: '@known-bug' }, async ({ request, db }) => {
      const res = await request.post('/api/towers', { data: { name: 12345, height_m: 10, status: 'active' } });
      const { id } = await res.json();

      await knownBug('API-04', () => {
        if (res.status() === 400) return; // rejecting a non-string name is a valid fix
        expect(db.findById(id)?.name).toBe('12345');
      });
    });

    test('API-04 a name sent as an array is rejected', { tag: '@known-bug' }, async ({ request }) => {
      const res = await request.post('/api/towers', { data: { name: ['ArrayName'], height_m: 10, status: 'active' } });

      await knownBug('API-04', () => expect(res.status()).toBe(400));
    });
  });

  test.describe('API-05 a name that differs only by case or spacing counts as a duplicate', () => {
    // Assumes a tower name identifies one physical site. To be confirmed with the product owner.
    for (const name of ['alpha', 'Alpha ']) {
      test(`API-05 "${name}" is rejected while "Alpha" exists`, { tag: '@known-bug' }, async ({ request, db }) => {
        const res = await request.post('/api/towers', { data: { name, height_m: 80, status: 'active' } });

        await knownBug('API-05', () => {
          expect(res.status()).toBe(409);
          expect(db.count()).toBe(3);
        });
      });
    }
  });
});
