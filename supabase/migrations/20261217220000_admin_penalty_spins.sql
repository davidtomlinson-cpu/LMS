-- Penalty wheel, take three: the admin can send any player a spin code at any time, not just after a missed pick.
--
--   kind = 'missed'  as before: after a deadline, a player still in with no pick. Applies to that gameweek.
--   kind = 'admin'   the admin's own call (a late payment, a rule broken, a forfeit, or for fun). Applies to the
--                    gameweek that's open for picks when the player spins:
--                      Lose a life      taken straight away.
--                      Random pick      their pick for the open gameweek is replaced with a random unused team.
--                      Bottom club pick their pick is replaced with the lowest unused team in the table.
--                      £5 fine          £5 on the pot, nothing else changes.
--                      No action        nothing changes.
--                    A team the wheel gives them is locked in: they can't change it.
-- One spin of each kind per player per gameweek. Every result goes on the league's penalty wheel board.

alter table public.wheel_spins add column kind text not null default 'missed' check (kind in ('missed', 'admin'));
alter table public.wheel_spins drop constraint wheel_spins_league_id_gameweek_id_user_id_key;
alter table public.wheel_spins add constraint wheel_spins_one_per_kind unique (league_id, gameweek_id, user_id, kind);
grant select (kind) on public.wheel_spins to authenticated;

-- Admin: missed-pick code (same as before, now only for 'missed' rows).
create or replace function public.lms_wheel_send_code(p_league uuid, p_user uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_gw public.gameweeks;
  v_code text;
begin
  if not exists (select 1 from public.leagues where id = p_league and admin_id = auth.uid()) then
    raise exception 'Only the league admin can send spin codes.';
  end if;
  v_gw := public.lms_wheel_case(p_league, p_user);
  select code into v_code from public.wheel_spins
  where league_id = p_league and gameweek_id = v_gw.id and user_id = p_user and kind = 'missed';
  if v_code is not null then return v_code; end if;
  v_code := public.lms_wheel_new_code();
  insert into public.wheel_spins (league_id, gameweek_id, user_id, reason, code, kind)
  values (p_league, v_gw.id, p_user, 'Missed GW' || v_gw.number || ' pick', v_code, 'missed')
  on conflict (league_id, gameweek_id, user_id, kind) do update set code = excluded.code, notified_at = now();
  return v_code;
end $$;

create function public.lms_wheel_new_code() returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_code text;
  v_chars constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  loop
    v_code := '';
    for i in 1..6 loop v_code := v_code || substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1); end loop;
    exit when not exists (select 1 from public.wheel_spins where code = v_code);
  end loop;
  return v_code;
end $$;

