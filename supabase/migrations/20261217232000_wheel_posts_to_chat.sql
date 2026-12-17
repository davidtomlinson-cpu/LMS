-- Penalty wheel posts to the gameweek chat on its own: one card when a spin code is sent (or sent again), and one
-- with the result when the player spins. A trigger on wheel_spins, so it covers every way a code is sent
-- (missed pick or the admin's own penalty) without changing those functions.

alter table public.chat_messages
  add column kind text not null default 'user' check (kind in ('user', 'wheel_sent', 'wheel_result'));
-- Players can't set kind (it isn't in the insert grant), so only the server makes wheel cards.

create function public.lms_wheel_to_chat() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  select display_name into v_name from public.profiles where id = new.user_id;
  v_name := coalesce(v_name, 'A player');
  if new.spun_at is not null and (tg_op = 'INSERT' or old.spun_at is null) then
    insert into public.chat_messages (league_id, gameweek_id, user_id, kind, body)
    values (new.league_id, new.gameweek_id, new.user_id, 'wheel_result',
            left(v_name || ': ' || coalesce(new.label, 'spun') || E'\n' || coalesce(new.detail, ''), 500));
  elsif new.spun_at is null and (tg_op = 'INSERT' or new.notified_at is distinct from old.notified_at) then
    insert into public.chat_messages (league_id, gameweek_id, user_id, kind, body)
    values (new.league_id, new.gameweek_id, new.user_id, 'wheel_sent',
            left(v_name || ' has a penalty spin' || E'\n' ||
                 coalesce(nullif(btrim(new.reason), '') || '. ', '') ||
                 'The admin has sent a spin code. Possible outcomes: lose a life, random team, bottom club, £5 fine or no action.', 500));
  end if;
  return null;
end $$;
revoke execute on function public.lms_wheel_to_chat() from public, anon, authenticated;

create trigger wheel_to_chat after insert or update of notified_at, spun_at on public.wheel_spins
  for each row execute function public.lms_wheel_to_chat();
