// Runs SQL against the app's SQLite database and prints each result as a Markdown table.
// The connection is read-only, so this script cannot change data.
//
// Usage:
//   node scripts/query.js sql/api-06-tall-count.sql
//   node scripts/query.js "SELECT COUNT(*) AS n FROM towers"
// Set DB_FILE to query a database other than ./data.sqlite.
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const DB_FILE = process.env.DB_FILE || path.join(__dirname, '..', 'data.sqlite');
const input = process.argv[2];
if (!input) {
  console.error('Usage: node scripts/query.js <file.sql | "SQL statement">');
  process.exit(1);
}

const sql = fs.existsSync(input) ? fs.readFileSync(input, 'utf8') : input;
const db = new Database(DB_FILE, { readonly: true, fileMustExist: true });

for (const statement of splitStatements(sql)) {
  console.log(`${statement};\n`);
  console.log(`${toMarkdownTable(db.prepare(statement).all())}\n`);
}

// Splits on a semicolon at the end of a line and drops chunks that only contain comments.
// Good enough for the hand-written files in sql/; not a general SQL parser.
function splitStatements(text) {
  return text
    .split(/;[ \t]*(?:\r?\n|$)/)
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk.split('\n').some((line) => line.trim() && !line.trim().startsWith('--')));
}

function toMarkdownTable(rows) {
  if (rows.length === 0) return '(no rows)';
  const columns = Object.keys(rows[0]);
  const cell = (value) => (value === null ? 'NULL' : String(value).replace(/\|/g, '\\|'));
  return [
    `| ${columns.join(' | ')} |`,
    `| ${columns.map(() => '---').join(' | ')} |`,
    ...rows.map((row) => `| ${columns.map((c) => cell(row[c])).join(' | ')} |`),
  ].join('\n');
}
