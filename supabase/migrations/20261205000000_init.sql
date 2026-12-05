-- Component Trainer: initial schema
-- Flexible structure: entity types + field definitions + relation types.
-- Default content: Program -> Component, with a quantity on each link.

-- ---------------------------------------------------------------------------
-- Users and roles
-- A new account starts as 'pending' and sees nothing until an admin approves it.
-- The very first account becomes 'admin'.
-- ---------------------------------------------------------------------------
create type public.app_role as enum ('pending', 'viewer', 'editor', 'admin');

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  display_name text,
  role public.app_role not null default 'pending',
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name, role)
  values (
    new.id,
    new.email,
    coalesce(nullif(new.raw_user_meta_data ->> 'name', ''), split_part(new.email, '@', 1)),
    case when exists (select 1 from public.profiles)
      then 'pending'::public.app_role
      else 'admin'::public.app_role
    end
  );
  return new;
end
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.my_role()
returns public.app_role
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid()
$$;

create or replace function public.is_admin()
returns boolean language sql stable set search_path = public
as $$ select coalesce(public.my_role() = 'admin', false) $$;

create or replace function public.can_edit()
returns boolean language sql stable set search_path = public
as $$ select coalesce(public.my_role() in ('admin', 'editor'), false) $$;

create or replace function public.can_view()
returns boolean language sql stable set search_path = public
as $$ select coalesce(public.my_role() in ('admin', 'editor', 'viewer'), false) $$;

-- ---------------------------------------------------------------------------
-- Structure (editable by admins)
-- ---------------------------------------------------------------------------
create table public.entity_types (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  label text not null,
  label_plural text not null,
  code_label text not null default 'Code',
  sort int not null default 0,
  created_at timestamptz not null default now()
);

create table public.field_defs (
  id uuid primary key default gen_random_uuid(),
  entity_type_id uuid not null references public.entity_types (id) on delete cascade,
  key text not null,
  label text not null,
  kind text not null check (kind in ('text', 'number', 'choice', 'yesno')),
  options jsonb not null default '[]'::jsonb,
  required boolean not null default false,
  quizzable boolean not null default true,
  sort int not null default 0,
  unique (entity_type_id, key)
);

create table public.relation_types (
  id uuid primary key default gen_random_uuid(),
  parent_type_id uuid not null references public.entity_types (id) on delete cascade,
  child_type_id uuid not null references public.entity_types (id) on delete cascade,
  has_qty boolean not null default true,
  unique (parent_type_id, child_type_id)
);

create table public.settings (
  key text primary key,
  value jsonb not null
);

-- ---------------------------------------------------------------------------
-- Content
-- ---------------------------------------------------------------------------
create type public.item_status as enum ('needs_check', 'verified');

create table public.items (
  id uuid primary key default gen_random_uuid(),
  type_id uuid not null references public.entity_types (id) on delete restrict,
  code text,
  name text,
  data jsonb not null default '{}'::jsonb,
  status public.item_status not null default 'needs_check',
  is_sample boolean not null default false,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  verified_by uuid references auth.users (id) on delete set null,
  verified_at timestamptz
);
create index items_type_idx on public.items (type_id);
create unique index items_type_code_uniq on public.items (type_id, lower(code))
  where code is not null and code <> '';

create table public.item_photos (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.items (id) on delete cascade,
  path text not null,
  thumb_path text,
  sort int not null default 0,
  created_at timestamptz not null default now()
);
create index item_photos_item_idx on public.item_photos (item_id);

create table public.links (
  id uuid primary key default gen_random_uuid(),
  relation_type_id uuid not null references public.relation_types (id) on delete cascade,
  parent_id uuid not null references public.items (id) on delete cascade,
  child_id uuid not null references public.items (id) on delete cascade,
  qty int check (qty is null or qty >= 0),
  note text,
  created_at timestamptz not null default now(),
  unique (relation_type_id, parent_id, child_id)
);
create index links_parent_idx on public.links (parent_id);
create index links_child_idx on public.links (child_id);

-- Only admins can mark something verified. Any change by an editor sends it back to 'needs_check'.
create or replace function public.items_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  if auth.uid() is null then
    return new; -- SQL editor, migrations, seed scripts
  end if;
  if public.is_admin() then
    if new.status = 'verified' and (tg_op = 'INSERT' or old.status is distinct from 'verified') then
      new.verified_by := auth.uid();
      new.verified_at := now();
    elsif new.status = 'needs_check' then
      new.verified_by := null;
      new.verified_at := null;
    end if;
  else
    new.status := 'needs_check';
    new.verified_by := null;
    new.verified_at := null;
  end if;
  return new;
end
$$;

create trigger items_guard
  before insert or update on public.items
  for each row execute function public.items_guard();

