import { test, expect } from '@playwright/test';
import { knownBug } from './known-bug';

// Checks the knownBug() helper itself, so a green suite can be trusted.
test.describe('knownBug() helper', () => {
  test.skip(process.env.KNOWN_BUGS === 'fail', 'In strict mode the helper deliberately lets assertions fail.');

  test('passes while the defect is still present', async () => {
    await knownBug('SELF-TEST', () => expect(1).toBe(2));
  });

  test('also recognises a failed waiting assertion', async () => {
    await knownBug('SELF-TEST', () => expect.poll(() => 1, { timeout: 200 }).toBe(2));
  });

  test('fails once the defect is fixed', async () => {
    await expect(knownBug('SELF-TEST', () => expect(1).toBe(1))).rejects.toThrow('SELF-TEST no longer reproduces');
  });

  test('never hides an error that is not an assertion failure', async () => {
    const crash = () => {
      throw new TypeError('selector typo or crashed page');
    };
    await expect(knownBug('SELF-TEST', crash)).rejects.toThrow('selector typo or crashed page');
  });
});
