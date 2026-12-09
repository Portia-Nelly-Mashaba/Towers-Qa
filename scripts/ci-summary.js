// Turns Playwright's JSON report into a short Markdown summary: totals, failed tests, and the
// known defects that still reproduce. In GitHub Actions it is written to the job summary
// ($GITHUB_STEP_SUMMARY); locally it is printed.
//
// Usage: node scripts/ci-summary.js reports/results.json
const fs = require('fs');

const reportFile = process.argv[2] || 'reports/results.json';
const write = (markdown) =>
  process.env.GITHUB_STEP_SUMMARY ? fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown) : process.stdout.write(markdown);

if (!fs.existsSync(reportFile)) {
  write('## Playwright results\n\nNo test report was produced. An earlier step failed; see the job log.\n');
  process.exit(0);
}

const report = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
const tests = collectTests(report.suites);
const { expected, unexpected, flaky, skipped, duration } = report.stats;

const lines = [
  '## Playwright results',
  '',
  '| Passed | Failed | Flaky | Skipped | Duration |',
  '| --- | --- | --- | --- | --- |',
  `| ${expected} | ${unexpected} | ${flaky} | ${skipped} | ${(duration / 1000).toFixed(1)} s |`,
  '',
];

const failed = tests.filter((t) => t.status === 'unexpected');
if (failed.length) {
  lines.push('### Failed tests', '');
  for (const t of failed.slice(0, 20)) lines.push(`- \`[${t.project}] ${t.title}\`: ${t.error}`);
  if (failed.length > 20) lines.push(`- and ${failed.length - 20} more (see the HTML report)`);
  lines.push('');
}

// knownBug() annotates each test whose defect is still present with "<ID> still reproduces".
// The helpers project tests knownBug() itself, so its annotations are not product defects.
const stillReproducing = new Map();
for (const t of tests) {
  if (t.project === 'helpers') continue;
  for (const a of t.annotations) {
    if (a.type !== 'known-bug' || !a.description?.endsWith('still reproduces')) continue;
    const id = a.description.split(' ')[0];
    stillReproducing.set(id, (stillReproducing.get(id) ?? 0) + 1);
  }
}
if (stillReproducing.size) {
  lines.push('### Known defects that still reproduce', '', '| Defect | Tests |', '| --- | --- |');
  const ids = [...stillReproducing.keys()].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  for (const id of ids) lines.push(`| ${id} | ${stillReproducing.get(id)} |`);
  lines.push('', 'These are expected and do not fail the build. A fixed defect fails its test with "no longer reproduces". Details are in SOLUTION.md.', '');
}

lines.push('The full HTML report is attached to this run as the `playwright-report` artifact.', '');
write(lines.join('\n'));

function collectTests(suites, out = []) {
  for (const suite of suites ?? []) {
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests) {
        const last = test.results.at(-1);
        out.push({
          title: spec.title,
          project: test.projectName,
          status: test.status,
          annotations: test.annotations ?? [],
          error: summarizeError(last?.error?.message),
        });
      }
    }
    collectTests(suite.suites, out);
  }
  return out;
}

// "expected 400, received 500" when the assertion reports both values, otherwise the first line.
function summarizeError(message = '') {
  const lines = message.replace(/\u001b\[[0-9;]*m/g, '').split('\n').map((l) => l.trim());
  const value = (label) => lines.find((l) => l.startsWith(`${label}:`))?.slice(label.length + 1).trim();
  const expected = value('Expected');
  const received = value('Received');
  if (expected !== undefined && received !== undefined) return `expected ${expected}, received ${received}`;
  return lines.find(Boolean) ?? '';
}
