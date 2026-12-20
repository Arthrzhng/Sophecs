-- Rollback of 0032. Drops the three forum tables, and refuses while they
-- hold anything a reader wrote: a thread with an author, a post that is
-- not a sample, or a report. The site's own question and its sample posts
-- (scripts/seed-forum.ts) go with the tables; everything else would be
-- someone's words, which this does not delete.
set local lock_timeout = '5s';

lock table public.forum_reports, public.forum_posts, public.forum_threads in access exclusive mode;

do $$
begin
  if exists (select 1 from public.forum_threads where author_id is not null)
     or exists (select 1 from public.forum_posts where not is_sample)
     or exists (select 1 from public.forum_reports) then
    raise exception '0032 rollback: the forum holds what readers wrote; not removing it';
  end if;
end
$$;

drop table public.forum_reports;
drop table public.forum_posts;
drop table public.forum_threads;
