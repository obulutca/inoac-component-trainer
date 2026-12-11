-- Names first: every record has a name (required, unique per kind); the code / part number is optional.
-- Customers link to programs. Excel import works on a whole workbook (one sheet per kind + link sheets).

-- ---------------------------------------------------------------------------
-- 1. Tidy the data so the new rules hold
-- ---------------------------------------------------------------------------
update public.items set code = null where code is not null and btrim(code) = '';
update public.items set code = btrim(code) where code is not null and code <> btrim(code);

-- Sample programs are known by their code (like real ones: 910B, 220D), so the code becomes the name.
update public.items i set name = i.code
from public.entity_types t
where t.id = i.type_id and t.key = 'program' and i.is_sample and i.code is not null;

update public.items set name = code where (name is null or btrim(name) = '') and code is not null;
update public.items set name = 'Unnamed ' || left(id::text, 6) where name is null or btrim(name) = '';
update public.items set name = btrim(name) where name <> btrim(name);

-- Two records of the same kind with the same name: keep the first, add the code to the others.
with d as (
  select id, row_number() over (partition by type_id, lower(name) order by created_at, id) as n
  from public.items
)
update public.items i
set name = i.name || ' (' || coalesce(i.code, left(i.id::text, 6)) || ')'
from d
where d.id = i.id and d.n > 1;

alter table public.items alter column name set not null;
alter table public.items add constraint items_name_not_blank check (length(btrim(name)) > 0);
create unique index items_type_name_uniq on public.items (type_id, lower(name));

-- Names and codes are stored without surrounding spaces; an empty code is no code.
create or replace function public.items_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.name := nullif(btrim(coalesce(new.name, '')), '');
  new.code := nullif(btrim(coalesce(new.code, '')), '');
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
revoke execute on function public.items_guard() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Customer -> Program (no quantity). Only when both kinds exist.
-- ---------------------------------------------------------------------------
insert into public.relation_types (parent_type_id, child_type_id, has_qty)
select p.id, c.id, false
from public.entity_types p, public.entity_types c
where p.key = 'customers' and c.key = 'program'
on conflict (parent_type_id, child_type_id) do nothing;

