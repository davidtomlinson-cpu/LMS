-- Gameweek chat: each league has a separate chat for every gameweek. Only that league's members can read or post.
-- Messages are saved, and the app gets new ones live through Supabase Realtime (postgres_changes), which applies the
-- same row level security as a normal select, so nobody is sent another league's messages.

create table public.chat_messages (
  id bigint generated always as identity primary key,
  league_id uuid not null references public.leagues (id) on delete cascade,
  gameweek_id bigint not null references public.gameweeks (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 500),
  created_at timestamptz not null default now()
);
create index on public.chat_messages (league_id, gameweek_id, created_at);
create index on public.chat_messages (user_id);
create index on public.chat_messages (gameweek_id);

alter table public.chat_messages enable row level security;

create policy "members read" on public.chat_messages for select to authenticated
  using (public.lms_is_member(league_id));

-- Post only as yourself, only into a league you're in. created_at is the server's clock (not grantable below).
create policy "members post as themselves" on public.chat_messages for insert to authenticated
  with check (user_id = (select auth.uid()) and public.lms_is_member(league_id));

-- This project grants no table access to the API roles by default, so say it outright. Players can't edit or delete.
grant select on public.chat_messages to authenticated;
grant insert (league_id, gameweek_id, body) on public.chat_messages to authenticated;
grant select, insert, update, delete on public.chat_messages to service_role;

-- Live updates.
alter publication supabase_realtime add table public.chat_messages;
