-- CheSiGuarda: wish list (preferiti), indipendente da visto/scartato.
create table if not exists public.stream_wish (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  key        text not null,                 -- "movie:123", "tv:456" oppure "t:titolo-normalizzato"
  media      text check (media in ('movie','tv')),
  tmdb_id    integer,
  title      text not null,
  year       integer,
  poster     text,
  plat       text,                          -- piattaforma indicata nel file (Netflix, Prime Video…)
  created_at timestamptz not null default now(),
  primary key (user_id, key)
);
alter table public.stream_wish enable row level security;
create policy "stream_wish_select_own" on public.stream_wish for select to authenticated using ((select auth.uid()) = user_id);
create policy "stream_wish_insert_own" on public.stream_wish for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "stream_wish_update_own" on public.stream_wish for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "stream_wish_delete_own" on public.stream_wish for delete to authenticated using ((select auth.uid()) = user_id);
