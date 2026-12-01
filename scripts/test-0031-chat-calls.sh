#!/usr/bin/env bash
# Migration 0031 and its rollback, on a throwaway database.
#
#   scripts/test-0031-chat-calls.sh [port]
#
# Needs a local PostgreSQL the postgres user can reach on 127.0.0.1 (the
# others in this folder say how to start one). Creates a database, applies
# every migration through 0031, and checks: a chat call is refused before
# and after the rollback; the reservation holds a reader to their day and
# the month to its ceiling, counting one call after another; a call taken
# out of the count frees its place; no client role can reserve; a second
# application changes nothing; the rollback refuses while a chat call
# exists. Drops the database at the end.
set -euo pipefail

PORT="${1:-55432}"
DB="sophecs_0031_test_$$"
REPO="$(cd "$(dirname "$0")/.." && pwd)"
export PGHOST=127.0.0.1 PGPORT="$PORT" PGUSER=postgres

FAILED=0
CHECKS=0
q() { psql -X -At -v ON_ERROR_STOP=1 -d "$DB" -c "$1"; }
apply() { psql -X --single-transaction -v ON_ERROR_STOP=1 -q -d "$DB" -f "$1"; }
try_apply() { psql -X --single-transaction -v ON_ERROR_STOP=1 -q -d "$DB" -f "$1" 2>&1 || true; }
expect() {
  CHECKS=$((CHECKS + 1))
  if [[ "$2" == "$3" ]]; then printf 'ok    %s\n' "$1"; else printf 'FAIL  %s: got [%s], expected [%s]\n' "$1" "$2" "$3"; FAILED=1; fi
}
expect_has() {
  CHECKS=$((CHECKS + 1))
  if [[ "$2" == *"$3"* ]]; then printf 'ok    %s\n' "$1"; else printf 'FAIL  %s: [%s] lacks [%s]\n' "$1" "$2" "$3"; FAILED=1; fi
}

createdb "$DB"
trap 'dropdb --if-exists "$DB"' EXIT

psql -X -q -v ON_ERROR_STOP=1 -d "$DB" -f "$REPO/scripts/local-auth-shim.sql"
for f in "$REPO"/supabase/migrations/*.sql; do
  [[ "$(basename "$f")" == 0031_* ]] && break
  apply "$f"
done

U1=00000000-0000-0000-0000-000000000001
U2=00000000-0000-0000-0000-000000000002
q "insert into auth.users (id) values ('$U1'), ('$U2')" >/dev/null
reserve() { q "select public.reserve_chat_call('$1', '$2', $3, $4, $5, 'claude-sonnet-5', 'chat.v1')"; }

expect_has "a chat call is refused before 0031" \
  "$(q "insert into public.ai_calls (id, user_id, kind, model, cost_usd, latency_ms) values ('x', '$U1', 'chat', 'm', 0, 0)" 2>&1 || true)" "ai_calls_kind_check"

apply "$REPO/supabase/migrations/0031_chat_calls.sql"

expect "the first call is reserved" "$(reserve c1 $U1 2 1.00 0.03)" "ok"
expect "its row is written at the reserved cost" "$(q "select kind || ' ' || cost_usd || ' ' || counts_toward_cap from public.ai_calls where id = 'c1'")" "chat 0.03 true"
expect "the second is reserved" "$(reserve c2 $U1 2 1.00 0.03)" "ok"
expect "the third is over the reader's day" "$(reserve c3 $U1 2 1.00 0.03)" "daily"
expect "and wrote no row" "$(q "select count(*) from public.ai_calls where id = 'c3'")" "0"
expect "another reader is not held by the first's day" "$(reserve d1 $U2 2 1.00 0.03)" "ok"

q "update public.ai_calls set counts_toward_cap = false, cost_usd = 0 where id = 'c2'" >/dev/null
expect "a call taken out of the count frees its place" "$(reserve c4 $U1 2 1.00 0.03)" "ok"

q "update public.ai_calls set created_at = now() - interval '25 hours' where id in ('c1', 'c4')" >/dev/null
expect "yesterday's calls do not count toward today" "$(reserve c5 $U1 2 1.00 0.03)" "ok"

# Back to now, so the month's sum does not depend on the day this runs
# (25 hours ago is last month on the 1st). c1, c4, c5 and d1 at 0.03 are
# 0.12 this month; c2 is 0.
q "update public.ai_calls set created_at = now() where kind = 'chat'" >/dev/null
expect "a call that would pass the ceiling is refused" "$(reserve e1 $U2 20 0.14 0.03)" "ceiling"
expect "one that reaches it exactly is not" "$(reserve e2 $U2 20 0.15 0.03)" "ok"
q "update public.ai_calls set created_at = now() - interval '40 days' where id = 'c1'" >/dev/null
expect "last month's spend is not this month's" "$(reserve e3 $U2 20 0.15 0.03)" "ok"

expect "anon cannot reserve" \
  "$(q "select has_function_privilege('anon', 'public.reserve_chat_call(text, uuid, integer, numeric, numeric, text, text)', 'EXECUTE')")" "f"
expect "authenticated cannot reserve" \
  "$(q "select has_function_privilege('authenticated', 'public.reserve_chat_call(text, uuid, integer, numeric, numeric, text, text)', 'EXECUTE')")" "f"
expect "service_role can" \
  "$(q "select has_function_privilege('service_role', 'public.reserve_chat_call(text, uuid, integer, numeric, numeric, text, text)', 'EXECUTE')")" "t"

# Twenty at once for one reader with room for five: the lock makes them
# count one after another, so exactly five are written.
U3=00000000-0000-0000-0000-000000000003
q "insert into auth.users (id) values ('$U3')" >/dev/null
for i in $(seq 1 20); do reserve "burst$i" $U3 5 100 0.03 >/dev/null & done
wait
expect "a burst of twenty with room for five writes five" "$(q "select count(*) from public.ai_calls where user_id = '$U3'")" "5"

expect_has "a second application stops and changes nothing" "$(try_apply "$REPO/supabase/migrations/0031_chat_calls.sql")" "already exists"
expect_has "the rollback refuses while a chat call exists" "$(try_apply "$REPO/supabase/rollback/0031_chat_calls.down.sql")" "has chat calls"

q "delete from public.ai_calls where kind = 'chat'" >/dev/null
apply "$REPO/supabase/rollback/0031_chat_calls.down.sql"
expect_has "after the rollback a chat call is refused again" \
  "$(q "insert into public.ai_calls (id, user_id, kind, model, cost_usd, latency_ms) values ('y', '$U1', 'chat', 'm', 0, 0)" 2>&1 || true)" "ai_calls_kind_check"
expect "and the function is gone" "$(q "select count(*) from pg_proc where proname = 'reserve_chat_call'")" "0"
apply "$REPO/supabase/migrations/0031_chat_calls.sql"
expect "0031 applies again after its rollback" "$(reserve z1 $U1 2 1.00 0.03)" "ok"

printf '\n%s checks\n' "$CHECKS"
exit "$FAILED"
