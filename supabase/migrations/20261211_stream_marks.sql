-- Cosa guardo stasera: titoli visti e scartati, uno per riga, privati per utente.
create table if not exists public.stream_marks (
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  key        text not null,                 -- "movie:123", "tv:456" oppure "t:titolo-normalizzato" (fuori da TMDB)
  kind       text not null check (kind in ('visto','no')),
  media      text check (media in ('movie','tv')),
  tmdb_id    integer,
  title      text not null,
  year       integer,
  poster     text,                          -- poster_path di TMDB
  created_at timestamptz not null default now(),
  primary key (user_id, key)
);
alter table public.stream_marks enable row level security;
create policy "stream_marks_select_own" on public.stream_marks for select to authenticated using ((select auth.uid()) = user_id);
create policy "stream_marks_insert_own" on public.stream_marks for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "stream_marks_update_own" on public.stream_marks for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "stream_marks_delete_own" on public.stream_marks for delete to authenticated using ((select auth.uid()) = user_id);
