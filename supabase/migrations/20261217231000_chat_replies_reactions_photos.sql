-- Gameweek chat, part 2: reply to a message, emoji reactions, and photos.

-- ---------------------------------------------------------------- replies and photos on a message
alter table public.chat_messages
  add column reply_to bigint references public.chat_messages (id) on delete set null,
  add column image_path text;
-- A message is text, a photo, or both.
alter table public.chat_messages drop constraint chat_messages_body_check;
alter table public.chat_messages alter column body set default '';
alter table public.chat_messages add constraint chat_messages_body_check
  check (char_length(body) <= 500 and (btrim(body) <> '' or image_path is not null));
create index on public.chat_messages (reply_to);

-- Replies stay in the same league and gameweek. A photo must be one you uploaded to this league's folder.
drop policy "members post as themselves" on public.chat_messages;
create policy "members post as themselves" on public.chat_messages for insert to authenticated
  with check (
    user_id = (select auth.uid()) and public.lms_is_member(league_id)
    -- Qualify chat_messages.reply_to: a bare reply_to inside the subquery would mean m.reply_to.
    and (chat_messages.reply_to is null or exists (
      select 1 from public.chat_messages m where m.id = chat_messages.reply_to and m.league_id = chat_messages.league_id
        and m.gameweek_id = chat_messages.gameweek_id))
    and (image_path is null or image_path like league_id::text || '/' || (select auth.uid())::text || '/%'));
grant insert (league_id, gameweek_id, body, reply_to, image_path) on public.chat_messages to authenticated;

-- ---------------------------------------------------------------- emoji reactions
create table public.chat_reactions (
  id bigint generated always as identity primary key,
  message_id bigint not null references public.chat_messages (id) on delete cascade,
  league_id uuid not null references public.leagues (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null default now(),
  unique (message_id, user_id, emoji)
);
create index on public.chat_reactions (league_id);
create index on public.chat_reactions (user_id);
alter table public.chat_reactions enable row level security;
create policy "members read" on public.chat_reactions for select to authenticated
  using (public.lms_is_member(league_id));
create policy "members react as themselves" on public.chat_reactions for insert to authenticated
  with check (
    user_id = (select auth.uid()) and public.lms_is_member(league_id)
    and exists (select 1 from public.chat_messages m where m.id = chat_reactions.message_id and m.league_id = chat_reactions.league_id));
create policy "take back your own" on public.chat_reactions for delete to authenticated
  using (user_id = (select auth.uid()));
grant select, delete on public.chat_reactions to authenticated;
grant insert (message_id, league_id, emoji) on public.chat_reactions to authenticated;
grant select, insert, update, delete on public.chat_reactions to service_role;
-- Realtime sends deletes without checking RLS, but only with the primary key: a bare number, nothing readable.
alter publication supabase_realtime add table public.chat_reactions;

-- ---------------------------------------------------------------- photos (private bucket, league members only)
-- Path: <league id>/<uploader id>/<random>.jpg. The app shrinks photos before upload; the bucket caps them at 5 MB.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-photos', 'chat-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do nothing;

-- Is this object path in a league folder you're a member of? (Optionally: and in your own sub-folder.)
-- A function so a badly-formed path is just "no" rather than a cast error.
create function public.lms_chat_photo_ok(p_name text, p_own boolean) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare f text[] := storage.foldername(p_name);
begin
  if array_length(f, 1) is distinct from 2 or f[1] !~ '^[0-9a-f-]{36}$' then return false; end if;
  if p_own and f[2] is distinct from auth.uid()::text then return false; end if;
  return public.lms_is_member(f[1]::uuid);
end $$;
revoke execute on function public.lms_chat_photo_ok(text, boolean) from public, anon;
grant execute on function public.lms_chat_photo_ok(text, boolean) to authenticated, service_role;

create policy "chat photos: league members view" on storage.objects for select to authenticated
  using (bucket_id = 'chat-photos' and public.lms_chat_photo_ok(name, false));
create policy "chat photos: upload to your own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-photos' and public.lms_chat_photo_ok(name, true));
