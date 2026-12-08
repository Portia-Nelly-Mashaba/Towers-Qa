# Towers QA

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

How known defects are handled is explained in [SOLUTION.md, section 6](SOLUTION.md#6-test-automation).

## Regenerate the exploration evidence

Each script expects a fresh database, so before each one stop the app, delete `data.sqlite*`, and start it again with `npm start`. Then run one of these:

```bash
bash scripts/exploration/explore-api.sh > evidence/api-exploration.log
node scripts/exploration/explore-ui.js . http://localhost:3000
```

The UI script writes `evidence/ui-exploration.log` and the screenshots in `evidence/ui/`.

## Layout

```
server.js, public/        system under test (unmodified)
tests/                    Playwright tests (api, ui) and shared support code
scripts/exploration/      scripts that produced the exploration evidence
evidence/                 logs and screenshots referenced from SOLUTION.md
```
