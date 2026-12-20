#!/usr/bin/env bash
# Migration 0032 and its rollback, on a throwaway database.
#
#   scripts/test-0032-forum.sh [port]
#
# Needs a local PostgreSQL the postgres user can reach on 127.0.0.1 (the
# others in this folder say how to start one). Creates a database, gives
# anon and authenticated the default privileges Supabase gives them on new
# tables in `public`, applies every migration through 0032, and checks:
# neither client role can read or write a forum table; the length, result
# and sample rules hold; a client role cannot set the sample marker; a
# report names exactly one thing, once per reader; deleting an account
# keeps a thread and its posts but not its reports; a second application
# changes nothing; forum_write holds each author to the day's limit, under
# a burst of calls sent at once too, and no client role can call it; the
# rollback refuses while a reader's words are there, including a question
# whose author has deleted their account, and drops the tables once only
# the site's question and samples are left.
# Drops the database at the end.
set -euo pipefail

PORT="${1:-55432}"
DB="sophecs_0032_test_$$"
REPO="$(cd "$(dirname "$0")/.." && pwd)"
export PGHOST=127.0.0.1 PGPORT="$PORT" PGUSER=postgres

FAILED=0
CHECKS=0
q() { psql -X -At -v ON_ERROR_STOP=1 -d "$DB" -c "$1"; }
# A statement run as a client role, as the Data API runs it.
as_role() { psql -X -At -v ON_ERROR_STOP=1 -d "$DB" -c "set role $1; $2"; }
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
# What Supabase does for every table created in `public`, so the revoke in
# 0032 is tested against the privileges it has to take away.
q "alter default privileges in schema public grant all on tables to anon, authenticated, service_role" >/dev/null
q "grant usage on schema public to anon, authenticated, service_role" >/dev/null
for f in "$REPO"/supabase/migrations/*.sql; do
  [[ "$(basename "$f")" == 0032_* ]] && break
  apply "$f"
done

U1=00000000-0000-0000-0000-000000000001
U2=00000000-0000-0000-0000-000000000002
U3=00000000-0000-0000-0000-000000000003
q "insert into auth.users (id) values ('$U1'), ('$U2'), ('$U3')" >/dev/null

expect "no forum table before 0032" "$(q "select to_regclass('public.forum_posts') is null")" "t"

apply "$REPO/supabase/migrations/0032_forum.sql"

# 1. Clients hold nothing.
for role in anon authenticated; do
  for t in forum_threads forum_posts forum_reports; do
    expect "$role cannot read $t" "$(as_role $role "select count(*) from public.$t" 2>&1 | grep -c 'permission denied' || true)" "1"
  done
  expect "$role cannot insert a thread" \
    "$(as_role $role "insert into public.forum_threads (id, title) values ('x$role', 'A question long enough')" 2>&1 | grep -c 'permission denied' || true)" "1"
done

# 2. The rules on the rows.
q "insert into public.forum_threads (id, author_id, school, title, screen_result) values ('t1', '$U1', 'stoicism', 'What should matter most in a human life?', 'ok')" >/dev/null
q "insert into public.forum_threads (id, title, screen_result) values ('site', 'A question the site asks itself', 'ok')" >/dev/null
expect_has "a title under 10 characters is refused" \
  "$(q "insert into public.forum_threads (id, title) values ('t2', 'Short')" 2>&1 || true)" "forum_threads_title_check"
expect_has "an unknown school is refused" \
  "$(q "insert into public.forum_threads (id, school, title) values ('t3', 'cynic', 'A question long enough')" 2>&1 || true)" "forum_threads_school_check"
expect_has "an unknown screen result is refused" \
  "$(q "insert into public.forum_posts (id, thread_id, body, screen_result) values ('p0', 't1', 'Twenty characters at the least.', 'hidden')" 2>&1 || true)" "forum_posts_screen_result_check"
q "insert into public.forum_threads (id, title) values ('t4', 'A question long enough')" >/dev/null
expect "a thread is pending until screened" "$(q "select screen_result from public.forum_threads where id = 't4'")" "pending"
q "insert into public.forum_posts (id, thread_id, author_id, school, body, screen_result) values ('p1', 't1', '$U2', 'buddhist', 'Attention to what is in front of me, before anything else.', 'ok')" >/dev/null
expect_has "a post under 20 characters is refused" \
  "$(q "insert into public.forum_posts (id, thread_id, body) values ('p2', 't1', 'Too short.')" 2>&1 || true)" "forum_posts_body_check"
expect_has "a post over 1200 characters is refused" \
  "$(q "insert into public.forum_posts (id, thread_id, body) values ('p3', 't1', repeat('a', 1201))" 2>&1 || true)" "forum_posts_body_check"
expect_has "a post in no thread is refused" \
  "$(q "insert into public.forum_posts (id, thread_id, body) values ('p4', 'nope', 'Twenty characters at the least.')" 2>&1 || true)" "forum_posts_thread_id_fkey"

# 3. Samples.
q "insert into public.forum_posts (id, thread_id, school, body, screen_result, is_sample) values ('s1', 't1', 'ubuntu', 'A person is a person through other people, so the answer starts there.', 'ok', true)" >/dev/null
expect "the server role writes a sample post" "$(q "select is_sample from public.forum_posts where id = 's1'")" "t"
expect_has "a sample with an author account is refused" \
  "$(q "insert into public.forum_posts (id, thread_id, author_id, school, body, is_sample) values ('s2', 't1', '$U1', 'ubuntu', 'Twenty characters at the least.', true)" 2>&1 || true)" "forum_posts_check"
expect_has "a sample with no school is refused" \
  "$(q "insert into public.forum_posts (id, thread_id, body, is_sample) values ('s3', 't1', 'Twenty characters at the least.', true)" 2>&1 || true)" "forum_posts_check"
# The marker's guard, reached past the grants by a role that has them:
# what would happen if a later migration gave a client role a write.
q "grant insert, update on public.forum_posts to authenticated" >/dev/null
expect_has "a client role cannot set the marker" \
  "$(as_role authenticated "insert into public.forum_posts (id, thread_id, school, body, is_sample) values ('s4', 't1', 'ubuntu', 'Twenty characters at the least.', true)" 2>&1 || true)" "is_sample is set only by the seed tooling"
q "revoke insert, update on public.forum_posts from authenticated" >/dev/null

# 4. Reports.
q "insert into public.forum_reports (id, post_id, reporter_id, reason) values ('r1', 'p1', '$U3', 'spam')" >/dev/null
expect_has "a second report by the same reader is refused" \
  "$(q "insert into public.forum_reports (id, post_id, reporter_id, reason) values ('r2', 'p1', '$U3', 'other')" 2>&1 || true)" "forum_reports_post_once"
expect_has "a report naming both a thread and a post is refused" \
  "$(q "insert into public.forum_reports (id, thread_id, post_id, reporter_id, reason) values ('r3', 't1', 'p1', '$U1', 'spam')" 2>&1 || true)" "forum_reports_check"
expect_has "a report naming nothing is refused" \
  "$(q "insert into public.forum_reports (id, reporter_id, reason) values ('r4', '$U1', 'spam')" 2>&1 || true)" "forum_reports_check"
q "insert into public.forum_reports (id, post_id, reporter_id, reason) values ('r5', 's1', '$U1', 'other')" >/dev/null

# 4b. forum_write: the day's limit, counted and written in one step.
W="public.forum_write"
expect "a write under the limit is made" "$(q "select $W('post', 'w1', '$U2', 'buddhist', 't1', null, 'Twenty characters at the least.', 3)")" "ok"
expect "it is pending until screened" "$(q "select screen_result from public.forum_posts where id = 'w1'")" "pending"
expect "a question counts toward the same limit" "$(q "select $W('thread', 'w2', '$U2', 'buddhist', null, 'A question long enough to ask', '', 3)")" "ok"
# p1 (U2's, above) is the third of U2's writes today.
expect "the write past the limit is refused" "$(q "select $W('post', 'w3', '$U2', 'buddhist', 't1', null, 'Twenty characters at the least.', 3)")" "limit"
expect "and wrote nothing" "$(q "select count(*) from public.forum_posts where id = 'w3'")" "0"
expect "another author is not held by the first's day" "$(q "select $W('post', 'w4', '$U3', 'stoicism', 't1', null, 'Twenty characters at the least.', 3)")" "ok"
expect_has "a write breaking a row rule still fails" \
  "$(q "select $W('post', 'w5', '$U3', 'stoicism', 't1', null, 'Too short.', 3)" 2>&1 || true)" "forum_posts_body_check"
for role in anon authenticated; do
  expect "$role cannot call forum_write" \
    "$(as_role $role "select $W('post', 'x$role', '$U3', 'stoicism', 't1', null, 'Twenty characters at the least.', 99)" 2>&1 | grep -c 'permission denied' || true)" "1"
done
# The lock, shown deterministically (review of #128, pass 2, finding 1):
# session A writes the author's one allowed post and holds its transaction
# open for two seconds; session B, for the same author, starts half a
# second in. With the lock B waits for A to commit, counts A's row and is
# refused; without it B counts nothing yet and writes a second post.
U4=00000000-0000-0000-0000-000000000004
q "insert into auth.users (id) values ('$U4')" >/dev/null
psql -X -At -q -d "$DB" -c "begin; select $W('post', 'lockA', '$U4', 'ubuntu', 't1', null, 'Twenty characters at the least.', 1); select pg_sleep(2); commit;" >/dev/null 2>&1 &
A=$!
sleep 0.5
B="$(q "select $W('post', 'lockB', '$U4', 'ubuntu', 't1', null, 'Twenty characters at the least.', 1)")"
wait "$A"
expect "a second session for the same author waits for the first, and is refused" "$B" "limit"
expect "so one post was written, not two" "$(q "select count(*) from public.forum_posts where author_id = '$U4'")" "1"
q "delete from public.forum_posts where author_id = '$U4'" >/dev/null
# And a burst: twenty calls at once, a limit of five.
for i in $(seq 1 20); do
  psql -X -At -d "$DB" -c "select $W('post', 'burst$i', '$U4', 'ubuntu', 't1', null, 'Twenty characters at the least.', 5)" >/dev/null 2>&1 &
done
wait
expect "a burst of twenty calls writes five" "$(q "select count(*) from public.forum_posts where author_id = '$U4'")" "5"
q "delete from public.forum_posts where id like 'w%' or author_id = '$U4'" >/dev/null

# 4c. The screen claim: a row is written with its first screen's claim.
expect "a written post carries its first screen's claim" \
  "$(q "insert into public.forum_posts (id, thread_id, body) values ('c1', 't1', 'Twenty characters at the least.') returning (now() - screen_started_at) < interval '1 minute'" | head -1)" "t"
q "delete from public.forum_posts where id = 'c1'" >/dev/null
q "delete from public.forum_threads where id = 'w2'" >/dev/null

# 5. Account deletion.
q "delete from auth.users where id = '$U3'" >/dev/null
expect "a deleted reporter's report goes" "$(q "select count(*) from public.forum_reports where id = 'r1'")" "0"
q "delete from auth.users where id = '$U1'" >/dev/null
expect "a deleted author's thread stays, with no author" "$(q "select coalesce(author_id::text, 'none') from public.forum_threads where id = 't1'")" "none"
expect "and the posts under it stay" "$(q "select count(*) from public.forum_posts where thread_id = 't1'")" "2"

# 6. A second application.
expect_has "a second application stops at the first table" \
  "$(try_apply "$REPO/supabase/migrations/0032_forum.sql")" 'relation "forum_threads" already exists'
expect "and changed nothing" "$(q "select count(*) from public.forum_posts")" "2"

# 7. The rollback.
expect_has "the rollback refuses while a reader's post is there" \
  "$(try_apply "$REPO/supabase/rollback/0032_forum.down.sql")" "the forum holds what readers wrote"
q "delete from public.forum_posts where not is_sample" >/dev/null
# U1's reports went with U1 in step 5, so a fresh one, on a sample post.
q "insert into public.forum_reports (id, post_id, reporter_id, reason) values ('r6', 's1', '$U2', 'other')" >/dev/null
expect_has "and while a report is there" \
  "$(try_apply "$REPO/supabase/rollback/0032_forum.down.sql")" "the forum holds what readers wrote"
q "delete from public.forum_reports" >/dev/null
q "insert into public.forum_threads (id, author_id, title) values ('t5', '$U2', 'Another question long enough')" >/dev/null
expect_has "and while a reader's thread is there" \
  "$(try_apply "$REPO/supabase/rollback/0032_forum.down.sql")" "the forum holds what readers wrote"
q "delete from public.forum_threads where author_id is not null" >/dev/null
expect_has "and while a reader's question is there whose author has left" \
  "$(try_apply "$REPO/supabase/rollback/0032_forum.down.sql")" "the forum holds what readers wrote"
q "delete from public.forum_threads where school is not null" >/dev/null
q "insert into public.forum_threads (id, title, screen_result) values ('t1', 'What should matter most in a human life?', 'ok')" >/dev/null
q "insert into public.forum_posts (id, thread_id, school, body, screen_result, is_sample) values ('s9', 't1', 'ubuntu', 'A person is a person through other people, so the answer starts there.', 'ok', true)" >/dev/null
apply "$REPO/supabase/rollback/0032_forum.down.sql"
expect "with only the site's questions and samples left, it drops the tables" \
  "$(q "select count(*) from pg_class where relname in ('forum_threads', 'forum_posts', 'forum_reports')")" "0"
expect "forum_write went with them" "$(q "select count(*) from pg_proc where proname = 'forum_write'")" "0"
expect "and 0023's marker function is still there" "$(q "select count(*) from pg_proc where proname = 'guard_sample_marker'")" "1"

# 8. Applied again after the rollback.
apply "$REPO/supabase/migrations/0032_forum.sql"
expect "0032 applies again after its rollback" "$(q "select count(*) from pg_class where relname in ('forum_threads', 'forum_posts', 'forum_reports')")" "3"

printf '\n%d checks, %s\n' "$CHECKS" "$([[ $FAILED == 0 ]] && echo 'all passed' || echo 'FAILURES above')"
exit "$FAILED"
