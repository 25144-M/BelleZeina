-- Belle Zeina — schéma initial
-- À exécuter dans Supabase > SQL Editor (ou `supabase db push`).

create extension if not exists "pgcrypto";

create table if not exists public.reports (
  id           uuid primary key default gen_random_uuid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  lat          double precision not null,
  lng          double precision not null,
  category     text not null check (category in ('dechets','eclairage','voirie','eau','electricite','autre')),
  severity     smallint not null check (severity between 1 and 5),
  description  text not null default '',
  photo_url    text,
  status       text not null default 'nouveau' check (status in ('nouveau','en_cours','resolu')),
  me_too_count integer not null default 1 check (me_too_count >= 1),
  ai_generated boolean not null default false
);

-- « Moi aussi » atomique (évite les conflits si plusieurs citoyens cliquent en même temps).
create or replace function public.me_too(report_id uuid)
returns public.reports
language sql
security definer
set search_path = public
as $$
  update public.reports
     set me_too_count = me_too_count + 1,
         updated_at = now()
   where id = report_id and status <> 'resolu'
  returning *;
$$;

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end; $$;

drop trigger if exists reports_touch on public.reports;
create trigger reports_touch before update on public.reports
for each row execute function public.touch_updated_at();

-- RLS : tout le monde lit et crée ; le statut est modifié par le tableau de bord.
-- PROTOTYPE : la mise à jour est ouverte à anon pour la démo.
-- En production, remplacer `to anon, authenticated` par `to authenticated`
-- et connecter les agents municipaux via Supabase Auth.
alter table public.reports enable row level security;

drop policy if exists "lecture publique" on public.reports;
create policy "lecture publique" on public.reports for select using (true);

drop policy if exists "creation publique" on public.reports;
create policy "creation publique" on public.reports for insert
  with check (status = 'nouveau' and me_too_count = 1);

drop policy if exists "statut par agents" on public.reports;
create policy "statut par agents" on public.reports for update
  to anon, authenticated using (true) with check (true);

grant execute on function public.me_too(uuid) to anon, authenticated;

-- Temps réel
alter publication supabase_realtime add table public.reports;

-- Stockage des photos (bucket public en lecture)
insert into storage.buckets (id, name, public)
values ('photos', 'photos', true)
on conflict (id) do nothing;

drop policy if exists "upload photos" on storage.objects;
create policy "upload photos" on storage.objects for insert
  with check (bucket_id = 'photos');

drop policy if exists "lecture photos" on storage.objects;
create policy "lecture photos" on storage.objects for select
  using (bucket_id = 'photos');
