-- The forum: threads that ask a question, posts that answer it, and
-- reports a reader makes on either.
--
-- Arthur, 2026-12-20: "Build a forum feature", after asking for a thread
-- on "What should matter most in a human life?" with around a hundred
-- responses. Applying this file to production is his decision (a); the
-- code that reads it ships behind its own flag, FORUM, off until he has
-- said yes to this file and it is applied (src/lib/forum-data.ts).
--
-- Three new tables. Nothing that exists is changed: no column, constraint,
-- policy or row on any existing table.
--
-- Who can reach them: nobody but the server role. Row level security is
-- on, no policy is written, and every privilege Supabase's default
-- privileges give anon and authenticated on a new table in `public` is
-- revoked, so the public anon key can neither read nor write a forum row.
-- The site reads and writes them with the admin client from server code
-- only (src/lib/forum-data.ts), which checks who is asking first, as the
-- counterpart turn route does for turns. The file ends by checking what
-- anon and authenticated actually hold and fails, undoing all of it, if
-- any privilege is left.
--
-- What a reader sees of an author: the school they posted under, never a
-- name or a handle. `school` is copied from the author's profile when they
-- post, so a later change of school does not rewrite what they said.
--
-- Screening: a post or thread is written `pending`, screened by the same
-- check counterpart replies get (src/lib/screen.ts), and shown to others
-- only once it is `ok`. `flagged` is held for review and `removed` is
-- taken down, by a moderator or by reports (src/lib/forum.ts,
-- REPORTS_TO_HIDE). An author always sees their own, which is how they
-- learn it was held.
--
-- Sample posts: `is_sample` marks a post the forum seed wrote
-- (scripts/seed-forum.ts), run by AI. A thread holding any says so once,
-- and no post is tagged on its own (Arthur, 2026-12-20; FORUM_SAMPLE_LINE
-- in src/lib/sample.ts). A sample post has no
-- author account: it points at no sample profile, so the forum seed and
-- the activity seed (scripts/seed-production.ts) never depend on each
-- other, and the forum's teardown deletes is_sample posts and nothing
-- else. Threads have no marker: a sample is never something a genuine
-- post could come to depend on (migration 0023's rule), so samples only
-- answer, they never ask. A report on a sample post goes with the post
-- (on delete cascade), so a report never stops a teardown.
--
-- The daily limit is counted and written in one step: forum_write
-- (below) takes a lock per author, counts their questions and answers of
-- the last 24 hours, and inserts only under the limit. Counted in the app
-- and then written, a burst of requests sent at once would each read a
-- count under the limit and all be written, and all be screened (review
-- of #128, finding 1; the same defect 0031's reserve_chat_call closed for
-- the chat).
--
-- Locks: three CREATE TABLEs and one function. Each foreign key to
-- auth.users takes SHARE ROW EXCLUSIVE on auth.users while the file runs,
-- which blocks every write to auth.users for that time (a sign-up, an
-- account deletion, the timestamp a sign-in records) and blocks no read;
-- milliseconds on a local copy. The others point only at tables this file
-- creates. lock_timeout gives up after 5 s and changes nothing.
--
-- No transaction of its own: the Supabase runner wraps the file, the SQL
-- Editor runs it as one, and by hand it is `psql --single-transaction`.
-- Run a second time, it stops at `relation "forum_threads" already
-- exists` and changes nothing: that error means it is already applied.
-- The rollback is supabase/rollback/0032_forum.down.sql, and
-- scripts/test-0032-forum.sh runs both on a throwaway database.
set local lock_timeout = '5s';

create table public.forum_threads (
  id text primary key,
  -- Set null, not cascade: a thread that others have answered stays when
  -- its author deletes their account. Null also for a thread the site
  -- itself asks (the forum seed's question).
  author_id uuid references auth.users on delete set null,
  school text check (school in ('stoicism','utilitarianism','virtue-ethics','confucian','ubuntu','buddhist')),
  title text not null check (char_length(title) between 10 and 140),
  body text not null default '' check (char_length(body) <= 1200),
  screen_result text not null default 'pending'
    check (screen_result in ('pending','ok','flagged','removed')),
  screen_reason text check (char_length(screen_reason) <= 300),
  -- When a screen of this row last started: the claim that stops two
  -- requests paying to screen the same row at once (screenRow,
  -- src/lib/forum-data.ts). Set when the row is written, by the request
  -- that screens it first.
  screen_started_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  -- Moved forward by each post shown, so the list can put the threads
  -- with something new at the top.
  last_post_at timestamptz not null default now()
);
create index forum_threads_listing_idx on public.forum_threads (last_post_at desc) where screen_result = 'ok';
create index forum_threads_author_idx on public.forum_threads (author_id, created_at);

create table public.forum_posts (
  id text primary key,
  thread_id text not null references public.forum_threads (id) on delete cascade,
  author_id uuid references auth.users on delete set null,
  school text check (school in ('stoicism','utilitarianism','virtue-ethics','confucian','ubuntu','buddhist')),
  body text not null check (char_length(body) between 20 and 1200),
  screen_result text not null default 'pending'
    check (screen_result in ('pending','ok','flagged','removed')),
  screen_reason text check (char_length(screen_reason) <= 300),
  is_sample boolean not null default false,
  screen_started_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  -- A sample has no author account, and always a school, which is all a
  -- reader is shown of who wrote it.
  check (not is_sample or (author_id is null and school is not null))
);
create index forum_posts_thread_idx on public.forum_posts (thread_id, created_at);
create index forum_posts_author_idx on public.forum_posts (author_id, created_at);

create table public.forum_reports (
  id text primary key,
  thread_id text references public.forum_threads (id) on delete cascade,
  post_id text references public.forum_posts (id) on delete cascade,
  -- Cascade: a report is about what was said, and nothing to anyone once
  -- the account that made it is gone.
  reporter_id uuid not null references auth.users on delete cascade,
  reason text not null check (reason in ('harassment','personal_info','off_topic','spam','other')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  check (num_nonnulls(thread_id, post_id) = 1)
);
-- One report per reader per thing: a second press is not a second report,
-- and REPORTS_TO_HIDE counts readers, not presses.
create unique index forum_reports_post_once on public.forum_reports (post_id, reporter_id) where post_id is not null;
create unique index forum_reports_thread_once on public.forum_reports (thread_id, reporter_id) where thread_id is not null;
create index forum_reports_unresolved_idx on public.forum_reports (created_at) where resolved_at is null;

-- A question or an answer, written only if its author is under the day's
-- limit: 'ok' when written, 'limit' when not, nothing else. The advisory
-- lock is per author and held to the end of the calling transaction, so a
-- second call for the same author waits for the first to commit and then
-- counts its row. src/lib/forum-data.ts is the only caller; the limit is
-- WRITES_PER_DAY in src/lib/forum.ts, passed in so the two cannot drift
-- apart silently (tests/forum.test.ts holds the call to it).
create function public.forum_write(
  p_kind text,
  p_id text,
  p_author uuid,
  p_school text,
  p_thread_id text,
  p_title text,
  p_body text,
  p_limit integer
) returns text
language plpgsql
set search_path = ''
as $$
declare
  n integer;
begin
  if p_kind not in ('thread', 'post') then
    raise exception 'forum_write: kind is thread or post';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('forum_write:' || p_author::text, 0));
  select (select count(*) from public.forum_threads
           where author_id = p_author and created_at > now() - interval '24 hours')
       + (select count(*) from public.forum_posts
           where author_id = p_author and created_at > now() - interval '24 hours')
    into n;
  if n >= p_limit then
    return 'limit';
  end if;
  if p_kind = 'thread' then
    insert into public.forum_threads (id, author_id, school, title, body)
      values (p_id, p_author, p_school, p_title, p_body);
  else
    insert into public.forum_posts (id, thread_id, author_id, school, body)
      values (p_id, p_thread_id, p_author, p_school, p_body);
  end if;
  return 'ok';
end;
$$;
revoke all on function public.forum_write(text, text, uuid, text, text, text, text, integer) from public, anon, authenticated;
grant execute on function public.forum_write(text, text, uuid, text, text, text, text, integer) to service_role;

-- Nobody but the server role sets the marker (0023's function, unchanged).
create trigger forum_posts_guard_sample before insert or update on public.forum_posts
  for each row execute function public.guard_sample_marker();

alter table public.forum_threads enable row level security;
alter table public.forum_posts enable row level security;
alter table public.forum_reports enable row level security;

revoke all on public.forum_threads, public.forum_posts, public.forum_reports from public, anon, authenticated;
grant all on public.forum_threads, public.forum_posts, public.forum_reports to service_role;

do $$
declare
  t text;
  r text;
begin
  foreach t in array array['forum_threads', 'forum_posts', 'forum_reports'] loop
    foreach r in array array['anon', 'authenticated'] loop
      if has_table_privilege(r, 'public.' || t, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
         or has_any_column_privilege(r, 'public.' || t, 'SELECT, INSERT, UPDATE, REFERENCES') then
        raise exception '0032: % still holds a privilege on %', r, t;
      end if;
    end loop;
  end loop;
  if has_function_privilege('anon', 'public.forum_write(text, text, uuid, text, text, text, text, integer)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.forum_write(text, text, uuid, text, text, text, text, integer)', 'EXECUTE') then
    raise exception '0032: a client role can still execute forum_write';
  end if;
end
$$;