-- When an editor changes where a part is used, the part goes back to 'needs_check'.
create or replace function public.links_touch()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  target uuid;
begin
  if auth.uid() is null or public.is_admin() then
    return null;
  end if;
  if tg_op = 'DELETE' then
    target := old.child_id;
  else
    target := new.child_id;
  end if;
  update public.items set status = 'needs_check' where id = target and status = 'verified';
  return null;
end
$$;

create trigger links_touch
  after insert or update or delete on public.links
  for each row execute function public.links_touch();

create or replace function public.photos_touch()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  target uuid;
begin
  if auth.uid() is null or public.is_admin() then
    return null;
  end if;
  if tg_op = 'DELETE' then
    target := old.item_id;
  else
    target := new.item_id;
  end if;
  update public.items set status = 'needs_check' where id = target and status = 'verified';
  return null;
end
$$;

create trigger photos_touch
  after insert or update or delete on public.item_photos
  for each row execute function public.photos_touch();

-- Admin action: remove every sample (DEMO-) record in one go.
create or replace function public.delete_sample_data()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  n int;
begin
  if not public.is_admin() then
    raise exception 'Only admins can delete sample data';
  end if;
  delete from public.items where is_sample;
  get diagnostics n = row_count;
  return n;
end
$$;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.entity_types enable row level security;
alter table public.field_defs enable row level security;
alter table public.relation_types enable row level security;
alter table public.settings enable row level security;
alter table public.items enable row level security;
alter table public.item_photos enable row level security;
alter table public.links enable row level security;

create policy "profiles: read own or as member" on public.profiles
  for select to authenticated using (id = auth.uid() or public.can_view());
create policy "profiles: admins update" on public.profiles
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "entity_types: members read" on public.entity_types
  for select to authenticated using (public.can_view());
create policy "entity_types: admins write" on public.entity_types
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "field_defs: members read" on public.field_defs
  for select to authenticated using (public.can_view());
create policy "field_defs: admins write" on public.field_defs
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "relation_types: members read" on public.relation_types
  for select to authenticated using (public.can_view());
create policy "relation_types: admins write" on public.relation_types
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "settings: members read" on public.settings
  for select to authenticated using (public.can_view());
create policy "settings: admins write" on public.settings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

create policy "items: members read" on public.items
  for select to authenticated using (public.can_view());
create policy "items: editors insert" on public.items
  for insert to authenticated with check (public.can_edit());
create policy "items: editors update" on public.items
  for update to authenticated using (public.can_edit()) with check (public.can_edit());
create policy "items: admins delete" on public.items
  for delete to authenticated using (public.is_admin());

create policy "item_photos: members read" on public.item_photos
  for select to authenticated using (public.can_view());
create policy "item_photos: editors write" on public.item_photos
  for all to authenticated using (public.can_edit()) with check (public.can_edit());

create policy "links: members read" on public.links
  for select to authenticated using (public.can_view());
create policy "links: editors write" on public.links
  for all to authenticated using (public.can_edit()) with check (public.can_edit());

grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant execute on all functions in schema public to authenticated;

-- ---------------------------------------------------------------------------
-- Photo storage (private bucket, signed URLs only)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "photos: members read" on storage.objects
  for select to authenticated using (bucket_id = 'photos' and public.can_view());
create policy "photos: editors upload" on storage.objects
  for insert to authenticated with check (bucket_id = 'photos' and public.can_edit());
create policy "photos: editors update" on storage.objects
  for update to authenticated using (bucket_id = 'photos' and public.can_edit());
create policy "photos: editors delete" on storage.objects
  for delete to authenticated using (bucket_id = 'photos' and public.can_edit());

-- ---------------------------------------------------------------------------
-- Default structure: Program -> Component
-- ---------------------------------------------------------------------------
insert into public.entity_types (key, label, label_plural, code_label, sort) values
  ('program', 'Program', 'Programs', 'Program code', 1),
  ('component', 'Component', 'Components', 'Part number', 2);

insert into public.field_defs (entity_type_id, key, label, kind, options, sort)
select id, 'kind', 'Type', 'choice', '["Spoiler", "Wing", "Other"]'::jsonb, 1
from public.entity_types where key = 'program';

insert into public.field_defs (entity_type_id, key, label, kind, options, sort)
select id, 'kind', 'Type', 'choice', '["Stud", "Nut", "Clip", "Retainer", "Grommet", "Tape", "Other"]'::jsonb, 1
from public.entity_types where key = 'component';

insert into public.relation_types (parent_type_id, child_type_id, has_qty)
select p.id, c.id, true
from public.entity_types p, public.entity_types c
where p.key = 'program' and c.key = 'component';

insert into public.settings (key, value) values
  ('exam_enabled', 'false'::jsonb),
  ('reports_enabled', 'false'::jsonb);