-- ---------------------------------------------------------------------------
-- 3. Workbook import, in one transaction: either all of it goes in or none of it.
--    Runs as the caller, so the normal security rules apply.
--
-- p: {
--   verify:  admins may mark what they add as verified,
--   fields:  [{ type_id, key, label, kind }]          new columns  (admins only)
--   options: [{ field_id, option }]                   new choices  (admins only)
--   records: [{ type_id, match_id | null, name, code, data }]
--            match_id = the existing record this row changes; null = add a new record
--   links:   [{ relation_id, parent, child, qty, only }]
--            parent / child are names; only = the full list of parent names this child should have in this
--            link (e.g. its customers): links to other parents are removed
-- }
-- ---------------------------------------------------------------------------
create or replace function public.import_workbook(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  st public.item_status := 'needs_check';
  f jsonb;
  o jsonb;
  r jsonb;
  l jsonb;
  rel public.relation_types;
  v_name text;
  v_code text;
  v_parent uuid;
  v_child uuid;
  q int;
  old_q int;
  n int;
  c_fields int := 0;
  c_options int := 0;
  c_new int := 0;
  c_updated int := 0;
  c_links int := 0;
  c_qty int := 0;
  c_removed int := 0;
begin
  if not public.can_edit() then
    raise exception 'Your account is not allowed to import.' using errcode = '42501';
  end if;
  if coalesce((p ->> 'verify')::boolean, false) and public.is_admin() then
    st := 'verified';
  end if;
  if (jsonb_array_length(coalesce(p -> 'fields', '[]')) + jsonb_array_length(coalesce(p -> 'options', '[]'))) > 0
     and not public.is_admin() then
    raise exception 'Only an admin can add new columns or new choices.' using errcode = '42501';
  end if;

  for f in select * from jsonb_array_elements(coalesce(p -> 'fields', '[]')) loop
    insert into public.field_defs (entity_type_id, key, label, kind, options, sort)
    values (
      (f ->> 'type_id')::uuid,
      f ->> 'key',
      btrim(f ->> 'label'),
      case when f ->> 'kind' in ('text', 'number', 'yesno') then f ->> 'kind' else 'text' end,
      '[]'::jsonb,
      coalesce((select max(sort) + 1 from public.field_defs where entity_type_id = (f ->> 'type_id')::uuid), 1)
    )
    on conflict (entity_type_id, key) do nothing;
    if found then c_fields := c_fields + 1; end if;
  end loop;

  for o in select * from jsonb_array_elements(coalesce(p -> 'options', '[]')) loop
    update public.field_defs
    set options = options || jsonb_build_array(btrim(o ->> 'option'))
    where id = (o ->> 'field_id')::uuid
      and kind = 'choice'
      and not exists (select 1 from jsonb_array_elements_text(options) x where lower(x) = lower(btrim(o ->> 'option')));
    if found then c_options := c_options + 1; end if;
  end loop;

  for r in select * from jsonb_array_elements(coalesce(p -> 'records', '[]')) loop
    v_name := nullif(btrim(coalesce(r ->> 'name', '')), '');
    v_code := nullif(btrim(coalesce(r ->> 'code', '')), '');
    if v_name is null then
      raise exception 'Every row needs a name.';
    end if;
    if nullif(r ->> 'match_id', '') is null then
      insert into public.items (type_id, code, name, data, status)
      values ((r ->> 'type_id')::uuid, v_code, v_name, coalesce(r -> 'data', '{}'::jsonb), st);
      c_new := c_new + 1;
    else
      update public.items i
      set name = v_name,
          code = coalesce(v_code, i.code),
          data = i.data || coalesce(r -> 'data', '{}'::jsonb)
      where i.id = (r ->> 'match_id')::uuid
        and (
          i.name is distinct from v_name
          or (v_code is not null and i.code is distinct from v_code)
          or not (i.data @> coalesce(r -> 'data', '{}'::jsonb))
        );
      if found then c_updated := c_updated + 1; end if;
    end if;
  end loop;

  for l in select * from jsonb_array_elements(coalesce(p -> 'links', '[]')) loop
    select * into rel from public.relation_types where id = (l ->> 'relation_id')::uuid;
    if not found then
      raise exception 'Unknown link type.';
    end if;
    select id into v_parent from public.items where type_id = rel.parent_type_id and lower(name) = lower(btrim(l ->> 'parent'));
    select id into v_child from public.items where type_id = rel.child_type_id and lower(name) = lower(btrim(l ->> 'child'));
    if v_parent is null then
      raise exception '"%" was not found.', l ->> 'parent';
    end if;
    if v_child is null then
      raise exception '"%" was not found.', l ->> 'child';
    end if;
    q := case when rel.has_qty and (l ->> 'qty') ~ '^\d+$' then (l ->> 'qty')::int else null end;
    if jsonb_typeof(l -> 'only') = 'array' then
      delete from public.links k
      using public.items pi
      where k.relation_type_id = rel.id and k.child_id = v_child and pi.id = k.parent_id
        and lower(pi.name) not in (select lower(btrim(x)) from jsonb_array_elements_text(l -> 'only') x);
      get diagnostics n = row_count;
      c_removed := c_removed + n;
    end if;
    select qty into old_q from public.links where relation_type_id = rel.id and parent_id = v_parent and child_id = v_child;
    if not found then
      insert into public.links (relation_type_id, parent_id, child_id, qty) values (rel.id, v_parent, v_child, q);
      c_links := c_links + 1;
    elsif q is not null and old_q is distinct from q then
      update public.links set qty = q where relation_type_id = rel.id and parent_id = v_parent and child_id = v_child;
      c_qty := c_qty + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'new_fields', c_fields,
    'new_options', c_options,
    'new_records', c_new,
    'updated_records', c_updated,
    'new_links', c_links,
    'updated_links', c_qty,
    'removed_links', c_removed
  );
end
$$;

revoke execute on function public.import_workbook(jsonb) from public, anon;
grant execute on function public.import_workbook(jsonb) to authenticated;
