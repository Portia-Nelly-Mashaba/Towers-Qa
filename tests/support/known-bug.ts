import { test } from '@playwright/test';

/**
 * Runs the assertion that describes the correct behaviour for a defect that is known and not fixed yet.
 *
 * - The assertion fails (defect still present): the test passes and gets a "known-bug" annotation.
 * - The assertion passes (defect fixed): the test fails, asking for the marker to be removed.
 * - Anything other than an assertion failure (timeout, crash, bad selector) is rethrown, so
 *   unrelated breakage is never mistaken for the known defect. This is the difference from
 *   test.fail(), which turns any failure in the whole test into a pass.
 *
 * Set KNOWN_BUGS=fail (npm run test:strict) to run these assertions as ordinary failures.
 */
export async function knownBug(id: string, assertion: () => unknown): Promise<void> {
  const { annotations } = test.info();

  if (process.env.KNOWN_BUGS === 'fail') {
    annotations.push({ type: 'known-bug', description: id });
    await assertion();
    return;
  }

  try {
    await assertion();
  } catch (error) {
    if (!isAssertionError(error)) throw error;
    annotations.push({ type: 'known-bug', description: `${id} still reproduces` });
    return;
  }

  throw new Error(
    `${id} no longer reproduces. If it has been fixed, replace knownBug() with a plain assertion ` +
      'and update SOLUTION.md.',
  );
}

// Playwright's expect() attaches matcherResult to the errors it throws; other errors do not have it.
function isAssertionError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'matcherResult' in error;
}
