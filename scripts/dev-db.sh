#!/usr/bin/env bash
# Starts a private PostgreSQL for local dev + tests in ./.pgdata on port 55433.
# Databases: restaurantos (dev, kept) and restaurantos_test (wiped by every test run).
set -euo pipefail
cd "$(dirname "$0")/.."
PGBIN="${PGBIN:-/c/Program Files/PostgreSQL/17/bin}"
DATA=.pgdata
PORT=55433
if [ ! -f "$DATA/PG_VERSION" ]; then
  echo postgres > .pgpass.tmp
  "$PGBIN/initdb" -D "$DATA" -U postgres --pwfile=.pgpass.tmp -E UTF8 --auth=scram-sha-256 >/dev/null
  rm .pgpass.tmp
fi
if ! "$PGBIN/pg_ctl" -D "$DATA" status >/dev/null 2>&1; then
  "$PGBIN/pg_ctl" -D "$DATA" -o "-p $PORT" -l .pgdata.log start >/dev/null
  sleep 2
fi
for db in restaurantos restaurantos_test; do
  PGPASSWORD=postgres "$PGBIN/psql" -h localhost -p $PORT -U postgres -tc "select 1 from pg_database where datname='$db'" | grep -q 1 \
    || PGPASSWORD=postgres "$PGBIN/psql" -h localhost -p $PORT -U postgres -c "create database $db" >/dev/null
done
echo "PostgreSQL ready on localhost:$PORT (user postgres / postgres)"
