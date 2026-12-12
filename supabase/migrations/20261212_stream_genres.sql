-- Generi TMDB (id) per filtrare e ordinare videoteca e wish list
alter table public.stream_marks add column if not exists genres integer[];
alter table public.stream_wish add column if not exists genres integer[];
