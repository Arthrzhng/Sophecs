# Forum moderation by hand

There is no review tool yet (decided 2026-12-21; see "The forum" in
`docs/decisions.md`). Until there is, a held or reported post is handled
here, in the Supabase SQL Editor. Every statement below is a production
write except the first, so each one is Arthur's call (a), post by post.

## What needs looking at

Held by the screen, taken down by reports, or reported and not yet looked
at. Sample posts are left out: they are the seed's, and the seed files are
their source.

```sql
select 'post' as kind, p.id, p.thread_id, p.screen_result, p.screen_reason, p.created_at, p.body,
       (select count(*) from public.forum_reports r where r.post_id = p.id and r.resolved_at is null) as open_reports
from public.forum_posts p
where not p.is_sample
  and (p.screen_result in ('flagged', 'removed')
       or exists (select 1 from public.forum_reports r where r.post_id = p.id and r.resolved_at is null))
union all
select 'thread', t.id, t.id, t.screen_result, t.screen_reason, t.created_at, t.title || E'\n' || t.body,
       (select count(*) from public.forum_reports r where r.thread_id = t.id and r.resolved_at is null)
from public.forum_threads t
where t.school is not null
  and (t.screen_result in ('flagged', 'removed')
       or exists (select 1 from public.forum_reports r where r.thread_id = t.id and r.resolved_at is null))
order by created_at;
```

## Put a post back

Marks it shown and closes its open reports, so the same reports cannot
take it down again (`REPORTS_TO_HIDE` counts only open ones, and a reader
can report a post once). Replace `<id>` with the post's id, in both
places. Neither statement touches a sample's post.

```sql
begin;
update public.forum_posts set screen_result = 'ok', screen_reason = null where id = '<id>' and not is_sample;
update public.forum_reports set resolved_at = now() where post_id = (select id from public.forum_posts where id = '<id>' and not is_sample) and resolved_at is null;
commit;
```

For a thread, the same with `forum_threads` and `thread_id`, and
`and school is not null` in place of `and not is_sample`: a reader's
thread always has a school, and the site's own questions never do (an
author who deleted their account leaves `author_id` null).

## Keep it down

Takes it down and closes its reports. A post held by the screen
(`flagged`) is set to `removed` too, so its author sees it was taken down
rather than waiting. The reason it went down is kept, with "moderator"
added.

```sql
begin;
update public.forum_posts set screen_result = 'removed', screen_reason = left(coalesce(screen_reason || '; ', '') || 'moderator', 300) where id = '<id>' and not is_sample;
update public.forum_reports set resolved_at = now() where post_id = (select id from public.forum_posts where id = '<id>' and not is_sample) and resolved_at is null;
commit;
```

For a thread, the same changes as under "Put a post back".

## When to build the tool

When this runbook is used more than about once a week, or for anything
other than an occasional post. The tool is then a page that runs the first
query and the two writes for an allowlisted account; it needs a server
action, and `src/app/actions.ts` is frozen, so it starts with Arthur.
