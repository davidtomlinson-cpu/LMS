-- Accounts, saved leagues, members and weekly picks for LMS.
--
-- Who can do what (row level security):
--   * Anyone signed in sees their own profile, the leagues they're in, those leagues' members and names.
--   * Picks: you always see your own. Other players' picks for a gameweek show only once its deadline has passed.
--   * Nothing is written straight to the tables from the app. Creating, joining and picking go through the
--     lms_* functions below, which check the rules (deadlines, one team once, still alive) on the server.
--   * Gameweeks and fixtures are written only by the lms-league-data edge function (service role), from footballdata.io.
--
-- No payments: the entry fee is shown for information only. The organiser collects it themselves.

-- ---------------------------------------------------------------- tables

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(trim(display_name)) between 1 and 40),
  created_at timestamptz not null default now()
);

-- One row per Premier League gameweek. deadline = 90 minutes before the first kick-off.
create table public.gameweeks (
  id bigint generated always as identity primary key,
  season int not null,
  number int not null check (number between 1 and 60),
  deadline timestamptz not null,
  settled_at timestamptz,
  unique (season, number)
);

create table public.fixtures (
  id bigint primary key, -- footballdata.io match id
  gameweek_id bigint not null references public.gameweeks (id) on delete cascade,
  kickoff timestamptz not null,
  home text not null,
  away text not null,
  status text not null default '',
  home_goals int,
  away_goals int,
  updated_at timestamptz not null default now()
);
create index on public.fixtures (gameweek_id);

create table public.leagues (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z0-9]{6}$'),
  name text not null check (char_length(trim(name)) between 1 and 40),
  format text not null check (format in ('Classic', 'Multi-life', 'Cup')),
  lives int not null default 1 check (lives between 1 and 5),
  fee int not null default 0 check (fee between 0 and 100),
  pot text not null default 'Rollover' check (pot in ('Rollover', 'Split')),
  start_gameweek_id bigint not null references public.gameweeks (id),
  admin_id uuid not null references public.profiles (id),
  status text not null default 'open' check (status in ('open', 'finished')),
  created_at timestamptz not null default now()
);

