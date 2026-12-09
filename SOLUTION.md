# Towers service: QA assessment

This document covers how I tested the Towers inventory service, the defects I found, the evidence for each, the automated tests that guard against them, and the CI workflow that runs those tests. The application (`server.js`, `public/index.html`) is the system under test and has not been modified.

## 1. Approach

I read the source before testing. In a service this small, the code shows where the risk sits: there's no input validation, the status codes are written by hand, and values are rendered without escaping. I used the code to decide what to probe, not as proof. Every defect below was reproduced against the running app.

1. **API.** I sent each endpoint valid, missing, wrong-type, boundary and malformed input with curl. The full transcript is in [evidence/api-exploration.log](evidence/api-exploration.log). Probe IDs such as A2 or D3 below refer to entries in that log.
2. **UI.** I went through every control in Chrome with DevTools open (Network, Console and Elements). I then replayed the session with Playwright, starting from a fresh database, to record the network traffic, console output and screenshots: [evidence/ui-exploration.log](evidence/ui-exploration.log) and [evidence/ui/](evidence/ui/). The DevTools screenshots are in [evidence/devtools/](evidence/devtools/).
3. **Triage.** I grouped findings by root cause, so one fault gets one report even when it shows up in several places. Each UI symptom is linked to the API defect behind it.

Severity reflects what a fault does to the inventory data and to the people who rely on it:

| Severity | Meaning |
|---|---|
| Critical | A security exposure, or the system reports success while losing data |
| High | Wrong data is returned or stored during normal use |
| Medium | A wrong contract or misleading behaviour, with a workaround or limited reach |
| Low | A usability or consistency issue |

There's no specification for the service, so where an expected result depends on a business rule (valid heights, allowed statuses, what counts as a duplicate name), the report says which rule I assumed.

## 2. Environment

| | |
|---|---|
| OS | Windows 11 Home, build 26300 |
| Node.js / npm | 24.18.0 / 11.16.0 |
| Express | 5.3.0 |
| better-sqlite3 / SQLite | 13.2.0 / 3.54.1 |
| Browser (manual, DevTools) | Google Chrome 158.0.8127.108 |
| Browser (automated capture) | Chromium 159.0.8154.6, Playwright 1.65.2 |
| App | `npm start` on http://localhost:3000 |
| Starting data | Fresh `data.sqlite` seeded by the app: Alpha 80 m active, Beta 120 m inactive, Gamma 100 m active |
| Date | 8 December 2026 |

All defects were reproduced on this setup. The automated UI capture ran an unmodified copy of the app on port 3100, so it could start from a fresh database while the main instance kept the data from the API session.

## 3. Defect summary

