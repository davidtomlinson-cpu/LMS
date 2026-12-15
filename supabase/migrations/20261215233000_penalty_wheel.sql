-- The penalty wheel, for real leagues.
--
-- After a gameweek's deadline, anyone still alive with no pick is a "case" for their league's admin. The admin tells
-- the league (lms_wheel_notify), then spins (lms_wheel_spin). The server picks the outcome at random and applies it
-- straight away, so a spin can't be redone by refreshing:
--   0 Lose a life       a life goes now (pick row: no team, X, source wheel)
--   1 Random pick       a random team from the gameweek they haven't used (matches still to play first)
--   2 Bottom club pick  the lowest team in the Premier League table from the gameweek they haven't used
--   3 £5 fine           they keep their place this week (P) and £5 goes on the league's pot
--   4 No action         they keep their place this week (P)
-- If the admin doesn't spin before the gameweek is settled, a missed pick costs a life as before.

alter table public.picks add column source text not null default 'player' check (source in ('player', 'wheel'));

create table public.wheel_spins (
  id bigint generated always as identity primary key,
  league_id uuid not null,
  gameweek_id bigint not null references public.gameweeks (id),
  user_id uuid not null,
  reason text not null,
  notified_at timestamptz not null default now(),
  outcome int check (outcome between 0 and 4),
  label text,
  detail text,
  team text,
  spun_at timestamptz,
  unique (league_id, gameweek_id, user_id),
  foreign key (league_id, user_id) references public.league_members (league_id, user_id) on delete cascade
);

alter table public.wheel_spins enable row level security;
create policy "members read" on public.wheel_spins for select to authenticated using (public.lms_is_member(league_id));
grant select on public.wheel_spins to authenticated;
grant select, insert, update, delete on public.wheel_spins to service_role;

-- The gameweek the wheel is for: deadline passed, results not settled yet.
create function public.lms_wheel_gameweek() returns public.gameweeks
language sql stable security definer set search_path = '' as $$
  select * from public.gameweeks where deadline <= now() and settled_at is null order by deadline desc limit 1;
$$;

-- Checks shared by notify and spin. Returns the gameweek.
create function public.lms_wheel_check(p_league uuid, p_user uuid) returns public.gameweeks
language plpgsql stable security definer set search_path = '' as $$
declare
  v_league public.leagues;
  v_gw public.gameweeks;
  v_start public.gameweeks;
  v_m public.league_members;
begin
  select * into v_league from public.leagues where id = p_league;
  if not found or v_league.admin_id is distinct from auth.uid() then raise exception 'Only the league admin can spin the wheel.'; end if;
  if v_league.status <> 'open' then raise exception 'This league has finished.'; end if;
  v_gw := public.lms_wheel_gameweek();
  if v_gw.id is null then raise exception 'No gameweek is waiting for wheel decisions.'; end if;
  select * into v_start from public.gameweeks where id = v_league.start_gameweek_id;
  if v_gw.season <> v_start.season or v_gw.number < v_start.number then raise exception 'This league hadn''t started by GW%.', v_gw.number; end if;
  select * into v_m from public.league_members where league_id = p_league and user_id = p_user;
  if not found then raise exception 'That player isn''t in this league.'; end if;
  if v_m.lives_lost >= v_league.lives then raise exception 'That player is already out.'; end if;
  if exists (select 1 from public.picks where league_id = p_league and user_id = p_user and gameweek_id = v_gw.id) then
    raise exception 'That player already has a GW% pick.', v_gw.number;
  end if;
  return v_gw;
end $$;