create table public.league_members (
  league_id uuid not null references public.leagues (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  lives_lost int not null default 0,
  out_gameweek_id bigint references public.gameweeks (id),
  primary key (league_id, user_id)
);
create index on public.league_members (user_id);

-- result: W win, D draw, L loss, P postponed (survives), X no pick made (costs a life)
create table public.picks (
  league_id uuid not null,
  user_id uuid not null,
  gameweek_id bigint not null references public.gameweeks (id),
  fixture_id bigint references public.fixtures (id),
  team text,
  result text check (result in ('W', 'D', 'L', 'P', 'X')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (league_id, user_id, gameweek_id),
  foreign key (league_id, user_id) references public.league_members (league_id, user_id) on delete cascade,
  unique (league_id, user_id, team) -- each team once per league
);
create index on public.picks (gameweek_id);

-- ---------------------------------------------------------------- helpers (used by the policies)

create function public.lms_is_member(p_league uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.league_members where league_id = p_league and user_id = auth.uid());
$$;

create function public.lms_shares_league(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.league_members a join public.league_members b using (league_id)
    where a.user_id = auth.uid() and b.user_id = p_user);
$$;

-- The gameweek currently open for picks: the next deadline still to come.
create function public.lms_open_gameweek() returns public.gameweeks
language sql stable security definer set search_path = '' as $$
  select * from public.gameweeks where deadline > now() order by deadline limit 1;
$$;

-- ---------------------------------------------------------------- row level security

alter table public.profiles enable row level security;
alter table public.gameweeks enable row level security;
alter table public.fixtures enable row level security;
alter table public.leagues enable row level security;
alter table public.league_members enable row level security;
alter table public.picks enable row level security;

create policy "see own and league-mates" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.lms_shares_league(id));
create policy "create own" on public.profiles for insert to authenticated
  with check (id = (select auth.uid()));
create policy "rename own" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "anyone reads" on public.gameweeks for select to anon, authenticated using (true);
create policy "anyone reads" on public.fixtures for select to anon, authenticated using (true);

create policy "members read" on public.leagues for select to authenticated using (public.lms_is_member(id));
create policy "members read" on public.league_members for select to authenticated using (public.lms_is_member(league_id));

create policy "own, or others after the deadline" on public.picks for select to authenticated using (
  user_id = (select auth.uid())
  or (public.lms_is_member(league_id)
      and exists (select 1 from public.gameweeks g where g.id = gameweek_id and g.deadline <= now())));

-- ---------------------------------------------------------------- actions the app calls

-- What the join screen shows for a code, without being a member yet.
create function public.lms_lookup_league(p_code text)
returns table (name text, format text, lives int, fee int, players int, admin_name text, start_number int, already boolean, can_join boolean)
language sql stable security definer set search_path = '' as $$
  select l.name, l.format, l.lives, l.fee,
         (select count(*)::int from public.league_members m where m.league_id = l.id),
         p.display_name, g.number,
         exists (select 1 from public.league_members m where m.league_id = l.id and m.user_id = auth.uid()),
         l.status = 'open' and g.deadline > now()
  from public.leagues l
  join public.profiles p on p.id = l.admin_id
  join public.gameweeks g on g.id = l.start_gameweek_id
  where auth.uid() is not null and l.code = upper(trim(p_code));
$$;

create function public.lms_create_league(p_name text, p_format text, p_lives int, p_fee int, p_pot text, p_start_gameweek bigint)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_code text;
  v_id uuid;
  v_chars constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid()) then raise exception 'Add your name first.'; end if;
  if not exists (select 1 from public.gameweeks where id = p_start_gameweek and deadline > now()) then
    raise exception 'That gameweek''s deadline has passed. Pick a later one.';
  end if;
  loop
    v_code := '';
    for i in 1..6 loop
      v_code := v_code || substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1);
    end loop;
    exit when not exists (select 1 from public.leagues where code = v_code);
  end loop;
  insert into public.leagues (code, name, format, lives, fee, pot, start_gameweek_id, admin_id)
  values (v_code, trim(p_name), p_format, case when p_format = 'Multi-life' then p_lives else 1 end,
          coalesce(p_fee, 0), coalesce(p_pot, 'Rollover'), p_start_gameweek, auth.uid())
  returning id into v_id;
  insert into public.league_members (league_id, user_id) values (v_id, auth.uid());
  return v_code;
end $$;

create function public.lms_join_league(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_league public.leagues;
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if not exists (select 1 from public.profiles where id = auth.uid()) then raise exception 'Add your name first.'; end if;
  select * into v_league from public.leagues where code = upper(trim(p_code));
  if not found then raise exception 'No league found with that code. Check with your admin.'; end if;
  if v_league.status <> 'open' or not exists (
    select 1 from public.gameweeks where id = v_league.start_gameweek_id and deadline > now()) then
    raise exception 'This league has already started, so it''s closed to new players.';
  end if;
  insert into public.league_members (league_id, user_id) values (v_league.id, auth.uid()) on conflict do nothing;
  return v_league.id;
end $$;

-- Make or change your pick for the open gameweek.
create function public.lms_make_pick(p_league uuid, p_fixture bigint, p_team text) returns void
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
             and team = p_team and gameweek_id <> v_gw.id) then
    raise exception 'You''ve already used % in this league.', p_team;
  end if;
  insert into public.picks (league_id, user_id, gameweek_id, fixture_id, team)
  values (p_league, auth.uid(), v_gw.id, p_fixture, p_team)
  on conflict (league_id, user_id, gameweek_id)
  do update set fixture_id = excluded.fixture_id, team = excluded.team, updated_at = now();
end $$;

-- Mark every pick for a finished gameweek as won, drawn or lost, take lives, and close finished leagues.
-- Only the edge function (service role) calls this, once all the gameweek's matches are done.
create function public.lms_settle_gameweek(p_gameweek bigint) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_gw public.gameweeks;
  v_league record;
  v_alive int;
  v_count int := 0;