| ID | Title | Area | Severity |
|---|---|---|---|
| [API-02](#api-02-create-returns-201-created-when-nothing-was-saved) | Create returns 201 Created when nothing was saved | API | Critical |
| [UI-01](#ui-01-tower-names-are-rendered-as-html-stored-xss) | Tower names are rendered as HTML (stored XSS) | UI | Critical |
| [API-01](#api-01-status-filter-is-ignored) | Status filter is ignored | API | High |
| [API-03](#api-03-create-accepts-and-stores-invalid-values) | Create accepts and stores invalid values | API | High |
| [API-06](#api-06-summary-tallcount-counts-every-tower) | Summary `tallCount` counts every tower | API | High |
| [UI-02](#ui-02-added-is-shown-even-when-nothing-was-saved) | "Added" is shown even when nothing was saved | UI | High |
| [UI-04](#ui-04-show-active-only-still-lists-inactive-towers) | "Show Active Only" still lists inactive towers (caused by API-01) | UI | High |
| [API-04](#api-04-names-sent-as-numbers-or-arrays-are-silently-converted) | Names sent as numbers or arrays are silently converted | API | Medium |
| [API-05](#api-05-duplicate-names-get-through-with-a-case-or-whitespace-change) | Duplicate names get through with a case or whitespace change | API | Medium |
| [API-07](#api-07-unknown-tower-id-returns-200-with-an-empty-object) | Unknown tower id returns 200 with an empty object | API | Medium |
| [API-08](#api-08-client-errors-are-reported-as-500-internal-server-error) | Client errors are reported as 500 Internal Server Error | API | Medium |
| [UI-03](#ui-03-sort-by-height-orders-values-as-text) | Sort by height orders values as text | UI | Medium |
| [UI-05](#ui-05-add-tower-form-has-no-validation) | Add Tower form has no validation | UI | Medium |
| [UI-06](#ui-06-failed-requests-are-not-reported-to-the-user) | Failed requests are not reported to the user | UI | Medium |
| [UI-07](#ui-07-active-filter-is-lost-after-adding-a-tower) | Active filter is lost after adding a tower | UI | Low |

## 4. Defect reports

Every report assumes the environment in section 2 and a fresh database: stop the app, delete `data.sqlite*`, then run `npm start`. The curl commands are copied from the evidence log.

### API-01 Status filter is ignored

**Area:** API, `GET /api/towers?status=` · **Severity:** High

**Steps**
1. `curl -i "http://localhost:3000/api/towers?status=active"`
2. Repeat with `status=inactive` and `status=decommissioned`.

**Expected:** `status=active` returns Alpha and Gamma only. `status=inactive` returns Beta only. A status no tower has returns `[]`.

**Actual:** Every request returns all three towers, including Beta (`inactive`) for the active filter (A2, A3, A4).

```
$ curl -s -i 'http://localhost:3000/api/towers?status=active'
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8

[{"id":1,"name":"Alpha","height_m":80,"status":"active"},{"id":2,"name":"Beta","height_m":120,"status":"inactive"},{"id":3,"name":"Gamma","height_m":100,"status":"active"}]
```

![Network tab: active filter returns Beta](evidence/devtools/01-api01-filter-network.png)

**Root cause:** The query reads `WHERE status = ? OR 1=1` ([server.js:38](server.js#L38)), so the condition is always true. This is a logic error, not SQL injection: the status value is bound as a parameter (see section 5).

**Impact:** Any consumer that filters by status gets inactive towers labelled as active. That includes the UI (UI-04) and anything that plans work against active sites.

---

### API-02 Create returns 201 Created when nothing was saved

**Area:** API, `POST /api/towers` · **Severity:** Critical

**Steps**
1. `curl -s http://localhost:3000/api/towers/summary` and note `total`.
2. `curl -i -X POST http://localhost:3000/api/towers -H "Content-Type: application/json" -d '{"name":"Alpha","height_m":50,"status":"active"}'`
3. Repeat step 1.

**Expected:** 409 Conflict, because Alpha already exists. In general, a request that writes no row should not get a 2xx: missing or wrong-type fields should get 400, and a body that isn't JSON should get 415.

**Actual:** 201 Created with `{"id":0,"note":"created"}`, and `total` doesn't change (D3, D4). Every insert the database rejects gets the same answer:

| Probe | Request | Response |
|---|---|---|
| D3 | `{"name":"Alpha","height_m":50,"status":"active"}` (duplicate name) | 201 `{"id":0,"note":"created"}` |
| E1 | `{}` | 201 `{"id":0,"note":"created"}` |
| E2 | `{"name":"NoHeight","status":"active"}` | 201 `{"id":0,"note":"created"}` |
| E3 | `{"height_m":50,"status":"active"}` | 201 `{"id":0,"note":"created"}` |
| E4 | `{"name":"NullHeight","height_m":null}` | 201 `{"id":0,"note":"created"}` |
| E5 | `{"name":{"a":1},"height_m":10}` | 201 `{"id":0,"note":"created"}` |
| E8 | `{"name":"BoolHeight","height_m":true}` | 201 `{"id":0,"note":"created"}` |
| E9, E10, G3 | JSON sent as `text/plain`, no body, XML body | 201 `{"id":0,"note":"created"}` |

The same request from the UI, in Chrome's Network tab: `POST /api/towers` answered `201 Created` while the table still holds four towers.

![Network tab: duplicate POST returns 201 Created](evidence/devtools/02b-api02-duplicate-headers.png)

**Root cause:** The `catch` around the insert answers 201 for every failure ([server.js:87](server.js#L87)).

**Impact:** The client, and the UI (UI-02), believe the tower was registered. The record is lost and nothing reports it. A client that stores the returned id will also keep `0` as if it were a real id.

---

### API-03 Create accepts and stores invalid values

**Area:** API, `POST /api/towers` · **Severity:** High

**Steps:** POST each body below to `/api/towers` with `Content-Type: application/json`, then `GET /api/towers`.

**Expected:** 400 with a message naming the field. The rules I assumed:
- `name` is a non-empty string after trimming, of reasonable length (for example, up to 100 characters).
- `height_m` is a positive whole number in a realistic range (for example, 1 to 1000).
- `status` is exactly `active` or `inactive`.

**Actual:** All of these are stored and answered with 201 Created (F1 to F14). The "stored" column is what `GET /api/towers` returned afterwards (H1).

| Probe | Input | Stored |
|---|---|---|
| F1 | `"height_m": -50` | `-50` |
| F2 | `"height_m": 0` | `0` |
| F3 | `"height_m": 12.5` | `12.5` |
| F4 | `"height_m": "abc"` | `"abc"` |
| F5 | `"height_m": ""` | `""` |
| F7 | `"height_m": 1e309` | infinity, which the API returns as `null` |
| F8 | `"height_m": 2147483648000` | `2147483648000` |
| F9 | `"status": "banana"` | `"banana"` |
| F10 | `"status": "Active"` | `"Active"` |
| F11 | `"status": ""` | silently changed to `"inactive"` |
| F12 | `"name": ""` | `""` |
| F13 | `"name": "   "` | `"   "` |
| F14 | `name` of 1000 characters | stored in full |

**Root cause:** Nothing is validated before the insert ([server.js:83](server.js#L83)). SQLite doesn't enforce column types: a column declared `INTEGER NOT NULL` still accepts text, decimals and infinity. The `status || 'inactive'` fallback hides an empty status instead of rejecting it.

**Impact:** Bad records corrupt every figure built on top of them. At the end of the API session the summary returned the following (H2):

```
{"total":24,"tallCount":24,"activeCount":18,"avgHeight":null}
```

The one infinite height makes `AVG()` infinite, which JSON can't represent, so `avgHeight` is sent as `null` to every client. The tower stored as `"Active"` is missing from `activeCount`.

**Database evidence:** [Section 6](#api-03-what-the-invalid-requests-left-in-the-table). It lists the 12 invalid rows with their stored types, and shows that these values would also distort a corrected `tallCount`.

---

### API-04 Names sent as numbers or arrays are silently converted

**Area:** API, `POST /api/towers` · **Severity:** Medium

**Steps**
1. `curl -i -X POST http://localhost:3000/api/towers -H "Content-Type: application/json" -d '{"name":12345,"height_m":10}'`
2. `GET /api/towers/{id from step 1}`

**Expected:** 400, because `name` should be a string. If numeric names were meant to be allowed, the stored name should be `"12345"`.

**Actual:** 201 Created, and the name is stored as `"12345.0"` (E7, id 8). A name sent as an array, `["ArrayName"]`, is also accepted and stored as `"ArrayName"` (E6, id 7).

**Root cause:** better-sqlite3 binds JavaScript numbers as floating point, and the `TEXT` column turns `12345.0` into the string `"12345.0"`. It also unpacks array arguments into the statement's parameters, so a one-element array works as if it were a string.

**Impact:** Tower site codes are often numeric. A client that sends the code as a number gets a different name stored, and a later create with the string `"12345"` won't be caught as a duplicate.

---

### API-05 Duplicate names get through with a case or whitespace change

**Area:** API, `POST /api/towers` · **Severity:** Medium

**Steps:** With Alpha present, POST `{"name":"alpha","height_m":80,"status":"active"}`, then `{"name":"Alpha ","height_m":80,"status":"active"}` (with a trailing space).

**Expected:** 409 for both. This assumes a tower name identifies one physical site, which should be confirmed with the product owner.

**Actual:** 201 for both, and both are stored (D5 as id 5, D6 as id 6). Three records now refer to "Alpha".

**Root cause:** The `UNIQUE` constraint on `name` is case-sensitive, and neither the API nor the UI trims names.

**Impact:** One site can have several records, so counts, reports and any later change to the site can be split across them.

---

### API-06 Summary `tallCount` counts every tower

**Area:** API, `GET /api/towers/summary` · **Severity:** High

**Steps:** On the seed data, run `curl -i http://localhost:3000/api/towers/summary`.

**Expected:** `tallCount: 1`. Only Beta (120 m) is over 100 m. Gamma, at exactly 100 m, is on the boundary and doesn't count.

**Actual:** `tallCount` is 3 (B1). It always equals `total`: 4 of 4 after D1 (D4), and 24 of 24 at the end of the session (H2).

```
$ curl -s -i http://localhost:3000/api/towers/summary
HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8

{"total":3,"tallCount":3,"activeCount":2,"avgHeight":100}
```

**Root cause:** `COUNT(height_m > 100)` ([server.js:53](server.js#L53)) counts every row where the expression isn't null. The comparison returns 0 or 1, never null, so every row is counted. `SUM(height_m > 100)`, or `COUNT(*) ... WHERE height_m > 100`, would give the intended number.

**Impact:** Every report built on this figure overstates the number of tall towers, on every call.

**Database evidence:** [Section 6](#api-06-the-database-has-one-tall-tower-the-api-reports-three). The table holds one tower taller than 100 m, and running the API's own expression against it returns 3.

---

### API-07 Unknown tower id returns 200 with an empty object

**Area:** API, `GET /api/towers/:id` · **Severity:** Medium

**Steps:** `curl -i http://localhost:3000/api/towers/9999`

**Expected:** 404 with a JSON error body. A non-numeric id could reasonably get 400 instead.

**Actual:** 200 with `{}` for `9999`, `0`, `-1`, `abc`, `1.5` and `1 OR 1=1` (C2 to C6, C8).

**Root cause:** When no row is found, [server.js:68](server.js#L68) sends `{}` instead of a 404.

**Impact:** A client can't tell a missing tower from a real record without inspecting the body. `{}` is truthy in JavaScript, so a check like `if (tower)` passes.

---

### API-08 Client errors are reported as 500 Internal Server Error

**Area:** API, error handling · **Severity:** Medium

**Steps**
1. Malformed JSON: `curl -i -X POST http://localhost:3000/api/towers -H "Content-Type: application/json" -d "{bad json"`
2. A body over the 100 kB parser limit:
   `node -e "process.stdout.write(JSON.stringify({name:'Big',height_m:10,pad:'x'.repeat(110*1024)}))" > big.json`, then
   `curl -i -X POST http://localhost:3000/api/towers -H "Content-Type: application/json" --data-binary @big.json`
3. A repeated query parameter: `curl -i "http://localhost:3000/api/towers?status=active&status=inactive"`

**Expected:** 400, 413 and 400, each with a JSON error that explains the problem.

**Actual:** Steps 1 and 2 return 500 `{"error":"server"}` (G1, G2). Step 3 returns 500 `{"error":"unexpected"}` (A5). The server console shows:

```
SyntaxError: Expected property name or '}' in JSON at position 1 (line 1 column 2)
PayloadTooLargeError: request entity too large
```

Step 3 logs nothing.

![Console: malformed JSON returns 500](evidence/devtools/05-api08-malformed-json-console.png)

**Root cause:** Express's JSON parser marks these errors with status 400 and 413, but the error handler ([server.js:97](server.js#L97)) always sends 500. A repeated query parameter arrives as an array, which the database driver rejects (`RangeError: Too many parameter values were provided`). The route's `catch` turns that into a 500 without logging it.

**Impact:** Client mistakes look like server failures. They set off 5xx alerts and invite pointless retries, and the case with no log line is hard to diagnose.

---

### UI-01 Tower names are rendered as HTML (stored XSS)

**Area:** UI, towers table · **Severity:** Critical

**Steps**
1. Open http://localhost:3000.
2. Add a tower named `<img src=x onerror=alert(document.domain)>` with height 10, and click Create.
3. Reload the page.

**Expected:** The name appears as literal text.

**Actual:** The browser creates an `<img>` element, and its `onerror` handler runs. An alert reading "localhost" appears after the create and again on every later page load (U8). The name cell's HTML is `<img src="x" onerror="alert(document.domain)">`, and the console shows the failed image request:

```
[console.error] Failed to load resource: the server responded with a status of 404 (Not Found)  (/x)
[dialog:alert] "localhost"
```

![Chrome: the injected script runs and shows an alert](evidence/devtools/03-ui01-xss-alert.png)
![Chrome: broken image in the name cell, 404 for /x in the console](evidence/devtools/03b-ui01-xss-console.png)

**Root cause:** Each row is built with `innerHTML` from unescaped values ([index.html:54](public/index.html#L54)). The API storing the string as-is (F15) is acceptable on its own. The fault is in how the page renders it. `id`, `height_m` and `status` are inserted the same way, and API-03 lets any string into those fields too.

**Impact:** Anyone who can add a tower can run script in every colleague's browser while they use this internal tool. That script can create or change records through the API as that user, or alter what the page shows.

---

### UI-02 "Added" is shown even when nothing was saved

**Area:** UI, Add Tower form · **Severity:** High

**Steps:** Enter the name Alpha (which already exists) and height 50, then click Create. Watch the Network tab.

**Expected:** An error saying the name already exists, and no success message.

**Actual:** The page shows "Added" in green. The POST returns 201 `{"id":0,"note":"created"}`, and the table still has three rows (U4). Submitting an empty form a second time, which is a duplicate empty name, gives the same result (U5).

```
[network] POST /api/towers  body={"name":"Alpha","height_m":"50","status":"active"}  ->  201 {"id":0,"note":"created"}
message shown: "Added"   rows before=3 after=3
```

![Duplicate shows Added](evidence/ui/u4-duplicate-shows-added.png)
![Network tab: POST response id 0](evidence/devtools/02-ui02-duplicate-network.png)

**Root cause:** The submit handler sets the message without looking at the response ([index.html:87](public/index.html#L87)). Fixing API-02 alone won't fix this: the handler doesn't check `res.ok` either, so it would show "Added" for a 409 too.

**Impact:** An operator believes a tower was registered when it wasn't.

---

### UI-03 Sort by height orders values as text

**Area:** UI, "Sort by Height (desc)" · **Severity:** Medium

**Steps**
1. On the seed data, click "Sort by Height (desc)".
2. Add a tower with height 90, then click "Sort by Height (desc)" again.

**Expected:** 120, 100, 80 for step 1, and 120, 100, 90, 80 for step 2.

**Actual:** 80, 120, 100 for step 1 (U2). This happens to be the order the seed rows are already in, so the table looks unchanged, as if the button did nothing. Step 2 makes the fault visible: 90, 80, 120, 100.

![Sort result](evidence/ui/u2-sort-by-height.png)
![Console: heights after sort](evidence/devtools/04-ui03-sort-console.png)

**Root cause:** The heights are compared as strings with `localeCompare` ([index.html:68](public/index.html#L68)).

**Impact:** The tallest towers don't come first, and the order looks plausible enough that nobody notices. Text and negative heights let in by API-03 make the order less predictable still.

---

### UI-04 "Show Active Only" still lists inactive towers

**Area:** UI, "Show Active Only" · **Severity:** High · **Caused by:** API-01

**Steps:** Click "Show Active Only".

**Expected:** Only Alpha and Gamma.

**Actual:** Beta (`inactive`) is still listed (U3). The page sends the correct request, `GET /api/towers?status=active`, but the response is wrong.

![Show Active Only](evidence/ui/u3-show-active-only.png)

**Root cause:** API-01. No separate UI change is needed. This report exists so the UI behaviour gets checked when API-01 is fixed.

---

### UI-05 Add Tower form has no validation

**Area:** UI, Add Tower form · **Severity:** Medium

**Steps**
1. Leave name and height empty, and click Create.
2. Enter the name NegativeFromUI and height -15, and click Create.
3. Enter height 0.5, and click Create.

**Expected:** The form blocks an empty name, an empty height and a height that isn't positive, and trims the name. Its rules match the API's.

**Actual**
1. A tower with an empty name and an empty height is saved as id 4 (U5).
2. The tower is saved with height -15 (U6).
3. The browser blocks it with "Please enter a valid value. The two nearest valid values are 0 and 1." That happens only because `type="number"` defaults to a step of 1. The API accepts 12.5 (F3), so the two layers disagree on what's valid.

![Empty form saved as a tower](evidence/ui/u5-empty-form-saved.png)

**Root cause:** The inputs have no `required` or `min` attributes, and the handler sends the raw values ([index.html:77-78](public/index.html#L77-L78)).

**Impact:** The same bad data as API-03, entered through the UI by people who aren't trying to break anything.

---

### UI-06 Failed requests are not reported to the user

**Area:** UI, towers table and Add Tower form · **Severity:** Medium

**Steps**
1. Server error: make `GET /api/towers` return 500, then click Refresh. I simulated this with Playwright's `page.route` (U9), because the UI never sends the one request that produces a real 500 (API-08, step 3).
2. Network failure: in the DevTools Network tab, right-click the `towers` request, choose "Block request URL", then reload the page.
3. With the block still on, fill in the Add Tower form and click Create.

**Expected:** An error message, with the last good data kept or clearly marked as out of date.

**Actual**
1. The table is emptied. The console shows `TypeError: data is not iterable`, and no message appears (U9).
2. The table is empty, as if there were no towers, and no message appears. The console shows `Request was blocked by DevTools` and `Uncaught (in promise) TypeError: Failed to fetch`. The stack trace points to the `fetch` in `load()` (line 48), called from the page-load call on line 91. If the block is applied after the page has loaded and Refresh is clicked, the old rows stay in place, again with no message.
3. Nothing visible happens: no message, no change to the form. The console shows `Uncaught (in promise) TypeError: Failed to fetch` at `HTMLFormElement.<anonymous>` line 81, the create request. The handler throws there, before it reaches the line that would show "Added" (line 87), so the user gets no feedback at all.

![Table emptied after a failed request](evidence/ui/u9-list-error-empties-table.png)
![Request blocking on page load: Failed to fetch](evidence/devtools/06-ui06-blocked-request.png)
![Request blocking on create: no feedback](evidence/devtools/06b-ui06-blocked-create.png)

**Root cause:** Neither `load()` nor the submit handler checks `res.ok` or handles a rejected `fetch` ([index.html:46-57](public/index.html#L46-L57), [index.html:81](public/index.html#L81)).

**Impact:** During a backend problem, the page shows an empty inventory or old data, and a create either gives no feedback or claims success (UI-02). None of these looks like an error.

---

### UI-07 Active filter is lost after adding a tower

**Area:** UI, Add Tower form · **Severity:** Low

**Steps:** Click "Show Active Only", add a tower, and watch the Network tab.

**Expected:** The list stays filtered, and the form clears after a successful save.

**Actual:** The reload after the create requests `GET /api/towers` without `?status=active`, so the filter is dropped. The name and height keep their values (U7), so a second click resubmits the same tower, and UI-02 shows "Added" again.

**Root cause:** The submit handler calls `load()` without the current filter ([index.html:88](public/index.html#L88)).

**Note:** API-01 hides this at the moment, because the filter returns everything anyway. It is visible in the Network tab.

## 5. Observations (not raised as defects)

- **No SQL injection found.** Every query binds its parameters. Injection strings in the status filter, the id path and the name (A6, C8, F16) were treated as plain values. F16 stored `Robert'); DROP TABLE towers;--` as a name, and the table was unaffected.
- **`/api/towers/01` returns tower 1** (C7). SQLite compares the text `"01"` with the integer column as a number. It's harmless, but it shows ids aren't validated.
- **Numeric strings for height become integers** (F6: `"150"` is stored as `150`). This is why the UI works even though it sends height as a string ([index.html:78](public/index.html#L78)). It's fragile, because `"abc"` goes down the same path unconverted (F4).
- **Unknown routes and methods return Express's HTML 404 page**, not JSON (G4, G5). There's no update or delete endpoint, so bad records can only be removed in the database itself.
- **Responses include `X-Powered-By: Express`.** It's a minor hardening item.
- **Console noise.** Chrome logs `GET /favicon.ico 404 (Not Found)` on every page load, because the app serves no icon. It's harmless, but it puts an error in the console of a healthy page, which makes real errors easier to miss. Apart from that, the only console errors came from UI-01 and UI-06. The `[DEFAULT]: WARN` lines from `libs.chunk.js` visible in some DevTools screenshots come from a browser extension, not from the app, which has no script files of its own.

## 6. SQL evidence

The queries are in [sql/](sql/), and you run them with `node scripts/query.js <file>`. The script opens `data.sqlite` read-only, so it can't change data, and it needs no SQLite tools installed. The full output is in [evidence/sql-evidence.log](evidence/sql-evidence.log). To regenerate it, start the app on a fresh database and run `bash scripts/sql-evidence.sh`.

### API-06: the database has one tall tower, the API reports three

On a fresh database, the API reports:

```
$ curl -s http://localhost:3000/api/towers/summary
{"total":3,"tallCount":3,"activeCount":2,"avgHeight":100}
```

Query ([sql/api-06-tall-count.sql](sql/api-06-tall-count.sql)), first the rows:

```sql
SELECT id, name, height_m, height_m > 100 AS taller_than_100m
FROM towers
ORDER BY id;
```

| id | name | height_m | taller_than_100m |
| --- | --- | --- | --- |
| 1 | Alpha | 80 | 0 |
| 2 | Beta | 120 | 1 |
| 3 | Gamma | 100 | 0 |

Then the correct count next to the expression `server.js` uses:

```sql
SELECT COUNT(*)              AS total_towers,
       SUM(height_m > 100)   AS taller_than_100m,
       COUNT(height_m > 100) AS api_tallCount_expression
FROM towers;
```

| total_towers | taller_than_100m | api_tallCount_expression |
| --- | --- | --- |
| 3 | 1 | 3 |

The table holds one tower taller than 100 m: Beta. Gamma, at exactly 100 m, is correctly left out. The API reports 3. The last column runs the API's own expression and also gets 3, which confirms the root cause: `COUNT()` counts every row where the comparison is not NULL, and a comparison returns 0 or 1, never NULL. `SUM(height_m > 100)` gives the intended number.

### API-03: what the invalid requests left in the table

This query ([sql/api-03-invalid-rows.sql](sql/api-03-invalid-rows.sql)) was run after replaying the API exploration probes on a fresh database. The ids therefore match [evidence/api-exploration.log](evidence/api-exploration.log): rows 9–13, 15–18 and 20–22 come from probes F1–F5, F7–F10 and F12–F14.

```sql
SELECT id,
       quote(substr(name, 1, 20)) AS name_first_20_chars,
       length(name)               AS name_length,
       quote(height_m)            AS height_m,
       typeof(height_m)           AS height_type,
       quote(status)              AS status
FROM towers
WHERE typeof(height_m) <> 'integer'
   OR height_m NOT BETWEEN 1 AND 1000
   OR trim(name) = ''
   OR length(name) > 100
   OR status NOT IN ('active', 'inactive')
ORDER BY id;
```

| id | name_first_20_chars | name_length | height_m | height_type | status |
| --- | --- | --- | --- | --- | --- |
| 9 | 'Neg' | 3 | -50 | integer | 'active' |
| 10 | 'Zero' | 4 | 0 | integer | 'active' |
| 11 | 'Decimal' | 7 | 12.5 | real | 'active' |
| 12 | 'TextHeight' | 10 | 'abc' | text | 'active' |
| 13 | 'EmptyHeight' | 11 | '' | text | 'active' |
| 15 | 'Infinite' | 8 | 9.0e+999 | real | 'active' |
| 16 | 'Huge' | 4 | 2147483648000 | integer | 'active' |
| 17 | 'Banana' | 6 | 10 | integer | 'banana' |
| 18 | 'CaseStatus' | 10 | 10 | integer | 'Active' |
| 20 | '' | 0 | 10 | integer | 'active' |
| 21 | '   ' | 3 | 10 | integer | 'active' |
| 22 | 'NNNNNNNNNNNNNNNNNNNN' | 1000 | 10 | integer | 'active' |

- The column is declared `INTEGER NOT NULL`, yet it holds a `real` (12.5) and `text` values (`'abc'`, `''`). SQLite doesn't enforce declared types, so the API is the only place these values could have been rejected.
- `1e309` is stored as `9.0e+999`, which is infinity. That's why the API returns its height as `null`, and why `avgHeight` is `null` in the summary for this data: `{"total":24,"tallCount":24,"activeCount":18,"avgHeight":null}`.
- The query can't see probe F11, an empty status. The API silently replaced it with `'inactive'` (row 19), which looks valid in the table. Only the API test catches that case.

The same data also breaks a corrected `tallCount`:

```sql
SELECT id, quote(height_m) AS height_m, typeof(height_m) AS height_type
FROM towers
WHERE height_m > 100
ORDER BY id;
```

| id | height_m | height_type |
| --- | --- | --- |
| 2 | 120 | integer |
| 12 | 'abc' | text |
| 13 | '' | text |
| 14 | 150 | integer |
| 15 | 9.0e+999 | real |
| 16 | 2147483648000 | integer |

SQLite sorts every text value above every number, so `'abc'` and `''` count as taller than 100 m. With API-06 fixed, the summary would report 6 tall towers here, but only Beta (120) and row 14 (sent as the string `"150"` and stored as the number 150) are real heights. API-06 has to be fixed together with API-03 to give a correct figure.

## 7. Test automation

Playwright with TypeScript. API tests use Playwright's `request` fixture; UI tests drive Chromium. One command runs everything: `npm test` starts the app, runs 56 tests in about 8 seconds, and stops the app.

### Running the tests

| Command | What it does |
|---|---|
| `npm test` | All tests. Known defects are expected and the run is green. |
| `npm run test:strict` | The same tests, but every known defect is reported as a failure. Today: 46 failed, 6 passed, 4 skipped. |
| `npm run test:api` / `npm run test:ui` | One layer only. |
| `npx playwright test --grep @known-bug` | Only the tests that cover a reported defect. |
| `npm run report` | Opens the HTML report from the last run. |
| `npm run typecheck` | Type-checks the test code. |

### Structure

```
playwright.config.ts      three projects (helpers, api, ui); starts the app on port 3100
tests/
  support/
    db.ts                 opens data.sqlite, resets it to the seed rows, reads rows back
    fixtures.ts           db fixture (resets before every test) and towersPage fixture
    known-bug.ts          knownBug() helper, see below
    known-bug.spec.ts     tests for the helper itself
    towers-page.ts        page object for the towers page
  api/                    one spec per endpoint, plus error handling
  ui/towers.spec.ts       browser flows
```

### Design decisions and trade-offs

**Known defects: assert the correct behaviour, invert only that assertion.** Every defect test is written against the behaviour the service should have. The final assertion goes through `knownBug('API-01', () => ...)`. If the assertion fails, the defect is still there and the test passes, with a `known-bug` annotation in the report. If it passes, the defect has been fixed, and the test fails with "API-01 no longer reproduces", so someone turns it into a plain assertion and updates this document. Any error that isn't an assertion failure, such as a timeout or a selector that matches nothing, is rethrown. I chose this over the alternatives:

- `test.fail()` inverts the whole test, so a server that never started, or a typo in a locator, would also show as a pass. `knownBug()` inverts one assertion and nothing else. [known-bug.spec.ts](tests/support/known-bug.spec.ts) checks this: a still-present defect passes, a fixed one fails, and a plain `TypeError` is never swallowed.
- Leaving the tests red means a build that is always failing. People stop reading it, and a new regression hides among the known failures.
- Asserting the buggy behaviour, for example `expect(status).toBe(201)` for a duplicate, would record the defect as if it were the requirement.

`npm run test:strict` sets `KNOWN_BUGS=fail`, which makes the helper run the assertions normally. That's the view for a defect review: every defect as a red test with an expected-versus-actual diff.

**Each test checks what must stay true, as an ordinary assertion.** For example, the API-02 tests confirm through the database that nothing was written, which is true today and must stay true after a fix, before handing the status code to `knownBug()`. UI-04 checks that the page requests `?status=active`. That locates the fault in the API rather than the page.

**Test data: every test starts from the same three rows.** An automatic fixture resets `data.sqlite` before each test with SQL: it deletes the towers, restarts the id counter and inserts Alpha, Beta and Gamma. Tests don't depend on run order, ids are always 1, 2 and 3, and the next one is 4. I reset through SQL instead of deleting the file because Windows won't delete a file the app has open. That came up during exploration, when `npm start` was holding it.

The trade-offs:
- The tests share `data.sqlite` with `npm start`, so running them removes any towers added by hand.
- One shared file means tests run one at a time (`workers: 1`). At this size the whole suite takes about 8 seconds, so it doesn't matter. For a larger suite, the database path would need to be configurable (an app change), so each worker could have its own file and run in parallel.
- The seed rows are written into the tests rather than taken from the app. Tests should own their data, but if the app's seed changes, the tests won't follow it.

**Database checks back up what the API claims.** The `db` fixture also reads rows back. Tests use it to confirm that "nothing was saved" (API-02, UI-02), that valid heights are stored as integers, and that invalid values are not stored at all (API-03, which fails today). The UI sends height as a string, so the "adds a valid tower" test checks that it was stored as the integer 90.

**A separate server.** Playwright starts `node server.js` on port 3100 (`reuseExistingServer: false`), so a test run never talks to a developer's instance on port 3000.

**Waiting on events, not timers.** The page object waits for the API response an action triggers, then for the table to show as many rows as that response contained. There are no fixed sleeps. Two checks have to prove something did *not* happen: UI-05 (no create request leaves the browser) and UI-06 (no error message appears). Those wait for at most one second.

**Fault injection for UI-06.** The only real 500 on the list endpoint comes from a repeated `?status=` parameter, which the UI never sends. The test uses `page.route` to answer the page's request with a 500 instead.

**UI-01 checks the DOM, not a dialog.** The payload sets a flag instead of calling `alert()`, and the test checks that the name cell contains no HTML elements and that its text equals the input. That is deterministic and needs no timing.

**Negative and boundary cases are tables.** Rows of input and expected status, with each row reported as its own test. Adding a case is one line.

**No retries.** The suite is deterministic by design, and a retry would hide flakiness instead of exposing it. To check stability, I ran it five times in a row (`--repeat-each=5`): 280 of 280 passed.

**Locators.** Buttons and inputs are found by role and label (`getByRole`, `getByLabel`), the way a user finds them. The table has no accessible names, so its cells use the `#grid` id.

### Coverage

| Defect | Severity | Automated tests |
|---|---|---|
| API-01 | High | 3: active, inactive and an unknown status. UI-04 covers the page. |
| API-02 | Critical | 9 requests that save nothing, each also checking the database |
| API-03 | High | 13 invalid values |
| API-04 | Medium | 2: number and array names |
| API-05 | Medium | 2: case and trailing-space variants |
| API-06 | High | 2: seed data, and the 100 m boundary |
| API-07 | Medium | 5 ids |
| API-08 | Medium | 3: malformed JSON, oversized body, repeated parameter |
| UI-01 | Critical | 1 |
| UI-02 | High | 1 |
| UI-03 | Medium | 1 |
| UI-04 | High | 1 |
| UI-05 | Medium | 2: empty fields, negative height |
| UI-06 | Medium | 1: failed list request. The failed-create case was reproduced manually. |
| UI-07 | Low | Not automated. It's low impact, API-01 hides it, and it was reproduced manually. |

Six baseline tests pass today and protect behaviour that works: listing towers, reading one by id, creating a valid tower, the summary's `total`, `activeCount` and `avgHeight`, the page listing towers, and the page adding a valid tower.

### With more time

- A configurable database path, so tests can run in parallel with a database per worker.
- Response schema checks for every endpoint.
- Accessibility checks on the page (axe).
- Firefox and WebKit projects for the UI tests.

## 8. CI quality gate

[.github/workflows/tests.yml](.github/workflows/tests.yml) runs on GitHub Actions for every push to any branch, for pull requests to `main`, and on demand from the Actions tab. It is one job on `ubuntu-latest`:

| Step | Why |
|---|---|
| `npm ci` | Installs exactly what `package-lock.json` records, and fails if the lock file and `package.json` disagree. |
| `npm run typecheck` | Takes a few seconds, so it runs first: broken test code fails the build before the browser download. |
| `npx playwright install --with-deps chromium` | Only the browser the UI project uses, plus the Linux libraries it needs. |
| `npm test` | The same command as locally. Playwright starts the app on port 3100 and resets the database before each test. |
| Write job summary | Runs even when tests failed, so a red build still explains itself. |
| Upload artifacts | The HTML report on every run. Traces and screenshots only when something failed. |

### How the results are surfaced

- **The check.** The commit or pull request shows green or red, from the exit code of `npm test`.
- **Annotations.** When `CI` is set, the config adds Playwright's `github` reporter. It writes one annotation per failed test, with the file and line of the assertion that failed, and they are listed on the run page.
- **Job summary.** [scripts/ci-summary.js](scripts/ci-summary.js) reads Playwright's JSON report and writes Markdown to the run's summary page. It shows the totals, each failed test with "expected X, received Y", and how many tests still reproduce each known defect. A reviewer can see where things stand without downloading anything. On a green run today it lists 14 defects across 46 tests (UI-07 is not automated).
- **Artifacts.** `playwright-report` is the full HTML report. `test-results` holds the trace of each failed test, which opens with `npx playwright show-trace`. Both are kept for 14 days.

### What green means

The default run treats the reported defects as known (section 7), so a green build means three things. Nothing that works today has regressed. Every known defect still behaves as reported. The tests themselves ran properly. The build goes red when:

- a baseline test fails, which is a regression;
- a defect test breaks for some other reason, such as a timeout or a missing element, because `knownBug()` rethrows anything that isn't an assertion failure;
- a defect is fixed. Its test fails with "no longer reproduces", on purpose, so the fix, the test and this document change together.

Strict mode is not run in CI. With the defects unfixed it would always be red, and a gate that is always red stops anyone reading it, the same problem section 7 describes. Once fixes start landing, a scheduled strict run would show how many defects are left.

### Other choices

- **Least privilege.** `permissions: contents: read`. The job only reads the code, so its token can't push, comment or change settings.
- **Only the latest commit.** `concurrency` with `cancel-in-progress` cancels an older run on the same branch when a newer push arrives.
- **A time limit.** `timeout-minutes: 15`. The suite takes under 10 seconds, so a hung server is stopped after 15 minutes instead of GitHub's default of 6 hours.
- **Caching.** npm's download cache is restored by `setup-node`, keyed on the lock file. Browsers are not cached: Playwright's documentation advises against it, because restoring the cache takes about as long as the download and the Linux libraries have to be installed either way.
- **Node 24**, the version I tested on locally. `engines` allows 22 and later.
- **No retries, no `test.only`.** `retries: 0` applies in CI too, so a flaky test shows as a failure. `forbidOnly` fails the build if a `test.only` is committed by mistake, instead of quietly running one test.
- **Making it a gate.** The workflow reports a status. For it to block merges, the `Type-check and Playwright tests` check has to be marked as required in the repository's branch protection rules for `main`. That is a repository setting, not something the workflow file can do.

### Found while setting up CI: a clean install tried to compile better-sqlite3

Before pushing the workflow, I rehearsed the CI install locally: a fresh copy of the repository, then `npm ci`. It failed. npm ran `node-gyp rebuild` for `better-sqlite3`, and `node-gyp` stopped because it couldn't find Python.

The cause: `better-sqlite3` has a `binding.gyp` file and no install script of its own, so npm assumes `node-gyp rebuild` is its install script. Version 13 doesn't need that step. It ships ready-built binaries for Linux, macOS and Windows in `prebuilds/` and always loads them from there. My existing `node_modules` had never run the step, which is why the tests passed on my machine. npm 11 had warned about it at install time ("install scripts not yet covered by allowScripts"), and I had read the warning as harmless.

GitHub's Ubuntu runners include Python and a compiler, so the step would probably have succeeded there. It would still have compiled SQLite from source on every run for nothing. The bigger problem was for anyone cloning the repository onto a machine without build tools: the setup steps in the README would have failed. The fix is one entry in `package.json`, written by `npm deny-scripts better-sqlite3`:

```json
"allowScripts": { "better-sqlite3": false }
```

It blocks that one package's compile step and nothing else. After the change, a clean `npm ci` finishes in about a second, the module loads, and no `build/` directory is created. It's a small issue, but it's the reason to rehearse CI before relying on it: "works on my machine" was hiding a broken first install.
