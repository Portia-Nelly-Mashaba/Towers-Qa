#!/usr/bin/env bash
# Exploratory API probes used for Task 1. Prints each curl command and its response
# (noisy headers stripped). Run against a fresh database:
#   bash scripts/exploration/explore-api.sh > evidence/api-exploration.log
BASE="${BASE:-http://localhost:3000}"
PAYLOADS="$(mktemp -d)"
mkdir -p "$PAYLOADS"

# Generated payloads that are too long to show inline
node -e "process.stdout.write(JSON.stringify({name:'N'.repeat(1000),height_m:10,status:'active'}))" > "$PAYLOADS/long-name.json"
node -e "process.stdout.write(JSON.stringify({name:'Big',height_m:10,pad:'x'.repeat(110*1024)}))" > "$PAYLOADS/oversized.json"
node -e "process.stdout.write(JSON.stringify({name:'Robert'+String.fromCharCode(39)+'); DROP TABLE towers;--',height_m:10,status:'active'}))" > "$PAYLOADS/sql-name.json"

probe() {
  local label="$1" cmd="$2"
  echo "### $label"
  echo "\$ $cmd"
  (cd "$PAYLOADS" && eval "$cmd") | tr -d '\r' | grep -viE '^(date|etag|connection|keep-alive|content-length|x-powered-by):'
  printf '\n\n'
}
post() { probe "$1" "curl -s -i -X POST $BASE/api/towers -H 'Content-Type: application/json' -d '$2'"; }

echo "# API exploration log"
echo "# Target: $BASE   Run at: $(date -u +'%Y-%m-%dT%H:%M:%SZ')"
echo

echo "## A. GET /api/towers (list and status filter)"; echo
probe "A1 baseline list"                       "curl -s -i $BASE/api/towers"
probe "A2 filter status=active"                "curl -s -i '$BASE/api/towers?status=active'"
probe "A3 filter status=inactive"              "curl -s -i '$BASE/api/towers?status=inactive'"
probe "A4 filter on a status nobody has"       "curl -s -i '$BASE/api/towers?status=decommissioned'"
probe "A5 status param repeated"               "curl -s -i '$BASE/api/towers?status=active&status=inactive'"
probe "A6 filter value with SQL in it"         "curl -s -i \"$BASE/api/towers?status=x%27%20OR%20%271%27%3D%271\""

echo "## B. GET /api/towers/summary"; echo
probe "B1 summary on seed data"                "curl -s -i $BASE/api/towers/summary"

echo "## C. GET /api/towers/:id"; echo
probe "C1 existing id"                         "curl -s -i $BASE/api/towers/1"
probe "C2 id that does not exist"              "curl -s -i $BASE/api/towers/9999"
probe "C3 id 0"                                "curl -s -i $BASE/api/towers/0"
probe "C4 negative id"                         "curl -s -i $BASE/api/towers/-1"
probe "C5 non-numeric id"                      "curl -s -i $BASE/api/towers/abc"
probe "C6 decimal id"                          "curl -s -i $BASE/api/towers/1.5"
probe "C7 zero-padded id"                      "curl -s -i $BASE/api/towers/01"
probe "C8 id with SQL in it"                   "curl -s -i '$BASE/api/towers/1%20OR%201=1'"

echo "## D. POST /api/towers: create and conflicts"; echo
post  "D1 valid tower"                         '{"name":"Delta","height_m":90,"status":"active"}'
probe "D2 read back the new tower"             "curl -s -i $BASE/api/towers/4"
post  "D3 duplicate name (Alpha exists)"       '{"name":"Alpha","height_m":50,"status":"active"}'
probe "D4 total after duplicate"               "curl -s -i $BASE/api/towers/summary"
post  "D5 same name, different case"           '{"name":"alpha","height_m":80,"status":"active"}'
post  "D6 same name, trailing space"           '{"name":"Alpha ","height_m":80,"status":"active"}'

echo "## E. POST /api/towers: missing fields and wrong types"; echo
post  "E1 empty object"                        '{}'
post  "E2 missing height_m"                    '{"name":"NoHeight","status":"active"}'
post  "E3 missing name"                        '{"height_m":50,"status":"active"}'
post  "E4 height_m null"                       '{"name":"NullHeight","height_m":null}'
post  "E5 name is an object"                   '{"name":{"a":1},"height_m":10}'
post  "E6 name is an array"                    '{"name":["ArrayName"],"height_m":10}'
post  "E7 name is a number"                    '{"name":12345,"height_m":10}'
post  "E8 height_m is boolean"                 '{"name":"BoolHeight","height_m":true}'
probe "E9 JSON body sent as text/plain"        "curl -s -i -X POST $BASE/api/towers -H 'Content-Type: text/plain' -d '{\"name\":\"PlainText\",\"height_m\":10}'"
probe "E10 no body at all"                     "curl -s -i -X POST $BASE/api/towers"

echo "## F. POST /api/towers: invalid values (boundaries)"; echo
post  "F1 negative height"                     '{"name":"Neg","height_m":-50,"status":"active"}'
post  "F2 zero height"                         '{"name":"Zero","height_m":0,"status":"active"}'
post  "F3 decimal height"                      '{"name":"Decimal","height_m":12.5,"status":"active"}'
post  "F4 text height"                         '{"name":"TextHeight","height_m":"abc","status":"active"}'
post  "F5 empty-string height"                 '{"name":"EmptyHeight","height_m":"","status":"active"}'
post  "F6 numeric string height"               '{"name":"StringNum","height_m":"150","status":"active"}'
post  "F7 height beyond double range (1e309)"  '{"name":"Infinite","height_m":1e309,"status":"active"}'
post  "F8 unrealistic height"                  '{"name":"Huge","height_m":2147483648000,"status":"active"}'
post  "F9 unknown status"                      '{"name":"Banana","height_m":10,"status":"banana"}'
post  "F10 status wrong case"                  '{"name":"CaseStatus","height_m":10,"status":"Active"}'
post  "F11 empty status"                       '{"name":"EmptyStatus","height_m":10,"status":""}'
post  "F12 empty name"                         '{"name":"","height_m":10,"status":"active"}'
post  "F13 whitespace-only name"               '{"name":"   ","height_m":10,"status":"active"}'
probe "F14 1000-character name"                "curl -s -i -X POST $BASE/api/towers -H 'Content-Type: application/json' --data-binary @long-name.json"
post  "F15 HTML/script in name"                '{"name":"<img src=x onerror=alert(document.domain)>","height_m":10,"status":"active"}'
probe "F16 SQL in name, sql-name.json = $(cat "$PAYLOADS/sql-name.json")" "curl -s -i -X POST $BASE/api/towers -H 'Content-Type: application/json' --data-binary @sql-name.json"

echo "## G. Error handling"; echo
probe "G1 malformed JSON"                      "curl -s -i -X POST $BASE/api/towers -H 'Content-Type: application/json' -d '{bad json'"
probe "G2 body over the 100kb parser limit"    "curl -s -i -X POST $BASE/api/towers -H 'Content-Type: application/json' --data-binary @oversized.json"
probe "G3 XML content type"                    "curl -s -i -X POST $BASE/api/towers -H 'Content-Type: application/xml' -d '<tower><name>X</name></tower>'"
probe "G4 DELETE (no such endpoint)"           "curl -s -i -X DELETE $BASE/api/towers/1"
probe "G5 unknown API route"                   "curl -s -i $BASE/api/nope"

echo "## H. State after exploration"; echo
probe "H1 full list"                           "curl -s -i $BASE/api/towers"
probe "H2 summary"                             "curl -s -i $BASE/api/towers/summary"
