-- Shared restaurant nutrition library and private source-file storage.

create table if not exists public.restaurant_sources (
  id uuid primary key default gen_random_uuid(),
  restaurant_name text not null,
  source_type text not null check (source_type in ('pdf', 'url')),
  source_name text,
  source_url text,
  storage_path text,
  uploaded_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.restaurant_foods (
  id uuid primary key default gen_random_uuid(),
  source_id uuid not null references public.restaurant_sources(id) on delete cascade,
  restaurant_name text not null,
  food_name text not null,
  serving_amount numeric(10,2) not null default 1 check (serving_amount > 0),
  serving_unit text not null default 'serving',
  serving_label text,
  calories numeric(10,2) not null check (calories >= 0),
  protein numeric(10,2) not null check (protein >= 0),
  carbs numeric(10,2) not null check (carbs >= 0),
  fat numeric(10,2) not null check (fat >= 0),
  created_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists restaurant_foods_source_idx on public.restaurant_foods(source_id);
create index if not exists restaurant_foods_restaurant_idx on public.restaurant_foods(restaurant_name);
create unique index if not exists restaurant_sources_name_unique_idx on public.restaurant_sources(lower(restaurant_name));

alter table public.restaurant_sources enable row level security;
alter table public.restaurant_foods enable row level security;

grant select, insert, update, delete on public.restaurant_sources to authenticated;
grant select, insert, update, delete on public.restaurant_foods to authenticated;

drop policy if exists "Paid members view restaurant sources" on public.restaurant_sources;
create policy "Paid members view restaurant sources" on public.restaurant_sources
for select to authenticated using (
  exists (select 1 from public.profiles where id = (select auth.uid()) and (
    role = 'coach' or membership_type in ('Class Access', 'Open Gym', 'Personal Training', 'Online Training', 'Nutrition', 'Nutrition Coaching', 'Hybrid Training', 'Both', 'Founding Membership')
  ))
);

drop policy if exists "Paid members add restaurant sources" on public.restaurant_sources;
create policy "Paid members add restaurant sources" on public.restaurant_sources
for insert to authenticated with check (
  uploaded_by = (select auth.uid()) and exists (
    select 1 from public.profiles where id = (select auth.uid()) and (
      role = 'coach' or membership_type in ('Class Access', 'Open Gym', 'Personal Training', 'Online Training', 'Nutrition', 'Nutrition Coaching', 'Hybrid Training', 'Both', 'Founding Membership')
    )
  )
);

drop policy if exists "Coaches manage restaurant sources" on public.restaurant_sources;
create policy "Coaches manage restaurant sources" on public.restaurant_sources
for update to authenticated using (
  exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'coach')
) with check (
  exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'coach')
);
drop policy if exists "Coaches delete restaurant sources" on public.restaurant_sources;
create policy "Coaches delete restaurant sources" on public.restaurant_sources
for delete to authenticated using (
  uploaded_by = (select auth.uid())
  or exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'coach')
);

drop policy if exists "Paid members view restaurant foods" on public.restaurant_foods;
create policy "Paid members view restaurant foods" on public.restaurant_foods
for select to authenticated using (
  exists (select 1 from public.profiles where id = (select auth.uid()) and (
    role = 'coach' or membership_type in ('Class Access', 'Open Gym', 'Personal Training', 'Online Training', 'Nutrition', 'Nutrition Coaching', 'Hybrid Training', 'Both', 'Founding Membership')
  ))
);

drop policy if exists "Source uploaders add restaurant foods" on public.restaurant_foods;
create policy "Source uploaders add restaurant foods" on public.restaurant_foods
for insert to authenticated with check (
  created_by = (select auth.uid()) and exists (
    select 1 from public.restaurant_sources
    where restaurant_sources.id = source_id and restaurant_sources.uploaded_by = (select auth.uid())
  )
);

drop policy if exists "Coaches manage restaurant foods" on public.restaurant_foods;
create policy "Coaches manage restaurant foods" on public.restaurant_foods
for update to authenticated using (
  exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'coach')
) with check (
  exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'coach')
);
drop policy if exists "Coaches delete restaurant foods" on public.restaurant_foods;
create policy "Coaches delete restaurant foods" on public.restaurant_foods
for delete to authenticated using (
  exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'coach')
);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('restaurant-menus', 'restaurant-menus', false, 20971520, array['application/pdf'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Members upload restaurant PDFs" on storage.objects;
create policy "Members upload restaurant PDFs" on storage.objects
for insert to authenticated with check (
  bucket_id = 'restaurant-menus'
  and (storage.foldername(name))[1] = (select auth.uid())::text
  and exists (select 1 from public.profiles where id = (select auth.uid()) and (
    role = 'coach' or membership_type in ('Class Access', 'Open Gym', 'Personal Training', 'Online Training', 'Nutrition', 'Nutrition Coaching', 'Hybrid Training', 'Both', 'Founding Membership')
  ))
);

drop policy if exists "Members read restaurant PDFs" on storage.objects;
create policy "Members read restaurant PDFs" on storage.objects
for select to authenticated using (
  bucket_id = 'restaurant-menus'
  and exists (select 1 from public.profiles where id = (select auth.uid()) and (
    role = 'coach' or membership_type in ('Class Access', 'Open Gym', 'Personal Training', 'Online Training', 'Nutrition', 'Nutrition Coaching', 'Hybrid Training', 'Both', 'Founding Membership')
  ))
);

drop policy if exists "Uploaders delete restaurant PDFs" on storage.objects;
create policy "Uploaders delete restaurant PDFs" on storage.objects
for delete to authenticated using (
  bucket_id = 'restaurant-menus' and (
    (storage.foldername(name))[1] = (select auth.uid())::text
    or exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'coach')
  )
);
