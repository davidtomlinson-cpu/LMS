-- Penalty wheel, take two: the player spins it themselves, with a spin code from the admin.
--
--   1. After a deadline, anyone still in with no pick is a case (as before).
--   2. The admin sends them a 6-character spin code (lms_wheel_send_code).
--   3. The player enters the code and spins (lms_wheel_spin_code). Only that player, with that code, can spin it.
--      The server picks the outcome at random and applies it, as before.
--   4. Every result goes on the league's penalty wheel board (wheel_spins, readable by the league).
-- A case nobody spins before the gameweek's results are settled still costs a life.

alter table public.wheel_spins add column code text unique check (code ~ '^[A-Z0-9]{6}$');

-- Members read the board, but not the codes: only the admin gets those (lms_wheel_codes), and the player gets theirs
-- from the admin.
revoke select on public.wheel_spins from authenticated;
grant select (id, league_id, gameweek_id, user_id, reason, notified_at, outcome, label, detail, team, spun_at)
  on public.wheel_spins to authenticated;

-- The first version's admin-spins functions, lms_wheel_notify(uuid, uuid) and lms_wheel_spin(uuid, uuid), are left
-- in place so the site keeps working until this ships. They're removed in 20261216000000_drop_admin_spin.sql.

-- Is this player a case right now? Returns the gameweek. No admin check: callers do their own.
create function public.lms_wheel_case(p_league uuid, p_user uuid) returns public.gameweeks
language plpgsql stable security definer set search_path = '' as $$
declare
  v_league public.leagues;
  v_gw public.gameweeks;
  v_start public.gameweeks;
  v_m public.league_members;
begin
  select * into v_league from public.leagues where id = p_league;
  if not found then raise exception 'League not found.'; end if;
  if v_league.status <> 'open' then raise exception 'This league has finished.'; end if;
  v_gw := public.lms_wheel_gameweek();
  if v_gw.id is null then raise exception 'The wheel is closed: this gameweek''s results are already in.'; end if;
  select * into v_start from public.gameweeks where id = v_league.start_gameweek_id;
  if v_gw.season <> v_start.season or v_gw.number < v_start.number then raise exception 'This league hadn''t started by GW%.', v_gw.number; end if;
  select * into v_m from public.league_members where league_id = p_league and user_id = p_user;
  if not found then raise exception 'That player isn''t in this league.'; end if;
  if v_m.lives_lost >= v_league.lives then raise exception 'That player is already out.'; end if;
  if exists (select 1 from public.picks where league_id = p_league and user_id = p_user and gameweek_id = v_gw.id) then
    raise exception 'There''s already a GW% pick or wheel result for this player.', v_gw.number;
  end if;
  return v_gw;
end $$;

-- Admin: make (or fetch) the spin code for a player's case.
create function public.lms_wheel_send_code(p_league uuid, p_user uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_gw public.gameweeks;
  v_code text;
  v_chars constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  if not exists (select 1 from public.leagues where id = p_league and admin_id = auth.uid()) then
    raise exception 'Only the league admin can send spin codes.';
  end if;
  v_gw := public.lms_wheel_case(p_league, p_user);
  select code into v_code from public.wheel_spins where league_id = p_league and gameweek_id = v_gw.id and user_id = p_user;
  if v_code is not null then return v_code; end if;
  loop
    v_code := '';
    for i in 1..6 loop v_code := v_code || substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1); end loop;
    exit when not exists (select 1 from public.wheel_spins where code = v_code);
  end loop;
  insert into public.wheel_spins (league_id, gameweek_id, user_id, reason, code)
  values (p_league, v_gw.id, p_user, 'Missed GW' || v_gw.number || ' pick', v_code)
  on conflict (league_id, gameweek_id, user_id) do update set code = excluded.code, notified_at = now();
  return v_code;
end $$;

-- Admin: the codes they've sent that haven't been used yet, to show and resend.
create function public.lms_wheel_codes(p_league uuid) returns table (user_id uuid, code text)
language sql stable security definer set search_path = '' as $$
  select w.user_id, w.code from public.wheel_spins w join public.leagues l on l.id = w.league_id
  where w.league_id = p_league and l.admin_id = auth.uid() and w.spun_at is null and w.code is not null;
$$;

-- Player: spin with your code. The server picks the outcome and applies it.
create function public.lms_wheel_spin_code(p_code text) returns public.wheel_spins
language plpgsql security definer set search_path = '' as $$
declare
  v_spin public.wheel_spins;
  v_gw public.gameweeks;
  v_league public.leagues;
  v_m public.league_members;
  v_name text;
  v_i int := floor(random() * 5)::int;
  v_fx bigint;
  v_team text;
  v_left int;
  v_labels constant text[] := array['Lose a life', 'Random pick', 'Bottom club pick', '£5 fine', 'No action'];
