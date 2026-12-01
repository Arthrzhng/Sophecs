-- 0031: the corner chat's calls in ai_calls (Arthur, 2026-12-01).
--
-- Two things, and nothing else:
--   1. ai_calls.kind accepts 'chat'. The kind list is a check constraint,
--      widened as 0029 widened it: dropped and added again, wider, in one
--      transaction. No row is rewritten; the new check reads every row once.
--   2. reserve_chat_call(), which a message must pass before its paid call
--      is made (src/lib/chat.ts). Under one advisory lock it counts the
--      reader's chat calls in the last 24 hours and the month's chat
--      spend, and only if both have room writes the call's row at the most
--      the call can cost. The row is the reservation: the next message, the
--      reader's or anyone's, counts it. So neither the reader's messages a
--      day nor the month's ceiling can be passed by calls made at the same
--      moment, which a count read before the call and a row written after
--      it would allow (the judge's reservation, 0028, for the same
--      reason). The code then sets the row to what the call did cost, or
--      takes it out of the count when the call was not made.
--
-- Security invoker, an empty search_path, service_role only, as 0028 and
-- 0029. The lock is one for all chat calls, held for the few milliseconds
-- of two indexed reads and an insert.
--
-- Until this has run the chat answers nobody: the reservation cannot be
-- made, and the code fails closed. The DROP takes ACCESS EXCLUSIVE on
-- ai_calls until the file commits; past 5 s of waiting it gives up and
-- changes nothing. No transaction of its own: the Supabase runner wraps
-- the file and the SQL Editor runs it as one. Run a second time it stops
-- at `function "reserve_chat_call" already exists` and changes nothing.
-- The rollback is supabase/rollback/0031_chat_calls.down.sql, and
-- scripts/test-0031-chat-calls.sh runs both on a throwaway database.
set local lock_timeout = '5s';

alter table public.ai_calls drop constraint ai_calls_kind_check;
alter table public.ai_calls add constraint ai_calls_kind_check
  check (kind in ('judge', 'golden', 'judge_allowlist', 'screen', 'sample_reply', 'chat'));

create function public.reserve_chat_call(
  p_id text,
  p_user uuid,
  p_daily integer,
  p_ceiling numeric,
  p_cost numeric,
  p_model text,
  p_prompt_version text
)
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_today integer;
  v_month numeric;
begin
  perform pg_advisory_xact_lock(hashtextextended('sophecs.chat_call', 0));

  select count(*) into v_today
    from public.ai_calls
   where user_id = p_user and kind = 'chat' and counts_toward_cap
     and created_at >= now() - interval '24 hours';
  if v_today >= p_daily then
    return 'daily';
  end if;

  select coalesce(sum(cost_usd), 0) into v_month
    from public.ai_calls
   where kind = 'chat'
     and created_at >= (date_trunc('month', now() at time zone 'utc') at time zone 'utc');
  if v_month + p_cost > p_ceiling then
    return 'ceiling';
  end if;

  insert into public.ai_calls (id, user_id, kind, model, cost_usd, latency_ms, debate_id, prompt_version)
  values (p_id, p_user, 'chat', p_model, p_cost, 0, null, p_prompt_version);
  return 'ok';
end;
$$;

revoke execute on function public.reserve_chat_call(text, uuid, integer, numeric, numeric, text, text)
  from public, anon, authenticated;
grant execute on function public.reserve_chat_call(text, uuid, integer, numeric, numeric, text, text)
  to service_role;

do $$
begin
  if has_function_privilege('anon', 'public.reserve_chat_call(text, uuid, integer, numeric, numeric, text, text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.reserve_chat_call(text, uuid, integer, numeric, numeric, text, text)', 'EXECUTE') then
    raise exception '0031: a client role can still execute reserve_chat_call';
  end if;
end
$$;
