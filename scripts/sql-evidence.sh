#!/usr/bin/env bash
# Regenerates the SQL evidence for SOLUTION.md section 6. Needs the app running on a fresh
# database (stop it, delete data.sqlite*, run npm start), then:
#   bash scripts/sql-evidence.sh > evidence/sql-evidence.log
BASE="${BASE:-http://localhost:3000}"
cd "$(dirname "$0")/.."

run() {
  echo "\$ $1"
  eval "$1"
  printf '\n\n'
}

echo "# SQL evidence log"
echo "# Target: $BASE   Run at: $(date -u +'%Y-%m-%dT%H:%M:%SZ')"
echo

echo "## 1. API-06 on the seed data"
echo
run "curl -s $BASE/api/towers/summary"
run "node scripts/query.js sql/api-06-tall-count.sql"

echo "## 2. API-03 after replaying the API exploration probes"
echo
run "bash scripts/exploration/explore-api.sh > /dev/null"
run "curl -s $BASE/api/towers/summary"
run "node scripts/query.js sql/api-03-invalid-rows.sql"
