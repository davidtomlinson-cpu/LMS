-- Paid entry through Stripe Checkout.
--
--   * A league with an entry fee and `pay_online` on asks each player (the admin too) to pay before they can pick.
--   * The player taps Pay, the edge function `lms-payments` opens a Stripe Checkout page (card details go straight to
--     Stripe), and Stripe's webhook (or the app's "confirm" call on return) marks them paid.
--   * The player pays the fee plus Stripe's card fee (1.5% + 20p, as the design shows), so the pot gets the full fee.
--   * The winner takes the whole pot. Paying it out is done by hand from the Stripe balance for now.
--
-- Existing leagues keep the old rule (fee shown for information, organiser collects), so nobody already playing is
-- suddenly locked out: `pay_online` defaults to false and only new leagues get it, and only while payments are on
-- (app_config 'payments' = 'on'). Turn it on once the Stripe keys are set:
--   insert into public.app_config values ('payments', 'on') on conflict (key) do update set value = excluded.value;

create table public.app_config (key text primary key, value text not null);
alter table public.app_config enable row level security; -- no policies: server only
grant select, insert, update, delete on public.app_config to service_role;

create function public.lms_payments_on() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select value = 'on' from public.app_config where key = 'payments'), false);
$$;

alter table public.leagues add column pay_online boolean not null default false;
alter table public.league_members add column paid_at timestamptz;

-- What a player is charged, in pence: the fee plus the card fee.
create function public.lms_entry_pence(p_fee int) returns int
language sql immutable set search_path = '' as $$
  select p_fee * 100 + round(p_fee * 1.5 + 20)::int;
$$;

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null,
  user_id uuid not null,
  stripe_session_id text not null unique,
  stripe_payment_intent text,
  fee_pence int not null,         -- goes to the pot
  total_pence int not null,       -- what the card was charged
  status text not null default 'pending' check (status in ('pending', 'paid', 'expired')),
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  foreign key (league_id, user_id) references public.league_members (league_id, user_id) on delete cascade
);
create index on public.payments (league_id);
alter table public.payments enable row level security;
create policy "own, or the admin's league" on public.payments for select to authenticated using (
  user_id = (select auth.uid())
  or exists (select 1 from public.leagues l where l.id = league_id and l.admin_id = (select auth.uid())));
grant select on public.payments to authenticated;
grant select, insert, update, delete on public.payments to service_role;

-- Called by the edge function once Stripe says a Checkout session is paid. Safe to call twice.
create function public.lms_record_payment(p_session text, p_intent text, p_amount int) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.payments;
begin
  select * into v from public.payments where stripe_session_id = p_session for update;
  if not found then raise exception 'Unknown checkout session %', p_session; end if;
  if p_amount is distinct from v.total_pence then raise exception 'Paid % but expected %', p_amount, v.total_pence; end if;
  if v.status <> 'paid' then
    update public.payments set status = 'paid', paid_at = now(), stripe_payment_intent = p_intent where id = v.id;
  end if;
  update public.league_members set paid_at = coalesce(paid_at, now()) where league_id = v.league_id and user_id = v.user_id;
end $$;

-- New leagues with a fee take payment in the app while payments are switched on.
create or replace function public.lms_create_league(p_name text, p_format text, p_lives int, p_fee int, p_pot text, p_start_gameweek bigint)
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
  insert into public.leagues (code, name, format, lives, fee, pot, start_gameweek_id, admin_id, pay_online)
  values (v_code, trim(p_name), p_format, case when p_format = 'Multi-life' then p_lives else 1 end,
          coalesce(p_fee, 0), coalesce(p_pot, 'Rollover'), p_start_gameweek, auth.uid(),
          coalesce(p_fee, 0) > 0 and public.lms_payments_on())
  returning id into v_id;
  insert into public.league_members (league_id, user_id) values (v_id, auth.uid());
  return v_code;
end $$;

-- Picks stay locked until the entry is paid (enforced here, not just on screen).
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
  if v_league.pay_online and v_league.fee > 0 and v_me.paid_at is null then
    raise exception 'Pay the £% entry to make picks in this league.', v_league.fee;
  end if;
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

revoke execute on function public.lms_payments_on(), public.lms_record_payment(text, text, int) from public, anon, authenticated;
grant execute on function public.lms_payments_on(), public.lms_record_payment(text, text, int) to service_role;
grant execute on function public.lms_entry_pence(int) to authenticated, service_role;
