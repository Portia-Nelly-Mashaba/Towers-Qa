import Database from 'better-sqlite3';
import path from 'node:path';

// The app keeps its data in data.sqlite next to server.js. Tests open the same file directly to
// put it into a known state before each test and to check what was really written.
export const DB_FILE = path.resolve(__dirname, '..', '..', 'data.sqlite');

// Test data owned by the tests. It matches the app's own seed, but tests do not rely on the app
// to provide it: every test starts from exactly these rows, with ids 1, 2 and 3.
export const SEED = [
  { name: 'Alpha', height_m: 80, status: 'active' },
  { name: 'Beta', height_m: 120, status: 'inactive' },
  { name: 'Gamma', height_m: 100, status: 'active' },
] as const;

export type TowerRow = {
  id: number;
  name: string;
  height_m: unknown;
  height_type: string;
  status: string;
};

export class TowersDb {
  private constructor(private readonly db: Database.Database) {}

  static open(): TowersDb {
    const db = new Database(DB_FILE);
    db.pragma('busy_timeout = 5000');
    return new TowersDb(db);
  }

  /** Delete every tower, restart the id counter and insert the seed rows, in one transaction. */
  resetToSeed(): void {
    const insert = this.db.prepare('INSERT INTO towers (name, height_m, status) VALUES (?, ?, ?)');
    this.db.transaction(() => {
      this.db.exec(`DELETE FROM towers; DELETE FROM sqlite_sequence WHERE name = 'towers';`);
      for (const t of SEED) insert.run(t.name, t.height_m, t.status);
    })();
  }

  count(): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM towers').get() as { n: number }).n;
  }

  findById(id: number): TowerRow | undefined {
    return this.db
      .prepare('SELECT id, name, height_m, typeof(height_m) AS height_type, status FROM towers WHERE id = ?')
      .get(id) as TowerRow | undefined;
  }

  close(): void {
    this.db.close();
  }
}