-- Admin: send any player still in (yourself included) a spin code, any time the league is running.
create function public.lms_wheel_send_penalty(p_league uuid, p_user uuid, p_reason text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_league public.leagues;
  v_gw public.gameweeks := public.lms_open_gameweek();
  v_start public.gameweeks;
  v_m public.league_members;
  v_row public.wheel_spins;
  v_reason text := nullif(left(trim(coalesce(p_reason, '')), 80), '');
  v_code text;
begin
  select * into v_league from public.leagues where id = p_league and admin_id = auth.uid();
  if not found then raise exception 'Only the league admin can send spin codes.'; end if;
  if v_league.status <> 'open' then raise exception 'This league has finished.'; end if;
  if v_gw.id is null then raise exception 'There''s no gameweek open for picks right now.'; end if;
  select * into v_start from public.gameweeks where id = v_league.start_gameweek_id;
  if v_gw.season <> v_start.season then raise exception 'This league''s season is over.'; end if;
  select * into v_m from public.league_members where league_id = p_league and user_id = p_user;
  if not found then raise exception 'That player isn''t in this league.'; end if;
  if v_m.lives_lost >= v_league.lives then raise exception 'That player is already out.'; end if;

  -- One unspun admin code per player: resend it (with the new reason) rather than stacking codes.
  select * into v_row from public.wheel_spins
  where league_id = p_league and user_id = p_user and kind = 'admin' and spun_at is null;
  if found then
    update public.wheel_spins set reason = coalesce(v_reason, reason), notified_at = now() where id = v_row.id;
    return v_row.code;
  end if;
  if exists (select 1 from public.wheel_spins where league_id = p_league and user_id = p_user and kind = 'admin'
             and gameweek_id = v_gw.id) then
    raise exception 'That player has already had a penalty spin for GW%.', v_gw.number;
  end if;
  v_code := public.lms_wheel_new_code();
  insert into public.wheel_spins (league_id, gameweek_id, user_id, reason, code, kind)
  values (p_league, v_gw.id, p_user, coalesce(v_reason, 'Penalty from the admin'), v_code, 'admin');
  return v_code;
end $$;

-- Admin: every unused code in the league, both kinds.
create function public.lms_wheel_pending(p_league uuid) returns table (user_id uuid, code text, kind text, reason text)
language sql stable security definer set search_path = '' as $$
  select w.user_id, w.code, w.kind, w.reason from public.wheel_spins w join public.leagues l on l.id = w.league_id
  where w.league_id = p_league and l.admin_id = auth.uid() and w.spun_at is null and w.code is not null;
$$;

-- Player: spin with your code. The server picks the outcome and applies it.
create or replace function public.lms_wheel_spin_code(p_code text) returns public.wheel_spins
language plpgsql security definer set search_path = '' as $$
declare
  v_spin public.wheel_spins;
  v_gw public.gameweeks;
  v_start public.gameweeks;
  v_league public.leagues;
  v_m public.league_members;
  v_name text;
  v_i int := floor(random() * 5)::int;
  v_fx bigint;
  v_team text;
  v_left int;
  v_admin boolean;
  v_labels constant text[] := array['Lose a life', 'Random pick', 'Bottom club pick', '£5 fine', 'No action'];
begin
  select * into v_spin from public.wheel_spins where code = upper(trim(p_code)) for update;
  if not found or v_spin.user_id is distinct from auth.uid() then raise exception 'That spin code isn''t right. Check it with your admin.'; end if;
  if v_spin.spun_at is not null then raise exception 'You''ve already used this spin code.'; end if;
  select * into v_league from public.leagues where id = v_spin.league_id;
  select * into v_m from public.league_members where league_id = v_spin.league_id and user_id = v_spin.user_id for update;
  v_admin := v_spin.kind = 'admin';

  if v_admin then
    -- Applies to whichever gameweek is open for picks now.
    if v_league.status <> 'open' then raise exception 'This league has finished.'; end if;
    if v_m.lives_lost >= v_league.lives then raise exception 'You''re already out of this league.'; end if;
    v_gw := public.lms_open_gameweek();
    if v_gw.id is null then raise exception 'There''s no gameweek open for picks right now. Try again once fixtures are out.'; end if;
    select * into v_start from public.gameweeks where id = v_league.start_gameweek_id;
    if v_gw.season <> v_start.season then raise exception 'This league''s season is over.'; end if;
    if v_gw.id <> v_spin.gameweek_id then
      if exists (select 1 from public.wheel_spins where league_id = v_spin.league_id and user_id = v_spin.user_id
                 and kind = 'admin' and gameweek_id = v_gw.id) then
        raise exception 'You''ve already had a penalty spin for GW%.', v_gw.number;
      end if;
      update public.wheel_spins set gameweek_id = v_gw.id where id = v_spin.id;
    end if;
  else
    v_gw := public.lms_wheel_case(v_spin.league_id, v_spin.user_id);
    if v_gw.id <> v_spin.gameweek_id then raise exception 'This spin code has run out. The gameweek has moved on.'; end if;
  end if;
  select display_name into v_name from public.profiles where id = v_spin.user_id;

  if v_i in (1, 2) then
    with teams as (
      select f.id fx, t.team, f.kickoff > now() as to_play
      from public.fixtures f cross join lateral (values (f.home), (f.away)) t(team)
      where f.gameweek_id = v_gw.id
        and (not v_admin or f.kickoff > now())
        and not exists (select 1 from public.picks p where p.league_id = v_spin.league_id and p.user_id = v_spin.user_id
                        and p.team = t.team and p.gameweek_id <> v_gw.id)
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
    if not v_admin then
      insert into public.picks (league_id, user_id, gameweek_id, result, source) values (v_spin.league_id, v_spin.user_id, v_gw.id, 'X', 'wheel');
    end if;
    update public.league_members set lives_lost = lives_lost + 1,
      out_gameweek_id = case when lives_lost + 1 >= v_league.lives then v_gw.id end
    where league_id = v_spin.league_id and user_id = v_spin.user_id;
    v_left := v_league.lives - v_m.lives_lost - 1;
    if v_admin and v_left <= 0 then
      delete from public.picks where league_id = v_spin.league_id and user_id = v_spin.user_id and gameweek_id = v_gw.id;
    end if;
  elsif v_i in (1, 2) then
    insert into public.picks (league_id, user_id, gameweek_id, fixture_id, team, source)
    values (v_spin.league_id, v_spin.user_id, v_gw.id, v_fx, v_team, 'wheel')
    on conflict (league_id, user_id, gameweek_id)
    do update set fixture_id = excluded.fixture_id, team = excluded.team, source = 'wheel', result = null, updated_at = now();
  elsif not v_admin then
    insert into public.picks (league_id, user_id, gameweek_id, result, source) values (v_spin.league_id, v_spin.user_id, v_gw.id, 'P', 'wheel');
  end if;

  update public.wheel_spins set outcome = v_i, label = v_labels[v_i + 1], team = v_team, spun_at = now(),
    detail = case v_i
      when 0 then case when v_left <= 0 then v_name || ' is knocked out.'
                       else v_name || ' drops to ' || v_left || case when v_left = 1 then ' life.' else ' lives.' end end
      when 1 then v_name || ' is given ' || v_team || ' for GW' || v_gw.number || '.'
      when 2 then v_name || ' is given ' || v_team || ', bottom of the league, for GW' || v_gw.number || '.'
      when 3 then v_name || ' pays £5 into the pot' || case when v_admin then '.' else ' and keeps their place.' end
      else 'No penalty for ' || v_name || '.' end
  where id = v_spin.id
  returning * into v_spin;
  v_spin.code := null; -- not needed back
  return v_spin;
end $$;

-- A team the wheel gave you is locked in for that gameweek.
create or replace function public.lms_make_pick(p_league uuid, p_fixture bigint, p_team text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_me public.league_members;
  v_league public.leagues;
  v_fx public.fixtures;
  v_gw public.gameweeks;
  v_start public.gameweeks;
begin
  select * into v_me from public.league_members where league_id = p_league and user_id = auth.uid();
  if not found then raise exception 'You''re not in this league.'; end if;
  select * into v_league from public.leagues where id = p_league;
  if v_league.status <> 'open' then raise exception 'This league has finished.'; end if;
  if v_me.lives_lost >= v_league.lives then raise exception 'You''re out of this league.'; end if;
  select * into v_fx from public.fixtures where id = p_fixture;
  if not found or p_team not in (v_fx.home, v_fx.away) then raise exception 'Pick a team from this gameweek''s fixtures.'; end if;
  select * into v_gw from public.gameweeks where id = v_fx.gameweek_id;
  if v_gw.deadline <= now() then raise exception 'The deadline for GW% has passed.', v_gw.number; end if;
  if v_gw.id is distinct from (public.lms_open_gameweek()).id then
    raise exception 'Picks for GW% open once GW% closes.', v_gw.number, (public.lms_open_gameweek()).number;
  end if;
  if v_fx.kickoff <= now() then raise exception 'That match has already kicked off.'; end if;
  select * into v_start from public.gameweeks where id = v_league.start_gameweek_id;
  if v_gw.season <> v_start.season or v_gw.number < v_start.number then
    raise exception 'This league starts in GW%.', v_start.number;
  end if;
  if exists (select 1 from public.picks where league_id = p_league and user_id = auth.uid()
             and gameweek_id = v_gw.id and source = 'wheel') then
    raise exception 'The penalty wheel picked your GW% team. It can''t be changed.', v_gw.number;
  end if;
  if exists (select 1 from public.picks where league_id = p_league and user_id = auth.uid()
             and team = p_team and gameweek_id <> v_gw.id) then
    raise exception 'You''ve already used % in this league.', p_team;
  end if;
  insert into public.picks (league_id, user_id, gameweek_id, fixture_id, team)
  values (p_league, auth.uid(), v_gw.id, p_fixture, p_team)
  on conflict (league_id, user_id, gameweek_id)
  do update set fixture_id = excluded.fixture_id, team = excluded.team, updated_at = now();
end $$;

revoke execute on function public.lms_wheel_new_code(), public.lms_wheel_send_penalty(uuid, uuid, text),
  public.lms_wheel_pending(uuid) from public, anon;
grant execute on function public.lms_wheel_send_penalty(uuid, uuid, text), public.lms_wheel_pending(uuid) to authenticated;
