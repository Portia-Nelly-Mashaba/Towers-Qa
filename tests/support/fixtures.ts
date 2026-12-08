import { test as base, expect } from '@playwright/test';
import { TowersDb } from './db';
import { TowersPage } from './towers-page';

type Fixtures = {
  db: TowersDb;
  towersPage: TowersPage;
};

export const test = base.extend<Fixtures>({
  // auto: runs for every test, even ones that never mention `db`, so no test can inherit
  // data left behind by another.
  db: [
    async ({}, use) => {
      const db = TowersDb.open();
      db.resetToSeed();
      await use(db);
      db.close();
    },
    { auto: true },
  ],

  // Depends on db so the page always opens after the reset.
  towersPage: async ({ page, db: _db }, use) => {
    const towersPage = new TowersPage(page);
    await towersPage.open();
    await use(towersPage);
  },
});

export { expect };
