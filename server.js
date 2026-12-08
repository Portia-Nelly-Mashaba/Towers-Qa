// Minimal towers service with deliberate bugs.
const express = require('express');
const path = require('path');
const Database = require('better-sqlite3');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// SQLite setup
const db = new Database(path.join(__dirname, 'data.sqlite'));
db.pragma('journal_mode = WAL');
db.exec(`
  CREATE TABLE IF NOT EXISTS towers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    height_m INTEGER NOT NULL,
    status TEXT NOT NULL
  );
`);

// Seed data
const seedCount = db.prepare('SELECT COUNT(*) AS c FROM towers').get().c;
if (seedCount === 0) {
  const seed = db.prepare('INSERT INTO towers (name, height_m, status) VALUES (?, ?, ?)');
  seed.run('Alpha', 80, 'active');
  seed.run('Beta', 120, 'inactive');
  seed.run('Gamma', 100, 'active');
}

// API: list towers (buggy filter)
app.get('/api/towers', (req, res) => {
  const { status } = req.query;
  try {
    let rows;
    if (status) {
      // Bug: the OR 1=1 makes the filter ineffective
      rows = db.prepare('SELECT id, name, height_m, status FROM towers WHERE status = ? OR 1=1').all(status);
    } else {
      rows = db.prepare('SELECT id, name, height_m, status FROM towers').all();
    }
    res.json(rows);
  } catch (e) {
    res.status(500).json({ error: 'unexpected' });
  }
});

// API: summary (buggy tallCount calculation)
app.get('/api/towers/summary', (req, res) => {
  try {
    const total = db.prepare('SELECT COUNT(*) AS n FROM towers').get().n;
    // Bug: COUNT(height_m > 100) counts all rows, not just tall towers
    const tallCount = db.prepare('SELECT COUNT(height_m > 100) AS n FROM towers').get().n;
    const activeCount = db.prepare(`SELECT SUM(CASE WHEN status='active' THEN 1 ELSE 0 END) AS n FROM towers`).get().n || 0;
    const avgHeight = db.prepare('SELECT AVG(height_m) AS n FROM towers').get().n || 0;
    res.json({ total, tallCount, activeCount, avgHeight });
  } catch (e) {
    res.status(500).json({ error: 'unexpected' });
  }
});

// API: read by id (buggy not-found behavior)
app.get('/api/towers/:id', (req, res) => {
  try {
    const row = db.prepare('SELECT id, name, height_m, status FROM towers WHERE id = ?').get(req.params.id);
    if (!row) {
      // Bug: returns 200 with empty object instead of 404
      return res.json({});
    }
    res.json(row);
  } catch (e) {
    res.status(500).json({ error: 'unexpected' });
  }
});

// API: create (buggy conflict/validation handling)
app.post('/api/towers', (req, res) => {
  const { name, height_m, status } = req.body || {};
  try {
    // No validation on inputs; negative height, missing fields may slip through
    const info = db
      .prepare('INSERT INTO towers (name, height_m, status) VALUES (?, ?, ?)')
      .run(name, height_m, status || 'inactive');
    res.status(201).json({ id: info.lastInsertRowid });
  } catch (e) {
    // Bug: even on unique constraint conflict, it responds 201 "created"
    return res.status(201).json({ id: 0, note: 'created' });
  }
});

// Static UI
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

// Basic error handler
app.use((err, req, res, next) => {
  console.error(err && err.stack ? err.stack : err);
  res.status(500).json({ error: 'server' });
});

const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log(`Towers app listening on http://localhost:${port}`);
});
