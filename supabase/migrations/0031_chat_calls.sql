-- 0031: the corner chat's calls in ai_calls (Arthur, 2026-12-01).
--
-- Two things, and nothing else:
--   1. ai_calls.kind accepts 'chat'. The kind list is a check constraint,
--      widened as 0029 widened it: dropped and added again, wider, in one
--      transaction. No row is rewritten; the new check reads every row once.
--   2. ai_chat_spend_this_month(), the month's chat spend as the database
--      counts the month, for the chat's own ceiling (src/lib/chat.ts). The
--      shape of ai_sample_spend_this_month (0029): security invoker, an
--      empty search_path, service_role only.
--
-- Until this has run the chat answers nobody: its spend cannot be read, and
-- it fails closed. The DROP takes ACCESS EXCLUSIVE on ai_calls until the
-- file commits; past 5 s of waiting it gives up and changes nothing. No
-- transaction of its own: the Supabase runner wraps the file and the SQL
-- Editor runs it as one. Run a second time it stops at
-- `function "ai_chat_spend_this_month" already exists` and changes nothing.
-- The rollback is supabase/rollback/0031_chat_calls.down.sql.
set local lock_timeout = '5s';

alter table public.ai_calls drop constraint ai_calls_kind_check;
alter table public.ai_calls add constraint ai_calls_kind_check
  check (kind in ('judge', 'golden', 'judge_allowlist', 'screen', 'sample_reply', 'chat'));

create function public.ai_chat_spend_this_month()
returns numeric
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(cost_usd), 0)
  from public.ai_calls
  where kind = 'chat'
    and created_at >= (date_trunc('month', now() at time zone 'utc') at time zone 'utc');
$$;

revoke execute on function public.ai_chat_spend_this_month() from public, anon, authenticated;
grant execute on function public.ai_chat_spend_this_month() to service_role;

do $$
begin
  if has_function_privilege('anon', 'public.ai_chat_spend_this_month()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.ai_chat_spend_this_month()', 'EXECUTE') then
    raise exception '0031: a client role can still execute ai_chat_spend_this_month';
  end if;
end
$$;
