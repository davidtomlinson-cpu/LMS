-- Cache for footballdata.io answers, written only by the lms-league-data edge function (service role).
-- Safe to run more than once, and safe in a project that already has this table (AllSquads uses the same one;
-- LMS keys all start with "lms:").
create table if not exists public.league_cache (
  key text primary key,
  data jsonb not null,
  fetched_at timestamptz not null default now()
);

-- No policies: the app can't read or write it directly, only the function can.
alter table public.league_cache enable row level security;

-- Accounts, leagues and picks: see migrations/.
