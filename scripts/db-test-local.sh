#!/usr/bin/env bash
# Run the pgTAP suite on a throwaway local Postgres (no Docker needed).
# Requires: Postgres 15+ server binaries and the pgTAP extension (apt: postgresql-16-pgtap).
# CI runs the real thing with `supabase test db`.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)}"
TMP="$(mktemp -d)"
PORT="${PORT:-54329}"
RUN_AS=()
if [ "$(id -u)" = "0" ]; then RUN_AS=(runuser -u postgres --); chown postgres "$TMP"; fi

cleanup() { "${RUN_AS[@]}" "$PGBIN/pg_ctl" -D "$TMP/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$TMP"; }
trap cleanup EXIT

"${RUN_AS[@]}" "$PGBIN/initdb" -D "$TMP/data" -U postgres -A trust >/dev/null
"${RUN_AS[@]}" "$PGBIN/pg_ctl" -D "$TMP/data" -o "-p $PORT -k $TMP" -l "$TMP/log" -w start >/dev/null

PSQL=(psql -h "$TMP" -p "$PORT" -U postgres -d postgres -v ON_ERROR_STOP=1 -q)
"${PSQL[@]}" -f "$ROOT/scripts/db/supabase_stub.sql"
for m in "$ROOT"/supabase/migrations/*.sql; do "${PSQL[@]}" -f "$m"; done

status=0
for t in "$ROOT"/supabase/tests/database/*.test.sql; do
  echo "# $(basename "$t")"
  out="$("${PSQL[@]}" -t -A -f "$t" 2>&1)" || status=1
  echo "$out"
  if echo "$out" | grep -qE '^not ok|Looks like you failed|ERROR'; then status=1; fi
done
exit $status