create function public.lms_wheel_notify(p_league uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_gw public.gameweeks := public.lms_wheel_check(p_league, p_user);
begin
  insert into public.wheel_spins (league_id, gameweek_id, user_id, reason)
  values (p_league, v_gw.id, p_user, 'Missed GW' || v_gw.number || ' pick')
  on conflict do nothing;
end $$;

create function public.lms_wheel_spin(p_league uuid, p_user uuid) returns public.wheel_spins
language plpgsql security definer set search_path = '' as $$
declare
  v_gw public.gameweeks := public.lms_wheel_check(p_league, p_user);
  v_league public.leagues;
  v_m public.league_members;
  v_spin public.wheel_spins;
  v_name text;
  v_i int := floor(random() * 5)::int;
  v_fx bigint;
  v_team text;
  v_left int;
  v_labels constant text[] := array['Lose a life', 'Random pick', 'Bottom club pick', '£5 fine', 'No action'];
begin
  select * into v_spin from public.wheel_spins where league_id = p_league and user_id = p_user and gameweek_id = v_gw.id for update;
  if not found then raise exception 'Tell the league before you spin.'; end if;
  if v_spin.spun_at is not null then raise exception 'The wheel has already been spun for this player.'; end if;
  select * into v_league from public.leagues where id = p_league;
  select * into v_m from public.league_members where league_id = p_league and user_id = p_user for update;
  select display_name into v_name from public.profiles where id = p_user;

  if v_i in (1, 2) then
    -- A team from this gameweek the player hasn't used in this league.
    with teams as (
      select f.id fx, t.team, f.kickoff > now() as to_play
      from public.fixtures f cross join lateral (values (f.home), (f.away)) t(team)
      where f.gameweek_id = v_gw.id
        and not exists (select 1 from public.picks p where p.league_id = p_league and p.user_id = p_user and p.team = t.team)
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
    insert into public.picks (league_id, user_id, gameweek_id, result, source) values (p_league, p_user, v_gw.id, 'X', 'wheel');
    update public.league_members set lives_lost = lives_lost + 1,
      out_gameweek_id = case when lives_lost + 1 >= v_league.lives then v_gw.id end
    where league_id = p_league and user_id = p_user;
    v_left := v_league.lives - v_m.lives_lost - 1;
  elsif v_i in (1, 2) then
    insert into public.picks (league_id, user_id, gameweek_id, fixture_id, team, source) values (p_league, p_user, v_gw.id, v_fx, v_team, 'wheel');
  else
    insert into public.picks (league_id, user_id, gameweek_id, result, source) values (p_league, p_user, v_gw.id, 'P', 'wheel');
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
  return v_spin;
end $$;

-- Settling: a wheel "lose a life" has already taken its life, so don't take another.
create or replace function public.lms_settle_gameweek(p_gameweek bigint) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_gw public.gameweeks;
  v_league record;
  v_count int := 0;
begin
  select * into v_gw from public.gameweeks where id = p_gameweek for update;
  if not found or v_gw.settled_at is not null then return 0; end if;
  for v_league in
    select l.* from public.leagues l join public.gameweeks s on s.id = l.start_gameweek_id
    where l.status = 'open' and s.season = v_gw.season and s.number <= v_gw.number
  loop
    insert into public.picks (league_id, user_id, gameweek_id, result)
    select m.league_id, m.user_id, v_gw.id, 'X' from public.league_members m
    where m.league_id = v_league.id and m.lives_lost < v_league.lives
    on conflict (league_id, user_id, gameweek_id) do nothing;

    update public.picks p set result = case
        when f.home_goals is null or f.away_goals is null then 'P'
        when f.home_goals = f.away_goals then 'D'
        when (p.team = f.home) = (f.home_goals > f.away_goals) then 'W'
        else 'L' end,
      updated_at = now()
    from public.fixtures f
    where p.league_id = v_league.id and p.gameweek_id = v_gw.id and p.fixture_id = f.id and p.result is null;

    update public.league_members m set
      lives_lost = m.lives_lost + 1,
      out_gameweek_id = case when m.lives_lost + 1 >= v_league.lives then v_gw.id end
    from public.picks p
    where p.league_id = m.league_id and p.user_id = m.user_id and p.gameweek_id = v_gw.id
      and m.league_id = v_league.id and m.lives_lost < v_league.lives and p.result in ('D', 'L', 'X')
      and not (p.source = 'wheel' and p.team is null);

    -- Counted before the wheel or this round took anyone out: one left, or everyone out together, ends it.
    if (select count(*) from public.league_members
        where league_id = v_league.id and (lives_lost < v_league.lives or out_gameweek_id = v_gw.id)) > 1
       and (select count(*) from public.league_members
            where league_id = v_league.id and lives_lost < v_league.lives) <= 1 then
      update public.leagues set status = 'finished' where id = v_league.id;
    end if;
    v_count := v_count + 1;
  end loop;
  update public.gameweeks set settled_at = now() where id = v_gw.id;
  return v_count;
end $$;

revoke execute on function public.lms_settle_gameweek(bigint) from public, anon, authenticated;
grant execute on function public.lms_settle_gameweek(bigint) to service_role;
revoke execute on function public.lms_wheel_gameweek(), public.lms_wheel_check(uuid, uuid),
  public.lms_wheel_notify(uuid, uuid), public.lms_wheel_spin(uuid, uuid) from public, anon;
grant execute on function public.lms_wheel_notify(uuid, uuid), public.lms_wheel_spin(uuid, uuid) to authenticated;
