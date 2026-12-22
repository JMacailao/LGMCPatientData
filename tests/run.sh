#!/usr/bin/env bash
# Starts a throwaway Postgres + PostgREST, then runs the database and browser checks side by side.
set -euo pipefail
cd "$(dirname "$0")/.."
PGBIN=${PGBIN:-/usr/lib/postgresql/16/bin}
POSTGREST=${POSTGREST:-$HOME/.cache/lgmc-test/postgrest}
T=$(mktemp -d); PIDS=()
AS=(); if [ "$(id -u)" = 0 ]; then AS=(runuser -u postgres --); chown postgres "$T"; fi
cleanup() { for p in "${PIDS[@]}"; do kill "$p" 2>/dev/null || true; done
  "${AS[@]}" "$PGBIN/pg_ctl" -D "$T/db" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$T"; }
trap cleanup EXIT
"${AS[@]}" "$PGBIN/initdb" -D "$T/db" -U postgres -A trust -E UTF8 --locale=C.UTF-8 --no-sync >/dev/null
"${AS[@]}" "$PGBIN/pg_ctl" -w -D "$T/db" -l "$T/pg.log" -o "-p 4300 -k $T -c listen_addresses=127.0.0.1 -c fsync=off" start >/dev/null
export PGHOST=127.0.0.1 PGPORT=4300 PGUSER=postgres PGDATABASE=postgres
psql -qX -v ON_ERROR_STOP=1 -f tests/stubs.sql -f supabase/1-create-tables.sql -f supabase/3-google-drive.sql \
  -c "insert into private.app_config (firebase_project_id) values ('demo'); insert into public.staff (uid,email,full_name) values ('uid-ana','ana@test.local','Ana Reyes')"
PGRST_DB_URI="postgres://authenticator@127.0.0.1:4300/postgres" PGRST_DB_SCHEMAS=public,storage PGRST_DB_ANON_ROLE=anon \
  PGRST_JWT_SECRET=local-test-secret-local-test-secret PGRST_JWT_AUD=demo PGRST_SERVER_PORT=4301 PGRST_LOG_LEVEL=error "$POSTGREST" >"$T/rest.log" 2>&1 & PIDS+=($!)
node tests/serve.mjs >"$T/web.log" 2>&1 & PIDS+=($!)
for _ in $(seq 50); do curl -sf -o /dev/null http://127.0.0.1:4173/ && curl -s -o /dev/null http://127.0.0.1:4301/ && break; sleep 0.1; done
fail=0
psql -qX -f tests/db.sql >"$T/db.out" 2>&1 & A=$!
NODE_PATH=${NODE_PATH:-$(npm root -g)} node tests/e2e.cjs >"$T/e2e.out" 2>&1 & B=$!
wait $A || fail=1; wait $B || fail=1
grep -oE '(ok|FAILED|ERROR):.*' "$T/db.out" || true; cat "$T/e2e.out"
[ $fail = 0 ] && echo "ALL PASSED" || { echo "FAILED"; tail -n 5 "$T/web.log" "$T/rest.log"; exit 1; }
