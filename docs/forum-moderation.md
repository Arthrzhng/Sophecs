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
where t.author_id is not null
  and (t.screen_result in ('flagged', 'removed')
       or exists (select 1 from public.forum_reports r where r.thread_id = t.id and r.resolved_at is null))
order by created_at;
```

## Put a post back

Marks it shown and closes its open reports, so the same reports cannot
take it down again (`REPORTS_TO_HIDE` counts only open ones). Replace
`<id>` with the post's id, in both places.

```sql
begin;
update public.forum_posts set screen_result = 'ok', screen_reason = null where id = '<id>' and not is_sample;
update public.forum_reports set resolved_at = now() where post_id = '<id>' and resolved_at is null;
commit;
```

For a thread, the same with `forum_threads` and `thread_id`, and
`and author_id is not null` in place of `and not is_sample`.

## Keep it down

Close the reports and leave the post as it is. A post held by the screen
(`flagged`) that should stay down is set to `removed`, so its author sees
it was taken down rather than waiting.

```sql
begin;
update public.forum_posts set screen_result = 'removed', screen_reason = 'moderator' where id = '<id>' and not is_sample;
update public.forum_reports set resolved_at = now() where post_id = '<id>' and resolved_at is null;
commit;
```

## When to build the tool

When this runbook is used more than about once a week, or for anything
other than an occasional post. The tool is then a page that runs the first
query and the two writes for an allowlisted account; it needs a server
action, and `src/app/actions.ts` is frozen, so it starts with Arthur.
