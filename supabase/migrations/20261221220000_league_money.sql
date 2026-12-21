-- League money: entry fees, fines and paying the pot to the winner. The app keeps the books; the money itself moves
-- by bank transfer between players and the league admin (no card payments: Stripe's terms ban paid-entry prize pots).
--
--   * Every player in a league with a fee owes an entry charge (made when they join). The admin's own entry counts as
--     paid: they hold the pot.
--   * The admin adds their bank details. Until they do, nothing is locked. After that, a player's picks stay locked
--     until the admin confirms their entry has arrived (Dave's rule).
--   * The player sees the bank details and a reference, pays from their bank, and taps "I've paid". The admin confirms
--     (or says it hasn't arrived).
--   * The admin can fine anyone. A £5 penalty wheel result adds a fine by itself. Fines go into the pot and never lock
--     picks.
--   * When the league finishes, the admin pays the winner(s), taps "I've paid", and the winner confirms "Got it".
--
-- Amounts are in pence. Everyone in a league can see the league's charges and payouts (who's paid, the pot).

alter table public.leagues
  add column pay_name text check (char_length(pay_name) <= 60),
  add column pay_sort_code text check (pay_sort_code ~ '^\d{2}-\d{2}-\d{2}$'),
  add column pay_account text check (pay_account ~ '^\d{8}$'),
  add column pay_link text check (pay_link ~ '^https://' and char_length(pay_link) <= 200);

create table public.league_charges (
  id bigint generated always as identity primary key,
  league_id uuid not null,
  user_id uuid not null,
  kind text not null check (kind in ('entry', 'fine')),
  amount int not null check (amount between 1 and 100000),
  reason text not null default '' check (char_length(reason) <= 80),
  wheel_spin_id bigint unique references public.wheel_spins (id) on delete set null,
  created_at timestamptz not null default now(),
  created_by uuid,
  claimed_at timestamptz,          -- the player tapped "I've paid"
  confirmed_at timestamptz,        -- the admin confirmed the money arrived
  foreign key (league_id, user_id) references public.league_members (league_id, user_id) on delete cascade
);
create index on public.league_charges (league_id, user_id);
create unique index league_charges_one_entry on public.league_charges (league_id, user_id) where kind = 'entry';

create table public.league_payouts (
  league_id uuid not null references public.leagues (id) on delete cascade,
  user_id uuid not null,
  amount int not null check (amount > 0),
  sent_at timestamptz not null default now(),   -- the admin tapped "I've paid"
  queried_at timestamptz,                       -- the winner tapped "Not arrived"
  received_at timestamptz,                      -- the winner tapped "Got it"
  primary key (league_id, user_id),
  foreign key (league_id, user_id) references public.league_members (league_id, user_id) on delete cascade
);

alter table public.league_charges enable row level security;
alter table public.league_payouts enable row level security;
create policy "members read" on public.league_charges for select to authenticated using (public.lms_is_member(league_id));
create policy "members read" on public.league_payouts for select to authenticated using (public.lms_is_member(league_id));
grant select on public.league_charges, public.league_payouts to authenticated;
grant select, insert, update, delete on public.league_charges, public.league_payouts to service_role;

-- ---------------------------------------------------------------- entry charges, made automatically

create function public.lms_entry_charge() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_league public.leagues;
begin
  select * into v_league from public.leagues where id = new.league_id;
  if v_league.fee > 0 then
    insert into public.league_charges (league_id, user_id, kind, amount, reason, confirmed_at)
    values (new.league_id, new.user_id, 'entry', v_league.fee * 100, 'Entry fee',
            case when new.user_id = v_league.admin_id then now() end)
    on conflict do nothing;
  end if;
  return new;
end $$;
create trigger entry_charge after insert on public.league_members for each row execute function public.lms_entry_charge();

-- Everyone already in a league with a fee owes it too (the admin's own entry counts as paid).
insert into public.league_charges (league_id, user_id, kind, amount, reason, confirmed_at)
select m.league_id, m.user_id, 'entry', l.fee * 100, 'Entry fee', case when m.user_id = l.admin_id then now() end
from public.league_members m join public.leagues l on l.id = m.league_id
where l.fee > 0
on conflict do nothing;

-- A £5 penalty wheel result adds a £5 fine.
create function public.lms_wheel_fine() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_gw int;
begin
  if new.spun_at is not null and new.outcome = 3 then
    select number into v_gw from public.gameweeks where id = new.gameweek_id;
    insert into public.league_charges (league_id, user_id, kind, amount, reason, wheel_spin_id)
    values (new.league_id, new.user_id, 'fine', 500, 'Penalty wheel GW' || v_gw, new.id)
    on conflict do nothing;
  end if;
  return new;
end $$;
create trigger wheel_fine after insert or update of spun_at on public.wheel_spins for each row execute function public.lms_wheel_fine();

insert into public.league_charges (league_id, user_id, kind, amount, reason, wheel_spin_id)
select w.league_id, w.user_id, 'fine', 500, 'Penalty wheel GW' || g.number, w.id
from public.wheel_spins w join public.gameweeks g on g.id = w.gameweek_id
where w.spun_at is not null and w.outcome = 3
on conflict do nothing;

-- ---------------------------------------------------------------- the rule that locks picks

-- Must this player pay before picking? Only once the admin has said how to pay.
create function public.lms_entry_unpaid(p_league uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.league_charges c join public.leagues l on l.id = c.league_id
    where c.league_id = p_league and c.user_id = p_user and c.kind = 'entry' and c.confirmed_at is null
      and (l.pay_account is not null or l.pay_link is not null));
$$;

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
  if public.lms_entry_unpaid(p_league, auth.uid()) then
    raise exception 'Your picks unlock once the admin confirms your £% entry.', v_league.fee;
  end if;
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

-- ---------------------------------------------------------------- actions

create function public.lms_require_admin(p_league uuid) returns public.leagues
language plpgsql stable security definer set search_path = '' as $$
declare
  v public.leagues;
begin
  select * into v from public.leagues where id = p_league;
  if not found or v.admin_id is distinct from auth.uid() then raise exception 'Only the league admin can do that.'; end if;
  return v;
end $$;

-- Admin: how players should pay. Bank details (name, sort code, account) and/or a payment link. Empty clears.
create function public.lms_set_pay_details(p_league uuid, p_name text, p_sort_code text, p_account text, p_link text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_sort text := nullif(regexp_replace(coalesce(p_sort_code, ''), '\D', '', 'g'), '');
  v_acc text := nullif(regexp_replace(coalesce(p_account, ''), '\D', '', 'g'), '');
begin
  perform public.lms_require_admin(p_league);
  if v_sort is not null and length(v_sort) <> 6 then raise exception 'A sort code has 6 digits.'; end if;
  if v_acc is not null and length(v_acc) <> 8 then raise exception 'An account number has 8 digits.'; end if;
  if (v_sort is null) <> (v_acc is null) then raise exception 'Add both the sort code and the account number.'; end if;
  if v_acc is not null and nullif(trim(p_name), '') is null then raise exception 'Add the name on the account.'; end if;
  if nullif(trim(p_link), '') is not null and trim(p_link) !~ '^https://' then raise exception 'A payment link starts with https://'; end if;
  update public.leagues set
    pay_name = nullif(trim(p_name), ''),
    pay_sort_code = case when v_sort is null then null else substr(v_sort, 1, 2) || '-' || substr(v_sort, 3, 2) || '-' || substr(v_sort, 5, 2) end,
    pay_account = v_acc,
    pay_link = nullif(trim(p_link), '')
  where id = p_league;
end $$;

-- Player: "I've paid" for everything they owe in this league.
create function public.lms_claim_paid(p_league uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  n int;
begin
  if not public.lms_is_member(p_league) then raise exception 'You''re not in this league.'; end if;
  update public.league_charges set claimed_at = now()
  where league_id = p_league and user_id = auth.uid() and confirmed_at is null and claimed_at is null;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'You don''t owe anything in this league.'; end if;
  return n;
end $$;

-- Admin: the money from this player has arrived (everything they owe, whether they tapped "I've paid" or paid cash).
create function public.lms_confirm_paid(p_league uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.lms_require_admin(p_league);
  update public.league_charges set confirmed_at = now(), claimed_at = coalesce(claimed_at, now())
  where league_id = p_league and user_id = p_user and confirmed_at is null;
end $$;

-- Admin: "I've paid" was tapped but the money hasn't arrived.
create function public.lms_reject_claim(p_league uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.lms_require_admin(p_league);
  update public.league_charges set claimed_at = null
  where league_id = p_league and user_id = p_user and confirmed_at is null;
end $$;

-- Admin: fine a player (goes into the pot).
create function public.lms_add_fine(p_league uuid, p_user uuid, p_amount int, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.leagues;
begin
  v := public.lms_require_admin(p_league);
  if v.status <> 'open' then raise exception 'This league has finished.'; end if;
  if not exists (select 1 from public.league_members where league_id = p_league and user_id = p_user) then
    raise exception 'That player isn''t in this league.';
  end if;
  if p_amount is null or p_amount < 1 or p_amount > 10000 then raise exception 'A fine is between 1p and £100.'; end if;
  insert into public.league_charges (league_id, user_id, kind, amount, reason, created_by, confirmed_at)
  values (p_league, p_user, 'fine', p_amount, coalesce(nullif(trim(left(p_reason, 80)), ''), 'Fine'), auth.uid(),
          case when p_user = auth.uid() then now() end);
end $$;

-- Admin: take back a fine that hasn't been paid.
create function public.lms_remove_fine(p_charge bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.league_charges;
begin
  select * into v from public.league_charges where id = p_charge;
  if not found or v.kind <> 'fine' then raise exception 'Fine not found.'; end if;
  perform public.lms_require_admin(v.league_id);
  if v.confirmed_at is not null then raise exception 'That fine has been paid already.'; end if;
  delete from public.league_charges where id = p_charge;
end $$;

-- Admin: "I've paid the winner". Once the league has finished.
create function public.lms_payout_sent(p_league uuid, p_user uuid, p_amount int) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.leagues;
begin
  v := public.lms_require_admin(p_league);
  if v.status <> 'finished' then raise exception 'Pay the winner once the league has finished.'; end if;
  if p_amount is null or p_amount < 1 then raise exception 'Enter the amount you sent.'; end if;
  if not exists (select 1 from public.league_members where league_id = p_league and user_id = p_user) then
    raise exception 'That player isn''t in this league.';
  end if;
  insert into public.league_payouts (league_id, user_id, amount, received_at)
  values (p_league, p_user, p_amount, case when p_user = auth.uid() then now() end)
  on conflict (league_id, user_id) do update set amount = excluded.amount, sent_at = now(), queried_at = null,
    received_at = excluded.received_at;
end $$;

-- Winner: "Got it" (p_got = true) or "Not arrived" (false).
create function public.lms_payout_answer(p_league uuid, p_got boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.league_payouts set
    received_at = case when p_got then now() end,
    queried_at = case when p_got then null else now() end
  where league_id = p_league and user_id = auth.uid();
  if not found then raise exception 'There''s no payout to you in this league.'; end if;
end $$;

revoke execute on function public.lms_entry_charge(), public.lms_wheel_fine(), public.lms_require_admin(uuid),
  public.lms_entry_unpaid(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.lms_set_pay_details(uuid, text, text, text, text), public.lms_claim_paid(uuid),
  public.lms_confirm_paid(uuid, uuid), public.lms_reject_claim(uuid, uuid), public.lms_add_fine(uuid, uuid, int, text),
  public.lms_remove_fine(bigint), public.lms_payout_sent(uuid, uuid, int), public.lms_payout_answer(uuid, boolean)
  from public, anon;
grant execute on function public.lms_set_pay_details(uuid, text, text, text, text), public.lms_claim_paid(uuid),
  public.lms_confirm_paid(uuid, uuid), public.lms_reject_claim(uuid, uuid), public.lms_add_fine(uuid, uuid, int, text),
  public.lms_remove_fine(bigint), public.lms_payout_sent(uuid, uuid, int), public.lms_payout_answer(uuid, boolean)
  to authenticated;

-- A wheel fine on the admin counts as paid straight away: they hold the pot.
create or replace function public.lms_wheel_fine() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_gw int;
begin
  if new.spun_at is not null and new.outcome = 3 then
    select number into v_gw from public.gameweeks where id = new.gameweek_id;
    insert into public.league_charges (league_id, user_id, kind, amount, reason, wheel_spin_id, confirmed_at)
    values (new.league_id, new.user_id, 'fine', 500, 'Penalty wheel GW' || v_gw, new.id,
            case when exists (select 1 from public.leagues where id = new.league_id and admin_id = new.user_id) then now() end)
    on conflict do nothing;
  end if;
  return new;
end $$;
revoke execute on function public.lms_wheel_fine() from public, anon, authenticated;