begin
  select * into v_gw from public.gameweeks where id = p_gameweek for update;
  if not found or v_gw.settled_at is not null then return 0; end if;

  for v_league in
    select l.* from public.leagues l join public.gameweeks s on s.id = l.start_gameweek_id
    where l.status = 'open' and s.season = v_gw.season and s.number <= v_gw.number
  loop
    -- Anyone still alive with no pick gets an X (no pick).
    insert into public.picks (league_id, user_id, gameweek_id, result)
    select m.league_id, m.user_id, v_gw.id, 'X' from public.league_members m
    where m.league_id = v_league.id and m.lives_lost < v_league.lives
    on conflict (league_id, user_id, gameweek_id) do nothing;

    -- Result of each pick from its team's point of view. No score (postponed or abandoned): P, survives.
    update public.picks p set result = case
        when f.home_goals is null or f.away_goals is null then 'P'
        when f.home_goals = f.away_goals then 'D'
        when (p.team = f.home) = (f.home_goals > f.away_goals) then 'W'
        else 'L' end,
      updated_at = now()
    from public.fixtures f
    where p.league_id = v_league.id and p.gameweek_id = v_gw.id and p.fixture_id = f.id and p.result is null;

    select count(*) into v_alive from public.league_members
    where league_id = v_league.id and lives_lost < v_league.lives;

    update public.league_members m set
      lives_lost = m.lives_lost + 1,
      out_gameweek_id = case when m.lives_lost + 1 >= v_league.lives then v_gw.id end
    from public.picks p
    where p.league_id = m.league_id and p.user_id = m.user_id and p.gameweek_id = v_gw.id
      and m.league_id = v_league.id and m.lives_lost < v_league.lives and p.result in ('D', 'L', 'X');

    -- One left standing, or everyone went out together: the game is over. (A rollover starts a new league.)
    if v_alive > 1 and (select count(*) from public.league_members
                        where league_id = v_league.id and lives_lost < v_league.lives) <= 1 then
      update public.leagues set status = 'finished' where id = v_league.id;
    end if;
    v_count := v_count + 1;
  end loop;

  update public.gameweeks set settled_at = now() where id = v_gw.id;
  return v_count;
end $$;

-- ---------------------------------------------------------------- who can call what

-- The policy helpers run for signed-in players only.
revoke execute on function public.lms_is_member(uuid), public.lms_shares_league(uuid), public.lms_open_gameweek() from public, anon;
grant execute on function public.lms_is_member(uuid), public.lms_shares_league(uuid), public.lms_open_gameweek() to authenticated, service_role;
revoke execute on function public.lms_settle_gameweek(bigint) from public, anon, authenticated;
grant execute on function public.lms_settle_gameweek(bigint) to service_role;
revoke execute on function public.lms_create_league(text, text, int, int, text, bigint) from public, anon;
revoke execute on function public.lms_join_league(text) from public, anon;
revoke execute on function public.lms_make_pick(uuid, bigint, text) from public, anon;
revoke execute on function public.lms_lookup_league(text) from public, anon;
grant execute on function public.lms_create_league(text, text, int, int, text, bigint) to authenticated;
grant execute on function public.lms_join_league(text) to authenticated;
grant execute on function public.lms_make_pick(uuid, bigint, text) to authenticated;
grant execute on function public.lms_lookup_league(text) to authenticated;

-- This project doesn't grant table access to the API roles by default, so say it outright. (Without the
-- service_role grant the edge function couldn't write league_cache either, so nothing was being cached.)
grant select, insert, update, delete on public.league_cache, public.profiles, public.gameweeks, public.fixtures,
  public.leagues, public.league_members, public.picks to service_role;
grant select on public.gameweeks, public.fixtures to anon, authenticated;
grant select on public.leagues, public.league_members, public.picks to authenticated;
grant select, insert, update on public.profiles to authenticated;
