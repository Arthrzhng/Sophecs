-- Rollback of 0031. Refuses while ai_calls holds a chat call: the narrower
-- check could not be added over one, and the month's spend would lose it.
set local lock_timeout = '5s';

lock table public.ai_calls in share row exclusive mode;

do $$
begin
  if exists (select 1 from public.ai_calls where kind = 'chat') then
    raise exception '0031 rollback: ai_calls has chat calls; not removing them';
  end if;
end
$$;

drop function public.reserve_chat_call(text, uuid, integer, numeric, numeric, text, text);
alter table public.ai_calls drop constraint ai_calls_kind_check;
alter table public.ai_calls add constraint ai_calls_kind_check
  check (kind in ('judge', 'golden', 'judge_allowlist', 'screen', 'sample_reply'));
