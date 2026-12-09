# Towers QA

[![tests](https://github.com/Portia-Nelly-Mashaba/Towers-Qa/actions/workflows/tests.yml/badge.svg)](https://github.com/Portia-Nelly-Mashaba/Towers-Qa/actions/workflows/tests.yml)

QA assessment of a small towers inventory service: exploratory testing, defect reports, and Playwright API and UI tests.

`server.js` and `public/index.html` are the system under test. They are copied from the brief and have not been modified. The findings, evidence and test design are in [SOLUTION.md](SOLUTION.md).

## Requirements

- Node.js 22 or later (tested on 24)
- About 200 MB of disk space for Chromium

## Setup

```bash
npm install
npx playwright install chromium
```

No C++ compiler or Python is needed. `better-sqlite3` ships ready-built binaries, and `package.json` tells npm not to run its compile step (`"allowScripts": { "better-sqlite3": false }`). Without that entry, a clean install on a machine without build tools fails in `node-gyp`.

## Run the app

```bash
npm start
```

Open http://localhost:3000. On first start the app creates `data.sqlite` with three towers: Alpha, Beta and Gamma.

## Run the tests

```bash
npm test
```

This starts its own copy of the app on port 3100, runs all the tests and stops the app. Before each test the tests reset `data.sqlite` to the three seed towers, so any towers you added by hand are removed.

| Command | What it does |
|---|---|
| `npm test` | All tests. Known defects are expected and the run is green. |
| `npm run test:strict` | Reports every known defect as a failure. |
| `npm run test:api` | API tests only. |
| `npm run test:ui` | UI tests only. |
| `npm run report` | Opens the HTML report from the last run. |
| `npm run typecheck` | Type-checks the test code. |

How known defects are handled is explained in [SOLUTION.md, section 7](SOLUTION.md#7-test-automation).

## Continuous integration

[.github/workflows/tests.yml](.github/workflows/tests.yml) runs the type-check and the full test suite on GitHub Actions for every push, for pull requests to `main`, and on demand. Each run's summary page lists the totals, any failed tests and the known defects that still reproduce. The HTML report is attached as the `playwright-report` artifact. Details are in [SOLUTION.md, section 8](SOLUTION.md#8-ci-quality-gate).

## Query the database

```bash
node scripts/query.js sql/api-06-tall-count.sql
node scripts/query.js "SELECT * FROM towers"
```

The script opens `data.sqlite` read-only and prints each result as a Markdown table. The queries used as evidence are in `sql/`, and the results are explained in [SOLUTION.md, section 6](SOLUTION.md#6-sql-evidence).

## Regenerate the exploration evidence

Each script expects a fresh database, so before each one stop the app, delete `data.sqlite*`, and start it again with `npm start`. Then run one of these:

```bash
bash scripts/exploration/explore-api.sh > evidence/api-exploration.log
node scripts/exploration/explore-ui.js . http://localhost:3000
bash scripts/sql-evidence.sh > evidence/sql-evidence.log
```

The UI script writes `evidence/ui-exploration.log` and the screenshots in `evidence/ui/`.

## Layout

```
server.js, public/        system under test (unmodified)
tests/                    Playwright tests (api, ui) and shared support code
sql/                      SQL queries used as evidence
.github/workflows/        CI workflow
scripts/ci-summary.js     writes the CI job summary from Playwright's JSON report
scripts/query.js          runs SQL against data.sqlite, read-only
scripts/sql-evidence.sh   regenerates the SQL evidence log
scripts/exploration/      scripts that produced the exploration evidence
evidence/                 logs and screenshots referenced from SOLUTION.md
```
