-- Phase 4: look-alike parts and bulk import.

-- ---------------------------------------------------------------------------
-- Look-alikes: two records people easily confuse, with a tip on how to tell them apart.
-- Stored once per pair (a_id < b_id). Practice uses them as the first wrong answers.
-- ---------------------------------------------------------------------------
create table public.similar_items (
  id uuid primary key default gen_random_uuid(),
  a_id uuid not null references public.items (id) on delete cascade,
  b_id uuid not null references public.items (id) on delete cascade,
  note text,
  created_at timestamptz not null default now(),
  check (a_id < b_id),
  unique (a_id, b_id)
);
create index similar_items_b_idx on public.similar_items (b_id);

alter table public.similar_items enable row level security;
create policy "similar_items: members read" on public.similar_items
  for select to authenticated using (public.can_view());
create policy "similar_items: editors write" on public.similar_items
  for all to authenticated using (public.can_edit()) with check (public.can_edit());
grant select, insert, update, delete on public.similar_items to authenticated;

-- ---------------------------------------------------------------------------
-- Bulk import from a spreadsheet: one row = one parent (e.g. program), optionally one child
-- (e.g. component) and the quantity. Runs as the caller, so the normal security rules apply,
-- and in one transaction: either every row goes in or none does.
--
-- p_rows: [{ "parent": {"code","name","data"}, "child": {"code","name","data"} | null, "qty": int | null }]
-- p_update: also fill in / change names, fields and quantities of records that already exist.
-- p_verify: admins may mark what they import as verified.
-- ---------------------------------------------------------------------------
create or replace function public.import_rows(
  p_relation uuid,
  p_rows jsonb,
  p_update boolean default false,
  p_verify boolean default false
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  rel public.relation_types;
  r jsonb;
  side text;
  rec jsonb;
  type_for uuid;
  found_id uuid;
  ids uuid[];
  st public.item_status := 'needs_check';
  q int;
  old_q int;
  c_new_parents int := 0;
  c_new_children int := 0;
  c_updated int := 0;
  c_new_links int := 0;
  c_updated_links int := 0;
begin
  if not public.can_edit() then
    raise exception 'Your account is not allowed to import.' using errcode = '42501';
  end if;
  if p_verify and public.is_admin() then
    st := 'verified';
  end if;
  select * into rel from public.relation_types where id = p_relation;
  if not found then
    raise exception 'Unknown structure link.';
  end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    ids := array[null, null]::uuid[];
    foreach side in array array['parent', 'child'] loop
      rec := r -> side;
      if rec is null or jsonb_typeof(rec) <> 'object' or coalesce(trim(rec ->> 'code'), '') = '' then
        continue;
      end if;
      type_for := case when side = 'parent' then rel.parent_type_id else rel.child_type_id end;
      select id into found_id from public.items
        where type_id = type_for and lower(code) = lower(trim(rec ->> 'code'));
      if found_id is null then
        insert into public.items (type_id, code, name, data, status)
        values (
          type_for,
          trim(rec ->> 'code'),
          nullif(trim(coalesce(rec ->> 'name', '')), ''),
          coalesce(rec -> 'data', '{}'::jsonb),
          st
        )
        returning id into found_id;
        if side = 'parent' then c_new_parents := c_new_parents + 1; else c_new_children := c_new_children + 1; end if;
      elsif p_update then
        update public.items i set
          name = coalesce(nullif(trim(coalesce(rec ->> 'name', '')), ''), i.name),
          data = i.data || coalesce(rec -> 'data', '{}'::jsonb)
        where i.id = found_id
          and (
            (nullif(trim(coalesce(rec ->> 'name', '')), '') is not null and i.name is distinct from trim(rec ->> 'name'))
            or not (i.data @> coalesce(rec -> 'data', '{}'::jsonb))
          );
        if found then c_updated := c_updated + 1; end if;
      end if;
      ids[case when side = 'parent' then 1 else 2 end] := found_id;
    end loop;

    if ids[1] is not null and ids[2] is not null then
      q := case when rel.has_qty and (r ->> 'qty') ~ '^\d+$' then (r ->> 'qty')::int else null end;
      select qty into old_q from public.links
        where relation_type_id = rel.id and parent_id = ids[1] and child_id = ids[2];
      if not found then
        insert into public.links (relation_type_id, parent_id, child_id, qty) values (rel.id, ids[1], ids[2], q);
        c_new_links := c_new_links + 1;
      elsif q is not null and old_q is distinct from q and (p_update or old_q is null) then
        update public.links set qty = q
          where relation_type_id = rel.id and parent_id = ids[1] and child_id = ids[2];
        c_updated_links := c_updated_links + 1;
      end if;
    end if;
  end loop;

  return jsonb_build_object(
    'new_parents', c_new_parents,
    'new_children', c_new_children,
    'updated', c_updated,
    'new_links', c_new_links,
    'updated_links', c_updated_links
  );
end
$$;

revoke execute on function public.import_rows(uuid, jsonb, boolean, boolean) from public, anon;
grant execute on function public.import_rows(uuid, jsonb, boolean, boolean) to authenticated;