begin
  select * into v_spin from public.wheel_spins where code = upper(trim(p_code)) for update;
  if not found or v_spin.user_id is distinct from auth.uid() then raise exception 'That spin code isn''t right. Check it with your admin.'; end if;
  if v_spin.spun_at is not null then raise exception 'You''ve already used this spin code.'; end if;
  v_gw := public.lms_wheel_case(v_spin.league_id, v_spin.user_id);
  if v_gw.id <> v_spin.gameweek_id then raise exception 'This spin code has run out. The gameweek has moved on.'; end if;
  select * into v_league from public.leagues where id = v_spin.league_id;
  select * into v_m from public.league_members where league_id = v_spin.league_id and user_id = v_spin.user_id for update;
  select display_name into v_name from public.profiles where id = v_spin.user_id;

  if v_i in (1, 2) then
    with teams as (
      select f.id fx, t.team, f.kickoff > now() as to_play
      from public.fixtures f cross join lateral (values (f.home), (f.away)) t(team)
      where f.gameweek_id = v_gw.id
        and not exists (select 1 from public.picks p where p.league_id = v_spin.league_id and p.user_id = v_spin.user_id and p.team = t.team)
    ), results as (
      select f.home team, f.home_goals gf, f.away_goals ga from public.fixtures f join public.gameweeks g on g.id = f.gameweek_id
      where g.season = v_gw.season and f.home_goals is not null and f.away_goals is not null
      union all
      select f.away, f.away_goals, f.home_goals from public.fixtures f join public.gameweeks g on g.id = f.gameweek_id
      where g.season = v_gw.season and f.home_goals is not null and f.away_goals is not null
    ), tbl as (
      select team, sum(case when gf > ga then 3 when gf = ga then 1 else 0 end) pts, sum(gf - ga) gd, sum(gf) gf
      from results group by team
    )
    select t.fx, t.team into v_fx, v_team from teams t left join tbl on tbl.team = t.team
    order by
      case when v_i = 1 then t.to_play end desc nulls last,
      case when v_i = 1 then random() end,
      coalesce(tbl.pts, 0), coalesce(tbl.gd, 0), coalesce(tbl.gf, 0), t.team
    limit 1;
    if v_team is null then v_i := 4; end if; -- nothing left to give them
  end if;

  if v_i = 0 then
    insert into public.picks (league_id, user_id, gameweek_id, result, source) values (v_spin.league_id, v_spin.user_id, v_gw.id, 'X', 'wheel');
    update public.league_members set lives_lost = lives_lost + 1,
      out_gameweek_id = case when lives_lost + 1 >= v_league.lives then v_gw.id end
    where league_id = v_spin.league_id and user_id = v_spin.user_id;
    v_left := v_league.lives - v_m.lives_lost - 1;
  elsif v_i in (1, 2) then
    insert into public.picks (league_id, user_id, gameweek_id, fixture_id, team, source) values (v_spin.league_id, v_spin.user_id, v_gw.id, v_fx, v_team, 'wheel');
  else
    insert into public.picks (league_id, user_id, gameweek_id, result, source) values (v_spin.league_id, v_spin.user_id, v_gw.id, 'P', 'wheel');
  end if;

  update public.wheel_spins set outcome = v_i, label = v_labels[v_i + 1], team = v_team, spun_at = now(),
    detail = case v_i
      when 0 then case when v_left <= 0 then v_name || ' is knocked out.'
                       else v_name || ' drops to ' || v_left || case when v_left = 1 then ' life.' else ' lives.' end end
      when 1 then v_name || ' is given ' || v_team || ' for GW' || v_gw.number || '.'
      when 2 then v_name || ' is given ' || v_team || ', bottom of the league, for GW' || v_gw.number || '.'
      when 3 then v_name || ' pays £5 into the pot and keeps their place.'
      else 'No penalty for ' || v_name || '.' end
  where id = v_spin.id
  returning * into v_spin;
  v_spin.code := null; -- not needed back
  return v_spin;
end $$;

revoke execute on function public.lms_wheel_case(uuid, uuid), public.lms_wheel_send_code(uuid, uuid),
  public.lms_wheel_codes(uuid), public.lms_wheel_spin_code(text) from public, anon;
grant execute on function public.lms_wheel_send_code(uuid, uuid), public.lms_wheel_codes(uuid), public.lms_wheel_spin_code(text)
  to authenticated;
