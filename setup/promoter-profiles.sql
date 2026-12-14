-- PROLINK profile table in Together (shared authentication, separate profile rows). Applied 2026-12-14.
create table if not exists public.prolink_promoter_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 80),
  city text not null check (city in ('Málaga','Marbella','Fuengirola','Torremolinos','Benalmádena','Estepona')),
  languages text not null check (char_length(btrim(languages)) between 1 and 120),
  bio text not null default '' check (char_length(bio) <= 500),
  availability text not null check (availability in ('Flexible','Weekdays','Weekends','Evenings')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.prolink_promoter_profiles enable row level security;
revoke all on public.prolink_promoter_profiles from public, anon, authenticated;
grant select,insert,update on public.prolink_promoter_profiles to authenticated;
create policy promoter_read_own on public.prolink_promoter_profiles for select to authenticated using ((select auth.uid())=user_id and coalesce((select (auth.jwt()->>'is_anonymous')::boolean),false)=false and coalesce((select (auth.jwt()->'app_metadata'->'providers') ? 'google'),false));
create policy promoter_insert_own on public.prolink_promoter_profiles for insert to authenticated with check ((select auth.uid())=user_id and coalesce((select (auth.jwt()->>'is_anonymous')::boolean),false)=false and coalesce((select (auth.jwt()->'app_metadata'->'providers') ? 'google'),false));
create policy promoter_update_own on public.prolink_promoter_profiles for update to authenticated using ((select auth.uid())=user_id and coalesce((select (auth.jwt()->>'is_anonymous')::boolean),false)=false and coalesce((select (auth.jwt()->'app_metadata'->'providers') ? 'google'),false)) with check ((select auth.uid())=user_id and coalesce((select (auth.jwt()->>'is_anonymous')::boolean),false)=false and coalesce((select (auth.jwt()->'app_metadata'->'providers') ? 'google'),false));
